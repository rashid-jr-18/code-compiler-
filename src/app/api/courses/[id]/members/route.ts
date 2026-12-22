import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireCourseAccess, requireRole } from '@/lib/auth';
import { syncBrightspaceCourseClasslist } from '@/lib/brightspaceContent';
import { noStoreJson } from '@/lib/no-store';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = requireCourseAccess(request, id);
  if (auth instanceof NextResponse) return auth;

  let members = db.getCourseMembers(id);
  const learnerCount = members.filter(m => m.role === 'LEARNER').length;

  // If instructor or admin requests members and no learners enrolled yet, auto-sync from Brightspace
  if (learnerCount === 0 && (auth.user.role === 'FACULTY' || auth.user.role === 'ADMIN')) {
    try {
      const syncResult = await syncBrightspaceCourseClasslist(id);
      if (syncResult.success && syncResult.count > 0) {
        members = db.getCourseMembers(id);
      }
    } catch {
      // ignore sync errors and fallback to existing members
    }
  }

  return noStoreJson(members);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  // Only Admin or assigned Faculty can add members to a course
  const auth = requireRole(request, ['ADMIN', 'FACULTY']);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await request.json();
    const { userId, role } = body;

    if (!userId || !role) {
      return NextResponse.json({ error: 'userId and role are required' }, { status: 400 });
    }

    const member = db.addCourseMember(id, userId, role);
    return NextResponse.json(member, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to add course member' }, { status: 500 });
  }
}

