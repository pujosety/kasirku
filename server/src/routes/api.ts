import express, { NextFunction, Request, Response } from 'express';
import { AppStore } from '../store';
import {
  buildAnalytics,
  buildDailyReport,
  buildFinanceSummary,
  buildMonthlyReport,
  toLocalDateKey,
} from '../../../shared/reports';
import { generateDynamicQris, parseQris } from '../../../shared/qris';

function wrapAsync(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function createApiRouter(store: AppStore) {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    const db = store.getDbStatus();
    res.json({
      ok: true,
      time: new Date().toISOString(),
      service: 'kasirku',
      dbEngine: db.engine,
      ...(db.error ? { dbWarning: db.error } : {}),
    });
  });

  // Public auth login
  router.post(
    '/auth/login',
    wrapAsync(async (req, res) => {
      const username = String(req.body?.username ?? '');
      const password = String(req.body?.password ?? '');
      const result = await store.login(username, password);
      res.json(result);
    })
  );

  // Protect all subsequent /api/* routes with Bearer session token
  router.use(
    wrapAsync(async (req, res, next) => {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : '';
      const user = await store.verifySessionToken(token);
      if (!user) {
        res.status(401).json({ error: 'Silakan login terlebih dahulu' });
        return;
      }
      (req as Request & { authUser?: unknown }).authUser = user;
      next();
    })
  );

  router.get(
    '/auth/me',
    wrapAsync(async (req, res) => {
      const user = (req as Request & { authUser?: unknown }).authUser;
      res.json({ user });
    })
  );

  router.put(
    '/auth/credentials',
    wrapAsync(async (req, res) => {
      const result = await store.updateAuthCredentials({
        currentPassword: String(req.body?.currentPassword ?? ''),
        newUsername: req.body?.newUsername,
        newDisplayName: req.body?.newDisplayName,
        newPassword: req.body?.newPassword,
      });
      res.json(result);
    })
  );

  router.get(
    '/bootstrap',
    wrapAsync(async (_req, res) => {
      await store.refreshFromRemote();
      res.json(store.getSnapshot());
    })
  );

  // Categories & Stock Parameters
  router.get(
    '/categories',
    wrapAsync(async (_req, res) => {
      await store.refreshFromRemote();
      res.json(store.getSnapshot().categories);
    })
  );

  router.post(
    '/categories',
    wrapAsync(async (req, res) => {
      const cat = await store.upsertCategory(req.body);
      res.status(201).json(cat);
    })
  );

  router.delete(
    '/categories/:id',
    wrapAsync(async (req, res) => {
      const removed = await store.deleteCategory(String(req.params.id));
      if (!removed) {
        res.status(404).json({ error: 'Kategori tidak ditemukan' });
        return;
      }
      res.json({ ok: true });
    })
  );

  router.put(
    '/stock-config',
    wrapAsync(async (req, res) => {
      const cfg = await store.updateStockConfig(req.body);
      res.json(cfg);
    })
  );

  // Products
  router.get(
    '/products',
    wrapAsync(async (_req, res) => {
      await store.refreshFromRemote();
      res.json(store.getSnapshot().products);
    })
  );

  router.post(
    '/products',
    wrapAsync(async (req, res) => {
      const { name, price } = req.body;
      if (!name || price === undefined) {
        res.status(400).json({ error: 'Nama produk dan harga jual wajib diisi' });
        return;
      }
      const product = await store.upsertProduct(req.body);
      res.status(201).json(product);
    })
  );

  router.put(
    '/products/:id',
    wrapAsync(async (req, res) => {
      const product = await store.upsertProduct(req.body, String(req.params.id));
      res.json(product);
    })
  );

  router.delete(
    '/products/:id',
    wrapAsync(async (req, res) => {
      const removed = await store.deleteProduct(String(req.params.id));
      if (!removed) {
        res.status(404).json({ error: 'Produk tidak ditemukan' });
        return;
      }
      res.json({ ok: true });
    })
  );

  // Transactions
  router.get(
    '/transactions',
    wrapAsync(async (_req, res) => {
      await store.refreshFromRemote();
      res.json(store.getSnapshot().transactions);
    })
  );

  router.post(
    '/transactions',
    wrapAsync(async (req, res) => {
      const tx = await store.createTransaction(req.body);
      res.status(201).json(tx);
    })
  );

  router.post(
    '/transactions/:id/void',
    wrapAsync(async (req, res) => {
      const tx = await store.voidTransaction(String(req.params.id), req.body?.reason);
      res.json(tx);
    })
  );

  // Stock Opname
  router.get(
    '/stock-opname',
    wrapAsync(async (_req, res) => {
      await store.refreshFromRemote();
      res.json(store.getSnapshot().stockOpnames);
    })
  );

  router.post(
    '/stock-opname',
    wrapAsync(async (req, res) => {
      const session = await store.createStockOpname(req.body);
      res.status(201).json(session);
    })
  );

  // Cash Drawer & Finance
  router.get(
    '/finance',
    wrapAsync(async (req, res) => {
      await store.refreshFromRemote();
      const tz = Number(req.query.tz ?? 420);
      const r = req.query.range;
      const range =
        r === '7d' || r === 'month' || r === 'all' ? r : 'today';
      res.json(buildFinanceSummary(store.getSnapshot(), range, tz));
    })
  );

  router.post(
    '/cash-movements',
    wrapAsync(async (req, res) => {
      const mv = await store.addCashMovement(req.body);
      res.status(201).json(mv);
    })
  );

  router.delete(
    '/cash-movements/:id',
    wrapAsync(async (req, res) => {
      const removed = await store.deleteCashMovement(String(req.params.id));
      if (!removed) {
        res.status(404).json({ error: 'Mutasi kas tidak ditemukan' });
        return;
      }
      res.json({ ok: true });
    })
  );

  router.post(
    '/shift-close',
    wrapAsync(async (req, res) => {
      const rec = await store.closeShift(req.body);
      res.status(201).json(rec);
    })
  );

  router.post(
    '/reset-transactions',
    wrapAsync(async (_req, res) => {
      const db = await store.resetDemoTransactions();
      res.json(db);
    })
  );

  // Reports & Analytics
  router.get(
    '/reports/daily',
    wrapAsync(async (req, res) => {
      await store.refreshFromRemote();
      const tz = Number(req.query.tz ?? 420);
      const date =
        typeof req.query.date === 'string' && req.query.date
          ? req.query.date
          : toLocalDateKey(new Date(), tz);
      res.json(buildDailyReport(store.getSnapshot(), date, tz));
    })
  );

  router.get(
    '/reports/monthly',
    wrapAsync(async (req, res) => {
      await store.refreshFromRemote();
      const tz = Number(req.query.tz ?? 420);
      const month =
        typeof req.query.month === 'string' && req.query.month
          ? req.query.month
          : toLocalDateKey(new Date(), tz).slice(0, 7);
      res.json(buildMonthlyReport(store.getSnapshot(), month, tz));
    })
  );

  router.get(
    '/analytics',
    wrapAsync(async (req, res) => {
      await store.refreshFromRemote();
      const tz = Number(req.query.tz ?? 420);
      const rangeRaw = req.query.range;
      const range =
        rangeRaw === 'today' || rangeRaw === '30d' ? rangeRaw : '7d';
      res.json(buildAnalytics(store.getSnapshot(), range, tz));
    })
  );

  // Dynamic QRIS endpoint
  router.post('/qris/dynamic', (req, res) => {
    const staticQris =
      typeof req.body?.staticQris === 'string' && req.body.staticQris.trim()
        ? req.body.staticQris
        : store.getSnapshot().settings.staticQris;
    const amount = Number(req.body?.amount ?? 0);
    const dynamicPayload = generateDynamicQris(staticQris, amount, {
      feeType: req.body?.feeType,
      feeValue: req.body?.feeValue ? Number(req.body?.feeValue) : undefined,
      billNumber: req.body?.billNumber,
    });
    const parsed = parseQris(dynamicPayload);
    res.json({ payload: dynamicPayload, parsed });
  });

  // Settings & Backup
  router.put(
    '/settings',
    wrapAsync(async (req, res) => {
      const updated = await store.updateSettings(req.body);
      res.json(updated);
    })
  );

  router.post(
    '/backup/import',
    wrapAsync(async (req, res) => {
      const db = await store.importDatabase(req.body);
      res.json(db);
    })
  );

  // Offline APK Queue Sync
  router.post(
    '/sync',
    wrapAsync(async (req, res) => {
      const queue = Array.isArray(req.body?.operations) ? req.body.operations : [];
      const results: { id: string; ok: boolean; error?: string }[] = [];

      for (const op of queue) {
        try {
          if (op.type === 'UPSERT_PRODUCT') {
            await store.upsertProduct(op.payload, op.payload?.id);
          } else if (op.type === 'DELETE_PRODUCT') {
            await store.deleteProduct(op.payload?.id);
          } else if (op.type === 'CREATE_TRANSACTION') {
            await store.createTransaction(op.payload);
          } else if (op.type === 'VOID_TRANSACTION') {
            await store.voidTransaction(op.payload?.id, op.payload?.reason);
          } else if (op.type === 'CREATE_OPNAME') {
            await store.createStockOpname(op.payload);
          } else if (op.type === 'UPDATE_SETTINGS') {
            await store.updateSettings(op.payload);
          } else if (op.type === 'UPSERT_CATEGORY') {
            await store.upsertCategory(op.payload);
          } else if (op.type === 'DELETE_CATEGORY') {
            await store.deleteCategory(op.payload?.id);
          } else if (op.type === 'UPDATE_STOCK_CONFIG') {
            await store.updateStockConfig(op.payload);
          } else if (op.type === 'ADD_CASH_MOVEMENT') {
            await store.addCashMovement(op.payload);
          } else if (op.type === 'DELETE_CASH_MOVEMENT') {
            await store.deleteCashMovement(op.payload?.id);
          } else if (op.type === 'CLOSE_SHIFT') {
            await store.closeShift(op.payload);
          } else if (op.type === 'RESET_TRANSACTIONS') {
            await store.resetDemoTransactions();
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

      await store.refreshFromRemote();
      res.json({
        results,
        snapshot: store.getSnapshot(),
      });
    })
  );

  return router;
}
