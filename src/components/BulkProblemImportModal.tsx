'use client';

import React, { useRef, useState } from 'react';
import {
  Upload,
  FileText,
  X,
  CheckSquare,
  Square,
  AlertTriangle,
  CheckCircle2,
  Download,
  ChevronDown,
  ChevronRight,
  Loader2,
  Sparkles,
  Lock,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import { Question } from '@/types';
import { ParsedBulkProblem } from '@/lib/bulk-problem-parser';
import ProblemDescriptionRenderer from '@/components/ProblemDescriptionRenderer';

interface BulkProblemImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: 'library' | 'assignment';
  onImported: (createdQuestions: Question[]) => void;
}

const SAMPLE_TXT_TEMPLATE = `Problem 1: Count Passing Students
Difficulty: Easy
Category: Arrays
Languages: Python, C++, Java
Description:
Given N student exam marks, count how many students passed (mark >= 40).
First line is integer N. Second line contains N space-separated marks.

Test Case 1 (Public, 20 pts):
Input:
5
35 40 78 22 90
Expected Output:
3

Test Case 2 (Public, 20 pts):
Input:
4
10 25 39 15
Expected Output:
0

Test Case 3 (Hidden, 30 pts):
Input:
6
100 40 41 39 0 85
Expected Output:
4

Test Case 4 (Hidden, 30 pts):
Input:
3
50 60 70
Expected Output:
3

---PROBLEM---

Problem 2: Daily Sales Revenue Summary
Track: Data Science
Difficulty: Medium
Category: Data Science
Tags: Data Science, Pandas
Languages: Python
Description:
Given comma-separated daily sales values on one line, compute and print the total revenue as an integer using pandas.

Test Case 1 (Public, 40 pts):
Input:
100,200,300
Expected Output:
600

Test Case 2 (Hidden, 60 pts):
Input:
120,80,50,150
Expected Output:
400
`;

const SAMPLE_JSON_TEMPLATE = JSON.stringify(
  [
    {
      title: 'Count Passing Students',
      difficulty: 'Easy',
      category: 'Arrays',
      languages: ['Python', 'C++'],
      description: 'Given N marks, count how many students scored >= 40.',
      testCases: [
        { input: '5\n35 40 78 22 90', expectedOutput: '3', points: 40, isHidden: false },
        { input: '4\n10 25 39 15', expectedOutput: '0', points: 60, isHidden: true },
      ],
    },
    {
      title: 'Even Number Sum',
      difficulty: 'Easy',
      category: 'Fundamentals',
      languages: ['Python'],
      description: 'Read space-separated integers and print the sum of even numbers.',
      testCases: [
        { input: '1 2 3 4 5 6', expectedOutput: '12', points: 40, isHidden: false },
        { input: '1 3 5', expectedOutput: '0', points: 60, isHidden: true },
      ],
    },
  ],
  null,
  2
);

export default function BulkProblemImportModal({
  isOpen,
  onClose,
  mode,
  onImported,
}: BulkProblemImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [inputMode, setInputMode] = useState<'file' | 'paste'>('file');
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [problems, setProblems] = useState<ParsedBulkProblem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [parseError, setParseError] = useState('');

  if (!isOpen) return null;

  const resetModalState = () => {
    setRawText('');
    setFileName('');
    setProblems([]);
    setSelectedIds(new Set());
    setExpandedId(null);
    setParseError('');
  };

  const handleClose = () => {
    if (isParsing || isSaving) return;
    resetModalState();
    onClose();
  };

  const applyParsedResult = (list: ParsedBulkProblem[]) => {
    setProblems(list);
    const validIds = new Set(
      list
        .filter((p) => p.testCases.length > 0 || p.isDataScience)
        .map((p) => p.tempId)
    );
    setSelectedIds(validIds);
    setExpandedId(list[0]?.tempId || null);
  };

  const handleFileUpload = async (file: File) => {
    setParseError('');
    setFileName(file.name);
    setIsParsing(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/compiler/api/questions/bulk', {
        method: 'POST',
        headers: { 'x-user-role': 'FACULTY' },
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to parse document');
      }
      const list: ParsedBulkProblem[] = Array.isArray(data.problems) ? data.problems : [];
      if (list.length === 0) {
        throw new Error('No problems could be extracted from this file. Try the template format.');
      }
      applyParsedResult(list);
      toast.success(`Extracted ${list.length} problem${list.length === 1 ? '' : 's'} from ${file.name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to parse file';
      setParseError(msg);
      toast.error(msg);
    } finally {
      setIsParsing(false);
    }
  };

  const handleParseText = async () => {
    if (!rawText.trim()) {
      toast.error('Please paste your problem bank document text first.');
      return;
    }
    setParseError('');
    setIsParsing(true);
    try {
      const res = await fetch('/compiler/api/questions/bulk', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'FACULTY',
        },
        body: JSON.stringify({ action: 'parse', rawText }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to extract problems');
      }
      const list: ParsedBulkProblem[] = Array.isArray(data.problems) ? data.problems : [];
      if (list.length === 0) {
        throw new Error('No problems detected in text.');
      }
      applyParsedResult(list);
      toast.success(`Extracted ${list.length} problem${list.length === 1 ? '' : 's'}!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to parse text';
      setParseError(msg);
      toast.error(msg);
    } finally {
      setIsParsing(false);
    }
  };

  const toggleSelect = (tempId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(tempId)) next.delete(tempId);
      else next.add(tempId);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === problems.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(problems.map((p) => p.tempId)));
    }
  };

  const updateProblemTitle = (tempId: string, newTitle: string) => {
    setProblems((prev) =>
      prev.map((p) => (p.tempId === tempId ? { ...p, title: newTitle } : p))
    );
  };

  const addQuickTestCase = (tempId: string) => {
    setProblems((prev) =>
      prev.map((p) =>
        p.tempId === tempId
          ? {
              ...p,
              warnings: [],
              testCases: [
                ...p.testCases,
                {
                  input: p.sampleInput || '',
                  expectedOutput: p.sampleOutput || '',
                  points: 100,
                  description: p.isDataScience ? 'Chart & Output Evaluation' : 'Sample Case 1',
                  isHidden: false,
                },
              ],
            }
          : p
      )
    );
    setSelectedIds((prev) => new Set(prev).add(tempId));
  };

  const updateTestCaseField = (
    tempId: string,
    tcIdx: number,
    field: 'input' | 'expectedOutput',
    val: string
  ) => {
    setProblems((prev) =>
      prev.map((p) => {
        if (p.tempId !== tempId) return p;
        const nextCases = p.testCases.map((tc, i) =>
          i === tcIdx ? { ...tc, [field]: val } : tc
        );
        return { ...p, testCases: nextCases };
      })
    );
  };

  const handleConfirmImport = async () => {
    const selected = problems.filter((p) => selectedIds.has(p.tempId));
    if (selected.length === 0) {
      toast.error('Select at least one problem to import.');
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch('/compiler/api/questions/bulk', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'FACULTY',
        },
        body: JSON.stringify({ action: 'create', problems: selected }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save problems');
      }

      const created: Question[] = Array.isArray(data.created) ? data.created : [];
      if (data.skipped?.length > 0) {
        toast.error(
          `${data.skipped.length} problem(s) skipped: ${data.skipped[0]?.reason || 'Missing required fields'}`
        );
      }

      if (created.length > 0) {
        onImported(created);
        resetModalState();
        onClose();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bulk import failed');
    } finally {
      setIsSaving(false);
    }
  };

  const downloadTemplate = (kind: 'txt' | 'json') => {
    const content = kind === 'txt' ? SAMPLE_TXT_TEMPLATE : SAMPLE_JSON_TEMPLATE;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `bulk_problems_template.${kind}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/80 dark:bg-slate-950/60">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-600/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 flex items-center justify-center shrink-0">
              <Upload size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {mode === 'assignment'
                  ? 'Upload Document -> Library & Add to Assessment'
                  : 'Bulk Upload Problems to Library'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Upload a multi-problem file (.docx Word, .txt, .md, .csv, or .json) to extract each problem separately.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {problems.length === 0 ? (
            <>
              {/* Source Mode Tabs & Template Downloads */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setInputMode('file')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      inputMode === 'file'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Upload Document File
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputMode('paste')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      inputMode === 'paste'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Paste Multi-Problem Text
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => downloadTemplate('txt')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 cursor-pointer"
                  >
                    <Download size={13} />
                    <span>Sample Word/Text Template</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadTemplate('json')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 cursor-pointer"
                  >
                    <Download size={13} />
                    <span>JSON Template</span>
                  </button>
                </div>
              </div>

              {parseError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                  <span>{parseError}</span>
                </div>
              )}

              {inputMode === 'file' ? (
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const f = e.dataTransfer.files?.[0];
                    if (f) handleFileUpload(f);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-500 rounded-2xl p-10 text-center cursor-pointer bg-slate-50/70 dark:bg-slate-950/50 transition-colors space-y-3"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".docx,.txt,.md,.json,.csv"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleFileUpload(f);
                      e.target.value = '';
                    }}
                  />
                  {isParsing ? (
                    <div className="flex flex-col items-center gap-2 text-blue-600 dark:text-blue-400">
                      <Loader2 size={32} className="animate-spin" />
                      <p className="text-sm font-semibold">Extracting problems from {fileName}...</p>
                    </div>
                  ) : (
                    <>
                      <div className="w-12 h-12 rounded-2xl bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto">
                        <FileText size={24} />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">
                          Click to browse or drag & drop your problems document
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                          Supports <strong>.docx (Word)</strong>, <strong>.txt</strong>, <strong>.md</strong>, <strong>.csv</strong>, and <strong>.json</strong> (e.g. 10 problems in one file)
                        </p>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <textarea
                    rows={11}
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    placeholder={`Paste multiple problems here (separate with ---PROBLEM--- or Problem 1:, Problem 2:, ...)\n\n${SAMPLE_TXT_TEMPLATE.slice(0, 320)}...`}
                    className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y"
                  />
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      onClick={handleParseText}
                      disabled={isParsing}
                      className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold gap-1.5 cursor-pointer"
                    >
                      {isParsing ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                      <span>Extract Problems</span>
                    </Button>
                  </div>
                </div>
              )}
            </>
          ) : (
            /* Preview & Selection List */
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    {selectedIds.size === problems.length ? (
                      <CheckSquare size={16} className="text-blue-600" />
                    ) : (
                      <Square size={16} className="text-slate-400" />
                    )}
                    <span>
                      Selected {selectedIds.size} of {problems.length} extracted problem{problems.length === 1 ? '' : 's'}
                    </span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={resetModalState}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Upload Different File
                </button>
              </div>

              <div className="space-y-2.5">
                {problems.map((p, idx) => {
                  const isChecked = selectedIds.has(p.tempId);
                  const isExpanded = expandedId === p.tempId;
                  const pubCount = p.testCases.filter((tc) => !tc.isHidden).length;
                  const hidCount = p.testCases.filter((tc) => tc.isHidden).length;
                  const totalCasePts = p.testCases.reduce((s, tc) => s + (Number(tc.points) || 0), 0);
                  const needsCases = !p.isDataScience && p.testCases.filter((tc) => tc.expectedOutput.trim()).length === 0;

                  return (
                    <div
                      key={p.tempId}
                      className={`rounded-xl border transition-colors ${
                        isChecked
                          ? 'border-blue-400 dark:border-blue-700 bg-blue-50/30 dark:bg-blue-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                      }`}
                    >
                      <div className="p-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => toggleSelect(p.tempId)}
                            className="shrink-0 cursor-pointer"
                          >
                            {isChecked ? (
                              <CheckSquare size={17} className="text-blue-600" />
                            ) : (
                              <Square size={17} className="text-slate-400" />
                            )}
                          </button>

                          <span className="text-xs font-bold text-slate-400 shrink-0">#{idx + 1}</span>

                          <input
                            type="text"
                            value={p.title}
                            onChange={(e) => updateProblemTitle(p.tempId, e.target.value)}
                            className="flex-1 min-w-0 px-2 py-1 text-xs font-bold text-slate-900 dark:text-white bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500"
                          />
                        </div>

                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border ${
                              p.isDataScience
                                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                : 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30'
                            }`}
                          >
                            {p.isDataScience ? 'Data Science' : 'Programming'}
                          </span>
                          <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                            {p.difficulty} • {p.category}
                          </span>
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                              needsCases
                                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {pubCount} Public • {hidCount} Hidden ({totalCasePts} pts)
                          </span>
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : p.tempId)}
                            className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                            title="Preview problem & test cases"
                          >
                            {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                          </button>
                        </div>
                      </div>

                      {needsCases && (
                        <div className="px-3 pb-2.5 flex items-center justify-between gap-2 text-[11px] text-amber-700 dark:text-amber-300">
                          <span className="flex items-center gap-1">
                            <AlertTriangle size={12} /> No expected output test case detected for this problem.
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              addQuickTestCase(p.tempId);
                              setExpandedId(p.tempId);
                            }}
                            className="font-semibold underline cursor-pointer"
                          >
                            + Add Sample Test Case
                          </button>
                        </div>
                      )}

                      {isExpanded && (
                        <div className="px-4 pb-3.5 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-500 mb-1">Description</div>
                            <div className="bg-slate-50 dark:bg-slate-950 p-3 rounded-lg border border-slate-200 dark:border-slate-800 max-h-48 overflow-y-auto">
                              <ProblemDescriptionRenderer content={p.description} />
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <div className="text-[10px] font-bold uppercase text-slate-500">
                              Test Cases ({p.testCases.length})
                            </div>
                            {p.testCases.map((tc, tcIdx) => (
                              <div
                                key={tcIdx}
                                className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px]"
                              >
                                <div>
                                  <div className="flex items-center justify-between text-[10px] font-sans font-semibold text-slate-500 mb-0.5">
                                    <span className="flex items-center gap-1">
                                      {tc.isHidden && <Lock size={10} className="text-amber-500" />}
                                      Case {tcIdx + 1} ({tc.isHidden ? 'Hidden' : 'Public'} • {tc.points} pts) — Input
                                    </span>
                                  </div>
                                  <textarea
                                    rows={2}
                                    value={tc.input}
                                    onChange={(e) => updateTestCaseField(p.tempId, tcIdx, 'input', e.target.value)}
                                    className="w-full p-1.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200"
                                  />
                                </div>
                                <div>
                                  <div className="text-[10px] font-sans font-semibold text-slate-500 mb-0.5">
                                    Expected Output
                                  </div>
                                  <textarea
                                    rows={2}
                                    value={tc.expectedOutput}
                                    onChange={(e) =>
                                      updateTestCaseField(p.tempId, tcIdx, 'expectedOutput', e.target.value)
                                    }
                                    className="w-full p-1.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-emerald-700 dark:text-emerald-400"
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        {problems.length > 0 && (
          <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 flex items-center justify-between gap-3">
            <span className="text-xs text-slate-600 dark:text-slate-400">
              {mode === 'assignment'
                ? 'Each problem saves individually to Problem Library AND auto-loads into Selected Problems.'
                : 'Each selected problem will be added individually to the Problem Library.'}
            </span>

            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={handleClose} disabled={isSaving}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleConfirmImport}
                disabled={isSaving || selectedIds.size === 0}
                className="bg-blue-600 hover:bg-blue-700 text-white font-semibold gap-1.5 cursor-pointer"
              >
                {isSaving ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                <span>
                  {mode === 'assignment'
                    ? `Import ${selectedIds.size} & Add to Selected`
                    : `Import ${selectedIds.size} to Library`}
                </span>
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
