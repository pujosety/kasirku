import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  CreditCard,
  DollarSign,
  FileText,
  ShoppingCart,
  TrendingUp,
  Vault,
} from 'lucide-react';
import { AppDatabase } from '@shared/types';
import { buildAnalytics } from '@shared/reports';
import { formatRupiah, getLocalTzOffsetMinutes } from '../lib/format';

interface AnalyticsTabProps {
  db: AppDatabase;
  drawerBalance?: number;
  onOpenCashier?: () => void;
  onOpenSales?: () => void;
  onOpenFinance?: () => void;
  onOpenRestock?: () => void;
}

export const AnalyticsTab: React.FC<AnalyticsTabProps> = ({
  db,
  drawerBalance = 0,
  onOpenCashier,
  onOpenSales,
  onOpenFinance,
  onOpenRestock,
}) => {
  const [range, setRange] = useState<'today' | '7d' | '30d'>('7d');
  const [topSortBy, setTopSortBy] = useState<'revenue' | 'qty'>('qty');
  const [selectedTrendLabel, setSelectedTrendLabel] = useState<string | null>(null);

  const analytics = useMemo(
    () => buildAnalytics(db, range, getLocalTzOffsetMinutes()),
    [db, range]
  );

  const sortedTopProducts = useMemo(() => {
    return [...analytics.topProducts].sort((a, b) =>
      topSortBy === 'qty' ? b.qty - a.qty : b.revenue - a.revenue
    );
  }, [analytics.topProducts, topSortBy]);

  const maxTopMetric = Math.max(
    1,
    ...sortedTopProducts.map((p) => (topSortBy === 'qty' ? p.qty : p.revenue))
  );

  const maxTrendRevenue = Math.max(
    1,
    ...analytics.trend.map((t) => t.revenue)
  );

  const totalPayRevenue = analytics.cashRevenue + analytics.qrisRevenue;
  const cashPct =
    totalPayRevenue > 0
      ? Math.round((analytics.cashRevenue / totalPayRevenue) * 100)
      : 0;
  const qrisPct = totalPayRevenue > 0 ? 100 - cashPct : 0;

  // SVG Donut ring geometry
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const cashDash = (cashPct / 100) * circumference;
  const qrisDash = (qrisPct / 100) * circumference;

  const activeTrendPoint = useMemo(() => {
    if (selectedTrendLabel) {
      const found = analytics.trend.find((t) => t.label === selectedTrendLabel);
      if (found) return found;
    }
    const nonZero = [...analytics.trend].reverse().find((t) => t.revenue > 0);
    return nonZero || analytics.trend[analytics.trend.length - 1] || null;
  }, [analytics.trend, selectedTrendLabel]);

  return (
    <div className="space-y-4">
      {/* Header & Range Switch */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900 sm:text-lg">
            Ringkasan & Statistik Bisnis
          </h2>
          <p className="text-xs text-slate-500">
            Pantau omzet, laba kotor, metode pembayaran, & produk terlaris sebelum berjualan
          </p>
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
          {(
            [
              { id: 'today', label: 'Hari Ini' },
              { id: '7d', label: '7 Hari' },
              { id: '30d', label: '30 Hari' },
            ] as const
          ).map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => {
                setRange(r.id);
                setSelectedTrendLabel(null);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                range === r.id
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* Quick Flow Shortcuts */}
      {(onOpenCashier || onOpenSales || onOpenFinance) && (
        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-0.5">
          {onOpenCashier && (
            <button
              type="button"
              onClick={onOpenCashier}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.98]"
            >
              <ShoppingCart className="h-3.5 w-3.5" />
              Buka Kasir
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
          {onOpenSales && (
            <button
              type="button"
              onClick={onOpenSales}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-sm transition hover:bg-slate-50"
            >
              <FileText className="h-3.5 w-3.5 text-emerald-600" />
              Harian & Bulanan
            </button>
          )}
          {onOpenFinance && (
            <button
              type="button"
              onClick={onOpenFinance}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 shadow-sm transition hover:bg-emerald-100"
            >
              <Vault className="h-3.5 w-3.5 text-emerald-600" />
              Laci Tunai: {formatRupiah(drawerBalance)}
            </button>
          )}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Total Omzet</span>
            <DollarSign className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-xl font-extrabold text-slate-900">
            {formatRupiah(analytics.totalRevenue)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {analytics.itemsSold} item terjual
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Laba Kotor</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-xl font-extrabold text-emerald-700">
            {formatRupiah(analytics.totalProfit)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            Margin{' '}
            {analytics.totalRevenue > 0
              ? Math.round((analytics.totalProfit / analytics.totalRevenue) * 100)
              : 0}
            %
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Total Transaksi</span>
            <ShoppingCart className="h-4 w-4 text-teal-600" />
          </div>
          <div className="mt-1.5 text-xl font-extrabold text-slate-900">
            {analytics.totalTransactions}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            Tunai {analytics.cashCount} • QRIS {analytics.qrisCount}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Rata-rata Struk</span>
            <BarChart3 className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-xl font-extrabold text-slate-900">
            {formatRupiah(analytics.averageOrderValue)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">Per transaksi sukses</div>
        </div>
      </div>

      {/* Interactive Trend & SVG Donut */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Grafik Tren Pendapatan ({range === 'today' ? 'Per Jam' : 'Harian'})
              </h3>
              <p className="text-[11px] text-slate-400">
                Tap atau arahkan ke batang grafik untuk melihat detail
              </p>
            </div>
            {activeTrendPoint && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs">
                <span className="font-bold text-emerald-900">
                  {activeTrendPoint.label}:
                </span>{' '}
                <strong className="text-emerald-700">
                  {formatRupiah(activeTrendPoint.revenue)}
                </strong>{' '}
                <span className="text-emerald-700">
                  ({activeTrendPoint.count} trx • Laba {formatRupiah(activeTrendPoint.profit)})
                </span>
              </div>
            )}
          </div>

          <div className="mt-4 flex h-52 items-end gap-1.5 overflow-x-auto pb-2">
            {analytics.trend.map((pt) => {
              const heightPct = Math.max(
                pt.revenue > 0 ? 8 : 3,
                Math.round((pt.revenue / maxTrendRevenue) * 100)
              );
              const isSelected = activeTrendPoint?.label === pt.label;
              return (
                <button
                  key={pt.label}
                  type="button"
                  onClick={() => setSelectedTrendLabel(pt.label)}
                  onMouseEnter={() => setSelectedTrendLabel(pt.label)}
                  className="group flex min-w-[22px] flex-1 flex-col items-center gap-1 focus:outline-none"
                >
                  <div className="flex h-40 w-full items-end">
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full rounded-t-lg transition-all ${
                        isSelected && pt.revenue > 0
                          ? 'bg-emerald-700 ring-2 ring-emerald-200'
                          : pt.revenue > 0
                          ? 'bg-emerald-500 group-hover:bg-emerald-600'
                          : 'bg-slate-100'
                      }`}
                    />
                  </div>
                  <div
                    className={`text-[9px] font-semibold ${
                      isSelected ? 'text-emerald-700' : 'text-slate-400'
                    }`}
                  >
                    {pt.label}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-4">
          <div className="flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-emerald-600" />
            <h3 className="text-sm font-bold text-slate-900">Metode Pembayaran</h3>
          </div>

          <div className="flex items-center justify-center py-1">
            <div className="relative h-28 w-28">
              <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                <circle
                  cx="50"
                  cy="50"
                  r={radius}
                  fill="none"
                  stroke="#f1f5f9"
                  strokeWidth="12"
                />
                {totalPayRevenue > 0 && (
                  <>
                    <circle
                      cx="50"
                      cy="50"
                      r={radius}
                      fill="none"
                      stroke="#10b981"
                      strokeWidth="12"
                      strokeDasharray={`${cashDash} ${circumference}`}
                    />
                    <circle
                      cx="50"
                      cy="50"
                      r={radius}
                      fill="none"
                      stroke="#0d9488"
                      strokeWidth="12"
                      strokeDasharray={`${qrisDash} ${circumference}`}
                      strokeDashoffset={-cashDash}
                    />
                  </>
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[10px] font-semibold text-slate-400">QRIS</span>
                <span className="text-base font-extrabold text-teal-700">{qrisPct}%</span>
              </div>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between rounded-xl bg-emerald-50 p-3">
              <div>
                <div className="font-bold text-emerald-900">Tunai (Cash)</div>
                <div className="text-[11px] text-emerald-700">
                  {analytics.cashCount} transaksi ({cashPct}%)
                </div>
              </div>
              <div className="text-sm font-extrabold text-emerald-800">
                {formatRupiah(analytics.cashRevenue)}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl bg-teal-50 p-3">
              <div>
                <div className="font-bold text-teal-900">QRIS Dinamis</div>
                <div className="text-[11px] text-teal-700">
                  {analytics.qrisCount} transaksi ({qrisPct}%)
                </div>
              </div>
              <div className="text-sm font-extrabold text-teal-800">
                {formatRupiah(analytics.qrisRevenue)}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Top Products Podium & Low Stock */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Award className="h-4 w-4 text-amber-500" />
              <h3 className="text-sm font-bold text-slate-900">
                Produk Terlaris
              </h3>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setTopSortBy('qty')}
                className={`rounded-md px-2.5 py-1 ${
                  topSortBy === 'qty'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600'
                }`}
              >
                Qty Terjual
              </button>
              <button
                type="button"
                onClick={() => setTopSortBy('revenue')}
                className={`rounded-md px-2.5 py-1 ${
                  topSortBy === 'revenue'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600'
                }`}
              >
                Omzet Tertinggi
              </button>
            </div>
          </div>

          {sortedTopProducts.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-400">
              Belum ada data penjualan pada rentang waktu ini.
            </p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {sortedTopProducts.map((tp, idx) => {
                const metric = topSortBy === 'qty' ? tp.qty : tp.revenue;
                const pct = Math.max(8, Math.round((metric / maxTopMetric) * 100));
                return (
                  <div key={tp.productId} className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs">
                      <div className="flex min-w-0 flex-1 items-center gap-2 font-bold text-slate-900">
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold ${
                            idx === 0
                              ? 'bg-amber-100 text-amber-800'
                              : idx === 1
                              ? 'bg-slate-200 text-slate-700'
                              : idx === 2
                              ? 'bg-orange-100 text-orange-800'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <span className="truncate">{tp.name}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-right">
                        <span className="font-semibold text-emerald-700">
                          {tp.qty} terjual
                        </span>
                        <span className="font-bold text-slate-900">
                          {formatRupiah(tp.revenue)}
                        </span>
                      </div>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        style={{ width: `${pct}%` }}
                        className={`h-full rounded-full transition-all ${
                          idx === 0 ? 'bg-emerald-600' : 'bg-emerald-400'
                        }`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              <h3 className="text-sm font-bold text-slate-900">
                Stok Menipis ({analytics.lowStockProducts.length})
              </h3>
            </div>
            {onOpenRestock && (
              <button
                type="button"
                onClick={onOpenRestock}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
              >
                Kelola Stok
                <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </div>
          {analytics.lowStockProducts.length === 0 ? (
            <p className="py-8 text-center text-xs text-emerald-600">
              Semua stok produk dalam kondisi aman.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {analytics.lowStockProducts.map((p) => (
                <div
                  key={p.id}
                  onClick={() => onOpenRestock?.()}
                  className={`flex items-center justify-between rounded-xl border border-amber-100 bg-amber-50/70 px-3 py-2 text-xs ${
                    onOpenRestock ? 'cursor-pointer transition hover:bg-amber-100/70' : ''
                  }`}
                >
                  <div>
                    <div className="font-bold text-slate-900">{p.name}</div>
                    <div className="text-[11px] text-slate-500">
                      Min. stok: {p.minStock} {p.unit}
                    </div>
                  </div>
                  <span className="rounded-lg bg-amber-600 px-2.5 py-1 font-extrabold text-white">
                    Sisa {p.stock}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
