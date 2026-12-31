// HTTP/SQL acceptance on a disposable PGlite database, synthetic users only.
import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createServer} from "node:http";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {localDb,one,all} from "../server/db.mjs";
import {createApp} from "../server/app.mjs";
import {enqueueChatNotification} from "../server/worker.mjs";

const qaUsers=["sender","member","viewer","outsider"].map(name=>({
  id:randomUUID(),email:name+"@example.test",token:"chat-recall-"+randomUUID(),
  email_confirmed_at:"2026-01-01T00:00:00Z",user_metadata:{display_name:name}
}));
const image={mime_type:"image/png",data:"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=="};

test("v1.5 sender-only recall, tombstones, joined-at privacy, share/image and notifications",async t=>{
  const db=await localDb({authUsers:qaUsers});
  const storageDir=await mkdtemp(join(tmpdir(),"bep-chat-recall-"));
  const notified=[];
  const server=createServer(createApp({db,localUsers:qaUsers,config:{storageDir},notify:(...args)=>notified.push(args)}));
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  t.after(async()=>{await new Promise(r=>server.close(r));await db.close();await rm(storageDir,{recursive:true,force:true})});
  const api=async(path,{user=0,method="GET",body,status=200,key}={})=>{
    const res=await fetch("http://127.0.0.1:"+server.address().port+"/api/v1"+path,{
      method,headers:{Authorization:"Bearer "+qaUsers[user].token,...(body!==undefined?{"Content-Type":"application/json"}:{}),...(key?{"Idempotency-Key":key}:{})},
      ...(body!==undefined?{body:JSON.stringify(body)}:{})
    });
    const data=res.headers.get("content-type")?.startsWith("image/")?Buffer.from(await res.arrayBuffer()):await res.json();
    assert.equal(res.status,status,method+" "+path+" "+JSON.stringify(data));return data;
  };
  const post=(p,body,user=0,status=200)=>api(p,{user,status,method:"POST",body,key:randomUUID()});
  const profiles=await Promise.all(qaUsers.map((_,user)=>api("/me",{user})));
  const space=(await api("/spaces"))[0].id,p="/spaces/"+space,chat=p+"/chat/messages";
  await post("/spaces",{kind:"household",name:"Recall QA household",convert_space_id:space,confirm_share:true});
  // This pre-join message, including its later recall metadata, is invisible to guests.
  const old=await post(chat,{body:"Hidden earlier message"});const room=old.room_id;
  for(const [user,role] of [[1,"member"],[2,"viewer"]]){
    const invite=await post(p+"/invitations",{email:qaUsers[user].email,role});
    await post("/invitations/accept",{token:invite.token},user);
  }
  const recipe=(await api(p+"/recipes")).find(r=>r.visibility==="public");
  assert.ok(recipe);
  const payload={body:"Sensitive recall fixture",image,share:{recipe_id:recipe.id}};
  const target=await post(chat,payload),reply=await post(chat,{body:"Reply still visible",reply_to_id:target.id},1);
  const targetPath=chat+"/"+target.id;
  await api(targetPath+"/reactions",{method:"PUT",body:{reaction:"❤️",enabled:true},user:1});
  await api(targetPath+"/pin",{method:"PUT",body:{pinned:true}});
  let history=await api(chat,{user:1});
  const before=history.messages.find(m=>m.id===target.id);
  const attachment=before.attachments[0].id;
  assert.equal(before.body,payload.body);assert.equal(before.recalled_at,null);assert.equal(before.reactions.length,1);assert.equal(before.shares[0].recipe_id,recipe.id);
  assert.equal(history.pins[0].message_id,target.id);
  assert.ok(Buffer.isBuffer(await api(targetPath+"/attachments/"+attachment,{user:1})));
  assert.equal((await api(targetPath+"/share",{user:1})).recipe_id,recipe.id);
  assert.equal(Number(history.unread),1);
  assert.ok(!history.messages.some(m=>m.id===old.id));
  await enqueueChatNotification({tx:fn=>db.tx(fn,"bep_nha_worker")},space,room,target.id);
  const n=(await api("/notifications",{user:1})).find(n=>n.chat_message_id===target.id);
  assert.ok(n);
  const recall=(path,user=0,status=200,body={confirm_recall:true})=>api(path,{method:"DELETE",body,user,status});
  await t.test("explicit confirmation and sender scope: owner, member, viewer, outsider",async()=>{
    await recall(targetPath,0,422,{confirm_recall:false});
    await recall(targetPath,1,403);
    await recall(targetPath,2,403);
    await recall(targetPath,3,403);
    // Even the room owner cannot recall the member's message.
    await recall(chat+"/"+reply.id,0,403);
    assert.equal((await api(chat,{user:1})).messages.find(m=>m.id===target.id).body,payload.body);
  });
  await t.test("confirmed recall, idempotent retry and refresh without a new-message notification",async()=>{
    const count=notified.length;
    const receipt=await recall(targetPath);
    assert.ok(receipt.recalled_at);
    assert.deepEqual(notified.slice(count),[[space]]);
    assert.equal((await recall(targetPath)).recalled_at,receipt.recalled_at);
    for(const user of [0,1,2]){
      history=await api(chat,{user});
      const row=history.messages.find(m=>m.id===target.id);
      assert.equal(row.body,null);assert.equal(row.recalled_at,receipt.recalled_at);
      assert.deepEqual([row.attachments,row.reactions,row.shares],[[],[],[]]);
      assert.equal(row.reply_to_id,null);assert.ok(!history.pins.some(p=>p.message_id===target.id));
      assert.equal(history.messages.find(m=>m.id===reply.id).reply_to_recalled,true);
    }
    assert.equal(Number((await api(chat,{user:1})).unread),0);
    // Preserve the read cursor even if a visible message was recalled.
    await api(p+"/chat/read-state",{method:"PATCH",body:{message_id:target.id},user:1});
  });
  await t.test("recalled content, reply, new reactions and pins are no longer accessible",async()=>{
    for(const user of [0,1,2]){
      await api(targetPath+"/attachments/"+attachment,{user,status:403});
      await api(targetPath+"/share",{user,status:403});
    }
    await api(targetPath+"/reactions",{method:"PUT",body:{reaction:"❤️",enabled:true},user:1,status:403});
    await api(targetPath+"/pin",{method:"PUT",body:{pinned:true},status:403});
    await post(chat,{body:"No reply to recalled content",reply_to_id:target.id},1,403);
    assert.equal((await db.tx(c=>one(c,"SELECT can_read_chat_message($1,$2,$3) ok",[room,profiles[1].id,target.id]))).ok,false);
    assert.ok(!(await db.tx(c=>all(c,"SELECT * FROM read_chat_messages($1,$2)",[room,profiles[1].id]))).some(m=>m.id===target.id));
    // Shared recipe itself is unchanged; only the chat reference is gone.
    assert.ok((await api(p+"/recipes",{user:1})).some(r=>r.id===recipe.id));
  });
  await t.test("old page recall refresh and pending/no new chat notifications",async()=>{
    await recall(chat+"/"+old.id);
    // Request even earlier than guest join: server must not disclose pre-join message IDs.
    const updates=await api(chat+"?limit=1&recalled_since="+encodeURIComponent("2000-01-01T00:00:00Z"),{user:1});
    assert.equal(updates.messages.length,1);assert.equal(updates.messages[0].id,reply.id);
    assert.deepEqual(updates.recalled.map(r=>r.message_id),[target.id]);
    assert.ok(!(await api("/notifications",{user:1})).some(x=>x.id===n.id));
    await api("/notifications/"+n.id,{method:"PATCH",user:1,status:403});
    assert.deepEqual(await db.tx(c=>all(c,"SELECT * FROM eligible_chat_recipients($1,$2)",[room,target.id]),"bep_nha_worker"),[]);
    await enqueueChatNotification({tx:fn=>db.tx(fn,"bep_nha_worker")},space,room,target.id);
    assert.equal((await db.tx(c=>one(c,"SELECT count(*)::int AS n FROM notifications WHERE chat_message_id=$1",[target.id]),"bep_nha_worker")).n,2);
  });
  await t.test("restricted function grants; no raw chat table access",async()=>{
    const grants=await db.tx(c=>one(c,`SELECT
      has_function_privilege('bep_nha_backend','bep_nha.recall_chat_message(uuid,uuid,uuid,boolean)','EXECUTE') AS backend,
      has_function_privilege('bep_nha_worker','bep_nha.recall_chat_message(uuid,uuid,uuid,boolean)','EXECUTE') AS worker,
      has_function_privilege('authenticated','bep_nha.recall_chat_message(uuid,uuid,uuid,boolean)','EXECUTE') AS auth,
      has_function_privilege('anon','bep_nha.read_chat_messages_v15(uuid,uuid,timestamptz,uuid,integer)','EXECUTE') AS anon_read,
      has_table_privilege('bep_nha_backend','bep_nha.chat_messages','SELECT') AS raw_read`));
    assert.deepEqual(grants,{backend:true,worker:false,auth:false,anon_read:false,raw_read:false});
  });
});
