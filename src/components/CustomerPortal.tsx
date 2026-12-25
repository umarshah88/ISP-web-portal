import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  MessageSquare,
  Printer,
  Send,
  Wifi,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { checkCoverageMatch, formatCurrencyPKR } from '../shared/ispRules';
import { getComplaintStatusMeta } from '../shared/ncr';
import { CustomerProfileGate } from './CustomerProfileGate';
import type {
  Branch,
  Complaint,
  ComplaintMessage,
  CoverageArea,
  Customer,
  Invoice,
  Package,
  PaymentMethod,
  RadiusSession,
} from '../shared/types';

interface CustomerPortalProps {
  activeUserId: number;
  customer: Customer | undefined;
  branch: Branch | undefined;
  branches?: Branch[];
  packages: Package[];
  invoices: Invoice[];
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
  const activeSession = radiusSessions.find((s) => s.status === 'active');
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

  const handleRequestUpgrade = async (pkg: Package) => {
    await apiRequest('/api/leads', {
      method: 'POST',
      body: JSON.stringify({
        branchId: customer.branchId,
        name: customer.name,
        phone: customer.phone,
        email: customer.email,
        address: customer.address,
        source: 'online',
        notes: `Package upgrade request from ${customer.customerCode} to ${pkg.name}`,
      }),
    });
    setUpgradeMessage(`Upgrade request to ${pkg.name} sent to ${branch?.name ?? 'your branch'}.`);
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      {/* Customer Header Summary */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-mono text-slate-500">
            Customer ID: {customer.customerCode} · {branch?.name} · {customer.connectionType}
          </div>
          <h1 className="font-display text-2xl font-bold text-slate-900 mt-1">
            {customer.name}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">{customer.address}</p>
        </div>
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <div className="text-xs text-slate-500">Active Plan</div>
            <div className="text-sm font-semibold text-slate-900">
              {currentPkg?.name ?? 'Standard Fiber'} ({currentPkg?.speedMbps} Mbps)
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">RADIUS Validity</div>
            <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {customer.radiusExpiry}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Connection</div>
            <div
              className={`text-sm font-semibold ${
                customer.status === 'active' ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              {customer.status.toUpperCase()} {activeSession ? '· Online' : '· Offline'}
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

      {/* Invoices & Online Payment */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Invoices & Online Billing
            </h2>
            <p className="text-xs text-slate-500">
              Payments route directly to {branch?.name} ({branch?.paymentGateway.jazzcashMerchantId || 'Configured Gateway'}).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="portal-gw" className="text-xs text-slate-600">
              Gateway:
            </label>
            <select
              id="portal-gw"
              value={selectedMethod}
              onChange={(e) => setSelectedMethod(e.target.value as PaymentMethod)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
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
              {invoices.map((inv) => (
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
              ))}
            </tbody>
          </table>
        </div>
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
            Request Package Upgrade
          </h2>
          {upgradeMessage && (
            <div className="mt-2 p-2.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
              {upgradeMessage}
            </div>
          )}
          <div className="mt-3 space-y-2">
            {packages
              .filter((p) => p.id !== customer.packageId)
              .slice(0, 3)
              .map((pkg) => (
                <div
                  key={pkg.id}
                  className="flex items-center justify-between p-3 border border-slate-200 rounded-lg text-sm"
                >
                  <div>
                    <div className="font-medium text-slate-900">{pkg.name}</div>
                    <div className="text-xs text-slate-500 font-mono">
                      {pkg.speedMbps} Mbps · {formatCurrencyPKR(pkg.price)}/mo
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRequestUpgrade(pkg)}
                    className="px-3 py-1.5 text-xs font-semibold text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-50 cursor-pointer"
                  >
                    Request Upgrade
                  </button>
                </div>
              ))}
          </div>
        </section>
      </div>

      {/* Printable Receipt Modal */}
      {printInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full p-6 border border-slate-200 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  NexGen Telecommunication Pvt Ltd
                </h3>
                <p className="text-xs text-slate-500">
                  {branch?.name} · {branch?.address}
                </p>
              </div>
              <span className="font-mono text-xs font-semibold text-slate-700">
                {printInvoice.invoiceNumber}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <span className="text-xs text-slate-500 block">Customer</span>
                <span className="font-semibold">{customer.name}</span>
                <span className="block font-mono text-xs text-slate-500">
                  {customer.customerCode}
                </span>
              </div>
              <div className="text-right">
                <span className="text-xs text-slate-500 block">Billing Month</span>
                <span className="font-mono">{printInvoice.billingMonth}</span>
              </div>
            </div>
            <div className="border-t border-b border-slate-200 py-3 space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-600">Plan Charges ({currentPkg?.name})</span>
                <span className="font-mono tabular-nums">
                  {formatCurrencyPKR(printInvoice.amount)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Telecom Tax</span>
                <span className="font-mono tabular-nums">
                  {formatCurrencyPKR(printInvoice.taxAmount)}
                </span>
              </div>
              <div className="flex justify-between font-bold text-slate-900 pt-2 border-t border-slate-100">
                <span>Total</span>
                <span className="font-mono tabular-nums">
                  {formatCurrencyPKR(printInvoice.totalAmount)}
                </span>
              </div>
            </div>
            <div className="text-xs text-slate-500">
              Status: {printInvoice.status.toUpperCase()}
              {printInvoice.transactionId ? ` · Tx: ${printInvoice.transactionId}` : ''}
            </div>
            <div className="flex justify-end gap-2 no-print">
              <button
                type="button"
                onClick={() => setPrintInvoice(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
              >
                Print PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
