import {readFile,realpath} from 'node:fs/promises';
import {join,relative,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {probe} from '../../src/engine.mjs';
import {inspectAnimatedWebp} from '../../src/webp-info.mjs';
const sha=b=>createHash('sha256').update(b).digest('base64');
export function validId(id){return typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id);}
export async function prepare(root,id,webp){
 if(!validId(id))throw Error('ID inválido');
 const dir=await realpath(join(root,id)),rel=relative(await realpath(root),dir);
 if(rel!==id||isAbsolute(rel))throw Error('Projeto fora da biblioteca');
 const read=async n=>{const p=await realpath(join(dir,n));if(relative(dir,p)!==n)throw Error('Arquivo fora do projeto');return readFile(p);};
 const m=JSON.parse(await read('manifest.json'));
 if(m.id!==id||!m.hasAudio||!Number.isFinite(m.duration)||m.duration<=0||m.duration>10)throw Error('Manifesto sonoro inválido');
 const visual=await read('sticker.webp'),audio=await read('sound.ogg');
 if(visual.length!==m.webpBytes||audio.length!==m.audioBytes||sha(visual)!==m.webpSha256||sha(audio)!==m.audioSha256)throw Error('Integridade SHA-256 ou tamanho divergente');
 if(visual.length>500000||!audio.length||audio.length>256000)throw Error('Limite local excedido');
 const ap=await probe(join(dir,'sound.ogg')),s=ap.streams[0],duration=Number(ap.format.duration);
 if(ap.format.format_name!=='ogg'||Math.abs(Number(s?.start_time??Infinity))>0.02||ap.streams.length!==1||s.codec_name!=='opus'||s.channels!==1||Number(s.sample_rate)!==48000||!Number.isFinite(duration)||Math.abs(duration-m.duration)>0.15)throw Error('Áudio inválido ou dessincronizado');
 const before=webp.parseWebpInfo(visual);
 if(before.width!==512||before.height!==512)throw Error('WebP inválido: tamanho diferente de 512');
 const meta=webp.buildWhatsAppStickerMeta({packName:'Evydência',publisher:'Evydência',emojis:['🔊'],soundSha256:sha(audio)});
 const ready=webp.injectWhatsAppExif(visual,meta,{forceAnimatedDurationMs:Math.round(m.duration*1000)});
 const after=webp.parseWebpInfo(ready);
 const originalFrames=inspectAnimatedWebp(visual),finalFrames=inspectAnimatedWebp(ready);
 if(m.settings?.chroma&&(!originalFrames.hasAlpha||!finalFrames.hasAlpha||originalFrames.frameHash!==finalFrames.frameHash||Math.abs(finalFrames.durationMs/1000-m.duration)>0.25))throw Error('Transparência ou quadros divergentes após EXIF.');
 if(!after.isAnimated||after.width!==512||after.height!==512||after.exifMeta?.['sound-sha256']!==sha(audio)||ready.length>500000)throw Error('EXIF ou WebP final inválido; reconverta com duração menor');
 return {webpBuffer:ready,audioBuffer:audio,width:512,height:512,isAnimated:true,audioSeconds:Math.max(1,Math.round(duration)),audioMimetype:'audio/ogg; codecs=opus',soundSha256:sha(audio),exifMeta:meta,emojis:['🔊']};
}
