'use client';

import { useState, useEffect, useRef } from 'react';
import {
  Video,
  Monitor,
  Camera,
  ShieldAlert,
  ShieldCheck,
  Clock,
  Search,
  RefreshCw,
  User,
  Play,
  AlertTriangle,
  Lock,
  LogOut,
  CheckCircle2,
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
  violationLimit?: number;
  actionOnLimit?: string;
  proctoringStatus?: string;
  violations: RecordingViolation[];
  attentionFlags?: RecordingViolation[];
}

type ViolationFilter = 'ALL' | 'EXCEEDED' | 'ANY_FLAGS' | 'CLEAN';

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

function getViolationSummary(rec: RecordingSession) {
  const count = rec.violations.length;
  const limit = rec.violationLimit || 3;
  const hasExceeded = count >= limit;
  const hasAny = count > 0;
  return { count, limit, hasExceeded, hasAny };
}

function getViolationBreakdown(violations: RecordingViolation[]): Array<{ type: string; count: number }> {
  const counts = new Map<string, number>();
  for (const v of violations) {
    counts.set(v.type, (counts.get(v.type) || 0) + 1);
  }
  return Array.from(counts.entries()).map(([type, count]) => ({ type, count }));
}

export default function ProctoringRecordingsPage() {
  const [recordings, setRecordings] = useState<RecordingSession[]>([]);
  const [selected, setSelected] = useState<RecordingSession | null>(null);
  const [search, setSearch] = useState('');
  const [violationFilter, setViolationFilter] = useState<ViolationFilter>('ALL');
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
      if (list.length > 0) {
        setSelected((prev) =>
          prev ? list.find((r) => r.sessionId === prev.sessionId) || list[0] : list[0]
        );
      } else {
        setSelected(null);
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

  const searchMatches = recordings.filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      r.learnerName.toLowerCase().includes(q) ||
      (r.learnerEmail || '').toLowerCase().includes(q) ||
      r.learnerId.toLowerCase().includes(q) ||
      (r.assignmentTitle || '').toLowerCase().includes(q) ||
      (r.courseTitle || '').toLowerCase().includes(q) ||
      r.assignmentId.toLowerCase().includes(q) ||
      r.sessionId.toLowerCase().includes(q)
    );
  });

  const exceededCount = searchMatches.filter((r) => getViolationSummary(r).hasExceeded).length;
  const anyFlagCount = searchMatches.filter((r) => getViolationSummary(r).hasAny).length;
  const cleanCount = searchMatches.filter((r) => !getViolationSummary(r).hasAny).length;

  const filtered = searchMatches.filter((r) => {
    const { hasExceeded, hasAny } = getViolationSummary(r);
    if (violationFilter === 'EXCEEDED') return hasExceeded;
    if (violationFilter === 'ANY_FLAGS') return hasAny;
    if (violationFilter === 'CLEAN') return !hasAny;
    return true;
  });

  if (needsLogin) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 shadow-lg space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600">
              <Lock size={20} />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">University Proctor Portal</h1>
              <p className="text-xs text-slate-500">Sign in to review exam recordings & violations</p>
            </div>
          </div>

          {loginError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-lg p-3 text-xs flex items-center gap-2">
              <AlertTriangle size={14} className="shrink-0" />
              <span>{loginError}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Username</label>
              <input
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter instructor/admin username"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password</label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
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

  const activeSession =
    (selected && filtered.find((r) => r.sessionId === selected.sessionId)) ||
    filtered[0] ||
    null;
  const selectedSummary = activeSession ? getViolationSummary(activeSession) : null;
  const selectedBreakdown = activeSession ? getViolationBreakdown(activeSession.violations) : [];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600">
              <Video size={20} />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">Instructor Proctoring Recordings</h1>
              <p className="text-xs text-slate-500">
                Full-session webcam &amp; exam screen recordings with violation threshold status
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student, email, or assignment..."
                className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 w-64"
              />
            </div>
            <Button
              onClick={fetchRecordings}
              variant="outline"
              size="sm"
              className="border-slate-300 bg-white text-slate-700 hover:bg-slate-100 text-xs gap-1.5 cursor-pointer"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              Refresh
            </Button>
            <Button
              onClick={handleLogout}
              variant="outline"
              size="sm"
              className="border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs gap-1.5 cursor-pointer"
            >
              <LogOut size={13} />
              Sign Out
            </Button>
          </div>
        </div>

        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-xl p-4 text-sm flex items-center gap-2">
            <AlertTriangle size={16} />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Session List */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col max-h-[760px] shadow-xs">
            <div className="px-4 py-3 border-b border-slate-200 space-y-2.5 bg-slate-50/70">
              <div className="text-xs font-semibold text-slate-700 uppercase tracking-wider flex items-center justify-between">
                <span>Recorded Sessions ({filtered.length})</span>
                <span className="text-[10px] font-medium normal-case text-slate-500">
                  Red = ≥ limit • Green = &lt; limit
                </span>
              </div>

              {/* Quick Violation Status Filter */}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setViolationFilter('ALL')}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold border cursor-pointer transition-colors ${
                    violationFilter === 'ALL'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  All ({searchMatches.length})
                </button>
                <button
                  type="button"
                  onClick={() => setViolationFilter('EXCEEDED')}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold border cursor-pointer transition-colors ${
                    violationFilter === 'EXCEEDED'
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                  }`}
                >
                  Exceeded ({exceededCount})
                </button>
                <button
                  type="button"
                  onClick={() => setViolationFilter('ANY_FLAGS')}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold border cursor-pointer transition-colors ${
                    violationFilter === 'ANY_FLAGS'
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Any Flags ({anyFlagCount})
                </button>
                <button
                  type="button"
                  onClick={() => setViolationFilter('CLEAN')}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold border cursor-pointer transition-colors ${
                    violationFilter === 'CLEAN'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                  }`}
                >
                  Clean ({cleanCount})
                </button>
              </div>
            </div>

            <div className="overflow-y-auto divide-y divide-slate-200 flex-1 bg-white">
              {filtered.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  {loading ? 'Loading recordings...' : 'No recorded proctoring sessions match this filter.'}
                </div>
              ) : (
                filtered.map((rec) => {
                  const isActive = activeSession?.sessionId === rec.sessionId;
                  const { count, limit, hasExceeded, hasAny } = getViolationSummary(rec);
                  return (
                    <button
                      key={rec.sessionId}
                      type="button"
                      onClick={() => setSelected(rec)}
                      className={`w-full text-left p-3.5 transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-indigo-50/80 border-l-4 border-indigo-600'
                          : 'hover:bg-slate-50 border-l-4 border-transparent'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-semibold text-sm text-slate-900 flex items-center gap-1.5 truncate">
                          <User size={13} className="text-indigo-600 shrink-0" />
                          {rec.learnerName}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 border ${
                            hasExceeded
                              ? 'bg-rose-50 text-rose-700 border-rose-300'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-300'
                          }`}
                        >
                          {count}/{limit} flags
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-600 truncate">
                          {rec.assignmentTitle || rec.assignmentId}
                        </span>
                        <span
                          className={`text-[10px] font-semibold shrink-0 ${
                            hasExceeded
                              ? 'text-rose-600'
                              : hasAny
                              ? 'text-emerald-700'
                              : 'text-emerald-600'
                          }`}
                        >
                          {hasExceeded ? 'Violated Limit' : hasAny ? 'Within Limit' : 'No Violations'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-slate-500 mt-1.5">
                        <span className="flex items-center gap-1">
                          <Clock size={10} />
                          {new Date(rec.updatedAt).toLocaleString()}
                        </span>
                        <span>{formatBytes(rec.screenSize + rec.webcamSize)}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Video Players & Violation Timeline */}
          <div className="lg:col-span-8 space-y-4">
            {activeSession && selectedSummary ? (
              <>
                {/* Player Controls */}
                <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        {activeSession.learnerName}
                        {activeSession.learnerEmail ? ` (${activeSession.learnerEmail})` : ''} — {activeSession.assignmentTitle || activeSession.assignmentId}
                      </h2>
                      <p className="text-xs text-slate-500">
                        {activeSession.courseTitle ? `${activeSession.courseTitle} • ` : ''}
                        Started: {new Date(activeSession.startTime).toLocaleString()}
                        {activeSession.submissionStatus ? ` • Status: ${activeSession.submissionStatus}` : ''}
                        {activeSession.score !== undefined ? ` • Score: ${activeSession.score}` : ''}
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
                      <span className="text-xs text-slate-500 mr-1">Speed:</span>
                      {[1, 1.5, 2, 4].map((spd) => (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => applySpeed(spd)}
                          className={`px-2.5 py-1 rounded-md text-xs font-semibold border cursor-pointer ${
                            playbackRate === spd
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {spd}x
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* At-a-Glance Violation Status Banner for Selected Learner */}
                  <div
                    className={`rounded-lg border p-3 flex flex-wrap items-center justify-between gap-2 text-xs ${
                      selectedSummary.hasExceeded
                        ? 'bg-rose-50 border-rose-200 text-rose-800'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold">
                      {selectedSummary.hasExceeded ? (
                        <ShieldAlert size={16} className="text-rose-600 shrink-0" />
                      ) : selectedSummary.hasAny ? (
                        <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                      ) : (
                        <ShieldCheck size={16} className="text-emerald-600 shrink-0" />
                      )}
                      <span>
                        {selectedSummary.hasExceeded
                          ? `Violation Limit Exceeded (${selectedSummary.count} / ${selectedSummary.limit} flags)`
                          : selectedSummary.hasAny
                          ? `Within Allowed Limit (${selectedSummary.count} / ${selectedSummary.limit} flags)`
                          : `Clean Session — No Violations (0 / ${selectedSummary.limit} flags)`}
                      </span>
                    </div>

                    {selectedBreakdown.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {selectedBreakdown.map((item) => (
                          <span
                            key={item.type}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                              selectedSummary.hasExceeded
                                ? 'bg-white text-rose-700 border-rose-200'
                                : 'bg-white text-emerald-700 border-emerald-200'
                            }`}
                          >
                            {item.count}× {item.type}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Side-by-Side Videos */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2 shadow-xs">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                      <span className="flex items-center gap-1.5">
                        <Monitor size={14} className="text-indigo-600" />
                        Exam Screen Recording
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {formatBytes(activeSession.screenSize)}
                      </span>
                    </div>
                    {activeSession.screenFile ? (
                      <video
                        key={activeSession.screenFile}
                        ref={screenVideoRef}
                        controls
                        preload="auto"
                        playsInline
                        className="w-full rounded-lg bg-black aspect-video"
                        src={`/compiler/api/proctoring/recording/${activeSession.screenFile}`}
                      />
                    ) : (
                      <div className="aspect-video rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-xs text-slate-500">
                        No screen recording available
                      </div>
                    )}
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2 shadow-xs">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                      <span className="flex items-center gap-1.5">
                        <Camera size={14} className="text-emerald-600" />
                        Webcam Recording
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {formatBytes(activeSession.webcamSize)}
                      </span>
                    </div>
                    {activeSession.webcamFile ? (
                      <video
                        key={activeSession.webcamFile}
                        ref={webcamVideoRef}
                        controls
                        preload="auto"
                        playsInline
                        className="w-full rounded-lg bg-black aspect-video"
                        src={`/compiler/api/proctoring/recording/${activeSession.webcamFile}`}
                      />
                    ) : (
                      <div className="aspect-video rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-xs text-slate-500">
                        No webcam recording available
                      </div>
                    )}
                  </div>
                </div>

                {/* Violation Timeline */}
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 shadow-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                      <ShieldAlert
                        size={14}
                        className={selectedSummary.hasExceeded ? 'text-rose-600' : 'text-emerald-600'}
                      />
                      Cheating &amp; Violation Timeline ({selectedSummary.count} / {selectedSummary.limit})
                    </div>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                        selectedSummary.hasExceeded
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      {selectedSummary.hasExceeded ? 'Limit Exceeded' : 'Within Limit'}
                    </span>
                  </div>

                  {activeSession.violations.length === 0 ? (
                    <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                      No violations flagged during this session.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-56 overflow-y-auto">
                      {activeSession.violations.map((v, i) => {
                        const offsetSec = formatOffsetSeconds(activeSession.startTime, v.timestamp);
                        return (
                          <button
                            key={i}
                            type="button"
                            onClick={() => jumpToSeconds(offsetSec)}
                            className="w-full flex items-center justify-between p-2.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-left transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-mono text-xs font-semibold">
                                <Play size={10} />
                                {formatMMSS(offsetSec)}
                              </span>
                              <div>
                                <div className="text-xs font-semibold text-rose-700">
                                  {v.type}
                                </div>
                                {v.details && (
                                  <div className="text-[11px] text-slate-600">{v.details}</div>
                                )}
                              </div>
                            </div>
                            <span className="text-[10px] text-slate-500">Click to jump</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Soft AI Attention & Distraction Flags */}
                {activeSession.attentionFlags && activeSession.attentionFlags.length > 0 && (
                  <div className="bg-white border border-amber-200 rounded-xl p-4 space-y-3 shadow-xs">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-800">
                      <AlertTriangle size={14} className="text-amber-600" />
                      AI Attention &amp; Gaze Flags ({activeSession.attentionFlags.length})
                      <span className="text-[10px] font-normal normal-case text-slate-500">
                        (Soft review notes — not counted as exam violations)
                      </span>
                    </div>

                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {activeSession.attentionFlags.map((flag, i) => {
                        const offsetSec = formatOffsetSeconds(activeSession.startTime, flag.timestamp);
                        return (
                          <button
                            key={i}
                            type="button"
                            onClick={() => jumpToSeconds(offsetSec)}
                            className="w-full flex items-center justify-between p-2.5 rounded-lg bg-amber-50/40 hover:bg-amber-50 border border-amber-200 text-left transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-mono text-xs font-semibold">
                                <Play size={10} />
                                {formatMMSS(offsetSec)}
                              </span>
                              <div>
                                <div className="text-xs font-semibold text-amber-900">
                                  {flag.type}
                                </div>
                                {flag.details && (
                                  <div className="text-[11px] text-slate-600">{flag.details}</div>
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
                {activeSession.submittedCode && (
                  <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2 shadow-xs">
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      Submitted Code
                    </div>
                    <pre className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono text-slate-800 overflow-x-auto max-h-64 whitespace-pre-wrap">
                      {activeSession.submittedCode}
                    </pre>
                  </div>
                )}
              </>
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-slate-500 text-sm shadow-xs">
                Select a recorded session on the left to review video &amp; violations.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
