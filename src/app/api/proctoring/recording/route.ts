import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { requireAuth } from '@/lib/auth';
import { db } from '@/lib/db';
import {
  authorizeProctorViewer,
  getRequestIp,
  isSeededDemoAssignment,
  isViewerAllowedForCourse,
  RawSessionEvent,
  resolveSessionIdentity,
  sanitizeSessionId,
  StoredSessionLike,
} from '@/lib/proctor-scope';
import { deleteRecordingFiles, RECORDINGS_DIR } from '@/lib/proctor-storage';
import {
  Assignment,
  PROCTORING_LIFECYCLE_EVENTS,
  PROCTORING_SOFT_ATTENTION_EVENTS,
} from '@/types';

interface RecordingEntry {
  sessionId: string;
  webcamFile?: string;
  screenFile?: string;
  webcamSize: number;
  screenSize: number;
  updatedAt: string;
  learnerId: string;
  learnerName: string;
  learnerEmail?: string;
  assignmentId: string;
  assignmentTitle: string;
  courseId?: string;
  courseTitle?: string;
  startTime: string;
  submissionStatus?: string;
  score?: number;
  maxPoints?: number;
  submittedCode?: string;
  violationLimit: number;
  actionOnLimit?: string;
  proctoringStatus?: string;
  violations: Array<{ type: string; timestamp: string; details?: string }>;
  attentionFlags: Array<{ type: string; timestamp: string; details?: string }>;
}

interface AssessmentLearnerRow {
  learnerId: string;
  learnerName: string;
  learnerEmail?: string;
  status: string;
  score?: number;
  maxPoints?: number;
  violationsCount: number;
  violationLimit: number;
  hasExceeded: boolean;
  videoBytes: number;
  hasScreenVideo: boolean;
  hasWebcamVideo: boolean;
  sessionId?: string;
  submittedAt?: string;
}

interface AssessmentSummary {
  assignmentId: string;
  assignmentTitle: string;
  courseId?: string;
  courseTitle?: string;
  maxPoints?: number;
  dueDate?: string;
  totalAssignedLearners: number;
  attemptedCount: number;
  submittedCount: number;
  recordedSessionsCount: number;
  videoFilesCount: number;
  totalVideoBytes: number;
  learners: AssessmentLearnerRow[];
}

function resolveLearnerUser(learnerId: string) {
  if (!learnerId || learnerId === 'Unknown') return undefined;
  return db.getUserById(learnerId) || db.getUserByLtiSubject(learnerId);
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const formData = await req.formData();
    const sessionIdRaw = String(formData.get('sessionId') || '');
    const kindRaw = String(formData.get('kind') || '');
    const isFirstChunk = String(formData.get('isFirstChunk') || '') === 'true';
    const chunk = formData.get('chunk');

    const sessionId = sanitizeSessionId(sessionIdRaw);
    const kind = kindRaw === 'screen' ? 'screen' : kindRaw === 'webcam' ? 'webcam' : null;

    if (!sessionId || !kind || !(chunk instanceof Blob)) {
      return NextResponse.json(
        { error: 'sessionId, kind (webcam|screen), and chunk are required' },
        { status: 400 }
      );
    }

    fs.mkdirSync(RECORDINGS_DIR, { recursive: true });
    const filePath = path.resolve(RECORDINGS_DIR, `${sessionId}_${kind}.webm`);
    if (!filePath.startsWith(RECORDINGS_DIR + path.sep)) {
      return NextResponse.json({ error: 'Invalid path' }, { status: 403 });
    }

    const buffer = Buffer.from(await chunk.arrayBuffer());
    if (isFirstChunk) {
      fs.writeFileSync(filePath, buffer);
    } else {
      fs.appendFileSync(filePath, buffer);
    }

    return NextResponse.json({ ok: true, size: buffer.length });
  } catch (err) {
    console.error('[Proctoring Recording Upload] Error:', err);
    return NextResponse.json({ error: 'Failed to save recording chunk' }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const viewer = authorizeProctorViewer(req);
  if (viewer instanceof NextResponse) return viewer;

  try {
    // Master Admin can optionally filter by a specific college/client or demo-only courses.
    // Non-Super-Admin callers NEVER control scope via query parameters (OWASP A01).
    const requestedScope =
      viewer.kind === 'SUPER_ADMIN'
        ? req.nextUrl.searchParams.get('clientId')?.trim() || 'ALL'
        : 'SELF';

    const allClients = viewer.kind === 'SUPER_ADMIN' ? db.getProctorClients() : [];
    const assignedCourseIdsAcrossAllClients = new Set<string>();
    for (const c of allClients) {
      for (const cid of c.allowedCourseIds) {
        assignedCourseIdsAcrossAllClients.add(cid);
      }
    }

    const selectedFilterClient =
      viewer.kind === 'SUPER_ADMIN' && requestedScope !== 'ALL' && requestedScope !== 'DEMO_ONLY'
        ? allClients.find((c) => c.id === requestedScope)
        : undefined;
    const filterCourseSet = selectedFilterClient
      ? new Set(selectedFilterClient.allowedCourseIds)
      : null;

    const isCourseVisible = (courseId?: string): boolean => {
      if (!isViewerAllowedForCourse(viewer, courseId)) {
        return false;
      }
      if (viewer.kind === 'SUPER_ADMIN') {
        if (requestedScope === 'DEMO_ONLY') {
          return !courseId || !assignedCourseIdsAcrossAllClients.has(courseId);
        }
        if (filterCourseSet) {
          return Boolean(courseId && filterCourseSet.has(courseId));
        }
      }
      return true;
    };

    const files = fs.existsSync(RECORDINGS_DIR)
      ? fs.readdirSync(RECORDINGS_DIR).filter((f) => f.endsWith('.webm'))
      : [];
    const sessionMap = new Map<string, RecordingEntry>();

    const enrichSession = (
      sessionId: string,
      fallbackTime: string,
      session?: StoredSessionLike
    ): RecordingEntry | null => {
      const resolved = resolveSessionIdentity(sessionId);
      const resolvedAssignmentId = session?.assignmentId || resolved.assignmentId;
      const resolvedLearnerId = session?.learnerId || resolved.learnerId;
      const assignment =
        resolvedAssignmentId !== 'Unknown'
          ? db.getAssignmentById(resolvedAssignmentId)
          : resolved.assignment;
      const courseId = assignment?.courseId || resolved.courseId;

      if (!isCourseVisible(courseId)) {
        return null;
      }

      const course = courseId ? db.getCourseById(courseId) : resolved.course;
      const learner = resolveLearnerUser(resolvedLearnerId);

      const learnerIdsToMatch = new Set<string>([resolvedLearnerId]);
      if (learner?.id) learnerIdsToMatch.add(learner.id);
      if (learner?.ltiSubject) learnerIdsToMatch.add(learner.ltiSubject);

      const learnerRecord = assignment?.learners?.find((l) => learnerIdsToMatch.has(l.learnerId));
      const latestSub = Array.from(db.submissions.values())
        .filter(
          (s) => s.assignmentId === resolvedAssignmentId && learnerIdsToMatch.has(s.learnerId)
        )
        .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime())[0];

      const rawEvents: RawSessionEvent[] = Array.isArray(session?.events)
        ? session.events
        : Array.isArray(session?.violations)
        ? session.violations
        : [];

      const filteredEvents = rawEvents
        .filter((ev) => {
          const evType = ev.eventType || ev.type || '';
          return Boolean(evType) && !PROCTORING_LIFECYCLE_EVENTS.has(evType);
        })
        .map((ev) => ({
          type: ev.eventType || ev.type || 'VIOLATION',
          timestamp: ev.timestamp || ev.createdAt || fallbackTime,
          details: ev.notes || ev.details || ev.severity,
        }));

      const violations = filteredEvents.filter(
        (ev) => !PROCTORING_SOFT_ATTENTION_EVENTS.has(ev.type)
      );
      const attentionFlags = filteredEvents.filter(
        (ev) => PROCTORING_SOFT_ATTENTION_EVENTS.has(ev.type)
      );

      return {
        sessionId,
        webcamSize: 0,
        screenSize: 0,
        updatedAt: fallbackTime,
        learnerId: learner?.id || resolvedLearnerId,
        learnerName: learner?.name || learnerRecord?.learner?.name || resolvedLearnerId,
        learnerEmail: learner?.email || learnerRecord?.learner?.email,
        assignmentId: resolvedAssignmentId,
        assignmentTitle: assignment?.title || resolvedAssignmentId,
        courseId,
        courseTitle: course?.title,
        startTime: session?.startedAt || session?.startTime || fallbackTime,
        submissionStatus: learnerRecord?.status || (latestSub ? 'SUBMITTED' : session?.status),
        score: learnerRecord?.score ?? latestSub?.score,
        maxPoints: assignment?.maxPoints,
        submittedCode: latestSub?.code,
        violationLimit: assignment?.proctoringConfig?.violationLimit || 3,
        actionOnLimit: assignment?.proctoringConfig?.actionOnLimit || 'FLAG_REVIEW',
        proctoringStatus: session?.status,
        violations,
        attentionFlags,
      };
    };

    for (const file of files) {
      const match = file.match(/^(.+)_(webcam|screen)\.webm$/);
      if (!match) continue;
      const [, sessionId, kind] = match;
      const fullPath = path.resolve(RECORDINGS_DIR, file);
      if (!fullPath.startsWith(RECORDINGS_DIR + path.sep)) continue;
      const stat = fs.statSync(fullPath);

      const identity = resolveSessionIdentity(sessionId);
      const existing =
        sessionMap.get(sessionId) ||
        enrichSession(sessionId, stat.mtime.toISOString(), identity.matchedSession);

      if (!existing) {
        continue;
      }

      if (kind === 'webcam') {
        existing.webcamFile = file;
        existing.webcamSize = stat.size;
      } else {
        existing.screenFile = file;
        existing.screenSize = stat.size;
      }
      if (stat.mtime.toISOString() > existing.updatedAt) {
        existing.updatedAt = stat.mtime.toISOString();
      }
      sessionMap.set(sessionId, existing);
    }

    // Include proctoring sessions from DB for authorized courses even if video chunks were cleared
    for (const [sid, sess] of db.proctoringSessions.entries()) {
      const sTyped: StoredSessionLike = sess;
      const mappedId = `proc_${sTyped.assignmentId}_${sTyped.learnerId}`.replace(/[^a-zA-Z0-9_-]/g, '_');
      if (!sessionMap.has(mappedId) && !sessionMap.has(sid)) {
        const enriched = enrichSession(mappedId, sTyped.startedAt || new Date().toISOString(), sTyped);
        if (enriched) {
          sessionMap.set(mappedId, enriched);
        }
      }
    }

    const recordings = Array.from(sessionMap.values()).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );

    const assignmentIds = new Set<string>();
    for (const rec of recordings) {
      assignmentIds.add(rec.assignmentId);
    }
    const resolveAssignmentCourseId = (asg?: Assignment): string | undefined => {
      if (!asg) return undefined;
      if (asg.courseId) return asg.courseId;
      return asg.containerId ? db.containers.get(asg.containerId)?.courseId : undefined;
    };

    for (const asg of db.assignments.values()) {
      const resolvedCourseId = resolveAssignmentCourseId(asg);
      if (!isCourseVisible(resolvedCourseId)) continue;
      // Hide built-in sample CS101/CS202 demo seeds unless they actually have recordings/sessions,
      // while always showing all real course assessments (including those with 0 attempts so far).
      if (!assignmentIds.has(asg.id) && isSeededDemoAssignment(asg.id, resolvedCourseId)) {
        continue;
      }
      assignmentIds.add(asg.id);
    }

    const assessments: AssessmentSummary[] = [];
    let totalServerVideoBytes = 0;
    let totalServerVideoFiles = 0;

    for (const asgId of assignmentIds) {
      const asg: Assignment | undefined = asgId !== 'Unknown' ? db.getAssignmentById(asgId) : undefined;
      const effectiveCourseId = resolveAssignmentCourseId(asg) || recordings.find((r) => r.assignmentId === asgId)?.courseId;
      if (!isCourseVisible(effectiveCourseId)) continue;

      const course = effectiveCourseId ? db.getCourseById(effectiveCourseId) : undefined;
      const asgRecordings = recordings.filter((r) => r.assignmentId === asgId);
      const limit = asg?.proctoringConfig?.violationLimit || asgRecordings[0]?.violationLimit || 3;

      const learnerRowsMap = new Map<string, AssessmentLearnerRow>();

      for (const al of asg?.learners || []) {
        const user = resolveLearnerUser(al.learnerId);
        const latestSub = Array.from(db.submissions.values())
          .filter((s) => s.assignmentId === asgId && s.learnerId === al.learnerId)
          .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime())[0];

        if (al.status === 'ASSIGNED' && !latestSub) continue;

        learnerRowsMap.set(al.learnerId, {
          learnerId: al.learnerId,
          learnerName: user?.name || al.learner?.name || al.learnerId,
          learnerEmail: user?.email || al.learner?.email,
          status: al.status,
          score: al.score ?? latestSub?.score,
          maxPoints: asg?.maxPoints,
          violationsCount: 0,
          violationLimit: limit,
          hasExceeded: false,
          videoBytes: 0,
          hasScreenVideo: false,
          hasWebcamVideo: false,
          submittedAt: latestSub?.submittedAt ? String(latestSub.submittedAt) : undefined,
        });
      }

      // Also include any direct submissions whose learner record was missing or still ASSIGNED
      for (const sub of db.submissions.values()) {
        if (sub.assignmentId !== asgId || learnerRowsMap.has(sub.learnerId)) continue;
        const user = resolveLearnerUser(sub.learnerId);
        learnerRowsMap.set(sub.learnerId, {
          learnerId: sub.learnerId,
          learnerName: user?.name || sub.learnerId,
          learnerEmail: user?.email,
          status: 'SUBMITTED',
          score: sub.score,
          maxPoints: asg?.maxPoints,
          violationsCount: 0,
          violationLimit: limit,
          hasExceeded: false,
          videoBytes: 0,
          hasScreenVideo: false,
          hasWebcamVideo: false,
          submittedAt: String(sub.submittedAt),
        });
      }

      for (const rec of asgRecordings) {
        const existingRow = learnerRowsMap.get(rec.learnerId);
        const videoBytes = rec.screenSize + rec.webcamSize;
        const vCount = rec.violations.length;
        const rLimit = rec.violationLimit || limit;
        const hasExceeded = vCount >= rLimit;

        if (existingRow) {
          existingRow.violationsCount = vCount;
          existingRow.violationLimit = rLimit;
          existingRow.hasExceeded = hasExceeded;
          existingRow.videoBytes = videoBytes;
          existingRow.hasScreenVideo = Boolean(rec.screenFile);
          existingRow.hasWebcamVideo = Boolean(rec.webcamFile);
          existingRow.sessionId = rec.sessionId;
          if (existingRow.score === undefined && rec.score !== undefined) {
            existingRow.score = rec.score;
          }
          if (!existingRow.submittedAt) {
            existingRow.submittedAt = rec.updatedAt;
          }
        } else {
          learnerRowsMap.set(rec.learnerId, {
            learnerId: rec.learnerId,
            learnerName: rec.learnerName,
            learnerEmail: rec.learnerEmail,
            status: rec.submissionStatus || 'IN_PROGRESS',
            score: rec.score,
            maxPoints: rec.maxPoints ?? asg?.maxPoints,
            violationsCount: vCount,
            violationLimit: rLimit,
            hasExceeded,
            videoBytes,
            hasScreenVideo: Boolean(rec.screenFile),
            hasWebcamVideo: Boolean(rec.webcamFile),
            sessionId: rec.sessionId,
            submittedAt: rec.updatedAt,
          });
        }
      }

      const learners = Array.from(learnerRowsMap.values()).sort((a, b) => {
        const scoreDiff = (b.score ?? -1) - (a.score ?? -1);
        if (scoreDiff !== 0) return scoreDiff;
        return a.learnerName.localeCompare(b.learnerName);
      });

      const videoFilesCount = asgRecordings.reduce(
        (acc, r) => acc + (r.screenFile ? 1 : 0) + (r.webcamFile ? 1 : 0),
        0
      );
      const totalVideoBytes = asgRecordings.reduce(
        (acc, r) => acc + r.screenSize + r.webcamSize,
        0
      );
      totalServerVideoBytes += totalVideoBytes;
      totalServerVideoFiles += videoFilesCount;

      const submittedCount = learners.filter((l) =>
        ['SUBMITTED', 'REVIEWED', 'EXPORTED'].includes(l.status)
      ).length;

      assessments.push({
        assignmentId: asgId,
        assignmentTitle: asg?.title || asgRecordings[0]?.assignmentTitle || asgId,
        courseId: effectiveCourseId,
        courseTitle: course?.title || asgRecordings[0]?.courseTitle,
        maxPoints: asg?.maxPoints,
        dueDate: asg?.dueDate ? String(asg.dueDate) : undefined,
        totalAssignedLearners: asg?.learners?.length || learners.length,
        attemptedCount: learners.length,
        submittedCount,
        recordedSessionsCount: asgRecordings.length,
        videoFilesCount,
        totalVideoBytes,
        learners,
      });
    }

    assessments.sort((a, b) => {
      if (b.totalVideoBytes !== a.totalVideoBytes) return b.totalVideoBytes - a.totalVideoBytes;
      if (b.attemptedCount !== a.attemptedCount) return b.attemptedCount - a.attemptedCount;
      return a.assignmentTitle.localeCompare(b.assignmentTitle);
    });

    const assignedCourses = !viewer.unrestricted
      ? Array.from(viewer.allowedCourseIds)
          .map((cid) => db.getCourseById(cid))
          .filter(Boolean)
          .map((c) => ({ id: c!.id, title: c!.title, code: c!.code }))
      : undefined;

    const filterClients =
      viewer.kind === 'SUPER_ADMIN'
        ? allClients.map((c) => ({
            id: c.id,
            organizationName: c.organizationName,
            isActive: c.isActive,
            courseCount: c.allowedCourseIds.length,
          }))
        : undefined;

    return NextResponse.json(
      {
        recordings,
        assessments,
        storageStats: {
          totalFiles: totalServerVideoFiles,
          totalBytes: totalServerVideoBytes,
        },
        viewer: {
          role: viewer.kind,
          username: viewer.actor,
          organizationName: viewer.organizationName,
          clientId: viewer.clientId,
          canDelete: viewer.canDelete,
          canManageClients: viewer.canManageClients,
          assignedCourses,
          filterClients,
          activeScope: requestedScope,
        },
      },
      { headers: { 'Cache-Control': 'no-store, private' } }
    );
  } catch (err) {
    console.error('[Proctoring Recordings List] Error:', err);
    return NextResponse.json({ error: 'Failed to list recordings' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const viewer = authorizeProctorViewer(req);
  if (viewer instanceof NextResponse) return viewer;

  const ip = getRequestIp(req);

  // OWASP A01: Strictly Master Admin only — Read-Only clients & faculty can NEVER delete server videos
  if (!viewer.canDelete || viewer.kind !== 'SUPER_ADMIN') {
    db.recordProctorAudit({
      actor: viewer.actor,
      actorRole: viewer.kind === 'CLIENT_PROCTOR' ? 'CLIENT_PROCTOR' : 'FACULTY',
      clientId: viewer.clientId,
      action: 'UNAUTHORIZED_ACCESS',
      details: `${viewer.organizationName} attempted to delete recordings without permission`,
      ip,
    });
    return NextResponse.json(
      { error: 'Forbidden: Read-only account — only Master Admin can delete server videos.' },
      { status: 403, headers: { 'Cache-Control': 'no-store, private' } }
    );
  }

  try {
    const body = await req.json().catch(() => ({}));
    const mode = String(body.mode || 'session');
    const sessionId = body.sessionId ? sanitizeSessionId(String(body.sessionId)) : '';
    const assignmentId = body.assignmentId ? String(body.assignmentId) : '';
    const kind = body.kind === 'screen' || body.kind === 'webcam' ? body.kind : 'all';

    if (mode === 'purge_assignment') {
      if (!assignmentId) {
        return NextResponse.json({ error: 'assignmentId is required' }, { status: 400 });
      }
      const existingAsg = db.getAssignmentById(assignmentId);
      const result = db.purgeAssignmentAndFiles(assignmentId);
      db.recordProctorAudit({
        actor: viewer.actor,
        actorRole: 'SUPER_ADMIN',
        action: 'ASSIGNMENT_DELETED',
        details: `Deleted assessment "${existingAsg?.title || assignmentId}" (${assignmentId}) and removed ${result.deletedFiles} proctoring file(s) (${result.freedBytes} bytes freed)`,
        ip,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    if (!fs.existsSync(RECORDINGS_DIR)) {
      return NextResponse.json({ ok: true, deletedFiles: 0, freedBytes: 0 });
    }

    if (mode === 'session' || mode === 'file') {
      if (!sessionId) {
        return NextResponse.json({ error: 'sessionId is required' }, { status: 400 });
      }
      const targets =
        kind === 'all'
          ? [`${sessionId}_screen.webm`, `${sessionId}_webcam.webm`]
          : [`${sessionId}_${kind}.webm`];
      const result = deleteRecordingFiles(targets);
      db.recordProctorAudit({
        actor: viewer.actor,
        actorRole: 'SUPER_ADMIN',
        action: 'VIDEOS_DELETED',
        details: `Deleted ${result.deletedFiles} file(s) for session ${sessionId} (${result.freedBytes} bytes freed)`,
        ip,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    const allFiles = fs.readdirSync(RECORDINGS_DIR).filter((f) => f.endsWith('.webm'));

    if (mode === 'assignment') {
      if (!assignmentId) {
        return NextResponse.json({ error: 'assignmentId is required' }, { status: 400 });
      }
      const targets = allFiles.filter((file) => {
        const match = file.match(/^(.+)_(webcam|screen)\.webm$/);
        if (!match) return false;
        return resolveSessionIdentity(match[1]).assignmentId === assignmentId;
      });
      const result = deleteRecordingFiles(targets);
      db.recordProctorAudit({
        actor: viewer.actor,
        actorRole: 'SUPER_ADMIN',
        action: 'VIDEOS_DELETED',
        details: `Deleted ${result.deletedFiles} file(s) for assessment ${assignmentId} (${result.freedBytes} bytes freed)`,
        ip,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    if (mode === 'all') {
      const result = deleteRecordingFiles(allFiles);
      db.recordProctorAudit({
        actor: viewer.actor,
        actorRole: 'SUPER_ADMIN',
        action: 'VIDEOS_DELETED',
        details: `Cleared all ${result.deletedFiles} server video file(s) (${result.freedBytes} bytes freed)`,
        ip,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    return NextResponse.json({ error: 'Invalid delete mode' }, { status: 400 });
  } catch (err) {
    console.error('[Proctoring Recording Delete] Error:', err);
    return NextResponse.json({ error: 'Failed to delete recording(s)' }, { status: 500 });
  }
}
