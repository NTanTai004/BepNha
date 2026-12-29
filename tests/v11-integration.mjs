// Independent regression of Windows-reported v1.0.1 gaps + v1.1 acceptance.
// Run from repo root: node tests/v11-integration.mjs
// Optional QA_V11_RESULTS=/tmp/results.json; never uses .env or real provider.
import assert from 'node:assert/strict';
import {randomUUID as rnd} from 'node:crypto';
import {createServer} from 'node:http';
import {writeFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {localDb} from '../server/db.mjs';
import {createApp} from '../server/app.mjs';
import {recipeFixtureUrl,recipeFixtureRedirectUrl} from './recipe-url-fixture.mjs';

const now=Date.now();
const day=(n=0)=>new Date(now+7*3600000+n*86400000).toISOString().slice(0,10);
const people=['owner','member','viewer','outsider','legacyadmin'].map(name=>({
 id:rnd(),email:name+'@example.test',token:'qa-v11-'+name,email_confirmed_at:new Date().toISOString(),
 user_metadata:{display_name:'QA_PRIVATE_NAME_'+name},...(name==='legacyadmin'?{testRole:'admin'}:{}),
}));
const results=[];let db,server,storageDir,base,ctx={};const requests=[];
let providerFailure=false;
const cfg={localDemo:true,geminiKey:'fixture-secret-not-real',geminiModel:'gemini-fixture',geminiTestMode:true,
 aiFetch:async (_url,options)=>{
  requests.push(JSON.parse(options.body));
  if(providerFailure)return new Response(JSON.stringify({error:{message:'fixture limit'}}),{status:429});
  return new Response(JSON.stringify({candidates:[{content:{role:'model',parts:[{text:'Câu trả lời độc lập từ mô hình thử nghiệm: dùng cà rốt trước.'}]}}]}),{status:200,headers:{'Content-Type':'application/json'}});
 }};
async function group(id,title,fn) {
 try{await fn();results.push({id,title,status:'PASS'});console.log('PASS',id,title);}
 catch(e){const evidence=String(e?.message??e).slice(0,600);results.push({id,title,status:'FAIL',evidence});console.error('FAIL',id,title,evidence);}
}
async function req(path,{user='owner',method='GET',body,key,status=200}={}){
 const headers={};if(user!==null)headers.Authorization='Bearer qa-v11-'+user;if(body!==undefined)headers['Content-Type']='application/json';if(key)headers['Idempotency-Key']=key;
 const r=await fetch(base+'/api/v1'+path,{method,headers,...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(60000)});
 const text=await r.text();let data;
 try{data=JSON.parse(text);}catch{data=text.slice(0,400);}
 assert.ok((Array.isArray(status)?status:[status]).includes(r.status),method+' '+path.replaceAll(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/ig,'{uuid}')+' expected '+status+', got '+r.status+' '+JSON.stringify(data).slice(0,250));
 return data;
}
const scope=(path='')=>'/spaces/'+ctx.space+path;
const total=(inv,id)=>Number(inv.summary.find(x=>x.food_id===id)?.total_qty??0);
const line=(food,qty,opts={})=>({food_id:food,quantity_input:qty,input_unit_id:ctx.g,location_id:ctx.location,acquired_on:day(),...opts});
async function intake(lines){
 const pending=await req(scope('/intake-batches'),{method:'POST',key:rnd(),body:{method:'manual',lines}});
 return req(scope('/intake-batches/'+pending.id+'/confirm'),{method:'POST',body:{revision:pending.revision,acknowledge_duplicate_source:false}});
}
async function invite(user,role='member'){
 const invite=await req(scope('/invitations'),{method:'POST',body:{email:user+'@example.test',role}});
 return req('/invitations/accept',{user,method:'POST',body:{token:invite.token}});
}
async function plan(name,status='active'){
 return (await req(scope('/meal-plans'),{method:'POST',body:{name,period_type:'week',start_on:day(),status}})).id;
}
async function schedule(plan_id,recipe_id,slot='lunch',opts={}){
 return req(scope('/meal-entries'),{method:'POST',body:{plan_id,recipe_id,meal_on:day(),slot,servings:1,...opts}});
}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const chatPath=()=>scope('/chat/messages');
const imagePath=(id)=>scope('/foods/'+id+'/image');

try{
 db=await localDb({authUsers:people});storageDir=await mkdtemp(join(tmpdir(),'bepnha-v11-qa-'));cfg.storageDir=storageDir;
 server=createServer(createApp({db,config:cfg,localUsers:people}));
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 base='http://127.0.0.1:'+server.address().port;
 console.log('QA v1.1 environment:',process.version,'real loopback HTTP, restricted SQL fixture, mocked auth/provider, no .env');
 await group('V11-QA-01','Fresh profile and actual catalog; local demo config never leaks provider key',async()=>{
  await req('/me',{user:null,status:401});for(const p of people)ctx[p.user_metadata.display_name.split('_').at(-1)]=await req('/me',{user:p.user_metadata.display_name.split('_').at(-1)});
  const spaces=await req('/spaces');assert.equal(spaces.filter(s=>s.kind==='personal').length,1);
  ctx.space=spaces.find(s=>s.kind==='personal').id;
  const conf=await (await fetch(base+'/api/config')).json();assert.equal(conf.demo,true);assert.equal(conf.dataSource,'local-test');assert.ok(!JSON.stringify(conf).includes(cfg.geminiKey));
  const catalog=await req(scope('/catalog'));ctx.catalog=catalog;
  const food=n=>catalog.foods.find(x=>x.name===n)?.id,unit=n=>catalog.units.find(x=>x.symbol===n)?.id;
  ctx.rice=food('Gạo trắng');ctx.egg=food('Trứng gà');ctx.carrot=food('Cà rốt');ctx.tomato=food('Cà chua');
  ctx.g=unit('g');ctx.kg=unit('kg');ctx.count=unit('quả');ctx.ml=unit('ml');ctx.l=unit('l');
  ctx.category=catalog.categories.find(c=>c.name==='Ngũ cốc và đồ khô').id;ctx.location=catalog.locations.find(l=>l.storage_type==='pantry').id;
  assert.ok([ctx.rice,ctx.egg,ctx.carrot,ctx.tomato,ctx.g,ctx.kg,ctx.count,ctx.ml,ctx.l,ctx.location].every(Boolean));
 });
 await group('V11-QA-02','Every visible starter recipe round-trips through strict UUID detail AND schedule',async()=>{
  const rows=await req(scope('/recipes'));assert.ok(rows.length>=1,'expected usable replacement starter catalog');
  const draftPlan=await plan('QA seed validation','draft');ctx.draftPlan=draftPlan;
  for(const [index,r] of rows.entries()){
   assert.match(r.id,UUID);assert.equal(r.id.startsWith('40000000-0000-0000-0000-'),false,'broken legacy IDs must not be visible');
   const detail=await req(scope('/recipes/'+r.id));assert.equal(detail.recipe.id,r.id);assert.ok(detail.ingredients.length);assert.ok(detail.steps.length);
   const entry=await schedule(draftPlan,r.id,['breakfast','lunch','dinner'][index%3],{meal_on:day(Math.floor(index/3))});
   const ingredients=await req(scope('/meal-entries/'+entry.id+'/ingredients'));assert.ok(ingredients.length);assert.ok(ingredients.every(i=>Number(i.planned_qty_base)>0));
  }
 });
 await group('V11-QA-03','Manual exact 0.2kg + 150g retained; estimate/reference distinguished',async()=>{
  await intake([line(ctx.rice,.2,{input_unit_id:ctx.kg,actual_expiry_on:day(1)}),line(ctx.rice,150,{actual_expiry_on:day(7)}),line(ctx.carrot,50,{actual_expiry_on:day(2)}),line(ctx.tomato,80,{reference_use_by_on:day(3),reference_note:'QA reference',is_estimated:true})]);
  const inv=await req(scope('/inventory'));assert.equal(total(inv,ctx.rice),350);assert.equal(total(inv,ctx.carrot),50);
  assert.ok(inv.lots.some(l=>l.food_id===ctx.carrot&&l.expiry_date===day(2)));
  assert.ok(inv.lots.some(l=>l.food_id===ctx.tomato&&l.reference_date===day(3)&&l.is_estimated));
  ctx.beforeConversion=inv;ctx.plansBefore=await req(scope('/meal-plans'));
  ctx.privateRecipe=(await req(scope('/recipes'),{method:'POST',body:{name:'QA private before conversion',base_servings:1,cook_minutes:10,visibility:'private',ingredients:[{food_id:ctx.carrot,quantity_base:10}],steps:['QA step']}})).id;
  ctx.privateConversation=(await req(scope('/ai-conversations'),{method:'POST',body:{title:'QA private before conversion'}})).id;
 });
 await group('V11-QA-04','Convert personal pantry to household only with explicit confirmation; same ID, no duplicates',async()=>{
  const old=ctx.space;
  await req('/spaces',{method:'POST',body:{kind:'household',name:'QA Family',convert_space_id:old},status:422});
  await req('/spaces',{user:'outsider',method:'POST',body:{kind:'household',name:'Do not replace',convert_space_id:old,confirm_share:true},status:[403,404]});
  const body={kind:'household',name:'QA Family',convert_space_id:old,confirm_share:true};
  const converted=await req('/spaces',{method:'POST',body});assert.equal(converted.id,old);
  assert.equal((await req('/spaces',{method:'POST',body})).id,old);
  await req('/me');
  const spaces=await req('/spaces');assert.equal(spaces.length,1,'refresh recreated a second personal pantry');assert.equal(spaces[0].kind,'household');assert.equal(spaces[0].id,old);
  const after=await req(scope('/inventory'));
  assert.deepEqual(after.lots.map(l=>[l.id,l.remaining_qty,l.expiry_date,l.reference_date]).sort(),ctx.beforeConversion.lots.map(l=>[l.id,l.remaining_qty,l.expiry_date,l.reference_date]).sort());
  assert.deepEqual((await req(scope('/meal-plans'))).entries.map(x=>x.id).sort(),ctx.plansBefore.entries.map(x=>x.id).sort());
  const room=await req(chatPath());assert.equal(Array.isArray(room.messages),true);
 });
 await group('V11-QA-05','Converted room shares exact pantry; join cutoff, role, revoke and rejoin',async()=>{
  const old=(await req(chatPath(),{method:'POST',key:rnd(),body:{body:'QA trước tham gia'}})).id;
  await req(chatPath()+'/'+old+'/pin',{method:'PUT',body:{pinned:true}});
  await invite('member');await invite('viewer','viewer');
  assert.equal(total(await req(scope('/inventory'),{user:'member'}),ctx.rice),350);
  assert.ok((await req(scope('/recipes'))).some(r=>r.id===ctx.privateRecipe));
  assert.ok(!(await req(scope('/recipes'),{user:'member'})).some(r=>r.id===ctx.privateRecipe));
  await req(scope('/recipes/'+ctx.privateRecipe),{user:'member',status:[403,404]});
  await req(scope('/ai-conversations/'+ctx.privateConversation+'/messages'),{user:'member',status:[403,404]});
  await req(scope('/ai-conversations/'+ctx.privateConversation+'/messages'));
  const first=await req(chatPath(),{user:'member'});assert.equal(first.messages.length,0);assert.equal(first.pins.length,0);
  await req(chatPath(),{user:'viewer',method:'POST',key:rnd(),body:{body:'No mutation'},status:403});
  await req(scope('/inventory'),{user:'outsider',status:[403,404]});
  await req(chatPath(),{user:'member',method:'POST',key:rnd(),body:{body:'No old reply',reply_to_id:old},status:[403,422]});
  const next=(await req(chatPath(),{method:'POST',key:rnd(),body:{body:'QA sau tham gia'}})).id;
  assert.ok((await req(chatPath(),{user:'member'})).messages.some(m=>m.id===next));
  await req(scope('/members/'+ctx.member.id),{method:'DELETE'});
  await req(chatPath(),{user:'member',status:[403,404]});
  await invite('member');
  assert.ok(!(await req(chatPath(),{user:'member'})).messages.some(m=>m.id===next));
 });
 await group('V11-QA-06','Bulk preferences update multiple foods and invalid member/food rolls back atomically',async()=>{
  const p=scope('/preferences/foods');
  await req(p,{method:'PUT',body:{food_ids:[ctx.rice,ctx.carrot],preference:'like'}});
  const read=()=>req('/me/food-preferences');
  const before=await read();
  assert.equal(before.find(x=>x.food_id===ctx.rice).preference,'like');assert.equal(before.find(x=>x.food_id===ctx.carrot).preference,'like');
  await req(p,{method:'PUT',body:{food_ids:[ctx.rice,rnd()],preference:'allergy'},status:[403,404,422]});
  assert.equal((await read()).find(x=>x.food_id===ctx.rice).preference,'like');
  await req(p,{user:'member',method:'PUT',body:{food_ids:[ctx.egg,ctx.tomato],preference:'avoid'}});
  assert.ok((await req('/me/food-preferences',{user:'member'})).filter(x=>x.preference==='avoid').length>=2);
  assert.ok(!(await read()).some(x=>x.food_id===ctx.egg&&x.preference==='avoid'));
  // Existing global admin API should not be a surface in the app.
  await req('/admin/catalog',{status:[403,404]});
  await req('/admin/catalog',{user:'legacyadmin',status:[403,404]});
  await req('/admin/categories',{user:'legacyadmin',method:'POST',body:{name:'QA no global admin'},status:[403,404]});
  // API routes are not the only boundary: runtime role itself must not mutate public catalog.
  await assert.rejects(db.tx(c=>c.query("UPDATE categories SET name='QA forbidden' WHERE id=$1",[ctx.category])),{code:'42501'});
  await assert.rejects(db.tx(c=>c.query('SELECT require_global_admin($1)',[ctx.legacyadmin.id])),{code:'42501'});
  const publicRecipe=(await req(scope('/recipes'))).find(r=>r.visibility==='public');assert.ok(publicRecipe);
  const updated=await db.tx(c=>c.query("UPDATE recipes SET name='QA forbidden' WHERE id=$1 RETURNING id",[publicRecipe.id]));
  assert.equal(updated.rows.length,0);
 });
 await group('V11-QA-07','Private custom food image round-trip, MIME rejection and cross-tenant denial',async()=>{
  // Tiny RGB(A) fixture, already within server's 512px thumbnail limit. Browser separately tests resize from the larger synthetic barcode.
  const data='iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGNUSjH5z8DAwMDEAAUAGbYBvSH5zHwAAAAASUVORK5CYII=';
  const image={mime_type:'image/png',data};
  const custom=await req(scope('/foods'),{method:'POST',body:{name:'QA custom milk',category_id:ctx.category,base_unit_id:ctx.ml,image}});
  ctx.custom=custom.id;
  const got=await req(imagePath(custom.id));assert.equal(got.mime_type,'image/png');assert.equal(got.data,data);
  assert.equal((await req(imagePath(custom.id),{user:'member'})).data,data);
  await req(imagePath(custom.id),{user:'outsider',status:[403,404]});
  await req(imagePath(custom.id),{user:'viewer',method:'PUT',body:{image:null},status:403});
  await req(imagePath(custom.id),{method:'PUT',body:{image:{mime_type:'image/png',data:Buffer.from('not PNG').toString('base64')}},status:422});
  assert.equal((await req(imagePath(custom.id))).data,data);
  await req(imagePath(custom.id),{method:'PUT',body:{image:null}});
  // Different transports may represent no-image as 404 or empty resource. Catalog flag is authoritative.
  const catalog=await req(scope('/catalog'));assert.equal(catalog.foods.find(f=>f.id===custom.id).has_image,false);
 });
 await group('V15-QA-01','URL-only recipe import becomes editable draft; no write until save, missing fields do not guess',async()=>{
  const p=scope('/recipe-import');
  const before=await req(scope('/recipes')),stockBefore=await req(scope('/inventory'));
  const providerBefore=requests.length;
  const draft=await req(p,{method:'POST',body:{method:'url',url:recipeFixtureUrl}});
  assert.equal(draft.status,'draft');assert.ok(draft.name);assert.ok(draft.ingredients.length>=3);assert.ok(draft.steps.length>=2);
  const rice=draft.ingredients.find(i=>i.food_id===ctx.rice);assert.ok(rice);assert.equal(Number(rice.quantity_base),200);
  const egg=draft.ingredients.find(i=>i.food_id===ctx.egg);assert.ok(egg);assert.equal(Number(egg.quantity_base),2);
  const carrot=draft.ingredients.find(i=>i.food_id===ctx.carrot||i.raw?.includes('Cà rốt'));assert.ok(carrot);assert.equal(carrot.quantity_input,null);
  assert.deepEqual(await req(scope('/recipes')),before);
  assert.deepEqual(await req(scope('/inventory')),stockBefore);
  for(const method of ['text','photo','image','ocr']){
    const retired=await req(p,{method:'POST',body:{method,text:'Retired fixture',allow_provider:true,synthetic_data:true},status:410});
    assert.equal(retired.error.code,'RECIPE_IMPORT_RETIRED');
  }
  assert.equal(requests.length,providerBefore,'retired import contacted provider');
  for(const url of ['https://127.0.0.1/','https://[::1]/','https://169.254.169.254/',recipeFixtureRedirectUrl]) await req(p,{user:'member',method:'POST',body:{method:'url',url,allow_provider:false},status:[400,403,422]});
 });
 await group('V11-QA-09','Multi-ingredient edit/delete with normalized units and immutable meal snapshot',async()=>{
  const p=scope('/recipes');
  const create={name:'QA edit recipe',base_servings:1,cook_minutes:15,ingredients:[{food_id:ctx.rice,quantity_input:.1,input_unit_id:ctx.kg},{food_id:ctx.carrot,quantity_input:20,input_unit_id:ctx.g}],steps:['Rửa cà rốt','Nấu gạo']};
  const first=await req(p,{method:'POST',body:create});ctx.editRecipe=first.id;
  const detail=await req(p+'/'+first.id);assert.equal(detail.ingredients.length,2);assert.equal(Number(detail.ingredients.find(i=>i.food_id===ctx.rice).quantity_base),100);
  const history=await schedule(ctx.draftPlan,first.id,'breakfast',{meal_on:day(5)});
  const before=await req(scope('/meal-entries/'+history.id+'/ingredients'));
  const edited={...create,name:'QA edited recipe',ingredients:[{food_id:ctx.rice,quantity_base:200},{food_id:ctx.carrot,quantity_base:40}]};
  await req(p+'/'+first.id,{user:'member',method:'PATCH',body:edited,status:[403,404]});
  await req(p+'/'+first.id,{method:'PATCH',body:edited});
  assert.equal((await req(p+'/'+first.id)).recipe.name,edited.name);
  const after=await req(scope('/meal-entries/'+history.id+'/ingredients'));assert.deepEqual(after,before);
  await req(p+'/'+first.id,{method:'DELETE'});
  assert.ok(!(await req(p)).some(r=>r.id===first.id));
  assert.deepEqual(await req(scope('/meal-entries/'+history.id+'/ingredients')),before);
 });
 await group('V11-QA-10','Free-form AI opt-out/opt-in/429 with verified expiry facts, private context and no stock change',async()=>{
  const conv=await req(scope('/ai-conversations'),{method:'POST',body:{title:'QA private'}});const p=scope('/ai-conversations/'+conv.id+'/messages');
  const body={content:'Tìm tất cả nguyên liệu sắp hết hạn, đề xuất món khác lạ',goal:'use_soon',servings:1};
  const before=await req(scope('/inventory'));const initial=requests.length;
  const optout=await req(p,{method:'POST',key:rnd(),body:{...body,allow_provider:false}});
  assert.equal(optout.structured_result.provider,'algorithm');assert.equal(optout.structured_result.provider_status,'not_consented');assert.equal(requests.length,initial);
  const missingAck=await req(p,{method:'POST',key:rnd(),body:{...body,allow_provider:true}});
  assert.equal(missingAck.structured_result.provider,'algorithm');assert.equal(missingAck.structured_result.provider_status,'synthetic_required');assert.equal(requests.length,initial);
  const opted=await req(p,{method:'POST',key:rnd(),body:{...body,allow_provider:true,synthetic_data:true}});
  assert.equal(opted.structured_result.provider,'gemini');assert.equal(opted.structured_result.provider_status,'success');assert.equal(requests.length,initial+1);
  assert.ok(opted.content.includes('mô hình thử nghiệm'));assert.ok(Array.isArray(opted.structured_result.expiring_lots));
  const serial=JSON.stringify(requests.at(-1));assert.ok(serial.includes('Cà rốt'));assert.ok(serial.includes('Cà chua'));assert.ok(!serial.includes('QA_PRIVATE_NAME_'));assert.ok(!serial.includes('@example.test'));assert.ok(!serial.includes(cfg.geminiKey));for(const user of people)assert.ok(!serial.includes(user.id));assert.ok(!serial.includes(ctx.space));
  providerFailure=true;try{
   const fallback=await req(p,{method:'POST',key:rnd(),body:{...body,allow_provider:true,synthetic_data:true}});
   assert.equal(fallback.structured_result.provider,'algorithm');assert.ok(['rate_limited','provider_unavailable'].includes(fallback.structured_result.provider_status));
  }finally{providerFailure=false;}
  await req(p,{user:'member',status:[403,404]});
  assert.deepEqual(await req(scope('/inventory')),before);
 });
 await group('V11-QA-11','Full recipe → two meals → FEFO + shopping shortfall + replay, multi-diner selection',async()=>{
  const recipe=await req(scope('/recipes'),{method:'POST',body:{name:'QA gạo cho hai bữa',base_servings:1,cook_minutes:15,ingredients:[{food_id:ctx.rice,quantity_base:250}],steps:['Nấu cơm']}});
  const planId=await plan('QA active'); const dinners=[{user_id:ctx.owner.id,serving_factor:0.5},{user_id:ctx.member.id,serving_factor:0.5}];
  const a=await schedule(planId,recipe.id,'lunch',{diners:dinners});await schedule(planId,recipe.id,'dinner');
  const meal=await req(scope('/meal-plans'));assert.equal(meal.diners.filter(x=>x.meal_entry_id===a.id).length,2);
  const shortages=()=>req(scope('/shortages?from='+day()+'&to='+day(6)));
  const riceShort=async()=> (await shortages()).find(x=>x.food_id===ctx.rice);
  assert.equal(Number((await riceShort()).shortage_qty),150);
  const cookBody={revision:a.revision,actual_lines:[{food_id:ctx.rice,used_qty_base:220}]},k=rnd(),opts={method:'POST',key:k,body:cookBody};
  const cooked=await req(scope('/meal-entries/'+a.id+'/confirm-cooked'),opts);
  assert.deepEqual(await req(scope('/meal-entries/'+a.id+'/confirm-cooked'),opts),cooked);
  assert.equal(total(await req(scope('/inventory')),ctx.rice),130);assert.equal(Number((await riceShort()).shortage_qty),120);
  const list=(await req(scope('/shopping-lists'),{method:'POST',body:{name:'QA buy'}})).id;
  await req(scope('/shopping-lists/'+list+'/from-plan'),{method:'POST',body:{from:day(),to:day(6)}});
  const item=(await req(scope('/shopping-lists'))).items.find(i=>i.list_id===list&&i.food_id===ctx.rice);assert.equal(Number(item.needed_qty_base),120);
  await req(scope('/shopping-items/'+item.id),{method:'PATCH',body:{checked:true}});
  assert.equal(total(await req(scope('/inventory')),ctx.rice),130);
  const purchaseOptions={method:'POST',key:rnd(),body:{lines:[line(ctx.rice,120,{shopping_item_id:item.id,actual_expiry_on:day(15)})]}};
  const purchase=await req(scope('/shopping-lists/'+list+'/confirm-purchase'),purchaseOptions);
  assert.deepEqual(await req(scope('/shopping-lists/'+list+'/confirm-purchase'),purchaseOptions),purchase);
  assert.equal(total(await req(scope('/inventory')),ctx.rice),250);
  ctx.chainRecipe=recipe.id;
 });
 await group('V11-QA-12','Atomic multi-meal plan creation, no orphan plan on invalid recipe/entry',async()=>{
  const endpoint=scope('/meal-plans/with-entries'), before=await req(scope('/meal-plans'));
  const plan={name:'QA atomic plan',period_type:'week',start_on:day(),status:'draft'};
  const first={recipe_id:ctx.chainRecipe,meal_on:day(),slot:'breakfast',servings:1};
  const second={recipe_id:ctx.chainRecipe,meal_on:day(1),slot:'lunch',servings:2};
  await req(endpoint,{method:'POST',body:{plan,entries:[first,{...second,recipe_id:rnd()}]},status:[403,404,422]});
  assert.deepEqual(await req(scope('/meal-plans')),before);
  const result=await req(endpoint,{method:'POST',body:{plan,entries:[first,second]}});
  assert.equal(result.entries.length,2);const loaded=await req(scope('/meal-plans'));assert.equal(loaded.entries.filter(e=>e.plan_id===result.id).length,2);
 });
 await group('V11-QA-13','Bulk shopping list adds mixed units atomically without mutating pantry',async()=>{
  const list=(await req(scope('/shopping-lists'),{method:'POST',body:{name:'QA bulk shopping'}})).id;
  const p=scope('/shopping-lists/'+list+'/items/bulk'), before=await req(scope('/inventory'));
  const rice={food_id:ctx.rice,quantity_input:.1,input_unit_id:ctx.kg},egg={food_id:ctx.egg,quantity_input:2,input_unit_id:ctx.count};
  await req(p,{method:'POST',body:{items:[rice,{...egg,input_unit_id:ctx.kg}]},status:[403,404,422]});
  assert.equal((await req(scope('/shopping-lists'))).items.filter(i=>i.list_id===list).length,0);
  const actual=await req(p,{method:'POST',body:{items:[rice,egg]}});assert.equal(actual.ids.length,2);
  const result=(await req(scope('/shopping-lists'))).items.filter(i=>i.list_id===list);
  assert.equal(Number(result.find(i=>i.food_id===ctx.rice).needed_qty_base),100);assert.equal(Number(result.find(i=>i.food_id===ctx.egg).needed_qty_base),2);
  assert.deepEqual(await req(scope('/inventory')),before);
 });
}catch(e){results.push({id:'V11-QA-INIT',title:'Initialize isolated environment',status:'FAIL',evidence:String(e?.message??e).slice(0,600)});console.error(e?.message??e);}
finally{
 if(server?.listening)await new Promise(r=>server.close(r));await db?.close();if(storageDir)await rm(storageDir,{recursive:true,force:true});
 const counts=Object.fromEntries(['PASS','FAIL'].map(s=>[s,results.filter(r=>r.status===s).length]));console.log('V11 QA SUMMARY',JSON.stringify(counts));if(process.env.QA_V11_RESULTS)await writeFile(process.env.QA_V11_RESULTS,JSON.stringify({counts,results},null,2));if(counts.FAIL)process.exitCode=1;
}
