// Flexible planner: real local HTTP + restricted PGlite schema. No real data.
import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {localDb,one} from "../server/db.mjs";
import {createApp} from "../server/app.mjs";
import {addCalendarDays as plus} from "../server/meal-plan-suggestions.mjs";
const fixtureUsers=["owner","other"].map(name=>({id:randomUUID(),email:name+"@example.test",token:"plan-fixture-"+name,email_confirmed_at:"2026-01-01T00:00:00Z",user_metadata:{display_name:name}}));
test("timed meal suggestions: exact dates, sequential quantities, review/save and authorization",async t=>{
  const db=await localDb({authUsers:fixtureUsers});
  const server=createServer(createApp({db,config:{},localUsers:fixtureUsers}));
  await new Promise((ok,no)=>{server.once("error",no);server.listen(0,"127.0.0.1",ok)});
  t.after(async()=>{await new Promise(ok=>server.close(ok));await db.close()});
  const req=async(path,{method="GET",body,user=0,status=200,key}={})=>{
    const res=await fetch("http://127.0.0.1:"+server.address().port+"/api/v1"+path,{
      method,headers:{Authorization:"Bearer "+fixtureUsers[user].token,...(body!==undefined?{"Content-Type":"application/json"}:{}),...(key?{"Idempotency-Key":key}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})
    });
    const data=await res.json();assert.equal(res.status,status,method+" "+path+" "+JSON.stringify(data));return data;
  };
  const owner=await req("/me"),other=await req("/me",{user:1}),space=(await req("/spaces"))[0].id,p="/spaces/"+space;
  // Exercise space timezone distinct from browser's default +07; server calendar authoritative.
  await db.tx(c=>c.query("UPDATE spaces SET timezone='Pacific/Honolulu' WHERE id=$1",[space]));
  const today=(await req(p+"/meal-plans")).today;
  assert.equal(today,new Intl.DateTimeFormat("sv-SE",{timeZone:"Pacific/Honolulu",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()));
  const tomorrow=plus(today,1);
  const cat=await req(p+"/catalog"),rice=cat.foods.find(f=>f.name==="Gạo trắng"),g=cat.units.find(u=>u.symbol==="g"),loc=cat.locations.find(l=>l.storage_type==="pantry");
  const post=(path,body,opts={})=>req(path,{method:"POST",body,...opts});
  const recipe=(await post(p+"/recipes",{name:"QA rice 50g",base_servings:1,cook_minutes:1,ingredients:[{food_id:rice.id,quantity_base:50}],steps:["Nấu chín"]})).id;
  for(const [amount,acquired,expiry] of [[120,today,today],[100,today,plus(today,5)]]){
    const draft=await req(p+"/intake-batches",{method:"POST",key:randomUUID(),body:{method:"manual",lines:[{food_id:rice.id,quantity_input:amount,input_unit_id:g.id,location_id:loc.id,acquired_on:acquired,actual_expiry_on:expiry}]}});
    await post(p+"/intake-batches/"+draft.id+"/confirm",{revision:draft.revision});
  }
  const inventory=await req(p+"/inventory"),moves=await req(p+"/movements"),initialPlans=await req(p+"/meal-plans");
  const draft=(opts={},status=200,user=0)=>post(p+"/meal-plan-suggestions",{goal:"no_purchase",servings:1,maxMinutes:1,start_on:today,days:1,slots:["dinner"],...opts},{status,user});
  const stillUnchanged=async()=>{
    assert.deepEqual(await req(p+"/inventory"),inventory);assert.deepEqual(await req(p+"/movements"),moves);
  };
  await t.test("tonight and tomorrow respect requested slots, dates, expiry and cumulative allocation",async()=>{
    const tonight=await draft();assert.equal(tonight.today,today);assert.equal(tonight.timezone,"Pacific/Honolulu");
    assert.deepEqual(tonight.entries.map(e=>[e.meal_on,e.slot,e.recipe_id,e.availability]),[[today,"dinner",recipe,"covered"]]);
    assert.equal(tonight.period_type,"day");assert.equal(tonight.end_on,today);
    const next=await draft({start_on:tomorrow,slots:["dinner","breakfast","lunch"]});
    assert.deepEqual(next.entries.map(e=>[e.meal_on,e.slot,e.availability]),[[tomorrow,"breakfast","covered"],[tomorrow,"lunch","covered"]]);
    assert.deepEqual(next.unfilled,[{meal_on:tomorrow,slot:"dinner",reason:"insufficient_known_stock"}]);
    assert.equal(next.requested_slots,3);await stillUnchanged();assert.deepEqual(await req(p+"/meal-plans"),initialPlans);
  });
  await t.test("specific future morning, whole 7-day week, custom 3-day two-slot schedule",async()=>{
    const specific=await draft({goal:"use_soon",start_on:plus(today,4),slots:["breakfast"]});
    assert.deepEqual(specific.entries.map(e=>[e.meal_on,e.slot]),[[plus(today,4),"breakfast"]]);
    const week=await draft({goal:"use_soon",days:7,slots:["breakfast","lunch","dinner"]});
    assert.equal(week.period_type,"week");assert.equal(week.entries.length,21);assert.equal(week.end_on,plus(today,6));
    assert.equal(week.entries.filter(e=>e.availability==="covered").length,4); // 120 + 100, 50g portions, rest cannot cover another
    for(let i=0;i<7;i++)assert.deepEqual(week.entries.filter(e=>e.meal_on===plus(today,i)).map(e=>e.slot),["breakfast","lunch","dinner"]);
    const custom=await draft({goal:"use_soon",start_on:tomorrow,days:3,slots:["breakfast","dinner"]});
    assert.equal(custom.period_type,"custom");assert.equal(custom.end_on,plus(today,3));assert.equal(custom.entries.length,6);
    assert.deepEqual([...new Set(custom.entries.map(e=>e.slot))],["breakfast","dinner"]);
    await stillUnchanged();assert.deepEqual(await req(p+"/meal-plans"),initialPlans);
  });
  await t.test("reject invalid range/slots/member scope before write",async()=>{
    for(const input of [{days:0},{days:8},{days:2.5},{slots:[]},{slots:["dinner","dinner"]},{slots:["snack"]},
      {start_on:plus(today,-1)},{start_on:plus(today,91)},{start_on:plus(today,90),days:2},{start_on:"2026-02-31"},
      {start_on:"9999-12-31"},{servings:1.0001},{memberIds:[other.id]}]) await draft(input,422);
    await draft({},403,1);
    await stillUnchanged();assert.deepEqual(await req(p+"/meal-plans"),initialPlans);
  });
  await t.test("existing active planned meal reserves projected stock; inactive drafts are ignored",async()=>{
    const legacyDay=await post(p+"/meal-plans",{name:"Original day",period_type:"day",start_on:today,status:"active"});
    const legacyWeek=await post(p+"/meal-plans",{name:"Original week",period_type:"week",start_on:today,status:"draft"});
    await post(p+"/meal-entries",{plan_id:legacyWeek.id,recipe_id:recipe,meal_on:tomorrow,slot:"breakfast",servings:20});
    assert.equal((await draft({start_on:tomorrow,slots:["breakfast","dinner"]})).entries.length,2,"draft plan must not reserve stock");
    await post(p+"/meal-entries",{plan_id:legacyDay.id,recipe_id:recipe,meal_on:today,slot:"lunch",servings:4});
    const tonight=await draft();
    assert.equal(tonight.entries.length,0);assert.equal(tonight.unfilled[0].reason,"insufficient_known_stock");assert.equal(tonight.existing_meals_considered,1);
    const next=await draft({start_on:tomorrow,slots:["breakfast","dinner"]});
    assert.equal(next.entries.length,0);
    const plans=(await req(p+"/meal-plans")).plans;
    assert.equal(plans.find(x=>x.id===legacyDay.id).end_on,today);assert.equal(plans.find(x=>x.id===legacyWeek.id).end_on,plus(today,6));
    await stillUnchanged();
  });
  await t.test("explicit review/save exact custom range, rejects out-of-range entries and preserves stock/history",async()=>{
    const proposed=await draft({goal:"use_soon",start_on:tomorrow,days:3,slots:["breakfast","dinner"]});
    const plan={name:"QA three days",period_type:"custom",start_on:proposed.start_on,end_on:proposed.end_on,status:"draft"};
    const entries=proposed.entries.map(({recipe_id,meal_on,slot,servings})=>({recipe_id,meal_on,slot,servings}));
    const first={...entries[0],slot:"lunch",servings:1.5};entries[0]=first;
    const before=await req(p+"/meal-plans");
    for(const invalid of [{...plan,end_on:undefined},{...plan,end_on:plan.start_on},{...plan,end_on:plus(plan.start_on,6)},{...plan,period_type:"week"},{...plan,period_type:"day"}])
      await post(p+"/meal-plans/with-entries",{plan:invalid,entries},{status:422});
    await post(p+"/meal-plans/with-entries",{plan,entries:[...entries,{...first,meal_on:plus(plan.end_on,1)}]},{status:422});
    assert.deepEqual(await req(p+"/meal-plans"),before);
    const saved=await post(p+"/meal-plans/with-entries",{plan,entries});
    const after=await req(p+"/meal-plans"),record=after.plans.find(x=>x.id===saved.id);
    assert.equal(record.period_type,"custom");assert.equal(record.start_on,tomorrow);assert.equal(record.end_on,plus(today,3));assert.equal(record.status,"draft");
    const stored=after.entries.filter(e=>e.plan_id===saved.id);assert.equal(stored.length,6);assert.ok(stored.some(e=>e.slot==="lunch"&&Number(e.servings)===1.5));
    const planned=await req(p+"/meal-entries/"+saved.entries[0].id+"/ingredients");
    assert.equal(Number(planned[0].planned_qty_base),75);
    await assert.rejects(db.tx(c=>c.query("UPDATE meal_plans SET end_on=start_on+6 WHERE id=$1",[saved.id])),{code:"23514"});
    assert.ok(after.plans.some(x=>x.name==="Original day"));assert.ok(after.plans.some(x=>x.name==="Original week"));
    await stillUnchanged();
  });
  await t.test("dietary filtering, converted private recipe exclusion and viewer authorization",async()=>{
    const fish=cat.foods.find(f=>f.name==="Cá");
    const fishRecipe=(await post(p+"/recipes",{name:"QA fish",base_servings:1,cook_minutes:1,ingredients:[{food_id:fish.id,quantity_base:30}],steps:["Nấu chín"]})).id;
    const privateRecipe=(await post(p+"/recipes",{name:"QA private personal",base_servings:1,cook_minutes:1,visibility:"private",ingredients:[{food_id:rice.id,quantity_base:20}],steps:["Nấu chín"]})).id;
    const personal=await draft({goal:"use_soon"});
    assert.ok(personal.recipe_options.some(r=>r.id===privateRecipe));
    assert.ok(personal.recipe_options.some(r=>r.id===fishRecipe));
    await post("/spaces",{kind:"household",name:"QA household",convert_space_id:space,confirm_share:true});
    const invite=await post(p+"/invitations",{email:fixtureUsers[1].email,role:"viewer"});
    await post("/invitations/accept",{token:invite.token},{user:1});
    const family=await draft({goal:"use_soon",dietaryGroups:["fish"],memberIds:[other.id]});
    assert.ok(!family.recipe_options.some(r=>r.id===privateRecipe||r.id===fishRecipe));assert.equal(family.excludedCount,1);
    assert.deepEqual(family.dietaryGroups,["fish"]);assert.deepEqual(family.dinerIds,[other.id]);
    await draft({},403,1);
    await stillUnchanged();
  });
});

test("v1.5 migration preserves old day/week plans and allows exact custom spans on repeat",async t=>{
  const db=new PGlite();t.after(()=>db.close());
  const migration=async f=>db.exec(await readFile("database/"+f,"utf8"));
  const q=(r,args=[])=>one(db,r,args);
  await db.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY)");
  for(const f of ["01_schema.sql","02_functions.sql","03_supabase.sql","04_catalog_seed.sql","06_verified_storage_reference.sql","07_v11_recipes.sql","08_v11_food_images.sql","09_v11_household.sql","10_v11_schema_ready.sql","11_v12_dietary_groups.sql"])await migration(f);
  const auth=randomUUID();await db.query("INSERT INTO auth.users VALUES($1)",[auth]);
  const actor=(await q("SELECT bep_nha.ensure_profile($1,'QA legacy plans') id",[auth])).id,space=(await q("SELECT id FROM bep_nha.spaces WHERE owner_id=$1",[actor])).id;
  const insert="INSERT INTO bep_nha.meal_plans(space_id,created_by,name,period_type,start_on,end_on) VALUES($1,$2,$3,$4,'2026-12-29'::date,'2026-12-29'::date+$5::int) RETURNING id";
  const day=(await q(insert,[space,actor,"Day","day",0])).id,week=(await q(insert,[space,actor,"Week","week",6])).id;
  const before=(await db.query("SELECT * FROM bep_nha.meal_plans ORDER BY id")).rows;
  await migration("12_v15_spaces.sql");assert.deepEqual((await db.query("SELECT * FROM bep_nha.meal_plans ORDER BY id")).rows,before);
  const custom=(await q(insert,[space,actor,"Three","custom",2])).id;
  for(const n of [0,6,8,-1])await assert.rejects(q(insert,[space,actor,"Invalid","custom",n]),{code:"23514"});
  const allPlans=(await db.query("SELECT * FROM bep_nha.meal_plans ORDER BY id")).rows;await migration("12_v15_spaces.sql");
  assert.deepEqual((await db.query("SELECT * FROM bep_nha.meal_plans ORDER BY id")).rows,allPlans);
  assert.ok([day,week,custom].every(id=>allPlans.some(p=>p.id===id)));assert.equal((await q("SELECT bep_nha.schema_version_v15() v")).v,15);
});
