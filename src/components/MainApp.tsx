'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { motion } from 'framer-motion';
import { useQuestionStore, sampleQuestions } from '@/store/questionStore';
import { Question, Course, Assignment, AssessmentContainer } from '@/types';
import { Button } from '@/components/ui/button';
import { Toaster } from 'react-hot-toast';
import CodeCompiler from '@/components/CodeCompiler';
import DataScienceNotebook from '@/components/DataScienceNotebook';
import QuestionBrowser from '@/components/QuestionBrowser';
import QuestionSolver from '@/components/QuestionSolver';
import FacultyPage from '@/components/FacultyPage';
import SetAssignment from '@/components/SetAssignment';
import FacultyResults from '@/components/FacultyResults';
import LearnerAssignments from '@/components/LearnerAssignments';
import LearnerAssignmentSolver from '@/components/LearnerAssignmentSolver';
import ContainerManager from '@/components/ContainerManager';
import LearnerContainerView from '@/components/LearnerContainerView';
import AdminPage from '@/components/AdminPage';
import DevRoleSwitcher from '@/components/DevRoleSwitcher';
import { ThemeToggle } from '@/components/ThemeToggle';
import { useTheme } from '@/components/ThemeProvider';
import EditorSettingsModal from '@/components/EditorSettingsModal';
import { useEditorPreferences } from '@/hooks/useEditorPreferences';
import StreakWidget from '@/components/StreakWidget';
import CourseCommunity from '@/components/CourseCommunity';
import LearnerProfileDrawer from '@/components/LearnerProfileDrawer';
import useLTIContext from '@/hooks/useLTIContext';
import { 
  GraduationCap, 
  BookOpen, 
  Code2, 
  Home, 
  Settings, 
  FileText, 
  Award, 
  Layers,
  PlusCircle,
  BarChart3,
  UserCheck,
  MessageSquare
} from 'lucide-react';

type ViewMode = 'home' | 'course' | 'set-assignment' | 'problems' | 'create-problem' | 'compiler' | 'data-science' | 'community' | 'admin';
type FacultyCourseTab = 'problems' | 'set-assignment' | 'results';

export default function MainApp() {
  const [currentView, setCurrentView] = useState<ViewMode>('course');
  const [selectedQuestion, setSelectedQuestion] = useState<Question | null>(null);
  const [selectedAssignmentForSolver, setSelectedAssignmentForSolver] = useState<Assignment | null>(null);
  const [selectedAssignmentForResults, setSelectedAssignmentForResults] = useState<Assignment | null>(null);
  const [facultyCourseTab, setFacultyCourseTab] = useState<FacultyCourseTab>('results');
  const [facultyPageMode, setFacultyPageMode] = useState<'create' | 'import'>('create');
  const [communityQuestionId, setCommunityQuestionId] = useState<string | undefined>(undefined);
  const [communityQuestionTitle, setCommunityQuestionTitle] = useState<string | undefined>(undefined);
  const [selectedProfileUserId, setSelectedProfileUserId] = useState<string | null>(null);
  const [isEditorSettingsOpen, setIsEditorSettingsOpen] = useState(false);
  const { setTheme, resolvedTheme } = useTheme();
  const { preferences, updatePreference } = useEditorPreferences();
  
  const [activeCourse, setActiveCourse] = useState<Course>({
    id: 'crs_cs101',
    title: 'Loading Course...',
    ltiContextId: 'd2l_course_cs101_ctx'
  });

  const [courseAssignments, setCourseAssignments] = useState<Assignment[]>([]);
  const [availableCourses, setAvailableCourses] = useState<Course[]>([]);
  const [activeContainer, setActiveContainer] = useState<AssessmentContainer | null>(null);
  const [courseContainers, setCourseContainers] = useState<AssessmentContainer[]>([]);
  const [loadedCourseId, setLoadedCourseId] = useState<string | null>(null);
  const [loadedContainerKey, setLoadedContainerKey] = useState<string | null>(null);
  const [loadedAssignmentId, setLoadedAssignmentId] = useState<string | null>(null);
  const [isWorkspaceRefreshing, setIsWorkspaceRefreshing] = useState(false);
  const [workspaceRefreshKey, setWorkspaceRefreshKey] = useState(0);

  const courseReqSeqRef = useRef(0);
  const containerReqSeqRef = useRef(0);
  const assignmentsReqSeqRef = useRef(0);

  const { questions } = useQuestionStore();
  const { isLTISession, isLoading, error, userRole, userId, courseId, courseTitle, resourceLinkId, resourceLinkTitle, assignmentId } = useLTIContext();

  const currentRole = (userRole?.toLowerCase() || 'learner') as 'admin' | 'faculty' | 'instructor' | 'student' | 'learner';
  const isFacultyOrAdmin = currentRole === 'faculty' || currentRole === 'instructor' || currentRole === 'admin';
  const isLearner = !isFacultyOrAdmin;
  const targetCourseId = courseId || 'crs_cs101';
  const expectedContainerKey = `${targetCourseId}::${resourceLinkId || ''}`;

  // Direct Topic Launch: When launched from a specific Brightspace assessment topic, automatically route directly to that assessment
  useEffect(() => {
    if (isLoading) return;
    if (!assignmentId) {
      setLoadedAssignmentId(null);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setLoadedAssignmentId(null);

    fetch(`/compiler/api/assignments/${assignmentId}`, {
      cache: 'no-store',
      signal: controller.signal,
      headers: {
        'x-user-id': userId || (isFacultyOrAdmin ? 'usr_faculty' : 'usr_student_alice'),
        'x-user-role': isFacultyOrAdmin ? 'FACULTY' : 'LEARNER'
      }
    })
      .then(async res => {
        if (!res.ok) return null;
        return res.json().catch(() => null);
      })
      .then((asg: Assignment | null) => {
        if (cancelled) return;
        if (asg && asg.id) {
          if (isFacultyOrAdmin) {
            setSelectedAssignmentForResults(asg);
          } else {
            setSelectedAssignmentForSolver(asg);
          }
        }
        setLoadedAssignmentId(assignmentId);
      })
      .catch(err => {
        if (cancelled || err?.name === 'AbortError') return;
        console.warn('[MainApp] Direct assessment load error:', err);
        setLoadedAssignmentId(assignmentId);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isLoading, assignmentId, isFacultyOrAdmin, userId]);

  // Clear faculty-only states whenever the role is learner
  useEffect(() => {
    if (isLearner) {
      setSelectedAssignmentForResults(null);
      if (currentView === 'set-assignment' || currentView === 'admin' || currentView === 'create-problem') {
        setCurrentView('course');
      }
    }
  }, [isLearner, currentView]);

  // Fetch available courses for this user once LTI context is ready
  useEffect(() => {
    if (isLoading) return;
    const controller = new AbortController();
    fetch('/compiler/api/courses', {
      cache: 'no-store',
      signal: controller.signal,
      headers: {
        'x-user-id': userId || (isFacultyOrAdmin ? 'usr_faculty' : 'usr_student_alice'),
        'x-user-role': isFacultyOrAdmin ? (currentRole === 'admin' ? 'ADMIN' : 'FACULTY') : 'LEARNER'
      }
    })
      .then(async res => {
        if (!res.ok) return [];
        return res.json().catch(() => []);
      })
      .then(courses => {
        if (Array.isArray(courses)) {
          setAvailableCourses(courses);
        }
      })
      .catch(err => {
        if (err?.name !== 'AbortError') {
          console.warn('[MainApp] Courses load warning:', err);
        }
      });
    return () => controller.abort();
  }, [isLoading, userId, isFacultyOrAdmin, currentRole]);

  // Dynamically synchronize active course from Brightspace launch context once LTI context is resolved
  useEffect(() => {
    if (isLoading) return;
    const seq = ++courseReqSeqRef.current;
    const controller = new AbortController();

    setLoadedCourseId(null);
    setActiveContainer(null);
    setLoadedContainerKey(null);
    setCourseAssignments([]);

    setActiveCourse({
      id: targetCourseId,
      title: courseTitle || 'Loading Course...',
      ltiContextId: 'd2l_course_ctx'
    });

    // Fetch full course data from API
    fetch(`/compiler/api/courses/${targetCourseId}`, {
      cache: 'no-store',
      signal: controller.signal,
      headers: {
        'x-user-id': userId || (isFacultyOrAdmin ? 'usr_faculty' : 'usr_student_alice'),
        'x-user-role': isFacultyOrAdmin ? 'FACULTY' : 'LEARNER'
      }
    })
      .then(async res => {
        if (!res.ok) return null;
        return res.json().catch(() => null);
      })
      .then(data => {
        if (seq !== courseReqSeqRef.current) return;
        if (data && data.id) {
          setActiveCourse({
            id: data.id,
            title: data.name || data.title || courseTitle || 'Brightspace Course',
            code: data.code,
            term: data.term,
            facultyId: data.facultyId,
            ltiContextId: data.ltiContextId
          });
        } else if (courseTitle) {
          setActiveCourse(prev => ({ ...prev, id: targetCourseId, title: courseTitle }));
        } else {
          setActiveCourse(prev => ({
            ...prev,
            id: targetCourseId,
            title: targetCourseId === 'crs_cs101'
              ? 'CS101: Introduction to Programming & Algorithms'
              : 'Brightspace Course'
          }));
        }
        setLoadedCourseId(targetCourseId);
      })
      .catch(err => {
        if (seq !== courseReqSeqRef.current || err?.name === 'AbortError') return;
        console.warn('[MainApp] Course load warning:', err);
        setActiveCourse(prev => ({
          ...prev,
          id: targetCourseId,
          title: courseTitle || (targetCourseId === 'crs_cs101' ? 'CS101: Introduction to Programming & Algorithms' : 'Brightspace Course')
        }));
        setLoadedCourseId(targetCourseId);
      });

    return () => controller.abort();
  }, [isLoading, targetCourseId, courseTitle, userId, isFacultyOrAdmin]);

  // Load course assignments (no-store + sequence guard)
  const loadCourseAssignments = useCallback(async () => {
    if (isLoading || loadedCourseId !== targetCourseId) return;
    const seq = ++assignmentsReqSeqRef.current;
    try {
      const res = await fetch(`/compiler/api/assignments?courseId=${encodeURIComponent(targetCourseId)}`, {
        cache: 'no-store',
        headers: {
          'x-user-id': userId || (isFacultyOrAdmin ? 'usr_faculty' : 'usr_student_alice'),
          'x-user-role': isFacultyOrAdmin ? 'FACULTY' : 'LEARNER'
        }
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => []);
      if (seq === assignmentsReqSeqRef.current && Array.isArray(data)) {
        setCourseAssignments(data);
      }
    } catch (err) {
      console.warn('[MainApp] Assignments load warning:', err);
    }
  }, [isLoading, loadedCourseId, targetCourseId, userId, isFacultyOrAdmin]);

  // Load containers for this course / LTI resource link (no-store + sequence guard)
  const loadContainers = useCallback(async () => {
    if (isLoading || loadedCourseId !== targetCourseId) return;
    const seq = ++containerReqSeqRef.current;
    const resLinkId = resourceLinkId || '';
    const resLinkTitle = resourceLinkTitle || '';
    const url = `/compiler/api/containers?courseId=${encodeURIComponent(targetCourseId)}&resourceLinkId=${encodeURIComponent(resLinkId)}&title=${encodeURIComponent(resLinkTitle)}`;

    try {
      const res = await fetch(url, {
        cache: 'no-store',
        headers: {
          'x-user-id': userId || (isFacultyOrAdmin ? 'usr_faculty' : 'usr_student_alice'),
          'x-user-role': isFacultyOrAdmin ? (currentRole === 'admin' ? 'ADMIN' : 'FACULTY') : 'LEARNER'
        }
      });
      const data = res.ok ? await res.json().catch(() => null) : null;
      if (seq !== containerReqSeqRef.current) return;

      if (data && data.container) {
        setActiveContainer(data.container);
        if (Array.isArray(data.allContainers) && data.allContainers.length > 0) {
          setCourseContainers(data.allContainers);
        } else {
          setCourseContainers([data.container]);
        }
      } else if (Array.isArray(data) && data.length > 0) {
        setCourseContainers(data);
        setActiveContainer(prev => (prev && data.some((c: AssessmentContainer) => c.id === prev.id)) ? prev : data[0]);
      }
      setLoadedContainerKey(expectedContainerKey);
    } catch (err) {
      if (seq !== containerReqSeqRef.current) return;
      console.warn('[MainApp] Containers load warning:', err);
      setLoadedContainerKey(expectedContainerKey);
    }
  }, [isLoading, loadedCourseId, targetCourseId, resourceLinkId, resourceLinkTitle, userId, isFacultyOrAdmin, currentRole, expectedContainerKey]);

  useEffect(() => {
    if (!isLoading && loadedCourseId === targetCourseId) {
      loadCourseAssignments();
      loadContainers();
    }
  }, [isLoading, loadedCourseId, targetCourseId, loadCourseAssignments, loadContainers]);

  const handleSelectQuestion = (question: Question) => {
    setSelectedQuestion(question);
    setCurrentView('problems');
  };

  const handleSelectQuestionById = (qId: string) => {
    const cleanId = String(qId).trim();
    const numId = cleanId.replace('q_sql_', '');
    const q = 
      questions.find(item => item.id === cleanId || item.id === `q_sql_${cleanId}` || item.id === numId || item.id.replace('q_sql_', '') === numId) ||
      sampleQuestions.find(item => item.id === cleanId || item.id === `q_sql_${cleanId}` || item.id === numId || item.id.replace('q_sql_', '') === numId);

    if (q) {
      setSelectedQuestion(q);
      setCurrentView('problems');
      setSelectedProfileUserId(null);
    }
  };

  const handleBackToProblems = () => {
    setSelectedQuestion(null);
  };

  const navTabBase =
    'flex items-center gap-1.5 lg:gap-2 font-semibold text-xs lg:text-[13px] xl:text-sm px-2.5 lg:px-3.5 xl:px-4 py-1.5 lg:py-2 rounded-lg transition-all whitespace-nowrap cursor-pointer';
  const navTabIdle =
    'text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-white dark:hover:bg-slate-800';

  const renderNavigation = () => (
    <nav
      className="relative z-50 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 mb-3 sm:mb-4 rounded-xl shadow-sm overflow-hidden"
    >
      {/* Tier 1: Brand Header & User Badges */}
      <div className="px-3 sm:px-4 lg:px-5 py-2 lg:py-2.5 flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2 lg:gap-2.5 min-w-0">
          <div className="cursor-pointer shrink-0" onClick={() => setCurrentView('course')}>
            <Code2 className="text-blue-600 dark:text-blue-400 w-[18px] h-[18px] lg:w-5 lg:h-5" />
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <span 
              onClick={() => setCurrentView('course')}
              className="text-xs sm:text-sm lg:text-[15px] xl:text-base font-bold text-slate-900 dark:text-white cursor-pointer tracking-tight whitespace-nowrap"
            >
              EduTech Compiler
            </span>
            <span className="text-slate-400 dark:text-slate-600 shrink-0">•</span>
            <span
              className="text-[11px] sm:text-xs lg:text-sm text-slate-700 dark:text-slate-300 font-semibold truncate max-w-[200px] sm:max-w-[260px] lg:max-w-md xl:max-w-xl"
              title={activeCourse.title}
            >
              {activeCourse.title}
            </span>
          </div>
        </div>

        {/* User Badges */}
        <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
          <StreakWidget 
            userId={userId || (isFacultyOrAdmin ? 'usr_faculty' : 'usr_student_alice')}
            userRole={isFacultyOrAdmin ? (currentRole === 'admin' ? 'ADMIN' : 'FACULTY') : 'LEARNER'}
            onOpenProfile={() => setSelectedProfileUserId(userId || (isFacultyOrAdmin ? 'usr_faculty' : 'usr_student_alice'))}
          />

          <button
            type="button"
            onClick={() => setIsEditorSettingsOpen(true)}
            title="Editor Settings"
            className="h-8 w-8 lg:h-9 lg:w-9 flex items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shadow-2xs shrink-0 cursor-pointer"
          >
            <Settings className="w-[15px] h-[15px] lg:w-4 lg:h-4" />
          </button>

          <ThemeToggle />
          
          <button
            type="button"
            onClick={() => setSelectedProfileUserId(userId || (isFacultyOrAdmin ? 'usr_faculty' : 'usr_student_alice'))}
            className="h-8 lg:h-9 px-2.5 lg:px-3 rounded-md text-[10px] lg:text-xs font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-400 dark:border-emerald-700/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-all inline-flex items-center gap-1.5 cursor-pointer shadow-2xs tracking-wider"
            title="Click to view Learner Profile & Coding Analytics"
          >
            <div className="w-3.5 h-3.5 lg:w-4 lg:h-4 rounded-full bg-emerald-600 text-white font-black text-[8px] lg:text-[9px] flex items-center justify-center">
              {isFacultyOrAdmin ? 'T' : 'A'}
            </div>
            <span>{currentRole.toUpperCase()}</span>
          </button>
        </div>
      </div>

      {/* Tier 2: Clean Navigation Tabs Bar */}
      <div className="px-2 sm:px-3 lg:px-4 py-1.5 lg:py-2 bg-slate-100/90 dark:bg-slate-950/40 flex items-center gap-1 lg:gap-1.5 overflow-x-auto no-scrollbar">
        <button
          onClick={() => {
            setCurrentView('course');
            setSelectedAssignmentForSolver(null);
            setSelectedAssignmentForResults(null);
            setWorkspaceRefreshKey(k => k + 1);
          }}
          className={`${navTabBase} ${
            currentView === 'course'
              ? 'bg-blue-600 text-white shadow-xs font-semibold'
              : navTabIdle
          }`}
        >
          <Layers className="w-[13px] h-[13px] xl:w-[15px] xl:h-[15px]" />
          <span>Workspace</span>
        </button>

        {isFacultyOrAdmin && (
          <button
            onClick={() => {
              setCurrentView('set-assignment');
              setSelectedAssignmentForSolver(null);
              setSelectedAssignmentForResults(null);
              setSelectedQuestion(null);
            }}
            className={`${navTabBase} ${
              currentView === 'set-assignment'
                ? 'bg-blue-600 text-white shadow-xs font-semibold'
                : navTabIdle
            }`}
          >
            <PlusCircle className="w-[13px] h-[13px] xl:w-[15px] xl:h-[15px]" />
            <span>Set Assessment</span>
          </button>
        )}

        <button
          onClick={() => { setCurrentView('problems'); setSelectedQuestion(null); }}
          className={`${navTabBase} ${
            currentView === 'problems'
              ? 'bg-blue-600 text-white shadow-xs font-semibold'
              : navTabIdle
          }`}
        >
          <BookOpen className="w-[13px] h-[13px] xl:w-[15px] xl:h-[15px]" />
          <span>Library</span>
        </button>

        <button
          onClick={() => setCurrentView('compiler')}
          className={`${navTabBase} ${
            currentView === 'compiler'
              ? 'bg-blue-600 text-white shadow-xs font-semibold'
              : navTabIdle
          }`}
        >
          <Code2 className="w-[13px] h-[13px] xl:w-[15px] xl:h-[15px]" />
          <span>Free Code</span>
        </button>

        <button
          onClick={() => setCurrentView('data-science')}
          className={`${navTabBase} ${
            currentView === 'data-science'
              ? 'bg-emerald-600 text-white shadow-xs font-semibold'
              : navTabIdle
          }`}
        >
          <BarChart3 className="w-[13px] h-[13px] xl:w-[15px] xl:h-[15px]" />
          <span>Data Science</span>
        </button>
        
        <button
          onClick={() => { setCurrentView('community'); setSelectedQuestion(null); }}
          className={`${navTabBase} ${
            currentView === 'community'
              ? 'bg-blue-600 text-white shadow-xs font-semibold'
              : navTabIdle
          }`}
        >
          <MessageSquare className="w-[13px] h-[13px] xl:w-[15px] xl:h-[15px]" />
          <span>Community</span>
        </button>

        {currentRole === 'admin' && (
          <button
            onClick={() => setCurrentView('admin')}
            className={`${navTabBase} ${
              currentView === 'admin'
                ? 'bg-blue-600 text-white shadow-xs font-semibold'
                : navTabIdle
            }`}
          >
            <Settings className="w-[13px] h-[13px] xl:w-[15px] xl:h-[15px]" />
            <span>Admin</span>
          </button>
        )}
      </div>
    </nav>
  );

  const pageBgClass = "relative min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors duration-200";

  // Render Course-scoped Workspace with Parent Container -> Child Assessments Architecture
  const renderCourseWorkspace = () => {
    // 1. Strict Learner View Isolation: Learner should NEVER see Faculty Results
    if (isLearner) {
      if (selectedAssignmentForSolver) {
        return (
          <LearnerAssignmentSolver
            assignment={selectedAssignmentForSolver}
            learnerId={userId || 'usr_student_alice'}
            onBack={() => {
              setSelectedAssignmentForSolver(null);
              setWorkspaceRefreshKey(k => k + 1);
            }}
            onOpenCommunity={(qId, title) => {
              setCommunityQuestionId(qId);
              setCommunityQuestionTitle(title);
              setCurrentView('community');
            }}
            isDirectLaunch={Boolean(assignmentId)}
          />
        );
      }

      // Resolve active container dynamically from LTI context or database
      const currentContainer: AssessmentContainer = activeContainer || {
        id: resourceLinkId ? `cnt_${resourceLinkId.replace(/[^a-zA-Z0-9_-]/g, '_')}` : 'cnt_cs101_default',
        courseId: activeCourse.id,
        name: resourceLinkTitle || 'Assessments',
        description: 'Course assessment container',
        createdBy: 'usr_faculty',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      return (
        <div className="space-y-4">
          <LearnerContainerView
            container={currentContainer}
            course={activeCourse}
            learnerId={userId || 'usr_student_alice'}
            refreshTrigger={workspaceRefreshKey}
            onSelectAssessment={asg => setSelectedAssignmentForSolver(asg)}
          />
        </div>
      );
    }

    // 2. Faculty / Admin View
    // If an assessment is explicitly opened for faculty results review
    if (selectedAssignmentForResults && isFacultyOrAdmin) {
      return (
        <FacultyResults
          assignment={selectedAssignmentForResults}
          onBack={() => {
            setSelectedAssignmentForResults(null);
            setWorkspaceRefreshKey(k => k + 1);
          }}
          isDirectLaunch={Boolean(assignmentId)}
        />
      );
    }

    // If an assessment is opened for solver preview by faculty or student
    if (selectedAssignmentForSolver) {
      return (
        <LearnerAssignmentSolver
          assignment={selectedAssignmentForSolver}
          learnerId={userId || (isFacultyOrAdmin ? 'usr_faculty' : 'usr_student_alice')}
          onBack={() => {
            setSelectedAssignmentForSolver(null);
            setWorkspaceRefreshKey(k => k + 1);
          }}
          isDirectLaunch={Boolean(assignmentId)}
        />
      );
    }

    // 3. Resolve active container dynamically from LTI context or database
    const currentContainer: AssessmentContainer = activeContainer || {
      id: resourceLinkId ? `cnt_${resourceLinkId.replace(/[^a-zA-Z0-9_-]/g, '_')}` : 'cnt_cs101_default',
      courseId: activeCourse.id,
      name: resourceLinkTitle || 'Programming',
      description: 'Course assessment container',
      createdBy: 'usr_faculty',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    // 4. Faculty Workspace View -> Dynamic Container Assessment Management
    return (
      <div className="space-y-4">
        <ContainerManager
          container={currentContainer}
          course={activeCourse}
          refreshTrigger={workspaceRefreshKey}
          onViewResults={asg => setSelectedAssignmentForResults(asg)}
          onSetAssignment={() => setCurrentView('set-assignment')}
          onContainerUpdated={async () => {
            await Promise.all([loadContainers(), loadCourseAssignments()]);
            setWorkspaceRefreshKey(k => k + 1);
          }}
        />
      </div>
    );
  };

  const renderContent = () => {
    const isDirectAssignmentPending = Boolean(assignmentId) && loadedAssignmentId !== assignmentId;
    const isCourseContextPending =
      loadedCourseId !== targetCourseId || loadedContainerKey !== expectedContainerKey;
    const showContextLoader =
      isLoading ||
      isDirectAssignmentPending ||
      ((currentView === 'course' || currentView === 'set-assignment') && isCourseContextPending) ||
      isWorkspaceRefreshing;

    if (showContextLoader) {
      return (
        <div className="min-h-screen bg-slate-100/70 dark:bg-slate-950 flex flex-col items-center justify-center p-4">
          <div className="w-9 h-9 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mb-3" />
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
            {isWorkspaceRefreshing ? 'Updating course assessments...' : 'Loading course & assessments...'}
          </p>
        </div>
      );
    }

    let mainView;
    switch (currentView) {
      case 'course':
        mainView = renderCourseWorkspace();
        break;

      case 'set-assignment':
        mainView = (
          <div className="w-full">
            <SetAssignment
              course={activeCourse}
              containerId={activeContainer?.id}
              containerName={activeContainer?.name}
              onAssignmentCreated={async () => {
                setIsWorkspaceRefreshing(true);
                setCurrentView('course');
                try {
                  await Promise.all([loadCourseAssignments(), loadContainers()]);
                  setWorkspaceRefreshKey(k => k + 1);
                } finally {
                  setIsWorkspaceRefreshing(false);
                }
              }}
              onCancel={() => setCurrentView('course')}
            />
          </div>
        );
        break;

      case 'create-problem':
        mainView = (
          <div className="max-w-6xl mx-auto">
            <FacultyPage 
              initialMode={facultyPageMode} 
              onBack={() => setCurrentView('problems')} 
            />
          </div>
        );
        break;

      case 'compiler':
        mainView = <CodeCompiler />;
        break;

      case 'data-science':
        mainView = <DataScienceNotebook />;
        break;
        
      case 'problems':
        mainView = selectedQuestion ? (
          <QuestionSolver 
            question={selectedQuestion} 
            onBack={handleBackToProblems}
            onOpenCommunity={(qId, title) => {
              setCommunityQuestionId(qId);
              setCommunityQuestionTitle(title);
              setCurrentView('community');
            }}
          />
        ) : (
          <QuestionBrowser 
            onSelectQuestion={handleSelectQuestion} 
            onCreateProblem={() => {
              setFacultyPageMode('create');
              setCurrentView('create-problem');
            }}
            onImportProblem={() => {
              setFacultyPageMode('import');
              setCurrentView('create-problem');
            }}
            isFacultyOrAdmin={isFacultyOrAdmin}
          />
        );
        break;

      case 'community':
        mainView = (
          <CourseCommunity
            course={activeCourse}
            userId={userId || (isFacultyOrAdmin ? 'usr_faculty' : 'usr_student_alice')}
            userRole={isFacultyOrAdmin ? (currentRole === 'admin' ? 'ADMIN' : 'FACULTY') : 'LEARNER'}
            initialQuestionId={communityQuestionId}
            initialQuestionTitle={communityQuestionTitle}
            onOpenProfile={(authorId) => setSelectedProfileUserId(authorId)}
            onSelectQuestion={handleSelectQuestionById}
          />
        );
        break;
        
      case 'admin':
        mainView = <AdminPage />;
        break;
        
      default:
        mainView = renderCourseWorkspace();
        break;
    }

    const isSolvingAssessment = Boolean(selectedAssignmentForSolver);
    const isDirectLaunch = Boolean(assignmentId);
    const isWideView = currentView === 'community' || currentView === 'set-assignment' || currentView === 'compiler' || currentView === 'data-science' || isSolvingAssessment || Boolean(selectedAssignmentForResults);

    return (
      <div className={pageBgClass}>
        <div className="relative z-10 max-w-[1600px] mx-auto w-full px-3 sm:px-5 lg:px-7 py-3 lg:py-4">
          {isDirectLaunch ? (
            <div className="relative z-50 flex items-center justify-between py-2 lg:py-2.5 px-3 sm:px-4 lg:px-5 mb-3 sm:mb-4 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl shadow-sm">
              <div className="flex items-center gap-2 lg:gap-2.5">
                <Code2 className="text-blue-600 dark:text-blue-400 w-5 h-5" />
                <span className="font-bold text-sm lg:text-base text-slate-900 dark:text-white">EduTech Compiler</span>
                <span className="text-slate-400 text-xs">•</span>
                <span className="text-xs lg:text-sm text-slate-700 dark:text-slate-300 font-semibold">{activeCourse.title}</span>
              </div>
              <div className="flex items-center gap-2">
                <StreakWidget 
                  userId={userId || (isFacultyOrAdmin ? 'usr_faculty' : 'usr_student_alice')}
                  userRole={isFacultyOrAdmin ? (currentRole === 'admin' ? 'ADMIN' : 'FACULTY') : 'LEARNER'}
                  onOpenProfile={() => setSelectedProfileUserId(userId || (isFacultyOrAdmin ? 'usr_faculty' : 'usr_student_alice'))}
                />
                <button
                  type="button"
                  onClick={() => setIsEditorSettingsOpen(true)}
                  title="Editor Settings"
                  className="h-8 w-8 lg:h-9 lg:w-9 flex items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shadow-2xs shrink-0 cursor-pointer"
                >
                  <Settings className="w-[15px] h-[15px] lg:w-4 lg:h-4" />
                </button>
                <ThemeToggle />
                <span className={`inline-flex items-center h-8 lg:h-9 px-2.5 lg:px-3 text-[11px] lg:text-xs font-bold rounded-full border ${isFacultyOrAdmin ? 'bg-emerald-50 text-emerald-800 border-emerald-400 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800' : 'bg-blue-50 text-blue-800 border-blue-400 dark:bg-blue-950/40 dark:text-blue-400 dark:border-blue-800'}`}>
                  {isFacultyOrAdmin ? 'FACULTY' : 'LEARNER'}
                </span>
              </div>
            </div>
          ) : (
            !isSolvingAssessment && renderNavigation()
          )}
          {mainView}
        </div>
      </div>
    );
  };

  return (
    <>
      {renderContent()}
      {!selectedAssignmentForSolver && !Boolean(assignmentId) && <DevRoleSwitcher />}
      <LearnerProfileDrawer
        userId={selectedProfileUserId}
        courseId={activeCourse.id}
        isOpen={Boolean(selectedProfileUserId)}
        onClose={() => setSelectedProfileUserId(null)}
        onSelectQuestion={handleSelectQuestionById}
      />
      <EditorSettingsModal
        isOpen={isEditorSettingsOpen}
        onClose={() => setIsEditorSettingsOpen(false)}
        preferences={preferences}
        onUpdate={updatePreference}
        resolvedTheme={resolvedTheme}
        setSystemTheme={setTheme}
      />
      <Toaster 
        position="bottom-right" 
        toastOptions={{
          className: 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-800 rounded-lg shadow-lg text-sm font-medium',
          duration: 4000,
        }}
      />
    </>
  );
}
