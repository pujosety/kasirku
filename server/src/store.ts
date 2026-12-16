import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  AppDatabase,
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
} from '../../shared/types';
import { DEMO_STATIC_QRIS, generateDynamicQris, parseQris } from '../../shared/qris';
import {
  computeDrawerBalance,
  computeTransactionTotals,
  createDefaultCategories,
  createDefaultStockConfig,
  createSeedProducts,
  resolveCheckoutItems,
} from '../../shared/reports';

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
  private db: AppDatabase;

  constructor(dataDir?: string) {
    this.dataDir =
      dataDir ||
      process.env.DATA_DIR ||
      path.resolve(process.cwd(), 'data');
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
    this.dbPath = path.join(this.dataDir, 'db.json');
    this.db = this.load();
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

  private load(): AppDatabase {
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
    const fresh: AppDatabase = {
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
    this.save(fresh);
    return fresh;
  }

  private save(nextDb: AppDatabase = this.db): void {
    const tmpPath = `${this.dbPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(nextDb, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.dbPath);
  }

  private recordStockMovement(
    product: Product,
    type: StockMovementType,
    beforeStock: number,
    afterStock: number,
    reference: string
  ) {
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
  }

  getSnapshot(): AppDatabase {
    return this.db;
  }

  upsertCategory(input: Partial<CategoryItem> & { name: string }): CategoryItem {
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
        }
        this.save();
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
    this.save();
    return created;
  }

  deleteCategory(id: string): boolean {
    const idx = this.db.categories.findIndex((c) => c.id === id);
    if (idx < 0) return false;
    this.db.categories.splice(idx, 1);
    this.save();
    return true;
  }

  updateStockConfig(partial: Partial<StockConfig>): StockConfig {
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
    this.save();
    return this.db.stockConfig;
  }

  upsertProduct(
    input: Partial<Product> & { name: string; price: number; stockReason?: 'restock' | 'manual' },
    id?: string
  ): Product {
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
      this.db.categories.push({
        id: `cat-${crypto.randomUUID().slice(0, 6)}`,
        name: categoryName,
        color: 'emerald',
      });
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
        this.recordStockMovement(
          updated,
          type,
          beforeStock,
          updated.stock,
          type === 'restock' ? 'Restock Masuk' : 'Penyesuaian Manual'
        );
      }
      this.save();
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
      this.recordStockMovement(created, 'restock', 0, initStock, 'Stok Awal Menu Baru');
    }
    this.save();
    return created;
  }

  deleteProduct(id: string): boolean {
    const idx = this.db.products.findIndex((p) => p.id === id);
    if (idx < 0) return false;
    this.db.products.splice(idx, 1);
    this.save();
    return true;
  }

  createTransaction(input: CreateTransactionInput): Transaction {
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

    // Deduct stock & record movement
    for (const { product, qty, deductStock } of resolvedItems) {
      if (deductStock) {
        const before = product.stock;
        product.stock -= qty;
        product.updatedAt = now;
        this.recordStockMovement(product, 'sale', before, product.stock, invoiceNo);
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
    this.save();
    return tx;
  }

  voidTransaction(id: string, reason = 'Dibatalkan kasir'): Transaction {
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
        this.recordStockMovement(
          product,
          'void',
          before,
          product.stock,
          `VOID ${tx.invoiceNo}`
        );
      }
    }

    tx.status = 'voided';
    tx.voidedAt = new Date().toISOString();
    tx.voidReason = reason;
    this.save();
    return tx;
  }

  createStockOpname(input: CreateStockOpnameInput): StockOpnameSession {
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
        this.recordStockMovement(product, 'opname', systemStock, physicalStock, code);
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
    this.save();
    return session;
  }

  addCashMovement(input: {
    id?: string;
    createdAt?: string;
    type: CashMovementType;
    amount: number;
    description: string;
    operatorName?: string;
  }): CashMovement {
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
    this.save();
    return mv;
  }

  deleteCashMovement(id: string): boolean {
    const idx = this.db.cashMovements.findIndex((m) => m.id === id);
    if (idx < 0) return false;
    this.db.cashMovements.splice(idx, 1);
    this.save();
    return true;
  }

  closeShift(input: {
    id?: string;
    createdAt?: string;
    physicalCash: number;
    operatorName?: string;
    note?: string;
  }): ShiftCloseRecord {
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
    this.save();
    return record;
  }

  resetDemoTransactions(): AppDatabase {
    this.db.transactions = [];
    this.db.cashMovements = [];
    this.db.shiftCloses = [];
    this.db.stockMovements = [];
    this.db.stockOpnames = [];
    this.save();
    return this.db;
  }

  updateSettings(partial: Partial<StoreSettings>): StoreSettings {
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
    this.save();
    return this.db.settings;
  }

  importDatabase(data: AppDatabase): AppDatabase {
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
    this.save();
    return this.db;
  }
}
