import {
  AnalyticsSummary,
  AppDatabase,
  CashLedgerEntry,
  CategoryItem,
  CheckoutItemInput,
  DailyReportSummary,
  FinanceSummary,
  MonthlyReportDayRow,
  MonthlyReportSummary,
  Product,
  StockConfig,
} from './types';

/** Convert ISO date string into local YYYY-MM-DD */
export function toLocalDateKey(isoOrDate: string | Date, tzOffsetMinutes = 420): string {
  // Default WIB (UTC+7 = 420 min) if running on UTC server like Wasmer Edge,
  // or use explicit browser local offset on client if passed.
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  const shifted = new Date(d.getTime() + tzOffsetMinutes * 60_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function buildDailyReport(
  db: AppDatabase,
  date: string,
  tzOffsetMinutes = 420
): DailyReportSummary {
  const dayTx = db.transactions
    .filter((tx) => toLocalDateKey(tx.createdAt, tzOffsetMinutes) === date)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const completed = dayTx.filter((tx) => tx.status === 'completed');
  const voidedCount = dayTx.length - completed.length;

  let grossSales = 0;
  let totalDiscount = 0;
  let totalTax = 0;
  let netSales = 0;
  let totalCost = 0;
  let cashTotal = 0;
  let cashCount = 0;
  let qrisTotal = 0;
  let qrisCount = 0;
  let itemsSold = 0;

  for (const tx of completed) {
    grossSales += tx.subtotal;
    totalDiscount += tx.discount;
    totalTax += tx.taxAmount;
    netSales += tx.total;
    totalCost += tx.totalCost;
    itemsSold += tx.items.reduce((sum, item) => sum + item.qty, 0);
    if (tx.paymentMethod === 'cash') {
      cashTotal += tx.total;
      cashCount += 1;
    } else {
      qrisTotal += tx.total;
      qrisCount += 1;
    }
  }

  return {
    date,
    transactionCount: completed.length,
    voidedCount,
    grossSales,
    totalDiscount,
    totalTax,
    netSales,
    totalCost,
    grossProfit: netSales - totalTax - totalCost,
    cashTotal,
    cashCount,
    qrisTotal,
    qrisCount,
    itemsSold,
    transactions: dayTx,
  };
}

export function buildMonthlyReport(
  db: AppDatabase,
  month: string,
  tzOffsetMinutes = 420
): MonthlyReportSummary {
  const monthTx = db.transactions.filter((tx) =>
    toLocalDateKey(tx.createdAt, tzOffsetMinutes).startsWith(month)
  );
  const completed = monthTx.filter((tx) => tx.status === 'completed');
  const voidedCount = monthTx.length - completed.length;

  const dayMap = new Map<string, MonthlyReportDayRow>();

  let grossSales = 0;
  let totalDiscount = 0;
  let totalTax = 0;
  let netSales = 0;
  let totalCost = 0;
  let cashTotal = 0;
  let cashCount = 0;
  let qrisTotal = 0;
  let qrisCount = 0;
  let itemsSold = 0;

  for (const tx of completed) {
    const dayKey = toLocalDateKey(tx.createdAt, tzOffsetMinutes);
    const existing = dayMap.get(dayKey) ?? {
      date: dayKey,
      transactionCount: 0,
      netSales: 0,
      cashTotal: 0,
      qrisTotal: 0,
      grossProfit: 0,
    };

    const profit = tx.total - tx.taxAmount - tx.totalCost;
    existing.transactionCount += 1;
    existing.netSales += tx.total;
    existing.grossProfit += profit;

    grossSales += tx.subtotal;
    totalDiscount += tx.discount;
    totalTax += tx.taxAmount;
    netSales += tx.total;
    totalCost += tx.totalCost;
    itemsSold += tx.items.reduce((sum, item) => sum + item.qty, 0);

    if (tx.paymentMethod === 'cash') {
      cashTotal += tx.total;
      cashCount += 1;
      existing.cashTotal += tx.total;
    } else {
      qrisTotal += tx.total;
      qrisCount += 1;
      existing.qrisTotal += tx.total;
    }

    dayMap.set(dayKey, existing);
  }

  const opnameCount = db.stockOpnames.filter((op) =>
    toLocalDateKey(op.createdAt, tzOffsetMinutes).startsWith(month)
  ).length;

  const dailyBreakdown = Array.from(dayMap.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  return {
    month,
    transactionCount: completed.length,
    voidedCount,
    grossSales,
    totalDiscount,
    totalTax,
    netSales,
    totalCost,
    grossProfit: netSales - totalTax - totalCost,
    cashTotal,
    cashCount,
    qrisTotal,
    qrisCount,
    itemsSold,
    opnameCount,
    dailyBreakdown,
  };
}

export function buildAnalytics(
  db: AppDatabase,
  range: 'today' | '7d' | '30d',
  tzOffsetMinutes = 420
): AnalyticsSummary {
  const now = new Date();
  const todayKey = toLocalDateKey(now, tzOffsetMinutes);

  const daysBack = range === 'today' ? 0 : range === '7d' ? 6 : 29;
  const startDate = new Date(now.getTime() - daysBack * 86_400_000);
  const startKey = toLocalDateKey(startDate, tzOffsetMinutes);

  const completed = db.transactions.filter((tx) => {
    if (tx.status !== 'completed') return false;
    const key = toLocalDateKey(tx.createdAt, tzOffsetMinutes);
    return key >= startKey && key <= todayKey;
  });

  let totalRevenue = 0;
  let totalProfit = 0;
  let itemsSold = 0;
  let cashRevenue = 0;
  let qrisRevenue = 0;
  let cashCount = 0;
  let qrisCount = 0;

  const productAgg = new Map<
    string,
    { productId: string; name: string; qty: number; revenue: number; profit: number }
  >();
  const categoryAgg = new Map<string, { category: string; revenue: number; qty: number }>();
  const productLookup = new Map<string, Product>(db.products.map((p) => [p.id, p]));

  const trendMap = new Map<string, { label: string; revenue: number; profit: number; count: number }>();

  if (range === 'today') {
    for (let h = 0; h < 24; h++) {
      const label = `${String(h).padStart(2, '0')}:00`;
      trendMap.set(label, { label, revenue: 0, profit: 0, count: 0 });
    }
  } else {
    for (let i = daysBack; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86_400_000);
      const key = toLocalDateKey(d, tzOffsetMinutes);
      trendMap.set(key, { label: key.slice(5), revenue: 0, profit: 0, count: 0 });
    }
  }

  for (const tx of completed) {
    const profit = tx.total - tx.taxAmount - tx.totalCost;
    totalRevenue += tx.total;
    totalProfit += profit;

    if (tx.paymentMethod === 'cash') {
      cashRevenue += tx.total;
      cashCount += 1;
    } else {
      qrisRevenue += tx.total;
      qrisCount += 1;
    }

    if (range === 'today') {
      const shifted = new Date(new Date(tx.createdAt).getTime() + tzOffsetMinutes * 60_000);
      const hourLabel = `${String(shifted.getUTCHours()).padStart(2, '0')}:00`;
      const bucket = trendMap.get(hourLabel);
      if (bucket) {
        bucket.revenue += tx.total;
        bucket.profit += profit;
        bucket.count += 1;
      }
    } else {
      const key = toLocalDateKey(tx.createdAt, tzOffsetMinutes);
      const bucket = trendMap.get(key);
      if (bucket) {
        bucket.revenue += tx.total;
        bucket.profit += profit;
        bucket.count += 1;
      }
    }

    for (const item of tx.items) {
      itemsSold += item.qty;
      const itemProfit = item.subtotal - item.costPrice * item.qty;
      const prev = productAgg.get(item.productId) ?? {
        productId: item.productId,
        name: item.name,
        qty: 0,
        revenue: 0,
        profit: 0,
      };
      prev.qty += item.qty;
      prev.revenue += item.subtotal;
      prev.profit += itemProfit;
      productAgg.set(item.productId, prev);

      const cat = productLookup.get(item.productId)?.category || 'Lainnya';
      const prevCat = categoryAgg.get(cat) ?? { category: cat, revenue: 0, qty: 0 };
      prevCat.revenue += item.subtotal;
      prevCat.qty += item.qty;
      categoryAgg.set(cat, prevCat);
    }
  }

  const trend = Array.from(trendMap.values());
  const topProducts = Array.from(productAgg.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);
  const categoryBreakdown = Array.from(categoryAgg.values()).sort(
    (a, b) => b.revenue - a.revenue
  );
  const lowStockProducts = db.products
    .filter((p) => p.active && p.stock <= p.minStock)
    .sort((a, b) => a.stock - b.stock);

  return {
    range,
    totalRevenue,
    totalProfit,
    totalTransactions: completed.length,
    averageOrderValue: completed.length > 0 ? Math.round(totalRevenue / completed.length) : 0,
    itemsSold,
    cashRevenue,
    qrisRevenue,
    cashCount,
    qrisCount,
    trend,
    topProducts,
    categoryBreakdown,
    lowStockProducts,
  };
}

export function createSeedProducts(): Product[] {
  const now = new Date().toISOString();
  const seeds = [
    { sku: 'KPI-001', name: 'Kopi Susu Gula Aren', category: 'Minuman', price: 18000, costPrice: 9000, stock: 45, minStock: 10, unit: 'cup' },
    { sku: 'KPI-002', name: 'Americano Iced', category: 'Minuman', price: 15000, costPrice: 6500, stock: 50, minStock: 10, unit: 'cup' },
    { sku: 'MNM-003', name: 'Matcha Latte', category: 'Minuman', price: 22000, costPrice: 11000, stock: 30, minStock: 8, unit: 'cup' },
    { sku: 'MNM-004', name: 'Air Mineral 600ml', category: 'Minuman', price: 5000, costPrice: 2500, stock: 80, minStock: 15, unit: 'btl' },
    { sku: 'MKN-001', name: 'Croissant Butter', category: 'Makanan', price: 20000, costPrice: 10500, stock: 24, minStock: 6, unit: 'pcs' },
    { sku: 'MKN-002', name: 'Roti Bakar Coklat Keju', category: 'Makanan', price: 18000, costPrice: 8500, stock: 20, minStock: 5, unit: 'porsi' },
    { sku: 'MKN-003', name: 'Nasi Goreng Spesial', category: 'Makanan', price: 28000, costPrice: 15000, stock: 18, minStock: 5, unit: 'porsi' },
    { sku: 'SNK-001', name: 'Kentang Goreng', category: 'Snack', price: 15000, costPrice: 7000, stock: 35, minStock: 8, unit: 'porsi' },
    { sku: 'SNK-002', name: 'Dimsum Ayam (4 pcs)', category: 'Snack', price: 16000, costPrice: 8500, stock: 28, minStock: 8, unit: 'porsi' },
    { sku: 'RTL-001', name: 'Biji Kopi House Blend 250g', category: 'Retail', price: 75000, costPrice: 45000, stock: 12, minStock: 4, unit: 'pack' },
  ];

  return seeds.map((s, idx) => ({
    id: `prod-${idx + 1}`,
    ...s,
    active: true,
    createdAt: now,
    updatedAt: now,
  }));
}

export function createDefaultCategories(): CategoryItem[] {
  return [
    { id: 'cat-1', name: 'Minuman', color: 'emerald' },
    { id: 'cat-2', name: 'Makanan', color: 'amber' },
    { id: 'cat-3', name: 'Snack', color: 'teal' },
    { id: 'cat-4', name: 'Retail', color: 'sky' },
  ];
}

export function createDefaultStockConfig(): StockConfig {
  return {
    defaultMinStock: 5,
    units: ['pcs', 'cup', 'porsi', 'btl', 'pack', 'box', 'kg'],
    stockPresets: [0, 10, 25, 50, 100],
    allowNegativeStock: false,
  };
}

export function resolveCheckoutItems(
  products: Product[],
  reqItems: CheckoutItemInput[],
  allowNegativeStock = false
): { product: Product; qty: number; discount: number; deductStock: boolean }[] {
  const resolved: {
    product: Product;
    qty: number;
    discount: number;
    deductStock: boolean;
  }[] = [];

  for (const reqItem of reqItems) {
    const qty = Math.max(1, Math.floor(reqItem.qty || 1));
    if (reqItem.productId === 'CUSTOM' || reqItem.customPrice !== undefined) {
      const customPrice = Math.round(Number(reqItem.customPrice ?? 0));
      if (!Number.isFinite(customPrice) || customPrice <= 0) {
        throw new Error('Nominal transaksi bebas harus lebih besar dari Rp 0');
      }
      const now = new Date().toISOString();
      resolved.push({
        product: {
          id: 'CUSTOM',
          sku: 'CUSTOM',
          name: (reqItem.customName || 'Transaksi Nominal Bebas').trim(),
          category: 'Nominal Bebas',
          price: customPrice,
          costPrice: 0,
          stock: 999999,
          minStock: 0,
          unit: 'trx',
          active: true,
          createdAt: now,
          updatedAt: now,
        },
        qty,
        discount: reqItem.discount ?? 0,
        deductStock: false,
      });
      continue;
    }

    const product = products.find((p) => p.id === reqItem.productId);
    if (!product) {
      throw new Error(`Produk tidak ditemukan: ${reqItem.productId}`);
    }
    if (!allowNegativeStock && product.stock < qty) {
      throw new Error(
        `Stok "${product.name}" tidak mencukupi (tersisa ${product.stock})`
      );
    }
    resolved.push({
      product,
      qty,
      discount: reqItem.discount ?? 0,
      deductStock: true,
    });
  }

  return resolved;
}

export function computeDrawerBalance(db: AppDatabase): number {
  let balance = 0;
  for (const tx of db.transactions) {
    if (tx.status === 'completed' && tx.paymentMethod === 'cash') {
      balance += tx.total;
    }
  }
  for (const mv of db.cashMovements ?? []) {
    if (mv.type === 'opening' || mv.type === 'cash_in') balance += mv.amount;
    else if (mv.type === 'cash_out' || mv.type === 'deposit') balance -= mv.amount;
  }
  return balance;
}

export function buildFinanceSummary(
  db: AppDatabase,
  range: 'today' | '7d' | 'month' | 'all' = 'today',
  tzOffsetMinutes = 420
): FinanceSummary {
  const now = new Date();
  const todayKey = toLocalDateKey(now, tzOffsetMinutes);
  const monthKey = todayKey.slice(0, 7);
  const sevenDaysAgoKey = toLocalDateKey(
    new Date(now.getTime() - 6 * 86_400_000),
    tzOffsetMinutes
  );

  const inRange = (iso: string) => {
    if (range === 'all') return true;
    const key = toLocalDateKey(iso, tzOffsetMinutes);
    if (range === 'today') return key === todayKey;
    if (range === '7d') return key >= sevenDaysAgoKey && key <= todayKey;
    return key.startsWith(monthKey);
  };

  // Current cumulative cash drawer breakdown
  let drawerOpening = 0;
  let drawerCashSales = 0;
  let drawerCashIn = 0;
  let drawerCashOut = 0;
  let drawerDeposits = 0;

  for (const tx of db.transactions) {
    if (tx.status === 'completed' && tx.paymentMethod === 'cash') {
      drawerCashSales += tx.total;
    }
  }
  for (const mv of db.cashMovements ?? []) {
    if (mv.type === 'opening') drawerOpening += mv.amount;
    else if (mv.type === 'cash_in') drawerCashIn += mv.amount;
    else if (mv.type === 'cash_out') drawerCashOut += mv.amount;
    else if (mv.type === 'deposit') drawerDeposits += mv.amount;
  }

  const currentDrawerBalance =
    drawerOpening + drawerCashSales + drawerCashIn - drawerCashOut - drawerDeposits;

  // Period P&L
  let grossSales = 0;
  let totalDiscount = 0;
  let totalTax = 0;
  let totalCollected = 0;
  let periodCashSales = 0;
  let periodQrisSales = 0;
  let cashTxCount = 0;
  let qrisTxCount = 0;
  let totalCost = 0;
  let operatingExpenses = 0;

  for (const tx of db.transactions) {
    if (tx.status !== 'completed' || !inRange(tx.createdAt)) continue;
    grossSales += tx.subtotal;
    totalDiscount += tx.discount;
    totalTax += tx.taxAmount;
    totalCollected += tx.total;
    totalCost += tx.totalCost;
    if (tx.paymentMethod === 'cash') {
      periodCashSales += tx.total;
      cashTxCount += 1;
    } else {
      periodQrisSales += tx.total;
      qrisTxCount += 1;
    }
  }

  for (const mv of db.cashMovements ?? []) {
    if (!inRange(mv.createdAt)) continue;
    if (mv.type === 'cash_out') {
      operatingExpenses += mv.amount;
    }
  }

  const netSalesBeforeTax = Math.max(0, grossSales - totalDiscount);
  const grossProfit = netSalesBeforeTax - totalCost;
  const grossMarginPct =
    netSalesBeforeTax > 0 ? Math.round((grossProfit / netSalesBeforeTax) * 100) : 0;
  const netOperatingProfit = grossProfit - operatingExpenses;

  // Inventory valuation
  let inventoryCostValue = 0;
  let inventoryRetailValue = 0;
  for (const p of db.products) {
    const qty = Math.max(0, p.stock);
    inventoryCostValue += qty * p.costPrice;
    inventoryRetailValue += qty * p.price;
  }

  // Chronological Ledger (compute running balance chronologically, then filter & reverse)
  type RawEvent = Omit<CashLedgerEntry, 'runningDrawerBalance'>;
  const rawEvents: RawEvent[] = [];

  for (const tx of db.transactions) {
    if (tx.paymentMethod === 'cash') {
      rawEvents.push({
        id: `led-tx-${tx.id}`,
        createdAt: tx.createdAt,
        kind: 'sale_cash',
        label: 'Penjualan Tunai',
        description: `${tx.invoiceNo}${tx.customerName ? ` • ${tx.customerName}` : ''}`,
        amount: tx.total,
        affectsDrawer: true,
        drawerDelta: tx.total,
      });
      if (tx.status === 'voided') {
        rawEvents.push({
          id: `led-void-${tx.id}`,
          createdAt: tx.voidedAt || tx.createdAt,
          kind: 'void_cash',
          label: 'Void Tunai',
          description: `${tx.invoiceNo} (${tx.voidReason || 'Dibatalkan'})`,
          amount: tx.total,
          affectsDrawer: true,
          drawerDelta: -tx.total,
        });
      }
    } else if (tx.status === 'completed') {
      rawEvents.push({
        id: `led-qris-${tx.id}`,
        createdAt: tx.createdAt,
        kind: 'sale_qris',
        label: 'Penjualan QRIS',
        description: `${tx.invoiceNo}${tx.customerName ? ` • ${tx.customerName}` : ''}`,
        amount: tx.total,
        affectsDrawer: false,
        drawerDelta: 0,
      });
    }
  }

  for (const mv of db.cashMovements ?? []) {
    const delta =
      mv.type === 'opening' || mv.type === 'cash_in' ? mv.amount : -mv.amount;
    const label =
      mv.type === 'opening'
        ? 'Modal Awal Laci'
        : mv.type === 'cash_in'
        ? 'Kas Masuk'
        : mv.type === 'cash_out'
        ? 'Kas Keluar'
        : 'Setor ke Bank';
    rawEvents.push({
      id: `led-mv-${mv.id}`,
      createdAt: mv.createdAt,
      kind: mv.type,
      label,
      description: `${mv.description} (${mv.operatorName})`,
      amount: mv.amount,
      affectsDrawer: true,
      drawerDelta: delta,
      cashMovementId: mv.id,
    });
  }

  rawEvents.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  let running = 0;
  const withRunning: CashLedgerEntry[] = rawEvents.map((ev) => {
    running += ev.drawerDelta;
    return { ...ev, runningDrawerBalance: running };
  });

  const ledger = withRunning.filter((ev) => inRange(ev.createdAt)).reverse();

  return {
    range,
    drawerOpening,
    drawerCashSales,
    drawerCashIn,
    drawerCashOut,
    drawerDeposits,
    currentDrawerBalance,
    grossSales,
    totalDiscount,
    netSalesBeforeTax,
    totalTax,
    totalCollected,
    periodCashSales,
    periodQrisSales,
    cashTxCount,
    qrisTxCount,
    totalCost,
    grossProfit,
    grossMarginPct,
    operatingExpenses,
    netOperatingProfit,
    inventoryCostValue,
    inventoryRetailValue,
    potentialInventoryProfit: inventoryRetailValue - inventoryCostValue,
    ledger,
  };
}

export function computeTransactionTotals(
  items: { product: Product; qty: number; discount: number }[],
  orderDiscount: number,
  taxRate: number
) {
  let subtotal = 0;
  let totalCost = 0;
  const txItems = items.map(({ product, qty, discount }) => {
    const safeQty = Math.max(1, Math.floor(qty));
    const safeLineDiscount = Math.max(0, Math.min(product.price * safeQty, Math.round(discount || 0)));
    const lineSubtotal = product.price * safeQty - safeLineDiscount;
    subtotal += lineSubtotal;
    totalCost += product.costPrice * safeQty;
    return {
      productId: product.id,
      sku: product.sku,
      name: product.name,
      price: product.price,
      costPrice: product.costPrice,
      qty: safeQty,
      discount: safeLineDiscount,
      subtotal: lineSubtotal,
    };
  });

  const safeOrderDiscount = Math.max(0, Math.min(subtotal, Math.round(orderDiscount || 0)));
  const afterDiscount = Math.max(0, subtotal - safeOrderDiscount);
  const safeTaxRate = Math.max(0, taxRate || 0);
  const taxAmount = Math.round((afterDiscount * safeTaxRate) / 100);
  const total = afterDiscount + taxAmount;

  return {
    items: txItems,
    subtotal,
    discount: safeOrderDiscount,
    taxRate: safeTaxRate,
    taxAmount,
    total,
    totalCost,
  };
}
