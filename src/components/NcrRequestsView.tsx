import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Eye,
  FileDown,
  Printer,
  Save,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import {
  NCR_JOB_STATUS_OPTIONS,
  NCR_PAYMENT_METHODS,
  NCR_PROVINCES,
  NCR_SERVICE_TYPES,
  getNcrStatusMeta,
  normalizeDigits,
} from '../shared/ncr';
import type {
  Branch,
  NcrJobStatus,
  NcrPaymentMethod,
  NcrRequest,
  NcrServiceType,
  Package,
  User,
} from '../shared/types';
import { compressImageToDataUrl } from './NcrApplicationForm';

interface NcrRequestsViewProps {
  activeUser: User;
  branches: Branch[];
  packages: Package[];
  ncrRequests: NcrRequest[];
  assignableStaff: Array<{ id: number; name: string; role: string; branchId: number | null }>;
  onRefresh: () => Promise<void>;
}

const inputCls =
  'w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 text-slate-900';
const labelCls = 'block text-[11px] font-semibold text-slate-700 mb-1';

export const NcrRequestsView: React.FC<NcrRequestsViewProps> = ({
  activeUser,
  branches,
  packages,
  ncrRequests,
  assignableStaff,
  onRefresh,
}) => {
  const [selectedId, setSelectedId] = useState<number | null>(ncrRequests[0]?.id ?? null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [editMode, setEditMode] = useState(false);
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);
  const [lightboxImg, setLightboxImg] = useState<{ src: string; title: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const [replyStatus, setReplyStatus] = useState<NcrJobStatus>('in_progress');
  const [replyText, setReplyText] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const isManagerOrAdmin =
    activeUser.role === 'super-admin' || activeUser.role === 'branch-manager';

  const filtered = ncrRequests.filter((r) => {
    if (statusFilter === 'mine' && r.assignedToUserId !== activeUser.id) return false;
    if (statusFilter !== 'all' && statusFilter !== 'mine' && r.status !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      r.referenceNumber.toLowerCase().includes(q) ||
      r.fullName.toLowerCase().includes(q) ||
      r.cnic.includes(q) ||
      r.mobile.includes(q) ||
      r.city.toLowerCase().includes(q) ||
      r.packageName.toLowerCase().includes(q)
    );
  });

  const activeReq =
    filtered.find((r) => r.id === selectedId) ??
    ncrRequests.find((r) => r.id === selectedId) ??
    filtered[0] ??
    null;

  const [editForm, setEditForm] = useState({
    fullName: '',
    fatherName: '',
    cnic: '',
    mobile: '',
    email: '',
    serviceType: 'residential' as NcrServiceType,
    branchId: '',
    city: '',
    province: 'Punjab',
    postalCode: '',
    address: '',
    packageName: '',
    paymentMethod: 'cash' as NcrPaymentMethod,
    internalNotes: '',
    cnicFrontDataUrl: '',
    cnicBackDataUrl: '',
  });

  useEffect(() => {
    if (activeReq) {
      setReplyStatus(activeReq.status);
      setEditForm({
        fullName: activeReq.fullName,
        fatherName: activeReq.fatherName,
        cnic: activeReq.cnic,
        mobile: activeReq.mobile,
        email: activeReq.email,
        serviceType: activeReq.serviceType,
        branchId: activeReq.branchId ? String(activeReq.branchId) : '',
        city: activeReq.city,
        province: activeReq.province,
        postalCode: activeReq.postalCode,
        address: activeReq.address,
        packageName: activeReq.packageName,
        paymentMethod: activeReq.paymentMethod,
        internalNotes: activeReq.internalNotes,
        cnicFrontDataUrl: activeReq.cnicFrontDataUrl,
        cnicBackDataUrl: activeReq.cnicBackDataUrl,
      });
    }
  }, [activeReq?.id, activeReq?.updatedAt]);

  useEffect(() => {
    if (!pdfPreviewOpen) return;
    document.body.classList.add('printing-ncr-a4');
    return () => {
      document.body.classList.remove('printing-ncr-a4');
    };
  }, [pdfPreviewOpen]);

  const handleAssign = async (assignedToUserId: string) => {
    if (!activeReq) return;
    setBusy(true);
    setNotice(null);
    try {
      await apiRequest(`/api/ncr/${activeReq.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          assignedToUserId: assignedToUserId ? Number(assignedToUserId) : null,
        }),
      });
      await onRefresh();
      setNotice({ type: 'ok', text: 'Staff job assignment updated.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Assignment failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleStatusReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeReq) return;
    setBusy(true);
    setNotice(null);
    try {
      await apiRequest(`/api/ncr/${activeReq.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: replyStatus,
          staffRemarks: replyText.trim(),
        }),
      });
      setReplyText('');
      await onRefresh();
      setNotice({ type: 'ok', text: 'Status & staff reply saved.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeReq) return;
    setBusy(true);
    setNotice(null);
    try {
      await apiRequest(`/api/ncr/${activeReq.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...editForm,
          branchId: editForm.branchId ? Number(editForm.branchId) : null,
        }),
      });
      setEditMode(false);
      await onRefresh();
      setNotice({ type: 'ok', text: 'NCR application updated successfully.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Edit failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: number) => {
    setBusy(true);
    setConfirmDeleteId(null);
    try {
      await apiRequest(`/api/ncr/${id}`, { method: 'DELETE' });
      setSelectedId(null);
      await onRefresh();
      setNotice({ type: 'ok', text: 'NCR request removed.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handlePrintA4 = () => {
    document.body.classList.add('printing-ncr-a4');
    window.print();
  };

  const branchName = (branchId: number | null) =>
    branchId ? branches.find((b) => b.id === branchId)?.name ?? `Branch #${branchId}` : 'HQ / Unassigned';

  const paymentLabel = (val: string) =>
    NCR_PAYMENT_METHODS.find((p) => p.value === val)?.label ?? val;

  const serviceLabel = (val: string) =>
    NCR_SERVICE_TYPES.find((s) => s.value === val)?.label ?? val;

  const eligibleStaffForActive = activeReq
    ? assignableStaff.filter(
        (u) => activeUser.role === 'super-admin' || u.branchId === activeUser.branchId
      )
    : assignableStaff;

  const counts = {
    total: ncrRequests.length,
    newCount: ncrRequests.filter((r) => r.status === 'new').length,
    activeCount: ncrRequests.filter((r) => r.status === 'assigned' || r.status === 'in_progress')
      .length,
    delayedCount: ncrRequests.filter((r) => r.status === 'delayed' || r.status === 'not_cleared')
      .length,
    doneCount: ncrRequests.filter((r) => r.status === 'cleared' || r.status === 'completed').length,
  };

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: 'Total NCR', val: counts.total, tone: 'text-slate-900' },
          { label: 'New', val: counts.newCount, tone: 'text-blue-700' },
          { label: 'Assigned / Active', val: counts.activeCount, tone: 'text-indigo-700' },
          { label: 'Delayed / Not Cleared', val: counts.delayedCount, tone: 'text-red-700' },
          { label: 'Cleared / Done', val: counts.doneCount, tone: 'text-emerald-700' },
        ].map((k) => (
          <div key={k.label} className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] font-medium text-slate-500">{k.label}</div>
            <div className={`font-mono text-2xl font-bold mt-1 tabular-nums ${k.tone}`}>
              {k.val}
            </div>
          </div>
        ))}
      </div>

      {notice && (
        <div
          className={`px-4 py-2.5 text-xs font-medium rounded-lg border ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Search & Filter */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by ref #, name, CNIC, mobile, city..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="all">All Statuses</option>
          <option value="mine">Assigned to Me</option>
          {NCR_JOB_STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>

      {/* Main Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left List */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
          {filtered.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No connection requests match this filter yet. Submissions from the public /register NCR
              form will appear here immediately.
            </div>
          ) : (
            filtered.map((req) => {
              const meta = getNcrStatusMeta(req.status);
              return (
                <button
                  key={req.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(req.id);
                    setEditMode(false);
                  }}
                  className={`w-full text-left p-4 cursor-pointer transition-colors ${
                    activeReq?.id === req.id ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-slate-700">
                      {req.referenceNumber}
                    </span>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${meta.color}`}
                    >
                      {meta.label}
                    </span>
                  </div>
                  <div className="font-semibold text-sm text-slate-900 mt-1">{req.fullName}</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {req.city} · {req.packageName}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 flex items-center justify-between">
                    <span className="font-mono">{req.mobile}</span>
                    <span>{req.assignedToName ? `Job: ${req.assignedToName}` : 'Unassigned'}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Detail / Edit */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
          {!activeReq ? (
            <div className="text-center py-12 text-sm text-slate-500">
              Select a connection request to inspect details, edit fields, assign to staff, or print
              as a single-page A4 PDF.
            </div>
          ) : (
            <>
              {/* Header Actions */}
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-700">
                      {activeReq.referenceNumber}
                    </span>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${getNcrStatusMeta(activeReq.status).color}`}
                    >
                      {getNcrStatusMeta(activeReq.status).label}
                    </span>
                  </div>
                  <h3 className="font-display text-xl font-bold text-slate-900 mt-1">
                    {activeReq.fullName}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Submitted {activeReq.createdAt.slice(0, 16).replace('T', ' ')} ·{' '}
                    {branchName(activeReq.branchId)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPdfPreviewOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" /> A4 PDF View
                  </button>
                  {isManagerOrAdmin && (
                    <button
                      type="button"
                      onClick={() => setEditMode((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> {editMode ? 'Cancel Edit' : 'Edit Form'}
                    </button>
                  )}
                  {activeUser.role === 'super-admin' && (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(activeReq.id)}
                      className="p-2 text-red-600 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                      aria-label="Delete request"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {confirmDeleteId === activeReq.id && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs text-red-900">
                  <span>Permanently delete {activeReq.referenceNumber}?</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-3 py-1 bg-white border border-slate-300 rounded-md cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(activeReq.id)}
                      className="px-3 py-1 bg-red-600 text-white font-semibold rounded-md cursor-pointer"
                    >
                      Confirm Delete
                    </button>
                  </div>
                </div>
              )}

              {editMode && isManagerOrAdmin ? (
                <form onSubmit={handleSaveEdit} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className={labelCls}>Full Name</label>
                      <input
                        className={inputCls}
                        required
                        value={editForm.fullName}
                        onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Father&apos;s Name</label>
                      <input
                        className={inputCls}
                        required
                        value={editForm.fatherName}
                        onChange={(e) => setEditForm({ ...editForm, fatherName: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>CNIC (13 digits)</label>
                      <input
                        className={`${inputCls} font-mono`}
                        required
                        value={editForm.cnic}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            cnic: normalizeDigits(e.target.value).slice(0, 13),
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Mobile (11 digits)</label>
                      <input
                        className={`${inputCls} font-mono`}
                        required
                        value={editForm.mobile}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            mobile: normalizeDigits(e.target.value).slice(0, 11),
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Email</label>
                      <input
                        className={inputCls}
                        type="email"
                        value={editForm.email}
                        onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Service Type</label>
                      <select
                        className={inputCls}
                        value={editForm.serviceType}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            serviceType: e.target.value as NcrServiceType,
                          })
                        }
                      >
                        {NCR_SERVICE_TYPES.map((st) => (
                          <option key={st.value} value={st.value}>
                            {st.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    {activeUser.role === 'super-admin' && (
                      <div>
                        <label className={labelCls}>Branch</label>
                        <select
                          className={inputCls}
                          value={editForm.branchId}
                          onChange={(e) => setEditForm({ ...editForm, branchId: e.target.value })}
                        >
                          <option value="">Unassigned / HQ</option>
                          {branches.map((b) => (
                            <option key={b.id} value={String(b.id)}>
                              {b.name} ({b.city})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div>
                      <label className={labelCls}>City</label>
                      <input
                        className={inputCls}
                        required
                        value={editForm.city}
                        onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Province</label>
                      <select
                        className={inputCls}
                        value={editForm.province}
                        onChange={(e) => setEditForm({ ...editForm, province: e.target.value })}
                      >
                        {NCR_PROVINCES.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Postal Code</label>
                      <input
                        className={inputCls}
                        value={editForm.postalCode}
                        onChange={(e) => setEditForm({ ...editForm, postalCode: e.target.value })}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className={labelCls}>Complete Address</label>
                      <textarea
                        rows={2}
                        className={inputCls}
                        required
                        value={editForm.address}
                        onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Package Name</label>
                      <input
                        list="ncr-edit-pkgs"
                        className={inputCls}
                        value={editForm.packageName}
                        onChange={(e) => setEditForm({ ...editForm, packageName: e.target.value })}
                      />
                      <datalist id="ncr-edit-pkgs">
                        {packages.map((p) => (
                          <option key={p.id} value={p.name} />
                        ))}
                        <option value="Dedicated Bandwidth (DIA — Custom Quote)" />
                      </datalist>
                    </div>
                    <div>
                      <label className={labelCls}>Payment Method</label>
                      <select
                        className={inputCls}
                        value={editForm.paymentMethod}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            paymentMethod: e.target.value as NcrPaymentMethod,
                          })
                        }
                      >
                        {NCR_PAYMENT_METHODS.map((pm) => (
                          <option key={pm.value} value={pm.value}>
                            {pm.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className={labelCls}>Internal Admin Notes</label>
                      <textarea
                        rows={2}
                        className={inputCls}
                        value={editForm.internalNotes}
                        onChange={(e) =>
                          setEditForm({ ...editForm, internalNotes: e.target.value })
                        }
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Replace CNIC Front (Optional)</label>
                      <input
                        type="file"
                        accept="image/*"
                        className="text-xs"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const dataUrl = await compressImageToDataUrl(file);
                          setEditForm((prev) => ({ ...prev, cnicFrontDataUrl: dataUrl }));
                        }}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Replace CNIC Back (Optional)</label>
                      <input
                        type="file"
                        accept="image/*"
                        className="text-xs"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const dataUrl = await compressImageToDataUrl(file);
                          setEditForm((prev) => ({ ...prev, cnicBackDataUrl: dataUrl }));
                        }}
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditMode(false)}
                      className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" /> Save Changes
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  {/* Details Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 text-xs">
                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                      <div className="text-slate-500">Father&apos;s Name</div>
                      <div className="font-semibold text-slate-900 mt-0.5">{activeReq.fatherName}</div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                      <div className="text-slate-500">CNIC Number</div>
                      <div className="font-mono font-semibold text-slate-900 mt-0.5">
                        {activeReq.cnic}
                      </div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                      <div className="text-slate-500">Mobile</div>
                      <div className="font-mono font-semibold text-slate-900 mt-0.5">
                        {activeReq.mobile}
                      </div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                      <div className="text-slate-500">Email</div>
                      <div className="font-semibold text-slate-900 mt-0.5 break-all">
                        {activeReq.email || '—'}
                      </div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                      <div className="text-slate-500">Service Type</div>
                      <div className="font-semibold text-slate-900 mt-0.5">
                        {serviceLabel(activeReq.serviceType)}
                      </div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                      <div className="text-slate-500">Payment Method</div>
                      <div className="font-semibold text-slate-900 mt-0.5">
                        {paymentLabel(activeReq.paymentMethod)}
                      </div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 sm:col-span-2">
                      <div className="text-slate-500">Complete Address</div>
                      <div className="font-semibold text-slate-900 mt-0.5">
                        {activeReq.address}, {activeReq.city}, {activeReq.province}{' '}
                        {activeReq.postalCode}
                      </div>
                    </div>
                    <div className="p-3 bg-amber-50 rounded-lg border border-amber-200">
                      <div className="text-amber-800">Requested Package</div>
                      <div className="font-semibold text-slate-900 mt-0.5">
                        {activeReq.packageName}
                      </div>
                    </div>
                    {typeof activeReq.gpsLat === 'number' && typeof activeReq.gpsLng === 'number' && (
                      <div className="p-3 bg-blue-50 rounded-lg border border-blue-200 sm:col-span-3 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-blue-800 font-semibold">Premises GPS Coordinates</div>
                          <div className="font-mono text-slate-900 mt-0.5">
                            {activeReq.gpsLat.toFixed(6)}, {activeReq.gpsLng.toFixed(6)}
                            {typeof activeReq.gpsAccuracyMeters === 'number'
                              ? ` (±${Math.round(activeReq.gpsAccuracyMeters)}m)`
                              : ''}
                          </div>
                        </div>
                        <a
                          href={`https://www.google.com/maps?q=${encodeURIComponent(`${activeReq.gpsLat},${activeReq.gpsLng}`)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800"
                        >
                          Open Map Pin
                        </a>
                      </div>
                    )}
                  </div>

                  {/* CNIC Document Previews */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {[
                      { label: 'CNIC Front', src: activeReq.cnicFrontDataUrl },
                      { label: 'CNIC Back', src: activeReq.cnicBackDataUrl },
                    ].map((doc) => (
                      <div
                        key={doc.label}
                        className="border border-slate-200 rounded-xl p-3 bg-slate-50 space-y-2"
                      >
                        <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                          <span>{doc.label}</span>
                          {doc.src && (
                            <button
                              type="button"
                              onClick={() => setLightboxImg({ src: doc.src, title: doc.label })}
                              className="inline-flex items-center gap-1 text-blue-700 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" /> Zoom
                            </button>
                          )}
                        </div>
                        {doc.src ? (
                          <img
                            src={doc.src}
                            alt={doc.label}
                            onClick={() => setLightboxImg({ src: doc.src, title: doc.label })}
                            className="w-full h-36 object-contain bg-white rounded-lg border border-slate-200 cursor-pointer"
                          />
                        ) : (
                          <div className="h-36 flex items-center justify-center text-xs text-slate-400 bg-white rounded-lg border border-dashed border-slate-200">
                            No document image
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Assign as Job to Staff + Staff Status Reply */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-4">
                    {isManagerOrAdmin && (
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                          <UserCheck className="w-4 h-4 text-blue-700" />
                          Assign Installation Job to Staff
                        </div>
                        <select
                          aria-label="Assign NCR Job to Staff"
                          disabled={busy}
                          value={activeReq.assignedToUserId ?? ''}
                          onChange={(e) => handleAssign(e.target.value)}
                          className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg min-w-[200px]"
                        >
                          <option value="">Unassigned</option>
                          {eligibleStaffForActive.map((u) => (
                            <option key={u.id} value={String(u.id)}>
                              {u.name} ({u.role})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <form onSubmit={handleStatusReply} className="space-y-3">
                      <div className="text-xs font-bold text-slate-900">
                        Update Job Status &amp; Staff Reply
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <select
                          className={`${inputCls} sm:col-span-4`}
                          value={replyStatus}
                          onChange={(e) => setReplyStatus(e.target.value as NcrJobStatus)}
                        >
                          {NCR_JOB_STATUS_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                        <input
                          className={`${inputCls} sm:col-span-6`}
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          placeholder="Reply note (e.g. Cleared, delayed due to pole issue, etc.)"
                        />
                        <button
                          type="submit"
                          disabled={busy}
                          className="sm:col-span-2 px-3 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer disabled:opacity-50"
                        >
                          Save Reply
                        </button>
                      </div>
                    </form>

                    {activeReq.internalNotes && (
                      <div className="text-xs text-slate-700 bg-white border border-slate-200 rounded-lg p-2.5">
                        <span className="font-semibold">Admin Notes:</span> {activeReq.internalNotes}
                      </div>
                    )}
                  </div>

                  {/* Chronological Updates Timeline */}
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Job Activity &amp; Staff Replies ({activeReq.updates.length})
                    </h4>
                    <div className="space-y-2 max-h-52 overflow-y-auto">
                      {activeReq.updates.map((upd) => (
                        <div
                          key={upd.id}
                          className="p-3 bg-white border border-slate-200 rounded-lg text-xs flex flex-col gap-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">
                              {upd.actorName} ({upd.actorRole})
                            </span>
                            <span className="font-mono text-[11px] text-slate-500">
                              {upd.createdAt.slice(0, 16).replace('T', ' ')}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${getNcrStatusMeta(upd.status).color}`}
                            >
                              {getNcrStatusMeta(upd.status).label}
                            </span>
                            <span className="text-slate-700">{upd.note}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>

      {/* Image Lightbox Modal */}
      {lightboxImg && (
        <div
          onClick={() => setLightboxImg(null)}
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4 no-print"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-xl max-w-2xl w-full p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-bold text-slate-900">
                {lightboxImg.title}
              </span>
              <button
                type="button"
                onClick={() => setLightboxImg(null)}
                className="p-1 text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={lightboxImg.src}
              alt={lightboxImg.title}
              className="w-full max-h-[75vh] object-contain rounded-lg border border-slate-200"
            />
          </div>
        </div>
      )}

      {/* Strict Single-Page A4 PDF Preview & Print Modal */}
      {pdfPreviewOpen && activeReq && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 overflow-y-auto p-4 flex flex-col items-center gap-4">
          {/* Toolbar (hidden on print) */}
          <div className="no-print sticky top-0 z-10 w-full max-w-[210mm] bg-slate-900 text-white rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-lg">
            <div className="text-xs">
              <div className="font-bold">Strict Single-Page A4 PDF Preview</div>
              <div className="text-slate-300">
                Locked to 210mm × 297mm (A4 portrait) — choose &ldquo;Save as PDF&rdquo; when
                printing.
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePrintA4}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-950 bg-amber-400 rounded-lg hover:bg-amber-300 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Print / Save A4 PDF
              </button>
              <button
                type="button"
                onClick={() => setPdfPreviewOpen(false)}
                className="px-3 py-2 text-xs font-semibold text-white border border-slate-600 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>

          {/* EXACT A4 Sheet (210mm × 297mm, overflow hidden) */}
          <div
            className="ncr-a4-print-sheet bg-white text-slate-900 shadow-2xl border border-slate-300 box-border overflow-hidden flex flex-col justify-between"
            style={{ width: '210mm', height: '297mm', maxHeight: '297mm', padding: '10mm' }}
          >
            <div className="space-y-3 text-[11px] leading-snug">
              {/* Official Header */}
              <div className="flex items-center justify-between border-b-2 border-slate-900 pb-3">
                <div className="flex items-center gap-3">
                  <img
                    src="/brand/nexgen-logo-horizontal.png"
                    alt="NexGen Telecommunication"
                    className="h-10 w-auto object-contain"
                  />
                  <div>
                    <div className="font-display text-base font-bold text-slate-950">
                      New Connection Request (NCR)
                    </div>
                    <div className="text-[10px] text-slate-600">
                      NexGen Telecommunication Pvt Ltd · Licensed by PTA · 0333-500-8893 ·
                      info@nexgentele.com
                    </div>
                  </div>
                </div>
                <div className="text-right font-mono">
                  <div className="text-xs font-bold text-slate-950">
                    {activeReq.referenceNumber}
                  </div>
                  <div className="text-[10px] text-slate-600">
                    Date: {activeReq.createdAt.slice(0, 10)}
                  </div>
                  <div className="text-[10px] font-bold uppercase text-amber-800">
                    {getNcrStatusMeta(activeReq.status).label}
                  </div>
                </div>
              </div>

              {/* Section 1: Personal Info */}
              <div>
                <div className="bg-slate-900 text-amber-300 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider">
                  1. Personal Information
                </div>
                <div className="grid grid-cols-3 border-x border-b border-slate-300 divide-x divide-slate-200">
                  <div className="p-2">
                    <div className="text-[9px] uppercase text-slate-500">Full Name</div>
                    <div className="font-bold text-slate-900">{activeReq.fullName}</div>
                  </div>
                  <div className="p-2">
                    <div className="text-[9px] uppercase text-slate-500">Father&apos;s Name</div>
                    <div className="font-semibold text-slate-900">{activeReq.fatherName}</div>
                  </div>
                  <div className="p-2">
                    <div className="text-[9px] uppercase text-slate-500">CNIC Number</div>
                    <div className="font-mono font-bold text-slate-900">{activeReq.cnic}</div>
                  </div>
                </div>
                <div className="grid grid-cols-3 border-x border-b border-slate-300 divide-x divide-slate-200">
                  <div className="p-2">
                    <div className="text-[9px] uppercase text-slate-500">Mobile Number</div>
                    <div className="font-mono font-semibold text-slate-900">{activeReq.mobile}</div>
                  </div>
                  <div className="p-2">
                    <div className="text-[9px] uppercase text-slate-500">Email Address</div>
                    <div className="font-medium text-slate-900 truncate">
                      {activeReq.email || '—'}
                    </div>
                  </div>
                  <div className="p-2">
                    <div className="text-[9px] uppercase text-slate-500">Service Type</div>
                    <div className="font-semibold text-slate-900">
                      {serviceLabel(activeReq.serviceType)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Section 2: Address */}
              <div>
                <div className="bg-slate-900 text-amber-300 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider">
                  2. Installation Address
                </div>
                <div className="grid grid-cols-4 border-x border-b border-slate-300 divide-x divide-slate-200">
                  <div className="p-2">
                    <div className="text-[9px] uppercase text-slate-500">Branch</div>
                    <div className="font-semibold">{branchName(activeReq.branchId)}</div>
                  </div>
                  <div className="p-2">
                    <div className="text-[9px] uppercase text-slate-500">City</div>
                    <div className="font-semibold">{activeReq.city}</div>
                  </div>
                  <div className="p-2">
                    <div className="text-[9px] uppercase text-slate-500">Province</div>
                    <div className="font-semibold">{activeReq.province}</div>
                  </div>
                  <div className="p-2">
                    <div className="text-[9px] uppercase text-slate-500">Postal Code</div>
                    <div className="font-mono">{activeReq.postalCode || '—'}</div>
                  </div>
                </div>
                <div className="border-x border-b border-slate-300 p-2">
                  <div className="text-[9px] uppercase text-slate-500">Complete Address</div>
                  <div className="font-medium text-slate-900">{activeReq.address}</div>
                </div>
              </div>

              {/* Section 3: Service & Payment */}
              <div>
                <div className="bg-slate-900 text-amber-300 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider">
                  3. Service Package &amp; Billing
                </div>
                <div className="grid grid-cols-2 border-x border-b border-slate-300 divide-x divide-slate-200">
                  <div className="p-2">
                    <div className="text-[9px] uppercase text-slate-500">Selected Package</div>
                    <div className="font-bold text-slate-900">{activeReq.packageName}</div>
                  </div>
                  <div className="p-2">
                    <div className="text-[9px] uppercase text-slate-500">Payment Method</div>
                    <div className="font-semibold text-slate-900">
                      {paymentLabel(activeReq.paymentMethod)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Section 4: CNIC Copies */}
              <div>
                <div className="bg-slate-900 text-amber-300 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider">
                  4. Identity Document Verification (CNIC Front &amp; Back)
                </div>
                <div className="grid grid-cols-2 gap-3 border-x border-b border-slate-300 p-2.5">
                  <div className="border border-slate-200 rounded p-1.5 text-center">
                    <div className="text-[9px] font-bold uppercase text-slate-500 mb-1">
                      CNIC Front
                    </div>
                    {activeReq.cnicFrontDataUrl ? (
                      <img
                        src={activeReq.cnicFrontDataUrl}
                        alt="CNIC Front"
                        className="w-full h-[54mm] object-contain bg-slate-50"
                      />
                    ) : (
                      <div className="h-[54mm] flex items-center justify-center text-slate-400">
                        Not Attached
                      </div>
                    )}
                  </div>
                  <div className="border border-slate-200 rounded p-1.5 text-center">
                    <div className="text-[9px] font-bold uppercase text-slate-500 mb-1">
                      CNIC Back
                    </div>
                    {activeReq.cnicBackDataUrl ? (
                      <img
                        src={activeReq.cnicBackDataUrl}
                        alt="CNIC Back"
                        className="w-full h-[54mm] object-contain bg-slate-50"
                      />
                    ) : (
                      <div className="h-[54mm] flex items-center justify-center text-slate-400">
                        Not Attached
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Section 5: Staff Assignment & Remarks */}
              <div>
                <div className="bg-slate-900 text-amber-300 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider">
                  5. Official Assignment &amp; Remarks
                </div>
                <div className="grid grid-cols-2 border-x border-b border-slate-300 divide-x divide-slate-200">
                  <div className="p-2">
                    <div className="text-[9px] uppercase text-slate-500">Assigned Staff</div>
                    <div className="font-semibold">
                      {activeReq.assignedToName || 'Pending Assignment'}
                    </div>
                  </div>
                  <div className="p-2">
                    <div className="text-[9px] uppercase text-slate-500">Latest Status</div>
                    <div className="font-semibold">
                      {getNcrStatusMeta(activeReq.status).label}
                    </div>
                  </div>
                </div>
                <div className="border-x border-b border-slate-300 p-2 min-h-[16mm]">
                  <div className="text-[9px] uppercase text-slate-500">Staff / Admin Remarks</div>
                  <div className="text-slate-800 mt-0.5">
                    {activeReq.staffRemarks || activeReq.internalNotes || '—'}
                  </div>
                </div>
              </div>

              {/* Undertaking */}
              <div className="border border-slate-300 bg-slate-50 p-2 text-[9.5px] text-slate-700 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>
                  Applicant confirmed agreement to NexGen Telecommunication Terms &amp; Conditions
                  (Service Agreement, Payment Terms, Service Quality, Data Privacy &amp;
                  Termination).
                </span>
              </div>
            </div>

            {/* Signatures pinned to bottom of single A4 page */}
            <div className="pt-4 border-t border-slate-300 grid grid-cols-3 gap-6 text-[10px] text-center">
              <div>
                <div className="h-8 border-b border-slate-500" />
                <div className="mt-1 font-semibold">Applicant Signature</div>
              </div>
              <div>
                <div className="h-8 border-b border-slate-500" />
                <div className="mt-1 font-semibold">Field / Installation Officer</div>
              </div>
              <div>
                <div className="h-8 border-b border-slate-500" />
                <div className="mt-1 font-semibold">Branch Manager / Admin</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
