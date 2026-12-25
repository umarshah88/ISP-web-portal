import React, { useState } from 'react';
import {
  ArrowLeft,
  Building2,
  KeyRound,
  Lock,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { apiRequest, type AuthSessionResponse, type PublicSitePayload } from '../api/client';
import { signInCustomerWithGoogle } from '../services/googleCustomerAuth';
import type { Branch, PortalEntryType, PortalType } from '../shared/types';

interface PortalAuthViewProps {
  siteData: PublicSitePayload;
  selectedPortal: PortalType;
  portalEntry: PortalEntryType;
  selectedBranchCode: string;
  onSelectBranchCode: (branchCode: string) => void;
  onAuthenticated: (session: AuthSessionResponse, branchCode: string) => void;
  onBackPublic: () => void;
  onGoRegister: () => void;
  onRefreshSiteData: () => Promise<void>;
}

export const PortalAuthView: React.FC<PortalAuthViewProps> = ({
  siteData,
  selectedPortal,
  portalEntry,
  selectedBranchCode,
  onSelectBranchCode,
  onAuthenticated,
  onBackPublic,
  onGoRegister,
  onRefreshSiteData,
}) => {
  const activeBranches = siteData.publicBranches;
  const selectedBranch: Branch | undefined =
    activeBranches.find(
      (b) => b.code.toUpperCase() === selectedBranchCode.toUpperCase()
    ) ?? activeBranches[0];

  const [email, setEmail] = useState(
    selectedPortal === 'super-admin' ? siteData.authStatus.superAdminEmail : ''
  );
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // First-Run Super Admin Claim state
  const [claimPassword, setClaimPassword] = useState('');
  const [claimConfirm, setClaimConfirm] = useState('');
  const [teamPassword, setTeamPassword] = useState('');

  const needsAdminClaim =
    selectedPortal === 'super-admin' &&
    !siteData.authStatus.superAdminClaimed &&
    !siteData.authStatus.hasEnvAdminPasscode;

  const isBranchSelectionPortal = selectedPortal === 'branch';

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (claimPassword.length < 8) {
      setErrorMsg('Super Admin password must be at least 8 characters.');
      return;
    }
    if (claimPassword !== claimConfirm) {
      setErrorMsg('Super Admin password confirmation does not match.');
      return;
    }
    if (teamPassword && teamPassword.length < 8) {
      setErrorMsg('Optional initial team password must be at least 8 characters.');
      return;
    }
    setSubmitting(true);
    try {
      const session = await apiRequest<AuthSessionResponse>('/api/auth/claim-admin', {
        method: 'POST',
        body: JSON.stringify({
          adminPassword: claimPassword,
          teamPassword: teamPassword || undefined,
        }),
      });
      await onRefreshSiteData();
      onAuthenticated(session, 'MAIN');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to initialize Super Admin.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const branchCodeToSend =
        selectedPortal === 'branch' ? selectedBranch?.code ?? selectedBranchCode : undefined;
      const session = await apiRequest<AuthSessionResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          portalType: selectedPortal,
          portalEntry,
          branchCode: branchCodeToSend,
        }),
      });
      onAuthenticated(session, branchCodeToSend || 'MAIN');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleCustomerAuth = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const { idToken } = await signInCustomerWithGoogle();
      const session = await apiRequest<AuthSessionResponse>('/api/auth/google-customer', {
        method: 'POST',
        body: JSON.stringify({ idToken }),
      });
      onAuthenticated(session, 'MAIN');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const entryMeta = (() => {
    if (portalEntry === 'admin' || selectedPortal === 'super-admin') {
      return {
        badge: 'Central HQ Authentication · /admin',
        title: 'Super Admin Portal Sign In',
        subtitle: 'Restricted to Central HQ Super Admin credentials.',
        cta: 'Sign In to Super Admin Console',
        icon: ShieldCheck,
      };
    }
    if (portalEntry === 'manager') {
      return {
        badge: `Branch Manager Console · /manager`,
        title: `${selectedBranch?.name ?? 'Branch'} Manager Sign In`,
        subtitle: `Sign in with approved Branch Manager credentials for ${selectedBranch?.name ?? 'your branch'} (${selectedBranch?.code ?? ''}).`,
        cta: `Sign In as ${selectedBranch?.code ?? 'Branch'} Manager`,
        icon: Building2,
      };
    }
    if (portalEntry === 'staff') {
      return {
        badge: `Branch Staff Console · /staff`,
        title: `${selectedBranch?.name ?? 'Branch'} Staff Sign In`,
        subtitle: `Restricted to Sales & Technical NOC staff assigned to ${selectedBranch?.name ?? 'your branch'} (${selectedBranch?.code ?? ''}).`,
        cta: `Sign In to ${selectedBranch?.code ?? 'Branch'} Staff Desk`,
        icon: Users,
      };
    }
    if (selectedPortal === 'customer') {
      return {
        badge: 'Subscriber Self-Service · /portal',
        title: 'Customer Self-Service Sign In',
        subtitle: 'Sign in with your approved NexGen subscriber email and password.',
        cta: 'Sign In to Customer Portal',
        icon: UserCheck,
      };
    }
    return {
      badge: `Branch Portal · ${selectedBranch?.prefix ?? ''}`,
      title: `${selectedBranch?.name ?? 'Branch'} Portal Sign In`,
      subtitle: `Restricted to approved managers and staff assigned to ${selectedBranch?.name} (${selectedBranch?.code}).`,
      cta: `Authenticate to ${selectedBranch?.code ?? 'Branch'} Portal`,
      icon: Building2,
    };
  })();

  const EntryIcon = entryMeta.icon;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200 px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src="/brand/nexgen-logo-horizontal.png"
              alt="NexGen Telecommunication"
              className="h-9 w-auto object-contain shrink-0"
            />
            <span className="text-xs text-slate-300">/</span>
            <span className="text-xs font-medium text-slate-600">{entryMeta.badge}</span>
          </div>
          <button
            type="button"
            onClick={onBackPublic}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Public Website
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div
          className={`w-full ${
            isBranchSelectionPortal
              ? 'max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'
              : 'max-w-lg'
          }`}
        >
          {/* Left Column only for Branch Manager / Branch Staff / Branch Route */}
          {isBranchSelectionPortal && (
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 mb-1">
                  <EntryIcon className="w-3.5 h-3.5" />
                  {portalEntry === 'manager'
                    ? 'Branch Manager Portal'
                    : portalEntry === 'staff'
                      ? 'Branch Staff Portal'
                      : 'Branch Portal'}
                </div>
                <h1 className="font-display text-lg font-bold text-slate-900">
                  Select Your Branch Office
                </h1>
                <p className="text-xs text-slate-500 mt-1">
                  Choose the branch assigned to your account. Operational modules are controlled by
                  Super Admin.
                </p>
              </div>

              <div className="space-y-2">
                {activeBranches.map((branch) => {
                  const isSelected =
                    selectedBranch?.code.toUpperCase() === branch.code.toUpperCase();
                  return (
                    <button
                      key={branch.id}
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        onSelectBranchCode(branch.code);
                      }}
                      className={`w-full text-left px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        isSelected
                          ? 'border-blue-700 bg-blue-50/60'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">
                          {branch.name}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{branch.city}</div>
                      </div>
                      <span className="font-mono text-[11px] font-medium text-slate-600 shrink-0">
                        {branch.prefix}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Right / Main Authentication Form */}
          <div
            className={`${
              isBranchSelectionPortal ? 'lg:col-span-7' : ''
            } bg-white border border-slate-200 rounded-xl p-6 sm:p-8`}
          >
            {needsAdminClaim ? (
              <form onSubmit={handleClaimAdmin} className="space-y-5">
                <div className="border-b border-slate-200 pb-4 flex items-start gap-3.5">
                  <img
                    src="/brand/nexgen-mark.png"
                    alt="NexGen Shield"
                    className="w-11 h-11 object-contain shrink-0 mt-0.5"
                  />
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 mb-1">
                      <KeyRound className="w-3.5 h-3.5" /> First-Run Security Setup
                    </div>
                    <h2 className="font-display text-xl font-bold text-slate-900">
                      Claim Super Admin Access
                    </h2>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      Set the Super Admin password for{' '}
                      <span className="font-mono font-medium">
                        {siteData.authStatus.superAdminEmail}
                      </span>{' '}
                      before opening the Central HQ console. All portal routes remain locked until
                      claimed.
                    </p>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <label
                      htmlFor="claim-admin-pass"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Super Admin Password (min 8 characters)
                    </label>
                    <input
                      id="claim-admin-pass"
                      required
                      minLength={8}
                      type="password"
                      value={claimPassword}
                      onChange={(e) => setClaimPassword(e.target.value)}
                      placeholder="Enter a strong Super Admin password"
                      className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="claim-admin-confirm"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Confirm Super Admin Password
                    </label>
                    <input
                      id="claim-admin-confirm"
                      required
                      minLength={8}
                      type="password"
                      value={claimConfirm}
                      onChange={(e) => setClaimConfirm(e.target.value)}
                      placeholder="Re-enter Super Admin password"
                      className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div className="pt-2 border-t border-slate-100">
                    <label
                      htmlFor="claim-team-pass"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Optional Initial Password for Seeded Branch Staff &amp; Approved Customers
                    </label>
                    <input
                      id="claim-team-pass"
                      minLength={8}
                      type="password"
                      value={teamPassword}
                      onChange={(e) => setTeamPassword(e.target.value)}
                      placeholder="Leave blank to set per-user passwords inside Staff & Access"
                      className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                {errorMsg && (
                  <div
                    role="alert"
                    className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg"
                  >
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'Securing & Signing In...' : 'Set Password & Open Super Admin Portal'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="space-y-5">
                <div className="border-b border-slate-200 pb-4 flex items-start gap-3.5">
                  <img
                    src="/brand/nexgen-mark.png"
                    alt="NexGen Shield"
                    className="w-11 h-11 object-contain shrink-0 mt-0.5"
                  />
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 mb-1">
                      <Lock className="w-3.5 h-3.5" />
                      {entryMeta.badge}
                    </div>
                    <h2 className="font-display text-xl font-bold text-slate-900">
                      {entryMeta.title}
                    </h2>
                    <p className="text-xs text-slate-600 mt-1">{entryMeta.subtitle}</p>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <label
                      htmlFor="login-email"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Email Address
                    </label>
                    <input
                      id="login-email"
                      required
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={
                        selectedPortal === 'customer'
                          ? 'you@example.com'
                          : 'staff@nexgentelecom.pk'
                      }
                      className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Password
                    </label>
                    <input
                      id="login-password"
                      required
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your portal password"
                      className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                {errorMsg && (
                  <div
                    role="alert"
                    className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg"
                  >
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'Verifying Credentials...' : entryMeta.cta}
                </button>

                {selectedPortal === 'customer' && (
                  <>
                    <div className="relative flex items-center py-1">
                      <div className="flex-grow border-t border-slate-200" />
                      <span className="shrink-0 mx-3 text-[11px] font-medium text-slate-400">
                        OR
                      </span>
                      <div className="flex-grow border-t border-slate-200" />
                    </div>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleGoogleCustomerAuth}
                      className="w-full px-4 py-2.5 text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
                    >
                      <span className="w-4 h-4 rounded-full bg-amber-400 text-slate-950 font-bold text-[10px] flex items-center justify-center">
                        G
                      </span>
                      Continue / Register with Google
                    </button>
                    <p className="text-[11px] text-slate-500 text-center">
                      Google-registered users must complete their profile before generating a
                      connection request.
                    </p>
                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                      <span>Need a new fiber connection?</span>
                      <button
                        type="button"
                        onClick={onGoRegister}
                        className="font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        Register on Public Website
                      </button>
                    </div>
                  </>
                )}
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
