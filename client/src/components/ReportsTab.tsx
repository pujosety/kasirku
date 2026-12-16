import React, { useMemo, useState } from 'react';
import {
  Ban,
  Calendar,
  Download,
  FileSpreadsheet,
  Printer,
  Receipt,
  Search,
  ShoppingCart,
} from 'lucide-react';
import { AppDatabase, Transaction } from '@shared/types';
import { buildDailyReport, buildMonthlyReport } from '@shared/reports';
import {
  downloadCsv,
  formatDateTime,
  formatRupiah,
  getCurrentMonthValue,
  getLocalTzOffsetMinutes,
  getTodayInputValue,
  triggerPrint,
} from '../lib/format';
import { ReceiptModal } from './ReceiptModal';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { useToast } from './ui/ToastContext';

interface ReportsTabProps {
  db: AppDatabase;
  onVoidTransaction: (txId: string, reason?: string) => Promise<void>;
  onOpenCashier?: () => void;
}

function getYesterdayInputValue(): string {
  const d = new Date(Date.now() - 86_400_000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const ReportsTab: React.FC<ReportsTabProps> = ({
  db,
  onVoidTransaction,
  onOpenCashier,
}) => {
  const { showToast } = useToast();
  const [mode, setMode] = useState<'daily' | 'monthly'>('daily');
  const [selectedDate, setSelectedDate] = useState(getTodayInputValue());
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthValue());
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [previewTx, setPreviewTx] = useState<Transaction | null>(null);
  const [voidTarget, setVoidTarget] = useState<Transaction | null>(null);

  const tz = getLocalTzOffsetMinutes();

  const daily = useMemo(
    () => buildDailyReport(db, selectedDate, tz),
    [db, selectedDate, tz]
  );

  const monthly = useMemo(
    () => buildMonthlyReport(db, selectedMonth, tz),
    [db, selectedMonth, tz]
  );

  const filteredDailyTx = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    if (!q) return daily.transactions;
    return daily.transactions.filter(
      (tx) =>
        tx.invoiceNo.toLowerCase().includes(q) ||
        (tx.note || '').toLowerCase().includes(q) ||
        tx.items.some((i) => i.name.toLowerCase().includes(q))
    );
  }, [daily.transactions, invoiceSearch]);

  const handleExportCsv = () => {
    if (mode === 'daily') {
      downloadCsv(
        `laporan-harian-${daily.date}.csv`,
        ['No Invoice', 'Waktu', 'Metode', 'Kasir', 'Subtotal', 'Diskon', 'Pajak', 'Total', 'Status'],
        daily.transactions.map((t) => [
          t.invoiceNo,
          formatDateTime(t.createdAt),
          t.paymentMethod.toUpperCase(),
          t.cashierName,
          t.subtotal,
          t.discount,
          t.taxAmount,
          t.total,
          t.status,
        ])
      );
      showToast('CSV Laporan Harian diekspor', 'success');
    } else {
      downloadCsv(
        `laporan-bulanan-${monthly.month}.csv`,
        ['Tanggal', 'Jumlah Transaksi', 'Tunai (Cash)', 'QRIS Dinamis', 'Omzet Bersih', 'Laba Kotor'],
        monthly.dailyBreakdown.map((d) => [
          d.date,
          d.transactionCount,
          d.cashTotal,
          d.qrisTotal,
          d.netSales,
          d.grossProfit,
        ])
      );
      showToast('CSV Laporan Bulanan diekspor', 'success');
    }
  };

  const active = mode === 'daily' ? daily : monthly;
  const todayStr = getTodayInputValue();
  const yesterdayStr = getYesterdayInputValue();

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:flex-wrap sm:items-center no-print">
        <div className="grid w-full grid-cols-2 rounded-2xl p-1 liquid-glass-pill sm:inline-flex sm:w-fit">
          <button
            type="button"
            onClick={() => setMode('daily')}
            className={`rounded-xl px-3.5 py-1.5 text-center text-xs font-bold transition-all duration-200 ease-apple ${
              mode === 'daily'
                ? 'liquid-btn-primary text-white'
                : 'text-slate-600 hover:bg-white/60'
            }`}
          >
            Laporan Harian
          </button>
          <button
            type="button"
            onClick={() => setMode('monthly')}
            className={`rounded-xl px-3.5 py-1.5 text-center text-xs font-bold transition-all duration-200 ease-apple ${
              mode === 'monthly'
                ? 'liquid-btn-primary text-white'
                : 'text-slate-600 hover:bg-white/60'
            }`}
          >
            Laporan Bulanan
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
          {mode === 'daily' && (
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setSelectedDate(todayStr)}
                className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold ${
                  selectedDate === todayStr
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(yesterdayStr)}
                className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold ${
                  selectedDate === yesterdayStr
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                Kemarin
              </button>
            </div>
          )}

          <div className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 liquid-glass-pill">
            <Calendar className="h-4 w-4 text-slate-400" />
            {mode === 'daily' ? (
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none"
              />
            ) : (
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none"
              />
            )}
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 liquid-glass-pill transition hover:bg-white/90"
          >
            <Download className="h-4 w-4 text-emerald-600" />
            CSV
          </button>
          <button
            type="button"
            onClick={triggerPrint}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900/90 px-3 py-2 text-xs font-bold text-white shadow-glass-sm backdrop-blur transition hover:bg-slate-800"
          >
            <Printer className="h-4 w-4" />
            Cetak
          </button>
        </div>
      </div>

      {/* Report Summary Grid */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="liquid-glass-card col-span-2 rounded-2xl p-4 lg:col-span-1">
          <div className="text-[11px] font-semibold text-slate-500">Omzet Bersih</div>
          <div className="mt-1 text-lg font-extrabold text-slate-900">
            {formatRupiah(active.netSales)}
          </div>
          <div className="text-[11px] text-slate-400">
            {active.transactionCount} transaksi ({active.itemsSold} item)
          </div>
        </div>

        <div className="liquid-glass-card rounded-2xl p-4">
          <div className="text-[11px] font-semibold text-slate-500">Laba Kotor</div>
          <div className="mt-1 text-lg font-extrabold text-emerald-700">
            {formatRupiah(active.grossProfit)}
          </div>
          <div className="text-[11px] text-slate-400">
            HPP: {formatRupiah(active.totalCost)}
          </div>
        </div>

        <div className="liquid-glass-card rounded-2xl !border-emerald-200/80 !bg-emerald-50/55 p-4">
          <div className="text-[11px] font-semibold text-emerald-700">Setoran Tunai (Cash)</div>
          <div className="mt-1 text-lg font-extrabold text-emerald-900">
            {formatRupiah(active.cashTotal)}
          </div>
          <div className="text-[11px] text-emerald-700">{active.cashCount} transaksi</div>
        </div>

        <div className="liquid-glass-card rounded-2xl !border-teal-200/80 !bg-teal-50/55 p-4">
          <div className="text-[11px] font-semibold text-teal-700">Penerimaan QRIS</div>
          <div className="mt-1 text-lg font-extrabold text-teal-900">
            {formatRupiah(active.qrisTotal)}
          </div>
          <div className="text-[11px] text-teal-700">{active.qrisCount} transaksi</div>
        </div>

        <div className="liquid-glass-card rounded-2xl p-4">
          <div className="text-[11px] font-semibold text-slate-500">Diskon / Void</div>
          <div className="mt-1 text-lg font-extrabold text-slate-800">
            {formatRupiah(active.totalDiscount)}
          </div>
          <div className="text-[11px] text-rose-600">
            {active.voidedCount} transaksi dibatalkan
          </div>
        </div>
      </div>

      {/* Detailed Table */}
      <div className="liquid-glass-card overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            <h3 className="text-sm font-bold text-slate-900">
              {mode === 'daily'
                ? `Rincian Transaksi Tanggal ${daily.date}`
                : `Rekapitulasi Harian Bulan ${monthly.month}`}
            </h3>
          </div>
          {mode === 'daily' && daily.transactions.length > 0 && (
            <div className="relative w-full sm:w-60 no-print">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={invoiceSearch}
                onChange={(e) => setInvoiceSearch(e.target.value)}
                placeholder="Cari no. nota / produk..."
                className="w-full rounded-lg border border-slate-200 py-1.5 pl-8 pr-2.5 text-xs focus:border-emerald-500 focus:outline-none"
              />
            </div>
          )}
        </div>

        {mode === 'daily' ? (
          filteredDailyTx.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-xs text-slate-400">
                Tidak ada transaksi pada tanggal {daily.date}.
              </p>
              {onOpenCashier && !invoiceSearch && (
                <button
                  type="button"
                  onClick={onOpenCashier}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
                >
                  <ShoppingCart className="h-3.5 w-3.5" />
                  Buka Kasir Sekarang
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="divide-y divide-slate-100 md:hidden">
                {filteredDailyTx.map((tx) => (
                  <div
                    key={tx.id}
                    className={`space-y-2 p-3.5 text-xs ${
                      tx.status === 'voided' ? 'bg-rose-50/40 opacity-65' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-bold text-slate-900">
                            {tx.invoiceNo}
                          </span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                              tx.paymentMethod === 'qris'
                                ? 'bg-teal-50 text-teal-700'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {tx.paymentMethod.toUpperCase()}
                          </span>
                          {tx.status === 'voided' && (
                            <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                              VOID
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500">
                          {formatDateTime(tx.createdAt)} • {tx.cashierName}
                        </div>
                      </div>
                      <div className="shrink-0 text-right font-extrabold text-slate-900">
                        {formatRupiah(tx.total)}
                      </div>
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-600">
                      {tx.items.map((i) => `${i.name} (${i.qty})`).join(', ')}
                    </p>
                    <div className="flex gap-2 no-print">
                      <button
                        type="button"
                        onClick={() => setPreviewTx(tx)}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 py-1.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                      >
                        <Receipt className="h-3.5 w-3.5" />
                        Lihat Struk
                      </button>
                      {tx.status === 'completed' && (
                        <button
                          type="button"
                          onClick={() => setVoidTarget(tx)}
                          className="inline-flex items-center justify-center gap-1 rounded-xl border border-rose-200 px-3 py-1.5 text-[11px] font-bold text-rose-600 hover:bg-rose-50"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Void
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-100 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Invoice & Waktu</th>
                      <th className="px-3 py-2.5">Item</th>
                      <th className="px-3 py-2.5">Metode</th>
                      <th className="px-3 py-2.5 text-right">Total</th>
                      <th className="px-4 py-2.5 text-right no-print">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredDailyTx.map((tx) => (
                      <tr
                        key={tx.id}
                        className={tx.status === 'voided' ? 'bg-rose-50/40 opacity-60' : ''}
                      >
                        <td className="px-4 py-2.5">
                          <div className="font-mono font-bold text-slate-900">
                            {tx.invoiceNo}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {formatDateTime(tx.createdAt)} • {tx.cashierName}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">
                          {tx.items.map((i) => `${i.name} (${i.qty})`).join(', ')}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                              tx.paymentMethod === 'qris'
                                ? 'bg-teal-50 text-teal-700'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {tx.paymentMethod.toUpperCase()}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold text-slate-900">
                          {formatRupiah(tx.total)}
                          {tx.status === 'voided' && (
                            <div className="text-[10px] font-bold text-rose-600">VOID</div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right no-print">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPreviewTx(tx)}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                            >
                              <Receipt className="h-3 w-3" />
                              Struk
                            </button>
                            {tx.status === 'completed' && (
                              <button
                                type="button"
                                onClick={() => setVoidTarget(tx)}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                              >
                                <Ban className="h-3 w-3" />
                                Void
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )
        ) : monthly.dailyBreakdown.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-400">
            Belum ada transaksi pada bulan {monthly.month}.
          </p>
        ) : (
          <>
            <div className="divide-y divide-slate-100 md:hidden">
              {monthly.dailyBreakdown.map((row) => (
                <div key={row.date} className="space-y-1.5 p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-slate-900">{row.date}</span>
                      <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                        {row.transactionCount} trx
                      </span>
                    </div>
                    <div className="font-extrabold text-slate-900">
                      {formatRupiah(row.netSales)}
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 px-2.5 py-2 text-[11px]">
                    <div>
                      <div className="text-[10px] text-slate-400">Tunai</div>
                      <div className="font-bold text-emerald-700">
                        {formatRupiah(row.cashTotal)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">QRIS</div>
                      <div className="font-bold text-teal-700">
                        {formatRupiah(row.qrisTotal)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] text-slate-400">Laba Kotor</div>
                      <div className="font-bold text-emerald-700">
                        {formatRupiah(row.grossProfit)}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Tanggal</th>
                    <th className="px-3 py-2.5 text-center">Transaksi</th>
                    <th className="px-3 py-2.5 text-right">Tunai (Cash)</th>
                    <th className="px-3 py-2.5 text-right">QRIS</th>
                    <th className="px-3 py-2.5 text-right">Omzet Bersih</th>
                    <th className="px-4 py-2.5 text-right">Laba Kotor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthly.dailyBreakdown.map((row) => (
                    <tr key={row.date}>
                      <td className="px-4 py-2.5 font-mono font-bold text-slate-800">
                        {row.date}
                      </td>
                      <td className="px-3 py-2.5 text-center">{row.transactionCount}</td>
                      <td className="px-3 py-2.5 text-right font-semibold text-emerald-700">
                        {formatRupiah(row.cashTotal)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-teal-700">
                        {formatRupiah(row.qrisTotal)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-slate-900">
                        {formatRupiah(row.netSales)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold text-emerald-700">
                        {formatRupiah(row.grossProfit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <ReceiptModal
        transaction={previewTx}
        settings={db.settings}
        onClose={() => setPreviewTx(null)}
        primaryButtonLabel="Tutup Struk"
      />

      <ConfirmDialog
        open={Boolean(voidTarget)}
        title={`Batalkan (Void) ${voidTarget?.invoiceNo ?? ''}?`}
        description="Transaksi akan ditandai VOID dan stok item yang terkait akan otomatis dikembalikan."
        confirmLabel="Void Transaksi"
        withReasonInput
        defaultReason="Dibatalkan kasir"
        reasonPlaceholder="Masukkan alasan pembatalan..."
        onCancel={() => setVoidTarget(null)}
        onConfirm={async (reason) => {
          if (voidTarget) {
            await onVoidTransaction(voidTarget.id, reason);
            showToast(`${voidTarget.invoiceNo} berhasil di-Void`, 'info');
          }
          setVoidTarget(null);
        }}
      />
    </div>
  );
};
