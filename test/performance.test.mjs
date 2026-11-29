import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {run,createProject,probe} from '../src/engine.mjs';
import {parseRange} from '../src/range.mjs';
test('HTTP range bounded, suffix, malformed and multiple',()=>{assert.equal(parseRange(undefined,100),null);assert.deepEqual(parseRange('bytes=10-19',100),{start:10,end:19});assert.deepEqual(parseRange('bytes=-8',100),{start:92,end:99});assert.deepEqual(parseRange('bytes=90-',100),{start:90,end:99});for(const s of ['bytes=100-','bytes=5-2','bytes=-0','bytes=1-2,4-5','bytes=99999999999999999-','oops'])assert.equal(parseRange(s,100),false);});
test('delayed audio starts at zero after conversion, including trim',async()=>{const dir=await mkdtemp(join(tmpdir(),'figurinha-delay-'));try{
 const f=join(dir,'delayed.mp4');
 await run(process.env.FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','testsrc2=size=96x64:rate=12','-itsoffset','0.7','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','3','-c:v','libx264','-threads','1','-c:a','aac',f]);
 for(const start of [0,1]){const m=await createProject(join(dir,'lib'),await readFile(f),null,{start,duration:2,fps:12});const p=await probe(join(dir,'lib',m.id,'sound.ogg'));assert.equal(Number(p.streams[0].start_time),0);assert.ok(Math.abs(Number(p.format.duration)-2)<0.15);assert.ok(m.timings.totalMs>=0);assert.ok(m.compression.attempts>=1);}
 }finally{await rm(dir,{recursive:true,force:true});}});
