import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { db } from '@/lib/db';
import {
  authorizeProctorViewer,
  getRequestIp,
  isViewerAllowedForCourse,
  resolveSessionIdentity,
} from '@/lib/proctor-scope';

const RECORDINGS_DIR = path.resolve(process.cwd(), 'data', 'proctoring', 'recordings');

function streamFileRange(filePath: string, start: number, end: number): ReadableStream<Uint8Array> {
  const nodeStream = fs.createReadStream(filePath, { start, end });
  return new ReadableStream<Uint8Array>({
    start(controller) {
      nodeStream.on('data', (chunk) => {
        controller.enqueue(typeof chunk === 'string' ? Buffer.from(chunk) : new Uint8Array(chunk));
      });
      nodeStream.on('end', () => controller.close());
      nodeStream.on('error', (err) => controller.error(err));
    },
    cancel() {
      nodeStream.destroy();
    },
  });
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  const viewer = authorizeProctorViewer(req);
  if (viewer instanceof NextResponse) return viewer;

  try {
    const { filename } = await context.params;
    const match = filename ? filename.match(/^([a-zA-Z0-9_-]+)_(webcam|screen)\.webm$/) : null;
    if (!match) {
      return NextResponse.json({ error: 'Invalid recording filename' }, { status: 400 });
    }

    // OWASP A01 Anti-IDOR: Verify the caller has access to the course owning this video file
    const sessionId = match[1];
    const identity = resolveSessionIdentity(sessionId);
    if (!isViewerAllowedForCourse(viewer, identity.courseId)) {
      db.recordProctorAudit({
        actor: viewer.actor,
        actorRole: viewer.kind === 'CLIENT_PROCTOR' ? 'CLIENT_PROCTOR' : 'FACULTY',
        clientId: viewer.clientId,
        action: 'UNAUTHORIZED_ACCESS',
        details: `Blocked unauthorized video stream request for ${filename}`,
        ip: getRequestIp(req),
      });
      return NextResponse.json(
        { error: 'Forbidden: You do not have permission to view this recording' },
        { status: 403, headers: { 'Cache-Control': 'no-store, private' } }
      );
    }

    const filePath = path.resolve(RECORDINGS_DIR, filename);
    if (!filePath.startsWith(RECORDINGS_DIR + path.sep) || !fs.existsSync(filePath)) {
      return NextResponse.json({ error: 'Recording not found' }, { status: 404 });
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    if (fileSize === 0) {
      return new NextResponse(null, { status: 204 });
    }

    const range = req.headers.get('range');
    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = Math.max(0, parseInt(parts[0], 10) || 0);
      const MAX_CHUNK = 1024 * 1024; // 1MB per 206 stream chunk
      const requestedEnd = parts[1] ? parseInt(parts[1], 10) : start + MAX_CHUNK - 1;
      const end = Math.min(requestedEnd, start + MAX_CHUNK - 1, fileSize - 1);
      const chunkSize = Math.max(0, end - start + 1);

      return new NextResponse(streamFileRange(filePath, start, end), {
        status: 206,
        headers: {
          'Content-Range': `bytes ${start}-${end}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(chunkSize),
          'Content-Type': 'video/webm',
          'Cache-Control': 'no-store, private',
        },
      });
    }

    return new NextResponse(streamFileRange(filePath, 0, fileSize - 1), {
      status: 200,
      headers: {
        'Content-Length': String(fileSize),
        'Accept-Ranges': 'bytes',
        'Content-Type': 'video/webm',
        'Cache-Control': 'no-store, private',
      },
    });
  } catch (err) {
    console.error('[Proctoring Recording Stream] Error:', err);
    return NextResponse.json({ error: 'Failed to stream recording' }, { status: 500 });
  }
}
