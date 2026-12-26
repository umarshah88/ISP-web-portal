import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Lock,
  Save,
  Send,
  Trash2,
  Upload,
  User as UserIcon,
  UserCheck,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { getMissingCustomerProfileFields, isCustomerProfileComplete } from '../shared/customerProfile';
import { formatCurrencyPKR } from '../shared/ispRules';
import {
  NCR_PAYMENT_METHODS,
  NCR_PROVINCES,
  NCR_SERVICE_TYPES,
  normalizeDigits,
} from '../shared/ncr';
import type {
  Branch,
  Customer,
  NcrPaymentMethod,
  NcrServiceType,
  Package,
} from '../shared/types';
import { compressImageToDataUrl } from './NcrApplicationForm';

interface CustomerProfileGateProps {
  customer: Customer;
  branches: Branch[];
  packages: Package[];
  onRefresh: () => Promise<void>;
}

const inputCls =
  'w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 text-slate-900';
const labelCls = 'block text-[11px] font-semibold text-slate-700 mb-1';

export const CustomerProfileGate: React.FC<CustomerProfileGateProps> = ({
  customer,
  branches,
  packages,
  onRefresh,
}) => {
  const missingFields = getMissingCustomerProfileFields(customer);
  const profileComplete = isCustomerProfileComplete(customer);

  const [form, setForm] = useState({
    name: customer.name || '',
    fatherName: customer.fatherName || '',
    cnic: normalizeDigits(customer.cnic || ''),
    phone: normalizeDigits(customer.phone || ''),
    province: customer.province || 'Punjab',
    city: customer.city || '',
    postalCode: customer.postalCode || '',
    address: customer.address || '',
    branchId: String(customer.branchId || branches[0]?.id || 1),
    avatarDataUrl: customer.avatarDataUrl || '',
    cnicFrontDataUrl: customer.cnicFrontDataUrl || '',
    cnicBackDataUrl: customer.cnicBackDataUrl || '',
  });

  useEffect(() => {
    setForm({
      name: customer.name || '',
      fatherName: customer.fatherName || '',
      cnic: normalizeDigits(customer.cnic || ''),
      phone: normalizeDigits(customer.phone || ''),
      province: customer.province || 'Punjab',
      city: customer.city || '',
      postalCode: customer.postalCode || '',
      address: customer.address || '',
      branchId: String(customer.branchId || branches[0]?.id || 1),
      avatarDataUrl: customer.avatarDataUrl || '',
      cnicFrontDataUrl: customer.cnicFrontDataUrl || '',
      cnicBackDataUrl: customer.cnicBackDataUrl || '',
    });
  }, [customer, branches]);

  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Connection Request state (strictly unlocked only when profileComplete === true)
  const [packageId, setPackageId] = useState(String(customer.packageId || packages[0]?.id || 1));
  const [paymentMethod, setPaymentMethod] = useState<NcrPaymentMethod>('cash');
  const [serviceType, setServiceType] = useState<NcrServiceType>('residential');
  const [cnicFrontDataUrl, setCnicFrontDataUrl] = useState('');
  const [cnicBackDataUrl, setCnicBackDataUrl] = useState('');
  const [frontName, setFrontName] = useState('');
  const [backName, setBackName] = useState('');
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [submittingNcr, setSubmittingNcr] = useState(false);
  const [ncrNotice, setNcrNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleProfileImage = async (
    file: File | undefined,
    field: 'avatarDataUrl' | 'cnicFrontDataUrl' | 'cnicBackDataUrl'
  ) => {
    if (!file) return;
    setProfileNotice(null);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setForm((p) => ({ ...p, [field]: dataUrl }));
    } catch (err) {
      setProfileNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Image upload failed.',
      });
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileNotice(null);
    try {
      await apiRequest('/api/customer/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          ...form,
          branchId: Number(form.branchId),
        }),
      });
      await onRefresh();
      setProfileNotice({
        type: 'ok',
        text: 'Profile saved and verified. You can now generate a new connection request below.',
      });
    } catch (err) {
      setProfileNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save profile.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleFile = async (file: File | undefined, side: 'front' | 'back') => {
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file);
      if (side === 'front') {
        setCnicFrontDataUrl(dataUrl);
        setFrontName(file.name);
      } else {
        setCnicBackDataUrl(dataUrl);
        setBackName(file.name);
      }
      setNcrNotice(null);
    } catch (err) {
      setNcrNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Image upload failed.',
      });
    }
  };

  const handleGenerateNcr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileComplete) {
      setNcrNotice({
        type: 'err',
        text: 'Complete and save all required profile fields before generating a connection request.',
      });
      return;
    }
    setSubmittingNcr(true);
    setNcrNotice(null);
    try {
      const res = await apiRequest<{ ncrRequest: { referenceNumber: string } }>(
        '/api/customer/connection-request',
        {
          method: 'POST',
          body: JSON.stringify({
            packageId: Number(packageId),
            paymentMethod,
            serviceType,
            cnicFrontDataUrl,
            cnicBackDataUrl,
            termsAgreed,
          }),
        }
      );
      setNcrNotice({
        type: 'ok',
        text: `Connection request generated! Reference: ${res.ncrRequest.referenceNumber}. Our branch team will review and assign installation.`,
      });
      setCnicFrontDataUrl('');
      setCnicBackDataUrl('');
      setFrontName('');
      setBackName('');
      setTermsAgreed(false);
      await onRefresh();
    } catch (err) {
      setNcrNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to generate connection request.',
      });
    } finally {
      setSubmittingNcr(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Profile Completion Card */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div
          className={`px-5 sm:px-6 py-4 border-b flex flex-wrap items-center justify-between gap-3 ${
            profileComplete
              ? 'bg-emerald-50/70 border-emerald-200'
              : 'bg-amber-50 border-amber-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {profileComplete ? (
              <UserCheck className="w-5 h-5 text-emerald-700 shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-amber-700 shrink-0" />
            )}
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                {profileComplete
                  ? 'Subscriber Profile Complete'
                  : 'Complete Your Profile to Unlock New Connection Requests'}
              </h2>
              <p className="text-xs text-slate-600">
                {profileComplete
                  ? 'All required subscriber details are saved and verified for connection requests.'
                  : `Missing ${missingFields.length} required field${missingFields.length === 1 ? '' : 's'}: ${missingFields.map((m) => m.label).join(', ')}.`}
              </p>
            </div>
          </div>
          {customer.authProvider === 'google' && (
            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-white border border-slate-200 text-slate-700">
              Signed in with Google
            </span>
          )}
        </div>

        <form onSubmit={handleSaveProfile} className="p-5 sm:p-6 space-y-4">
          {/* Profile Photo & KYC CNIC Uploads */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pb-4 border-b border-slate-100">
            <div className="md:col-span-4 flex items-center gap-3.5 bg-slate-50 border border-slate-200 rounded-lg p-3">
              <div className="w-14 h-14 rounded-full bg-white border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                {form.avatarDataUrl ? (
                  <img
                    src={form.avatarDataUrl}
                    alt={form.name || 'Profile'}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <UserIcon className="w-6 h-6 text-slate-400" />
                )}
              </div>
              <div className="min-w-0 space-y-1">
                <div className="text-xs font-semibold text-slate-800">Profile Picture</div>
                <div className="flex flex-wrap gap-1.5">
                  <label className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer">
                    <Camera className="w-3 h-3" /> Upload
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => handleProfileImage(e.target.files?.[0], 'avatarDataUrl')}
                    />
                  </label>
                  {form.avatarDataUrl && (
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, avatarDataUrl: '' }))}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="md:col-span-4 bg-slate-50 border border-slate-200 rounded-lg p-3 flex items-center gap-3">
              {form.cnicFrontDataUrl ? (
                <img
                  src={form.cnicFrontDataUrl}
                  alt="CNIC Front"
                  className="w-16 h-11 object-cover rounded border border-slate-300 shrink-0"
                />
              ) : (
                <div className="w-16 h-11 rounded border border-dashed border-slate-300 bg-white flex items-center justify-center text-[10px] text-slate-400 shrink-0">
                  Front
                </div>
              )}
              <div className="min-w-0 space-y-1">
                <div className="text-xs font-semibold text-slate-800">CNIC Front</div>
                <div className="flex flex-wrap gap-1.5">
                  <label className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer">
                    <Upload className="w-3 h-3" /> {form.cnicFrontDataUrl ? 'Replace' : 'Upload'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => handleProfileImage(e.target.files?.[0], 'cnicFrontDataUrl')}
                    />
                  </label>
                  {form.cnicFrontDataUrl && (
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, cnicFrontDataUrl: '' }))}
                      className="inline-flex items-center px-2 py-1 text-[11px] text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="md:col-span-4 bg-slate-50 border border-slate-200 rounded-lg p-3 flex items-center gap-3">
              {form.cnicBackDataUrl ? (
                <img
                  src={form.cnicBackDataUrl}
                  alt="CNIC Back"
                  className="w-16 h-11 object-cover rounded border border-slate-300 shrink-0"
                />
              ) : (
                <div className="w-16 h-11 rounded border border-dashed border-slate-300 bg-white flex items-center justify-center text-[10px] text-slate-400 shrink-0">
                  Back
                </div>
              )}
              <div className="min-w-0 space-y-1">
                <div className="text-xs font-semibold text-slate-800">CNIC Back</div>
                <div className="flex flex-wrap gap-1.5">
                  <label className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer">
                    <Upload className="w-3 h-3" /> {form.cnicBackDataUrl ? 'Replace' : 'Upload'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => handleProfileImage(e.target.files?.[0], 'cnicBackDataUrl')}
                    />
                  </label>
                  {form.cnicBackDataUrl && (
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, cnicBackDataUrl: '' }))}
                      className="inline-flex items-center px-2 py-1 text-[11px] text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div>
              <label className={labelCls}>Full Name *</label>
              <input
                className={inputCls}
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                required
              />
            </div>
            <div>
              <label className={labelCls}>Father&apos;s Name *</label>
              <input
                className={inputCls}
                value={form.fatherName}
                onChange={(e) => setForm((p) => ({ ...p, fatherName: e.target.value }))}
                placeholder="Required for NCR"
                required
              />
            </div>
            <div>
              <label className={labelCls}>
                CNIC (13 digits, no dashes) *{' '}
                <span className="font-mono text-slate-500">{form.cnic.length}/13</span>
              </label>
              <input
                className={`${inputCls} font-mono`}
                maxLength={13}
                value={form.cnic}
                onChange={(e) =>
                  setForm((p) => ({ ...p, cnic: normalizeDigits(e.target.value).slice(0, 13) }))
                }
                placeholder="3840312345671"
                required
              />
            </div>
            <div>
              <label className={labelCls}>
                Mobile (11 digits) *{' '}
                <span className="font-mono text-slate-500">{form.phone.length}/11</span>
              </label>
              <input
                className={`${inputCls} font-mono`}
                maxLength={11}
                value={form.phone}
                onChange={(e) =>
                  setForm((p) => ({ ...p, phone: normalizeDigits(e.target.value).slice(0, 11) }))
                }
                placeholder="03001234567"
                required
              />
            </div>
            <div>
              <label className={labelCls}>Nearest Branch *</label>
              <select
                className={inputCls}
                value={form.branchId}
                onChange={(e) => setForm((p) => ({ ...p, branchId: e.target.value }))}
              >
                {branches.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.name} ({b.city})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Province *</label>
              <select
                className={inputCls}
                value={form.province}
                onChange={(e) => setForm((p) => ({ ...p, province: e.target.value }))}
              >
                {NCR_PROVINCES.map((prov) => (
                  <option key={prov} value={prov}>
                    {prov}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>City *</label>
              <input
                className={inputCls}
                value={form.city}
                onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
                placeholder="Enter your city"
                required
              />
            </div>
            <div>
              <label className={labelCls}>Postal Code</label>
              <input
                className={inputCls}
                value={form.postalCode}
                onChange={(e) => setForm((p) => ({ ...p, postalCode: e.target.value }))}
                placeholder="Optional"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-1">
              <label className={labelCls}>Complete Address *</label>
              <input
                className={inputCls}
                value={form.address}
                onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
                placeholder="House #, street, area"
                required
              />
            </div>
          </div>

          {profileNotice && (
            <div
              className={`p-3 rounded-lg text-xs border flex items-center gap-2 ${
                profileNotice.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {profileNotice.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{profileNotice.text}</span>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {savingProfile ? 'Saving Profile...' : 'Save Required Profile'}
            </button>
          </div>
        </form>
      </section>

      {/* Generate New Connection Request (Strictly Gated) */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Generate New Connection Request (NCR)
            </h2>
            <p className="text-xs text-slate-500">
              {profileComplete
                ? 'Choose your package, upload CNIC images, and submit directly into the branch queue.'
                : 'Locked until all required profile information above is completed and saved.'}
            </p>
          </div>
          {!profileComplete && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-md bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
              <Lock className="w-3 h-3" /> Profile Required
            </span>
          )}
        </div>

        <form onSubmit={handleGenerateNcr} className="p-5 sm:p-6 space-y-4">
          {!profileComplete ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5 text-xs text-slate-600 flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold text-slate-800">
                  Connection request generation is blocked until your profile is complete.
                </p>
                <p className="mt-1">
                  Save these required fields above first:{' '}
                  <strong>{missingFields.map((m) => m.label).join(', ')}</strong>.
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className={labelCls}>Package *</label>
                  <select
                    className={inputCls}
                    value={packageId}
                    onChange={(e) => setPackageId(e.target.value)}
                  >
                    {packages.map((p) => (
                      <option key={p.id} value={String(p.id)}>
                        {p.name} — {formatCurrencyPKR(p.price)}/mo
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Service Type *</label>
                  <select
                    className={inputCls}
                    value={serviceType}
                    onChange={(e) => setServiceType(e.target.value as NcrServiceType)}
                  >
                    {NCR_SERVICE_TYPES.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Payment Method *</label>
                  <select
                    className={inputCls}
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as NcrPaymentMethod)}
                  >
                    {NCR_PAYMENT_METHODS.map((pm) => (
                      <option key={pm.value} value={pm.value}>
                        {pm.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="flex flex-col items-center justify-center p-4 border-2 border-dashed border-slate-300 rounded-lg cursor-pointer hover:border-amber-400 bg-slate-50 text-center">
                  <Upload className="w-4 h-4 text-amber-600 mb-1" />
                  <span className="text-xs font-semibold text-slate-800">
                    {frontName || 'Upload CNIC Front *'}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => handleFile(e.target.files?.[0], 'front')}
                  />
                </label>
                <label className="flex flex-col items-center justify-center p-4 border-2 border-dashed border-slate-300 rounded-lg cursor-pointer hover:border-amber-400 bg-slate-50 text-center">
                  <Upload className="w-4 h-4 text-amber-600 mb-1" />
                  <span className="text-xs font-semibold text-slate-800">
                    {backName || 'Upload CNIC Back *'}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => handleFile(e.target.files?.[0], 'back')}
                  />
                </label>
              </div>

              {ncrNotice && (
                <div
                  className={`p-3 rounded-lg text-xs border flex items-center gap-2 ${
                    ncrNotice.type === 'ok'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-700'
                  }`}
                >
                  {ncrNotice.type === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{ncrNotice.text}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={termsAgreed}
                    onChange={(e) => setTermsAgreed(e.target.checked)}
                  />
                  I agree to the{' '}
                  <a href="/terms" target="_blank" rel="noopener noreferrer" className="underline font-semibold">
                    Terms &amp; Conditions
                  </a>
                  .
                </label>
                <button
                  type="submit"
                  disabled={submittingNcr || !profileComplete}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  {submittingNcr ? 'Submitting...' : 'Generate Connection Request'}
                </button>
              </div>
            </>
          )}
        </form>
      </section>
    </div>
  );
};
