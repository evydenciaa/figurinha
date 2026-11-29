// Zero-dependency stdio client for the isolated integrations/whatsapp/bridge.mjs worker.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { access } from 'node:fs/promises';
import { join } from 'node:path';

export function createWhatsAppClient({ baseDir, libraryRoot, waDir }) {
  const bridgePath = join(baseDir, 'integrations', 'whatsapp', 'bridge.mjs');
  const baileysMarker = join(baseDir, 'integrations', 'whatsapp', 'node_modules', '@whiskeysockets', 'baileys', 'package.json');

  let child = null;
  let seq = 0;
  const pending = new Map();
  const listeners = new Set();
  let lastState = {
    available: false,
    connection: 'disconnected',
    accountMasked: null,
    qrDataUrl: null,
    qrUpdatedAt: null,
    lastError: null,
    transport: 'baileys@7.0.0-rc14 + proto-134 + streamingSidecar',
    hasSavedSession: false,
    busy: false,
  };

  function notify(state) {
    lastState = state;
    for (const fn of listeners) {
      try { fn(state); } catch {}
    }
  }

  async function isInstalled() {
    try {
      await access(bridgePath);
      await access(baileysMarker);
      return true;
    } catch {
      return false;
    }
  }

  async function ensureWorker() {
    if (child && child.exitCode === null && !child.killed) return child;
    if (!(await isInstalled())) {
      const unavailable = {
        ...lastState,
        available: false,
        connection: 'unavailable',
        lastError: 'Dependências do laboratório WhatsApp não instaladas (rode npm install em integrations/whatsapp).',
      };
      notify(unavailable);
      throw new Error(unavailable.lastError);
    }

    const proc = spawn(process.execPath, [bridgePath], {
      cwd: join(baseDir, 'integrations', 'whatsapp'),
      env: {
        ...process.env,
        FIGURINHA_DATA: libraryRoot,
        FIGURINHA_WA_DIR: waDir,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    child = proc;

    const rl = createInterface({ input: proc.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      let msg;
      try { msg = JSON.parse(line); } catch { return; }
      if (msg.event === 'state' && msg.state) {
        notify(msg.state);
        return;
      }
      if (msg.reqId && pending.has(msg.reqId)) {
        const entry = pending.get(msg.reqId);
        pending.delete(msg.reqId);
        clearTimeout(entry.timer);
        if (msg.ok) entry.resolve(msg.data);
        else entry.reject(new Error(msg.error || 'Falha no transporte WhatsApp.'));
      }
    });

    proc.stderr.on('data', () => {});

    proc.on('exit', () => {
      if (child === proc) child = null;
      for (const [id, entry] of pending) {
        clearTimeout(entry.timer);
        entry.reject(new Error('Processo de transporte WhatsApp encerrado.'));
        pending.delete(id);
      }
      notify({
        ...lastState,
        connection: 'disconnected',
        qrDataUrl: null,
        qrUpdatedAt: null,
        busy: false,
      });
    });

    return proc;
  }

  async function call(cmd, payload = {}, timeoutMs = 70000) {
    const proc = await ensureWorker();
    const reqId = String(++seq);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(reqId);
        reject(new Error('Tempo limite aguardando resposta do transporte WhatsApp.'));
      }, timeoutMs);
      pending.set(reqId, { resolve, reject, timer });
      proc.stdin.write(JSON.stringify({ reqId, cmd, payload }) + '\n');
    });
  }

  async function status() {
    if (!(await isInstalled())) {
      const unavailable = {
        ...lastState,
        available: false,
        connection: 'unavailable',
        lastError: 'Laboratório WhatsApp não instalado (integrations/whatsapp).',
      };
      notify(unavailable);
      return unavailable;
    }
    if (!child) {
      return call('status');
    }
    return lastState;
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function shutdown() {
    if (child && child.exitCode === null) {
      try { child.stdin.end(); } catch {}
      try { child.kill(); } catch {}
      child = null;
    }
  }

  process.once('exit', shutdown);

  return {
    status,
    connect: (payload) => call('connect', payload, 30000),
    disconnect: (payload) => call('disconnect', payload, 15000),
    diagnose: (payload) => call('diagnose', payload, 30000),
    send: (payload) => call('send', payload, 75000),
    history: () => call('history', {}, 15000),
    verifyPlayback: (payload) => call('verifyPlayback', payload, 15000),
    subscribe,
    shutdown,
  };
}
