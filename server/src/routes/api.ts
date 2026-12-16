import express, { NextFunction, Request, Response } from 'express';
import { AppStore } from '../store';
import {
  buildAnalytics,
  buildDailyReport,
  buildFinanceSummary,
  buildMonthlyReport,
  computeTransactionTotals,
  resolveCheckoutItems,
  toLocalDateKey,
} from '../../../shared/reports';
import { generateDynamicQris, parseQris } from '../../../shared/qris';
import {
  formatWaOrderReply,
  formatWaOrderTemplate,
  normalizeWaPhone,
  parseWaOrderText,
} from '../../../shared/waParser';
import {
  extractIncomingWebhook,
  sendWhatsAppMessage,
  transcribeVoiceNote,
} from '../whatsapp';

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

  // Public WhatsApp Gateway Webhook (Meta Cloud API GET verification & POST incoming text/voice)
  router.get(
    '/wa/webhook',
    wrapAsync(async (req, res) => {
      await store.refreshFromRemote();
      const cfg = store.getWaConfig();
      const mode = String(req.query['hub.mode'] ?? '');
      const verifyToken = String(req.query['hub.verify_token'] ?? '');
      const challenge = String(req.query['hub.challenge'] ?? '');
      if (mode === 'subscribe' && challenge) {
        if (verifyToken && verifyToken === cfg.webhookSecret) {
          res.status(200).send(challenge);
          return;
        }
        res.status(403).send('Forbidden');
        return;
      }
      res.json({ ok: true, service: 'kasirku-wa-webhook', enabled: cfg.enabled });
    })
  );

  const handleWaOrderExecution = async (params: {
    text: string;
    sender: string;
    replyTo: string;
    isVoice: boolean;
    commit: boolean;
    sendReply: boolean;
  }) => {
    const cfg = store.getWaConfig();
    const snap = store.getSnapshot();
    const cleanText = params.text.trim();

    // Quick help / template / menu commands
    if (/^(?:menu|daftar\s*menu)$/i.test(cleanText)) {
      const menuList = snap.products
        .filter((p) => p.active)
        .slice(0, 15)
        .map(
          (p) =>
            `• ${p.name} — Rp ${p.price.toLocaleString('id-ID')} (Stok ${p.stock})`
        )
        .join('\n');
      const replyText = `*📋 Daftar Menu ${snap.settings.storeName}*\n${menuList}\n\n*Contoh Format Order:*\n${formatWaOrderTemplate()}`;
      if (params.sendReply && params.replyTo) {
        await sendWhatsAppMessage(cfg, params.replyTo, replyText);
      }
      return { ok: true, command: 'menu', replyText, parsed: null, transaction: null };
    }

    if (/^(?:template|format|bantuan|help)$/i.test(cleanText)) {
      const replyText = `Gunakan template berikut untuk membuat transaksi:\n\n${formatWaOrderTemplate()}`;
      if (params.sendReply && params.replyTo) {
        await sendWhatsAppMessage(cfg, params.replyTo, replyText);
      }
      return { ok: true, command: 'template', replyText, parsed: null, transaction: null };
    }

    const parsed = parseWaOrderText(
      cleanText,
      snap.products,
      cfg.defaultPaymentMethod
    );

    if (!parsed.matched || parsed.items.length === 0) {
      const suggestionText =
        parsed.suggestions.length > 0
          ? `\nMenu tersedia antara lain: ${parsed.suggestions.join(', ')}`
          : '';
      const replyText = `⚠️ ${parsed.reason || 'Format pesanan belum dikenali.'}${suggestionText}\n\nContoh format:\n${formatWaOrderTemplate()}`;

      await store.appendWaLog({
        direction: 'inbound',
        kind: params.isVoice ? 'order_voice' : 'order_text',
        sender: params.sender,
        recipient: snap.settings.storeName,
        rawText: cleanText,
        ...(params.isVoice ? { transcript: cleanText } : {}),
        status: 'ignored',
        error: parsed.reason,
      });

      if (params.sendReply && params.replyTo) {
        await sendWhatsAppMessage(cfg, params.replyTo, replyText);
      }
      return { ok: false, parsed, replyText, transaction: null };
    }

    if (!params.commit) {
      return { ok: true, parsed, replyText: '', transaction: null };
    }

    const resolved = resolveCheckoutItems(
      snap.products,
      parsed.items,
      snap.stockConfig.allowNegativeStock
    );
    const totals = computeTransactionTotals(resolved, 0, snap.settings.taxRate);

    const tx = await store.createTransaction({
      items: parsed.items,
      paymentMethod: parsed.paymentMethod,
      amountPaid: totals.total,
      cashierName: params.isVoice ? 'Bot WA (Voice)' : 'Bot WA',
      customerName: parsed.customerName,
      note: parsed.note || `Order via WA (${params.sender})`,
    });

    await store.appendWaLog({
      direction: 'inbound',
      kind: params.isVoice ? 'order_voice' : 'order_text',
      sender: params.sender,
      recipient: snap.settings.storeName,
      rawText: cleanText,
      ...(params.isVoice ? { transcript: cleanText } : {}),
      invoiceNo: tx.invoiceNo,
      status: 'processed',
    });

    const replyText = formatWaOrderReply(tx, snap.settings, tx.qrisPayload);
    if (params.sendReply && params.replyTo) {
      const sendRes = await sendWhatsAppMessage(cfg, params.replyTo, replyText);
      await store.appendWaLog({
        direction: 'outbound',
        kind: 'reply',
        sender: 'KasirKu Bot',
        recipient: params.replyTo,
        rawText: replyText,
        invoiceNo: tx.invoiceNo,
        status: sendRes.ok ? 'sent' : 'failed',
        ...(sendRes.error ? { error: sendRes.error } : {}),
      });
    }

    return { ok: true, parsed, replyText, transaction: tx };
  };

  router.post(
    '/wa/webhook',
    wrapAsync(async (req, res) => {
      await store.refreshFromRemote();
      const cfg = store.getWaConfig();
      const providedSecret = String(
        req.query.secret || req.headers['x-wa-secret'] || ''
      ).trim();

      if (!providedSecret || providedSecret !== cfg.webhookSecret) {
        res.status(401).json({ error: 'Webhook secret tidak valid' });
        return;
      }

      if (!cfg.enabled || !cfg.allowOrderFromWa) {
        res.json({
          ok: true,
          ignored: true,
          reason: 'Bot WA / pembuatan transaksi via WA sedang nonaktif',
        });
        return;
      }

      const incoming = extractIncomingWebhook(cfg.provider, req.body || {});
      if (!incoming) {
        res.json({ ok: true, ignored: true });
        return;
      }

      const whitelist =
        cfg.allowedOrderNumbers.length > 0
          ? cfg.allowedOrderNumbers
          : cfg.notifyNumbers;

      if (!cfg.allowPublicOrder && !whitelist.includes(incoming.sender)) {
        await store.appendWaLog({
          direction: 'inbound',
          kind: incoming.isVoiceNote ? 'order_voice' : 'order_text',
          sender: incoming.sender,
          recipient: store.getSnapshot().settings.storeName,
          rawText: incoming.text || '[Voice Note]',
          status: 'ignored',
          error: 'Nomor pengirim tidak ada dalam whitelist',
        });
        res.status(403).json({
          error: 'Nomor pengirim tidak diizinkan membuat transaksi',
        });
        return;
      }

      let orderText = incoming.text;
      if (incoming.isVoiceNote && incoming.audio) {
        try {
          orderText = await transcribeVoiceNote(cfg, incoming.audio);
        } catch (err) {
          const errMsg =
            err instanceof Error ? err.message : 'Gagal transkrip Voice Note';
          await store.appendWaLog({
            direction: 'inbound',
            kind: 'order_voice',
            sender: incoming.sender,
            recipient: store.getSnapshot().settings.storeName,
            rawText: '[Voice Note]',
            status: 'failed',
            error: errMsg,
          });
          if (incoming.replyTo) {
            await sendWhatsAppMessage(
              cfg,
              incoming.replyTo,
              `⚠️ Voice Note tidak dapat diproses: ${errMsg}`
            );
          }
          res.status(400).json({ error: errMsg });
          return;
        }
      }

      const result = await handleWaOrderExecution({
        text: orderText,
        sender: incoming.sender,
        replyTo: incoming.replyTo,
        isVoice: incoming.isVoiceNote,
        commit: true,
        sendReply: true,
      });

      res.json({
        ...result,
        transcript: incoming.isVoiceNote ? orderText : undefined,
      });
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

  // WhatsApp Bot Config, Logs, Test Notify & Order/Voice Simulator
  router.get(
    '/wa/config',
    wrapAsync(async (_req, res) => {
      await store.refreshFromRemote();
      res.json(store.getWaConfig());
    })
  );

  router.put(
    '/wa/config',
    wrapAsync(async (req, res) => {
      const updated = await store.updateWaConfig(req.body || {});
      res.json(updated);
    })
  );

  router.get(
    '/wa/logs',
    wrapAsync(async (_req, res) => {
      await store.refreshFromRemote();
      res.json(store.getWaLogs());
    })
  );

  router.post(
    '/wa/test-notify',
    wrapAsync(async (req, res) => {
      await store.refreshFromRemote();
      const cfg = store.getWaConfig();
      const target = normalizeWaPhone(
        String(req.body?.target || cfg.notifyNumbers[0] || '')
      );
      if (!target) {
        res.status(400).json({ error: 'Masukkan minimal 1 nomor WA tujuan notifikasi' });
        return;
      }
      const snap = store.getSnapshot();
      const testMsg = `✅ *Tes Bot WA ${snap.settings.storeName}*\nBot siap mengirim notifikasi transaksi baru & menerima order template/voice note.`;
      const result = await sendWhatsAppMessage(cfg, target, testMsg);
      await store.appendWaLog({
        direction: 'outbound',
        kind: 'test',
        sender: 'KasirKu Bot',
        recipient: target,
        rawText: testMsg,
        status: result.ok ? 'sent' : 'failed',
        ...(result.error ? { error: result.error } : {}),
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error || 'Gagal mengirim tes WhatsApp' });
        return;
      }
      res.json({ ok: true, recipient: target });
    })
  );

  router.post(
    '/wa/simulate',
    wrapAsync(async (req, res) => {
      await store.refreshFromRemote();
      const cfg = store.getWaConfig();
      const commit = Boolean(req.body?.commit);
      const audioBase64 = req.body?.audioBase64
        ? String(req.body.audioBase64)
        : undefined;
      const mimeType = req.body?.mimeType
        ? String(req.body.mimeType)
        : 'audio/webm';
      let text = String(req.body?.text ?? '').trim();
      const isVoice = Boolean(audioBase64);

      if (audioBase64) {
        text = await transcribeVoiceNote(cfg, { base64: audioBase64, mimeType });
      }

      const result = await handleWaOrderExecution({
        text,
        sender: String(req.body?.sender || 'Simulator App'),
        replyTo: '',
        isVoice,
        commit,
        sendReply: false,
      });

      res.json({
        ...result,
        transcript: isVoice ? text : undefined,
      });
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
