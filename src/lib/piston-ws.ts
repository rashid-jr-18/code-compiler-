import net from 'net';
import tls from 'tls';
import crypto from 'crypto';
import {
  isHiddenJvmCompileFailure,
  PISTON_DEFAULT_URL,
  prepareErlangSource,
  prepareScalaSource,
  resolveLanguage,
  stripNonFatalPistonWarnings,
} from '@/lib/piston';
import type { PistonFile } from '@/types';

export interface InteractiveChunk {
  seq: number;
  stream: 'stdout' | 'stderr' | 'compile';
  data: string;
}

export interface InteractiveSessionState {
  id: string;
  stage: 'connecting' | 'compile' | 'run' | 'done' | 'error';
  done: boolean;
  compileExitCode: number | null;
  exitCode: number | null;
  signal: string | null;
  errorMessage: string | null;
  startedAt: number;
  lastActivityAt: number;
  chunks: InteractiveChunk[];
  sendStdin: (data: string) => boolean;
  stop: () => void;
  waiters: Set<() => void>;
}

const globalForInteractive = globalThis as typeof globalThis & {
  __pistonInteractiveSessions?: Map<string, InteractiveSessionState>;
};

const sessions: Map<string, InteractiveSessionState> =
  globalForInteractive.__pistonInteractiveSessions || new Map();
globalForInteractive.__pistonInteractiveSessions = sessions;

const SESSION_TTL_MS = 5 * 60 * 1000;
const DEFAULT_INTERACTIVE_RUN_TIMEOUT_MS = 60000;

function cleanupExpiredSessions() {
  const now = Date.now();
  for (const [id, sess] of sessions.entries()) {
    if (now - sess.lastActivityAt > SESSION_TTL_MS) {
      try {
        sess.stop();
      } catch {
        // Ignore cleanup stop errors
      }
      sessions.delete(id);
    }
  }
}

function injectAtFirstCodeLine(sourceCode: string, snippet: string): string {
  const lines = sourceCode.split('\n');
  let inBlockComment = false;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    if (inBlockComment) {
      if (trimmed.includes('*/')) inBlockComment = false;
      continue;
    }
    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) inBlockComment = true;
      continue;
    }
    if (trimmed.startsWith('//') || trimmed.startsWith('#!')) continue;
    lines[i] = `${snippet}${lines[i]}`;
    return lines.join('\n');
  }
  return `${snippet}${sourceCode}`;
}

/**
 * Prepares source files for interactive terminal runs without shifting user line numbers:
 * - Java / Kotlin / Scala: attaches auto-flushing PrintStream inside main() so print("...") flushes before reading stdin.
 * - Python / Ruby / Bash: boots via unbuffered/TTY-prompt wrapper while preserving original line numbers.
 * - C / C++ / Swift: disables libc stdout buffering without shifting line numbers.
 * - Rust: installs auto-flushing print! macro inside main() so prompts without \n flush immediately.
 */
export function prepareInteractiveFiles(
  sourceCode: string,
  languageInfo: { language: string; extension: string }
): PistonFile[] {
  const { language, extension } = languageInfo;

  if (language === 'java') {
    const classMatch = sourceCode.match(/\bpublic\s+class\s+([A-Za-z_][A-Za-z0-9_]*)/);
    const fallbackClassMatch = sourceCode.match(/\bclass\s+([A-Za-z_][A-Za-z0-9_]*)/);
    const fileName = `${classMatch?.[1] || fallbackClassMatch?.[1] || 'Main'}.java`;

    const flushSnippet =
      'System.setOut(new java.io.PrintStream(new java.io.FileOutputStream(java.io.FileDescriptor.out), true) { @Override public void write(int b) { super.write(b); flush(); } @Override public void write(byte[] b, int o, int l) { super.write(b, o, l); flush(); } }); ';
    const mainPattern =
      /(\b(?:public\s+static|static\s+public)\s+void\s+main\s*\([^)]*\)(?:\s*throws\s+[A-Za-z0-9_.,\s]+)?\s*\{)/;
    const patched = mainPattern.test(sourceCode)
      ? sourceCode.replace(mainPattern, `$1 ${flushSnippet}`)
      : sourceCode;

    return [{ name: fileName, content: patched }];
  }

  if (language === 'kotlin') {
    const flushSnippet =
      'java.lang.System.setOut(object : java.io.PrintStream(java.io.FileOutputStream(java.io.FileDescriptor.out), true) { override fun write(b: Int) { super.write(b); flush() }; override fun write(b: ByteArray, o: Int, l: Int) { super.write(b, o, l); flush() } }); ';
    const mainPattern = /(\bfun\s+main\s*\([^)]*\)(?:\s*:\s*Unit)?\s*\{)/;
    const patched = mainPattern.test(sourceCode)
      ? sourceCode.replace(mainPattern, `$1 ${flushSnippet}`)
      : sourceCode;
    return [{ name: 'Main.kt', content: patched }];
  }

  if (language === 'scala') {
    const flushSnippet =
      '{ val _pistonOut = new java.io.PrintStream(new java.io.FileOutputStream(java.io.FileDescriptor.out), true) { override def write(b: Int): Unit = { super.write(b); flush() }; override def write(b: Array[Byte], o: Int, l: Int): Unit = { super.write(b, o, l); flush() } }; java.lang.System.setOut(_pistonOut) }; ';
    const mainDefPattern = /(\bdef\s+main\s*\([^)]*\)\s*(?::\s*Unit\s*)?=\s*\{)/;
    const atMainPattern = /(@main\s+def\s+[A-Za-z_][A-Za-z0-9_]*\s*\([^)]*\)\s*(?::\s*Unit\s*)?=\s*\{)/;
    const appObjPattern = /(\bobject\s+[A-Za-z_][A-Za-z0-9_]*\s+extends\s+(?:scala\.)?App\s*\{)/;
    let patched = sourceCode;
    if (mainDefPattern.test(sourceCode)) {
      patched = sourceCode.replace(mainDefPattern, `$1 ${flushSnippet}`);
    } else if (atMainPattern.test(sourceCode)) {
      patched = sourceCode.replace(atMainPattern, `$1 ${flushSnippet}`);
    } else if (appObjPattern.test(sourceCode)) {
      patched = sourceCode.replace(appObjPattern, `$1 ${flushSnippet}`);
    }
    patched = prepareScalaSource(patched);
    return [{ name: 'Main.scala', content: patched }];
  }

  if (language === 'python') {
    return [
      {
        name: '_interactive_boot.py',
        content: [
          'import sys, runpy',
          'if hasattr(sys.stdout, "reconfigure"):',
          '    sys.stdout.reconfigure(line_buffering=True, write_through=True)',
          'runpy.run_path("main.py", run_name="__main__")',
        ].join('\n'),
      },
      { name: 'main.py', content: sourceCode },
    ];
  }

  if (language === 'ruby') {
    return [
      {
        name: '_interactive_boot.rb',
        content: [
          '$stdout.sync = true',
          '$stderr.sync = true',
          'load File.expand_path("main.rb", __dir__)',
        ].join('\n'),
      },
      { name: 'main.rb', content: sourceCode },
    ];
  }

  if (language === 'bash') {
    return [
      {
        name: '_interactive_boot.sh',
        content: [
          'read() {',
          '  local _p="" _args=() _expect_p=0',
          '  while [ $# -gt 0 ]; do',
          '    if [ "$_expect_p" -eq 1 ]; then',
          '      _p="$1"; _expect_p=0; shift; continue',
          '    fi',
          '    case "$1" in',
          '      -p) _expect_p=1; shift ;;',
          '      -[a-zA-Z]*p) local _rest="${1%p}"; [ "$_rest" != "-" ] && _args+=("$_rest"); _expect_p=1; shift ;;',
          '      *) _args+=("$1"); shift ;;',
          '    esac',
          '  done',
          '  [ -n "$_p" ] && printf "%s" "$_p"',
          '  builtin read "${_args[@]}"',
          '}',
          'source ./main.sh',
        ].join('\n'),
      },
      { name: 'main.sh', content: sourceCode },
    ];
  }

  if (language === 'rust') {
    const mainPattern = /(\bfn\s+main\s*\(\s*\)(?:\s*->\s*[^\{]+)?\s*\{)/;
    const printMacro =
      'macro_rules! print { ($($t:tt)*) => {{ let _ = ::std::io::Write::write_fmt(&mut ::std::io::stdout(), ::std::format_args!($($t)*)); let _ = ::std::io::Write::flush(&mut ::std::io::stdout()); }}; } ';
    const patched = mainPattern.test(sourceCode)
      ? sourceCode.replace(mainPattern, `$1 ${printMacro}`)
      : sourceCode;
    return [{ name: 'Main.rs', content: patched }];
  }

  if (language === 'swift') {
    const hasGlibc = /\bimport\s+Glibc\b/.test(sourceCode);
    const snippet = hasGlibc
      ? 'Glibc.setbuf(Glibc.stdout, nil); '
      : 'import Glibc; Glibc.setbuf(Glibc.stdout, nil); ';
    return [{ name: 'Main.swift', content: injectAtFirstCodeLine(sourceCode, snippet) }];
  }

  if (language === 'c' || language === 'c++') {
    const hasStdio = /#\s*include\s*<\s*(?:stdio\.h|cstdio)\s*>/.test(sourceCode);
    const mainPattern = /(\b(?:int|void)\s+main\s*\([^)]*\)\s*\{)/;
    const patched =
      hasStdio && mainPattern.test(sourceCode)
        ? sourceCode.replace(mainPattern, '$1 setbuf(stdout, 0); ')
        : sourceCode;
    return [{ name: `Main.${extension}`, content: patched }];
  }

  if (language === 'erlang') {
    return [{ name: `Main.${extension}`, content: prepareErlangSource(sourceCode) }];
  }

  return [{ name: `Main.${extension}`, content: sourceCode }];
}

/**
 * Encodes an RFC 6455 masked client WebSocket frame.
 */
export function encodeWsFrame(opcode: number, payload: Buffer): Buffer {
  const maskKey = crypto.randomBytes(4);
  const len = payload.length;

  let header: Buffer;
  if (len < 126) {
    header = Buffer.alloc(6);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | len;
    maskKey.copy(header, 2);
  } else if (len < 65536) {
    header = Buffer.alloc(8);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
    maskKey.copy(header, 4);
  } else {
    header = Buffer.alloc(14);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
    maskKey.copy(header, 10);
  }

  const masked = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) {
    masked[i] = payload[i] ^ maskKey[i % 4];
  }
  return Buffer.concat([header, masked]);
}

/**
 * Incremental RFC 6455 WebSocket frame parser for server-to-client streams.
 */
export class WsFrameDecoder {
  private buffer = Buffer.alloc(0);
  private fragmentedChunks: Buffer[] = [];
  private fragmentedOpcode = 0;

  push(chunk: Buffer): Array<{ opcode: number; payload: Buffer }> {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const frames: Array<{ opcode: number; payload: Buffer }> = [];

    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let length = b1 & 0x7f;
      let offset = 2;

      if (length === 126) {
        if (this.buffer.length < 4) break;
        length = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) break;
        length = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }

      if (masked) {
        if (this.buffer.length < offset + 4) break;
        offset += 4;
      }

      if (this.buffer.length < offset + length) break;

      let payload = this.buffer.subarray(offset, offset + length);
      if (masked) {
        const mask = this.buffer.subarray(offset - 4, offset);
        const unmasked = Buffer.allocUnsafe(length);
        for (let i = 0; i < length; i++) {
          unmasked[i] = payload[i] ^ mask[i % 4];
        }
        payload = unmasked;
      } else {
        payload = Buffer.from(payload);
      }

      this.buffer = this.buffer.subarray(offset + length);

      // Control frames (close=8, ping=9, pong=10) are never fragmented
      if (opcode >= 0x8) {
        frames.push({ opcode, payload });
        continue;
      }

      if (opcode !== 0x0) {
        this.fragmentedOpcode = opcode;
        this.fragmentedChunks = [payload];
      } else {
        this.fragmentedChunks.push(payload);
      }

      if (fin) {
        frames.push({
          opcode: this.fragmentedOpcode || opcode,
          payload: Buffer.concat(this.fragmentedChunks),
        });
        this.fragmentedChunks = [];
        this.fragmentedOpcode = 0;
      }
    }

    return frames;
  }
}

function getPistonWsUrl(): URL {
  const base = PISTON_DEFAULT_URL.replace(/\/$/, '');
  const connectHttp = base.endsWith('/api/v2') ? `${base}/connect` : `${base}/api/v2/connect`;
  const url = new URL(connectHttp);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url;
}

function notifyWaiters(sess: InteractiveSessionState) {
  sess.lastActivityAt = Date.now();
  for (const resolve of sess.waiters) {
    resolve();
  }
  sess.waiters.clear();
}

export function startInteractiveSession(
  sourceCode: string,
  languageInput: number | string
): InteractiveSessionState {
  cleanupExpiredSessions();

  const langInfo = resolveLanguage(languageInput);
  const files = prepareInteractiveFiles(sourceCode, langInfo);
  const sessionId = `ws_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const wsUrl = getPistonWsUrl();
  const port = wsUrl.port ? Number(wsUrl.port) : wsUrl.protocol === 'wss:' ? 443 : 80;
  const wsKey = crypto.randomBytes(16).toString('base64');

  let socket: net.Socket | tls.TLSSocket | null = null;
  let handshakeDone = false;
  let stoppedManually = false;
  let headerBuffer = Buffer.alloc(0);
  const decoder = new WsFrameDecoder();

  const sess: InteractiveSessionState = {
    id: sessionId,
    stage: 'connecting',
    done: false,
    compileExitCode: null,
    exitCode: null,
    signal: null,
    errorMessage: null,
    startedAt: Date.now(),
    lastActivityAt: Date.now(),
    chunks: [],
    waiters: new Set(),
    sendStdin(data: string) {
      if (!socket || !handshakeDone || sess.done) return false;
      const msg = JSON.stringify({
        type: 'data',
        stream: 'stdin',
        data,
      });
      socket.write(encodeWsFrame(0x1, Buffer.from(msg, 'utf8')));
      sess.lastActivityAt = Date.now();
      return true;
    },
    stop() {
      stoppedManually = true;
      if (socket && !socket.destroyed) {
        if (handshakeDone) {
          try {
            socket.write(encodeWsFrame(0x8, Buffer.alloc(0)));
          } catch {
            // Ignore write error during close
          }
        }
        socket.destroy();
      }
      if (!sess.done) {
        sess.done = true;
        sess.stage = 'done';
        if (sess.exitCode === null) sess.exitCode = 130;
        notifyWaiters(sess);
      }
    },
  };

  sessions.set(sessionId, sess);

  let collectedCompileText = '';
  let collectedStderrText = '';
  let rawCompileBuffer = '';
  let compileBufferFlushed = false;

  const flushCompileBuffer = () => {
    if (compileBufferFlushed) return;
    compileBufferFlushed = true;
    const cleaned = stripNonFatalPistonWarnings(rawCompileBuffer);
    rawCompileBuffer = '';
    if (cleaned) {
      const text = cleaned.endsWith('\n') ? cleaned : `${cleaned}\n`;
      collectedCompileText += text;
      sess.chunks.push({ seq: sess.chunks.length, stream: 'compile', data: text });
    }
  };

  const pushChunk = (stream: InteractiveChunk['stream'], data: string) => {
    if (!data) return;
    if (stream === 'compile') {
      compileBufferFlushed = false;
      rawCompileBuffer += data;
      return;
    }
    let text = data;
    if (stream === 'stderr') {
      const cleaned = stripNonFatalPistonWarnings(text);
      if (!cleaned) return;
      text = text.includes('\n') && !cleaned.endsWith('\n') ? `${cleaned}\n` : cleaned;
      collectedStderrText += text;
    }
    sess.chunks.push({ seq: sess.chunks.length, stream, data: text });
    notifyWaiters(sess);
  };

  const handleWsMessage = (rawText: string) => {
    let msg: {
      type?: string;
      stage?: string;
      stream?: string;
      data?: string;
      code?: number | null;
      signal?: string | null;
      message?: string;
    };
    try {
      msg = JSON.parse(rawText);
    } catch {
      return;
    }

    if (msg.type === 'stage') {
      if (msg.stage === 'compile') {
        sess.stage = 'compile';
      } else if (msg.stage === 'run') {
        flushCompileBuffer();
        sess.stage = 'run';
      }
      notifyWaiters(sess);
      return;
    }

    if (msg.type === 'data') {
      const text = typeof msg.data === 'string' ? msg.data : '';
      if (sess.stage === 'compile') {
        pushChunk('compile', text);
      } else if (msg.stream === 'stderr') {
        pushChunk('stderr', text);
      } else {
        pushChunk('stdout', text);
      }
      return;
    }

    if (msg.type === 'exit') {
      if (msg.stage === 'compile') {
        flushCompileBuffer();
        sess.compileExitCode = msg.code ?? 0;
        if (sess.compileExitCode !== 0) {
          sess.exitCode = sess.compileExitCode;
          sess.signal = msg.signal ?? null;
          sess.done = true;
          sess.stage = 'done';
        }
        notifyWaiters(sess);
        return;
      }
      if (msg.stage === 'run') {
        flushCompileBuffer();
        const runCode = msg.code ?? 0;
        if (
          runCode !== 0 &&
          (sess.compileExitCode === null || sess.compileExitCode === 0) &&
          isHiddenJvmCompileFailure(collectedCompileText, collectedStderrText)
        ) {
          sess.compileExitCode = 1;
        }
        sess.exitCode = runCode;
        sess.signal = msg.signal ?? null;
        sess.done = true;
        sess.stage = 'done';
        notifyWaiters(sess);
      }
      return;
    }

    if (msg.type === 'error') {
      flushCompileBuffer();
      sess.errorMessage = msg.message || 'Interactive execution error';
      sess.done = true;
      sess.stage = 'error';
      notifyWaiters(sess);
    }
  };

  const onSocketConnect = () => {
    const reqHeaders = [
      `GET ${wsUrl.pathname}${wsUrl.search} HTTP/1.1`,
      `Host: ${wsUrl.host}`,
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Key: ${wsKey}`,
      'Sec-WebSocket-Version: 13',
      '',
      '',
    ].join('\r\n');
    socket?.write(reqHeaders);
  };

  socket =
    wsUrl.protocol === 'wss:'
      ? tls.connect({ host: wsUrl.hostname, port, servername: wsUrl.hostname }, onSocketConnect)
      : net.connect({ host: wsUrl.hostname, port }, onSocketConnect);

  socket.on('data', (chunk: Buffer) => {
    let payloadData = chunk;

    if (!handshakeDone) {
      headerBuffer = Buffer.concat([headerBuffer, chunk]);
      const headerEnd = headerBuffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) return;

      const headerStr = headerBuffer.subarray(0, headerEnd).toString('utf8');
      if (!/^HTTP\/1\.[01]\s+101\b/i.test(headerStr)) {
        sess.errorMessage = `Execution service connection rejected: ${headerStr.split('\r\n')[0]}`;
        sess.stage = 'error';
        sess.done = true;
        socket?.destroy();
        notifyWaiters(sess);
        return;
      }

      handshakeDone = true;
      payloadData = headerBuffer.subarray(headerEnd + 4);
      headerBuffer = Buffer.alloc(0);

      // Send Piston init frame immediately after WebSocket handshake
      const initPayload = JSON.stringify({
        type: 'init',
        language: langInfo.language,
        version: '*',
        files,
        run_timeout: DEFAULT_INTERACTIVE_RUN_TIMEOUT_MS,
      });
      socket?.write(encodeWsFrame(0x1, Buffer.from(initPayload, 'utf8')));
    }

    if (payloadData.length === 0) return;

    const frames = decoder.push(payloadData);
    for (const frame of frames) {
      if (frame.opcode === 0x8) {
        if (!sess.done) {
          sess.done = true;
          sess.stage = 'done';
          if (sess.exitCode === null) sess.exitCode = 0;
          notifyWaiters(sess);
        }
        socket?.destroy();
      } else if (frame.opcode === 0x9) {
        socket?.write(encodeWsFrame(0xA, frame.payload));
      } else if (frame.opcode === 0x1 || frame.opcode === 0x2) {
        handleWsMessage(frame.payload.toString('utf8'));
      }
    }
  });

  socket.on('error', (err) => {
    if (!sess.done) {
      sess.errorMessage =
        (err as NodeJS.ErrnoException)?.code === 'ECONNREFUSED'
          ? 'Compiler service is temporarily unreachable. Please try again shortly.'
          : err.message || 'WebSocket connection error';
      sess.stage = 'error';
      sess.done = true;
      notifyWaiters(sess);
    }
  });

  socket.on('close', () => {
    flushCompileBuffer();
    if (!sess.done && !stoppedManually) {
      sess.done = true;
      sess.stage = sess.errorMessage ? 'error' : 'done';
      if (sess.exitCode === null && !sess.errorMessage) {
        sess.exitCode = 0;
      }
      notifyWaiters(sess);
    }
  });

  return sess;
}

export function getInteractiveSession(sessionId: string): InteractiveSessionState | undefined {
  return sessions.get(sessionId);
}

export function waitForSessionUpdate(
  sess: InteractiveSessionState,
  fromCursor: number,
  timeoutMs = 1500
): Promise<void> {
  if (sess.done || sess.chunks.length > fromCursor) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      sess.waiters.delete(finish);
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    sess.waiters.add(finish);
  });
}
