'use client';

import { useState, useEffect } from 'react';
import { Editor } from '@monaco-editor/react';
import { useEditorStore } from '@/store/editorStore';
import { useQuestionStore } from '@/store/questionStore';
import { Question, TestResult, SubmissionResult, ExecutionResult } from '@/types';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { useTheme } from '@/components/ThemeProvider';
import { getMonacoLanguage, getLanguageById, LANGUAGES } from '@/config/languages';
import { normalizeOutput, isDataScienceQuestion as checkDataScienceQuestion } from '@/lib/utils';
import { 
  ArrowLeft, 
  Play, 
  CheckCircle, 
  XCircle, 
  Code2,
  Zap,
  Settings,
  Bug,
  Lock,
  CheckSquare,
  Terminal,
  Plus,
  X,
  ChevronUp,
  ChevronDown,
  RotateCcw,
  FileText
} from 'lucide-react';
import ResizableSplitPane from '@/components/ui/ResizableSplitPane';
import { useEditorPreferences } from '@/hooks/useEditorPreferences';
import EditorSettingsModal from '@/components/EditorSettingsModal';
import DebugModal from '@/components/DebugModal';
import { registerMonacoThemes } from '@/lib/monaco-themes';

interface QuestionSolverProps {
  question: Question;
  onBack: () => void;
  onOpenCommunity?: (questionId: string, questionTitle: string) => void;
}

export default function QuestionSolver({ question, onBack }: QuestionSolverProps) {
  const { setTheme, resolvedTheme } = useTheme();
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isDebugOpen, setIsDebugOpen] = useState(false);
  const [debugCaseIdx, setDebugCaseIdx] = useState<number | null>(null);
  const [selectedResultCaseIdx, setSelectedResultCaseIdx] = useState(0);
  const [bottomTab, setBottomTab] = useState<'testcase' | 'result'>('testcase');
  const [isBottomDrawerOpen, setIsBottomDrawerOpen] = useState(true);
  const [selectedTestcaseIdx, setSelectedTestcaseIdx] = useState(0);
  const [editedSampleInputs, setEditedSampleInputs] = useState<Record<string, string>>({});
  const [customCases, setCustomCases] = useState<Array<{ id: string; input: string }>>([]);
  const [customRunResults, setCustomRunResults] = useState<Array<{ id: string; label: string; input: string; actualOutput: string; error?: string; executionTime?: number }>>([]);
  const { preferences, updatePreference } = useEditorPreferences();

  const publicTestCases = question.testCases.filter((tc, idx) => !(tc.isHidden ?? idx >= 2));
  const hiddenTestCasesCount = Math.max(0, question.testCases.length - publicTestCases.length);

  const openDebugger = (caseIdx: number | null = null) => {
    setDebugCaseIdx(caseIdx);
    setIsDebugOpen(true);
  };

  const {
    selectedLanguage,
    code,
    setCode,
    setSelectedLanguage,
    isLoading,
    setIsLoading
  } = useEditorStore();

  const { addSubmission } = useQuestionStore();
  
  const [testResults, setTestResults] = useState<TestResult[]>([]);
  const [dsImages, setDsImages] = useState<string[]>([]);
  const [submissionResult, setSubmissionResult] = useState<SubmissionResult | null>(null);

  const isDataScienceQuestion = checkDataScienceQuestion(question);

  // Determine available languages (if empty array, allow all languages)
  const availableLanguages = (question.supportedLanguages && question.supportedLanguages.length > 0) 
    ? question.supportedLanguages 
    : LANGUAGES.map(lang => lang.id);

  // Initialize with supported language
  useEffect(() => {
    if (!availableLanguages.includes(selectedLanguage.id)) {
      const firstAvailableLanguage = getLanguageById(availableLanguages[0]);
      if (firstAvailableLanguage) {
        setSelectedLanguage(firstAvailableLanguage);
      }
    }
  }, [question.id, availableLanguages, selectedLanguage.id, setSelectedLanguage]);

  // Reset test cases & results when switching questions
  useEffect(() => {
    setTestResults([]);
    setCustomRunResults([]);
    setDsImages([]);
    setSubmissionResult(null);
    setEditedSampleInputs({});
    setCustomCases([]);
    setSelectedTestcaseIdx(0);
    setSelectedResultCaseIdx(0);
    setBottomTab('testcase');
  }, [question.id]);

  // Set default code when question or language changes
  useEffect(() => {
    const defaultCode = getDefaultCodeForQuestion(question, selectedLanguage.id);
    setCode(defaultCode);
  }, [question.id, selectedLanguage.id, setCode]);

  const getDefaultCodeForQuestion = (question: Question, languageId: number): string => {
    const language = getLanguageById(languageId);
    if (!language) return '';

    switch (languageId) {
      case 71: // Python
        if (question.title === 'Two Sum') {
          return `def two_sum(nums, target):
    # Your code here
    pass

# Read input
import json
line1 = input().strip()
line2 = input().strip()
nums = json.loads(line1)
target = int(line2)

# Call function and print result
result = two_sum(nums, target)
print(json.dumps(result))`;
        } else if (question.title === 'Palindrome Number') {
          return `def is_palindrome(x):
    # Your code here
    pass

# Read input
x = int(input().strip())

# Call function and print result
result = is_palindrome(x)
print(str(result).lower())`;
        } else if (question.title === 'Combination Sum') {
          return `import json

def combinationSum(candidates, target):
    # Your code here
    pass

# Read input
candidates = json.loads(input().strip())
target = int(input().strip())

# Call function and print result
result = combinationSum(candidates, target)
print(json.dumps(result))`;
        }
        break;
      case 63: // JavaScript
        if (question.title === 'Two Sum') {
          return `function twoSum(nums, target) {
    // Your code here
}

// Read input
const fs = require('fs');
const input = fs.readFileSync(0, 'utf-8').trim().split('\\n');
const nums = JSON.parse(input[0]);
const target = parseInt(input[1]);

// Call function and print result
const result = twoSum(nums, target);
console.log(JSON.stringify(result));`;
        } else if (question.title === 'Combination Sum') {
          return `function combinationSum(candidates, target) {
    // Your code here
    return [];
}

// Read input
const fs = require('fs');
const lines = fs.readFileSync(0, 'utf-8').trim().split('\\n');
const candidates = JSON.parse(lines[0]);
const target = parseInt(lines[1]);

// Call function and print result
const result = combinationSum(candidates, target);
console.log(JSON.stringify(result));`;
        }
        break;
      case 62: // Java
        if (question.title === 'Two Sum') {
          return `import java.util.*;

public class Main {
    public static int[] twoSum(int[] nums, int target) {
        // Your code here
        return new int[]{};
    }
    
    public static void main(String[] args) {
        Scanner scanner = new Scanner(System.in);
        // Read input and solve
    }
}`;
        } else if (question.title === 'Combination Sum') {
          return `import java.util.*;

public class Main {
    public static List<List<Integer>> combinationSum(int[] candidates, int target) {
        // Your code here
        return new ArrayList<>();
    }
    
    public static void main(String[] args) {
        Scanner scanner = new Scanner(System.in);
        // Read input and solve
    }
}`;
        }
        break;
      case 54: // C++
        if (question.title === 'Two Sum') {
          return `#include <iostream>
#include <vector>
using namespace std;

vector<int> twoSum(vector<int>& nums, int target) {
    // Your code here
    return {};
}

int main() {
    // Read input and solve
    return 0;
}`;
        } else if (question.title === 'Combination Sum') {
          return `#include <iostream>
#include <vector>
using namespace std;

vector<vector<int>> combinationSum(vector<int>& candidates, int target) {
    // Your code here
    return {};
}

int main() {
    // Read input and solve
    return 0;
}`;
        }
        break;
    }

    return language.defaultCode;
  };

  const runTestCases = async () => {
    if (!code || !code.trim()) {
      toast.error('Please write your solution code before running test cases.');
      return;
    }
    setIsLoading(true);
    setTestResults([]);
    setCustomRunResults([]);
    setDsImages([]);
    setBottomTab('result');
    setIsBottomDrawerOpen(true);
    const toastId = toast.loading(isDataScienceQuestion ? 'Running Data Science cell & generating charts...' : 'Running test cases...');

    try {
      const results: TestResult[] = [];
      let totalScore = 0;
      let maxScore = 0;
      let passedTests = 0;
      let hasCompileError = false;
      let hasTimeLimit = false;
      let hasRuntimeError = false;

      if (isDataScienceQuestion) {
        const response = await fetch('/compiler/api/notebook/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code,
            questionTitle: question.title,
            questionDescription: question.description,
            category: question.category,
            tags: question.tags,
            testCases: question.testCases,
          }),
        });
        const dsRes = await response.json();
        if (Array.isArray(dsRes.images)) {
          setDsImages(dsRes.images);
        }
        if (dsRes.overallStatus === 'Compilation Error') hasCompileError = true;
        else if (dsRes.overallStatus === 'Runtime Error') hasRuntimeError = true;

        if (Array.isArray(dsRes.testResults)) {
          for (const tr of dsRes.testResults) {
            const caseMax = Number(tr.maxPoints) || 0;
            const casePts = Number(tr.points) || 0;
            maxScore += caseMax;
            if (tr.passed) {
              totalScore += casePts;
              passedTests++;
            }
            results.push({
              testCaseId: tr.testCaseId,
              passed: Boolean(tr.passed),
              actualOutput: tr.actualOutput || '',
              expectedOutput: tr.expectedOutput || '',
              executionTime: tr.executionTime || 0,
              points: casePts,
              maxPoints: caseMax,
              error: tr.error || undefined,
            });
          }
        } else {
          const errMsg = dsRes.stderr || dsRes.error || 'Execution failed';
          hasRuntimeError = true;
          for (const testCase of question.testCases) {
            maxScore += testCase.points;
            results.push({
              testCaseId: testCase.id,
              passed: false,
              actualOutput: '',
              expectedOutput: testCase.expectedOutput.trim(),
              points: 0,
              maxPoints: testCase.points,
              error: errMsg,
            });
          }
        }
      } else {
        for (const testCase of question.testCases) {
          maxScore += testCase.points;

          const response = await fetch('/compiler/api/piston/execute', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              source_code: code,
              language_id: selectedLanguage.id,
              stdin: testCase.input,
            }),
          });

          if (!response.ok) {
            throw new Error(`Failed to submit code for test case ${testCase.id}`);
          }

          const result: ExecutionResult = await response.json();
          const actualOutput = result.stdout || '';
          const normalizedActual = normalizeOutput(actualOutput);
          const normalizedExpected = normalizeOutput(testCase.expectedOutput);
          const statusId = result.status?.id;
          const passed = normalizedActual === normalizedExpected && statusId === 3;

          if (passed) {
            totalScore += testCase.points;
            passedTests++;
          } else if (statusId === 6) {
            hasCompileError = true;
          } else if (statusId === 5) {
            hasTimeLimit = true;
          } else if (statusId !== 3) {
            hasRuntimeError = true;
          }

          results.push({
            testCaseId: testCase.id,
            passed,
            actualOutput: actualOutput.trim(),
            expectedOutput: testCase.expectedOutput.trim(),
            executionTime: parseFloat(result.time || '0'),
            error: result.stderr || result.compile_output || (statusId !== 3 ? result.status?.description : undefined),
            points: passed ? testCase.points : 0,
            maxPoints: testCase.points,
          });
        }
      }

      setTestResults(results);
      const firstFailedIdx = results.findIndex((r) => !r.passed);
      setSelectedResultCaseIdx(firstFailedIdx >= 0 ? firstFailedIdx : 0);

      // Run any custom test cases or edited sample inputs so the learner sees their output inside Test Result
      const customRunsToExecute: Array<{ id: string; label: string; input: string }> = [
        ...publicTestCases
          .map((tc, idx) => ({ tc, idx }))
          .filter(({ tc }) => editedSampleInputs[tc.id] !== undefined && editedSampleInputs[tc.id] !== tc.input)
          .map(({ tc, idx }) => ({
            id: `edited_${tc.id}`,
            label: `Edited Case ${idx + 1}`,
            input: editedSampleInputs[tc.id],
          })),
        ...customCases.map((cc, idx) => ({
          id: cc.id,
          label: `Custom ${idx + 1}`,
          input: cc.input,
        })),
      ];

      if (customRunsToExecute.length > 0) {
        const extraResults: Array<{ id: string; label: string; input: string; actualOutput: string; error?: string; executionTime?: number }> = [];
        for (const cr of customRunsToExecute) {
          if (isDataScienceQuestion) {
            const dsCustomRes = await fetch('/compiler/api/notebook/execute', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                code,
                stdin: cr.input,
                questionTitle: question.title,
                questionDescription: question.description,
                category: question.category,
                tags: question.tags,
              }),
            }).then((r) => r.json()).catch(() => null);

            extraResults.push({
              id: cr.id,
              label: cr.label,
              input: cr.input,
              actualOutput: String(dsCustomRes?.stdout || '').trim(),
              error: dsCustomRes?.stderr || dsCustomRes?.error || undefined,
            });
          } else {
            const pRes: ExecutionResult | null = await fetch('/compiler/api/piston/execute', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                source_code: code,
                language_id: selectedLanguage.id,
                stdin: cr.input,
              }),
            }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

            extraResults.push({
              id: cr.id,
              label: cr.label,
              input: cr.input,
              actualOutput: String(pRes?.stdout || '').trim(),
              error: pRes?.stderr || pRes?.compile_output || (pRes && pRes.status?.id !== 3 ? pRes.status?.description : undefined),
              executionTime: pRes?.time ? parseFloat(pRes.time) : undefined,
            });
          }
        }
        setCustomRunResults(extraResults);
      }

      const overallStatus: SubmissionResult['overallStatus'] =
        passedTests === results.length
          ? 'Accepted'
          : hasCompileError
          ? 'Compilation Error'
          : hasTimeLimit
          ? 'Time Limit Exceeded'
          : hasRuntimeError
          ? 'Runtime Error'
          : 'Wrong Answer';

      const submission: SubmissionResult = {
        questionId: question.id,
        languageId: selectedLanguage.id,
        code,
        totalScore,
        maxScore,
        passedTests,
        totalTests: results.length,
        testResults: results,
        overallStatus,
        submittedAt: new Date()
      };
      
      setSubmissionResult(submission);
      addSubmission(submission);
      
      if (overallStatus === 'Accepted') {
        toast.success('🎉 All test cases passed!', { id: toastId });
        setBottomTab('result');
        setIsBottomDrawerOpen(true);
        fetch('/compiler/api/users/streak', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ isSolved: true })
        }).catch(() => {});
      } else {
        toast.error(`${passedTests}/${results.length} test cases passed`, { id: toastId });
        setBottomTab('result');
        setIsBottomDrawerOpen(true);
        fetch('/compiler/api/users/streak', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ isSolved: false })
        }).catch(() => {});
      }
      
    } catch {
      toast.error('Failed to run test cases', { id: toastId });
    } finally {
      setIsLoading(false);
    }
  };

  const testcaseItems = [
    ...publicTestCases.map((tc, idx) => ({
      id: tc.id,
      label: `Case ${idx + 1}`,
      isCustom: false,
      defaultInput: tc.input || '',
      input: editedSampleInputs[tc.id] !== undefined ? editedSampleInputs[tc.id] : tc.input || '',
      expectedOutput: tc.expectedOutput || '',
    })),
    ...customCases.map((cc, idx) => ({
      id: cc.id,
      label: `Custom ${idx + 1}`,
      isCustom: true,
      defaultInput: '',
      input: cc.input,
      expectedOutput: '',
    })),
  ];

  const handleAddCustomTestcase = () => {
    const newId = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const seedInput = publicTestCases[0]?.input || question.sampleInput || '';
    setCustomCases((prev) => [...prev, { id: newId, input: seedInput }]);
    setSelectedTestcaseIdx(publicTestCases.length + customCases.length);
    setBottomTab('testcase');
    setIsBottomDrawerOpen(true);
  };

  // Left Panel: Clean Problem Description (LeetCode Style)
  const leftPanel = (
    <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl shadow-sm flex flex-col h-[740px] overflow-hidden">
      <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/90 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
          <FileText size={15} className="text-blue-600 dark:text-blue-400" />
          <span>Description</span>
        </div>
        <div className="flex items-center gap-2">
          {submissionResult?.overallStatus === 'Accepted' && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded-full">
              Solved <CheckCircle size={12} />
            </span>
          )}
          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
            {publicTestCases.length} Sample{hiddenTestCasesCount > 0 ? ` • ${hiddenTestCasesCount} Hidden` : ''}
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        <div className="prose dark:prose-invert max-w-none">
          <div className="whitespace-pre-wrap text-slate-700 dark:text-slate-300 leading-relaxed text-sm">
            {question.description}
          </div>
        </div>

        {/* Display Sample Input/Output examples */}
        {(question.sampleInput || question.sampleOutput) && (
          <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Example
            </h4>
            {question.sampleInput && (
              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">Input:</span>
                <pre className="bg-slate-50 dark:bg-slate-950 p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                  {question.sampleInput}
                </pre>
              </div>
            )}
            {question.sampleOutput && (
              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">Output:</span>
                <pre className="bg-slate-50 dark:bg-slate-950 p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                  {question.sampleOutput}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  // Right Panel: Top Code Editor + Bottom Testcase & Test Result Drawer (LeetCode Style)
  const totalResultTabsCount = testResults.length + customRunResults.length;
  const safeResultIdx =
    selectedResultCaseIdx >= 0 && selectedResultCaseIdx < totalResultTabsCount
      ? selectedResultCaseIdx
      : 0;
  const isCustomResultSelected = safeResultIdx >= testResults.length;
  const activeCustomResult = isCustomResultSelected
    ? customRunResults[safeResultIdx - testResults.length]
    : null;
  const activeOfficialResult = !isCustomResultSelected ? testResults[safeResultIdx] : null;
  const activeMatchedTc = !isCustomResultSelected ? question.testCases[safeResultIdx] : undefined;
  const activeIsHidden = !isCustomResultSelected
    ? activeMatchedTc?.isHidden ?? safeResultIdx >= 2
    : false;

  const safeTestcaseIdx =
    selectedTestcaseIdx >= 0 && selectedTestcaseIdx < testcaseItems.length
      ? selectedTestcaseIdx
      : 0;
  const activeTestcaseItem = testcaseItems[safeTestcaseIdx];

  const rightPanel = (
    <div className="flex flex-col gap-2.5 h-[740px] overflow-hidden">
      {/* Top Card: Code Editor */}
      <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl shadow-sm flex flex-col flex-1 min-h-[240px] overflow-hidden">
        {/* Editor Header Bar */}
        <div className="px-4 py-2 bg-slate-100/90 dark:bg-slate-900/90 border-b border-slate-300 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <Code2 size={16} className="text-emerald-600 dark:text-emerald-400" />
            <span>Code</span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={runTestCases}
              disabled={isLoading}
              variant="success"
              size="sm"
              className="h-8 px-3.5 text-xs flex items-center gap-1.5 font-semibold cursor-pointer shadow-xs text-white"
            >
              {isLoading ? (
                <>
                  <Zap size={13} className="animate-spin" />
                  <span>Running...</span>
                </>
              ) : (
                <>
                  <Play size={13} fill="currentColor" />
                  <span>Run Tests</span>
                </>
              )}
            </Button>

            <Button
              onClick={() => openDebugger(null)}
              variant="debug"
              size="sm"
              className="h-8 px-3 text-xs flex items-center gap-1.5 font-semibold cursor-pointer shadow-xs text-white"
            >
              <Bug size={13} />
              <span>Debug</span>
            </Button>

            <LanguageSwitcher 
              supportedLanguages={availableLanguages}
              className="w-40"
            />
            <button
              onClick={() => setIsSettingsOpen(true)}
              title="Editor Settings"
              className="h-8 w-8 flex items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors shadow-xs cursor-pointer"
            >
              <Settings size={14} />
            </button>
          </div>
        </div>

        {/* Monaco Editor Container */}
        <div className="flex-1 overflow-hidden">
          <Editor
            height="100%"
            language={getMonacoLanguage(selectedLanguage.id)}
            value={code}
            onChange={value => setCode(value || '')}
            beforeMount={registerMonacoThemes}
            theme={preferences.colorTheme || (resolvedTheme === 'dark' ? 'vs-dark' : 'vs')}
            options={{
              minimap: { enabled: false },
              fontSize: preferences.fontSize,
              wordWrap: preferences.wordWrap,
              quickSuggestions: !preferences.disableAutocomplete,
              suggestOnTriggerCharacters: !preferences.disableAutocomplete,
              lineNumbers: 'on',
              roundedSelection: false,
              scrollBeyondLastLine: false,
              automaticLayout: true,
              bracketPairColorization: { enabled: false },
              fontFamily: 'JetBrains Mono, Menlo, Monaco, Consolas, monospace',
            }}
          />
        </div>
      </div>

      {/* Bottom Card: LeetCode-style Testcase & Test Result Panel */}
      <div
        className={`bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl shadow-sm flex flex-col overflow-hidden shrink-0 transition-all ${
          isBottomDrawerOpen ? 'h-[300px]' : 'h-10'
        }`}
      >
        {/* Drawer Tabs Header: Testcase | Test Result */}
        <div className="h-10 px-3 bg-slate-100/90 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setBottomTab('testcase');
                setIsBottomDrawerOpen(true);
              }}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                bottomTab === 'testcase'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs border border-slate-200 dark:border-slate-700'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <CheckSquare size={13} className="text-emerald-600 dark:text-emerald-400" />
              <span>Testcase</span>
            </button>

            <span className="text-slate-300 dark:text-slate-700">|</span>

            <button
              type="button"
              onClick={() => {
                setBottomTab('result');
                setIsBottomDrawerOpen(true);
              }}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                bottomTab === 'result'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs border border-slate-200 dark:border-slate-700'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Terminal size={13} className="text-blue-600 dark:text-blue-400" />
              <span>Test Result</span>
              {submissionResult && (
                <span
                  className={`w-2 h-2 rounded-full ${
                    submissionResult.overallStatus === 'Accepted' ? 'bg-emerald-500' : 'bg-rose-500'
                  }`}
                />
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsBottomDrawerOpen((prev) => !prev)}
            className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer"
            title={isBottomDrawerOpen ? 'Minimize panel' : 'Expand panel'}
          >
            {isBottomDrawerOpen ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </button>
        </div>

        {/* Drawer Body */}
        {isBottomDrawerOpen && (
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
            {bottomTab === 'testcase' ? (
              <div className="space-y-3">
                {/* Case Pills Row: Case 1 | Case 2 | + */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  {testcaseItems.map((item, idx) => {
                    const isSelected = safeTestcaseIdx === idx;
                    return (
                      <div key={item.id} className="inline-flex items-center">
                        <button
                          type="button"
                          onClick={() => setSelectedTestcaseIdx(idx)}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                            isSelected
                              ? 'bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-600 shadow-2xs'
                              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 border border-transparent'
                          }`}
                        >
                          <span>{item.label}</span>
                          {item.isCustom && (
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                setCustomCases((prev) => prev.filter((c) => c.id !== item.id));
                                setSelectedTestcaseIdx(0);
                              }}
                              className="text-slate-400 hover:text-rose-500 ml-0.5"
                              title="Remove custom test case"
                            >
                              <X size={11} />
                            </span>
                          )}
                        </button>
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={handleAddCustomTestcase}
                    className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    title="Add custom test case"
                  >
                    <Plus size={14} />
                  </button>
                </div>

                {/* Selected Case Editable Input */}
                {activeTestcaseItem ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 font-mono">
                        input =
                      </label>
                      {!activeTestcaseItem.isCustom &&
                        editedSampleInputs[activeTestcaseItem.id] !== undefined &&
                        editedSampleInputs[activeTestcaseItem.id] !== activeTestcaseItem.defaultInput && (
                          <button
                            type="button"
                            onClick={() =>
                              setEditedSampleInputs((prev) => {
                                const next = { ...prev };
                                delete next[activeTestcaseItem.id];
                                return next;
                              })
                            }
                            className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw size={11} /> Reset
                          </button>
                        )}
                    </div>

                    <textarea
                      rows={3}
                      value={activeTestcaseItem.input}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (activeTestcaseItem.isCustom) {
                          setCustomCases((prev) =>
                            prev.map((c) => (c.id === activeTestcaseItem.id ? { ...c, input: val } : c))
                          );
                        } else {
                          setEditedSampleInputs((prev) => ({
                            ...prev,
                            [activeTestcaseItem.id]: val,
                          }));
                        }
                      }}
                      placeholder="Enter input (stdin) for this test case..."
                      className="w-full p-2.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500 resize-y"
                    />

                    {activeTestcaseItem.expectedOutput && (
                      <div>
                        <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 font-mono mb-1">
                          expected =
                        </div>
                        <pre className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap max-h-20 overflow-y-auto">
                          {activeTestcaseItem.expectedOutput}
                        </pre>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Click <strong>+</strong> to add a custom test case input.
                  </p>
                )}
              </div>
            ) : submissionResult ? (
              <div className="space-y-3">
                {/* LeetCode Result Headline */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`text-base font-bold ${
                        submissionResult.overallStatus === 'Accepted'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {submissionResult.overallStatus}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {submissionResult.passedTests}/{submissionResult.totalTests} testcases passed •{' '}
                      <strong className="text-slate-700 dark:text-slate-200">
                        {submissionResult.totalScore}/{submissionResult.maxScore} pts
                      </strong>
                    </span>
                  </div>
                </div>

                {/* Case Pills Row: ● Case 1 ✓ | ● Case 2 ✗ | 🔒 Case 3 | Custom 1 */}
                <div className="flex items-center gap-1.5 flex-wrap pb-2 border-b border-slate-200 dark:border-slate-800">
                  {testResults.map((res, idx) => {
                    const tcHidden = question.testCases[idx]?.isHidden ?? idx >= 2;
                    const isSelected = safeResultIdx === idx;
                    return (
                      <button
                        key={res.testCaseId || idx}
                        type="button"
                        onClick={() => setSelectedResultCaseIdx(idx)}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-600 shadow-2xs'
                            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 border border-transparent'
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full ${res.passed ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                        {tcHidden && <Lock size={11} className="text-amber-500" />}
                        <span>Case {idx + 1}</span>
                        <span className={`text-[10px] font-bold ${res.passed ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {res.passed ? '✓' : '✗'}
                        </span>
                      </button>
                    );
                  })}

                  {customRunResults.map((cr, cIdx) => {
                    const tabIdx = testResults.length + cIdx;
                    const isSelected = safeResultIdx === tabIdx;
                    return (
                      <button
                        key={cr.id}
                        type="button"
                        onClick={() => setSelectedResultCaseIdx(tabIdx)}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200 border border-blue-300 dark:border-blue-700'
                            : 'text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 border border-transparent'
                        }`}
                      >
                        <span>{cr.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Selected Result Detail View */}
                {isCustomResultSelected && activeCustomResult ? (
                  <div className="space-y-2.5 text-xs font-mono">
                    <div>
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">Input</div>
                      <pre className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                        {activeCustomResult.input || '(empty)'}
                      </pre>
                    </div>
                    {activeCustomResult.error && (
                      <div>
                        <div className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 mb-1">Error</div>
                        <pre className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-900/70 text-rose-700 dark:text-rose-300 whitespace-pre-wrap">
                          {activeCustomResult.error}
                        </pre>
                      </div>
                    )}
                    <div>
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">Output</div>
                      <pre className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 whitespace-pre-wrap">
                        {activeCustomResult.actualOutput || '(empty)'}
                      </pre>
                    </div>
                  </div>
                ) : activeOfficialResult ? (
                  activeIsHidden ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                        <span>
                          {activeOfficialResult.passed
                            ? 'Passed hidden boundary & edge-case evaluation.'
                            : activeOfficialResult.error
                            ? 'Execution error occurred on this hidden test case.'
                            : 'Wrong Answer on hidden edge case (use + in Testcase to test edge cases).'}
                        </span>
                        <button
                          type="button"
                          onClick={() => openDebugger(-1)}
                          className="text-amber-600 dark:text-amber-400 font-semibold hover:underline flex items-center gap-1 cursor-pointer shrink-0 ml-2"
                        >
                          <Bug size={12} /> Debug Case
                        </button>
                      </div>
                      {!activeOfficialResult.passed && activeOfficialResult.error && (
                        <pre className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-900/70 text-xs font-mono text-rose-700 dark:text-rose-300 whitespace-pre-wrap">
                          {activeOfficialResult.error}
                        </pre>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2.5 text-xs font-mono">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Input</span>
                          <span className="text-[11px] font-sans text-slate-400">
                            {activeOfficialResult.points}/{activeOfficialResult.maxPoints} pts
                            {activeOfficialResult.executionTime ? ` • ${activeOfficialResult.executionTime.toFixed(3)}s` : ''}
                          </span>
                        </div>
                        <pre className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                          {activeMatchedTc?.input || '(empty)'}
                        </pre>
                      </div>

                      {!activeOfficialResult.passed && activeOfficialResult.error && (
                        <div>
                          <div className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 mb-1">Runtime / Compiler Error</div>
                          <pre className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-900/70 text-rose-700 dark:text-rose-300 whitespace-pre-wrap">
                            {activeOfficialResult.error}
                          </pre>
                        </div>
                      )}

                      <div>
                        <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">Output</div>
                        <pre
                          className={`p-2.5 rounded-lg border whitespace-pre-wrap ${
                            activeOfficialResult.passed
                              ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                              : 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {activeOfficialResult.actualOutput ||
                            (activeOfficialResult.error ? '(no output — see error above)' : '(empty)')}
                        </pre>
                      </div>

                      <div>
                        <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">Expected</div>
                        <pre className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-emerald-700 dark:text-emerald-400 whitespace-pre-wrap">
                          {activeOfficialResult.expectedOutput}
                        </pre>
                      </div>
                    </div>
                  )
                ) : null}

                {dsImages.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                      Generated Charts ({dsImages.length})
                    </div>
                    {dsImages.map((imgSrc, idx) => (
                      <div
                        key={idx}
                        className="bg-white rounded-lg border border-slate-200 dark:border-slate-700 p-2 flex justify-center"
                      >
                        <img
                          src={imgSrc}
                          alt={`Generated Chart ${idx + 1}`}
                          className="max-w-full max-h-64 object-contain rounded"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-slate-400 dark:text-slate-500 py-8">
                <p className="text-xs font-medium">You must run your code first</p>
                <p className="text-[11px] mt-0.5">Click &quot;Run Tests&quot; above to see Test Result here.</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Top Navigation Header */}
      <div className="flex flex-wrap items-center gap-3 pb-2">
        <Button
          onClick={onBack}
          variant="outline"
          size="sm"
          className="flex items-center gap-1.5 border-slate-300 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <ArrowLeft size={15} />
          <span>Back</span>
        </Button>
        
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">{question.title}</h1>
          <span className={`px-2 py-0.5 rounded-md text-xs font-semibold border ${
            question.difficulty === 'Easy' ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30' :
            question.difficulty === 'Medium' ? 'text-amber-700 dark:text-amber-400 bg-amber-500/10 border-amber-500/30' :
            'text-rose-700 dark:text-rose-400 bg-rose-500/10 border-rose-500/30'
          }`}>
            {question.difficulty}
          </span>
          <span className="px-2 py-0.5 rounded-md text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700">
            {question.category}
          </span>
        </div>
      </div>

      {/* LeetCode-style Resizable Split Pane (Adjustable Left / Right width) */}
      <ResizableSplitPane
        left={leftPanel}
        right={rightPanel}
        initialLeftPercent={45}
        minLeftPercent={25}
        maxLeftPercent={75}
        storageKey="edutech_split_ratio_questionsolver"
        leftTitle="Problem"
        rightTitle="Solution Editor"
      />

      {/* Settings Modal */}
      <EditorSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        preferences={preferences}
        onUpdate={updatePreference}
        resolvedTheme={resolvedTheme}
        setSystemTheme={setTheme}
      />

      {/* Interactive Code Debugger Modal */}
      <DebugModal
        isOpen={isDebugOpen}
        onClose={() => setIsDebugOpen(false)}
        code={code}
        languageId={selectedLanguage.id}
        testCases={publicTestCases}
        defaultStdin={question.sampleInput}
        problemTitle={question.title}
        initialCaseIndex={debugCaseIdx}
      />
    </div>
  );
}
