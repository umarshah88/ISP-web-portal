import fs from 'fs';
import path from 'path';
import { ALL_BRANCH_MODULE_KEYS } from '../src/shared/ispRules.ts';
import {
  createDefaultSiteCms,
  getDefaultPackageMeta,
  sanitizeSiteCms,
} from '../src/shared/siteCms.ts';
import type { AppDatabase, UserRole } from '../src/shared/types.ts';
import { createSeedDatabase } from './seedData.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'nexgen-db.json');

function ensureDbFile(): AppDatabase {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_PATH)) {
    const seed = createSeedDatabase();
    fs.writeFileSync(DB_PATH, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as AppDatabase;
    let mutated = false;
    if (!Array.isArray(parsed.radiusNasDevices)) {
      parsed.radiusNasDevices = createSeedDatabase().radiusNasDevices;
      mutated = true;
    }
    if (Array.isArray(parsed.branches)) {
      for (const b of parsed.branches) {
        if (!Array.isArray(b.allowedModules)) {
          b.allowedModules = [...ALL_BRANCH_MODULE_KEYS];
          mutated = true;
        }
      }
    }
    if (!parsed.siteCms || typeof parsed.siteCms !== 'object') {
      parsed.siteCms = createDefaultSiteCms();
      mutated = true;
    } else {
      parsed.siteCms = sanitizeSiteCms(parsed.siteCms);
      if (
        (parsed.siteCms.subpages.register.enableExternalEmbed &&
          parsed.siteCms.subpages.register.externalEmbedUrl.includes('ncr.nexgentele.com')) ||
        /5-step/i.test(parsed.siteCms.subpages.register.description || '')
      ) {
        parsed.siteCms.subpages.register.enableExternalEmbed = false;
        parsed.siteCms.subpages.register.title = 'New Connection Request Form';
        parsed.siteCms.subpages.register.description =
          'Submit your personal details, preferred package, and CNIC verification online for fast branch approval and installation.';
        mutated = true;
      }
      const legalCol = parsed.siteCms.footer.columns.find((c) => c.id === 'legal');
      if (legalCol && !legalCol.links.some((l) => l.targetValue === 'terms')) {
        const privacyIdx = legalCol.links.findIndex((l) => l.targetValue === 'privacy');
        const termsLink = {
          id: 'terms',
          label: 'Terms & Conditions',
          targetType: 'page' as const,
          targetValue: 'terms',
          enabled: true,
        };
        if (privacyIdx >= 0) {
          legalCol.links.splice(privacyIdx + 1, 0, termsLink);
        } else {
          legalCol.links.unshift(termsLink);
        }
        mutated = true;
      }
      if (!parsed.siteCms.footer.socialLinks.some((s) => s.id === 'youtube')) {
        parsed.siteCms.footer.socialLinks.push({
          id: 'youtube',
          label: 'NexGen on YouTube',
          badgeText: 'YT',
          url: 'https://youtube.com',
          enabled: true,
        });
        mutated = true;
      }
    }
    if (!Array.isArray(parsed.cmsRevisions) || parsed.cmsRevisions.length === 0) {
      const baseCms = sanitizeSiteCms(parsed.siteCms);
      parsed.siteCms = baseCms;
      parsed.cmsRevisions = [
        {
          id: 1,
          version: baseCms.meta?.version ?? '1.0.0',
          releaseNote: 'Initial multi-branch CMS baseline snapshot.',
          changedSections: ['Initial Baseline'],
          moduleCount: (baseCms.customModules ?? []).length,
          authorName: 'System',
          authorRole: 'super-admin',
          createdAt: new Date().toISOString(),
          snapshot: JSON.parse(JSON.stringify(baseCms)),
        },
      ];
      mutated = true;
    }
    if (!Array.isArray(parsed.ncrRequests)) {
      parsed.ncrRequests = [];
      mutated = true;
    }
    const hasDiamondPlan =
      Array.isArray(parsed.packages) &&
      parsed.packages.some((p) => p.name.toLowerCase().includes('diamond'));
    if (!hasDiamondPlan) {
      parsed.packages = createSeedDatabase().packages;
      mutated = true;
    }
    if (Array.isArray(parsed.packages)) {
      for (const p of parsed.packages) {
        const tier: 'domestic' | 'business' =
          p.category === 'business' || (!p.category && !p.name.toLowerCase().includes('diamond'))
            ? 'business'
            : 'domestic';
        if (
          !p.description ||
          !Array.isArray(p.features) ||
          p.features.length === 0 ||
          (tier === 'domestic' && p.features.some((f) => f.trim().toLowerCase() === 'unlimited data'))
        ) {
          const meta = getDefaultPackageMeta(tier, p.speedMbps || 10);
          if (!p.description) p.description = meta.description;
          if (
            !Array.isArray(p.features) ||
            p.features.length === 0 ||
            (tier === 'domestic' && p.features.some((f) => f.trim().toLowerCase() === 'unlimited data'))
          ) {
            p.features = meta.features;
          }
          mutated = true;
        }
      }
    }
    if (!Array.isArray(parsed.jobPostings)) {
      const deadline = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
      const nowIso = new Date().toISOString();
      parsed.jobPostings = [
        {
          id: 1,
          branchId: parsed.branches[0]?.id ?? 1,
          slug: 'ftth-network-engineer-noc',
          title: 'FTTH Network Engineer (NOC)',
          department: 'Network Operations',
          location: parsed.branches[0]?.city || 'Sargodha',
          employmentType: 'full-time',
          salaryRange: 'PKR 65,000 – 110,000',
          description:
            'Manage GPON OLT provisioning, MikroTik/Cisco PPPoE concentrators, VLAN routing, and 24/7 backbone uptime monitoring for NexGen Telecommunication.',
          requirements:
            'BSCS / BS Telecom / Electrical Engineering (or equivalent experience). Hands-on MikroTik RouterOS, BGP/OSPF, GPON OLT, and fiber splicing fundamentals.',
          lastDate: deadline,
          status: 'published',
          notifyEmail: 'hr@nexgentele.com',
          createdByUserId: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: 2,
          branchId: null,
          slug: 'field-sales-fiber-executive',
          title: 'Field Sales & Fiber Growth Executive',
          department: 'Sales & Marketing',
          location: 'All Active Branches',
          employmentType: 'full-time',
          salaryRange: 'PKR 45,000 + Commission',
          description:
            'Drive residential FTTH and corporate DIA fiber subscriptions across assigned coverage zones, onboard new customers via NCR + GPS form, and coordinate installation schedules.',
          requirements:
            'Intermediate / Bachelor degree with strong communication skills, smartphone proficiency, and local area familiarity. Own motorbike preferred.',
          lastDate: deadline,
          status: 'published',
          notifyEmail: 'hr@nexgentele.com',
          createdByUserId: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ];
      mutated = true;
    }
    if (!Array.isArray(parsed.jobApplications)) {
      parsed.jobApplications = [];
      mutated = true;
    }
    if (!Array.isArray(parsed.blogPosts)) {
      const nowIso = new Date().toISOString();
      parsed.blogPosts = [
        {
          id: 1,
          branchId: null,
          slug: 'nexgen-fiber-backbone-upgrade-2026',
          title: 'Core Optical Backbone Upgrade & Faster FTTH Routing',
          category: 'Network Updates',
          excerpt:
            'We are upgrading metro OLT uplinks and BGP peering to lower peak-hour latency across all active regional branches.',
          content:
            'NexGen Telecommunication has initiated a phased optical backbone upgrade across all active service cities.\n\nWhat this means for subscribers:\n• Lower evening latency for streaming, gaming, and video calls.\n• Redundant fiber ring failover to reduce downtime during civil works.\n• Automated SMS, WhatsApp, and email maintenance notices prior to any scheduled splice window.\n\nNo router reconfiguration is required on customer premises. If your ONT shows a blinking LOS light after maintenance, please reboot once or open a ticket from your Customer Portal.',
          coverImageUrl: '',
          authorName: 'Network Operations HQ',
          authorRole: 'super-admin',
          status: 'published',
          isAlertBanner: true,
          alertSeverity: 'update',
          publishedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: 2,
          branchId: null,
          slug: 'how-to-check-monthly-invoices-and-receipts',
          title: 'Digital Invoices, Paid Receipts & Automated Billing Guide',
          category: 'FTTH Guides',
          excerpt:
            'Learn how to view your monthly fiber bill, receive stamped payment receipts by email, and upgrade plans online.',
          content:
            'Every subscriber now has instant access to complete invoice history, stamped PAID receipts, and package upgrade requests right inside the Customer Portal.\n\nKey billing features:\n• Download A4 PDF invoices or 80mm thermal POS receipts.\n• Paid receipts carry a verified red PAID round stamp with transaction reference.\n• Request invoice copies directly to your registered email address.\n• Automated monthly billing reminders arrive via email and WhatsApp before your due date.',
          coverImageUrl: '',
          authorName: 'Billing & Support Desk',
          authorRole: 'super-admin',
          status: 'published',
          isAlertBanner: false,
          alertSeverity: 'info',
          publishedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ];
      mutated = true;
    }
    if (mutated) {
      fs.writeFileSync(DB_PATH, JSON.stringify(parsed, null, 2), 'utf-8');
    }
    return parsed;
  } catch {
    const seed = createSeedDatabase();
    fs.writeFileSync(DB_PATH, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
}

export function readDb(): AppDatabase {
  return ensureDbFile();
}

export function writeDb(db: AppDatabase): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf-8');
  fs.renameSync(tmpPath, DB_PATH);
}

export function nextId(items: Array<{ id: number }>): number {
  return items.reduce((max, item) => (item.id > max ? item.id : max), 0) + 1;
}

export function appendAudit(
  db: AppDatabase,
  params: {
    branchId: number | null;
    actorName: string;
    actorRole: UserRole;
    action: string;
    entityType: string;
    entityId: string | number;
    details: string;
  }
): void {
  db.auditLogs.unshift({
    id: nextId(db.auditLogs),
    branchId: params.branchId,
    actorName: params.actorName,
    actorRole: params.actorRole,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    details: params.details,
    createdAt: new Date().toISOString(),
  });
  if (db.auditLogs.length > 200) {
    db.auditLogs = db.auditLogs.slice(0, 200);
  }
}
