// Real local model smoke: no .env / no real DB / no household data.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {createApp} from '../server/app.mjs';
import {localDb} from '../server/db.mjs';
const model=process.env.OLLAMA_MODEL||'qwen3:4b-instruct';
const user={id:randomUUID(),email:'v110-fixture@example.test',token:'fixture-'+randomUUID(),email_confirmed_at:new Date().toISOString(),user_metadata:{display_name:'Fixture'}};
const db=await localDb({authUsers:[user]});
const server=createServer(createApp({db,config:{development:true,host:'127.0.0.1',ollamaLocalEnabled:true,ollamaNoCloud:true,ollamaModel:model,recipeWebEnabled:true},localUsers:[user]}));
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port+'/api/v1';
try {
 const req=async(path,body)=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+user.token,'Content-Type':'application/json','Idempotency-Key':randomUUID()},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(280000)});const d=await r.json();assert(r.ok,JSON.stringify(d));return d;};
 const me=await req('/me'),space=(await req('/spaces')).find(s=>s.kind==='personal'),p='/spaces/'+space.id,cat=await req(p+'/catalog');
 const fish=cat.foods.find(f=>f.name==='Cá');
 await db.tx(async c=>{
  await c.query("INSERT INTO user_food_preferences(user_id,food_id,preference) VALUES($1,$2,'avoid')",[me.id,fish.id]);
  await c.query("INSERT INTO user_preferences(user_id,dietary_groups) VALUES($1,ARRAY['fish','spicy']) ON CONFLICT(user_id) DO UPDATE SET dietary_groups=EXCLUDED.dietary_groups",[me.id]);
 });
 const conv=await req(p+'/ai-conversations',{title:'Smoke v1.10'}),before=await req(p+'/inventory');
 const prompts=[
  ['Gợi ý cho tôi thực đơn ngày mai cho 5 người','auto','general'],
  ['Tại sao nước biển có vị mặn?','auto','general'],
  ['Tìm công thức món sườn sốt chua ngọt','web','recipe'],
 ];
 let failures=0;
 for(const [content,recipe_source,intent] of (process.argv.includes("--menu-only")?prompts.slice(0,1):prompts)){try{
  const start=Date.now(),r=await req(p+'/ai-conversations/'+conv.id+'/messages',{content,recipe_source,goal:'use_soon',servings:2,allow_provider:true});
  const m=r.structured_result;
  console.log(JSON.stringify({content,seconds:Math.round((Date.now()-start)/1000),provider:m.provider,status:m.provider_status,scope:m.topic_scope,servings:m.servings,answer:r.content,drafts:m.recipe_drafts?.map(d=>({name:d.name,source:d.source,ingredients:d.ingredients.map(i=>i.raw),steps:d.steps})),sources:m.web_recipes?.map(x=>({title:x.title,url:x.source_url}))}));
  assert.equal(m.saved_preferences,undefined);assert.equal(m.snapshot_date,null);assert(!r.content.includes('Dựa trên kho hiện tại'));
  if(intent==='general'){assert.equal(m.provider,'ollama');assert.equal(m.provider_status,'success');assert(m.topic_scope);}
  else assert(m.web_recipes?.length||m.recipe_drafts?.length,'No recipe answer');
 }catch(e){failures++;console.error('LIVE FAIL',content,e.message)}}
 assert.deepEqual(await req(p+'/inventory'),before);
 const count=process.argv.includes('--menu-only')?1:prompts.length; console.log('LIVE v1.10 smoke: '+(count-failures)+'/'+count+' turns passed routing and non-empty output checks; review text for quality.');if(failures)process.exitCode=1;
} finally {server.closeAllConnections();await new Promise(r=>server.close(r));await db.close();}
