import React, { useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Edit3,
  Plus,
  Router,
  Server,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { buildVendorNasSnippet, getDefaultPortsForVendor } from '../shared/ispRules';
import type {
  Branch,
  NasRateLimitMode,
  NasVendor,
  RadiusNasDevice,
  User,
} from '../shared/types';

interface NasFormState {
  id?: number;
  branchId: number;
  name: string;
  vendor: NasVendor;
  model: string;
  nasIp: string;
  authPort: number;
  acctPort: number;
  coaPort: number;
  rateLimitMode: NasRateLimitMode;
  radiusSecret: string;
  autoAuthEnabled: boolean;
  autoRechargeEnabled: boolean;
  disconnectOnSuspend: boolean;
  isActive: boolean;
}

interface NasDiagnosticResult {
  ok: boolean;
  nasId: number;
  name: string;
  vendor: NasVendor;
  nasIp: string;
  authPort: number;
  coaPort: number;
  attributeSummary: string;
  authStatus: string;
  coaStatus: string;
  testedAt: string;
}

export const RadiusNasTab: React.FC<{
  activeUser: User;
  branches: Branch[];
  radiusNasDevices: RadiusNasDevice[];
  onRefresh: () => Promise<void>;
}> = ({ activeUser, branches, radiusNasDevices, onRefresh }) => {
  const defaultBranchId = activeUser.branchId ?? branches[0]?.id ?? 1;

  const createInitialForm = (vendor: NasVendor = 'mikrotik'): NasFormState => {
    const defaults = getDefaultPortsForVendor(vendor);
    return {
      branchId: defaultBranchId,
      name: '',
      vendor,
      model: vendor === 'mikrotik' ? 'CCR2116-12G-4S+' : 'ASR 1001-X',
      nasIp: '',
      authPort: defaults.authPort,
      acctPort: defaults.acctPort,
      coaPort: defaults.coaPort,
      rateLimitMode: defaults.rateLimitMode,
      radiusSecret: '',
      autoAuthEnabled: true,
      autoRechargeEnabled: true,
      disconnectOnSuspend: true,
      isActive: true,
    };
  };

  const [vendorFilter, setVendorFilter] = useState<'all' | NasVendor>('all');
  const [branchFilter, setBranchFilter] = useState<number | 'all'>('all');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<NasFormState>(() => createInitialForm('mikrotik'));
  const [busyId, setBusyId] = useState<number | 'form' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [diagnostic, setDiagnostic] = useState<NasDiagnosticResult | null>(null);
  const [snippetNas, setSnippetNas] = useState<RadiusNasDevice | null>(null);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const visibleDevices = useMemo(() => {
    return radiusNasDevices.filter((nas) => {
      if (vendorFilter !== 'all' && nas.vendor !== vendorFilter) return false;
      if (branchFilter !== 'all' && nas.branchId !== branchFilter) return false;
      return true;
    });
  }, [radiusNasDevices, vendorFilter, branchFilter]);

  const metrics = useMemo(() => {
    const active = radiusNasDevices.filter((d) => d.isActive);
    return {
      total: radiusNasDevices.length,
      autoAuth: active.filter((d) => d.autoAuthEnabled).length,
      autoRecharge: active.filter((d) => d.autoRechargeEnabled).length,
      mikrotik: radiusNasDevices.filter((d) => d.vendor === 'mikrotik').length,
      cisco: radiusNasDevices.filter((d) => d.vendor === 'cisco').length,
    };
  }, [radiusNasDevices]);

  const handleVendorSwitch = (vendor: NasVendor) => {
    const defaults = getDefaultPortsForVendor(vendor);
    setForm((prev) => ({
      ...prev,
      vendor,
      model:
        prev.id ||
        (prev.model &&
          prev.model !== 'CCR2116-12G-4S+' &&
          prev.model !== 'ASR 1001-X')
          ? prev.model
          : vendor === 'mikrotik'
            ? 'CCR2116-12G-4S+'
            : 'ASR 1001-X',
      authPort: defaults.authPort,
      acctPort: defaults.acctPort,
      coaPort: defaults.coaPort,
      rateLimitMode: defaults.rateLimitMode,
    }));
  };

  const openCreateForm = () => {
    setErrorMsg(null);
    setForm(createInitialForm('mikrotik'));
    setShowForm(true);
  };

  const openEditForm = (nas: RadiusNasDevice) => {
    setErrorMsg(null);
    setForm({
      id: nas.id,
      branchId: nas.branchId,
      name: nas.name,
      vendor: nas.vendor,
      model: nas.model,
      nasIp: nas.nasIp,
      authPort: nas.authPort,
      acctPort: nas.acctPort,
      coaPort: nas.coaPort,
      rateLimitMode: nas.rateLimitMode,
      radiusSecret: '',
      autoAuthEnabled: nas.autoAuthEnabled,
      autoRechargeEnabled: nas.autoRechargeEnabled,
      disconnectOnSuspend: nas.disconnectOnSuspend,
      isActive: nas.isActive,
    });
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyId('form');
    try {
      const payload = {
        branchId: form.branchId,
        name: form.name,
        vendor: form.vendor,
        model: form.model,
        nasIp: form.nasIp,
        authPort: Number(form.authPort),
        acctPort: Number(form.acctPort),
        coaPort: Number(form.coaPort),
        rateLimitMode: form.rateLimitMode,
        radiusSecret: form.radiusSecret.trim() || undefined,
        autoAuthEnabled: form.autoAuthEnabled,
        autoRechargeEnabled: form.autoRechargeEnabled,
        disconnectOnSuspend: form.disconnectOnSuspend,
        isActive: form.isActive,
      };
      if (form.id) {
        const updated = await apiRequest<RadiusNasDevice>(`/api/radius-nas/${form.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setStatusMsg(`Updated ${updated.vendor.toUpperCase()} NAS router "${updated.name}" (${updated.nasIp}).`);
      } else {
        const created = await apiRequest<RadiusNasDevice>('/api/radius-nas', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setStatusMsg(`Registered ${created.vendor.toUpperCase()} NAS router "${created.name}" (${created.nasIp}).`);
      }
      setShowForm(false);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save RADIUS NAS configuration.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleFlag = async (
    nas: RadiusNasDevice,
    field: 'autoAuthEnabled' | 'autoRechargeEnabled' | 'isActive'
  ) => {
    setErrorMsg(null);
    setBusyId(nas.id);
    try {
      await apiRequest(`/api/radius-nas/${nas.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ [field]: !nas[field] }),
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update NAS flag.');
    } finally {
      setBusyId(null);
    }
  };

  const handleTestNas = async (nas: RadiusNasDevice) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyId(nas.id);
    try {
      const res = await apiRequest<NasDiagnosticResult>(`/api/radius-nas/${nas.id}/test`, {
        method: 'POST',
      });
      setDiagnostic(res);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'NAS Auth & CoA diagnostic failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteNas = async (nas: RadiusNasDevice) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyId(nas.id);
    try {
      await apiRequest(`/api/radius-nas/${nas.id}`, { method: 'DELETE' });
      if (snippetNas?.id === nas.id) setSnippetNas(null);
      if (diagnostic?.nasId === nas.id) setDiagnostic(null);
      setStatusMsg(`Removed NAS router "${nas.name}" (${nas.nasIp}).`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to remove NAS router.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCopySnippet = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSnippet(true);
      window.setTimeout(() => setCopiedSnippet(false), 1800);
    } catch {
      setCopiedSnippet(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Compact Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Configured NAS Routers</div>
          <div className="mt-1 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {metrics.total}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {metrics.mikrotik} MikroTik · {metrics.cisco} Cisco
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Auto-Auth Active</div>
          <div className="mt-1 font-display text-2xl font-semibold text-emerald-700 tabular-nums">
            {metrics.autoAuth}
          </div>
          <div className="mt-1 text-xs text-slate-500">PPPoE &amp; Hotspot Access-Accept</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Auto-Recharge CoA Ready</div>
          <div className="mt-1 font-display text-2xl font-semibold text-blue-700 tabular-nums">
            {metrics.autoRecharge}
          </div>
          <div className="mt-1 text-xs text-slate-500">Instant expiry &amp; rate-limit push</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Default CoA Ports</div>
          <div className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">
            3799 / 1700
          </div>
          <div className="mt-1 text-xs text-slate-500">MikroTik 3799 · Cisco 1700</div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-800 flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-xs font-medium text-rose-700 hover:text-rose-900 cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {statusMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-800 flex items-center justify-between gap-3">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="text-xs font-medium text-emerald-700 hover:text-emerald-900 cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {diagnostic && (
        <div className="p-4 bg-slate-900 text-slate-100 rounded-xl border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
              <Activity className="w-4 h-4 shrink-0" />
              <span>RADIUS Auth &amp; CoA Diagnostic Passed · {diagnostic.name}</span>
            </div>
            <div className="text-xs text-slate-300 font-mono tabular-nums">
              {diagnostic.vendor.toUpperCase()} {diagnostic.nasIp} · Auth:{diagnostic.authPort}{' '}
              ({diagnostic.authStatus}) · CoA:{diagnostic.coaPort} ({diagnostic.coaStatus}) ·{' '}
              {diagnostic.attributeSummary}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDiagnostic(null)}
            className="text-xs text-slate-400 hover:text-white cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
          >
            Close Result
          </button>
        </div>
      )}

      {/* Header + Filter Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 flex items-center gap-2">
              <Router className="w-4 h-4 text-blue-700 shrink-0" />
              RADIUS NAS Routers (MikroTik RouterOS &amp; Cisco IOS)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Configure branch BRAS/BNG NAS clients for automatic subscriber authentication,
              invoice auto-recharge CoA updates, and suspend disconnects.
            </p>
          </div>
          <div className="flex flex-wrap lg:flex-nowrap items-center gap-2.5 shrink-0">
            <select
              aria-label="Filter NAS by Vendor"
              value={vendorFilter}
              onChange={(e) => setVendorFilter(e.target.value as 'all' | NasVendor)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
            >
              <option value="all">All Vendors</option>
              <option value="mikrotik">MikroTik RouterOS</option>
              <option value="cisco">Cisco IOS / ASR</option>
            </select>
            {activeUser.role === 'super-admin' && (
              <select
                aria-label="Filter NAS by Branch"
                value={branchFilter}
                onChange={(e) =>
                  setBranchFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
                }
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
              >
                <option value="all">All Branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.prefix})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={openCreateForm}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Register NAS Router
            </button>
          </div>
        </div>

        {/* Create / Edit NAS Router Form */}
        {showForm && (
          <form
            onSubmit={handleSubmit}
            className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-slate-700" />
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  {form.id ? 'Edit RADIUS NAS Router' : 'Register MikroTik or Cisco NAS Router'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="text-slate-500 hover:text-slate-800 cursor-pointer p-1"
                aria-label="Close NAS Form"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Router Vendor
                </label>
                <select
                  aria-label="Router Vendor"
                  value={form.vendor}
                  onChange={(e) => handleVendorSwitch(e.target.value as NasVendor)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="mikrotik">MikroTik RouterOS</option>
                  <option value="cisco">Cisco IOS / IOS-XE / ASR</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Assigned Branch
                </label>
                <select
                  aria-label="Assigned Branch"
                  disabled={activeUser.role !== 'super-admin'}
                  value={form.branchId}
                  onChange={(e) => setForm({ ...form, branchId: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.prefix})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Router Name
                </label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Regional Core CCR"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Hardware Model
                </label>
                <input
                  value={form.model}
                  onChange={(e) => setForm({ ...form, model: e.target.value })}
                  placeholder={form.vendor === 'mikrotik' ? 'CCR2116-12G-4S+' : 'ASR 1001-X'}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  NAS IP Address (IPv4)
                </label>
                <input
                  required
                  value={form.nasIp}
                  onChange={(e) => setForm({ ...form, nasIp: e.target.value })}
                  placeholder="10.20.0.5"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Auth / Acct / CoA Ports
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  <input
                    required
                    type="number"
                    min={1}
                    max={65535}
                    aria-label="Auth Port"
                    value={form.authPort}
                    onChange={(e) => setForm({ ...form, authPort: Number(e.target.value) })}
                    className="w-full px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
                  />
                  <input
                    required
                    type="number"
                    min={1}
                    max={65535}
                    aria-label="Accounting Port"
                    value={form.acctPort}
                    onChange={(e) => setForm({ ...form, acctPort: Number(e.target.value) })}
                    className="w-full px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
                  />
                  <input
                    required
                    type="number"
                    min={1}
                    max={65535}
                    aria-label="CoA Port"
                    value={form.coaPort}
                    onChange={(e) => setForm({ ...form, coaPort: Number(e.target.value) })}
                    className="w-full px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Rate-Limit Attribute Mode
                </label>
                <select
                  aria-label="Rate-Limit Attribute Mode"
                  value={form.rateLimitMode}
                  onChange={(e) =>
                    setForm({ ...form, rateLimitMode: e.target.value as NasRateLimitMode })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="mikrotik_rate_limit">Mikrotik-Rate-Limit</option>
                  <option value="cisco_avpair">Cisco-AVPair (QoS Policy)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {form.id ? 'Rotate Shared Secret (Optional)' : 'RADIUS Shared Secret'}
                </label>
                <input
                  type="password"
                  required={!form.id}
                  minLength={form.id ? undefined : 8}
                  value={form.radiusSecret}
                  onChange={(e) => setForm({ ...form, radiusSecret: e.target.value })}
                  placeholder={form.id ? 'Leave blank to keep existing' : 'Min 8 characters'}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 text-xs text-slate-700">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.autoAuthEnabled}
                  onChange={(e) => setForm({ ...form, autoAuthEnabled: e.target.checked })}
                  className="rounded border-slate-300 text-blue-700"
                />
                <span>Automatic Authentication (PPPoE / Hotspot)</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.autoRechargeEnabled}
                  onChange={(e) => setForm({ ...form, autoRechargeEnabled: e.target.checked })}
                  className="rounded border-slate-300 text-blue-700"
                />
                <span>Auto-Recharge CoA on Invoice Payment</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.disconnectOnSuspend}
                  onChange={(e) => setForm({ ...form, disconnectOnSuspend: e.target.checked })}
                  className="rounded border-slate-300 text-blue-700"
                />
                <span>PoD Disconnect on Account Suspend</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  className="rounded border-slate-300 text-blue-700"
                />
                <span>Router Active</span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === 'form'}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                {busyId === 'form'
                  ? 'Saving...'
                  : form.id
                    ? 'Save NAS Changes'
                    : 'Add NAS Router'}
              </button>
            </div>
          </form>
        )}

        {/* NAS Routers Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-3">Router &amp; Branch</th>
                <th className="py-2.5 px-3">Vendor &amp; Rate Mode</th>
                <th className="py-2.5 px-3">NAS IP &amp; Ports</th>
                <th className="py-2.5 px-3">Automation Controls</th>
                <th className="py-2.5 px-3">Secret</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleDevices.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-slate-500">
                    No MikroTik or Cisco NAS routers match this filter. Click &ldquo;Register NAS
                    Router&rdquo; to add one.
                  </td>
                </tr>
              ) : (
                visibleDevices.map((nas) => {
                  const branch = branches.find((b) => b.id === nas.branchId);
                  const isBusy = busyId === nas.id;
                  return (
                    <tr key={nas.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-900">{nas.name}</div>
                        <div className="text-xs text-slate-500">
                          {nas.model || 'Standard NAS'} · {branch?.name ?? 'Branch'} (
                          {branch?.prefix ?? 'NGT'})
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-800">
                          {nas.vendor === 'mikrotik' ? 'MikroTik RouterOS' : 'Cisco IOS / ASR'}
                        </div>
                        <div className="text-xs font-mono text-slate-500">
                          {nas.rateLimitMode === 'cisco_avpair'
                            ? 'Cisco-AVPair'
                            : 'Mikrotik-Rate-Limit'}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                          {nas.nasIp}
                        </div>
                        <div className="text-xs font-mono text-slate-500 tabular-nums">
                          Auth {nas.authPort} · Acct {nas.acctPort} · CoA {nas.coaPort}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleFlag(nas, 'autoAuthEnabled')}
                            className={`px-2 py-1 rounded border text-xs font-medium cursor-pointer whitespace-nowrap ${
                              nas.autoAuthEnabled
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : 'bg-white border-slate-200 text-slate-500'
                            }`}
                          >
                            Auth {nas.autoAuthEnabled ? 'ON' : 'OFF'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleFlag(nas, 'autoRechargeEnabled')}
                            className={`px-2 py-1 rounded border text-xs font-medium cursor-pointer whitespace-nowrap ${
                              nas.autoRechargeEnabled
                                ? 'bg-blue-50 border-blue-200 text-blue-800'
                                : 'bg-white border-slate-200 text-slate-500'
                            }`}
                          >
                            Auto-Recharge {nas.autoRechargeEnabled ? 'ON' : 'OFF'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleFlag(nas, 'isActive')}
                            className={`text-xs font-semibold cursor-pointer whitespace-nowrap ${
                              nas.isActive ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {nas.isActive ? 'ACTIVE' : 'PAUSED'}
                          </button>
                        </div>
                        {nas.lastCoaAt && (
                          <div className="mt-1 text-[11px] font-mono text-slate-400 tabular-nums whitespace-nowrap">
                            Last CoA: {nas.lastCoaAt.slice(0, 16).replace('T', ' ')}Z
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-600">
                        {nas.radiusSecretPreview || '••••'}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleTestNas(nas)}
                            className="px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Test Auth &amp; CoA
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCopiedSnippet(false);
                              setSnippetNas(snippetNas?.id === nas.id ? null : nas);
                            }}
                            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                          >
                            <Terminal className="w-3.5 h-3.5" />
                            CLI Setup
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditForm(nas)}
                            aria-label={`Edit ${nas.name}`}
                            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDeleteNas(nas)}
                            aria-label={`Remove ${nas.name}`}
                            className="p-1.5 text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Vendor CLI & FreeRADIUS Provisioning Snippet Panel */}
      {snippetNas && (
        <div className="bg-slate-950 text-slate-100 border border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                {snippetNas.vendor === 'mikrotik'
                  ? 'MikroTik RouterOS CLI & FreeRADIUS clients.conf'
                  : 'Cisco IOS AAA / CoA CLI & FreeRADIUS clients.conf'}{' '}
                — {snippetNas.name}
              </h3>
              <p className="text-xs text-slate-400">
                Replace <code className="text-amber-300">&lt;RADIUS_SHARED_SECRET&gt;</code> with
                the secret stored for {snippetNas.nasIp} before pasting on the router.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleCopySnippet(buildVendorNasSnippet(snippetNas))}
                className="px-3 py-1.5 text-xs font-medium text-slate-900 bg-white hover:bg-slate-100 rounded-lg cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {copiedSnippet ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedSnippet ? 'Copied CLI' : 'Copy CLI'}
              </button>
              <button
                type="button"
                onClick={() => setSnippetNas(null)}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white cursor-pointer whitespace-nowrap"
              >
                Close
              </button>
            </div>
          </div>
          <pre className="text-xs font-mono text-emerald-300 overflow-x-auto leading-relaxed whitespace-pre">
            {buildVendorNasSnippet(snippetNas)}
          </pre>
        </div>
      )}
    </div>
  );
};
