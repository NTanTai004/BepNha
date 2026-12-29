// Real HTTP + Socket.IO server process, ephemeral local SQL and demo users.
// node tests/qa-realtime.mjs (never points at cloud)
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {randomUUID} from 'node:crypto';
import {mkdtemp,symlink,rm,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {io} from 'socket.io-client';
const repo=process.cwd(),cwd=await mkdtemp(join(tmpdir(),'bepnha-socket-'));await symlink(resolve('database'),join(cwd,'database'),'dir');
const probe=createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
const child=spawn(process.execPath,[resolve('server/index.mjs')],{cwd,env:{...process.env,BEPNHA_LOCAL_DEMO:'1',NODE_ENV:'development',HOST:'127.0.0.1',PORT:String(port),DATABASE_URL:'',SUPABASE_URL:'',SUPABASE_ANON_KEY:'',SUPABASE_STORAGE_SERVICE_KEY:'',GEMINI_API_KEY:'',VAPID_PRIVATE_KEY:'',VAPID_PUBLIC_KEY:''},stdio:['ignore','pipe','pipe']});let log='';child.stdout.on('data',d=>log+=d);child.stderr.on('data',d=>log+=d);
const base='http://127.0.0.1:'+port;const sockets=[];const rows=[];let users,space,path,events=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));const outcome=async(id,title,fn)=>{try{await fn();rows.push({id,title,status:'PASS'});console.log('PASS',id,title)}catch(e){rows.push({id,title,status:'FAIL',evidence:e.message});console.log('FAIL',id,title,e.message)}};
async function req(path,actor=0,{method='GET',body,key,expected=200}={}){const r=await fetch(base+'/api/v1'+path,{method,headers:{Authorization:'Bearer '+users[actor].token,'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},...(body?{body:JSON.stringify(body)}:{})});assert.equal(r.status,expected,method+' '+path+' '+r.status);return r.json();}
async function connect(token,expect=true){const s=io(base,{auth:{token},transports:['websocket'],autoConnect:false,reconnection:false});sockets.push(s);const actual=await new Promise(r=>{const t=setTimeout(()=>r('timeout'),4500);s.once('connect',()=>{clearTimeout(t);r(true)});s.once('connect_error',()=>{clearTimeout(t);r(false)});s.connect()});assert.equal(actual,expect);return s;}
const subscribe=(s,space)=>new Promise((resolve,reject)=>s.timeout(3000).emit('chat:subscribe',space,(err,res)=>err?reject(err):resolve(res)));
try{
 let ready=false;for(let i=0;i<450;i++){if(child.exitCode!==null)break;try{const r=await fetch(base+'/api/health');if(r.ok){ready=true;break}}catch{}await sleep(200)}assert.ok(ready,'server process did not start: '+log.slice(-400));
 users=(await(await fetch(base+'/api/config')).json()).demoUsers;assert.equal(users.length,3);await req('/me',0);await req('/me',1);await req('/me',2);let profile=await req('/me',1);
 const personal=(await req('/spaces',0)).find(x=>x.kind==='personal').id;space=(await req('/spaces',0,{method:'POST',body:{kind:'household',name:'QA sockets',convert_space_id:personal,confirm_share:true}})).id;assert.equal(space,personal);path='/spaces/'+space;
 const inv=await req(path+'/invitations',0,{method:'POST',body:{email:users[1].email,role:'member'}});await req('/invitations/accept',1,{method:'POST',body:{token:inv.token}});
 let sa,sb,sc;
 await outcome('RT-01','Actual socket handshake rejects invalid token; nonmember subscription denied',async()=>{await connect('invalid',false);sa=await connect(users[0].token);sb=await connect(users[1].token);sc=await connect(users[2].token);assert.equal((await subscribe(sa,space)).ok,true);assert.equal((await subscribe(sb,space)).ok,true);assert.equal((await subscribe(sc,space)).ok,false);});
 await outcome('RT-02','Member gets refresh, nonmember does not; SQL read includes committed message',async()=>{let a=0,b=0,c=0;sa.on('chat:refresh',()=>a++);sb.on('chat:refresh',()=>b++);sc.on('chat:refresh',()=>c++);const msg=await req(path+'/chat/messages',0,{method:'POST',body:{body:'QA realtime'},key:randomUUID()});for(let i=0;i<35&&!b;i++)await sleep(80);assert.ok(a>=1&&b>=1);assert.equal(c,0);assert.ok((await req(path+'/chat/messages',1)).messages.some(m=>m.id===msg.id));});
 await outcome('RT-03','Revoke membership disconnects channel, no subsequent chat refresh, HTTP denied',async()=>{let denied=0,updates=0;sb.on('chat:access-revoked',()=>denied++);sb.on('chat:refresh',()=>updates++);await req(path+'/members/'+profile.id,0,{method:'DELETE'});await req(path+'/chat/messages',0,{method:'POST',body:{body:'QA after revocation'},key:randomUUID()});for(let i=0;i<35&&!denied;i++)await sleep(80);assert.equal(denied,1);assert.equal(updates,0);assert.equal((await subscribe(sb,space)).ok,false);await req(path+'/chat/messages',1,{expected:403});});
 await outcome('RT-04','Reconnect after rejoin uses current interval only; retry deduplicates persisted message',async()=>{const inv2=await req(path+'/invitations',0,{method:'POST',body:{email:users[1].email,role:'member'}});await req('/invitations/accept',1,{method:'POST',body:{token:inv2.token}});sb.disconnect();const reconnect=await connect(users[1].token);assert.equal((await subscribe(reconnect,space)).ok,true);assert.equal((await req(path+'/chat/messages',1)).messages.length,0);const key=randomUUID(),body={body:'QA after rejoin'};const m=await req(path+'/chat/messages',0,{method:'POST',body,key});assert.equal((await req(path+'/chat/messages',0,{method:'POST',body,key})).id,m.id);const hist=await req(path+'/chat/messages',1);assert.equal(hist.messages.length,1);assert.equal(hist.messages[0].id,m.id);});
 await outcome('RT-05','Archive owner space disconnects every subscriber and rejects resubscription',async()=>{
   const ownerSocket=await connect(users[0].token),memberSocket=await connect(users[1].token);
   assert.equal((await subscribe(ownerSocket,space)).ok,true);assert.equal((await subscribe(memberSocket,space)).ok,true);
   let ownerDenied=0,memberDenied=0;
   ownerSocket.on('chat:access-revoked',()=>ownerDenied++);
   memberSocket.on('chat:access-revoked',()=>memberDenied++);
   await req(path,0,{method:'DELETE',body:{confirm_delete:true}});
   for(let i=0;i<45&&(!ownerDenied||!memberDenied);i++)await sleep(100);
   assert.equal(ownerDenied,1);assert.equal(memberDenied,1);
   assert.equal((await subscribe(ownerSocket,space)).ok,false);assert.equal((await subscribe(memberSocket,space)).ok,false);
   await req(path+'/chat/messages',0,{expected:403});await req(path+'/chat/messages',1,{expected:403});
 });
}catch(e){rows.push({id:'RT-INIT',title:'Khởi tạo realtime',status:'FAIL',evidence:e.message});console.log('FAIL RT-INIT',e.message);}
finally{for(const s of sockets)s.disconnect();child.kill('SIGTERM');await Promise.race([new Promise(r=>child.once('exit',r)),sleep(2500)]);await rm(cwd,{recursive:true,force:true});if(process.env.QA_RESULTS)await writeFile(process.env.QA_RESULTS,JSON.stringify(rows,null,2));console.log('QA REALTIME SUMMARY',rows.filter(r=>r.status==='PASS').length+'/'+rows.length);if(rows.some(r=>r.status==='FAIL'))process.exitCode=1;}
