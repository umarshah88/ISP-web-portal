import crypto from 'crypto';
import type express from 'express';
import { argon2Verify, argon2id } from 'hash-wasm';
import type { PortalType, User, UserRole } from '../src/shared/types.ts';

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
export const AUTH_COOKIE_NAME = 'nexgen_session';

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_SESSION_SECRET;
}

export interface SessionPayload {
  userId: number;
  role: UserRole;
  branchId: number | null;
  portalType: PortalType;
  portalBranchId: number | null;
  exp: number;
}

export async function hashPasswordArgon2id(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  return argon2id({
    password,
    salt,
    parallelism: 1,
    iterations: 2,
    memorySize: 19456, // 19 MiB OWASP recommended minimum for Argon2id
    hashLength: 32,
    outputType: 'encoded',
  });
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash?: string): boolean {
  if (!storedHash || storedHash.startsWith('$argon2id$') || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const expectedBuffer = Buffer.from(keyHex, 'hex');
  const actualBuffer = crypto.scryptSync(password, salt, 64);
  if (expectedBuffer.length !== actualBuffer.length) return false;
  return crypto.timingSafeEqual(expectedBuffer, actualBuffer);
}

/**
 * Verifies Argon2id ($argon2id$...) or legacy scrypt hashes; returns needsRehash=true
 * when a legacy scrypt hash succeeds so callers can transparently upgrade it to Argon2id.
 */
export async function verifyPasswordSmart(
  password: string,
  storedHash?: string
): Promise<{ valid: boolean; needsRehash: boolean }> {
  if (!storedHash) return { valid: false, needsRehash: false };
  if (storedHash.startsWith('$argon2id$')) {
    try {
      const ok = await argon2Verify({ password, hash: storedHash });
      return { valid: ok, needsRehash: false };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }
  const ok = verifyPassword(password, storedHash);
  return { valid: ok, needsRehash: ok };
}

export function setAuthCookie(res: express.Response, token: string, maxAgeMs = 24 * 60 * 60 * 1000): void {
  const maxAgeSec = Math.max(60, Math.floor(maxAgeMs / 1000));
  res.setHeader(
    'Set-Cookie',
    `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function clearAuthCookie(res: express.Response): void {
  res.setHeader(
    'Set-Cookie',
    `${AUTH_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function readAuthCookie(req: express.Request): string | null {
  const raw = req.header('cookie') || '';
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === AUTH_COOKIE_NAME) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function isSameOriginOrCustomHeader(req: express.Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return true;
  if (req.header('x-requested-with')) return true;
  const origin = req.header('origin');
  const host = (req.header('x-forwarded-host') || req.header('host') || '').split(',')[0].trim();
  if (!origin || !host) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function verifyEnvAdminPasscode(password: string): boolean {
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  if (!envPasscode) return false;
  const a = Buffer.from(password, 'utf8');
  const b = Buffer.from(envPasscode, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function signSessionToken(
  payload: Omit<SessionPayload, 'exp'>,
  ttlMs = 24 * 60 * 60 * 1000
): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + ttlMs,
  };
  const body = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(body)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function sanitizeUser(user: User): Omit<User, 'passwordHash'> {
  const { passwordHash, ...safe } = user;
  return {
    ...safe,
    passwordConfigured: Boolean(passwordHash),
  };
}
