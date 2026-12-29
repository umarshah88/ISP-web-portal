import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCsvDocument,
  buildCustomerExampleCsv,
  escapeCsvCell,
  parseCsvRecords,
  validateCustomerImportRow,
} from './csv.ts';
import { getBlogPostPath, sanitizeBlogImageUrl, slugifyBlogTitle } from './blog.ts';
import {
  buildN8nWorkflowTemplate,
  resolveInvoiceSettings,
  resolveRecurringBillingConfig,
} from './invoiceConfig.ts';

test('escapeCsvCell protects against spreadsheet formula injection', () => {
  assert.equal(escapeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(escapeCsvCell('+923001234567'), "'+923001234567");
  assert.equal(escapeCsvCell('-100'), "'-100");
  assert.equal(escapeCsvCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");
  assert.equal(escapeCsvCell('Ali, Khan'), '"Ali, Khan"');
});

test('example customer CSV round-trips cleanly through RFC-4180 parser', () => {
  const csv = buildCustomerExampleCsv();
  const parsedExample = parseCsvRecords(csv);
  assert.ok(parsedExample.rows.length >= 2, 'example CSV must include sample rows');
  const doc = buildCsvDocument(['name', 'note'], [['Sara', 'Hello, "world"']]);
  const parsed = parseCsvRecords(doc);
  assert.equal(parsed.rows[0].name, 'Sara');
  assert.equal(parsed.rows[0].note, 'Hello, "world"');
});

test('validateCustomerImportRow accepts valid row and rejects missing name/contact', () => {
  const ok = validateCustomerImportRow(
    { name: 'Usman Tariq', email: 'usman@example.com', phone: '03001112223', billingDay: '5' },
    1
  );
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.data.billingDay, 5);

  const bad = validateCustomerImportRow({ name: '' }, 2);
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.ok(bad.error.length > 0);
});

test('blog slugify and image sanitizer block unsafe schemes', () => {
  assert.equal(slugifyBlogTitle('10G Fiber Upgrade!'), '10g-fiber-upgrade');
  assert.equal(getBlogPostPath('10g-fiber-upgrade'), '/blog/10g-fiber-upgrade');
  assert.equal(sanitizeBlogImageUrl('javascript:alert(1)'), '');
  assert.equal(
    sanitizeBlogImageUrl('https://cdn.example.com/hero.jpg'),
    'https://cdn.example.com/hero.jpg'
  );
});

test('invoiceConfig resolves defaults and builds n8n template', () => {
  const inv = resolveInvoiceSettings({
    showPaidStamp: true,
    customFields: [{ label: 'GST', value: '12345' }],
  });
  assert.equal(inv.showPaidStamp, true);
  assert.equal(inv.customFields.length, 1);
  const rec = resolveRecurringBillingConfig({ enabled: true, dayOfMonth: 40 });
  assert.equal(rec.dayOfMonth, 1);
  const tpl = buildN8nWorkflowTemplate({
    branchName: 'HQ',
    branchId: 1,
    webhookPath: 'nexgen-whatsapp-1',
  });
  assert.ok(tpl && tpl.nodes.length === 3);
});
