import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { NEEDS_DETAILS_WHERE } from '../services/status';
import { reviewAllowance } from '../services/revisionService';
import { loadList } from '../services/lists';
import { loadCommit45 } from './commit45Controller';
import { loadSettings } from './settingsController';
import type { GithubSummary } from '../services/sync/github';
import type { LeetCodeProfile } from '../services/sync/leetcode';

/**
 * GET /home - everything the home screen and the phone's reminders need in one
 * request, so it can be cached as one piece for offline use.
 */
export const getHome = async (req: Request, res: Response) => {
  const userId = req.userId!;
  const now = new Date();
  const [{ settings, repos, sync }, commit45, neetcode, due, pending, needsDetails, states, allowance] = await Promise.all([
    loadSettings(userId),
    loadCommit45(userId, now),
    loadList(userId, 'neetcode-150', now).catch(() => null), // not seeded yet
    prisma.revision.findMany({
      where: { completed: false, scheduledFor: { lte: now }, problem: { userId } },
      orderBy: { scheduledFor: 'asc' },
      select: { id: true, scheduledFor: true, problem: { select: { title: true, leetcodeNumber: true, difficulty: true } } },
    }),
    prisma.revision.findMany({
      where: { completed: false, problem: { userId } },
      orderBy: { scheduledFor: 'asc' },
      select: { scheduledFor: true },
      take: 200,
    }),
    prisma.problem.count({ where: { userId, ...NEEDS_DETAILS_WHERE } }),
    prisma.syncState.findMany({ where: { userId } }),
    reviewAllowance(userId, now),
  ]);
  const data = (source: string) => states.find((s) => s.source === source)?.data ?? null;
  const lc = data('leetcode') as unknown as LeetCodeProfile | null;
  const gh = data('github') as unknown as GithubSummary | null;

  res.json({
    status: 'success',
    generatedAt: now,
    commit45: { ...commit45.summary, problems: commit45.summary.phase === 'live' ? (commit45.days.at(-1)?.problems ?? []) : [] },
    // `due` is what's asked for today; `backlog` is everything overdue.
    reviews: {
      due: Math.min(due.length, allowance.remainingToday),
      backlog: due.length,
      ...allowance,
      next: due.slice(0, Math.min(3, allowance.remainingToday)),
      pendingDates: pending.map((r) => r.scheduledFor),
    },
    leetcode: {
      username: settings.leetcodeUsername,
      solved: lc?.solved ?? null,
      streak: lc?.streak ?? null,
      lastSolve: lc?.recent?.[0] ?? null,
      ...sync.leetcode,
    },
    neetcode: neetcode && { ...neetcode.summary, nextUp: neetcode.nextUp },
    github: {
      username: settings.githubUsername,
      totalCommits: gh?.totalCommits ?? null,
      last7Days: gh ? gh.activity.slice(-7).reduce((n, d) => n + d.count, 0) : null,
      lastCommit: gh?.commits[0] ?? null,
      ...sync.github,
    },
    repos: repos.map(({ fullName, lastSyncedAt, lastError }) => ({ fullName, lastSyncedAt, lastError })),
    needsDetails,
  });
};
