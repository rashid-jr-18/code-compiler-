import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { requireAuth } from '@/lib/auth';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const auth = requireAuth(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { path: pathSegments } = await context.params;
    if (!pathSegments || pathSegments.length === 0) {
      return NextResponse.json({ error: 'File not specified' }, { status: 400 });
    }

    // Sanitize path segments and enforce strict base directory containment
    const baseDir = path.resolve(process.cwd(), 'data', 'proctoring');
    const sanitizedSegments = pathSegments
      .map(seg => seg.replace(/[^a-zA-Z0-9_.-]/g, ''))
      .filter(seg => seg && seg !== '.' && seg !== '..');
    const filePath = path.resolve(baseDir, ...sanitizedSegments);

    if (!filePath.startsWith(baseDir + path.sep)) {
      return NextResponse.json({ error: 'Invalid path' }, { status: 403 });
    }

    if (!fs.existsSync(filePath)) {
      return NextResponse.json({ error: 'Evidence not found' }, { status: 404 });
    }

    const fileBuffer = fs.readFileSync(filePath);

    return new NextResponse(fileBuffer, {
      headers: {
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'public, max-age=86400, immutable'
      }
    });
  } catch (error) {
    console.error('[Evidence Route] Error serving file:', error);
    return NextResponse.json({ error: 'Failed to read evidence' }, { status: 500 });
  }
}
