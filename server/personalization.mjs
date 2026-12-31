// Aggregate the saved food preferences of the current, scoped diners.
// Never serialize a member identifier, health reason, or private note here.
import {normalized,legacyGroups,classifyFood} from "../shared/dietary.mjs";

const sortedUnique = (values) => [...new Map(values.filter(x=>normalized(x)).map(x=>[normalized(x),String(x)])).values()]
  .sort((a,b)=>a.localeCompare(b,"vi"));
const containsName = (text,name) => !!normalized(name)&&(" "+normalized(text)+" ").includes(" "+normalized(name)+" ");
const hard = p => p.preference==="avoid"||p.preference==="allergy";

// Generic "Cá/Hải sản/đồ cay" uses the established broad vocabulary for
// preferences too, but MUST NOT be promoted to a hard dietary exclusion.
export function containsSoftDislike(text,names=[]) {
  const groups=classifyFood(text).groups;
  return names.some(name=>{
    const broad=legacyGroups(name);
    return broad.length?broad.some(g=>groups.includes(g)):containsName(text,name);
  });
}

export function hardPreferenceTerms(prefs=[]) {
  return sortedUnique(prefs.filter(hard).flatMap(p=>[p.food_name,...(p.aliases??[])]));
}

export function summarizeSavedPreferences(prefs=[],dinerCount=1) {
  const excluded=sortedUnique(prefs.filter(hard).map(p=>p.food_name));
  const hardIds=new Set(prefs.filter(hard).map(p=>p.food_id));
  const hardTerms=hardPreferenceTerms(prefs);
  const dislikedRows=prefs.filter(p=>p.preference==="dislike"&&!hardIds.has(p.food_id)&&!hardTerms.some(x=>containsName(p.food_name,x)));
  const disliked=sortedUnique(dislikedRows.map(p=>p.food_name));
  const dislikedIds=new Set(dislikedRows.map(p=>p.food_id));
  const liked=sortedUnique(prefs.filter(p=>p.preference==="like"&&!hardIds.has(p.food_id)&&!dislikedIds.has(p.food_id)&&
    !hardTerms.some(x=>containsName(p.food_name,x))&&!containsSoftDislike(p.food_name,disliked)).map(p=>p.food_name));
  return {dinerCount,excluded,disliked,liked};
}

export function preferenceFit(recipe,ingredients,steps,prefs=[],summary=summarizeSavedPreferences(prefs)) {
  const dislikedRows=prefs.filter(p=>p.preference==="dislike"), likedRows=prefs.filter(p=>p.preference==="like");
  const matchedDisliked=[],matchedLiked=[];
  let dislikeMatches=0,likeMatches=0;
  for(const i of ingredients) {
    const name=i.food_name??i.name;
    const isDisliked=dislikedRows.some(p=>p.food_id===i.food_id)||
      containsSoftDislike(name,summary.disliked);
    const isLiked=likedRows.some(p=>p.food_id===i.food_id)||
      containsSoftDislike(name,summary.liked);
    if(isDisliked) {dislikeMatches++;matchedDisliked.push(name);}
    else if(isLiked) {likeMatches++;matchedLiked.push(name);}
  }
  // Flag a preference named only in the title/steps, instead of a silent
  // recommendation that appears to contradict the saved dislike.
  const fields=[recipe?.name,...steps.map(s=>s.instruction??s)];
  for(const name of summary.disliked)if(fields.some(x=>containsSoftDislike(x,[name]))&&
      !matchedDisliked.some(x=>containsSoftDislike(x,[name]))) {
    dislikeMatches++;matchedDisliked.push(name);
  }
  return {dislikedFoodNames:sortedUnique(matchedDisliked),likedFoodNames:sortedUnique(matchedLiked),dislikeMatches,likeMatches};
}

// Within the same inventory/availability class, neutral/preferred recipes
// rank before disliked ones. Disliked recipes remain available as choices.
export const hasDisliked = (recipe) => Number(recipe.dislikeMatches??recipe.dislikedFoodNames?.length??0)>0;
export const comparePreferenceTier = (a,b) => Number(hasDisliked(a))-Number(hasDisliked(b));

export function assistantRecipeChoices(data) {
  const ranked=data.ranked??[], near=data.nearMatches??[];
  const cleanRanked=ranked.filter(r=>!hasDisliked(r)),cleanNear=near.filter(r=>!hasDisliked(r));
  return {
    ranked:cleanRanked.length?cleanRanked:ranked,
    nearMatches:cleanRanked.length||cleanNear.length?cleanNear:near,
    // Keep explicit "no purchase" availability higher than dislike softness:
    // if only covered meals contain a disliked food, flag that as optional.
    softAlternatives:cleanRanked.length>0||(!ranked.length&&cleanNear.length>0),
  };
}
