// Actual Chromium + built Bếp Nhà + isolated SQL/auth + stubbed public API.
// The public provider is separately exercised by the opt-in live smoke.
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import { createServer } from "node:http";
import { createApp } from "../server/app.mjs";
import { localDb } from "../server/db.mjs";
import { chromium } from "playwright";
const user={id:randomUUID(),email:"web-browser@example.test",token:"browser-fixture-"+randomUUID(),email_confirmed_at:new Date().toISOString(),user_metadata:{display_name:"Web Browser"}};
const db=await localDb({authUsers:[user]});
const sample={idMeal:"90001",strMeal:"Beef pho fixture",strArea:"Vietnamese",strCategory:"Beef",strIngredient1:"Beef",strMeasure1:"100 g",strIngredient2:"Rice noodles",strMeasure2:"200 g",strInstructions:"Prepare noodles and cook beef."};
let queries=[];
const cfg={host:"127.0.0.1",development:true,recipeWebEnabled:true,recipeWebFetch:async(url)=>{
 const u=new URL(url);assert.equal(u.origin,"https://www.themealdb.com");queries.push(u);return Response.json({meals:u.pathname.endsWith("/filter.php")?[{idMeal:sample.idMeal,strMeal:sample.strMeal}]:[sample]});
}};
const server=createServer(createApp({db,config:cfg,localUsers:[user]}));
await new Promise(r=>server.listen(0,"127.0.0.1",r));const base="http://127.0.0.1:"+server.address().port;
const custom=process.env.CHROMIUM_EXECUTABLE;
let browser;
try{
 browser=await chromium.launch({headless:true,...(custom?{executablePath:custom,args:["--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--no-zygote","--single-process"]}:{})});
 const context=await browser.newContext({viewport:{width:320,height:568},isMobile:true,hasTouch:true,serviceWorkers:"block"});
 const external=[];await context.route("**/*",route=>{if(new URL(route.request().url()).origin!==base){external.push(route.request().url());return route.abort()}return route.continue()});
 const page=await context.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));page.setDefaultTimeout(15000);
 await page.goto(base);await page.getByRole("button",{name:/web-browser@example\.test/}).tap();
 await page.getByRole("button",{name:"Trợ lý Bếp Nhà",exact:true}).tap();
 const dialog=page.getByRole("dialog",{name:"Trợ lý Bếp Nhà"}),input=dialog.getByRole("textbox",{name:"Hỏi trợ lý"}),send=dialog.getByRole("button",{name:"Gửi câu hỏi"});
 const source=dialog.getByRole("combobox",{name:"Nguồn gợi ý"});assert.equal(await source.inputValue(),"auto");
 await input.fill("bạn có thể gợi ý công thức các món mà không có nguyên liệu sẵn trong kho không");await send.tap();
 // role on labelled div varies; CSS selector is stable in the built app.
 await dialog.locator(".assistant-web-recipes").first().waitFor();
 assert.equal(await dialog.getByRole("link",{name:/Mở công thức gốc tại TheMealDB/}).first().getAttribute("href"),"https://www.themealdb.com/meal/90001");
 assert.equal(await dialog.locator(".assistant-recipes").count(),0);
 assert.equal(await dialog.getByText(/Kho đã kiểm tra/).count(),0);
 assert.ok(queries.some(u=>u.searchParams.get("a")==="Vietnamese"));
 console.log("PASS V17-WEB-UI-01 auto recognizes outside-pantry request; source cards, no pantry cards");
 await source.selectOption("web");await input.fill("Phở bò");await send.tap();
 await page.waitForFunction(()=>document.querySelectorAll(".assistant-web-recipes").length===2);
 assert.ok(queries.some(u=>u.searchParams.get("s")==="Beef pho"));
 await dialog.getByText("Xem nguyên liệu theo nguồn",{exact:true}).last().tap();
 await dialog.getByText("Rice noodles — 200 g",{exact:true}).last().waitFor();
 await dialog.getByRole("link",{name:/Mở công thức gốc tại TheMealDB/}).last().scrollIntoViewIfNeeded();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
 assert.equal(external.length,0);assert.deepEqual(errors,[]);
 console.log("PASS V17-WEB-UI-02 manual Internet mode, verified recipe source, ingredient details and 320px layout");
}finally{await browser?.close();await new Promise(r=>server.close(r));await db.close()}
