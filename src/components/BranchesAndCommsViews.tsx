import React, { useState } from 'react';
import { Building2, KeyRound, Mail, MessageCircle, Plus, Router, Save, Send, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../api/client';
import type {
  ApiKeyRecord,
  Branch,
  EmailLog,
  RadiusNasDevice,
  User,
  WhatsAppLog,
} from '../shared/types';
import { BranchModulesTab } from './BranchModulesTab';
import { RadiusNasTab } from './RadiusNasTab';

/* ================= COMMUNICATIONS VIEW (WHATSAPP + SMTP) ================= */
export const CommunicationsView: React.FC<{
  activeUser: User;
  branches: Branch[];
  whatsappLogs: WhatsAppLog[];
  emailLogs: EmailLog[];
  onRefresh: () => Promise<void>;
}> = ({ activeUser, branches, whatsappLogs, emailLogs, onRefresh }) => {
  const [branchId, setBranchId] = useState<number>(activeUser.branchId ?? branches[0]?.id ?? 1);
  const [phoneNumber, setPhoneNumber] = useState('+92 301 5510290');
  const [content, setContent] = useState('');

  const [simPhone, setSimPhone] = useState('+92 302 9981122');
  const [simName, setSimName] = useState('City Pharmacy & Clinic');
  const [simMessage, setSimMessage] = useState(
    'Assalam-o-Alaikum, we need a True 30 Mbps business fiber line for our main office.'
  );

  const handleSendWhatsApp = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest(
      '/api/whatsapp/send',
      {
        method: 'POST',
        body: JSON.stringify({
          branchId,
          phoneNumber,
          content,
          messageType: 'chat',
        }),
      },
      activeUser.id
    );
    setContent('');
    await onRefresh();
  };

  const handleSimulateInbound = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/api/v1/whatsapp/webhook', {
      method: 'POST',
      body: JSON.stringify({
        branchId,
        phoneNumber: simPhone,
        name: simName,
        message: simMessage,
      }),
    });
    await onRefresh();
  };

  return (
    <div className="space-y-6">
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
            Dispatches via the selected branch&apos;s own Meta WhatsApp Business Cloud API number.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={branchId}
              onChange={(e) => setBranchId(Number(e.target.value))}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.whatsapp.displayPhone || b.phone})
                </option>
              ))}
            </select>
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
  const [activeTab, setActiveTab] = useState<'gateways' | 'radius_nas' | 'api_keys' | 'modules'>('gateways');
  const [selectedBranchId, setSelectedBranchId] = useState<number>(branches[0]?.id ?? 1);
  const selectedBranch = branches.find((b) => b.id === selectedBranchId) ?? branches[0];

  const [newBranch, setNewBranch] = useState({
    name: '',
    code: '',
    city: '',
    address: '',
    phone: '',
    email: '',
  });
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [newKeyName, setNewKeyName] = useState('');

  const [smtpHost, setSmtpHost] = useState(selectedBranch?.smtp.host ?? '');
  const [smtpUser, setSmtpUser] = useState(selectedBranch?.smtp.username ?? '');
  const [waPhoneId, setWaPhoneId] = useState(selectedBranch?.whatsapp.phoneNumberId ?? '');
  const [waDisplay, setWaDisplay] = useState(selectedBranch?.whatsapp.displayPhone ?? '');
  const [jcId, setJcId] = useState(selectedBranch?.paymentGateway.jazzcashMerchantId ?? '');
  const [epId, setEpId] = useState(selectedBranch?.paymentGateway.easypaisaStoreId ?? '');

  const syncFieldsFromBranch = (b: Branch) => {
    setSelectedBranchId(b.id);
    setSmtpHost(b.smtp.host);
    setSmtpUser(b.smtp.username);
    setWaPhoneId(b.whatsapp.phoneNumberId);
    setWaDisplay(b.whatsapp.displayPhone);
    setJcId(b.paymentGateway.jazzcashMerchantId);
    setEpId(b.paymentGateway.easypaisaStoreId);
  };

  const handleSaveBranchConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBranch) return;
    await apiRequest(
      `/api/branches/${selectedBranch.id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          smtp: { ...selectedBranch.smtp, host: smtpHost, username: smtpUser, configured: true },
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
        }),
      },
      activeUser.id
    );
    setSavedNotice(`Saved SMTP, WhatsApp, and Payment Gateway config for ${selectedBranch.name}.`);
    await onRefresh();
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    const created = await apiRequest<Branch>(
      '/api/branches',
      {
        method: 'POST',
        body: JSON.stringify(newBranch),
      },
      activeUser.id
    );
    setNewBranch({ name: '', code: '', city: '', address: '', phone: '', email: '' });
    setSavedNotice(`Created branch ${created.name} with prefix ${created.prefix}.`);
    await onRefresh();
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
          </div>

          <form onSubmit={handleSaveBranchConfig} className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-slate-700">SMTP Email Relay</h3>
              <div>
                <label className="block text-xs text-slate-500 mb-1">SMTP Host</label>
                <input
                  value={smtpHost}
                  onChange={(e) => setSmtpHost(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">SMTP Username</label>
                <input
                  value={smtpUser}
                  onChange={(e) => setSmtpUser(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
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

            <div className="md:col-span-3 flex justify-end">
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer inline-flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" /> Save Branch Settings
              </button>
            </div>
          </form>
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
              placeholder="Branch Name (e.g. Bhalwal Branch)"
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              required
              value={newBranch.code}
              onChange={(e) => setNewBranch({ ...newBranch, code: e.target.value })}
              placeholder="Short Code (e.g. BHL)"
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
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Create Branch
            </button>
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
