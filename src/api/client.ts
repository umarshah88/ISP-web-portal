import type {
  ApiKeyRecord,
  AuditLog,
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

let inMemoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryAuthToken = token;
}

export function getAuthToken(): string | null {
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
