import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  Bot,
  Check,
  Copy,
  MessageSquareText,
  Mic,
  MicOff,
  Play,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { PaymentMethod, WaBotConfig, WaGatewayProvider, WaMessageLog } from '@shared/types';
import { formatWaOrderTemplate, normalizeWaPhone } from '@shared/waParser';
import { formatDateTime, formatRupiah } from '../lib/format';
import {
  fetchWaConfigRemote,
  fetchWaLogsRemote,
  resolveApiBase,
  saveWaConfigRemote,
  sendWaTestNotifyRemote,
  simulateWaOrderRemote,
} from '../lib/storage';
import { useToast } from './ui/ToastContext';

interface WaBotPanelProps {
  onTransactionCreated: () => Promise<void>;
}

const PROVIDER_CARDS: {
  id: WaGatewayProvider;
  title: string;
  badge: string;
  desc: string;
}[] = [
  {
    id: 'generic',
    title: 'Free Bridge (wa-bridge)',
    badge: '100% Gratis • 2 Arah',
    desc: 'Scan QR via script wa-bridge/ gratis atau WAHA / Evolution API (Notif + Chat + Voice).',
  },
  {
    id: 'whatsapp_cloud',
    title: 'Meta Cloud API',
    badge: 'Resmi Free Tier',
    desc: 'Webhook resmi WhatsApp Cloud API (gratis balas pesan 24 jam + Voice Note).',
  },
  {
    id: 'callmebot',
    title: 'CallMeBot WA',
    badge: 'Gratis Instan',
    desc: 'Tanpa server tambahan — khusus notifikasi transaksi baru keluar ke WA pribadi.',
  },
  {
    id: 'fonnte',
    title: 'Fonnte Gateway',
    badge: 'Opsional',
    desc: 'Koneksi token & webhook Fonnte standar Indonesia.',
  },
];

interface SpeechRecLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const WaBotPanel: React.FC<WaBotPanelProps> = ({
  onTransactionCreated,
}) => {
  const { showToast } = useToast();
  const [cfg, setCfg] = useState<WaBotConfig | null>(null);
  const [logs, setLogs] = useState<WaMessageLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [copiedTemplate, setCopiedTemplate] = useState(false);

  const [newNotifyPhone, setNewNotifyPhone] = useState('');
  const [newWhitelistPhone, setNewWhitelistPhone] = useState('');

  // Interactive Simulator & Voice Kasir
  const [simText, setSimText] = useState(formatWaOrderTemplate());
  const [simBusy, setSimBusy] = useState(false);
  const [simResult, setSimResult] = useState<{
    ok: boolean;
    transcript?: string;
    replyText?: string;
    invoiceNo?: string;
    matchedSummary?: { name: string; qty: number; price: number }[];
    paymentMethod?: PaymentMethod;
    reason?: string;
  } | null>(null);

  const [recordingAudio, setRecordingAudio] = useState(false);
  const [listeningSpeech, setListeningSpeech] = useState(false);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<SpeechRecLike | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [remoteCfg, remoteLogs] = await Promise.all([
        fetchWaConfigRemote(),
        fetchWaLogsRemote(),
      ]);
      setCfg(remoteCfg);
      setLogs(remoteLogs);
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Bot WA membutuhkan koneksi ke server Wasmer/lokal',
        'warning'
      );
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!cfg) return;
    setSaving(true);
    try {
      const saved = await saveWaConfigRemote(cfg);
      setCfg(saved);
      showToast('Pengaturan Bot WhatsApp disimpan!', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan Bot WA',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleTestNotify = async () => {
    if (!cfg) return;
    setTesting(true);
    try {
      // Save latest edits first so test uses current config
      const saved = await saveWaConfigRemote(cfg);
      setCfg(saved);
      const res = await sendWaTestNotifyRemote();
      showToast(`Tes notifikasi terkirim ke ${res.recipient}`, 'success');
      const nextLogs = await fetchWaLogsRemote();
      setLogs(nextLogs);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Tes notifikasi gagal',
        'error'
      );
      fetchWaLogsRemote().then(setLogs).catch(() => {});
    } finally {
      setTesting(false);
    }
  };

  const addPhoneTo = (field: 'notifyNumbers' | 'allowedOrderNumbers', raw: string) => {
    if (!cfg) return;
    const norm = normalizeWaPhone(raw);
    if (!norm || norm.length < 8) {
      showToast('Masukkan nomor WhatsApp valid (mis. 0812xxxx)', 'warning');
      return;
    }
    if (!cfg[field].includes(norm)) {
      setCfg({ ...cfg, [field]: [...cfg[field], norm] });
    }
    if (field === 'notifyNumbers') setNewNotifyPhone('');
    else setNewWhitelistPhone('');
  };

  const removePhoneFrom = (field: 'notifyNumbers' | 'allowedOrderNumbers', phone: string) => {
    if (!cfg) return;
    setCfg({ ...cfg, [field]: cfg[field].filter((p) => p !== phone) });
  };

  const apiBase =
    resolveApiBase() ||
    (typeof window !== 'undefined' && window.location.origin.startsWith('http')
      ? window.location.origin
      : 'https://kasirku.wasmer.app');
  const webhookUrl = cfg
    ? `${apiBase}/api/wa/webhook?secret=${cfg.webhookSecret}`
    : '';

  const runSimulateText = async (commit: boolean) => {
    setSimBusy(true);
    try {
      const res = await simulateWaOrderRemote({ text: simText, commit });
      setSimResult({
        ok: res.ok,
        replyText: res.replyText,
        invoiceNo: res.transaction?.invoiceNo,
        matchedSummary: res.parsed?.matchedSummary,
        paymentMethod: res.parsed?.paymentMethod,
        reason: res.parsed?.reason,
      });
      if (commit && res.transaction) {
        showToast(`Transaksi ${res.transaction.invoiceNo} dibuat!`, 'success');
        await onTransactionCreated();
        const nextLogs = await fetchWaLogsRemote();
        setLogs(nextLogs);
      } else if (!res.ok) {
        showToast(res.parsed?.reason || 'Format order belum cocok', 'warning');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Simulasi gagal', 'error');
    } finally {
      setSimBusy(false);
    }
  };

  // Free Browser SpeechRecognition (id-ID) — works without API key
  const toggleBrowserSpeech = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecLike;
      webkitSpeechRecognition?: new () => SpeechRecLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast(
        'Browser ini belum mendukung Speech-to-Text bawaan. Gunakan Rekam Audio (Whisper STT).',
        'warning'
      );
      return;
    }

    if (listeningSpeech && speechRecRef.current) {
      speechRecRef.current.stop();
      setListeningSpeech(false);
      return;
    }

    const rec = new SpeechRec();
    rec.lang = 'id-ID';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setSimText(transcript);
        showToast(`Suara dikenali: "${transcript}"`, 'success');
      }
    };
    rec.onerror = () => {
      setListeningSpeech(false);
    };
    rec.onend = () => {
      setListeningSpeech(false);
    };
    speechRecRef.current = rec;
    setListeningSpeech(true);
    rec.start();
  };

  // Voice Note Audio Recording -> Groq Whisper STT on Server
  const toggleVoiceAudioRecord = async (commitAfter = false) => {
    if (recordingAudio && mediaRecRef.current) {
      mediaRecRef.current.stop();
      setRecordingAudio(false);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      showToast('Mikrofon tidak tersedia di perangkat/browser ini', 'warning');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        const reader = new FileReader();
        reader.onloadend = async () => {
          const dataUrl = String(reader.result || '');
          setSimBusy(true);
          try {
            const res = await simulateWaOrderRemote({
              audioBase64: dataUrl,
              mimeType: blob.type || 'audio/webm',
              commit: commitAfter,
            });
            if (res.transcript) setSimText(res.transcript);
            setSimResult({
              ok: res.ok,
              transcript: res.transcript,
              replyText: res.replyText,
              invoiceNo: res.transaction?.invoiceNo,
              matchedSummary: res.parsed?.matchedSummary,
              paymentMethod: res.parsed?.paymentMethod,
              reason: res.parsed?.reason,
            });
            if (commitAfter && res.transaction) {
              showToast(`Voice transaksi ${res.transaction.invoiceNo} dibuat!`, 'success');
              await onTransactionCreated();
              setLogs(await fetchWaLogsRemote());
            } else {
              showToast('Audio ditranskripsi oleh Whisper STT', 'success');
            }
          } catch (err) {
            showToast(
              err instanceof Error ? err.message : 'Gagal memproses Voice Note',
              'error'
            );
          } finally {
            setSimBusy(false);
          }
        };
        reader.readAsDataURL(blob);
      };
      mediaRecRef.current = recorder;
      setRecordingAudio(true);
      recorder.start();
    } catch {
      showToast('Izin mikrofon ditolak', 'error');
    }
  };

  if (loading || !cfg) {
    return (
      <div className="liquid-glass-card rounded-2xl p-8 text-center text-xs text-slate-500">
        Memuat pengaturan Bot WhatsApp...
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left Column: Config */}
      <form onSubmit={handleSave} className="space-y-4 lg:col-span-7">
        {/* Card 1: Free Gateway Connection */}
        <div className="liquid-glass-card space-y-4 rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-700">
                <Bot className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-extrabold text-slate-900 sm:text-base">
                  Bot WhatsApp (Free Gateway)
                </h2>
                <p className="text-[11px] text-slate-500">
                  Notifikasi transaksi baru & buat order lewat chat/voice note
                </p>
              </div>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-emerald-200/80 bg-emerald-50/80 px-3 py-1.5 text-xs font-bold text-emerald-900">
              <input
                type="checkbox"
                checked={cfg.enabled}
                onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })}
                className="h-4 w-4 accent-emerald-600"
              />
              {cfg.enabled ? 'Bot Aktif' : 'Nonaktif'}
            </label>
          </div>

          {/* Provider Selector Cards */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {PROVIDER_CARDS.map((p) => {
              const active = cfg.provider === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    setCfg({
                      ...cfg,
                      provider: p.id,
                      apiUrl:
                        p.id === 'fonnte' && !cfg.apiUrl
                          ? 'https://api.fonnte.com/send'
                          : cfg.apiUrl,
                    })
                  }
                  className={`rounded-2xl border p-3 text-left transition-all duration-200 ease-apple ${
                    active
                      ? 'liquid-nav-active border-emerald-400'
                      : 'border-white/80 bg-white/55 hover:bg-white/85'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-extrabold text-slate-900">
                      {p.title}
                    </span>
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                      {p.badge}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                    {p.desc}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Provider Fields */}
          {cfg.provider === 'callmebot' ? (
            <div className="space-y-2 rounded-2xl border border-emerald-200/70 bg-emerald-50/50 p-3.5 text-xs">
              <div className="font-bold text-emerald-900">
                Cara Dapat API Key CallMeBot (Gratis 1 Menit):
              </div>
              <p className="text-[11px] text-slate-600">
                1) Simpan nomor <strong>+34 644 52 74 88</strong> di HP Anda → 2) Kirim WA:{' '}
                <code className="rounded bg-white px-1 py-0.5 font-mono">
                  I allow callmebot to send me messages
                </code>{' '}
                → 3) Tempel API Key balasan di bawah. *(Khusus notifikasi keluar)*
              </p>
              <input
                type="text"
                value={cfg.callmebotApiKey}
                onChange={(e) =>
                  setCfg({ ...cfg, callmebotApiKey: e.target.value })
                }
                placeholder="Masukkan API Key CallMeBot..."
                className="liquid-glass-input w-full rounded-xl px-3 py-2 text-xs font-mono"
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {cfg.provider === 'whatsapp_cloud' ? (
                <div>
                  <label className="text-xs font-semibold text-slate-600">
                    Phone Number ID (Meta)
                  </label>
                  <input
                    type="text"
                    value={cfg.phoneNumberId}
                    onChange={(e) =>
                      setCfg({ ...cfg, phoneNumberId: e.target.value })
                    }
                    placeholder="Contoh: 123456789012345"
                    className="liquid-glass-input mt-1 w-full rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
              ) : (
                <div>
                  <label className="text-xs font-semibold text-slate-600">
                    URL API Pengirim Gateway / Bridge
                  </label>
                  <input
                    type="url"
                    value={cfg.apiUrl}
                    onChange={(e) => setCfg({ ...cfg, apiUrl: e.target.value })}
                    placeholder={
                      cfg.provider === 'fonnte'
                        ? 'https://api.fonnte.com/send'
                        : 'http://ip-bridge:3100/send'
                    }
                    className="liquid-glass-input mt-1 w-full rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-600">
                  API Token / Bearer Secret
                </label>
                <input
                  type="password"
                  value={cfg.apiToken}
                  onChange={(e) => setCfg({ ...cfg, apiToken: e.target.value })}
                  placeholder="Token gateway (opsional untuk bridge lokal)"
                  className="liquid-glass-input mt-1 w-full rounded-xl px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>
          )}

          {/* Webhook URL Copy Box */}
          <div className="rounded-2xl border border-white/80 bg-white/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-700">
                Webhook URL Masuk (Tempel ke Bridge / Meta Cloud API)
              </span>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(webhookUrl);
                    setCopiedWebhook(true);
                    setTimeout(() => setCopiedWebhook(false), 1800);
                  } catch {
                    // ignore
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white"
              >
                {copiedWebhook ? (
                  <>
                    <Check className="h-3 w-3" /> Tersalin
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" /> Salin URL
                  </>
                )}
              </button>
            </div>
            <div className="mt-1.5 break-all rounded-lg bg-slate-900/5 px-2.5 py-1.5 font-mono text-[10px] text-slate-700">
              {webhookUrl}
            </div>
          </div>
        </div>

        {/* Card 2: Notification Numbers & Access Control */}
        <div className="liquid-glass-card space-y-4 rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Nomor Penerima Notifikasi Transaksi Baru
              </h3>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={cfg.notifyOnNewTx}
                onChange={(e) =>
                  setCfg({ ...cfg, notifyOnNewTx: e.target.checked })
                }
                className="h-4 w-4 accent-emerald-600"
              />
              Aktif
            </label>
          </div>

          <div className="flex gap-2">
            <input
              type="tel"
              value={newNotifyPhone}
              onChange={(e) => setNewNotifyPhone(e.target.value)}
              placeholder="Contoh: 081234567890"
              className="liquid-glass-input flex-1 rounded-xl px-3 py-2 text-xs font-semibold"
            />
            <button
              type="button"
              onClick={() => addPhoneTo('notifyNumbers', newNotifyPhone)}
              className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" /> Tambah
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {cfg.notifyNumbers.length === 0 ? (
              <span className="text-[11px] text-slate-400">
                Belum ada nomor tujuan notif.
              </span>
            ) : (
              cfg.notifyNumbers.map((num) => (
                <span
                  key={num}
                  className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 font-mono text-xs font-bold text-emerald-800"
                >
                  +{num}
                  <button
                    type="button"
                    onClick={() => removePhoneFrom('notifyNumbers', num)}
                    className="rounded-full p-0.5 text-emerald-700 hover:bg-emerald-200"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </span>
              ))
            )}
          </div>

          <div className="border-t border-slate-200/60 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                <span className="text-xs font-bold text-slate-800">
                  Buat Transaksi via Chat / Voice Note WA
                </span>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={cfg.allowOrderFromWa}
                  onChange={(e) =>
                    setCfg({ ...cfg, allowOrderFromWa: e.target.checked })
                  }
                  className="h-4 w-4 accent-emerald-600"
                />
                Izinkan
              </label>
            </div>

            <div className="mt-2.5 flex gap-2">
              <input
                type="tel"
                value={newWhitelistPhone}
                onChange={(e) => setNewWhitelistPhone(e.target.value)}
                placeholder="Whitelist nomor pengirim order..."
                className="liquid-glass-input flex-1 rounded-xl px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={() => addPhoneTo('allowedOrderNumbers', newWhitelistPhone)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700"
              >
                + Whitelist
              </button>
            </div>

            <div className="mt-2 flex flex-wrap gap-1.5">
              {cfg.allowedOrderNumbers.map((num) => (
                <span
                  key={num}
                  className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 font-mono text-[11px] font-bold text-teal-800"
                >
                  +{num}
                  <button
                    type="button"
                    onClick={() => removePhoneFrom('allowedOrderNumbers', num)}
                    className="rounded-full p-0.5 text-teal-700 hover:bg-teal-200"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold">
                <input
                  type="checkbox"
                  checked={cfg.allowPublicOrder}
                  onChange={(e) =>
                    setCfg({ ...cfg, allowPublicOrder: e.target.checked })
                  }
                  className="h-3.5 w-3.5 accent-emerald-600"
                />
                Buka order dari nomor publik (selain whitelist)
              </label>

              <div className="flex items-center gap-1.5">
                <span>Bayar default:</span>
                <select
                  value={cfg.defaultPaymentMethod}
                  onChange={(e) =>
                    setCfg({
                      ...cfg,
                      defaultPaymentMethod: e.target.value as PaymentMethod,
                    })
                  }
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-bold text-slate-800"
                >
                  <option value="cash">Tunai</option>
                  <option value="qris">QRIS</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Card 3: Free Voice Note STT Config */}
        <div className="liquid-glass-card space-y-3 rounded-2xl p-5">
          <div className="flex items-center gap-2">
            <Mic className="h-4 w-4 text-emerald-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Pengenalan Voice Note (Whisper STT — Groq Free Tier)
              </h3>
              <p className="text-[11px] text-slate-500">
                Daftar API Key gratis di console.groq.com agar Voice Note WA otomatis jadi transaksi
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold text-slate-600">Provider STT</label>
              <select
                value={cfg.sttProvider}
                onChange={(e) => {
                  const val = e.target.value as WaBotConfig['sttProvider'];
                  setCfg({
                    ...cfg,
                    sttProvider: val,
                    sttApiUrl:
                      val === 'groq'
                        ? 'https://api.groq.com/openai/v1/audio/transcriptions'
                        : val === 'openai'
                        ? 'https://api.openai.com/v1/audio/transcriptions'
                        : cfg.sttApiUrl,
                    sttModel:
                      val === 'groq'
                        ? 'whisper-large-v3-turbo'
                        : val === 'openai'
                        ? 'whisper-1'
                        : cfg.sttModel,
                  });
                }}
                className="liquid-glass-input mt-1 w-full rounded-xl px-3 py-2 text-xs font-bold"
              >
                <option value="groq">Groq Whisper (Gratis / Free Tier)</option>
                <option value="openai">OpenAI Whisper</option>
                <option value="custom">Custom Compatible URL</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-600">Model STT</label>
              <input
                type="text"
                value={cfg.sttModel}
                onChange={(e) => setCfg({ ...cfg, sttModel: e.target.value })}
                className="liquid-glass-input mt-1 w-full rounded-xl px-3 py-2 font-mono text-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="text-xs font-semibold text-slate-600">API Key Whisper STT</label>
              <input
                type="password"
                value={cfg.sttApiKey}
                onChange={(e) => setCfg({ ...cfg, sttApiKey: e.target.value })}
                placeholder="gsk_... (Groq gratis) atau sk-..."
                className="liquid-glass-input mt-1 w-full rounded-xl px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="liquid-btn-primary inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Menyimpan...' : 'Simpan Pengaturan Bot WA'}
            </button>
            <button
              type="button"
              disabled={testing}
              onClick={handleTestNotify}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-white/80 px-4 py-2 text-xs font-bold text-emerald-800 hover:bg-white disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {testing ? 'Mengirim...' : 'Tes Kirim Notif'}
            </button>
          </div>
        </div>
      </form>

      {/* Right Column: Template, Simulator & Logs */}
      <div className="space-y-4 lg:col-span-5">
        {/* Template Copy Card */}
        <div className="liquid-glass-card space-y-2.5 rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MessageSquareText className="h-4 w-4 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Template Order WhatsApp
              </h3>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(formatWaOrderTemplate());
                  setCopiedTemplate(true);
                  setTimeout(() => setCopiedTemplate(false), 1800);
                } catch {
                  // ignore
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-800"
            >
              {copiedTemplate ? (
                <>
                  <Check className="h-3 w-3" /> Tersalin
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" /> Salin
                </>
              )}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-xl bg-slate-900/5 p-3 font-mono text-[11px] text-slate-800">
            {formatWaOrderTemplate()}
          </pre>
          <p className="text-[11px] text-slate-500">
            Untuk <strong>Voice Note</strong>, cukup ucapkan alami seperti:{' '}
            <em>&ldquo;Pesan kopi susu dua sama croissant satu bayar QRIS untuk meja tiga atas nama Budi&rdquo;</em>.
          </p>
        </div>

        {/* Interactive Simulator & Voice Kasir */}
        <div className="liquid-glass-card space-y-3 rounded-2xl p-5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-emerald-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Simulator Chat & Voice Kasir
            </h3>
          </div>

          <textarea
            rows={4}
            value={simText}
            onChange={(e) => setSimText(e.target.value)}
            placeholder="Ketik template / kalimat voice order..."
            className="liquid-glass-input w-full rounded-xl p-2.5 font-mono text-xs"
          />

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={toggleBrowserSpeech}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                listeningSpeech
                  ? 'border-rose-300 bg-rose-500 text-white animate-pulse'
                  : 'border-slate-200 bg-white/80 text-slate-700 hover:bg-white'
              }`}
            >
              {listeningSpeech ? (
                <>
                  <MicOff className="h-3.5 w-3.5" /> Stop Suara
                </>
              ) : (
                <>
                  <Mic className="h-3.5 w-3.5 text-emerald-600" /> Dikte Suara (Gratis)
                </>
              )}
            </button>

            <button
              type="button"
              disabled={simBusy}
              onClick={() => toggleVoiceAudioRecord(true)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                recordingAudio
                  ? 'border-rose-300 bg-rose-600 text-white animate-pulse'
                  : 'border-teal-200 bg-teal-50/90 text-teal-800 hover:bg-teal-100'
              }`}
            >
              <Mic className="h-3.5 w-3.5" />
              {recordingAudio ? 'Selesai & Buat Trx' : 'Tes Rekam Whisper'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={simBusy}
              onClick={() => runSimulateText(false)}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white/80 py-2 text-xs font-bold text-slate-700 hover:bg-white"
            >
              <Play className="h-3.5 w-3.5" /> Uji Parse
            </button>
            <button
              type="button"
              disabled={simBusy}
              onClick={() => runSimulateText(true)}
              className="liquid-btn-primary inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold text-white"
            >
              <Send className="h-3.5 w-3.5" /> Buat Transaksi
            </button>
          </div>

          {simResult && (
            <div
              className={`rounded-xl border p-3 text-xs ${
                simResult.ok
                  ? 'border-emerald-200 bg-emerald-50/80 text-emerald-900'
                  : 'border-amber-200 bg-amber-50/80 text-amber-900'
              }`}
            >
              {simResult.transcript && (
                <div className="mb-1 text-[11px]">
                  <strong>Transkrip:</strong> &ldquo;{simResult.transcript}&rdquo;
                </div>
              )}
              {simResult.invoiceNo && (
                <div className="mb-1 font-extrabold">
                  Invoice Terbuat: {simResult.invoiceNo}
                </div>
              )}
              {simResult.matchedSummary && simResult.matchedSummary.length > 0 ? (
                <ul className="space-y-0.5 text-[11px]">
                  {simResult.matchedSummary.map((m, idx) => (
                    <li key={idx}>
                      • {m.name} × {m.qty} ({formatRupiah(m.price * m.qty)})
                    </li>
                  ))}
                  <li className="pt-1 font-bold">
                    Metode: {(simResult.paymentMethod || 'cash').toUpperCase()}
                  </li>
                </ul>
              ) : (
                <div className="text-[11px]">{simResult.reason}</div>
              )}
            </div>
          )}
        </div>

        {/* WA Bot Activity Logs */}
        <div className="liquid-glass-card space-y-3 rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Riwayat Bot WA ({logs.length})
            </h3>
            <button
              type="button"
              onClick={loadAll}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white/75 px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-white"
            >
              <RefreshCw className="h-3 w-3" /> Refresh
            </button>
          </div>
          {logs.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">
              Belum ada aktivitas notifikasi atau order WA.
            </p>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl border border-white/70 bg-white/60 p-2.5 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">
                      {log.direction === 'inbound' ? '⬅️ Masuk' : '➡️ Keluar'} •{' '}
                      {log.kind}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                        log.status === 'sent' || log.status === 'processed'
                          ? 'bg-emerald-100 text-emerald-800'
                          : log.status === 'ignored'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      {log.status}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-500">
                    {formatDateTime(log.createdAt)} •{' '}
                    {log.direction === 'inbound'
                      ? `Dari ${log.sender}`
                      : `Ke +${log.recipient}`}
                    {log.invoiceNo ? ` • ${log.invoiceNo}` : ''}
                  </div>
                  {log.transcript && (
                    <div className="mt-1 rounded bg-white/80 px-2 py-1 text-[10px] italic text-slate-700">
                      Voice: &ldquo;{log.transcript}&rdquo;
                    </div>
                  )}
                  {log.error && (
                    <div className="mt-1 text-[10px] font-semibold text-rose-600">
                      {log.error}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
