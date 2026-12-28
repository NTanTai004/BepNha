// Isolated SQL and HTTP only; no real credentials or push send.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { localDb } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { claimPushDelivery } from "../server/worker.mjs";
const users=["owner","other","unverified"].map((name,i)=>({id:"81100000-0000-4000-8000-00000000000"+(i+1),token:name+"-fixture",email:name+"@example.test",email_confirmed_at:name==="unverified"?null:new Date().toISOString(),user_metadata:{display_name:name}}));
const config={development:true,vapidPublicKey:"fixture-not-used-for-delivery"};
let db,server,base,subscription,owner,space,notification;
let pass=0,fail=0;
const group=async(name,fn)=>{try{await fn();pass++;console.log("PASS",name)}catch(e){fail++;console.error("FAIL",name,String(e.message).slice(0,300));}};
const call=async(path,{user="owner",method="GET",body,raw,status=200,code}={})=>{
 const h={Authorization:"Bearer "+user+"-fixture"}; if(body!==undefined||raw!==undefined)h["Content-Type"]="application/json";
 const res=await fetch(base+"/api/v1"+path,{method,headers:h,...(body!==undefined||raw!==undefined?{body:raw??JSON.stringify(body)}:{})});const j=await res.json();assert.equal(res.status,status,JSON.stringify(j).slice(0,200));if(code)assert.equal(j.error?.code,code);return j;
};
const fixture={endpoint:"https://fcm.googleapis.com/fcm/send/regression-fixture",keys:{p256dh:"A".repeat(87),auth:"B".repeat(22)}};
try {
 db=await localDb({authUsers:users});
 server=createServer(createApp({db,config,localUsers:users}));await new Promise((r,j)=>{server.once("error",j);server.listen(0,"127.0.0.1",r)});base="http://127.0.0.1:"+server.address().port;
 await group("REG-05 live createApp rejects privileged key before /api/config",async()=>{
  assert.throws(()=>createApp({db:{mode:"supabase"},config:{supabaseUrl:"https://example.test",anonKey:"sb_secret_fixture"}}),/public/);
  const d=await(await fetch(base+"/api/config")).json();assert.equal(d.anonKey,null);assert.equal(d.supabaseUrl,null);assert.equal(d.vapidPublicKey,null);assert.equal(d.pushEnabled,false);
 });
 await group("REG-06 malformed JSON and oversized body are 400/413, no raw body echo",async()=>{
  const bad=await call("/spaces",{method:"POST",raw:'{"name":"private-fixture",',status:400,code:"INVALID_JSON"});assert.ok(!JSON.stringify(bad).includes("private-fixture"));
  await call("/spaces",{method:"POST",raw:JSON.stringify({name:"x".repeat(6*1024*1024+100)}),status:413,code:"PAYLOAD_TOO_LARGE"});
 });
 await group("REG-07 invalid token vs genuinely unverified email have correct codes",async()=>{
  await call("/me",{user:"unknown",status:401,code:"AUTH_REQUIRED"});
  await call("/me",{user:"unverified",status:401,code:"EMAIL_NOT_VERIFIED"});owner=await call("/me");space=(await call("/spaces")).find(x=>x.kind==="personal");await call("/me",{user:"other"});
 });
 await group("REG-08 same push registration without ID is idempotent",async()=>{
  const a=await call("/push-subscriptions",{method:"POST",body:fixture});
  const b=await call("/push-subscriptions",{method:"POST",body:fixture});
  assert.equal(a.id,b.id);subscription=a.id;
  await call("/push-subscriptions/"+subscription,{method:"DELETE"});
  assert.equal((await call("/push-subscriptions",{method:"POST",body:fixture})).id,subscription);
  const row=await db.tx(async c=>(await c.query("SELECT enabled FROM push_subscriptions WHERE id=$1",[subscription])).rows[0]);assert.equal(row.enabled,true);
 });
 await group("REG-09 different account cannot hijack or transfer a push endpoint",async()=>{
  await call("/push-subscriptions",{user:"other",method:"POST",body:{...fixture,id:subscription},status:404});
  await call("/push-subscriptions",{user:"other",method:"POST",body:fixture,status:409});
  await call("/push-subscriptions",{method:"POST",body:{...fixture,endpoint:"https://fcm.googleapis.com:444/fixture"},status:422});
  await call("/push-subscriptions",{method:"POST",body:{...fixture,endpoint:"https://bad:name@fcm.googleapis.com/fixture"},status:422});
 });
 await group("REG-10 simultaneous worker claims return only one attempt; opt-out blocks",async()=>{
  await call("/me/notification-preferences",{method:"PUT",body:{kind:"low_stock",in_app_enabled:true,push_enabled:true}});
  const worker={tx:fn=>db.tx(fn,"bep_nha_worker")};
  notification=await worker.tx(async c=>(await c.query("INSERT INTO notifications(user_id,space_id,kind,dedupe_key,title,body,push_state) VALUES($1,$2,'low_stock','reg-claim-fixture','Test','Test','pending') RETURNING id",[owner.id,space.id])).rows[0].id);
  await worker.tx(c=>c.query("INSERT INTO push_deliveries(notification_id,subscription_id,user_id) VALUES($1,$2,$3)",[notification,subscription,owner.id]));
  const claims=await Promise.all([claimPushDelivery(worker,notification,subscription),claimPushDelivery(worker,notification,subscription)]);
  assert.equal(claims.filter(Boolean).length,1);const r=claims.find(Boolean);assert.equal(r.attempt_count,1);assert.equal(r.endpoint,fixture.endpoint);
  await call("/push-subscriptions/"+subscription,{method:"DELETE"});
  await worker.tx(c=>c.query("UPDATE push_deliveries SET last_attempt_at=now()-interval '6 minutes' WHERE notification_id=$1 AND subscription_id=$2",[notification,subscription]));
  assert.equal(await claimPushDelivery(worker,notification,subscription),null);
 });
} catch(e){fail++;console.error("FAIL REG-INIT",String(e.message).slice(0,300));}
finally {if(server)await new Promise(r=>server.close(r));if(db)await db.close();}
console.log("REGRESSION HTTP SUMMARY",JSON.stringify({PASS:pass,FAIL:fail}));if(fail)process.exitCode=1;
