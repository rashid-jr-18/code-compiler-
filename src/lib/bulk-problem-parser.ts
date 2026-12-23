import zlib from 'zlib';
import { LANGUAGES } from '@/config/languages';
import { isDataScienceQuestion } from '@/lib/utils';

export interface ParsedTestCase {
  input: string;
  expectedOutput: string;
  points: number;
  description?: string;
  isHidden: boolean;
}

export interface ParsedBulkProblem {
  tempId: string;
  title: string;
  description: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  category: string;
  supportedLanguages: number[];
  timeLimit: number;
  memoryLimit: number;
  sampleInput?: string;
  sampleOutput?: string;
  tags: string[];
  testCases: ParsedTestCase[];
  isDataScience: boolean;
  warnings: string[];
}

export interface BulkParseResponse {
  problems: ParsedBulkProblem[];
  warnings: string[];
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/gi, '&');
}

/**
 * Extracts readable plain text from a .docx buffer without external packages
 * using Node's built-in zlibinflate on the PKZIP central directory.
 */
export function extractTextFromDocxBuffer(buf: Buffer): string {
  // Locate End of Central Directory record (0x06054b50)
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid .docx file: ZIP directory not found.');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buf.readUInt32LE(eocdOffset + 16);

  let cursor = centralDirOffset;
  let documentXmlBuffer: Buffer | null = null;

  for (let idx = 0; idx < totalEntries && cursor + 46 <= buf.length; idx++) {
    if (buf.readUInt32LE(cursor) !== 0x02014b50) break;

    const compressionMethod = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const fileNameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    const fileName = buf
      .subarray(cursor + 46, cursor + 46 + fileNameLen)
      .toString('utf8');

    cursor += 46 + fileNameLen + extraLen + commentLen;

    if (fileName.toLowerCase() === 'word/document.xml') {
      if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
        throw new Error('Corrupted .docx entry for word/document.xml.');
      }
      const lhNameLen = buf.readUInt16LE(localHeaderOffset + 26);
      const lhExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
      const slice = buf.subarray(dataStart, dataStart + compressedSize);

      if (compressionMethod === 0) {
        documentXmlBuffer = slice;
      } else if (compressionMethod === 8) {
        documentXmlBuffer = zlib.inflateRawSync(slice);
      } else {
        throw new Error(`Unsupported .docx compression method (${compressionMethod}).`);
      }
      break;
    }
  }

  if (!documentXmlBuffer) {
    throw new Error('No document body found inside .docx file.');
  }

  const xml = documentXmlBuffer.toString('utf8');
  const withBreaks = xml
    .replace(/<w:br\b[^>]*\/>/gi, '\n')
    .replace(/<w:cr\b[^>]*\/>/gi, '\n')
    .replace(/<w:tab\b[^>]*\/>/gi, '\t')
    .replace(/<\/w:p>/gi, '\n')
    .replace(/<\/w:tr>/gi, '\n')
    .replace(/<\/w:tc>/gi, '\t')
    .replace(/<[^>]+>/g, '');

  return decodeXmlEntities(withBreaks)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function normalizeDifficulty(raw?: unknown): 'Easy' | 'Medium' | 'Hard' {
  const val = String(raw || '').trim().toLowerCase();
  if (val.includes('hard')) return 'Hard';
  if (val.includes('easy') || val.includes('beginner')) return 'Easy';
  return 'Medium';
}

const LANGUAGE_ALIASES: Record<string, number> = {
  python: 71,
  py: 71,
  python3: 71,
  javascript: 63,
  js: 63,
  node: 63,
  nodejs: 63,
  typescript: 74,
  ts: 74,
  java: 62,
  'c++': 54,
  cpp: 54,
  c: 50,
  'c#': 51,
  csharp: 51,
  go: 60,
  golang: 60,
  rust: 73,
  php: 68,
  ruby: 72,
  kotlin: 78,
  swift: 83,
  sql: 82,
  sqlite: 82,
  bash: 46,
  shell: 46,
  r: 80,
  scala: 81,
  erlang: 58,
  html: 100,
  web: 100,
};

export function resolveLanguageIds(raw?: unknown): number[] {
  if (Array.isArray(raw)) {
    const validIds = raw
      .map((item) => {
        if (typeof item === 'number' && Number.isFinite(item)) return item;
        const asNum = Number(item);
        if (Number.isFinite(asNum) && asNum > 0) return asNum;
        const key = String(item || '').trim().toLowerCase();
        return LANGUAGE_ALIASES[key];
      })
      .filter((id): id is number => typeof id === 'number' && id > 0);
    if (validIds.length > 0) return Array.from(new Set(validIds));
  }

  if (typeof raw === 'string' && raw.trim()) {
    const parts = raw
      .split(/[,;|/]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const ids: number[] = [];
    for (const part of parts) {
      if (LANGUAGE_ALIASES[part]) {
        ids.push(LANGUAGE_ALIASES[part]);
        continue;
      }
      const matched = LANGUAGES.find((l) => l.name.toLowerCase().includes(part));
      if (matched) ids.push(matched.id);
    }
    if (ids.length > 0) return Array.from(new Set(ids));
  }

  return [71];
}

function rebalanceTestCasePoints(cases: ParsedTestCase[]): ParsedTestCase[] {
  if (cases.length === 0) return cases;
  const hasExplicitPositive = cases.some((tc) => tc.points > 0);
  if (hasExplicitPositive) {
    return cases.map((tc) => ({
      ...tc,
      points: tc.points > 0 ? tc.points : 10,
    }));
  }

  const publicList = cases.filter((tc) => !tc.isHidden);
  const hiddenList = cases.filter((tc) => tc.isHidden);

  if (publicList.length > 0 && hiddenList.length > 0) {
    const pubEach = Math.floor(40 / publicList.length);
    let pubRem = 40 - pubEach * publicList.length;
    const hidEach = Math.floor(60 / hiddenList.length);
    let hidRem = 60 - hidEach * hiddenList.length;

    return cases.map((tc) => {
      if (!tc.isHidden) {
        const extra = pubRem > 0 ? 1 : 0;
        if (pubRem > 0) pubRem--;
        return { ...tc, points: Math.max(1, pubEach + extra) };
      }
      const extra = hidRem > 0 ? 1 : 0;
      if (hidRem > 0) hidRem--;
      return { ...tc, points: Math.max(1, hidEach + extra) };
    });
  }

  const each = Math.floor(100 / cases.length);
  const rem = 100 - each * cases.length;
  return cases.map((tc, i) => ({
    ...tc,
    points: Math.max(1, each + (i === 0 ? rem : 0)),
  }));
}

function finalizeProblem(
  draft: Partial<ParsedBulkProblem> & { title: string; description: string; testCases: ParsedTestCase[] },
  idx: number
): ParsedBulkProblem {
  const warnings: string[] = [];
  const tags = Array.isArray(draft.tags) ? draft.tags.filter(Boolean) : [];
  const category = (draft.category || '').trim() || (
    isDataScienceQuestion({ category: draft.category, tags }) ||
    /\b(pandas|numpy|matplotlib|sklearn|scikit-learn|plt\.show|dataframe)\b/i.test(
      `${draft.title}\n${draft.description}`
    )
      ? 'Data Science'
      : 'Algorithms'
  );
  const isDs = isDataScienceQuestion({ category, tags });

  let testCases = rebalanceTestCasePoints(draft.testCases);
  if (testCases.length === 0) {
    if (isDs) {
      testCases = [
        {
          input: draft.sampleInput || '',
          expectedOutput: draft.sampleOutput || '',
          points: 100,
          description: 'Chart & Output Evaluation',
          isHidden: false,
        },
      ];
    } else if (draft.sampleInput || draft.sampleOutput) {
      testCases = [
        {
          input: draft.sampleInput || '',
          expectedOutput: draft.sampleOutput || '',
          points: 100,
          description: 'Sample Case 1',
          isHidden: false,
        },
      ];
    } else {
      warnings.push('No test cases detected — please review or add test cases before solving.');
    }
  }

  const firstPublic = testCases.find((tc) => !tc.isHidden) || testCases[0];
  const sampleInput = draft.sampleInput ?? (firstPublic?.input || undefined);
  const sampleOutput = draft.sampleOutput ?? (firstPublic?.expectedOutput || undefined);

  return {
    tempId: `bulk_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    title: draft.title.trim() || `Untitled Problem ${idx + 1}`,
    description: draft.description.trim() || `Solve "${draft.title.trim() || `Problem ${idx + 1}`}".`,
    difficulty: normalizeDifficulty(draft.difficulty),
    category,
    supportedLanguages: isDs ? [71] : resolveLanguageIds(draft.supportedLanguages),
    timeLimit: Number(draft.timeLimit) > 0 ? Number(draft.timeLimit) : isDs ? 10 : 5,
    memoryLimit: Number(draft.memoryLimit) > 0 ? Number(draft.memoryLimit) : 128,
    sampleInput,
    sampleOutput,
    tags,
    testCases,
    isDataScience: isDs,
    warnings,
  };
}

function normalizeRawTestCases(rawCases: unknown): ParsedTestCase[] {
  if (!Array.isArray(rawCases)) return [];
  return rawCases
    .map((tc): ParsedTestCase | null => {
      if (!tc || typeof tc !== 'object') return null;
      const obj = tc as Record<string, unknown>;
      const input = String(obj.input ?? obj.stdin ?? obj.sampleInput ?? '').trim();
      const expectedOutput = String(
        obj.expectedOutput ?? obj.expected_output ?? obj.output ?? obj.expected ?? ''
      ).trim();
      const points = Number(obj.points ?? obj.score ?? 0) || 0;
      const isHidden = Boolean(obj.isHidden ?? obj.is_hidden ?? obj.hidden ?? false);
      const description = obj.description ? String(obj.description).trim() : undefined;
      if (!input && !expectedOutput && !description) return null;
      return { input, expectedOutput, points, description, isHidden };
    })
    .filter((x): x is ParsedTestCase => x !== null);
}

export function parseJsonProblems(text: string): BulkParseResponse {
  const cleaned = text.replace(/^\uFEFF/, '').trim();
  const parsed = JSON.parse(cleaned);
  const rawList: unknown[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.questions)
    ? parsed.questions
    : Array.isArray(parsed?.problems)
    ? parsed.problems
    : [];

  if (rawList.length === 0) {
    throw new Error('JSON must contain an array of problems (or { "problems": [...] }).');
  }

  const problems = rawList
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((obj, idx) => {
      const testCases = normalizeRawTestCases(
        obj.testCases ?? obj.test_cases ?? obj.cases ?? obj.examples
      );
      const tagsRaw = obj.tags;
      const tags = Array.isArray(tagsRaw)
        ? tagsRaw.map(String)
        : typeof tagsRaw === 'string'
        ? tagsRaw.split(',').map((t) => t.trim()).filter(Boolean)
        : [];
      const trackVal = String(obj.track ?? '').toLowerCase();
      if (trackVal.includes('data') && !tags.some((t) => t.toLowerCase().includes('data'))) {
        tags.push('Data Science');
      }

      return finalizeProblem(
        {
          title: String(obj.title ?? obj.name ?? `Problem ${idx + 1}`),
          description: String(obj.description ?? obj.statement ?? obj.prompt ?? ''),
          difficulty: normalizeDifficulty(obj.difficulty),
          category: String(obj.category ?? obj.topic ?? ''),
          supportedLanguages: resolveLanguageIds(obj.supportedLanguages ?? obj.languages ?? obj.language),
          timeLimit: Number(obj.timeLimit ?? obj.time_limit) || 0,
          memoryLimit: Number(obj.memoryLimit ?? obj.memory_limit) || 0,
          sampleInput: obj.sampleInput != null ? String(obj.sampleInput) : obj.sample_input != null ? String(obj.sample_input) : undefined,
          sampleOutput: obj.sampleOutput != null ? String(obj.sampleOutput) : obj.sample_output != null ? String(obj.sample_output) : undefined,
          tags,
          testCases,
        },
        idx
      );
    });

  return { problems, warnings: [] };
}

function parseCsvRows(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"' && cleaned[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      if (row.some((c) => c.trim().length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((c) => c.trim().length > 0)) rows.push(row);
  }
  return rows;
}

export function parseCsvProblems(text: string): BulkParseResponse {
  const rows = parseCsvRows(text);
  if (rows.length < 2) {
    throw new Error('CSV must contain a header row and at least one problem row.');
  }

  const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const getCol = (r: string[], ...keys: string[]): string => {
    for (const k of keys) {
      const idx = headers.indexOf(k);
      if (idx !== -1 && r[idx] !== undefined) return r[idx].trim();
    }
    return '';
  };

  const problems: ParsedBulkProblem[] = [];
  for (let rIdx = 1; rIdx < rows.length; rIdx++) {
    const r = rows[rIdx];
    const title = getCol(r, 'title', 'problem_title', 'name');
    const description = getCol(r, 'description', 'problem_description', 'statement', 'prompt');
    if (!title && !description) continue;

    let cases: ParsedTestCase[] = [];
    const tcJson = getCol(r, 'test_cases', 'testcases');
    if (tcJson) {
      try {
        cases = normalizeRawTestCases(JSON.parse(tcJson));
      } catch {
        // Fallback to column pairs below
      }
    }

    if (cases.length === 0) {
      const singleIn = getCol(r, 'input', 'sample_input', 'stdin');
      const singleOut = getCol(r, 'expected_output', 'expectedoutput', 'output', 'sample_output');
      if (singleIn || singleOut) {
        cases.push({ input: singleIn, expectedOutput: singleOut, points: 0, description: 'Sample Case 1', isHidden: false });
      }
      for (let n = 1; n <= 6; n++) {
        const pIn = getCol(r, `input${n}`, `input_${n}`, `sample_input${n}`);
        const pOut = getCol(r, `output${n}`, `output_${n}`, `expected_output${n}`, `expected${n}`, `sample_output${n}`);
        if (pIn || pOut) {
          cases.push({ input: pIn, expectedOutput: pOut, points: 0, description: `Sample Case ${n}`, isHidden: false });
        }
      }
      const hidIn = getCol(r, 'hidden_input', 'hiddeninput');
      const hidOut = getCol(r, 'hidden_output', 'hidden_expected_output', 'hiddenoutput');
      if (hidIn || hidOut) {
        cases.push({ input: hidIn, expectedOutput: hidOut, points: 0, description: 'Hidden Case 1', isHidden: true });
      }
      for (let n = 1; n <= 6; n++) {
        const hIn = getCol(r, `hidden_input${n}`, `hidden_input_${n}`);
        const hOut = getCol(r, `hidden_output${n}`, `hidden_expected_output${n}`, `hidden_output_${n}`);
        if (hIn || hOut) {
          cases.push({ input: hIn, expectedOutput: hOut, points: 0, description: `Hidden Case ${n}`, isHidden: true });
        }
      }
    }

    const tags = getCol(r, 'tags')
      .split(/[,;|]/)
      .map((t) => t.trim())
      .filter(Boolean);
    const track = getCol(r, 'track');
    if (track.toLowerCase().includes('data') && !tags.some((t) => t.toLowerCase().includes('data'))) {
      tags.push('Data Science');
    }

    problems.push(
      finalizeProblem(
        {
          title: title || `Problem ${rIdx}`,
          description,
          difficulty: normalizeDifficulty(getCol(r, 'difficulty')),
          category: getCol(r, 'category', 'topic'),
          supportedLanguages: resolveLanguageIds(getCol(r, 'languages', 'language')),
          timeLimit: Number(getCol(r, 'time_limit', 'timelimit')) || 0,
          memoryLimit: Number(getCol(r, 'memory_limit', 'memorylimit')) || 0,
          sampleInput: getCol(r, 'sample_input') || undefined,
          sampleOutput: getCol(r, 'sample_output') || undefined,
          tags,
          testCases: cases,
        },
        problems.length
      )
    );
  }

  return { problems, warnings: [] };
}

const PROBLEM_SEPARATOR_LINE_RE =
  /^(?:={3,}|-{3,}|[-=]{2,}\s*(?:PROBLEM|QUESTION)(?:\s*\d+)?\s*[-=]{2,})$/i;

function splitDocumentIntoProblemBlocks(rawText: string): string[] {
  const normalized = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  // 1. Explicit horizontal delimiter separators (===PROBLEM===, ---PROBLEM---, ===, ---)
  const lines = normalized.split('\n');
  const sepParts: string[] = [];
  let buf: string[] = [];
  let foundSep = false;
  for (const line of lines) {
    if (PROBLEM_SEPARATOR_LINE_RE.test(line.trim())) {
      foundSep = true;
      const chunk = buf.join('\n').trim();
      if (chunk.length > 15) sepParts.push(chunk);
      buf = [];
    } else {
      buf.push(line);
    }
  }
  if (foundSep) {
    const tail = buf.join('\n').trim();
    if (tail.length > 15) sepParts.push(tail);
    if (sepParts.length > 1) return sepParts;
  }

  // 2. Repeated "Problem N:" / "Question N:" / "Q1." / "Title:" headers
  const explicitIndices: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (
      /^(?:#{1,3}\s*)?(?:Problem|Question)\s*(?:#?\d+)?\s*[:.\-]\s+\S+/i.test(line) ||
      /^(?:#{1,3}\s*)?Q\s*\d+\s*[:.\-]\s+\S+/i.test(line) ||
      /^Title\s*:\s+\S+/i.test(line)
    ) {
      explicitIndices.push(i);
    }
  }
  if (explicitIndices.length >= 2) {
    const blocks: string[] = [];
    for (let k = 0; k < explicitIndices.length; k++) {
      const start = explicitIndices[k];
      const end = k + 1 < explicitIndices.length ? explicitIndices[k + 1] : lines.length;
      const chunk = lines.slice(start, end).join('\n').trim();
      if (chunk.length > 10) blocks.push(chunk);
    }
    if (blocks.length >= 2) return blocks;
  }

  // 3. Sequential numbered headings like "1. Title" ... "2. Title"
  const numberedIndices: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (/^(?:#{1,3}\s+)?\d{1,2}[.)]\s+[A-Z][\w\s,&()-]{2,80}$/.test(line)) {
      numberedIndices.push(i);
    }
  }
  if (numberedIndices.length >= 2) {
    const blocks: string[] = [];
    for (let k = 0; k < numberedIndices.length; k++) {
      const start = numberedIndices[k];
      const end = k + 1 < numberedIndices.length ? numberedIndices[k + 1] : lines.length;
      const chunk = lines.slice(start, end).join('\n').trim();
      if (/\b(?:Input|Output|Description|Problem|Test\s*Case|Sample)\b/i.test(chunk)) {
        blocks.push(chunk);
      }
    }
    if (blocks.length >= 2) return blocks;
  }

  return [normalized];
}

function cleanCodeFence(val: string): string {
  const lines = val.trim().split('\n');
  if (lines.length >= 2 && lines[0].trim().startsWith('```') && lines[lines.length - 1].trim().startsWith('```')) {
    return lines.slice(1, -1).join('\n').trim();
  }
  return val.replace(/^```[a-zA-Z]*\n?/, '').replace(/\n?```$/, '').trim();
}

function parseSingleTextProblem(block: string, idx: number): ParsedBulkProblem {
  const rawLines = block.split('\n');

  let title = '';
  let difficulty: 'Easy' | 'Medium' | 'Hard' = 'Medium';
  let category = '';
  let languagesRaw = '';
  let tagsRaw = '';
  let trackRaw = '';
  let timeLimit = 0;
  let memoryLimit = 0;
  let sampleInput = '';
  let sampleOutput = '';

  const descLines: string[] = [];
  const parsedCases: ParsedTestCase[] = [];

  type CaptureMode =
    | 'desc'
    | 'sample_in'
    | 'sample_out'
    | 'hidden_in'
    | 'hidden_out'
    | 'case_in'
    | 'case_out';

  let mode: CaptureMode = 'desc';
  let buffer: string[] = [];
  let pendingHiddenIn = '';
  let currentCase: {
    input: string;
    expectedOutput: string;
    points: number;
    isHidden: boolean;
    description?: string;
  } | null = null;

  const flushBufferToTarget = () => {
    const text = cleanCodeFence(buffer.join('\n'));
    buffer = [];
    if (!text) return;

    if (mode === 'sample_in') {
      if (!sampleInput) sampleInput = text;
      if (currentCase) currentCase.input = text;
      else currentCase = { input: text, expectedOutput: '', points: 0, isHidden: false, description: `Sample Case ${parsedCases.filter((c) => !c.isHidden).length + 1}` };
    } else if (mode === 'sample_out') {
      if (!sampleOutput) sampleOutput = text;
      if (currentCase && !currentCase.expectedOutput) {
        currentCase.expectedOutput = text;
        parsedCases.push(currentCase);
        currentCase = null;
      } else {
        parsedCases.push({ input: sampleInput, expectedOutput: text, points: 0, isHidden: false, description: `Sample Case ${parsedCases.filter((c) => !c.isHidden).length + 1}` });
      }
    } else if (mode === 'hidden_in') {
      pendingHiddenIn = text;
    } else if (mode === 'hidden_out') {
      parsedCases.push({
        input: pendingHiddenIn,
        expectedOutput: text,
        points: 0,
        isHidden: true,
        description: `Hidden Case ${parsedCases.filter((c) => c.isHidden).length + 1}`,
      });
      pendingHiddenIn = '';
    } else if (mode === 'case_in') {
      if (!currentCase) {
        currentCase = { input: text, expectedOutput: '', points: 0, isHidden: false };
      } else {
        currentCase.input = text;
      }
    } else if (mode === 'case_out') {
      if (currentCase) {
        currentCase.expectedOutput = text;
        parsedCases.push(currentCase);
        currentCase = null;
      } else {
        parsedCases.push({ input: '', expectedOutput: text, points: 0, isHidden: false });
      }
    }
  };

  for (let i = 0; i < rawLines.length; i++) {
    const rawLine = rawLines[i];
    const trimmed = rawLine.trim();
    if (PROBLEM_SEPARATOR_LINE_RE.test(trimmed)) continue;

    // First line header cleanup
    if (i === 0 && !title) {
      const hdrMatch =
        trimmed.match(/^(?:#{1,3}\s*)?(?:Problem|Question)\s*(?:#?\d+)?\s*[:.\-]\s*(.+)$/i) ||
        trimmed.match(/^(?:#{1,3}\s*)?Q\s*\d+\s*[:.\-]\s*(.+)$/i) ||
        trimmed.match(/^Title\s*:\s*(.+)$/i) ||
        trimmed.match(/^(?:#{1,3}\s+)?\d{1,2}[.)]\s+(.+)$/);

      if (hdrMatch) {
        let rawTitle = hdrMatch[1].trim();
        const diffTag = rawTitle.match(/[\[(]\s*(Easy|Medium|Hard)\s*[\])]/i);
        if (diffTag) {
          difficulty = normalizeDifficulty(diffTag[1]);
          rawTitle = rawTitle.replace(diffTag[0], '').trim();
        }
        title = rawTitle;
        continue;
      }
    }

    // Metadata key-value lines when in description mode (or top section)
    const kvTitle = trimmed.match(/^Title\s*:\s*(.+)$/i);
    if (kvTitle && !title) {
      title = kvTitle[1].trim();
      continue;
    }

    const kvDiff = trimmed.match(/^Difficulty\s*:\s*(.+)$/i);
    if (kvDiff) {
      difficulty = normalizeDifficulty(kvDiff[1]);
      continue;
    }

    const kvCat = trimmed.match(/^Category\s*:\s*(.+)$/i);
    if (kvCat) {
      category = kvCat[1].trim();
      continue;
    }

    const kvTrack = trimmed.match(/^Track\s*:\s*(.+)$/i);
    if (kvTrack) {
      trackRaw = kvTrack[1].trim();
      continue;
    }

    const kvLang = trimmed.match(/^Languages?\s*:\s*(.+)$/i);
    if (kvLang) {
      languagesRaw = kvLang[1].trim();
      continue;
    }

    const kvTags = trimmed.match(/^Tags?\s*:\s*(.+)$/i);
    if (kvTags) {
      tagsRaw = kvTags[1].trim();
      continue;
    }

    const kvTime = trimmed.match(/^Time\s*Limit\s*:\s*(\d+)/i);
    if (kvTime) {
      timeLimit = Number(kvTime[1]) || 0;
      continue;
    }

    const kvMem = trimmed.match(/^Memory\s*Limit\s*:\s*(\d+)/i);
    if (kvMem) {
      memoryLimit = Number(kvMem[1]) || 0;
      continue;
    }

    const kvDesc = trimmed.match(/^(?:Problem\s+)?Description\s*:\s*(.*)$/i);
    if (kvDesc) {
      flushBufferToTarget();
      mode = 'desc';
      if (kvDesc[1].trim()) descLines.push(kvDesc[1].trim());
      continue;
    }

    // Section heading: Test Cases: (skip noise header)
    if (/^(?:#{1,4}\s*)?Test\s*Cases?\s*:?\s*$/i.test(trimmed)) {
      flushBufferToTarget();
      continue;
    }

    // Explicit Case header: "Test Case 1 (Hidden, 30 pts):" or "Hidden Case 2:" or "Example 1:"
    const caseHdrMatch = trimmed.match(
      /^(?:#{1,4}\s*)?(Public\s+Sample\s+Case|Hidden\s+Test\s+Case|Sample\s+Test\s+Case|Sample\s+Case|Hidden\s+Case|Test\s+Case|Case|Example)\s*#?(\d+)?(?:\s*\(([^)]+)\))?(?:\s*[-–:]\s*(.*))?$/i
    );
    if (caseHdrMatch && !/:\s*\S+/.test(trimmed.replace(caseHdrMatch[0], ''))) {
      flushBufferToTarget();
      if (currentCase && (currentCase.input || currentCase.expectedOutput)) {
        parsedCases.push(currentCase);
      }
      const kind = caseHdrMatch[1].toLowerCase();
      const metaParen = (caseHdrMatch[3] || '').toLowerCase();
      const trailingNote = (caseHdrMatch[4] || '').trim();
      const isHidden = kind.includes('hidden') || metaParen.includes('hidden');
      const ptsMatch = (metaParen + ' ' + trailingNote).match(/(\d+)\s*(?:pts?|points?)/i);
      const pts = ptsMatch ? Number(ptsMatch[1]) || 0 : 0;

      currentCase = {
        input: '',
        expectedOutput: '',
        points: pts,
        isHidden,
        description: trailingNote || (isHidden ? `Hidden Case` : `Sample Case`),
      };
      mode = 'case_in';
      continue;
    }

    // Inside a case: Visibility / Points / Description attributes
    if (currentCase) {
      const visMatch = trimmed.match(/^Visibility\s*:\s*(public|sample|hidden)/i);
      if (visMatch) {
        currentCase.isHidden = visMatch[1].toLowerCase() === 'hidden';
        continue;
      }
      const ptsLine = trimmed.match(/^Points?\s*:\s*(\d+)/i);
      if (ptsLine) {
        currentCase.points = Number(ptsLine[1]) || 0;
        continue;
      }
      const descLine = trimmed.match(/^(?:Case\s+)?Note\s*:\s*(.+)$/i);
      if (descLine) {
        currentCase.description = descLine[1].trim();
        continue;
      }
    }

    // Hidden Input / Output labels
    const hiddenInMatch = trimmed.match(/^Hidden\s*(?:Test\s*Case\s*)?(?:\d*\s*)?Input(?:\s*\(stdin\))?\s*:\s*(.*)$/i);
    if (hiddenInMatch) {
      flushBufferToTarget();
      mode = 'hidden_in';
      if (hiddenInMatch[1].trim()) buffer.push(hiddenInMatch[1].trim());
      continue;
    }

    const hiddenOutMatch = trimmed.match(/^Hidden\s*(?:Test\s*Case\s*)?(?:\d*\s*)?(?:Expected\s*)?Output\s*:\s*(.*)$/i);
    if (hiddenOutMatch) {
      flushBufferToTarget();
      mode = 'hidden_out';
      if (hiddenOutMatch[1].trim()) buffer.push(hiddenOutMatch[1].trim());
      continue;
    }

    // Sample Input / Output labels
    const sampleInMatch = trimmed.match(/^Sample\s*Input(?:\s*\d*)?\s*:\s*(.*)$/i);
    if (sampleInMatch) {
      flushBufferToTarget();
      mode = 'sample_in';
      if (sampleInMatch[1].trim()) buffer.push(sampleInMatch[1].trim());
      continue;
    }

    const sampleOutMatch = trimmed.match(/^Sample\s*Output(?:\s*\d*)?\s*:\s*(.*)$/i);
    if (sampleOutMatch) {
      flushBufferToTarget();
      mode = 'sample_out';
      if (sampleOutMatch[1].trim()) buffer.push(sampleOutMatch[1].trim());
      continue;
    }

    // Generic Input / Expected Output labels
    const inMatch = trimmed.match(/^(?:Input(?:\s*\(stdin\))?|stdin)\s*:\s*(.*)$/i);
    if (inMatch) {
      flushBufferToTarget();
      if (!currentCase) {
        currentCase = {
          input: '',
          expectedOutput: '',
          points: 0,
          isHidden: false,
          description: `Sample Case ${parsedCases.filter((c) => !c.isHidden).length + 1}`,
        };
      }
      mode = 'case_in';
      if (inMatch[1].trim()) buffer.push(inMatch[1].trim());
      continue;
    }

    const outMatch = trimmed.match(/^(?:Expected\s*(?:Printed\s*Keyword\s*\/?\s*)?Output|Expected\s+Output|Output)\s*:\s*(.*)$/i);
    if (outMatch && (currentCase || mode === 'case_in' || mode === 'sample_in')) {
      flushBufferToTarget();
      mode = 'case_out';
      if (outMatch[1].trim()) buffer.push(outMatch[1].trim());
      continue;
    }

    // Solution or Explanation ends current case capture
    if (/^(?:Explanation|Solution|Answer|Code|Reference\s+Solution)\s*:/i.test(trimmed)) {
      flushBufferToTarget();
      mode = 'desc';
      if (/^Explanation\s*:/i.test(trimmed)) {
        descLines.push(trimmed);
      }
      continue;
    }

    if (mode === 'desc') {
      if (!title && trimmed && i <= 1 && trimmed.length <= 100 && !trimmed.includes(':')) {
        title = trimmed.replace(/^#+\s*/, '');
      } else {
        descLines.push(rawLine);
      }
    } else {
      buffer.push(rawLine);
    }
  }

  flushBufferToTarget();
  if (currentCase && (currentCase.input || currentCase.expectedOutput)) {
    parsedCases.push(currentCase);
  }

  const tags = tagsRaw
    .split(/[,;|]/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (trackRaw.toLowerCase().includes('data') && !tags.some((t) => t.toLowerCase().includes('data'))) {
    tags.push('Data Science');
  }

  return finalizeProblem(
    {
      title: title || `Problem ${idx + 1}`,
      description: descLines.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
      difficulty,
      category,
      supportedLanguages: resolveLanguageIds(languagesRaw),
      timeLimit,
      memoryLimit,
      sampleInput: sampleInput || undefined,
      sampleOutput: sampleOutput || undefined,
      tags,
      testCases: parsedCases,
    },
    idx
  );
}

export function parseTextProblems(rawText: string): BulkParseResponse {
  const blocks = splitDocumentIntoProblemBlocks(rawText);
  const problems = blocks.map((b, idx) => parseSingleTextProblem(b, idx));
  const warnings: string[] = [];
  if (problems.length === 0) {
    warnings.push('No problems detected in document. Check formatting or use the downloadable template.');
  }
  return { problems, warnings };
}

export function parseBulkProblemsFromBuffer(
  fileName: string,
  buffer: Buffer
): BulkParseResponse {
  const lower = fileName.toLowerCase();

  if (lower.endsWith('.pdf')) {
    throw new Error(
      'Direct PDF parsing is not supported for binary PDFs. Please Save As Microsoft Word (.docx) or .txt / .md / .csv / .json and upload.'
    );
  }

  if (lower.endsWith('.docx')) {
    const text = extractTextFromDocxBuffer(buffer);
    return parseTextProblems(text);
  }

  const text = buffer.toString('utf8');

  if (lower.endsWith('.json') || text.trim().startsWith('[') || text.trim().startsWith('{')) {
    return parseJsonProblems(text);
  }

  if (lower.endsWith('.csv')) {
    return parseCsvProblems(text);
  }

  return parseTextProblems(text);
}
