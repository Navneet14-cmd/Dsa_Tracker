import type { Revision } from '@prisma/client';
import { nextInterval } from './srs';

export const PROBLEM_STATUSES = ['not_started', 'solved', 'needs_revision', 'mastered'] as const;
export type ProblemStatus = (typeof PROBLEM_STATUSES)[number];

export const LOW_CONFIDENCE_MAX = 2;

interface Logged {
  confidence: number | null;
  revisions: Pick<Revision, 'completed' | 'scheduledFor' | 'completedAt' | 'intervalDays' | 'rating'>[];
}

/**
 * Status of a problem, worked out from the log:
 *  needs_revision - a review is due, or confidence is 1-2
 *  mastered       - the last review graduated off the ladder and none is pending
 *  solved         - logged, neither of the above
 */
export function problemStatus(p: Logged | null | undefined, now = new Date()): ProblemStatus {
  if (!p) return 'not_started';
  const pending = p.revisions.filter((r) => !r.completed);
  if (pending.some((r) => r.scheduledFor <= now)) return 'needs_revision';
  if (p.confidence !== null && p.confidence <= LOW_CONFIDENCE_MAX) return 'needs_revision';
  const last = p.revisions
    .filter((r) => r.completed && r.completedAt)
    .sort((a, b) => b.completedAt!.getTime() - a.completedAt!.getTime())[0];
  if (pending.length === 0 && last && nextInterval(last.intervalDays, last.rating ?? 'GOOD') === null) return 'mastered';
  return 'solved';
}

export const needsDetails = (p: { timeTakenMins: number | null; confidence: number | null; solvedAlone: boolean | null }) =>
  p.timeTakenMins === null || p.confidence === null || p.solvedAlone === null;

/** Prisma filter matching `needsDetails`. */
export const NEEDS_DETAILS_WHERE = {
  OR: [{ timeTakenMins: null }, { confidence: null }, { solvedAlone: null }],
};
