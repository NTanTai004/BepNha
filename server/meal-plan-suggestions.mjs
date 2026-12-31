// Read-only chronological draft. The same ranking/ingredient rules used for
// single recipes are applied at every requested date and selected meal slot.
import {all} from "./db.mjs";
import {HttpError} from "./validation.mjs";
import {loadSuggestionInputs,scoreRecipes,eligibleLotOn,fefoOrder} from "./recommendations.mjs";
import {comparePreferenceTier} from "./personalization.mjs";
export const planSlots=["breakfast","lunch","dinner"];
const round=n=>Math.round(n*1e6)/1e6;
export const addCalendarDays=(day,days)=>{
  const d=new Date(day+"T12:00:00Z");
  d.setUTCDate(d.getUTCDate()+days);
  if(!Number.isFinite(d.getTime()))return null;
  const value=d.toISOString();
  return /^\d{4}-\d{2}-\d{2}T/.test(value)?value.slice(0,10):null;
};
export const MAX_PLAN_DAYS=7;
export const MAX_PLAN_AHEAD=90;
const availabilityOrder={covered:0,estimated:1,shortage:2};

// All mutation is to newly copied in-memory quantities, never SQL lots.
function reserve(lots,foodId,quantity,date){
  let pending=Number(quantity);
  for(const lot of lots.filter(l=>l.food_id===foodId&&Number(l.remaining_qty)>0&&eligibleLotOn(l,date)).sort(fefoOrder)){
    if(pending<=0)break;
    const take=Math.min(pending,Number(lot.remaining_qty));
    lot.remaining_qty=round(Number(lot.remaining_qty)-take);
    pending=round(pending-take);
  }
  return pending;
}
function slotKey(day,slot){return day+":"+planSlots.indexOf(slot);}

export async function suggestMealPlan(c,space,actor,request){
  const data=await loadSuggestionInputs(c,space,actor,request);
  const {today,timezone}=data;
  const start=request.start_on,days=request.days;
  if(!Number.isInteger(days)||days<1||days>MAX_PLAN_DAYS||start<today||start>addCalendarDays(today,MAX_PLAN_AHEAD))
    throw new HttpError(422,"Chọn ngày từ hôm nay và tối đa 7 ngày liên tiếp, trong 90 ngày tới.","PLAN_SUGGESTION_RANGE");
  const end=addCalendarDays(start,days-1);
  if(end>addCalendarDays(today,MAX_PLAN_AHEAD))
    throw new HttpError(422,"Ngày kết thúc phải nằm trong 90 ngày tới.","PLAN_SUGGESTION_RANGE");
  const selected=new Set(request.slots);
  if(!selected.size||selected.size!==request.slots.length||request.slots.some(s=>!planSlots.includes(s)))
    throw new HttpError(422,"Chọn ít nhất một bữa hợp lệ, không trùng.","PLAN_SUGGESTION_SLOTS");
  if(new Set([actor,...(request.memberIds??[])]).size!==data.activeUsers.length)
    throw new HttpError(422,"Có thành viên không còn ở trong không gian này.","PLAN_SUGGESTION_DINERS");

  // Include current active, not-yet-cooked meals from today through the selected
  // horizon in the same virtual stock ledger. Past meals and inactive drafts
  // never reserve inventory. No lot or meal records are modified.
  const existing=await all(c,
    "SELECT to_char(e.meal_on,'YYYY-MM-DD') AS meal_on,e.slot,e.id AS entry_id,i.food_id,i.planned_qty_base "+
    "FROM meal_entries e JOIN meal_plans p ON p.id=e.plan_id AND p.space_id=e.space_id "+
    "JOIN meal_entry_ingredients i ON i.meal_entry_id=e.id AND i.space_id=e.space_id "+
    "WHERE e.space_id=$1 AND p.status='active' AND e.status='planned' AND NOT i.optional "+
    "AND e.meal_on BETWEEN $2::date AND $3::date "+
    "ORDER BY e.meal_on,CASE e.slot WHEN 'breakfast' THEN 0 WHEN 'lunch' THEN 1 ELSE 2 END,e.created_at,e.id,i.food_id",
  [space,today,end]);
  const lots=data.lots.map(l=>({...l}));
  // Household plans must not expose/use a private recipe of a member.
  const recipes=data.recipes.filter(r=>!(data.kind==="household"&&r.visibility==="private"));
  const {goal,servings,maxMinutes}=request;
  const entries=[],unfilled=[],options=new Map(),uses=new Map(),consideredExisting=new Set();
  let existingIndex=0,dietResult=null;
  for(let i=0;i<days;i++){
    const day=addCalendarDays(start,i);
    for(const slot of planSlots.filter(s=>selected.has(s))){
      const key=slotKey(day,slot);
      // Apply earlier or same-slot active plan needs before considering any
      // additional dish in this slot. Later slots are processed chronologically.
      while(existingIndex<existing.length&&slotKey(existing[existingIndex].meal_on,existing[existingIndex].slot)<=key){
        const e=existing[existingIndex++];
        reserve(lots,e.food_id,e.planned_qty_base,e.meal_on);
        consideredExisting.add(e.entry_id);
      }
      const scored=scoreRecipes(recipes,data.ingredients,lots,data.prefs,goal,servings,maxMinutes,day,{
        dietaryGroups:data.groups,steps:data.steps,temporaryFoods:data.temporaryFoods,dinerCount:data.activeUsers.length
      });
      dietResult??=scored;
      const ranked=scored.ranked.filter(r=>r.ingredients.every(i=>Number.isFinite(i.required)&&i.required>0));
      for(const r of ranked)options.set(r.id,{id:r.id,name:r.name,dislikedFoodNames:r.dislikedFoodNames,likedFoodNames:r.likedFoodNames});
      const sorted=[...ranked].sort((a,b)=>
        availabilityOrder[a.availability]-availabilityOrder[b.availability]||
        comparePreferenceTier(a,b)||
        (b.score-8*(uses.get(b.id)??0))-(a.score-8*(uses.get(a.id)??0))||
        a.name.localeCompare(b.name,"vi")||a.id.localeCompare(b.id)
      );
      const recipe=sorted[0];
      if(!recipe){
        unfilled.push({meal_on:day,slot,reason:scored.nearMatches.length?"insufficient_known_stock":"no_eligible_recipe"});
        continue;
      }
      entries.push({
        recipe_id:recipe.id,name:recipe.name,meal_on:day,slot,servings,availability:recipe.availability,
        dislikedFoodNames:recipe.dislikedFoodNames,likedFoodNames:recipe.likedFoodNames,
        shortage_items:recipe.ingredients.filter(i=>!i.optional&&i.shortage>0).map(i=>({
          food_name:i.food_name,unit_symbol:i.unit_symbol,required:i.required,available:i.available,shortage:i.shortage
        })),
      });
      uses.set(recipe.id,(uses.get(recipe.id)??0)+1);
      for(const ing of recipe.ingredients.filter(i=>!i.optional))
        reserve(lots,ing.food_id,ing.required,day);
    }
  }
  return {
    today,timezone,start_on:start,end_on:end,days,slots:planSlots.filter(s=>selected.has(s)),
    period_type:days===1?"day":days===7?"week":"custom",
    goal,servings,requested_slots:days*selected.size,entries,unfilled,
    recipe_options:[...options.values()].sort((a,b)=>a.name.localeCompare(b.name,"vi")),
    dietaryGroups:dietResult?.dietaryGroups??data.groups,
    savedPreferences:dietResult?.savedPreferences,
    excludedCount:dietResult?.excludedCount??0,needsReview:dietResult?.needsReview??[],
    temporaryFoodNames:dietResult?.temporaryFoodNames??[],
    dinerIds:data.activeUsers.filter(id=>id!==actor),
    existing_meals_considered:consideredExisting.size,
    notice:"Ước tính lần lượt theo ngày/bữa và FEFO, có tính các bữa dự kiến đang hoạt động trước/cùng bữa. Không giữ chỗ, không lưu, không trừ kho; kiểm tra lại lượng, hạn và thành phần thực tế."
  };
}
