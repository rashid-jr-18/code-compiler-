import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { ProctorAdmin } from '@/types';

export const PROCTOR_COOKIE_NAME = 'proctor_portal_token';
export const PROCTOR_SESSION_TTL_SEC = 8 * 60 * 60; // 8 hours

// Per-IP and per-(IP+username) rate limiting for brute-force protection (OWASP A07)
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export interface ProctorPortalSession {
  username: string;
  role: 'SUPER_ADMIN' | 'CLIENT_PROCTOR';
  adminId?: string;
  clientId?: string;
  organizationName: string;
  allowedCourseIds: string[] | null; // null => unrestricted Super Admin
  canDelete: boolean;
  canManageClients: boolean;
}

export function getRateLimitKeys(ip: string, username?: string): string[] {
  const keys = [`ip:${ip}`];
  if (username && username.trim()) {
    keys.push(`acct:${ip}:${username.trim().toLowerCase()}`);
  }
  return keys;
}

export function checkLoginRateLimit(ip: string, username?: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  for (const key of getRateLimitKeys(ip, username)) {
    const entry = loginAttempts.get(key);
    if (entry && now <= entry.resetAt && entry.count >= MAX_ATTEMPTS) {
      return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
    }
  }
  return { allowed: true };
}

export function recordFailedLogin(ip: string, username?: string): void {
  const now = Date.now();
  for (const key of getRateLimitKeys(ip, username)) {
    const entry = loginAttempts.get(key);
    if (!entry || now > entry.resetAt) {
      loginAttempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
    } else {
      entry.count += 1;
    }
  }
}

export function clearFailedLogins(ip: string, username?: string): void {
  for (const key of getRateLimitKeys(ip, username)) {
    loginAttempts.delete(key);
  }
}

function getSigningSecret(): string {
  return (
    process.env.PROCTOR_SESSION_SECRET ||
    process.env.LTI_TOOL_PRIVATE_KEY ||
    crypto.createHash('sha256').update(process.cwd() + '_proctor_secret').digest('hex')
  );
}

export function safeEqualString(a: string, b: string): boolean {
  const aBuf = Buffer.from(crypto.createHash('sha256').update(a).digest());
  const bBuf = Buffer.from(crypto.createHash('sha256').update(b).digest());
  return crypto.timingSafeEqual(aBuf, bBuf);
}

/**
 * OWASP A02: Per-user salted scrypt hashing (16-byte random salt + 64-byte key).
 */
export function hashProctorPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyProctorPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

const DUMMY_SCRYPT_HASH = hashProctorPassword('DummyTimingPad!987654');

export function normalizePortalUsername(raw: string): { valid: boolean; username: string; error?: string } {
  const username = raw.trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,50}$/.test(username)) {
    return {
      valid: false,
      username,
      error: 'Username must be 3-50 characters using letters, numbers, dots, underscores, or hyphens.',
    };
  }
  return { valid: true, username };
}

export function normalizeClientUsername(raw: string): { valid: boolean; username: string; error?: string } {
  const res = normalizePortalUsername(raw);
  if (!res.valid) return res;
  ensureBootstrapAdminFromEnv();
  if (db.getProctorAdminByUsername(res.username)) {
    return {
      valid: false,
      username: res.username,
      error: 'Username is already in use by a Proctor Admin account.',
    };
  }
  return res;
}

export function validateClientPassword(password: string, username: string): { valid: boolean; error?: string } {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return { valid: false, error: 'Password must be between 8 and 128 characters.' };
  }
  if (password.trim().length < 8) {
    return { valid: false, error: 'Password cannot be whitespace-only.' };
  }
  if (password.toLowerCase() === username.trim().toLowerCase()) {
    return { valid: false, error: 'Password cannot be identical to the username.' };
  }
  const classes = [
    /[a-z]/.test(password),
    /[A-Z]/.test(password),
    /[0-9]/.test(password),
    /[^a-zA-Z0-9]/.test(password),
  ].filter(Boolean).length;
  if (classes < 2 && password.length < 12) {
    return {
      valid: false,
      error: 'Password must include at least 2 character types (e.g., letters + numbers or symbols).',
    };
  }
  return { valid: true };
}

/**
 * Automatically migrates legacy .env PROCTOR_PORTAL_USER / PROCTOR_PORTAL_PASS
 * into data/local_db.json once when no DB admins exist yet. Once stored in DB,
 * the DB record is authoritative so UI password changes take effect immediately.
 */
export function ensureBootstrapAdminFromEnv(): ProctorAdmin | null {
  if (db.getProctorAdmins().length > 0) return null;

  const envUser = process.env.PROCTOR_PORTAL_USER?.trim();
  const envPass = process.env.PROCTOR_PORTAL_PASS;
  if (!envUser || !envPass) return null;

  const normalized = normalizePortalUsername(envUser);
  if (!normalized.valid) return null;
  if (db.getProctorClientByUsername(normalized.username)) return null;

  const created = db.createProctorAdmin({
    name: 'Master Admin',
    username: normalized.username,
    passwordHash: hashProctorPassword(envPass),
    createdBy: 'env_bootstrap',
  });
  db.recordProctorAudit({
    actor: created.username,
    actorRole: 'SUPER_ADMIN',
    action: 'ADMIN_BOOTSTRAP',
    details: `Migrated initial Master Admin "${created.username}" from environment into database`,
  });
  return created;
}

export function hasAnyProctorAdminConfigured(): boolean {
  ensureBootstrapAdminFromEnv();
  return db.getProctorAdmins().length > 0;
}

export function authenticateProctorAdmin(username: string, password: string): ProctorAdmin | null {
  ensureBootstrapAdminFromEnv();
  const admin = db.getProctorAdminByUsername(username);
  const matched = verifyProctorPassword(password, admin ? admin.passwordHash : DUMMY_SCRYPT_HASH);
  if (admin && admin.isActive && matched) {
    return admin;
  }
  return null;
}

export function verifySuperAdminCredentials(username: string, password: string): boolean {
  return Boolean(authenticateProctorAdmin(username, password));
}

/** Backward-compatible alias */
export function verifyProctorCredentials(username: string, password: string): boolean {
  return verifySuperAdminCredentials(username, password);
}

export function setProctorPortalCookie(res: NextResponse, token: string): void {
  res.cookies.set(PROCTOR_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: PROCTOR_SESSION_TTL_SEC,
  });
}

export function signProctorToken(
  username: string,
  options?: { role?: 'SUPER_ADMIN' | 'CLIENT_PROCTOR'; adminId?: string; clientId?: string; tokenVersion?: number }
): string {
  const role = options?.role || 'SUPER_ADMIN';
  const payload = Buffer.from(
    JSON.stringify({
      sub: username,
      role,
      adminId: options?.adminId,
      clientId: options?.clientId,
      tv: options?.tokenVersion ?? 1,
      exp: Date.now() + PROCTOR_SESSION_TTL_SEC * 1000,
    })
  ).toString('base64url');

  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url');

  return `${payload}.${sig}`;
}

export function resolveProctorPortalSession(request: NextRequest): ProctorPortalSession | null {
  const token = request.cookies.get(PROCTOR_COOKIE_NAME)?.value;
  if (!token || !token.includes('.')) return null;

  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url');

  if (!safeEqualString(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed.exp || Date.now() > parsed.exp) return null;

    const sub = String(parsed.sub || '');

    // 1. Master Super Admin (DB authoritative, with one-time .env migration)
    if (parsed.role === 'SUPER_ADMIN' || parsed.role === 'PROCTOR_ADMIN') {
      ensureBootstrapAdminFromEnv();
      const admin = parsed.adminId
        ? db.getProctorAdminById(String(parsed.adminId))
        : db.getProctorAdminByUsername(sub);
      if (!admin || !admin.isActive) return null;
      if ((admin.tokenVersion ?? 1) !== (parsed.tv ?? 1)) return null;
      if (!safeEqualString(sub.trim().toLowerCase(), admin.username.trim().toLowerCase())) {
        return null;
      }
      return {
        username: admin.username,
        role: 'SUPER_ADMIN',
        adminId: admin.id,
        organizationName: `${admin.name} (Master Admin)`,
        allowedCourseIds: null,
        canDelete: true,
        canManageClients: true,
      };
    }

    // 2. Scoped Read-Only University / Client Proctor (live DB check prevents revoked session reuse)
    if (parsed.role === 'CLIENT_PROCTOR' && parsed.clientId) {
      const client = db.getProctorClientById(String(parsed.clientId));
      if (!client || !client.isActive) return null;
      if ((client.tokenVersion ?? 1) !== (parsed.tv ?? 1)) return null;
      if (!safeEqualString(sub.trim().toLowerCase(), client.username.trim().toLowerCase())) {
        return null;
      }

      return {
        username: client.username,
        role: 'CLIENT_PROCTOR',
        clientId: client.id,
        organizationName: client.organizationName,
        allowedCourseIds: client.allowedCourseIds,
        canDelete: false,
        canManageClients: false,
      };
    }

    return null;
  } catch {
    return null;
  }
}

export function verifyProctorToken(request: NextRequest): { username: string; role: string } | null {
  const session = resolveProctorPortalSession(request);
  if (!session) return null;
  return { username: session.username, role: session.role };
}

export const LTI_TOKEN_COOKIE = 'lti_token';

export function signLtiSessionToken(userId: string, role: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      role,
      kind: 'LTI_SESSION',
      exp: Date.now() + 24 * 60 * 60 * 1000, // 24 hours
    })
  ).toString('base64url');

  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url');

  return `${payload}.${sig}`;
}

export function verifyLtiSessionToken(token: string | undefined): { userId: string; role: string } | null {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url');

  if (!safeEqualString(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    if (parsed.kind !== 'LTI_SESSION' || !parsed.sub) return null;
    return { userId: String(parsed.sub), role: String(parsed.role || 'LEARNER') };
  } catch {
    return null;
  }
}
