'use client';

import { useState, useRef, useEffect } from 'react';
import { Editor } from '@monaco-editor/react';
import { useEditorStore } from '@/store/editorStore';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import toast, { Toaster } from 'react-hot-toast';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { useTheme } from '@/components/ThemeProvider';
import {
  Code2,
  Play,
  Terminal,
  Loader2,
  Globe,
  Database,
  Bug,
  Square,
  CornerDownLeft,
} from 'lucide-react';
import { getMonacoLanguage } from '@/config/languages';
import { useEditorPreferences } from '@/hooks/useEditorPreferences';
import DebugModal from '@/components/DebugModal';
import { registerMonacoThemes } from '@/lib/monaco-themes';
import WebPreview from '@/components/WebPreview';
import SqlResultTable from '@/components/SqlResultTable';
import ResizableSplitPane from '@/components/ui/ResizableSplitPane';

interface TerminalEntry {
  type: 'stdout' | 'stdin' | 'stderr';
  text: string;
}

export default function CodeCompiler() {
  const { resolvedTheme } = useTheme();
  const [isDebugOpen, setIsDebugOpen] = useState(false);
  const [execMeta, setExecMeta] = useState<{ time?: string | null; exitCode?: number | null } | null>(null);
  const [terminalEntries, setTerminalEntries] = useState<TerminalEntry[]>([]);
  const [pendingStdin, setPendingStdin] = useState('');
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [interactiveStage, setInteractiveStage] = useState<'connecting' | 'compile' | 'run' | null>(null);
  const [compileFailed, setCompileFailed] = useState(false);
  const { preferences } = useEditorPreferences();

  const abortControllerRef = useRef<AbortController | null>(null);
  const activeSessionRef = useRef<string | null>(null);
  const stdinInputRef = useRef<HTMLInputElement>(null);
  const terminalEndRef = useRef<HTMLDivElement>(null);

  const {
    selectedLanguage,
    code,
    input,
    stdout,
    stderr,
    compileOutput,
    isLoading,
    activeTab,
    setCode,
    setInput,
    setStdout,
    setStderr,
    setCompileOutput,
    setActiveTab,
    setIsLoading,
  } = useEditorStore();

  const isWebMode = selectedLanguage.id === 100 || selectedLanguage.extension === 'html';
  const isSqlMode = selectedLanguage.id === 82 || selectedLanguage.extension === 'sql';

  const appendEntry = (type: TerminalEntry['type'], text: string) => {
    if (!text) return;
    setTerminalEntries((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.type === type) {
        const next = [...prev];
        next[next.length - 1] = { type, text: last.text + text };
        return next;
      }
      return [...prev, { type, text }];
    });
  };

  useEffect(() => {
    terminalEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [terminalEntries, isLoading]);

  useEffect(() => {
    if (activeSessionId && interactiveStage === 'run') {
      stdinInputRef.current?.focus();
    }
  }, [activeSessionId, interactiveStage]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      if (activeSessionRef.current) {
        fetch(`/compiler/api/piston/interactive?sessionId=${encodeURIComponent(activeSessionRef.current)}`, {
          method: 'DELETE',
        }).catch(() => {});
      }
    };
  }, []);

  const stopInteractiveSession = async () => {
    abortControllerRef.current?.abort();
    const sid = activeSessionRef.current;
    activeSessionRef.current = null;
    setActiveSessionId(null);
    setInteractiveStage(null);
    setIsLoading(false);

    if (sid) {
      await fetch('/compiler/api/piston/interactive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'stop', sessionId: sid }),
      }).catch(() => {});
      appendEntry('stderr', '\n[Execution stopped by user]\n');
    }
  };

  const runSqlBatch = async () => {
    setIsLoading(true);
    setStdout('');
    setStderr('');
    setCompileOutput('');
    setTerminalEntries([]);
    setExecMeta(null);

    const toastId = toast.loading('Running SQL query...');
    try {
      const response = await fetch('/compiler/api/piston/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source_code: code,
          language_id: selectedLanguage.id,
          stdin: '',
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result?.details || result?.error || `Execution failed (${response.status})`);
      }
      setStdout(result.stdout || '');
      setStderr(result.stderr || '');
      setCompileOutput(result.compile_output || '');
      setExecMeta({
        time: result.time ?? null,
        exitCode: result.run?.code ?? (result.status?.id === 3 ? 0 : 1),
      });
      if (result.status?.id !== 3) {
        toast.error('SQL error', { id: toastId });
        setActiveTab('stderr');
      } else {
        toast.success('Query completed', { id: toastId });
        setActiveTab('stdout');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to execute query';
      setStderr(msg);
      setActiveTab('stderr');
      toast.error(msg, { id: toastId });
    } finally {
      setIsLoading(false);
    }
  };

  const runInteractive = async () => {
    if (activeSessionRef.current) {
      await stopInteractiveSession();
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsLoading(true);
    setStdout('');
    setStderr('');
    setCompileOutput('');
    setInput('');
    setPendingStdin('');
    setTerminalEntries([]);
    setExecMeta(null);
    setCompileFailed(false);
    setInteractiveStage('connecting');
    setActiveTab('stdout');

    let collectedStdout = '';
    let collectedStderr = '';
    let collectedCompile = '';

    try {
      const startRes = await fetch('/compiler/api/piston/interactive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'start',
          source_code: code,
          language_id: selectedLanguage.id,
        }),
        signal: controller.signal,
      });

      const startData = await startRes.json().catch(() => ({}));
      if (!startRes.ok || !startData.sessionId) {
        throw new Error(startData.error || `Failed to start execution (${startRes.status})`);
      }

      const sid: string = startData.sessionId;
      activeSessionRef.current = sid;
      setActiveSessionId(sid);

      let cursor = 0;
      while (!controller.signal.aborted) {
        const pollRes = await fetch(
          `/compiler/api/piston/interactive?sessionId=${encodeURIComponent(sid)}&cursor=${cursor}`,
          { signal: controller.signal }
        );
        const pollData = await pollRes.json().catch(() => ({}));
        if (!pollRes.ok) {
          throw new Error(pollData.error || `Lost interactive session (${pollRes.status})`);
        }

        if (pollData.stage === 'compile' || pollData.stage === 'run' || pollData.stage === 'connecting') {
          setInteractiveStage(pollData.stage);
        }

        const chunks: Array<{ seq: number; stream: 'stdout' | 'stderr' | 'compile'; data: string }> =
          Array.isArray(pollData.chunks) ? pollData.chunks : [];

        for (const chunk of chunks) {
          if (chunk.stream === 'compile') {
            collectedCompile += chunk.data;
            setCompileOutput(collectedCompile);
          } else if (chunk.stream === 'stderr') {
            collectedStderr += chunk.data;
            setStderr(collectedStderr);
            appendEntry('stderr', chunk.data);
          } else {
            collectedStdout += chunk.data;
            setStdout(collectedStdout);
            appendEntry('stdout', chunk.data);
          }
        }

        cursor = typeof pollData.nextCursor === 'number' ? pollData.nextCursor : cursor + chunks.length;

        if (pollData.done) {
          const exitCode: number = pollData.exitCode ?? 0;
          const isCompileFailure =
            typeof pollData.compileExitCode === 'number' && pollData.compileExitCode !== 0;
          setCompileFailed(isCompileFailure);
          const elapsedSec =
            typeof pollData.elapsedMs === 'number' ? (pollData.elapsedMs / 1000).toFixed(2) : null;

          setExecMeta({ time: elapsedSec, exitCode });

          if (pollData.errorMessage) {
            const nextErr = collectedStderr ? `${collectedStderr}\n${pollData.errorMessage}` : pollData.errorMessage;
            setStderr(nextErr);
            setActiveTab('stderr');
            toast.error(pollData.errorMessage);
          } else if (isCompileFailure && collectedCompile) {
            setActiveTab('stderr');
            toast.error('Compilation failed');
          } else if (pollData.signal === 'SIGKILL' || pollData.signal === 'SIGTERM') {
          } else if (pollData.signal === 'SIGKILL' || pollData.signal === 'SIGTERM') {
            const timeoutNote =
              pollData.elapsedMs && pollData.elapsedMs < 8000
                ? 'Execution timed out (5s server wall limit reached while waiting for input). To enable 60s interactive input on the server, run: docker compose up -d piston'
                : 'Execution timed out after waiting for input.';
            const nextErr = collectedStderr ? `${collectedStderr}\n${timeoutNote}` : timeoutNote;
            setStderr(nextErr);
            setActiveTab('stderr');
            toast.error('Execution timed out');
          } else if (exitCode !== 0) {
            if (!collectedStderr && collectedStdout) {
              setStderr(collectedStdout);
            }
            setActiveTab('stderr');
            toast.error('Execution error');
          } else {
            toast.success('Execution completed');
          }
          break;
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      const rawMessage = err instanceof Error ? err.message : 'An unknown error occurred';
      const friendlyMessage =
        rawMessage.toLowerCase().includes('failed to fetch') || rawMessage.toLowerCase().includes('network')
          ? 'Network error: Unable to reach the execution server. Please check your connection.'
          : rawMessage;
      setStderr(friendlyMessage);
      setActiveTab('stderr');
      toast.error(friendlyMessage);
    } finally {
      activeSessionRef.current = null;
      setActiveSessionId(null);
      setInteractiveStage(null);
      setIsLoading(false);
    }
  };

  const handleSendStdin = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const sid = activeSessionRef.current;
    if (!sid) return;

    const lineToSend = `${pendingStdin}\n`;
    setPendingStdin('');
    appendEntry('stdin', lineToSend);
    setInput(input ? `${input}\n${pendingStdin}` : pendingStdin);

    try {
      const res = await fetch('/compiler/api/piston/interactive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'stdin',
          sessionId: sid,
          stdin: lineToSend,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || 'Program already exited');
      }
    } catch {
      toast.error('Failed to send input to running program');
    }
    stdinInputRef.current?.focus();
  };

  const handleCodeChange = (value: string | undefined) => {
    const nextCode = value || '';
    setCode(nextCode);
    if (!nextCode.trim()) {
      setInput('');
      setStdout('');
      setStderr('');
      setCompileOutput('');
      setTerminalEntries([]);
      setExecMeta(null);
    }
  };

  const handleRunCode = async () => {
    if (isWebMode) {
      toast.success('Live Preview updated');
      return;
    }
    if (isSqlMode) {
      await runSqlBatch();
      return;
    }
    await runInteractive();
  };

  return (
    <div className="w-full min-h-[calc(100vh-120px)] bg-transparent text-slate-900 dark:text-slate-100">
      <div className="w-full mx-auto px-2 sm:px-4 py-2 sm:py-4">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-6 border-b border-slate-300 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2.5 mb-1">
              <div className="w-8 h-8 rounded-lg bg-blue-600/10 dark:bg-blue-500/20 flex items-center justify-center text-blue-600 dark:text-blue-400">
                {isWebMode ? <Globe size={18} /> : isSqlMode ? <Database size={18} /> : <Terminal size={18} />}
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Code Playground
              </h1>
            </div>
            <p className="text-sm lg:text-base text-slate-600 dark:text-slate-400">
              {isWebMode
                ? 'Interactive live web preview with real-time reload & dev console.'
                : isSqlMode
                ? 'Structured database query workspace with interactive tabular result viewer.'
                : 'Write, compile, and run interactive code with live step-by-step terminal input.'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <LanguageSwitcher className="w-52" />

            <Button
              onClick={() => setIsDebugOpen(true)}
              variant="debug"
              className="h-9 px-3.5 text-xs lg:text-sm font-semibold rounded-lg shadow-xs flex items-center gap-1.5 transition-all text-white cursor-pointer shrink-0"
            >
              <Bug size={14} />
              <span>Debug</span>
            </Button>

            {isLoading && activeSessionId && (
              <Button
                type="button"
                onClick={stopInteractiveSession}
                variant="outline"
                className="h-9 px-3.5 text-xs lg:text-sm font-semibold rounded-lg border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Square size={12} fill="currentColor" />
                <span>Stop</span>
              </Button>
            )}

            <Button
              onClick={handleRunCode}
              disabled={isLoading}
              variant="success"
              className="h-9 px-4 text-xs lg:text-sm font-semibold rounded-lg shadow-xs flex items-center gap-2 transition-all disabled:opacity-50 text-white cursor-pointer shrink-0"
            >
              {isLoading ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  <span>Running...</span>
                </>
              ) : (
                <>
                  <Play size={14} fill="currentColor" />
                  <span>Run</span>
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Main Resizable Split Pane */}
        <ResizableSplitPane
          hideModeSwitcher={true}
          leftTitle="Code Editor"
          rightTitle={isWebMode ? 'Live Preview' : 'Interactive Console'}
          left={
            <div className="flex flex-col gap-4 h-full pr-0 lg:pr-1">
              <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl shadow-sm overflow-hidden flex flex-col">
                <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-900 text-blue-700 dark:text-blue-400 text-xs font-mono font-medium truncate">
                      <Code2 size={13} className="shrink-0" />
                      Main.{selectedLanguage.extension}
                    </span>
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                      {selectedLanguage.name.replace(/\s*\(.*?\)/g, '').trim()}
                    </span>
                  </div>
                </div>

                <div className="h-[clamp(360px,calc(100vh-270px),780px)]">
                  <Editor
                    height="100%"
                    language={getMonacoLanguage(selectedLanguage.id)}
                    value={code}
                    onChange={handleCodeChange}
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
            </div>
          }
          right={
            <div className="flex flex-col h-full pl-0 lg:pl-1">
              {isWebMode ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl shadow-sm overflow-hidden h-[clamp(400px,calc(100vh-230px),820px)]">
                  <WebPreview htmlCode={code} />
                </div>
              ) : isSqlMode ? (
                <SqlResultTable output={stdout} error={stderr} isLoading={isLoading} />
              ) : (
                <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl shadow-sm p-4 flex flex-col flex-1 h-full">
                  <div className="flex items-center justify-between mb-3 gap-2">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                        Interactive Console
                      </h2>
                      {isLoading && activeSessionId && (
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800">
                          <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-pulse" />
                          {interactiveStage === 'compile'
                            ? 'Compiling...'
                            : interactiveStage === 'connecting'
                            ? 'Starting...'
                            : 'Live Session'}
                        </span>
                      )}
                    </div>
                    {execMeta && (
                      <div className="flex items-center gap-2 text-[11px] font-mono shrink-0">
                        {execMeta.exitCode !== null && execMeta.exitCode !== undefined && (
                          <span
                            className={`px-2 py-0.5 rounded border whitespace-nowrap ${
                              execMeta.exitCode === 0
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
                                : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-800'
                            }`}
                          >
                            Exit: {execMeta.exitCode}
                          </span>
                        )}
                        {execMeta.time && (
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                            {execMeta.time}s
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <Tabs
                    value={activeTab}
                    onValueChange={(value) => setActiveTab(value as 'stdout' | 'stderr' | 'compile')}
                    className="w-full flex-1 flex flex-col"
                  >
                    <TabsList className="grid w-full grid-cols-2 bg-slate-200 dark:bg-slate-800 rounded-lg p-1 mb-3 border border-slate-300/80 dark:border-slate-700">
                      <TabsTrigger
                        value="stdout"
                        className="text-xs font-medium data-[state=active]:bg-white dark:data-[state=active]:bg-slate-900 data-[state=active]:text-slate-900 dark:data-[state=active]:text-white data-[state=active]:shadow-sm rounded-md transition-colors flex items-center justify-center gap-1.5"
                      >
                        <span>Terminal Output</span>
                        {(terminalEntries.length > 0 || stdout) && (
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        )}
                      </TabsTrigger>
                      <TabsTrigger
                        value="stderr"
                        className="text-xs font-medium data-[state=active]:bg-white dark:data-[state=active]:bg-slate-900 data-[state=active]:text-slate-900 dark:data-[state=active]:text-white data-[state=active]:shadow-sm rounded-md transition-colors flex items-center justify-center gap-1.5"
                      >
                        <span>Error</span>
                        {(stderr || compileOutput) && <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />}
                      </TabsTrigger>
                    </TabsList>

                    <div
                      onClick={() => activeSessionId && stdinInputRef.current?.focus()}
                      className="flex-1 min-h-[360px] h-[clamp(360px,calc(100vh-270px),780px)] bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg p-4 font-mono text-xs lg:text-sm overflow-auto border border-slate-300 dark:border-slate-800 shadow-inner flex flex-col justify-between transition-colors"
                    >
                      {activeTab === 'stdout' ? (
                        <>
                          <div className="space-y-1">
                            {isLoading && terminalEntries.length === 0 && (
                              <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 py-2">
                                <Loader2 size={15} className="animate-spin text-blue-600 dark:text-blue-400" />
                                <span>
                                  {interactiveStage === 'compile'
                                    ? 'Compiling code in Piston sandbox...'
                                    : 'Running program in interactive terminal...'}
                                </span>
                              </div>
                            )}

                            {terminalEntries.length > 0 ? (
                              <div className="whitespace-pre-wrap leading-relaxed font-mono">
                                {terminalEntries.map((entry, idx) => (
                                  <span
                                    key={idx}
                                    className={
                                      entry.type === 'stdin'
                                        ? 'text-blue-700 dark:text-sky-400 font-bold'
                                        : entry.type === 'stderr'
                                        ? 'text-rose-700 dark:text-rose-400'
                                        : 'text-emerald-800 dark:text-emerald-400'
                                    }
                                  >
                                    {entry.text}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              !isLoading && (
                                <span className="text-slate-500 dark:text-slate-400">
                                  Click Run to execute. Interactive prompts will appear here one by one.
                                </span>
                              )
                            )}
                            <div ref={terminalEndRef} />
                          </div>

                          {/* Live Interactive Stdin Input Line (Only while running) */}
                          {isLoading && activeSessionId && interactiveStage !== 'compile' && (
                            <form
                              onSubmit={handleSendStdin}
                              className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 bg-white dark:bg-slate-900 p-2 rounded-lg border border-blue-300 dark:border-blue-800 shadow-xs"
                            >
                              <span className="text-blue-600 dark:text-blue-400 font-bold select-none pl-1">
                                &gt;
                              </span>
                              <input
                                ref={stdinInputRef}
                                type="text"
                                autoFocus
                                value={pendingStdin}
                                onChange={(e) => setPendingStdin(e.target.value)}
                                placeholder="Type input for current prompt and press Enter..."
                                className="flex-1 bg-transparent text-xs lg:text-sm font-mono text-slate-900 dark:text-white placeholder:text-slate-500 focus:outline-none"
                              />
                              <button
                                type="submit"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-sans font-semibold cursor-pointer shrink-0"
                              >
                                <span>Send</span>
                                <CornerDownLeft size={12} />
                              </button>
                            </form>
                          )}
                        </>
                      ) : (
                        <div>
                          {compileOutput || stderr ? (
                            (() => {
                              const errBody = compileFailed ? (compileOutput || stderr) : (stderr || compileOutput);
                              const isCompile =
                                compileFailed ||
                                /error:\s*compilation failed|cannot find symbol|error:\s*[';)\]}a-z0-9]+ expected|collect2: error:|error\[E\d+\]|undefined reference to|\bSyntaxError\b|\bNotFound\b/i.test(
                                  errBody
                                );
                              const isTimeout = /time limit exceeded|timed out/i.test(errBody);
                              const isSyntax =
                                !isCompile &&
                                /syntaxerror|indentationerror|taberror|parse error|syntax error|unexpected token|unexpected end/i.test(
                                  errBody
                                );
                              const badgeLabel = isCompile
                                ? 'Compilation Error'
                                : isTimeout
                                ? 'Time Limit Exceeded'
                                : isSyntax
                                ? 'Syntax Error'
                                : 'Runtime Error';
                              const badgeStyle = isCompile
                                ? 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                                : 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800';

                              return (
                                <div className="space-y-2.5">
                                  <span
                                    className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-sans font-semibold ${badgeStyle}`}
                                  >
                                    {badgeLabel}
                                  </span>
                                  <pre className="whitespace-pre-wrap text-rose-700 dark:text-rose-400 leading-relaxed font-mono">
                                    {errBody}
                                  </pre>
                                </div>
                              );
                            })()
                          ) : (
                            <span className="text-slate-500 dark:text-slate-400">No errors reported.</span>
                          )}
                        </div>
                      )}
                    </div>
                  </Tabs>
                </div>
              )}
            </div>
          }
          initialLeftPercent={56}
          minLeftPercent={30}
          maxLeftPercent={70}
          storageKey="edutech_split_ratio_compiler"
        />

        <DebugModal
          isOpen={isDebugOpen}
          onClose={() => setIsDebugOpen(false)}
          code={code}
          languageId={selectedLanguage.id}
          defaultStdin={input}
        />

        <Toaster
          position="bottom-right"
          toastOptions={{
            className:
              'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg shadow-lg text-sm font-medium',
            duration: 3000,
          }}
        />
      </div>
    </div>
  );
}
