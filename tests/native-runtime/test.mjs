// Standalone PostgreSQL test only. Creates and disposes a local cluster; no Supabase network or credentials.
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';import {readFile} from 'node:fs/promises';import {randomUUID,randomBytes} from 'node:crypto';import {createServer} from 'node:http';import {createServer as tcpServer} from 'node:net';import {resolve,join} from 'node:path';import {fileURLToPath} from 'node:url';import {mkdtemp,rm,chmod} from 'node:fs/promises';import {tmpdir} from 'node:os';import {execFileSync} from 'node:child_process';import assert from 'node:assert/strict';
import {liveDb} from '../../server/db.mjs';
import {createApp} from '../../server/app.mjs';
import {generateReminders} from '../../server/worker.mjs';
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
 for(const file of ['01_schema.sql','02_functions.sql','03_supabase.sql','04_catalog_seed.sql','06_verified_storage_reference.sql'])await admin.query(await readFile(repo+'/database/'+file,'utf8'));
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
 const mk=async()=>start(createApp({db,config:{supabaseUrl:authUrl,anonKey:'local-test-publishable-placeholder',development:true},notify:()=>{}}));
 appServer=await mk();let base='http://127.0.0.1:'+appServer.address().port;
 const req=async(path,{user=users[0],method='GET',body,key,status=200}={})=>{const resp=await fetch(base+'/api/v1'+path,{method,headers:{Authorization:'Bearer '+user.token,...body?{'Content-Type':'application/json'}:{},...key?{'Idempotency-Key':key}:{}},...(body?{body:JSON.stringify(body)}:{})});const data=await resp.json();assert.equal(resp.status,status,JSON.stringify(data));return data;};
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
 console.log('NATIVE TLS RUNTIME 7/7 PASS (disposable only, synthetic Auth endpoint, not Supabase Auth or cloud connection).');
}catch(e){console.log('FAIL',String(e.message).slice(0,500));process.exitCode=1;}finally{if(appServer)await new Promise(r=>appServer.close(r));if(authServer)await new Promise(r=>authServer.close(r));if(db)await db.close();if(workerDb)await workerDb.close();if(admin)await admin.end();if(started)await cluster.stop();await rm(temp,{recursive:true,force:true});}
