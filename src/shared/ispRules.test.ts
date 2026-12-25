import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_BRANCH_MODULE_KEYS,
  buildVendorNasSnippet,
  calculateInvoiceTotals,
  checkCoverageMatch,
  computeBranchPrefix,
  computeBranchProfitLoss,
  computeRadiusExtensionDate,
  generateCustomerCode,
  generateInvoiceNumber,
  getDefaultPortsForVendor,
  hasPermission,
  isBranchModuleEnabled,
  isValidIpv4,
  resolveBranchActiveNas,
  sanitizeBranchModules,
  scopeByBranch,
  validateNasConfig,
  validatePortalAccess,
} from './ispRules.ts';
import type { CoverageArea, Expense, Invoice, RadiusNasDevice } from './types.ts';

test('computeBranchPrefix formats MAIN, BGT, SLW, and custom codes accurately', () => {
  assert.equal(computeBranchPrefix('MAIN'), 'NGT');
  assert.equal(computeBranchPrefix('bgt'), 'NGT-BGT');
  assert.equal(computeBranchPrefix('slw'), 'NGT-SLW');
  assert.equal(computeBranchPrefix('khi-01'), 'NGT-KHI01');
});

test('generateCustomerCode increments sequence per branch prefix', () => {
  assert.equal(generateCustomerCode('NGT-BGT', []), 'NGT-BGT-00001');
  assert.equal(
    generateCustomerCode('NGT-BGT', ['NGT-BGT-00001', 'NGT-BGT-00004', 'NGT-SLW-00099']),
    'NGT-BGT-00005'
  );
  assert.equal(generateCustomerCode('NGT', ['NGT-00002']), 'NGT-00003');
});

test('generateInvoiceNumber formats {prefix}-INV-{YYYYMM}-{seq}', () => {
  assert.equal(generateInvoiceNumber('NGT-BGT', '2026-12', []), 'NGT-BGT-INV-202612-0001');
  assert.equal(
    generateInvoiceNumber('NGT-SLW', '2026-12', [
      'NGT-SLW-INV-202612-0001',
      'NGT-SLW-INV-202612-0003',
      'NGT-SLW-INV-202611-0099',
    ]),
    'NGT-SLW-INV-202612-0004'
  );
});

test('calculateInvoiceTotals computes tax, discount, and total cleanly', () => {
  const res = calculateInvoiceTotals(3000, 15, 500, 100);
  assert.deepEqual(res, {
    amount: 3000,
    taxAmount: 375,
    discountAmount: 500,
    totalAmount: 2975,
  });
});

test('scopeByBranch enforces strict branch isolation for branch staff while allowing global filter for super-admin', () => {
  const records = [
    { id: 1, branchId: 1, label: 'Main' },
    { id: 2, branchId: 2, label: 'BGT' },
    { id: 3, branchId: 3, label: 'SLW' },
    { id: 4, branchId: null, label: 'Global' },
  ];

  const bgtView = scopeByBranch(records, 'branch-manager', 2);
  assert.deepEqual(
    bgtView.map((r) => r.id),
    [2, 4]
  );

  const superAll = scopeByBranch(records, 'super-admin', null, null);
  assert.equal(superAll.length, 4);

  const superFiltered = scopeByBranch(records, 'super-admin', null, 3);
  assert.deepEqual(
    superFiltered.map((r) => r.id),
    [3, 4]
  );
});

test('computeBranchProfitLoss calculates revenue, outstanding, expenses, and net margin', () => {
  const invoices: Invoice[] = [
    {
      id: 1,
      branchId: 2,
      invoiceNumber: 'NGT-BGT-INV-202612-0001',
      customerId: 1,
      billingMonth: '2026-12',
      amount: 3000,
      taxAmount: 450,
      discountAmount: 0,
      totalAmount: 3450,
      status: 'paid',
      issueDate: '2026-12-01',
      dueDate: '2026-12-08',
    },
    {
      id: 2,
      branchId: 2,
      invoiceNumber: 'NGT-BGT-INV-202612-0002',
      customerId: 2,
      billingMonth: '2026-12',
      amount: 2000,
      taxAmount: 300,
      discountAmount: 0,
      totalAmount: 2300,
      status: 'overdue',
      issueDate: '2026-12-01',
      dueDate: '2026-12-08',
    },
  ];
  const expenses: Expense[] = [
    {
      id: 1,
      branchId: 2,
      category: 'Bandwidth',
      description: 'Backhaul transit',
      amount: 1200,
      expenseDate: '2026-12-05',
      recordedByName: 'Manager',
      createdAt: '2026-12-05T00:00:00Z',
    },
  ];

  const pl = computeBranchProfitLoss(invoices, expenses, 2);
  assert.equal(pl.billedTotal, 5750);
  assert.equal(pl.collectedRevenue, 3450);
  assert.equal(pl.outstandingAmount, 2300);
  assert.equal(pl.totalExpenses, 1200);
  assert.equal(pl.netMargin, 2250);
  assert.equal(pl.collectionRate, 60);
});

test('checkCoverageMatch distinguishes active, planned/construction, and unavailable areas', () => {
  const areas: CoverageArea[] = [
    {
      id: 1,
      branchId: 2,
      areaName: 'Model Town Bhagtanwala',
      city: 'Bhagtanwala',
      status: 'active',
      estimatedCompletion: null,
      householdsCovered: 620,
    },
    {
      id: 2,
      branchId: 3,
      areaName: 'Chak 124 SB Extension',
      city: 'Silanwali',
      status: 'under_construction',
      estimatedCompletion: '2027-02-15',
      householdsCovered: 0,
    },
  ];

  assert.equal(checkCoverageMatch(areas, 'Model Town').availability, 'available');
  assert.equal(checkCoverageMatch(areas, 'Chak 124').availability, 'coming_soon');
  assert.equal(checkCoverageMatch(areas, 'Unknown Village').availability, 'unavailable');
});

test('computeRadiusExtensionDate extends future expiry or starts from today if expired', () => {
  const ref = new Date('2026-12-21T00:00:00Z');
  assert.equal(computeRadiusExtensionDate('2026-12-30', 30, ref), '2027-01-29');
  assert.equal(computeRadiusExtensionDate('2026-12-01', 30, ref), '2027-01-20');
});

test('hasPermission enforces RBAC boundaries', () => {
  assert.equal(hasPermission('super-admin', 'branches.manage'), true);
  assert.equal(hasPermission('branch-manager', 'branches.manage'), false);
  assert.equal(hasPermission('branch-manager', 'invoices.create'), true);
  assert.equal(hasPermission('sales-staff', 'invoices.create'), false);
  assert.equal(hasPermission('technical-staff', 'complaints.manage'), true);
  assert.equal(hasPermission('customer', 'invoices.pay'), true);
});

test('validatePortalAccess enforces portal, branch, and approval boundaries', () => {
  const superAdmin = {
    role: 'super-admin' as const,
    branchId: null,
    approvalStatus: 'approved' as const,
    isActive: true,
  };
  const bgtManager = {
    role: 'branch-manager' as const,
    branchId: 2,
    approvalStatus: 'approved' as const,
    isActive: true,
  };
  const customerApproved = {
    role: 'customer' as const,
    branchId: 2,
    approvalStatus: 'approved' as const,
    isActive: true,
  };
  const customerPending = {
    role: 'customer' as const,
    branchId: 3,
    approvalStatus: 'pending' as const,
    isActive: false,
  };

  assert.equal(validatePortalAccess(superAdmin, 'super-admin').allowed, true);
  assert.equal(validatePortalAccess(bgtManager, 'super-admin').allowed, false);
  assert.equal(validatePortalAccess(bgtManager, 'branch', 2).allowed, true);
  assert.equal(validatePortalAccess(bgtManager, 'branch', 3).allowed, false);
  assert.equal(validatePortalAccess(superAdmin, 'branch', 3).allowed, true);
  assert.equal(validatePortalAccess(customerApproved, 'branch', 2).allowed, false);
  assert.equal(validatePortalAccess(customerApproved, 'customer').allowed, true);
  assert.equal(validatePortalAccess(customerPending, 'customer').allowed, false);
  assert.equal(validatePortalAccess(bgtManager, 'customer').allowed, false);
});

test('isValidIpv4 and validateNasConfig validate MikroTik and Cisco NAS parameters strictly', () => {
  assert.equal(isValidIpv4('10.20.0.1'), true);
  assert.equal(isValidIpv4('192.168.100.254'), true);
  assert.equal(isValidIpv4('256.10.0.1'), false);
  assert.equal(isValidIpv4('10.01.0.1'), false);
  assert.equal(isValidIpv4('not-an-ip'), false);

  const mikrotikDefaults = getDefaultPortsForVendor('mikrotik');
  assert.equal(mikrotikDefaults.coaPort, 3799);
  assert.equal(mikrotikDefaults.rateLimitMode, 'mikrotik_rate_limit');

  const ciscoDefaults = getDefaultPortsForVendor('cisco');
  assert.equal(ciscoDefaults.coaPort, 1700);
  assert.equal(ciscoDefaults.rateLimitMode, 'cisco_avpair');

  assert.equal(
    validateNasConfig({
      name: 'BGT Core CCR2116',
      branchId: 2,
      vendor: 'mikrotik',
      nasIp: '10.20.0.1',
      authPort: 1812,
      acctPort: 1813,
      coaPort: 3799,
      radiusSecret: 'strongsecret99',
      requireSecret: true,
    }).valid,
    true
  );

  assert.equal(
    validateNasConfig({
      name: 'BGT Core CCR2116',
      branchId: 2,
      vendor: 'mikrotik',
      nasIp: '999.20.0.1',
      authPort: 1812,
      acctPort: 1813,
      coaPort: 3799,
      radiusSecret: 'strongsecret99',
      requireSecret: true,
    }).valid,
    false
  );

  assert.equal(
    validateNasConfig({
      name: 'SLW ASR 1001-X',
      branchId: 3,
      vendor: 'cisco',
      nasIp: '10.30.0.1',
      authPort: 1812,
      acctPort: 1813,
      coaPort: 1700,
      radiusSecret: 'short',
      requireSecret: true,
    }).valid,
    false
  );
});

test('resolveBranchActiveNas filters by branch, active status, and automation mode, and buildVendorNasSnippet masks secret', () => {
  const devices: RadiusNasDevice[] = [
    {
      id: 1,
      branchId: 2,
      name: 'BGT MikroTik Primary',
      vendor: 'mikrotik',
      model: 'CCR1036-8G-2S+',
      nasIp: '10.20.0.1',
      authPort: 1812,
      acctPort: 1813,
      coaPort: 3799,
      rateLimitMode: 'mikrotik_rate_limit',
      radiusSecretPreview: '••••bgt1',
      secretConfigured: true,
      autoAuthEnabled: true,
      autoRechargeEnabled: true,
      disconnectOnSuspend: true,
      isActive: true,
      lastAuthSyncAt: null,
      lastCoaAt: null,
      createdAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 2,
      branchId: 2,
      name: 'BGT Standby Cisco',
      vendor: 'cisco',
      model: 'ISR 4331',
      nasIp: '10.20.0.2',
      authPort: 1812,
      acctPort: 1813,
      coaPort: 1700,
      rateLimitMode: 'cisco_avpair',
      radiusSecretPreview: '••••bgt2',
      secretConfigured: true,
      autoAuthEnabled: true,
      autoRechargeEnabled: false,
      disconnectOnSuspend: false,
      isActive: true,
      lastAuthSyncAt: null,
      lastCoaAt: null,
      createdAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 3,
      branchId: 3,
      name: 'SLW Cisco ASR',
      vendor: 'cisco',
      model: 'ASR 1001-X',
      nasIp: '10.30.0.1',
      authPort: 1812,
      acctPort: 1813,
      coaPort: 1700,
      rateLimitMode: 'cisco_avpair',
      radiusSecretPreview: '••••slw1',
      secretConfigured: true,
      autoAuthEnabled: true,
      autoRechargeEnabled: true,
      disconnectOnSuspend: true,
      isActive: false,
      lastAuthSyncAt: null,
      lastCoaAt: null,
      createdAt: '2026-12-01T00:00:00Z',
    },
  ];

  const bgtRecharge = resolveBranchActiveNas(devices, 2, 'recharge');
  assert.deepEqual(
    bgtRecharge.map((d) => d.id),
    [1]
  );
  const bgtAuth = resolveBranchActiveNas(devices, 2, 'auth');
  assert.deepEqual(
    bgtAuth.map((d) => d.id),
    [1, 2]
  );
  assert.equal(resolveBranchActiveNas(devices, 3, 'recharge').length, 0);

  const mkSnippet = buildVendorNasSnippet(devices[0], '10.10.0.10');
  assert.match(mkSnippet, /\/radius incoming set accept=yes port=3799/);
  assert.match(mkSnippet, /<RADIUS_SHARED_SECRET>/);
  assert.match(mkSnippet, /nas_type = mikrotik/);

  const ciscoSnippet = buildVendorNasSnippet(devices[2], '10.10.0.10');
  assert.match(ciscoSnippet, /aaa server radius dynamic-author/);
  assert.match(ciscoSnippet, /port 1700/);
  assert.match(ciscoSnippet, /nas_type = cisco/);
});

test('sanitizeBranchModules, isBranchModuleEnabled, and portalEntry boundaries enforce Super Admin module command', () => {
  assert.equal(sanitizeBranchModules('invalid').length, ALL_BRANCH_MODULE_KEYS.length);
  assert.deepEqual(sanitizeBranchModules(['customers', 'invoices', 'unknown', 'customers']), [
    'customers',
    'invoices',
  ]);

  const branchRestricted = { allowedModules: ['customers' as const, 'complaints' as const] };
  assert.equal(isBranchModuleEnabled(branchRestricted, 'branch-manager', 'customers'), true);
  assert.equal(isBranchModuleEnabled(branchRestricted, 'branch-manager', 'invoices'), false);
  assert.equal(isBranchModuleEnabled(branchRestricted, 'sales-staff', 'branches'), false);
  assert.equal(isBranchModuleEnabled(branchRestricted, 'super-admin', 'invoices'), true);
  assert.equal(isBranchModuleEnabled(branchRestricted, 'super-admin', 'branches'), true);

  const bgtManager = {
    role: 'branch-manager' as const,
    branchId: 2,
    approvalStatus: 'approved' as const,
    isActive: true,
  };
  const bgtSales = {
    role: 'sales-staff' as const,
    branchId: 2,
    approvalStatus: 'approved' as const,
    isActive: true,
  };
  assert.equal(validatePortalAccess(bgtManager, 'branch', 2, 'manager').allowed, true);
  assert.equal(validatePortalAccess(bgtSales, 'branch', 2, 'manager').allowed, false);
  assert.equal(validatePortalAccess(bgtSales, 'branch', 2, 'staff').allowed, true);
  assert.equal(validatePortalAccess(bgtManager, 'branch', 2, 'staff').allowed, true);
});

