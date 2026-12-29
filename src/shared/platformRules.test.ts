import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildPaginationMeta,
  paginateArray,
  parsePaginationParams,
} from './pagination.ts';
import {
  CircuitBreaker,
  computePercentile,
  isSafeArchiveEntryPath,
  SlidingWindowRateLimiter,
  validateGitHubRepoConfig,
} from './platformRules.ts';

describe('pagination helpers', () => {
  it('clamps invalid page/limit values and calculates offsets', () => {
    const p = parsePaginationParams('-4', '999', 25, 100);
    assert.equal(p.page, 1);
    assert.equal(p.limit, 100);
    assert.equal(p.offset, 0);
    assert.equal(p.explicit, true);
  });

  it('paginates arrays and computes metadata accurately', () => {
    const rows = Array.from({ length: 53 }, (_, i) => i + 1);
    const page2 = paginateArray(rows, 2, 20);
    assert.equal(page2.items.length, 20);
    assert.equal(page2.items[0], 21);
    assert.equal(page2.pagination.totalPages, 3);
    assert.equal(page2.pagination.hasPrev, true);
    assert.equal(page2.pagination.hasNext, true);

    const overflow = buildPaginationMeta(5, 99, 10);
    assert.equal(overflow.page, 1);
    assert.equal(overflow.hasNext, false);
    assert.equal(overflow.hasPrev, false);
  });
});

describe('computePercentile', () => {
  it('computes p50, p95, and p99 latency correctly', () => {
    const samples = Array.from({ length: 100 }, (_, i) => i + 1);
    assert.equal(computePercentile(samples, 50), 50);
    assert.equal(computePercentile(samples, 95), 95);
    assert.equal(computePercentile(samples, 99), 99);
    assert.equal(computePercentile([], 95), 0);
  });
});

describe('CircuitBreaker', () => {
  it('transitions closed -> open -> half_open -> closed', () => {
    const cb = new CircuitBreaker('test-upstream', 2, 5_000);
    assert.equal(cb.canRequest(1000), true);
    cb.recordFailure(new Error('timeout'), 1000);
    assert.equal(cb.snapshot().state, 'closed');
    cb.recordFailure(new Error('timeout'), 1100);
    assert.equal(cb.snapshot().state, 'open');
    assert.equal(cb.canRequest(2000), false);
    assert.equal(cb.canRequest(7000), true);
    assert.equal(cb.snapshot().state, 'half_open');
    cb.recordSuccess();
    assert.equal(cb.snapshot().state, 'closed');
  });
});

describe('SlidingWindowRateLimiter', () => {
  it('allows up to limit per window and resets after expiry', () => {
    const limiter = new SlidingWindowRateLimiter();
    assert.equal(limiter.check('ip:1', 2, 10_000, 1000).allowed, true);
    assert.equal(limiter.check('ip:1', 2, 10_000, 2000).allowed, true);
    const blocked = limiter.check('ip:1', 2, 10_000, 3000);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSec >= 1);
    assert.equal(limiter.check('ip:1', 2, 10_000, 12_000).allowed, true);
  });
});

describe('GitHub updater validation & archive safety', () => {
  it('validates owner/repo/branch and rejects traversal or bad chars', () => {
    const ok = validateGitHubRepoConfig({ owner: 'nexgen-isp', repo: 'platform.git', branch: 'main' });
    assert.equal(ok.ok, true);
    if (ok.ok) assert.equal(ok.repo, 'platform');
    assert.equal(validateGitHubRepoConfig({ owner: '../bad', repo: 'x' }).ok, false);
    assert.equal(validateGitHubRepoConfig({ owner: 'ok', repo: 'bad..repo' }).ok, false);
    assert.equal(validateGitHubRepoConfig({ owner: 'ok', repo: 'good', branch: '../main' }).ok, false);
  });

  it('blocks protected paths and traversal inside tar archives', () => {
    assert.equal(isSafeArchiveEntryPath('repo-abc/src/App.tsx'), 'src/App.tsx');
    assert.equal(isSafeArchiveEntryPath('repo-abc/.env'), null);
    assert.equal(isSafeArchiveEntryPath('repo-abc/.env.production'), null);
    assert.equal(isSafeArchiveEntryPath('repo-abc/data/nexgen-db.json'), null);
    assert.equal(isSafeArchiveEntryPath('repo-abc/storage/install.lock'), null);
    assert.equal(isSafeArchiveEntryPath('repo-abc/../../etc/passwd'), null);
    assert.equal(isSafeArchiveEntryPath('repo-abc/certs/private.pem'), null);
  });
});
