'use client';

import { useState } from 'react';
import { Editor } from '@monaco-editor/react';
import { useEditorStore } from '@/store/editorStore';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import toast, { Toaster } from 'react-hot-toast';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { useTheme } from '@/components/ThemeProvider';
import { Code2, Play, Terminal, Loader2, Globe, Database, Bug } from 'lucide-react';
import { getMonacoLanguage } from '@/config/languages';
import { useEditorPreferences } from '@/hooks/useEditorPreferences';
import DebugModal from '@/components/DebugModal';
import { registerMonacoThemes } from '@/lib/monaco-themes';
import WebPreview from '@/components/WebPreview';
import SqlResultTable from '@/components/SqlResultTable';
import ResizableSplitPane from '@/components/ui/ResizableSplitPane';

export default function CodeCompiler() {
  const { resolvedTheme } = useTheme();
  const [isDebugOpen, setIsDebugOpen] = useState(false);
  const [execMeta, setExecMeta] = useState<{ time?: string | null; exitCode?: number | null } | null>(null);
  const [needsInteractiveInput, setNeedsInteractiveInput] = useState(false);
  const [detectedPrompts, setDetectedPrompts] = useState<string[]>([]);
  const { preferences } = useEditorPreferences();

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
    setIsLoading
  } = useEditorStore();

  const isWebMode = selectedLanguage.id === 100 || selectedLanguage.extension === 'html';
  const isSqlMode = selectedLanguage.id === 82 || selectedLanguage.extension === 'sql';

  const detectInputPrompts = (src: string): string[] => {
    const prompts: string[] = [];
    const pyMatches = src.matchAll(/\binput\s*\(\s*(['"`])(.*?)\1\s*\)/g);
    for (const m of pyMatches) {
      if (m[2]) prompts.push(m[2]);
    }
    return prompts;
  };

  const codeRequiresInput = (src: string): boolean => {
    // Strip comments so commented examples or unused boilerplate don't falsely ask for stdin
    const stripped = src
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '')
      .replace(/^\s*#.*$/gm, '');

    return (
      /\b(input|raw_input)\s*\(/i.test(stripped) ||
      /\bsys\.stdin\.(read|readline|readlines)\b/.test(stripped) ||
      /\.\s*(next(Int|Long|Double|Float|Line|Boolean|Byte|Short|BigInteger|BigDecimal)?|hasNext\w*|readLine)\s*\(/.test(stripped) ||
      /\b(cin\s*>>|getline\s*\(|scanf\s*\(|gets\s*\(|fgets\s*\(|getchar\s*\()/.test(stripped) ||
      /\bConsole\.(ReadLine|ReadKey|Read)\s*\(/.test(stripped) ||
      /\b(readline|readLine|readln|read_line|fmt\.Scan\w*)\s*\(/.test(stripped)
    );
  };

  const executeWithInput = async (stdinValue: string) => {
    setNeedsInteractiveInput(false);
    setIsLoading(true);
    setStdout('');
    setStderr('');
    setCompileOutput('');
    setExecMeta(null);

    const toastId = toast.loading('Executing code...');

    try {
      const response = await fetch('/compiler/api/piston/execute', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          source_code: code,
          language_id: selectedLanguage.id,
          stdin: stdinValue,
        }),
      });

      const result: any = await response.json().catch(() => ({}));

      if (!response.ok) {
        const msg = result?.details || result?.error || `Execution failed (${response.status})`;
        if (msg.toLowerCase().includes('runtime') || msg.toLowerCase().includes('not found')) {
          throw new Error(`Runtime for ${selectedLanguage.name} is not installed on the Piston server.`);
        }
        if (msg.toLowerCase().includes('timeout')) {
          throw new Error('Execution timed out. Check for infinite loops or heavy computation.');
        }
        throw new Error(msg);
      }

      setStdout(result.stdout || '');
      setStderr(result.stderr || '');
      setCompileOutput(result.compile_output || '');
      setExecMeta({
        time: result.time ?? null,
        exitCode: result.run?.code ?? (result.status?.id === 3 ? 0 : 1),
      });

      if (result.status?.id === 6) {
        toast.error('Compilation failed', { id: toastId });
        setActiveTab('stderr');
      } else if (result.status?.id !== 3) {
        toast.error('Execution error', { id: toastId });
        setActiveTab('stderr');
      } else {
        toast.success('Execution completed', { id: toastId });
        setActiveTab('stdout');
      }
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : 'An unknown error occurred';
      const friendlyMessage =
        rawMessage.toLowerCase().includes('failed to fetch') || rawMessage.toLowerCase().includes('network')
          ? 'Network error: Unable to reach the execution server. Please check your connection.'
          : rawMessage;
      setStderr(friendlyMessage);
      setActiveTab('stderr');
      toast.error(friendlyMessage, { id: toastId });
    } finally {
      setIsLoading(false);
    }
  };

  const handleCodeChange = (value: string | undefined) => {
    const nextCode = value || '';
    setCode(nextCode);
    if (!nextCode.trim()) {
      setInput('');
      setStdout('');
      setStderr('');
      setCompileOutput('');
      setExecMeta(null);
      setNeedsInteractiveInput(false);
    }
  };

  const handleRunCode = async () => {
    // HTML/CSS/JS runs strictly in the browser's sandboxed iframe (never via Piston)
    if (isWebMode) {
      toast.success('Live Preview updated');
      return;
    }

    if (codeRequiresInput(code)) {
      setDetectedPrompts(detectInputPrompts(code));
      setNeedsInteractiveInput(true);
      setActiveTab('stdout');
      return;
    }

    await executeWithInput(input);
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
            <p className="text-sm xl:text-base text-slate-500 dark:text-slate-400">
              {isWebMode 
                ? 'Interactive live web preview with real-time reload & dev console.' 
                : isSqlMode
                ? 'Structured database query workspace with interactive tabular result viewer.'
                : 'Write, compile, and execute code in real-time .'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <LanguageSwitcher className="w-52" />

            {/* Top Green Run Button & Debug Button */}
            <Button
              onClick={() => setIsDebugOpen(true)}
              variant="debug"
              className="h-9 px-3.5 text-xs xl:text-sm font-semibold rounded-lg shadow-xs flex items-center gap-1.5 transition-all text-white cursor-pointer shrink-0"
            >
              <Bug size={14} />
              <span>Debug</span>
            </Button>

            <Button
              onClick={handleRunCode}
              disabled={isLoading}
              variant="success"
              className="h-9 px-4 text-xs xl:text-sm font-semibold rounded-lg shadow-xs flex items-center gap-2 transition-all disabled:opacity-50 text-white cursor-pointer shrink-0"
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

        {/* Main Resizable Split Pane (Draggable Divider) */}
        <ResizableSplitPane
          hideModeSwitcher={true}
          leftTitle="Code Editor"
          rightTitle={isWebMode ? "Live Preview" : "Execution Output"}
          left={
            <div className="flex flex-col gap-4 h-full pr-0 lg:pr-1">
              <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl shadow-sm overflow-hidden flex flex-col">
                <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-900 text-blue-700 dark:text-blue-400 text-xs font-mono font-medium truncate">
                      <Code2 size={13} className="shrink-0" />
                      Main.{selectedLanguage.extension}
                    </span>
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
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
                      <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                        Execution Output
                      </h2>
                      {input.trim() && !needsInteractiveInput && (
                        <button
                          type="button"
                          onClick={() => {
                            setDetectedPrompts(detectInputPrompts(code));
                            setNeedsInteractiveInput(true);
                            setActiveTab('stdout');
                          }}
                          className="text-[10px] px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 cursor-pointer font-medium whitespace-nowrap shrink-0"
                          title="Edit or clear program stdin"
                        >
                          Edit Input
                        </button>
                      )}
                    </div>
                    {execMeta && (
                      <div className="flex items-center gap-2 text-[11px] font-mono shrink-0">
                        {execMeta.exitCode !== null && execMeta.exitCode !== undefined && (
                          <span className={`px-2 py-0.5 rounded border whitespace-nowrap ${
                            execMeta.exitCode === 0
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
                              : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-800'
                          }`}>
                            Exit: {execMeta.exitCode}
                          </span>
                        )}
                        {execMeta.time && (
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                            {execMeta.time}s
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <Tabs
                    value={activeTab}
                    onValueChange={value => setActiveTab(value as 'stdout' | 'stderr' | 'compile')}
                    className="w-full flex-1 flex flex-col"
                  >
                    <TabsList className="grid w-full grid-cols-2 bg-slate-200 dark:bg-slate-800 rounded-lg p-1 mb-3 border border-slate-300/70 dark:border-slate-700">
                      <TabsTrigger
                        value="stdout"
                        className="text-xs font-medium data-[state=active]:bg-white dark:data-[state=active]:bg-slate-900 data-[state=active]:text-slate-900 dark:data-[state=active]:text-white data-[state=active]:shadow-sm rounded-md transition-colors flex items-center justify-center gap-1.5"
                      >
                        <span>Output</span>
                        {stdout && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
                      </TabsTrigger>
                      <TabsTrigger
                        value="stderr"
                        className="text-xs font-medium data-[state=active]:bg-white dark:data-[state=active]:bg-slate-900 data-[state=active]:text-slate-900 dark:data-[state=active]:text-white data-[state=active]:shadow-sm rounded-md transition-colors flex items-center justify-center gap-1.5"
                      >
                        <span>Error</span>
                        {(stderr || compileOutput) && <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />}
                      </TabsTrigger>
                    </TabsList>

                    <div className="flex-1 min-h-[360px] h-[clamp(360px,calc(100vh-270px),780px)] bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg p-4 font-mono text-xs xl:text-sm overflow-auto border border-slate-200 dark:border-slate-800 shadow-inner transition-colors">
                      {isLoading ? (
                        <div className="flex items-center justify-center h-full text-slate-500 dark:text-slate-400 gap-2">
                          <Loader2 size={16} className="animate-spin text-blue-600 dark:text-blue-500" />
                          <span>Executing in Piston sandbox...</span>
                        </div>
                      ) : (
                        <div>
                          {activeTab === 'stdout' && (
                            needsInteractiveInput ? (
                              <div className="space-y-3">
                                <div className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                                  Program is waiting for input (enter one value per line):
                                </div>
                                {detectedPrompts.length > 0 && (
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                                    {detectedPrompts.map((p, idx) => (
                                      <div key={idx}>Line {idx + 1}: {p}</div>
                                    ))}
                                  </div>
                                )}
                                <textarea
                                  rows={3}
                                  autoFocus
                                  className="w-full p-2.5 text-xs font-mono border border-blue-400 dark:border-blue-600 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                  placeholder="Type inputs here (one per line)..."
                                  value={input}
                                  onChange={e => setInput(e.target.value)}
                                />
                                <div className="flex flex-wrap items-center gap-2">
                                  <Button
                                    onClick={() => executeWithInput(input)}
                                    size="sm"
                                    variant="success"
                                    className="h-8 px-3 text-xs font-semibold text-white cursor-pointer"
                                  >
                                    Submit Input &amp; Run
                                  </Button>
                                  {input && (
                                    <Button
                                      onClick={() => setInput('')}
                                      size="sm"
                                      variant="outline"
                                      className="h-8 px-3 text-xs font-semibold cursor-pointer"
                                    >
                                      Clear Input
                                    </Button>
                                  )}
                                  <Button
                                    onClick={() => {
                                      setInput('');
                                      executeWithInput('');
                                    }}
                                    size="sm"
                                    variant="outline"
                                    className="h-8 px-3 text-xs font-semibold cursor-pointer"
                                  >
                                    Run Without Input
                                  </Button>
                                </div>
                              </div>
                            ) : stdout ? (
                              <pre className="whitespace-pre-wrap text-emerald-700 dark:text-emerald-400 leading-relaxed font-mono">{stdout}</pre>
                            ) : (
                              <span className="text-slate-400 dark:text-slate-500">No output generated.</span>
                            )
                          )}
                          {activeTab === 'stderr' && (
                            (compileOutput || stderr) ? (
                              (() => {
                                const errBody = compileOutput || stderr;
                                const isCompile =
                                  Boolean(compileOutput) ||
                                  /error:\s*compilation failed|cannot find symbol|error:\s*[';)\]}a-z0-9]+ expected|collect2: error:|error\[E\d+\]|undefined reference to/i.test(errBody);
                                const isTimeout = /time limit exceeded|timed out/i.test(errBody);
                                const isSyntax = !isCompile && /syntaxerror|indentationerror|taberror|parse error|syntax error|unexpected token|unexpected end/i.test(errBody);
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
                                    <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-sans font-semibold ${badgeStyle}`}>
                                      {badgeLabel}
                                    </span>
                                    <pre className="whitespace-pre-wrap text-rose-700 dark:text-rose-400 leading-relaxed font-mono">{errBody}</pre>
                                  </div>
                                );
                              })()
                            ) : (
                              <span className="text-slate-400 dark:text-slate-500">No errors reported.</span>
                            )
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
            className: 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg shadow-lg text-sm font-medium',
            duration: 3000,
          }}
        />
      </div>
    </div>
  );
}
