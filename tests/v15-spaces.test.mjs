// New v1.5 space rules; only synthetic identities and local disposable PGlite.
import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {localDb,one,all} from "../server/db.mjs";
import {createApp} from "../server/app.mjs";
import {generateReminders} from "../server/worker.mjs";

const migrationName="12_v15_spaces.sql";
const users=["owner","member","viewer"].map(name=>({id:randomUUID(),email:name+"@example.test",token:"fixture-"+name,email_confirmed_at:"2026-01-01T00:00:00Z",user_metadata:{display_name:name}}));

test("v1.5 space deletion HTTP acceptance: confirmation, access, retained data and new-empty-space flow",async t=>{
  const db=await localDb({authUsers:users});
  const refreshes=[];
  const server=createServer(createApp({db,config:{vapidPublicKey:"fixture-only-no-delivery"},localUsers:users,notify:id=>refreshes.push(id)}));
  await new Promise((ok,no)=>{server.once("error",no);server.listen(0,"127.0.0.1",ok)});
  t.after(async()=>{await new Promise(ok=>server.close(ok));await db.close()});
  const req=async(path,{user=0,method="GET",body,status=200,key}={})=>{
    const resp=await fetch("http://127.0.0.1:"+server.address().port+"/api/v1"+path,{
      method,headers:{Authorization:"Bearer "+users[user].token,...(body!==undefined?{"Content-Type":"application/json"}:{}),...(key?{"Idempotency-Key":key}:{})},
      ...(body!==undefined?{body:JSON.stringify(body)}:{})
    });
    const data=await resp.json();
    assert.equal(resp.status,status,method+" "+path+" "+JSON.stringify(data));
    return data;
  };
  const post=(path,body,user=0,status=200)=>req(path,{body,user,status,method:"POST"});
  const profiles=await Promise.all(users.map((_,user)=>req("/me",{user})));
  const initial=await Promise.all(users.map((_,user)=>req("/spaces",{user})));
  const space=initial[0][0].id,scope="/spaces/"+space, memberSpace=initial[1][0].id;
  await t.test("only one active owned space; conversion keeps ID and new creation rejected",async()=>{
    assert.equal(initial[0].length,1);
    assert.equal((await post("/spaces",{kind:"personal",name:"Second"},0,409)).error.code,"OWNED_SPACE_ALREADY_EXISTS");
    const converted=await post("/spaces",{kind:"household",name:"QA family",convert_space_id:space,confirm_share:true});
    assert.equal(converted.id,space);
    assert.equal((await post("/spaces",{kind:"personal",name:"Second"},0,409)).error.code,"OWNED_SPACE_ALREADY_EXISTS");
    assert.deepEqual((await req("/spaces")).map(s=>s.id),[space]);
  });
  let pendingInvite,chat,ownerAI,memberAI,custom,op,oldNotification,subscription;
  await t.test("members may join others and share stock, not AI history",async()=>{
    const invite=await post(scope+"/invitations",{email:users[1].email,role:"member"});
    await post("/invitations/accept",{token:invite.token},1);
    const memberSpaces=await req("/spaces",{user:1});
    assert.equal(memberSpaces.length,2);assert.ok(memberSpaces.some(s=>s.id===memberSpace&&s.role==="owner"));assert.ok(memberSpaces.some(s=>s.id===space&&s.role==="member"));
    pendingInvite=await post(scope+"/invitations",{email:users[2].email,role:"viewer"});
    const cat=await req(scope+"/catalog"),rice=cat.foods.find(f=>f.name==="Gạo trắng"),g=cat.units.find(u=>u.symbol==="g"),loc=cat.locations.find(l=>l.storage_type==="pantry");
    const day=await db.tx(c=>one(c,"SELECT to_char(local_day($1),'YYYY-MM-DD') AS d",[space]));
    const draft=await req(scope+"/intake-batches",{method:"POST",key:randomUUID(),body:{method:"manual",lines:[{food_id:rice.id,quantity_input:123,input_unit_id:g.id,location_id:loc.id,acquired_on:day.d,actual_expiry_on:day.d}]}});
    op=(await post(scope+"/intake-batches/"+draft.id+"/confirm",{revision:draft.revision})).operation_id;
    assert.equal(Number((await req(scope+"/inventory",{user:1})).summary.find(x=>x.food_id===rice.id).total_qty),123);
    chat=(await req(scope+"/chat/messages",{method:"POST",key:randomUUID(),body:{body:"Synthetic archived message"}})).id;
    ownerAI=(await post(scope+"/ai-conversations",{title:"Owner only"})).id;
    memberAI=(await post(scope+"/ai-conversations",{title:"Member only"},1)).id;
    assert.deepEqual((await req(scope+"/ai-conversations")).map(x=>x.id),[ownerAI]);
    assert.deepEqual((await req(scope+"/ai-conversations",{user:1})).map(x=>x.id),[memberAI]);
    custom=(await post(scope+"/foods",{name:"Synthetic private food",category_id:cat.categories[0].id,base_unit_id:g.id})).id;
    for(const user of [0,1])await req(scope+"/preferences/foods",{method:"PUT",user,body:{food_id:custom,preference:"like"}});
    await req("/me/notification-preferences",{method:"PUT",body:{kind:"expiry",in_app_enabled:true,push_enabled:true}});
    subscription=(await post("/push-subscriptions",{endpoint:"https://fcm.googleapis.com/fcm/send/v15-fixture",keys:{p256dh:"A".repeat(87),auth:"B".repeat(22)}})).id;
    await generateReminders({tx:fn=>db.tx(fn,"bep_nha_worker")});
    oldNotification=(await req("/notifications")).find(x=>x.space_id===space)?.id;assert.ok(oldNotification);
    assert.equal((await db.tx(c=>one(c,"SELECT may_deliver_notification($1,$2) AS eligible",[oldNotification,subscription]),"bep_nha_worker")).eligible,true);
  });
  await t.test("reject missing/false confirmation and non-owner delete",async()=>{
    await req(scope,{method:"DELETE",body:{confirm_delete:false},status:422});
    await req(scope,{method:"DELETE",body:{confirm_delete:true},user:1,status:403});
    await req(scope,{method:"DELETE",body:{confirm_delete:true},user:2,status:403});
    assert.equal((await req("/spaces")).length,1);
    assert.equal((await req(scope+"/chat/messages")).messages[0].id,chat);
  });
  await t.test("confirmed delete hides scope, revokes members/codes, blocks pending push and preserves stock ledger",async()=>{
    assert.deepEqual(await req(scope,{method:"DELETE",body:{confirm_delete:true}}),{ok:true,id:space});
    assert.ok(refreshes.includes(space));
    assert.deepEqual(await req("/spaces"),[]);
    assert.deepEqual((await req("/spaces",{user:1})).map(x=>x.id),[memberSpace]);
    for(const user of [0,1]){
      for(const suffix of ["/inventory","/catalog","/chat/messages","/ai-conversations"])await req(scope+suffix,{user,status:403});
      await req(scope+"/ai-conversations/"+(user?memberAI:ownerAI)+"/messages",{user,status:403});
      assert.ok(!(await req("/me/food-preferences",{user})).some(p=>p.food_id===custom));
      assert.ok(!(await req("/notifications",{user})).some(n=>n.space_id===space));
    }
    await req("/notifications/"+oldNotification,{method:"PATCH",status:403});
    await post("/invitations/accept",{token:pendingInvite.token},2,403);
    const rows=await db.tx(async c=>({
      space:await one(c,"SELECT archived_at FROM spaces WHERE id=$1",[space]),
      lot:await one(c,"SELECT sum(remaining_qty) qty FROM inventory_lots WHERE space_id=$1",[space]),
      operation:await one(c,"SELECT id FROM stock_operations WHERE id=$1",[op]),
      members:await all(c,"SELECT role,status FROM space_members WHERE space_id=$1 ORDER BY role",[space]),
      inv:await one(c,"SELECT status FROM space_invitations WHERE id=$1",[pendingInvite.id]),
      audits:await all(c,"SELECT event_type FROM audit_logs WHERE space_id=$1 AND event_type='space_archived'",[space]),
    }));
    assert.ok(rows.space.archived_at);assert.equal(Number(rows.lot.qty),123);assert.equal(rows.operation.id,op);
    assert.deepEqual(rows.members,[{role:"member",status:"revoked"},{role:"owner",status:"active"}]);
    assert.equal(rows.inv.status,"revoked");assert.equal(rows.audits.length,1);
    // Archived spaces generate no new reminders and no queued push is eligible.
    assert.equal((await db.tx(c=>one(c,"SELECT may_deliver_notification($1,$2) AS eligible",[oldNotification,subscription]),"bep_nha_worker")).eligible,false);
    const countReminders=()=>db.tx(c=>one(c,"SELECT count(*)::int n FROM notifications WHERE space_id=$1",[space]),"bep_nha_worker");
    const before=await countReminders();
    await generateReminders({tx:fn=>db.tx(fn,"bep_nha_worker")});
    assert.deepEqual(await countReminders(),before);
    assert.ok(!(await req("/notifications")).some(n=>n.space_id===space));
  });
  await t.test("retry deletion is idempotent; fresh personal pantry has no previous stock; no auto recreation",async()=>{
    await req("/me");
    await db.tx(c=>c.query("SELECT ensure_profile($1,'Retry profile')",[users[0].id]));
    assert.deepEqual(await req("/spaces"),[]);
    const fresh=await post("/spaces",{kind:"personal",name:"QA replacement"});
    assert.notEqual(fresh.id,space);assert.equal((await req("/spaces")).length,1);
    assert.equal((await req("/spaces/"+fresh.id+"/inventory")).lots.length,0);
    assert.equal((await req("/spaces/"+fresh.id+"/ai-conversations")).length,0);
    await req(scope,{method:"DELETE",body:{confirm_delete:true}});
    assert.deepEqual((await req("/spaces")).map(x=>x.id),[fresh.id]);
    assert.equal((await db.tx(c=>one(c,"SELECT count(*)::int n FROM audit_logs WHERE space_id=$1 AND event_type='space_archived'",[space]))).n,1);
  });
});

test("migration preserves legacy duplicate spaces, blocks new owner-created spaces, and is repeatable",async t=>{
  const db=new PGlite();t.after(()=>db.close());
  const migrate=async f=>db.exec(await readFile("database/"+f,"utf8"));
  const q=(sql,args=[])=>one(db,sql,args);
  await db.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY)");
  for(const f of ["01_schema.sql","02_functions.sql","03_supabase.sql","04_catalog_seed.sql","06_verified_storage_reference.sql","07_v11_recipes.sql","08_v11_food_images.sql","09_v11_household.sql","10_v11_schema_ready.sql","11_v12_dietary_groups.sql"])await migrate(f);
  const auth=randomUUID();await db.query("INSERT INTO auth.users VALUES($1)",[auth]);
  const owner=(await q("SELECT bep_nha.ensure_profile($1,'Legacy owner') id",[auth])).id;
  const old1=(await q("SELECT id FROM bep_nha.spaces WHERE owner_id=$1 AND kind='personal'",[owner])).id;
  const old2=(await q("SELECT bep_nha.create_space($1,'household','Legacy duplicate') id",[owner])).id;
  const readOwned=()=>all(db,"SELECT id,name,archived_at FROM bep_nha.spaces WHERE owner_id=$1 ORDER BY id",[owner]);
  const original=await readOwned();assert.equal(original.length,2);
  await migrate(migrationName);
  await migrate(migrationName);
  assert.deepEqual(await readOwned(),original);
  assert.equal((await q("SELECT bep_nha.schema_version_v15() v")).v,15);
  const privileges=await q("SELECT has_function_privilege('bep_nha_backend','bep_nha.archive_space(uuid,uuid,boolean)','EXECUTE') backend,has_function_privilege('anon','bep_nha.archive_space(uuid,uuid,boolean)','EXECUTE') anon,has_function_privilege('authenticated','bep_nha.archive_space(uuid,uuid,boolean)','EXECUTE') authenticated,has_column_privilege('bep_nha_backend','bep_nha.spaces','archived_at','UPDATE') direct");
  assert.deepEqual(privileges,{backend:true,anon:false,authenticated:false,direct:false});
  // Trigger covers trusted direct inserts even before the conditional hard unique index can exist.
  assert.equal((await q("SELECT to_regclass('bep_nha.uq_active_space_owner_v15') x")).x,null);
  await assert.rejects(q("SELECT bep_nha.create_space($1,'household','Forbidden third') id",[owner]),{code:"23505"});
  await assert.rejects(q("INSERT INTO bep_nha.spaces(owner_id,kind,name) VALUES($1,'household','Forbidden raw') RETURNING id",[owner]),{code:"23505"});
  await assert.rejects(q("SELECT bep_nha.archive_space($1,$2,false)",[owner,old1]),{code:"22023"});
  await q("SELECT bep_nha.archive_space($1,$2,true)",[owner,old1]);
  assert.equal((await readOwned()).filter(s=>s.archived_at===null).length,1);
  // Former legacy household still counts; archiving a personal row can't bypass the one-owner rule.
  await assert.rejects(q("SELECT bep_nha.create_space($1,'personal','Not yet') id",[owner]),{code:"23505"});
  await migrate(migrationName);
  assert.ok((await q("SELECT to_regclass('bep_nha.uq_active_space_owner_v15') x")).x);
  await q("SELECT bep_nha.archive_space($1,$2,true)",[owner,old2]);
  await q("SELECT bep_nha.ensure_profile($1,'Retry')",[auth]);
  assert.equal((await readOwned()).filter(s=>!s.archived_at).length,0);
  assert.notEqual((await q("SELECT bep_nha.create_space($1,'personal','Fresh') id",[owner])).id,old1);
  assert.equal((await readOwned()).length,3);
  assert.equal((await readOwned()).filter(s=>!s.archived_at).length,1);
  await assert.rejects(q("UPDATE bep_nha.spaces SET archived_at=NULL WHERE id=$1 RETURNING id",[old1]),{code:"23514"});
});
