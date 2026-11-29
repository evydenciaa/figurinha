import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createProject, probe, run, settings } from '../src/engine.mjs';
import { decodeUpload } from '../src/upload.mjs';

test('volume validation, PNG overlay binary framing, and real conversion with progress phases', async () => {
  assert.equal(settings().volume, 100);
  assert.equal(settings({ volume: 150 }).volume, 150);
  for (const bad of [{ volume: -1 }, { volume: 201 }, { volume: 'NaN' }]) {
    assert.throws(() => settings(bad));
  }

  const dir = await mkdtemp(join(tmpdir(), 'figurinha-ux-'));
  try {
    const mp4 = join(dir, 'in.mp4');
    const ov = join(dir, 'ov.png');
    const lib = join(dir, 'library');
    await run(process.env.FFMPEG || 'ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'testsrc2=size=160x120:rate=12',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
      '-t', '2', '-c:v', 'libx264', '-threads', '1', '-c:a', 'aac', mp4,
    ]);
    await run(process.env.FFMPEG || 'ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'color=c=white@0.2:size=512x512',
      '-frames:v', '1', '-pix_fmt', 'rgba', ov,
    ]);

    const visual = await readFile(mp4);
    const overlay = await readFile(ov);

    // Binary upload framing with optional overlayBytes
    const meta = Buffer.from(JSON.stringify({ visualBytes: visual.length, audioBytes: 0, overlayBytes: overlay.length, settings: { duration: 2, volume: 140 } }));
    const prefix = Buffer.alloc(4);
    prefix.writeUInt32BE(meta.length);
    const decoded = decodeUpload(Buffer.concat([prefix, meta, visual, overlay]));
    assert.deepEqual(decoded.overlay, overlay);

    // Reject non-PNG overlay bytes
    const badOv = Buffer.from('not-a-png-file!!');
    const badMeta = Buffer.from(JSON.stringify({ visualBytes: 2, audioBytes: 0, overlayBytes: badOv.length, settings: {} }));
    const badPre = Buffer.alloc(4); badPre.writeUInt32BE(badMeta.length);
    assert.throws(() => decodeUpload(Buffer.concat([badPre, badMeta, Buffer.from([1, 2]), badOv])), /PNG/);

    const phases = [];
    const m = await createProject(lib, visual, null, { duration: 2, volume: 140, name: 'Com Texto' }, {
      overlay,
      onProgress: (p) => phases.push(p.phase),
    });
    assert.equal(m.hasAudio, true);
    assert.equal(m.hasOverlay, true);
    assert.equal(m.favorite, false);
    assert.equal(m.settings.volume, 140);
    assert.ok(phases.includes('probe') && phases.includes('visual') && phases.includes('preview') && phases.includes('done'));

    const ap = await probe(join(lib, m.id, 'sound.ogg'));
    assert.equal(ap.streams[0].codec_name, 'opus');
    assert.equal(Number(ap.streams[0].start_time), 0);
    assert.equal(Number(ap.streams[0].sample_rate), 48000);
    assert.equal(ap.streams[0].channels, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('library PATCH (rename/favorite) and DELETE endpoints enforce guards and persist', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'figurinha-lib-'));
  const lib = join(dir, 'library');
  let child;
  try {
    const mp4 = join(dir, 'clip.mp4');
    await run(process.env.FFMPEG || 'ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'testsrc2=size=96x64:rate=12',
      '-t', '1', '-c:v', 'libx264', '-threads', '1', mp4,
    ]);
    const project = await createProject(lib, await readFile(mp4), null, { duration: 1, audioMode: 'none', name: 'Original' });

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
        const match = out.match(/http:\/\/127\.0\.0\.1:\d+/);
        if (match) { clearTimeout(t); resolve(match[0]); }
      });
    });

    const hdrs = { 'Content-Type': 'application/json', 'X-Figurinha-Local': '1' };

    const patched = await fetch(`${base}/api/projects/${project.id}`, {
      method: 'PATCH', headers: hdrs, body: JSON.stringify({ name: 'Renomeada', favorite: true }),
    });
    assert.equal(patched.status, 200);
    const updated = await patched.json();
    assert.equal(updated.name, 'Renomeada');
    assert.equal(updated.favorite, true);

    const list1 = await (await fetch(`${base}/api/library`)).json();
    assert.equal(list1.length, 1);
    assert.equal(list1[0].name, 'Renomeada');
    assert.equal(list1[0].favorite, true);

    // Reject delete without X-Figurinha-Local header.
    const forbiddenDel = await fetch(`${base}/api/projects/${project.id}`, { method: 'DELETE' });
    assert.equal(forbiddenDel.status, 403);

    const deleted = await fetch(`${base}/api/projects/${project.id}`, {
      method: 'DELETE', headers: { 'X-Figurinha-Local': '1' },
    });
    assert.equal(deleted.status, 200);

    const list2 = await (await fetch(`${base}/api/library`)).json();
    assert.equal(list2.length, 0);
  } finally {
    if (child && child.exitCode === null) {
      const closed = once(child, 'close');
      child.kill();
      await closed;
    }
    await rm(dir, { recursive: true, force: true });
  }
});
