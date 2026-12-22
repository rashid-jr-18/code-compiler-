import axios from 'axios';
import { getExecutionConfig } from '@/lib/execution-languages';
import { executionQueue, ExecutionPriority } from '@/lib/execution-queue';
import {
  PistonExecuteRequest,
  PistonExecuteResponse,
  ExecutionResult
} from '@/types';

export const PISTON_DEFAULT_URL = process.env.PISTON_API_URL || 'http://localhost:2000/api/v2';

const JVM_MANIFEST_WARNING_RE =
  /^(?:[A-Z][a-z]{2}\s+\d{1,2},\s+\d{4}\s+\d{1,2}:\d{2}:\d{2}\s+(?:AM|PM)\s+java\.util\.jar\.Attributes\s+read[\r\n]+)?WARNING:\s+Duplicate name in Manifest:[\s\S]{0,120}?Main-Class\.?(?:[\r\n]+Ensure that the manifest[\s\S]{0,400}?MANIFEST\.MF entry in the jar[\r\n\s]+file\.)?[\r\n]*/gim;

const SCALA_MULTI_ENTRY_WARNING_RE =
  /^(?:[Ww]arning:\s*)?No Main-Class due to multiple entry points:[\r\n]+(?:[ \t]+[A-Za-z_$][A-Za-z0-9_$.]*[\r\n]+)*(?:\d+\s+warnings?\s+found[\r\n]*)?/gim;

/**
 * Removes non-fatal JVM/Scala manifest & multi-entry warnings emitted by Piston's Scala runtime
 * so real compiler/runtime messages aren't obscured or misclassified as compilation failures.
 */
export function stripNonFatalPistonWarnings(output?: string | null): string {
  if (!output) return '';
  return output
    .replace(JVM_MANIFEST_WARNING_RE, '')
    .replace(SCALA_MULTI_ENTRY_WARNING_RE, '')
    .trim();
}

/**
 * Piston's scala-3.2.2 compile script runs `jar ufm` after `scalac` without `set -e`,
 * causing failed `scalac` invocations to exit 0 and surface at runtime as missing Main-Class.
 */
export function isHiddenJvmCompileFailure(cleanedCompileOutput: string, runErrorText: string): boolean {
  if (!cleanedCompileOutput.trim()) return false;
  if (!/could not find or load main class/i.test(runErrorText)) return false;
  return /--\s*\[E\d+\]|\b\d+\s+errors?\s+found\b|(?:^|\s)error:/im.test(cleanedCompileOutput);
}

/**
 * Ensures Erlang code written with -export([start/0]) or main/0 works under Piston's escript runner
 * (which invokes Module:main/1). Preserves original line numbers.
 */
export function prepareErlangSource(sourceCode: string): string {
  const hasMain1 = /\bmain\s*\(\s*[^)\s][^)]*\)\s*->/.test(sourceCode);
  if (hasMain1) return sourceCode;

  const hasStart0 = /\bstart\s*\(\s*\)\s*->/.test(sourceCode);
  const hasMain0 = /\bmain\s*\(\s*\)\s*->/.test(sourceCode);
  const entryTarget = hasStart0 ? 'start()' : hasMain0 ? 'main()' : null;
  if (!entryTarget) return sourceCode;

  const hasExportMain1 = /-export\s*\(\s*\[[^\]]*\bmain\/1\b[^\]]*\]\s*\)\./.test(sourceCode);
  let patched = sourceCode;
  if (!hasExportMain1) {
    if (/(-module\s*\([^)]+\)\s*\.)/.test(patched)) {
      patched = patched.replace(/(-module\s*\([^)]+\)\s*\.)/, '$1 -export([main/1]).');
    } else {
      patched = `-export([main/1]). ${patched}`;
    }
  }

  return `${patched.trimEnd()}\nmain(_) -> ${entryTarget}.\n`;
}

function stripScalaCommentsAndStrings(code: string): string {
  return code.replace(
    /("""[\s\S]*?"""|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])'|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/)/g,
    (match) => (match.startsWith('//') || match.startsWith('/*') ? ' ' : '""')
  );
}

function findScalaMainObject(strippedCode: string): { name: string; takesArgs: boolean } | null {
  const objectHeaderRe = /\bobject\s+([A-Za-z_][A-Za-z0-9_]*)\b[^{;\r\n]*\{/g;
  let match: RegExpExecArray | null;

  while ((match = objectHeaderRe.exec(strippedCode)) !== null) {
    const objName = match[1];
    const openBraceIdx = match.index + match[0].length - 1;
    let depth = 0;
    let closeBraceIdx = strippedCode.length;

    for (let i = openBraceIdx; i < strippedCode.length; i++) {
      const ch = strippedCode[i];
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          closeBraceIdx = i;
          break;
        }
      }
    }

    const body = strippedCode.slice(openBraceIdx + 1, closeBraceIdx);
    const mainMatch = body.match(/\bdef\s+main\s*\(([^)]*)\)/);
    if (mainMatch) {
      return {
        name: objName,
        takesArgs: mainMatch[1].trim().length > 0,
      };
    }
  }

  const extendsAppMatch = strippedCode.match(
    /\bobject\s+([A-Za-z_][A-Za-z0-9_]*)\s+extends\s+(?:scala\.)?App\b/
  );
  if (extendsAppMatch) {
    return { name: extendsAppMatch[1], takesArgs: true };
  }

  // Fallback for Scala 3 braceless indentation syntax: `object Main:\n  def main(...)`
  const bracelessObjMatch = strippedCode.match(
    /\bobject\s+([A-Za-z_][A-Za-z0-9_]*)\s*:[ \t]*[\r\n]+[\s\S]*?\bdef\s+main\s*\(([^)]*)\)/
  );
  if (bracelessObjMatch) {
    return {
      name: bracelessObjMatch[1],
      takesArgs: bracelessObjMatch[2].trim().length > 0,
    };
  }

  return null;
}

/**
 * Piston's scala-3.2.2 compile script extracts Main-Class strictly via single-line grep for
 * `@main def <Letter...>` or `object <Letter...> extends App`. For classic `object Main { def main(...) }`
 * code (and multi-line / underscore `extends App`), append a Scala 3 `@main` trampoline while keeping line numbers intact.
 */
export function prepareScalaSource(sourceCode: string): string {
  const stripped = stripScalaCommentsAndStrings(sourceCode);
  const hasNativeAtMain = /\@main[ \t]+def[ \t]+[a-zA-Z][a-zA-Z0-9]*\b/.test(stripped);
  const hasNativeExtendsApp = /\bobject[ \t]+[a-zA-Z][a-zA-Z0-9]*[ \t]+extends[ \t]+App\b/.test(stripped);
  if (hasNativeAtMain || hasNativeExtendsApp) {
    return sourceCode;
  }

  const target = findScalaMainObject(stripped);
  if (!target) {
    return sourceCode;
  }

  const entryName = /\bpistonMainEntry\b/.test(stripped) ? 'pistonMainEntry2' : 'pistonMainEntry';
  const callExpr = target.takesArgs ? `${target.name}.main(args.toArray)` : `${target.name}.main()`;
  return `${sourceCode.trimEnd()}\n@main def ${entryName}(args: String*): Unit = ${callExpr}\n`;
}

// Map numeric language IDs or names to Piston language identifiers
export const LANGUAGE_ID_TO_PISTON: Record<number, { language: string; version: string; extension: string }> = {
  // Python
  71: { language: 'python', version: '3.10.0', extension: 'py' },
  70: { language: 'python', version: '2.7.18', extension: 'py' },
  10: { language: 'python', version: '3.10.0', extension: 'py' },

  // JavaScript & TypeScript
  63: { language: 'javascript', version: '18.15.0', extension: 'js' },
  74: { language: 'typescript', version: '5.0.3', extension: 'ts' },

  // Java
  62: { language: 'java', version: '15.0.2', extension: 'java' },
  4: { language: 'java', version: '15.0.2', extension: 'java' },

  // C++
  54: { language: 'c++', version: '10.2.0', extension: 'cpp' },
  53: { language: 'c++', version: '10.2.0', extension: 'cpp' },
  52: { language: 'c++', version: '10.2.0', extension: 'cpp' },
  76: { language: 'c++', version: '10.2.0', extension: 'cpp' },
  14: { language: 'c++', version: '10.2.0', extension: 'cpp' },
  2: { language: 'c++', version: '10.2.0', extension: 'cpp' },

  // C
  50: { language: 'c', version: '10.2.0', extension: 'c' },
  49: { language: 'c', version: '10.2.0', extension: 'c' },
  48: { language: 'c', version: '10.2.0', extension: 'c' },
  75: { language: 'c', version: '10.2.0', extension: 'c' },
  13: { language: 'c', version: '10.2.0', extension: 'c' },
  1: { language: 'c', version: '10.2.0', extension: 'c' },

  // C#
  51: { language: 'csharp.net', version: '5.0.201', extension: 'cs' },
  22: { language: 'csharp.net', version: '5.0.201', extension: 'cs' },
  21: { language: 'csharp.net', version: '5.0.201', extension: 'cs' },

  // Go, Rust, PHP, Ruby
  60: { language: 'go', version: '1.16.2', extension: 'go' },
  73: { language: 'rust', version: '1.68.2', extension: 'rs' },
  68: { language: 'php', version: '8.2.3', extension: 'php' },
  72: { language: 'ruby', version: '3.0.1', extension: 'rb' },

  // Scripting
  46: { language: 'bash', version: '5.2.0', extension: 'sh' },
  85: { language: 'perl', version: '5.36.0', extension: 'pl' },
  64: { language: 'lua', version: '5.4.4', extension: 'lua' },
  80: { language: 'rscript', version: '4.1.1', extension: 'r' },
  82: { language: 'sqlite3', version: '3.36.0', extension: 'sql' },

  // Others
  78: { language: 'kotlin', version: '1.8.20', extension: 'kt' },
  83: { language: 'swift', version: '5.3.3', extension: 'swift' },
  81: { language: 'scala', version: '3.2.2', extension: 'scala' },
  61: { language: 'haskell', version: '9.0.1', extension: 'hs' },
  57: { language: 'elixir', version: '1.11.3', extension: 'ex' },
  58: { language: 'erlang', version: '23.0', extension: 'erl' },
  86: { language: 'clojure', version: '1.10.3', extension: 'clj' },
  90: { language: 'dart', version: '2.19.6', extension: 'dart' },

  // Additional Compilers & Interpreters (58 languages total)
  87: { language: 'fsharp.net', version: '5.0.201', extension: 'fs' },
  24: { language: 'fsharp.net', version: '5.0.201', extension: 'fsx' },
  59: { language: 'fortran', version: '10.2.0', extension: 'f90' },
  67: { language: 'pascal', version: '3.2.2', extension: 'pas' },
  56: { language: 'd', version: '2.102.2', extension: 'd' },
  9: { language: 'nim', version: '1.6.12', extension: 'nim' },
  88: { language: 'groovy', version: '3.0.9', extension: 'groovy' },
  79: { language: 'objective-c', version: '10.2.0', extension: 'm' },
  84: { language: 'visual-basic.net', version: '0.0.0.5943', extension: 'vb' },
  20: { language: 'visual-basic.net', version: '0.0.0.5943', extension: 'vb' },
  89: { language: 'prolog', version: '1.4.5', extension: 'pro' },
  77: { language: 'cobol', version: '3.1.2', extension: 'cob' },
  55: { language: 'lisp', version: '2.1.2', extension: 'lisp' },
  45: { language: 'nasm', version: '2.15.5', extension: 'asm' },
  47: { language: 'freebasic', version: '1.9.0', extension: 'bas' },
  65: { language: 'ocaml', version: '4.12.0', extension: 'ml' },
  66: { language: 'octave', version: '6.2.0', extension: 'm' },
  11: { language: 'bosque', version: 'latest', extension: 'bsq' },
  100: { language: 'html', version: '*', extension: 'html' },
  69: { language: 'plaintext', version: 'latest', extension: 'txt' }
};

export interface UnifiedExecutionResult extends ExecutionResult {
  pistonResponse?: PistonExecuteResponse;
}

/**
 * Resolve language details from either language ID, language name, or extension
 */
export function resolveLanguage(langInput: number | string): { language: string; version: string; extension: string; languageId: number } {
  if (typeof langInput === 'number') {
    if (LANGUAGE_ID_TO_PISTON[langInput]) {
      return { ...LANGUAGE_ID_TO_PISTON[langInput], languageId: langInput };
    }
    const conf = getExecutionConfig(langInput);
    return {
      language: conf.extension === 'py' ? 'python' : conf.extension,
      version: '*',
      extension: conf.extension,
      languageId: langInput
    };
  }

  const normalized = langInput.toLowerCase().trim();
  for (const [id, val] of Object.entries(LANGUAGE_ID_TO_PISTON)) {
    if (val.language === normalized || val.extension === normalized) {
      return { ...val, languageId: Number(id) };
    }
  }

  return {
    language: normalized,
    version: '*',
    extension: normalized === 'python' ? 'py' : (normalized === 'javascript' ? 'js' : normalized),
    languageId: 71
  };
}

/**
 * Main execution function:
 * Strictly executes code via Piston API (default http://localhost:2000/api/v2/execute).
 * No code is ever executed locally on the host machine.
 */
export async function executeWithPiston(
  sourceCode: string,
  languageInput: number | string,
  stdin: string = '',
  customApiUrl?: string,
  priority: ExecutionPriority = 'high'
): Promise<UnifiedExecutionResult> {
  const langInfo = resolveLanguage(languageInput);

  // Web / HTML execution is rendered live via the browser viewport
  if (langInfo.language === 'html' || langInfo.extension === 'html' || langInfo.languageId === 100) {
    return {
      stdout: 'Interactive HTML/CSS/JavaScript rendered in Live Web Preview.',
      stderr: null,
      compile_output: null,
      status: { id: 3, description: 'Accepted' },
      time: '0.001',
      memory: 0
    };
  }

  const apiUrl = customApiUrl || PISTON_DEFAULT_URL;

  try {
    const effectiveCode =
      langInfo.language === 'erlang'
        ? prepareErlangSource(sourceCode)
        : langInfo.language === 'scala'
        ? prepareScalaSource(sourceCode)
        : sourceCode;
    const isJvmLang = langInfo.language === 'scala' || langInfo.language === 'java' || langInfo.language === 'kotlin';
    const pistonPayload: PistonExecuteRequest = {
      language: langInfo.language,
      version: '*', // Using '*' allows Piston to auto-match whatever installed version exists in the container
      files: [
        {
          name: `Main.${langInfo.extension}`,
          content: effectiveCode
        }
      ],
      stdin: stdin || '',
      compile_timeout: 20000,
      run_timeout: isJvmLang ? 15000 : 10000
    };

    const { data, executionTime } = await executionQueue.enqueue(priority, async () => {
      const startTime = Date.now();
      const response = await axios.post<PistonExecuteResponse>(
        `${apiUrl.replace(/\/$/, '')}/execute`,
        pistonPayload,
        {
          timeout: 30000,
          headers: { 'Content-Type': 'application/json' }
        }
      );
      return {
        data: response.data,
        executionTime: ((Date.now() - startTime) / 1000).toFixed(3),
      };
    });

    // Check compilation status (ignore harmless warnings when compile.code === 0)
    const rawCompileOutput =
      data.compile?.stderr || data.compile?.output || data.compile?.message || '';
    const cleanedCompileOutput = stripNonFatalPistonWarnings(rawCompileOutput);

    if (data.compile && data.compile.code !== 0) {
      const compileErr = cleanedCompileOutput || rawCompileOutput || 'Compilation failed';
      return {
        stdout: null,
        stderr: compileErr,
        compile_output: compileErr,
        status: { id: 6, description: 'Compilation Error' },
        time: executionTime,
        memory: 0,
        pistonResponse: data
      };
    }

    // Check runtime status
    const run = data.run;
    const cleanedStderr = stripNonFatalPistonWarnings(run.stderr);
    const cleanedMessage = stripNonFatalPistonWarnings(run.message);
    const cleanedOutput = stripNonFatalPistonWarnings(run.output);

    if (
      run.code !== 0 &&
      isHiddenJvmCompileFailure(cleanedCompileOutput, cleanedStderr || cleanedOutput || cleanedMessage)
    ) {
      return {
        stdout: null,
        stderr: cleanedCompileOutput,
        compile_output: cleanedCompileOutput,
        status: { id: 6, description: 'Compilation Error' },
        time: executionTime,
        memory: 0,
        pistonResponse: data
      };
    }

    let statusId = 3;
    let statusDesc = 'Accepted';

    if (run.signal === 'SIGTERM' || run.signal === 'SIGKILL') {
      statusId = 5;
      statusDesc = 'Time Limit Exceeded';
    } else if (run.code !== 0) {
      statusId = 11;
      statusDesc = 'Runtime Error (NZEC)';
    }

    const fallbackErrorText =
      statusId !== 3
        ? cleanedStderr || cleanedMessage || cleanedOutput || run.stdout || `${statusDesc} (exit code ${run.code ?? 'non-zero'})`
        : cleanedStderr || null;

    return {
      stdout: run.stdout || null,
      stderr: fallbackErrorText,
      compile_output: null,
      status: { id: statusId, description: statusDesc },
      time: executionTime,
      memory: 0,
      pistonResponse: data
    };
  } catch (error: unknown) {
    const errObj = error as { code?: string; message?: string; response?: { data?: { message?: string } } };
    const errorMsg = errObj?.code === 'ECONNREFUSED'
      ? `Piston engine is not reachable at ${apiUrl}. Please ensure the Piston container is running (sudo docker compose up -d).`
      : (errObj?.response?.data?.message || errObj?.message || 'Piston execution failed');

    console.error(`[Piston] Execution error:`, errorMsg);
    return {
      stdout: null,
      stderr: errorMsg,
      compile_output: errorMsg,
      status: { id: 13, description: 'Internal Error' },
      time: '0.000',
      memory: 0
    };
  }
}

