import type {
  ComplaintStatus,
  NcrJobStatus,
  NcrPaymentMethod,
  NcrServiceType,
} from './types.ts';

export const NCR_PROVINCES = [
  'Punjab',
  'Sindh',
  'Khyber Pakhtunkhwa',
  'Balochistan',
  'Gilgit-Baltistan',
  'Azad Jammu & Kashmir',
  'Islamabad Capital Territory',
] as const;

export const NCR_SERVICE_TYPES: Array<{ value: NcrServiceType; label: string }> = [
  { value: 'residential', label: 'Residential' },
  { value: 'commercial', label: 'Commercial' },
  { value: 'corporate', label: 'Corporate' },
];

export const NCR_PAYMENT_METHODS: Array<{ value: NcrPaymentMethod; label: string }> = [
  { value: 'cash', label: 'Cash Payment' },
  { value: 'bank', label: 'Bank Transfer' },
  { value: 'credit_card', label: 'Credit Card' },
  { value: 'easypaisa', label: 'EasyPaisa' },
  { value: 'jazzcash', label: 'JazzCash' },
];

export const NCR_JOB_STATUS_OPTIONS: Array<{ value: NcrJobStatus; label: string; color: string }> = [
  { value: 'new', label: 'New Request', color: 'bg-blue-50 text-blue-800 border-blue-200' },
  { value: 'assigned', label: 'Assigned to Staff', color: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  { value: 'in_progress', label: 'In Progress', color: 'bg-amber-50 text-amber-800 border-amber-200' },
  { value: 'delayed', label: 'Delayed', color: 'bg-orange-50 text-orange-800 border-orange-200' },
  { value: 'not_cleared', label: 'Not Cleared', color: 'bg-red-50 text-red-800 border-red-200' },
  { value: 'cleared', label: 'Cleared', color: 'bg-teal-50 text-teal-800 border-teal-200' },
  { value: 'completed', label: 'Installed / Completed', color: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  { value: 'cancelled', label: 'Cancelled', color: 'bg-slate-100 text-slate-700 border-slate-300' },
];

export const COMPLAINT_STATUS_OPTIONS: Array<{
  value: ComplaintStatus;
  label: string;
  color: string;
}> = [
  { value: 'open', label: 'Open', color: 'bg-blue-50 text-blue-800 border-blue-200' },
  { value: 'assigned', label: 'Assigned', color: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  { value: 'in_progress', label: 'In Progress', color: 'bg-amber-50 text-amber-800 border-amber-200' },
  { value: 'delayed', label: 'Delayed', color: 'bg-orange-50 text-orange-800 border-orange-200' },
  { value: 'pending_parts', label: 'Pending Parts', color: 'bg-purple-50 text-purple-800 border-purple-200' },
  { value: 'not_cleared', label: 'Not Cleared', color: 'bg-red-50 text-red-800 border-red-200' },
  { value: 'cleared', label: 'Cleared', color: 'bg-teal-50 text-teal-800 border-teal-200' },
  { value: 'resolved', label: 'Resolved', color: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  { value: 'closed', label: 'Closed', color: 'bg-slate-100 text-slate-700 border-slate-300' },
];

export const NCR_TERMS_CLAUSES: Array<{ title: string; body: string }> = [
  {
    title: '1. Service Agreement',
    body: 'By submitting this form, you agree to subscribe to NexGen Telecommunication internet services subject to optical coverage verification and branch feasibility approval.',
  },
  {
    title: '2. Payment Terms',
    body: 'All monthly subscription and installation charges are payable in advance. Late payments may result in automated RADIUS suspension or reconnection charges.',
  },
  {
    title: '3. Service Quality',
    body: 'We strive to maintain high-availability fiber connectivity and prompt regional support, while planned maintenance or upstream fiber cuts may temporarily affect availability.',
  },
  {
    title: '4. Data Privacy',
    body: 'Your personal information, CNIC copies, and contact details are securely stored for PTA compliance, billing, and installation verification only.',
  },
  {
    title: '5. Termination',
    body: 'Either party may terminate the service with prior written notice after clearing any outstanding balance and returning company-owned CPE equipment where applicable.',
  },
];

export const VALID_NCR_STATUSES = new Set<string>(NCR_JOB_STATUS_OPTIONS.map((o) => o.value));
export const VALID_COMPLAINT_STATUSES = new Set<string>(
  COMPLAINT_STATUS_OPTIONS.map((o) => o.value)
);

export function getNcrStatusMeta(status: string): { label: string; color: string } {
  return (
    NCR_JOB_STATUS_OPTIONS.find((o) => o.value === status) ?? {
      label: status.replace(/_/g, ' ').toUpperCase(),
      color: 'bg-slate-100 text-slate-700 border-slate-200',
    }
  );
}

export function getComplaintStatusMeta(status: string): { label: string; color: string } {
  return (
    COMPLAINT_STATUS_OPTIONS.find((o) => o.value === status) ?? {
      label: status.replace(/_/g, ' ').toUpperCase(),
      color: 'bg-slate-100 text-slate-700 border-slate-200',
    }
  );
}

export function normalizeDigits(raw: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  return String(raw).replace(/\D/g, '');
}

const ALLOWED_IMAGE_DATA_PREFIXES = [
  'data:image/jpeg;base64,',
  'data:image/jpg;base64,',
  'data:image/png;base64,',
  'data:image/webp;base64,',
];

export function isSafeImageDataUrl(raw: unknown, maxBytesLength = 1_400_000): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.length > maxBytesLength) return false;
  const lower = trimmed.toLowerCase();
  if (!ALLOWED_IMAGE_DATA_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return false;
  }
  const base64Part = trimmed.slice(trimmed.indexOf(',') + 1);
  return /^[A-Za-z0-9+/=]+$/.test(base64Part);
}

export function generateNcrReference(existingRefs: string[], year = new Date().getFullYear()): string {
  const prefix = `NCR-${year}-`;
  let maxSeq = 0;
  for (const ref of existingRefs) {
    if (ref.startsWith(prefix)) {
      const seq = Number.parseInt(ref.slice(prefix.length), 10);
      if (!Number.isNaN(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

export interface ValidatedNcrPayload {
  fullName: string;
  fatherName: string;
  cnic: string;
  mobile: string;
  email: string;
  serviceType: NcrServiceType;
  branchId: number | null;
  city: string;
  province: string;
  postalCode: string;
  address: string;
  packageId: number | null;
  packageName: string;
  paymentMethod: NcrPaymentMethod;
  cnicFrontDataUrl: string;
  cnicBackDataUrl: string;
  termsAgreed: boolean;
  readTerms: boolean;
}

export function validateNcrInput(
  input: Record<string, unknown>,
  options: { requireDocuments?: boolean; requireTerms?: boolean } = {}
): { valid: boolean; errors: string[]; data: ValidatedNcrPayload } {
  const requireDocuments = options.requireDocuments ?? true;
  const requireTerms = options.requireTerms ?? true;
  const errors: string[] = [];

  const fullName = String(input.fullName ?? '').trim();
  const fatherName = String(input.fatherName ?? '').trim();
  const cnic = normalizeDigits(input.cnic);
  const mobile = normalizeDigits(input.mobile);
  const email = String(input.email ?? '').trim();
  const rawService = String(input.serviceType ?? 'residential').trim().toLowerCase();
  const serviceType: NcrServiceType =
    rawService === 'commercial' || rawService === 'corporate' ? rawService : 'residential';
  const branchId =
    input.branchId !== undefined && input.branchId !== null && String(input.branchId).trim() !== ''
      ? Number(input.branchId)
      : null;
  const city = String(input.city ?? '').trim();
  const province = String(input.province ?? '').trim();
  const postalCode = String(input.postalCode ?? '').trim().slice(0, 12);
  const address = String(input.address ?? '').trim();
  const packageId =
    input.packageId !== undefined &&
    input.packageId !== null &&
    String(input.packageId).trim() !== '' &&
    Number.isFinite(Number(input.packageId))
      ? Number(input.packageId)
      : null;
  const packageName = String(input.packageName ?? '').trim();
  const rawPayment = String(input.paymentMethod ?? 'cash').trim().toLowerCase();
  const paymentMethod: NcrPaymentMethod =
    rawPayment === 'bank' ||
    rawPayment === 'credit_card' ||
    rawPayment === 'easypaisa' ||
    rawPayment === 'jazzcash'
      ? rawPayment
      : 'cash';

  const cnicFrontDataUrl = String(input.cnicFrontDataUrl ?? '').trim();
  const cnicBackDataUrl = String(input.cnicBackDataUrl ?? '').trim();
  const termsAgreed = Boolean(input.termsAgreed);
  const readTerms = input.readTerms !== undefined ? Boolean(input.readTerms) : termsAgreed;

  if (fullName.length < 2) errors.push('Full Name is required.');
  if (fatherName.length < 2) errors.push("Father's Name is required.");
  if (cnic.length !== 13) errors.push('CNIC Number must be exactly 13 digits.');
  if (mobile.length !== 11) errors.push('Mobile Number must be exactly 11 digits (e.g. 03XXXXXXXXX).');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.push('Email Address format is invalid.');
  }
  if (!city) errors.push('City is required.');
  if (!province) errors.push('Province is required.');
  if (address.length < 5) errors.push('Complete Address is required.');
  if (!packageName && !packageId) errors.push('Please select a Package Type.');

  if (requireDocuments) {
    if (!isSafeImageDataUrl(cnicFrontDataUrl)) {
      errors.push('CNIC Front image (JPG, PNG, or WebP) is required and must be under 1 MB.');
    }
    if (!isSafeImageDataUrl(cnicBackDataUrl)) {
      errors.push('CNIC Back image (JPG, PNG, or WebP) is required and must be under 1 MB.');
    }
  } else {
    if (cnicFrontDataUrl && !isSafeImageDataUrl(cnicFrontDataUrl)) {
      errors.push('CNIC Front image must be a valid JPG, PNG, or WebP file under 1 MB.');
    }
    if (cnicBackDataUrl && !isSafeImageDataUrl(cnicBackDataUrl)) {
      errors.push('CNIC Back image must be a valid JPG, PNG, or WebP file under 1 MB.');
    }
  }

  if (requireTerms && !termsAgreed) {
    errors.push('Please agree to the Terms & Conditions before submitting.');
  }

  return {
    valid: errors.length === 0,
    errors,
    data: {
      fullName,
      fatherName,
      cnic,
      mobile,
      email,
      serviceType,
      branchId: branchId && Number.isFinite(branchId) ? branchId : null,
      city,
      province,
      postalCode,
      address,
      packageId,
      packageName,
      paymentMethod,
      cnicFrontDataUrl,
      cnicBackDataUrl,
      termsAgreed,
      readTerms,
    },
  };
}
