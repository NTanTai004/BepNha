// No production credentials or real household data. The local HTTP model is simulated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID as uuid } from 'node:crypto';
import { createServer } from 'node:http';
import { localDb } from '../server/db.mjs';
import { createApp } from '../server/app.mjs';
import { generateOllamaAnswer, chatProvider, ollamaRuntimeStatus } from '../server/ai-chat.mjs';

const model='qwen3:4b-instruct', config={ollamaLocalEnabled:true,ollamaNoCloud:true,ollamaModel:model};
const tag={name:model,model,digest:'a'.repeat(64),size:2500000000,details:{format:'gguf'}};
const json=x=>new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}});
const result=text=>json({model,done:true,message:{role:'assistant',content:JSON.stringify({answer:text})}});
const input={question:'Có thể nấu món gì?',context:{inventory:[]},history:[],sensitiveValues:[]};

test('Local provider config requires offline acknowledgment and allowlisted local model',()=>{
  assert.equal(ollamaRuntimeStatus(config),'ready');
  assert.equal(chatProvider(config),'ollama');
  assert.equal(ollamaRuntimeStatus({...config,ollamaNoCloud:false}),'ollama_cloud_guard');
  for(const name of ['qwen3:4b-cloud','https://evil.test','qwen3:latest','qwen3:4b:cloud'])
    assert.equal(ollamaRuntimeStatus({...config,ollamaModel:name}),'ollama_invalid_model');
  assert.equal(chatProvider({...config,geminiTestMode:true,geminiKey:'fixture'}),'gemini');
  assert.equal(chatProvider({...config,geminiLiveDataDisabled:true,geminiTestMode:true,geminiKey:'fixture'}),'ollama');
});
test('Ollama sends only to loopback, no tools or credentials; model must be installed locally',async()=>{
  const calls=[];
  const answer=await generateOllamaAnswer({...config,databaseUrl:'private-db-fixture'},{
    ...input,question:'Test private-db-fixture user@example.test',context:{inventory:[{food_name:'Gạo'}]},sensitiveValues:['user@example.test']
  },async(url,o)=>{
    calls.push([url,o]);
    if(url.endsWith('/api/tags'))return json({models:[tag]});
    return result('Nấu cơm thử.');
  });
  assert.equal(answer,'Nấu cơm thử.');
  assert.deepEqual(calls.map(x=>x[0]),['http://127.0.0.1:11434/api/tags','http://127.0.0.1:11434/api/chat']);
  assert(calls.every(x=>x[1].redirect==='error'));
  const payload=JSON.parse(calls[1][1].body);
  assert.equal(payload.model,model);assert.equal(payload.stream,false);
  assert.equal(payload.format.type,'object');assert.equal(payload.tools,undefined);
  assert(!calls[1][1].body.includes('private-db-fixture'));assert(!calls[1][1].body.includes('user@example.test'));
  assert.equal(payload.messages[0].role,'system');
  for(const bad of [[],[{...tag,remote_host:'https://remote.test'}],[{...tag,size:100}],[{...tag,details:{format:'cloud'}}]]){
    let count=0;
    await assert.rejects(generateOllamaAnswer(config,input,async()=>{count++;return json({models:bad})}),e=>e.providerStatus==='ollama_missing_model');
    assert.equal(count,1,'must not send prompt when model is nonlocal/missing');
  }
});
test('Ollama errors and malformed outputs are not passed off as model text',async()=>{
  await assert.rejects(generateOllamaAnswer(config,input,async()=>{throw Error('service off')}),e=>e.providerStatus==='ollama_unavailable');
  for(const [out,status] of [
    [()=>new Response('',{status:404}),'ollama_missing_model'],
    [()=>new Response('',{status:500}),'ollama_unavailable'],
    [()=>json({model,done:true,message:{role:'assistant',content:''}}),'ollama_no_answer'],
    [()=>json({model,done:true,done_reason:'length',message:{role:'assistant',content:'{"answer":"incomplete"}'}}),'ollama_no_answer'],
    [()=>result('<think>internal</think> final'),'ollama_no_answer'],
    [()=>json({model,done:true,message:{role:'assistant',content:'Okay, let me think...'}}),'ollama_no_answer'],
    [()=>json({model:'remote:cloud',done:true,message:{role:'assistant',content:'hello'}}),'ollama_no_answer'],
    [()=>json({model,done:true,message:{role:'assistant',content:'hello',tool_calls:[{}]}}),'ollama_no_answer'],
    [()=>{throw new DOMException('test','TimeoutError')},'ollama_timeout'],
  ]){
    await assert.rejects(generateOllamaAnswer(config,input,async(url)=>url.endsWith('/api/tags')?json({models:[tag]}):out()),e=>e.providerStatus===status);
  }
});

test('Live-mode authenticated HTTP + isolated SQL + simulated local model: auto text, privacy, dietary fallback, no inventory writes',async t=>{
  const users=['own','mem','outsider'].map(name=>({id:uuid(),email:name+'@example.test',token:'local-ai-'+name+'-'+uuid(),email_confirmed_at:new Date().toISOString(),user_metadata:{display_name:'QA-'+name}}));
  const sql=await localDb({authUsers:users});
  // Auth fixture is loopback HTTP and live-db interface uses only disposable PGlite.
  const auth=createServer((r,s)=>{
    const user=users.find(u=>r.headers.authorization==='Bearer '+u.token);
    s.writeHead(user?200:401,{'Content-Type':'application/json'});s.end(JSON.stringify(user??{}));
  });
  const listen=server=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  await listen(auth);
  const calls=[];let mode='ok', slowResolve, slowStarted;
  const c={...config,development:true,supabaseUrl:'http://127.0.0.1:'+auth.address().port,anonKey:'sb_publishable_fixture_local_auth',
    geminiTestMode:true,geminiKey:'fixture-not-a-real-gemini-key',geminiModel:'fixture',
    aiFetch:async()=>{assert.fail('Live-mode must never call Gemini')},
    ollamaFetch:async(url,o)=>{
      assert.match(url,/^http:\/\/127\.0\.0\.1:11434\/api\/(tags|chat)$/);
      if(mode==='offline')throw Error('fixture unavailable');
      if(url.endsWith('/tags'))return json({models:[tag]});
      calls.push(JSON.parse(o.body));
      if(mode==='busy'){slowStarted();await new Promise(r=>slowResolve=r);}
      return result(mode==='bad-diet'?'Cá kho ớt':'Có thể thử cơm với rau củ, kiểm tra lượng thực tế.');
    }
  };
  const app=createServer(createApp({db:{mode:'supabase',tx:sql.tx.bind(sql)},config:c}));
  await listen(app);
  t.after(async()=>{await Promise.all([app,auth].map(s=>new Promise(r=>s.close(r))));await sql.close()});
  const base='http://127.0.0.1:'+app.address().port;
  const api=async(path,body,user=0,status=200,key=uuid())=>{
    const r=await fetch(base+'/api/v1'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+users[user].token,'Content-Type':'application/json','Idempotency-Key':key},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(30000)});
    const data=await r.json();assert((Array.isArray(status)?status:[status]).includes(r.status),path+' '+r.status+' '+JSON.stringify(data));return data;
  };
  const pub=await (await fetch(base+'/api/config')).json();
  assert.equal(pub.demo,false);assert.equal(pub.geminiEnabled,false);assert.equal(pub.chatProvider,'ollama');assert.equal(pub.ollamaStatus,'ready');
  assert(!JSON.stringify(pub).includes('fixture-not-a-real-gemini-key'));
  const owner=await api('/me'),member=await api('/me',undefined,1);await api('/me',undefined,2);
  const space=(await api('/spaces')).find(s=>s.kind==='personal').id;
  const path='/spaces/'+space;
  await api('/spaces',{kind:'household',name:'QA local shared',convert_space_id:space,confirm_share:true});
  const invitation=await api(path+'/invitations',{email:users[1].email,role:'member'});
  await api('/invitations/accept',{token:invitation.token},1);
  const cat=await api(path+'/catalog');
  const food=cat.foods.find(f=>f.name==='Gạo trắng'),unit=cat.units.find(u=>u.symbol==='g'),loc=cat.locations[0];
  const acquired_on=new Date().toISOString().slice(0,10);
  const draft=await api(path+'/intake-batches',{method:'manual',lines:[{food_id:food.id,quantity_input:430,input_unit_id:unit.id,location_id:loc.id,acquired_on}]});
  await api(path+'/intake-batches/'+draft.id+'/confirm',{revision:draft.revision,acknowledge_duplicate_source:false});
  const before=await api(path+'/inventory');
  const newConv=user=>api(path+'/ai-conversations',{title:'Private '+user},user);
  const a=await newConv(0),b=await newConv(1);
  const send=(id,content,user=0,extras={},key=uuid())=>api(path+'/ai-conversations/'+id+'/messages',{content,goal:'taste',servings:2,recipe_source:'pantry',allow_provider:true,synthetic_data:false,...extras},user,200,key);
  const ownQ='OWN-HISTORY-LOCAL-ALFA trong kho',memberQ='MEM-HISTORY-LOCAL-BETA trong kho';
  const key=uuid(), first=await send(a.id,ownQ,0,{},key);
  assert.equal(first.structured_result.provider,'ollama');assert.equal(first.structured_result.provider_status,'success');
  assert.match(first.content,/cơm với rau/);
  assert.equal((await send(a.id,ownQ,0,{},key)).id,first.id);assert.equal(calls.length,1);
  await send(b.id,memberQ,1);
  assert(!JSON.stringify(calls[1]).includes(ownQ));assert(JSON.stringify(calls[1]).includes('430'));
  await send(a.id,'Hỏi tiếp về cách nấu từ kho',0);
  assert(JSON.stringify(calls[2]).includes(ownQ));assert(!JSON.stringify(calls[2]).includes(memberQ));
  for(const [i,p] of calls.entries()){
    const raw=JSON.stringify(p);for(const x of [owner.id,member.id,space,a.id,b.id,...users.flatMap(x=>[x.email,x.token]),'fixture-not-a-real-gemini-key'])assert(!raw.includes(x),'private identifier in request '+i);
  }
  await api(path+'/ai-conversations/'+a.id+'/messages',undefined,1,[403,404]);
  await api(path+'/ai-conversations/'+a.id+'/messages',{content:'guessed ID',allow_provider:true},1,[403,404]);
  const optOut=await send(a.id,'Tắt AI',0,{allow_provider:false});
  assert.equal(optOut.structured_result.provider_status,'not_consented');assert.equal(calls.length,3);
  mode='bad-diet';
  const guarded=await send(b.id,'Nấu món không cá và không cay',1,{dietaryGroups:['fish','spicy']});
  assert.equal(guarded.structured_result.provider_status,'dietary_guard');assert.equal(guarded.structured_result.provider,'algorithm');assert(!guarded.content.includes('Cá kho ớt'));
  mode='offline';
  const fallback=await send(b.id,'Hỏi món khác',1);
  assert.equal(fallback.structured_result.provider_status,'ollama_unavailable');assert.equal(fallback.structured_result.provider,'algorithm');
  mode='busy';
  const began=new Promise(r=>slowStarted=r);
  const pending=send(a.id,'Chờ local model',0);await began;
  try{
    const busy=await send(b.id,'Trong lúc đang bận',1);
    assert.equal(busy.structured_result.provider_status,'ollama_busy');
  }finally{slowResolve();}
  assert.equal((await pending).structured_result.provider,'ollama');
  assert.deepEqual(await api(path+'/inventory'),before);
});
