import React, { useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  FilePlus2,
  Layers,
  PackageCheck,
  Pencil,
  Printer,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { computeBranchProfitLoss, formatCurrencyPKR, hasPermission } from '../shared/ispRules';
import { PrintableInvoiceModal } from './PrintableInvoiceModal';
import type {
  Branch,
  Customer,
  Expense,
  ExpenseCategory,
  InventoryItem,
  Invoice,
  Package,
  PaymentMethod,
  User,
} from '../shared/types';

/* ================= INVOICES & BILLING VIEW ================= */
export const InvoicesView: React.FC<{
  activeUser: User;
  branches: Branch[];
  customers: Customer[];
  invoices: Invoice[];
  packages: Package[];
  onRefresh: () => Promise<void>;
}> = ({ activeUser, branches, customers, invoices, packages, onRefresh }) => {
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [billingMonth, setBillingMonth] = useState('2026-12');
  const [selectedBranchId, setSelectedBranchId] = useState<number>(
    activeUser.branchId ?? branches[0]?.id ?? 1
  );
  const [selectedCustomerId, setSelectedCustomerId] = useState<number>(customers[0]?.id ?? 0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('jazzcash');
  const [banner, setBanner] = useState<string | null>(null);
  const [printInv, setPrintInv] = useState<Invoice | null>(null);
  const [editingInv, setEditingInv] = useState<Invoice | null>(null);
  const [invDraft, setInvDraft] = useState({
    status: 'issued',
    billingMonth: '',
    dueDate: '',
    amount: 0,
    taxAmount: 0,
    discountAmount: 0,
  });

  const canCreate = hasPermission(activeUser.role, 'invoices.create');
  const filtered = invoices.filter(
    (inv) => statusFilter === 'all' || inv.status === statusFilter
  );

  const handleBulkGenerate = async () => {
    setBanner(null);
    const res = await apiRequest<{ generatedCount: number }>(
      '/api/invoices',
      {
        method: 'POST',
        body: JSON.stringify({
          mode: 'bulk',
          branchId: selectedBranchId,
          billingMonth,
        }),
      },
      activeUser.id
    );
    setBanner(`Generated ${res.generatedCount} branch-scoped invoice(s) for ${billingMonth}.`);
    await onRefresh();
  };

  const handleSingleGenerate = async () => {
    if (!selectedCustomerId) return;
    setBanner(null);
    const inv = await apiRequest<Invoice>(
      '/api/invoices',
      {
        method: 'POST',
        body: JSON.stringify({
          mode: 'single',
          customerId: selectedCustomerId,
          billingMonth,
        }),
      },
      activeUser.id
    );
    setBanner(`Issued ${inv.invoiceNumber} and queued WhatsApp billing notice.`);
    await onRefresh();
  };

  const handlePay = async (invoiceId: number) => {
    setBanner(null);
    const res = await apiRequest<{ transactionId: string; newExpiry: string }>(
      `/api/invoices/${invoiceId}/pay`,
      {
        method: 'POST',
        body: JSON.stringify({ paymentMethod }),
      },
      activeUser.id
    );
    setBanner(
      `Payment recorded (${res.transactionId}). RADIUS auto-recharged until ${res.newExpiry}; confirmation sent via branch SMTP & WhatsApp.`
    );
    await onRefresh();
  };

  const openEditInv = (inv: Invoice) => {
    setEditingInv(inv);
    setInvDraft({
      status: inv.status,
      billingMonth: inv.billingMonth,
      dueDate: inv.dueDate,
      amount: inv.amount,
      taxAmount: inv.taxAmount,
      discountAmount: inv.discountAmount,
    });
  };

  const handleSaveInv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInv) return;
    await apiRequest(`/api/invoices/${editingInv.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: invDraft.status,
        billingMonth: invDraft.billingMonth,
        dueDate: invDraft.dueDate,
        amount: Number(invDraft.amount),
        taxAmount: Number(invDraft.taxAmount),
        discountAmount: Number(invDraft.discountAmount),
      }),
    });
    setEditingInv(null);
    setBanner(`Updated invoice ${editingInv.invoiceNumber}.`);
    await onRefresh();
  };

  const handleDeleteInv = async (inv: Invoice) => {
    await apiRequest(`/api/invoices/${inv.id}`, { method: 'DELETE' });
    setBanner(`Deleted invoice ${inv.invoiceNumber}.`);
    await onRefresh();
  };

  return (
    <div className="space-y-5">
      {canCreate && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Billing Month
              </label>
              <input
                type="month"
                value={billingMonth}
                onChange={(e) => setBillingMonth(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
            {activeUser.role === 'super-admin' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Branch</label>
                <select
                  value={selectedBranchId}
                  onChange={(e) => setSelectedBranchId(Number(e.target.value))}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.prefix})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <button
              type="button"
              onClick={handleBulkGenerate}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer inline-flex items-center gap-1.5 h-[38px]"
            >
              <Layers className="w-3.5 h-3.5" /> Bulk Generate Branch Invoices
            </button>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Single Customer
              </label>
              <select
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(Number(e.target.value))}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white max-w-[220px]"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.customerCode} · {c.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={handleSingleGenerate}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer inline-flex items-center gap-1.5 h-[38px]"
            >
              <FilePlus2 className="w-3.5 h-3.5" /> Issue Single Invoice
            </button>
          </div>
        </div>
      )}

      {banner && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{banner}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {['all', 'issued', 'overdue', 'paid'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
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
        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-600">Collect via:</span>
          <select
            aria-label="Collection Payment Method"
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
          >
            <option value="jazzcash">JazzCash</option>
            <option value="easypaisa">EasyPaisa</option>
            <option value="bank">Bank Transfer</option>
            <option value="cash">Branch Cash Desk</option>
          </select>
        </div>
      </div>

      {editingInv && (
        <form
          onSubmit={handleSaveInv}
          className="bg-amber-50/70 border border-amber-300 rounded-xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-900">
              Edit Invoice {editingInv.invoiceNumber}
            </h3>
            <button
              type="button"
              onClick={() => setEditingInv(null)}
              className="text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 items-end">
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">Status</label>
              <select
                value={invDraft.status}
                onChange={(e) => setInvDraft({ ...invDraft, status: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="draft">Draft</option>
                <option value="issued">Issued</option>
                <option value="overdue">Overdue</option>
                <option value="partially_paid">Partially Paid</option>
                <option value="paid">Paid</option>
                <option value="void">Void</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">Month</label>
              <input
                type="month"
                value={invDraft.billingMonth}
                onChange={(e) => setInvDraft({ ...invDraft, billingMonth: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">Due Date</label>
              <input
                type="date"
                value={invDraft.dueDate}
                onChange={(e) => setInvDraft({ ...invDraft, dueDate: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">Amount</label>
              <input
                type="number"
                min={0}
                value={invDraft.amount}
                onChange={(e) => setInvDraft({ ...invDraft, amount: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">Tax</label>
              <input
                type="number"
                min={0}
                value={invDraft.taxAmount}
                onChange={(e) => setInvDraft({ ...invDraft, taxAmount: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer h-[32px]"
            >
              Save Invoice
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Invoice Number</th>
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-4">Month · Due</th>
                <th className="py-3 px-4 text-right">Base</th>
                <th className="py-3 px-4 text-right">Tax</th>
                <th className="py-3 px-4 text-right">Total</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((inv) => {
                const cust = customers.find((c) => c.id === inv.customerId);
                return (
                  <tr key={inv.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                      {inv.invoiceNumber}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 whitespace-nowrap">
                        {cust?.name ?? `Customer #${inv.customerId}`}
                      </div>
                      <div className="text-xs font-mono text-slate-500 whitespace-nowrap">{cust?.customerCode}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {inv.billingMonth} · Due {inv.dueDate}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatCurrencyPKR(inv.amount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatCurrencyPKR(inv.taxAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatCurrencyPKR(inv.totalAmount)}
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold">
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
                      {inv.transactionId && (
                        <div className="font-mono text-[11px] font-normal text-slate-500">
                          {inv.transactionId}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPrintInv(inv)}
                          className="px-2 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer inline-flex items-center gap-1"
                        >
                          <Printer className="w-3.5 h-3.5" /> PDF
                        </button>
                        {canCreate && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditInv(inv)}
                              className="px-2 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer inline-flex items-center gap-1"
                            >
                              <Pencil className="w-3 h-3" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteInv(inv)}
                              className="px-2 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </>
                        )}
                        {inv.status !== 'paid' && (
                          <button
                            type="button"
                            onClick={() => handlePay(inv.id)}
                            className="px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer inline-flex items-center gap-1"
                          >
                            <CreditCard className="w-3.5 h-3.5" /> Pay
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {printInv && (
        <PrintableInvoiceModal
          invoice={printInv}
          customer={customers.find((c) => c.id === printInv.customerId)}
          branch={branches.find((b) => b.id === printInv.branchId)}
          pkg={packages.find(
            (p) => p.id === customers.find((c) => c.id === printInv.customerId)?.packageId
          )}
          onClose={() => setPrintInv(null)}
        />
      )}
    </div>
  );
};

/* ================= EXPENSES & P&L VIEW ================= */
export const ExpensesView: React.FC<{
  activeUser: User;
  branches: Branch[];
  invoices: Invoice[];
  expenses: Expense[];
  onRefresh: () => Promise<void>;
}> = ({ activeUser, branches, invoices, expenses, onRefresh }) => {
  const [form, setForm] = useState({
    branchId: activeUser.branchId ?? branches[0]?.id ?? 1,
    category: 'Maintenance' as ExpenseCategory,
    description: '',
    amount: '',
    expenseDate: new Date().toISOString().slice(0, 10),
  });

  const [editingExpId, setEditingExpId] = useState<number | null>(null);
  const [expDraft, setExpDraft] = useState({
    category: 'Maintenance' as ExpenseCategory,
    description: '',
    amount: 0,
    expenseDate: '',
  });

  const pl = computeBranchProfitLoss(
    invoices,
    expenses,
    activeUser.role === 'super-admin' ? null : activeUser.branchId
  );

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest(
      '/api/expenses',
      {
        method: 'POST',
        body: JSON.stringify({ ...form, amount: Number(form.amount) }),
      },
      activeUser.id
    );
    setForm({ ...form, description: '', amount: '' });
    await onRefresh();
  };

  const handleSaveExp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingExpId) return;
    await apiRequest(`/api/expenses/${editingExpId}`, {
      method: 'PATCH',
      body: JSON.stringify({ ...expDraft, amount: Number(expDraft.amount) }),
    });
    setEditingExpId(null);
    await onRefresh();
  };

  const handleDeleteExp = async (id: number) => {
    await apiRequest(`/api/expenses/${id}`, { method: 'DELETE' });
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Collected Revenue</div>
          <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
            {formatCurrencyPKR(pl.collectedRevenue)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Branch Expenses</div>
          <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
            {formatCurrencyPKR(pl.totalExpenses)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Net Profit / Loss</div>
          <div
            className={`mt-1 font-mono text-xl font-bold tabular-nums ${
              pl.netMargin >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {formatCurrencyPKR(pl.netMargin)}
          </div>
        </div>
      </div>

      <form
        onSubmit={handleAdd}
        className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end"
      >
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
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
          <select
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value as ExpenseCategory })}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            {['Bandwidth', 'Salaries', 'Equipment', 'Maintenance', 'Office', 'Marketing', 'Other'].map(
              (cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              )
            )}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
          <input
            required
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="e.g. Fiber drop maintenance"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Amount (PKR)</label>
          <input
            required
            type="number"
            min={1}
            value={form.amount}
            onChange={(e) => setForm({ ...form, amount: e.target.value })}
            placeholder="5000"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
          />
        </div>
        <button
          type="submit"
          className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer h-[38px]"
        >
          Record Expense
        </button>
      </form>

      {editingExpId !== null && (
        <form
          onSubmit={handleSaveExp}
          className="bg-amber-50/70 border border-amber-300 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
        >
          <select
            value={expDraft.category}
            onChange={(e) => setExpDraft({ ...expDraft, category: e.target.value as ExpenseCategory })}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
          >
            {['Bandwidth', 'Salaries', 'Equipment', 'Maintenance', 'Office', 'Marketing', 'Other'].map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
          <input
            required
            value={expDraft.description}
            onChange={(e) => setExpDraft({ ...expDraft, description: e.target.value })}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg sm:col-span-2"
          />
          <input
            required
            type="number"
            min={1}
            value={expDraft.amount}
            onChange={(e) => setExpDraft({ ...expDraft, amount: Number(e.target.value) })}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-mono"
          />
          <div className="flex gap-2">
            <button type="submit" className="px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer">
              Save
            </button>
            <button type="button" onClick={() => setEditingExpId(null)} className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white cursor-pointer">
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
              <th className="py-3 px-4">Date</th>
              <th className="py-3 px-4">Branch</th>
              <th className="py-3 px-4">Category</th>
              <th className="py-3 px-4">Description</th>
              <th className="py-3 px-4">Recorded By</th>
              <th className="py-3 px-4 text-right">Amount</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {expenses.map((exp) => (
              <tr key={exp.id} className="hover:bg-slate-50">
                <td className="py-3 px-4 font-mono text-xs tabular-nums">{exp.expenseDate}</td>
                <td className="py-3 px-4 text-xs text-slate-600">
                  {branches.find((b) => b.id === exp.branchId)?.name}
                </td>
                <td className="py-3 px-4 text-xs font-medium text-slate-900">{exp.category}</td>
                <td className="py-3 px-4 text-slate-700">{exp.description}</td>
                <td className="py-3 px-4 text-xs text-slate-500">{exp.recordedByName}</td>
                <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                  {formatCurrencyPKR(exp.amount)}
                </td>
                <td className="py-3 px-4 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingExpId(exp.id);
                        setExpDraft({
                          category: exp.category,
                          description: exp.description,
                          amount: exp.amount,
                          expenseDate: exp.expenseDate,
                        });
                      }}
                      className="px-2 py-1 text-xs border border-slate-200 rounded hover:bg-slate-100 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteExp(exp.id)}
                      className="px-2 py-1 text-xs text-red-700 border border-red-200 rounded hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

/* ================= INVENTORY & PACKAGES VIEWS ================= */
export const InventoryView: React.FC<{
  activeUser: User;
  branches: Branch[];
  inventory: InventoryItem[];
  customers: Customer[];
  onRefresh: () => Promise<void>;
}> = ({ activeUser, branches, inventory, customers, onRefresh }) => {
  const [form, setForm] = useState({
    branchId: activeUser.branchId ?? branches[0]?.id ?? 1,
    itemName: '',
    category: 'ONU',
    quantity: 5,
    minThreshold: 4,
    unitCost: 4500,
    serialNumbers: '',
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest(
      '/api/inventory',
      {
        method: 'POST',
        body: JSON.stringify(form),
      },
      activeUser.id
    );
    setForm({ ...form, itemName: '', serialNumbers: '' });
    await onRefresh();
  };

  const handleAssign = async (itemId: number, customerId: number) => {
    if (!customerId) return;
    await apiRequest(
      `/api/inventory/${itemId}/assign`,
      {
        method: 'PATCH',
        body: JSON.stringify({ customerId }),
      },
      activeUser.id
    );
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleAdd}
        className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end"
      >
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-700 mb-1">Hardware / CPE Item</label>
          <input
            required
            value={form.itemName}
            onChange={(e) => setForm({ ...form, itemName: e.target.value })}
            placeholder="e.g. Huawei HG8245H GPON ONU"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
          <input
            required
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Qty</label>
          <input
            type="number"
            min={1}
            value={form.quantity}
            onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Unit Cost</label>
          <input
            type="number"
            min={1}
            value={form.unitCost}
            onChange={(e) => setForm({ ...form, unitCost: Number(e.target.value) })}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
          />
        </div>
        <button
          type="submit"
          className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer h-[38px]"
        >
          Add Stock
        </button>
      </form>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
              <th className="py-3 px-4">Item & Serials</th>
              <th className="py-3 px-4">Branch</th>
              <th className="py-3 px-4 text-right">Qty</th>
              <th className="py-3 px-4 text-right">Unit Cost</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Assign to Customer</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {inventory.map((item) => {
              const lowStock = item.quantity <= item.minThreshold && item.status === 'in_stock';
              const assignedCust = item.assignedToCustomerId
                ? customers.find((c) => c.id === item.assignedToCustomerId)
                : null;
              return (
                <tr key={item.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900">{item.itemName}</div>
                    <div className="text-xs font-mono text-slate-500">
                      {item.category} · {item.serialNumbers.slice(0, 3).join(', ') || 'No serials'}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600">
                    {branches.find((b) => b.id === item.branchId)?.name}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    <span className={lowStock ? 'text-amber-700 font-bold' : ''}>
                      {item.quantity} {lowStock ? '(Low)' : ''}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {formatCurrencyPKR(item.unitCost)}
                  </td>
                  <td className="py-3 px-4 text-xs font-semibold uppercase text-slate-700">
                    {item.status.replace('_', ' ')}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {assignedCust ? (
                      <span className="font-mono text-xs text-slate-700 inline-flex items-center gap-1">
                        <PackageCheck className="w-3.5 h-3.5 text-emerald-700" />
                        {assignedCust.customerCode}
                      </span>
                    ) : (
                      <select
                        aria-label={`Assign ${item.itemName}`}
                        defaultValue=""
                        onChange={(e) => handleAssign(item.id, Number(e.target.value))}
                        className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="">Assign customer...</option>
                        {customers
                          .filter((c) => c.branchId === item.branchId)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.customerCode} · {c.name}
                            </option>
                          ))}
                      </select>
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

export const PackagesView: React.FC<{
  activeUser: User;
  branches: Branch[];
  packages: Package[];
  onRefresh: () => Promise<void>;
}> = ({ activeUser, branches, packages, onRefresh }) => {
  const [form, setForm] = useState({
    branchId: activeUser.branchId ? String(activeUser.branchId) : '',
    category: 'domestic' as 'domestic' | 'business',
    name: '',
    speedMbps: 25,
    price: 3800,
    taxPercent: 0,
    setupFee: 0,
    description: '',
    featuresText: 'Stable Speed, Low Ping, Unlimited Data',
  });
  const [editingPkg, setEditingPkg] = useState<Package | null>(null);
  const [editDraft, setEditDraft] = useState({
    branchId: '',
    name: '',
    category: 'domestic' as 'domestic' | 'business',
    speedMbps: 10,
    price: 2000,
    taxPercent: 0,
    setupFee: 0,
    description: '',
    featuresText: '',
    isActive: true,
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [pkgNotice, setPkgNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const isSuperAdmin = activeUser.role === 'super-admin';
  const canManage = hasPermission(activeUser.role, 'packages.manage');
  const canMutatePkg = (p: Package) => isSuperAdmin || (activeUser.branchId !== null && p.branchId === activeUser.branchId);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setPkgNotice(null);
    try {
      await apiRequest(
        '/api/packages',
        {
          method: 'POST',
          body: JSON.stringify({
            ...form,
            branchId: isSuperAdmin ? (form.branchId ? Number(form.branchId) : null) : activeUser.branchId,
            features: form.featuresText
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          }),
        },
        activeUser.id
      );
      setForm({ ...form, name: '', description: '' });
      setPkgNotice({ type: 'ok', text: 'Package created.' });
      await onRefresh();
    } catch (err) {
      setPkgNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create package.' });
    }
  };

  const handleCloneForBranch = async (p: Package) => {
    setPkgNotice(null);
    try {
      const branchCode = branches.find((b) => b.id === activeUser.branchId)?.code ?? 'BR';
      await apiRequest(
        '/api/packages',
        {
          method: 'POST',
          body: JSON.stringify({
            branchId: activeUser.branchId,
            name: `${p.name} (${branchCode})`,
            category: p.category === 'business' ? 'business' : 'domestic',
            speedMbps: p.speedMbps,
            dataCapGb: p.dataCapGb,
            price: p.price,
            validityDays: p.validityDays || 30,
            taxPercent: p.taxPercent || 0,
            setupFee: p.setupFee || 0,
            description: p.description ?? '',
            features: Array.isArray(p.features) ? p.features : [],
          }),
        },
        activeUser.id
      );
      setPkgNotice({
        type: 'ok',
        text: `Cloned "${p.name}" for your branch. You can now edit its pricing and details freely.`,
      });
      await onRefresh();
    } catch (err) {
      setPkgNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to clone package.' });
    }
  };

  const openEdit = (p: Package) => {
    if (!canMutatePkg(p)) {
      setPkgNotice({
        type: 'err',
        text: 'Global HQ packages are read-only for branches. Click "Clone for Branch" to customize your own version.',
      });
      return;
    }
    setPkgNotice(null);
    const isBiz =
      p.category === 'business' || (!p.category && !p.name.toLowerCase().includes('diamond'));
    setEditingPkg(p);
    setEditDraft({
      branchId: p.branchId ? String(p.branchId) : '',
      name: p.name,
      category: isBiz ? 'business' : 'domestic',
      speedMbps: p.speedMbps,
      price: p.price,
      taxPercent: p.taxPercent,
      setupFee: p.setupFee,
      description: p.description ?? '',
      featuresText: Array.isArray(p.features) ? p.features.join(', ') : '',
      isActive: p.isActive !== false,
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPkg) return;
    setSavingEdit(true);
    setPkgNotice(null);
    try {
      await apiRequest(
        `/api/packages/${editingPkg.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            branchId:
              isSuperAdmin
                ? editDraft.branchId
                  ? Number(editDraft.branchId)
                  : null
                : undefined,
            name: editDraft.name,
            category: editDraft.category,
            speedMbps: Number(editDraft.speedMbps),
            price: Number(editDraft.price),
            taxPercent: Number(editDraft.taxPercent),
            setupFee: Number(editDraft.setupFee) || 0,
            description: editDraft.description,
            features: editDraft.featuresText
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            isActive: editDraft.isActive,
          }),
        },
        activeUser.id
      );
      setEditingPkg(null);
      setPkgNotice({ type: 'ok', text: 'Package updated.' });
      await onRefresh();
    } catch (err) {
      setPkgNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save package changes.',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeletePackage = async (id: number) => {
    setPkgNotice(null);
    try {
      await apiRequest(`/api/packages/${id}`, { method: 'DELETE' });
      setPkgNotice({ type: 'ok', text: 'Package removed.' });
      await onRefresh();
    } catch (err) {
      setPkgNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete package.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {pkgNotice && (
        <div
          role={pkgNotice.type === 'err' ? 'alert' : 'status'}
          className={`px-4 py-2.5 text-xs font-medium rounded-lg border ${
            pkgNotice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {pkgNotice.text}
        </div>
      )}
      {canManage && (
        <form
          onSubmit={handleAdd}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Package Name</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Diamond 25 Mbps"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Series</label>
              <select
                value={form.category}
                onChange={(e) =>
                  setForm({
                    ...form,
                    category: e.target.value === 'business' ? 'business' : 'domestic',
                  })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="domestic">Domestic</option>
                <option value="business">Business</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Speed (Mbps)</label>
              <input
                type="number"
                min={1}
                value={form.speedMbps}
                onChange={(e) => setForm({ ...form, speedMbps: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Price (PKR)</label>
              <input
                type="number"
                min={100}
                value={form.price}
                onChange={(e) => setForm({ ...form, price: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
            {activeUser.role === 'super-admin' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Scope</label>
                <select
                  value={form.branchId}
                  onChange={(e) => setForm({ ...form, branchId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Global (All Branches)</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-5">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Short Card Description
              </label>
              <input
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="e.g. Stable speed and low ping for streaming and home work."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-5">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Card Highlights (comma-separated)
              </label>
              <input
                value={form.featuresText}
                onChange={(e) => setForm({ ...form, featuresText: e.target.value })}
                placeholder="Stable Speed, Low Ping, Unlimited Data"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                className="w-full px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg cursor-pointer h-[38px]"
              >
                Create Plan
              </button>
            </div>
          </div>
        </form>
      )}

      {editingPkg && (
        <form
          onSubmit={handleSaveEdit}
          className="bg-amber-50/70 border border-amber-300 rounded-xl p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-slate-900">
              Edit Package Card: {editingPkg.name}
            </h3>
            <button
              type="button"
              onClick={() => setEditingPkg(null)}
              className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Name</label>
              <input
                required
                value={editDraft.name}
                onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Series</label>
              <select
                value={editDraft.category}
                onChange={(e) =>
                  setEditDraft({
                    ...editDraft,
                    category: e.target.value === 'business' ? 'business' : 'domestic',
                  })
                }
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="domestic">Domestic</option>
                <option value="business">Business</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Speed (Mbps)</label>
              <input
                type="number"
                min={1}
                value={editDraft.speedMbps}
                onChange={(e) => setEditDraft({ ...editDraft, speedMbps: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Price (PKR)</label>
              <input
                type="number"
                min={1}
                value={editDraft.price}
                onChange={(e) => setEditDraft({ ...editDraft, price: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Tax %</label>
              <input
                type="number"
                min={0}
                value={editDraft.taxPercent}
                onChange={(e) => setEditDraft({ ...editDraft, taxPercent: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Short Description (shown on package card)
              </label>
              <input
                value={editDraft.description}
                onChange={(e) => setEditDraft({ ...editDraft, description: e.target.value })}
                placeholder="e.g. Stable speed, low ping, great for streaming."
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Feature Highlights (comma-separated)
              </label>
              <input
                value={editDraft.featuresText}
                onChange={(e) => setEditDraft({ ...editDraft, featuresText: e.target.value })}
                placeholder="Stable Speed, Low Ping, Priority Support"
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2 flex items-center justify-end gap-2">
              <button
                type="submit"
                disabled={savingEdit}
                className="w-full px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                {savingEdit ? 'Saving...' : 'Save Plan'}
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={editDraft.isActive}
                onChange={(e) => setEditDraft({ ...editDraft, isActive: e.target.checked })}
              />
              Visible on public website package cards
            </label>
            {activeUser.role === 'super-admin' && (
              <div className="flex items-center gap-2">
                <label className="text-[11px] font-semibold text-slate-700">Branch Scope:</label>
                <select
                  value={editDraft.branchId}
                  onChange={(e) => setEditDraft({ ...editDraft, branchId: e.target.value })}
                  className="px-2.5 py-1 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  <option value="">Global (All Branches)</option>
                  {branches.map((b) => (
                    <option key={b.id} value={String(b.id)}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
              <th className="py-3 px-4">Plan Name &amp; Description</th>
              <th className="py-3 px-4">Series</th>
              <th className="py-3 px-4 text-right">Speed</th>
              <th className="py-3 px-4 text-right">Monthly Price</th>
              <th className="py-3 px-4 text-right">Tax</th>
              {canManage && <th className="py-3 px-4 text-right">Action</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {packages.map((p) => {
              const isBiz =
                p.category === 'business' ||
                (!p.category && !p.name.toLowerCase().includes('diamond'));
              return (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 max-w-sm">
                    <div className="font-medium text-slate-900">{p.name}</div>
                    {p.description && (
                      <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                        {p.description}
                      </div>
                    )}
                    {Array.isArray(p.features) && p.features.length > 0 && (
                      <div className="text-[10px] font-mono text-slate-600 mt-0.5">
                        {p.features.join(' · ')}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-xs">
                    <div className="flex flex-col gap-1 items-start">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded font-semibold ${
                          isBiz
                            ? 'bg-slate-900 text-amber-300'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {isBiz ? 'Business' : 'Domestic'}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500">
                        {p.branchId
                          ? branches.find((b) => b.id === p.branchId)?.code ?? `Branch #${p.branchId}`
                          : 'GLOBAL'}
                      </span>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                    {p.speedMbps} Mbps
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                    {formatCurrencyPKR(p.price)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                    {p.taxPercent}%
                  </td>
                  {canManage && (
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {canMutatePkg(p) ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            className="px-2.5 py-1 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeletePackage(p.id)}
                            className="px-2 py-1 text-xs font-semibold text-red-700 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleCloneForBranch(p)}
                          className="px-2.5 py-1 text-xs font-semibold text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-50 cursor-pointer whitespace-nowrap"
                          title="Global HQ plan — clone to your branch to customize pricing"
                        >
                          Clone for Branch
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
