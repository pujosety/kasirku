import React, { useState } from 'react';
import { Check, CheckCircle2, Copy, Printer, X } from 'lucide-react';
import { StoreSettings, Transaction } from '@shared/types';
import { formatDateTime, formatRupiah, triggerPrint } from '../lib/format';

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
  const [copiedWa, setCopiedWa] = useState(false);

  if (!transaction) return null;

  const buildReceiptText = (tx: Transaction) => {
    const lines = [
      `*${settings.storeName}*`,
      settings.storeAddress,
      settings.storePhone,
      '--------------------------------',
      `No: ${tx.invoiceNo}`,
      `Tgl: ${formatDateTime(tx.createdAt)}`,
      `Kasir: ${tx.cashierName}`,
      ...(tx.customerName ? [`Pelanggan: ${tx.customerName}`] : []),
      `Metode: ${tx.paymentMethod.toUpperCase()}`,
      '--------------------------------',
      ...tx.items.map(
        (i) =>
          `${i.name}\n  ${i.qty} x ${formatRupiah(i.price)} = ${formatRupiah(i.subtotal)}`
      ),
      '--------------------------------',
      `Subtotal: ${formatRupiah(tx.subtotal)}`,
    ];
    if (tx.discount > 0) lines.push(`Diskon: -${formatRupiah(tx.discount)}`);
    if (tx.taxAmount > 0) lines.push(`Pajak (${tx.taxRate}%): ${formatRupiah(tx.taxAmount)}`);
    lines.push(`*TOTAL: ${formatRupiah(tx.total)}*`);
    lines.push(`Bayar: ${formatRupiah(tx.amountPaid)}`);
    if (tx.paymentMethod === 'cash') {
      lines.push(`Kembali: ${formatRupiah(tx.changeAmount)}`);
    }
    if (tx.status === 'voided') {
      lines.push(`STATUS: VOID (${tx.voidReason || 'Dibatalkan'})`);
    }
    lines.push('--------------------------------');
    lines.push(settings.receiptFooter);
    return lines.filter(Boolean).join('\n');
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(buildReceiptText(transaction));
      setCopiedWa(true);
      setTimeout(() => setCopiedWa(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3">
      <div className="max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
        <div className="flex justify-end no-print">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="text-center">
          <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 no-print">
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

        <div className="mt-4 grid grid-cols-2 gap-2 no-print">
          <button
            type="button"
            onClick={triggerPrint}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-4 w-4" />
            Cetak Struk
          </button>
          <button
            type="button"
            onClick={handleCopyText}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 py-2.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
          >
            {copiedWa ? (
              <>
                <Check className="h-4 w-4" />
                Tersalin
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" />
                Salin Teks WA
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="col-span-2 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
          >
            {primaryButtonLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
