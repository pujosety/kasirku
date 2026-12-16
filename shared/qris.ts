export interface TlvNode {
  tag: string;
  length: number;
  value: string;
}

export interface QrisParsedInfo {
  valid: boolean;
  crcValid: boolean;
  isDynamic: boolean;
  payloadFormat: string;
  initiationMethod: string;
  merchantName: string;
  merchantCity: string;
  nmid: string;
  acquirerDomain: string;
  currencyCode: string;
  countryCode: string;
  amount: number | null;
  crcExpected: string;
  crcActual: string;
  tags: TlvNode[];
  error?: string;
}

export interface DynamicQrisOptions {
  feeType?: 'none' | 'fixed' | 'percent';
  feeValue?: number;
  billNumber?: string;
}

/**
 * CRC-16/CCITT-FALSE (ISO/IEC 13239) used by EMVCo & Bank Indonesia QRIS.
 * Polynomial: 0x1021, Init: 0xFFFF, XorOut: 0x0000
 */
export function calculateCrc16(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    crc ^= (code & 0xff) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function parseTlv(payload: string): TlvNode[] {
  const clean = payload.trim();
  const nodes: TlvNode[] = [];
  let idx = 0;

  while (idx < clean.length) {
    if (idx + 4 > clean.length) {
      throw new Error(`Format TLV tidak valid pada posisi ${idx}`);
    }
    const tag = clean.slice(idx, idx + 2);
    const lenStr = clean.slice(idx + 2, idx + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenStr)) {
      throw new Error(`Tag atau panjang tidak valid pada posisi ${idx}: "${clean.slice(idx, idx + 4)}"`);
    }
    const length = parseInt(lenStr, 10);
    const valueStart = idx + 4;
    const valueEnd = valueStart + length;
    if (valueEnd > clean.length) {
      throw new Error(`Panjang nilai Tag ${tag} melebihi panjang string QRIS`);
    }
    const value = clean.slice(valueStart, valueEnd);
    nodes.push({ tag, length, value });
    idx = valueEnd;
  }

  return nodes;
}

export function serializeTlv(nodes: TlvNode[]): string {
  return nodes
    .map((node) => {
      const len = String(node.value.length).padStart(2, '0');
      return `${node.tag}${len}${node.value}`;
    })
    .join('');
}

function tryParseSubTlv(value: string): TlvNode[] {
  try {
    return parseTlv(value);
  } catch {
    return [];
  }
}

export function parseQris(rawPayload: string): QrisParsedInfo {
  const clean = rawPayload.trim();
  const empty: QrisParsedInfo = {
    valid: false,
    crcValid: false,
    isDynamic: false,
    payloadFormat: '',
    initiationMethod: '',
    merchantName: '',
    merchantCity: '',
    nmid: '',
    acquirerDomain: '',
    currencyCode: '',
    countryCode: '',
    amount: null,
    crcExpected: '',
    crcActual: '',
    tags: [],
  };

  if (!clean) {
    return { ...empty, error: 'String QRIS kosong' };
  }

  try {
    const tags = parseTlv(clean);
    const map = new Map<string, string>();
    for (const t of tags) {
      map.set(t.tag, t.value);
    }

    const payloadFormat = map.get('00') ?? '';
    if (payloadFormat !== '01') {
      return { ...empty, tags, error: 'Tag 00 (Payload Format Indicator) harus bernilai "01"' };
    }

    const crcTag = tags[tags.length - 1];
    if (!crcTag || crcTag.tag !== '63' || crcTag.value.length !== 4) {
      return { ...empty, tags, error: 'Tag 63 (CRC-16) tidak ditemukan di akhir payload QRIS' };
    }

    const bodyWith6304 = clean.slice(0, clean.length - 4);
    const crcExpected = calculateCrc16(bodyWith6304);
    const crcActual = crcTag.value.toUpperCase();
    const crcValid = crcExpected === crcActual;

    let nmid = '';
    let acquirerDomain = '';
    for (const t of tags) {
      const num = parseInt(t.tag, 10);
      if (num >= 26 && num <= 51) {
        const subs = tryParseSubTlv(t.value);
        for (const sub of subs) {
          if (sub.tag === '00' && !acquirerDomain) acquirerDomain = sub.value;
          if ((sub.tag === '02' || sub.tag === '01') && !nmid) nmid = sub.value;
        }
        if (t.tag === '51') {
          const subs51 = tryParseSubTlv(t.value);
          const id51 = subs51.find((s) => s.tag === '02')?.value;
          if (id51) nmid = id51;
        }
      }
    }

    const amountStr = map.get('54');
    const parsedAmount = amountStr ? Number(amountStr) : null;
    const initiationMethod = map.get('01') ?? '11';

    return {
      valid: true,
      crcValid,
      isDynamic: initiationMethod === '12',
      payloadFormat,
      initiationMethod,
      merchantName: map.get('59') ?? '',
      merchantCity: map.get('60') ?? '',
      nmid,
      acquirerDomain,
      currencyCode: map.get('53') ?? '360',
      countryCode: map.get('58') ?? 'ID',
      amount: parsedAmount !== null && !Number.isNaN(parsedAmount) ? parsedAmount : null,
      crcExpected,
      crcActual,
      tags,
      error: crcValid ? undefined : `CRC tidak cocok (terbaca ${crcActual}, seharusnya ${crcExpected})`,
    };
  } catch (err) {
    return {
      ...empty,
      error: err instanceof Error ? err.message : 'Gagal memparsing string QRIS',
    };
  }
}

/**
 * Mengubah QRIS Statis menjadi QRIS Dinamis dengan menyisipkan nominal transaksi (Tag 54),
 * mengubah Point of Initiation Method (Tag 01) menjadi "12", opsional fee/billNumber,
 * dan menghitung ulang CRC-16/CCITT-FALSE (Tag 63).
 */
export function generateDynamicQris(
  staticQris: string,
  amount: number,
  options: DynamicQrisOptions = {}
): string {
  const clean = staticQris.trim();
  if (!clean) {
    throw new Error('String QRIS statis belum diatur');
  }

  const parsed = parseQris(clean);
  if (!parsed.valid) {
    throw new Error(parsed.error || 'Format QRIS statis tidak valid');
  }

  const roundedAmount = Math.round(amount);
  if (!Number.isFinite(roundedAmount) || roundedAmount <= 0) {
    throw new Error('Nominal harus lebih besar dari Rp 0');
  }

  // Strip Tag 63 (CRC) and rebuild tag list cleanly
  let tags = parsed.tags.filter((t) => t.tag !== '63');

  // Ensure Tag 01 = '12' (Dynamic QR)
  const tag01Index = tags.findIndex((t) => t.tag === '01');
  if (tag01Index >= 0) {
    tags[tag01Index] = { tag: '01', length: 2, value: '12' };
  } else {
    const tag00Index = tags.findIndex((t) => t.tag === '00');
    tags.splice(tag00Index + 1, 0, { tag: '01', length: 2, value: '12' });
  }

  // Remove existing Tag 54, 55, 56, 57 if we are rebuilding amount/fee
  tags = tags.filter((t) => t.tag !== '54');
  if (options.feeType && options.feeType !== 'none') {
    tags = tags.filter((t) => t.tag !== '55' && t.tag !== '56' && t.tag !== '57');
  }

  const amountValue = String(roundedAmount);
  const amountNode: TlvNode = {
    tag: '54',
    length: amountValue.length,
    value: amountValue,
  };

  // Insert Tag 54 in ascending tag order (right after 53, or before 58)
  const insertAfter53 = tags.findIndex((t) => t.tag === '53');
  const insertBefore58 = tags.findIndex((t) => parseInt(t.tag, 10) >= 58);
  const insertIdx =
    insertAfter53 >= 0
      ? insertAfter53 + 1
      : insertBefore58 >= 0
      ? insertBefore58
      : tags.length;

  const extraNodes: TlvNode[] = [amountNode];

  if (options.feeType === 'fixed' && options.feeValue && options.feeValue > 0) {
    const feeStr = String(Math.round(options.feeValue));
    extraNodes.push({ tag: '55', length: 2, value: '02' });
    extraNodes.push({ tag: '56', length: feeStr.length, value: feeStr });
  } else if (options.feeType === 'percent' && options.feeValue && options.feeValue > 0) {
    const pctStr = Number(options.feeValue.toFixed(2)).toString();
    extraNodes.push({ tag: '55', length: 2, value: '03' });
    extraNodes.push({ tag: '57', length: pctStr.length, value: pctStr });
  }

  tags.splice(insertIdx, 0, ...extraNodes);

  // Optional Bill Number / Invoice Reference in Tag 62 subtag 01
  if (options.billNumber && options.billNumber.trim()) {
    const refClean = options.billNumber.trim().replace(/[^A-Za-z0-9\-_.]/g, '').slice(0, 25);
    if (refClean) {
      const idx62 = tags.findIndex((t) => t.tag === '62');
      if (idx62 >= 0) {
        const subs = tryParseSubTlv(tags[idx62].value).filter((s) => s.tag !== '01');
        subs.unshift({ tag: '01', length: refClean.length, value: refClean });
        const merged = serializeTlv(subs);
        tags[idx62] = { tag: '62', length: merged.length, value: merged };
      } else {
        const billSub = serializeTlv([{ tag: '01', length: refClean.length, value: refClean }]);
        tags.push({ tag: '62', length: billSub.length, value: billSub });
      }
    }
  }

  const withoutCrc = serializeTlv(tags) + '6304';
  const crc = calculateCrc16(withoutCrc);
  return withoutCrc + crc;
}

/**
 * Sample / Demo Indonesian Static QRIS string (valid EMVCo TLV + valid CRC-16).
 * Only for testing & preview; replace in Pengaturan -> QRIS Merchant with your real store QRIS.
 */
export const DEMO_STATIC_QRIS = (() => {
  const tag26 = serializeTlv([
    { tag: '00', length: 14, value: 'COM.GO-JEK.WWW' },
    { tag: '01', length: 18, value: '936009143000000001' },
    { tag: '02', length: 15, value: 'ID1020000000001' },
    { tag: '03', length: 3, value: 'UMI' },
  ]);
  const tag51 = serializeTlv([
    { tag: '00', length: 14, value: 'ID.CO.QRIS.WWW' },
    { tag: '02', length: 15, value: 'ID1020000000001' },
    { tag: '03', length: 3, value: 'UMI' },
  ]);
  const tag62 = serializeTlv([{ tag: '07', length: 3, value: 'A01' }]);
  const body =
    serializeTlv([
      { tag: '00', length: 2, value: '01' },
      { tag: '01', length: 2, value: '11' },
      { tag: '26', length: tag26.length, value: tag26 },
      { tag: '51', length: tag51.length, value: tag51 },
      { tag: '52', length: 4, value: '5499' },
      { tag: '53', length: 3, value: '360' },
      { tag: '58', length: 2, value: 'ID' },
      { tag: '59', length: 12, value: 'KASIRKU DEMO' },
      { tag: '60', length: 7, value: 'JAKARTA' },
      { tag: '61', length: 5, value: '12340' },
      { tag: '62', length: tag62.length, value: tag62 },
    ]) + '6304';
  return body + calculateCrc16(body);
})();
