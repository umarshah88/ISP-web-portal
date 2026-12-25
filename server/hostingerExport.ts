import fs from 'fs';
import path from 'path';
import type { AppDatabase } from '../src/shared/types.ts';

export interface HostingerFileEntry {
  key: string;
  downloadName: string;
  targetPath: string;
  relativeSource: string;
  description: string;
  contentType: string;
}

const HOSTINGER_ROOT = path.resolve(process.cwd(), 'hostinger-php-laravel');

export const HOSTINGER_FILE_MANIFEST: HostingerFileEntry[] = [
  {
    key: 'schema-sql',
    downloadName: 'schema.sql',
    targetPath: 'public_html/database/schema.sql',
    relativeSource: 'database/schema.sql',
    description: 'Complete MySQL 8 / MariaDB schema for all ISP, NCR, complaint & CMS tables',
    contentType: 'application/sql; charset=utf-8',
  },
  {
    key: 'install-php',
    downloadName: 'install.php',
    targetPath: 'public_html/install.php',
    relativeSource: 'public_html/install.php',
    description: 'PHP 8.1+ install wizard (checks extensions/perms, imports schema, locks itself)',
    contentType: 'text/plain; charset=utf-8',
  },
  {
    key: 'api-index-php',
    downloadName: 'index.php',
    targetPath: 'public_html/api/index.php',
    relativeSource: 'public_html/api/index.php',
    description: 'Dependency-free PHP 8.1+ PDO MySQL REST API bridge (prepared statements)',
    contentType: 'text/plain; charset=utf-8',
  },
  {
    key: 'htaccess',
    downloadName: 'hostinger.htaccess',
    targetPath: 'public_html/.htaccess',
    relativeSource: 'public_html/.htaccess',
    description: 'Apache rewrite rules routing /api/* to PHP & SPA routes to index.html',
    contentType: 'text/plain; charset=utf-8',
  },
  {
    key: 'ads-txt',
    downloadName: 'ads.txt',
    targetPath: 'public_html/ads.txt',
    relativeSource: 'public_html/ads.txt',
    description: 'Google AdSense verification file (pub-4669817102911822)',
    contentType: 'text/plain; charset=utf-8',
  },
  {
    key: 'laravel-migration',
    downloadName: '2026_01_01_000000_create_nexgen_tables.php',
    targetPath: 'laravel/database/migrations/2026_01_01_000000_create_nexgen_tables.php',
    relativeSource: 'laravel/database/migrations/2026_01_01_000000_create_nexgen_tables.php',
    description: 'Laravel 11/12 Blueprint migration mirroring schema.sql',
    contentType: 'text/plain; charset=utf-8',
  },
  {
    key: 'laravel-routes',
    downloadName: 'api.php',
    targetPath: 'laravel/routes/api.php',
    relativeSource: 'laravel/routes/api.php',
    description: 'Laravel 11/12 API route definitions for all NexGen endpoints',
    contentType: 'text/plain; charset=utf-8',
  },
  {
    key: 'readme',
    downloadName: 'HOSTINGER_README.md',
    targetPath: 'README.md',
    relativeSource: 'README.md',
    description: 'Step-by-step Hostinger shared hosting deployment & security guide',
    contentType: 'text/markdown; charset=utf-8',
  },
];

export function readHostingerFile(key: string): { entry: HostingerFileEntry; content: string } | null {
  const entry = HOSTINGER_FILE_MANIFEST.find((item) => item.key === key);
  if (!entry) return null;
  const resolved = path.resolve(HOSTINGER_ROOT, entry.relativeSource);
  if (!resolved.startsWith(HOSTINGER_ROOT + path.sep) || !fs.existsSync(resolved)) {
    return null;
  }
  return { entry, content: fs.readFileSync(resolved, 'utf8') };
}

function sqlVal(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  const str = String(value)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\0/g, '');
  return `'${str}'`;
}

/**
 * Exports non-secret catalog & CMS data (branches without SMTP/payment secrets,
 * packages, coverage areas, and siteCms) as MySQL INSERT statements.
 */
export function buildMySqlSeedSql(db: AppDatabase): string {
  const lines: string[] = [
    '-- NexGen ISP Platform — Non-Secret Catalog & CMS Seed Export',
    `-- Generated at ${new Date().toISOString()}`,
    '-- Excludes passwords, session tokens, API keys, and payment/SMTP secrets.',
    'SET NAMES utf8mb4;',
    'SET FOREIGN_KEY_CHECKS = 0;',
    '',
  ];

  for (const b of db.branches) {
    lines.push(
      `INSERT INTO \`branches\` (\`id\`, \`name\`, \`code\`, \`prefix\`, \`city\`, \`address\`, \`phone\`, \`email\`, \`social_links_json\`, \`allowed_modules_json\`, \`latitude\`, \`longitude\`, \`is_active\`) VALUES (${sqlVal(b.id)}, ${sqlVal(b.name)}, ${sqlVal(b.code)}, ${sqlVal(b.prefix)}, ${sqlVal(b.city)}, ${sqlVal(b.address)}, ${sqlVal(b.phone)}, ${sqlVal(b.email)}, ${sqlVal(JSON.stringify(b.socialLinks ?? {}))}, ${sqlVal(JSON.stringify(b.allowedModules ?? []))}, ${sqlVal(b.latitude ?? null)}, ${sqlVal(b.longitude ?? null)}, ${sqlVal(b.isActive)}) ON DUPLICATE KEY UPDATE \`name\` = VALUES(\`name\`), \`city\` = VALUES(\`city\`), \`address\` = VALUES(\`address\`), \`phone\` = VALUES(\`phone\`), \`email\` = VALUES(\`email\`);`
    );
  }
  lines.push('');

  for (const p of db.packages) {
    const cat = p.category === 'business' ? 'business' : 'domestic';
    lines.push(
      `INSERT INTO \`packages\` (\`id\`, \`branch_id\`, \`name\`, \`speed_mbps\`, \`data_cap_gb\`, \`price\`, \`validity_days\`, \`tax_percent\`, \`setup_fee\`, \`category\`, \`description\`, \`features_json\`, \`is_active\`) VALUES (${sqlVal(p.id)}, ${sqlVal(p.branchId)}, ${sqlVal(p.name)}, ${sqlVal(p.speedMbps)}, ${sqlVal(p.dataCapGb)}, ${sqlVal(p.price)}, ${sqlVal(p.validityDays)}, ${sqlVal(p.taxPercent)}, ${sqlVal(p.setupFee)}, ${sqlVal(cat)}, ${sqlVal(p.description ?? '')}, ${sqlVal(JSON.stringify(p.features ?? []))}, ${sqlVal(p.isActive)}) ON DUPLICATE KEY UPDATE \`name\` = VALUES(\`name\`), \`price\` = VALUES(\`price\`), \`description\` = VALUES(\`description\`), \`features_json\` = VALUES(\`features_json\`);`
    );
  }
  lines.push('');

  for (const c of db.coverageAreas) {
    lines.push(
      `INSERT INTO \`coverage_areas\` (\`id\`, \`branch_id\`, \`area_name\`, \`city\`, \`status\`, \`estimated_completion\`, \`households_covered\`, \`latitude\`, \`longitude\`) VALUES (${sqlVal(c.id)}, ${sqlVal(c.branchId)}, ${sqlVal(c.areaName)}, ${sqlVal(c.city)}, ${sqlVal(c.status)}, ${sqlVal(c.estimatedCompletion)}, ${sqlVal(c.householdsCovered)}, ${sqlVal(c.latitude ?? null)}, ${sqlVal(c.longitude ?? null)}) ON DUPLICATE KEY UPDATE \`area_name\` = VALUES(\`area_name\`), \`status\` = VALUES(\`status\`), \`households_covered\` = VALUES(\`households_covered\`);`
    );
  }
  lines.push('');

  if (db.siteCms) {
    const version = db.siteCms.meta?.version ?? '1.0.0';
    lines.push(
      `INSERT INTO \`site_cms\` (\`id\`, \`version\`, \`cms_json\`, \`updated_by\`) VALUES (1, ${sqlVal(version)}, ${sqlVal(JSON.stringify(db.siteCms))}, 'Export') ON DUPLICATE KEY UPDATE \`version\` = VALUES(\`version\`), \`cms_json\` = VALUES(\`cms_json\`);`
    );
    lines.push('');
  }

  lines.push('SET FOREIGN_KEY_CHECKS = 1;');
  return lines.join('\n') + '\n';
}
