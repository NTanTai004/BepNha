import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { createApp } from "../server/app.mjs";
import { localDb } from "../server/db.mjs";
import { wantsAppGuide } from "../server/chat-intent.mjs";
import { wantsRecipeDraft } from "../server/recipe-ai.mjs";
import { wantsPlantBased, containsAnimalFood, clearPlantIngredient } from "../shared/plant-based.mjs";

test("Plural recipe ideas use chat; singular drafts and conservative plant-based detection",()=>{
 const q="gợi ý cho tôi vài công thức mới liên quan đến thực phẩm chay";
 assert.equal(wantsRecipeDraft(q),false);
 assert.equal(wantsPlantBased(q),true);
 assert.equal(wantsAppGuide("giới thiệu cho tôi bạn có thể giúp gì trong app này"),true);
 assert.equal(wantsAppGuide(q),false);
 assert.equal(wantsRecipeDraft("Cho tôi 3 công thức mới"),false);
 assert.equal(wantsRecipeDraft("Tạo một công thức mới cho 2 phần ăn"),true);
 assert.equal(wantsPlantBased("Tôi không ăn chay"),false);
 assert.equal(wantsPlantBased("Gợi ý món ăn từ cà chua"),false);
 for(const n of ["Cá","Nước mắm","Thịt gà","Trứng gà","Sữa tươi","Hạt nêm không rõ thành phần"])assert.equal(clearPlantIngredient(n),false,n);
 for(const n of ["Gạo trắng","Cà rốt","Rau cải","Nước","Muối","Nấm đùi gà","Sữa đậu nành","Đậu hũ"])assert.equal(clearPlantIngredient(n),true,n);
 assert.equal(containsAnimalFood("Cà chua và nấm đùi gà"),false);
 assert.equal(containsAnimalFood("Gà nấu rau củ"),true);
});

test("Exact user vegetarian conversation, filtered cards, fallback guard, separate one-recipe draft; no auto-save",async t=>{
 const model="qwen3:4b-instruct";
 const user={id:randomUUID(),email:"plant-fixture@example.test",token:"test-plant-"+randomUUID(),email_confirmed_at:new Date().toISOString(),user_metadata:{display_name:"Plant fixture"}};
 const db=await localDb({authUsers:[user]});
 let mode="ideas",requests=[];
 const toResponse=x=>Response.json(x);
 const cfg={development:true,ollamaLocalEnabled:true,ollamaNoCloud:true,ollamaModel:model,
  ollamaFetch:async(url,opts)=>{
   if(String(url).endsWith("/api/tags"))return toResponse({models:[{name:model,model,digest:"a".repeat(64),size:2500000000,details:{format:"gguf"}}]});
   const req=JSON.parse(opts.body);requests.push(req);
   const raw=req.messages.at(-1).content;
   let payload;
   if(mode==="draft"){
    assert.ok(req.format.properties.ingredients);
    const ctx=JSON.parse(raw.slice(raw.indexOf("\n")+1));
    assert.ok(ctx.catalog.some(f=>f.name==="Gạo trắng"));
    assert.ok(ctx.catalog.every(f=>clearPlantIngredient(f.name)));
    const rice=ctx.catalog.find(f=>f.name==="Gạo trắng"),water=ctx.catalog.find(f=>f.name==="Nước");
    payload={name:"Cơm gạo trắng",cook_minutes:20,ingredients:[
      {food_code:rice.code,quantity_base:100,unit_symbol:rice.unit_symbol,optional:false},
      {food_code:water.code,quantity_base:200,unit_symbol:water.unit_symbol,optional:false}],steps:["Vo gạo.","Nấu gạo cùng nước đến chín."]};
   }else{
    assert.ok(req.format.properties.answer);
    assert.match(raw,/"plant_based_only":true/);
    assert.doesNotMatch(raw,/"name":"Cơm gà rau củ"|"name":"Trứng sốt cà chua"|"food_name":"Thịt gà"/);
    payload={answer:mode==="unsafe"?"Cơm gà rau củ":"1. Canh rau cải: luộc rau.\n2. Cà chua nướng: nướng lát cà chua.\nĐây là ý tưởng chưa lưu, cần kiểm tra nguyên liệu."};
   }
   return toResponse({model,done:true,message:{role:"assistant",content:JSON.stringify(payload)}});
  }};
 const server=createServer(createApp({db,config:cfg,localUsers:[user]}));
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 t.after(async()=>{await new Promise(r=>server.close(r));await db.close()});
 const base="http://127.0.0.1:"+server.address().port+"/api/v1";
 const api=async(path,body)=>{
  const r=await fetch(base+path,{method:body===undefined?"GET":"POST",headers:{Authorization:"Bearer "+user.token,"Content-Type":"application/json","Idempotency-Key":randomUUID()},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=await r.json();assert.equal(r.status,200,JSON.stringify(data));return data;
 };
 await api("/me");
 const space=(await api("/spaces")).find(s=>s.kind==="personal").id,p="/spaces/"+space;
 const catalog=await api(p+"/catalog");
 const unit=catalog.units.find(u=>u.symbol==="g"),location=catalog.locations[0];
 for(const name of ["Thịt gà","Gạo trắng"]){
  const f=catalog.foods.find(x=>x.name===name);
  const intake=await api(p+"/intake-batches",{method:"manual",lines:[{food_id:f.id,quantity_input:300,input_unit_id:unit.id,location_id:location.id,acquired_on:new Date().toISOString().slice(0,10)}]});
  await api(p+"/intake-batches/"+intake.id+"/confirm",{revision:intake.revision,acknowledge_duplicate_source:false});
 }
 const conv=await api(p+"/ai-conversations",{title:"Plant QA"});
 const beforeRecipes=await api(p+"/recipes"),beforeStock=await api(p+"/inventory");
 const ask=(q,extra={})=>api(p+"/ai-conversations/"+conv.id+"/messages",{content:q,goal:"taste",servings:2,allow_provider:true,...extra});
 const q="gợi ý cho tôi vài công thức mới liên quan đến thực phẩm chay";
 const cards=m=>[...m.structured_result.ranked,...m.structured_result.nearMatches].map(r=>r.name);
 const guide=await ask("giới thiệu cho tôi bạn có thể giúp gì trong app này");
 assert.equal(guide.structured_result.provider,"guide");assert.equal(guide.structured_result.provider_status,"app_guide");
 assert.equal(guide.structured_result.snapshot_date,null);assert.deepEqual(cards(guide),[]);
 assert.match(guide.content,/Mình là trợ lý Bếp Nhà/);assert.equal(requests.length,0);
 const actual=await ask(q);
 assert.equal(actual.structured_result.provider,"ollama");
 assert.equal(actual.structured_result.plant_based_only,true);
 assert(!actual.structured_result.recipe_draft);
 assert.match(actual.content,/Canh rau cải/);assert.match(actual.content,/Cà chua nướng/);
 assert.deepEqual(cards(actual),["Canh rau củ"]);
 const fallback=await ask(q,{allow_provider:false});
 assert.equal(fallback.structured_result.provider,"algorithm");assert.deepEqual(cards(fallback),["Canh rau củ"]);
 assert.doesNotMatch(fallback.content,/Cơm gà|Trứng sốt/);
 mode="unsafe";
 const guarded=await ask("Gợi ý 3 món chay đơn giản");
 assert.equal(guarded.structured_result.provider_status,"dietary_guard");
 assert.doesNotMatch(guarded.content,/Cơm gà|Trứng sốt/);
 mode="draft";
 const draft=await ask("Tạo một công thức mới món chay từ gạo");
 assert.equal(draft.structured_result.provider,"ollama");
 assert.equal(draft.structured_result.recipe_draft.name,"Cơm gạo trắng");
 assert.deepEqual(await api(p+"/recipes"),beforeRecipes);
 assert.deepEqual(await api(p+"/inventory"),beforeStock);
 assert.equal(requests.length,3);
});
