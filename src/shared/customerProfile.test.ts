import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getMissingCustomerProfileFields,
  isCustomerProfileComplete,
  validateCustomerProfileUpdate,
} from './customerProfile.ts';
import {
  validateInstallAdminInput,
  validateInstallDbConfig,
} from './installChecks.ts';

test('getMissingCustomerProfileFields blocks incomplete Google-registered profiles', () => {
  const incomplete = {
    name: 'Google User',
    email: 'g@example.com',
    phone: '',
    cnic: '',
    address: '',
    branchId: 1,
  };
  assert.equal(isCustomerProfileComplete(incomplete), false);
  const missing = getMissingCustomerProfileFields(incomplete).map((m) => m.key);
  assert.ok(missing.includes('fatherName'));
  assert.ok(missing.includes('cnic'));
  assert.ok(missing.includes('phone'));
  assert.ok(missing.includes('province'));
  assert.ok(missing.includes('city'));
  assert.ok(missing.includes('address'));

  const complete = {
    name: 'Ali Raza',
    fatherName: 'Raza Ahmed',
    cnic: '3840312345671',
    phone: '03001234567',
    province: 'Punjab',
    city: 'Lahore',
    address: 'House 12, Street 4, Model Town',
    branchId: 1,
  };
  assert.equal(isCustomerProfileComplete(complete), true);
  assert.equal(getMissingCustomerProfileFields(complete).length, 0);
});

test('validateCustomerProfileUpdate strictly checks CNIC and mobile digit lengths', () => {
  const bad = validateCustomerProfileUpdate({
    name: 'Ali',
    fatherName: 'Raza',
    cnic: '123',
    phone: '0300',
    province: 'Punjab',
    city: 'Lahore',
    address: 'Main Road',
    branchId: 1,
  });
  assert.equal(bad.valid, false);

  const ok = validateCustomerProfileUpdate({
    name: 'Ali Raza',
    fatherName: 'Raza Ahmed',
    cnic: '38403-1234567-1',
    phone: '0300-1234567',
    province: 'Punjab',
    city: 'Lahore',
    address: 'House 12, Street 4, Model Town',
    branchId: 2,
  });
  assert.equal(ok.valid, true);
  if (ok.valid) {
    assert.equal(ok.data.cnic, '3840312345671');
    assert.equal(ok.data.phone, '03001234567');
  }
});

test('validateInstallDbConfig and validateInstallAdminInput enforce valid setup values', () => {
  const jsonOk = validateInstallDbConfig({ mode: 'json' });
  assert.equal(jsonOk.valid, true);

  const mysqlBad = validateInstallDbConfig({ mode: 'mysql', host: 'bad host!', port: 99999 });
  assert.equal(mysqlBad.valid, false);

  const mysqlOk = validateInstallDbConfig({
    mode: 'mysql',
    host: '127.0.0.1',
    port: 3306,
    database: 'nexgen_isp',
    username: 'root',
  });
  assert.equal(mysqlOk.valid, true);

  const adminBad = validateInstallAdminInput({
    name: 'Admin',
    email: 'not-an-email',
    password: 'short',
    confirmPassword: 'diff',
  });
  assert.equal(adminBad.valid, false);

  const adminOk = validateInstallAdminInput({
    name: 'Central HQ Admin',
    email: 'admin@nexgentele.com',
    password: 'StrongPassword123',
    confirmPassword: 'StrongPassword123',
  });
  assert.equal(adminOk.valid, true);
});
