import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COMPLAINT_STATUS_OPTIONS,
  NCR_JOB_STATUS_OPTIONS,
  generateNcrReference,
  isSafeImageDataUrl,
  normalizeDigits,
  validateNcrInput,
} from './ncr.ts';

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('generateNcrReference increments cleanly per year', () => {
  assert.equal(generateNcrReference([], 2026), 'NCR-2026-0001');
  assert.equal(
    generateNcrReference(['NCR-2026-0001', 'NCR-2026-0009', 'NCR-2025-0044'], 2026),
    'NCR-2026-0010'
  );
});

test('isSafeImageDataUrl allows only raster base64 data URLs and blocks SVG/XSS', () => {
  assert.equal(isSafeImageDataUrl(TINY_PNG), true);
  assert.equal(isSafeImageDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), false);
  assert.equal(isSafeImageDataUrl('javascript:alert(1)'), false);
  assert.equal(isSafeImageDataUrl('data:text/html;base64,PHNjcmlwdD4='), false);
});

test('validateNcrInput enforces 13-digit CNIC, 11-digit mobile, documents, and terms', () => {
  assert.equal(normalizeDigits('38403-1234567-1'), '3840312345671');

  const bad = validateNcrInput({
    fullName: 'A',
    fatherName: '',
    cnic: '12345',
    mobile: '0300',
    email: 'not-an-email',
    city: '',
    province: '',
    address: 'x',
    packageName: '',
    termsAgreed: false,
    readTerms: false,
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.length >= 8);

  const ok = validateNcrInput({
    fullName: 'Ali Raza',
    fatherName: 'Muhammad Raza',
    cnic: '38403-1234567-1',
    mobile: '0300-1234567',
    email: 'ali@example.com',
    serviceType: 'residential',
    city: 'Lahore',
    province: 'Punjab',
    postalCode: '54000',
    address: 'House 12, Street 4, Model Town',
    packageId: 1,
    packageName: 'Diamond 10 Mbps',
    paymentMethod: 'jazzcash',
    cnicFrontDataUrl: TINY_PNG,
    cnicBackDataUrl: TINY_PNG,
    termsAgreed: true,
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.data.readTerms, true);
  assert.equal(ok.data.cnic, '3840312345671');
  assert.equal(ok.data.mobile, '03001234567');
});

test('status option lists cover cleared, not_cleared, and delayed replies', () => {
  const ncrValues = NCR_JOB_STATUS_OPTIONS.map((o) => o.value);
  const cmpValues = COMPLAINT_STATUS_OPTIONS.map((o) => o.value);
  for (const required of ['assigned', 'delayed', 'not_cleared', 'cleared']) {
    assert.ok(ncrValues.includes(required as never));
    assert.ok(cmpValues.includes(required as never));
  }
});
