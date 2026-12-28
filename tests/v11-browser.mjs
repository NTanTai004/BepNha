// Chromium acceptance through built UI and standalone local PGlite demo.
// npm run build; npx playwright install chromium; node tests/v11-browser.mjs
// Optional QA_V11_UI_RESULTS and QA_V11_UI_SCREENSHOTS (synthetic data only).
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {mkdtemp,symlink,rm,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const rows=[], errors=[], sleep=ms=>new Promise(r=>setTimeout(r,ms));
const cwd=await mkdtemp(join(tmpdir(),'bepnha-v11-browser-'));
await symlink(resolve('database'),join(cwd,'database'),'dir');await symlink(resolve('dist'),join(cwd,'dist'),'dir');
const probe=createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));const base='http://127.0.0.1:'+port;
const child=spawn(process.execPath,[resolve('server/index.mjs')],{cwd,env:{...process.env,BEPNHA_LOCAL_DEMO:'1',NODE_ENV:'development',HOST:'127.0.0.1',PORT:String(port),DATABASE_URL:'',SUPABASE_URL:'',SUPABASE_ANON_KEY:'',SUPABASE_PUBLISHABLE_KEY:'',SUPABASE_STORAGE_SERVICE_KEY:'',GEMINI_API_KEY:'',VAPID_PRIVATE_KEY:'',VAPID_PUBLIC_KEY:''},stdio:['ignore','pipe','pipe']});
let logs='',browser,page,users,scope,recipes;child.stdout.on('data',d=>logs+=d);child.stderr.on('data',d=>logs+=d);
const record=(id,title,status,evidence)=>{rows.push({id,title,status,...(evidence?{evidence}:{})});console.log(status,id,title,evidence??'')};
const shot=async(name)=>{if(process.env.QA_V11_UI_SCREENSHOTS&&page){await mkdir(process.env.QA_V11_UI_SCREENSHOTS,{recursive:true});await page.screenshot({path:join(process.env.QA_V11_UI_SCREENSHOTS,name+'.jpeg'),type:'jpeg',quality:82});}};
const dialog=()=>page.getByRole('dialog');
const btn=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
const close=async()=>{if(await dialog().count())await dialog().getByRole('button',{name:'Đóng',exact:true}).click();};
const nav=async(name,mobile=false)=>{await page.locator(mobile?'.mobile-nav':'.sidebar nav').getByRole('button',{name,exact:true}).click();await page.locator('.page-heading h1').waitFor({timeout:20000});};
const api=async(path)=>{const r=await fetch(base+'/api/v1'+path,{headers:{Authorization:'Bearer '+users[0].token},signal:AbortSignal.timeout(30000)});assert.equal(r.status,200);return r.json()};
const group=async(id,title,fn)=>{try{record(id,title,'PASS',await fn());}catch(e){record(id,title,'FAIL',String(e?.message??e).replace(/http:\/\/127\.0\.0\.1:\d+/g,'http://localhost:{port}').slice(0,700));await shot(id+'-fail').catch(()=>{});await close().catch(()=>{});}};
const geometry=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2);
const visibleCard=name=>page.locator('.recipe-card').filter({has:page.getByRole('heading',{name,exact:true})}).first();
const recipeRoundTrip=async(recipe,{mobile=false,slot='lunch'}={})=>{
 await nav(mobile?'Món ngon':'Gợi ý món',mobile);
 const card=visibleCard(recipe.name);await card.waitFor({timeout:20000});
 await btn('Xem công thức',card).click();
 await dialog().getByRole('heading',{name:/Nguyên liệu/}).waitFor({timeout:20000});
 await dialog().getByRole('heading',{name:'Cách thực hiện',exact:true}).waitFor();
 assert.ok(await dialog().locator('ol.steps li').count(),'starter recipe has no rendered instruction');
 assert.ok(await geometry(),'recipe dialog overflows viewport');
 await shot(mobile?'mobile-seed-detail':'desktop-seed-detail');
 await close();
 await btn('Lên món',card).click();await dialog().getByLabel('Bữa',{exact:true}).selectOption(slot);
 await dialog().getByLabel('Số phần',{exact:true}).fill('2');
 const before=(await api(scope+'/inventory')).summary;
 await btn('Lưu bữa ăn',dialog()).click();await dialog().waitFor({state:'hidden',timeout:20000});
 const entry=(await api(scope+'/meal-plans')).entries.find(x=>x.recipe_id===recipe.id&&x.slot===slot);assert.ok(entry,'recipe not applied to plan');
 assert.equal(Number(entry.servings),2);const ingredients=await api(scope+'/meal-entries/'+entry.id+'/ingredients');assert.ok(ingredients.length);assert.ok(ingredients.every(i=>Number(i.planned_qty_base)>0));
 assert.deepEqual((await api(scope+'/inventory')).summary,before,'scheduling has changed inventory');
 await nav('Thực đơn',mobile);await page.getByText(recipe.name,{exact:true}).first().waitFor({timeout:20000});
 assert.ok(await geometry(),'meal plan overflows viewport');
 await shot(mobile?'mobile-seed-plan':'desktop-seed-plan');
 return 'Mở công thức thật từ UI, đọc nguyên liệu và bước nấu; lưu vào SQL và kiểm tra snapshot, không trừ kho.';
};
try{
 let ready=false;for(let i=0;i<900;i++){if(child.exitCode!==null)break;try{if((await fetch(base+'/api/health')).ok){ready=true;break}}catch{}await sleep(200)}assert.ok(ready,'local server did not start: '+logs.slice(-300));
 users=(await(await fetch(base+'/api/config')).json()).demoUsers;
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage']}: {})});
 page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1});page.setDefaultTimeout(20000);
 page.on('pageerror',e=>errors.push(String(e.message)));
 page.on('dialog',d=>d.accept().catch(()=>{}));
 await page.goto(base);await page.getByRole('button',{name:/Chủ bếp.*demo1@example\.test/}).click();await page.locator('.page-heading h1').waitFor();
 const personal=(await api('/spaces')).find(s=>s.kind==='personal');assert.ok(personal);scope='/spaces/'+personal.id;
 recipes=await api(scope+'/recipes');assert.ok(recipes.length>=2,'need 2 usable starter recipes');
 const valid=recipes.filter(r=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(r.id));
 const usable=valid.length>=2?valid:recipes;
 await group('V11-UI-01','Desktop 1440×900 corrected starter recipe opens and applies to meal plan',()=>recipeRoundTrip(usable[0]));
 await group('V11-UI-02','Mobile 390×844 corrected starter recipe opens and applies to meal plan',async()=>{await page.setViewportSize({width:390,height:844});return recipeRoundTrip(usable[1],{mobile:true,slot:'dinner'})});
 await group('V11-UI-03','Quick intake default, custom food creation and private image shown in actual card',async()=>{
  await page.setViewportSize({width:1440,height:900});
  const catalog=await api(scope+'/catalog');
  await page.locator('.desktop-add').click();await dialog().getByRole('heading',{name:'Nhập nhanh thực phẩm',exact:true}).waitFor();await dialog().locator('.line-editor').first().waitFor();
  for(const name of ['Nhập thủ công','Chụp hóa đơn','Quét mã vạch / nhãn','Chụp thực phẩm'])assert.equal(await dialog().getByRole('button',{name,exact:true}).count(),0,'retired mode unexpectedly shown: '+name);
  await dialog().getByLabel('Tìm thực phẩm dòng 1').fill('QA Bột thử');
  await dialog().getByRole('button',{name:/Thêm tên mới:/}).click();
  await dialog().getByLabel('Tên thực phẩm mới').fill('QA Bột thử');
  await dialog().locator('input[type=file][aria-label="Ảnh thực phẩm"]').setInputFiles(resolve('tests/fixtures/synthetic-barcode.png'));
  await dialog().getByAltText('Xem trước ảnh thực phẩm',{exact:true}).waitFor();
  await btn('Thêm và chọn thực phẩm',dialog()).click();
  await dialog().getByLabel('Số lượng',{exact:true}).first().fill('100');
  await btn('Xác nhận nhập kho',dialog()).click();await dialog().waitFor({state:'hidden',timeout:20000});
  const nextCatalog=await api(scope+'/catalog');const custom=nextCatalog.foods.find(f=>f.name==='QA Bột thử');assert.ok(custom);assert.equal(nextCatalog.foods.length,catalog.foods.length+1);assert.equal(custom.has_image,true);
  const stock=(await api(scope+'/inventory')).summary.find(x=>x.food_id===custom.id);assert.equal(Number(stock.total_qty),100);
  await nav('Tủ thực phẩm');await page.getByRole('textbox',{name:'Tìm thực phẩm'}).fill('QA Bột thử');const card=page.locator('.food-card').filter({hasText:'QA Bột thử'});await card.waitFor();
  const img=card.getByAltText('QA Bột thử',{exact:true});
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('.food-card img')).some(x=>x.alt==='QA Bột thử'&&x.src.startsWith('data:image/png;base64,')));
  assert.ok((await img.getAttribute('src')).startsWith('data:image/png;base64,'));
  await shot('desktop-private-food-image');return 'Ảnh PNG fixture hiển thị đúng, 100 đơn vị cơ sở đã xác nhận; scanner chưa đạt không xuất hiện.';
 });
 await group('V11-UI-04','Paste recipe text, edit structured quantities, then save and apply',async()=>{
  await nav('Gợi ý món');
  const before=await api(scope+'/recipes');
  await btn('Công thức riêng').click(); await dialog().getByRole('heading',{name:'Tạo công thức của bạn',exact:true}).waitFor();
  await btn('Dán văn bản',dialog()).click();
  await dialog().getByLabel('Văn bản công thức (có thể sửa)').fill('Cơm trứng QA\nKhẩu phần: 2\nThời gian: 20 phút\nNguyên liệu:\n200 g Gạo trắng\n2 quả Trứng gà\nCách làm:\n1. Nấu cơm.\n2. Luộc trứng.');
  await btn('Tạo bản nháp từ nguồn',dialog()).click();
  await dialog().getByLabel('Tên món',{exact:true}).waitFor();
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('input')).some(e=>e.value==='Cơm trứng QA'),null,{timeout:20000});
  assert.equal((await api(scope+'/recipes')).length,before.length,'import draft persisted prematurely');
  assert.ok(await dialog().getByLabel('Thực phẩm',{exact:true}).count()>=2);
  await dialog().getByLabel('Tên món',{exact:true}).fill('QA Công thức đã sửa');
  await btn('Lưu và lên món',dialog()).click();
  await dialog().getByLabel('Bữa',{exact:true}).waitFor({timeout:20000});
  const liveRecipe=(await api(scope+'/recipes')).find(r=>r.name==='QA Công thức đã sửa');assert.ok(liveRecipe);
  await dialog().getByLabel('Bữa',{exact:true}).selectOption('breakfast');
  await btn('Lưu bữa ăn',dialog()).click();await dialog().waitFor({state:'hidden',timeout:20000});
  assert.ok((await api(scope+'/meal-plans')).entries.some(e=>e.recipe_id===liveRecipe.id));
  return 'Văn bản nhập thành nháp 2+ nguyên liệu; sửa tên và lưu/apply bằng UI, SQL không có draft trước khi lưu.';
 });
 await group('V11-UI-05','Actual browser OCR for recipe photo produces editable text rather than automatic write',async()=>{
  await nav('Gợi ý món');const before=await api(scope+'/recipes');
  await btn('Công thức riêng').click();await btn('Ảnh công thức (OCR)',dialog()).click();
  await dialog().getByLabel('Chọn ảnh chụp công thức').setInputFiles(resolve('tests/fixtures/v11-recipe.png'));
  await dialog().getByText(/Đã đọc ảnh/).waitFor({timeout:120000});
  const field=dialog().getByLabel('Văn bản công thức (có thể sửa)');await field.waitFor();
  const recognized=await field.inputValue();assert.match(recognized,/200\s*g/i);assert.match(recognized,/2\s+(quả|qua)/i);
  await shot('desktop-recipe-ocr');
  // OCR is editable and uncertain; user can correct it before parsing or cancel.
  await field.fill('Cơm trứng thử OCR\nKhẩu phần: 2\nThời gian: 20 phút\nNguyên liệu:\n200 g Gạo trắng\n2 quả Trứng gà\nCách làm:\n1. Nấu cơm.\n2. Luộc trứng.');
  await btn('Tạo bản nháp từ nguồn',dialog()).click();
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('input')).some(e=>e.value==='Cơm trứng thử OCR'),null,{timeout:20000});
  assert.ok(await dialog().getByLabel('Thực phẩm',{exact:true}).count()>=2);await close();assert.deepEqual(await api(scope+'/recipes'),before);
  return 'OCR Tesseract xử lý ảnh tổng hợp thật, đọc 200g và 2 quả. Nháp sửa/hủy không ghi SQL. Không suy rộng độ chính xác thiết bị thật.';
 });
 await group('V11-UI-06','Multi-select ingredients, save/edit/delete in own recipe library',async()=>{
  await nav('Gợi ý món');await btn('Công thức riêng').click();
  await dialog().getByText('Chọn nhiều nguyên liệu cùng lúc',{exact:true}).click();
  await dialog().getByRole('checkbox',{name:'Gạo trắng',exact:true}).check();
  await dialog().getByRole('checkbox',{name:'Cà rốt',exact:true}).check();
  await btn('Thêm 2 nguyên liệu đã chọn',dialog()).click();assert.equal(await dialog().getByLabel('Thực phẩm',{exact:true}).count(),2);
  await dialog().getByLabel('Tên món',{exact:true}).fill('QA nhiều nguyên liệu');
  await dialog().getByLabel('Khẩu phần gốc',{exact:true}).fill('2');
  await dialog().getByLabel('Thời gian (phút)',{exact:true}).fill('20');
  for(const input of await dialog().getByLabel('Lượng theo đơn vị cơ sở g',{exact:true}).all())await input.fill('25');
  await dialog().getByLabel('Mỗi bước nấu trên một dòng',{exact:true}).fill('Nấu gạo\nThêm cà rốt');
  await btn('Lưu công thức',dialog()).click();await dialog().waitFor({state:'hidden',timeout:20000});
  const created=(await api(scope+'/recipes')).find(r=>r.name==='QA nhiều nguyên liệu');assert.ok(created);
  assert.equal((await api(scope+'/recipes/'+created.id)).ingredients.length,2);
  const own=()=>page.locator('.simple-row').filter({hasText:'QA nhiều nguyên liệu'}).getByRole('button',{name:'Xem / sửa',exact:true});
  await own().first().click();
  await btn('Sửa công thức',dialog()).click();await dialog().getByLabel('Tên món',{exact:true}).fill('QA nhiều nguyên liệu đã sửa');
  await btn('Lưu công thức',dialog()).click();await dialog().waitFor({state:'hidden',timeout:20000});
  assert.equal((await api(scope+'/recipes/'+created.id)).recipe.name,'QA nhiều nguyên liệu đã sửa');
  await own().first().click();await btn('Xóa công thức',dialog()).click();await btn('Xác nhận xóa',dialog()).click();await dialog().waitFor({state:'hidden',timeout:20000});
  assert.ok(!(await api(scope+'/recipes')).some(r=>r.id===created.id));
  return 'Chọn đồng thời 2 nguyên liệu bằng checkbox; lưu, sửa tên, xác nhận xóa; trạng thái SQL phản ánh đúng.';
 });
 await group('V11-UI-07','Select multiple preference foods across search filters; save once',async()=>{
  await nav('Cài đặt');
  const prefs=page.getByRole('group',{name:/Thực phẩm \(/});
  await prefs.getByRole('checkbox',{name:'Gạo trắng',exact:true}).check();
  await page.getByLabel('Tìm thực phẩm cho khẩu vị',{exact:true}).fill('Cà rốt');
  await prefs.getByRole('checkbox',{name:'Cà rốt',exact:true}).check();
  await page.getByText('Thực phẩm (2 đã chọn)',{exact:true}).waitFor();
  await page.getByLabel('Sở thích',{exact:true}).selectOption('like');await btn('Lưu khẩu vị').click();
  let saved=[];for(let i=0;i<25;i++){saved=await api('/me/food-preferences');if(saved.filter(x=>x.preference==='like').length>=2)break;await sleep(200);}
  assert.ok(saved.some(x=>x.name==='Gạo trắng'&&x.preference==='like'));assert.ok(saved.some(x=>x.name==='Cà rốt'&&x.preference==='like'));
  return 'Tìm kiếm không làm mất lựa chọn trước đó; một lần lưu cập nhật cả hai khẩu vị.';
 });
 await group('V12-UI-01','Persistent dietary groups in Settings and shared recipe ranking with review notice',async()=>{
  await nav('Cài đặt');
  const prefs=page.getByRole('group',{name:'Nhóm cần tránh đã lưu',exact:true});
  await prefs.getByRole('checkbox',{name:/Kiêng cá và chế phẩm/}).check();
  await prefs.getByRole('checkbox',{name:/Không ăn cay/}).check();
  await btn('Lưu nhóm cần tránh').click();
  for(let i=0;i<25;i++){if((await api('/me')).preferences.dietary_groups?.length===2)break;await sleep(200)}
  assert.deepEqual((await api('/me')).preferences.dietary_groups,['fish','spicy']);
  await nav('Gợi ý món');await page.getByText('Điều kiện đã áp dụng',{exact:true}).waitFor();
  assert.ok(await page.getByText('Kiêng cá và chế phẩm từ cá',{exact:true}).count()>=1);
  await shot('v12-dietary-profile');
  await nav('Cài đặt');await prefs.getByRole('checkbox',{name:/Kiêng cá và chế phẩm/}).uncheck();await prefs.getByRole('checkbox',{name:/Không ăn cay/}).uncheck();
  await btn('Lưu nhóm cần tránh').click();
  for(let i=0;i<25;i++){if((await api('/me')).preferences.dietary_groups?.length===0)break;await sleep(200)}
  assert.deepEqual((await api('/me')).preferences.dietary_groups,[]);
 });
 await group('V12-UI-02','Chat detects groups, allows edit before submitting, displays actual used rules without changing profile',async()=>{
  await page.getByRole('button',{name:'Trợ lý Bếp Nhà',exact:true}).click();
  const textbox=dialog().getByRole('textbox',{name:'Hỏi trợ lý'});await textbox.fill('Hôm nay nấu cho 3 người, không cá, không cay, dưới 30 phút');
  const picker=dialog().getByRole('group',{name:'Điều kiện kiêng của lượt hỏi này'});
  const fish=picker.getByRole('checkbox',{name:/Kiêng cá và chế phẩm/}),spicy=picker.getByRole('checkbox',{name:/Không ăn cay/});
  assert.ok(await fish.isChecked());assert.ok(await spicy.isChecked());
  await spicy.uncheck();assert.ok(!await spicy.isChecked());await spicy.check();
  assert.equal(await dialog().getByLabel('Số phần',{exact:true}).inputValue(),'3');assert.equal(await dialog().getByLabel('Thời gian tối đa (phút)',{exact:true}).inputValue(),'30');
  await shot('v12-chat-edited-restrictions');
  await dialog().getByRole('button',{name:'Gửi câu hỏi'}).click();
  await dialog().getByText('Điều kiện đã áp dụng',{exact:true}).waitFor({timeout:20000});
  assert.ok(await dialog().getByText('Kiêng cá và chế phẩm từ cá',{exact:true}).count()>=1);
  assert.deepEqual((await api('/me')).preferences.dietary_groups,[]);
  await shot('v12-chat-response');
  await close();
 });
 await group('V11-UI-08','Client runtime and no horizontal overflow',async()=>{assert.deepEqual(errors,[]);assert.ok(await geometry());});
}catch(e){record('V11-UI-INIT','Khởi tạo Chromium','FAIL',String(e?.message??e).slice(0,600));}
finally{await browser?.close().catch(()=>{});child.kill('SIGTERM');if(child.exitCode===null)await Promise.race([new Promise(r=>child.once('exit',r)),sleep(3000)]);await rm(cwd,{recursive:true,force:true});const counts=Object.fromEntries(['PASS','FAIL'].map(s=>[s,rows.filter(r=>r.status===s).length]));console.log('V11 UI SUMMARY',JSON.stringify(counts));if(process.env.QA_V11_UI_RESULTS)await writeFile(process.env.QA_V11_UI_RESULTS,JSON.stringify({counts,results:rows},null,2));if(counts.FAIL)process.exitCode=1;}
