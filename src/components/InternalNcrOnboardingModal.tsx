import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LocateFixed,
  MapPin,
  RefreshCw,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import {
  filterPackagesForBranch,
  generateRandomPrefixedUserId,
  isStaffRole,
} from '../shared/ispRules';
import type {
  Branch,
  ConnectionType,
  CoverageArea,
  NcrPaymentMethod,
  NcrServiceType,
  Package,
  UserRole,
} from '../shared/types';

interface InternalNcrOnboardingModalProps {
  activeRole: UserRole;
  activeBranchId: number | null;
  branches: Branch[];
  packages: Package[];
  coverageAreas: CoverageArea[];
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export const InternalNcrOnboardingModal: React.FC<InternalNcrOnboardingModalProps> = ({
  activeRole,
  activeBranchId,
  branches,
  packages,
  coverageAreas,
  onClose,
  onSuccess,
}) => {
  const isStaff = isStaffRole(activeRole);
  const initialBranchId = activeBranchId ?? branches[0]?.id ?? 1;
  const [branchId, setBranchId] = useState<number>(initialBranchId);
  const activeBranch = branches.find((b) => b.id === branchId) ?? branches[0];
  const prefix = activeBranch?.prefix || 'NGT';

  const { packages: branchPackages } = filterPackagesForBranch(packages, branchId, {
    includeGlobalFallback: true,
  });
  const branchAreas = coverageAreas.filter((a) => a.branchId === branchId);

  const [fullName, setFullName] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [cnic, setCnic] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [serviceType, setServiceType] = useState<NcrServiceType>('residential');
  const [city, setCity] = useState(activeBranch?.city || '');
  const [province, setProvince] = useState('Punjab');
  const [postalCode, setPostalCode] = useState('');
  const [address, setAddress] = useState('');
  const [areaId, setAreaId] = useState<string>('');
  const [packageId, setPackageId] = useState<number>(branchPackages[0]?.id ?? 0);
  const [connectionType, setConnectionType] = useState<ConnectionType>('PPPoE');
  const [paymentMethod, setPaymentMethod] = useState<NcrPaymentMethod>('cash');
  const [billingDay, setBillingDay] = useState('1');
  const [portalPassword, setPortalPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [customSuffix, setCustomSuffix] = useState('');
  const [activateNow, setActivateNow] = useState(false);
  const [staffRemarks, setStaffRemarks] = useState('');

  const [cnicFrontDataUrl, setCnicFrontDataUrl] = useState('');
  const [cnicBackDataUrl, setCnicBackDataUrl] = useState('');

  const [gpsLat, setGpsLat] = useState<string>('');
  const [gpsLng, setGpsLng] = useState<string>('');
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [gpsStatus, setGpsStatus] = useState<string>('');
  const [capturingGps, setCapturingGps] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (activeBranch?.city && !city) setCity(activeBranch.city);
  }, [activeBranch, city]);

  useEffect(() => {
    if (!branchPackages.some((p) => p.id === packageId) && branchPackages[0]) {
      setPackageId(branchPackages[0].id);
    }
  }, [branchPackages, packageId]);

  const handleCaptureGps = () => {
    if (!('geolocation' in navigator)) {
      setGpsStatus('GPS geolocation is not supported on this device/browser.');
      return;
    }
    setCapturingGps(true);
    setGpsStatus('Acquiring high-accuracy premises GPS coordinates...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        const acc = Math.round(pos.coords.accuracy || 0);
        setGpsLat(lat);
        setGpsLng(lng);
        setGpsAccuracy(acc);
        setGpsStatus(`GPS locked (±${acc}m accuracy)`);
        setCapturingGps(false);
      },
      (err) => {
        setGpsStatus(`GPS failed: ${err.message}. You can enter coordinates manually.`);
        setCapturingGps(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  // Auto-capture GPS for field staff when modal opens
  useEffect(() => {
    if (isStaff && !gpsLat && 'geolocation' in navigator) {
      handleCaptureGps();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleGenerateRandomId = () => {
    const generated = generateRandomPrefixedUserId(prefix, 8);
    const suffix = generated.slice(prefix.length + 1);
    setCustomSuffix(suffix);
  };

  const handleFileToDataUrl = (file: File | null, target: 'front' | 'back') => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('CNIC scans must be image files (PNG, JPG, WebP).');
      return;
    }
    if (file.size > 2_000_000) {
      setError('Each CNIC image must be under 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      if (target === 'front') setCnicFrontDataUrl(result);
      else setCnicBackDataUrl(result);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fullName.trim() || !email.trim() || !mobile.trim() || !address.trim()) {
      setError('Full name, email, mobile, and full premises address are required.');
      return;
    }
    if (portalPassword.trim().length < 8) {
      setError('Customer portal password must be at least 8 characters.');
      return;
    }
    setSubmitting(true);
    try {
      const selectedPkg = branchPackages.find((p) => p.id === Number(packageId));
      const fullCustomUserId = customSuffix.trim()
        ? `${prefix}-${customSuffix.trim()}`
        : undefined;
      const res = await apiRequest<{
        customer: { customerCode: string };
        ncrRequest: { referenceNumber: string; approvalState?: string };
      }>('/api/onboarding/ncr', {
        method: 'POST',
        body: JSON.stringify({
          branchId,
          fullName: fullName.trim(),
          fatherName: fatherName.trim() || 'N/A',
          cnic: cnic.trim() || 'Pending',
          mobile: mobile.trim(),
          email: email.trim(),
          serviceType,
          city: city.trim() || activeBranch?.city || 'Sargodha',
          province: province.trim() || 'Punjab',
          postalCode: postalCode.trim(),
          address: address.trim(),
          areaId: areaId ? Number(areaId) : null,
          packageId: Number(packageId) || null,
          packageName: selectedPkg?.name || 'Standard Plan',
          connectionType,
          paymentMethod,
          billingDay: Number(billingDay) || 1,
          portalPassword: portalPassword.trim(),
          customUserId: fullCustomUserId,
          activateNow: isStaff ? false : activateNow,
          staffRemarks: staffRemarks.trim(),
          cnicFrontDataUrl,
          cnicBackDataUrl,
          gpsLat: gpsLat.trim() !== '' ? Number(gpsLat) : null,
          gpsLng: gpsLng.trim() !== '' ? Number(gpsLng) : null,
          gpsAccuracyMeters: gpsAccuracy,
        }),
      });
      onSuccess(
        isStaff
          ? `NCR ${res.ncrRequest.referenceNumber} (${res.customer.customerCode}) submitted with GPS — awaiting manager approval.`
          : `Customer ${res.customer.customerCode} registered via NCR ${res.ncrRequest.referenceNumber} with portal login (${email.trim()}).`
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Onboarding failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-start justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-3xl my-6 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 bg-slate-950 text-white">
          <div>
            <h3 className="font-display text-lg font-bold">
              {isStaff ? 'Field Staff NCR Onboarding' : 'Register Customer (Full NCR Form)'}
            </h3>
            <p className="text-xs text-slate-300 mt-0.5">
              Complete NCR details, premises GPS coordinates, custom User ID & Customer Portal password.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {isStaff && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong>Manager Approval Required:</strong> Your onboarded customer and portal login stay{' '}
                <span className="font-mono">PENDING APPROVAL</span> until your Branch Manager approves the record.
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          {/* Branch & Prefixed Custom User ID */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Branch Office</label>
              <select
                value={branchId}
                disabled={activeRole !== 'super-admin'}
                onChange={(e) => setBranchId(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg disabled:bg-slate-100"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.prefix})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Custom User ID <span className="text-slate-400 font-normal">(prefix locked)</span>
              </label>
              <div className="flex items-center gap-1.5">
                <div className="flex flex-1 items-center border border-slate-300 rounded-lg bg-white overflow-hidden">
                  <span className="px-2.5 py-2 text-xs font-mono font-bold bg-slate-100 text-slate-700 border-r border-slate-200 shrink-0">
                    {prefix}-
                  </span>
                  <input
                    type="text"
                    value={customSuffix}
                    onChange={(e) => setCustomSuffix(e.target.value)}
                    placeholder="Auto or e.g. Ali_99@!"
                    className="w-full px-2.5 py-2 text-sm font-mono outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleGenerateRandomId}
                  title="Generate random alphanumeric + special character ID"
                  className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Random
                </button>
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Allowed: letters, numbers, and <span className="font-mono">. _ - @ # !</span> (leave blank for sequential).
              </p>
            </div>
          </div>

          {/* Applicant Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Applicant full name"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Father / Guardian Name</label>
              <input
                value={fatherName}
                onChange={(e) => setFatherName(e.target.value)}
                placeholder="Father's name"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">CNIC Number</label>
              <input
                value={cnic}
                onChange={(e) => setCnic(e.target.value)}
                placeholder="38403-1234567-1"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Mobile Number *</label>
              <input
                required
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                placeholder="0300-1234567"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address *</label>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="customer@example.com"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Service Type</label>
              <select
                value={serviceType}
                onChange={(e) => setServiceType(e.target.value as NcrServiceType)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="residential">Residential</option>
                <option value="commercial">Commercial</option>
                <option value="corporate">Corporate / DIA</option>
              </select>
            </div>
          </div>

          {/* Address & Area */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">City *</label>
              <input
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="City"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Province</label>
              <input
                value={province}
                onChange={(e) => setProvince(e.target.value)}
                placeholder="Punjab"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Postal Code</label>
              <input
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
                placeholder="40100"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Branch Coverage Area</label>
              <select
                value={areaId}
                onChange={(e) => setAreaId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Select Area (optional)</option>
                {branchAreas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.areaName} ({a.city})
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2 lg:col-span-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Full Installation Address *
              </label>
              <input
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="House / Street / Block / Sector / Landmark"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {/* Premises GPS Capture */}
          <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-blue-950">
                <MapPin className="w-4 h-4 text-blue-600" />
                Premises GPS Coordinates (Fast Manager Verification)
              </div>
              <button
                type="button"
                onClick={handleCaptureGps}
                disabled={capturingGps}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer disabled:opacity-60"
              >
                <LocateFixed className="w-3.5 h-3.5" />
                {capturingGps ? 'Locating...' : 'Capture Mobile GPS'}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={gpsLat}
                onChange={(e) => setGpsLat(e.target.value)}
                placeholder="Latitude (e.g. 32.083600)"
                className="px-3 py-1.5 text-xs font-mono bg-white border border-blue-200 rounded-lg"
              />
              <input
                type="text"
                value={gpsLng}
                onChange={(e) => setGpsLng(e.target.value)}
                placeholder="Longitude (e.g. 72.671100)"
                className="px-3 py-1.5 text-xs font-mono bg-white border border-blue-200 rounded-lg"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-blue-800">
              <span>{gpsStatus || 'Tap "Capture Mobile GPS" while standing at the customer premises.'}</span>
              {gpsLat && gpsLng && (
                <a
                  href={`https://www.google.com/maps?q=${encodeURIComponent(`${gpsLat},${gpsLng}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold underline hover:text-blue-950"
                >
                  Open Pin in Google Maps →
                </a>
              )}
            </div>
          </div>

          {/* Package & Billing */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Internet Package *</label>
              <select
                value={packageId}
                onChange={(e) => setPackageId(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {branchPackages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {p.speedMbps} Mbps (PKR {p.price.toLocaleString('en-US')})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Connection Type</label>
              <select
                value={connectionType}
                onChange={(e) => setConnectionType(e.target.value as ConnectionType)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="PPPoE">PPPoE</option>
                <option value="Hotspot">Hotspot</option>
                <option value="Static">Static IP</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Mode</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as NcrPaymentMethod)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="cash">Cash</option>
                <option value="easypaisa">EasyPaisa</option>
                <option value="jazzcash">JazzCash</option>
                <option value="bank">Bank Transfer</option>
              </select>
            </div>
          </div>

          {/* Customer Portal Credentials (same email ID) */}
          <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-950">
              <KeyRound className="w-4 h-4 text-emerald-700" />
              Customer Portal Login Credentials
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Portal Login Email (synced from above)
                </label>
                <input
                  readOnly
                  value={email || '(enter email above)'}
                  className="w-full px-3 py-2 text-sm font-mono bg-white/80 text-slate-600 border border-emerald-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Customer Portal Password * (min 8 chars)
                </label>
                <div className="relative">
                  <input
                    required
                    minLength={8}
                    type={showPassword ? 'text' : 'password'}
                    value={portalPassword}
                    onChange={(e) => setPortalPassword(e.target.value)}
                    placeholder="Set password for /portal login"
                    className="w-full px-3 py-2 pr-9 text-sm bg-white border border-emerald-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-2.5 top-2.5 text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>
            {!isStaff && (
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={activateNow}
                  onChange={(e) => setActivateNow(e.target.checked)}
                />
                Activate connection immediately (skip "In Process" installation phase)
              </label>
            )}
          </div>

          {/* Optional CNIC Scans */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="flex items-center justify-between gap-2 p-3 border border-dashed border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer text-xs">
              <span className="inline-flex items-center gap-2 text-slate-700 font-medium">
                <Upload className="w-4 h-4 text-slate-500" />
                {cnicFrontDataUrl ? 'CNIC Front Attached ✓' : 'Upload CNIC Front (optional)'}
              </span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleFileToDataUrl(e.target.files?.[0] ?? null, 'front')}
              />
              {cnicFrontDataUrl && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
            </label>
            <label className="flex items-center justify-between gap-2 p-3 border border-dashed border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer text-xs">
              <span className="inline-flex items-center gap-2 text-slate-700 font-medium">
                <Upload className="w-4 h-4 text-slate-500" />
                {cnicBackDataUrl ? 'CNIC Back Attached ✓' : 'Upload CNIC Back (optional)'}
              </span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleFileToDataUrl(e.target.files?.[0] ?? null, 'back')}
              />
              {cnicBackDataUrl && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Billing Day (1–28)</label>
              <input
                type="number"
                min={1}
                max={28}
                value={billingDay}
                onChange={(e) => setBillingDay(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Staff / Survey Remarks</label>
              <input
                value={staffRemarks}
                onChange={(e) => setStaffRemarks(e.target.value)}
                placeholder="FAT pole #, optical power, landmark notes..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 text-xs font-bold text-white bg-slate-950 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-60"
            >
              {submitting
                ? 'Saving NCR...'
                : isStaff
                  ? 'Submit NCR for Manager Approval'
                  : 'Register Customer & Create Portal Login'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
