import type { Customer, Invoice } from './types.ts';

export interface OverdueCandidate {
  invoiceId: number;
  invoiceNumber: string;
  customerId: number;
  customerName: string;
  customerPhone: string;
  branchId: number;
  totalAmount: number;
  dueDate: string;
  daysOverdue: number;
  shouldSuspend: boolean;
}

export function computeDaysOverdue(dueDate: string, now: Date = new Date()): number {
  const parsed = new Date(dueDate.includes('T') ? dueDate : `${dueDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return 0;
  const nowUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const dueUtc = Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
  const diffDays = Math.floor((nowUtc - dueUtc) / 86_400_000);
  return Math.max(0, diffDays);
}

export function findOverdueCandidates(
  invoices: Invoice[],
  customers: Customer[],
  graceDays = 5,
  now: Date = new Date()
): OverdueCandidate[] {
  const customerMap = new Map(customers.map((c) => [c.id, c]));
  const safeGrace = Math.max(0, Math.min(60, Math.floor(graceDays)));
  const out: OverdueCandidate[] = [];

  for (const inv of invoices) {
    if (inv.status !== 'issued' && inv.status !== 'overdue') continue;
    const daysOverdue = computeDaysOverdue(inv.dueDate, now);
    if (daysOverdue <= 0) continue;
    const cust = customerMap.get(inv.customerId);
    if (!cust) continue;
    out.push({
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      customerId: cust.id,
      customerName: cust.name,
      customerPhone: cust.phone,
      branchId: inv.branchId,
      totalAmount: inv.totalAmount,
      dueDate: inv.dueDate,
      daysOverdue,
      shouldSuspend: cust.status === 'active' && daysOverdue >= safeGrace,
    });
  }

  return out;
}

export function formatWhatsAppBillingReminder(params: {
  customerName: string;
  invoiceNumber: string;
  amountPKR: number;
  dueDate: string;
  daysOverdue: number;
  branchName: string;
  suspended?: boolean;
}): string {
  const amt = `Rs ${Math.round(params.amountPKR).toLocaleString('en-US')}`;
  if (params.suspended) {
    return `Dear ${params.customerName}, your NexGen Telecom (${params.branchName}) fiber connection has been temporarily suspended due to overdue invoice ${params.invoiceNumber} (${amt}, due ${params.dueDate}, ${params.daysOverdue} day(s) overdue). Please pay via EasyPaisa, JazzCash, or Bank transfer for instant reactivation.`;
  }
  return `Reminder from ${params.branchName}: Dear ${params.customerName}, invoice ${params.invoiceNumber} for ${amt} (due ${params.dueDate}) is ${params.daysOverdue} day(s) overdue. Kindly clear payment to avoid service interruption.`;
}
