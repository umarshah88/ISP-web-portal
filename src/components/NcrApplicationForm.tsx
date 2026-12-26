import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Home,
  Send,
  Upload,
  UserCircle2,
  Wifi,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { filterPackagesForBranch, formatCurrencyPKR } from '../shared/ispRules';
import {
  NCR_PAYMENT_METHODS,
  NCR_PROVINCES,
  NCR_SERVICE_TYPES,
  normalizeDigits,
} from '../shared/ncr';
import type {
  Branch,
  NcrPaymentMethod,
  NcrServiceType,
  Package,
} from '../shared/types';

interface NcrApplicationFormProps {
  branches: Branch[];
  packages: Package[];
  initialBranchId?: number;
  initialPackageId?: number;
  initialAreaNote?: string;
  onNavigateTerms?: () => void;
}

export async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select a JPG, PNG, or WebP image file.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      img.onload = () => {
        const maxDim = 1100;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas compression failed.'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.78);
        resolve(compressed);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const labelCls = 'block text-xs font-bold text-slate-800 mb-1.5';
const inputCls =
  'w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 focus:border-slate-900 text-slate-900';

export const NcrApplicationForm: React.FC<NcrApplicationFormProps> = ({
  branches,
  packages,
  initialBranchId,
  initialPackageId,
  initialAreaNote,
  onNavigateTerms,
}) => {
  const defaultPkg =
    packages.find((p) => p.id === initialPackageId) ?? packages[0] ?? null;
  const defaultBranch =
    branches.find((b) => b.id === initialBranchId) ?? null;

  const [form, setForm] = useState({
    fullName: '',
    fatherName: '',
    cnic: '',
    mobile: '',
    email: '',
    serviceType: 'residential' as NcrServiceType,
    branchId: defaultBranch ? String(defaultBranch.id) : '',
    city: defaultBranch?.city ?? '',
    province: 'Punjab',
    postalCode: '',
    address: initialAreaNote ?? '',
    packageSelection: defaultPkg ? String(defaultPkg.id) : '',
    paymentMethod: 'cash' as NcrPaymentMethod,
    cnicFrontDataUrl: '',
    cnicBackDataUrl: '',
    termsAgreed: false,
  });

  const [frontFileName, setFrontFileName] = useState('');
  const [backFileName, setBackFileName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  const frontRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!initialBranchId && !initialPackageId && !initialAreaNote) return;
    const matchedBranch = initialBranchId
      ? branches.find((b) => b.id === initialBranchId)
      : undefined;
    setForm((prev) => ({
      ...prev,
      branchId: initialBranchId ? String(initialBranchId) : prev.branchId,
      city: matchedBranch?.city || prev.city,
      packageSelection: initialPackageId ? String(initialPackageId) : prev.packageSelection,
      address: initialAreaNote || prev.address,
    }));
  }, [initialBranchId, initialPackageId, initialAreaNote, branches]);

  const selectedBranchNumeric = form.branchId ? Number(form.branchId) : null;
  const { packages: scopedActivePackages } = filterPackagesForBranch(
    packages.filter((p) => p.isActive !== false),
    selectedBranchNumeric,
    { includeGlobalFallback: true }
  );
  const domesticPkgs = scopedActivePackages
    .filter(
      (p) =>
        p.category === 'domestic' ||
        (!p.category && p.name.toLowerCase().includes('diamond'))
    )
    .sort((a, b) => a.speedMbps - b.speedMbps);
  const businessPkgs = scopedActivePackages
    .filter(
      (p) =>
        p.category === 'business' ||
        (!p.category && !p.name.toLowerCase().includes('diamond'))
    )
    .sort((a, b) => a.speedMbps - b.speedMbps);

  const handleFilePick = async (
    side: 'front' | 'back',
    file: File | undefined
  ) => {
    if (!file) return;
    setErrorMsg(null);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      if (side === 'front') {
        setForm((prev) => ({ ...prev, cnicFrontDataUrl: dataUrl }));
        setFrontFileName(file.name);
      } else {
        setForm((prev) => ({ ...prev, cnicBackDataUrl: dataUrl }));
        setBackFileName(file.name);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Image upload failed.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const isDia = form.packageSelection === 'dia_custom';
    const selectedPkg = isDia
      ? null
      : packages.find((p) => String(p.id) === form.packageSelection) ?? null;

    setSubmitting(true);
    try {
      const res = await apiRequest<{ referenceNumber: string }>('/api/ncr', {
        method: 'POST',
        body: JSON.stringify({
          fullName: form.fullName,
          fatherName: form.fatherName,
          cnic: form.cnic,
          mobile: form.mobile,
          email: form.email,
          serviceType: form.serviceType,
          branchId: form.branchId ? Number(form.branchId) : null,
          city: form.city,
          province: form.province,
          postalCode: form.postalCode,
          address: form.address,
          packageId: selectedPkg?.id ?? null,
          packageName: isDia
            ? 'Dedicated Bandwidth (DIA — Custom Quote)'
            : selectedPkg
              ? `${selectedPkg.name} (${formatCurrencyPKR(selectedPkg.price)}/month)`
              : '',
          paymentMethod: form.paymentMethod,
          cnicFrontDataUrl: form.cnicFrontDataUrl,
          cnicBackDataUrl: form.cnicBackDataUrl,
          termsAgreed: form.termsAgreed,
          readTerms: form.termsAgreed,
        }),
      });
      setSubmittedRef(res.referenceNumber);
      setFrontFileName('');
      setBackFileName('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedRef) {
    return (
      <div className="bg-white border border-emerald-200 rounded-2xl p-8 sm:p-10 text-center space-y-4 shadow-sm">
        <div className="w-16 h-16 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-9 h-9" />
        </div>
        <h2 className="font-display text-2xl font-bold text-slate-900">
          Application Submitted Successfully
        </h2>
        <p className="text-sm text-slate-600 max-w-lg mx-auto">
          Your New Connection Request has been saved and routed to the NexGen admin &amp; branch
          team for verification and field job assignment.
        </p>
        <div className="inline-block px-5 py-3 rounded-xl bg-slate-950 text-amber-300 font-mono text-lg font-bold tracking-wider">
          {submittedRef}
        </div>
        <p className="text-xs text-slate-500">
          Please keep this reference number for tracking. Service activation typically completes
          within 2–3 working days after verification.
        </p>
        <div className="pt-2">
          <button
            type="button"
            onClick={() => {
              setSubmittedRef(null);
              setForm((prev) => ({
                ...prev,
                fullName: '',
                fatherName: '',
                cnic: '',
                mobile: '',
                email: '',
                address: '',
                postalCode: '',
                cnicFrontDataUrl: '',
                cnicBackDataUrl: '',
                termsAgreed: false,
              }));
            }}
            className="px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
          >
            Submit Another Request
          </button>
        </div>
      </div>
    );
  }

  const selectedPkgObj =
    form.packageSelection && form.packageSelection !== 'dia_custom'
      ? packages.find((p) => String(p.id) === form.packageSelection) ?? null
      : null;

  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
      <div className="px-6 sm:px-8 pt-7 pb-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
          New Connection Request Form
        </h2>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-600">
          <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-800">1. Personal</span>
          <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-800">2. Address</span>
          <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-800">3. Service</span>
          <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-800">4. CNIC</span>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="p-6 sm:p-8 space-y-8">
        {/* Step 1: Personal Information */}
        <section className="space-y-4">
          <h3 className="font-display text-lg font-bold text-slate-900 border-l-4 border-amber-500 pl-3 flex items-center gap-2">
            <UserCircle2 className="w-5 h-5 text-slate-800" />
            Step 1: Personal Information
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ncr-full-name" className={labelCls}>
                Full Name <span className="text-red-600">*</span>
              </label>
              <input
                id="ncr-full-name"
                required
                type="text"
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                placeholder="Enter your full name"
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="ncr-father-name" className={labelCls}>
                Father&apos;s Name <span className="text-red-600">*</span>
              </label>
              <input
                id="ncr-father-name"
                required
                type="text"
                value={form.fatherName}
                onChange={(e) => setForm({ ...form, fatherName: e.target.value })}
                placeholder="Enter father's name"
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="ncr-cnic" className={`${labelCls} flex items-center justify-between`}>
                <span>
                  CNIC Number (no dashes) <span className="text-red-600">*</span>
                </span>
                <span className={`font-mono text-[10px] ${form.cnic.length === 13 ? 'text-emerald-700' : 'text-slate-400'}`}>
                  {form.cnic.length}/13 digits
                </span>
              </label>
              <input
                id="ncr-cnic"
                required
                type="text"
                inputMode="numeric"
                maxLength={15}
                value={form.cnic}
                onChange={(e) =>
                  setForm({ ...form, cnic: normalizeDigits(e.target.value).slice(0, 13) })
                }
                placeholder="3840312345671"
                className={`${inputCls} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="ncr-mobile" className={`${labelCls} flex items-center justify-between`}>
                <span>
                  Mobile Number <span className="text-red-600">*</span>
                </span>
                <span className={`font-mono text-[10px] ${form.mobile.length === 11 ? 'text-emerald-700' : 'text-slate-400'}`}>
                  {form.mobile.length}/11 digits
                </span>
              </label>
              <input
                id="ncr-mobile"
                required
                type="tel"
                inputMode="numeric"
                maxLength={13}
                value={form.mobile}
                onChange={(e) =>
                  setForm({ ...form, mobile: normalizeDigits(e.target.value).slice(0, 11) })
                }
                placeholder="03XXXXXXXXX"
                className={`${inputCls} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="ncr-email" className={labelCls}>
                Email Address
              </label>
              <input
                id="ncr-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="yourname@example.com"
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="ncr-service-type" className={labelCls}>
                Service Type <span className="text-red-600">*</span>
              </label>
              <select
                id="ncr-service-type"
                required
                value={form.serviceType}
                onChange={(e) =>
                  setForm({ ...form, serviceType: e.target.value as NcrServiceType })
                }
                className={inputCls}
              >
                {NCR_SERVICE_TYPES.map((st) => (
                  <option key={st.value} value={st.value}>
                    {st.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {/* Step 2: Address Information */}
        <section className="space-y-4">
          <h3 className="font-display text-lg font-bold text-slate-900 border-l-4 border-amber-500 pl-3 flex items-center gap-2">
            <Home className="w-5 h-5 text-slate-800" />
            Step 2: Address Information
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ncr-branch" className={labelCls}>
                Nearest Regional Branch
              </label>
              <select
                id="ncr-branch"
                value={form.branchId}
                onChange={(e) => {
                  const branch = branches.find((b) => String(b.id) === e.target.value);
                  setForm((prev) => ({
                    ...prev,
                    branchId: e.target.value,
                    city: prev.city || branch?.city || '',
                  }));
                }}
                className={inputCls}
              >
                <option value="">Auto-assign by city / HQ review</option>
                {branches.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.name} ({b.city})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ncr-city" className={labelCls}>
                City <span className="text-red-600">*</span>
              </label>
              <input
                id="ncr-city"
                required
                type="text"
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                placeholder="Enter your city"
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="ncr-province" className={labelCls}>
                Province <span className="text-red-600">*</span>
              </label>
              <select
                id="ncr-province"
                required
                value={form.province}
                onChange={(e) => setForm({ ...form, province: e.target.value })}
                className={inputCls}
              >
                <option value="">Select Province</option>
                {NCR_PROVINCES.map((prov) => (
                  <option key={prov} value={prov}>
                    {prov}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ncr-postal" className={labelCls}>
                Postal Code
              </label>
              <input
                id="ncr-postal"
                type="text"
                maxLength={10}
                value={form.postalCode}
                onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                placeholder="e.g. 54000"
                className={inputCls}
              />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="ncr-address" className={labelCls}>
                Complete Address <span className="text-red-600">*</span>
              </label>
              <textarea
                id="ncr-address"
                required
                rows={3}
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder="House No, Street, Area / Block"
                className={inputCls}
              />
            </div>
          </div>
        </section>

        {/* Step 3: Service Details */}
        <section className="space-y-4">
          <h3 className="font-display text-lg font-bold text-slate-900 border-l-4 border-amber-500 pl-3 flex items-center gap-2">
            <Wifi className="w-5 h-5 text-slate-800" />
            Step 3: Service Details
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ncr-package" className={labelCls}>
                Package Type <span className="text-red-600">*</span>
              </label>
              <select
                id="ncr-package"
                required
                value={form.packageSelection}
                onChange={(e) => {
                  const val = e.target.value;
                  const picked = packages.find((p) => String(p.id) === val);
                  const owningBranch =
                    picked && picked.branchId !== null
                      ? branches.find((b) => b.id === picked.branchId)
                      : undefined;
                  setForm((prev) => ({
                    ...prev,
                    packageSelection: val,
                    branchId: owningBranch ? String(owningBranch.id) : prev.branchId,
                    city: owningBranch ? prev.city || owningBranch.city : prev.city,
                  }));
                }}
                className={inputCls}
              >
                <option value="">Select Package</option>
                {domesticPkgs.length > 0 && (
                  <optgroup label="NexGen Domestic (Diamond Series)">
                    {domesticPkgs.map((p) => (
                      <option key={p.id} value={String(p.id)}>
                        {p.name} — {formatCurrencyPKR(p.price)}/month
                        {p.branchId === null ? ' (Standard)' : ' (Branch Plan)'}
                      </option>
                    ))}
                  </optgroup>
                )}
                {businessPkgs.length > 0 && (
                  <optgroup label="NexGen Business (True Series)">
                    {businessPkgs.map((p) => (
                      <option key={p.id} value={String(p.id)}>
                        {p.name} — {formatCurrencyPKR(p.price)}/month
                        {p.branchId === null ? ' (Standard)' : ' (Branch Plan)'}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Enterprise Dedicated Access">
                  <option value="dia_custom">
                    Dedicated Bandwidth (DIA — Custom Quote / info@nexgentele.com)
                  </option>
                </optgroup>
              </select>
            </div>
            <div>
              <label htmlFor="ncr-payment" className={labelCls}>
                Payment Method <span className="text-red-600">*</span>
              </label>
              <select
                id="ncr-payment"
                required
                value={form.paymentMethod}
                onChange={(e) =>
                  setForm({ ...form, paymentMethod: e.target.value as NcrPaymentMethod })
                }
                className={inputCls}
              >
                {NCR_PAYMENT_METHODS.map((pm) => (
                  <option key={pm.value} value={pm.value}>
                    {pm.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {selectedPkgObj && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-slate-700">
                <span className="font-bold text-slate-900">{selectedPkgObj.name}</span>
                {selectedPkgObj.description ? ` — ${selectedPkgObj.description}` : ''}
              </div>
              <div className="font-mono font-bold text-slate-900 whitespace-nowrap">
                {formatCurrencyPKR(selectedPkgObj.price)}/month *
              </div>
            </div>
          )}
          <p className="text-[11px] text-slate-500">
            * One-Time Charges (OTC) and installation fees apply accordingly based on location and tier.
          </p>
        </section>

        {/* Step 4: Document Uploads */}
        <section className="space-y-4">
          <h3 className="font-display text-lg font-bold text-slate-900 border-l-4 border-amber-500 pl-3 flex items-center gap-2">
            <Upload className="w-5 h-5 text-slate-800" />
            Step 4: Document Uploads
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* CNIC Front */}
            <div
              onClick={() => frontRef.current?.click()}
              className="border-2 border-dashed border-slate-300 hover:border-amber-500 rounded-xl p-5 text-center cursor-pointer transition-colors bg-slate-50 flex flex-col items-center justify-center min-h-[190px]"
            >
              <input
                ref={frontRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                aria-label="Upload CNIC Front"
                onChange={(e) => handleFilePick('front', e.target.files?.[0])}
              />
              {form.cnicFrontDataUrl ? (
                <div className="space-y-2 w-full">
                  <img
                    src={form.cnicFrontDataUrl}
                    alt="CNIC Front Preview"
                    className="max-h-36 mx-auto rounded-lg border border-slate-200 object-contain"
                  />
                  <div className="text-xs font-medium text-emerald-700 truncate">
                    {frontFileName || 'CNIC Front uploaded'} (click to replace)
                  </div>
                </div>
              ) : (
                <>
                  <Upload className="w-8 h-8 text-amber-600 mb-2" />
                  <div className="font-display text-sm font-bold text-slate-900">
                    CNIC Front <span className="text-red-600">*</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Upload front side of your CNIC (JPG, PNG, WebP)
                  </p>
                </>
              )}
            </div>

            {/* CNIC Back */}
            <div
              onClick={() => backRef.current?.click()}
              className="border-2 border-dashed border-slate-300 hover:border-amber-500 rounded-xl p-5 text-center cursor-pointer transition-colors bg-slate-50 flex flex-col items-center justify-center min-h-[190px]"
            >
              <input
                ref={backRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                aria-label="Upload CNIC Back"
                onChange={(e) => handleFilePick('back', e.target.files?.[0])}
              />
              {form.cnicBackDataUrl ? (
                <div className="space-y-2 w-full">
                  <img
                    src={form.cnicBackDataUrl}
                    alt="CNIC Back Preview"
                    className="max-h-36 mx-auto rounded-lg border border-slate-200 object-contain"
                  />
                  <div className="text-xs font-medium text-emerald-700 truncate">
                    {backFileName || 'CNIC Back uploaded'} (click to replace)
                  </div>
                </div>
              ) : (
                <>
                  <Upload className="w-8 h-8 text-amber-600 mb-2" />
                  <div className="font-display text-sm font-bold text-slate-900">
                    CNIC Back <span className="text-red-600">*</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Upload back side of your CNIC (JPG, PNG, WebP)
                  </p>
                </>
              )}
            </div>
          </div>
        </section>

        {errorMsg && (
          <div className="p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
            {errorMsg}
          </div>
        )}

        <div className="pt-5 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <label className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              required
              checked={form.termsAgreed}
              onChange={(e) => setForm({ ...form, termsAgreed: e.target.checked })}
              className="mt-0.5 w-4 h-4 accent-slate-900 shrink-0"
            />
            <span>
              I agree to the{' '}
              <a
                href="/terms"
                onClick={(e) => {
                  if (onNavigateTerms) {
                    e.preventDefault();
                    onNavigateTerms();
                  }
                }}
                className="font-semibold text-slate-900 underline hover:text-amber-700"
              >
                Terms &amp; Conditions
              </a>
              .
            </span>
          </label>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center justify-center gap-2 px-7 py-3 text-sm font-bold text-slate-950 bg-amber-400 rounded-lg hover:bg-amber-300 disabled:opacity-50 transition-colors cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" />
            {submitting ? 'Submitting Application...' : 'Submit Application'}
          </button>
        </div>
      </form>
    </div>
  );
};
