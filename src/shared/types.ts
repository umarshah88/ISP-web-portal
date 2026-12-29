export type UserRole =
  | 'super-admin'
  | 'branch-manager'
  | 'sales-staff'
  | 'technical-staff'
  | 'maintenance-staff'
  | 'customer';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export type ConnectionType = 'PPPoE' | 'Hotspot' | 'Static';

export type CustomerStatus = 'active' | 'suspended' | 'pending' | 'terminated';

export type ConnectionPhase = 'requested' | 'in_process' | 'active';

export type InvoiceStatus =
  | 'draft'
  | 'issued'
  | 'paid'
  | 'partially_paid'
  | 'overdue'
  | 'void';

export type PaymentMethod = 'jazzcash' | 'easypaisa' | 'bank' | 'cash';

export type ExpenseCategory =
  | 'Bandwidth'
  | 'Salaries'
  | 'Equipment'
  | 'Maintenance'
  | 'Office'
  | 'Marketing'
  | 'Other';

export type InventoryStatus = 'in_stock' | 'assigned' | 'defective' | 'returned';

export type CoverageStatus = 'active' | 'planned' | 'under_construction';

export type ComplaintPriority = 'low' | 'medium' | 'high' | 'critical';

export type ComplaintStatus =
  | 'open'
  | 'assigned'
  | 'in_progress'
  | 'delayed'
  | 'pending_parts'
  | 'not_cleared'
  | 'cleared'
  | 'resolved'
  | 'closed';

export type LeadSource = 'walk_in' | 'whatsapp' | 'referral' | 'online';

export type LeadStatus = 'new' | 'contacted' | 'qualified' | 'converted' | 'lost';

export type ProjectStatus = 'planning' | 'in_progress' | 'on_hold' | 'completed';

export type PermissionKey =
  | 'branches.manage'
  | 'users.approve'
  | 'customers.view'
  | 'customers.manage'
  | 'customers.suspend'
  | 'packages.view'
  | 'packages.manage'
  | 'invoices.view'
  | 'invoices.create'
  | 'invoices.pay'
  | 'expenses.view'
  | 'expenses.manage'
  | 'inventory.view'
  | 'inventory.manage'
  | 'complaints.view'
  | 'complaints.manage'
  | 'leads.view'
  | 'leads.manage'
  | 'projects.view'
  | 'projects.manage'
  | 'communications.manage'
  | 'integrations.manage'
  | 'ai.copilot';

export interface SmtpConfig {
  host: string;
  port: number;
  username: string;
  encryption: 'tls' | 'ssl' | 'none';
  fromName: string;
  fromAddress: string;
  configured: boolean;
  /** Write-only server-side secret; never returned to client APIs. */
  password?: string;
  passwordConfigured?: boolean;
}

export type WhatsAppLinkMode = 'cloud_api' | 'web_qr';
export type WhatsAppQrStatus =
  | 'disconnected'
  | 'qr_ready'
  | 'awaiting_bridge'
  | 'connected'
  | 'error';

export interface WhatsAppConfig {
  phoneNumberId: string;
  displayPhone: string;
  wabaId: string;
  coexistenceEnabled: boolean;
  connected: boolean;
  linkMode?: WhatsAppLinkMode;
  qrStatus?: WhatsAppQrStatus;
  linkedAccountName?: string;
  linkedPhone?: string;
  lastQrGeneratedAt?: string | null;
  lastConnectedAt?: string | null;
  lastStatusNote?: string;
  sessionName?: string;
  bridgeUrl?: string;
  bridgeConfigured?: boolean;
  bridgeApiKeyHash?: string;
  bridgeApiKeyPreview?: string;
  pairingToken?: string;
  n8nEnabled?: boolean;
  n8nWebhookUrl?: string;
  /** Write-only server-side secret; never returned to client APIs. */
  n8nWebhookSecret?: string;
  n8nWebhookSecretPreview?: string;
  n8nEvents?: string[];
  n8nLastTriggeredAt?: string | null;
  n8nLastStatus?: string;
}

export interface InvoiceCustomField {
  label: string;
  value: string;
}

export interface InvoiceSettings {
  customTitle: string;
  showLogo: boolean;
  showHqDetails: boolean;
  showCustomerEmail: boolean;
  showCustomerPhone: boolean;
  showCustomerAddress: boolean;
  showCustomerCnic: boolean;
  showPackageSpeed: boolean;
  showDiscount: boolean;
  showTax: boolean;
  showBankDetails: boolean;
  showPaymentTerms: boolean;
  showTransactionId: boolean;
  showPaidStamp: boolean;
  showSignatureLine: boolean;
  showFooterPage: boolean;
  termsText: string;
  customFields: InvoiceCustomField[];
}

export interface RecurringBillingConfig {
  enabled: boolean;
  dayOfMonth: number;
  dueDaysAfterIssue: number;
  autoSendEmail: boolean;
  autoSendWhatsApp: boolean;
  lastRunMonth?: string | null;
}

export interface PaymentGatewayConfig {
  jazzcashMerchantId: string;
  jazzcashEnabled: boolean;
  easypaisaStoreId: string;
  easypaisaEnabled: boolean;
  bankName: string;
  bankAccountTitle: string;
  bankIban: string;
  bankApiEnabled: boolean;
}

export interface SocialLinks {
  facebook?: string;
  instagram?: string;
  linkedin?: string;
  youtube?: string;
  whatsappClickToChat?: string;
}

export type BranchModuleKey =
  | 'customers'
  | 'invoices'
  | 'expenses'
  | 'packages'
  | 'inventory'
  | 'complaints'
  | 'leads'
  | 'projects'
  | 'communications'
  | 'users'
  | 'branches'
  | 'ai';

export interface Branch {
  id: number;
  name: string;
  code: string;
  prefix: string;
  city: string;
  address: string;
  phone: string;
  email: string;
  smtp: SmtpConfig;
  whatsapp: WhatsAppConfig;
  paymentGateway: PaymentGatewayConfig;
  socialLinks: SocialLinks;
  allowedModules: BranchModuleKey[];
  servicesSummary?: string;
  invoiceNotes?: string;
  bankAccountsText?: string;
  invoiceSettings?: InvoiceSettings;
  recurringBilling?: RecurringBillingConfig;
  latitude?: number;
  longitude?: number;
  isActive: boolean;
  createdAt: string;
}

export type PortalType = 'super-admin' | 'branch' | 'customer';

export type PortalEntryType = 'admin' | 'manager' | 'staff' | 'branch' | 'customer';

export interface User {
  id: number;
  branchId: number | null;
  role: UserRole;
  name: string;
  email: string;
  phone: string;
  passwordHash?: string;
  passwordConfigured?: boolean;
  avatarDataUrl?: string;
  isActive: boolean;
  approvalStatus: ApprovalStatus;
  customerId?: number | null;
  createdAt: string;
}

export interface Package {
  id: number;
  branchId: number | null;
  name: string;
  speedMbps: number;
  dataCapGb: number | null;
  price: number;
  validityDays: number;
  taxPercent: number;
  setupFee: number;
  category?: 'domestic' | 'business';
  description?: string;
  features?: string[];
  isActive: boolean;
}

export interface Customer {
  id: number;
  branchId: number;
  customerCode: string;
  name: string;
  email: string;
  phone: string;
  cnic: string;
  address: string;
  areaId: number | null;
  packageId: number;
  connectionType: ConnectionType;
  radiusUsername: string;
  status: CustomerStatus;
  connectionPhase?: ConnectionPhase;
  billingDay: number;
  radiusExpiry: string;
  kycVerified: boolean;
  fatherName?: string;
  city?: string;
  province?: string;
  postalCode?: string;
  profileCompleted?: boolean;
  avatarDataUrl?: string;
  cnicFrontDataUrl?: string;
  cnicBackDataUrl?: string;
  authProvider?: 'local' | 'google';
  googleUid?: string;
  gpsLat?: number | null;
  gpsLng?: number | null;
  gpsAccuracyMeters?: number | null;
  gpsCapturedAt?: string | null;
  createdByUserId?: number | null;
  createdByRole?: UserRole | null;
  approvedByUserId?: number | null;
  approvedAt?: string | null;
  approvalState?: 'approved' | 'pending_approval' | 'rejected';
  createdAt: string;
}

export interface Invoice {
  id: number;
  branchId: number;
  invoiceNumber: string;
  customerId: number;
  billingMonth: string;
  amount: number;
  taxAmount: number;
  discountAmount: number;
  totalAmount: number;
  status: InvoiceStatus;
  issueDate: string;
  dueDate: string;
  paidAt?: string | null;
  paymentMethod?: PaymentMethod | null;
  transactionId?: string | null;
}

export interface Expense {
  id: number;
  branchId: number;
  category: ExpenseCategory;
  description: string;
  amount: number;
  expenseDate: string;
  recordedByName: string;
  createdAt: string;
}

export interface InventoryItem {
  id: number;
  branchId: number;
  itemName: string;
  category: string;
  quantity: number;
  minThreshold: number;
  unitCost: number;
  serialNumbers: string[];
  status: InventoryStatus;
  assignedToCustomerId: number | null;
  updatedAt: string;
}

export interface CoverageArea {
  id: number;
  branchId: number;
  areaName: string;
  city: string;
  status: CoverageStatus;
  estimatedCompletion: string | null;
  householdsCovered: number;
  latitude?: number;
  longitude?: number;
}

export interface Complaint {
  id: number;
  branchId: number;
  customerId: number;
  assignedToUserId: number | null;
  subject: string;
  description: string;
  priority: ComplaintPriority;
  status: ComplaintStatus;
  resolutionNotes: string;
  staffLastReply?: string;
  staffUpdatedAt?: string | null;
  staffUpdatedByName?: string;
  createdAt: string;
  resolvedAt: string | null;
}

export type NcrServiceType = 'residential' | 'commercial' | 'corporate';

export type NcrPaymentMethod = 'cash' | 'bank' | 'credit_card' | 'easypaisa' | 'jazzcash';

export type NcrJobStatus =
  | 'new'
  | 'assigned'
  | 'in_progress'
  | 'delayed'
  | 'not_cleared'
  | 'cleared'
  | 'completed'
  | 'cancelled';

export interface NcrStatusUpdate {
  id: string;
  actorName: string;
  actorRole: UserRole;
  status: NcrJobStatus;
  note: string;
  createdAt: string;
}

export interface NcrRequest {
  id: number;
  referenceNumber: string;
  branchId: number | null;
  fullName: string;
  fatherName: string;
  cnic: string;
  mobile: string;
  email: string;
  serviceType: NcrServiceType;
  city: string;
  province: string;
  postalCode: string;
  address: string;
  packageId: number | null;
  packageName: string;
  paymentMethod: NcrPaymentMethod;
  cnicFrontDataUrl: string;
  cnicBackDataUrl: string;
  termsAgreed: boolean;
  readTerms: boolean;
  status: NcrJobStatus;
  assignedToUserId: number | null;
  assignedToName: string;
  staffRemarks: string;
  internalNotes: string;
  updates: NcrStatusUpdate[];
  gpsLat?: number | null;
  gpsLng?: number | null;
  gpsAccuracyMeters?: number | null;
  gpsCapturedAt?: string | null;
  createdByUserId?: number | null;
  createdByRole?: UserRole | null;
  portalUserId?: number | null;
  customerId?: number | null;
  approvalState?: 'pending_approval' | 'approved' | 'rejected';
  createdAt: string;
  updatedAt: string;
}

export interface ComplaintMessage {
  id: number;
  complaintId: number;
  senderType: 'customer' | 'staff';
  senderId: number;
  senderName: string;
  message: string;
  createdAt: string;
}

export interface SalesLead {
  id: number;
  branchId: number;
  name: string;
  phone: string;
  email: string;
  address: string;
  source: LeadSource;
  status: LeadStatus;
  assignedToUserId: number | null;
  notes: string;
  convertedCustomerId: number | null;
  createdAt: string;
}

export interface ProjectTask {
  id: number;
  title: string;
  assigneeName: string;
  dueDate: string;
  done: boolean;
}

export interface Project {
  id: number;
  branchId: number;
  name: string;
  description: string;
  coverageAreaId: number | null;
  startDate: string;
  targetCompletion: string;
  status: ProjectStatus;
  progressPercent: number;
  tasks: ProjectTask[];
}

export interface WhatsAppLog {
  id: number;
  branchId: number;
  customerId: number | null;
  direction: 'outbound' | 'inbound';
  phoneNumber: string;
  messageType: 'invoice' | 'welcome' | 'suspension' | 'complaint_update' | 'chat';
  content: string;
  metaMessageId: string;
  status: 'sent' | 'delivered' | 'read' | 'queued' | 'failed';
  createdAt: string;
}

export interface EmailLog {
  id: number;
  branchId: number;
  customerId: number | null;
  toEmail: string;
  fromAddress: string;
  subject: string;
  template: string;
  status: 'sent' | 'queued' | 'failed';
  createdAt: string;
}

export interface RadiusSession {
  id: number;
  customerId: number;
  branchId: number;
  username: string;
  sessionStart: string;
  sessionEnd: string | null;
  bytesInGb: number;
  bytesOutGb: number;
  nasIp: string;
  status: 'active' | 'closed';
}

export type NasVendor = 'mikrotik' | 'cisco';

export type NasRateLimitMode = 'mikrotik_rate_limit' | 'cisco_avpair';

export interface RadiusNasDevice {
  id: number;
  branchId: number;
  name: string;
  vendor: NasVendor;
  model: string;
  nasIp: string;
  authPort: number;
  acctPort: number;
  coaPort: number;
  rateLimitMode: NasRateLimitMode;
  radiusSecretPreview: string;
  radiusSecretHash?: string;
  secretConfigured: boolean;
  autoAuthEnabled: boolean;
  autoRechargeEnabled: boolean;
  disconnectOnSuspend: boolean;
  isActive: boolean;
  lastAuthSyncAt: string | null;
  lastCoaAt: string | null;
  createdAt: string;
}

export interface ApiKeyRecord {
  id: number;
  branchId: number | null;
  name: string;
  keyPreview: string;
  keyHash?: string;
  permissions: string[];
  isActive: boolean;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface AuditLog {
  id: number;
  branchId: number | null;
  actorName: string;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId: string | number;
  details: string;
  createdAt: string;
}

export type SiteCmsPageSlug =
  | 'home'
  | 'about'
  | 'blog'
  | 'business'
  | 'offers'
  | 'coverage'
  | 'packages'
  | 'services'
  | 'careers'
  | 'contact'
  | 'manuals'
  | 'hardware'
  | 'payments'
  | 'faqs'
  | 'security'
  | 'register'
  | 'privacy'
  | 'terms'
  | 'hse';

export interface SiteCmsNavItem {
  slug: SiteCmsPageSlug;
  label: string;
  enabled: boolean;
}

export interface SiteCmsFooterLink {
  id: string;
  label: string;
  targetType: 'page' | 'portal' | 'external';
  targetValue: string;
  enabled: boolean;
}

export interface SiteCmsFooterColumn {
  id: string;
  title: string;
  links: SiteCmsFooterLink[];
}

export interface SiteCmsSocialItem {
  id: string;
  label: string;
  badgeText: string;
  url: string;
  enabled: boolean;
}

export interface SiteCmsConfig {
  header: {
    companyName: string;
    tagline: string;
    statusBadgeText: string;
    customerPortalLabel: string;
    logoUrl: string;
    topNavItems: SiteCmsNavItem[];
  };
  hero: {
    title: string;
    subtitle: string;
    primaryCtaLabel: string;
    secondaryCtaLabel: string;
    imageUrl: string;
  };
  homeSections: {
    whoWeAre: {
      eyebrow: string;
      cardTitle: string;
      cardDescription: string;
      heading: string;
      body: string;
      pillars: Array<{ title: string; description: string }>;
      ctaLabel: string;
    };
    counters: {
      branchCountLabel: string;
      premisesCountLabel: string;
      customStats: Array<{ value: string; label: string; accent: 'gold' | 'light' }>;
    };
    whatWeAreDoing: {
      eyebrow: string;
      heading: string;
      subheading: string;
      pillars: Array<{
        iconKey: 'network' | 'server' | 'cpu' | 'wrench' | 'code';
        title: string;
        description: string;
      }>;
    };
    ourProducts: {
      eyebrow: string;
      heading: string;
      ctaLabel: string;
      cards: Array<{
        iconKey: 'wifi' | 'globe' | 'shield' | 'code';
        title: string;
        description: string;
        linkSlug: SiteCmsPageSlug;
        linkLabel: string;
        darkTheme: boolean;
      }>;
    };
    availabilityChecker: {
      eyebrow: string;
      title: string;
      subtitle: string;
      mapHeading: string;
    };
  };
  subpages: {
    coverage: { eyebrow: string; title: string; description: string };
    packages: {
      eyebrow: string;
      title: string;
      description: string;
      domesticHeading: string;
      domesticSubtitle: string;
      businessHeading: string;
      businessSubtitle: string;
      domesticOtcNote: string;
      businessOtcNote: string;
      cardCtaLabel: string;
      priceUnitLabel: string;
      diaTitle: string;
      diaDescription: string;
      diaContactEmail: string;
      diaButtonLabel: string;
    };
    register: {
      eyebrow: string;
      title: string;
      description: string;
      enableExternalEmbed: boolean;
      externalEmbedUrl: string;
      embedTitle: string;
      embedDescription: string;
      embedHeightPx: number;
      showLocalRegistrationForm: boolean;
      localFormHeading: string;
    };
    about: {
      eyebrow: string;
      title: string;
      description: string;
      storyHeading: string;
      storyParagraphs: string[];
      highlights: Array<{ title: string; text: string }>;
    };
    business: {
      eyebrow: string;
      title: string;
      description: string;
      ctaTitle: string;
      ctaSubtitle: string;
      ctaButtonLabel: string;
      items: Array<{ title: string; spec: string; desc: string }>;
    };
    services: {
      eyebrow: string;
      title: string;
      description: string;
      ctaTitle: string;
      ctaSubtitle: string;
      ctaButtonLabel: string;
      items: Array<{ title: string; spec: string; desc: string }>;
    };
    offers: {
      eyebrow: string;
      title: string;
      description: string;
      items: Array<{ title: string; badge: string; details: string }>;
    };
    blog: {
      eyebrow: string;
      title: string;
      description: string;
      posts: Array<{ date: string; tag: string; title: string; summary: string }>;
    };
    careers: {
      eyebrow: string;
      title: string;
      description: string;
      roles: Array<{ title: string; location: string; type: string; details: string }>;
    };
    contact: {
      eyebrow: string;
      title: string;
      description: string;
      nocTitle: string;
      nocDescription: string;
      fieldImageUrl: string;
    };
    manuals: {
      eyebrow: string;
      title: string;
      description: string;
      guides: Array<{ title: string; steps: string[] }>;
    };
    hardware: {
      eyebrow: string;
      title: string;
      description: string;
      rows: Array<{ item: string; price: string; notes: string }>;
    };
    payments: {
      eyebrow: string;
      title: string;
      description: string;
      methods: Array<{ title: string; desc: string }>;
    };
    faqs: {
      eyebrow: string;
      title: string;
      description: string;
      items: Array<{ q: string; a: string }>;
    };
    security: {
      eyebrow: string;
      title: string;
      description: string;
      heading: string;
      paragraphs: string[];
    };
    privacy: {
      eyebrow: string;
      title: string;
      description: string;
      heading: string;
      paragraphs: string[];
    };
    terms: {
      eyebrow: string;
      title: string;
      description: string;
      heading: string;
      paragraphs: string[];
    };
    hse: {
      eyebrow: string;
      title: string;
      description: string;
      heading: string;
      bullets: string[];
      auditNote: string;
    };
  };
  footer: {
    bio: string;
    logoUrl: string;
    copyrightText: string;
    bottomRightText: string;
    connectTitle: string;
    columns: SiteCmsFooterColumn[];
    socialLinks: SiteCmsSocialItem[];
  };
  meta?: SiteCmsMeta;
  customModules?: SiteCmsCustomModule[];
  monetization?: SiteCmsMonetization;
}

export interface SiteCmsMeta {
  version: string;
  lastReleaseNote: string;
  updatedAt: string;
  updatedBy: string;
}

export type SiteCmsModuleLayout = 'banner' | 'cards' | 'rich_text' | 'cta' | 'highlights';
export type SiteCmsModulePlacement = 'top' | 'middle' | 'bottom';
export type SiteCmsModuleTheme = 'light' | 'dark' | 'amber';

export interface SiteCmsCustomModuleItem {
  title: string;
  subtitle: string;
  description: string;
}

export interface SiteCmsCustomModule {
  id: string;
  name: string;
  targetPage: SiteCmsPageSlug | 'all_subpages';
  placement: SiteCmsModulePlacement;
  layout: SiteCmsModuleLayout;
  theme: SiteCmsModuleTheme;
  eyebrow: string;
  title: string;
  description: string;
  body: string;
  ctaLabel: string;
  ctaUrl: string;
  items: SiteCmsCustomModuleItem[];
  order: number;
  enabled: boolean;
  moduleVersion: string;
  upgradeNotes: string;
  updatedAt: string;
}

export interface SiteCmsMonetization {
  enabled: boolean;
  clientId: string;
  autoAdsEnabled: boolean;
  showManualSlots: boolean;
  homeSlotId: string;
  packagesSlotId: string;
  subpageSlotId: string;
  adsTxtContent: string;
}

export interface SiteCmsRevision {
  id: number;
  version: string;
  releaseNote: string;
  changedSections: string[];
  moduleCount: number;
  authorName: string;
  authorRole: UserRole;
  createdAt: string;
  isRestorePoint?: boolean;
  snapshot: SiteCmsConfig;
}

export type WalletProvider = 'easypaisa' | 'jazzcash' | 'bank';

export type PaymentRequestStatus =
  | 'pending_mpin'
  | 'approved'
  | 'rejected'
  | 'expired'
  | 'credit_applied';

export interface PackageChangeRequest {
  id: number;
  branchId: number;
  customerId: number;
  fromPackageId: number;
  fromPackageName: string;
  fromPackagePrice: number;
  toPackageId: number;
  toPackageName: string;
  toPackagePrice: number;
  changeType: 'upgrade' | 'downgrade' | 'lateral';
  daysRemaining: number;
  cycleDays: number;
  proratedCharge: number;
  creditAmount: number;
  paymentProvider: WalletProvider;
  accountIdentifier: string;
  gatewayMode: 'live' | 'sandbox_awaiting_gateway';
  mpinRequestRef: string;
  status: PaymentRequestStatus;
  statusNote: string;
  requestedAt: string;
  respondedAt?: string | null;
}

export interface PaymentRecord {
  id: number;
  branchId: number;
  customerId: number;
  invoiceId?: number | null;
  invoiceNumber?: string | null;
  packageChangeId?: number | null;
  purpose: 'invoice' | 'package_upgrade' | 'package_downgrade_credit' | 'manual';
  amount: number;
  method: PaymentMethod;
  accountIdentifier?: string;
  transactionRef: string;
  status: 'completed' | 'pending_mpin' | 'failed' | 'credited';
  notes?: string;
  createdAt: string;
}

export type NewsAudience =
  | 'all'
  | 'managers'
  | 'staff'
  | 'customers'
  | 'staff_and_customers';

export type NewsSeverity = 'info' | 'update' | 'alert' | 'maintenance';

export interface NewsAnnouncement {
  id: number;
  branchId: number | null;
  title: string;
  message: string;
  audience: NewsAudience;
  severity: NewsSeverity;
  createdByUserId: number;
  createdByName: string;
  createdByRole: UserRole;
  isActive: boolean;
  expiresAt?: string | null;
  blogPostId?: number | null;
  blogPostSlug?: string | null;
  createdAt: string;
}

export interface BlogPost {
  id: number;
  branchId: number | null;
  slug: string;
  title: string;
  category: string;
  excerpt: string;
  content: string;
  coverImageUrl: string;
  authorName: string;
  authorRole: string;
  status: 'draft' | 'published';
  isAlertBanner: boolean;
  alertSeverity: 'info' | 'update' | 'alert' | 'maintenance';
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type NotificationTargetRole =
  | 'all'
  | 'super-admin'
  | 'branch-manager'
  | 'staff'
  | 'customer';

export interface PortalNotification {
  id: number;
  branchId: number | null;
  targetUserId: number | null;
  targetCustomerId: number | null;
  targetRole: NotificationTargetRole;
  title: string;
  body: string;
  category:
    | 'ncr'
    | 'customer'
    | 'complaint'
    | 'payment'
    | 'package'
    | 'invoice'
    | 'news'
    | 'system';
  linkView?: string;
  readByUserIds: number[];
  createdAt: string;
}

export type JobEmploymentType = 'full-time' | 'part-time' | 'contract' | 'internship';
export type JobStatus = 'draft' | 'published' | 'closed';
export type ApplicationStatus =
  | 'new'
  | 'shortlisted'
  | 'interview'
  | 'offered'
  | 'hired'
  | 'rejected';

export interface JobEducationEntry {
  degree: string;
  institution: string;
  passingYear: string;
  grade: string;
}

export interface JobExperienceEntry {
  company: string;
  role: string;
  duration: string;
  summary: string;
}

export interface JobPosting {
  id: number;
  branchId: number | null;
  slug: string;
  title: string;
  department: string;
  location: string;
  employmentType: JobEmploymentType;
  salaryRange: string;
  description: string;
  requirements: string;
  lastDate: string;
  status: JobStatus;
  notifyEmail?: string;
  createdByUserId: number;
  createdAt: string;
  updatedAt: string;
}

export interface JobApplication {
  id: number;
  jobId: number;
  jobTitle: string;
  jobSlug: string;
  branchId: number | null;
  fullName: string;
  fatherName: string;
  email: string;
  phone: string;
  cnic: string;
  city: string;
  address: string;
  expectedSalary: string;
  coverLetter: string;
  education: JobEducationEntry[];
  experience: JobExperienceEntry[];
  cvFileName: string;
  cvMimeType: string;
  cvDataUrl: string;
  status: ApplicationStatus;
  hrNotes: string;
  appliedAt: string;
  updatedAt: string;
}

export interface AppDatabase {
  branches: Branch[];
  users: User[];
  packages: Package[];
  customers: Customer[];
  invoices: Invoice[];
  expenses: Expense[];
  inventory: InventoryItem[];
  coverageAreas: CoverageArea[];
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
  jobPostings?: JobPosting[];
  jobApplications?: JobApplication[];
  blogPosts?: BlogPost[];
  siteCms?: SiteCmsConfig;
  cmsRevisions?: SiteCmsRevision[];
}
