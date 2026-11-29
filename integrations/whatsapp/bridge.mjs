// Isolated WhatsApp secondary-account bridge (JSON-lines over stdio).
// Keeps Baileys/QR out of the zero-dependency editor server, never retries sends automatically.
import { createInterface } from 'node:readline';
import { appendFile, mkdir, open, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  proto,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import * as transport from './transport.mjs';
import { prepare, validId } from './preflight.mjs';

const defaultBase = fileURLToPath(new URL('../../data/', import.meta.url));
const libraryRoot = resolve(process.env.FIGURINHA_DATA || join(defaultBase, 'library'));
const waRoot = resolve(process.env.FIGURINHA_WA_DIR || defaultBase);
const authDir = join(waRoot, 'wa-test-auth');
const lockPath = join(waRoot, 'wa-test.lock');
const historyPath = join(waRoot, 'wa-test-history.jsonl');

const silentLogger = {
  level: 'silent',
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  fatal() {},
  child() { return silentLogger; },
};

const VALID_PLAYBACK = new Set([
  'pending',
  'verified-android',
  'verified-ios',
  'verified-both',
  'failed-no-sound',
  'failed-sync',
  'failed-delivery',
]);

let sock = null;
let reconnectTimer = null;
let manualClosing = false;
let state = {
  available: true,
  connection: 'disconnected', // disconnected | connecting | qr | connected | sending | error
  accountMasked: null,
  qrDataUrl: null,
  qrUpdatedAt: null,
  lastError: null,
  transport: 'baileys@7.0.0-rc14 + proto-134 + streamingSidecar',
  hasSavedSession: false,
  busy: false,
};

function emit(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

function maskDigits(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 4) return '••••';
  return '••••' + digits.slice(-4);
}

function maskJid(jid) {
  if (!jid) return null;
  const user = String(jid).split('@')[0].split(':')[0];
  return maskDigits(user);
}

async function checkSavedSession() {
  try {
    const files = await readdir(authDir);
    return files.includes('creds.json');
  } catch {
    return false;
  }
}

async function publishState(patch = {}) {
  state = { ...state, ...patch, hasSavedSession: await checkSavedSession() };
  emit({ event: 'state', state });
  return state;
}

async function readHistory() {
  try {
    const raw = await readFile(historyPath, 'utf8');
    const entries = [];
    for (const line of raw.split('\n')) {
      const t = line.trim();
      if (!t) continue;
      try {
        const parsed = JSON.parse(t);
        entries.push({
          entryId: parsed.entryId || null,
          at: parsed.at || '',
          projectId: parsed.projectId || parsed.project || '',
          projectName: parsed.projectName || 'Figurinha',
          recipientMasked: parsed.recipientMasked || '••••',
          status: parsed.status || 'unknown',
          messageIdRedacted: parsed.messageIdRedacted || null,
          webpBytes: parsed.webpBytes ?? null,
          audioBytes: parsed.audioBytes ?? null,
          audioSeconds: parsed.audioSeconds ?? null,
          streamingSidecarBytes: parsed.streamingSidecarBytes ?? null,
          playbackStatus: parsed.playbackStatus || 'pending',
          playbackNotes: parsed.playbackNotes || '',
          error: parsed.error || null,
        });
      } catch {}
    }
    return entries.reverse();
  } catch {
    return [];
  }
}

async function appendHistory(entry) {
  await mkdir(waRoot, { recursive: true });
  await appendFile(historyPath, JSON.stringify(entry) + '\n', 'utf8');
}

async function writeHistory(entriesOldestFirst) {
  await mkdir(waRoot, { recursive: true });
  const text = entriesOldestFirst.map(e => JSON.stringify(e)).join('\n') + (entriesOldestFirst.length ? '\n' : '');
  await writeFile(historyPath, text, 'utf8');
}

async function startSocket({ confirmSecondary, resetSession = false } = {}) {
  if (confirmSecondary !== true) {
    throw new Error('Confirme explicitamente o uso de conta secundária de teste.');
  }
  if (state.busy) {
    throw new Error('Envio em andamento; aguarde concluir.');
  }
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (sock) {
    manualClosing = true;
    try { sock.end(); } catch {}
    sock = null;
    manualClosing = false;
  }
  await mkdir(waRoot, { recursive: true });
  if (resetSession) {
    await rm(authDir, { recursive: true, force: true });
  }
  await publishState({ connection: 'connecting', qrDataUrl: null, qrUpdatedAt: null, lastError: null });

  transport.installSoundStickerCodec(proto);
  const { state: authState, saveCreds } = await useMultiFileAuthState(authDir);

  let version;
  try {
    const fetched = await Promise.race([
      fetchLatestBaileysVersion(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000)),
    ]);
    version = fetched?.version;
  } catch {
    version = undefined;
  }

  const currentSock = makeWASocket({
    auth: authState,
    ...(version ? { version } : {}),
    browser: ['Evydencia Studio', 'Chrome', '120.0'],
    markOnlineOnConnect: false,
    syncFullHistory: false,
    printQRInTerminal: false,
    logger: silentLogger,
  });
  sock = currentSock;
  currentSock.ev.on('creds.update', saveCreds);

  currentSock.ev.on('connection.update', async (update) => {
    if (sock !== currentSock) return;
    const { connection, qr, lastDisconnect } = update;
    if (qr) {
      try {
        const svg = await QRCode.toString(qr, { type: 'svg', margin: 2, width: 240 });
        const qrDataUrl = 'data:image/svg+xml;base64,' + Buffer.from(svg, 'utf8').toString('base64');
        await publishState({
          connection: 'qr',
          qrDataUrl,
          qrUpdatedAt: new Date().toISOString(),
          lastError: null,
        });
      } catch (e) {
        await publishState({ connection: 'error', lastError: 'Falha ao gerar QR SVG: ' + e.message });
      }
    }
    if (connection === 'open') {
      const meId = currentSock.authState?.creds?.me?.id || currentSock.user?.id || null;
      await publishState({
        connection: 'connected',
        accountMasked: maskJid(meId),
        qrDataUrl: null,
        qrUpdatedAt: null,
        lastError: null,
      });
    }
    if (connection === 'close') {
      sock = null;
      if (manualClosing) {
        await publishState({ connection: 'disconnected', accountMasked: null, qrDataUrl: null, qrUpdatedAt: null });
        return;
      }
      const code = lastDisconnect?.error?.output?.statusCode;
      // WhatsApp multi-device sends code 515 (restartRequired) once right after QR scan.
      // Reconnect ONLY to finish pairing, NEVER to retry a message send.
      if (code === DisconnectReason.restartRequired && !state.busy) {
        await publishState({ connection: 'connecting', qrDataUrl: null, lastError: null });
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          startSocket({ confirmSecondary: true, resetSession: false }).catch(async (err) => {
            await publishState({ connection: 'error', lastError: err.message });
          });
        }, 800);
        return;
      }
      if (code === DisconnectReason.loggedOut) {
        await rm(authDir, { recursive: true, force: true });
        await publishState({
          connection: 'disconnected',
          accountMasked: null,
          qrDataUrl: null,
          qrUpdatedAt: null,
          lastError: 'Sessão encerrada pelo WhatsApp. Gere um novo QR para reconectar.',
        });
        return;
      }
      const reason = lastDisconnect?.error?.message || `Conexão encerrada (código ${code ?? 'desconhecido'})`;
      await publishState({
        connection: 'disconnected',
        accountMasked: null,
        qrDataUrl: null,
        qrUpdatedAt: null,
        lastError: state.busy
          ? 'Conexão interrompida durante tentativa de envio; confira o aparelho antes de tentar novamente.'
          : reason,
      });
    }
  });

  return state;
}

async function disconnectSocket({ logout = false } = {}) {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  manualClosing = true;
  const current = sock;
  sock = null;
  try {
    if (current) {
      if (logout && state.connection === 'connected') {
        try { await current.logout(); } catch {}
      }
      try { current.end(); } catch {}
    }
    if (logout) {
      await rm(authDir, { recursive: true, force: true });
    }
  } finally {
    manualClosing = false;
  }
  return publishState({
    connection: 'disconnected',
    accountMasked: null,
    qrDataUrl: null,
    qrUpdatedAt: null,
    lastError: null,
    busy: false,
  });
}

async function diagnoseProject({ projectId } = {}) {
  if (!validId(projectId)) {
    throw new Error('Selecione uma figurinha válida da biblioteca.');
  }
  const media = await prepare(libraryRoot, projectId, transport);
  const info = transport.parseWebpInfo(media.webpBuffer);
  return {
    ok: true,
    projectId,
    transport: state.transport,
    checks: {
      webpAnimated512: info.isAnimated && info.width === 512 && info.height === 512,
      webpExif0x5741: Boolean(info.hasExif && info.exifMeta),
      soundSha256Match: info.exifMeta?.['sound-sha256'] === media.soundSha256,
      audioMime: media.audioMimetype,
      audioSeconds: media.audioSeconds,
      webpBytes: media.webpBuffer.length,
      audioBytes: media.audioBuffer.length,
      reusesOriginalBuffers: true,
      reencodesPreviewMp4: false,
      streamingSidecarSupported: true,
      protobufField134Supported: true,
    },
    exif: media.exifMeta,
  };
}

async function sendSingleSticker({ projectId, recipient, confirmSecondary, confirmSingle } = {}) {
  if (confirmSecondary !== true || confirmSingle !== true) {
    throw new Error('Confirme conta secundária e envio individual único antes de transmitir.');
  }
  if (!validId(projectId)) {
    throw new Error('ID de figurinha inválido.');
  }
  const phone = String(recipient || '').replace(/\D/g, '');
  if (!/^[1-9]\d{9,14}$/.test(phone)) {
    throw new Error('Informe o destinatário autorizado com DDI + DDD + número (ex.: 5511999999999).');
  }
  if (!sock || state.connection !== 'connected') {
    throw new Error('Conecte a conta secundária antes de enviar.');
  }
  if (state.busy) {
    throw new Error('Já existe um envio em andamento.');
  }

  // Validate media integrity BEFORE acquiring lock or touching network.
  const media = await prepare(libraryRoot, projectId, transport);
  let projectName = 'Figurinha';
  try {
    const manifest = JSON.parse(await readFile(join(libraryRoot, projectId, 'manifest.json'), 'utf8'));
    if (manifest?.name) projectName = String(manifest.name);
  } catch {}

  await mkdir(waRoot, { recursive: true });
  const lock = await open(lockPath, 'wx').catch(() => {
    throw new Error('Lock de envio ativo (envio anterior em curso ou interrompido). Verifique antes de continuar.');
  });

  const entryId = randomUUID();
  const recipientMasked = maskDigits(phone);
  await publishState({ connection: 'sending', busy: true, lastError: null });

  try {
    let targetJid = `${phone}@s.whatsapp.net`;
    try {
      const lookup = await Promise.race([
        sock.onWhatsApp(targetJid),
        new Promise((_, reject) => setTimeout(() => reject(new Error('lookup-timeout')), 8000)),
      ]);
      if (Array.isArray(lookup) && lookup.length > 0) {
        if (lookup[0].exists === false) {
          throw new Error('Número destinatário não encontrado no WhatsApp. Confira DDI/DDD.');
        }
        if (lookup[0].jid) targetJid = lookup[0].jid;
      }
    } catch (lookupErr) {
      if (lookupErr.message.includes('não encontrado')) throw lookupErr;
    }

    const result = await Promise.race([
      transport.sendSoundSticker(sock, targetJid, media),
      new Promise((_, reject) => setTimeout(
        () => reject(new Error('Tempo limite ao transmitir. Confira o aparelho receptor; não reenvie automaticamente.')),
        60000,
      )),
    ]);

    if (!result.hasAudio || !result.streamingSidecarBytes) {
      throw new Error('Transporte não confirmou áudio ou streamingSidecar na mensagem.');
    }

    const entry = {
      entryId,
      at: new Date().toISOString(),
      projectId,
      projectName,
      recipientMasked,
      status: 'submitted-not-playback-verified',
      messageIdRedacted: result.messageId ? '…' + String(result.messageId).slice(-6) : null,
      webpBytes: result.webpBytes,
      audioBytes: result.audioBytes,
      audioSeconds: result.audioSeconds,
      streamingSidecarBytes: result.streamingSidecarBytes,
      playbackStatus: 'pending',
      playbackNotes: '',
      error: null,
    };
    await appendHistory(entry);
    await publishState({ connection: sock ? 'connected' : 'disconnected', busy: false, lastError: null });
    return entry;
  } catch (err) {
    const failEntry = {
      entryId,
      at: new Date().toISOString(),
      projectId,
      projectName,
      recipientMasked,
      status: 'failed-or-uncertain',
      messageIdRedacted: null,
      webpBytes: media.webpBuffer.length,
      audioBytes: media.audioBuffer.length,
      audioSeconds: media.audioSeconds,
      streamingSidecarBytes: 0,
      playbackStatus: 'failed-delivery',
      playbackNotes: '',
      error: String(err.message || err).slice(0, 300),
    };
    await appendHistory(failEntry);
    await publishState({
      connection: sock ? 'connected' : 'disconnected',
      busy: false,
      lastError: failEntry.error,
    });
    throw err;
  } finally {
    await lock.close().catch(() => {});
    await rm(lockPath, { force: true }).catch(() => {});
  }
}

async function verifyPlayback({ entryId, playbackStatus, notes = '' } = {}) {
  if (!validId(entryId)) throw new Error('Registro de histórico inválido.');
  if (!VALID_PLAYBACK.has(playbackStatus)) throw new Error('Estado de reprodução sonora inválido.');
  const cleanNotes = String(notes || '').trim().slice(0, 240);

  const entriesNewestFirst = await readHistory();
  const entriesOldestFirst = entriesNewestFirst.reverse();
  const target = entriesOldestFirst.find(e => e.entryId === entryId);
  if (!target) throw new Error('Registro de envio não encontrado.');

  target.playbackStatus = playbackStatus;
  target.playbackNotes = cleanNotes;
  target.verifiedAt = new Date().toISOString();
  await writeHistory(entriesOldestFirst);

  if (validId(target.projectId)) {
    const manifestPath = join(libraryRoot, target.projectId, 'manifest.json');
    try {
      const m = JSON.parse(await readFile(manifestPath, 'utf8'));
      m.nativeDelivery = playbackStatus;
      await writeFile(manifestPath, JSON.stringify(m, null, 2));
    } catch {}
  }
  return target;
}

const handlers = {
  status: async () => publishState(),
  connect: startSocket,
  disconnect: disconnectSocket,
  diagnose: diagnoseProject,
  send: sendSingleSticker,
  history: readHistory,
  verifyPlayback,
};

await publishState();

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    return;
  }
  const { reqId, cmd, payload } = req;
  try {
    const fn = handlers[cmd];
    if (!fn) throw new Error(`Comando desconhecido: ${cmd}`);
    const data = await fn(payload || {});
    emit({ reqId, ok: true, data });
  } catch (err) {
    emit({ reqId, ok: false, error: String(err?.message || err).slice(0, 500) });
  }
});

rl.on('close', async () => {
  await disconnectSocket({ logout: false }).catch(() => {});
  process.exit(0);
});
