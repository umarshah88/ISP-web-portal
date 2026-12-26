import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterPackagesForBranch,
  FIXED_HQ_COMPANY_DETAILS,
  hasPermission,
  isSafeRasterImageDataUrl,
  resolveCustomerConnectionState,
  STAFF_ROLE_LABELS,
  validatePortalAccess,
} from './ispRules.ts';
import { getDedicatedBranchPath, parseDedicatedBranchCode } from './publicRoutes.ts';
import type { Package } from './types.ts';

test('resolveCustomerConnectionState tracks requested -> in_process -> active lifecycle accurately', () => {
  const incompleteReq = resolveCustomerConnectionState({
    id: 1,
    status: 'pending',
    connectionPhase: 'requested',
    profileCompleted: false,
  });
  assert.equal(incompleteReq.phase, 'requested');
  assert.equal(incompleteReq.statusKey, 'requested');
  assert.match(incompleteReq.detail, /CNIC/i);

  const inProcess = resolveCustomerConnectionState({
    id: 2,
    status: 'pending',
    connectionPhase: 'in_process',
    profileCompleted: true,
  });
  assert.equal(inProcess.phase, 'in_process');
  assert.equal(inProcess.label, 'IN PROCESS');

  const activeOnline = resolveCustomerConnectionState(
    { id: 3, status: 'active', connectionPhase: 'active', profileCompleted: true },
    [{ customerId: 3, status: 'paid' }],
    [{ customerId: 3, status: 'active' }]
  );
  assert.equal(activeOnline.statusKey, 'active_online');
  assert.equal(activeOnline.label, 'ACTIVE · Online');

  const activeOffline = resolveCustomerConnectionState(
    { id: 4, status: 'active', connectionPhase: 'active', profileCompleted: true },
    [],
    [{ customerId: 4, status: 'closed' }]
  );
  assert.equal(activeOffline.statusKey, 'active_offline');
  assert.equal(activeOffline.label, 'ACTIVE · Offline');

  const billDue = resolveCustomerConnectionState(
    { id: 5, status: 'active', connectionPhase: 'active', profileCompleted: true },
    [{ customerId: 5, status: 'overdue' }],
    [{ customerId: 5, status: 'active' }]
  );
  assert.equal(billDue.statusKey, 'bill_due');
  assert.equal(billDue.label, 'ACTIVE · Bill Due');

  const suspended = resolveCustomerConnectionState(
    { id: 6, status: 'suspended', connectionPhase: 'active', profileCompleted: true },
    [{ customerId: 6, status: 'overdue' }],
    []
  );
  assert.equal(suspended.statusKey, 'suspended');
  assert.equal(suspended.label, 'SUSPENDED');

  const terminated = resolveCustomerConnectionState({
    id: 7,
    status: 'terminated',
    connectionPhase: 'active',
    profileCompleted: true,
  });
  assert.equal(terminated.statusKey, 'terminated');
});

test('validatePortalAccess allows auto-branch login on /manager and /staff and supports maintenance-staff', () => {
  const manager = {
    role: 'branch-manager' as const,
    branchId: 2,
    approvalStatus: 'approved' as const,
    isActive: true,
  };
  assert.equal(validatePortalAccess(manager, 'branch', null, 'manager').allowed, true);
  assert.equal(validatePortalAccess(manager, 'super-admin', null, 'admin').allowed, false);

  const maint = {
    role: 'maintenance-staff' as const,
    branchId: 3,
    approvalStatus: 'approved' as const,
    isActive: true,
  };
  assert.equal(validatePortalAccess(maint, 'branch', null, 'staff').allowed, true);
  assert.equal(validatePortalAccess(maint, 'branch', null, 'manager').allowed, false);
  assert.equal(hasPermission('maintenance-staff', 'complaints.manage'), true);
  assert.equal(hasPermission('maintenance-staff', 'branches.manage'), false);
  assert.equal(STAFF_ROLE_LABELS['maintenance-staff'], 'Maintenance Staff');

  const customer = {
    role: 'customer' as const,
    branchId: 1,
    approvalStatus: 'approved' as const,
    isActive: true,
  };
  assert.equal(validatePortalAccess(customer, 'branch', null, 'manager').allowed, false);
  assert.equal(validatePortalAccess(customer, 'customer', null, 'customer').allowed, true);
});

test('parseDedicatedBranchCode matches /branches/:code and /b/:code without colliding with /branch/:code', () => {
  assert.equal(parseDedicatedBranchCode('/branches/lhr'), 'LHR');
  assert.equal(parseDedicatedBranchCode('/b/sgd/'), 'SGD');
  assert.equal(parseDedicatedBranchCode('/branch/LHR'), null);
  assert.equal(parseDedicatedBranchCode('/packages'), null);
  assert.equal(getDedicatedBranchPath('LHR'), '/branches/lhr');
});

test('filterPackagesForBranch separates branch-specific packages and supports global fallback', () => {
  const pkgs: Package[] = [
    {
      id: 1,
      branchId: null,
      name: 'Diamond 10 Mbps',
      category: 'domestic',
      speedMbps: 10,
      price: 2300,
      taxPercent: 0,
      setupFee: 0,
      dataCapGb: null,
      validityDays: 30,
      isActive: true,
    },
    {
      id: 2,
      branchId: 2,
      name: 'Lahore Fiber 25 Mbps',
      category: 'domestic',
      speedMbps: 25,
      price: 3500,
      taxPercent: 0,
      setupFee: 0,
      dataCapGb: null,
      validityDays: 30,
      isActive: true,
    },
    {
      id: 3,
      branchId: 2,
      name: 'Inactive Plan',
      category: 'domestic',
      speedMbps: 50,
      price: 6000,
      taxPercent: 0,
      setupFee: 0,
      dataCapGb: null,
      validityDays: 30,
      isActive: false,
    },
  ];

  const b2 = filterPackagesForBranch(pkgs, 2, { includeGlobalFallback: true });
  assert.equal(b2.usingGlobalFallback, false);
  assert.deepEqual(
    b2.packages.map((p) => p.id),
    [2]
  );

  const b3Fallback = filterPackagesForBranch(pkgs, 3, { includeGlobalFallback: true });
  assert.equal(b3Fallback.usingGlobalFallback, true);
  assert.deepEqual(
    b3Fallback.packages.map((p) => p.id),
    [1]
  );

  const b3Strict = filterPackagesForBranch(pkgs, 3, { includeGlobalFallback: false });
  assert.equal(b3Strict.packages.length, 0);
});

test('isSafeRasterImageDataUrl allows raster images and blocks SVG/JS payloads', () => {
  assert.equal(isSafeRasterImageDataUrl(''), true);
  assert.equal(isSafeRasterImageDataUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeRasterImageDataUrl('data:image/jpeg;base64,/9j/4AAQ='), true);
  assert.equal(isSafeRasterImageDataUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isSafeRasterImageDataUrl('javascript:alert(1)'), false);
  assert.equal(FIXED_HQ_COMPANY_DETAILS.ntn, 'NTN 7542547');
});
