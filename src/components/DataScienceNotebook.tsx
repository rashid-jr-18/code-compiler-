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
  Sparkles,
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

const TEMPLATES: Record<string, { label: string; cells: string[] }> = {
  regression: {
    label: 'Linear Regression & Plot',
    cells: [
      `import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
import seaborn as sns
from sklearn.linear_model import LinearRegression
from sklearn.metrics import r2_score

# Sample housing data
rng = np.random.default_rng(42)
df = pd.DataFrame({"area": rng.uniform(500, 2500, 120)})
df["rooms"] = (df["area"] / 600 + rng.normal(0, 0.5, 120)).round()
df["price"] = df["area"] * 50 + df["rooms"] * 3000 + rng.normal(0, 8000, 120)

X, y = df[["area", "rooms"]], df["price"]
model = LinearRegression().fit(X, y)
df["predicted"] = model.predict(X)
print(f"R2 Score: {r2_score(y, df['predicted']):.2f}")
print(df.head())

plt.figure(figsize=(8, 4.5))
sns.regplot(data=df, x="area", y="price", line_kws={"color": "#ef4444"})
plt.title("Area vs Price (Linear Regression)")
plt.xlabel("Area (sq ft)")
plt.ylabel("Price ($)")
plt.grid(alpha=0.25)
plt.show()`,
    ],
  },
  pandas: {
    label: 'Pandas Sales EDA',
    cells: [
      `import pandas as pd
import matplotlib.pyplot as plt

data = {
    "Region": ["North", "South", "East", "West", "North", "South", "East", "West"],
    "Quarter": ["Q1", "Q1", "Q1", "Q1", "Q2", "Q2", "Q2", "Q2"],
    "Revenue": [42000, 38000, 51000, 29000, 48000, 44000, 56000, 35000],
}
df = pd.DataFrame(data)
summary = df.groupby("Region")["Revenue"].agg(["sum", "mean"]).round(2)
print(summary)

plt.figure(figsize=(7, 4))
summary["sum"].plot(kind="bar", color=["#2563eb", "#0ea5e9", "#10b981", "#f59e0b"])
plt.title("Total Revenue by Region")
plt.ylabel("Revenue ($)")
plt.xticks(rotation=0)
plt.grid(axis="y", alpha=0.25)
plt.show()`,
    ],
  },
  kmeans: {
    label: 'K-Means Clustering',
    cells: [
      `import numpy as np
import matplotlib.pyplot as plt
from sklearn.cluster import KMeans

rng = np.random.default_rng(7)
X = np.vstack([
    rng.normal([2, 2], 0.6, (40, 2)),
    rng.normal([7, 7], 0.7, (40, 2)),
    rng.normal([2, 8], 0.6, (40, 2)),
])

kmeans = KMeans(n_clusters=3, n_init=10, random_state=42).fit(X)
print("Cluster centers:\\n", kmeans.cluster_centers_.round(2))

plt.figure(figsize=(7, 4.5))
plt.scatter(X[:, 0], X[:, 1], c=kmeans.labels_, cmap="viridis", s=45, alpha=0.85)
plt.scatter(kmeans.cluster_centers_[:, 0], kmeans.cluster_centers_[:, 1], c="red", marker="X", s=180, label="Centroids")
plt.title("Customer Segmentation (K-Means)")
plt.legend()
plt.grid(alpha=0.25)
plt.show()`,
    ],
  },
};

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

export default function DataScienceNotebook() {
  const { theme } = useTheme();
  const [cells, setCells] = useState<NotebookCell[]>(() =>
    TEMPLATES.regression.cells.map(makeCell)
  );
  const [execCounter, setExecCounter] = useState(1);
  const [activeTemplate, setActiveTemplate] = useState<string>('regression');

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

  const loadTemplate = (key: string) => {
    const tpl = TEMPLATES[key];
    if (!tpl) return;
    setActiveTemplate(key);
    setCells(tpl.cells.map(makeCell));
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
    <div className="space-y-4">
      {/* Notebook Header Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center text-white shadow-xs">
            <BarChart2 size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2">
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
          {/* Template Selector */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-slate-200 dark:border-slate-700">
            {Object.entries(TEMPLATES).map(([key, tpl]) => (
              <button
                key={key}
                type="button"
                onClick={() => loadTemplate(key)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  activeTemplate === key
                    ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-2xs font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tpl.label}
              </button>
            ))}
          </div>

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

      {/* Notebook Cells */}
      <div className="space-y-4">
        {cells.map((cell) => {
          const lineCount = Math.max(4, Math.min(24, cell.code.split('\n').length + 1));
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
                    setCells(prev =>
                      prev.map(c => (c.id === cell.id ? { ...c, code: val || '' } : c))
                    )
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

      {/* Note on multi-cell state */}
      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
        <Sparkles size={13} className="text-emerald-500 shrink-0" />
        <span>
          Tip: Each cell runs in an isolated 15s sandbox—include your imports and dataset setup in the cell you run.
        </span>
      </div>
    </div>
  );
}
