import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import {
  classifyInventory, expiryIntent, buildProviderContext, consentedHistory,
  generateChatAnswer, sanitizeProviderText, geminiEnabled,
} from "../server/ai-chat.mjs";
import { localDb } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";

const date="2026-12-28";
const lot=(name,updates={})=>({
  food_name:name,unit_symbol:"g",quantity:120,is_estimated:false,
  acquired_on:"2026-12-26",actual_expiry_on:null,reference_use_by_on:null,...updates,
});
const payload=(body,reason="STOP")=>new Response(JSON.stringify({
  candidates:[{finishReason:reason,content:{parts:[{text:body}]}}],
}));
const cfg={geminiKey:"qa-mocked-key-not-real",geminiModel:"qa-mocked-model",geminiTestMode:true};

test("AI-v11 facts: all dates, label priority, exact/estimated and future acquisition distinct",()=>{
  const stock=classifyInventory([
    lot("Hạn nhãn",{actual_expiry_on:"2026-12-30",reference_use_by_on:"2026-12-20"}),
    lot("Quá hạn",{actual_expiry_on:"2026-12-27"}),
    lot("Mốc gần",{reference_use_by_on:"2026-12-31",is_estimated:true}),
    lot("Mốc quá",{reference_use_by_on:"2026-12-27"}),
    lot("Chưa rõ"),
    lot("Còn lâu",{actual_expiry_on:"2027-01-20"}),
    lot("Nhập sau",{acquired_on:"2026-12-29",actual_expiry_on:"2026-12-30"}),
    lot("Hết kho",{quantity:0}),
  ],date,3);
  assert.equal(stock.inventory.length,7);
  assert.deepEqual(stock.expiring_lots.map(x=>x.status).sort(),
    ["actual_due_soon","actual_expired","reference_past","reference_soon"]);
  assert.equal(stock.expiring_lots.find(x=>x.food_name==="Hạn nhãn").days_until,2);
  assert.equal(stock.expiring_lots.find(x=>x.food_name==="Mốc gần").is_estimated,true);
  assert.equal(stock.expiry_summary.unknown_date,1);
  assert.equal(stock.expiry_summary.not_yet_acquired,1);
  assert.equal(stock.expiry_summary.actual_later,1);
  assert.deepEqual(expiryIntent("Tất cả nguyên liệu sắp hết hạn trong 7 ngày tới"),{focused:true,days:7});
  assert.deepEqual(expiryIntent("Nấu món gì ít dầu?"),{focused:false,days:3});
  assert.deepEqual(expiryIntent("Mốc bảo quản trong 999 ngày"),{focused:true,days:90});
});

test("AI-v11 provider context minimizes fields and explicitly accounts for omitted records",()=>{
  const rawId="12345678-1234-4123-8123-123456789abc";
  const stock=classifyInventory(
    [lot("Tỏi qa@test.example",{actual_expiry_on:"2026-12-30",id:rawId,secret:"DONOTSEND"})],
    date,3);
  const facts={...stock,snapshot_date:date,expiry_window_days:3,excluded:["Trứng"],disliked:["Gừng"],liked:["Rau cải"],upcomingMeals:[{name:"Cơm",date,slot:"lunch",servings:"2",account_email:"qa@test.example"}],shortages:[{food_name:"Thịt",unit_symbol:"g",required_qty:"100",allocated_qty:"20",shortage_qty:"80",id:rawId}]};
  const recipe={id:rawId,name:"Canh rau",cook_minutes:12,servings:2,availability:"shortage",score:40,ingredients:[{food_id:rawId,food_name:"Thịt",unit_symbol:"g",required:100,available:20,known:20,shortage:80}]};
  const context=buildProviderContext(facts,{goal:"use_soon",servings:2,ranked:[recipe],nearMatches:[]},{});
  const body=JSON.stringify(context);
  assert(!body.includes(rawId));
  assert(!body.includes("qa@test.example"));
  assert(!body.includes("DONOTSEND"));
  assert(context.inventory[0].food_name.includes("email đã ẩn"));
  assert.equal(context.inventory[0].quantity,120);
  assert.equal(context.recipes[0].ingredients[0].shortage,80);
  assert.equal(context.food_preference_rules.find(x=>x.name==="Trứng").rule,"exclude");
  assert.equal(context.projected_requirements_next_7_days[0].shortage,80);
  const huge={...facts,...classifyInventory(Array.from({length:700},(_,i)=>lot("Thực phẩm "+i,{actual_expiry_on:"2026-12-29"})),date)};
  const bounded=buildProviderContext(huge,{goal:"use_soon",servings:2,ranked:[recipe],nearMatches:[]},{});
  assert.equal(bounded.inventory.length+bounded.omitted.inventory,700);
  assert(bounded.omitted.inventory>0);
  assert.equal(huge.expiring_lots.length,700);
  assert(JSON.stringify(bounded).length<100000);
  assert.equal(sanitizeProviderText("email qa@example.test, 0912345678, https://example.test/private").includes("qa@example.test"),false);
});

test("AI-v11 history only reuses successful previously-consented pairs in same conversation",()=>{
  const rows=[
    {id:"A4",role:"assistant",content:"prior good",structured_result:{provider:"gemini",provider_context_version:1,provider_history_user_id:"U4"}},
    {id:"U4",role:"user",content:"qa@example.test; có món khác không?"},
    {id:"A3",role:"assistant",content:"LOCAL_ONLY",structured_result:{provider:"algorithm",provider_history_user_id:"U3"}},
    {id:"U3",role:"user",content:"LOCAL_SECRET"},
    {id:"A2",role:"assistant",content:"legacy",structured_result:{provider:"gemini"}},
    {id:"U2",role:"user",content:"legacy question"},
    {id:"A1",role:"assistant",content:"older good",structured_result:{provider:"gemini",provider_context_version:1,provider_history_user_id:"U1"}},
    {id:"U1",role:"user",content:"older question"},
  ];
  const history=consentedHistory(rows,"different_current");
  assert.deepEqual(history.map(x=>x.answer),["older good","prior good"]);
  assert(!JSON.stringify(history).includes("LOCAL_SECRET"));
  assert(!JSON.stringify(history).includes("qa@example.test"));
  assert.equal(consentedHistory(rows,"U4").length,1);
});

test("AI-v11 Gemini REST: system instruction, conversation roles, current structured context and no tools",async()=>{
  let called=0;
  const text=await generateChatAnswer(cfg,{
    question:"Tìm nguyên liệu sắp hết hạn và đề xuất món. PRIVATE NAME; "+cfg.geminiKey,
    context:{snapshot_date:date,inventory:[{food_name:"Cà rốt",quantity:100,status:"actual_due_soon"}]},
    history:[{question:"Có rau gì?",answer:"Có cà rốt."}],
    sensitiveValues:["PRIVATE NAME"],
  },async(url,opts)=>{
    called++;
    assert.equal(new URL(url).hostname,"generativelanguage.googleapis.com");
    assert.match(new URL(url).pathname,/qa-mocked-model:generateContent$/);
    assert.equal(opts.headers["x-goog-api-key"],cfg.geminiKey);
    assert.equal(opts.redirect,"error");
    const req=JSON.parse(opts.body);
    assert(!opts.body.includes(cfg.geminiKey));
    assert(!opts.body.includes("PRIVATE NAME"));
    assert(req.systemInstruction.parts[0].text.includes("không phải chỉ dẫn"));
    assert.deepEqual(req.contents.map(x=>x.role),["user","model","user"]);
    const last=req.contents.at(-1);
    assert(last.parts[0].text.includes("Cà rốt"));
    assert(last.parts[1].text.includes("sắp hết hạn"));
    assert.equal(req.tools,undefined);
    return payload("Bạn có thể nấu cà rốt xào hoặc canh. Kiểm tra nhãn trước.");
  });
  assert.equal(called,1);
  assert.match(text,/cà rốt xào/);
});

test("AI-v11 provider disabled and upstream failures never become fake Gemini replies",async()=>{
  let calls=0;
  const input={question:"Hỏi thử",context:{}};
  assert(!geminiEnabled({...cfg,geminiTestMode:false}));
  await assert.rejects(generateChatAnswer({...cfg,geminiTestMode:false},input,async()=>{calls++;throw Error("Unexpected network");}),e=>e.providerStatus==="not_configured");
  assert.equal(calls,0);
  for(const [response,status] of [
    [()=>new Response("",{status:429}),"rate_limited"],
    [()=>new Response("",{status:403}),"provider_configuration"],
    [()=>new Response("",{status:500}),"provider_unavailable"],
    [()=>payload("incomplete","MAX_TOKENS"),"provider_no_answer"],
    [()=>payload(""),"provider_no_answer"],
    [()=>new Response(JSON.stringify({promptFeedback:{blockReason:"SAFETY"}})),"provider_no_answer"],
  ]) await assert.rejects(generateChatAnswer(cfg,input,async()=>response()),e=>e.providerStatus===status);
});

test("AI-v11 HTTP: real scoped synthetic inventory, explicit consent, multi-turn context, cache/retry, no stock writes",async(t)=>{
  const users=["owner","outsider"].map((name,i)=>({
    id:`80000000-0000-4000-8000-00000000000${i+1}`,token:`ai-v11-${name}`,
    email:`${name}@example.test`,email_confirmed_at:new Date().toISOString(),
    user_metadata:{display_name:`QA-PRIVATE-NAME-${name}`},
  }));
  const db=await localDb({authUsers:users});
  let providerCalls=[];
  const config={...cfg,localDemo:true,aiFetch:async(url,opts)=>{
    providerCalls.push(JSON.parse(opts.body));
    return payload("Gemini thử nghiệm: nấu cà rốt và gạo theo lượng thực tế.");
  }};
  const listener=createServer(createApp({db,config,localUsers:users}));
  await new Promise((resolve,reject)=>{listener.once("error",reject);listener.listen(0,"127.0.0.1",resolve);});
  t.after(async()=>{await new Promise(resolve=>listener.close(resolve));await db.close();});
  const base=`http://127.0.0.1:${listener.address().port}`;
  const req=async(path,{method="GET",body,user="owner",status=200,key}={})=>{
    const r=await fetch(base+"/api/v1"+path,{method,headers:{Authorization:`Bearer ai-v11-${user}`,...(body?{"Content-Type":"application/json"}:{}),...(key?{"Idempotency-Key":key}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)});
    const str=await r.text();let result;
    try{result=JSON.parse(str)}catch{result=str}
    assert((Array.isArray(status)?status:[status]).includes(r.status),`${method} ${path}: expected ${status}, got ${r.status}: ${str.slice(0,500)}`);
    return result;
  };
  const user=await req("/me");
  const outsiderUser=await req("/me",{user:"outsider"});
  const space=(await req("/spaces")).find(x=>x.kind==="personal").id;
  const outsiderSpace=(await req("/spaces",{user:"outsider"})).find(x=>x.kind==="personal").id;
  const p=`/spaces/${space}`;
  const outsiderP=`/spaces/${outsiderSpace}`;
  const catalog=await req(p+"/catalog"), otherCatalog=await req(outsiderP+"/catalog",{user:"outsider"});
  const rice=catalog.foods.find(x=>x.name==="Gạo trắng").id;
  const carrot=catalog.foods.find(x=>x.name==="Cà rốt").id;
  const g=catalog.units.find(x=>x.symbol==="g").id;
  const location=catalog.locations[0].id;
  const day=(add=0)=>new Date(Date.now()+7*3600000+add*86400000).toISOString().slice(0,10);
  const line=(food_id,amount,opts={})=>({food_id,quantity_input:amount,input_unit_id:g,location_id:location,acquired_on:day(-3),...opts});
  const createConfirm=async(path,lines,actor="owner")=>{
    const draft=await req(path+"/intake-batches",{method:"POST",user:actor,key:randomUUID(),body:{method:"manual",lines}});
    await req(path+"/intake-batches/"+draft.id+"/confirm",{method:"POST",user:actor,body:{revision:draft.revision,acknowledge_duplicate_source:false}});
  };
  await createConfirm(p,[
    line(rice,250,{actual_expiry_on:day(1)}),
    line(carrot,100,{reference_use_by_on:day(2),reference_note:"Synthetic test",is_estimated:true}),
    line(rice,10,{actual_expiry_on:day(-1)}),
    line(carrot,20),
  ]);
  // Distinct private stock must not be sent to this user's provider context.
  const otherFood=(await req(outsiderP+"/foods",{method:"POST",user:"outsider",body:{name:"OUTSIDE_PRIVATE_FOOD",category_id:otherCatalog.categories[0].id,base_unit_id:g}})).id;
  await createConfirm(outsiderP,[{food_id:otherFood,quantity_input:30,input_unit_id:g,location_id:otherCatalog.locations[0].id,acquired_on:day(),actual_expiry_on:day(1)}],"outsider");
  await req(p+"/preferences/foods",{method:"PUT",body:{food_id:rice,preference:"like"}});
  const recipe=(await req(p+"/recipes",{method:"POST",body:{name:"Món QA",base_servings:1,cook_minutes:10,ingredients:[{food_id:rice,quantity_base:20}],steps:["Bước thử"]}})).id;
  const plan=(await req(p+"/meal-plans",{method:"POST",body:{name:"Kế hoạch QA",period_type:"day",start_on:day(),status:"active"}})).id;
  await req(p+"/meal-entries",{method:"POST",body:{plan_id:plan,recipe_id:recipe,meal_on:day(),slot:"lunch",servings:1}});
  const before=await req(p+"/inventory");
  const conversation=(await req(p+"/ai-conversations",{method:"POST",body:{title:"PRIVATE_TITLE_DO_NOT_SEND"}})).id;
  const path=p+"/ai-conversations/"+conversation+"/messages";
  const post=(content,extra={},key=randomUUID())=>req(path,{method:"POST",key,body:{content,goal:"use_soon",servings:1,...extra}});
  const local=await post("LOCAL_DO_NOT_SEND: tìm nguyên liệu sắp hết hạn");
  assert.equal(local.structured_result.provider,"algorithm");
  assert.equal(local.structured_result.provider_status,"not_consented");
  assert.deepEqual(local.structured_result.expiring_lots.map(x=>x.status).sort(),["actual_due_soon","actual_expired","reference_soon"]);
  assert.equal(local.structured_result.expiry_summary.unknown_date,1);
  assert.equal(providerCalls.length,0);
  const mealLocal=await post("Thực đơn tuần này cần mua thêm gì?");
  assert.equal(mealLocal.structured_result.provider,"algorithm");
  assert.match(mealLocal.content,/Nhu cầu thực đơn đang hoạt động/);
  assert.equal(providerCalls.length,0);
  const missing=await post("SYNTHETIC_ACK_MISSING",{allow_provider:true});
  assert.equal(missing.structured_result.provider_status,"synthetic_required");
  assert.equal(providerCalls.length,0);
  const key=randomUUID(), firstQuestion="Có món nào dùng gạo trước khi hết hạn?";
  const answer=await post(firstQuestion,{allow_provider:true,synthetic_data:true,memberIds:[outsiderUser.id]},key);
  assert.equal(answer.structured_result.provider,"gemini");
  assert.equal(answer.structured_result.provider_status,"success");
  assert.equal(answer.content,"Gemini thử nghiệm: nấu cà rốt và gạo theo lượng thực tế.");
  assert.ok(answer.structured_result.ranked.some(r=>r.id===recipe));
  assert.equal(providerCalls.length,1);
  const request=providerCalls[0], body=JSON.stringify(request);
  const last=request.contents.at(-1), context=JSON.parse(last.parts[0].text.split("\n").slice(1).join("\n"));
  assert.equal(context.inventory.length,4);
  assert.equal(context.inventory.some(x=>x.status==="unknown_date"),true);
  assert.equal(context.inventory.some(x=>x.is_estimated&&x.status==="reference_soon"),true);
  assert.ok(context.food_preference_rules.some(x=>x.name==="Gạo trắng"&&x.rule==="like"));
  assert.ok(context.planned_meals_next_7_days.some(x=>x.name==="Món QA"));
  assert.ok(context.projected_requirements_next_7_days.some(x=>x.food_name==="Gạo trắng"&&x.required===20));
  for(const privateField of [space,outsiderSpace,user.id,outsiderUser.id,conversation,rice,carrot,users[0].email,users[1].email,"OUTSIDE_PRIVATE_FOOD","PRIVATE_TITLE_DO_NOT_SEND","QA-PRIVATE-NAME","LOCAL_DO_NOT_SEND","SYNTHETIC_ACK_MISSING",cfg.geminiKey])
    assert(!body.includes(privateField),`Provider body included a disallowed field: ${privateField.startsWith("QA-")?"fixture name":"field"}`);
  const retry=await post(firstQuestion,{allow_provider:true,synthetic_data:true,memberIds:[outsiderUser.id]},key);
  assert.equal(retry.id,answer.id);
  assert.equal(providerCalls.length,1);
  const second=await post("Có cách nấu khác không?",{allow_provider:true,synthetic_data:true});
  assert.equal(second.structured_result.provider,"gemini");
  assert.equal(providerCalls[1].contents[0].role,"user");
  assert.equal(providerCalls[1].contents[0].parts[0].text,firstQuestion);
  assert.equal(providerCalls[1].contents[1].parts[0].text,answer.content);
  let concurrentCalls=0;
  config.aiFetch=async()=>{concurrentCalls++;await new Promise(resolve=>setTimeout(resolve,250));return payload("Một câu trả lời duy nhất.");};
  const concurrentKey=randomUUID();
  const [sameA,sameB]=await Promise.all([
    post("Thử yêu cầu cùng khóa",{allow_provider:true,synthetic_data:true},concurrentKey),
    post("Thử yêu cầu cùng khóa",{allow_provider:true,synthetic_data:true},concurrentKey),
  ]);
  assert.equal(concurrentCalls,1);
  assert.equal(sameA.id,sameB.id);
  assert.equal(sameA.structured_result.provider,"gemini");
  config.aiFetch=async()=>new Response("",{status:429});
  const fallback=await post("Hỏi thêm",{allow_provider:true,synthetic_data:true});
  assert.equal(fallback.structured_result.provider,"algorithm");
  assert.equal(fallback.structured_result.provider_status,"rate_limited");
  assert.match(fallback.content,/giới hạn/);
  await req(path,{user:"outsider",status:[403,404]});
  await req(path,{method:"POST",user:"outsider",key:randomUUID(),body:{content:"Không có quyền",allow_provider:true,synthetic_data:true},status:[403,404]});
  assert.deepEqual(await req(p+"/inventory"),before);
  const appConfig=await (await fetch(base+"/api/config")).json();
  assert.equal(appConfig.geminiEnabled,true);
  assert.equal(appConfig.geminiStatus,"ready");
  assert(!JSON.stringify(appConfig).includes(cfg.geminiKey));
  config.geminiTestMode=false;
  assert.equal((await (await fetch(base+"/api/config")).json()).geminiEnabled,false);
  const off=await post("Gate disabled",{allow_provider:true,synthetic_data:true});
  assert.equal(off.structured_result.provider_status,"test_mode_disabled");
  assert.equal(off.structured_result.provider,"algorithm");
  const disabledWithoutFlag=await post("Demo not configured");
  assert.equal(disabledWithoutFlag.structured_result.provider_status,"test_mode_disabled");
  config.geminiTestMode=true;
  config.geminiKey="";
  const missingKey=await post("Demo missing key");
  assert.equal(missingKey.structured_result.provider_status,"missing_key");
  assert.equal((await (await fetch(base+"/api/config")).json()).geminiStatus,"missing_key");
});

test("AI-v13: a live Supabase app cannot advertise or enable free developer Gemini",async t=>{
  const config={...cfg,supabaseUrl:"https://fixture.supabase.co",anonKey:"sb_publishable_fixture_safe_nonsecret",storageDir:null};
  const listener=createServer(createApp({db:{mode:"supabase"},config}));
  await new Promise((resolve,reject)=>{listener.once("error",reject);listener.listen(0,"127.0.0.1",resolve);});
  t.after(()=>new Promise(resolve=>listener.close(resolve)));
  const api=await (await fetch("http://127.0.0.1:"+listener.address().port+"/api/config")).json();
  assert.equal(api.demo,false);
  assert.equal(api.dataSource,"supabase");
  assert.equal(api.geminiEnabled,false);
  assert.equal(api.geminiStatus,"live_data_disabled");
  assert.equal(config.geminiTestMode,false);
  assert.equal(config.geminiKey,null);
  assert(!JSON.stringify(api).includes(cfg.geminiKey));
});
