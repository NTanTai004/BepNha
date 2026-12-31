// Built application, real Chromium on mobile & desktop, isolated SQL fixture.
// Run npm run build first. No worker/push or production credentials are needed.
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createServer} from "node:http";
import {createApp} from "../server/app.mjs";
import {localDb,one} from "../server/db.mjs";
import {chromium} from "playwright";
const user={id:randomUUID(),email:"discard-browser@example.test",token:randomUUID(),email_confirmed_at:"2026-01-01T00:00:00Z",user_metadata:{display_name:"Discard Browser"}};
const db=await localDb({authUsers:[user]});
const server=createServer(createApp({db,config:{host:"127.0.0.1",development:true},localUsers:[user]}));
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const base="http://127.0.0.1:"+server.address().port;
let browser;
try{
  const api=async(path,{method="GET",body}={})=>{
    const response=await fetch(base+"/api/v1"+path,{method,headers:{Authorization:"Bearer "+user.token,...(body!==undefined?{"Content-Type":"application/json","Idempotency-Key":randomUUID()}:{} )},...(body!==undefined?{body:JSON.stringify(body)}:{})});
    const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return value;
  };
  await api("/me");const space=(await api("/spaces"))[0].id,scope="/spaces/"+space;
  const cat=await api(scope+"/catalog"),day=(await db.tx(c=>one(c,"SELECT to_char(local_day($1),'YYYY-MM-DD') AS d",[space]))).d;
  const shift=n=>new Date(Date.parse(day+"T12:00:00Z")+n*86400000).toISOString().slice(0,10);
  const line=(name,quantity_input,extra={})=>{
    const food=cat.foods.find(f=>f.name===name);
    return {food_id:food.id,quantity_input,input_unit_id:food.base_unit_id,location_id:cat.locations.find(l=>l.storage_type==="pantry").id,acquired_on:shift(-3),...extra};
  };
  const add=await api(scope+"/intake-batches",{method:"POST",body:{method:"manual",lines:[
    line("Cà rốt",2000,{actual_expiry_on:shift(-1),total_price:24000}),
    line("Muối",100),
    line("Trứng gà",3,{reference_use_by_on:shift(-1),reference_note:"Synthetic reference date"}),
  ]}});
  await api(scope+"/intake-batches/"+add.id+"/confirm",{method:"POST",body:{revision:add.revision}});
  const initial=await api(scope+"/inventory"),originalLedger=await api(scope+"/movements");
  const stats=()=>api(scope+"/stats?from="+day+"&to="+day);
  const custom=process.env.CHROMIUM_EXECUTABLE;
  browser=await chromium.launch(custom?{executablePath:custom,args:["--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--no-zygote","--single-process"]}:{});
  const context=await browser.newContext({viewport:{width:320,height:568},isMobile:true,hasTouch:true,serviceWorkers:"block",reducedMotion:"reduce"});
  await context.route("**/*",route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  const page=await context.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));page.setDefaultTimeout(15000);
  const btn=(name,root=page)=>root.getByRole("button",{name,exact:true});
  const dlg=name=>page.getByRole("dialog",{name});
  const card=name=>page.locator(".food-card").filter({hasText:name});
  const fit=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2&&Array.from(document.querySelectorAll(".modal-body")).every(e=>e.scrollWidth<=e.clientWidth+2));
  const clickConfirm=async(button,accept)=>{
    let message;
    const handler=async d=>{message=d.message();if(accept)await d.accept();else await d.dismiss();};
    page.once("dialog",handler);
    await button.tap();
    assert.ok(message?.includes("Xác nhận"),"explicit confirmation expected");
  };
  await page.goto(base);await page.getByRole("button",{name:/discard-browser@example\.test/}).tap();
  await page.getByText(/1 lô thực phẩm đã hết hạn trên nhãn/).waitFor();
  await btn("Thông báo").getByText("!",{exact:true}).waitFor();
  await btn("Thông báo").tap();
  const notifications=dlg("Thông báo của bạn");
  await notifications.getByText(/Cảnh báo kho hiện tại: 1 lô đã hết hạn trên nhãn/).waitFor();
  await btn("Mở kho xử lý",notifications).tap();await notifications.waitFor({state:"hidden"});
  await page.getByText(/1 lô thực phẩm đã hết hạn trên nhãn/).waitFor();
  await page.getByText(/1 lô đã qua mốc bảo quản tham khảo/).waitFor();
  assert.deepEqual(await api(scope+"/inventory"),initial);
  await btn("Xem lô hết hạn").tap();assert.equal(await card("Trứng gà").count(),0);
  await card("Cà rốt").tap();const carrot=dlg("Cà rốt");
  await btn("Loại bỏ",carrot).tap();
  assert.equal(await carrot.getByLabel("Lượng còn lại sau loại bỏ",{exact:true}).inputValue(),"0");
  assert.equal(await carrot.getByLabel("Đơn vị",{exact:true}).inputValue(),"kg");
  assert.equal(await btn("Sử dụng",carrot).count(),0);
  assert.ok(await fit(),"320px modal must not overflow");
  await clickConfirm(btn("Xác nhận loại bỏ",carrot),false);
  assert.deepEqual(await api(scope+"/inventory"),initial);
  assert.deepEqual(await api(scope+"/movements"),originalLedger);
  assert.equal((await stats()).discarded.length,0);
  console.log("PASS V18-DISCARD-UI-01 expiration warning without worker, reference separate, default full-lot quantity, canceled confirmation no write at 320px");
  await clickConfirm(btn("Xác nhận loại bỏ",carrot),true);
  await carrot.waitFor({state:"hidden"});
  await page.getByText("Đã loại bỏ thực phẩm và ghi nhận vào thống kê.",{exact:true}).waitFor();
  await btn("Thông báo").getByText("!",{exact:true}).waitFor({state:"hidden"});
  assert.ok(!(await api(scope+"/inventory")).lots.some(l=>l.food_name==="Cà rốt"));
  assert.equal((await stats()).discarded.length,1);
  assert.equal(Number((await stats()).discarded[0].cost_amount),24000);
  console.log("PASS V18-DISCARD-UI-02 confirmed full discard removes exactly selected lot and records loss");
  await page.setViewportSize({width:390,height:844});
  await page.getByLabel("Lọc trạng thái",{exact:true}).selectOption("all");
  await card("Muối").tap();
  const salt=dlg("Muối");await btn("Cập nhật lô",salt).tap();
  const input=salt.getByLabel("Số lượng còn lại",{exact:true});assert.equal(await input.inputValue(),"100");
  await input.fill("0");assert.ok(await btn("Ghi nhận thay đổi",salt).isEnabled());
  await clickConfirm(btn("Ghi nhận thay đổi",salt),true);await salt.waitFor({state:"hidden"});
  assert.ok(!(await api(scope+"/inventory")).lots.some(l=>l.food_name==="Muối"));
  assert.equal((await stats()).discarded.length,1);
  await btn("Xem lô qua mốc tham khảo").tap();
  await card("Trứng gà").tap();const eggs=dlg("Trứng gà");await btn("Loại bỏ",eggs).tap();
  await eggs.getByText(/không đồng nghĩa đã hết hạn trên nhãn/).waitFor();
  await eggs.getByLabel("Lượng còn lại sau loại bỏ",{exact:true}).fill("2");
  await clickConfirm(btn("Xác nhận loại bỏ",eggs),true);
  await eggs.getByText(/Cập nhật lô/).waitFor();
  assert.equal(Number((await api(scope+"/inventory")).lots.find(l=>l.food_name==="Trứng gà").remaining_qty),2);
  await btn("Đóng",eggs).tap();
  console.log("PASS V18-DISCARD-UI-03 zero count correction independent of discard; partial removal of inspected reference lot");
  await btn("Thêm",page.locator(".mobile-nav")).tap();
  await btn("Thống kê",dlg("Tất cả chức năng")).tap();
  await page.getByRole("heading",{name:"Thực phẩm đã loại bỏ",exact:true}).waitFor();
  await page.getByText("Lý do: Hết hạn trên nhãn",{exact:true}).waitFor();
  await page.getByText("Lý do: Đã kiểm tra tình trạng và quyết định loại bỏ",{exact:true}).waitFor();
  await page.getByText("1 giao dịch chưa có giá, không tính là 0 đồng.",{exact:true}).waitFor();
  assert.ok(await page.getByText(/Đã loại bỏ 2.000 g/).count());
  assert.ok(await fit(),"390px stats must not overflow");
  await page.setViewportSize({width:1440,height:900});
  assert.ok(await fit(),"desktop stats must not overflow");
  assert.deepEqual(errors,[]);
  const out=await stats();assert.equal(out.discarded.length,2);
  assert.equal(out.discarded.find(r=>r.food_name==="Trứng gà").cost_amount,null);
  console.log("PASS V18-DISCARD-UI-04 detailed waste stats show name/qty/reason/time/known cost and unknown cost separate at mobile/desktop");
}finally{await browser?.close();await new Promise(r=>server.close(r));await db.close()}
