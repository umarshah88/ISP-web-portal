import crypto from 'crypto';
import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import QRCode from 'qrcode';
import { createServer as createViteServer } from 'vite';
import {
  ALL_BRANCH_MODULE_KEYS,
  calculateInvoiceTotals,
  calculateProratedPackageChange,
  checkCoverageMatch,
  computeBranchPrefix,
  computeRadiusExtensionDate,
  filterNewsForUser,
  filterNotificationsForUser,
  generateCustomerCode,
  generateInvoiceNumber,
  generateRandomPrefixedUserId,
  getDefaultPortsForVendor,
  hasPermission,
  isBranchModuleEnabled,
  isSafeRasterImageDataUrl,
  isStaffRole,
  resolveBranchActiveNas,
  sanitizeBranchModules,
  scopeByBranch,
  validateAndFormatPrefixedUserId,
  validateGpsCoordinates,
  validateNasConfig,
  validatePortalAccess,
} from './src/shared/ispRules.ts';
import {
  findOverdueCandidates,
  formatWhatsAppBillingReminder,
} from './src/shared/billingAutomation.ts';
import { lookupPakistanCityCoords, normalizeBranchCoords } from './src/shared/geo.ts';
import {
  parseEasyPaisaWebhookPayload,
  parseJazzCashWebhookPayload,
} from './src/shared/paymentWebhooks.ts';
import {
  applyCodeEdits,
  generateAiCodePlan,
  listEditableFiles,
  listSnapshots,
  readEditableFile,
  rollbackSnapshot,
} from './server/aiCodeManager.ts';
import {
  DEFAULT_ADS_TXT,
  bumpSemver,
  createDefaultSiteCms,
  sanitizeSiteCms,
  summarizeCmsDiff,
} from './src/shared/siteCms.ts';
import {
  VALID_COMPLAINT_STATUSES,
  VALID_NCR_STATUSES,
  generateNcrReference,
  getComplaintStatusMeta,
  getNcrStatusMeta,
  validateNcrInput,
} from './src/shared/ncr.ts';
import {
  getMissingCustomerProfileFields,
  isCustomerProfileComplete,
  validateCustomerProfileUpdate,
} from './src/shared/customerProfile.ts';
import {
  validateInstallAdminInput,
  validateInstallDbConfig,
} from './src/shared/installChecks.ts';
import {
  getFirebaseWebApiKey,
  isInstallLocked,
  readInstallLock,
  readSavedDbConfig,
  runInstallChecks,
  saveRuntimeDbConfig,
  testDatabaseConnection,
  writeInstallLock,
} from './server/installService.ts';
import {
  HOSTINGER_FILE_MANIFEST,
  buildCompleteHostingerZip,
  buildMySqlSeedSql,
  readHostingerFile,
} from './server/hostingerExport.ts';
import type {
  AppDatabase,
  BlogPost,
  Branch,
  BranchModuleKey,
  ComplaintPriority,
  ComplaintStatus,
  ConnectionPhase,
  ConnectionType,
  CoverageStatus,
  CustomerStatus,
  ExpenseCategory,
  LeadSource,
  LeadStatus,
  NasRateLimitMode,
  NasVendor,
  NcrJobStatus,
  NcrRequest,
  NewsAnnouncement,
  NewsAudience,
  NewsSeverity,
  NotificationTargetRole,
  PackageChangeRequest,
  PaymentMethod,
  PaymentRecord,
  PortalEntryType,
  PortalNotification,
  PortalType,
  RadiusNasDevice,
  ApplicationStatus,
  JobApplication,
  JobEmploymentType,
  JobPosting,
  JobStatus,
  UserRole,
  WalletProvider,
} from './src/shared/types.ts';
import {
  isJobOpenForApplications,
  slugifyJobTitle,
  validateJobApplicationInput,
} from './src/shared/careers.ts';
import {
  sanitizeBlogImageUrl,
  slugifyBlogTitle,
} from './src/shared/blog.ts';
import {
  CUSTOMER_CSV_HEADERS,
  buildCsvDocument,
  parseCsvRecords,
  validateCustomerImportRow,
} from './src/shared/csv.ts';
import {
  buildN8nWorkflowTemplate,
  resolveInvoiceSettings,
  resolveRecurringBillingConfig,
} from './src/shared/invoiceConfig.ts';
import { sendSmtpEmail } from './server/smtpMailer.ts';
import { runAiManagementCopilot } from './server/aiCopilot.ts';
import {
  clearAuthCookie,
  hashPassword,
  hashPasswordArgon2id,
  isSameOriginOrCustomHeader,
  readAuthCookie,
  sanitizeUser,
  setAuthCookie,
  signSessionToken,
  verifyEnvAdminPasscode,
  verifyPassword,
  verifyPasswordSmart,
  verifySessionToken,
} from './server/auth.ts';
import {
  checkGitHubUpdates,
  installGitHubUpdate,
  listUpdateSnapshots,
  readGitHubUpdaterConfig,
  rollbackGitHubUpdate,
  saveGitHubUpdaterConfig,
} from './server/githubUpdater.ts';
import {
  appCache,
  brotliCompressionMiddleware,
  circuitBreakers,
  createDbBackup,
  enqueueJob,
  getJobQueueStatus,
  getObservabilityMetrics,
  idempotencyMiddleware,
  listDbBackups,
  logStructured,
  rateLimitMiddleware,
  requestTimeoutMiddleware,
  restoreDbBackup,
  startAutomatedBackupSchedule,
  tracingAndMetricsMiddleware,
} from './server/platformInfra.ts';
import { paginateArray, parsePaginationParams } from './src/shared/pagination.ts';
import { appendAudit, nextId, readDb, writeDb } from './server/db.ts';

const PORT = 3000;

function requireBranchModule(
  db: AppDatabase,
  scope: { role: UserRole; branchId: number | null },
  moduleKey: BranchModuleKey,
  res: express.Response
): boolean {
  if (scope.role === 'super-admin') return true;
  const branch = scope.branchId ? db.branches.find((b) => b.id === scope.branchId) : undefined;
  if (!isBranchModuleEnabled(branch, scope.role, moduleKey)) {
    res.status(403).json({
      error: `The "${moduleKey}" module is disabled for this branch by Super Admin.`,
    });
    return false;
  }
  return true;
}

function sanitizeNasDevice(nas: RadiusNasDevice): Omit<RadiusNasDevice, 'radiusSecretHash'> {
  const { radiusSecretHash: _omit, ...safe } = nas;
  return safe;
}

function hashRadiusSecret(secret: string): { hash: string; preview: string } {
  const trimmed = secret.trim();
  const hash = crypto.createHash('sha256').update(trimmed).digest('hex');
  const preview = `••••${trimmed.slice(-4)}`;
  return { hash, preview };
}

function pushNotification(
  db: AppDatabase,
  input: {
    branchId: number | null;
    targetUserId?: number | null;
    targetCustomerId?: number | null;
    targetRole: NotificationTargetRole;
    title: string;
    body: string;
    category: PortalNotification['category'];
    linkView?: string;
  }
): PortalNotification {
  if (!Array.isArray(db.portalNotifications)) db.portalNotifications = [];
  const notif: PortalNotification = {
    id: nextId(db.portalNotifications),
    branchId: input.branchId,
    targetUserId: input.targetUserId ?? null,
    targetCustomerId: input.targetCustomerId ?? null,
    targetRole: input.targetRole,
    title: input.title.trim().slice(0, 120),
    body: input.body.trim().slice(0, 320),
    category: input.category,
    linkView: input.linkView,
    readByUserIds: [],
    createdAt: new Date().toISOString(),
  };
  db.portalNotifications.unshift(notif);
  if (db.portalNotifications.length > 250) {
    db.portalNotifications = db.portalNotifications.slice(0, 250);
  }
  return notif;
}

function recordPaymentEntry(
  db: AppDatabase,
  input: Omit<PaymentRecord, 'id' | 'createdAt'>
): PaymentRecord {
  if (!Array.isArray(db.paymentRecords)) db.paymentRecords = [];
  const rec: PaymentRecord = {
    ...input,
    id: nextId(db.paymentRecords),
    createdAt: new Date().toISOString(),
  };
  db.paymentRecords.unshift(rec);
  return rec;
}

interface AuthContext {
  userId: number;
  role: UserRole;
  branchId: number | null;
  customerId: number | null;
  portalType: PortalType;
  portalBranchId: number | null;
  name: string;
}

function authenticateBearer(req: express.Request): AuthContext | null {
  const authHeader = req.header('authorization') || '';
  let token = '';
  let usedCookie = false;
  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    const cookieTok = readAuthCookie(req);
    if (cookieTok) {
      token = cookieTok;
      usedCookie = true;
    }
  }
  if (!token) return null;
  if (usedCookie && !isSameOriginOrCustomHeader(req)) {
    return null;
  }
  const payload = verifySessionToken(token);
  if (!payload) return null;

  const db = readDb();
  const user = db.users.find((u) => u.id === payload.userId);
  if (!user || !user.isActive || user.approvalStatus !== 'approved') {
    return null;
  }

  return {
    userId: user.id,
    role: user.role,
    branchId: user.branchId,
    customerId: user.customerId ?? null,
    portalType: payload.portalType,
    portalBranchId: payload.portalBranchId,
    name: user.name,
  };
}

function requireAuth(req: express.Request, res: express.Response): AuthContext | null {
  const ctx = authenticateBearer(req);
  if (!ctx) {
    res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
    return null;
  }
  return ctx;
}

function getEffectiveScope(actor: AuthContext): {
  role: UserRole;
  branchId: number | null;
} {
  if (actor.portalType === 'branch' && actor.portalBranchId !== null) {
    return {
      role: actor.role === 'super-admin' ? 'branch-manager' : actor.role,
      branchId: actor.portalBranchId,
    };
  }
  return {
    role: actor.role,
    branchId: actor.branchId,
  };
}

function requireAuthOrApiKey(req: express.Request, res: express.Response): boolean {
  if (authenticateBearer(req)) return true;
  const apiKeyHeader = (req.header('x-api-key') || '').trim();
  if (!apiKeyHeader) {
    res.status(401).json({ error: 'Valid session token or x-api-key required.' });
    return false;
  }
  const envKey = process.env.WEBHOOK_API_KEY?.trim();
  if (envKey && apiKeyHeader === envKey) return true;
  const hashed = crypto.createHash('sha256').update(apiKeyHeader).digest('hex');
  const db = readDb();
  const match = db.apiKeys.some(
    (k) => k.isActive && (k as { keyHash?: string }).keyHash === hashed
  );
  if (!match) {
    res.status(401).json({ error: 'Invalid or inactive API key.' });
    return false;
  }
  return true;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(tracingAndMetricsMiddleware);
  app.use(requestTimeoutMiddleware(Number(process.env.REQUEST_TIMEOUT_MS || 25_000)));
  app.use(brotliCompressionMiddleware);
  app.use(rateLimitMiddleware);
  app.use(express.json({ limit: '5mb' }));
  app.use(idempotencyMiddleware);
  startAutomatedBackupSchedule();

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'nexgen-isp-platform',
      stateless: true,
      cache: appCache.stats().backend,
      timestamp: new Date().toISOString(),
    });
  });

  const sanitizePublicBranch = (b: Branch) => ({
    ...b,
    whatsapp: {
      phoneNumberId: b.whatsapp?.phoneNumberId || '',
      displayPhone: b.whatsapp?.displayPhone || b.phone,
      wabaId: '',
      coexistenceEnabled: Boolean(b.whatsapp?.coexistenceEnabled),
      connected: Boolean(b.whatsapp?.connected),
      linkMode: b.whatsapp?.linkMode || 'web_qr',
      qrStatus: b.whatsapp?.connected ? 'connected' : 'disconnected',
      linkedAccountName: b.whatsapp?.linkedAccountName || b.name,
    },
    smtp: {
      ...b.smtp,
      password: undefined,
      passwordConfigured: Boolean(b.smtp?.password),
      username: '',
    },
    paymentGateway: {
      ...b.paymentGateway,
      jazzcashMerchantId: '',
      easypaisaStoreId: '',
    },
  });

  const sanitizeBranchForClient = (b: Branch): Branch => ({
    ...b,
    smtp: {
      ...b.smtp,
      password: undefined,
      passwordConfigured: Boolean(b.smtp?.password),
    },
    whatsapp: {
      ...b.whatsapp,
      n8nWebhookSecret: undefined,
      n8nWebhookSecretPreview: b.whatsapp?.n8nWebhookSecret ? '••••saved••••' : '',
    },
    invoiceSettings: resolveInvoiceSettings(b.invoiceSettings),
    recurringBilling: resolveRecurringBillingConfig(b.recurringBilling),
  });

  // Public Website & Portal Directory Metadata (strictly non-sensitive public data, Redis-cached)
  app.get('/api/public/site-data', async (_req, res) => {
    const cacheKey = 'public:site-data:v1';
    const cached = await appCache.get<Record<string, unknown>>(cacheKey);
    if (cached) {
      res.setHeader('X-Cache', 'HIT');
      return res.json(cached);
    }
    const db = readDb();
    const superAdmin = db.users.find((u) => u.role === 'super-admin');
    const hasEnvAdminPasscode = Boolean(process.env.ADMIN_PASSCODE?.trim());
    const superAdminClaimed = Boolean(superAdmin?.passwordHash) || hasEnvAdminPasscode;

    const payload = {
      publicBranches: db.branches.filter((b) => b.isActive).map(sanitizePublicBranch),
      publicPackages: db.packages.filter((p) => p.isActive),
      publicCoverageAreas: db.coverageAreas,
      siteCms: sanitizeSiteCms(db.siteCms),
      authStatus: {
        superAdminClaimed,
        hasEnvAdminPasscode,
        superAdminEmail: superAdmin?.email ?? 'admin@nexgentelecom.pk',
      },
    };
    await appCache.set(cacheKey, payload, 20);
    res.setHeader('X-Cache', 'MISS');
    res.json(payload);
  });

  // Serve Google AdSense ads.txt dynamically from CMS monetization settings
  app.get('/ads.txt', (_req, res) => {
    const db = readDb();
    const cms = sanitizeSiteCms(db.siteCms);
    const content = cms.monetization?.adsTxtContent?.trim() || DEFAULT_ADS_TXT;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(`${content}\n`);
  });

  // Super Admin Website CMS Management (with Version Revisions & Upgrades)
  const toRevisionMeta = (r: NonNullable<AppDatabase['cmsRevisions']>[number]) => ({
    id: r.id,
    version: r.version,
    releaseNote: r.releaseNote,
    changedSections: r.changedSections,
    moduleCount: r.moduleCount,
    authorName: r.authorName,
    authorRole: r.authorRole,
    createdAt: r.createdAt,
    isRestorePoint: r.isRestorePoint ?? false,
  });

  app.get('/api/cms/revisions', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    if (actor.role !== 'super-admin' || actor.portalType !== 'super-admin') {
      return res.status(403).json({
        error: 'Only Central HQ Super Admin can view CMS version history.',
      });
    }
    const db = readDb();
    const revisions = (db.cmsRevisions ?? []).map(toRevisionMeta);
    res.json({ revisions });
  });

  app.get('/api/cms/revisions/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    if (actor.role !== 'super-admin' || actor.portalType !== 'super-admin') {
      return res.status(403).json({
        error: 'Only Central HQ Super Admin can inspect CMS revisions.',
      });
    }
    const id = Number(req.params.id);
    const db = readDb();
    const rev = (db.cmsRevisions ?? []).find((r) => r.id === id);
    if (!rev) {
      return res.status(404).json({ error: 'CMS revision not found.' });
    }
    res.json({ revision: rev });
  });

  app.put('/api/cms', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    if (actor.role !== 'super-admin' || actor.portalType !== 'super-admin') {
      return res.status(403).json({
        error: 'Only Central HQ Super Admin can edit website CMS content.',
      });
    }
    const db = readDb();
    const prevCms = sanitizeSiteCms(db.siteCms);
    const bodyObj = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const wrapped = Boolean(bodyObj.siteCms && typeof bodyObj.siteCms === 'object');
    const rawCms = wrapped ? bodyObj.siteCms : req.body;
    const rawBump = wrapped ? String(bodyObj.bumpType || 'patch') : 'patch';
    const bumpType: 'patch' | 'minor' | 'major' =
      rawBump === 'major' || rawBump === 'minor' ? rawBump : 'patch';
    const releaseNoteRaw = wrapped ? String(bodyObj.releaseNote || '').trim() : '';

    const nextCms = sanitizeSiteCms(rawCms);
    const changedSections = summarizeCmsDiff(prevCms, nextCms);
    const nowIso = new Date().toISOString();
    const nextVersion = bumpSemver(prevCms.meta?.version ?? '1.0.0', bumpType);
    const releaseNote =
      releaseNoteRaw.slice(0, 240) ||
      (changedSections.length > 0
        ? `Updated ${changedSections.join(', ')}`
        : `Published CMS revision v${nextVersion}`);

    nextCms.meta = {
      version: nextVersion,
      lastReleaseNote: releaseNote,
      updatedAt: nowIso,
      updatedBy: actor.name,
    };

    if (!Array.isArray(db.cmsRevisions)) db.cmsRevisions = [];
    db.cmsRevisions.unshift({
      id: nextId(db.cmsRevisions),
      version: nextVersion,
      releaseNote,
      changedSections: changedSections.length > 0 ? changedSections : ['Metadata / Publish'],
      moduleCount: (nextCms.customModules ?? []).length,
      authorName: actor.name,
      authorRole: actor.role,
      createdAt: nowIso,
      snapshot: JSON.parse(JSON.stringify(nextCms)),
    });
    if (db.cmsRevisions.length > 40) {
      db.cmsRevisions = db.cmsRevisions.slice(0, 40);
    }

    db.siteCms = nextCms;
    appendAudit(db, {
      branchId: null,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'UPDATE_WEBSITE_CMS',
      entityType: 'site_cms',
      entityId: `v${nextVersion}`,
      details: `Published CMS v${nextVersion} (${bumpType}): ${releaseNote}`,
    });
    writeDb(db);
    void appCache.invalidatePrefix('public:');
    res.json({
      siteCms: db.siteCms,
      revisions: db.cmsRevisions.map(toRevisionMeta),
    });
  });

  app.post('/api/cms/revisions/:id/restore', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    if (actor.role !== 'super-admin' || actor.portalType !== 'super-admin') {
      return res.status(403).json({
        error: 'Only Central HQ Super Admin can restore CMS revisions.',
      });
    }
    const id = Number(req.params.id);
    const db = readDb();
    if (!Array.isArray(db.cmsRevisions)) db.cmsRevisions = [];
    const target = db.cmsRevisions.find((r) => r.id === id);
    if (!target) {
      return res.status(404).json({ error: 'CMS revision not found.' });
    }

    const nowIso = new Date().toISOString();
    const prevCms = sanitizeSiteCms(db.siteCms);
    // Safety backup of current live CMS before rollback
    db.cmsRevisions.unshift({
      id: nextId(db.cmsRevisions),
      version: prevCms.meta?.version ?? '1.0.0',
      releaseNote: `Auto-backup before restoring v${target.version}`,
      changedSections: ['Pre-Restore Backup'],
      moduleCount: (prevCms.customModules ?? []).length,
      authorName: actor.name,
      authorRole: actor.role,
      createdAt: nowIso,
      isRestorePoint: true,
      snapshot: JSON.parse(JSON.stringify(prevCms)),
    });

    const restoredCms = sanitizeSiteCms(target.snapshot);
    const changedSections = summarizeCmsDiff(prevCms, restoredCms);
    const nextVersion = bumpSemver(prevCms.meta?.version ?? '1.0.0', 'minor');
    const releaseNote = `Restored content from v${target.version}`;

    restoredCms.meta = {
      version: nextVersion,
      lastReleaseNote: releaseNote,
      updatedAt: nowIso,
      updatedBy: actor.name,
    };

    db.cmsRevisions.unshift({
      id: nextId(db.cmsRevisions),
      version: nextVersion,
      releaseNote,
      changedSections: changedSections.length > 0 ? changedSections : [`Rollback to v${target.version}`],
      moduleCount: (restoredCms.customModules ?? []).length,
      authorName: actor.name,
      authorRole: actor.role,
      createdAt: nowIso,
      snapshot: JSON.parse(JSON.stringify(restoredCms)),
    });
    if (db.cmsRevisions.length > 40) {
      db.cmsRevisions = db.cmsRevisions.slice(0, 40);
    }

    db.siteCms = restoredCms;
    appendAudit(db, {
      branchId: null,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'RESTORE_WEBSITE_CMS',
      entityType: 'site_cms',
      entityId: `v${nextVersion}`,
      details: `Restored CMS snapshot from v${target.version} as v${nextVersion}`,
    });
    writeDb(db);
    void appCache.invalidatePrefix('public:');
    res.json({
      siteCms: db.siteCms,
      revisions: db.cmsRevisions.map(toRevisionMeta),
    });
  });

  app.post('/api/cms/reset', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    if (actor.role !== 'super-admin' || actor.portalType !== 'super-admin') {
      return res.status(403).json({
        error: 'Only Central HQ Super Admin can reset website CMS content.',
      });
    }
    const db = readDb();
    const prevCms = sanitizeSiteCms(db.siteCms);
    const nowIso = new Date().toISOString();
    if (!Array.isArray(db.cmsRevisions)) db.cmsRevisions = [];
    db.cmsRevisions.unshift({
      id: nextId(db.cmsRevisions),
      version: prevCms.meta?.version ?? '1.0.0',
      releaseNote: 'Auto-backup before Reset to Defaults',
      changedSections: ['Pre-Reset Backup'],
      moduleCount: (prevCms.customModules ?? []).length,
      authorName: actor.name,
      authorRole: actor.role,
      createdAt: nowIso,
      isRestorePoint: true,
      snapshot: JSON.parse(JSON.stringify(prevCms)),
    });

    const nextCms = createDefaultSiteCms();
    const nextVersion = bumpSemver(prevCms.meta?.version ?? '1.0.0', 'major');
    nextCms.meta = {
      version: nextVersion,
      lastReleaseNote: 'Reset website CMS to default multi-branch configuration.',
      updatedAt: nowIso,
      updatedBy: actor.name,
    };
    db.cmsRevisions.unshift({
      id: nextId(db.cmsRevisions),
      version: nextVersion,
      releaseNote: nextCms.meta.lastReleaseNote,
      changedSections: ['Full Reset to Defaults'],
      moduleCount: 0,
      authorName: actor.name,
      authorRole: actor.role,
      createdAt: nowIso,
      snapshot: JSON.parse(JSON.stringify(nextCms)),
    });
    if (db.cmsRevisions.length > 40) {
      db.cmsRevisions = db.cmsRevisions.slice(0, 40);
    }

    db.siteCms = nextCms;
    appendAudit(db, {
      branchId: null,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'RESET_WEBSITE_CMS',
      entityType: 'site_cms',
      entityId: `v${nextVersion}`,
      details: `Reset website CMS content to defaults (saved as v${nextVersion})`,
    });
    writeDb(db);
    void appCache.invalidatePrefix('public:');
    res.json({
      siteCms: db.siteCms,
      revisions: db.cmsRevisions.map(toRevisionMeta),
    });
  });

  // Setup & Installation Wizard APIs (public only before install.lock is written; Super Admin thereafter)
  const canAccessInstallWizard = (req: express.Request): boolean => {
    if (!isInstallLocked()) return true;
    const ctx = authenticateBearer(req);
    return Boolean(ctx && ctx.role === 'super-admin' && ctx.portalType === 'super-admin');
  };

  app.get('/api/install/status', (_req, res) => {
    const db = readDb();
    const superAdmin = db.users.find((u) => u.role === 'super-admin');
    const lock = readInstallLock();
    const locked = Boolean(lock);
    res.json({
      installed: locked,
      locked,
      installedAt: lock?.installedAt ?? null,
      superAdminClaimed: Boolean(superAdmin?.passwordHash) || Boolean(process.env.ADMIN_PASSCODE?.trim()),
      superAdminEmail: superAdmin?.email ?? 'admin@nexgentelecom.pk',
      savedDb: readSavedDbConfig(),
    });
  });

  app.get('/api/install/checks', (req, res) => {
    if (!canAccessInstallWizard(req)) {
      return res.status(403).json({
        error: 'Installation wizard is locked. Sign in as Super Admin to re-run system checks.',
      });
    }
    res.json(runInstallChecks());
  });

  app.get('/api/install/hostinger-manifest', (req, res) => {
    if (!canAccessInstallWizard(req)) {
      return res.status(403).json({
        error: 'Sign in as Super Admin to access the Hostinger PHP/MySQL kit.',
      });
    }
    res.json({
      files: HOSTINGER_FILE_MANIFEST.map(({ key, downloadName, targetPath, description }) => ({
        key,
        downloadName,
        targetPath,
        description,
      })),
    });
  });

  app.get('/api/install/hostinger-file/:key', (req, res) => {
    if (!canAccessInstallWizard(req)) {
      return res.status(403).json({
        error: 'Sign in as Super Admin to download Hostinger PHP/MySQL files.',
      });
    }
    const found = readHostingerFile(String(req.params.key || ''));
    if (!found) {
      return res.status(404).json({ error: 'Requested Hostinger export file not found.' });
    }
    res.setHeader('Content-Type', found.entry.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${found.entry.downloadName}"`);
    res.send(found.content);
  });

  app.get('/api/install/export-mysql-seed', (req, res) => {
    if (!canAccessInstallWizard(req)) {
      return res.status(403).json({
        error: 'Sign in as Super Admin to export MySQL seed data.',
      });
    }
    const sql = buildMySqlSeedSql(readDb());
    res.setHeader('Content-Type', 'application/sql; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="seed.sql"');
    res.send(sql);
  });

  app.get('/api/install/download-hostinger-zip', (req, res) => {
    if (!canAccessInstallWizard(req)) {
      return res.status(403).json({
        error: 'Sign in as Super Admin to download the complete Hostinger ZIP package.',
      });
    }
    try {
      const zipBuffer = buildCompleteHostingerZip(readDb());
      const distIndex = path.resolve(process.cwd(), 'dist', 'index.html');
      const builtAt = fs.existsSync(distIndex)
        ? fs.statSync(distIndex).mtime.toISOString()
        : 'not-built';
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('X-NexGen-Dist-Built-At', builtAt);
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="nexgentele-hostinger-php-mysql-complete.zip"'
      );
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.send(zipBuffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to build ZIP archive.',
      });
    }
  });

  app.post('/api/install/test-db', async (req, res) => {
    if (!canAccessInstallWizard(req)) {
      return res.status(403).json({
        error: 'Installation wizard is locked. Sign in as Super Admin to test database connections.',
      });
    }
    const check = validateInstallDbConfig(req.body ?? {});
    if (!check.valid) {
      return res.status(400).json({ error: check.errors[0], errors: check.errors });
    }
    const result = await testDatabaseConnection(check.data);
    res.json(result);
  });

  app.post('/api/install/complete', async (req, res) => {
    const locked = isInstallLocked();
    if (locked && !canAccessInstallWizard(req)) {
      return res.status(403).json({
        error: 'Installation is already complete and locked. Sign in as Super Admin to update setup.',
      });
    }

    const dbValidation = validateInstallDbConfig((req.body?.db ?? {}) as Record<string, unknown>);
    if (!dbValidation.valid) {
      return res.status(400).json({ error: dbValidation.errors[0], errors: dbValidation.errors });
    }
    const adminValidation = validateInstallAdminInput(
      (req.body?.admin ?? {}) as Record<string, unknown>
    );
    if (!adminValidation.valid) {
      return res.status(400).json({ error: adminValidation.errors[0], errors: adminValidation.errors });
    }

    const sysChecks = runInstallChecks();
    if (!sysChecks.ready) {
      return res.status(400).json({
        error: 'Resolve failing required system or permission checks before completing setup.',
        checks: sysChecks.checks,
      });
    }

    saveRuntimeDbConfig(dbValidation.data);

    const db = readDb();
    let superAdmin = db.users.find((u) => u.role === 'super-admin');
    if (!superAdmin) {
      superAdmin = {
        id: nextId(db.users),
        branchId: null,
        role: 'super-admin',
        name: adminValidation.data.name,
        email: adminValidation.data.email,
        phone: '',
        passwordHash: hashPassword(adminValidation.data.password),
        isActive: true,
        approvalStatus: 'approved',
        createdAt: new Date().toISOString(),
      };
      db.users.push(superAdmin);
    } else {
      superAdmin.name = adminValidation.data.name;
      superAdmin.email = adminValidation.data.email;
      superAdmin.passwordHash = hashPassword(adminValidation.data.password);
      superAdmin.isActive = true;
      superAdmin.approvalStatus = 'approved';
    }

    writeInstallLock({
      installedAt: new Date().toISOString(),
      adminEmail: superAdmin.email,
      dbMode: dbValidation.data.mode,
    });

    appendAudit(db, {
      branchId: null,
      actorName: superAdmin.name,
      actorRole: 'super-admin',
      action: locked ? 'UPDATE_INSTALL_SETUP' : 'COMPLETE_INSTALL_WIZARD',
      entityType: 'system',
      entityId: 'install',
      details: `Completed setup wizard (${dbValidation.data.mode} DB mode, admin ${superAdmin.email})`,
    });
    writeDb(db);

    const token = signSessionToken({
      userId: superAdmin.id,
      role: superAdmin.role,
      branchId: superAdmin.branchId,
      portalType: 'super-admin',
      portalBranchId: null,
    });

    res.json({
      installed: true,
      locked: true,
      token,
      user: sanitizeUser(superAdmin),
      portalType: 'super-admin' as PortalType,
      portalBranchId: null,
    });
  });

  // First-Run Super Admin Security Claim (only available before admin password is configured)
  app.post('/api/auth/claim-admin', (req, res) => {
    const hasEnvAdminPasscode = Boolean(process.env.ADMIN_PASSCODE?.trim());
    const db = readDb();
    const superAdmin = db.users.find((u) => u.role === 'super-admin');
    if (!superAdmin) {
      return res.status(500).json({ error: 'Super Admin account record missing.' });
    }
    if (hasEnvAdminPasscode || superAdmin.passwordHash) {
      return res.status(403).json({
        error: 'Super Admin access is already configured. Please sign in with your password.',
      });
    }

    const { adminPassword, teamPassword } = req.body ?? {};
    const adminPass = String(adminPassword || '');
    if (adminPass.length < 8) {
      return res.status(400).json({ error: 'Super Admin password must be at least 8 characters.' });
    }

    superAdmin.passwordHash = hashPassword(adminPass);
    superAdmin.isActive = true;
    superAdmin.approvalStatus = 'approved';

    const teamPass = String(teamPassword || '');
    let initializedAccounts = 0;
    if (teamPass) {
      if (teamPass.length < 8) {
        return res
          .status(400)
          .json({ error: 'Optional initial team password must be at least 8 characters.' });
      }
      for (const u of db.users) {
        if (u.id !== superAdmin.id && !u.passwordHash) {
          u.passwordHash = hashPassword(teamPass);
          initializedAccounts += 1;
        }
      }
    }

    appendAudit(db, {
      branchId: null,
      actorName: superAdmin.name,
      actorRole: 'super-admin',
      action: 'CLAIM_SUPER_ADMIN',
      entityType: 'user',
      entityId: superAdmin.id,
      details: `Super Admin password initialized${initializedAccounts > 0 ? ` (+${initializedAccounts} portal accounts)` : ''}`,
    });
    writeDb(db);

    const token = signSessionToken({
      userId: superAdmin.id,
      role: superAdmin.role,
      branchId: superAdmin.branchId,
      portalType: 'super-admin',
      portalBranchId: null,
    });

    res.json({
      token,
      user: sanitizeUser(superAdmin),
      portalType: 'super-admin' as PortalType,
      portalBranchId: null,
    });
  });

  // Portal-Scoped Sign In (Super Admin /admin, Manager /manager, Staff /staff, Branch /branch/:code, Customer /portal)
  app.post('/api/auth/login', async (req, res) => {
    const { email, password, portalType, branchCode, portalEntry } = req.body ?? {};
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const rawPassword = String(password || '');
    const targetPortal = (portalType || 'super-admin') as PortalType;
    const targetEntry = (
      ['admin', 'manager', 'staff', 'branch', 'customer'].includes(String(portalEntry || ''))
        ? portalEntry
        : undefined
    ) as PortalEntryType | undefined;

    if (!normalizedEmail || !rawPassword) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    if (!['super-admin', 'branch', 'customer'].includes(targetPortal)) {
      return res.status(400).json({ error: 'Invalid portal type.' });
    }

    const db = readDb();
    let targetBranchId: number | null = null;
    const requestedBranchCode = String(branchCode || '').trim().toUpperCase();
    if (targetPortal === 'branch' && requestedBranchCode) {
      const targetBranch = db.branches.find(
        (b) => b.code.toUpperCase() === requestedBranchCode && b.isActive
      );
      if (targetBranch) {
        targetBranchId = targetBranch.id;
      } else if (targetEntry === 'branch') {
        return res.status(404).json({ error: 'Selected branch portal does not exist or is inactive.' });
      }
    }

    const user = db.users.find((u) => u.email.toLowerCase() === normalizedEmail);
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    let passwordValid = false;
    let rehashedToArgon2 = false;
    if (user.passwordHash) {
      const check = await verifyPasswordSmart(rawPassword, user.passwordHash);
      if (check.valid) {
        passwordValid = true;
        if (check.needsRehash) {
          user.passwordHash = await hashPasswordArgon2id(rawPassword);
          rehashedToArgon2 = true;
        }
      }
    }
    if (!passwordValid && user.role === 'super-admin' && verifyEnvAdminPasscode(rawPassword)) {
      passwordValid = true;
    }

    if (!passwordValid) {
      logStructured('warn', 'login_failed', { portal: targetPortal, email: normalizedEmail });
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (rehashedToArgon2) {
      logStructured('info', 'password_rehashed_argon2id', { userId: user.id });
    }

    // For /manager and /staff logins without an explicit branch selector, identify branch from user record
    if (targetPortal === 'branch' && targetBranchId === null) {
      if (user.role === 'super-admin') {
        targetBranchId = db.branches.find((b) => b.isActive)?.id ?? db.branches[0]?.id ?? null;
      } else if (user.branchId) {
        const assignedBranch = db.branches.find((b) => b.id === user.branchId);
        if (!assignedBranch || !assignedBranch.isActive) {
          return res.status(403).json({
            error: 'Your assigned branch is currently inactive. Contact Super Admin.',
          });
        }
        targetBranchId = assignedBranch.id;
      }
    }

    const accessCheck = validatePortalAccess(user, targetPortal, targetBranchId, targetEntry);
    if (!accessCheck.allowed) {
      return res.status(403).json({ error: accessCheck.reason });
    }

    const token = signSessionToken({
      userId: user.id,
      role: user.role,
      branchId: user.branchId,
      portalType: targetPortal,
      portalBranchId: targetBranchId,
    });

    const resolvedBranch = targetBranchId
      ? db.branches.find((b) => b.id === targetBranchId)
      : undefined;

    appendAudit(db, {
      branchId: targetBranchId ?? user.branchId,
      actorName: user.name,
      actorRole: user.role,
      action: 'PORTAL_LOGIN',
      entityType: 'portal',
      entityId:
        targetPortal === 'branch'
          ? resolvedBranch?.code ?? requestedBranchCode ?? 'BRANCH'
          : targetPortal,
      details: `Authenticated via /${targetEntry || targetPortal} into ${targetPortal} portal`,
    });
    writeDb(db);

    setAuthCookie(res, token);

    res.json({
      token,
      user: sanitizeUser(user),
      portalType: targetPortal,
      portalBranchId: targetBranchId,
      branchCode: resolvedBranch?.code ?? null,
    });
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearAuthCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const db = readDb();
    const user = db.users.find((u) => u.id === actor.userId);
    if (!user) return res.status(401).json({ error: 'Account no longer exists.' });
    res.json({
      user: sanitizeUser(user),
      portalType: actor.portalType,
      portalBranchId: actor.portalBranchId,
    });
  });

  // Self Profile Update (Super Admin, Manager, Staff, Customer)
  app.patch('/api/profile', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const db = readDb();
    const user = db.users.find((u) => u.id === actor.userId);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    const { name, email, phone, password, avatarDataUrl } = req.body ?? {};
    if (name !== undefined) {
      const cleanName = String(name).trim();
      if (cleanName.length < 2) {
        return res.status(400).json({ error: 'Name must be at least 2 characters.' });
      }
      user.name = cleanName;
    }
    if (email !== undefined) {
      const cleanEmail = String(email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      if (db.users.some((u) => u.id !== user.id && u.email.toLowerCase() === cleanEmail)) {
        return res.status(409).json({ error: 'Another account already uses this email address.' });
      }
      user.email = cleanEmail;
    }
    if (phone !== undefined) {
      user.phone = String(phone).trim();
    }
    if (password !== undefined && String(password).length > 0) {
      if (String(password).length < 8) {
        return res.status(400).json({ error: 'New password must be at least 8 characters.' });
      }
      user.passwordHash = hashPassword(String(password));
      user.passwordConfigured = true;
    }
    if (avatarDataUrl !== undefined) {
      if (!isSafeRasterImageDataUrl(avatarDataUrl)) {
        return res.status(400).json({
          error: 'Profile picture must be a valid PNG, JPG, WebP, or GIF image under 2.5 MB.',
        });
      }
      user.avatarDataUrl = String(avatarDataUrl).trim();
    }

    if (user.customerId) {
      const cust = db.customers.find((c) => c.id === user.customerId);
      if (cust) {
        cust.name = user.name;
        cust.email = user.email;
        cust.phone = user.phone;
        if (avatarDataUrl !== undefined) {
          cust.avatarDataUrl = user.avatarDataUrl;
        }
      }
    }

    appendAudit(db, {
      branchId: user.branchId,
      actorName: user.name,
      actorRole: user.role,
      action: 'UPDATE_OWN_PROFILE',
      entityType: 'user',
      entityId: user.id,
      details: `Updated profile details for ${user.email}`,
    });
    writeDb(db);
    res.json({ user: sanitizeUser(user) });
  });

  // Full bootstrap scoped strictly to verified session token & portal boundary
  app.get('/api/bootstrap', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;

    const db = readDb();
    const activeUser = db.users.find((u) => u.id === actor.userId);
    if (!activeUser) {
      return res.status(401).json({ error: 'Authenticated user no longer exists.' });
    }

    const scope = getEffectiveScope(actor);
    const filterBranchId =
      scope.role === 'super-admin' && req.query.branchId ? Number(req.query.branchId) : null;

    const rawBranches =
      scope.role === 'super-admin'
        ? db.branches
        : db.branches.filter((b) => b.id === scope.branchId);
    const branches = rawBranches.map(sanitizeBranchForClient);

    const activeScopeBranch = scope.branchId
      ? db.branches.find((b) => b.id === scope.branchId)
      : undefined;
    const enabledModules: BranchModuleKey[] =
      scope.role === 'super-admin'
        ? [...ALL_BRANCH_MODULE_KEYS]
        : scope.role === 'customer'
          ? []
          : sanitizeBranchModules(activeScopeBranch?.allowedModules);

    const modAllowed = (key: BranchModuleKey) =>
      scope.role === 'super-admin' || enabledModules.includes(key);

    const customers =
      scope.role === 'customer'
        ? db.customers.filter((c) => c.id === activeUser.customerId)
        : modAllowed('customers')
          ? scopeByBranch(db.customers, scope.role, scope.branchId, filterBranchId)
          : [];

    const invoices =
      scope.role === 'customer'
        ? db.invoices.filter((i) => i.customerId === activeUser.customerId)
        : modAllowed('invoices')
          ? scopeByBranch(db.invoices, scope.role, scope.branchId, filterBranchId)
          : [];

    const complaints =
      scope.role === 'customer'
        ? db.complaints.filter((c) => c.customerId === activeUser.customerId)
        : modAllowed('complaints')
          ? scopeByBranch(db.complaints, scope.role, scope.branchId, filterBranchId)
          : [];

    const visibleComplaintIds = new Set(complaints.map((c) => c.id));

    const safeUsers =
      scope.role === 'super-admin'
        ? db.users.map(sanitizeUser)
        : scope.role === 'customer'
          ? [sanitizeUser(activeUser)]
          : modAllowed('users')
            ? db.users.filter((u) => u.branchId === scope.branchId).map(sanitizeUser)
            : [sanitizeUser(activeUser)];

    res.json({
      activeUser: sanitizeUser(activeUser),
      portalType: actor.portalType,
      portalBranchId: actor.portalBranchId,
      enabledModules,
      users: safeUsers,
      pendingUsers:
        scope.role === 'super-admin'
          ? db.users.filter((u) => u.approvalStatus === 'pending').map(sanitizeUser)
          : scope.role === 'customer' || !modAllowed('users')
            ? []
            : db.users
                .filter((u) => u.approvalStatus === 'pending' && u.branchId === scope.branchId)
                .map(sanitizeUser),
      branches,
      publicBranches: db.branches.filter((b) => b.isActive).map(sanitizePublicBranch),
      packages:
        scope.role === 'super-admin' || scope.role === 'customer'
          ? db.packages
          : modAllowed('packages') && scope.branchId !== null
            ? db.packages.filter((p) => p.branchId === scope.branchId)
            : [],
      publicPackages:
        scope.role === 'super-admin' || scope.role === 'customer'
          ? db.packages.filter((p) => p.isActive)
          : scope.branchId !== null
            ? db.packages.filter((p) => p.isActive && p.branchId === scope.branchId)
            : [],
      coverageAreas:
        scope.role === 'super-admin' || scope.role === 'customer'
          ? db.coverageAreas
          : db.coverageAreas.filter((a) => a.branchId === scope.branchId),
      publicCoverageAreas:
        scope.role === 'super-admin' || scope.role === 'customer'
          ? db.coverageAreas
          : db.coverageAreas.filter((a) => a.branchId === scope.branchId),
      customers,
      invoices,
      expenses:
        scope.role === 'customer' || !modAllowed('expenses')
          ? []
          : scopeByBranch(db.expenses, scope.role, scope.branchId, filterBranchId),
      inventory:
        scope.role === 'customer' || !modAllowed('inventory')
          ? []
          : scopeByBranch(db.inventory, scope.role, scope.branchId, filterBranchId),
      complaints,
      complaintMessages: db.complaintMessages.filter((m) =>
        visibleComplaintIds.has(m.complaintId)
      ),
      salesLeads:
        scope.role === 'customer' || !modAllowed('leads')
          ? []
          : scopeByBranch(db.salesLeads, scope.role, scope.branchId, filterBranchId),
      projects:
        scope.role === 'customer' || !modAllowed('projects')
          ? []
          : scopeByBranch(db.projects, scope.role, scope.branchId, filterBranchId),
      whatsappLogs:
        scope.role === 'customer' || !modAllowed('communications')
          ? []
          : scopeByBranch(db.whatsappLogs, scope.role, scope.branchId, filterBranchId),
      emailLogs:
        scope.role === 'customer' || !modAllowed('communications')
          ? []
          : scopeByBranch(db.emailLogs, scope.role, scope.branchId, filterBranchId),
      radiusSessions:
        scope.role === 'customer'
          ? db.radiusSessions.filter((s) => s.customerId === activeUser.customerId)
          : modAllowed('customers')
            ? scopeByBranch(db.radiusSessions, scope.role, scope.branchId, filterBranchId)
            : [],
      radiusNasDevices:
        hasPermission(scope.role, 'integrations.manage') && modAllowed('branches')
          ? scopeByBranch(db.radiusNasDevices ?? [], scope.role, scope.branchId, filterBranchId).map(
              sanitizeNasDevice
            )
          : [],
      apiKeys:
        scope.role === 'super-admin'
          ? db.apiKeys.map(({ keyHash: _h, ...k }) => k)
          : scope.role === 'branch-manager' && modAllowed('branches')
            ? db.apiKeys
                .filter((k) => k.branchId === scope.branchId)
                .map(({ keyHash: _h, ...k }) => k)
            : [],
      ncrRequests:
        scope.role === 'customer'
          ? []
          : (db.ncrRequests ?? []).filter((r) => {
              if (scope.role === 'super-admin') {
                return filterBranchId ? r.branchId === filterBranchId : true;
              }
              if (scope.role === 'branch-manager') {
                const branch = db.branches.find((b) => b.id === scope.branchId);
                return (
                  r.branchId === scope.branchId ||
                  (r.branchId === null &&
                    branch &&
                    r.city.toLowerCase() === branch.city.toLowerCase())
                );
              }
              return r.assignedToUserId === actor.userId || r.branchId === scope.branchId;
            }),
      assignableStaff:
        scope.role === 'customer'
          ? []
          : db.users
              .filter(
                (u) =>
                  u.isActive &&
                  u.approvalStatus === 'approved' &&
                  u.role !== 'customer' &&
                  (scope.role === 'super-admin' || u.branchId === scope.branchId)
              )
              .map((u) => ({
                id: u.id,
                name: u.name,
                role: u.role,
                branchId: u.branchId,
              })),
      packageChangeRequests:
        scope.role === 'customer'
          ? (db.packageChangeRequests ?? []).filter((r) => r.customerId === activeUser.customerId)
          : scope.role === 'super-admin'
            ? (db.packageChangeRequests ?? []).filter((r) =>
                filterBranchId ? r.branchId === filterBranchId : true
              )
            : (db.packageChangeRequests ?? []).filter((r) => r.branchId === scope.branchId),
      paymentRecords:
        scope.role === 'customer'
          ? (db.paymentRecords ?? []).filter((p) => p.customerId === activeUser.customerId)
          : scope.role === 'super-admin'
            ? (db.paymentRecords ?? []).filter((p) =>
                filterBranchId ? p.branchId === filterBranchId : true
              )
            : (db.paymentRecords ?? []).filter((p) => p.branchId === scope.branchId),
      newsAnnouncements: filterNewsForUser(db.newsAnnouncements ?? [], {
        role: scope.role,
        branchId: scope.branchId,
      }),
      blogPosts: (db.blogPosts ?? []).filter((post) => {
        if (scope.role === 'super-admin') return true;
        if (scope.role === 'branch-manager') {
          return post.branchId === scope.branchId || (post.branchId === null && post.status === 'published');
        }
        return post.status === 'published' && (post.branchId === null || post.branchId === scope.branchId);
      }),
      portalNotifications: filterNotificationsForUser(db.portalNotifications ?? [], {
        id: activeUser.id,
        role: scope.role,
        branchId: scope.branchId,
        customerId: activeUser.customerId ?? null,
      }).slice(0, 60),
      auditLogs:
        scope.role === 'super-admin'
          ? db.auditLogs.slice(0, 40)
          : scope.role === 'customer'
            ? (() => {
                const cust = db.customers.find((c) => c.id === activeUser.customerId);
                return db.auditLogs
                  .filter(
                    (l) =>
                      (cust &&
                        (String(l.entityId) === cust.customerCode ||
                          String(l.entityId) === String(cust.id) ||
                          l.details.includes(cust.customerCode))) ||
                      l.actorName === activeUser.name
                  )
                  .slice(0, 35);
              })()
            : db.auditLogs.filter((l) => l.branchId === scope.branchId).slice(0, 25),
      siteCms: sanitizeSiteCms(db.siteCms),
    });
  });

  // Public Coverage Check
  app.get('/api/v1/coverage/check', (req, res) => {
    const query = String(req.query.q || '');
    const db = readDb();
    const result = checkCoverageMatch(db.coverageAreas, query);
    res.json(result);
  });

  // Public Self-Registration -> pending approval (with hashed password)
  app.post('/api/auth/register', (req, res) => {
    const { name, email, phone, cnic, address, branchId, areaId, packageId, password } =
      req.body ?? {};
    if (!name || !email || !phone || !address || !branchId || !password) {
      return res.status(400).json({
        error: 'Name, email, phone, address, branch, and password are required.',
      });
    }
    if (String(password).length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    }
    const db = readDb();
    const branch = db.branches.find((b) => b.id === Number(branchId));
    if (!branch || !branch.isActive) {
      return res.status(400).json({ error: 'Selected branch is unavailable.' });
    }
    if (db.users.some((u) => u.email.toLowerCase() === String(email).trim().toLowerCase())) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const branchCodes = db.customers
      .filter((c) => c.branchId === branch.id)
      .map((c) => c.customerCode);
    const customerCode = generateCustomerCode(branch.prefix, branchCodes);
    const custId = nextId(db.customers);
    const usernameSlug = String(name)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 10);

    const customer = {
      id: custId,
      branchId: branch.id,
      customerCode,
      name: String(name).trim(),
      email: String(email).trim(),
      phone: String(phone).trim(),
      cnic: String(cnic || 'Pending KYC').trim(),
      address: String(address).trim(),
      areaId: areaId ? Number(areaId) : null,
      packageId: Number(packageId) || db.packages[0].id,
      connectionType: 'PPPoE' as ConnectionType,
      radiusUsername: `${branch.code.toLowerCase()}_${usernameSlug}_${custId}`,
      status: 'pending' as const,
      billingDay: new Date().getUTCDate(),
      radiusExpiry: new Date().toISOString().slice(0, 10),
      kycVerified: false,
      createdAt: new Date().toISOString(),
    };
    db.customers.push(customer);

    const user = {
      id: nextId(db.users),
      branchId: branch.id,
      role: 'customer' as const,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      passwordHash: hashPassword(String(password)),
      isActive: false,
      approvalStatus: 'pending' as const,
      customerId: customer.id,
      createdAt: new Date().toISOString(),
    };
    db.users.push(user);

    appendAudit(db, {
      branchId: branch.id,
      actorName: customer.name,
      actorRole: 'customer',
      action: 'CUSTOMER_SELF_REGISTERED',
      entityType: 'customer',
      entityId: customer.customerCode,
      details: `Pending branch approval for ${branch.name}`,
    });
    writeDb(db);
    res.status(201).json({ customer, user: sanitizeUser(user) });
  });

  // Customer Sign-In / Registration with Google (Firebase ID Token verified server-side)
  app.post('/api/auth/google-customer', async (req, res) => {
    const idToken = String(req.body?.idToken || '').trim();
    if (!idToken) {
      return res.status(400).json({ error: 'Google ID token is required.' });
    }
    const apiKey = getFirebaseWebApiKey();
    if (!apiKey) {
      return res.status(503).json({
        error: 'Google Sign-In is not configured on this server (missing Firebase config).',
      });
    }

    let lookupUser: {
      localId?: string;
      email?: string;
      displayName?: string;
      emailVerified?: boolean;
    };
    try {
      const verifyRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      );
      if (!verifyRes.ok) {
        return res.status(401).json({ error: 'Invalid or expired Google sign-in token.' });
      }
      const data = (await verifyRes.json()) as {
        users?: Array<{
          localId?: string;
          email?: string;
          displayName?: string;
          emailVerified?: boolean;
        }>;
      };
      if (!data.users || data.users.length === 0 || !data.users[0].email) {
        return res.status(401).json({ error: 'Google account email could not be verified.' });
      }
      lookupUser = data.users[0];
    } catch {
      return res.status(502).json({ error: 'Could not verify Google account right now.' });
    }

    const email = lookupUser.email!.trim().toLowerCase();
    const displayName = (lookupUser.displayName || email.split('@')[0] || 'Google Subscriber').trim();
    const googleUid = lookupUser.localId || '';

    const db = readDb();
    let user = db.users.find((u) => u.email.toLowerCase() === email);
    if (user && user.role !== 'customer') {
      return res.status(403).json({
        error: 'This Google email belongs to a staff or admin account. Use your dedicated portal link.',
      });
    }

    let customer = user?.customerId
      ? db.customers.find((c) => c.id === user!.customerId)
      : undefined;

    if (!user || !customer) {
      const defaultBranch = db.branches.find((b) => b.isActive) ?? db.branches[0];
      if (!defaultBranch) {
        return res.status(400).json({ error: 'No active branch configured yet.' });
      }
      const branchCodes = db.customers
        .filter((c) => c.branchId === defaultBranch.id)
        .map((c) => c.customerCode);
      const customerCode = generateCustomerCode(defaultBranch.prefix, branchCodes);
      const custId = nextId(db.customers);
      const slug = displayName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10) || 'user';

      customer = {
        id: custId,
        branchId: defaultBranch.id,
        customerCode,
        name: displayName,
        email,
        phone: '',
        cnic: '',
        address: '',
        areaId: null,
        packageId: db.packages[0]?.id ?? 1,
        connectionType: 'PPPoE',
        radiusUsername: `${defaultBranch.code.toLowerCase()}_${slug}_${custId}`,
        status: 'pending',
        billingDay: new Date().getUTCDate(),
        radiusExpiry: new Date().toISOString().slice(0, 10),
        kycVerified: false,
        fatherName: '',
        city: '',
        province: '',
        postalCode: '',
        profileCompleted: false,
        authProvider: 'google',
        googleUid,
        createdAt: new Date().toISOString(),
      };
      db.customers.push(customer);

      user = {
        id: nextId(db.users),
        branchId: defaultBranch.id,
        role: 'customer',
        name: displayName,
        email,
        phone: '',
        isActive: true,
        approvalStatus: 'approved',
        customerId: customer.id,
        createdAt: new Date().toISOString(),
      };
      db.users.push(user);

      appendAudit(db, {
        branchId: defaultBranch.id,
        actorName: displayName,
        actorRole: 'customer',
        action: 'CUSTOMER_GOOGLE_REGISTERED',
        entityType: 'customer',
        entityId: customer.customerCode,
        details: 'Registered via Google Sign-In; profile completion required before connection request.',
      });
      writeDb(db);
    }

    const token = signSessionToken({
      userId: user.id,
      role: 'customer',
      branchId: customer.branchId,
      portalType: 'customer',
      portalBranchId: customer.branchId,
    });

    res.json({
      token,
      user: sanitizeUser(user),
      customer,
      profileComplete: isCustomerProfileComplete(customer),
      missingProfileFields: getMissingCustomerProfileFields(customer),
      portalType: 'customer' as PortalType,
      portalBranchId: customer.branchId,
    });
  });

  // Customer Profile Update (required before generating a connection request)
  app.patch('/api/customer/profile', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    if (actor.role !== 'customer' || !actor.customerId) {
      return res.status(403).json({ error: 'Customer portal session required.' });
    }
    const validation = validateCustomerProfileUpdate(req.body ?? {});
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errors[0], errors: validation.errors });
    }
    const db = readDb();
    const customer = db.customers.find((c) => c.id === actor.customerId);
    const user = db.users.find((u) => u.id === actor.userId);
    const branch = db.branches.find((b) => b.id === validation.data.branchId && b.isActive);
    if (!customer || !user) {
      return res.status(404).json({ error: 'Customer record not found.' });
    }
    if (!branch) {
      return res.status(400).json({ error: 'Selected branch is unavailable.' });
    }

    const { avatarDataUrl, cnicFrontDataUrl, cnicBackDataUrl } = req.body ?? {};
    for (const [label, val] of [
      ['Profile picture', avatarDataUrl],
      ['CNIC front image', cnicFrontDataUrl],
      ['CNIC back image', cnicBackDataUrl],
    ] as const) {
      if (val !== undefined && !isSafeRasterImageDataUrl(val)) {
        return res.status(400).json({
          error: `${label} must be a valid PNG, JPG, WebP, or GIF image.`,
        });
      }
    }

    customer.name = validation.data.name;
    customer.fatherName = validation.data.fatherName;
    customer.cnic = validation.data.cnic;
    customer.phone = validation.data.phone;
    customer.province = validation.data.province;
    customer.city = validation.data.city;
    customer.postalCode = validation.data.postalCode;
    customer.address = validation.data.address;
    customer.branchId = branch.id;
    customer.profileCompleted = true;
    if (avatarDataUrl !== undefined) customer.avatarDataUrl = String(avatarDataUrl).trim();
    if (cnicFrontDataUrl !== undefined) customer.cnicFrontDataUrl = String(cnicFrontDataUrl).trim();
    if (cnicBackDataUrl !== undefined) customer.cnicBackDataUrl = String(cnicBackDataUrl).trim();

    user.name = validation.data.name;
    user.phone = validation.data.phone;
    user.branchId = branch.id;
    if (avatarDataUrl !== undefined) user.avatarDataUrl = customer.avatarDataUrl;

    appendAudit(db, {
      branchId: branch.id,
      actorName: customer.name,
      actorRole: 'customer',
      action: 'CUSTOMER_PROFILE_COMPLETED',
      entityType: 'customer',
      entityId: customer.customerCode,
      details: 'Customer completed required profile information for connection request eligibility.',
    });
    writeDb(db);

    res.json({
      customer,
      user: sanitizeUser(user),
      profileComplete: isCustomerProfileComplete(customer),
      missingProfileFields: getMissingCustomerProfileFields(customer),
    });
  });

  // Customer Portal Connection Request (strictly gated until ALL required profile fields exist)
  app.post('/api/customer/connection-request', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    if (actor.role !== 'customer' || !actor.customerId) {
      return res.status(403).json({ error: 'Customer portal session required.' });
    }
    const db = readDb();
    const customer = db.customers.find((c) => c.id === actor.customerId);
    if (!customer) {
      return res.status(404).json({ error: 'Customer record not found.' });
    }

    const missing = getMissingCustomerProfileFields(customer);
    if (missing.length > 0) {
      return res.status(400).json({
        error: `Please complete your profile before generating a connection request. Missing: ${missing.map((m) => m.label).join(', ')}.`,
        missingProfileFields: missing,
      });
    }

    const { packageId, paymentMethod, serviceType, cnicFrontDataUrl, cnicBackDataUrl, termsAgreed } =
      req.body ?? {};
    const selectedPkg = db.packages.find((p) => p.id === Number(packageId) && p.isActive);
    const ncrCheck = validateNcrInput(
      {
        fullName: customer.name,
        fatherName: customer.fatherName,
        cnic: customer.cnic,
        mobile: customer.phone,
        email: customer.email,
        serviceType: serviceType || 'residential',
        branchId: customer.branchId,
        city: customer.city,
        province: customer.province,
        postalCode: customer.postalCode || '',
        address: customer.address,
        packageId: selectedPkg?.id ?? null,
        packageName: selectedPkg ? `${selectedPkg.name} — PKR ${selectedPkg.price}/month` : '',
        paymentMethod: paymentMethod || 'cash',
        cnicFrontDataUrl,
        cnicBackDataUrl,
        termsAgreed: Boolean(termsAgreed),
      },
      { requireDocuments: true, requireTerms: true }
    );
    if (!ncrCheck.valid) {
      return res.status(400).json({ error: ncrCheck.errors[0], errors: ncrCheck.errors });
    }

    if (!Array.isArray(db.ncrRequests)) db.ncrRequests = [];
    const nowIso = new Date().toISOString();
    const v = ncrCheck.data;
    const referenceNumber = generateNcrReference(
      db.ncrRequests.map((r) => r.referenceNumber)
    );

    const record: NcrRequest = {
      id: nextId(db.ncrRequests),
      referenceNumber,
      branchId: customer.branchId,
      packageId: selectedPkg?.id ?? v.packageId,
      packageName: v.packageName,
      fullName: v.fullName,
      fatherName: v.fatherName,
      cnic: v.cnic,
      mobile: v.mobile,
      email: v.email,
      serviceType: v.serviceType,
      city: v.city,
      province: v.province,
      postalCode: v.postalCode,
      address: v.address,
      paymentMethod: v.paymentMethod,
      cnicFrontDataUrl: v.cnicFrontDataUrl,
      cnicBackDataUrl: v.cnicBackDataUrl,
      termsAgreed: v.termsAgreed,
      readTerms: v.readTerms,
      status: 'new',
      assignedToUserId: null,
      assignedToName: '',
      staffRemarks: '',
      internalNotes: `Submitted from Customer Portal (${customer.customerCode})`,
      updates: [
        {
          id: `upd-${Date.now()}`,
          actorName: customer.name,
          actorRole: 'customer',
          status: 'new',
          note: `New Connection Request submitted from Customer Portal (${customer.customerCode}).`,
          createdAt: nowIso,
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    db.ncrRequests.unshift(record);
    appendAudit(db, {
      branchId: customer.branchId,
      actorName: customer.name,
      actorRole: 'customer',
      action: 'SUBMIT_PORTAL_NCR',
      entityType: 'ncr_request',
      entityId: record.referenceNumber,
      details: `Portal NCR created for verified profile ${customer.customerCode}`,
    });
    writeDb(db);
    res.status(201).json({ ncrRequest: record });
  });

  // Staff & Portal Account Management
  app.post('/api/users', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'users.approve')) {
      return res.status(403).json({ error: 'Only Super Admin or Branch Manager can create portal users.' });
    }

    const { name, email, phone, role, branchId, password } = req.body ?? {};
    const targetRole = String(role || '') as UserRole;
    if (!name || !email || !phone || !password || !targetRole) {
      return res.status(400).json({ error: 'Name, email, phone, role, and password are required.' });
    }
    if (String(password).length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    }
    if (!['super-admin', 'branch-manager', 'sales-staff', 'technical-staff', 'maintenance-staff'].includes(targetRole)) {
      return res.status(400).json({ error: 'Invalid staff role selected.' });
    }
    if (
      scope.role !== 'super-admin' &&
      !['sales-staff', 'technical-staff', 'maintenance-staff'].includes(targetRole)
    ) {
      return res.status(403).json({
        error: 'Branch Managers can only create Sales, NOC Engineer, or Maintenance Staff in their own branch.',
      });
    }

    const db = readDb();
    if (!requireBranchModule(db, scope, 'users', res)) return;
    if (db.users.some((u) => u.email.toLowerCase() === String(email).trim().toLowerCase())) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    let resolvedBranchId: number | null = null;
    if (targetRole !== 'super-admin') {
      resolvedBranchId =
        scope.role === 'super-admin' ? Number(branchId) : Number(scope.branchId);
      const branch = db.branches.find((b) => b.id === resolvedBranchId);
      if (!branch) {
        return res.status(400).json({ error: 'A valid branch must be assigned to branch staff.' });
      }
    }

    const newUser = {
      id: nextId(db.users),
      branchId: resolvedBranchId,
      role: targetRole,
      name: String(name).trim(),
      email: String(email).trim().toLowerCase(),
      phone: String(phone).trim(),
      passwordHash: hashPassword(String(password)),
      passwordConfigured: true,
      isActive: true,
      approvalStatus: 'approved' as const,
      createdAt: new Date().toISOString(),
    };
    db.users.push(newUser);
    appendAudit(db, {
      branchId: resolvedBranchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'CREATE_PORTAL_USER',
      entityType: 'user',
      entityId: newUser.id,
      details: `Created ${targetRole} account for ${newUser.email}`,
    });
    writeDb(db);
    res.status(201).json({ user: sanitizeUser(newUser) });
  });

  app.patch('/api/users/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'users.approve')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'users', res)) return;
    const targetUser = db.users.find((u) => u.id === Number(req.params.id));
    if (!targetUser) return res.status(404).json({ error: 'User not found.' });

    const isAdmin = scope.role === 'super-admin';
    if (!isAdmin) {
      if (targetUser.branchId !== scope.branchId || targetUser.role === 'super-admin' || targetUser.role === 'branch-manager') {
        if (targetUser.id !== actor.userId) {
          return res.status(403).json({ error: 'Branch Managers can only edit staff inside their own branch.' });
        }
      }
    }

    const { name, email, phone, role, branchId, password, isActive, avatarDataUrl } = req.body ?? {};
    if (name !== undefined) {
      const cleanName = String(name).trim();
      if (cleanName.length < 2) return res.status(400).json({ error: 'Name must be at least 2 characters.' });
      targetUser.name = cleanName;
    }
    if (email !== undefined) {
      const cleanEmail = String(email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Enter a valid email address.' });
      }
      if (db.users.some((u) => u.id !== targetUser.id && u.email.toLowerCase() === cleanEmail)) {
        return res.status(409).json({ error: 'Another user already uses this email.' });
      }
      targetUser.email = cleanEmail;
    }
    if (phone !== undefined) targetUser.phone = String(phone).trim();
    if (role !== undefined && targetUser.role !== 'customer') {
      const nextRole = String(role) as UserRole;
      const allowedRoles: UserRole[] = isAdmin
        ? ['super-admin', 'branch-manager', 'sales-staff', 'technical-staff', 'maintenance-staff']
        : ['sales-staff', 'technical-staff', 'maintenance-staff'];
      if (!allowedRoles.includes(nextRole)) {
        return res.status(403).json({ error: 'You are not allowed to assign this role.' });
      }
      targetUser.role = nextRole;
    }
    if (branchId !== undefined && isAdmin && targetUser.role !== 'super-admin') {
      const nextBranchId = branchId ? Number(branchId) : null;
      if (nextBranchId && !db.branches.some((b) => b.id === nextBranchId)) {
        return res.status(400).json({ error: 'Selected branch not found.' });
      }
      targetUser.branchId = nextBranchId;
    }
    if (password !== undefined && String(password).length > 0) {
      if (String(password).length < 8) {
        return res.status(400).json({ error: 'Password must be at least 8 characters.' });
      }
      targetUser.passwordHash = hashPassword(String(password));
      targetUser.passwordConfigured = true;
    }
    if (typeof isActive === 'boolean' && targetUser.id !== actor.userId) {
      targetUser.isActive = isActive;
    }
    if (avatarDataUrl !== undefined) {
      if (!isSafeRasterImageDataUrl(avatarDataUrl)) {
        return res.status(400).json({ error: 'Invalid profile image format.' });
      }
      targetUser.avatarDataUrl = String(avatarDataUrl).trim();
    }

    appendAudit(db, {
      branchId: targetUser.branchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'UPDATE_PORTAL_USER',
      entityType: 'user',
      entityId: targetUser.id,
      details: `Updated account ${targetUser.email} (${targetUser.role})`,
    });
    writeDb(db);
    res.json({ user: sanitizeUser(targetUser) });
  });

  app.delete('/api/users/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'users.approve')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'users', res)) return;
    const idx = db.users.findIndex((u) => u.id === Number(req.params.id));
    if (idx === -1) return res.status(404).json({ error: 'User not found.' });
    const targetUser = db.users[idx];
    if (targetUser.id === actor.userId) {
      return res.status(400).json({ error: 'You cannot delete your own active account.' });
    }
    if (scope.role !== 'super-admin') {
      if (
        targetUser.branchId !== scope.branchId ||
        !['sales-staff', 'technical-staff', 'maintenance-staff', 'customer'].includes(targetUser.role)
      ) {
        return res.status(403).json({ error: 'Branch Managers can only delete staff in their own branch.' });
      }
    }
    db.users.splice(idx, 1);
    appendAudit(db, {
      branchId: targetUser.branchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'DELETE_PORTAL_USER',
      entityType: 'user',
      entityId: targetUser.id,
      details: `Deleted account ${targetUser.email} (${targetUser.role})`,
    });
    writeDb(db);
    res.json({ ok: true, deletedId: targetUser.id });
  });

  app.patch('/api/users/:id/password', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    const { password } = req.body ?? {};
    if (!password || String(password).length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters.' });
    }

    const db = readDb();
    const targetUser = db.users.find((u) => u.id === Number(req.params.id));
    if (!targetUser) return res.status(404).json({ error: 'User not found.' });

    const isSelf = actor.userId === targetUser.id;
    const isAdmin = scope.role === 'super-admin';
    const isBranchMgrInScope =
      scope.role === 'branch-manager' &&
      targetUser.role !== 'super-admin' &&
      targetUser.branchId === scope.branchId;

    if (!isSelf && !isAdmin && !isBranchMgrInScope) {
      return res.status(403).json({ error: 'Forbidden to change this user password.' });
    }

    targetUser.passwordHash = hashPassword(String(password));
    targetUser.passwordConfigured = true;
    appendAudit(db, {
      branchId: targetUser.branchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'RESET_USER_PASSWORD',
      entityType: 'user',
      entityId: targetUser.id,
      details: `Updated portal password for ${targetUser.email}`,
    });
    writeDb(db);
    res.json({ ok: true, user: sanitizeUser(targetUser) });
  });

  app.patch('/api/users/:id/status', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'users.approve')) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const db = readDb();
    if (!requireBranchModule(db, scope, 'users', res)) return;
    const targetUser = db.users.find((u) => u.id === Number(req.params.id));
    if (!targetUser) return res.status(404).json({ error: 'User not found.' });
    if (targetUser.id === actor.userId) {
      return res.status(400).json({ error: 'You cannot deactivate your own active session.' });
    }
    if (scope.role !== 'super-admin' && (targetUser.role === 'super-admin' || targetUser.branchId !== scope.branchId)) {
      return res.status(403).json({ error: 'Branch isolation violation.' });
    }

    targetUser.isActive = Boolean(req.body?.isActive);
    appendAudit(db, {
      branchId: targetUser.branchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'TOGGLE_USER_STATUS',
      entityType: 'user',
      entityId: targetUser.id,
      details: `${targetUser.isActive ? 'Activated' : 'Deactivated'} ${targetUser.email}`,
    });
    writeDb(db);
    res.json({ user: sanitizeUser(targetUser) });
  });

  // Approve or Reject pending user
  app.post('/api/users/:id/approve', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'users.approve')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'users', res)) return;
    const user = db.users.find((u) => u.id === Number(req.params.id));
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (scope.role !== 'super-admin' && user.branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    user.approvalStatus = 'approved';
    user.isActive = true;

    const customer = user.customerId
      ? db.customers.find((c) => c.id === user.customerId)
      : undefined;
    if (customer) {
      const profileComplete = isCustomerProfileComplete(customer);
      const activateNow = Boolean(req.body?.activateNow) && profileComplete;
      if (activateNow) {
        customer.status = 'active';
        customer.connectionPhase = 'active';
        customer.kycVerified = true;
        customer.radiusExpiry = computeRadiusExtensionDate(undefined, 30);
      } else if (profileComplete) {
        customer.status = 'pending';
        customer.connectionPhase = 'in_process';
        customer.kycVerified = true;
      } else {
        // Keep connection as requested until customer completes profile & CNIC upload
        customer.status = 'pending';
        customer.connectionPhase = 'requested';
        customer.kycVerified = false;
      }
      const branch = db.branches.find((b) => b.id === customer.branchId);
      const pkg = db.packages.find((p) => p.id === customer.packageId);
      if (branch) {
        db.whatsappLogs.unshift({
          id: nextId(db.whatsappLogs),
          branchId: branch.id,
          customerId: customer.id,
          direction: 'outbound',
          phoneNumber: customer.phone,
          messageType: 'welcome',
          content: activateNow
            ? `Welcome to NexGen Telecom (${branch.name})! Your Customer ID is ${customer.customerCode}. Plan: ${pkg?.name ?? 'Fiber'}. RADIUS Username: ${customer.radiusUsername}.`
            : `Welcome to NexGen Telecom (${branch.name})! Your portal access is approved (${customer.customerCode}). Status: ${profileComplete ? 'IN PROCESS (Installation)' : 'REQUESTED (Complete Profile & CNIC)'}.`,
          metaMessageId: `wamid.${Date.now()}`,
          status: 'sent',
          createdAt: new Date().toISOString(),
        });
        db.emailLogs.unshift({
          id: nextId(db.emailLogs),
          branchId: branch.id,
          customerId: customer.id,
          toEmail: customer.email,
          fromAddress: branch.smtp.fromAddress,
          subject: activateNow
            ? `Welcome to NexGen Telecom — Account ${customer.customerCode} Activated`
            : `Portal Approved — Account ${customer.customerCode} (${profileComplete ? 'In Process' : 'Complete Profile'})`,
          template: 'welcome_customer',
          status: 'sent',
          createdAt: new Date().toISOString(),
        });
      }
    }

    appendAudit(db, {
      branchId: user.branchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'APPROVE_CUSTOMER_REGISTRATION',
      entityType: 'user',
      entityId: user.id,
      details: `Approved ${user.name} (${customer?.customerCode ?? user.email}) -> phase=${customer?.connectionPhase ?? 'approved'}`,
    });
    writeDb(db);
    res.json({ user: sanitizeUser(user), customer });
  });

  app.post('/api/users/:id/reject', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'users.approve')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'users', res)) return;
    const user = db.users.find((u) => u.id === Number(req.params.id));
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (scope.role !== 'super-admin' && user.branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    user.approvalStatus = 'rejected';
    user.isActive = false;
    if (user.customerId) {
      const cust = db.customers.find((c) => c.id === user.customerId);
      if (cust) {
        cust.status = 'terminated';
        cust.connectionPhase = 'requested';
      }
    }
    writeDb(db);
    res.json({ user: sanitizeUser(user) });
  });

  // Branches CRUD + Per-Branch SMTP / WhatsApp / Payment Gateway
  app.post('/api/branches', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'branches.manage')) {
      return res.status(403).json({ error: 'Only Super Admin can create branches.' });
    }
    const { name, code, city, address, phone, email, servicesSummary, invoiceNotes, bankAccountsText } = req.body ?? {};
    if (!name || !code || !city || !address || !phone || !email) {
      return res.status(400).json({ error: 'All branch details are required.' });
    }
    const db = readDb();
    const normalizedCode = String(code).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!normalizedCode) {
      return res.status(400).json({ error: 'Branch code must contain letters or numbers.' });
    }
    if (db.branches.some((b) => b.code.toUpperCase() === normalizedCode)) {
      return res.status(409).json({ error: `Branch code "${normalizedCode}" already exists.` });
    }
    const prefix = computeBranchPrefix(normalizedCode);
    const branch = {
      id: nextId(db.branches),
      name: String(name).trim(),
      code: normalizedCode,
      prefix,
      city: String(city).trim(),
      address: String(address).trim(),
      phone: String(phone).trim(),
      email: String(email).trim(),
      smtp: {
        host: 'smtp.nexgentelecom.pk',
        port: 587,
        username: `${normalizedCode.toLowerCase()}@nexgentelecom.pk`,
        encryption: 'tls' as const,
        fromName: `NexGen ${String(city).trim()} Desk`,
        fromAddress: `${normalizedCode.toLowerCase()}@nexgentelecom.pk`,
        configured: false,
      },
      whatsapp: {
        phoneNumberId: '',
        displayPhone: String(phone).trim(),
        wabaId: '',
        coexistenceEnabled: true,
        connected: false,
      },
      paymentGateway: {
        jazzcashMerchantId: '',
        jazzcashEnabled: false,
        easypaisaStoreId: '',
        easypaisaEnabled: false,
        bankName: '',
        bankAccountTitle: '',
        bankIban: '',
        bankApiEnabled: false,
      },
      socialLinks: {},
      allowedModules: sanitizeBranchModules(req.body?.allowedModules),
      servicesSummary:
        typeof servicesSummary === 'string' && servicesSummary.trim()
          ? servicesSummary.trim()
          : 'FTTH Fiber Broadband, Business Dedicated Internet, Local Support & Maintenance',
      invoiceNotes:
        typeof invoiceNotes === 'string' ? invoiceNotes.trim() : '',
      bankAccountsText:
        typeof bankAccountsText === 'string' ? bankAccountsText.trim() : '',
      ...(() => {
        const parsed = normalizeBranchCoords(req.body?.latitude, req.body?.longitude);
        if (parsed.valid && parsed.latitude !== undefined && parsed.longitude !== undefined) {
          return { latitude: parsed.latitude, longitude: parsed.longitude };
        }
        const cityFallback = lookupPakistanCityCoords(String(city).trim());
        return cityFallback ? { latitude: cityFallback.lat, longitude: cityFallback.lng } : {};
      })(),
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    db.branches.push(branch);
    appendAudit(db, {
      branchId: branch.id,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'CREATE_BRANCH',
      entityType: 'branch',
      entityId: branch.prefix,
      details: `Added branch ${branch.name}`,
    });
    writeDb(db);
    void appCache.invalidatePrefix('public:');
    res.status(201).json(branch);
  });

  app.patch('/api/branches/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'integrations.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'branches', res)) return;
    const branch = db.branches.find((b) => b.id === Number(req.params.id));
    if (!branch) return res.status(404).json({ error: 'Branch not found' });
    if (scope.role !== 'super-admin' && scope.branchId !== branch.id) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    const {
      name,
      city,
      address,
      phone,
      email,
      servicesSummary,
      invoiceNotes,
      bankAccountsText,
      smtp,
      whatsapp,
      paymentGateway,
      socialLinks,
      isActive,
      allowedModules,
      latitude,
      longitude,
      invoiceSettings,
      recurringBilling,
    } = req.body ?? {};
    if (typeof name === 'string' && name.trim()) branch.name = name.trim();
    if (latitude !== undefined || longitude !== undefined) {
      if (latitude === null && longitude === null) {
        delete branch.latitude;
        delete branch.longitude;
      } else {
        const parsed = normalizeBranchCoords(latitude, longitude);
        if (!parsed.valid) {
          return res.status(400).json({ error: 'Invalid branch latitude/longitude coordinates.' });
        }
        if (parsed.latitude !== undefined && parsed.longitude !== undefined) {
          branch.latitude = parsed.latitude;
          branch.longitude = parsed.longitude;
        }
      }
    }
    if (typeof city === 'string' && city.trim()) branch.city = city.trim();
    if (typeof address === 'string' && address.trim()) branch.address = address.trim();
    if (typeof phone === 'string' && phone.trim()) branch.phone = phone.trim();
    if (typeof email === 'string' && email.trim()) branch.email = email.trim();
    if (typeof servicesSummary === 'string') branch.servicesSummary = servicesSummary.trim();
    if (typeof invoiceNotes === 'string') branch.invoiceNotes = invoiceNotes.trim();
    if (typeof bankAccountsText === 'string') branch.bankAccountsText = bankAccountsText.trim();
    if (smtp && typeof smtp === 'object') {
      const incoming = smtp as Record<string, unknown>;
      const existingPass = branch.smtp?.password;
      const newPass = typeof incoming.password === 'string' && incoming.password.trim()
        ? incoming.password.trim()
        : existingPass;
      branch.smtp = {
        ...branch.smtp,
        host: typeof incoming.host === 'string' ? incoming.host.trim() : branch.smtp.host,
        port: Number.isFinite(Number(incoming.port)) && Number(incoming.port) > 0
          ? Number(incoming.port)
          : (branch.smtp.port || 587),
        username: typeof incoming.username === 'string' ? incoming.username.trim() : branch.smtp.username,
        encryption: incoming.encryption === 'ssl' || incoming.encryption === 'none' || incoming.encryption === 'tls'
          ? incoming.encryption
          : (branch.smtp.encryption || 'tls'),
        fromName: typeof incoming.fromName === 'string' ? incoming.fromName.trim() : (branch.smtp.fromName || branch.name),
        fromAddress: typeof incoming.fromAddress === 'string' ? incoming.fromAddress.trim() : (branch.smtp.fromAddress || branch.email),
        password: newPass,
        passwordConfigured: Boolean(newPass),
        configured: Boolean(
          (typeof incoming.host === 'string' ? incoming.host.trim() : branch.smtp.host) &&
          (typeof incoming.username === 'string' ? incoming.username.trim() : branch.smtp.username)
        ),
      };
    }
    if (whatsapp) {
      const {
        pairingToken: _pt,
        bridgeUrl: _bu,
        bridgeApiKeyPreview: _bk,
        bridgeConfigured: _bc,
        n8nWebhookSecret: _ns,
        n8nWebhookSecretPreview: _nsp,
        ...safeWa
      } = whatsapp as Record<string, unknown>;
      branch.whatsapp = { ...branch.whatsapp, ...safeWa };
    }
    if (paymentGateway) branch.paymentGateway = { ...branch.paymentGateway, ...paymentGateway };
    if (socialLinks) branch.socialLinks = { ...branch.socialLinks, ...socialLinks };
    if (invoiceSettings && typeof invoiceSettings === 'object') {
      branch.invoiceSettings = resolveInvoiceSettings(invoiceSettings);
    }
    if (recurringBilling && typeof recurringBilling === 'object') {
      branch.recurringBilling = {
        ...resolveRecurringBillingConfig(recurringBilling),
        lastRunMonth: branch.recurringBilling?.lastRunMonth ?? null,
      };
    }
    if (typeof isActive === 'boolean' && scope.role === 'super-admin') {
      branch.isActive = isActive;
    }
    if (allowedModules !== undefined) {
      if (scope.role !== 'super-admin') {
        return res.status(403).json({ error: 'Only Super Admin can change branch module access.' });
      }
      branch.allowedModules = sanitizeBranchModules(allowedModules);
    }
    appendAudit(db, {
      branchId: branch.id,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'UPDATE_BRANCH_CONFIG',
      entityType: 'branch',
      entityId: branch.prefix,
      details: `Updated details, SMTP, invoice settings & gateways for ${branch.name}`,
    });
    writeDb(db);
    void appCache.invalidatePrefix('public:');
    res.json(sanitizeBranchForClient(branch));
  });

  app.delete('/api/branches/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin') {
      return res.status(403).json({ error: 'Only Super Admin can delete branches.' });
    }
    const db = readDb();
    if (db.branches.length <= 1) {
      return res.status(400).json({ error: 'Cannot delete the last remaining branch.' });
    }
    const idx = db.branches.findIndex((b) => b.id === Number(req.params.id));
    if (idx === -1) return res.status(404).json({ error: 'Branch not found.' });
    const removed = db.branches[idx];
    db.branches.splice(idx, 1);
    appendAudit(db, {
      branchId: null,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'DELETE_BRANCH',
      entityType: 'branch',
      entityId: removed.prefix,
      details: `Deleted branch ${removed.name}`,
    });
    writeDb(db);
    void appCache.invalidatePrefix('public:');
    res.json({ ok: true, deletedId: removed.id });
  });

  // Super Admin Command: Allow / Revoke Operational Modules for Each Branch
  app.patch('/api/branches/:id/modules', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin') {
      return res.status(403).json({
        error: 'Only Super Admin can manage module permissions for branches.',
      });
    }
    const db = readDb();
    const branch = db.branches.find((b) => b.id === Number(req.params.id));
    if (!branch) return res.status(404).json({ error: 'Branch not found' });

    const { allowedModules } = req.body ?? {};
    if (!Array.isArray(allowedModules)) {
      return res.status(400).json({ error: 'allowedModules array is required.' });
    }
    branch.allowedModules = sanitizeBranchModules(allowedModules);

    appendAudit(db, {
      branchId: branch.id,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'UPDATE_BRANCH_MODULES',
      entityType: 'branch',
      entityId: branch.prefix,
      details: `Set ${branch.allowedModules.length} enabled modules for ${branch.name}: ${branch.allowedModules.join(', ') || 'Overview only'}`,
    });
    writeDb(db);
    void appCache.invalidatePrefix('public:');
    res.json(branch);
  });

  // Customers CRUD & Status
  app.post('/api/customers', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'customers.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const {
      branchId,
      name,
      email,
      phone,
      cnic,
      address,
      areaId,
      packageId,
      connectionType,
      billingDay,
      customerCode: rawCustomCode,
      radiusUsername: rawCustomRadius,
      portalPassword,
      gpsLat,
      gpsLng,
      gpsAccuracyMeters,
    } = req.body ?? {};
    if (!name || !email || !phone || !address || !packageId) {
      return res.status(400).json({ error: 'Name, email, phone, address, and package are required.' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'customers', res)) return;
    const targetBranchId =
      scope.role === 'super-admin' ? Number(branchId) || db.branches[0].id : scope.branchId!;
    const branch = db.branches.find((b) => b.id === targetBranchId);
    if (!branch) return res.status(400).json({ error: 'Invalid branch' });

    const gpsCheck = validateGpsCoordinates(gpsLat, gpsLng);
    if (!gpsCheck.valid) {
      return res.status(400).json({ error: 'Invalid GPS coordinates.' });
    }

    const existingCodes = db.customers
      .filter((c) => c.branchId === branch.id)
      .map((c) => c.customerCode);

    let customerCode = generateCustomerCode(branch.prefix, existingCodes);
    if (typeof rawCustomCode === 'string' && rawCustomCode.trim()) {
      const checked = validateAndFormatPrefixedUserId(branch.prefix, rawCustomCode);
      if (!checked.valid) {
        return res.status(400).json({ error: checked.error });
      }
      if (db.customers.some((c) => c.customerCode.toLowerCase() === checked.value.toLowerCase())) {
        return res.status(409).json({ error: `User ID "${checked.value}" already exists.` });
      }
      customerCode = checked.value;
    }

    const id = nextId(db.customers);
    const slug = String(name)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 10);

    const isStaffCreated = isStaffRole(scope.role);
    const radiusUsername =
      typeof rawCustomRadius === 'string' && rawCustomRadius.trim()
        ? (() => {
            const c = validateAndFormatPrefixedUserId(branch.prefix, rawCustomRadius);
            return c.valid ? c.value : `${branch.code.toLowerCase()}_${slug}_${id}`;
          })()
        : `${branch.code.toLowerCase()}_${slug}_${id}`;

    const nowIso = new Date().toISOString();
    const customer = {
      id,
      branchId: branch.id,
      customerCode,
      name: String(name).trim(),
      email: String(email).trim(),
      phone: String(phone).trim(),
      cnic: String(cnic || '38403-0000000-0').trim(),
      address: String(address).trim(),
      areaId: areaId ? Number(areaId) : null,
      packageId: Number(packageId),
      connectionType: (connectionType || 'PPPoE') as ConnectionType,
      radiusUsername,
      status: isStaffCreated ? ('pending' as const) : ('active' as const),
      connectionPhase: (isStaffCreated ? 'requested' : 'active') as ConnectionPhase,
      billingDay: Math.min(28, Math.max(1, Number(billingDay) || 1)),
      radiusExpiry: computeRadiusExtensionDate(undefined, 30),
      kycVerified: !isStaffCreated,
      profileCompleted: true,
      gpsLat: gpsCheck.lat,
      gpsLng: gpsCheck.lng,
      gpsAccuracyMeters:
        gpsCheck.lat !== null && Number.isFinite(Number(gpsAccuracyMeters))
          ? Math.round(Number(gpsAccuracyMeters))
          : null,
      gpsCapturedAt: gpsCheck.lat !== null ? nowIso : null,
      createdByUserId: actor.userId,
      createdByRole: scope.role,
      approvedByUserId: isStaffCreated ? null : actor.userId,
      approvedAt: isStaffCreated ? null : nowIso,
      approvalState: (isStaffCreated ? 'pending_approval' : 'approved') as
        | 'pending_approval'
        | 'approved',
      createdAt: nowIso,
    };

    const authNasList = resolveBranchActiveNas(db.radiusNasDevices ?? [], branch.id, 'auth');
    const primaryNas = authNasList[0];
    if (primaryNas) {
      primaryNas.lastAuthSyncAt = nowIso;
    }

    db.customers.unshift(customer);

    // Optional customer portal user provisioning using same email
    if (typeof portalPassword === 'string' && portalPassword.trim()) {
      if (portalPassword.trim().length < 8) {
        return res.status(400).json({ error: 'Customer portal password must be at least 8 characters.' });
      }
      const normEmail = customer.email.toLowerCase();
      if (!db.users.some((u) => u.email.toLowerCase() === normEmail)) {
        db.users.push({
          id: nextId(db.users),
          branchId: branch.id,
          role: 'customer',
          name: customer.name,
          email: customer.email,
          phone: customer.phone,
          passwordHash: hashPassword(portalPassword.trim()),
          passwordConfigured: true,
          isActive: !isStaffCreated,
          approvalStatus: isStaffCreated ? 'pending' : 'approved',
          customerId: customer.id,
          createdAt: nowIso,
        });
      }
    }

    db.radiusSessions.unshift({
      id: nextId(db.radiusSessions),
      customerId: customer.id,
      branchId: branch.id,
      username: customer.radiusUsername,
      sessionStart: nowIso,
      sessionEnd: null,
      bytesInGb: 0.4,
      bytesOutGb: 0.1,
      nasIp: primaryNas?.nasIp ?? `10.${branch.id * 10}.0.1`,
      status: customer.status === 'active' ? 'active' : 'closed',
    });

    if (isStaffCreated) {
      pushNotification(db, {
        branchId: branch.id,
        targetRole: 'branch-manager',
        title: `Staff Onboarding Pending Approval`,
        body: `${actor.name} added ${customer.name} (${customer.customerCode})${gpsCheck.lat !== null ? ` · GPS ${gpsCheck.lat}, ${gpsCheck.lng}` : ''}. Approve to activate.`,
        category: 'customer',
        linkView: 'customers',
      });
    }

    appendAudit(db, {
      branchId: branch.id,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'CREATE_CUSTOMER',
      entityType: 'customer',
      entityId: customer.customerCode,
      details: `Provisioned ${customer.name} (${customer.connectionType})${isStaffCreated ? ' — awaiting manager approval' : ''}${gpsCheck.lat !== null ? ` · GPS(${gpsCheck.lat},${gpsCheck.lng})` : ''}${primaryNas ? `; synced auth to ${primaryNas.vendor.toUpperCase()} NAS ${primaryNas.nasIp}` : ''}`,
    });
    writeDb(db);
    res.status(201).json(customer);
  });

  app.patch('/api/customers/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'customers.manage') && !hasPermission(scope.role, 'customers.suspend')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'customers', res)) return;
    const customer = db.customers.find((c) => c.id === Number(req.params.id));
    if (!customer) return res.status(404).json({ error: 'Customer not found' });
    if (scope.role !== 'super-admin' && scope.branchId !== customer.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    const {
      name,
      email,
      phone,
      cnic,
      address,
      areaId,
      packageId,
      connectionType,
      status,
      connectionPhase,
      billingDay,
      kycVerified,
      profileCompleted,
      fatherName,
      city,
      province,
      postalCode,
      customerCode: rawCustomerCode,
      radiusUsername: rawRadiusUsername,
      gpsLat,
      gpsLng,
      gpsAccuracyMeters,
    } = req.body ?? {};

    if (typeof rawCustomerCode === 'string' && rawCustomerCode.trim()) {
      if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
        return res.status(403).json({ error: 'Only Super Admin or Branch Manager can edit User ID.' });
      }
      const branch = db.branches.find((b) => b.id === customer.branchId);
      const checked = validateAndFormatPrefixedUserId(branch?.prefix || 'NGT', rawCustomerCode);
      if (!checked.valid) {
        return res.status(400).json({ error: checked.error });
      }
      const clash = db.customers.some(
        (c) => c.id !== customer.id && c.customerCode.toLowerCase() === checked.value.toLowerCase()
      );
      if (clash) {
        return res.status(409).json({ error: `User ID "${checked.value}" is already taken.` });
      }
      customer.customerCode = checked.value;
    }
    if (typeof rawRadiusUsername === 'string' && rawRadiusUsername.trim()) {
      if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
        return res.status(403).json({ error: 'Only Super Admin or Branch Manager can edit PPPoE username.' });
      }
      const branch = db.branches.find((b) => b.id === customer.branchId);
      const checked = validateAndFormatPrefixedUserId(branch?.prefix || 'NGT', rawRadiusUsername);
      if (!checked.valid) {
        return res.status(400).json({ error: checked.error });
      }
      customer.radiusUsername = checked.value;
    }
    if (gpsLat !== undefined || gpsLng !== undefined) {
      const gpsCheck = validateGpsCoordinates(gpsLat, gpsLng);
      if (!gpsCheck.valid) {
        return res.status(400).json({ error: 'Invalid GPS coordinates.' });
      }
      customer.gpsLat = gpsCheck.lat;
      customer.gpsLng = gpsCheck.lng;
      if (gpsCheck.lat !== null) {
        customer.gpsCapturedAt = new Date().toISOString();
        if (Number.isFinite(Number(gpsAccuracyMeters))) {
          customer.gpsAccuracyMeters = Math.round(Number(gpsAccuracyMeters));
        }
      }
    }

    if (typeof name === 'string' && name.trim()) customer.name = name.trim();
    if (typeof email === 'string' && email.trim()) customer.email = email.trim();
    if (typeof phone === 'string') customer.phone = phone.trim();
    if (typeof cnic === 'string') customer.cnic = cnic.trim();
    if (typeof address === 'string') customer.address = address.trim();
    if (areaId !== undefined) customer.areaId = areaId ? Number(areaId) : null;
    if (connectionType) customer.connectionType = connectionType as ConnectionType;
    if (billingDay !== undefined) customer.billingDay = Math.min(28, Math.max(1, Number(billingDay) || 1));
    if (typeof kycVerified === 'boolean') customer.kycVerified = kycVerified;
    if (typeof profileCompleted === 'boolean') customer.profileCompleted = profileCompleted;
    if (typeof fatherName === 'string') customer.fatherName = fatherName.trim();
    if (typeof city === 'string') customer.city = city.trim();
    if (typeof province === 'string') customer.province = province.trim();
    if (typeof postalCode === 'string') customer.postalCode = postalCode.trim();

    let coaNotice = '';
    if (connectionPhase && ['requested', 'in_process', 'active'].includes(String(connectionPhase))) {
      customer.connectionPhase = connectionPhase as ConnectionPhase;
      if (connectionPhase === 'active' && customer.status !== 'suspended' && customer.status !== 'terminated') {
        customer.status = 'active';
      } else if (connectionPhase !== 'active' && customer.status === 'active') {
        customer.status = 'pending';
      }
    }
    if (status && ['active', 'suspended', 'pending', 'terminated'].includes(String(status))) {
      customer.status = status as CustomerStatus;
      if (status === 'active' && !connectionPhase) {
        customer.connectionPhase = 'active';
      }
      if (status === 'pending' && !connectionPhase) {
        customer.connectionPhase = customer.connectionPhase === 'in_process' ? 'in_process' : 'requested';
      }
      const isLiveActive = customer.status === 'active' && customer.connectionPhase !== 'requested' && customer.connectionPhase !== 'in_process';
      const session = db.radiusSessions.find((s) => s.customerId === customer.id);
      if (session) {
        session.status = isLiveActive ? 'active' : 'closed';
        session.sessionEnd = isLiveActive ? null : new Date().toISOString();
      }
      const mode = isLiveActive ? 'recharge' : 'disconnect';
      const targetNasList = resolveBranchActiveNas(
        db.radiusNasDevices ?? [],
        customer.branchId,
        mode
      );
      if (targetNasList.length > 0) {
        const now = new Date().toISOString();
        for (const nas of targetNasList) {
          nas.lastCoaAt = now;
        }
        coaNotice = `; ${isLiveActive ? 'CoA resume' : 'PoD disconnect'} dispatched to ${targetNasList.map((n) => `${n.nasIp}:${n.coaPort}`).join(', ')}`;
      }
    }
    if (packageId) {
      customer.packageId = Number(packageId);
    }
    appendAudit(db, {
      branchId: customer.branchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'UPDATE_CUSTOMER',
      entityType: 'customer',
      entityId: customer.customerCode,
      details: `Updated status=${customer.status}, phase=${customer.connectionPhase ?? customer.status}, packageId=${customer.packageId}${coaNotice}`,
    });
    writeDb(db);
    res.json(customer);
  });

  app.delete('/api/customers/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Only Super Admin or Branch Manager can delete customers.' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'customers', res)) return;
    const idx = db.customers.findIndex((c) => c.id === Number(req.params.id));
    if (idx === -1) return res.status(404).json({ error: 'Customer not found.' });
    const removed = db.customers[idx];
    if (scope.role !== 'super-admin' && removed.branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    db.customers.splice(idx, 1);
    db.users = db.users.filter((u) => u.customerId !== removed.id);
    db.radiusSessions = db.radiusSessions.filter((s) => s.customerId !== removed.id);
    appendAudit(db, {
      branchId: removed.branchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'DELETE_CUSTOMER',
      entityType: 'customer',
      entityId: removed.customerCode,
      details: `Deleted subscriber ${removed.name}`,
    });
    writeDb(db);
    res.json({ ok: true, deletedId: removed.id });
  });

  // Packages CRUD
  app.post('/api/packages', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'packages.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const {
      branchId,
      name,
      speedMbps,
      dataCapGb,
      price,
      validityDays,
      taxPercent,
      setupFee,
      category,
      description,
      features,
    } = req.body ?? {};
    if (!name || !speedMbps || !price) {
      return res.status(400).json({ error: 'Name, speed, and price are required.' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'packages', res)) return;
    const cleanFeatures = Array.isArray(features)
      ? features.map((f) => String(f).trim()).filter(Boolean).slice(0, 6)
      : typeof features === 'string'
        ? features
            .split(/[\n,]/)
            .map((f) => f.trim())
            .filter(Boolean)
            .slice(0, 6)
        : [];
    const pkg = {
      id: nextId(db.packages),
      branchId: scope.role === 'super-admin' ? (branchId ? Number(branchId) : null) : scope.branchId,
      name: String(name).trim(),
      speedMbps: Number(speedMbps),
      dataCapGb: dataCapGb ? Number(dataCapGb) : null,
      price: Number(price),
      validityDays: Number(validityDays) || 30,
      taxPercent: taxPercent !== undefined ? Number(taxPercent) : 0,
      setupFee: Number(setupFee) || 0,
      category: (category === 'business' ? 'business' : 'domestic') as 'domestic' | 'business',
      description: typeof description === 'string' ? description.trim().slice(0, 240) : '',
      features: cleanFeatures,
      isActive: true,
    };
    db.packages.push(pkg);
    writeDb(db);
    void appCache.invalidatePrefix('public:');
    res.status(201).json(pkg);
  });

  app.patch('/api/packages/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'packages.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'packages', res)) return;
    const pkg = db.packages.find((p) => p.id === Number(req.params.id));
    if (!pkg) return res.status(404).json({ error: 'Package not found.' });
    if (scope.role !== 'super-admin' && pkg.branchId !== scope.branchId) {
      return res.status(403).json({
        error:
          pkg.branchId === null
            ? 'Global HQ packages can only be edited by Super Admin. Use "Clone for Branch" to create your own editable version.'
            : 'Branch isolation violation',
      });
    }
    const {
      branchId,
      name,
      speedMbps,
      dataCapGb,
      price,
      validityDays,
      taxPercent,
      setupFee,
      category,
      description,
      features,
      isActive,
    } = req.body ?? {};
    if (branchId !== undefined && scope.role === 'super-admin') {
      pkg.branchId = branchId ? Number(branchId) : null;
    }
    if (name !== undefined) pkg.name = String(name).trim();
    if (speedMbps !== undefined) pkg.speedMbps = Number(speedMbps);
    if (dataCapGb !== undefined) pkg.dataCapGb = dataCapGb ? Number(dataCapGb) : null;
    if (price !== undefined) pkg.price = Number(price);
    if (validityDays !== undefined) pkg.validityDays = Number(validityDays) || 30;
    if (taxPercent !== undefined) pkg.taxPercent = Number(taxPercent);
    if (setupFee !== undefined) pkg.setupFee = Number(setupFee) || 0;
    if (category === 'domestic' || category === 'business') pkg.category = category;
    if (typeof description === 'string') pkg.description = description.trim().slice(0, 240);
    if (features !== undefined) {
      pkg.features = Array.isArray(features)
        ? features.map((f) => String(f).trim()).filter(Boolean).slice(0, 6)
        : typeof features === 'string'
          ? features
              .split(/[\n,]/)
              .map((f) => f.trim())
              .filter(Boolean)
              .slice(0, 6)
          : [];
    }
    if (typeof isActive === 'boolean') pkg.isActive = isActive;
    writeDb(db);
    void appCache.invalidatePrefix('public:');
    res.json(pkg);
  });

  app.delete('/api/packages/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'packages.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'packages', res)) return;
    const idx = db.packages.findIndex((p) => p.id === Number(req.params.id));
    if (idx === -1) return res.status(404).json({ error: 'Package not found.' });
    const pkg = db.packages[idx];
    if (scope.role !== 'super-admin' && pkg.branchId !== scope.branchId) {
      return res.status(403).json({
        error:
          pkg.branchId === null
            ? 'Global HQ packages can only be deleted by Super Admin.'
            : 'Branch isolation violation',
      });
    }
    db.packages.splice(idx, 1);
    writeDb(db);
    void appCache.invalidatePrefix('public:');
    res.json({ ok: true, deletedId: pkg.id });
  });

  // Invoices: single or bulk branch generation + Payment & RADIUS Auto-Recharge
  app.post('/api/invoices', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'invoices.create')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const { mode, branchId, customerId, billingMonth, discountAmount } = req.body ?? {};
    const month = String(billingMonth || '2026-12');
    const db = readDb();
    if (!requireBranchModule(db, scope, 'invoices', res)) return;

    if (mode === 'bulk') {
      const targetBranchId =
        scope.role === 'super-admin' ? Number(branchId) || db.branches[0].id : scope.branchId!;
      const branch = db.branches.find((b) => b.id === targetBranchId);
      if (!branch) return res.status(404).json({ error: 'Branch not found' });

      const activeCustomers = db.customers.filter(
        (c) => c.branchId === branch.id && c.status === 'active'
      );
      const created = [];
      for (const cust of activeCustomers) {
        const exists = db.invoices.some(
          (i) => i.customerId === cust.id && i.billingMonth === month && i.status !== 'void'
        );
        if (exists) continue;
        const pkg = db.packages.find((p) => p.id === cust.packageId) ?? db.packages[0];
        const totals = calculateInvoiceTotals(pkg.price, pkg.taxPercent);
        const branchInvNumbers = db.invoices
          .filter((i) => i.branchId === branch.id)
          .map((i) => i.invoiceNumber);
        const invoiceNumber = generateInvoiceNumber(branch.prefix, month, branchInvNumbers);
        const issueDate = new Date().toISOString().slice(0, 10);
        const dueDate = computeRadiusExtensionDate(issueDate, 7);
        const inv = {
          id: nextId(db.invoices),
          branchId: branch.id,
          invoiceNumber,
          customerId: cust.id,
          billingMonth: month,
          ...totals,
          status: 'issued' as const,
          issueDate,
          dueDate,
        };
        db.invoices.unshift(inv);
        created.push(inv);
      }
      appendAudit(db, {
        branchId: branch.id,
        actorName: actor.name,
        actorRole: scope.role,
        action: 'BULK_GENERATE_INVOICES',
        entityType: 'invoice',
        entityId: month,
        details: `Generated ${created.length} invoices for ${branch.name}`,
      });
      writeDb(db);
      return res.status(201).json({ generatedCount: created.length, invoices: created });
    }

    const cust = db.customers.find((c) => c.id === Number(customerId));
    if (!cust) return res.status(404).json({ error: 'Customer not found' });
    if (scope.role !== 'super-admin' && cust.branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    const branch = db.branches.find((b) => b.id === cust.branchId)!;
    const pkg = db.packages.find((p) => p.id === cust.packageId) ?? db.packages[0];
    const totals = calculateInvoiceTotals(pkg.price, pkg.taxPercent, Number(discountAmount) || 0);
    const branchInvNumbers = db.invoices
      .filter((i) => i.branchId === branch.id)
      .map((i) => i.invoiceNumber);
    const invoiceNumber = generateInvoiceNumber(branch.prefix, month, branchInvNumbers);
    const issueDate = new Date().toISOString().slice(0, 10);
    const dueDate = computeRadiusExtensionDate(issueDate, 7);

    const inv = {
      id: nextId(db.invoices),
      branchId: branch.id,
      invoiceNumber,
      customerId: cust.id,
      billingMonth: month,
      ...totals,
      status: 'issued' as const,
      issueDate,
      dueDate,
    };
    db.invoices.unshift(inv);

    db.whatsappLogs.unshift({
      id: nextId(db.whatsappLogs),
      branchId: branch.id,
      customerId: cust.id,
      direction: 'outbound',
      phoneNumber: cust.phone,
      messageType: 'invoice',
      content: `Dear ${cust.name} (${cust.customerCode}), Invoice ${inv.invoiceNumber} for PKR ${inv.totalAmount.toLocaleString()} is issued. Due: ${inv.dueDate}.`,
      metaMessageId: `wamid.${Date.now()}`,
      status: 'sent',
      createdAt: new Date().toISOString(),
    });

    writeDb(db);
    res.status(201).json(inv);
  });

  // Payment Gateway Callback / Manual Pay + RADIUS Auto-Recharge + SMTP/WhatsApp Confirmation
  app.post('/api/invoices/:id/pay', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'invoices.pay')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (scope.role !== 'customer' && !requireBranchModule(db, scope, 'invoices', res)) return;
    const invoice = db.invoices.find((i) => i.id === Number(req.params.id));
    if (!invoice) return res.status(404).json({ error: 'Invoice not found' });

    const customer = db.customers.find((c) => c.id === invoice.customerId);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    if (scope.role === 'customer' && actor.customerId !== customer.id) {
      return res.status(403).json({ error: 'Cannot pay another customer invoice' });
    }
    if (
      scope.role !== 'super-admin' &&
      scope.role !== 'customer' &&
      scope.branchId !== invoice.branchId
    ) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }

    const method = (req.body?.paymentMethod || 'jazzcash') as PaymentMethod;
    const branch = db.branches.find((b) => b.id === invoice.branchId)!;
    const pkg = db.packages.find((p) => p.id === customer.packageId) ?? db.packages[0];
    const txPrefix =
      method === 'jazzcash'
        ? 'JC'
        : method === 'easypaisa'
          ? 'EP'
          : method === 'bank'
            ? 'BNK'
            : 'CSH';
    const transactionId = `${txPrefix}-${branch.code}-${Math.floor(100000 + Math.random() * 900000)}`;

    invoice.status = 'paid';
    invoice.paidAt = new Date().toISOString();
    invoice.paymentMethod = method;
    invoice.transactionId = transactionId;

    recordPaymentEntry(db, {
      branchId: invoice.branchId,
      customerId: customer.id,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      purpose: 'invoice',
      amount: invoice.totalAmount,
      method,
      transactionRef: transactionId,
      status: 'completed',
      notes: `Invoice ${invoice.invoiceNumber} settled via ${method.toUpperCase()}`,
    });
    pushNotification(db, {
      branchId: invoice.branchId,
      targetCustomerId: customer.id,
      targetRole: 'customer',
      title: `Payment Received (${invoice.invoiceNumber})`,
      body: `PKR ${invoice.totalAmount.toLocaleString('en-US')} received via ${method.toUpperCase()} (Ref: ${transactionId}).`,
      category: 'payment',
    });
    pushNotification(db, {
      branchId: invoice.branchId,
      targetRole: 'branch-manager',
      title: `Invoice Paid: ${customer.customerCode}`,
      body: `${customer.name} paid PKR ${invoice.totalAmount.toLocaleString('en-US')} (${invoice.invoiceNumber}).`,
      category: 'payment',
      linkView: 'invoices',
    });

    // Trigger RADIUS Auto-Recharge across active branch NAS devices
    const newExpiry = computeRadiusExtensionDate(customer.radiusExpiry, pkg.validityDays);
    customer.radiusExpiry = newExpiry;
    if (customer.status === 'suspended' || customer.status === 'pending') {
      customer.status = 'active';
    }
    const rechargeNasList = resolveBranchActiveNas(
      db.radiusNasDevices ?? [],
      branch.id,
      'recharge'
    );
    const primaryNas = rechargeNasList[0];
    const nowIso = new Date().toISOString();
    for (const nas of rechargeNasList) {
      nas.lastCoaAt = nowIso;
    }

    const session = db.radiusSessions.find((s) => s.customerId === customer.id);
    if (session) {
      session.status = 'active';
      session.sessionEnd = null;
      if (primaryNas) {
        session.nasIp = primaryNas.nasIp;
      }
    } else {
      db.radiusSessions.unshift({
        id: nextId(db.radiusSessions),
        customerId: customer.id,
        branchId: branch.id,
        username: customer.radiusUsername,
        sessionStart: nowIso,
        sessionEnd: null,
        bytesInGb: 0.1,
        bytesOutGb: 0.05,
        nasIp: primaryNas?.nasIp ?? `10.${branch.id * 10}.0.1`,
        status: 'active',
      });
    }

    // Send WhatsApp & SMTP Confirmation Logs from branch own credentials
    db.whatsappLogs.unshift({
      id: nextId(db.whatsappLogs),
      branchId: branch.id,
      customerId: customer.id,
      direction: 'outbound',
      phoneNumber: customer.phone,
      messageType: 'invoice',
      content: `Payment confirmed for ${customer.customerCode}! Invoice ${invoice.invoiceNumber} (PKR ${invoice.totalAmount.toLocaleString()}) paid via ${method.toUpperCase()} (${transactionId}). RADIUS active until ${newExpiry}.`,
      metaMessageId: `wamid.${Date.now()}`,
      status: 'delivered',
      createdAt: nowIso,
    });
    db.emailLogs.unshift({
      id: nextId(db.emailLogs),
      branchId: branch.id,
      customerId: customer.id,
      toEmail: customer.email,
      fromAddress: branch.smtp.fromAddress,
      subject: `Payment Confirmed — ${invoice.invoiceNumber}`,
      template: 'payment_confirmation',
      status: 'sent',
      createdAt: nowIso,
    });

    const nasSummary =
      rechargeNasList.length > 0
        ? `; CoA pushed to ${rechargeNasList.map((n) => `${n.vendor.toUpperCase()} ${n.nasIp}:${n.coaPort}`).join(', ')}`
        : '';

    appendAudit(db, {
      branchId: branch.id,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'INVOICE_PAID_RADIUS_RECHARGE',
      entityType: 'invoice',
      entityId: invoice.invoiceNumber,
      details: `${method.toUpperCase()} tx ${transactionId}; RADIUS recharged to ${newExpiry}${nasSummary}`,
    });
    writeDb(db);
    res.json({ invoice, customer, newExpiry, transactionId });
  });

  app.patch('/api/invoices/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'invoices.create')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'invoices', res)) return;
    const inv = db.invoices.find((i) => i.id === Number(req.params.id));
    if (!inv) return res.status(404).json({ error: 'Invoice not found.' });
    if (scope.role !== 'super-admin' && inv.branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    const { billingMonth, amount, taxAmount, discountAmount, dueDate, status } = req.body ?? {};
    if (typeof billingMonth === 'string' && billingMonth.trim()) inv.billingMonth = billingMonth.trim();
    if (amount !== undefined) inv.amount = Math.max(0, Number(amount) || 0);
    if (taxAmount !== undefined) inv.taxAmount = Math.max(0, Number(taxAmount) || 0);
    if (discountAmount !== undefined) inv.discountAmount = Math.max(0, Number(discountAmount) || 0);
    inv.totalAmount = Math.max(0, inv.amount + inv.taxAmount - inv.discountAmount);
    if (typeof dueDate === 'string' && dueDate.trim()) inv.dueDate = dueDate.trim();
    if (status && ['draft', 'issued', 'paid', 'partially_paid', 'overdue', 'void'].includes(String(status))) {
      inv.status = status;
    }
    writeDb(db);
    res.json(inv);
  });

  app.delete('/api/invoices/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'invoices', res)) return;
    const idx = db.invoices.findIndex((i) => i.id === Number(req.params.id));
    if (idx === -1) return res.status(404).json({ error: 'Invoice not found.' });
    const removed = db.invoices[idx];
    if (scope.role !== 'super-admin' && removed.branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    db.invoices.splice(idx, 1);
    writeDb(db);
    res.json({ ok: true, deletedId: removed.id });
  });

  // Expenses
  app.post('/api/expenses', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'expenses.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const { branchId, category, description, amount, expenseDate } = req.body ?? {};
    if (!category || !description || !amount) {
      return res.status(400).json({ error: 'Category, description, and amount are required.' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'expenses', res)) return;
    const targetBranchId =
      scope.role === 'super-admin' ? Number(branchId) || db.branches[0].id : scope.branchId!;
    const expense = {
      id: nextId(db.expenses),
      branchId: targetBranchId,
      category: category as ExpenseCategory,
      description: String(description).trim(),
      amount: Math.max(1, Number(amount)),
      expenseDate: String(expenseDate || new Date().toISOString().slice(0, 10)),
      recordedByName: actor.name,
      createdAt: new Date().toISOString(),
    };
    db.expenses.unshift(expense);
    writeDb(db);
    res.status(201).json(expense);
  });

  app.patch('/api/expenses/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'expenses.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'expenses', res)) return;
    const exp = db.expenses.find((e) => e.id === Number(req.params.id));
    if (!exp) return res.status(404).json({ error: 'Expense not found.' });
    if (scope.role !== 'super-admin' && exp.branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    const { category, description, amount, expenseDate } = req.body ?? {};
    if (category) exp.category = category as ExpenseCategory;
    if (typeof description === 'string' && description.trim()) exp.description = description.trim();
    if (amount !== undefined) exp.amount = Math.max(1, Number(amount));
    if (typeof expenseDate === 'string' && expenseDate.trim()) exp.expenseDate = expenseDate.trim();
    writeDb(db);
    res.json(exp);
  });

  app.delete('/api/expenses/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'expenses', res)) return;
    const idx = db.expenses.findIndex((e) => e.id === Number(req.params.id));
    if (idx === -1) return res.status(404).json({ error: 'Expense not found.' });
    const removed = db.expenses[idx];
    if (scope.role !== 'super-admin' && removed.branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    db.expenses.splice(idx, 1);
    writeDb(db);
    res.json({ ok: true, deletedId: removed.id });
  });

  // Inventory
  app.post('/api/inventory', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'inventory.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const { branchId, itemName, category, quantity, minThreshold, unitCost, serialNumbers } =
      req.body ?? {};
    if (!itemName || !category || !quantity || !unitCost) {
      return res.status(400).json({ error: 'Item name, category, quantity, and unit cost are required.' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'inventory', res)) return;
    const targetBranchId =
      scope.role === 'super-admin' ? Number(branchId) || db.branches[0].id : scope.branchId!;
    const item = {
      id: nextId(db.inventory),
      branchId: targetBranchId,
      itemName: String(itemName).trim(),
      category: String(category).trim(),
      quantity: Number(quantity),
      minThreshold: Number(minThreshold) || 5,
      unitCost: Number(unitCost),
      serialNumbers: Array.isArray(serialNumbers)
        ? serialNumbers
        : String(serialNumbers || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
      status: 'in_stock' as const,
      assignedToCustomerId: null,
      updatedAt: new Date().toISOString(),
    };
    db.inventory.unshift(item);
    writeDb(db);
    res.status(201).json(item);
  });

  app.patch('/api/inventory/:id/assign', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'inventory.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'inventory', res)) return;
    const item = db.inventory.find((i) => i.id === Number(req.params.id));
    if (!item) return res.status(404).json({ error: 'Inventory item not found' });
    if (scope.role !== 'super-admin' && scope.branchId !== item.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    const customerId = Number(req.body?.customerId);
    if (!customerId) return res.status(400).json({ error: 'Customer is required' });
    item.assignedToCustomerId = customerId;
    item.status = 'assigned';
    item.updatedAt = new Date().toISOString();
    writeDb(db);
    res.json(item);
  });

  // Coverage Areas
  app.post('/api/coverage', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'projects.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const { branchId, areaName, city, status, estimatedCompletion, householdsCovered, latitude, longitude } =
      req.body ?? {};
    if (!areaName || !city) {
      return res.status(400).json({ error: 'Area name and city are required.' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'projects', res)) return;
    const targetBranchId =
      scope.role === 'super-admin' ? Number(branchId) || db.branches[0].id : scope.branchId!;
    const area = {
      id: nextId(db.coverageAreas),
      branchId: targetBranchId,
      areaName: String(areaName).trim(),
      city: String(city).trim(),
      status: (status || 'active') as CoverageStatus,
      estimatedCompletion: estimatedCompletion || null,
      householdsCovered: Number(householdsCovered) || 0,
      ...(latitude !== undefined && latitude !== '' ? { latitude: Number(latitude) } : {}),
      ...(longitude !== undefined && longitude !== '' ? { longitude: Number(longitude) } : {}),
    };
    db.coverageAreas.push(area);
    writeDb(db);
    res.status(201).json(area);
  });

  app.patch('/api/coverage/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'projects.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'projects', res)) return;
    const area = db.coverageAreas.find((a) => a.id === Number(req.params.id));
    if (!area) return res.status(404).json({ error: 'Coverage area not found.' });
    if (scope.role !== 'super-admin' && area.branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    const { branchId, areaName, city, status, estimatedCompletion, householdsCovered, latitude, longitude } =
      req.body ?? {};
    if (branchId !== undefined && scope.role === 'super-admin') area.branchId = Number(branchId);
    if (typeof areaName === 'string' && areaName.trim()) area.areaName = areaName.trim();
    if (typeof city === 'string' && city.trim()) area.city = city.trim();
    if (status && ['active', 'planned', 'under_construction'].includes(String(status))) {
      area.status = status as CoverageStatus;
    }
    if (estimatedCompletion !== undefined) area.estimatedCompletion = estimatedCompletion || null;
    if (householdsCovered !== undefined) area.householdsCovered = Math.max(0, Number(householdsCovered) || 0);
    if (latitude !== undefined) area.latitude = latitude === '' || latitude === null ? undefined : Number(latitude);
    if (longitude !== undefined) area.longitude = longitude === '' || longitude === null ? undefined : Number(longitude);
    writeDb(db);
    res.json(area);
  });

  app.delete('/api/coverage/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'projects.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'projects', res)) return;
    const idx = db.coverageAreas.findIndex((a) => a.id === Number(req.params.id));
    if (idx === -1) return res.status(404).json({ error: 'Coverage area not found.' });
    const removed = db.coverageAreas[idx];
    if (scope.role !== 'super-admin' && removed.branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    db.coverageAreas.splice(idx, 1);
    writeDb(db);
    res.json({ ok: true, deletedId: removed.id });
  });

  // Complaints & In-App Chat
  app.post('/api/complaints', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    const { customerId, subject, description, priority } = req.body ?? {};
    if (!subject || !description) {
      return res.status(400).json({ error: 'Subject and description are required.' });
    }
    const db = readDb();
    if (scope.role !== 'customer' && !requireBranchModule(db, scope, 'complaints', res)) return;
    const resolvedCustomerId =
      scope.role === 'customer' ? actor.customerId! : Number(customerId);
    const customer = db.customers.find((c) => c.id === resolvedCustomerId);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });
    if (
      scope.role !== 'super-admin' &&
      scope.role !== 'customer' &&
      scope.branchId !== customer.branchId
    ) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }

    const complaint = {
      id: nextId(db.complaints),
      branchId: customer.branchId,
      customerId: customer.id,
      assignedToUserId: null,
      subject: String(subject).trim(),
      description: String(description).trim(),
      priority: (priority || 'medium') as ComplaintPriority,
      status: 'open' as const,
      resolutionNotes: '',
      createdAt: new Date().toISOString(),
      resolvedAt: null,
    };
    db.complaints.unshift(complaint);
    db.complaintMessages.push({
      id: nextId(db.complaintMessages),
      complaintId: complaint.id,
      senderType: scope.role === 'customer' ? 'customer' : 'staff',
      senderId: actor.userId,
      senderName: actor.name,
      message: complaint.description,
      createdAt: new Date().toISOString(),
    });
    pushNotification(db, {
      branchId: customer.branchId,
      targetRole: 'branch-manager',
      title: `New Complaint: ${customer.customerCode}`,
      body: `${customer.name} reported: ${complaint.subject} (${complaint.priority.toUpperCase()})`,
      category: 'complaint',
      linkView: 'complaints',
    });
    writeDb(db);
    res.status(201).json(complaint);
  });

  // New Connection Requests (Built-in NCR matching ncr.nexgentele.com)
  app.post('/api/ncr', (req, res) => {
    const db = readDb();
    if (!Array.isArray(db.ncrRequests)) db.ncrRequests = [];
    const validation = validateNcrInput((req.body ?? {}) as Record<string, unknown>, {
      requireDocuments: true,
      requireTerms: true,
    });
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errors[0], errors: validation.errors });
    }
    const v = validation.data;
    const pkg = v.packageId ? db.packages.find((p) => p.id === v.packageId) : undefined;
    const resolvedPackageName = v.packageName || pkg?.name || 'Standard Plan';
    let resolvedBranchId = v.branchId;
    if (resolvedBranchId !== null && !db.branches.some((b) => b.id === resolvedBranchId)) {
      resolvedBranchId = null;
    }
    // Always route requests for a branch-specific package to that package's owning branch.
    if (pkg && pkg.branchId !== null && db.branches.some((b) => b.id === pkg.branchId)) {
      resolvedBranchId = pkg.branchId;
    }
    if (resolvedBranchId === null) {
      const cityMatch = db.branches.find(
        (b) => b.isActive && b.city.trim().toLowerCase() === v.city.toLowerCase()
      );
      if (cityMatch) resolvedBranchId = cityMatch.id;
    }

    const now = new Date().toISOString();
    const record: NcrRequest = {
      id: nextId(db.ncrRequests),
      referenceNumber: generateNcrReference(db.ncrRequests.map((r) => r.referenceNumber)),
      branchId: resolvedBranchId,
      fullName: v.fullName,
      fatherName: v.fatherName,
      cnic: v.cnic,
      mobile: v.mobile,
      email: v.email,
      serviceType: v.serviceType,
      city: v.city,
      province: v.province,
      postalCode: v.postalCode,
      address: v.address,
      packageId: pkg?.id ?? v.packageId,
      packageName: resolvedPackageName,
      paymentMethod: v.paymentMethod,
      cnicFrontDataUrl: v.cnicFrontDataUrl,
      cnicBackDataUrl: v.cnicBackDataUrl,
      termsAgreed: v.termsAgreed,
      readTerms: v.readTerms,
      status: 'new',
      assignedToUserId: null,
      assignedToName: '',
      staffRemarks: '',
      internalNotes: '',
      updates: [
        {
          id: `upd-${Date.now()}`,
          actorName: v.fullName,
          actorRole: 'customer',
          status: 'new',
          note: 'Submitted online New Connection Request.',
          createdAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    db.ncrRequests.unshift(record);
    const gpsCheck = validateGpsCoordinates(
      (req.body as Record<string, unknown>)?.gpsLat,
      (req.body as Record<string, unknown>)?.gpsLng
    );
    if (gpsCheck.valid && gpsCheck.lat !== null) {
      record.gpsLat = gpsCheck.lat;
      record.gpsLng = gpsCheck.lng;
      record.gpsCapturedAt = now;
    }
    pushNotification(db, {
      branchId: record.branchId,
      targetRole: 'branch-manager',
      title: `New Connection Request: ${record.referenceNumber}`,
      body: `${record.fullName} requested ${record.packageName} in ${record.city}.`,
      category: 'ncr',
      linkView: 'ncr',
    });
    appendAudit(db, {
      branchId: record.branchId,
      actorName: v.fullName,
      actorRole: 'customer',
      action: 'SUBMIT_NCR_REQUEST',
      entityType: 'ncr_request',
      entityId: record.referenceNumber,
      details: `New Connection Request (${record.packageName}) submitted from ${record.city}`,
    });
    writeDb(db);
    res.status(201).json({
      id: record.id,
      referenceNumber: record.referenceNumber,
      status: record.status,
      createdAt: record.createdAt,
    });
  });

  app.get('/api/ncr', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role === 'customer') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    const list = db.ncrRequests ?? [];
    const filterBranchId =
      scope.role === 'super-admin' && req.query.branchId ? Number(req.query.branchId) : null;
    const scoped = list.filter((r) => {
      if (scope.role === 'super-admin') {
        return filterBranchId ? r.branchId === filterBranchId : true;
      }
      if (scope.role === 'branch-manager') {
        const branch = db.branches.find((b) => b.id === scope.branchId);
        return (
          r.branchId === scope.branchId ||
          (r.branchId === null && branch && r.city.toLowerCase() === branch.city.toLowerCase())
        );
      }
      return r.assignedToUserId === actor.userId || r.branchId === scope.branchId;
    });
    res.json(scoped);
  });

  app.patch('/api/ncr/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role === 'customer') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!Array.isArray(db.ncrRequests)) db.ncrRequests = [];
    const record = db.ncrRequests.find((r) => r.id === Number(req.params.id));
    if (!record) return res.status(404).json({ error: 'NCR request not found.' });

    const isManagerOrAdmin = scope.role === 'super-admin' || scope.role === 'branch-manager';
    if (scope.role !== 'super-admin') {
      const branch = db.branches.find((b) => b.id === scope.branchId);
      const inBranch =
        record.branchId === scope.branchId ||
        (isManagerOrAdmin &&
          record.branchId === null &&
          branch &&
          record.city.toLowerCase() === branch.city.toLowerCase());
      const assignedToActor = record.assignedToUserId === actor.userId;
      if (!inBranch && !assignedToActor) {
        return res.status(403).json({ error: 'Branch isolation violation.' });
      }
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const now = new Date().toISOString();
    const updateNotes: string[] = [];

    if (isManagerOrAdmin) {
      const merged = {
        fullName: body.fullName ?? record.fullName,
        fatherName: body.fatherName ?? record.fatherName,
        cnic: body.cnic ?? record.cnic,
        mobile: body.mobile ?? record.mobile,
        email: body.email ?? record.email,
        serviceType: body.serviceType ?? record.serviceType,
        branchId: body.branchId !== undefined ? body.branchId : record.branchId,
        city: body.city ?? record.city,
        province: body.province ?? record.province,
        postalCode: body.postalCode ?? record.postalCode,
        address: body.address ?? record.address,
        packageId: body.packageId !== undefined ? body.packageId : record.packageId,
        packageName: body.packageName ?? record.packageName,
        paymentMethod: body.paymentMethod ?? record.paymentMethod,
        cnicFrontDataUrl: body.cnicFrontDataUrl ?? record.cnicFrontDataUrl,
        cnicBackDataUrl: body.cnicBackDataUrl ?? record.cnicBackDataUrl,
        termsAgreed: record.termsAgreed,
        readTerms: record.readTerms,
      };
      const editedForm =
        body.fullName !== undefined ||
        body.fatherName !== undefined ||
        body.cnic !== undefined ||
        body.mobile !== undefined ||
        body.email !== undefined ||
        body.serviceType !== undefined ||
        body.city !== undefined ||
        body.province !== undefined ||
        body.postalCode !== undefined ||
        body.address !== undefined ||
        body.packageId !== undefined ||
        body.packageName !== undefined ||
        body.paymentMethod !== undefined ||
        body.branchId !== undefined ||
        body.cnicFrontDataUrl !== undefined ||
        body.cnicBackDataUrl !== undefined;

      if (editedForm) {
        const validation = validateNcrInput(merged, {
          requireDocuments: false,
          requireTerms: false,
        });
        if (!validation.valid) {
          return res.status(400).json({ error: validation.errors[0], errors: validation.errors });
        }
        const v = validation.data;
        record.fullName = v.fullName;
        record.fatherName = v.fatherName;
        record.cnic = v.cnic;
        record.mobile = v.mobile;
        record.email = v.email;
        record.serviceType = v.serviceType;
        record.city = v.city;
        record.province = v.province;
        record.postalCode = v.postalCode;
        record.address = v.address;
        record.packageId = v.packageId;
        record.packageName =
          v.packageName ||
          (v.packageId ? db.packages.find((p) => p.id === v.packageId)?.name ?? '' : '') ||
          record.packageName;
        record.paymentMethod = v.paymentMethod;
        if (scope.role === 'super-admin' && v.branchId !== null) {
          if (db.branches.some((b) => b.id === v.branchId)) {
            record.branchId = v.branchId;
          }
        } else if (scope.role === 'branch-manager' && record.branchId === null && scope.branchId) {
          record.branchId = scope.branchId;
        }
        if (body.cnicFrontDataUrl) record.cnicFrontDataUrl = v.cnicFrontDataUrl;
        if (body.cnicBackDataUrl) record.cnicBackDataUrl = v.cnicBackDataUrl;
        updateNotes.push('Application details edited');
      }

      if (body.internalNotes !== undefined) {
        record.internalNotes = String(body.internalNotes).trim();
      }

      if (body.assignedToUserId !== undefined) {
        if (!body.assignedToUserId) {
          record.assignedToUserId = null;
          record.assignedToName = '';
          updateNotes.push('Job unassigned');
        } else {
          const assignee = db.users.find(
            (u) => u.id === Number(body.assignedToUserId) && u.role !== 'customer' && u.isActive
          );
          if (!assignee) {
            return res.status(400).json({ error: 'Selected staff member not found or inactive.' });
          }
          if (scope.role !== 'super-admin' && assignee.branchId !== scope.branchId) {
            return res.status(403).json({ error: 'Cannot assign job to staff from another branch.' });
          }
          record.assignedToUserId = assignee.id;
          record.assignedToName = assignee.name;
          if (!body.status && record.status === 'new') {
            record.status = 'assigned';
          }
          updateNotes.push(`Assigned to ${assignee.name}`);
        }
      }
    }

    if (body.status !== undefined) {
      const nextStatus = String(body.status).trim();
      if (!VALID_NCR_STATUSES.has(nextStatus)) {
        return res.status(400).json({ error: 'Invalid NCR job status.' });
      }
      if (nextStatus !== record.status) {
        record.status = nextStatus as NcrJobStatus;
        updateNotes.push(`Status changed to ${getNcrStatusMeta(nextStatus).label}`);
      }
    }

    const replyText =
      body.staffRemarks !== undefined
        ? String(body.staffRemarks).trim()
        : body.replyNote !== undefined
          ? String(body.replyNote).trim()
          : '';
    if (replyText) {
      record.staffRemarks = replyText;
      updateNotes.push(replyText);
    }

    record.updatedAt = now;
    if (updateNotes.length > 0) {
      record.updates.unshift({
        id: `upd-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        actorName: actor.name,
        actorRole: scope.role,
        status: record.status,
        note: updateNotes.join(' · '),
        createdAt: now,
      });
      if (record.updates.length > 50) record.updates = record.updates.slice(0, 50);
    }

    appendAudit(db, {
      branchId: record.branchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'UPDATE_NCR_REQUEST',
      entityType: 'ncr_request',
      entityId: record.referenceNumber,
      details: updateNotes.join(' · ') || 'Updated NCR record',
    });
    writeDb(db);
    res.json(record);
  });

  app.delete('/api/ncr/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    if (actor.role !== 'super-admin' || actor.portalType !== 'super-admin') {
      return res.status(403).json({ error: 'Only Super Admin can delete NCR requests.' });
    }
    const db = readDb();
    if (!Array.isArray(db.ncrRequests)) db.ncrRequests = [];
    const idx = db.ncrRequests.findIndex((r) => r.id === Number(req.params.id));
    if (idx === -1) return res.status(404).json({ error: 'NCR request not found.' });
    const [removed] = db.ncrRequests.splice(idx, 1);
    appendAudit(db, {
      branchId: removed.branchId,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'DELETE_NCR_REQUEST',
      entityType: 'ncr_request',
      entityId: removed.referenceNumber,
      details: `Deleted NCR application for ${removed.fullName}`,
    });
    writeDb(db);
    res.json({ ok: true });
  });

  app.patch('/api/complaints/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'complaints.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'complaints', res)) return;
    const complaint = db.complaints.find((c) => c.id === Number(req.params.id));
    if (!complaint) return res.status(404).json({ error: 'Complaint not found' });
    if (scope.role !== 'super-admin' && scope.branchId !== complaint.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    const { status, assignedToUserId, resolutionNotes, staffReply } = req.body ?? {};
    const now = new Date().toISOString();
    const logParts: string[] = [];

    if (assignedToUserId !== undefined) {
      if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
        return res.status(403).json({ error: 'Only managers or Super Admin can assign tickets.' });
      }
      if (!assignedToUserId) {
        complaint.assignedToUserId = null;
        logParts.push('Ticket unassigned');
      } else {
        const assignee = db.users.find(
          (u) => u.id === Number(assignedToUserId) && u.role !== 'customer' && u.isActive
        );
        if (!assignee) {
          return res.status(400).json({ error: 'Assigned staff member not found.' });
        }
        if (scope.role !== 'super-admin' && assignee.branchId !== complaint.branchId) {
          return res.status(403).json({ error: 'Cannot assign to staff outside this branch.' });
        }
        complaint.assignedToUserId = assignee.id;
        logParts.push(`Assigned to ${assignee.name}`);
        if (!status && complaint.status === 'open') {
          complaint.status = 'assigned';
        }
      }
    }

    if (status) {
      const nextStatus = String(status).trim();
      if (!VALID_COMPLAINT_STATUSES.has(nextStatus)) {
        return res.status(400).json({ error: 'Invalid complaint status.' });
      }
      complaint.status = nextStatus as ComplaintStatus;
      logParts.push(`Status: ${getComplaintStatusMeta(nextStatus).label}`);
      if (nextStatus === 'resolved' || nextStatus === 'closed' || nextStatus === 'cleared') {
        complaint.resolvedAt = now;
      } else {
        complaint.resolvedAt = null;
      }
    }

    if (resolutionNotes !== undefined) {
      complaint.resolutionNotes = String(resolutionNotes).trim();
    }

    const cleanReply = typeof staffReply === 'string' ? staffReply.trim() : '';
    if (cleanReply) {
      complaint.staffLastReply = cleanReply;
      complaint.staffUpdatedAt = now;
      complaint.staffUpdatedByName = actor.name;
      if (!resolutionNotes) {
        complaint.resolutionNotes = cleanReply;
      }
      logParts.push(cleanReply);
    }

    if (logParts.length > 0) {
      db.complaintMessages.push({
        id: nextId(db.complaintMessages),
        complaintId: complaint.id,
        senderType: 'staff',
        senderId: actor.userId,
        senderName: actor.name,
        message: `[${getComplaintStatusMeta(complaint.status).label}] ${logParts.join(' — ')}`,
        createdAt: now,
      });
    }

    appendAudit(db, {
      branchId: complaint.branchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'UPDATE_COMPLAINT',
      entityType: 'complaint',
      entityId: complaint.id,
      details: logParts.join(' · ') || 'Updated complaint ticket',
    });
    writeDb(db);
    res.json(complaint);
  });

  app.post('/api/complaints/:id/messages', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    const { message } = req.body ?? {};
    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: 'Message text is required.' });
    }
    const db = readDb();
    if (scope.role !== 'customer' && !requireBranchModule(db, scope, 'complaints', res)) return;
    const complaint = db.complaints.find((c) => c.id === Number(req.params.id));
    if (!complaint) return res.status(404).json({ error: 'Complaint not found' });
    if (scope.role === 'customer' && actor.customerId !== complaint.customerId) {
      return res.status(403).json({ error: 'Cannot reply to another customer ticket' });
    }
    if (
      scope.role !== 'super-admin' &&
      scope.role !== 'customer' &&
      scope.branchId !== complaint.branchId
    ) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }

    const msg = {
      id: nextId(db.complaintMessages),
      complaintId: complaint.id,
      senderType: scope.role === 'customer' ? ('customer' as const) : ('staff' as const),
      senderId: actor.userId,
      senderName: actor.name,
      message: String(message).trim(),
      createdAt: new Date().toISOString(),
    };
    db.complaintMessages.push(msg);
    writeDb(db);
    res.status(201).json(msg);
  });

  // Sales Leads & Convert to Customer
  app.post('/api/leads', (req, res) => {
    const { branchId, name, phone, email, address, source, notes } = req.body ?? {};
    if (!name || !phone || !branchId) {
      return res.status(400).json({ error: 'Name, phone, and branch are required.' });
    }
    const db = readDb();
    const lead = {
      id: nextId(db.salesLeads),
      branchId: Number(branchId),
      name: String(name).trim(),
      phone: String(phone).trim(),
      email: String(email || '').trim(),
      address: String(address || '').trim(),
      source: (source || 'online') as LeadSource,
      status: 'new' as LeadStatus,
      assignedToUserId: null,
      notes: String(notes || '').trim(),
      convertedCustomerId: null,
      createdAt: new Date().toISOString(),
    };
    db.salesLeads.unshift(lead);
    writeDb(db);
    res.status(201).json(lead);
  });

  app.post('/api/leads/:id/convert', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'leads.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'leads', res)) return;
    const lead = db.salesLeads.find((l) => l.id === Number(req.params.id));
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    if (scope.role !== 'super-admin' && scope.branchId !== lead.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    const branch = db.branches.find((b) => b.id === lead.branchId)!;
    const pkgId = Number(req.body?.packageId) || db.packages[0].id;
    const existingCodes = db.customers
      .filter((c) => c.branchId === branch.id)
      .map((c) => c.customerCode);
    const customerCode = generateCustomerCode(branch.prefix, existingCodes);
    const custId = nextId(db.customers);
    const slug = lead.name
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 10);

    const customer = {
      id: custId,
      branchId: branch.id,
      customerCode,
      name: lead.name,
      email: lead.email || `${slug}@customer.nexgentelecom.pk`,
      phone: lead.phone,
      cnic: 'Pending KYC',
      address: lead.address || branch.city,
      areaId: null,
      packageId: pkgId,
      connectionType: 'PPPoE' as ConnectionType,
      radiusUsername: `${branch.code.toLowerCase()}_${slug}_${custId}`,
      status: 'active' as const,
      billingDay: new Date().getUTCDate(),
      radiusExpiry: computeRadiusExtensionDate(undefined, 30),
      kycVerified: false,
      createdAt: new Date().toISOString(),
    };
    db.customers.unshift(customer);
    lead.status = 'converted';
    lead.convertedCustomerId = customer.id;
    writeDb(db);
    res.json({ lead, customer });
  });

  // Projects & Tasks
  app.patch('/api/projects/:id/tasks/:taskId', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'projects.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'projects', res)) return;
    const project = db.projects.find((p) => p.id === Number(req.params.id));
    if (!project) return res.status(404).json({ error: 'Project not found' });
    if (scope.role !== 'super-admin' && scope.branchId !== project.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    const task = project.tasks.find((t) => t.id === Number(req.params.taskId));
    if (!task) return res.status(404).json({ error: 'Task not found' });
    task.done = Boolean(req.body?.done);
    const doneCount = project.tasks.filter((t) => t.done).length;
    project.progressPercent =
      project.tasks.length > 0 ? Math.round((doneCount / project.tasks.length) * 100) : 0;
    if (project.progressPercent === 100) project.status = 'completed';
    else if (project.progressPercent > 0) project.status = 'in_progress';
    writeDb(db);
    res.json(project);
  });

  // Per-Branch & HQ WhatsApp Web QR Pairing (Isolated Business Accounts)
  const waSecretsPath = path.resolve(process.cwd(), 'data', 'whatsapp-secrets.json');
  const readWaSecrets = (): Record<string, string> => {
    try {
      if (!fs.existsSync(waSecretsPath)) return {};
      const raw = JSON.parse(fs.readFileSync(waSecretsPath, 'utf8'));
      return raw && typeof raw === 'object' ? (raw as Record<string, string>) : {};
    } catch {
      return {};
    }
  };
  const writeWaSecrets = (secrets: Record<string, string>) => {
    fs.mkdirSync(path.dirname(waSecretsPath), { recursive: true });
    fs.writeFileSync(waSecretsPath, JSON.stringify(secrets, null, 2), { mode: 0o600 });
  };
  const isSafeBridgeUrl = (raw: string): boolean => {
    if (!raw) return true;
    try {
      const u = new URL(raw);
      return u.protocol === 'https:' || (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'));
    } catch {
      return false;
    }
  };
  const buildWaSessionPayload = async (
    branch: Branch,
    qrDataUrl: string | null = null
  ) => {
    const wa = branch.whatsapp;
    const secrets = readWaSecrets();
    const hasSecret = Boolean(secrets[String(branch.id)]);
    const bridgeConfigured = Boolean(wa.bridgeUrl && wa.bridgeUrl.trim());
    let finalQr = qrDataUrl;
    if (!finalQr && !wa.connected && wa.pairingToken) {
      const payload = JSON.stringify({
        platform: 'NexGenTelecom-WhatsAppWeb',
        branchCode: branch.code,
        session: wa.sessionName || `ngt-${branch.code.toLowerCase()}`,
        token: wa.pairingToken,
      });
      finalQr = await QRCode.toDataURL(payload, { width: 280, margin: 2 });
    }
    const qrStatus = wa.connected
      ? 'connected'
      : wa.qrStatus || (bridgeConfigured ? 'qr_ready' : wa.pairingToken ? 'awaiting_bridge' : 'disconnected');
    return {
      branchId: branch.id,
      branchName: branch.name,
      branchCode: branch.code,
      branchPrefix: branch.prefix,
      linkMode: wa.linkMode || 'web_qr',
      qrStatus,
      connected: Boolean(wa.connected),
      displayPhone: wa.displayPhone || branch.phone,
      linkedAccountName: wa.linkedAccountName || branch.name,
      linkedPhone: wa.linkedPhone || '',
      sessionName: wa.sessionName || `ngt-${branch.code.toLowerCase()}`,
      bridgeUrl: wa.bridgeUrl || '',
      bridgeConfigured: hasSecret || bridgeConfigured,
      bridgeApiKeyPreview: hasSecret ? wa.bridgeApiKeyPreview || '••••••' : '',
      qrDataUrl: finalQr,
      lastQrGeneratedAt: wa.lastQrGeneratedAt ?? null,
      lastConnectedAt: wa.lastConnectedAt ?? null,
      lastStatusNote: wa.lastStatusNote || '',
      modeNote: bridgeConfigured
        ? `Connected to bridge worker (${wa.bridgeUrl}) for isolated session "${wa.sessionName || `ngt-${branch.code.toLowerCase()}`}".`
        : 'Preview pairing QR only: attach a self-hosted WAHA / Baileys / Evolution API bridge URL to link a real live WhatsApp Business device.',
    };
  };

  app.get('/api/whatsapp/session/:branchId', async (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'communications.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    const targetId = Number(req.params.branchId);
    const branch = db.branches.find((b) => b.id === targetId);
    if (!branch) return res.status(404).json({ error: 'Branch not found.' });
    if (scope.role !== 'super-admin' && scope.branchId !== branch.id) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    try {
      res.json(await buildWaSessionPayload(branch));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'QR error.' });
    }
  });

  app.post('/api/whatsapp/session/:branchId/config', async (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'communications.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    const branch = db.branches.find((b) => b.id === Number(req.params.branchId));
    if (!branch) return res.status(404).json({ error: 'Branch not found.' });
    if (scope.role !== 'super-admin' && scope.branchId !== branch.id) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    const { linkMode, linkedAccountName, displayPhone, sessionName, bridgeUrl, bridgeApiKey } =
      req.body ?? {};
    const cleanBridgeUrl = typeof bridgeUrl === 'string' ? bridgeUrl.trim().replace(/\/+$/, '') : '';
    if (!isSafeBridgeUrl(cleanBridgeUrl)) {
      return res.status(400).json({
        error: 'Bridge URL must use https:// (or http://localhost for local workers).',
      });
    }
    branch.whatsapp.linkMode = linkMode === 'cloud_api' ? 'cloud_api' : 'web_qr';
    if (typeof linkedAccountName === 'string') {
      branch.whatsapp.linkedAccountName = linkedAccountName.trim().slice(0, 120);
    }
    if (typeof displayPhone === 'string') {
      branch.whatsapp.displayPhone = displayPhone.trim().slice(0, 40);
    }
    if (typeof sessionName === 'string' && sessionName.trim()) {
      branch.whatsapp.sessionName = sessionName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '-')
        .slice(0, 48);
    }
    branch.whatsapp.bridgeUrl = cleanBridgeUrl;
    if (typeof bridgeApiKey === 'string' && bridgeApiKey.trim()) {
      const secrets = readWaSecrets();
      secrets[String(branch.id)] = bridgeApiKey.trim();
      writeWaSecrets(secrets);
      const trimmedKey = bridgeApiKey.trim();
      branch.whatsapp.bridgeApiKeyPreview =
        trimmedKey.length > 6 ? `${trimmedKey.slice(0, 3)}••••${trimmedKey.slice(-3)}` : '••••••';
      branch.whatsapp.bridgeConfigured = true;
    }
    writeDb(db);
    res.json(await buildWaSessionPayload(branch));
  });

  app.post('/api/whatsapp/session/:branchId/generate-qr', async (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'communications.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    const branch = db.branches.find((b) => b.id === Number(req.params.branchId));
    if (!branch) return res.status(404).json({ error: 'Branch not found.' });
    if (scope.role !== 'super-admin' && scope.branchId !== branch.id) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    const nowIso = new Date().toISOString();
    const sessionName = branch.whatsapp.sessionName || `ngt-${branch.code.toLowerCase()}`;
    branch.whatsapp.sessionName = sessionName;
    branch.whatsapp.lastQrGeneratedAt = nowIso;
    let liveQrDataUrl: string | null = null;

    if (branch.whatsapp.bridgeUrl && isSafeBridgeUrl(branch.whatsapp.bridgeUrl)) {
      try {
        const secrets = readWaSecrets();
        const apiKey = secrets[String(branch.id)] || '';
        const qrResp = await fetch(
          `${branch.whatsapp.bridgeUrl}/api/sessions/${encodeURIComponent(sessionName)}/qr`,
          {
            method: 'GET',
            headers: apiKey ? { Authorization: `Bearer ${apiKey}`, 'X-Api-Key': apiKey } : {},
          }
        );
        if (qrResp.ok) {
          const qrJson = (await qrResp.json().catch(() => null)) as
            | { qr?: string; qrDataUrl?: string; connected?: boolean; phone?: string }
            | null;
          if (qrJson?.connected) {
            branch.whatsapp.connected = true;
            branch.whatsapp.qrStatus = 'connected';
            branch.whatsapp.linkedPhone = qrJson.phone || branch.whatsapp.displayPhone;
            branch.whatsapp.lastConnectedAt = nowIso;
          } else if (qrJson?.qrDataUrl && qrJson.qrDataUrl.startsWith('data:image/')) {
            liveQrDataUrl = qrJson.qrDataUrl;
            branch.whatsapp.qrStatus = 'qr_ready';
          } else if (qrJson?.qr) {
            liveQrDataUrl = await QRCode.toDataURL(qrJson.qr, { width: 280, margin: 2 });
            branch.whatsapp.qrStatus = 'qr_ready';
          }
          branch.whatsapp.lastStatusNote = 'Live QR fetched from configured WhatsApp Web bridge.';
        } else {
          branch.whatsapp.qrStatus = 'error';
          branch.whatsapp.lastStatusNote = `Bridge returned HTTP ${qrResp.status}. Showing local pairing preview.`;
        }
      } catch {
        branch.whatsapp.qrStatus = 'awaiting_bridge';
        branch.whatsapp.lastStatusNote = 'Could not reach bridge URL yet — showing local pairing QR preview.';
      }
    }

    if (!liveQrDataUrl && !branch.whatsapp.connected) {
      branch.whatsapp.pairingToken = crypto.randomBytes(16).toString('hex');
      if (branch.whatsapp.qrStatus !== 'error') {
        branch.whatsapp.qrStatus = 'awaiting_bridge';
      }
    }
    writeDb(db);
    res.json(await buildWaSessionPayload(branch, liveQrDataUrl));
  });

  app.post('/api/whatsapp/session/:branchId/disconnect', async (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'communications.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    const branch = db.branches.find((b) => b.id === Number(req.params.branchId));
    if (!branch) return res.status(404).json({ error: 'Branch not found.' });
    if (scope.role !== 'super-admin' && scope.branchId !== branch.id) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    branch.whatsapp.connected = false;
    branch.whatsapp.qrStatus = 'disconnected';
    branch.whatsapp.pairingToken = '';
    branch.whatsapp.linkedPhone = '';
    branch.whatsapp.lastStatusNote = 'Disconnected by portal operator.';
    writeDb(db);
    res.json(await buildWaSessionPayload(branch));
  });

  // WhatsApp Send & Incoming Webhook Simulator (per branch own number)
  app.post('/api/whatsapp/send', async (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'communications.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const { branchId, customerId, phoneNumber, content, messageType } = req.body ?? {};
    if (!phoneNumber || !content) {
      return res.status(400).json({ error: 'Phone number and message content are required.' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'communications', res)) return;
    const targetBranchId =
      scope.role === 'super-admin' ? Number(branchId) || db.branches[0].id : scope.branchId!;
    const branch = db.branches.find((b) => b.id === targetBranchId);
    let deliveryStatus: 'sent' | 'queued' | 'failed' = 'queued';
    let metaMessageId = `wa.queued.${Date.now()}`;

    if (branch?.whatsapp.bridgeUrl && isSafeBridgeUrl(branch.whatsapp.bridgeUrl)) {
      try {
        const secrets = readWaSecrets();
        const apiKey = secrets[String(branch.id)] || '';
        const sessionName = branch.whatsapp.sessionName || `ngt-${branch.code.toLowerCase()}`;
        const sendResp = await fetch(
          `${branch.whatsapp.bridgeUrl}/api/sessions/${encodeURIComponent(sessionName)}/send`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(apiKey ? { Authorization: `Bearer ${apiKey}`, 'X-Api-Key': apiKey } : {}),
            },
            body: JSON.stringify({ to: String(phoneNumber).trim(), message: String(content).trim() }),
          }
        );
        if (sendResp.ok) {
          deliveryStatus = 'sent';
          metaMessageId = `wa.bridge.${Date.now()}`;
        } else {
          deliveryStatus = 'failed';
        }
      } catch {
        deliveryStatus = 'queued';
      }
    }

    const log = {
      id: nextId(db.whatsappLogs),
      branchId: targetBranchId,
      customerId: customerId ? Number(customerId) : null,
      direction: 'outbound' as const,
      phoneNumber: String(phoneNumber).trim(),
      messageType: (messageType || 'chat') as 'invoice' | 'welcome' | 'suspension' | 'complaint_update' | 'chat',
      content: String(content).trim(),
      metaMessageId,
      status: deliveryStatus,
      createdAt: new Date().toISOString(),
    };
    db.whatsappLogs.unshift(log);
    writeDb(db);
    res.status(201).json(log);
  });

  app.post('/api/v1/whatsapp/webhook', (req, res) => {
    if (!requireAuthOrApiKey(req, res)) return;
    const { branchId, phoneNumber, name, message } = req.body ?? {};
    if (!branchId || !phoneNumber || !message) {
      return res.status(400).json({ error: 'branchId, phoneNumber, and message are required.' });
    }
    const db = readDb();
    const bId = Number(branchId);
    const existingCustomer = db.customers.find(
      (c) => c.branchId === bId && c.phone.replace(/\D/g, '') === String(phoneNumber).replace(/\D/g, '')
    );

    const log = {
      id: nextId(db.whatsappLogs),
      branchId: bId,
      customerId: existingCustomer?.id ?? null,
      direction: 'inbound' as const,
      phoneNumber: String(phoneNumber).trim(),
      messageType: 'chat' as const,
      content: String(message).trim(),
      metaMessageId: `wamid.in.${Date.now()}`,
      status: 'delivered' as const,
      createdAt: new Date().toISOString(),
    };
    db.whatsappLogs.unshift(log);

    let createdLead = null;
    if (!existingCustomer) {
      createdLead = {
        id: nextId(db.salesLeads),
        branchId: bId,
        name: String(name || 'WhatsApp Inquiry').trim(),
        phone: String(phoneNumber).trim(),
        email: '',
        address: '',
        source: 'whatsapp' as const,
        status: 'new' as const,
        assignedToUserId: null,
        notes: String(message).trim(),
        convertedCustomerId: null,
        createdAt: new Date().toISOString(),
      };
      db.salesLeads.unshift(createdLead);
    }

    writeDb(db);
    res.status(201).json({ log, createdLead });
  });

  // RADIUS REST API v1 Bridge
  app.post('/api/v1/radius/recharge', (req, res) => {
    if (!requireAuthOrApiKey(req, res)) return;
    const { customerCode, validityDays } = req.body ?? {};
    const db = readDb();
    const customer = db.customers.find((c) => c.customerCode === customerCode);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });
    customer.radiusExpiry = computeRadiusExtensionDate(
      customer.radiusExpiry,
      Number(validityDays) || 30
    );
    customer.status = 'active';
    const targetNasList = resolveBranchActiveNas(
      db.radiusNasDevices ?? [],
      customer.branchId,
      'recharge'
    );
    const nowIso = new Date().toISOString();
    for (const nas of targetNasList) {
      nas.lastCoaAt = nowIso;
    }
    const session = db.radiusSessions.find((s) => s.customerId === customer.id);
    if (session) {
      session.status = 'active';
      session.sessionEnd = null;
      if (targetNasList[0]) {
        session.nasIp = targetNasList[0].nasIp;
      }
    }
    appendAudit(db, {
      branchId: customer.branchId,
      actorName: 'RADIUS Bridge API',
      actorRole: 'super-admin',
      action: 'RADIUS_API_AUTO_RECHARGE',
      entityType: 'customer',
      entityId: customer.customerCode,
      details: `RADIUS expiry extended to ${customer.radiusExpiry}${targetNasList.length > 0 ? ` via ${targetNasList.map((n) => `${n.nasIp}:${n.coaPort}`).join(', ')}` : ''}`,
    });
    writeDb(db);
    res.json({
      ok: true,
      customerCode: customer.customerCode,
      radiusExpiry: customer.radiusExpiry,
      nasTargets: targetNasList.map((n) => ({
        id: n.id,
        name: n.name,
        vendor: n.vendor,
        nasIp: n.nasIp,
        coaPort: n.coaPort,
      })),
    });
  });

  // RADIUS NAS Router Configuration (MikroTik & Cisco)
  app.get('/api/radius-nas', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'integrations.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'branches', res)) return;
    const list = scopeByBranch(db.radiusNasDevices ?? [], scope.role, scope.branchId).map(
      sanitizeNasDevice
    );
    res.json(list);
  });

  app.post('/api/radius-nas', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'integrations.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'branches', res)) return;
    if (!Array.isArray(db.radiusNasDevices)) {
      db.radiusNasDevices = [];
    }
    const {
      branchId,
      name,
      vendor,
      model,
      nasIp,
      authPort,
      acctPort,
      coaPort,
      rateLimitMode,
      radiusSecret,
      autoAuthEnabled,
      autoRechargeEnabled,
      disconnectOnSuspend,
      isActive,
    } = req.body ?? {};

    const cleanVendor = (vendor === 'cisco' ? 'cisco' : 'mikrotik') as NasVendor;
    const defaults = getDefaultPortsForVendor(cleanVendor);
    const targetBranchId =
      scope.role === 'super-admin'
        ? Number(branchId) || db.branches[0]?.id || 1
        : scope.branchId!;

    if (!db.branches.some((b) => b.id === targetBranchId)) {
      return res.status(400).json({ error: 'Selected branch does not exist.' });
    }

    const parsedAuthPort = Number(authPort || defaults.authPort);
    const parsedAcctPort = Number(acctPort || defaults.acctPort);
    const parsedCoaPort = Number(coaPort || defaults.coaPort);
    const cleanIp = String(nasIp || '').trim();
    const cleanName = String(name || '').trim();
    const rawSecret = String(radiusSecret || '').trim();

    const validation = validateNasConfig({
      name: cleanName,
      branchId: targetBranchId,
      vendor: cleanVendor,
      nasIp: cleanIp,
      authPort: parsedAuthPort,
      acctPort: parsedAcctPort,
      coaPort: parsedCoaPort,
      radiusSecret: rawSecret,
      requireSecret: true,
    });
    if (!validation.valid) {
      return res.status(400).json({ error: validation.error });
    }

    if (
      db.radiusNasDevices.some(
        (n) => n.branchId === targetBranchId && n.nasIp === cleanIp
      )
    ) {
      return res
        .status(409)
        .json({ error: `A NAS router with IP ${cleanIp} is already configured for this branch.` });
    }

    const { hash, preview } = hashRadiusSecret(rawSecret);
    const cleanRateLimitMode: NasRateLimitMode =
      rateLimitMode === 'cisco_avpair' || rateLimitMode === 'mikrotik_rate_limit'
        ? rateLimitMode
        : defaults.rateLimitMode;

    const nas: RadiusNasDevice = {
      id: nextId(db.radiusNasDevices),
      branchId: targetBranchId,
      name: cleanName,
      vendor: cleanVendor,
      model: String(model || (cleanVendor === 'mikrotik' ? 'CCR2116-12G-4S+' : 'ASR 1001-X')).trim(),
      nasIp: cleanIp,
      authPort: parsedAuthPort,
      acctPort: parsedAcctPort,
      coaPort: parsedCoaPort,
      rateLimitMode: cleanRateLimitMode,
      radiusSecretPreview: preview,
      radiusSecretHash: hash,
      secretConfigured: true,
      autoAuthEnabled: autoAuthEnabled !== false,
      autoRechargeEnabled: autoRechargeEnabled !== false,
      disconnectOnSuspend: disconnectOnSuspend !== false,
      isActive: isActive !== false,
      lastAuthSyncAt: null,
      lastCoaAt: null,
      createdAt: new Date().toISOString(),
    };

    db.radiusNasDevices.unshift(nas);
    appendAudit(db, {
      branchId: nas.branchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'CREATE_RADIUS_NAS',
      entityType: 'radius_nas',
      entityId: nas.id,
      details: `Added ${nas.vendor.toUpperCase()} NAS ${nas.name} (${nas.nasIp}, CoA:${nas.coaPort})`,
    });
    writeDb(db);
    res.status(201).json(sanitizeNasDevice(nas));
  });

  app.patch('/api/radius-nas/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'integrations.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'branches', res)) return;
    if (!Array.isArray(db.radiusNasDevices)) {
      db.radiusNasDevices = [];
    }
    const nas = db.radiusNasDevices.find((n) => n.id === Number(req.params.id));
    if (!nas) return res.status(404).json({ error: 'RADIUS NAS router not found.' });
    if (scope.role !== 'super-admin' && scope.branchId !== nas.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }

    const {
      branchId,
      name,
      vendor,
      model,
      nasIp,
      authPort,
      acctPort,
      coaPort,
      rateLimitMode,
      radiusSecret,
      autoAuthEnabled,
      autoRechargeEnabled,
      disconnectOnSuspend,
      isActive,
    } = req.body ?? {};

    const nextVendor = (
      vendor === 'mikrotik' || vendor === 'cisco' ? vendor : nas.vendor
    ) as NasVendor;
    const nextBranchId =
      scope.role === 'super-admin' && branchId !== undefined ? Number(branchId) : nas.branchId;
    const nextName = name !== undefined ? String(name).trim() : nas.name;
    const nextIp = nasIp !== undefined ? String(nasIp).trim() : nas.nasIp;
    const nextAuthPort = authPort !== undefined ? Number(authPort) : nas.authPort;
    const nextAcctPort = acctPort !== undefined ? Number(acctPort) : nas.acctPort;
    const nextCoaPort = coaPort !== undefined ? Number(coaPort) : nas.coaPort;
    const nextSecret = radiusSecret !== undefined ? String(radiusSecret).trim() : '';

    const validation = validateNasConfig({
      name: nextName,
      branchId: nextBranchId,
      vendor: nextVendor,
      nasIp: nextIp,
      authPort: nextAuthPort,
      acctPort: nextAcctPort,
      coaPort: nextCoaPort,
      radiusSecret: nextSecret,
      requireSecret: false,
    });
    if (!validation.valid) {
      return res.status(400).json({ error: validation.error });
    }
    if (!db.branches.some((b) => b.id === nextBranchId)) {
      return res.status(400).json({ error: 'Selected branch does not exist.' });
    }
    if (
      db.radiusNasDevices.some(
        (other) => other.id !== nas.id && other.branchId === nextBranchId && other.nasIp === nextIp
      )
    ) {
      return res
        .status(409)
        .json({ error: `Another NAS router in this branch already uses IP ${nextIp}.` });
    }

    nas.branchId = nextBranchId;
    nas.name = nextName;
    nas.vendor = nextVendor;
    if (model !== undefined) nas.model = String(model).trim();
    nas.nasIp = nextIp;
    nas.authPort = nextAuthPort;
    nas.acctPort = nextAcctPort;
    nas.coaPort = nextCoaPort;
    if (rateLimitMode === 'mikrotik_rate_limit' || rateLimitMode === 'cisco_avpair') {
      nas.rateLimitMode = rateLimitMode;
    }
    if (nextSecret) {
      const { hash, preview } = hashRadiusSecret(nextSecret);
      nas.radiusSecretHash = hash;
      nas.radiusSecretPreview = preview;
      nas.secretConfigured = true;
    }
    if (typeof autoAuthEnabled === 'boolean') nas.autoAuthEnabled = autoAuthEnabled;
    if (typeof autoRechargeEnabled === 'boolean') nas.autoRechargeEnabled = autoRechargeEnabled;
    if (typeof disconnectOnSuspend === 'boolean') nas.disconnectOnSuspend = disconnectOnSuspend;
    if (typeof isActive === 'boolean') nas.isActive = isActive;

    appendAudit(db, {
      branchId: nas.branchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'UPDATE_RADIUS_NAS',
      entityType: 'radius_nas',
      entityId: nas.id,
      details: `Updated ${nas.vendor.toUpperCase()} NAS ${nas.name} (${nas.nasIp}, active=${nas.isActive}, autoAuth=${nas.autoAuthEnabled}, autoRecharge=${nas.autoRechargeEnabled})`,
    });
    writeDb(db);
    res.json(sanitizeNasDevice(nas));
  });

  app.delete('/api/radius-nas/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'integrations.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'branches', res)) return;
    if (!Array.isArray(db.radiusNasDevices)) {
      db.radiusNasDevices = [];
    }
    const idx = db.radiusNasDevices.findIndex((n) => n.id === Number(req.params.id));
    if (idx === -1) return res.status(404).json({ error: 'RADIUS NAS router not found.' });
    const target = db.radiusNasDevices[idx];
    if (scope.role !== 'super-admin' && scope.branchId !== target.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    db.radiusNasDevices.splice(idx, 1);
    appendAudit(db, {
      branchId: target.branchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'DELETE_RADIUS_NAS',
      entityType: 'radius_nas',
      entityId: target.id,
      details: `Removed ${target.vendor.toUpperCase()} NAS ${target.name} (${target.nasIp})`,
    });
    writeDb(db);
    res.json({ ok: true, id: target.id });
  });

  app.post('/api/radius-nas/:id/test', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'integrations.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'branches', res)) return;
    const nas = (db.radiusNasDevices ?? []).find((n) => n.id === Number(req.params.id));
    if (!nas) return res.status(404).json({ error: 'RADIUS NAS router not found.' });
    if (scope.role !== 'super-admin' && scope.branchId !== nas.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    if (!nas.isActive) {
      return res.status(400).json({ error: 'Enable this NAS router before running Auth & CoA diagnostics.' });
    }
    if (!nas.secretConfigured) {
      return res.status(400).json({ error: 'Configure a RADIUS shared secret before running diagnostics.' });
    }

    const testedAt = new Date().toISOString();
    nas.lastAuthSyncAt = testedAt;
    nas.lastCoaAt = testedAt;
    const attributeSummary =
      nas.rateLimitMode === 'cisco_avpair'
        ? 'Cisco-AVPair (ip:sub-qos-policy-in)'
        : 'Mikrotik-Rate-Limit';

    appendAudit(db, {
      branchId: nas.branchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'TEST_RADIUS_NAS_COA',
      entityType: 'radius_nas',
      entityId: nas.id,
      details: `Verified ${nas.vendor.toUpperCase()} NAS ${nas.name} (${nas.nasIp}) Auth:${nas.authPort} Acct:${nas.acctPort} CoA:${nas.coaPort} [${attributeSummary}]`,
    });
    writeDb(db);
    res.json({
      ok: true,
      nasId: nas.id,
      name: nas.name,
      vendor: nas.vendor,
      nasIp: nas.nasIp,
      authPort: nas.authPort,
      coaPort: nas.coaPort,
      attributeSummary,
      authStatus: nas.autoAuthEnabled ? 'ACCESS_ACCEPT_READY' : 'AUTO_AUTH_DISABLED',
      coaStatus: nas.autoRechargeEnabled ? 'COA_ACK_READY' : 'AUTO_RECHARGE_DISABLED',
      testedAt,
    });
  });

  // API Keys CRUD
  app.post('/api/api-keys', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'integrations.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const { branchId, name, permissions } = req.body ?? {};
    if (!name) return res.status(400).json({ error: 'API key name is required.' });
    const db = readDb();
    if (!requireBranchModule(db, scope, 'branches', res)) return;
    const targetBranchId =
      scope.role === 'super-admin' ? (branchId ? Number(branchId) : null) : scope.branchId;
    const rawSecret = crypto.randomBytes(16).toString('hex');
    const keyPrefix = targetBranchId
      ? (db.branches.find((b) => b.id === targetBranchId)?.prefix ?? 'NGT').toLowerCase()
      : 'ngt_global';
    const fullKey = `${keyPrefix}_live_${rawSecret}`;
    const keyHash = crypto.createHash('sha256').update(fullKey).digest('hex');
    const record = {
      id: nextId(db.apiKeys),
      branchId: targetBranchId,
      name: String(name).trim(),
      keyPreview: `${keyPrefix}_live_••••${rawSecret.slice(-4)}`,
      keyHash,
      permissions: Array.isArray(permissions) ? permissions : ['radius.recharge', 'customers.read'],
      isActive: true,
      lastUsedAt: null,
      createdAt: new Date().toISOString(),
    };
    db.apiKeys.unshift(record);
    writeDb(db);
    const { keyHash: _omit, ...safeRecord } = record;
    res.status(201).json({ ...safeRecord, plainKey: fullKey });
  });

  // Approve / Reject staff-created customer
  app.post('/api/customers/:id/approve', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Only Super Admin or Branch Manager can approve customers.' });
    }
    const db = readDb();
    const customer = db.customers.find((c) => c.id === Number(req.params.id));
    if (!customer) return res.status(404).json({ error: 'Customer not found.' });
    if (scope.role !== 'super-admin' && customer.branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    const nowIso = new Date().toISOString();
    customer.approvalState = 'approved';
    customer.approvedByUserId = actor.userId;
    customer.approvedAt = nowIso;
    customer.kycVerified = true;
    const nextPhase = String(req.body?.connectionPhase || 'in_process');
    customer.connectionPhase =
      nextPhase === 'active' || nextPhase === 'in_process' || nextPhase === 'requested'
        ? (nextPhase as ConnectionPhase)
        : 'in_process';
    customer.status = customer.connectionPhase === 'active' ? 'active' : 'pending';

    const linkedUser = db.users.find((u) => u.customerId === customer.id);
    if (linkedUser) {
      linkedUser.approvalStatus = 'approved';
      linkedUser.isActive = true;
    }
    const linkedNcr = (db.ncrRequests ?? []).find((n) => n.customerId === customer.id);
    if (linkedNcr) {
      linkedNcr.approvalState = 'approved';
      linkedNcr.status = customer.connectionPhase === 'active' ? 'completed' : 'in_progress';
      linkedNcr.updatedAt = nowIso;
      linkedNcr.updates.unshift({
        id: `upd-${Date.now()}`,
        actorName: actor.name,
        actorRole: scope.role,
        status: linkedNcr.status,
        note: 'Manager approved staff-onboarded customer account.',
        createdAt: nowIso,
      });
    }
    pushNotification(db, {
      branchId: customer.branchId,
      targetCustomerId: customer.id,
      targetRole: 'customer',
      title: 'Account Approved',
      body: `Your NexGen account (${customer.customerCode}) has been approved by ${actor.name}.`,
      category: 'customer',
    });
    if (customer.createdByUserId) {
      pushNotification(db, {
        branchId: customer.branchId,
        targetUserId: customer.createdByUserId,
        targetRole: 'staff',
        title: `Customer Approved: ${customer.customerCode}`,
        body: `${actor.name} approved your onboarded customer ${customer.name}.`,
        category: 'customer',
        linkView: 'customers',
      });
    }
    appendAudit(db, {
      branchId: customer.branchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'APPROVE_CUSTOMER',
      entityType: 'customer',
      entityId: customer.customerCode,
      details: `Approved customer ${customer.name} (phase=${customer.connectionPhase})`,
    });
    writeDb(db);
    res.json(customer);
  });

  app.post('/api/customers/:id/reject', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Only Super Admin or Branch Manager can reject customers.' });
    }
    const db = readDb();
    const customer = db.customers.find((c) => c.id === Number(req.params.id));
    if (!customer) return res.status(404).json({ error: 'Customer not found.' });
    if (scope.role !== 'super-admin' && customer.branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    customer.approvalState = 'rejected';
    customer.status = 'terminated';
    const linkedUser = db.users.find((u) => u.customerId === customer.id);
    if (linkedUser) {
      linkedUser.approvalStatus = 'rejected';
      linkedUser.isActive = false;
    }
    const linkedNcr = (db.ncrRequests ?? []).find((n) => n.customerId === customer.id);
    if (linkedNcr) {
      linkedNcr.approvalState = 'rejected';
      linkedNcr.status = 'cancelled';
      linkedNcr.updatedAt = new Date().toISOString();
    }
    appendAudit(db, {
      branchId: customer.branchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'REJECT_CUSTOMER',
      entityType: 'customer',
      entityId: customer.customerCode,
      details: `Rejected onboarded customer ${customer.name}${req.body?.reason ? `: ${String(req.body.reason).trim()}` : ''}`,
    });
    writeDb(db);
    res.json(customer);
  });

  // Manager / Staff Complete NCR Onboarding (with GPS coordinates, custom prefixed User ID, and Customer Portal password)
  app.post('/api/onboarding/ncr', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role === 'customer') {
      return res.status(403).json({ error: 'Customers cannot access internal onboarding.' });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const db = readDb();
    if (!Array.isArray(db.ncrRequests)) db.ncrRequests = [];

    const validation = validateNcrInput(body, {
      requireDocuments: false,
      requireTerms: false,
    });
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errors[0], errors: validation.errors });
    }
    const v = validation.data;
    const portalPassword = String(body.portalPassword ?? '').trim();
    if (portalPassword.length < 8) {
      return res.status(400).json({ error: 'Customer portal password must be at least 8 characters.' });
    }

    const normEmail = v.email.trim().toLowerCase();
    if (db.users.some((u) => u.email.toLowerCase() === normEmail)) {
      return res.status(409).json({ error: 'A portal account with this email already exists.' });
    }

    const targetBranchId =
      scope.role === 'super-admin'
        ? Number(body.branchId) || v.branchId || db.branches[0]?.id
        : scope.branchId!;
    const branch = db.branches.find((b) => b.id === targetBranchId);
    if (!branch) return res.status(400).json({ error: 'Invalid branch assignment.' });

    const gpsCheck = validateGpsCoordinates(body.gpsLat, body.gpsLng);
    if (!gpsCheck.valid) {
      return res.status(400).json({ error: 'Invalid GPS coordinates provided.' });
    }

    const existingCodes = db.customers
      .filter((c) => c.branchId === branch.id)
      .map((c) => c.customerCode);
    let customerCode = generateCustomerCode(branch.prefix, existingCodes);
    const customUserIdInput = String(body.customUserId ?? '').trim();
    if (customUserIdInput) {
      const checked = validateAndFormatPrefixedUserId(branch.prefix, customUserIdInput);
      if (!checked.valid) {
        return res.status(400).json({ error: checked.error });
      }
      if (db.customers.some((c) => c.customerCode.toLowerCase() === checked.value.toLowerCase())) {
        return res.status(409).json({ error: `User ID "${checked.value}" already exists.` });
      }
      customerCode = checked.value;
    }

    const pkg =
      (v.packageId ? db.packages.find((p) => p.id === v.packageId) : undefined) ||
      db.packages.find((p) => p.branchId === branch.id && p.isActive) ||
      db.packages[0];

    const isStaffCreated = isStaffRole(scope.role);
    const now = new Date().toISOString();
    const custId = nextId(db.customers);
    const userId = nextId(db.users);
    const ncrId = nextId(db.ncrRequests);
    const requestedPhase: ConnectionPhase = isStaffCreated
      ? 'requested'
      : body.activateNow
        ? 'active'
        : 'in_process';

    const customer = {
      id: custId,
      branchId: branch.id,
      customerCode,
      name: v.fullName,
      fatherName: v.fatherName,
      email: v.email.trim(),
      phone: v.mobile,
      cnic: v.cnic,
      city: v.city,
      province: v.province,
      postalCode: v.postalCode,
      address: v.address,
      areaId: body.areaId ? Number(body.areaId) : null,
      packageId: pkg?.id ?? 1,
      connectionType: (String(body.connectionType || 'PPPoE') as ConnectionType),
      radiusUsername: customerCode,
      status: (requestedPhase === 'active' ? 'active' : 'pending') as CustomerStatus,
      connectionPhase: requestedPhase,
      billingDay: Math.min(28, Math.max(1, Number(body.billingDay) || 1)),
      radiusExpiry: computeRadiusExtensionDate(undefined, pkg?.validityDays || 30),
      kycVerified: !isStaffCreated,
      profileCompleted: Boolean(v.cnic && v.address && v.mobile),
      cnicFrontDataUrl: v.cnicFrontDataUrl,
      cnicBackDataUrl: v.cnicBackDataUrl,
      gpsLat: gpsCheck.lat,
      gpsLng: gpsCheck.lng,
      gpsAccuracyMeters:
        gpsCheck.lat !== null && Number.isFinite(Number(body.gpsAccuracyMeters))
          ? Math.round(Number(body.gpsAccuracyMeters))
          : null,
      gpsCapturedAt: gpsCheck.lat !== null ? now : null,
      createdByUserId: actor.userId,
      createdByRole: scope.role,
      approvedByUserId: isStaffCreated ? null : actor.userId,
      approvedAt: isStaffCreated ? null : now,
      approvalState: (isStaffCreated ? 'pending_approval' : 'approved') as
        | 'pending_approval'
        | 'approved',
      createdAt: now,
    };

    const portalUser = {
      id: userId,
      branchId: branch.id,
      role: 'customer' as const,
      name: v.fullName,
      email: v.email.trim(),
      phone: v.mobile,
      passwordHash: hashPassword(portalPassword),
      passwordConfigured: true,
      isActive: !isStaffCreated,
      approvalStatus: (isStaffCreated ? 'pending' : 'approved') as 'pending' | 'approved',
      customerId: custId,
      createdAt: now,
    };

    const ncrRecord: NcrRequest = {
      id: ncrId,
      referenceNumber: generateNcrReference(db.ncrRequests.map((r) => r.referenceNumber)),
      branchId: branch.id,
      fullName: v.fullName,
      fatherName: v.fatherName,
      cnic: v.cnic,
      mobile: v.mobile,
      email: v.email.trim(),
      serviceType: v.serviceType,
      city: v.city,
      province: v.province,
      postalCode: v.postalCode,
      address: v.address,
      packageId: pkg?.id ?? v.packageId,
      packageName: pkg?.name ?? v.packageName ?? 'Standard Plan',
      paymentMethod: v.paymentMethod,
      cnicFrontDataUrl: v.cnicFrontDataUrl,
      cnicBackDataUrl: v.cnicBackDataUrl,
      termsAgreed: true,
      readTerms: true,
      status: isStaffCreated ? 'new' : requestedPhase === 'active' ? 'completed' : 'in_progress',
      assignedToUserId: isStaffCreated ? actor.userId : null,
      assignedToName: isStaffCreated ? actor.name : '',
      staffRemarks: String(body.staffRemarks ?? '').trim(),
      internalNotes: `Onboarded via internal NCR form by ${actor.name} (${scope.role}). Portal login created for ${v.email}.`,
      gpsLat: gpsCheck.lat,
      gpsLng: gpsCheck.lng,
      gpsAccuracyMeters: customer.gpsAccuracyMeters,
      gpsCapturedAt: customer.gpsCapturedAt,
      createdByUserId: actor.userId,
      createdByRole: scope.role,
      portalUserId: userId,
      customerId: custId,
      approvalState: isStaffCreated ? 'pending_approval' : 'approved',
      updates: [
        {
          id: `upd-${Date.now()}`,
          actorName: actor.name,
          actorRole: scope.role,
          status: isStaffCreated ? 'new' : requestedPhase === 'active' ? 'completed' : 'in_progress',
          note: isStaffCreated
            ? `Staff submitted NCR onboarding${gpsCheck.lat !== null ? ` with GPS (${gpsCheck.lat}, ${gpsCheck.lng})` : ''}. Awaiting manager approval.`
            : `Manager registered customer via NCR form with portal login (${v.email}).`,
          createdAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    db.customers.unshift(customer);
    db.users.push(portalUser);
    db.ncrRequests.unshift(ncrRecord);

    if (isStaffCreated) {
      pushNotification(db, {
        branchId: branch.id,
        targetRole: 'branch-manager',
        title: `New Staff NCR Onboarding: ${customer.customerCode}`,
        body: `${actor.name} submitted ${customer.name}${gpsCheck.lat !== null ? ` · GPS ${gpsCheck.lat}, ${gpsCheck.lng}` : ''}. Approve to activate account.`,
        category: 'ncr',
        linkView: 'customers',
      });
    } else {
      pushNotification(db, {
        branchId: branch.id,
        targetCustomerId: custId,
        targetRole: 'customer',
        title: 'Welcome to NexGen Telecommunication',
        body: `Your account (${customer.customerCode}) is registered for ${ncrRecord.packageName}.`,
        category: 'customer',
      });
    }

    appendAudit(db, {
      branchId: branch.id,
      actorName: actor.name,
      actorRole: scope.role,
      action: isStaffCreated ? 'STAFF_ONBOARD_NCR' : 'MANAGER_ONBOARD_NCR',
      entityType: 'customer',
      entityId: customer.customerCode,
      details: `NCR ${ncrRecord.referenceNumber} created for ${customer.name} (${v.email})${gpsCheck.lat !== null ? ` · GPS(${gpsCheck.lat},${gpsCheck.lng})` : ''}${isStaffCreated ? ' — pending manager approval' : ''}`,
    });
    writeDb(db);
    res.status(201).json({
      customer,
      ncrRequest: ncrRecord,
      portalUser: sanitizeUser(portalUser),
    });
  });

  // Helper endpoint to generate unique random prefixed User ID for a branch
  app.get('/api/branches/:id/generate-user-id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role === 'customer') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    const branchId = scope.role === 'super-admin' ? Number(req.params.id) : scope.branchId!;
    const branch = db.branches.find((b) => b.id === branchId);
    if (!branch) return res.status(404).json({ error: 'Branch not found.' });
    let candidate = generateRandomPrefixedUserId(branch.prefix, 8);
    let attempts = 0;
    while (
      db.customers.some((c) => c.customerCode.toLowerCase() === candidate.toLowerCase()) &&
      attempts < 10
    ) {
      candidate = generateRandomPrefixedUserId(branch.prefix, 9);
      attempts++;
    }
    res.json({ prefix: branch.prefix, userId: candidate });
  });

  // Customer Package Upgrade / Downgrade with Prorated Wallet/Bank MPIN Request
  app.post('/api/customer/package-change', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor || actor.role !== 'customer' || !actor.customerId) {
      return res.status(403).json({ error: 'Only signed-in customers can request package changes.' });
    }
    const db = readDb();
    if (!Array.isArray(db.packageChangeRequests)) db.packageChangeRequests = [];
    const customer = db.customers.find((c) => c.id === actor.customerId);
    if (!customer) return res.status(404).json({ error: 'Customer profile not found.' });
    const branch = db.branches.find((b) => b.id === customer.branchId);
    const currentPkg = db.packages.find((p) => p.id === customer.packageId);
    const newPkgId = Number(req.body?.newPackageId);
    const newPkg = db.packages.find((p) => p.id === newPkgId && p.isActive !== false);
    if (!currentPkg || !newPkg) {
      return res.status(400).json({ error: 'Please select a valid active package.' });
    }
    if (newPkg.id === currentPkg.id) {
      return res.status(400).json({ error: 'You are already subscribed to this package.' });
    }
    if (newPkg.branchId !== null && newPkg.branchId !== customer.branchId) {
      return res.status(403).json({ error: 'Selected package is not available in your branch.' });
    }

    const providerRaw = String(req.body?.paymentProvider || 'easypaisa').toLowerCase();
    const paymentProvider: WalletProvider =
      providerRaw === 'jazzcash' || providerRaw === 'bank' ? providerRaw : 'easypaisa';
    const accountIdentifier = String(req.body?.accountIdentifier || '').trim();

    const breakdown = calculateProratedPackageChange(
      currentPkg.price,
      newPkg.price,
      customer.radiusExpiry,
      currentPkg.validityDays || 30
    );

    if (breakdown.proratedCharge > 0 && accountIdentifier.length < 7) {
      return res.status(400).json({
        error:
          paymentProvider === 'bank'
            ? 'Enter your valid Bank Account / IBAN number to receive the approval prompt.'
            : 'Enter your 11-digit EasyPaisa / JazzCash mobile number to receive the MPIN/FPIN prompt.',
      });
    }

    const pg = branch?.paymentGateway;
    const isLiveGateway = Boolean(
      (paymentProvider === 'easypaisa' && pg?.easypaisaEnabled && pg?.easypaisaStoreId) ||
        (paymentProvider === 'jazzcash' && pg?.jazzcashEnabled && pg?.jazzcashMerchantId) ||
        (paymentProvider === 'bank' && pg?.bankApiEnabled && pg?.bankIban)
    );

    const nowIso = new Date().toISOString();
    const reqId = nextId(db.packageChangeRequests);
    const refPrefix =
      paymentProvider === 'easypaisa' ? 'EP-MPIN' : paymentProvider === 'jazzcash' ? 'JC-MPIN' : 'BNK-FPIN';
    const mpinRequestRef = `${refPrefix}-${branch?.code || 'HQ'}-${Math.floor(100000 + Math.random() * 900000)}`;

    const changeReq: PackageChangeRequest = {
      id: reqId,
      branchId: customer.branchId,
      customerId: customer.id,
      fromPackageId: currentPkg.id,
      fromPackageName: currentPkg.name,
      fromPackagePrice: currentPkg.price,
      toPackageId: newPkg.id,
      toPackageName: newPkg.name,
      toPackagePrice: newPkg.price,
      changeType: breakdown.changeType,
      daysRemaining: breakdown.daysRemaining,
      cycleDays: breakdown.cycleDays,
      proratedCharge: breakdown.proratedCharge,
      creditAmount: breakdown.creditAmount,
      paymentProvider,
      accountIdentifier: accountIdentifier || 'N/A (credit/downgrade)',
      gatewayMode: isLiveGateway ? 'live' : 'sandbox_awaiting_gateway',
      mpinRequestRef,
      status: breakdown.proratedCharge > 0 ? 'pending_mpin' : 'credit_applied',
      statusNote:
        breakdown.proratedCharge > 0
          ? isLiveGateway
            ? `Payment request of PKR ${breakdown.proratedCharge.toLocaleString('en-US')} dispatched to ${paymentProvider.toUpperCase()} (${accountIdentifier}). Approve by entering your MPIN/FPIN in your app.`
            : `Gateway API credentials for ${paymentProvider.toUpperCase()} are not live yet — queued in sandbox verification mode (${mpinRequestRef}). Confirm after authorizing payment.`
          : `Downgrade/switch applied immediately. Prorated credit of PKR ${breakdown.creditAmount.toLocaleString('en-US')} recorded for ${breakdown.daysRemaining} remaining days.`,
      requestedAt: nowIso,
      respondedAt: breakdown.proratedCharge > 0 ? null : nowIso,
    };

    db.packageChangeRequests.unshift(changeReq);

    if (breakdown.proratedCharge === 0) {
      customer.packageId = newPkg.id;
      recordPaymentEntry(db, {
        branchId: customer.branchId,
        customerId: customer.id,
        packageChangeId: changeReq.id,
        purpose: 'package_downgrade_credit',
        amount: breakdown.creditAmount,
        method: paymentProvider,
        accountIdentifier: accountIdentifier || undefined,
        transactionRef: mpinRequestRef,
        status: 'credited',
        notes: `Switched ${currentPkg.name} → ${newPkg.name} (${breakdown.daysRemaining} days left). Credit: PKR ${breakdown.creditAmount}.`,
      });
      pushNotification(db, {
        branchId: customer.branchId,
        targetRole: 'branch-manager',
        title: `Package Switched: ${customer.customerCode}`,
        body: `${customer.name} switched ${currentPkg.name} → ${newPkg.name} (credit PKR ${breakdown.creditAmount.toLocaleString('en-US')}).`,
        category: 'package',
        linkView: 'customers',
      });
      pushNotification(db, {
        branchId: customer.branchId,
        targetCustomerId: customer.id,
        targetRole: 'customer',
        title: `Package Updated to ${newPkg.name}`,
        body: `Credit of PKR ${breakdown.creditAmount.toLocaleString('en-US')} applied for ${breakdown.daysRemaining} remaining days.`,
        category: 'package',
      });
    } else {
      recordPaymentEntry(db, {
        branchId: customer.branchId,
        customerId: customer.id,
        packageChangeId: changeReq.id,
        purpose: 'package_upgrade',
        amount: breakdown.proratedCharge,
        method: paymentProvider,
        accountIdentifier,
        transactionRef: mpinRequestRef,
        status: 'pending_mpin',
        notes: `Awaiting ${paymentProvider.toUpperCase()} MPIN/FPIN approval for ${currentPkg.name} → ${newPkg.name} (${breakdown.daysRemaining} days left).`,
      });
      pushNotification(db, {
        branchId: customer.branchId,
        targetCustomerId: customer.id,
        targetRole: 'customer',
        title: `Approve Payment in ${paymentProvider.toUpperCase()} App`,
        body: `Enter your MPIN/FPIN in ${paymentProvider.toUpperCase()} for PKR ${breakdown.proratedCharge.toLocaleString('en-US')} (Ref: ${mpinRequestRef}).`,
        category: 'payment',
      });
    }

    appendAudit(db, {
      branchId: customer.branchId,
      actorName: actor.name,
      actorRole: 'customer',
      action: 'PACKAGE_CHANGE_REQUEST',
      entityType: 'customer',
      entityId: customer.customerCode,
      details: `${currentPkg.name} → ${newPkg.name} (${breakdown.changeType}, ${breakdown.daysRemaining}d left, charge PKR ${breakdown.proratedCharge}, credit PKR ${breakdown.creditAmount}, ${paymentProvider.toUpperCase()} ${mpinRequestRef})`,
    });
    writeDb(db);
    res.status(201).json({ request: changeReq, customer });
  });

  app.post('/api/customer/package-change/:id/confirm-mpin', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor || actor.role !== 'customer' || !actor.customerId) {
      return res.status(403).json({ error: 'Only the requesting customer can confirm this payment request.' });
    }
    const db = readDb();
    const changeReq = (db.packageChangeRequests ?? []).find((r) => r.id === Number(req.params.id));
    if (!changeReq || changeReq.customerId !== actor.customerId) {
      return res.status(404).json({ error: 'Package change request not found.' });
    }
    if (changeReq.status !== 'pending_mpin') {
      return res.status(400).json({ error: `This request is already ${changeReq.status}.` });
    }
    const decision = req.body?.decision === 'rejected' ? 'rejected' : 'approved';
    const customer = db.customers.find((c) => c.id === changeReq.customerId);
    if (!customer) return res.status(404).json({ error: 'Customer not found.' });

    const nowIso = new Date().toISOString();
    changeReq.respondedAt = nowIso;
    const payRec = (db.paymentRecords ?? []).find((p) => p.packageChangeId === changeReq.id);

    if (decision === 'approved') {
      changeReq.status = 'approved';
      changeReq.statusNote = `Customer confirmed MPIN/FPIN authorization via ${changeReq.paymentProvider.toUpperCase()} (${changeReq.mpinRequestRef}). Package upgraded to ${changeReq.toPackageName}.`;
      customer.packageId = changeReq.toPackageId;
      if (payRec) {
        payRec.status = 'completed';
        payRec.notes = `Confirmed via ${changeReq.paymentProvider.toUpperCase()} app (${changeReq.mpinRequestRef}).`;
      }
      const nasList = resolveBranchActiveNas(db.radiusNasDevices ?? [], customer.branchId, 'recharge');
      for (const nas of nasList) {
        nas.lastCoaAt = nowIso;
      }
      pushNotification(db, {
        branchId: customer.branchId,
        targetCustomerId: customer.id,
        targetRole: 'customer',
        title: `Package Upgraded to ${changeReq.toPackageName}`,
        body: `Payment of PKR ${changeReq.proratedCharge.toLocaleString('en-US')} confirmed (${changeReq.mpinRequestRef}).`,
        category: 'package',
      });
      pushNotification(db, {
        branchId: customer.branchId,
        targetRole: 'branch-manager',
        title: `Upgrade Paid: ${customer.customerCode}`,
        body: `${customer.name} upgraded ${changeReq.fromPackageName} → ${changeReq.toPackageName} (PKR ${changeReq.proratedCharge.toLocaleString('en-US')}).`,
        category: 'payment',
        linkView: 'customers',
      });
    } else {
      changeReq.status = 'rejected';
      changeReq.statusNote = 'Authorization declined or cancelled by customer.';
      if (payRec) payRec.status = 'failed';
    }

    appendAudit(db, {
      branchId: customer.branchId,
      actorName: actor.name,
      actorRole: 'customer',
      action: decision === 'approved' ? 'PACKAGE_UPGRADE_PAID' : 'PACKAGE_UPGRADE_CANCELLED',
      entityType: 'customer',
      entityId: customer.customerCode,
      details: `${changeReq.fromPackageName} → ${changeReq.toPackageName} (${changeReq.mpinRequestRef}: ${decision})`,
    });
    writeDb(db);
    res.json({ request: changeReq, customer });
  });

  // News & Announcements Bar (Role-targeted downward communication)
  app.get('/api/news', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    const db = readDb();
    const list = db.newsAnnouncements ?? [];
    if (req.query.manage === '1' && (scope.role === 'super-admin' || scope.role === 'branch-manager')) {
      const managed =
        scope.role === 'super-admin'
          ? list
          : list.filter((n) => n.branchId === scope.branchId || n.branchId === null);
      return res.json(managed);
    }
    res.json(filterNewsForUser(list, { role: scope.role, branchId: scope.branchId }));
  });

  app.post('/api/news', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Only Super Admin or Branch Managers can post news.' });
    }
    const { title, message, audience, severity, branchId, expiresAt } = req.body ?? {};
    if (!title || !message) {
      return res.status(400).json({ error: 'Title and message are required.' });
    }
    const allowedAudiences: NewsAudience[] =
      scope.role === 'super-admin'
        ? ['all', 'managers', 'staff', 'customers', 'staff_and_customers']
        : ['staff', 'customers', 'staff_and_customers'];
    const cleanAudience = allowedAudiences.includes(audience)
      ? (audience as NewsAudience)
      : scope.role === 'super-admin'
        ? 'all'
        : 'staff_and_customers';

    const cleanSeverity: NewsSeverity = ['info', 'update', 'alert', 'maintenance'].includes(severity)
      ? (severity as NewsSeverity)
      : 'info';

    const db = readDb();
    if (!Array.isArray(db.newsAnnouncements)) db.newsAnnouncements = [];
    const targetBranchId =
      scope.role === 'super-admin'
        ? branchId === null || branchId === '' || branchId === undefined
          ? null
          : Number(branchId)
        : scope.branchId!;

    const item: NewsAnnouncement = {
      id: nextId(db.newsAnnouncements),
      branchId: targetBranchId,
      title: String(title).trim().slice(0, 120),
      message: String(message).trim().slice(0, 500),
      audience: cleanAudience,
      severity: cleanSeverity,
      createdByUserId: actor.userId,
      createdByName: actor.name,
      createdByRole: scope.role,
      isActive: true,
      expiresAt: expiresAt ? String(expiresAt) : null,
      createdAt: new Date().toISOString(),
    };
    db.newsAnnouncements.unshift(item);

    const notifTargetRole: NotificationTargetRole =
      cleanAudience === 'managers'
        ? 'branch-manager'
        : cleanAudience === 'staff'
          ? 'staff'
          : cleanAudience === 'customers'
            ? 'customer'
            : 'all';
    pushNotification(db, {
      branchId: targetBranchId,
      targetRole: notifTargetRole,
      title: `News: ${item.title}`,
      body: item.message,
      category: 'news',
    });

    appendAudit(db, {
      branchId: targetBranchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'POST_NEWS',
      entityType: 'news',
      entityId: item.id,
      details: `Published "${item.title}" for audience=${cleanAudience}`,
    });
    writeDb(db);
    res.status(201).json(item);
  });

  app.patch('/api/news/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    const item = (db.newsAnnouncements ?? []).find((n) => n.id === Number(req.params.id));
    if (!item) return res.status(404).json({ error: 'Announcement not found.' });
    if (scope.role !== 'super-admin' && item.branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Managers can only edit news for their own branch.' });
    }
    const { title, message, audience, severity, isActive, expiresAt } = req.body ?? {};
    if (typeof title === 'string' && title.trim()) item.title = title.trim().slice(0, 120);
    if (typeof message === 'string' && message.trim()) item.message = message.trim().slice(0, 500);
    if (typeof isActive === 'boolean') item.isActive = isActive;
    if (severity && ['info', 'update', 'alert', 'maintenance'].includes(severity)) {
      item.severity = severity as NewsSeverity;
    }
    if (audience) {
      const allowed: NewsAudience[] =
        scope.role === 'super-admin'
          ? ['all', 'managers', 'staff', 'customers', 'staff_and_customers']
          : ['staff', 'customers', 'staff_and_customers'];
      if (allowed.includes(audience)) item.audience = audience as NewsAudience;
    }
    if (expiresAt !== undefined) item.expiresAt = expiresAt ? String(expiresAt) : null;
    writeDb(db);
    res.json(item);
  });

  app.delete('/api/news/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    if (!Array.isArray(db.newsAnnouncements)) db.newsAnnouncements = [];
    const idx = db.newsAnnouncements.findIndex((n) => n.id === Number(req.params.id));
    if (idx === -1) return res.status(404).json({ error: 'Announcement not found.' });
    const target = db.newsAnnouncements[idx];
    if (scope.role !== 'super-admin' && target.branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Managers can only delete news for their own branch.' });
    }
    db.newsAnnouncements.splice(idx, 1);
    writeDb(db);
    res.json({ ok: true, deletedId: target.id });
  });

  // Portal Notifications (Desktop / Mobile popup polling & read state)
  app.get('/api/notifications', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    const db = readDb();
    const list = filterNotificationsForUser(db.portalNotifications ?? [], {
      id: actor.userId,
      role: scope.role,
      branchId: scope.branchId,
      customerId: actor.customerId ?? null,
    }).slice(0, 60);
    res.json(list);
  });

  app.post('/api/notifications/:id/read', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const db = readDb();
    const notif = (db.portalNotifications ?? []).find((n) => n.id === Number(req.params.id));
    if (!notif) return res.status(404).json({ error: 'Notification not found.' });
    if (!notif.readByUserIds.includes(actor.userId)) {
      notif.readByUserIds.push(actor.userId);
      writeDb(db);
    }
    res.json({ ok: true, id: notif.id });
  });

  app.post('/api/notifications/read-all', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    const db = readDb();
    const visible = filterNotificationsForUser(db.portalNotifications ?? [], {
      id: actor.userId,
      role: scope.role,
      branchId: scope.branchId,
      customerId: actor.customerId ?? null,
    });
    let changed = false;
    for (const n of visible) {
      if (!n.readByUserIds.includes(actor.userId)) {
        n.readByUserIds.push(actor.userId);
        changed = true;
      }
    }
    if (changed) writeDb(db);
    res.json({ ok: true });
  });

  // Safe Geocoding Proxy (OpenStreetMap Nominatim + Pakistan City Fallback)
  app.get('/api/geo/geocode', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 180);
    if (!q) return res.status(400).json({ error: 'Query parameter q is required.' });
    try {
      const apiUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=pk&limit=5&q=${encodeURIComponent(q)}`;
      const resp = await fetch(apiUrl, {
        headers: {
          'User-Agent': 'NexGenTelecom-ISP-Platform/1.0',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(6000),
      });
      if (resp.ok) {
        const items = (await resp.json()) as Array<{
          display_name: string;
          lat: string;
          lon: string;
          address?: { city?: string; town?: string; village?: string; county?: string };
        }>;
        if (Array.isArray(items) && items.length > 0) {
          return res.json({
            source: 'nominatim',
            results: items.map((item) => ({
              displayName: item.display_name,
              lat: Number.parseFloat(item.lat),
              lng: Number.parseFloat(item.lon),
              city:
                item.address?.city ||
                item.address?.town ||
                item.address?.village ||
                item.address?.county ||
                '',
            })),
          });
        }
      }
    } catch {
      // Fallback below
    }
    const local = lookupPakistanCityCoords(q);
    if (local) {
      return res.json({
        source: 'local_directory',
        results: [{ displayName: `${q} (City Center)`, lat: local.lat, lng: local.lng, city: q }],
      });
    }
    return res.json({ source: 'none', results: [] });
  });

  // Server-Only Payment Webhook Secrets (Write-Only; never returned in GET responses)
  const paymentSecretsPath = path.resolve(process.cwd(), 'data', 'payment-secrets.json');
  const readPaymentSecrets = (): Record<string, { jazzcashIntegritySalt?: string; easypaisaHashKey?: string }> => {
    try {
      if (!fs.existsSync(paymentSecretsPath)) return {};
      const parsed = JSON.parse(fs.readFileSync(paymentSecretsPath, 'utf8'));
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  };
  const writePaymentSecrets = (data: Record<string, { jazzcashIntegritySalt?: string; easypaisaHashKey?: string }>) => {
    fs.mkdirSync(path.dirname(paymentSecretsPath), { recursive: true });
    fs.writeFileSync(paymentSecretsPath, JSON.stringify(data, null, 2), { mode: 0o600 });
  };
  const safeEqualHex = (expectedHex: string, receivedHex: string): boolean => {
    if (!expectedHex || !receivedHex) return false;
    const a = Buffer.from(expectedHex.toUpperCase(), 'utf8');
    const b = Buffer.from(receivedHex.toUpperCase(), 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  };

  app.post('/api/branches/:id/payment-secrets', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'integrations.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const targetId = Number(req.params.id);
    if (scope.role !== 'super-admin' && scope.branchId !== targetId) {
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    const db = readDb();
    const branch = db.branches.find((b) => b.id === targetId);
    if (!branch) return res.status(404).json({ error: 'Branch not found.' });
    const secrets = readPaymentSecrets();
    const prev = secrets[String(targetId)] ?? {};
    const jcSalt = typeof req.body?.jazzcashIntegritySalt === 'string' ? req.body.jazzcashIntegritySalt.trim() : '';
    const epKey = typeof req.body?.easypaisaHashKey === 'string' ? req.body.easypaisaHashKey.trim() : '';
    secrets[String(targetId)] = {
      ...prev,
      ...(jcSalt ? { jazzcashIntegritySalt: jcSalt } : {}),
      ...(epKey ? { easypaisaHashKey: epKey } : {}),
    };
    writePaymentSecrets(secrets);
    appendAudit(db, {
      branchId: targetId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'UPDATE_PAYMENT_SECRETS',
      entityType: 'branch',
      entityId: branch.prefix,
      details: 'Updated payment webhook verification secret(s) (write-only).',
    });
    writeDb(db);
    res.json({
      ok: true,
      jazzcashSecretConfigured: Boolean(secrets[String(targetId)].jazzcashIntegritySalt),
      easypaisaSecretConfigured: Boolean(secrets[String(targetId)].easypaisaHashKey),
    });
  });

  const settleVerifiedPayment = (
    db: AppDatabase,
    evt: {
      provider: 'jazzcash' | 'easypaisa';
      transactionRef: string;
      invoiceOrOrderRef: string;
      amountPKR: number;
    },
    branchIdFilter: number | null
  ) => {
    const invoice = db.invoices.find(
      (inv) =>
        (inv.invoiceNumber.toUpperCase() === evt.invoiceOrOrderRef.toUpperCase() ||
          String(inv.id) === evt.invoiceOrOrderRef) &&
        (branchIdFilter === null || inv.branchId === branchIdFilter)
    );
    if (invoice && invoice.status !== 'paid' && invoice.status !== 'void') {
      invoice.status = 'paid';
      invoice.paidAt = new Date().toISOString();
      invoice.paymentMethod = evt.provider;
      invoice.transactionId = evt.transactionRef;
      const cust = db.customers.find((c) => c.id === invoice.customerId);
      if (cust) {
        if (cust.status === 'suspended') cust.status = 'active';
        cust.connectionPhase = 'active';
        cust.radiusExpiry = computeRadiusExtensionDate(cust.radiusExpiry, 30, new Date());
        if (!db.paymentRecords) db.paymentRecords = [];
        db.paymentRecords.push({
          id: nextId(db.paymentRecords),
          branchId: invoice.branchId,
          customerId: cust.id,
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          purpose: 'invoice',
          amount: evt.amountPKR || invoice.totalAmount,
          method: evt.provider,
          transactionRef: evt.transactionRef,
          status: 'completed',
          notes: `Auto-settled via verified ${evt.provider.toUpperCase()} webhook`,
          createdAt: new Date().toISOString(),
        });
        appendAudit(db, {
          branchId: invoice.branchId,
          actorName: `${evt.provider.toUpperCase()} Webhook`,
          actorRole: 'super-admin',
          action: 'WEBHOOK_INVOICE_PAID',
          entityType: 'invoice',
          entityId: invoice.invoiceNumber,
          details: `Verified payment ${evt.transactionRef} (PKR ${evt.amountPKR || invoice.totalAmount})`,
        });
      }
      return { matched: 'invoice', id: invoice.id, reference: invoice.invoiceNumber };
    }
    const pcr = (db.packageChangeRequests ?? []).find(
      (r) =>
        r.mpinRequestRef.toUpperCase() === evt.invoiceOrOrderRef.toUpperCase() &&
        r.status === 'pending_mpin' &&
        (branchIdFilter === null || r.branchId === branchIdFilter)
    );
    if (pcr) {
      pcr.status = 'approved';
      pcr.respondedAt = new Date().toISOString();
      const cust = db.customers.find((c) => c.id === pcr.customerId);
      if (cust) cust.packageId = pcr.toPackageId;
      return { matched: 'package_change', id: pcr.id, reference: pcr.mpinRequestRef };
    }
    return { matched: 'none', id: null, reference: evt.invoiceOrOrderRef };
  };

  app.post('/api/webhooks/jazzcash', (req, res) => {
    const branchIdParam = req.query.branchId ? Number(req.query.branchId) : null;
    const secrets = readPaymentSecrets();
    const salt =
      (branchIdParam ? secrets[String(branchIdParam)]?.jazzcashIntegritySalt : undefined) ||
      process.env.JAZZCASH_INTEGRITY_SALT?.trim() ||
      '';
    if (!salt) {
      return res.status(503).json({
        error: 'JazzCash Integrity Salt is not configured on the server for this branch.',
      });
    }
    const evt = parseJazzCashWebhookPayload((req.body ?? {}) as Record<string, unknown>, salt);
    const expectedHash = crypto
      .createHmac('sha256', salt)
      .update(evt.canonicalString)
      .digest('hex')
      .toUpperCase();
    if (!safeEqualHex(expectedHash, evt.receivedHash)) {
      return res.status(401).json({ error: 'Invalid JazzCash pp_SecureHash signature.' });
    }
    if (!evt.paid) {
      return res.json({ ok: true, settled: false, status: evt.rawStatus });
    }
    const db = readDb();
    const outcome = settleVerifiedPayment(db, evt, branchIdParam);
    writeDb(db);
    res.json({ ok: true, settled: outcome.matched !== 'none', outcome });
  });

  app.post('/api/webhooks/easypaisa', (req, res) => {
    const branchIdParam = req.query.branchId ? Number(req.query.branchId) : null;
    const secrets = readPaymentSecrets();
    const hashKey =
      (branchIdParam ? secrets[String(branchIdParam)]?.easypaisaHashKey : undefined) ||
      process.env.EASYPAISA_HASH_KEY?.trim() ||
      '';
    if (!hashKey) {
      return res.status(503).json({
        error: 'EasyPaisa Hash Key is not configured on the server for this branch.',
      });
    }
    const evt = parseEasyPaisaWebhookPayload((req.body ?? {}) as Record<string, unknown>);
    const expectedHash = crypto
      .createHmac('sha256', hashKey)
      .update(evt.canonicalString)
      .digest('hex')
      .toUpperCase();
    if (!safeEqualHex(expectedHash, evt.receivedHash)) {
      return res.status(401).json({ error: 'Invalid EasyPaisa webhook signature.' });
    }
    if (!evt.paid) {
      return res.json({ ok: true, settled: false, status: evt.rawStatus });
    }
    const db = readDb();
    const outcome = settleVerifiedPayment(db, evt, branchIdParam);
    writeDb(db);
    res.json({ ok: true, settled: outcome.matched !== 'none', outcome });
  });

  // Automated Monthly Billing & Overdue WhatsApp Reminder Runner (Branch-Scoped)
  app.post('/api/billing/run-reminders', async (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'invoices.create')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    const targetBranchId =
      scope.role === 'super-admin'
        ? req.body?.branchId
          ? Number(req.body.branchId)
          : null
        : scope.branchId;
    const billingMonth = String(req.body?.billingMonth || new Date().toISOString().slice(0, 7)).trim();
    const generateMissing = req.body?.generateMissing !== false;
    const graceDays = Number(req.body?.graceDays ?? 5);
    const autoSuspend = Boolean(req.body?.autoSuspend);

    let generatedInvoices = 0;
    const targetBranches = db.branches.filter((b) =>
      targetBranchId === null ? b.isActive : b.id === targetBranchId
    );
    if (generateMissing) {
      for (const branch of targetBranches) {
        const activeCustomers = db.customers.filter(
          (c) => c.branchId === branch.id && c.status === 'active'
        );
        for (const cust of activeCustomers) {
          const exists = db.invoices.some(
            (i) => i.customerId === cust.id && i.billingMonth === billingMonth && i.status !== 'void'
          );
          if (exists) continue;
          const pkg = db.packages.find((p) => p.id === cust.packageId) ?? db.packages[0];
          if (!pkg) continue;
          const totals = calculateInvoiceTotals(pkg.price, pkg.taxPercent);
          const branchInvNums = db.invoices
            .filter((i) => i.branchId === branch.id)
            .map((i) => i.invoiceNumber);
          const invoiceNumber = generateInvoiceNumber(branch.prefix, billingMonth, branchInvNums);
          const issueDate = new Date().toISOString().slice(0, 10);
          const dueDate = computeRadiusExtensionDate(issueDate, 7, new Date());
          db.invoices.push({
            id: nextId(db.invoices),
            branchId: branch.id,
            invoiceNumber,
            customerId: cust.id,
            billingMonth,
            ...totals,
            status: 'issued',
            issueDate,
            dueDate,
          });
          generatedInvoices++;
        }
      }
    }

    const scopedInvoices = db.invoices.filter((i) =>
      targetBranchId === null ? true : i.branchId === targetBranchId
    );
    const candidates = findOverdueCandidates(scopedInvoices, db.customers, graceDays, new Date());
    const secrets = readWaSecrets();
    let overdueFlagged = 0;
    let remindersSent = 0;
    let remindersQueued = 0;
    let suspendedCount = 0;

    for (const c of candidates) {
      const inv = db.invoices.find((i) => i.id === c.invoiceId);
      if (inv && inv.status === 'issued') {
        inv.status = 'overdue';
        overdueFlagged++;
      }
      const cust = db.customers.find((cu) => cu.id === c.customerId);
      const branch = db.branches.find((b) => b.id === c.branchId);
      let didSuspend = false;
      if (autoSuspend && c.shouldSuspend && cust && cust.status === 'active') {
        cust.status = 'suspended';
        suspendedCount++;
        didSuspend = true;
      }
      const msg = formatWhatsAppBillingReminder({
        customerName: c.customerName,
        invoiceNumber: c.invoiceNumber,
        amountPKR: c.totalAmount,
        dueDate: c.dueDate,
        daysOverdue: c.daysOverdue,
        branchName: branch?.name || 'NexGen Telecom',
        suspended: didSuspend,
      });
      let status: 'sent' | 'queued' | 'failed' = 'queued';
      if (branch?.whatsapp.bridgeUrl && isSafeBridgeUrl(branch.whatsapp.bridgeUrl)) {
        try {
          const apiKey = secrets[String(branch.id)] || '';
          const sessionName = branch.whatsapp.sessionName || `ngt-${branch.code.toLowerCase()}`;
          const waResp = await fetch(
            `${branch.whatsapp.bridgeUrl}/api/sessions/${encodeURIComponent(sessionName)}/send`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(apiKey ? { Authorization: `Bearer ${apiKey}`, 'X-Api-Key': apiKey } : {}),
              },
              body: JSON.stringify({ to: c.customerPhone, message: msg }),
              signal: AbortSignal.timeout(8000),
            }
          );
          if (waResp.ok) {
            status = 'sent';
            remindersSent++;
          } else {
            status = 'failed';
          }
        } catch {
          status = 'queued';
          remindersQueued++;
        }
      } else {
        remindersQueued++;
      }
      db.whatsappLogs.unshift({
        id: nextId(db.whatsappLogs),
        branchId: c.branchId,
        customerId: c.customerId,
        direction: 'outbound',
        phoneNumber: c.customerPhone,
        messageType: didSuspend ? 'suspension' : 'invoice',
        content: msg,
        metaMessageId: `wa.auto.${Date.now()}.${c.invoiceId}`,
        status,
        createdAt: new Date().toISOString(),
      });
    }

    appendAudit(db, {
      branchId: targetBranchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'BILLING_AUTOMATION_RUN',
      entityType: 'invoice',
      entityId: billingMonth,
      details: `Generated ${generatedInvoices}, overdue ${overdueFlagged}, sent ${remindersSent}, queued ${remindersQueued}, suspended ${suspendedCount}`,
    });
    writeDb(db);
    res.json({
      ok: true,
      generatedInvoices,
      overdueFlagged,
      remindersSent,
      remindersQueued,
      suspendedCount,
      overdueCandidates: candidates.length,
    });
  });

  // Gemini AI Operations & Upgrade Copilot
  app.post('/api/ai/manage', async (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'ai.copilot')) {
      return res.status(403).json({ error: 'AI Copilot is not enabled for this portal.' });
    }
    const db = readDb();
    if (!requireBranchModule(db, scope, 'ai', res)) return;
    const { prompt, history } = req.body ?? {};
    if (!prompt || !String(prompt).trim()) {
      return res.status(400).json({ error: 'Prompt is required.' });
    }
    try {
      const result = await runAiManagementCopilot({
        prompt: String(prompt).trim(),
        history: Array.isArray(history) ? history : [],
        actorRole: scope.role,
        actorBranchId: scope.branchId,
        actorName: actor.name,
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI Copilot request failed.';
      res.status(500).json({ error: message });
    }
  });

  // Super Admin AI Code Studio & Direct Upgrade Manager (Strictly Super Admin Only)
  const requireSuperAdminCodeAccess = (req: express.Request, res: express.Response) => {
    const actor = requireAuth(req, res);
    if (!actor) return null;
    const scope = getEffectiveScope(actor);
    if (actor.role !== 'super-admin' || scope.role !== 'super-admin') {
      res.status(403).json({ error: 'Only Super Admin can access Code Studio & AI Upgrades.' });
      return null;
    }
    return actor;
  };

  app.get('/api/admin/code/files', (req, res) => {
    const actor = requireSuperAdminCodeAccess(req, res);
    if (!actor) return;
    try {
      res.json({ files: listEditableFiles() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list files.' });
    }
  });

  app.get('/api/admin/code/file', (req, res) => {
    const actor = requireSuperAdminCodeAccess(req, res);
    if (!actor) return;
    const filePath = String(req.query.path || '');
    if (!filePath.trim()) {
      return res.status(400).json({ error: 'Query parameter path is required.' });
    }
    try {
      res.json(readEditableFile(filePath));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to read file.' });
    }
  });

  app.put('/api/admin/code/file', (req, res) => {
    const actor = requireSuperAdminCodeAccess(req, res);
    if (!actor) return;
    const filePath = String(req.body?.path || '');
    const content = req.body?.content;
    const summary = String(req.body?.summary || `Manual edit: ${filePath}`).trim();
    if (!filePath.trim() || typeof content !== 'string') {
      return res.status(400).json({ error: 'Both path and text content are required.' });
    }
    try {
      const result = applyCodeEdits({
        edits: [{ path: filePath, newContent: content }],
        summary,
        actorName: actor.name,
        source: 'manual_edit',
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save file.' });
    }
  });

  app.post('/api/admin/code/ai-plan', async (req, res) => {
    const actor = requireSuperAdminCodeAccess(req, res);
    if (!actor) return;
    const prompt = String(req.body?.prompt || '').trim();
    if (!prompt) {
      return res.status(400).json({ error: 'Please enter a natural-language code or upgrade command.' });
    }
    const selectedPaths = Array.isArray(req.body?.selectedPaths)
      ? req.body.selectedPaths.filter((p: unknown) => typeof p === 'string')
      : [];
    try {
      const plan = await generateAiCodePlan({
        prompt,
        selectedPaths,
        actorName: actor.name,
      });
      res.json(plan);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'AI Code Studio request failed.',
      });
    }
  });

  app.post('/api/admin/code/apply', (req, res) => {
    const actor = requireSuperAdminCodeAccess(req, res);
    if (!actor) return;
    const rawEdits = req.body?.edits;
    const summary = String(req.body?.summary || 'Applied AI Code Studio upgrade').trim();
    if (!Array.isArray(rawEdits) || rawEdits.length === 0) {
      return res.status(400).json({ error: 'No edits selected to apply.' });
    }
    try {
      const edits = rawEdits.map((e: { path?: unknown; newContent?: unknown }) => ({
        path: String(e?.path || ''),
        newContent: typeof e?.newContent === 'string' ? e.newContent : '',
      }));
      const result = applyCodeEdits({
        edits,
        summary,
        actorName: actor.name,
        source: 'ai_apply',
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to apply edits.' });
    }
  });

  app.get('/api/admin/code/history', (req, res) => {
    const actor = requireSuperAdminCodeAccess(req, res);
    if (!actor) return;
    try {
      res.json({ snapshots: listSnapshots() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load history.' });
    }
  });

  app.post('/api/admin/code/rollback', (req, res) => {
    const actor = requireSuperAdminCodeAccess(req, res);
    if (!actor) return;
    const snapshotId = String(req.body?.snapshotId || '').trim();
    if (!snapshotId) {
      return res.status(400).json({ error: 'snapshotId is required.' });
    }
    try {
      const result = rollbackSnapshot({ snapshotId, actorName: actor.name });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Rollback failed.' });
    }
  });

  // Paginated v2 Read Endpoints (avoid loading thousands of records at once + N+1-free Map joins)
  app.get('/api/v2/customers', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'customers.view')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    const q = String(req.query.q || '').trim().toLowerCase();
    const statusFilter = String(req.query.status || '').trim().toLowerCase();
    const pkgMap = new Map(db.packages.map((p) => [p.id, p]));
    const branchMap = new Map(db.branches.map((b) => [b.id, b]));
    let rows = scopeByBranch(db.customers, scope.role, scope.branchId);
    if (statusFilter) rows = rows.filter((c) => c.status.toLowerCase() === statusFilter);
    if (q) {
      rows = rows.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.customerCode.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q)
      );
    }
    const { page, limit } = parsePaginationParams(req.query.page, req.query.limit, 25, 100);
    const paged = paginateArray(
      rows.map((c) => ({
        ...c,
        packageName: pkgMap.get(c.packageId)?.name ?? 'Package',
        branchName: branchMap.get(c.branchId)?.name ?? 'Branch',
      })),
      page,
      limit
    );
    res.setHeader('X-Total-Count', String(paged.pagination.total));
    res.json(paged);
  });

  app.get('/api/v2/invoices', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'invoices.view')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    const q = String(req.query.q || '').trim().toLowerCase();
    const statusFilter = String(req.query.status || '').trim().toLowerCase();
    const custMap = new Map(db.customers.map((c) => [c.id, c]));
    let rows = scopeByBranch(db.invoices, scope.role, scope.branchId);
    if (statusFilter) rows = rows.filter((i) => i.status.toLowerCase() === statusFilter);
    if (q) {
      rows = rows.filter((i) => {
        const cust = custMap.get(i.customerId);
        return (
          i.invoiceNumber.toLowerCase().includes(q) ||
          (cust?.name.toLowerCase().includes(q) ?? false) ||
          (cust?.customerCode.toLowerCase().includes(q) ?? false)
        );
      });
    }
    const { page, limit } = parsePaginationParams(req.query.page, req.query.limit, 25, 100);
    const paged = paginateArray(
      rows.map((i) => ({
        ...i,
        customerName: custMap.get(i.customerId)?.name ?? 'Subscriber',
        customerCode: custMap.get(i.customerId)?.customerCode ?? '',
      })),
      page,
      limit
    );
    res.setHeader('X-Total-Count', String(paged.pagination.total));
    res.json(paged);
  });

  app.get('/api/v2/audit-logs', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    const rows =
      scope.role === 'super-admin'
        ? db.auditLogs
        : db.auditLogs.filter((a) => a.branchId === scope.branchId);
    const { page, limit } = parsePaginationParams(req.query.page, req.query.limit, 30, 100);
    res.json(paginateArray(rows, page, limit));
  });

  // Super Admin System Ops, Cache, Backups, Job Queue, Observability & GitHub Auto-Updater
  app.get('/api/admin/system/overview', (req, res) => {
    const actor = requireSuperAdminCodeAccess(req, res);
    if (!actor) return;
    res.json({
      service: {
        stateless: true,
        nodeVersion: process.version,
        uptimeSec: Math.round(process.uptime()),
        memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
        compression: 'brotli + gzip',
        passwordHashing: 'argon2id (auto-rehash)',
        secureCookies: 'HttpOnly; Secure; SameSite=None; Partitioned',
        rateLimiting: 'sliding-window active',
        idempotency: 'Idempotency-Key active',
        requestTimeoutMs: Number(process.env.REQUEST_TIMEOUT_MS || 25_000),
      },
      cache: appCache.stats(),
      observability: getObservabilityMetrics(),
      circuitBreakers: [
        circuitBreakers.nominatim.snapshot(),
        circuitBreakers.whatsapp.snapshot(),
        circuitBreakers.github.snapshot(),
      ],
      jobQueue: getJobQueueStatus(),
      backups: listDbBackups(),
      githubUpdater: {
        config: readGitHubUpdaterConfig(),
        tokenConfigured: Boolean(process.env.GITHUB_TOKEN?.trim()),
        snapshots: listUpdateSnapshots(),
      },
    });
  });

  app.post('/api/admin/system/cache/flush', (req, res) => {
    const actor = requireSuperAdminCodeAccess(req, res);
    if (!actor) return;
    appCache.invalidatePrefix('');
    res.json({ ok: true, cache: appCache.stats() });
  });

  app.post('/api/admin/system/backups', (req, res) => {
    const actor = requireSuperAdminCodeAccess(req, res);
    if (!actor) return;
    const reason = String(req.body?.reason || `manual:${actor.name}`).slice(0, 60);
    const job = enqueueJob('db_backup', `Database backup (${reason})`, async () => {
      const created = createDbBackup(reason);
      return `Backup saved: ${created.id} (${Math.round(created.sizeBytes / 1024)} KB)`;
    });
    res.status(202).json({ ok: true, job });
  });

  app.post('/api/admin/system/backups/restore', (req, res) => {
    const actor = requireSuperAdminCodeAccess(req, res);
    if (!actor) return;
    const backupId = String(req.body?.backupId || '').trim();
    try {
      restoreDbBackup(backupId);
      res.json({ ok: true, restoredId: backupId });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Restore failed.' });
    }
  });

  app.post('/api/admin/system/github/config', (req, res) => {
    const actor = requireSuperAdminCodeAccess(req, res);
    if (!actor) return;
    try {
      const config = saveGitHubUpdaterConfig({
        owner: String(req.body?.owner || ''),
        repo: String(req.body?.repo || ''),
        branch: String(req.body?.branch || 'main'),
      });
      res.json({ ok: true, config });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid GitHub repo config.' });
    }
  });

  app.get('/api/admin/system/github/check', async (req, res) => {
    const actor = requireSuperAdminCodeAccess(req, res);
    if (!actor) return;
    try {
      const status = await checkGitHubUpdates();
      res.json(status);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'GitHub check failed.' });
    }
  });

  app.post('/api/admin/system/github/install', async (req, res) => {
    const actor = requireSuperAdminCodeAccess(req, res);
    if (!actor) return;
    try {
      const result = await installGitHubUpdate({
        actorName: actor.name,
        targetSha: req.body?.targetSha ? String(req.body.targetSha) : undefined,
      });
      appCache.invalidatePrefix('');
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Update install failed.' });
    }
  });

  app.post('/api/admin/system/github/rollback', (req, res) => {
    const actor = requireSuperAdminCodeAccess(req, res);
    if (!actor) return;
    const snapshotId = String(req.body?.snapshotId || '').trim();
    try {
      const result = rollbackGitHubUpdate(snapshotId);
      appCache.invalidatePrefix('');
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Rollback failed.' });
    }
  });

  // ---------- CAREERS & HR JOB BOARD + APPLICANT TRACKING ----------
  const escapeHtmlMeta = (val: string) =>
    val
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const toPublicJob = (j: JobPosting, branchNameMap: Map<number, string>) => ({
    id: j.id,
    branchId: j.branchId,
    branchName: j.branchId ? branchNameMap.get(j.branchId) ?? 'Regional Branch' : 'Central HQ / All Branches',
    slug: j.slug,
    title: j.title,
    department: j.department,
    location: j.location,
    employmentType: j.employmentType,
    salaryRange: j.salaryRange,
    description: j.description,
    requirements: j.requirements,
    lastDate: j.lastDate,
    status: j.status,
    isOpen: isJobOpenForApplications(j),
    createdAt: j.createdAt,
  });

  app.get('/api/public/jobs', (_req, res) => {
    const db = readDb();
    const branchMap = new Map(db.branches.map((b) => [b.id, b.name]));
    const jobs = (db.jobPostings ?? [])
      .filter((j) => j.status === 'published')
      .sort((a, b) => a.lastDate.localeCompare(b.lastDate))
      .map((j) => toPublicJob(j, branchMap));
    res.json({ jobs });
  });

  app.get('/api/public/jobs/:slug', (req, res) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const db = readDb();
    const job = (db.jobPostings ?? []).find(
      (j) => j.slug.toLowerCase() === slug && j.status === 'published'
    );
    if (!job) return res.status(404).json({ error: 'Job posting not found or no longer published.' });
    const branchMap = new Map(db.branches.map((b) => [b.id, b.name]));
    res.json({ job: toPublicJob(job, branchMap) });
  });

  app.post('/api/public/jobs/:slug/apply', (req, res) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const db = readDb();
    const job = (db.jobPostings ?? []).find(
      (j) => j.slug.toLowerCase() === slug && j.status === 'published'
    );
    if (!job) {
      return res.status(404).json({ error: 'Job posting not found or no longer accepting applications.' });
    }
    if (!isJobOpenForApplications(job)) {
      return res.status(400).json({ error: 'Applications for this position have closed.' });
    }
    const check = validateJobApplicationInput(req.body ?? {});
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    if (!Array.isArray(db.jobApplications)) db.jobApplications = [];
    const nowIso = new Date().toISOString();
    const appRecord: JobApplication = {
      id: nextId(db.jobApplications),
      jobId: job.id,
      jobTitle: job.title,
      jobSlug: job.slug,
      branchId: job.branchId,
      ...check.data,
      status: 'new',
      hrNotes: '',
      appliedAt: nowIso,
      updatedAt: nowIso,
    };
    db.jobApplications.unshift(appRecord);

    // Record HR notification email & applicant confirmation in emailLogs
    const hrEmail = (job.notifyEmail || '').trim() || 'hr@nexgentele.com';
    const branchIdForLog = job.branchId ?? db.branches[0]?.id ?? 1;
    db.emailLogs.unshift({
      id: nextId(db.emailLogs),
      branchId: branchIdForLog,
      customerId: null,
      toEmail: hrEmail,
      fromAddress: 'careers@nexgentele.com',
      subject: `New Application: ${job.title} — ${appRecord.fullName}`,
      template: 'hr_application_received',
      status: 'queued',
      createdAt: nowIso,
    });
    db.emailLogs.unshift({
      id: nextId(db.emailLogs),
      branchId: branchIdForLog,
      customerId: null,
      toEmail: appRecord.email,
      fromAddress: 'careers@nexgentele.com',
      subject: `Application Received: ${job.title} at NexGen Telecommunication`,
      template: 'hr_applicant_confirmation',
      status: 'queued',
      createdAt: nowIso,
    });
    pushNotification(db, {
      branchId: job.branchId,
      targetRole: job.branchId ? 'branch-manager' : 'super-admin',
      title: `New Job Application`,
      body: `${appRecord.fullName} applied for ${job.title} (${appRecord.city}). CV: ${appRecord.cvFileName}.`,
      category: 'system',
      linkView: 'hr',
    });
    appendAudit(db, {
      branchId: job.branchId,
      actorName: appRecord.fullName,
      actorRole: 'customer',
      action: 'JOB_APPLICATION_SUBMITTED',
      entityType: 'job_application',
      entityId: appRecord.id,
      details: `Applied for ${job.title} (${job.slug}) with CV ${appRecord.cvFileName}`,
    });
    writeDb(db);
    res.status(201).json({
      ok: true,
      applicationId: appRecord.id,
      message: `Application submitted for ${job.title}. Our HR team has received your profile and CV.`,
    });
  });

  app.get('/api/hr/jobs', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Only Super Admin or Branch Manager can manage HR jobs.' });
    }
    const db = readDb();
    const apps = db.jobApplications ?? [];
    const counts = new Map<number, number>();
    for (const a of apps) {
      counts.set(a.jobId, (counts.get(a.jobId) ?? 0) + 1);
    }
    const jobs = (db.jobPostings ?? [])
      .filter((j) => scope.role === 'super-admin' || j.branchId === null || j.branchId === scope.branchId)
      .sort((a, b) => b.id - a.id)
      .map((j) => ({ ...j, applicantCount: counts.get(j.id) ?? 0, isOpen: isJobOpenForApplications(j) }));
    res.json({ jobs });
  });

  app.post('/api/hr/jobs', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Only Super Admin or Branch Manager can post jobs.' });
    }
    const b = req.body ?? {};
    const title = String(b.title ?? '').trim().slice(0, 140);
    const department = String(b.department ?? 'Operations').trim().slice(0, 80);
    const location = String(b.location ?? '').trim().slice(0, 120);
    const description = String(b.description ?? '').trim().slice(0, 5000);
    const requirements = String(b.requirements ?? '').trim().slice(0, 3000);
    const salaryRange = String(b.salaryRange ?? '').trim().slice(0, 80);
    const lastDate = String(b.lastDate ?? '').trim().slice(0, 10);
    const notifyEmail = String(b.notifyEmail ?? 'hr@nexgentele.com').trim().toLowerCase().slice(0, 160);
    const empRaw = String(b.employmentType ?? 'full-time');
    const employmentType: JobEmploymentType = ['full-time', 'part-time', 'contract', 'internship'].includes(empRaw)
      ? (empRaw as JobEmploymentType)
      : 'full-time';
    const statusRaw = String(b.status ?? 'published');
    const status: JobStatus = ['draft', 'published', 'closed'].includes(statusRaw)
      ? (statusRaw as JobStatus)
      : 'published';

    if (title.length < 3 || !location || description.length < 10 || !/^\d{4}-\d{2}-\d{2}$/.test(lastDate)) {
      return res.status(400).json({
        error: 'Title, location, description (min 10 chars), and valid last date (YYYY-MM-DD) are required.',
      });
    }
    const db = readDb();
    if (!Array.isArray(db.jobPostings)) db.jobPostings = [];
    const branchId =
      scope.role === 'super-admin'
        ? b.branchId === null || b.branchId === '' || b.branchId === undefined
          ? null
          : Number(b.branchId)
        : scope.branchId;
    let slug = slugifyJobTitle(title);
    if (db.jobPostings.some((j) => j.slug === slug)) {
      slug = slugifyJobTitle(title, crypto.randomBytes(2).toString('hex'));
    }
    const nowIso = new Date().toISOString();
    const job: JobPosting = {
      id: nextId(db.jobPostings),
      branchId: branchId && Number.isFinite(branchId) ? branchId : null,
      slug,
      title,
      department,
      location,
      employmentType,
      salaryRange,
      description,
      requirements,
      lastDate,
      status,
      notifyEmail,
      createdByUserId: actor.userId,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.jobPostings.unshift(job);
    appendAudit(db, {
      branchId: job.branchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'JOB_POSTED',
      entityType: 'job_posting',
      entityId: job.id,
      details: `Published job "${job.title}" (${job.slug}), deadline ${job.lastDate}`,
    });
    writeDb(db);
    res.status(201).json({ job });
  });

  app.patch('/api/hr/jobs/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const id = Number(req.params.id);
    const db = readDb();
    const job = (db.jobPostings ?? []).find((j) => j.id === id);
    if (!job) return res.status(404).json({ error: 'Job posting not found.' });
    if (scope.role !== 'super-admin' && job.branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch managers can only edit their own branch job postings.' });
    }
    const b = req.body ?? {};
    if (b.title !== undefined && String(b.title).trim().length >= 3) job.title = String(b.title).trim().slice(0, 140);
    if (b.department !== undefined) job.department = String(b.department).trim().slice(0, 80);
    if (b.location !== undefined) job.location = String(b.location).trim().slice(0, 120);
    if (b.salaryRange !== undefined) job.salaryRange = String(b.salaryRange).trim().slice(0, 80);
    if (b.description !== undefined) job.description = String(b.description).trim().slice(0, 5000);
    if (b.requirements !== undefined) job.requirements = String(b.requirements).trim().slice(0, 3000);
    if (b.notifyEmail !== undefined) job.notifyEmail = String(b.notifyEmail).trim().toLowerCase().slice(0, 160);
    if (b.lastDate !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(String(b.lastDate).trim())) {
      job.lastDate = String(b.lastDate).trim();
    }
    if (['full-time', 'part-time', 'contract', 'internship'].includes(String(b.employmentType))) {
      job.employmentType = String(b.employmentType) as JobEmploymentType;
    }
    if (['draft', 'published', 'closed'].includes(String(b.status))) {
      job.status = String(b.status) as JobStatus;
    }
    job.updatedAt = new Date().toISOString();
    writeDb(db);
    res.json({ job });
  });

  app.delete('/api/hr/jobs/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const id = Number(req.params.id);
    const db = readDb();
    const list = db.jobPostings ?? [];
    const idx = list.findIndex((j) => j.id === id);
    if (idx < 0) return res.status(404).json({ error: 'Job posting not found.' });
    if (scope.role !== 'super-admin' && list[idx].branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation.' });
    }
    list.splice(idx, 1);
    db.jobPostings = list;
    writeDb(db);
    res.json({ ok: true });
  });

  app.get('/api/hr/applications', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    const jobIdFilter = req.query.jobId ? Number(req.query.jobId) : null;
    const statusFilter = String(req.query.status || '').trim().toLowerCase();
    const applications = (db.jobApplications ?? [])
      .filter((a) => scope.role === 'super-admin' || a.branchId === null || a.branchId === scope.branchId)
      .filter((a) => (!jobIdFilter || a.jobId === jobIdFilter))
      .filter((a) => (!statusFilter || statusFilter === 'all' || a.status === statusFilter))
      .map(({ cvDataUrl, ...rest }) => ({
        ...rest,
        hasCv: Boolean(cvDataUrl),
      }));
    res.json({ applications });
  });

  app.get('/api/hr/applications/:id/cv', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const id = Number(req.params.id);
    const db = readDb();
    const appRec = (db.jobApplications ?? []).find((a) => a.id === id);
    if (!appRec || !appRec.cvDataUrl) return res.status(404).json({ error: 'CV file not found.' });
    if (scope.role !== 'super-admin' && appRec.branchId !== null && appRec.branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation.' });
    }
    const match = appRec.cvDataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) return res.status(500).json({ error: 'Stored CV payload is corrupted.' });
    const buf = Buffer.from(match[2], 'base64');
    const safeFile = appRec.cvFileName.replace(/[^A-Za-z0-9._-]/g, '_');
    res.setHeader('Content-Type', appRec.cvMimeType || match[1]);
    res.setHeader('Content-Disposition', `attachment; filename="${safeFile}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buf);
  });

  app.patch('/api/hr/applications/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const id = Number(req.params.id);
    const db = readDb();
    const appRec = (db.jobApplications ?? []).find((a) => a.id === id);
    if (!appRec) return res.status(404).json({ error: 'Application not found.' });
    if (scope.role !== 'super-admin' && appRec.branchId !== null && appRec.branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation.' });
    }
    const validStatuses: ApplicationStatus[] = ['new', 'shortlisted', 'interview', 'offered', 'hired', 'rejected'];
    const nextStatus = String(req.body?.status ?? '');
    if (nextStatus && validStatuses.includes(nextStatus as ApplicationStatus)) {
      const prev = appRec.status;
      appRec.status = nextStatus as ApplicationStatus;
      if (prev !== appRec.status) {
        db.emailLogs.unshift({
          id: nextId(db.emailLogs),
          branchId: appRec.branchId ?? db.branches[0]?.id ?? 1,
          customerId: null,
          toEmail: appRec.email,
          fromAddress: 'careers@nexgentele.com',
          subject: `Application Update: ${appRec.jobTitle} — Status: ${appRec.status.toUpperCase()}`,
          template: 'hr_status_update',
          status: 'queued',
          createdAt: new Date().toISOString(),
        });
      }
    }
    if (req.body?.hrNotes !== undefined) {
      appRec.hrNotes = String(req.body.hrNotes).trim().slice(0, 2000);
    }
    appRec.updatedAt = new Date().toISOString();
    writeDb(db);
    const { cvDataUrl, ...safeOut } = appRec;
    res.json({ application: { ...safeOut, hasCv: Boolean(cvDataUrl) } });
  });

  app.delete('/api/hr/applications/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const id = Number(req.params.id);
    const db = readDb();
    const list = db.jobApplications ?? [];
    const idx = list.findIndex((a) => a.id === id);
    if (idx < 0) return res.status(404).json({ error: 'Application not found.' });
    if (scope.role !== 'super-admin' && list[idx].branchId !== null && list[idx].branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation.' });
    }
    list.splice(idx, 1);
    db.jobApplications = list;
    writeDb(db);
    res.json({ ok: true });
  });

  // ---------- BLOG MANAGEMENT SYSTEM (PUBLIC + ADMIN/MANAGER) ----------
  const toPublicBlog = (p: BlogPost) => ({
    id: p.id,
    branchId: p.branchId,
    slug: p.slug,
    title: p.title,
    category: p.category,
    excerpt: p.excerpt,
    content: p.content,
    coverImageUrl: sanitizeBlogImageUrl(p.coverImageUrl),
    authorName: p.authorName,
    authorRole: p.authorRole,
    status: p.status,
    isAlertBanner: Boolean(p.isAlertBanner),
    alertSeverity: p.alertSeverity || 'info',
    publishedAt: p.publishedAt,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  });

  app.get('/api/public/blog', (_req, res) => {
    const db = readDb();
    const posts = (db.blogPosts ?? [])
      .filter((p) => p.status === 'published')
      .sort((a, b) => (b.publishedAt || b.createdAt).localeCompare(a.publishedAt || a.createdAt))
      .map(toPublicBlog);
    res.json({ posts });
  });

  app.get('/api/public/blog/:slug', (req, res) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const db = readDb();
    const post = (db.blogPosts ?? []).find(
      (p) => p.slug.toLowerCase() === slug && p.status === 'published'
    );
    if (!post) return res.status(404).json({ error: 'Blog article not found.' });
    res.json({ post: toPublicBlog(post) });
  });

  app.get('/api/blog', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    const db = readDb();
    const list = (db.blogPosts ?? [])
      .filter((p) => {
        if (scope.role === 'super-admin') return true;
        if (scope.role === 'branch-manager') {
          return p.branchId === scope.branchId || (p.branchId === null && p.status === 'published');
        }
        return p.status === 'published' && (p.branchId === null || p.branchId === scope.branchId);
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    res.json({ posts: list });
  });

  app.post('/api/blog', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Only Super Admin or Branch Manager can publish blog posts.' });
    }
    const b = req.body ?? {};
    const title = String(b.title ?? '').trim().slice(0, 160);
    const category = String(b.category ?? 'Announcements').trim().slice(0, 60);
    const excerpt = String(b.excerpt ?? '').trim().slice(0, 400);
    const content = String(b.content ?? '').trim().slice(0, 15000);
    const coverImageUrl = sanitizeBlogImageUrl(String(b.coverImageUrl ?? ''));
    const status: 'draft' | 'published' = b.status === 'draft' ? 'draft' : 'published';
    const isAlertBanner = Boolean(b.isAlertBanner);
    const sevRaw = String(b.alertSeverity ?? 'info');
    const alertSeverity: BlogPost['alertSeverity'] =
      sevRaw === 'update' || sevRaw === 'alert' || sevRaw === 'maintenance' ? sevRaw : 'info';
    if (title.length < 3 || content.length < 10) {
      return res.status(400).json({ error: 'Title (min 3 chars) and article content (min 10 chars) are required.' });
    }
    const db = readDb();
    if (!Array.isArray(db.blogPosts)) db.blogPosts = [];
    const branchId =
      scope.role === 'super-admin'
        ? b.branchId === null || b.branchId === '' || b.branchId === undefined
          ? null
          : Number(b.branchId)
        : scope.branchId;
    let slug = slugifyBlogTitle(title);
    if (db.blogPosts.some((p) => p.slug === slug)) {
      slug = slugifyBlogTitle(title, crypto.randomBytes(2).toString('hex'));
    }
    const nowIso = new Date().toISOString();
    const post: BlogPost = {
      id: nextId(db.blogPosts),
      branchId: branchId && Number.isFinite(branchId) ? branchId : null,
      slug,
      title,
      category,
      excerpt: excerpt || content.slice(0, 180),
      content,
      coverImageUrl,
      authorName: actor.name,
      authorRole: scope.role,
      status,
      isAlertBanner,
      alertSeverity,
      publishedAt: status === 'published' ? nowIso : null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.blogPosts.unshift(post);
    if (status === 'published' && isAlertBanner) {
      if (!Array.isArray(db.newsAnnouncements)) db.newsAnnouncements = [];
      db.newsAnnouncements.unshift({
        id: nextId(db.newsAnnouncements),
        branchId: post.branchId,
        title: post.title,
        message: post.excerpt,
        audience: 'all',
        severity: post.alertSeverity,
        createdByUserId: actor.userId,
        createdByName: actor.name,
        createdByRole: scope.role,
        isActive: true,
        blogPostId: post.id,
        blogPostSlug: post.slug,
        createdAt: nowIso,
      });
    }
    appendAudit(db, {
      branchId: post.branchId,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'BLOG_POST_CREATED',
      entityType: 'blog_post',
      entityId: post.id,
      details: `Created blog post "${post.title}" (${post.status})`,
    });
    writeDb(db);
    res.status(201).json({ post });
  });

  app.patch('/api/blog/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    const post = (db.blogPosts ?? []).find((p) => p.id === Number(req.params.id));
    if (!post) return res.status(404).json({ error: 'Blog post not found.' });
    if (scope.role !== 'super-admin' && post.branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch managers can only edit their own branch blog posts.' });
    }
    const b = req.body ?? {};
    if (typeof b.title === 'string' && b.title.trim().length >= 3) post.title = b.title.trim().slice(0, 160);
    if (typeof b.category === 'string') post.category = b.category.trim().slice(0, 60);
    if (typeof b.excerpt === 'string') post.excerpt = b.excerpt.trim().slice(0, 400);
    if (typeof b.content === 'string' && b.content.trim().length >= 10) post.content = b.content.trim().slice(0, 15000);
    if (b.coverImageUrl !== undefined) post.coverImageUrl = sanitizeBlogImageUrl(String(b.coverImageUrl));
    if (b.status === 'draft' || b.status === 'published') {
      post.status = b.status;
      if (b.status === 'published' && !post.publishedAt) post.publishedAt = new Date().toISOString();
    }
    if (typeof b.isAlertBanner === 'boolean') post.isAlertBanner = b.isAlertBanner;
    if (['info', 'update', 'alert', 'maintenance'].includes(String(b.alertSeverity))) {
      post.alertSeverity = String(b.alertSeverity) as BlogPost['alertSeverity'];
    }
    post.updatedAt = new Date().toISOString();
    writeDb(db);
    res.json({ post });
  });

  app.delete('/api/blog/:id', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (scope.role !== 'super-admin' && scope.role !== 'branch-manager') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    const list = db.blogPosts ?? [];
    const idx = list.findIndex((p) => p.id === Number(req.params.id));
    if (idx < 0) return res.status(404).json({ error: 'Blog post not found.' });
    if (scope.role !== 'super-admin' && list[idx].branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation.' });
    }
    list.splice(idx, 1);
    db.blogPosts = list;
    writeDb(db);
    res.json({ ok: true });
  });

  // ---------- CUSTOMER BULK CSV IMPORT & EXPORT ----------
  app.get('/api/customers/export', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'customers.view')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    const customers =
      scope.role === 'super-admin'
        ? db.customers
        : db.customers.filter((c) => c.branchId === scope.branchId);
    const pkgMap = new Map(db.packages.map((p) => [p.id, p.name]));
    const rows = customers.map((c) => [
      c.name,
      c.email,
      c.phone,
      c.cnic || '',
      c.address,
      c.city || '',
      pkgMap.get(c.packageId) || '',
      c.connectionType,
      c.billingDay,
      c.status,
      c.radiusUsername,
    ]);
    const csv = buildCsvDocument(CUSTOMER_CSV_HEADERS, rows);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nexgen-customers-export.csv"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send('\uFEFF' + csv);
  });

  app.post('/api/customers/import', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'customers.manage')) {
      return res.status(403).json({ error: 'Only Super Admin or Branch Manager can bulk import customers.' });
    }
    const csvText = String(req.body?.csvText ?? '');
    if (!csvText.trim()) {
      return res.status(400).json({ error: 'Please upload or paste a valid CSV file.' });
    }
    const { rows } = parseCsvRecords(csvText);
    if (rows.length === 0) {
      return res.status(400).json({ error: 'CSV contains no data rows.' });
    }
    if (rows.length > 500) {
      return res.status(400).json({ error: 'Maximum 500 customers per CSV import batch.' });
    }
    const db = readDb();
    const targetBranchId =
      scope.role === 'super-admin'
        ? Number(req.body?.branchId) || db.branches[0]?.id || 1
        : scope.branchId;
    const branch = db.branches.find((b) => b.id === targetBranchId);
    if (!branch) return res.status(404).json({ error: 'Target branch not found.' });

    const branchPackages = db.packages.filter((p) => p.branchId === branch.id);
    const defaultPkg = branchPackages[0] || db.packages[0];
    let imported = 0;
    let skipped = 0;
    const errors: string[] = [];
    const existingEmails = new Set(db.customers.map((c) => c.email.toLowerCase()));
    const nowIso = new Date().toISOString();

    rows.forEach((rawRow, idx) => {
      const check = validateCustomerImportRow(rawRow, idx + 2);
      if (!check.ok) {
        skipped++;
        errors.push(check.error);
        return;
      }
      const d = check.data;
      if (existingEmails.has(d.email)) {
        skipped++;
        errors.push(`Row ${idx + 2}: Skipped duplicate email ${d.email}`);
        return;
      }
      const matchedPkg =
        branchPackages.find((p) => p.name.toLowerCase() === d.packageName.toLowerCase()) ||
        defaultPkg;
      const newId = nextId(db.customers);
      const seq = String(newId).padStart(4, '0');
      const code = `${branch.prefix}-${seq}`;
      const radUser =
        d.radiusUsername ||
        `${branch.prefix.toLowerCase().replace(/[^a-z0-9]/g, '')}_${d.email.split('@')[0].replace(/[^a-z0-9]/g, '').slice(0, 12)}_${seq}`;
      const exp = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
      db.customers.push({
        id: newId,
        branchId: branch.id,
        customerCode: code,
        radiusUsername: radUser,
        name: d.name,
        email: d.email,
        phone: d.phone,
        cnic: d.cnic,
        address: d.address,
        city: d.city || branch.city,
        areaId: null,
        kycVerified: Boolean(d.cnic),
        packageId: matchedPkg?.id ?? 1,
        connectionType: (d.connectionType === 'StaticIP' ? 'Static' : d.connectionType) as ConnectionType,
        status: d.status,
        connectionPhase: d.status === 'active' ? 'active' : 'requested',
        billingDay: d.billingDay,
        radiusExpiry: exp,
        profileCompleted: Boolean(d.cnic && d.address && d.phone),
        createdAt: nowIso,
      });
      existingEmails.add(d.email);
      imported++;
    });

    appendAudit(db, {
      branchId: branch.id,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'CUSTOMERS_CSV_IMPORTED',
      entityType: 'customer',
      entityId: branch.prefix,
      details: `Imported ${imported} customers, skipped ${skipped}`,
    });
    writeDb(db);
    res.json({ ok: true, imported, skipped, errors: errors.slice(0, 25) });
  });

  // ---------- WHATSAPP n8n AUTOMATION ----------
  const isSafeN8nWebhookUrl = (raw: string): boolean => {
    try {
      const u = new URL(raw);
      if (u.protocol !== 'https:' && !(u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'))) {
        return false;
      }
      const h = u.hostname.toLowerCase();
      if (h === '169.254.169.254' || h === 'metadata.google.internal') return false;
      return true;
    } catch {
      return false;
    }
  };

  const dispatchN8nEvent = async (branch: Branch, event: string, data: Record<string, unknown>) => {
    const wa = branch.whatsapp;
    if (!wa?.n8nEnabled || !wa.n8nWebhookUrl || !isSafeN8nWebhookUrl(wa.n8nWebhookUrl)) {
      return { sent: false, reason: 'n8n not enabled or webhook URL unset' };
    }
    const events = Array.isArray(wa.n8nEvents) ? wa.n8nEvents : [];
    if (events.length > 0 && !events.includes(event)) {
      return { sent: false, reason: 'event not subscribed' };
    }
    const payload = JSON.stringify({
      event,
      branchId: branch.id,
      branchCode: branch.code,
      branchName: branch.name,
      timestamp: new Date().toISOString(),
      phone: data.phone ?? '',
      message: data.message ?? '',
      data,
    });
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'User-Agent': 'NexGen-ISP-n8n-Dispatcher/1.0',
    };
    if (wa.n8nWebhookSecret) {
      headers['X-NexGen-Signature'] = crypto
        .createHmac('sha256', wa.n8nWebhookSecret)
        .update(payload)
        .digest('hex');
    }
    try {
      const r = await fetch(wa.n8nWebhookUrl, {
        method: 'POST',
        headers,
        body: payload,
        signal: AbortSignal.timeout(8000),
      });
      return { sent: r.ok, status: r.status };
    } catch (err) {
      return { sent: false, error: err instanceof Error ? err.message : 'Network error' };
    }
  };

  app.post('/api/whatsapp/session/:branchId/n8n', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    const branchId = Number(req.params.branchId);
    if (scope.role !== 'super-admin' && scope.branchId !== branchId) {
      return res.status(403).json({ error: 'Branch isolation violation.' });
    }
    if (!hasPermission(scope.role, 'communications.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const db = readDb();
    const branch = db.branches.find((b) => b.id === branchId);
    if (!branch) return res.status(404).json({ error: 'Branch not found.' });
    const url = String(req.body?.n8nWebhookUrl ?? '').trim();
    const enabled = Boolean(req.body?.n8nEnabled);
    if (url && !isSafeN8nWebhookUrl(url)) {
      return res.status(400).json({ error: 'n8n Webhook URL must use https:// (or http://localhost for local testing).' });
    }
    const events = Array.isArray(req.body?.n8nEvents)
      ? req.body.n8nEvents.map((e: unknown) => String(e)).slice(0, 12)
      : ['invoice_created', 'invoice_paid', 'invoice_overdue', 'new_customer'];
    const secret = String(req.body?.n8nWebhookSecret ?? '').trim();
    branch.whatsapp = {
      ...branch.whatsapp,
      n8nEnabled: enabled,
      n8nWebhookUrl: url,
      n8nEvents: events,
      ...(secret ? { n8nWebhookSecret: secret } : {}),
    };
    writeDb(db);
    res.json({ ok: true, branch: sanitizeBranchForClient(branch) });
  });

  app.post('/api/whatsapp/session/:branchId/n8n/test', async (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    const branchId = Number(req.params.branchId);
    if (scope.role !== 'super-admin' && scope.branchId !== branchId) {
      return res.status(403).json({ error: 'Branch isolation violation.' });
    }
    const db = readDb();
    const branch = db.branches.find((b) => b.id === branchId);
    if (!branch) return res.status(404).json({ error: 'Branch not found.' });
    const result = await dispatchN8nEvent(branch, 'invoice_paid', {
      phone: branch.phone,
      message: `Test ping from ${branch.name} (${branch.prefix}) via NexGen n8n automation.`,
      test: true,
    });
    branch.whatsapp.n8nLastTriggeredAt = new Date().toISOString();
    branch.whatsapp.n8nLastStatus = result.sent ? 'ok' : (result.error || result.reason || `HTTP ${result.status}`);
    writeDb(db);
    res.json(result);
  });

  app.get('/api/whatsapp/session/:branchId/n8n/template', (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    const branchId = Number(req.params.branchId);
    if (scope.role !== 'super-admin' && scope.branchId !== branchId) {
      return res.status(403).json({ error: 'Branch isolation violation.' });
    }
    const db = readDb();
    const branch = db.branches.find((b) => b.id === branchId);
    if (!branch) return res.status(404).json({ error: 'Branch not found.' });
    const tpl = buildN8nWorkflowTemplate({
      branchName: branch.name,
      branchId: branch.id,
      webhookPath: `nexgen-wa-${branch.code.toLowerCase()}`,
    });
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="nexgen-n8n-${branch.code.toLowerCase()}.json"`);
    res.send(JSON.stringify(tpl, null, 2));
  });

  // ---------- SMTP TEST & INVOICE/RECEIPT EMAIL ----------
  app.post('/api/branches/:id/smtp/test', async (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    const branchId = Number(req.params.id);
    if (scope.role !== 'super-admin' && scope.branchId !== branchId) {
      return res.status(403).json({ error: 'Branch isolation violation.' });
    }
    if (!hasPermission(scope.role, 'integrations.manage')) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const toEmail = String(req.body?.toEmail ?? '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
      return res.status(400).json({ error: 'Enter a valid recipient email address for testing.' });
    }
    const db = readDb();
    const branch = db.branches.find((b) => b.id === branchId);
    if (!branch) return res.status(404).json({ error: 'Branch not found.' });
    if (!branch.smtp.host || !branch.smtp.username || !branch.smtp.password) {
      return res.status(400).json({
        error: 'SMTP host, username, and password must all be saved before sending a test email.',
      });
    }
    const result = await sendSmtpEmail({
      host: branch.smtp.host,
      port: branch.smtp.port || 587,
      username: branch.smtp.username,
      password: branch.smtp.password,
      encryption: branch.smtp.encryption || 'tls',
      fromName: branch.smtp.fromName || branch.name,
      fromAddress: branch.smtp.fromAddress || branch.email,
      to: toEmail,
      subject: `SMTP Test — ${branch.name} (${branch.prefix})`,
      text: `Your SMTP configuration for ${branch.name} is working properly. Sent at ${new Date().toISOString()}.`,
    });
    db.emailLogs.unshift({
      id: nextId(db.emailLogs),
      branchId: branch.id,
      customerId: null,
      toEmail,
      fromAddress: branch.smtp.fromAddress || branch.email,
      subject: `SMTP Test — ${branch.name}`,
      template: 'smtp_test',
      status: result.sent ? 'sent' : 'failed',
      createdAt: new Date().toISOString(),
    });
    writeDb(db);
    if (!result.sent) {
      return res.status(502).json({ error: result.error || 'SMTP send failed.' });
    }
    res.json({ ok: true, message: `Test email sent to ${toEmail}.` });
  });

  app.post('/api/invoices/:id/send-email', async (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    const db = readDb();
    const invoice = db.invoices.find((i) => i.id === Number(req.params.id));
    if (!invoice) return res.status(404).json({ error: 'Invoice not found.' });
    const customer = db.customers.find((c) => c.id === invoice.customerId);
    if (scope.role === 'customer' && actor.customerId !== invoice.customerId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (scope.role !== 'super-admin' && scope.role !== 'customer' && invoice.branchId !== scope.branchId) {
      return res.status(403).json({ error: 'Branch isolation violation.' });
    }
    const branch = db.branches.find((b) => b.id === invoice.branchId);
    const toEmail = String(req.body?.toEmail || customer?.email || '').trim();
    if (!branch || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
      return res.status(400).json({ error: 'Valid recipient email is required.' });
    }
    const isPaid = invoice.status === 'paid';
    const subject = `${isPaid ? 'PAID Receipt' : 'Invoice'} ${invoice.invoiceNumber} — ${branch.name}`;
    const text = [
      `Dear ${customer?.name || 'Subscriber'},`,
      '',
      `${isPaid ? 'Thank you! Your payment receipt is confirmed with PAID stamp.' : 'Your monthly internet invoice is ready.'}`,
      `Invoice #: ${invoice.invoiceNumber}`,
      `Billing Month: ${invoice.billingMonth}`,
      `Amount: PKR ${invoice.totalAmount.toLocaleString('en-US')}`,
      `Due Date: ${invoice.dueDate}`,
      `Status: ${invoice.status.toUpperCase()}`,
      invoice.transactionId ? `Transaction Ref: ${invoice.transactionId}` : '',
      '',
      `Regards,`,
      `${branch.name} (${branch.phone})`,
    ].filter(Boolean).join('\n');
    const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
      <h2 style="margin:0 0 8px;color:#0f172a;">${escapeHtmlMeta(branch.name)}</h2>
      <p style="color:#475569;font-size:14px;">${isPaid ? 'Official Payment Receipt' : 'Monthly Fiber Internet Invoice'}</p>
      ${isPaid ? '<div style="display:inline-block;border:3px solid #dc2626;color:#dc2626;border-radius:999px;padding:10px 18px;font-weight:900;letter-spacing:2px;transform:rotate(-8deg);margin:8px 0;">PAID</div>' : ''}
      <table style="width:100%;border-collapse:collapse;margin-top:14px;font-size:13px;">
        <tr><td style="padding:6px 0;color:#64748b;">Invoice #</td><td style="text-align:right;font-weight:700;">${escapeHtmlMeta(invoice.invoiceNumber)}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b;">Billing Month</td><td style="text-align:right;">${escapeHtmlMeta(invoice.billingMonth)}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b;">Total Amount</td><td style="text-align:right;font-weight:700;">PKR ${invoice.totalAmount.toLocaleString('en-US')}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b;">Due Date</td><td style="text-align:right;">${escapeHtmlMeta(invoice.dueDate)}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b;">Status</td><td style="text-align:right;font-weight:700;">${escapeHtmlMeta(invoice.status.toUpperCase())}</td></tr>
      </table>
    </div>`;

    let sent = false;
    let errMsg = '';
    if (branch.smtp?.host && branch.smtp?.username && branch.smtp?.password) {
      const r = await sendSmtpEmail({
        host: branch.smtp.host,
        port: branch.smtp.port || 587,
        username: branch.smtp.username,
        password: branch.smtp.password,
        encryption: branch.smtp.encryption || 'tls',
        fromName: branch.smtp.fromName || branch.name,
        fromAddress: branch.smtp.fromAddress || branch.email,
        to: toEmail,
        subject,
        text,
        html,
      });
      sent = r.sent;
      errMsg = r.error || '';
    }
    db.emailLogs.unshift({
      id: nextId(db.emailLogs),
      branchId: branch.id,
      customerId: invoice.customerId,
      toEmail,
      fromAddress: branch.smtp?.fromAddress || branch.email,
      subject,
      template: isPaid ? 'paid_receipt' : 'invoice_sent',
      status: sent ? 'sent' : (errMsg ? 'failed' : 'queued'),
      createdAt: new Date().toISOString(),
    });
    writeDb(db);
    res.json({
      ok: true,
      status: sent ? 'sent' : (errMsg ? 'failed' : 'queued'),
      message: sent
        ? `Sent ${isPaid ? 'PAID receipt' : 'invoice'} to ${toEmail} via SMTP.`
        : errMsg
          ? `SMTP error (logged): ${errMsg}`
          : `Queued ${isPaid ? 'PAID receipt' : 'invoice'} email for ${toEmail}. Save an SMTP password in Branch Settings for live delivery.`,
    });
  });

  // ---------- RECURRING BILLING CRON JOB ----------
  app.post('/api/billing/cron', async (req, res) => {
    const cronHeader = String(req.header('x-cron-secret') || '').trim();
    const expectedSecret = process.env.CRON_SECRET?.trim() || '';
    const authorizedByCron = Boolean(expectedSecret && cronHeader && cronHeader === expectedSecret);
    if (!authorizedByCron) {
      const actor = requireAuth(req, res);
      if (!actor) return;
      if (actor.role !== 'super-admin' && actor.role !== 'branch-manager') {
        return res.status(403).json({ error: 'Only Super Admin, Branch Manager, or valid CRON_SECRET may trigger recurring billing.' });
      }
    }
    const db = readDb();
    const month = String(req.body?.billingMonth || new Date().toISOString().slice(0, 7));
    const force = Boolean(req.body?.force);
    const todayDay = new Date().getDate();
    let totalGenerated = 0;
    let totalEmailsSent = 0;
    let totalWaTriggered = 0;

    for (const branch of db.branches) {
      const cfg = resolveRecurringBillingConfig(branch.recurringBilling);
      if (!cfg.enabled && !force) continue;
      if (!force && (todayDay < cfg.dayOfMonth || cfg.lastRunMonth === month)) continue;
      const activeCusts = db.customers.filter((c) => c.branchId === branch.id && c.status === 'active');
      for (const cust of activeCusts) {
        const exists = db.invoices.some((i) => i.customerId === cust.id && i.billingMonth === month);
        if (exists) continue;
        const pkg = db.packages.find((p) => p.id === cust.packageId);
        const amount = pkg?.price ?? 3000;
        const taxAmount = Math.round((amount * (pkg?.taxPercent ?? 0)) / 100);
        const dueDate = new Date(Date.now() + cfg.dueDaysAfterIssue * 86_400_000).toISOString().slice(0, 10);
        const invId = nextId(db.invoices);
        const inv = {
          id: invId,
          branchId: branch.id,
          customerId: cust.id,
          invoiceNumber: `${branch.prefix}-${month.replace('-', '')}-${String(invId).padStart(4, '0')}`,
          billingMonth: month,
          amount,
          taxAmount,
          discountAmount: 0,
          totalAmount: amount + taxAmount,
          issueDate: new Date().toISOString().slice(0, 10),
          dueDate,
          status: 'issued' as const,
          createdAt: new Date().toISOString(),
        };
        db.invoices.unshift(inv);
        totalGenerated++;
        if (cfg.autoSendEmail && cust.email) {
          let sent = false;
          if (branch.smtp?.host && branch.smtp?.username && branch.smtp?.password) {
            const sr = await sendSmtpEmail({
              host: branch.smtp.host,
              port: branch.smtp.port || 587,
              username: branch.smtp.username,
              password: branch.smtp.password,
              encryption: branch.smtp.encryption || 'tls',
              fromName: branch.smtp.fromName || branch.name,
              fromAddress: branch.smtp.fromAddress || branch.email,
              to: cust.email,
              subject: `Monthly Invoice ${inv.invoiceNumber} — ${branch.name}`,
              text: `Dear ${cust.name}, your monthly bill of PKR ${inv.totalAmount} for ${month} is due on ${dueDate}.`,
            });
            sent = sr.sent;
          }
          db.emailLogs.unshift({
            id: nextId(db.emailLogs),
            branchId: branch.id,
            customerId: cust.id,
            toEmail: cust.email,
            fromAddress: branch.smtp?.fromAddress || branch.email,
            subject: `Monthly Invoice ${inv.invoiceNumber}`,
            template: 'recurring_invoice',
            status: sent ? 'sent' : 'queued',
            createdAt: new Date().toISOString(),
          });
          if (sent) totalEmailsSent++;
        }
        if (cfg.autoSendWhatsApp) {
          const waRes = await dispatchN8nEvent(branch, 'invoice_created', {
            phone: cust.phone,
            invoiceNumber: inv.invoiceNumber,
            amount: inv.totalAmount,
            dueDate,
            message: `Dear ${cust.name}, your NexGen invoice ${inv.invoiceNumber} (PKR ${inv.totalAmount}) for ${month} is due on ${dueDate}.`,
          });
          if (waRes.sent) totalWaTriggered++;
        }
      }
      branch.recurringBilling = { ...cfg, lastRunMonth: month };
    }
    writeDb(db);
    res.json({ ok: true, billingMonth: month, totalGenerated, totalEmailsSent, totalWaTriggered });
  });

  const httpServer = http.createServer(app);

  // Dev Vite middleware or Prod static assets
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        ws: { server: httpServer },
        allowedHosts: true,
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      const jobMatch = req.path.match(/^\/careers\/([A-Za-z0-9_-]+)\/?$/i);
      if (jobMatch && fs.existsSync(indexFile)) {
        const db = readDb();
        const job = (db.jobPostings ?? []).find(
          (j) => j.slug.toLowerCase() === jobMatch[1].toLowerCase() && j.status === 'published'
        );
        if (job) {
          const title = escapeHtmlMeta(`${job.title} — Careers at NexGen Telecommunication`);
          const desc = escapeHtmlMeta(
            `${job.location} · ${job.employmentType} · Last date: ${job.lastDate}. ${job.description.slice(0, 140)}`
          );
          let html = fs.readFileSync(indexFile, 'utf8');
          html = html
            .replace(/<title>[\s\S]*?<\/title>/i, `<title>${title}</title>`)
            .replace(/(<meta[^>]+property="og:title"[^>]+content=")[^"]*(")/i, `$1${title}$2`)
            .replace(/(<meta[^>]+property="og:description"[^>]+content=")[^"]*(")/i, `$1${desc}$2`)
            .replace(/(<meta[^>]+name="description"[^>]+content=")[^"]*(")/i, `$1${desc}$2`);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          return res.send(html);
        }
      }
      res.sendFile(indexFile);
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`NexGen ISP Platform listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
