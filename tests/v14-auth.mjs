// Chromium checks of built Auth UI against a wholly synthetic same-origin
// Supabase Auth HTTP fixture. No actual account, email, token or external call.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { resolve, join } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import express from "express";
import { chromium } from "playwright";

const app = express();
app.use(express.json());
let base;
const calls = [];
const fixtureEmail = "auth-ui@example.test";
const fixturePassword = "QA-local-12345!";
const fixtureId = "10000000-0000-4000-8000-000000000001";
const fixtureUser = () => ({
  id: fixtureId, email: fixtureEmail, aud: "authenticated", role: "authenticated",
  created_at: new Date().toISOString(), app_metadata: {provider:"email",providers:["email"]},
  user_metadata:{display_name:"QA Auth"},
});
app.get("/api/config", (_, res) => res.set("Cache-Control","no-store").json({
  supabaseUrl: base, anonKey:"local-fixture-public-key-only", demo:false,
  dataSource:"auth-fixture-only", geminiEnabled:false,pushEnabled:false,
  vapidPublicKey:null,attachmentEnabled:false,
}));
const fixture = (method,path,handler) => app[method](path,(req,res)=>{
  calls.push({method:method.toUpperCase(),path,body:req.body,query:req.query});
  handler(req,res);
});
fixture("post","/auth/v1/token",(_req,res)=>res.status(400).json({
  code:"invalid_credentials",msg:"Invalid login credentials",message:"Invalid login credentials",
}));
fixture("post","/auth/v1/signup",(_req,res)=>res.json({user:fixtureUser(),session:null}));
fixture("post","/auth/v1/recover",(_req,res)=>res.json({}));
fixture("get","/auth/v1/user",(_req,res)=>res.json(fixtureUser()));
fixture("put","/auth/v1/user",(_req,res)=>res.json(fixtureUser()));
// Recovery leaves Auth and then asks for business data; don't fake that data.
app.use("/api/v1", (_req,res)=>res.status(503).json({error:{message:"Auth-only QA fixture."}}));
app.use(express.static(resolve("dist"), {index:"index.html"}));
const server=createServer(app);
await new Promise(r=>server.listen(0,"127.0.0.1",r));
base="http://127.0.0.1:"+server.address().port;
const rows=[], pageErrors=[], unexpectedHosts=[];
let browser;
const result=(id,status,evidence)=>{rows.push({id,status,evidence}); console.log(status,id,evidence)};
const last=(method,path)=>calls.findLast(c=>c.method===method&&c.path===path);
const shot=async(page,name)=>{
  if(!process.env.QA_V14_AUTH_SCREENSHOTS)return;
  await mkdir(process.env.QA_V14_AUTH_SCREENSHOTS,{recursive:true});
  await page.screenshot({path:join(process.env.QA_V14_AUTH_SCREENSHOTS,name+".jpeg"),type:"jpeg",quality:82,fullPage:true});
};
const checkGeometry=async(page)=>{
  await page.locator(".auth-v14").waitFor();
  // A <picture> source switch is asynchronous after setViewportSize().
  // Do not decode the previous image and sample the new image before it has
  // loaded: wait for the correct candidate, then verify its decoded pixels.
  const expected=await page.evaluate(()=>matchMedia("(max-width: 760px)").matches
    ? "/foods/auth-kitchen-mobile.webp" : "/foods/auth-kitchen.webp");
  await page.waitForFunction(path=>{
    const img=document.querySelector(".auth-v14-hero-photo img");
    return img instanceof HTMLImageElement && new URL(img.currentSrc||img.src,location.href).pathname===path &&
      img.complete && img.naturalWidth>0;
  },expected,{timeout:15000});
  await page.locator(".auth-v14-hero-photo img").evaluate(img=>img.decode());
  const result=await page.evaluate(()=>({
    overflow:document.documentElement.scrollWidth-innerWidth,
    imgWidth:document.querySelector(".auth-v14-hero-photo img")?.naturalWidth,
    source:document.querySelector(".auth-v14-hero-photo img")?.currentSrc,
    formWidth:document.querySelector(".auth-v14-form")?.getBoundingClientRect().width,
    minField:[...document.querySelectorAll(".auth-v14-input")].every(e=>e.getBoundingClientRect().height>=44),
  }));
  assert.ok(result.overflow<=2,JSON.stringify(result));
  assert.ok(result.imgWidth>0 && new URL(result.source).pathname===expected, "Hero photo failed to decode expected responsive source: "+JSON.stringify({expected,...result}));
  assert.ok(result.formWidth<=await page.evaluate(()=>innerWidth));
  assert.ok(result.minField,"Auth input narrower than 44px touch target");
  return result;
};
try {
  const custom=process.env.CHROMIUM_EXECUTABLE;
  browser=await chromium.launch({headless:true,...(custom?{executablePath:custom,args:["--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--no-zygote","--single-process"]}:{})});
  const context=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:"block"});
  await context.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.origin!==base){unexpectedHosts.push(url.hostname);return route.abort();}
    return route.continue();
  });
  const page=await context.newPage();
  page.on("pageerror",e=>pageErrors.push(String(e.message)));
  page.setDefaultTimeout(15000);
  await page.goto(base);
  await page.getByRole("heading",{name:"Chào mừng trở lại",exact:true}).waitFor();
  assert.ok((await checkGeometry(page)).source.endsWith("/foods/auth-kitchen.webp"));
  await shot(page,"auth-login-desktop");
  await page.getByLabel("Email",{exact:true}).fill(fixtureEmail);
  await page.getByLabel("Mật khẩu",{exact:true}).fill(fixturePassword);
  await page.getByRole("button",{name:"Hiện mật khẩu",exact:true}).click();
  assert.equal(await page.getByLabel("Mật khẩu",{exact:true}).getAttribute("type"),"text");
  await page.getByRole("button",{name:"Ẩn mật khẩu",exact:true}).click();
  assert.equal(await page.getByLabel("Mật khẩu",{exact:true}).getAttribute("type"),"password");
  await page.getByRole("button",{name:"Đăng nhập",exact:true}).click();
  await page.getByRole("alert").getByText(/Email hoặc mật khẩu chưa đúng/).waitFor();
  assert.equal(last("POST","/auth/v1/token")?.body.email,fixtureEmail);
  assert.equal(last("POST","/auth/v1/token")?.body.password,fixturePassword);
  result("AUTH14-01","PASS","Login calls actual SDK with credentials to local fixture and displays Vietnamese localized error; password toggle masks/unmasks correctly.");

  await page.getByRole("button",{name:"Đăng ký ngay",exact:true}).click();
  await page.getByRole("heading",{name:"Tạo tài khoản",exact:true}).waitFor();
  assert.equal(await page.getByRole("alert").count(),0,"Previous mode error leaked");
  await page.getByLabel("Tên của bạn",{exact:true}).fill("QA Auth");
  await page.getByLabel("Email",{exact:true}).fill(fixtureEmail);
  await page.getByLabel("Mật khẩu",{exact:true}).fill(fixturePassword);
  await shot(page,"auth-signup-desktop");
  await page.getByRole("button",{name:"Đăng ký",exact:true}).click();
  await page.getByRole("status").getByText("Hãy kiểm tra email xác minh tài khoản.").waitFor();
  assert.equal(last("POST","/auth/v1/signup")?.body.data.display_name,"QA Auth");
  assert.equal(last("POST","/auth/v1/signup")?.query.redirect_to,base);
  await page.getByRole("heading",{name:"Chào mừng trở lại",exact:true}).waitFor();
  assert.equal(await page.getByLabel("Mật khẩu",{exact:true}).inputValue(),"");
  result("AUTH14-02","PASS","Signup submits email/password/display_name and correct same-origin email verification redirect. Returns to login with password cleared.");

  await page.getByRole("button",{name:"Quên mật khẩu?",exact:true}).click();
  await page.getByRole("heading",{name:"Quên mật khẩu?",exact:true}).waitFor();
  assert.equal(await page.getByLabel("Mật khẩu",{exact:true}).count(),0);
  await page.getByRole("button",{name:"Gửi liên kết đặt lại",exact:true}).click();
  await page.getByRole("status").getByText(/Nếu địa chỉ hợp lệ/).waitFor();
  assert.equal(last("POST","/auth/v1/recover")?.body.email,fixtureEmail);
  assert.equal(last("POST","/auth/v1/recover")?.query.redirect_to,base);
  result("AUTH14-03","PASS","Forgot-password calls correct SDK recovery endpoint/redirect and avoids account disclosure.");

  await page.getByRole("button",{name:"Quay lại đăng nhập",exact:true}).click();
  for (const width of [320,360,390,414,768,1024]) {
    await page.setViewportSize({width,height:width<=414?844:900});
    await page.waitForFunction((w)=>innerWidth===w,width);
    const geometry=await checkGeometry(page);
    if(width<=414)assert.ok(geometry.source.endsWith("/foods/auth-kitchen-mobile.webp"),geometry.source);
    if(width===390)await shot(page,"auth-login-mobile");
    await page.getByRole("button",{name:"Đăng ký ngay",exact:true}).click();
    await page.getByRole("heading",{name:"Tạo tài khoản",exact:true}).waitFor();
    await checkGeometry(page);
    if(width===390)await shot(page,"auth-signup-mobile");
    await page.getByRole("button",{name:"Quay lại đăng nhập",exact:true}).click();
  }
  result("AUTH14-04","PASS","Login and signup geometry, 44px inputs and responsive WebP photo at widths 320, 360, 390, 414, 768, 1024 CSS px.");
  await context.close();
  // Serverless Chromium in single-process mode cannot recreate a context.
  // Start a fresh browser for isolated recovery; normal CI also supports this.
  await browser.close().catch(()=>{});
  browser=await chromium.launch({headless:true,...(custom?{executablePath:custom,args:["--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--no-zygote","--single-process"]}:{})});

  // Fake recovery link follows the real SDK's implicit-grant parser. The
  // fixture token is synthetic and is never sent beyond this loopback server.
  const recoveryContext=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
  await recoveryContext.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.origin!==base){unexpectedHosts.push(url.hostname);return route.abort();}
    return route.continue();
  });
  const recoveryPage=await recoveryContext.newPage();
  recoveryPage.on("pageerror",e=>pageErrors.push(String(e.message)));
  const jwt=[{alg:"HS256",typ:"JWT"},{sub:fixtureId,exp:Math.floor(Date.now()/1000)+3600,role:"authenticated",aud:"authenticated"}].map(x=>Buffer.from(JSON.stringify(x)).toString("base64url")).join(".")+".fixture-signature";
  const hash=new URLSearchParams({access_token:jwt,refresh_token:"local-recovery-fixture",expires_in:"3600",token_type:"bearer",type:"recovery"});
  await recoveryPage.goto(base+"/#"+hash.toString());
  await recoveryPage.getByRole("heading",{name:"Mật khẩu mới",exact:true}).waitFor({timeout:15000});
  assert.equal(await recoveryPage.getByLabel("Email",{exact:true}).count(),0);
  await recoveryPage.getByLabel("Mật khẩu",{exact:true}).fill(fixturePassword);
  await recoveryPage.getByRole("button",{name:"Lưu mật khẩu",exact:true}).click();
  await recoveryPage.waitForFunction(()=>!document.querySelector(".auth-v14"));
  assert.equal(last("PUT","/auth/v1/user")?.body.password,fixturePassword);
  result("AUTH14-05","PASS","Synthetic recovery link enters password-only UI; PUT user password succeeds and exits recovery. No actual email was sent.");
  await recoveryContext.close();
  assert.deepEqual(pageErrors,[]);
  assert.deepEqual(unexpectedHosts,[]);
  result("AUTH14-06","PASS","No browser JS errors or external network dependencies.");
} catch(error) {
  result("AUTH14-FAIL","FAIL",String(error?.message??error).slice(0,1000));
  process.exitCode=1;
} finally {
  await browser?.close().catch(()=>{});
  await new Promise(r=>server.close(r));
  const summary={counts:{PASS:rows.filter(r=>r.status==="PASS").length,FAIL:rows.filter(r=>r.status==="FAIL").length},results:rows};
  if(process.env.QA_V14_AUTH_RESULTS)await writeFile(process.env.QA_V14_AUTH_RESULTS,JSON.stringify(summary,null,2));
  console.log("AUTH V14 UI SUMMARY",JSON.stringify(summary.counts));
}
