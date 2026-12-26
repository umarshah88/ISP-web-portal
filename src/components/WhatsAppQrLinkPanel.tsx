import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Link2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Unplug,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import type { Branch, User, WhatsAppLinkMode, WhatsAppQrStatus } from '../shared/types';

interface SessionResponse {
  branchId: number;
  branchName: string;
  branchCode: string;
  branchPrefix: string;
  linkMode: WhatsAppLinkMode;
  qrStatus: WhatsAppQrStatus;
  connected: boolean;
  displayPhone: string;
  linkedAccountName: string;
  linkedPhone: string;
  sessionName: string;
  bridgeUrl: string;
  bridgeConfigured: boolean;
  bridgeApiKeyPreview: string;
  qrDataUrl: string | null;
  lastQrGeneratedAt: string | null;
  lastConnectedAt: string | null;
  lastStatusNote: string;
  modeNote: string;
}

interface WhatsAppQrLinkPanelProps {
  activeUser: User;
  branches: Branch[];
  selectedBranchId?: number;
  onSelectBranchId?: (id: number) => void;
  onChanged?: () => Promise<void>;
}

const STATUS_BADGE: Record<WhatsAppQrStatus, string> = {
  connected: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  qr_ready: 'bg-blue-50 text-blue-800 border-blue-200',
  awaiting_bridge: 'bg-amber-50 text-amber-900 border-amber-300',
  error: 'bg-red-50 text-red-700 border-red-200',
  disconnected: 'bg-slate-100 text-slate-700 border-slate-300',
};

const STATUS_LABEL: Record<WhatsAppQrStatus, string> = {
  connected: 'WhatsApp Linked',
  qr_ready: 'Scan QR Code Now',
  awaiting_bridge: 'QR Ready (Bridge Required)',
  error: 'Connection Error',
  disconnected: 'Not Linked',
};

export const WhatsAppQrLinkPanel: React.FC<WhatsAppQrLinkPanelProps> = ({
  activeUser,
  branches,
  selectedBranchId,
  onSelectBranchId,
  onChanged,
}) => {
  const isSuperAdmin = activeUser.role === 'super-admin';
  const defaultBranchId = isSuperAdmin
    ? selectedBranchId ?? branches[0]?.id ?? 1
    : activeUser.branchId ?? branches[0]?.id ?? 1;

  const [localBranchId, setLocalBranchId] = useState<number>(defaultBranchId);
  const effectiveBranchId = isSuperAdmin
    ? selectedBranchId ?? localBranchId
    : activeUser.branchId ?? defaultBranchId;

  const [session, setSession] = useState<SessionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [linkedAccountName, setLinkedAccountName] = useState('');
  const [displayPhone, setDisplayPhone] = useState('');
  const [sessionName, setSessionName] = useState('');
  const [bridgeUrl, setBridgeUrl] = useState('');
  const [bridgeApiKey, setBridgeApiKey] = useState('');
  const [linkMode, setLinkMode] = useState<WhatsAppLinkMode>('web_qr');

  const loadSession = useCallback(async (targetId: number) => {
    setLoading(true);
    try {
      const data = await apiRequest<SessionResponse>(`/api/whatsapp/session/${targetId}`);
      setSession(data);
      setLinkedAccountName(data.linkedAccountName || '');
      setDisplayPhone(data.displayPhone || '');
      setSessionName(data.sessionName || `ngt-${data.branchCode.toLowerCase()}`);
      setBridgeUrl(data.bridgeUrl || '');
      setLinkMode(data.linkMode || 'web_qr');
      setBridgeApiKey('');
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load WhatsApp QR session.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (effectiveBranchId) void loadSession(effectiveBranchId);
  }, [effectiveBranchId, loadSession]);

  const handleBranchSwitch = (id: number) => {
    setLocalBranchId(id);
    onSelectBranchId?.(id);
    setNotice(null);
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const updated = await apiRequest<SessionResponse>(
        `/api/whatsapp/session/${effectiveBranchId}/config`,
        {
          method: 'POST',
          body: JSON.stringify({
            linkMode,
            linkedAccountName: linkedAccountName.trim(),
            displayPhone: displayPhone.trim(),
            sessionName: sessionName.trim(),
            bridgeUrl: bridgeUrl.trim(),
            bridgeApiKey: bridgeApiKey.trim() || undefined,
          }),
        }
      );
      setSession(updated);
      setBridgeApiKey('');
      setNotice({
        type: 'ok',
        text: `Saved isolated WhatsApp Business settings for ${updated.branchName}.`,
      });
      await onChanged?.();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save WhatsApp settings.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateQr = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const updated = await apiRequest<SessionResponse>(
        `/api/whatsapp/session/${effectiveBranchId}/generate-qr`,
        { method: 'POST' }
      );
      setSession(updated);
      setNotice({
        type: 'ok',
        text:
          updated.qrStatus === 'qr_ready'
            ? `Live QR code fetched for ${updated.branchName}. Scan from WhatsApp Business > Linked Devices.`
            : `Pairing QR generated for ${updated.branchName}. Attach your WhatsApp Web bridge URL below to complete live device pairing.`,
      });
      await onChanged?.();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not generate QR code.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const updated = await apiRequest<SessionResponse>(
        `/api/whatsapp/session/${effectiveBranchId}/disconnect`,
        { method: 'POST' }
      );
      setSession(updated);
      setNotice({
        type: 'ok',
        text: `Disconnected WhatsApp session for ${updated.branchName}. Other branches are unaffected.`,
      });
      await onChanged?.();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to disconnect session.',
      });
    } finally {
      setBusy(false);
    }
  };

  const activeBranch = branches.find((b) => b.id === effectiveBranchId);

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
            <QrCode className="w-4 h-4 text-emerald-700" />
            WhatsApp Web QR Scanner (Own Business Account)
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            {isSuperAdmin
              ? 'Link HQ and each branch separately to its own official WhatsApp Business account.'
              : `Isolated WhatsApp Business QR session strictly for ${activeBranch?.name ?? 'your branch'}.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSuperAdmin && (
            <select
              aria-label="Select branch for WhatsApp QR"
              value={effectiveBranchId}
              onChange={(e) => handleBranchSwitch(Number(e.target.value))}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.prefix})
                </option>
              ))}
            </select>
          )}
          {session && (
            <span
              className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border whitespace-nowrap ${
                STATUS_BADGE[session.qrStatus]
              }`}
            >
              {STATUS_LABEL[session.qrStatus]}
            </span>
          )}
        </div>
      </div>

      {notice && (
        <div
          role={notice.type === 'err' ? 'alert' : 'status'}
          className={`px-4 py-2.5 text-xs font-medium rounded-lg border ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {notice.text}
        </div>
      )}

      {loading && !session ? (
        <div className="py-8 text-center text-xs text-slate-500">Loading WhatsApp session...</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: QR Scanner Box */}
          <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-5 flex flex-col items-center text-center space-y-3">
            {session?.connected ? (
              <div className="w-48 h-48 rounded-xl bg-emerald-50 border-2 border-emerald-300 flex flex-col items-center justify-center p-4 space-y-2">
                <CheckCircle2 className="w-12 h-12 text-emerald-700" />
                <div className="text-xs font-bold text-emerald-900">Device Linked</div>
                <div className="text-[11px] font-mono text-emerald-800">
                  {session.linkedPhone || session.displayPhone}
                </div>
              </div>
            ) : session?.qrDataUrl ? (
              <img
                src={session.qrDataUrl}
                alt={`WhatsApp pairing QR code for ${session.branchName}`}
                className="w-48 h-48 rounded-xl bg-white p-2 border border-slate-300 shadow-xs"
              />
            ) : (
              <div className="w-48 h-48 rounded-xl bg-white border-2 border-dashed border-slate-300 flex flex-col items-center justify-center p-4 text-slate-400 space-y-2">
                <Smartphone className="w-10 h-10" />
                <span className="text-xs font-medium">No active QR code</span>
              </div>
            )}

            <div className="text-xs text-slate-600 leading-relaxed">
              <strong className="text-slate-900">How to link:</strong> Open{' '}
              <em>WhatsApp Business → Settings → Linked Devices → Link a Device</em> and scan this
              branch&apos;s QR code.
            </div>

            {session?.modeNote && (
              <div className="w-full text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2.5 flex items-start gap-2 text-left">
                <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>{session.modeNote}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGenerateQr()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                {session?.qrDataUrl ? 'Refresh QR Code' : 'Generate QR Code'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDisconnect()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-50 cursor-pointer"
              >
                <Unplug className="w-3.5 h-3.5" /> Disconnect
              </button>
            </div>
          </div>

          {/* Right: Account & Live Bridge Settings */}
          <form onSubmit={handleSaveConfig} className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Account / Business Name
                </label>
                <input
                  value={linkedAccountName}
                  onChange={(e) => setLinkedAccountName(e.target.value)}
                  placeholder="e.g. NexGen Sargodha HQ"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Official WhatsApp Business Number
                </label>
                <input
                  value={displayPhone}
                  onChange={(e) => setDisplayPhone(e.target.value)}
                  placeholder="+92 333 5008893"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Isolated Session ID
                </label>
                <input
                  value={sessionName}
                  onChange={(e) => setSessionName(e.target.value)}
                  placeholder={`ngt-${(activeBranch?.code ?? 'hq').toLowerCase()}`}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Connection Mode
                </label>
                <select
                  value={linkMode}
                  onChange={(e) => setLinkMode(e.target.value as WhatsAppLinkMode)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="web_qr">WhatsApp Web QR (Own Account)</option>
                  <option value="cloud_api">Meta WhatsApp Cloud API</option>
                </select>
              </div>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-blue-700" />
                  Live WhatsApp Web Bridge Worker (Optional)
                </div>
                {session?.bridgeConfigured && (
                  <span className="text-[10px] font-mono text-emerald-700 font-semibold">
                    Key stored ({session.bridgeApiKeyPreview})
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Standard shared hosting / web containers cannot run headless WhatsApp Web sockets
                directly. Enter your self-hosted WAHA / Baileys / Evolution API endpoint for this
                branch to pull a live scannable QR and send real WhatsApp notifications automatically.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  value={bridgeUrl}
                  onChange={(e) => setBridgeUrl(e.target.value)}
                  placeholder="https://wa-worker.yourdomain.com"
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-mono"
                />
                <input
                  type="password"
                  value={bridgeApiKey}
                  onChange={(e) => setBridgeApiKey(e.target.value)}
                  placeholder={
                    session?.bridgeConfigured
                      ? 'Leave blank to keep stored API key'
                      : 'Bridge API secret key'
                  }
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-mono"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {busy ? 'Saving...' : 'Save WhatsApp QR Settings'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
