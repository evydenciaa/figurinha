import {LIMIT} from './engine.mjs';
export const MAX_HEADER=16384;
export const MAX_OVERLAY=2*1024*1024;
export const MAX_BINARY_BODY=4+MAX_HEADER+2*LIMIT+MAX_OVERLAY;
const PNG_MAGIC=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]);
// Format v1: uint32 big endian JSON byte count, UTF-8 JSON, visual bytes, optional audio bytes, optional PNG overlay bytes.
export function decodeUpload(buf){
 if(!Buffer.isBuffer(buf)||buf.length<5||buf.length>MAX_BINARY_BODY)throw Error('Upload binário inválido.');
 const len=buf.readUInt32BE(0);if(len<2||len>MAX_HEADER||4+len>buf.length)throw Error('Cabeçalho de mídia inválido.');
 const h=JSON.parse(buf.subarray(4,4+len).toString('utf8'));
 const overlayBytes=h?.overlayBytes===undefined?0:h.overlayBytes;
 if(!h||!Number.isSafeInteger(h.visualBytes)||!Number.isSafeInteger(h.audioBytes)||!Number.isSafeInteger(overlayBytes)||h.visualBytes<1||h.visualBytes>LIMIT||h.audioBytes<0||h.audioBytes>LIMIT||overlayBytes<0||overlayBytes>MAX_OVERLAY||!h.settings||typeof h.settings!=='object'||Array.isArray(h.settings))throw Error('Tamanho ou configuração de mídia inválida.');
 const audioStart=4+len+h.visualBytes;
 const overlayStart=audioStart+h.audioBytes;
 if(overlayStart+overlayBytes!==buf.length)throw Error('Tamanho da mídia divergente.');
 const overlay=overlayBytes?buf.subarray(overlayStart):null;
 if(overlay&&(overlay.length<8||!overlay.subarray(0,8).equals(PNG_MAGIC)))throw Error('Camada de texto PNG inválida.');
 return {settings:h.settings,visual:buf.subarray(4+len,audioStart),audio:h.audioBytes?buf.subarray(audioStart,overlayStart):null,overlay};
}
