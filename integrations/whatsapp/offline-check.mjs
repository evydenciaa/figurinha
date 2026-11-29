import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {proto} from '@whiskeysockets/baileys';
import * as transport from './transport.mjs';
import {run,createProject} from '../../src/engine.mjs';
import {prepare} from './preflight.mjs';

test('project -> direct buffers -> mock upload -> protobuf 134 -> decode; no account or network',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'figurinha-proto-'));
 try{
  const f=join(dir,'v.mp4'),lib=join(dir,'library');
  await run(process.env.FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','testsrc2=size=96x64:rate=15','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','2','-c:v','libx264','-threads','1','-c:a','aac',f]);
  const project=await createProject(lib,await readFile(f),null,{duration:2});
  const media=await prepare(lib,project.id,transport);
  assert.deepEqual(media.audioBuffer,await readFile(join(lib,project.id,'sound.ogg')));
  assert.equal(transport.parseWebpInfo(media.webpBuffer).exifMeta['sound-sha256'],project.audioSha256);
  const uploads=[],relays=[];
  // Synthetic endpoints, no requests made: Baileys prepares encrypted media locally.
  const sock={
   user:{id:'10000000000:1@s.whatsapp.net'},
   async waUploadToServer(_file,{mediaType}){uploads.push(mediaType);return {mediaUrl:'https://example.invalid/'+mediaType,directPath:'/'+mediaType};},
   async relayMessage(_jid,message){assert.ok(message.stickerMessage,'classification must see plain sticker before wire encoding');relays.push(proto.Message.encode(message).finish());}
  };
  const result=await transport.sendSoundSticker(sock,'10000000001@s.whatsapp.net',media);
  assert.ok(result.hasAudio);
  assert.deepEqual(uploads.sort(),['audio','sticker']);
  assert.equal(relays.length,1);

  const fields=transport.scanWireFields(relays[0]);
  assert.ok(fields.some(x=>x.fieldNum===134),'top-level protobuf field 134 missing');
  assert.ok(!fields.some(x=>x.fieldNum===26),'top-level field 26 must be replaced by field 134');

  const decoded=transport.extractSoundStickerInfo(proto.Message.decode(relays[0]));
  assert.ok(decoded.hasAudio);
  assert.equal(decoded.isAnimated,true);
  assert.equal(decoded.premium,0);
  assert.equal(decoded.emojis,'🔊');
  assert.equal(decoded.audioMimetype,'audio/ogg; codecs=opus');
  assert.equal(decoded.audioSeconds,2);
  assert.deepEqual(Buffer.from(decoded.audioMessage.fileSha256),Buffer.from(project.audioSha256,'base64'));
  assert.ok(decoded.audioMessage.streamingSidecar?.length>=10,'audio streamingSidecar absent; investigate Baileys');
  assert.equal(decoded.audioMessage.streamingSidecar.length%10,0,'streamingSidecar must be 10-byte entries');

  // Verify deviceSentMessage wrapper preserves field 134 + sidecar for multi-device sync.
  const dsm=proto.Message.encode({deviceSentMessage:{destinationJid:'10000000001@s.whatsapp.net',message:result.fullMsg.message}}).finish();
  const decodedDsm=transport.extractSoundStickerInfo(proto.Message.decode(dsm));
  assert.ok(decodedDsm.hasAudio);
  assert.equal(decodedDsm.audioMimetype,'audio/ogg; codecs=opus');
  assert.ok(decodedDsm.audioMessage.streamingSidecar?.length>=10);

  // Conventional sticker regression: field 26 intact, no field 134.
  const plain=proto.Message.fromObject({stickerMessage:{url:'https://example.invalid/plain',isAnimated:false}});
  const plainWire=transport.scanWireFields(proto.Message.encode(plain).finish());
  assert.ok(plainWire.some(x=>x.fieldNum===26));
  assert.ok(!plainWire.some(x=>x.fieldNum===134));
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('multi-chunk (>64 KiB) audio streamingSidecar produces one 10-byte entry per 64 KiB window',async()=>{
 const bigAudio=Buffer.alloc(90000,0x42);
 const sock={
  user:{id:'10000000000:1@s.whatsapp.net'},
  async waUploadToServer(_file,{mediaType}){return {mediaUrl:'https://example.invalid/'+mediaType,directPath:'/'+mediaType};},
  async relayMessage(_jid,message){
   const wire=proto.Message.encode(message).finish();
   const decoded=transport.extractSoundStickerInfo(proto.Message.decode(wire));
   assert.equal(decoded.audioMessage.streamingSidecar.length,20,'~90 KB encrypted audio needs 2 sidecar entries (20 bytes)');
  }
 };
 const dir=await mkdtemp(join(tmpdir(),'figurinha-sidecar-'));
 try{
  const img=join(dir,'img.png'),aud=join(dir,'a.wav'),lib=join(dir,'library');
  await run(process.env.FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','color=blue:size=96x64','-frames:v','1',img]);
  await run(process.env.FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','1',aud]);
  const project=await createProject(lib,await readFile(img),await readFile(aud),{duration:1,audioMode:'external'});
  const media=await prepare(lib,project.id,transport);
  await transport.sendSoundSticker(sock,'10000000001@s.whatsapp.net',{...media,audioBuffer:bigAudio,audioSeconds:10});
 }finally{await rm(dir,{recursive:true,force:true});}
});
