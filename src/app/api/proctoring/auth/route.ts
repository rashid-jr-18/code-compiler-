import { NextRequest, NextResponse } from 'next/server';
import {
  PROCTOR_COOKIE_NAME,
  checkLoginRateLimit,
  recordFailedLogin,
  clearFailedLogins,
  verifyProctorCredentials,
  signProctorToken,
} from '@/lib/proctor-auth';

function getClientIp(req: NextRequest): string {
  return (
    req.headers.get('cf-connecting-ip') ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rate = checkLoginRateLimit(ip);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Too many failed attempts. Try again in ${rate.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  try {
    if (!process.env.PROCTOR_PORTAL_USER || !process.env.PROCTOR_PORTAL_PASS) {
      return NextResponse.json(
        { error: 'Proctor portal login is not configured on this server (missing PROCTOR_PORTAL_USER / PROCTOR_PORTAL_PASS in .env).' },
        { status: 503 }
      );
    }

    const body = await req.json();
    const username = typeof body.username === 'string' ? body.username : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!username || !password) {
      return NextResponse.json({ error: 'Username and password are required' }, { status: 400 });
    }

    if (!verifyProctorCredentials(username, password)) {
      recordFailedLogin(ip);
      return NextResponse.json({ error: 'Invalid username or password' }, { status: 401 });
    }

    clearFailedLogins(ip);
    const token = signProctorToken(username);
    const res = NextResponse.json({ ok: true, username });
    res.cookies.set(PROCTOR_COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 8 * 60 * 60,
    });
    return res;
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
}

export async function DELETE() {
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
