// Optional acceptance test: actual installed Ollama qwen3:4b-instruct,
// synthetic SQL/profile only, no .env, real Supabase, or cloud model.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {createApp} from '../server/app.mjs';
import {localDb} from '../server/db.mjs';
const model=process.env.OLLAMA_MODEL||'qwen3:4b-instruct';
const user={id:randomUUID(),email:'v19-replay@example.test',token:'fixture-'+randomUUID(),email_confirmed_at:new Date().toISOString(),user_metadata:{display_name:'Fixture'}};
const db=await localDb({authUsers:[user]});
const server=createServer(createApp({db,config:{development:true,host:'127.0.0.1',ollamaLocalEnabled:true,ollamaNoCloud:true,ollamaModel:model,recipeWebEnabled:false},localUsers:[user]}));
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port+'/api/v1';
try{
 const req=async(path,body,method=body===undefined?'GET':'POST')=>{const r=await fetch(base+path,{method,headers:{Authorization:'Bearer '+user.token,'Content-Type':'application/json','Idempotency-Key':randomUUID()},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(270000)});const data=await r.json();assert.ok(r.ok,JSON.stringify(data));return data;};
 await req('/me');const space=(await req('/spaces')).find(s=>s.kind==='personal'),p='/spaces/'+space.id,catalog=await req(p+'/catalog');
 for(const [name,preference] of [['Cá','dislike'],['Sữa tươi','avoid'],['Chuối','avoid']])await req(p+'/preferences/foods',{food_id:catalog.foods.find(x=>x.name===name).id,preference},'PUT');
 const inv=await req(p+'/inventory'),recipes=await req(p+'/recipes'),conv=await req(p+'/ai-conversations',{title:'Live local v1.9 replay'});
 const allPrompts=['xin chào, giúp tôi tìm 3 công thức mới liên quan đến món canh và lập công thức cho tôi','canh chua, canh rau củ, canh gà','giúp tôi tìm các công thức mới'];
 const namedOnly=process.argv.includes('--named-only');
 const generalOnly=process.argv.includes('--general-only');
 const prompts=generalOnly?[]:namedOnly?[allPrompts[1]]:allPrompts;
 for(const content of prompts){
  const start=Date.now();
  const result=await req(p+'/ai-conversations/'+conv.id+'/messages',{content,goal:'taste',servings:2,allow_provider:true});
  const meta=result.structured_result;
  console.log(JSON.stringify({content,provider:meta.provider,status:meta.provider_status,model_status:meta.recipe_model_status,seconds:Math.round((Date.now()-start)/1000),drafts:(meta.recipe_drafts??[]).map(d=>({name:d.name,source:d.source,ingredients:d.ingredients.map(i=>i.raw),steps:d.steps})),ranked:meta.ranked?.length}));
  assert.equal(meta.intent,'recipe_workflow');assert.equal(meta.recipe_drafts.length,3);assert.equal(meta.snapshot_date,null);assert.deepEqual(meta.ranked,[]);
  assert.doesNotMatch(result.content,/Dựa trên kho hiện tại|Bạn muốn tạo những món nào/);
 }
 assert.deepEqual(await req(p+'/inventory'),inv);assert.deepEqual(await req(p+'/recipes'),recipes);
 if(!namedOnly){
  const content='Tại sao bầu trời có màu xanh?';
  const started=Date.now(),r=await req(p+'/ai-conversations/'+conv.id+'/messages',{content,goal:'taste',servings:2,allow_provider:true});
  console.log(JSON.stringify({content,provider:r.structured_result.provider,status:r.structured_result.provider_status,topic:r.structured_result.topic_scope,seconds:Math.round((Date.now()-started)/1000),answer:r.content}));
  assert.equal(r.structured_result.topic_scope,'general_knowledge');assert.equal(r.structured_result.snapshot_date,null);assert.deepEqual(r.structured_result.ranked,[]);
 }
 console.log('LIVE REPLAY done: '+prompts.length+' useful recipe sets, no inventory/library writes (provider labels above).');
}finally{await new Promise(r=>server.close(r));await db.close();}
