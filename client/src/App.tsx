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

const NAV_HUBS: {
  id: HubId;
  label: string;
  mobileLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'reports', label: 'Laporan', mobileLabel: 'Laporan', icon: BarChart3 },
  { id: 'pos', label: 'Kasir', mobileLabel: 'Kasir', icon: ShoppingCart },
  { id: 'inventory', label: 'Produk & Stok', mobileLabel: 'Stok', icon: Boxes },
  { id: 'settings', label: 'Pengaturan', mobileLabel: 'Atur', icon: Settings },
];

export function App() {
  const { showToast } = useToast();
  const [authSession, setAuthSession] = useState<AuthSession | null>(() =>
    loadAuthSession()
  );
  const [activeHub, setActiveHub] = useState<HubId>('reports');
  const [reportsSub, setReportsSub] = useState<'analytics' | 'sales' | 'finance'>('analytics');
  const [inventorySub, setInventorySub] = useState<'catalog' | 'opname' | 'params'>('catalog');

  const [db, setDb] = useState<AppDatabase>(() => loadLocalDb());
  const [online, setOnline] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [pendingCount, setPendingCount] = useState(() => loadSyncQueue().length);

  const refreshSyncBadge = () => {
    setPendingCount(loadSyncQueue().length);
  };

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

  return (
    <div className="min-h-[100dvh] bg-slate-50 pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-8">
      {/* Top Navbar (Desktop full nav + Mobile compact header) */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur no-print">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2 sm:px-6 sm:py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={jumpToDashboard}
              title="Kembali ke Ringkasan Laporan"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm transition hover:bg-emerald-700"
            >
              <Store className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <button
                type="button"
                onClick={jumpToDashboard}
                className="block max-w-full truncate text-left text-sm font-extrabold leading-tight text-slate-900 hover:text-emerald-700 sm:text-base"
              >
                {db.settings.storeName || 'KasirKu'}
              </button>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold sm:text-[11px]">
                <button
                  type="button"
                  onClick={jumpToSalesReport}
                  title="Lihat Laporan Penjualan Harian"
                  className="inline-flex items-center rounded-md bg-slate-100 px-1.5 py-0.5 text-slate-700 hover:bg-slate-200"
                >
                  Omzet: <strong className="ml-1 text-emerald-700">{formatRupiah(todaySales)}</strong>
                </button>
                <button
                  type="button"
                  onClick={jumpToFinance}
                  className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 font-bold text-emerald-800 hover:bg-emerald-100"
                  title="Lihat rincian Laci Tunai & Keuangan"
                >
                  <Vault className="h-3 w-3 text-emerald-600" />
                  Laci: {formatRupiah(drawerBalance)}
                </button>
              </div>
            </div>
          </div>

          {/* Desktop / Tablet Top Navbar */}
          <nav className="hidden items-center gap-1 md:flex">
            {NAV_HUBS.map((hub) => {
              const Icon = hub.icon;
              const active = activeHub === hub.id;
              return (
                <button
                  key={hub.id}
                  type="button"
                  onClick={() => setActiveHub(hub.id)}
                  className={`relative inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                    active
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {hub.label}
                  {hub.id === 'inventory' && lowStockAlertCount > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                        active
                          ? 'bg-white text-emerald-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {lowStockAlertCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Sync & Logout */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleSync(true)}
              title="Klik untuk sinkronisasi ke server"
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                online
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              {syncing ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : online ? (
                <Wifi className="h-3.5 w-3.5" />
              ) : (
                <WifiOff className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">
                {online
                  ? 'Online'
                  : pendingCount > 0
                  ? `Offline (${pendingCount})`
                  : 'Offline'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              title={`Keluar (${authSession.user.username})`}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Keluar</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-3 py-4 sm:px-6">
        {authSession.user.isDefaultPassword && activeHub !== 'settings' && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 no-print">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>
                Kamu masih memakai password bawaan. Segera ubah demi keamanan toko.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveHub('settings')}
              className="rounded-lg bg-amber-600 px-2.5 py-1 font-bold text-white hover:bg-amber-700"
            >
              Ubah Password
            </button>
          </div>
        )}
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
            <div className="no-scrollbar flex w-full gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 shadow-sm sm:w-fit">
              <button
                type="button"
                onClick={() => setInventorySub('catalog')}
                className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  inventorySub === 'catalog'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Boxes className="h-3.5 w-3.5" />
                Stok Real-Time
              </button>
              <button
                type="button"
                onClick={() => setInventorySub('opname')}
                className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  inventorySub === 'opname'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                Stock Opname
              </button>
              <button
                type="button"
                onClick={() => setInventorySub('params')}
                className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  inventorySub === 'params'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-50'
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
            <div className="no-scrollbar flex w-full gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 shadow-sm sm:w-fit no-print">
              <button
                type="button"
                onClick={() => setReportsSub('analytics')}
                className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  reportsSub === 'analytics'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" />
                Ringkasan & Terlaris
              </button>
              <button
                type="button"
                onClick={() => setReportsSub('sales')}
                className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  reportsSub === 'sales'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                Harian & Bulanan
              </button>
              <button
                type="button"
                onClick={() => setReportsSub('finance')}
                className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  reportsSub === 'finance'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Wallet className="h-3.5 w-3.5" />
                Keuangan & Laci
              </button>
            </div>

            {reportsSub === 'analytics' && (
              <AnalyticsTab
                db={db}
                drawerBalance={drawerBalance}
                onOpenCashier={() => setActiveHub('pos')}
                onOpenSales={() => setReportsSub('sales')}
                onOpenFinance={() => setReportsSub('finance')}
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
            onImportDatabase={handleImportDb}
            onResetTransactions={handleResetTransactions}
            onAuthUpdated={(session) => setAuthSession(session)}
          />
        )}
      </main>

      {/* Mobile App Fixed Bottom Navbar (< md) */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden no-print">
        <div className="mx-auto grid max-w-lg grid-cols-4 px-1 py-1">
          {NAV_HUBS.map((hub) => {
            const Icon = hub.icon;
            const active = activeHub === hub.id;
            return (
              <button
                key={hub.id}
                type="button"
                onClick={() => setActiveHub(hub.id)}
                className={`relative flex min-h-[54px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-bold transition ${
                  active
                    ? 'text-emerald-700'
                    : 'text-slate-500 active:bg-slate-100'
                }`}
              >
                <div
                  className={`flex h-7 w-12 items-center justify-center rounded-full transition ${
                    active ? 'bg-emerald-100 text-emerald-700' : ''
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <span>{hub.mobileLabel}</span>
                {hub.id === 'inventory' && lowStockAlertCount > 0 && (
                  <span className="absolute right-3 top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-extrabold text-white">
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
