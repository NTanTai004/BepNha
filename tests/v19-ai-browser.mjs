// Actual built app through Chromium with scoped synthetic SQL and model response fixture.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {createApp} from '../server/app.mjs';
import {localDb} from '../server/db.mjs';
import {chromium} from 'playwright';
const user={id:randomUUID(),email:'v19-browser@example.test',token:'v19-fixture-'+randomUUID(),email_confirmed_at:new Date().toISOString(),user_metadata:{display_name:'V19 UI'}};
const model='qwen3:4b-instruct',db=await localDb({authUsers:[user]});
const draft=(name,ingredients)=>({name,cook_minutes:20,ingredients,steps:['Sơ chế '+ingredients.map(x=>x.replace(/^\d+\s+(?:g|ml)\s+/, '')).join(', ')+'.','Đun nước và nấu đến chín.']});
const recipes=[draft('Canh chua cà chua',['200 g Cà chua','500 ml Nước']),draft('Canh rau củ',['150 g Cà rốt','500 ml Nước']),draft('Canh gà gừng',['200 g Thịt gà','10 g Gừng','500 ml Nước'])];
const config={host:'127.0.0.1',development:true,ollamaLocalEnabled:true,ollamaNoCloud:true,ollamaModel:model,recipeWebEnabled:true,recipeWebFetch:()=>assert.fail('must not call public API'),ollamaFetch:async(url,options)=>{
 if(url.endsWith('/api/tags'))return Response.json({models:[{name:model,model,digest:'a'.repeat(64),size:2500000000,details:{format:'gguf'}}]});
 const payload=JSON.parse(options.body);assert(payload.format.properties.recipes);
 const fresh=[draft('Canh bí đỏ',['200 g Bí đỏ','500 ml Nước']),draft('Canh khoai tây',['200 g Khoai tây','500 ml Nước']),draft('Gà hấp gừng',['250 g Thịt gà','10 g Gừng'])];
 const msg=payload.messages.at(-1).content,ctx=JSON.parse(msg.slice(msg.indexOf('\n')+1)),chosen=ctx.required_names?.length===1?recipes.filter(r=>r.name.toLowerCase().startsWith(ctx.required_names[0].toLowerCase())):msg.includes('giúp tôi tìm các công thức mới')?fresh:recipes;
 return Response.json({model,done:true,message:{role:'assistant',content:JSON.stringify({recipes:chosen})}});
}};
const server=createServer(createApp({db,config,localUsers:[user]}));await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
let browser;
try{
 const api=async(path,body,method=body===undefined?'GET':'POST')=>{const r=await fetch(base+'/api/v1'+path,{method,headers:{Authorization:'Bearer '+user.token,'Content-Type':'application/json','Idempotency-Key':randomUUID()},...(body===undefined?{}:{body:JSON.stringify(body)})});const data=await r.json();assert(r.ok,JSON.stringify(data));return data};
 await api('/me');const p='/spaces/'+(await api('/spaces')).find(s=>s.kind==='personal').id,cat=await api(p+'/catalog');
 const beforeR=await api(p+'/recipes'),beforeStock=await api(p+'/inventory');
 const executablePath=process.env.CHROMIUM_EXECUTABLE;
 browser=await chromium.launch({headless:true,...(executablePath?{executablePath,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote','--single-process']}: {})});
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});let errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(30000);
 await page.goto(base);await page.getByRole('button',{name:/v19-browser@example\.test/}).tap();await page.getByRole('button',{name:'Trợ lý Bếp Nhà',exact:true}).tap();
 const dialog=page.getByRole('dialog',{name:'Trợ lý Bếp Nhà'}),input=dialog.getByRole('textbox',{name:'Hỏi trợ lý'}),send=dialog.getByRole('button',{name:'Gửi câu hỏi'});
 for(const [i,q] of ['xin chào, giúp tôi tìm 3 công thức mới liên quan đến món canh và lập công thức cho tôi','canh chua, canh rau củ, canh gà','giúp tôi tìm các công thức mới'].entries()){
  await input.fill(q);await send.tap();await page.waitForFunction(n=>document.querySelectorAll('[aria-label="Bản nháp công thức AI"]').length===n,(i+1)*3);
  assert.equal(await dialog.locator('.assistant-recipes').count(),0);
 }
 assert.equal(await dialog.getByLabel('Bản nháp công thức AI').count(),9);
 assert.equal(await dialog.locator('.assistant-check-details[open]').count(),0);
 const latest=dialog.getByLabel('Bản nháp công thức AI').nth(7);
 assert.match(await latest.innerText(),/Canh khoai tây/);
 await latest.getByText('Xem cách làm').tap();assert.match(await latest.innerText(),/Đun nước và nấu/);
 await latest.getByRole('button',{name:'Kiểm tra và lưu công thức'}).tap();
 const review=page.getByRole('dialog',{name:'Kiểm tra bản nháp công thức AI'});await review.getByLabel('Tên món',{exact:true}).waitFor();
 assert.equal(await review.getByLabel('Tên món',{exact:true}).inputValue(),'Canh khoai tây');
 assert.equal(await review.getByLabel('Khẩu phần gốc',{exact:true}).inputValue(),'2');
 assert.deepEqual(await api(p+'/recipes'),beforeR);assert.deepEqual(await api(p+'/inventory'),beforeStock);
 assert.equal(await review.getByLabel('Tên thực phẩm mới',{exact:true}).inputValue(),'Khoai tây');
 assert.equal(await review.getByLabel('Đơn vị cơ sở thực phẩm mới',{exact:true}).inputValue(),cat.units.find(u=>u.symbol==='g').id);
 assert.deepEqual(await api(p+'/catalog'),cat,'preview never creates catalog food');
 await review.getByRole('button',{name:'Lưu công thức',exact:true}).tap();
 await review.waitFor({state:'hidden'});
 const saved=(await api(p+'/recipes')).find(r=>r.name==='Canh khoai tây'&&!beforeR.some(b=>b.id===r.id));assert(saved);
 const newCat=await api(p+'/catalog'),potato=newCat.foods.find(f=>f.name==='Khoai tây');assert(potato);
 const detail=await api(p+'/recipes/'+saved.id);assert(detail.ingredients.some(i=>i.food_id===potato.id&&Number(i.quantity_base)===200));
 assert.deepEqual(await api(p+'/inventory'),beforeStock,'saving recipe must not stock food');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));assert.deepEqual(errors,[]);
 console.log('PASS V110.1-UI: new ingredient prefilled on mobile, saved with exact quantity, stock unchanged');
 console.log('PASS V19-UI-01 three consecutive user prompts, 9 individual drafts, no unrelated pantry cards; mobile review does not auto-save');
}finally{await browser?.close();await new Promise(r=>server.close(r));await db.close()}
