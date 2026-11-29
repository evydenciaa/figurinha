import {LIMIT} from './engine.mjs';
export const MAX_HEADER=16384;
export const MAX_BINARY_BODY=4+MAX_HEADER+2*LIMIT;
// Format v1: uint32 big endian JSON byte count, UTF-8 JSON, visual bytes, optional audio bytes.
export function decodeUpload(buf){
 if(!Buffer.isBuffer(buf)||buf.length<5||buf.length>MAX_BINARY_BODY)throw Error('Upload binário inválido.');
 const len=buf.readUInt32BE(0);if(len<2||len>MAX_HEADER||4+len>buf.length)throw Error('Cabeçalho de mídia inválido.');
 const h=JSON.parse(buf.subarray(4,4+len).toString('utf8'));
 if(!h||!Number.isSafeInteger(h.visualBytes)||!Number.isSafeInteger(h.audioBytes)||h.visualBytes<1||h.visualBytes>LIMIT||h.audioBytes<0||h.audioBytes>LIMIT||!h.settings||typeof h.settings!=='object'||Array.isArray(h.settings))throw Error('Tamanho ou configuração de mídia inválida.');
 const end=4+len+h.visualBytes;if(end+h.audioBytes!==buf.length)throw Error('Tamanho da mídia divergente.');
 return {settings:h.settings,visual:buf.subarray(4+len,end),audio:h.audioBytes?buf.subarray(end):null};
}
