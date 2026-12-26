import crypto from 'crypto';
import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  ALL_BRANCH_MODULE_KEYS,
  calculateInvoiceTotals,
  checkCoverageMatch,
  computeBranchPrefix,
  computeRadiusExtensionDate,
  generateCustomerCode,
  generateInvoiceNumber,
  getDefaultPortsForVendor,
  hasPermission,
  isBranchModuleEnabled,
  isSafeRasterImageDataUrl,
  resolveBranchActiveNas,
  sanitizeBranchModules,
  scopeByBranch,
  validateNasConfig,
  validatePortalAccess,
} from './src/shared/ispRules.ts';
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
  PaymentMethod,
  PortalEntryType,
  PortalType,
  RadiusNasDevice,
  UserRole,
} from './src/shared/types.ts';
import { runAiManagementCopilot } from './server/aiCopilot.ts';
import {
  hashPassword,
  sanitizeUser,
  signSessionToken,
  verifyEnvAdminPasscode,
  verifyPassword,
  verifySessionToken,
} from './server/auth.ts';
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
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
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
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'nexgen-isp-platform', timestamp: new Date().toISOString() });
  });

  // Public Website & Portal Directory Metadata (strictly non-sensitive public data)
  app.get('/api/public/site-data', (_req, res) => {
    const db = readDb();
    const superAdmin = db.users.find((u) => u.role === 'super-admin');
    const hasEnvAdminPasscode = Boolean(process.env.ADMIN_PASSCODE?.trim());
    const superAdminClaimed = Boolean(superAdmin?.passwordHash) || hasEnvAdminPasscode;

    res.json({
      publicBranches: db.branches.filter((b) => b.isActive),
      publicPackages: db.packages.filter((p) => p.isActive),
      publicCoverageAreas: db.coverageAreas,
      siteCms: sanitizeSiteCms(db.siteCms),
      authStatus: {
        superAdminClaimed,
        hasEnvAdminPasscode,
        superAdminEmail: superAdmin?.email ?? 'admin@nexgentelecom.pk',
      },
    });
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
      res.setHeader('Content-Type', 'application/zip');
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
  app.post('/api/auth/login', (req, res) => {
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
    if (user.passwordHash && verifyPassword(rawPassword, user.passwordHash)) {
      passwordValid = true;
    } else if (user.role === 'super-admin' && verifyEnvAdminPasscode(rawPassword)) {
      passwordValid = true;
    }

    if (!passwordValid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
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

    res.json({
      token,
      user: sanitizeUser(user),
      portalType: targetPortal,
      portalBranchId: targetBranchId,
      branchCode: resolvedBranch?.code ?? null,
    });
  });

  app.post('/api/auth/logout', (_req, res) => {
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

    const branches =
      scope.role === 'super-admin'
        ? db.branches
        : db.branches.filter((b) => b.id === scope.branchId);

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
      publicBranches: db.branches.filter((b) => b.isActive),
      packages:
        scope.role === 'super-admin' || scope.role === 'customer'
          ? db.packages
          : modAllowed('packages')
            ? scopeByBranch(db.packages, scope.role, scope.branchId, filterBranchId)
            : [],
      publicPackages: db.packages.filter((p) => p.isActive),
      coverageAreas:
        scope.role === 'super-admin' || scope.role === 'customer'
          ? db.coverageAreas
          : modAllowed('projects')
            ? scopeByBranch(db.coverageAreas, scope.role, scope.branchId, filterBranchId)
            : [],
      publicCoverageAreas: db.coverageAreas,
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
      auditLogs:
        scope.role === 'super-admin'
          ? db.auditLogs.slice(0, 40)
          : scope.role === 'customer'
            ? []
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
    } = req.body ?? {};
    if (typeof name === 'string' && name.trim()) branch.name = name.trim();
    if (typeof city === 'string' && city.trim()) branch.city = city.trim();
    if (typeof address === 'string' && address.trim()) branch.address = address.trim();
    if (typeof phone === 'string' && phone.trim()) branch.phone = phone.trim();
    if (typeof email === 'string' && email.trim()) branch.email = email.trim();
    if (typeof servicesSummary === 'string') branch.servicesSummary = servicesSummary.trim();
    if (typeof invoiceNotes === 'string') branch.invoiceNotes = invoiceNotes.trim();
    if (typeof bankAccountsText === 'string') branch.bankAccountsText = bankAccountsText.trim();
    if (smtp) branch.smtp = { ...branch.smtp, ...smtp };
    if (whatsapp) branch.whatsapp = { ...branch.whatsapp, ...whatsapp };
    if (paymentGateway) branch.paymentGateway = { ...branch.paymentGateway, ...paymentGateway };
    if (socialLinks) branch.socialLinks = { ...branch.socialLinks, ...socialLinks };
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
      details: `Updated details, invoice credentials & gateways for ${branch.name}`,
    });
    writeDb(db);
    res.json(branch);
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

    const existingCodes = db.customers
      .filter((c) => c.branchId === branch.id)
      .map((c) => c.customerCode);
    const customerCode = generateCustomerCode(branch.prefix, existingCodes);
    const id = nextId(db.customers);
    const slug = String(name)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 10);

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
      radiusUsername: `${branch.code.toLowerCase()}_${slug}_${id}`,
      status: scope.role === 'sales-staff' ? ('pending' as const) : ('active' as const),
      connectionPhase: (scope.role === 'sales-staff' ? 'requested' : 'active') as ConnectionPhase,
      billingDay: Math.min(28, Math.max(1, Number(billingDay) || 1)),
      radiusExpiry: computeRadiusExtensionDate(undefined, 30),
      kycVerified: scope.role !== 'sales-staff',
      profileCompleted: true,
      createdAt: new Date().toISOString(),
    };

    const authNasList = resolveBranchActiveNas(db.radiusNasDevices ?? [], branch.id, 'auth');
    const primaryNas = authNasList[0];
    if (primaryNas) {
      primaryNas.lastAuthSyncAt = new Date().toISOString();
    }

    db.customers.unshift(customer);
    db.radiusSessions.unshift({
      id: nextId(db.radiusSessions),
      customerId: customer.id,
      branchId: branch.id,
      username: customer.radiusUsername,
      sessionStart: new Date().toISOString(),
      sessionEnd: null,
      bytesInGb: 0.4,
      bytesOutGb: 0.1,
      nasIp: primaryNas?.nasIp ?? `10.${branch.id * 10}.0.1`,
      status: customer.status === 'active' ? 'active' : 'closed',
    });

    appendAudit(db, {
      branchId: branch.id,
      actorName: actor.name,
      actorRole: scope.role,
      action: 'CREATE_CUSTOMER',
      entityType: 'customer',
      entityId: customer.customerCode,
      details: `Provisioned ${customer.name} (${customer.connectionType})${primaryNas ? `; synced auth to ${primaryNas.vendor.toUpperCase()} NAS ${primaryNas.nasIp}` : ''}`,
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
    } = req.body ?? {};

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
      return res.status(403).json({ error: 'Branch isolation violation' });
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
      return res.status(403).json({ error: 'Branch isolation violation' });
    }
    db.packages.splice(idx, 1);
    writeDb(db);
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

  // WhatsApp Send & Incoming Webhook Simulator (per branch own number)
  app.post('/api/whatsapp/send', (req, res) => {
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
    const log = {
      id: nextId(db.whatsappLogs),
      branchId: targetBranchId,
      customerId: customerId ? Number(customerId) : null,
      direction: 'outbound' as const,
      phoneNumber: String(phoneNumber).trim(),
      messageType: (messageType || 'chat') as 'invoice' | 'welcome' | 'suspension' | 'complaint_update' | 'chat',
      content: String(content).trim(),
      metaMessageId: `wamid.${Date.now()}`,
      status: 'sent' as const,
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

  // Gemini AI Operations & Upgrade Copilot
  app.post('/api/ai/manage', async (req, res) => {
    const actor = requireAuth(req, res);
    if (!actor) return;
    const scope = getEffectiveScope(actor);
    if (!hasPermission(scope.role, 'ai.copilot')) {
      return res.status(403).json({ error: 'AI Copilot is available to Admin & Branch Managers.' });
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
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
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
