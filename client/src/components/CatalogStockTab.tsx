import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  Download,
  Edit3,
  History,
  Minus,
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { CategoryItem, Product, StockConfig, StockMovement } from '@shared/types';
import { downloadCsv, formatDateTime, formatRupiah } from '../lib/format';
import { ModalPortal } from './ui/ModalPortal';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { useToast } from './ui/ToastContext';
import { getCategoryBadgeClass } from './StockParamsTab';

interface CatalogStockTabProps {
  products: Product[];
  categories: CategoryItem[];
  stockConfig: StockConfig;
  stockMovements: StockMovement[];
  online: boolean;
  onRefreshStock: () => Promise<void>;
  onSaveProduct: (
    product: Partial<Product> & {
      name: string;
      price: number;
      stockReason?: 'restock' | 'manual';
    }
  ) => Promise<void>;
  onDeleteProduct: (id: string) => Promise<void>;
  onSaveCategory: (cat: Partial<CategoryItem> & { name: string }) => Promise<void>;
}

export const CatalogStockTab: React.FC<CatalogStockTabProps> = ({
  products,
  categories: masterCategories,
  stockConfig,
  stockMovements,
  online,
  onRefreshStock,
  onSaveProduct,
  onDeleteProduct,
  onSaveCategory,
}) => {
  const { showToast } = useToast();
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('Semua');
  const [stockStatusFilter, setStockStatusFilter] = useState<'all' | 'low' | 'out'>('all');
  const [refreshing, setRefreshing] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Partial<Product> | null>(null);
  const [inlineNewCat, setInlineNewCat] = useState('');
  const [showInlineCat, setShowInlineCat] = useState(false);

  const [restockTarget, setRestockTarget] = useState<Product | null>(null);
  const [restockAddQty, setRestockAddQty] = useState<string>('10');
  const [confirmDelete, setConfirmDelete] = useState<Product | null>(null);
  const [historyProduct, setHistoryProduct] = useState<Product | null>(null);

  const filterCategories = useMemo(() => {
    const set = new Set<string>(['Semua']);
    for (const c of masterCategories) set.add(c.name);
    for (const p of products) {
      if (p.category) set.add(p.category);
    }
    return Array.from(set);
  }, [masterCategories, products]);

  const categoryColorMap = useMemo(() => {
    const map = new Map<string, CategoryItem['color']>();
    for (const c of masterCategories) {
      map.set(c.name.toLowerCase(), c.color);
    }
    return map;
  }, [masterCategories]);

  const stats = useMemo(() => {
    let totalUnits = 0;
    let inventoryValue = 0;
    let lowCount = 0;
    let outCount = 0;
    for (const p of products) {
      totalUnits += Math.max(0, p.stock);
      inventoryValue += Math.max(0, p.stock) * p.costPrice;
      if (p.stock <= 0) outCount += 1;
      else if (p.stock <= p.minStock) lowCount += 1;
    }
    return { totalSkus: products.length, totalUnits, inventoryValue, lowCount, outCount };
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'Semua' && p.category !== categoryFilter) return false;
      if (stockStatusFilter === 'out' && p.stock > 0) return false;
      if (stockStatusFilter === 'low' && (p.stock <= 0 || p.stock > p.minStock)) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter, stockStatusFilter]);

  const productMovements = useMemo(() => {
    if (!historyProduct) return [];
    return stockMovements.filter((m) => m.productId === historyProduct.id);
  }, [stockMovements, historyProduct]);

  const handleQuickAdjustStock = async (p: Product, delta: number) => {
    const rawNext = p.stock + delta;
    const nextStock = stockConfig.allowNegativeStock ? rawNext : Math.max(0, rawNext);
    if (nextStock === p.stock) return;
    await onSaveProduct({
      ...p,
      stock: nextStock,
      stockReason: delta > 0 ? 'restock' : 'manual',
    });
    showToast(`Stok ${p.name}: ${nextStock} ${p.unit}`, 'info');
  };

  const handleCommitRestock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restockTarget) return;
    const add = Math.max(1, Math.floor(Number(restockAddQty) || 0));
    const nextStock = restockTarget.stock + add;
    await onSaveProduct({
      ...restockTarget,
      stock: nextStock,
      stockReason: 'restock',
    });
    showToast(`Restock ${restockTarget.name} +${add} (Total: ${nextStock})`, 'success');
    setRestockTarget(null);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshStock();
      showToast('Daftar stok diperbarui', 'info');
    } finally {
      setRefreshing(false);
    }
  };

  const handleExportStockCsv = () => {
    downloadCsv(
      `daftar-stok-${new Date().toISOString().slice(0, 10)}.csv`,
      ['SKU', 'Nama Produk', 'Kategori', 'Harga Jual', 'HPP', 'Stok', 'Min Stok', 'Satuan', 'Nilai Aset HPP'],
      products.map((p) => [
        p.sku,
        p.name,
        p.category,
        p.price,
        p.costPrice,
        p.stock,
        p.minStock,
        p.unit,
        Math.max(0, p.stock) * p.costPrice,
      ])
    );
    showToast('CSV Daftar Stok diekspor', 'success');
  };

  const openNew = () => {
    const defaultCat = masterCategories[0]?.name || 'Umum';
    const defaultUnit = stockConfig.units[0] || 'pcs';
    const defaultStock = stockConfig.stockPresets.includes(10)
      ? 10
      : stockConfig.stockPresets[0] ?? 10;

    setEditing({
      name: '',
      sku: '',
      category: defaultCat,
      price: 0,
      costPrice: 0,
      stock: defaultStock,
      minStock: stockConfig.defaultMinStock,
      unit: defaultUnit,
      active: true,
    });
    setShowInlineCat(false);
    setInlineNewCat('');
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing({ ...p });
    setShowInlineCat(false);
    setInlineNewCat('');
    setModalOpen(true);
  };

  const handleAddInlineCategory = async () => {
    const clean = inlineNewCat.trim();
    if (!clean || !editing) return;
    await onSaveCategory({ name: clean, color: 'emerald' });
    setEditing({ ...editing, category: clean });
    setInlineNewCat('');
    setShowInlineCat(false);
    showToast(`Kategori "${clean}" ditambahkan`, 'success');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing?.name?.trim()) return;
    await onSaveProduct({
      ...editing,
      name: editing.name.trim(),
      price: Number(editing.price || 0),
    });
    showToast(
      editing.id ? `Menu "${editing.name}" diperbarui` : `Menu "${editing.name}" ditambahkan`,
      'success'
    );
    setModalOpen(false);
    setEditing(null);
  };

  const selectableCategories = useMemo(() => {
    const set = new Set<string>(masterCategories.map((c) => c.name));
    if (editing?.category) set.add(editing.category);
    return Array.from(set);
  }, [masterCategories, editing?.category]);

  const selectableUnits = useMemo(() => {
    const set = new Set<string>(stockConfig.units);
    if (editing?.unit) set.add(editing.unit);
    return Array.from(set);
  }, [stockConfig.units, editing?.unit]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-slate-900 sm:text-lg">
              Daftar Stok Real-Time
            </h2>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                online
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  online ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                }`}
              />
              {online ? 'Live Sync' : 'Lokal'}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Pilih kategori & preset stok dari parameter, pantau mutasi kartu stok otomatis
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExportStockCsv}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5 text-emerald-600" />
            CSV
          </button>
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={openNew}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
          >
            <PackagePlus className="h-4 w-4" />
            Tambah Menu
          </button>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <div className="liquid-glass-card rounded-2xl p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">Total Item Menu</div>
          <div className="mt-1 text-lg font-extrabold text-slate-900">
            {stats.totalSkus} SKU
          </div>
          <div className="text-[11px] text-slate-400">{stats.totalUnits} total unit</div>
        </div>
        <div className="liquid-glass-card rounded-2xl p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">Nilai Stok (HPP)</div>
          <div className="mt-1 text-lg font-extrabold text-emerald-700">
            {formatRupiah(stats.inventoryValue)}
          </div>
          <div className="text-[11px] text-slate-400">Estimasi aset barang</div>
        </div>
        <button
          type="button"
          onClick={() =>
            setStockStatusFilter(stockStatusFilter === 'low' ? 'all' : 'low')
          }
          className="liquid-glass-card rounded-2xl !border-amber-200/80 !bg-amber-50/60 p-3.5 text-left hover:!bg-amber-50/80"
        >
          <div className="text-[11px] font-semibold text-amber-800">Stok Menipis</div>
          <div className="mt-1 text-lg font-extrabold text-amber-700">
            {stats.lowCount} Menu
          </div>
          <div className="text-[11px] text-amber-700">Tap untuk filter</div>
        </button>
        <button
          type="button"
          onClick={() =>
            setStockStatusFilter(stockStatusFilter === 'out' ? 'all' : 'out')
          }
          className="liquid-glass-card rounded-2xl !border-rose-200/80 !bg-rose-50/60 p-3.5 text-left hover:!bg-rose-50/80"
        >
          <div className="text-[11px] font-semibold text-rose-800">Stok Habis</div>
          <div className="mt-1 text-lg font-extrabold text-rose-700">
            {stats.outCount} Menu
          </div>
          <div className="text-[11px] text-rose-700">Tap untuk filter</div>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="liquid-glass-card grid grid-cols-1 gap-2 rounded-2xl p-3 sm:flex sm:flex-wrap sm:items-center">
        <div className="relative min-w-0 flex-1 sm:min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari menu, SKU, atau kategori..."
            className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-xs focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 sm:w-auto"
        >
          {filterCategories.map((c) => (
            <option key={c} value={c}>
              Kategori: {c}
            </option>
          ))}
        </select>

        <div className="grid grid-cols-3 gap-1 sm:flex sm:w-auto">
          {(
            [
              { id: 'all', label: 'Semua' },
              { id: 'low', label: 'Menipis' },
              { id: 'out', label: 'Habis' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStockStatusFilter(f.id)}
              className={`rounded-xl border px-3 py-1.5 text-center text-xs font-bold ${
                stockStatusFilter === f.id
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                  : 'border-slate-200 text-slate-600'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Mobile Card List (< md) */}
      <div className="space-y-2.5 md:hidden">
        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white py-10 text-center text-xs text-slate-400">
            <Boxes className="mx-auto mb-2 h-7 w-7 text-slate-300" />
            Tidak ada menu yang sesuai filter.
          </div>
        ) : (
          filtered.map((p) => {
            const isOut = p.stock <= 0;
            const isLow = !isOut && p.stock <= p.minStock;
            const catColor = categoryColorMap.get(p.category.toLowerCase());
            return (
              <div
                key={p.id}
                className="liquid-glass-card rounded-2xl p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-slate-900">{p.name}</span>
                      <span
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${getCategoryBadgeClass(
                          catColor
                        )}`}
                      >
                        {p.category}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                      {p.sku}
                    </div>
                  </div>
                  {isOut ? (
                    <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[10px] font-bold text-rose-700">
                      Habis
                    </span>
                  ) : isLow ? (
                    <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-700">
                      Menipis
                    </span>
                  ) : (
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                      Aman
                    </span>
                  )}
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-emerald-700">
                      {formatRupiah(p.price)}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      HPP: {formatRupiah(p.costPrice)}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleQuickAdjustStock(p, -1)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 active:scale-95"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRestockTarget(p);
                        setRestockAddQty('10');
                      }}
                      className="min-w-[68px] rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-center text-xs font-extrabold text-emerald-800"
                    >
                      {p.stock} {p.unit}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickAdjustStock(p, 1)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 active:scale-95"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-2.5 grid grid-cols-3 gap-1.5 border-t border-slate-100 pt-2.5 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setHistoryProduct(p)}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 py-1.5 text-slate-600 hover:bg-slate-100"
                  >
                    <History className="h-3.5 w-3.5" />
                    Riwayat
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRestockTarget(p);
                      setRestockAddQty('10');
                    }}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 py-1.5 text-emerald-700 hover:bg-emerald-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Restock
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(p)}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white py-1.5 text-slate-700 hover:bg-slate-50"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Table (>= md) */}
      <div className="liquid-glass-card hidden overflow-hidden rounded-2xl md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Menu / SKU</th>
                <th className="px-3 py-3 font-semibold">Kategori</th>
                <th className="px-3 py-3 text-right font-semibold">Harga Jual</th>
                <th className="px-3 py-3 text-right font-semibold">HPP</th>
                <th className="px-3 py-3 text-center font-semibold">Stok Real-Time</th>
                <th className="px-3 py-3 text-center font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    <Boxes className="mx-auto mb-2 h-7 w-7 text-slate-300" />
                    Tidak ada menu yang sesuai filter.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const isOut = p.stock <= 0;
                  const isLow = !isOut && p.stock <= p.minStock;
                  const catColor = categoryColorMap.get(p.category.toLowerCase());
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5">
                        <div className="font-bold text-slate-900">{p.name}</div>
                        <div className="font-mono text-[10px] text-slate-400">
                          {p.sku} • Update {formatDateTime(p.updatedAt)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${getCategoryBadgeClass(
                            catColor
                          )}`}
                        >
                          {p.category}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-slate-900">
                        {formatRupiah(p.price)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-500">
                        {formatRupiah(p.costPrice)}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleQuickAdjustStock(p, -1)}
                            className="flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRestockTarget(p);
                              setRestockAddQty('10');
                            }}
                            title="Klik untuk Restock cepat"
                            className="min-w-[56px] rounded-md px-1.5 py-0.5 text-center font-extrabold text-slate-900 hover:bg-emerald-50 hover:text-emerald-700"
                          >
                            {p.stock} {p.unit}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickAdjustStock(p, 1)}
                            className="flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        {isOut ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                            Habis
                          </span>
                        ) : isLow ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                            <AlertTriangle className="h-3 w-3" />
                            Menipis
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                            Aman
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setRestockTarget(p);
                              setRestockAddQty('10');
                            }}
                            className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                          >
                            +Stok
                          </button>
                          <button
                            type="button"
                            onClick={() => setHistoryProduct(p)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            title="Kartu Stok / Mutasi"
                          >
                            <History className="h-3 w-3" />
                            Mutasi
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Edit3 className="h-3 w-3" />
                            Edit
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Kartu Stok / Mutasi Modal */}
      {historyProduct && (
        <ModalPortal>
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/35 p-3 backdrop-blur-md">
          <div className="glass-modal-enter max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-[26px] p-5 liquid-glass-modal">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Kartu Stok: {historyProduct.name}
                </h3>
                <p className="text-xs text-slate-500">
                  SKU: {historyProduct.sku} • Stok Saat Ini:{' '}
                  <strong>
                    {historyProduct.stock} {historyProduct.unit}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryProduct(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {productMovements.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">
                Belum ada riwayat mutasi stok untuk produk ini.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {productMovements.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900">
                        {m.reference}{' '}
                        <span className="ml-1 rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-500">
                          {m.type}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {formatDateTime(m.createdAt)} • {m.beforeStock} → {m.afterStock}
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-extrabold ${
                        m.delta > 0
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      {m.delta > 0 ? `+${m.delta}` : m.delta}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Quick Restock Modal */}
      {restockTarget && (
        <ModalPortal>
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/35 p-3 backdrop-blur-md">
          <form
            onSubmit={handleCommitRestock}
            className="glass-modal-enter w-full max-w-xs space-y-3 rounded-[26px] p-5 liquid-glass-modal"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold text-slate-900">Restock Cepat</h3>
              <button
                type="button"
                onClick={() => setRestockTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="text-xs text-slate-600">
              <strong className="text-slate-900">{restockTarget.name}</strong>
              <div>
                Stok saat ini: <strong>{restockTarget.stock}</strong> {restockTarget.unit}
              </div>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {[5, 10, 20, 50].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRestockAddQty(String(n))}
                  className={`rounded-lg border py-1.5 text-xs font-bold ${
                    restockAddQty === String(n)
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  +{n}
                </button>
              ))}
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600">
                Jumlah Tambah Stok ({restockTarget.unit})
              </label>
              <input
                type="number"
                min="1"
                value={restockAddQty}
                onChange={(e) => setRestockAddQty(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold"
              />
            </div>
            <button
              type="submit"
              className="min-h-[42px] w-full rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700"
            >
              Simpan Stok Masuk
            </button>
          </form>
        </div>
        </ModalPortal>
      )}

      {/* Add/Edit Product Modal (Tinggal Pilih Kategori & Parameter Stok!) */}
      {modalOpen && editing && (
        <ModalPortal>
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/35 p-3 backdrop-blur-md">
          <form
            onSubmit={handleSubmit}
            className="glass-modal-enter max-h-[92dvh] w-full max-w-md space-y-3 overflow-y-auto rounded-[26px] p-5 liquid-glass-modal"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-base font-bold text-slate-900">
                {editing.id ? 'Edit Menu / Produk' : 'Tambah Menu Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-600">
                  Nama Menu / Produk
                </label>
                <input
                  required
                  type="text"
                  value={editing.name || ''}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="Contoh: Es Kopi Susu"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              {/* Pilih Kategori dari Master Kategori + Tambah Cepat */}
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700">
                    Pilih Kategori
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowInlineCat(!showInlineCat)}
                    className="text-[11px] font-bold text-emerald-700 hover:underline"
                  >
                    {showInlineCat ? 'Tutup' : '+ Kategori Baru'}
                  </button>
                </div>

                <div className="mt-2 flex flex-wrap gap-1.5">
                  {selectableCategories.map((catName) => (
                    <button
                      key={catName}
                      type="button"
                      onClick={() => setEditing({ ...editing, category: catName })}
                      className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
                        editing.category === catName
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-300'
                      }`}
                    >
                      {catName}
                    </button>
                  ))}
                </div>

                {showInlineCat && (
                  <div className="mt-2 flex gap-1.5">
                    <input
                      type="text"
                      value={inlineNewCat}
                      onChange={(e) => setInlineNewCat(e.target.value)}
                      placeholder="Nama kategori baru..."
                      className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleAddInlineCategory}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
                    >
                      Simpan
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs font-semibold text-slate-600">
                    Harga Jual (Rp)
                  </label>
                  <input
                    required
                    type="number"
                    min="0"
                    value={editing.price ?? 0}
                    onChange={(e) =>
                      setEditing({ ...editing, price: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">
                    HPP / Modal (Rp)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={editing.costPrice ?? 0}
                    onChange={(e) =>
                      setEditing({ ...editing, costPrice: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Pilih Stok & Satuan dari Parameter Stok */}
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 space-y-2.5">
                <div>
                  <label className="text-xs font-bold text-slate-700">
                    Pilih Stok (Preset Cepat / Input)
                  </label>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {stockConfig.stockPresets.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setEditing({ ...editing, stock: preset })}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${
                          Number(editing.stock) === preset
                            ? 'border-teal-600 bg-teal-600 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-teal-400'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600">
                      Jumlah Stok
                    </label>
                    <input
                      type="number"
                      value={editing.stock ?? 0}
                      onChange={(e) =>
                        setEditing({ ...editing, stock: Number(e.target.value) })
                      }
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600">
                      Satuan
                    </label>
                    <select
                      value={editing.unit || selectableUnits[0] || 'pcs'}
                      onChange={(e) => setEditing({ ...editing, unit: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2 py-2 text-xs font-bold"
                    >
                      {selectableUnits.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600">
                      Min. Stok
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={editing.minStock ?? stockConfig.defaultMinStock}
                      onChange={(e) =>
                        setEditing({ ...editing, minStock: Number(e.target.value) })
                      }
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600">
                  SKU / Barcode (Opsional)
                </label>
                <input
                  type="text"
                  value={editing.sku || ''}
                  onChange={(e) => setEditing({ ...editing, sku: e.target.value })}
                  placeholder="Otomatis jika kosong"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  id="active-check"
                  type="checkbox"
                  checked={editing.active ?? true}
                  onChange={(e) => setEditing({ ...editing, active: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                />
                <label htmlFor="active-check" className="text-xs font-semibold text-slate-700">
                  Tampilkan menu ini di layar Kasir
                </label>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              {editing.id ? (
                <button
                  type="button"
                  onClick={() => {
                    const target = products.find((x) => x.id === editing.id);
                    if (target) setConfirmDelete(target);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-3 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Hapus
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  Simpan Menu
                </button>
              </div>
            </div>
          </form>
        </div>
        </ModalPortal>
      )}

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="Hapus Menu?"
        description={`Menu "${confirmDelete?.name ?? ''}" akan dihapus dari katalog. Riwayat transaksi lama tetap aman.`}
        confirmLabel="Hapus Menu"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (confirmDelete) {
            await onDeleteProduct(confirmDelete.id);
            showToast(`Menu "${confirmDelete.name}" dihapus`, 'info');
          }
          setConfirmDelete(null);
          setModalOpen(false);
        }}
      />
    </div>
  );
};
