import { NextRequest, NextResponse } from 'next/server';
import {
  ensureBootstrapAdminFromEnv,
  hashProctorPassword,
  normalizePortalUsername,
  setProctorPortalCookie,
  signProctorToken,
  validateClientPassword,
} from '@/lib/proctor-auth';
import { requireSuperAdmin } from '@/lib/proctor-scope';
import { db } from '@/lib/db';
import { ProctorAdmin } from '@/types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function sanitizeAdmin(admin: ProctorAdmin, currentAdminId?: string, currentUsername?: string) {
  const isCurrentUser =
    Boolean(currentAdminId && admin.id === currentAdminId) ||
    Boolean(currentUsername && admin.username === currentUsername.toLowerCase());

  return {
    id: admin.id,
    name: admin.name,
    username: admin.username,
    isActive: admin.isActive,
    isCurrentUser,
    lastLoginAt: admin.lastLoginAt,
    createdBy: admin.createdBy,
    createdAt: admin.createdAt,
    updatedAt: admin.updatedAt,
  };
}

export async function GET(req: NextRequest) {
  const auth = requireSuperAdmin(req);
  if (auth instanceof NextResponse) return auth;

  ensureBootstrapAdminFromEnv();
  const admins = db
    .getProctorAdmins()
    .map((a) => sanitizeAdmin(a, auth.session.adminId, auth.session.username));

  return NextResponse.json(
    { admins },
    { headers: { 'Cache-Control': 'no-store, private' } }
  );
}

export async function POST(req: NextRequest) {
  const auth = requireSuperAdmin(req);
  if (auth instanceof NextResponse) return auth;

  try {
    ensureBootstrapAdminFromEnv();
    const body = await req.json();
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const rawUsername = typeof body.username === 'string' ? body.username : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (name.length < 2 || name.length > 80) {
      return NextResponse.json({ error: 'Display name must be 2-80 characters.' }, { status: 400 });
    }

    const userCheck = normalizePortalUsername(rawUsername);
    if (!userCheck.valid) {
      return NextResponse.json({ error: userCheck.error }, { status: 400 });
    }

    if (
      db.getProctorAdminByUsername(userCheck.username) ||
      db.getProctorClientByUsername(userCheck.username)
    ) {
      return NextResponse.json(
        { error: 'An admin or client account with this username already exists.' },
        { status: 409 }
      );
    }

    const passCheck = validateClientPassword(password, userCheck.username);
    if (!passCheck.valid) {
      return NextResponse.json({ error: passCheck.error }, { status: 400 });
    }

    const created = db.createProctorAdmin({
      name,
      username: userCheck.username,
      passwordHash: hashProctorPassword(password),
      createdBy: auth.session.username,
    });

    db.recordProctorAudit({
      actor: auth.session.username,
      actorRole: 'SUPER_ADMIN',
      action: 'ADMIN_CREATED',
      details: `Created Master/Proctor Admin "${created.name}" (${created.username})`,
      ip: auth.ip,
    });

    return NextResponse.json(
      { ok: true, admin: sanitizeAdmin(created, auth.session.adminId, auth.session.username) },
      { status: 201, headers: { 'Cache-Control': 'no-store, private' } }
    );
  } catch {
    return NextResponse.json({ error: 'Failed to create proctor admin account' }, { status: 400 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = requireSuperAdmin(req);
  if (auth instanceof NextResponse) return auth;

  try {
    ensureBootstrapAdminFromEnv();
    const body = await req.json();
    const id = typeof body.id === 'string' ? body.id.trim() : '';
    if (!id) {
      return NextResponse.json({ error: 'Admin id is required' }, { status: 400 });
    }

    const existing = db.getProctorAdminById(id);
    if (!existing) {
      return NextResponse.json({ error: 'Proctor admin account not found' }, { status: 404 });
    }

    const isSelf =
      existing.id === auth.session.adminId ||
      existing.username.toLowerCase() === auth.session.username.toLowerCase();

    const updates: Parameters<typeof db.updateProctorAdmin>[1] = {};
    const changedNotes: string[] = [];

    if (typeof body.name === 'string') {
      const name = body.name.trim();
      if (name.length < 2 || name.length > 80) {
        return NextResponse.json({ error: 'Display name must be 2-80 characters.' }, { status: 400 });
      }
      updates.name = name;
      changedNotes.push('name');
    }

    if (typeof body.isActive === 'boolean' && body.isActive !== existing.isActive) {
      if (!body.isActive) {
        if (isSelf) {
          return NextResponse.json(
            { error: 'You cannot suspend your own signed-in Master Admin account.' },
            { status: 400 }
          );
        }
        const activeAdmins = db.getProctorAdmins().filter((a) => a.isActive && a.id !== id);
        if (activeAdmins.length === 0) {
          return NextResponse.json(
            { error: 'At least one active Master Admin account must remain.' },
            { status: 400 }
          );
        }
      }
      updates.isActive = body.isActive;
      updates.tokenVersion = (existing.tokenVersion || 1) + 1;
      changedNotes.push(body.isActive ? 'activated' : 'suspended');
    }

    let rotatedSelfToken: string | null = null;
    if (typeof body.newPassword === 'string' && body.newPassword.length > 0) {
      const passCheck = validateClientPassword(body.newPassword, existing.username);
      if (!passCheck.valid) {
        return NextResponse.json({ error: passCheck.error }, { status: 400 });
      }
      const nextTokenVersion = (updates.tokenVersion || existing.tokenVersion || 1) + 1;
      updates.passwordHash = hashProctorPassword(body.newPassword);
      updates.tokenVersion = nextTokenVersion;
      changedNotes.push('password-updated');

      if (isSelf) {
        rotatedSelfToken = signProctorToken(existing.username, {
          role: 'SUPER_ADMIN',
          adminId: existing.id,
          tokenVersion: nextTokenVersion,
        });
      }
    }

    const updated = db.updateProctorAdmin(id, updates);
    if (!updated) {
      return NextResponse.json({ error: 'Failed to update admin account' }, { status: 500 });
    }

    db.recordProctorAudit({
      actor: auth.session.username,
      actorRole: 'SUPER_ADMIN',
      action: 'ADMIN_UPDATED',
      details: `Updated Proctor Admin "${updated.name}" (${updated.username}: ${changedNotes.join(', ') || 'details'})`,
      ip: auth.ip,
    });

    const res = NextResponse.json(
      { ok: true, admin: sanitizeAdmin(updated, auth.session.adminId, auth.session.username) },
      { headers: { 'Cache-Control': 'no-store, private' } }
    );
    if (rotatedSelfToken) {
      setProctorPortalCookie(res, rotatedSelfToken);
    }
    return res;
  } catch {
    return NextResponse.json({ error: 'Failed to update proctor admin account' }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = requireSuperAdmin(req);
  if (auth instanceof NextResponse) return auth;

  try {
    ensureBootstrapAdminFromEnv();
    let id = req.nextUrl.searchParams.get('id')?.trim() || '';
    if (!id) {
      const body = await req.json().catch(() => ({}));
      if (typeof body.id === 'string') id = body.id.trim();
    }
    if (!id) {
      return NextResponse.json({ error: 'Admin id is required' }, { status: 400 });
    }

    const existing = db.getProctorAdminById(id);
    if (!existing) {
      return NextResponse.json({ error: 'Proctor admin account not found' }, { status: 404 });
    }

    const isSelf =
      existing.id === auth.session.adminId ||
      existing.username.toLowerCase() === auth.session.username.toLowerCase();
    if (isSelf) {
      return NextResponse.json(
        { error: 'You cannot delete your own currently signed-in Master Admin account.' },
        { status: 400 }
      );
    }

    const otherActive = db.getProctorAdmins().filter((a) => a.isActive && a.id !== id);
    if (otherActive.length === 0) {
      return NextResponse.json(
        { error: 'At least one active Master Admin must remain.' },
        { status: 400 }
      );
    }

    db.deleteProctorAdmin(id);
    db.recordProctorAudit({
      actor: auth.session.username,
      actorRole: 'SUPER_ADMIN',
      action: 'ADMIN_DELETED',
      details: `Removed Proctor Admin "${existing.name}" (${existing.username})`,
      ip: auth.ip,
    });

    return NextResponse.json(
      { ok: true },
      { headers: { 'Cache-Control': 'no-store, private' } }
    );
  } catch {
    return NextResponse.json({ error: 'Failed to delete proctor admin account' }, { status: 400 });
  }
}
