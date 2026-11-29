import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,stat,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
const exec=promisify(execFile);
// Exclude playlists, concat and other indirect input formats (local file references).
const INPUT_FORMATS='mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpeg,mpegts,gif,png_pipe,jpeg_pipe,webp_pipe,bmp_pipe,tiff_pipe,image2,mp3,wav,ogg,flac,aac';
const inputGuard=['-protocol_whitelist','file,pipe','-format_whitelist',INPUT_FORMATS];
export const LIMIT=16*1024*1024;
export const MAX_WEBP=500000;
export const run=(bin,args)=>exec(bin,args,{timeout:90000,maxBuffer:2*1024*1024,windowsHide:true});
const ff=(args)=>run(process.env.FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-y','-filter_threads','1',...args]);
export async function probe(path){const {stdout}=await run(process.env.FFPROBE||'ffprobe',['-v','error',...inputGuard,'-show_streams','-show_format','-of','json',path]);return JSON.parse(stdout);}
export function settings(raw={}){
 const s={start:Number(raw.start??0),duration:Number(raw.duration??5),fps:Number(raw.fps??15),fit:raw.fit??'contain',name:String(raw.name??'Figurinha').trim().slice(0,80),audioMode:raw.audioMode??'original'};
 if(!Number.isFinite(s.start)||s.start<0||s.start>3600||!Number.isFinite(s.duration)||s.duration<1||s.duration>10||![10,12,15,20,24].includes(s.fps)||!['contain','cover'].includes(s.fit)||!['original','external','none'].includes(s.audioMode))throw Error('Configuração inválida.');
 return s;
}
export async function doctor(){const result={};for(const [key,bin] of [['ffmpeg',process.env.FFMPEG||'ffmpeg'],['ffprobe',process.env.FFPROBE||'ffprobe']]){try{const {stdout}=await run(bin,['-version']);result[key]=stdout.split('\n')[0];}catch{result[key]=null;}}let codecs=[];if(result.ffmpeg){try{const {stdout}=await run(process.env.FFMPEG||'ffmpeg',['-hide_banner','-encoders']);codecs=['libwebp_anim','libopus','libx264','aac'].filter(c=>new RegExp('\\b'+c+'\\b').test(stdout));}catch{}}return {...result,codecs,ok:!!(result.ffmpeg&&result.ffprobe&&codecs.length===4)};}
const visualFilter=(size,fit)=>fit==='cover'?'scale='+size+':'+size+':force_original_aspect_ratio=increase,crop='+size+':'+size:'scale='+size+':'+size+':force_original_aspect_ratio=decrease,format=rgba,pad='+size+':'+size+':(ow-iw)/2:(oh-ih)/2:color=black@0';
const hash=b=>createHash('sha256').update(b).digest('base64');
export async function createProject(root,visual,audio,raw){
 const s=settings(raw),id=randomUUID(),dir=join(root,id),began=performance.now(),timings={};
 const timed=async(key,work)=>{const t=performance.now();try{return await work();}finally{timings[key]=Math.round(performance.now()-t);}};
 if(!Buffer.isBuffer(visual)||!visual.length||visual.length>LIMIT||audio&&(!Buffer.isBuffer(audio)||audio.length>LIMIT))throw Error('Arquivo vazio ou maior que 16 MiB.');
 await mkdir(dir,{recursive:true});
 const source=join(dir,'source.bin'),external=join(dir,'external.bin'),webp=join(dir,'sticker.webp'),ogg=join(dir,'sound.ogg'),preview=join(dir,'preview.mp4');
 try{
 await writeFile(source,visual);if(audio)await writeFile(external,audio);
 const p=await timed('probeMs',()=>probe(source));const v=p.streams.find(x=>x.codec_type==='video'&&!x.disposition?.attached_pic);
 if(!v||v.width*v.height>4096*4096)throw Error('Mídia visual inválida ou resolução excessiva.');
 const still=['image2','png_pipe','jpeg_pipe','webp_pipe','bmp_pipe','tiff_pipe'].includes(p.format.format_name)&&!Number.isFinite(Number(p.format.duration));
 if(still&&s.start!==0)throw Error('Imagem estática: início deve ser zero.');
 const inputDuration=Number(p.format.duration);if(!still&&Number.isFinite(inputDuration)&&s.start>=inputDuration)throw Error('Início fora do vídeo.');
 const d=!still&&Number.isFinite(inputDuration)?Math.min(s.duration,inputDuration-s.start):s.duration;
 if(d<0.2)throw Error('Trecho muito curto.');
 const vin=[...inputGuard,...(still?[]:['-ss',String(s.start)]),'-i',source];
 const videoMap='0:'+v.index;
 const padStill=still?'tpad=stop_mode=clone:stop_duration='+d+',':'';
 const audioSrc=s.audioMode==='external'?external:source;
 const hasAudio=s.audioMode!=='none';
 const encodeAudio=async()=>{if(!hasAudio)return;
 if(s.audioMode==='external'&&!audio)throw Error('Selecione um áudio externo.');
 const ap=s.audioMode==='original'?p:await probe(audioSrc);
 if(!ap.streams.some(x=>x.codec_type==='audio'))throw Error('Mídia sem áudio. Escolha áudio externo ou modo sem som.');
 await ff([...inputGuard,'-ss',String(s.audioMode==='external'?0:s.start),'-i',audioSrc,'-map','0:a:0','-vn','-sn','-dn','-map_metadata','-1','-af','aresample=48000:async=1:first_pts=0,apad','-t',String(d),'-ac','1','-ar','48000','-c:a','libopus','-b:a','48k','-f','ogg',ogg]);
 };
 let selected=null,attempts=0;
 const encodeVisual=async()=>{
 const ladder=[[s.fps,65,512],[Math.min(s.fps,12),50,512],[Math.min(s.fps,10),40,384],[Math.min(s.fps,8),30,320],[Math.min(s.fps,6),20,256],[Math.min(s.fps,5),15,192]];
 for(const [fps,q,size] of ladder){attempts++;
 await ff([...vin,'-map',videoMap,'-an','-t',String(d),'-vf',padStill+'fps='+fps+','+visualFilter(size,s.fit)+(size===512?'':',scale=512:512'),'-c:v','libwebp_anim','-quality',String(q),'-compression_level','4','-loop','0','-f','webp',webp]);
 if((await stat(webp)).size<=(hasAudio?MAX_WEBP-2048:MAX_WEBP)){selected={fps,quality:q,workSize:size};break;}
 }
 if(!selected)throw Error('Não foi possível atingir 500 KB. Reduza a duração ou escolha um trecho mais simples.');
 };
 // Wait for both child processes before cleanup even when one fails.
 const outcomes=await Promise.allSettled([timed('audioMs',encodeAudio),timed('visualMs',encodeVisual)]);
 for(const outcome of outcomes)if(outcome.status==='rejected')throw outcome.reason;
 const af=hasAudio?['-i',ogg,'-map',videoMap,'-map','1:a:0','-c:a','aac','-b:a','96k']:['-map',videoMap,'-an'];
 await timed('previewMs',()=>ff([...vin,...af,'-t',String(d),'-vf',padStill+'fps=15,'+visualFilter(512,s.fit)+',format=yuv420p','-c:v','libx264','-threads','2','-preset','veryfast','-movflags','+faststart',preview]));
 const wb=await readFile(webp),ab=hasAudio?await readFile(ogg):null;
 if(ab){const ap=await probe(ogg);if(ap.format.format_name!=='ogg'||Math.abs(Number(ap.streams[0]?.start_time??Infinity))>0.02||ap.streams.length!==1||ap.streams[0].codec_name!=='opus'||Number(ap.streams[0].sample_rate)!==48000||ap.streams[0].channels!==1)throw Error('Áudio final não é Opus mono 48 kHz.');const actual=Number(ap.format.duration);if(!Number.isFinite(actual)||Math.abs(actual-d)>0.15)throw Error('Duração do áudio incompatível com o trecho.');}
 if(ab&&ab.length>256000)throw Error('Áudio excede limite local.');
 const manifest={id,name:s.name||'Figurinha',createdAt:new Date().toISOString(),settings:s,duration:d,compression:{...selected,attempts},timings:{...timings,totalMs:Math.round(performance.now()-began)},width:512,height:512,webpBytes:wb.length,audioBytes:ab?.length??0,webpSha256:hash(wb),audioSha256:ab?hash(ab):null,hasAudio,status:'media-ready',nativeDelivery:'not-tested'};
 await writeFile(join(dir,'manifest.json'),JSON.stringify(manifest,null,2));await rm(source,{force:true});await rm(external,{force:true});return manifest;
 }catch(e){await rm(dir,{recursive:true,force:true});throw e;}
}
