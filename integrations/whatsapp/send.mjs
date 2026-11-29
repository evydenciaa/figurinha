// Experimental; no CRM, no batch, one explicitly authorized recipient.
import makeWASocket,{useMultiFileAuthState,proto} from '@whiskeysockets/baileys';
import {installSoundStickerCodec,sendSoundSticker} from 'wa-sound-sticker';
import qr from 'qrcode-terminal';
import {resolve,join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const [id,phone,confirm]=process.argv.slice(2);
if(!/^[a-f0-9-]{36}$/.test(id||'')||!/^[1-9]\d{7,14}$/.test(phone||'')||confirm!=='--confirm-test'||phone!==process.env.WA_TEST_RECIPIENT)throw Error('Uso: node send.mjs <id> <telefone autorizado> --confirm-test; defina WA_TEST_RECIPIENT.');
const data=fileURLToPath(new URL('../../data/',import.meta.url)),dir=join(data,'library',id);
const m=JSON.parse(await readFile(join(dir,'manifest.json'),'utf8'));if(!m.hasAudio)throw Error('Projeto sem áudio.');
installSoundStickerCodec(proto);
const {state,saveCreds}=await useMultiFileAuthState(join(data,'wa-test-auth'));
const sock=makeWASocket({auth:state,markOnlineOnConnect:false});
sock.ev.on('creds.update',saveCreds);
let sent=false;
const timer=setTimeout(()=>{console.error('Tempo de conexão/envio esgotado. Não reenviar automaticamente.');sock.end();process.exitCode=1;},120000);
sock.ev.on('connection.update',async({connection,qr:code})=>{
 if(code)qr.generate(code,{small:true});
 if(connection==='close'){clearTimeout(timer);if(!sent)process.exitCode=1;}
 if(connection==='open'&&!sent){sent=true;try{await sendSoundSticker(sock,phone+'@s.whatsapp.net',{filePath:resolve(dir,'preview.mp4'),useVideoAudio:true,fit:'contain',packName:'Evydência',publisher:'Evydência'});console.log('Pedido transmitido; confirme reprodução no aparelho.');}catch(e){console.error(e.message);process.exitCode=1;}finally{clearTimeout(timer);sock.end();}}
});
