// Current scoped diners, saved taste conflict and actual AI/meal-plan HTTP routes.
// Entirely synthetic PGlite + local Ollama-shaped fixture, no provider network.
import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createServer} from "node:http";
import {localDb} from "../server/db.mjs";
import {createApp} from "../server/app.mjs";
import {containsSoftDislike,summarizeSavedPreferences} from "../server/personalization.mjs";
const users=["owner","member","outsider"].map(name=>({id:randomUUID(),email:name+"@example.test",token:randomUUID(),email_confirmed_at:"2026-01-01T00:00:00Z",user_metadata:{display_name:"Private "+name}}));
const model="qwen3:4b-instruct";
const json=value=>new Response(JSON.stringify(value),{headers:{"Content-Type":"application/json"}});

test("generic fish dislike uses soft broad vocabulary and never conflates carrot",()=>{
 assert.equal(containsSoftDislike("Cá hồi với rau",["Cá"]),true);
 assert.equal(containsSoftDislike("Cà rốt nấu với nước",["Cá"]),false);
 assert.equal(containsSoftDislike("Cá chay hấp",["Cá"]),false);
 assert.deepEqual(summarizeSavedPreferences([
   {food_id:1,food_name:"Cá",preference:"dislike"},{food_id:1,food_name:"Cá",preference:"like"},
   {food_id:2,food_name:"Sữa tươi",preference:"avoid",aliases:["Sữa"]},{food_id:2,food_name:"Sữa tươi",preference:"like"},
   {food_id:3,food_name:"Gạo trắng",preference:"like"}
 ],2),{dinerCount:2,excluded:["Sữa tươi"],disliked:["Cá"],liked:["Gạo trắng"]});
});

test("Saved Cá dislike, Sữa tươi/Chuối avoid; scoped diners + model guard + menu FEFO",async t=>{
 const db=await localDb({authUsers:users});
 let answer="Nấu cơm gạo trắng và rau củ.",payloads=[];
 const cfg={ollamaLocalEnabled:true,ollamaNoCloud:true,ollamaModel:model,ollamaFetch:async(url,opts)=>{
   if(String(url).endsWith("/api/tags"))return json({models:[{name:model,model,digest:"b".repeat(64),size:2500000000,details:{format:"gguf"}}]});
   const req=JSON.parse(opts.body);payloads.push(req);
   return json({model,done:true,message:{role:"assistant",content:JSON.stringify({answer})}});
 }};
 const server=createServer(createApp({db,config:cfg,localUsers:users}));
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 t.after(async()=>{await new Promise(r=>server.close(r));await db.close()});
 const api=async(path,{method="GET",body,user=0,status=200}={})=>{
  const r=await fetch("http://127.0.0.1:"+server.address().port+"/api/v1"+path,{method,headers:{Authorization:"Bearer "+users[user].token,"Content-Type":"application/json","Idempotency-Key":randomUUID()},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const d=await r.json();assert.equal(r.status,status,JSON.stringify(d));return d;
 };
 const post=(path,body,user=0)=>api(path,{method:"POST",body,user});
 const profiles=await Promise.all(users.map((_,user)=>api("/me",{user})));
 const space=(await api("/spaces"))[0].id,p="/spaces/"+space;
 const outsiderSpace=(await api("/spaces",{user:2}))[0].id;
 await post("/spaces",{kind:"household",name:"Fixture family",convert_space_id:space,confirm_share:true});
 const invite=await post(p+"/invitations",{email:users[1].email,role:"member"});
 await post("/invitations/accept",{token:invite.token},1);
 const cat=await api(p+"/catalog");
 const foods=Object.fromEntries(cat.foods.map(f=>[f.name,f]));
 const fish=foods["Cá"],milk=foods["Sữa tươi"],banana=foods["Chuối"],rice=foods["Gạo trắng"],carrot=foods["Cà rốt"];
 const pref=(food,preference,user=0,path=p)=>api(path+"/preferences/foods",{method:"PUT",user,body:{food_id:food.id,preference,note:"PRIVATE NOTE "+user}});
 await pref(fish,"dislike");await pref(milk,"avoid");await pref(banana,"avoid");
 await pref(fish,"like",1);await pref(carrot,"allergy",1);await pref(rice,"like",1);
 await pref(rice,"avoid",2,"/spaces/"+outsiderSpace);
 const today=(await api(p+"/meal-plans")).today;
 const rIds={};
 for(const [name,food,qty,stock] of [["Cá hấp QA",fish,50,200],["Sữa QA",milk,50,200],["Chuối QA",banana,1,2],["Cơm QA",rice,50,50],["Canh cà rốt QA",carrot,50,50]]){
   rIds[name]=(await post(p+"/recipes",{name,base_servings:1,cook_minutes:1,visibility:"space",ingredients:[{food_id:food.id,quantity_base:qty}],steps:["Chuẩn bị rồi chế biến."]})).id;
   const draft=await post(p+"/intake-batches",{method:"manual",lines:[{food_id:food.id,quantity_input:stock,input_unit_id:food.base_unit_id,location_id:cat.locations[0].id,acquired_on:today}]});
   await post(p+"/intake-batches/"+draft.id+"/confirm",{revision:draft.revision});
 }
 const beforeStock=await api(p+"/inventory"),beforePlans=await api(p+"/meal-plans");
 const reqBase={goal:"no_purchase",servings:1,maxMinutes:1};
 const recommend=(extra={},user=0)=>post(p+"/recommendations",{...reqBase,...extra},user);
 let solo;
 await t.test("Self preferences applied, hard exclusions absent, soft fish choice retained last",async()=>{
   solo=await recommend();
   assert.deepEqual(solo.savedPreferences,{dinerCount:1,excluded:["Chuối","Sữa tươi"],disliked:["Cá"],liked:[]});
   assert.deepEqual(new Set(solo.ranked.map(r=>r.id)),new Set([rIds["Cơm QA"],rIds["Canh cà rốt QA"],rIds["Cá hấp QA"]]));
   assert.equal(solo.ranked.at(-1).name,"Cá hấp QA");
   assert.deepEqual(solo.ranked.at(-1).dislikedFoodNames,["Cá"]);
 });
 const selected={memberIds:[profiles[1].id,profiles[2].id]};
 await t.test("Selected active member rules override likes; invalid outsider preference not read",async()=>{
   const combined=await recommend(selected);
   assert.deepEqual(combined.savedPreferences,{dinerCount:2,excluded:["Cà rốt","Chuối","Sữa tươi"],disliked:["Cá"],liked:["Gạo trắng"]});
   assert.deepEqual(combined.ranked.map(r=>r.name),["Cơm QA","Cá hấp QA"]);
   assert.deepEqual(combined.ranked[0].likedFoodNames,["Gạo trắng"]);
   const member=await recommend({},1);
   assert.deepEqual(member.savedPreferences,{dinerCount:1,excluded:["Cà rốt"],disliked:[],liked:["Cá","Gạo trắng"]});
   assert(member.ranked.some(r=>r.id===rIds["Sữa QA"]));
 });
 const conv=await post(p+"/ai-conversations",{title:"Saved appetite fixture"});
 const ask=(question,extra={})=>post(p+"/ai-conversations/"+conv.id+"/messages",{...reqBase,...selected,content:question,allow_provider:true,...extra});
 const cards=r=>r.structured_result.ranked.map(x=>x.name);
 await t.test("AI uses same aggregated snapshot and only preferred recipe cards; no personal note/ID leaks",async()=>{
   const r=await ask("Gợi ý món ăn theo khẩu vị của chúng tôi");
   assert.equal(r.structured_result.provider,"ollama");assert.deepEqual(cards(r),["Cơm QA"]);
   assert.equal(r.structured_result.saved_preferences.dinerCount,2);
   const raw=JSON.stringify(payloads.at(-1));
   for(const name of ["Cá","Sữa tươi","Chuối","Gạo trắng","Cà rốt"])assert.ok(raw.includes(name));
   for(const secret of [...profiles.map(p=>p.id),...users.flatMap(u=>[u.id,u.email,u.token,u.user_metadata.display_name]),"PRIVATE NOTE"])assert.ok(!raw.includes(secret),secret);
   assert.ok(raw.includes("preferable_recipes_available"));assert.ok(!raw.includes("Cá hấp QA"));
 });
 await t.test("Model ignoring dislike or hard alias is guarded with truly personalized fallback",async()=>{
   answer="Nấu cá hấp.";
   const dislike=await ask("Hôm nay ăn món nào?");
   assert.equal(dislike.structured_result.provider_status,"preference_guard");assert.deepEqual(cards(dislike),["Cơm QA"]);
   assert.doesNotMatch(dislike.content,/cá hấp/i);
   answer="Làm sữa nóng.";
   const allergy=await ask("Gợi ý món sáng");
   assert.equal(allergy.structured_result.provider_status,"dietary_guard");assert.deepEqual(cards(allergy),["Cơm QA"]);
   assert.doesNotMatch(allergy.content,/sữa nóng/i);
 });
 await t.test("Menu keeps FEFO availability first; soft dislike only fallback, hard never used",async()=>{
   const plan=await post(p+"/meal-plan-suggestions",{...reqBase,memberIds:[profiles[1].id],start_on:today,days:1,slots:["breakfast","lunch","dinner"]});
   assert.deepEqual(plan.entries.map(r=>r.name),["Cơm QA","Cá hấp QA","Cá hấp QA"]);
   assert.deepEqual(plan.entries[0].dislikedFoodNames,[]);
   assert.deepEqual(plan.entries.slice(1).map(r=>r.dislikedFoodNames),[["Cá"],["Cá"]]);
   assert.equal(plan.savedPreferences.dinerCount,2);
   assert.deepEqual(await api(p+"/inventory"),beforeStock);assert.deepEqual(await api(p+"/meal-plans"),beforePlans);
 });
 await t.test("Every new request reads updated saved preference; old answer snapshot is not overwritten",async()=>{
   await pref(fish,"none");
   const current=await recommend({memberIds:[profiles[1].id]});
   assert.deepEqual(current.savedPreferences.disliked,[]);assert.ok(current.savedPreferences.liked.includes("Cá"));
   const r=await ask("Gợi ý món tối nay",{allow_provider:false});
   assert.deepEqual(r.structured_result.saved_preferences.disliked,[]);
   assert.deepEqual(await api(p+"/inventory"),beforeStock);
 });
});
