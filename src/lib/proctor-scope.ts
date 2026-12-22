import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthenticatedUser } from '@/lib/auth';
import { ProctorPortalSession, resolveProctorPortalSession } from '@/lib/proctor-auth';
import { Assignment, Course, ProctoringEvent, ProctoringSession } from '@/types';

export interface RawSessionEvent {
  eventType?: string;
  type?: string;
  timestamp?: string;
  createdAt?: string;
  notes?: string;
  details?: string;
  severity?: string;
}

export type StoredSessionLike = Partial<ProctoringSession> & {
  startTime?: string;
  violations?: RawSessionEvent[];
  events?: Array<ProctoringEvent | RawSessionEvent>;
};

export interface ProctorViewerScope {
  kind: 'SUPER_ADMIN' | 'CLIENT_PROCTOR' | 'LTI_ADMIN' | 'LTI_FACULTY';
  actor: string;
  organizationName: string;
  clientId?: string;
  unrestricted: boolean;
  allowedCourseIds: Set<string>;
  canDelete: boolean;
  canManageClients: boolean;
}

export function getRequestIp(req: NextRequest): string {
  return (
    req.headers.get('cf-connecting-ip') ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

export function sanitizeSessionId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '');
}

/**
 * Requires an active DB-verified SUPER_ADMIN Proctor Portal session.
 */
export function requireSuperAdmin(
  req: NextRequest
): { session: ProctorPortalSession; ip: string } | NextResponse {
  const ip = getRequestIp(req);
  const session = resolveProctorPortalSession(req);
  if (!session) {
    return NextResponse.json(
      { error: 'Authentication required' },
      { status: 401, headers: { 'Cache-Control': 'no-store, private' } }
    );
  }
  if (session.role !== 'SUPER_ADMIN' || !session.canManageClients) {
    db.recordProctorAudit({
      actor: session.username,
      actorRole: session.role,
      clientId: session.clientId,
      action: 'UNAUTHORIZED_ACCESS',
      details: 'Client attempted to access Master Admin management endpoint',
      ip,
    });
    return NextResponse.json(
      { error: 'Forbidden: Master Admin access required' },
      { status: 403, headers: { 'Cache-Control': 'no-store, private' } }
    );
  }
  return { session, ip };
}

/**
 * Resolves and authorizes the caller for instructor/proctor recording endpoints.
 * OWASP A01: Server-side role + course-ownership verification.
 */
export function authorizeProctorViewer(req: NextRequest): ProctorViewerScope | NextResponse {
  const portalSession = resolveProctorPortalSession(req);
  if (portalSession) {
    if (portalSession.role === 'SUPER_ADMIN') {
      return {
        kind: 'SUPER_ADMIN',
        actor: portalSession.username,
        organizationName: portalSession.organizationName,
        unrestricted: true,
        allowedCourseIds: new Set<string>(),
        canDelete: true,
        canManageClients: true,
      };
    }

    return {
      kind: 'CLIENT_PROCTOR',
      actor: portalSession.username,
      organizationName: portalSession.organizationName,
      clientId: portalSession.clientId,
      unrestricted: false,
      allowedCourseIds: new Set(portalSession.allowedCourseIds || []),
      canDelete: false,
      canManageClients: false,
    };
  }

  const user = getAuthenticatedUser(req);
  if (!user) {
    return NextResponse.json(
      { error: 'Authentication required' },
      { status: 401, headers: { 'Cache-Control': 'no-store, private' } }
    );
  }

  if (user.role === 'ADMIN') {
    return {
      kind: 'LTI_ADMIN',
      actor: user.id,
      organizationName: 'LMS Admin',
      unrestricted: true,
      allowedCourseIds: new Set<string>(),
      canDelete: false,
      canManageClients: false,
    };
  }

  if (user.role === 'FACULTY') {
    const memberCourses = db.getUserCourses(user.id);
    return {
      kind: 'LTI_FACULTY',
      actor: user.id,
      organizationName: user.name || 'Course Faculty',
      unrestricted: false,
      allowedCourseIds: new Set(memberCourses.map((c) => c.id)),
      canDelete: false,
      canManageClients: false,
    };
  }

  return NextResponse.json(
    { error: 'Forbidden: Instructor access required' },
    { status: 403, headers: { 'Cache-Control': 'no-store, private' } }
  );
}

export function resolveSessionIdentity(sessionId: string): {
  matchedSession?: StoredSessionLike;
  assignmentId: string;
  learnerId: string;
  assignment?: Assignment;
  courseId?: string;
  course?: Course;
} {
  const matchedSession: StoredSessionLike | undefined =
    db.proctoringSessions.get(sessionId) ||
    Array.from(db.proctoringSessions.values()).find(
      (s) =>
        `proc_${s.assignmentId}_${s.learnerId}`.replace(/[^a-zA-Z0-9_-]/g, '_') === sessionId
    );

  let assignmentId = 'Unknown';
  let learnerId = 'Unknown';

  if (matchedSession) {
    assignmentId = matchedSession.assignmentId || 'Unknown';
    learnerId = matchedSession.learnerId || 'Unknown';
  } else {
    const knownAssignments = Array.from(db.assignments.keys()).sort((a, b) => b.length - a.length);
    let found = false;
    for (const asgId of knownAssignments) {
      const safePrefix = `proc_${asgId}_`.replace(/[^a-zA-Z0-9_-]/g, '_');
      if (sessionId.startsWith(safePrefix)) {
        assignmentId = asgId;
        learnerId = sessionId.slice(safePrefix.length) || 'Unknown';
        found = true;
        break;
      }
    }
    if (!found) {
      const fallbackParts = sessionId.match(/^proc_(asg_[^_]+_[^_]+)_(.+)$/);
      assignmentId = fallbackParts?.[1] || 'Unknown';
      learnerId = fallbackParts?.[2] || 'Unknown';
    }
  }

  const assignment = assignmentId !== 'Unknown' ? db.getAssignmentById(assignmentId) : undefined;
  const courseId = assignment?.courseId;
  const course = courseId ? db.getCourseById(courseId) : undefined;

  return {
    matchedSession,
    assignmentId,
    learnerId,
    assignment,
    courseId,
    course,
  };
}

export const SEEDED_DEMO_COURSE_IDS = new Set(['crs_cs101', 'crs_cs202']);
export const SEEDED_DEMO_ASSIGNMENT_IDS = new Set(['asg_cs101_a1', 'asg_cs202_a1']);

/**
 * Returns true when an assignment or course originates from the built-in local CS101/CS202 demo seeds.
 */
export function isSeededDemoAssignment(assignmentId?: string, courseId?: string): boolean {
  if (assignmentId && SEEDED_DEMO_ASSIGNMENT_IDS.has(assignmentId)) return true;
  if (courseId && SEEDED_DEMO_COURSE_IDS.has(courseId)) return true;
  return false;
}

export function isViewerAllowedForCourse(viewer: ProctorViewerScope, courseId?: string): boolean {
  if (viewer.unrestricted) return true;
  if (!courseId) return false;
  return viewer.allowedCourseIds.has(courseId);
}
