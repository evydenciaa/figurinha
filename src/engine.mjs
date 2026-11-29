import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,stat,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {inspectAnimatedWebp} from './webp-info.mjs';
const exec=promisify(execFile);
// Exclude playlists, concat and other indirect input formats (local file references).
const INPUT_FORMATS='mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpeg,mpegts,gif,png_pipe,jpeg_pipe,webp_pipe,bmp_pipe,tiff_pipe,image2,mp3,wav,ogg,flac,aac';
const inputGuard=['-protocol_whitelist','file,pipe','-format_whitelist',INPUT_FORMATS];
const PNG_MAGIC=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]);
export const LIMIT=16*1024*1024;
export const MAX_WEBP=500000;
export const run=(bin,args)=>exec(bin,args,{timeout:90000,maxBuffer:2*1024*1024,windowsHide:true});
const ff=(args)=>run(process.env.FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-y','-filter_threads','1',...args]);
export async function probe(path){const {stdout}=await run(process.env.FFPROBE||'ffprobe',['-v','error',...inputGuard,'-show_streams','-show_format','-of','json',path]);return JSON.parse(stdout);}
export function settings(raw={}){
 const s={start:Number(raw.start??0),duration:Number(raw.duration??5),fps:Number(raw.fps??15),fit:raw.fit??'contain',name:String(raw.name??'Figurinha').trim().slice(0,80),audioMode:raw.audioMode??'original',volume:Number(raw.volume??100),chroma:raw.chroma==='1'||raw.chroma===true,chromaColor:String(raw.chromaColor??'#12c424'),chromaTolerance:Number(raw.chromaTolerance??0.16),chromaBlend:Number(raw.chromaBlend??0.06),chromaAutoCrop:raw.chromaAutoCrop==='1'||raw.chromaAutoCrop===true,fitWhole:raw.fitWhole==='1'||raw.fitWhole===true};
 if(!/^#[0-9a-fA-F]{6}$/.test(s.chromaColor)||!Number.isFinite(s.chromaTolerance)||s.chromaTolerance<0.01||s.chromaTolerance>0.5||!Number.isFinite(s.chromaBlend)||s.chromaBlend<0||s.chromaBlend>0.3)throw Error('Configuração de chroma key inválida.');
 if(s.fitWhole&&(s.start!==0||s.audioMode!=='original'))throw Error('Ajustar vídeo inteiro requer início zero e áudio original.');
 if(!Number.isFinite(s.start)||s.start<0||s.start>3600||!Number.isFinite(s.duration)||s.duration<1||s.duration>10||![10,12,15,20,24].includes(s.fps)||!['contain','cover'].includes(s.fit)||!['original','external','none'].includes(s.audioMode)||!Number.isFinite(s.volume)||s.volume<0||s.volume>200)throw Error('Configuração inválida.');
 return s;
}
export async function doctor(){const result={};for(const [key,bin] of [['ffmpeg',process.env.FFMPEG||'ffmpeg'],['ffprobe',process.env.FFPROBE||'ffprobe']]){try{const {stdout}=await run(bin,['-version']);result[key]=stdout.split(/\r?\n/)[0].trim();}catch{result[key]=null;}}let codecs=[];if(result.ffmpeg){try{const {stdout}=await run(process.env.FFMPEG||'ffmpeg',['-hide_banner','-encoders']);codecs=['libwebp_anim','libopus','libx264','aac'].filter(c=>new RegExp('\\b'+c+'\\b').test(stdout));}catch{}}return {...result,codecs,ok:!!(result.ffmpeg&&result.ffprobe&&codecs.length===4)};}
const visualFilter=(size,fit)=>fit==='cover'?'scale='+size+':'+size+':force_original_aspect_ratio=increase,crop='+size+':'+size:'scale='+size+':'+size+':force_original_aspect_ratio=decrease,format=rgba,pad='+size+':'+size+':(ow-iw)/2:(oh-ih)/2:color=black@0';
const hash=b=>createHash('sha256').update(b).digest('base64');

async function detectChromaCrop({vin,videoMap,speedVideo,padStill,d,keyColor,tolerance,blend,srcW,srcH}){
 const probeW=Math.min(320,Math.max(64,Math.floor(srcW/2)*2));
 const probeH=Math.max(64,Math.round((srcH*probeW)/srcW/2)*2);
 const vf=`${speedVideo}${padStill}fps=12,scale=${probeW}:${probeH},format=rgba,colorkey=${keyColor}:${tolerance}:${blend},alphaextract,cropdetect=limit=8:round=2:reset=1`;
 const {stderr}=await run(process.env.FFMPEG||'ffmpeg',['-hide_banner','-loglevel','info','-nostdin','-filter_threads','1',...vin,'-map',videoMap,'-an','-t',String(d),'-vf',vf,'-f','null','-']);
 let minX=Infinity,minY=Infinity,maxX=-1,maxY=-1;
 for(const m of stderr.matchAll(/x1:(\d+)\s+x2:(\d+)\s+y1:(\d+)\s+y2:(\d+)/g)){
  const x1=Number(m[1]),x2=Number(m[2]),y1=Number(m[3]),y2=Number(m[4]);
  if(x2>x1&&y2>y1){if(x1<minX)minX=x1;if(y1<minY)minY=y1;if(x2>maxX)maxX=x2;if(y2>maxY)maxY=y2;}
 }
 if(!Number.isFinite(minX)||maxX<=minX||maxY<=minY)return null;
 const sx=srcW/probeW,sy=srcH/probeH;
 const padX=Math.round(srcW*0.025),padY=Math.round(srcH*0.025);
 const x1=Math.max(0,Math.floor((minX*sx-padX)/2)*2);
 const y1=Math.max(0,Math.floor((minY*sy-padY)/2)*2);
 const x2=Math.min(srcW,Math.ceil(((maxX+1)*sx+padX)/2)*2);
 const y2=Math.min(srcH,Math.ceil(((maxY+1)*sy+padY)/2)*2);
 const w=Math.max(64,Math.floor((x2-x1)/2)*2);
 const h=Math.max(64,Math.floor((y2-y1)/2)*2);
 if(w>=srcW*0.96&&h>=srcH*0.96)return null;
 return {x:x1,y:y1,w:Math.min(w,srcW-x1),h:Math.min(h,srcH-y1),srcW,srcH};
}

export async function createProject(root,visual,audio,raw,opts={}){
 const s=settings(raw),id=randomUUID(),dir=join(root,id),began=performance.now(),timings={};
 const emit=p=>{try{opts?.onProgress?.(p);}catch{}};
 const timed=async(key,work)=>{const t=performance.now();try{return await work();}finally{timings[key]=Math.round(performance.now()-t);}};
 if(!Buffer.isBuffer(visual)||!visual.length||visual.length>LIMIT||audio&&(!Buffer.isBuffer(audio)||audio.length>LIMIT))throw Error('Arquivo vazio ou maior que 16 MiB.');
 const overlayBuf=opts?.overlay??null;
 if(overlayBuf!==null&&(!Buffer.isBuffer(overlayBuf)||overlayBuf.length<8||overlayBuf.length>2*1024*1024||!overlayBuf.subarray(0,8).equals(PNG_MAGIC)))throw Error('Camada de texto PNG inválida.');
 await mkdir(dir,{recursive:true});
 const source=join(dir,'source.bin'),external=join(dir,'external.bin'),overlayPath=join(dir,'overlay.png'),webp=join(dir,'sticker.webp'),ogg=join(dir,'sound.ogg'),preview=join(dir,'preview.mp4');
 try{
  emit({phase:'probe',percent:10,label:'Analisando mídia (FFprobe)…',attempt:0});
  await writeFile(source,visual);
  if(audio)await writeFile(external,audio);
  if(overlayBuf)await writeFile(overlayPath,overlayBuf);
  const p=await timed('probeMs',()=>probe(source));const v=p.streams.find(x=>x.codec_type==='video'&&!x.disposition?.attached_pic);
  if(!v||v.width*v.height>4096*4096)throw Error('Mídia visual inválida ou resolução excessiva.');
  const still=['image2','png_pipe','jpeg_pipe','webp_pipe','bmp_pipe','tiff_pipe'].includes(p.format.format_name)&&!Number.isFinite(Number(p.format.duration));
  if(still&&s.start!==0)throw Error('Imagem estática: início deve ser zero.');
  const inputDuration=Number(p.format.duration);if(!still&&Number.isFinite(inputDuration)&&s.start>=inputDuration)throw Error('Início fora do vídeo.');
  const videoDuration=Number(v.duration??p.format.duration);
  if(s.fitWhole&&(still||!Number.isFinite(videoDuration)||videoDuration<=0||videoDuration>12.375))throw Error('Ajuste integral disponível para vídeos de até 12,375 s. Selecione um trecho manualmente.');
  const d=s.fitWhole?Math.min(9.9,videoDuration):!still&&Number.isFinite(inputDuration)?Math.min(s.duration,inputDuration-s.start):s.duration;
  const speed=s.fitWhole?videoDuration/d:1;
  const speedVideo=speed>1?'setpts=PTS/'+speed.toFixed(8)+',':'';
  const speedAudio=speed>1?',atempo='+speed.toFixed(8):'';
  const keyColor='0x'+s.chromaColor.slice(1);
  if(d<0.2)throw Error('Trecho muito curto.');
  const vin=[...inputGuard,...(s.chroma?['-threads','2']:[]),...(still?[]:['-ss',String(s.start)]),'-i',source];
  const videoMap='0:'+v.index;
  const padStill=still?'tpad=stop_mode=clone:stop_duration='+d+',':'';
  const audioSrc=s.audioMode==='external'?external:source;
  const hasAudio=s.audioMode!=='none';
  const volPrefix=s.volume!==100?`volume=${(s.volume/100).toFixed(3)},`:'';

  let autoCrop=null;
  if(s.chroma&&s.chromaAutoCrop){
   emit({phase:'crop',percent:18,label:'Calculando enquadramento fixo em todos os quadros…',attempt:0});
   autoCrop=await timed('cropMs',()=>detectChromaCrop({vin,videoMap,speedVideo,padStill,d,keyColor,tolerance:s.chromaTolerance,blend:s.chromaBlend,srcW:v.width,srcH:v.height}));
  }
  const cropPrefix=autoCrop?`crop=${autoCrop.w}:${autoCrop.h}:${autoCrop.x}:${autoCrop.y},`:'';
  const frameChain=(size,fps)=>speedVideo+padStill+'fps='+fps+','+cropPrefix+(s.chroma?`scale=${size}:${size}:force_original_aspect_ratio=${s.fit==='cover'?'increase':'decrease'},format=rgba,colorkey=${keyColor}:${s.chromaTolerance}:${s.chromaBlend},despill=type=green:mix=0.5,`+(s.fit==='cover'?`crop=${size}:${size}`:`pad=${size}:${size}:(ow-iw)/2:(oh-ih)/2:color=black@0`)+(size===512?'':',scale=512:512:flags=bilinear')+',format=yuva420p':visualFilter(size,s.fit)+(size===512?'':',scale=512:512'));

  emit({phase:'encode',percent:25,label:hasAudio?'Codificando WebP e áudio Opus em paralelo…':'Codificando WebP animado…',attempt:1});
  const encodeAudio=async()=>{if(!hasAudio)return;
   if(s.audioMode==='external'&&!audio)throw Error('Selecione um áudio externo.');
   const ap=s.audioMode==='original'?p:await probe(audioSrc);
   if(!ap.streams.some(x=>x.codec_type==='audio'))throw Error('Mídia sem áudio. Escolha áudio externo ou modo sem som.');
   await ff([...inputGuard,'-ss',String(s.audioMode==='external'?0:s.start),'-i',audioSrc,'-map','0:a:0','-vn','-sn','-dn','-map_metadata','-1','-af',volPrefix+'aresample=48000:async=1:first_pts=0'+speedAudio+',apad','-t',String(d),'-ac','1','-ar','48000','-c:a','libopus','-b:a','48k','-f','ogg',ogg]);
  };
  let selected=null,attempts=0;
  const encodeVisual=async()=>{
   const ladder=s.chroma
    ?(d>7
      ?(autoCrop
        ?[[Math.min(s.fps,6),20,320,4],[Math.min(s.fps,7),15,320,4],[Math.min(s.fps,6),18,256,4],[Math.min(s.fps,6),15,224,4],[5,12,192,4]]
        :[[Math.min(s.fps,8),20,320,3],[Math.min(s.fps,8),15,256,3],[Math.min(s.fps,8),20,192,3],[6,15,160,3],[5,10,128,3]])
      :[[Math.min(s.fps,12),45,384,3],[Math.min(s.fps,10),30,256,3],[8,20,192,3],[6,15,160,3],[5,10,128,3]])
    :[[s.fps,65,512,4],[Math.min(s.fps,12),50,512,4],[Math.min(s.fps,10),40,384,4],[Math.min(s.fps,8),30,320,4],[Math.min(s.fps,6),20,256,4],[Math.min(s.fps,5),15,192,4]];
   for(const [fps,q,size,comp] of ladder){attempts++;
    emit({phase:'visual',percent:Math.min(72,25+attempts*8),label:`Compressão inteligente WebP (tentativa ${attempts} · ${fps} fps)…`,attempt:attempts});
    const baseChain=frameChain(size,fps);
    if(overlayBuf){
     await ff([...vin,...inputGuard,'-i',overlayPath,'-filter_complex',`[${videoMap}]${baseChain}[base];[1:v]scale=512:512,format=rgba[ov];[base][ov]overlay=0:0:format=auto[out]`,'-map','[out]','-an','-t',String(d),'-c:v','libwebp_anim','-quality',String(q),'-compression_level',String(comp),'-loop','0','-f','webp',webp]);
    }else{
     await ff([...vin,'-map',videoMap,'-an','-t',String(d),'-vf',baseChain,'-c:v','libwebp_anim','-quality',String(q),'-compression_level',String(comp),'-loop','0','-f','webp',webp]);
    }
    if((await stat(webp)).size<=(hasAudio?MAX_WEBP-2048:MAX_WEBP)){selected={fps,quality:q,workSize:size,compressionLevel:comp};break;}
   }
   if(!selected)throw Error('Não foi possível atingir 500 KB. Reduza a duração ou escolha um trecho mais simples.');
  };
  // Wait for both child processes before cleanup even when one fails.
  const outcomes=await Promise.allSettled([timed('audioMs',encodeAudio),timed('visualMs',encodeVisual)]);
  for(const outcome of outcomes)if(outcome.status==='rejected')throw outcome.reason;

  emit({phase:'preview',percent:82,label:'Gerando prévia MP4 com áudio…',attempt:attempts});
  if(overlayBuf){
   const inputs=[...vin,...inputGuard,'-i',overlayPath,...(hasAudio?['-i',ogg]:[])];
   const audioArgs=hasAudio?['-map','2:a:0','-c:a','aac','-b:a','96k']:['-an'];
   await timed('previewMs',()=>ff([...inputs,'-filter_complex',`[${videoMap}]${frameChain(512,15)}[base];[1:v]scale=512:512,format=rgba[ov];[base][ov]overlay=0:0:format=auto,format=yuv420p[out]`,'-map','[out]',...audioArgs,'-t',String(d),'-c:v','libx264','-threads','2','-preset','veryfast','-movflags','+faststart',preview]));
  }else{
   const af=hasAudio?['-i',ogg,'-map',videoMap,'-map','1:a:0','-c:a','aac','-b:a','96k']:['-map',videoMap,'-an'];
   await timed('previewMs',()=>ff([...vin,...af,'-t',String(d),'-vf',frameChain(512,15)+',format=yuv420p','-c:v','libx264','-threads','2','-preset','veryfast','-movflags','+faststart',preview]));
  }

  emit({phase:'verify',percent:94,label:'Validando integridade Opus 48 kHz e SHA-256…',attempt:attempts});
  const wb=await readFile(webp),ab=hasAudio?await readFile(ogg):null;
  if(ab){const ap=await probe(ogg);if(ap.format.format_name!=='ogg'||Math.abs(Number(ap.streams[0]?.start_time??Infinity))>0.02||ap.streams.length!==1||ap.streams[0].codec_name!=='opus'||Number(ap.streams[0].sample_rate)!==48000||ap.streams[0].channels!==1)throw Error('Áudio final não é Opus mono 48 kHz.');const actual=Number(ap.format.duration);if(!Number.isFinite(actual)||Math.abs(actual-d)>0.15)throw Error('Duração do áudio incompatível com o trecho.');}
  const webpInfo=inspectAnimatedWebp(wb);
  if(s.chroma&&(!webpInfo.hasAlpha||!webpInfo.frames||Math.abs(webpInfo.durationMs/1000-d)>0.25))throw Error('WebP transparente inválido ou duração divergente.');
  if(ab&&ab.length>256000)throw Error('Áudio excede limite local.');
  const manifest={id,name:s.name||'Figurinha',favorite:false,createdAt:new Date().toISOString(),settings:s,duration:d,compression:{...selected,attempts},timings:{...timings,totalMs:Math.round(performance.now()-began)},width:512,height:512,webpBytes:wb.length,audioBytes:ab?.length??0,webpSha256:hash(wb),audioSha256:ab?hash(ab):null,hasAudio,hasOverlay:Boolean(overlayBuf),hasAlpha:webpInfo.hasAlpha,animationFrames:webpInfo.frames,animationDurationMs:webpInfo.durationMs,speed,autoCrop,status:'media-ready',nativeDelivery:'not-tested'};
  await writeFile(join(dir,'manifest.json'),JSON.stringify(manifest,null,2));
  await rm(source,{force:true});await rm(external,{force:true});await rm(overlayPath,{force:true});
  emit({phase:'done',percent:100,label:'Conversão concluída.',attempt:attempts});
  return manifest;
 }catch(e){await rm(dir,{recursive:true,force:true});throw e;}
}
