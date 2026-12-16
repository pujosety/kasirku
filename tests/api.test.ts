import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createAppServer } from '../server/src/index';
import { parseQris } from '../shared/qris';

test('Full Auth, POS, Dynamic QRIS, Stock Opname, Reports & Finance API lifecycle', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kasir-pos-test-'));
  const handle = await createAppServer({ port: 0, dataDir: tmpDir });
  const baseUrl = `http://127.0.0.1:${handle.port}`;

  try {
    // 0. Unauthenticated request to protected endpoint returns 401
    const unauthRes = await fetch(`${baseUrl}/api/bootstrap`);
    assert.equal(unauthRes.status, 401);

    // Wrong password & legacy admin default rejected
    const badLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'desft', password: 'wrong' }),
    });
    assert.equal(badLoginRes.status, 400);

    const legacyLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: '123456' }),
    });
    assert.equal(legacyLoginRes.status, 400);

    // Login with default desft / lal4l1li
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'desft', password: 'lal4l1li' }),
    });
    assert.equal(loginRes.status, 200);
    const loginData = (await loginRes.json()) as {
      token: string;
      user: { username: string; isDefaultPassword: boolean };
    };
    assert.ok(loginData.token);
    assert.equal(loginData.user.username, 'desft');
    assert.equal(loginData.user.isDefaultPassword, false);

    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${loginData.token}`,
    };

    // 1. Bootstrap returns seeded products
    const bootRes = await fetch(`${baseUrl}/api/bootstrap`, { headers: authHeaders });
    assert.equal(bootRes.status, 200);
    const boot = (await bootRes.json()) as {
      products: { id: string; stock: number; price: number }[];
    };
    assert.ok(boot.products.length >= 5);
    const firstProd = boot.products[0];
    const initialStock = firstProd.stock;

    // 2. Create Cash transaction
    const cashTxRes = await fetch(`${baseUrl}/api/transactions`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        items: [{ productId: firstProd.id, qty: 2 }],
        paymentMethod: 'cash',
        amountPaid: firstProd.price * 2 + 10000,
      }),
    });
    assert.equal(cashTxRes.status, 201);
    const cashTx = (await cashTxRes.json()) as {
      id: string;
      total: number;
      changeAmount: number;
    };
    assert.equal(cashTx.total, firstProd.price * 2);
    assert.equal(cashTx.changeAmount, 10000);

    // 3. Create QRIS transaction (auto-generates dynamic QRIS with exact total)
    const qrisTxRes = await fetch(`${baseUrl}/api/transactions`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        items: [{ productId: firstProd.id, qty: 1 }],
        paymentMethod: 'qris',
        amountPaid: firstProd.price,
      }),
    });
    assert.equal(qrisTxRes.status, 201);
    const qrisTx = (await qrisTxRes.json()) as {
      id: string;
      total: number;
      qrisPayload: string;
    };
    const parsedQris = parseQris(qrisTx.qrisPayload);
    assert.equal(parsedQris.valid, true);
    assert.equal(parsedQris.crcValid, true);
    assert.equal(parsedQris.isDynamic, true);
    assert.equal(parsedQris.amount, qrisTx.total);

    // 4. Stock Opname adjusts stock and records discrepancy
    const opRes = await fetch(`${baseUrl}/api/stock-opname`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        officerName: 'Budi',
        note: 'Cek shift malam',
        counts: [{ productId: firstProd.id, physicalStock: initialStock - 5 }],
      }),
    });
    assert.equal(opRes.status, 201);
    const op = (await opRes.json()) as {
      discrepancyCount: number;
      entries: { systemStock: number; physicalStock: number; variance: number }[];
    };
    assert.equal(op.discrepancyCount, 1);
    assert.equal(op.entries[0].systemStock, initialStock - 3);
    assert.equal(op.entries[0].physicalStock, initialStock - 5);
    assert.equal(op.entries[0].variance, -2);

    // 5. Daily & Monthly Report reflect Cash + QRIS totals
    const dailyRes = await fetch(`${baseUrl}/api/reports/daily`, { headers: authHeaders });
    assert.equal(dailyRes.status, 200);
    const daily = (await dailyRes.json()) as {
      transactionCount: number;
      cashTotal: number;
      qrisTotal: number;
      netSales: number;
    };
    assert.equal(daily.transactionCount, 2);
    assert.equal(daily.cashTotal, cashTx.total);
    assert.equal(daily.qrisTotal, qrisTx.total);
    assert.equal(daily.netSales, cashTx.total + qrisTx.total);

    const monthlyRes = await fetch(`${baseUrl}/api/reports/monthly`, { headers: authHeaders });
    assert.equal(monthlyRes.status, 200);
    const monthly = (await monthlyRes.json()) as {
      transactionCount: number;
      opnameCount: number;
    };
    assert.equal(monthly.transactionCount, 2);
    assert.equal(monthly.opnameCount, 1);

    // 6. Void restores stock
    const voidRes = await fetch(`${baseUrl}/api/transactions/${qrisTx.id}/void`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ reason: 'Salah input' }),
    });
    assert.equal(voidRes.status, 200);

    const prodAfterVoidRes = await fetch(`${baseUrl}/api/products`, { headers: authHeaders });
    const prodAfterVoid = (await prodAfterVoidRes.json()) as {
      id: string;
      stock: number;
    }[];
    const updated = prodAfterVoid.find((p) => p.id === firstProd.id);
    assert.equal(updated?.stock, initialStock - 4);

    // 7. Custom Nominal Bebas QRIS checkout works without affecting catalog stock
    const customRes = await fetch(`${baseUrl}/api/transactions`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        items: [{ productId: 'CUSTOM', qty: 1, customName: 'Pesanan Khusus', customPrice: 45000 }],
        paymentMethod: 'qris',
        amountPaid: 45000,
      }),
    });
    assert.equal(customRes.status, 201);
    const customTx = (await customRes.json()) as {
      total: number;
      qrisPayload: string;
    };
    assert.equal(customTx.total, 45000);
    assert.equal(parseQris(customTx.qrisPayload).amount, 45000);

    // 8. Categories & StockConfig CRUD
    const catRes = await fetch(`${baseUrl}/api/categories`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ name: 'Dessert', color: 'amber' }),
    });
    assert.equal(catRes.status, 201);

    const cfgRes = await fetch(`${baseUrl}/api/stock-config`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        defaultMinStock: 7,
        units: ['pcs', 'box'],
        stockPresets: [0, 12, 24],
        allowNegativeStock: false,
      }),
    });
    assert.equal(cfgRes.status, 200);
    const cfg = (await cfgRes.json()) as { defaultMinStock: number; units: string[] };
    assert.equal(cfg.defaultMinStock, 7);
    assert.deepEqual(cfg.units, ['pcs', 'box']);

    // 9. Cash Drawer & Finance Summary
    await fetch(`${baseUrl}/api/cash-movements`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        type: 'opening',
        amount: 200000,
        description: 'Modal awal pagi',
      }),
    });
    await fetch(`${baseUrl}/api/cash-movements`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        type: 'cash_out',
        amount: 25000,
        description: 'Beli es batu',
      }),
    });

    const finRes = await fetch(`${baseUrl}/api/finance?range=today`, { headers: authHeaders });
    assert.equal(finRes.status, 200);
    const fin = (await finRes.json()) as {
      currentDrawerBalance: number;
      periodCashSales: number;
      periodQrisSales: number;
      operatingExpenses: number;
    };
    assert.equal(fin.currentDrawerBalance, 200000 + cashTx.total - 25000);
    assert.equal(fin.periodCashSales, cashTx.total);
    assert.equal(fin.periodQrisSales, 45000);
    assert.equal(fin.operatingExpenses, 25000);

    // 10. Shift Close & Stock Movements
    const shiftRes = await fetch(`${baseUrl}/api/shift-close`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        physicalCash: fin.currentDrawerBalance - 5000,
        note: 'Selisih 5rb',
      }),
    });
    assert.equal(shiftRes.status, 201);
    const shift = (await shiftRes.json()) as { variance: number };
    assert.equal(shift.variance, -5000);

    const finalBoot = (await (await fetch(`${baseUrl}/api/bootstrap`, { headers: authHeaders })).json()) as {
      stockMovements: { type: string }[];
    };
    assert.ok(finalBoot.stockMovements.length >= 3);

    // 11. Change credentials & verify new password works
    const updAuthRes = await fetch(`${baseUrl}/api/auth/credentials`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        currentPassword: 'lal4l1li',
        newUsername: 'owner',
        newDisplayName: 'Pemilik Toko',
        newPassword: 'secret99',
      }),
    });
    assert.equal(updAuthRes.status, 200);
    const updAuth = (await updAuthRes.json()) as {
      user: { username: string; isDefaultPassword: boolean };
    };
    assert.equal(updAuth.user.username, 'owner');
    assert.equal(updAuth.user.isDefaultPassword, false);

    const reloginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: 'secret99' }),
    });
    assert.equal(reloginRes.status, 200);
  } finally {
    await handle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
