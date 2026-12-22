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
  Users,
  HardDrive,
  Award,
  X,
  Building2,
  Shield,
  BookOpen,
  History,
  Menu,
  Code2,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import ProctorClientsModal from '@/components/ProctorClientsModal';
import PortalSelectDropdown, { PortalDropdownOption } from '@/components/PortalSelectDropdown';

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
type AdminModalTab = 'CLIENTS' | 'ADMINS' | 'COURSES' | 'AUDIT';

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
  const [clientsModalTab, setClientsModalTab] = useState<AdminModalTab>('CLIENTS');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [scopeSectionOpen, setScopeSectionOpen] = useState(true);
  const [assessmentsSectionOpen, setAssessmentsSectionOpen] = useState(true);
  const [adminSectionOpen, setAdminSectionOpen] = useState(true);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string>('');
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
        prev && asgList.some((a) => a.assignmentId === prev)
          ? prev
          : asgList[0]?.assignmentId || ''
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

  const openAdminModal = (tab: AdminModalTab) => {
    setClientsModalTab(tab);
    setIsClientsModalOpen(true);
    setIsSidebarOpen(false);
  };

  const selectedAssessment =
    selectedAssignmentId
      ? assessments.find((a) => a.assignmentId === selectedAssignmentId) || assessments[0] || null
      : assessments[0] || null;

  const activeScoreAssessment = selectedAssessment;

  const assignmentScoped =
    selectedAssessment
      ? recordings.filter((r) => r.assignmentId === selectedAssessment.assignmentId)
      : recordings;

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

  const filteredAssessmentLearners = (activeScoreAssessment?.learners || []).filter((l) => {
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
      <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-7 shadow-sm space-y-5">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Lock size={20} />
            </div>
            <div>
              <h1 className="text-[18px] font-semibold text-slate-900 tracking-tight">
                {needsInitialSetup ? 'Set Up Master Proctor Admin' : 'University Proctor Portal'}
              </h1>
              <p className="text-[13px] text-slate-500 mt-0.5">
                {needsInitialSetup
                  ? 'Create your database-backed Master Admin credentials below.'
                  : 'Sign in to review exam recordings & violations'}
              </p>
            </div>
          </div>

          {loginError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-lg p-3 text-[13px] flex items-center gap-2">
              <AlertTriangle size={15} className="shrink-0" />
              <span>{loginError}</span>
            </div>
          )}

          {needsInitialSetup ? (
            <form onSubmit={handleInitialSetup} className="space-y-4">
              <div>
                <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Admin Display Name</label>
                <input
                  type="text"
                  required
                  value={setupName}
                  onChange={(e) => setSetupName(e.target.value)}
                  placeholder="e.g., Master Admin"
                  className="w-full px-3 py-2 text-[13px] bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                />
              </div>

              <div>
                <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Master Username</label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g., proctor_admin"
                  className="w-full px-3 py-2 text-[13px] font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                />
              </div>

              <div>
                <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Password (min 8 chars)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Use letters + numbers or symbols"
                  className="w-full px-3 py-2 text-[13px] bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                />
              </div>

              <div>
                <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Confirm Password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full px-3 py-2 text-[13px] bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                />
              </div>

              <Button
                type="submit"
                disabled={isLoggingIn}
                className="w-full bg-slate-900 hover:bg-slate-800 text-white font-semibold py-2.5 text-[14px] rounded-lg cursor-pointer"
              >
                {isLoggingIn ? 'Creating Admin...' : 'Save Master Admin & Sign In'}
              </Button>
              <button
                type="button"
                onClick={() => {
                  setNeedsInitialSetup(false);
                  setLoginError('');
                }}
                className="w-full text-center text-[12px] font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Already have a college or existing login? Switch to Sign In
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Username</label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter proctor admin or college username"
                  className="w-full px-3 py-2 text-[13px] bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                />
              </div>

              <div>
                <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Password</label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full px-3 py-2 text-[13px] bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                />
              </div>

              <Button
                type="submit"
                disabled={isLoggingIn}
                className="w-full bg-slate-900 hover:bg-slate-800 text-white font-semibold py-2.5 text-[14px] rounded-lg cursor-pointer"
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

  const scopeOptions: PortalDropdownOption[] = [
    {
      value: 'ALL',
      label: 'All Colleges & Demo',
      subtitle: 'Show all courses and recordings',
      group: 'Suggested',
    },
    {
      value: 'DEMO_ONLY',
      label: 'Demo / Private Courses Only',
      subtitle: 'Courses not assigned to a client',
      group: 'Suggested',
    },
    ...(viewer?.filterClients || []).map((fc) => ({
      value: fc.id,
      label: fc.organizationName,
      subtitle: `${fc.courseCount} course${fc.courseCount === 1 ? '' : 's'}${!fc.isActive ? ' • Suspended' : ''}`,
      group: 'Colleges & Clients',
      badge: `${fc.courseCount}`,
    })),
  ];

  const assessmentDropdownOptions: PortalDropdownOption[] = assessments.map((asg) => ({
    value: asg.assignmentId,
    label: asg.assignmentTitle,
    subtitle: `${asg.courseTitle ? `${asg.courseTitle} • ` : ''}${asg.learners.length} students`,
    badge: viewer?.canDelete ? formatBytes(asg.totalVideoBytes) : undefined,
    group: 'Assessments',
  }));

  const renderSidebarBody = () => (
    <div className="flex flex-col h-full bg-white text-slate-900">
      {/* Brand Header */}
      <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Video size={16} />
          </div>
          <div className="min-w-0">
            <div className="text-[14px] font-semibold text-slate-900 truncate leading-tight">
              Proctor Portal
            </div>
            <div className="text-[12px] text-slate-500 truncate leading-tight">
              {viewer?.username || 'Authenticated'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setIsSidebarOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          aria-label="Close sidebar"
        >
          <X size={16} />
        </button>
      </div>

      {/* Role Status Strip */}
      {viewer && (
        <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70">
          <div className="flex items-center gap-2 text-[12px] font-medium text-slate-700">
            {viewer.canManageClients ? (
              <Shield size={14} className="text-slate-700 shrink-0" />
            ) : (
              <Lock size={14} className="text-slate-600 shrink-0" />
            )}
            <span className="truncate">
              {viewer.canManageClients
                ? 'Master Admin • All Colleges'
                : `${viewer.organizationName} • Read-Only`}
            </span>
          </div>
        </div>
      )}

      {/* Scrollable Navigation Sections */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {/* 1. Client Scope Filter (Master Admin) OR Assigned Courses (Client) */}
        {viewer?.canManageClients ? (
          <div>
            <button
              type="button"
              onClick={() => setScopeSectionOpen((v) => !v)}
              className="w-full px-2 mb-2 flex items-center justify-between text-[13px] font-semibold text-slate-900 cursor-pointer"
            >
              <span>College Scope</span>
              {scopeSectionOpen ? (
                <ChevronDown size={15} className="text-slate-500" />
              ) : (
                <ChevronRight size={15} className="text-slate-500" />
              )}
            </button>
            {scopeSectionOpen && (
              <PortalSelectDropdown
                value={scopeClientId}
                options={scopeOptions}
                onChange={(val) => setScopeClientId(val)}
                placeholder="All Colleges & Demo"
                searchPlaceholder="Search college or scope..."
                ariaLabel="Filter by college or course scope"
              />
            )}
          </div>
        ) : (
          viewer?.assignedCourses && (
            <div>
              <button
                type="button"
                onClick={() => setScopeSectionOpen((v) => !v)}
                className="w-full px-2 mb-2 flex items-center justify-between text-[13px] font-semibold text-slate-900 cursor-pointer"
              >
                <span>Authorized Courses</span>
                {scopeSectionOpen ? (
                  <ChevronDown size={15} className="text-slate-500" />
                ) : (
                  <ChevronRight size={15} className="text-slate-500" />
                )}
              </button>
              {scopeSectionOpen && (
                <div className="space-y-1.5 px-1">
                  {viewer.assignedCourses.length === 0 ? (
                    <p className="text-[12px] text-rose-600 px-1">No courses assigned yet.</p>
                  ) : (
                    viewer.assignedCourses.map((c) => (
                      <div
                        key={c.id}
                        className="px-3 py-2 rounded-lg bg-slate-100 border border-slate-200 text-[12px] font-medium text-slate-800 flex items-center gap-2"
                      >
                        <BookOpen size={14} className="shrink-0 text-slate-600" />
                        <span className="truncate">{c.title}</span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )
        )}

        {/* 2. Assessments Navigation List */}
        <div>
          <button
            type="button"
            onClick={() => setAssessmentsSectionOpen((v) => !v)}
            className="w-full px-2 mb-2 flex items-center justify-between text-[13px] font-semibold text-slate-900 cursor-pointer"
          >
            <span>Assessments ({assessments.length})</span>
            {assessmentsSectionOpen ? (
              <ChevronDown size={15} className="text-slate-500" />
            ) : (
              <ChevronRight size={15} className="text-slate-500" />
            )}
          </button>
          {assessmentsSectionOpen && (
            <div className="space-y-1">
              {assessments.length === 0 ? (
                <p className="px-3 py-2 text-[12px] text-slate-500">
                  No assessments available under current scope.
                </p>
              ) : (
                assessments.map((asg) => {
                  const isSelected = selectedAssessment?.assignmentId === asg.assignmentId;
                  return (
                    <button
                      key={asg.assignmentId}
                      type="button"
                      onClick={() => {
                        setSelectedAssignmentId(asg.assignmentId);
                        setIsSidebarOpen(false);
                      }}
                      className={`w-full text-left px-3 py-2.5 rounded-lg transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-slate-100 text-slate-900 font-semibold'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] flex items-center gap-2 truncate">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              asg.videoFilesCount > 0 ? 'bg-amber-500' : 'bg-slate-300'
                            }`}
                          />
                          <span className="truncate">{asg.assignmentTitle}</span>
                        </span>
                        {viewer?.canDelete && (
                          <span
                            className={`text-[12px] font-medium px-2 py-0.5 rounded-md shrink-0 ${
                              asg.videoFilesCount > 0
                                ? 'bg-slate-100 text-slate-800'
                                : 'text-slate-400'
                            }`}
                          >
                            {formatBytes(asg.totalVideoBytes)}
                          </span>
                        )}
                      </div>
                      <div className="text-[12px] font-normal text-slate-500 truncate mt-0.5 pl-4">
                        {asg.courseTitle ? `${asg.courseTitle} • ` : ''}
                        {asg.attemptedCount} wrote
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* 3. Master Admin Management Links */}
        {viewer?.canManageClients && (
          <div>
            <button
              type="button"
              onClick={() => setAdminSectionOpen((v) => !v)}
              className="w-full px-2 mb-2 flex items-center justify-between text-[13px] font-semibold text-slate-900 cursor-pointer"
            >
              <span>Administration</span>
              {adminSectionOpen ? (
                <ChevronDown size={15} className="text-slate-500" />
              ) : (
                <ChevronRight size={15} className="text-slate-500" />
              )}
            </button>
            {adminSectionOpen && (
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => openAdminModal('CLIENTS')}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Building2 size={15} className="text-slate-500" />
                    Colleges &amp; Logins
                  </span>
                  <span className="px-2 py-0.5 rounded-md text-[12px] font-semibold bg-slate-100 text-slate-700">
                    {viewer.filterClients?.length || 0}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => openAdminModal('ADMINS')}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[13px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <Shield size={15} className="text-slate-500" />
                  Proctor Admins
                </button>
                <button
                  type="button"
                  onClick={() => openAdminModal('COURSES')}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[13px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <BookOpen size={15} className="text-slate-500" />
                  Course Privacy Map
                </button>
                <button
                  type="button"
                  onClick={() => openAdminModal('AUDIT')}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[13px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <History size={15} className="text-slate-500" />
                  Security Audit Log
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Storage (Master Admin Only) & Sign Out */}
      <div className="p-3.5 border-t border-slate-200 space-y-2.5 bg-slate-50/70">
        {viewer?.canDelete && (
          <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
            <div className="flex items-center justify-between text-[13px] text-slate-700">
              <span className="flex items-center gap-1.5 font-medium">
                <HardDrive size={14} className="text-slate-500" />
                Server Storage
              </span>
              <span className="font-mono font-semibold text-slate-900">
                {formatBytes(storageStats.totalBytes)}
              </span>
            </div>
            <div className="text-[12px] text-slate-500">
              {storageStats.totalFiles} video file{storageStats.totalFiles === 1 ? '' : 's'} on disk
            </div>
            {storageStats.totalFiles > 0 && (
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
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-medium text-[12px] cursor-pointer transition-colors"
              >
                <Trash2 size={13} />
                Clear All Server Videos
              </button>
            )}
          </div>
        )}

        <Button
          onClick={handleLogout}
          variant="outline"
          size="sm"
          className="w-full border-slate-200 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-900 text-[13px] font-medium gap-2 h-9 cursor-pointer"
        >
          <LogOut size={14} />
          Sign Out
        </Button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex">
      {/* Desktop Sticky Sidebar */}
      <aside className="hidden lg:flex lg:w-72 lg:flex-col lg:sticky lg:top-0 lg:h-screen border-r border-slate-200 bg-white shrink-0">
        {renderSidebarBody()}
      </aside>

      {/* Mobile Slide-Over Sidebar */}
      {isSidebarOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-slate-900/40 backdrop-blur-xs"
          onClick={() => setIsSidebarOpen(false)}
        >
          <aside
            className="w-72 max-w-[85vw] h-full bg-white border-r border-slate-200 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarBody()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Minimalist Underline Navigation Bar */}
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
          <div className="h-14 px-4 sm:px-6 border-b border-slate-200/80 flex items-center justify-between gap-4">
            <div className="flex items-center gap-6 h-full min-w-0">
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                className="lg:hidden p-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                aria-label="Open navigation menu"
              >
                <Menu size={16} />
              </button>

              <nav className="flex items-center gap-6 h-full" aria-label="Workspace views">
                <button
                  type="button"
                  onClick={() => setAssessmentTab('REVIEW')}
                  className={`h-full inline-flex items-center gap-2 text-[14px] border-b-2 transition-colors cursor-pointer ${
                    assessmentTab === 'REVIEW'
                      ? 'border-slate-900 text-slate-900 font-semibold'
                      : 'border-transparent text-slate-500 hover:text-slate-900 font-medium'
                  }`}
                >
                  <span>Recordings &amp; Review</span>
                  <span className="px-2 py-0.5 rounded-full text-[12px] font-medium bg-slate-100 text-slate-700">
                    {filtered.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (!selectedAssignmentId && assessments.length > 0) {
                      setSelectedAssignmentId(assessments[0].assignmentId);
                    }
                    setAssessmentTab('SCORES');
                  }}
                  className={`h-full inline-flex items-center gap-2 text-[14px] border-b-2 transition-colors cursor-pointer ${
                    assessmentTab === 'SCORES'
                      ? 'border-slate-900 text-slate-900 font-semibold'
                      : 'border-transparent text-slate-500 hover:text-slate-900 font-medium'
                  }`}
                >
                  <span>Students &amp; Scores</span>
                  <span className="px-2 py-0.5 rounded-full text-[12px] font-medium bg-slate-100 text-slate-700">
                    {activeScoreAssessment?.learners.length || 0}
                  </span>
                </button>
              </nav>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                onClick={() => fetchRecordings()}
                variant="outline"
                size="sm"
                className="border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-[13px] font-medium h-9 px-3 gap-1.5 cursor-pointer"
              >
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                <span className="hidden sm:inline">Refresh</span>
              </Button>

              {viewer?.canManageClients && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => openAdminModal('CLIENTS')}
                  className="bg-slate-900 hover:bg-slate-800 text-white text-[13px] font-medium h-9 px-3.5 gap-1.5 rounded-lg cursor-pointer"
                >
                  <Building2 size={14} />
                  <span className="hidden sm:inline">Manage Colleges</span>
                </Button>
              )}
            </div>
          </div>

          {/* Sub-Header Assessment Title & Search Row */}
          <div className="px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-white">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    selectedAssessment
                      ? selectedAssessment.videoFilesCount > 0
                        ? 'bg-amber-500'
                        : 'bg-slate-400'
                      : 'bg-emerald-500'
                  }`}
                />
                <h1 className="text-[16px] sm:text-[17px] font-semibold text-slate-900 truncate tracking-tight">
                  {assessmentTab === 'SCORES'
                    ? `${activeScoreAssessment?.assignmentTitle || 'Assessments'} — Students & Scores`
                    : selectedAssessment
                    ? selectedAssessment.assignmentTitle
                    : 'Assessments — Recordings & Review'}
                </h1>
                {selectedAssessment?.courseTitle && (
                  <span className="px-2.5 py-0.5 rounded-md text-[12px] font-medium bg-slate-100 text-slate-700 border border-slate-200">
                    {selectedAssessment.courseTitle}
                  </span>
                )}
              </div>
              <p className="text-[13px] text-slate-500 truncate mt-0.5 pl-5">
                {viewer?.canManageClients
                  ? 'Select an assessment or student from the sidebar to review videos, violation logs, and client access.'
                  : 'Review recorded exam sessions, timestamps, and violation counts for your assigned courses.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search student, email, assessment..."
                  className="pl-9 pr-3 py-2 text-[13px] bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400 w-60 sm:w-64"
                />
              </div>

              {viewer?.canDelete && selectedAssessment && selectedAssessment.videoFilesCount > 0 && (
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
                  className="border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-[13px] font-medium h-9 px-3 gap-1.5 cursor-pointer"
                >
                  <Trash2 size={14} />
                  Delete Videos ({formatBytes(selectedAssessment.totalVideoBytes)})
                </Button>
              )}
            </div>
          </div>
        </header>

        {/* Dashboard Canvas */}
        <main className="p-4 sm:p-6 space-y-5 max-w-[1440px] w-full mx-auto">
          {/* Status / Error Banners */}
          {statusNotice && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-[13px] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                <span>{statusNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setStatusNotice('')}
                className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
                aria-label="Dismiss message"
              >
                <X size={15} />
              </button>
            </div>
          )}

          {error && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-xl p-4 text-[13px] flex items-center gap-2">
              <AlertTriangle size={16} />
              <span>{error}</span>
            </div>
          )}

          {/* VIEW A: Students & Scores Roster */}
          {assessmentTab === 'SCORES' ? (
            <div className="bg-white border border-slate-200 rounded-xl overflow-visible">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white rounded-t-xl">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2">
                    <Award size={17} className="text-slate-700" />
                    <h2 className="text-[15px] font-semibold text-slate-900">
                      Student Scores &amp; Video Status
                    </h2>
                  </div>
                  {assessments.length > 0 && (
                    <PortalSelectDropdown
                      value={activeScoreAssessment?.assignmentId || ''}
                      options={assessmentDropdownOptions}
                      onChange={(val) => setSelectedAssignmentId(val)}
                      placeholder="Select assessment"
                      searchPlaceholder="Search assessment..."
                      ariaLabel="Select assessment to inspect scores"
                      className="w-72"
                    />
                  )}
                </div>
                <span className="text-[13px] text-slate-500">
                  Showing {filteredAssessmentLearners.length} student{filteredAssessmentLearners.length === 1 ? '' : 's'}
                </span>
              </div>

              {!activeScoreAssessment ? (
                <div className="p-10 text-center text-[13px] text-slate-500">
                  No assessment submissions available under the current scope.
                </div>
              ) : filteredAssessmentLearners.length === 0 ? (
                <div className="p-10 text-center text-[13px] text-slate-500">
                  No students have attempted this assessment yet (or none match your search).
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[13px]">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-500">
                        <th className="py-3 px-5">Student</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Score</th>
                        <th className="py-3 px-4">Violation Flags</th>
                        <th className="py-3 px-4">Recording</th>
                        <th className="py-3 px-5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredAssessmentLearners.map((row) => {
                        const matchedRec = row.sessionId
                          ? recordings.find((r) => r.sessionId === row.sessionId)
                          : undefined;
                        return (
                          <tr key={`${activeScoreAssessment.assignmentId}_${row.learnerId}`} className="hover:bg-slate-50/80">
                            <td className="py-3.5 px-5">
                              <div className="font-medium text-slate-900">{row.learnerName}</div>
                              <div className="text-[12px] text-slate-500">
                                {row.learnerEmail || row.learnerId}
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <span
                                className={`inline-flex px-2.5 py-0.5 rounded-md text-[12px] font-medium border ${
                                  ['SUBMITTED', 'REVIEWED', 'EXPORTED'].includes(row.status)
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-slate-100 text-slate-700 border-slate-200'
                                }`}
                              >
                                {row.status}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 font-mono font-semibold text-slate-900">
                              {formatScoreText(row.score, row.maxPoints)}
                            </td>
                            <td className="py-3.5 px-4">
                              <span
                                className={`inline-flex px-2.5 py-0.5 rounded-md text-[12px] font-semibold border ${
                                  row.hasExceeded
                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                }`}
                              >
                                {row.violationsCount}/{row.violationLimit} flags
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-slate-600">
                              {row.videoBytes > 0 || row.hasScreenVideo || row.hasWebcamVideo ? (
                                <span className="font-medium text-slate-800">
                                  {viewer?.canDelete ? `${formatBytes(row.videoBytes)} (` : ''}
                                  {[row.hasScreenVideo && 'Screen', row.hasWebcamVideo && 'Webcam'].filter(Boolean).join(' + ') || 'Available'}
                                  {viewer?.canDelete ? ')' : ''}
                                </span>
                              ) : (
                                <span className="text-slate-400">No video recorded</span>
                              )}
                            </td>
                            <td className="py-3.5 px-5 text-right">
                              <div className="inline-flex items-center gap-2">
                                {matchedRec && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelected(matchedRec);
                                      setAssessmentTab('REVIEW');
                                    }}
                                    className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-medium text-[12px] cursor-pointer"
                                  >
                                    Inspect Video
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
                                        description: `Remove screen & webcam recording files for ${row.learnerName} in "${activeScoreAssessment.assignmentTitle}" (${formatBytes(row.videoBytes)}).`,
                                        bytesToFree: row.videoBytes,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 font-medium text-[12px] cursor-pointer"
                                  >
                                    <Trash2 size={13} />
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
            /* VIEW B: Session Queue + Video Inspector */
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              {/* Session Queue Column */}
              <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col max-h-[780px]">
                <div className="px-4 py-3.5 border-b border-slate-200 space-y-3 bg-white">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-[14px] font-semibold text-slate-900">
                      <Users size={15} className="text-slate-600" />
                      Recorded Sessions ({filtered.length})
                    </span>
                  </div>

                  {/* Violation Status Filter Chips */}
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setViolationFilter('ALL')}
                      className={`px-2.5 py-1 rounded-lg text-[12px] font-medium border cursor-pointer transition-colors ${
                        violationFilter === 'ALL'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      All ({searchMatches.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setViolationFilter('EXCEEDED')}
                      className={`px-2.5 py-1 rounded-lg text-[12px] font-medium border cursor-pointer transition-colors ${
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
                      className={`px-2.5 py-1 rounded-lg text-[12px] font-medium border cursor-pointer transition-colors ${
                        violationFilter === 'ANY_FLAGS'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Any Flags ({anyFlagCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setViolationFilter('CLEAN')}
                      className={`px-2.5 py-1 rounded-lg text-[12px] font-medium border cursor-pointer transition-colors ${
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
                    <div className="p-8 text-center text-[13px] text-slate-500">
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
                          className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-slate-100/90 border-l-[3px] border-l-slate-900'
                              : 'hover:bg-slate-50 border-l-[3px] border-l-transparent'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="font-semibold text-[13px] text-slate-900 flex items-center gap-1.5 truncate">
                              <User size={14} className="text-slate-500 shrink-0" />
                              {rec.learnerName}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {rec.score !== undefined && (
                                <span className="text-[12px] font-mono font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 border border-slate-200">
                                  {formatScoreText(rec.score, rec.maxPoints)}
                                </span>
                              )}
                              <span
                                className={`text-[12px] font-semibold px-2 py-0.5 rounded-md border ${
                                  hasExceeded
                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                }`}
                              >
                                {count}/{limit} flags
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[12px] text-slate-600 truncate">
                              {rec.assignmentTitle || rec.assignmentId}
                            </span>
                            <span
                              className={`text-[12px] font-medium shrink-0 ${
                                hasExceeded ? 'text-rose-600' : 'text-emerald-700'
                              }`}
                            >
                              {hasExceeded ? 'Violated Limit' : hasAny ? 'Within Limit' : 'No Violations'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[12px] text-slate-500 mt-1.5">
                            <span className="flex items-center gap-1">
                              <Clock size={12} />
                              {new Date(rec.updatedAt).toLocaleString()}
                            </span>
                            {viewer?.canDelete && (
                              <span>
                                {totalVideoBytes > 0 ? formatBytes(totalVideoBytes) : 'Video deleted'}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Video Players & Violation Timeline Column */}
              <div className="xl:col-span-8 space-y-4">
                {activeSession && selectedSummary ? (
                  <>
                    {/* Player Controls & Student Header */}
                    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h2 className="text-[15px] font-semibold text-slate-900">
                            {activeSession.learnerName}
                            {activeSession.learnerEmail ? ` (${activeSession.learnerEmail})` : ''} —{' '}
                            {activeSession.assignmentTitle || activeSession.assignmentId}
                          </h2>
                          <p className="text-[13px] text-slate-500 mt-0.5">
                            {activeSession.courseTitle ? `${activeSession.courseTitle} • ` : ''}
                            Started: {new Date(activeSession.startTime).toLocaleString()}
                            {activeSession.submissionStatus ? ` • Status: ${activeSession.submissionStatus}` : ''}
                            {activeSession.score !== undefined
                              ? ` • Score: ${formatScoreText(activeSession.score, activeSession.maxPoints)}`
                              : ''}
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
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 cursor-pointer"
                            >
                              <Trash2 size={14} />
                              Delete Videos
                            </button>
                          )}
                        </div>
                      </div>

                      {/* At-a-Glance Violation Banner */}
                      <div
                        className={`rounded-lg border p-3.5 flex flex-wrap items-center justify-between gap-2 text-[13px] ${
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
                                className={`px-2.5 py-0.5 rounded-md text-[12px] font-medium border ${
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
                      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                        <div className="flex items-center justify-between text-[13px] font-semibold text-slate-800">
                          <span className="flex items-center gap-2">
                            <Monitor size={15} className="text-slate-600" />
                            Exam Screen Recording
                          </span>
                          {viewer?.canDelete && (
                            <div className="flex items-center gap-2.5">
                              <span className="text-[12px] font-medium text-slate-500">
                                {formatBytes(activeSession.screenSize)}
                              </span>
                              {activeSession.screenFile && (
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
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[12px] font-medium text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 cursor-pointer"
                                  title="Delete screen video from server"
                                >
                                  <Trash2 size={12} />
                                  Delete
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                        {activeSession.screenFile ? (
                          <div className="relative">
                            <video
                              key={activeSession.screenFile}
                              ref={screenVideoRef}
                              controls
                              preload="auto"
                              playsInline
                              onLoadedMetadata={(e) => {
                                e.currentTarget.playbackRate = playbackRate;
                              }}
                              className="w-full rounded-lg bg-black aspect-video"
                              src={`/compiler/api/proctoring/recording/${activeSession.screenFile}`}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const speeds = [1, 1.5, 2, 4];
                                const next = speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length];
                                applySpeed(next);
                              }}
                              className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-md bg-slate-900/75 hover:bg-slate-900/95 text-white text-[12px] font-semibold backdrop-blur-xs border border-white/15 cursor-pointer"
                              title="Change playback speed"
                            >
                              {playbackRate}x
                            </button>
                          </div>
                        ) : (
                          <div className="aspect-video rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center text-[13px] text-slate-500">
                            No screen recording available
                          </div>
                        )}
                      </div>

                      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                        <div className="flex items-center justify-between text-[13px] font-semibold text-slate-800">
                          <span className="flex items-center gap-2">
                            <Camera size={15} className="text-slate-600" />
                            Webcam Recording
                          </span>
                          {viewer?.canDelete && (
                            <div className="flex items-center gap-2.5">
                              <span className="text-[12px] font-medium text-slate-500">
                                {formatBytes(activeSession.webcamSize)}
                              </span>
                              {activeSession.webcamFile && (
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
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[12px] font-medium text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 cursor-pointer"
                                  title="Delete webcam video from server"
                                >
                                  <Trash2 size={12} />
                                  Delete
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                        {activeSession.webcamFile ? (
                          <div className="relative">
                            <video
                              key={activeSession.webcamFile}
                              ref={webcamVideoRef}
                              controls
                              preload="auto"
                              playsInline
                              onLoadedMetadata={(e) => {
                                e.currentTarget.playbackRate = playbackRate;
                              }}
                              className="w-full rounded-lg bg-black aspect-video"
                              src={`/compiler/api/proctoring/recording/${activeSession.webcamFile}`}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const speeds = [1, 1.5, 2, 4];
                                const next = speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length];
                                applySpeed(next);
                              }}
                              className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-md bg-slate-900/75 hover:bg-slate-900/95 text-white text-[12px] font-semibold backdrop-blur-xs border border-white/15 cursor-pointer"
                              title="Change playback speed"
                            >
                              {playbackRate}x
                            </button>
                          </div>
                        ) : (
                          <div className="aspect-video rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center text-[13px] text-slate-500">
                            No webcam recording available
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Violation Timeline */}
                    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-[14px] font-semibold text-slate-900">
                          <ShieldAlert
                            size={16}
                            className={selectedSummary.hasExceeded ? 'text-rose-600' : 'text-emerald-600'}
                          />
                          Cheating &amp; Violation Timeline ({selectedSummary.count} / {selectedSummary.limit})
                        </div>
                        <span
                          className={`text-[12px] font-semibold px-2.5 py-0.5 rounded-md border ${
                            selectedSummary.hasExceeded
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          {selectedSummary.hasExceeded ? 'Limit Exceeded' : 'Within Limit'}
                        </span>
                      </div>

                      {activeSession.violations.length === 0 ? (
                        <p className="text-[13px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5">
                          No violations flagged during this session.
                        </p>
                      ) : (
                        <div className="space-y-2 max-h-60 overflow-y-auto">
                          {activeSession.violations.map((v, i) => {
                            const offsetSec = formatOffsetSeconds(activeSession.startTime, v.timestamp);
                            return (
                              <button
                                key={i}
                                type="button"
                                onClick={() => jumpToSeconds(offsetSec)}
                                className="w-full flex items-center justify-between p-3 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-left transition-colors cursor-pointer"
                              >
                                <div className="flex items-center gap-3">
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-900 text-white font-mono text-[12px] font-semibold">
                                    <Play size={11} />
                                    {formatMMSS(offsetSec)}
                                  </span>
                                  <div>
                                    <div className="text-[13px] font-semibold text-rose-700">
                                      {v.type}
                                    </div>
                                    {v.details && (
                                      <div className="text-[12px] text-slate-600">{v.details}</div>
                                    )}
                                  </div>
                                </div>
                                <span className="text-[12px] font-medium text-slate-500">Click to jump</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Soft AI Attention & Distraction Flags */}
                    {activeSession.attentionFlags && activeSession.attentionFlags.length > 0 && (
                      <div className="bg-white border border-amber-200 rounded-xl p-5 space-y-3">
                        <div className="flex items-center gap-2 text-[14px] font-semibold text-amber-900">
                          <AlertTriangle size={16} className="text-amber-600" />
                          AI Attention &amp; Gaze Flags ({activeSession.attentionFlags.length})
                          <span className="text-[12px] font-normal text-slate-500">
                            (Soft review notes — not counted as exam violations)
                          </span>
                        </div>

                        <div className="space-y-2 max-h-52 overflow-y-auto">
                          {activeSession.attentionFlags.map((flag, i) => {
                            const offsetSec = formatOffsetSeconds(activeSession.startTime, flag.timestamp);
                            return (
                              <button
                                key={i}
                                type="button"
                                onClick={() => jumpToSeconds(offsetSec)}
                                className="w-full flex items-center justify-between p-3 rounded-lg bg-amber-50/40 hover:bg-amber-50 border border-amber-200 text-left transition-colors cursor-pointer"
                              >
                                <div className="flex items-center gap-3">
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-100 text-amber-900 font-mono text-[12px] font-semibold">
                                    <Play size={11} />
                                    {formatMMSS(offsetSec)}
                                  </span>
                                  <div>
                                    <div className="text-[13px] font-semibold text-amber-900">
                                      {flag.type}
                                    </div>
                                    {flag.details && (
                                      <div className="text-[12px] text-slate-600">{flag.details}</div>
                                    )}
                                  </div>
                                </div>
                                <span className="text-[12px] font-medium text-slate-500">Click to jump</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Submitted Code Snapshot */}
                    {activeSession.submittedCode && (
                      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
                        <div className="flex items-center gap-2 text-[14px] font-semibold text-slate-900">
                          <Code2 size={16} className="text-slate-600" />
                          Submitted Code
                        </div>
                        <pre className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-[13px] font-mono text-slate-800 overflow-x-auto max-h-64 whitespace-pre-wrap">
                          {activeSession.submittedCode}
                        </pre>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-slate-500 text-[14px]">
                    Select a recorded session on the left to review video &amp; violations.
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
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
            className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-rose-50/60">
              <div className="flex items-center gap-2 text-rose-800">
                <Trash2 size={16} className="text-rose-600" />
                <h3 className="text-[15px] font-semibold">{deleteTarget.title}</h3>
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

            <div className="p-5 space-y-3 text-[13px] text-slate-700">
              <p>{deleteTarget.description}</p>
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium">
                Safe cleanup: Student scores, code submissions, and violation logs are kept intact — only the video files on server disk ({formatBytes(deleteTarget.bytesToFree)}) will be removed.
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
                className="border-slate-200 bg-white text-slate-700 hover:bg-slate-100 text-[13px] cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isDeleting}
                onClick={confirmDelete}
                className="bg-rose-600 hover:bg-rose-700 text-white text-[13px] gap-1.5 cursor-pointer"
              >
                <Trash2 size={13} />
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
          initialTab={clientsModalTab}
          onClose={() => setIsClientsModalOpen(false)}
          onFilterByClient={(cid) => setScopeClientId(cid)}
          onClientsChanged={() => fetchRecordings()}
        />
      )}
    </div>
  );
}
