// Download pinned public TensorFlow COCO-SSD weights, only at build/dev startup.
// User images are never transmitted; generated files are not committed.
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,rename,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
const lock=JSON.parse(await readFile(new URL('./photo-model-lock.json',import.meta.url),'utf8'));
const dir=resolve('public/photo-model');await mkdir(dir,{recursive:true});
const matches=(b,f)=>b.length===f.bytes && createHash('sha256').update(b).digest('hex')===f.sha256;
try{
 await Promise.all(lock.files.map(async f=>{
  if(!/^(model\.json|group1-shard[1-5]of5)$/.test(f.name))throw Error('Unexpected asset name');
  const path=resolve(dir,f.name);
  try{if(matches(await readFile(path),f))return;}catch{}
  const res=await fetch(new URL(f.name,lock.source),{redirect:'error',signal:AbortSignal.timeout(60000)});
  if(!res.ok)throw Error('Model host returned '+res.status);
  const data=Buffer.from(await res.arrayBuffer());
  if(!matches(data,f))throw Error('Model checksum mismatch: '+f.name);
  await writeFile(path+'.tmp',data);await rename(path+'.tmp',path);
 }));
 await writeFile(resolve(dir,'ready.json'),JSON.stringify({version:1,model:'COCO-SSD lite_mobilenet_v2'}));
 console.log('Prepared pinned same-origin COCO-SSD photo model.');
}catch(e){
 await rm(resolve(dir,'ready.json'),{force:true});
 console.warn('Photo model assets not prepared. App will try official CDN or offer manual input: '+e.message);
 // The rest of Bếp Nhà must build even when the optional model host is unavailable.
}
