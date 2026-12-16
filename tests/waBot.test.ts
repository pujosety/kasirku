import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createAppServer } from '../server/src/index';
import { parseWaOrderText, normalizeWaPhone } from '../shared/waParser';
import { createSeedProducts } from '../shared/reports';

test('normalizeWaPhone converts Indonesian local and JID formats cleanly', () => {
  assert.equal(normalizeWaPhone('0812-3456-7890'), '6281234567890');
  assert.equal(normalizeWaPhone('+62 812 9988 7766'), '6281299887766');
  assert.equal(normalizeWaPhone('628111222333@s.whatsapp.net'), '628111222333');
});

test('parseWaOrderText parses template chat and natural Indonesian voice transcript', () => {
  const products = createSeedProducts();

  // 1. Template multi-line
  const tplRes = parseWaOrderText(
    'KASIR\nItem: Kopi Susu Gula Aren x2, Croissant Butter x1\nBayar: QRIS\nPelanggan: Budi\nCatatan: Meja 3',
    products,
    'cash'
  );
  assert.equal(tplRes.matched, true);
  assert.equal(tplRes.items.length, 2);
  assert.equal(tplRes.items[0].qty, 2);
  assert.equal(tplRes.items[1].qty, 1);
  assert.equal(tplRes.paymentMethod, 'qris');
  assert.equal(tplRes.customerName, 'Budi');
  assert.equal(tplRes.note, 'Meja 3');

  // 2. Spoken Indonesian voice transcript
  const voiceRes = parseWaOrderText(
    'Pesan americano iced dua sama matcha latte satu bayar tunai untuk meja lima atas nama Sari',
    products,
    'qris'
  );
  assert.equal(voiceRes.matched, true);
  assert.equal(voiceRes.items.length, 2);
  assert.equal(voiceRes.items[0].qty, 2);
  assert.equal(voiceRes.items[1].qty, 1);
  assert.equal(voiceRes.paymentMethod, 'cash');
  assert.equal(voiceRes.customerName, 'Sari');
  assert.equal(voiceRes.note?.toLowerCase(), 'meja lima');

  // 3. Unmatched menu returns helpful suggestions
  const badRes = parseWaOrderText('Pesan menu fiktif xyz 2', products, 'cash');
  assert.equal(badRes.matched, false);
  assert.ok(badRes.suggestions.length > 0);
});

test('WhatsApp Bot webhook, auto notification & Voice Note STT end-to-end', async () => {
  const sentMessages: { to: string; message: string }[] = [];
  let lastSttAuth = '';

  // Local mock server simulating both WA Gateway /send & Whisper STT /transcribe
  const mockServer = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const ch of req) chunks.push(ch as Buffer);
    const raw = Buffer.concat(chunks).toString('utf8');

    if (req.url === '/wa/send' && req.method === 'POST') {
      const json = JSON.parse(raw || '{}') as { to?: string; message?: string };
      sentMessages.push({ to: json.to || '', message: json.message || '' });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (req.url === '/stt/transcribe' && req.method === 'POST') {
      lastSttAuth = String(req.headers.authorization || '');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          text: 'Pesan americano iced dua bayar qris atas nama Sinta meja dua',
        })
      );
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const mockAddr = mockServer.address();
  const mockPort = typeof mockAddr === 'object' && mockAddr ? mockAddr.port : 0;
  const mockBase = `http://127.0.0.1:${mockPort}`;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kasir-wa-test-'));
  const handle = await createAppServer({ port: 0, dataDir: tmpDir });
  const baseUrl = `http://127.0.0.1:${handle.port}`;

  try {
    // Login as default admin
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'desft', password: 'lal4l1li' }),
    });
    const { token } = (await loginRes.json()) as { token: string };
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };

    // Configure WA Bot with local mock gateway & STT
    const cfgRes = await fetch(`${baseUrl}/api/wa/config`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        enabled: true,
        provider: 'generic',
        apiUrl: `${mockBase}/wa/send`,
        notifyOnNewTx: true,
        notifyNumbers: ['081200001111'],
        allowOrderFromWa: true,
        allowedOrderNumbers: ['081299998888'],
        sttProvider: 'custom',
        sttApiUrl: `${mockBase}/stt/transcribe`,
        sttApiKey: 'mock-groq-key',
      }),
    });
    assert.equal(cfgRes.status, 200);
    const waCfg = (await cfgRes.json()) as { webhookSecret: string; notifyNumbers: string[] };
    assert.equal(waCfg.notifyNumbers[0], '6281200001111');

    // 1. Test notify button endpoint
    const testRes = await fetch(`${baseUrl}/api/wa/test-notify`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    assert.equal(testRes.status, 200);
    assert.ok(sentMessages.some((m) => m.to === '6281200001111' && m.message.includes('Tes Bot WA')));

    // 2. Reject wrong webhook secret (401) & non-whitelisted sender (403)
    const unauthHook = await fetch(`${baseUrl}/api/wa/webhook?secret=wrong`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sender: '6281299998888', message: 'test' }),
    });
    assert.equal(unauthHook.status, 401);

    const blockedHook = await fetch(`${baseUrl}/api/wa/webhook?secret=${waCfg.webhookSecret}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sender: '6285500009999', message: 'KASIR\nItem: Americano Iced x1' }),
    });
    assert.equal(blockedHook.status, 403);

    // 3. Whitelisted text template order creates transaction + sends reply + notifies owner
    const prevCount = sentMessages.length;
    const textHook = await fetch(`${baseUrl}/api/wa/webhook?secret=${waCfg.webhookSecret}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sender: '6281299998888',
        message: 'KASIR\nItem: Kopi Susu Gula Aren x2\nBayar: Tunai\nPelanggan: Andi',
      }),
    });
    assert.equal(textHook.status, 200);
    const textData = (await textHook.json()) as {
      ok: boolean;
      transaction: { invoiceNo: string; total: number };
    };
    assert.equal(textData.ok, true);
    assert.equal(textData.transaction.total, 36000);

    // Let async notification flush
    await new Promise((r) => setTimeout(r, 50));
    const recentMsgs = sentMessages.slice(prevCount);
    assert.ok(recentMsgs.some((m) => m.to === '6281299998888' && m.message.includes(textData.transaction.invoiceNo)));
    assert.ok(recentMsgs.some((m) => m.to === '6281200001111' && m.message.includes('TRANSAKSI BARU')));

    // 4. Voice Note audio webhook -> STT -> QRIS transaction with dynamic payload!
    const voiceHook = await fetch(`${baseUrl}/api/wa/webhook?secret=${waCfg.webhookSecret}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sender: '6281299998888',
        isVoice: true,
        mimeType: 'audio/ogg',
        audioBase64: Buffer.from('fake-ogg-audio-bytes').toString('base64'),
      }),
    });
    assert.equal(voiceHook.status, 200);
    const voiceData = (await voiceHook.json()) as {
      ok: boolean;
      transcript: string;
      transaction: { invoiceNo: string; paymentMethod: string; qrisPayload?: string };
    };
    assert.equal(voiceData.ok, true);
    assert.equal(lastSttAuth, 'Bearer mock-groq-key');
    assert.ok(voiceData.transcript.includes('americano iced'));
    assert.equal(voiceData.transaction.paymentMethod, 'qris');
    assert.ok(voiceData.transaction.qrisPayload?.includes('5802ID'));

    // 5. Verify logs recorded
    const logsRes = await fetch(`${baseUrl}/api/wa/logs`, { headers: authHeaders });
    const logs = (await logsRes.json()) as { kind: string; status: string }[];
    assert.ok(logs.some((l) => l.kind === 'order_voice' && l.status === 'processed'));
  } finally {
    await handle.close();
    await new Promise<void>((r) => mockServer.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
