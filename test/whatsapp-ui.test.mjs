import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createProject, run } from '../src/engine.mjs';

test('WhatsApp UI API offline diagnostics, origin guard and single-send confirmations', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'figurinha-wa-api-'));
  const lib = join(dir, 'library');
  let child;
  try {
    const f = join(dir, 'clip.mp4');
    await run(process.env.FFMPEG || 'ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'testsrc2=size=96x64:rate=12',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
      '-t', '2', '-c:v', 'libx264', '-threads', '1', '-c:a', 'aac', f,
    ]);
    const project = await createProject(lib, await readFile(f), null, { duration: 2, name: 'Teste WA API' });

    child = spawn(process.execPath, [fileURLToPath(new URL('../src/server.mjs', import.meta.url))], {
      env: { ...process.env, PORT: '0', FIGURINHA_DATA: lib, FIGURINHA_WA_DIR: dir },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const base = await new Promise((resolve, reject) => {
      let out = '';
      const t = setTimeout(() => reject(new Error('Servidor não iniciou')), 15000);
      child.on('exit', (code) => { clearTimeout(t); reject(new Error('Exit ' + code)); });
      child.stdout.on('data', (b) => {
        out += b.toString();
        const m = out.match(/http:\/\/127\.0\.0\.1:\d+/);
        if (m) { clearTimeout(t); resolve(m[0]); }
      });
    });

    const stRes = await fetch(base + '/api/whatsapp/status');
    assert.equal(stRes.status, 200);
    const st = await stRes.json();
    assert.equal(st.connection, st.available ? 'disconnected' : 'unavailable');

    // Guard against missing X-Figurinha-Local header.
    const noHdr = await fetch(base + '/api/whatsapp/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmSecondary: true }),
    });
    assert.equal(noHdr.status, 403);

    const hdrs = { 'Content-Type': 'application/json', 'X-Figurinha-Local': '1' };

    // Guard against missing secondary confirmation on connect.
    const noSec = await fetch(base + '/api/whatsapp/connect', {
      method: 'POST', headers: hdrs, body: JSON.stringify({ confirmSecondary: false }),
    });
    assert.equal(noSec.status, 400);

    // Guard against send without explicit single/secondary confirmation.
    const noConfirm = await fetch(base + '/api/whatsapp/send', {
      method: 'POST', headers: hdrs,
      body: JSON.stringify({ projectId: project.id, recipient: '5511999999999', confirmSecondary: true, confirmSingle: false }),
    });
    assert.equal(noConfirm.status, 400);

    // Offline diagnostic succeeds when WhatsApp lab dependencies are installed.
    if (st.available) {
      const diagRes = await fetch(base + '/api/whatsapp/diagnose', {
        method: 'POST', headers: hdrs, body: JSON.stringify({ projectId: project.id }),
      });
      assert.equal(diagRes.status, 200);
      const diag = await diagRes.json();
      assert.equal(diag.ok, true);
      assert.equal(diag.checks.webpAnimated512, true);
      assert.equal(diag.checks.webpExif0x5741, true);
      assert.equal(diag.checks.soundSha256Match, true);
      assert.equal(diag.checks.audioMime, 'audio/ogg; codecs=opus');
      assert.equal(diag.checks.audioSeconds, 2);
      assert.equal(diag.checks.reusesOriginalBuffers, true);
      assert.equal(diag.checks.reencodesPreviewMp4, false);
    }

    const histRes = await fetch(base + '/api/whatsapp/history');
    assert.equal(histRes.status, 200);
    assert.deepEqual(await histRes.json(), []);
  } finally {
    if (child && child.exitCode === null) {
      const closed = once(child, 'close');
      child.kill();
      await closed;
    }
    await rm(dir, { recursive: true, force: true });
  }
});
