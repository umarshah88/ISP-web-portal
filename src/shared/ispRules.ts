import type {
  ApprovalStatus,
  Branch,
  BranchModuleKey,
  CoverageArea,
  Expense,
  Invoice,
  NasRateLimitMode,
  NasVendor,
  PermissionKey,
  PortalEntryType,
  PortalType,
  RadiusNasDevice,
  UserRole,
} from './types.ts';

export const ALL_BRANCH_MODULES: Array<{
  key: BranchModuleKey;
  label: string;
  description: string;
}> = [
  { key: 'customers', label: 'Customers & RADIUS', description: 'Subscriber accounts, PPPoE/Hotspot & status' },
  { key: 'invoices', label: 'Billing & Invoices', description: 'Monthly invoices, payments & auto-recharge' },
  { key: 'expenses', label: 'Expenses & P&L', description: 'Branch expense tracking & profit/loss' },
  { key: 'packages', label: 'Internet Packages', description: 'Speed plans, pricing & validity days' },
  { key: 'inventory', label: 'Inventory & CPE', description: 'ONUs, routers & serial assignments' },
  { key: 'complaints', label: 'Complaints & Chat', description: 'Support tickets & subscriber NOC chat' },
  { key: 'leads', label: 'Sales Leads', description: 'Walk-in/WhatsApp leads & conversion' },
  { key: 'projects', label: 'Projects & Coverage', description: 'Fiber rollouts & coverage areas' },
  { key: 'communications', label: 'WhatsApp & SMTP', description: 'Branch messaging & email dispatch logs' },
  { key: 'users', label: 'Staff & Access', description: 'Staff accounts & customer approvals' },
  { key: 'branches', label: 'Gateways & RADIUS NAS', description: 'SMTP, payment IDs, MikroTik/Cisco NAS & API keys' },
  { key: 'ai', label: 'AI Copilot', description: 'AI operational queries & management tools' },
];

export const ALL_BRANCH_MODULE_KEYS: BranchModuleKey[] = ALL_BRANCH_MODULES.map((m) => m.key);

const VALID_MODULE_SET = new Set<string>(ALL_BRANCH_MODULE_KEYS);

export function sanitizeBranchModules(input: unknown): BranchModuleKey[] {
  if (!Array.isArray(input)) {
    return [...ALL_BRANCH_MODULE_KEYS];
  }
  const seen = new Set<BranchModuleKey>();
  for (const item of input) {
    if (typeof item === 'string' && VALID_MODULE_SET.has(item)) {
      seen.add(item as BranchModuleKey);
    }
  }
  return Array.from(seen);
}

export function isBranchModuleEnabled(
  branch: Pick<Branch, 'allowedModules'> | undefined,
  role: UserRole,
  moduleKey: BranchModuleKey
): boolean {
  if (role === 'super-admin') return true;
  if (!branch || !Array.isArray(branch.allowedModules)) return true;
  return branch.allowedModules.includes(moduleKey);
}

export function computeBranchPrefix(code: string): string {
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!normalized || normalized === 'MAIN') {
    return 'NGT';
  }
  return `NGT-${normalized}`;
}

export function generateCustomerCode(
  prefix: string,
  existingCodesInBranch: string[]
): string {
  let maxSeq = 0;
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^${escaped}-(\\d+)$`);
  for (const code of existingCodesInBranch) {
    const match = pattern.exec(code.trim());
    if (match) {
      const seq = Number.parseInt(match[1], 10);
      if (!Number.isNaN(seq) && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  }
  const nextSeq = String(maxSeq + 1).padStart(5, '0');
  return `${prefix}-${nextSeq}`;
}

export function generateInvoiceNumber(
  prefix: string,
  billingMonth: string,
  existingInvoiceNumbers: string[]
): string {
  const ym = billingMonth.replace(/[^0-9]/g, '').slice(0, 6) || '202612';
  const base = `${prefix}-INV-${ym}-`;
  let maxSeq = 0;
  for (const invNo of existingInvoiceNumbers) {
    if (invNo.startsWith(base)) {
      const tail = invNo.slice(base.length);
      const seq = Number.parseInt(tail, 10);
      if (!Number.isNaN(seq) && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  }
  const nextSeq = String(maxSeq + 1).padStart(4, '0');
  return `${base}${nextSeq}`;
}

export function calculateInvoiceTotals(
  packagePrice: number,
  taxPercent: number,
  discountAmount = 0,
  lateFee = 0
): {
  amount: number;
  taxAmount: number;
  discountAmount: number;
  totalAmount: number;
} {
  const cleanPrice = Math.max(0, Number(packagePrice) || 0);
  const cleanTaxRate = Math.max(0, Number(taxPercent) || 0);
  const cleanDiscount = Math.max(0, Math.min(cleanPrice, Number(discountAmount) || 0));
  const cleanLateFee = Math.max(0, Number(lateFee) || 0);

  const taxableBase = cleanPrice - cleanDiscount;
  const taxAmount = Math.round((taxableBase * cleanTaxRate) / 100);
  const totalAmount = Math.max(0, taxableBase + taxAmount + cleanLateFee);

  return {
    amount: cleanPrice,
    taxAmount,
    discountAmount: cleanDiscount,
    totalAmount,
  };
}

export function scopeByBranch<T extends { branchId: number | null }>(
  items: T[],
  role: UserRole,
  userBranchId: number | null,
  filterBranchId?: number | null
): T[] {
  if (role === 'super-admin') {
    if (filterBranchId === undefined || filterBranchId === null) {
      return items;
    }
    return items.filter(
      (item) => item.branchId === filterBranchId || item.branchId === null
    );
  }
  if (userBranchId === null) {
    return [];
  }
  return items.filter(
    (item) => item.branchId === userBranchId || item.branchId === null
  );
}

export function computeBranchProfitLoss(
  invoices: Invoice[],
  expenses: Expense[],
  branchId: number | null
): {
  billedTotal: number;
  collectedRevenue: number;
  outstandingAmount: number;
  totalExpenses: number;
  netMargin: number;
  collectionRate: number;
} {
  const scopedInvoices =
    branchId === null
      ? invoices
      : invoices.filter((inv) => inv.branchId === branchId);
  const scopedExpenses =
    branchId === null
      ? expenses
      : expenses.filter((exp) => exp.branchId === branchId);

  let billedTotal = 0;
  let collectedRevenue = 0;
  let outstandingAmount = 0;

  for (const inv of scopedInvoices) {
    if (inv.status === 'void' || inv.status === 'draft') continue;
    billedTotal += inv.totalAmount;
    if (inv.status === 'paid') {
      collectedRevenue += inv.totalAmount;
    } else if (
      inv.status === 'issued' ||
      inv.status === 'overdue' ||
      inv.status === 'partially_paid'
    ) {
      outstandingAmount += inv.totalAmount;
    }
  }

  const totalExpenses = scopedExpenses.reduce((sum, e) => sum + e.amount, 0);
  const netMargin = collectedRevenue - totalExpenses;
  const collectionRate =
    billedTotal > 0 ? Math.round((collectedRevenue / billedTotal) * 100) : 0;

  return {
    billedTotal,
    collectedRevenue,
    outstandingAmount,
    totalExpenses,
    netMargin,
    collectionRate,
  };
}

export function checkCoverageMatch(
  areas: CoverageArea[],
  query: string
): {
  matches: CoverageArea[];
  availability: 'available' | 'coming_soon' | 'unavailable';
} {
  const q = query.trim().toLowerCase();
  if (!q) {
    return { matches: [], availability: 'unavailable' };
  }
  const matches = areas.filter(
    (area) =>
      area.areaName.toLowerCase().includes(q) ||
      area.city.toLowerCase().includes(q)
  );
  if (matches.some((m) => m.status === 'active')) {
    return { matches, availability: 'available' };
  }
  if (
    matches.some(
      (m) => m.status === 'planned' || m.status === 'under_construction'
    )
  ) {
    return { matches, availability: 'coming_soon' };
  }
  return { matches: [], availability: 'unavailable' };
}

export function computeRadiusExtensionDate(
  currentExpiryIso: string | undefined,
  validityDays: number,
  referenceDate = new Date()
): string {
  const days = Math.max(1, validityDays || 30);
  const parsedCurrent = currentExpiryIso ? new Date(currentExpiryIso) : null;
  const baseDate =
    parsedCurrent && !Number.isNaN(parsedCurrent.getTime()) && parsedCurrent > referenceDate
      ? new Date(parsedCurrent.getTime())
      : new Date(referenceDate.getTime());

  baseDate.setUTCDate(baseDate.getUTCDate() + days);
  return baseDate.toISOString().slice(0, 10);
}

const ROLE_PERMISSIONS: Record<UserRole, PermissionKey[]> = {
  'super-admin': [
    'branches.manage',
    'users.approve',
    'customers.view',
    'customers.manage',
    'customers.suspend',
    'packages.view',
    'packages.manage',
    'invoices.view',
    'invoices.create',
    'invoices.pay',
    'expenses.view',
    'expenses.manage',
    'inventory.view',
    'inventory.manage',
    'complaints.view',
    'complaints.manage',
    'leads.view',
    'leads.manage',
    'projects.view',
    'projects.manage',
    'communications.manage',
    'integrations.manage',
    'ai.copilot',
  ],
  'branch-manager': [
    'users.approve',
    'customers.view',
    'customers.manage',
    'customers.suspend',
    'packages.view',
    'packages.manage',
    'invoices.view',
    'invoices.create',
    'invoices.pay',
    'expenses.view',
    'expenses.manage',
    'inventory.view',
    'inventory.manage',
    'complaints.view',
    'complaints.manage',
    'leads.view',
    'leads.manage',
    'projects.view',
    'projects.manage',
    'communications.manage',
    'integrations.manage',
    'ai.copilot',
  ],
  'sales-staff': [
    'customers.view',
    'customers.manage',
    'packages.view',
    'leads.view',
    'leads.manage',
    'projects.view',
  ],
  'technical-staff': [
    'customers.view',
    'inventory.view',
    'inventory.manage',
    'complaints.view',
    'complaints.manage',
    'projects.view',
    'projects.manage',
  ],
  customer: ['packages.view', 'invoices.view', 'invoices.pay', 'complaints.view'],
};

export function hasPermission(role: UserRole, permission: PermissionKey): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function formatCurrencyPKR(amount: number): string {
  return `PKR ${Math.round(amount).toLocaleString('en-US')}`;
}

export function validatePortalAccess(
  user: {
    role: UserRole;
    branchId: number | null;
    approvalStatus: ApprovalStatus;
    isActive: boolean;
  },
  portalType: PortalType,
  targetBranchId?: number | null,
  portalEntry?: PortalEntryType
): { allowed: boolean; reason?: string } {
  if (user.approvalStatus === 'pending') {
    return {
      allowed: false,
      reason: 'Your account is pending branch administrator approval.',
    };
  }
  if (user.approvalStatus === 'rejected' || !user.isActive) {
    return {
      allowed: false,
      reason: 'This account is suspended or inactive. Contact your branch administrator.',
    };
  }

  if (portalType === 'super-admin' || portalEntry === 'admin') {
    if (user.role !== 'super-admin') {
      return {
        allowed: false,
        reason: 'Only Super Admin credentials can access /admin.',
      };
    }
    return { allowed: true };
  }

  if (portalType === 'branch') {
    if (!targetBranchId) {
      return { allowed: false, reason: 'Please select a branch portal.' };
    }
    if (user.role === 'customer') {
      return {
        allowed: false,
        reason: 'Customer accounts must sign in through /portal.',
      };
    }
    if (portalEntry === 'manager' && user.role !== 'branch-manager' && user.role !== 'super-admin') {
      return {
        allowed: false,
        reason: 'Branch staff accounts must sign in via /staff.',
      };
    }
    if (user.role === 'super-admin') {
      return { allowed: true };
    }
    if (user.branchId !== targetBranchId) {
      return {
        allowed: false,
        reason: 'Your staff account is assigned to a different branch.',
      };
    }
    return { allowed: true };
  }

  if (user.role !== 'customer') {
    return {
      allowed: false,
      reason: 'Staff and managers must sign in via /manager, /staff, or /admin.',
    };
  }
  return { allowed: true };
}

export function isValidIpv4(ip: string): boolean {
  const trimmed = ip.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    if (part.length > 1 && part.startsWith('0')) return false;
    const num = Number(part);
    return Number.isInteger(num) && num >= 0 && num <= 255;
  });
}

export function getDefaultPortsForVendor(vendor: NasVendor): {
  authPort: number;
  acctPort: number;
  coaPort: number;
  rateLimitMode: NasRateLimitMode;
} {
  if (vendor === 'cisco') {
    return {
      authPort: 1812,
      acctPort: 1813,
      coaPort: 1700,
      rateLimitMode: 'cisco_avpair',
    };
  }
  return {
    authPort: 1812,
    acctPort: 1813,
    coaPort: 3799,
    rateLimitMode: 'mikrotik_rate_limit',
  };
}

export function validateNasConfig(input: {
  name: string;
  branchId: number | null;
  vendor: string;
  nasIp: string;
  authPort: number;
  acctPort: number;
  coaPort: number;
  radiusSecret?: string;
  requireSecret?: boolean;
}): { valid: boolean; error?: string } {
  if (!input.name || input.name.trim().length < 2) {
    return { valid: false, error: 'Router name must be at least 2 characters.' };
  }
  if (!input.branchId || !Number.isInteger(input.branchId) || input.branchId <= 0) {
    return { valid: false, error: 'A valid branch assignment is required.' };
  }
  if (input.vendor !== 'mikrotik' && input.vendor !== 'cisco') {
    return { valid: false, error: 'Vendor must be either mikrotik or cisco.' };
  }
  if (!isValidIpv4(input.nasIp)) {
    return { valid: false, error: 'NAS IP must be a valid IPv4 address (e.g. 10.20.0.1).' };
  }
  const portFields: Array<[string, number]> = [
    ['Auth port', input.authPort],
    ['Accounting port', input.acctPort],
    ['CoA port', input.coaPort],
  ];
  for (const [label, port] of portFields) {
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return { valid: false, error: `${label} must be between 1 and 65535.` };
    }
  }
  const secret = (input.radiusSecret ?? '').trim();
  if (input.requireSecret && secret.length < 8) {
    return { valid: false, error: 'RADIUS shared secret must be at least 8 characters.' };
  }
  if (!input.requireSecret && secret.length > 0 && secret.length < 8) {
    return { valid: false, error: 'New RADIUS shared secret must be at least 8 characters.' };
  }
  return { valid: true };
}

export function resolveBranchActiveNas(
  devices: RadiusNasDevice[],
  branchId: number,
  mode: 'auth' | 'recharge' | 'disconnect' = 'recharge'
): RadiusNasDevice[] {
  return devices.filter((nas) => {
    if (!nas.isActive || nas.branchId !== branchId) return false;
    if (mode === 'auth') return nas.autoAuthEnabled;
    if (mode === 'disconnect') return nas.disconnectOnSuspend;
    return nas.autoRechargeEnabled;
  });
}

export function buildVendorNasSnippet(
  device: Pick<
    RadiusNasDevice,
    'name' | 'vendor' | 'nasIp' | 'authPort' | 'acctPort' | 'coaPort' | 'rateLimitMode'
  >,
  radiusServerIp = '10.0.0.10'
): string {
  const shortName = device.name.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase() || 'nas_router';
  const freeRadiusBlock = [
    `# FreeRADIUS /etc/freeradius/3.0/clients.conf`,
    `client ${shortName} {`,
    `  ipaddr = ${device.nasIp}`,
    `  secret = <RADIUS_SHARED_SECRET>`,
    `  nas_type = ${device.vendor === 'mikrotik' ? 'mikrotik' : 'cisco'}`,
    `  shortname = ${shortName}`,
    `  require_message_authenticator = no`,
    `}`,
  ].join('\n');

  if (device.vendor === 'mikrotik') {
    return [
      `# MikroTik RouterOS CLI (${device.name})`,
      `/radius add service=ppp,hotspot,login address=${radiusServerIp} \\`,
      `  authentication-port=${device.authPort} accounting-port=${device.acctPort} \\`,
      `  secret="<RADIUS_SHARED_SECRET>" src-address=${device.nasIp}`,
      `/radius incoming set accept=yes port=${device.coaPort}`,
      `/ppp aaa set use-radius=yes accounting=yes interim-update=00:05:00`,
      `# Rate attribute pushed on Access-Accept & CoA: Mikrotik-Rate-Limit`,
      ``,
      freeRadiusBlock,
    ].join('\n');
  }

  return [
    `! Cisco IOS / IOS-XE AAA & CoA CLI (${device.name})`,
    `aaa new-model`,
    `radius server NEXGEN_RADIUS`,
    ` address ipv4 ${radiusServerIp} auth-port ${device.authPort} acct-port ${device.acctPort}`,
    ` key <RADIUS_SHARED_SECRET>`,
    `exit`,
    `aaa group server radius NEXGEN_RAD_GRP`,
    ` server name NEXGEN_RADIUS`,
    `exit`,
    `aaa authentication ppp default group NEXGEN_RAD_GRP`,
    `aaa authorization network default group NEXGEN_RAD_GRP`,
    `aaa accounting network default start-stop group NEXGEN_RAD_GRP`,
    `aaa server radius dynamic-author`,
    ` client ${radiusServerIp} server-key <RADIUS_SHARED_SECRET>`,
    ` port ${device.coaPort}`,
    `! Rate attribute mode: ${device.rateLimitMode === 'cisco_avpair' ? 'Cisco-AVPair (ip:sub-qos-policy-in)' : 'Mikrotik-Rate-Limit'}`,
    ``,
    freeRadiusBlock,
  ].join('\n');
}

