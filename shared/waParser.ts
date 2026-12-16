import {
  CheckoutItemInput,
  PaymentMethod,
  Product,
  StoreSettings,
  Transaction,
} from './types';

export interface WaOrderParseResult {
  matched: boolean;
  items: CheckoutItemInput[];
  matchedSummary: { name: string; qty: number; price: number }[];
  unmatchedSegments: string[];
  paymentMethod: PaymentMethod;
  customerName?: string;
  note?: string;
  suggestions: string[];
  reason?: string;
}

export function normalizeWaPhone(raw: string): string {
  const withoutJid = String(raw || '').split('@')[0];
  const digits = withoutJid.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

export function formatWaOrderTemplate(): string {
  return [
    'KASIR',
    'Item: Kopi Susu Gula Aren x2, Croissant Butter x1',
    'Bayar: QRIS',
    'Pelanggan: Budi',
    'Catatan: Meja 3',
  ].join('\n');
}

function formatIdr(n: number): string {
  return `Rp ${Math.round(n || 0).toLocaleString('id-ID')}`;
}

export function formatNewTxNotification(
  tx: Transaction,
  settings: StoreSettings,
  drawerBalance: number,
  lowStockProducts: Product[]
): string {
  const lines = [
    `*🔔 TRANSAKSI BARU — ${settings.storeName}*`,
    `No: *${tx.invoiceNo}*`,
    `Metode: *${tx.paymentMethod.toUpperCase()}* | Kasir: ${tx.cashierName}`,
    ...(tx.customerName ? [`Pelanggan: ${tx.customerName}`] : []),
    ...(tx.note ? [`Catatan: ${tx.note}`] : []),
    '------------------------',
    ...tx.items.map(
      (it) => `• ${it.name} (${it.qty}x) = ${formatIdr(it.subtotal)}`
    ),
    '------------------------',
    ...(tx.discount > 0 ? [`Diskon: -${formatIdr(tx.discount)}`] : []),
    ...(tx.taxAmount > 0 ? [`Pajak (${tx.taxRate}%): ${formatIdr(tx.taxAmount)}`] : []),
    `*TOTAL: ${formatIdr(tx.total)}*`,
    `Saldo Laci Tunai: ${formatIdr(drawerBalance)}`,
  ];

  if (lowStockProducts.length > 0) {
    lines.push('');
    lines.push(
      `⚠️ Stok menipis: ${lowStockProducts
        .slice(0, 4)
        .map((p) => `${p.name} (sisa ${p.stock})`)
        .join(', ')}`
    );
  }
  return lines.join('\n');
}

export function formatWaOrderReply(
  tx: Transaction,
  settings: StoreSettings,
  dynamicQrisPayload?: string
): string {
  const lines = [
    `✅ *Pesanan Dicatat — ${settings.storeName}*`,
    `Invoice: *${tx.invoiceNo}*`,
    `Metode: *${tx.paymentMethod.toUpperCase()}*`,
    ...(tx.customerName ? [`Pelanggan: ${tx.customerName}`] : []),
    ...(tx.note ? [`Catatan: ${tx.note}`] : []),
    '------------------------',
    ...tx.items.map(
      (it) => `• ${it.name} x${it.qty} = ${formatIdr(it.subtotal)}`
    ),
    '------------------------',
    `*TOTAL TAGIHAN: ${formatIdr(tx.total)}*`,
  ];

  if (tx.paymentMethod === 'qris' && dynamicQrisPayload) {
    lines.push('');
    lines.push(`Kode QRIS Dinamis (${formatIdr(tx.total)}):`);
    lines.push(dynamicQrisPayload);
  }
  lines.push('');
  lines.push(settings.receiptFooter || 'Terima kasih!');
  return lines.join('\n');
}

const INDONESIAN_NUM_WORDS: [RegExp, string][] = [
  [/\bdua\s+puluh\b/gi, '20'],
  [/\btiga\s+puluh\b/gi, '30'],
  [/\bempat\s+puluh\b/gi, '40'],
  [/\blima\s+puluh\b/gi, '50'],
  [/\bdua\s+belas\b/gi, '12'],
  [/\btiga\s+belas\b/gi, '13'],
  [/\bempat\s+belas\b/gi, '14'],
  [/\blima\s+belas\b/gi, '15'],
  [/\benam\s+belas\b/gi, '16'],
  [/\btujuh\s+belas\b/gi, '17'],
  [/\bdelapan\s+belas\b/gi, '18'],
  [/\bsembilan\s+belas\b/gi, '19'],
  [/\bsebelas\b/gi, '11'],
  [/\bsepuluh\b/gi, '10'],
  [/\bsembilan\b/gi, '9'],
  [/\bdelapan\b/gi, '8'],
  [/\btujuh\b/gi, '7'],
  [/\benam\b/gi, '6'],
  [/\blima\b/gi, '5'],
  [/\bempat\b/gi, '4'],
  [/\btiga\b/gi, '3'],
  [/\bdua\b/gi, '2'],
  [/\b(?:satu|sebuah|sebiji|sebungkus|segelas|secangkir|seporsi)\b/gi, '1'],
];

function replaceIndonesianQtyWords(input: string): string {
  let out = input;
  for (const [rx, num] of INDONESIAN_NUM_WORDS) {
    out = out.replace(rx, num);
  }
  return out;
}

function normalizeTokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0);
}

const STOP_WORDS = new Set([
  'kasir',
  'order',
  'pesan',
  'beli',
  'mau',
  'tolong',
  'bikinin',
  'buat',
  'buatkan',
  'transaksi',
  'item',
  'menu',
  'yang',
  'tolongin',
  'pcs',
  'pc',
  'cup',
  'gelas',
  'porsi',
  'botol',
  'btl',
  'pack',
  'box',
  'bungkus',
  'buah',
]);

function scoreProductMatch(query: string, product: Product): number {
  const cleanQuery = query.toLowerCase().trim();
  const prodName = product.name.toLowerCase().trim();
  const prodSku = product.sku.toLowerCase().trim();

  if (!cleanQuery) return 0;
  if (cleanQuery === prodSku || cleanQuery === prodName) return 1.0;

  if (prodName.includes(cleanQuery) && cleanQuery.length >= 3) {
    return 0.85 + Math.min(0.14, cleanQuery.length / Math.max(prodName.length, 1) * 0.14);
  }
  if (cleanQuery.includes(prodName) && prodName.length >= 3) {
    return 0.82;
  }

  const qTokens = normalizeTokens(cleanQuery).filter((t) => !STOP_WORDS.has(t));
  const pTokens = normalizeTokens(prodName);
  if (qTokens.length === 0 || pTokens.length === 0) return 0;

  let hits = 0;
  for (const qt of qTokens) {
    if (pTokens.some((pt) => pt === qt || (qt.length >= 3 && pt.startsWith(qt)))) {
      hits += 1;
    }
  }
  if (hits === 0) return 0;

  const queryCoverage = hits / qTokens.length;
  const prodCoverage = hits / pTokens.length;
  return queryCoverage * 0.65 + prodCoverage * 0.35;
}

function parseCustomNominal(raw: string): { amount: number; label: string } | null {
  const m = raw.match(
    /(?:nominal|transaksi|bayar bebas|total|rp)\s*[:=]?\s*(\d[\d.,]*)\s*(rb|ribu|k)?/i
  );
  if (!m) return null;
  let num = Number(m[1].replace(/[.,]/g, ''));
  if (!Number.isFinite(num) || num <= 0) return null;
  if (m[2]) num *= 1000;
  return {
    amount: Math.round(num),
    label: 'Order WhatsApp (Nominal Bebas)',
  };
}

export function parseWaOrderText(
  rawText: string,
  products: Product[],
  defaultPaymentMethod: PaymentMethod = 'cash'
): WaOrderParseResult {
  const text = String(rawText || '').trim();
  const activeProducts = products.filter((p) => p.active);

  if (!text) {
    return {
      matched: false,
      items: [],
      matchedSummary: [],
      unmatchedSegments: [],
      paymentMethod: defaultPaymentMethod,
      suggestions: activeProducts.slice(0, 5).map((p) => p.name),
      reason: 'Pesan kosong.',
    };
  }

  // Extract payment method
  let paymentMethod: PaymentMethod = defaultPaymentMethod;
  if (/\b(?:qris|qr|scan|barcode|transfer|non[\s-]?tunai)\b/i.test(text)) {
    paymentMethod = 'qris';
  } else if (/\b(?:tunai|cash|kontan)\b/i.test(text)) {
    paymentMethod = 'cash';
  }

  // Extract structured fields (multilines or natural phrases)
  let customerName: string | undefined;
  let note: string | undefined;
  let itemText = text;

  const custMatch = text.match(
    /(?:^|\n)\s*(?:pelanggan|nama|customer)\s*[:=]\s*([^\n|]+)/i
  );
  if (custMatch) {
    customerName = custMatch[1].trim();
    itemText = itemText.replace(custMatch[0], '\n');
  } else {
    const inlineCust = text.match(/\b(?:atas\s+nama|a\.?\s*n\.?)\s+([a-z0-9\s.'-]{2,30}?)(?=\s+(?:meja|catatan|bayar|pakai|tunai|cash|qris|$)|[,;\n]|$)/i);
    if (inlineCust) {
      customerName = inlineCust[1].trim();
      itemText = itemText.replace(inlineCust[0], ' ');
    }
  }

  const noteMatch = text.match(
    /(?:^|\n)\s*(?:catatan|keterangan|meja|note)\s*[:=]\s*([^\n|]+)/i
  );
  if (noteMatch) {
    note = noteMatch[1].trim();
    itemText = itemText.replace(noteMatch[0], '\n');
  } else {
    const inlineTable = text.match(/\b((?:meja\s+\w+|takeaway|bungkus|dibungkus|dine\s*in))\b/i);
    if (inlineTable) {
      note = inlineTable[1].trim();
      itemText = itemText.replace(inlineTable[0], ' ');
    }
  }

  const bayarLine = itemText.match(/(?:^|\n)\s*(?:bayar|metode(?:\s+bayar)?|pembayaran)\s*[:=]\s*[^\n]+/i);
  if (bayarLine) {
    itemText = itemText.replace(bayarLine[0], '\n');
  }

  // Clean command headers & payment/filler markers before splitting items
  itemText = itemText
    .replace(/^\s*#?(?:kasirku|kasir|order|pesan|beli)\b\s*[:=]?\s*/gim, '')
    .replace(/^\s*items?\s*[:=]\s*/gim, '')
    .replace(/\b(?:bayar|pakai|metode)\s+(?:qris|qr|tunai|cash|kontan)\b/gi, ' ')
    .replace(/\b(?:qris|tunai|cash|kontan)\b/gi, ' ')
    .replace(/\buntuk\b/gi, ' ');

  const rawSegments = itemText
    .split(/(?:[\n,;|&+]|\s+(?:dan|sama|serta)\s+)/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const items: CheckoutItemInput[] = [];
  const matchedSummary: { name: string; qty: number; price: number }[] = [];
  const unmatchedSegments: string[] = [];

  for (const seg of rawSegments) {
    const withDigits = replaceIndonesianQtyWords(seg)
      .replace(/\s+/g, ' ')
      .trim();
    if (!withDigits) continue;

    // Detect qty (e.g. "x2", "2x", leading "2 ...", trailing "... 2")
    let qty = 1;
    let queryPart = withDigits;

    const leadingQty = withDigits.match(/^(\d{1,3})\s*(?:x\b|×|pcs|pc|cup|gelas|porsi|botol|btl|pack|box|buah)?\s+(.+)$/i);
    const trailingXQty = withDigits.match(/^(.+?)\s*[x×]\s*(\d{1,3})\s*(?:pcs|pc|cup|gelas|porsi|botol|btl|pack|box|buah)?$/i);
    const trailingNumQty = withDigits.match(/^(.+?)\s+(\d{1,3})\s*(?:pcs|pc|cup|gelas|porsi|botol|btl|pack|box|buah)?$/i);

    if (trailingXQty) {
      queryPart = trailingXQty[1].trim();
      qty = Math.max(1, Number(trailingXQty[2]) || 1);
    } else if (leadingQty) {
      qty = Math.max(1, Number(leadingQty[1]) || 1);
      queryPart = leadingQty[2].trim();
    } else if (trailingNumQty) {
      // Check if trailing number is actually part of product name (like 250g / 600ml already filtered out, or "250")
      const candidateProduct = trailingNumQty[1].trim();
      const candidateQty = Number(trailingNumQty[2]);
      if (candidateQty > 0 && candidateQty <= 200 && candidateProduct.length >= 2) {
        queryPart = candidateProduct;
        qty = candidateQty;
      }
    }

    // Remove filler tokens like pesan/beli
    const cleanedQuery = normalizeTokens(queryPart)
      .filter((t) => !STOP_WORDS.has(t))
      .join(' ');
    if (!cleanedQuery) continue;

    let bestProd: Product | null = null;
    let bestScore = 0;
    for (const prod of activeProducts) {
      const score = scoreProductMatch(cleanedQuery, prod);
      if (score > bestScore) {
        bestScore = score;
        bestProd = prod;
      }
    }

    if (bestProd && bestScore >= 0.52) {
      const existing = items.find((i) => i.productId === bestProd!.id);
      if (existing) {
        existing.qty += qty;
        const sumEntry = matchedSummary.find((m) => m.name === bestProd!.name);
        if (sumEntry) sumEntry.qty += qty;
      } else {
        items.push({ productId: bestProd.id, qty });
        matchedSummary.push({
          name: bestProd.name,
          qty,
          price: bestProd.price,
        });
      }
    } else {
      unmatchedSegments.push(seg);
    }
  }

  // Custom nominal fallback if no menu item matched
  if (items.length === 0) {
    const custom = parseCustomNominal(text);
    if (custom) {
      items.push({
        productId: `CUSTOM-${Date.now()}`,
        qty: 1,
        customName: note || custom.label,
        customPrice: custom.amount,
      });
      matchedSummary.push({
        name: note || custom.label,
        qty: 1,
        price: custom.amount,
      });
      return {
        matched: true,
        items,
        matchedSummary,
        unmatchedSegments: [],
        paymentMethod,
        customerName,
        note,
        suggestions: [],
      };
    }
  }

  if (items.length === 0 || unmatchedSegments.length > 0) {
    const suggestions = activeProducts.slice(0, 6).map((p) => p.name);
    return {
      matched: items.length > 0 && unmatchedSegments.length === 0,
      items,
      matchedSummary,
      unmatchedSegments,
      paymentMethod,
      customerName,
      note,
      suggestions,
      reason:
        unmatchedSegments.length > 0
          ? `Menu belum dikenali: ${unmatchedSegments.join(', ')}`
          : 'Belum ada item menu yang cocok.',
    };
  }

  return {
    matched: true,
    items,
    matchedSummary,
    unmatchedSegments: [],
    paymentMethod,
    customerName,
    note,
    suggestions: [],
  };
}
