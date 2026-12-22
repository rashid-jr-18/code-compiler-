import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import {
  normalizeClientUsername,
  validateClientPassword,
  hashProctorPassword,
} from '@/lib/proctor-auth';
import {
  isSeededDemoAssignment,
  requireSuperAdmin,
  resolveSessionIdentity,
  SEEDED_DEMO_COURSE_IDS,
} from '@/lib/proctor-scope';
import { db } from '@/lib/db';
import { ProctorClient } from '@/types';

const RECORDINGS_DIR = path.resolve(process.cwd(), 'data', 'proctoring', 'recordings');

function sanitizeClient(client: ProctorClient) {
  return {
    id: client.id,
    organizationName: client.organizationName,
    contactName: client.contactName,
    contactEmail: client.contactEmail,
    username: client.username,
    allowedCourseIds: client.allowedCourseIds,
    isActive: client.isActive,
    notes: client.notes,
    lastLoginAt: client.lastLoginAt,
    createdAt: client.createdAt,
    updatedAt: client.updatedAt,
  };
}

function computeCourseRecordingStats(): Map<string, { recordingCount: number; videoBytes: number }> {
  const stats = new Map<string, { recordingCount: number; videoBytes: number }>();
  if (!fs.existsSync(RECORDINGS_DIR)) return stats;

  const sessionCourseCache = new Map<string, string>();
  const seenSessions = new Map<string, { courseId: string; bytes: number }>();

  const files = fs.readdirSync(RECORDINGS_DIR).filter((f) => f.endsWith('.webm'));
  for (const file of files) {
    const match = file.match(/^(.+)_(webcam|screen)\.webm$/);
    if (!match) continue;
    const sessionId = match[1];
    const fullPath = path.resolve(RECORDINGS_DIR, file);
    if (!fullPath.startsWith(RECORDINGS_DIR + path.sep)) continue;
    const size = fs.statSync(fullPath).size;

    let courseId = sessionCourseCache.get(sessionId);
    if (courseId === undefined) {
      courseId = resolveSessionIdentity(sessionId).courseId || '';
      sessionCourseCache.set(sessionId, courseId);
    }

    if (!courseId) continue;
    const prev = seenSessions.get(sessionId) || { courseId, bytes: 0 };
    prev.bytes += size;
    seenSessions.set(sessionId, prev);
  }

  for (const entry of seenSessions.values()) {
    const c = stats.get(entry.courseId) || { recordingCount: 0, videoBytes: 0 };
    c.recordingCount += 1;
    c.videoBytes += entry.bytes;
    stats.set(entry.courseId, c);
  }

  return stats;
}

export async function GET(req: NextRequest) {
  const auth = requireSuperAdmin(req);
  if (auth instanceof NextResponse) return auth;

  const rawClients = db.getProctorClients();
  const allCourses = db.getCourses();
  const courseStats = computeCourseRecordingStats();

  const clients = rawClients.map((c) => {
    const assignedCourseSet = new Set(c.allowedCourseIds);
    let totalRecordings = 0;
    let totalVideoBytes = 0;
    const assignedCourses = allCourses
      .filter((crs) => assignedCourseSet.has(crs.id))
      .map((crs) => {
        const st = courseStats.get(crs.id);
        if (st) {
          totalRecordings += st.recordingCount;
          totalVideoBytes += st.videoBytes;
        }
        return { id: crs.id, title: crs.title, code: crs.code };
      });

    return {
      ...sanitizeClient(c),
      assignedCourses,
      totalRecordings,
      totalVideoBytes,
    };
  });

  const courses = allCourses
    .filter((crs) => {
      const st = courseStats.get(crs.id);
      const assignedToClient = rawClients.some((c) => c.allowedCourseIds.includes(crs.id));
      const hasRealAssignments = db
        .getAssignmentsByCourse(crs.id)
        .some((a) => !isSeededDemoAssignment(a.id, a.courseId));
      return (
        !SEEDED_DEMO_COURSE_IDS.has(crs.id) ||
        assignedToClient ||
        hasRealAssignments ||
        (st?.recordingCount || 0) > 0
      );
    })
    .map((crs) => {
      const st = courseStats.get(crs.id) || { recordingCount: 0, videoBytes: 0 };
      const assignedClients = rawClients
        .filter((c) => c.allowedCourseIds.includes(crs.id))
        .map((c) => ({ id: c.id, organizationName: c.organizationName, isActive: c.isActive }));

      return {
        id: crs.id,
        title: crs.title,
        code: crs.code,
        assignmentCount: db.getAssignmentsByCourse(crs.id).length,
        recordingCount: st.recordingCount,
        videoBytes: st.videoBytes,
        assignedClients,
        isDemoOnly: assignedClients.length === 0,
      };
    });

  const auditLogs = db.getProctorAuditLogs(100);

  return NextResponse.json(
    { clients, courses, auditLogs },
    { headers: { 'Cache-Control': 'no-store, private' } }
  );
}

export async function POST(req: NextRequest) {
  const auth = requireSuperAdmin(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const organizationName = typeof body.organizationName === 'string' ? body.organizationName.trim() : '';
    const contactName = typeof body.contactName === 'string' ? body.contactName.trim() : '';
    const contactEmail = typeof body.contactEmail === 'string' ? body.contactEmail.trim() : '';
    const rawUsername = typeof body.username === 'string' ? body.username : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) : '';
    const rawCourseIds = Array.isArray(body.allowedCourseIds) ? body.allowedCourseIds.map(String) : [];

    if (organizationName.length < 2 || organizationName.length > 120) {
      return NextResponse.json(
        { error: 'College / Organization name must be 2-120 characters.' },
        { status: 400 }
      );
    }

    if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
      return NextResponse.json({ error: 'Invalid contact email format.' }, { status: 400 });
    }

    const userCheck = normalizeClientUsername(rawUsername);
    if (!userCheck.valid) {
      return NextResponse.json({ error: userCheck.error }, { status: 400 });
    }

    if (db.getProctorClientByUsername(userCheck.username)) {
      return NextResponse.json(
        { error: 'A college account with this username already exists.' },
        { status: 409 }
      );
    }

    const passCheck = validateClientPassword(password, userCheck.username);
    if (!passCheck.valid) {
      return NextResponse.json({ error: passCheck.error }, { status: 400 });
    }

    // Validate all supplied courseIds exist in DB
    const validCourseIds = rawCourseIds.filter((cid: string) => Boolean(db.getCourseById(cid)));
    if (validCourseIds.length === 0) {
      return NextResponse.json(
        { error: 'Assign at least one course to this college/client account.' },
        { status: 400 }
      );
    }

    const passwordHash = hashProctorPassword(password);
    const created = db.createProctorClient({
      organizationName,
      contactName,
      contactEmail,
      username: userCheck.username,
      passwordHash,
      allowedCourseIds: validCourseIds,
      notes,
    });

    db.recordProctorAudit({
      actor: auth.session.username,
      actorRole: 'SUPER_ADMIN',
      clientId: created.id,
      action: 'CLIENT_CREATED',
      details: `Created read-only client "${created.organizationName}" (user: ${created.username}) with ${validCourseIds.length} course(s)`,
      ip: auth.ip,
    });

    return NextResponse.json(
      { ok: true, client: sanitizeClient(created) },
      { status: 201, headers: { 'Cache-Control': 'no-store, private' } }
    );
  } catch {
    return NextResponse.json({ error: 'Failed to create client account' }, { status: 400 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = requireSuperAdmin(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const id = typeof body.id === 'string' ? body.id.trim() : '';
    if (!id) {
      return NextResponse.json({ error: 'Client id is required' }, { status: 400 });
    }

    const existing = db.getProctorClientById(id);
    if (!existing) {
      return NextResponse.json({ error: 'Client account not found' }, { status: 404 });
    }

    const updates: Parameters<typeof db.updateProctorClient>[1] = {};
    const changedNotes: string[] = [];

    if (typeof body.organizationName === 'string') {
      const org = body.organizationName.trim();
      if (org.length < 2 || org.length > 120) {
        return NextResponse.json(
          { error: 'College / Organization name must be 2-120 characters.' },
          { status: 400 }
        );
      }
      updates.organizationName = org;
    }

    if (typeof body.contactName === 'string') {
      updates.contactName = body.contactName.trim() || undefined;
    }

    if (typeof body.contactEmail === 'string') {
      const email = body.contactEmail.trim();
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return NextResponse.json({ error: 'Invalid contact email format.' }, { status: 400 });
      }
      updates.contactEmail = email || undefined;
    }

    if (typeof body.notes === 'string') {
      updates.notes = body.notes.trim().slice(0, 500) || undefined;
    }

    if (Array.isArray(body.allowedCourseIds)) {
      const validCourseIds = body.allowedCourseIds
        .map(String)
        .filter((cid: string) => Boolean(db.getCourseById(cid)));
      if (validCourseIds.length === 0) {
        return NextResponse.json(
          { error: 'At least one valid course must remain assigned.' },
          { status: 400 }
        );
      }
      updates.allowedCourseIds = validCourseIds;
      changedNotes.push(`courses=${validCourseIds.length}`);
    }

    if (typeof body.isActive === 'boolean' && body.isActive !== existing.isActive) {
      updates.isActive = body.isActive;
      // Bump tokenVersion when suspending so active cookies revoke immediately
      updates.tokenVersion = (existing.tokenVersion || 1) + 1;
      changedNotes.push(body.isActive ? 'activated' : 'suspended');
    }

    if (typeof body.newPassword === 'string' && body.newPassword.length > 0) {
      const passCheck = validateClientPassword(body.newPassword, existing.username);
      if (!passCheck.valid) {
        return NextResponse.json({ error: passCheck.error }, { status: 400 });
      }
      updates.passwordHash = hashProctorPassword(body.newPassword);
      updates.tokenVersion = (updates.tokenVersion || existing.tokenVersion || 1) + 1;
      changedNotes.push('password-reset');
    }

    const updated = db.updateProctorClient(id, updates);
    if (!updated) {
      return NextResponse.json({ error: 'Failed to update client' }, { status: 500 });
    }

    db.recordProctorAudit({
      actor: auth.session.username,
      actorRole: 'SUPER_ADMIN',
      clientId: updated.id,
      action: 'CLIENT_UPDATED',
      details: `Updated "${updated.organizationName}" (${changedNotes.join(', ') || 'details'})`,
      ip: auth.ip,
    });

    return NextResponse.json(
      { ok: true, client: sanitizeClient(updated) },
      { headers: { 'Cache-Control': 'no-store, private' } }
    );
  } catch {
    return NextResponse.json({ error: 'Failed to update client account' }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = requireSuperAdmin(req);
  if (auth instanceof NextResponse) return auth;

  try {
    let id = req.nextUrl.searchParams.get('id')?.trim() || '';
    if (!id) {
      const body = await req.json().catch(() => ({}));
      if (typeof body.id === 'string') id = body.id.trim();
    }
    if (!id) {
      return NextResponse.json({ error: 'Client id is required' }, { status: 400 });
    }

    const existing = db.getProctorClientById(id);
    if (!existing) {
      return NextResponse.json({ error: 'Client account not found' }, { status: 404 });
    }

    db.deleteProctorClient(id);
    db.recordProctorAudit({
      actor: auth.session.username,
      actorRole: 'SUPER_ADMIN',
      clientId: id,
      action: 'CLIENT_DELETED',
      details: `Removed client "${existing.organizationName}" (user: ${existing.username})`,
      ip: auth.ip,
    });

    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store, private' } });
  } catch {
    return NextResponse.json({ error: 'Failed to delete client account' }, { status: 400 });
  }
}
