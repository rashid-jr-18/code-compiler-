import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { getAuthenticatedUser } from '@/lib/auth';
import { verifyProctorToken } from '@/lib/proctor-auth';

const RECORDINGS_DIR = path.resolve(process.cwd(), 'data', 'proctoring', 'recordings');

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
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
    const { filename } = await context.params;
    if (!filename || !/^[a-zA-Z0-9_-]+\.webm$/.test(filename)) {
      return NextResponse.json({ error: 'Invalid recording filename' }, { status: 400 });
    }

    const filePath = path.resolve(RECORDINGS_DIR, filename);
    if (!filePath.startsWith(RECORDINGS_DIR + path.sep) || !fs.existsSync(filePath)) {
      return NextResponse.json({ error: 'Recording not found' }, { status: 404 });
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const range = req.headers.get('range');

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      const chunkSize = end - start + 1;
      const fileBuffer = Buffer.alloc(chunkSize);
      const fd = fs.openSync(filePath, 'r');
      fs.readSync(fd, fileBuffer, 0, chunkSize, start);
      fs.closeSync(fd);

      return new NextResponse(fileBuffer, {
        status: 206,
        headers: {
          'Content-Range': `bytes ${start}-${end}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(chunkSize),
          'Content-Type': 'video/webm',
        },
      });
    }

    const fullBuffer = fs.readFileSync(filePath);
    return new NextResponse(fullBuffer, {
      status: 200,
      headers: {
        'Content-Length': String(fileSize),
        'Accept-Ranges': 'bytes',
        'Content-Type': 'video/webm',
      },
    });
  } catch (err) {
    console.error('[Proctoring Recording Stream] Error:', err);
    return NextResponse.json({ error: 'Failed to stream recording' }, { status: 500 });
  }
}
