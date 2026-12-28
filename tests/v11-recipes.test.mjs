import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {localDb} from '../server/db.mjs';
import {createApp} from '../server/app.mjs';
import {parseRecipeText,parseIngredientLine,resolveImportedRecipe,extractStructuredRecipe,publicRecipeUrl,isPublicIPv4,readRecipeUrl,extractRecipeWithGemini} from '../server/recipe-import.mjs';
const recipeText='Tên món: Cháo rau củ thử\nKhẩu phần: 2\nThời gian: 20 phút\nNguyên liệu:\n0,25 kg Gạo trắng\n150 g Cà rốt\n2 muỗng nước mắm\n1 quả Trứng gà\nCách làm:\n1. Vo gạo.\n2. Nấu chín.';
const catalog={foods:[
 {id:'r',name:'Gạo trắng',aliases:['Gạo'],base_unit_id:'g',dimension:'mass'},
 {id:'c',name:'Cà rốt',base_unit_id:'g',dimension:'mass'},
 {id:'e',name:'Trứng gà',base_unit_id:'qua',dimension:'count'}],units:[
 {id:'g',symbol:'g',factor_to_base:1,dimension:'mass'},{id:'kg',symbol:'kg',factor_to_base:1000,dimension:'mass'},
 {id:'qua',symbol:'quả',factor_to_base:1,dimension:'count'},{id:'ml',symbol:'ml',factor_to_base:1,dimension:'volume'}
]};
const seeds=[1,2,3].map(i=>'40000000-0000-4000-8000-00000000000'+i);
const legacy=seeds.map(s=>s.replace('-4000-8000-','-0000-0000-'));
test('V11 recipe text import is read-only, multiple measured lines with unresolved values',()=>{
 const p=parseRecipeText(recipeText);const d=resolveImportedRecipe(p,catalog);
 assert.equal(d.name,'Cháo rau củ thử');assert.equal(d.base_servings,2);assert.equal(d.cook_minutes,20);
 assert.deepEqual(d.steps,['Vo gạo.','Nấu chín.']);assert.equal(d.ingredients.length,4);
 assert.equal(d.ingredients[0].food_id,'r');assert.equal(d.ingredients[0].quantity_base,250);
 assert.equal(d.ingredients[1].quantity_base,150);assert.equal(d.ingredients[2].quantity_input,null);
 assert.equal(d.ingredients[2].food_id,null);assert.equal(d.ingredients[3].quantity_base,1);
 const ambiguous=parseIngredientLine('1.000 g Gạo trắng');assert.equal(ambiguous.quantity_input,null);
 assert.equal(parseIngredientLine('100-200 g Gạo trắng').quantity_input,null);
 assert.equal(parseIngredientLine('2 trứng').quantity_input,null);
 assert.equal(parseIngredientLine('Gạo trắng: 25 g').food_name,'Gạo trắng');
 assert.equal(resolveImportedRecipe(parseRecipeText('Tên món: A\nNguyên liệu:\n2 ml Gạo\nCách làm:\nNấu.'),catalog).ingredients[0].quantity_base,null);
 const noMeta=parseRecipeText('Tên món: A\nNguyên liệu:\n20 g Gạo trắng\nCách làm:\nNấu.');
 assert.equal(noMeta.base_servings,null);assert.equal(noMeta.cook_minutes,null);
});
const ld={ '@context':'https://schema.org','@type':'Recipe',name:'Cháo',cookTime:'PT25M',recipeYield:'2 servings',recipeIngredient:['1/2 kg Gạo trắng','2 quả Trứng gà'],recipeInstructions:[{'@type':'HowToStep',text:'Vo gạo.'},{'@type':'HowToSection',itemListElement:[{'@type':'HowToStep',text:'Nấu.'}]}]};
const html='<html><script type="application/ld+json">'+JSON.stringify({'@graph':[ld]})+'</script></html>';
test('V11 public structured recipe metadata URL importer pins DNS and rejects unsafe redirects',async()=>{
 assert.deepEqual(extractStructuredRecipe(html).steps,['Vo gạo.','Nấu.']);
 assert.throws(()=>extractStructuredRecipe('<script type="application/ld+json">'+JSON.stringify({...ld,isAccessibleForFree:false})+'</script>'));
 for(const u of ['http://recipes.example.com','https://localhost','https://127.0.0.1','https://[::1]','https://0x7f000001','https://user@recipes.example.com','https://recipes.example.com:444','https://metadata.google.internal'])assert.throws(()=>publicRecipeUrl(u));
 for(const ip of ['127.0.0.1','10.0.2.1','172.16.0.1','192.168.1.2','169.254.169.254','100.100.100.1','192.0.2.1','198.18.0.1','198.51.100.1','203.0.113.1','224.1.2.3','0.0.0.0','::ffff:127.0.0.1'])assert.equal(isPublicIPv4(ip),false);
 const resolve=async h=>[{address:'8.8.8.8',family:4}];
 const draft=await readRecipeUrl('https://recipes.example.com/soup?token=sensitive#img',{resolve,get:async(u,ip)=>{assert.equal(ip,'8.8.8.8');assert.equal(u.search,'');return {html};}});
 assert.equal(draft.source_url,'https://recipes.example.com/soup');assert.equal(draft.base_servings,2);
 let contacted=0;await assert.rejects(readRecipeUrl('https://recipes.example.com/soup',{resolve:async()=>[{address:'8.8.8.8',family:4},{address:'127.0.0.1',family:4}],get:async()=>{contacted++;return {html};}}));assert.equal(contacted,0);
 await assert.rejects(readRecipeUrl('https://recipes.example.com/soup',{resolve,get:async()=>{contacted++;return {redirect:'https://127.0.0.1/'};}}));assert.equal(contacted,1);
 await assert.rejects(readRecipeUrl('https://recipes.example.com/soup',{resolve:async h=>[{address:h==='redirect.example.com'?'169.254.169.254':'8.8.8.8',family:4}],get:async()=>({redirect:'https://redirect.example.com/'})}));
});
test('V11 Gemini extraction must use literal supplied text (mock provider)',async()=>{
 let called=0;const cfg={geminiKey:'fixture-not-real',geminiModel:'fixture'};
 const payload={name:'Cháo rau củ thử',servings_text:'Khẩu phần: 2',time_text:'Thời gian: 20 phút',ingredients:['0,25 kg Gạo trắng','150 g Cà rốt'],steps:['Vo gạo.','Nấu chín.']};
 const mock=val=>async(url,request)=>{called++;assert.equal(new URL(url).hostname,'generativelanguage.googleapis.com');assert.equal(request.redirect,'error');return new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify(val)}]}}]}));};
 assert.equal((await extractRecipeWithGemini(cfg,recipeText,mock(payload))).base_servings,2);
 await assert.rejects(extractRecipeWithGemini(cfg,recipeText,mock({...payload,ingredients:['500 g Gạo trắng']})),/AI_NOT_LITERAL/);await assert.rejects(extractRecipeWithGemini(cfg,recipeText.replace('0,25 kg','1500 g'),mock({...payload,ingredients:['500 g Gạo trắng']})),/AI_NOT_LITERAL/);assert.equal(called,3);
});
test('V11 migration upgrades original seed IDs twice, preserving old meal snapshot and user-created recipe', {timeout:120000}, async()=>{
 const db=new PGlite();
 try{
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);');
  const sql=async n=>readFile('database/'+n,'utf8');
  for(const f of ['01_schema.sql','02_functions.sql','03_supabase.sql'])await db.exec(await sql(f));
  // Reconstruct precisely the previously deployed seed SQL.
  let old=await sql('04_catalog_seed.sql');
  seeds.forEach((id,i)=>{old=old.replaceAll(id,legacy[i]);});
  await db.exec(old);
  const auth='69000000-0000-4000-8000-000000000001';
  await db.query('INSERT INTO auth.users(id) VALUES($1)',[auth]);
  const {id:actor}=(await db.query("SELECT bep_nha.ensure_profile($1,'QA migration') AS id",[auth])).rows[0];
  const {id:space}=(await db.query('SELECT id FROM bep_nha.spaces WHERE owner_id=$1 AND kind=\'personal\'',[actor])).rows[0];
  const userRecipe=(await db.query("INSERT INTO bep_nha.recipes(space_id,created_by,name,visibility,source,base_servings,cook_minutes) VALUES($1,$2,'QA untouched','space','user',1,5) RETURNING id",[space,actor])).rows[0].id;
  const food=(await db.query("SELECT id FROM bep_nha.foods WHERE name='Gạo trắng'")).rows[0].id;
  await db.query('INSERT INTO bep_nha.recipe_ingredients(recipe_id,food_id,quantity_base) VALUES($1,$2,30)',[userRecipe,food]);
  await db.query("INSERT INTO bep_nha.recipe_steps(recipe_id,step_no,instruction) VALUES($1,1,'QA bước')",[userRecipe]);
  await db.query("UPDATE bep_nha.recipes SET validation_status='validated' WHERE id=$1",[userRecipe]);
  const plan=(await db.query("INSERT INTO bep_nha.meal_plans(space_id,created_by,name,source,period_type,start_on,end_on,status) VALUES($1,$2,'QA lịch sử','manual','day',current_date,current_date,'active') RETURNING id",[space,actor])).rows[0].id;
  const meal=(await db.query("INSERT INTO bep_nha.meal_entries(space_id,plan_id,recipe_id,meal_on,slot,servings) VALUES($1,$2,$3,current_date,'lunch',2) RETURNING id",[space,plan,legacy[0]])).rows[0].id;
  const before=(await db.query('SELECT * FROM bep_nha.meal_entry_ingredients WHERE meal_entry_id=$1 ORDER BY food_id',[meal])).rows;
  const userBefore=(await db.query('SELECT * FROM bep_nha.recipes WHERE id=$1',[userRecipe])).rows;
  const mig=await sql('07_v11_recipes.sql');await db.exec(mig);await db.exec(mig);
  const visible=(await db.query("SELECT id FROM bep_nha.recipes WHERE validation_status='validated' ORDER BY id")).rows.map(x=>x.id);
  assert.equal(visible.length,4);assert.ok(seeds.every(x=>visible.includes(x)));assert.ok(visible.includes(userRecipe));
  const retired=(await db.query("SELECT id,validation_status FROM bep_nha.recipes WHERE id=ANY($1::uuid[])",[legacy])).rows;
  assert.deepEqual(retired,[{id:legacy[0],validation_status:'rejected'}]);
  assert.deepEqual((await db.query('SELECT * FROM bep_nha.meal_entry_ingredients WHERE meal_entry_id=$1 ORDER BY food_id',[meal])).rows,before);
  assert.equal((await db.query('SELECT recipe_id FROM bep_nha.meal_entries WHERE id=$1',[meal])).rows[0].recipe_id,legacy[0]);
  assert.deepEqual((await db.query('SELECT * FROM bep_nha.recipes WHERE id=$1',[userRecipe])).rows,userBefore);
  assert.ok((await db.query("SELECT conname FROM pg_constraint WHERE conname='recipes_validated_uuid_v11'")).rows.length===1);
 }finally{await db.close();}
});
test('V11 real HTTP seed detail, recipe text draft/CRUD, atomic plan, shopping, cooked snapshot', {timeout:120000}, async()=>{
 const users=['owner','other'].map((name,i)=>({id:'69000000-0000-4000-8000-00000000000'+(i+1),token:'fixture-'+name,email:name+'@example.test',email_confirmed_at:new Date().toISOString()}));
 const db=await localDb({authUsers:users});const server=createServer(createApp({db,config:{development:true},localUsers:users}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port+'/api/v1';
 const req=async(path,body,method=body?'POST':'GET',status=200,user='owner',key)=>{
  const r=await fetch(base+path,{method,headers:{Authorization:'Bearer fixture-'+user,...(body?{'Content-Type':'application/json'}:{}),...(key?{'Idempotency-Key':key}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const out=await r.json();assert.equal(r.status,status,JSON.stringify(out).slice(0,300));return out;
 };
 try{
  await req('/me');await req('/me',null,'GET',200,'other');const space=(await req('/spaces'))[0].id;const p='/spaces/'+space;
  const cat=await req(p+'/catalog'),rice=cat.foods.find(f=>f.name==='Gạo trắng'),carrot=cat.foods.find(f=>f.name==='Cà rốt');
  const g=cat.units.find(u=>u.symbol==='g'),kg=cat.units.find(u=>u.symbol==='kg'),ml=cat.units.find(u=>u.symbol==='ml');
  const seedList=await req(p+'/recipes');assert.equal(seedList.length,3);
  for(const seed of seedList){const detail=await req(p+'/recipes/'+seed.id);assert.ok(detail.ingredients.length>1);assert.equal(detail.recipe.can_edit,false);await req(p+'/recipes/'+seed.id,null,'DELETE',404);}
  const before=await req(p+'/inventory');
  const draft=await req(p+'/recipe-import',{method:'text',text:recipeText});
  assert.equal(draft.status,'draft');assert.equal(draft.ingredients.length,4);assert.equal(draft.ingredients[0].quantity_base,250);assert.deepEqual(await req(p+'/inventory'),before);
  assert.deepEqual(await req(p+'/recipes'),seedList);
  await req(p+'/recipe-import',{method:'url',url:'https://127.0.0.1'},'POST',422);
  const body={name:'QA recipe import',base_servings:2,cook_minutes:20,visibility:'space',ingredients:[
    {food_id:rice.id,quantity_input:0.25,input_unit_id:kg.id},{food_id:carrot.id,quantity_input:150,input_unit_id:g.id}],steps:['Vo gạo.','Nấu.']};
  const recipe=await req(p+'/recipes',body),detail=await req(p+'/recipes/'+recipe.id);
  assert.equal(detail.recipe.can_edit,true);assert.equal(Number(detail.ingredients.find(i=>i.food_id===rice.id).quantity_base),250);
  await req(p+'/recipes',{...body,ingredients:[body.ingredients[0],body.ingredients[0]]},'POST',422);
  await req(p+'/recipes',{...body,ingredients:[{food_id:rice.id,quantity_input:2,input_unit_id:ml.id}]},'POST',422);
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
  const plan={name:'QA thực đơn',period_type:'day',start_on:day,status:'active'};
  const entry={recipe_id:recipe.id,meal_on:day,slot:'lunch',servings:2};
  const planBefore=await req(p+'/meal-plans');
  await req(p+'/meal-plans/with-entries',{plan,entries:[entry,{...entry,recipe_id:randomUUID()}]},'POST',404);
  assert.deepEqual(await req(p+'/meal-plans'),planBefore);
  const meal=(await req(p+'/meal-plans/with-entries',{plan,entries:[entry]})).entries[0];
  const planned=await req(p+'/meal-entries/'+meal.id+'/ingredients');
  await req(p+'/recipes/'+recipe.id,{...body,name:'QA updated',ingredients:[{food_id:rice.id,quantity_input:0.5,input_unit_id:kg.id},{food_id:carrot.id,quantity_input:300,input_unit_id:g.id}]},'PATCH');
  assert.equal((await req(p+'/recipes/'+recipe.id)).recipe.name,'QA updated');
  assert.deepEqual(await req(p+'/meal-entries/'+meal.id+'/ingredients'),planned);
  // Archive must preserve snapshots, cannot create a new plan from archived recipe.
  await req(p+'/recipes/'+recipe.id,null,'DELETE');await req(p+'/recipes/'+recipe.id,null,'GET',404);
  assert.deepEqual(await req(p+'/meal-entries/'+meal.id+'/ingredients'),planned);
  const shortage=await req(p+'/shortages?from='+day+'&to='+day);
  assert.equal(Number(shortage.find(i=>i.food_id===rice.id).shortage_qty),250);
  const list=(await req(p+'/shopping-lists',{name:'QA mua'})).id;
  await req(p+'/shopping-lists/'+list+'/items/bulk',{items:[
   {food_id:rice.id,quantity_input:0.25,input_unit_id:kg.id},{food_id:carrot.id,quantity_input:150,input_unit_id:ml.id}]},'POST',422);
  assert.equal((await req(p+'/shopping-lists')).items.length,0);
  const {ids}=await req(p+'/shopping-lists/'+list+'/items/bulk',{items:[
   {food_id:rice.id,quantity_input:0.25,input_unit_id:kg.id},{food_id:carrot.id,quantity_input:150,input_unit_id:g.id}]});
  assert.equal(ids.length,2);
  const items=(await req(p+'/shopping-lists')).items;assert.equal(Number(items.find(i=>i.food_id===rice.id).needed_qty_base),250);
  for(const item of items)await req(p+'/shopping-items/'+item.id,{checked:true},'PATCH');
  assert.deepEqual(await req(p+'/inventory'),before);
  await req(p+'/shopping-lists/'+list+'/confirm-purchase',{lines:items.map(item=>({
   food_id:item.food_id,input_unit_id:g.id,quantity_input:Number(item.needed_qty_base),location_id:cat.locations[0].id,acquired_on:day,shopping_item_id:item.id,
  }))},'POST',200,'owner',randomUUID());
  const stocked=await req(p+'/inventory');assert.equal(Number(stocked.summary.find(r=>r.food_id===rice.id).total_qty),250);
  await req(p+'/meal-entries/'+meal.id+'/confirm-cooked',{revision:meal.revision,actual_lines:planned.map(x=>({food_id:x.food_id,used_qty_base:Number(x.planned_qty_base)}))},'POST',200,'owner',randomUUID());
  assert.ok(!(await req(p+'/inventory')).summary.some(r=>r.food_id===rice.id||r.food_id===carrot.id));
 }finally{await new Promise(r=>server.close(r));await db.close();}
});
