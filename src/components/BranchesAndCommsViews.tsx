import React, { useState } from 'react';
import { Building2, KeyRound, Mail, MessageCircle, Pencil, Plus, Router, Save, Send, ShieldCheck, Trash2 } from 'lucide-react';
import { apiRequest } from '../api/client';
import type {
  ApiKeyRecord,
  Branch,
  EmailLog,
  RadiusNasDevice,
  User,
  WhatsAppLog,
} from '../shared/types';
import { BranchLocationPicker } from './BranchLocationPicker';
import { BranchModulesTab } from './BranchModulesTab';
import { InvoiceSettingsAndCronPanel } from './InvoiceSettingsAndCronPanel';
import { RadiusNasTab } from './RadiusNasTab';
import { WhatsAppQrLinkPanel } from './WhatsAppQrLinkPanel';

/* ================= COMMUNICATIONS VIEW (WHATSAPP + SMTP) ================= */
export const CommunicationsView: React.FC<{
  activeUser: User;
  branches: Branch[];
  whatsappLogs: WhatsAppLog[];
  emailLogs: EmailLog[];
  onRefresh: () => Promise<void>;
}> = ({ activeUser, branches, whatsappLogs, emailLogs, onRefresh }) => {
  const isSuperAdmin = activeUser.role === 'super-admin';
  const [branchId, setBranchId] = useState<number>(activeUser.branchId ?? branches[0]?.id ?? 1);
  const [phoneNumber, setPhoneNumber] = useState('+92 301 5510290');
  const [content, setContent] = useState('');
  const [sendFeedback, setSendFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [simPhone, setSimPhone] = useState('+92 302 9981122');
  const [simName, setSimName] = useState('City Pharmacy & Clinic');
  const [simMessage, setSimMessage] = useState(
    'Assalam-o-Alaikum, we need a True 30 Mbps business fiber line for our main office.'
  );
  const [billingMonth, setBillingMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [graceDays, setGraceDays] = useState(5);
  const [generateMissing, setGenerateMissing] = useState(true);
  const [autoSuspend, setAutoSuspend] = useState(false);
  const [automationBusy, setAutomationBusy] = useState(false);

  const scopedBranchId = isSuperAdmin ? branchId : (activeUser.branchId ?? branches[0]?.id ?? 1);
  const scopedBranch = branches.find((b) => b.id === scopedBranchId);

  const handleRunBillingReminders = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendFeedback(null);
    setAutomationBusy(true);
    try {
      const res = await apiRequest<{
        generatedInvoices: number;
        overdueFlagged: number;
        remindersSent: number;
        remindersQueued: number;
        suspendedCount: number;
      }>(
        '/api/billing/run-reminders',
        {
          method: 'POST',
          body: JSON.stringify({
            branchId: isSuperAdmin ? scopedBranchId : activeUser.branchId,
            billingMonth,
            generateMissing,
            graceDays,
            autoSuspend,
          }),
        },
        activeUser.id
      );
      setSendFeedback({
        kind: 'ok',
        text: `Billing run complete: ${res.generatedInvoices} invoice(s) generated, ${res.overdueFlagged} overdue flagged, ${res.remindersSent} WhatsApp sent / ${res.remindersQueued} queued, ${res.suspendedCount} suspended.`,
      });
      await onRefresh();
    } catch (err) {
      setSendFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Billing automation run failed.',
      });
    } finally {
      setAutomationBusy(false);
    }
  };

  const handleSendWhatsApp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendFeedback(null);
    try {
      const result = await apiRequest<{ status?: string }>(
        '/api/whatsapp/send',
        {
          method: 'POST',
          body: JSON.stringify({
            branchId: scopedBranchId,
            phoneNumber,
            content,
            messageType: 'chat',
          }),
        },
        activeUser.id
      );
      setContent('');
      setSendFeedback({
        kind: 'ok',
        text:
          result?.status === 'sent'
            ? 'Sent via linked WhatsApp Web bridge worker.'
            : result?.status === 'failed'
              ? 'Bridge worker rejected the message — logged as failed.'
              : 'Queued in branch WhatsApp log. Link a live WhatsApp Web bridge URL above to transmit to real phones.',
      });
      await onRefresh();
    } catch (err) {
      setSendFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to send WhatsApp message.',
      });
    }
  };

  const handleSimulateInbound = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendFeedback(null);
    try {
      await apiRequest('/api/v1/whatsapp/webhook', {
        method: 'POST',
        body: JSON.stringify({
          branchId: scopedBranchId,
          phoneNumber: simPhone,
          name: simName,
          message: simMessage,
        }),
      });
      setSendFeedback({ kind: 'ok', text: 'Inbound webhook recorded and lead check completed.' });
      await onRefresh();
    } catch (err) {
      setSendFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Webhook test failed.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <WhatsAppQrLinkPanel
        activeUser={activeUser}
        branches={branches}
        selectedBranchId={scopedBranchId}
        onSelectBranchId={isSuperAdmin ? setBranchId : undefined}
        onChanged={onRefresh}
      />

      <form
        onSubmit={handleRunBillingReminders}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              Automated Monthly Billing &amp; Overdue WhatsApp Reminders
            </h3>
            <p className="text-xs text-slate-500">
              Generates missing invoices for active subscribers, flags overdue bills, queues/sends WhatsApp reminders via this branch&apos;s session, and optionally suspends accounts past grace days.
            </p>
          </div>
          <span className="text-[11px] font-semibold px-2.5 py-1 rounded bg-slate-100 text-slate-700">
            {scopedBranch?.name || 'Scoped Branch'}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Billing Month</label>
            <input
              type="month"
              value={billingMonth}
              onChange={(e) => setBillingMonth(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Grace Days Before Suspend</label>
            <input
              type="number"
              min={0}
              max={60}
              value={graceDays}
              onChange={(e) => setGraceDays(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div className="space-y-1.5 pb-1">
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={generateMissing}
                onChange={(e) => setGenerateMissing(e.target.checked)}
              />
              Generate missing monthly invoices
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSuspend}
                onChange={(e) => setAutoSuspend(e.target.checked)}
              />
              Auto-suspend past grace period
            </label>
          </div>
          <button
            type="submit"
            disabled={automationBusy}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50"
          >
            {automationBusy ? 'Running...' : 'Run Billing & Reminders'}
          </button>
        </div>
      </form>

      {sendFeedback && (
        <div
          role={sendFeedback.kind === 'err' ? 'alert' : 'status'}
          className={`p-3 rounded-xl border text-xs font-medium ${
            sendFeedback.kind === 'err'
              ? 'bg-red-50 border-red-200 text-red-700'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          {sendFeedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleSendWhatsApp}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
        >
          <h3 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
            <MessageCircle className="w-4 h-4 text-emerald-700" />
            Send Branch WhatsApp Message
          </h3>
          <p className="text-xs text-slate-500">
            Dispatches via the selected branch&apos;s own linked WhatsApp Business account.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {isSuperAdmin ? (
              <select
                value={scopedBranchId}
                onChange={(e) => setBranchId(Number(e.target.value))}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.whatsapp.displayPhone || b.phone})
                  </option>
                ))}
              </select>
            ) : (
              <div className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 text-slate-700 font-medium truncate">
                {scopedBranch?.name || 'My Branch'}
              </div>
            )}
            <input
              required
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="+92 300 0000000"
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <textarea
            required
            rows={2}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Write message or invoice reminder..."
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <button
            type="submit"
            className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer inline-flex items-center gap-1.5"
          >
            <Send className="w-3.5 h-3.5" /> Send via Branch WhatsApp
          </button>
        </form>

        <form
          onSubmit={handleSimulateInbound}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
        >
          <h3 className="font-display text-base font-semibold text-slate-900">
            Test Incoming WhatsApp Webhook → Auto Lead
          </h3>
          <p className="text-xs text-slate-500">
            Simulates Meta webhook delivery to <code>/api/v1/whatsapp/webhook</code>. Unknown numbers automatically create a Sales Lead.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              required
              value={simName}
              onChange={(e) => setSimName(e.target.value)}
              placeholder="Sender Name"
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              required
              value={simPhone}
              onChange={(e) => setSimPhone(e.target.value)}
              placeholder="+92..."
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <textarea
            required
            rows={2}
            value={simMessage}
            onChange={(e) => setSimMessage(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <button
            type="submit"
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
          >
            Trigger Inbound Webhook
          </button>
        </form>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="font-display text-base font-semibold text-slate-900 mb-3">
            WhatsApp Message Log ({whatsappLogs.length})
          </h3>
          <div className="divide-y divide-slate-100 max-h-[360px] overflow-y-auto text-sm">
            {whatsappLogs.map((w) => (
              <div key={w.id} className="py-3">
                <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
                  <span>
                    {w.direction.toUpperCase()} · {w.phoneNumber} ·{' '}
                    {branches.find((b) => b.id === w.branchId)?.prefix}
                  </span>
                  <span className="uppercase">{w.status}</span>
                </div>
                <p className="text-slate-800 mt-1 text-xs leading-relaxed">{w.content}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="font-display text-base font-semibold text-slate-900 mb-3 flex items-center gap-2">
            <Mail className="w-4 h-4 text-blue-700" />
            Branch SMTP Email Dispatch Log ({emailLogs.length})
          </h3>
          <div className="divide-y divide-slate-100 max-h-[360px] overflow-y-auto text-sm">
            {emailLogs.map((e) => (
              <div key={e.id} className="py-3">
                <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
                  <span>From: {e.fromAddress}</span>
                  <span className="text-emerald-700 uppercase">{e.status}</span>
                </div>
                <div className="font-medium text-slate-900 text-xs mt-1">{e.subject}</div>
                <div className="text-xs text-slate-500">
                  To: {e.toEmail} · Template: {e.template}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ================= BRANCHES, GATEWAYS & API VIEW ================= */
export const BranchesIntegrationsView: React.FC<{
  activeUser: User;
  branches: Branch[];
  apiKeys: ApiKeyRecord[];
  radiusNasDevices: RadiusNasDevice[];
  onRefresh: () => Promise<void>;
}> = ({ activeUser, branches, apiKeys, radiusNasDevices, onRefresh }) => {
  const isSuperAdmin = activeUser.role === 'super-admin';
  const [activeTab, setActiveTab] = useState<'gateways' | 'radius_nas' | 'api_keys' | 'modules'>('gateways');
  const [selectedBranchId, setSelectedBranchId] = useState<number>(
    isSuperAdmin ? (branches[0]?.id ?? 1) : (activeUser.branchId ?? branches[0]?.id ?? 1)
  );
  const selectedBranch =
    (isSuperAdmin
      ? branches.find((b) => b.id === selectedBranchId)
      : branches.find((b) => b.id === activeUser.branchId)) ?? branches[0];

  const [newBranch, setNewBranch] = useState({
    name: '',
    code: '',
    city: '',
    address: '',
    phone: '',
    email: '',
    servicesSummary: '',
    invoiceNotes: '',
    bankAccountsText: '',
    latitude: '',
    longitude: '',
  });
  const [editingBranchId, setEditingBranchId] = useState<number | null>(null);
  const [editBranch, setEditBranch] = useState({
    name: '',
    city: '',
    address: '',
    phone: '',
    email: '',
    servicesSummary: '',
    invoiceNotes: '',
    bankAccountsText: '',
    latitude: '',
    longitude: '',
    isActive: true,
  });
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');

  const [smtpHost, setSmtpHost] = useState(selectedBranch?.smtp.host ?? '');
  const [smtpPort, setSmtpPort] = useState(selectedBranch?.smtp.port ?? 465);
  const [smtpEncryption, setSmtpEncryption] = useState<'ssl' | 'tls' | 'none'>(
    selectedBranch?.smtp.encryption ?? 'ssl'
  );
  const [smtpUser, setSmtpUser] = useState(selectedBranch?.smtp.username ?? '');
  const [smtpPassword, setSmtpPassword] = useState('');
  const [smtpFromName, setSmtpFromName] = useState(selectedBranch?.smtp.fromName ?? '');
  const [smtpFromAddress, setSmtpFromAddress] = useState(selectedBranch?.smtp.fromAddress ?? '');
  const [smtpTestEmail, setSmtpTestEmail] = useState(activeUser.email ?? '');
  const [smtpTestBusy, setSmtpTestBusy] = useState(false);
  const [waPhoneId, setWaPhoneId] = useState(selectedBranch?.whatsapp.phoneNumberId ?? '');
  const [waDisplay, setWaDisplay] = useState(selectedBranch?.whatsapp.displayPhone ?? '');
  const [jcId, setJcId] = useState(selectedBranch?.paymentGateway.jazzcashMerchantId ?? '');
  const [epId, setEpId] = useState(selectedBranch?.paymentGateway.easypaisaStoreId ?? '');
  const [jcSaltInput, setJcSaltInput] = useState('');
  const [epHashKeyInput, setEpHashKeyInput] = useState('');
  const [bankAccountsText, setBankAccountsText] = useState(selectedBranch?.bankAccountsText ?? '');
  const [invoiceNotes, setInvoiceNotes] = useState(selectedBranch?.invoiceNotes ?? '');
  const [branchPhone, setBranchPhone] = useState(selectedBranch?.phone ?? '');
  const [branchEmail, setBranchEmail] = useState(selectedBranch?.email ?? '');
  const [branchAddress, setBranchAddress] = useState(selectedBranch?.address ?? '');
  const [servicesSummary, setServicesSummary] = useState(selectedBranch?.servicesSummary ?? '');
  const [branchLat, setBranchLat] = useState(
    selectedBranch?.latitude !== undefined ? String(selectedBranch.latitude) : ''
  );
  const [branchLng, setBranchLng] = useState(
    selectedBranch?.longitude !== undefined ? String(selectedBranch.longitude) : ''
  );

  const syncFieldsFromBranch = (b: Branch) => {
    setSelectedBranchId(b.id);
    setSmtpHost(b.smtp.host);
    setSmtpPort(b.smtp.port ?? 465);
    setSmtpEncryption(b.smtp.encryption ?? 'ssl');
    setSmtpUser(b.smtp.username);
    setSmtpPassword('');
    setSmtpFromName(b.smtp.fromName ?? '');
    setSmtpFromAddress(b.smtp.fromAddress ?? '');
    setWaPhoneId(b.whatsapp.phoneNumberId);
    setWaDisplay(b.whatsapp.displayPhone);
    setJcId(b.paymentGateway.jazzcashMerchantId);
    setEpId(b.paymentGateway.easypaisaStoreId);
    setBankAccountsText(b.bankAccountsText ?? '');
    setInvoiceNotes(b.invoiceNotes ?? '');
    setBranchPhone(b.phone ?? '');
    setBranchEmail(b.email ?? '');
    setBranchAddress(b.address ?? '');
    setServicesSummary(b.servicesSummary ?? '');
    setBranchLat(b.latitude !== undefined ? String(b.latitude) : '');
    setBranchLng(b.longitude !== undefined ? String(b.longitude) : '');
    setJcSaltInput('');
    setEpHashKeyInput('');
  };

  const handleSaveBranchConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBranch) return;
    setSavedNotice(null);
    setErrorNotice(null);
    setBusy(true);
    try {
      await apiRequest(
        `/api/branches/${selectedBranch.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            smtp: {
              ...selectedBranch.smtp,
              host: smtpHost.trim(),
              port: Number(smtpPort) || 465,
              encryption: smtpEncryption,
              username: smtpUser.trim(),
              ...(smtpPassword.trim() ? { password: smtpPassword } : {}),
              fromName: smtpFromName.trim(),
              fromAddress: smtpFromAddress.trim(),
              configured: Boolean(smtpHost.trim() && smtpUser.trim()),
            },
            whatsapp: {
              ...selectedBranch.whatsapp,
              phoneNumberId: waPhoneId,
              displayPhone: waDisplay,
              connected: Boolean(waPhoneId),
            },
            paymentGateway: {
              ...selectedBranch.paymentGateway,
              jazzcashMerchantId: jcId,
              jazzcashEnabled: Boolean(jcId),
              easypaisaStoreId: epId,
              easypaisaEnabled: Boolean(epId),
            },
            phone: branchPhone,
            email: branchEmail,
            address: branchAddress,
            servicesSummary,
            bankAccountsText,
            invoiceNotes,
            latitude: branchLat === '' ? null : Number(branchLat),
            longitude: branchLng === '' ? null : Number(branchLng),
          }),
        },
        activeUser.id
      );
      if (jcSaltInput.trim() || epHashKeyInput.trim()) {
        await apiRequest(
          `/api/branches/${selectedBranch.id}/payment-secrets`,
          {
            method: 'POST',
            body: JSON.stringify({
              jazzcashIntegritySalt: jcSaltInput.trim() || undefined,
              easypaisaHashKey: epHashKeyInput.trim() || undefined,
            }),
          },
          activeUser.id
        );
        setJcSaltInput('');
        setEpHashKeyInput('');
      }
      setSmtpPassword('');
      setSavedNotice(`Saved SMTP credentials, invoice settings, map pin & gateways for ${selectedBranch.name}.`);
      await onRefresh();
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Failed to save branch settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedNotice(null);
    setErrorNotice(null);
    setBusy(true);
    try {
      const created = await apiRequest<Branch>(
        '/api/branches',
        {
          method: 'POST',
          body: JSON.stringify({
            ...newBranch,
            latitude: newBranch.latitude === '' ? undefined : Number(newBranch.latitude),
            longitude: newBranch.longitude === '' ? undefined : Number(newBranch.longitude),
          }),
        },
        activeUser.id
      );
      setNewBranch({
        name: '',
        code: '',
        city: '',
        address: '',
        phone: '',
        email: '',
        servicesSummary: '',
        invoiceNotes: '',
        bankAccountsText: '',
        latitude: '',
        longitude: '',
      });
      setSavedNotice(`Created branch ${created.name} (${created.prefix}) with synced map pin.`);
      await onRefresh();
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Failed to create branch.');
    } finally {
      setBusy(false);
    }
  };

  const openEditBranch = (b: Branch) => {
    setEditingBranchId(b.id);
    setEditBranch({
      name: b.name,
      city: b.city,
      address: b.address,
      phone: b.phone,
      email: b.email,
      servicesSummary: b.servicesSummary ?? '',
      invoiceNotes: b.invoiceNotes ?? '',
      bankAccountsText: b.bankAccountsText ?? '',
      latitude: b.latitude !== undefined ? String(b.latitude) : '',
      longitude: b.longitude !== undefined ? String(b.longitude) : '',
      isActive: b.isActive !== false,
    });
    setErrorNotice(null);
  };

  const handleUpdateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBranchId) return;
    setSavedNotice(null);
    setErrorNotice(null);
    setBusy(true);
    try {
      await apiRequest(`/api/branches/${editingBranchId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...editBranch,
          latitude: editBranch.latitude === '' ? null : Number(editBranch.latitude),
          longitude: editBranch.longitude === '' ? null : Number(editBranch.longitude),
        }),
      });
      setEditingBranchId(null);
      setSavedNotice('Branch profile updated successfully.');
      await onRefresh();
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Failed to update branch.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteBranch = async (b: Branch) => {
    setSavedNotice(null);
    setErrorNotice(null);
    try {
      await apiRequest(`/api/branches/${b.id}`, { method: 'DELETE' });
      setSavedNotice(`Deleted branch ${b.name}.`);
      await onRefresh();
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Failed to delete branch.');
    }
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    const created = await apiRequest<{ name: string; plainKey?: string }>(
      '/api/api-keys',
      {
        method: 'POST',
        body: JSON.stringify({
          branchId: selectedBranch?.id ?? null,
          name: newKeyName,
          permissions: ['radius.recharge', 'customers.read', 'invoices.read'],
        }),
      },
      activeUser.id
    );
    setNewKeyName('');
    setSavedNotice(
      created.plainKey
        ? `Issued API key "${created.name}". Copy once now (shown only once): ${created.plainKey}`
        : `Issued API key "${created.name}".`
    );
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-1.5 inline-flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => setActiveTab('gateways')}
          className={`px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'gateways'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Building2 className="w-3.5 h-3.5" />
          Branch Gateways &amp; Offices
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('radius_nas')}
          className={`px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'radius_nas'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Router className="w-3.5 h-3.5" />
          RADIUS NAS Configuration ({radiusNasDevices.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('api_keys')}
          className={`px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'api_keys'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <KeyRound className="w-3.5 h-3.5" />
          API Keys &amp; Webhooks ({apiKeys.length})
        </button>
        {activeUser.role === 'super-admin' && (
          <button
            type="button"
            onClick={() => setActiveTab('modules')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'modules'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Branch Modules (Admin Command)
          </button>
        )}
      </div>

      {savedNotice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-800">
          {savedNotice}
        </div>
      )}
      {errorNotice && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
          {errorNotice}
        </div>
      )}

      {activeTab === 'modules' && activeUser.role === 'super-admin' && (
        <BranchModulesTab
          activeUser={activeUser}
          branches={branches}
          onRefresh={onRefresh}
        />
      )}

      {activeTab === 'radius_nas' && (
        <RadiusNasTab
          activeUser={activeUser}
          branches={branches}
          radiusNasDevices={radiusNasDevices}
          onRefresh={onRefresh}
        />
      )}

      {/* Per-Branch Configurator */}
      {activeTab === 'gateways' && selectedBranch && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Per-Branch SMTP, WhatsApp & Payment Gateways
              </h2>
              <p className="text-xs text-slate-500">
                Each branch retains isolated merchant accounts, WhatsApp Business Phone ID, and SMTP relay.
              </p>
            </div>
            {isSuperAdmin ? (
              <select
                aria-label="Select Branch to Configure"
                value={selectedBranch.id}
                onChange={(e) => {
                  const found = branches.find((b) => b.id === Number(e.target.value));
                  if (found) syncFieldsFromBranch(found);
                }}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.prefix})
                  </option>
                ))}
              </select>
            ) : (
              <div className="px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-200 rounded-lg">
                Locked to: {selectedBranch.name} ({selectedBranch.prefix})
              </div>
            )}
          </div>

          <form onSubmit={handleSaveBranchConfig} className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-700">SMTP Email Relay</h3>
                {selectedBranch.smtp.passwordConfigured ? (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                    Password Saved
                  </span>
                ) : (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                    Password Missing
                  </span>
                )}
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">SMTP Host</label>
                <input
                  value={smtpHost}
                  onChange={(e) => setSmtpHost(e.target.value)}
                  placeholder="smtp.hostinger.com"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Port</label>
                  <input
                    type="number"
                    value={smtpPort}
                    onChange={(e) => setSmtpPort(Number(e.target.value) || 465)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Encryption</label>
                  <select
                    value={smtpEncryption}
                    onChange={(e) => setSmtpEncryption(e.target.value as 'ssl' | 'tls' | 'none')}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="ssl">SSL (465)</option>
                    <option value="tls">TLS (587)</option>
                    <option value="none">None (25)</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">SMTP Username (Sending Email)</label>
                <input
                  value={smtpUser}
                  onChange={(e) => setSmtpUser(e.target.value)}
                  placeholder="billing@yourdomain.com"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  SMTP Password (Write-Only, Encrypted)
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={smtpPassword}
                  onChange={(e) => setSmtpPassword(e.target.value)}
                  placeholder={
                    selectedBranch.smtp.passwordConfigured
                      ? 'Leave blank to keep saved password'
                      : 'Enter sending email password'
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">From Name</label>
                  <input
                    value={smtpFromName}
                    onChange={(e) => setSmtpFromName(e.target.value)}
                    placeholder="NexGen Billing"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">From Email</label>
                  <input
                    type="email"
                    value={smtpFromAddress}
                    onChange={(e) => setSmtpFromAddress(e.target.value)}
                    placeholder={smtpUser || 'billing@yourdomain.com'}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="email"
                  value={smtpTestEmail}
                  onChange={(e) => setSmtpTestEmail(e.target.value)}
                  placeholder="Test recipient email"
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg font-mono"
                />
                <button
                  type="button"
                  disabled={smtpTestBusy || !smtpTestEmail.trim()}
                  onClick={async () => {
                    setSmtpTestBusy(true);
                    setSavedNotice(null);
                    setErrorNotice(null);
                    try {
                      const res = await apiRequest<{ message?: string }>(
                        `/api/branches/${selectedBranch.id}/smtp/test`,
                        {
                          method: 'POST',
                          body: JSON.stringify({ toEmail: smtpTestEmail.trim() }),
                        }
                      );
                      setSavedNotice(res.message || `Test email sent to ${smtpTestEmail.trim()}.`);
                    } catch (err) {
                      setErrorNotice(
                        err instanceof Error ? err.message : 'SMTP test email failed.'
                      );
                    } finally {
                      setSmtpTestBusy(false);
                    }
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {smtpTestBusy ? 'Sending...' : 'Test SMTP'}
                </button>
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-slate-700">
                Meta WhatsApp Business (Own Number)
              </h3>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Phone Number ID</label>
                <input
                  value={waPhoneId}
                  onChange={(e) => setWaPhoneId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Display Number</label>
                <input
                  value={waDisplay}
                  onChange={(e) => setWaDisplay(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-slate-700">Payment Gateways</h3>
              <div>
                <label className="block text-xs text-slate-500 mb-1">JazzCash Merchant ID</label>
                <input
                  value={jcId}
                  onChange={(e) => setJcId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">EasyPaisa Store ID</label>
                <input
                  value={epId}
                  onChange={(e) => setEpId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
            </div>

            <div className="md:col-span-3 grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-100">
              <div className="md:col-span-3">
                <h3 className="text-xs font-semibold text-slate-800">
                  Public Branch Services &amp; Office Profile (Shown on /branches/{selectedBranch.code})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Updates here appear strictly on this branch&apos;s public page and branch-routed requests.
                </p>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Branch Phone</label>
                <input
                  value={branchPhone}
                  onChange={(e) => setBranchPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Branch Email</label>
                <input
                  type="email"
                  value={branchEmail}
                  onChange={(e) => setBranchEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Office Address</label>
                <input
                  value={branchAddress}
                  onChange={(e) => setBranchAddress(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs text-slate-500 mb-1">
                  Services Offered by This Branch (comma-separated)
                </label>
                <textarea
                  rows={2}
                  value={servicesSummary}
                  onChange={(e) => setServicesSummary(e.target.value)}
                  placeholder="e.g. FTTH Broadband, Corporate DIA, Fiber Maintenance, CCTV Networking"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="md:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Invoice Bank Deposit / Account Details (Printed in Notes Area)
                </label>
                <textarea
                  rows={4}
                  value={bankAccountsText}
                  onChange={(e) => setBankAccountsText(e.target.value)}
                  placeholder={'For Bank Deposit:\nTitle: NEXGEN TELECOMMUNICATION\nBank Name: Allied Bank\nAccount No.: ...'}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Additional Branch Invoice Notes
                </label>
                <textarea
                  rows={4}
                  value={invoiceNotes}
                  onChange={(e) => setInvoiceNotes(e.target.value)}
                  placeholder="Optional payment reminders or local branch billing notes..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    JazzCash Integrity Salt (Server-Only, Write-Only)
                  </label>
                  <input
                    type="password"
                    value={jcSaltInput}
                    onChange={(e) => setJcSaltInput(e.target.value)}
                    placeholder="Enter new Integrity Salt to verify /api/webhooks/jazzcash"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                  <div className="text-[10.5px] text-slate-500 mt-1 font-mono">
                    Callback: POST /api/webhooks/jazzcash?branchId={selectedBranch.id}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    EasyPaisa Hash Key (Server-Only, Write-Only)
                  </label>
                  <input
                    type="password"
                    value={epHashKeyInput}
                    onChange={(e) => setEpHashKeyInput(e.target.value)}
                    placeholder="Enter new Hash Key to verify /api/webhooks/easypaisa"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                  <div className="text-[10.5px] text-slate-500 mt-1 font-mono">
                    Callback: POST /api/webhooks/easypaisa?branchId={selectedBranch.id}
                  </div>
                </div>
              </div>
              <div className="md:col-span-2">
                <BranchLocationPicker
                  labelPrefix={`${selectedBranch.name} Map Pin`}
                  city={selectedBranch.city}
                  address={branchAddress}
                  latitude={branchLat}
                  longitude={branchLng}
                  onChange={({ latitude, longitude }) => {
                    setBranchLat(latitude);
                    setBranchLng(longitude);
                  }}
                />
              </div>
            </div>

            <div className="md:col-span-3 flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" /> {busy ? 'Saving...' : 'Save Branch Settings'}
              </button>
            </div>
          </form>

          <InvoiceSettingsAndCronPanel branch={selectedBranch} onSaved={onRefresh} />

          <div className="pt-4 border-t border-slate-200">
            <WhatsAppQrLinkPanel
              activeUser={activeUser}
              branches={branches}
              selectedBranchId={selectedBranch.id}
              onSelectBranchId={isSuperAdmin ? (id) => {
                const found = branches.find((b) => b.id === id);
                if (found) syncFieldsFromBranch(found);
              } : undefined}
              onChanged={onRefresh}
            />
          </div>
        </div>
      )}

      {/* Branches Directory (Edit / Delete for Super Admin) */}
      {activeTab === 'gateways' && activeUser.role === 'super-admin' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Registered Branch Offices ({branches.length})
            </h3>
            <p className="text-xs text-slate-500">
              Edit branch details, public services summary, or remove unused branches.
            </p>
          </div>
          {editingBranchId !== null && (
            <form
              onSubmit={handleUpdateBranch}
              className="p-5 bg-amber-50/70 border-b border-amber-200 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                  Editing Branch #{editingBranchId}
                </h4>
                <button
                  type="button"
                  onClick={() => setEditingBranchId(null)}
                  className="text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  required
                  value={editBranch.name}
                  onChange={(e) => setEditBranch({ ...editBranch, name: e.target.value })}
                  placeholder="Branch Name"
                  className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                />
                <input
                  required
                  value={editBranch.city}
                  onChange={(e) => setEditBranch({ ...editBranch, city: e.target.value })}
                  placeholder="City"
                  className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                />
                <input
                  required
                  value={editBranch.phone}
                  onChange={(e) => setEditBranch({ ...editBranch, phone: e.target.value })}
                  placeholder="Phone"
                  className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-mono"
                />
                <input
                  required
                  type="email"
                  value={editBranch.email}
                  onChange={(e) => setEditBranch({ ...editBranch, email: e.target.value })}
                  placeholder="Branch Email"
                  className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                />
                <input
                  required
                  value={editBranch.address}
                  onChange={(e) => setEditBranch({ ...editBranch, address: e.target.value })}
                  placeholder="Office Address"
                  className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg sm:col-span-2"
                />
                <input
                  value={editBranch.servicesSummary}
                  onChange={(e) => setEditBranch({ ...editBranch, servicesSummary: e.target.value })}
                  placeholder="Services offered (comma-separated, shown on home & branch page)"
                  className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg sm:col-span-3"
                />
                <BranchLocationPicker
                  labelPrefix="Branch Office Map Pin"
                  city={editBranch.city}
                  address={editBranch.address}
                  latitude={editBranch.latitude}
                  longitude={editBranch.longitude}
                  onChange={({ latitude, longitude, city }) =>
                    setEditBranch((prev) => ({
                      ...prev,
                      latitude,
                      longitude,
                      city: city ?? prev.city,
                    }))
                  }
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editBranch.isActive}
                    onChange={(e) => setEditBranch({ ...editBranch, isActive: e.target.checked })}
                  />
                  Branch Active
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
                >
                  {busy ? 'Saving...' : 'Save Branch Changes'}
                </button>
              </div>
            </form>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Branch</th>
                  <th className="py-2.5 px-4">Code / Prefix</th>
                  <th className="py-2.5 px-4">City &amp; Contact</th>
                  <th className="py-2.5 px-4">Services Summary</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {branches.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-medium text-slate-900">{b.name}</td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600">
                      {b.code} · {b.prefix}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">
                      {b.city} · {b.phone}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-500 max-w-xs truncate">
                      {b.servicesSummary || '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditBranch(b)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" /> Edit
                        </button>
                        {branches.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDeleteBranch(b)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 border border-red-200 rounded-md hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" /> Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create New Branch (Super Admin Only) */}
      {activeTab === 'gateways' && activeUser.role === 'super-admin' && (
        <form
          onSubmit={handleCreateBranch}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <h3 className="font-display text-base font-semibold text-slate-900">
            Add New Branch (Auto-Prefix NGT-[CODE])
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              required
              value={newBranch.name}
              onChange={(e) => setNewBranch({ ...newBranch, name: e.target.value })}
              placeholder="Branch Name (e.g. Lahore Gulberg Branch)"
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              required
              value={newBranch.code}
              onChange={(e) => setNewBranch({ ...newBranch, code: e.target.value.toUpperCase() })}
              placeholder="Short Code (e.g. LHR)"
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono uppercase"
            />
            <input
              required
              value={newBranch.city}
              onChange={(e) => setNewBranch({ ...newBranch, city: e.target.value })}
              placeholder="City"
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              required
              value={newBranch.address}
              onChange={(e) => setNewBranch({ ...newBranch, address: e.target.value })}
              placeholder="Office Address"
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg sm:col-span-2"
            />
            <input
              required
              value={newBranch.phone}
              onChange={(e) => setNewBranch({ ...newBranch, phone: e.target.value })}
              placeholder="Phone"
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
            />
            <input
              required
              type="email"
              value={newBranch.email}
              onChange={(e) => setNewBranch({ ...newBranch, email: e.target.value })}
              placeholder="Branch Email"
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg sm:col-span-2"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> {busy ? 'Creating...' : 'Create Branch'}
            </button>
            <input
              value={newBranch.servicesSummary}
              onChange={(e) => setNewBranch({ ...newBranch, servicesSummary: e.target.value })}
              placeholder="Services offered (e.g. FTTH Broadband, Corporate DIA, CCTV & Fiber Maintenance)"
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg sm:col-span-3"
            />
            <BranchLocationPicker
              labelPrefix="New Branch Map Pin"
              city={newBranch.city}
              address={newBranch.address}
              latitude={newBranch.latitude}
              longitude={newBranch.longitude}
              onChange={({ latitude, longitude, city }) =>
                setNewBranch((prev) => ({
                  ...prev,
                  latitude,
                  longitude,
                  city: prev.city || city || '',
                }))
              }
            />
          </div>
        </form>
      )}

      {/* API Keys & RADIUS REST Layer */}
      {activeTab === 'api_keys' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-blue-700" />
                External Integrations & FreeRADIUS Bridge API Keys
              </h3>
              <p className="text-xs text-slate-500">
                Live REST endpoints: <code>POST /api/v1/radius/recharge</code>,{' '}
                <code>GET /api/v1/coverage/check</code>, <code>POST /api/v1/whatsapp/webhook</code>
              </p>
            </div>
            <form onSubmit={handleCreateKey} className="flex gap-2">
              <input
                required
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                placeholder="Key name (e.g. MikroTik NAS)"
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer whitespace-nowrap"
              >
                Issue Key
              </button>
            </form>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Integration Name</th>
                  <th className="py-2.5 px-4">Key Token</th>
                  <th className="py-2.5 px-4">Branch Scope</th>
                  <th className="py-2.5 px-4">Permissions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {apiKeys.map((k) => (
                  <tr key={k.id}>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{k.name}</td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700">{k.keyPreview}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">
                      {k.branchId
                        ? branches.find((b) => b.id === k.branchId)?.name
                        : 'Global HQ'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-500">
                      {k.permissions.join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
