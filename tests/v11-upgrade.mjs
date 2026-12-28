// Upgrade rehearsal against an isolated PostgreSQL-compatible PGlite instance.
// No network, secrets, or actual account data. Existing user/lot IDs must survive.
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
const db = new PGlite();
let passed = 0;
const one = async (q, args=[]) => (await db.query(q,args)).rows[0];
const step = async (label, fn) => { await fn(); passed++; console.log("PASS",label); };
const migration = async name => db.exec(await readFile("database/" + name, "utf8"));
const v11 = ["07_v11_recipes.sql", "08_v11_food_images.sql", "09_v11_household.sql", "10_v11_schema_ready.sql"];
try {
  await db.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY)");
  for (const file of ["01_schema.sql","02_functions.sql","03_supabase.sql","04_catalog_seed.sql","06_verified_storage_reference.sql"]) await migration(file);
  const auth = randomUUID();
  await db.query("INSERT INTO auth.users(id) VALUES($1)",[auth]);
  const owner=(await one("SELECT bep_nha.ensure_profile($1,'Synthetic upgrade owner') AS id",[auth])).id;
  const space=(await one("SELECT id FROM bep_nha.spaces WHERE owner_id=$1 AND kind='personal'",[owner])).id;
  const food=(await one("SELECT id FROM bep_nha.foods WHERE name='Gạo trắng' AND space_id IS NULL")).id;
  const unit=(await one("SELECT id FROM bep_nha.units WHERE symbol='g'")).id;
  const location=(await one("SELECT id FROM bep_nha.storage_locations WHERE space_id=$1 AND storage_type='pantry'",[space])).id;
  await db.exec("BEGIN");
  await db.query("SELECT bep_nha.lock_space($1,$2,true)",[space,owner]);
  const batch=(await one("INSERT INTO bep_nha.intake_batches(space_id,created_by,method,request_key) VALUES($1,$2,'manual',gen_random_uuid()) RETURNING id",[space,owner])).id;
  await db.query("INSERT INTO bep_nha.intake_lines(space_id,batch_id,line_no,food_id,quantity_input,input_unit_id,location_id,acquired_on,state) VALUES($1,$2,1,$3,50,$4,$5,bep_nha.local_day($1),'accepted')",[space,batch,food,unit,location]);
  const rev=(await one("SELECT revision FROM bep_nha.intake_batches WHERE id=$1",[batch])).revision;
  const operation=(await one("SELECT bep_nha.confirm_intake($1,$2,$3,$4) AS id",[space,owner,batch,rev])).id;
  await db.exec("COMMIT");
  const lot=await one("SELECT id,remaining_qty FROM bep_nha.inventory_lots WHERE space_id=$1 AND food_id=$2",[space,food]);
  assert.equal(Number(lot.remaining_qty),50);
  await step("UPGRADE-01 refuses completion marker before required migrations",async()=>{
    await assert.rejects(migration(v11[3]),/Apply 09_v11_household/);
    await db.exec("ROLLBACK");
    assert.equal((await one("SELECT to_regprocedure('bep_nha.schema_version_v11()') AS f")).f,null);
  });
  await step("UPGRADE-02 applies guarded transaction and reapplies 07–10 safely",async()=>{
    await migration("upgrade_v11_guarded.sql");
    for(const file of v11)await migration(file);
    assert.equal((await one("SELECT bep_nha.schema_version_v11() AS v")).v,11);
  });
  await step("UPGRADE-03 keeps existing profile, personal space, lot, intake operation and quantity",async()=>{
    assert.equal((await one("SELECT id FROM bep_nha.app_users WHERE auth_user_id=$1",[auth])).id,owner);
    assert.equal((await one("SELECT id FROM bep_nha.spaces WHERE owner_id=$1 AND kind='personal'",[owner])).id,space);
    const after=await one("SELECT id,remaining_qty FROM bep_nha.inventory_lots WHERE space_id=$1 AND food_id=$2",[space,food]);
    assert.equal(after.id,lot.id);assert.equal(Number(after.remaining_qty),50);
    assert.equal((await one("SELECT id FROM bep_nha.stock_operations WHERE id=$1",[operation])).id,operation);
  });
  await step("UPGRADE-04 keeps RLS on all 46 tables and marker available only to backend",async()=>{
    const row=await one("SELECT count(*)::int AS tables,count(*) FILTER (WHERE relrowsecurity)::int AS rls FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='bep_nha' AND c.relkind='r'");
    assert.equal(row.tables,46);assert.equal(row.rls,46);
    const grants=await one("SELECT has_function_privilege('bep_nha_backend','bep_nha.schema_version_v11()','EXECUTE') AS backend,has_function_privilege('anon','bep_nha.schema_version_v11()','EXECUTE') AS anon,has_function_privilege('authenticated','bep_nha.schema_version_v11()','EXECUTE') AS authenticated");
    assert.equal(grants.backend,true);assert.equal(grants.anon,false);assert.equal(grants.authenticated,false);
  });
  await step("UPGRADE-05 adds dietary groups without changing existing profile, preserves selections on repeat",async()=>{
    const prev=await one("SELECT to_jsonb(p) AS v FROM bep_nha.user_preferences p WHERE user_id=$1",[owner]);
    await migration("11_v12_dietary_groups.sql");
    const after=await one("SELECT to_jsonb(p)-'dietary_groups' AS v,dietary_groups FROM bep_nha.user_preferences p WHERE user_id=$1",[owner]);
    assert.deepEqual(after.v,prev.v);assert.deepEqual(after.dietary_groups,[]);
    await db.query("UPDATE bep_nha.user_preferences SET dietary_groups=ARRAY['fish','spicy'] WHERE user_id=$1",[owner]);
    await migration("11_v12_dietary_groups.sql");
    assert.deepEqual((await one("SELECT dietary_groups FROM bep_nha.user_preferences WHERE user_id=$1",[owner])).dietary_groups,['fish','spicy']);
    assert.equal((await one("SELECT bep_nha.schema_version_v12() AS v")).v,12);
    assert.equal((await one("SELECT id FROM bep_nha.inventory_lots WHERE id=$1",[lot.id])).id,lot.id);
    await assert.rejects(db.query("UPDATE bep_nha.user_preferences SET dietary_groups=ARRAY['invalid'] WHERE user_id=$1",[owner]),{code:'23514'});
    const grants=await one("SELECT has_function_privilege('bep_nha_backend','bep_nha.schema_version_v12()','EXECUTE') AS backend,has_function_privilege('anon','bep_nha.schema_version_v12()','EXECUTE') AS anon,has_function_privilege('authenticated','bep_nha.schema_version_v12()','EXECUTE') AS authenticated");assert.deepEqual(grants,{backend:true,anon:false,authenticated:false});
  });
  console.log("V1.1 UPGRADE SUMMARY",JSON.stringify({PASS:passed,FAIL:0}));
} catch(e){console.error("V1.1 UPGRADE FAIL",String(e.message).slice(0,250));process.exitCode=1;}
finally {await db.close();}
