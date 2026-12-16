import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEMO_STATIC_QRIS,
  calculateCrc16,
  generateDynamicQris,
  parseQris,
  parseTlv,
} from '../shared/qris';

test('CRC-16/CCITT-FALSE matches standard EMVCo test vector', () => {
  assert.equal(calculateCrc16('123456789'), '29B1');
});

test('DEMO_STATIC_QRIS parses cleanly as static QRIS with valid CRC', () => {
  const parsed = parseQris(DEMO_STATIC_QRIS);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.crcValid, true);
  assert.equal(parsed.isDynamic, false);
  assert.equal(parsed.initiationMethod, '11');
  assert.equal(parsed.merchantName, 'KASIRKU DEMO');
  assert.equal(parsed.merchantCity, 'JAKARTA');
  assert.equal(parsed.amount, null);
});

test('generateDynamicQris converts static QRIS to dynamic with exact nominal and valid CRC', () => {
  const dynamic = generateDynamicQris(DEMO_STATIC_QRIS, 35500, {
    billNumber: 'INV-20261216-0001',
  });
  const parsed = parseQris(dynamic);

  assert.equal(parsed.valid, true);
  assert.equal(parsed.crcValid, true);
  assert.equal(parsed.isDynamic, true);
  assert.equal(parsed.initiationMethod, '12');
  assert.equal(parsed.amount, 35500);
  assert.equal(parsed.merchantName, 'KASIRKU DEMO');

  // Verify Tag 62 kept existing subtag 07 ('A01') AND inserted subtag 01 ('INV-20261216-0001')
  const tag62 = parsed.tags.find((t) => t.tag === '62');
  assert.ok(tag62);
  const subs62 = parseTlv(tag62.value);
  assert.equal(subs62.find((s) => s.tag === '01')?.value, 'INV-20261216-0001');
  assert.equal(subs62.find((s) => s.tag === '07')?.value, 'A01');
});

test('generateDynamicQris supports fixed and percentage fee tags', () => {
  const withFixedFee = generateDynamicQris(DEMO_STATIC_QRIS, 50000, {
    feeType: 'fixed',
    feeValue: 1500,
  });
  const parsedFixed = parseQris(withFixedFee);
  assert.equal(parsedFixed.crcValid, true);
  assert.equal(parsedFixed.tags.find((t) => t.tag === '55')?.value, '02');
  assert.equal(parsedFixed.tags.find((t) => t.tag === '56')?.value, '1500');

  const withPctFee = generateDynamicQris(DEMO_STATIC_QRIS, 50000, {
    feeType: 'percent',
    feeValue: 0.7,
  });
  const parsedPct = parseQris(withPctFee);
  assert.equal(parsedPct.crcValid, true);
  assert.equal(parsedPct.tags.find((t) => t.tag === '55')?.value, '03');
  assert.equal(parsedPct.tags.find((t) => t.tag === '57')?.value, '0.7');
});

test('generateDynamicQris rejects invalid amounts or corrupted static QRIS', () => {
  assert.throws(() => generateDynamicQris(DEMO_STATIC_QRIS, 0), /Nominal/);
  assert.throws(() => generateDynamicQris('invalid-qris', 10000));
});
