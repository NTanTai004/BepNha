// Real mobile Chromium, isolated loopback demo and synthetic accounts only.
// Run after npm run build. CHROMIUM_EXECUTABLE may point at a local binary.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {mkdtemp,symlink,rm} from "node:fs/promises";
import {resolve,join} from "node:path";
import {tmpdir} from "node:os";
import {chromium} from "playwright";
const wait=ms=>new Promise(r=>setTimeout(r,ms)),sandbox=await mkdtemp(join(tmpdir(),"bepnha-spaces-ui-"));
await symlink(resolve("database"),join(sandbox,"database"),"dir");
await symlink(resolve("dist"),join(sandbox,"dist"),"dir");
const probe=createServer();await new Promise(r=>probe.listen(0,"127.0.0.1",r));const port=probe.address().port;await new Promise(r=>probe.close(r));
const base="http://127.0.0.1:"+port;
const child=spawn(process.execPath,[resolve("server/index.mjs")],{cwd:sandbox,env:{...process.env,BEPNHA_LOCAL_DEMO:"1",NODE_ENV:"development",HOST:"127.0.0.1",PORT:String(port),DATABASE_URL:"",SUPABASE_URL:"",SUPABASE_ANON_KEY:"",GEMINI_API_KEY:"",GEMINI_TEST_MODE:"0",VAPID_PRIVATE_KEY:"",VAPID_PUBLIC_KEY:""},stdio:["ignore","pipe","pipe"]});
let logs="",browser,passed=0;
child.stdout.on("data",d=>logs+=d);child.stderr.on("data",d=>logs+=d);
const step=async(label,fn)=>{await fn();passed++;console.log("PASS",label)};
const button=(page,name)=>page.getByRole("button",{name,exact:true});
const select=page=>page.getByRole("combobox",{name:"Chọn kho trên điện thoại",exact:true});
const heading=page=>page.locator(".page-heading h1");
const nav=async(page,name)=>{
  await button(page.locator(".mobile-nav"),"Thêm").tap();
  await button(page.getByRole("dialog"),name).tap();
  await heading(page).getByText(name,{exact:true}).waitFor();
};
const checkWidth=async page=>{
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),"mobile horizontal overflow");
};
try{
  let ready=false;for(let i=0;i<450;i++){if(child.exitCode!==null)break;try{if((await fetch(base+"/api/health")).ok){ready=true;break}}catch{}await wait(200)}
  assert.ok(ready,"local server not ready: "+logs.slice(-300));
  const users=(await(await fetch(base+"/api/config")).json()).demoUsers;
  const custom=process.env.CHROMIUM_EXECUTABLE;
  browser=await chromium.launch(custom?{executablePath:custom,args:["--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--no-zygote","--single-process"]}:{});
  // Demo login token is per-page memory; two tabs are separate synthetic
  // sessions even in one context. One context also supports the temporary
  // single-process Chromium binary without ServiceWorker partition crashes.
  const context=await browser.newContext({viewport:{width:320,height:568},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
  const page=await context.newPage();
  const member=await context.newPage();
  await member.setViewportSize({width:390,height:844});
  const api=async(path,user=0,opts={})=>{
    const resp=await fetch(base+"/api/v1"+path,{method:opts.method??"GET",headers:{Authorization:"Bearer "+users[user].token,...(opts.body?{"Content-Type":"application/json"}:{})},...(opts.body?{body:JSON.stringify(opts.body)}:{})});
    assert.equal(resp.status,200);return resp.json();
  };
  const login=async(p,i)=>{await p.goto(base);await p.getByRole("button",{name:new RegExp(users[i].email.replace(".","\\."))}).tap();};
  const confirm=async(p,spaceName)=>{
    await p.getByRole("button",{name:"Xóa không gian "+spaceName,exact:true}).tap();
    const dlg=p.getByRole("dialog",{name:"Xóa khỏi không gian hoạt động"});
    assert.ok(await dlg.getByText(spaceName,{exact:true}).isVisible());
    assert.ok(await button(dlg,"Xác nhận xóa không gian").isDisabled());
    await dlg.getByRole("checkbox",{name:/Tôi hiểu và đồng ý/}).check();
    await button(dlg,"Xác nhận xóa không gian").tap();
    await dlg.waitFor({state:"hidden"});
  };
  let personal,replacement;
  await step("SPACE-UI-01 owner deletion modal has explicit confirmation; cancel retains data at 320px",async()=>{
    await login(page,0);await heading(page).waitFor();personal=(await api("/spaces"))[0];
    await nav(page,"Cài đặt");
    await page.getByRole("button",{name:"Xóa không gian "+personal.name,exact:true}).tap();
    const dlg=page.getByRole("dialog",{name:"Xóa khỏi không gian hoạt động"});
    assert.ok(await button(dlg,"Xác nhận xóa không gian").isDisabled());
    assert.ok(await dlg.getByText(/Tất cả thành viên mất quyền truy cập/).isVisible());
    await checkWidth(page);
    await button(dlg,"Hủy").tap();
    assert.equal((await api("/spaces"))[0].id,personal.id);
  });
  await step("SPACE-UI-02 confirmed delete removes last space and reload does not silently recreate it",async()=>{
    await confirm(page,personal.name);
    await page.getByRole("heading",{name:"Chưa có không gian hoạt động"}).waitFor();
    assert.deepEqual(await api("/spaces"),[]);await checkWidth(page);
    await login(page,0);await page.getByRole("heading",{name:"Chưa có không gian hoạt động"}).waitFor();
    assert.deepEqual(await api("/spaces"),[]);
  });
  await step("SPACE-UI-03 explicit new personal space opens clean Home and can convert in place",async()=>{
    await page.getByLabel("Tên không gian").fill("QA new pantry");
    await button(page,"Tạo không gian").tap();await heading(page).waitFor();
    replacement=(await api("/spaces"))[0];assert.notEqual(replacement.id,personal.id);
    assert.equal((await api("/spaces/"+replacement.id+"/inventory")).lots.length,0);
    await nav(page,"Cài đặt");await button(page,"Tạo gia đình mới").tap();
    const dlg=page.getByRole("dialog").last();
    await dlg.getByLabel("Tên gia đình").fill("QA household");
    await dlg.getByRole("checkbox",{name:/Tôi đồng ý chuyển kho/}).check();await button(dlg,"Tạo gia đình").tap();
    await dlg.waitFor({state:"hidden"});
    const list=await api("/spaces");assert.equal(list.length,1);assert.equal(list[0].id,replacement.id);assert.equal(list[0].kind,"household");
  });
  let memberPersonal;
  await step("SPACE-UI-04 invite member keeps own space and cannot delete the shared household",async()=>{
    const invite=await api("/spaces/"+replacement.id+"/invitations",0,{method:"POST",body:{email:users[1].email,role:"member"}});
    await login(member,1);await heading(member).waitFor();
    memberPersonal=(await api("/spaces",1))[0];
    await nav(member,"Cài đặt");await member.getByLabel("Mã mời").fill(invite.token);await button(member,"Tham gia").tap();
    await select(member).locator('option[value="'+replacement.id+'"]').waitFor({state:"attached"});
    await select(member).selectOption(replacement.id);
    await member.getByText("Không gian bạn sở hữu (1)",{exact:true}).waitFor();
    assert.equal(await member.getByRole("button",{name:"Xóa không gian QA household",exact:true}).count(),0);
    await member.getByRole("button",{name:"Xóa không gian "+memberPersonal.name,exact:true}).waitFor();
    await checkWidth(member);
  });
  await step("SPACE-UI-05 delete noncurrent owned space without leaving shared space; create exactly one replacement",async()=>{
    await confirm(member,memberPersonal.name);
    await member.getByRole("heading",{name:"Tạo không gian riêng"}).waitFor();
    assert.equal(await select(member).inputValue(),replacement.id);
    const only=await api("/spaces",1);assert.deepEqual(only.map(x=>[x.id,x.role]),[[replacement.id,"member"]]);
    await member.getByLabel("Tên không gian").fill("QA member replacement");
    await button(member,"Tạo không gian").tap();
    await member.getByText("Không gian bạn sở hữu (1)",{exact:true}).waitFor();
    assert.equal((await api("/spaces",1)).filter(x=>x.role==="owner").length,1);
    assert.equal(await select(member).inputValue(),replacement.id);
    await nav(member,"Chat gia đình");
  });
  await step("SPACE-UI-06 owner deletes household; member chat is revoked and selection falls back",async()=>{
    await nav(page,"Cài đặt");await confirm(page,"QA household");
    await page.getByRole("heading",{name:"Chưa có không gian hoạt động"}).waitFor();
    const mine=(await api("/spaces",1)).find(x=>x.role==="owner");
    await member.waitForFunction(id=>document.querySelector('select[aria-label="Chọn kho trên điện thoại"]')?.value===id,mine.id,{timeout:15000});
    assert.equal((await api("/spaces",1)).length,1);
    assert.equal(await member.locator('select[aria-label="Chọn kho trên điện thoại"] option[value="'+replacement.id+'"]').count(),0);
    await checkWidth(member);
  });
  console.log("SPACE UI "+passed+"/6 PASS");
}catch(e){console.error("SPACE UI FAILED",e.message);process.exitCode=1}
finally{if(browser)await browser.close();child.kill("SIGTERM");await Promise.race([new Promise(r=>child.once("exit",r)),wait(2000)]);await rm(sandbox,{recursive:true,force:true});}
