import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeUpload} from '../src/upload.mjs';
function frame(h,visual=Buffer.from([1,2]),audio=Buffer.from([3])){const meta=Buffer.from(JSON.stringify(h));const prefix=Buffer.alloc(4);prefix.writeUInt32BE(meta.length);return Buffer.concat([prefix,meta,visual,audio]);}
test('upload binário preserva bytes sem Base64',()=>{const h={visualBytes:2,audioBytes:1,settings:{duration:5}};const v=decodeUpload(frame(h));assert.deepEqual(v.visual,Buffer.from([1,2]));assert.deepEqual(v.audio,Buffer.from([3]));assert.equal(v.settings.duration,5);});
test('upload rejeita truncamento, excesso, tamanho negativo e cabeçalho inválido',()=>{const h={visualBytes:2,audioBytes:1,settings:{}};for(const v of [frame(h).subarray(0,-1),Buffer.concat([frame(h),Buffer.from([0])]),frame({...h,audioBytes:-1}),frame({...h,settings:[]}),frame({...h,visualBytes:999999999}),Buffer.alloc(6)])assert.throws(()=>decodeUpload(v));});
