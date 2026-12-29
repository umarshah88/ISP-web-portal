export function computePercentile(samples: number[], percentile: number): number {
  if (!samples.length) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const rank = Math.ceil((Math.max(0, Math.min(100, percentile)) / 100) * sorted.length) - 1;
  const idx = Math.max(0, Math.min(sorted.length - 1, rank));
  return Math.round(sorted[idx] * 100) / 100;
}

export type CircuitState = 'closed' | 'open' | 'half_open';

export interface CircuitBreakerSnapshot {
  name: string;
  state: CircuitState;
  failureCount: number;
  successCount: number;
  openedAt: string | null;
  lastError: string | null;
}

export class CircuitBreaker {
  public readonly name: string;
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private state: CircuitState = 'closed';
  private failureCount = 0;
  private successCount = 0;
  private openedAtMs: number | null = null;
  private lastError: string | null = null;

  constructor(name: string, failureThreshold = 5, cooldownMs = 30_000) {
    this.name = name;
    this.failureThreshold = Math.max(1, failureThreshold);
    this.cooldownMs = Math.max(1_000, cooldownMs);
  }

  public canRequest(now = Date.now()): boolean {
    if (this.state === 'closed') return true;
    if (this.state === 'open') {
      if (this.openedAtMs !== null && now - this.openedAtMs >= this.cooldownMs) {
        this.state = 'half_open';
        return true;
      }
      return false;
    }
    return true;
  }

  public recordSuccess(): void {
    this.failureCount = 0;
    this.successCount += 1;
    this.openedAtMs = null;
    this.lastError = null;
    this.state = 'closed';
  }

  public recordFailure(err: unknown, now = Date.now()): void {
    this.failureCount += 1;
    this.lastError = err instanceof Error ? err.message : String(err);
    if (this.state === 'half_open' || this.failureCount >= this.failureThreshold) {
      this.state = 'open';
      this.openedAtMs = now;
    }
  }

  public async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (!this.canRequest()) {
      throw new Error(`Circuit breaker "${this.name}" is open; please retry shortly.`);
    }
    try {
      const result = await fn();
      this.recordSuccess();
      return result;
    } catch (err) {
      this.recordFailure(err);
      throw err;
    }
  }

  public snapshot(): CircuitBreakerSnapshot {
    return {
      name: this.name,
      state: this.state,
      failureCount: this.failureCount,
      successCount: this.successCount,
      openedAt: this.openedAtMs ? new Date(this.openedAtMs).toISOString() : null,
      lastError: this.lastError,
    };
  }
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  public check(
    key: string,
    limit: number,
    windowMs: number,
    now = Date.now()
  ): { allowed: boolean; remaining: number; retryAfterSec: number } {
    const cutoff = now - windowMs;
    const prev = this.buckets.get(key) ?? [];
    const active = prev.filter((ts) => ts > cutoff);
    if (active.length >= limit) {
      const oldest = active[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      this.buckets.set(key, active);
      return { allowed: false, remaining: 0, retryAfterSec };
    }
    active.push(now);
    this.buckets.set(key, active);
    if (this.buckets.size > 5000) {
      for (const [k, list] of this.buckets.entries()) {
        if (!list.some((ts) => ts > cutoff)) this.buckets.delete(k);
      }
    }
    return { allowed: true, remaining: Math.max(0, limit - active.length), retryAfterSec: 0 };
  }
}

export function validateGitHubRepoConfig(input: {
  owner: unknown;
  repo: unknown;
  branch?: unknown;
}): { ok: true; owner: string; repo: string; branch: string } | { ok: false; error: string } {
  const owner = String(input.owner ?? '').trim();
  const repo = String(input.repo ?? '').trim().replace(/\.git$/i, '');
  const branch = String(input.branch ?? 'main').trim() || 'main';
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(owner)) {
    return { ok: false, error: 'Invalid GitHub owner/organization name.' };
  }
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(repo) || repo.includes('..')) {
    return { ok: false, error: 'Invalid GitHub repository name.' };
  }
  if (!/^[A-Za-z0-9._/-]{1,80}$/.test(branch) || branch.includes('..') || branch.startsWith('/')) {
    return { ok: false, error: 'Invalid GitHub branch name.' };
  }
  return { ok: true, owner, repo, branch };
}

export function isSafeArchiveEntryPath(rawPath: string): string | null {
  const cleaned = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('\0')) return null;
  const segments = cleaned.split('/').filter(Boolean);
  if (segments.some((s) => s === '.' || s === '..')) return null;
  // Strip GitHub tarball top-level "<repo>-<sha>/" folder
  const rel = segments.length > 1 ? segments.slice(1).join('/') : '';
  if (!rel) return null;
  const lower = rel.toLowerCase();
  if (
    lower.startsWith('.env') ||
    lower.includes('/.env') ||
    lower.startsWith('data/') ||
    lower.startsWith('storage/') ||
    lower.startsWith('.git/') ||
    lower.startsWith('node_modules/') ||
    lower.endsWith('.pem') ||
    lower.endsWith('.key')
  ) {
    return null;
  }
  return rel;
}
