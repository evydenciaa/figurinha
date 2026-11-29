import { createCipheriv, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import * as defaultBaileys from '@whiskeysockets/baileys';

export const STICKER_SIDE_PX = 512;

const INSTALLED_SYMBOL = Symbol.for('evydencia.wa_sound_sticker.wire_installed');
const ATTACHMENT_SYMBOL = Symbol.for('evydencia.wa_sound_sticker.attachment');
const MAX_PENDING_ENTRIES = 256;
const PENDING_TTL_MS = 10 * 60 * 1000;
const SIDECAR_CHUNK = 64 * 1024;
const SIDECAR_OVERLAP = 16;

const pendingWeak = new WeakMap();
const pendingByEncHash = new Map();

function readUInt24LE(buf, offset) {
  return buf[offset] | (buf[offset + 1] << 8) | (buf[offset + 2] << 16);
}

function writeUInt24LE(buf, offset, value) {
  buf[offset] = value & 0xff;
  buf[offset + 1] = (value >> 8) & 0xff;
  buf[offset + 2] = (value >> 16) & 0xff;
}

export function makeWebpChunk(fourcc, data) {
  if (typeof fourcc !== 'string' || fourcc.length !== 4) {
    throw new Error(`Chunk WebP inválido: ${fourcc}`);
  }
  const payload = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const pad = payload.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0);
  const hdr = Buffer.alloc(8);
  hdr.write(fourcc, 0, 4, 'ascii');
  hdr.writeUInt32LE(payload.length, 4);
  return Buffer.concat([hdr, payload, pad]);
}

export function readWebpChunks(webpBuffer) {
  const buf = Buffer.isBuffer(webpBuffer) ? webpBuffer : Buffer.from(webpBuffer);
  if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    throw new Error('Buffer não é um arquivo WebP RIFF válido.');
  }
  const riffSize = buf.readUInt32LE(4);
  if (riffSize + 8 !== buf.length) {
    throw new Error('Cabeçalho RIFF do WebP inconsistente.');
  }
  const chunks = [];
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const fourcc = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + size;
    if (dataEnd > buf.length) {
      throw new Error(`Chunk WebP truncado: ${fourcc}`);
    }
    chunks.push({ fourcc, data: buf.subarray(dataStart, dataEnd) });
    offset = dataEnd + (size % 2);
  }
  if (offset !== buf.length) {
    throw new Error('Final do WebP inconsistente.');
  }
  return chunks;
}

export function packIdFor(packName, publisher) {
  const digest = createHash('sha256').update(`${packName}\0${publisher}`).digest();
  digest[6] = (digest[6] & 0x0f) | 0x40;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const h = digest.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

export function buildWhatsAppStickerMeta({
  packName = 'Evydência',
  publisher = 'Evydência',
  emojis = ['🔊'],
  packId = null,
  soundSha256 = null,
} = {}) {
  const meta = {
    'sticker-pack-id': packId || packIdFor(packName, publisher),
    'sticker-pack-name': String(packName),
    'sticker-pack-publisher': String(publisher),
    emojis: Array.isArray(emojis) && emojis.length ? emojis.map(String) : ['🔊'],
  };
  if (soundSha256) {
    meta['sound-sha256'] = String(soundSha256);
  }
  return meta;
}

export function buildWhatsAppExif(meta) {
  const json = Buffer.from(JSON.stringify(meta), 'utf8');
  const tiff = Buffer.from([
    0x49, 0x49, 0x2a, 0x00,
    0x08, 0x00, 0x00, 0x00,
    0x01, 0x00,
    0x41, 0x57, 0x07, 0x00,
    0x00, 0x00, 0x00, 0x00,
    0x16, 0x00, 0x00, 0x00,
  ]);
  tiff.writeUInt32LE(json.length, 14);
  return Buffer.concat([tiff, json]);
}

export function extractWhatsAppExifMeta(webpBuffer) {
  const chunks = readWebpChunks(webpBuffer);
  const exif = chunks.find(c => c.fourcc === 'EXIF');
  if (!exif) return null;
  const payload = exif.data;
  if (payload.length >= 22 && payload[0] === 0x49 && payload[1] === 0x49 && payload.readUInt16LE(10) === 0x5741) {
    const len = payload.readUInt32LE(14);
    const off = payload.readUInt32LE(18);
    if (off + len <= payload.length) {
      return JSON.parse(payload.subarray(off, off + len).toString('utf8'));
    }
  }
  if (payload.length >= 22 && payload[0] === 0x4d && payload[1] === 0x4d && payload.readUInt16BE(10) === 0x5741) {
    const len = payload.readUInt32BE(14);
    const off = payload.readUInt32BE(18);
    if (off + len <= payload.length) {
      return JSON.parse(payload.subarray(off, off + len).toString('utf8'));
    }
  }
  const idx = payload.indexOf(Buffer.from('{'));
  if (idx >= 0) {
    return JSON.parse(payload.subarray(idx).toString('utf8'));
  }
  return null;
}

function inferImageDimensionsFromChunks(chunks) {
  const vp8x = chunks.find(c => c.fourcc === 'VP8X');
  if (vp8x && vp8x.data.length >= 10) {
    return {
      width: readUInt24LE(vp8x.data, 4) + 1,
      height: readUInt24LE(vp8x.data, 7) + 1,
    };
  }
  const vp8l = chunks.find(c => c.fourcc === 'VP8L');
  if (vp8l && vp8l.data.length >= 5 && vp8l.data[0] === 0x2f) {
    const bits = vp8l.data.readUInt32LE(1);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }
  const vp8 = chunks.find(c => c.fourcc === 'VP8 ');
  if (vp8 && vp8.data.length >= 10 && vp8.data[3] === 0x9d && vp8.data[4] === 0x01 && vp8.data[5] === 0x2a) {
    return {
      width: vp8.data.readUInt16LE(6) & 0x3fff,
      height: vp8.data.readUInt16LE(8) & 0x3fff,
    };
  }
  return { width: STICKER_SIDE_PX, height: STICKER_SIDE_PX };
}

export function injectWhatsAppExif(webpBuffer, meta, { forceAnimatedDurationMs = 0 } = {}) {
  const chunks = readWebpChunks(webpBuffer);
  const exifBytes = buildWhatsAppExif(meta);
  const { width, height } = inferImageDimensionsFromChunks(chunks);

  const hasAnimChunks = chunks.some(c => c.fourcc === 'ANIM') && chunks.some(c => c.fourcc === 'ANMF');
  const vp8xChunk = chunks.find(c => c.fourcc === 'VP8X');
  const hasAlpha = Boolean(
    (vp8xChunk && (vp8xChunk.data[0] & 0x10))
    || chunks.some(c => c.fourcc === 'ALPH' || c.fourcc === 'VP8L'),
  );

  let outChunks;
  if (hasAnimChunks) {
    const xmpChunks = chunks.filter(c => c.fourcc === 'XMP ');
    const filtered = chunks.filter(c => c.fourcc !== 'EXIF' && c.fourcc !== 'VP8X' && c.fourcc !== 'XMP ');
    const vp8x = Buffer.alloc(10);
    const oldFlags = vp8xChunk ? vp8xChunk.data[0] : 0;
    vp8x[0] = oldFlags | 0x02 | 0x08 | (hasAlpha ? 0x10 : 0);
    writeUInt24LE(vp8x, 4, width - 1);
    writeUInt24LE(vp8x, 7, height - 1);
    outChunks = [
      makeWebpChunk('VP8X', vp8x),
      ...filtered.map(c => makeWebpChunk(c.fourcc, c.data)),
      makeWebpChunk('EXIF', exifBytes),
      ...xmpChunks.map(c => makeWebpChunk(c.fourcc, c.data)),
    ];
  } else {
    const frameChunks = chunks.filter(c => c.fourcc === 'ALPH' || c.fourcc === 'VP8 ' || c.fourcc === 'VP8L');
    if (!frameChunks.some(c => c.fourcc === 'VP8 ' || c.fourcc === 'VP8L')) {
      throw new Error('WebP sem bitstream de imagem (VP8/VP8L).');
    }
    const framePayload = Buffer.concat(frameChunks.map(c => makeWebpChunk(c.fourcc, c.data)));
    if (forceAnimatedDurationMs > 0) {
      const vp8x = Buffer.alloc(10);
      vp8x[0] = 0x02 | 0x08 | (hasAlpha ? 0x10 : 0);
      writeUInt24LE(vp8x, 4, width - 1);
      writeUInt24LE(vp8x, 7, height - 1);
      const anim = Buffer.alloc(6);
      const anmfHdr = Buffer.alloc(16);
      writeUInt24LE(anmfHdr, 0, 0);
      writeUInt24LE(anmfHdr, 3, 0);
      writeUInt24LE(anmfHdr, 6, width - 1);
      writeUInt24LE(anmfHdr, 9, height - 1);
      writeUInt24LE(anmfHdr, 12, Math.max(100, Math.min(0xffffff, Math.round(forceAnimatedDurationMs))));
      anmfHdr[15] = 0x02;
      outChunks = [
        makeWebpChunk('VP8X', vp8x),
        makeWebpChunk('ANIM', anim),
        makeWebpChunk('ANMF', Buffer.concat([anmfHdr, framePayload])),
        makeWebpChunk('EXIF', exifBytes),
      ];
    } else {
      const vp8x = Buffer.alloc(10);
      vp8x[0] = 0x08 | (hasAlpha ? 0x10 : 0);
      writeUInt24LE(vp8x, 4, width - 1);
      writeUInt24LE(vp8x, 7, height - 1);
      outChunks = [
        makeWebpChunk('VP8X', vp8x),
        framePayload,
        makeWebpChunk('EXIF', exifBytes),
      ];
    }
  }

  const body = Buffer.concat(outChunks);
  const riff = Buffer.alloc(12);
  riff.write('RIFF', 0, 4, 'ascii');
  riff.writeUInt32LE(4 + body.length, 4);
  riff.write('WEBP', 8, 4, 'ascii');
  return Buffer.concat([riff, body]);
}

export function parseWebpInfo(webpBuffer) {
  const chunks = readWebpChunks(webpBuffer);
  const { width, height } = inferImageDimensionsFromChunks(chunks);
  const vp8x = chunks.find(c => c.fourcc === 'VP8X');
  const isAnimated = chunks.some(c => c.fourcc === 'ANIM') && chunks.some(c => c.fourcc === 'ANMF');
  const hasAlpha = Boolean(
    (vp8x && (vp8x.data[0] & 0x10))
    || chunks.some(c => c.fourcc === 'ALPH' || c.fourcc === 'VP8L'),
  );
  const hasExif = chunks.some(c => c.fourcc === 'EXIF');
  const exifMeta = extractWhatsAppExifMeta(webpBuffer);
  return {
    width,
    height,
    isAnimated,
    hasAlpha,
    hasExif,
    byteLength: webpBuffer.length,
    exifMeta,
  };
}

export function decodeVarint(buf, offset) {
  let value = 0;
  let shift = 0;
  let bytes = 0;
  while (offset + bytes < buf.length) {
    const b = buf[offset + bytes];
    value |= (b & 0x7f) << shift;
    bytes += 1;
    if ((b & 0x80) === 0) {
      return { value: value >>> 0, bytes, ok: true };
    }
    shift += 7;
    if (shift > 35) return { value: 0, bytes: 0, ok: false };
  }
  return { value: 0, bytes: 0, ok: false };
}

export function scanWireFields(buf) {
  const data = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const fields = [];
  let i = 0;
  while (i < data.length) {
    const start = i;
    const tag = decodeVarint(data, i);
    if (!tag.ok) break;
    i += tag.bytes;
    const fieldNum = tag.value >>> 3;
    const wireType = tag.value & 0x07;
    if (wireType === 0) {
      const v = decodeVarint(data, i);
      if (!v.ok) break;
      i += v.bytes;
      fields.push({ fieldNum, wireType, start, end: i, varintVal: v.value, val: data.subarray(start + tag.bytes, i) });
    } else if (wireType === 1) {
      if (i + 8 > data.length) break;
      const val = data.subarray(i, i + 8);
      i += 8;
      fields.push({ fieldNum, wireType, start, end: i, val });
    } else if (wireType === 2) {
      const len = decodeVarint(data, i);
      if (!len.ok) break;
      const valStart = i + len.bytes;
      const valEnd = valStart + len.value;
      if (valEnd > data.length) break;
      i = valEnd;
      fields.push({ fieldNum, wireType, start, end: i, val: data.subarray(valStart, valEnd) });
    } else if (wireType === 5) {
      if (i + 4 > data.length) break;
      const val = data.subarray(i, i + 4);
      i += 4;
      fields.push({ fieldNum, wireType, start, end: i, val });
    } else {
      break;
    }
  }
  return fields;
}

/**
 * Generates WhatsApp streamingSidecar for encrypted audio:
 * 10-byte truncated HMAC-SHA256 per 64 KiB window over (iv || ciphertext || mac10),
 * with 16-byte CBC overlap, verified against fileEncSha256 before returning.
 */
export async function createStreamingSidecar(audioBuffer, mediaKey, fileEncSha256, baileys = defaultBaileys) {
  const { getMediaKeys } = baileys;
  const { iv, cipherKey, macKey } = await getMediaKeys(Buffer.from(mediaKey), 'audio');
  if (!iv || !cipherKey || !macKey) {
    throw new Error('Não foi possível derivar chaves de mídia do áudio.');
  }
  const cipher = createCipheriv('aes-256-cbc', cipherKey, iv);
  const ciphertext = Buffer.concat([cipher.update(audioBuffer), cipher.final()]);
  const mac = createHmac('sha256', macKey).update(iv).update(ciphertext).digest().subarray(0, 10);
  const encFull = Buffer.concat([ciphertext, mac]);
  const encHash = createHash('sha256').update(encFull).digest();
  const expected = Buffer.from(fileEncSha256);
  if (encHash.length !== expected.length || !timingSafeEqual(encHash, expected)) {
    throw new Error('Hash do áudio cifrado diverge do upload preparado pelo Baileys.');
  }
  const stream = Buffer.concat([iv, encFull]);
  const parts = [];
  for (let start = 0; start < encFull.length; start += SIDECAR_CHUNK) {
    const end = Math.min(start + SIDECAR_OVERLAP + SIDECAR_CHUNK, stream.length);
    parts.push(createHmac('sha256', macKey).update(stream.subarray(start, end)).digest().subarray(0, 10));
  }
  return Buffer.concat(parts);
}

function prunePendingCache() {
  const now = Date.now();
  for (const [k, entry] of pendingByEncHash) {
    if (now - entry.createdAt > PENDING_TTL_MS) pendingByEncHash.delete(k);
  }
  while (pendingByEncHash.size > MAX_PENDING_ENTRIES) {
    pendingByEncHash.delete(pendingByEncHash.keys().next().value);
  }
}

export function registerPendingSoundSticker(stickerMessage, attachment) {
  if (!stickerMessage || typeof stickerMessage !== 'object') {
    throw new Error('stickerMessage é obrigatório.');
  }
  if (!attachment?.audioBytes?.length) {
    throw new Error('attachment.audioBytes é obrigatório.');
  }
  const entry = {
    audioBytes: Buffer.isBuffer(attachment.audioBytes)
      ? attachment.audioBytes
      : Buffer.from(attachment.audioBytes),
    premium: attachment.premium ?? 0,
    emojis: attachment.emojis ? String(attachment.emojis) : '',
    createdAt: Date.now(),
  };
  pendingWeak.set(stickerMessage, entry);
  try {
    Object.defineProperty(stickerMessage, ATTACHMENT_SYMBOL, {
      value: entry,
      enumerable: true,
      configurable: true,
    });
  } catch {}
  if (stickerMessage.fileEncSha256) {
    prunePendingCache();
    pendingByEncHash.set(Buffer.from(stickerMessage.fileEncSha256).toString('hex'), entry);
  }
  return entry;
}

function lookupPendingAttachment(stickerMessage) {
  if (!stickerMessage || typeof stickerMessage !== 'object') return null;
  if (stickerMessage[ATTACHMENT_SYMBOL]) return stickerMessage[ATTACHMENT_SYMBOL];
  if (pendingWeak.has(stickerMessage)) return pendingWeak.get(stickerMessage);
  if (stickerMessage.fileEncSha256) {
    const hex = Buffer.from(stickerMessage.fileEncSha256).toString('hex');
    const entry = pendingByEncHash.get(hex);
    if (entry) {
      if (Date.now() - entry.createdAt <= PENDING_TTL_MS) return entry;
      pendingByEncHash.delete(hex);
    }
  }
  return null;
}

function cloneMessageOmitting(m, omittedKeys) {
  const rest = Object.create(Object.getPrototypeOf(m) || Object.prototype);
  for (const key of Object.keys(m)) {
    if (!omittedKeys.has(key)) rest[key] = m[key];
  }
  return rest;
}

export function installSoundStickerCodec(proto) {
  if (!proto?.Message) {
    throw new Error('proto.Message do Baileys é obrigatório.');
  }
  if (proto.Message[INSTALLED_SYMBOL]) return proto;

  const origEncode = proto.Message.encode;
  const origDecode = proto.Message.decode;
  const hasNativeField134 = Object.prototype.hasOwnProperty.call(
    proto.Message.prototype || {},
    'audioStickerMessage',
  );
  const hasNativeStickerAudio = Object.prototype.hasOwnProperty.call(
    proto.Message.StickerMessage?.prototype || {},
    'audioMessage',
  );

  function writeStickerNodeWithAudio(w, stk, attachment) {
    w.uint32((26 << 3) | 2).fork();
    if (hasNativeStickerAudio) {
      const cleanStk = cloneMessageOmitting(stk, new Set(['premium', 'emojis', 'audioMessage']));
      proto.Message.StickerMessage.encode(cleanStk, w);
    } else {
      proto.Message.StickerMessage.encode(stk, w);
    }
    const premium = attachment?.premium ?? stk.premium ?? 0;
    const emojis = attachment?.emojis ?? stk.emojis ?? '';
    const audioBytes = attachment?.audioBytes
      || (stk.audioMessage ? proto.Message.AudioMessage.encode(stk.audioMessage).finish() : null);

    w.uint32((24 << 3) | 0).uint32(premium >>> 0);
    if (emojis) {
      w.uint32((25 << 3) | 2).string(String(emojis));
    }
    if (audioBytes && audioBytes.length > 0) {
      w.uint32((26 << 3) | 2).bytes(audioBytes);
    }
    w.ldelim();
  }

  proto.Message.encode = function encodeWithSoundStickers(m, w) {
    if (m && typeof m === 'object') {
      const attachment = m.stickerMessage ? lookupPendingAttachment(m.stickerMessage) : null;
      if (attachment) {
        const rest = cloneMessageOmitting(m, new Set(['stickerMessage', 'audioStickerMessage']));
        const writer = origEncode.call(this, rest, w);
        writer.uint32((134 << 3) | 2).fork();
        writer.uint32((1 << 3) | 2).fork();
        writeStickerNodeWithAudio(writer, m.stickerMessage, attachment);
        writer.ldelim();
        writer.ldelim();
        return writer;
      }

      if (!hasNativeField134 && m.audioStickerMessage?.message?.stickerMessage) {
        const innerMsg = m.audioStickerMessage.message;
        const innerStk = innerMsg.stickerMessage;
        const rest = cloneMessageOmitting(m, new Set(['audioStickerMessage']));
        const writer = origEncode.call(this, rest, w);
        writer.uint32((134 << 3) | 2).fork();
        writer.uint32((1 << 3) | 2).fork();
        const innerRest = cloneMessageOmitting(innerMsg, new Set(['stickerMessage']));
        origEncode.call(this, innerRest, writer);
        writeStickerNodeWithAudio(writer, innerStk, null);
        writer.ldelim();
        writer.ldelim();
        return writer;
      }
    }
    return origEncode.call(this, m, w);
  };

  proto.Message.decode = function decodeWithSoundStickers(r, l, e) {
    let rawBuf = null;
    let startPos = 0;
    let endPos = 0;
    if (r instanceof Uint8Array) {
      rawBuf = r;
      startPos = 0;
      endPos = l === undefined ? r.length : l;
    } else if (r && r.buf instanceof Uint8Array) {
      rawBuf = r.buf;
      startPos = r.pos;
      endPos = l === undefined ? r.len : r.pos + l;
    }

    const msg = origDecode.call(this, r, l, e);

    if (rawBuf && endPos <= rawBuf.length && endPos > startPos) {
      const topFields = scanWireFields(rawBuf.subarray(startPos, endPos));
      const f134 = topFields.find(f => f.fieldNum === 134 && f.wireType === 2);
      if (f134) {
        const fpFields = scanWireFields(f134.val);
        const f1 = fpFields.find(f => f.fieldNum === 1 && f.wireType === 2);
        if (f1) {
          const innerMsg = proto.Message.decode(f1.val);
          const innerFields = scanWireFields(f1.val);
          const f26 = innerFields.find(f => f.fieldNum === 26 && f.wireType === 2);
          if (f26 && innerMsg.stickerMessage) {
            const stkFields = scanWireFields(f26.val);
            for (const sf of stkFields) {
              if (sf.fieldNum === 24 && sf.wireType === 0) {
                innerMsg.stickerMessage.premium = sf.varintVal;
              } else if (sf.fieldNum === 25 && sf.wireType === 2) {
                innerMsg.stickerMessage.emojis = Buffer.from(sf.val).toString('utf8');
              } else if (sf.fieldNum === 26 && sf.wireType === 2 && proto.Message.AudioMessage) {
                innerMsg.stickerMessage.audioMessage = proto.Message.AudioMessage.decode(sf.val);
              }
            }
          }
          msg.audioStickerMessage = proto.Message.FutureProofMessage
            ? proto.Message.FutureProofMessage.create({ message: innerMsg })
            : { message: innerMsg };
        }
      }
    }
    return msg;
  };

  Object.defineProperty(proto.Message, INSTALLED_SYMBOL, {
    value: true,
    enumerable: false,
  });

  return proto;
}

export function unwrapSoundStickerMessage(message) {
  let cur = message;
  for (let i = 0; i < 8 && cur && typeof cur === 'object'; i += 1) {
    const next =
      cur.deviceSentMessage?.message
      ?? cur.ephemeralMessage?.message
      ?? cur.viewOnceMessage?.message
      ?? cur.viewOnceMessageV2?.message
      ?? cur.audioStickerMessage?.message;
    if (!next) break;
    cur = next;
  }
  return cur;
}

export function extractSoundStickerInfo(msgOrMessage) {
  const root = msgOrMessage?.message || msgOrMessage;
  const unwrapped = unwrapSoundStickerMessage(root);
  const stk = unwrapped?.stickerMessage;
  if (!stk) return null;
  const audio = stk.audioMessage || null;
  return {
    stickerMessage: stk,
    audioMessage: audio,
    hasAudio: Boolean(audio && (audio.url || audio.directPath)),
    isAnimated: Boolean(stk.isAnimated),
    emojis: stk.emojis || null,
    premium: stk.premium ?? null,
    audioSeconds: audio?.seconds ?? null,
    audioMimetype: audio?.mimetype || null,
  };
}

/**
 * Sends a native WhatsApp sound sticker from already-validated WebP + Ogg/Opus buffers,
 * uploading both media streams in parallel and attaching a verified streamingSidecar.
 */
export async function sendSoundSticker(sock, jid, options = {}) {
  if (!sock || typeof sock.relayMessage !== 'function' || typeof sock.waUploadToServer !== 'function') {
    throw new Error('Socket Baileys conectado com relayMessage e waUploadToServer é obrigatório.');
  }
  if (!jid) throw new Error('JID do destinatário é obrigatório.');
  if (!Buffer.isBuffer(options.webpBuffer) || !options.webpBuffer.length) {
    throw new Error('webpBuffer é obrigatório.');
  }

  const baileys = options.baileys || defaultBaileys;
  const { proto, generateWAMessageFromContent, prepareWAMessageMedia } = baileys;
  installSoundStickerCodec(proto);

  const userJid = sock.authState?.creds?.me?.id || sock.user?.id;
  if (!userJid) {
    throw new Error('Socket Baileys sem userJid autenticado.');
  }

  const hasAudio = Boolean(Buffer.isBuffer(options.audioBuffer) && options.audioBuffer.length);
  const emojis = Array.isArray(options.emojis)
    ? options.emojis
    : options.emojis
      ? [String(options.emojis)]
      : [hasAudio ? '🔊' : '✨'];
  const uploadOpts = {
    upload: sock.waUploadToServer,
    logger: options.logger || sock.logger,
    jid,
    mediaUploadTimeoutMs: options.mediaUploadTimeoutMs || 60000,
  };

  const stickerPrepPromise = prepareWAMessageMedia({
    sticker: options.webpBuffer,
    width: options.width || STICKER_SIDE_PX,
    height: options.height || STICKER_SIDE_PX,
    isAnimated: options.isAnimated ?? hasAudio,
    mimetype: 'image/webp',
  }, uploadOpts);

  const audioPrepPromise = hasAudio
    ? prepareWAMessageMedia({
        audio: options.audioBuffer,
        mimetype: options.audioMimetype || 'audio/ogg; codecs=opus',
        ptt: false,
        ...(options.audioSeconds != null ? { seconds: options.audioSeconds } : {}),
      }, uploadOpts)
    : Promise.resolve(null);

  const [visualPrepared, audioPrepared] = await Promise.all([stickerPrepPromise, audioPrepPromise]);
  if (!visualPrepared?.stickerMessage) {
    throw new Error('Falha ao preparar stickerMessage.');
  }

  let audioBytes = null;
  let streamingSidecarBytes = 0;
  if (hasAudio) {
    const audioMsg = audioPrepared?.audioMessage;
    if (!audioMsg?.mediaKey || !audioMsg?.fileEncSha256) {
      throw new Error('Falha ao preparar audioMessage (mediaKey/fileEncSha256 ausentes).');
    }
    const sidecar = await createStreamingSidecar(
      options.audioBuffer,
      audioMsg.mediaKey,
      audioMsg.fileEncSha256,
      baileys,
    );
    audioMsg.streamingSidecar = sidecar;
    streamingSidecarBytes = sidecar.length;
    audioBytes = proto.Message.AudioMessage.encode(audioMsg).finish();
  }

  const fullMsg = generateWAMessageFromContent(jid, visualPrepared, {
    userJid,
    quoted: options.quoted,
    ephemeralExpiration: options.ephemeralExpiration,
  });

  if (!fullMsg?.message?.stickerMessage || !fullMsg?.key?.id) {
    throw new Error('Falha ao montar WAMessage de figurinha.');
  }
  fullMsg.message.stickerMessage.isAnimated = Boolean(options.isAnimated ?? hasAudio);
  fullMsg.message.stickerMessage.stickerSentTs = Date.now();

  if (audioBytes) {
    registerPendingSoundSticker(fullMsg.message.stickerMessage, {
      audioBytes,
      premium: options.premium ?? 0,
      emojis: emojis.join(''),
    });
  }

  await sock.relayMessage(jid, fullMsg.message, {
    messageId: fullMsg.key.id,
    useCachedGroupMetadata: options.useCachedGroupMetadata,
    statusJidList: options.statusJidList,
  });

  return {
    messageId: fullMsg.key.id,
    fullMsg,
    hasAudio: Boolean(audioBytes),
    isAnimated: Boolean(options.isAnimated ?? hasAudio),
    width: options.width || STICKER_SIDE_PX,
    height: options.height || STICKER_SIDE_PX,
    webpBytes: options.webpBuffer.length,
    audioBytes: options.audioBuffer?.length || 0,
    audioSeconds: options.audioSeconds || 0,
    soundSha256: options.soundSha256 || null,
    streamingSidecarBytes,
  };
}
