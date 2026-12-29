import React, { useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, Copy, FileText, Play, Plus, Save, Trash2 } from 'lucide-react';
import { apiRequest } from '../api/client';
import {
  DEFAULT_INVOICE_SETTINGS,
  DEFAULT_RECURRING_BILLING,
  resolveInvoiceSettings,
  resolveRecurringBillingConfig,
} from '../shared/invoiceConfig';
import type { Branch, InvoiceSettings, RecurringBillingConfig } from '../shared/types';

interface InvoiceSettingsAndCronPanelProps {
  branch: Branch;
  onSaved: () => Promise<void>;
}

const INVOICE_TOGGLES: Array<{ key: keyof InvoiceSettings; label: string }> = [
  { key: 'showLogo', label: 'Company Logo' },
  { key: 'showHqDetails', label: 'HQ & Branch Details' },
  { key: 'showCustomerPhone', label: 'Customer Phone' },
  { key: 'showCustomerEmail', label: 'Customer Email' },
  { key: 'showCustomerCnic', label: 'Customer CNIC' },
  { key: 'showCustomerAddress', label: 'Customer Address' },
  { key: 'showPackageSpeed', label: 'Package Speed' },
  { key: 'showDiscount', label: 'Discount Row' },
  { key: 'showTax', label: 'Tax Row' },
  { key: 'showTransactionId', label: 'Transaction ID' },
  { key: 'showBankDetails', label: 'Bank & Wallet Details' },
  { key: 'showPaymentTerms', label: 'Terms & Conditions' },
  { key: 'showPaidStamp', label: 'Red Circular PAID Stamp' },
  { key: 'showSignatureLine', label: 'Signature Line' },
  { key: 'showFooterPage', label: 'Page Footer' },
];

export const InvoiceSettingsAndCronPanel: React.FC<InvoiceSettingsAndCronPanelProps> = ({
  branch,
  onSaved,
}) => {
  const [invSettings, setInvSettings] = useState<InvoiceSettings>(() =>
    resolveInvoiceSettings(branch.invoiceSettings)
  );
  const [recurring, setRecurring] = useState<RecurringBillingConfig>(() =>
    resolveRecurringBillingConfig(branch.recurringBilling)
  );
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldValue, setNewFieldValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [cronBusy, setCronBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedCron, setCopiedCron] = useState(false);

  useEffect(() => {
    setInvSettings(resolveInvoiceSettings(branch.invoiceSettings));
    setRecurring(resolveRecurringBillingConfig(branch.recurringBilling));
  }, [branch]);

  const handleSave = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await apiRequest(`/api/branches/${branch.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          invoiceSettings: invSettings,
          recurringBilling: recurring,
        }),
      });
      setNotice({ ok: true, text: `Saved invoice template & recurring billing rules for ${branch.name}.` });
      await onSaved();
    } catch (err) {
      setNotice({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to save invoice & cron settings.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRunCronNow = async () => {
    setCronBusy(true);
    setNotice(null);
    try {
      const res = await apiRequest<{
        generated?: number;
        emailsSent?: number;
        whatsappSent?: number;
        message?: string;
      }>('/api/billing/cron', {
        method: 'POST',
        body: JSON.stringify({ branchId: branch.id, force: true }),
      });
      setNotice({
        ok: true,
        text:
          res.message ||
          `Cron complete: ${res.generated ?? 0} invoice(s) generated, ${res.emailsSent ?? 0} email(s) sent, ${res.whatsappSent ?? 0} WhatsApp alert(s) triggered.`,
      });
      await onSaved();
    } catch (err) {
      setNotice({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to execute recurring billing cron.',
      });
    } finally {
      setCronBusy(false);
    }
  };

  const cronCmd = `0 8 * * * curl -s -X POST "${window.location.origin}/api/billing/cron" -H "X-Cron-Secret: YOUR_CRON_SECRET" -H "Content-Type: application/json" -d '{"branchId":${branch.id}}' > /dev/null 2>&1`;

  return (
    <div className="space-y-6 pt-5 border-t border-slate-200 dark:border-slate-800">
      {notice && (
        <div
          className={`px-4 py-2.5 text-xs font-medium rounded-lg border flex items-center gap-2 ${
            notice.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {notice.ok && <CheckCircle2 className="w-4 h-4 shrink-0" />}
          {notice.text}
        </div>
      )}

      {/* Invoice Template Field Settings */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FileText className="w-4 h-4 text-blue-700" />
              Invoice &amp; Payment Receipt Settings
            </h3>
            <p className="text-xs text-slate-500">
              Show, hide, or add custom fields on A4 PDF invoices, 80mm POS thermal receipts, and
              emailed receipts. Paid invoices automatically display the red circular PAID stamp.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setInvSettings({ ...DEFAULT_INVOICE_SETTINGS })}
            className="text-xs font-medium text-slate-500 hover:text-slate-900 underline cursor-pointer"
          >
            Reset Defaults
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Invoice Heading / Title
            </span>
            <input
              value={invSettings.customTitle}
              onChange={(e) => setInvSettings((p) => ({ ...p, customTitle: e.target.value }))}
              placeholder="INVOICE"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white dark:bg-slate-900"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Terms &amp; Conditions Text
            </span>
            <input
              value={invSettings.termsText}
              onChange={(e) => setInvSettings((p) => ({ ...p, termsText: e.target.value }))}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white dark:bg-slate-900"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {INVOICE_TOGGLES.map(({ key, label }) => (
            <label
              key={key}
              className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={Boolean(invSettings[key])}
                onChange={(e) =>
                  setInvSettings((p) => ({
                    ...p,
                    [key]: e.target.checked,
                  }))
                }
              />
              <span className="truncate">{label}</span>
            </label>
          ))}
        </div>

        {/* Custom Invoice Fields */}
        <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-3">
          <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
            Custom Extra Fields (e.g., GST #, Support Helpline, Fiber ID)
          </div>
          {invSettings.customFields.length > 0 && (
            <div className="space-y-2">
              {invSettings.customFields.map((cf, idx) => (
                <div key={idx} className="flex flex-wrap items-center gap-2">
                  <input
                    value={cf.label}
                    onChange={(e) => {
                      const next = [...invSettings.customFields];
                      next[idx] = { ...cf, label: e.target.value };
                      setInvSettings((p) => ({ ...p, customFields: next }));
                    }}
                    className="flex-1 min-w-[140px] px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 rounded-lg"
                  />
                  <input
                    value={cf.value}
                    onChange={(e) => {
                      const next = [...invSettings.customFields];
                      next[idx] = { ...cf, value: e.target.value };
                      setInvSettings((p) => ({ ...p, customFields: next }));
                    }}
                    className="flex-1 min-w-[160px] px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setInvSettings((p) => ({
                        ...p,
                        customFields: p.customFields.filter((_, i) => i !== idx),
                      }))
                    }
                    className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                    aria-label={`Remove custom field ${cf.label}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={newFieldLabel}
              onChange={(e) => setNewFieldLabel(e.target.value)}
              placeholder="Field label (e.g., GST #)"
              className="flex-1 min-w-[140px] px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 rounded-lg"
            />
            <input
              value={newFieldValue}
              onChange={(e) => setNewFieldValue(e.target.value)}
              placeholder="Field value"
              className="flex-1 min-w-[160px] px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 rounded-lg"
            />
            <button
              type="button"
              onClick={() => {
                if (!newFieldLabel.trim() || !newFieldValue.trim()) return;
                setInvSettings((p) => ({
                  ...p,
                  customFields: [
                    ...p.customFields,
                    { label: newFieldLabel.trim(), value: newFieldValue.trim() },
                  ],
                }));
                setNewFieldLabel('');
                setNewFieldValue('');
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Field
            </button>
          </div>
        </div>
      </div>

      {/* Recurring Invoices & Automated Cron Job */}
      <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-emerald-700" />
              Recurring Invoices &amp; Automated Billing Cron
            </h3>
            <p className="text-xs text-slate-500">
              Automatically generate monthly bills for active customers and send them via SMTP email
              and WhatsApp / n8n.
            </p>
          </div>
          <button
            type="button"
            disabled={cronBusy}
            onClick={() => void handleRunCronNow()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {cronBusy ? 'Running Cron...' : 'Run Billing Cron Now'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 cursor-pointer">
            <input
              type="checkbox"
              checked={recurring.enabled}
              onChange={(e) => setRecurring((p) => ({ ...p, enabled: e.target.checked }))}
            />
            Enable Monthly Recurring
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-slate-500">Issue Day of Month (1–28)</span>
            <input
              type="number"
              min={1}
              max={28}
              value={recurring.dayOfMonth ?? DEFAULT_RECURRING_BILLING.dayOfMonth}
              onChange={(e) =>
                setRecurring((p) => ({ ...p, dayOfMonth: Number(e.target.value) || 1 }))
              }
              className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white dark:bg-slate-900"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-slate-500">Due Days After Issue</span>
            <input
              type="number"
              min={1}
              max={60}
              value={recurring.dueDaysAfterIssue ?? DEFAULT_RECURRING_BILLING.dueDaysAfterIssue}
              onChange={(e) =>
                setRecurring((p) => ({ ...p, dueDaysAfterIssue: Number(e.target.value) || 10 }))
              }
              className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white dark:bg-slate-900"
            />
          </label>
          <div className="space-y-1.5 pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={recurring.autoSendEmail}
                onChange={(e) => setRecurring((p) => ({ ...p, autoSendEmail: e.target.checked }))}
              />
              Auto-send Invoice Email
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={recurring.autoSendWhatsApp}
                onChange={(e) => setRecurring((p) => ({ ...p, autoSendWhatsApp: e.target.checked }))}
              />
              Auto-send WhatsApp / n8n
            </label>
          </div>
        </div>

        <div className="rounded-lg bg-slate-900 text-slate-100 p-3 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Hostinger hPanel Cron Job Command (Set CRON_SECRET in server env)</span>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(cronCmd);
                  setCopiedCron(true);
                  setTimeout(() => setCopiedCron(false), 1800);
                } catch {
                  // ignore
                }
              }}
              className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 cursor-pointer"
            >
              <Copy className="w-3 h-3" /> {copiedCron ? 'Copied' : 'Copy'}
            </button>
          </div>
          <code className="block text-[10px] font-mono break-all text-emerald-300">{cronCmd}</code>
          {recurring.lastRunMonth && (
            <div className="text-[10px] text-slate-400 font-mono">
              Last automated run: {recurring.lastRunMonth}
            </div>
          )}
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          {busy ? 'Saving...' : 'Save Invoice & Cron Settings'}
        </button>
      </div>
    </div>
  );
};
