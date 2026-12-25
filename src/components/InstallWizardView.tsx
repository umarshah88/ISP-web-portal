import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Database,
  Lock,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiRequest, type AuthSessionResponse } from '../api/client';
import type { InstallCheckItem, InstallDbMode } from '../shared/installChecks';
import { HostingerExportCard } from './HostingerExportCard';

interface InstallWizardViewProps {
  embedded?: boolean;
  onInstalled?: (session: AuthSessionResponse) => Promise<void> | void;
  onBackPublic?: () => void;
  onGoAdminLogin?: () => void;
}

interface InstallStatusPayload {
  installed: boolean;
  locked: boolean;
  installedAt: string | null;
  superAdminClaimed: boolean;
  superAdminEmail: string;
  savedDb: {
    mode: InstallDbMode;
    host: string;
    port: number;
    database: string;
    username: string;
  };
}

interface InstallChecksPayload {
  checks: InstallCheckItem[];
  ready: boolean;
  summary: { ok: number; warn: number; fail: number };
  system: {
    nodeVersion: string;
    platform: string;
    arch: string;
    memoryFreeMb: number;
    memoryTotalMb: number;
  };
}

const inputCls =
  'w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 text-slate-900';
const labelCls = 'block text-[11px] font-semibold text-slate-700 mb-1';

export const InstallWizardView: React.FC<InstallWizardViewProps> = ({
  embedded = false,
  onInstalled,
  onBackPublic,
  onGoAdminLogin,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [status, setStatus] = useState<InstallStatusPayload | null>(null);
  const [checksData, setChecksData] = useState<InstallChecksPayload | null>(null);
  const [checksError, setChecksError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // DB config
  const [dbMode, setDbMode] = useState<InstallDbMode>('json');
  const [dbHost, setDbHost] = useState('127.0.0.1');
  const [dbPort, setDbPort] = useState('3306');
  const [dbName, setDbName] = useState('nexgen_isp');
  const [dbUser, setDbUser] = useState('');
  const [dbPass, setDbPass] = useState('');
  const [dbTestMsg, setDbTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingDb, setTestingDb] = useState(false);

  // Admin account config
  const [adminName, setAdminName] = useState('Central HQ Super Admin');
  const [adminEmail, setAdminEmail] = useState('admin@nexgentelecom.pk');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirm, setAdminConfirm] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setChecksError(null);
    try {
      const st = await apiRequest<InstallStatusPayload>('/api/install/status');
      setStatus(st);
      setAdminEmail(st.superAdminEmail || 'admin@nexgentelecom.pk');
      if (st.savedDb) {
        setDbMode(st.savedDb.mode || 'json');
        if (st.savedDb.mode !== 'json') {
          setDbHost(st.savedDb.host || '127.0.0.1');
          setDbPort(String(st.savedDb.port || (st.savedDb.mode === 'mysql' ? 3306 : 5432)));
          setDbName(st.savedDb.database || 'nexgen_isp');
          setDbUser(st.savedDb.username || '');
        }
      }

      try {
        const chk = await apiRequest<InstallChecksPayload>('/api/install/checks');
        setChecksData(chk);
      } catch (err) {
        setChecksData(null);
        setChecksError(
          err instanceof Error
            ? err.message
            : 'System checks are locked. Sign in as Super Admin to view diagnostics.'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach installation service.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleTestDb = async () => {
    setTestingDb(true);
    setDbTestMsg(null);
    try {
      const res = await apiRequest<{ ok: boolean; latencyMs: number; message: string }>(
        '/api/install/test-db',
        {
          method: 'POST',
          body: JSON.stringify({
            mode: dbMode,
            host: dbHost,
            port: Number(dbPort),
            database: dbName,
            username: dbUser,
            password: dbPass,
          }),
        }
      );
      setDbTestMsg({
        ok: res.ok,
        text: `${res.message} (${res.latencyMs}ms)`,
      });
    } catch (err) {
      setDbTestMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Database connection check failed.',
      });
    } finally {
      setTestingDb(false);
    }
  };

  const handleComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setDoneMsg(null);
    if (adminPassword.length < 8) {
      setErrorMsg('Super Admin password must be at least 8 characters.');
      return;
    }
    if (adminPassword !== adminConfirm) {
      setErrorMsg('Super Admin password confirmation does not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<
        AuthSessionResponse & { installed: boolean; locked: boolean }
      >('/api/install/complete', {
        method: 'POST',
        body: JSON.stringify({
          db: {
            mode: dbMode,
            host: dbHost,
            port: Number(dbPort),
            database: dbName,
            username: dbUser,
            password: dbPass,
          },
          admin: {
            name: adminName,
            email: adminEmail,
            password: adminPassword,
            confirmPassword: adminConfirm,
          },
        }),
      });
      setDoneMsg('Installation completed and locked securely! Your Super Admin account is active.');
      setAdminPassword('');
      setAdminConfirm('');
      setStep(4);
      await loadAll();
      if (onInstalled) {
        await onInstalled(res);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to complete installation.');
    } finally {
      setSubmitting(false);
    }
  };

  const wrapperCls = embedded
    ? 'space-y-5'
    : 'min-h-screen bg-slate-50 flex flex-col';

  const statusIcon = (s: InstallCheckItem['status']) => {
    if (s === 'ok') return <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />;
    if (s === 'warn') return <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />;
    return <XCircle className="w-4 h-4 text-red-600 shrink-0" />;
  };

  const lockedForVisitor = Boolean(status?.locked && checksError && !embedded);

  return (
    <div className={wrapperCls}>
      {!embedded && (
        <header className="bg-white border-b border-slate-200 px-6 py-3.5">
          <div className="mx-auto max-w-5xl flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <img
                src="/brand/nexgen-logo-horizontal.png"
                alt="NexGen Telecommunication"
                className="h-9 w-auto object-contain"
              />
              <span className="text-slate-300">/</span>
              <span className="text-xs font-semibold text-slate-700">
                Setup &amp; Installation Wizard
              </span>
            </div>
            {onBackPublic && (
              <button
                type="button"
                onClick={onBackPublic}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Public Website
              </button>
            )}
          </div>
        </header>
      )}

      <div className={embedded ? 'space-y-5' : 'mx-auto w-full max-w-5xl px-6 py-10 space-y-5 flex-1'}>
        {/* Header Card */}
        <div className="bg-slate-950 text-white rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-amber-400 font-bold">
                Node.js + Express Installer
              </span>
              {status?.locked && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                  <Lock className="w-3 h-3" /> Locked
                </span>
              )}
            </div>
            <h1 className="font-display text-2xl font-bold">
              NexGen ISP Platform Setup Wizard
            </h1>
            <p className="text-xs text-slate-300 max-w-2xl">
              Check server permissions, runtime dependencies, database connectivity, and configure
              your Central HQ Super Admin credentials. (Requires Node.js hosting—not compatible with
              PHP/Laravel shared hosting.)
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg cursor-pointer shrink-0 self-start md:self-center"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Re-Run Checks
          </button>
        </div>

        {/* Step Indicator */}
        {!lockedForVisitor && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { id: 1, label: '1. Checks & Perms' },
              { id: 2, label: '2. Database' },
              { id: 3, label: '3. Admin Account' },
              { id: 4, label: '4. Complete' },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id as 1 | 2 | 3 | 4)}
                className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  step === s.id
                    ? 'bg-slate-900 text-amber-300 border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        )}

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
            Running server checks and verifying dependencies...
          </div>
        ) : lockedForVisitor ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
            <Lock className="w-8 h-8 text-emerald-700 mx-auto" />
            <h2 className="font-display text-lg font-bold text-slate-900">
              Installation Wizard Is Locked
            </h2>
            <p className="text-xs text-slate-600 max-w-md mx-auto">
              This instance was configured on{' '}
              <strong>
                {status?.installedAt ? new Date(status.installedAt).toLocaleString() : 'earlier'}
              </strong>{' '}
              and locked to protect your database settings and Super Admin credentials. Sign in at{' '}
              <code>/admin</code> to view diagnostics or update setup.
            </p>
            {onGoAdminLogin && (
              <button
                type="button"
                onClick={onGoAdminLogin}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" /> Open Super Admin Sign In
              </button>
            )}
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            {/* STEP 1: Checks */}
            {step === 1 && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-900">
                      Environment, Permissions &amp; Dependency Checks
                    </h2>
                    {checksData && (
                      <p className="text-xs text-slate-500 mt-0.5 font-mono">
                        Node v{checksData.system.nodeVersion} · {checksData.system.platform} (
                        {checksData.system.arch}) · RAM {checksData.system.memoryFreeMb}/
                        {checksData.system.memoryTotalMb} MB free
                      </p>
                    )}
                  </div>
                  {checksData && (
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                        {checksData.summary.ok} Passed
                      </span>
                      <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                        {checksData.summary.warn}{' '}
                        {checksData.summary.warn === 1 ? 'Warning' : 'Warnings'}
                      </span>
                      {checksData.summary.fail > 0 && (
                        <span className="px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200">
                          {checksData.summary.fail} Failed
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {checksError && (
                  <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
                    {checksError}
                  </div>
                )}

                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {(checksData?.checks ?? []).map((chk) => (
                    <div
                      key={chk.id}
                      className="px-4 py-3 flex items-start justify-between gap-3 bg-white"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        {statusIcon(chk.status)}
                        <div>
                          <div className="text-xs font-bold text-slate-900">
                            {chk.label}{' '}
                            <span className="font-mono text-[10px] font-normal uppercase text-slate-400 ml-1">
                              {chk.category}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600 mt-0.5">{chk.detail}</div>
                        </div>
                      </div>
                      <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0">
                        {chk.required ? 'Required' : 'Optional'}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={checksData ? !checksData.ready : false}
                    onClick={() => setStep(2)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    Next: Database Connection <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* STEP 2: Database */}
            {step === 2 && (
              <div className="space-y-4">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                    <Database className="w-4 h-4 text-amber-600" /> Database Connection Setup
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    The platform runs out-of-the-box with the built-in JSON datastore (
                    <code>data/nexgen-db.json</code>). You can also verify and record MySQL or
                    PostgreSQL host credentials for VPS/external deployments.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {(['json', 'mysql', 'postgres'] as InstallDbMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        setDbMode(mode);
                        setDbTestMsg(null);
                        if (mode === 'mysql') setDbPort('3306');
                        if (mode === 'postgres') setDbPort('5432');
                      }}
                      className={`p-3.5 rounded-xl border text-left cursor-pointer transition-colors ${
                        dbMode === mode
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-800 border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      <div className="font-display text-xs font-bold uppercase">
                        {mode === 'json' ? 'Built-in JSON Store' : mode === 'mysql' ? 'MySQL (TCP Check)' : 'PostgreSQL (TCP Check)'}
                      </div>
                      <div className={`text-[11px] mt-1 ${dbMode === mode ? 'text-slate-300' : 'text-slate-500'}`}>
                        {mode === 'json'
                          ? 'Active runtime datastore (recommended default).'
                          : 'Verifies host reachability & saves connection profile.'}
                      </div>
                    </button>
                  ))}
                </div>

                {dbMode !== 'json' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
                    <div>
                      <label className={labelCls}>Host</label>
                      <input className={inputCls} value={dbHost} onChange={(e) => setDbHost(e.target.value)} />
                    </div>
                    <div>
                      <label className={labelCls}>Port</label>
                      <input className={inputCls} value={dbPort} onChange={(e) => setDbPort(e.target.value)} />
                    </div>
                    <div>
                      <label className={labelCls}>Database Name</label>
                      <input className={inputCls} value={dbName} onChange={(e) => setDbName(e.target.value)} />
                    </div>
                    <div>
                      <label className={labelCls}>Username</label>
                      <input className={inputCls} value={dbUser} onChange={(e) => setDbUser(e.target.value)} />
                    </div>
                    <div className="sm:col-span-2">
                      <label className={labelCls}>Password (tested only, not stored in plaintext JSON)</label>
                      <input
                        type="password"
                        className={inputCls}
                        value={dbPass}
                        onChange={(e) => setDbPass(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                {dbTestMsg && (
                  <div
                    className={`p-3 rounded-lg text-xs border flex items-center gap-2 ${
                      dbTestMsg.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-red-50 border-red-200 text-red-700'
                    }`}
                  >
                    {dbTestMsg.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
                    <span>{dbTestMsg.text}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={testingDb}
                      onClick={() => void handleTestDb()}
                      className="px-3.5 py-2 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                    >
                      {testingDb ? 'Testing...' : 'Test Connection'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep(3)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg cursor-pointer"
                    >
                      Next: Admin Account <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 3: Admin Account */}
            {step === 3 && (
              <form onSubmit={handleComplete} className="space-y-4">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-amber-600" /> Central HQ Super Admin Credentials
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Set the Super Admin name, login email, and password. Completing setup writes{' '}
                    <code>data/install.lock</code> so the public installer cannot be re-run without
                    Super Admin authentication.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={labelCls}>Super Admin Name *</label>
                    <input
                      className={inputCls}
                      value={adminName}
                      onChange={(e) => setAdminName(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Super Admin Email *</label>
                    <input
                      type="email"
                      className={inputCls}
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Password (min 8 chars) *</label>
                    <input
                      type="password"
                      className={inputCls}
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Confirm Password *</label>
                    <input
                      type="password"
                      className={inputCls}
                      value={adminConfirm}
                      onChange={(e) => setAdminConfirm(e.target.value)}
                      required
                    />
                  </div>
                </div>

                {errorMsg && (
                  <div className="p-3 rounded-lg text-xs border bg-red-50 border-red-200 text-red-700">
                    {errorMsg}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    {submitting ? 'Saving & Locking...' : status?.locked ? 'Save Setup & Update Lock' : 'Complete Setup & Lock Installer'}
                  </button>
                </div>
              </form>
            )}

            {/* STEP 4: Complete */}
            {step === 4 && (
              <div className="py-6 text-center space-y-3">
                <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
                <h2 className="font-display text-lg font-bold text-slate-900">
                  {doneMsg || 'Setup Complete & Locked'}
                </h2>
                <p className="text-xs text-slate-600 max-w-md mx-auto">
                  Your Super Admin email (<strong>{adminEmail}</strong>), database profile (
                  <strong>{dbMode.toUpperCase()}</strong>), and install lock are saved.
                </p>
                {onGoAdminLogin && !embedded && (
                  <button
                    type="button"
                    onClick={onGoAdminLogin}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                  >
                    Go to Super Admin Console
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {!lockedForVisitor && <HostingerExportCard />}
      </div>
    </div>
  );
};
