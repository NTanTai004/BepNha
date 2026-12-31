import { all } from "./db.mjs";
import { HttpError } from "./validation.mjs";
import { effectiveRules, uniqueGroups, recipeRule } from "../shared/dietary.mjs";
import { clearPlantRecipe } from "../shared/plant-based.mjs";
import { summarizeSavedPreferences, hardPreferenceTerms, preferenceFit, comparePreferenceTier } from "./personalization.mjs";
export const goals = ["use_soon", "no_purchase", "quick", "budget", "taste"];
const weights = {
  use_soon: [0.45, 0.35, 0.1, 0.1],
  no_purchase: [0.75, 0.1, 0.1, 0.05],
  quick: [0.35, 0.1, 0.1, 0.45],
  budget: [0.4, 0.15, 0.1, 0.05],
  taste: [0.35, 0.1, 0.45, 0.1],
};
const n = (x) => Number(x ?? 0);
const round = (n) => Math.round(n * 1e6) / 1e6;
// Reused by read-only sequential meal-plan simulation to match existing FEFO
// scoring rules exactly (actual label expiry outranks the reference date).
export const eligibleLotOn = (l,day) =>
  l.acquired_on <= day &&
  (!l.actual_expiry_on || l.actual_expiry_on >= day) &&
  (l.actual_expiry_on || !l.reference_use_by_on || l.reference_use_by_on >= day);
export const fefoOrder = (a,b) =>
  (a.actual_expiry_on || a.reference_use_by_on || "9999-12-31")
    .localeCompare(b.actual_expiry_on || b.reference_use_by_on || "9999-12-31") ||
  String(a.acquired_on).localeCompare(String(b.acquired_on)) ||
  String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")) ||
  String(a.id ?? "").localeCompare(String(b.id ?? ""));

export function scoreRecipes(
  recipes,
  ingredients,
  lots,
  prefs,
  goal,
  servings,
  maxMinutes,
  today,
  { dietaryGroups = [], steps = [], temporaryFoods=[], plantBasedOnly=false, dinerCount=1 } = {},
) {
  const byFood = new Map();
  for (const l of lots) {
    const a = byFood.get(l.food_id) ?? [];
    a.push(l);
    byFood.set(l.food_id, a);
  }
  const allPrefs=[...prefs,...temporaryFoods.map(f=>({food_id:f.id,food_name:f.name,preference:"avoid"}))];
  const rules=effectiveRules(allPrefs,dietaryGroups);
  rules.excludedNames=hardPreferenceTerms(allPrefs);
  const savedPreferences=summarizeSavedPreferences(prefs,dinerCount);
  const needsReview=[], excludedCount={value:0};
  const ranked = [];
  for (const r of recipes) {
    const raw = ingredients.filter((i) => i.recipe_id === r.id);
    if (
      !raw.length ||
      (maxMinutes && (!r.cook_minutes || r.cook_minutes > maxMinutes))
    )
      continue;
    const recipeSteps=steps.filter(x=>x.recipe_id===r.id);
    if(plantBasedOnly&&!clearPlantRecipe(r,raw,recipeSteps)){excludedCount.value++;continue;}
    const decision=recipeRule(r,raw,recipeSteps,rules);
    if(decision.status==="excluded"){excludedCount.value++;continue;}
    if(decision.status==="review"){needsReview.push({id:r.id,name:r.name,reasons:decision.reasons});continue;}
    const ing = raw.map((i) => {
      const req = round((n(i.quantity_base) * servings) / n(r.base_servings));
      const ls = (byFood.get(i.food_id) ?? []).filter(l=>eligibleLotOn(l,today));
      const total = ls.reduce((a, l) => a + n(l.remaining_qty), 0),
        known = ls
          .filter((l) => !l.is_estimated)
          .reduce((a, l) => a + n(l.remaining_qty), 0);
      const near = ls
        .filter((l) => {
          const d = l.actual_expiry_on || l.reference_use_by_on;
          return d && (Date.parse(d) - Date.parse(today)) / 86400000 <= 3;
        })
        .reduce((a, l) => a + n(l.remaining_qty), 0);
      // Value only the required portion of eligible lots, in the same FEFO order as cooking.
      const ordered = [...ls].sort(fefoOrder);
      let remaining = req,
        cost = 0,
        priceKnown = true;
      for (const lot of ordered) {
        if (remaining <= 0) break;
        const take = Math.min(remaining, n(lot.remaining_qty));
        if (take <= 0) continue;
        if (
          lot.is_estimated ||
          lot.total_price == null ||
          lot.currency?.trim() !== "VND" ||
          n(lot.original_qty) <= 0
        )
          priceKnown = false;
        else cost += (n(lot.total_price) * take) / n(lot.original_qty);
        remaining = round(remaining - take);
      }
      if (remaining > 0) priceKnown = false;
      return {
        ...i,
        costVnd: priceKnown ? Math.round(cost) : null,
        required: req,
        available: round(total),
        known: round(known),
        shortage: round(Math.max(0, req - total)),
        estimated: total >= req && known < req,
        near: Math.min(1, near / req),
        coverage: Math.min(1, total / req),
      };
    });
    const reqs = ing.filter((i) => !i.optional);
    const count = Math.max(1, reqs.length);
    const cov = reqs.reduce((s, i) => s + i.coverage, 0) / count;
    const soon = reqs.reduce((s, i) => s + i.near, 0) / count;
    const fit=preferenceFit(r,ing,recipeSteps,prefs,savedPreferences);
    const taste = Math.max(0, Math.min(1,0.5+(fit.likeMatches-fit.dislikeMatches)/count));
    const quick = r.cook_minutes ? Math.max(0, 1 - r.cook_minutes / 120) : 0;
    const w = weights[goal] ?? weights.use_soon;
    const score =
      (cov * w[0] + soon * w[1] + taste * w[2] + quick * w[3]) /
      w.reduce((a, b) => a + b, 0);
    const availability = reqs.some((i) => i.shortage > 0)
      ? "shortage"
      : reqs.some((i) => i.estimated)
        ? "estimated"
        : "covered";
    ranked.push({
      ...r,
      servings,
      ingredients: ing,
      ...fit,
      availability,
      score: Math.round(score * 100),
      priceKnown: reqs.length > 0 && reqs.every((i) => i.costVnd !== null),
      estimatedCostVnd:
        reqs.length > 0 && reqs.every((i) => i.costVnd !== null)
          ? reqs.reduce((sum, i) => sum + i.costVnd, 0)
          : null,
      // raw base component is used only before returning public output.
      baseScore: score,
    });
  }
  const knownCosts = ranked
    .filter((r) => r.priceKnown)
    .map((r) => r.estimatedCostVnd);
  if (goal === "budget" && knownCosts.length >= 2) {
    const min = Math.min(...knownCosts),
      max = Math.max(...knownCosts);
    for (const r of ranked) {
      if (!r.priceKnown) continue;
      const saving =
        max === min ? 0.5 : (max - r.estimatedCostVnd) / (max - min);
      r.score = Math.round((r.baseScore * 0.7 + saving * 0.3) * 100);
    }
  }
  ranked.forEach((r) => delete r.baseScore);
  ranked.sort(
    (a, b) => comparePreferenceTier(a,b) || b.score - a.score || a.name.localeCompare(b.name, "vi"),
  );
  return {
    goal,
    servings,
    savedPreferences,
    ...(plantBasedOnly?{plantBasedOnly:true}:{}),
    dietaryGroups: rules.groups,
    temporaryFoodNames:temporaryFoods.map(f=>f.name),
    excludedCount:excludedCount.value,
    needsReview,
    ranked:
      goal === "no_purchase"
        ? ranked.filter((r) => r.availability === "covered")
        : ranked,
    nearMatches:
      goal === "no_purchase"
        ? ranked.filter((r) => r.availability !== "covered")
        : [],
    priceNotice:
      goal === "budget"
        ? knownCosts.length < 2
          ? "Chưa đủ dữ liệu giá để so sánh tiết kiệm; đã chuẩn hóa lại trọng số."
          : knownCosts.length < ranked.length
            ? "Chỉ chấm điểm chi phí cho món có đủ giá theo lô; các món khác dùng trọng số đã chuẩn hóa. Giá trị nguyên liệu tại kho, không phải giá mua hiện tại."
            : "Xếp hạng tiết kiệm theo giá vốn tham khảo của lượng nguyên liệu bắt buộc trong kho, không phải giá mua hiện tại."
        : null,
  };
}
export async function loadSuggestionInputs(
  c,
  space,
  actor,
  { goal = "use_soon", servings = 2, maxMinutes, memberIds = [], dietaryGroups = [], temporaryFoodIds=[] } = {},
) {
  const recipes = await all(
    c,
    "SELECT id,name,source,base_servings,cook_minutes,visibility FROM recipes WHERE validation_status='validated' AND (visibility='public' OR (space_id=$1 AND (visibility='space' OR created_by=$2))) ORDER BY name",
    [space, actor],
  );
  const ingredients = await all(
    c,
    "SELECT ri.*,f.name AS food_name,u.symbol AS unit_symbol FROM recipe_ingredients ri JOIN foods f ON f.id=ri.food_id JOIN units u ON u.id=f.base_unit_id WHERE ri.recipe_id=ANY($1::uuid[])",
    [recipes.map((r) => r.id)],
  );
  const steps = await all(c,"SELECT recipe_id,instruction FROM recipe_steps WHERE recipe_id=ANY($1::uuid[])",[recipes.map(r=>r.id)]);
  const lots = await all(
    c,
    "SELECT id,food_id,remaining_qty,original_qty,total_price,currency,created_at,is_estimated,to_char(acquired_on,'YYYY-MM-DD') AS acquired_on,to_char(actual_expiry_on,'YYYY-MM-DD') AS actual_expiry_on,to_char(reference_use_by_on,'YYYY-MM-DD') AS reference_use_by_on FROM inventory_lots WHERE space_id=$1 AND remaining_qty>0",
    [space],
  );
  const {prefs,groups,activeUsers}=await loadDietaryPreferences(c,space,actor,memberIds,dietaryGroups);
  const temporaryFoods=temporaryFoodIds.length?await all(c,"SELECT id,name FROM foods WHERE active AND (space_id IS NULL OR space_id=$1) AND id=ANY($2::uuid[])",[space,temporaryFoodIds]):[];
  if(temporaryFoods.length!==new Set(temporaryFoodIds).size)throw new HttpError(422,"Thực phẩm cần tránh không thuộc danh mục của kho.","DIETARY_FOOD_SCOPE");
  const [calendar] = await all(
    c,
    "SELECT to_char(local_day($1),'YYYY-MM-DD') AS today,kind,timezone FROM spaces WHERE id=$1",
    [space],
  );
  return {recipes,ingredients,steps,lots,prefs,groups,activeUsers,temporaryFoods,...calendar};
}

export async function suggestions(
  c,space,actor,
  {goal="use_soon",servings=2,maxMinutes,memberIds=[],dietaryGroups=[],temporaryFoodIds=[],plantBasedOnly=false}={}
) {
  const {recipes,ingredients,steps,lots,prefs,groups,activeUsers,temporaryFoods,today}=await loadSuggestionInputs(
    c,space,actor,{memberIds,dietaryGroups,temporaryFoodIds});
  return {...scoreRecipes(
    recipes,
    ingredients,
    lots,
    prefs,
    goal,
    servings,
    maxMinutes,
    today,
    {dietaryGroups:groups,steps,temporaryFoods,plantBasedOnly,dinerCount:activeUsers.length},
  ),preferenceGuardTerms:hardPreferenceTerms(prefs),dinerIds:activeUsers.filter(id=>id!==actor)};
}

export async function loadDietaryPreferences(c,space,actor,memberIds=[],dietaryGroups=[]){
  const users=[...new Set([actor,...memberIds])];
  const prefs = await all(
    c,
    "SELECT p.food_id,p.preference,f.name AS food_name,ARRAY(SELECT fa.alias FROM food_aliases fa WHERE fa.food_id=f.id ORDER BY fa.alias) AS aliases FROM user_food_preferences p JOIN foods f ON f.id=p.food_id JOIN space_members m ON m.user_id=p.user_id JOIN app_users u ON u.id=m.user_id AND u.disabled_at IS NULL WHERE m.space_id=$1 AND m.status='active' AND p.user_id=ANY($2::uuid[]) AND (f.space_id IS NULL OR f.space_id=$1)",
    [space, users],
  );
  const saved = await all(c,"SELECT up.dietary_groups FROM user_preferences up JOIN space_members m ON m.user_id=up.user_id JOIN app_users u ON u.id=m.user_id AND u.disabled_at IS NULL WHERE m.space_id=$1 AND m.status='active' AND up.user_id=ANY($2::uuid[])",[space,users]);
  const memberRows=await all(c,"SELECT m.user_id FROM space_members m JOIN app_users u ON u.id=m.user_id AND u.disabled_at IS NULL WHERE m.space_id=$1 AND m.status='active' AND m.user_id=ANY($2::uuid[])",[space,users]);
  return {prefs,activeUsers:memberRows.map(x=>x.user_id),groups:uniqueGroups([...dietaryGroups,...saved.flatMap(x=>x.dietary_groups??[])])};
}
