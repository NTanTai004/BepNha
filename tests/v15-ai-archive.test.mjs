// Private AI archive acceptance. Synthetic identities and disposable SQL only.
import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID as uuid} from "node:crypto";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {localDb,one} from "../server/db.mjs";
import {createApp} from "../server/app.mjs";

const users=["owner","member","viewer"].map(name=>({id:uuid(),email:name+"@example.test",token:"fixture-ai-"+uuid(),email_confirmed_at:"2026-01-01T00:00:00Z",user_metadata:{display_name:name}}));
const listen=s=>new Promise((resolve,reject)=>{s.once("error",reject);s.listen(0,"127.0.0.1",resolve)});
const close=s=>new Promise(r=>s.close(r));
const model="qwen3:4b-instruct";
const tag={name:model,model,digest:"a".repeat(64),size:2500000000,details:{format:"gguf"}};
const json=x=>new Response(JSON.stringify(x),{headers:{"Content-Type":"application/json"}});

test("Private AI archive HTTP: explicit confirmation, owner only, scoped, idempotent, concurrent generation denied after archive",async t=>{
  const db=await localDb({authUsers:users});
  const auth=createServer((r,s)=>{
    const user=users.find(u=>r.headers.authorization==="Bearer "+u.token);
    s.writeHead(user?200:401,{"Content-Type":"application/json"});s.end(JSON.stringify(user??{}));
  });await listen(auth);
  let started,finish;
  const began=new Promise(r=>started=r),gate=new Promise(r=>finish=r);
  const cfg={development:true,
    supabaseUrl:"http://127.0.0.1:"+auth.address().port,anonKey:"sb_publishable_archive_fixture",
    ollamaLocalEnabled:true,ollamaNoCloud:true,ollamaModel:model,
    ollamaFetch:async url=>{
      if(url.endsWith("/api/tags"))return json({models:[tag]});
      started();await gate;
      return json({model,done:true,message:{role:"assistant",content:JSON.stringify({answer:"Synthetic reply only."})}});
    }};
  const server=createServer(createApp({db:{mode:"supabase",tx:db.tx.bind(db)},config:cfg}));
  await listen(server);
  t.after(async()=>{finish();await Promise.all([close(server),close(auth)]);await db.close()});
  const req=async(path,{method="GET",body,user=0,status=200,key}={})=>{
    const resp=await fetch("http://127.0.0.1:"+server.address().port+"/api/v1"+path,{
      method,headers:{Authorization:"Bearer "+users[user].token,...(body!==undefined?{"Content-Type":"application/json"}:{}),...(key?{"Idempotency-Key":key}:{})},
      ...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)
    });
    const data=await resp.json();
    assert.ok((Array.isArray(status)?status:[status]).includes(resp.status),method+" "+path+" HTTP "+resp.status+" "+JSON.stringify(data));
    return data;
  };
  const post=(p,body,user=0,key)=>req(p,{method:"POST",body,user,key});
  const del=(p,body,user=0,status=200)=>req(p,{method:"DELETE",body,user,status});
  const profiles=await Promise.all(users.map((_,user)=>req("/me",{user})));
  const space=(await req("/spaces"))[0].id, path="/spaces/"+space;
  const otherSpace=(await req("/spaces",{user:1}))[0].id;
  await post("/spaces",{kind:"household",name:"QA family",convert_space_id:space,confirm_share:true});
  for(const [user,role] of [[1,"member"],[2,"viewer"]]){
    const invite=await post(path+"/invitations",{email:users[user].email,role});
    await post("/invitations/accept",{token:invite.token},user);
  }
  const create=(title,user=0)=>post(path+"/ai-conversations",{title},user);
  const first=await create("Private one"), keep=await create("Private keep"), member=await create("Member private",1), viewer=await create("Viewer private",2);
  const target=path+"/ai-conversations/"+first.id;
  await post(target+"/messages",{content:"Synthetic first conversation",goal:"taste",servings:2,allow_provider:false},0,uuid());
  assert.equal((await req(target+"/messages")).length,2);
  const beforeStock=await req(path+"/inventory"),beforeRecipes=await req(path+"/recipes");
  await del(target,undefined,0,422);
  await del(target,{confirm_delete:false},0,422);
  await del(target,{confirm_delete:true},1,403);
  await del(path+"/ai-conversations/"+member.id,{confirm_delete:true},0,403);
  await del("/spaces/"+otherSpace+"/ai-conversations/"+member.id,{confirm_delete:true},1,403);
  assert.equal((await req(target+"/messages")).length,2);
  assert.deepEqual(await del(target,{confirm_delete:true}),{ok:true});
  assert.deepEqual((await req(path+"/ai-conversations")).map(c=>c.id),[keep.id]);
  assert.deepEqual((await req(path+"/ai-conversations",{user:1})).map(c=>c.id),[member.id]);
  const archived=await db.tx(c=>one(c,"SELECT archived_at FROM ai_conversations WHERE id=$1",[first.id]));
  assert.ok(archived.archived_at);
  await del(target,{confirm_delete:true});
  assert.deepEqual(await db.tx(c=>one(c,"SELECT archived_at FROM ai_conversations WHERE id=$1",[first.id])),archived);
  await req(target+"/messages",{status:404});
  await req(target+"/messages",{method:"POST",body:{content:"No append",servings:2,goal:"taste"},key:uuid(),status:404});
  await assert.rejects(db.tx(c=>c.query("SELECT * FROM read_ai_messages($1,$2,100)",[first.id,profiles[0].id])),e=>e.code==="42501");
  await assert.rejects(db.tx(c=>c.query("SELECT append_ai_message($1,$2,'user','blocked',$3,NULL)",[first.id,profiles[0].id,uuid()])),e=>e.code==="42501");
  await del(path+"/ai-conversations/"+viewer.id,{confirm_delete:true},2);
  assert.deepEqual(await req(path+"/ai-conversations",{user:2}),[]);
  // Begin a real HTTP route's provider call and archive via a separate request.
  // No private actor/account data leaves the fixture process.
  const running=path+"/ai-conversations/"+keep.id;
  const pending=req(running+"/messages",{method:"POST",body:{content:"Gợi ý món tối nay",servings:2,goal:"taste",allow_provider:true},key:uuid(),status:[403,404]});
  await Promise.race([began,pending.then(()=>assert.fail("Reply finished before archive"))]);
  try{
    assert.deepEqual(await del(running,{confirm_delete:true}),{ok:true});
  }finally{finish()}
  await pending;
  assert.deepEqual(await req(path+"/ai-conversations"),[]);
  await req(running+"/messages",{status:404});
  assert.deepEqual(await req(path+"/inventory"),beforeStock);
  assert.deepEqual(await req(path+"/recipes"),beforeRecipes);
});

test("Additive SQL re-run: legacy active rows retained; archive retains messages and backend-only function grants",async t=>{
  const db=new PGlite();t.after(()=>db.close());
  const migrate=async file=>db.exec(await readFile("database/"+file,"utf8"));
  await db.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY)");
  for(const file of ["01_schema.sql","02_functions.sql","03_supabase.sql","04_catalog_seed.sql","06_verified_storage_reference.sql","07_v11_recipes.sql","08_v11_food_images.sql","09_v11_household.sql","10_v11_schema_ready.sql","11_v12_dietary_groups.sql","12_v15_spaces.sql"])await migrate(file);
  await db.query("INSERT INTO auth.users VALUES ($1)",[users[0].id]);
  const actor=(await one(db,"SELECT bep_nha.ensure_profile($1,'Archive QA') id",[users[0].id])).id;
  const space=(await one(db,"SELECT id FROM bep_nha.spaces WHERE owner_id=$1",[actor])).id;
  const conv=(await one(db,"SELECT bep_nha.create_ai_conversation($1,$2,'Legacy') id",[space,actor])).id;
  const message=(await one(db,"SELECT bep_nha.append_ai_message($1,$2,'user','History stays',$3,NULL) id",[conv,actor,uuid()])).id;
  await migrate("13_v15_ai_archive.sql");
  assert.equal((await one(db,"SELECT content FROM bep_nha.read_ai_messages($1,$2,100)",[conv,actor])).content,"History stays");
  await db.query("SELECT bep_nha.archive_ai_conversation($1,$2,$3,true)",[space,actor,conv]);
  const before=await one(db,"SELECT archived_at FROM bep_nha.ai_conversations WHERE id=$1",[conv]);
  assert.ok(before.archived_at);
  await migrate("13_v15_ai_archive.sql");
  assert.deepEqual(await one(db,"SELECT archived_at FROM bep_nha.ai_conversations WHERE id=$1",[conv]),before);
  assert.equal((await one(db,"SELECT content FROM bep_nha.ai_messages WHERE id=$1",[message])).content,"History stays");
  const fn="bep_nha.archive_ai_conversation(uuid,uuid,uuid,boolean)";
  assert.equal((await one(db,"SELECT has_function_privilege('bep_nha_backend',$1,'EXECUTE') allowed",[fn])).allowed,true);
  for(const role of ["anon","authenticated","service_role","bep_nha_worker"]){
    assert.equal((await one(db,"SELECT has_function_privilege($1,$2,'EXECUTE') allowed",[role,fn])).allowed,false);
  }
  assert.equal((await one(db,"SELECT has_table_privilege('bep_nha_backend','bep_nha.ai_conversations','UPDATE') allowed")).allowed,false);
  assert.equal((await one(db,"SELECT has_table_privilege('bep_nha_backend','bep_nha.ai_messages','SELECT') allowed")).allowed,false);
});
