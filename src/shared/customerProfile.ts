import { normalizeDigits } from './ncr.ts';
import type { Customer } from './types.ts';

export interface CustomerProfileMissingField {
  key: 'name' | 'fatherName' | 'cnic' | 'phone' | 'province' | 'city' | 'address' | 'branchId';
  label: string;
}

export function getMissingCustomerProfileFields(
  customer: Partial<Customer> | undefined | null
): CustomerProfileMissingField[] {
  if (!customer) {
    return [
      { key: 'name', label: 'Full Name' },
      { key: 'fatherName', label: "Father's Name" },
      { key: 'cnic', label: '13-digit CNIC Number' },
      { key: 'phone', label: '11-digit Mobile Number' },
      { key: 'province', label: 'Province' },
      { key: 'city', label: 'City' },
      { key: 'address', label: 'Complete Installation Address' },
      { key: 'branchId', label: 'Nearest Branch' },
    ];
  }
  const missing: CustomerProfileMissingField[] = [];
  if (!String(customer.name || '').trim()) {
    missing.push({ key: 'name', label: 'Full Name' });
  }
  if (!String(customer.fatherName || '').trim()) {
    missing.push({ key: 'fatherName', label: "Father's Name" });
  }
  const cnicDigits = normalizeDigits(String(customer.cnic || ''));
  if (cnicDigits.length !== 13) {
    missing.push({ key: 'cnic', label: '13-digit CNIC Number' });
  }
  const phoneDigits = normalizeDigits(String(customer.phone || ''));
  if (phoneDigits.length !== 11) {
    missing.push({ key: 'phone', label: '11-digit Mobile Number' });
  }
  if (!String(customer.province || '').trim()) {
    missing.push({ key: 'province', label: 'Province' });
  }
  if (!String(customer.city || '').trim()) {
    missing.push({ key: 'city', label: 'City' });
  }
  if (String(customer.address || '').trim().length < 5) {
    missing.push({ key: 'address', label: 'Complete Installation Address' });
  }
  if (!customer.branchId || Number(customer.branchId) <= 0) {
    missing.push({ key: 'branchId', label: 'Nearest Branch' });
  }
  return missing;
}

export function isCustomerProfileComplete(customer: Partial<Customer> | undefined | null): boolean {
  return getMissingCustomerProfileFields(customer).length === 0;
}

export interface ValidatedProfileUpdate {
  name: string;
  fatherName: string;
  cnic: string;
  phone: string;
  province: string;
  city: string;
  postalCode: string;
  address: string;
  branchId: number;
}

export function validateCustomerProfileUpdate(
  input: Record<string, unknown>
): { valid: true; data: ValidatedProfileUpdate } | { valid: false; errors: string[] } {
  const errors: string[] = [];
  const name = String(input.name || '').trim();
  const fatherName = String(input.fatherName || '').trim();
  const cnic = normalizeDigits(String(input.cnic || ''));
  const phone = normalizeDigits(String(input.phone || input.mobile || ''));
  const province = String(input.province || '').trim();
  const city = String(input.city || '').trim();
  const postalCode = String(input.postalCode || '').trim().slice(0, 20);
  const address = String(input.address || '').trim();
  const branchId = Number(input.branchId);

  if (name.length < 2) errors.push('Full Name is required (at least 2 characters).');
  if (fatherName.length < 2) errors.push("Father's Name is required.");
  if (cnic.length !== 13) errors.push('CNIC must be exactly 13 digits (without dashes).');
  if (phone.length !== 11) errors.push('Mobile number must be exactly 11 digits (e.g. 03001234567).');
  if (!province) errors.push('Province is required.');
  if (!city) errors.push('City is required.');
  if (address.length < 5) errors.push('Complete installation address is required.');
  if (!Number.isInteger(branchId) || branchId <= 0) errors.push('Please select your nearest branch.');

  if (errors.length > 0) {
    return { valid: false, errors };
  }
  return {
    valid: true,
    data: { name, fatherName, cnic, phone, province, city, postalCode, address, branchId },
  };
}
