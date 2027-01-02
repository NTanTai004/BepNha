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

test("Retired personalization: legacy SQL records are inert for recommendations, plan, broad chat and web fallback",async t=>{
 const db=await localDb({authUsers:users});
 let mode="normal",payloads=[],webCalls=[];
 const cfg={ollamaLocalEnabled:true,ollamaNoCloud:true,ollamaModel:model,recipeWebEnabled:true,
   recipeWebFetch:async(url)=>{webCalls.push(url);return json({meals:null});},
   ollamaFetch:async(url,opts)=>{
     if(String(url).endsWith("/api/tags"))return json({models:[{name:model,model,digest:"b".repeat(64),size:2500000000,details:{format:"gguf"}}]});
     if(mode==="offline")throw Error("offline");
     const req=JSON.parse(opts.body);payloads.push(req);const raw=req.messages.at(-1).content;
     assert(!raw.includes("OLD_PRIVATE_TASTE_NOTE")&&!raw.includes("OLD_PRIVATE_TASTE_FOOD"));
     let answer=raw.includes("sườn")?{recipes:[{name:"Sườn sốt chua ngọt",cook_minutes:35,ingredients:["400 g Sườn heo","25 g Đường","25 ml Giấm","80 ml Nước"],steps:["Chặt sườn heo, áp chảo.","Hòa đường, giấm với nước.","Om sườn trong sốt đến chín mềm."]}]}: {answer:raw.includes("thực đơn")?"Bữa sáng: bánh mì trứng. Bữa trưa: cá kho, cơm và canh rau. Bữa tối: sườn sốt chua ngọt cho 5 người. Thực đơn phù hợp với mọi nhóm tuổi, không chứa thực phẩm gây dị ứng phổ biến.":"Mặt Trăng quay quanh Trái Đất."};
     return json({model,done:true,message:{role:"assistant",content:JSON.stringify(answer)}});
   }};
 const server=createServer(createApp({db,config:cfg,localUsers:users}));
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await db.close()});
 const api=async(path,{method="GET",body,user=0,status=200}={})=>{
  const r=await fetch("http://127.0.0.1:"+server.address().port+"/api/v1"+path,{method,headers:{Authorization:"Bearer "+users[user].token,"Content-Type":"application/json","Idempotency-Key":randomUUID()},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const d=await r.json();assert.equal(r.status,status,JSON.stringify(d));return d;
 };
 const post=(path,body,user=0)=>api(path,{method:"POST",body,user});
 const profiles=await Promise.all(users.map((_,user)=>api("/me",{user})));
 const space=(await api("/spaces"))[0].id,p="/spaces/"+space;
 await post("/spaces",{kind:"household",name:"Fixture family",convert_space_id:space,confirm_share:true});
 const invite=await post(p+"/invitations",{email:users[1].email,role:"member"});
 await post("/invitations/accept",{token:invite.token},1);
 const cat=await api(p+"/catalog"),fish=cat.foods.find(f=>f.name==="Cá");
 const legacy=(await post(p+"/foods",{name:"OLD_PRIVATE_TASTE_FOOD",category_id:cat.categories[0].id,base_unit_id:fish.base_unit_id})).id;
 // Simulate a user upgrading from v1.9; no live DB used or modified.
 await db.tx(async c=>{
   for(const profile of profiles.slice(0,2)){
    await c.query("INSERT INTO user_food_preferences(user_id,food_id,preference,note) VALUES($1,$2,'avoid','OLD_PRIVATE_TASTE_NOTE'),($1,$3,'avoid','OLD_PRIVATE_TASTE_NOTE')",[profile.id,fish.id,legacy]);
    await c.query("INSERT INTO user_preferences(user_id,dietary_groups) VALUES($1,ARRAY['fish','spicy']) ON CONFLICT(user_id) DO UPDATE SET dietary_groups=EXCLUDED.dietary_groups",[profile.id]);
   }
 });
 const before=await api(p+"/inventory");
 const recipe=(await post(p+"/recipes",{name:"Cá hấp QA",base_servings:1,cook_minutes:10,visibility:"space",ingredients:[{food_id:fish.id,quantity_base:100}],steps:["Hấp cá đến chín."]})).id;
 const baseline=await post(p+"/recommendations",{goal:"use_soon",servings:1,memberIds:[profiles[1].id]});
 assert(baseline.ranked.some(r=>r.id===recipe));assert.deepEqual(baseline.dietaryGroups,[]);assert.equal(baseline.savedPreferences,undefined);
 const restricted=await post(p+"/recommendations",{goal:"use_soon",servings:1,dietaryGroups:["fish"]});
 assert(!restricted.ranked.some(r=>r.id===recipe));
 await api("/me/food-preferences",{status:410});
 await api("/me/dietary-groups",{method:"PUT",body:{groups:["fish"]},status:410});
 await api(p+"/preferences/foods",{method:"PUT",body:{food_id:fish.id,preference:"like"},status:410});
 assert.equal((await api("/me")).preferences.dietary_groups,undefined);
 const conv=await post(p+"/ai-conversations",{title:"No saved tastes"});
 const ask=(content,extra={})=>post(p+"/ai-conversations/"+conv.id+"/messages",{content,goal:"use_soon",servings:2,allow_provider:true,...extra});
 for(const q of ["Gợi ý cho tôi thực đơn ngày mai cho 5 người","Lên thực đơn bữa tối cho 5 người","Ngày mai nên ăn gì cho 5 người?"]){
   const r=await ask(q);
   assert.equal(r.structured_result.provider,"ollama");assert.equal(r.structured_result.snapshot_date,null);assert.equal(r.structured_result.servings,5);
   assert.equal(r.structured_result.saved_preferences,undefined);assert.deepEqual(r.structured_result.dietary_groups,[]);
   assert(!JSON.stringify(payloads.at(-1)).includes('"inventory"'));assert.doesNotMatch(r.content,/Dựa trên kho|chưa đáp ứng điều kiện kiêng|phù hợp với mọi nhóm tuổi|không chứa thực phẩm gây dị ứng phổ biến/);
 }
 const known=await ask("Mặt Trăng chuyển động như thế nào?",{recipe_source:"web"});assert.equal(known.structured_result.provider,"ollama");assert.match(known.content,/Mặt Trăng/);
 // Use a second actor to isolate four/minute quota.
 const conv2=await post(p+"/ai-conversations",{title:"Web fallback"},1);
 const ask2=(content,extra={})=>post(p+"/ai-conversations/"+conv2.id+"/messages",{content,goal:"use_soon",servings:2,allow_provider:true,...extra},1);
 const ribs=await ask2("Xin chào, giúp tôi tìm công thức món sườn sốt chua ngọt",{recipe_source:"web"});
 assert.equal(ribs.structured_result.provider_status,"web_fallback_draft");
 assert.equal(ribs.structured_result.recipe_drafts[0].name,"Sườn sốt chua ngọt");assert.deepEqual(ribs.structured_result.web_recipes,[]);
 assert.match(ribs.content,/không phải kết quả Internet/);
 assert.equal(ribs.structured_result.snapshot_date,null);assert.equal(webCalls.length,1);
 const stock=await ask2("Trong kho còn gì?",{allow_provider:false});assert.notEqual(stock.structured_result.snapshot_date,null);
 mode="offline";const unavailable=await ask2("Giải thích mây được hình thành thế nào?");
 assert.match(unavailable.content,/Xin lỗi/);assert.doesNotMatch(unavailable.content,/Dựa trên kho/);
 const plan=await post(p+"/meal-plan-suggestions",{goal:"use_soon",servings:1,start_on:(await api(p+"/meal-plans")).today,days:1,slots:["dinner"]});
 assert.deepEqual(plan.dietaryGroups,[]);assert.equal(plan.savedPreferences,undefined);
 assert.deepEqual(await api(p+"/inventory"),before);
 assert.equal((await db.tx(c=>c.query("SELECT count(*)::int AS n FROM user_food_preferences"))).rows[0].n,4);
});
