import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import type { InstallCheckItem, InstallDbConfig } from '../src/shared/installChecks.ts';

const ROOT_DIR = process.cwd();
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DB_PATH = path.join(DATA_DIR, 'nexgen-db.json');
const LOCK_PATH = path.join(DATA_DIR, 'install.lock');
const RUNTIME_CFG_PATH = path.join(DATA_DIR, 'runtime-config.json');

export interface InstallLockRecord {
  installedAt: string;
  adminEmail: string;
  dbMode: 'json' | 'mysql' | 'postgres';
}

export function isInstallLocked(): boolean {
  return fs.existsSync(LOCK_PATH);
}

export function readInstallLock(): InstallLockRecord | null {
  try {
    if (!fs.existsSync(LOCK_PATH)) return null;
    return JSON.parse(fs.readFileSync(LOCK_PATH, 'utf-8')) as InstallLockRecord;
  } catch {
    return null;
  }
}

export function writeInstallLock(record: InstallLockRecord): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(LOCK_PATH, JSON.stringify(record, null, 2), 'utf-8');
}

export function readSavedDbConfig(): Omit<InstallDbConfig, 'password'> {
  try {
    if (fs.existsSync(RUNTIME_CFG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(RUNTIME_CFG_PATH, 'utf-8')) as {
        db?: Partial<InstallDbConfig>;
      };
      const db = parsed.db ?? {};
      return {
        mode: db.mode === 'mysql' || db.mode === 'postgres' ? db.mode : 'json',
        host: db.host || 'localhost',
        port: Number(db.port || 0),
        database: db.database || 'data/nexgen-db.json',
        username: db.username || 'local',
      };
    }
  } catch {
    // ignore corrupted config
  }
  return {
    mode: 'json',
    host: 'localhost',
    port: 0,
    database: 'data/nexgen-db.json',
    username: 'local',
  };
}

export function saveRuntimeDbConfig(config: InstallDbConfig): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  // Never store plaintext password inside JSON if empty; warn clearly in UI that active engine is JSON unless external adapter is configured
  const payload = {
    updatedAt: new Date().toISOString(),
    db: {
      mode: config.mode,
      host: config.host,
      port: config.port,
      database: config.database,
      username: config.username,
      passwordConfigured: Boolean(config.password),
    },
  };
  fs.writeFileSync(RUNTIME_CFG_PATH, JSON.stringify(payload, null, 2), 'utf-8');
}

function canWriteDir(dirPath: string): { ok: boolean; detail: string } {
  try {
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
    const probe = path.join(dirPath, `.write-test-${Date.now()}`);
    fs.writeFileSync(probe, 'ok', 'utf-8');
    fs.unlinkSync(probe);
    return { ok: true, detail: `Writable (${dirPath})` };
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : 'Directory is not writable',
    };
  }
}

function hasNodeModule(pkgName: string): boolean {
  return fs.existsSync(path.join(ROOT_DIR, 'node_modules', pkgName));
}

export function runInstallChecks(): {
  checks: InstallCheckItem[];
  ready: boolean;
  summary: { ok: number; warn: number; fail: number };
  system: {
    nodeVersion: string;
    platform: string;
    arch: string;
    memoryFreeMb: number;
    memoryTotalMb: number;
  };
} {
  const checks: InstallCheckItem[] = [];

  // Runtime checks
  const nodeVer = process.versions.node;
  const majorNode = Number(nodeVer.split('.')[0] || 0);
  checks.push({
    id: 'node_version',
    category: 'runtime',
    label: 'Node.js Runtime (>= v18)',
    status: majorNode >= 18 ? 'ok' : 'fail',
    detail: `Running Node.js v${nodeVer} (Note: Not compatible with PHP/Laravel shared hosting)`,
    required: true,
  });

  const distExists = fs.existsSync(path.join(ROOT_DIR, 'dist', 'index.html'));
  checks.push({
    id: 'dist_build',
    category: 'runtime',
    label: 'Production Build (dist/)',
    status: distExists ? 'ok' : 'warn',
    detail: distExists
      ? 'Production bundle dist/index.html is ready.'
      : 'Not built yet — run npm run build before production launch.',
    required: false,
  });

  // Permissions checks
  const dataPerm = canWriteDir(DATA_DIR);
  checks.push({
    id: 'perm_data',
    category: 'permissions',
    label: 'Data Directory Write Permission (data/)',
    status: dataPerm.ok ? 'ok' : 'fail',
    detail: dataPerm.ok ? 'Read & write verified on data/' : dataPerm.detail,
    required: true,
  });

  const dbExists = fs.existsSync(DB_PATH);
  let dbWritable = false;
  if (dbExists) {
    try {
      fs.accessSync(DB_PATH, fs.constants.R_OK | fs.constants.W_OK);
      dbWritable = true;
    } catch {
      dbWritable = false;
    }
  }
  checks.push({
    id: 'perm_db_file',
    category: 'permissions',
    label: 'Database File Access (data/nexgen-db.json)',
    status: dbExists && dbWritable ? 'ok' : dataPerm.ok ? 'warn' : 'fail',
    detail:
      dbExists && dbWritable
        ? 'Primary JSON datastore is readable and writable.'
        : dbExists
          ? 'File exists but lacks read/write permission.'
          : 'Will be initialized automatically on first write.',
    required: true,
  });

  const envWritable = canWriteDir(ROOT_DIR);
  checks.push({
    id: 'perm_root',
    category: 'permissions',
    label: 'App Root Access',
    status: envWritable.ok ? 'ok' : 'warn',
    detail: envWritable.ok ? 'Root folder is accessible.' : envWritable.detail,
    required: false,
  });

  // Dependency checks
  const requiredPkgs = ['express', 'react', 'vite', 'dotenv', 'firebase'];
  const missingPkgs = requiredPkgs.filter((p) => !hasNodeModule(p));
  checks.push({
    id: 'deps_core',
    category: 'dependencies',
    label: 'Core Node Dependencies',
    status: missingPkgs.length === 0 ? 'ok' : 'fail',
    detail:
      missingPkgs.length === 0
        ? `All required packages installed (${requiredPkgs.join(', ')}).`
        : `Missing packages: ${missingPkgs.join(', ')}. Run npm install.`,
    required: true,
  });

  const hasMaps = hasNodeModule('@vis.gl/react-google-maps');
  checks.push({
    id: 'deps_maps',
    category: 'dependencies',
    label: 'Google Maps SDK Package',
    status: hasMaps ? 'ok' : 'warn',
    detail: hasMaps ? '@vis.gl/react-google-maps installed.' : 'Optional Maps package missing.',
    required: false,
  });

  // Integrations checks
  const hasFirebaseCfg = fs.existsSync(path.join(ROOT_DIR, 'firebase-applet-config.json'));
  checks.push({
    id: 'int_firebase',
    category: 'integrations',
    label: 'Firebase & Google Sign-In Config',
    status: hasFirebaseCfg ? 'ok' : 'warn',
    detail: hasFirebaseCfg
      ? 'firebase-applet-config.json detected (Google Sign-In & Calendar ready).'
      : 'Add firebase-applet-config.json to enable Google Sign-In.',
    required: false,
  });

  const indexHtmlPath = path.join(ROOT_DIR, 'index.html');
  const hasAdsense =
    fs.existsSync(indexHtmlPath) &&
    fs.readFileSync(indexHtmlPath, 'utf-8').includes('adsbygoogle.js');
  checks.push({
    id: 'int_adsense',
    category: 'integrations',
    label: 'Google AdSense Monetization Script',
    status: hasAdsense ? 'ok' : 'warn',
    detail: hasAdsense
      ? 'AdSense verification script embedded in index.html.'
      : 'AdSense script not detected in index.html.',
    required: false,
  });

  const hasSessionSecret = Boolean(process.env.SESSION_SECRET?.trim());
  checks.push({
    id: 'int_session',
    category: 'integrations',
    label: 'SESSION_SECRET Environment Variable',
    status: hasSessionSecret ? 'ok' : 'warn',
    detail: hasSessionSecret
      ? 'Custom SESSION_SECRET configured in environment.'
      : 'Using ephemeral fallback secret — set SESSION_SECRET in production .env.',
    required: false,
  });

  const summary = {
    ok: checks.filter((c) => c.status === 'ok').length,
    warn: checks.filter((c) => c.status === 'warn').length,
    fail: checks.filter((c) => c.status === 'fail').length,
  };

  return {
    checks,
    ready: summary.fail === 0,
    summary,
    system: {
      nodeVersion: nodeVer,
      platform: os.platform(),
      arch: os.arch(),
      memoryFreeMb: Math.round(os.freemem() / 1024 / 1024),
      memoryTotalMb: Math.round(os.totalmem() / 1024 / 1024),
    },
  };
}

export async function testDatabaseConnection(
  config: InstallDbConfig
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const start = Date.now();
  if (config.mode === 'json') {
    const check = canWriteDir(DATA_DIR);
    if (!check.ok) {
      return { ok: false, latencyMs: Date.now() - start, message: check.detail };
    }
    return {
      ok: true,
      latencyMs: Date.now() - start,
      message: 'Local JSON datastore (data/nexgen-db.json) is accessible and writable.',
    };
  }

  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (ok: boolean, message: string) => {
      if (settled) return;
      settled = true;
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      resolve({ ok, latencyMs: Date.now() - start, message });
    };

    socket.setTimeout(3500);
    socket.once('connect', () => {
      finish(
        true,
        `${config.mode.toUpperCase()} host ${config.host}:${config.port} is reachable via TCP. Connection profile saved for deployment; active runtime currently stores records in data/nexgen-db.json.`
      );
    });
    socket.once('timeout', () => {
      finish(false, `Timed out connecting to ${config.host}:${config.port} after 3.5s.`);
    });
    socket.once('error', (err) => {
      finish(false, `Could not reach ${config.host}:${config.port} (${err.message}).`);
    });
    socket.connect(config.port, config.host);
  });
}

export function getFirebaseWebApiKey(): string | null {
  try {
    const cfgPath = path.join(ROOT_DIR, 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as { apiKey?: string };
    return parsed.apiKey?.trim() || null;
  } catch {
    return null;
  }
}
