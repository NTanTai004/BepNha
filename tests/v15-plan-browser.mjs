// Actual built UI, Chromium mobile/desktop, disposable loopback demo only.
// Run after npm run build. CHROMIUM_EXECUTABLE may point at temporary Chromium.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {mkdtemp,symlink,rm} from "node:fs/promises";
import {resolve,join} from "node:path";
import {tmpdir} from "node:os";
import {chromium} from "playwright";
import {addCalendarDays as plus} from "../server/meal-plan-suggestions.mjs";
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),cwd=await mkdtemp(join(tmpdir(),"bepnha-plan-ui-"));
await symlink(resolve("database"),join(cwd,"database"),"dir");await symlink(resolve("dist"),join(cwd,"dist"),"dir");
const probe=createServer();await new Promise(r=>probe.listen(0,"127.0.0.1",r));const port=probe.address().port;await new Promise(r=>probe.close(r));const base="http://127.0.0.1:"+port;
const child=spawn(process.execPath,[resolve("server/index.mjs")],{cwd,env:{...process.env,BEPNHA_LOCAL_DEMO:"1",NODE_ENV:"development",HOST:"127.0.0.1",PORT:String(port),DATABASE_URL:"",SUPABASE_URL:"",SUPABASE_ANON_KEY:"",GEMINI_API_KEY:"",GEMINI_TEST_MODE:"0",OLLAMA_ENABLED:"0",VAPID_PRIVATE_KEY:"",VAPID_PUBLIC_KEY:""},stdio:["ignore","pipe","pipe"]});
let logs="",browser,passed=0;
child.stdout.on("data",d=>logs+=d);child.stderr.on("data",d=>logs+=d);
const step=async(label,fn)=>{await fn();passed++;console.log("PASS",label)};
try{
  let ready=false;for(let i=0;i<450;i++){if(child.exitCode!==null)break;try{if((await fetch(base+"/api/health")).ok){ready=true;break}}catch{}await sleep(200)}
  assert.ok(ready,"server did not start: "+logs.slice(-300));
  const users=(await(await fetch(base+"/api/config")).json()).demoUsers;
  const api=async path=>{const r=await fetch(base+"/api/v1"+path,{headers:{Authorization:"Bearer "+users[0].token}});assert.equal(r.status,200);return r.json()};
  const custom=process.env.CHROMIUM_EXECUTABLE;
  browser=await chromium.launch(custom?{executablePath:custom,args:["--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--no-zygote","--single-process"]}:{});
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
  page.setDefaultTimeout(20000);
  await page.goto(base);await page.getByRole("button",{name:/Chủ bếp.*demo1@example\.test/}).tap();
  await page.locator(".page-heading h1").waitFor();const scope="/spaces/"+(await api("/spaces"))[0].id;
  const initial=await api(scope+"/meal-plans"),today=initial.today;
  const inventory=await api(scope+"/inventory"),movements=await api(scope+"/movements");
  const unchanged=async()=>{assert.deepEqual(await api(scope+"/inventory"),inventory);assert.deepEqual(await api(scope+"/movements"),movements)};
  const dlg=()=>page.getByRole("dialog",{name:"Gợi ý kế hoạch nấu ăn"});
  const label=name=>dlg().getByLabel(name,{exact:true});
  const btn=(name,root=page)=>root.getByRole("button",{name,exact:true});
  const choose=async value=>{await label("Thời điểm cần gợi ý").selectOption(value)};
  const generate=async expected=>{
    await btn("Tạo gợi ý",dlg()).tap();
    await dlg().getByText(expected+"/"+expected+" bữa trong bản nháp",{exact:true}).waitFor();
    assert.equal(await dlg().getByLabel(/^Ngày bữa gợi ý /).count(),expected);
  };
  const geometry=()=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2);
  const open=async()=>{await btn("Gợi ý kế hoạch").tap();await dlg().waitFor()};
  await btn("Thực đơn",page.locator(".mobile-nav")).tap();await page.getByRole("heading",{name:"Thực đơn",exact:true}).waitFor();await open();
  await step("PLAN-UI-01 mobile tonight yields only today's dinner and no write",async()=>{
    await choose("tonight");assert.equal(await label("Ngày bắt đầu gợi ý").inputValue(),today);
    assert.ok(await dlg().getByRole("checkbox",{name:"Bữa tối",exact:true}).isChecked());
    assert.equal(await dlg().getByRole("checkbox",{name:"Bữa sáng",exact:true}).isChecked(),false);
    await generate(1);assert.equal(await label("Ngày bữa gợi ý 1").inputValue(),today);assert.equal(await label("Bữa gợi ý 1").inputValue(),"dinner");
    assert.ok(await geometry());assert.deepEqual(await api(scope+"/meal-plans"),initial);await unchanged();
  });
  await step("PLAN-UI-02 selecting tomorrow clears old preview, then generates exact three slots",async()=>{
    await choose("tomorrow");assert.equal(await dlg().getByLabel(/^Ngày bữa gợi ý /).count(),0);
    assert.equal(await label("Ngày bắt đầu gợi ý").inputValue(),plus(today,1));
    await generate(3);
    for(let i=1;i<=3;i++)assert.equal(await label("Ngày bữa gợi ý "+i).inputValue(),plus(today,1));
    assert.deepEqual(await Promise.all([1,2,3].map(i=>label("Bữa gợi ý "+i).inputValue())),["breakfast","lunch","dinner"]);
    await unchanged();
  });
  await step("PLAN-UI-03 selected future day morning and invalid empty slot selection",async()=>{
    await choose("day");await label("Ngày bắt đầu gợi ý").fill(plus(today,3));
    for(const slot of ["Bữa sáng","Bữa trưa","Bữa tối"])await dlg().getByRole("checkbox",{name:slot,exact:true}).uncheck();
    assert.ok(await btn("Tạo gợi ý",dlg()).isDisabled());
    await dlg().getByRole("checkbox",{name:"Bữa sáng",exact:true}).check();
    await generate(1);assert.equal(await label("Ngày bữa gợi ý 1").inputValue(),plus(today,3));assert.equal(await label("Bữa gợi ý 1").inputValue(),"breakfast");
  });
  await step("PLAN-UI-04 whole week produces 21 chosen date/slot entries, close without writing",async()=>{
    await page.setViewportSize({width:1440,height:900});
    await choose("week");await label("Ngày bắt đầu gợi ý").fill(plus(today,1));await generate(21);
    assert.equal(await label("Ngày bữa gợi ý 1").inputValue(),plus(today,1));assert.equal(await label("Ngày bữa gợi ý 21").inputValue(),plus(today,7));
    assert.equal(await label("Bữa gợi ý 21").inputValue(),"dinner");
    await btn("Đóng",dlg()).click();assert.deepEqual(await api(scope+"/meal-plans"),initial);await unchanged();
  });
  await step("PLAN-UI-05 custom range selects 3 days and two slots; edits invalidate projection, saves reviewed draft",async()=>{
    await page.setViewportSize({width:390,height:844});await open();await choose("custom");
    await label("Số ngày gợi ý (1–7)").fill("8");assert.ok(await btn("Tạo gợi ý",dlg()).isDisabled());
    await label("Số ngày gợi ý (1–7)").fill("3");await label("Ngày bắt đầu gợi ý").fill(plus(today,1));
    await dlg().getByRole("checkbox",{name:"Bữa trưa",exact:true}).uncheck();await generate(6);
    const firstRecipe=await label("Món cho bữa gợi ý 1").inputValue();
    const replacement=await label("Món cho bữa gợi ý 1").locator("option").evaluateAll(list=>list.map(e=>e.value).find(id=>id!==list[0]?.parentElement.value));
    assert.ok(replacement);await label("Món cho bữa gợi ý 1").selectOption(replacement);
    await label("Bữa gợi ý 1").selectOption("lunch");await label("Số phần bữa gợi ý 1").fill("3");
    await btn("Xóa bữa gợi ý 6",dlg()).tap();
    assert.ok(await dlg().getByText(/Đã chỉnh sửa bản nháp/).isVisible());assert.equal(await dlg().getByLabel(/^Ngày bữa gợi ý /).count(),5);
    assert.ok(await geometry());await btn("Lưu kế hoạch nháp",dlg()).tap();await dlg().waitFor({state:"hidden"});
    const data=await api(scope+"/meal-plans"),plan=data.plans.find(x=>x.period_type==="custom");assert.ok(plan);
    assert.equal(plan.start_on,plus(today,1));assert.equal(plan.end_on,plus(today,3));assert.equal(plan.status,"draft");
    const entries=data.entries.filter(e=>e.plan_id===plan.id);assert.equal(entries.length,5);
    assert.ok(entries.some(e=>e.recipe_id!==firstRecipe&&e.recipe_id===replacement&&Number(e.servings)===3&&e.slot==="lunch"));
    await page.getByRole("heading",{name:"Kế hoạch nháp",exact:true}).waitFor();
    assert.equal(await page.getByLabel("Ngày bắt đầu",{exact:true}).inputValue(),plus(today,1));
    assert.ok(await page.locator(".week-grid").isVisible());await unchanged();
  });
  console.log("PLAN UI "+passed+"/5 PASS");
}catch(e){console.error("PLAN UI FAILED",e.message);process.exitCode=1}
finally{if(browser)await browser.close();child.kill("SIGTERM");await Promise.race([new Promise(r=>child.once("exit",r)),sleep(2000)]);await rm(cwd,{recursive:true,force:true});}
