import {createHash} from 'node:crypto';
export function inspectAnimatedWebp(b){
 if(b.length<12||b.toString('ascii',0,4)!=='RIFF'||b.toString('ascii',8,12)!=='WEBP'||b.readUInt32LE(4)+8!==b.length)throw Error('WebP RIFF inválido');
 let hasAlpha=false,frames=0,durationMs=0,off=12;const h=createHash('sha256');
 while(off+8<=b.length){const name=b.toString('ascii',off,off+4),size=b.readUInt32LE(off+4),end=off+8+size;if(end>b.length)throw Error('Chunk WebP truncado');
 if(name==='VP8X'&&size>=10)hasAlpha=!!(b[off+8]&16);
 if(name==='ANMF'){if(size<16)throw Error('Quadro WebP inválido');frames++;durationMs+=b.readUIntLE(off+20,3);h.update(b.subarray(off+8,end));}
 off=end+(size&1);
 }
 if(off!==b.length)throw Error('WebP RIFF incompleto');
 return {hasAlpha,frames,durationMs,frameHash:h.digest('hex')};
}
