// Real Chromium responsive regression against an isolated local PGlite app.
// Run after npm run build: node tests/v14-mobile.mjs
// Optional CHROMIUM_EXECUTABLE, QA_V14_MOBILE_RESULTS, QA_V14_MOBILE_SCREENSHOTS.
// Only synthetic fixture accounts and data; login/signup views use a fake config
// without issuing arbitrary registration or sending any email.
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {mkdtemp,symlink,rm,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const records=[], errors=[], sleep=ms=>new Promise(r=>setTimeout(r,ms));
const cwd=await mkdtemp(join(tmpdir(),'bepnha-v14-mobile-'));
await symlink(resolve('database'),join(cwd,'database'),'dir');
await symlink(resolve('dist'),join(cwd,'dist'),'dir');
const probe=createServer();
await new Promise(r=>probe.listen(0,'127.0.0.1',r));
const port=probe.address().port;
await new Promise(r=>probe.close(r));
const base='http://127.0.0.1:'+port;
const env={...process.env,BEPNHA_LOCAL_DEMO:'1',NODE_ENV:'development',HOST:'127.0.0.1',PORT:String(port),DATABASE_URL:'',DATABASE_CA_FILE:'',SUPABASE_URL:'',SUPABASE_ANON_KEY:'',SUPABASE_PUBLISHABLE_KEY:'',SUPABASE_STORAGE_SERVICE_KEY:'',GEMINI_API_KEY:'',GEMINI_TEST_MODE:'0',VAPID_PRIVATE_KEY:'',VAPID_PUBLIC_KEY:''};
const child=spawn(process.execPath,[resolve('server/index.mjs')],{cwd,env,stdio:['ignore','pipe','pipe']});
let logs='', browser, page, authPage, demo, scope;
child.stdout.on('data',d=>logs+=d);child.stderr.on('data',d=>logs+=d);
const report=(id,status,evidence)=>{records.push({id,status,evidence});console.log(status,id,evidence??'');};
const screenshot=async(name,p=page)=>{
  if(!process.env.QA_V14_MOBILE_SCREENSHOTS||!p)return;
  await mkdir(process.env.QA_V14_MOBILE_SCREENSHOTS,{recursive:true});
  await p.screenshot({path:join(process.env.QA_V14_MOBILE_SCREENSHOTS,name+'.jpeg'),type:'jpeg',quality:78});
};
const group=async(id,fn,p=()=>page)=>{
  try{report(id,'PASS',await fn());}
  catch(e){report(id,'FAIL',String(e?.message??e).replaceAll(base,'http://localhost:{port}').slice(0,1000));await screenshot(id+'-fail',p()).catch(()=>{});if(page){await page.keyboard.press('Escape').catch(()=>{});}}
};
const btn=(name,root=page)=>root.getByRole('button',{name,exact:true});
const dialog=()=>page.getByRole('dialog').last();
const close=async()=>{if(await page.getByRole('dialog').count())await dialog().getByRole('button',{name:'Đóng',exact:true}).click();};
const api=async(path,opts={})=>{
  const r=await fetch(base+'/api/v1'+path,{...opts,headers:{Authorization:'Bearer '+demo[0].token,...opts.headers},signal:AbortSignal.timeout(30000)});
  assert.equal(r.status,200, path+' HTTP '+r.status);return r.json();
};
const stock=async()=>Number((await api(scope+'/inventory')).summary.find(x=>x.food_name==='Gạo trắng')?.total_qty??0);
const areas=[
 ['Trang chủ','Trang chủ'],['Tủ thực phẩm','Tủ đồ'],['Gợi ý món','Món ngon'],['Thực đơn','Thực đơn'],
 ['Mua sắm',null],['Chat gia đình',null],['Thống kê',null],['Cài đặt',null]
];
const nav=async(name)=>{
  await close();
  if(await page.locator('.mobile-nav').isVisible()){
    const navName=areas.find(a=>a[0]===name)?.[1];
    if(navName) await btn(navName,page.locator('.mobile-nav')).tap();
    else {
      await btn('Thêm',page.locator('.mobile-nav')).tap();
      await btn(name,dialog()).tap();
      await dialog().waitFor({state:'hidden'});
    }
  }else await btn(name,page.locator('.sidebar nav')).click();
  const heading=page.locator('.page-heading h1');
  await heading.waitFor({timeout:20000});
  await page.waitForFunction(expected=>{
    const text=document.querySelector('.page-heading h1')?.textContent?.trim()??'';
    return expected==='Trang chủ'?text.startsWith('Chào'):text===expected;
  },name);
  await page.waitForFunction(()=>![...document.querySelectorAll('main.content .loading')].some(e=>e.getClientRects().length),null,{timeout:20000});
};
const checkWidth=async(label,p=page)=>{
  const info=await p.evaluate(()=>{
    const vw=document.documentElement.clientWidth, scrollWidth=Math.max(document.documentElement.scrollWidth,document.body.scrollWidth);
    const modal=[...document.querySelectorAll('[role="dialog"]')].at(-1);
    const r=modal?.getBoundingClientRect();
    return {vw,scrollWidth,modalLeft:r?.left,modalRight:r?.right,modalTop:r?.top,modalBottom:r?.bottom,vh:innerHeight,
      overflow:[...document.querySelectorAll('body *')].filter(e=>{
        const b=e.getBoundingClientRect(),style=getComputedStyle(e);
        // Horizontal scrolling inside calendar and filter rows is intentional.
        return b.width>0&&b.right>vw+3&&style.position!=='absolute'&&!e.closest('.week-grid,.filter-pills,[data-horizontal-scroll]');
      }).slice(0,6).map(e=>[e.tagName,String(e.className).slice(0,80),Math.round(e.getBoundingClientRect().right)])};
  });
  assert.ok(info.scrollWidth<=info.vw+2,label+' overflow: '+JSON.stringify(info));
  if(info.modalLeft!==undefined)assert.ok(info.modalLeft>=-2&&info.modalRight<=info.vw+2&&info.modalTop>=-2&&info.modalBottom<=info.vh+2,label+' modal clipped: '+JSON.stringify(info));
};
const minTap=async(locator,label,min=44)=>{
  const rect=await locator.boundingBox();assert.ok(rect&&rect.width>=min-1&&rect.height>=min-1,label+' target '+JSON.stringify(rect)+' below '+min+'px');
};
const font=async(locator,label)=>{
  assert.ok(await locator.evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=16),label+' font <16px (possible iOS input focus zoom)');
};
const openIntake=async()=>{
  await close();
  if(await page.locator('.fab-add').isVisible())await page.locator('.fab-add').tap();
  else await page.locator('.desktop-add').click();
  await dialog().locator('.line-editor').first().waitFor();
};
const setSize=async(w,h,p=page)=>{await p.setViewportSize({width:w,height:h});await sleep(70);};
try {
  let ready=false;
  for(let i=0;i<450;i++){if(child.exitCode!==null)break;try{if((await fetch(base+'/api/health')).ok){ready=true;break}}catch{}await sleep(200);}
  assert.ok(ready,'local fixture did not start: '+logs.slice(-300));
  demo=(await(await fetch(base+'/api/config')).json()).demoUsers;
  const custom=process.env.CHROMIUM_EXECUTABLE;
  browser=await chromium.launch({headless:true,...(custom?{executablePath:custom,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote','--single-process']}: {})});
  // Single context also works with headless serverless Chromium's limits.
  const context=await browser.newContext({viewport:{width:390,height:844},screen:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  authPage=await context.newPage();
  authPage.on('pageerror',e=>errors.push('auth:'+e.message));
  const config=(await(await fetch(base+'/api/config')).json());
  await authPage.route('**/api/config',route=>route.fulfill({json:{...config,demo:false,demoUsers:[],supabaseUrl:'https://auth-fixture.example.test',anonKey:'sb_publishable_fixture_safe_nonsecret'}}));
  await authPage.route('https://auth-fixture.example.test/**',route=>route.abort());
  for(const [w,h] of [[320,568],[390,844],[844,390]]){
    await group('MOBILE-AUTH-'+w,async()=>{
      await setSize(w,h,authPage);
      await authPage.goto(base);
      await authPage.getByRole('button',{name:'Đăng nhập',exact:true}).waitFor();
      await checkWidth('login',authPage);
      await font(authPage.getByLabel('Email',{exact:true}),'email');
      await font(authPage.getByLabel('Mật khẩu',{exact:true}),'password');
      await screenshot('auth-login-'+w,authPage);
      await authPage.getByRole('button',{name:'Đăng ký ngay',exact:true}).tap();
      await authPage.getByRole('button',{name:'Đăng ký',exact:true}).waitFor();
      await authPage.getByLabel('Tên của bạn',{exact:true}).waitFor();
      await checkWidth('signup',authPage);
      await screenshot('auth-signup-'+w,authPage);
      await authPage.getByRole('button',{name:'Quay lại đăng nhập',exact:true}).tap();
      await authPage.getByRole('button',{name:'Quên mật khẩu?',exact:true}).tap();
      await authPage.getByRole('button',{name:'Gửi liên kết đặt lại',exact:true}).waitFor();
      await checkWidth('forgot password',authPage);
      return w+'×'+h+'; đăng nhập, đăng ký, quên mật khẩu hiển thị và chuyển chế độ, không gọi Auth thật.';
    },()=>authPage);
  }
  await authPage.close();

  page=await context.newPage();page.setDefaultTimeout(18000);
  page.on('pageerror',e=>errors.push('app:'+e.message));
  page.on('dialog',d=>d.accept().catch(()=>{}));
  await page.goto(base);await page.getByRole('button',{name:/Chủ bếp.*demo1@example\.test/}).tap();
  await page.locator('.page-heading h1').waitFor();
  scope='/spaces/'+(await api('/spaces')).find(s=>s.kind==='personal').id;

  await group('MOBILE-INTAKE-390',async()=>{
    await openIntake();
    await checkWidth('quick intake');
    const line=dialog().locator('.line-editor').first();
    await line.locator('select').nth(0).selectOption({label:'Gạo trắng (g)'});
    await line.locator('input[type=number]').first().fill('350');
    await btn('Lưu bản nháp',dialog()).tap();
    await dialog().getByText('Đã lưu bản nháp, kho chưa thay đổi.',{exact:true}).waitFor();
    assert.equal(await stock(),0);
    await screenshot('draft-390');
    await btn('Xác nhận nhập kho',dialog()).tap();await dialog().waitFor({state:'hidden'});
    assert.equal(await stock(),350);
    await nav('Tủ thực phẩm');
    const card=page.locator('.food-card').filter({hasText:'Gạo trắng'});
    await page.getByRole('textbox',{name:'Tìm thực phẩm'}).fill('Gạo');
    await card.waitFor();await checkWidth('pantry cards');
    const image=card.getByAltText('Ảnh minh họa Gạo trắng',{exact:true});
    await image.waitFor();await image.evaluate(img=>img.decode());
    assert.ok((await image.getAttribute('src')).endsWith('/foods/rice.webp'));
    await card.tap();await dialog().locator('.lot-row').first().waitFor();await checkWidth('lot dialog');
    await screenshot('lot-390');await close();
    return 'Thêm 350g qua nút nổi, nháp không tăng kho, xác nhận tăng kho; tìm và mở chi tiết.';
  });
  await group('MOBILE-MEAL-390',async()=>{
    await nav('Gợi ý món');
    await btn('Công thức riêng').tap();
    const d=dialog();await d.getByLabel('Tên món',{exact:true}).fill('QA cơm mobile');
    await d.getByLabel('Khẩu phần gốc',{exact:true}).fill('1');
    await d.getByLabel('Thời gian (phút)',{exact:true}).fill('10');
    await d.getByLabel('Thực phẩm',{exact:true}).selectOption({label:'Gạo trắng (g)'});
    await d.getByLabel('Lượng theo đơn vị cơ sở g',{exact:true}).fill('250');
    await d.getByLabel('Mỗi bước nấu trên một dòng',{exact:true}).fill('Nấu cơm kiểm thử');
    await checkWidth('recipe creation');
    await btn('Lưu công thức',d).tap();await d.waitFor({state:'hidden'});
    await btn('Nấu ngay, không cần mua thêm').tap();
    await page.getByLabel('Số phần ăn',{exact:true}).fill('1');
    const card=page.locator('.recipe-card').filter({hasText:'QA cơm mobile'});await card.waitFor();
    await btn('Xem công thức',card).tap();await dialog().getByRole('heading',{name:'Cách thực hiện',exact:true}).waitFor();await checkWidth('recipe detail');await close();
    await btn('Lên món',card).tap();await dialog().getByLabel('Số phần',{exact:true}).fill('1');
    await btn('Lưu bữa ăn',dialog()).tap();await dialog().waitFor({state:'hidden'});
    assert.equal(await stock(),350);
    await nav('Thực đơn');await btn('Tuần').tap();await checkWidth('week view');await btn('Ngày').tap();
    await page.getByText('QA cơm mobile',{exact:true}).waitFor();await btn('Đã nấu').tap();
    await dialog().getByLabel('Lượng dùng (g)',{exact:true}).fill('220');
    await btn('Xác nhận & trừ kho',dialog()).tap();await dialog().waitFor({state:'hidden'});
    assert.equal(await stock(),130);await screenshot('meals-390');
    return 'Tạo công thức, mở chi tiết, lên món, đổi chế độ ngày/tuần, xác nhận trừ 220g.';
  });
  await group('MOBILE-SHOP-390',async()=>{
    await nav('Mua sắm');await btn('Danh sách mới').tap();await dialog().getByLabel('Tên danh sách').fill('QA mua mobile');
    await btn('Tạo danh sách',dialog()).tap();await dialog().waitFor({state:'hidden'});
    await btn('Thêm mục').tap();await dialog().getByLabel('Thực phẩm',{exact:true}).selectOption({label:'Gạo trắng'});
    await dialog().getByLabel('Đơn vị',{exact:true}).selectOption({label:'g'});
    await dialog().getByLabel('Lượng cần mua (g)',{exact:true}).fill('120');
    await btn('Thêm vào danh sách',dialog()).tap();await dialog().waitFor({state:'hidden'});
    await page.locator('.shopping-row').filter({hasText:'Gạo trắng'}).locator('input[type=checkbox]').tap();
    await page.waitForFunction(()=>[...document.querySelectorAll('.shopping-row')].some(row=>row.textContent.includes('Gạo trắng')&&row.querySelector('input[type=checkbox]')?.checked));
    await btn('Xác nhận hàng đã mua').waitFor();assert.equal(await stock(),130);
    await btn('Xác nhận hàng đã mua').tap();await btn('Nhập kho hàng đã mua',dialog()).tap();await dialog().waitFor({state:'hidden'});
    assert.equal(await stock(),250);await checkWidth('shopping');await screenshot('shopping-390');
    return 'Danh sách mua tạo từ mobile, checklist không tăng kho; xác nhận mua 120g mới tăng.';
  });
  await group('MOBILE-HOUSEHOLD-390',async()=>{
    const before=await stock();await nav('Cài đặt');await btn('Tạo gia đình mới').tap();
    await dialog().getByLabel('Tên gia đình').fill('Gia đình kiểm thử mobile có tên dài');
    await dialog().getByRole('checkbox',{name:/Tôi đồng ý chuyển kho/}).check();
    await btn('Tạo gia đình',dialog()).tap();await dialog().waitFor({state:'hidden'});
    await page.getByRole('textbox',{name:'Tin nhắn',exact:true}).fill('Tin nhắn kiểm thử mobile');
    await btn('Gửi tin nhắn').tap();
    await page.getByText('Tin nhắn kiểm thử mobile',{exact:true}).waitFor();
    await checkWidth('household chat');
    assert.equal(await stock(),before);
    await screenshot('family-chat-390');
    return 'Chuyển kho cá nhân, giữ tồn kho, chat gia đình gửi tin thật vào fixture SQL.';
  });

  for(const [w,h] of [[320,568],[360,640],[390,844],[414,896],[768,1024],[844,390]]){
    await group('MOBILE-NAV-'+w,async()=>{
      await setSize(w,h);
      for(const [name] of areas){
        await nav(name);await checkWidth(name);
        if(name==='Chat gia đình'&&w<=540){
          const chatGeometry=await page.locator('.chat-shell').evaluate(el=>{
            const shell=el.getBoundingClientRect(),header=el.querySelector('.chat-header').getBoundingClientRect();
            const title=el.querySelector('.chat-header > div:nth-child(2)').getBoundingClientRect(),composer=el.querySelector('.composer').getBoundingClientRect();
            return {titleWidth:title.width,headerHeight:header.height,composerBottom:composer.bottom,shellBottom:shell.bottom};
          });
          assert.ok(chatGeometry.titleWidth>=w-150&&chatGeometry.headerHeight<=210&&chatGeometry.composerBottom<=chatGeometry.shellBottom+2,'chat header or composer obstructed: '+JSON.stringify(chatGeometry));
        }
        if(name==='Trang chủ'||name==='Tủ thực phẩm'||name==='Chat gia đình'||name==='Cài đặt')await screenshot('screen-'+w+'-'+areas.findIndex(a=>a[0]===name));
      }
      await nav('Trang chủ');
      if(await page.locator('.mobile-nav').isVisible()){
        for(const item of await page.locator('.mobile-nav button').all())await minTap(item,'mobile nav');
        await minTap(page.locator('.fab-add'),'quick intake FAB');
      }
      await minTap(page.locator('.fab-ai'),'assistant FAB');
      await minTap(btn('Thông báo'),'notifications');
      await btn('Thông báo').tap();await checkWidth('notifications modal');await close();
      return w+'×'+h+'; tất cả 8 trang, điều hướng, thông báo, nút nổi; root không tràn ngang.';
    });
  }
  for(const [w,h] of [[320,568],[390,844],[844,390]]){
    await group('MOBILE-AI-'+w,async()=>{
      await setSize(w,h);await nav('Trang chủ');await btn('Trợ lý Bếp Nhà').tap();
      // Each viewport must exercise its own fresh conversation; the app
      // intentionally preserves the prior chat when reopened.
      await dialog().getByRole('button',{name:'Cuộc trò chuyện mới',exact:true}).click();
      await dialog().getByText('Chào bạn, hôm nay mình ăn gì nhé?',{exact:true}).waitFor();
      const text=dialog().getByRole('textbox',{name:'Hỏi trợ lý'});
      await text.waitFor();await checkWidth('assistant modal');await font(text,'assistant input');await minTap(btn('Gửi câu hỏi',dialog()),'assistant send');
      // Without a configured model, an ordinary question gets an honest reply;
      // inventory suggestions require an explicit stock question in v1.10.
      await text.fill('Nấu gì không cần cá?');
      await btn('Gửi câu hỏi',dialog()).tap();
      await dialog().getByText('Chưa có câu trả lời AI',{exact:true}).first().waitFor({timeout:30000});
      await page.waitForFunction(()=>{let el=document.querySelector('textarea[aria-label="Hỏi trợ lý"]');return el&&!el.readOnly});
      assert.equal(await dialog().getByText('Thuật toán kho · không phải Gemini',{exact:true}).count(),0);
      await text.fill('Trong kho có món gì không cần cá?');
      await btn('Gửi câu hỏi',dialog()).tap();
      await dialog().getByText('Thuật toán kho · không phải Gemini',{exact:true}).first().waitFor({timeout:30000});
      await page.waitForFunction(()=>{let el=document.querySelector('textarea[aria-label="Hỏi trợ lý"]');return el&&!el.readOnly});
      const sizes=await dialog().evaluate(el=>{
        const composer=el.querySelector('.assistant-compose')?.getBoundingClientRect();
        const thread=el.querySelector('.assistant-thread')?.getBoundingClientRect();
        return {composerTop:composer?.top,composerBottom:composer?.bottom,threadHeight:thread?.height,h:innerHeight};
      });
      assert.ok(sizes.composerBottom<=h+2&&sizes.composerTop>=0&&sizes.threadHeight>=90,'assistant thread or composer not usable: '+JSON.stringify(sizes));
      await screenshot('assistant-'+w);await close();
      return w+'×'+h+'; AI chưa cấu hình trả lời thành thật; hỏi kho rõ ràng mới dùng thuật toán; composer nhìn thấy, vùng tin nhắn >=90px.';
    });
  }
  await group('MOBILE-FORM-TOUCH',async()=>{
    await setSize(390,844);await nav('Tủ thực phẩm');await font(page.getByRole('textbox',{name:'Tìm thực phẩm'}),'pantry search');
    await nav('Chat gia đình');await font(page.getByRole('textbox',{name:'Tin nhắn',exact:true}),'family chat input');
    await minTap(btn('Gửi tin nhắn'),'family send');
    await openIntake();await font(dialog().locator('.line-editor input[type=number]').first(),'stock quantity');await close();
    return 'Các ô nhập liệu chính >=16px; nút gửi chat >=44px.';
  });
  await group('MOBILE-PWA',async()=>{
    const manifest=await(await fetch(base+'/manifest.webmanifest')).json();assert.equal(manifest.display,'standalone');
    assert.ok(manifest.icons.some(i=>i.purpose==='maskable'));assert.equal(manifest.scope,'/');
    const ready=await page.evaluate(async()=>{
      await Promise.race([navigator.serviceWorker.ready,new Promise(r=>setTimeout(r,12000))]);
      const cache=(await Promise.all((await caches.keys()).map(async k=>(await(await caches.open(k)).keys()).map(r=>new URL(r.url).pathname)))).flat();
      return {regs:(await navigator.serviceWorker.getRegistrations()).length,cache};
    });assert.ok(ready.regs>0);assert.ok(ready.cache.includes('/offline.html'));assert.ok(!ready.cache.some(x=>x.startsWith('/api/')||x.startsWith('/socket.io')));
    await context.setOffline(true);
    try{await page.reload().catch(()=>{});await page.getByText(/ngoại tuyến|mất kết nối/i).first().waitFor({timeout:15000});await screenshot('mobile-offline');}finally{await context.setOffline(false);}
    return 'Manifest standalone + icon maskable, SW đăng ký và offline shell; không cache API nhạy cảm. Không phải cài trên máy thật.';
  });
  await group('MOBILE-RUNTIME',async()=>{assert.deepEqual(errors,[]);return 'Không lỗi JavaScript trên phiên trình duyệt.';});
}catch(e){report('MOBILE-INIT','FAIL',String(e?.message??e).slice(0,1000));}
finally{
  await browser?.close().catch(()=>{});
  child.kill('SIGTERM');if(child.exitCode===null)await Promise.race([new Promise(r=>child.once('exit',r)),sleep(2000)]);
  await rm(cwd,{recursive:true,force:true});
  const counts={PASS:records.filter(r=>r.status==='PASS').length,FAIL:records.filter(r=>r.status==='FAIL').length};
  console.log('V14 MOBILE SUMMARY',JSON.stringify(counts));
  if(process.env.QA_V14_MOBILE_RESULTS)await writeFile(process.env.QA_V14_MOBILE_RESULTS,JSON.stringify({counts,results:records},null,2));
  if(counts.FAIL)process.exitCode=1;
}
