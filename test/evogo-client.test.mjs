import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEvoGoClient, validateProviderBaseUrl } from '../src/evogo-client.mjs';

const sha256B64 = (buf) => createHash('sha256').update(buf).digest('base64');

test('validateProviderBaseUrl enforces host allowlist and HTTPS for non-loopback', () => {
  assert.equal(validateProviderBaseUrl('https://wa-api.etijucas.com.br/'), 'https://wa-api.etijucas.com.br');
  assert.equal(validateProviderBaseUrl('http://127.0.0.1:14100/'), 'http://127.0.0.1:14100');
  assert.throws(() => validateProviderBaseUrl('http://wa-api.etijucas.com.br'), /HTTP sem TLS/);
  assert.throws(() => validateProviderBaseUrl('https://evil.example.com'), /fora da lista autorizada/);
  assert.throws(() => validateProviderBaseUrl('https://user:pass@wa-api.etijucas.com.br'), /Credenciais embutidas/);
});

test('EvoGoClient blocks redirects, never exposes raw token, reuses exact sticker/audio bytes, and records sanitized history', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'evogo-client-test-'));
  const libRoot = join(dir, 'library');
  const waDir = join(dir, 'wa');
  const projectId = '11111111-2222-3333-4444-555555555555';
  const projDir = join(libRoot, projectId);
  await mkdir(projDir, { recursive: true });

  const webpBytes = Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8X\x00\x00\x00\x00\x00\x00\x00\x00');
  const audioBytes = Buffer.from('OggS-test-opus-stream-bytes');
  await writeFile(join(projDir, 'sticker.webp'), webpBytes);
  await writeFile(join(projDir, 'sound.ogg'), audioBytes);
  await writeFile(join(projDir, 'manifest.json'), JSON.stringify({
    id: projectId,
    name: 'Papai Noel Mock',
    hasAudio: true,
    hasAlpha: true,
    duration: 5.0,
    webpBytes: webpBytes.length,
    audioBytes: audioBytes.length,
    webpSha256: sha256B64(webpBytes),
    audioSha256: sha256B64(audioBytes),
    createdAt: new Date().toISOString(),
  }));

  const captured = [];
  let redirectMode = false;

  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      captured.push({ method: req.method, url: req.url, headers: req.headers, body });
      if (redirectMode) {
        res.writeHead(302, { Location: 'https://evil.example.com/steal' });
        res.end();
        return;
      }
      if (req.url === '/send/sound-sticker/capabilities') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          supported: true,
          version: '0.7.3-evydencia-sound-sticker.3',
          limits: { maxHttpBodyBytes: 2097152, maxWebpBytes: 500000, maxAudioBytes: 256000 },
          instance: { id: 'inst-1', name: 'pessoal', connected: true },
        }));
        return;
      }
      if (req.url === '/send/sound-sticker') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          message: 'submitted',
          data: {
            status: 'submitted',
            playbackVerified: false,
            messageId: '3EB0MOCKMESSAGE9999',
            webpBytes: webpBytes.length,
            audioBytes: audioBytes.length,
            audioSeconds: 5,
            sidecarBytes: 10,
          },
        }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });

  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const secretToken = 'super-secret-instance-token-987654321';

  try {
    const client = createEvoGoClient({ libraryRoot: libRoot, waDir });
    const saved = await client.saveConfig({ baseUrl, token: secretToken });
    assert.equal(saved.configured, true);
    assert.equal(saved.baseUrl, baseUrl);
    assert.equal(saved.tokenMasked, 'supe••••4321');
    assert.equal(JSON.stringify(saved).includes(secretToken), false);

    // Diagnostics succeeds and reports connected instance without QR.
    const diag = await client.diagnose({ projectId });
    assert.equal(diag.ok, true);
    assert.equal(diag.instanceConnected, true);
    assert.equal(diag.project.integrityVerified, true);

    // Redirect must be blocked fail-closed.
    redirectMode = true;
    await assert.rejects(() => client.diagnose({ projectId }), /Redirect HTTP 302 bloqueado/);
    redirectMode = false;

    // Missing single-send confirmation rejected.
    await assert.rejects(() => client.send({ projectId, recipient: '5511999990001', confirmSingle: false }), /Confirmação explícita/);

    // Valid send reuses exact bytes via multipart/form-data + Idempotency-Key.
    const entry = await client.send({
      projectId,
      recipient: '5511999990001',
      confirmSingle: true,
      idempotencyKey: 'studio-test-key-001',
    });
    assert.equal(entry.status, 'submitted-not-playback-verified');
    assert.equal(entry.recipientMasked, '••••0001');
    assert.equal(entry.messageIdRedacted, '…GE9999');

    const sendCall = captured.find((c) => c.url === '/send/sound-sticker');
    assert.ok(sendCall);
    assert.equal(sendCall.headers.apikey, secretToken);
    assert.equal(sendCall.headers['idempotency-key'], 'studio-test-key-001');
    assert.match(sendCall.headers['content-type'], /^multipart\/form-data; boundary=/);
    assert.ok(sendCall.body.includes(webpBytes));
    assert.ok(sendCall.body.includes(audioBytes));

    const histRaw = await readFile(join(waDir, 'wa-test-history.jsonl'), 'utf8');
    assert.equal(histRaw.includes(secretToken), false);
    assert.equal(histRaw.includes('5511999990001'), false);
    assert.match(histRaw, /submitted-not-playback-verified/);
  } finally {
    srv.close();
    await rm(dir, { recursive: true, force: true });
  }
});
