import { NextRequest, NextResponse } from 'next/server';
import {
  getInteractiveSession,
  startInteractiveSession,
  waitForSessionUpdate,
} from '@/lib/piston-ws';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || (body.sessionId ? 'stdin' : 'start'));

    if (action === 'stdin') {
      const sessionId = String(body.sessionId || '');
      const stdin = typeof body.stdin === 'string' ? body.stdin : '';
      const session = getInteractiveSession(sessionId);
      if (!session) {
        return NextResponse.json({ error: 'Interactive session not found or expired' }, { status: 404 });
      }
      const sent = session.sendStdin(stdin);
      return NextResponse.json({ ok: sent, done: session.done });
    }

    if (action === 'stop') {
      const sessionId = String(body.sessionId || '');
      const session = getInteractiveSession(sessionId);
      if (session) {
        session.stop();
      }
      return NextResponse.json({ ok: true });
    }

    const sourceCode = String(body.source_code ?? body.sourceCode ?? '');
    const languageId = body.language_id ?? body.languageId ?? body.language;

    if (!sourceCode) {
      return NextResponse.json({ error: 'Source code is required' }, { status: 400 });
    }
    if (languageId === undefined || languageId === null || languageId === '') {
      return NextResponse.json({ error: 'Language is required' }, { status: 400 });
    }

    const session = startInteractiveSession(sourceCode, languageId);
    return NextResponse.json({
      sessionId: session.id,
      stage: session.stage,
    });
  } catch (err) {
    console.error('[Piston Interactive POST] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to handle interactive request' },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  const sessionId = req.nextUrl.searchParams.get('sessionId') || '';
  const cursorRaw = Number(req.nextUrl.searchParams.get('cursor') || '0');
  const cursor = Number.isFinite(cursorRaw) && cursorRaw >= 0 ? cursorRaw : 0;

  const session = getInteractiveSession(sessionId);
  if (!session) {
    return NextResponse.json({ error: 'Interactive session not found' }, { status: 404 });
  }

  await waitForSessionUpdate(session, cursor, 1500);

  return NextResponse.json({
    sessionId: session.id,
    stage: session.stage,
    done: session.done,
    compileExitCode: session.compileExitCode,
    exitCode: session.exitCode,
    signal: session.signal,
    errorMessage: session.errorMessage,
    elapsedMs: Date.now() - session.startedAt,
    chunks: session.chunks.slice(cursor),
    nextCursor: session.chunks.length,
  });
}

export async function DELETE(req: NextRequest) {
  const sessionId = req.nextUrl.searchParams.get('sessionId') || '';
  if (sessionId) {
    const session = getInteractiveSession(sessionId);
    session?.stop();
  }
  return NextResponse.json({ ok: true });
}
