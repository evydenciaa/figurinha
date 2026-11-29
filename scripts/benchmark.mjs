import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir,cpus,platform,totalmem} from 'node:os';
import {join} from 'node:path';
import {doctor,run,createProject} from '../src/engine.mjs';
const repeats=Number(process.argv[2]??3);
if(!Number.isInteger(repeats)||repeats<1||repeats>10)throw Error('Repetições: 1 a 10.');
const env=await doctor();if(!env.ok)throw Error('FFmpeg indisponível.');
const dir=await mkdtemp(join(tmpdir(),'figurinha-bench-'));
const ff=args=>run(process.env.FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-y',...args]);
const quantile=(values,q)=>[...values].sort((a,b)=>a-b)[Math.max(0,Math.ceil(q*values.length)-1)];
try{
 const source=join(dir,'v.mp4'),image=join(dir,'img.png'),audio=join(dir,'a.wav');
 await ff(['-f','lavfi','-i','testsrc2=size=1280x720:rate=24','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','10','-c:v','libx264','-preset','ultrafast','-crf','28','-threads','2','-c:a','aac',source]);
 await ff(['-f','lavfi','-i','color=blue:size=320x240','-frames:v','1','-threads','1',image]);
 await ff(['-f','lavfi','-i','sine=frequency=500:sample_rate=48000','-t','5',audio]);
 const v=await readFile(source),i=await readFile(image),a=await readFile(audio);
 const cases=[{name:'720p-5s',visual:v,audio:null,settings:{duration:5,fps:15}},{name:'720p-10s',visual:v,audio:null,settings:{duration:10,fps:15}},{name:'image-audio-5s',visual:i,audio:a,settings:{duration:5,audioMode:'external'}}];
 const results=[];
 for(const c of cases){const samples=[];for(let n=0;n<repeats;n++){const m=await createProject(join(dir,'lib'),c.visual,c.audio,c.settings);samples.push({ms:m.timings?.totalMs??null,timings:m.timings,bytes:m.webpBytes,audioBytes:m.audioBytes,attempts:m.compression.attempts,fps:m.compression.fps});await rm(join(dir,'lib',m.id),{recursive:true,force:true});}const times=samples.map(x=>x.ms);results.push({profile:c.name,medianMs:quantile(times,.5),p95Ms:quantile(times,.95),samples});}
 console.log(JSON.stringify({platform:platform(),cpu:cpus()[0]?.model,logicalCpus:cpus().length,ramBytes:totalmem(),node:process.version,ffmpeg:env.ffmpeg,repeats,results},null,2));
}finally{await rm(dir,{recursive:true,force:true});}
