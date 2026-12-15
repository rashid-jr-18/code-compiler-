import { NextRequest, NextResponse } from 'next/server';

const PYTHON_DS_URL = process.env.PYTHON_DS_API_URL || 'http://localhost:5000/execute';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { code } = body;

    if (!code || typeof code !== 'string') {
      return NextResponse.json(
        { error: 'code is required and must be a string' },
        { status: 400 }
      );
    }

    const res = await fetch(PYTHON_DS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
      cache: 'no-store',
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => 'Execution failed');
      return NextResponse.json(
        { stdout: '', stderr: errText, images: [] },
        { status: res.status }
      );
    }

    const data = await res.json();
    return NextResponse.json({
      stdout: data.stdout || '',
      stderr: data.stderr || '',
      images: Array.isArray(data.images) ? data.images : [],
    });
  } catch (error) {
    return NextResponse.json(
      {
        stdout: '',
        stderr: error instanceof Error ? error.message : 'Python Data Science runner unavailable',
        images: [],
      },
      { status: 500 }
    );
  }
}
