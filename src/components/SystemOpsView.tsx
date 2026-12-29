import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  DownloadCloud,
  GitBranch,
  HardDrive,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import type { User } from '../shared/types';
import { EmptyState } from './UiPrimitives';

interface SystemOverview {
  service: {
    stateless: boolean;
    nodeVersion: string;
    uptimeSec: number;
    memoryMb: number;
    compression: string;
    passwordHashing: string;
    secureCookies: string;
    rateLimiting: string;
    idempotency: string;
    requestTimeoutMs: number;
  };
  cache: {
    backend: string;
    redisConfigured: boolean;
    redisConnected: boolean;
    lastRedisError: string | null;
    entries: number;
    hits: number;
    misses: number;
    hitRatePercent: number;
  };
  observability: {
    totalSampledRequests: number;
    p50Ms: number;
    p95Ms: number;
    p99Ms: number;
    routes: Array<{ route: string; count: number; p50Ms: number; p95Ms: number; p99Ms: number }>;
    recentSpans: Array<{
      traceId: string;
      spanId: string;
      method: string;
      route: string;
      statusCode: number;
      durationMs: number;
      startedAt: string;
    }>;
    recentLogs: Array<{ ts: string; level: string; event: string; traceId?: string }>;
  };
  circuitBreakers: Array<{
    name: string;
    state: 'closed' | 'open' | 'half_open';
    failureCount: number;
    successCount: number;
    lastError: string | null;
  }>;
  jobQueue: {
    pendingCount: number;
    running: boolean;
    jobs: Array<{
      id: string;
      type: string;
      status: string;
      createdAt: string;
      summary: string;
      error?: string;
    }>;
  };
  backups: Array<{ id: string; createdAt: string; sizeBytes: number; reason: string }>;
  githubUpdater: {
    config: {
      owner: string;
      repo: string;
      branch: string;
      installedSha: string | null;
      lastCheckedAt: string | null;
      lastUpdatedAt: string | null;
    };
    tokenConfigured: boolean;
    snapshots: Array<{
      id: string;
      createdAt: string;
      previousSha: string | null;
      targetSha: string;
      actorName: string;
      files: Array<{ path: string }>;
    }>;
  };
}

interface UpdateCheckResult {
  configured: boolean;
  updateAvailable: boolean;
  currentSha: string | null;
  latestSha: string | null;
  latestMessage: string | null;
  latestAuthor: string | null;
  latestDate: string | null;
}

export const SystemOpsView: React.FC<{ activeUser: User }> = ({ activeUser }) => {
  const [overview, setOverview] = useState<SystemOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // GitHub updater state (pre-linked to the official repo by default)
  const [ghOwner, setGhOwner] = useState('umarshah88');
  const [ghRepo, setGhRepo] = useState('ISP-web-portal');
  const [ghBranch, setGhBranch] = useState('main');
  const [ghSaving, setGhSaving] = useState(false);
  const [ghChecking, setGhChecking] = useState(false);
  const [ghInstalling, setGhInstalling] = useState(false);
  const [ghResult, setGhResult] = useState<UpdateCheckResult | null>(null);
  const [confirmRollbackId, setConfirmRollbackId] = useState<string | null>(null);
  const [confirmRestoreBackupId, setConfirmRestoreBackupId] = useState<string | null>(null);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<SystemOverview>(
        '/api/admin/system/overview',
        { method: 'GET' },
        activeUser.id
      );
      setOverview(res);
      const ghCfg = res.githubUpdater?.config;
      if (ghCfg?.owner) setGhOwner(ghCfg.owner);
      if (ghCfg?.repo) setGhRepo(ghCfg.repo);
      if (ghCfg?.branch) setGhBranch(ghCfg.branch);
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to load System Ops metrics.',
      });
    } finally {
      setLoading(false);
    }
  }, [activeUser.id]);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  const handleFlushCache = async () => {
    try {
      await apiRequest('/api/admin/system/cache/flush', { method: 'POST' }, activeUser.id);
      setBanner({ type: 'success', message: 'Application cache flushed cleanly.' });
      await fetchOverview();
    } catch (err) {
      setBanner({ type: 'error', message: err instanceof Error ? err.message : 'Cache flush failed.' });
    }
  };

  const handleCreateBackup = async () => {
    try {
      await apiRequest(
        '/api/admin/system/backups',
        { method: 'POST', body: JSON.stringify({ reason: 'manual_admin' }) },
        activeUser.id
      );
      setBanner({ type: 'success', message: 'Database backup queued in background worker.' });
      window.setTimeout(() => void fetchOverview(), 800);
    } catch (err) {
      setBanner({ type: 'error', message: err instanceof Error ? err.message : 'Backup failed.' });
    }
  };

  const handleRestoreBackup = async (backupId: string) => {
    try {
      await apiRequest(
        '/api/admin/system/backups/restore',
        { method: 'POST', body: JSON.stringify({ backupId }) },
        activeUser.id
      );
      setConfirmRestoreBackupId(null);
      setBanner({ type: 'success', message: `Restored backup ${backupId} cleanly.` });
      await fetchOverview();
    } catch (err) {
      setBanner({ type: 'error', message: err instanceof Error ? err.message : 'Restore failed.' });
    }
  };

  const handleSaveGhConfig = async () => {
    setGhSaving(true);
    setBanner(null);
    try {
      await apiRequest(
        '/api/admin/system/github/config',
        {
          method: 'POST',
          body: JSON.stringify({ owner: ghOwner, repo: ghRepo, branch: ghBranch }),
        },
        activeUser.id
      );
      setBanner({ type: 'success', message: `Saved GitHub source: ${ghOwner}/${ghRepo}@${ghBranch}` });
      await fetchOverview();
    } catch (err) {
      setBanner({ type: 'error', message: err instanceof Error ? err.message : 'Invalid GitHub repository.' });
    } finally {
      setGhSaving(false);
    }
  };

  const handleCheckUpdates = async () => {
    setGhChecking(true);
    setBanner(null);
    try {
      const res = await apiRequest<UpdateCheckResult>(
        '/api/admin/system/github/check',
        { method: 'GET' },
        activeUser.id
      );
      setGhResult(res);
      if (!res.configured) {
        setBanner({ type: 'error', message: 'Save a GitHub owner & repository name first.' });
      }
      await fetchOverview();
    } catch (err) {
      setBanner({ type: 'error', message: err instanceof Error ? err.message : 'Check updates failed.' });
    } finally {
      setGhChecking(false);
    }
  };

  const handleInstallUpdate = async () => {
    setGhInstalling(true);
    setBanner(null);
    try {
      const res = await apiRequest<{
        snapshotId: string;
        installedSha: string;
        updatedFilesCount: number;
      }>(
        '/api/admin/system/github/install',
        {
          method: 'POST',
          body: JSON.stringify({ targetSha: ghResult?.latestSha || undefined }),
        },
        activeUser.id
      );
      setBanner({
        type: 'success',
        message: `Installed ${res.updatedFilesCount} files (${res.installedSha.slice(0, 7)}). Safety snapshot ${res.snapshotId} created — restart server to load backend updates.`,
      });
      setGhResult(null);
      await fetchOverview();
    } catch (err) {
      setBanner({ type: 'error', message: err instanceof Error ? err.message : 'Update install failed.' });
    } finally {
      setGhInstalling(false);
    }
  };

  const handleRollbackUpdate = async (snapshotId: string) => {
    try {
      const res = await apiRequest<{ restoredCount: number }>(
        '/api/admin/system/github/rollback',
        { method: 'POST', body: JSON.stringify({ snapshotId }) },
        activeUser.id
      );
      setConfirmRollbackId(null);
      setBanner({ type: 'success', message: `Rolled back ${res.restoredCount} files from ${snapshotId}.` });
      await fetchOverview();
    } catch (err) {
      setBanner({ type: 'error', message: err instanceof Error ? err.message : 'Rollback failed.' });
    }
  };

  if (loading && !overview) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading system metrics & updater...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {banner && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            {banner.message}
          </span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-[11px] underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-blue-700" /> p95 API Latency
          </div>
          <div className="text-2xl font-display font-bold text-slate-900 tabular-nums">
            {overview?.observability.p95Ms ?? 0} <span className="text-xs font-normal text-slate-500">ms</span>
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            p50: {overview?.observability.p50Ms ?? 0}ms · p99: {overview?.observability.p99Ms ?? 0}ms
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-amber-600" /> Cache Hit Rate
          </div>
          <div className="text-2xl font-display font-bold text-slate-900 tabular-nums">
            {overview?.cache.hitRatePercent ?? 0}%
          </div>
          <div className="text-[11px] text-slate-500">
            {overview?.cache.redisConnected ? 'Redis connected' : 'In-memory LRU fallback'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-emerald-700" /> Runtime & Backups
          </div>
          <div className="text-2xl font-display font-bold text-slate-900 tabular-nums">
            {overview?.backups.length ?? 0}{' '}
            <span className="text-xs font-normal text-slate-500">snapshots</span>
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            {overview?.service.memoryMb ?? 0} MB RSS · Stateless ready
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" /> Job Queue
          </div>
          <div className="text-2xl font-display font-bold text-slate-900 tabular-nums">
            {overview?.jobQueue.pendingCount ?? 0}{' '}
            <span className="text-xs font-normal text-slate-500">queued</span>
          </div>
          <div className="text-[11px] text-slate-500">
            {overview?.observability.totalSampledRequests ?? 0} traced requests
          </div>
        </div>
      </div>

      {/* GitHub Auto-Updater */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-blue-700" />
              GitHub Repository Updates & Auto-Rollback
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Connect your GitHub repository to check for new commits, install updates safely with
              pre-install backups, and automatically roll back on failure.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void fetchOverview()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            type="text"
            value={ghOwner}
            onChange={(e) => setGhOwner(e.target.value)}
            placeholder="Owner / Org (e.g. nexgen-isp)"
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
          <input
            type="text"
            value={ghRepo}
            onChange={(e) => setGhRepo(e.target.value)}
            placeholder="Repository name"
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
          <input
            type="text"
            value={ghBranch}
            onChange={(e) => setGhBranch(e.target.value)}
            placeholder="Branch (main)"
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleSaveGhConfig()}
              disabled={ghSaving}
              className="flex-1 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 cursor-pointer disabled:opacity-50"
            >
              {ghSaving ? 'Saving...' : 'Save Repo'}
            </button>
            <button
              type="button"
              onClick={() => void handleCheckUpdates()}
              disabled={ghChecking}
              className="flex-1 px-3 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1"
            >
              {ghChecking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Check Updates'}
            </button>
          </div>
        </div>

        {ghResult && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 text-xs">
              <div className="font-semibold text-slate-900">
                {ghResult.updateAvailable
                  ? `Update available: ${ghResult.latestSha?.slice(0, 7)}`
                  : 'You are up to date'}
              </div>
              {ghResult.latestMessage && (
                <div className="text-slate-600">{ghResult.latestMessage}</div>
              )}
              <div className="text-[11px] text-slate-500">
                Installed: {ghResult.currentSha ? ghResult.currentSha.slice(0, 7) : 'Initial build'} ·
                Author: {ghResult.latestAuthor ?? '—'}
              </div>
            </div>
            {ghResult.updateAvailable && (
              <button
                type="button"
                onClick={() => void handleInstallUpdate()}
                disabled={ghInstalling}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {ghInstalling ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <DownloadCloud className="w-3.5 h-3.5" />
                )}
                {ghInstalling ? 'Installing...' : 'Install Update'}
              </button>
            )}
          </div>
        )}

        {overview && overview.githubUpdater.snapshots.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-700">Installed Update Snapshots</h3>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {overview.githubUpdater.snapshots.map((snap) => (
                <div key={snap.id} className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-mono font-semibold text-slate-900">
                      {snap.targetSha.slice(0, 7)}
                    </span>{' '}
                    <span className="text-slate-500">
                      ({snap.files.length} files · {new Date(snap.createdAt).toLocaleString()})
                    </span>
                  </div>
                  {confirmRollbackId === snap.id ? (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleRollbackUpdate(snap.id)}
                        className="px-2.5 py-1 text-[11px] font-semibold bg-rose-700 text-white rounded cursor-pointer"
                      >
                        Confirm Rollback
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRollbackId(null)}
                        className="px-2 py-1 text-[11px] text-slate-600 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmRollbackId(snap.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" /> Rollback
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Automated Backups & Cache / Circuit Breakers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <Database className="w-4 h-4 text-blue-700" /> Automated Backups
            </h3>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void handleFlushCache()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" /> Flush Cache
              </button>
              <button
                type="button"
                onClick={() => void handleCreateBackup()}
                className="px-3 py-1.5 text-[11px] font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
              >
                Backup Now
              </button>
            </div>
          </div>

          {!overview?.backups.length ? (
            <EmptyState
              title="No backups recorded yet"
              description="Automated snapshots run on schedule, or click Backup Now to queue your first restore point."
              actionLabel="Create First Backup"
              onAction={() => void handleCreateBackup()}
            />
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-64 overflow-y-auto">
              {overview.backups.map((b) => (
                <div key={b.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] text-slate-900 truncate">{b.id}</div>
                    <div className="text-[10px] text-slate-500">
                      {(b.sizeBytes / 1024).toFixed(1)} KB · {new Date(b.createdAt).toLocaleString()}
                    </div>
                  </div>
                  {confirmRestoreBackupId === b.id ? (
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleRestoreBackup(b.id)}
                        className="px-2 py-1 text-[10px] font-semibold text-white bg-rose-700 rounded cursor-pointer"
                      >
                        Restore
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRestoreBackupId(null)}
                        className="px-2 py-1 text-[10px] text-slate-600 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmRestoreBackupId(b.id)}
                      className="px-2 py-1 text-[10px] font-semibold border border-slate-300 rounded hover:bg-slate-50 cursor-pointer shrink-0"
                    >
                      Restore
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-700" /> Reliability & Circuit Breakers
          </h3>
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            {[
              ['Password Hash', overview?.service.passwordHashing ?? 'argon2id'],
              ['Compression', overview?.service.compression ?? 'brotli + gzip'],
              ['Rate Limiting', overview?.service.rateLimiting ?? 'active'],
              ['Idempotency', overview?.service.idempotency ?? 'active'],
              ['Request Timeout', `${overview?.service.requestTimeoutMs ?? 25000} ms`],
              ['Auth Cookies', 'HttpOnly · SameSite=None'],
            ].map(([label, val]) => (
              <div key={label} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-slate-500">{label}</div>
                <div className="font-semibold text-slate-900 truncate">{val}</div>
              </div>
            ))}
          </div>
          <div className="space-y-1.5 pt-1">
            {overview?.circuitBreakers.map((cb) => (
              <div
                key={cb.name}
                className="flex items-center justify-between px-3 py-2 text-xs rounded-lg border border-slate-200"
              >
                <span className="font-mono text-[11px] text-slate-800">{cb.name}</span>
                <span
                  className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                    cb.state === 'closed'
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  {cb.state}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Latency Table & Recent Traces */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h3 className="text-xs font-bold text-slate-900">Route Latency Breakdown (p50 / p95 / p99)</h3>
        {!overview?.observability.routes.length ? (
          <EmptyState
            title="No API traces captured yet"
            description="Browse portals or run actions to collect live OpenTelemetry-compatible route latency samples."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200">
                  <th className="py-2 pr-3 font-semibold">Route</th>
                  <th className="py-2 pr-3 font-semibold">Requests</th>
                  <th className="py-2 pr-3 font-semibold">p50</th>
                  <th className="py-2 pr-3 font-semibold">p95</th>
                  <th className="py-2 font-semibold">p99</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overview.observability.routes.map((r) => (
                  <tr key={r.route}>
                    <td className="py-2 pr-3 font-mono text-[11px] text-slate-900">{r.route}</td>
                    <td className="py-2 pr-3 tabular-nums text-slate-600">{r.count}</td>
                    <td className="py-2 pr-3 tabular-nums text-slate-600">{r.p50Ms} ms</td>
                    <td className="py-2 pr-3 tabular-nums font-semibold text-blue-700">{r.p95Ms} ms</td>
                    <td className="py-2 tabular-nums text-slate-600">{r.p99Ms} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
