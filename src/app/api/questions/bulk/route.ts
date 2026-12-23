import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireRole } from '@/lib/auth';
import {
  parseBulkProblemsFromBuffer,
  parseTextProblems,
  parseJsonProblems,
  ParsedBulkProblem,
} from '@/lib/bulk-problem-parser';
import { isDataScienceQuestion } from '@/lib/utils';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB (OWASP A04)
const MAX_PROBLEMS_PER_BATCH = 100;

export async function POST(request: NextRequest) {
  const auth = requireRole(request, ['FACULTY', 'ADMIN']);
  if (auth instanceof NextResponse) return auth;

  try {
    const contentType = request.headers.get('content-type') || '';

    // Mode 1: Multipart file upload -> extract & preview problems
    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const file = formData.get('file');
      const rawTextField = formData.get('rawText');

      if (file instanceof File) {
        if (file.size === 0) {
          return NextResponse.json({ error: 'Uploaded file is empty.' }, { status: 400 });
        }
        if (file.size > MAX_UPLOAD_BYTES) {
          return NextResponse.json(
            { error: 'File exceeds the 5 MB limit. Split very large batches into separate files.' },
            { status: 400 }
          );
        }

        const buffer = Buffer.from(await file.arrayBuffer());
        const parsed = parseBulkProblemsFromBuffer(file.name || 'document.txt', buffer);
        return NextResponse.json({
          success: true,
          fileName: file.name,
          ...parsed,
        });
      }

      if (typeof rawTextField === 'string' && rawTextField.trim()) {
        const trimmed = rawTextField.trim();
        const parsed =
          trimmed.startsWith('[') || trimmed.startsWith('{')
            ? parseJsonProblems(trimmed)
            : parseTextProblems(trimmed);
        return NextResponse.json({ success: true, ...parsed });
      }

      return NextResponse.json({ error: 'Please select a document file or paste problem text.' }, { status: 400 });
    }

    // JSON requests: either parse rawText or batch-create validated problems
    const body = await request.json();
    const action = typeof body.action === 'string' ? body.action : 'create';

    if (action === 'parse') {
      const rawText = typeof body.rawText === 'string' ? body.rawText : '';
      if (!rawText.trim()) {
        return NextResponse.json({ error: 'rawText is required.' }, { status: 400 });
      }
      if (Buffer.byteLength(rawText, 'utf8') > MAX_UPLOAD_BYTES) {
        return NextResponse.json({ error: 'Text exceeds 5 MB limit.' }, { status: 400 });
      }
      const trimmed = rawText.trim();
      const parsed =
        trimmed.startsWith('[') || trimmed.startsWith('{')
          ? parseJsonProblems(trimmed)
          : parseTextProblems(trimmed);
      return NextResponse.json({ success: true, ...parsed });
    }

    const incoming: ParsedBulkProblem[] = Array.isArray(body.problems) ? body.problems : [];
    if (incoming.length === 0) {
      return NextResponse.json({ error: 'At least one problem is required to import.' }, { status: 400 });
    }
    if (incoming.length > MAX_PROBLEMS_PER_BATCH) {
      return NextResponse.json(
        { error: `Maximum ${MAX_PROBLEMS_PER_BATCH} problems can be imported per batch.` },
        { status: 400 }
      );
    }

    const created = [];
    const skipped: Array<{ title: string; reason: string }> = [];

    for (let pIdx = 0; pIdx < incoming.length; pIdx++) {
      const item = incoming[pIdx];
      const title = String(item.title || '').trim();
      const description = String(item.description || '').trim();
      const category = String(item.category || 'Algorithms').trim();
      const tags = Array.isArray(item.tags) ? item.tags.map(String).filter(Boolean) : [];
      const isDs = isDataScienceQuestion({ category, tags }) || Boolean(item.isDataScience);

      if (!title || !description) {
        skipped.push({ title: title || `Problem ${pIdx + 1}`, reason: 'Missing title or description' });
        continue;
      }

      const rawCases = Array.isArray(item.testCases) ? item.testCases : [];
      const validCases = rawCases.filter((tc) =>
        isDs ? true : Boolean(String(tc.expectedOutput || '').trim())
      );

      if (validCases.length === 0 && !isDs) {
        skipped.push({ title, reason: 'At least one test case with expected output is required' });
        continue;
      }

      const finalCases =
        validCases.length > 0
          ? validCases
          : [
              {
                input: String(item.sampleInput || '').trim(),
                expectedOutput: String(item.sampleOutput || '').trim(),
                points: 100,
                description: 'Chart & Output Evaluation',
                isHidden: false,
              },
            ];

      const stamp = Date.now();
      const saved = db.createQuestion({
        title,
        description,
        difficulty:
          item.difficulty === 'Easy' || item.difficulty === 'Hard' ? item.difficulty : 'Medium',
        category,
        supportedLanguages:
          Array.isArray(item.supportedLanguages) && item.supportedLanguages.length > 0
            ? item.supportedLanguages
            : [71],
        timeLimit: Number(item.timeLimit) > 0 ? Number(item.timeLimit) : isDs ? 10 : 5,
        memoryLimit: Number(item.memoryLimit) > 0 ? Number(item.memoryLimit) : 128,
        sampleInput: item.sampleInput ? String(item.sampleInput).trim() : finalCases[0]?.input || undefined,
        sampleOutput: item.sampleOutput ? String(item.sampleOutput).trim() : finalCases[0]?.expectedOutput || undefined,
        tags,
        createdBy: auth.user.id,
        testCases: finalCases.map((tc, tcIdx) => ({
          id: `tc_${stamp}_${pIdx}_${tcIdx}_${Math.random().toString(36).slice(2, 5)}`,
          questionId: '',
          input: String(tc.input ?? '').trim(),
          expectedOutput: String(tc.expectedOutput ?? '').trim(),
          points: Number(tc.points) > 0 ? Number(tc.points) : 25,
          description: tc.description ? String(tc.description).trim() : undefined,
          isHidden: Boolean(tc.isHidden),
        })),
      });

      created.push(saved);
    }

    if (created.length === 0) {
      return NextResponse.json(
        {
          error: skipped[0]?.reason || 'No valid problems could be imported.',
          skipped,
        },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        count: created.length,
        created,
        skipped,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('[Bulk Questions Import] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to parse or import document' },
      { status: 400 }
    );
  }
}
