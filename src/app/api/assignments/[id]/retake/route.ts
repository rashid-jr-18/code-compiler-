import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAuth } from '@/lib/auth';
import { getEffectiveDueDateInfo, getAttemptSummary } from '@/lib/utils';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: assignmentId } = await params;
  const auth = requireAuth(request);
  if (auth instanceof NextResponse) return auth;

  const { user } = auth;

  try {
    const assignment = db.getAssignmentById(assignmentId);
    if (!assignment) {
      return NextResponse.json({ error: 'Assignment not found' }, { status: 404 });
    }

    if (user.role === 'LEARNER') {
      const isAssigned = assignment.learners?.some(al => al.learnerId === user.id);
      if (!isAssigned) {
        return NextResponse.json({ error: 'Forbidden: You are not assigned to this assessment' }, { status: 403 });
      }
    }

    const learnerRecord = db.ensureAssignmentLearner(assignmentId, user.id);

    const { isPastDue } = getEffectiveDueDateInfo(assignment.dueDate, learnerRecord.extendedDueDate);
    if (isPastDue) {
      return NextResponse.json(
        { error: 'Assessment is closed: Due date has passed' },
        { status: 400 }
      );
    }

    const summary = getAttemptSummary(assignment, learnerRecord);
    const isSubmittedStatus =
      learnerRecord.status === 'SUBMITTED' ||
      learnerRecord.status === 'REVIEWED' ||
      learnerRecord.status === 'EXPORTED';

    // Already in active attempt (ASSIGNED / IN_PROGRESS)
    if (!isSubmittedStatus) {
      return NextResponse.json({
        success: true,
        alreadyActive: true,
        record: learnerRecord,
        attemptSummary: summary
      });
    }

    if (!summary.canReattempt) {
      return NextResponse.json(
        {
          error: `Maximum attempts reached (${summary.attemptsUsed}/${summary.maxAttempts}). Ask your instructor to allow an additional re-attempt.`
        },
        { status: 403 }
      );
    }

    const updated = db.updateAssignmentLearner(learnerRecord.id, {
      status: 'IN_PROGRESS',
      attemptsUsed: summary.attemptsUsed,
      reviewed: false,
      reviewedAt: undefined,
      reviewedBy: undefined,
      exported: false,
      passbackStatus: undefined,
      passbackError: undefined
    });

    return NextResponse.json({
      success: true,
      message: `Starting attempt ${summary.attemptsUsed + 1} of ${summary.maxAttempts}`,
      record: updated || learnerRecord,
      attemptSummary: getAttemptSummary(assignment, updated || learnerRecord)
    });
  } catch (error) {
    console.error('Retake error:', error);
    return NextResponse.json({ error: 'Failed to start re-attempt' }, { status: 500 });
  }
}
