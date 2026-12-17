// Authoritative Server-Side Grading Engine
// Executes submitted code against all test cases (including hidden ones)
// Calculates official scores and persists results locally.
// CRITICAL: Does NOT send grades to Brightspace!

import { db } from '@/lib/db';
import { Question, TestCase, TestResult, AuthoritativeSubmission } from '@/types';
import { writeFile, mkdir } from 'fs/promises';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';

import { EXECUTION_LANGUAGES, getExecutionConfig } from '@/lib/execution-languages';
import { executeCode } from '@/lib/execution/piston-adapter';
import { normalizeOutput, isDataScienceQuestion } from '@/lib/utils';

const PYTHON_DS_URL = process.env.PYTHON_DS_API_URL || 'http://localhost:5000/execute';

export interface GradingResult {
  submissionId: string;
  totalScore: number;
  score: number;
  maxScore: number;
  passedTests: number;
  totalTests: number;
  overallStatus: 'Accepted' | 'Wrong Answer' | 'Time Limit Exceeded' | 'Runtime Error' | 'Compilation Error';
  testResults: Array<{
    testCaseId: string;
    passed: boolean;
    points: number;
    maxPoints: number;
    executionTime?: number;
    error?: string;
    actualOutput?: string; // only for non-hidden tests
    expectedOutput?: string; // only for non-hidden tests
    isHidden: boolean;
  }>;
}

export async function gradeSubmission(
  assignmentId: string,
  questionId: string,
  learnerId: string,
  sourceCode: string,
  languageId: number
): Promise<GradingResult> {
  const question = db.getQuestionById(questionId);
  if (!question) {
    throw new Error(`Question with ID ${questionId} not found`);
  }

  if (!sourceCode || !sourceCode.trim()) {
    throw new Error('Submitted code is empty. Please provide a valid code implementation.');
  }

  const assignment = db.getAssignmentById(assignmentId);
  const targetAssignmentQ = assignment?.questions?.find(q =>
    q.questionId === questionId ||
    q.questionId === question.id ||
    q.questionId.replace(/^q_/, '') === question.id.replace(/^q_/, '')
  );
  const questionMaxPoints = Number(targetAssignmentQ?.points) || Number(assignment?.maxPoints) || 100;

  const language = getExecutionConfig(languageId);
  const submissionToken = `sub_${Date.now()}_${uuidv4().substring(0, 8)}`;
  const workDir = path.join('/tmp', `grading_${submissionToken}`);
  await mkdir(workDir, { recursive: true });

  const sourceFile = path.join(workDir, `Main.${language.extension}`);
  await writeFile(sourceFile, sourceCode);

  const totalCases = question.testCases.length;
  const rawSumPoints = question.testCases.reduce((sum, c) => sum + (Number(c.points) || 0), 0);
  const defaultPerCasePoints = totalCases > 0 ? (questionMaxPoints / totalCases) : 0;

  // 1. First test execution to check compilation and runtime
  const testResults: TestResult[] = [];
  let totalScore = 0;
  let passedCount = 0;
  let hasRuntimeError = false;
  let hasTimeLimit = false;

  const isDs = isDataScienceQuestion(question);

  for (let i = 0; i < question.testCases.length; i++) {
    const tc = question.testCases[i];
    const caseMaxPoints = rawSumPoints > 0
      ? Math.round(((Number(tc.points) || 0) / rawSumPoints) * questionMaxPoints)
      : Math.round(defaultPerCasePoints);

    if (isDs) {
      let stdout = '';
      let stderr = '';
      let images: string[] = [];
      try {
        const dsRes = await fetch(PYTHON_DS_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: sourceCode }),
          cache: 'no-store',
        });
        const dsData = await dsRes.json();
        stdout = dsData.stdout || '';
        stderr = dsData.stderr || '';
        images = Array.isArray(dsData.images) ? dsData.images : [];
      } catch (err) {
        stderr = err instanceof Error ? err.message : 'Python Data Science runner unavailable';
      }

      const expected = (tc.expectedOutput || '').trim();
      const passed =
        !stderr &&
        (expected
          ? stdout.toLowerCase().includes(expected.toLowerCase())
          : images.length > 0 || stdout.trim().length > 0);

      if (passed) {
        totalScore += caseMaxPoints;
        passedCount++;
      } else {
        hasRuntimeError = Boolean(stderr);
      }

      testResults.push({
        testCaseId: tc.id,
        passed,
        actualOutput: stdout.trim() || (images.length > 0 ? `[Generated ${images.length} chart(s)]` : ''),
        expectedOutput: expected || 'Chart / Output generated',
        executionTime: 0,
        points: passed ? caseMaxPoints : 0,
        maxPoints: caseMaxPoints,
        error: stderr || undefined,
      });
      continue;
    }

    const execRes = await executeCode(sourceCode, languageId, tc.input);

    if (execRes.status.id === 6) { // Compilation Error
      const compileError = execRes.compile_output || execRes.stderr || 'Compilation failed';
      const allResults: TestResult[] = question.testCases.map(c => ({
        testCaseId: c.id,
        passed: false,
        actualOutput: '',
        expectedOutput: c.expectedOutput,
        points: 0,
        maxPoints: rawSumPoints > 0 ? Math.round(((Number(c.points) || 0) / rawSumPoints) * questionMaxPoints) : Math.round(defaultPerCasePoints),
        error: compileError
      }));

      const submission: AuthoritativeSubmission = {
        id: submissionToken,
        assignmentId,
        questionId,
        learnerId,
        code: sourceCode,
        languageId,
        status: 'Compilation Error',
        score: 0,
        submittedAt: new Date().toISOString(),
        testResults: allResults
      };

      db.createSubmission(submission);

      const al = db.ensureAssignmentLearner(assignmentId, learnerId);
      if (al) {
        db.updateAssignmentLearner(al.id, {
          status: 'SUBMITTED',
          score: 0,
          reviewed: false,
          exported: false
        });
      }

      return {
        submissionId: submissionToken,
        totalScore: 0,
        score: 0,
        maxScore: questionMaxPoints,
        passedTests: 0,
        totalTests: question.testCases.length,
        overallStatus: 'Compilation Error',
        testResults: question.testCases.map(c => ({
          testCaseId: c.id,
          passed: false,
          points: 0,
          maxPoints: rawSumPoints > 0 ? Math.round(((Number(c.points) || 0) / rawSumPoints) * questionMaxPoints) : Math.round(defaultPerCasePoints),
          error: 'Compilation Error',
          isHidden: !!c.isHidden
        }))
      };
    }

    const actual = normalizeOutput(execRes.stdout || '');
    const expected = normalizeOutput(tc.expectedOutput);
    const passed = (execRes.status.id === 3) && (actual === expected);

    if (passed) {
      totalScore += caseMaxPoints;
      passedCount++;
    } else if (execRes.status.id === 5) {
      hasTimeLimit = true;
    } else if (execRes.status.id !== 3) {
      hasRuntimeError = true;
    }

    testResults.push({
      testCaseId: tc.id,
      passed,
      actualOutput: actual,
      expectedOutput: expected,
      executionTime: parseFloat(execRes.time || '0'),
      points: passed ? caseMaxPoints : 0,
      maxPoints: caseMaxPoints,
      error: execRes.status.id !== 3 ? (execRes.stderr || 'Execution failed') : undefined
    });
  }

  // Ensure full score if 100% tests pass
  if (passedCount === totalCases) {
    totalScore = questionMaxPoints;
  } else {
    totalScore = Math.min(questionMaxPoints, Math.round(totalScore));
  }

  // Determine overall status
  let overallStatus: 'Accepted' | 'Wrong Answer' | 'Time Limit Exceeded' | 'Runtime Error' | 'Compilation Error' = 'Accepted';
  if (passedCount === question.testCases.length) {
    overallStatus = 'Accepted';
  } else if (hasTimeLimit) {
    overallStatus = 'Time Limit Exceeded';
  } else if (hasRuntimeError) {
    overallStatus = 'Runtime Error';
  } else {
    overallStatus = 'Wrong Answer';
  }

  // 3. Persist official submission in DB
  const submission: AuthoritativeSubmission = {
    id: submissionToken,
    assignmentId,
    questionId,
    learnerId,
    code: sourceCode,
    languageId,
    status: overallStatus,
    score: totalScore,
    submittedAt: new Date().toISOString(),
    testResults
  };
  db.createSubmission(submission);

  // 4. Update AssignmentLearner state locally
  // NOTICE: Does NOT call Brightspace grade passback!
  const al = db.ensureAssignmentLearner(assignmentId, learnerId);
  if (al) {
    db.updateAssignmentLearner(al.id, {
      status: 'SUBMITTED',
      score: totalScore,
      reviewed: false,
      exported: false
    });
  }

  // 5. Return sanitized result for learner (hide hidden test case details)
  return {
    submissionId: submissionToken,
    totalScore,
    score: totalScore,
    maxScore: questionMaxPoints,
    passedTests: passedCount,
    totalTests: question.testCases.length,
    overallStatus,
    testResults: testResults.map(tr => {
      const tc = question.testCases.find(c => c.id === tr.testCaseId);
      const isHidden = !!tc?.isHidden;

      return {
        testCaseId: tr.testCaseId,
        passed: tr.passed,
        points: tr.points,
        maxPoints: tr.maxPoints,
        executionTime: tr.executionTime,
        error: isHidden ? undefined : tr.error,
        actualOutput: isHidden ? undefined : tr.actualOutput,
        expectedOutput: isHidden ? undefined : tr.expectedOutput,
        isHidden
      };
    })
  };
}

