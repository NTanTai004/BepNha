// Standalone PostgreSQL test only. Creates and disposes a local cluster; no Supabase network or credentials.
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';import {readFile} from 'node:fs/promises';import {randomUUID,randomBytes} from 'node:crypto';import {createServer} from 'node:http';import {createServer as tcpServer} from 'node:net';import {resolve,join} from 'node:path';import {fileURLToPath} from 'node:url';import {mkdtemp,rm,chmod} from 'node:fs/promises';import {tmpdir} from 'node:os';import {execFileSync} from 'node:child_process';import assert from 'node:assert/strict';
import {liveDb} from '../../server/db.mjs';
import {createApp} from '../../server/app.mjs';
import {generateReminders,claimPushDelivery} from '../../server/worker.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));const temp=await mkdtemp(join(tmpdir(),'bep-nha-tls-test-'));const cert=join(temp,'server.crt'),key=join(temp,'server.key');
execFileSync('openssl',['req','-new','-x509','-nodes','-newkey','rsa:2048','-days','2','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost,IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'});await chmod(key,0o600);
const s=tcpServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));
const adminPassword=randomBytes(24).toString('hex'), runtimePassword=randomBytes(24).toString('hex'),workerPassword=randomBytes(24).toString('hex');
const cluster=new EmbeddedPostgres({databaseDir:join(temp,'disposable-tls-pg'),user:'tester',password:adminPassword,port,persistent:false,autoRehydrateSymlinks:true,authMethod:'scram-sha-256',postgresFlags:['-c','listen_addresses=127.0.0.1','-c','unix_socket_directories=','-c','ssl=on','-c','ssl_cert_file='+cert,'-c','ssl_key_file='+key],onLog:m=>{if(/ready to accept connections|database system is shut down/.test(m))console.log(m)},onError:m=>console.log('postgres error:',String(m).slice(0,200))});
let started=false,db,workerDb,appServer,authServer,admin;
const users=[{token:'synthetic-owner',id:'90000000-0000-4000-8000-000000000001',email:'owner@example.test',email_confirmed_at:'2026-01-01T00:00:00Z',user_metadata:{display_name:'Test native owner'}},{token:'synthetic-outsider',id:'90000000-0000-4000-8000-000000000002',email:'outsider@example.test',email_confirmed_at:'2026-01-01T00:00:00Z',user_metadata:{display_name:'Test native outsider'}}];
const start=async handler=>{const server=createServer(handler);await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r)});return server};
try{
 await cluster.initialise();await cluster.start();started=true;
 admin=new pg.Client({host:'127.0.0.1',port,user:'tester',password:adminPassword,database:'postgres',ssl:{rejectUnauthorized:true,ca:await readFile(cert,'utf8')}});await admin.connect();
 await admin.query('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);');
 for(const file of ['01_schema.sql','02_functions.sql','03_supabase.sql','04_catalog_seed.sql','06_verified_storage_reference.sql','07_v11_recipes.sql','08_v11_food_images.sql','09_v11_household.sql','10_v11_schema_ready.sql','11_v12_dietary_groups.sql'])await admin.query(await readFile(repo+'/database/'+file,'utf8'));
 // Rehearse a legacy owner with multiple spaces before migration, so the
 // new concurrency test actually exercises the trigger/routine path when
 // the all-active unique index cannot yet be installed.
 const legacyAuth=randomUUID();
 await admin.query('INSERT INTO auth.users(id) VALUES($1)',[legacyAuth]);
 const legacyOwner=(await admin.query("SELECT bep_nha.ensure_profile($1,'Legacy fixture') id",[legacyAuth])).rows[0].id;
 await admin.query("SELECT bep_nha.create_space($1,'household','Legacy duplicate fixture')",[legacyOwner]);
 await admin.query(await readFile(repo+'/database/12_v15_spaces.sql','utf8'));
 for(const file of ['13_v15_ai_archive.sql','14_v15_chat_recall.sql'])await admin.query(await readFile(repo+'/database/'+file,'utf8'));
 const legacy=(await admin.query("SELECT (SELECT count(*)::int FROM bep_nha.spaces WHERE owner_id=$1 AND archived_at IS NULL) n,to_regclass('bep_nha.uq_active_space_owner_v15') idx",[legacyOwner])).rows[0];
 assert.equal(legacy.n,2);assert.equal(legacy.idx,null);
 for(const u of users)await admin.query('INSERT INTO auth.users(id) VALUES($1)',[u.id]);
 // Disposable DB only. Generated password matches safe hex; never printed.
 await admin.query("CREATE ROLE qa_runtime LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '"+runtimePassword+"'; GRANT bep_nha_backend TO qa_runtime; CREATE ROLE qa_worker LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '"+workerPassword+"'; GRANT bep_nha_worker TO qa_worker;");
 const version=(await admin.query('select version()')).rows[0].version;console.log('native engine:',version);
 const url='postgresql://qa_runtime:'+runtimePassword+'@127.0.0.1:'+port+'/postgres';
 process.env.DATABASE_CA_FILE=cert;
 db=await liveDb(url);
 workerDb=await liveDb('postgresql://qa_worker:'+workerPassword+'@127.0.0.1:'+port+'/postgres',undefined,'worker');
 const security=await db.tx(async c=>(await c.query("SELECT current_user AS role,(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls,pg_has_role(current_user,'bep_nha_backend','USAGE') AS inherited,has_table_privilege(current_user,'bep_nha.inventory_lots','UPDATE') AS can_update,has_table_privilege(current_user,'bep_nha.chat_messages','SELECT') AS raw_chat")).rows[0]);
 assert.equal(security.tls,true);assert.equal(security.inherited,true);assert.equal(security.can_update,false);assert.equal(security.raw_chat,false);console.log('PASS NATIVE-DRV-01 pg.Pool actual native TLS + least privilege role');
 authServer=await start((req,res)=>{if(req.url!=='/auth/v1/user'){res.writeHead(404).end();return;}const u=users.find(x=>'Bearer '+x.token===req.headers.authorization);if(!u){res.writeHead(401).end();return;}res.setHeader('Content-Type','application/json');res.end(JSON.stringify(u));});
 const authUrl='http://127.0.0.1:'+authServer.address().port;
 const mk=async()=>start(createApp({db,config:{supabaseUrl:authUrl,anonKey:'sb_publishable_local_fixture',development:true,vapidPublicKey:'fixture-not-used-for-delivery'},notify:()=>{}}));
 appServer=await mk();let base='http://127.0.0.1:'+appServer.address().port;
 const req=async(path,{user=users[0],method='GET',body,key,status=200}={})=>{const resp=await fetch(base+'/api/v1'+path,{method,headers:{Authorization:'Bearer '+user.token,...body?{'Content-Type':'application/json'}:{},...key?{'Idempotency-Key':key}:{}},...(body?{body:JSON.stringify(body)}:{})});const data=await resp.json();assert.ok((Array.isArray(status)?status:[status]).includes(resp.status),JSON.stringify(data));return data;};
 await req('/me',{user:{token:'bad'},status:401});await req('/me');console.log('PASS NATIVE-DRV-02 real HTTP auth gate calls synthetic Auth verification endpoint, invalid rejected');
 const spaces=await req('/spaces');const space=spaces.find(x=>x.kind==='personal');assert.ok(space);const path='/spaces/'+space.id;await req('/me',{user:users[1]});await req(path+'/catalog',{user:users[1],status:403});console.log('PASS NATIVE-DRV-03 FK-linked profile and personal space; outsider denied');
 const cat=await req(path+'/catalog'),food=cat.foods.find(x=>x.name==='Gạo trắng'),unit=cat.units.find(x=>x.symbol==='g'),loc=cat.locations.find(x=>x.storage_type==='pantry'),day=(await db.tx(async c=>(await c.query('select to_char(bep_nha.local_day($1),\'YYYY-MM-DD\') d',[space.id])).rows[0].d));
 const draft=await req(path+'/intake-batches',{method:'POST',key:randomUUID(),body:{method:'manual',lines:[{food_id:food.id,quantity_input:42,input_unit_id:unit.id,location_id:loc.id,acquired_on:day,actual_expiry_on:day,is_estimated:false}]}});
 assert.equal((await req(path+'/inventory')).lots.length,0);
 const op=await req(path+'/intake-batches/'+draft.id+'/confirm',{method:'POST',body:{revision:draft.revision}});
 assert.ok(op.operation_id);assert.equal(Number((await req(path+'/inventory')).summary.find(x=>x.food_id===food.id).total_qty),42);console.log('PASS NATIVE-DRV-04 HTTP intake draft/confirm works via real PostgreSQL driver');
 await new Promise(r=>appServer.close(r));appServer=null;await db.close();db=await liveDb(url);appServer=await mk();base='http://127.0.0.1:'+appServer.address().port;
 const persisted=await req(path+'/inventory');assert.equal(Number(persisted.summary.find(x=>x.food_id===food.id).total_qty),42);const op2=await req(path+'/intake-batches/'+draft.id+'/confirm',{method:'POST',body:{revision:draft.revision}});assert.equal(op2.operation_id,op.operation_id);assert.equal(Number((await req(path+'/inventory')).summary.find(x=>x.food_id===food.id).total_qty),42);console.log('PASS NATIVE-DRV-05 close/reopen backend pool preserves persisted data; idempotent retry');
 const w=await workerDb.tx(async c=>(await c.query("SELECT current_user AS role,(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls,pg_has_role(current_user,'bep_nha_worker','USAGE') AS inherited,has_function_privilege(current_user,'bep_nha.confirm_intake(uuid,uuid,uuid,integer,boolean)','EXECUTE') AS can_confirm,has_table_privilege(current_user,'bep_nha.chat_messages','SELECT') AS raw_chat")).rows[0]);assert.equal(w.tls,true);assert.equal(w.inherited,true);assert.equal(w.can_confirm,false);assert.equal(w.raw_chat,false);console.log('PASS NATIVE-DRV-06 worker starts via verified TLS with distinct restricted role');
 await generateReminders(workerDb);await generateReminders(workerDb);
 const alerts=await req('/notifications');const rows=Array.isArray(alerts)?alerts:(alerts.notifications??[]);assert.equal(rows.filter(n=>n.kind==='expiry').length,1);console.log('PASS NATIVE-DRV-07 worker writes real native reminder, repeat deduplicates');
 await req('/me/notification-preferences',{method:'PUT',body:{kind:'low_stock',in_app_enabled:true,push_enabled:true}});
 const sub=await req('/push-subscriptions',{method:'POST',body:{endpoint:'https://fcm.googleapis.com/fcm/send/native-fixture',keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}}});
 const owner=await req('/me');
 const n=await workerDb.tx(async c=>(await c.query("INSERT INTO notifications(user_id,space_id,kind,dedupe_key,title,body,push_state) VALUES($1,$2,'low_stock','native-claim-fixture','Test','Test','pending') RETURNING id",[owner.id,space.id])).rows[0].id);
 await workerDb.tx(c=>c.query("INSERT INTO push_deliveries(notification_id,subscription_id,user_id) VALUES($1,$2,$3)",[n,sub.id,owner.id]));
 const claims=await Promise.all([claimPushDelivery(workerDb,n,sub.id),claimPushDelivery(workerDb,n,sub.id)]);
 assert.equal(claims.filter(Boolean).length,1);assert.equal(claims.find(Boolean).attempt_count,1);console.log('PASS NATIVE-DRV-08 two concurrent real pg.Pool worker claims acquire just one attempt; no push sent');
 // Two HTTP requests use separate pool connections; both saw the same
 // count. Only one may commit because stock-adjustments checks the expected
 // balance after the existing SQL space lock, before applying the delta.
 const lot=persisted.lots[0];
 const changes=[2,3].map(q=>({lot_id:lot.id,delta:-q,kind:'discard',reason:'Native stale-count '+q,expected_remaining_qty:42,confirm_discard:true}));
 const races=await Promise.all(changes.map(body=>req(path+'/stock-adjustments',{method:'POST',key:randomUUID(),body,status:[200,409]})));
 assert.equal(races.filter(r=>r.operation_id).length,1);
 assert.equal(races.filter(r=>r.error?.code==='STALE_LOT_QUANTITY').length,1);
 const remaining=Number((await req(path+'/inventory')).lots[0].remaining_qty);
 assert.ok([39,40].includes(remaining));
 const afterDiscard=await req(path+'/stats?from='+day+'&to='+day);
 assert.equal(afterDiscard.discarded.length,1);
 assert.equal(Number(afterDiscard.discarded[0].quantity),42-remaining);
 assert.equal(afterDiscard.discarded[0].cost_amount,null);
 const zero={lot_id:lot.id,delta:-remaining,kind:'discard',reason:'Native full-lot removal',expected_remaining_qty:remaining,confirm_discard:true};
 const zeroKey=randomUUID(),zeroReceipt=await req(path+'/stock-adjustments',{method:'POST',key:zeroKey,body:zero});
 assert.deepEqual(await req(path+'/stock-adjustments',{method:'POST',key:zeroKey,body:zero}),zeroReceipt);
 assert.equal((await req(path+'/inventory')).lots.length,0);
 assert.equal((await req(path+'/stats?from='+day+'&to='+day)).discarded.length,2);
 console.log('PASS NATIVE-DRV-10 two native HTTP stock requests serialize; stale count rejected, full discard idempotent, stats retained');
 // Two actual connections contend on the same owner's lock. First commit wins.
 const outsider=await req('/me',{user:users[1]});
 const old=(await req('/spaces',{user:users[1]}))[0].id;
 await req('/spaces/'+old,{user:users[1],method:'DELETE',body:{confirm_delete:true}});
 let releaseA, announceA, announceB;
 const aReady=new Promise(r=>announceA=r),bReady=new Promise(r=>announceB=r),holdA=new Promise(r=>releaseA=r);
 const create="SELECT create_space($1,$2,$3,'Asia/Ho_Chi_Minh') AS id";
 const a=db.tx(async c=>{const result=(await c.query(create,[outsider.id,'personal','QA concurrent first'])).rows[0];announceA((await c.query('SELECT pg_backend_pid() p')).rows[0].p);await holdA;return result;});
 let b;
 try{
   const aPid=await Promise.race([aReady,a.then(()=>{throw Error('First transaction ended before readiness')})]);
   b=db.tx(async c=>{announceB((await c.query('SELECT pg_backend_pid() p')).rows[0].p);return c.query(create,[outsider.id,'household','QA concurrent second']);}).then(value=>({value}),error=>({error}));
   const bPid=await Promise.race([bReady,b.then(()=>{throw Error('Second transaction ended before readiness')})]);
   let waiting=false;
   for(let i=0;i<50;i++){
     waiting=(await admin.query('SELECT $1::int=ANY(pg_blocking_pids($2::int)) waiting',[aPid,bPid])).rows[0].waiting;
     if(waiting)break;
     await new Promise(r=>setTimeout(r,30));
   }
   assert.ok(waiting,'second create must actually wait on first transaction');
 }finally{releaseA();}
 const created=await a,outcome=await b;
 assert.equal(outcome.error?.code,'23505');
 assert.deepEqual((await req('/spaces',{user:users[1]})).map(x=>x.id),[created.id]);
 assert.equal((await req('/spaces/'+created.id+'/inventory',{user:users[1]})).lots.length,0);
 console.log('PASS NATIVE-DRV-09 concurrent create_space callers serialize even with legacy duplicates and no all-active unique index');
 console.log('NATIVE TLS RUNTIME 10/10 PASS (disposable only, synthetic Auth endpoint, not Supabase Auth or cloud connection).');
}catch(e){console.log('FAIL',String(e.message).slice(0,500));process.exitCode=1;}finally{if(appServer)await new Promise(r=>appServer.close(r));if(authServer)await new Promise(r=>authServer.close(r));if(db)await db.close();if(workerDb)await workerDb.close();if(admin)await admin.end();if(started)await cluster.stop();await rm(temp,{recursive:true,force:true});}
