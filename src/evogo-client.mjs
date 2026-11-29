// Zero-dependency backend-only Evolution Go REST adapter for Evydência Figurinha Studio.
// Security invariants:
// - Token is stored exclusively in env (EVOLUTION_GO_URL / EVOLUTION_GO_TOKEN) or protected data/evogo-config.json (0600).
// - Raw token is NEVER returned to the browser.
// - Strict host allowlist + HTTPS required for non-loopback + redirect:'manual' blocking 3xx (prevents apikey leak).
// - Direct binary reuse of library sticker.webp + sound.ogg with SHA-256 manifest integrity check (zero re-encoding).
// - Mandatory single-send confirmation, unique Idempotency-Key, zero automatic retries.

import { appendFile, chmod, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { isAbsolute, join, relative } from 'node:path';

const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const DEFAULT_ALLOWED_HOSTS = ['127.0.0.1', 'localhost', 'wa-api.etijucas.com.br'];
const MAX_WEBP_BYTES = 500000;
const MAX_AUDIO_BYTES = 256000;
const DEFAULT_TIMEOUT_MS = 65000;

const sha256B64 = (buf) => createHash('sha256').update(buf).digest('base64');

function maskToken(tok) {
  const s = String(tok || '').trim();
  if (!s) return null;
  if (s.length <= 8) return '••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function maskPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 4) return '••••';
  return '••••' + digits.slice(-4);
}

function redactMessageId(id) {
  const s = String(id || '').trim();
  if (!s) return null;
  return s.length > 6 ? '…' + s.slice(-6) : s;
}

function isLoopbackHost(hostname) {
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1';
}

export function getAllowedHosts(extraHosts = []) {
  const fromEnv = String(process.env.EVOLUTION_GO_ALLOWED_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_ALLOWED_HOSTS, ...fromEnv, ...extraHosts.map((h) => String(h).trim().toLowerCase())]));
}

export function validateProviderBaseUrl(rawUrl, allowedHosts = getAllowedHosts()) {
  const txt = String(rawUrl || '').trim();
  if (!txt) {
    throw Object.assign(new Error('URL da Evolution Go é obrigatória.'), { status: 400 });
  }
  let u;
  try {
    u = new URL(txt);
  } catch {
    throw Object.assign(new Error('URL da Evolution Go inválida.'), { status: 400 });
  }
  if (u.username || u.password) {
    throw Object.assign(new Error('Credenciais embutidas na URL não são permitidas.'), { status: 400 });
  }
  if (u.search || u.hash) {
    throw Object.assign(new Error('URL base não deve conter query string ou fragmento.'), { status: 400 });
  }
  const host = u.hostname.toLowerCase();
  if (!allowedHosts.includes(host)) {
    throw Object.assign(
      new Error(`Host "${host}" fora da lista autorizada (${allowedHosts.join(', ')}). Configure EVOLUTION_GO_ALLOWED_HOSTS no backend se necessário.`),
      { status: 400 },
    );
  }
  if (u.protocol === 'http:') {
    if (!isLoopbackHost(host)) {
      throw Object.assign(new Error('HTTP sem TLS é permitido somente em 127.0.0.1/localhost (use HTTPS ou túnel SSH).'), { status: 400 });
    }
  } else if (u.protocol !== 'https:') {
    throw Object.assign(new Error('Protocolo da URL deve ser https:// (ou http:// em localhost).'), { status: 400 });
  }
  return u.origin + u.pathname.replace(/\/+$/, '');
}

async function fetchNoRedirect(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      ...options,
      redirect: 'manual',
      signal: controller.signal,
    });
    if (resp.status >= 300 && resp.status < 400) {
      throw Object.assign(
        new Error(`Redirect HTTP ${resp.status} bloqueado por segurança (evita vazamento de apikey).`),
        { status: 502 },
      );
    }
    return resp;
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw Object.assign(new Error('Tempo limite aguardando resposta da Evolution Go (resultado incerto — não reenviar automaticamente).'), { status: 504 });
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function createEvoGoClient({ libraryRoot, waDir, allowedHosts } = {}) {
  const configPath = join(waDir, 'evogo-config.json');
  const historyPath = join(waDir, 'wa-test-history.jsonl');
  const hosts = allowedHosts ? getAllowedHosts(allowedHosts) : getAllowedHosts();

  async function loadStoredConfig() {
    try {
      const raw = await readFile(configPath, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl.trim() : '',
        token: typeof parsed.token === 'string' ? parsed.token.trim() : '',
      };
    } catch {
      return { baseUrl: '', token: '' };
    }
  }

  async function resolveRuntimeConfig() {
    const envUrl = String(process.env.EVOLUTION_GO_URL || '').trim();
    const envTok = String(process.env.EVOLUTION_GO_TOKEN || '').trim();
    if (envUrl && envTok) {
      return { baseUrl: validateProviderBaseUrl(envUrl, hosts), token: envTok, source: 'env' };
    }
    const stored = await loadStoredConfig();
    const baseUrl = envUrl || stored.baseUrl;
    const token = envTok || stored.token;
    if (!baseUrl || !token) {
      return { baseUrl: baseUrl || '', token: '', source: 'unconfigured' };
    }
    return {
      baseUrl: validateProviderBaseUrl(baseUrl, hosts),
      token,
      source: envUrl || envTok ? 'env+file' : 'file',
    };
  }

  async function status() {
    try {
      const cfg = await resolveRuntimeConfig();
      return {
        configured: Boolean(cfg.baseUrl && cfg.token),
        source: cfg.source,
        baseUrl: cfg.baseUrl || '',
        tokenMasked: maskToken(cfg.token),
        allowedHosts: hosts,
      };
    } catch (err) {
      return {
        configured: false,
        source: 'invalid',
        baseUrl: '',
        tokenMasked: null,
        allowedHosts: hosts,
        error: err.message,
      };
    }
  }

  async function saveConfig({ baseUrl, token, clear = false } = {}) {
    await mkdir(waDir, { recursive: true });
    if (clear) {
      await writeFile(configPath, JSON.stringify({ baseUrl: '', token: '' }, null, 2), { mode: 0o600 });
      try { await chmod(configPath, 0o600); } catch {}
      return status();
    }
    const existing = await loadStoredConfig();
    const cleanUrl = validateProviderBaseUrl(baseUrl || existing.baseUrl, hosts);
    const cleanTok = String(token !== undefined && token !== '' ? token : existing.token).trim();
    if (!cleanTok) {
      throw Object.assign(new Error('Token da instância Evolution Go é obrigatório.'), { status: 400 });
    }
    await writeFile(configPath, JSON.stringify({ baseUrl: cleanUrl, token: cleanTok }, null, 2), { mode: 0o600 });
    try { await chmod(configPath, 0o600); } catch {}
    return status();
  }

  async function readVerifiedProject(projectId) {
    if (!UUID_RE.test(String(projectId || ''))) {
      throw Object.assign(new Error('ID de projeto inválido.'), { status: 400 });
    }
    const canonicalRoot = await realpath(libraryRoot);
    const dir = await realpath(join(libraryRoot, projectId)).catch(() => {
      throw Object.assign(new Error('Projeto não encontrado na biblioteca.'), { status: 404 });
    });
    const rel = relative(canonicalRoot, dir);
    if (rel !== projectId || isAbsolute(rel)) {
      throw Object.assign(new Error('Projeto fora da biblioteca autorizada.'), { status: 403 });
    }

    const readSafe = async (name) => {
      const filePath = await realpath(join(dir, name)).catch(() => {
        throw Object.assign(new Error(`Arquivo ${name} não encontrado no projeto.`), { status: 404 });
      });
      if (relative(dir, filePath) !== name) {
        throw Object.assign(new Error(`Arquivo ${name} fora do diretório do projeto.`), { status: 403 });
      }
      return readFile(filePath);
    };

    const manifest = JSON.parse((await readSafe('manifest.json')).toString('utf8'));
    if (manifest.id !== projectId || !manifest.hasAudio) {
      throw Object.assign(new Error('O projeto selecionado não é uma figurinha sonora válida.'), { status: 400 });
    }
    const webpBuffer = await readSafe('sticker.webp');
    const audioBuffer = await readSafe('sound.ogg');

    if (webpBuffer.length !== manifest.webpBytes || audioBuffer.length !== manifest.audioBytes) {
      throw Object.assign(new Error('Tamanho dos arquivos diverge do manifesto local.'), { status: 400 });
    }
    if (manifest.webpSha256 && sha256B64(webpBuffer) !== manifest.webpSha256) {
      throw Object.assign(new Error('Integridade SHA-256 de sticker.webp diverge do manifesto.'), { status: 400 });
    }
    if (manifest.audioSha256 && sha256B64(audioBuffer) !== manifest.audioSha256) {
      throw Object.assign(new Error('Integridade SHA-256 de sound.ogg diverge do manifesto.'), { status: 400 });
    }
    if (webpBuffer.length === 0 || webpBuffer.length > MAX_WEBP_BYTES) {
      throw Object.assign(new Error(`sticker.webp excede o limite operacional (${MAX_WEBP_BYTES} bytes).`), { status: 400 });
    }
    if (audioBuffer.length === 0 || audioBuffer.length > MAX_AUDIO_BYTES) {
      throw Object.assign(new Error(`sound.ogg excede o limite operacional (${MAX_AUDIO_BYTES} bytes).`), { status: 400 });
    }

    return { manifest, webpBuffer, audioBuffer };
  }

  async function diagnose({ projectId } = {}) {
    const cfg = await resolveRuntimeConfig();
    if (!cfg.baseUrl || !cfg.token) {
      throw Object.assign(new Error('Evolution Go não configurada no backend (defina URL e token primeiro).'), { status: 400 });
    }

    const capResp = await fetchNoRedirect(`${cfg.baseUrl}/send/sound-sticker/capabilities`, {
      method: 'GET',
      headers: { apikey: cfg.token },
    }, 15000);
    const capText = await capResp.text();
    let capJson = null;
    try { capJson = JSON.parse(capText); } catch {}
    if (!capResp.ok || !capJson?.supported) {
      throw Object.assign(
        new Error(`Endpoint /send/sound-sticker/capabilities indisponível (HTTP ${capResp.status}).`),
        { status: 502 },
      );
    }

    let projectChecks = null;
    if (projectId) {
      const { manifest, webpBuffer, audioBuffer } = await readVerifiedProject(projectId);
      projectChecks = {
        projectId,
        projectName: manifest.name || 'Figurinha',
        webpBytes: webpBuffer.length,
        audioBytes: audioBuffer.length,
        durationSec: manifest.duration,
        hasAlpha: Boolean(manifest.hasAlpha),
        integrityVerified: true,
        reusesOriginalBuffers: true,
        reencodesPreviewMp4: false,
      };
    }

    return {
      ok: true,
      provider: 'evolution-go',
      baseUrl: cfg.baseUrl,
      capabilities: capJson,
      instanceConnected: Boolean(capJson?.instance?.connected),
      instanceName: capJson?.instance?.name || null,
      project: projectChecks,
    };
  }

  async function appendHistory(entry) {
    await mkdir(waDir, { recursive: true });
    await appendFile(historyPath, JSON.stringify(entry) + '\n', 'utf8');
  }

  async function send({
    projectId,
    recipient,
    confirmSingle = false,
    packName = 'Evydência',
    publisher = 'Evydência',
    emojis = '🔊',
    idempotencyKey = '',
  } = {}) {
    if (confirmSingle !== true) {
      throw Object.assign(new Error('Confirmação explícita de envio individual único é obrigatória.'), { status: 400 });
    }
    const digits = String(recipient || '').replace(/\D/g, '');
    if (!/^[1-9]\d{9,14}$/.test(digits)) {
      throw Object.assign(new Error('Destinatário inválido. Informe DDI + DDD + número individual.'), { status: 400 });
    }

    const cfg = await resolveRuntimeConfig();
    if (!cfg.baseUrl || !cfg.token) {
      throw Object.assign(new Error('Evolution Go não configurada no backend.'), { status: 400 });
    }

    const { manifest, webpBuffer, audioBuffer } = await readVerifiedProject(projectId);
    const idemp = String(idempotencyKey || '').trim() || `studio-${projectId.slice(0, 8)}-${randomUUID().slice(0, 12)}`;

    const form = new FormData();
    form.append('number', digits);
    form.append('packName', String(packName || 'Evydência').trim().slice(0, 64));
    form.append('publisher', String(publisher || 'Evydência').trim().slice(0, 64));
    form.append('emojis', Array.isArray(emojis) ? emojis.join(',') : String(emojis || '🔊').trim().slice(0, 32));
    form.append('sticker', new Blob([webpBuffer], { type: 'image/webp' }), 'sticker.webp');
    form.append('audio', new Blob([audioBuffer], { type: 'audio/ogg' }), 'sound.ogg');

    let resp;
    let rawText = '';
    try {
      resp = await fetchNoRedirect(`${cfg.baseUrl}/send/sound-sticker`, {
        method: 'POST',
        headers: {
          apikey: cfg.token,
          'Idempotency-Key': idemp,
        },
        body: form,
      });
      rawText = await resp.text();
    } catch (err) {
      const entry = {
        entryId: randomUUID(),
        at: new Date().toISOString(),
        provider: 'evolution-go',
        projectId,
        projectName: manifest.name || 'Figurinha',
        recipientMasked: maskPhone(digits),
        status: 'uncertain-network-error',
        idempotencyKey: idemp,
        webpBytes: webpBuffer.length,
        audioBytes: audioBuffer.length,
        playbackStatus: 'pending',
        playbackNotes: '',
        error: err.message,
      };
      await appendHistory(entry);
      throw err;
    }

    let parsed = null;
    try { parsed = JSON.parse(rawText); } catch {}
    if (!resp.ok) {
      const errMsg = parsed?.error || parsed?.message || `Evolution Go HTTP ${resp.status}`;
      const entry = {
        entryId: randomUUID(),
        at: new Date().toISOString(),
        provider: 'evolution-go',
        projectId,
        projectName: manifest.name || 'Figurinha',
        recipientMasked: maskPhone(digits),
        status: resp.status === 502 ? 'uncertain' : 'failed',
        idempotencyKey: idemp,
        webpBytes: webpBuffer.length,
        audioBytes: audioBuffer.length,
        playbackStatus: 'pending',
        playbackNotes: '',
        error: `${parsed?.code || 'HTTP_' + resp.status}: ${errMsg}`,
      };
      await appendHistory(entry);
      throw Object.assign(new Error(entry.error), { status: resp.status >= 400 && resp.status < 600 ? resp.status : 502 });
    }

    const d = parsed?.data || {};
    const entry = {
      entryId: randomUUID(),
      at: new Date().toISOString(),
      provider: 'evolution-go',
      projectId,
      projectName: manifest.name || 'Figurinha',
      recipientMasked: maskPhone(digits),
      status: 'submitted-not-playback-verified',
      idempotencyKey: idemp,
      messageIdRedacted: redactMessageId(d.messageId),
      webpBytes: d.webpBytes ?? webpBuffer.length,
      audioBytes: d.audioBytes ?? audioBuffer.length,
      audioSeconds: d.audioSeconds ?? Math.round(manifest.duration || 0),
      streamingSidecarBytes: d.sidecarBytes ?? null,
      timingsMs: d.timingsMs || null,
      playbackStatus: 'pending',
      playbackNotes: '',
      error: null,
    };
    await appendHistory(entry);
    return entry;
  }

  return {
    status,
    saveConfig,
    diagnose,
    send,
  };
}
