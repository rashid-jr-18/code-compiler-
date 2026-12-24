'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Assignment,
  AssignmentLearner,
  AuthoritativeSubmission,
  ProctoringSession,
  PROCTORING_LIFECYCLE_EVENTS,
  PROCTORING_SOFT_ATTENTION_EVENTS,
} from '@/types';
import { getEffectiveDueDateInfo, getAttemptSummary } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { 
  CheckCircle2, 
  XCircle, 
  Clock, 
  Send, 
  Eye, 
  RotateCw, 
  Award, 
  Download,
  ExternalLink,
  Code2,
  FileCheck,
  AlertCircle,
  RotateCcw,
  Users,
  Camera,
  ShieldAlert,
  AlertTriangle,
  Image as ImageIcon,
  Folder,
  CalendarClock,
  Calendar,
  Search,
  X
} from 'lucide-react';
import toast from 'react-hot-toast';

function toDateTimeLocalInput(dateValue: Date | string): string {
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function getDefaultExtendedDateInput(globalDueDate: Date | string, existingExt?: string): string {
  if (existingExt) {
    const ext = new Date(existingExt);
    if (!Number.isNaN(ext.getTime())) return toDateTimeLocalInput(ext);
  }
  const parsedGlobal = new Date(globalDueDate).getTime();
  const baseMs = Math.max(Date.now(), Number.isNaN(parsedGlobal) ? 0 : parsedGlobal);
  const target = new Date(baseMs + 2 * 24 * 60 * 60 * 1000);
  target.setHours(23, 59, 0, 0);
  return toDateTimeLocalInput(target);
}

interface FacultyResultsProps {
  assignment: Assignment;
  onBack: () => void;
  isDirectLaunch?: boolean;
}

interface ResultItem extends AssignmentLearner {
  latestSubmission?: AuthoritativeSubmission | null;
  proctoringSession?: ProctoringSession | null;
}

export default function FacultyResults({ assignment, onBack, isDirectLaunch = false }: FacultyResultsProps) {
  const [results, setResults] = useState<ResultItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [inspectItem, setInspectItem] = useState<ResultItem | null>(null);
  const [inspectTab, setInspectTab] = useState<'code' | 'proctoring'>('code');
  const [snapshotFolder, setSnapshotFolder] = useState<'violations' | 'periodic' | 'attention'>('violations');
  const [selectedSnapshot, setSelectedSnapshot] = useState<string | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [lineItemUrl, setLineItemUrl] = useState<string | undefined>(assignment.lineItemUrl);
  const [assignmentDueDate, setAssignmentDueDate] = useState<Date | string>(assignment.dueDate);
  const [assignmentMaxAttempts, setAssignmentMaxAttempts] = useState<number>(assignment.maxAttempts ?? 1);
  const [isSyncingRoster, setIsSyncingRoster] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'NOT_SUBMITTED' | 'SUBMITTED' | 'EXTENDED'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [extendModalTargets, setExtendModalTargets] = useState<ResultItem[] | null>(null);
  const [extendDateInput, setExtendDateInput] = useState('');
  const [isUpdatingDueDate, setIsUpdatingDueDate] = useState(false);

  const handleSyncRoster = async () => {
    setIsSyncingRoster(true);
    const toastId = toast.loading('Syncing latest student roster from Brightspace LMS...');
    try {
      const res = await fetch(`/compiler/api/courses/${assignment.courseId}/sync-roster`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'FACULTY'
        }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to sync classlist');

      toast.success(`Classlist synced! ${data.count || 0} learners updated.`, { id: toastId });
      fetchResults();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Sync failed', { id: toastId });
    } finally {
      setIsSyncingRoster(false);
    }
  };

  const fetchResults = async () => {
    try {
      setIsLoading(true);
      const res = await fetch(`/compiler/api/assignments/${assignment.id}/results`, {
        cache: 'no-store',
        headers: { 'x-user-role': 'FACULTY' }
      });
      if (!res.ok) throw new Error('Failed to load assessment results');
      const data = await res.json();
      setResults(data.results || []);
      if (data.assignment?.lineItemUrl) {
        setLineItemUrl(data.assignment.lineItemUrl);
      }
      if (data.assignment?.dueDate) {
        setAssignmentDueDate(data.assignment.dueDate);
      }
      if (typeof data.assignment?.maxAttempts === 'number') {
        setAssignmentMaxAttempts(data.assignment.maxAttempts);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error fetching results');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchResults();
  }, [assignment.id]);

  const handleToggleReviewed = async (item: ResultItem) => {
    const newReviewed = !item.reviewed;
    try {
      const res = await fetch(`/compiler/api/assignments/${assignment.id}/results`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'FACULTY'
        },
        body: JSON.stringify({
          assignmentLearnerId: item.id,
          reviewed: newReviewed
        })
      });

      if (!res.ok) throw new Error('Failed to update review status');

      toast.success(newReviewed ? 'Result marked as Reviewed' : 'Result unmarked as Reviewed');
      setResults(prev =>
        prev.map(r => r.id === item.id ? { ...r, reviewed: newReviewed, status: newReviewed ? 'REVIEWED' : 'SUBMITTED' } : r)
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update review');
    }
  };

  const [isBulkExporting, setIsBulkExporting] = useState(false);

  const handleExportToGradebook = async (item: ResultItem) => {
    if (!item.reviewed) {
      toast.error('You must review and approve this submission before exporting to Brightspace Gradebook');
      return;
    }

    setExportingId(item.id);
    const toastId = toast.loading(`Exporting grade for ${item.learner?.name}...`);

    try {
      const res = await fetch('/compiler/api/d2l/grade-passback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'FACULTY'
        },
        body: JSON.stringify({
          assignmentLearnerId: item.id
        })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to export grade to Brightspace');
      }

      toast.success(`Exported ${item.score}/${assignment.maxPoints} to Brightspace!`, { id: toastId });
      // Optimistically update result immediately!
      setResults(prev => prev.map(r => r.id === item.id ? { ...r, exported: true, passbackStatus: 'SUCCESS', status: 'EXPORTED' } : r));
      fetchResults();

    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Export failed', { id: toastId });
    } finally {
      setExportingId(null);
    }
  };

  const handleExportAllReviewed = async () => {
    const unexportedReviewed = results.filter(r => r.reviewed && !r.exported);
    if (unexportedReviewed.length === 0) {
      toast('No unexported reviewed grades to export', { icon: 'ℹ️' });
      return;
    }

    setIsBulkExporting(true);
    const toastId = toast.loading(`Exporting ${unexportedReviewed.length} reviewed grades to Brightspace...`);

    try {
      const res = await fetch('/compiler/api/d2l/grade-passback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'FACULTY'
        },
        body: JSON.stringify({
          assignmentLearnerIds: unexportedReviewed.map(r => r.id)
        })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Bulk export failed');
      }

      toast.success(`Successfully exported ${unexportedReviewed.length} grades to Brightspace!`, { id: toastId });
      // Optimistically update all
      setResults(prev => prev.map(r => (r.reviewed && !r.exported) ? { ...r, exported: true, passbackStatus: 'SUCCESS', status: 'EXPORTED' } : r));
      fetchResults();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Bulk export failed', { id: toastId });
    } finally {
      setIsBulkExporting(false);
    }
  };

  const handleMarkAllReviewed = async () => {
    const unreviewed = results.filter(r => !r.reviewed && r.status !== 'ASSIGNED');
    if (unreviewed.length === 0) {
      toast('All submitted assessments are already reviewed.', { icon: 'ℹ️' });
      return;
    }

    const toastId = toast.loading(`Marking ${unreviewed.length} submissions as reviewed...`);
    try {
      const res = await fetch(`/compiler/api/assignments/${assignment.id}/results`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'FACULTY'
        },
        body: JSON.stringify({ action: 'REVIEW_ALL' })
      });

      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to mark all as reviewed');

      toast.success(`Marked ${data.count || unreviewed.length} submissions as reviewed!`, { id: toastId });
      setResults(prev => prev.map(r => r.status !== 'ASSIGNED' ? { ...r, reviewed: true, status: 'REVIEWED' } : r));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to mark reviewed', { id: toastId });
    }
  };

  const handleResetAttempt = async (item: ResultItem) => {
    const attemptInfo = getAttemptSummary({ maxAttempts: assignmentMaxAttempts }, item);
    if (
      !window.confirm(
        `Allow "${item.learner?.name}" to re-attempt this assessment?\n\nAttempts used so far: ${attemptInfo.attemptsUsed}/${attemptInfo.maxAttempts}.\nThis will reset their active lock & score so they can take it again.`
      )
    ) {
      return;
    }

    const toastId = toast.loading(`Resetting attempt for ${item.learner?.name}...`);
    try {
      const res = await fetch(`/compiler/api/assignments/${assignment.id}/results`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'FACULTY'
        },
        body: JSON.stringify({
          action: 'RESET_ATTEMPT',
          assignmentLearnerId: item.id,
          learnerId: item.learnerId
        })
      });

      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to reset attempt');

      toast.success(`Attempt reset for ${item.learner?.name}. They can now retake the assessment!`, { id: toastId });
      fetchResults();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to reset attempt', { id: toastId });
    }
  };

  const reviewedCount = results.filter(r => r.reviewed).length;
  const exportedCount = results.filter(r => r.exported).length;

  const isItemSubmitted = (r: ResultItem) =>
    r.status === 'SUBMITTED' || r.status === 'REVIEWED' || r.status === 'EXPORTED';

  const notSubmittedResults = results.filter(r => !isItemSubmitted(r));
  const submittedResults = results.filter(r => isItemSubmitted(r));
  const extendedResults = results.filter(r =>
    getEffectiveDueDateInfo(assignmentDueDate, r.extendedDueDate).isExtended
  );

  const filteredResults = results.filter(r => {
    if (statusFilter === 'NOT_SUBMITTED' && isItemSubmitted(r)) return false;
    if (statusFilter === 'SUBMITTED' && !isItemSubmitted(r)) return false;
    if (
      statusFilter === 'EXTENDED' &&
      !getEffectiveDueDateInfo(assignmentDueDate, r.extendedDueDate).isExtended
    ) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const name = (r.learner?.name || r.learnerId || '').toLowerCase();
      const email = (r.learner?.email || '').toLowerCase();
      if (!name.includes(q) && !email.includes(q)) return false;
    }
    return true;
  });

  const filteredIds = filteredResults.map(r => r.id);
  const allFilteredSelected =
    filteredIds.length > 0 && filteredIds.every(id => selectedIds.includes(id));

  const toggleSelectRow = (id: string) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds(prev => prev.filter(id => !filteredIds.includes(id)));
    } else {
      setSelectedIds(prev => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const openExtendModal = (targets: ResultItem[]) => {
    if (targets.length === 0) return;
    const singleExisting = targets.length === 1 ? targets[0].extendedDueDate : undefined;
    setExtendModalTargets(targets);
    setExtendDateInput(getDefaultExtendedDateInput(assignmentDueDate, singleExisting));
  };

  const applyQuickExtendPreset = (days: number) => {
    const parsedGlobal = new Date(assignmentDueDate).getTime();
    const baseMs = Math.max(Date.now(), Number.isNaN(parsedGlobal) ? 0 : parsedGlobal);
    const target = new Date(baseMs + days * 24 * 60 * 60 * 1000);
    target.setHours(23, 59, 0, 0);
    setExtendDateInput(toDateTimeLocalInput(target));
  };

  const handleSaveExtendedDueDate = async (clearExtension: boolean = false) => {
    if (!extendModalTargets || extendModalTargets.length === 0) return;

    let isoDate: string | undefined;
    if (!clearExtension) {
      if (!extendDateInput) {
        toast.error('Please pick a due date & time');
        return;
      }
      const chosen = new Date(extendDateInput);
      if (Number.isNaN(chosen.getTime())) {
        toast.error('Invalid date/time selected');
        return;
      }
      const globalMs = new Date(assignmentDueDate).getTime();
      if (!Number.isNaN(globalMs) && chosen.getTime() <= globalMs) {
        toast.error('Extended due date must be later than the assessment global due date');
        return;
      }
      isoDate = chosen.toISOString();
    }

    setIsUpdatingDueDate(true);
    const toastId = toast.loading(
      clearExtension
        ? `Removing due date extension for ${extendModalTargets.length} student(s)...`
        : `Extending due date for ${extendModalTargets.length} student(s)...`
    );

    try {
      const res = await fetch(`/compiler/api/assignments/${assignment.id}/results`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'FACULTY'
        },
        body: JSON.stringify({
          action: 'EXTEND_DUE_DATE',
          assignmentLearnerIds: extendModalTargets.map(t => t.id),
          extendedDueDate: isoDate,
          clearExtension
        })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to update student due date');
      }

      toast.success(data.message || 'Due date updated!', { id: toastId });
      setExtendModalTargets(null);
      setSelectedIds([]);
      fetchResults();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update due date', { id: toastId });
    } finally {
      setIsUpdatingDueDate(false);
    }
  };

  const globalDueDateObj = new Date(assignmentDueDate);
  const isGlobalPastDue = !Number.isNaN(globalDueDateObj.getTime()) && Date.now() > globalDueDateObj.getTime();

  return (
    <div className={`space-y-4 sm:space-y-6 ${isDirectLaunch ? 'w-full' : 'w-full max-w-7xl mx-auto'}`}>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          {!isDirectLaunch && (
            <button
              onClick={onBack}
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline mb-1"
            >
              ← Back to Assessments
            </button>
          )}
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            {assignment.title}
          </h2>
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Assessment Results & Gradebook Approval (Max: {assignment.maxPoints} pts)
            </p>
            <span
              className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                isGlobalPastDue
                  ? 'text-rose-700 bg-rose-50 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
                  : 'text-slate-700 bg-slate-100 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
              }`}
            >
              <Calendar size={11} />
              Due: {!Number.isNaN(globalDueDateObj.getTime()) ? globalDueDateObj.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'N/A'}
              {isGlobalPastDue && ' (Past Due)'}
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border border-indigo-200 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800">
              <RotateCcw size={11} />
              {assignmentMaxAttempts > 1
                ? `${assignmentMaxAttempts - 1} Re-attempt${assignmentMaxAttempts - 1 === 1 ? '' : 's'} (${assignmentMaxAttempts} Total Attempts)`
                : '1 Attempt Only'}
            </span>
            {lineItemUrl ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded-full" title={lineItemUrl}>
                <CheckCircle2 size={11} /> Brightspace Gradebook Linked
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-50 dark:bg-amber-950/50 dark:text-amber-400 border border-amber-200 dark:border-amber-800 px-2 py-0.5 rounded-full" title="Launch this assessment topic from Brightspace once to synchronize the Grade Item URL">
                <AlertCircle size={11} /> Gradebook Link Pending
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs">
            <span className="text-slate-500">Reviewed: </span>
            <span className="font-bold text-slate-900 dark:text-white">{reviewedCount}/{results.length}</span>
          </div>
          <div className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs">
            <span className="text-slate-500">Exported: </span>
            <span className="font-bold text-emerald-600 dark:text-emerald-400">{exportedCount}/{results.length}</span>
          </div>

          {results.some(r => !r.reviewed && r.status !== 'ASSIGNED') && (
            <Button
              onClick={handleMarkAllReviewed}
              size="sm"
              variant="outline"
              className="border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-xs gap-1.5 shadow-2xs font-semibold"
            >
              <CheckCircle2 size={13} className="text-blue-600 dark:text-blue-400" />
              Mark All as Reviewed ({results.filter(r => !r.reviewed && r.status !== 'ASSIGNED').length})
            </Button>
          )}

          {results.some(r => r.reviewed && !r.exported) && (
            <Button
              onClick={handleExportAllReviewed}
              disabled={isBulkExporting}
              size="sm"
              className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs gap-1.5 shadow-sm font-medium"
            >
              <Send size={12} />
              Export All Reviewed ({results.filter(r => r.reviewed && !r.exported).length})
            </Button>
          )}

          <Button
            onClick={handleSyncRoster}
            disabled={isSyncingRoster}
            variant="outline"
            size="sm"
            className="border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs gap-1.5 font-medium cursor-pointer shadow-2xs"
            title="Sync all enrolled students from Brightspace Classlist"
          >
            <Users size={13} className={isSyncingRoster ? 'animate-spin text-blue-500' : 'text-slate-500'} />
            <span>Sync Roster</span>
          </Button>

          <Button
            onClick={() => {
              const link = document.createElement('a');
              link.href = `/compiler/api/assignments/${assignment.id}/export`;
              link.setAttribute('download', `assessment_${assignment.title}_results.csv`);
              document.body.appendChild(link);
              link.click();
              document.body.removeChild(link);
              toast.success(`Exporting results for "${assignment.title}"...`);
            }}
            variant="outline"
            size="sm"
            className="border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs gap-1.5 font-medium"
            title="Download results as CSV"
          >
            <Download size={13} />
            <span>Export CSV</span>
          </Button>

          <Button
            onClick={fetchResults}
            variant="outline"
            size="sm"
            className="border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            title="Refresh Results"
          >
            <RotateCw size={14} className={isLoading ? 'animate-spin' : ''} />
          </Button>
        </div>
      </div>


      {/* Filter, Search & Per-Student Due Date Extension Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'ALL', label: 'All Students', count: results.length },
              { key: 'NOT_SUBMITTED', label: 'Not Submitted', count: notSubmittedResults.length },
              { key: 'SUBMITTED', label: 'Submitted', count: submittedResults.length },
              { key: 'EXTENDED', label: 'Extended Due', count: extendedResults.length },
            ] as const
          ).map(tab => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer border ${
                statusFilter === tab.key
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600 shadow-2xs'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 dark:bg-slate-800/70 dark:text-slate-300 dark:border-slate-700'
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 sm:flex-initial">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search student name or email..."
              className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Clear search"
              >
                <X size={12} />
              </button>
            )}
          </div>

          {notSubmittedResults.length > 0 && selectedIds.length === 0 && (
            <Button
              type="button"
              onClick={() => {
                setStatusFilter('NOT_SUBMITTED');
                setSelectedIds(notSubmittedResults.map(r => r.id));
              }}
              variant="outline"
              size="sm"
              className="border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-xs gap-1.5 font-semibold"
              title="Quickly select all students who have not submitted yet"
            >
              <CalendarClock size={13} />
              Select Not Submitted ({notSubmittedResults.length})
            </Button>
          )}

          {selectedIds.length > 0 && (
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                onClick={() => openExtendModal(results.filter(r => selectedIds.includes(r.id)))}
                size="sm"
                className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs gap-1.5 font-semibold shadow-sm"
              >
                <CalendarClock size={13} />
                Extend Due Date ({selectedIds.length})
              </Button>
              <Button
                type="button"
                onClick={() => setSelectedIds([])}
                variant="outline"
                size="sm"
                className="text-xs border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              >
                Clear
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Results Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/80 text-xs uppercase font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="pl-4 pr-2 py-3.5 w-10">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                    aria-label="Select all visible learners"
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                </th>
                <th className="px-4 py-3.5">Learner</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5 text-center">Score</th>
                <th className="px-4 py-3.5 text-center">Faculty Review</th>
                <th className="px-4 py-3.5 text-center">Gradebook Status</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredResults.map(item => {
                const isSubmitted = isItemSubmitted(item);
                const { effectiveDueDate, isExtended, isPastDue } = getEffectiveDueDateInfo(
                  assignmentDueDate,
                  item.extendedDueDate
                );
                const attemptInfo = getAttemptSummary({ maxAttempts: assignmentMaxAttempts }, item);
                const isSelected = selectedIds.includes(item.id);

                return (
                  <tr key={item.id} className={`transition-colors ${isSelected ? 'bg-indigo-50/50 dark:bg-indigo-950/20' : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/50'}`}>
                    {/* Selection Checkbox */}
                    <td className="pl-4 pr-2 py-4">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectRow(item.id)}
                        aria-label={`Select ${item.learner?.name || item.learnerId}`}
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                      />
                    </td>

                    {/* Learner Info */}
                    <td className="px-4 py-4">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {item.learner?.name || item.learnerId}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {item.learner?.email}
                      </div>
                      {isExtended && (
                        <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800">
                          <CalendarClock size={11} />
                          Extended until {effectiveDueDate.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </div>
                      )}
                      {!isSubmitted && !isExtended && isPastDue && (
                        <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800">
                          Past Due
                        </div>
                      )}
                    </td>

                    {/* Status */}
                    <td className="px-4 py-4">
                      <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                        isSubmitted
                          ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300'
                          : 'bg-slate-100 text-slate-700 dark:bg-gray-800 dark:text-gray-400'
                      }`}>
                        {item.status}
                      </span>
                      <div className="mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Attempts: <strong>{attemptInfo.attemptsUsed}/{attemptInfo.maxAttempts}</strong>
                        {attemptInfo.attemptsRemaining > 0 && isSubmitted && (
                          <span className="text-indigo-600 dark:text-indigo-400 ml-1">
                            ({attemptInfo.attemptsRemaining} left)
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Score */}
                    <td className="px-4 py-4 text-center">
                      <div className="font-extrabold text-base text-gray-900 dark:text-white">
                        {item.score} <span className="text-xs text-gray-400 font-normal">/ {assignment.maxPoints}</span>
                      </div>
                    </td>

                    {/* Review Status Toggle */}
                    <td className="px-5 py-4 text-center">
                      <button
                        onClick={() => handleToggleReviewed(item)}
                        disabled={!isSubmitted}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all border ${
                          item.reviewed
                            ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300 border-green-300 dark:border-green-500/40'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border-amber-300 dark:border-amber-500/40'
                        } disabled:opacity-40`}
                      >
                        {item.reviewed ? (
                          <><CheckCircle2 size={14} /> Reviewed</>
                        ) : (
                          <><Clock size={14} /> Needs Review</>
                        )}
                      </button>
                    </td>

                    {/* Brightspace Status */}
                    <td className="px-5 py-4 text-center">
                      {item.exported ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-100 dark:bg-emerald-950/40 px-2.5 py-1 rounded-full">
                          <CheckCircle2 size={12} /> Exported
                        </span>
                      ) : item.passbackStatus === 'FAILED' ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 dark:text-red-400 bg-red-100 dark:bg-red-950/40 px-2.5 py-1 rounded-full" title={item.passbackError}>
                          <AlertCircle size={12} /> Export Failed
                        </span>
                      ) : (
                        <span className="text-xs text-gray-400">
                          Not Exported
                        </span>
                      )}
                    </td>

                    {/* Actions */}
                    <td className="px-5 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          onClick={() => openExtendModal([item])}
                          variant="outline"
                          size="sm"
                          className={`text-xs gap-1 font-medium ${
                            isExtended
                              ? 'border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                              : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                          title="Extend assessment due date only for this student"
                        >
                          <CalendarClock size={12} /> {isExtended ? 'Edit Due' : 'Extend Due'}
                        </Button>

                        {item.status !== 'ASSIGNED' && (
                          <Button
                            onClick={() => handleResetAttempt(item)}
                            variant="outline"
                            size="sm"
                            className="border-amber-300 dark:border-amber-700/60 text-xs gap-1 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 font-medium"
                            title="Reset submission so the learner can re-take this assessment"
                          >
                            <RotateCcw size={12} /> Allow Re-attempt
                          </Button>
                        )}

                        {item.latestSubmission && (
                          <Button
                            onClick={() => {
                              setInspectItem(item);
                              setInspectTab('code');
                            }}
                            variant="outline"
                            size="sm"
                            className="border-slate-200 dark:border-slate-700 text-xs gap-1 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Eye size={12} /> Inspect
                          </Button>
                        )}

                        <Button
                          onClick={() => handleExportToGradebook(item)}
                          disabled={!item.reviewed || exportingId === item.id}
                          size="sm"
                          className={`text-xs gap-1.5 ${
                            item.exported
                              ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 hover:bg-slate-200 border border-slate-200 dark:border-slate-700'
                              : 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm'
                          } disabled:opacity-40 font-medium`}
                          title={!item.reviewed ? 'Must review before exporting to Gradebook' : ''}
                        >
                          <Send size={12} />
                          {item.exported ? 'Re-export' : 'Export to Gradebook'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredResults.length === 0 && !isLoading && (
                <tr>
                  <td colSpan={7} className="px-6 py-8 text-center text-slate-400">
                    {results.length === 0
                      ? 'No learners assigned to this assessment.'
                      : 'No learners match the current filter.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Code & Proctoring Inspection Modal */}
      <AnimatePresence>
        {inspectItem && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-4xl max-h-[92vh] overflow-hidden shadow-2xl flex flex-col"
            >
              {/* Modal Header */}
              <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900/90">
                <div className="min-w-0">
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2 truncate">
                    <Code2 className="text-blue-600 dark:text-blue-400 shrink-0" size={18} />
                    <span>{inspectItem.learner?.name}&apos;s Evaluation & Evidence</span>
                  </h3>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    <span>
                      Score: <strong className="text-blue-600 dark:text-blue-400">{inspectItem.score}/{assignment.maxPoints} pts</strong>
                    </span>
                    <span>•</span>
                    <span>Status: <strong>{inspectItem.status}</strong></span>
                    {inspectItem.proctoringSession && (
                      <>
                        <span>•</span>
                        <span className={`inline-flex items-center gap-1 font-semibold ${
                          inspectItem.proctoringSession.totalViolations > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'
                        }`}>
                          <ShieldAlert size={12} />
                          {inspectItem.proctoringSession.totalViolations} Violation{inspectItem.proctoringSession.totalViolations !== 1 ? 's' : ''}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Tabs Switcher: Code vs Proctoring Evidence */}
                <div className="flex items-center gap-1 bg-slate-200/80 dark:bg-slate-800 p-0.5 rounded-lg text-xs font-semibold shrink-0">
                  <button
                    onClick={() => setInspectTab('code')}
                    className={`px-3 py-1.5 rounded-md transition-all flex items-center gap-1.5 cursor-pointer ${
                      inspectTab === 'code'
                        ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Code2 size={13} />
                    <span>Code & Tests</span>
                  </button>

                  <button
                    onClick={() => setInspectTab('proctoring')}
                    className={`px-3 py-1.5 rounded-md transition-all flex items-center gap-1.5 cursor-pointer ${
                      inspectTab === 'proctoring'
                        ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Camera size={13} />
                    <span>Evidence Snapshots</span>
                    {inspectItem.proctoringSession?.events && (
                      <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300">
                        {inspectItem.proctoringSession.events.filter(e => e.evidenceImageUrl).length}
                      </span>
                    )}
                  </button>
                </div>

                <button
                  onClick={() => {
                    setInspectItem(null);
                    setSelectedSnapshot(null);
                  }}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white text-base cursor-pointer shrink-0"
                >
                  ✕
                </button>
              </div>

              {/* Modal Content */}
              <div className="p-5 space-y-4 overflow-y-auto flex-1 min-h-[360px]">
                {inspectTab === 'code' ? (
                  inspectItem.latestSubmission ? (
                    <div className="space-y-4">
                      <div>
                        <label className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
                          Submitted Source Code
                        </label>
                        <pre className="p-4 bg-slate-950 text-slate-100 rounded-lg font-mono text-sm overflow-x-auto max-h-64 shadow-inner border border-slate-800">
                          {inspectItem.latestSubmission.code}
                        </pre>
                      </div>

                      <div>
                        <label className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-2">
                          Test Case Results Breakdown
                        </label>
                        <div className="space-y-2">
                          {inspectItem.latestSubmission.testResults?.map((tr, idx) => (
                            <div
                              key={tr.testCaseId || idx}
                              className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between text-xs"
                            >
                              <div className="flex items-center gap-2">
                                {tr.passed ? (
                                  <CheckCircle2 size={16} className="text-emerald-500" />
                                ) : (
                                  <XCircle size={16} className="text-rose-500" />
                                )}
                                <span className="font-semibold text-slate-900 dark:text-white">
                                  Test Case {idx + 1}
                                </span>
                              </div>
                              <div className="flex items-center gap-4 text-slate-500 dark:text-slate-400">
                                {tr.executionTime && <span>{tr.executionTime.toFixed(3)}s</span>}
                                <span className="font-semibold text-slate-900 dark:text-white">
                                  {tr.points}/{tr.maxPoints} pts
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-center py-12 text-slate-400 text-sm">
                      No code submission recorded for this student yet.
                    </div>
                  )
                ) : (
                  /* Proctoring Evidence Tab */
                  <div className="space-y-4">
                    {!inspectItem.proctoringSession ? (
                      <div className="text-center py-12 text-slate-400 text-sm">
                        <ShieldAlert className="w-10 h-10 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
                        <p className="font-medium text-slate-700 dark:text-slate-300">No Proctoring Session on Record</p>
                        <p className="text-xs text-slate-400 mt-1">This assessment may have been taken without webcam proctoring enabled.</p>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {/* Session Summary Card */}
                        <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div>
                            <span className="text-slate-400 font-medium">Session Status: </span>
                            <span className="font-bold text-slate-800 dark:text-slate-200 ml-1">{inspectItem.proctoringSession.status}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 font-medium">Consent Given At: </span>
                            <span className="font-semibold text-slate-700 dark:text-slate-300 ml-1">
                              {new Date(inspectItem.proctoringSession.consentAcceptedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400 font-medium">Total Events Recorded: </span>
                            <span className="font-semibold text-slate-700 dark:text-slate-300 ml-1">
                              {inspectItem.proctoringSession.events?.length || 0}
                            </span>
                          </div>
                        </div>

                        {/* Snapshot Folders: Violations vs Periodic Snapshots vs AI Attention */}
                        {(() => {
                          const allImageEvents = (inspectItem.proctoringSession.events || []).filter(
                            e => e.evidenceImageUrl
                          );
                          const periodicFrames = allImageEvents.filter(e =>
                            PROCTORING_LIFECYCLE_EVENTS.has(e.eventType)
                          );
                          const attentionFrames = allImageEvents.filter(e =>
                            PROCTORING_SOFT_ATTENTION_EVENTS.has(e.eventType)
                          );
                          const violationFrames = allImageEvents.filter(
                            e =>
                              !PROCTORING_LIFECYCLE_EVENTS.has(e.eventType) &&
                              !PROCTORING_SOFT_ATTENTION_EVENTS.has(e.eventType)
                          );

                          const activeFrames =
                            snapshotFolder === 'violations'
                              ? violationFrames
                              : snapshotFolder === 'attention'
                              ? attentionFrames
                              : periodicFrames;

                          return (
                            <div className="space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                                  <Folder size={14} className="text-blue-500" />
                                  <span>Snapshot Folders ({allImageEvents.length})</span>
                                </h4>

                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setSnapshotFolder('violations')}
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                                      snapshotFolder === 'violations'
                                        ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                                        : 'bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 border-slate-200 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                                    }`}
                                  >
                                    <Folder size={12} />
                                    <span>Violations ({violationFrames.length})</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => setSnapshotFolder('periodic')}
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                                      snapshotFolder === 'periodic'
                                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                                        : 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 border-slate-200 dark:border-slate-700 hover:bg-blue-50 dark:hover:bg-blue-950/40'
                                    }`}
                                  >
                                    <Folder size={12} />
                                    <span>Periodic Snapshots ({periodicFrames.length})</span>
                                  </button>

                                  {attentionFrames.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => setSnapshotFolder('attention')}
                                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                                        snapshotFolder === 'attention'
                                          ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                                          : 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-300 border-slate-200 dark:border-slate-700 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                                      }`}
                                    >
                                      <Folder size={12} />
                                      <span>Attention Flags ({attentionFrames.length})</span>
                                    </button>
                                  )}
                                </div>
                              </div>

                              {activeFrames.length === 0 ? (
                                <div className="p-6 text-center border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-400">
                                  No snapshots in this folder.
                                </div>
                              ) : (
                                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                                  {activeFrames.map((evt, idx) => (
                                    <div
                                      key={evt.id || idx}
                                      onClick={() => setSelectedSnapshot(evt.evidenceImageUrl || null)}
                                      className="group relative bg-slate-900 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 shadow-xs cursor-pointer hover:border-blue-500 hover:shadow-md transition-all"
                                    >
                                      <div className="aspect-4/3 w-full bg-slate-950 flex items-center justify-center overflow-hidden">
                                        <img
                                          src={evt.evidenceImageUrl}
                                          alt={`Evidence ${idx + 1}`}
                                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                                          loading="lazy"
                                        />
                                      </div>

                                      <div className="p-2 bg-white dark:bg-slate-900 text-[10px]">
                                        <div className="flex items-center justify-between gap-1">
                                          <span className={`px-1.5 py-0.5 rounded-sm font-semibold truncate ${
                                            evt.severity === 'CRITICAL' ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300' :
                                            evt.severity === 'WARNING' ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' :
                                            'bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                                          }`}>
                                            {evt.eventType.replace(/_/g, ' ')}
                                          </span>
                                          <span className="text-slate-400 whitespace-nowrap">
                                            {new Date(evt.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                                          </span>
                                        </div>
                                        {evt.notes && (
                                          <p className="text-slate-500 dark:text-slate-400 truncate mt-1 text-[9.5px]">
                                            {evt.notes}
                                          </p>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {/* Full Audit Log Table */}
                        <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800">
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-2">
                            Session Event Timeline
                          </h4>
                          <div className="max-h-48 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
                            <table className="w-full text-left">
                              <thead className="bg-slate-100 dark:bg-slate-800/80 text-[10px] uppercase font-bold text-slate-500 sticky top-0">
                                <tr>
                                  <th className="p-2">Time</th>
                                  <th className="p-2">Event</th>
                                  <th className="p-2">Severity</th>
                                  <th className="p-2">Notes</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
                                {inspectItem.proctoringSession.events?.map((e, i) => (
                                  <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-850">
                                    <td className="p-2 whitespace-nowrap text-slate-400">
                                      {new Date(e.timestamp).toLocaleTimeString()}
                                    </td>
                                    <td className="p-2 font-medium text-slate-700 dark:text-slate-300">
                                      {e.eventType}
                                    </td>
                                    <td className="p-2">
                                      <span className={`px-1.5 py-0.5 rounded-xs font-semibold text-[10px] ${
                                        e.severity === 'CRITICAL' ? 'text-rose-600 bg-rose-50 dark:bg-rose-950/40' :
                                        e.severity === 'WARNING' ? 'text-amber-600 bg-amber-50 dark:bg-amber-950/40' :
                                        'text-slate-500 bg-slate-100 dark:bg-slate-800'
                                      }`}>
                                        {e.severity}
                                      </span>
                                    </td>
                                    <td className="p-2 text-slate-500 truncate max-w-xs">{e.notes || '-'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between">
                <Button
                  onClick={() => {
                    handleResetAttempt(inspectItem);
                    setInspectItem(null);
                  }}
                  variant="outline"
                  size="sm"
                  className="border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-xs font-semibold gap-1.5"
                >
                  <RotateCcw size={13} />
                  Allow Student Re-attempt
                </Button>

                <Button
                  onClick={() => {
                    setInspectItem(null);
                    setSelectedSnapshot(null);
                  }}
                  size="sm"
                  className="bg-slate-800 hover:bg-slate-900 text-white text-xs px-4"
                >
                  Close
                </Button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Extend Student Due Date Modal */}
      <AnimatePresence>
        {extendModalTargets && extendModalTargets.length > 0 && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden"
            >
              <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-900">
                <div className="flex items-center gap-2">
                  <span className="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
                    <CalendarClock size={18} />
                  </span>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      Extend Student Due Date
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Only affects {extendModalTargets.length === 1 ? (extendModalTargets[0].learner?.name || 'selected student') : `${extendModalTargets.length} selected students`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setExtendModalTargets(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1.5">
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                    <span>Global Assessment Due Date:</span>
                    <strong className="text-slate-900 dark:text-white">
                      {!Number.isNaN(globalDueDateObj.getTime()) ? globalDueDateObj.toLocaleString() : 'N/A'}
                    </strong>
                  </div>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {extendModalTargets.slice(0, 6).map(t => (
                      <span
                        key={t.id}
                        className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-300"
                      >
                        {t.learner?.name || t.learnerId}
                      </span>
                    ))}
                    {extendModalTargets.length > 6 && (
                      <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/40 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                        +{extendModalTargets.length - 6} more
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1.5">
                    Quick Extension Presets
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      { label: '+1 Day', days: 1 },
                      { label: '+2 Days', days: 2 },
                      { label: '+3 Days', days: 3 },
                      { label: '+1 Week', days: 7 }
                    ].map(preset => (
                      <button
                        key={preset.days}
                        type="button"
                        onClick={() => applyQuickExtendPreset(preset.days)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800 cursor-pointer transition-colors"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1.5">
                    Extended Due Date & Time (Local Time)
                  </label>
                  <input
                    type="datetime-local"
                    value={extendDateInput}
                    onChange={e => setExtendDateInput(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Other students keep the global due date. Only selected learners can submit until this extended deadline.
                  </p>
                </div>
              </div>

              <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex flex-wrap items-center justify-between gap-2">
                {extendModalTargets.some(t => Boolean(t.extendedDueDate)) ? (
                  <Button
                    type="button"
                    onClick={() => handleSaveExtendedDueDate(true)}
                    disabled={isUpdatingDueDate}
                    variant="outline"
                    size="sm"
                    className="text-xs border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300"
                  >
                    Reset to Global Due
                  </Button>
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    onClick={() => setExtendModalTargets(null)}
                    disabled={isUpdatingDueDate}
                    variant="outline"
                    size="sm"
                    className="text-xs"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    onClick={() => handleSaveExtendedDueDate(false)}
                    disabled={isUpdatingDueDate}
                    size="sm"
                    className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold gap-1.5"
                  >
                    <CalendarClock size={13} />
                    {isUpdatingDueDate ? 'Saving...' : 'Apply Extension'}
                  </Button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Fullscreen Snapshot Lightbox */}
      <AnimatePresence>
        {selectedSnapshot && (
          <div 
            onClick={() => setSelectedSnapshot(null)}
            className="fixed inset-0 z-60 bg-black/85 flex items-center justify-center p-4 cursor-zoom-out"
          >
            <div className="relative max-w-3xl max-h-[85vh] bg-slate-950 p-2 rounded-xl shadow-2xl border border-slate-800">
              <img
                src={selectedSnapshot}
                alt="Enlarged evidence frame"
                className="max-h-[80vh] w-auto rounded-lg object-contain"
              />
              <p className="text-center text-xs text-slate-400 mt-2">Click anywhere to dismiss</p>
            </div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

