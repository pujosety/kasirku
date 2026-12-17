import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Bookmark,
  BookmarkCheck,
  Calculator,
  CheckCircle2,
  CreditCard,
  Delete,
  Grid,
  Minus,
  Plus,
  QrCode,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import {
  CartItem,
  CheckoutItemInput,
  DraftOrder,
  PaymentMethod,
  Product,
  StoreSettings,
  Transaction,
} from '@shared/types';
import { DEMO_STATIC_QRIS, generateDynamicQris } from '@shared/qris';
import { formatDateTime, formatRupiah } from '../lib/format';
import { QrCodeCard } from './QrCodeCard';
import { ReceiptModal } from './ReceiptModal';
import { ModalPortal } from './ui/ModalPortal';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { useToast } from './ui/ToastContext';

const DRAFTS_KEY = 'kasirku_drafts_v1';
const QUICK_NOMINALS = [10000, 20000, 50000, 100000];

interface PosTabProps {
  products: Product[];
  settings: StoreSettings;
  allowNegativeStock?: boolean;
  onCheckout: (input: {
    items: CheckoutItemInput[];
    discount: number;
    taxRate: number;
    paymentMethod: PaymentMethod;
    amountPaid: number;
    customerName?: string;
    note?: string;
    qrisPayload?: string;
  }) => Promise<Transaction>;
  onGoToSettings: () => void;
}

export const PosTab: React.FC<PosTabProps> = ({
  products,
  settings,
  allowNegativeStock = false,
  onCheckout,
  onGoToSettings,
}) => {
  const { showToast } = useToast();

  const [posMode, setPosMode] = useState<'menu' | 'custom'>('menu');
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Semua');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [discountMode, setDiscountMode] = useState<'rp' | 'pct'>('rp');
  const [orderDiscount, setOrderDiscount] = useState<string>('');
  const [customerName, setCustomerName] = useState<string>('');
  const [orderNote, setOrderNote] = useState<string>('');
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  // Draft / Hold Orders
  const [drafts, setDrafts] = useState<DraftOrder[]>(() => {
    try {
      const raw = localStorage.getItem(DRAFTS_KEY);
      return raw ? (JSON.parse(raw) as DraftOrder[]) : [];
    } catch {
      return [];
    }
  });
  const [draftsModalOpen, setDraftsModalOpen] = useState(false);

  useEffect(() => {
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
  }, [drafts]);

  // Custom Nominal Bebas state
  const [customAmountStr, setCustomAmountStr] = useState<string>('');
  const [customLabel, setCustomLabel] = useState<string>('');

  // Payment modal
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutSource, setCheckoutSource] = useState<'cart' | 'custom'>('cart');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [cashInput, setCashInput] = useState<string>('');
  const [qrisFeeType, setQrisFeeType] = useState<'none' | 'fixed' | 'percent'>('none');
  const [qrisFeeValue, setQrisFeeValue] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [checkoutErr, setCheckoutErr] = useState('');

  // Receipt & confirm modals
  const [lastTx, setLastTx] = useState<Transaction | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const categories = useMemo(() => {
    const set = new Set<string>(['Semua']);
    for (const p of products) {
      if (p.active && p.category) set.add(p.category);
    }
    return Array.from(set);
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.active) return false;
      if (selectedCategory !== 'Semua' && p.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, search, selectedCategory]);

  const addToCart = (product: Product) => {
    if (!allowNegativeStock && product.stock <= 0) {
      showToast(`Stok "${product.name}" habis`, 'warning');
      return;
    }
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.productId === product.id);
      if (idx >= 0) {
        if (!allowNegativeStock && prev[idx].qty >= product.stock) {
          showToast(`Maksimal stok "${product.name}" (${product.stock})`, 'warning');
          return prev;
        }
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [
        ...prev,
        {
          productId: product.id,
          sku: product.sku,
          name: product.name,
          price: product.price,
          costPrice: product.costPrice,
          qty: 1,
          discount: 0,
        },
      ];
    });
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const q = search.trim().toLowerCase();
    if (!q) return;
    const exact = products.find(
      (p) => p.active && (p.sku.toLowerCase() === q || p.name.toLowerCase() === q)
    );
    const target = exact || (filteredProducts.length === 1 ? filteredProducts[0] : null);
    if (target) {
      e.preventDefault();
      addToCart(target);
      setSearch('');
      showToast(`${target.name} +1`, 'info');
    }
  };

  const updateCartQty = (productId: string, delta: number) => {
    const prod = products.find((p) => p.id === productId);
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId !== productId) return item;
          const nextQty = item.qty + delta;
          if (nextQty <= 0) return null;
          if (!allowNegativeStock && prod && nextQty > prod.stock) {
            showToast(`Maksimal stok tersedia ${prod.stock}`, 'warning');
            return item;
          }
          return { ...item, qty: nextQty };
        })
        .filter((x): x is CartItem => x !== null)
    );
  };

  const cartSubtotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.price * item.qty - item.discount, 0),
    [cart]
  );

  const customNumeric = useMemo(() => {
    const n = Number(customAmountStr.replace(/[^\d]/g, '')) || 0;
    return Math.max(0, Math.round(n));
  }, [customAmountStr]);

  const activeSubtotal = checkoutSource === 'custom' ? customNumeric : cartSubtotal;

  const discountNum = useMemo(() => {
    if (checkoutSource === 'custom') return 0;
    const raw = Number(orderDiscount.replace(/[^\d.]/g, '')) || 0;
    if (discountMode === 'pct') {
      const pct = Math.min(100, Math.max(0, raw));
      return Math.round((cartSubtotal * pct) / 100);
    }
    return Math.min(cartSubtotal, Math.max(0, Math.round(raw)));
  }, [checkoutSource, orderDiscount, discountMode, cartSubtotal]);

  const afterDiscount = Math.max(0, activeSubtotal - discountNum);
  const taxRate = settings.taxRate || 0;
  const taxAmount = Math.round((afterDiscount * taxRate) / 100);
  const grandTotal = afterDiscount + taxAmount;

  // Cart-view total (when browsing menu)
  const cartDiscountNum = useMemo(() => {
    const raw = Number(orderDiscount.replace(/[^\d.]/g, '')) || 0;
    if (discountMode === 'pct') {
      return Math.round((cartSubtotal * Math.min(100, Math.max(0, raw))) / 100);
    }
    return Math.min(cartSubtotal, Math.max(0, Math.round(raw)));
  }, [orderDiscount, discountMode, cartSubtotal]);
  const cartAfterDiscount = Math.max(0, cartSubtotal - cartDiscountNum);
  const cartTaxAmount = Math.round((cartAfterDiscount * taxRate) / 100);
  const cartGrandTotal = cartAfterDiscount + cartTaxAmount;
  const totalItemsCount = cart.reduce((sum, item) => sum + item.qty, 0);

  const qrisFeeNumeric = useMemo(() => {
    const val = Number(qrisFeeValue);
    return Number.isFinite(val) && val > 0 ? val : 0;
  }, [qrisFeeValue]);

  const qrisDisplayAmount = useMemo(() => {
    if (qrisFeeType === 'fixed') return grandTotal + Math.round(qrisFeeNumeric);
    if (qrisFeeType === 'percent') {
      return grandTotal + Math.round((grandTotal * qrisFeeNumeric) / 100);
    }
    return grandTotal;
  }, [grandTotal, qrisFeeType, qrisFeeNumeric]);

  const staticQris = settings.staticQris || DEMO_STATIC_QRIS;
  const isDemoQris = staticQris === DEMO_STATIC_QRIS;

  const dynamicQrisPayload = useMemo(() => {
    if (!checkoutOpen || paymentMethod !== 'qris' || grandTotal <= 0) return '';
    try {
      return generateDynamicQris(staticQris, grandTotal, {
        feeType: qrisFeeType,
        feeValue: qrisFeeNumeric,
      });
    } catch {
      return '';
    }
  }, [checkoutOpen, paymentMethod, grandTotal, staticQris, qrisFeeType, qrisFeeNumeric]);

  const cashNum = Number(cashInput.replace(/[^\d]/g, '')) || 0;
  const changeAmount = Math.max(0, cashNum - grandTotal);

  const openCartCheckout = (method: PaymentMethod) => {
    if (cart.length === 0) return;
    setCheckoutSource('cart');
    setPaymentMethod(method);
    setCashInput(String(cartGrandTotal));
    setQrisFeeType('none');
    setQrisFeeValue('');
    setCheckoutErr('');
    setCheckoutOpen(true);
  };

  const openCustomCheckout = (method: PaymentMethod) => {
    if (customNumeric <= 0) {
      showToast('Masukkan nominal pembayaran terlebih dahulu', 'warning');
      return;
    }
    setCheckoutSource('custom');
    setPaymentMethod(method);
    const customTax = Math.round((customNumeric * taxRate) / 100);
    setCashInput(String(customNumeric + customTax));
    setQrisFeeType('none');
    setQrisFeeValue('');
    setCheckoutErr('');
    setCheckoutOpen(true);
  };

  const handleConfirmPayment = async () => {
    setCheckoutErr('');
    if (paymentMethod === 'cash' && cashNum < grandTotal) {
      setCheckoutErr('Uang tunai yang diterima kurang dari total tagihan');
      return;
    }
    setSubmitting(true);
    try {
      const itemsPayload: CheckoutItemInput[] =
        checkoutSource === 'custom'
          ? [
              {
                productId: 'CUSTOM',
                qty: 1,
                customName: customLabel.trim() || 'Transaksi Nominal Bebas',
                customPrice: customNumeric,
              },
            ]
          : cart.map((c) => ({
              productId: c.productId,
              qty: c.qty,
              discount: c.discount,
            }));

      const tx = await onCheckout({
        items: itemsPayload,
        discount: checkoutSource === 'custom' ? 0 : discountNum,
        taxRate,
        paymentMethod,
        amountPaid: paymentMethod === 'qris' ? grandTotal : cashNum,
        customerName: customerName.trim() || undefined,
        note:
          checkoutSource === 'custom'
            ? customLabel.trim() || 'Nominal Bebas'
            : orderNote.trim() || undefined,
        qrisPayload: paymentMethod === 'qris' ? dynamicQrisPayload : undefined,
      });

      if (checkoutSource === 'custom') {
        setCustomAmountStr('');
        setCustomLabel('');
      } else {
        setCart([]);
        setOrderDiscount('');
        setOrderNote('');
        setCustomerName('');
        setMobileCartOpen(false);
      }

      setCheckoutOpen(false);
      setLastTx(tx);
      showToast(`Transaksi ${tx.invoiceNo} berhasil!`, 'success');
    } catch (err) {
      setCheckoutErr(err instanceof Error ? err.message : 'Gagal menyimpan transaksi');
    } finally {
      setSubmitting(false);
    }
  };

  const handleHoldDraft = () => {
    if (cart.length === 0) return;
    const draft: DraftOrder = {
      id: `draft-${Date.now()}`,
      label: customerName.trim() || orderNote.trim() || `Pesanan #${drafts.length + 1}`,
      createdAt: new Date().toISOString(),
      items: cart,
      discountValue: orderDiscount,
      discountMode,
      note: orderNote,
      customerName,
    };
    setDrafts((prev) => [draft, ...prev]);
    setCart([]);
    setOrderDiscount('');
    setOrderNote('');
    setCustomerName('');
    setMobileCartOpen(false);
    showToast(`"${draft.label}" disimpan ke Draft`, 'info');
  };

  const handleRecallDraft = (draft: DraftOrder) => {
    setCart(draft.items);
    setOrderDiscount(draft.discountValue);
    setDiscountMode(draft.discountMode);
    setOrderNote(draft.note);
    setCustomerName(draft.customerName || '');
    setDrafts((prev) => prev.filter((d) => d.id !== draft.id));
    setDraftsModalOpen(false);
    showToast(`Draft "${draft.label}" dimuat kembali`, 'info');
  };

  const pressNumpad = (key: string) => {
    setCustomAmountStr((prev) => {
      if (key === 'C') return '';
      if (key === 'BACK') return prev.slice(0, -1);
      const next = (prev === '0' ? '' : prev) + key;
      return next.length > 10 ? prev : next;
    });
  };

  const renderCartContent = () => (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <ShoppingBag className="h-5 w-5 text-emerald-600" />
          <h3 className="text-base font-bold text-slate-900">Keranjang</h3>
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-extrabold text-emerald-700">
            {totalItemsCount}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {cart.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleHoldDraft}
                title="Simpan pesanan sementara"
                className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
              >
                <Bookmark className="h-3.5 w-3.5" />
                Draft
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearOpen(true)}
                className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                title="Kosongkan keranjang"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto py-3">
        {cart.length === 0 ? (
          <div className="flex h-44 flex-col items-center justify-center text-center text-xs text-slate-400">
            <ShoppingBag className="mb-2 h-8 w-8 text-slate-300" />
            Tap menu di sebelah kiri atau pakai mode <strong>Nominal Bebas</strong>
          </div>
        ) : (
          cart.map((item) => (
            <div
              key={item.productId}
              className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 p-2.5"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-bold text-slate-900">
                  {item.name}
                </div>
                <div className="text-[11px] text-slate-500">
                  {formatRupiah(item.price)} × {item.qty} ={' '}
                  <span className="font-bold text-slate-800">
                    {formatRupiah(item.price * item.qty)}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => updateCartQty(item.productId, -1)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="w-6 text-center text-xs font-extrabold">{item.qty}</span>
                <button
                  type="button"
                  onClick={() => updateCartQty(item.productId, 1)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="shrink-0 space-y-2.5 border-t border-slate-200 pt-3">
        {/* Flexible Discount & Note */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-semibold text-slate-500">Diskon</label>
              <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setDiscountMode('rp');
                    setOrderDiscount('');
                  }}
                  className={`rounded px-1.5 py-0.5 ${
                    discountMode === 'rp'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600'
                  }`}
                >
                  Rp
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDiscountMode('pct');
                    setOrderDiscount('');
                  }}
                  className={`rounded px-1.5 py-0.5 ${
                    discountMode === 'pct'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600'
                  }`}
                >
                  %
                </button>
              </div>
            </div>
            <input
              type="text"
              inputMode="numeric"
              value={orderDiscount}
              onChange={(e) => setOrderDiscount(e.target.value.replace(/[^\d]/g, ''))}
              placeholder={discountMode === 'pct' ? '0 %' : '0'}
              className="liquid-glass-input mt-1 w-full rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-800"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500">
              Catatan / Meja
            </label>
            <input
              type="text"
              value={orderNote}
              onChange={(e) => setOrderNote(e.target.value)}
              placeholder="Meja / Catatan"
              className="liquid-glass-input mt-1 w-full rounded-xl px-2.5 py-1.5 text-xs text-slate-800"
            />
          </div>
          <div className="col-span-2">
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Nama pelanggan (opsional)"
              className="liquid-glass-input w-full rounded-xl px-2.5 py-1.5 text-xs text-slate-800"
            />
          </div>
        </div>

        {/* Preset Diskon Cepat */}
        {cartSubtotal > 0 && (
          <div className="flex flex-wrap gap-1">
            {[
              { label: '5%', mode: 'pct' as const, val: '5' },
              { label: '10%', mode: 'pct' as const, val: '10' },
              { label: 'Rp 5rb', mode: 'rp' as const, val: '5000' },
              { label: 'Rp 10rb', mode: 'rp' as const, val: '10000' },
            ].map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => {
                  setDiscountMode(chip.mode);
                  setOrderDiscount(chip.val);
                }}
                className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-600 hover:border-emerald-300 hover:text-emerald-700"
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}

        <div className="space-y-1 text-xs text-slate-600">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span>{formatRupiah(cartSubtotal)}</span>
          </div>
          {cartDiscountNum > 0 && (
            <div className="flex justify-between text-rose-600">
              <span>Diskon</span>
              <span>-{formatRupiah(cartDiscountNum)}</span>
            </div>
          )}
          {taxRate > 0 && (
            <div className="flex justify-between">
              <span>Pajak ({taxRate}%)</span>
              <span>{formatRupiah(cartTaxAmount)}</span>
            </div>
          )}
          <div className="flex justify-between border-t border-slate-100 pt-1.5 text-base font-extrabold text-slate-900">
            <span>Total</span>
            <span className="text-emerald-700">{formatRupiah(cartGrandTotal)}</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            disabled={cart.length === 0}
            onClick={() => openCartCheckout('cash')}
            className="liquid-btn-primary flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold text-white disabled:opacity-40"
          >
            <Banknote className="h-4 w-4" />
            Tunai
          </button>
          <button
            type="button"
            disabled={cart.length === 0}
            onClick={() => openCartCheckout('qris')}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-teal-600 to-cyan-600 py-2 text-xs font-bold text-white shadow-glass-sm transition hover:brightness-105 active:scale-[0.97] disabled:opacity-40"
          >
            <QrCode className="h-4 w-4" />
            QRIS
          </button>
        </div>
      </div>
    </div>
  );

  const renderModeSwitcher = () => (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="grid w-full grid-cols-2 rounded-2xl p-1 liquid-glass-pill sm:inline-flex sm:w-fit">
        <button
          type="button"
          onClick={() => setPosMode('menu')}
          className={`inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all duration-200 ease-apple ${
            posMode === 'menu'
              ? 'liquid-btn-primary text-white'
              : 'text-slate-600 hover:bg-white/60'
          }`}
        >
          <Grid className="h-3.5 w-3.5" />
          Menu Produk
        </button>
        <button
          type="button"
          onClick={() => setPosMode('custom')}
          className={`inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all duration-200 ease-apple ${
            posMode === 'custom'
              ? 'liquid-btn-primary text-white'
              : 'text-slate-600 hover:bg-white/60'
          }`}
        >
          <Calculator className="h-3.5 w-3.5" />
          Nominal Bebas
        </button>
      </div>

      {drafts.length > 0 && (
        <button
          type="button"
          onClick={() => setDraftsModalOpen(true)}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/90 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100"
        >
          <BookmarkCheck className="h-4 w-4" />
          Draft Pesanan ({drafts.length})
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-3">
      {posMode === 'custom' ? (
        <div className="space-y-3">
          {renderModeSwitcher()}
          {/* Mode Nominal Bebas (Numpad -> Bayar Tunai / QRIS Dinamis -> Struk) */}
          <div className="mx-auto max-w-xl rounded-[26px] p-4 liquid-glass-card sm:p-5">
          <div className="text-center">
            <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-bold text-teal-700">
              Kasir Kilat • Langsung ke Pembayaran & Struk
            </span>
            <div className="mt-2 rounded-2xl bg-slate-900 px-4 py-4 text-white">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">
                Nominal Transaksi
              </div>
              <div className="mt-1 text-3xl font-extrabold tracking-tight text-emerald-400">
                {formatRupiah(customNumeric)}
              </div>
            </div>
          </div>

          <div className="mt-3">
            <input
              type="text"
              value={customLabel}
              onChange={(e) => setCustomLabel(e.target.value)}
              placeholder="Keterangan / nama pesanan (opsional, mis. Jasa / Paket)"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none"
            />
          </div>

          {/* Quick Nominal Chips */}
          <div className="mt-3 grid grid-cols-4 gap-2">
            {QUICK_NOMINALS.map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => setCustomAmountStr(String(amt))}
                className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-700"
              >
                {amt / 1000}rb
              </button>
            ))}
          </div>

          {/* Touch Numpad */}
          <div className="mt-3 grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', 'BACK'].map(
              (k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => pressNumpad(k)}
                  className="flex min-h-[52px] items-center justify-center rounded-xl border border-slate-200 bg-white text-lg font-extrabold text-slate-800 shadow-sm active:scale-95 active:bg-slate-100"
                >
                  {k === 'BACK' ? <Delete className="h-5 w-5 text-rose-600" /> : k}
                </button>
              )
            )}
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => pressNumpad('C')}
              className="min-h-[48px] rounded-xl border border-slate-200 bg-slate-100 text-xs font-bold text-slate-700 hover:bg-slate-200"
            >
              Reset
            </button>
            <button
              type="button"
              disabled={customNumeric <= 0}
              onClick={() => openCustomCheckout('cash')}
              className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-40"
            >
              <Banknote className="h-4 w-4" />
              Tunai
            </button>
            <button
              type="button"
              disabled={customNumeric <= 0}
              onClick={() => openCustomCheckout('qris')}
              className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl bg-teal-600 text-xs font-bold text-white shadow-sm hover:bg-teal-700 disabled:opacity-40"
            >
              <QrCode className="h-4 w-4" />
              QRIS
            </button>
          </div>
          </div>
        </div>
      ) : (
        /* Mode Menu Produk + Pinned Sticky Keranjang */
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
          {/* Left: Mode Switcher + Catalog */}
          <div className="space-y-3 lg:col-span-8">
            {renderModeSwitcher()}
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Cari menu / ketik SKU lalu Enter..."
                className="liquid-glass-input w-full rounded-2xl py-2.5 pl-10 pr-3 text-sm shadow-glass-sm"
              />
            </div>

            <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`min-h-[34px] shrink-0 rounded-full px-3.5 py-1 text-xs font-bold transition-all duration-200 ease-apple active:scale-95 ${
                    selectedCategory === cat
                      ? 'liquid-btn-primary text-white'
                      : 'liquid-glass-pill text-slate-700 hover:bg-white/90'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
              {filteredProducts.map((p) => {
                const inCart = cart.find((c) => c.productId === p.id)?.qty ?? 0;
                const outOfStock = p.stock <= 0;
                const lowStock = p.stock > 0 && p.stock <= p.minStock;
                const initial = (p.name || 'M').slice(0, 2).toUpperCase();
                return (
                  <div
                    key={p.id}
                    onClick={() => addToCart(p)}
                    className={`liquid-glass-card relative flex cursor-pointer flex-col justify-between rounded-2xl p-2.5 hover:-translate-y-0.5 active:scale-[0.97] sm:p-3 ${
                      outOfStock
                        ? 'opacity-55'
                        : inCart > 0
                        ? '!border-emerald-400/90 ring-2 ring-emerald-400/25'
                        : 'hover:!border-emerald-300/80'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-[11px] font-extrabold text-emerald-700">
                          {initial}
                        </span>
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                          {p.category}
                        </span>
                      </div>

                      <div className="mt-2 line-clamp-2 min-h-[34px] text-xs font-bold text-slate-900">
                        {p.name}
                      </div>
                    </div>

                    <div className="mt-2 space-y-1.5">
                      <div className="flex items-end justify-between">
                        <div className="text-sm font-extrabold text-emerald-700">
                          {formatRupiah(p.price)}
                        </div>
                        <div
                          className={`text-[10px] font-bold ${
                            outOfStock
                              ? 'text-rose-600'
                              : lowStock
                              ? 'text-amber-600'
                              : 'text-slate-400'
                          }`}
                        >
                          {outOfStock ? 'Habis' : `Stok ${p.stock}`}
                        </div>
                      </div>

                      {inCart > 0 && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="flex items-center justify-between rounded-xl bg-emerald-50 p-1"
                        >
                          <button
                            type="button"
                            onClick={() => updateCartQty(p.id, -1)}
                            className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-emerald-700 shadow-sm"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="text-xs font-extrabold text-emerald-900">
                            {inCart}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(p.id, 1)}
                            className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-sm"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Desktop Pinned Sticky Cart Sidebar (fixed height, never shifts) */}
          <div className="hidden rounded-[26px] p-3.5 liquid-glass-strong lg:sticky lg:top-0 lg:col-span-4 lg:block lg:h-[calc(100dvh-6.25rem)] xl:p-4">
            {renderCartContent()}
          </div>
        </div>
      )}

      {/* Mobile Floating Cart Bar (above Floating Bottom Dock) */}
      {posMode === 'menu' && cart.length > 0 && (
        <div className="fixed bottom-[calc(5.1rem+env(safe-area-inset-bottom))] left-3 right-3 z-30 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className="flex w-full items-center justify-between rounded-2xl border border-white/20 bg-slate-900/85 px-4 py-3 text-white shadow-glass-lg backdrop-blur-xl transition active:scale-[0.98]"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500 text-xs font-extrabold">
                {totalItemsCount}
              </span>
              <div className="text-left">
                <div className="text-[11px] text-slate-300">Total Keranjang</div>
                <div className="text-sm font-extrabold">{formatRupiah(cartGrandTotal)}</div>
              </div>
            </div>
            <span className="rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white">
              Bayar →
            </span>
          </button>
        </div>
      )}

      {/* Mobile Cart Drawer */}
      {mobileCartOpen && (
        <ModalPortal>
          <div
            onClick={() => setMobileCartOpen(false)}
            className="fixed inset-0 z-[60] flex items-end bg-slate-900/40 backdrop-blur-md lg:hidden"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="glass-drawer-enter flex h-[88dvh] max-h-[88dvh] w-full flex-col rounded-t-[28px] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] liquid-glass-modal"
            >
              <div className="mb-1.5 flex shrink-0 items-center justify-between">
                <span className="w-7" aria-hidden="true" />
                <div className="h-1.5 w-10 rounded-full bg-slate-300/80" />
                <button
                  type="button"
                  onClick={() => setMobileCartOpen(false)}
                  aria-label="Tutup keranjang"
                  className="rounded-xl bg-white/80 p-1.5 text-slate-600 shadow-sm hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="min-h-0 flex-1">{renderCartContent()}</div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Draft Orders Modal */}
      {draftsModalOpen && (
        <ModalPortal>
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/35 p-3 backdrop-blur-md">
          <div className="glass-modal-enter max-h-[82dvh] w-full max-w-md overflow-y-auto rounded-[26px] p-5 liquid-glass-modal">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                Draft Pesanan Tersimpan
              </h3>
              <button
                type="button"
                onClick={() => setDraftsModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-3 space-y-2">
              {drafts.map((d) => {
                const totalDraft = d.items.reduce((s, i) => s + i.price * i.qty, 0);
                return (
                  <div
                    key={d.id}
                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900">{d.label}</div>
                      <div className="text-[11px] text-slate-500">
                        {d.items.length} jenis item • {formatRupiah(totalDraft)} •{' '}
                        {formatDateTime(d.createdAt)}
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setDrafts((prev) => prev.filter((x) => x.id !== d.id))
                        }
                        className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRecallDraft(d)}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
                      >
                        Muat
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Checkout Modal (Tunai & QRIS Dinamis Sebelum Struk) */}
      {checkoutOpen && (
        <ModalPortal>
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/35 p-3 backdrop-blur-md">
          <div className="glass-modal-enter max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-[26px] p-4 liquid-glass-modal sm:p-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Pembayaran KasirKu
                </h3>
                <p className="text-xs text-slate-500">
                  Total Tagihan:{' '}
                  <strong className="text-emerald-700">{formatRupiah(grandTotal)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('cash')}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-bold ${
                  paymentMethod === 'cash'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 text-slate-600'
                }`}
              >
                <Banknote className="h-4 w-4" />
                Tunai (Cash)
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('qris')}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-bold ${
                  paymentMethod === 'qris'
                    ? 'border-teal-600 bg-teal-50 text-teal-700'
                    : 'border-slate-200 text-slate-600'
                }`}
              >
                <CreditCard className="h-4 w-4" />
                QRIS Dinamis
              </button>
            </div>

            {paymentMethod === 'cash' ? (
              <div className="mt-4 space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    Uang Diterima (Rp)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={cashInput ? Number(cashInput).toLocaleString('id-ID') : ''}
                    onChange={(e) => setCashInput(e.target.value.replace(/[^\d]/g, ''))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xl font-extrabold text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {[grandTotal, 10000, 20000, 50000, 100000, 200000].map((v, i) => (
                    <button
                      key={`${v}-${i}`}
                      type="button"
                      onClick={() => setCashInput(String(v))}
                      className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      {i === 0 ? 'Uang Pas' : formatRupiah(v)}
                    </button>
                  ))}
                </div>
                <div className="rounded-xl bg-emerald-50 p-3 text-center">
                  <div className="text-xs font-medium text-emerald-700">Kembalian</div>
                  <div className="text-2xl font-extrabold text-emerald-800">
                    {formatRupiah(changeAmount)}
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {isDemoQris && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                    <div className="flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                      <span>Masih memakai QRIS Demo.</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCheckoutOpen(false);
                        onGoToSettings();
                      }}
                      className="shrink-0 font-bold text-amber-800 underline"
                    >
                      Ganti QRIS Toko
                    </button>
                  </div>
                )}

                <QrCodeCard
                  payload={dynamicQrisPayload}
                  amount={qrisDisplayAmount}
                  size={205}
                />

                <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 p-2.5 text-xs">
                  <span className="font-semibold text-slate-600">Biaya / Tip QRIS:</span>
                  <div className="flex gap-1.5">
                    <select
                      value={qrisFeeType}
                      onChange={(e) =>
                        setQrisFeeType(e.target.value as 'none' | 'fixed' | 'percent')
                      }
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold"
                    >
                      <option value="none">Tanpa Biaya</option>
                      <option value="fixed">+ Rp</option>
                      <option value="percent">+ %</option>
                    </select>
                    {qrisFeeType !== 'none' && (
                      <input
                        type="number"
                        min="0"
                        step={qrisFeeType === 'percent' ? '0.1' : '500'}
                        value={qrisFeeValue}
                        onChange={(e) => setQrisFeeValue(e.target.value)}
                        placeholder={qrisFeeType === 'percent' ? '0.7' : '1000'}
                        className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold"
                      />
                    )}
                  </div>
                </div>

                <p className="text-center text-[11px] text-slate-500">
                  Minta pelanggan scan QRIS — nominal{' '}
                  <strong>{formatRupiah(qrisDisplayAmount)}</strong> sudah terisi otomatis.
                  Klik tombol di bawah setelah pembayaran berhasil untuk mencetak nota.
                </p>
              </div>
            )}

            {checkoutErr && (
              <div className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {checkoutErr}
              </div>
            )}

            <button
              type="button"
              disabled={submitting}
              onClick={handleConfirmPayment}
              className="mt-4 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting
                ? 'Menyimpan...'
                : paymentMethod === 'qris'
                ? 'QRIS Diterima • Cetak Struk'
                : 'Tunai Diterima • Cetak Struk'}
            </button>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Confirm Clear Cart */}
      <ConfirmDialog
        open={confirmClearOpen}
        title="Kosongkan Keranjang?"
        description="Semua item di keranjang saat ini akan dihapus. Kamu bisa menyimpannya sebagai Draft jika ingin melanjutkannya nanti."
        confirmLabel="Kosongkan"
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={() => {
          setCart([]);
          setOrderDiscount('');
          setConfirmClearOpen(false);
          showToast('Keranjang dikosongkan', 'info');
        }}
      />

      {/* Receipt / Nota Modal */}
      <ReceiptModal
        transaction={lastTx}
        settings={settings}
        onClose={() => setLastTx(null)}
        primaryButtonLabel="Transaksi Baru"
      />
    </div>
  );
};
