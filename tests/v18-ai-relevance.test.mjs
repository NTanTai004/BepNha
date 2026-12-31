// Actual assistant HTTP endpoints + isolated database. Public recipe and local
// model response fixtures prove routing/relevance independently of provider quality.
import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createServer} from "node:http";
import {createApp} from "../server/app.mjs";
import {localDb} from "../server/db.mjs";
import {planRecipeSearch,searchWebRecipes} from "../server/recipe-web.mjs";
import {referencedRecipeRequest,wantsGeneralCooking,wantsAppGuide,matchesExplicitDish} from "../server/chat-intent.mjs";

const askFried="Tìm công thức món liên quan đến gà rán";
const askThree="giúp tôi tạo công thức cho 3 món đó";
const source=(idMeal,strMeal,ingredients=["Chicken","Oil"])=>({idMeal:String(idMeal),strMeal,strCategory:"Chicken",strArea:"American",strInstructions:"Prepare chicken and fry until cooked.",...Object.fromEntries(ingredients.flatMap((x,i)=>[["strIngredient"+(i+1),x],["strMeasure"+(i+1),"100 g"]]))});
const rows=[
 source(99000,"Chicken & chorizo rice pot"),
 source(99001,"Chicken & mushroom Hotpot"),
 source(99002,"Chicken Basquaise"),
 source(99003,"Southern Fried Chicken"),
 source(99004,"Kentucky Fried Chicken"),
 source(99005,"Korean Fried Chicken"),
 source(99006,"Chicken Fried Rice"),
 source(99007,"Fried Chicken with Milk",["Chicken","Milk"]),
 source(99008,"Stir-fried chicken with chillies & basil"),
];
const chosen=rows.slice(3,6);
const model="qwen3:4b-instruct";
async function makeApp(t,config){
 const users=["owner","other"].map(name=>({id:randomUUID(),email:name+"@example.test",token:"test-"+randomUUID(),email_confirmed_at:new Date().toISOString(),user_metadata:{display_name:name}}));
 const db=await localDb({authUsers:users});
 const server=createServer(createApp({db,config:{development:true,host:"127.0.0.1",ollamaLocalEnabled:true,ollamaNoCloud:true,ollamaModel:model,...config},localUsers:users}));
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 t.after(async()=>{await new Promise(r=>server.close(r));await db.close()});
 const base="http://127.0.0.1:"+server.address().port+"/api/v1";
 const req=async(path,body,user=0,method=body===undefined?"GET":"POST",expected=200)=>{
  const r=await fetch(base+path,{method,headers:{Authorization:"Bearer "+users[user].token,"Content-Type":"application/json","Idempotency-Key":randomUUID()},...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});
  const d=await r.json();assert((Array.isArray(expected)?expected:[expected]).includes(r.status),r.status+": "+JSON.stringify(d));return d;
 };
 await req("/me");await req("/me",undefined,1);
 const paths=await Promise.all(users.map(async(_u,i)=>"/spaces/"+(await req("/spaces",undefined,i)).find(x=>x.kind==="personal").id));
 const convs=await Promise.all(users.map((_u,i)=>req(paths[i]+"/ai-conversations",{title:"Assistant relevance test"},i)));
 const ask=(content,extra={},i=0,status=200)=>req(paths[i]+"/ai-conversations/"+convs[i].id+"/messages",{content,goal:"taste",servings:2,allow_provider:true,...extra},i,"POST",status);
 return {req,paths,convs,ask};
}
test("Screenshot phrases route to exact named method and multi-reference, not arbitrary chicken or a random soup",async()=>{
 assert.deepEqual(planRecipeSearch(askFried),{kind:"name",term:"fried chicken"});
 assert.deepEqual(referencedRecipeRequest(askThree),{kind:"multiple",refer:true});
 assert.equal(wantsAppGuide("Bạn có thể giúp tôi làm gà rán giòn không?"),false);
 assert.equal(wantsGeneralCooking("Cách làm gà rán giòn tại nhà"),true);
 assert.equal(wantsAppGuide("Bạn là trợ lý của tôi đúng không?"),true);
 assert.equal(wantsGeneralCooking("Bạn có biết bún riêu không?"),true);
 assert.equal(wantsGeneralCooking("Còn món gì?"),false);
 assert.equal(wantsGeneralCooking("Trong kho có nguyên liệu nào để làm gà rán?"),false);
 assert.equal(wantsGeneralCooking("Gợi ý thực đơn theo khẩu vị"),true);
 assert.equal(matchesExplicitDish("Cách làm gà rán","Canh rau củ, gạo trắng"),false);
 assert.equal(matchesExplicitDish("Cách làm gà rán","Ướp gà rồi chiên giòn"),true);
 const result=await searchWebRecipes({host:"127.0.0.1"},planRecipeSearch(askFried),{excludedNames:["Sữa tươi"],groups:[]},async()=>Response.json({meals:rows}));
 assert.deepEqual(result.recipes.map(x=>x.id),chosen.map(x=>x.idMeal));
 const unrelated=await searchWebRecipes({host:"127.0.0.1"},planRecipeSearch(askFried),{},async()=>Response.json({meals:rows.slice(0,3)}));
 assert.deepEqual(unrelated.recipes,[]);
});

test("Screenshot search+followup over HTTP: three exact source cards, one source-linked review draft, no guessed IDs or model inventions",async t=>{
 let onlyOne=false;const calls=[];const {req,paths,convs,ask}=await makeApp(t,{
  recipeWebEnabled:true,
  recipeWebFetch:async(url)=>{
   const q=new URL(url);calls.push(q);
   if(q.pathname.endsWith("/search.php")){assert.equal(q.searchParams.get("s"),"fried chicken");return Response.json({meals:onlyOne?[rows[4],rows[8]]:rows})}
   if(q.pathname.endsWith("/lookup.php"))return Response.json({meals:rows.filter(m=>m.idMeal===q.searchParams.get("i"))});
   throw Error("Unexpected request");
  },
  ollamaFetch:()=>assert.fail("Verified source lookup/reference must not invent or translate recipes using a model."),
 });
 const p=paths[0],catalog=await req(p+"/catalog");
 for(const [name,preference] of [["Cá","dislike"],["Sữa tươi","avoid"],["Chuối","avoid"]]){
   await req(p+"/preferences/foods",{food_id:catalog.foods.find(x=>x.name===name).id,preference},0,"PUT");
 }
 const beforeR=await req(p+"/recipes"),beforeStock=await req(p+"/inventory");
 const web=await ask(askFried);
 assert.deepEqual(web.structured_result.web_recipes.map(x=>x.title),chosen.map(x=>x.strMeal));
 assert(!web.structured_result.web_recipes.some(x=>x.title_vi));assert.equal(web.structured_result.snapshot_date,null);
 const follow=await ask(askThree,{recipe_source:"web"});
 assert.equal(follow.structured_result.provider,"reference");
 assert.equal(follow.structured_result.provider_status,"reference_choice");
 assert.deepEqual(follow.structured_result.web_recipes.map(x=>x.title),chosen.map(x=>x.strMeal));
 assert.match(follow.content,/Southern Fried Chicken/);
 assert.match(follow.content,/Korean Fried Chicken/);
 assert(!follow.structured_result.recipe_draft);
 assert.equal(calls.length,1);
 const wrong=await ask("Soạn công thức món này",{reference_recipe_id:"99000"},0,404);
 assert.equal(calls.length,1,"guessed source ID was never fetched");
 await ask("Soạn công thức món này",{reference_recipe_id:"99003"},1,404);
 assert.equal(calls.length,1,"source from another private conversation not fetched");
 const draft=await ask("Soạn công thức này",{reference_recipe_id:"99004"});
 assert.equal(draft.structured_result.recipe_draft.name,"Kentucky Fried Chicken");
 assert.equal(draft.structured_result.recipe_draft.source_url,"https://www.themealdb.com/meal/99004");
 assert.equal(draft.structured_result.recipe_draft.source,"web");
 assert.equal(draft.structured_result.recipe_draft.base_servings,null);
 assert.equal(draft.structured_result.recipe_draft.cook_minutes,null);
 assert.equal(draft.structured_result.recipe_draft.status,"draft");
 assert.equal(calls.at(-1).searchParams.get("i"),"99004");
 assert.deepEqual(await req(p+"/recipes"),beforeR);
 assert.deepEqual(await req(p+"/inventory"),beforeStock);
 // Natural ordinal on the last source-choice result, not a new unrelated recipe.
 const more=await ask(askThree);assert.equal(more.structured_result.provider_status,"reference_choice");
 assert(!more.structured_result.recipe_draft);
 assert.deepEqual(more.structured_result.web_recipes.map(x=>x.title),chosen.map(x=>x.strMeal),"preserve group after one draft");
 onlyOne=true;
 const one=await ask(askFried);assert.equal(one.structured_result.web_recipes.length,1);
 const askThreeAgain=await ask(askThree);assert.equal(askThreeAgain.structured_result.web_recipes.length,1);
 assert.match(askThreeAgain.content,/có 1 món/);assert(!askThreeAgain.structured_result.recipe_draft);
});

test("General cooking asks model for current question plus preferences and context, not unrelated stock; relevance/failure guard",async t=>{
 let mode="good",modelCalls=[];
 const {req,paths,ask}=await makeApp(t,{
  ollamaFetch:async(url,opts)=>{
   if(mode==="offline")throw Error("offline");
   if(url.endsWith("/api/tags"))return Response.json({models:[{name:model,model,digest:"a".repeat(64),size:2500000000,details:{format:"gguf"}}]});
   const body=JSON.parse(opts.body);modelCalls.push(body);
   const content=body.messages.at(-1).content;
   assert.match(content,/"scope":"general_cooking_knowledge"/);
   assert(!content.includes('"inventory"')&&!content.includes('"recipes"'));
   assert.match(content,/"name":"Sữa tươi","rule":"exclude"/);
   assert.match(content,/"name":"Cá","rule":"dislike"/);
   const answer=mode==="wrong"?"Canh rau củ và cơm trắng rất ngon.":content.includes("nồi chiên")?"Có thể dùng nồi chiên không dầu cho gà rán; kiểm tra độ chín.":"Để làm gà rán, áo bột rồi chiên chín, để ráo dầu.";
   return Response.json({model,done:true,message:{role:"assistant",content:JSON.stringify({answer})}});
  },
 });
 const p=paths[0],catalog=await req(p+"/catalog");
 for(const [name,preference] of [["Cá","dislike"],["Sữa tươi","avoid"]])await req(p+"/preferences/foods",{food_id:catalog.foods.find(x=>x.name===name).id,preference},0,"PUT");
 const first=await ask("Cách làm gà rán giòn tại nhà");
 assert.equal(first.structured_result.provider,"ollama");assert.equal(first.structured_result.intent,"general_cooking");
 assert.equal(first.structured_result.snapshot_date,null);assert.deepEqual(first.structured_result.ranked,[]);
 assert.match(first.content,/gà rán/);
 const second=await ask("Có thể dùng nồi chiên không dầu không?");
 assert.equal(second.structured_result.provider,"ollama");
 assert.ok(modelCalls[1].messages.some(x=>x.role==="user"&&x.content.includes("Cách làm gà rán giòn tại nhà")));
 mode="wrong";const rejected=await ask("Cách làm gà rán giòn");
 assert.equal(rejected.structured_result.provider_status,"answer_relevance");
 assert.doesNotMatch(rejected.content,/Canh rau củ|Cơm trắng|Dựa trên kho/);
 assert.deepEqual(rejected.structured_result.ranked,[]);
 mode="offline";const offline=await ask("Cách làm gà rán");
 assert.equal(offline.structured_result.provider_status,"ollama_unavailable");
 assert.match(offline.content,/Ollama chưa chạy/);assert.doesNotMatch(offline.content,/Dựa trên kho|thuật toán kho/);
});
