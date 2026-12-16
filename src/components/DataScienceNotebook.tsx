'use client';

import { useState } from 'react';
import Editor from '@monaco-editor/react';
import { useTheme } from '@/components/ThemeProvider';
import { Button } from '@/components/ui/button';
import {
  Play,
  Plus,
  Trash2,
  RotateCcw,
  Download,
  Loader2,
  Terminal,
  BarChart2,
  AlertCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';

interface NotebookCell {
  id: string;
  code: string;
  stdout: string;
  stderr: string;
  images: string[];
  isRunning: boolean;
  executionCount: number | null;
}

function makeCell(code: string): NotebookCell {
  return {
    id: `cell_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    code,
    stdout: '',
    stderr: '',
    images: [],
    isRunning: false,
    executionCount: null,
  };
}

interface DataScienceNotebookProps {
  initialCode?: string;
  onCodeChange?: (combinedCode: string) => void;
  compact?: boolean;
}

export default function DataScienceNotebook({
  initialCode,
  onCodeChange,
  compact = false,
}: DataScienceNotebookProps) {
  const { theme } = useTheme();
  const [cells, setCells] = useState<NotebookCell[]>(() => [
    makeCell(
      initialCode && !initialCode.includes('def solve():')
        ? initialCode
        : '# Write your Python Data Science / ML code here\nimport numpy as np\nimport pandas as pd\nimport matplotlib.pyplot as plt\n'
    ),
  ]);
  const [execCounter, setExecCounter] = useState(1);

  const runCell = async (cellId: string) => {
    const target = cells.find(c => c.id === cellId);
    if (!target || !target.code.trim()) return;

    setCells(prev =>
      prev.map(c => (c.id === cellId ? { ...c, isRunning: true, stderr: '' } : c))
    );

    try {
      const res = await fetch('/compiler/api/notebook/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: target.code }),
      });
      const data = await res.json();
      const nextCount = execCounter;
      setExecCounter(prev => prev + 1);

      setCells(prev =>
        prev.map(c =>
          c.id === cellId
            ? {
                ...c,
                stdout: data.stdout || '',
                stderr: data.stderr || (!res.ok ? data.error || 'Execution failed' : ''),
                images: Array.isArray(data.images) ? data.images : [],
                isRunning: false,
                executionCount: nextCount,
              }
            : c
        )
      );
    } catch (err) {
      setCells(prev =>
        prev.map(c =>
          c.id === cellId
            ? {
                ...c,
                stderr: err instanceof Error ? err.message : 'Failed to reach Python Data Science runner',
                isRunning: false,
              }
            : c
        )
      );
      toast.error('Python Data Science runner is unavailable');
    }
  };

  const runAllCells = async () => {
    for (const cell of cells) {
      await runCell(cell.id);
    }
  };

  const addCell = () => {
    setCells(prev => [...prev, makeCell('# Write Python Data Science code here\n')]);
  };

  const deleteCell = (id: string) => {
    if (cells.length <= 1) return;
    setCells(prev => prev.filter(c => c.id !== id));
  };

  const clearOutputs = () => {
    setCells(prev =>
      prev.map(c => ({ ...c, stdout: '', stderr: '', images: [], executionCount: null }))
    );
  };

  return (
    <div className={compact ? 'space-y-3 h-full overflow-y-auto p-3' : 'space-y-4'}>
      {/* Notebook Header Bar */}
      {!compact ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center text-white shadow-xs">
              <BarChart2 size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                  Data Science & ML Notebook
                </h1>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  Python 3.11 • numpy • pandas • matplotlib • seaborn • sklearn
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Run interactive Python cells with inline chart rendering via <code className="text-emerald-600 dark:text-emerald-400">plt.show()</code>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={runAllCells}
              size="sm"
              className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold gap-1.5 cursor-pointer"
            >
              <Play size={13} />
              Run All
            </Button>
            <Button
              onClick={addCell}
              size="sm"
              variant="outline"
              className="text-xs font-semibold gap-1.5 cursor-pointer"
            >
              <Plus size={13} />
              Add Cell
            </Button>
            <Button
              onClick={clearOutputs}
              size="sm"
              variant="outline"
              className="text-xs font-semibold gap-1.5 cursor-pointer"
            >
              <RotateCcw size={13} />
              Clear
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 pb-1">
          <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-md border border-emerald-200 dark:border-emerald-800">
            Data Science Notebook • plt.show() enabled
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              onClick={runAllCells}
              size="sm"
              className="h-7 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold gap-1 cursor-pointer"
            >
              <Play size={12} />
              Run All
            </Button>
            <Button
              onClick={addCell}
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-xs font-semibold gap-1 cursor-pointer"
            >
              <Plus size={12} />
              Add Cell
            </Button>
            <Button
              onClick={clearOutputs}
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-xs font-semibold gap-1 cursor-pointer"
            >
              <RotateCcw size={12} />
              Clear
            </Button>
          </div>
        </div>
      )}

      {/* Notebook Cells */}
      <div className="space-y-4">
        {cells.map((cell) => {
          const lineCount = Math.max(6, Math.min(24, cell.code.split('\n').length + 1));
          const editorHeight = lineCount * 20;

          return (
            <div
              key={cell.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs"
            >
              {/* Cell Toolbar */}
              <div className="flex items-center justify-between px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    In [{cell.isRunning ? '*' : cell.executionCount ?? ' '}]:
                  </span>
                  <span className="text-[11px] text-slate-400">Python (Data Science)</span>
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    onClick={() => runCell(cell.id)}
                    disabled={cell.isRunning}
                    size="sm"
                    className="h-7 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold gap-1 cursor-pointer"
                  >
                    {cell.isRunning ? (
                      <>
                        <Loader2 size={12} className="animate-spin" />
                        Running
                      </>
                    ) : (
                      <>
                        <Play size={12} />
                        Run
                      </>
                    )}
                  </Button>
                  {cells.length > 1 && (
                    <button
                      type="button"
                      onClick={() => deleteCell(cell.id)}
                      className="p-1.5 rounded-md text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                      title="Delete cell"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>

              {/* Code Editor */}
              <div className="border-b border-slate-100 dark:border-slate-800">
                <Editor
                  height={`${editorHeight}px`}
                  language="python"
                  theme={theme === 'dark' ? 'vs-dark' : 'light'}
                  value={cell.code}
                  onChange={(val) =>
                    setCells(prev => {
                      const next = prev.map(c => (c.id === cell.id ? { ...c, code: val || '' } : c));
                      if (onCodeChange) {
                        onCodeChange(next.map(c => c.code).join('\n\n'));
                      }
                      return next;
                    })
                  }
                  options={{
                    minimap: { enabled: false },
                    scrollBeyondLastLine: false,
                    fontSize: 13,
                    lineNumbers: 'on',
                    automaticLayout: true,
                    padding: { top: 10, bottom: 10 },
                  }}
                />
              </div>

              {/* Cell Output (stdout / stderr / inline charts) */}
              {(cell.stdout || cell.stderr || cell.images.length > 0) && (
                <div className="p-4 bg-slate-50/70 dark:bg-slate-950/60 space-y-3">
                  {cell.stdout && (
                    <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 mb-1.5">
                        <Terminal size={12} />
                        Output
                      </div>
                      <pre className="text-xs font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap overflow-x-auto">
                        {cell.stdout}
                      </pre>
                    </div>
                  )}

                  {cell.stderr && (
                    <div className="rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 p-3">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-red-600 dark:text-red-400 mb-1">
                        <AlertCircle size={12} />
                        Error
                      </div>
                      <pre className="text-xs font-mono text-red-700 dark:text-red-300 whitespace-pre-wrap overflow-x-auto">
                        {cell.stderr}
                      </pre>
                    </div>
                  )}

                  {cell.images.length > 0 && (
                    <div className="grid grid-cols-1 gap-4">
                      {cell.images.map((imgSrc, idx) => (
                        <div
                          key={idx}
                          className="relative group bg-white rounded-xl border border-slate-200 dark:border-slate-700 p-3 flex flex-col items-center shadow-xs"
                        >
                          <img
                            src={imgSrc}
                            alt={`Plot ${idx + 1}`}
                            className="max-w-full max-h-[480px] object-contain rounded-lg"
                          />
                          <a
                            href={imgSrc}
                            download={`plot_${idx + 1}.png`}
                            className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-emerald-600 transition-colors"
                          >
                            <Download size={12} />
                            Download PNG
                          </a>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
