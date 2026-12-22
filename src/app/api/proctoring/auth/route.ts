import { NextRequest, NextResponse } from 'next/server';
import {
  PROCTOR_COOKIE_NAME,
  checkLoginRateLimit,
  recordFailedLogin,
  clearFailedLogins,
  hasAnyProctorAdminConfigured,
  authenticateProctorAdmin,
  normalizePortalUsername,
  validateClientPassword,
  verifyProctorPassword,
  signProctorToken,
  setProctorPortalCookie,
  resolveProctorPortalSession,
  hashProctorPassword,
} from '@/lib/proctor-auth';
import { getRequestIp } from '@/lib/proctor-scope';
import { db } from '@/lib/db';

// Precomputed dummy scrypt hash to keep response timing uniform when username does not exist (OWASP A07)
const DUMMY_HASH = hashProctorPassword('DummyTimingPad!987654');

export async function GET(req: NextRequest) {
  const session = resolveProctorPortalSession(req);
  if (!session) {
    return NextResponse.json(
      { authenticated: false, needsSetup: !hasAnyProctorAdminConfigured() },
      { status: 401, headers: { 'Cache-Control': 'no-store, private' } }
    );
  }

  return NextResponse.json(
    {
      authenticated: true,
      role: session.role,
      username: session.username,
      adminId: session.adminId,
      clientId: session.clientId,
      organizationName: session.organizationName,
      canDelete: session.canDelete,
      canManageClients: session.canManageClients,
      allowedCourseIds: session.allowedCourseIds,
    },
    { headers: { 'Cache-Control': 'no-store, private' } }
  );
}

export async function POST(req: NextRequest) {
  const ip = getRequestIp(req);
  const ipRate = checkLoginRateLimit(ip);
  if (!ipRate.allowed) {
    return NextResponse.json(
      { error: `Too many failed attempts. Try again in ${ipRate.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  try {
    const body = await req.json();
    const action = typeof body.action === 'string' ? body.action.trim() : 'login';

    // One-time Initial Setup: create first DB Master Admin when neither DB nor .env has one
    if (action === 'setup') {
      if (hasAnyProctorAdminConfigured()) {
        return NextResponse.json(
          { error: 'Master Admin is already configured. Please sign in.' },
          { status: 403, headers: { 'Cache-Control': 'no-store, private' } }
        );
      }

      const name = typeof body.name === 'string' ? body.name.trim() : 'Master Admin';
      const rawUsername = typeof body.username === 'string' ? body.username : '';
      const password = typeof body.password === 'string' ? body.password : '';

      if (name.length < 2 || name.length > 80) {
        return NextResponse.json({ error: 'Display name must be 2-80 characters.' }, { status: 400 });
      }

      const userCheck = normalizePortalUsername(rawUsername);
      if (!userCheck.valid) {
        return NextResponse.json({ error: userCheck.error }, { status: 400 });
      }
      if (db.getProctorClientByUsername(userCheck.username)) {
        return NextResponse.json(
          { error: 'Username is already assigned to a client account.' },
          { status: 409 }
        );
      }

      const passCheck = validateClientPassword(password, userCheck.username);
      if (!passCheck.valid) {
        return NextResponse.json({ error: passCheck.error }, { status: 400 });
      }

      const createdAdmin = db.createProctorAdmin({
        name,
        username: userCheck.username,
        passwordHash: hashProctorPassword(password),
        createdBy: 'initial_setup',
      });

      const token = signProctorToken(createdAdmin.username, {
        role: 'SUPER_ADMIN',
        adminId: createdAdmin.id,
        tokenVersion: createdAdmin.tokenVersion,
      });

      db.recordProctorAudit({
        actor: createdAdmin.username,
        actorRole: 'SUPER_ADMIN',
        action: 'ADMIN_BOOTSTRAP',
        details: `Created initial Master Admin "${createdAdmin.name}" (${createdAdmin.username}) in database`,
        ip,
      });

      const res = NextResponse.json(
        {
          ok: true,
          role: 'SUPER_ADMIN',
          adminId: createdAdmin.id,
          username: createdAdmin.username,
          organizationName: `${createdAdmin.name} (Master Admin)`,
          canDelete: true,
          canManageClients: true,
        },
        { status: 201, headers: { 'Cache-Control': 'no-store, private' } }
      );
      setProctorPortalCookie(res, token);
      return res;
    }

    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!username || !password) {
      return NextResponse.json({ error: 'Username and password are required' }, { status: 400 });
    }

    const acctRate = checkLoginRateLimit(ip, username);
    if (!acctRate.allowed) {
      return NextResponse.json(
        { error: `Too many failed attempts. Try again in ${acctRate.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const hasAdmins = hasAnyProctorAdminConfigured();
    if (!hasAdmins && db.getProctorClients().length === 0) {
      return NextResponse.json(
        {
          error: 'No proctoring admin exists yet. Complete first-time Master Admin setup below.',
          needsSetup: true,
        },
        { status: 503, headers: { 'Cache-Control': 'no-store, private' } }
      );
    }

    // 1. Check DB Master / Proctor Admin (with constant-time scrypt)
    const matchedAdmin = authenticateProctorAdmin(username, password);
    if (matchedAdmin) {
      clearFailedLogins(ip, matchedAdmin.username);
      clearFailedLogins(ip, username);
      db.updateProctorAdmin(matchedAdmin.id, { lastLoginAt: new Date().toISOString() });

      const token = signProctorToken(matchedAdmin.username, {
        role: 'SUPER_ADMIN',
        adminId: matchedAdmin.id,
        tokenVersion: matchedAdmin.tokenVersion || 1,
      });

      db.recordProctorAudit({
        actor: matchedAdmin.username,
        actorRole: 'SUPER_ADMIN',
        action: 'LOGIN_SUCCESS',
        details: `${matchedAdmin.name} (Master Admin) signed in to Proctor Portal`,
        ip,
      });

      const res = NextResponse.json(
        {
          ok: true,
          role: 'SUPER_ADMIN',
          adminId: matchedAdmin.id,
          username: matchedAdmin.username,
          organizationName: `${matchedAdmin.name} (Master Admin)`,
          canDelete: true,
          canManageClients: true,
        },
        { headers: { 'Cache-Control': 'no-store, private' } }
      );
      setProctorPortalCookie(res, token);
      return res;
    }

    // 2. Check Scoped Read-Only College / Client Account (constant-time hash check)
    const matchedClient = db.getProctorClientByUsername(username);
    const passwordMatches = verifyProctorPassword(
      password,
      matchedClient ? matchedClient.passwordHash : DUMMY_HASH
    );

    if (matchedClient && matchedClient.isActive && passwordMatches) {
      clearFailedLogins(ip, matchedClient.username);
      db.updateProctorClient(matchedClient.id, { lastLoginAt: new Date().toISOString() });

      const token = signProctorToken(matchedClient.username, {
        role: 'CLIENT_PROCTOR',
        clientId: matchedClient.id,
        tokenVersion: matchedClient.tokenVersion || 1,
      });

      db.recordProctorAudit({
        actor: matchedClient.username,
        actorRole: 'CLIENT_PROCTOR',
        clientId: matchedClient.id,
        action: 'LOGIN_SUCCESS',
        details: `${matchedClient.organizationName} (Read-Only) signed in`,
        ip,
      });

      const res = NextResponse.json(
        {
          ok: true,
          role: 'CLIENT_PROCTOR',
          clientId: matchedClient.id,
          username: matchedClient.username,
          organizationName: matchedClient.organizationName,
          canDelete: false,
          canManageClients: false,
        },
        { headers: { 'Cache-Control': 'no-store, private' } }
      );
      setProctorPortalCookie(res, token);
      return res;
    }

    // Failed attempt (generic 401 prevents account enumeration - OWASP A07)
    recordFailedLogin(ip, username);
    const existingAdminForAudit = db.getProctorAdminByUsername(username);
    db.recordProctorAudit({
      actor: username || 'anonymous',
      actorRole: existingAdminForAudit ? 'SUPER_ADMIN' : matchedClient ? 'CLIENT_PROCTOR' : 'UNKNOWN',
      clientId: matchedClient?.id,
      action: 'LOGIN_FAILED',
      details:
        existingAdminForAudit && !existingAdminForAudit.isActive
          ? `Suspended admin login blocked (${existingAdminForAudit.username})`
          : matchedClient && !matchedClient.isActive
          ? `Suspended account login blocked (${matchedClient.organizationName})`
          : 'Invalid username or password',
      ip,
    });

    return NextResponse.json(
      { error: 'Invalid username or password' },
      { status: 401, headers: { 'Cache-Control': 'no-store, private' } }
    );
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  const ip = getRequestIp(req);
  const existing = resolveProctorPortalSession(req);
  if (existing) {
    db.recordProctorAudit({
      actor: existing.username,
      actorRole: existing.role,
      clientId: existing.clientId,
      action: 'LOGOUT',
      details: `${existing.organizationName} signed out`,
      ip,
    });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(PROCTOR_COOKIE_NAME, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return res;
}
