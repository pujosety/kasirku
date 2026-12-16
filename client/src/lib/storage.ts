import {
  AppDatabase,
  AuthProfile,
  CashMovement,
  CashMovementType,
  CategoryItem,
  CheckoutItemInput,
  PaymentMethod,
  Product,
  ShiftCloseRecord,
  StockConfig,
  StockMovement,
  StockMovementType,
  StockOpnameEntry,
  StockOpnameSession,
  StoreSettings,
  Transaction,
  WaBotConfig,
  WaMessageLog,
} from '@shared/types';
import { DEMO_STATIC_QRIS, generateDynamicQris, parseQris } from '@shared/qris';
import {
  computeDrawerBalance,
  computeTransactionTotals,
  createDefaultCategories,
  createDefaultStockConfig,
  createSeedProducts,
  resolveCheckoutItems,
} from '@shared/reports';

const DB_KEY = 'kasir_pos_db_v1';
const SERVER_URL_KEY = 'kasir_pos_server_url_v1';
const QUEUE_KEY = 'kasir_pos_sync_queue_v1';
const AUTH_SESSION_KEY = 'kasirku_auth_session_v1';
const OFFLINE_CRED_KEY = 'kasirku_offline_cred_v1';
const DEFAULT_WASMER_URL = 'https://kasirku.wasmer.app';

export interface AuthSession {
  token: string;
  user: AuthProfile;
}

interface OfflineCredentialCache {
  username: string;
  displayName: string;
  isDefaultPassword: boolean;
  verifier: string;
}

let unauthorizedHandler: (() => void) | null = null;
export function setUnauthorizedHandler(fn: (() => void) | null) {
  unauthorizedHandler = fn;
}

async function computeLocalVerifier(username: string, password: string): Promise<string> {
  const raw = `kasirku:${username.trim().toLowerCase()}:${password}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(raw)
    );
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Simple fallback hash for restricted non-HTTPS WebViews
  let h = 5381;
  for (let i = 0; i < raw.length; i++) {
    h = ((h << 5) + h) ^ raw.charCodeAt(i);
  }
  return `fb-${(h >>> 0).toString(16)}`;
}

export function loadAuthSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    return parsed?.token && parsed?.user ? parsed : null;
  } catch {
    return null;
  }
}

export function saveAuthSession(session: AuthSession | null): void {
  if (!session) {
    localStorage.removeItem(AUTH_SESSION_KEY);
  } else {
    localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
  }
}

async function saveOfflineCredential(user: AuthProfile, password: string): Promise<void> {
  const verifier = await computeLocalVerifier(user.username, password);
  const cache: OfflineCredentialCache = {
    username: user.username,
    displayName: user.displayName,
    isDefaultPassword: user.isDefaultPassword,
    verifier,
  };
  localStorage.setItem(OFFLINE_CRED_KEY, JSON.stringify(cache));
}

export async function loginWithServerOrOffline(
  username: string,
  password: string
): Promise<AuthSession> {
  const cleanUser = username.trim();
  if (!cleanUser || !password) {
    throw new Error('Username dan password wajib diisi');
  }

  const base = resolveApiBase();
  if (base !== null) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      let res: Response;
      try {
        res = await fetch(`${base}/api/auth/login`, {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: cleanUser, password }),
        });
      } finally {
        clearTimeout(timer);
      }

      const data = await res.json();
      if (!res.ok) {
        // Explicit auth rejection from server — do not fall back to offline
        const err = new Error(data?.error || 'Username atau password salah') as Error & {
          isAuthRejection?: boolean;
        };
        err.isAuthRejection = true;
        throw err;
      }

      const session = data as AuthSession;
      saveAuthSession(session);
      await saveOfflineCredential(session.user, password);
      return session;
    } catch (err) {
      if ((err as { isAuthRejection?: boolean })?.isAuthRejection) {
        throw err;
      }
      // Network offline / unreachable: allow offline verification if APK
      if (!isPackagedAppOrigin()) {
        throw new Error('Tidak dapat terhubung ke server untuk login');
      }
    }
  }

  // Offline APK verification
  const rawCache = localStorage.getItem(OFFLINE_CRED_KEY);
  const enteredVerifier = await computeLocalVerifier(cleanUser, password);
  if (rawCache) {
    const cached = JSON.parse(rawCache) as OfflineCredentialCache;
    if (
      cached.username.toLowerCase() === cleanUser.toLowerCase() &&
      cached.verifier === enteredVerifier
    ) {
      const session: AuthSession = {
        token: 'offline-session',
        user: {
          username: cached.username,
          displayName: cached.displayName,
          isDefaultPassword: cached.isDefaultPassword,
        },
      };
      saveAuthSession(session);
      return session;
    }
    throw new Error('Username atau password salah');
  }

  // Fresh offline APK before ever contacting server
  if (cleanUser.toLowerCase() === 'desft' && password === 'lal4l1li') {
    const user: AuthProfile = {
      username: 'desft',
      displayName: 'Desft Admin',
      isDefaultPassword: false,
    };
    const session: AuthSession = { token: 'offline-session', user };
    saveAuthSession(session);
    await saveOfflineCredential(user, password);
    return session;
  }

  throw new Error('Username atau password salah');
}

export async function updateAuthCredentialsRemote(input: {
  currentPassword: string;
  newUsername: string;
  newDisplayName: string;
  newPassword?: string;
}): Promise<AuthSession> {
  const data = await apiFetch<AuthSession>('/api/auth/credentials', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
  saveAuthSession(data);
  await saveOfflineCredential(
    data.user,
    input.newPassword && input.newPassword.length > 0
      ? input.newPassword
      : input.currentPassword
  );
  return data;
}

export function logoutSession(): void {
  saveAuthSession(null);
}

export interface SyncOperation {
  id: string;
  type:
    | 'UPSERT_PRODUCT'
    | 'DELETE_PRODUCT'
    | 'CREATE_TRANSACTION'
    | 'VOID_TRANSACTION'
    | 'CREATE_OPNAME'
    | 'UPDATE_SETTINGS'
    | 'UPSERT_CATEGORY'
    | 'DELETE_CATEGORY'
    | 'UPDATE_STOCK_CONFIG'
    | 'ADD_CASH_MOVEMENT'
    | 'DELETE_CASH_MOVEMENT'
    | 'CLOSE_SHIFT'
    | 'RESET_TRANSACTIONS';
  payload: Record<string, unknown>;
  createdAt: string;
}

function defaultSettings(): StoreSettings {
  return {
    storeName: 'KasirKu',
    storeAddress: 'Jl. Merdeka No. 88, Jakarta',
    storePhone: '0812-3456-7890',
    receiptFooter: 'Terima kasih telah berbelanja!',
    taxRate: 0,
    cashierName: 'Kasir 1',
    staticQris: DEMO_STATIC_QRIS,
    updatedAt: new Date().toISOString(),
  };
}

function normalizeDb(parsed: Partial<AppDatabase>): AppDatabase {
  return {
    products: Array.isArray(parsed.products) ? parsed.products : createSeedProducts(),
    transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
    stockOpnames: Array.isArray(parsed.stockOpnames) ? parsed.stockOpnames : [],
    categories:
      Array.isArray(parsed.categories) && parsed.categories.length > 0
        ? parsed.categories
        : createDefaultCategories(),
    stockConfig: {
      ...createDefaultStockConfig(),
      ...(parsed.stockConfig ?? {}),
    },
    cashMovements: Array.isArray(parsed.cashMovements) ? parsed.cashMovements : [],
    shiftCloses: Array.isArray(parsed.shiftCloses) ? parsed.shiftCloses : [],
    stockMovements: Array.isArray(parsed.stockMovements) ? parsed.stockMovements : [],
    settings: { ...defaultSettings(), ...(parsed.settings ?? {}) },
  };
}

function defaultDatabase(): AppDatabase {
  return normalizeDb({});
}

export function isPackagedAppOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const { protocol, hostname } = window.location;
  return (
    protocol === 'file:' ||
    hostname === 'appassets.androidplatform.net' ||
    hostname === 'localhost-assets'
  );
}

export function getSavedServerUrl(): string {
  const saved = localStorage.getItem(SERVER_URL_KEY);
  if (saved !== null) return saved;
  return isPackagedAppOrigin() ? DEFAULT_WASMER_URL : '';
}

export function setSavedServerUrl(url: string): string {
  const cleaned = url.trim().replace(/\/+$/, '');
  localStorage.setItem(SERVER_URL_KEY, cleaned);
  return cleaned;
}

export function resolveApiBase(): string | null {
  const saved = getSavedServerUrl();
  if (saved) return saved;
  if (!isPackagedAppOrigin() && window.location.protocol.startsWith('http')) {
    return '';
  }
  return null;
}

export function loadLocalDb(): AppDatabase {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) {
      return normalizeDb(JSON.parse(raw) as Partial<AppDatabase>);
    }
  } catch {
    // ignore corrupt storage
  }
  const fresh = defaultDatabase();
  saveLocalDb(fresh);
  return fresh;
}

export function saveLocalDb(db: AppDatabase): void {
  localStorage.setItem(DB_KEY, JSON.stringify(db));
}

export function loadSyncQueue(): SyncOperation[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    return raw ? (JSON.parse(raw) as SyncOperation[]) : [];
  } catch {
    return [];
  }
}

function saveSyncQueue(queue: SyncOperation[]): void {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

function enqueueOp(type: SyncOperation['type'], payload: Record<string, unknown>) {
  const queue = loadSyncQueue();
  queue.push({
    id: `op-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type,
    payload,
    createdAt: new Date().toISOString(),
  });
  saveSyncQueue(queue);
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const base = resolveApiBase();
  if (base === null) {
    throw new Error('SERVER_NOT_CONFIGURED');
  }
  const session = loadAuthSession();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${base}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(session?.token && session.token !== 'offline-session'
          ? { Authorization: `Bearer ${session.token}` }
          : {}),
        ...(init?.headers ?? {}),
      },
    });
    const data = await res.json();
    if (res.status === 401) {
      saveAuthSession(null);
      if (unauthorizedHandler) unauthorizedHandler();
      throw new Error(data?.error || 'Sesi berakhir, silakan login ulang');
    }
    if (!res.ok) {
      throw new Error(data?.error || `HTTP ${res.status}`);
    }
    return data as T;
  } finally {
    clearTimeout(timer);
  }
}

function makeStockMovement(
  product: Product,
  type: StockMovementType,
  beforeStock: number,
  afterStock: number,
  reference: string
): StockMovement | null {
  const delta = afterStock - beforeStock;
  if (delta === 0) return null;
  return {
    id: `sm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    productId: product.id,
    productName: product.name,
    sku: product.sku,
    type,
    delta,
    beforeStock,
    afterStock,
    reference,
  };
}

export async function bootstrapData(): Promise<{
  db: AppDatabase;
  online: boolean;
  error?: string;
}> {
  const local = loadLocalDb();
  const base = resolveApiBase();
  if (base === null) {
    return { db: local, online: false };
  }

  try {
    const queue = loadSyncQueue();
    if (queue.length > 0) {
      const synced = await apiFetch<{
        results: { id: string; ok: boolean }[];
        snapshot: AppDatabase;
      }>('/api/sync', {
        method: 'POST',
        body: JSON.stringify({ operations: queue }),
      });
      const failedIds = new Set(synced.results.filter((r) => !r.ok).map((r) => r.id));
      saveSyncQueue(queue.filter((q) => failedIds.has(q.id)));
      const normalized = normalizeDb(synced.snapshot);
      saveLocalDb(normalized);
      return { db: normalized, online: true };
    }

    const remote = await apiFetch<AppDatabase>('/api/bootstrap');
    const normalized = normalizeDb(remote);
    saveLocalDb(normalized);
    return { db: normalized, online: true };
  } catch (err) {
    return {
      db: local,
      online: false,
      error: err instanceof Error ? err.message : 'Mode offline aktif',
    };
  }
}

export async function syncWithServer() {
  return bootstrapData();
}

export async function upsertCategoryLocalAndRemote(
  db: AppDatabase,
  input: Partial<CategoryItem> & { name: string }
): Promise<{ db: AppDatabase; category: CategoryItem; synced: boolean }> {
  const cleanName = input.name.trim();
  if (!cleanName) throw new Error('Nama kategori wajib diisi');
  const nextCategories = db.categories.map((c) => ({ ...c }));
  let nextProducts = db.products.map((p) => ({ ...p }));
  let saved: CategoryItem;

  if (input.id) {
    const idx = nextCategories.findIndex((c) => c.id === input.id);
    if (idx >= 0) {
      const oldName = nextCategories[idx].name;
      saved = {
        ...nextCategories[idx],
        name: cleanName,
        color: input.color || nextCategories[idx].color,
      };
      nextCategories[idx] = saved;
      if (oldName !== cleanName) {
        nextProducts = nextProducts.map((p) =>
          p.category === oldName ? { ...p, category: cleanName } : p
        );
      }
    } else {
      saved = {
        id: input.id,
        name: cleanName,
        color: input.color || 'emerald',
      };
      nextCategories.push(saved);
    }
  } else {
    const dup = nextCategories.find(
      (c) => c.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (dup) {
      saved = dup;
    } else {
      saved = {
        id: `cat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        name: cleanName,
        color: input.color || 'emerald',
      };
      nextCategories.push(saved);
    }
  }

  const nextDb: AppDatabase = {
    ...db,
    categories: nextCategories,
    products: nextProducts,
  };
  saveLocalDb(nextDb);

  try {
    await apiFetch('/api/categories', {
      method: 'POST',
      body: JSON.stringify(saved),
    });
    return { db: nextDb, category: saved, synced: true };
  } catch {
    enqueueOp('UPSERT_CATEGORY', saved as unknown as Record<string, unknown>);
    return { db: nextDb, category: saved, synced: false };
  }
}

export async function deleteCategoryLocalAndRemote(
  db: AppDatabase,
  id: string
): Promise<{ db: AppDatabase; synced: boolean }> {
  const nextDb: AppDatabase = {
    ...db,
    categories: db.categories.filter((c) => c.id !== id),
  };
  saveLocalDb(nextDb);

  try {
    await apiFetch(`/api/categories/${id}`, { method: 'DELETE' });
    return { db: nextDb, synced: true };
  } catch {
    enqueueOp('DELETE_CATEGORY', { id });
    return { db: nextDb, synced: false };
  }
}

export async function updateStockConfigLocalAndRemote(
  db: AppDatabase,
  partial: Partial<StockConfig>
): Promise<{ db: AppDatabase; synced: boolean }> {
  const nextConfig: StockConfig = {
    ...db.stockConfig,
    ...partial,
  };
  const nextDb: AppDatabase = { ...db, stockConfig: nextConfig };
  saveLocalDb(nextDb);

  try {
    await apiFetch('/api/stock-config', {
      method: 'PUT',
      body: JSON.stringify(nextConfig),
    });
    return { db: nextDb, synced: true };
  } catch {
    enqueueOp('UPDATE_STOCK_CONFIG', nextConfig as unknown as Record<string, unknown>);
    return { db: nextDb, synced: false };
  }
}

export async function upsertProductLocalAndRemote(
  db: AppDatabase,
  input: Partial<Product> & {
    name: string;
    price: number;
    stockReason?: 'restock' | 'manual';
  }
): Promise<{ db: AppDatabase; product: Product; synced: boolean }> {
  const now = new Date().toISOString();
  const nextDb: AppDatabase = {
    ...db,
    products: [...db.products],
    categories: [...db.categories],
    stockMovements: [...db.stockMovements],
  };

  const categoryName = (input.category || 'Umum').trim();
  if (
    categoryName &&
    !nextDb.categories.some((c) => c.name.toLowerCase() === categoryName.toLowerCase())
  ) {
    nextDb.categories.push({
      id: `cat-${Date.now().toString(36)}`,
      name: categoryName,
      color: 'emerald',
    });
  }

  const idx = input.id ? nextDb.products.findIndex((p) => p.id === input.id) : -1;
  let savedProduct: Product;

  if (idx >= 0) {
    const beforeStock = nextDb.products[idx].stock;
    const rawNextStock = Math.floor(Number(input.stock ?? beforeStock));
    const clampedStock = nextDb.stockConfig.allowNegativeStock
      ? rawNextStock
      : Math.max(0, rawNextStock);

    savedProduct = {
      ...nextDb.products[idx],
      ...input,
      category: categoryName,
      price: Math.max(0, Math.round(Number(input.price))),
      costPrice: Math.max(
        0,
        Math.round(Number(input.costPrice ?? nextDb.products[idx].costPrice))
      ),
      stock: clampedStock,
      minStock: Math.max(
        0,
        Math.floor(Number(input.minStock ?? nextDb.products[idx].minStock))
      ),
      updatedAt: now,
    };
    nextDb.products[idx] = savedProduct;
    const mv = makeStockMovement(
      savedProduct,
      input.stockReason || (clampedStock > beforeStock ? 'restock' : 'manual'),
      beforeStock,
      clampedStock,
      input.stockReason === 'restock' ? 'Restock Masuk' : 'Penyesuaian Manual'
    );
    if (mv) nextDb.stockMovements.unshift(mv);
  } else {
    const initStock = Math.max(0, Math.floor(Number(input.stock ?? 0)));
    savedProduct = {
      id:
        input.id ||
        `prod-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      sku: (input.sku || `SKU-${Date.now().toString().slice(-5)}`).trim(),
      name: input.name.trim(),
      category: categoryName,
      price: Math.max(0, Math.round(Number(input.price))),
      costPrice: Math.max(0, Math.round(Number(input.costPrice ?? 0))),
      stock: initStock,
      minStock: Math.max(
        0,
        Math.floor(Number(input.minStock ?? nextDb.stockConfig.defaultMinStock))
      ),
      unit: (input.unit || nextDb.stockConfig.units[0] || 'pcs').trim(),
      active: input.active ?? true,
      createdAt: now,
      updatedAt: now,
    };
    nextDb.products.unshift(savedProduct);
    const mv = makeStockMovement(
      savedProduct,
      'restock',
      0,
      initStock,
      'Stok Awal Menu Baru'
    );
    if (mv) nextDb.stockMovements.unshift(mv);
  }

  if (nextDb.stockMovements.length > 500) {
    nextDb.stockMovements.length = 500;
  }
  saveLocalDb(nextDb);

  const serverPayload = { ...savedProduct, stockReason: input.stockReason };
  try {
    if (idx >= 0) {
      await apiFetch<Product>(`/api/products/${savedProduct.id}`, {
        method: 'PUT',
        body: JSON.stringify(serverPayload),
      });
    } else {
      await apiFetch<Product>('/api/products', {
        method: 'POST',
        body: JSON.stringify(serverPayload),
      });
    }
    return { db: nextDb, product: savedProduct, synced: true };
  } catch {
    enqueueOp('UPSERT_PRODUCT', serverPayload as unknown as Record<string, unknown>);
    return { db: nextDb, product: savedProduct, synced: false };
  }
}

export async function deleteProductLocalAndRemote(
  db: AppDatabase,
  productId: string
): Promise<{ db: AppDatabase; synced: boolean }> {
  const nextDb: AppDatabase = {
    ...db,
    products: db.products.filter((p) => p.id !== productId),
  };
  saveLocalDb(nextDb);

  try {
    await apiFetch(`/api/products/${productId}`, { method: 'DELETE' });
    return { db: nextDb, synced: true };
  } catch {
    enqueueOp('DELETE_PRODUCT', { id: productId });
    return { db: nextDb, synced: false };
  }
}

export interface CheckoutInput {
  items: CheckoutItemInput[];
  discount: number;
  taxRate: number;
  paymentMethod: PaymentMethod;
  amountPaid: number;
  customerName?: string;
  note?: string;
  qrisPayload?: string;
}

export async function checkoutLocalAndRemote(
  db: AppDatabase,
  input: CheckoutInput
): Promise<{ db: AppDatabase; transaction: Transaction; synced: boolean }> {
  const nextProducts = db.products.map((p) => ({ ...p }));
  const nextMovements = [...db.stockMovements];
  const resolvedItems = resolveCheckoutItems(
    nextProducts,
    input.items,
    db.stockConfig.allowNegativeStock
  );

  const totals = computeTransactionTotals(resolvedItems, input.discount, input.taxRate);
  if (input.paymentMethod === 'cash' && input.amountPaid < totals.total) {
    throw new Error('Nominal tunai kurang dari total tagihan');
  }

  const now = new Date().toISOString();
  const invoiceNo = `INV-${now.slice(0, 10).replace(/-/g, '')}-${String(
    db.transactions.length + 1
  ).padStart(4, '0')}`;

  let qrisPayload = input.qrisPayload;
  if (
    input.paymentMethod === 'qris' &&
    !qrisPayload &&
    totals.total > 0 &&
    db.settings.staticQris
  ) {
    qrisPayload = generateDynamicQris(db.settings.staticQris, totals.total, {
      billNumber: invoiceNo,
    });
  }

  for (const { product, qty, deductStock } of resolvedItems) {
    if (deductStock) {
      const before = product.stock;
      product.stock -= qty;
      product.updatedAt = now;
      const mv = makeStockMovement(product, 'sale', before, product.stock, invoiceNo);
      if (mv) nextMovements.unshift(mv);
    }
  }
  if (nextMovements.length > 500) nextMovements.length = 500;

  const tx: Transaction = {
    id: `tx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    invoiceNo,
    createdAt: now,
    items: totals.items,
    subtotal: totals.subtotal,
    discount: totals.discount,
    taxRate: totals.taxRate,
    taxAmount: totals.taxAmount,
    total: totals.total,
    totalCost: totals.totalCost,
    paymentMethod: input.paymentMethod,
    amountPaid: input.paymentMethod === 'qris' ? totals.total : Math.round(input.amountPaid),
    changeAmount:
      input.paymentMethod === 'cash'
        ? Math.max(0, Math.round(input.amountPaid) - totals.total)
        : 0,
    qrisPayload,
    cashierName: db.settings.cashierName || 'Kasir',
    customerName: input.customerName?.trim() || undefined,
    note: input.note,
    status: 'completed',
  };

  const nextDb: AppDatabase = {
    ...db,
    products: nextProducts,
    transactions: [tx, ...db.transactions],
    stockMovements: nextMovements,
  };
  saveLocalDb(nextDb);

  const serverPayload = {
    id: tx.id,
    invoiceNo: tx.invoiceNo,
    createdAt: tx.createdAt,
    items: input.items,
    discount: input.discount,
    taxRate: input.taxRate,
    paymentMethod: input.paymentMethod,
    amountPaid: tx.amountPaid,
    cashierName: tx.cashierName,
    customerName: tx.customerName,
    note: input.note,
    qrisPayload,
  };

  try {
    await apiFetch<Transaction>('/api/transactions', {
      method: 'POST',
      body: JSON.stringify(serverPayload),
    });
    return { db: nextDb, transaction: tx, synced: true };
  } catch {
    enqueueOp('CREATE_TRANSACTION', serverPayload);
    return { db: nextDb, transaction: tx, synced: false };
  }
}

export async function voidTransactionLocalAndRemote(
  db: AppDatabase,
  txId: string,
  reason = 'Dibatalkan kasir'
): Promise<{ db: AppDatabase; synced: boolean }> {
  const nextProducts = db.products.map((p) => ({ ...p }));
  const nextTx = db.transactions.map((t) => ({ ...t }));
  const nextMovements = [...db.stockMovements];
  const target = nextTx.find((t) => t.id === txId);
  if (!target) throw new Error('Transaksi tidak ditemukan');
  if (target.status === 'voided') return { db, synced: true };

  for (const item of target.items) {
    const prod = nextProducts.find((p) => p.id === item.productId);
    if (prod) {
      const before = prod.stock;
      prod.stock += item.qty;
      prod.updatedAt = new Date().toISOString();
      const mv = makeStockMovement(
        prod,
        'void',
        before,
        prod.stock,
        `VOID ${target.invoiceNo}`
      );
      if (mv) nextMovements.unshift(mv);
    }
  }
  target.status = 'voided';
  target.voidedAt = new Date().toISOString();
  target.voidReason = reason;

  const nextDb: AppDatabase = {
    ...db,
    products: nextProducts,
    transactions: nextTx,
    stockMovements: nextMovements.slice(0, 500),
  };
  saveLocalDb(nextDb);

  try {
    await apiFetch(`/api/transactions/${txId}/void`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    return { db: nextDb, synced: true };
  } catch {
    enqueueOp('VOID_TRANSACTION', { id: txId, reason });
    return { db: nextDb, synced: false };
  }
}

export async function createStockOpnameLocalAndRemote(
  db: AppDatabase,
  input: {
    officerName: string;
    note?: string;
    counts: { productId: string; physicalStock: number }[];
  }
): Promise<{ db: AppDatabase; session: StockOpnameSession; synced: boolean }> {
  const now = new Date().toISOString();
  const nextProducts = db.products.map((p) => ({ ...p }));
  const nextMovements = [...db.stockMovements];
  const code = `OPN-${now.slice(0, 10).replace(/-/g, '')}-${String(
    db.stockOpnames.length + 1
  ).padStart(3, '0')}`;
  const entries: StockOpnameEntry[] = [];
  let discrepancyCount = 0;
  let totalVarianceValue = 0;

  for (const c of input.counts) {
    const prod = nextProducts.find((p) => p.id === c.productId);
    if (!prod) continue;
    const physicalStock = Math.max(0, Math.floor(c.physicalStock));
    const systemStock = prod.stock;
    const variance = physicalStock - systemStock;
    const varianceValue = variance * prod.costPrice;
    if (variance !== 0) {
      discrepancyCount += 1;
      const mv = makeStockMovement(prod, 'opname', systemStock, physicalStock, code);
      if (mv) nextMovements.unshift(mv);
    }
    totalVarianceValue += varianceValue;

    entries.push({
      productId: prod.id,
      sku: prod.sku,
      productName: prod.name,
      unit: prod.unit,
      systemStock,
      physicalStock,
      variance,
      costPrice: prod.costPrice,
      varianceValue,
    });
    prod.stock = physicalStock;
    prod.updatedAt = now;
  }

  const session: StockOpnameSession = {
    id: `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    code,
    createdAt: now,
    officerName: input.officerName.trim() || 'Admin',
    note: input.note?.trim(),
    totalItems: entries.length,
    discrepancyCount,
    totalVarianceValue,
    entries,
  };

  const nextDb: AppDatabase = {
    ...db,
    products: nextProducts,
    stockOpnames: [session, ...db.stockOpnames],
    stockMovements: nextMovements.slice(0, 500),
  };
  saveLocalDb(nextDb);

  const serverPayload = {
    id: session.id,
    createdAt: session.createdAt,
    officerName: session.officerName,
    note: session.note,
    counts: input.counts,
  };

  try {
    await apiFetch('/api/stock-opname', {
      method: 'POST',
      body: JSON.stringify(serverPayload),
    });
    return { db: nextDb, session, synced: true };
  } catch {
    enqueueOp('CREATE_OPNAME', serverPayload);
    return { db: nextDb, session, synced: false };
  }
}

export async function addCashMovementLocalAndRemote(
  db: AppDatabase,
  input: {
    type: CashMovementType;
    amount: number;
    description: string;
    operatorName?: string;
  }
): Promise<{ db: AppDatabase; movement: CashMovement; synced: boolean }> {
  const amount = Math.round(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Nominal mutasi kas harus lebih besar dari Rp 0');
  }

  const movement: CashMovement = {
    id: `cm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    type: input.type,
    amount,
    description: input.description.trim() || 'Mutasi Kas',
    operatorName: (input.operatorName || db.settings.cashierName || 'Kasir').trim(),
  };

  const nextDb: AppDatabase = {
    ...db,
    cashMovements: [movement, ...db.cashMovements],
  };
  saveLocalDb(nextDb);

  try {
    await apiFetch('/api/cash-movements', {
      method: 'POST',
      body: JSON.stringify(movement),
    });
    return { db: nextDb, movement, synced: true };
  } catch {
    enqueueOp('ADD_CASH_MOVEMENT', movement as unknown as Record<string, unknown>);
    return { db: nextDb, movement, synced: false };
  }
}

export async function deleteCashMovementLocalAndRemote(
  db: AppDatabase,
  id: string
): Promise<{ db: AppDatabase; synced: boolean }> {
  const nextDb: AppDatabase = {
    ...db,
    cashMovements: db.cashMovements.filter((m) => m.id !== id),
  };
  saveLocalDb(nextDb);

  try {
    await apiFetch(`/api/cash-movements/${id}`, { method: 'DELETE' });
    return { db: nextDb, synced: true };
  } catch {
    enqueueOp('DELETE_CASH_MOVEMENT', { id });
    return { db: nextDb, synced: false };
  }
}

export async function closeShiftLocalAndRemote(
  db: AppDatabase,
  input: {
    physicalCash: number;
    operatorName?: string;
    note?: string;
  }
): Promise<{ db: AppDatabase; record: ShiftCloseRecord; synced: boolean }> {
  const systemCash = computeDrawerBalance(db);
  const physicalCash = Math.max(0, Math.round(Number(input.physicalCash)));
  const record: ShiftCloseRecord = {
    id: `sh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    operatorName: (input.operatorName || db.settings.cashierName || 'Kasir').trim(),
    systemCash,
    physicalCash,
    variance: physicalCash - systemCash,
    note: input.note?.trim() || undefined,
  };

  const nextDb: AppDatabase = {
    ...db,
    shiftCloses: [record, ...db.shiftCloses],
  };
  saveLocalDb(nextDb);

  try {
    await apiFetch('/api/shift-close', {
      method: 'POST',
      body: JSON.stringify(record),
    });
    return { db: nextDb, record, synced: true };
  } catch {
    enqueueOp('CLOSE_SHIFT', record as unknown as Record<string, unknown>);
    return { db: nextDb, record, synced: false };
  }
}

export async function resetDemoTransactionsLocalAndRemote(
  db: AppDatabase
): Promise<{ db: AppDatabase; synced: boolean }> {
  const nextDb: AppDatabase = {
    ...db,
    transactions: [],
    cashMovements: [],
    shiftCloses: [],
    stockMovements: [],
    stockOpnames: [],
  };
  saveLocalDb(nextDb);

  try {
    await apiFetch('/api/reset-transactions', { method: 'POST' });
    return { db: nextDb, synced: true };
  } catch {
    enqueueOp('RESET_TRANSACTIONS', {});
    return { db: nextDb, synced: false };
  }
}

export async function saveSettingsLocalAndRemote(
  db: AppDatabase,
  partial: Partial<StoreSettings>
): Promise<{ db: AppDatabase; synced: boolean }> {
  if (partial.staticQris !== undefined && partial.staticQris.trim() !== '') {
    const parsed = parseQris(partial.staticQris);
    if (!parsed.valid) {
      throw new Error(parsed.error || 'Format QRIS statis tidak valid');
    }
  }

  const nextSettings: StoreSettings = {
    ...db.settings,
    ...partial,
    updatedAt: new Date().toISOString(),
  };
  const nextDb: AppDatabase = { ...db, settings: nextSettings };
  saveLocalDb(nextDb);

  try {
    await apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(nextSettings),
    });
    return { db: nextDb, synced: true };
  } catch {
    enqueueOp('UPDATE_SETTINGS', nextSettings as unknown as Record<string, unknown>);
    return { db: nextDb, synced: false };
  }
}

export async function fetchWaConfigRemote(): Promise<WaBotConfig> {
  return apiFetch<WaBotConfig>('/api/wa/config');
}

export async function saveWaConfigRemote(
  partial: Partial<WaBotConfig>
): Promise<WaBotConfig> {
  return apiFetch<WaBotConfig>('/api/wa/config', {
    method: 'PUT',
    body: JSON.stringify(partial),
  });
}

export async function fetchWaLogsRemote(): Promise<WaMessageLog[]> {
  return apiFetch<WaMessageLog[]>('/api/wa/logs');
}

export async function sendWaTestNotifyRemote(
  target?: string
): Promise<{ ok: boolean; recipient: string }> {
  return apiFetch<{ ok: boolean; recipient: string }>('/api/wa/test-notify', {
    method: 'POST',
    body: JSON.stringify({ target }),
  });
}

export async function simulateWaOrderRemote(input: {
  text?: string;
  audioBase64?: string;
  mimeType?: string;
  commit?: boolean;
}): Promise<{
  ok: boolean;
  transcript?: string;
  replyText?: string;
  parsed?: {
    matched: boolean;
    matchedSummary: { name: string; qty: number; price: number }[];
    unmatchedSegments: string[];
    paymentMethod: PaymentMethod;
    customerName?: string;
    note?: string;
    reason?: string;
  } | null;
  transaction?: Transaction | null;
}> {
  return apiFetch('/api/wa/simulate', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
