import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {settings,doctor,run,createProject,MAX_WEBP,probe} from '../src/engine.mjs';
test('validação de parâmetros',()=>{assert.equal(settings().fps,15);for(const bad of [{duration:11},{start:-1},{fps:99},{fit:'x'},{audioMode:'x'},{duration:'NaN'}])assert.throws(()=>settings(bad));});
test('conversão real de vídeo com áudio',async()=>{assert.equal((await doctor()).ok,true,'FFmpeg obrigatório');const dir=await mkdtemp(join(tmpdir(),'figurinha-'));try{const input=join(dir,'input.mp4');await run(process.env.FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','testsrc2=size=160x120:rate=15','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','2','-c:v','libx264','-threads','2','-c:a','aac',input]);const m=await createProject(join(dir,'library'),await readFile(input),null,{duration:2});assert.equal(m.hasAudio,true);assert.ok(m.webpBytes<=MAX_WEBP);assert.equal(m.nativeDelivery,'not-tested');const a=await probe(join(dir,'library',m.id,'sound.ogg'));assert.equal(a.streams[0].codec_name,'opus');const p=await probe(join(dir,'library',m.id,'preview.mp4'));assert.equal(p.streams.find(s=>s.codec_type==='video').width,512);assert.ok(p.streams.some(s=>s.codec_type==='audio'));}finally{await rm(dir,{recursive:true,force:true});}});
