import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAuth } from '@/lib/auth';
import { gradeSubmission, computeAggregatedAssignmentScore } from '@/lib/grading';
import { getEffectiveDueDateInfo } from '@/lib/utils';

interface BatchSubmissionItem {
  questionId: string;
  sourceCode: string;
  languageId: number;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: assignmentId } = await params;
  const auth = requireAuth(request);
  if (auth instanceof NextResponse) return auth;

  const { user } = auth;

  try {
    const body = await request.json();
    const { questionId, sourceCode, languageId, submissions, finalize } = body;

    const assignment = db.getAssignmentById(assignmentId);
    if (!assignment) {
      return NextResponse.json({ error: 'Assignment not found' }, { status: 404 });
    }

    // Ensure learner is tracked on this assignment
    const learnerRecord = db.ensureAssignmentLearner(assignmentId, user.id);

    // Check assignment due date (honoring per-learner extended due date if granted)
    const { isPastDue } = getEffectiveDueDateInfo(assignment.dueDate, learnerRecord.extendedDueDate);
    if (isPastDue) {
      return NextResponse.json({ error: 'Assessment is closed: Due date has passed' }, { status: 400 });
    }

    const shouldFinalize = finalize !== false;

    // Multi-question assessment batch submission & finalization
    if (Array.isArray(submissions)) {
      const validItems: BatchSubmissionItem[] = submissions.filter(
        (s): s is BatchSubmissionItem =>
          Boolean(s && s.questionId && s.sourceCode && String(s.sourceCode).trim() && s.languageId)
      );

      const perQuestionResults = [];
      for (const item of validItems) {
        const res = await gradeSubmission(
          assignmentId,
          item.questionId,
          user.id,
          item.sourceCode,
          Number(item.languageId),
          { finalize: false }
        );
        perQuestionResults.push({ questionId: item.questionId, ...res });
      }

      const existingSubs = db.getSubmissionsByAssignmentAndLearner(assignmentId, user.id);
      if (validItems.length === 0 && existingSubs.length === 0) {
        return NextResponse.json(
          { error: 'Please write or save a solution for at least one problem before finishing.' },
          { status: 400 }
        );
      }

      const overallScore = computeAggregatedAssignmentScore(assignmentId, user.id, assignment);
      const overallMaxScore = Number(assignment.maxPoints) || 100;

      if (shouldFinalize) {
        const al = db.ensureAssignmentLearner(assignmentId, user.id);
        if (al) {
          db.updateAssignmentLearner(al.id, {
            status: 'SUBMITTED',
            score: overallScore,
            reviewed: false,
            exported: false,
          });
        }
        const session = db.getProctoringSession(assignmentId, user.id);
        if (session && session.status === 'IN_PROGRESS') {
          db.updateProctoringSessionStatus(session.id, 'COMPLETED');
        }
      }

      const totalPassedTests = perQuestionResults.reduce((s, r) => s + r.passedTests, 0);
      const totalTestCount = perQuestionResults.reduce((s, r) => s + r.totalTests, 0);
      const lastRes = perQuestionResults[perQuestionResults.length - 1];

      return NextResponse.json(
        {
          success: true,
          message: shouldFinalize
            ? 'Assessment submitted and graded locally. Grade pending faculty review.'
            : 'Problem solutions saved and evaluated locally.',
          result: {
            ...(lastRes || {}),
            score: overallScore,
            totalScore: overallScore,
            maxScore: overallMaxScore,
            overallScore,
            overallMaxScore,
            passedTests: totalPassedTests || existingSubs.length,
            totalTests: totalTestCount || existingSubs.length,
            overallStatus: overallScore >= overallMaxScore ? 'Accepted' : lastRes?.overallStatus || 'SUBMITTED',
            questionResults: perQuestionResults,
          },
        },
        { status: 201 }
      );
    }

    // Single problem submission
    if (!questionId || !sourceCode || !String(sourceCode).trim() || !languageId) {
      return NextResponse.json({
        error: 'questionId, valid sourceCode, and languageId are required. Empty code cannot be submitted.'
      }, { status: 400 });
    }

    const gradingResult = await gradeSubmission(
      assignmentId,
      questionId,
      user.id,
      sourceCode,
      Number(languageId),
      { finalize: shouldFinalize }
    );

    if (shouldFinalize) {
      const session = db.getProctoringSession(assignmentId, user.id);
      if (session && session.status === 'IN_PROGRESS') {
        db.updateProctoringSessionStatus(session.id, 'COMPLETED');
      }
    }

    return NextResponse.json({
      success: true,
      message: shouldFinalize
        ? 'Submission evaluated and recorded locally. Grade pending faculty review.'
        : 'Problem solution saved & graded! Continue or finish the assessment.',
      result: gradingResult
    }, { status: 201 });
  } catch (error) {
    console.error('Authoritative submit error:', error);
    return NextResponse.json({
      error: 'Failed to process submission',
      details: error instanceof Error ? error.message : 'Unknown error'
    }, { status: 500 });
  }
}

