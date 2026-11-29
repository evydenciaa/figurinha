import * as upstream from 'wa-sound-sticker';
import {prepare} from './preflight.mjs';
import {fileURLToPath} from 'node:url';
const media=await prepare(fileURLToPath(new URL('../../data/library/',import.meta.url)),process.argv[2],upstream);
console.log(JSON.stringify({status:'preflight-ok-not-delivered',webpBytes:media.webpBuffer.length,audioBytes:media.audioBuffer.length,mime:media.audioMimetype,seconds:media.audioSeconds,exif:media.exifMeta},null,2));
