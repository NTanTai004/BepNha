import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID as uuid} from 'node:crypto';
import {createServer} from 'node:http';
import {localDb} from '../server/db.mjs';
import {createApp} from '../server/app.mjs';
import {wantsRecipeDraft} from '../server/recipe-ai.mjs';

test('Detect explicit new recipe creation, not ordinary recipe lookup/gợi ý',()=>{
 for(const q of ['Tạo công thức mới từ gạo','Giúp tôi viết công thức món cơm','hãy tạo cho tôi một công thức mới','Cho tôi công thức mới','Soạn công thức'])assert(wantsRecipeDraft(q),q);
 for(const q of ['Gợi ý công thức ngon','Hôm nay ăn gì?','Xem công thức','Không tạo công thức mới','Cách tạo công thức','Lập kế hoạch bữa tối','Gợi ý món trong kho'])assert(!wantsRecipeDraft(q),q);
});

const listen=s=>new Promise((r,j)=>{s.once('error',j);s.listen(0,'127.0.0.1',r)});
const model='qwen3:4b-instruct';
const tag={name:model,model,digest:'a'.repeat(64),size:2500000000,details:{format:'gguf'}};
const json=x=>new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}});
const result=x=>json({model,done:true,message:{role:'assistant',content:JSON.stringify(x)}});
const users=['owner','member','viewer'].map(name=>({id:uuid(),email:name+'@example.test',token:'draft-qa-'+uuid(),email_confirmed_at:new Date().toISOString(),user_metadata:{display_name:'QA-'+name}}));

test('Live-mode authenticated Ollama draft and direct endpoint: scoped catalog, private persistence, no writes before explicit save',async t=>{
 const sql=await localDb({authUsers:users});
 const auth=createServer((r,s)=>{
  const user=users.find(u=>r.headers.authorization==='Bearer '+u.token);
  s.writeHead(user?200:401,{'Content-Type':'application/json'});s.end(JSON.stringify(user??{}));
 });
 await listen(auth);
 let mode='valid',calls=[],modelStarted,finishModel;
 const cfg={development:true,supabaseUrl:'http://127.0.0.1:'+auth.address().port,anonKey:'sb_publishable_fixture_local_auth',ollamaLocalEnabled:true,ollamaNoCloud:true,ollamaModel:model,geminiTestMode:true,geminiKey:'fixture-not-a-real-gemini-key',geminiModel:'fixture',
  aiFetch:async()=>assert.fail('No Gemini on real-DB mode'),
  ollamaFetch:async(url,opts)=>{
   assert.match(url,/^http:\/\/127\.0\.0\.1:11434\/api\/(tags|chat)$/);
   if(url.endsWith('/api/tags'))return json({models:[tag]});
   const payload=JSON.parse(opts.body);calls.push(payload);
   if(mode==='busy'){modelStarted();await new Promise(r=>finishModel=r);}
   if(!payload.format.properties.ingredients)return result({answer:'Cơm có thể phù hợp nếu đủ nguyên liệu.'});
   const raw=payload.messages.at(-1).content,ctx=JSON.parse(raw.slice(raw.indexOf('\n')+1));
   const rice=ctx.catalog.find(f=>f.name==='Gạo trắng');assert.ok(rice);
   const excluded=['Cá','Ớt'];if(mode==='diet')assert(!ctx.catalog.some(f=>excluded.includes(f.name)));
   return result({name:'Cơm QA mới',cook_minutes:15,ingredients:[{food_code:mode==='unknown'?'F999':rice.code,unit_symbol:rice.unit_symbol,quantity_base:mode==='shortage'?9999:100,optional:false}],steps:['Vo gạo.',mode==='diet'?'Thêm nước mắm.':'Nấu chín gạo.']});
  }};
 const server=createServer(createApp({db:{mode:'supabase',tx:sql.tx.bind(sql)},config:cfg}));await listen(server);
 t.after(async()=>{await Promise.all([server,auth].map(s=>new Promise(r=>s.close(r))));await sql.close()});
 const base='http://127.0.0.1:'+server.address().port;
 const api=async(path,body,user=0,status=200,key=uuid())=>{
  const r=await fetch(base+'/api/v1'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+users[user].token,'Content-Type':'application/json','Idempotency-Key':key},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(30000)});
  const data=await r.json();assert((Array.isArray(status)?status:[status]).includes(r.status),path+' '+r.status+' '+JSON.stringify(data));return data;
 };
 const owner=await api('/me'),mem=await api('/me',undefined,1),viewer=await api('/me',undefined,2);
 const space=(await api('/spaces')).find(s=>s.kind==='personal').id,path='/spaces/'+space;
 await api('/spaces',{kind:'household',name:'QA recipe shared',convert_space_id:space,confirm_share:true});
 for(const [i,role] of [[1,'member'],[2,'viewer']]){
  const invite=await api(path+'/invitations',{email:users[i].email,role});
  await api('/invitations/accept',{token:invite.token},i);
 }
 const cat=await api(path+'/catalog'),rice=cat.foods.find(f=>f.name==='Gạo trắng'),unit=cat.units.find(u=>u.symbol==='g'),loc=cat.locations[0];
 const intake=await api(path+'/intake-batches',{method:'manual',lines:[{food_id:rice.id,quantity_input:430,input_unit_id:unit.id,location_id:loc.id,acquired_on:new Date().toISOString().slice(0,10)}]});
 await api(path+'/intake-batches/'+intake.id+'/confirm',{revision:intake.revision,acknowledge_duplicate_source:false});
 const beforeStock=await api(path+'/inventory'),beforeRecipes=(await api(path+'/recipes')).length;
 const convs=await Promise.all([0,1,2].map(i=>api(path+'/ai-conversations',{title:'Draft private '+i},i)));
 const chat=(i,content,extras={},key=uuid())=>api(path+'/ai-conversations/'+convs[i].id+'/messages',{content,goal:'taste',servings:2,recipe_source:'pantry',allow_provider:true,synthetic_data:false,...extras},i,200,key);
 // User-visible request, one model call and idempotence.
 const key=uuid(),question='Tạo công thức mới từ gạo cho 2 phần';
 const response=await chat(0,question,{},key),draft=response.structured_result.recipe_draft;
 assert.equal(response.structured_result.provider,'ollama');assert.equal(draft.status,'draft');assert.equal(draft.ingredients[0].food_id,rice.id);
 assert.equal((await chat(0,question,{},key)).id,response.id);assert.equal(calls.length,1);
 assert.equal((await api(path+'/ai-conversations/'+convs[0].id+'/messages')).find(m=>m.id===response.id).structured_result.recipe_draft.name,draft.name);
 await api(path+'/ai-conversations/'+convs[0].id+'/messages',undefined,1,[403,404]);
 assert.equal((await api(path+'/recipes')).length,beforeRecipes);assert.deepEqual(await api(path+'/inventory'),beforeStock);
 const beforeRank=await api(path+'/recommendations',{goal:'taste',servings:2});assert(![...beforeRank.ranked,...beforeRank.nearMatches].some(r=>r.name===draft.name));
 // Viewer can chat but cannot generate a savable draft or reach direct route.
 const beforeViewer=calls.length;const denied=await chat(2,question);
 assert.equal(denied.structured_result.provider_status,'draft_viewer');assert(!denied.structured_result.recipe_draft);assert.equal(calls.length,beforeViewer);
 await api(path+'/recipe-draft',{prompt:question,allow_provider:true,servings:2},2,403);
 // Explicit user action with validated IDs is necessary to save.
 const saved=await api(path+'/recipes',{name:draft.name,base_servings:draft.base_servings,cook_minutes:draft.cook_minutes,source:'ai',ingredients:draft.ingredients.map(({food_id,quantity_base,optional})=>({food_id,quantity_base,optional})),steps:draft.steps});
 assert.ok((await api(path+'/recipes')).some(r=>r.id===saved.id&&r.source==='ai'));
 const rank=await api(path+'/recommendations',{goal:'taste',servings:2});assert([...rank.ranked,...rank.nearMatches].some(r=>r.id===saved.id));
 assert.deepEqual(await api(path+'/inventory'),beforeStock);
 // Ordinary suggestions never trigger creation.
 const generic=await chat(0,'Gợi ý món tối nay');assert(!generic.structured_result.recipe_draft);assert.equal(generic.structured_result.provider,'ollama');
 // Model violations never persist a draft.
 mode='shortage';const shortage=await chat(0,question,{goal:'no_purchase'});assert.equal(shortage.structured_result.provider_status,'draft_invalid');assert(!shortage.structured_result.recipe_draft);
 mode='unknown';const unknown=await chat(0,question);assert.equal(unknown.structured_result.provider_status,'draft_invalid');assert(!unknown.structured_result.recipe_draft);
 mode='diet';const dietary=await chat(1,'Tạo công thức mới không ăn cá',{dietaryGroups:['fish']});assert.equal(dietary.structured_result.provider_status,'draft_dietary_review');assert(!dietary.structured_result.recipe_draft);
 mode='valid';const direct=await api(path+'/recipe-draft',{prompt:question,goal:'taste',servings:2,allow_provider:true},1);assert.equal(direct.status,'draft');
 const off=await chat(1,question,{allow_provider:false});assert.equal(off.structured_result.provider_status,'not_consented');assert(!off.structured_result.recipe_draft);
 // Single local generation gate across direct draft and chat routes.
 mode='busy';const began=new Promise(r=>modelStarted=r);
 const pending=chat(1,question);await began;
 try{
  const denied=await api(path+'/recipe-draft',{prompt:question,goal:'taste',servings:2,allow_provider:true},1,503);
  assert.match(JSON.stringify(denied),/đang trả lời yêu cầu khác/);
 }finally{finishModel();}
 assert.equal((await pending).structured_result.provider,'ollama');
 assert.equal((await api(path+'/recipes')).length,beforeRecipes+1);assert.deepEqual(await api(path+'/inventory'),beforeStock);
 for(const p of calls)for(const x of [owner.id,mem.id,viewer.id,space,rice.id,...users.flatMap(u=>[u.token,u.email]),'fixture-not-a-real-gemini-key'])assert(!JSON.stringify(p).includes(x),'private identifier in request');
});

test('Controlled synthetic Gemini demo can draft, but only with synthetic acknowledgment',async t=>{
 const user=users[0],sql=await localDb({authUsers:[user]});let calls=0;
 const cfg={geminiTestMode:true,geminiKey:'test-only',geminiModel:'fixture',aiFetch:async(url,opts)=>{
  calls++;assert.match(url,/^https:\/\/generativelanguage\.googleapis\.com\//);
  const p=JSON.parse(opts.body).contents[0].parts[0].text,ctx=JSON.parse(p.slice(p.indexOf('\n')+1));
  const rice=ctx.catalog.find(x=>x.name==='Gạo trắng');assert.ok(rice);
  return json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({name:'Cơm demo QA',cook_minutes:12,ingredients:[{food_code:rice.code,unit_symbol:rice.unit_symbol,quantity_base:80,optional:false}],steps:['Nấu chín gạo.']})}]}}]});
 }};
 const server=createServer(createApp({db:sql,config:cfg,localUsers:[user]}));await listen(server);
 t.after(async()=>{await new Promise(r=>server.close(r));await sql.close()});
 const base='http://127.0.0.1:'+server.address().port;
 const api=async(path,body)=>{const r=await fetch(base+'/api/v1'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+user.token,'Content-Type':'application/json','Idempotency-Key':uuid()},...(body===undefined?{}:{body:JSON.stringify(body)})});const d=await r.json();assert.equal(r.status,200,JSON.stringify(d));return d;};
 await api('/me');const space=(await api('/spaces')).find(s=>s.kind==='personal').id,path='/spaces/'+space;
 const conv=await api(path+'/ai-conversations',{title:'Recipe test only'});
 const send=synthetic_data=>api(path+'/ai-conversations/'+conv.id+'/messages',{content:'Tạo công thức mới cho 2 phần',servings:2,goal:'taste',allow_provider:true,synthetic_data});
 const denied=await send(false);assert.equal(denied.structured_result.provider_status,'synthetic_required');assert(!denied.structured_result.recipe_draft);assert.equal(calls,0);
 const accepted=await send(true);assert.equal(accepted.structured_result.provider,'gemini');assert.equal(accepted.structured_result.recipe_draft.name,'Cơm demo QA');assert.equal(calls,1);
});
