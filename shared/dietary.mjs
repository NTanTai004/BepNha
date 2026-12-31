// Shared Vietnamese dietary rule vocabulary; explicit tokens, not a medical guarantee.
export const DIETARY_GROUPS = ['fish','seafood','spicy'];
export const GROUP_LABELS = {fish:'Kiêng cá và chế phẩm từ cá',seafood:'Kiêng hải sản (cá, tôm, cua, mực, sò...)',spicy:'Không ăn cay (ớt, tiêu, gia vị cay)'};
export const normalized = x => String(x??'').normalize('NFC').toLocaleLowerCase('vi').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const plain = x => normalized(x).normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/g,'d');
const includes = (name,phrase) => (' '+normalized(name)+' ').includes(' '+phrase+' ');
const fish = ['cá','nước mắm','mắm cá','mắm nêm','mắm ruốc cá','chả cá','bột cá','dầu cá','cá cơm','cá hồi','cá ngừ','cá thu','cá basa','cá tra','cá mòi','fish','salmon','tuna','anchovy','fish sauce','surimi'];
const seafood = ['tôm','cua','ghẹ','mực','bạch tuộc','sò','ốc','hến','nghêu','ngao','hàu','trai','mắm tôm','mắm ruốc','dầu hào','shrimp','crab','squid','octopus','oyster','shellfish'];
const spicy = ['ớt','tiêu','hạt tiêu','tương ớt','sa tế','ớt bột','ớt cay','ớt chỉ thiên','mù tạt','wasabi','sốt cay','bột cay','cà ri cay','chili','chilli','hot sauce','cay','pepper','sriracha'];
const ambiguous = ['gia vị hỗn hợp','sốt gia vị','nước sốt','sốt đặc biệt','sốt bí truyền','bột nêm','hạt nêm','gia vị nêm','sốt ướp','sốt đóng chai','bột gia vị','nước chấm','sốt chế biến sẵn','gia vị tổng hợp','seasoning mix','mixed sauce','sauce'];
const plant = ['nước mắm chay','mắm chay','cá chay','cá viên chay','cá hồi chay','dầu hào chay','chả cá chay','vegan fish sauce','plant based fish sauce'];
export function classifyFood(name) {
 const n=normalized(name); const tags=new Set();
 const plantAlternative=plant.some(p=>includes(n,p));
 // Remove only the explicit alternative phrases, not unrelated fish/spice
 // mentions elsewhere in the same recipe title, step or generated text.
 let signal=" "+n+" ";
 for(const p of [...plant,'ớt chuông','bell pepper','mục tiêu','chỉ tiêu','tiêu thụ','tiêu chuẩn','tiêu chí','tiêu hóa','tiêu hoá','tiêu dùng'])
    signal=signal.split(" "+p+" ").join(" ");
 if(fish.some(p=>includes(signal,p))) {tags.add('fish');tags.add('seafood');}
 if(seafood.some(p=>includes(signal,p)))tags.add('seafood');
 if(spicy.some(p=>includes(signal,p)))tags.add('spicy');
 const unknown=plantAlternative||ambiguous.some(p=>includes(n,p))||['sốt','gia vị','mắm','nước chấm','sauce','seasoning'].some(p=>includes(n,p));
 return {groups:[...tags],unknown};
}
// Legacy generic profile items mean the broad group; a specific species remains exact.
export function legacyGroups(name) {
 const n=normalized(name);
 if(['cá','fish'].includes(n))return ['fish'];
 if(['hải sản','seafood'].includes(n))return ['seafood'];
 if(['ớt','đồ cay','gia vị cay','chili','chilli'].includes(n))return ['spicy'];
 return [];
}
export function uniqueGroups(groups=[]){return DIETARY_GROUPS.filter(x=>groups.includes(x));}
// Conservative recognizer for explicit restrictions. No inference from mere mention,
// negative preference removal or discussion such as "cá có cay không?".
export function parseDietaryRestrictions(question) {
 const original=normalized(question);
 const n=plain(question);
 const deny='(?:khong\\s+(?:an\\s+(?:duoc\\s+)?|dung\\s+|co\\s+|muon\\s+an\\s+)?|kieng\\s+|tranh\\s+|di\\s+ung\\s+(?:voi\\s+)?)';
 const result=[];
 const match=(target)=>new RegExp('(?:^|\\s)'+deny+'(?:mon\\s+(?:co\\s+)?)?'+target+'(?:\\s|$)','u').test(n);
 // Preserve spelling of Vietnamese "cá" versus "cà" (tomato/carrot/eggplant).
 // For unaccented requests, reject explicit vegetable phrases instead.
 const fishPhrase=match('(?:ca|cac loai ca)') &&
    !new RegExp('(?:^|\\s)'+deny+'(?:mon\\s+(?:co\\s+)?)?ca\\s+(?:rot|chua|tim|phao|phe|ri|hoi|thu|ngu|tra|basa|com|moi)(?:\\s|$)','u').test(n);
 if(fishPhrase && !/khong (?:kieng|tranh|di ung) ca/.test(n) && !/(?:không ăn|kiêng|tránh|dị ứng với) cà(?: |$)/.test(original))result.push('fish');
 if(match('(?:hai san|tom cua)')&&!/khong (?:kieng|tranh|di ung) hai san/.test(n))result.push('seafood');
 if(match('(?:cay|ot|do cay|gia vi cay)')&&!/khong (?:kieng|tranh|di ung) (?:cay|ot)/.test(n)&&!new RegExp('(?:^|\\s)'+deny+'ot chuong(?:\\s|$)','u').test(n))result.push('spicy');
 if(result.includes('fish') && /(?:khong|kieng|tranh)[^.!?]{0,45}ca\s+(?:va|voi)\s+(?:cay|ot)(?:\s|$)/u.test(n)) result.push('spicy');
 return uniqueGroups(result);
}
export function effectiveRules(prefs=[],groups=[]) {
 const excluded=new Set(), broad=[...groups];
 for(const p of prefs)if(['allergy','avoid'].includes(p.preference)){excluded.add(p.food_id);broad.push(...legacyGroups(p.food_name));}
 return {excluded,groups:uniqueGroups(broad)};
}
export function foodRule(food,rules) {
 if(rules.excluded.has(food.food_id??food.id))return {status:'excluded',reason:'Nguyên liệu đã khai báo cần tránh/dị ứng'};
 const c=classifyFood(food.food_name??food.name);
 const match=c.groups.filter(g=>rules.groups.includes(g));
 if(match.length)return {status:'excluded',reason:match.map(g=>GROUP_LABELS[g]).join(' · ')};
 // A different catalog ID may use a saved excluded food's name/alias.
 // Don't claim the products are identical; require ingredient review and
 // keep that recipe out of the recommendation until the user verifies it.
 if((rules.excludedNames??[]).some(name=>normalized(name)&&includes(food.food_name??food.name,normalized(name))))
   return {status:'review',reason:'Tên hoặc biệt danh nguyên liệu trùng thực phẩm đã khai báo cần tránh'};
 if((rules.groups.length||rules.excluded.size) && c.unknown)return {status:'review',reason:'Thành phần chế phẩm/gia vị chưa rõ'};
 return {status:'clear'};
}
export function recipeRule(recipe,ingredients,steps,rules) {
 const found=ingredients.map(i=>({i,r:foodRule(i,rules)}));
 const blocked=found.filter(x=>x.r.status==='excluded');
 if(blocked.length)return {status:'excluded',reasons:blocked.map(x=>({food_name:x.i.food_name,reason:x.r.reason}))};
 const reasons=found.filter(x=>x.r.status==='review').map(x=>({food_name:x.i.food_name,reason:x.r.reason}));
 // A tag in the title or instructions but not in ingredients is an unknown
 // recipe composition rather than proof that the recipe contains the food.
 for(const field of [recipe.name,...steps.map(s=>s.instruction??s)]){
   const c=classifyFood(field);
   if(c.groups.some(g=>rules.groups.includes(g)))reasons.push({food_name:'Tên món/cách làm',reason:'Có nhắc đến nhóm cần tránh nhưng chưa khai báo nguyên liệu'});
 }
 if(rules.groups.length||rules.excluded.size){
   for(const step of steps)if([...ambiguous,'sốt bbq','gia vị'].some(p=>includes(step.instruction??step,p)))
      reasons.push({food_name:'Cách làm',reason:'Có nhắc đến gia vị/chế phẩm chưa rõ thành phần; cần xác minh công thức'});
 }
 // Exact avoid/allergy may also be mentioned only in steps. Caller supplies names.
 for(const name of rules.excludedNames??[]){
   if([recipe.name,...steps.map(s=>s.instruction??s)].some(field=>includes(field,normalized(name))))
      reasons.push({food_name:name,reason:'Có nhắc đến nguyên liệu cần tránh nhưng chưa khai báo'});
 }
 return reasons.length?{status:'review',reasons:[...new Map(reasons.map(r=>[r.food_name+'|'+r.reason,r])).values()]}:{status:'clear',reasons:[]};
}
// Exact catalog matches for explicit single or joined lists in a chat turn.
// A recognized generic group ("cá") remains broad; a species ("cá hồi") is exact.
// Longest matches first and word boundaries avoid matching Cá within Cà rốt.
export function parseExactFoodRestrictions(question,foods=[]) {
 const original=normalized(question);
 const ascii=original===plain(original);
 const normalize=ascii?plain:normalized;
 const n=normalize(question);
 const broad=new Set(parseDietaryRestrictions(question));
 const names=foods.map(f=>({id:f.id,name:normalize(f.name),originalName:f.name})).filter(f=>f.id&&f.name).sort((a,b)=>b.name.length-a.name.length);
 const phrases=['không ăn được','không muốn ăn','không ăn','không dùng','không có','kiêng','tránh','dị ứng với','dị ứng','không'].map(normalize);
 const prefixes=new RegExp('(?:^| )('+phrases.join('|')+') ','gu');
 const selected=new Set();
 for(const m of n.matchAll(prefixes)){
   const offset=(m.index??0)+m[0].length;
   const preceding=n.slice(0,m.index??0);
   if(preceding.endsWith(normalize('không')) || preceding.endsWith(normalize('không cần')))continue;
   let tail=n.slice(offset).replace(new RegExp('^'+normalize('món có')+' '),'');
   for(let i=0;i<10;i++){
     const matches=names.filter(f=>tail===f.name||tail.startsWith(f.name+' '));
     if(!matches.length)break;
     // If unaccented spellings collide, do not guess a catalog identity.
     const longest=matches[0].name;const same=matches.filter(f=>f.name===longest);
     if(same.length===1&&!legacyGroups(same[0].originalName).some(g=>broad.has(g)))selected.add(same[0].id);
     tail=tail.slice(longest.length).trim();
     const conjunction=[normalize('và'),normalize('hoặc'),normalize('cùng')].find(x=>tail.startsWith(x+' '));
     if(!conjunction)break;
     tail=tail.slice(conjunction.length).trim();
   }
 }
 return [...selected];
}
