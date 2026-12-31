// Bếp Nhà v1.1: isolated synthetic HTTP dietary recommendation checks.
// From repo root: node tests/qa-diet-local.mjs. Original v1.1: 11/14 PASS; v1.2 extends cases and should pass all.
// Never connects to Supabase, never uses an external AI provider.
import assert from 'node:assert/strict';
import {randomUUID as rnd} from 'node:crypto';
import {createServer} from 'node:http';
import {localDb} from '../server/db.mjs';
import {createApp} from '../server/app.mjs';
const people=['owner','member'].map(name=>({id:rnd(),email:name+'@example.test',token:'diet-qa-'+name,email_confirmed_at:new Date().toISOString(),user_metadata:{display_name:name}}));
const db=await localDb({authUsers:people});
let simulatedText='Gợi ý món gà hấp rau củ, xem danh sách công thức đã kiểm tra.';const providerCalls=[];
const cfg={localDemo:true,storageDir:'/tmp/bepnha-diet-qa-storage',geminiTestMode:true,geminiKey:'synthetic-not-a-key',geminiModel:'synthetic-model',aiFetch:async(_url,options)=>{
 providerCalls.push(JSON.parse(options.body));return new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:simulatedText}]}}]}),{status:200,headers:{'Content-Type':'application/json'}});
}};
const server=createServer(createApp({db,config:cfg,localUsers:people}));
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port+'/api/v1';
async function req(path,method='GET',body,user='owner'){
 const r=await fetch(base+path,{method,headers:{Authorization:'Bearer diet-qa-'+user,...(body?{'Content-Type':'application/json','Idempotency-Key':rnd()}: {})},...(body?{body:JSON.stringify(body)}:{})});
 const data=await r.json();assert.ok(r.ok,method+' '+path+' '+r.status+' '+JSON.stringify(data));return data;
}
const results=[];async function check(id,title,fn){try{const evidence=await fn();results.push({id,title,result:'PASS',evidence});}catch(e){results.push({id,title,result:'FAIL',evidence:e.message});}console.log(JSON.stringify(results.at(-1)));}
const date=(n=0)=>new Date(Date.now()+7*3600000+n*86400000).toISOString().slice(0,10);
try{
 const me=await req('/me'),m=await req('/me','GET',undefined,'member');
 const space=(await req('/spaces')).find(s=>s.kind==='personal').id;
 const p='/spaces/'+space; const cat=await req(p+'/catalog');
 const food=n=>cat.foods.find(f=>f.name===n).id;
 const unit=n=>cat.units.find(u=>u.symbol===n).id;
 const category=n=>cat.categories.find(c=>c.name===n).id;
 const location=cat.locations.find(l=>l.storage_type==='pantry').id;
 const g=unit('g'),ml=unit('ml');
 const fish=food('Cá'),chicken=food('Thịt gà'),rice=food('Gạo trắng'),carrot=food('Cà rốt'),fishSauce=food('Nước mắm');
 const createFood=async(name,cat,base=g)=>(await req(p+'/foods','POST',{name,category_id:category(cat),base_unit_id:base})).id;
 const chili=await createFood('Ớt','Gia vị');
 const salmon=await createFood('Cá hồi','Thịt và cá');
 const sauce=await createFood('Tương ớt','Gia vị',ml);
 const pepper=await createFood('Tiêu','Gia vị');
 const entries=[
 ['Cá hấp',[fish],15],['Gà xào ớt',[chicken,chili],20],['Cá kho ớt',[fish,chili],25],
 ['Gà hấp rau củ',[chicken,carrot],20],['Cá hồi áp chảo',[salmon],15],
 ['Gà sốt tương ớt',[chicken,sauce],20],['Rau củ nước mắm',[carrot,fishSauce],20],
 ['Gà tiêu',[chicken,pepper],20],['Cơm có ớt tùy chọn',[rice,chili],15,true],
 ['Gà ướp cay chưa khai báo gia vị',[chicken],15,false,'Thêm ớt bột khi ướp.'],
 ['Cơm cà rốt',[rice,carrot],30]
 ];
 for(const [name,ingredients,mins,opt,step] of entries) await req(p+'/recipes','POST',{name,base_servings:1,cook_minutes:mins,visibility:'space',ingredients:ingredients.map((food_id,i)=>({food_id,quantity_base:50,optional:opt===true&&i===1})),steps:[step??'Bước thử nghiệm.']});
 // All tagged ingredients in stock, except carrots nearing expiry and rice has exact 100g.
 const lines=[fish,chicken,rice,carrot,fishSauce,salmon,chili,sauce,pepper].map(food_id=>({food_id,quantity_input:food_id===rice?100:500,input_unit_id:[fishSauce,sauce].includes(food_id)?ml:g,location_id:location,acquired_on:date(),actual_expiry_on:date(food_id===carrot?1:20)}));
 const batch=await req(p+'/intake-batches','POST',{method:'manual',lines});
 await req(p+'/intake-batches/'+batch.id+'/confirm','POST',{revision:batch.revision,acknowledge_duplicate_source:false});
 const inventory=()=>req(p+'/inventory');
 const before=await inventory();
 const preference=(ids,preference,user='owner')=>req(p+'/preferences/foods','PUT',{food_ids:ids,preference},user);
 const recommend=(goal='taste',servings=1,extra={})=>req(p+'/recommendations','POST',{goal,servings,...extra});
 const names=x=>[...x.ranked,...x.nearMatches].map(x=>x.name);
 const has=(a,name)=>a.includes(name);
 const evidence=(r)=>({ranked:r.ranked.map(x=>x.name),nearMatches:r.nearMatches.map(x=>x.name)});
 await check('DIET-01','Baseline with enough stock',async()=>{const r=await recommend();assert.ok(entries.every(e=>has(names(r),e[0])));return evidence(r)});
 await check('DIET-02','Avoid exact fish ID',async()=>{await preference([fish],'avoid');const r=await recommend();assert.ok(!has(names(r),'Cá hấp')&&!has(names(r),'Cá kho ớt')&&has(names(r),'Gà hấp rau củ'));return evidence(r)});
 await check('DIET-03','Avoid exact chili ID including optional ingredient',async()=>{await preference([fish],'none');await preference([chili],'avoid');const r=await recommend();assert.ok(!['Gà xào ớt','Cá kho ớt','Cơm có ớt tùy chọn'].some(n=>has(names(r),n)));return evidence(r)});
 await check('DIET-04','Avoid fish and chili together across all 5 goals',async()=>{await preference([fish,chili],'avoid');const out={};for(const goal of ['use_soon','no_purchase','quick','budget','taste']){const r=await recommend(goal);const a=names(r);assert.ok(!['Cá hấp','Cá kho ớt','Gà xào ớt','Cơm có ớt tùy chọn'].some(n=>has(a,n))&&has(a,'Gà hấp rau củ'));out[goal]=a;}return out});
 await check('DIET-05','Fish family including salmon and fish sauce excluded by general fish avoidance',async()=>{const a=names(await recommend());const leaks=['Cá hồi áp chảo','Rau củ nước mắm'].filter(n=>has(a,n));assert.deepEqual(leaks,[],'Still suggested: '+leaks.join(', '));});
 await check('DIET-06','No spicy food includes sauce, pepper and missing structured seasoning',async()=>{const a=names(await recommend());const leaks=['Gà sốt tương ớt','Gà tiêu','Gà ướp cay chưa khai báo gia vị'].filter(n=>has(a,n));assert.deepEqual(leaks,[],'Still suggested: '+leaks.join(', '));});
 await check('DIET-07','Explicitly avoid distinct registered IDs',async()=>{await preference([salmon,fishSauce,sauce,pepper],'avoid');const a=names(await recommend());assert.ok(!['Cá hồi áp chảo','Rau củ nước mắm','Gà sốt tương ớt','Gà tiêu'].some(n=>has(a,n)));return a});
 await check('DIET-08','Allergy overrides other member liking that ingredient',async()=>{await preference([fish,chili],'none');await preference([fish],'allergy');await req('/spaces','POST',{kind:'household',name:'QA household',convert_space_id:space,confirm_share:true});const inv=await req(p+'/invitations','POST',{email:'member@example.test',role:'member'});await req('/invitations/accept','POST',{token:inv.token},'member');await preference([fish],'like','member');await preference([chili],'avoid','member');const solo=names(await recommend());const both=names(await recommend('taste',1,{memberIds:[m.id]}));assert.ok(!solo.includes('Cá hấp')&&!both.includes('Cá hấp')&&solo.includes('Gà xào ớt')&&!both.includes('Gà xào ớt'));return {solo,both}});
 await check('DIET-09','Dislike lowers score but is not a strict exclusion',async()=>{await preference([fish],'none');const baseline=await recommend();const a=baseline.ranked.find(r=>r.name==='Cá hấp').score;await preference([fish],'dislike');const b=(await recommend()).ranked.find(r=>r.name==='Cá hấp').score;assert.ok(b<a);return {before:a,after:b}});
 await check('DIET-10','No purchase and portions: 3 servings requires 150g rice, only 100g',async()=>{const r=await recommend('no_purchase',3);assert.ok(!r.ranked.some(x=>x.name==='Cơm cà rốt'));const miss=r.nearMatches.find(x=>x.name==='Cơm cà rốt').ingredients.find(i=>i.food_id===rice);assert.equal(miss.shortage,50);return {required:miss.required,available:miss.available,shortage:miss.shortage}});
 await check('DIET-11','Time cap 15 minutes',async()=>{const r=await recommend('quick',1,{maxMinutes:15});assert.ok(r.ranked.length>0&&r.ranked.every(x=>x.cook_minutes<=15));return r.ranked.map(x=>[x.name,x.cook_minutes])});
 await check('DIET-12','Prefer soon-to-expire carrot stock on use_soon',async()=>{const r=await recommend('use_soon');const a=r.ranked.find(x=>x.name==='Gà hấp rau củ'),b=r.ranked.find(x=>x.name==='Gà ướp cay chưa khai báo gia vị');assert.ok(a.score>b.score);return {carrot:a.score,other:b.score}});
 await check('DIET-13','Chatbot local text-only prompt with no saved fish/chili exclusions',async()=>{await preference([fish,chili],'none');const convo=await req(p+'/ai-conversations','POST',{title:'QA diet'});const answer=await req(p+'/ai-conversations/'+convo.id+'/messages','POST',{content:'Tôi không ăn được cá và không ăn cay. Gợi ý món phù hợp.',goal:'taste',servings:1,allow_provider:false});assert.equal(answer.structured_result.provider,'algorithm');const leaks=answer.structured_result.ranked.map(x=>x.name).filter(x=>['Cá hấp','Gà xào ớt','Cá kho ớt','Cá hồi áp chảo'].includes(x));assert.deepEqual(leaks,[],'Still returned in recommendation payload: '+leaks.join(', '));});
 await check('DIET-14','Recommendations do not deduct pantry quantities',async()=>{const stocks=x=>x.lots.map(l=>[l.id,l.remaining_qty]).sort();assert.deepEqual(stocks(await inventory()),stocks(before));return 'unchanged quantities'});
 await check('DIET-15','Saved group profile persists independently; no-migration legacy exact behavior remains',async()=>{
  await preference([fish,chili,salmon,fishSauce,sauce,pepper],'none');
  await req('/me/dietary-groups','PUT',{groups:['fish','spicy']});
  const profile=await req('/me');assert.deepEqual(profile.preferences.dietary_groups,['fish','spicy']);
  assert.deepEqual((await req('/me','GET',undefined,'member')).preferences.dietary_groups,[]);
  const r=await recommend();assert.deepEqual(r.dietaryGroups,['fish','spicy']);assert.ok(names(r).includes('Gà hấp rau củ'));assert.ok(!names(r).includes('Cá hấp'));
  assert.ok(r.needsReview.some(v=>v.name==='Gà ướp cay chưa khai báo gia vị'));return {groups:r.dietaryGroups,review:r.needsReview.map(x=>x.name)};
 });
 await check('DIET-16','Unknown sauces, plant alternatives and steps-only mentions are review, not confirmed negative; reviewed positive controls remain',async()=>{
  const unknown=await createFood('Sốt BBQ','Gia vị',ml),plant=await createFood('Nước mắm chay','Gia vị',ml),bell=await createFood('Ớt chuông','Rau củ'),ginger=await createFood('Gừng','Gia vị'),shrimp=await createFood('Tôm','Thịt và cá');
  const add=(name,foods,step='Sơ chế và nấu.')=>req(p+'/recipes','POST',{name,base_servings:1,cook_minutes:15,visibility:'space',ingredients:foods.map(food_id=>({food_id,quantity_base:10})),steps:[step]});
  await add('Gà sốt BBQ',[chicken,unknown]);await add('Rau nước mắm chay',[carrot,plant]);await add('Gà gừng ớt chuông',[chicken,ginger,bell]);await add('Tôm hấp',[shrimp]);
  const r=await recommend();const review=r.needsReview.map(x=>x.name);
  assert.ok(review.includes('Gà sốt BBQ')&&review.includes('Rau nước mắm chay')&&review.includes('Gà ướp cay chưa khai báo gia vị'));
  assert.ok(names(r).includes('Gà gừng ớt chuông'));assert.ok(names(r).includes('Tôm hấp'));
  assert.ok(!names(await recommend('taste',1,{dietaryGroups:['seafood']})).includes('Tôm hấp'));return {review,positive:'Gà gừng ớt chuông',fishOnlyAllowsShrimp:true,seafoodExcludesShrimp:true};
 });
 await check('DIET-17','Selected household member group unions; other member alone not accidentally applied',async()=>{
  await req('/me/dietary-groups','PUT',{groups:['fish']});
  await req('/me/dietary-groups','PUT',{groups:['spicy']},'member');
  const solo=await recommend(),both=await recommend('taste',1,{memberIds:[m.id]});
  assert.deepEqual(solo.dietaryGroups,['fish']);assert.deepEqual(both.dietaryGroups,['fish','spicy']);assert.ok(names(solo).includes('Gà xào ớt')&&!names(both).includes('Gà xào ớt'));
  await req('/me/dietary-groups','PUT',{groups:[]});await req('/me/dietary-groups','PUT',{groups:[]},'member');
  return {solo:solo.dietaryGroups,both:both.dietaryGroups};
 });
 await check('DIET-18','Chat exact natural-language restriction distinguishes cà rốt from cá; no profile changes',async()=>{
  const convo=await req(p+'/ai-conversations','POST',{title:'QA exact diet'});
  const answer=await req(p+'/ai-conversations/'+convo.id+'/messages','POST',{content:'Tôi không ăn cà rốt. Gợi ý món phù hợp.',goal:'taste',servings:1});
  assert.deepEqual(answer.structured_result.temporary_food_names,['Cà rốt']);assert.deepEqual(answer.structured_result.dietary_groups,[]);
  assert.ok(answer.structured_result.ranked.some(x=>x.name==='Cá hấp'));assert.ok(!answer.structured_result.ranked.some(x=>x.name==='Cơm cà rốt'));
  assert.deepEqual((await req('/me')).preferences.dietary_groups,[]);
  assert.ok(!(await req('/me/food-preferences')).some(x=>x.food_id===carrot));
  return answer.structured_result.temporary_food_names;
 });
 await check('DIET-19','Transient group override and explicitly selected exact ID use same engine; unknown IDs rejected',async()=>{
  const a=await recommend('no_purchase',1,{dietaryGroups:['fish','spicy'],temporaryFoodIds:[carrot]});
  assert.ok(!names(a).includes('Cơm cà rốt')&&!names(a).includes('Cá hấp')&&!names(a).includes('Gà xào ớt'));
  const r=await fetch(base+p+'/recommendations',{method:'POST',headers:{Authorization:'Bearer diet-qa-owner','Content-Type':'application/json'},body:JSON.stringify({temporaryFoodIds:[rnd()]})});assert.equal(r.status,422);
  return {groups:a.dietaryGroups,exact:a.temporaryFoodNames};
 });
 await check('DIET-20','Gemini mocked text generation receives verified restriction context and cards are filtered',async()=>{
  const convo=await req(p+'/ai-conversations','POST',{title:'QA Gemini dietary'});
  const body={content:'Hôm nay không ăn cá và không cay, gợi ý món từ kho.',goal:'taste',servings:1,allow_provider:true,synthetic_data:true};
  const answer=await req(p+'/ai-conversations/'+convo.id+'/messages','POST',body);
  assert.equal(answer.structured_result.provider,'gemini');assert.equal(answer.content,simulatedText);
  const context=JSON.parse(providerCalls.at(-1).contents.at(-1).parts[0].text.split('\n').slice(1).join('\n'));
  assert.deepEqual(context.dietary_group_rules,['fish','spicy']);assert.ok(context.recipes.every(x=>!['Cá hấp','Gà tiêu','Cá hồi áp chảo','Gà ướp cay chưa khai báo gia vị'].includes(x.name)));
  return {provider:answer.structured_result.provider,cards:answer.structured_result.ranked.map(x=>x.name)};
 });
 await check('DIET-21','Gemini response that violates dietary rule is replaced by local guarded answer',async()=>{
  simulatedText='Bạn nên nấu cá hồi với tương ớt!';
  const convo=await req(p+'/ai-conversations','POST',{title:'QA Gemini guard'});
  const answer=await req(p+'/ai-conversations/'+convo.id+'/messages','POST',{content:'Không ăn cá, không ăn cay.',goal:'taste',servings:1,allow_provider:true,synthetic_data:true});
  assert.equal(answer.structured_result.provider,'algorithm');assert.equal(answer.structured_result.provider_status,'dietary_guard');assert.ok(!answer.content.includes(simulatedText));assert.ok(!answer.structured_result.ranked.some(x=>x.name==='Cá hồi áp chảo'));
  return answer.structured_result.provider_status;
 });
 await check('DIET-22','Group and temporary restriction reads never mutate inventory or saved profile',async()=>{
  assert.deepEqual((await req('/me')).preferences.dietary_groups,[]);
  assert.deepEqual((await inventory()).lots.map(l=>[l.id,l.remaining_qty]).sort(),before.lots.map(l=>[l.id,l.remaining_qty]).sort());
 });
 console.log('TOTAL',results.length,'PASS',results.filter(x=>x.result==='PASS').length,'FAIL',results.filter(x=>x.result==='FAIL').length);
 if(results.some(x=>x.result==='FAIL'))process.exitCode=1;
}finally{await new Promise(r=>server.close(r));await db.close();}
