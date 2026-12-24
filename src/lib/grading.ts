// Authoritative Server-Side Grading Engine
// Executes submitted code against all test cases (including hidden ones)
// Calculates official scores and persists results locally.
// CRITICAL: Does NOT send grades to Brightspace!

import { db } from '@/lib/db';
import { Assignment, Question, TestCase, TestResult, AuthoritativeSubmission } from '@/types';
import { writeFile, mkdir } from 'fs/promises';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';

import { EXECUTION_LANGUAGES, getExecutionConfig } from '@/lib/execution-languages';
import { executeCode } from '@/lib/execution/piston-adapter';
import { evaluateDataScienceTestCases } from '@/lib/ds-grading';
import { normalizeOutput, isDataScienceQuestion } from '@/lib/utils';

const canonicalQuestionId = (id: string): string => String(id || '').replace(/^q_/, '');

/**
 * Aggregates the learner's latest submission scores across every question in an
 * assignment so submitting Question 2 does not overwrite Question 1's score.
 */
export function computeAggregatedAssignmentScore(
  assignmentId: string,
  learnerId: string,
  assignment?: Assignment,
  attemptNumber?: number
): number {
  const allSubmissions = db.getSubmissionsByAssignmentAndLearner(assignmentId, learnerId);
  const submissions =
    typeof attemptNumber === 'number' && attemptNumber >= 1
      ? allSubmissions.filter(s => (s.attemptNumber ?? 1) === attemptNumber)
      : allSubmissions;
  if (submissions.length === 0) return 0;

  const latestByQuestion = new Map<string, AuthoritativeSubmission>();
  for (const sub of submissions) {
    const key = canonicalQuestionId(sub.questionId);
    const prev = latestByQuestion.get(key);
    const subTime = new Date(sub.submittedAt).getTime() || 0;
    const prevTime = prev ? new Date(prev.submittedAt).getTime() || 0 : -1;
    if (!prev || subTime >= prevTime) {
      latestByQuestion.set(key, sub);
    }
  }

  const questions = assignment?.questions || [];
  if (questions.length > 0) {
    const targetMax = Number(assignment?.maxPoints) || 100;
    const rawReq = Number(assignment?.requiredQuestionsCount);
    const isBestKMode = Number.isFinite(rawReq) && rawReq >= 1 && rawReq < questions.length;

    if (isBestKMode) {
      const k = Math.floor(rawReq);
      const ratios = questions.map((aq) => {
        const qMax = Number(aq.points) || 100;
        const latest = latestByQuestion.get(canonicalQuestionId(aq.questionId));
        const earned = Number(latest?.score) || 0;
        return qMax > 0 ? Math.min(1, Math.max(0, earned / qMax)) : 0;
      });
      ratios.sort((a, b) => b - a);
      const topKSum = ratios.slice(0, k).reduce((sum, r) => sum + r, 0);
      return Math.min(targetMax, Math.round((topKSum / k) * targetMax * 10) / 10);
    }

    let rawQuestionPointSum = 0;
    let earnedSum = 0;
    for (const aq of questions) {
      rawQuestionPointSum += Number(aq.points) || 0;
      const latest = latestByQuestion.get(canonicalQuestionId(aq.questionId));
      if (latest) {
        earnedSum += Number(latest.score) || 0;
      }
    }
    const effectiveMax = Number(assignment?.maxPoints) || rawQuestionPointSum || 100;
    if (rawQuestionPointSum <= 0 || rawQuestionPointSum === effectiveMax) {
      return Math.min(effectiveMax, Math.round(earnedSum * 10) / 10);
    }
    return Math.min(effectiveMax, Math.round((earnedSum / rawQuestionPointSum) * effectiveMax * 10) / 10);
  }

  const fallbackSum = Array.from(latestByQuestion.values()).reduce(
    (sum, s) => sum + (Number(s.score) || 0),
    0
  );
  const targetMax = Number(assignment?.maxPoints) || 100;
  return Math.min(targetMax, Math.round(fallbackSum));
}

export interface GradingResult {
  submissionId: string;
  totalScore: number;
  score: number;
  maxScore: number;
  overallScore?: number;
  overallMaxScore?: number;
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
  languageId: number,
  options?: { finalize?: boolean; attemptNumber?: number }
): Promise<GradingResult> {
  const shouldFinalize = options?.finalize !== false;
  const alBefore = db.ensureAssignmentLearner(assignmentId, learnerId);
  const existingUsed =
    typeof alBefore?.attemptsUsed === 'number' && alBefore.attemptsUsed >= 0
      ? Math.floor(alBefore.attemptsUsed)
      : 0;
  const activeAttempt =
    options?.attemptNumber && options.attemptNumber >= 1
      ? Math.floor(options.attemptNumber)
      : existingUsed + 1;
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

  // 1. Evaluate Data Science problems with Python DS runner, or Piston test-case loop
  const testResults: TestResult[] = [];
  let totalScore = 0;
  let passedCount = 0;
  let hasRuntimeError = false;
  let hasSyntaxError = false;
  let hasTimeLimit = false;

  const isDs = isDataScienceQuestion(question);

  if (isDs) {
    const scaledCases = question.testCases.map((tc) => ({
      ...tc,
      scaledMaxPoints:
        rawSumPoints > 0
          ? Math.round(((Number(tc.points) || 0) / rawSumPoints) * questionMaxPoints)
          : Math.round(defaultPerCasePoints),
    }));
    const dsEval = await evaluateDataScienceTestCases(sourceCode, question, scaledCases);
    for (const r of dsEval.results) {
      testResults.push({
        testCaseId: r.testCaseId,
        passed: r.passed,
        actualOutput: r.actualOutput,
        expectedOutput: r.expectedOutput,
        executionTime: r.executionTime,
        points: r.points,
        maxPoints: r.maxPoints,
        error: r.error,
      });
    }
    totalScore = dsEval.totalScore;
    passedCount = dsEval.passedCount;
    hasRuntimeError = dsEval.hasRuntimeError;
    hasSyntaxError = dsEval.hasSyntaxError;
  } else {
    for (let i = 0; i < question.testCases.length; i++) {
      const tc = question.testCases[i];
      const caseMaxPoints = rawSumPoints > 0
        ? Math.round(((Number(tc.points) || 0) / rawSumPoints) * questionMaxPoints)
        : Math.round(defaultPerCasePoints);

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
          attemptNumber: activeAttempt,
          submittedAt: new Date().toISOString(),
          testResults: allResults
        };

        db.createSubmission(submission);

        const aggregatedScore = computeAggregatedAssignmentScore(assignmentId, learnerId, assignment, activeAttempt);
        const assessmentMax = Number(assignment?.maxPoints) || 100;
        const al = db.ensureAssignmentLearner(assignmentId, learnerId);
        if (al) {
          db.updateAssignmentLearner(al.id, {
            status: shouldFinalize ? 'SUBMITTED' : al.status === 'SUBMITTED' ? 'SUBMITTED' : 'IN_PROGRESS',
            score: aggregatedScore,
            attemptsUsed: shouldFinalize ? Math.max(existingUsed + 1, activeAttempt) : existingUsed,
            reviewed: false,
            exported: false
          });
        }

        return {
          submissionId: submissionToken,
          totalScore: 0,
          score: 0,
          maxScore: questionMaxPoints,
          overallScore: aggregatedScore,
          overallMaxScore: assessmentMax,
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
  }

  // Ensure full score if 100% tests pass
  if (totalCases > 0 && passedCount === totalCases) {
    totalScore = questionMaxPoints;
  } else {
    totalScore = Math.min(questionMaxPoints, Math.round(totalScore));
  }

  // Determine overall status
  let overallStatus: 'Accepted' | 'Wrong Answer' | 'Time Limit Exceeded' | 'Runtime Error' | 'Compilation Error' = 'Accepted';
  if (totalCases > 0 && passedCount === question.testCases.length) {
    overallStatus = 'Accepted';
  } else if (hasSyntaxError) {
    overallStatus = 'Compilation Error';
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
    attemptNumber: activeAttempt,
    submittedAt: new Date().toISOString(),
    testResults
  };
  db.createSubmission(submission);

  // 4. Update AssignmentLearner state locally
  // NOTICE: Does NOT call Brightspace grade passback!
  const aggregatedScore = computeAggregatedAssignmentScore(assignmentId, learnerId, assignment, activeAttempt);
  const assessmentMax = Number(assignment?.maxPoints) || 100;
  const al = db.ensureAssignmentLearner(assignmentId, learnerId);
  if (al) {
    db.updateAssignmentLearner(al.id, {
      status: shouldFinalize ? 'SUBMITTED' : al.status === 'SUBMITTED' ? 'SUBMITTED' : 'IN_PROGRESS',
      score: aggregatedScore,
      attemptsUsed: shouldFinalize ? Math.max(existingUsed + 1, activeAttempt) : existingUsed,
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
    overallScore: aggregatedScore,
    overallMaxScore: assessmentMax,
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

