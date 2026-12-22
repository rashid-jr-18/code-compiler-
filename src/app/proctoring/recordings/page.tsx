'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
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
  Trash2,
  FolderOpen,
  Users,
  HardDrive,
  Award,
  X,
  Building2,
  Shield,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import ProctorClientsModal from '@/components/ProctorClientsModal';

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
  maxPoints?: number;
  submittedCode?: string;
  violationLimit?: number;
  actionOnLimit?: string;
  proctoringStatus?: string;
  violations: RecordingViolation[];
  attentionFlags?: RecordingViolation[];
}

interface AssessmentLearnerRow {
  learnerId: string;
  learnerName: string;
  learnerEmail?: string;
  status: string;
  score?: number;
  maxPoints?: number;
  violationsCount: number;
  violationLimit: number;
  hasExceeded: boolean;
  videoBytes: number;
  hasScreenVideo: boolean;
  hasWebcamVideo: boolean;
  sessionId?: string;
  submittedAt?: string;
}

interface AssessmentSummary {
  assignmentId: string;
  assignmentTitle: string;
  courseTitle?: string;
  maxPoints?: number;
  dueDate?: string;
  totalAssignedLearners: number;
  attemptedCount: number;
  submittedCount: number;
  recordedSessionsCount: number;
  videoFilesCount: number;
  totalVideoBytes: number;
  learners: AssessmentLearnerRow[];
}

interface StorageStats {
  totalFiles: number;
  totalBytes: number;
}

interface ViewerMetadata {
  role: 'SUPER_ADMIN' | 'CLIENT_PROCTOR' | 'LTI_ADMIN' | 'LTI_FACULTY';
  username: string;
  organizationName: string;
  clientId?: string;
  canDelete: boolean;
  canManageClients: boolean;
  assignedCourses?: Array<{ id: string; title: string; code?: string }>;
  filterClients?: Array<{ id: string; organizationName: string; isActive: boolean; courseCount: number }>;
  activeScope?: string;
}

interface DeleteTarget {
  mode: 'session' | 'file' | 'assignment' | 'all';
  sessionId?: string;
  kind?: 'screen' | 'webcam' | 'all';
  assignmentId?: string;
  title: string;
  description: string;
  bytesToFree: number;
}

type ViolationFilter = 'ALL' | 'EXCEEDED' | 'ANY_FLAGS' | 'CLEAN';
type AssessmentViewTab = 'REVIEW' | 'SCORES';

function formatBytes(bytes: number) {
  if (!bytes) return '0 MB';
  if (bytes < 1024 * 100) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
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

function formatScoreText(score?: number, maxPoints?: number) {
  if (score === undefined || score === null) return '—';
  return maxPoints !== undefined ? `${score}/${maxPoints}` : String(score);
}

export default function ProctoringRecordingsPage() {
  const [recordings, setRecordings] = useState<RecordingSession[]>([]);
  const [assessments, setAssessments] = useState<AssessmentSummary[]>([]);
  const [storageStats, setStorageStats] = useState<StorageStats>({ totalFiles: 0, totalBytes: 0 });
  const [viewer, setViewer] = useState<ViewerMetadata | null>(null);
  const [scopeClientId, setScopeClientId] = useState<string>('ALL');
  const [isClientsModalOpen, setIsClientsModalOpen] = useState(false);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string>('ALL');
  const [assessmentTab, setAssessmentTab] = useState<AssessmentViewTab>('REVIEW');
  const [selected, setSelected] = useState<RecordingSession | null>(null);
  const [search, setSearch] = useState('');
  const [violationFilter, setViolationFilter] = useState<ViolationFilter>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [needsInitialSetup, setNeedsInitialSetup] = useState(false);
  const [setupName, setSetupName] = useState('Master Admin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);

  const screenVideoRef = useRef<HTMLVideoElement>(null);
  const webcamVideoRef = useRef<HTMLVideoElement>(null);

  const fetchRecordings = useCallback(async (overrideScope?: string) => {
    setLoading(true);
    setError('');
    const effectiveScope = overrideScope ?? scopeClientId;
    try {
      const qs = effectiveScope && effectiveScope !== 'ALL' ? `?clientId=${encodeURIComponent(effectiveScope)}` : '';
      const res = await fetch(`/compiler/api/proctoring/recording${qs}`, { cache: 'no-store' });
      if (res.status === 401 || res.status === 403) {
        const authStatus = await fetch('/compiler/api/proctoring/auth', { cache: 'no-store' })
          .then((r) => r.json().catch(() => ({})))
          .catch(() => ({}));
        setNeedsInitialSetup(Boolean(authStatus.needsSetup));
        setNeedsLogin(true);
        setViewer(null);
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
      const asgList: AssessmentSummary[] = data.assessments || [];
      setRecordings(list);
      setAssessments(asgList);
      setStorageStats(data.storageStats || { totalFiles: 0, totalBytes: 0 });
      setViewer(data.viewer || null);
      setSelectedAssignmentId((prev) =>
        prev !== 'ALL' && !asgList.some((a) => a.assignmentId === prev) ? 'ALL' : prev
      );
      if (list.length > 0) {
        setSelected((prev) =>
          prev && list.some((r) => r.sessionId === prev.sessionId)
            ? list.find((r) => r.sessionId === prev.sessionId) || list[0]
            : list[0]
        );
      } else {
        setSelected(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load recordings');
    } finally {
      setLoading(false);
    }
  }, [scopeClientId]);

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
        if (data.needsSetup) setNeedsInitialSetup(true);
        throw new Error(data.error || 'Login failed');
      }
      setPassword('');
      setNeedsInitialSetup(false);
      setNeedsLogin(false);
      await fetchRecordings();
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleInitialSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    if (password !== confirmPassword) {
      setLoginError('Passwords do not match.');
      return;
    }
    setIsLoggingIn(true);
    try {
      const res = await fetch('/compiler/api/proctoring/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'setup',
          name: setupName,
          username,
          password,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create initial Master Admin');
      }
      setPassword('');
      setConfirmPassword('');
      setNeedsInitialSetup(false);
      setNeedsLogin(false);
      await fetchRecordings();
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Setup failed');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/compiler/api/proctoring/auth', { method: 'DELETE' });
    setRecordings([]);
    setAssessments([]);
    setSelected(null);
    setViewer(null);
    setScopeClientId('ALL');
    setIsClientsModalOpen(false);
    setNeedsLogin(true);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    setError('');
    setStatusNotice('');
    try {
      const res = await fetch('/compiler/api/proctoring/recording', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: deleteTarget.mode,
          sessionId: deleteTarget.sessionId,
          kind: deleteTarget.kind,
          assignmentId: deleteTarget.assignmentId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete recording(s)');
      }
      const deletedCount = Number(data.deletedFiles || 0);
      const freed = Number(data.freedBytes || 0);
      setDeleteTarget(null);
      await fetchRecordings();
      setStatusNotice(
        deletedCount > 0
          ? `Deleted ${deletedCount} video file${deletedCount === 1 ? '' : 's'} from server — freed ${formatBytes(freed)} (student scores and violation logs remain saved).`
          : 'No video files remained on disk to delete.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete recording(s)');
    } finally {
      setIsDeleting(false);
    }
  };

  useEffect(() => {
    fetchRecordings();
  }, [fetchRecordings]);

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

  const selectedAssessment =
    selectedAssignmentId !== 'ALL'
      ? assessments.find((a) => a.assignmentId === selectedAssignmentId) || null
      : null;

  const assignmentScoped =
    selectedAssignmentId === 'ALL'
      ? recordings
      : recordings.filter((r) => r.assignmentId === selectedAssignmentId);

  const searchMatches = assignmentScoped.filter((r) => {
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

  const filteredAssessmentLearners = (selectedAssessment?.learners || []).filter((l) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      l.learnerName.toLowerCase().includes(q) ||
      (l.learnerEmail || '').toLowerCase().includes(q) ||
      l.learnerId.toLowerCase().includes(q)
    );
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
              <h1 className="text-lg font-bold text-slate-900">
                {needsInitialSetup ? 'Set Up Master Proctor Admin' : 'University Proctor Portal'}
              </h1>
              <p className="text-xs text-slate-500">
                {needsInitialSetup
                  ? 'No portal admin is stored in the database yet. Create your Master Admin login below.'
                  : 'Sign in to review exam recordings & violations'}
              </p>
            </div>
          </div>

          {loginError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-lg p-3 text-xs flex items-center gap-2">
              <AlertTriangle size={14} className="shrink-0" />
              <span>{loginError}</span>
            </div>
          )}

          {needsInitialSetup ? (
            <form onSubmit={handleInitialSetup} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Admin Display Name</label>
                <input
                  type="text"
                  required
                  value={setupName}
                  onChange={(e) => setSetupName(e.target.value)}
                  placeholder="e.g., Master Admin"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Master Username</label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g., proctor_admin"
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password (min 8 chars)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Use letters + numbers or symbols"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Confirm Password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <Button
                type="submit"
                disabled={isLoggingIn}
                className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2 text-sm cursor-pointer"
              >
                {isLoggingIn ? 'Creating Admin...' : 'Save Master Admin to DB & Sign In'}
              </Button>
              <button
                type="button"
                onClick={() => {
                  setNeedsInitialSetup(false);
                  setLoginError('');
                }}
                className="w-full text-center text-[11px] font-medium text-slate-500 hover:text-indigo-600 cursor-pointer"
              >
                Already have a college or existing login? Switch to Sign In
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Username</label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter proctor admin or college username"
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
          )}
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
  const totalAttemptedAll = assessments.reduce((sum, a) => sum + a.attemptedCount, 0);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600 shrink-0">
              <Video size={20} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold text-slate-900">Instructor Proctoring Recordings</h1>
                {viewer && (
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                      viewer.canManageClients
                        ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                        : 'bg-slate-100 text-slate-700 border-slate-300'
                    }`}
                  >
                    {viewer.canManageClients ? <Shield size={11} /> : <Lock size={11} />}
                    {viewer.canManageClients
                      ? 'Master Admin (All Colleges)'
                      : `${viewer.organizationName} • Read-Only`}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {viewer?.canManageClients
                  ? 'Manage university access, review all client & demo recordings, and free server video storage'
                  : 'Review exam screen/webcam recordings, student scores, and violation timelines for your assigned courses'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Master Admin College/Demo Filter & Client Manager */}
            {viewer?.canManageClients && (
              <>
                <select
                  value={scopeClientId}
                  onChange={(e) => setScopeClientId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                  title="Filter recordings by College/Client or Demo courses"
                >
                  <option value="ALL">All Colleges &amp; Demo</option>
                  <option value="DEMO_ONLY">Demo / Private Courses Only</option>
                  {(viewer.filterClients || []).map((fc) => (
                    <option key={fc.id} value={fc.id}>
                      {fc.organizationName} ({fc.courseCount} course{fc.courseCount === 1 ? '' : 's'}
                      {!fc.isActive ? ' • Suspended' : ''})
                    </option>
                  ))}
                </select>

                <Button
                  type="button"
                  size="sm"
                  onClick={() => setIsClientsModalOpen(true)}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs gap-1.5 cursor-pointer"
                >
                  <Building2 size={13} />
                  Manage Clients &amp; Admins ({viewer.filterClients?.length || 0})
                </Button>
              </>
            )}

            {/* Server Storage Pill */}
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs text-slate-700">
              <HardDrive size={13} className="text-slate-500" />
              <span>
                {viewer?.canDelete ? 'Server Videos:' : 'Assigned Videos:'} <strong>{storageStats.totalFiles}</strong> ({formatBytes(storageStats.totalBytes)})
              </span>
              {viewer?.canDelete && storageStats.totalFiles > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setDeleteTarget({
                      mode: 'all',
                      title: 'Delete All Server Videos',
                      description: `Remove all ${storageStats.totalFiles} screen & webcam video files across every assessment to free ${formatBytes(storageStats.totalBytes)} on the server.`,
                      bytesToFree: storageStats.totalBytes,
                    })
                  }
                  className="ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold text-[11px] cursor-pointer transition-colors"
                  title="Free server disk space by deleting all video files (keeps student scores & logs)"
                >
                  <Trash2 size={11} />
                  Clear All
                </button>
              )}
            </div>

            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student, email, or assessment..."
                className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 w-60 sm:w-64"
              />
            </div>
            <Button
              onClick={() => fetchRecordings()}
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

        {/* Status / Error Banners */}
        {statusNotice && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-3.5 text-xs flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-medium">
              <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
              <span>{statusNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusNotice('')}
              className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
              aria-label="Dismiss message"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-xl p-4 text-sm flex items-center gap-2">
            <AlertTriangle size={16} />
            <span>{error}</span>
          </div>
        )}

        {/* Read-Only Client Assigned Courses Banner */}
        {viewer && !viewer.canManageClients && viewer.assignedCourses && (
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 shadow-2xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-slate-700">Authorized Courses:</span>
              {viewer.assignedCourses.length === 0 ? (
                <span className="text-rose-600">No courses currently assigned. Contact administrator.</span>
              ) : (
                viewer.assignedCourses.map((c) => (
                  <span
                    key={c.id}
                    className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 font-medium"
                  >
                    {c.title}
                  </span>
                ))
              )}
            </div>
            <span className="text-[11px] text-slate-500">Read-Only Portal Session</span>
          </div>
        )}

        {/* Assessments Selector Strip */}
        {assessments.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                <FolderOpen size={14} className="text-indigo-600" />
                <span>Assessments ({assessments.length})</span>
              </div>
              <span className="text-[11px] text-slate-500">
                Click an assessment to inspect student counts, scores &amp; delete its server videos
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {/* All Assessments Card */}
              <button
                type="button"
                onClick={() => {
                  setSelectedAssignmentId('ALL');
                  setAssessmentTab('REVIEW');
                }}
                className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                  selectedAssignmentId === 'ALL'
                    ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600'
                    : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900">All Assessments</span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                    {formatBytes(storageStats.totalBytes)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  {totalAttemptedAll} student attempt{totalAttemptedAll === 1 ? '' : 's'} • {storageStats.totalFiles} video file{storageStats.totalFiles === 1 ? '' : 's'}
                </p>
              </button>

              {assessments.map((asg) => {
                const isSelected = selectedAssignmentId === asg.assignmentId;
                return (
                  <button
                    key={asg.assignmentId}
                    type="button"
                    onClick={() => setSelectedAssignmentId(asg.assignmentId)}
                    className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 line-clamp-1">
                        {asg.assignmentTitle}
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 border ${
                          asg.videoFilesCount > 0
                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            : 'bg-slate-100 text-slate-500 border-slate-200'
                        }`}
                      >
                        {formatBytes(asg.totalVideoBytes)}
                      </span>
                    </div>
                    {asg.courseTitle && (
                      <p className="text-[10px] text-slate-500 truncate mt-0.5">{asg.courseTitle}</p>
                    )}
                    <div className="flex items-center justify-between gap-2 mt-1.5 text-[11px] text-slate-600">
                      <span className="inline-flex items-center gap-1 font-medium">
                        <Users size={11} className="text-indigo-500" />
                        {asg.attemptedCount} wrote ({asg.submittedCount} submitted)
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {asg.videoFilesCount} file{asg.videoFilesCount === 1 ? '' : 's'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Selected Assessment Action Bar */}
            {selectedAssessment && (
              <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold text-slate-900">{selectedAssessment.assignmentTitle}</span>
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium border border-slate-200">
                    {selectedAssessment.attemptedCount} Student{selectedAssessment.attemptedCount === 1 ? '' : 's'} Wrote
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-medium border border-emerald-200">
                    {selectedAssessment.submittedCount} Submitted
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-medium border border-indigo-200">
                    {selectedAssessment.videoFilesCount} Video{selectedAssessment.videoFilesCount === 1 ? '' : 's'} ({formatBytes(selectedAssessment.totalVideoBytes)})
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                    <button
                      type="button"
                      onClick={() => setAssessmentTab('REVIEW')}
                      className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                        assessmentTab === 'REVIEW'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Videos &amp; Timeline ({filtered.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setAssessmentTab('SCORES')}
                      className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                        assessmentTab === 'SCORES'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Students &amp; Scores ({selectedAssessment.learners.length})
                    </button>
                  </div>

                  {viewer?.canDelete && selectedAssessment.videoFilesCount > 0 && (
                    <Button
                      type="button"
                      onClick={() =>
                        setDeleteTarget({
                          mode: 'assignment',
                          assignmentId: selectedAssessment.assignmentId,
                          title: `Delete Videos for "${selectedAssessment.assignmentTitle}"`,
                          description: `Remove all ${selectedAssessment.videoFilesCount} video file${selectedAssessment.videoFilesCount === 1 ? '' : 's'} stored for this assessment (${formatBytes(selectedAssessment.totalVideoBytes)}).`,
                          bytesToFree: selectedAssessment.totalVideoBytes,
                        })
                      }
                      variant="outline"
                      size="sm"
                      className="border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs gap-1.5 cursor-pointer"
                    >
                      <Trash2 size={13} />
                      Delete Assessment Videos ({formatBytes(selectedAssessment.totalVideoBytes)})
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Assessment Students & Scores Roster Table View */}
        {selectedAssessment && assessmentTab === 'SCORES' ? (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
              <div className="flex items-center gap-2">
                <Award size={16} className="text-indigo-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  {selectedAssessment.assignmentTitle} — Student Scores &amp; Video Status
                </h2>
              </div>
              <span className="text-xs text-slate-500">
                Showing {filteredAssessmentLearners.length} student{filteredAssessmentLearners.length === 1 ? '' : 's'}
              </span>
            </div>

            {filteredAssessmentLearners.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                No students match your current search filter in this assessment.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4 font-semibold">Student</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold">Score</th>
                      <th className="py-3 px-4 font-semibold">Flags</th>
                      <th className="py-3 px-4 font-semibold">Server Video</th>
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredAssessmentLearners.map((row) => {
                      const matchedRec = row.sessionId
                        ? recordings.find((r) => r.sessionId === row.sessionId)
                        : undefined;
                      return (
                        <tr key={`${selectedAssessment.assignmentId}_${row.learnerId}`} className="hover:bg-slate-50/80">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900">{row.learnerName}</div>
                            <div className="text-[11px] text-slate-500">
                              {row.learnerEmail || row.learnerId}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                ['SUBMITTED', 'REVIEWED', 'EXPORTED'].includes(row.status)
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-amber-50 text-amber-700 border-amber-200'
                              }`}
                            >
                              {row.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono font-bold text-slate-900">
                            {formatScoreText(row.score, row.maxPoints)}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                row.hasExceeded
                                  ? 'bg-rose-50 text-rose-700 border-rose-300'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-300'
                              }`}
                            >
                              {row.violationsCount}/{row.violationLimit} flags
                            </span>
                          </td>
                          <td className="py-3 px-4 text-slate-600">
                            {row.videoBytes > 0 ? (
                              <span className="font-medium text-slate-800">
                                {formatBytes(row.videoBytes)}
                                <span className="text-[10px] text-slate-500 ml-1">
                                  ({[row.hasScreenVideo && 'Screen', row.hasWebcamVideo && 'Webcam'].filter(Boolean).join(' + ')})
                                </span>
                              </span>
                            ) : (
                              <span className="text-slate-400">No video on disk</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {matchedRec && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelected(matchedRec);
                                    setAssessmentTab('REVIEW');
                                  }}
                                  className="px-2.5 py-1 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-semibold text-[11px] cursor-pointer"
                                >
                                  Inspect
                                </button>
                              )}
                              {viewer?.canDelete && row.sessionId && row.videoBytes > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteTarget({
                                      mode: 'session',
                                      sessionId: row.sessionId,
                                      kind: 'all',
                                      title: `Delete Videos for ${row.learnerName}`,
                                      description: `Remove screen & webcam recording files for ${row.learnerName} in "${selectedAssessment.assignmentTitle}" (${formatBytes(row.videoBytes)}).`,
                                      bytesToFree: row.videoBytes,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold text-[11px] cursor-pointer"
                                >
                                  <Trash2 size={11} />
                                  Delete Video
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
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
                    const totalVideoBytes = rec.screenSize + rec.webcamSize;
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
                          <div className="flex items-center gap-1.5 shrink-0">
                            {rec.score !== undefined && (
                              <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200">
                                {formatScoreText(rec.score, rec.maxPoints)}
                              </span>
                            )}
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                hasExceeded
                                  ? 'bg-rose-50 text-rose-700 border-rose-300'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-300'
                              }`}
                            >
                              {count}/{limit} flags
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-600 truncate">
                            {rec.assignmentTitle || rec.assignmentId}
                          </span>
                          <span
                            className={`text-[10px] font-semibold shrink-0 ${
                              hasExceeded ? 'text-rose-600' : hasAny ? 'text-emerald-700' : 'text-emerald-600'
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
                          <span>
                            {totalVideoBytes > 0 ? formatBytes(totalVideoBytes) : 'Video deleted (0 MB)'}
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
                          {activeSession.score !== undefined ? ` • Score: ${formatScoreText(activeSession.score, activeSession.maxPoints)}` : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {viewer?.canDelete && (activeSession.screenFile || activeSession.webcamFile) && (
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                mode: 'session',
                                sessionId: activeSession.sessionId,
                                kind: 'all',
                                title: `Delete Session Videos for ${activeSession.learnerName}`,
                                description: `Delete screen & webcam recording files (${formatBytes(activeSession.screenSize + activeSession.webcamSize)}) from the server for this submission.`,
                                bytesToFree: activeSession.screenSize + activeSession.webcamSize,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 cursor-pointer"
                          >
                            <Trash2 size={12} />
                            Delete Videos
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            screenVideoRef.current?.play().catch(() => {});
                            webcamVideoRef.current?.play().catch(() => {});
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                        >
                          <Play size={12} />
                          Play Both
                        </button>
                        <span className="text-xs text-slate-500">Speed:</span>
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
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-slate-500">
                            {formatBytes(activeSession.screenSize)}
                          </span>
                          {viewer?.canDelete && activeSession.screenFile && (
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  mode: 'file',
                                  sessionId: activeSession.sessionId,
                                  kind: 'screen',
                                  title: 'Delete Exam Screen Recording',
                                  description: `Delete screen recording file (${formatBytes(activeSession.screenSize)}) for ${activeSession.learnerName} from the server.`,
                                  bytesToFree: activeSession.screenSize,
                                })
                              }
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 cursor-pointer"
                              title="Delete screen video from server"
                            >
                              <Trash2 size={11} />
                              Delete
                            </button>
                          )}
                        </div>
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
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-slate-500">
                            {formatBytes(activeSession.webcamSize)}
                          </span>
                          {viewer?.canDelete && activeSession.webcamFile && (
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  mode: 'file',
                                  sessionId: activeSession.sessionId,
                                  kind: 'webcam',
                                  title: 'Delete Webcam Recording',
                                  description: `Delete webcam recording file (${formatBytes(activeSession.webcamSize)}) for ${activeSession.learnerName} from the server.`,
                                  bytesToFree: activeSession.webcamSize,
                                })
                              }
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 cursor-pointer"
                              title="Delete webcam video from server"
                            >
                              <Trash2 size={11} />
                              Delete
                            </button>
                          )}
                        </div>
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
        )}
      </div>

      {/* Delete Confirmation Modal (Master Admin Only) */}
      {viewer?.canDelete && deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          onClick={() => !isDeleting && setDeleteTarget(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-rose-50/70">
              <div className="flex items-center gap-2 text-rose-800">
                <Trash2 size={16} className="text-rose-600" />
                <h3 className="text-sm font-bold">{deleteTarget.title}</h3>
              </div>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Cancel deletion"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-700">
              <p>{deleteTarget.description}</p>
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium">
                Safe cleanup: Student scores, code submissions, and violation logs are kept intact — only the video files on server disk ({formatBytes(deleteTarget.bytesToFree)}) will be removed.
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
                className="border-slate-300 bg-white text-slate-700 hover:bg-slate-100 text-xs cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isDeleting}
                onClick={confirmDelete}
                className="bg-rose-600 hover:bg-rose-700 text-white text-xs gap-1.5 cursor-pointer"
              >
                <Trash2 size={12} />
                {isDeleting ? 'Deleting...' : 'Delete Videos'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Master Admin College & Client Access Manager */}
      {viewer?.canManageClients && (
        <ProctorClientsModal
          isOpen={isClientsModalOpen}
          onClose={() => setIsClientsModalOpen(false)}
          onFilterByClient={(cid) => setScopeClientId(cid)}
          onClientsChanged={() => fetchRecordings()}
        />
      )}
    </div>
  );
}
