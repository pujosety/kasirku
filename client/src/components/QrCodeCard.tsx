import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { Check, Copy, Download, ShieldCheck } from 'lucide-react';
import { downloadDataUrl, formatRupiah } from '../lib/format';
import { parseQris } from '@shared/qris';

interface QrCodeCardProps {
  payload: string;
  title?: string;
  subtitle?: string;
  amount?: number;
  size?: number;
  compact?: boolean;
}

export async function decodeQrFromImageFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Gambar QR tidak dapat dimuat'));
    el.src = dataUrl;
  });

  const maxSide = 1200;
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak didukung');
  ctx.drawImage(img, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  const code = jsQR(imageData.data, w, h);
  if (!code?.data) {
    throw new Error('QR Code tidak terdeteksi pada gambar tersebut');
  }
  return code.data;
}

export const QrCodeCard: React.FC<QrCodeCardProps> = ({
  payload,
  title,
  subtitle,
  amount,
  size = 240,
  compact = false,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const info = parseQris(payload);

  useEffect(() => {
    let cancelled = false;
    if (!payload) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(payload, {
      width: size * 2,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [payload, size]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors on restricted WebViews
    }
  };

  const handleDownload = () => {
    if (!qrDataUrl) return;
    downloadDataUrl(
      `qris-${amount ? Math.round(amount) : 'dinamis'}.png`,
      qrDataUrl,
      'image/png'
    );
  };

  const displayMerchant = title || info.merchantName || 'MERCHANT QRIS';
  const displayCity = subtitle || info.merchantCity || 'INDONESIA';
  const displayAmount = amount ?? info.amount;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
        <div>
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center rounded-md bg-rose-600 px-2 py-0.5 text-[11px] font-bold tracking-wide text-white">
              QRIS
            </span>
            <span
              className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                info.isDynamic
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-700'
              }`}
            >
              {info.isDynamic ? 'DINAMIS' : 'STATIS'}
            </span>
          </div>
          <p className="mt-1 text-sm font-bold text-slate-900">{displayMerchant}</p>
          <p className="text-xs text-slate-500">
            {displayCity}
            {info.nmid ? ` • NMID ${info.nmid}` : ''}
          </p>
        </div>
        {info.crcValid && (
          <span
            title="CRC-16 Valid"
            className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            CRC OK
          </span>
        )}
      </div>

      {displayAmount !== null && displayAmount > 0 && (
        <div className="mt-3 rounded-xl bg-slate-900 px-3 py-2 text-center text-white">
          <div className="text-[11px] uppercase tracking-wider text-slate-300">
            Nominal Pembayaran
          </div>
          <div className="text-xl font-extrabold tracking-tight">
            {formatRupiah(displayAmount)}
          </div>
        </div>
      )}

      <div className="mt-3 flex justify-center">
        {qrDataUrl ? (
          <img
            src={qrDataUrl}
            alt="QRIS Code"
            style={{ width: size, height: size }}
            className="rounded-xl border border-slate-200 bg-white p-1"
          />
        ) : (
          <div
            style={{ width: size, height: size }}
            className="flex items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-400"
          >
            QRIS belum tersedia
          </div>
        )}
      </div>

      {!compact && payload && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Disalin
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Salin Payload
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
          >
            <Download className="h-3.5 w-3.5" />
            Simpan PNG
          </button>
        </div>
      )}
    </div>
  );
};
