import { generateRecipeDraft, generateLocalRecipeDraft, wantsRecipeDraft } from "./recipe-ai.mjs";
import { wantsPlantBased, clearPlantIngredient, containsAnimalFood, clearPlantRecipe } from "../shared/plant-based.mjs";
import { wantsRecipeWeb, planRecipeSearch, searchWebRecipes, publicRecipeCards, lookupWebRecipe } from "./recipe-web.mjs";
import { wantsAppGuide, appGuideAnswer, wantsGeneralCooking, referencedRecipeRequest, matchesExplicitDish, wantsFoodAdvice } from "./chat-intent.mjs";
import { recipeWorkflow, composeRecipeWorkflow, explicitStockQuestion, explicitServingCount } from "./recipe-workflow.mjs";
import { readRecipeUrl, publicRecipeUrl, resolveImportedRecipe } from "./recipe-import.mjs";
import { Router } from "express";
import { z } from "zod";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { all, one } from "./db.mjs";
import {
  uuid,
  text,
  qty,
  date,
  nullable,
  id,
  schema,
  requestKey,
  HttpError,
  must,
} from "./validation.mjs";
import { lookupOpenFoodFacts } from "./barcode-provider.mjs";
import { decodeFoodImage, foodImageSchema } from "./food-images.mjs";
import { isAllowedPushEndpoint, pushRegistrationId } from "./security.mjs";
import { goals, suggestions, loadDietaryPreferences } from "./recommendations.mjs";
import { suggestMealPlan, addCalendarDays, MAX_PLAN_DAYS } from "./meal-plan-suggestions.mjs";
import { assistantRecipeChoices, containsSoftDislike, hardPreferenceTerms, summarizeSavedPreferences, preferenceFit } from "./personalization.mjs";
import { DIETARY_GROUPS, GROUP_LABELS, uniqueGroups, parseDietaryRestrictions, parseExactFoodRestrictions, effectiveRules, recipeRule, foodRule, classifyFood, normalized } from "../shared/dietary.mjs";
import { loadAssistantFacts, buildProviderContext, buildGeneralContext, consentedHistory, generateChatAnswer, generateOllamaAnswer, chatProvider, ollamaRuntimeStatus, geminiRuntimeStatus, providerStatusLabel } from "./ai-chat.mjs";
const B = z.boolean();
const role = z.enum(["member", "viewer"]);
const slot = z.enum(["breakfast", "lunch", "dinner"]);
const goal = z.enum(goals);
const tz = z.string().min(1).max(100).default("Asia/Ho_Chi_Minh");
const limit = z.coerce.number().int().min(1).max(100);
const reqZ = z.object({
  goal: goal.default("use_soon"),
  servings: z.coerce.number().min(0.1).max(100).default(2),
  maxMinutes: z.coerce.number().int().positive().max(1200).optional(),
  memberIds: z.array(uuid).max(30).default([]),
  dietaryGroups: z.array(z.enum(DIETARY_GROUPS)).max(3).optional(),
  temporaryFoodIds: z.array(uuid).max(30).optional(),
});
const digest = (x) => createHash("sha256").update(x).digest("hex");
const member = (c, r, space, write) =>
  all(c, `SELECT ${write ? "lock_space" : "require_member"}($1,$2,$3)`, [
    space,
    r.actor.id,
    write,
  ]);
const getRoom = async (c, space) =>
  must(
    (await one(c, "SELECT id FROM chat_rooms WHERE space_id=$1", [space]))?.id,
    404,
    "Kho cá nhân không có nhóm chat.",
  );
const ensureFood = async (c, space, food) =>
  must(
    await one(
      c,
      "SELECT id,base_unit_id FROM foods WHERE id=$1 AND active AND (space_id IS NULL OR space_id=$2)",
      [food, space],
    ),
  );
const scopedRecipe = async (c, space, actor, recipe) =>
  must(
    await one(
      c,
      "SELECT * FROM recipes WHERE id=$1 AND validation_status='validated' AND (visibility='public' OR (space_id=$2 AND (visibility='space' OR created_by=$3)))",
      [recipe, space, actor],
    ),
  );
// A recipe is saved as a reviewed, complete structured record. Quantities may
// use the base unit (legacy clients) or an explicitly selected compatible unit.
const recipeIngredientZ = z.object({
  food_id: uuid,
  quantity_base: qty.optional(),
  quantity_input: qty.optional(),
  input_unit_id: uuid.optional(),
  optional: B.default(false),
}).refine(i => i.quantity_base !== undefined ? i.quantity_input === undefined && i.input_unit_id === undefined :
  i.quantity_input !== undefined && i.input_unit_id !== undefined, "Chọn lượng và đơn vị hợp lệ");
const recipeZ = z.object({
  name: text(200),
  base_servings: z.coerce.number().min(.001).max(100)
    .refine(n => Math.abs(n*1000-Math.round(n*1000))<1e-6,"Tối đa 3 chữ số thập phân"),
  cook_minutes: z.coerce.number().int().positive().max(1440),
  visibility: z.enum(["space","private"]).default("space"),
  source: z.enum(["user","ai"]).default("user"),
  source_url: nullable(z.string().max(1000).url()),
  ingredients: z.array(recipeIngredientZ).min(1).max(50),
  steps: z.array(text(1500)).min(1).max(50),
});
async function validatedRecipe(c, space, b) {
  if(!b.ingredients.some(i=>!i.optional))
    throw new HttpError(422,"Công thức cần ít nhất một nguyên liệu bắt buộc.");
  if(new Set(b.ingredients.map(i=>i.food_id)).size!==b.ingredients.length)
    throw new HttpError(422,"Mỗi nguyên liệu chỉ xuất hiện một lần. Hãy gộp lượng các dòng trùng.");
  let sourceUrl=null;
  if(b.source_url) {
    try{sourceUrl=publicRecipeUrl(b.source_url).href;}catch{
      throw new HttpError(422,"Nguồn công thức phải là đường dẫn HTTPS công khai.");
    }
  }
  const ingredients=[];
  for(const i of b.ingredients)
    ingredients.push({...i,quantity_base:await resolveMeasure(c,space,i,i.quantity_base)});
  return {...b,source_url:sourceUrl,ingredients};
}
async function resolveMeasure(c,space,i,quantity) {
  const food=await ensureFood(c,space,i.food_id);
  if(quantity===undefined) {
    const dims=await one(c,
      "SELECT u.dimension=base.dimension AS compatible,u.factor_to_base/base.factor_to_base AS factor FROM units u JOIN units base ON base.id=$2 WHERE u.active AND base.active AND u.id=$1",
      [i.input_unit_id,food.base_unit_id]);
    if(!dims?.compatible)throw new HttpError(422,"Đơn vị nguyên liệu không phù hợp. Không quy đổi khối lượng sang thể tích hoặc số lượng.");
    quantity=Math.round(i.quantity_input*Number(dims.factor)*1e6)/1e6;
    if(!(quantity>0&&quantity<=999999999))throw new HttpError(422,"Lượng nguyên liệu vượt phạm vi hoặc quá nhỏ sau quy đổi.");
  }
  return quantity;
}
async function addRecipeContent(c, recipe, b) {
  for(const i of b.ingredients)
    await all(c,"INSERT INTO recipe_ingredients(recipe_id,food_id,quantity_base,optional) VALUES($1,$2,$3,$4)",
      [recipe,i.food_id,i.quantity_base,i.optional]);
  for(const [n,step] of b.steps.entries())
    await all(c,"INSERT INTO recipe_steps(recipe_id,step_no,instruction) VALUES($1,$2,$3)",[recipe,n+1,step]);
  await all(c,"UPDATE recipes SET validation_status='validated',updated_at=now() WHERE id=$1",[recipe]);
}
const dateExpr =
  "to_char(acquired_on,'YYYY-MM-DD') AS acquired_date,to_char(actual_expiry_on,'YYYY-MM-DD') AS expiry_date,to_char(reference_use_by_on,'YYYY-MM-DD') AS reference_date";
const lineZ = z
  .object({
    food_id: uuid,
    quantity_input: qty,
    input_unit_id: uuid,
    location_id: uuid,
    acquired_on: date,
    is_estimated: B.default(false),
    actual_expiry_on: nullable(date),
    reference_use_by_on: nullable(date),
    reference_note: nullable(text(500)),
    reference_guideline_id: nullable(uuid),
    total_price: nullable(z.coerce.number().finite().nonnegative().max(1e12)),
    shopping_item_id: nullable(uuid),
    raw_name: nullable(text(200)),
  })
  .refine(
    (l) =>
      !l.reference_use_by_on || l.reference_guideline_id || l.reference_note,
    "Mốc tham khảo cần nguồn hoặc ghi chú",
  );
const draftZ = z.object({
  method: z.enum(["manual", "receipt", "barcode", "photo", "purchase"]),
  lines: z.array(lineZ).min(1).max(100),
  revision: z.number().int().min(1).optional(),
});
async function insertLines(c, scope, batch, lines) {
  for (const [i, l] of lines.entries()) {
    await ensureFood(c, scope, l.food_id);
    await all(
      c,
      `INSERT INTO intake_lines(space_id,batch_id,line_no,raw_name,food_id,quantity_input,input_unit_id,is_estimated,location_id,acquired_on,actual_expiry_on,reference_use_by_on,reference_guideline_id,reference_note,total_price,currency,shopping_item_id,state) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'accepted')`,
      [
        scope,
        batch,
        i + 1,
        l.raw_name ?? null,
        l.food_id,
        l.quantity_input,
        l.input_unit_id,
        l.is_estimated,
        l.location_id,
        l.acquired_on,
        l.actual_expiry_on ?? null,
        l.reference_use_by_on ?? null,
        l.reference_guideline_id ?? null,
        l.reference_note ?? null,
        l.total_price ?? null,
        l.total_price == null ? null : "VND",
        l.shopping_item_id ?? null,
      ],
    );
  }
}
async function draft(c, r, space, b, key) {
  const previous = await one(
    c,
    "SELECT id,created_by,method,revision,status,source_fingerprint FROM intake_batches WHERE space_id=$1 AND request_key=$2",
    [space, key],
  );
  const fingerprint = ["receipt", "photo"].includes(b.method)
    ? digest(JSON.stringify(b.lines))
    : digest(`${key}:${JSON.stringify(b.lines)}`);
  if (previous) {
    if (
      previous.created_by !== r.actor.id ||
      previous.method !== b.method ||
      previous.source_fingerprint !== fingerprint
    )
      throw new HttpError(
        409,
        "Khóa yêu cầu đã dùng cho nội dung khác.",
        "IDEMPOTENCY_KEY_CONFLICT",
      );
    return previous;
  }
  const batch = await one(
    c,
    "INSERT INTO intake_batches(space_id,created_by,method,request_key,source_fingerprint) VALUES($1,$2,$3,$4,$5) RETURNING id",
    [space, r.actor.id, b.method, key, fingerprint],
  );
  await insertLines(c, space, batch.id, b.lines);
  return one(c, "SELECT id,revision,status FROM intake_batches WHERE id=$1", [
    batch.id,
  ]);
}
export function routes(db, config, { notify = () => {}, storage } = {}) {
  const router = Router();
  const providerUsage = new Map();
  // One in-flight provider call per private conversation/idempotency key per process.
  const assistantInFlight = new Map();
  let localAiBusy=false;
  function checkProviderRate(actorId) {
    const now = Date.now();
    for (const [k, v] of providerUsage)
      if (now - v.start > 60000) providerUsage.delete(k);
    const user = providerUsage.get(actorId) ?? { start: now, count: 0 };
    const total = [...providerUsage.values()].reduce((n, v) => n + v.count, 0);
    if (user.count >= 4 || total >= 24)
      throw new HttpError(
        429,
        "Đã đạt giới hạn gọi AI. Vui lòng thử lại sau.",
        "AI_RATE_LIMIT",
      );
    user.count++;
    providerUsage.set(actorId, user);
  }

  // Shared catalog/rules for direct draft and conversational new-recipe requests.
  async function draftContext(c,r,space,b,prompt){
      const {prefs,groups,activeUsers}=await loadDietaryPreferences(c,space,actor(r),b.memberIds,b.dietaryGroups ?? parseDietaryRestrictions(prompt));
      const rules=effectiveRules(prefs,groups);
      rules.excludedNames=hardPreferenceTerms(prefs);
      const savedPreferences=summarizeSavedPreferences(prefs,activeUsers.length);
      const foods=await all(c,"SELECT f.id,f.name,u.symbol AS unit_symbol,greatest(coalesce(st.available_qty,0)-coalesce(st.estimated_available_qty,0),0) AS known_available_qty FROM foods f JOIN units u ON u.id=f.base_unit_id LEFT JOIN stock_summary st ON st.space_id=$1 AND st.food_id=f.id WHERE f.active AND (f.space_id IS NULL OR f.space_id=$1) ORDER BY CASE WHEN coalesce(st.available_qty,0)>0 THEN 0 ELSE 1 END,f.name",[space]);
      const ids=b.temporaryFoodIds??parseExactFoodRestrictions(prompt,foods);
      const selected=foods.filter(f=>ids.includes(f.id));
      if(selected.length!==new Set(ids).size)throw new HttpError(422,"Thực phẩm cần tránh không thuộc danh mục của kho.","DIETARY_FOOD_SCOPE");
      for(const f of selected){rules.excluded.add(f.id);rules.excludedNames.push(f.name);}
      const plantBasedOnly=wantsPlantBased(prompt);
      const allowed=foods.filter(f=>foodRule(f,rules).status==="clear"&&(!plantBasedOnly||clearPlantIngredient(f.name)));
      // Keep dislike as a soft hint, not a hard exclusion. Prefer compatible
      // ingredients with the same catalog/availability rules in AI drafts.
      for(const f of allowed) {
        if(containsSoftDislike(f.name,savedPreferences.disliked)) f.preference_hint="dislike";
        else if(containsSoftDislike(f.name,savedPreferences.liked)) f.preference_hint="like";
      }
      allowed.sort((a,b)=>Number(a.preference_hint==="dislike")-Number(b.preference_hint==="dislike"));
      return {foods:allowed.slice(0,100),rules,plantBasedOnly,prefs,savedPreferences};
  }
  const modelSensitiveValues=r=>[r.actor.display_name,r.auth?.email,r.get("Authorization")?.replace(/^Bearer /i,"")];
  async function withLocalModel(provider,operation){
    if(provider!=="ollama")return operation();
    if(localAiBusy)throw Object.assign(Error("Local model busy"),{providerStatus:"ollama_busy"});
    localAiBusy=true;
    try{return await operation();}finally{localAiBusy=false;}
  }
  async function proposeRecipe(r,b,provider,context,prompt){
    const {foods,rules,plantBasedOnly,prefs,savedPreferences}=context;
    if(!foods.length)throw Object.assign(Error("No matching food"),{providerStatus:"draft_no_foods"});
    const input={prompt,goal:b.goal,servings:b.servings,maxMinutes:b.maxMinutes,foods,allowProvider:true,sensitiveValues:modelSensitiveValues(r)};
    let draft;
    try{
      draft=await withLocalModel(provider,()=>provider==="ollama"
        ?generateLocalRecipeDraft(config,input)
        :generateRecipeDraft(config,input,config.aiFetch??fetch));
    }catch(e){
      if(e.providerStatus)throw e;
      throw Object.assign(Error("Invalid recipe draft"),{providerStatus:"draft_invalid"});
    }
    if((plantBasedOnly&&!clearPlantRecipe(draft,draft.ingredients,draft.steps))||recipeRule(draft,draft.ingredients,draft.steps,rules).status!=="clear")
      throw Object.assign(Error("Dietary review"),{providerStatus:"draft_dietary_review"});
    const fit=preferenceFit(draft,draft.ingredients,draft.steps,prefs,savedPreferences);
    return {...draft,...fit};
  }

  const actor = (r) => r.actor.id;
  const scope = (r) => id(r, "space");
  const scoped = (write, handler) => async (r, res) => {
    const space = scope(r);
    const data = await db.tx(async (c) => {
      await member(c, r, space, write);
      return handler(c, r, space);
    });
    res.json(data ?? {});
  };
  const self = (handler) => async (r, res) =>
    res.json((await db.tx((c) => handler(c, r))) ?? {});
  router.get(
    "/me",
    self(async (c, r) => ({
      ...r.actor,
      email: r.auth.email,
      preferences: await one(
        c,
        "SELECT * FROM user_preferences WHERE user_id=$1",
        [actor(r)],
      ),
      widgets: await all(
        c,
        "SELECT widget_code,position,visible FROM user_widget_settings WHERE user_id=$1 ORDER BY position",
        [actor(r)],
      ),
    })),
  );
  router.patch(
    "/me",
    self(async (c, r) => {
      const b = schema(r, z.object({ display_name: text(120) }));
      return one(
        c,
        "UPDATE app_users SET display_name=$2 WHERE id=$1 RETURNING id,display_name,role",
        [actor(r), b.display_name],
      );
    }),
  );
  router.put(
    "/me/preferences",
    self(async (c, r) => {
      const b = schema(
        r,
        z.object({
          goal,
          max_cook_minutes: nullable(
            z.coerce.number().int().positive().max(1440),
          ),
          timezone: tz,
        }),
      );
      return one(
        c,
        "INSERT INTO user_preferences(user_id,goal,max_cook_minutes,timezone) VALUES($1,$2,$3,$4) ON CONFLICT(user_id) DO UPDATE SET goal=EXCLUDED.goal,max_cook_minutes=EXCLUDED.max_cook_minutes,timezone=EXCLUDED.timezone,updated_at=now() RETURNING *",
        [actor(r), b.goal, b.max_cook_minutes ?? null, b.timezone],
      );
    }),
  );
  router.put("/me/dietary-groups",self(async(c,r)=>{
    const {groups}=schema(r,z.object({groups:z.array(z.enum(DIETARY_GROUPS)).max(3)}).strict());
    return one(c,"INSERT INTO user_preferences(user_id,dietary_groups) VALUES($1,$2::text[]) ON CONFLICT(user_id) DO UPDATE SET dietary_groups=EXCLUDED.dietary_groups,updated_at=now() RETURNING dietary_groups",[actor(r),uniqueGroups(groups)]);
  }));
  router.get(
    "/me/food-preferences",
    self((c, r) =>
      all(
        c,
        "SELECT p.*,f.name FROM user_food_preferences p JOIN foods f ON f.id=p.food_id WHERE p.user_id=$1 AND (f.space_id IS NULL OR EXISTS (SELECT 1 FROM space_members m JOIN spaces s ON s.id=m.space_id WHERE m.space_id=f.space_id AND m.user_id=$1 AND m.status='active' AND s.archived_at IS NULL))",
        [actor(r)],
      ),
    ),
  );
  router.put(
    "/spaces/:space/preferences/foods",
    scoped(false, async (c, r, s) => {
      const b = schema(
        r,
        z.object({
          food_id: uuid.optional(),
          food_ids: z.array(uuid).min(1).max(100).optional(),
          preference: z.enum(["like", "dislike", "avoid", "allergy", "none"]),
          note: nullable(text(300)),
        })
          .refine((v) => Boolean(v.food_id) !== Boolean(v.food_ids), "Chọn một hoặc nhiều thực phẩm.")
          .refine((v) => !v.food_ids || new Set(v.food_ids).size === v.food_ids.length, "Không chọn trùng thực phẩm."),
      );
      const foods = b.food_ids ?? [b.food_id];
      // Verify every selection belongs to this space BEFORE mutating any preferences.
      for (const food of foods) await ensureFood(c, s, food);
      if (b.preference === "none") {
        await all(
          c,
          "DELETE FROM user_food_preferences WHERE user_id=$1 AND food_id=ANY($2::uuid[])",
          [actor(r), foods],
        );
        return b.food_ids ? { ok: true, updated: foods.length } : { ok: true };
      }
      const rows = await all(
        c,
        "INSERT INTO user_food_preferences(user_id,food_id,preference,note) SELECT $1,f,$3,$4 FROM unnest($2::uuid[]) AS f ON CONFLICT(user_id,food_id) DO UPDATE SET preference=EXCLUDED.preference,note=EXCLUDED.note,updated_at=now() RETURNING *",
        [actor(r), foods, b.preference, b.note ?? null],
      );
      return b.food_ids ? { ok: true, updated: rows.length } : rows[0];
    }),
  );
  router.put(
    "/me/widgets",
    self(async (c, r) => {
      const widgets = schema(
        r,
        z.object({
          widgets: z
            .array(
              z.object({
                widget_code: z.enum([
                  "today",
                  "expiring",
                  "pantry",
                  "shopping",
                  "stats",
                  "family",
                ]),
                visible: B,
              }),
            )
            .min(1)
            .max(6),
        }),
      ).widgets;
      if (new Set(widgets.map((w) => w.widget_code)).size !== widgets.length)
        throw new HttpError(422, "Widget không được trùng.");
      await all(c, "DELETE FROM user_widget_settings WHERE user_id=$1", [
        actor(r),
      ]);
      for (const [i, w] of widgets.entries())
        await all(
          c,
          "INSERT INTO user_widget_settings(user_id,widget_code,position,visible) VALUES($1,$2,$3,$4)",
          [actor(r), w.widget_code, i, w.visible],
        );
      return { ok: true };
    }),
  );
  router.get(
    "/spaces",
    self((c, r) =>
      all(
        c,
        "SELECT s.id,s.name,s.kind,s.timezone,m.role,m.joined_at FROM spaces s JOIN space_members m ON m.space_id=s.id WHERE m.user_id=$1 AND m.status='active' AND s.archived_at IS NULL ORDER BY s.kind DESC,s.created_at",
        [actor(r)],
      ),
    ),
  );
  router.post(
    "/spaces",
    self(async (c, r) => {
      const b = schema(
        r,
        z.object({
          name: text(120),
          kind: z.enum(["personal", "household"]).default("household"),
          timezone: z.string().min(1).max(100).optional(),
          convert_space_id: uuid.optional(),
          confirm_share: B.optional(),
        }),
      );
      if (b.kind === "household") {
        if (!b.convert_space_id || b.confirm_share !== true)
          throw new HttpError(422, "Hãy xác nhận chuyển kho cá nhân hiện tại thành kho chung của gia đình.", "HOUSEHOLD_CONVERSION_REQUIRED");
        return one(c, "SELECT convert_personal_to_household($1,$2,$3,$4) AS id", [
          actor(r), b.convert_space_id, b.name, b.timezone ?? null,
        ]);
      }
      // The database locks the actor and rejects creating a second owned space,
      // even for simultaneous requests or legacy owners with multiple spaces.
      if (b.convert_space_id || b.confirm_share)
        throw new HttpError(422, "Chỉ chuyển kho cá nhân sang gia đình.", "HOUSEHOLD_CONVERSION_REQUIRED");
      return one(c, "SELECT create_space($1,'personal',$2,$3) AS id", [
        actor(r), b.name, b.timezone ?? "Asia/Ho_Chi_Minh",
      ]);
    }),
  );
  router.delete("/spaces/:space", async (r, res) => {
    const s = scope(r);
    const b = schema(r,z.object({confirm_delete:z.literal(true)}));
    await db.tx(c => one(c,"SELECT archive_space($1,$2,$3) AS id",[actor(r),s,b.confirm_delete]));
    // The existing authenticated socket fanout rechecks require_member;
    // every subscribed member (including the owner) loses access.
    notify(s);
    res.json({ok:true,id:s});
  });
  router.get(
    "/spaces/:space/members",
    scoped(false, (c, r, s) =>
      all(
        c,
        "SELECT m.user_id,m.role,m.joined_at,m.status,u.display_name FROM space_members m JOIN app_users u ON u.id=m.user_id WHERE m.space_id=$1 AND m.status='active' ORDER BY m.joined_at",
        [s],
      ),
    ),
  );
  router.post(
    "/spaces/:space/invitations",
    scoped(true, async (c, r, s) => {
      const b = schema(
        r,
        z.object({ email: z.string().email().max(254), role }),
      );
      const token = randomBytes(24).toString("base64url");
      const expires = new Date(Date.now() + 7 * 86400000).toISOString();
      const data = await one(
        c,
        "SELECT issue_invitation($1,$2,$3,$4,$5,NULL,$6) AS id",
        [actor(r), s, digest(token), expires, b.role, b.email.toLowerCase()],
      );
      return { ...data, token, expires_at: expires };
    }),
  );
  router.post(
    "/invitations/accept",
    self(async (c, r) => {
      const b = schema(r, z.object({ token: text(200) }));
      return one(c, "SELECT accept_invitation($1,$2,$3) AS id", [
        actor(r),
        digest(b.token),
        r.auth.email,
      ]);
    }),
  );
  router.patch(
    "/spaces/:space/members/:id",
    scoped(true, async (c, r, s) => {
      const b = schema(r, z.object({ role }));
      await all(c, "SELECT change_member_role($1,$2,$3,$4)", [
        actor(r),
        s,
        id(r),
        b.role,
      ]);
      return { ok: true };
    }),
  );
  router.delete("/spaces/:space/members/:id", async (r, res) => {
    const s = scope(r);
    await db.tx(async (c) => {
      await member(c, r, s, true);
      await all(c, "SELECT revoke_member($1,$2,$3)", [actor(r), s, id(r)]);
    });
    notify(s);
    res.json({ ok: true });
  });
  router.get(
    "/spaces/:space/catalog",
    scoped(false, async (c, r, s) => ({
      foods: await all(
        c,
        "SELECT f.id,f.name,f.category_id,c.name AS category,u.symbol AS unit_symbol,f.base_unit_id,u.dimension,f.space_id,(f.image_bytes IS NOT NULL) AS has_image FROM foods f JOIN units u ON u.id=f.base_unit_id JOIN categories c ON c.id=f.category_id WHERE f.active AND (f.space_id=$1 OR f.space_id IS NULL) ORDER BY f.name",
        [s],
      ),
      units: await all(
        c,
        "SELECT id,symbol,dimension,factor_to_base FROM units WHERE active ORDER BY dimension,factor_to_base",
      ),
      categories: await all(
        c,
        "SELECT id,name FROM categories WHERE active ORDER BY name",
      ),
      locations: await all(
        c,
        "SELECT id,name,storage_type FROM storage_locations WHERE active AND space_id=$1 ORDER BY name",
        [s],
      ),
    })),
  );
  router.post(
    "/spaces/:space/foods",
    scoped(true, async (c, r, s) => {
      const b = schema(
        r,
        z.object({ name: text(150), category_id: uuid, base_unit_id: uuid, image: foodImageSchema.optional() }),
      );
      must(
        await one(
          c,
          "SELECT id FROM units WHERE id=$1 AND active AND factor_to_base=1",
          [b.base_unit_id],
        ),
        422,
        "Chọn đơn vị cơ sở (g/ml/quả).",
      );
      const image = b.image ? decodeFoodImage(b.image) : null;
      const created = await one(
        c,
        "INSERT INTO foods(space_id,created_by,category_id,base_unit_id,name,image_mime_type,image_bytes) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",
        [s, actor(r), b.category_id, b.base_unit_id, b.name, image ? "image/png" : null, image],
      );
      return one(c, "SELECT f.id,f.name,f.category_id,c.name AS category,u.symbol AS unit_symbol,f.base_unit_id,u.dimension,f.space_id,(f.image_bytes IS NOT NULL) AS has_image FROM foods f JOIN units u ON u.id=f.base_unit_id JOIN categories c ON c.id=f.category_id WHERE f.id=$1 AND f.space_id=$2", [created.id,s]);
    }),
  );
  router.get(
    "/spaces/:space/foods/:id/image",
    scoped(false, async (c, r, s) => {
      const row = must(await one(c, "SELECT image_mime_type,image_bytes FROM foods WHERE id=$1 AND space_id=$2 AND active AND image_bytes IS NOT NULL", [id(r),s]));
      return {mime_type:row.image_mime_type,data:Buffer.from(row.image_bytes).toString("base64")};
    }),
  );
  router.put(
    "/spaces/:space/foods/:id/image",
    scoped(true, async (c, r, s) => {
      const b = schema(r, z.object({image:foodImageSchema.nullable()}).strict());
      const bytes = b.image ? decodeFoodImage(b.image) : null;
      const row = must(await one(c, "UPDATE foods SET image_mime_type=$3,image_bytes=$4 WHERE id=$1 AND space_id=$2 AND active RETURNING id,(image_bytes IS NOT NULL) AS has_image", [id(r),s,bytes ? "image/png" : null,bytes]));
      return row;
    }),
  );
  router.get("/spaces/:space/barcode/:code", async (r, res) => {
    const s = scope(r),
      code = z
        .string()
        .regex(/^\d{8,14}$/)
        .parse(r.params.code);
    const local = await db.tx(async (c) => {
      await member(c, r, s, false);
      return one(
        c,
        "SELECT b.barcode,b.product_name,b.food_id,b.brand,b.package_quantity,b.package_unit_id,b.source_name FROM barcode_products b JOIN foods f ON f.id=b.food_id WHERE b.barcode=$1 AND (f.space_id IS NULL OR f.space_id=$2)",
        [code, s],
      );
    });
    res.json(
      local
        ? { found: true, ...local, actual_expiry_on: null }
        : await lookupOpenFoodFacts(code),
    );
  });
  router.get(
    "/spaces/:space/guidelines/:id",
    scoped(false, async (c, r, s) => {
      const food = id(r);
      await ensureFood(c, s, food);
      return all(
        c,
        "SELECT * FROM storage_guidelines WHERE food_id=$1 AND active",
        [food],
      );
    }),
  );
  router.get(
    "/spaces/:space/inventory",
    scoped(false, async (c, r, s) => ({
      summary: await all(
        c,
        "SELECT st.*,c.name AS category,(f.image_bytes IS NOT NULL) AS has_image,f.space_id AS food_space_id FROM stock_summary st JOIN categories c ON c.id=st.category_id JOIN foods f ON f.id=st.food_id WHERE st.space_id=$1 ORDER BY st.food_name",
        [s],
      ),
      lots: await all(
        c,
        `SELECT l.*,f.name AS food_name,u.symbol AS unit_symbol,sl.name AS location,to_char(local_day(l.space_id),'YYYY-MM-DD') AS local_today,${dateExpr} FROM inventory_lots l JOIN foods f ON f.id=l.food_id JOIN units u ON u.id=f.base_unit_id JOIN storage_locations sl ON sl.id=l.location_id WHERE l.space_id=$1 AND l.remaining_qty>0 ORDER BY coalesce(l.actual_expiry_on,l.reference_use_by_on) NULLS LAST,l.created_at`,
        [s],
      ),
      low: await all(c, "SELECT * FROM low_stock WHERE space_id=$1", [s]),
      thresholds: await all(
        c,
        "SELECT * FROM stock_thresholds WHERE space_id=$1",
        [s],
      ),
    })),
  );
  // Read-only active warning, including when the optional worker is not
  // configured. It does not create a push, modify stock or mark a notice read.
  router.get("/spaces/:space/expiry-count", scoped(false, async(c,r,s)=>{
    return one(c,"SELECT $1::uuid AS space_id,count(*)::int AS expired_count FROM inventory_lots WHERE space_id=$1 AND remaining_qty>0 AND actual_expiry_on<local_day($1)",[s]);
  }));
  router.get(
    "/spaces/:space/movements",
    scoped(false, (c, r, s) =>
      all(
        c,
        `SELECT m.id,m.created_at,m.delta_qty,m.quantity_after,m.is_estimated,m.cost_amount,m.currency,o.kind,o.reason,u.display_name AS actor_name,f.name AS food_name,b.symbol AS unit_symbol FROM inventory_movements m JOIN stock_operations o ON o.id=m.operation_id JOIN app_users u ON u.id=o.actor_id JOIN inventory_lots l ON l.id=m.lot_id JOIN foods f ON f.id=l.food_id JOIN units b ON b.id=f.base_unit_id WHERE m.space_id=$1 ORDER BY m.created_at DESC,m.id DESC LIMIT 100`,
        [s],
      ),
    ),
  );
  router.put(
    "/spaces/:space/thresholds/:id",
    scoped(true, async (c, r, s) => {
      const food = id(r);
      const b = schema(
        r,
        z.object({
          min_qty_base: z.coerce.number().finite().nonnegative().max(999999999),
        }),
      );
      await ensureFood(c, s, food);
      return one(
        c,
        "INSERT INTO stock_thresholds(space_id,food_id,min_qty_base) VALUES($1,$2,$3) ON CONFLICT(space_id,food_id) DO UPDATE SET min_qty_base=EXCLUDED.min_qty_base,updated_at=now() RETURNING *",
        [s, food, b.min_qty_base],
      );
    }),
  );
  router.post(
    "/spaces/:space/stock-adjustments",
    scoped(true, async (c, r, s) => {
      const b = schema(
        r,
        z.object({
          lot_id: uuid,
          delta: z.coerce
            .number()
            .finite()
            .min(-999999999)
            .max(999999999)
            .refine((n) => n !== 0),
          kind: z.enum(["adjust", "discard", "consume"]),
          reason: text(400),
          is_estimated: B.default(false),
          allow_reference_past: B.default(false),
          request_key: uuid.optional(),
          // New UI supplies the balance seen by the user. Older explicit delta
          // clients retain compatibility. scoped(true) has locked this space.
          expected_remaining_qty: z.number().finite().nonnegative().max(999999999999).optional(),
          confirm_discard: B.optional(),
        }).refine(b => b.kind !== "discard" || b.confirm_discard === true ||
          (b.expected_remaining_qty === undefined && b.confirm_discard === undefined),
          "Cần xác nhận loại bỏ thực phẩm"),
      );
      const operationKey = requestKey(r);
      if (b.expected_remaining_qty !== undefined) {
        // For a retried request with the same key, defer payload/actor
        // validation to adjust_inventory even if the balance has changed.
        const previous = await one(c,
          "SELECT id FROM stock_operations WHERE space_id=$1 AND request_key=$2",
          [s, operationKey]);
        if (!previous) {
          const current = must(await one(c,
            "SELECT remaining_qty=$3::numeric AS matches FROM inventory_lots WHERE space_id=$1 AND id=$2",
            [s, b.lot_id, b.expected_remaining_qty]), 404, "Không tìm thấy lô thực phẩm.");
          if (!current.matches)
            throw new HttpError(409, "Số lượng lô đã thay đổi. Hãy tải lại kho và kiểm tra trước khi xác nhận.", "STALE_LOT_QUANTITY");
        }
      }
      return one(
        c,
        "SELECT adjust_inventory($1,$2,$3,$4,$5,$6,$7,$8,$9) AS operation_id",
        [
          s,
          actor(r),
          b.lot_id,
          operationKey,
          b.delta,
          b.kind,
          b.reason,
          b.is_estimated,
          b.allow_reference_past,
        ],
      );
    }),
  );
  router.patch(
    "/spaces/:space/lots/:id",
    scoped(true, async (c, r, s) => {
      const b = schema(
        r,
        z.object({
          location_id: uuid,
          actual_expiry_on: nullable(date),
          reference_use_by_on: nullable(date),
          reference_note: nullable(text(500)),
          reference_guideline_id: nullable(uuid),
        }),
      );
      await all(c, "SELECT set_lot_details($1,$2,$3,$4,$5,$6,$7,$8)", [
        s,
        actor(r),
        id(r),
        b.location_id,
        b.actual_expiry_on ?? null,
        b.reference_use_by_on ?? null,
        b.reference_guideline_id ?? null,
        b.reference_note ?? null,
      ]);
      return { ok: true };
    }),
  );
  router.get(
    "/spaces/:space/intake-batches",
    scoped(false, (c, r, s) =>
      all(
        c,
        "SELECT id,method,status,revision,created_at,confirmed_at FROM intake_batches WHERE space_id=$1 ORDER BY created_at DESC LIMIT 100",
        [s],
      ),
    ),
  );
  router.get(
    "/spaces/:space/intake-batches/:id",
    scoped(false, async (c, r, s) => ({
      batch: must(
        await one(
          c,
          "SELECT id,method,status,revision,created_at FROM intake_batches WHERE space_id=$1 AND id=$2",
          [s, id(r)],
        ),
      ),
      lines: await all(
        c,
        `SELECT l.*,${dateExpr} FROM intake_lines l WHERE space_id=$1 AND batch_id=$2 ORDER BY line_no`,
        [s, id(r)],
      ),
    })),
  );
  router.post(
    "/spaces/:space/intake-batches",
    scoped(true, async (c, r, s) =>
      draft(c, r, s, schema(r, draftZ), requestKey(r)),
    ),
  );
  router.put(
    "/spaces/:space/intake-batches/:id",
    scoped(true, async (c, r, s) => {
      const b = schema(r, draftZ);
      const old = must(
        await one(
          c,
          "SELECT id,status,revision,method,request_key FROM intake_batches WHERE space_id=$1 AND id=$2",
          [s, id(r)],
        ),
      );
      if (old.status !== "draft" || old.revision !== b.revision)
        throw new HttpError(409, "Bản nháp đã thay đổi.", "INTAKE_STALE");
      await all(
        c,
        "DELETE FROM intake_lines WHERE space_id=$1 AND batch_id=$2",
        [s, old.id],
      );
      await all(
        c,
        "UPDATE intake_batches SET method=$3,source_fingerprint=$4 WHERE space_id=$1 AND id=$2",
        [
          s,
          old.id,
          b.method,
          ["receipt", "photo"].includes(b.method)
            ? digest(JSON.stringify(b.lines))
            : digest(`${old.request_key}:${JSON.stringify(b.lines)}`),
        ],
      );
      await insertLines(c, s, old.id, b.lines);
      return one(
        c,
        "SELECT id,revision,status FROM intake_batches WHERE id=$1",
        [old.id],
      );
    }),
  );
  router.post(
    "/spaces/:space/intake-batches/:id/confirm",
    scoped(true, async (c, r, s) => {
      const b = schema(
        r,
        z.object({
          revision: z.number().int().min(1),
          acknowledge_duplicate_source: B.default(false),
        }),
      );
      return one(c, "SELECT confirm_intake($1,$2,$3,$4,$5) AS operation_id", [
        s,
        actor(r),
        id(r),
        b.revision,
        b.acknowledge_duplicate_source,
      ]);
    }),
  );
  router.delete(
    "/spaces/:space/intake-batches/:id",
    scoped(true, async (c, r, s) => {
      await all(c, "SELECT cancel_intake($1,$2,$3)", [s, actor(r), id(r)]);
      return { ok: true };
    }),
  );
  router.get(
    "/spaces/:space/recipes",
    scoped(false, (c, r, s) =>
      all(
        c,
        "SELECT id,name,base_servings,cook_minutes,source,source_url,visibility,coalesce(created_by=$2 AND space_id=$1 AND visibility<>'public',false) AS can_edit FROM recipes WHERE validation_status='validated' AND (visibility='public' OR (space_id=$1 AND (visibility='space' OR created_by=$2))) ORDER BY name",
        [s, actor(r)],
      ),
    ),
  );
  router.get(
    "/spaces/:space/recipes/:id",
    scoped(false, async (c, r, s) => {
      const recipe=await scopedRecipe(c,s,actor(r),id(r));
      return {recipe:{...recipe,can_edit:recipe.created_by===actor(r)&&recipe.space_id===s&&recipe.visibility!=="public"},
      ingredients: await all(
        c,
        "SELECT i.*,f.name AS food_name,u.symbol AS unit_symbol FROM recipe_ingredients i JOIN foods f ON f.id=i.food_id JOIN units u ON u.id=f.base_unit_id WHERE i.recipe_id=$1",
        [id(r)],
      ),
      steps: await all(
        c,
        "SELECT * FROM recipe_steps WHERE recipe_id=$1 ORDER BY step_no",
        [id(r)],
      ),
    };}),
  );
  // Public recipe retrieval has its own bounded request allowance; importing
  // a link must not consume a user's AI conversation quota.
  const recipeImportUsage = new Map();
  const checkRecipeImportRate = actorId => {
    const now=Date.now();
    for(const [id,v] of recipeImportUsage)if(now-v.start>60000)recipeImportUsage.delete(id);
    const usage=recipeImportUsage.get(actorId)??{start:now,count:0};
    if(usage.count>=4||[...recipeImportUsage.values()].reduce((n,v)=>n+v.count,0)>=24)
      throw new HttpError(429,"Đã đạt giới hạn nhập đường dẫn. Vui lòng thử lại sau.","RECIPE_IMPORT_RATE_LIMIT");
    usage.count++;recipeImportUsage.set(actorId,usage);
  };
  router.post("/spaces/:space/recipe-import", async(r,res)=>{
    const space=scope(r);
    await db.tx(c=>member(c,r,space,true));
    // Older clients may still present the retired import modes. Fail closed:
    // no parsing, image processing or external AI call takes place.
    if(["text","photo","image","ocr"].includes(r.body?.method))
      throw new HttpError(410,"Đã ngừng nhập tự động từ văn bản hoặc ảnh. Hãy dùng đường dẫn công khai hoặc nhập công thức thủ công.","RECIPE_IMPORT_RETIRED");
    const b=schema(r,z.object({method:z.literal("url"),url:z.string().max(1000).url()}));
    checkRecipeImportRate(actor(r));
    let data;
    try{data=await readRecipeUrl(b.url);}catch{
      throw new HttpError(422,"Không đọc được công thức công khai có cấu trúc từ đường dẫn này. Hãy nhập thủ công các trường công thức.","RECIPE_SOURCE_UNAVAILABLE");
    }
    const catalog=await db.tx(async c=>{
      await member(c,r,space,true);
      return {foods:await all(c,
        "SELECT f.id,f.name,f.base_unit_id,u.dimension,u.symbol AS unit_symbol,ARRAY(SELECT alias FROM food_aliases a WHERE a.food_id=f.id) AS aliases FROM foods f JOIN units u ON u.id=f.base_unit_id WHERE f.active AND u.active AND (f.space_id IS NULL OR f.space_id=$1)",[space]),
        units:await all(c,"SELECT id,symbol,dimension,factor_to_base FROM units WHERE active")};
    });
    res.json({...resolveImportedRecipe(data,catalog),provider:"local"});
  });
  router.post("/spaces/:space/recipe-draft", async (r, res) => {
    const space = scope(r),
      b = schema(
        r,
        reqZ.extend({ prompt: text(600), allow_provider: B.default(false), synthetic_data: B.default(false) }),
      );
    if (!b.allow_provider)
      throw new HttpError(
        422,
        "Bạn cần đồng ý gửi thông tin tối thiểu tới nhà cung cấp AI.",
      );
    const provider=chatProvider(config);
    if (!provider)
      throw new HttpError(503,"Chưa có API AI; hãy tự tạo công thức hoặc dùng gợi ý theo kho.","AI_PROVIDER_NOT_CONFIGURED");
    if(provider==="gemini"&&!b.synthetic_data)
      throw new HttpError(422,"Gemini chỉ bật cho thử nghiệm người lớn với dữ liệu tổng hợp, không có dữ liệu cá nhân.","AI_TEST_MODE_REQUIRED");
    const context=await db.tx(async c=>{
      await member(c,r,space,true);
      return draftContext(c,r,space,b,b.prompt);
    });
    if (!context.foods.length)
      throw new HttpError(422, "Không có thực phẩm phù hợp trong danh mục.");
    checkProviderRate(actor(r));
    try {
      const draft=await proposeRecipe(r,b,provider,context,b.prompt);
      await db.tx(c=>member(c,r,space,true));
      res.json(draft);
    } catch(e){
      if(e instanceof HttpError||e.code==="42501")throw e;
      const status=e.providerStatus;
      if(status==="draft_dietary_review"||status==="draft_no_foods")
        throw new HttpError(422,providerStatusLabel(status),"AI_DIETARY_REVIEW");
      throw new HttpError(503,status?providerStatusLabel(status):"AI chưa tạo được bản nháp đúng cấu trúc/định lượng. Hãy thử lại hoặc nhập công thức bằng tay.","AI_DRAFT_INVALID");
    }
  });
  router.post(
    "/spaces/:space/recipes",
    scoped(true, async (c, r, s) => {
      const b=await validatedRecipe(c,s,schema(r,recipeZ));
      const {id:recipe}=await one(c,
        "INSERT INTO recipes(space_id,created_by,name,visibility,source,source_url,validation_status,base_servings,cook_minutes) VALUES($1,$2,$3,$4,$5,$6,'draft',$7,$8) RETURNING id",
        [s,actor(r),b.name,b.visibility,b.source,b.source_url,b.base_servings,b.cook_minutes]);
      await addRecipeContent(c,recipe,b);
      return {id:recipe,name:b.name,visibility:b.visibility,base_servings:b.base_servings};
    }),
  );
  router.patch(
    "/spaces/:space/recipes/:id",
    scoped(true, async(c,r,s)=>{
      const recipe=id(r);
      must(await one(c,"SELECT id FROM recipes WHERE id=$1 AND space_id=$2 AND created_by=$3 AND visibility<>'public' AND validation_status='validated'",[recipe,s,actor(r)]));
      const b=await validatedRecipe(c,s,schema(r,recipeZ));
      await all(c,"UPDATE recipes SET name=$2,visibility=$3,source=$4,source_url=$5,base_servings=$6,cook_minutes=$7,validation_status='draft',updated_at=now() WHERE id=$1",
        [recipe,b.name,b.visibility,b.source,b.source_url,b.base_servings,b.cook_minutes]);
      await all(c,"DELETE FROM recipe_ingredients WHERE recipe_id=$1",[recipe]);
      await all(c,"DELETE FROM recipe_steps WHERE recipe_id=$1",[recipe]);
      await addRecipeContent(c,recipe,b);
      return {id:recipe,name:b.name,visibility:b.visibility,base_servings:b.base_servings};
    }),
  );
  router.delete(
    "/spaces/:space/recipes/:id",
    scoped(true, async(c,r,s)=>{
      // Logical retirement keeps past and planned meal ingredient snapshots,
      // cooking ledger and references intact. Only the creator may retire it.
      must(await one(c,"UPDATE recipes SET validation_status='rejected',updated_at=now() WHERE id=$1 AND space_id=$2 AND created_by=$3 AND visibility<>'public' RETURNING id",[id(r),s,actor(r)]));
      return {ok:true};
    }),
  );
  router.post(
    "/spaces/:space/recommendations",
    scoped(false, async (c, r, s) =>
      suggestions(c, s, actor(r), schema(r, reqZ)),
    ),
  );
  router.get(
    "/spaces/:space/ai-conversations",
    scoped(false, (c, r, s) =>
      all(
        c,
        "SELECT id,title,created_at FROM ai_conversations WHERE space_id=$1 AND user_id=$2 AND archived_at IS NULL ORDER BY created_at DESC",
        [s, actor(r)],
      ),
    ),
  );
  router.post(
    "/spaces/:space/ai-conversations",
    scoped(false, async (c, r, s) => {
      const b = schema(r, z.object({ title: nullable(text(150)) }));
      return one(c, "SELECT create_ai_conversation($1,$2,$3) AS id", [
        s,
        actor(r),
        b.title ?? "Trợ lý Bếp Nhà",
      ]);
    }),
  );
  router.delete("/spaces/:space/ai-conversations/:id", async (r, res) => {
    const s = scope(r), conversation = id(r);
    const b = schema(r, z.object({ confirm_delete: z.literal(true) }));
    // The database locks the conversation, checks active membership and
    // authenticates its owner even for an idempotent repeated archive.
    await db.tx(c => one(c,"SELECT archive_ai_conversation($1,$2,$3,$4) AS id",
      [s,actor(r),conversation,b.confirm_delete]));
    res.json({ok:true});
  });
  router.get(
    "/spaces/:space/ai-conversations/:id/messages",
    scoped(false, async (c, r, s) => {
      must(
        await one(
          c,
          "SELECT id FROM ai_conversations WHERE space_id=$1 AND id=$2 AND user_id=$3 AND archived_at IS NULL",
          [s, id(r), actor(r)],
        ),
      );
      return all(c, "SELECT * FROM read_ai_messages($1,$2,100)", [
        id(r),
        actor(r),
      ]);
    }),
  );
  router.post(
    "/spaces/:space/ai-conversations/:id/messages",
    async (r, res) => {
      const s = scope(r), conversation = id(r);
      const b = schema(
        r,
        reqZ.extend({
          content: text(2000),
          request_key: uuid.optional(),
          allow_provider: B.default(false),
          synthetic_data: B.default(false),
          recipe_source: z.enum(["auto","pantry","web"]).default("auto"),
          reference_recipe_id: z.string().regex(/^\d{4,10}$/).optional(),
        }),
      );
      const requestedServings=explicitServingCount(b.content);
      if(requestedServings&&wantsFoodAdvice(b.content))b.servings=requestedServings;
      const turnGroups=uniqueGroups(b.dietaryGroups ?? parseDietaryRestrictions(b.content));
      b.dietaryGroups=turnGroups;
      const key = requestKey(r);
      const selectedProvider=chatProvider(config);
      let referenceRequest=b.reference_recipe_id?{kind:"single"}:referencedRecipeRequest(b.content);
      let guideRequested=!referenceRequest&&wantsAppGuide(b.content);
      // Explicit draft/guide/reference commands outrank a sticky source picker.
      let recipeRequested=!referenceRequest&&!guideRequested&&wantsRecipeDraft(b.content);
      const explicitFood=wantsFoodAdvice(b.content)||Boolean(planRecipeSearch(b.content));
      const stockQuestion=explicitStockQuestion(b.content);
      let webRequested=!referenceRequest&&!guideRequested&&!recipeRequested&&((b.recipe_source==="web"&&((explicitFood&&!stockQuestion)||wantsRecipeWeb(b.content))) || (b.recipe_source==="auto"&&wantsRecipeWeb(b.content)));
      let plantBasedOnly=!guideRequested&&wantsPlantBased(b.content);
      const plainQuestion=normalized(b.content).normalize("NFD").replace(/\p{M}/gu,"").replace(/đ/g,"d");
      // A menu-recommendation request is still usefully answerable by the
      // verified recipe ranking when AI is intentionally unavailable. A
      // specific culinary question must never be replaced by such a list.
      const broadMenu=/(?:^| )(?:goi y|lap|len|de xuat) (?:mon|thuc don|bua an)(?: |$)/.test(plainQuestion)&&
        !/(?:^| )(?:cach|cong thuc|lien quan|che bien)(?: |$)/.test(plainQuestion);
      let foodAdvice=wantsFoodAdvice(b.content);
      let generalRequested=!referenceRequest&&!guideRequested&&!webRequested&&!recipeRequested&&
        !stockQuestion&&!plantBasedOnly&&
        b.recipe_source!=="pantry"&&
        (!foodAdvice||b.goal!=="no_purchase")&&
        (wantsGeneralCooking(b.content)||(!explicitFood&&!turnGroups.length)||(selectedProvider==="ollama"&&!turnGroups.length))&&
        (!broadMenu||Boolean(b.allow_provider&&selectedProvider));
      const sourceCards=m=>["web","reference"].includes(m?.structured_result?.provider)
        ?(m.structured_result.web_recipes?.length?m.structured_result.web_recipes:(m.structured_result.reference_candidates??[])).filter(card=>/^\d{4,10}$/.test(String(card.id))&&card.source_url==="https://www.themealdb.com/meal/"+card.id&&typeof card.title==="string").slice(0,3):[];
      const settingsDigest = digest(JSON.stringify({
        ...(selectedProvider==="ollama"?{chatProvider:"ollama"}:{}),
        goal: b.goal,
        servings: b.servings,
        maxMinutes: b.maxMinutes ?? null,
        memberIds: [...b.memberIds].sort(),
        allowProvider: b.allow_provider,
        syntheticData: b.synthetic_data,
        ...(b.recipe_source!=="auto"?{recipeSource:b.recipe_source}:{}),
        ...(b.reference_recipe_id?{referenceRecipeId:b.reference_recipe_id}:{}),
        ...(turnGroups.length?{dietaryGroups:turnGroups}:{}),
        ...(b.temporaryFoodIds!==undefined?{temporaryFoodIds:[...new Set(b.temporaryFoodIds)].sort()}:{}),
      }));
      // Legacy v1.0.1 replies had no synthetic_data property in the digest.
      const legacyDigest = digest(JSON.stringify({
        goal:b.goal,servings:b.servings,maxMinutes:b.maxMinutes??null,
        memberIds:[...b.memberIds].sort(),allowProvider:b.allow_provider,
      }));
      const existingReply = (rows) => rows.find(
        m=>m.role==="assistant" && m.structured_result?.reply_to_request===key,
      );
      const checkReply = (existing) => {
        if (existing && (
          existing.structured_result.goal!==b.goal ||
          Number(existing.structured_result.servings)!==b.servings ||
          (existing.structured_result.settings_digest &&
            existing.structured_result.settings_digest!==settingsDigest &&
            !(existing.structured_result.provider_context_version==null && !b.synthetic_data &&
              existing.structured_result.settings_digest===legacyDigest))
        )) throw new HttpError(409,"Khóa câu hỏi đã dùng cho nội dung hoặc thiết lập khác.");
        return existing;
      };
      let providerReady=!guideRequested&&!webRequested&&!referenceRequest&&b.allow_provider && (selectedProvider==="ollama" || (selectedProvider==="gemini" && b.synthetic_data));
      let openRecipeTask=null;
      const prepared=await db.tx(async c=>{
        await member(c,r,s,false);
        must(await one(c,"SELECT id FROM ai_conversations WHERE id=$1 AND space_id=$2 AND user_id=$3 AND archived_at IS NULL",
          [conversation,s,actor(r)]));
        const userMessage=await one(c,"SELECT append_ai_message($1,$2,'user',$3,$4,NULL) AS id",
          [conversation,actor(r),b.content,key]);
        const rows=await all(c,"SELECT * FROM read_ai_messages($1,$2,200)",[conversation,actor(r)]);
        const existing=checkReply(existingReply(rows));
        if(existing)return {existing};
        // Resolve the complete turn only AFTER reading the actual last reply
        // from this private conversation. Do not confuse a new plural search
        // with a historical reference or treat a list of names as stock.
        const previous=rows.find(m=>m.role==="assistant");
        if(["recipe_workflow","web_recipe","recipe_reference"].includes(previous?.structured_result?.intent)&&/(?:^| )(?:mon do|mon nay|them|doi|thay|cach khac|tiep)(?: |$)/.test(plainQuestion))foodAdvice=true;
        if(!b.reference_recipe_id&&!referenceRequest)openRecipeTask=recipeWorkflow(b.content,{prior:previous,source:b.recipe_source,goal:b.goal});
        if(!openRecipeTask&&referenceRequest&&!b.reference_recipe_id&&b.recipe_source==="auto"&&b.goal!=="no_purchase"&&previous?.structured_result?.intent==="recipe_workflow"){
          const drafts=(previous.structured_result.recipe_drafts??[]).slice(0,3);
          const selected=referenceRequest.kind==="multiple"?drafts:referenceRequest.index?[drafts[referenceRequest.index-1]].filter(Boolean):drafts;
          if(selected.length){
            openRecipeTask={kind:"compose",count:selected.length,requestedCount:selected.length,names:selected.map(d=>d.name),topic:null,question:b.content,
             ...(selected.every(d=>Number(d.base_servings)===b.servings)?{reuse:selected}:{})};
          }
        }
        if(openRecipeTask){
          if(!openRecipeTask.names.length)openRecipeTask.previousTitles=[...new Set(rows.filter(m=>m.role==="assistant").slice(0,3).flatMap(m=>m.structured_result?.recipe_drafts??[]).map(d=>d.name))].slice(0,9);
          referenceRequest=null;guideRequested=false;recipeRequested=false;webRequested=false;generalRequested=false;
          providerReady=b.allow_provider&&selectedProvider==="ollama";
        }else if(!referenceRequest&&!guideRequested&&!recipeRequested&&!webRequested&&b.recipe_source==="auto"&&b.goal!=="no_purchase"&&!explicitStockQuestion(b.content)){
          // A conversational follow-up to generated recipes stays in the
          // recipe conversation instead of inheriting the pantry by default.
          if(previous?.structured_result?.intent==="recipe_workflow"||previous?.structured_result?.intent==="general_cooking"){
            generalRequested=true;
          }
        }
        // App capability help is accurate product information, not a meal
        // recommendation. Don't read the pantry or run the food guard for it.
        if(guideRequested)return {
          data:{goal:b.goal,servings:b.servings,dietaryGroups:[],temporaryFoodNames:[],dinerIds:[],needsReview:[],excludedCount:0,ranked:[],nearMatches:[]},
          facts:{snapshot_date:null,expiry_window_days:null,expiry_focus:false,expiry_summary:{},expiring_lots:[]},
          userMessageId:userMessage.id,draftAllowed:false,recipeContext:null,history:[],
        };
        const temporaryFoodIds=b.temporaryFoodIds??parseExactFoodRestrictions(b.content,await all(c,"SELECT id,name FROM foods WHERE active AND (space_id IS NULL OR space_id=$1)",[s]));
        if(generalRequested&&!foodAdvice){
          return {data:{goal:b.goal,servings:b.servings,dietaryGroups:[],temporaryFoodNames:[],dinerIds:[],needsReview:[],excludedCount:0,ranked:[],nearMatches:[]},
            facts:{snapshot_date:null,expiry_window_days:null,expiry_focus:false,expiry_summary:{},expiring_lots:[],excluded:[]},userMessageId:userMessage.id,draftAllowed:false,recipeContext:null,
            history:providerReady?consentedHistory(rows,userMessage.id,selectedProvider==="ollama"?3:4,selectedProvider):[]};
        }
        if(webRequested||referenceRequest||generalRequested||openRecipeTask){
          // Preferences stay on this server; do not read inventory/lots or
          // serialize any user/space identifiers to the public recipe API.
          const {prefs,groups,activeUsers}=await loadDietaryPreferences(c,s,actor(r),b.memberIds,turnGroups);
          const extra=temporaryFoodIds.length?await all(c,"SELECT id,name FROM foods WHERE active AND (space_id IS NULL OR space_id=$1) AND id=ANY($2::uuid[])",[s,temporaryFoodIds]):[];
          if(extra.length!==new Set(temporaryFoodIds).size)throw new HttpError(422,"Thực phẩm cần tránh không thuộc danh mục của kho.","DIETARY_FOOD_SCOPE");
          const allPrefs=[...prefs,...extra.map(f=>({food_id:f.id,food_name:f.name,preference:"avoid"}))];
          const rules=effectiveRules(allPrefs,groups);
          const excludedNames=[...new Set(allPrefs.filter(f=>["allergy","avoid"].includes(f.preference)).map(f=>f.food_name))];
          const savedPreferences=summarizeSavedPreferences(prefs,activeUsers.length);
          const turnSummary=summarizeSavedPreferences(allPrefs,activeUsers.length);
          const dislikedNames=turnSummary.disliked;
          const likedNames=turnSummary.liked;
          const prior=rows.find(m=>m.role==="assistant");
          // An explicit card action may point to an older card, but only a
          // genuine stored result in this exact private conversation.
          const refMessage=b.reference_recipe_id?rows.find(m=>sourceCards(m).some(card=>card.id===b.reference_recipe_id)):prior;
          const refs=sourceCards(refMessage);
          if(b.reference_recipe_id&&!refs.some(card=>card.id===b.reference_recipe_id))throw new HttpError(404,"Không tìm thấy công thức nguồn trong cuộc trò chuyện này.");
          const selectedRef=referenceRequest?.kind==="single"
            ?b.reference_recipe_id?refs.find(card=>card.id===b.reference_recipe_id):(referenceRequest.index?refs[referenceRequest.index-1]:refs.length===1?refs[0]:null)
            :null;
          let importCatalog=null,sourceDenied=false;
          if(selectedRef||openRecipeTask){
            const role=await one(c,"SELECT role FROM space_members WHERE space_id=$1 AND user_id=$2 AND status='active'",[s,actor(r)]);
            sourceDenied=!["owner","member"].includes(role?.role);
            if(!sourceDenied||openRecipeTask)importCatalog={
              foods:await all(c,"SELECT f.id,f.name,f.base_unit_id,u.dimension,u.symbol AS unit_symbol,ARRAY(SELECT alias FROM food_aliases a WHERE a.food_id=f.id) AS aliases FROM foods f JOIN units u ON u.id=f.base_unit_id WHERE f.active AND u.active AND (f.space_id IS NULL OR f.space_id=$1)",[s]),
              units:await all(c,"SELECT id,symbol,dimension,factor_to_base FROM units WHERE active"),
            };
          }
          return {
            data:{goal:b.goal,servings:b.servings,dietaryGroups:rules.groups,temporaryFoodNames:extra.map(f=>f.name),dinerIds:activeUsers.filter(x=>x!==actor(r)),savedPreferences,needsReview:[],excludedCount:0,ranked:[],nearMatches:[]},
            facts:{snapshot_date:null,expiry_window_days:null,expiry_focus:false,expiry_summary:{},expiring_lots:[],excluded:[...new Set([...excludedNames,...hardPreferenceTerms(allPrefs)])]},
            userMessageId:userMessage.id,draftAllowed:false,recipeContext:null,
            history:generalRequested&&providerReady?consentedHistory(rows,userMessage.id,selectedProvider==="ollama"?3:4,selectedProvider):[],
            webRules:{plantBasedOnly:plantBasedOnly||(referenceRequest&&refMessage?.structured_result?.plant_based_only===true),
              groups:uniqueGroups([...rules.groups,...(referenceRequest?refMessage?.structured_result?.turn_dietary_groups??[]:[])]),
              excludedNames:[...new Set([...excludedNames,...(referenceRequest?refMessage?.structured_result?.temporary_food_names??[]:[])])],
              dislikedNames,likedNames,localGuardTerms:hardPreferenceTerms(allPrefs)},
            refs,selectedRef,sourceDenied,importCatalog,
            openRecipeSettings:openRecipeTask?{catalog:importCatalog,prefs:allPrefs,savedPreferences:turnSummary,rules:{...rules,excludedNames:hardPreferenceTerms(allPrefs)},plantBasedOnly,servings:b.servings,maxMinutes:b.maxMinutes}:null,
            priorSourceRecipes:generalRequested&&selectedProvider==="ollama"?sourceCards(prior).map(card=>({title:card.title,ingredients:(card.ingredients??[]).slice(0,12),instructions:card.instructions?.slice(0,500)??null})):[],
            priorOpenRecipes:generalRequested&&selectedProvider==="ollama"?(prior?.structured_result?.recipe_drafts??[]).slice(0,3).map(d=>({name:d.name,ingredients:d.ingredients.map(i=>i.raw??i.food_name),steps:d.steps})):[],
          };
        }
        const data=await suggestions(c,s,actor(r),{...b,temporaryFoodIds,plantBasedOnly});

        const facts=await loadAssistantFacts(c,s,actor(r),b,b.content,{includeProviderContext:providerReady&&!recipeRequested,savedPreferences:data.savedPreferences});
        const role=recipeRequested?await one(c,"SELECT role FROM space_members WHERE space_id=$1 AND user_id=$2 AND status='active'",[s,actor(r)]):null;
        const draftAllowed=recipeRequested&&role&&["owner","member"].includes(role.role);
        const recipeContext=providerReady&&draftAllowed?await draftContext(c,r,s,{...b,temporaryFoodIds},b.content):null;
        facts.excluded=[...new Set([...facts.excluded,...(data.preferenceGuardTerms??[]),...data.temporaryFoodNames])];
        return {
          data,facts,userMessageId:userMessage.id,draftAllowed,recipeContext,
          history:providerReady&&!recipeRequested?consentedHistory(rows,userMessage.id,selectedProvider==="ollama"?2:4,selectedProvider):[],
        };
      });
      if(prepared.existing){res.json(prepared.existing);return;}
      const flightKey=[actor(r),conversation,key].join(":");
      const running=assistantInFlight.get(flightKey);
      if(running){
        if(running.settingsDigest!==settingsDigest)
          throw new HttpError(409,"Khóa câu hỏi đang được dùng cho thiết lập khác.");
        // append_ai_message above already checked that the user content matches.
        res.json(await running.promise);
        return;
      }
      const complete=async()=>{
        const {data,facts,history,userMessageId,draftAllowed,recipeContext,webRules,refs,selectedRef,sourceDenied,importCatalog}=prepared;
        let recipeDraft=null,recipeDrafts=[],recipeModelStatus=null,webRecipes=[],webTranslated=false;
        const generalFallback=foodAdvice?"Xin lỗi, hiện mình chưa tìm được câu trả lời phù hợp. Bạn thử nói rõ tên món, nguyên liệu hoặc cách chế biến muốn tìm hiểu nhé.":"Xin lỗi, hiện mình chưa tìm được câu trả lời phù hợp. Bạn thử nêu rõ chủ đề hoặc phần thông tin cụ thể muốn biết nhé.";
        let answer=openRecipeTask?"Đang xử lý yêu cầu công thức.":guideRequested?appGuideAnswer:referenceRequest?"Bạn muốn soạn công thức nào?":webRequested?"Chưa có công thức Internet.":generalRequested?generalFallback:recipeRequested?"Chưa có bản nháp đúng yêu cầu. Bạn thử ghi rõ tên món, điều kiện nấu hoặc tạo thủ công nhé.":deterministicAnswer(data,facts);
        let provider=guideRequested?"guide":referenceRequest?"reference":webRequested?"web":"algorithm";
        const runtimeStatus=config.ollamaLocalEnabled&&!selectedProvider?ollamaRuntimeStatus(config):geminiRuntimeStatus(config);
        let providerStatus=!selectedProvider?runtimeStatus:
          !b.allow_provider?"not_consented":
          selectedProvider==="gemini"&&!b.synthetic_data?"synthetic_required":"provider_unavailable";
        if(openRecipeTask){
          // Explicitly bounded, independent of inventory, with recipe-level
          // validation rather than rejecting the whole response over a word.
          try{
            let canCall=providerReady&&!openRecipeTask.reuse;
            if(canCall){try{checkProviderRate(actor(r));}catch{canCall=false;}}
            const result=await withLocalModel(canCall?"ollama":null,()=>composeRecipeWorkflow(config,openRecipeTask,prepared.openRecipeSettings,{allowModel:canCall,sensitiveValues:modelSensitiveValues(r)}));
            recipeDrafts=result.drafts;provider=result.provider;providerStatus=result.status;recipeModelStatus=result.model_status??(!canCall?"not_called":null);
            if(recipeDrafts.length){
              const prefix=provider==="ollama"?"Mình đã soạn":"Mình có các công thức mẫu tham khảo";
              answer=prefix+" "+recipeDrafts.length+" công thức"+(openRecipeTask.topic==="canh"?" món canh":"")+" theo yêu cầu, độc lập với kho hiện tại.\n"+
                recipeDrafts.map((d,i)=>(i+1)+". **"+d.name+"** ("+d.cook_minutes+" phút, "+d.base_servings+" phần)").join("\n")+
                (recipeDrafts.length<openRecipeTask.requestedCount?"\n\nHiện có "+recipeDrafts.length+" công thức phù hợp; mình không tự bịa thêm món.":"")+
                (recipeDrafts.some(d=>d.source==="sample")?"\n\n"+(provider==="ollama"?"Một số món dùng công thức mẫu Bếp Nhà vì AI chưa soạn được bản nháp hợp lệ.":"Đây là công thức mẫu Bếp Nhà, không phải kết quả AI hoặc tra cứu Internet."):"")+
                (recipeDrafts.some(d=>d.dislikedFoodNames?.length)?"\n\nCó món dùng nguyên liệu không thích; có thể cân nhắc nếu bạn muốn, không phải món bị cấm.":"")+
                "\n\nXem từng công thức bên dưới, kiểm tra và lưu riêng nếu muốn. Chưa thay đổi kho hoặc thư viện.";
            }else{
              answer="Mình chưa soạn được công thức đáp ứng đúng món và điều kiện cần tránh. Bạn có thể chọn một món cụ thể để mình thử lại; không tự chuyển sang danh sách món trong kho.";
              providerStatus="recipe_needs_names";
            }
          }catch(e){provider="recipe_samples";providerStatus=e.providerStatus??"recipe_needs_names";answer="Chưa thể soạn công thức đúng yêu cầu lúc này. Bạn có thể thử lại; mình không đổi sang món trong kho.";}
        }
        else if(guideRequested)providerStatus="app_guide";
        else if(referenceRequest){
          // Multi-draft creation must not invent a single recipe. Preserve the
          // exact previous source cards and let the user choose one at a time.
          providerStatus="reference_choice";
          if(!selectedRef){
            webRecipes=refs??[];
            answer=webRecipes.length?"Mình có "+webRecipes.length+" món từ kết quả nguồn trước đó và sẽ soạn từng món, không thay món khác:\n"+webRecipes.map((x,i)=>(i+1)+". "+x.title).join("\n")+"\n\nBạn chọn **Soạn công thức này** ở món đầu tiên hoặc nói số thứ tự. Mỗi công thức được kiểm tra và lưu riêng, không tự trừ kho."
              :"Bạn muốn tạo những món nào? Hãy gửi tên món hoặc chọn một công thức Internet đã tìm. Mình sẽ tạo từng bản nháp đúng món, không tự thay bằng món khác.";
          }else if(sourceDenied){
            providerStatus="draft_viewer";answer="Bạn đang ở chế độ chỉ xem nên không thể tạo bản nháp để lưu.";
          }else{
            try{
              checkProviderRate(actor(r));
              const source=await lookupWebRecipe(config,selectedRef.id,webRules);
              if(!source||source.title!==selectedRef.title||
                JSON.stringify(source.ingredients.map(i=>[i.name,i.measure]))!==JSON.stringify((selectedRef.ingredients??[]).map(i=>[i.name,i.measure])))throw Object.assign(Error("Source mismatch"),{providerStatus:"web_source_changed"});
              recipeDraft={...resolveImportedRecipe({
                name:source.title,source_url:source.source_url,base_servings:null,cook_minutes:null,
                ingredients:source.ingredients.map(i=>(i.measure?i.measure+" ":"")+i.name),
                steps:source.instructions.match(/[\s\S]{1,1400}/g)??[],
              },importCatalog),source:"web",notice:"Bản nháp giữ nguyên dữ liệu của nguồn TheMealDB (tiếng gốc). Chọn nguyên liệu khớp danh mục, sửa lượng, số phần và thời gian còn thiếu, kiểm tra thành phần thực tế trước khi lưu. Chưa xác minh đủ kho."};
              providerStatus="reference_draft";
              answer="Đây là bản nháp đúng món **"+source.title+"** từ nguồn đã chọn. Mở kiểm tra để điền thông tin còn thiếu; mình chưa lưu hoặc trừ kho, và không tự thay bằng món khác.";
            }catch(e){
              providerStatus=e.providerStatus??(e.code==="AI_RATE_LIMIT"?"web_rate_limited":"web_unavailable");
              answer="Mình chưa đọc lại được công thức nguồn hoặc điều kiện khẩu vị hiện tại không còn phù hợp. Hãy chọn món khác hoặc mở nguồn gốc để kiểm tra. Không tạo công thức thay thế.";
            }
          }
        }
        else if(webRequested){
          try{
            checkProviderRate(actor(r));
            const plan=planRecipeSearch(b.content,{plantBasedOnly});
            const result=await searchWebRecipes(config,plan,webRules);
            webRecipes=publicRecipeCards(result.recipes);
            // Out-of-scope source records may also fail plant-based or unknown
            // ingredient checks, so do not report all as stored allergen hits.
            providerStatus=webRecipes.length?"web_sources":"web_empty";
            if(webRecipes.length){
              const preferences=[webRules.likedNames.length?webRules.likedNames.length+" sở thích":null,webRules.dislikedNames.length?webRules.dislikedNames.length+" món/nguyên liệu ít ưu tiên":null,webRules.excludedNames.length?webRules.excludedNames.length+" nguyên liệu cần tránh":null,webRules.groups.length?webRules.groups.length+" nhóm kiêng":null].filter(Boolean);
              answer="Có nhé! Mình tìm được "+webRecipes.length+" công thức "+(plan.browse?"tham khảo từ ẩm thực Việt Nam ":"")+"trên TheMealDB, không phụ thuộc lượng nguyên liệu hiện có trong kho.\n\n"+
                (preferences.length?"Đã đối chiếu khẩu vị và điều kiện nấu.\n\n":"")+
                (webRecipes.some(x=>x.dislikedFoodNames?.length)?"Chỉ tìm thấy lựa chọn phụ có nguyên liệu không thích; bạn có thể đổi từ khóa.\n\n":"")+
                "Tên món và nguyên liệu giữ đúng theo nguồn gốc. Chưa kiểm tra lượng tồn; hãy xem công thức và thành phần trước khi lưu.";
            }else answer="Nguồn TheMealDB chưa có công thức phù hợp với từ khóa và điều kiện khẩu vị/kiêng đã chọn trong các kết quả đã tra cứu. Bạn có thể đổi tên món hoặc chọn Tự động và yêu cầu AI soạn công thức tham khảo (không phải nguồn Internet); không tự bỏ điều kiện cần tránh.";
          }catch(e){
            providerStatus=e.providerStatus??(e.code==="AI_RATE_LIMIT"?"web_rate_limited":"web_unavailable");
            const reasons={web_disabled:"Tra cứu Internet hiện tắt hoặc không chạy ở môi trường localhost.",web_query_unsupported:"Chưa nhận diện được tên món hoặc nguyên liệu trong danh mục tìm kiếm. Thử tên món phổ biến (phở bò, mì Ý, salad), món chay hoặc ẩm thực Nhật/Hàn/Việt.",web_rate_limited:"Bạn đã gửi nhiều yêu cầu tìm kiếm. Hãy thử lại sau ít phút.",web_unavailable:"Không thể kết nối nguồn TheMealDB lúc này. Kiểm tra Internet hoặc thử lại sau."};
            answer=(reasons[providerStatus]??reasons.web_unavailable)+" Không có nguồn được xác minh, nên mình không bịa liên kết. Bạn có thể chọn Tự động và hỏi “Soạn công thức món …” để nhận bản nháp tham khảo bằng AI.";
          }
        }
        else if(recipeRequested&&!draftAllowed)providerStatus="draft_viewer";
        else if(providerReady){
          try {
            checkProviderRate(actor(r));
            if(recipeRequested){
              recipeDraft=await proposeRecipe(r,b,selectedProvider,recipeContext,b.content);
              if(!matchesExplicitDish(b.content,recipeDraft.name)){recipeDraft=null;throw Object.assign(Error("Draft target mismatch"),{providerStatus:"answer_relevance"});}
              // The draft itself is structured metadata, not a saved recipe. The
              // user must explicitly open the review form and submit /recipes.
              answer="Đã tạo bản nháp công thức **"+recipeDraft.name+"** ("+recipeDraft.base_servings+" phần, "+recipeDraft.cook_minutes+" phút). Hãy mở bản nháp, kiểm tra định lượng và bước nấu rồi lưu nếu phù hợp. Công thức chưa có trong thư viện và chưa làm thay đổi kho."+
                (recipeDraft.dislikedFoodNames?.length?" Lưu ý: có nguyên liệu đã lưu là không thích ("+recipeDraft.dislikedFoodNames.join(", ")+"); hãy đổi nếu muốn.":"");
              provider=selectedProvider;providerStatus="success";
            }else{
            const input={
              question:b.content,context:generalRequested?{...(foodAdvice?buildGeneralContext(data,facts,b):{scope:"general_cooking_knowledge",topic_scope:"general_knowledge"}),...(prepared.priorSourceRecipes?.length?{prior_public_recipes:prepared.priorSourceRecipes}:{}),...(prepared.priorOpenRecipes?.length?{prior_drafts:prepared.priorOpenRecipes}:{})}:buildProviderContext(facts,data,b,{compact:selectedProvider==="ollama"}),history,
              sensitiveValues:[r.actor.display_name,r.auth?.email,r.get("Authorization")?.replace(/^Bearer /i,"")],
            };
            answer=await withLocalModel(selectedProvider,()=>selectedProvider==="ollama"?generateOllamaAnswer(config,input):generateChatAnswer(config,input));
            // The model may still ignore instructions; conservatively refuse free
            // text containing a blocked food/group, while verified cards remain authoritative.
            const groups=classifyFood(answer).groups;
            const answerWords=" "+normalized(answer)+" ";
            if(generalRequested&&((foodAdvice&&!matchesExplicitDish(b.content,answer))||/https?:\/\/|www\.|(?:tim thay|tra cuu) (?:tren|tu) (?:mang|internet)/i.test(normalized(answer).normalize("NFD").replace(/\p{M}/gu,"")))){
              answer="Mình chưa tạo được câu trả lời đúng món bạn hỏi. Bạn muốn mình thử lại hoặc mô tả kỹ hơn món đó không?";
              providerStatus="answer_relevance";
            }else if((plantBasedOnly&&containsAnimalFood(answer)) || groups.some(g=>data.dietaryGroups.includes(g)) ||
              facts.excluded.some(x=>normalized(x)&&answerWords.includes(" "+normalized(x)+" "))) {
              answer=generalRequested?"Mình chưa tìm được câu trả lời đáp ứng điều kiện cần tránh. Hãy thử cụ thể hơn hoặc đổi món.":deterministicAnswer(data,facts);providerStatus="dietary_guard";
            } else {
              const choices=assistantRecipeChoices(data);
              const mentionsDislike=containsSoftDislike(answer,data.savedPreferences?.disliked);
              if(mentionsDislike&&!generalRequested&&(choices.softAlternatives||(!choices.ranked.length&&!choices.nearMatches.length))) {
                answer=generalRequested?"Mình chưa đưa ra được gợi ý đúng khẩu vị bạn đã lưu. Bạn thử yêu cầu món hoặc nguyên liệu khác nhé.":deterministicAnswer(data,facts);providerStatus="preference_guard";
              }else {
                if(mentionsDislike&&!generalRequested)answer+="\n\nLưu ý: Một số nguyên liệu trên đã lưu là không thích. Chỉ cân nhắc nếu người ăn muốn.";
                provider=selectedProvider;providerStatus="success";
              }
            }
            }
          }catch(e){
            // Never echo upstream exception text (may contain request/key details).
            providerStatus=e.providerStatus ?? (e.code==="AI_RATE_LIMIT"?
              (selectedProvider==="ollama"?"ollama_rate_limited":"rate_limited"):
              (selectedProvider==="ollama"?"ollama_unavailable":"provider_unavailable"));
          }
        }
        if(provider==="algorithm"&&generalRequested){
          const reason={
            not_consented:"Bạn đã tắt AI.",synthetic_required:"Chế độ Gemini thử nghiệm cần dữ liệu giả lập.",ollama_unavailable:"Ollama chưa chạy hoặc không phản hồi.",ollama_timeout:"Ollama trả lời quá thời gian.",ollama_missing_model:"Model Ollama chưa được tải đầy đủ.",ollama_busy:"Ollama đang xử lý yêu cầu khác.",ollama_rate_limited:"Bạn đã đạt giới hạn gọi AI.",rate_limited:"Bạn đã đạt giới hạn gọi AI.",
            answer_relevance:"Câu trả lời AI chưa đúng món bạn hỏi.",dietary_guard:"Câu trả lời AI chưa đáp ứng điều kiện kiêng.",preference_guard:"Câu trả lời AI chưa đúng khẩu vị.",
          }[providerStatus]??"AI chưa sẵn sàng hoặc không trả lời hợp lệ.";
          answer=reason+" "+generalFallback;
        }else if(provider==="algorithm"&&recipeRequested){
          const label=providerStatusLabel(providerStatus).replace(/\s*Đây là kết quả thuật toán kho[^.]*\./gi,"").replace(/\s*đây là kết quả thuật toán kho[^.]*\./g,"");
          answer=label+"\n\nChưa có bản nháp đúng món được yêu cầu. Bạn có thể thử ghi rõ tên món hoặc tạo thủ công; mình chưa lưu hay thay đổi kho.";
        }else if(provider==="algorithm")answer=providerStatusLabel(providerStatus)+"\n\n"+answer;
        const choices=recipeRequested?{ranked:[],nearMatches:[]}:assistantRecipeChoices(data);
        const structured={
          reply_to_request:key,
          settings_digest:settingsDigest,
          provider,
          ...(selectedProvider?{requested_provider:selectedProvider}:{}),
          provider_status:providerStatus,
          ...(recipeRequested?{recipe_requested:true}:{}),
          ...(openRecipeTask?{intent:"recipe_workflow",recipe_drafts:recipeDrafts,requested_recipe_count:openRecipeTask.requestedCount,...(recipeModelStatus?{recipe_model_status:recipeModelStatus}:{})}:{}),
          ...(guideRequested?{intent:"app_guide"}:{}),
          ...(webRequested?{intent:"web_recipe",web_recipes:webRecipes,web_translated:webTranslated}:{}),
          ...(referenceRequest?{intent:"recipe_reference",web_recipes:webRecipes,reference_candidates:refs??[]}:{}),
          ...(generalRequested?{intent:"general_cooking",topic_scope:foodAdvice?"cooking":"general_knowledge"}:{}),
          ...(plantBasedOnly?{plant_based_only:true}:{}),
          ...(recipeDraft?{recipe_draft:recipeDraft}:{}),
          provider_context_version:1,
          ...(["ollama","gemini"].includes(provider)&&!recipeRequested?{provider_history_user_id:userMessageId}:{}),
          snapshot_date:recipeRequested?null:facts.snapshot_date,
          expiry_window_days:recipeRequested?null:facts.expiry_window_days,
          expiry_focus:recipeRequested?false:facts.expiry_focus,
          expiry_summary:recipeRequested?{}:facts.expiry_summary,
          expiring_lots:recipeRequested?[]:facts.expiring_lots,
          goal:data.goal,
          servings:data.servings,
          dietary_groups:data.dietaryGroups,
          ...(data.savedPreferences?{saved_preferences:data.savedPreferences}:{}),
          turn_dietary_groups:turnGroups,
          temporary_food_names:data.temporaryFoodNames,
          diner_ids:data.dinerIds,
          dietary_review:data.needsReview,
          dietary_excluded_count:data.excludedCount,
          ranked:choices.ranked.slice(0,10).map(x=>({
            name:x.name,id:x.id,availability:x.availability,score:x.score,dislikedFoodNames:x.dislikedFoodNames,likedFoodNames:x.likedFoodNames,
          })),
          nearMatches:choices.nearMatches.slice(0,10).map(x=>({
            name:x.name,id:x.id,availability:x.availability,dislikedFoodNames:x.dislikedFoodNames,likedFoodNames:x.likedFoodNames,
          })),
        };
        return db.tx(async c=>{
          await member(c,r,s,false);
          // Recheck ownership/revocation and another process's finished reply.
          must(await one(c,"SELECT id FROM ai_conversations WHERE id=$1 AND space_id=$2 AND user_id=$3 AND archived_at IS NULL",
            [conversation,s,actor(r)]));
          const existing=checkReply(existingReply(await all(c,"SELECT * FROM read_ai_messages($1,$2,200)",[conversation,actor(r)])));
          if(existing)return existing;
          const op=await one(c,"SELECT append_ai_message($1,$2,'assistant',$3,$4,$5::jsonb) AS id",
            [conversation,actor(r),answer,stableUUID(`reply:${key}`),JSON.stringify(structured)]);
          return {...op,content:answer,structured_result:structured};
        });
      };
      const promise=complete();
      assistantInFlight.set(flightKey,{settingsDigest,promise});
      try {res.json(await promise);}
      finally {if(assistantInFlight.get(flightKey)?.promise===promise)assistantInFlight.delete(flightKey);}
    },
  );
  router.post("/spaces/:space/meal-plan-suggestions",scoped(true,async(c,r,s)=>{
    const b=schema(r,reqZ.extend({
      servings:z.coerce.number().min(0.1).max(100).refine(n=>Math.abs(n*1000-Math.round(n*1000))<1e-6,"Tối đa 3 chữ số thập phân").default(2),
      maxMinutes:z.coerce.number().int().positive().max(1440).optional(),
      start_on:date,days:z.number().int().min(1).max(MAX_PLAN_DAYS),slots:z.array(slot).min(1).max(3)
        .refine(v=>new Set(v).size===v.length,"Bữa không được trùng"),
    }));
    return suggestMealPlan(c,s,actor(r),b);
  }));
  router.get(
    "/spaces/:space/meal-plans",
    scoped(false, async (c, r, s) => ({
      today:(await one(c,"SELECT to_char(local_day($1),'YYYY-MM-DD') today",[s])).today,
      plans: await all(
        c,
        "SELECT id,name,source,period_type,to_char(start_on,'YYYY-MM-DD') AS start_on,to_char(end_on,'YYYY-MM-DD') AS end_on,status FROM meal_plans WHERE space_id=$1 AND status<>'archived' ORDER BY start_on DESC",
        [s],
      ),
      entries: await all(
        c,
        "SELECT id,plan_id,recipe_id,to_char(meal_on,'YYYY-MM-DD') AS meal_on,slot,servings,title_snapshot,revision,status FROM meal_entries WHERE space_id=$1 AND status<>'cancelled' ORDER BY meal_on,CASE slot WHEN 'breakfast' THEN 1 WHEN 'lunch' THEN 2 ELSE 3 END",
        [s],
      ),
      diners: await all(
        c,
        `SELECT d.meal_entry_id,d.user_id,d.serving_factor,u.display_name FROM meal_diners d JOIN space_members m ON m.space_id=d.space_id AND m.user_id=d.user_id AND m.status='active' JOIN app_users u ON u.id=d.user_id WHERE d.space_id=$1`,
        [s],
      ),
    })),
  );
  const planEnd=b=>b.end_on??addCalendarDays(b.start_on,b.period_type==="week"?6:0);
  const planZ=z.object({
    name:text(150),source:z.enum(["manual","ai"]).default("manual"),
    period_type:z.enum(["day","week","custom"]),start_on:date,end_on:date.optional(),
    status:z.enum(["draft","active"]).default("active"),
  }).refine(b=>{
    if(b.period_type==="custom"){
      const min=addCalendarDays(b.start_on,1),max=addCalendarDays(b.start_on,5);
      return !!(min&&max&&b.end_on&&b.end_on>=min&&b.end_on<=max);
    }
    const expected=addCalendarDays(b.start_on,b.period_type==="week"?6:0);
    return !!expected&&(!b.end_on||b.end_on===expected);
  },{message:"Khoảng ngày phải đúng 1 ngày, 7 ngày hoặc 2–6 ngày tùy chọn.",path:["end_on"]});
  const createMealPlan=(c,s,r,b)=>one(c,
    "INSERT INTO meal_plans(space_id,created_by,name,source,period_type,start_on,end_on,status) VALUES($1,$2,$3,$4,$5,$6::date,$7::date,$8) RETURNING id",
    [s,actor(r),b.name,b.source,b.period_type,b.start_on,planEnd(b),b.status]);
  router.post("/spaces/:space/meal-plans",scoped(true,(c,r,s)=>createMealPlan(c,s,r,schema(r,planZ))));
  router.patch(
    "/spaces/:space/meal-plans/:id",
    scoped(true, async (c, r, s) => {
      const b = schema(
        r,
        z.object({
          status: z.enum(["draft", "active", "archived"]),
          name: text(150),
        }),
      );
      return must(
        await one(
          c,
          "UPDATE meal_plans SET name=$3,status=$4 WHERE space_id=$1 AND id=$2 RETURNING id",
          [s, id(r), b.name, b.status],
        ),
      );
    }),
  );
  const mealZ = z.object({
    plan_id: uuid,
    recipe_id: uuid,
    meal_on: date,
    slot,
    servings: qty,
    revision: z.number().int().min(1).optional(),
    diners: z
      .array(
        z.object({
          user_id: uuid,
          serving_factor: z.coerce.number().positive().max(20),
        }),
      )
      .max(30)
      .optional(),
  });
  async function saveDiners(c, s, entry, diners) {
    if (!diners) return;
    if (new Set(diners.map((d) => d.user_id)).size !== diners.length)
      throw new HttpError(422, "Thành viên dùng bữa không được trùng.");
    await all(
      c,
      "DELETE FROM meal_diners WHERE space_id=$1 AND meal_entry_id=$2",
      [s, entry],
    );
    for (const d of diners) {
      must(
        await one(
          c,
          "SELECT user_id FROM space_members WHERE space_id=$1 AND user_id=$2 AND status='active'",
          [s, d.user_id],
        ),
        422,
        "Thành viên không còn trong hộ.",
      );
      await all(
        c,
        "INSERT INTO meal_diners(space_id,meal_entry_id,user_id,serving_factor) VALUES($1,$2,$3,$4)",
        [s, entry, d.user_id, d.serving_factor],
      );
    }
  }
  router.post("/spaces/:space/meal-plans/with-entries",scoped(true,async(c,r,s)=>{
    const b=schema(r,z.object({plan:planZ,entries:z.array(mealZ.omit({plan_id:true,revision:true})).min(1).max(50)}));
    // Validate the requested range before writing anything; the SQL trigger
    // independently guards every entry including direct/legacy entry edits.
    const end=planEnd(b.plan);
    if(b.entries.some(e=>e.meal_on<b.plan.start_on||e.meal_on>end))
      throw new HttpError(422,"Ngày bữa ăn phải nằm trong khoảng kế hoạch.","MEAL_DATE_OUTSIDE_PLAN");
    // All changes in a single transaction; no empty/orphan plan on a rejected entry.
    for(const e of b.entries)await scopedRecipe(c,s,actor(r),e.recipe_id);
    const plan=await createMealPlan(c,s,r,b.plan),entries=[];
    for(const e of b.entries){
      const row=await one(c,"INSERT INTO meal_entries(space_id,plan_id,recipe_id,meal_on,slot,servings) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,revision",
        [s,plan.id,e.recipe_id,e.meal_on,e.slot,e.servings]);
      await saveDiners(c,s,row.id,e.diners);entries.push(row);
    }
    return {id:plan.id,entries};
  }));
  router.post(
    "/spaces/:space/meal-entries",
    scoped(true, async (c, r, s) => {
      const b = schema(r, mealZ);
      await scopedRecipe(c, s, actor(r), b.recipe_id);
      must(
        await one(c, "SELECT id FROM meal_plans WHERE space_id=$1 AND id=$2", [
          s,
          b.plan_id,
        ]),
      );
      const created = await one(
        c,
        "INSERT INTO meal_entries(space_id,plan_id,recipe_id,meal_on,slot,servings) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,revision",
        [s, b.plan_id, b.recipe_id, b.meal_on, b.slot, b.servings],
      );
      await saveDiners(c, s, created.id, b.diners);
      return created;
    }),
  );
  router.patch(
    "/spaces/:space/meal-entries/:id",
    scoped(true, async (c, r, s) => {
      const b = schema(r, mealZ.extend({recipe_id:z.union([uuid,z.enum([
        "40000000-0000-0000-0000-000000000001","40000000-0000-0000-0000-000000000002","40000000-0000-0000-0000-000000000003"
      ])])}));
      const old=must(await one(c,"SELECT id,recipe_id,servings FROM meal_entries WHERE space_id=$1 AND id=$2 AND plan_id=$3 AND revision=$4 AND status='planned'",
        [s,id(r),b.plan_id,b.revision]),409,"Bữa ăn đã thay đổi.");
      if(old.recipe_id!==b.recipe_id||Number(old.servings)!==b.servings)
        await scopedRecipe(c,s,actor(r),uuid.parse(b.recipe_id));
      const updated = must(
        await one(
          c,
          "UPDATE meal_entries SET recipe_id=$3,meal_on=$4,slot=$5,servings=$6 WHERE space_id=$1 AND id=$2 AND plan_id=$7 AND revision=$8 AND status='planned' RETURNING id,revision",
          [
            s,
            id(r),
            b.recipe_id,
            b.meal_on,
            b.slot,
            b.servings,
            b.plan_id,
            b.revision,
          ],
        ),
        409,
        "Bữa ăn đã thay đổi.",
      );
      await saveDiners(c, s, updated.id, b.diners);
      return updated;
    }),
  );
  router.delete(
    "/spaces/:space/meal-entries/:id",
    scoped(true, async (c, r, s) => {
      const rev = z.coerce.number().int().positive().parse(r.query.revision);
      await all(c, "SELECT cancel_meal_entry($1,$2,$3,$4)", [
        s,
        actor(r),
        id(r),
        rev,
      ]);
      return { ok: true };
    }),
  );
  router.get(
    "/spaces/:space/meal-entries/:id/ingredients",
    scoped(false, (c, r, s) =>
      all(
        c,
        "SELECT mi.*,f.name AS food_name,u.symbol AS unit_symbol FROM meal_entry_ingredients mi JOIN foods f ON f.id=mi.food_id JOIN units u ON u.id=f.base_unit_id WHERE mi.space_id=$1 AND mi.meal_entry_id=$2",
        [s, id(r)],
      ),
    ),
  );
  router.post(
    "/spaces/:space/meal-entries/:id/confirm-cooked",
    scoped(true, async (c, r, s) => {
      const b = schema(
        r,
        z.object({
          revision: z.number().int().positive(),
          actual_lines: z
            .array(
              z.object({
                food_id: uuid,
                used_qty_base: z.coerce
                  .number()
                  .finite()
                  .nonnegative()
                  .max(999999999),
                is_estimated: B.default(false),
              }),
            )
            .min(1)
            .max(100),
          allow_reference_past: B.default(false),
          request_key: uuid.optional(),
        }),
      );
      const prior = await one(
        c,
        "SELECT id,operation_id FROM cooking_confirmations WHERE space_id=$1 AND meal_entry_id=$2",
        [s, id(r)],
      );
      if (prior) {
        const cooked = await all(
          c,
          "SELECT food_id,used_qty_base,is_estimated FROM cooking_lines WHERE space_id=$1 AND confirmation_id=$2",
          [s, prior.id],
        );
        const same =
          cooked.length === b.actual_lines.length &&
          cooked.every((row) =>
            b.actual_lines.some(
              (i) =>
                i.food_id === row.food_id &&
                i.used_qty_base === Number(row.used_qty_base) &&
                i.is_estimated === row.is_estimated,
            ),
          );
        if (!same)
          throw new HttpError(
            409,
            "Bữa này đã xác nhận với lượng khác; dùng điều chỉnh kho nếu cần.",
            "IDEMPOTENCY_KEY_CONFLICT",
          );
        return { operation_id: prior.operation_id };
      }
      return one(
        c,
        "SELECT confirm_cooking($1,$2,$3,$4,$5,$6::jsonb,$7) AS operation_id",
        [
          s,
          actor(r),
          id(r),
          requestKey(r),
          b.revision,
          JSON.stringify(b.actual_lines),
          b.allow_reference_past,
        ],
      );
    }),
  );
  router.get(
    "/spaces/:space/shortages",
    scoped(false, async (c, r, s) => {
      const from = date.parse(r.query.from),
        to = date.parse(r.query.to);
      return all(c, "SELECT * FROM meal_shortages_summary($1,$2,$3,$4,false)", [
        s,
        actor(r),
        from,
        to,
      ]);
    }),
  );
  router.get(
    "/spaces/:space/shopping-lists",
    scoped(false, async (c, r, s) => ({
      lists: await all(
        c,
        "SELECT * FROM shopping_lists WHERE space_id=$1 AND status<>'archived' ORDER BY created_at DESC",
        [s],
      ),
      items: await all(
        c,
        `SELECT i.*,f.name AS food_name,u.symbol AS unit_symbol,c.name AS category FROM shopping_items i JOIN foods f ON f.id=i.food_id JOIN units u ON u.id=f.base_unit_id JOIN categories c ON c.id=f.category_id WHERE i.space_id=$1 ORDER BY c.name,f.name`,
        [s],
      ),
    })),
  );
  router.post(
    "/spaces/:space/shopping-lists",
    scoped(true, async (c, r, s) => {
      const b = schema(r, z.object({ name: text(150) }));
      return one(
        c,
        "INSERT INTO shopping_lists(space_id,created_by,name) VALUES($1,$2,$3) RETURNING id",
        [s, actor(r), b.name],
      );
    }),
  );
  router.post(
    "/spaces/:space/shopping-lists/:id/items",
    scoped(true, async (c, r, s) => {
      const b = schema(
        r,
        z.object({
          food_id: uuid,
          needed_qty_base: qty,
          is_estimated: B.default(false),
        }),
      );
      await ensureFood(c, s, b.food_id);
      must(
        await one(
          c,
          "SELECT id FROM shopping_lists WHERE space_id=$1 AND id=$2 AND status='active'",
          [s, id(r)],
        ),
      );
      return one(
        c,
        "INSERT INTO shopping_items(space_id,list_id,food_id,needed_qty_base,is_estimated,origin) VALUES($1,$2,$3,$4,$5,'manual') RETURNING id",
        [s, id(r), b.food_id, b.needed_qty_base, b.is_estimated],
      );
    }),
  );
  router.post("/spaces/:space/shopping-lists/:id/items/bulk",scoped(true,async(c,r,s)=>{
    const b=schema(r,z.object({items:z.array(z.object({food_id:uuid,quantity_input:qty,input_unit_id:uuid,is_estimated:B.default(false)})).min(1).max(100)}));
    const list=id(r);
    must(await one(c,"SELECT id FROM shopping_lists WHERE space_id=$1 AND id=$2 AND status='active'",[s,list]));
    if(new Set(b.items.map(i=>i.food_id)).size!==b.items.length)throw new HttpError(422,"Mỗi thực phẩm chỉ xuất hiện một lần trong lần thêm.");
    const ids=[];
    for(const i of b.items){
      const needed=await resolveMeasure(c,s,i);
      ids.push((await one(c,"INSERT INTO shopping_items(space_id,list_id,food_id,needed_qty_base,is_estimated,origin) VALUES($1,$2,$3,$4,$5,'manual') RETURNING id",
        [s,list,i.food_id,needed,i.is_estimated])).id);
    }
    return {ids};
  }));
  router.post(
    "/spaces/:space/shopping-lists/:id/from-plan",
    scoped(true, async (c, r, s) => {
      const b = schema(r, z.object({ from: date, to: date }));
      const list = id(r);
      must(
        await one(
          c,
          "SELECT id FROM shopping_lists WHERE space_id=$1 AND id=$2 AND status='active'",
          [s, list],
        ),
      );
      const rows = await all(
        c,
        "SELECT * FROM meal_shortages_summary($1,$2,$3,$4,false) WHERE shortage_qty>0",
        [s, actor(r), b.from, b.to],
      );
      const existing = await all(
        c,
        "SELECT id,food_id,needed_qty_base FROM shopping_items WHERE space_id=$1 AND list_id=$2 AND imported_at IS NULL",
        [s, list],
      );
      for (const row of rows) {
        const remaining = Math.max(
          0,
          Number(row.shortage_qty) -
            existing
              .filter((i) => i.food_id === row.food_id)
              .reduce((sum, i) => sum + Number(i.needed_qty_base), 0),
        );
        if (remaining > 0)
          await all(
            c,
            "INSERT INTO shopping_items(space_id,list_id,food_id,origin,needed_qty_base) VALUES($1,$2,$3,'plan',$4)",
            [s, list, row.food_id, remaining],
          );
      }
      return { ok: true };
    }),
  );
  router.patch(
    "/spaces/:space/shopping-items/:id",
    scoped(true, async (c, r, s) => {
      const b = schema(
        r,
        z.object({
          checked: B.optional(),
          needed_qty_base: qty.optional(),
          is_estimated: B.optional(),
        }),
      );
      const old = must(
        await one(
          c,
          "SELECT * FROM shopping_items WHERE space_id=$1 AND id=$2 AND imported_at IS NULL",
          [s, id(r)],
        ),
        409,
        "Mục đã nhập kho hoặc không tồn tại.",
      );
      if (b.needed_qty_base !== undefined || b.is_estimated !== undefined)
        await all(
          c,
          "UPDATE shopping_items SET needed_qty_base=$3,is_estimated=$4 WHERE space_id=$1 AND id=$2",
          [
            s,
            id(r),
            b.needed_qty_base ?? old.needed_qty_base,
            b.is_estimated ?? old.is_estimated,
          ],
        );
      if (b.checked !== undefined)
        await all(c, "SELECT set_shopping_checked($1,$2,$3,$4)", [
          s,
          actor(r),
          id(r),
          b.checked,
        ]);
      return { ok: true };
    }),
  );
  router.delete(
    "/spaces/:space/shopping-items/:id",
    scoped(true, async (c, r, s) => {
      const item = must(
        await one(
          c,
          "DELETE FROM shopping_items WHERE space_id=$1 AND id=$2 AND imported_at IS NULL RETURNING id",
          [s, id(r)],
        ),
        409,
        "Không xóa được mục đã nhập kho.",
      );
      return item;
    }),
  );
  router.post(
    "/spaces/:space/shopping-lists/:id/confirm-purchase",
    scoped(true, async (c, r, s) => {
      const b = schema(
        r,
        z.object({
          lines: z.array(lineZ).min(1).max(100),
          request_key: uuid.optional(),
        }),
      );
      const list = id(r);
      const key = requestKey(r);
      const previous = await one(
        c,
        "SELECT id,created_by,method,status,revision,operation_id,source_fingerprint FROM intake_batches WHERE space_id=$1 AND request_key=$2",
        [s, key],
      );
      if (previous?.status === "confirmed") {
        if (
          previous.method !== "purchase" ||
          previous.created_by !== actor(r) ||
          previous.source_fingerprint !==
            digest(`${key}:${JSON.stringify(b.lines)}`) ||
          !(await one(
            c,
            "SELECT id FROM shopping_items WHERE space_id=$1 AND list_id=$2 AND imported_batch_id=$3 LIMIT 1",
            [s, list, previous.id],
          ))
        )
          throw new HttpError(409, "Khóa yêu cầu đã được dùng.");
        return { operation_id: previous.operation_id, batch_id: previous.id };
      }
      for (const l of b.lines) {
        must(
          await one(
            c,
            "SELECT id FROM shopping_items WHERE space_id=$1 AND list_id=$2 AND id=$3 AND checked_at IS NOT NULL AND imported_at IS NULL AND food_id=$4",
            [s, list, l.shopping_item_id, l.food_id],
          ),
          409,
          "Mục mua chưa đánh dấu, sai danh sách hoặc đã nhập kho.",
        );
      }
      const d = await draft(
        c,
        r,
        s,
        { method: "purchase", lines: b.lines },
        key,
      );
      const op = await one(
        c,
        "SELECT confirm_intake($1,$2,$3,$4,false) AS operation_id",
        [s, actor(r), d.id, d.revision],
      );
      return { ...op, batch_id: d.id };
    }),
  );
  router.get(
    "/spaces/:space/chat/messages",
    scoped(false, async (c, r, s) => {
      const room = await getRoom(c, s);
      const cursorTime = r.query.before_time
        ? z.string().datetime({ offset: true }).parse(r.query.before_time)
        : null;
      const cursorId = r.query.before_id ? uuid.parse(r.query.before_id) : null;
      const recalledSince = r.query.recalled_since
        ? z.string().datetime({ offset: true }).parse(r.query.recalled_since)
        : null;
      const messages = await all(
        c,
        "SELECT * FROM read_chat_messages_v15($1,$2,$3,$4,$5)",
        [
          room,
          actor(r),
          cursorTime,
          cursorId,
          limit.default(50).parse(r.query.limit),
        ],
      );
      const pins = await all(c, "SELECT * FROM read_chat_pins($1,$2)", [
        room,
        actor(r),
      ]);
      const recalled = recalledSince ? await all(c,
        "SELECT * FROM read_chat_recalled_v15($1,$2,$3)",
        [room, actor(r), recalledSince],
      ) : [];
      return {
        messages,
        recalled,
        pins,
        joined_at: (
          await one(
            c,
            "SELECT joined_at FROM space_members WHERE space_id=$1 AND user_id=$2 AND status='active'",
            [s, actor(r)],
          )
        ).joined_at,
        room_id: room,
        unread: (
          await one(c, "SELECT chat_unread_count($1,$2) AS count", [
            room,
            actor(r),
          ])
        ).count,
      };
    }),
  );
  router.post("/spaces/:space/chat/messages", async (r, res) => {
    const s = scope(r);
    const b = schema(
      r,
      z.object({
        body: nullable(z.string().trim().max(4000)),
        reply_to_id: nullable(uuid),
        request_key: uuid.optional(),
        share: nullable(
          z
            .object({
              recipe_id: uuid.optional(),
              meal_plan_id: uuid.optional(),
              shopping_list_id: uuid.optional(),
            })
            .refine((s) => Object.values(s).length === 1),
        ),
        image: nullable(
          z.object({
            mime_type: z.enum(["image/jpeg", "image/png", "image/webp"]),
            data: z.string().max(5_600_000),
          }),
        ),
      }),
    );
    const key = requestKey(r);
    let attachment = null;
    if (b.image) {
      await db.tx((c) => member(c, r, s, true));
      if (!storage) throw new HttpError(503, "Tệp ảnh chưa được cấu hình.");
      attachment = await storage.store(s, actor(r), key, b.image);
    }
    const result = await db.tx(async (c) => {
      await member(c, r, s, true);
      const room = await getRoom(c, s);
      const record = await one(
        c,
        "SELECT send_chat_message($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb) AS id",
        [
          room,
          actor(r),
          key,
          b.body ?? null,
          b.reply_to_id ?? null,
          attachment ? JSON.stringify(attachment) : null,
          b.share ? JSON.stringify(b.share) : null,
        ],
      );
      return { ...record, room_id: room };
    });
    notify(s, { room_id: result.room_id, message_id: result.id });
    res.json(result);
  });
  router.delete("/spaces/:space/chat/messages/:id", async (r, res) => {
    const s = scope(r);
    const b = schema(r, z.object({ confirm_recall: z.literal(true) }));
    const recalled = await db.tx(async (c) => {
      await member(c, r, s, true);
      return one(c, "SELECT recall_chat_message($1,$2,$3,$4) AS recalled_at", [
        await getRoom(c, s), actor(r), id(r), b.confirm_recall,
      ]);
    });
    // Refresh subscribed household peers; deliberately do not create a new
    // message notification or push delivery for a recall.
    notify(s);
    res.json({ ok: true, ...recalled });
  });
  router.get(
    "/spaces/:space/chat/messages/:id/share",
    scoped(false, async (c, r, s) =>
      must(
        await one(c, "SELECT * FROM read_chat_share($1,$2,$3)", [
          await getRoom(c, s),
          actor(r),
          id(r),
        ]),
      ),
    ),
  );
  router.put("/spaces/:space/chat/messages/:id/reactions", async (r, res) => {
    const s = scope(r);
    const b = schema(r, z.object({ reaction: text(32), enabled: B }));
    await db.tx(async (c) => {
      await member(c, r, s, true);
      await all(c, "SELECT set_chat_reaction($1,$2,$3,$4,$5)", [
        await getRoom(c, s),
        actor(r),
        id(r),
        b.reaction,
        b.enabled,
      ]);
    });
    notify(s);
    res.json({ ok: true });
  });
  router.put("/spaces/:space/chat/messages/:id/pin", async (r, res) => {
    const s = scope(r);
    const b = schema(r, z.object({ pinned: B }));
    await db.tx(async (c) => {
      await member(c, r, s, true);
      await all(c, "SELECT set_chat_pin($1,$2,$3,$4)", [
        await getRoom(c, s),
        actor(r),
        id(r),
        b.pinned,
      ]);
    });
    notify(s);
    res.json({ ok: true });
  });
  router.patch(
    "/spaces/:space/chat/read-state",
    scoped(false, async (c, r, s) => {
      const b = schema(r, z.object({ message_id: uuid }));
      await all(c, "SELECT mark_chat_read($1,$2,$3)", [
        await getRoom(c, s),
        actor(r),
        b.message_id,
      ]);
      return { ok: true };
    }),
  );
  router.get(
    "/spaces/:space/chat/messages/:id/attachments/:attachment",
    async (r, res) => {
      if (!storage) throw new HttpError(503, "Tệp ảnh chưa được cấu hình.");
      const s = scope(r),
        aid = id(r, "attachment");
      const a = await db.tx(async (c) => {
        await member(c, r, s, false);
        return must(
          (
            await all(c, "SELECT * FROM read_chat_attachments($1,$2,$3)", [
              await getRoom(c, s),
              actor(r),
              id(r),
            ])
          ).find((a) => a.id === aid),
        );
      });
      const bytes = await storage.read(a.object_key);
      // Recheck after storage I/O; a concurrent recall or membership loss must
      // not leak an attachment fetched with stale authorization.
      await db.tx(async (c) => {
        await member(c, r, s, false);
        must((await one(c, "SELECT can_read_chat_message($1,$2,$3) AS allowed", [
          await getRoom(c, s), actor(r), id(r),
        ]))?.allowed, 403, "Tin nhắn không còn khả dụng.");
      });
      res.set("Content-Type", a.mime_type);
      res.set("Cache-Control", "private, no-store");
      res.send(bytes);
    },
  );
  router.patch(
    "/spaces/:space/chat/mute",
    scoped(false, async (c, r, s) => {
      const b = schema(
        r,
        z.object({
          muted: B,
          muted_until: nullable(z.string().datetime({ offset: true })),
        }),
      );
      await all(c, "SELECT set_chat_mute($1,$2,$3,$4)", [
        await getRoom(c, s),
        actor(r),
        b.muted,
        b.muted_until ?? null,
      ]);
      return { ok: true };
    }),
  );
  router.get(
    "/notifications",
    self((c, r) =>
      all(
        c,
        "SELECT n.*,l.remaining_qty AS lot_remaining_qty FROM read_notifications($1,100) n LEFT JOIN notification_preferences p ON p.user_id=n.user_id AND p.kind=n.kind LEFT JOIN inventory_lots l ON l.id=n.lot_id AND l.space_id=n.space_id WHERE coalesce(p.in_app_enabled,true)",
        [actor(r)],
      ),
    ),
  );
  router.patch(
    "/notifications/:id",
    self(async (c, r) => {
      await all(c, "SELECT mark_notification_read($1,$2)", [actor(r), id(r)]);
      return { ok: true };
    }),
  );
  router.get(
    "/me/notification-preferences",
    self((c, r) =>
      all(c, "SELECT * FROM notification_preferences WHERE user_id=$1", [
        actor(r),
      ]),
    ),
  );
  router.put(
    "/me/notification-preferences",
    self(async (c, r) => {
      const b = schema(
        r,
        z.object({
          kind: z.enum([
            "expiry",
            "reference_date",
            "low_stock",
            "meal_reminder",
            "chat",
          ]),
          in_app_enabled: B,
          push_enabled: B,
          quiet_from: nullable(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)),
          quiet_until: nullable(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)),
        }),
      );
      return one(
        c,
        "INSERT INTO notification_preferences(user_id,kind,in_app_enabled,push_enabled,quiet_from,quiet_until) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(user_id,kind) DO UPDATE SET in_app_enabled=EXCLUDED.in_app_enabled,push_enabled=EXCLUDED.push_enabled,quiet_from=EXCLUDED.quiet_from,quiet_until=EXCLUDED.quiet_until RETURNING *",
        [
          actor(r),
          b.kind,
          b.in_app_enabled,
          b.push_enabled,
          b.quiet_from ?? null,
          b.quiet_until ?? null,
        ],
      );
    }),
  );
  router.post(
    "/push-subscriptions",
    self(async (c, r) => {
      if (config.pushConfigured === false || !config.vapidPublicKey)
        throw new HttpError(503, "Push chưa được cấu hình.");
      const b = schema(
        r,
        z.object({
          id: uuid.optional(),
          endpoint: z.string().url().max(2048)
            .refine(isAllowedPushEndpoint, "Nhà cung cấp push không hỗ trợ"),
          keys: z.object({
            p256dh: z.string().regex(/^[\w-]{20,200}$/),
            auth: z.string().regex(/^[\w-]{16,100}$/),
          }),
        }),
      );
      if (b.id) {
        const current = await one(
          c,
          "UPDATE push_subscriptions SET enabled=true,endpoint=$3,p256dh=$4,auth_secret=$5,last_seen_at=now() WHERE user_id=$1 AND id=$2 RETURNING id",
          [actor(r), b.id, b.endpoint, b.keys.p256dh, b.keys.auth],
        );
        if (!current)
          throw new HttpError(404, "Không tìm thấy đăng ký thiết bị.");
        return current;
      }
      const registrationId = pushRegistrationId(actor(r), b.endpoint);
      const created = await one(c,
        "INSERT INTO push_subscriptions(id,user_id,endpoint,p256dh,auth_secret) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING RETURNING id",
        [registrationId, actor(r), b.endpoint, b.keys.p256dh, b.keys.auth]);
      if (created) return created;
      // Retry after a lost response or reload; only own row can be refreshed.
      return must(await one(c,
        "UPDATE push_subscriptions SET enabled=true,endpoint=$3,p256dh=$4,auth_secret=$5,last_seen_at=now() WHERE user_id=$1 AND id=$2 RETURNING id",
        [actor(r), registrationId, b.endpoint, b.keys.p256dh, b.keys.auth]), 409,
        "Đăng ký đã xung đột. Hãy tạo lại đăng ký thiết bị.");
    }),
  );
  router.delete(
    "/push-subscriptions/:id",
    self(async (c, r) => {
      await all(
        c,
        "UPDATE push_subscriptions SET enabled=false WHERE user_id=$1 AND id=$2",
        [actor(r), id(r)],
      );
      return { ok: true };
    }),
  );
  router.get(
    "/spaces/:space/stats",
    scoped(false, async (c, r, s) => {
      const from = date.parse(r.query.from),
        to = date.parse(r.query.to);
      if (from > to) throw new HttpError(422, "Khoảng ngày không hợp lệ.");
      const discardOffset = z.coerce.number().int().nonnegative().max(1000000000).default(0).parse(r.query.discard_offset);
      const discarded = await all(c,
        `SELECT m.id,m.created_at,m.is_estimated,-m.delta_qty AS quantity,m.cost_amount,m.currency,o.reason,f.name AS food_name,u.symbol AS unit_symbol,
          to_char(m.created_at AT TIME ZONE sp.timezone,'YYYY-MM-DD"T"HH24:MI:SS') AS local_timestamp
          FROM inventory_movements m JOIN stock_operations o ON o.id=m.operation_id AND o.space_id=m.space_id
          JOIN inventory_lots l ON l.id=m.lot_id AND l.space_id=m.space_id
          JOIN foods f ON f.id=l.food_id JOIN units u ON u.id=f.base_unit_id JOIN spaces sp ON sp.id=m.space_id
          WHERE m.space_id=$1 AND o.kind='discard' AND m.delta_qty<0
          AND (m.created_at AT TIME ZONE sp.timezone)::date BETWEEN $2 AND $3
          ORDER BY m.created_at DESC,m.id DESC LIMIT 101 OFFSET $4`,
        [s, from, to, discardOffset]);
      return {
        discarded: discarded.slice(0,100),
        discarded_has_more: discarded.length>100,
        discarded_offset: discardOffset,
        by_unit: await all(
          c,
          `SELECT unit_symbol,kind,sum(quantity_in) AS quantity_in,sum(quantity_out) AS quantity_out,count(*) AS row_count FROM inventory_activity_daily WHERE space_id=$1 AND local_date BETWEEN $2 AND $3 GROUP BY unit_symbol,kind ORDER BY unit_symbol,kind`,
          [s, from, to],
        ),
        by_category: await all(
          c,
          `SELECT c.name AS category,unit_symbol,kind,sum(quantity_in) AS quantity_in,sum(quantity_out) AS quantity_out FROM inventory_activity_daily d JOIN categories c ON c.id=d.category_id WHERE d.space_id=$1 AND local_date BETWEEN $2 AND $3 GROUP BY c.name,unit_symbol,kind ORDER BY c.name,unit_symbol,kind`,
          [s, from, to],
        ),
        costs: await all(
          c,
          `SELECT currency,kind,sum(known_cost_amount) AS known_cost_amount,sum(unknown_cost_movements) AS unknown_cost_movements FROM inventory_activity_daily WHERE space_id=$1 AND local_date BETWEEN $2 AND $3 GROUP BY kind,currency ORDER BY kind,currency`,
          [s, from, to],
        ),
        daily: await all(
          c,
          "SELECT to_char(local_date,'YYYY-MM-DD') AS day,kind,unit_symbol,sum(quantity_in) AS quantity_in,sum(quantity_out) AS quantity_out FROM inventory_activity_daily WHERE space_id=$1 AND local_date BETWEEN $2 AND $3 GROUP BY local_date,kind,unit_symbol ORDER BY local_date",
          [s, from, to],
        ),
      };
    }),
  );
  return router;
}
function stableUUID(s) {
  const h = createHash("sha256").update(s).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
function deterministicAnswer(data, facts) {
  const choices=assistantRecipeChoices(data);
  const top = choices.ranked.slice(0, 3);
  const format = (r) =>
    `${r.name} (${r.cook_minutes ?? "?"} phút) — ${
      r.availability === "covered"
        ? "đủ nguyên liệu theo kho"
        : r.availability === "estimated"
          ? "cần kiểm tra lượng ước tính"
          : `thiếu ${r.ingredients
              .filter((i) => !i.optional && i.shortage > 0)
              .map((i) => `${i.food_name}: ${i.shortage} ${i.unit_symbol}`)
              .join("; ")}`
    }`+(r.dislikedFoodNames?.length?" (lựa chọn phụ, có nguyên liệu không thích: "+r.dislikedFoodNames.join(", ")+")":"");
  return [
    `Dựa trên kho hiện tại, với ${data.servings} phần ăn:`,
    ...(data.savedPreferences&&(data.savedPreferences.excluded.length||data.savedPreferences.disliked.length||data.savedPreferences.liked.length)?[`Đã áp dụng khẩu vị đã lưu của ${data.savedPreferences.dinerCount} người ăn; loại nguyên liệu cần tránh và ưu tiên món khác nếu có nguyên liệu không thích.`]:[]),
    ...(data.plantBasedOnly?["Điều kiện lượt này: món chay từ thực vật; kiểm tra nhãn và gia vị trước khi dùng."]:[]),
    ...(data.dietaryGroups?.length?["Điều kiện đã áp dụng: "+data.dietaryGroups.map(g=>GROUP_LABELS[g]).join("; ")]:[]),
    ...(data.temporaryFoodNames?.length?["Nguyên liệu tránh thêm lượt này: "+data.temporaryFoodNames.join(", ")]:[]),
    ...(data.needsReview?.length?[`Đã tách ${data.needsReview.length} món cần kiểm tra thành phần; chưa đưa vào gợi ý.`]:[]),
    ...(facts?.expiry_focus && !data.plantBasedOnly ? [
      `Kiểm tra hạn trong ${facts.expiry_window_days} ngày, tính từ ${facts.snapshot_date}:`,
      ...(facts.expiring_lots.length ? facts.expiring_lots.slice(0,10).map(l => {
        const label={actual_due_soon:"hạn trên nhãn",reference_soon:"mốc tham khảo",actual_expired:"ĐÃ quá hạn trên nhãn — không đề xuất nấu",reference_past:"đã qua mốc tham khảo — cần kiểm tra"}[l.status];
        return `• ${l.food_name}: ${l.is_estimated?"~":""}${l.quantity} ${l.unit_symbol} (${label}: ${l.actual_expiry_on??l.reference_use_by_on})`;
      }) : ["Không có lô đã biết ngày thuộc cửa sổ này."]),
      ...(facts.expiring_lots.length>10?[`Còn ${facts.expiring_lots.length-10} nhóm lô, xem bảng kiểm tra đầy đủ bên dưới.`]:[]),
      `${facts.expiry_summary.unknown_date??0} nhóm lô chưa rõ ngày; không thể kết luận hết hạn hay còn an toàn.`,
      "Món đã được thuật toán kiểm tra:",
    ]:[]),
    ...(facts?.meal_focus && !data.plantBasedOnly ? [
      "Nhu cầu thực đơn đang hoạt động trong 7 ngày tới (tính theo FEFO):",
      ...(facts.upcomingMeals.length ? facts.shortages.filter(x=>Number(x.shortage_qty)>0).length
        ? facts.shortages.filter(x=>Number(x.shortage_qty)>0).slice(0,15).map(x=>`• ${x.food_name}: thiếu ${x.shortage_qty} ${x.unit_symbol}`)
        : ["Không có lượng thiếu theo các bữa đang lập; vẫn cần kiểm tra các lô ước tính hoặc chưa rõ ngày."]
        : ["Chưa có bữa được lập trong thực đơn đang hoạt động."]),
      ...(facts.shortages.some(x=>Number(x.estimated_allocated_qty)>0||Number(x.unknown_date_allocated_qty)>0) ?
         ["Một số lượng dự kiến lấy từ lô ước tính hoặc chưa rõ ngày, cần kiểm tra."]:[]),
      ...(facts.shortages.filter(x=>Number(x.shortage_qty)>0).length>15?["Còn nguyên liệu khác cần mua, xem danh sách thiếu đầy đủ ở trang thực đơn."]:[]),
      "Món gợi ý thêm:",
    ]:[]),
    ...(top.length
      ? top.map(format)
      : ["Chưa có món đáp ứng chắc chắn mục tiêu của bạn."]),
    ...(choices.nearMatches.length
      ? [
          "Món gần phù hợp (cần kiểm tra hoặc mua thêm):",
          ...choices.nearMatches.slice(0, 3).map(format),
        ]
      : []),
    data.priceNotice,
    "Kiểm tra tình trạng thực tế, hạn ghi trên nhãn và dị ứng trước khi nấu.",
  ]
    .filter(Boolean)
    .join("\n");
}
