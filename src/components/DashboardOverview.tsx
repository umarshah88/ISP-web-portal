import React, { useMemo } from 'react';
import {
  Building2,
  CheckCircle2,
  User as UserIcon,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../api/client';
import { computeBranchProfitLoss, formatCurrencyPKR } from '../shared/ispRules';
import { BandwidthUsageCharts } from './BandwidthUsageCharts';
import type {
  AuditLog,
  Branch,
  BranchModuleKey,
  Complaint,
  Customer,
  Expense,
  Invoice,
  RadiusSession,
  SalesLead,
  User,
} from '../shared/types';

interface DashboardOverviewProps {
  activeUser: User;
  branches: Branch[];
  customers: Customer[];
  invoices: Invoice[];
  expenses: Expense[];
  complaints: Complaint[];
  salesLeads: SalesLead[];
  pendingUsers: User[];
  radiusSessions: RadiusSession[];
  auditLogs: AuditLog[];
  enabledModules?: BranchModuleKey[];
  onRefresh: () => Promise<void>;
  onNavigate: (tab: string) => void;
}

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({
  activeUser,
  branches,
  customers,
  invoices,
  expenses,
  complaints,
  salesLeads = [],
  pendingUsers = [],
  radiusSessions = [],
  auditLogs = [],
  enabledModules,
  onRefresh,
  onNavigate,
}) => {
  const pl = computeBranchProfitLoss(
    invoices,
    expenses,
    activeUser.role === 'super-admin' ? null : activeUser.branchId
  );

  const activeCustomersCount = customers.filter((c) => c.status === 'active').length;
  const suspendedCount = customers.filter((c) => c.status === 'suspended').length;
  const openComplaintsCount = complaints.filter(
    (c) => c.status === 'open' || c.status === 'in_progress'
  ).length;
  const activeSessionsCount = radiusSessions.filter((s) => s.status === 'active').length;

  const handleApprove = async (userId: number) => {
    await apiRequest(`/api/users/${userId}/approve`, { method: 'POST' }, activeUser.id);
    await onRefresh();
  };

  const handleReject = async (userId: number) => {
    await apiRequest(`/api/users/${userId}/reject`, { method: 'POST' }, activeUser.id);
    await onRefresh();
  };

  const activeBranch =
    activeUser.branchId !== null
      ? branches.find((b) => b.id === activeUser.branchId)
      : undefined;

  const monthlyFinanceSeries = useMemo(() => {
    const map = new Map<string, { month: string; income: number; due: number; expense: number }>();
    const ensure = (monthKey: string) => {
      const m = (monthKey || '').slice(0, 7) || 'Other';
      if (!map.has(m)) {
        map.set(m, { month: m, income: 0, due: 0, expense: 0 });
      }
      return map.get(m)!;
    };
    invoices.forEach((inv) => {
      const row = ensure(inv.billingMonth || inv.dueDate || '');
      if (inv.status === 'paid') {
        row.income += Number(inv.totalAmount || 0);
      } else {
        row.due += Number(inv.totalAmount || 0);
      }
    });
    expenses.forEach((exp) => {
      const row = ensure(exp.expenseDate || exp.createdAt || '');
      row.expense += Number(exp.amount || 0);
    });
    return Array.from(map.values())
      .sort((a, b) => a.month.localeCompare(b.month))
      .slice(-6);
  }, [invoices, expenses]);

  return (
    <div className="space-y-6">
      {/* Welcome Banner with Branch Identity */}
      <div className="bg-slate-900 text-white rounded-xl p-5 flex flex-wrap items-center justify-between gap-4 border border-slate-800">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-full bg-slate-800 border border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
            {activeUser.avatarDataUrl ? (
              <img
                src={activeUser.avatarDataUrl}
                alt={activeUser.name}
                className="w-full h-full object-cover"
              />
            ) : (
              <UserIcon className="w-6 h-6 text-amber-300" />
            )}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-mono text-amber-300 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 shrink-0" />
              {activeBranch
                ? `${activeBranch.name} (${activeBranch.prefix}) · ${activeBranch.city}`
                : 'Central HQ · All Branches'}
            </div>
            <h2 className="font-display text-xl font-bold truncate">
              Welcome, {activeUser.name}
            </h2>
          </div>
        </div>
        <div className="text-right text-xs text-slate-300">
          <div className="uppercase tracking-wider font-mono text-[11px] text-slate-400">
            Role Scope
          </div>
          <div className="font-semibold text-white mt-0.5">
            {activeUser.role.replace('-', ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
          </div>
        </div>
      </div>

      {/* Top KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Subscribers</div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {customers.length}
          </div>
          <div className="mt-1 text-xs text-slate-600 tabular-nums">
            {activeCustomersCount} active · {suspendedCount} suspended
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Collected Revenue</div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatCurrencyPKR(pl.collectedRevenue)}
          </div>
          <div className="mt-1 text-xs text-slate-600 tabular-nums">
            {pl.collectionRate}% collection · {formatCurrencyPKR(pl.outstandingAmount)} due
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Net Margin (After Expenses)</div>
          <div
            className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
              pl.netMargin >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {formatCurrencyPKR(pl.netMargin)}
          </div>
          <div className="mt-1 text-xs text-slate-600 tabular-nums">
            Expenses: {formatCurrencyPKR(pl.totalExpenses)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">NOC & Pipeline</div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {openComplaintsCount} Open Tickets
          </div>
          <div className="mt-1 text-xs text-slate-600 tabular-nums">
            {activeSessionsCount} RADIUS online · {salesLeads.filter((l) => l.status !== 'converted').length} leads
          </div>
        </div>
      </div>

      {/* Pending Customer Registrations Approval Queue */}
      {pendingUsers.length > 0 && (
        <div className="bg-white border border-amber-300 rounded-xl p-5">
          <div className="flex items-center justify-between gap-4 mb-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Pending Customer Approvals ({pendingUsers.length})
              </h2>
              <p className="text-xs text-slate-500">
                Approving activates the customer account, assigns RADIUS validity, and logs welcome WhatsApp & email.
              </p>
            </div>
          </div>
          <div className="divide-y divide-slate-100">
            {pendingUsers.map((u) => {
              const branch = branches.find((b) => b.id === u.branchId);
              return (
                <div
                  key={u.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {u.name}{' '}
                      <span className="font-mono text-xs font-normal text-slate-500">
                        · {u.phone} · {u.email}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      Branch: {branch?.name ?? `Branch #${u.branchId}`} ({branch?.prefix})
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleApprove(u.id)}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReject(u.id)}
                      className="px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer inline-flex items-center gap-1"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Due, Income & Expense Counter Graph */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Income, Due & Expense Overview
            </h2>
            <p className="text-xs text-slate-500">
              Monthly billing counter comparing collected income, outstanding due, and branch expenses (PKR).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
            <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
              Income: {formatCurrencyPKR(pl.collectedRevenue)}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
              Due: {formatCurrencyPKR(pl.outstandingAmount)}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-red-50 text-red-800 border border-red-200 font-semibold">
              Expense: {formatCurrencyPKR(pl.totalExpenses)}
            </span>
          </div>
        </div>
        {monthlyFinanceSeries.length > 0 ? (
          <div className="w-full h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyFinanceSeries} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip
                  formatter={(value: unknown) => formatCurrencyPKR(Number(value || 0))}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="income" name="Income (Paid)" fill="#059669" radius={[4, 4, 0, 0]} />
                <Bar dataKey="due" name="Due (Unpaid/Overdue)" fill="#d97706" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expense" name="Expenses" fill="#dc2626" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="h-36 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
            No invoices or expenses recorded yet for chart display.
          </div>
        )}
      </div>

      {/* Network Bandwidth Consumption Graphs */}
      <BandwidthUsageCharts
        sessions={radiusSessions}
        title={
          activeUser.role === 'super-admin'
            ? 'Network Bandwidth Consumption'
            : 'Branch Bandwidth Consumption'
        }
        subtitle="Aggregate daily and monthly downstream/upstream traffic across visible RADIUS accounting sessions."
      />

      {/* Branch Isolation & Financial Comparison */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              {activeUser.role === 'super-admin'
                ? 'Branch-Separated Financial & Operations Ledger'
                : 'Your Branch Performance'}
            </h2>
            <p className="text-xs text-slate-500">
              Each branch maintains isolated customer sequences, invoice numbering, expenses, and gateways.
            </p>
          </div>
          {(activeUser.role === 'super-admin' ||
            (activeUser.role === 'branch-manager' &&
              (!enabledModules || enabledModules.includes('invoices')))) && (
            <button
              type="button"
              onClick={() => onNavigate('invoices')}
              className="text-xs font-semibold text-blue-700 hover:text-blue-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              Open Billing
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Branch</th>
                <th className="py-3 px-4">Prefix</th>
                <th className="py-3 px-4 text-right">Customers</th>
                <th className="py-3 px-4 text-right">Collected</th>
                <th className="py-3 px-4 text-right">Outstanding</th>
                <th className="py-3 px-4 text-right">Expenses</th>
                <th className="py-3 px-4 text-right">Net Margin</th>
                <th className="py-3 px-4">Gateways & WhatsApp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {branches.map((b) => {
                const bPl = computeBranchProfitLoss(invoices, expenses, b.id);
                const count = customers.filter((c) => c.branchId === b.id).length;
                return (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-medium text-slate-900">{b.name}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600">{b.prefix}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{count}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                      {formatCurrencyPKR(bPl.collectedRevenue)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700">
                      {formatCurrencyPKR(bPl.outstandingAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {formatCurrencyPKR(bPl.totalExpenses)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-semibold tabular-nums ${
                        bPl.netMargin >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatCurrencyPKR(bPl.netMargin)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {[
                        b.paymentGateway.jazzcashEnabled ? 'JazzCash' : null,
                        b.paymentGateway.easypaisaEnabled ? 'EasyPaisa' : null,
                        b.whatsapp.connected ? 'WhatsApp' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Not Configured'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Trail & Active RADIUS Sessions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="font-display text-base font-semibold text-slate-900 mb-3">
            Active RADIUS Sessions
          </h3>
          <div className="divide-y divide-slate-100 text-sm">
            {radiusSessions.slice(0, 5).map((s) => (
              <div key={s.id} className="py-2.5 flex items-center justify-between">
                <div>
                  <div className="font-mono text-xs font-semibold text-slate-900">
                    {s.username}
                  </div>
                  <div className="text-xs text-slate-500 font-mono">
                    NAS {s.nasIp} · Down {s.bytesInGb} GB / Up {s.bytesOutGb} GB
                  </div>
                </div>
                <span
                  className={`text-xs font-semibold ${
                    s.status === 'active' ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  {s.status.toUpperCase()}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="font-display text-base font-semibold text-slate-900 mb-3">
            Recent Audit Trail
          </h3>
          <div className="divide-y divide-slate-100 text-sm">
            {auditLogs.slice(0, 5).map((log) => (
              <div key={log.id} className="py-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900">{log.action}</span>
                  <span className="font-mono text-slate-500">
                    {log.createdAt.slice(0, 16).replace('T', ' ')}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-0.5">{log.details}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
