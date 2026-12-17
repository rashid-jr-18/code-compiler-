'use client';

import { useState, useEffect, useRef } from 'react';
import {
  Video,
  Monitor,
  Camera,
  ShieldAlert,
  Clock,
  Search,
  RefreshCw,
  User,
  Play,
  AlertTriangle,
  Lock,
  LogOut,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

interface RecordingViolation {
  type: string;
  timestamp: string;
  details?: string;
}

interface RecordingSession {
  sessionId: string;
  webcamFile?: string;
  screenFile?: string;
  webcamSize: number;
  screenSize: number;
  updatedAt: string;
  learnerId: string;
  learnerName: string;
  learnerEmail?: string;
  assignmentId: string;
  assignmentTitle?: string;
  courseTitle?: string;
  startTime: string;
  submissionStatus?: string;
  score?: number;
  submittedCode?: string;
  violations: RecordingViolation[];
  attentionFlags?: RecordingViolation[];
}

function formatBytes(bytes: number) {
  if (!bytes) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatOffsetSeconds(startIso: string, eventIso: string): number {
  const diff = (new Date(eventIso).getTime() - new Date(startIso).getTime()) / 1000;
  return Math.max(0, Math.floor(diff));
}

function formatMMSS(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function ProctoringRecordingsPage() {
  const [recordings, setRecordings] = useState<RecordingSession[]>([]);
  const [selected, setSelected] = useState<RecordingSession | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [needsLogin, setNeedsLogin] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);

  const screenVideoRef = useRef<HTMLVideoElement>(null);
  const webcamVideoRef = useRef<HTMLVideoElement>(null);

  const fetchRecordings = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/compiler/api/proctoring/recording');
      if (res.status === 401 || res.status === 403) {
        setNeedsLogin(true);
        setLoading(false);
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Access denied (${res.status})`);
      }
      setNeedsLogin(false);
      const data = await res.json();
      const list: RecordingSession[] = data.recordings || [];
      setRecordings(list);
      if (list.length > 0 && !selected) {
        setSelected(list[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load recordings');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setIsLoggingIn(true);
    try {
      const res = await fetch('/compiler/api/proctoring/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Login failed');
      }
      setPassword('');
      setNeedsLogin(false);
      await fetchRecordings();
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/compiler/api/proctoring/auth', { method: 'DELETE' });
    setRecordings([]);
    setSelected(null);
    setNeedsLogin(true);
  };

  useEffect(() => {
    fetchRecordings();
  }, []);

  const applySpeed = (speed: number) => {
    setPlaybackRate(speed);
    if (screenVideoRef.current) screenVideoRef.current.playbackRate = speed;
    if (webcamVideoRef.current) webcamVideoRef.current.playbackRate = speed;
  };

  const jumpToSeconds = (sec: number) => {
    if (screenVideoRef.current) {
      screenVideoRef.current.currentTime = sec;
      screenVideoRef.current.play().catch(() => {});
    }
    if (webcamVideoRef.current) {
      webcamVideoRef.current.currentTime = sec;
      webcamVideoRef.current.play().catch(() => {});
    }
  };

  const filtered = recordings.filter(
    (r) =>
      r.learnerName.toLowerCase().includes(search.toLowerCase()) ||
      r.learnerId.toLowerCase().includes(search.toLowerCase()) ||
      r.assignmentId.toLowerCase().includes(search.toLowerCase()) ||
      r.sessionId.toLowerCase().includes(search.toLowerCase())
  );

  if (needsLogin) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Lock size={20} />
            </div>
            <div>
              <h1 className="text-lg font-bold text-white">University Proctor Portal</h1>
              <p className="text-xs text-slate-400">Sign in to review exam recordings & violations</p>
            </div>
          </div>

          {loginError && (
            <div className="bg-rose-950/40 border border-rose-800 text-rose-300 rounded-lg p-3 text-xs flex items-center gap-2">
              <AlertTriangle size={14} className="shrink-0" />
              <span>{loginError}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Username</label>
              <input
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter instructor/admin username"
                className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-700 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Password</label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-700 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <Button
              type="submit"
              disabled={isLoggingIn}
              className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2 text-sm cursor-pointer"
            >
              {isLoggingIn ? 'Signing in...' : 'Sign In'}
            </Button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Video size={20} />
            </div>
            <div>
              <h1 className="text-lg font-bold text-white">Instructor Proctoring Recordings</h1>
              <p className="text-xs text-slate-400">
                Full-session webcam & exam screen recordings with violation timestamps
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student or assignment..."
                className="pl-8 pr-3 py-1.5 text-xs bg-slate-950 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 w-64"
              />
            </div>
            <Button
              onClick={fetchRecordings}
              variant="outline"
              size="sm"
              className="border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 text-xs gap-1.5 cursor-pointer"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              Refresh
            </Button>
            <Button
              onClick={handleLogout}
              variant="outline"
              size="sm"
              className="border-slate-700 bg-slate-800 text-rose-300 hover:bg-rose-950/50 text-xs gap-1.5 cursor-pointer"
            >
              <LogOut size={13} />
              Sign Out
            </Button>
          </div>
        </div>

        {error && (
          <div className="bg-rose-950/40 border border-rose-800 text-rose-300 rounded-xl p-4 text-sm flex items-center gap-2">
            <AlertTriangle size={16} />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Session List */}
          <div className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-xl overflow-hidden flex flex-col max-h-[750px]">
            <div className="px-4 py-3 border-b border-slate-800 text-xs font-semibold text-slate-300 uppercase tracking-wider flex justify-between">
              <span>Recorded Sessions ({filtered.length})</span>
            </div>

            <div className="overflow-y-auto divide-y divide-slate-800/70 flex-1">
              {filtered.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  {loading ? 'Loading recordings...' : 'No recorded proctoring sessions yet.'}
                </div>
              ) : (
                filtered.map((rec) => {
                  const isActive = selected?.sessionId === rec.sessionId;
                  return (
                    <button
                      key={rec.sessionId}
                      type="button"
                      onClick={() => setSelected(rec)}
                      className={`w-full text-left p-3.5 transition-colors cursor-pointer ${
                        isActive ? 'bg-indigo-950/50 border-l-2 border-indigo-500' : 'hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-semibold text-sm text-white flex items-center gap-1.5 truncate">
                          <User size={13} className="text-indigo-400 shrink-0" />
                          {rec.learnerName}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            rec.violations.length > 0
                              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                              : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          }`}
                        >
                          {rec.violations.length} flags
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {rec.assignmentTitle || rec.assignmentId}
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-slate-500 mt-1.5">
                        <span className="flex items-center gap-1">
                          <Clock size={10} />
                          {new Date(rec.updatedAt).toLocaleString()}
                        </span>
                        <span>
                          {formatBytes(rec.screenSize + rec.webcamSize)}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Video Players & Violation Timeline */}
          <div className="lg:col-span-8 space-y-4">
            {selected ? (
              <>
                {/* Player Controls */}
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-white">
                      {selected.learnerName}
                      {selected.learnerEmail ? ` (${selected.learnerEmail})` : ''} — {selected.assignmentTitle || selected.assignmentId}
                    </h2>
                    <p className="text-xs text-slate-400">
                      {selected.courseTitle ? `${selected.courseTitle} • ` : ''}
                      Started: {new Date(selected.startTime).toLocaleString()}
                      {selected.submissionStatus ? ` • Status: ${selected.submissionStatus}` : ''}
                      {selected.score !== undefined ? ` • Score: ${selected.score}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        screenVideoRef.current?.play().catch(() => {});
                        webcamVideoRef.current?.play().catch(() => {});
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer mr-2"
                    >
                      <Play size={12} />
                      Play Both
                    </button>
                    <span className="text-xs text-slate-400 mr-1">Speed:</span>
                    {[1, 1.5, 2, 4].map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => applySpeed(spd)}
                        className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                          playbackRate === spd
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {spd}x
                      </button>
                    ))}
                  </div>
                </div>

                {/* Side-by-Side Videos */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                      <span className="flex items-center gap-1.5">
                        <Monitor size={14} className="text-indigo-400" />
                        Exam Screen Recording
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {formatBytes(selected.screenSize)}
                      </span>
                    </div>
                    {selected.screenFile ? (
                      <video
                        key={selected.screenFile}
                        ref={screenVideoRef}
                        controls
                        preload="auto"
                        playsInline
                        className="w-full rounded-lg bg-black aspect-video"
                        src={`/compiler/api/proctoring/recording/${selected.screenFile}`}
                      />
                    ) : (
                      <div className="aspect-video rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center text-xs text-slate-500">
                        No screen recording available
                      </div>
                    )}
                  </div>

                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                      <span className="flex items-center gap-1.5">
                        <Camera size={14} className="text-emerald-400" />
                        Webcam Recording
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {formatBytes(selected.webcamSize)}
                      </span>
                    </div>
                    {selected.webcamFile ? (
                      <video
                        key={selected.webcamFile}
                        ref={webcamVideoRef}
                        controls
                        preload="auto"
                        playsInline
                        className="w-full rounded-lg bg-black aspect-video"
                        src={`/compiler/api/proctoring/recording/${selected.webcamFile}`}
                      />
                    ) : (
                      <div className="aspect-video rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center text-xs text-slate-500">
                        No webcam recording available
                      </div>
                    )}
                  </div>
                </div>

                {/* Violation Timeline */}
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                    <ShieldAlert size={14} className="text-rose-400" />
                    Cheating & Violation Timeline ({selected.violations.length})
                  </div>

                  {selected.violations.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No violations flagged during this session.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-56 overflow-y-auto">
                      {selected.violations.map((v, i) => {
                        const offsetSec = formatOffsetSeconds(selected.startTime, v.timestamp);
                        return (
                          <button
                            key={i}
                            type="button"
                            onClick={() => jumpToSeconds(offsetSec)}
                            className="w-full flex items-center justify-between p-2.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-left transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-600/20 text-indigo-300 font-mono text-xs font-semibold">
                                <Play size={10} />
                                {formatMMSS(offsetSec)}
                              </span>
                              <div>
                                <div className="text-xs font-semibold text-rose-300">
                                  {v.type}
                                </div>
                                {v.details && (
                                  <div className="text-[11px] text-slate-400">{v.details}</div>
                                )}
                              </div>
                            </div>
                            <span className="text-[10px] text-slate-500">
                              Click to jump
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Soft AI Attention & Distraction Flags */}
                {selected.attentionFlags && selected.attentionFlags.length > 0 && (
                  <div className="bg-slate-900 border border-amber-900/40 rounded-xl p-4 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300">
                      <AlertTriangle size={14} className="text-amber-400" />
                      AI Attention &amp; Gaze Flags ({selected.attentionFlags.length})
                      <span className="text-[10px] font-normal normal-case text-slate-400">
                        (Soft review notes — not counted as exam violations)
                      </span>
                    </div>

                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {selected.attentionFlags.map((flag, i) => {
                        const offsetSec = formatOffsetSeconds(selected.startTime, flag.timestamp);
                        return (
                          <button
                            key={i}
                            type="button"
                            onClick={() => jumpToSeconds(offsetSec)}
                            className="w-full flex items-center justify-between p-2.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-left transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono text-xs font-semibold">
                                <Play size={10} />
                                {formatMMSS(offsetSec)}
                              </span>
                              <div>
                                <div className="text-xs font-semibold text-amber-200">
                                  {flag.type}
                                </div>
                                {flag.details && (
                                  <div className="text-[11px] text-slate-400">{flag.details}</div>
                                )}
                              </div>
                            </div>
                            <span className="text-[10px] text-slate-500">Click to jump</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Submitted Code Snapshot */}
                {selected.submittedCode && (
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-300">
                      Submitted Code
                    </div>
                    <pre className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs font-mono text-emerald-300 overflow-x-auto max-h-64 whitespace-pre-wrap">
                      {selected.submittedCode}
                    </pre>
                  </div>
                )}
              </>
            ) : (
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-12 text-center text-slate-500 text-sm">
                Select a recorded session on the left to review video & violations.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
