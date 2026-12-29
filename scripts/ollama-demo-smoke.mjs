// Explicitly invoked, synthetic isolated end-to-end test. Never reads .env,
// a real Supabase project, user accounts, or a real pantry.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {randomUUID as uuid} from "node:crypto";
import {localDb} from "../server/db.mjs";
import {createApp} from "../server/app.mjs";
import { LOCAL_MODELS } from "../server/ai-chat.mjs";

const model=process.env.OLLAMA_MODEL??"qwen3:4b-instruct";
if(process.env.OLLAMA_NO_CLOUD!=="1"||!LOCAL_MODELS.includes(model)){
  console.error("Khởi động Ollama với cloud tắt và đặt OLLAMA_NO_CLOUD=1, OLLAMA_MODEL=model cục bộ được hỗ trợ.");
  process.exit(1);
}
const u={id:uuid(),email:"local-ai-smoke@example.test",token:"fixture-"+uuid(),email_confirmed_at:new Date().toISOString(),user_metadata:{display_name:"Bếp giả lập"}};
const db=await localDb({authUsers:[u]});
const config={ollamaLocalEnabled:true,ollamaNoCloud:true,ollamaModel:model,geminiTestMode:false};
const app=createServer(createApp({db,config,localUsers:[u]}));
await new Promise((r,j)=>{app.on("error",j);app.listen(0,"127.0.0.1",r)});
const base="http://127.0.0.1:"+app.address().port+"/api/v1";
const req=async(path,body)=>{
  const r=await fetch(base+path,{method:body===undefined?"GET":"POST",headers:{Authorization:"Bearer "+u.token,"Content-Type":"application/json","Idempotency-Key":uuid()},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(150000)});
  const d=await r.json();assert.equal(r.status,200,path+" "+r.status+" "+JSON.stringify(d));return d;
};
try{
 await req("/me");
 const space=(await req("/spaces"))[0].id,p="/spaces/"+space;
 const cat=await req(p+"/catalog");
 const rice=cat.foods.find(f=>f.name==="Gạo trắng"),carrot=cat.foods.find(f=>f.name==="Cà rốt"),water=cat.foods.find(f=>f.name==="Nước");
 const unit=cat.units.find(f=>f.symbol==="g"),ml=cat.units.find(f=>f.symbol==="ml"),location=cat.locations[0];
 const acquired_on=new Date().toISOString().slice(0,10);
 const batch=await req(p+"/intake-batches",{method:"manual",lines:[{food_id:rice.id,quantity_input:250,input_unit_id:unit.id,location_id:location.id,acquired_on},{food_id:carrot.id,quantity_input:100,input_unit_id:unit.id,location_id:location.id,acquired_on},{food_id:water.id,quantity_input:500,input_unit_id:ml.id,location_id:location.id,acquired_on}]});
 await req(p+"/intake-batches/"+batch.id+"/confirm",{revision:batch.revision,acknowledge_duplicate_source:false});
 const before=await req(p+"/inventory");
 const conv=await req(p+"/ai-conversations",{title:"Kiểm thử AI local"});
 const ask=(content,goal="taste")=>req(p+"/ai-conversations/"+conv.id+"/messages",{content,goal,servings:1,allow_provider:true,synthetic_data:false});
 if(!process.argv.includes("--draft-only")){
 const answer=await ask("Có gạo và cà rốt, gợi ý một cách nấu đơn giản bằng tiếng Việt trong hai câu.");
 assert.equal(answer.structured_result.provider,"ollama",answer.content);
 assert.equal(answer.structured_result.provider_status,"success");
 assert.match(answer.content,/[àáảãạăâđêôơư]/i,"model did not answer in Vietnamese");
 console.log("PASS Ollama thật + HTTP + SQL giả lập: sinh câu trả lời tự nhiên\n"+answer.content);
 assert.deepEqual(await req(p+"/inventory"),before);
 }
 if(process.argv.includes("--draft")||process.argv.includes("--draft-only")){
   const recipeCount=(await req(p+"/recipes")).length;
   const draftResponse=await ask("Tạo công thức mới món cơm cà rốt cho 1 phần, dùng 100 g gạo trắng, 50 g cà rốt và 200 ml nước. Chỉ dùng đúng ba nguyên liệu có mã trong kho này, khai báo cả nước, viết 3 bước ngắn.","no_purchase");
   assert.equal(draftResponse.structured_result.provider,"ollama",draftResponse.content);
   const draft=draftResponse.structured_result.recipe_draft;
   assert.ok(draft?.ingredients?.length&&draft?.steps?.length,"no structured draft");
   assert.equal((await req(p+"/recipes")).length,recipeCount);
   assert.deepEqual(await req(p+"/inventory"),before);
   const saved=await req(p+"/recipes",{name:draft.name,base_servings:draft.base_servings,cook_minutes:draft.cook_minutes,visibility:"space",source:"ai",source_url:null,ingredients:draft.ingredients.map(i=>({food_id:i.food_id,quantity_base:i.quantity_base,optional:i.optional})),steps:draft.steps});
   assert.ok(saved.id);
   assert.equal((await req(p+"/recipes")).length,recipeCount+1);
   assert.deepEqual(await req(p+"/inventory"),before);
   console.log("PASS Ollama thật: tạo bản nháp, không tự ghi; xác nhận lưu công thức và không trừ kho. Món: "+draft.name);
 }
}finally{await new Promise(r=>app.close(r));await db.close();}
