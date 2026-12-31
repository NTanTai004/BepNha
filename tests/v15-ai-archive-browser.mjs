// Chromium UI acceptance: private AI history deletion, isolated demo only.
// Run after npm run build; CHROMIUM_EXECUTABLE can point at local Chromium.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {mkdtemp,symlink,rm} from "node:fs/promises";
import {resolve,join} from "node:path";
import {tmpdir} from "node:os";
import {chromium} from "playwright";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const sandbox=await mkdtemp(join(tmpdir(),"bepnha-ai-archive-ui-"));
for(const folder of ["database","dist"])await symlink(resolve(folder),join(sandbox,folder),"dir");
const probe=createServer();await new Promise(r=>probe.listen(0,"127.0.0.1",r));const port=probe.address().port;await new Promise(r=>probe.close(r));
const base="http://127.0.0.1:"+port;
const child=spawn(process.execPath,[resolve("server/index.mjs")],{cwd:sandbox,env:{...process.env,BEPNHA_LOCAL_DEMO:"1",NODE_ENV:"development",HOST:"127.0.0.1",PORT:String(port),DATABASE_URL:"",SUPABASE_URL:"",SUPABASE_ANON_KEY:"",GEMINI_API_KEY:"",GEMINI_TEST_MODE:"0",OLLAMA_ENABLED:"0",VAPID_PRIVATE_KEY:"",VAPID_PUBLIC_KEY:""},stdio:["ignore","pipe","pipe"]});
let browser,logs="",passed=0;
child.stdout.on("data",d=>logs+=d);child.stderr.on("data",d=>logs+=d);
try {
  let ready=false;for(let i=0;i<450;i++){if(child.exitCode!==null)break;try{if((await fetch(base+"/api/health")).ok){ready=true;break}}catch{}await sleep(200)}
  assert.ok(ready,"Local demo not ready: "+logs.slice(-300));
  const users=(await(await fetch(base+"/api/config")).json()).demoUsers;
  const api=async(path,opts={})=>{
    const resp=await fetch(base+"/api/v1"+path,{method:opts.method??"GET",headers:{Authorization:"Bearer "+users[0].token,...(opts.body?{"Content-Type":"application/json"}:{})},...(opts.body?{body:JSON.stringify(opts.body)}:{})});
    assert.equal(resp.status,opts.status??200);return resp.json();
  };
  await api("/me");
  const scope="/spaces/"+(await api("/spaces"))[0].id;
  const keep=await api(scope+"/ai-conversations",{method:"POST",body:{title:"Cuộc trò chuyện vẫn giữ"}});
  const custom=process.env.CHROMIUM_EXECUTABLE;
  browser=await chromium.launch(custom?{executablePath:custom,args:["--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--no-zygote","--single-process"]}:{});
  const context=await browser.newContext({viewport:{width:320,height:568},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
  const page=await context.newPage(),errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.goto(base);
  await page.getByRole("button",{name:new RegExp(users[0].email.replace(".","\\."))}).tap();
  const open=async()=>{await page.getByRole("button",{name:"Trợ lý Bếp Nhà",exact:true}).tap();return page.getByRole("dialog",{name:"Trợ lý Bếp Nhà"});};
  let dlg=await open();
  const select=()=>dlg.getByRole("combobox",{name:"Cuộc trò chuyện riêng"});
  await dlg.getByRole("button",{name:"Cuộc trò chuyện mới",exact:true}).tap();
  await dlg.getByRole("textbox",{name:"Hỏi trợ lý"}).fill("Thử xóa hội thoại AI riêng");
  await dlg.getByRole("button",{name:"Gửi câu hỏi",exact:true}).tap();
  await dlg.getByText("Thuật toán kho · không phải Gemini",{exact:true}).waitFor({timeout:20000});
  const created=await select().inputValue();assert.ok(created&&created!==keep.id);
  assert.equal((await api(scope+"/ai-conversations")).length,2);
  const remove=()=>dlg.getByRole("button",{name:"Xóa cuộc trò chuyện AI",exact:true});
  const confirmation=()=>dlg.getByRole("region",{name:"Xác nhận xóa cuộc trò chuyện AI"});
  await remove().tap();
  await confirmation().waitFor();
  assert.match(await confirmation().innerText(),/không thể tự khôi phục/i);
  const box=await confirmation().getByRole("button",{name:"Xác nhận xóa hội thoại"}).boundingBox();
  assert.ok(box&&box.width>=44&&box.height>=44&&box.y>=0&&box.y+box.height<=568,JSON.stringify(box));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),"Horizontal overflow");
  await confirmation().getByRole("button",{name:"Hủy",exact:true}).tap();
  assert.equal(await select().inputValue(),created);assert.equal((await api(scope+"/ai-conversations")).length,2);
  console.log("PASS AI-ARCHIVE-UI-01 explicit confirmation and cancel at 320 px");passed++;
  await remove().tap();
  await confirmation().getByRole("button",{name:"Xác nhận xóa hội thoại"}).tap();
  await dlg.getByText("Đã xóa cuộc trò chuyện khỏi lịch sử.",{exact:true}).waitFor();
  assert.equal(await select().inputValue(),"");
  assert.deepEqual((await api(scope+"/ai-conversations")).map(x=>x.id),[keep.id]);
  await api(scope+"/ai-conversations/"+created+"/messages",{status:404});
  assert.ok(await remove().isDisabled());
  console.log("PASS AI-ARCHIVE-UI-02 delete selected conversation switches to new empty state");passed++;
  await dlg.getByRole("button",{name:"Đóng",exact:true}).tap();
  dlg=await open();
  await page.waitForFunction(expected=>document.querySelector('select[aria-label="Cuộc trò chuyện riêng"]')?.value===expected,keep.id);
  assert.equal(await select().locator('option').count(),2);
  assert.equal(await select().locator('option[value="'+created+'"]').count(),0);
  assert.deepEqual(errors,[]);
  console.log("PASS AI-ARCHIVE-UI-03 close/reopen: archived history remains hidden, other conversation retained");passed++;
}finally{
  await browser?.close().catch(()=>{});
  if(child.exitCode===null){child.kill("SIGINT");await Promise.race([new Promise(r=>child.once("exit",r)),sleep(2000)])}
  if(child.exitCode===null)child.kill("SIGKILL");
  await rm(sandbox,{recursive:true,force:true});
}
console.log("AI ARCHIVE BROWSER",passed);
