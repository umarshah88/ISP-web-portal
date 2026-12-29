import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  isSafeArchiveEntryPath,
  validateGitHubRepoConfig,
} from '../src/shared/platformRules.ts';
import { circuitBreakers, logStructured } from './platformInfra.ts';

const WORKSPACE_ROOT = path.resolve(process.cwd());
const DATA_DIR = path.resolve(WORKSPACE_ROOT, 'data');
const CONFIG_PATH = path.resolve(DATA_DIR, 'github-updater.json');
const UPDATE_BACKUP_DIR = path.resolve(DATA_DIR, 'update-backups');

export interface GitHubUpdaterConfig {
  owner: string;
  repo: string;
  branch: string;
  installedSha: string | null;
  installedVersion: string | null;
  lastCheckedAt: string | null;
  lastUpdatedAt: string | null;
}

export interface GitHubUpdateSnapshot {
  id: string;
  createdAt: string;
  previousSha: string | null;
  targetSha: string;
  actorName: string;
  files: Array<{ path: string; existedBefore: boolean; backupKey: string }>;
}

const DEFAULT_CONFIG: GitHubUpdaterConfig = {
  owner: process.env.GITHUB_UPDATE_OWNER?.trim() || 'umarshah88',
  repo: process.env.GITHUB_UPDATE_REPO?.trim() || 'ISP-web-portal',
  branch: process.env.GITHUB_UPDATE_BRANCH?.trim() || 'main',
  installedSha: null,
  installedVersion: null,
  lastCheckedAt: null,
  lastUpdatedAt: null,
};

export function readGitHubUpdaterConfig(): GitHubUpdaterConfig {
  try {
    if (!fs.existsSync(CONFIG_PATH)) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      owner: parsed?.owner || DEFAULT_CONFIG.owner,
      repo: parsed?.repo || DEFAULT_CONFIG.repo,
      branch: parsed?.branch || DEFAULT_CONFIG.branch,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveGitHubUpdaterConfig(input: {
  owner: string;
  repo: string;
  branch?: string;
}): GitHubUpdaterConfig {
  const checked = validateGitHubRepoConfig(input);
  if (!checked.ok) throw new Error(checked.error);
  const current = readGitHubUpdaterConfig();
  const next: GitHubUpdaterConfig = {
    ...current,
    owner: checked.owner,
    repo: checked.repo,
    branch: checked.branch,
  };
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), { mode: 0o600 });
  return next;
}

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'NexGenTelecom-Admin-Updater/1.0',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const token = process.env.GITHUB_TOKEN?.trim();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export async function checkGitHubUpdates(): Promise<{
  configured: boolean;
  updateAvailable: boolean;
  currentSha: string | null;
  latestSha: string | null;
  latestMessage: string | null;
  latestAuthor: string | null;
  latestDate: string | null;
  latestUrl: string | null;
  config: GitHubUpdaterConfig;
}> {
  const cfg = readGitHubUpdaterConfig();
  if (!cfg.owner || !cfg.repo) {
    return {
      configured: false,
      updateAvailable: false,
      currentSha: cfg.installedSha,
      latestSha: null,
      latestMessage: null,
      latestAuthor: null,
      latestDate: null,
      latestUrl: null,
      config: cfg,
    };
  }
  const checked = validateGitHubRepoConfig(cfg);
  if (!checked.ok) throw new Error(checked.error);

  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(checked.owner)}/${encodeURIComponent(checked.repo)}/commits/${encodeURIComponent(checked.branch)}`;
  const commit = await circuitBreakers.github.execute(async () => {
    const resp = await fetch(apiUrl, {
      headers: githubHeaders(),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      if (resp.status === 404) {
        throw new Error(
          `GitHub returned HTTP 404 for ${checked.owner}/${checked.repo}@${checked.branch}. If this repository is private, set the GITHUB_TOKEN environment variable on your server (or make the repo public) so update checks can read it.`
        );
      }
      throw new Error(`GitHub API returned HTTP ${resp.status}. Verify repo name, branch, and visibility.`);
    }
    return (await resp.json()) as {
      sha?: string;
      html_url?: string;
      commit?: { message?: string; author?: { name?: string; date?: string } };
    };
  });

  const latestSha = String(commit.sha || '').trim() || null;
  cfg.lastCheckedAt = new Date().toISOString();
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), { mode: 0o600 });

  return {
    configured: true,
    updateAvailable: Boolean(latestSha && latestSha !== cfg.installedSha),
    currentSha: cfg.installedSha,
    latestSha,
    latestMessage: commit.commit?.message?.split('\n')[0] || null,
    latestAuthor: commit.commit?.author?.name || null,
    latestDate: commit.commit?.author?.date || null,
    latestUrl: commit.html_url || null,
    config: cfg,
  };
}

/**
 * Pure-TS bounded USTar parser so we never invoke shell `tar` (zero command injection)
 * and inspect every entry path strictly before writing anything to disk.
 */
function parseUstarFiles(tarBuf: Buffer, maxFiles = 600, maxTotalBytes = 25_000_000): Array<{ rawPath: string; content: Buffer }> {
  const files: Array<{ rawPath: string; content: Buffer }> = [];
  let offset = 0;
  let totalBytes = 0;
  while (offset + 512 <= tarBuf.length) {
    const header = tarBuf.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    const rawName = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const typeFlag = header[156];
    const sizeOctal = header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim();
    const size = Number.parseInt(sizeOctal || '0', 8);
    offset += 512;
    if (!Number.isFinite(size) || size < 0 || offset + size > tarBuf.length) break;

    const fullName = prefix ? `${prefix}/${rawName}` : rawName;
    const isRegularFile = typeFlag === 0 || typeFlag === 48 /* '0' */;
    if (isRegularFile && fullName) {
      totalBytes += size;
      if (files.length >= maxFiles || totalBytes > maxTotalBytes) {
        throw new Error('GitHub update archive exceeds safe extraction limits.');
      }
      files.push({
        rawPath: fullName,
        content: Buffer.from(tarBuf.subarray(offset, offset + size)),
      });
    }
    offset += Math.ceil(size / 512) * 512;
  }
  return files;
}

function listUpdateSnapshotsInternal(): GitHubUpdateSnapshot[] {
  if (!fs.existsSync(UPDATE_BACKUP_DIR)) return [];
  const out: GitHubUpdateSnapshot[] = [];
  for (const name of fs.readdirSync(UPDATE_BACKUP_DIR)) {
    if (!/^upd-\d+-[a-f0-9]+$/.test(name)) continue;
    const metaPath = path.resolve(UPDATE_BACKUP_DIR, name, 'meta.json');
    if (!fs.existsSync(metaPath)) continue;
    try {
      out.push(JSON.parse(fs.readFileSync(metaPath, 'utf8')) as GitHubUpdateSnapshot);
    } catch {
      // skip invalid
    }
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 20);
}

export function listUpdateSnapshots(): GitHubUpdateSnapshot[] {
  return listUpdateSnapshotsInternal();
}

export function rollbackGitHubUpdate(snapshotId: string): { restoredCount: number } {
  if (!/^upd-\d+-[a-f0-9]+$/.test(snapshotId)) {
    throw new Error('Invalid update snapshot ID.');
  }
  const snapDir = path.resolve(UPDATE_BACKUP_DIR, snapshotId);
  if (!snapDir.startsWith(UPDATE_BACKUP_DIR + path.sep) || !fs.existsSync(snapDir)) {
    throw new Error('Update snapshot not found.');
  }
  const meta = JSON.parse(fs.readFileSync(path.resolve(snapDir, 'meta.json'), 'utf8')) as GitHubUpdateSnapshot;
  let restoredCount = 0;
  for (const f of meta.files) {
    const target = path.resolve(WORKSPACE_ROOT, f.path);
    if (!target.startsWith(WORKSPACE_ROOT + path.sep)) continue;
    if (f.existedBefore) {
      const bak = path.resolve(snapDir, path.basename(f.backupKey));
      if (bak.startsWith(snapDir + path.sep) && fs.existsSync(bak)) {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(bak, target);
        restoredCount++;
      }
    } else if (fs.existsSync(target)) {
      fs.unlinkSync(target);
      restoredCount++;
    }
  }
  const cfg = readGitHubUpdaterConfig();
  cfg.installedSha = meta.previousSha;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  logStructured('warn', 'github_update_rolled_back', { snapshotId, restoredCount });
  return { restoredCount };
}

export async function installGitHubUpdate(params: {
  actorName: string;
  targetSha?: string;
}): Promise<{
  snapshotId: string;
  installedSha: string;
  updatedFilesCount: number;
  rolledBack: boolean;
}> {
  const status = await checkGitHubUpdates();
  if (!status.configured) throw new Error('GitHub repository is not configured yet.');
  const targetSha = String(params.targetSha || status.latestSha || '').trim();
  if (!/^[a-f0-9]{7,40}$/i.test(targetSha)) {
    throw new Error('Invalid target commit SHA.');
  }
  const cfg = readGitHubUpdaterConfig();
  const tarballUrl = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/tarball/${encodeURIComponent(targetSha)}`;

  const gzBuf = await circuitBreakers.github.execute(async () => {
    const resp = await fetch(tarballUrl, {
      headers: githubHeaders(),
      redirect: 'follow',
      signal: AbortSignal.timeout(45_000),
    });
    if (!resp.ok) {
      throw new Error(`Failed to download update tarball from GitHub (HTTP ${resp.status}).`);
    }
    const finalHost = new URL(resp.url).hostname.toLowerCase();
    if (finalHost !== 'api.github.com' && finalHost !== 'codeload.github.com' && finalHost !== 'github.com') {
      throw new Error('Blocked unexpected redirect host during update download.');
    }
    return Buffer.from(await resp.arrayBuffer());
  });

  const tarBuf = zlib.gunzipSync(gzBuf);
  const entries = parseUstarFiles(tarBuf);

  const safeEntries: Array<{ relPath: string; content: Buffer }> = [];
  for (const e of entries) {
    const rel = isSafeArchiveEntryPath(e.rawPath);
    if (!rel) continue;
    // Only update application code & hostinger assets; never overwrite secrets or runtime data
    if (
      rel.startsWith('src/') ||
      rel.startsWith('server/') ||
      rel.startsWith('hostinger-php-laravel/') ||
      rel.startsWith('deploy/') ||
      rel === 'index.html'
    ) {
      safeEntries.push({ relPath: rel, content: e.content });
    }
  }
  if (safeEntries.length === 0) {
    throw new Error('No valid application files were found in the GitHub release archive.');
  }

  const snapshotId = `upd-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const snapDir = path.resolve(UPDATE_BACKUP_DIR, snapshotId);
  fs.mkdirSync(snapDir, { recursive: true, mode: 0o700 });
  const snapFiles: GitHubUpdateSnapshot['files'] = [];

  for (const item of safeEntries) {
    const target = path.resolve(WORKSPACE_ROOT, item.relPath);
    if (!target.startsWith(WORKSPACE_ROOT + path.sep)) continue;
    const backupKey = crypto.createHash('sha256').update(item.relPath).digest('hex').slice(0, 24) + '.bak';
    const existedBefore = fs.existsSync(target);
    if (existedBefore) {
      fs.copyFileSync(target, path.resolve(snapDir, backupKey));
    }
    snapFiles.push({ path: item.relPath, existedBefore, backupKey });
  }

  const meta: GitHubUpdateSnapshot = {
    id: snapshotId,
    createdAt: new Date().toISOString(),
    previousSha: cfg.installedSha,
    targetSha,
    actorName: params.actorName,
    files: snapFiles,
  };
  fs.writeFileSync(path.resolve(snapDir, 'meta.json'), JSON.stringify(meta, null, 2), { mode: 0o600 });

  let updatedFilesCount = 0;
  try {
    for (const item of safeEntries) {
      const target = path.resolve(WORKSPACE_ROOT, item.relPath);
      if (!target.startsWith(WORKSPACE_ROOT + path.sep)) continue;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, item.content);
      updatedFilesCount++;
    }
    // Post-install sanity check
    if (fs.existsSync(path.resolve(WORKSPACE_ROOT, 'index.html')) === false) {
      throw new Error('Post-install sanity check failed: index.html missing.');
    }
    cfg.installedSha = targetSha;
    cfg.lastUpdatedAt = new Date().toISOString();
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), { mode: 0o600 });
    logStructured('info', 'github_update_installed', { snapshotId, targetSha, updatedFilesCount });
    return { snapshotId, installedSha: targetSha, updatedFilesCount, rolledBack: false };
  } catch (err) {
    // Automated rollback on failure!
    rollbackGitHubUpdate(snapshotId);
    throw new Error(
      `Update failed and was automatically rolled back (${err instanceof Error ? err.message : String(err)}).`
    );
  }
}
