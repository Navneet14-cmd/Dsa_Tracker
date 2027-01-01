import { Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { conflict, notFound } from '../lib/errors';
import { AddRepoSchema, SyncSchema, UpdateSettingsInput } from '../schemas/tracker';
import { countEasyPending } from '../services/revisionService';
import { IdParams } from '../schemas';
import type { SyncService } from '../services/sync';

const settingsSelect = { leetcodeUsername: true, githubUsername: true, timeZone: true, syncedReviews: true, dailyReviewLimit: true } as const;
const repoSelect = { id: true, fullName: true, kind: true, solvesFound: true, lastSyncedAt: true, lastError: true } as const;

export async function loadSettings(userId: string) {
  const [settings, repos, states, easyPendingReviews] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: settingsSelect }),
    prisma.solutionRepo.findMany({ where: { userId }, select: repoSelect, orderBy: { createdAt: 'asc' } }),
    prisma.syncState.findMany({
      where: { userId },
      select: { source: true, lastAttemptAt: true, lastSuccessAt: true, lastError: true },
    }),
    countEasyPending(userId),
  ]);
  if (!settings) throw notFound('User');
  return { settings, easyPendingReviews, repos, sync: Object.fromEntries(states.map(({ source, ...s }) => [source, s])) };
}

/** GET /settings */
export const getSettings = async (req: Request, res: Response) => {
  res.json({ status: 'success', ...(await loadSettings(req.userId!)) });
};

/** PATCH /settings */
export const updateSettings = async (req: Request, res: Response) => {
  const input = req.body as UpdateSettingsInput;
  const userId = req.userId!;
  const before = await prisma.user.findUnique({ where: { id: userId }, select: settingsSelect });
  if (!before) throw notFound('User');
  await prisma.user.update({ where: { id: userId }, data: input });
  // Stats of a different account must not linger under the new name.
  const changed = (a?: string | null, b?: string | null) => a !== undefined && (a ?? '').toLowerCase() !== (b ?? '').toLowerCase();
  const stale = [
    ...(changed(input.leetcodeUsername, before.leetcodeUsername) ? ['leetcode'] : []),
    ...(changed(input.githubUsername, before.githubUsername) ? ['github'] : []),
  ];
  if (stale.length) await prisma.syncState.deleteMany({ where: { userId, source: { in: stale } } });
  res.json({ status: 'success', ...(await loadSettings(userId)) });
};

/** POST /settings/repos */
export const addRepo = async (req: Request, res: Response) => {
  const { repo } = req.body as z.infer<typeof AddRepoSchema>;
  const userId = req.userId!;
  const existing = await prisma.solutionRepo.findFirst({ where: { userId, fullName: { equals: repo, mode: 'insensitive' } } });
  if (existing) throw conflict('That repo is already added.');
  const created = await prisma.solutionRepo.create({ data: { userId, fullName: repo }, select: repoSelect });
  res.status(201).json({ status: 'success', repo: created });
};

/** DELETE /settings/repos/:id - keeps the solves already imported from it. */
export const removeRepo = async (req: Request, res: Response) => {
  const { id } = req.params as IdParams;
  const { count } = await prisma.solutionRepo.deleteMany({ where: { id, userId: req.userId } });
  if (count === 0) throw notFound('Repo');
  res.json({ status: 'success', message: 'Repo removed' });
};

/** POST /sync { sources? } - sync now and report what was found. */
export const syncNow = (sync: SyncService) => async (req: Request, res: Response) => {
  const { sources } = req.body as z.infer<typeof SyncSchema>;
  const results = await sync.syncUser(req.userId!, sources);
  res.json({ status: 'success', results });
};

/** GET /sync/leetcode and /sync/github - the latest stats with their sync times. */
export const getSyncData = (source: 'leetcode' | 'github') => async (req: Request, res: Response) => {
  const [user, state] = await Promise.all([
    prisma.user.findUnique({ where: { id: req.userId }, select: settingsSelect }),
    prisma.syncState.findUnique({ where: { userId_source: { userId: req.userId!, source } } }),
  ]);
  res.json({
    status: 'success',
    username: (source === 'leetcode' ? user?.leetcodeUsername : user?.githubUsername) ?? null,
    data: state?.data ?? null,
    lastSuccessAt: state?.lastSuccessAt ?? null,
    lastError: state?.lastError ?? null,
  });
};
