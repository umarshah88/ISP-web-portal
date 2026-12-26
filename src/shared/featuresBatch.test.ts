import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateProratedPackageChange,
  filterNewsForUser,
  filterNotificationsForUser,
  generateRandomPrefixedUserId,
  validateAndFormatPrefixedUserId,
  validateGpsCoordinates,
} from './ispRules.ts';
import type { NewsAnnouncement, PortalNotification } from './types.ts';

test('prefixed custom user ID preserves branch prefix and allows safe special chars', () => {
  const res = validateAndFormatPrefixedUserId('NGT-BGT', 'Ali_99@home!');
  assert.equal(res.valid, true);
  assert.equal(res.value, 'NGT-BGT-Ali_99@home!');
  assert.equal(res.suffix, 'Ali_99@home!');

  const alreadyPrefixed = validateAndFormatPrefixedUserId('NGT-SLW', 'NGT-SLW-User.01#');
  assert.equal(alreadyPrefixed.valid, true);
  assert.equal(alreadyPrefixed.value, 'NGT-SLW-User.01#');

  const badSpaces = validateAndFormatPrefixedUserId('NGT', 'bad id');
  assert.equal(badSpaces.valid, false);

  const badInject = validateAndFormatPrefixedUserId('NGT', "abc';drop");
  assert.equal(badInject.valid, false);
});

test('generateRandomPrefixedUserId always starts with branch prefix and passes validation', () => {
  const generated = generateRandomPrefixedUserId('NGT-BGT', 10);
  assert.ok(generated.startsWith('NGT-BGT-'));
  const check = validateAndFormatPrefixedUserId('NGT-BGT', generated);
  assert.equal(check.valid, true);
  assert.equal(check.suffix.length, 10);
});

test('calculateProratedPackageChange computes upgrade charge and downgrade credit fairly', () => {
  const ref = new Date('2026-12-15T00:00:00Z');
  const expiry = '2026-12-30'; // ~15-16 days remaining

  const upgrade = calculateProratedPackageChange(2000, 3500, expiry, 30, ref);
  assert.equal(upgrade.changeType, 'upgrade');
  assert.ok(upgrade.daysRemaining >= 15 && upgrade.daysRemaining <= 16);
  assert.ok(upgrade.proratedCharge > 0);
  assert.equal(upgrade.creditAmount, 0);

  const downgrade = calculateProratedPackageChange(4000, 2000, expiry, 30, ref);
  assert.equal(downgrade.changeType, 'downgrade');
  assert.equal(downgrade.proratedCharge, 0);
  assert.ok(downgrade.creditAmount > 0);

  const expired = calculateProratedPackageChange(2000, 3500, '2026-12-01', 30, ref);
  assert.equal(expired.daysRemaining, 30);
  assert.equal(expired.proratedCharge, 1500);
});

test('validateGpsCoordinates enforces valid latitude and longitude bounds', () => {
  assert.deepEqual(validateGpsCoordinates('', ''), { valid: true, lat: null, lng: null });
  assert.deepEqual(validateGpsCoordinates(32.0836123, 72.6711456), {
    valid: true,
    lat: 32.083612,
    lng: 72.671146,
  });
  assert.equal(validateGpsCoordinates(95, 72).valid, false);
  assert.equal(validateGpsCoordinates(32, -200).valid, false);
});

test('filterNewsForUser strictly routes announcements by role and branch', () => {
  const items: NewsAnnouncement[] = [
    {
      id: 1,
      branchId: null,
      title: 'Global Maintenance',
      message: 'All users',
      audience: 'all',
      severity: 'maintenance',
      createdByUserId: 1,
      createdByName: 'Admin',
      createdByRole: 'super-admin',
      isActive: true,
      createdAt: '2026-12-26T01:00:00Z',
    },
    {
      id: 2,
      branchId: 2,
      title: 'Staff Shift SOP',
      message: 'Branch 2 staff only',
      audience: 'staff',
      severity: 'info',
      createdByUserId: 2,
      createdByName: 'Manager B',
      createdByRole: 'branch-manager',
      isActive: true,
      createdAt: '2026-12-26T02:00:00Z',
    },
    {
      id: 3,
      branchId: 2,
      title: 'Promo Offer',
      message: 'Branch 2 customers only',
      audience: 'customers',
      severity: 'update',
      createdByUserId: 2,
      createdByName: 'Manager B',
      createdByRole: 'branch-manager',
      isActive: true,
      createdAt: '2026-12-26T03:00:00Z',
    },
    {
      id: 4,
      branchId: null,
      title: 'Managers KPI Call',
      message: 'Managers only',
      audience: 'managers',
      severity: 'alert',
      createdByUserId: 1,
      createdByName: 'Admin',
      createdByRole: 'super-admin',
      isActive: true,
      createdAt: '2026-12-26T04:00:00Z',
    },
  ];

  const custB2 = filterNewsForUser(items, { role: 'customer', branchId: 2 }).map((i) => i.id);
  assert.deepEqual(custB2, [3, 1]);

  const custB3 = filterNewsForUser(items, { role: 'customer', branchId: 3 }).map((i) => i.id);
  assert.deepEqual(custB3, [1]);

  const staffB2 = filterNewsForUser(items, { role: 'maintenance-staff', branchId: 2 }).map((i) => i.id);
  assert.deepEqual(staffB2, [2, 1]);

  const managerB2 = filterNewsForUser(items, { role: 'branch-manager', branchId: 2 }).map((i) => i.id);
  assert.deepEqual(managerB2, [4, 1]);
});

test('filterNotificationsForUser isolates by role, branch, and user/customer id', () => {
  const notifs: PortalNotification[] = [
    {
      id: 1,
      branchId: 2,
      targetUserId: null,
      targetCustomerId: null,
      targetRole: 'branch-manager',
      title: 'New Staff User',
      body: 'Approve customer',
      category: 'customer',
      readByUserIds: [],
      createdAt: '2026-12-26T01:00:00Z',
    },
    {
      id: 2,
      branchId: 2,
      targetUserId: null,
      targetCustomerId: 99,
      targetRole: 'customer',
      title: 'Payment Prompt',
      body: 'Confirm MPIN',
      category: 'payment',
      readByUserIds: [],
      createdAt: '2026-12-26T02:00:00Z',
    },
  ];

  assert.deepEqual(
    filterNotificationsForUser(notifs, { id: 10, role: 'branch-manager', branchId: 2 }).map((n) => n.id),
    [1]
  );
  assert.deepEqual(
    filterNotificationsForUser(notifs, { id: 11, role: 'branch-manager', branchId: 3 }).map((n) => n.id),
    []
  );
  assert.deepEqual(
    filterNotificationsForUser(notifs, { id: 20, role: 'customer', branchId: 2, customerId: 99 }).map((n) => n.id),
    [2]
  );
  assert.deepEqual(
    filterNotificationsForUser(notifs, { id: 21, role: 'customer', branchId: 2, customerId: 50 }).map((n) => n.id),
    []
  );
});
