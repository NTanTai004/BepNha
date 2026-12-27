// Optional native PostgreSQL two-connection acceptance test. NOT run by npm test.
// Requires a DISPOSABLE standalone PostgreSQL database freshly loaded with 01,02,04,90.
// Intentionally commits one synthetic cooking transaction. Never run on Supabase application DB.
// The safeguards below reject Auth-linked/production schema and non-demo fixtures.
import pg from 'pg';
import assert from 'node:assert/strict';
const {Client}=pg;
const url=process.env.DATABASE_URL_TEST;
if(!url || process.env.CONFIRM_DISPOSABLE_DATABASE!=='YES'){
  throw new Error('Refusing: set DATABASE_URL_TEST for a disposable local test DB and CONFIRM_DISPOSABLE_DATABASE=YES.');
}
const space='20000000-0000-0000-0000-000000000001';
const owner='10000000-0000-0000-0000-000000000001';
const lan='10000000-0000-0000-0000-000000000002';
const first='61000000-0000-0000-0000-000000000001';
const second='61000000-0000-0000-0000-000000000002';
const connect=async()=>{const c=new Client({connectionString:url,statement_timeout:10000});await c.connect();return c;};
const [a,b,observer]=await Promise.all([connect(),connect(),connect()]);
const queryOne=async(c,sql,params=[]) => (await c.query(sql,params)).rows[0];
let blockedCall;
try{
  const guard=await queryOne(observer,`
SELECT
  (SELECT count(*) FROM bep_nha.app_users)=6 AND
  (SELECT count(*) FROM bep_nha.app_users WHERE auth_user_id IS NULL AND display_name LIKE '%(mẫu)')=6 AND
  NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='fk_app_user_supabase_auth'
             AND conrelid='bep_nha.app_users'::regclass) AND
  EXISTS(SELECT 1 FROM bep_nha.spaces WHERE id=$1 AND name='Bếp nhà mẫu') AS demo_only
`,[space]);
  assert(guard.demo_only,'Refusing: not untouched synthetic local demo schema');
  const rice=(await queryOne(observer,"SELECT id FROM bep_nha.foods WHERE name='Gạo trắng' AND space_id IS NULL")).id;
  const baseline=await queryOne(observer,'SELECT total_qty FROM bep_nha.stock_summary WHERE space_id=$1 AND food_id=$2',[space,rice]);
  assert.equal(Number(baseline.total_qty),350,'Must start at original 350g seed; re-create disposable DB before retry');
  assert.equal((await queryOne(observer,'SELECT count(*)::int AS n FROM bep_nha.cooking_confirmations WHERE space_id=$1',[space])).n,0);
  const cook="SELECT bep_nha.confirm_cooking($1,$2,$3,gen_random_uuid(),1,jsonb_build_array(jsonb_build_object('food_id',$4::uuid,'used_qty_base',$5::numeric))) AS operation_id";
  await a.query('BEGIN');
  const aOp=(await queryOne(a,cook,[space,owner,first,rice,220])).operation_id;
  await b.query('BEGIN');
  let settled=false;
  blockedCall=b.query(cook,[space,lan,second,rice,250]).then(result=>{settled=true;return {result}},error=>{settled=true;return {error}});
  const aPid=(await queryOne(a,'SELECT pg_backend_pid() AS p')).p;
  const bPid=b.processID;
  let lockSeen=false;
  for(let i=0;i<40&&!settled;i++){
    const blocker=await queryOne(observer,'SELECT $1::int=ANY(pg_blocking_pids($2::int)) AS wait',[aPid,bPid]);
    if(blocker.wait){lockSeen=true;break;}
    await new Promise(r=>setTimeout(r,50));
  }
  assert(lockSeen && !settled,'Transaction B must block on A space lock before commit');
  console.log('PASS second transaction waits on first transaction lock');
  await a.query('COMMIT');
  const outcome=await blockedCall;
  assert(outcome.error && outcome.error.message.startsWith('INSUFFICIENT_STOCK:'),'Second transaction must recheck current 130g and fail');
  await b.query('ROLLBACK');
  console.log('PASS after first commit, second transaction fails instead of overdraw');
  const after=await queryOne(observer,'SELECT total_qty FROM bep_nha.stock_summary WHERE space_id=$1 AND food_id=$2',[space,rice]);
  assert.equal(Number(after.total_qty),130);
  const state=await queryOne(observer,"SELECT count(*) FILTER(WHERE status='cooked')::int AS cooked,count(*) FILTER(WHERE status='planned')::int AS planned FROM bep_nha.meal_entries WHERE id IN ($1,$2)",[first,second]);
  assert.equal(state.cooked,1);assert.equal(state.planned,1);
  assert.equal((await queryOne(observer,cook,[space,lan,first,rice,250])).operation_id,aOp);
  assert.equal(Number((await queryOne(observer,'SELECT total_qty FROM bep_nha.stock_summary WHERE space_id=$1 AND food_id=$2',[space,rice])).total_qty),130);
  console.log('PASS stock 130g, one cooked meal, retry no double deduction');
  console.log('DISPOSABLE concurrency test finished; recreate its database before rerunning.');
}finally{
  await a.query('ROLLBACK').catch(()=>{});
  if(blockedCall) await blockedCall.catch(()=>{});
  await b.query('ROLLBACK').catch(()=>{});
  await Promise.all([a.end(),b.end(),observer.end()]);
}
