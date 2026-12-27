import test from 'node:test';import assert from 'node:assert/strict';
import {generateRecipeDraft,validateRecipeDraft} from '../server/recipe-ai.mjs';
const foods=[{id:'private-food-id-1',name:'Cà rốt',unit_symbol:'g',known_available_qty:200},{id:'private-food-id-2',name:'Trứng gà',unit_symbol:'quả',known_available_qty:2}];
const valid={name:'Trứng xào cà rốt',cook_minutes:15,ingredients:[{food_code:'F1',unit_symbol:'g',quantity_base:100,optional:false},{food_code:'F2',unit_symbol:'quả',quantity_base:2,optional:false}],steps:['Sơ chế nguyên liệu.','Nấu chín hoàn toàn.']};
test('AI draft maps ephemeral codes to real catalog only; no stock writes',()=>{const r=validateRecipeDraft(valid,foods,{servings:2,strictNoPurchase:true});assert.equal(r.status,'draft');assert.equal(r.source,'ai');assert.equal(r.base_servings,2);assert.equal(r.ingredients[0].food_id,foods[0].id);});
test('reject unknown/duplicate codes, wrong unit, nonpositive qty, shortage, no required ingredients',()=>{
 for(const ing of [[{...valid.ingredients[0],food_code:'F9'}],[valid.ingredients[0],valid.ingredients[0]],[{...valid.ingredients[0],unit_symbol:'ml'}],[{...valid.ingredients[0],quantity_base:0}],[{...valid.ingredients[0],quantity_base:201}],[{...valid.ingredients[0],optional:true}]])assert.throws(()=>validateRecipeDraft({...valid,ingredients:ing},foods,{servings:2,strictNoPurchase:true}));
 assert.throws(()=>validateRecipeDraft(valid,foods,{servings:2,maxMinutes:10}));
});
test('explicit consent and configured key; no UUIDs to provider; malformed output refused',async()=>{let calls=0;const fetcher=async(url,options)=>{calls++;assert(!options.body.includes('private-food-id'));assert.match(options.body,/"food_code"/);assert.match(JSON.parse(options.body).contents[0].parts[0].text,/"F1"/);return new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify(valid)}]}}]}),{status:200})};
 const c={geminiKey:'fake-test-only',geminiModel:'synthetic-model'};const args={question:'Thử',goal:'no_purchase',servings:2,foods,allowProvider:true};
 await assert.rejects(()=>generateRecipeDraft(c,{...args,allowProvider:false},fetcher));await assert.rejects(()=>generateRecipeDraft({},args,fetcher));assert.equal(calls,0);
 const out=await generateRecipeDraft(c,args,fetcher);assert.equal(calls,1);assert.equal(out.name,valid.name);
 await assert.rejects(()=>generateRecipeDraft(c,args,async()=>new Response(JSON.stringify({candidates:[{content:{parts:[{text:'not valid json'}]}}]}),{status:200})));
});
