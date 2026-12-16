import { StoreSettings, Transaction } from '@shared/types';
import { formatDateTime, formatRupiah } from './format';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildReceiptText(
  tx: Transaction,
  settings: StoreSettings
): string {
  const lines = [
    `*${settings.storeName}*`,
    settings.storeAddress,
    settings.storePhone,
    '--------------------------------',
    `No: ${tx.invoiceNo}`,
    `Tgl: ${formatDateTime(tx.createdAt)}`,
    `Kasir: ${tx.cashierName}`,
    ...(tx.customerName ? [`Pelanggan: ${tx.customerName}`] : []),
    ...(tx.note ? [`Catatan: ${tx.note}`] : []),
    `Metode: ${tx.paymentMethod.toUpperCase()}`,
    '--------------------------------',
    ...tx.items.map(
      (i) =>
        `${i.name}\n  ${i.qty} x ${formatRupiah(i.price)} = ${formatRupiah(i.subtotal)}`
    ),
    '--------------------------------',
    `Subtotal: ${formatRupiah(tx.subtotal)}`,
  ];
  if (tx.discount > 0) lines.push(`Diskon: -${formatRupiah(tx.discount)}`);
  if (tx.taxAmount > 0) {
    lines.push(`Pajak (${tx.taxRate}%): ${formatRupiah(tx.taxAmount)}`);
  }
  lines.push(`*TOTAL: ${formatRupiah(tx.total)}*`);
  lines.push(`Bayar (${tx.paymentMethod.toUpperCase()}): ${formatRupiah(tx.amountPaid)}`);
  if (tx.paymentMethod === 'cash') {
    lines.push(`Kembali: ${formatRupiah(tx.changeAmount)}`);
  }
  if (tx.status === 'voided') {
    lines.push(`STATUS: VOID (${tx.voidReason || 'Dibatalkan'})`);
  }
  lines.push('--------------------------------');
  lines.push(settings.receiptFooter);
  return lines.filter(Boolean).join('\n');
}

export function buildReceiptPrintHtml(
  tx: Transaction,
  settings: StoreSettings
): string {
  const itemsHtml = tx.items
    .map(
      (it) => `
      <div class="item">
        <div class="item-name">${escapeHtml(it.name)}</div>
        <div class="row sub">
          <span>${it.qty} x ${escapeHtml(formatRupiah(it.price))}</span>
          <span>${escapeHtml(formatRupiah(it.subtotal))}</span>
        </div>
      </div>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Struk ${escapeHtml(tx.invoiceNo)}</title>
<style>
  @page { size: 80mm auto; margin: 4mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 8px 6px;
    background: #ffffff;
    color: #111827;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 12px;
    line-height: 1.4;
  }
  .sheet {
    width: 100%;
    max-width: 72mm;
    margin: 0 auto;
  }
  .center { text-align: center; }
  .store-name {
    font-size: 15px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.4px;
  }
  .muted { color: #4b5563; font-size: 11px; }
  .rule {
    border: 0;
    border-top: 1px dashed #6b7280;
    margin: 8px 0;
  }
  .row {
    display: flex;
    justify-content: space-between;
    gap: 8px;
  }
  .item { margin-bottom: 5px; }
  .item-name { font-weight: 700; word-break: break-word; }
  .sub { font-size: 11px; color: #374151; }
  .total-row {
    font-size: 14px;
    font-weight: 800;
    margin: 4px 0;
  }
  .void-box {
    margin-top: 6px;
    padding: 4px 6px;
    border: 1px solid #dc2626;
    color: #dc2626;
    font-weight: 800;
    text-align: center;
  }
</style>
</head>
<body>
  <div class="sheet">
    <div class="center">
      <div class="store-name">${escapeHtml(settings.storeName || 'KasirKu')}</div>
      ${settings.storeAddress ? `<div class="muted">${escapeHtml(settings.storeAddress)}</div>` : ''}
      ${settings.storePhone ? `<div class="muted">${escapeHtml(settings.storePhone)}</div>` : ''}
    </div>

    <hr class="rule" />

    <div class="row sub"><span>No: ${escapeHtml(tx.invoiceNo)}</span><span>${escapeHtml(tx.paymentMethod.toUpperCase())}</span></div>
    <div class="row sub"><span>${escapeHtml(formatDateTime(tx.createdAt))}</span><span>Kasir: ${escapeHtml(tx.cashierName)}</span></div>
    ${tx.customerName ? `<div class="sub">Pelanggan: ${escapeHtml(tx.customerName)}</div>` : ''}
    ${tx.note ? `<div class="sub">Catatan: ${escapeHtml(tx.note)}</div>` : ''}
    ${tx.status === 'voided' ? `<div class="void-box">TRANSAKSI VOID / DIBATALKAN</div>` : ''}

    <hr class="rule" />

    ${itemsHtml}

    <hr class="rule" />

    <div class="row"><span>Subtotal</span><span>${escapeHtml(formatRupiah(tx.subtotal))}</span></div>
    ${tx.discount > 0 ? `<div class="row"><span>Diskon</span><span>-${escapeHtml(formatRupiah(tx.discount))}</span></div>` : ''}
    ${tx.taxAmount > 0 ? `<div class="row"><span>Pajak (${tx.taxRate}%)</span><span>${escapeHtml(formatRupiah(tx.taxAmount))}</span></div>` : ''}
    <div class="row total-row"><span>TOTAL</span><span>${escapeHtml(formatRupiah(tx.total))}</span></div>
    <div class="row"><span>Bayar (${escapeHtml(tx.paymentMethod.toUpperCase())})</span><span>${escapeHtml(formatRupiah(tx.amountPaid))}</span></div>
    ${tx.paymentMethod === 'cash' ? `<div class="row"><span>Kembali</span><span>${escapeHtml(formatRupiah(tx.changeAmount))}</span></div>` : ''}

    <hr class="rule" />

    <div class="center muted">${escapeHtml(settings.receiptFooter || 'Terima kasih telah berbelanja!')}</div>
  </div>
</body>
</html>`;
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

export function generateReceiptPngDataUrl(
  tx: Transaction,
  settings: StoreSettings
): string {
  const width = 560;
  const padX = 32;
  const innerW = width - padX * 2;
  const monoFont = 'ui-monospace, Menlo, Monaco, Consolas, monospace';
  const sansFont = 'Inter, system-ui, sans-serif';

  // Measure pass using temporary canvas
  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) return '';

  mctx.font = `18px ${monoFont}`;
  const addressLines = settings.storeAddress
    ? wrapText(mctx, settings.storeAddress, innerW)
    : [];
  const footerLines = settings.receiptFooter
    ? wrapText(mctx, settings.receiptFooter, innerW)
    : [];

  mctx.font = `bold 20px ${monoFont}`;
  const wrappedItems = tx.items.map((it) => ({
    item: it,
    nameLines: wrapText(mctx, it.name, innerW),
  }));

  // Compute exact paper height
  let y = 38;
  y += 32; // Store name
  y += addressLines.length * 22;
  if (settings.storePhone) y += 22;
  y += 26; // dashed rule
  y += 24 * 2; // invoice + date/cashier
  if (tx.customerName) y += 24;
  if (tx.note) y += 24;
  if (tx.status === 'voided') y += 38;
  y += 24; // dashed rule

  for (const wi of wrappedItems) {
    y += wi.nameLines.length * 24 + 26 + 8;
  }
  y += 20; // dashed rule
  y += 26; // subtotal
  if (tx.discount > 0) y += 26;
  if (tx.taxAmount > 0) y += 26;
  y += 38; // TOTAL
  y += 26; // Bayar
  if (tx.paymentMethod === 'cash') y += 26;
  y += 26; // dashed rule
  y += Math.max(1, footerLines.length) * 22 + 34;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = y;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Crisp thermal paper background + top emerald accent bar
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, canvas.height);
  ctx.fillStyle = '#059669';
  ctx.fillRect(0, 0, width, 8);

  const drawRule = (ry: number) => {
    ctx.save();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.moveTo(padX, ry);
    ctx.lineTo(width - padX, ry);
    ctx.stroke();
    ctx.restore();
  };

  let curY = 48;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 26px ${sansFont}`;
  ctx.fillText((settings.storeName || 'KASIRKU').toUpperCase(), width / 2, curY);
  curY += 26;

  ctx.fillStyle = '#475569';
  ctx.font = `17px ${monoFont}`;
  for (const line of addressLines) {
    ctx.fillText(line, width / 2, curY);
    curY += 22;
  }
  if (settings.storePhone) {
    ctx.fillText(settings.storePhone, width / 2, curY);
    curY += 22;
  }

  curY += 6;
  drawRule(curY);
  curY += 26;

  // Meta rows
  ctx.font = `18px ${monoFont}`;
  ctx.fillStyle = '#334155';
  ctx.textAlign = 'left';
  ctx.fillText(`No: ${tx.invoiceNo}`, padX, curY);
  ctx.textAlign = 'right';
  ctx.fillStyle = tx.paymentMethod === 'qris' ? '#0f766e' : '#047857';
  ctx.font = `bold 18px ${monoFont}`;
  ctx.fillText(tx.paymentMethod.toUpperCase(), width - padX, curY);
  curY += 24;

  ctx.font = `17px ${monoFont}`;
  ctx.fillStyle = '#475569';
  ctx.textAlign = 'left';
  ctx.fillText(formatDateTime(tx.createdAt), padX, curY);
  ctx.textAlign = 'right';
  ctx.fillText(`Kasir: ${tx.cashierName}`, width - padX, curY);
  curY += 24;

  ctx.textAlign = 'left';
  if (tx.customerName) {
    ctx.fillText(`Pelanggan: ${tx.customerName}`, padX, curY);
    curY += 24;
  }
  if (tx.note) {
    ctx.fillText(`Catatan: ${tx.note}`, padX, curY);
    curY += 24;
  }

  if (tx.status === 'voided') {
    ctx.fillStyle = '#fee2e2';
    ctx.fillRect(padX, curY - 14, innerW, 28);
    ctx.fillStyle = '#b91c1c';
    ctx.textAlign = 'center';
    ctx.font = `bold 17px ${monoFont}`;
    ctx.fillText('TRANSAKSI VOID / DIBATALKAN', width / 2, curY + 6);
    curY += 32;
  }

  curY += 2;
  drawRule(curY);
  curY += 26;

  // Items
  for (const { item, nameLines } of wrappedItems) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = `bold 19px ${monoFont}`;
    for (const line of nameLines) {
      ctx.fillText(line, padX, curY);
      curY += 24;
    }
    ctx.fillStyle = '#475569';
    ctx.font = `18px ${monoFont}`;
    ctx.fillText(`${item.qty} x ${formatRupiah(item.price)}`, padX, curY);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#0f172a';
    ctx.fillText(formatRupiah(item.subtotal), width - padX, curY);
    curY += 32;
  }

  drawRule(curY - 6);
  curY += 22;

  const drawSummaryRow = (label: string, val: string, bold = false, size = 18) => {
    ctx.font = `${bold ? '800 ' : ''}${size}px ${monoFont}`;
    ctx.fillStyle = bold ? '#0f172a' : '#334155';
    ctx.textAlign = 'left';
    ctx.fillText(label, padX, curY);
    ctx.textAlign = 'right';
    ctx.fillText(val, width - padX, curY);
    curY += size + 8;
  };

  drawSummaryRow('Subtotal', formatRupiah(tx.subtotal));
  if (tx.discount > 0) drawSummaryRow('Diskon', `-${formatRupiah(tx.discount)}`);
  if (tx.taxAmount > 0) {
    drawSummaryRow(`Pajak (${tx.taxRate}%)`, formatRupiah(tx.taxAmount));
  }
  curY += 4;
  drawSummaryRow('TOTAL', formatRupiah(tx.total), true, 24);
  drawSummaryRow(
    `Bayar (${tx.paymentMethod.toUpperCase()})`,
    formatRupiah(tx.amountPaid)
  );
  if (tx.paymentMethod === 'cash') {
    drawSummaryRow('Kembali', formatRupiah(tx.changeAmount));
  }

  curY += 4;
  drawRule(curY);
  curY += 26;

  ctx.textAlign = 'center';
  ctx.fillStyle = '#475569';
  ctx.font = `17px ${monoFont}`;
  for (const line of footerLines.length > 0 ? footerLines : ['Terima kasih!']) {
    ctx.fillText(line, width / 2, curY);
    curY += 22;
  }

  return canvas.toDataURL('image/png');
}
