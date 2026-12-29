import { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  Briefcase,
  Building2,
  Calendar,
  ClipboardList,
  Cpu,
  FileText,
  FolderKanban,
  Globe,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Package as PackageIcon,
  Receipt,
  Server,
  Settings,
  User as UserIcon,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  apiRequest,
  setAuthToken,
  type AuthSessionResponse,
  type BootstrapPayload,
  type PublicSitePayload,
} from './api/client';
import { AiCopilotView } from './components/AiCopilotView';
import { ThemeToggleButton, useTheme } from './components/ThemeContext';
import {
  ExpensesView,
  InventoryView,
  InvoicesView,
  PackagesView,
} from './components/BillingAndInventoryViews';
import {
  BranchesIntegrationsView,
  CommunicationsView,
} from './components/BranchesAndCommsViews';
import { CustomerPortal } from './components/CustomerPortal';
import { DashboardOverview } from './components/DashboardOverview';
import { FieldCalendarView } from './components/FieldCalendarView';
import { NcrRequestsView } from './components/NcrRequestsView';
import {
  ComplaintsView,
  CustomersView,
  LeadsView,
  ProjectsAndCoverageView,
} from './components/OperationsViews';
import { PortalAuthView } from './components/PortalAuthView';
import { PublicWebsite } from './components/PublicWebsite';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { UsersAccessView } from './components/UsersAccessView';
import { WebsiteCmsView } from './components/WebsiteCmsView';
import { BranchPublicPage } from './components/BranchPublicPage';
import { MyProfileModal } from './components/MyProfileModal';
import { InstallWizardView } from './components/InstallWizardView';
import { NewsTickerBar } from './components/NewsTickerBar';
import { NewsManagerView } from './components/NewsManagerView';
import { NotificationCenter } from './components/NotificationCenter';
import { SystemOpsView } from './components/SystemOpsView';
import { HrCareersAdminView } from './components/HrCareersAdminView';
import {
  getCareerJobPath,
  getDedicatedBranchPath,
  getPublicPagePath,
  parseCareerJobSlug,
  parseDedicatedBranchCode,
  parsePublicPageFromPath,
  type PublicPageSlug,
} from './shared/publicRoutes';
import { ALL_BRANCH_MODULE_KEYS, hasPermission, STAFF_ROLE_LABELS } from './shared/ispRules';
import type {
  BranchModuleKey,
  PermissionKey,
  PortalEntryType,
  PortalType,
} from './shared/types';

type SurfaceMode = 'public' | 'portal' | 'install';

interface RouteTarget {
  surface: SurfaceMode;
  publicPage: PublicPageSlug;
  portal: PortalType;
  entry: PortalEntryType;
  branchCode: string;
  dedicatedBranchCode?: string | null;
  careerJobSlug?: string | null;
}

interface NavItem {
  id: string;
  label: string;
  icon: typeof LayoutDashboard;
  permission?: PermissionKey;
  moduleKey?: BranchModuleKey;
  superAdminOnly?: boolean;
  managerOrAdminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'ncr', label: 'Connection Requests', icon: ClipboardList },
  { id: 'customers', label: 'Customers', icon: Users, permission: 'customers.view', moduleKey: 'customers' },
  { id: 'invoices', label: 'Billing & Invoices', icon: Receipt, permission: 'invoices.view', moduleKey: 'invoices' },
  { id: 'expenses', label: 'Expenses & P&L', icon: Wallet, permission: 'expenses.view', moduleKey: 'expenses' },
  { id: 'packages', label: 'Packages', icon: PackageIcon, permission: 'packages.view', moduleKey: 'packages' },
  { id: 'inventory', label: 'Inventory & CPE', icon: Cpu, permission: 'inventory.view', moduleKey: 'inventory' },
  { id: 'complaints', label: 'Complaints & Chat', icon: MessageSquare, permission: 'complaints.view', moduleKey: 'complaints' },
  { id: 'leads', label: 'Sales Leads', icon: Briefcase, permission: 'leads.view', moduleKey: 'leads' },
  { id: 'projects', label: 'Projects & Coverage', icon: FolderKanban, permission: 'projects.view', moduleKey: 'projects' },
  { id: 'calendar', label: 'Field Calendar', icon: Calendar, permission: 'projects.view', moduleKey: 'projects' },
  {
    id: 'communications',
    label: 'WhatsApp & SMTP',
    icon: FileText,
    permission: 'communications.manage',
    moduleKey: 'communications',
  },
  { id: 'users', label: 'Staff & Access', icon: UserCog, permission: 'users.approve', moduleKey: 'users' },
  {
    id: 'branches',
    label: 'Branches & API',
    icon: Settings,
    permission: 'integrations.manage',
    moduleKey: 'branches',
  },
  {
    id: 'news',
    label: 'News & Alerts',
    icon: Megaphone,
    managerOrAdminOnly: true,
  },
  {
    id: 'hr',
    label: 'HR & Careers',
    icon: Briefcase,
    managerOrAdminOnly: true,
  },
  {
    id: 'cms',
    label: 'Website CMS',
    icon: LayoutTemplate,
    superAdminOnly: true,
  },
  {
    id: 'install',
    label: 'Setup & Diagnostics',
    icon: Settings,
    superAdminOnly: true,
  },
  {
    id: 'system-ops',
    label: 'System Ops & Updates',
    icon: Server,
    superAdminOnly: true,
  },
  { id: 'ai', label: 'AI Copilot', icon: Bot, permission: 'ai.copilot', moduleKey: 'ai' },
];

function parseRouteFromUrl(): RouteTarget {
  if (typeof window === 'undefined') {
    return {
      surface: 'public',
      publicPage: 'home',
      portal: 'super-admin',
      entry: 'admin',
      branchCode: 'MAIN',
    };
  }
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/install') {
    return {
      surface: 'install',
      publicPage: 'home',
      portal: 'super-admin',
      entry: 'admin',
      branchCode: 'MAIN',
    };
  }
  if (path === '/admin') {
    return {
      surface: 'portal',
      publicPage: 'home',
      portal: 'super-admin',
      entry: 'admin',
      branchCode: 'MAIN',
    };
  }
  if (path === '/manager') {
    return {
      surface: 'portal',
      publicPage: 'home',
      portal: 'branch',
      entry: 'manager',
      branchCode: 'MAIN',
    };
  }
  if (path === '/staff') {
    return {
      surface: 'portal',
      publicPage: 'home',
      portal: 'branch',
      entry: 'staff',
      branchCode: 'MAIN',
    };
  }
  if (path === '/portal') {
    return {
      surface: 'portal',
      publicPage: 'home',
      portal: 'customer',
      entry: 'customer',
      branchCode: 'MAIN',
    };
  }
  const branchMatch = path.match(/^\/branch\/([A-Za-z0-9_-]+)$/i);
  if (branchMatch) {
    return {
      surface: 'portal',
      publicPage: 'home',
      portal: 'branch',
      entry: 'branch',
      branchCode: branchMatch[1].toUpperCase(),
    };
  }
  const dedicatedBranchCode = parseDedicatedBranchCode(path);
  if (dedicatedBranchCode) {
    return {
      surface: 'public',
      publicPage: 'home',
      portal: 'super-admin',
      entry: 'admin',
      branchCode: dedicatedBranchCode,
      dedicatedBranchCode,
    };
  }
  const careerJobSlug = parseCareerJobSlug(path);
  if (careerJobSlug) {
    return {
      surface: 'public',
      publicPage: 'careers',
      portal: 'super-admin',
      entry: 'admin',
      branchCode: 'MAIN',
      dedicatedBranchCode: null,
      careerJobSlug,
    };
  }
  return {
    surface: 'public',
    publicPage: parsePublicPageFromPath(path),
    portal: 'super-admin',
    entry: 'admin',
    branchCode: 'MAIN',
    dedicatedBranchCode: null,
    careerJobSlug: null,
  };
}

function buildRoutePath(target: RouteTarget): string {
  if (target.surface === 'install') return '/install';
  if (target.surface === 'public') {
    if (target.dedicatedBranchCode) return getDedicatedBranchPath(target.dedicatedBranchCode);
    if (target.publicPage === 'careers' && target.careerJobSlug) {
      return getCareerJobPath(target.careerJobSlug);
    }
    return getPublicPagePath(target.publicPage);
  }
  if (target.entry === 'admin' || target.portal === 'super-admin') return '/admin';
  if (target.entry === 'manager') return '/manager';
  if (target.entry === 'staff') return '/staff';
  if (target.portal === 'customer' || target.entry === 'customer') return '/portal';
  return `/branch/${target.branchCode.toUpperCase()}`;
}

export default function App() {
  const { isDark } = useTheme();
  const [route, setRoute] = useState<RouteTarget>(() => parseRouteFromUrl());
  const [activeTab, setActiveTab] = useState<string>('overview');
  const [branchFilterId, setBranchFilterId] = useState<string>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [siteData, setSiteData] = useState<PublicSitePayload | null>(null);
  const [siteLoading, setSiteLoading] = useState(true);
  const [siteError, setSiteError] = useState<string | null>(null);

  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [sessionPortal, setSessionPortal] = useState<PortalType | null>(null);
  const [sessionBranchId, setSessionBranchId] = useState<number | null>(null);
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [externalRegPreselect, setExternalRegPreselect] = useState<{
    branchId: number;
    packageId?: number;
    areaNote?: string;
  } | null>(null);

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const navigateTo = useCallback((next: RouteTarget, hash?: string) => {
    setRoute(next);
    const nextPath = buildRoutePath(next) + (hash ? `#${hash}` : '');
    if (typeof window !== 'undefined' && window.location.pathname + window.location.hash !== nextPath) {
      window.history.pushState(next, '', nextPath);
    }
    if (hash) {
      setTimeout(() => {
        document.getElementById(hash)?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoute(parseRouteFromUrl());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const fetchSiteData = useCallback(async () => {
    try {
      const payload = await apiRequest<PublicSitePayload>('/api/public/site-data');
      setSiteData(payload);
      setSiteError(null);
    } catch (err) {
      setSiteError(err instanceof Error ? err.message : 'Failed to load site directory.');
    } finally {
      setSiteLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSiteData();
  }, [fetchSiteData]);

  const targetBranch =
    siteData?.publicBranches.find(
      (b) => b.code.toUpperCase() === route.branchCode.toUpperCase()
    ) ?? siteData?.publicBranches[0];

  const isSessionValidForRoute =
    Boolean(sessionToken) &&
    sessionPortal === route.portal &&
    (route.portal !== 'branch' ||
      route.entry === 'manager' ||
      route.entry === 'staff' ||
      sessionBranchId === targetBranch?.id);

  const fetchBootstrap = useCallback(async () => {
    if (!sessionToken) return;
    setWorkspaceLoading(true);
    try {
      const qs =
        sessionPortal === 'super-admin' && branchFilterId
          ? `?branchId=${encodeURIComponent(branchFilterId)}`
          : '';
      const payload = await apiRequest<BootstrapPayload>(`/api/bootstrap${qs}`);
      setData(payload);
      setAuthError(null);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to load workspace after sign-in.';
      setAuthError(msg);
      setAuthToken(null);
      setSessionToken(null);
      setSessionPortal(null);
      setSessionBranchId(null);
      setData(null);
    } finally {
      setWorkspaceLoading(false);
    }
  }, [sessionToken, sessionPortal, branchFilterId]);

  useEffect(() => {
    if (route.surface === 'portal' && isSessionValidForRoute) {
      fetchBootstrap();
    }
  }, [route.surface, isSessionValidForRoute, fetchBootstrap]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route.surface, route.publicPage, route.portal, route.entry, route.branchCode, activeTab]);

  const handleAuthenticated = (session: AuthSessionResponse, branchCode?: string) => {
    setAuthError(null);
    setAuthToken(session.token);
    setSessionToken(session.token);
    setSessionPortal(session.portalType);
    setSessionBranchId(session.portalBranchId);
    if (branchCode) {
      setRoute((prev) => ({ ...prev, branchCode }));
    }
    setBranchFilterId('');
    setActiveTab('overview');
  };

  const handleSignOut = () => {
    void apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAuthError(null);
    setAuthToken(null);
    setSessionToken(null);
    setSessionPortal(null);
    setSessionBranchId(null);
    setData(null);
    setBranchFilterId('');
    setActiveTab('overview');
  };

  if (siteLoading && !siteData) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-600">Loading NexGen ISP Platform...</div>
      </div>
    );
  }

  if (siteError || !siteData) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-red-200 rounded-xl p-6 max-w-md text-center space-y-3">
          <h1 className="font-display text-lg font-semibold text-slate-900">
            Platform Connection Error
          </h1>
          <p className="text-sm text-red-700">{siteError || 'Unable to reach backend.'}</p>
          <button
            type="button"
            onClick={() => fetchSiteData()}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const quotaBanner = mapsQuotaExceeded ? (
    <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
      <span>
        Google Maps Platform quota reached. If you are the app owner, visit{' '}
        <a
          href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
          target="_blank"
          rel="noopener noreferrer"
          className="underline font-semibold text-amber-950 hover:text-amber-800"
        >
          maps developer site
        </a>{' '}
        for instructions to update your account.
      </span>
    </div>
  ) : null;

  if (route.surface === 'install') {
    return (
      <>
        {quotaBanner}
        <InstallWizardView
          onInstalled={async (session) => {
            handleAuthenticated(session, 'MAIN');
            await fetchSiteData();
          }}
          onBackPublic={() =>
            navigateTo({
              surface: 'public',
              publicPage: 'home',
              portal: 'super-admin',
              entry: 'admin',
              branchCode: 'MAIN',
            })
          }
          onGoAdminLogin={() =>
            navigateTo({
              surface: 'portal',
              publicPage: 'home',
              portal: 'super-admin',
              entry: 'admin',
              branchCode: 'MAIN',
            })
          }
        />
      </>
    );
  }

  if (route.surface === 'public') {
    if (route.dedicatedBranchCode) {
      const matchedBranch = siteData.publicBranches.find(
        (b) => b.code.toUpperCase() === route.dedicatedBranchCode!.toUpperCase()
      );
      return (
        <>
          {quotaBanner}
          <BranchPublicPage
            branch={matchedBranch}
            branchCode={route.dedicatedBranchCode}
            cms={siteData.siteCms}
            branches={siteData.publicBranches}
            packages={siteData.publicPackages}
            coverageAreas={siteData.publicCoverageAreas}
            onNavigatePage={(slug) =>
              navigateTo({
                surface: 'public',
                publicPage: slug,
                portal: 'super-admin',
                entry: 'admin',
                branchCode: 'MAIN',
                dedicatedBranchCode: null,
              })
            }
            onSelectBranchPage={(code) =>
              navigateTo({
                surface: 'public',
                publicPage: 'home',
                portal: 'super-admin',
                entry: 'admin',
                branchCode: code,
                dedicatedBranchCode: code.toUpperCase(),
              })
            }
            onEnterWorkspace={(portal, branchCode) =>
              navigateTo({
                surface: 'portal',
                publicPage: 'home',
                portal,
                entry: portal === 'customer' ? 'customer' : portal === 'branch' ? 'branch' : 'admin',
                branchCode: branchCode || siteData.publicBranches[0]?.code || 'MAIN',
                dedicatedBranchCode: null,
              })
            }
            onRequestConnection={(branchId, packageId, areaNote) => {
              setExternalRegPreselect({ branchId, packageId, areaNote });
              navigateTo({
                surface: 'public',
                publicPage: 'register',
                portal: 'super-admin',
                entry: 'admin',
                branchCode: matchedBranch?.code || 'MAIN',
                dedicatedBranchCode: null,
              });
            }}
          />
          <OfflineIndicator />
        </>
      );
    }

    return (
      <>
        {quotaBanner}
        <PublicWebsite
          activePage={route.publicPage}
          cms={siteData.siteCms}
          branches={siteData.publicBranches}
          packages={siteData.publicPackages}
          coverageAreas={siteData.publicCoverageAreas}
          externalRegPreselect={externalRegPreselect}
          initialJobSlug={route.careerJobSlug}
          onSelectJobSlug={(slug) =>
            navigateTo({
              surface: 'public',
              publicPage: 'careers',
              portal: 'super-admin',
              entry: 'admin',
              branchCode: 'MAIN',
              dedicatedBranchCode: null,
              careerJobSlug: slug,
            })
          }
          onNavigatePage={(slug) =>
            navigateTo({
              surface: 'public',
              publicPage: slug,
              portal: 'super-admin',
              entry: 'admin',
              branchCode: 'MAIN',
              dedicatedBranchCode: null,
              careerJobSlug: null,
            })
          }
          onSelectBranchPage={(code) =>
            navigateTo({
              surface: 'public',
              publicPage: 'home',
              portal: 'super-admin',
              entry: 'admin',
              branchCode: code,
              dedicatedBranchCode: code.toUpperCase(),
            })
          }
          onEnterWorkspace={(portal, branchCode) =>
            navigateTo({
              surface: 'portal',
              publicPage: 'home',
              portal,
              entry: portal === 'customer' ? 'customer' : portal === 'branch' ? 'branch' : 'admin',
              branchCode: branchCode || siteData.publicBranches[0]?.code || 'MAIN',
              dedicatedBranchCode: null,
            })
          }
          onRegistered={fetchSiteData}
        />
        <OfflineIndicator />
      </>
    );
  }

  if (!isSessionValidForRoute) {
    return (
      <>
        <PortalAuthView
          siteData={siteData}
          selectedPortal={route.portal}
          portalEntry={route.entry}
          selectedBranchCode={route.branchCode}
          onSelectBranchCode={(branchCode) =>
            setRoute((prev) => ({ ...prev, branchCode: branchCode.toUpperCase() }))
          }
          onAuthenticated={handleAuthenticated}
          onBackPublic={() =>
            navigateTo({
              surface: 'public',
              publicPage: 'home',
              portal: 'super-admin',
              entry: 'admin',
              branchCode: 'MAIN',
            })
          }
          onGoRegister={() =>
            navigateTo({
              surface: 'public',
              publicPage: 'register',
              portal: 'super-admin',
              entry: 'admin',
              branchCode: 'MAIN',
            })
          }
          onRefreshSiteData={fetchSiteData}
          externalError={authError}
        />
        <OfflineIndicator />
      </>
    );
  }

  if (workspaceLoading && !data) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-600">Loading Authenticated Portal Workspace...</div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-md text-center space-y-3">
          <h1 className="font-display text-lg font-semibold text-slate-900">
            Workspace Unavailable
          </h1>
          <p className="text-sm text-slate-600">
            {authError || 'Unable to load portal data. Please retry or sign in again.'}
          </p>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => fetchBootstrap()}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const effectiveRole =
    data.portalType === 'branch' && data.activeUser.role === 'super-admin'
      ? ('branch-manager' as const)
      : data.activeUser.role;
  const effectiveBranchId =
    data.portalType === 'branch' && data.portalBranchId !== null
      ? data.portalBranchId
      : data.activeUser.branchId;

  const effectiveUser = {
    ...data.activeUser,
    role: effectiveRole,
    branchId: effectiveBranchId,
  };

  const enabledModules = data.enabledModules ?? ALL_BRANCH_MODULE_KEYS;
  const visibleNav = NAV_ITEMS.filter((item) => {
    if (item.superAdminOnly && effectiveRole !== 'super-admin') return false;
    if (item.managerOrAdminOnly && effectiveRole !== 'super-admin' && effectiveRole !== 'branch-manager') {
      return false;
    }
    if (item.permission && !hasPermission(effectiveRole, item.permission)) return false;
    if (effectiveRole !== 'super-admin' && item.moduleKey) {
      return enabledModules.includes(item.moduleKey);
    }
    return true;
  });
  const currentNav = visibleNav.find((n) => n.id === activeTab) ?? visibleNav[0];
  const activeCustomer = data.customers.find((c) => c.id === data.activeUser.customerId);
  const activeBranch = data.publicBranches.find(
    (b) => b.id === (activeCustomer?.branchId ?? effectiveBranchId)
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Sidebar (Staff / Admin / Branch Portals) */}
      {data.portalType !== 'customer' && (
        <aside
          className={`fixed inset-y-0 left-0 z-40 w-64 bg-slate-900 text-slate-100 flex flex-col transition-transform lg:static lg:translate-x-0 ${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/brand/nexgen-mark.png"
                alt="NexGen Telecom"
                className="w-9 h-9 object-contain shrink-0"
              />
              <div className="min-w-0">
                <span className="font-display text-sm font-bold tracking-tight text-white block truncate">
                  NexGen Telecom
                </span>
                <span className="text-[11px] font-mono text-slate-400 block mt-0.5 truncate">
                  {data.portalType === 'super-admin'
                    ? 'Central Super Admin HQ'
                    : `${activeBranch?.name ?? 'Branch'} (${activeBranch?.prefix ?? ''})`}
                </span>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close navigation menu"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden text-slate-400 hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav aria-label="Primary Workspace Navigation" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              const isActive = currentNav?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-blue-700 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-slate-800 space-y-2">
            <div className="flex justify-center">
              <PWAInstallButton variant="dark" />
            </div>
            <button
              type="button"
              onClick={() =>
                navigateTo({
                  surface: 'public',
                  publicPage: 'home',
                  portal: 'super-admin',
                  entry: 'admin',
                  branchCode: 'MAIN',
                })
              }
              className="w-full px-3 py-2 text-xs font-medium text-slate-200 bg-slate-800 rounded-lg hover:bg-slate-700 cursor-pointer flex items-center justify-center gap-1.5"
            >
              <Globe className="w-3.5 h-3.5" /> Public Website
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="w-full px-3 py-2 text-xs font-medium text-slate-300 border border-slate-700 rounded-lg hover:bg-slate-800 cursor-pointer flex items-center justify-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          </div>
        </aside>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Workspace Header */}
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {data.portalType !== 'customer' ? (
              <button
                type="button"
                aria-label="Open navigation menu"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-1.5 text-slate-600 border border-slate-200 rounded-lg cursor-pointer"
              >
                <Menu className="w-4 h-4" />
              </button>
            ) : (
              <img
                src={
                  isDark
                    ? '/brand/nexgen-logo-horizontal-dark.png'
                    : '/brand/nexgen-logo-horizontal.png'
                }
                alt="NexGen Telecommunication"
                className="h-9 w-auto object-contain shrink-0"
              />
            )}
            <div>
              <div className="text-xs font-semibold text-blue-700">
                {data.portalType === 'customer'
                  ? `Customer Portal · ${activeBranch?.name ?? 'NexGen'}`
                  : data.portalType === 'branch'
                    ? `${activeBranch?.name ?? 'Branch Office'} (${activeBranch?.prefix ?? ''})`
                    : `Central HQ · Super Admin`}
              </div>
              <h1 className="font-display text-base font-bold text-slate-900">
                {data.portalType === 'customer'
                  ? `Welcome, ${data.activeUser.name}`
                  : `Welcome, ${data.activeUser.name} · ${currentNav?.label ?? 'Overview'}`}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {data.portalType === 'super-admin' && effectiveRole === 'super-admin' && (
              <div className="flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-slate-400" />
                <select
                  aria-label="Filter by Branch"
                  value={branchFilterId}
                  onChange={(e) => setBranchFilterId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">All Branches</option>
                  {data.publicBranches.map((b) => (
                    <option key={b.id} value={String(b.id)}>
                      {b.name} ({b.prefix})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <ThemeToggleButton variant={isDark ? 'dark' : 'light'} />

            <NotificationCenter
              activeUserId={data.activeUser.id}
              initialNotifications={data.portalNotifications ?? []}
              onNavigateView={(view) => {
                if (data.portalType !== 'customer') setActiveTab(view);
              }}
            />

            <button
              type="button"
              onClick={() => setProfileModalOpen(true)}
              title="Edit my profile & photo"
              className="inline-flex items-center gap-2 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-800 font-medium cursor-pointer"
            >
              <span className="w-6 h-6 rounded-full bg-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                {data.activeUser.avatarDataUrl ? (
                  <img
                    src={data.activeUser.avatarDataUrl}
                    alt={data.activeUser.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <UserIcon className="w-3.5 h-3.5 text-slate-500" />
                )}
              </span>
              <span>{data.activeUser.name}</span>
              <span className="text-[10px] font-mono text-slate-500">
                {data.activeUser.role === 'customer'
                  ? 'Subscriber'
                  : STAFF_ROLE_LABELS[data.activeUser.role] ?? data.activeUser.role}
              </span>
            </button>

            {data.portalType === 'super-admin' && (
              <select
                aria-label="Open Branch Portal"
                value=""
                onChange={(e) => {
                  const code = e.target.value;
                  if (!code) return;
                  handleSignOut();
                  navigateTo({
                    surface: 'portal',
                    publicPage: 'home',
                    portal: 'branch',
                    entry: 'branch',
                    branchCode: code,
                  });
                }}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
              >
                <option value="">Switch to Branch Portal...</option>
                {data.publicBranches.map((b) => (
                  <option key={b.id} value={b.code}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            )}

            {data.portalType === 'customer' ? (
              <div className="flex items-center gap-2">
                <PWAInstallButton variant="light" />
                <button
                  type="button"
                  onClick={() =>
                    navigateTo({
                      surface: 'public',
                      publicPage: 'home',
                      portal: 'super-admin',
                      entry: 'admin',
                      branchCode: 'MAIN',
                    })
                  }
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                >
                  Public Website
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" /> Sign Out
                </button>
              </div>
            ) : (
              <>
                {hasPermission(effectiveRole, 'ai.copilot') &&
                  (effectiveRole === 'super-admin' || enabledModules.includes('ai')) && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('ai')}
                      className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Bot className="w-3.5 h-3.5" /> AI Copilot
                    </button>
                  )}
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" /> Sign Out
                </button>
              </>
            )}
          </div>
        </header>

        <NewsTickerBar announcements={data.newsAnnouncements ?? []} />

        <main className="flex-1 p-4 pb-24 lg:pb-6 sm:p-6 max-w-7xl w-full mx-auto">
          {data.portalType === 'customer' ? (
            <CustomerPortal
              activeUserId={data.activeUser.id}
              customer={activeCustomer}
              branch={activeBranch}
              branches={data.publicBranches}
              packages={data.publicPackages}
              invoices={data.invoices}
              paymentRecords={data.paymentRecords ?? []}
              packageChangeRequests={data.packageChangeRequests ?? []}
              auditLogs={data.auditLogs ?? []}
              complaints={data.complaints}
              complaintMessages={data.complaintMessages}
              radiusSessions={data.radiusSessions}
              coverageAreas={data.publicCoverageAreas}
              onRefresh={fetchBootstrap}
              onSwitchPublic={() =>
                navigateTo({
                  surface: 'public',
                  publicPage: 'home',
                  portal: 'super-admin',
                  entry: 'admin',
                  branchCode: 'MAIN',
                })
              }
            />
          ) : (
            <div key={currentNav?.id ?? 'overview'} className="view-enter">
              {(currentNav?.id ?? 'overview') === 'overview' && (
                <DashboardOverview
                  activeUser={effectiveUser}
                  branches={data.branches}
                  customers={data.customers}
                  invoices={data.invoices}
                  expenses={data.expenses}
                  complaints={data.complaints}
                  salesLeads={data.salesLeads}
                  pendingUsers={data.pendingUsers}
                  radiusSessions={data.radiusSessions}
                  auditLogs={data.auditLogs}
                  enabledModules={enabledModules}
                  onRefresh={fetchBootstrap}
                  onNavigate={setActiveTab}
                />
              )}
              {currentNav?.id === 'ncr' && (
                <NcrRequestsView
                  activeUser={effectiveUser}
                  branches={data.branches}
                  packages={data.publicPackages}
                  ncrRequests={data.ncrRequests ?? []}
                  assignableStaff={data.assignableStaff ?? []}
                  onRefresh={fetchBootstrap}
                />
              )}
              {currentNav?.id === 'customers' && (
                <CustomersView
                  activeUser={effectiveUser}
                  branches={data.branches}
                  customers={data.customers}
                  packages={data.packages}
                  coverageAreas={data.coverageAreas}
                  onRefresh={fetchBootstrap}
                />
              )}
              {currentNav?.id === 'invoices' && (
                <InvoicesView
                  activeUser={effectiveUser}
                  branches={data.branches}
                  customers={data.customers}
                  invoices={data.invoices}
                  packages={data.packages}
                  onRefresh={fetchBootstrap}
                />
              )}
              {currentNav?.id === 'expenses' && (
                <ExpensesView
                  activeUser={effectiveUser}
                  branches={data.branches}
                  invoices={data.invoices}
                  expenses={data.expenses}
                  onRefresh={fetchBootstrap}
                />
              )}
              {currentNav?.id === 'packages' && (
                <PackagesView
                  activeUser={effectiveUser}
                  branches={data.branches}
                  packages={data.packages}
                  onRefresh={fetchBootstrap}
                />
              )}
              {currentNav?.id === 'inventory' && (
                <InventoryView
                  activeUser={effectiveUser}
                  branches={data.branches}
                  inventory={data.inventory}
                  customers={data.customers}
                  onRefresh={fetchBootstrap}
                />
              )}
              {currentNav?.id === 'complaints' && (
                <ComplaintsView
                  activeUser={effectiveUser}
                  complaints={data.complaints}
                  complaintMessages={data.complaintMessages}
                  customers={data.customers}
                  users={data.users}
                  assignableStaff={data.assignableStaff}
                  onRefresh={fetchBootstrap}
                />
              )}
              {currentNav?.id === 'leads' && (
                <LeadsView
                  activeUser={effectiveUser}
                  branches={data.branches}
                  leads={data.salesLeads}
                  packages={data.packages}
                  onRefresh={fetchBootstrap}
                />
              )}
              {currentNav?.id === 'projects' && (
                <ProjectsAndCoverageView
                  activeUser={effectiveUser}
                  branches={data.branches}
                  projects={data.projects}
                  coverageAreas={data.coverageAreas}
                  onRefresh={fetchBootstrap}
                />
              )}
              {currentNav?.id === 'calendar' && (
                <FieldCalendarView
                  branches={data.branches}
                  projects={data.projects}
                  complaints={data.complaints}
                />
              )}
              {currentNav?.id === 'communications' && (
                <CommunicationsView
                  activeUser={effectiveUser}
                  branches={data.branches}
                  whatsappLogs={data.whatsappLogs}
                  emailLogs={data.emailLogs}
                  onRefresh={fetchBootstrap}
                />
              )}
              {currentNav?.id === 'users' && (
                <UsersAccessView
                  activeUser={data.activeUser}
                  branches={data.branches}
                  users={data.users}
                  pendingUsers={data.pendingUsers}
                  effectiveRole={effectiveRole}
                  effectiveBranchId={effectiveBranchId}
                  onRefresh={fetchBootstrap}
                />
              )}
              {currentNav?.id === 'branches' && (
                <BranchesIntegrationsView
                  activeUser={effectiveUser}
                  branches={data.branches}
                  apiKeys={data.apiKeys}
                  radiusNasDevices={data.radiusNasDevices ?? []}
                  onRefresh={fetchBootstrap}
                />
              )}
              {currentNav?.id === 'news' &&
                (effectiveRole === 'super-admin' || effectiveRole === 'branch-manager') && (
                  <NewsManagerView
                    activeUser={effectiveUser}
                    branches={data.branches}
                    onRefresh={fetchBootstrap}
                  />
                )}
              {currentNav?.id === 'hr' &&
                (effectiveRole === 'super-admin' || effectiveRole === 'branch-manager') && (
                  <HrCareersAdminView
                    activeUser={effectiveUser}
                    branches={data.branches}
                  />
                )}
              {currentNav?.id === 'cms' && effectiveRole === 'super-admin' && (
                <WebsiteCmsView
                  initialCms={data.siteCms ?? siteData.siteCms}
                  onCmsUpdated={async () => {
                    await Promise.all([fetchSiteData(), fetchBootstrap()]);
                  }}
                />
              )}
              {currentNav?.id === 'install' && effectiveRole === 'super-admin' && (
                <InstallWizardView
                  embedded
                  onInstalled={async (session) => {
                    handleAuthenticated(session, 'MAIN');
                    await Promise.all([fetchSiteData(), fetchBootstrap()]);
                  }}
                />
              )}
              {currentNav?.id === 'system-ops' && effectiveRole === 'super-admin' && (
                <SystemOpsView activeUser={effectiveUser} />
              )}
              {currentNav?.id === 'ai' && (
                <AiCopilotView
                  activeUser={effectiveUser}
                  branches={data.branches}
                  onRefresh={fetchBootstrap}
                />
              )}
            </div>
          )}
        </main>
        {data.portalType !== 'customer' && (
          <nav
            aria-label="Mobile quick navigation"
            className="no-print lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-slate-200 flex items-center justify-around px-1 py-1.5 shadow-lg"
          >
            {visibleNav.slice(0, 4).map((item) => {
              const Icon = item.icon;
              const isActive = (currentNav?.id ?? 'overview') === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-lg text-[10px] font-semibold cursor-pointer min-w-[60px] ${
                    isActive ? 'text-blue-700 bg-blue-50' : 'text-slate-600'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate max-w-[68px]">{item.label.split(' ')[0]}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-lg text-[10px] font-semibold text-slate-600 cursor-pointer min-w-[60px]"
            >
              <Menu className="w-4 h-4 shrink-0" />
              <span>More</span>
            </button>
          </nav>
        )}
      </div>
      {profileModalOpen && (
        <MyProfileModal
          user={data.activeUser}
          onClose={() => setProfileModalOpen(false)}
          onSaved={async () => {
            await fetchBootstrap();
          }}
        />
      )}
      <OfflineIndicator />
    </div>
  );
}
