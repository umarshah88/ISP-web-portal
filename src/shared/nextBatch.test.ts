import assert from 'node:assert/strict';
import test from 'node:test';
import {
  lookupPakistanCityCoords,
  normalizeBranchCoords,
  parseCoordsFromInput,
} from './geo.ts';
import {
  buildEasyPaisaCanonicalString,
  buildJazzCashCanonicalString,
  parseEasyPaisaWebhookPayload,
  parseJazzCashWebhookPayload,
} from './paymentWebhooks.ts';
import {
  computeDaysOverdue,
  findOverdueCandidates,
  formatWhatsAppBillingReminder,
} from './billingAutomation.ts';
import type { Customer, Invoice } from './types.ts';

test('lookupPakistanCityCoords matches exact and partial Pakistan cities', () => {
  assert.deepEqual(lookupPakistanCityCoords('Bhagtanwala'), { lat: 32.0604, lng: 72.9367 });
  assert.deepEqual(lookupPakistanCityCoords('Sargodha City'), { lat: 32.0836, lng: 72.6711 });
  assert.equal(lookupPakistanCityCoords('Unknown Atlantis'), null);
});

test('parseCoordsFromInput extracts Google Maps URLs and raw coordinate pairs', () => {
  assert.deepEqual(
    parseCoordsFromInput('https://www.google.com/maps/place/Sargodha/@32.0836123,72.6711456,14z'),
    { lat: 32.083612, lng: 72.671146, source: 'google_maps_url' }
  );
  assert.deepEqual(
    parseCoordsFromInput('https://www.google.com/maps/place/Office/!3d32.0604!4d72.9367'),
    { lat: 32.0604, lng: 72.9367, source: 'google_maps_url' }
  );
  assert.deepEqual(
    parseCoordsFromInput('https://maps.google.com/?q=31.8253,72.5419'),
    { lat: 31.8253, lng: 72.5419, source: 'google_maps_url' }
  );
  assert.deepEqual(
    parseCoordsFromInput('32.0836, 72.6711'),
    { lat: 32.0836, lng: 72.6711, source: 'raw_pair' }
  );
  assert.equal(parseCoordsFromInput('999, 72.6711'), null);
  assert.equal(parseCoordsFromInput('not coordinates'), null);
});

test('normalizeBranchCoords enforces paired valid coordinates', () => {
  assert.deepEqual(normalizeBranchCoords('', ''), { valid: true });
  assert.deepEqual(normalizeBranchCoords('32.0836123', '72.6711456'), {
    latitude: 32.083612,
    longitude: 72.671146,
    valid: true,
  });
  assert.equal(normalizeBranchCoords('32.0836', '').valid, false);
  assert.equal(normalizeBranchCoords('95', '72.67').valid, false);
});

test('JazzCash canonical string sorts pp_* keys and parses paisa integer amount', () => {
  const canonical = buildJazzCashCanonicalString(
    {
      pp_TxnRefNo: 'T123',
      pp_Amount: '350000',
      pp_BillReference: 'NGT-INV-202612-0001',
      pp_SecureHash: 'IGNORE_ME',
      pp_Empty: '   ',
    },
    'SECRET_SALT'
  );
  assert.equal(canonical, 'SECRET_SALT&350000&NGT-INV-202612-0001&T123');

  const evt = parseJazzCashWebhookPayload(
    {
      pp_TxnRefNo: 'T123',
      pp_Amount: '350000',
      pp_BillReference: 'NGT-INV-202612-0001',
      pp_ResponseCode: '000',
      pp_SecureHash: 'abcd',
    },
    'SECRET_SALT'
  );
  assert.equal(evt.amountPKR, 3500);
  assert.equal(evt.paid, true);
  assert.equal(evt.receivedHash, 'ABCD');
});

test('EasyPaisa canonical string and webhook parsing work consistently', () => {
  const canonical = buildEasyPaisaCanonicalString({
    orderId: 'NGT-INV-202612-0002',
    storeId: '12345',
    transactionAmount: '4500',
    transactionStatus: 'PAID',
    transactionId: 'EP999',
  });
  assert.equal(
    canonical,
    'orderId=NGT-INV-202612-0002&storeId=12345&transactionAmount=4500&transactionStatus=PAID&transactionId=EP999'
  );

  const evt = parseEasyPaisaWebhookPayload({
    orderId: 'NGT-INV-202612-0002',
    storeId: '12345',
    transactionAmount: '4500',
    transactionStatus: 'PAID',
    transactionId: 'EP999',
    merchantHashedReq: 'deadbeef',
  });
  assert.equal(evt.paid, true);
  assert.equal(evt.amountPKR, 4500);
  assert.equal(evt.receivedHash, 'DEADBEEF');
});

test('billing automation flags overdue invoices, respects grace days, and formats reminders', () => {
  const now = new Date('2026-12-20T00:00:00Z');
  assert.equal(computeDaysOverdue('2026-12-10', now), 10);
  assert.equal(computeDaysOverdue('2026-12-25', now), 0);

  const customers: Customer[] = [
    { id: 1, branchId: 1, name: 'Ali Raza', phone: '03001234567', status: 'active' } as Customer,
    { id: 2, branchId: 1, name: 'Sara Khan', phone: '03009876543', status: 'active' } as Customer,
  ];
  const invoices: Invoice[] = [
    { id: 10, branchId: 1, customerId: 1, invoiceNumber: 'BGT-INV-1', totalAmount: 3000, dueDate: '2026-12-12', status: 'issued' } as Invoice,
    { id: 11, branchId: 1, customerId: 2, invoiceNumber: 'BGT-INV-2', totalAmount: 4000, dueDate: '2026-12-18', status: 'issued' } as Invoice,
    { id: 12, branchId: 1, customerId: 1, invoiceNumber: 'BGT-INV-3', totalAmount: 3000, dueDate: '2026-12-01', status: 'paid' } as Invoice,
  ];

  const candidates = findOverdueCandidates(invoices, customers, 5, now);
  assert.equal(candidates.length, 2);
  assert.equal(candidates[0].daysOverdue, 8);
  assert.equal(candidates[0].shouldSuspend, true);
  assert.equal(candidates[1].daysOverdue, 2);
  assert.equal(candidates[1].shouldSuspend, false);

  const msg = formatWhatsAppBillingReminder({
    customerName: 'Ali Raza',
    invoiceNumber: 'BGT-INV-1',
    amountPKR: 3000,
    dueDate: '2026-12-12',
    daysOverdue: 8,
    branchName: 'Bhagtanwala Branch',
    suspended: true,
  });
  assert.match(msg, /temporarily suspended/i);
  assert.match(msg, /Rs 3,000/);
});
