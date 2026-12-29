import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import tls from 'node:tls';
import zlib from 'node:zlib';
import type express from 'express';
import {
  CircuitBreaker,
  SlidingWindowRateLimiter,
  computePercentile,
} from '../src/shared/platformRules.ts';

// -------------------- 1. Structured JSON Logger (secret-redacting) --------------------
const REDACT_KEY_RE = /(password|passcode|secret|token|apikey|api_key|authorization|cookie|salt|hashkey|hash_key)/i;

function redactValue(val: unknown, depth = 0): unknown {
  if (depth > 4 || val === null || val === undefined) return val;
  if (Array.isArray(val)) return val.slice(0, 20).map((item) => redactValue(item, depth + 1));
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = REDACT_KEY_RE.test(k) ? '[REDACTED]' : redactValue(v, depth + 1);
    }
    return out;
  }
  return val;
}

export interface LogEntry {
  ts: string;
  level: 'info' | 'warn' | 'error';
  event: string;
  traceId?: string;
  meta?: Record<string, unknown>;
}

const recentLogs: LogEntry[] = [];

export function logStructured(
  level: LogEntry['level'],
  event: string,
  meta?: Record<string, unknown>,
  traceId?: string
): void {
  const entry: LogEntry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(traceId ? { traceId } : {}),
    ...(meta ? { meta: redactValue(meta) as Record<string, unknown> } : {}),
  };
  recentLogs.unshift(entry);
  if (recentLogs.length > 200) recentLogs.length = 200;
  // Emit single-line JSON for log aggregators (Datadog/Grafana Loki/Cloud Run)
  if (process.env.NODE_ENV !== 'test') {
    const line = JSON.stringify(entry);
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
  }
}

export function getRecentLogs(limit = 50): LogEntry[] {
  return recentLogs.slice(0, Math.min(200, Math.max(1, limit)));
}

// -------------------- 2. OpenTelemetry-Compatible Tracing & p95 Latency --------------------
export interface TraceSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  method: string;
  route: string;
  statusCode: number;
  durationMs: number;
  startedAt: string;
}

const recentSpans: TraceSpan[] = [];
const allLatenciesMs: number[] = [];
const routeLatencies = new Map<string, number[]>();
const MAX_SAMPLES = 500;

function parseTraceparent(header: string | undefined): { traceId: string; parentSpanId?: string } {
  if (header) {
    const m = /^00-([a-f0-9]{32})-([a-f0-9]{16})-[a-f0-9]{2}$/i.exec(header.trim());
    if (m) return { traceId: m[1].toLowerCase(), parentSpanId: m[2].toLowerCase() };
  }
  return { traceId: crypto.randomBytes(16).toString('hex') };
}

export function getObservabilityMetrics() {
  const routes = [...routeLatencies.entries()]
    .map(([route, samples]) => ({
      route,
      count: samples.length,
      p50Ms: computePercentile(samples, 50),
      p95Ms: computePercentile(samples, 95),
      p99Ms: computePercentile(samples, 99),
    }))
    .sort((a, b) => b.p95Ms - a.p95Ms)
    .slice(0, 12);

  return {
    totalSampledRequests: allLatenciesMs.length,
    p50Ms: computePercentile(allLatenciesMs, 50),
    p95Ms: computePercentile(allLatenciesMs, 95),
    p99Ms: computePercentile(allLatenciesMs, 99),
    routes,
    recentSpans: recentSpans.slice(0, 25),
    recentLogs: getRecentLogs(25),
  };
}

export function tracingAndMetricsMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const startedAt = new Date().toISOString();
  const startHr = process.hrtime.bigint();
  const { traceId, parentSpanId } = parseTraceparent(req.header('traceparent'));
  const spanId = crypto.randomBytes(8).toString('hex');

  (req as express.Request & { traceId?: string }).traceId = traceId;
  res.setHeader('traceparent', `00-${traceId}-${spanId}-01`);
  res.setHeader('X-Trace-Id', traceId);

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startHr) / 1_000_000;
    const rounded = Math.round(durationMs * 100) / 100;
    const rawPath = (req.originalUrl || req.path || '/').split('?')[0];
    // Collapse numeric IDs to :id so route metrics group cleanly
    const normalizedRoute = rawPath.replace(/\/\d+(?=\/|$)/g, '/:id');

    if (rawPath.startsWith('/api/')) {
      allLatenciesMs.push(rounded);
      if (allLatenciesMs.length > MAX_SAMPLES) allLatenciesMs.shift();
      const bucket = routeLatencies.get(normalizedRoute) ?? [];
      bucket.push(rounded);
      if (bucket.length > 200) bucket.shift();
      routeLatencies.set(normalizedRoute, bucket);

      recentSpans.unshift({
        traceId,
        spanId,
        parentSpanId,
        method: req.method,
        route: normalizedRoute,
        statusCode: res.statusCode,
        durationMs: rounded,
        startedAt,
      });
      if (recentSpans.length > 120) recentSpans.length = 120;

      if (res.statusCode >= 500 || rounded > 1500) {
        logStructured(
          res.statusCode >= 500 ? 'error' : 'warn',
          'http_request',
          { method: req.method, route: normalizedRoute, statusCode: res.statusCode, durationMs: rounded },
          traceId
        );
      }
    }
  });

  next();
}

// -------------------- 3. Request Timeout Middleware --------------------
export function requestTimeoutMiddleware(timeoutMs = 25_000) {
  const safeMs = Math.max(3_000, Math.min(120_000, timeoutMs));
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!req.path.startsWith('/api/')) return next();
    // AI planning & ZIP exports get slightly more headroom
    const effectiveMs =
      req.path.includes('/ai/') || req.path.includes('zip') || req.path.includes('github/install')
        ? 90_000
        : safeMs;
    const timer = setTimeout(() => {
      if (!res.headersSent) {
        logStructured('warn', 'request_timeout', { method: req.method, path: req.path, timeoutMs: effectiveMs });
        res.status(504).json({ error: 'Request timed out. Please retry shortly.' });
      }
    }, effectiveMs);
    res.on('finish', () => clearTimeout(timer));
    res.on('close', () => clearTimeout(timer));
    next();
  };
}

// -------------------- 4. Brotli & Gzip Compression Middleware --------------------
const COMPRESSIBLE_RE = /^(text\/|application\/json|application\/javascript|application\/xml|image\/svg\+xml)/i;

export function brotliCompressionMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const acceptEncoding = String(req.header('accept-encoding') || '');
  const useBrotli = acceptEncoding.includes('br');
  const useGzip = !useBrotli && acceptEncoding.includes('gzip');
  if (!useBrotli && !useGzip) return next();

  const origSend = res.send.bind(res);
  res.send = ((body?: unknown) => {
    if (res.headersSent || res.getHeader('Content-Encoding')) {
      return origSend(body as string);
    }
    const contentType = String(res.getHeader('Content-Type') || '');
    const isJsonObject =
      body !== null &&
      typeof body === 'object' &&
      !Buffer.isBuffer(body);
    const rawBuf = Buffer.isBuffer(body)
      ? body
      : typeof body === 'string'
        ? Buffer.from(body, 'utf8')
        : isJsonObject
          ? Buffer.from(JSON.stringify(body), 'utf8')
          : null;
    if (!rawBuf || rawBuf.length < 1024) {
      return origSend(body as string);
    }
    if (!isJsonObject && contentType && !COMPRESSIBLE_RE.test(contentType)) {
      return origSend(body as string);
    }
    if (isJsonObject && !contentType) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    try {
      const compressed = useBrotli
        ? zlib.brotliCompressSync(rawBuf, {
            params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
          })
        : zlib.gzipSync(rawBuf, { level: 6 });
      res.setHeader('Content-Encoding', useBrotli ? 'br' : 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', String(compressed.length));
      return origSend(compressed);
    } catch {
      return origSend(body as string);
    }
  }) as express.Response['send'];

  next();
}

// -------------------- 5. Cache Layer (Redis RESP Client + In-Memory LRU Fallback) --------------------
interface CacheEntry {
  value: string;
  expiresAt: number;
}

class RedisHybridCache {
  private readonly mem = new Map<string, CacheEntry>();
  private readonly maxEntries = 500;
  private hits = 0;
  private misses = 0;
  private redisUrl: string;
  private redisAvailable = false;
  private lastRedisError: string | null = null;

  constructor() {
    this.redisUrl = (process.env.REDIS_URL || '').trim();
    if (this.redisUrl) {
      void this.pingRedis();
    }
  }

  private sendRespCommand(args: string[], timeoutMs = 1500): Promise<string | null> {
    if (!this.redisUrl) return Promise.resolve(null);
    let parsed: URL;
    try {
      parsed = new URL(this.redisUrl);
    } catch {
      return Promise.resolve(null);
    }
    const useTls = parsed.protocol === 'rediss:';
    const host = parsed.hostname;
    const port = Number(parsed.port || (useTls ? 6380 : 6379));
    const password = parsed.password ? decodeURIComponent(parsed.password) : '';

    const encode = (cmd: string[]) =>
      `*${cmd.length}\r\n` + cmd.map((c) => `$${Buffer.byteLength(c, 'utf8')}\r\n${c}\r\n`).join('');

    return new Promise((resolve) => {
      let settled = false;
      const done = (val: string | null, err?: string) => {
        if (settled) return;
        settled = true;
        if (err) {
          this.redisAvailable = false;
          this.lastRedisError = err;
        }
        try {
          sock.destroy();
        } catch {
          // ignore
        }
        resolve(val);
      };

      const sock = useTls
        ? tls.connect({ host, port, timeout: timeoutMs })
        : net.createConnection({ host, port, timeout: timeoutMs });

      let buf = '';
      sock.on('connect', () => {
        if (password) sock.write(encode(['AUTH', password]));
        sock.write(encode(args));
      });
      sock.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        if (buf.includes('\r\n')) {
          this.redisAvailable = true;
          this.lastRedisError = null;
          // Return final RESP line/bulk reply cleanly
          const lines = buf.split('\r\n').filter(Boolean);
          const last = lines[lines.length - 1] || '';
          if (buf.includes('$-1')) return done(null);
          const bulkIdx = buf.lastIndexOf('$');
          if (bulkIdx >= 0 && !password) {
            const firstCr = buf.indexOf('\r\n', bulkIdx);
            const len = Number.parseInt(buf.slice(bulkIdx + 1, firstCr), 10);
            if (Number.isFinite(len) && len >= 0 && buf.length >= firstCr + 2 + len) {
              return done(buf.slice(firstCr + 2, firstCr + 2 + len));
            }
            return;
          }
          done(last.startsWith('+') || last.startsWith(':') ? last.slice(1) : last);
        }
      });
      sock.on('timeout', () => done(null, 'Redis connection timeout'));
      sock.on('error', (err) => done(null, err.message));
    });
  }

  public async pingRedis(): Promise<boolean> {
    if (!this.redisUrl) return false;
    const res = await this.sendRespCommand(['PING'], 1200);
    const ok = Boolean(res && res.toUpperCase().includes('PONG'));
    this.redisAvailable = ok;
    return ok;
  }

  public async get<T>(key: string): Promise<T | null> {
    if (this.redisAvailable && this.redisUrl) {
      const remote = await this.sendRespCommand(['GET', key], 800);
      if (remote) {
        try {
          this.hits++;
          return JSON.parse(remote) as T;
        } catch {
          // fall through to memory
        }
      }
    }
    const entry = this.mem.get(key);
    if (!entry) {
      this.misses++;
      return null;
    }
    if (Date.now() > entry.expiresAt) {
      this.mem.delete(key);
      this.misses++;
      return null;
    }
    this.hits++;
    return JSON.parse(entry.value) as T;
  }

  public async set(key: string, value: unknown, ttlSec = 30): Promise<void> {
    const serialized = JSON.stringify(value);
    const safeTtl = Math.max(1, Math.min(3600, Math.floor(ttlSec)));
    this.mem.set(key, { value: serialized, expiresAt: Date.now() + safeTtl * 1000 });
    if (this.mem.size > this.maxEntries) {
      const oldest = this.mem.keys().next().value;
      if (oldest) this.mem.delete(oldest);
    }
    if (this.redisAvailable && this.redisUrl) {
      void this.sendRespCommand(['SET', key, serialized, 'EX', String(safeTtl)], 800);
    }
  }

  public invalidatePrefix(prefix: string): void {
    for (const k of this.mem.keys()) {
      if (k.startsWith(prefix)) this.mem.delete(k);
    }
    if (this.redisAvailable && this.redisUrl) {
      void this.sendRespCommand(['FLUSHDB'], 800);
    }
  }

  public stats() {
    const total = this.hits + this.misses;
    return {
      backend: this.redisAvailable ? 'redis' : this.redisUrl ? 'memory_fallback' : 'in_memory_lru',
      redisConfigured: Boolean(this.redisUrl),
      redisConnected: this.redisAvailable,
      lastRedisError: this.lastRedisError,
      entries: this.mem.size,
      hits: this.hits,
      misses: this.misses,
      hitRatePercent: total > 0 ? Math.round((this.hits / total) * 1000) / 10 : 0,
    };
  }
}

export const appCache = new RedisHybridCache();

// -------------------- 6. Rate Limiting Middleware --------------------
const rateLimiter = new SlidingWindowRateLimiter();

export function rateLimitMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  if (!req.path.startsWith('/api/')) return next();
  const ip =
    String(req.header('x-forwarded-for') || '').split(',')[0].trim() ||
    req.socket.remoteAddress ||
    'unknown';
  const isAuth = req.path.startsWith('/api/auth/');
  const isWebhook = req.path.startsWith('/api/webhooks/');
  const bucket = isAuth ? `auth:${ip}` : isWebhook ? `wh:${ip}` : `api:${ip}`;
  const limit = isAuth ? 30 : isWebhook ? 120 : 240;
  const windowMs = 60_000;
  const result = rateLimiter.check(bucket, limit, windowMs);
  res.setHeader('X-RateLimit-Limit', String(limit));
  res.setHeader('X-RateLimit-Remaining', String(result.remaining));
  if (!result.allowed) {
    res.setHeader('Retry-After', String(result.retryAfterSec));
    logStructured('warn', 'rate_limit_exceeded', { ip, path: req.path, bucket });
    return res.status(429).json({
      error: `Too many requests. Please wait ${result.retryAfterSec}s before trying again.`,
    });
  }
  next();
}

// -------------------- 7. Idempotency Key Middleware --------------------
const idempotencyStore = new Map<string, { status: number; body: unknown; expiresAt: number }>();

export function idempotencyMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  if (req.method !== 'POST' && req.method !== 'PUT' && req.method !== 'PATCH') return next();
  const key = String(req.header('idempotency-key') || '').trim();
  if (!key || key.length < 6 || key.length > 128) return next();
  const scopeKey = `${req.method}:${req.path}:${key}`;
  const cached = idempotencyStore.get(scopeKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.setHeader('X-Idempotent-Replay', 'true');
    return res.status(cached.status).json(cached.body);
  }
  const origJson = res.json.bind(res);
  res.json = ((payload: unknown) => {
    if (res.statusCode < 500) {
      idempotencyStore.set(scopeKey, {
        status: res.statusCode,
        body: payload,
        expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      });
      if (idempotencyStore.size > 2000) {
        const now = Date.now();
        for (const [k, v] of idempotencyStore.entries()) {
          if (v.expiresAt < now) idempotencyStore.delete(k);
        }
      }
    }
    return origJson(payload);
  }) as express.Response['json'];
  next();
}

// -------------------- 8. Circuit Breakers --------------------
export const circuitBreakers = {
  nominatim: new CircuitBreaker('nominatim_geocode', 4, 30_000),
  whatsapp: new CircuitBreaker('whatsapp_bridge', 4, 30_000),
  github: new CircuitBreaker('github_updater', 3, 45_000),
};

// -------------------- 9. Async Job Queue --------------------
export interface BackgroundJob {
  id: string;
  type: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  createdAt: string;
  completedAt?: string;
  attempts: number;
  summary: string;
  error?: string;
}

const jobHistory: BackgroundJob[] = [];
let jobQueueRunning = false;
const pendingJobs: Array<{ job: BackgroundJob; run: () => Promise<string> }> = [];

async function drainJobQueue() {
  if (jobQueueRunning) return;
  jobQueueRunning = true;
  while (pendingJobs.length > 0) {
    const next = pendingJobs.shift()!;
    next.job.status = 'running';
    next.job.attempts += 1;
    try {
      const msg = await next.run();
      next.job.status = 'completed';
      next.job.summary = msg;
      next.job.completedAt = new Date().toISOString();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (next.job.attempts < 2) {
        next.job.status = 'queued';
        pendingJobs.push(next);
      } else {
        next.job.status = 'failed';
        next.job.error = errMsg;
        next.job.completedAt = new Date().toISOString();
      }
      logStructured('error', 'background_job_failed', { jobId: next.job.id, type: next.job.type, error: errMsg });
    }
  }
  jobQueueRunning = false;
}

export function enqueueJob(type: string, label: string, run: () => Promise<string>): BackgroundJob {
  const job: BackgroundJob = {
    id: `job-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    type,
    status: 'queued',
    createdAt: new Date().toISOString(),
    attempts: 0,
    summary: label,
  };
  jobHistory.unshift(job);
  if (jobHistory.length > 60) jobHistory.length = 60;
  pendingJobs.push({ job, run });
  setImmediate(() => {
    void drainJobQueue();
  });
  return job;
}

export function getJobQueueStatus() {
  return {
    pendingCount: pendingJobs.length,
    running: jobQueueRunning,
    jobs: jobHistory.slice(0, 20),
  };
}

// -------------------- 10. Automated Database Backup & Retention --------------------
const BACKUP_DIR = path.resolve(process.cwd(), 'data', 'backups');
const DB_FILE = path.resolve(process.cwd(), 'data', 'nexgen-db.json');

export interface DbBackupMeta {
  id: string;
  createdAt: string;
  sizeBytes: number;
  reason: string;
}

export function createDbBackup(reason = 'manual'): DbBackupMeta {
  fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
  const id = `db-${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(2).toString('hex')}.json`;
  const dest = path.resolve(BACKUP_DIR, id);
  if (fs.existsSync(DB_FILE)) {
    fs.copyFileSync(DB_FILE, dest);
    fs.chmodSync(dest, 0o600);
  } else {
    fs.writeFileSync(dest, '{}', { mode: 0o600 });
  }
  const stat = fs.statSync(dest);
  // Retention: keep newest 15 backups
  const files = fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.startsWith('db-') && f.endsWith('.json'))
    .sort()
    .reverse();
  for (const old of files.slice(15)) {
    try {
      fs.unlinkSync(path.resolve(BACKUP_DIR, old));
    } catch {
      // ignore
    }
  }
  logStructured('info', 'db_backup_created', { id, sizeBytes: stat.size, reason });
  return { id, createdAt: new Date().toISOString(), sizeBytes: stat.size, reason };
}

export function listDbBackups(): DbBackupMeta[] {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => /^db-[A-Za-z0-9_-]+\.json$/.test(f))
    .map((id) => {
      const stat = fs.statSync(path.resolve(BACKUP_DIR, id));
      return {
        id,
        createdAt: stat.mtime.toISOString(),
        sizeBytes: stat.size,
        reason: 'snapshot',
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function restoreDbBackup(id: string): void {
  if (!/^db-[A-Za-z0-9_-]+\.json$/.test(id)) {
    throw new Error('Invalid backup ID.');
  }
  const src = path.resolve(BACKUP_DIR, id);
  if (!src.startsWith(BACKUP_DIR + path.sep) || !fs.existsSync(src)) {
    throw new Error('Backup file not found.');
  }
  // Safety snapshot before restoring
  createDbBackup('pre_restore');
  // Verify valid JSON before overwriting
  JSON.parse(fs.readFileSync(src, 'utf8'));
  fs.copyFileSync(src, DB_FILE);
  appCache.invalidatePrefix('');
  logStructured('warn', 'db_backup_restored', { id });
}

let backupIntervalStarted = false;
export function startAutomatedBackupSchedule(): void {
  if (backupIntervalStarted) return;
  backupIntervalStarted = true;
  const hours = Number(process.env.AUTO_BACKUP_HOURS || 6);
  if (!Number.isFinite(hours) || hours <= 0) return;
  const intervalMs = Math.max(1, hours) * 60 * 60 * 1000;
  setInterval(() => {
    try {
      createDbBackup('scheduled');
    } catch (err) {
      logStructured('error', 'db_backup_failed', { error: err instanceof Error ? err.message : String(err) });
    }
  }, intervalMs).unref?.();
}
