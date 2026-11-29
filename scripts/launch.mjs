import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {doctor} from '../src/engine.mjs';
const port=Number(process.env.PORT||8787);
if(!Number.isInteger(port)||port<1||port>65535)throw Error('PORT inválida');
const url='http://127.0.0.1:'+port;
async function status(){try{const r=await fetch(url+'/api/status',{signal:AbortSignal.timeout(1000)});if(!r.ok)return null;return await r.json();}catch{return null;}}
function browser(){if(process.platform==='win32'&&!process.argv.includes('--no-browser')){const b=spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{stdio:'ignore',detached:true,windowsHide:true});b.on('error',()=>console.log('Abra manualmente '+url));b.unref();}}
const existing=await status();
if(existing?.app==='evydencia-figurinha'){console.log('Editor já em execução: '+url);browser();process.exit(0);}
if(Number(process.versions.node.split('.')[0])<22)throw Error('Node.js 22+ necessário.');
const d=await doctor();if(!d.ok)throw Error('FFmpeg/FFprobe ou codecs ausentes. Rode npm run doctor.');
const child=spawn(process.execPath,[fileURLToPath(new URL('../src/server.mjs',import.meta.url))],{stdio:'inherit',env:{...process.env,PORT:String(port)},windowsHide:true});
let exited=false;let exitCode=1;
child.on('error',e=>{console.error(e.message);exited=true;});
child.on('exit',code=>{exited=true;exitCode=code??1;});
process.on('SIGINT',()=>child.kill());process.on('SIGTERM',()=>child.kill());
let ready=false;
for(let i=0;i<40&&!exited;i++){const s=await status();if(s?.app==='evydencia-figurinha'){ready=true;break;}await delay(250);}
if(!ready){child.kill();throw Error('Servidor não iniciou; verifique a porta '+port+' e as mensagens acima.');}
browser();console.log('Editor pronto. Ctrl+C encerra o servidor iniciado nesta janela.');
if(!exited)await new Promise(resolve=>child.once('close',resolve));
process.exitCode=exitCode;
