import React, { useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  CreditCard,
  History,
  MessageSquare,
  Printer,
  Send,
  ShieldCheck,
  User as UserIcon,
  Wifi,
  X,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import {
  calculateProratedPackageChange,
  checkCoverageMatch,
  formatCurrencyPKR,
  resolveCustomerConnectionState,
} from '../shared/ispRules';
import { getComplaintStatusMeta } from '../shared/ncr';
import { BandwidthUsageCharts } from './BandwidthUsageCharts';
import { CustomerProfileGate } from './CustomerProfileGate';
import { PrintableInvoiceModal } from './PrintableInvoiceModal';
import type {
  AuditLog,
  Branch,
  Complaint,
  ComplaintMessage,
  CoverageArea,
  Customer,
  Invoice,
  Package,
  PackageChangeRequest,
  PaymentMethod,
  PaymentRecord,
  RadiusSession,
  WalletProvider,
} from '../shared/types';

interface CustomerPortalProps {
  activeUserId: number;
  customer: Customer | undefined;
  branch: Branch | undefined;
  branches?: Branch[];
  packages: Package[];
  invoices: Invoice[];
  paymentRecords?: PaymentRecord[];
  packageChangeRequests?: PackageChangeRequest[];
  auditLogs?: AuditLog[];
  complaints: Complaint[];
  complaintMessages: ComplaintMessage[];
  radiusSessions: RadiusSession[];
  coverageAreas: CoverageArea[];
  onRefresh: () => Promise<void>;
  onSwitchPublic: () => void;
}

export const CustomerPortal: React.FC<CustomerPortalProps> = ({
  activeUserId,
  customer,
  branch,
  branches = [],
  packages,
  invoices,
  paymentRecords = [],
  packageChangeRequests = [],
  auditLogs = [],
  complaints,
  complaintMessages,
  radiusSessions,
  coverageAreas,
  onRefresh,
  onSwitchPublic,
}) => {
  const [payingInvoiceId, setPayingInvoiceId] = useState<number | null>(null);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod>('jazzcash');
  const [paymentBanner, setPaymentBanner] = useState<string | null>(null);
  const [printInvoice, setPrintInvoice] = useState<Invoice | null>(null);
  const [historyTab, setHistoryTab] = useState<'invoices' | 'payments' | 'packages' | 'activity'>('invoices');

  const [changeModalPkg, setChangeModalPkg] = useState<Package | null>(null);
  const [walletProvider, setWalletProvider] = useState<WalletProvider>('easypaisa');
  const [accountIdentifier, setAccountIdentifier] = useState('');
  const [changeBusy, setChangeBusy] = useState(false);
  const [changeError, setChangeError] = useState<string | null>(null);
  const [confirmingReqId, setConfirmingReqId] = useState<number | null>(null);

  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [selectedComplaintId, setSelectedComplaintId] = useState<number | null>(
    complaints[0]?.id ?? null
  );
  const [chatText, setChatText] = useState('');
  const [coverageQuery, setCoverageQuery] = useState('');
  const [upgradeMessage, setUpgradeMessage] = useState<string | null>(null);

  if (!customer) {
    return (
      <div className="mx-auto max-w-4xl px-6 py-12">
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <h2 className="font-display text-xl font-semibold text-slate-900">
            No Customer Account Linked
          </h2>
          <p className="text-sm text-slate-600 mt-2">
            Switch to an approved customer account or register on the public portal.
          </p>
          <button
            type="button"
            onClick={onSwitchPublic}
            className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg cursor-pointer"
          >
            Go to Public Website
          </button>
        </div>
      </div>
    );
  }

  const currentPkg = packages.find((p) => p.id === customer.packageId);
  const connectionState = resolveCustomerConnectionState(customer, invoices, radiusSessions);
  const outstandingTotal = invoices
    .filter((i) => i.status === 'issued' || i.status === 'overdue')
    .reduce((sum, i) => sum + i.totalAmount, 0);
  const activeComplaint =
    complaints.find((c) => c.id === selectedComplaintId) ?? complaints[0] ?? null;
  const activeMessages = activeComplaint
    ? complaintMessages.filter((m) => m.complaintId === activeComplaint.id)
    : [];
  const coverageResult = checkCoverageMatch(coverageAreas, coverageQuery);

  const handlePayInvoice = async (invoiceId: number) => {
    setPayingInvoiceId(invoiceId);
    setPaymentBanner(null);
    try {
      const res = await apiRequest<{
        transactionId: string;
        newExpiry: string;
      }>(
        `/api/invoices/${invoiceId}/pay`,
        {
          method: 'POST',
          body: JSON.stringify({ paymentMethod: selectedMethod }),
        },
        activeUserId
      );
      setPaymentBanner(
        `Payment confirmed (${res.transactionId}). RADIUS connection auto-recharged until ${res.newExpiry}.`
      );
      await onRefresh();
    } finally {
      setPayingInvoiceId(null);
    }
  };

  const handleSubmitComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !description.trim()) return;
    const created = await apiRequest<Complaint>(
      '/api/complaints',
      {
        method: 'POST',
        body: JSON.stringify({
          customerId: customer.id,
          subject,
          description,
          priority,
        }),
      },
      activeUserId
    );
    setSubject('');
    setDescription('');
    setSelectedComplaintId(created.id);
    await onRefresh();
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeComplaint || !chatText.trim()) return;
    await apiRequest(
      `/api/complaints/${activeComplaint.id}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({ message: chatText }),
      },
      activeUserId
    );
    setChatText('');
    await onRefresh();
  };

  const availableBranchPackages = packages.filter(
    (p) =>
      p.isActive !== false &&
      p.id !== customer.packageId &&
      (p.branchId === null || p.branchId === customer.branchId)
  );
  const pendingMpinRequests = packageChangeRequests.filter((r) => r.status === 'pending_mpin');

  const handleOpenPackageChange = (pkg: Package) => {
    setChangeModalPkg(pkg);
    setChangeError(null);
    setAccountIdentifier(customer.phone || '');
  };

  const handleSubmitPackageChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!changeModalPkg) return;
    setChangeBusy(true);
    setChangeError(null);
    try {
      const res = await apiRequest<{ request: PackageChangeRequest }>(
        '/api/customer/package-change',
        {
          method: 'POST',
          body: JSON.stringify({
            newPackageId: changeModalPkg.id,
            paymentProvider: walletProvider,
            accountIdentifier: accountIdentifier.trim(),
          }),
        },
        activeUserId
      );
      setUpgradeMessage(res.request.statusNote);
      setChangeModalPkg(null);
      setHistoryTab('packages');
      await onRefresh();
    } catch (err) {
      setChangeError(err instanceof Error ? err.message : 'Package change request failed.');
    } finally {
      setChangeBusy(false);
    }
  };

  const handleConfirmMpin = async (reqId: number, decision: 'approved' | 'rejected') => {
    setConfirmingReqId(reqId);
    setPaymentBanner(null);
    try {
      await apiRequest(
        `/api/customer/package-change/${reqId}/confirm-mpin`,
        {
          method: 'POST',
          body: JSON.stringify({ decision }),
        },
        activeUserId
      );
      setPaymentBanner(
        decision === 'approved'
          ? 'MPIN/FPIN authorization confirmed. Your package has been updated.'
          : 'Package change payment request cancelled.'
      );
      await onRefresh();
    } catch (err) {
      setPaymentBanner(err instanceof Error ? err.message : 'Could not update request status.');
    } finally {
      setConfirmingReqId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Customer Header Summary */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div className="w-14 h-14 rounded-full bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
            {customer.avatarDataUrl ? (
              <img
                src={customer.avatarDataUrl}
                alt={customer.name}
                className="w-full h-full object-cover"
              />
            ) : (
              <UserIcon className="w-6 h-6 text-slate-400" />
            )}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-mono text-slate-500 truncate">
              Customer ID: {customer.customerCode} · {branch?.name} · {customer.connectionType}
            </div>
            <h1 className="font-display text-2xl font-bold text-slate-900 mt-0.5 truncate">
              {customer.name}
            </h1>
            <p className="text-sm text-slate-600 mt-0.5 truncate">{customer.address}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <div className="text-xs text-slate-500">Active Plan</div>
            <div className="text-sm font-semibold text-slate-900">
              {currentPkg?.name ?? 'Standard Fiber'} ({currentPkg?.speedMbps ?? 0} Mbps)
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">RADIUS Validity</div>
            <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {customer.radiusExpiry}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Connection Status</div>
            <div className="mt-0.5">
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-xs font-semibold ${connectionState.badgeClass}`}
              >
                {connectionState.label}
              </span>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Balance Due</div>
            <div className="font-mono text-base font-bold text-slate-900 tabular-nums">
              {formatCurrencyPKR(outstandingTotal)}
            </div>
          </div>
        </div>
      </div>

      {/* Connection Lifecycle Steps */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs">
          {(['requested', 'in_process', 'active'] as const).map((step, idx) => {
            const labels = { requested: '1. Requested', in_process: '2. In Process', active: '3. Active' };
            const currentOrder =
              connectionState.phase === 'active' ? 2 : connectionState.phase === 'in_process' ? 1 : 0;
            const done = idx < currentOrder;
            const current = idx === currentOrder;
            return (
              <React.Fragment key={step}>
                <span
                  className={`px-2.5 py-1 rounded-md font-semibold border ${
                    current
                      ? 'bg-slate-900 text-white border-slate-900'
                      : done
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-50 text-slate-400 border-slate-200'
                  }`}
                >
                  {labels[step]}
                </span>
                {idx < 2 && <span className="text-slate-300">→</span>}
              </React.Fragment>
            );
          })}
        </div>
        <p className="text-xs text-slate-600">{connectionState.detail}</p>
      </div>

      {paymentBanner && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{paymentBanner}</span>
        </div>
      )}

      <CustomerProfileGate
        customer={customer}
        branches={branches.length > 0 ? branches : branch ? [branch] : []}
        packages={packages}
        onRefresh={onRefresh}
      />

      <BandwidthUsageCharts
        sessions={radiusSessions}
        title="Your Bandwidth Usage"
        subtitle={`Daily and monthly data consumption for PPPoE/RADIUS account ${customer.radiusUsername}.`}
        compact
      />

      {/* Pending MPIN/FPIN Authorization Alerts */}
      {pendingMpinRequests.length > 0 && (
        <div className="space-y-2.5">
          {pendingMpinRequests.map((req) => (
            <div
              key={req.id}
              className="p-4 bg-amber-50 border border-amber-300 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-amber-700" />
                  <span className="text-xs font-bold text-amber-950">
                    Action Required: Approve {formatCurrencyPKR(req.proratedCharge)} in{' '}
                    {req.paymentProvider.toUpperCase()} App
                  </span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white border border-amber-300 text-amber-900">
                    {req.gatewayMode === 'live' ? 'LIVE GATEWAY' : 'SANDBOX — AWAITING GATEWAY'}
                  </span>
                </div>
                <p className="text-xs text-amber-900">
                  {req.fromPackageName} → {req.toPackageName} ({req.daysRemaining} days left) ·
                  Ref <span className="font-mono font-semibold">{req.mpinRequestRef}</span> ·
                  Account <span className="font-mono">{req.accountIdentifier}</span>
                </p>
                <p className="text-[11px] text-amber-800">{req.statusNote}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={confirmingReqId === req.id}
                  onClick={() => void handleConfirmMpin(req.id, 'approved')}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  Confirm MPIN Approved
                </button>
                <button
                  type="button"
                  disabled={confirmingReqId === req.id}
                  onClick={() => void handleConfirmMpin(req.id, 'rejected')}
                  className="px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* History Hub: Invoices, Payments, Package Changes, Activity Log */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 flex items-center gap-2">
              <History className="w-4 h-4 text-blue-700" />
              Billing, Payments &amp; Activity History
            </h2>
            <p className="text-xs text-slate-500">
              Complete record of invoices, payments, plan changes, and account logs for{' '}
              {customer.customerCode}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-lg">
            {(
              [
                { id: 'invoices', label: `Invoices (${invoices.length})` },
                { id: 'payments', label: `Payments (${paymentRecords.length})` },
                { id: 'packages', label: `Package Changes (${packageChangeRequests.length})` },
                { id: 'activity', label: `Activity Log (${auditLogs.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setHistoryTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  historyTab === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {historyTab === 'invoices' && (
          <>
            <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-600">
                Payments route directly to {branch?.name} (
                {branch?.paymentGateway.jazzcashMerchantId || 'Configured Gateway'}).
              </span>
              <div className="flex items-center gap-2">
                <label htmlFor="portal-gw" className="text-xs text-slate-600">
                  Gateway:
                </label>
                <select
                  id="portal-gw"
                  value={selectedMethod}
                  onChange={(e) => setSelectedMethod(e.target.value as PaymentMethod)}
                  className="px-3 py-1 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="jazzcash">JazzCash</option>
                  <option value="easypaisa">EasyPaisa</option>
                  <option value="bank">Bank Transfer API</option>
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4 whitespace-nowrap">Invoice Number</th>
                    <th className="py-3 px-4 whitespace-nowrap">Month</th>
                    <th className="py-3 px-4 whitespace-nowrap">Due Date</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Amount</th>
                    <th className="py-3 px-4 whitespace-nowrap">Status</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invoices.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 px-4 text-center text-xs text-slate-500">
                        No invoices generated yet.
                      </td>
                    </tr>
                  ) : (
                    invoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                          {inv.invoiceNumber}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          {inv.billingMonth}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          {inv.dueDate}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatCurrencyPKR(inv.totalAmount)}
                        </td>
                        <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                          <span
                            className={
                              inv.status === 'paid'
                                ? 'text-emerald-700'
                                : inv.status === 'overdue'
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                            }
                          >
                            {inv.status.toUpperCase()}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setPrintInvoice(inv)}
                              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-100 cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <Printer className="w-3.5 h-3.5" /> Receipt
                            </button>
                            {inv.status !== 'paid' && (
                              <button
                                type="button"
                                disabled={payingInvoiceId === inv.id}
                                onClick={() => handlePayInvoice(inv.id)}
                                className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-50 cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                              >
                                <CreditCard className="w-3.5 h-3.5" />
                                {payingInvoiceId === inv.id ? 'Processing...' : 'Pay Now'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}

        {historyTab === 'payments' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Purpose</th>
                  <th className="py-3 px-4">Method</th>
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {paymentRecords.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 px-4 text-center text-slate-500">
                      No payment records yet.
                    </td>
                  </tr>
                ) : (
                  paymentRecords.map((rec) => (
                    <tr key={rec.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {rec.createdAt.slice(0, 16).replace('T', ' ')}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 capitalize">
                          {rec.purpose.replace(/_/g, ' ')}
                        </div>
                        <div className="text-[11px] text-slate-500">{rec.notes}</div>
                      </td>
                      <td className="py-3 px-4 uppercase font-mono text-slate-700">
                        {rec.method}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                        {rec.transactionRef}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrencyPKR(rec.amount)}
                      </td>
                      <td className="py-3 px-4 uppercase font-semibold whitespace-nowrap">
                        <span
                          className={
                            rec.status === 'completed' || rec.status === 'credited'
                              ? 'text-emerald-700'
                              : rec.status === 'failed'
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }
                        >
                          {rec.status.replace(/_/g, ' ')}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {historyTab === 'packages' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Requested</th>
                  <th className="py-3 px-4">Change</th>
                  <th className="py-3 px-4">Proration</th>
                  <th className="py-3 px-4">Provider / Ref</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {packageChangeRequests.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 px-4 text-center text-slate-500">
                      No package upgrades or downgrades requested yet.
                    </td>
                  </tr>
                ) : (
                  packageChangeRequests.map((req) => (
                    <tr key={req.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {req.requestedAt.slice(0, 16).replace('T', ' ')}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">
                          {req.fromPackageName} → {req.toPackageName}
                        </div>
                        <div className="text-[11px] text-slate-500 capitalize">
                          {req.changeType} · {req.daysRemaining} days left in cycle
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono whitespace-nowrap">
                        {req.proratedCharge > 0 ? (
                          <span className="text-slate-900 font-semibold">
                            Pay {formatCurrencyPKR(req.proratedCharge)}
                          </span>
                        ) : (
                          <span className="text-emerald-700 font-semibold">
                            Credit {formatCurrencyPKR(req.creditAmount)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="uppercase font-mono text-slate-700">
                          {req.paymentProvider} · {req.mpinRequestRef}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {req.gatewayMode === 'live' ? 'Live Gateway' : 'Sandbox Awaiting Gateway'}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded font-semibold uppercase text-[10px] border ${
                            req.status === 'approved' || req.status === 'credit_applied'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : req.status === 'rejected'
                                ? 'bg-red-50 text-red-700 border-red-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {req.status.replace(/_/g, ' ')}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {historyTab === 'activity' && (
          <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
            {auditLogs.length === 0 ? (
              <div className="py-6 px-4 text-center text-xs text-slate-500">
                No account activity recorded yet.
              </div>
            ) : (
              auditLogs.map((log) => (
                <div key={log.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold text-slate-900 mr-2">
                      {log.action.replace(/_/g, ' ')}
                    </span>
                    <span className="text-slate-600">{log.details}</span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                    {log.createdAt.slice(0, 16).replace('T', ' ')}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </section>

      {/* Complaints & Live Branch Chat */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Submit Technical Complaint
          </h2>
          <form onSubmit={handleSubmitComplaint} className="mt-4 space-y-3">
            <div>
              <label htmlFor="cmp-subj" className="block text-xs font-medium text-slate-700 mb-1">
                Subject
              </label>
              <input
                id="cmp-subj"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. High latency or red LOS light"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="cmp-prio" className="block text-xs font-medium text-slate-700 mb-1">
                Priority
              </label>
              <select
                id="cmp-prio"
                value={priority}
                onChange={(e) => setPriority(e.target.value as 'low' | 'medium' | 'high')}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
            <div>
              <label htmlFor="cmp-desc" className="block text-xs font-medium text-slate-700 mb-1">
                Description
              </label>
              <textarea
                id="cmp-desc"
                required
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe what you observe on your ONU/router..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              className="w-full px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              Open Support Ticket
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-200">
            <h3 className="text-xs font-semibold text-slate-500 mb-2">
              Your Tickets ({complaints.length})
            </h3>
            {complaints.length === 0 ? (
              <p className="text-xs text-slate-500">No complaints submitted yet.</p>
            ) : (
              <div className="space-y-2">
                {complaints.map((c) => {
                  const meta = getComplaintStatusMeta(c.status);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedComplaintId(c.id)}
                      className={`w-full text-left p-3 rounded-lg border text-sm cursor-pointer transition-colors ${
                        activeComplaint?.id === c.id
                          ? 'border-blue-600 bg-blue-50/50'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-medium text-slate-900">{c.subject}</div>
                        <span
                          className={`px-2 py-0.5 text-[10px] font-semibold border rounded-md whitespace-nowrap shrink-0 ${meta.color}`}
                        >
                          {meta.label}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-1">
                        Ticket #{c.id} · Priority: {c.priority}
                      </div>
                      {c.staffLastReply && (
                        <div className="text-[11px] text-slate-700 mt-1 line-clamp-1 italic">
                          Update: {c.staffLastReply}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <div className="pb-4 border-b border-slate-200 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900 flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-blue-700" />
                  In-App Branch Support Chat
                </h2>
                <p className="text-xs text-slate-500">
                  {activeComplaint
                    ? `Ticket #${activeComplaint.id}: ${activeComplaint.subject}`
                    : 'Select or open a ticket to chat with branch technical staff.'}
                </p>
              </div>
              {activeComplaint && (
                <span
                  className={`px-2.5 py-1 text-xs font-semibold border rounded-md ${
                    getComplaintStatusMeta(activeComplaint.status).color
                  }`}
                >
                  {getComplaintStatusMeta(activeComplaint.status).label}
                </span>
              )}
            </div>

            {activeComplaint?.staffLastReply && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span className="font-semibold text-slate-700 inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" /> Latest Staff Status Update
                  </span>
                  <span>
                    {activeComplaint.staffUpdatedByName ?? 'Branch Staff'}
                    {activeComplaint.staffUpdatedAt
                      ? ` · ${activeComplaint.staffUpdatedAt.slice(0, 16).replace('T', ' ')}`
                      : ''}
                  </span>
                </div>
                <p className="text-slate-900 font-medium">{activeComplaint.staffLastReply}</p>
              </div>
            )}
          </div>

          <div className="flex-1 py-4 space-y-3 min-h-[240px] max-h-[340px] overflow-y-auto">
            {activeMessages.length === 0 ? (
              <p className="text-sm text-slate-500">No messages in this ticket yet.</p>
            ) : (
              activeMessages.map((m) => (
                <div
                  key={m.id}
                  className={`p-3 rounded-lg text-sm max-w-[85%] ${
                    m.senderType === 'customer'
                      ? 'ml-auto bg-blue-700 text-white'
                      : 'bg-slate-100 text-slate-900'
                  }`}
                >
                  <div className="text-[11px] opacity-80 mb-1">
                    {m.senderName} · {m.createdAt.slice(0, 16).replace('T', ' ')}
                  </div>
                  <p>{m.message}</p>
                </div>
              ))
            )}
          </div>

          {activeComplaint && (
            <form onSubmit={handleSendChat} className="pt-3 border-t border-slate-200 flex gap-2">
              <input
                type="text"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Write a reply to your branch NOC engineer..."
                className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer inline-flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" /> Send
              </button>
            </form>
          )}
        </section>
      </div>

      {/* Coverage Check & Package Upgrade */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="font-display text-lg font-semibold text-slate-900 flex items-center gap-2">
            <Wifi className="w-4 h-4 text-blue-700" />
            Service Coverage Lookup
          </h2>
          <input
            type="text"
            value={coverageQuery}
            onChange={(e) => setCoverageQuery(e.target.value)}
            placeholder="Search city or neighborhood..."
            className="mt-3 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          {coverageQuery.trim() && (
            <p className="mt-3 text-sm text-slate-700">
              Status:{' '}
              <span className="font-semibold uppercase">
                {coverageResult.availability.replace('_', ' ')}
              </span>
              {coverageResult.matches.length > 0 &&
                ` — ${coverageResult.matches.map((m) => m.areaName).join(', ')}`}
            </p>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Upgrade or Downgrade Package
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Prorated automatically based on remaining days until {customer.radiusExpiry}. Upgrades
            send an MPIN/FPIN request to EasyPaisa, JazzCash, or your Bank app.
          </p>
          {upgradeMessage && (
            <div className="mt-3 p-2.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
              {upgradeMessage}
            </div>
          )}
          <div className="mt-3 space-y-2 max-h-72 overflow-y-auto">
            {availableBranchPackages.map((pkg) => {
              const isUpgrade = pkg.price > (currentPkg?.price ?? 0);
              return (
                <div
                  key={pkg.id}
                  className="flex items-center justify-between gap-2 p-3 border border-slate-200 rounded-lg text-sm"
                >
                  <div>
                    <div className="font-medium text-slate-900 flex items-center gap-1.5">
                      {isUpgrade ? (
                        <ArrowUpRight className="w-3.5 h-3.5 text-blue-700" />
                      ) : (
                        <ArrowDownRight className="w-3.5 h-3.5 text-emerald-700" />
                      )}
                      {pkg.name}
                    </div>
                    <div className="text-xs text-slate-500 font-mono">
                      {pkg.speedMbps} Mbps · {formatCurrencyPKR(pkg.price)}/mo
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpenPackageChange(pkg)}
                    className={`px-3 py-1.5 text-xs font-semibold border rounded-lg cursor-pointer whitespace-nowrap ${
                      isUpgrade
                        ? 'text-blue-700 border-blue-200 hover:bg-blue-50'
                        : 'text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                    }`}
                  >
                    {isUpgrade ? 'Upgrade Plan' : 'Downgrade Plan'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Prorated Package Change Modal */}
      {changeModalPkg && currentPkg && (() => {
        const preview = calculateProratedPackageChange(
          currentPkg.price,
          changeModalPkg.price,
          customer.radiusExpiry,
          currentPkg.validityDays || 30
        );
        return (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900">
                    Confirm Package {preview.changeType === 'upgrade' ? 'Upgrade' : 'Switch'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {currentPkg.name} → {changeModalPkg.name}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setChangeModalPkg(null)}
                  className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleSubmitPackageChange} className="p-5 space-y-4">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Days Remaining in Cycle</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {preview.daysRemaining} / {preview.cycleDays} days
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Current Plan Credit</span>
                    <span className="font-mono text-slate-800">
                      {formatCurrencyPKR(preview.unusedCurrentValue)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">New Plan (Remaining Days)</span>
                    <span className="font-mono text-slate-800">
                      {formatCurrencyPKR(preview.newRemainingCost)}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-slate-200 flex justify-between font-bold text-sm">
                    <span>{preview.proratedCharge > 0 ? 'Prorated Payable Now' : 'Credit to Account'}</span>
                    <span className={preview.proratedCharge > 0 ? 'text-blue-700 font-mono' : 'text-emerald-700 font-mono'}>
                      {formatCurrencyPKR(
                        preview.proratedCharge > 0 ? preview.proratedCharge : preview.creditAmount
                      )}
                    </span>
                  </div>
                </div>

                {preview.proratedCharge > 0 && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Send MPIN/FPIN Request To
                      </label>
                      <select
                        value={walletProvider}
                        onChange={(e) => setWalletProvider(e.target.value as WalletProvider)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="easypaisa">EasyPaisa Mobile Wallet</option>
                        <option value="jazzcash">JazzCash Mobile Wallet</option>
                        <option value="bank">Bank Account / Raast App</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {walletProvider === 'bank'
                          ? 'Bank Account / IBAN'
                          : `${walletProvider === 'easypaisa' ? 'EasyPaisa' : 'JazzCash'} Mobile Number`}
                      </label>
                      <input
                        required
                        value={accountIdentifier}
                        onChange={(e) => setAccountIdentifier(e.target.value)}
                        placeholder={walletProvider === 'bank' ? 'PK00XXXX...' : '03XXXXXXXXX'}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                      />
                    </div>
                  </>
                )}

                {changeError && (
                  <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                    {changeError}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setChangeModalPkg(null)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={changeBusy}
                    className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                  >
                    {changeBusy
                      ? 'Submitting...'
                      : preview.proratedCharge > 0
                        ? `Send ${walletProvider.toUpperCase()} MPIN Request`
                        : 'Apply Switch & Credit'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Printable A4 Invoice Modal */}
      {printInvoice && (
        <PrintableInvoiceModal
          invoice={printInvoice}
          customer={customer}
          branch={branch}
          pkg={currentPkg}
          onClose={() => setPrintInvoice(null)}
        />
      )}
    </div>
  );
};
