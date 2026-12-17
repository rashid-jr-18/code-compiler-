/**
 * Full-Application E2E, Role-Isolation, Execution & OWASP Verification Suite
 * Usage:
 *   node tests/verify-all.mjs http://127.0.0.1:4000/compiler <PROCTOR_USER> <PROCTOR_PASS>
 *   node tests/verify-all.mjs https://learning.edutechcloud.com/compiler <PROCTOR_USER> <PROCTOR_PASS>
 */

const BASE = (process.argv[2] || 'http://127.0.0.1:4000/compiler').replace(/\/$/, '');
const PROCTOR_USER = process.argv[3] || process.env.PROCTOR_PORTAL_USER || '';
const PROCTOR_PASS = process.argv[4] || process.env.PROCTOR_PORTAL_PASS || '';

let passed = 0;
let failed = 0;
let skipped = 0;

async function test(name, fn) {
  try {
    const detail = await fn();
    passed++;
    console.log(`PASS  ${name}${detail ? ` -> ${detail}` : ''}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${name} -> ${err.message}`);
  }
}

function skip(name, reason) {
  skipped++;
  console.log(`SKIP  ${name} -> ${reason}`);
}

async function run() {
  console.log(`\nRunning Full App E2E & Security Checks against: ${BASE}\n`);

  // 1. UI Pages
  await test('UI: Main App (/compiler) loads (200 OK)', async () => {
    const res = await fetch(`${BASE}`);
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    return '200 OK';
  });

  await test('UI: Proctor Recordings Portal (/proctoring/recordings) loads (200 OK)', async () => {
    const res = await fetch(`${BASE}/proctoring/recordings`);
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    return '200 OK';
  });

  // 2. OWASP Security Checks
  await test('OWASP: Deleted RCE route /api/submission is gone (404)', async () => {
    const res = await fetch(`${BASE}/api/submission`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source_code: 'print(1)', language_id: 71 }),
    });
    if (res.status !== 404) throw new Error(`Expected 404, got ${res.status}`);
    return '404 Not Found';
  });

  await test('OWASP: Spoofed FACULTY header cannot view recordings (401/403)', async () => {
    const res = await fetch(`${BASE}/api/proctoring/recording`, {
      headers: { 'x-user-role': 'FACULTY' },
    });
    if (res.status !== 401 && res.status !== 403) {
      throw new Error(`Expected 401/403, got ${res.status}`);
    }
    return `Blocked (HTTP ${res.status})`;
  });

  await test('OWASP: Path traversal on /api/proctoring/evidence blocked', async () => {
    const res = await fetch(`${BASE}/api/proctoring/evidence/..%2F..%2Fpackage.json`);
    if (res.status !== 401 && res.status !== 403 && res.status !== 404) {
      throw new Error(`Unexpected status ${res.status}`);
    }
    return `Blocked (HTTP ${res.status})`;
  });

  // 3. Learner Role Isolation & Flows (using seeded learner usr_student_alice)
  const learnerHeaders = { 'x-user-id': 'usr_student_alice' };

  await test('Learner: Can fetch courses (GET /api/courses)', async () => {
    const res = await fetch(`${BASE}/api/courses`, { headers: learnerHeaders });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data)) throw new Error('Expected array');
    return `${data.length} course(s)`;
  });

  await test('Learner: Can fetch containers (GET /api/containers)', async () => {
    const res = await fetch(`${BASE}/api/containers?courseId=crs_cs101`, { headers: learnerHeaders });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return `${Array.isArray(data) ? data.length : 1} container(s)`;
  });

  await test('Learner: Can fetch course assignments (GET /api/assignments)', async () => {
    const res = await fetch(`${BASE}/api/assignments?courseId=crs_cs101`, { headers: learnerHeaders });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return `${data.length} assignment(s)`;
  });

  await test('Learner Isolation: Cannot create assessments (POST /api/assignments -> 403)', async () => {
    const res = await fetch(`${BASE}/api/assignments`, {
      method: 'POST',
      headers: { ...learnerHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Hack Test', courseId: 'crs_cs101' }),
    });
    if (res.status !== 403 && res.status !== 401) {
      throw new Error(`Expected 403/401, got ${res.status}`);
    }
    return `Blocked (HTTP ${res.status})`;
  });

  await test('Learner Isolation: Cannot view proctoring recordings (403)', async () => {
    const res = await fetch(`${BASE}/api/proctoring/recording`, { headers: learnerHeaders });
    if (res.status !== 403 && res.status !== 401) {
      throw new Error(`Expected 403/401, got ${res.status}`);
    }
    return `Blocked (HTTP ${res.status})`;
  });

  // 4. Piston Execution Engine (Python3 + C++ + Java)
  await test('Piston: GET /api/piston/runtimes returns installed languages', async () => {
    const res = await fetch(`${BASE}/api/piston/runtimes`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) throw new Error('No runtimes returned');
    return `${data.length} runtimes available`;
  });

  await test('Piston: Execute Python3 code', async () => {
    const res = await fetch(`${BASE}/api/piston/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language_id: 71, source_code: 'print("PY_OK")', stdin: '' }),
    });
    const data = await res.json();
    if (!res.ok || !(data.stdout || '').includes('PY_OK')) {
      throw new Error(data.stderr || data.error || `HTTP ${res.status}`);
    }
    return data.stdout.trim();
  });

  await test('Piston: Execute C++ code', async () => {
    const res = await fetch(`${BASE}/api/piston/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        language_id: 54,
        source_code: '#include <iostream>\nint main(){std::cout<<"CPP_OK";return 0;}',
        stdin: '',
      }),
    });
    const data = await res.json();
    if (!res.ok || !(data.stdout || '').includes('CPP_OK')) {
      throw new Error(data.stderr || data.error || `HTTP ${res.status}`);
    }
    return data.stdout.trim();
  });

  await test('Piston: Execute Go code', async () => {
    const res = await fetch(`${BASE}/api/piston/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        language_id: 60,
        source_code: 'package main\nimport "fmt"\nfunc main(){fmt.Print("GO_OK")}',
        stdin: '',
      }),
    });
    const data = await res.json();
    if (!res.ok || !(data.stdout || '').includes('GO_OK')) {
      throw new Error(data.stderr || data.error || `HTTP ${res.status}`);
    }
    return data.stdout.trim();
  });

  await test('Piston: Execute Kotlin code', async () => {
    const res = await fetch(`${BASE}/api/piston/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        language_id: 78,
        source_code: 'fun main(){print("KOTLIN_OK")}',
        stdin: '',
      }),
    });
    const data = await res.json();
    if (!res.ok || !(data.stdout || '').includes('KOTLIN_OK')) {
      throw new Error(data.stderr || data.error || `HTTP ${res.status}`);
    }
    return data.stdout.trim();
  });

  // 5. Data Science & ML Runner
  await test('Data Science: Execute matplotlib chart via /api/notebook/execute', async () => {
    const code = [
      'import numpy as np, pandas as pd, matplotlib.pyplot as plt',
      'print("MEAN:", np.mean([10, 20, 30]))',
      'plt.figure(figsize=(3,2))',
      'plt.plot([1,2,3],[1,4,9])',
      'plt.show()',
    ].join('\n');
    const res = await fetch(`${BASE}/api/notebook/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.stderr || data.error || `HTTP ${res.status}`);
    if (!(data.stdout || '').includes('MEAN: 20.0')) throw new Error(`Unexpected stdout: ${data.stdout}`);
    if (!Array.isArray(data.images) || !data.images[0]?.startsWith('data:image/png;base64,')) {
      throw new Error('Chart PNG was not generated');
    }
    return `stdout OK + ${data.images.length} PNG chart`;
  });

  // 6. Instructor / University Proctor Portal Flow
  if (PROCTOR_USER && PROCTOR_PASS) {
    let portalCookie = '';
    await test('Proctor Portal: University Login succeeds', async () => {
      const res = await fetch(`${BASE}/api/proctoring/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: PROCTOR_USER, password: PROCTOR_PASS }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || `HTTP ${res.status}`);
      }
      portalCookie = (res.headers.get('set-cookie') || '').split(';')[0];
      if (!portalCookie.includes('proctor_portal_token=')) {
        throw new Error('proctor_portal_token cookie missing');
      }
      return 'Signed cookie issued';
    });

    await test('Proctor Portal: Authenticated listing works', async () => {
      const res = await fetch(`${BASE}/api/proctoring/recording`, {
        headers: { Cookie: portalCookie },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return `${(data.recordings || []).length} session(s) returned`;
    });
  } else {
    skip('Proctor Portal Login & Listing', 'Pass <PROCTOR_USER> <PROCTOR_PASS> as args');
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed, ${skipped} skipped\n`);
  process.exit(failed > 0 ? 1 : 0);
}

run();
