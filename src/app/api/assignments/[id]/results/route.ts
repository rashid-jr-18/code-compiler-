import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireRole } from '@/lib/auth';
import { noStoreJson } from '@/lib/no-store';
import type { AssignmentLearner } from '@/types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: assignmentId } = await params;
  // Faculty or Admin only
  const auth = requireRole(request, ['FACULTY', 'ADMIN']);
  if (auth instanceof NextResponse) return auth;

  const assignment = db.getAssignmentById(assignmentId);
  if (!assignment) {
    return NextResponse.json({ error: 'Assignment not found' }, { status: 404 });
  }

  // Ensure all course learners are enrolled in this assignment
  const courseMembers = db.getCourseMembers(assignment.courseId);
  for (const cm of courseMembers) {
    if (cm.role === 'LEARNER') {
      db.ensureAssignmentLearner(assignmentId, cm.userId);
    }
  }

  const learners = db.getAssignmentLearners(assignmentId);

  // Attach latest submission data & proctoring session for each learner
  const results = learners.map(al => {
    const submissions = db.getSubmissionsByAssignmentAndLearner(assignmentId, al.learnerId);
    const latestSubmission = submissions.length > 0 ? submissions[submissions.length - 1] : null;
    const proctoringSession = db.getProctoringSession(assignmentId, al.learnerId) || null;

    return {
      ...al,
      latestSubmission,
      proctoringSession
    };
  });

  return noStoreJson({
    assignment: {
      id: assignment.id,
      title: assignment.title,
      maxPoints: assignment.maxPoints,
      maxAttempts: assignment.maxAttempts ?? 1,
      courseId: assignment.courseId,
      dueDate: assignment.dueDate,
      lineItemUrl: assignment.lineItemUrl
    },
    results
  });
}

// Action to toggle reviewed status, review all, reset attempt, or extend due date for specific learners
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: assignmentId } = await params;
  const auth = requireRole(request, ['FACULTY', 'ADMIN']);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await request.json();
    const { action, assignmentLearnerId, reviewed, learnerId } = body;

    // 1. Reset Attempt for student
    if (action === 'RESET_ATTEMPT') {
      const targetLearnerId = learnerId || (assignmentLearnerId ? db.assignmentLearners.get(assignmentLearnerId)?.learnerId : null);
      if (!targetLearnerId) {
        return NextResponse.json({ error: 'learnerId or valid assignmentLearnerId is required' }, { status: 400 });
      }

      db.resetAssignmentAttempt(assignmentId, targetLearnerId);
      return NextResponse.json({
        success: true,
        message: 'Student attempt has been successfully reset. The learner can now retake the assessment.'
      });
    }

    // 1b. Extend (or clear) Due Date for one or multiple specific learners
    if (action === 'EXTEND_DUE_DATE') {
      const assignment = db.getAssignmentById(assignmentId);
      if (!assignment) {
        return NextResponse.json({ error: 'Assignment not found' }, { status: 404 });
      }

      const targetAlIds: string[] = Array.isArray(body.assignmentLearnerIds)
        ? body.assignmentLearnerIds.filter((x: unknown): x is string => typeof x === 'string' && x.length > 0)
        : (assignmentLearnerId ? [assignmentLearnerId] : []);

      const targetLearnerIds: string[] = Array.isArray(body.learnerIds)
        ? body.learnerIds.filter((x: unknown): x is string => typeof x === 'string' && x.length > 0)
        : (learnerId ? [learnerId] : []);

      if (targetAlIds.length === 0 && targetLearnerIds.length === 0) {
        return NextResponse.json({ error: 'Select at least one learner to update due date' }, { status: 400 });
      }

      const clearExtension = Boolean(body.clearExtension);
      let normalizedExtendedIso: string | undefined;

      if (!clearExtension) {
        if (!body.extendedDueDate) {
          return NextResponse.json({ error: 'extendedDueDate is required' }, { status: 400 });
        }
        const parsed = new Date(body.extendedDueDate);
        if (Number.isNaN(parsed.getTime())) {
          return NextResponse.json({ error: 'Invalid extendedDueDate format' }, { status: 400 });
        }
        const globalDueMs = new Date(assignment.dueDate).getTime();
        if (!Number.isNaN(globalDueMs) && parsed.getTime() <= globalDueMs) {
          return NextResponse.json(
            { error: 'Extended due date must be later than the assessment global due date' },
            { status: 400 }
          );
        }
        normalizedExtendedIso = parsed.toISOString();
      }

      const resolvedIds = new Set<string>(targetAlIds);
      for (const lid of targetLearnerIds) {
        const rec = db.ensureAssignmentLearner(assignmentId, lid);
        resolvedIds.add(rec.id);
      }

      const updatedRecords: AssignmentLearner[] = [];
      for (const alId of resolvedIds) {
        const existing = db.assignmentLearners.get(alId);
        if (!existing || existing.assignmentId !== assignmentId) continue;

        const updated = db.updateAssignmentLearner(alId, {
          extendedDueDate: clearExtension ? undefined : normalizedExtendedIso,
          dueDateExtendedBy: clearExtension ? undefined : auth.user.id,
          dueDateExtendedAt: clearExtension ? undefined : new Date().toISOString()
        });
        if (updated) updatedRecords.push(updated);
      }

      if (updatedRecords.length === 0) {
        return NextResponse.json({ error: 'No matching learner records found for this assessment' }, { status: 404 });
      }

      return NextResponse.json({
        success: true,
        count: updatedRecords.length,
        extendedDueDate: normalizedExtendedIso ?? null,
        message: clearExtension
          ? `Removed due date extension for ${updatedRecords.length} student(s).`
          : `Extended due date for ${updatedRecords.length} student(s).`,
        records: updatedRecords
      });
    }

    // 2. Mark All Submitted as Reviewed
    if (action === 'REVIEW_ALL' || body.reviewAll) {
      const learners = db.getAssignmentLearners(assignmentId);
      let markedCount = 0;
      for (const al of learners) {
        if ((al.status === 'SUBMITTED' || !al.reviewed) && al.status !== 'ASSIGNED') {
          db.updateAssignmentLearner(al.id, {
            reviewed: true,
            reviewedAt: new Date().toISOString(),
            reviewedBy: auth.user.id,
            status: 'REVIEWED'
          });
          markedCount++;
        }
      }

      return NextResponse.json({
        success: true,
        count: markedCount,
        message: `Successfully marked ${markedCount} submissions as reviewed.`
      });
    }

    // 3. Single record review toggle
    if (!assignmentLearnerId) {
      return NextResponse.json({ error: 'assignmentLearnerId is required' }, { status: 400 });
    }

    const updated = db.updateAssignmentLearner(assignmentLearnerId, {
      reviewed: Boolean(reviewed),
      reviewedAt: reviewed ? new Date().toISOString() : undefined,
      reviewedBy: reviewed ? auth.user.id : undefined,
      status: reviewed ? 'REVIEWED' : 'SUBMITTED'
    });

    if (!updated) {
      return NextResponse.json({ error: 'Assignment learner record not found' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      message: `Result ${reviewed ? 'marked as reviewed' : 'unmarked'}`,
      record: updated
    });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to update review status' }, { status: 500 });
  }
}

