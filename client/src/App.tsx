import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  ClipboardCheck,
  FileText,
  LogOut,
  RefreshCw,
  Settings,
  ShoppingCart,
  Sliders,
  Store,
  Vault,
  Wallet,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  AppDatabase,
  CashMovementType,
  CategoryItem,
  CheckoutItemInput,
  PaymentMethod,
  Product,
  StockConfig,
  StoreSettings,
} from '@shared/types';
import { buildDailyReport, computeDrawerBalance } from '@shared/reports';
import {
  AuthSession,
  addCashMovementLocalAndRemote,
  bootstrapData,
  checkoutLocalAndRemote,
  closeShiftLocalAndRemote,
  createStockOpnameLocalAndRemote,
  deleteCashMovementLocalAndRemote,
  deleteCategoryLocalAndRemote,
  deleteProductLocalAndRemote,
  loadAuthSession,
  loadLocalDb,
  loadSyncQueue,
  logoutSession,
  resetDemoTransactionsLocalAndRemote,
  resolveApiBase,
  saveLocalDb,
  saveSettingsLocalAndRemote,
  setUnauthorizedHandler,
  syncWithServer,
  updateStockConfigLocalAndRemote,
  upsertCategoryLocalAndRemote,
  upsertProductLocalAndRemote,
  voidTransactionLocalAndRemote,
} from './lib/storage';
import {
  formatRupiah,
  getLocalTzOffsetMinutes,
  getTodayInputValue,
} from './lib/format';
import { DesktopSidebar, SidebarNavItem } from './components/DesktopSidebar';
import { LoginScreen } from './components/LoginScreen';
import { PosTab } from './components/PosTab';
import { CatalogStockTab } from './components/CatalogStockTab';
import { StockOpnameTab } from './components/StockOpnameTab';
import { StockParamsTab } from './components/StockParamsTab';
import { FinanceTab } from './components/FinanceTab';
import { AnalyticsTab } from './components/AnalyticsTab';
import { ReportsTab } from './components/ReportsTab';
import { SettingsTab } from './components/SettingsTab';
import { useToast } from './components/ui/ToastContext';

type HubId = 'reports' | 'pos' | 'inventory' | 'settings';

const NAV_HUBS: (SidebarNavItem<HubId> & { mobileLabel: string })[] = [
  {
    id: 'reports',
    label: 'Laporan',
    mobileLabel: 'Laporan',
    description: 'Ringkasan, Sales & Laci',
    icon: BarChart3,
  },
  {
    id: 'pos',
    label: 'Kasir',
    mobileLabel: 'Kasir',
    description: 'POS & QRIS Dinamis',
    icon: ShoppingCart,
  },
  {
    id: 'inventory',
    label: 'Produk & Stok',
    mobileLabel: 'Stok',
    description: 'Menu, Opname & Params',
    icon: Boxes,
  },
  {
    id: 'settings',
    label: 'Pengaturan',
    mobileLabel: 'Atur',
    description: 'Toko, QRIS & Akun',
    icon: Settings,
  },
];

const SIDEBAR_STORAGE_KEY = 'kasirku_sidebar_collapsed';

export function App() {
  const { showToast } = useToast();
  const [authSession, setAuthSession] = useState<AuthSession | null>(() =>
    loadAuthSession()
  );
  const [activeHub, setActiveHub] = useState<HubId>('reports');
  const [reportsSub, setReportsSub] = useState<'analytics' | 'sales' | 'finance'>('analytics');
  const [inventorySub, setInventorySub] = useState<'catalog' | 'opname' | 'params'>('catalog');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const [db, setDb] = useState<AppDatabase>(() => loadLocalDb());
  const [online, setOnline] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [pendingCount, setPendingCount] = useState(() => loadSyncQueue().length);

  const refreshSyncBadge = () => {
    setPendingCount(loadSyncQueue().length);
  };

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleSidebar]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthSession(null);
      showToast('Sesi login berakhir, silakan masuk kembali', 'warning');
    });
    return () => setUnauthorizedHandler(null);
  }, [showToast]);

  const handleSync = useCallback(
    async (notify = false) => {
      if (!authSession) return;
      setSyncing(true);
      try {
        const res = await syncWithServer();
        setDb(res.db);
        setOnline(res.online);
        refreshSyncBadge();
        if (notify) {
          showToast(
            res.online
              ? 'Tersinkron dengan server'
              : 'Server tidak terjangkau (Mode Offline)',
            res.online ? 'success' : 'warning'
          );
        }
      } finally {
        setSyncing(false);
      }
    },
    [authSession, showToast]
  );

  useEffect(() => {
    if (!authSession) return;
    bootstrapData().then((res) => {
      setDb(res.db);
      setOnline(res.online);
      refreshSyncBadge();
    });

    const timer = setInterval(() => {
      if (resolveApiBase() !== null && !document.hidden) {
        bootstrapData().then((res) => {
          setDb(res.db);
          setOnline(res.online);
          refreshSyncBadge();
        });
      }
    }, 5000);

    return () => clearInterval(timer);
  }, [authSession]);

  const todaySales = useMemo(() => {
    const today = getTodayInputValue();
    return buildDailyReport(db, today, getLocalTzOffsetMinutes()).netSales;
  }, [db]);

  const drawerBalance = useMemo(() => computeDrawerBalance(db), [db]);

  const lowStockAlertCount = useMemo(
    () => db.products.filter((p) => p.active && p.stock <= p.minStock).length,
    [db.products]
  );

  const handleSaveCategory = async (
    cat: Partial<CategoryItem> & { name: string }
  ) => {
    const res = await upsertCategoryLocalAndRemote(db, cat);
    setDb(res.db);
    setOnline(res.synced);
    refreshSyncBadge();
  };

  const handleDeleteCategory = async (id: string) => {
    const res = await deleteCategoryLocalAndRemote(db, id);
    setDb(res.db);
    setOnline(res.synced);
    refreshSyncBadge();
  };

  const handleUpdateStockConfig = async (partial: Partial<StockConfig>) => {
    const res = await updateStockConfigLocalAndRemote(db, partial);
    setDb(res.db);
    setOnline(res.synced);
    refreshSyncBadge();
  };

  const handleSaveProduct = async (
    product: Partial<Product> & {
      name: string;
      price: number;
      stockReason?: 'restock' | 'manual';
    }
  ) => {
    const res = await upsertProductLocalAndRemote(db, product);
    setDb(res.db);
    setOnline(res.synced);
    refreshSyncBadge();
  };

  const handleDeleteProduct = async (id: string) => {
    const res = await deleteProductLocalAndRemote(db, id);
    setDb(res.db);
    setOnline(res.synced);
    refreshSyncBadge();
  };

  const handleCheckout = async (input: {
    items: CheckoutItemInput[];
    discount: number;
    taxRate: number;
    paymentMethod: PaymentMethod;
    amountPaid: number;
    customerName?: string;
    note?: string;
    qrisPayload?: string;
  }) => {
    const res = await checkoutLocalAndRemote(db, input);
    setDb(res.db);
    setOnline(res.synced);
    refreshSyncBadge();
    return res.transaction;
  };

  const handleVoidTx = async (txId: string, reason?: string) => {
    const res = await voidTransactionLocalAndRemote(db, txId, reason);
    setDb(res.db);
    setOnline(res.synced);
    refreshSyncBadge();
  };

  const handleSubmitOpname = async (input: {
    officerName: string;
    note?: string;
    counts: { productId: string; physicalStock: number }[];
  }) => {
    const res = await createStockOpnameLocalAndRemote(db, input);
    setDb(res.db);
    setOnline(res.synced);
    refreshSyncBadge();
    return res.session;
  };

  const handleAddCashMovement = async (input: {
    type: CashMovementType;
    amount: number;
    description: string;
  }) => {
    const res = await addCashMovementLocalAndRemote(db, input);
    setDb(res.db);
    setOnline(res.synced);
    refreshSyncBadge();
  };

  const handleDeleteCashMovement = async (id: string) => {
    const res = await deleteCashMovementLocalAndRemote(db, id);
    setDb(res.db);
    setOnline(res.synced);
    refreshSyncBadge();
  };

  const handleCloseShift = async (input: {
    physicalCash: number;
    note?: string;
  }) => {
    const res = await closeShiftLocalAndRemote(db, input);
    setDb(res.db);
    setOnline(res.synced);
    refreshSyncBadge();
  };

  const handleResetTransactions = async () => {
    const res = await resetDemoTransactionsLocalAndRemote(db);
    setDb(res.db);
    setOnline(res.synced);
    refreshSyncBadge();
  };

  const handleSaveSettings = async (partial: Partial<StoreSettings>) => {
    const res = await saveSettingsLocalAndRemote(db, partial);
    setDb(res.db);
    setOnline(res.synced);
    refreshSyncBadge();
  };

  const handleImportDb = async (data: AppDatabase) => {
    saveLocalDb(data);
    setDb(data);
  };

  const jumpToDashboard = () => {
    setActiveHub('reports');
    setReportsSub('analytics');
  };

  const jumpToSalesReport = () => {
    setActiveHub('reports');
    setReportsSub('sales');
  };

  const jumpToFinance = () => {
    setActiveHub('reports');
    setReportsSub('finance');
  };

  const jumpToInventory = (sub: 'catalog' | 'opname' | 'params' = 'catalog') => {
    setActiveHub('inventory');
    setInventorySub(sub);
  };

  const handleLogout = () => {
    logoutSession();
    setAuthSession(null);
    setActiveHub('reports');
    setReportsSub('analytics');
    showToast('Berhasil keluar dari akun', 'info');
  };

  if (!authSession) {
    return (
      <LoginScreen
        storeName={db.settings.storeName || 'KasirKu'}
        onSuccess={(session) => {
          setAuthSession(session);
          showToast(`Selamat datang, ${session.user.displayName}!`, 'success');
        }}
      />
    );
  }

  const sidebarItems: SidebarNavItem<HubId>[] = useMemo(
    () =>
      NAV_HUBS.map((h) => ({
        ...h,
        badge: h.id === 'inventory' ? lowStockAlertCount : undefined,
      })),
    [lowStockAlertCount]
  );

  const activeHubMeta = NAV_HUBS.find((h) => h.id === activeHub) ?? NAV_HUBS[0];
  const viewKey =
    activeHub === 'reports'
      ? `reports-${reportsSub}`
      : activeHub === 'inventory'
      ? `inventory-${inventorySub}`
      : activeHub;

  return (
    <div className="kasirku-ambient-bg min-h-[100dvh] pb-[calc(6.75rem+env(safe-area-inset-bottom))] md:h-[100dvh] md:overflow-hidden md:pb-0">
      <div className="mx-auto max-w-[1440px] md:flex md:h-full md:items-stretch md:gap-4 md:px-4 md:py-3">
        {/* Desktop Collapsible & Morphing Liquid Glass Sidebar (>= md, permanently pinned) */}
        <DesktopSidebar
          storeName={db.settings.storeName || 'KasirKu'}
          userName={authSession.user.displayName}
          userHandle={authSession.user.username}
          items={sidebarItems}
          activeId={activeHub}
          collapsed={sidebarCollapsed}
          online={online}
          syncing={syncing}
          pendingCount={pendingCount}
          onSelect={setActiveHub}
          onGoHome={jumpToDashboard}
          onToggleCollapse={toggleSidebar}
          onSync={() => handleSync(true)}
          onLogout={handleLogout}
        />

        <div className="min-w-0 flex-1 md:flex md:min-h-0 md:flex-col md:gap-3">
          {/* Pinned Liquid Glass Header (Mobile sticky top + Desktop fixed top bar) */}
          <header className="sticky top-0 z-30 border-b border-white/70 pt-[env(safe-area-inset-top)] liquid-glass md:static md:shrink-0 md:rounded-[22px] md:border md:pt-0 no-print">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2 sm:px-5 sm:py-2.5">
              {/* Mobile Brand + Live Pills */}
              <div className="flex min-w-0 items-center gap-2 md:hidden">
                <button
                  type="button"
                  onClick={jumpToDashboard}
                  title="Kembali ke Ringkasan Laporan"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-glass-sm transition active:scale-95"
                >
                  <Store className="h-5 w-5" />
                </button>
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={jumpToDashboard}
                    className="block max-w-full truncate text-left text-sm font-extrabold leading-tight text-slate-900"
                  >
                    {db.settings.storeName || 'KasirKu'}
                  </button>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] font-semibold">
                    <button
                      type="button"
                      onClick={jumpToSalesReport}
                      className="inline-flex items-center whitespace-nowrap rounded-md bg-white/70 px-1.5 py-0.5 text-slate-700"
                    >
                      Omzet: <strong className="ml-1 text-emerald-700">{formatRupiah(todaySales)}</strong>
                    </button>
                    <button
                      type="button"
                      onClick={jumpToFinance}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-bold text-emerald-800"
                    >
                      <Vault className="h-3 w-3 shrink-0 text-emerald-600" />
                      Laci: {formatRupiah(drawerBalance)}
                    </button>
                  </div>
                </div>
              </div>

              {/* Desktop Active Section Context */}
              <div className="hidden min-w-0 items-center gap-2.5 md:flex">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-700">
                  <activeHubMeta.icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-extrabold text-slate-900">
                    {activeHubMeta.label}
                  </div>
                  <div className="truncate text-[10px] font-medium text-slate-500">
                    {activeHubMeta.description}
                  </div>
                </div>
              </div>

              {/* Right Utility Pills: Desktop Omzet + Laci + Mobile Sync + Logout */}
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={jumpToSalesReport}
                  title="Lihat Laporan Penjualan Harian"
                  className="hidden items-center whitespace-nowrap rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700 liquid-glass-pill transition hover:bg-white/90 md:inline-flex"
                >
                  Omzet Hari Ini:
                  <strong className="ml-1.5 text-emerald-700">
                    {formatRupiah(todaySales)}
                  </strong>
                </button>

                <button
                  type="button"
                  onClick={jumpToFinance}
                  title="Lihat rincian Laci Tunai & Keuangan"
                  className="hidden items-center gap-1.5 whitespace-nowrap rounded-xl border border-emerald-200/80 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-bold text-emerald-900 transition hover:bg-emerald-500/25 md:inline-flex"
                >
                  <Vault className="h-3.5 w-3.5 text-emerald-700" />
                  Laci: {formatRupiah(drawerBalance)}
                </button>

                <button
                  type="button"
                  onClick={() => handleSync(true)}
                  title="Klik untuk sinkronisasi ke server"
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition md:hidden ${
                    online
                      ? 'border-emerald-200/80 bg-emerald-500/15 text-emerald-800'
                      : 'border-amber-200/80 bg-amber-500/15 text-amber-800'
                  }`}
                >
                  {syncing ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : online ? (
                    <Wifi className="h-3.5 w-3.5" />
                  ) : (
                    <WifiOff className="h-3.5 w-3.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleLogout}
                  title={`Keluar (${authSession.user.username})`}
                  className="inline-flex items-center gap-1 rounded-full border border-white/80 bg-white/70 px-2.5 py-1 text-[11px] font-bold text-slate-600 transition hover:bg-rose-50 hover:text-rose-700 md:hidden"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </header>

          {/* Main Content (scrolls cleanly underneath fixed sidebar & header on desktop) */}
          <main className="mx-auto w-full max-w-7xl px-3 py-4 sm:px-4 md:min-h-0 md:flex-1 md:overflow-y-auto md:px-0 md:py-0 md:pr-0.5 no-scrollbar">
            {authSession.user.isDefaultPassword && activeHub !== 'settings' && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200/80 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-900 backdrop-blur no-print">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    Kamu masih memakai password bawaan. Segera ubah demi keamanan toko.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveHub('settings')}
                  className="rounded-xl bg-amber-600 px-2.5 py-1 font-bold text-white shadow-sm hover:bg-amber-700"
                >
                  Ubah Password
                </button>
              </div>
            )}

            <div key={viewKey} className="glass-view-enter">
              {activeHub === 'pos' && (
                <PosTab
                  products={db.products}
                  settings={db.settings}
                  allowNegativeStock={db.stockConfig.allowNegativeStock}
                  onCheckout={handleCheckout}
                  onGoToSettings={() => setActiveHub('settings')}
                />
              )}

              {activeHub === 'inventory' && (
                <div className="space-y-4">
                  <div className="no-scrollbar flex w-full gap-1 overflow-x-auto rounded-2xl p-1 liquid-glass-pill sm:w-fit">
                    <button
                      type="button"
                      onClick={() => setInventorySub('catalog')}
                      className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all duration-200 ease-apple ${
                        inventorySub === 'catalog'
                          ? 'liquid-btn-primary text-white'
                          : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                      }`}
                    >
                      <Boxes className="h-3.5 w-3.5" />
                      Stok Real-Time
                    </button>
                    <button
                      type="button"
                      onClick={() => setInventorySub('opname')}
                      className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all duration-200 ease-apple ${
                        inventorySub === 'opname'
                          ? 'liquid-btn-primary text-white'
                          : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                      }`}
                    >
                      <ClipboardCheck className="h-3.5 w-3.5" />
                      Stock Opname
                    </button>
                    <button
                      type="button"
                      onClick={() => setInventorySub('params')}
                      className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all duration-200 ease-apple ${
                        inventorySub === 'params'
                          ? 'liquid-btn-primary text-white'
                          : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                      }`}
                    >
                      <Sliders className="h-3.5 w-3.5" />
                      Kategori & Parameter
                    </button>
                  </div>

                  {inventorySub === 'catalog' && (
                    <CatalogStockTab
                      products={db.products}
                      categories={db.categories}
                      stockConfig={db.stockConfig}
                      stockMovements={db.stockMovements}
                      online={online}
                      onRefreshStock={() => handleSync(true)}
                      onSaveProduct={handleSaveProduct}
                      onDeleteProduct={handleDeleteProduct}
                      onSaveCategory={handleSaveCategory}
                    />
                  )}
                  {inventorySub === 'opname' && (
                    <StockOpnameTab
                      products={db.products}
                      sessions={db.stockOpnames}
                      defaultOfficer={db.settings.cashierName}
                      onSubmitOpname={handleSubmitOpname}
                    />
                  )}
                  {inventorySub === 'params' && (
                    <StockParamsTab
                      categories={db.categories}
                      products={db.products}
                      stockConfig={db.stockConfig}
                      onSaveCategory={handleSaveCategory}
                      onDeleteCategory={handleDeleteCategory}
                      onUpdateStockConfig={handleUpdateStockConfig}
                    />
                  )}
                </div>
              )}

              {activeHub === 'reports' && (
                <div className="space-y-4">
                  <div className="no-scrollbar flex w-full gap-1 overflow-x-auto rounded-2xl p-1 liquid-glass-pill sm:w-fit no-print">
                    <button
                      type="button"
                      onClick={() => setReportsSub('analytics')}
                      className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all duration-200 ease-apple ${
                        reportsSub === 'analytics'
                          ? 'liquid-btn-primary text-white'
                          : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                      }`}
                    >
                      <BarChart3 className="h-3.5 w-3.5" />
                      Ringkasan & Terlaris
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportsSub('sales')}
                      className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all duration-200 ease-apple ${
                        reportsSub === 'sales'
                          ? 'liquid-btn-primary text-white'
                          : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                      }`}
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Harian & Bulanan
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportsSub('finance')}
                      className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all duration-200 ease-apple ${
                        reportsSub === 'finance'
                          ? 'liquid-btn-primary text-white'
                          : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                      }`}
                    >
                      <Wallet className="h-3.5 w-3.5" />
                      Keuangan & Laci
                    </button>
                  </div>

                  {reportsSub === 'analytics' && (
                    <AnalyticsTab
                      db={db}
                      onOpenCashier={() => setActiveHub('pos')}
                      onOpenRestock={() => jumpToInventory('catalog')}
                    />
                  )}
                  {reportsSub === 'sales' && (
                    <ReportsTab
                      db={db}
                      onVoidTransaction={handleVoidTx}
                      onOpenCashier={() => setActiveHub('pos')}
                    />
                  )}
                  {reportsSub === 'finance' && (
                    <FinanceTab
                      db={db}
                      onAddCashMovement={handleAddCashMovement}
                      onDeleteCashMovement={handleDeleteCashMovement}
                      onCloseShift={handleCloseShift}
                    />
                  )}
                </div>
              )}

              {activeHub === 'settings' && (
                <SettingsTab
                  db={db}
                  authUser={authSession.user}
                  online={online}
                  pendingCount={pendingCount}
                  onSaveSettings={handleSaveSettings}
                  onSyncNow={() => handleSync(true)}
                  onRefreshData={async () => {
                    const res = await bootstrapData();
                    setDb(res.db);
                    setOnline(res.online);
                    refreshSyncBadge();
                  }}
                  onImportDatabase={handleImportDb}
                  onResetTransactions={handleResetTransactions}
                  onAuthUpdated={(session) => setAuthSession(session)}
                />
              )}
            </div>
          </main>
        </div>
      </div>

      {/* Mobile App Floating Liquid Glass Bottom Dock (< md) */}
      <nav
        aria-label="Navigasi Utama Mobile"
        className="fixed bottom-[calc(0.6rem+env(safe-area-inset-bottom))] left-3 right-3 z-40 mx-auto max-w-md rounded-[26px] p-1.5 liquid-glass-strong md:hidden no-print"
      >
        <div className="grid grid-cols-4 gap-1">
          {NAV_HUBS.map((hub) => {
            const Icon = hub.icon;
            const active = activeHub === hub.id;
            return (
              <button
                key={hub.id}
                type="button"
                onClick={() => setActiveHub(hub.id)}
                className={`relative flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-[20px] text-[11px] font-bold transition-all duration-200 ease-apple active:scale-95 ${
                  active
                    ? 'liquid-nav-active text-emerald-800'
                    : 'text-slate-600 hover:bg-white/50'
                }`}
              >
                <Icon className="h-[18px] w-[18px]" />
                <span>{hub.mobileLabel}</span>
                {hub.id === 'inventory' && lowStockAlertCount > 0 && (
                  <span className="absolute right-3 top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-extrabold text-white shadow">
                    {lowStockAlertCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default App;
