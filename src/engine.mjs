import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,stat,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
const exec=promisify(execFile);
export const LIMIT=16*1024*1024;
export const MAX_WEBP=500000;
export const run=(bin,args)=>exec(bin,args,{timeout:90000,maxBuffer:2*1024*1024,windowsHide:true});
const ff=(args)=>run(process.env.FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-y','-filter_threads','1',...args]);
export async function probe(path){const {stdout}=await run(process.env.FFPROBE||'ffprobe',['-v','error','-protocol_whitelist','file,pipe','-show_streams','-show_format','-of','json',path]);return JSON.parse(stdout);}
export function settings(raw={}){
 const s={start:Number(raw.start??0),duration:Number(raw.duration??5),fps:Number(raw.fps??15),fit:raw.fit??'contain',name:String(raw.name??'Figurinha').trim().slice(0,80),audioMode:raw.audioMode??'original'};
 if(!Number.isFinite(s.start)||s.start<0||s.start>3600||!Number.isFinite(s.duration)||s.duration<1||s.duration>10||![10,12,15,20,24].includes(s.fps)||!['contain','cover'].includes(s.fit)||!['original','external','none'].includes(s.audioMode))throw Error('Configuração inválida.');
 return s;
}
export async function doctor(){const result={};for(const [key,bin] of [['ffmpeg',process.env.FFMPEG||'ffmpeg'],['ffprobe',process.env.FFPROBE||'ffprobe']]){try{const {stdout}=await run(bin,['-version']);result[key]=stdout.split('\n')[0];}catch{result[key]=null;}}return {...result,ok:!!(result.ffmpeg&&result.ffprobe)};}
const visualFilter=(size,fit)=>fit==='cover'?'scale='+size+':'+size+':force_original_aspect_ratio=increase,crop='+size+':'+size:'scale='+size+':'+size+':force_original_aspect_ratio=decrease,format=rgba,pad='+size+':'+size+':(ow-iw)/2:(oh-ih)/2:color=black@0';
const hash=b=>createHash('sha256').update(b).digest('base64');
export async function createProject(root,visual,audio,raw){
 const s=settings(raw),id=randomUUID(),dir=join(root,id);
 if(!Buffer.isBuffer(visual)||!visual.length||visual.length>LIMIT||audio&&(!Buffer.isBuffer(audio)||audio.length>LIMIT))throw Error('Arquivo vazio ou maior que 16 MiB.');
 await mkdir(dir,{recursive:true});
 const source=join(dir,'source.bin'),external=join(dir,'external.bin'),webp=join(dir,'sticker.webp'),ogg=join(dir,'sound.ogg'),preview=join(dir,'preview.mp4');
 try{
 await writeFile(source,visual);if(audio)await writeFile(external,audio);
 const p=await probe(source);const v=p.streams.find(x=>x.codec_type==='video'&&!x.disposition?.attached_pic);
 if(!v||v.width*v.height>4096*4096)throw Error('Mídia visual inválida ou resolução excessiva.');
 const still=['image2','png_pipe','jpeg_pipe','webp_pipe','bmp_pipe','tiff_pipe'].includes(p.format.format_name)&&!Number.isFinite(Number(p.format.duration));
 if(still&&s.start!==0)throw Error('Imagem estática: início deve ser zero.');
 const inputDuration=Number(p.format.duration);if(!still&&Number.isFinite(inputDuration)&&s.start>=inputDuration)throw Error('Início fora do vídeo.');
 const d=!still&&Number.isFinite(inputDuration)?Math.min(s.duration,inputDuration-s.start):s.duration;
 if(d<0.2)throw Error('Trecho muito curto.');
 const vin=['-protocol_whitelist','file,pipe',...(still?['-loop','1','-framerate',String(s.fps)]:['-ss',String(s.start)]),'-i',source];
 const audioSrc=s.audioMode==='external'?external:source;
 let hasAudio=s.audioMode!=='none';
 if(hasAudio){
 if(s.audioMode==='external'&&!audio)throw Error('Selecione um áudio externo.');
 const ap=await probe(audioSrc);
 if(!ap.streams.some(x=>x.codec_type==='audio'))throw Error('Mídia sem áudio. Escolha áudio externo ou modo sem som.');
 await ff(['-protocol_whitelist','file,pipe','-ss',String(s.audioMode==='external'?0:s.start),'-i',audioSrc,'-map','0:a:0','-vn','-af','apad','-t',String(d),'-ac','1','-ar','48000','-c:a','libopus','-b:a','48k','-f','ogg',ogg]);
 }
 let selected=null;
 for(const [fps,q,size] of [[s.fps,65,512],[Math.min(s.fps,12),50,512],[10,40,384],[8,30,320],[6,20,256]]){
 await ff([...vin,'-map','0:v:'+p.streams.filter(x=>x.codec_type==='video').indexOf(v),'-an','-t',String(d),'-vf','fps='+fps+','+visualFilter(size,s.fit)+(size===512?'':',scale=512:512'),'-c:v','libwebp_anim','-quality',String(q),'-compression_level','4','-loop','0','-f','webp',webp]);
 if((await stat(webp)).size<=MAX_WEBP){selected={fps,quality:q,workSize:size};break;}
 }
 if(!selected)throw Error('Não foi possível atingir 500 KB. Reduza a duração ou escolha um trecho mais simples.');
 const af=hasAudio?['-i',ogg,'-map','0:v:0','-map','1:a:0','-c:a','aac','-b:a','96k']:['-map','0:v:0','-an'];
 await ff([...vin,...af,'-t',String(d),'-vf','fps=15,'+visualFilter(512,s.fit)+',format=yuv420p','-c:v','libx264','-threads','2','-preset','veryfast','-movflags','+faststart',preview]);
 const wb=await readFile(webp),ab=hasAudio?await readFile(ogg):null;
 if(ab&&ab.length>256000)throw Error('Áudio excede limite local.');
 const manifest={id,name:s.name||'Figurinha',createdAt:new Date().toISOString(),settings:s,duration:d,compression:selected,width:512,height:512,webpBytes:wb.length,audioBytes:ab?.length??0,webpSha256:hash(wb),audioSha256:ab?hash(ab):null,hasAudio,status:'media-ready',nativeDelivery:'not-tested'};
 await writeFile(join(dir,'manifest.json'),JSON.stringify(manifest,null,2));await rm(source,{force:true});await rm(external,{force:true});return manifest;
 }catch(e){await rm(dir,{recursive:true,force:true});throw e;}
}
