'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { Editor } from '@monaco-editor/react';
import { motion } from 'framer-motion';
import { Assignment, AssignmentLearner, Language, ProctoringEventType, Question } from '@/types';
import { sampleQuestions } from '@/store/questionStore';
import { Button } from '@/components/ui/button';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { useTheme } from '@/components/ThemeProvider';
import { getMonacoLanguage, LANGUAGES, getLanguageById } from '@/config/languages';
import { isDataScienceQuestion as checkDataScienceQuestion, getEffectiveDueDateInfo, getAttemptSummary } from '@/lib/utils';
import { 
  ArrowLeft, 
  Play, 
  Send, 
  Zap, 
  Code2, 
  Award, 
  ShieldCheck, 
  Clock, 
  MemoryStick,
  Settings,
  Bug,
  MessageSquare,
  Lock,
  Camera,
  AlertTriangle,
  CheckCircle,
  Eye,
  Columns,
  Terminal,
  ChevronDown,
  ChevronUp,
  Trash2,
  LogOut,
  Layers,
  Monitor,
  RotateCcw
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useEditorPreferences, getEffectiveEditorTheme } from '@/hooks/useEditorPreferences';
import EditorSettingsModal from '@/components/EditorSettingsModal';
import DebugModal from '@/components/DebugModal';
import { registerMonacoThemes } from '@/lib/monaco-themes';
import WebPreview from '@/components/WebPreview';
import DataScienceNotebook from '@/components/DataScienceNotebook';
import SqlResultTable from '@/components/SqlResultTable';
import ResizableSplitPane from '@/components/ui/ResizableSplitPane';
import ProblemDescriptionRenderer from '@/components/ProblemDescriptionRenderer';
import { useCameraProctoring } from '@/hooks/useCameraProctoring';
import { useSessionRecording } from '@/hooks/useSessionRecording';
import { useKioskMode } from '@/hooks/useKioskMode';
import ProctoringPreCheckModal from '@/components/ProctoringPreCheckModal';
import FloatingCameraWidget from '@/components/FloatingCameraWidget';
import ViolationWarningModal from '@/components/ViolationWarningModal';

interface LearnerAssignmentSolverProps {
  assignment: Assignment;
  learnerId: string;
  onBack: () => void;
  onOpenCommunity?: (questionId: string, questionTitle: string) => void;
  isDirectLaunch?: boolean;
}

export default function LearnerAssignmentSolver({
  assignment,
  learnerId,
  onBack,
  onOpenCommunity,
  isDirectLaunch = false
}: LearnerAssignmentSolverProps) {
  const { setTheme, resolvedTheme } = useTheme();
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isDebugOpen, setIsDebugOpen] = useState(false);
  const { preferences, updatePreference } = useEditorPreferences();

  const [activeQuestionIndex, setActiveQuestionIndex] = useState(0);
  const [selectedLanguage, setSelectedLanguage] = useState<Language>(() => getLanguageById(71) || LANGUAGES[0]);
  const [code, setCode] = useState<string>('');
  const [sampleInput, setSampleInput] = useState<string>('');
  const [runOutput, setRunOutput] = useState<{ 
    stdout?: string | null; 
    stderr?: string | null; 
    images?: string[];
    status?: string;
    overallStatus?: string;
    passedTests?: number;
    totalTests?: number;
    testResults?: Array<{
      id: string;
      passed: boolean;
      input: string;
      expectedOutput: string;
      actualOutput: string;
      error?: string;
      time?: number;
    }>;
  } | null>(null);
  const [selectedTestCaseTab, setSelectedTestCaseTab] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [latestScore, setLatestScore] = useState<number | null>(null);
  const [savedQuestionStates, setSavedQuestionStates] = useState<
    Record<string, { score: number; maxScore: number; overallStatus: string }>
  >({});
  const [runningOverallScore, setRunningOverallScore] = useState<number | null>(null);
  const codeDraftsRef = useRef<Record<string, string>>({});
  const editedQuestionsRef = useRef<Record<string, { sourceCode: string; languageId: number }>>({});
  const [submissionFeedback, setSubmissionFeedback] = useState<{
    score: number;
    totalScore?: number;
    maxScore: number;
    passedTests: number;
    totalTests: number;
    overallStatus: string;
    testResults?: Array<{ passed: boolean; points: number; maxPoints: number; isHidden: boolean }>;
  } | null>(null);
  const [showReviewMode, setShowReviewMode] = useState(false);
  const [webModeView, setWebModeView] = useState<'code' | 'preview' | 'split'>('code');
  const [isOutputDrawerOpen, setIsOutputDrawerOpen] = useState(false);
  const [solverPaneMode, setSolverPaneMode] = useState<'split' | 'left' | 'right'>('split');
  const [learnerRecordState, setLearnerRecordState] = useState<AssignmentLearner | undefined>(() =>
    assignment.learners?.find(l => l.learnerId === learnerId) || assignment.learners?.[0]
  );
  const [isStartingRetake, setIsStartingRetake] = useState(false);

  useEffect(() => {
    setLearnerRecordState(assignment.learners?.find(l => l.learnerId === learnerId) || assignment.learners?.[0]);
  }, [assignment.id, assignment.learners, learnerId]);

  const currentAssignmentQuestion = assignment.questions?.[activeQuestionIndex];

  // Robust Question Resolver: ensures title & full description always load
  const [resolvedQuestion, setResolvedQuestion] = useState<Question | undefined>(() => {
    if (currentAssignmentQuestion?.question) return currentAssignmentQuestion.question;
    const qId = currentAssignmentQuestion?.questionId;
    if (!qId) return undefined;
    return sampleQuestions.find(sq => sq.id === qId || `q_${sq.id}` === qId || sq.id === qId.replace(/^q_/, ''));
  });

  useEffect(() => {
    if (currentAssignmentQuestion?.question) {
      setResolvedQuestion(currentAssignmentQuestion.question);
    } else if (currentAssignmentQuestion?.questionId) {
      const qId = currentAssignmentQuestion.questionId;
      const stripped = qId.replace(/^q_/, '');
      const found = sampleQuestions.find(sq => sq.id === qId || sq.id === stripped || `q_${sq.id}` === qId);
      if (found) {
        setResolvedQuestion(found);
      } else {
        fetch(`/compiler/api/questions/${qId}`)
          .then(res => res.ok ? res.json() : null)
          .then(data => { if (data) setResolvedQuestion(data); })
          .catch(() => {});
      }
    }
  }, [currentAssignmentQuestion, activeQuestionIndex]);

  const question = resolvedQuestion || currentAssignmentQuestion?.question;
  const allowedLanguages = currentAssignmentQuestion?.allowedLanguages || question?.supportedLanguages;

  const isWebMode = selectedLanguage.id === 100 || selectedLanguage.extension === 'html';
  const isSqlMode = selectedLanguage.id === 82 || selectedLanguage.extension === 'sql';

  const getStarterCodeForAssignment = (questionTitle: string | undefined, languageId: number): string => {
    const title = questionTitle?.toLowerCase() || '';

    // Python (71)
    if (languageId === 71) {
      if (title.includes('two sum')) {
        return `def two_sum(nums, target):
    # Write your solution here
    pass

# Read input
import json
try:
    nums = json.loads(input().strip())
    target = int(input().strip())
    result = two_sum(nums, target)
    print(json.dumps(result))
except Exception:
    pass
`;
      }
      if (title.includes('palindrome')) {
        return `def is_palindrome(x):
    # Write your solution here
    pass

try:
    x = int(input().strip())
    print(str(is_palindrome(x)).lower())
except Exception:
    pass
`;
      }
      return `# Write your Python solution below
import sys

def solve():
    # Read input from stdin and write output to stdout
    pass

if __name__ == '__main__':
    solve()
`;
    }

    // JavaScript (Node.js) (63)
    if (languageId === 63) {
      if (title.includes('two sum')) {
        return `function twoSum(nums, target) {
    // Write your solution here
    return [];
}

const fs = require('fs');
try {
    const lines = fs.readFileSync(0, 'utf-8').trim().split('\\n');
    if (lines.length >= 2) {
        const nums = JSON.parse(lines[0]);
        const target = parseInt(lines[1]);
        console.log(JSON.stringify(twoSum(nums, target)));
    }
} catch (e) {}
`;
      }
      if (title.includes('palindrome')) {
        return `function isPalindrome(x) {
    // Write your solution here
    return false;
}

const fs = require('fs');
try {
    const input = fs.readFileSync(0, 'utf-8').trim();
    if (input) {
        console.log(isPalindrome(parseInt(input)));
    }
} catch (e) {}
`;
      }
      return `// Write your JavaScript solution below
const fs = require('fs');

function solve() {
    // Read input from stdin and write output to stdout
}

solve();
`;
    }

    // TypeScript (74)
    if (languageId === 74) {
      return `// Write your TypeScript solution below
function solve(): void {
    // Read input from stdin and write output to stdout
}

solve();
`;
    }

    // Java (62)
    if (languageId === 62) {
      return `import java.util.*;

public class Main {
    public static void main(String[] args) {
        Scanner scanner = new Scanner(System.in);
        // Write your solution here
    }
}
`;
    }

    // C++ (54)
    if (languageId === 54) {
      return `#include <iostream>
using namespace std;

int main() {
    // Write your solution here
    return 0;
}
`;
    }

    // C (50)
    if (languageId === 50) {
      return `#include <stdio.h>

int main() {
    // Write your solution here
    return 0;
}
`;
    }

    // HTML / CSS / JS (100)
    if (languageId === 100) {
      return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${questionTitle || 'Interactive Preview'}</title>
  <style>
    body {
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      padding: 1.5rem;
      background: #f8fafc;
      color: #0f172a;
    }
    .container {
      background: white;
      padding: 1.5rem;
      border-radius: 12px;
      box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1);
      max-width: 480px;
    }
  </style>
</head>
<body>
  <div class="container">
    <h2>${questionTitle || 'Solution'}</h2>
    <p>Build your UI implementation here.</p>
  </div>

  <script>
    console.log('Solution loaded.');
  </script>
</body>
</html>
`;
    }

    // SQL (82)
    if (languageId === 82) {
      return `-- SQL Solution for: ${questionTitle || 'Database Query'}
SELECT * FROM table_name;
`;
    }

    const lang = getLanguageById(languageId);
    return lang?.defaultCode || `// Write your solution here\n`;
  };

  // Sync selected language when question changes if question or assignment restricts languages
  useEffect(() => {
    if (allowedLanguages && allowedLanguages.length > 0) {
      if (!allowedLanguages.includes(selectedLanguage.id)) {
        const fallbackLang = getLanguageById(allowedLanguages[0]);
        if (fallbackLang) {
          setSelectedLanguage(fallbackLang);
        }
      }
    }
  }, [allowedLanguages, selectedLanguage.id]);

  const isMultiQuestion = (assignment.questions?.length || 0) > 1;
  const effectiveRequiredCount =
    assignment.requiredQuestionsCount &&
    assignment.requiredQuestionsCount >= 1 &&
    assignment.requiredQuestionsCount < (assignment.questions?.length || 1)
      ? assignment.requiredQuestionsCount
      : assignment.questions?.length || 1;
  const hasPartialChoiceRule = isMultiQuestion && effectiveRequiredCount < (assignment.questions?.length || 1);

  const handleCodeChange = (newVal: string) => {
    setCode(newVal);
    const curQ = question;
    if (curQ?.id) {
      const draftKey = `${curQ.id}::${selectedLanguage.id}`;
      codeDraftsRef.current[draftKey] = newVal;
      editedQuestionsRef.current[curQ.id] = {
        sourceCode: newVal,
        languageId: selectedLanguage.id,
      };
    }
  };

  useEffect(() => {
    if (question?.sampleInput) {
      setSampleInput(question.sampleInput);
    }
    const langId = selectedLanguage?.id || 71;
    const draftKey = question?.id ? `${question.id}::${langId}` : '';
    const savedDraft = draftKey ? codeDraftsRef.current[draftKey] : undefined;
    const starter = getStarterCodeForAssignment(question?.title, langId);
    setCode(savedDraft !== undefined ? savedDraft : starter);
    setRunOutput(null);
  }, [activeQuestionIndex, question, selectedLanguage]);

  const handleRunSample = async () => {
    if (!code || !code.trim()) {
      toast.error('Please write some code before running tests.');
      return;
    }
    setIsRunning(true);
    setRunOutput(null);
    setSelectedTestCaseTab(0);
    const toastId = toast.loading('Running code against test cases...');

    // Extract visible sample test cases for real LeetCode-style verification
    const sampleCases = (question?.testCases && question.testCases.length > 0)
      ? question.testCases.filter(tc => !tc.isHidden).map((tc, idx) => ({
          id: tc.id || `tc_${idx + 1}`,
          input: tc.input || '',
          expectedOutput: tc.expectedOutput || ''
        }))
      : (question?.sampleInput || question?.sampleOutput)
      ? [{
          id: 'sample_1',
          input: question.sampleInput || '',
          expectedOutput: question.sampleOutput || ''
        }]
      : [];

    try {
      const isDataScienceQuestion = checkDataScienceQuestion(question);

      if (isDataScienceQuestion) {
        const res = await fetch('/compiler/api/notebook/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code,
            stdin: sampleInput,
            questionTitle: question?.title,
            questionDescription: question?.description,
            category: question?.category,
            tags: question?.tags,
            testCases: sampleCases.length > 0 ? sampleCases : undefined,
          }),
        });
        const dsData = await res.json();
        if (!res.ok) throw new Error(dsData.error || dsData.stderr || 'Execution failed');

        const mappedTestResults = Array.isArray(dsData.testResults)
          ? dsData.testResults.map((tr: { testCaseId: string; passed: boolean; expectedOutput?: string; actualOutput?: string; error?: string; executionTime?: number }, idx: number) => ({
              id: tr.testCaseId || sampleCases[idx]?.id || `tc_${idx + 1}`,
              passed: Boolean(tr.passed),
              input: sampleCases[idx]?.input || '',
              expectedOutput: tr.expectedOutput || sampleCases[idx]?.expectedOutput || '',
              actualOutput: tr.actualOutput || '',
              error: tr.error,
              time: tr.executionTime,
            }))
          : undefined;

        const derivedStatus = dsData.overallStatus || (dsData.stderr ? 'Runtime Error' : 'Accepted');
        setRunOutput({
          stdout: dsData.stdout || '',
          stderr: dsData.stderr || '',
          images: Array.isArray(dsData.images) ? dsData.images : [],
          status: dsData.stderr ? 'Error' : derivedStatus,
          overallStatus: derivedStatus,
          passedTests: dsData.passedTests,
          totalTests: dsData.totalTests,
          testResults: mappedTestResults,
        });
        setIsOutputDrawerOpen(true);
        if (dsData.stderr) {
          toast.error('Execution error', { id: toastId });
        } else if (mappedTestResults && derivedStatus === 'Wrong Answer') {
          toast.error(`Wrong Answer: ${dsData.passedTests || 0}/${dsData.totalTests || 0} sample cases passed`, { id: toastId });
        } else if (mappedTestResults && derivedStatus === 'Accepted') {
          toast.success(`All ${dsData.totalTests || 1} sample cases passed!`, { id: toastId });
        } else {
          toast.success('Data Science cell executed', { id: toastId });
        }
        return;
      }

      const res = await fetch('/compiler/api/code/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceCode: code,
          languageId: selectedLanguage.id,
          stdin: sampleInput,
          testCases: sampleCases.length > 0 ? sampleCases : undefined
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Execution failed');

      setRunOutput(data);
      if (isWebMode) {
        setWebModeView('preview');
      } else {
        setIsOutputDrawerOpen(true);
      }

      if (data.overallStatus === 'Accepted') {
        toast.success(`All ${data.totalTests || 1} test cases passed!`, { id: toastId });
      } else if (data.overallStatus === 'Wrong Answer') {
        toast.error(`Wrong Answer: ${data.passedTests || 0}/${data.totalTests || 0} test cases passed`, { id: toastId });
      } else if (data.overallStatus === 'Compilation Error') {
        toast.error('Compilation Error: Please check your syntax', { id: toastId });
      } else {
        toast.success(isWebMode ? 'Preview updated!' : 'Run complete!', { id: toastId });
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Execution failed', { id: toastId });
    } finally {
      setIsRunning(false);
    }
  };

  // Refs to avoid stale closures in timeouts and kiosk callbacks
  const codeRef = useRef(code);
  codeRef.current = code;

  const questionRef = useRef(question);
  questionRef.current = question;

  const selectedLanguageRef = useRef(selectedLanguage);
  selectedLanguageRef.current = selectedLanguage;

  const isSubmittingRef = useRef(isSubmitting);
  isSubmittingRef.current = isSubmitting;

  const handleSaveOrSubmitProblem = async () => {
    const curQ = questionRef.current;
    if (!curQ || isSubmittingRef.current) return;

    if (!codeRef.current || !codeRef.current.trim()) {
      toast.error('Cannot submit empty code! Please write your solution first.');
      return;
    }

    setIsSubmitting(true);
    const toastId = toast.loading(
      isMultiQuestion
        ? `Grading Problem ${activeQuestionIndex + 1}...`
        : 'Evaluating authoritative test cases...'
    );

    try {
      const res = await fetch(`/compiler/api/assignments/${assignment.id}/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': learnerId,
          'x-user-role': 'LEARNER'
        },
        body: JSON.stringify({
          questionId: curQ.id,
          sourceCode: codeRef.current,
          languageId: selectedLanguageRef.current.id,
          finalize: !isMultiQuestion,
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Submission failed');

      const resultScore = data.result?.score ?? data.result?.totalScore ?? 0;
      const resultMax = data.result?.maxScore ?? assignment.maxPoints ?? 100;
      const overallScore = data.result?.overallScore ?? resultScore;
      const overallMax = data.result?.overallMaxScore ?? assignment.maxPoints ?? 100;

      if (isMultiQuestion) {
        setSavedQuestionStates((prev) => ({
          ...prev,
          [curQ.id]: {
            score: resultScore,
            maxScore: resultMax,
            overallStatus: data.result?.overallStatus || 'Evaluated',
          },
        }));
        delete editedQuestionsRef.current[curQ.id];
        setRunningOverallScore(overallScore);
        toast.success(
          `P${activeQuestionIndex + 1} saved (${data.result?.passedTests ?? 0}/${data.result?.totalTests ?? 0} tests)! Overall: ${overallScore}/${overallMax} marks`,
          { id: toastId }
        );
        return;
      }

      if (data.learnerRecord) {
        setLearnerRecordState(data.learnerRecord);
      }
      setLatestScore(resultScore);
      setSubmissionFeedback({
        ...data.result,
        score: resultScore,
        maxScore: resultMax
      });
      stopRecording();
      stopCamera();
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      toast.success('Submitted successfully! Score stored locally.', { id: toastId });

      // Capture submission snapshot if camera proctoring is enabled
      if (isSecurityEnabled && proctoringConfig?.enableCamera) {
        try {
          const finalFrame = captureFrame();
          if (finalFrame) {
            fetch('/compiler/api/proctoring/violation', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                assignmentId: assignment.id,
                learnerId,
                eventType: 'SUBMISSION_COMPLETE',
                severity: 'INFO',
                snapshotBase64: finalFrame,
                notes: `Assessment successfully submitted with score ${resultScore}/${resultMax}`
              })
            }).catch(() => {});
          }
        } catch {}
      }

      // Clean up proctoring & exit fullscreen once submitted
      stopCamera();
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }

      // Record Streak for this learner
      const isFullScore = resultScore >= resultMax && resultMax > 0;
      fetch('/compiler/api/users/streak', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'x-user-id': learnerId,
          'x-user-role': 'LEARNER'
        },
        body: JSON.stringify({ isSolved: isFullScore })
      }).catch(() => {});

      // Clear timed exam state on successful submission
      if (typeof window !== 'undefined') {
        localStorage.removeItem(`exam_start_${assignment.id}_${learnerId}`);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Submission failed', { id: toastId });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFinishAssessment = async () => {
    if (isSubmittingRef.current) return;

    const batchSubmissions = Object.entries(editedQuestionsRef.current)
      .filter(([, draft]) => Boolean(draft.sourceCode && draft.sourceCode.trim()))
      .map(([questionId, draft]) => ({
        questionId,
        sourceCode: draft.sourceCode,
        languageId: draft.languageId,
      }));

    const alreadySavedCount = Object.keys(savedQuestionStates).length;
    if (batchSubmissions.length === 0 && alreadySavedCount === 0) {
      if (!codeRef.current || !codeRef.current.trim()) {
        toast.error('Write a solution for at least one problem before finishing.');
        return;
      }
      const curQ = questionRef.current;
      if (curQ) {
        batchSubmissions.push({
          questionId: curQ.id,
          sourceCode: codeRef.current,
          languageId: selectedLanguageRef.current.id,
        });
      }
    }

    setIsSubmitting(true);
    const toastId = toast.loading('Evaluating & submitting final assessment...');

    try {
      const res = await fetch(`/compiler/api/assignments/${assignment.id}/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': learnerId,
          'x-user-role': 'LEARNER'
        },
        body: JSON.stringify({
          submissions: batchSubmissions,
          finalize: true,
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Final submission failed');

      if (data.learnerRecord) {
        setLearnerRecordState(data.learnerRecord);
      }
      const finalScore = data.result?.overallScore ?? data.result?.score ?? 0;
      const finalMax = data.result?.overallMaxScore ?? assignment.maxPoints ?? 100;
      setLatestScore(finalScore);
      setSubmissionFeedback({
        ...data.result,
        score: finalScore,
        maxScore: finalMax,
      });

      stopRecording();
      stopCamera();
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }

      if (isSecurityEnabled && proctoringConfig?.enableCamera) {
        try {
          const finalFrame = captureFrame();
          if (finalFrame) {
            fetch('/compiler/api/proctoring/violation', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                assignmentId: assignment.id,
                learnerId,
                eventType: 'SUBMISSION_COMPLETE',
                severity: 'INFO',
                snapshotBase64: finalFrame,
                notes: `Assessment completed with score ${finalScore}/${finalMax}`
              })
            }).catch(() => {});
          }
        } catch {}
      }

      if (typeof window !== 'undefined') {
        localStorage.removeItem(`exam_start_${assignment.id}_${learnerId}`);
      }
      toast.success(`Assessment submitted! Score: ${finalScore}/${finalMax} marks`, { id: toastId });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Final submission failed', { id: toastId });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Proctoring & Kiosk Security Logic
  const proctoringConfig = assignment.proctoringConfig;
  const isSecurityEnabled = Boolean(
    proctoringConfig &&
      (proctoringConfig.enableCamera ||
        proctoringConfig.enableKiosk ||
        proctoringConfig.requireScreenShare)
  );
  const [isPreCheckDone, setIsPreCheckDone] = useState(!isSecurityEnabled);

  // Timed Assessment Logic
  const isTimed = Boolean(assignment.durationMinutes && assignment.durationMinutes > 0);
  const durationSeconds = (assignment.durationMinutes || 0) * 60;
  const timerStorageKey = `exam_start_${assignment.id}_${learnerId}`;

  // Check if exam already started previously
  const [hasStartedExam, setHasStartedExam] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (!isTimed && !isSecurityEnabled) return true;
    return Boolean(localStorage.getItem(timerStorageKey));
  });

  const [timeRemaining, setTimeRemaining] = useState<number>(() => {
    if (!isTimed) return 0;
    if (typeof window === 'undefined') return durationSeconds;
    const storedStart = localStorage.getItem(timerStorageKey);
    if (!storedStart) return durationSeconds;
    const elapsed = Math.floor((Date.now() - Number(storedStart)) / 1000);
    return Math.max(0, durationSeconds - elapsed);
  });

  const formatTime = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    if (h > 0) {
      return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const handleStartTimedExam = () => {
    if (typeof window !== 'undefined') {
      localStorage.setItem(timerStorageKey, Date.now().toString());
    }
    setTimeRemaining(durationSeconds);
    warned5MinRef.current = false;
    warned1MinRef.current = false;
    setHasStartedExam(true);
  };

  // Camera Proctoring Hook
  const {
    videoRef,
    stream,
    isStreaming,
    cameraError,
    startCamera,
    stopCamera,
    captureFrame
  } = useCameraProctoring({
    assignmentId: assignment.id,
    learnerId,
    enabled: isPreCheckDone && (proctoringConfig?.enableCamera || false),
    snapshotIntervalSeconds: proctoringConfig?.snapshotIntervalSeconds ?? 30,
    enableAttentionMonitoring: proctoringConfig?.enableAttentionMonitoring ?? true
  });

  // Continuous Full-Session Video Recording (Webcam + Pre-approved Exam Screen)
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const recordingSessionId = `proc_${assignment.id}_${learnerId}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  const { stopRecording } = useSessionRecording({
    sessionId: recordingSessionId,
    learnerId,
    webcamStream: stream,
    screenStream,
    enabled: isPreCheckDone && isSecurityEnabled,
    onScreenShareStopped: () => {
      if (isPreCheckDone && !submissionFeedback && proctoringConfig?.requireScreenShare) {
        handleViolation('TAB_SWITCH', 'CRITICAL', 'Screen sharing was stopped during the exam.');
      }
    },
  });

  const handleSafeExit = () => {
    setIsViolationModalOpen(false);
    stopRecording();
    stopCamera();
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    onBack();
  };

  // Interactive Violation Warning Modal States
  const [isViolationModalOpen, setIsViolationModalOpen] = useState(false);
  const [lastViolationReason, setLastViolationReason] = useState('');
  const [isLimitReached, setIsLimitReached] = useState(false);

  // Handle recorded violations from Kiosk or camera events
  const handleViolation = useCallback(
    async (eventType: ProctoringEventType, severity: 'WARNING' | 'CRITICAL', message: string) => {
      // Pop open the warning modal for learner attention
      setLastViolationReason(message);
      setIsViolationModalOpen(true);

      // Defer frame capture slightly so canvas encoding doesn't block UI thread during Esc/Alt+Tab
      setTimeout(async () => {
        let frameBase64: string | null = null;
        try {
          frameBase64 = captureFrame();
        } catch {}

        try {
          await fetch('/compiler/api/proctoring/violation', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              assignmentId: assignment.id,
              learnerId,
              eventType,
              severity,
              snapshotBase64: frameBase64,
              notes: message
            })
          });
        } catch (err) {
          console.warn('[Proctoring Solver] Violation sync error:', err);
        }
      }, 60);
    },
    [assignment.id, learnerId, captureFrame]
  );

  // Automatically execute test evaluation and submission when violation limit reached or time expires
  const triggerAutoSubmit = useCallback(async (reason: string = 'Security violation limit reached (3/3)') => {
    if (isSubmittingRef.current) return;
    const curQ = questionRef.current;
    if (!curQ) return;

    setIsSubmitting(true);
    if (reason.toLowerCase().includes('violation')) {
      setIsLimitReached(true);
      setIsViolationModalOpen(true);
    }

    if (typeof window !== 'undefined') {
      localStorage.removeItem(timerStorageKey);
    }

    // Capture auto-submit snapshot if camera proctoring is enabled
    if (isSecurityEnabled && proctoringConfig?.enableCamera) {
      try {
        const autoFrame = captureFrame();
        if (autoFrame) {
          fetch('/compiler/api/proctoring/violation', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              assignmentId: assignment.id,
              learnerId,
              eventType: 'AUTO_SUBMIT_CAPTURED',
              severity: 'WARNING',
              snapshotBase64: autoFrame,
              notes: `Auto-submitted due to: ${reason}`
            })
          }).catch(() => {});
        }
      } catch (e) {}
    }

    // Stop camera and release fullscreen immediately
    stopCamera();
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }

    const toastId = toast.loading(`${reason}. Auto-submitting test...`);

    try {
      const batchDrafts = Object.entries(editedQuestionsRef.current)
        .filter(([, draft]) => Boolean(draft.sourceCode && draft.sourceCode.trim()))
        .map(([questionId, draft]) => ({
          questionId,
          sourceCode: draft.sourceCode,
          languageId: draft.languageId,
        }));

      const res = await fetch(`/compiler/api/assignments/${assignment.id}/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': learnerId,
          'x-user-role': 'LEARNER'
        },
        body: JSON.stringify(
          isMultiQuestion && batchDrafts.length > 0
            ? { submissions: batchDrafts, finalize: true }
            : {
                questionId: curQ.id,
                sourceCode: codeRef.current,
                languageId: selectedLanguageRef.current.id,
                finalize: true,
              }
        )
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Auto-submission failed');

      if (data.learnerRecord) {
        setLearnerRecordState(data.learnerRecord);
      }
      const finalScore = data.result?.overallScore ?? data.result?.score ?? 0;
      const finalMax = data.result?.overallMaxScore ?? data.result?.maxScore ?? assignment.maxPoints ?? 100;
      setLatestScore(finalScore);
      setSubmissionFeedback({
        ...data.result,
        score: finalScore,
        maxScore: finalMax,
      });
      stopRecording();
      toast.success('Assessment auto-submitted successfully!', { id: toastId });

      // Mark proctoring session as TERMINATED_VIOLATION or COMPLETED
      fetch('/compiler/api/proctoring/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignmentId: assignment.id,
          learnerId,
          status: reason.toLowerCase().includes('violation') ? 'TERMINATED_VIOLATION' : 'COMPLETED'
        })
      }).catch(() => {});

    } catch (err: unknown) {
      console.error('Auto submit error:', err);
      toast.error(err instanceof Error ? err.message : 'Auto-submission failed', { id: toastId });
    } finally {
      setIsSubmitting(false);
    }
  }, [assignment.id, assignment.maxPoints, isMultiQuestion, learnerId, stopCamera, timerStorageKey]);

  const handleLimitExceeded = useCallback(() => {
    setIsLimitReached(true);
    setIsViolationModalOpen(true);

    toast.error('Maximum security violation limit reached (3/3)! Exam auto-submitting now...', {
      duration: 8000
    });

    // Automatically trigger test submission after a short visual pause
    setTimeout(() => {
      triggerAutoSubmit();
    }, 800);
  }, [triggerAutoSubmit]);

  const handleAcknowledgeViolation = async () => {
    setIsViolationModalOpen(false);
    if (proctoringConfig?.enableKiosk) {
      await enterFullscreen();
    }
  };

  const { violationCount, enterFullscreen } = useKioskMode({
    enabled: proctoringConfig?.enableKiosk || false,
    isActive: isPreCheckDone && !submissionFeedback,
    violationLimit: proctoringConfig?.violationLimit || 3,
    onViolation: handleViolation,
    onLimitExceeded: handleLimitExceeded
  });

  const handleConsentAndStart = async () => {
    if (isTimed && typeof window !== 'undefined') {
      const stored = localStorage.getItem(timerStorageKey);
      if (!stored) {
        localStorage.setItem(timerStorageKey, Date.now().toString());
      }
      setHasStartedExam(true);
    }

    try {
      await fetch('/compiler/api/proctoring/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignmentId: assignment.id,
          learnerId,
          consentAcceptedAt: new Date().toISOString()
        })
      });
    } catch (err) {
      console.warn('[PreCheck] Session create error:', err);
    }

    if (proctoringConfig?.enableKiosk) {
      await enterFullscreen();
    }
    setIsPreCheckDone(true);

    // Capture initial entry snapshot immediately upon starting exam
    if (isSecurityEnabled && proctoringConfig?.enableCamera) {
      setTimeout(async () => {
        try {
          const initialFrame = captureFrame();
          if (initialFrame) {
            await fetch('/compiler/api/proctoring/violation', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                assignmentId: assignment.id,
                learnerId,
                eventType: 'SESSION_START',
                severity: 'INFO',
                snapshotBase64: initialFrame,
                notes: 'Learner completed pre-check and entered exam session'
              })
            });
          }
        } catch (err) {
          console.warn('[Proctoring] Entry snapshot error:', err);
        }
      }, 500);
    }
  };

  // Live Countdown Timer Interval
  const warned5MinRef = useRef(false);
  const warned1MinRef = useRef(false);

  useEffect(() => {
    if (!isTimed || !hasStartedExam || submissionFeedback || isSubmitting) return;

    const interval = setInterval(() => {
      const storedStart = localStorage.getItem(timerStorageKey);
      if (!storedStart) return;

      const elapsed = Math.floor((Date.now() - Number(storedStart)) / 1000);
      const remaining = Math.max(0, durationSeconds - elapsed);
      setTimeRemaining(remaining);

      // 5-minute warning alert (only if duration > 5 mins and crossing 300s mark)
      if (durationSeconds > 300 && remaining <= 300 && remaining >= 290 && !warned5MinRef.current) {
        warned5MinRef.current = true;
        toast('⚠️ 5 minutes remaining! Finish your code and prepare to submit.', {
          icon: '⏳',
          duration: 6000
        });
      }

      // 1-minute warning alert (only when crossing 60s mark)
      if (remaining <= 60 && remaining >= 52 && !warned1MinRef.current) {
        warned1MinRef.current = true;
        toast.error('🚨 1 minute remaining! Final auto-submission will trigger shortly.', {
          duration: 6000
        });
      }

      // Time expired! Auto-submit
      if (remaining === 0) {
        clearInterval(interval);
        toast.error('⏱️ Time has expired! Automatically submitting your solution...', {
          duration: 8000
        });
        triggerAutoSubmit('Exam time limit expired (00:00)');
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [isTimed, hasStartedExam, durationSeconds, timerStorageKey, submissionFeedback, isSubmitting, triggerAutoSubmit]);

  // Left Panel (Description, Constraints, Sample Inputs, Scores)
  const leftPanel = (
    <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl shadow-sm h-full flex flex-col overflow-hidden">
      <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {question?.title || 'Problem Description'}
            </h2>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 shrink-0">
              {question?.difficulty || 'Medium'} • {currentAssignmentQuestion?.points || 10} pts
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400 mt-1.5">
            <span className="flex items-center gap-1"><Clock size={13} /> Time: {question?.timeLimit || 5}s</span>
            <span className="flex items-center gap-1"><MemoryStick size={13} /> Memory: {question?.memoryLimit || 128}MB</span>
            {allowedLanguages && allowedLanguages.length > 0 && (
              <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                Required: {allowedLanguages.map(id => getLanguageById(id)?.name || id).join(', ')}
              </span>
            )}
          </div>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
          <ProblemDescriptionRenderer content={question?.description || ''} />
        </div>

        {/* Display separate Sample Input/Output only if description does not already include example blocks */}
        {(!question?.description?.toLowerCase().includes('example') && (question?.sampleInput || question?.sampleOutput)) && (
          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            {question?.sampleInput && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  Sample Input
                </label>
                <pre className="p-3 bg-slate-50 dark:bg-slate-950 rounded-lg text-xs font-mono text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-800">
                  {question.sampleInput}
                </pre>
              </div>
            )}

            {question?.sampleOutput && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  Sample Expected Output
                </label>
                <pre className="p-3 bg-slate-50 dark:bg-slate-950 rounded-lg text-xs font-mono text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-800">
                  {question.sampleOutput}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* Authoritative Submission Result Card */}
        {submissionFeedback && (
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="p-4 sm:p-5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-700 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Award className="text-blue-600 dark:text-blue-400" />
                <h3 className="font-bold text-slate-900 dark:text-white">Submission Score</h3>
              </div>
              <span className="text-2xl font-extrabold text-blue-600 dark:text-blue-400">
                {submissionFeedback.score ?? submissionFeedback.totalScore ?? 0} / {submissionFeedback.maxScore} pts
              </span>
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
              <span>Tests Passed: <strong>{submissionFeedback.passedTests}/{submissionFeedback.totalTests}</strong></span>
              <span>•</span>
              <span>Status: <strong>{submissionFeedback.overallStatus}</strong></span>
            </div>

            <div className="p-3 bg-blue-50 dark:bg-blue-950/40 rounded-lg border border-blue-200 dark:border-blue-900 text-xs text-blue-800 dark:text-blue-300 flex items-start gap-2">
              <ShieldCheck size={16} className="mt-0.5 shrink-0 text-blue-600 dark:text-blue-400" />
              <span>
                <strong>Submission Recorded:</strong> Your score is securely saved. Your instructor can review and export the grade to Brightspace Gradebook.
              </span>
            </div>
          </motion.div>
        )}
      </div>
    </div>
  );

  // Right Panel (Solution Editor + Adaptive Output)
  const rightPanel = (
    <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl shadow-sm h-full flex flex-col overflow-hidden">
      {/* Editor Header Bar */}
      <div className="relative z-30 px-3 sm:px-4 py-2 bg-slate-100/90 dark:bg-slate-900/90 border-b border-slate-300 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
            <Code2 size={15} className="text-blue-600 dark:text-blue-400" />
            <span>Editor</span>
          </h3>

          {/* Web Mode Tabs: Code | Live Preview | Split */}
          {isWebMode && (
            <div className="inline-flex items-center p-0.5 bg-slate-200/90 dark:bg-slate-800 rounded-lg text-[11px] font-medium border border-slate-300/80 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setWebModeView('code')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-md transition-all ${
                  webModeView === 'code'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 font-bold shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Code2 size={12} />
                <span>Code</span>
              </button>
              <button
                type="button"
                onClick={() => setWebModeView('preview')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-md transition-all ${
                  webModeView === 'preview'
                    ? 'bg-emerald-600 text-white font-bold shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Eye size={12} />
                <span>Live Preview</span>
              </button>
              <button
                type="button"
                onClick={() => setWebModeView('split')}
                className={`hidden md:flex items-center gap-1 px-2.5 py-1 rounded-md transition-all ${
                  webModeView === 'split'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 font-bold shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Columns size={12} />
                <span>Split</span>
              </button>
            </div>
          )}

          <LanguageSwitcher
            className="w-40 sm:w-44"
            align="left"
            supportedLanguages={allowedLanguages || question?.supportedLanguages}
            selectedLanguage={selectedLanguage}
            onLanguageSelect={setSelectedLanguage}
          />

          <button
            onClick={() => setIsSettingsOpen(true)}
            title="Editor Settings"
            className="h-8 w-8 flex items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors shadow-xs cursor-pointer"
          >
            <Settings size={14} />
          </button>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <Button
            onClick={() => setIsDebugOpen(true)}
            variant="debug"
            size="sm"
            className="h-8 px-2.5 sm:px-3 text-xs flex items-center gap-1 font-semibold cursor-pointer shadow-xs text-white"
          >
            <Bug size={13} />
            <span className="hidden sm:inline">Debug</span>
          </Button>

          <Button
            onClick={handleRunSample}
            disabled={isRunning || isSubmitting}
            variant="success"
            size="sm"
            className="h-8 px-3 text-xs flex items-center gap-1.5 font-semibold cursor-pointer shadow-xs text-white"
          >
            {isRunning ? <Zap className="animate-spin" size={13} /> : <Play size={13} fill="currentColor" />}
            <span>{isWebMode ? 'Preview' : 'Run'}</span>
          </Button>

          <Button
            onClick={handleSaveOrSubmitProblem}
            disabled={isRunning || isSubmitting}
            size="sm"
            className="h-8 bg-blue-600 hover:bg-blue-700 text-white font-semibold flex items-center gap-1.5 px-3 sm:px-4 text-xs shadow-xs"
          >
            {isSubmitting ? <Zap className="animate-spin" size={13} /> : <Send size={13} />}
            <span>{isMultiQuestion ? `Save P${activeQuestionIndex + 1}` : 'Submit'}</span>
          </Button>
        </div>
      </div>

      {/* Editor & Web Preview Viewport */}
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden relative">
        {isWebMode ? (
          <div className="flex-1 flex flex-row w-full h-full min-h-0 overflow-hidden">
            {/* Monaco Editor in Web Mode */}
            <div className={`h-full flex flex-col min-h-0 ${webModeView === 'code' ? 'w-full' : webModeView === 'split' ? 'w-1/2 border-r border-slate-200 dark:border-slate-800' : 'hidden'}`}>
              {/* Optional sub-bar to balance preview header height if in split view */}
              <div className="px-3 py-1.5 bg-slate-100/70 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs h-[38px] shrink-0">
                <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 font-mono text-xs">
                  <Code2 size={13} className="text-blue-500" />
                  <span>index.html</span>
                </span>
                <span className="text-[10px] text-slate-400 font-medium uppercase tracking-wider">Source</span>
              </div>
              <div className="flex-1 min-h-0">
                <Editor
                  height="100%"
                  language={getMonacoLanguage(selectedLanguage.id)}
                  value={code}
                  onChange={value => setCode(value || '')}
                  beforeMount={registerMonacoThemes}
                  theme={getEffectiveEditorTheme(preferences.colorTheme, resolvedTheme)}
                  options={{
                    minimap: { enabled: false },
                    fontSize: preferences.fontSize,
                    wordWrap: preferences.wordWrap,
                    quickSuggestions: !preferences.disableAutocomplete,
                    suggestOnTriggerCharacters: !preferences.disableAutocomplete,
                    lineNumbers: 'on',
                    automaticLayout: true,
                    bracketPairColorization: { enabled: false },
                    fontFamily: 'JetBrains Mono, Menlo, Monaco, Consolas, monospace',
                  }}
                />
              </div>
            </div>

            {/* Web Preview in Web Mode */}
            <div className={`h-full flex flex-col min-h-0 ${webModeView === 'preview' ? 'w-full' : webModeView === 'split' ? 'w-1/2' : 'hidden'}`}>
              <WebPreview htmlCode={code} />
            </div>
          </div>
        ) : checkDataScienceQuestion(question) ? (
          <DataScienceNotebook compact initialCode={code} onCodeChange={handleCodeChange} />
        ) : (
          /* Standard Monaco Editor */
          <div className="flex-1 min-h-0 overflow-hidden">
            <Editor
              height="100%"
              language={getMonacoLanguage(selectedLanguage.id)}
              value={code}
              onChange={value => handleCodeChange(value || '')}
              beforeMount={registerMonacoThemes}
              theme={getEffectiveEditorTheme(preferences.colorTheme, resolvedTheme)}
              options={{
                minimap: { enabled: false },
                fontSize: preferences.fontSize,
                wordWrap: preferences.wordWrap,
                quickSuggestions: !preferences.disableAutocomplete,
                suggestOnTriggerCharacters: !preferences.disableAutocomplete,
                lineNumbers: 'on',
                automaticLayout: true,
                bracketPairColorization: { enabled: false },
                fontFamily: 'JetBrains Mono, Menlo, Monaco, Consolas, monospace',
              }}
            />
          </div>
        )}

        {/* Collapsible Output / Test Results Drawer (Non-Web mode) */}
        {!isWebMode && (runOutput || isRunning) && (
          <div className={`border-t border-slate-300 dark:border-slate-800 bg-white dark:bg-slate-950 flex flex-col transition-all duration-200 shrink-0 ${isOutputDrawerOpen ? (runOutput?.testResults ? 'h-64 sm:h-72' : 'h-48') : 'h-8'}`}>
            <div 
              onClick={() => setIsOutputDrawerOpen(prev => !prev)}
              className="px-3 py-1.5 bg-slate-100 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none"
            >
              <div className="flex items-center gap-2 font-semibold">
                <Terminal size={12} className="text-blue-500" />
                <span>Test Execution & Results</span>
                {runOutput && (
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold border flex items-center gap-1 ${
                    runOutput.overallStatus === 'Accepted' || (!runOutput.overallStatus && (runOutput.status === 'Success' || runOutput.status === 'Accepted'))
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                      : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800'
                  }`}>
                    <span>{runOutput.overallStatus || runOutput.status}</span>
                    {runOutput.totalTests !== undefined && (
                      <span>({runOutput.passedTests}/{runOutput.totalTests} Passed)</span>
                    )}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRunOutput(null);
                  }}
                  className="p-0.5 text-slate-400 hover:text-rose-500 transition-colors"
                  title="Clear output"
                >
                  <Trash2 size={12} />
                </button>
                {isOutputDrawerOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
              </div>
            </div>

            {isOutputDrawerOpen && (
              <div className="flex-1 p-3 font-mono text-xs overflow-y-auto space-y-2 bg-slate-50 dark:bg-slate-950">
                {isSqlMode ? (
                  <SqlResultTable output={runOutput?.stdout} error={runOutput?.stderr} isLoading={isRunning} />
                ) : runOutput?.testResults && runOutput.testResults.length > 0 ? (
                  <div className="space-y-2.5">
                    {/* LeetCode-style Test Case Selector Tabs */}
                    <div className="flex items-center gap-1.5 pb-1.5 border-b border-slate-200 dark:border-slate-800 overflow-x-auto no-scrollbar">
                      {runOutput.testResults.map((tc, idx) => (
                        <button
                          key={tc.id || idx}
                          type="button"
                          onClick={() => setSelectedTestCaseTab(idx)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                            selectedTestCaseTab === idx
                              ? 'bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs font-bold border border-slate-300 dark:border-slate-700'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-900'
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-full ${tc.passed ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                          <span>Case {idx + 1}</span>
                          {tc.passed ? (
                            <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">✓</span>
                          ) : (
                            <span className="text-[10px] text-rose-600 dark:text-rose-400 font-bold">✗</span>
                          )}
                        </button>
                      ))}
                    </div>

                    {/* Selected Test Case Detail Cards */}
                    {runOutput.testResults[selectedTestCaseTab] && (() => {
                      const curCase = runOutput.testResults[selectedTestCaseTab];
                      return (
                        <div className="space-y-2 text-xs font-mono">
                          <div>
                            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-0.5">Input</div>
                            <pre className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 whitespace-pre-wrap max-h-24 overflow-y-auto">
                              {curCase.input || '(no input)'}
                            </pre>
                          </div>

                          <div>
                            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-0.5">Expected Output</div>
                            <pre className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-emerald-700 dark:text-emerald-400 whitespace-pre-wrap max-h-24 overflow-y-auto">
                              {curCase.expectedOutput || '(empty)'}
                            </pre>
                          </div>

                          <div>
                            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-0.5">
                              {curCase.passed ? 'Your Output (Matches Expected)' : 'Your Output (Wrong Output or Error)'}
                            </div>
                            <pre className={`p-2 rounded-lg border whitespace-pre-wrap max-h-28 overflow-y-auto ${
                              curCase.passed
                                ? 'bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                                : 'bg-rose-50/70 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-800'
                            }`}>
                              {curCase.actualOutput || (curCase.error ? curCase.error : '(no output produced)')}
                            </pre>
                            {!curCase.passed && curCase.error && curCase.actualOutput && (
                              <pre className="mt-1.5 p-2 rounded-lg border bg-rose-50/70 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800 whitespace-pre-wrap">
                                {curCase.error}
                              </pre>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                    {runOutput?.images && runOutput.images.length > 0 && (
                      <div className="mt-3 space-y-2">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Generated Chart(s)
                        </div>
                        {runOutput.images.map((imgSrc, idx) => (
                          <div
                            key={idx}
                            className="bg-white rounded-lg border border-slate-200 dark:border-slate-700 p-2 flex justify-center"
                          >
                            <img
                              src={imgSrc}
                              alt={`Chart ${idx + 1}`}
                              className="max-w-full max-h-72 object-contain rounded"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    {runOutput?.stdout && (
                      <pre className="text-emerald-700 dark:text-emerald-400 whitespace-pre-wrap font-mono leading-relaxed">
                        {runOutput.stdout}
                      </pre>
                    )}
                    {runOutput?.stderr && (
                      <pre className="text-rose-700 dark:text-rose-400 whitespace-pre-wrap font-mono leading-relaxed">
                        {runOutput.stderr}
                      </pre>
                    )}
                    {!runOutput?.stdout && !runOutput?.stderr && (!runOutput?.images || runOutput.images.length === 0) && (
                      <span className="text-slate-400 italic">Program produced no output.</span>
                    )}
                    {runOutput?.images && runOutput.images.length > 0 && (
                      <div className="mt-3 space-y-3">
                        {runOutput.images.map((imgSrc, idx) => (
                          <div
                            key={idx}
                            className="bg-white rounded-lg border border-slate-200 dark:border-slate-700 p-2 flex justify-center"
                          >
                            <img
                              src={imgSrc}
                              alt={`Chart ${idx + 1}`}
                              className="max-w-full max-h-72 object-contain rounded"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  const myRecord = learnerRecordState || assignment.learners?.find(l => l.learnerId === learnerId) || assignment.learners?.[0];
  const isAlreadySubmitted = (myRecord?.status === 'SUBMITTED' || myRecord?.status === 'REVIEWED' || myRecord?.status === 'EXPORTED');
  const attemptSummary = getAttemptSummary(assignment, myRecord);
  const dueDateInfo = getEffectiveDueDateInfo(assignment.dueDate, myRecord?.extendedDueDate);
  const canRetakeNow = attemptSummary.canReattempt && !dueDateInfo.isPastDue;
  const isFinished = isAlreadySubmitted || Boolean(submissionFeedback);

  const handleRetakeAssessment = async () => {
    setIsStartingRetake(true);
    const toastId = toast.loading(`Starting attempt ${attemptSummary.attemptsUsed + 1} of ${attemptSummary.maxAttempts}...`);
    try {
      const res = await fetch(`/compiler/api/assignments/${assignment.id}/retake`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': learnerId,
          'x-user-role': 'LEARNER'
        }
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Unable to start re-attempt');
      }

      if (typeof window !== 'undefined') {
        localStorage.removeItem(timerStorageKey);
      }
      codeDraftsRef.current = {};
      editedQuestionsRef.current = {};
      setSavedQuestionStates({});
      setRunningOverallScore(null);
      setLatestScore(null);
      setSubmissionFeedback(null);
      setRunOutput(null);
      setActiveQuestionIndex(0);
      const firstQ = assignment.questions?.[0]?.question;
      const langId = selectedLanguageRef.current?.id || 71;
      setCode(getStarterCodeForAssignment(firstQ?.title, langId));
      if (isTimed) {
        setTimeRemaining(durationSeconds);
        warned5MinRef.current = false;
        warned1MinRef.current = false;
        setHasStartedExam(!isSecurityEnabled && !isTimed);
      }
      if (isSecurityEnabled) {
        setIsPreCheckDone(false);
      }
      if (data.record) {
        setLearnerRecordState(data.record);
      }
      toast.success(data.message || 'New attempt ready!', { id: toastId });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to start re-attempt', { id: toastId });
    } finally {
      setIsStartingRetake(false);
    }
  };

  if (isFinished) {
    const finalScore = latestScore ?? submissionFeedback?.score ?? myRecord?.score ?? 0;
    const finalMax = submissionFeedback?.maxScore ?? assignment.maxPoints ?? 100;
    const passed = submissionFeedback?.passedTests ?? (myRecord?.status === 'SUBMITTED' ? (assignment.questions?.length || 1) : 0);
    const total = submissionFeedback?.totalTests ?? (assignment.questions?.length || 1);

    const handleExitCourse = () => {
      if (typeof window !== 'undefined') {
        try {
          if (window.parent && window.parent !== window) {
            window.parent.postMessage({ type: 'D2L_EXIT' }, '*');
          }
        } catch {
          // ignore cross-origin restrictions
        }
      }
      onBack();
    };

    return (
      <div className="max-w-xl mx-auto my-10 p-6 sm:p-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-300 dark:border-slate-800 shadow-xl text-center space-y-6">
        <div className="w-16 h-16 mx-auto rounded-full bg-emerald-100 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
          <CheckCircle size={36} />
        </div>

        <div className="space-y-2">
          <span className={`px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider border ${
            canRetakeNow
              ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700'
              : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
          }`}>
            {canRetakeNow
              ? `Attempt ${attemptSummary.attemptsUsed} of ${attemptSummary.maxAttempts} • ${attemptSummary.attemptsRemaining} Re-attempt${attemptSummary.attemptsRemaining === 1 ? '' : 's'} Left`
              : `Assessment Completed & Locked (${attemptSummary.attemptsUsed}/${attemptSummary.maxAttempts} Attempts)`}
          </span>
          <h2 className="text-2xl font-black text-slate-900 dark:text-white">
            Your assessment &quot;{assignment.title}&quot; is submitted!
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            {canRetakeNow
              ? `Your score for Attempt ${attemptSummary.attemptsUsed} has been saved. You can re-attempt this assessment to improve your score (${attemptSummary.attemptsRemaining} re-attempt${attemptSummary.attemptsRemaining === 1 ? '' : 's'} remaining).`
              : 'Your solution and test scores have been securely submitted to your instructor. The examination session is now closed.'}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 flex items-center justify-around">
          <div>
            <p className="text-xs text-slate-500 uppercase tracking-wider font-semibold">Your Score</p>
            <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
              {finalScore} <span className="text-sm font-normal text-slate-400">/ {finalMax} pts</span>
            </p>
          </div>
          <div className="h-10 w-px bg-slate-200 dark:bg-slate-800" />
          <div>
            <p className="text-xs text-slate-500 uppercase tracking-wider font-semibold">Attempts</p>
            <p className="text-base font-bold text-slate-900 dark:text-white mt-1">
              {attemptSummary.attemptsUsed} / {attemptSummary.maxAttempts}
            </p>
          </div>
          {submissionFeedback && (
            <>
              <div className="h-10 w-px bg-slate-200 dark:bg-slate-800" />
              <div>
                <p className="text-xs text-slate-500 uppercase tracking-wider font-semibold">Tests Passed</p>
                <p className="text-base font-bold text-slate-900 dark:text-white mt-1">
                  {passed} / {total}
                </p>
              </div>
            </>
          )}
        </div>

        {/* Exit or Retake Assessment */}
        <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
          {canRetakeNow && (
            <Button
              onClick={handleRetakeAssessment}
              disabled={isStartingRetake}
              className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs rounded-xl shadow-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw size={15} />
              <span>
                {isStartingRetake
                  ? 'Starting...'
                  : `Retake Assessment (Attempt ${attemptSummary.attemptsUsed + 1}/${attemptSummary.maxAttempts})`}
              </span>
            </Button>
          )}
          <Button
            onClick={handleExitCourse}
            variant={canRetakeNow ? 'outline' : 'default'}
            className={`px-8 py-2.5 font-semibold text-xs rounded-xl shadow-sm flex items-center justify-center gap-2 cursor-pointer ${
              canRetakeNow
                ? 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                : 'bg-blue-600 hover:bg-blue-700 text-white'
            }`}
          >
            <LogOut size={15} />
            <span>Exit Assessment</span>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={`space-y-4 ${isDirectLaunch ? 'w-full' : 'max-w-7xl mx-auto'}`}>
      {/* Top Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2">
        <div className="flex items-center gap-3">
          {(!isSecurityEnabled || !isPreCheckDone) ? (
            <Button
              onClick={handleSafeExit}
              variant="outline"
              size="sm"
              className="border-slate-300 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ArrowLeft size={15} /> Back
            </Button>
          ) : submissionFeedback ? (
            <Button
              onClick={handleSafeExit}
              variant="outline"
              size="sm"
              className="border-emerald-500 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
            >
              <ArrowLeft size={15} /> Finish & Return
            </Button>
          ) : null}
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
              {assignment.title}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Assessment • Total Marks: <strong>{assignment.maxPoints} pts</strong>
              {attemptSummary.maxAttempts > 1 && (
                <> • Attempt <strong>{Math.min(attemptSummary.maxAttempts, attemptSummary.attemptsUsed + 1)} of {attemptSummary.maxAttempts}</strong></>
              )}
              {hasPartialChoiceRule && (
                <>
                  {' '}• Attempt any <strong>{effectiveRequiredCount} of {assignment.questions?.length}</strong> (Best {effectiveRequiredCount} count)
                </>
              )}
              {isMultiQuestion && runningOverallScore !== null && (
                <> • Current Score: <strong className="text-emerald-600 dark:text-emerald-400">{runningOverallScore}/{assignment.maxPoints}</strong></>
              )}
            </p>
          </div>
        </div>

        {/* Security & Proctoring Status Badges */}
        <div className="flex flex-wrap items-center gap-2">
          {isTimed && hasStartedExam && !submissionFeedback && (
            <div
              className={`px-3 py-1 rounded-full border transition-all flex items-center gap-1.5 text-xs font-mono font-bold shadow-xs ${
                timeRemaining <= 60
                  ? 'bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-700 animate-pulse'
                  : timeRemaining <= 300
                  ? 'bg-amber-50 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                  : 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
              }`}
              title="Time remaining for this assessment"
            >
              <Clock size={12} className={timeRemaining <= 300 ? 'text-amber-500' : 'text-blue-600 dark:text-blue-400'} />
              <span>Time Left: {formatTime(timeRemaining)}</span>
            </div>
          )}

          {isSecurityEnabled && (
            <>
              {proctoringConfig?.enableKiosk && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                  <Lock size={12} /> Kiosk Mode
                </span>
              )}
              {proctoringConfig?.enableCamera && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  <Camera size={12} /> Camera Live
                </span>
              )}
              {proctoringConfig?.requireScreenShare && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                  <Monitor size={12} /> Screen Shared
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border transition-colors ${
                  violationCount === 0
                    ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    : violationCount >= (proctoringConfig?.violationLimit || 3)
                    ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300 border-rose-300 dark:border-rose-800 animate-pulse'
                    : 'bg-amber-50 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                }`}
              >
                <AlertTriangle size={12} /> Violations: {violationCount} / {proctoringConfig?.violationLimit || 3}
              </span>
            </>
          )}
        </div>

        {/* Multi-Problem Selector & Final Finish Action */}
        <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
          {assignment.questions && assignment.questions.length > 1 && (
            <>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-semibold text-slate-500">Problem:</span>
                {assignment.questions.map((aq, idx) => {
                  const isSaved = Boolean(savedQuestionStates[aq.questionId]);
                  return (
                    <button
                      key={aq.id || idx}
                      onClick={() => setActiveQuestionIndex(idx)}
                      className={`h-8 px-2.5 rounded-md text-xs font-semibold transition-all flex items-center gap-1 cursor-pointer ${
                        activeQuestionIndex === idx
                          ? 'bg-blue-600 text-white shadow-xs'
                          : isSaved
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:border-slate-400'
                      }`}
                    >
                      <span>P{idx + 1}</span>
                      {isSaved && <span>✓</span>}
                    </button>
                  );
                })}
              </div>

              <Button
                type="button"
                size="sm"
                onClick={handleFinishAssessment}
                disabled={isRunning || isSubmitting}
                className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs px-3 gap-1.5 cursor-pointer shadow-xs"
              >
                <CheckCircle size={13} />
                <span>Finish &amp; Submit Exam</span>
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Resizable Split Pane with Responsive Tabs */}
      <div className="h-[calc(100vh-140px)] min-h-[560px] w-full flex flex-col">
        <ResizableSplitPane
          left={leftPanel}
          right={rightPanel}
          initialLeftPercent={42}
          minLeftPercent={22}
          maxLeftPercent={78}
          storageKey="edutech_split_ratio_learner"
          leftTitle="Problem"
          rightTitle="Solution Editor"
          activeMode={solverPaneMode}
          onModeChange={setSolverPaneMode}
        />
      </div>

      <EditorSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        preferences={preferences}
        onUpdate={updatePreference}
        resolvedTheme={resolvedTheme}
        setSystemTheme={setTheme}
      />

      <DebugModal
        isOpen={isDebugOpen}
        onClose={() => setIsDebugOpen(false)}
        code={code}
        languageId={selectedLanguage.id}
        testCases={question?.testCases}
        defaultStdin={question?.sampleInput}
        problemTitle={question?.title}
      />

      {/* Persistent off-screen video element for continuous camera proctoring frame capture */}
      {isSecurityEnabled && proctoringConfig?.enableCamera && (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="fixed -top-[9999px] -left-[9999px] w-[320px] h-[240px] pointer-events-none opacity-0"
          aria-hidden="true"
        />
      )}

      {/* Secure Pre-Check Gate Modal */}
      {isSecurityEnabled && proctoringConfig && !isPreCheckDone && (
        <ProctoringPreCheckModal
          isOpen={!isPreCheckDone}
          assignmentTitle={assignment.title}
          config={proctoringConfig}
          stream={stream}
          videoRef={videoRef}
          isStreaming={isStreaming}
          cameraError={cameraError}
          onStartCamera={startCamera}
          screenStream={screenStream}
          onScreenStreamGranted={setScreenStream}
          onConsentAndStart={handleConsentAndStart}
          onCancel={() => {
            if (screenStream) {
              screenStream.getTracks().forEach((t) => t.stop());
              setScreenStream(null);
            }
            onBack();
          }}
          durationMinutes={assignment.durationMinutes}
        />
      )}

      {/* Timed Exam Start Gate Modal (When proctoring is not active, but exam has duration) */}
      {isTimed && !hasStartedExam && !isSecurityEnabled && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-2xl shadow-2xl max-w-md w-full p-5 sm:p-6 text-center space-y-4"
          >
            <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800 flex items-center justify-center mx-auto">
              <Clock size={24} />
            </div>
            <div>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                Timed Assessment
              </span>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-2">
                {assignment.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Time Limit: <strong className="text-slate-800 dark:text-slate-200">{assignment.durationMinutes} Minutes</strong> •{' '}
                {hasPartialChoiceRule
                  ? `Any ${effectiveRequiredCount} of ${assignment.questions?.length} Problems`
                  : `${assignment.questions?.length || 1} Problem${assignment.questions?.length !== 1 ? 's' : ''}`}{' '}
                • {assignment.maxPoints} pts
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-left text-xs space-y-2 text-slate-600 dark:text-slate-300">
              <div className="flex items-start gap-2">
                <span>⏱️</span>
                <span>The countdown timer starts as soon as you click <strong>Start Assessment</strong> and cannot be paused.</span>
              </div>
              <div className="flex items-start gap-2">
                <span>🛑</span>
                <span>When the timer expires (00:00), your code will be automatically evaluated and submitted.</span>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={onBack}
                className="flex-1 h-9 text-xs border-slate-300 dark:border-slate-700"
              >
                Go Back
              </Button>
              <Button
                size="sm"
                onClick={handleStartTimedExam}
                className="flex-1 h-9 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs"
              >
                Start Assessment ({assignment.durationMinutes} Mins)
              </Button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Mini Floating Live Webcam Widget */}
      {isSecurityEnabled && proctoringConfig?.enableCamera && isPreCheckDone && (
        <FloatingCameraWidget
          stream={stream}
          isStreaming={isStreaming}
          violationCount={violationCount}
          violationLimit={proctoringConfig.violationLimit || 3}
        />
      )}

      {/* Security Violation Warning & Auto-Submit Modal */}
      <ViolationWarningModal
        isOpen={isViolationModalOpen}
        violationCount={violationCount}
        violationLimit={proctoringConfig?.violationLimit || 3}
        reason={lastViolationReason}
        isLimitReached={isLimitReached}
        isSubmitting={isSubmitting}
        submissionResult={submissionFeedback}
        onAcknowledgeAndReturn={handleAcknowledgeViolation}
        onFinishAndExit={handleSafeExit}
      />
    </div>
  );
}
