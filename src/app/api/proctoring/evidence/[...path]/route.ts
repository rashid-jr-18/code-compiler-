import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { getAuthenticatedUser } from '@/lib/auth';
import { resolveProctorPortalSession } from '@/lib/proctor-auth';
import { db } from '@/lib/db';

function findAssignmentBySafeId(safeId: string) {
  const direct = db.getAssignmentById(safeId);
  if (direct) return direct;
  return Array.from(db.assignments.values()).find(
    (a) => a.id.replace(/[^a-zA-Z0-9_-]/g, '_') === safeId
  );
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  try {
    const { path: pathSegments } = await context.params;
    if (!pathSegments || pathSegments.length < 2) {
      return NextResponse.json({ error: 'File not specified' }, { status: 400 });
    }

    // Sanitize path segments and enforce strict base directory containment (OWASP A03 / Path Traversal)
    const baseDir = path.resolve(process.cwd(), 'data', 'proctoring');
    const sanitizedSegments = pathSegments
      .map((seg) => seg.replace(/[^a-zA-Z0-9_.-]/g, ''))
      .filter((seg) => seg && seg !== '.' && seg !== '..');
    const filePath = path.resolve(baseDir, ...sanitizedSegments);

    if (!filePath.startsWith(baseDir + path.sep)) {
      return NextResponse.json({ error: 'Invalid path' }, { status: 403 });
    }

    const safeAssignmentId = sanitizedSegments[0] || '';
    const safeLearnerId = sanitizedSegments[1] || '';
    const assignment = findAssignmentBySafeId(safeAssignmentId);

    // OWASP A01: Enforce course/learner ownership via either Proctor Portal session or LTI user
    const portalSession = resolveProctorPortalSession(req);
    if (portalSession) {
      if (portalSession.role !== 'SUPER_ADMIN') {
        const allowedSet = new Set(portalSession.allowedCourseIds || []);
        if (!assignment?.courseId || !allowedSet.has(assignment.courseId)) {
          return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }
      }
    } else {
      const user = getAuthenticatedUser(req);
      if (!user) {
        return NextResponse.json({ error: 'Unauthorized: Authentication required' }, { status: 401 });
      }
      if (user.role === 'FACULTY') {
        const memberCourseIds = new Set(db.getUserCourses(user.id).map((c) => c.id));
        if (!assignment?.courseId || !memberCourseIds.has(assignment.courseId)) {
          return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }
      } else if (user.role === 'LEARNER') {
        const safeUserId = user.id.replace(/[^a-zA-Z0-9_-]/g, '_');
        const safeSubject = (user.ltiSubject || '').replace(/[^a-zA-Z0-9_-]/g, '_');
        if (safeLearnerId !== safeUserId && (!safeSubject || safeLearnerId !== safeSubject)) {
          return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }
      }
    }

    if (!fs.existsSync(filePath)) {
      return NextResponse.json({ error: 'Evidence not found' }, { status: 404 });
    }

    const fileBuffer = fs.readFileSync(filePath);

    return new NextResponse(fileBuffer, {
      headers: {
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch (error) {
    console.error('[Evidence Route] Error serving file:', error);
    return NextResponse.json({ error: 'Failed to read evidence' }, { status: 500 });
  }
}
