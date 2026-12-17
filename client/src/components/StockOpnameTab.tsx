import React, { useMemo, useState } from 'react';
import {
  ClipboardCheck,
  History,
  Minus,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { Product, StockOpnameSession } from '@shared/types';
import { formatDateTime, formatRupiah } from '../lib/format';
import { ModalPortal } from './ui/ModalPortal';
import { useToast } from './ui/ToastContext';

interface StockOpnameTabProps {
  products: Product[];
  sessions: StockOpnameSession[];
  defaultOfficer: string;
  onSubmitOpname: (input: {
    officerName: string;
    note?: string;
    counts: { productId: string; physicalStock: number }[];
  }) => Promise<StockOpnameSession>;
}

export const StockOpnameTab: React.FC<StockOpnameTabProps> = ({
  products,
  sessions,
  defaultOfficer,
  onSubmitOpname,
}) => {
  const { showToast } = useToast();
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'diff' | 'low'>('all');
  const [physicalMap, setPhysicalMap] = useState<Record<string, string>>({});
  const [officerName, setOfficerName] = useState(defaultOfficer || 'Admin');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [selectedSession, setSelectedSession] = useState<StockOpnameSession | null>(
    null
  );

  const getPhysicalVal = (p: Product): number => {
    const raw = physicalMap[p.id];
    if (raw === undefined || raw === '') return p.stock;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : p.stock;
  };

  const adjustPhysical = (p: Product, delta: number) => {
    const cur = getPhysicalVal(p);
    const next = Math.max(0, cur + delta);
    setPhysicalMap((prev) => ({ ...prev, [p.id]: String(next) }));
  };

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => {
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
        );
      })
      .map((p) => {
        const physical = getPhysicalVal(p);
        const variance = physical - p.stock;
        const varianceValue = variance * p.costPrice;
        return { product: p, physical, variance, varianceValue };
      })
      .filter((r) => {
        if (filterMode === 'diff') return r.variance !== 0;
        if (filterMode === 'low') return r.product.stock <= r.product.minStock;
        return true;
      });
  }, [products, search, filterMode, physicalMap]);

  const summary = useMemo(() => {
    let discrepancyCount = 0;
    let totalVarianceValue = 0;
    for (const p of products) {
      const physical = getPhysicalVal(p);
      const diff = physical - p.stock;
      if (diff !== 0) {
        discrepancyCount += 1;
        totalVarianceValue += diff * p.costPrice;
      }
    }
    return { discrepancyCount, totalVarianceValue };
  }, [products, physicalMap]);

  const handleCommitOpname = async () => {
    setSubmitting(true);
    try {
      const counts = products.map((p) => ({
        productId: p.id,
        physicalStock: getPhysicalVal(p),
      }));
      const saved = await onSubmitOpname({
        officerName,
        note,
        counts,
      });
      setPhysicalMap({});
      setNote('');
      showToast(
        `Opname ${saved.code} tersimpan (${saved.discrepancyCount} selisih disesuaikan)`,
        'success'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900 sm:text-lg">Stock Opname</h2>
          <p className="text-xs text-slate-500">
            Cocokkan stok sistem dengan stok fisik gudang/toko secara akurat
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPhysicalMap({});
              showToast('Hitungan disamakan dengan stok sistem', 'info');
            }}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Samakan Sistem
          </button>
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs">
            Selisih: <strong>{summary.discrepancyCount}</strong> • Nilai:{' '}
            <strong
              className={
                summary.totalVarianceValue < 0
                  ? 'text-rose-600'
                  : summary.totalVarianceValue > 0
                  ? 'text-emerald-700'
                  : 'text-slate-800'
              }
            >
              {formatRupiah(summary.totalVarianceValue)}
            </strong>
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="liquid-glass-card grid grid-cols-1 gap-3 rounded-2xl p-3.5 md:grid-cols-12">
        <div className="relative md:col-span-5">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari SKU atau nama produk..."
            className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-xs focus:border-emerald-500 focus:outline-none"
          />
        </div>
        <div className="flex gap-1.5 md:col-span-4">
          {(
            [
              { id: 'all', label: 'Semua' },
              { id: 'diff', label: 'Ada Selisih' },
              { id: 'low', label: 'Menipis' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterMode(f.id)}
              className={`flex-1 rounded-xl border px-2 py-2 text-xs font-semibold ${
                filterMode === f.id
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                  : 'border-slate-200 text-slate-600'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="md:col-span-3">
          <input
            type="text"
            value={officerName}
            onChange={(e) => setOfficerName(e.target.value)}
            placeholder="Nama Petugas Opname"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
          />
        </div>
      </div>

      {/* Opname Table (Mobile Cards + Desktop Table) */}
      <div className="liquid-glass-card overflow-hidden rounded-2xl">
        <div className="divide-y divide-slate-100 md:hidden">
          {rows.map(({ product, variance, varianceValue }) => (
            <div key={product.id} className="space-y-2.5 p-3.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-bold text-slate-900">{product.name}</div>
                  <div className="truncate font-mono text-[10px] text-slate-400">
                    {product.sku} • {product.category}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <span
                    className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      variance === 0
                        ? 'bg-slate-100 text-slate-500'
                        : variance > 0
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-rose-50 text-rose-700'
                    }`}
                  >
                    {variance > 0 ? `+${variance}` : variance}
                  </span>
                  <div
                    className={`mt-0.5 text-[11px] font-bold ${
                      varianceValue === 0
                        ? 'text-slate-400'
                        : varianceValue > 0
                        ? 'text-emerald-700'
                        : 'text-rose-600'
                    }`}
                  >
                    {formatRupiah(varianceValue)}
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
                <span className="text-[11px] text-slate-500">
                  Sistem:{' '}
                  <strong className="text-slate-800">
                    {product.stock} {product.unit}
                  </strong>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => adjustPhysical(product, -1)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 active:scale-95"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <input
                    type="number"
                    min="0"
                    value={
                      physicalMap[product.id] !== undefined
                        ? physicalMap[product.id]
                        : String(product.stock)
                    }
                    onChange={(e) =>
                      setPhysicalMap((prev) => ({
                        ...prev,
                        [product.id]: e.target.value,
                      }))
                    }
                    className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-center font-bold text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => adjustPhysical(product, 1)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 active:scale-95"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Produk / SKU</th>
                <th className="px-3 py-3 text-center font-semibold">Sistem</th>
                <th className="px-3 py-3 text-center font-semibold">Stok Fisik</th>
                <th className="px-3 py-3 text-center font-semibold">Selisih</th>
                <th className="px-4 py-3 text-right font-semibold">Nilai (HPP)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ product, variance, varianceValue }) => (
                <tr key={product.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5">
                    <div className="font-bold text-slate-900">{product.name}</div>
                    <div className="font-mono text-[10px] text-slate-400">
                      {product.sku} • {product.category}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-center font-semibold text-slate-700">
                    {product.stock} {product.unit}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center justify-center gap-1">
                      <button
                        type="button"
                        onClick={() => adjustPhysical(product, -1)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <input
                        type="number"
                        min="0"
                        value={
                          physicalMap[product.id] !== undefined
                            ? physicalMap[product.id]
                            : String(product.stock)
                        }
                        onChange={(e) =>
                          setPhysicalMap((prev) => ({
                            ...prev,
                            [product.id]: e.target.value,
                          }))
                        }
                        className="w-16 rounded-lg border border-slate-300 px-2 py-1 text-center font-bold text-slate-900 focus:border-emerald-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => adjustPhysical(product, 1)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 font-bold ${
                        variance === 0
                          ? 'bg-slate-100 text-slate-500'
                          : variance > 0
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {variance > 0 ? `+${variance}` : variance}
                    </span>
                  </td>
                  <td
                    className={`px-4 py-2.5 text-right font-bold ${
                      varianceValue === 0
                        ? 'text-slate-400'
                        : varianceValue > 0
                        ? 'text-emerald-700'
                        : 'text-rose-600'
                    }`}
                  >
                    {formatRupiah(varianceValue)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col gap-2 border-t border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Catatan stock opname (mis. cek gudang akhir shift)..."
            className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
          />
          <button
            type="button"
            disabled={submitting || products.length === 0}
            onClick={handleCommitOpname}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <ClipboardCheck className="h-4 w-4" />
            {submitting ? 'Menyimpan...' : 'Simpan & Sesuaikan Stok'}
          </button>
        </div>
      </div>

      {/* History */}
      <div className="liquid-glass-card rounded-2xl p-4">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-slate-600" />
          <h3 className="text-sm font-bold text-slate-900">
            Riwayat Stock Opname ({sessions.length})
          </h3>
        </div>
        {sessions.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">
            Belum ada riwayat stock opname.
          </p>
        ) : (
          <div className="mt-3 space-y-2">
            {sessions.map((s) => (
              <div
                key={s.id}
                onClick={() => setSelectedSession(s)}
                className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5 text-xs hover:border-emerald-200"
              >
                <div>
                  <div className="font-bold text-slate-900">
                    {s.code} • Petugas: {s.officerName}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {formatDateTime(s.createdAt)}
                    {s.note ? ` — ${s.note}` : ''}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-semibold text-slate-700">
                    {s.discrepancyCount}/{s.totalItems} item selisih
                  </div>
                  <div
                    className={`font-bold ${
                      s.totalVarianceValue < 0
                        ? 'text-rose-600'
                        : s.totalVarianceValue > 0
                        ? 'text-emerald-700'
                        : 'text-slate-500'
                    }`}
                  >
                    {formatRupiah(s.totalVarianceValue)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {selectedSession && (
        <ModalPortal>
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/35 p-3 backdrop-blur-md">
          <div className="glass-modal-enter max-h-[85dvh] w-full max-w-2xl overflow-y-auto rounded-[26px] p-5 liquid-glass-modal">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Detail {selectedSession.code}
                </h3>
                <p className="text-xs text-slate-500">
                  {formatDateTime(selectedSession.createdAt)} • Petugas:{' '}
                  {selectedSession.officerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSession(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <table className="mt-3 w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-400">
                  <th className="pb-2">Produk</th>
                  <th className="pb-2 text-center">Sistem</th>
                  <th className="pb-2 text-center">Fisik</th>
                  <th className="pb-2 text-center">Selisih</th>
                  <th className="pb-2 text-right">Nilai</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {selectedSession.entries.map((en) => (
                  <tr key={en.productId}>
                    <td className="py-2 font-semibold text-slate-800">
                      {en.productName}
                    </td>
                    <td className="py-2 text-center">{en.systemStock}</td>
                    <td className="py-2 text-center font-bold">{en.physicalStock}</td>
                    <td className="py-2 text-center font-bold">
                      {en.variance > 0 ? `+${en.variance}` : en.variance}
                    </td>
                    <td className="py-2 text-right font-semibold">
                      {formatRupiah(en.varianceValue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        </ModalPortal>
      )}
    </div>
  );
};
