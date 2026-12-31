import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { createApp } from "../server/app.mjs";
import { localDb } from "../server/db.mjs";
import { wantsRecipeWeb,planRecipeSearch,searchWebRecipes,recipeWebEnabled } from "../server/recipe-web.mjs";
const sample=(id,title,category,ings)=>Object.assign({idMeal:String(id),strMeal:title,strCategory:category,strArea:"Vietnamese",strInstructions:"Prepare the ingredients and cook until ready."},Object.fromEntries(ings.flatMap((n,i)=>[["strIngredient"+(i+1),n],["strMeasure"+(i+1),"100 g"]])));
const fixture=[
 sample(90001,"Salmon rice","Seafood",["Salmon","Rice"]),
 sample(90002,"Banana milk smoothie","Dessert",["Banana","Milk"]),
 sample(90003,"Carrot rice","Vegan",["Carrots","Rice"]),
 sample(90004,"Tomato rice","Vegan",["Tomato","Rice"]),
 sample(90005,"Chicken rice","Chicken",["Chicken","Rice"]),
 sample(90006,"Vegetable soup","Vegan",["Carrots","Water"]),
];
const generic="bạn có thể gợi ý công thức các món mà không có nguyên liệu sẵn trong kho không";
function fixtureFetch(url,opts,calls=[]){
 const u=new URL(url);calls.push(url);
 assert.equal(u.origin,"https://www.themealdb.com");assert.equal(opts.redirect,"error");
 assert.equal(u.username,"");assert.equal(u.password,"");
 if(u.pathname.endsWith("/filter.php")){
  assert.ok(["Vietnamese","Vegan"].includes(u.searchParams.get("a")??u.searchParams.get("c")));
  return Response.json({meals:fixture.map(f=>({idMeal:f.idMeal,strMeal:f.strMeal}))});
 }
 if(u.pathname.endsWith("/lookup.php")){
  return Response.json({meals:fixture.filter(f=>f.idMeal===u.searchParams.get("i"))});
 }
 throw new Error("Unexpected endpoint");
}
test("Public search intent, constant vocabulary and safe source-only links",async()=>{
 assert.equal(wantsRecipeWeb(generic),true);
 assert.equal(wantsRecipeWeb("tìm công thức trong kho"),false);
 assert.equal(wantsRecipeWeb("không cần tìm trên mạng"),false);
 assert.equal(wantsRecipeWeb("tìm phở bò trên internet"),true);
 assert.deepEqual(planRecipeSearch(generic),{kind:"area",term:"Vietnamese",browse:true});
 assert.deepEqual(planRecipeSearch("tìm phở bò trên internet cho user@example.test"),{kind:"name",term:"Beef pho"});
 assert.deepEqual(planRecipeSearch("gợi ý vài công thức món chay ngoài kho",{plantBasedOnly:true}),{kind:"category",term:"Vegan"});
 assert.equal(planRecipeSearch("tìm công thức món xyz-unknown ngoài kho"),null);
 assert.equal(recipeWebEnabled({host:"0.0.0.0"}),false);
 let calls=[];const config={host:"127.0.0.1",recipeWebFetch:(url,opts)=>fixtureFetch(url,opts,calls)};
 const result=await searchWebRecipes(config,planRecipeSearch(generic),{excludedNames:["Sữa tươi","Chuối"],dislikedNames:["Cá"],likedNames:["Gạo trắng"],groups:[]});
 assert.deepEqual(result.recipes.map(x=>x.title),["Carrot rice","Tomato rice","Chicken rice"]);
 assert.equal(result.recipes.every(r=>/^https:\/\/www\.themealdb\.com\/meal\/\d+$/.test(r.source_url)),true);
 assert(calls.every(x=>!x.includes("user%40")&&!x.includes("Chuoi")&&!x.includes("Sua")));
 const before=calls.length;
 await assert.rejects(searchWebRecipes(config,{kind:"name",term:"secret@address"}),e=>e.providerStatus==="web_query_unsupported");
 assert.equal(calls.length,before);
 const vegan=await searchWebRecipes(config,{kind:"category",term:"Vegan"},{plantBasedOnly:true});
 assert(vegan.recipes.every(x=>x.category==="Vegan"));
 await assert.rejects(searchWebRecipes({...config,recipeWebEnabled:false},planRecipeSearch(generic)),e=>e.providerStatus==="web_disabled");
});
test("Actual Bếp Nhà HTTP route finds online recipes for empty stock, reflects private preferences, preserves guide and pantry, does not write recipes",async t=>{
 const model="qwen3:4b-instruct", user={id:randomUUID(),email:"web-fixture@example.test",token:"web-fixture-"+randomUUID(),email_confirmed_at:new Date().toISOString(),user_metadata:{display_name:"Web Fixture"}};
 const db=await localDb({authUsers:[user]});let calls=[],mode="good",modelCalls=0;
 const cfg={development:true,host:"127.0.0.1",recipeWebEnabled:true,ollamaLocalEnabled:true,ollamaNoCloud:true,ollamaModel:model,
  recipeWebFetch:async(url,opts)=>{if(mode==="unavailable")throw Error("offline");return fixtureFetch(url,opts,calls)},
  ollamaFetch:async(url,opts)=>{
    if(String(url).endsWith("/api/tags"))return Response.json({models:[{name:model,model,digest:"a".repeat(64),size:2500000000,details:{format:"gguf"}}]});
    modelCalls++;const body=JSON.parse(opts.body);
    assert.ok(body.format.properties.items);
    const raw=body.messages.at(-1).content, ctx=JSON.parse(raw.slice(raw.indexOf("\n")+1));
    assert.deepEqual(Object.keys(ctx).sort(),["plant_based_only","recipes"]);
    assert(ctx.recipes.every(r=>!r.title.includes("Banana")));
    assert(!raw.includes(user.email)&&!raw.includes(user.id)&&!raw.includes("Web Fixture")&&!raw.includes("Sữa tươi")&&!raw.includes("Chuối"));
    return Response.json({model,done:true,message:{role:"assistant",content:JSON.stringify({items:ctx.recipes.map(r=>({id:r.id,title_vi:r.title==="Carrot rice"?"Cơm cà rốt":"Món tham khảo",brief_vi:"Sơ chế rồi nấu chín."}))})}});
  }};
 const server=createServer(createApp({db,config:cfg,localUsers:[user]}));
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 t.after(async()=>{await new Promise(r=>server.close(r));await db.close()});
 const base="http://127.0.0.1:"+server.address().port+"/api/v1";
 const api=async(path,body,method=body===undefined?"GET":"POST")=>{
  const r=await fetch(base+path,{method,headers:{Authorization:"Bearer "+user.token,"Content-Type":"application/json","Idempotency-Key":randomUUID()},...(body===undefined?{}:{body:JSON.stringify(body)})});const d=await r.json();assert.equal(r.status,200,JSON.stringify(d));return d;
 };
 await api("/me");
 const s=(await api("/spaces")).find(x=>x.kind==="personal").id,p="/spaces/"+s;
 const catalog=await api(p+"/catalog");
 for(const [name,preference] of [["Cá","dislike"],["Sữa tươi","avoid"],["Chuối","avoid"],["Gạo trắng","like"]]){
  const food=catalog.foods.find(f=>f.name===name);
  assert.ok(food,name);
  await api(p+"/preferences/foods",{food_id:food.id,preference},"PUT");
 }
 const pantry=await api(p+"/inventory"),recipes=await api(p+"/recipes");
 const cid=(await api(p+"/ai-conversations",{title:"Public recipe test"})).id;
 const ask=(content,extra={})=>api(p+"/ai-conversations/"+cid+"/messages",{content,servings:2,goal:"no_purchase",allow_provider:true,...extra});
 const r=await ask(generic);
 assert.equal(r.structured_result.provider,"web");
 assert.equal(r.structured_result.provider_status,"web_sources");
 assert.equal(r.structured_result.snapshot_date,null);
 assert.equal(r.structured_result.recipe_draft,undefined);
 assert.deepEqual(r.structured_result.ranked,[]);
 assert.equal(r.structured_result.web_translated,false);
 assert(r.structured_result.web_recipes.every(c=>!c.title_vi&&typeof c.instructions==="string"));
 assert.deepEqual(r.structured_result.web_recipes.map(c=>c.title),["Carrot rice","Tomato rice","Chicken rice"]);
 assert.match(r.content,/không phụ thuộc/);assert.equal(modelCalls,0);
 assert(calls.every(u=>!u.includes(user.id)&&!u.includes("Sữa")&&!u.includes("Chuối")));
 const guide=await ask("giới thiệu cho tôi bạn có thể giúp gì trong app này");
 assert.equal(guide.structured_result.provider,"guide");
 assert.deepEqual(await api(p+"/recipes"),recipes);
 assert.deepEqual(await api(p+"/inventory"),pantry);
 mode="unavailable";
 const down=await ask("Tìm vài món trên mạng",{recipe_source:"web"});
 assert.equal(down.structured_result.provider_status,"web_unavailable");
 assert.deepEqual(down.structured_result.web_recipes,[]);assert.match(down.content,/không bịa/);
 assert.equal(modelCalls,0);
 assert.deepEqual(down.structured_result.ranked,[]);
});
