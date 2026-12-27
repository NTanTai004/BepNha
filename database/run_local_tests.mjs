// Reproducible, self-contained local PostgreSQL 17.5 (PGlite/WASM) checks.
// No network/database URL or secrets required; never connects to Supabase.
// Optional argv[2] points to SQL file directory (for an installed test runtime).
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const base = process.argv[2] ? resolve(process.argv[2]) : dirname(fileURLToPath(import.meta.url));
const sql = async (db,file) => db.exec(await readFile(resolve(base,file),'utf8'));
const one = async (db,query,params=[]) => (await db.query(query,params)).rows[0];
const pass = (condition, label) => { assert(condition,label); console.log('PASS',label) };
const denies = async (promise, code, label) => {
  try { await promise; throw new Error('Expected denial: '+label); }
  catch(e) { assert.equal(e.code,code,label+' — '+e.message); console.log('PASS',label); }
};
const db = new PGlite();
try {
  console.log('Engine:', (await one(db,'SELECT version()')).version);
  for(const file of ['01_schema.sql','02_functions.sql','04_catalog_seed.sql','90_demo_seed.sql']){
    await sql(db,file); console.log('PASS script',file);
  }
  const results = (await sql(db,'91_test.sql')).flatMap(r=>r.rows||[]).filter(r=>r.test_no);
  pass(results.length===45 && results.every(r=>r.result==='PASS'),'45 business assertions');
  for(const r of results)console.log(String(r.test_no).padStart(2,'0'),r.result,r.name);
}finally{await db.close();}

const cloud = new PGlite();
try {
  // Minimal local stand-ins for managed Auth/API roles. This is not Supabase authentication.
  await cloud.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);');
  for(const file of ['01_schema.sql','02_functions.sql','03_supabase.sql','04_catalog_seed.sql']){
    await sql(cloud,file); console.log('PASS production-overlay script',file);
  }
  const results=(await sql(cloud,'05_cloud_smoke.sql')).flatMap(r=>r.rows||[]).filter(r=>r.label);
  pass(results.length===27 && results.every(r=>r.status==='PASS'),'27 fresh-install smoke checks (mock Auth environment)');
  for(const r of results) console.log(r.status,r.label,':',r.actual,'expected',r.expected);
  const authA='90000000-0000-0000-0000-000000000001',authB='90000000-0000-0000-0000-000000000002';
  await cloud.query('INSERT INTO auth.users VALUES($1),($2)',[authA,authB]);
  await cloud.exec('SET ROLE bep_nha_backend');
  const {u:owner}=await one(cloud,"SELECT bep_nha.ensure_profile($1,'Test owner') AS u",[authA]);
  const {u:outsider}=await one(cloud,"SELECT bep_nha.ensure_profile($1,'Test outsider') AS u",[authB]);
  pass(owner!==outsider,'Backend maps distinct verified Auth UUIDs to app users');
  const {u:again}=await one(cloud,"SELECT bep_nha.ensure_profile($1,'Test owner') AS u",[authA]);
  pass(again===owner,'ensure_profile retry idempotent');
  pass((await one(cloud,"SELECT count(*)::int AS c FROM bep_nha.spaces WHERE owner_id=$1 AND kind='personal'",[owner])).c===1,
    'One automatic personal space per user');
  await denies(cloud.query("SELECT bep_nha.ensure_profile($1,'Invalid auth')",['90000000-0000-0000-0000-000000000099']),'23503','Unmapped auth.users UUID rejected by FK');
  const {s:space}=await one(cloud,"SELECT bep_nha.create_space($1,'household','Runtime test') AS s",[owner]);
  const {id:room}=await one(cloud,"SELECT id FROM bep_nha.chat_rooms WHERE space_id=$1",[space]);
  pass(Boolean(room),'Household creation yields chat room automatically');
  const {id:food}=await one(cloud,"SELECT id FROM bep_nha.foods WHERE name='Gạo trắng'");
  const {id:unit}=await one(cloud,"SELECT id FROM bep_nha.units WHERE symbol='g'");
  const {id:loc}=await one(cloud,"SELECT id FROM bep_nha.storage_locations WHERE space_id=$1 AND storage_type='pantry'",[space]);

  // Ordinary server DML runs inside a transaction, after verified actor mapping and space lock.
  await cloud.exec('BEGIN');
  await cloud.query('SELECT bep_nha.lock_space($1,$2,true)',[space,owner]);
  const {id:batch}=await one(cloud,"INSERT INTO bep_nha.intake_batches(space_id,created_by,method,request_key) VALUES($1,$2,'manual',gen_random_uuid()) RETURNING id",[space,owner]);
  await cloud.query("INSERT INTO bep_nha.intake_lines(space_id,batch_id,line_no,food_id,quantity_input,input_unit_id,location_id,acquired_on,state) VALUES($1,$2,1,$3,25,$4,$5,bep_nha.local_day($1),'accepted')",[space,batch,food,unit,loc]);
  const {revision}=await one(cloud,'SELECT revision FROM bep_nha.intake_batches WHERE id=$1',[batch]);
  const {op}=await one(cloud,'SELECT bep_nha.confirm_intake($1,$2,$3,$4) AS op',[space,owner,batch,revision]);
  await cloud.exec('COMMIT');
  pass(Boolean(op) && Number((await one(cloud,'SELECT total_qty FROM bep_nha.stock_summary WHERE space_id=$1 AND food_id=$2',[space,food])).total_qty)===25,
    'Restricted backend role can confirm reviewed intake via authorized transaction and trigger');
  await denies(cloud.query('UPDATE bep_nha.inventory_lots SET remaining_qty=0 WHERE space_id=$1',[space]),'42501','Backend cannot directly mutate lot balance');
  await denies(cloud.query("UPDATE bep_nha.app_users SET role='admin' WHERE id=$1",[owner]),'42501','Backend cannot elevate account role via generic UPDATE');
  await denies(cloud.query('SELECT * FROM bep_nha.chat_messages'),'42501','Backend cannot read raw chat tables');
  await denies(cloud.query('SELECT * FROM bep_nha.ai_messages'),'42501','Backend cannot read raw AI history table');
  await denies(cloud.query('SELECT bep_nha.require_global_admin($1)',[owner]),'42501','Non-admin denied global admin operation');
  const {msg}=await one(cloud,"SELECT bep_nha.send_chat_message($1,$2,gen_random_uuid(),'Runtime test') AS msg",[room,owner]);
  pass(Boolean(msg) && (await cloud.query('SELECT * FROM bep_nha.read_chat_messages($1,$2)',[room,owner])).rows.length===1,
    'Backend reads chat through actor-gated interface');
  await denies(cloud.query('SELECT * FROM bep_nha.read_chat_messages($1,$2)',[room,outsider]),'42501','Gated history denies cross-household actor');
  await cloud.exec('RESET ROLE; SET ROLE bep_nha_worker');
  await denies(cloud.query('SELECT * FROM bep_nha.chat_messages'),'42501','Worker cannot read raw chat tables');
  pass((await cloud.query('SELECT * FROM bep_nha.eligible_chat_recipients($1,$2)',[room,msg])).rows.length===0,
    'Worker fan-out returns only eligible recipients, not message content');
  await cloud.exec('RESET ROLE; SET ROLE anon');
  await denies(cloud.query('SELECT * FROM bep_nha.inventory_lots'),'42501','Anonymous role denied schema/table access');
  await cloud.exec('RESET ROLE; SET ROLE authenticated');
  await denies(cloud.query('SELECT * FROM bep_nha.inventory_lots'),'42501','Authenticated browser role denied schema/table access');
  await cloud.exec('RESET ROLE');
  await denies(cloud.query('DELETE FROM auth.users WHERE id=$1',[authA]),'23503','Auth deletion restricted until explicit retention/anonymization workflow');
  console.log('ALL TEST SUITES PASSED — local PostgreSQL single-session; no live Supabase authentication or multi-session concurrency tested here.');
}finally{await cloud.close()}
