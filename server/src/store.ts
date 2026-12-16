import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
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
} from '../../shared/types';
import {
  formatNewTxNotification,
  normalizeWaPhone,
} from '../../shared/waParser';
import { sendWhatsAppMessage } from './whatsapp';
import {
  AuthUserRecord,
  createDefaultAuthUser,
  hashPassword,
  signAuthToken,
  verifyAuthToken,
  verifyPassword,
} from './auth';
import { DEMO_STATIC_QRIS, generateDynamicQris, parseQris } from '../../shared/qris';
import {
  computeDrawerBalance,
  computeTransactionTotals,
  createDefaultCategories,
  createDefaultStockConfig,
  createSeedProducts,
  resolveCheckoutItems,
} from '../../shared/reports';
import { getMysqlConfigFromEnv, MysqlPersistence } from './mysql';

export interface CreateTransactionInput {
  id?: string;
  invoiceNo?: string;
  createdAt?: string;
  items: CheckoutItemInput[];
  discount?: number;
  taxRate?: number;
  paymentMethod: PaymentMethod;
  amountPaid: number;
  cashierName?: string;
  customerName?: string;
  note?: string;
  qrisPayload?: string;
}

export interface CreateStockOpnameInput {
  id?: string;
  createdAt?: string;
  officerName: string;
  note?: string;
  counts: { productId: string; physicalStock: number }[];
}

export class AppStore {
  private dataDir: string;
  private dbPath: string;
  private authPath: string;
  private waPath: string;
  private db: AppDatabase;
  private authUser: AuthUserRecord;
  private authSecret: string;
  private waConfig: WaBotConfig;
  private waLogs: WaMessageLog[];
  private mysql: MysqlPersistence | null = null;
  private dbEngine: 'mysql' | 'file' = 'file';
  private mysqlError: string | undefined;

  constructor(dataDir?: string) {
    this.dataDir =
      dataDir ||
      process.env.DATA_DIR ||
      path.resolve(process.cwd(), 'data');
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
    this.dbPath = path.join(this.dataDir, 'db.json');
    this.authPath = path.join(this.dataDir, 'auth.json');
    this.waPath = path.join(this.dataDir, 'wa.json');
    this.db = this.loadFile();
    const loadedAuth = this.loadAuthFile();
    this.authUser = loadedAuth.authUser;
    this.authSecret = loadedAuth.authSecret;
    const loadedWa = this.loadWaFile();
    this.waConfig = loadedWa.waConfig;
    this.waLogs = loadedWa.waLogs;
  }

  private createDefaultWaConfig(): WaBotConfig {
    return {
      enabled: false,
      provider: 'generic',
      apiUrl: '',
      apiToken: '',
      phoneNumberId: '',
      callmebotApiKey: '',
      webhookSecret: crypto.randomBytes(12).toString('hex'),
      notifyOnNewTx: true,
      notifyNumbers: [],
      allowOrderFromWa: true,
      allowedOrderNumbers: [],
      allowPublicOrder: false,
      defaultPaymentMethod: 'cash',
      sttProvider: 'groq',
      sttApiUrl: 'https://api.groq.com/openai/v1/audio/transcriptions',
      sttApiKey: '',
      sttModel: 'whisper-large-v3-turbo',
      updatedAt: new Date().toISOString(),
    };
  }

  private loadWaFile(): { waConfig: WaBotConfig; waLogs: WaMessageLog[] } {
    if (fs.existsSync(this.waPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(this.waPath, 'utf8')) as {
          waConfig?: Partial<WaBotConfig>;
          waLogs?: WaMessageLog[];
        };
        return {
          waConfig: { ...this.createDefaultWaConfig(), ...(raw.waConfig ?? {}) },
          waLogs: Array.isArray(raw.waLogs) ? raw.waLogs : [],
        };
      } catch {
        // fallback
      }
    }
    const fresh = { waConfig: this.createDefaultWaConfig(), waLogs: [] };
    this.saveWaFile(fresh.waConfig, fresh.waLogs);
    return fresh;
  }

  private saveWaFile(
    waConfig: WaBotConfig = this.waConfig,
    waLogs: WaMessageLog[] = this.waLogs
  ): void {
    const tmp = `${this.waPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ waConfig, waLogs }, null, 2), 'utf8');
    fs.renameSync(tmp, this.waPath);
  }

  private loadAuthFile(): { authUser: AuthUserRecord; authSecret: string } {
    if (fs.existsSync(this.authPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(this.authPath, 'utf8')) as {
          authUser?: AuthUserRecord;
          authSecret?: string;
        };
        if (raw.authUser && raw.authSecret) {
          if (
            raw.authUser.username === 'admin' &&
            raw.authUser.isDefaultPassword === true
          ) {
            const migrated = createDefaultAuthUser();
            this.saveAuthFile(migrated, raw.authSecret);
            return { authUser: migrated, authSecret: raw.authSecret };
          }
          return { authUser: raw.authUser, authSecret: raw.authSecret };
        }
      } catch {
        // fallback
      }
    }
    const fresh = {
      authUser: createDefaultAuthUser(),
      authSecret: process.env.AUTH_SECRET || crypto.randomBytes(32).toString('hex'),
    };
    this.saveAuthFile(fresh.authUser, fresh.authSecret);
    return fresh;
  }

  private saveAuthFile(authUser: AuthUserRecord, authSecret: string): void {
    const tmp = `${this.authPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ authUser, authSecret }, null, 2), 'utf8');
    fs.renameSync(tmp, this.authPath);
  }

  private defaultSettings(): StoreSettings {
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

  private createFreshDatabase(): AppDatabase {
    return {
      products: createSeedProducts(),
      transactions: [],
      stockOpnames: [],
      categories: createDefaultCategories(),
      stockConfig: createDefaultStockConfig(),
      cashMovements: [],
      shiftCloses: [],
      stockMovements: [],
      settings: this.defaultSettings(),
    };
  }

  private loadFile(): AppDatabase {
    if (fs.existsSync(this.dbPath)) {
      try {
        const raw = fs.readFileSync(this.dbPath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<AppDatabase>;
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
          stockMovements: Array.isArray(parsed.stockMovements)
            ? parsed.stockMovements
            : [],
          settings: { ...this.defaultSettings(), ...(parsed.settings ?? {}) },
        };
      } catch {
        // Fallback to fresh seed if corrupted
      }
    }
    const fresh = this.createFreshDatabase();
    this.saveFile(fresh);
    return fresh;
  }

  private saveFile(nextDb: AppDatabase = this.db): void {
    const tmpPath = `${this.dbPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(nextDb, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.dbPath);
  }

  async init(): Promise<void> {
    const cfg = getMysqlConfigFromEnv();
    if (!cfg) {
      this.dbEngine = 'file';
      return;
    }

    try {
      const client = new MysqlPersistence(cfg);
      await client.initSchema();
      const hasData = await client.hasAnyData();
      if (!hasData) {
        const fresh = this.createFreshDatabase();
        await client.saveFullDatabase(fresh);
        this.db = fresh;
      } else {
        this.db = await client.loadDatabase({
          settings: this.defaultSettings(),
          stockConfig: createDefaultStockConfig(),
          categories: createDefaultCategories(),
        });
      }
      // Load or initialize authUser & authSecret in MySQL kasirku_kv
      const remoteUser = await client.getKv<AuthUserRecord>('authUser');
      const remoteSecret = await client.getKv<string>('authSecret');
      if (remoteUser && remoteSecret) {
        if (
          remoteUser.username === 'admin' &&
          remoteUser.isDefaultPassword === true
        ) {
          this.authUser = createDefaultAuthUser();
          this.authSecret = remoteSecret;
          await client.saveKv('authUser', this.authUser);
        } else {
          this.authUser = remoteUser;
          this.authSecret = remoteSecret;
        }
      } else {
        this.authUser = remoteUser ?? createDefaultAuthUser();
        this.authSecret =
          remoteSecret ?? (process.env.AUTH_SECRET || crypto.randomBytes(32).toString('hex'));
        await client.saveKv('authUser', this.authUser);
        await client.saveKv('authSecret', this.authSecret);
      }
      const remoteWaCfg = await client.getKv<Partial<WaBotConfig>>('waConfig');
      const remoteWaLogs = await client.getKv<WaMessageLog[]>('waLogs');
      if (remoteWaCfg) {
        this.waConfig = { ...this.createDefaultWaConfig(), ...remoteWaCfg };
      } else {
        await client.saveKv('waConfig', this.waConfig);
      }
      if (Array.isArray(remoteWaLogs)) {
        this.waLogs = remoteWaLogs.slice(0, 50);
      }
      this.mysql = client;
      this.dbEngine = 'mysql';
      this.mysqlError = undefined;
    } catch (err) {
      this.mysqlError = err instanceof Error ? err.message : 'MySQL connection error';
      console.error('MySQL init failed, falling back to file store:', this.mysqlError);
      this.mysql = null;
      this.dbEngine = 'file';
    }
  }

  async refreshFromRemote(): Promise<void> {
    if (!this.mysql) return;
    this.db = await this.mysql.loadDatabase({
      settings: this.defaultSettings(),
      stockConfig: createDefaultStockConfig(),
      categories: createDefaultCategories(),
    });
    const remoteUser = await this.mysql.getKv<AuthUserRecord>('authUser');
    const remoteSecret = await this.mysql.getKv<string>('authSecret');
    const remoteWaCfg = await this.mysql.getKv<Partial<WaBotConfig>>('waConfig');
    const remoteWaLogs = await this.mysql.getKv<WaMessageLog[]>('waLogs');
    if (remoteUser) this.authUser = remoteUser;
    if (remoteSecret) this.authSecret = remoteSecret;
    if (remoteWaCfg) {
      this.waConfig = { ...this.createDefaultWaConfig(), ...remoteWaCfg };
    }
    if (Array.isArray(remoteWaLogs)) {
      this.waLogs = remoteWaLogs.slice(0, 50);
    }
  }

  private getAuthProfile(): AuthProfile {
    return {
      username: this.authUser.username,
      displayName: this.authUser.displayName,
      isDefaultPassword: this.authUser.isDefaultPassword,
    };
  }

  async login(
    username: string,
    password: string
  ): Promise<{ token: string; user: AuthProfile }> {
    await this.refreshFromRemote();
    const cleanUser = username.trim().toLowerCase();
    if (
      cleanUser !== this.authUser.username.toLowerCase() ||
      !verifyPassword(password, this.authUser.passwordHash)
    ) {
      throw new Error('Username atau password salah');
    }
    const token = signAuthToken(this.authUser, this.authSecret);
    return { token, user: this.getAuthProfile() };
  }

  async verifySessionToken(token: string): Promise<AuthProfile | null> {
    if (!token) return null;
    if (!verifyAuthToken(token, this.authSecret)) {
      if (this.mysql) {
        await this.refreshFromRemote();
        if (!verifyAuthToken(token, this.authSecret)) return null;
      } else {
        return null;
      }
    }
    return this.getAuthProfile();
  }

  async updateAuthCredentials(input: {
    currentPassword: string;
    newUsername?: string;
    newDisplayName?: string;
    newPassword?: string;
  }): Promise<{ token: string; user: AuthProfile }> {
    await this.refreshFromRemote();
    if (!verifyPassword(input.currentPassword || '', this.authUser.passwordHash)) {
      throw new Error('Password saat ini tidak cocok');
    }
    const nextUsername = (input.newUsername ?? this.authUser.username).trim();
    if (nextUsername.length < 3) {
      throw new Error('Username minimal 3 karakter');
    }
    const nextDisplayName =
      (input.newDisplayName ?? this.authUser.displayName).trim() || nextUsername;

    let nextPasswordHash = this.authUser.passwordHash;
    let nextIsDefault = this.authUser.isDefaultPassword;
    if (input.newPassword && input.newPassword.length > 0) {
      if (input.newPassword.length < 4) {
        throw new Error('Password / PIN baru minimal 4 karakter');
      }
      nextPasswordHash = hashPassword(input.newPassword);
      nextIsDefault = false;
    }

    this.authUser = {
      username: nextUsername,
      displayName: nextDisplayName,
      passwordHash: nextPasswordHash,
      isDefaultPassword: nextIsDefault,
      updatedAt: new Date().toISOString(),
    };

    if (this.mysql) {
      await this.mysql.saveKv('authUser', this.authUser);
    } else {
      this.saveAuthFile(this.authUser, this.authSecret);
    }

    const token = signAuthToken(this.authUser, this.authSecret);
    return { token, user: this.getAuthProfile() };
  }

  getDbStatus(): { engine: 'mysql' | 'file'; error?: string } {
    return { engine: this.dbEngine, error: this.mysqlError };
  }

  async close(): Promise<void> {
    if (this.mysql) {
      await this.mysql.close();
      this.mysql = null;
    }
  }

  private async recordStockMovement(
    product: Product,
    type: StockMovementType,
    beforeStock: number,
    afterStock: number,
    reference: string
  ): Promise<void> {
    const delta = afterStock - beforeStock;
    if (delta === 0) return;
    const entry: StockMovement = {
      id: `sm-${crypto.randomUUID().slice(0, 8)}`,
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
    this.db.stockMovements.unshift(entry);
    if (this.db.stockMovements.length > 500) {
      this.db.stockMovements.length = 500;
    }
    if (this.mysql) {
      await this.mysql.insertStockMovement(entry);
    }
  }

  getSnapshot(): AppDatabase {
    return this.db;
  }

  async upsertCategory(
    input: Partial<CategoryItem> & { name: string }
  ): Promise<CategoryItem> {
    await this.refreshFromRemote();
    const cleanName = input.name.trim();
    if (!cleanName) {
      throw new Error('Nama kategori wajib diisi');
    }
    const color = input.color || 'emerald';
    if (input.id) {
      const idx = this.db.categories.findIndex((c) => c.id === input.id);
      if (idx >= 0) {
        const oldName = this.db.categories[idx].name;
        const updated: CategoryItem = {
          ...this.db.categories[idx],
          name: cleanName,
          color,
        };
        this.db.categories[idx] = updated;
        if (oldName !== cleanName) {
          for (const p of this.db.products) {
            if (p.category === oldName) p.category = cleanName;
          }
          if (this.mysql) {
            await this.mysql.renameProductsCategory(oldName, cleanName);
          }
        }
        if (this.mysql) await this.mysql.upsertCategory(updated);
        else this.saveFile();
        return updated;
      }
    }

    const dup = this.db.categories.find(
      (c) => c.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (dup) return dup;

    const created: CategoryItem = {
      id: input.id || `cat-${crypto.randomUUID().slice(0, 8)}`,
      name: cleanName,
      color,
    };
    this.db.categories.push(created);
    if (this.mysql) await this.mysql.upsertCategory(created);
    else this.saveFile();
    return created;
  }

  async deleteCategory(id: string): Promise<boolean> {
    await this.refreshFromRemote();
    const idx = this.db.categories.findIndex((c) => c.id === id);
    if (idx < 0) return false;
    this.db.categories.splice(idx, 1);
    if (this.mysql) await this.mysql.deleteCategory(id);
    else this.saveFile();
    return true;
  }

  async updateStockConfig(partial: Partial<StockConfig>): Promise<StockConfig> {
    await this.refreshFromRemote();
    const nextUnits = Array.isArray(partial.units)
      ? partial.units.map((u) => u.trim()).filter(Boolean)
      : this.db.stockConfig.units;
    const nextPresets = Array.isArray(partial.stockPresets)
      ? Array.from(
          new Set(
            partial.stockPresets
              .map((n) => Math.max(0, Math.floor(Number(n))))
              .filter((n) => Number.isFinite(n))
          )
        ).sort((a, b) => a - b)
      : this.db.stockConfig.stockPresets;

    this.db.stockConfig = {
      defaultMinStock: Math.max(
        0,
        Math.floor(Number(partial.defaultMinStock ?? this.db.stockConfig.defaultMinStock))
      ),
      units: nextUnits.length > 0 ? nextUnits : ['pcs'],
      stockPresets: nextPresets.length > 0 ? nextPresets : [0, 10, 25, 50],
      allowNegativeStock: Boolean(
        partial.allowNegativeStock ?? this.db.stockConfig.allowNegativeStock
      ),
    };
    if (this.mysql) await this.mysql.saveKv('stockConfig', this.db.stockConfig);
    else this.saveFile();
    return this.db.stockConfig;
  }

  async upsertProduct(
    input: Partial<Product> & {
      name: string;
      price: number;
      stockReason?: 'restock' | 'manual';
    },
    id?: string
  ): Promise<Product> {
    await this.refreshFromRemote();
    const now = new Date().toISOString();
    const targetId = id || input.id;
    const existingIdx = targetId
      ? this.db.products.findIndex((p) => p.id === targetId)
      : -1;

    const categoryName = (input.category || 'Umum').trim();
    if (
      categoryName &&
      !this.db.categories.some(
        (c) => c.name.toLowerCase() === categoryName.toLowerCase()
      )
    ) {
      const newCat: CategoryItem = {
        id: `cat-${crypto.randomUUID().slice(0, 6)}`,
        name: categoryName,
        color: 'emerald',
      };
      this.db.categories.push(newCat);
      if (this.mysql) await this.mysql.upsertCategory(newCat);
    }

    if (existingIdx >= 0) {
      const current = this.db.products[existingIdx];
      const beforeStock = current.stock;
      const nextStock = Math.floor(Number(input.stock ?? current.stock));
      const updated: Product = {
        ...current,
        ...input,
        id: current.id,
        category: categoryName,
        price: Math.max(0, Math.round(Number(input.price ?? current.price))),
        costPrice: Math.max(0, Math.round(Number(input.costPrice ?? current.costPrice))),
        stock: this.db.stockConfig.allowNegativeStock
          ? nextStock
          : Math.max(0, nextStock),
        minStock: Math.max(0, Math.floor(Number(input.minStock ?? current.minStock))),
        updatedAt: now,
      };
      this.db.products[existingIdx] = updated;
      if (updated.stock !== beforeStock) {
        const type: StockMovementType =
          input.stockReason || (updated.stock > beforeStock ? 'restock' : 'manual');
        await this.recordStockMovement(
          updated,
          type,
          beforeStock,
          updated.stock,
          type === 'restock' ? 'Restock Masuk' : 'Penyesuaian Manual'
        );
      }
      if (this.mysql) await this.mysql.upsertProduct(updated);
      else this.saveFile();
      return updated;
    }

    const initStock = Math.max(0, Math.floor(Number(input.stock ?? 0)));
    const created: Product = {
      id: targetId || `prod-${crypto.randomUUID().slice(0, 8)}`,
      sku: (input.sku || `SKU-${Date.now().toString().slice(-5)}`).trim(),
      name: input.name.trim(),
      category: categoryName,
      price: Math.max(0, Math.round(Number(input.price))),
      costPrice: Math.max(0, Math.round(Number(input.costPrice ?? 0))),
      stock: initStock,
      minStock: Math.max(
        0,
        Math.floor(Number(input.minStock ?? this.db.stockConfig.defaultMinStock))
      ),
      unit: (input.unit || this.db.stockConfig.units[0] || 'pcs').trim(),
      active: input.active ?? true,
      createdAt: now,
      updatedAt: now,
    };
    this.db.products.unshift(created);
    if (initStock > 0) {
      await this.recordStockMovement(created, 'restock', 0, initStock, 'Stok Awal Menu Baru');
    }
    if (this.mysql) await this.mysql.upsertProduct(created);
    else this.saveFile();
    return created;
  }

  async deleteProduct(id: string): Promise<boolean> {
    await this.refreshFromRemote();
    const idx = this.db.products.findIndex((p) => p.id === id);
    if (idx < 0) return false;
    this.db.products.splice(idx, 1);
    if (this.mysql) await this.mysql.deleteProduct(id);
    else this.saveFile();
    return true;
  }

  async createTransaction(input: CreateTransactionInput): Promise<Transaction> {
    await this.refreshFromRemote();
    if (!input.items || input.items.length === 0) {
      throw new Error('Keranjang belanja masih kosong');
    }

    if (input.id) {
      const existing = this.db.transactions.find((t) => t.id === input.id);
      if (existing) return existing;
    }

    const resolvedItems = resolveCheckoutItems(
      this.db.products,
      input.items,
      this.db.stockConfig.allowNegativeStock
    );

    const taxRate = input.taxRate ?? this.db.settings.taxRate ?? 0;
    const totals = computeTransactionTotals(
      resolvedItems,
      input.discount ?? 0,
      taxRate
    );

    if (input.paymentMethod === 'cash' && input.amountPaid < totals.total) {
      throw new Error('Nominal pembayaran tunai kurang dari total tagihan');
    }

    const amountPaid =
      input.paymentMethod === 'qris' ? totals.total : Math.round(input.amountPaid);
    const changeAmount =
      input.paymentMethod === 'cash' ? Math.max(0, amountPaid - totals.total) : 0;

    const now = input.createdAt || new Date().toISOString();
    const invoiceNo =
      input.invoiceNo ||
      `INV-${now.slice(0, 10).replace(/-/g, '')}-${String(
        this.db.transactions.length + 1
      ).padStart(4, '0')}`;

    let qrisPayload = input.qrisPayload;
    if (input.paymentMethod === 'qris' && !qrisPayload && totals.total > 0) {
      if (this.db.settings.staticQris) {
        qrisPayload = generateDynamicQris(this.db.settings.staticQris, totals.total, {
          billNumber: invoiceNo,
        });
      }
    }

    for (const { product, qty, deductStock } of resolvedItems) {
      if (deductStock) {
        const before = product.stock;
        product.stock -= qty;
        product.updatedAt = now;
        await this.recordStockMovement(product, 'sale', before, product.stock, invoiceNo);
        if (this.mysql) await this.mysql.upsertProduct(product);
      }
    }

    const tx: Transaction = {
      id: input.id || `tx-${crypto.randomUUID().slice(0, 10)}`,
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
      amountPaid,
      changeAmount,
      qrisPayload,
      cashierName: input.cashierName || this.db.settings.cashierName || 'Kasir',
      customerName: input.customerName?.trim() || undefined,
      note: input.note,
      status: 'completed',
    };

    this.db.transactions.unshift(tx);
    if (this.mysql) await this.mysql.upsertTransaction(tx);
    else this.saveFile();

    // Non-blocking auto-notify WhatsApp subscribers when enabled
    if (
      this.waConfig.enabled &&
      this.waConfig.notifyOnNewTx &&
      this.waConfig.notifyNumbers.length > 0
    ) {
      void this.notifyNewTransactionSubscribers(tx);
    }

    return tx;
  }

  async voidTransaction(id: string, reason = 'Dibatalkan kasir'): Promise<Transaction> {
    await this.refreshFromRemote();
    const tx = this.db.transactions.find((t) => t.id === id);
    if (!tx) {
      throw new Error('Transaksi tidak ditemukan');
    }
    if (tx.status === 'voided') {
      return tx;
    }

    for (const item of tx.items) {
      const product = this.db.products.find((p) => p.id === item.productId);
      if (product) {
        const before = product.stock;
        product.stock += item.qty;
        product.updatedAt = new Date().toISOString();
        await this.recordStockMovement(
          product,
          'void',
          before,
          product.stock,
          `VOID ${tx.invoiceNo}`
        );
        if (this.mysql) await this.mysql.upsertProduct(product);
      }
    }

    tx.status = 'voided';
    tx.voidedAt = new Date().toISOString();
    tx.voidReason = reason;
    if (this.mysql) await this.mysql.upsertTransaction(tx);
    else this.saveFile();
    return tx;
  }

  async createStockOpname(input: CreateStockOpnameInput): Promise<StockOpnameSession> {
    await this.refreshFromRemote();
    if (!input.counts || input.counts.length === 0) {
      throw new Error('Daftar penghitungan stok tidak boleh kosong');
    }

    if (input.id) {
      const existing = this.db.stockOpnames.find((s) => s.id === input.id);
      if (existing) return existing;
    }

    const now = input.createdAt || new Date().toISOString();
    const code = `OPN-${now.slice(0, 10).replace(/-/g, '')}-${String(
      this.db.stockOpnames.length + 1
    ).padStart(3, '0')}`;
    const entries: StockOpnameEntry[] = [];
    let discrepancyCount = 0;
    let totalVarianceValue = 0;

    for (const count of input.counts) {
      const product = this.db.products.find((p) => p.id === count.productId);
      if (!product) continue;

      const physicalStock = Math.max(0, Math.floor(Number(count.physicalStock)));
      const systemStock = product.stock;
      const variance = physicalStock - systemStock;
      const varianceValue = variance * product.costPrice;

      if (variance !== 0) {
        discrepancyCount += 1;
        await this.recordStockMovement(product, 'opname', systemStock, physicalStock, code);
      }
      totalVarianceValue += varianceValue;

      entries.push({
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        unit: product.unit,
        systemStock,
        physicalStock,
        variance,
        costPrice: product.costPrice,
        varianceValue,
      });

      product.stock = physicalStock;
      product.updatedAt = now;
      if (this.mysql && variance !== 0) {
        await this.mysql.upsertProduct(product);
      }
    }

    const session: StockOpnameSession = {
      id: input.id || `op-${crypto.randomUUID().slice(0, 10)}`,
      code,
      createdAt: now,
      officerName: (input.officerName || 'Admin').trim(),
      note: input.note?.trim(),
      totalItems: entries.length,
      discrepancyCount,
      totalVarianceValue,
      entries,
    };

    this.db.stockOpnames.unshift(session);
    if (this.mysql) await this.mysql.insertStockOpname(session);
    else this.saveFile();
    return session;
  }

  async addCashMovement(input: {
    id?: string;
    createdAt?: string;
    type: CashMovementType;
    amount: number;
    description: string;
    operatorName?: string;
  }): Promise<CashMovement> {
    await this.refreshFromRemote();
    if (input.id) {
      const existing = this.db.cashMovements.find((m) => m.id === input.id);
      if (existing) return existing;
    }
    const amount = Math.round(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Nominal mutasi kas harus lebih besar dari Rp 0');
    }
    const mv: CashMovement = {
      id: input.id || `cm-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: input.createdAt || new Date().toISOString(),
      type: input.type,
      amount,
      description: (input.description || 'Mutasi Kas').trim(),
      operatorName: (input.operatorName || this.db.settings.cashierName || 'Kasir').trim(),
    };
    this.db.cashMovements.unshift(mv);
    if (this.mysql) await this.mysql.insertCashMovement(mv);
    else this.saveFile();
    return mv;
  }

  async deleteCashMovement(id: string): Promise<boolean> {
    await this.refreshFromRemote();
    const idx = this.db.cashMovements.findIndex((m) => m.id === id);
    if (idx < 0) return false;
    this.db.cashMovements.splice(idx, 1);
    if (this.mysql) await this.mysql.deleteCashMovement(id);
    else this.saveFile();
    return true;
  }

  async closeShift(input: {
    id?: string;
    createdAt?: string;
    physicalCash: number;
    operatorName?: string;
    note?: string;
  }): Promise<ShiftCloseRecord> {
    await this.refreshFromRemote();
    if (input.id) {
      const existing = this.db.shiftCloses.find((s) => s.id === input.id);
      if (existing) return existing;
    }
    const systemCash = computeDrawerBalance(this.db);
    const physicalCash = Math.max(0, Math.round(Number(input.physicalCash)));
    const record: ShiftCloseRecord = {
      id: input.id || `sh-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: input.createdAt || new Date().toISOString(),
      operatorName: (input.operatorName || this.db.settings.cashierName || 'Kasir').trim(),
      systemCash,
      physicalCash,
      variance: physicalCash - systemCash,
      note: input.note?.trim() || undefined,
    };
    this.db.shiftCloses.unshift(record);
    if (this.mysql) await this.mysql.insertShiftClose(record);
    else this.saveFile();
    return record;
  }

  async resetDemoTransactions(): Promise<AppDatabase> {
    await this.refreshFromRemote();
    this.db.transactions = [];
    this.db.cashMovements = [];
    this.db.shiftCloses = [];
    this.db.stockMovements = [];
    this.db.stockOpnames = [];
    if (this.mysql) await this.mysql.resetTransactions();
    else this.saveFile();
    return this.db;
  }

  async updateSettings(partial: Partial<StoreSettings>): Promise<StoreSettings> {
    await this.refreshFromRemote();
    if (partial.staticQris !== undefined && partial.staticQris.trim() !== '') {
      const parsed = parseQris(partial.staticQris);
      if (!parsed.valid) {
        throw new Error(parsed.error || 'Format QRIS statis tidak valid');
      }
    }

    this.db.settings = {
      ...this.db.settings,
      ...partial,
      taxRate: Math.max(0, Math.min(100, Number(partial.taxRate ?? this.db.settings.taxRate))),
      updatedAt: new Date().toISOString(),
    };
    if (this.mysql) await this.mysql.saveKv('settings', this.db.settings);
    else this.saveFile();
    return this.db.settings;
  }

  async importDatabase(data: AppDatabase): Promise<AppDatabase> {
    if (!Array.isArray(data.products) || !Array.isArray(data.transactions)) {
      throw new Error('Format file backup tidak valid');
    }
    this.db = {
      products: data.products,
      transactions: data.transactions,
      stockOpnames: Array.isArray(data.stockOpnames) ? data.stockOpnames : [],
      categories:
        Array.isArray(data.categories) && data.categories.length > 0
          ? data.categories
          : createDefaultCategories(),
      stockConfig: {
        ...createDefaultStockConfig(),
        ...(data.stockConfig ?? {}),
      },
      cashMovements: Array.isArray(data.cashMovements) ? data.cashMovements : [],
      shiftCloses: Array.isArray(data.shiftCloses) ? data.shiftCloses : [],
      stockMovements: Array.isArray(data.stockMovements) ? data.stockMovements : [],
      settings: { ...this.defaultSettings(), ...(data.settings ?? {}) },
    };
    if (this.mysql) await this.mysql.saveFullDatabase(this.db);
    else this.saveFile();
    return this.db;
  }

  getWaConfig(): WaBotConfig {
    return this.waConfig;
  }

  getWaLogs(): WaMessageLog[] {
    return this.waLogs;
  }

  async updateWaConfig(partial: Partial<WaBotConfig>): Promise<WaBotConfig> {
    await this.refreshFromRemote();
    const normalizeList = (list?: string[], fallback: string[] = []) =>
      Array.isArray(list)
        ? Array.from(new Set(list.map((s) => normalizeWaPhone(s)).filter(Boolean)))
        : fallback;

    this.waConfig = {
      ...this.waConfig,
      ...partial,
      webhookSecret:
        partial.webhookSecret?.trim() ||
        this.waConfig.webhookSecret ||
        crypto.randomBytes(12).toString('hex'),
      notifyNumbers: normalizeList(
        partial.notifyNumbers,
        this.waConfig.notifyNumbers
      ),
      allowedOrderNumbers: normalizeList(
        partial.allowedOrderNumbers,
        this.waConfig.allowedOrderNumbers
      ),
      updatedAt: new Date().toISOString(),
    };
    if (this.mysql) await this.mysql.saveKv('waConfig', this.waConfig);
    else this.saveWaFile();
    return this.waConfig;
  }

  async appendWaLog(
    entry: Omit<WaMessageLog, 'id' | 'createdAt'>
  ): Promise<WaMessageLog> {
    const log: WaMessageLog = {
      id: `walog-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: new Date().toISOString(),
      ...entry,
    };
    this.waLogs = [log, ...this.waLogs].slice(0, 50);
    if (this.mysql) await this.mysql.saveKv('waLogs', this.waLogs);
    else this.saveWaFile();
    return log;
  }

  async notifyNewTransactionSubscribers(tx: Transaction): Promise<void> {
    const cfg = this.waConfig;
    if (!cfg.enabled || !cfg.notifyOnNewTx || cfg.notifyNumbers.length === 0) {
      return;
    }
    const drawerBalance = computeDrawerBalance(this.db);
    const lowStock = this.db.products.filter(
      (p) => p.active && p.stock <= p.minStock
    );
    const msg = formatNewTxNotification(
      tx,
      this.db.settings,
      drawerBalance,
      lowStock
    );

    for (const phone of cfg.notifyNumbers) {
      const res = await sendWhatsAppMessage(cfg, phone, msg);
      await this.appendWaLog({
        direction: 'outbound',
        kind: 'notification',
        sender: 'KasirKu Bot',
        recipient: phone,
        rawText: msg,
        invoiceNo: tx.invoiceNo,
        status: res.ok ? 'sent' : 'failed',
        ...(res.error ? { error: res.error } : {}),
      });
    }
  }
}
