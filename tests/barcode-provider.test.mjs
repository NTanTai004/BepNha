import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isValidGTIN,lookupOpenFoodFacts} from '../server/barcode-provider.mjs';
const code='3017620422003';
test('GTIN check digit validation; invalid never sends request',async()=>{
 assert.equal(isValidGTIN(code),true); assert.equal(isValidGTIN('3017620422009'),false);
 let calls=0; const r=await lookupOpenFoodFacts('000001',{fetcher:async()=>{calls++},cacheEnabled:false}); assert.equal(calls,0); assert.equal(r.actual_expiry_on,null);
});
test('known external barcode suggests name only; no invented date/quantity/food ID',async()=>{
 const r=await lookupOpenFoodFacts(code,{cacheEnabled:false,fetcher:async(url,opts)=>{
  assert.equal(url.hostname,'world.openfoodfacts.org');assert.equal(url.searchParams.get('fields'),'product_name,product_name_vi,brands,quantity');assert.match(opts.headers['User-Agent'],/^BepNha/);
  return new Response(JSON.stringify({status:1,product:{product_name:'Sản phẩm thử',brands:'Tên hãng',quantity:'200 g',expiration_date:'2099-01-01'}}),{status:200});
 }});
 assert.equal(r.found,true);assert.equal(r.product_name,'Sản phẩm thử');assert.equal(r.actual_expiry_on,null);assert.equal(r.food_id,null);assert.equal(r.package_quantity,null);assert.equal(r.package_label,'200 g');
});
test('404, unavailable and ambiguous fields use explicit fallback',async()=>{
 for(const [fetcher,reason] of [[async()=>new Response('',{status:404}),'not_found'],[async()=>new Response('',{status:429}),'provider_unavailable'],[async()=>{throw Error('timeout')},'provider_unavailable'],[async()=>new Response(JSON.stringify({status:1,product:{}})),'not_found']]){
  const r=await lookupOpenFoodFacts(code,{fetcher,cacheEnabled:false});assert.equal(r.found,false);assert.equal(r.reason,reason);assert.equal(r.actual_expiry_on,null);
 }
});
