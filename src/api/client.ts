import type {
  ApiKeyRecord,
  AuditLog,
  BlogPost,
  Branch,
  BranchModuleKey,
  Complaint,
  ComplaintMessage,
  CoverageArea,
  Customer,
  EmailLog,
  Expense,
  InventoryItem,
  Invoice,
  NcrRequest,
  NewsAnnouncement,
  Package,
  PackageChangeRequest,
  PaymentRecord,
  PortalNotification,
  PortalType,
  Project,
  RadiusNasDevice,
  RadiusSession,
  SalesLead,
  SiteCmsConfig,
  User,
  WhatsAppLog,
} from '../shared/types';

export const INACTIVITY_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes
const SESSION_STORAGE_KEY = 'nexgen_active_session_v1';
const LAST_ACTIVITY_KEY = 'nexgen_last_activity_at';

export interface StoredSessionMeta {
  token: string;
  portalType: PortalType;
  portalBranchId: number | null;
  branchCode?: string | null;
}

let inMemoryAuthToken: string | null = null;

export function touchLastActivity(nowMs = Date.now()): void {
  try {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(nowMs));
  } catch {
    // ignore storage errors
  }
}

export function getLastActivityAt(): number | null {
  try {
    const raw = localStorage.getItem(LAST_ACTIVITY_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export function isSessionIdleExpired(nowMs = Date.now()): boolean {
  const last = getLastActivityAt();
  if (last === null) return false;
  return nowMs - last >= INACTIVITY_TIMEOUT_MS;
}

export function saveStoredSession(meta: StoredSessionMeta | null): void {
  inMemoryAuthToken = meta?.token ?? null;
  try {
    if (!meta) {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
      localStorage.removeItem(LAST_ACTIVITY_KEY);
      return;
    }
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(meta));
    touchLastActivity();
  } catch {
    // ignore storage errors
  }
}

export function readStoredSession(): StoredSessionMeta | null {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSessionMeta>;
    if (!parsed?.token || !parsed?.portalType) return null;
    inMemoryAuthToken = parsed.token;
    return {
      token: parsed.token,
      portalType: parsed.portalType,
      portalBranchId:
        typeof parsed.portalBranchId === 'number' ? parsed.portalBranchId : null,
      branchCode: typeof parsed.branchCode === 'string' ? parsed.branchCode : null,
    };
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null): void {
  inMemoryAuthToken = token;
  if (!token) {
    saveStoredSession(null);
  }
}

export function getAuthToken(): string | null {
  if (!inMemoryAuthToken) {
    readStoredSession();
  }
  return inMemoryAuthToken;
}

export interface PublicSitePayload {
  publicBranches: Branch[];
  publicPackages: Package[];
  publicCoverageAreas: CoverageArea[];
  siteCms: SiteCmsConfig;
  authStatus: {
    superAdminClaimed: boolean;
    hasEnvAdminPasscode: boolean;
    superAdminEmail: string;
  };
}

export interface AuthSessionResponse {
  token: string;
  user: User;
  portalType: PortalType;
  portalBranchId: number | null;
  branchCode?: string | null;
}

export interface BootstrapPayload {
  activeUser: User;
  portalType: PortalType;
  portalBranchId: number | null;
  enabledModules: BranchModuleKey[];
  users: User[];
  pendingUsers: User[];
  branches: Branch[];
  publicBranches: Branch[];
  packages: Package[];
  publicPackages: Package[];
  coverageAreas: CoverageArea[];
  publicCoverageAreas: CoverageArea[];
  customers: Customer[];
  invoices: Invoice[];
  expenses: Expense[];
  inventory: InventoryItem[];
  complaints: Complaint[];
  complaintMessages: ComplaintMessage[];
  salesLeads: SalesLead[];
  projects: Project[];
  whatsappLogs: WhatsAppLog[];
  emailLogs: EmailLog[];
  radiusSessions: RadiusSession[];
  radiusNasDevices: RadiusNasDevice[];
  apiKeys: ApiKeyRecord[];
  auditLogs: AuditLog[];
  ncrRequests?: NcrRequest[];
  packageChangeRequests?: PackageChangeRequest[];
  paymentRecords?: PaymentRecord[];
  newsAnnouncements?: NewsAnnouncement[];
  portalNotifications?: PortalNotification[];
  blogPosts?: BlogPost[];
  assignableStaff?: Array<{ id: number; name: string; role: string; branchId: number | null }>;
  siteCms?: SiteCmsConfig;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  _deprecatedUserId?: number
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (inMemoryAuthToken) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
    headers['X-Auth-Token'] = inMemoryAuthToken;
  }
  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}
