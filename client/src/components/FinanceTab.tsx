import React, { useMemo, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Banknote,
  BookOpen,
  Building2,
  ClipboardCheck,
  Download,
  Trash2,
  TrendingUp,
  Vault,
  Wallet,
  X,
} from 'lucide-react';
import { AppDatabase, CashMovementType } from '@shared/types';
import { buildFinanceSummary } from '@shared/reports';
import {
  downloadCsv,
  formatDateTime,
  formatRupiah,
  getLocalTzOffsetMinutes,
} from '../lib/format';
import { ModalPortal } from './ui/ModalPortal';
import { useToast } from './ui/ToastContext';

interface FinanceTabProps {
  db: AppDatabase;
  onAddCashMovement: (input: {
    type: CashMovementType;
    amount: number;
    description: string;
  }) => Promise<void>;
  onDeleteCashMovement: (id: string) => Promise<void>;
  onCloseShift: (input: {
    physicalCash: number;
    note?: string;
  }) => Promise<void>;
}

export const FinanceTab: React.FC<FinanceTabProps> = ({
  db,
  onAddCashMovement,
  onDeleteCashMovement,
  onCloseShift,
}) => {
  const { showToast } = useToast();
  const [range, setRange] = useState<'today' | '7d' | 'month' | 'all'>('today');
  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'drawer' | 'qris'>('all');

  // Cash movement modal
  const [cashModalType, setCashModalType] = useState<CashMovementType | null>(null);
  const [cashAmount, setCashAmount] = useState('');
  const [cashDesc, setCashDesc] = useState('');

  // Shift close modal
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [physicalCashInput, setPhysicalCashInput] = useState('');
  const [shiftNote, setShiftNote] = useState('');

  const finance = useMemo(
    () => buildFinanceSummary(db, range, getLocalTzOffsetMinutes()),
    [db, range]
  );

  const filteredLedger = useMemo(() => {
    return finance.ledger.filter((row) => {
      if (ledgerFilter === 'drawer') return row.affectsDrawer;
      if (ledgerFilter === 'qris') return row.kind === 'sale_qris';
      return true;
    });
  }, [finance.ledger, ledgerFilter]);

  const openCashModal = (type: CashMovementType) => {
    setCashModalType(type);
    setCashAmount('');
    setCashDesc(
      type === 'opening'
        ? 'Modal awal laci kasir'
        : type === 'cash_in'
        ? 'Tambah uang kembalian / kas masuk'
        : type === 'cash_out'
        ? 'Biaya operasional'
        : 'Setoran tunai ke bank'
    );
  };

  const handleSubmitCashMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cashModalType) return;
    const amt = Number(cashAmount.replace(/[^\d]/g, '')) || 0;
    if (amt <= 0) {
      showToast('Masukkan nominal lebih besar dari Rp 0', 'warning');
      return;
    }
    await onAddCashMovement({
      type: cashModalType,
      amount: amt,
      description: cashDesc,
    });
    showToast('Mutasi laci kasir dicatat', 'success');
    setCashModalType(null);
  };

  const handleOpenShiftClose = () => {
    setPhysicalCashInput(String(finance.currentDrawerBalance));
    setShiftNote('');
    setShiftModalOpen(true);
  };

  const handleCommitShiftClose = async (e: React.FormEvent) => {
    e.preventDefault();
    const physical = Number(physicalCashInput.replace(/[^\d]/g, '')) || 0;
    await onCloseShift({
      physicalCash: physical,
      note: shiftNote,
    });
    showToast('Rekonsiliasi tutup shift dicatat', 'success');
    setShiftModalOpen(false);
  };

  const handleExportLedgerCsv = () => {
    downloadCsv(
      `buku-kas-${range}-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Waktu', 'Jenis', 'Keterangan', 'Nominal', 'Masuk/Keluar Laci', 'Saldo Laci'],
      filteredLedger.map((r) => [
        formatDateTime(r.createdAt),
        r.label,
        r.description,
        r.amount,
        r.drawerDelta,
        r.runningDrawerBalance,
      ])
    );
    showToast('CSV Buku Kas diekspor', 'success');
  };

  const physicalNumeric = Number(physicalCashInput.replace(/[^\d]/g, '')) || 0;
  const shiftVariance = physicalNumeric - finance.currentDrawerBalance;

  return (
    <div className="space-y-4">
      {/* Header + Filter Range */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900 sm:text-lg">
            Keuangan & Laci Kasir Dinamis
          </h2>
          <p className="text-xs text-slate-500">
            Pantau uang tunai di mesin kasir secara real-time, laba rugi perdetail, & buku kas
          </p>
        </div>

        <div className="grid w-full grid-cols-4 rounded-2xl p-1 liquid-glass-pill sm:inline-flex sm:w-fit">
          {(
            [
              { id: 'today', label: 'Hari Ini' },
              { id: '7d', label: '7 Hari' },
              { id: 'month', label: 'Bulan Ini' },
              { id: 'all', label: 'Semua' },
            ] as const
          ).map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setRange(r.id)}
              className={`rounded-xl px-2.5 py-1.5 text-xs font-bold transition-all duration-200 ease-apple ${
                range === r.id
                  ? 'liquid-btn-primary text-white'
                  : 'text-slate-600 hover:bg-white/60'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live Cash Drawer Hero Card */}
      <div className="rounded-[26px] border border-emerald-300/40 bg-gradient-to-br from-emerald-700/95 via-emerald-600/95 to-teal-700/95 p-4 text-white shadow-glass-lg backdrop-blur-xl sm:p-5">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:flex-wrap sm:items-start">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-bold">
              <Vault className="h-3.5 w-3.5" />
              Saldo Tunai di Mesin Kasir (Berubah Dinamis)
            </div>
            <div className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">
              {formatRupiah(finance.currentDrawerBalance)}
            </div>
            <p className="mt-1 text-xs text-emerald-100">
              Otomatis bertambah saat pembayaran <strong>Tunai</strong>, dan terpisah dari saldo QRIS.
            </p>
          </div>

          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
            <button
              type="button"
              onClick={() => openCashModal('opening')}
              className="inline-flex items-center justify-center gap-1 rounded-xl bg-white/15 px-3 py-2 text-xs font-bold text-white backdrop-blur hover:bg-white/25"
            >
              <Wallet className="h-3.5 w-3.5" />
              Modal Awal
            </button>
            <button
              type="button"
              onClick={() => openCashModal('cash_in')}
              className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-white shadow hover:bg-emerald-400"
            >
              <ArrowDownCircle className="h-3.5 w-3.5" />
              + Kas Masuk
            </button>
            <button
              type="button"
              onClick={() => openCashModal('cash_out')}
              className="inline-flex items-center justify-center gap-1 rounded-xl bg-rose-500 px-3 py-2 text-xs font-bold text-white shadow hover:bg-rose-400"
            >
              <ArrowUpCircle className="h-3.5 w-3.5" />
              − Kas Keluar
            </button>
            <button
              type="button"
              onClick={() => openCashModal('deposit')}
              className="inline-flex items-center justify-center gap-1 rounded-xl bg-white/15 px-3 py-2 text-xs font-bold text-white hover:bg-white/25"
            >
              <Building2 className="h-3.5 w-3.5" />
              Setor Bank
            </button>
            <button
              type="button"
              onClick={handleOpenShiftClose}
              className="col-span-2 inline-flex items-center justify-center gap-1 rounded-xl bg-white px-3 py-2 text-xs font-extrabold text-emerald-800 shadow hover:bg-emerald-50"
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              Cek Fisik / Tutup Shift
            </button>
          </div>
        </div>

        {/* Drawer Composition Pills */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-white/15 pt-3 text-xs sm:grid-cols-5">
          <div className="col-span-2 sm:col-span-1">
            <div className="text-[10px] text-emerald-100">Modal Awal</div>
            <div className="font-bold">{formatRupiah(finance.drawerOpening)}</div>
          </div>
          <div>
            <div className="text-[10px] text-emerald-100">+ Jual Tunai</div>
            <div className="font-bold">{formatRupiah(finance.drawerCashSales)}</div>
          </div>
          <div>
            <div className="text-[10px] text-emerald-100">+ Kas Masuk</div>
            <div className="font-bold">{formatRupiah(finance.drawerCashIn)}</div>
          </div>
          <div>
            <div className="text-[10px] text-emerald-100">− Kas Keluar</div>
            <div className="font-bold text-rose-200">
              {formatRupiah(finance.drawerCashOut)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-emerald-100">− Setor Bank</div>
            <div className="font-bold text-amber-200">
              {formatRupiah(finance.drawerDeposits)}
            </div>
          </div>
        </div>
      </div>

      {/* Detailed P&L + Inventory Valuation */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="liquid-glass-card rounded-2xl p-4 lg:col-span-7">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
            <TrendingUp className="h-4 w-4 text-emerald-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Rincian Keuangan & Laba Rugi ({range === 'today' ? 'Hari Ini' : range === '7d' ? '7 Hari' : range === 'month' ? 'Bulan Ini' : 'Keseluruhan'})
            </h3>
          </div>

          <div className="mt-3 space-y-2 text-xs">
            <div className="flex justify-between text-slate-700">
              <span>Penjualan Kotor (Gross Sales)</span>
              <span className="font-bold">{formatRupiah(finance.grossSales)}</span>
            </div>
            <div className="flex justify-between text-rose-600">
              <span>(−) Total Diskon</span>
              <span className="font-semibold">−{formatRupiah(finance.totalDiscount)}</span>
            </div>
            <div className="flex justify-between border-t border-slate-100 pt-1.5 font-bold text-slate-900">
              <span>(=) Penjualan Bersih (Sebelum Pajak)</span>
              <span>{formatRupiah(finance.netSalesBeforeTax)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>(+) Pajak PPN Terkumpul</span>
              <span>{formatRupiah(finance.totalTax)}</span>
            </div>
            <div className="rounded-xl bg-slate-50 p-2.5 space-y-1">
              <div className="flex justify-between font-bold text-slate-900">
                <span>Total Penerimaan (Omzet + Pajak)</span>
                <span>{formatRupiah(finance.totalCollected)}</span>
              </div>
              <div className="flex justify-between text-[11px] text-emerald-700">
                <span>• Masuk Laci Tunai ({finance.cashTxCount} trx)</span>
                <span className="font-bold">{formatRupiah(finance.periodCashSales)}</span>
              </div>
              <div className="flex justify-between text-[11px] text-teal-700">
                <span>• Masuk QRIS / Rekening ({finance.qrisTxCount} trx)</span>
                <span className="font-bold">{formatRupiah(finance.periodQrisSales)}</span>
              </div>
            </div>

            <div className="flex justify-between text-slate-600 pt-1">
              <span>(−) Modal Barang Terjual (HPP / COGS)</span>
              <span className="font-semibold text-rose-600">
                −{formatRupiah(finance.totalCost)}
              </span>
            </div>
            <div className="flex justify-between border-t border-slate-100 pt-1.5 text-sm font-extrabold text-emerald-700">
              <span>(=) Laba Kotor (Margin {finance.grossMarginPct}%)</span>
              <span>{formatRupiah(finance.grossProfit)}</span>
            </div>
            <div className="flex justify-between text-rose-600">
              <span>(−) Pengeluaran Operasional (Kas Keluar)</span>
              <span className="font-semibold">
                −{formatRupiah(finance.operatingExpenses)}
              </span>
            </div>
            <div className="flex justify-between rounded-xl bg-emerald-50 px-3 py-2.5 text-sm font-extrabold text-emerald-900">
              <span>(=) Laba Bersih Operasional</span>
              <span>{formatRupiah(finance.netOperatingProfit)}</span>
            </div>
          </div>
        </div>

        {/* Inventory Valuation + Shift History */}
        <div className="space-y-4 lg:col-span-5">
          <div className="liquid-glass-card rounded-2xl p-4">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
              <Banknote className="h-4 w-4 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Valuasi Aset Stok Saat Ini
              </h3>
            </div>
            <div className="mt-3 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Nilai Modal Barang (HPP)</span>
                <span className="font-bold text-slate-900">
                  {formatRupiah(finance.inventoryCostValue)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Potensi Nilai Jual (Omzet)</span>
                <span className="font-bold text-emerald-700">
                  {formatRupiah(finance.inventoryRetailValue)}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-100 pt-2 font-extrabold text-teal-700">
                <span>Potensi Laba Kotor Stok</span>
                <span>{formatRupiah(finance.potentialInventoryProfit)}</span>
              </div>
            </div>
          </div>

          <div className="liquid-glass-card rounded-2xl p-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold text-slate-900">
                Riwayat Cek Fisik / Tutup Shift
              </h3>
              <span className="text-[11px] font-semibold text-slate-400">
                {db.shiftCloses.length} catatan
              </span>
            </div>
            {db.shiftCloses.length === 0 ? (
              <p className="py-5 text-center text-xs text-slate-400">
                Belum ada riwayat tutup shift. Klik "Cek Fisik / Tutup Shift" di atas.
              </p>
            ) : (
              <div className="mt-2.5 max-h-48 space-y-2 overflow-y-auto">
                {db.shiftCloses.slice(0, 10).map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900">
                        Fisik: {formatRupiah(s.physicalCash)}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {formatDateTime(s.createdAt)} • Sistem {formatRupiah(s.systemCash)}
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                        s.variance === 0
                          ? 'bg-emerald-100 text-emerald-700'
                          : s.variance > 0
                          ? 'bg-teal-100 text-teal-700'
                          : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      {s.variance === 0
                        ? 'Cocok'
                        : s.variance > 0
                        ? `+${formatRupiah(s.variance)}`
                        : formatRupiah(s.variance)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Chronological Cash Ledger */}
      <div className="liquid-glass-card overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-emerald-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Buku Kas & Arus Kas ({filteredLedger.length})
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-bold">
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'drawer', label: 'Laci Tunai' },
                  { id: 'qris', label: 'QRIS' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLedgerFilter(f.id)}
                  className={`rounded-md px-2.5 py-1 ${
                    ledgerFilter === f.id
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExportLedgerCsv}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5 text-emerald-600" />
              CSV
            </button>
          </div>
        </div>

        {filteredLedger.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-400">
            Belum ada arus kas pada rentang waktu ini.
          </p>
        ) : (
          <>
            <div className="divide-y divide-slate-100 md:hidden">
              {filteredLedger.map((row) => (
                <div key={row.id} className="space-y-1.5 p-3.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900">{row.label}</div>
                      <div className="text-[10px] text-slate-400">
                        {formatDateTime(row.createdAt)}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div
                        className={`font-extrabold ${
                          row.kind === 'sale_qris'
                            ? 'text-teal-700'
                            : row.drawerDelta >= 0
                            ? 'text-emerald-700'
                            : 'text-rose-600'
                        }`}
                      >
                        {row.kind === 'sale_qris'
                          ? `+${formatRupiah(row.amount)} (QRIS)`
                          : row.drawerDelta >= 0
                          ? `+${formatRupiah(row.drawerDelta)}`
                          : formatRupiah(row.drawerDelta)}
                      </div>
                      <div className="font-mono text-[10px] font-semibold text-slate-500">
                        Laci: {formatRupiah(row.runningDrawerBalance)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 flex-1 text-[11px] text-slate-600">
                      {row.description}
                    </p>
                    {row.cashMovementId && (
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteCashMovement(row.cashMovementId!);
                          showToast('Mutasi kas dihapus', 'info');
                        }}
                        className="shrink-0 rounded-lg border border-rose-200 p-1.5 text-rose-500 hover:bg-rose-50"
                        title="Hapus mutasi manual"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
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
                    <th className="px-4 py-2.5">Waktu & Jenis</th>
                    <th className="px-3 py-2.5">Keterangan</th>
                    <th className="px-3 py-2.5 text-right">Mutasi</th>
                    <th className="px-4 py-2.5 text-right">Saldo Laci Tunai</th>
                    <th className="px-3 py-2.5 text-right"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLedger.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5">
                        <div className="font-bold text-slate-900">{row.label}</div>
                        <div className="text-[10px] text-slate-400">
                          {formatDateTime(row.createdAt)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{row.description}</td>
                      <td
                        className={`px-3 py-2.5 text-right font-extrabold ${
                          row.kind === 'sale_qris'
                            ? 'text-teal-700'
                            : row.drawerDelta >= 0
                            ? 'text-emerald-700'
                            : 'text-rose-600'
                        }`}
                      >
                        {row.kind === 'sale_qris'
                          ? `+${formatRupiah(row.amount)} (QRIS)`
                          : row.drawerDelta >= 0
                          ? `+${formatRupiah(row.drawerDelta)}`
                          : formatRupiah(row.drawerDelta)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-800">
                        {formatRupiah(row.runningDrawerBalance)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {row.cashMovementId && (
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteCashMovement(row.cashMovementId!);
                              showToast('Mutasi kas dihapus', 'info');
                            }}
                            className="rounded-md p-1 text-rose-500 hover:bg-rose-50"
                            title="Hapus mutasi manual"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Cash Movement Modal */}
      {cashModalType && (
        <ModalPortal>
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/35 p-3 backdrop-blur-md">
          <form
            onSubmit={handleSubmitCashMovement}
            className="glass-modal-enter w-full max-w-sm space-y-3 rounded-[26px] p-5 liquid-glass-modal"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold text-slate-900">
                {cashModalType === 'opening'
                  ? 'Atur / Tambah Modal Awal Laci'
                  : cashModalType === 'cash_in'
                  ? 'Catat Kas Masuk'
                  : cashModalType === 'cash_out'
                  ? 'Catat Kas Keluar / Biaya'
                  : 'Setor Tunai ke Bank'}
              </h3>
              <button
                type="button"
                onClick={() => setCashModalType(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-600">Nominal (Rp)</label>
              <input
                required
                type="text"
                inputMode="numeric"
                value={cashAmount ? Number(cashAmount).toLocaleString('id-ID') : ''}
                onChange={(e) => setCashAmount(e.target.value.replace(/[^\d]/g, ''))}
                placeholder="100.000"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-lg font-extrabold text-slate-900"
              />
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {[50000, 100000, 200000, 500000].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setCashAmount(String(v))}
                  className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                >
                  {v / 1000}rb
                </button>
              ))}
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-600">Keterangan</label>
              <input
                required
                type="text"
                value={cashDesc}
                onChange={(e) => setCashDesc(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <button
              type="submit"
              className="min-h-[42px] w-full rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700"
            >
              Simpan ke Laci Kasir
            </button>
          </form>
        </div>
        </ModalPortal>
      )}

      {/* Shift Close / Physical Cash Check Modal */}
      {shiftModalOpen && (
        <ModalPortal>
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/35 p-3 backdrop-blur-md">
          <form
            onSubmit={handleCommitShiftClose}
            className="glass-modal-enter w-full max-w-sm space-y-3 rounded-[26px] p-5 liquid-glass-modal"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold text-slate-900">
                Cek Fisik Laci / Tutup Shift
              </h3>
              <button
                type="button"
                onClick={() => setShiftModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 p-3 text-xs">
              <div className="text-slate-500">Saldo Tunai Menurut Sistem:</div>
              <div className="text-lg font-extrabold text-slate-900">
                {formatRupiah(finance.currentDrawerBalance)}
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-600">
                Uang Fisik Terhitung di Laci (Rp)
              </label>
              <input
                required
                type="text"
                inputMode="numeric"
                value={
                  physicalCashInput
                    ? Number(physicalCashInput).toLocaleString('id-ID')
                    : ''
                }
                onChange={(e) =>
                  setPhysicalCashInput(e.target.value.replace(/[^\d]/g, ''))
                }
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-lg font-extrabold text-slate-900"
              />
            </div>

            <div
              className={`rounded-xl p-3 text-center text-xs ${
                shiftVariance === 0
                  ? 'bg-emerald-50 text-emerald-800'
                  : shiftVariance > 0
                  ? 'bg-teal-50 text-teal-800'
                  : 'bg-rose-50 text-rose-800'
              }`}
            >
              <div>Selisih Laci</div>
              <div className="text-lg font-extrabold">
                {shiftVariance === 0
                  ? 'Rp 0 (Cocok!)'
                  : shiftVariance > 0
                  ? `+${formatRupiah(shiftVariance)} (Lebih)`
                  : `${formatRupiah(shiftVariance)} (Kurang)`}
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-600">
                Catatan Shift (Opsional)
              </label>
              <input
                type="text"
                value={shiftNote}
                onChange={(e) => setShiftNote(e.target.value)}
                placeholder="Shift pagi / malam..."
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <button
              type="submit"
              className="min-h-[42px] w-full rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700"
            >
              Simpan Rekonsiliasi Shift
            </button>
          </form>
        </div>
        </ModalPortal>
      )}
    </div>
  );
};
