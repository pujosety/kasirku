import { WaBotConfig, WaGatewayProvider } from '../../shared/types';
import { normalizeWaPhone } from '../../shared/waParser';

export interface IncomingAudioPayload {
  base64?: string;
  url?: string;
  mediaId?: string;
  mimeType?: string;
}

export interface NormalizedWebhookMessage {
  sender: string;
  replyTo: string;
  text: string;
  isVoiceNote: boolean;
  audio?: IncomingAudioPayload;
}

export async function sendWhatsAppMessage(
  cfg: WaBotConfig,
  toRaw: string,
  message: string
): Promise<{ ok: boolean; error?: string }> {
  const to = normalizeWaPhone(toRaw);
  if (!to) {
    return { ok: false, error: 'Nomor WhatsApp tujuan tidak valid' };
  }

  try {
    if (cfg.provider === 'callmebot') {
      if (!cfg.callmebotApiKey?.trim()) {
        return { ok: false, error: 'API Key CallMeBot belum diisi' };
      }
      const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(
        to
      )}&text=${encodeURIComponent(message)}&apikey=${encodeURIComponent(
        cfg.callmebotApiKey.trim()
      )}`;
      const res = await fetch(url, { method: 'GET' });
      const body = await res.text();
      if (!res.ok || /\berror\b/i.test(body)) {
        return { ok: false, error: body.slice(0, 180) || `HTTP ${res.status}` };
      }
      return { ok: true };
    }

    if (cfg.provider === 'whatsapp_cloud') {
      if (!cfg.phoneNumberId?.trim() || !cfg.apiToken?.trim()) {
        return { ok: false, error: 'Phone Number ID / Access Token Cloud API belum diisi' };
      }
      const url = `https://graph.facebook.com/v20.0/${cfg.phoneNumberId.trim()}/messages`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiToken.trim()}`,
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to,
          type: 'text',
          text: { body: message },
        }),
      });
      if (!res.ok) {
        const errText = await res.text();
        return { ok: false, error: errText.slice(0, 200) || `HTTP ${res.status}` };
      }
      return { ok: true };
    }

    if (cfg.provider === 'fonnte') {
      if (!cfg.apiToken?.trim()) {
        return { ok: false, error: 'Token Fonnte belum diisi' };
      }
      const url = cfg.apiUrl?.trim() || 'https://api.fonnte.com/send';
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: cfg.apiToken.trim(),
        },
        body: JSON.stringify({
          target: to,
          message,
          countryCode: '62',
        }),
      });
      if (!res.ok) {
        const errText = await res.text();
        return { ok: false, error: errText.slice(0, 200) || `HTTP ${res.status}` };
      }
      return { ok: true };
    }

    // Generic / Self-Hosted Free Baileys Bridge / WAHA / Evolution / n8n
    if (!cfg.apiUrl?.trim()) {
      return {
        ok: false,
        error: 'URL Gateway / Bridge belum diisi (mis. http://host:3100/send)',
      };
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (cfg.apiToken?.trim()) {
      headers.Authorization = `Bearer ${cfg.apiToken.trim()}`;
    }
    const res = await fetch(cfg.apiUrl.trim(), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        to,
        target: to,
        phone: to,
        message,
        text: message,
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      return { ok: false, error: errText.slice(0, 200) || `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menghubungi WA Gateway',
    };
  }
}

export async function transcribeVoiceNote(
  cfg: WaBotConfig,
  audio: IncomingAudioPayload
): Promise<string> {
  if (!cfg.sttApiKey?.trim()) {
    throw new Error(
      'API Key Voice Note STT (Groq / OpenAI Whisper) belum diatur di Pengaturan Bot WA.'
    );
  }

  let audioBytes: Buffer | null = null;
  let mimeType = audio.mimeType || 'audio/ogg';

  if (audio.base64) {
    const cleanB64 = audio.base64.includes(',')
      ? audio.base64.split(',')[1]
      : audio.base64;
    audioBytes = Buffer.from(cleanB64, 'base64');
  } else if (audio.mediaId && cfg.provider === 'whatsapp_cloud') {
    const metaRes = await fetch(
      `https://graph.facebook.com/v20.0/${encodeURIComponent(audio.mediaId)}`,
      {
        headers: { Authorization: `Bearer ${cfg.apiToken.trim()}` },
      }
    );
    if (!metaRes.ok) {
      throw new Error(`Gagal mengambil metadata media WhatsApp (HTTP ${metaRes.status})`);
    }
    const metaJson = (await metaRes.json()) as { url?: string; mime_type?: string };
    if (!metaJson.url) {
      throw new Error('URL media Voice Note tidak ditemukan');
    }
    if (metaJson.mime_type) mimeType = metaJson.mime_type;
    const binRes = await fetch(metaJson.url, {
      headers: { Authorization: `Bearer ${cfg.apiToken.trim()}` },
    });
    if (!binRes.ok) {
      throw new Error(`Gagal mengunduh audio Voice Note (HTTP ${binRes.status})`);
    }
    audioBytes = Buffer.from(await binRes.arrayBuffer());
  } else if (audio.url) {
    const headers: Record<string, string> = {};
    if (cfg.apiToken?.trim() && cfg.provider !== 'fonnte') {
      headers.Authorization = `Bearer ${cfg.apiToken.trim()}`;
    }
    const binRes = await fetch(audio.url, { headers });
    if (!binRes.ok) {
      throw new Error(`Gagal mengunduh audio dari gateway (HTTP ${binRes.status})`);
    }
    const cType = binRes.headers.get('content-type');
    if (cType) mimeType = cType.split(';')[0];
    audioBytes = Buffer.from(await binRes.arrayBuffer());
  }

  if (!audioBytes || audioBytes.length === 0) {
    throw new Error('Data audio Voice Note kosong');
  }

  const ext = mimeType.includes('mp4') || mimeType.includes('m4a')
    ? 'm4a'
    : mimeType.includes('mpeg') || mimeType.includes('mp3')
    ? 'mp3'
    : mimeType.includes('wav')
    ? 'wav'
    : mimeType.includes('webm')
    ? 'webm'
    : 'ogg';

  const form = new FormData();
  form.append(
    'file',
    new Blob([new Uint8Array(audioBytes)], { type: mimeType }),
    `voicenote.${ext}`
  );
  form.append('model', cfg.sttModel?.trim() || 'whisper-large-v3-turbo');
  form.append('language', 'id');
  form.append('response_format', 'json');

  const sttUrl =
    cfg.sttApiUrl?.trim() ||
    'https://api.groq.com/openai/v1/audio/transcriptions';

  const sttRes = await fetch(sttUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.sttApiKey.trim()}`,
    },
    body: form,
  });

  if (!sttRes.ok) {
    const errText = await sttRes.text();
    throw new Error(`Transkripsi Voice Note gagal: ${errText.slice(0, 180)}`);
  }

  const data = (await sttRes.json()) as { text?: string };
  return (data.text || '').trim();
}

export function extractIncomingWebhook(
  providerHint: WaGatewayProvider | 'auto',
  body: Record<string, unknown>
): NormalizedWebhookMessage | null {
  if (!body || typeof body !== 'object') return null;

  // 1. Meta WhatsApp Cloud API webhook structure
  const entry = Array.isArray(body.entry) ? body.entry : null;
  if (entry && entry.length > 0) {
    const firstEntry = entry[0] as Record<string, unknown>;
    const changes = Array.isArray(firstEntry?.changes) ? firstEntry.changes : [];
    const value = (changes[0] as Record<string, unknown> | undefined)?.value as
      | Record<string, unknown>
      | undefined;
    const messages = Array.isArray(value?.messages) ? value.messages : [];
    if (messages.length > 0) {
      const msg = messages[0] as Record<string, unknown>;
      const from = String(msg.from || '');
      const type = String(msg.type || '');
      const replyTo = normalizeWaPhone(from);
      if (type === 'audio' || msg.audio) {
        const audioObj = (msg.audio || {}) as Record<string, unknown>;
        return {
          sender: replyTo,
          replyTo,
          text: '',
          isVoiceNote: true,
          audio: {
            mediaId: audioObj.id ? String(audioObj.id) : undefined,
            mimeType: audioObj.mime_type ? String(audioObj.mime_type) : 'audio/ogg',
          },
        };
      }
      const textObj = (msg.text || {}) as Record<string, unknown>;
      return {
        sender: replyTo,
        replyTo,
        text: String(textObj.body || '').trim(),
        isVoiceNote: false,
      };
    }
    return null;
  }

  // 2. Generic / Free Self-Hosted wa-bridge / Fonnte / WAHA payload
  const rawSender = String(
    body.sender ?? body.from ?? body.phone ?? body.participant ?? ''
  );
  const sender = normalizeWaPhone(rawSender);
  if (!sender) return null;

  const replyToRaw = String(body.replyTo ?? body.chatId ?? rawSender);
  const replyTo = normalizeWaPhone(replyToRaw) || sender;

  const text = String(body.message ?? body.text ?? body.pesan ?? '').trim();
  const audioBase64 = body.audioBase64 ? String(body.audioBase64) : undefined;
  const audioUrl = body.audioUrl
    ? String(body.audioUrl)
    : body.url && (body.type === 'audio' || body.type === 'ptt' || body.isVoice || providerHint === 'fonnte')
    ? String(body.url)
    : undefined;
  const isVoiceNote = Boolean(
    body.isVoice ||
      body.type === 'audio' ||
      body.type === 'ptt' ||
      audioBase64 ||
      audioUrl
  );

  return {
    sender,
    replyTo,
    text,
    isVoiceNote,
    ...(isVoiceNote
      ? {
          audio: {
            base64: audioBase64,
            url: audioUrl,
            mimeType: body.mimeType ? String(body.mimeType) : 'audio/ogg',
          },
        }
      : {}),
  };
}
