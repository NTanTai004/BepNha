// Built UI / real Chromium at 390px, local disposable demo only.
// Node fixture API tests separately cover actual Ollama-shaped provider requests.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {mkdtemp,symlink,rm} from "node:fs/promises";
import {randomUUID} from "node:crypto";
import {resolve,join} from "node:path";
import {tmpdir} from "node:os";
import {chromium} from "playwright";
const wait=ms=>new Promise(r=>setTimeout(r,ms)),cwd=await mkdtemp(join(tmpdir(),"bepnha-taste-ui-"));
await symlink(resolve("database"),join(cwd,"database"),"dir");await symlink(resolve("dist"),join(cwd,"dist"),"dir");
const probe=createServer();await new Promise(r=>probe.listen(0,"127.0.0.1",r));const port=probe.address().port;await new Promise(r=>probe.close(r));const base="http://127.0.0.1:"+port;
const child=spawn(process.execPath,[resolve("server/index.mjs")],{cwd,env:{...process.env,BEPNHA_LOCAL_DEMO:"1",NODE_ENV:"development",HOST:"127.0.0.1",PORT:String(port),DATABASE_URL:"",SUPABASE_URL:"",SUPABASE_ANON_KEY:"",GEMINI_API_KEY:"",GEMINI_TEST_MODE:"0",OLLAMA_ENABLED:"0",VAPID_PRIVATE_KEY:"",VAPID_PUBLIC_KEY:""},stdio:["ignore","pipe","pipe"]});
let browser,logs="",passed=0;child.stdout.on("data",d=>logs+=d);child.stderr.on("data",d=>logs+=d);
const step=async(name,fn)=>{await fn();passed++;console.log("PASS",name)};
try{
 let ready=false;for(let i=0;i<450;i++){if(child.exitCode!==null)break;try{if((await fetch(base+"/api/health")).ok){ready=true;break}}catch{}await wait(200)}
 assert.ok(ready,"server did not start "+logs.slice(-300));
 const users=(await(await fetch(base+"/api/config")).json()).demoUsers;
 const api=async(path,{method="GET",body,user=0}={})=>{
   const res=await fetch(base+"/api/v1"+path,{method,headers:{Authorization:"Bearer "+users[user].token,"Content-Type":"application/json","Idempotency-Key":randomUUID()},...(body===undefined?{}:{body:JSON.stringify(body)})});
   const d=await res.json();assert.equal(res.status,200,JSON.stringify(d));return d;
 };
 const post=(path,body,user=0)=>api(path,{method:"POST",body,user});
 await api("/me");await api("/me",{user:1});
 const space=(await api("/spaces"))[0].id,p="/spaces/"+space;
 await post("/spaces",{kind:"household",name:"UI taste family",convert_space_id:space,confirm_share:true});
 const invite=await post(p+"/invitations",{email:users[1].email,role:"member"});
 await post("/invitations/accept",{token:invite.token},1);
 const cat=await api(p+"/catalog"),foods=Object.fromEntries(cat.foods.map(f=>[f.name,f]));
 for(const [name,preference,user] of [["Cá","dislike",0],["Sữa tươi","avoid",0],["Chuối","avoid",0],["Cà rốt","avoid",1],["Gạo trắng","like",1]])await api(p+"/preferences/foods",{method:"PUT",user,body:{food_id:foods[name].id,preference}});
 await api("/me/preferences",{method:"PUT",body:{goal:"no_purchase",max_cook_minutes:1,timezone:"Asia/Ho_Chi_Minh"}});
 const today=(await api(p+"/meal-plans")).today;
 for(const [name,foodName,qty] of [["Cơm QA","Gạo trắng",50],["Cá QA","Cá",50],["Sữa QA","Sữa tươi",50],["Chuối QA","Chuối",1]]){
   const f=foods[foodName];await post(p+"/recipes",{name,base_servings:1,cook_minutes:1,ingredients:[{food_id:f.id,quantity_base:qty}],steps:["Chuẩn bị và chế biến."]});
   const draft=await post(p+"/intake-batches",{method:"manual",lines:[{food_id:f.id,quantity_input:qty*3,input_unit_id:f.base_unit_id,location_id:cat.locations[0].id,acquired_on:today}]});
   await post(p+"/intake-batches/"+draft.id+"/confirm",{revision:draft.revision});
 }
 const before=await api(p+"/inventory"),beforeMeals=await api(p+"/meal-plans");
 const custom=process.env.CHROMIUM_EXECUTABLE;
 browser=await chromium.launch(custom?{executablePath:custom,args:["--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--no-zygote","--single-process"]}:{});
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
 page.setDefaultTimeout(15000);
 await page.goto(base);await page.getByRole("button",{name:/Chủ bếp.*demo1@example\.test/}).tap();
 await page.locator(".page-heading h1").waitFor();
 const btn=(name,root=page)=>root.getByRole("button",{name,exact:true});
 const geom=()=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2);
 await step("Saved preferences displayed in assistant after selecting a real household diner",async()=>{
   await btn("Trợ lý Bếp Nhà").tap();const dlg=page.getByRole("dialog",{name:"Trợ lý Bếp Nhà"});
   await dlg.getByRole("textbox",{name:"Hỏi trợ lý"}).fill("Gợi ý thực đơn theo khẩu vị đã lưu");
   await btn("Điều kiện nấu",dlg).tap();
   await dlg.getByText("Người cùng ăn (khẩu vị đã lưu)",{exact:true}).tap();
   await dlg.getByRole("checkbox",{name:"Thành viên thử",exact:true}).check();
   await btn("Gửi câu hỏi",dlg).tap();
   const checks=dlg.locator(".assistant-check-details").last();
   await checks.waitFor();
   assert.equal(await checks.getAttribute("open"),null,"repeated preference details must be collapsed");
   await checks.locator("summary").first().tap();
   await dlg.getByText("Khẩu vị đã lưu · 2 người ăn",{exact:true}).waitFor();
   assert.match(await dlg.innerText(),/Cần tránh \/ dị ứng \(đã loại\): Cà rốt, Chuối, Sữa tươi/);
   assert.match(await dlg.innerText(),/Không thích \(ưu tiên món khác\): Cá/);
   assert.ok(await btn("Lên món Cơm QA",dlg).isVisible());
   assert.equal(await btn("Lên món Cá QA",dlg).count(),0);
   assert.ok(await geom());await btn("Đóng",dlg).tap();
 });
 await step("Plan UI shows combined preferences and neutral meal before fish; no stock writes",async()=>{
   await btn("Thực đơn",page.locator(".mobile-nav")).tap();
   await page.getByRole("heading",{name:"Thực đơn",exact:true}).waitFor();
   await btn("Gợi ý kế hoạch").tap();const dlg=page.getByRole("dialog",{name:"Gợi ý kế hoạch nấu ăn"});
   await dlg.getByLabel("Thời điểm cần gợi ý",{exact:true}).selectOption("tonight");
   await dlg.getByRole("checkbox",{name:"Thành viên thử",exact:true}).check();
   await btn("Tạo gợi ý",dlg).tap();
   await dlg.getByText("Khẩu vị đã lưu · 2 người ăn",{exact:true}).waitFor();
   assert.match(await dlg.innerText(),/Không thích \(ưu tiên món khác\): Cá/);
   assert.ok(await dlg.getByText("1/1 bữa trong bản nháp",{exact:true}).isVisible());
   const label=dlg.getByLabel("Món cho bữa gợi ý 1",{exact:true});
   assert.equal(await label.locator("option:checked").textContent(),"Cơm QA");
   assert.match(await label.innerText(),/Cá QA · có nguyên liệu không thích/);
   assert.doesNotMatch(await label.innerText(),/Chuối QA|Sữa QA/);
   assert.ok(await geom());
   await btn("Đóng",dlg).tap();
   assert.deepEqual(await api(p+"/inventory"),before);assert.deepEqual(await api(p+"/meal-plans"),beforeMeals);
 });
 console.log("SAVED PREFERENCES UI "+passed+"/2 PASS");
}catch(e){console.error("SAVED PREFERENCES UI FAILED",e.stack??e.message);process.exitCode=1}
finally{if(browser)await browser.close();child.kill("SIGTERM");await Promise.race([new Promise(r=>child.once("exit",r)),wait(2000)]);await rm(cwd,{recursive:true,force:true});}
