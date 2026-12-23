import { NextResponse } from 'next/server';
import { PISTON_DEFAULT_URL } from '@/lib/piston';

interface PistonRuntime {
  language: string;
  version: string;
  aliases: string[];
  runtime?: string;
}

let cachedRuntimes: PistonRuntime[] | null = null;
let cacheTimestamp = 0;
const CACHE_TTL_MS = 60_000;

function getCorsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 200,
    headers: getCorsHeaders(),
  });
}

export async function GET() {
  const now = Date.now();
  if (cachedRuntimes && now - cacheTimestamp < CACHE_TTL_MS) {
    return NextResponse.json(cachedRuntimes, {
      status: 200,
      headers: getCorsHeaders(),
    });
  }

  try {
    const baseUrl = PISTON_DEFAULT_URL.replace(/\/$/, '');
    const res = await fetch(`${baseUrl}/runtimes`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      throw new Error(`Piston /runtimes returned ${res.status}`);
    }

    const data: PistonRuntime[] = await res.json();
    cachedRuntimes = Array.isArray(data) ? data : [];
    cacheTimestamp = now;

    return NextResponse.json(cachedRuntimes, {
      status: 200,
      headers: getCorsHeaders(),
    });
  } catch (err) {
    console.error('[Piston Runtimes] Failed to fetch live runtimes:', err);
    if (cachedRuntimes) {
      return NextResponse.json(cachedRuntimes, {
        status: 200,
        headers: getCorsHeaders(),
      });
    }
    return NextResponse.json(
      { error: 'Compiler runtime service is currently unavailable' },
      { status: 503, headers: getCorsHeaders() }
    );
  }
}
