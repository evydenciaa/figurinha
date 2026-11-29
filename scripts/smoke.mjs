import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {run,probe} from '../src/engine.mjs';
const dir=await mkdtemp(join(tmpdir(),'figurinha-smoke-')),root=join(dir,'library');
let child;
async function start(){
 child=spawn(process.execPath,[fileURLToPath(new URL('../src/server.mjs',import.meta.url))],{env:{...process.env,PORT:'0',FIGURINHA_DATA:root},stdio:['ignore','pipe','pipe']});
 const c=child;
 return new Promise((resolve,reject)=>{
 let out='';const timer=setTimeout(()=>reject(Error('Servidor não iniciou')),15000);
 c.stderr.on('data',b=>process.stderr.write(b));
 c.on('error',e=>{clearTimeout(timer);reject(e);});
 c.on('exit',code=>{clearTimeout(timer);reject(Error('Servidor terminou: '+code));});
 c.stdout.on('data',b=>{out+=b.toString();const m=out.match(/http:\/\/127\.0\.0\.1:\d+/);if(m){clearTimeout(timer);resolve(m[0]);}});
 });
}
async function stop(){if(!child)return;const c=child;child=null;if(c.exitCode===null&&c.signalCode===null){const closed=once(c,'close');c.kill();await closed;}}
async function request(url,opts){const r=await fetch(url,{signal:AbortSignal.timeout(120000),...opts});return r;}
function payload(visual,audio,settings){const meta=Buffer.from(JSON.stringify({visualBytes:visual.length,audioBytes:audio?.length??0,settings}));const h=Buffer.alloc(4);h.writeUInt32BE(meta.length);return Buffer.concat([h,meta,visual,...(audio?[audio]:[])]);}
try{
 const f=join(dir,'demo.mp4');
 await run(process.env.FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','testsrc2=size=160x120:rate=12','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','2','-c:v','libx264','-threads','1','-c:a','aac',f]);
 const visual=await readFile(f);let base=await start();
 assert.equal((await (await request(base+'/api/status')).json()).app,'evydencia-figurinha');
 assert.equal((await (await request(base+'/api/health')).json()).ok,true);
 assert.match(await (await request(base+'/')).text(),/FIGURINHA STUDIO/);
 const headers={'Content-Type':'application/octet-stream','X-Figurinha-Local':'1'};
 const forbidden=await request(base+'/api/projects',{method:'POST',headers:{...headers,Origin:'https://example.invalid'},body:payload(visual,null,{duration:2})});assert.equal(forbidden.status,403);
 const r=await request(base+'/api/projects',{method:'POST',headers,body:payload(visual,null,{name:'Smoke',duration:2,fps:12})});
 const m=await r.json();assert.equal(r.status,201,JSON.stringify(m));assert.ok(m.hasAudio);assert.ok(m.webpBytes<=500000);
 const media=base+'/media/'+m.id+'/preview.mp4';
 const range=await request(media,{headers:{Range:'bytes=0-31'}});assert.equal(range.status,206);assert.equal((await range.arrayBuffer()).byteLength,32);assert.match(range.headers.get('content-range'),/^bytes 0-31\//);
 const invalid=await request(media,{headers:{Range:'bytes=999999999-'}});assert.equal(invalid.status,416);
 const a=await probe(join(root,m.id,'sound.ogg'));assert.equal(a.streams[0].codec_name,'opus');assert.equal(Number(a.streams[0].start_time),0);
 const legacy=await request(base+'/api/projects',{method:'POST',headers:{'Content-Type':'application/json','X-Figurinha-Local':'1'},body:JSON.stringify({visual:visual.toString('base64'),settings:{duration:1,audioMode:'none'}})});assert.equal(legacy.status,201);await legacy.json();
 await stop();base=await start();
 const list=await (await request(base+'/api/library')).json();assert.ok(list.some(x=>x.id===m.id));assert.equal(list.length,2);
 console.log(JSON.stringify({status:'passed',checks:['server','health','html','origin guard','binary upload','legacy upload','conversion','opus PTS','range 206/416','library persistence'],nativeWhatsApp:'not-tested',timings:m.timings},null,2));
}finally{await stop();await rm(dir,{recursive:true,force:true});}
