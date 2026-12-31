// Browser acceptance in isolated loopback demo with synthetic users.
// Run after npm run build; CHROMIUM_EXECUTABLE optional local Chromium binary.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {randomUUID} from "node:crypto";
import {mkdtemp,symlink,rm} from "node:fs/promises";
import {resolve,join} from "node:path";
import {tmpdir} from "node:os";
import {chromium} from "playwright";
const wait=ms=>new Promise(r=>setTimeout(r,ms)),sandbox=await mkdtemp(join(tmpdir(),"bepnha-recall-ui-"));
await symlink(resolve("database"),join(sandbox,"database"),"dir");
await symlink(resolve("dist"),join(sandbox,"dist"),"dir");
const probe=createServer();await new Promise(r=>probe.listen(0,"127.0.0.1",r));const port=probe.address().port;await new Promise(r=>probe.close(r));
const base="http://127.0.0.1:"+port;
const child=spawn(process.execPath,[resolve("server/index.mjs")],{cwd:sandbox,env:{...process.env,BEPNHA_LOCAL_DEMO:"1",NODE_ENV:"development",HOST:"127.0.0.1",PORT:String(port),DATABASE_URL:"",SUPABASE_URL:"",SUPABASE_ANON_KEY:"",GEMINI_API_KEY:"",GEMINI_TEST_MODE:"0",OLLAMA_ENABLED:"0",VAPID_PRIVATE_KEY:"",VAPID_PUBLIC_KEY:""},stdio:["ignore","pipe","pipe"]});
let logs="",browser,passed=0;
child.stdout.on("data",d=>logs+=d);child.stderr.on("data",d=>logs+=d);
const step=async(label,fn)=>{await fn();passed++;console.log("PASS",label)};
const button=(page,name)=>page.getByRole("button",{name,exact:true});
const select=page=>page.getByRole("combobox",{name:"Chọn kho trên điện thoại",exact:true});
const nav=async(page,name)=>{
  await button(page.locator(".mobile-nav"),"Thêm").tap();
  await button(page.getByRole("dialog"),name).tap();
  await page.locator(".page-heading h1").getByText(name,{exact:true}).waitFor();
};
const checkWidth=async page=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),"mobile overflow");
try {
  let ready=false;for(let i=0;i<450;i++){if(child.exitCode!==null)break;try{if((await fetch(base+"/api/health")).ok){ready=true;break}}catch{}await wait(200)}
  assert.ok(ready,"server not ready "+logs.slice(-300));
  const users=(await(await fetch(base+"/api/config")).json()).demoUsers;
  const api=async(path,user=0,opts={})=>{
    const resp=await fetch(base+"/api/v1"+path,{method:opts.method??"GET",headers:{Authorization:"Bearer "+users[user].token,...(opts.body?{"Content-Type":"application/json"}:{}),...(opts.key?{"Idempotency-Key":opts.key}:{})},...(opts.body?{body:JSON.stringify(opts.body)}:{})});
    const d=await resp.json();assert.equal(resp.status,200,JSON.stringify(d));return d;
  };
  const post=(path,body,user=0)=>api(path,user,{method:"POST",body,key:randomUUID()});
  for(const user of [0,1])await api("/me",user);
  const space=(await api("/spaces"))[0];
  await post("/spaces",{kind:"household",name:"Recall demo",convert_space_id:space.id,confirm_share:true});
  const path="/spaces/"+space.id, chat=path+"/chat/messages";
  const inv=await post(path+"/invitations",{email:users[1].email,role:"member"});
  await post("/invitations/accept",{token:inv.token},1);
  const old=await post(chat,{body:"Old loaded recall fixture"});
  for(let i=0;i<52;i++)await post(chat,{body:"Filler "+i});
  const custom=process.env.CHROMIUM_EXECUTABLE;
  browser=await chromium.launch(custom?{executablePath:custom,args:["--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--no-zygote","--single-process"]}:{});
  const context=await browser.newContext({viewport:{width:320,height:568},isMobile:true,hasTouch:true,reducedMotion:"reduce",serviceWorkers:"block"});
  const owner=await context.newPage(),member=await context.newPage();
  await member.setViewportSize({width:390,height:844});
  const errors=[];owner.on("pageerror",e=>errors.push(e.message));member.on("pageerror",e=>errors.push(e.message));
  for(const [page,user] of [[owner,0],[member,1]]){
    await page.goto(base);await page.getByRole("button",{name:new RegExp(users[user].email.replace(".","\\."))}).tap();
    await page.locator(".page-heading h1").waitFor();
    if(await select(page).inputValue()!==space.id)await select(page).selectOption(space.id);
    await nav(page,"Chat gia đình");
    await page.getByRole("textbox",{name:"Tin nhắn",exact:true}).waitFor();
    await page.getByText("Filler 51",{exact:true}).waitFor();
  }
  const row=(page,text)=>page.locator(".message-row").filter({has:page.getByText(text,{exact:true})});
  await step("Actual household chat send, mobile sender-only recall button",async()=>{
    await owner.getByRole("textbox",{name:"Tin nhắn",exact:true}).fill("New UI recall message");
    await button(owner,"Gửi tin nhắn").tap();
    await row(owner,"New UI recall message").waitFor({timeout:10000});
    await row(member,"New UI recall message").waitFor({timeout:10000});
    assert.equal(await button(row(member,"New UI recall message"),"Thu hồi tin nhắn").count(),0);
    assert.ok(await button(row(owner,"New UI recall message"),"Thu hồi tin nhắn").isVisible());
    await checkWidth(owner);await checkWidth(member);
  });
  await step("Recall confirmation cancellation keeps payload; confirm refreshes both users",async()=>{
    const recallButton=button(row(owner,"New UI recall message"),"Thu hồi tin nhắn");
    await recallButton.tap();
    let modal=owner.getByRole("dialog",{name:"Thu hồi tin nhắn?"});
    await modal.waitFor();await checkWidth(owner);
    await button(modal,"Hủy").tap();
    await modal.waitFor({state:"hidden"});
    assert.ok(await row(owner,"New UI recall message").isVisible());
    await recallButton.tap();modal=owner.getByRole("dialog",{name:"Thu hồi tin nhắn?"});
    await button(modal,"Xác nhận thu hồi").tap();
    await modal.waitFor({state:"hidden"});
    const note="Tin nhắn đã được thu hồi.";
    for(const page of [owner,member]){
      await page.getByText(note,{exact:true}).waitFor({timeout:10000});
      assert.equal(await row(page,"New UI recall message").count(),0);
      assert.equal(await row(page,note).locator(".message-actions").count(),0);
    }
  });
  await step("Recalled message from an older loaded page is redacted on live peer refresh",async()=>{
    assert.equal(await row(member,"Old loaded recall fixture").count(),0);
    await button(member,"Xem tin cũ hơn").tap();
    await row(member,"Old loaded recall fixture").waitFor();
    const loadedCount=await member.locator(".message-row").count();
    assert.ok(loadedCount>50);
    await api(chat+"/"+old.id,0,{method:"DELETE",body:{confirm_recall:true}});
    await row(member,"Old loaded recall fixture").waitFor({state:"detached",timeout:10000});
    assert.equal(await member.locator(".message-row").count(),loadedCount);
    assert.equal(await member.getByText("Tin nhắn đã được thu hồi.",{exact:true}).count(),2);
    assert.deepEqual(errors,[]);
    await checkWidth(member);
  });
  console.log("CHAT RECALL UI "+passed+"/3 PASS");
}catch(e){console.error("CHAT RECALL UI FAILED",e.stack??e.message);process.exitCode=1}
finally{if(browser)await browser.close();child.kill("SIGTERM");await Promise.race([new Promise(r=>child.once("exit",r)),wait(2000)]);await rm(sandbox,{recursive:true,force:true});}
