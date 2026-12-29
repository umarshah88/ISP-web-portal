import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  hashPassword,
  hashPasswordArgon2id,
  verifyPasswordSmart,
} from './auth.ts';
import {
  appCache,
  createDbBackup,
  enqueueJob,
  getJobQueueStatus,
  getRecentLogs,
  listDbBackups,
  logStructured,
} from './platformInfra.ts';

describe('Argon2id authentication & legacy scrypt migration', () => {
  it('hashes with Argon2id and verifies without needing rehash', async () => {
    const hash = await hashPasswordArgon2id('Str0ng!ISP-Pass');
    assert.ok(hash.startsWith('$argon2id$'));
    const ok = await verifyPasswordSmart('Str0ng!ISP-Pass', hash);
    assert.equal(ok.valid, true);
    assert.equal(ok.needsRehash, false);
    const bad = await verifyPasswordSmart('WrongPass', hash);
    assert.equal(bad.valid, false);
  });

  it('verifies legacy scrypt hashes and flags needsRehash=true', async () => {
    const legacy = hashPassword('LegacyPass123!');
    const res = await verifyPasswordSmart('LegacyPass123!', legacy);
    assert.equal(res.valid, true);
    assert.equal(res.needsRehash, true);
  });
});

describe('Hybrid cache, backup, job queue, and secret-redacting logger', () => {
  it('stores, reads, and invalidates cached entries by prefix', async () => {
    await appCache.set('test:public:alpha', { ok: 1 }, 60);
    const hit = await appCache.get<{ ok: number }>('test:public:alpha');
    assert.deepEqual(hit, { ok: 1 });
    await appCache.invalidatePrefix('test:public:');
    const miss = await appCache.get('test:public:alpha');
    assert.equal(miss, null);
  });

  it('creates and lists automated DB backups cleanly', () => {
    const backup = createDbBackup('integration-test');
    const backups = listDbBackups();
    assert.ok(backups.some((b) => b.id === backup.id));
    const dest = path.resolve(process.cwd(), 'data', 'backups', backup.id);
    if (fs.existsSync(dest)) fs.unlinkSync(dest);
  });

  it('executes async background jobs and tracks queue counters', async () => {
    const job = enqueueJob('test-job', 'Integration test job', async () => 'done-ok');
    await new Promise((r) => setTimeout(r, 40));
    const status = getJobQueueStatus();
    const recorded = status.jobs.find((j) => j.id === job.id);
    assert.ok(recorded);
    assert.equal(recorded?.status, 'completed');
    assert.equal(recorded?.summary, 'done-ok');
  });

  it('redacts sensitive secrets from structured logs', () => {
    logStructured('info', 'TEST_SECRET_REDACTION', {
      password: 'super-secret-value',
      apiKey: 'sk-1234567890',
      branchCode: 'MAIN',
    });
    const entry = getRecentLogs(20).find((l) => l.event === 'TEST_SECRET_REDACTION');
    assert.ok(entry);
    const serialized = JSON.stringify(entry);
    assert.equal(serialized.includes('super-secret-value'), false);
    assert.equal(serialized.includes('sk-1234567890'), false);
    assert.ok(serialized.includes('MAIN'));
  });
});
