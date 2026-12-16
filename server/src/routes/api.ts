import express from 'express';
import { AppStore } from '../store';
import {
  buildAnalytics,
  buildDailyReport,
  buildFinanceSummary,
  buildMonthlyReport,
  toLocalDateKey,
} from '../../../shared/reports';
import { generateDynamicQris, parseQris } from '../../../shared/qris';

export function createApiRouter(store: AppStore) {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({ ok: true, time: new Date().toISOString(), service: 'kasirku' });
  });

  router.get('/bootstrap', (_req, res) => {
    res.json(store.getSnapshot());
  });

  // Categories & Stock Parameters
  router.get('/categories', (_req, res) => {
    res.json(store.getSnapshot().categories);
  });

  router.post('/categories', (req, res) => {
    const cat = store.upsertCategory(req.body);
    res.status(201).json(cat);
  });

  router.delete('/categories/:id', (req, res) => {
    const removed = store.deleteCategory(req.params.id);
    if (!removed) {
      res.status(404).json({ error: 'Kategori tidak ditemukan' });
      return;
    }
    res.json({ ok: true });
  });

  router.put('/stock-config', (req, res) => {
    const cfg = store.updateStockConfig(req.body);
    res.json(cfg);
  });

  // Products
  router.get('/products', (_req, res) => {
    res.json(store.getSnapshot().products);
  });

  router.post('/products', (req, res) => {
    const { name, price } = req.body;
    if (!name || price === undefined) {
      res.status(400).json({ error: 'Nama produk dan harga jual wajib diisi' });
      return;
    }
    const product = store.upsertProduct(req.body);
    res.status(201).json(product);
  });

  router.put('/products/:id', (req, res) => {
    const product = store.upsertProduct(req.body, req.params.id);
    res.json(product);
  });

  router.delete('/products/:id', (req, res) => {
    const removed = store.deleteProduct(req.params.id);
    if (!removed) {
      res.status(404).json({ error: 'Produk tidak ditemukan' });
      return;
    }
    res.json({ ok: true });
  });

  // Transactions
  router.get('/transactions', (_req, res) => {
    res.json(store.getSnapshot().transactions);
  });

  router.post('/transactions', (req, res) => {
    const tx = store.createTransaction(req.body);
    res.status(201).json(tx);
  });

  router.post('/transactions/:id/void', (req, res) => {
    const tx = store.voidTransaction(req.params.id, req.body?.reason);
    res.json(tx);
  });

  // Stock Opname
  router.get('/stock-opname', (_req, res) => {
    res.json(store.getSnapshot().stockOpnames);
  });

  router.post('/stock-opname', (req, res) => {
    const session = store.createStockOpname(req.body);
    res.status(201).json(session);
  });

  // Cash Drawer & Finance
  router.get('/finance', (req, res) => {
    const tz = Number(req.query.tz ?? 420);
    const r = req.query.range;
    const range =
      r === '7d' || r === 'month' || r === 'all' ? r : 'today';
    res.json(buildFinanceSummary(store.getSnapshot(), range, tz));
  });

  router.post('/cash-movements', (req, res) => {
    const mv = store.addCashMovement(req.body);
    res.status(201).json(mv);
  });

  router.delete('/cash-movements/:id', (req, res) => {
    const removed = store.deleteCashMovement(req.params.id);
    if (!removed) {
      res.status(404).json({ error: 'Mutasi kas tidak ditemukan' });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/shift-close', (req, res) => {
    const rec = store.closeShift(req.body);
    res.status(201).json(rec);
  });

  router.post('/reset-transactions', (_req, res) => {
    const db = store.resetDemoTransactions();
    res.json(db);
  });

  // Reports & Analytics
  router.get('/reports/daily', (req, res) => {
    const tz = Number(req.query.tz ?? 420);
    const date =
      typeof req.query.date === 'string' && req.query.date
        ? req.query.date
        : toLocalDateKey(new Date(), tz);
    res.json(buildDailyReport(store.getSnapshot(), date, tz));
  });

  router.get('/reports/monthly', (req, res) => {
    const tz = Number(req.query.tz ?? 420);
    const month =
      typeof req.query.month === 'string' && req.query.month
        ? req.query.month
        : toLocalDateKey(new Date(), tz).slice(0, 7);
    res.json(buildMonthlyReport(store.getSnapshot(), month, tz));
  });

  router.get('/analytics', (req, res) => {
    const tz = Number(req.query.tz ?? 420);
    const rangeRaw = req.query.range;
    const range =
      rangeRaw === 'today' || rangeRaw === '30d' ? rangeRaw : '7d';
    res.json(buildAnalytics(store.getSnapshot(), range, tz));
  });

  // Dynamic QRIS endpoint
  router.post('/qris/dynamic', (req, res) => {
    const staticQris =
      typeof req.body?.staticQris === 'string' && req.body.staticQris.trim()
        ? req.body.staticQris
        : store.getSnapshot().settings.staticQris;
    const amount = Number(req.body?.amount ?? 0);
    const dynamicPayload = generateDynamicQris(staticQris, amount, {
      feeType: req.body?.feeType,
      feeValue: req.body?.feeValue ? Number(req.body.feeValue) : undefined,
      billNumber: req.body?.billNumber,
    });
    const parsed = parseQris(dynamicPayload);
    res.json({ payload: dynamicPayload, parsed });
  });

  // Settings & Backup
  router.put('/settings', (req, res) => {
    const updated = store.updateSettings(req.body);
    res.json(updated);
  });

  router.post('/backup/import', (req, res) => {
    const db = store.importDatabase(req.body);
    res.json(db);
  });

  // Offline APK Queue Sync
  router.post('/sync', (req, res) => {
    const queue = Array.isArray(req.body?.operations) ? req.body.operations : [];
    const results: { id: string; ok: boolean; error?: string }[] = [];

    for (const op of queue) {
      try {
        if (op.type === 'UPSERT_PRODUCT') {
          store.upsertProduct(op.payload, op.payload?.id);
        } else if (op.type === 'DELETE_PRODUCT') {
          store.deleteProduct(op.payload?.id);
        } else if (op.type === 'CREATE_TRANSACTION') {
          store.createTransaction(op.payload);
        } else if (op.type === 'VOID_TRANSACTION') {
          store.voidTransaction(op.payload?.id, op.payload?.reason);
        } else if (op.type === 'CREATE_OPNAME') {
          store.createStockOpname(op.payload);
        } else if (op.type === 'UPDATE_SETTINGS') {
          store.updateSettings(op.payload);
        } else if (op.type === 'UPSERT_CATEGORY') {
          store.upsertCategory(op.payload);
        } else if (op.type === 'DELETE_CATEGORY') {
          store.deleteCategory(op.payload?.id);
        } else if (op.type === 'UPDATE_STOCK_CONFIG') {
          store.updateStockConfig(op.payload);
        } else if (op.type === 'ADD_CASH_MOVEMENT') {
          store.addCashMovement(op.payload);
        } else if (op.type === 'DELETE_CASH_MOVEMENT') {
          store.deleteCashMovement(op.payload?.id);
        } else if (op.type === 'CLOSE_SHIFT') {
          store.closeShift(op.payload);
        } else if (op.type === 'RESET_TRANSACTIONS') {
          store.resetDemoTransactions();
        }
        results.push({ id: op.id, ok: true });
      } catch (err) {
        results.push({
          id: op.id,
          ok: false,
          error: err instanceof Error ? err.message : 'Sync failed',
        });
      }
    }

    res.json({
      results,
      snapshot: store.getSnapshot(),
    });
  });

  return router;
}
