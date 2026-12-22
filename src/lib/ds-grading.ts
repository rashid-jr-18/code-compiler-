import { TestCase } from '@/types';
import { normalizeOutput } from '@/lib/utils';

const PYTHON_DS_URL = process.env.PYTHON_DS_API_URL || 'http://localhost:5000/execute';

export interface PythonDsExecResult {
  stdout: string;
  stderr: string;
  images: string[];
}

export interface DsQuestionContext {
  title?: string;
  description?: string;
  category?: string;
  tags?: string[];
}

export interface DsTestCaseInput extends Pick<TestCase, 'id' | 'input' | 'expectedOutput' | 'points' | 'description' | 'isHidden'> {
  scaledMaxPoints?: number;
}

export interface DsTestCaseEvaluation {
  testCaseId: string;
  passed: boolean;
  actualOutput: string;
  expectedOutput: string;
  executionTime: number;
  points: number;
  maxPoints: number;
  error?: string;
  isHidden?: boolean;
}

export interface DsSuiteEvaluation {
  stdout: string;
  stderr: string;
  images: string[];
  results: DsTestCaseEvaluation[];
  passedCount: number;
  totalCount: number;
  totalScore: number;
  maxScore: number;
  hasRuntimeError: boolean;
  hasSyntaxError: boolean;
  overallStatus: 'Accepted' | 'Wrong Answer' | 'Runtime Error' | 'Compilation Error';
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Strips Python comments (# ...) and string literals so static import checks
 * cannot be fooled by commented-out imports or printed strings.
 */
export function stripPythonCommentsAndStrings(code: string): string {
  return code.replace(
    /("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|#[^\r\n]*)/g,
    (match) => (match.startsWith('#') ? ' ' : '""')
  );
}

export function isPythonSyntaxError(stderr: string): boolean {
  return /\b(?:SyntaxError|IndentationError|TabError)\s*:/i.test(stderr);
}

function getMissingRequiredLibraries(
  sourceCode: string,
  question: DsQuestionContext | undefined,
  hasCustomStdin: boolean
): string[] {
  if (hasCustomStdin) return [];
  const promptText = `${question?.title || ''}\n${question?.description || ''}`;
  const stripped = stripPythonCommentsAndStrings(sourceCode);
  const missing: string[] = [];

  if (
    /\b(?:scikit-learn|sklearn|LinearRegression|KMeans|DecisionTreeClassifier|RandomForestClassifier|LogisticRegression|train_test_split|r2_score|accuracy_score)\b/i.test(
      promptText
    ) &&
    !/\b(?:import|from)\s+sklearn\b/.test(stripped)
  ) {
    missing.push('scikit-learn (sklearn)');
  }

  if (
    /\b(?:pandas|DataFrame|pd\.read_csv)\b/i.test(promptText) &&
    !/\b(?:import|from)\s+pandas\b/.test(stripped)
  ) {
    missing.push('pandas');
  }

  return missing;
}

function requiresMatplotlibFigure(
  question: DsQuestionContext | undefined,
  tcDescription: string | undefined,
  expectedOutput: string,
  hasCustomStdin: boolean
): boolean {
  if (expectedOutput === '') {
    return true;
  }

  const chartPattern =
    /(?:(?:bar|line|scatter)\s*(?:chart|graph|plot)|\b(?:plot|chart|histogram|heatmap|boxplot|matplotlib|seaborn|plt\.show|visualiz\w*|figure)\b)/i;

  if (hasCustomStdin) {
    return chartPattern.test(tcDescription || '');
  }

  const hay = `${question?.title || ''}\n${question?.description || ''}\n${tcDescription || ''}`;
  return chartPattern.test(hay);
}

function matchesNumericTolerance(actualStr: string, expectedStr: string): boolean {
  const aTrim = actualStr.trim();
  const eTrim = expectedStr.trim();
  if (!aTrim || !eTrim) return false;
  const numPattern = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;
  if (!numPattern.test(aTrim) || !numPattern.test(eTrim)) return false;
  const aNum = Number(aTrim);
  const eNum = Number(eTrim);
  return Number.isFinite(aNum) && Number.isFinite(eNum) && Math.abs(aNum - eNum) <= 1e-4;
}

function matchesMetricLabelWithValue(stdout: string, labelWithColon: string): boolean {
  const label = labelWithColon.slice(0, -1).trim();
  if (!label) return false;

  const pattern = new RegExp(
    `(?:^|[\\r\\n]|\\s)${escapeRegex(label)}\\s*:\\s*([^\\r\\n]+)`,
    'gi'
  );
  const requiresDigit =
    /\b(?:score|accuracy|mse|mae|rmse|r2|f1|precision|recall|loss|cluster|center|mean|median|std|variance|sum|total|count)\b/i.test(
      label
    );

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(stdout)) !== null) {
    const value = match[1].trim();
    if (!value) continue;
    if (/^(?:nan|inf|-inf|none|null|undefined|n\/a|\.\.\.|-+|tbd)$/i.test(value)) continue;
    if (!/[a-zA-Z0-9]/.test(value)) continue;
    if (requiresDigit && !/\d/.test(value)) continue;
    return true;
  }

  return false;
}

function matchesExpectedLineOrToken(stdout: string, expLine: string): boolean {
  const trimmedExp = expLine.trim();
  if (!trimmedExp) return true;

  const stdoutLines = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of stdoutLines) {
    if (line.toLowerCase() === trimmedExp.toLowerCase()) {
      return true;
    }
    if (matchesNumericTolerance(line, trimmedExp)) {
      return true;
    }
  }

  const flexibleBody = trimmedExp
    .split(/\s+/)
    .map(escapeRegex)
    .join('\\s+');
  const startBoundary = /^[a-zA-Z0-9_.]/.test(trimmedExp) ? '(?<![a-zA-Z0-9_.])' : '';
  const endBoundary = /[a-zA-Z0-9_.]$/.test(trimmedExp) ? '(?![a-zA-Z0-9_.])' : '';
  const tokenRegex = new RegExp(`${startBoundary}${flexibleBody}${endBoundary}`, 'i');

  return tokenRegex.test(stdout);
}

function verifyDsOutput(
  stdout: string,
  expectedRaw: string,
  hasCustomStdin: boolean,
  imagesCount: number
): { passed: boolean; reason?: string } {
  const expected = expectedRaw.trim();
  const normalizedStdout = normalizeOutput(stdout);
  const normalizedExpected = normalizeOutput(expected);

  if (!expected) {
    if (imagesCount > 0) {
      return { passed: true };
    }
    return {
      passed: false,
      reason: 'Missing chart: Generate a visualization with matplotlib (plt.show()).',
    };
  }

  if (!normalizedStdout) {
    return {
      passed: false,
      reason: `Expected output containing "${expected}", but stdout was empty.`,
    };
  }

  if (hasCustomStdin) {
    if (
      normalizedStdout === normalizedExpected ||
      matchesNumericTolerance(normalizedStdout, normalizedExpected)
    ) {
      return { passed: true };
    }
    return {
      passed: false,
      reason: `Expected "${normalizedExpected}", got "${normalizedStdout}".`,
    };
  }

  const expectedLines = expected
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const hasColonLabel = expectedLines.some((l) => l.endsWith(':'));

  if (
    !hasColonLabel &&
    (normalizedStdout === normalizedExpected ||
      matchesNumericTolerance(normalizedStdout, normalizedExpected))
  ) {
    return { passed: true };
  }

  for (const expLine of expectedLines) {
    if (expLine.endsWith(':')) {
      if (!matchesMetricLabelWithValue(stdout, expLine)) {
        return {
          passed: false,
          reason: `Output must include "${expLine}" followed by a valid computed value.`,
        };
      }
    } else if (!matchesExpectedLineOrToken(stdout, expLine)) {
      return {
        passed: false,
        reason: `Expected output to include "${expLine}".`,
      };
    }
  }

  return { passed: true };
}

export async function executePythonDs(code: string, stdin = ''): Promise<PythonDsExecResult> {
  try {
    const res = await fetch(PYTHON_DS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, stdin }),
      cache: 'no-store',
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => 'Python Data Science execution failed');
      return {
        stdout: '',
        stderr: errText || `Python Data Science runner returned HTTP ${res.status}`,
        images: [],
      };
    }

    const data = await res.json();
    return {
      stdout: typeof data.stdout === 'string' ? data.stdout : '',
      stderr: typeof data.stderr === 'string' ? data.stderr : '',
      images: Array.isArray(data.images) ? data.images : [],
    };
  } catch (err) {
    return {
      stdout: '',
      stderr: err instanceof Error ? err.message : 'Python Data Science runner unavailable',
      images: [],
    };
  }
}

export async function evaluateDataScienceTestCases(
  sourceCode: string,
  question: DsQuestionContext | undefined,
  testCases: DsTestCaseInput[],
  runner: (code: string, stdin?: string) => Promise<PythonDsExecResult> = executePythonDs
): Promise<DsSuiteEvaluation> {
  const execCache = new Map<string, PythonDsExecResult>();
  const results: DsTestCaseEvaluation[] = [];

  let passedCount = 0;
  let totalScore = 0;
  let maxScore = 0;
  let hasRuntimeError = false;
  let hasSyntaxError = false;
  let primaryResult: PythonDsExecResult | null = null;

  for (const tc of testCases) {
    const stdinVal = typeof tc.input === 'string' ? tc.input : tc.input == null ? '' : String(tc.input);
    const hasCustomStdin = stdinVal.trim().length > 0;
    const expected = typeof tc.expectedOutput === 'string'
      ? tc.expectedOutput.trim()
      : tc.expectedOutput == null
      ? ''
      : String(tc.expectedOutput).trim();
    const caseMaxPoints =
      typeof tc.scaledMaxPoints === 'number'
        ? tc.scaledMaxPoints
        : Number(tc.points) || 0;
    maxScore += caseMaxPoints;

    let execRes = execCache.get(stdinVal);
    if (!execRes) {
      execRes = await runner(sourceCode, stdinVal);
      execCache.set(stdinVal, execRes);
    }
    if (!primaryResult) {
      primaryResult = execRes;
    }

    let passed = false;
    let failureReason: string | undefined;

    if (execRes.stderr && execRes.stderr.trim()) {
      failureReason = execRes.stderr.trim();
      if (isPythonSyntaxError(failureReason)) {
        hasSyntaxError = true;
      } else {
        hasRuntimeError = true;
      }
    } else {
      const missingLibs = getMissingRequiredLibraries(sourceCode, question, hasCustomStdin);
      if (missingLibs.length > 0) {
        failureReason = `Required library not imported: ${missingLibs.join(', ')}.`;
      } else if (
        requiresMatplotlibFigure(question, tc.description, expected, hasCustomStdin) &&
        execRes.images.length === 0
      ) {
        failureReason = 'Missing chart: Problem requires plotting a visualization with plt.show().';
      } else {
        const outputCheck = verifyDsOutput(
          execRes.stdout,
          expected,
          hasCustomStdin,
          execRes.images.length
        );
        passed = outputCheck.passed;
        failureReason = outputCheck.reason;
      }
    }

    if (passed) {
      passedCount++;
      totalScore += caseMaxPoints;
    }

    results.push({
      testCaseId: tc.id,
      passed,
      actualOutput:
        execRes.stdout.trim() ||
        (execRes.images.length > 0 ? `[Generated ${execRes.images.length} chart(s)]` : ''),
      expectedOutput: expected || 'Chart / Output generated',
      executionTime: 0,
      points: passed ? caseMaxPoints : 0,
      maxPoints: caseMaxPoints,
      error: failureReason,
      isHidden: !!tc.isHidden,
    });
  }

  let overallStatus: DsSuiteEvaluation['overallStatus'] = 'Wrong Answer';
  if (testCases.length > 0 && passedCount === testCases.length) {
    overallStatus = 'Accepted';
  } else if (hasSyntaxError) {
    overallStatus = 'Compilation Error';
  } else if (hasRuntimeError) {
    overallStatus = 'Runtime Error';
  }

  return {
    stdout: primaryResult?.stdout || '',
    stderr: primaryResult?.stderr || '',
    images: primaryResult?.images || [],
    results,
    passedCount,
    totalCount: testCases.length,
    totalScore,
    maxScore,
    hasRuntimeError,
    hasSyntaxError,
    overallStatus,
  };
}
