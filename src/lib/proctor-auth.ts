import crypto from 'crypto';
import { NextRequest } from 'next/server';

export const PROCTOR_COOKIE_NAME = 'proctor_portal_token';

// Per-IP rate limiting for brute-force protection (OWASP A07)
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export function checkLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    return { allowed: true };
  }
  if (entry.count >= MAX_ATTEMPTS) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true };
}

export function recordFailedLogin(ip: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

export function clearFailedLogins(ip: string): void {
  loginAttempts.delete(ip);
}

function getSigningSecret(): string {
  return (
    process.env.PROCTOR_SESSION_SECRET ||
    process.env.LTI_TOOL_PRIVATE_KEY ||
    crypto.createHash('sha256').update(process.cwd() + '_proctor_secret').digest('hex')
  );
}

function safeEqualString(a: string, b: string): boolean {
  const aBuf = Buffer.from(crypto.createHash('sha256').update(a).digest());
  const bBuf = Buffer.from(crypto.createHash('sha256').update(b).digest());
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export function verifyProctorCredentials(username: string, password: string): boolean {
  const expectedUser = process.env.PROCTOR_PORTAL_USER;
  const expectedPass = process.env.PROCTOR_PORTAL_PASS;

  if (!expectedUser || !expectedPass) {
    return false;
  }

  return safeEqualString(username.trim(), expectedUser.trim()) && safeEqualString(password, expectedPass);
}

export function signProctorToken(username: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: username,
      role: 'PROCTOR_ADMIN',
      exp: Date.now() + 8 * 60 * 60 * 1000, // 8 hours
    })
  ).toString('base64url');

  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url');

  return `${payload}.${sig}`;
}

export function verifyProctorToken(request: NextRequest): { username: string } | null {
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
    if (parsed.role !== 'PROCTOR_ADMIN') return null;
    return { username: String(parsed.sub || 'admin') };
  } catch {
    return null;
  }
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
