// Public recipe discovery from the documented educational TheMealDB V1 API.
// Only a term chosen from a public culinary vocabulary is transmitted. No raw
// prompt, pantry snapshot, user names/IDs, preferences or model data goes there.
import { normalized, classifyFood } from "../shared/dietary.mjs";
import { containsAnimalFood } from "../shared/plant-based.mjs";
const API = "https://www.themealdb.com/api/json/v1/1/";
const ORIGIN = "https://www.themealdb.com";
const plain=x=>normalized(x).normalize("NFD").replace(/\p{M}/gu,"").replace(/đ/g,"d");
const has=(text,word)=>(" "+text+" ").includes(" "+word+" ");
const named=[
 ["suon sot chua ngot","sweet and sour pork ribs"],["suon xao chua ngot","sweet and sour pork ribs"],
 ["canh chua","canh chua"],["canh rau cu","vegetable soup"],["canh ga","chicken soup"],["mon canh","soup"],["mon sup","soup"],
 ["ga ran","fried chicken"],["ga chien","fried chicken"],["ga chien gion","fried chicken"],["fried chicken","fried chicken"],["ga nuong","grilled chicken"],["ga hap","steamed chicken"],["ga kho","braised chicken"],["pho bo","Beef pho"],["pho","pho"],["banh mi","banh mi"],["bun cha","bun cha"],
 ["bun bo","bun bo"],["goi cuon","spring rolls"],["cha gio","spring rolls"],["nem ran","spring rolls"],
 ["com chien","fried rice"],["com ga","chicken rice"],["ca ri ga","chicken curry"],["ca ri","curry"],
 ["mi y","pasta"],["spaghetti","spaghetti"],["pasta","pasta"],["pizza","pizza"],
 ["lasagna","lasagna"],["ramen","ramen"],["sushi","sushi"],["bibimbap","bibimbap"],
 ["hamburger","burger"],["burger","burger"],["salad","salad"],["salmon","salmon"],
 ["bo ham","beef stew"],["bo sot vang","beef stew"],["chao","porridge"],["sup","soup"],
 ["chicken curry","chicken curry"],["fried rice","fried rice"],["beef pho","beef pho"],
 ["apple pie","apple pie"],["banh tao","apple pie"],["banh pancake","pancake"],
 ["pancake","pancake"],["tiramisu","tiramisu"],["pad thai","pad thai"],["tom yum","tom yum"],
 ["kimchi","kimchi"],["cơm trộn","bibimbap"],
].map(([a,b])=>[plain(a),b]).sort((a,b)=>b[0].length-a[0].length);
const areas=[
 ["viet nam","Vietnamese"],["mon viet","Vietnamese"],["vietnamese","Vietnamese"],
 ["han quoc","Korean"],["mon han","Korean"],["korean","Korean"],
 ["nhat ban","Japanese"],["mon nhat","Japanese"],["japanese","Japanese"],
 ["thai lan","Thai"],["mon thai","Thai"],["thai","Thai"],
 ["an do","Indian"],["indian","Indian"],["mon y","Italian"],["italian","Italian"],
 ["trung quoc","Chinese"],["chinese","Chinese"],["phap","French"],["french","French"],
 ["mexico","Mexican"],["mexican","Mexican"],
].sort((a,b)=>b[0].length-a[0].length);
const ingredients=[
 ["thit ga","chicken"],["ga","chicken"],["thit bo","beef"],["bo","beef"],
 ["thit heo","pork"],["thit lon","pork"],["heo","pork"],["tom","prawns"],
 ["ca hoi","salmon"],["ca ngu","tuna"],["dau hu","tofu"],["dau phu","tofu"],
 ["ca chua","tomatoes"],["ca rot","carrots"],["khoai tay","potatoes"],
 ["nam","mushrooms"],["trung","eggs"],["gao","rice"],["chicken","chicken"],
 ["tofu","tofu"],["beef","beef"],["pork","pork"],["rice","rice"],["potatoes","potatoes"],
].sort((a,b)=>b[0].length-a[0].length);
const categories=[["trang mieng","Dessert"],["banh ngot","Dessert"],["hai san","Seafood"],["mon ca","Seafood"],["dessert","Dessert"],["seafood","Seafood"]];
const allow={name:new Set(named.map(x=>x[1])),area:new Set(areas.map(x=>x[1])),ingredient:new Set(ingredients.map(x=>x[1])),category:new Set([...categories.map(x=>x[1]),"Vegan","Vegetarian"])};
const genericWords=new Set("ban co the giup toi minh em hay tim tra cuu goi y cho cong thuc cac mon ma khong can nguyen lieu san trong kho nao ngoai tu tren mang web internet duoc mua them mot vai nhieu 2 3 4 5 10 moi la ngon don gian phu hop bat ky bua an sang trua toi hom nay kham pha du lieu nhung chua an dung ai de nau an voi".split(" "));
export function wantsRecipeWeb(question) {
 const n=plain(question);
 if(/(?:^| )(?:khong|dung|khong muon|khong can) (?:(?:tim|tra cuu|tra tren)(?: tren)? )?(?:internet|mang|web)(?: |$)/.test(n))return false;
 if(/(?:^| )(?:ngoai kho|khong (?:can |co |bat buoc )?(?:nguyen lieu )?(?:san )?(?:co )?(?:trong|tu|dua vao|phu thuoc) kho|khong co nguyen lieu san trong kho|kho trong|duoc mua them|internet|tren mang|nguon cong thuc|tra cuu cong thuc|kham pha mon)(?: |$)/.test(n))return true;
 return /(?:^| )tim (?:cho toi |cho minh |vai |mot |mot vai )?cong thuc(?: |$)/.test(n)&&!/(?:trong kho|tu kho|thu vien|da luu)/.test(n);
}
export function planRecipeSearch(question,{plantBasedOnly=false}={}) {
 const n=plain(question);
 // Never send any text from the user's turn to the public API: only constants.
 // Ignore a trailing negative preference; filter actual source ingredients later.
 const positive=n.split(/(?:^| )(?:khong an|kieng|di ung|tranh)(?: |$)/)[0];
 const dish=named.find(([word])=>has(positive,word));
 if(dish)return {kind:"name",term:dish[1]};
 if(plantBasedOnly)return {kind:"category",term:"Vegan"};
 const area=areas.find(([word])=>has(positive,word));
 if(area)return {kind:"area",term:area[1]};
 const ing=ingredients.find(([word])=>has(positive,word));
 if(ing)return {kind:"ingredient",term:ing[1]};
 const cat=categories.find(([word])=>has(positive,word));
 if(cat)return {kind:"category",term:cat[1]};
 // A generic discovery request may browse Vietnamese recipes. For unknown
 // specific dish names, don't silently return irrelevant Vietnamese recipes.
 if(n&&n.split(" ").every(w=>genericWords.has(w)))return {kind:"area",term:"Vietnamese",browse:true};
 return null;
}
export function recipeWebEnabled(config) {
 if(config.recipeWebEnabled===false)return false;
 // Free "1" key is for education/development. Restrict to loopback.
 return ["127.0.0.1","localhost","::1"].includes(config.host??"127.0.0.1");
}
function error(status){return Object.assign(Error(status),{providerStatus:status});}
async function apiJSON(fetcher,endpoint,params,signal){
 const url=new URL(endpoint,API); for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
 let r;try{r=await fetcher(url.toString(),{headers:{Accept:"application/json"},redirect:"error",signal});}catch{throw error("web_unavailable");}
 if(!r.ok)throw error("web_unavailable");
 // Bound decoded response even if transfer uses chunked encoding.
 try{
  if(Number(r.headers?.get?.("content-length")??0)>1_000_000)throw Error();
  if(!r.body?.getReader)throw Error();
  const reader=r.body.getReader();let size=0;const chunks=[];
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1_000_000){await reader.cancel();throw Error()}chunks.push(Buffer.from(value));}
  const data=JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if(data.meals!==null&&!Array.isArray(data.meals))throw Error();
  return data.meals??[];
 }catch{throw error("web_unavailable");}
}
const safeText=(x,max=160)=>typeof x==="string"?x.replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,max):"";
function parseRecipe(m){
 if(!m||!/^\d{4,10}$/.test(m.idMeal??""))return null;
 const title=safeText(m.strMeal);if(!title)return null;
 const ingredients=[];
 for(let i=1;i<=20;i++){const name=safeText(m["strIngredient"+i],100),measure=safeText(m["strMeasure"+i],80);if(name)ingredients.push({name,measure});}
 if(!ingredients.length)return null;
 const instructions=safeText(m.strInstructions,1800);
 const sourceUrl=ORIGIN+"/meal/"+m.idMeal;
 return {id:m.idMeal,title,category:safeText(m.strCategory,40),area:safeText(m.strArea,40),ingredients,source_url:sourceUrl,instructions};
}
const extraAnimal=["prawn","prawns","anchovies","anchovy","cod","haddock","salmon","tuna","veal","lamb","duck","goat","sausage","ham","cream","whey","ghee","yoghurt","yogurt","lard","gelatine","stock beef","stock chicken","beef stock","chicken stock","fish stock"];
const extraGroups={fish:["cod","haddock","anchovies","fish stock","mackerel","sardines","sardine","tilapia","trout","herring","pollock","sea bass","seabass","halibut","swordfish","snapper","basa","turbot","dried fish","bonito","fish paste"],seafood:["prawns","prawn","mussels","mussel","clams","clam","scallops","scallop","lobster","lobsters","octopus","squid","shrimp","crab","crayfish","fish stock"],spicy:["paprika","cayenne","chillies","chilies","jalapeno","jalapeño","sambal","harissa","chipotle","red pepper flakes","black pepper","green chilli","white pepper","pepper flakes","hot peppers","chilli peppers","chili peppers","peppers","scotch bonnet","habanero","szechuan pepper","sichuan pepper","curry powder","chilli powder","chili powder","red chilli","red chili","green chili","ground pepper"]};
const avoidMap={"cà chua":"tomato","cà rốt":"carrot","gạo trắng":"rice","gạo":"rice","thịt gà":"chicken","thịt heo":"pork","thịt lợn":"pork","thịt bò":"beef","trứng gà":"egg","trứng":"egg","sữa":"milk","sữa tươi":"milk","dầu ăn":"oil","tỏi":"garlic","hành lá":"onion","hành tây":"onion","cá":"fish","nước mắm":"fish sauce","ớt":"chilli","tiêu":"pepper","rau cải":"greens","cá hồi":"salmon","cá ngừ":"tuna","tôm":"shrimp","đậu hũ":"tofu","đậu phụ":"tofu","nấm":"mushroom","khoai tây":"potato","chuối":"banana","cam":"orange","táo":"apple","xoài":"mango","cà tím":"aubergine","dầu hào":"oyster sauce"};
const groupAlias={"cá":"fish","fish":"fish","hải sản":"seafood","seafood":"seafood","đồ cay":"spicy","gia vị cay":"spicy","ớt":"spicy"};
function relevantToRecipe(r,rules){
 const fields=[r.title,...r.ingredients.map(i=>i.name),r.instructions];
 if(rules.plantBasedOnly&&(
   normalized(r.category)!=="vegan" ||
   fields.some(x=>containsAnimalFood(x)||extraAnimal.some(t=>has(normalized(x),t)))
 ))return false;
 if((rules.groups??[]).length){
   for(const f of fields){
    const n=normalized(f),c=classifyFood(f);
    if(c.groups.some(g=>rules.groups.includes(g)))return false;
    if((rules.groups.includes("fish")||rules.groups.includes("seafood"))&&extraGroups.fish.some(t=>has(n,t)))return false;
    if(rules.groups.some(g=>(extraGroups[g]??[]).some(t=>has(n,t)&&!(t==="peppers"&&has(n,"bell peppers")))))return false;
   }
   // Mixed sauces/stock can hide fish or hot ingredients. Unknown means omit.
   if(r.ingredients.some(i=>classifyFood(i.name).unknown||/\b(?:sauce|seasoning|spice mix|stock|paste|bouillon)\b/i.test(i.name)))return false;
 }
 for(const raw of rules.excludedNames??[]){
   const n=normalized(raw);
   if(groupAlias[n]&&rules.groups.includes(groupAlias[n]))continue;
   // Do not guess at an unfamiliar localized allergy/avoidance name.
   const en=avoidMap[n]??(n===plain(n)&&/^[a-z ]{2,40}$/.test(n)?n:null);
   if(!en)return false;
   if(fields.some(f=>has(normalized(f),n)||has(normalized(f),en)||has(normalized(f),en+"s")||has(normalized(f),en+"es")))return false;
 }
 return true;
}
function preferenceMatches(recipe,raw){
 const n=normalized(raw),en=avoidMap[n]??n;
 const fields=[recipe.title,...recipe.ingredients.map(x=>x.name)];
 if(n==="cá"||n==="fish")return fields.some(f=>classifyFood(f).groups.includes("fish")||extraGroups.fish.some(t=>has(normalized(f),t)));
 return fields.some(f=>has(normalized(f),n)||has(normalized(f),en)||has(normalized(f),en+"s")||has(normalized(f),en+"es"));
}
function preferenceScore(recipe,rules){
 return (rules.likedNames??[]).filter(x=>preferenceMatches(recipe,x)).length*3-
    (rules.dislikedNames??[]).filter(x=>preferenceMatches(recipe,x)).length*8;
}
export async function searchWebRecipes(config,plan,rules={},fetcher=config.recipeWebFetch??fetch){
 if(!recipeWebEnabled(config))throw error("web_disabled");
 if(!plan||!allow[plan.kind]?.has(plan.term))throw error("web_query_unsupported");
 const signal=AbortSignal.timeout(18_000), params={name:"s",area:"a",ingredient:"i",category:"c"};
 const raw=await apiJSON(fetcher,plan.kind==="name"?"search.php":"filter.php",{[params[plan.kind]]:plan.term},signal);
 let rows=[];
 if(plan.kind==="name"){
   rows=raw.slice(0,12).map(parseRecipe).filter(Boolean);
   // Ingredient matches alone are not relevant to an explicitly requested
   // dish/method. In particular "gà rán" is not chicken porridge, rice pot,
   // curry or casserole. Do not fall back to an arbitrary chicken list.
   const method=String(plan.term).toLowerCase();
   if(method==="sweet and sour pork ribs")rows=rows.filter(r=>{const t=plain(r.title);return has(t,"sweet")&&has(t,"sour")&&(has(t,"rib")||has(t,"ribs"));});
   if(["soup","chicken soup","vegetable soup","canh chua"].includes(method)){
     rows=rows.filter(r=>{const title=plain(r.title);return method==="canh chua"?has(title,"canh chua"):has(title,"soup")&&
        (method!=="chicken soup"||has(title,"chicken"))&&(method!=="vegetable soup"||has(title,"vegetable")||has(title,"vegetables"));});
   }
   if(["fried chicken","grilled chicken","steamed chicken","braised chicken"].includes(method)){
      const word=method.split(" ")[0];
      rows=rows.filter(r=>{const title=plain(r.title);
        if(word==="fried")return has(title,"fried chicken")&&!has(title,"stir fried")&&!has(title,"fried rice");
        return has(title,"chicken")&&has(title,word);
      });
   }
 }
 else{
   const ids=Array.from(new Set(raw.map(x=>String(x?.idMeal??"")).filter(x=>/^\d{4,10}$/.test(x)))).slice(0,8);
   // Fetch a bounded number of public records; 3-way batches, deadline shared.
   for(let i=0;i<ids.length;i+=3){
     const details=await Promise.allSettled(ids.slice(i,i+3).map(id=>apiJSON(fetcher,"lookup.php",{i:id},signal)));
     rows.push(...details.flatMap(a=>a.status==="fulfilled"?a.value.slice(0,1).map(parseRecipe):[]).filter(Boolean));
     if(signal.aborted)break;
     if(rows.filter(r=>relevantToRecipe(r,rules)).length>=3 && !(rules.likedNames?.length||rules.dislikedNames?.length))break;
   }
 }
 if(raw.length&&!rows.length&&plan.kind!=="name")throw error("web_unavailable");
 const eligible=rows.filter(r=>relevantToRecipe(r,rules));
 const scored=eligible.map(r=>({...r,
  dislikedFoodNames:(rules.dislikedNames??[]).filter(x=>preferenceMatches(r,x)),
  likedFoodNames:(rules.likedNames??[]).filter(x=>preferenceMatches(r,x))
 }));
 const preferred=scored.filter(r=>!r.dislikedFoodNames.length);
 const recipes=(preferred.length?preferred:scored).sort((a,b)=>preferenceScore(b,rules)-preferenceScore(a,rules)).slice(0,3);
 return {recipes,found:raw.length,filtered:rows.length-eligible.length};
}
export function publicRecipeCards(results){return results.map(r=>({...r}));}
// Only a numeric meal ID selected from this conversation can reach lookup.
export async function lookupWebRecipe(config,id,rules={},fetcher=config.recipeWebFetch??fetch){
 if(!recipeWebEnabled(config))throw error("web_disabled");
 if(!/^\d{4,10}$/.test(String(id)))throw error("web_query_unsupported");
 const rows=await apiJSON(fetcher,"lookup.php",{i:String(id)},AbortSignal.timeout(10000));
 const recipe=rows.map(parseRecipe).find(r=>r?.id===String(id));
 if(!recipe||!relevantToRecipe(recipe,rules))return null;
 return recipe;
}
