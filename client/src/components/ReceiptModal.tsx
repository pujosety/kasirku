import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, CheckCircle2, Copy, Download, Printer, Share2, X } from 'lucide-react';
import { StoreSettings, Transaction } from '@shared/types';
import {
  downloadDataUrl,
  formatDateTime,
  formatRupiah,
  printIsolatedReceipt,
  shareImageDataUrl,
} from '../lib/format';
import {
  buildReceiptPrintHtml,
  buildReceiptText,
  generateReceiptPngDataUrl,
} from '../lib/receipt';
import { useToast } from './ui/ToastContext';

interface ReceiptModalProps {
  transaction: Transaction | null;
  settings: StoreSettings;
  onClose: () => void;
  primaryButtonLabel?: string;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  transaction,
  settings,
  onClose,
  primaryButtonLabel = 'Tutup',
}) => {
  const { showToast } = useToast();
  const [copiedWa, setCopiedWa] = useState(false);

  const generatedPng = useMemo(() => {
    if (!transaction || typeof document === 'undefined') return '';
    return generateReceiptPngDataUrl(transaction, settings);
  }, [transaction, settings]);

  if (!transaction) return null;

  const receiptText = buildReceiptText(transaction, settings);

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(receiptText);
      setCopiedWa(true);
      setTimeout(() => setCopiedWa(false), 1800);
      showToast('Teks struk disalin ke clipboard', 'success');
    } catch {
      showToast('Gagal menyalin ke clipboard', 'warning');
    }
  };

  const handlePrintThermal = () => {
    const html = buildReceiptPrintHtml(transaction, settings);
    printIsolatedReceipt(html, `KasirKu_${transaction.invoiceNo}`);
  };

  const handleDownloadPng = () => {
    const url = generatedPng || generateReceiptPngDataUrl(transaction, settings);
    if (!url) {
      showToast('Gagal membuat gambar struk', 'error');
      return;
    }
    downloadDataUrl(`struk-${transaction.invoiceNo}.png`, url, 'image/png');
    showToast('Gambar struk PNG dibuat', 'success');
  };

  const handleShareImage = async () => {
    const url = generatedPng || generateReceiptPngDataUrl(transaction, settings);
    if (!url) {
      showToast('Gagal membuat gambar struk', 'error');
      return;
    }
    const res = await shareImageDataUrl(
      `struk-${transaction.invoiceNo}.png`,
      url,
      receiptText
    );
    if (res === 'downloaded') {
      showToast('Gambar struk PNG diunduh (Share tidak tersedia di browser)', 'info');
    }
  };

  const printSheet =
    typeof document !== 'undefined'
      ? createPortal(
          <div id="kasirku-receipt-print" className="receipt-print-only">
            <div style={{ textAlign: 'center', marginBottom: 8 }}>
              <div style={{ fontSize: 15, fontWeight: 800, textTransform: 'uppercase' }}>
                {settings.storeName}
              </div>
              {settings.storeAddress && (
                <div style={{ fontSize: 11 }}>{settings.storeAddress}</div>
              )}
              {settings.storePhone && (
                <div style={{ fontSize: 11 }}>{settings.storePhone}</div>
              )}
            </div>

            <div style={{ borderTop: '1px dashed #666', borderBottom: '1px dashed #666', padding: '6px 0', marginBottom: 8, fontSize: 11 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>No: {transaction.invoiceNo}</span>
                <span>{transaction.paymentMethod.toUpperCase()}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>{formatDateTime(transaction.createdAt)}</span>
                <span>Kasir: {transaction.cashierName}</span>
              </div>
              {transaction.customerName && <div>Pelanggan: {transaction.customerName}</div>}
              {transaction.note && <div>Catatan: {transaction.note}</div>}
              {transaction.status === 'voided' && (
                <div style={{ marginTop: 4, fontWeight: 800, textAlign: 'center' }}>
                  TRANSAKSI VOID / DIBATALKAN
                </div>
              )}
            </div>

            <div style={{ fontSize: 12 }}>
              {transaction.items.map((it, idx) => (
                <div key={idx} style={{ marginBottom: 4 }}>
                  <div style={{ fontWeight: 700 }}>{it.name}</div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                    <span>
                      {it.qty} x {formatRupiah(it.price)}
                    </span>
                    <span>{formatRupiah(it.subtotal)}</span>
                  </div>
                </div>
              ))}
            </div>

            <div style={{ borderTop: '1px dashed #666', borderBottom: '1px dashed #666', padding: '6px 0', margin: '8px 0', fontSize: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Subtotal</span>
                <span>{formatRupiah(transaction.subtotal)}</span>
              </div>
              {transaction.discount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Diskon</span>
                  <span>-{formatRupiah(transaction.discount)}</span>
                </div>
              )}
              {transaction.taxAmount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Pajak ({transaction.taxRate}%)</span>
                  <span>{formatRupiah(transaction.taxAmount)}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: 14, marginTop: 4 }}>
                <span>TOTAL</span>
                <span>{formatRupiah(transaction.total)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Bayar ({transaction.paymentMethod.toUpperCase()})</span>
                <span>{formatRupiah(transaction.amountPaid)}</span>
              </div>
              {transaction.paymentMethod === 'cash' && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Kembali</span>
                  <span>{formatRupiah(transaction.changeAmount)}</span>
                </div>
              )}
            </div>

            <div style={{ textAlign: 'center', fontSize: 11 }}>{settings.receiptFooter}</div>
          </div>,
          document.body
        )
      : null;

  const modalOverlay = (
      <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/35 p-3 backdrop-blur-md no-print">
        <div className="glass-modal-enter max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-[28px] p-5 liquid-glass-modal">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="text-center">
            <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-extrabold uppercase text-slate-900">
              {settings.storeName}
            </h3>
            <p className="text-[11px] text-slate-500">{settings.storeAddress}</p>
            <p className="text-[11px] text-slate-500">{settings.storePhone}</p>
          </div>

          <div className="my-3 border-y border-dashed border-slate-300 py-2 font-mono text-[11px] text-slate-700">
            <div className="flex justify-between">
              <span>No: {transaction.invoiceNo}</span>
              <span>{transaction.paymentMethod.toUpperCase()}</span>
            </div>
            <div className="flex justify-between">
              <span>{formatDateTime(transaction.createdAt)}</span>
              <span>Kasir: {transaction.cashierName}</span>
            </div>
            {transaction.customerName && (
              <div>Pelanggan: {transaction.customerName}</div>
            )}
            {transaction.note && <div>Catatan: {transaction.note}</div>}
            {transaction.status === 'voided' && (
              <div className="mt-1 rounded bg-rose-100 px-2 py-0.5 text-center font-bold text-rose-700">
                TRANSAKSI VOID / DIBATALKAN
              </div>
            )}
          </div>

          <div className="space-y-1.5 font-mono text-xs">
            {transaction.items.map((it, idx) => (
              <div key={idx}>
                <div className="font-semibold text-slate-900">{it.name}</div>
                <div className="flex justify-between text-[11px] text-slate-600">
                  <span>
                    {it.qty} × {formatRupiah(it.price)}
                  </span>
                  <span>{formatRupiah(it.subtotal)}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="my-3 space-y-1 border-t border-dashed border-slate-300 pt-2 font-mono text-xs">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{formatRupiah(transaction.subtotal)}</span>
            </div>
            {transaction.discount > 0 && (
              <div className="flex justify-between">
                <span>Diskon</span>
                <span>-{formatRupiah(transaction.discount)}</span>
              </div>
            )}
            {transaction.taxAmount > 0 && (
              <div className="flex justify-between">
                <span>Pajak ({transaction.taxRate}%)</span>
                <span>{formatRupiah(transaction.taxAmount)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm font-bold text-slate-900">
              <span>TOTAL</span>
              <span>{formatRupiah(transaction.total)}</span>
            </div>
            <div className="flex justify-between">
              <span>Bayar ({transaction.paymentMethod.toUpperCase()})</span>
              <span>{formatRupiah(transaction.amountPaid)}</span>
            </div>
            {transaction.paymentMethod === 'cash' && (
              <div className="flex justify-between">
                <span>Kembali</span>
                <span>{formatRupiah(transaction.changeAmount)}</span>
              </div>
            )}
          </div>

          <p className="text-center text-[11px] text-slate-500">
            {settings.receiptFooter}
          </p>

          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handlePrintThermal}
              className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-4 w-4 text-emerald-600" />
              Cetak / PDF
            </button>
            <button
              type="button"
              onClick={handleDownloadPng}
              className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-4 w-4 text-emerald-600" />
              Unduh PNG
            </button>
            <button
              type="button"
              onClick={handleShareImage}
              className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
            >
              <Share2 className="h-4 w-4" />
              Bagikan PNG
            </button>
            <button
              type="button"
              onClick={handleCopyText}
              className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              {copiedWa ? (
                <>
                  <Check className="h-4 w-4 text-emerald-600" />
                  Tersalin
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  Salin Teks
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="col-span-2 min-h-[42px] rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
            >
              {primaryButtonLabel}
            </button>
          </div>
        </div>
      </div>
  );

  return (
    <>
      {printSheet}
      {typeof document !== 'undefined' ? createPortal(modalOverlay, document.body) : modalOverlay}
    </>
  );
};
