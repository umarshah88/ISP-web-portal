import React, { useState } from 'react';
import {
  CheckCircle2,
  CheckSquare,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  MapPin,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Square,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { apiRequest, getAuthToken } from '../api/client';
import { buildCustomerExampleCsv, parseCsvRecords } from '../shared/csv';
import {
  formatCurrencyPKR,
  generateRandomPrefixedUserId,
  hasPermission,
  resolveCustomerConnectionState,
} from '../shared/ispRules';
import { COMPLAINT_STATUS_OPTIONS, getComplaintStatusMeta } from '../shared/ncr';
import { InternalNcrOnboardingModal } from './InternalNcrOnboardingModal';
import { EmptyState, PaginationControls, useDebouncedValue } from './UiPrimitives';
import { paginateArray } from '../shared/pagination';
import type {
  Branch,
  Complaint,
  ComplaintMessage,
  ConnectionPhase,
  ConnectionType,
  CoverageArea,
  CoverageStatus,
  Customer,
  CustomerStatus,
  LeadSource,
  Package,
  Project,
  SalesLead,
  User,
} from '../shared/types';

/* ================= CUSTOMERS VIEW ================= */
export const CustomersView: React.FC<{
  activeUser: User;
  branches: Branch[];
  customers: Customer[];
  packages: Package[];
  coverageAreas: CoverageArea[];
  onRefresh: () => Promise<void>;
}> = ({ activeUser, branches, customers, packages, coverageAreas, onRefresh }) => {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [showCreate, setShowCreate] = useState(false);
  const [showNcrModal, setShowNcrModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importCsvText, setImportCsvText] = useState('');
  const [importBranchId, setImportBranchId] = useState<number>(
    activeUser.branchId ?? branches[0]?.id ?? 1
  );
  const [importBusy, setImportBusy] = useState(false);
  const [importResult, setImportResult] = useState<{
    imported: number;
    skipped: number;
    errors: string[];
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState({
    branchId: activeUser.branchId ?? branches[0]?.id ?? 1,
    name: '',
    email: '',
    phone: '',
    cnic: '',
    address: '',
    areaId: coverageAreas[0]?.id ?? '',
    packageId: packages[0]?.id ?? 1,
    connectionType: 'PPPoE' as ConnectionType,
    billingDay: 1,
  });
  const [editingCustomerId, setEditingCustomerId] = useState<number | null>(null);
  const [editCustomer, setEditCustomer] = useState({
    customerCode: '',
    radiusUsername: '',
    branchPrefix: 'NGT',
    name: '',
    email: '',
    phone: '',
    cnic: '',
    address: '',
    packageId: packages[0]?.id ?? 1,
    connectionPhase: 'requested' as ConnectionPhase,
    status: 'pending' as CustomerStatus,
  });
  const [error, setError] = useState<string | null>(null);

  const canManage = hasPermission(activeUser.role, 'customers.manage');
  const canSuspend = hasPermission(activeUser.role, 'customers.suspend');
  const canApproveCustomers =
    activeUser.role === 'super-admin' || activeUser.role === 'branch-manager';
  const canOnboardNcr = activeUser.role !== 'customer';

  const branchById = new Map(branches.map((b) => [b.id, b]));
  const packageById = new Map(packages.map((p) => [p.id, p]));

  const filtered = customers.filter((c) => {
    const matchStatus = statusFilter === 'all' || c.status === statusFilter;
    const q = debouncedSearch.trim().toLowerCase();
    const matchQuery =
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.customerCode.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      c.radiusUsername.toLowerCase().includes(q);
    return matchStatus && matchQuery;
  });

  const paged = paginateArray(filtered, page, 25);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest(
        '/api/customers',
        {
          method: 'POST',
          body: JSON.stringify(form),
        },
        activeUser.id
      );
      setShowCreate(false);
      setForm({ ...form, name: '', email: '', phone: '', cnic: '', address: '' });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create customer');
    }
  };

  const handleToggleStatus = async (cust: Customer) => {
    const nextStatus = cust.status === 'active' ? 'suspended' : 'active';
    await apiRequest(
      `/api/customers/${cust.id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          connectionPhase: nextStatus === 'active' ? 'active' : cust.connectionPhase,
        }),
      },
      activeUser.id
    );
    await onRefresh();
  };

  const openEditCustomer = (c: Customer) => {
    const br = branches.find((b) => b.id === c.branchId);
    setEditingCustomerId(c.id);
    setEditCustomer({
      customerCode: c.customerCode,
      radiusUsername: c.radiusUsername,
      branchPrefix: br?.prefix || 'NGT',
      name: c.name,
      email: c.email,
      phone: c.phone,
      cnic: c.cnic || '',
      address: c.address,
      packageId: c.packageId,
      connectionPhase:
        c.connectionPhase ?? (c.status === 'active' ? 'active' : 'requested'),
      status: c.status,
    });
  };

  const handleSaveEditCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomerId) return;
    setError(null);
    try {
      await apiRequest(`/api/customers/${editingCustomerId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editCustomer.name,
          email: editCustomer.email,
          phone: editCustomer.phone,
          cnic: editCustomer.cnic,
          address: editCustomer.address,
          packageId: editCustomer.packageId,
          connectionPhase: editCustomer.connectionPhase,
          status: editCustomer.status,
          ...(canApproveCustomers
            ? {
                customerCode: editCustomer.customerCode,
                radiusUsername: editCustomer.radiusUsername,
              }
            : {}),
        }),
      });
      setEditingCustomerId(null);
      setNotice('Customer record updated successfully.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update customer.');
    }
  };

  const handleApproveCustomer = async (c: Customer) => {
    setError(null);
    try {
      await apiRequest(`/api/customers/${c.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ connectionPhase: 'in_process' }),
      });
      setNotice(`Approved ${c.name} (${c.customerCode}) — portal access enabled.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to approve customer.');
    }
  };

  const handleRejectCustomer = async (c: Customer) => {
    setError(null);
    try {
      await apiRequest(`/api/customers/${c.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Rejected by branch manager' }),
      });
      setNotice(`Rejected ${c.name} (${c.customerCode}).`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reject customer.');
    }
  };

  const handleDeleteCustomer = async (c: Customer) => {
    setError(null);
    try {
      await apiRequest(`/api/customers/${c.id}`, { method: 'DELETE' });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete customer.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search code, name, RADIUS..."
              className="pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg w-64"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            {['all', 'active', 'suspended', 'pending'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setStatusFilter(st);
                  setPage(1);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer capitalize ${
                  statusFilter === st
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              const csv = buildCustomerExampleCsv();
              const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = 'nexgen-customers-example.csv';
              a.click();
              URL.revokeObjectURL(url);
            }}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
            title="Download sample CSV template for bulk customer import"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" /> Example CSV
          </button>
          <button
            type="button"
            onClick={async () => {
              try {
                const token = getAuthToken();
                const headers: Record<string, string> = {};
                if (token) {
                  headers.Authorization = `Bearer ${token}`;
                  headers['X-Auth-Token'] = token;
                }
                const res = await fetch('/api/customers/export', {
                  headers,
                  credentials: 'same-origin',
                });
                if (!res.ok) throw new Error('Unable to export customers.');
                const blob = await res.blob();
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `nexgen-customers-${new Date().toISOString().slice(0, 10)}.csv`;
                a.click();
                URL.revokeObjectURL(url);
                setNotice('Exported customers CSV successfully.');
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Export failed.');
              }
            }}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => {
                setImportResult(null);
                setImportCsvText('');
                setShowImportModal(true);
              }}
              className="px-3 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" /> Import CSV
            </button>
          )}
          {canOnboardNcr && (
            <button
              type="button"
              onClick={() => setShowNcrModal(true)}
              className="px-4 py-2 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <FileText className="w-4 h-4" /> Onboard via NCR + GPS
            </button>
          )}
          {canManage && (
            <button
              type="button"
              onClick={() => setShowCreate(!showCreate)}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" /> Quick Add
            </button>
          )}
        </div>
      </div>

      {showImportModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Bulk Import Customers CSV"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Bulk Import Customers (CSV)
              </h3>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Close
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Upload a CSV matching our example template (max 500 rows). Duplicate emails or customer
              codes are skipped safely without overwriting existing subscribers.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              {activeUser.role === 'super-admin' && (
                <select
                  aria-label="Target branch for import"
                  value={importBranchId}
                  onChange={(e) => setImportBranchId(Number(e.target.value))}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      Target Branch: {b.name} ({b.prefix})
                    </option>
                  ))}
                </select>
              )}
              <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg cursor-pointer hover:bg-blue-100">
                <Upload className="w-3.5 h-3.5" /> Choose CSV File
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const text = await file.text();
                    setImportCsvText(text);
                    setImportResult(null);
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  const csv = buildCustomerExampleCsv();
                  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'nexgen-customers-example.csv';
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
              >
                Download Example CSV
              </button>
            </div>
            <textarea
              rows={6}
              value={importCsvText}
              onChange={(e) => setImportCsvText(e.target.value)}
              placeholder="Or paste CSV content here (header row + customer rows)..."
              className="w-full px-3 py-2 text-[11px] font-mono border border-slate-300 rounded-lg bg-slate-50"
            />
            {importCsvText.trim() && (() => {
              const previewRows = parseCsvRecords(importCsvText);
              return (
                <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                  Detected <strong>{previewRows.rows.length}</strong> data row(s) ready to import.
                </div>
              );
            })()}
            {importResult && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs space-y-1">
                <div className="font-bold text-emerald-900">
                  Import complete: {importResult.imported} imported · {importResult.skipped} skipped
                </div>
                {importResult.errors.length > 0 && (
                  <ul className="list-disc pl-4 text-red-700 max-h-24 overflow-y-auto">
                    {importResult.errors.slice(0, 12).map((msg, i) => (
                      <li key={i}>{msg}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={importBusy || !importCsvText.trim()}
                onClick={async () => {
                  setImportBusy(true);
                  setImportResult(null);
                  try {
                    const res = await apiRequest<{
                      imported: number;
                      skipped: number;
                      errors: string[];
                    }>('/api/customers/import', {
                      method: 'POST',
                      body: JSON.stringify({
                        csvText: importCsvText,
                        branchId: importBranchId,
                      }),
                    });
                    setImportResult(res);
                    setNotice(`CSV Import finished: ${res.imported} added, ${res.skipped} skipped.`);
                    await onRefresh();
                  } catch (err) {
                    setImportResult({
                      imported: 0,
                      skipped: 0,
                      errors: [err instanceof Error ? err.message : 'Import failed.'],
                    });
                  } finally {
                    setImportBusy(false);
                  }
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50 cursor-pointer"
              >
                {importBusy ? 'Importing...' : 'Run Bulk Import'}
              </button>
            </div>
          </div>
        </div>
      )}

      {notice && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800 flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-emerald-700 hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {showNcrModal && (
        <InternalNcrOnboardingModal
          activeRole={activeUser.role}
          activeBranchId={activeUser.branchId}
          branches={branches}
          packages={packages}
          coverageAreas={coverageAreas}
          onClose={() => setShowNcrModal(false)}
          onSuccess={async (msg) => {
            setNotice(msg);
            await onRefresh();
          }}
        />
      )}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Provision New Subscriber
            </h3>
            <span className="text-xs text-slate-500">
              Customer code auto-generated from branch prefix
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {activeUser.role === 'super-admin' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Branch</label>
                <select
                  value={form.branchId}
                  onChange={(e) => setForm({ ...form, branchId: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.prefix})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Subscriber name"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
              <input
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+92 301 0000000"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
              <input
                required
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="subscriber@domain.com"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">CNIC</label>
              <input
                value={form.cnic}
                onChange={(e) => setForm({ ...form, cnic: e.target.value })}
                placeholder="38403-0000000-0"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Package</label>
              <select
                value={form.packageId}
                onChange={(e) => setForm({ ...form, packageId: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {packages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatCurrencyPKR(p.price)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Connection</label>
              <select
                value={form.connectionType}
                onChange={(e) =>
                  setForm({ ...form, connectionType: e.target.value as ConnectionType })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="PPPoE">PPPoE</option>
                <option value="Hotspot">Hotspot</option>
                <option value="Static">Static IP</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
              <input
                required
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder="Street address"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          {error && <p className="text-xs text-red-700">{error}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
            >
              Save Customer
            </button>
          </div>
        </form>
      )}

      {editingCustomerId !== null && (
        <form
          onSubmit={handleSaveEditCustomer}
          className="bg-amber-50/70 border border-amber-300 rounded-xl p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-slate-900">
              Edit Subscriber #{editingCustomerId}
            </h3>
            <button
              type="button"
              onClick={() => setEditingCustomerId(null)}
              className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              required
              value={editCustomer.name}
              onChange={(e) => setEditCustomer({ ...editCustomer, name: e.target.value })}
              placeholder="Full Name"
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            />
            <input
              required
              value={editCustomer.phone}
              onChange={(e) => setEditCustomer({ ...editCustomer, phone: e.target.value })}
              placeholder="Phone"
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-mono"
            />
            <input
              required
              type="email"
              value={editCustomer.email}
              onChange={(e) => setEditCustomer({ ...editCustomer, email: e.target.value })}
              placeholder="Email"
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            />
            <input
              value={editCustomer.cnic}
              onChange={(e) => setEditCustomer({ ...editCustomer, cnic: e.target.value })}
              placeholder="CNIC"
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-mono"
            />
            <select
              value={editCustomer.packageId}
              onChange={(e) =>
                setEditCustomer({ ...editCustomer, packageId: Number(e.target.value) })
              }
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              {packages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              value={editCustomer.connectionPhase}
              onChange={(e) =>
                setEditCustomer({
                  ...editCustomer,
                  connectionPhase: e.target.value as ConnectionPhase,
                })
              }
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="requested">Phase: Requested</option>
              <option value="in_process">Phase: In Process</option>
              <option value="active">Phase: Active</option>
            </select>
            <select
              value={editCustomer.status}
              onChange={(e) =>
                setEditCustomer({ ...editCustomer, status: e.target.value as CustomerStatus })
              }
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="pending">Status: Pending</option>
              <option value="active">Status: Active</option>
              <option value="suspended">Status: Suspended</option>
              <option value="terminated">Status: Terminated</option>
            </select>
            <input
              required
              value={editCustomer.address}
              onChange={(e) => setEditCustomer({ ...editCustomer, address: e.target.value })}
              placeholder="Address"
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            />
            {canApproveCustomers && (
              <>
                <div className="sm:col-span-2 flex items-center gap-1.5">
                  <div className="flex flex-1 items-center bg-white border border-slate-300 rounded-lg overflow-hidden">
                    <span className="px-2 py-2 text-[11px] font-mono font-bold bg-slate-100 text-slate-700 border-r border-slate-200 shrink-0">
                      {editCustomer.branchPrefix}-
                    </span>
                    <input
                      value={
                        editCustomer.customerCode
                          .toUpperCase()
                          .startsWith(`${editCustomer.branchPrefix.toUpperCase()}-`)
                          ? editCustomer.customerCode.slice(editCustomer.branchPrefix.length + 1)
                          : editCustomer.customerCode
                      }
                      onChange={(e) =>
                        setEditCustomer({
                          ...editCustomer,
                          customerCode: `${editCustomer.branchPrefix}-${e.target.value}`,
                        })
                      }
                      placeholder="Custom User ID suffix (alphanumeric + ._-@#!)"
                      className="w-full px-2.5 py-2 text-xs font-mono outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const rnd = generateRandomPrefixedUserId(editCustomer.branchPrefix, 8);
                      setEditCustomer((prev) => ({
                        ...prev,
                        customerCode: rnd,
                        radiusUsername: rnd,
                      }));
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-2 text-[11px] font-semibold bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
                  >
                    <RefreshCw className="w-3 h-3" /> Random ID
                  </button>
                </div>
                <div>
                  <input
                    value={editCustomer.radiusUsername}
                    onChange={(e) =>
                      setEditCustomer({ ...editCustomer, radiusUsername: e.target.value })
                    }
                    placeholder="RADIUS Username"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </>
            )}
          </div>
          {error && <p className="text-xs text-red-700">{error}</p>}
          <div className="flex justify-end">
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
            >
              Save Subscriber
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Customer Code</th>
                <th className="py-3 px-4">Subscriber</th>
                <th className="py-3 px-4">Branch</th>
                <th className="py-3 px-4">Plan & RADIUS</th>
                <th className="py-3 px-4">Expiry</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paged.items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-4">
                    <EmptyState
                      title="No subscribers match your filters"
                      description="Try clearing the search query or status filter, or onboard a new subscriber."
                      actionLabel={search || statusFilter !== 'all' ? 'Clear Filters' : undefined}
                      onAction={
                        search || statusFilter !== 'all'
                          ? () => {
                              setSearch('');
                              setStatusFilter('all');
                              setPage(1);
                            }
                          : undefined
                      }
                    />
                  </td>
                </tr>
              ) : (
                paged.items.map((c) => {
                  const branch = branchById.get(c.branchId);
                  const pkg = packageById.get(c.packageId);
                  return (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-blue-700">
                        {c.customerCode}
                      </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{c.name}</div>
                      <div className="text-xs text-slate-500 font-mono">
                        {c.phone} · {c.cnic}
                      </div>
                      {c.gpsLat !== null && c.gpsLat !== undefined && c.gpsLng !== null && c.gpsLng !== undefined && (
                        <a
                          href={`https://www.google.com/maps?q=${encodeURIComponent(`${c.gpsLat},${c.gpsLng}`)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-mono text-blue-700 hover:underline mt-0.5"
                        >
                          <MapPin className="w-3 h-3" /> GPS: {c.gpsLat.toFixed(5)}, {c.gpsLng.toFixed(5)}
                        </a>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {branch?.name ?? `Branch #${c.branchId}`}
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-xs font-medium text-slate-900">{pkg?.name}</div>
                      <div className="text-xs font-mono text-slate-500">
                        {c.connectionType} · {c.radiusUsername}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums">
                      {c.radiusExpiry}
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold">
                      <div className="flex flex-col items-start gap-1">
                        {(() => {
                          const state = resolveCustomerConnectionState(c, [], []);
                          return (
                            <span
                              className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold whitespace-nowrap ${state.badgeClass}`}
                            >
                              {state.label}
                            </span>
                          );
                        })()}
                        {c.approvalState === 'pending_approval' && (
                          <span className="inline-flex px-2 py-0.5 rounded border text-[10px] font-bold bg-amber-50 text-amber-800 border-amber-300">
                            Awaiting Manager Approval
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {canApproveCustomers && c.approvalState === 'pending_approval' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleApproveCustomer(c)}
                              className="px-2 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer inline-flex items-center gap-1"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRejectCustomer(c)}
                              className="px-2 py-1 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer inline-flex items-center gap-1"
                            >
                              <XCircle className="w-3 h-3" /> Reject
                            </button>
                          </>
                        )}
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => openEditCustomer(c)}
                            className="px-2 py-1 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer inline-flex items-center gap-1"
                          >
                            <Pencil className="w-3 h-3" /> Edit
                          </button>
                        )}
                        {canSuspend && c.status !== 'pending' && (
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(c)}
                            className="px-2.5 py-1 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                          >
                            {c.status === 'active' ? 'Suspend' : 'Activate'}
                          </button>
                        )}
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomer(c)}
                            className="px-2 py-1 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
                })
              )}
            </tbody>
          </table>
        </div>
        {paged.items.length > 0 && (
          <div className="px-4 pb-3">
            <PaginationControls pagination={paged.pagination} onPageChange={setPage} />
          </div>
        )}
      </div>
    </div>
  );
};

/* ================= COMPLAINTS & CHAT VIEW ================= */
type ComplaintFilter = 'all' | 'mine' | 'open_delayed' | 'cleared_resolved';

export const ComplaintsView: React.FC<{
  activeUser: User;
  complaints: Complaint[];
  complaintMessages: ComplaintMessage[];
  customers: Customer[];
  users: User[];
  assignableStaff?: Array<{ id: number; name: string; role: string; branchId: number | null }>;
  onRefresh: () => Promise<void>;
}> = ({
  activeUser,
  complaints,
  complaintMessages,
  customers,
  users,
  assignableStaff,
  onRefresh,
}) => {
  const [filter, setFilter] = useState<ComplaintFilter>('all');
  const [selectedId, setSelectedId] = useState<number | null>(complaints[0]?.id ?? null);
  const [chatText, setChatText] = useState('');
  const [statusDraft, setStatusDraft] = useState<string>('');
  const [staffReplyDraft, setStaffReplyDraft] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const canAssign = activeUser.role === 'super-admin' || activeUser.role === 'branch-manager';

  const staffPool =
    assignableStaff && assignableStaff.length > 0
      ? assignableStaff
      : users
          .filter((u) => u.role !== 'customer')
          .map((u) => ({ id: u.id, name: u.name, role: u.role, branchId: u.branchId }));

  const filteredComplaints = complaints.filter((c) => {
    if (filter === 'mine') return c.assignedToUserId === activeUser.id;
    if (filter === 'open_delayed') {
      return (
        c.status === 'open' ||
        c.status === 'assigned' ||
        c.status === 'in_progress' ||
        c.status === 'delayed' ||
        c.status === 'pending_parts' ||
        c.status === 'not_cleared'
      );
    }
    if (filter === 'cleared_resolved') {
      return c.status === 'cleared' || c.status === 'resolved' || c.status === 'closed';
    }
    return true;
  });

  const activeComplaint =
    filteredComplaints.find((c) => c.id === selectedId) ?? filteredComplaints[0] ?? null;

  const branchStaffForActive = activeComplaint
    ? staffPool.filter(
        (s) =>
          s.role === 'super-admin' ||
          s.branchId === null ||
          s.branchId === activeComplaint.branchId
      )
    : staffPool;

  const effectiveStatusDraft = statusDraft || activeComplaint?.status || 'open';

  const messages = activeComplaint
    ? complaintMessages.filter((m) => m.complaintId === activeComplaint.id)
    : [];

  const handleSelectComplaint = (c: Complaint) => {
    setSelectedId(c.id);
    setStatusDraft(c.status);
    setStaffReplyDraft('');
    setActionMsg(null);
    setActionErr(null);
  };

  const handleUpdate = async (
    id: number,
    patch: {
      status?: string;
      assignedToUserId?: number | null;
      resolutionNotes?: string;
      staffReply?: string;
    },
    successText?: string
  ) => {
    setActionMsg(null);
    setActionErr(null);
    setSavingStatus(true);
    try {
      await apiRequest(
        `/api/complaints/${id}`,
        {
          method: 'PATCH',
          body: JSON.stringify(patch),
        },
        activeUser.id
      );
      if (successText) setActionMsg(successText);
      await onRefresh();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Failed to update complaint.');
    } finally {
      setSavingStatus(false);
    }
  };

  const handleSendStatusReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeComplaint) return;
    const reply = staffReplyDraft.trim();
    await handleUpdate(
      activeComplaint.id,
      {
        status: effectiveStatusDraft,
        staffReply: reply || undefined,
        resolutionNotes: reply || activeComplaint.resolutionNotes,
      },
      'Assignment status & reply saved.'
    );
    setStaffReplyDraft('');
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeComplaint || !chatText.trim()) return;
    setActionErr(null);
    try {
      await apiRequest(
        `/api/complaints/${activeComplaint.id}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({ message: chatText }),
        },
        activeUser.id
      );
      setChatText('');
      await onRefresh();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Failed to send message.');
    }
  };

  const filterTabs: Array<{ id: ComplaintFilter; label: string }> = [
    { id: 'all', label: `All (${complaints.length})` },
    {
      id: 'mine',
      label: `Assigned to Me (${complaints.filter((c) => c.assignedToUserId === activeUser.id).length})`,
    },
    { id: 'open_delayed', label: 'Open / Delayed' },
    { id: 'cleared_resolved', label: 'Cleared / Resolved' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {filterTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setFilter(t.id)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
              filter === t.id
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Support Tickets ({filteredComplaints.length})
            </h2>
          </div>
          {filteredComplaints.length === 0 ? (
            <div className="p-6 text-sm text-slate-500 text-center">
              No complaints match this filter.
            </div>
          ) : (
            filteredComplaints.map((c) => {
              const cust = customers.find((cu) => cu.id === c.customerId);
              const meta = getComplaintStatusMeta(c.status);
              const assignee = staffPool.find((s) => s.id === c.assignedToUserId);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleSelectComplaint(c)}
                  className={`w-full text-left p-4 cursor-pointer transition-colors ${
                    activeComplaint?.id === c.id ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 font-mono">
                    <span>
                      #{c.id} · {cust?.customerCode ?? `Customer #${c.customerId}`}
                    </span>
                    <span
                      className={`px-2 py-0.5 text-[10px] font-sans font-semibold border rounded-md ${meta.color}`}
                    >
                      {meta.label}
                    </span>
                  </div>
                  <div className="font-medium text-sm text-slate-900 mt-1">{c.subject}</div>
                  <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span>Priority: {c.priority}</span>
                    <span>· {cust?.name}</span>
                    {assignee && (
                      <span className="text-indigo-700 font-medium inline-flex items-center gap-0.5">
                        · <UserCheck className="w-3 h-3" /> {assignee.name}
                      </span>
                    )}
                  </div>
                  {c.staffLastReply && (
                    <div className="mt-1.5 text-[11px] text-slate-600 line-clamp-1 italic">
                      Latest reply: {c.staffLastReply}
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col space-y-4">
          {activeComplaint ? (
            <>
              <div className="pb-4 border-b border-slate-200 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className="font-mono text-xs text-slate-500">
                        Ticket #{activeComplaint.id}
                      </span>
                      <span
                        className={`px-2 py-0.5 text-[11px] font-semibold border rounded-md ${
                          getComplaintStatusMeta(activeComplaint.status).color
                        }`}
                      >
                        {getComplaintStatusMeta(activeComplaint.status).label}
                      </span>
                    </div>
                    <h3 className="font-display text-lg font-semibold text-slate-900">
                      {activeComplaint.subject}
                    </h3>
                    <p className="text-sm text-slate-600 mt-1">{activeComplaint.description}</p>
                  </div>

                  {canAssign ? (
                    <div className="flex flex-col gap-1 min-w-[180px]">
                      <label
                        htmlFor="complaint-assignee"
                        className="text-[11px] font-semibold text-slate-600"
                      >
                        Assign to Staff
                      </label>
                      <select
                        id="complaint-assignee"
                        aria-label="Assign Staff"
                        value={activeComplaint.assignedToUserId ?? ''}
                        disabled={savingStatus}
                        onChange={(e) => {
                          const nextAssignee = e.target.value ? Number(e.target.value) : null;
                          handleUpdate(
                            activeComplaint.id,
                            { assignedToUserId: nextAssignee },
                            nextAssignee
                              ? 'Complaint assigned to staff member.'
                              : 'Complaint unassigned.'
                          );
                        }}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="">Unassigned</option>
                        {branchStaffForActive.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.role.replace('-', ' ')})
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5">
                      Assigned:{' '}
                      <span className="font-semibold text-slate-900">
                        {staffPool.find((s) => s.id === activeComplaint.assignedToUserId)?.name ??
                          'Unassigned'}
                      </span>
                    </div>
                  )}
                </div>

                {activeComplaint.staffLastReply && (
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="font-semibold text-slate-700 inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" /> Latest Staff Status Reply
                      </span>
                      <span>
                        {activeComplaint.staffUpdatedByName ?? 'Staff'}
                        {activeComplaint.staffUpdatedAt
                          ? ` · ${activeComplaint.staffUpdatedAt.slice(0, 16).replace('T', ' ')}`
                          : ''}
                      </span>
                    </div>
                    <p className="text-slate-900 font-medium">{activeComplaint.staffLastReply}</p>
                  </div>
                )}

                <form
                  onSubmit={handleSendStatusReply}
                  className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5"
                >
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    Update Assignment Status & Reply
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <select
                      aria-label="Assignment Status"
                      value={effectiveStatusDraft}
                      onChange={(e) => setStatusDraft(e.target.value)}
                      className="sm:col-span-4 px-2.5 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white"
                    >
                      {COMPLAINT_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={staffReplyDraft}
                      onChange={(e) => setStaffReplyDraft(e.target.value)}
                      placeholder="Reply: e.g. Cleared — fiber splice fixed, or Delayed due to weather..."
                      className="sm:col-span-8 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] text-slate-500">
                      Visible to managers and customer inside the Customer Portal.
                    </div>
                    <button
                      type="submit"
                      disabled={savingStatus}
                      className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                    >
                      {savingStatus ? 'Saving...' : 'Send Status Update'}
                    </button>
                  </div>
                </form>

                {actionMsg && (
                  <div className="px-3 py-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
                    {actionMsg}
                  </div>
                )}
                {actionErr && (
                  <div className="px-3 py-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                    {actionErr}
                  </div>
                )}
              </div>

              <div className="flex-1 space-y-3 min-h-[220px] max-h-[320px] overflow-y-auto pr-1">
                {messages.length === 0 ? (
                  <p className="text-xs text-slate-500">No messages recorded on this ticket yet.</p>
                ) : (
                  messages.map((m) => (
                    <div
                      key={m.id}
                      className={`p-3 rounded-lg text-sm max-w-[85%] ${
                        m.senderType === 'staff'
                          ? 'ml-auto bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-900'
                      }`}
                    >
                      <div className="text-[11px] opacity-75 mb-1 flex items-center gap-1.5">
                        <MessageSquare className="w-3 h-3" />
                        {m.senderName} · {m.createdAt.slice(0, 16).replace('T', ' ')}
                      </div>
                      <p>{m.message}</p>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleSend} className="pt-3 border-t border-slate-200 flex gap-2">
                <input
                  type="text"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder="Write a direct chat reply to customer..."
                  className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" /> Reply
                </button>
              </form>
            </>
          ) : (
            <p className="text-sm text-slate-500">No complaints in this branch.</p>
          )}
        </div>
      </div>
    </div>
  );
};

/* ================= SALES LEADS VIEW ================= */
export const LeadsView: React.FC<{
  activeUser: User;
  branches: Branch[];
  leads: SalesLead[];
  packages: Package[];
  onRefresh: () => Promise<void>;
}> = ({ activeUser, branches, leads, packages, onRefresh }) => {
  const [form, setForm] = useState({
    branchId: activeUser.branchId ?? branches[0]?.id ?? 1,
    name: '',
    phone: '',
    email: '',
    address: '',
    source: 'walk_in' as LeadSource,
    notes: '',
  });

  const handleAddLead = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest(
      '/api/leads',
      {
        method: 'POST',
        body: JSON.stringify(form),
      },
      activeUser.id
    );
    setForm({ ...form, name: '', phone: '', email: '', address: '', notes: '' });
    await onRefresh();
  };

  const handleConvert = async (leadId: number) => {
    await apiRequest(
      `/api/leads/${leadId}/convert`,
      {
        method: 'POST',
        body: JSON.stringify({ packageId: packages[0]?.id }),
      },
      activeUser.id
    );
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleAddLead}
        className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end"
      >
        <div className="sm:col-span-1">
          <label className="block text-xs font-medium text-slate-700 mb-1">Lead Name</label>
          <input
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Prospect"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <div className="sm:col-span-1">
          <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
          <input
            required
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            placeholder="+92..."
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <div className="sm:col-span-1">
          <label className="block text-xs font-medium text-slate-700 mb-1">Source</label>
          <select
            value={form.source}
            onChange={(e) => setForm({ ...form, source: e.target.value as LeadSource })}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="walk_in">Walk-in</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="referral">Referral</option>
            <option value="online">Online</option>
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-700 mb-1">Inquiry Notes</label>
          <input
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder="Requested speed or location"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <button
          type="submit"
          className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer h-[38px]"
        >
          Add Lead
        </button>
      </form>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
              <th className="py-3 px-4">Prospect</th>
              <th className="py-3 px-4">Branch</th>
              <th className="py-3 px-4">Source</th>
              <th className="py-3 px-4">Notes</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {leads.map((l) => {
              const branch = branches.find((b) => b.id === l.branchId);
              return (
                <tr key={l.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900">{l.name}</div>
                    <div className="text-xs font-mono text-slate-500">{l.phone}</div>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600">{branch?.name}</td>
                  <td className="py-3 px-4 text-xs uppercase text-slate-600">{l.source}</td>
                  <td className="py-3 px-4 text-xs text-slate-600 max-w-xs">{l.notes}</td>
                  <td className="py-3 px-4 text-xs font-semibold uppercase text-slate-800">
                    {l.status}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {l.status !== 'converted' && (
                      <button
                        type="button"
                        onClick={() => handleConvert(l.id)}
                        className="px-3 py-1.5 text-xs font-semibold text-emerald-700 border border-emerald-200 rounded-lg hover:bg-emerald-50 cursor-pointer inline-flex items-center gap-1"
                      >
                        <UserPlus className="w-3.5 h-3.5" /> Convert to Customer
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

/* ================= PROJECTS & COVERAGE AREAS VIEW ================= */
export const ProjectsAndCoverageView: React.FC<{
  activeUser: User;
  branches: Branch[];
  projects: Project[];
  coverageAreas: CoverageArea[];
  onRefresh: () => Promise<void>;
}> = ({ activeUser, branches, projects, coverageAreas, onRefresh }) => {
  const isSuperAdmin = activeUser.role === 'super-admin';
  const scopedCoverageAreas = isSuperAdmin
    ? coverageAreas
    : coverageAreas.filter((a) => a.branchId === activeUser.branchId);
  const [areaForm, setAreaForm] = useState({
    branchId: activeUser.branchId ?? branches[0]?.id ?? 1,
    areaName: '',
    city: '',
    status: 'active' as CoverageStatus,
    householdsCovered: 250,
    latitude: 0,
    longitude: 0,
  });
  const [editingAreaId, setEditingAreaId] = useState<number | null>(null);
  const [editArea, setEditArea] = useState({
    areaName: '',
    city: '',
    status: 'active' as CoverageStatus,
    householdsCovered: 250,
    latitude: 0,
    longitude: 0,
  });
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState<
    Array<{ display_name: string; lat: string; lon: string; name?: string; address?: { city?: string; town?: string; village?: string; county?: string } }>
  >([]);
  const [searchingPlace, setSearchingPlace] = useState(false);

  const handleSearchPlace = async () => {
    const q = placeQuery.trim();
    if (!q) return;
    setSearchingPlace(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=5&countrycodes=pk&q=${encodeURIComponent(q)}`
      );
      if (res.ok) {
        const json = await res.json();
        setPlaceResults(Array.isArray(json) ? json : []);
      }
    } catch {
      setPlaceResults([]);
    } finally {
      setSearchingPlace(false);
    }
  };

  const applyPlaceResult = (place: (typeof placeResults)[number]) => {
    const areaName = place.name || place.display_name.split(',')[0]?.trim() || placeQuery;
    const city =
      place.address?.city ||
      place.address?.town ||
      place.address?.village ||
      place.address?.county ||
      areaForm.city;
    const lat = Number.parseFloat(place.lat) || 0;
    const lon = Number.parseFloat(place.lon) || 0;
    if (editingAreaId !== null) {
      setEditArea((prev) => ({ ...prev, areaName, city, latitude: lat, longitude: lon }));
    } else {
      setAreaForm((prev) => ({ ...prev, areaName, city, latitude: lat, longitude: lon }));
    }
    setPlaceResults([]);
    setPlaceQuery('');
  };

  const handleToggleTask = async (projectId: number, taskId: number, done: boolean) => {
    await apiRequest(
      `/api/projects/${projectId}/tasks/${taskId}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ done }),
      },
      activeUser.id
    );
    await onRefresh();
  };

  const handleAddArea = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest(
      '/api/coverage',
      {
        method: 'POST',
        body: JSON.stringify(areaForm),
      },
      activeUser.id
    );
    setAreaForm({ ...areaForm, areaName: '', city: '', latitude: 0, longitude: 0 });
    await onRefresh();
  };

  const handleSaveArea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAreaId) return;
    await apiRequest(`/api/coverage/${editingAreaId}`, {
      method: 'PATCH',
      body: JSON.stringify(editArea),
    });
    setEditingAreaId(null);
    await onRefresh();
  };

  const handleDeleteArea = async (id: number) => {
    await apiRequest(`/api/coverage/${id}`, { method: 'DELETE' });
    await onRefresh();
  };

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {projects.map((p) => {
          const branch = branches.find((b) => b.id === p.branchId);
          return (
            <div key={p.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs text-slate-500">
                    {branch?.name} · Target {p.targetCompletion}
                  </div>
                  <h3 className="font-display text-base font-semibold text-slate-900 mt-0.5">
                    {p.name}
                  </h3>
                  <p className="text-xs text-slate-600 mt-1">{p.description}</p>
                </div>
                <span className="font-mono text-sm font-bold text-blue-700 tabular-nums">
                  {p.progressPercent}%
                </span>
              </div>
              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-700 transition-all"
                  style={{ width: `${p.progressPercent}%` }}
                />
              </div>
              <div className="space-y-2 pt-2 border-t border-slate-100">
                {p.tasks.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleToggleTask(p.id, t.id, !t.done)}
                    className="w-full flex items-center justify-between text-left text-xs py-1.5 hover:bg-slate-50 rounded px-1 cursor-pointer"
                  >
                    <span className="flex items-center gap-2 text-slate-800">
                      {t.done ? (
                        <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <span className={t.done ? 'line-through text-slate-400' : ''}>
                        {t.title}
                      </span>
                    </span>
                    <span className="font-mono text-slate-500 shrink-0 ml-2">{t.dueDate}</span>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              Coverage Areas Registry
            </h3>
            <p className="text-xs text-slate-500">
              Search any Pakistani locality to auto-fill coordinates, or edit/remove existing zones.
            </p>
          </div>
          <div className="relative flex items-center gap-2">
            <MapPin className="w-4 h-4 text-blue-700 shrink-0" />
            <input
              type="text"
              value={placeQuery}
              onChange={(e) => setPlaceQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSearchPlace();
                }
              }}
              placeholder="Search place (e.g. Satellite Town Sargodha)"
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg w-60"
            />
            <button
              type="button"
              onClick={() => void handleSearchPlace()}
              disabled={searchingPlace}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg cursor-pointer whitespace-nowrap"
            >
              {searchingPlace ? 'Searching...' : 'Lookup'}
            </button>
            {placeResults.length > 0 && (
              <div className="absolute right-0 top-9 z-20 w-80 bg-white border border-slate-300 rounded-xl shadow-lg divide-y divide-slate-100 max-h-56 overflow-y-auto">
                {placeResults.map((pr, idx) => (
                  <button
                    key={`${pr.lat}-${pr.lon}-${idx}`}
                    type="button"
                    onClick={() => applyPlaceResult(pr)}
                    className="w-full text-left px-3 py-2 text-xs hover:bg-blue-50 cursor-pointer"
                  >
                    <div className="font-semibold text-slate-900 truncate">
                      {pr.name || pr.display_name.split(',')[0]}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">{pr.display_name}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <form onSubmit={handleAddArea} className="grid grid-cols-1 sm:grid-cols-6 gap-3">
          <input
            required
            value={areaForm.areaName}
            onChange={(e) => setAreaForm({ ...areaForm, areaName: e.target.value })}
            placeholder="Area / Block Name"
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg sm:col-span-2"
          />
          <input
            required
            value={areaForm.city}
            onChange={(e) => setAreaForm({ ...areaForm, city: e.target.value })}
            placeholder="City"
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <input
            type="number"
            min={0}
            value={areaForm.householdsCovered}
            onChange={(e) => setAreaForm({ ...areaForm, householdsCovered: Number(e.target.value) })}
            placeholder="Premises"
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
          />
          <select
            value={areaForm.status}
            onChange={(e) =>
              setAreaForm({ ...areaForm, status: e.target.value as CoverageStatus })
            }
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="active">Active</option>
            <option value="under_construction">Under Construction</option>
            <option value="planned">Planned</option>
          </select>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
          >
            Add Zone
          </button>
        </form>

        {editingAreaId !== null && (
          <form
            onSubmit={handleSaveArea}
            className="bg-amber-50/70 border border-amber-300 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-end"
          >
            <input
              required
              value={editArea.areaName}
              onChange={(e) => setEditArea({ ...editArea, areaName: e.target.value })}
              placeholder="Area Name"
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg sm:col-span-2"
            />
            <input
              required
              value={editArea.city}
              onChange={(e) => setEditArea({ ...editArea, city: e.target.value })}
              placeholder="City"
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
            />
            <input
              type="number"
              min={0}
              value={editArea.householdsCovered}
              onChange={(e) => setEditArea({ ...editArea, householdsCovered: Number(e.target.value) })}
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono"
            />
            <select
              value={editArea.status}
              onChange={(e) => setEditArea({ ...editArea, status: e.target.value as CoverageStatus })}
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="active">Active</option>
              <option value="under_construction">Under Construction</option>
              <option value="planned">Planned</option>
            </select>
            <div className="flex gap-1.5">
              <button type="submit" className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer">
                Save
              </button>
              <button type="button" onClick={() => setEditingAreaId(null)} className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white cursor-pointer">
                Cancel
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Area</th>
                <th className="py-2.5 px-4">City</th>
                <th className="py-2.5 px-4">Branch</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Premises</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {scopedCoverageAreas.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 px-4 text-center text-xs text-slate-500">
                    No coverage zones registered for this branch yet. Add a new city or area above.
                  </td>
                </tr>
              ) : (
                scopedCoverageAreas.map((a) => (
                <tr key={a.id}>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{a.areaName}</td>
                  <td className="py-2.5 px-4 text-slate-600">{a.city}</td>
                  <td className="py-2.5 px-4 text-xs text-slate-500">
                    {branches.find((b) => b.id === a.branchId)?.name}
                  </td>
                  <td className="py-2.5 px-4 text-xs font-semibold uppercase text-slate-700">
                    {a.status.replace('_', ' ')}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                    {a.householdsCovered.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingAreaId(a.id);
                          setEditArea({
                            areaName: a.areaName,
                            city: a.city,
                            status: a.status,
                            householdsCovered: a.householdsCovered,
                            latitude: a.latitude ?? 0,
                            longitude: a.longitude ?? 0,
                          });
                        }}
                        className="px-2 py-1 text-xs border border-slate-200 rounded hover:bg-slate-100 cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteArea(a.id)}
                        className="px-2 py-1 text-xs text-red-700 border border-red-200 rounded hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
