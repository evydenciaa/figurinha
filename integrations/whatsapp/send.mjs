// Single explicit test; no CRM, no automatic retry, no batch.
import makeWASocket,{useMultiFileAuthState,proto} from '@whiskeysockets/baileys';
import * as transport from './transport.mjs';
import qr from 'qrcode-terminal';
import {join} from 'node:path';
import {mkdir,open,rm,appendFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {prepare,validId} from './preflight.mjs';
const [id,phone,confirm]=process.argv.slice(2);
if(!validId(id)||!/^[1-9]\d{7,14}$/.test(phone||'')||confirm!=='--confirm-test'||phone!==process.env.WA_TEST_RECIPIENT||process.env.WA_TEST_ACCOUNT!=='secondary')throw Error('Defina WA_TEST_ACCOUNT=secondary, WA_TEST_RECIPIENT e confirme --confirm-test.');
const data=fileURLToPath(new URL('../../data/',import.meta.url));
const media=await prepare(join(data,'library'),id,transport);
await mkdir(data,{recursive:true});
const lockPath=join(data,'wa-test.lock');
const lock=await open(lockPath,'wx').catch(()=>{throw Error('Laboratório já em uso ou envio anterior interrompido. Investigue antes de remover o lock.');});
const record=async(status)=>appendFile(join(data,'wa-test-history.jsonl'),JSON.stringify({project:id,at:new Date().toISOString(),status})+'\n');
let sock;
try{
 transport.installSoundStickerCodec(proto);
 const {state,saveCreds}=await useMultiFileAuthState(join(data,'wa-test-auth'));
 sock=makeWASocket({auth:state,markOnlineOnConnect:false});
 sock.ev.on('creds.update',saveCreds);
 await new Promise((resolve,reject)=>{
 let started=false,settled=false;
 const finish=(error)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve();};
 const timer=setTimeout(()=>finish(Error(started?'Envio incerto; confira aparelho, não repita automaticamente.':'Conexão expirou.')),120000);
 sock.ev.on('connection.update',async({connection,qr:code})=>{
 if(settled)return;
 if(code)qr.generate(code,{small:true});
 if(connection==='close')finish(Error(started?'Conexão interrompida após tentativa; confira aparelho.':'Conexão encerrada antes de enviar; se necessário execute novamente após verificar.'));
 if(connection==='open'&&!started){started=true;try{
 await record('attempt-started');
 const result=await transport.sendSoundSticker(sock,phone+'@s.whatsapp.net',media);
 if(!result.hasAudio)throw Error('Transporte não confirmou presença de áudio');
 await record('submitted-not-playback-verified');
 console.log('Solicitação transmitida. Confirme reprodução no aparelho; não é homologação.');
 finish();
 }catch(e){finish(e);}}
 });
 });
}catch(e){await record('failed-or-uncertain');console.error(e.message);process.exitCode=1;}
finally{try{sock?.end();}finally{await lock.close();await rm(lockPath,{force:true});}}
