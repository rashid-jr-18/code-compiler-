import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { requireAuth, getAuthenticatedUser } from '@/lib/auth';
import { verifyProctorToken } from '@/lib/proctor-auth';
import { db } from '@/lib/db';
import {
  Assignment,
  ProctoringEvent,
  ProctoringSession,
  PROCTORING_LIFECYCLE_EVENTS,
  PROCTORING_SOFT_ATTENTION_EVENTS,
} from '@/types';

const RECORDINGS_DIR = path.resolve(process.cwd(), 'data', 'proctoring', 'recordings');

interface RawSessionEvent {
  eventType?: string;
  type?: string;
  timestamp?: string;
  createdAt?: string;
  notes?: string;
  details?: string;
  severity?: string;
}

type StoredSessionLike = Partial<ProctoringSession> & {
  startTime?: string;
  violations?: RawSessionEvent[];
  events?: Array<ProctoringEvent | RawSessionEvent>;
};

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

function authorizeInstructor(req: NextRequest): NextResponse | null {
  const portalUser = verifyProctorToken(req);
  if (portalUser) return null;

  const user = getAuthenticatedUser(req);
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }
  if (user.role !== 'FACULTY' && user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden: Instructor access required' }, { status: 403 });
  }
  return null;
}

function sanitizeSessionId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '');
}

function resolveSessionIdentity(sessionId: string): {
  matchedSession?: StoredSessionLike;
  assignmentId: string;
  learnerId: string;
} {
  const matchedSession: StoredSessionLike | undefined =
    db.proctoringSessions.get(sessionId) ||
    Array.from(db.proctoringSessions.values()).find(
      (s) =>
        `proc_${s.assignmentId}_${s.learnerId}`.replace(/[^a-zA-Z0-9_-]/g, '_') === sessionId
    );

  if (matchedSession) {
    return {
      matchedSession,
      assignmentId: matchedSession.assignmentId || 'Unknown',
      learnerId: matchedSession.learnerId || 'Unknown',
    };
  }

  // Match longest known assignment ID prefix in case assignmentId contains extra underscores
  const knownAssignments = Array.from(db.assignments.keys()).sort((a, b) => b.length - a.length);
  for (const asgId of knownAssignments) {
    const safePrefix = `proc_${asgId}_`.replace(/[^a-zA-Z0-9_-]/g, '_');
    if (sessionId.startsWith(safePrefix)) {
      return {
        assignmentId: asgId,
        learnerId: sessionId.slice(safePrefix.length) || 'Unknown',
      };
    }
  }

  const fallbackParts = sessionId.match(/^proc_(asg_[^_]+_[^_]+)_(.+)$/);
  return {
    assignmentId: fallbackParts?.[1] || 'Unknown',
    learnerId: fallbackParts?.[2] || 'Unknown',
  };
}

function resolveLearnerUser(learnerId: string) {
  if (!learnerId || learnerId === 'Unknown') return undefined;
  return db.getUserById(learnerId) || db.getUserByLtiSubject(learnerId);
}

function deleteRecordingFiles(filenames: string[]): { deletedFiles: number; freedBytes: number } {
  let deletedFiles = 0;
  let freedBytes = 0;

  for (const filename of filenames) {
    if (!/^[a-zA-Z0-9_-]+\.webm$/.test(filename)) continue;
    const fullPath = path.resolve(RECORDINGS_DIR, filename);
    if (!fullPath.startsWith(RECORDINGS_DIR + path.sep) || !fs.existsSync(fullPath)) continue;
    freedBytes += fs.statSync(fullPath).size;
    fs.unlinkSync(fullPath);
    deletedFiles++;
  }

  return { deletedFiles, freedBytes };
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
  const authError = authorizeInstructor(req);
  if (authError) return authError;

  try {
    const files = fs.existsSync(RECORDINGS_DIR)
      ? fs.readdirSync(RECORDINGS_DIR).filter((f) => f.endsWith('.webm'))
      : [];
    const sessionMap = new Map<string, RecordingEntry>();

    const enrichSession = (
      sessionId: string,
      fallbackTime: string,
      session?: StoredSessionLike
    ): RecordingEntry => {
      const resolved = resolveSessionIdentity(sessionId);
      const resolvedAssignmentId = session?.assignmentId || resolved.assignmentId;
      const resolvedLearnerId = session?.learnerId || resolved.learnerId;
      const learner = resolveLearnerUser(resolvedLearnerId);
      const assignment =
        resolvedAssignmentId !== 'Unknown' ? db.getAssignmentById(resolvedAssignmentId) : undefined;
      const course = assignment?.courseId ? db.getCourseById(assignment.courseId) : undefined;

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
      const fullPath = path.join(RECORDINGS_DIR, file);
      const stat = fs.statSync(fullPath);

      const identity = resolveSessionIdentity(sessionId);
      const existing =
        sessionMap.get(sessionId) ||
        enrichSession(sessionId, stat.mtime.toISOString(), identity.matchedSession);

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

    // Include proctoring sessions from DB even if video chunks weren't saved or were cleared from disk
    for (const [sid, sess] of db.proctoringSessions.entries()) {
      const sTyped: StoredSessionLike = sess;
      const mappedId = `proc_${sTyped.assignmentId}_${sTyped.learnerId}`.replace(/[^a-zA-Z0-9_-]/g, '_');
      if (!sessionMap.has(mappedId) && !sessionMap.has(sid)) {
        sessionMap.set(mappedId, enrichSession(mappedId, sTyped.startedAt || new Date().toISOString(), sTyped));
      }
    }

    const recordings = Array.from(sessionMap.values()).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );

    // Build per-assessment summary (how many learners wrote, scores, and video storage size)
    const assignmentIds = new Set<string>();
    for (const rec of recordings) {
      assignmentIds.add(rec.assignmentId);
    }
    for (const asg of db.assignments.values()) {
      const populated = db.getAssignmentById(asg.id);
      const hasActivity = populated?.learners?.some((l) => l.status !== 'ASSIGNED');
      if (hasActivity) {
        assignmentIds.add(asg.id);
      }
    }

    const assessments: AssessmentSummary[] = [];
    let totalServerVideoBytes = 0;
    let totalServerVideoFiles = 0;

    for (const asgId of assignmentIds) {
      const asg: Assignment | undefined = asgId !== 'Unknown' ? db.getAssignmentById(asgId) : undefined;
      const course = asg?.courseId ? db.getCourseById(asg.courseId) : undefined;
      const asgRecordings = recordings.filter((r) => r.assignmentId === asgId);
      const limit = asg?.proctoringConfig?.violationLimit || asgRecordings[0]?.violationLimit || 3;

      const learnerRowsMap = new Map<string, AssessmentLearnerRow>();

      // Add learners from assignment roster who wrote / started / submitted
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

      // Merge recorded proctoring sessions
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
      return b.attemptedCount - a.attemptedCount;
    });

    return NextResponse.json({
      recordings,
      assessments,
      storageStats: {
        totalFiles: totalServerVideoFiles,
        totalBytes: totalServerVideoBytes,
      },
    });
  } catch (err) {
    console.error('[Proctoring Recordings List] Error:', err);
    return NextResponse.json({ error: 'Failed to list recordings' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const authError = authorizeInstructor(req);
  if (authError) return authError;

  try {
    const body = await req.json().catch(() => ({}));
    const mode = String(body.mode || 'session');
    const sessionId = body.sessionId ? sanitizeSessionId(String(body.sessionId)) : '';
    const assignmentId = body.assignmentId ? String(body.assignmentId) : '';
    const kind = body.kind === 'screen' || body.kind === 'webcam' ? body.kind : 'all';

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
      return NextResponse.json({ ok: true, ...deleteRecordingFiles(targets) });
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
      return NextResponse.json({ ok: true, ...deleteRecordingFiles(targets) });
    }

    if (mode === 'all') {
      return NextResponse.json({ ok: true, ...deleteRecordingFiles(allFiles) });
    }

    return NextResponse.json({ error: 'Invalid delete mode' }, { status: 400 });
  } catch (err) {
    console.error('[Proctoring Recording Delete] Error:', err);
    return NextResponse.json({ error: 'Failed to delete recording(s)' }, { status: 500 });
  }
}
