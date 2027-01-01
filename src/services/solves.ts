/**
 * The one place outside solves enter the log. LeetCode, solution repos, list
 * ticks and Commit45 all call recordSolve, so the same solve seen by several of
 * them is stored once and every sync can be repeated safely.
 */
import { CatalogProblem, Difficulty, Prisma, SolveSource, SyncedReviews } from '@prisma/client';
import { unauthorized } from '../lib/errors';
import { addDays, addDaysToKey, DAY_MS, dayKey } from '../lib/dates';
import { taxonomyForTags } from './tags';
import { LADDER } from './srs';

type Tx = Prisma.TransactionClient;

/** At most this many first reviews are put on one day for imported/past solves. */
export const SPREAD_PER_DAY = 3;

export type SolveOutcome = 'created' | 'attempt' | 'already';

export interface SolveInput {
  userId: string;
  timeZone: string;
  catalog: CatalogProblem;
  /** When it was solved; null = some time in the past, date unknown. */
  at: Date | null;
  source: SolveSource;
  /** Identifies this solve at its source (submission id, commit, ...). */
  externalId: string;
}

/** Whether a solve from an automatic source gets reviews. Unknown difficulty counts as medium. */
export const wantsReviews = (setting: SyncedReviews, difficulty: Difficulty | null) =>
  setting === 'ALL' || (setting === 'MEDIUM_HARD' && difficulty !== 'EASY');

/** Serializes everything that adds to one user's log. */
export async function lockUser(tx: Tx, userId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
  if (rows.length === 0) throw unauthorized('User no longer exists');
}

/** The user's log entry for a known problem, also matching entries logged by number only. */
export const findLogged = (tx: Tx, userId: string, catalog: Pick<CatalogProblem, 'id' | 'leetcodeNumber'>) =>
  tx.problem.findFirst({
    where: {
      userId,
      OR: [
        { catalogProblemId: catalog.id },
        ...(catalog.leetcodeNumber !== null ? [{ leetcodeNumber: catalog.leetcodeNumber }] : []),
      ],
    },
    orderBy: { createdAt: 'asc' },
    include: { attempts: { select: { attemptedAt: true } } },
  });

/**
 * First day from tomorrow with fewer than `perDayLimit` reviews pending, so a
 * batch of old solves doesn't all come due together.
 */
async function spreadReviewDate(tx: Tx, userId: string, timeZone: string, perDayLimit: number, now: Date): Promise<Date> {
  const pending = await tx.revision.findMany({
    where: { completed: false, scheduledFor: { gt: now }, problem: { userId } },
    select: { scheduledFor: true },
  });
  const perDay = new Map<string, number>();
  for (const r of pending) {
    const key = dayKey(r.scheduledFor, timeZone);
    perDay.set(key, (perDay.get(key) ?? 0) + 1);
  }
  const today = dayKey(now, timeZone);
  let offset = 1;
  while ((perDay.get(addDaysToKey(today, offset)) ?? 0) >= perDayLimit) offset++;
  return addDays(now, offset);
}

export async function recordSolve(tx: Tx, input: SolveInput, now = new Date()): Promise<SolveOutcome> {
  const { userId, timeZone, catalog, at, source, externalId } = input;
  await lockUser(tx, userId);

  const key = { userId_source_externalId: { userId, source, externalId } };
  if (await tx.solveEvent.findUnique({ where: key, select: { id: true } })) return 'already';

  const existing = await findLogged(tx, userId, catalog);
  if (!existing) {
    const { topicIds, patternIds } = await taxonomyForTags(tx, catalog.tags);
    const { syncedReviews, dailyReviewLimit } = await tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: { syncedReviews: true, dailyReviewLimit: true },
    });
    const review = wantsReviews(syncedReviews, catalog.difficulty);
    const problem = await tx.problem.create({
      data: {
        userId,
        catalogProblemId: catalog.id,
        source,
        leetcodeNumber: catalog.leetcodeNumber,
        title: catalog.title,
        difficulty: catalog.difficulty,
        dateSolved: at,
        needsRevision: review,
        topics: { create: topicIds.map((topicId) => ({ topicId })) },
        patterns: { create: patternIds.map((patternId) => ({ patternId })) },
      },
    });
    if (review) {
      const fresh = at !== null && now.getTime() - at.getTime() < DAY_MS;
      const perDay = Math.min(SPREAD_PER_DAY, dailyReviewLimit);
      const scheduledFor = fresh ? addDays(now, LADDER[0]) : await spreadReviewDate(tx, userId, timeZone, perDay, now);
      await tx.revision.create({ data: { problemId: problem.id, scheduledFor, intervalDays: LADDER[0] } });
    }
    await tx.solveEvent.create({ data: { userId, source, externalId, solvedAt: at, problemId: problem.id, created: true } });
    return 'created';
  }

  if (!existing.catalogProblemId) {
    await tx.problem.update({ where: { id: existing.id }, data: { catalogProblemId: catalog.id } });
  }

  // Undated, or the same calendar day as a solve we already have: the same solve.
  const days = new Set(
    [existing.dateSolved, ...existing.attempts.map((a) => a.attemptedAt)]
      .filter((d): d is Date => d !== null)
      .map((d) => dayKey(d, timeZone)),
  );
  if (at === null || days.has(dayKey(at, timeZone))) {
    await tx.solveEvent.create({ data: { userId, source, externalId, solvedAt: at, problemId: existing.id } });
    return 'already';
  }

  // A real re-solve. Without a confidence score it can't rate a due review, so
  // the review stays in the queue.
  const attempt = await tx.problemAttempt.create({ data: { problemId: existing.id, attemptedAt: at, source } });
  await tx.solveEvent.create({ data: { userId, source, externalId, solvedAt: at, problemId: existing.id, attemptId: attempt.id } });
  return 'attempt';
}

/**
 * Takes back a tick: removes what that one event added, but never an entry that
 * has since gained details, reviews, attempts or another source.
 */
export async function undoSolve(tx: Tx, userId: string, source: SolveSource, externalId: string) {
  await lockUser(tx, userId);
  const event = await tx.solveEvent.findUnique({
    where: { userId_source_externalId: { userId, source, externalId } },
    include: { problem: { include: { attempts: true, revisions: true, events: true } }, attempt: true },
  });
  if (!event) return;
  await tx.solveEvent.delete({ where: { id: event.id } });
  if (event.attempt) {
    if (event.attempt.confidence === null) await tx.problemAttempt.delete({ where: { id: event.attempt.id } });
    return;
  }
  const p = event.problem;
  if (!event.created || !p) return;
  const untouched =
    p.attempts.length === 0 &&
    p.events.length === 1 &&
    p.revisions.every((r) => !r.completed) &&
    p.confidence === null &&
    p.timeTakenMins === null &&
    p.notes === null;
  if (untouched) await tx.problem.delete({ where: { id: p.id } });
}
