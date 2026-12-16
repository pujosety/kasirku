import React, { useState } from 'react';
import {
  Check,
  Edit3,
  FolderPlus,
  Layers,
  Plus,
  Save,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import { CategoryItem, Product, StockConfig } from '@shared/types';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { useToast } from './ui/ToastContext';

interface StockParamsTabProps {
  categories: CategoryItem[];
  products: Product[];
  stockConfig: StockConfig;
  onSaveCategory: (cat: Partial<CategoryItem> & { name: string }) => Promise<void>;
  onDeleteCategory: (id: string) => Promise<void>;
  onUpdateStockConfig: (partial: Partial<StockConfig>) => Promise<void>;
}

const COLOR_OPTIONS: { id: CategoryItem['color']; label: string; badgeClass: string; dotClass: string }[] = [
  { id: 'emerald', label: 'Hijau', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200', dotClass: 'bg-emerald-500' },
  { id: 'teal', label: 'Teal', badgeClass: 'bg-teal-50 text-teal-700 border-teal-200', dotClass: 'bg-teal-500' },
  { id: 'amber', label: 'Kuning', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200', dotClass: 'bg-amber-500' },
  { id: 'sky', label: 'Biru', badgeClass: 'bg-sky-50 text-sky-700 border-sky-200', dotClass: 'bg-sky-500' },
  { id: 'rose', label: 'Merah', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200', dotClass: 'bg-rose-500' },
  { id: 'slate', label: 'Abu', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200', dotClass: 'bg-slate-500' },
];

export function getCategoryBadgeClass(color?: CategoryItem['color']): string {
  return (
    COLOR_OPTIONS.find((c) => c.id === color)?.badgeClass ??
    'bg-emerald-50 text-emerald-700 border-emerald-200'
  );
}

export const StockParamsTab: React.FC<StockParamsTabProps> = ({
  categories,
  products,
  stockConfig,
  onSaveCategory,
  onDeleteCategory,
  onUpdateStockConfig,
}) => {
  const { showToast } = useToast();

  // Category state
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState<CategoryItem['color']>('emerald');
  const [editingCat, setEditingCat] = useState<CategoryItem | null>(null);
  const [confirmDeleteCat, setConfirmDeleteCat] = useState<CategoryItem | null>(null);

  // Stock config state
  const [defaultMinStock, setDefaultMinStock] = useState(
    String(stockConfig.defaultMinStock)
  );
  const [units, setUnits] = useState<string[]>(stockConfig.units);
  const [newUnitInput, setNewUnitInput] = useState('');
  const [presets, setPresets] = useState<number[]>(stockConfig.stockPresets);
  const [newPresetInput, setNewPresetInput] = useState('');
  const [allowNegative, setAllowNegative] = useState(stockConfig.allowNegativeStock);

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    await onSaveCategory({ name: newCatName.trim(), color: newCatColor });
    showToast(`Kategori "${newCatName.trim()}" ditambahkan`, 'success');
    setNewCatName('');
  };

  const handleSaveEditCategory = async () => {
    if (!editingCat || !editingCat.name.trim()) return;
    await onSaveCategory(editingCat);
    showToast(`Kategori "${editingCat.name}" diperbarui`, 'success');
    setEditingCat(null);
  };

  const handleAddUnit = () => {
    const clean = newUnitInput.trim().toLowerCase();
    if (!clean) return;
    if (!units.includes(clean)) {
      setUnits([...units, clean]);
    }
    setNewUnitInput('');
  };

  const handleAddPreset = () => {
    const num = Math.max(0, Math.floor(Number(newPresetInput)));
    if (!Number.isFinite(num) || newPresetInput.trim() === '') return;
    if (!presets.includes(num)) {
      setPresets([...presets, num].sort((a, b) => a - b));
    }
    setNewPresetInput('');
  };

  const handleSaveStockParams = async () => {
    await onUpdateStockConfig({
      defaultMinStock: Math.max(0, Math.floor(Number(defaultMinStock) || 0)),
      units: units.length > 0 ? units : ['pcs'],
      stockPresets: presets.length > 0 ? presets : [0, 10, 25, 50],
      allowNegativeStock: allowNegative,
    });
    showToast('Parameter stok disimpan!', 'success');
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Master Kategori */}
      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-6">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <Layers className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Master Kategori</h2>
            <p className="text-xs text-slate-500">
              Kategori di sini langsung muncul sebagai pilihan saat input item
            </p>
          </div>
        </div>

        <form onSubmit={handleAddCategory} className="space-y-2.5 rounded-xl border border-slate-100 bg-slate-50 p-3">
          <div className="flex gap-2">
            <input
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="Nama kategori baru (mis. Kopi / Dessert)..."
              className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              Tambah
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500">Warna:</span>
            {COLOR_OPTIONS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setNewCatColor(c.id)}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                  newCatColor === c.id
                    ? `${c.badgeClass} ring-2 ring-emerald-200`
                    : 'border-slate-200 bg-white text-slate-500'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${c.dotClass}`} />
                {c.label}
              </button>
            ))}
          </div>
        </form>

        <div className="space-y-2">
          {categories.map((cat) => {
            const count = products.filter(
              (p) => p.category.toLowerCase() === cat.name.toLowerCase()
            ).length;
            const isEditing = editingCat?.id === cat.id;

            return (
              <div
                key={cat.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5"
              >
                {isEditing && editingCat ? (
                  <div className="flex flex-1 flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={editingCat.name}
                      onChange={(e) =>
                        setEditingCat({ ...editingCat, name: e.target.value })
                      }
                      className="flex-1 rounded-lg border border-emerald-400 px-2.5 py-1 text-xs font-bold"
                    />
                    <select
                      value={editingCat.color}
                      onChange={(e) =>
                        setEditingCat({
                          ...editingCat,
                          color: e.target.value as CategoryItem['color'],
                        })
                      }
                      className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
                    >
                      {COLOR_OPTIONS.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleSaveEditCategory}
                      className="rounded-lg bg-emerald-600 p-1.5 text-white"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingCat(null)}
                      className="rounded-lg bg-slate-100 p-1.5 text-slate-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`rounded-lg border px-2.5 py-0.5 text-xs font-bold ${getCategoryBadgeClass(
                          cat.color
                        )}`}
                      >
                        {cat.name}
                      </span>
                      <span className="text-[11px] font-medium text-slate-400">
                        {count} menu
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setEditingCat({ ...cat })}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                        title="Ubah kategori"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteCat(cat)}
                        className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50"
                        title="Hapus kategori"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Parameter Stok */}
      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-6">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-600">
            <Sliders className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Parameter Stok</h2>
            <p className="text-xs text-slate-500">
              Atur pilihan satuan, preset angka stok awal, dan batas stok minimum
            </p>
          </div>
        </div>

        {/* Satuan */}
        <div>
          <label className="text-xs font-bold text-slate-700">
            Pilihan Satuan / Unit
          </label>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {units.map((u) => (
              <span
                key={u}
                className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800"
              >
                {u}
                {units.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setUnits(units.filter((x) => x !== u))}
                    className="rounded-full p-0.5 text-emerald-700 hover:bg-emerald-200"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <input
              type="text"
              value={newUnitInput}
              onChange={(e) => setNewUnitInput(e.target.value)}
              placeholder="Tambah satuan (mis. liter, dus)..."
              className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={handleAddUnit}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <Plus className="h-3.5 w-3.5" />
              Satuan
            </button>
          </div>
        </div>

        {/* Preset Stok Awal */}
        <div className="border-t border-slate-100 pt-3">
          <label className="text-xs font-bold text-slate-700">
            Preset Pilihan Stok Cepat (Saat Input Item)
          </label>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {presets.map((p) => (
              <span
                key={p}
                className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-bold text-teal-800"
              >
                {p}
                {presets.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setPresets(presets.filter((x) => x !== p))}
                    className="rounded-full p-0.5 text-teal-700 hover:bg-teal-200"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <input
              type="number"
              min="0"
              value={newPresetInput}
              onChange={(e) => setNewPresetInput(e.target.value)}
              placeholder="Tambah angka preset stok (mis. 200)..."
              className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={handleAddPreset}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <Plus className="h-3.5 w-3.5" />
              Preset
            </button>
          </div>
        </div>

        {/* Default Min Stock & Aturan Stok Kosong */}
        <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-bold text-slate-700">
              Min. Stok Default (Alert Menipis)
            </label>
            <input
              type="number"
              min="0"
              value={defaultMinStock}
              onChange={(e) => setDefaultMinStock(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold"
            />
          </div>

          <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <input
              id="allow-neg-stock"
              type="checkbox"
              checked={allowNegative}
              onChange={(e) => setAllowNegative(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-emerald-600"
            />
            <label htmlFor="allow-neg-stock" className="text-xs font-semibold text-slate-700">
              Izinkan kasir jual saat stok 0 (stok minus)
            </label>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSaveStockParams}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
        >
          <Save className="h-4 w-4" />
          Simpan Parameter Stok
        </button>
      </div>

      <ConfirmDialog
        open={Boolean(confirmDeleteCat)}
        title={`Hapus Kategori "${confirmDeleteCat?.name ?? ''}"?`}
        description="Kategori akan dihapus dari daftar pilihan. Produk yang sudah ada tidak terhapus."
        confirmLabel="Hapus Kategori"
        onCancel={() => setConfirmDeleteCat(null)}
        onConfirm={async () => {
          if (confirmDeleteCat) {
            await onDeleteCategory(confirmDeleteCat.id);
            showToast(`Kategori "${confirmDeleteCat.name}" dihapus`, 'info');
          }
          setConfirmDeleteCat(null);
        }}
      />
    </div>
  );
};
