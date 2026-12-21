import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { requireAuth, getAuthenticatedUser } from '@/lib/auth';
import { verifyProctorToken } from '@/lib/proctor-auth';
import { db } from '@/lib/db';
import { PROCTORING_LIFECYCLE_EVENTS, PROCTORING_SOFT_ATTENTION_EVENTS } from '@/types';

const RECORDINGS_DIR = path.resolve(process.cwd(), 'data', 'proctoring', 'recordings');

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
  submittedCode?: string;
  violationLimit: number;
  actionOnLimit?: string;
  proctoringStatus?: string;
  violations: Array<{ type: string; timestamp: string; details?: string }>;
  attentionFlags: Array<{ type: string; timestamp: string; details?: string }>;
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

    const sessionId = sessionIdRaw.replace(/[^a-zA-Z0-9_-]/g, '');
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
  const portalUser = verifyProctorToken(req);
  if (!portalUser) {
    const user = getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    if (user.role !== 'FACULTY' && user.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Forbidden: Instructor access required' }, { status: 403 });
    }
  }

  try {
    const files = fs.existsSync(RECORDINGS_DIR)
      ? fs.readdirSync(RECORDINGS_DIR).filter((f) => f.endsWith('.webm'))
      : [];
    const sessionMap = new Map<string, RecordingEntry>();

    const enrichSession = (
      sessionId: string,
      fallbackTime: string,
      session?: Record<string, any>
    ): RecordingEntry => {
      const fallbackParts = sessionId.match(/^proc_(asg_[^_]+_[^_]+)_(.+)$/);
      const resolvedAssignmentId = session?.assignmentId || fallbackParts?.[1] || 'Unknown';
      const resolvedLearnerId = session?.learnerId || fallbackParts?.[2] || 'Unknown';
      const learner = resolvedLearnerId !== 'Unknown' ? db.getUserById(resolvedLearnerId) : null;
      const assignment = resolvedAssignmentId !== 'Unknown' ? db.getAssignmentById(resolvedAssignmentId) : null;
      const course = assignment?.courseId ? db.getCourseById(assignment.courseId) : null;
      const learnerRecord = assignment?.learners?.find((l) => l.learnerId === resolvedLearnerId);
      const latestSub = Array.from(db.submissions.values())
        .filter((s) => s.assignmentId === resolvedAssignmentId && s.learnerId === resolvedLearnerId)
        .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime())[0];

      const rawEvents = Array.isArray(session?.events)
        ? session.events
        : Array.isArray(session?.violations)
        ? session.violations
        : [];

      const filteredEvents = rawEvents
        .filter((ev: any) => {
          const evType = ev.eventType || ev.type || '';
          return evType && !PROCTORING_LIFECYCLE_EVENTS.has(evType);
        })
        .map((ev: any) => ({
          type: ev.eventType || ev.type || 'VIOLATION',
          timestamp: ev.timestamp || ev.createdAt || fallbackTime,
          details: ev.notes || ev.details || ev.severity,
        }));

      const violations = filteredEvents.filter(
        (ev: any) => !PROCTORING_SOFT_ATTENTION_EVENTS.has(ev.type)
      );
      const attentionFlags = filteredEvents.filter(
        (ev: any) => PROCTORING_SOFT_ATTENTION_EVENTS.has(ev.type)
      );

      return {
        sessionId,
        webcamSize: 0,
        screenSize: 0,
        updatedAt: fallbackTime,
        learnerId: resolvedLearnerId,
        learnerName: learner?.name || resolvedLearnerId,
        learnerEmail: learner?.email,
        assignmentId: resolvedAssignmentId,
        assignmentTitle: assignment?.title || resolvedAssignmentId,
        courseTitle: course?.title,
        startTime: session?.startedAt || session?.startTime || fallbackTime,
        submissionStatus: learnerRecord?.status || session?.status,
        score: learnerRecord?.score,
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

      const fallbackParts = sessionId.match(/^proc_(asg_[^_]+_[^_]+)_(.+)$/);
      const matchedSession =
        (db.proctoringSessions.get(sessionId) as Record<string, any> | undefined) ||
        (fallbackParts
          ? (db.getProctoringSession(fallbackParts[1], fallbackParts[2]) as Record<string, any> | undefined)
          : undefined) ||
        (Array.from(db.proctoringSessions.values()).find(
          (s) =>
            `proc_${s.assignmentId}_${s.learnerId}`.replace(/[^a-zA-Z0-9_-]/g, '_') === sessionId
        ) as Record<string, any> | undefined);
      const existing =
        sessionMap.get(sessionId) ||
        enrichSession(sessionId, stat.mtime.toISOString(), matchedSession);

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

    // Also include proctoring sessions from DB even if video chunks weren't saved yet
    for (const [sid, sess] of db.proctoringSessions.entries()) {
      const sAny = sess as Record<string, any>;
      const mappedId = `proc_${sAny.assignmentId}_${sAny.learnerId}`.replace(/[^a-zA-Z0-9_-]/g, '_');
      if (!sessionMap.has(mappedId) && !sessionMap.has(sid)) {
        sessionMap.set(mappedId, enrichSession(mappedId, sAny.startedAt || new Date().toISOString(), sAny));
      }
    }

    const recordings = Array.from(sessionMap.values()).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );

    return NextResponse.json({ recordings });
  } catch (err) {
    console.error('[Proctoring Recordings List] Error:', err);
    return NextResponse.json({ error: 'Failed to list recordings' }, { status: 500 });
  }
}
