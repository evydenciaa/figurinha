import * as transport from './transport.mjs';
import {prepare} from './preflight.mjs';
import {fileURLToPath} from 'node:url';
const media=await prepare(fileURLToPath(new URL('../../data/library/',import.meta.url)),process.argv[2],transport);
console.log(JSON.stringify({status:'preflight-ok-not-delivered',webpBytes:media.webpBuffer.length,audioBytes:media.audioBuffer.length,mime:media.audioMimetype,seconds:media.audioSeconds,exif:media.exifMeta},null,2));
