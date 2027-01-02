import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {createApp} from '../server/app.mjs';
import {localDb} from '../server/db.mjs';

test('Recipe save registers absent ingredients atomically without inventory movement; existing names reused, unauthorized access blocked',async t=>{
 const users=['owner','other'].map(n=>({id:randomUUID(),email:n+'@example.test',token:'fixture-'+randomUUID(),email_confirmed_at:new Date().toISOString(),user_metadata:{display_name:n}}));
 const db=await localDb({authUsers:users});
 const server=createServer(createApp({db,config:{development:true,host:'127.0.0.1'},localUsers:users}));await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await new Promise(r=>server.close(r));await db.close()});
 const api=async(path,body,method=body===undefined?'GET':'POST',status=200,user=0)=>{
  const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/v1'+path,{method,headers:{Authorization:'Bearer '+users[user].token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const data=await r.json();assert.equal(r.status,status,JSON.stringify(data));return data;
 };
 await api('/me');await api('/me',undefined,'GET',200,1);
 const p='/spaces/'+(await api('/spaces')).find(x=>x.kind==='personal').id,other='/spaces/'+(await api('/spaces',undefined,'GET',200,1)).find(x=>x.kind==='personal').id;
 const cat=await api(p+'/catalog'),stock=await api(p+'/inventory'),g=cat.units.find(u=>u.symbol==='g').id,kg=cat.units.find(u=>u.symbol==='kg').id,ml=cat.units.find(u=>u.symbol==='ml').id,category=cat.categories.find(c=>c.name==='Thịt và cá').id;
 const newFood=(name,quantity=.3,input=kg)=>({new_food:{name,category_id:category,base_unit_id:g},quantity_input:quantity,input_unit_id:input,optional:false});
 const recipe=(ingredients,name='Sườn sốt chua ngọt')=>({name,base_servings:2,cook_minutes:35,visibility:'space',source:'ai',ingredients,steps:['Sơ chế nguyên liệu và nấu chín.']});
 const saved=await api(p+'/recipes',recipe([newFood('Sườn heo'),newFood('Giấm thử',20,g)]));
 const catalog=await api(p+'/catalog'),rib=catalog.foods.find(f=>f.name==='Sườn heo');
 assert(rib);const detail=await api(p+'/recipes/'+saved.id);assert.equal(Number(detail.ingredients.find(x=>x.food_id===rib.id).quantity_base),300);
 assert.deepEqual(await api(p+'/inventory'),stock);assert(!(await api(other+'/catalog',undefined,'GET',200,1)).foods.some(f=>f.id===rib.id));
 const second=await api(p+'/recipes',recipe([newFood('SƯỜN HEO')],'Sườn kho'));
 assert.equal((await api(p+'/recipes/'+second.id)).ingredients[0].food_id,rib.id);
 await api(p+'/recipes',recipe([newFood('Rollback test'),newFood('Sai đơn vị',1,ml)]),'POST',422);
 assert(!(await api(p+'/catalog')).foods.some(f=>f.name==='Rollback test'||f.name==='Sai đơn vị'));
 await api(p+'/recipes',recipe([newFood('Trùng test'),newFood('TRÙNG TEST')]),'POST',422);
 assert(!(await api(p+'/catalog')).foods.some(f=>f.name==='Trùng test'));
 await api(p+'/recipes',recipe([newFood('Không được tạo')]),'POST',403,1);
 await api(p+'/recipes/'+saved.id,recipe([newFood('Sườn heo',.4),newFood('Hành tím mới',30,g)]),'PATCH');
 assert.equal(Number((await api(p+'/recipes/'+saved.id)).ingredients.find(x=>x.food_id===rib.id).quantity_base),400);
 assert.deepEqual(await api(p+'/inventory'),stock);
});
