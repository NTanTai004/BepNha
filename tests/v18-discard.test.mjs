// Isolated v1.8 inventory/discard and reporting acceptance over actual HTTP/SQL.
// No production credentials, no provider calls or real notifications.
import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createServer} from "node:http";
import {localDb,one} from "../server/db.mjs";
import {createApp} from "../server/app.mjs";
import {generateReminders,claimPushDelivery} from "../server/worker.mjs";
const users=["owner","member","viewer","outsider"].map(name=>({id:randomUUID(),email:name+"@example.test",token:randomUUID(),email_confirmed_at:"2026-01-01T00:00:00Z",user_metadata:{display_name:name}}));
const shift=(day,n)=>new Date(Date.parse(day+"T12:00:00Z")+n*86400000).toISOString().slice(0,10);

test("v1.8 full-lot removal, zero correction, reminders and distinct waste statistics",async t=>{
  const db=await localDb({authUsers:users});
  const worker={tx:fn=>db.tx(fn,"bep_nha_worker")};
  const server=createServer(createApp({db,localUsers:users,config:{vapidPublicKey:"fixture-only"}}));
  await new Promise(ok=>server.listen(0,"127.0.0.1",ok));
  t.after(async()=>{await new Promise(ok=>server.close(ok));await db.close()});
  const api=async(path,{user=0,method="GET",body,key,status=200}={})=>{
    const res=await fetch("http://127.0.0.1:"+server.address().port+"/api/v1"+path,{
      method,headers:{Authorization:"Bearer "+users[user].token,...(body!==undefined?{"Content-Type":"application/json"}:{}),...(key?{"Idempotency-Key":key}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})
    });
    const value=await res.json();assert.ok((Array.isArray(status)?status:[status]).includes(res.status),method+" "+path+" "+res.status+" "+JSON.stringify(value));
    return {status:res.status,value};
  };
  const get=async(path,user=0)=>(await api(path,{user})).value;
  const post=async(path,body,user=0,key=randomUUID(),status=200)=>(await api(path,{method:"POST",body,user,key,status})).value;
  const profiles=await Promise.all(users.map((_,i)=>get("/me",i)));
  const space=(await get("/spaces"))[0].id,path="/spaces/"+space;
  await post("/spaces",{kind:"household",name:"Synthetic v1.8 pantry",convert_space_id:space,confirm_share:true});
  for(const [user,role] of [[1,"member"],[2,"viewer"]]){
    const invite=await post(path+"/invitations",{email:users[user].email,role});
    await post("/invitations/accept",{token:invite.token},user);
  }
  const catalog=await get(path+"/catalog");
  const food=name=>catalog.foods.find(f=>f.name===name);
  const loc=catalog.locations.find(x=>x.storage_type==="pantry").id;
  const day=(await db.tx(c=>one(c,"SELECT to_char(local_day($1),'YYYY-MM-DD') AS d",[space]))).d;
  const line=(name,qty,extra={})=>({food_id:food(name).id,quantity_input:qty,input_unit_id:food(name).base_unit_id,location_id:loc,acquired_on:shift(day,-5),...extra});
  const d=await post(path+"/intake-batches",{method:"manual",lines:[
    line("Cà rốt",200,{actual_expiry_on:shift(day,-1),total_price:6000}),
    line("Cà chua",300,{actual_expiry_on:shift(day,-2),is_estimated:true}),
    line("Trứng gà",3,{reference_use_by_on:shift(day,-1),reference_note:"Synthetic storage guide, not label date"}),
    line("Gạo trắng",400,{actual_expiry_on:shift(day,2),total_price:12000}),
    line("Muối",100),
  ]});
  await post(path+"/intake-batches/"+d.id+"/confirm",{revision:d.revision});
  const inventory=()=>get(path+"/inventory"),stats=(offset=0,user=0)=>get(path+"/stats?from="+day+"&to="+day+"&discard_offset="+offset,user);
  const initial=await inventory();
  const lot=name=>initial.lots.find(l=>l.food_name===name);
  const balance=async l=>(await db.tx(c=>one(c,"SELECT remaining_qty FROM inventory_lots WHERE space_id=$1 AND id=$2",[space,l.id]))).remaining_qty;
  const change=(l,delta,kind,reason,{expected=Number(l.remaining_qty),confirm=true,...rest}={})=>({lot_id:l.id,delta,kind,reason,expected_remaining_qty:expected,...(kind==="discard"?{confirm_discard:confirm}:{}),...rest});
  const adjust=path+"/stock-adjustments";
  let oldReminder,newReminder,sub;
  await t.test("label expiration and reference dates are separate; reminders never deduct stock",async()=>{
    assert.equal(lot("Cà rốt").local_today,day);
    assert.ok(lot("Cà rốt").expiry_date<day);
    assert.equal(lot("Trứng gà").expiry_date,null);
    assert.ok(lot("Trứng gà").reference_date<day);
    const pref=await api("/me/notification-preferences",{method:"PUT",body:{kind:"expiry",in_app_enabled:true,push_enabled:true}});assert.equal(pref.status,200);
    sub=(await post("/push-subscriptions",{endpoint:"https://fcm.googleapis.com/fcm/send/v18-fixture",keys:{p256dh:"A".repeat(87),auth:"B".repeat(22)}})).id;
    const carrot=lot("Cà rốt");
    // Simulate a previously sent near-expiry notice for this same date. The
    // expired transition must not be swallowed by the old dedupe key.
    oldReminder=(await worker.tx(c=>one(c,"INSERT INTO notifications(user_id,space_id,kind,dedupe_key,title,body,lot_id,push_state) VALUES($1,$2,'expiry',$3,'Synthetic near-expiry','Previously notified',$4,'pending') RETURNING id",[profiles[0].id,space,"lot:"+carrot.id+":"+carrot.expiry_date+":expiry",carrot.id]))).id;
    await generateReminders(worker);
    const first=await get("/notifications");
    const rows=first.filter(n=>n.lot_id===carrot.id);
    assert.equal(rows.length,2);newReminder=rows.find(n=>n.id!==oldReminder);
    assert.match(newReminder.title,/đã hết hạn trên nhãn/);
    assert.match(first.find(n=>n.lot_id===lot("Trứng gà").id).title,/mốc bảo quản tham khảo/);
    await generateReminders(worker);
    assert.deepEqual((await get("/notifications")).map(n=>n.id),first.map(n=>n.id));
    assert.deepEqual(await inventory(),initial);
    assert.equal((await stats()).discarded.length,0);
    assert.equal((await get(path+"/expiry-count")).expired_count,2);
  });
  await t.test("missing or false confirmation, viewer/outsider and expired consumption cannot change stock",async()=>{
    const l=lot("Cà rốt"),body=change(l,-200,"discard","Hết hạn");
    const missing={...body};delete missing.confirm_discard;
    await post(adjust,missing,0,randomUUID(),422);
    await post(adjust,{...body,confirm_discard:false},0,randomUUID(),422);
    const legacyFalse={...body,confirm_discard:false};delete legacyFalse.expected_remaining_qty;
    await post(adjust,legacyFalse,0,randomUUID(),422);
    await post(adjust,body,2,randomUUID(),403);
    await post(adjust,body,3,randomUUID(),403);
    await post(adjust,change(l,-1,"consume","Attempt expired"),0,randomUUID(),422);
    assert.equal(Number(await balance(l)),200);
    assert.equal((await stats()).discarded.length,0);
    await api(path+"/stats?from="+day+"&to="+day,{user:3,status:403});
  });
  await t.test("confirmed full discard is idempotent, retains ledger, suppresses stale pending push",async()=>{
    const l=lot("Cà rốt"),body=change(l,-200,"discard","Hết hạn trên nhãn"),key=randomUUID();
    const receipt=await post(adjust,body,1,key);
    assert.deepEqual(await post(adjust,body,1,key),receipt);
    await post(adjust,{...body,reason:"different"},1,key,409);
    const stale=await post(adjust,body,1,randomUUID(),409);
    assert.equal(stale.error.code,"STALE_LOT_QUANTITY");
    assert.equal(Number(await balance(l)),0);
    assert.ok(!(await inventory()).lots.some(x=>x.id===l.id));
    assert.equal((await get(path+"/expiry-count")).expired_count,1);
    const result=await stats();assert.equal(result.discarded.length,1);
    assert.equal(result.discarded[0].food_name,"Cà rốt");assert.equal(Number(result.discarded[0].quantity),200);
    assert.equal(Number(result.discarded[0].cost_amount),6000);assert.equal(result.discarded[0].currency,"VND");
    assert.equal(result.discarded[0].reason,"Hết hạn trên nhãn");assert.ok(result.discarded[0].local_timestamp.startsWith(day+"T"));
    // Resolved reminders are historical only. A queued push is not claimable.
    const note=(await get("/notifications")).find(n=>n.id===newReminder.id);assert.equal(Number(note.lot_remaining_qty),0);
    await worker.tx(c=>c.query("INSERT INTO push_deliveries(notification_id,subscription_id,user_id) VALUES($1,$2,$3)",[newReminder.id,sub,profiles[0].id]));
    assert.equal(await claimPushDelivery(worker,newReminder.id,sub),null);
  });
  await t.test("zero after count correction and cooking/consumption stay separate from waste",async()=>{
    const salt=lot("Muối"),rice=lot("Gạo trắng");
    await post(adjust,change(salt,-100,"adjust","Kiểm kê thực tế còn 0"));
    assert.equal(Number(await balance(salt)),0);
    await post(adjust,change(rice,-50,"consume","Đã sử dụng"));
    assert.equal(Number(await balance(rice)),350);
    const out=await stats();
    assert.ok(out.by_unit.some(x=>x.unit_symbol==="g"&&x.kind==="adjust"&&Number(x.quantity_out)===100));
    assert.ok(out.by_unit.some(x=>x.unit_symbol==="g"&&x.kind==="consume"&&Number(x.quantity_out)===50));
    assert.equal(out.discarded.length,1);
  });
  await t.test("concurrent confirmation from stale quantities applies once; unknown price remains null; reference waste separate",async()=>{
    const l=lot("Cà chua");
    const requests=await Promise.all([
      api(adjust,{method:"POST",body:change(l,-200,"discard","Kiểm tra A"),key:randomUUID(),status:[200,409]}),
      api(adjust,{method:"POST",body:change(l,-200,"discard","Kiểm tra B"),user:1,key:randomUUID(),status:[200,409]})
    ]);
    assert.deepEqual(requests.map(r=>r.status).sort(),[200,409]);
    assert.equal(Number(await balance(l)),100);
    const eggs=lot("Trứng gà");
    await post(adjust,change(eggs,-1,"discard","Đã kiểm tra: thực phẩm hỏng"));
    assert.equal(Number(await balance(eggs)),2);
    const out=await stats(),viewer=await stats(0,2);assert.deepEqual(viewer,out);
    assert.equal(out.discarded.length,3);
    const tomato=out.discarded.find(r=>r.food_name==="Cà chua");
    assert.equal(tomato.cost_amount,null);assert.equal(tomato.currency,null);assert.equal(tomato.is_estimated,true);
    assert.ok(out.costs.some(r=>r.kind==="discard"&&r.currency===null&&r.known_cost_amount===null&&Number(r.unknown_cost_movements)===2));
    assert.ok(out.by_unit.some(r=>r.kind==="discard"&&r.unit_symbol==="g"&&Number(r.quantity_out)===400));
    assert.ok(out.by_unit.some(r=>r.kind==="discard"&&r.unit_symbol==="quả"&&Number(r.quantity_out)===1));
    const other=(await get("/spaces",3))[0].id;
    assert.equal((await get("/spaces/"+other+"/stats?from="+day+"&to="+day,3)).discarded.length,0);
    assert.equal((await stats(100)).discarded.length,0);assert.equal((await stats(100)).discarded_has_more,false);
    await api(path+"/stats?from="+day+"&to="+day+"&discard_offset=-1",{status:422});
  });
});
