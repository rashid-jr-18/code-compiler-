import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function normalizeOutput(out: string): string {
  if (!out) return '';
  const trimmed = out.trim().replace(/\r\n/g, '\n').replace(/\s+$/gm, '');
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      const normalizedArray = parsed.map(item => {
        if (Array.isArray(item)) {
          return [...item].sort((a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b))));
        }
        return item;
      });
      if (normalizedArray.every(item => Array.isArray(item))) {
        normalizedArray.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
      }
      return JSON.stringify(normalizedArray);
    }
    return JSON.stringify(parsed);
  } catch {
    return trimmed;
  }
}


export function isDataScienceQuestion(
  q?: { category?: string; tags?: string[] } | null
): boolean {
  if (!q) return false;
  const hay = `${q.category || ''} ${(q.tags || []).join(' ')}`.toLowerCase();
  return (
    hay.includes('data science') ||
    hay.includes('machine learning') ||
    /\bml\b/.test(hay) ||
    hay.includes('deep learning') ||
    hay.includes('pandas') ||
    hay.includes('numpy') ||
    hay.includes('matplotlib') ||
    hay.includes('scikit') ||
    hay.includes('analytics')
  );
}

/**
 * Resolves the effective due date for an assessment, honoring per-learner due-date extensions.
 * Never shortens an assessment below its global due date.
 */
export function getEffectiveDueDateInfo(
  assignmentDueDate: Date | string,
  extendedDueDate?: Date | string | null,
  nowMs: number = Date.now()
): {
  effectiveDueDate: Date;
  isExtended: boolean;
  isPastDue: boolean;
} {
  const baseDate = new Date(assignmentDueDate);
  const extDate = extendedDueDate ? new Date(extendedDueDate) : null;
  const hasValidExt = Boolean(extDate && !Number.isNaN(extDate.getTime()));

  const baseMs = baseDate.getTime();
  const extMs = extDate ? extDate.getTime() : NaN;
  const useExtended =
    hasValidExt &&
    !Number.isNaN(extMs) &&
    (Number.isNaN(baseMs) || extMs > baseMs);

  const effectiveDueDate = useExtended && extDate ? extDate : baseDate;
  const effMs = effectiveDueDate.getTime();
  const isPastDue = !Number.isNaN(effMs) && nowMs > effMs;

  return {
    effectiveDueDate,
    isExtended: Boolean(useExtended),
    isPastDue
  };
}

/**
 * Computes normalized attempt limits and remaining re-attempts for an assignment learner.
 */
export function getAttemptSummary(
  assignment?: { maxAttempts?: number } | null,
  learnerRecord?: {
    status?: string;
    attemptsUsed?: number;
    extraAttemptsGranted?: number;
  } | null
): {
  maxAttempts: number;
  attemptsUsed: number;
  attemptsRemaining: number;
  canReattempt: boolean;
  reattemptsAllowed: number;
} {
  const baseMax = Number(assignment?.maxAttempts);
  const cleanBase = Number.isFinite(baseMax) && baseMax >= 1 ? Math.floor(baseMax) : 1;
  const extra = Math.max(0, Math.floor(Number(learnerRecord?.extraAttemptsGranted) || 0));
  const maxAttempts = cleanBase + extra;

  const isSubmittedStatus =
    learnerRecord?.status === 'SUBMITTED' ||
    learnerRecord?.status === 'REVIEWED' ||
    learnerRecord?.status === 'EXPORTED';

  const recordedUsed = Number(learnerRecord?.attemptsUsed);
  const attemptsUsed =
    Number.isFinite(recordedUsed) && recordedUsed >= 0
      ? Math.floor(recordedUsed)
      : isSubmittedStatus
      ? 1
      : 0;

  const attemptsRemaining = Math.max(0, maxAttempts - attemptsUsed);

  return {
    maxAttempts,
    attemptsUsed,
    attemptsRemaining,
    canReattempt: isSubmittedStatus && attemptsRemaining > 0,
    reattemptsAllowed: Math.max(0, cleanBase - 1)
  };
}
