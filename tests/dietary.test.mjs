import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDietaryRestrictions as groups,parseExactFoodRestrictions as exact,classifyFood,foodRule,effectiveRules,recipeRule} from '../shared/dietary.mjs';
test('Vietnamese explicit group restrictions, no accidental match cá/cà or negation',()=>{
 assert.deepEqual(groups('Hôm nay nấu cho 3 người, không cá, không cay, dưới 30 phút'),['fish','spicy']);
 assert.deepEqual(groups('Tôi kiêng hải sản'),['seafood']);
 for(const q of ['Tôi không ăn cà rốt','khong an ca rot','không ăn cá hồi','cá có cay không?','không kiêng cá','món cá hấp'])assert.deepEqual(groups(q),[],q);
});
test('Longest catalog exact match and explicit lists; unaccented aliases do not confuse carrot and fish',()=>{
 const foods=['Cá','Cá hồi','Cà rốt','Trứng gà','Cà chua'].map((name,i)=>({name,id:String(i)}));
 assert.deepEqual(exact('không ăn cà rốt',foods),['2']);
 assert.deepEqual(exact('không ăn cá hồi',foods),['1']);
 assert.deepEqual(exact('không ăn trứng gà và cà chua',foods),['3','4']);
 assert.deepEqual(exact('khong an ca rot',foods),['2']);
 assert.deepEqual(exact('không kiêng cá',foods),[]);
 assert.deepEqual(exact('không ăn cá',foods),[],'do not duplicate inferred group as a permanent chip');
 assert.deepEqual(groups('không ăn ớt chuông'),[]);
 assert.deepEqual(groups('không dùng nước mắm'),[]);
});
test('Group classifier conservatively detects fish products and hot seasonings without overmatching nonhot pepper or Vietnamese vegetables',()=>{
 assert.deepEqual(classifyFood('Cà rốt').groups,[]);
 assert.deepEqual(classifyFood('Nước mắm').groups,['fish','seafood']);
 assert.deepEqual(classifyFood('Tương ớt').groups,['spicy']);
 assert.deepEqual(classifyFood('Ớt chuông').groups,[]);
 assert.ok(classifyFood('Nước mắm chay').unknown);
 assert.ok(classifyFood('Nước mắm chay và cá hồi').groups.includes('fish'));
 assert.ok(classifyFood('Ớt chuông và ớt').groups.includes('spicy'));
 assert.ok(!classifyFood('Mục tiêu nấu gà').groups.length);
});
test('Known exclusion vs ambiguous composite vs steps-only review vs positive control',()=>{
 const rules=effectiveRules([],['fish','spicy']);
 const base={id:'1',name:'Gà hấp'};
 assert.equal(foodRule({name:'Cá hồi'},rules).status,'excluded');
 assert.equal(foodRule({name:'Sốt BBQ'},rules).status,'review');
 assert.equal(foodRule({name:'Nước mắm chay'},rules).status,'review');
 assert.equal(recipeRule(base,[{food_name:'Thịt gà'}],[{instruction:'Thêm ớt bột'}],rules).status,'review');
 assert.equal(recipeRule({name:'Gà gừng'},[{food_name:'Thịt gà'},{food_name:'Gừng'}],['Nấu chín'],rules).status,'clear');
 assert.equal(recipeRule(base,[{food_name:'Thịt gà'},{food_name:'Cá hồi',optional:true}],[],rules).status,'excluded');
});
