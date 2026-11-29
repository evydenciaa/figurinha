import http from 'node:http';
import {readFile,readdir,mkdir,stat,realpath} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {parseRange} from './range.mjs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createProject,doctor,LIMIT} from './engine.mjs';
const base=fileURLToPath(new URL('../',import.meta.url)),root=resolve(process.env.FIGURINHA_DATA||join(base,'data','library'));
const port=Number(process.env.PORT||8787),host='127.0.0.1';
await mkdir(root,{recursive:true});let busy=false,healthCache=null,healthAt=0,healthPending=null;
async function health(){if(healthCache&&Date.now()-healthAt<30000)return healthCache;if(!healthPending)healthPending=doctor().then(v=>{healthCache=v;healthAt=Date.now();return v;}).finally(()=>{healthPending=null;});return healthPending;}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const mime={'index.html':'text/html; charset=utf-8','app.js':'text/javascript; charset=utf-8','style.css':'text/css; charset=utf-8','sticker.webp':'image/webp','sound.ogg':'audio/ogg','preview.mp4':'video/mp4','manifest.json':'application/json'};
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
async function body(req){let n=0;const chunks=[];for await(const b of req){n+=b.length;if(n>Math.ceil(LIMIT*8/3)+65536)throw Error('Upload acima do limite.');chunks.push(b);}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
async function library(){const items=[];for(const entry of await readdir(root,{withFileTypes:true})){if(entry.isDirectory()&&uuid.test(entry.name)){try{items.push(JSON.parse(await readFile(join(root,entry.name,'manifest.json'),'utf8')));}catch{}}}return items.sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}
const server=http.createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cross-Origin-Resource-Policy','same-origin');res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' blob:; media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
 try{
 const allowed=['127.0.0.1:'+port,'localhost:'+port];
 if(!allowed.includes(req.headers.host)||req.headers.origin&&!allowed.map(h=>'http://'+h).includes(req.headers.origin))return json(res,403,{error:'Origem não autorizada.'});
 const path=new URL(req.url,'http://localhost').pathname;
 if(req.method==='GET'&&path==='/api/health')return json(res,200,await health());
 if(req.method==='GET'&&path==='/api/library')return json(res,200,await library());
 if(req.method==='POST'&&path==='/api/projects'){
 if(req.headers['x-figurinha-local']!=='1'||!req.headers['content-type']?.startsWith('application/json'))return json(res,403,{error:'Requisição inválida.'});
 if(busy)return json(res,409,{error:'Conversão em andamento.'});busy=true;
 try{const b=await body(req);if(typeof b.visual!=='string'||b.audio!=null&&typeof b.audio!=='string')throw Error('Mídia inválida.');const m=await createProject(root,Buffer.from(b.visual,'base64'),b.audio?Buffer.from(b.audio,'base64'):null,b.settings);return json(res,201,m);}finally{busy=false;}
 }
 if(req.method==='GET'||req.method==='HEAD'){
 let file;let name;let isMedia=false;
 if(['/','/app.js','/style.css'].includes(path)){name=path==='/'?'index.html':path.slice(1);file=join(base,'public',name);}
 else{const [,prefix,id,n]=path.split('/');if(prefix==='media'&&uuid.test(id||'')&&['sticker.webp','sound.ogg','preview.mp4','manifest.json'].includes(n)&&path==='/media/'+id+'/'+n){name=n;file=join(root,id,n);isMedia=true;}}
 if(file){try{
 if(isMedia){const canonical=await realpath(file);if(canonical!==join(await realpath(root),path.split('/')[2],name))return json(res,404,{error:'Arquivo não encontrado.'});}
 const info=await stat(file);if(!info.isFile())return json(res,404,{error:'Arquivo não encontrado.'});
 const headers={'Content-Type':mime[name],'Cache-Control':isMedia&&name!=='manifest.json'?'private, max-age=3600':'no-store','Accept-Ranges':'bytes'};
 const range=parseRange(req.headers.range,info.size);
 if(range===false){res.writeHead(416,{...headers,'Content-Range':'bytes */'+info.size});return res.end();}
 if(range){headers['Content-Range']='bytes '+range.start+'-'+range.end+'/'+info.size;headers['Content-Length']=range.end-range.start+1;}else headers['Content-Length']=info.size;
 res.writeHead(range?206:200,headers);if(req.method==='HEAD')return res.end();
 await pipeline(createReadStream(file,range||{}),res);return;
 }catch(e){if(!res.headersSent)return json(res,404,{error:'Arquivo não encontrado.'});res.destroy();return;}}
 }
 return json(res,404,{error:'Rota não encontrada.'});
 }catch(e){console.error(e.message);if(!res.headersSent)json(res,400,{error:String(e.message).slice(0,700)});}
});
server.requestTimeout=300000;server.listen(port,host,()=>console.log('Evydência Figurinha Studio: http://'+host+':'+port));
