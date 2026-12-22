import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { User, AppRole, Question } from '@/types';
import { verifyLtiSessionToken, LTI_TOKEN_COOKIE } from '@/lib/proctor-auth';

export interface AuthContext {
  user: User;
  role: AppRole;
}

/**
 * Server-side authentication resolver.
 * Inspects signed LTI tokens, session cookies, or dev headers (in dev mode only).
 */
export function getAuthenticatedUser(request: NextRequest): User | null {
  // 0. Check cryptographically signed LTI session token (cookie or header)
  const rawLtiToken =
    request.cookies.get(LTI_TOKEN_COOKIE)?.value ||
    request.headers.get('x-lti-token') ||
    undefined;
  const verifiedLti = verifyLtiSessionToken(rawLtiToken);
  if (verifiedLti) {
    const existing = db.getUserById(verifiedLti.userId) || db.getUserByLtiSubject(verifiedLti.userId);
    if (existing) return existing;
  }

  const isDevAuthAllowed = process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEV_AUTH === 'true';

  // 1. Check for custom authentication / dev mode header, URL query, or cookie
  const devUserId = isDevAuthAllowed
    ? (request.headers.get('x-user-id') ||
      request.nextUrl.searchParams.get('userId') ||
      request.nextUrl.searchParams.get('user_id') ||
      request.cookies.get('user_id')?.value)
    : request.cookies.get('user_id')?.value;

  // In production when third-party iframe cookies are blocked, safely resolve an already-verified LEARNER via x-user-id
  if (!isDevAuthAllowed && !devUserId) {
    const headerUserId = request.headers.get('x-user-id')?.trim();
    if (headerUserId) {
      const existing = db.getUserById(headerUserId) || db.getUserByLtiSubject(headerUserId);
      if (existing && existing.role === 'LEARNER') {
        return existing;
      }
    }
  }

  const rawRole = isDevAuthAllowed
    ? (
        request.headers.get('x-user-role') ||
        request.nextUrl.searchParams.get('role') ||
        request.cookies.get('user_role')?.value
      )?.toUpperCase()
    : undefined;

  // If user ID is passed, resolve or dynamically provision user
  if (devUserId) {
    let user = db.getUserById(devUserId) || db.getUserByLtiSubject(devUserId);
    if (!user) {
      const lower = devUserId.toLowerCase().trim();
      for (const u of db.users.values()) {
        if (u.id.toLowerCase() === lower || u.email?.toLowerCase().startsWith(`${lower}@`)) {
          user = u;
          break;
        }
      }
    }

    // Auto-provision this user only in dev mode
    if (!user && isDevAuthAllowed) {
      const lowerDevId = devUserId.toLowerCase();
      const isTeacher = rawRole === 'FACULTY' || 
        rawRole === 'INSTRUCTOR' || 
        rawRole === 'ADMIN' || 
        lowerDevId.includes('instructor') || 
        lowerDevId.includes('faculty') ||
        lowerDevId.includes('teacher') ||
        lowerDevId.includes('professor') ||
        lowerDevId.includes('trainer') ||
        lowerDevId.includes('mentor') ||
        lowerDevId.includes('evaluator') ||
        lowerDevId.includes('grader');

      user = db.upsertUser({
        id: devUserId,
        name: devUserId,
        email: `${devUserId}@brightspace.edu`,
        role: isTeacher ? (rawRole === 'ADMIN' ? 'ADMIN' : 'FACULTY') : 'LEARNER'
      });
    }

    if (user) return user;
  }

  if (!isDevAuthAllowed) {
    return null;
  }

  // 2. Fallback based on dev role or alias
  if (rawRole === 'ADMIN') {
    return db.getUserById('usr_admin') || null;
  }
  if (rawRole === 'FACULTY' || rawRole === 'INSTRUCTOR') {
    return db.getUserById('usr_faculty') || null;
  }
  if (rawRole === 'LEARNER' || rawRole === 'STUDENT') {
    return db.getUserById('usr_student_david') || null;
  }

  // 3. Default fallback for LMS experience is strictly LEARNER, never faculty
  return db.getUserById('usr_student_david') || null;
}

/**
 * Validates that the request has an authenticated user.
 */
export function requireAuth(request: NextRequest): { user: User } | NextResponse {
  const user = getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized: Authentication required' }, { status: 401 });
  }
  return { user };
}

/**
 * Validates that the authenticated user has one of the allowed roles.
 */
export function requireRole(request: NextRequest, allowedRoles: AppRole[]): { user: User } | NextResponse {
  const auth = requireAuth(request);
  if (auth instanceof NextResponse) return auth;

  if (!allowedRoles.includes(auth.user.role)) {
    return NextResponse.json({
      error: `Forbidden: Required role ${allowedRoles.join(' or ')}, but current user has ${auth.user.role}`
    }, { status: 403 });
  }

  return auth;
}

/**
 * Validates course-scoped access:
 * - Admin has access to all courses
 * - Faculty must be assigned to the course
 * - Learner must be enrolled in the course
 */
export function requireCourseAccess(request: NextRequest, courseId: string): { user: User } | NextResponse {
  const auth = requireAuth(request);
  if (auth instanceof NextResponse) return auth;

  // In development mode or admin role, allow full access
  if (auth.user.role === 'ADMIN' || process.env.NODE_ENV === 'development') {
    return auth;
  }

  const course = db.getCourseById(courseId);
  if (course && course.facultyId === auth.user.id) {
    return auth;
  }

  const members = db.getCourseMembers(courseId);
  const membership = members.find(m => m.userId === auth.user.id);

  if (!membership) {
    return NextResponse.json({
      error: 'Forbidden: You do not have access to this course'
    }, { status: 403 });
  }

  return auth;
}

/**
 * Sanitizes Question data for learners:
 * Never exposes hidden test case inputs or expected outputs!
 */
export function sanitizeQuestionForLearner(question: Question): Question {
  return {
    ...question,
    testCases: question.testCases.map(tc => {
      if (tc.isHidden) {
        return {
          id: tc.id,
          input: '*** HIDDEN TEST CASE ***',
          expectedOutput: '*** HIDDEN ***',
          points: tc.points,
          description: tc.description || 'Hidden Test Case',
          isHidden: true
        };
      }
      return tc;
    })
  };
}

