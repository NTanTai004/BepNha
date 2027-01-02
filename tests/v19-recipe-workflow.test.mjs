import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {createApp} from '../server/app.mjs';
import {localDb} from '../server/db.mjs';
import {recipeWorkflow,checkRecipeCoherence,explicitServingCount} from '../server/recipe-workflow.mjs';
const first='xin chào, giúp tôi tìm 3 công thức mới liên quan đến món canh và lập công thức cho tôi';
const names='canh chua, canh rau củ, canh gà';
const third='giúp tôi tìm các công thức mới';
const model='qwen3:4b-instruct';
const dishes=[
 {name:'Canh chua cà chua',cook_minutes:20,ingredients:['200 g Cà chua','100 g Đậu hũ','500 ml Nước'],steps:['Cắt cà chua và đậu hũ.','Đun nước, nấu cà chua và đậu hũ đến chín.']},
 {name:'Canh rau củ',cook_minutes:20,ingredients:['100 g Cà rốt','150 g Khoai tây','500 ml Nước'],steps:['Rửa và cắt cà rốt, khoai tây.','Đun nước, nấu cà rốt và khoai tây đến chín mềm.']},
 {name:'Canh gà gừng',cook_minutes:25,ingredients:['250 g Thịt gà','10 g Gừng','500 ml Nước'],steps:['Sơ chế thịt gà và gừng.','Đun nước với gừng, nấu đến khi thịt gà chín kỹ.']},
];
test('Intent combines find + write, captures exact list, broad discovery; preserves explicit source and stock',()=>{
 assert.equal(recipeWorkflow(first).count,3);assert.equal(recipeWorkflow(first).topic,'canh');
 assert.deepEqual(recipeWorkflow(names).names,['canh chua','canh rau củ','canh gà']);
 assert.equal(recipeWorkflow(third).count,3);
 assert.equal(recipeWorkflow('Tìm công thức món liên quan đến gà rán'),null);
 assert.equal(recipeWorkflow(first,{source:'web'}),null);
 assert.equal(recipeWorkflow(first,{source:'pantry'}),null);
 assert.equal(recipeWorkflow(first,{goal:'no_purchase'}),null);
 assert.equal(recipeWorkflow('giúp tôi tạo công thức cho 3 món đó'),null);
 const phrasing='Bạn viết giúp mình cách làm đậu hũ sốt nấm cho hai người nhé';
 assert.deepEqual(recipeWorkflow(phrasing).names,['đậu hũ sốt nấm']);assert.equal(explicitServingCount(phrasing),2);
 assert.equal(explicitServingCount('Tạo công thức bánh xèo cho 4 người'),4);
});
test('Exact three supplied screenshots replayed through real HTTP + private SQL; no stock mutation; three reviewable drafts even if provider returns wrong output',async t=>{
 const u={id:randomUUID(),email:'v19@example.test',token:'fixture-'+randomUUID(),email_confirmed_at:new Date().toISOString(),user_metadata:{display_name:'Fixture'}};
 const db=await localDb({authUsers:[u]});let mode='good',calls=[];
 const config={development:true,host:'127.0.0.1',ollamaLocalEnabled:true,ollamaNoCloud:true,ollamaModel:model,recipeWebEnabled:true,
  recipeWebFetch:()=>assert.fail('Recipe generation must not send private data to web'),
  ollamaFetch:async(url,opts)=>{
    if(url.endsWith('/api/tags'))return Response.json({models:[{name:model,model,digest:'a'.repeat(64),size:2500000000,details:{format:'gguf'}}]});
    const b=JSON.parse(opts.body),msg=b.messages.at(-1).content;calls.push(msg);
    assert(!msg.includes('"inventory"')&&!msg.includes('v19@example.test')&&!msg.includes(u.id));
    const structured=Boolean(b.format.properties.recipes);
    const recipes=mode==='wrong'?[{...dishes[0],name:'Cơm gà'},...dishes.slice(1)]:mode==='unsafe'?[{...dishes[0],ingredients:['100 g Sữa tươi','100 g Chuối'],steps:['Cắt chuối.','Cho sữa tươi vào.']},...dishes.slice(1)]:dishes;
    const fresh=[{name:'Canh bí đỏ',cook_minutes:20,ingredients:['200 g Bí đỏ','500 ml Nước'],steps:['Cắt bí đỏ.','Nấu bí đỏ trong nước đến mềm.']},{...dishes[1],name:'Canh khoai tây'},{...dishes[2],name:'Gà hấp gừng'}];
    const target=structured?JSON.parse(msg.slice(msg.indexOf('\n')+1)).required_names:[];
    const selection=target?.length===1?recipes.filter(r=>r.name.toLowerCase().startsWith(target[0].toLowerCase())):msg.includes('giúp tôi tìm các công thức mới')?fresh:recipes;
    const payload=structured?{recipes:selection}: {answer:'Có thể cân nhắc cá nếu muốn, hoặc chọn canh rau củ.'};
    return Response.json({model,done:true,message:{role:'assistant',content:JSON.stringify(payload)}});
  }};
 const server=createServer(createApp({db,config,localUsers:[u]}));await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await new Promise(r=>server.close(r));await db.close()});
 const base='http://127.0.0.1:'+server.address().port+'/api/v1';
 const req=async(path,body,method=body===undefined?'GET':'POST')=>{const resp=await fetch(base+path,{method,headers:{Authorization:'Bearer '+u.token,'Content-Type':'application/json','Idempotency-Key':randomUUID()},...(body===undefined?{}:{body:JSON.stringify(body)})});const data=await resp.json();assert.ok(resp.ok,JSON.stringify(data));return data;};
 await req('/me');const space=(await req('/spaces')).find(s=>s.kind==='personal'),p='/spaces/'+space.id,catalog=await req(p+'/catalog');
 for(const [name,preference] of [['Cá','dislike'],['Sữa tươi','avoid'],['Chuối','avoid']])await req(p+'/preferences/foods',{food_id:catalog.foods.find(x=>x.name===name).id,preference},'PUT');
 const inv=await req(p+'/inventory'),recipes=await req(p+'/recipes');
 const conv=await req(p+'/ai-conversations',{title:'Replay screenshots'});
 const ask=(content,extra={})=>req(p+'/ai-conversations/'+conv.id+'/messages',{content,servings:2,goal:'taste',allow_provider:true,...extra});
 for(const q of [first,names,third]){
   const r=await ask(q);assert.equal(r.structured_result.intent,'recipe_workflow');assert.equal(r.structured_result.provider,'ollama');
   assert.equal(r.structured_result.recipe_drafts.length,3);assert.equal(r.structured_result.snapshot_date,null);assert.deepEqual(r.structured_result.ranked,[]);
   assert(r.structured_result.recipe_drafts.every(d=>d.steps.length&&d.ingredients.length&&d.review_format==='ingredient_lines'));
   assert.doesNotMatch(r.content,/Bạn muốn tạo những món nào|Dựa trên kho hiện tại|Câu trả lời AI chưa đúng khẩu vị/);
 }
 assert.match(calls[0],/"category":"canh"/);
 assert.match(calls[1],/"required_names":\["canh chua"\]/);assert.match(calls[2],/"required_names":\["canh rau củ"\]/);assert.match(calls[3],/"required_names":\["canh gà"\]/);
 assert.match(calls[4],/"dislike":\["Cá"\]/);
 const ordinal=await ask("món thứ 2");assert.equal(ordinal.structured_result.recipe_drafts[0].name,"Canh khoai tây");assert.equal(ordinal.structured_result.provider_status,"recipe_reused");assert.equal(calls.length,5);
 mode='unsafe';const bad=await ask(names);assert.equal(bad.structured_result.provider,'ollama');assert.equal(bad.structured_result.recipe_drafts.length,3);assert.equal(bad.structured_result.provider_status,'recipe_partial_model');
 assert(bad.structured_result.recipe_drafts.every(d=>!JSON.stringify(d).match(/Sữa tươi|Chuối/)));
 assert.equal(calls.length,8,'hard-excluded ingredients were actually returned by provider before fallback');
 mode='wrong';const wrong=await ask(first);assert.equal(wrong.structured_result.provider,'recipe_samples');assert.equal(wrong.structured_result.recipe_drafts.length,3);
 assert(wrong.structured_result.recipe_drafts.every(d=>d.name.startsWith('Canh')&&d.source==='sample'));
 assert.match(wrong.content,/công thức mẫu/);
 assert.deepEqual(await req(p+'/inventory'),inv);assert.deepEqual(await req(p+'/recipes'),recipes);
 // Real stock query remains on its own lane and read-only.
 const pantry=await ask('Trong kho còn gì?',{allow_provider:false,recipe_source:'pantry'});assert.notEqual(pantry.structured_result.snapshot_date,null);assert.equal(pantry.structured_result.recipe_drafts,undefined);
});

test('Ordinary non-food questions default to general conversation without stock or preferences; honest failure; new named draft not catalog-limited',async t=>{
 const u={id:randomUUID(),email:'general-v19@example.test',token:'t-'+randomUUID(),email_confirmed_at:new Date().toISOString(),user_metadata:{display_name:'Synthetic'}};
 const db=await localDb({authUsers:[u]});let offline=false,seen=[];
 const config={development:true,host:'127.0.0.1',ollamaLocalEnabled:true,ollamaNoCloud:true,ollamaModel:model,recipeWebEnabled:true,recipeWebFetch:()=>assert.fail('not explicit web'),
 ollamaFetch:async(url,options)=>{
  if(offline)throw Error('unavailable');
  if(url.endsWith('/api/tags'))return Response.json({models:[{name:model,model,digest:'a'.repeat(64),size:2500000000,details:{format:'gguf'}}]});
  const b=JSON.parse(options.body),msg=b.messages.at(-1).content;seen.push(msg);
  const content=b.format.properties.recipes?{recipes:[msg.includes('đậu hũ sốt nấm')?{name:'Đậu hũ sốt nấm',cook_minutes:20,ingredients:['200 g Đậu hũ','120 g Nấm','100 ml Nước'],steps:['Cắt đậu hũ và nấm.','Nấu nấm với nước, thêm đậu hũ đến chín.']}:{name:'Bánh xèo',cook_minutes:25,ingredients:['100 g Bột gạo','200 ml Nước','100 g Giá đỗ'],steps:['Pha bột gạo với nước.','Đổ bột vào chảo, thêm giá đỗ và làm chín.']}]}:
   {answer:'Bầu trời có màu xanh do ánh sáng xanh bị tán xạ mạnh hơn trong khí quyển.'};
  return Response.json({model,done:true,message:{role:'assistant',content:JSON.stringify(content)}});
 }};
 const server=createServer(createApp({db,config,localUsers:[u]}));await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{await new Promise(r=>server.close(r));await db.close()});
 const base='http://127.0.0.1:'+server.address().port+'/api/v1';
 const req=async(path,body,method=body===undefined?'GET':'POST')=>{const r=await fetch(base+path,{method,headers:{Authorization:'Bearer '+u.token,'Content-Type':'application/json','Idempotency-Key':randomUUID()},...(body===undefined?{}:{body:JSON.stringify(body)})});const d=await r.json();assert(r.ok,JSON.stringify(d));return d};
 await req('/me');const p='/spaces/'+(await req('/spaces')).find(s=>s.kind==='personal').id,cat=await req(p+'/catalog');
 await req(p+'/preferences/foods',{food_id:cat.foods.find(f=>f.name==='Sữa tươi').id,preference:'avoid'},'PUT');
 const conv=await req(p+'/ai-conversations',{title:'General question'});
 const ask=content=>req(p+'/ai-conversations/'+conv.id+'/messages',{content,goal:'taste',servings:2,allow_provider:true});
 const other=await ask('Tại sao bầu trời có màu xanh?');
 assert.equal(other.structured_result.provider,'ollama');assert.equal(other.structured_result.topic_scope,'general_knowledge');assert.match(other.content,/tán xạ/);
 assert(!seen[0].includes('Sữa tươi')&&!seen[0].includes('"inventory"'));assert.deepEqual(other.structured_result.ranked,[]);
 const created=await ask('Tạo công thức bánh xèo');assert.equal(created.structured_result.intent,'recipe_workflow');assert.equal(created.structured_result.recipe_drafts[0].name,'Bánh xèo');assert(created.structured_result.recipe_drafts[0].ingredients.some(i=>!i.food_id));
 const varied=await ask('Bạn viết giúp mình cách làm đậu hũ sốt nấm cho hai người nhé');assert.equal(varied.structured_result.recipe_drafts[0].name,'Đậu hũ sốt nấm');assert.equal(varied.structured_result.recipe_drafts[0].base_servings,2);
 offline=true;const no=await ask('Một câu hỏi hoàn toàn mới về vật lý');
 assert.equal(no.structured_result.provider_status,'ollama_unavailable');assert.match(no.content,/Xin lỗi, hiện mình chưa tìm được câu trả lời phù hợp/);assert.doesNotMatch(no.content,/Dựa trên kho|Thuật toán kho/);
});

test('Quality checks reject model-produced incoherence not just wrong title',()=>{
 assert.equal(checkRecipeCoherence({name:'Canh chua dưa hấu',ingredients:['200 g dưa hấu','100 ml nước cốt dừa','50 g đường','100 ml nước lọc'],steps:['Đun nước với dưa hấu.','Thêm đường và nước cốt dừa.']},2),'soup_liquid_low');
 assert.equal(checkRecipeCoherence({name:'Canh chua dưa hấu',ingredients:['200 g dưa hấu','500 ml nước','50 g đường'],steps:['Đun nước với dưa hấu.','Thêm đường.']},2),'sour_component_missing');
 assert.equal(checkRecipeCoherence({name:'Canh rau củ',ingredients:['200 g cà rốt','500 ml nước','100 ml nước cốt dừa'],steps:['Cắt cà rốt.','Đun nước và nấu cà rốt.']},2),'ingredient_unused');
 assert.equal(checkRecipeCoherence({...dishes[0],ingredients:["200 g Cà chua","20","500 ml nước"]},2),"ingredient_name_missing");
 assert.equal(checkRecipeCoherence({...dishes[1],ingredients:["150 g Cà rốt","500 ml nước"]},2,{foods:[{name:"Khoai tây"},{name:"Cà rốt"}]}),"undeclared_ingredient");
 assert.equal(checkRecipeCoherence(dishes[0],2),null);
});
