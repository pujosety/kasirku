import http from 'http';
import makeWASocket, {
  DisconnectReason,
  downloadMediaMessage,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import qrcode from 'qrcode-terminal';

const WEBHOOK_URL = process.env.KASIRKU_WEBHOOK_URL || '';
const BRIDGE_PORT = Number(process.env.BRIDGE_PORT || 3100);
const BRIDGE_TOKEN = process.env.BRIDGE_TOKEN || '';

if (!WEBHOOK_URL) {
  console.warn(
    '⚠️  KASIRKU_WEBHOOK_URL belum diset. Pesan masuk tidak diteruskan ke KasirKu.'
  );
  console.warn(
    '   Contoh: KASIRKU_WEBHOOK_URL="https://kasirku.wasmer.app/api/wa/webhook?secret=XXXX" npm start'
  );
}

let activeSock = null;

function toJid(phoneOrJid) {
  const s = String(phoneOrJid || '').trim();
  if (s.includes('@')) return s;
  const digits = s.replace(/[^\d]/g, '');
  if (!digits) return '';
  const norm = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  return `${norm}@s.whatsapp.net`;
}

async function startBaileys() {
  const { state, saveCreds } = await useMultiFileAuthState('./auth_info');
  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: 'silent' }),
  });

  activeSock = sock;

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      console.log('\n📱 Scan QR Code WhatsApp ini di aplikasi WhatsApp Anda:\n');
      qrcode.generate(qr, { small: true });
    }
    if (connection === 'open') {
      console.log('✅ Bot WhatsApp KasirKu Bridge terhubung (Gratis 100%)!');
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = code !== DisconnectReason.loggedOut;
      console.log(`⚠️  Koneksi terputus (code ${code}). Reconnect: ${shouldReconnect}`);
      if (shouldReconnect) {
        setTimeout(() => void startBaileys(), 3000);
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify' || !WEBHOOK_URL) return;
    for (const msg of messages) {
      try {
        if (!msg.message || msg.key.fromMe) continue;
        const remoteJid = msg.key.remoteJid || '';
        if (!remoteJid || remoteJid.endsWith('@g.us') || remoteJid === 'status@broadcast') {
          continue;
        }

        const text =
          msg.message.conversation ||
          msg.message.extendedTextMessage?.text ||
          '';

        const audioMsg = msg.message.audioMessage;
        let audioBase64;
        let mimeType;
        if (audioMsg) {
          const buf = await downloadMediaMessage(msg, 'buffer', {});
          audioBase64 = Buffer.from(buf).toString('base64');
          mimeType = audioMsg.mimetype || 'audio/ogg; codecs=opus';
        }

        if (!text && !audioBase64) continue;

        await fetch(WEBHOOK_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sender: remoteJid,
            replyTo: remoteJid,
            message: text,
            isVoice: Boolean(audioBase64),
            ...(audioBase64 ? { audioBase64, mimeType } : {}),
          }),
        });
      } catch (err) {
        console.error('Gagal meneruskan pesan ke webhook:', err.message);
      }
    }
  });
}

// Mini HTTP endpoint so KasirKu Wasmer server can push notifications & replies
const server = http.createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/send') {
    if (BRIDGE_TOKEN) {
      const auth = req.headers.authorization || '';
      if (auth !== `Bearer ${BRIDGE_TOKEN}`) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }
    }

    let raw = '';
    for await (const chunk of req) raw += chunk;
    try {
      const body = JSON.parse(raw || '{}');
      const jid = toJid(body.to || body.target || body.phone);
      const message = String(body.message || body.text || '');
      if (!activeSock || !jid || !message) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Bot belum siap atau target/pesan kosong' }));
        return;
      }
      await activeSock.sendMessage(jid, { text: message });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, to: jid }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: true, bridge: 'kasirku-wa-bridge' }));
});

server.listen(BRIDGE_PORT, '0.0.0.0', () => {
  console.log(`🚀 KasirKu WA Bridge HTTP API siap di http://0.0.0.0:${BRIDGE_PORT}/send`);
  void startBaileys();
});
