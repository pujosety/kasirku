import mysql, { Pool, RowDataPacket } from 'mysql2/promise';
import {
  AppDatabase,
  CashMovement,
  CategoryItem,
  Product,
  ShiftCloseRecord,
  StockConfig,
  StockMovement,
  StockOpnameSession,
  StoreSettings,
  Transaction,
} from '../../shared/types';

export interface MysqlConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

export function getMysqlConfigFromEnv(): MysqlConfig | null {
  const host = process.env.DB_HOST?.trim();
  const database = process.env.DB_NAME?.trim();
  const user = (process.env.DB_USERNAME || process.env.DB_USER || '').trim();
  const password = process.env.DB_PASSWORD ?? '';
  const port = Number(process.env.DB_PORT || 3306);

  if (!host || !database || !user) {
    return null;
  }

  return { host, port, database, user, password };
}

export class MysqlPersistence {
  private pool: Pool;

  constructor(cfg: MysqlConfig) {
    this.pool = mysql.createPool({
      host: cfg.host,
      port: cfg.port,
      database: cfg.database,
      user: cfg.user,
      password: cfg.password,
      waitForConnections: true,
      connectionLimit: 5,
      queueLimit: 0,
      connectTimeout: 8000,
    });
  }

  async initSchema(): Promise<void> {
    const queries = [
      `CREATE TABLE IF NOT EXISTS kasirku_products (
        id VARCHAR(64) PRIMARY KEY,
        sku VARCHAR(64) NOT NULL,
        name VARCHAR(255) NOT NULL,
        category VARCHAR(128) NOT NULL,
        price INT NOT NULL,
        cost_price INT NOT NULL DEFAULT 0,
        stock INT NOT NULL DEFAULT 0,
        min_stock INT NOT NULL DEFAULT 5,
        unit VARCHAR(32) NOT NULL DEFAULT 'pcs',
        active TINYINT(1) NOT NULL DEFAULT 1,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS kasirku_categories (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(128) NOT NULL,
        color VARCHAR(32) NOT NULL DEFAULT 'emerald'
      )`,
      `CREATE TABLE IF NOT EXISTS kasirku_transactions (
        id VARCHAR(64) PRIMARY KEY,
        invoice_no VARCHAR(64) NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        items_json LONGTEXT NOT NULL,
        subtotal INT NOT NULL,
        discount INT NOT NULL DEFAULT 0,
        tax_rate DOUBLE NOT NULL DEFAULT 0,
        tax_amount INT NOT NULL DEFAULT 0,
        total INT NOT NULL,
        total_cost INT NOT NULL DEFAULT 0,
        payment_method VARCHAR(16) NOT NULL,
        amount_paid INT NOT NULL,
        change_amount INT NOT NULL DEFAULT 0,
        qris_payload TEXT NULL,
        cashier_name VARCHAR(128) NOT NULL,
        customer_name VARCHAR(128) NULL,
        note TEXT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'completed',
        voided_at VARCHAR(40) NULL,
        void_reason TEXT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS kasirku_stock_opnames (
        id VARCHAR(64) PRIMARY KEY,
        code VARCHAR(64) NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        officer_name VARCHAR(128) NOT NULL,
        note TEXT NULL,
        total_items INT NOT NULL,
        discrepancy_count INT NOT NULL,
        total_variance_value INT NOT NULL,
        entries_json LONGTEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS kasirku_cash_movements (
        id VARCHAR(64) PRIMARY KEY,
        created_at VARCHAR(40) NOT NULL,
        type VARCHAR(24) NOT NULL,
        amount INT NOT NULL,
        description TEXT NOT NULL,
        operator_name VARCHAR(128) NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS kasirku_shift_closes (
        id VARCHAR(64) PRIMARY KEY,
        created_at VARCHAR(40) NOT NULL,
        operator_name VARCHAR(128) NOT NULL,
        system_cash INT NOT NULL,
        physical_cash INT NOT NULL,
        variance INT NOT NULL,
        note TEXT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS kasirku_stock_movements (
        id VARCHAR(64) PRIMARY KEY,
        created_at VARCHAR(40) NOT NULL,
        product_id VARCHAR(64) NOT NULL,
        product_name VARCHAR(255) NOT NULL,
        sku VARCHAR(64) NOT NULL,
        type VARCHAR(24) NOT NULL,
        delta INT NOT NULL,
        before_stock INT NOT NULL,
        after_stock INT NOT NULL,
        reference VARCHAR(128) NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS kasirku_kv (
        k VARCHAR(64) PRIMARY KEY,
        v LONGTEXT NOT NULL
      )`,
    ];

    for (const q of queries) {
      await this.pool.query(q);
    }
  }

  async hasAnyData(): Promise<boolean> {
    const [prodRows] = await this.pool.query<RowDataPacket[]>(
      'SELECT COUNT(*) AS cnt FROM kasirku_products'
    );
    const [kvRows] = await this.pool.query<RowDataPacket[]>(
      'SELECT COUNT(*) AS cnt FROM kasirku_kv'
    );
    return Number(prodRows[0]?.cnt || 0) > 0 || Number(kvRows[0]?.cnt || 0) > 0;
  }

  async loadDatabase(defaults: {
    settings: StoreSettings;
    stockConfig: StockConfig;
    categories: CategoryItem[];
  }): Promise<AppDatabase> {
    const [prodRows] = await this.pool.query<RowDataPacket[]>(
      'SELECT * FROM kasirku_products ORDER BY created_at DESC'
    );
    const [catRows] = await this.pool.query<RowDataPacket[]>(
      'SELECT * FROM kasirku_categories'
    );
    const [txRows] = await this.pool.query<RowDataPacket[]>(
      'SELECT * FROM kasirku_transactions ORDER BY created_at DESC'
    );
    const [opRows] = await this.pool.query<RowDataPacket[]>(
      'SELECT * FROM kasirku_stock_opnames ORDER BY created_at DESC'
    );
    const [cmRows] = await this.pool.query<RowDataPacket[]>(
      'SELECT * FROM kasirku_cash_movements ORDER BY created_at DESC'
    );
    const [shRows] = await this.pool.query<RowDataPacket[]>(
      'SELECT * FROM kasirku_shift_closes ORDER BY created_at DESC'
    );
    const [smRows] = await this.pool.query<RowDataPacket[]>(
      'SELECT * FROM kasirku_stock_movements ORDER BY created_at DESC LIMIT 500'
    );
    const [kvRows] = await this.pool.query<RowDataPacket[]>(
      'SELECT * FROM kasirku_kv'
    );

    const kv = new Map<string, string>();
    for (const r of kvRows) {
      kv.set(String(r.k), String(r.v));
    }

    const settings: StoreSettings = kv.has('settings')
      ? { ...defaults.settings, ...(JSON.parse(kv.get('settings')!) as Partial<StoreSettings>) }
      : defaults.settings;

    const stockConfig: StockConfig = kv.has('stockConfig')
      ? { ...defaults.stockConfig, ...(JSON.parse(kv.get('stockConfig')!) as Partial<StockConfig>) }
      : defaults.stockConfig;

    const products: Product[] = prodRows.map((r) => ({
      id: String(r.id),
      sku: String(r.sku),
      name: String(r.name),
      category: String(r.category),
      price: Number(r.price),
      costPrice: Number(r.cost_price),
      stock: Number(r.stock),
      minStock: Number(r.min_stock),
      unit: String(r.unit),
      active: Boolean(r.active),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));

    const categories: CategoryItem[] =
      catRows.length > 0
        ? catRows.map((r) => ({
            id: String(r.id),
            name: String(r.name),
            color: (r.color || 'emerald') as CategoryItem['color'],
          }))
        : defaults.categories;

    const transactions: Transaction[] = txRows.map((r) => ({
      id: String(r.id),
      invoiceNo: String(r.invoice_no),
      createdAt: String(r.created_at),
      items: JSON.parse(String(r.items_json)),
      subtotal: Number(r.subtotal),
      discount: Number(r.discount),
      taxRate: Number(r.tax_rate),
      taxAmount: Number(r.tax_amount),
      total: Number(r.total),
      totalCost: Number(r.total_cost),
      paymentMethod: r.payment_method as Transaction['paymentMethod'],
      amountPaid: Number(r.amount_paid),
      changeAmount: Number(r.change_amount),
      qrisPayload: r.qris_payload ? String(r.qris_payload) : undefined,
      cashierName: String(r.cashier_name),
      customerName: r.customer_name ? String(r.customer_name) : undefined,
      note: r.note ? String(r.note) : undefined,
      status: r.status as Transaction['status'],
      voidedAt: r.voided_at ? String(r.voided_at) : undefined,
      voidReason: r.void_reason ? String(r.void_reason) : undefined,
    }));

    const stockOpnames: StockOpnameSession[] = opRows.map((r) => ({
      id: String(r.id),
      code: String(r.code),
      createdAt: String(r.created_at),
      officerName: String(r.officer_name),
      note: r.note ? String(r.note) : undefined,
      totalItems: Number(r.total_items),
      discrepancyCount: Number(r.discrepancy_count),
      totalVarianceValue: Number(r.total_variance_value),
      entries: JSON.parse(String(r.entries_json)),
    }));

    const cashMovements: CashMovement[] = cmRows.map((r) => ({
      id: String(r.id),
      createdAt: String(r.created_at),
      type: r.type as CashMovement['type'],
      amount: Number(r.amount),
      description: String(r.description),
      operatorName: String(r.operator_name),
    }));

    const shiftCloses: ShiftCloseRecord[] = shRows.map((r) => ({
      id: String(r.id),
      createdAt: String(r.created_at),
      operatorName: String(r.operator_name),
      systemCash: Number(r.system_cash),
      physicalCash: Number(r.physical_cash),
      variance: Number(r.variance),
      note: r.note ? String(r.note) : undefined,
    }));

    const stockMovements: StockMovement[] = smRows.map((r) => ({
      id: String(r.id),
      createdAt: String(r.created_at),
      productId: String(r.product_id),
      productName: String(r.product_name),
      sku: String(r.sku),
      type: r.type as StockMovement['type'],
      delta: Number(r.delta),
      beforeStock: Number(r.before_stock),
      afterStock: Number(r.after_stock),
      reference: String(r.reference),
    }));

    return {
      products,
      categories,
      transactions,
      stockOpnames,
      cashMovements,
      shiftCloses,
      stockMovements,
      stockConfig,
      settings,
    };
  }

  async saveFullDatabase(db: AppDatabase): Promise<void> {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();

      await conn.query('DELETE FROM kasirku_products');
      for (const p of db.products) {
        await conn.query(
          `INSERT INTO kasirku_products
           (id, sku, name, category, price, cost_price, stock, min_stock, unit, active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            p.id,
            p.sku,
            p.name,
            p.category,
            p.price,
            p.costPrice,
            p.stock,
            p.minStock,
            p.unit,
            p.active ? 1 : 0,
            p.createdAt,
            p.updatedAt,
          ]
        );
      }

      await conn.query('DELETE FROM kasirku_categories');
      for (const c of db.categories) {
        await conn.query(
          'INSERT INTO kasirku_categories (id, name, color) VALUES (?, ?, ?)',
          [c.id, c.name, c.color]
        );
      }

      await conn.query('DELETE FROM kasirku_transactions');
      for (const tx of db.transactions) {
        await conn.query(
          `INSERT INTO kasirku_transactions
           (id, invoice_no, created_at, items_json, subtotal, discount, tax_rate, tax_amount, total, total_cost,
            payment_method, amount_paid, change_amount, qris_payload, cashier_name, customer_name, note, status, voided_at, void_reason)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tx.id,
            tx.invoiceNo,
            tx.createdAt,
            JSON.stringify(tx.items),
            tx.subtotal,
            tx.discount,
            tx.taxRate,
            tx.taxAmount,
            tx.total,
            tx.totalCost,
            tx.paymentMethod,
            tx.amountPaid,
            tx.changeAmount,
            tx.qrisPayload ?? null,
            tx.cashierName,
            tx.customerName ?? null,
            tx.note ?? null,
            tx.status,
            tx.voidedAt ?? null,
            tx.voidReason ?? null,
          ]
        );
      }

      await conn.query('DELETE FROM kasirku_stock_opnames');
      for (const op of db.stockOpnames) {
        await conn.query(
          `INSERT INTO kasirku_stock_opnames
           (id, code, created_at, officer_name, note, total_items, discrepancy_count, total_variance_value, entries_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            op.id,
            op.code,
            op.createdAt,
            op.officerName,
            op.note ?? null,
            op.totalItems,
            op.discrepancyCount,
            op.totalVarianceValue,
            JSON.stringify(op.entries),
          ]
        );
      }

      await conn.query('DELETE FROM kasirku_cash_movements');
      for (const cm of db.cashMovements) {
        await conn.query(
          `INSERT INTO kasirku_cash_movements (id, created_at, type, amount, description, operator_name)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [cm.id, cm.createdAt, cm.type, cm.amount, cm.description, cm.operatorName]
        );
      }

      await conn.query('DELETE FROM kasirku_shift_closes');
      for (const sh of db.shiftCloses) {
        await conn.query(
          `INSERT INTO kasirku_shift_closes (id, created_at, operator_name, system_cash, physical_cash, variance, note)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            sh.id,
            sh.createdAt,
            sh.operatorName,
            sh.systemCash,
            sh.physicalCash,
            sh.variance,
            sh.note ?? null,
          ]
        );
      }

      await conn.query('DELETE FROM kasirku_stock_movements');
      for (const sm of db.stockMovements.slice(0, 500)) {
        await conn.query(
          `INSERT INTO kasirku_stock_movements
           (id, created_at, product_id, product_name, sku, type, delta, before_stock, after_stock, reference)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            sm.id,
            sm.createdAt,
            sm.productId,
            sm.productName,
            sm.sku,
            sm.type,
            sm.delta,
            sm.beforeStock,
            sm.afterStock,
            sm.reference,
          ]
        );
      }

      await conn.query(
        'INSERT INTO kasirku_kv (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)',
        ['settings', JSON.stringify(db.settings)]
      );
      await conn.query(
        'INSERT INTO kasirku_kv (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)',
        ['stockConfig', JSON.stringify(db.stockConfig)]
      );

      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async upsertProduct(p: Product): Promise<void> {
    await this.pool.query(
      `INSERT INTO kasirku_products
       (id, sku, name, category, price, cost_price, stock, min_stock, unit, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
       sku=VALUES(sku), name=VALUES(name), category=VALUES(category), price=VALUES(price),
       cost_price=VALUES(cost_price), stock=VALUES(stock), min_stock=VALUES(min_stock),
       unit=VALUES(unit), active=VALUES(active), updated_at=VALUES(updated_at)`,
      [
        p.id,
        p.sku,
        p.name,
        p.category,
        p.price,
        p.costPrice,
        p.stock,
        p.minStock,
        p.unit,
        p.active ? 1 : 0,
        p.createdAt,
        p.updatedAt,
      ]
    );
  }

  async deleteProduct(id: string): Promise<void> {
    await this.pool.query('DELETE FROM kasirku_products WHERE id = ?', [id]);
  }

  async upsertCategory(c: CategoryItem): Promise<void> {
    await this.pool.query(
      `INSERT INTO kasirku_categories (id, name, color) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE name=VALUES(name), color=VALUES(color)`,
      [c.id, c.name, c.color]
    );
  }

  async renameProductsCategory(oldName: string, newName: string): Promise<void> {
    await this.pool.query(
      'UPDATE kasirku_products SET category = ? WHERE category = ?',
      [newName, oldName]
    );
  }

  async deleteCategory(id: string): Promise<void> {
    await this.pool.query('DELETE FROM kasirku_categories WHERE id = ?', [id]);
  }

  async upsertTransaction(tx: Transaction): Promise<void> {
    await this.pool.query(
      `INSERT INTO kasirku_transactions
       (id, invoice_no, created_at, items_json, subtotal, discount, tax_rate, tax_amount, total, total_cost,
        payment_method, amount_paid, change_amount, qris_payload, cashier_name, customer_name, note, status, voided_at, void_reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
       status=VALUES(status), voided_at=VALUES(voided_at), void_reason=VALUES(void_reason)`,
      [
        tx.id,
        tx.invoiceNo,
        tx.createdAt,
        JSON.stringify(tx.items),
        tx.subtotal,
        tx.discount,
        tx.taxRate,
        tx.taxAmount,
        tx.total,
        tx.totalCost,
        tx.paymentMethod,
        tx.amountPaid,
        tx.changeAmount,
        tx.qrisPayload ?? null,
        tx.cashierName,
        tx.customerName ?? null,
        tx.note ?? null,
        tx.status,
        tx.voidedAt ?? null,
        tx.voidReason ?? null,
      ]
    );
  }

  async insertStockOpname(op: StockOpnameSession): Promise<void> {
    await this.pool.query(
      `INSERT INTO kasirku_stock_opnames
       (id, code, created_at, officer_name, note, total_items, discrepancy_count, total_variance_value, entries_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE code=VALUES(code)`,
      [
        op.id,
        op.code,
        op.createdAt,
        op.officerName,
        op.note ?? null,
        op.totalItems,
        op.discrepancyCount,
        op.totalVarianceValue,
        JSON.stringify(op.entries),
      ]
    );
  }

  async insertCashMovement(cm: CashMovement): Promise<void> {
    await this.pool.query(
      `INSERT INTO kasirku_cash_movements (id, created_at, type, amount, description, operator_name)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE amount=VALUES(amount)`,
      [cm.id, cm.createdAt, cm.type, cm.amount, cm.description, cm.operatorName]
    );
  }

  async deleteCashMovement(id: string): Promise<void> {
    await this.pool.query('DELETE FROM kasirku_cash_movements WHERE id = ?', [id]);
  }

  async insertShiftClose(sh: ShiftCloseRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO kasirku_shift_closes (id, created_at, operator_name, system_cash, physical_cash, variance, note)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE physical_cash=VALUES(physical_cash)`,
      [
        sh.id,
        sh.createdAt,
        sh.operatorName,
        sh.systemCash,
        sh.physicalCash,
        sh.variance,
        sh.note ?? null,
      ]
    );
  }

  async insertStockMovement(sm: StockMovement): Promise<void> {
    await this.pool.query(
      `INSERT INTO kasirku_stock_movements
       (id, created_at, product_id, product_name, sku, type, delta, before_stock, after_stock, reference)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sm.id,
        sm.createdAt,
        sm.productId,
        sm.productName,
        sm.sku,
        sm.type,
        sm.delta,
        sm.beforeStock,
        sm.afterStock,
        sm.reference,
      ]
    );
  }

  async saveKv(
    key: 'settings' | 'stockConfig' | 'authUser' | 'authSecret' | 'waConfig' | 'waLogs',
    value: unknown
  ): Promise<void> {
    await this.pool.query(
      'INSERT INTO kasirku_kv (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)',
      [key, JSON.stringify(value)]
    );
  }

  async getKv<T>(key: string): Promise<T | null> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      'SELECT v FROM kasirku_kv WHERE k = ? LIMIT 1',
      [key]
    );
    if (!rows || rows.length === 0) return null;
    try {
      return JSON.parse(String(rows[0].v)) as T;
    } catch {
      return null;
    }
  }

  async resetTransactions(): Promise<void> {
    await this.pool.query('DELETE FROM kasirku_transactions');
    await this.pool.query('DELETE FROM kasirku_cash_movements');
    await this.pool.query('DELETE FROM kasirku_shift_closes');
    await this.pool.query('DELETE FROM kasirku_stock_movements');
    await this.pool.query('DELETE FROM kasirku_stock_opnames');
  }

  async ping(): Promise<boolean> {
    await this.pool.query('SELECT 1');
    return true;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
