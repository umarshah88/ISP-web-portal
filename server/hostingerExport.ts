import fs from 'fs';
import path from 'path';
import type { AppDatabase } from '../src/shared/types.ts';
import { buildZipBuffer, type ZipEntry } from './zipBuilder.ts';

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
    key: 'index-php',
    downloadName: 'index.php',
    targetPath: 'public_html/index.php',
    relativeSource: 'public_html/index.php',
    description: 'Auto-launches /install.php when visiting nexgentele.com until locked',
    contentType: 'text/plain; charset=utf-8',
  },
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
    description: 'PHP 8.1+ install wizard (quote-aware SQL import, checks, lockfile)',
    contentType: 'text/plain; charset=utf-8',
  },
  {
    key: 'api-index-php',
    downloadName: 'index.php',
    targetPath: 'public_html/api/index.php',
    relativeSource: 'public_html/api/index.php',
    description: 'PHP 8.1+ PDO MySQL REST API matching the React frontend contracts',
    contentType: 'text/plain; charset=utf-8',
  },
  {
    key: 'htaccess',
    downloadName: 'hostinger.htaccess',
    targetPath: 'public_html/.htaccess',
    relativeSource: 'public_html/.htaccess',
    description: 'Apache/LiteSpeed rewrite rules routing /api/* to PHP & SPA to index.php',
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
      `INSERT INTO \`branches\` (\`id\`, \`name\`, \`code\`, \`prefix\`, \`city\`, \`address\`, \`phone\`, \`email\`, \`social_links_json\`, \`allowed_modules_json\`, \`services_summary\`, \`invoice_notes\`, \`bank_accounts_text\`, \`latitude\`, \`longitude\`, \`is_active\`) VALUES (${sqlVal(b.id)}, ${sqlVal(b.name)}, ${sqlVal(b.code)}, ${sqlVal(b.prefix)}, ${sqlVal(b.city)}, ${sqlVal(b.address)}, ${sqlVal(b.phone)}, ${sqlVal(b.email)}, ${sqlVal(JSON.stringify(b.socialLinks ?? {}))}, ${sqlVal(JSON.stringify(b.allowedModules ?? []))}, ${sqlVal(b.servicesSummary ?? '')}, ${sqlVal(b.invoiceNotes ?? '')}, ${sqlVal(b.bankAccountsText ?? '')}, ${sqlVal(b.latitude ?? null)}, ${sqlVal(b.longitude ?? null)}, ${sqlVal(b.isActive)}) ON DUPLICATE KEY UPDATE \`name\` = VALUES(\`name\`), \`city\` = VALUES(\`city\`), \`address\` = VALUES(\`address\`), \`phone\` = VALUES(\`phone\`), \`email\` = VALUES(\`email\`), \`services_summary\` = VALUES(\`services_summary\`), \`invoice_notes\` = VALUES(\`invoice_notes\`), \`bank_accounts_text\` = VALUES(\`bank_accounts_text\`);`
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

function collectDirectoryEntries(
  absDir: string,
  zipPrefix: string,
  entries: ZipEntry[],
  seen: Set<string>,
  skipNames: Set<string> = new Set()
): void {
  if (!fs.existsSync(absDir)) return;
  for (const item of fs.readdirSync(absDir, { withFileTypes: true })) {
    if (skipNames.has(item.name)) continue;
    const fullPath = path.join(absDir, item.name);
    const zipName = zipPrefix ? `${zipPrefix}/${item.name}` : item.name;
    if (item.isDirectory()) {
      collectDirectoryEntries(fullPath, zipName, entries, seen, skipNames);
    } else if (item.isFile() && !seen.has(zipName)) {
      seen.add(zipName);
      entries.push({ name: zipName, data: fs.readFileSync(fullPath) });
    }
  }
}

/**
 * Builds the complete Hostinger shared hosting ZIP ready to extract directly
 * inside public_html/. Visiting nexgentele.com immediately starts install.php
 * until storage/install.lock is created. Also bundles database/schema.sql,
 * database/seed.sql, Laravel 11/12 files, and full source code under source/.
 */
export function buildCompleteHostingerZip(db: AppDatabase): Buffer {
  const cwd = process.cwd();
  const entries: ZipEntry[] = [];
  const seen = new Set<string>();

  const pushFile = (zipName: string, data: Buffer) => {
    const normalized = zipName.replace(/^\/+/, '');
    if (seen.has(normalized)) return;
    seen.add(normalized);
    entries.push({ name: normalized, data });
  };

  // 1. Root Hostinger PHP/Apache files (extract straight into public_html/)
  const rootMappings: Array<[string, string]> = [
    ['index.php', 'public_html/index.php'],
    ['.htaccess', 'public_html/.htaccess'],
    ['ads.txt', 'public_html/ads.txt'],
    ['install.php', 'public_html/install.php'],
    ['api/index.php', 'public_html/api/index.php'],
    ['database/schema.sql', 'database/schema.sql'],
    ['database/.htaccess', 'public_html/database/.htaccess'],
    ['storage/.htaccess', 'public_html/storage/.htaccess'],
    ['README.md', 'README.md'],
    [
      'laravel/database/migrations/2026_01_01_000000_create_nexgen_tables.php',
      'laravel/database/migrations/2026_01_01_000000_create_nexgen_tables.php',
    ],
    ['laravel/routes/api.php', 'laravel/routes/api.php'],
  ];

  for (const [zipName, rel] of rootMappings) {
    const full = path.resolve(HOSTINGER_ROOT, rel);
    if (fs.existsSync(full)) {
      pushFile(zipName, fs.readFileSync(full));
    }
  }

  // Ensure storage/ directory exists upon unzip
  pushFile('storage/.gitkeep', Buffer.from('', 'utf8'));

  // 2. Live non-secret MySQL seed.sql (branches, packages, coverage areas, CMS)
  pushFile('database/seed.sql', Buffer.from(buildMySqlSeedSql(db), 'utf8'));

  // 3. Complete compiled React SPA from dist/ (index.html, assets/*, brand/*, PWA icons)
  const distDir = path.resolve(cwd, 'dist');
  const distIndexPath = path.join(distDir, 'index.html');
  const distAssetsPath = path.join(distDir, 'assets');
  if (!fs.existsSync(distIndexPath) || !fs.existsSync(distAssetsPath)) {
    throw new Error(
      'Compiled frontend bundle (dist/index.html and dist/assets/) is missing. Run "npm run build" before downloading the Hostinger ZIP.'
    );
  }
  const distHtml = fs.readFileSync(distIndexPath, 'utf8');
  if (/\/src\/main\.(tsx|ts)/i.test(distHtml) || !/\/assets\/[^"']+\.js/i.test(distHtml)) {
    throw new Error(
      'dist/index.html is not a valid compiled production bundle. Run "npm run build" and try downloading again.'
    );
  }
  collectDirectoryEntries(distDir, '', entries, seen, new Set(['src', 'index.php', '.htaccess']));

  // 4. Complete source code under source/ (excludes node_modules, .git, data, .env, secrets)
  const sourceSkip = new Set([
    'node_modules',
    '.git',
    'data',
    '.env',
    '.env.local',
    '.env.production',
    '.playwright-cli',
    'dist',
    'dev-dist',
    'hostinger-php-laravel',
  ]);
  const rootSourceFiles = [
    'package.json',
    'vite.config.ts',
    'tsconfig.json',
    'index.html',
    'server.ts',
    '.env.example',
    'metadata.json',
  ];
  for (const file of rootSourceFiles) {
    const full = path.resolve(cwd, file);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      pushFile(`source/${file}`, fs.readFileSync(full));
    }
  }
  collectDirectoryEntries(path.resolve(cwd, 'src'), 'source/src', entries, seen, sourceSkip);
  collectDirectoryEntries(path.resolve(cwd, 'server'), 'source/server', entries, seen, sourceSkip);
  collectDirectoryEntries(path.resolve(cwd, 'public'), 'source/public', entries, seen, sourceSkip);

  return buildZipBuffer(entries);
}
