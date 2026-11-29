import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {proto} from '@whiskeysockets/baileys';
import * as upstream from 'wa-sound-sticker';
import {run,createProject} from '../../src/engine.mjs';
import {prepare} from './preflight.mjs';
test('project -> direct buffers -> mock upload -> protobuf 134 -> decode; no account or network',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'figurinha-proto-'));
 try{
 const f=join(dir,'v.mp4'),lib=join(dir,'library');
 await run(process.env.FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','testsrc2=size=96x64:rate=15','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','2','-c:v','libx264','-threads','1','-c:a','aac',f]);
 const project=await createProject(lib,await readFile(f),null,{duration:2});
 const media=await prepare(lib,project.id,upstream);
 assert.deepEqual(media.audioBuffer,await readFile(join(lib,project.id,'sound.ogg')));
 assert.equal(upstream.parseWebpInfo(media.webpBuffer).exifMeta['sound-sha256'],project.audioSha256);
 const uploads=[],relays=[];
 // Synthetic endpoints, no requests made: Baileys prepares encrypted media locally.
 const sock={user:{id:'10000000000:1@s.whatsapp.net'},async waUploadToServer(_file,{mediaType}){uploads.push(mediaType);return {mediaUrl:'https://example.invalid/'+mediaType,directPath:'/'+mediaType};},async relayMessage(_jid,message){assert.ok(message.stickerMessage,'classification must see plain sticker before wire encoding');relays.push(proto.Message.encode(message).finish());}};
 const result=await upstream.sendSoundSticker(sock,'10000000001@s.whatsapp.net',media);
 assert.ok(result.hasAudio);assert.deepEqual(uploads.sort(),['audio','sticker']);assert.equal(relays.length,1);
 const fields=upstream.scanWireFields(relays[0]);assert.ok(fields.some(x=>x.fieldNum===134));assert.ok(!fields.some(x=>x.fieldNum===26));
 const decoded=upstream.extractSoundStickerInfo(proto.Message.decode(relays[0]));
 assert.ok(decoded.hasAudio);assert.equal(decoded.audioMimetype,'audio/ogg; codecs=opus');assert.equal(decoded.audioSeconds,2);
 assert.deepEqual(Buffer.from(decoded.audioMessage.fileSha256),Buffer.from(project.audioSha256,'base64'));
 assert.ok(decoded.audioMessage.streamingSidecar?.length,'audio streamingSidecar absent; investigate Baileys');
 const plain=proto.Message.fromObject({stickerMessage:{url:'https://example.invalid/plain',isAnimated:false}});
 assert.ok(upstream.scanWireFields(proto.Message.encode(plain).finish()).some(x=>x.fieldNum===26));
 assert.ok(!upstream.scanWireFields(proto.Message.encode(plain).finish()).some(x=>x.fieldNum===134));
 }finally{await rm(dir,{recursive:true,force:true});}
});
