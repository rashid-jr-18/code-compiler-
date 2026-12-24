'use client';

import { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { Question, Course, CourseMember } from '@/types';
import { Button } from '@/components/ui/button';
import { Input, TextArea } from '@/components/ui/input';
import { PlusCircle, Calendar, Clock, CheckSquare, Square, Users, BookOpen, Save, Award, Search, Filter, X, Shield, ShieldAlert, Camera, Monitor, AlertTriangle, Lock, ChevronDown, Upload, RotateCcw } from 'lucide-react';
import toast from 'react-hot-toast';
import BulkProblemImportModal from '@/components/BulkProblemImportModal';
import { useQuestionStore } from '@/store/questionStore';
import { useAdminStore } from '@/store/adminStore';
import { isDataScienceQuestion } from '@/lib/utils';
import {
  PistonRuntime,
  fetchLiveRuntimes,
  getCachedRuntimes,
  resolveStandardLanguages,
} from '@/lib/standard-languages';

interface SetAssignmentProps {
  course: Course;
  containerId?: string;
  containerName?: string;
  onAssignmentCreated: () => void | Promise<void>;
  onCancel?: () => void;
}

export default function SetAssignment({ 
  course, 
  containerId,
  containerName,
  onAssignmentCreated,
  onCancel
}: SetAssignmentProps) {
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('Please review each problem carefully and submit your solution before the due date.');
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().split('T')[0];
  });
  const [isTimed, setIsTimed] = useState(false);
  const [durationMinutes, setDurationMinutes] = useState('60');
  const [allowReattempts, setAllowReattempts] = useState(false);
  const [reattemptCount, setReattemptCount] = useState('1');
  const { questions: storeQuestions, addQuestion } = useQuestionStore();
  const [availableQuestions, setAvailableQuestions] = useState<Question[]>(() => storeQuestions || []);
  const [selectedQuestions, setSelectedQuestions] = useState<Array<{ questionId: string; points: number; allowedLanguages?: number[] }>>([]);
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
  const [enrolledLearners, setEnrolledLearners] = useState<CourseMember[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [openLangPickerId, setOpenLangPickerId] = useState<string | null>(null);
  const [runtimes, setRuntimes] = useState<PistonRuntime[] | null>(getCachedRuntimes);
  const [requiredQuestionsCount, setRequiredQuestionsCount] = useState<number>(0);
  const [customMaxPoints, setCustomMaxPoints] = useState<string>('');

  useEffect(() => {
    let mounted = true;
    fetchLiveRuntimes().then((list) => {
      if (mounted) setRuntimes(list);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const availableStandardLanguages = useMemo(
    () => resolveStandardLanguages(runtimes).available,
    [runtimes]
  );

  // Search & Filter state for problem library
  const [problemTrack, setProblemTrack] = useState<'ALL' | 'PROGRAMMING' | 'DATA_SCIENCE'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedDifficulty, setSelectedDifficulty] = useState('ALL');

  // Institution Policy from Admin Control Panel
  const { settings } = useAdminStore();
  const policy = settings?.institutionPolicy || {
    allowCameraProctoring: true,
    allowKioskMode: true,
    allowAutoSubmit: true,
    minViolationLimit: 3,
    allowCopyPaste: false,
  };

  // Proctoring & Exam Security State
  const [enableCamera, setEnableCamera] = useState(false);
  const [enableKiosk, setEnableKiosk] = useState(false);
  const [requireScreenShare, setRequireScreenShare] = useState(false);
  const [violationLimit, setViolationLimit] = useState(policy.minViolationLimit || 3);
  const [actionOnLimit, setActionOnLimit] = useState<'AUTO_SUBMIT' | 'FLAG_REVIEW' | 'WARN_ONLY'>('FLAG_REVIEW');
  const [snapshotInterval, setSnapshotInterval] = useState(30);
  const [enableAttentionMonitoring, setEnableAttentionMonitoring] = useState(true);

  useEffect(() => {
    const controller = new AbortController();

    // Initial sync from store
    if (storeQuestions && storeQuestions.length > 0) {
      setAvailableQuestions(prev => {
        const map = new Map<string, Question>();
        (prev || []).forEach(q => map.set(q.id, q));
        storeQuestions.forEach(q => map.set(q.id, q));
        return Array.from(map.values());
      });
    }

    // Fetch fresh questions from API
    fetch('/compiler/api/questions', {
      cache: 'no-store',
      signal: controller.signal,
      headers: {
        'x-user-role': 'FACULTY'
      }
    })
      .then(async res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(data => {
        if (Array.isArray(data)) {
          setAvailableQuestions(prev => {
            const map = new Map<string, Question>();
            (storeQuestions || []).forEach(q => map.set(q.id, q));
            (prev || []).forEach(q => map.set(q.id, q));
            data.forEach((q: Question) => map.set(q.id, q));
            return Array.from(map.values());
          });
        }
      })
      .catch(err => {
        if (err?.name !== 'AbortError') {
          console.error('Failed to load questions:', err);
        }
      });

    // Fetch enrolled learners in this course
    fetch(`/compiler/api/courses/${course.id}/members`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: CourseMember[]) => {
        if (Array.isArray(data)) {
          const learners = data.filter(m => m.role === 'LEARNER');
          setEnrolledLearners(learners);
        }
      })
      .catch(err => {
        if (err?.name !== 'AbortError') {
          console.error('Failed to load course members:', err);
        }
      });

    return () => controller.abort();
  }, [course.id]);

  const toggleQuestionSelection = (questionId: string) => {
    setSelectedQuestions(prev => {
      const exists = prev.find(q => q.questionId === questionId);
      if (exists) {
        return prev.filter(q => q.questionId !== questionId);
      } else {
        const q = availableQuestions.find(aq => aq.id === questionId);
        return [...prev, {
          questionId,
          points: 50,
          allowedLanguages: q?.supportedLanguages && q.supportedLanguages.length > 0 ? q.supportedLanguages : undefined
        }];
      }
    });
  };

  const updateQuestionPoints = (questionId: string, points: number) => {
    setSelectedQuestions(prev =>
      prev.map(q => q.questionId === questionId ? { ...q, points: Math.max(1, points) } : q)
    );
  };

  const setQuestionLanguageList = (questionId: string, languages: number[] | undefined) => {
    setSelectedQuestions(prev =>
      prev.map(q => q.questionId === questionId ? { ...q, allowedLanguages: languages } : q)
    );
  };

  const toggleQuestionLanguage = (questionId: string, languageId: number) => {
    setSelectedQuestions(prev =>
      prev.map(q => {
        if (q.questionId !== questionId) return q;
        const current = q.allowedLanguages;
        if (!current || current.length === 0) {
          return { ...q, allowedLanguages: [languageId] };
        }
        const exists = current.includes(languageId);
        const next = exists ? current.filter(id => id !== languageId) : [...current, languageId];
        return {
          ...q,
          allowedLanguages: next.length === 0 ? undefined : next,
        };
      })
    );
  };

  const totalPoints = selectedQuestions.reduce((sum, q) => sum + (Number(q.points) || 0), 0);
  const effectiveRequiredCount =
    requiredQuestionsCount >= 1 && requiredQuestionsCount < selectedQuestions.length
      ? requiredQuestionsCount
      : selectedQuestions.length;
  const isBestKMode = effectiveRequiredCount < selectedQuestions.length;
  const parsedCustomMax = Number(customMaxPoints);
  const effectiveMaxPoints =
    customMaxPoints.trim() !== '' && Number.isFinite(parsedCustomMax) && parsedCustomMax > 0
      ? Math.round(parsedCustomMax * 10) / 10
      : totalPoints;
  const marksPerRequiredQuestion =
    effectiveRequiredCount > 0
      ? Math.round((effectiveMaxPoints / effectiveRequiredCount) * 10) / 10
      : 0;

  const handleBulkImportedForAssessment = (created: Question[]) => {
    if (created.length === 0) return;

    created.forEach((q) => addQuestion(q));

    setAvailableQuestions((prev) => {
      const map = new Map<string, Question>();
      prev.forEach((q) => map.set(q.id, q));
      created.forEach((q) => map.set(q.id, q));
      return Array.from(map.values());
    });

    setSelectedQuestions((prev) => {
      const existingIds = new Set(prev.map((p) => p.questionId));
      const newlySelected = created
        .filter((q) => !existingIds.has(q.id))
        .map((q) => {
          const tcSum = (q.testCases || []).reduce((sum, tc) => sum + (Number(tc.points) || 0), 0);
          const defaultPts = tcSum > 0 && tcSum <= 200 ? tcSum : 50;
          return {
            questionId: q.id,
            points: defaultPts,
            allowedLanguages: q.supportedLanguages && q.supportedLanguages.length > 0 ? q.supportedLanguages : undefined,
          };
        });
      return [...prev, ...newlySelected];
    });

    toast.success(
      `Imported ${created.length} problem${created.length === 1 ? '' : 's'} to Library & added to Selected Problems!`
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!title.trim()) {
      toast.error('Please enter an assignment title');
      return;
    }
    if (selectedQuestions.length === 0) {
      toast.error('Please select at least one problem for this assignment');
      return;
    }

    setIsSubmitting(true);
    const toastId = toast.loading('Creating course assignment...');

    try {
      const response = await fetch('/compiler/api/assignments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'FACULTY'
        },
        body: JSON.stringify({
          containerId: containerId || undefined,
          courseId: course.id,
          title: title.trim(),
          instructions: instructions.trim(),
          maxPoints: effectiveMaxPoints,
          requiredQuestionsCount:
            effectiveRequiredCount < selectedQuestions.length ? effectiveRequiredCount : undefined,
          dueDate: new Date(dueDate).toISOString(),
          durationMinutes: isTimed && Number(durationMinutes) > 0 ? Number(durationMinutes) : undefined,
          maxAttempts: allowReattempts ? 1 + Math.max(1, Math.min(49, Math.floor(Number(reattemptCount) || 1))) : 1,
          questions: selectedQuestions,
          learnerIds: enrolledLearners.map(l => l.userId),
          proctoringConfig: {
            enableCamera: policy.allowCameraProctoring ? enableCamera : false,
            enableKiosk: policy.allowKioskMode ? enableKiosk : false,
            requireScreenShare,
            violationLimit: Math.max(policy.minViolationLimit || 1, violationLimit),
            actionOnLimit: (actionOnLimit === 'AUTO_SUBMIT' && !policy.allowAutoSubmit) ? 'FLAG_REVIEW' : actionOnLimit,
            snapshotIntervalSeconds: snapshotInterval,
            enableAttentionMonitoring: (policy.allowCameraProctoring && enableCamera) ? enableAttentionMonitoring : false,
          }
        })
      });

      const responseData = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(responseData.error || 'Failed to create assignment');
      }

      toast.success('Assignment created & published to learners!', { id: toastId });
      await Promise.resolve(onAssignmentCreated());

    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error creating assignment', { id: toastId });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Filter problem library based on search and selected filters
  const categories = Array.from(new Set(availableQuestions.map(q => q.category).filter(Boolean)));

  const isDsQuestion = (q: Question) => isDataScienceQuestion(q);

  const filteredQuestions = availableQuestions.filter(q => {
    const qText = `${q.title} ${q.category} ${q.description || ''} ${(q.tags || []).join(' ')}`.toLowerCase();
    const matchesTrack =
      problemTrack === 'ALL' ||
      (problemTrack === 'DATA_SCIENCE' ? isDsQuestion(q) : !isDsQuestion(q));
    const matchesSearch = !searchQuery.trim() || qText.includes(searchQuery.toLowerCase().trim());
    const matchesCategory = selectedCategory === 'ALL' || q.category === selectedCategory;
    const matchesDifficulty = selectedDifficulty === 'ALL' || q.difficulty?.toLowerCase() === selectedDifficulty.toLowerCase();
    return matchesTrack && matchesSearch && matchesCategory && matchesDifficulty;
  });

  return (
    <motion.div
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      className="w-full space-y-6"
    >
      {/* Top Header Bar */}
      <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-xl border border-slate-300 dark:border-slate-800 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] sm:text-[11px] lg:text-xs font-bold uppercase tracking-wider bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-300 border border-blue-300 dark:border-blue-800">
              Assessment Setup
            </span>
            <span className="text-xs lg:text-sm text-slate-700 dark:text-slate-300 font-semibold truncate max-w-[260px] lg:max-w-md">
              {course.title}
            </span>
          </div>
          <h2 className="text-lg sm:text-xl lg:text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2 tracking-tight">
            <PlusCircle className="text-blue-600 dark:text-blue-400 shrink-0" size={20} />
            <span className="truncate">Set Course Assessment</span>
          </h2>
        </div>
      </div>

      {/* 2-Column Split Workspace */}
      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-start w-full">
        {/* Left Column: Assessment Meta + Selected Questions Live Cart (Sticky on Desktop) */}
        <div className="lg:col-span-5 space-y-4 lg:sticky lg:top-4">
          {/* Assessment Meta Card */}
          <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-xl border border-slate-300 dark:border-slate-800 shadow-sm space-y-3">
            <h3 className="text-xs lg:text-sm font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <BookOpen size={14} className="text-blue-600 dark:text-blue-400" />
              <span>1. Assessment Information</span>
            </h3>

            <div className="space-y-3">
              <div>
                <label className="text-xs lg:text-sm font-semibold text-slate-800 dark:text-slate-200 block mb-1">
                  Assessment Title <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  placeholder="e.g., Midterm Coding Assessment - Algorithms & SQL"
                  className="w-full px-3 py-2 text-xs lg:text-sm bg-white dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 shadow-2xs"
                  required
                />
              </div>

              <div>
                <label className="text-xs lg:text-sm font-semibold text-slate-800 dark:text-slate-200 block mb-1 flex items-center gap-1.5">
                  <Calendar size={13} className="text-slate-600 dark:text-slate-400" />
                  <span>Due Date</span> <span className="text-rose-600">*</span>
                </label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={e => setDueDate(e.target.value)}
                  className="w-full px-3 py-1.5 lg:py-2 text-xs lg:text-sm bg-white dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 shadow-2xs"
                  required
                />
              </div>

              <div>
                <label className="text-xs lg:text-sm font-semibold text-slate-800 dark:text-slate-200 block mb-1">
                  Instructions for Students
                </label>
                <textarea
                  value={instructions}
                  onChange={e => setInstructions(e.target.value)}
                  rows={2}
                  placeholder="Instructions, allowed languages, complexity bounds..."
                  className="w-full px-3 py-2 text-xs lg:text-sm bg-white dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 resize-none shadow-2xs"
                />
              </div>

              {/* Timed Assessment (Live Exam Countdown Timer) */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 cursor-pointer">
                    <Clock size={13} className="text-amber-500" />
                    <span>Timed Assessment (Exam Timer)</span>
                  </label>
                  <input
                    type="checkbox"
                    checked={isTimed}
                    onChange={e => setIsTimed(e.target.checked)}
                    className="w-4 h-4 rounded accent-blue-600 cursor-pointer"
                  />
                </div>

                {isTimed && (
                  <div className="mt-2.5 p-2.5 rounded-lg bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700 dark:text-slate-300">Exam Duration:</span>
                      <select
                        value={durationMinutes}
                        onChange={e => setDurationMinutes(e.target.value)}
                        className="px-2 py-1 text-xs font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-white"
                      >
                        <option value="15">15 Minutes</option>
                        <option value="30">30 Minutes</option>
                        <option value="45">45 Minutes</option>
                        <option value="60">60 Minutes (1 Hour)</option>
                        <option value="90">90 Minutes (1.5 Hours)</option>
                        <option value="120">120 Minutes (2 Hours)</option>
                        <option value="180">180 Minutes (3 Hours)</option>
                      </select>
                    </div>
                    <p className="text-[10px] text-amber-700 dark:text-amber-300">
                      ⏱️ Once the student starts, the timer counts down live and automatically evaluates and submits when time expires.
                    </p>
                  </div>
                )}
              </div>

              {/* Allow Re-attempts & Count */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 cursor-pointer">
                    <RotateCcw size={13} className="text-indigo-500" />
                    <span>Allow Student Re-attempts</span>
                  </label>
                  <input
                    type="checkbox"
                    checked={allowReattempts}
                    onChange={e => setAllowReattempts(e.target.checked)}
                    className="w-4 h-4 rounded accent-indigo-600 cursor-pointer"
                  />
                </div>

                {allowReattempts ? (
                  <div className="mt-2.5 p-2.5 rounded-lg bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-900/40 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-700 dark:text-slate-300">Re-attempt Count:</span>
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 5].map(cnt => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => setReattemptCount(String(cnt))}
                            className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border cursor-pointer ${
                              Number(reattemptCount) === cnt
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            {cnt}
                          </button>
                        ))}
                        <input
                          type="number"
                          min="1"
                          max="49"
                          value={reattemptCount}
                          onChange={e => setReattemptCount(e.target.value)}
                          className="w-14 px-2 py-0.5 text-xs font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-white text-center"
                          title="Extra re-attempts allowed after initial attempt"
                        />
                      </div>
                    </div>
                    <p className="text-[10px] text-indigo-700 dark:text-indigo-300">
                      Students get <strong>{1 + Math.max(1, Math.min(49, Math.floor(Number(reattemptCount) || 1)))} total attempts</strong> (1 initial + {Math.max(1, Math.min(49, Math.floor(Number(reattemptCount) || 1)))} re-attempt{Math.max(1, Math.min(49, Math.floor(Number(reattemptCount) || 1))) === 1 ? '' : 's'}) before due date.
                    </p>
                  </div>
                ) : (
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                    Single attempt only (1 submission; instructor can still manually grant a re-attempt in Results).
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Exam Security & Proctoring Card */}
          <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-xl border border-slate-300 dark:border-slate-800 shadow-sm space-y-3.5">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-xs lg:text-sm font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <ShieldAlert size={14} className="text-purple-600 dark:text-purple-400" />
                <span>2. Exam Security & Proctoring</span>
              </h3>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700">
                Institutional Policy Active
              </span>
            </div>

            <div className="space-y-3">
              {/* Option 1: Camera Proctoring */}
              <div className={`p-3 rounded-xl border transition-all ${
                !policy.allowCameraProctoring
                  ? 'bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 opacity-60'
                  : enableCamera
                  ? 'bg-blue-50/50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800'
                  : 'bg-white dark:bg-slate-800/40 border-slate-200 dark:border-slate-700'
              }`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <Camera size={14} className="text-blue-600 dark:text-blue-400" />
                      <span className="text-xs font-bold text-slate-900 dark:text-white">AI Camera Proctoring</span>
                      {!policy.allowCameraProctoring && (
                        <span className="text-[10px] text-rose-500 font-semibold px-1.5 py-0.5 bg-rose-50 dark:bg-rose-950/30 rounded">
                          Disabled by Admin
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Live face detection to flag when student looks away or multiple faces appear.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!policy.allowCameraProctoring}
                    checked={enableCamera && policy.allowCameraProctoring}
                    onChange={e => setEnableCamera(e.target.checked)}
                    className="w-4 h-4 rounded accent-blue-600 cursor-pointer mt-0.5"
                  />
                </div>

                {enableCamera && policy.allowCameraProctoring && (
                  <div className="mt-2.5 pt-2 border-t border-blue-100 dark:border-blue-900/50 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-600 dark:text-slate-400">
                        Periodic Snapshot Interval:
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          max={600}
                          value={snapshotInterval}
                          onChange={e => {
                            const val = parseInt(e.target.value, 10);
                            setSnapshotInterval(Number.isNaN(val) ? 0 : Math.min(600, Math.max(0, val)));
                          }}
                          className="w-16 px-2 py-1 text-[11px] font-bold text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                          title="Enter interval in seconds (0 = Violations only)"
                        />
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {snapshotInterval === 0 ? 'sec (Off)' : 'sec'}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      {[
                        { label: '15s', value: 15 },
                        { label: '30s', value: 30 },
                        { label: '60s', value: 60 },
                        { label: '120s', value: 120 },
                        { label: 'Violations Only', value: 0 },
                      ].map(preset => (
                        <button
                          key={preset.value}
                          type="button"
                          onClick={() => setSnapshotInterval(preset.value)}
                          className={`px-2 py-0.5 text-[10px] font-semibold rounded border cursor-pointer transition-colors ${
                            snapshotInterval === preset.value
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Option 2: Kiosk Lockdown */}
              <div className={`p-3 rounded-xl border transition-all ${
                !policy.allowKioskMode
                  ? 'bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 opacity-60'
                  : enableKiosk
                  ? 'bg-indigo-50/50 dark:bg-indigo-950/20 border-indigo-200 dark:border-indigo-800'
                  : 'bg-white dark:bg-slate-800/40 border-slate-200 dark:border-slate-700'
              }`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <Monitor size={14} className="text-indigo-600 dark:text-indigo-400" />
                      <span className="text-xs font-bold text-slate-900 dark:text-white">Browser Kiosk Mode</span>
                      {!policy.allowKioskMode && (
                        <span className="text-[10px] text-rose-500 font-semibold px-1.5 py-0.5 bg-rose-50 dark:bg-rose-950/30 rounded">
                          Disabled by Admin
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Force fullscreen, detect tab switches, and block copy-paste from external sources.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!policy.allowKioskMode}
                    checked={enableKiosk && policy.allowKioskMode}
                    onChange={e => setEnableKiosk(e.target.checked)}
                    className="w-4 h-4 rounded accent-indigo-600 cursor-pointer mt-0.5"
                  />
                </div>
              </div>

              {/* Option 3: Mandatory Entire Screen Share */}
              <div className={`p-3 rounded-xl border transition-all ${
                requireScreenShare
                  ? 'bg-purple-50/50 dark:bg-purple-950/20 border-purple-200 dark:border-purple-800'
                  : 'bg-white dark:bg-slate-800/40 border-slate-200 dark:border-slate-700'
              }`}>
                <label className="flex items-start justify-between gap-3 cursor-pointer">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <Monitor size={14} className="text-purple-600 dark:text-purple-400" />
                      <span className="text-xs font-bold text-slate-900 dark:text-white">Entire Screen Share (Mandatory)</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Require learners to share their entire screen before starting and record screen activity during the exam.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={requireScreenShare}
                    onChange={e => setRequireScreenShare(e.target.checked)}
                    className="w-4 h-4 rounded accent-purple-600 cursor-pointer mt-0.5"
                  />
                </label>
              </div>

              {/* Settings for Violations when Camera, Kiosk, or Screen Share is active */}
              {(enableCamera || enableKiosk || requireScreenShare) && (
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Violation Warning Limit:
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={policy.minViolationLimit || 1}
                        max={10}
                        value={violationLimit}
                        onChange={e => setViolationLimit(Math.max(policy.minViolationLimit || 1, parseInt(e.target.value) || 1))}
                        className="w-16 px-2 py-1 text-xs font-bold text-center bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                      />
                      <span className="text-[11px] text-slate-400">warnings</span>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                      Action When Limit Exceeded:
                    </label>
                    <select
                      value={actionOnLimit}
                      onChange={e => setActionOnLimit(e.target.value as 'AUTO_SUBMIT' | 'FLAG_REVIEW' | 'WARN_ONLY')}
                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-medium focus:outline-none"
                    >
                      <option value="FLAG_REVIEW">🚩 Flag for Review & Allow to Continue (Recommended)</option>
                      {policy.allowAutoSubmit ? (
                        <option value="AUTO_SUBMIT">🛑 Auto-Submit Assessment Immediately (Strict Exam)</option>
                      ) : (
                        <option value="AUTO_SUBMIT" disabled>🛑 Auto-Submit (Disabled by Admin Policy)</option>
                      )}
                      <option value="WARN_ONLY">⚠️ Warn Student Only (Silent logging)</option>
                    </select>
                  </div>

                  {enableCamera && policy.allowCameraProctoring && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                          AI Attention &amp; Gaze Monitoring (Soft Flags)
                        </span>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Flag looking away, missing face, or multiple faces for review without counting against violation warnings.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={enableAttentionMonitoring}
                        onChange={e => setEnableAttentionMonitoring(e.target.checked)}
                        className="w-4 h-4 rounded accent-blue-600 cursor-pointer mt-0.5"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Selected Questions Live Cart Card */}
          <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-xl border border-slate-300 dark:border-slate-800 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs lg:text-sm font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Award size={14} className="text-emerald-600 dark:text-emerald-400" />
                <span>3. Selected Problems ({selectedQuestions.length})</span>
              </h3>
              <span className="text-xs lg:text-sm font-mono font-bold text-blue-700 dark:text-blue-400">
                {effectiveMaxPoints} Total Marks
              </span>
            </div>

            {selectedQuestions.length === 0 ? (
              <div className="p-5 rounded-xl border border-dashed border-slate-300 dark:border-slate-800 text-center space-y-2">
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">No problems selected yet</p>
                <p className="text-[11px] text-slate-400">Click &quot;+ Add&quot; in the library on the right, or upload a problems document.</p>
                <button
                  type="button"
                  onClick={() => setIsBulkImportOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 cursor-pointer"
                >
                  <Upload size={13} />
                  <span>Upload Problems Document</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto pr-1 divide-y divide-slate-100 dark:divide-slate-800/60">
                {selectedQuestions.map((item, idx) => {
                  const q = availableQuestions.find(aq => aq.id === item.questionId);
                  const selectedLangIds = item.allowedLanguages;
                  const isCustomSubset = Boolean(selectedLangIds && selectedLangIds.length > 0 && selectedLangIds.length < availableStandardLanguages.length);
                  const langButtonLabel = !isCustomSubset
                    ? `All Languages (${availableStandardLanguages.length})`
                    : selectedLangIds!.length === 1
                    ? `${availableStandardLanguages.find(l => l.id === selectedLangIds![0])?.name || '1 Lang'} only`
                    : `${selectedLangIds!.length} Languages`;
                  const isPickerOpen = openLangPickerId === item.questionId;

                  return (
                    <div key={item.questionId} className="pt-2 first:pt-0 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 truncate">
                            <span className="text-[11px] font-bold text-slate-400">{idx + 1}.</span>
                            <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {q?.title || item.questionId}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className={`text-[10px] font-semibold ${
                              q?.difficulty?.toLowerCase() === 'easy' ? 'text-teal-600' :
                              q?.difficulty?.toLowerCase() === 'hard' ? 'text-rose-500' : 'text-amber-500'
                            }`}>
                              {q?.difficulty || 'Medium'}
                            </span>
                            <span className="text-slate-300">•</span>
                            <span className="text-[10px] text-slate-400">{q?.category || 'Algorithm'}</span>
                          </div>
                        </div>

                        {/* Points Editor, Multi-Language Selector & Remove Button */}
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setOpenLangPickerId(isPickerOpen ? null : item.questionId)}
                            className={`h-7 px-2.5 text-[11px] font-medium rounded-lg border flex items-center gap-1.5 transition-colors cursor-pointer ${
                              isCustomSubset
                                ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-400 text-blue-700 dark:text-blue-300'
                                : 'bg-slate-50 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                            }`}
                            title="Choose specific allowed languages (1, 5, or all 20)"
                          >
                            <span>{langButtonLabel}</span>
                            <ChevronDown size={12} className={`transition-transform ${isPickerOpen ? 'rotate-180' : ''}`} />
                          </button>

                          {isBestKMode ? (
                            <span
                              className="h-7 px-2.5 inline-flex items-center rounded-lg text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800 whitespace-nowrap"
                              title={`Best ${effectiveRequiredCount} of ${selectedQuestions.length} mode: each counted problem contributes ${marksPerRequiredQuestion} marks toward ${effectiveMaxPoints} total marks`}
                            >
                              {marksPerRequiredQuestion} marks
                            </span>
                          ) : (
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min="1"
                                max="200"
                                value={item.points}
                                onChange={e => updateQuestionPoints(item.questionId, Number(e.target.value) || 1)}
                                className="w-12 h-7 px-1 text-center font-bold bg-slate-50 dark:bg-slate-800 border border-blue-400 rounded-lg text-xs"
                                title="Question weight / points"
                              />
                              <span className="text-[10px] text-slate-400">pts</span>
                              {customMaxPoints.trim() !== '' &&
                                effectiveMaxPoints !== totalPoints &&
                                totalPoints > 0 && (
                                  <span
                                    className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap"
                                    title="Scaled contribution toward custom Assessment Total Marks"
                                  >
                                    (→ {Math.round((item.points / totalPoints) * effectiveMaxPoints * 10) / 10}m)
                                  </span>
                                )}
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleQuestionSelection(item.questionId)}
                            className="p-1 text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                            title="Remove problem"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      </div>

                      {isPickerOpen && (
                        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-slate-600 dark:text-slate-300">
                              {isCustomSubset
                                ? `${selectedLangIds!.length} language(s) selected`
                                : `All ${availableStandardLanguages.length} languages allowed`}
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setQuestionLanguageList(item.questionId, undefined)}
                                className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                              >
                                All ({availableStandardLanguages.length})
                              </button>
                              <span className="text-slate-300">•</span>
                              <button
                                type="button"
                                onClick={() => {
                                  const top5 = [71, 62, 54, 50, 63].filter(id =>
                                    availableStandardLanguages.some(l => l.id === id)
                                  );
                                  setQuestionLanguageList(item.questionId, top5);
                                }}
                                className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                              >
                                Top 5
                              </button>
                              <span className="text-slate-300">•</span>
                              <button
                                type="button"
                                onClick={() => setOpenLangPickerId(null)}
                                className="px-2 py-0.5 rounded bg-blue-600 text-white font-semibold cursor-pointer"
                              >
                                Done
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                            {availableStandardLanguages.map(lang => {
                              const isPicked = Boolean(selectedLangIds && selectedLangIds.includes(lang.id));
                              return (
                                <button
                                  key={lang.id}
                                  type="button"
                                  onClick={() => toggleQuestionLanguage(item.questionId, lang.id)}
                                  className={`px-2 py-1 rounded-md border text-[11px] font-medium text-left truncate transition-colors cursor-pointer ${
                                    isPicked
                                      ? 'bg-blue-600 text-white border-blue-600'
                                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:border-blue-400'
                                  }`}
                                >
                                  {lang.name}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Scoring & Attempt Rule (Supports Custom Total Marks like 30, 50, 100 & "Any K of N") */}
            {selectedQuestions.length > 0 && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Questions to Attempt
                    </label>
                    <select
                      value={
                        requiredQuestionsCount >= 1 && requiredQuestionsCount < selectedQuestions.length
                          ? String(requiredQuestionsCount)
                          : '0'
                      }
                      onChange={(e) => setRequiredQuestionsCount(Number(e.target.value) || 0)}
                      className="w-full h-8 px-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="0">All {selectedQuestions.length} Questions (Mandatory)</option>
                      {selectedQuestions.length > 1 &&
                        Array.from({ length: selectedQuestions.length - 1 }, (_, i) => i + 1).map((k) => (
                          <option key={k} value={String(k)}>
                            Any {k} of {selectedQuestions.length} (Best {k} Scored)
                          </option>
                        ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Assessment Total Marks
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min="1"
                        max="1000"
                        step="0.5"
                        value={customMaxPoints}
                        onChange={(e) => setCustomMaxPoints(e.target.value)}
                        placeholder={String(totalPoints)}
                        className="w-full h-8 px-2.5 text-xs font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      {[30, 50, 100].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setCustomMaxPoints(String(preset))}
                          className={`px-2 h-8 rounded-lg text-[11px] font-semibold border cursor-pointer shrink-0 ${
                            Number(customMaxPoints) === preset
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:border-blue-400'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                      {customMaxPoints.trim() !== '' && (
                        <button
                          type="button"
                          onClick={() => setCustomMaxPoints('')}
                          className="px-2 h-8 rounded-lg text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-700 cursor-pointer shrink-0"
                          title="Reset to sum of problem points"
                        >
                          Auto
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-slate-600 dark:text-slate-300 flex items-center justify-between pt-0.5">
                  <span>
                    {effectiveRequiredCount < selectedQuestions.length ? (
                      <>
                        Best <strong>{effectiveRequiredCount}</strong> of <strong>{selectedQuestions.length}</strong> evaluated ({marksPerRequiredQuestion} marks each)
                      </>
                    ) : (
                      <>
                        All <strong>{selectedQuestions.length}</strong> question{selectedQuestions.length === 1 ? '' : 's'} evaluated
                        {customMaxPoints.trim() !== '' && Number(customMaxPoints) !== totalPoints ? ' (scaled proportionally)' : ''}
                      </>
                    )}
                  </span>
                  <strong className="text-blue-700 dark:text-blue-400">Max: {effectiveMaxPoints} Marks</strong>
                </div>
              </div>
            )}

            {/* Bottom Actions Card */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              {onCancel && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onCancel}
                  className="text-xs h-9 px-4 rounded-xl border-slate-300 dark:border-slate-700"
                >
                  Cancel
                </Button>
              )}
              <Button
                type="submit"
                disabled={isSubmitting || selectedQuestions.length === 0 || !title.trim()}
                className="flex-1 h-9 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-xl shadow-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save size={14} />
                <span>{isSubmitting ? 'Creating...' : 'Create & Publish'}</span>
              </Button>
            </div>
          </div>
        </div>

        {/* Right Column: Problem Library Browser */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-xl border border-slate-300 dark:border-slate-800 shadow-sm space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base lg:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <BookOpen size={17} className="text-blue-600 dark:text-blue-400" />
                  <span>Problem Library</span>
                </h3>
                <p className="text-xs lg:text-sm text-slate-600 dark:text-slate-400 mt-0.5">
                  Select questions from the course library or upload a document to auto-add them
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsBulkImportOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 cursor-pointer transition-colors"
                >
                  <Upload size={13} />
                  <span>Upload Document</span>
                </button>
                <span className="text-xs lg:text-sm font-bold px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border border-blue-300 dark:border-blue-800 shrink-0">
                  {selectedQuestions.length} selected
                </span>
              </div>
            </div>

            {/* Track Switcher: All | Programming | Data Science & ML */}
            <div className="flex items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 w-fit">
              <button
                type="button"
                onClick={() => setProblemTrack('ALL')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  problemTrack === 'ALL'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                All Problems
              </button>
              <button
                type="button"
                onClick={() => setProblemTrack('PROGRAMMING')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  problemTrack === 'PROGRAMMING'
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Programming
              </button>
              <button
                type="button"
                onClick={() => setProblemTrack('DATA_SCIENCE')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  problemTrack === 'DATA_SCIENCE'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Data Science & ML
              </button>
            </div>

            {/* Filter Controls Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              {/* Search Input */}
              <div className="relative sm:col-span-6">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search problem title or tag..."
                  className="w-full pl-8 pr-7 py-1.5 text-xs lg:text-sm bg-white dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs"
                  >
                    ✕
                  </button>
                )}
              </div>

              {/* Category Dropdown */}
              <div className="sm:col-span-3">
                <select
                  value={selectedCategory}
                  onChange={e => setSelectedCategory(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs lg:text-sm bg-white dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="ALL">All Categories</option>
                  {categories.map(cat => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>

              {/* Difficulty Dropdown */}
              <div className="sm:col-span-3">
                <select
                  value={selectedDifficulty}
                  onChange={e => setSelectedDifficulty(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs lg:text-sm bg-white dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="ALL">All Difficulties</option>
                  <option value="Easy">Easy</option>
                  <option value="Medium">Medium</option>
                  <option value="Hard">Hard</option>
                </select>
              </div>
            </div>

            {/* Quick Difficulty Pills */}
            <div className="flex items-center justify-between text-xs pt-0.5">
              <div className="flex items-center gap-1.5">
                {['ALL', 'Easy', 'Medium', 'Hard'].map(d => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setSelectedDifficulty(d)}
                    className={`px-2.5 py-0.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      selectedDifficulty.toLowerCase() === d.toLowerCase()
                        ? 'bg-blue-600 text-white font-bold'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>

              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                {filteredQuestions.length} problems found
              </span>
            </div>

            {/* Problem Library List with internal scroll */}
            <div className="divide-y divide-slate-200 dark:divide-slate-800 min-h-[320px] max-h-[60vh] lg:max-h-[calc(100vh-250px)] overflow-y-auto pr-1 rounded-xl border border-slate-300 dark:border-slate-800">
              {filteredQuestions.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400 space-y-2">
                  <p>No questions matching your filters.</p>
                  <button
                    type="button"
                    onClick={() => { setSearchQuery(''); setSelectedCategory('ALL'); setSelectedDifficulty('ALL'); }}
                    className="text-blue-600 dark:text-blue-400 font-bold hover:underline"
                  >
                    Reset filters
                  </button>
                </div>
              ) : (
                filteredQuestions.map((q, index) => {
                  const selectedItem = selectedQuestions.find(item => item.questionId === q.id);
                  const isSelected = !!selectedItem;

                  return (
                    <div
                      key={q.id}
                      onClick={() => toggleQuestionSelection(q.id)}
                      className={`p-3 xl:p-3.5 flex items-center justify-between gap-3 text-xs xl:text-sm transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50/70 dark:bg-blue-950/40 border-l-4 border-blue-600'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      {/* Left: Checkbox & Info */}
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="shrink-0">
                          {isSelected ? (
                            <CheckSquare className="text-blue-600 dark:text-blue-400" size={17} />
                          ) : (
                            <Square className="text-slate-400 hover:text-blue-500" size={17} />
                          )}
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-2 truncate">
                            <span className="text-slate-400 font-mono text-[11px]">{index + 1}.</span>
                            <span className={`font-bold truncate ${isSelected ? 'text-blue-700 dark:text-blue-300' : 'text-slate-900 dark:text-white'}`}>
                              {q.title}
                            </span>
                            <span className={`px-1.5 py-0.2 rounded text-[10px] font-semibold border ${
                              q.difficulty?.toLowerCase() === 'easy' ? 'text-teal-600 border-teal-500/30 bg-teal-500/10' :
                              q.difficulty?.toLowerCase() === 'hard' ? 'text-rose-600 border-rose-500/30 bg-rose-500/10' :
                              'text-amber-600 border-amber-500/30 bg-amber-500/10'
                            }`}>
                              {q.difficulty}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                            <span>{q.category}</span>
                            <span className="text-slate-400">•</span>
                            <span>{q.testCases?.length || 0} test cases</span>
                          </div>
                        </div>
                      </div>

                      {/* Right: Marks Editor if Selected */}
                      <div className="shrink-0" onClick={e => e.stopPropagation()}>
                        {isSelected ? (
                          isBestKMode ? (
                            <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                              Added • {marksPerRequiredQuestion}m
                            </span>
                          ) : (
                            <div className="flex items-center gap-1 bg-white dark:bg-slate-800 p-1 rounded-lg border border-blue-300 dark:border-blue-700">
                              <input
                                type="number"
                                min="1"
                                max="200"
                                value={selectedItem.points}
                                onChange={e => updateQuestionPoints(q.id, Number(e.target.value) || 1)}
                                className="w-12 h-6 text-center font-bold text-xs bg-transparent text-slate-900 dark:text-white focus:outline-none"
                              />
                              <span className="text-[10px] text-slate-400 pr-1">pts</span>
                            </div>
                          )
                        ) : (
                          <button
                            type="button"
                            onClick={() => toggleQuestionSelection(q.id)}
                            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 transition-colors"
                          >
                            + Add
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </form>

      <BulkProblemImportModal
        isOpen={isBulkImportOpen}
        onClose={() => setIsBulkImportOpen(false)}
        mode="assignment"
        onImported={handleBulkImportedForAssessment}
      />
    </motion.div>
  );
}

