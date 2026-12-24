import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAuth, requireRole } from '@/lib/auth';
import { createBrightspaceTopic } from '@/lib/brightspaceContent';
import { noStoreJson } from '@/lib/no-store';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: NextRequest) {
  const auth = requireAuth(request);
  if (auth instanceof NextResponse) return auth;

  const containerId = request.nextUrl.searchParams.get('containerId');
  const courseId = request.nextUrl.searchParams.get('courseId');

  if (!containerId && !courseId) {
    return NextResponse.json({ error: 'Either containerId or courseId query parameter is required' }, { status: 400 });
  }

  const { user } = auth;
  const assignments = containerId
    ? db.getAssignmentsByContainer(containerId)
    : db.getAssignmentsByCourse(courseId!);

  // If user is Admin or Faculty: return assessments for this container/course directly
  if (user.role === 'ADMIN' || user.role === 'FACULTY') {
    return noStoreJson(assignments);
  }

  // If user is a Learner: STRICT CONTAINER ISOLATION
  // Return ONLY assessments belonging strictly to this container. Never leak other containers' assessments.
  const learnerAssignments = assignments.map(a => {
    let myRecord = a.learners?.find(al => al.learnerId === user.id);
    if (!myRecord) {
      myRecord = db.ensureAssignmentLearner(a.id, user.id);
    }
    return {
      ...a,
      myStatus: myRecord?.status || 'ASSIGNED',
      myScore: myRecord?.score || 0,
      myReviewed: myRecord?.reviewed || false,
      // Strip other learners from payload for learner privacy
      learners: [myRecord]
    };
  });

  return noStoreJson(learnerAssignments);
}

export async function POST(request: NextRequest) {
  // Only Faculty or Admin can create assignments
  const auth = requireRole(request, ['FACULTY', 'ADMIN']);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await request.json();
    const {
      containerId,
      courseId,
      title,
      instructions,
      maxPoints,
      requiredQuestionsCount,
      maxAttempts,
      startDate,
      dueDate,
      durationMinutes,
      questions,
      learnerIds,
      proctoringConfig
    } = body;

    if (!courseId || !title?.trim() || !instructions?.trim() || !dueDate) {
      return NextResponse.json({ error: 'Missing required assignment fields' }, { status: 400 });
    }

    if (!questions || !Array.isArray(questions) || questions.length === 0) {
      return NextResponse.json({ error: 'At least one problem must be selected' }, { status: 400 });
    }

    // Resolve enrolled learners in the course
    const courseMembers = db.getCourseMembers(courseId);
    const enrolledCourseLearners = courseMembers
      .filter(cm => cm.role === 'LEARNER')
      .map(cm => cm.userId);

    let validLearners: string[] = [];
    if (learnerIds && Array.isArray(learnerIds) && learnerIds.length > 0) {
      validLearners = learnerIds.filter(lid => enrolledCourseLearners.includes(lid));
    } else {
      // Assign currently enrolled real course learners (never inject demo placeholder students)
      validLearners = enrolledCourseLearners;
    }

    const parsedReqCount = Number(requiredQuestionsCount);
    const cleanRequiredQuestionsCount =
      Number.isFinite(parsedReqCount) && parsedReqCount >= 1 && parsedReqCount < questions.length
        ? Math.floor(parsedReqCount)
        : undefined;

    const parsedMaxAttempts = Number(maxAttempts);
    const cleanMaxAttempts =
      Number.isFinite(parsedMaxAttempts) && parsedMaxAttempts >= 1
        ? Math.min(50, Math.floor(parsedMaxAttempts))
        : 1;

    const assignment = db.createAssignment(
      {
        containerId: containerId?.trim() || undefined,
        courseId,
        title: title.trim(),
        instructions: instructions.trim(),
        maxPoints: Number(maxPoints) > 0 ? Number(maxPoints) : 100,
        requiredQuestionsCount: cleanRequiredQuestionsCount,
        maxAttempts: cleanMaxAttempts,
        startDate: startDate ? new Date(startDate).toISOString() : undefined,
        dueDate: new Date(dueDate).toISOString(),
        durationMinutes: durationMinutes && Number(durationMinutes) > 0 ? Number(durationMinutes) : undefined,
        createdBy: auth.user.id,
        status: 'PUBLISHED',
        proctoringConfig: proctoringConfig || undefined,
        questions: questions.map((q: { questionId: string; points: number; allowedLanguages?: number[] }, idx: number) => ({
          id: '',
          assignmentId: '',
          questionId: q.questionId,
          points: Number(q.points) || 10,
          order: idx + 1,
          allowedLanguages: Array.isArray(q.allowedLanguages) && q.allowedLanguages.length > 0 ? q.allowedLanguages : undefined
        }))
      },
      validLearners
    );

    // Automatically create a topic/quicklink and Dropbox folder in Brightspace
    const topicResult = await createBrightspaceTopic({
      courseId,
      assignmentId: assignment.id,
      assignmentTitle: assignment.title,
      instructions: assignment.instructions,
      maxPoints: assignment.maxPoints,
      startDate: assignment.startDate ? String(assignment.startDate) : undefined,
      dueDate: String(assignment.dueDate)
    }).catch(err => {
      console.warn('[Create Assignment] Brightspace topic error:', err);
      return null;
    });

    return noStoreJson({
      ...assignment,
      quicklinkUrl: topicResult?.quicklinkUrl,
      brightspaceTopicCreated: topicResult?.success || false,
      brightspaceTopicId: topicResult?.topicId || null,
      brightspaceError: topicResult?.error || null
    }, { status: 201 });
  } catch (error) {
    console.error('Create assignment error:', error);
    return NextResponse.json({ error: 'Failed to create assignment' }, { status: 500 });
  }
}

