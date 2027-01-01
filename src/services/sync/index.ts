import { Prisma, SolutionRepo, User } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { byLeetCodeSlug, byNeetCodeSlug, byTufTitle, slugify } from '../catalog';
import { challengeDay, COMMIT45 } from '../commit45';
import { recordSolve, SolveOutcome } from '../solves';
import type { GithubClient } from './github';
import type { LeetCodeClient, LeetCodeProfile } from './leetcode';
import { solvesFromCommits } from './repos';

export const SYNC_SOURCES = ['leetcode', 'github', 'repos'] as const;
export type SyncSource = (typeof SYNC_SOURCES)[number];

export interface SyncResult {
  source: SyncSource;
  ok: boolean;
  error: string | null;
  added: number;
  reattempts: number;
}

const publicMessage = (err: unknown) => {
  // Only our own errors are written for users; log the rest.
  if (err instanceof Error && 'statusCode' in err) return err.message;
  console.error('[Sync]', err);
  return 'Sync failed on the server. See the server log.';
};

export function createSyncService(clients: { leetcode: LeetCodeClient; github: GithubClient }) {
  const { leetcode, github } = clients;

  async function saveState(userId: string, source: string, patch: { data?: Prisma.InputJsonValue; error: string | null }) {
    const now = new Date();
    const values = {
      lastAttemptAt: now,
      lastError: patch.error,
      ...(patch.error ? {} : { lastSuccessAt: now }),
      ...(patch.data !== undefined ? { data: patch.data } : {}),
    };
    await prisma.syncState.upsert({
      where: { userId_source: { userId, source } },
      update: values,
      create: { userId, source, ...values },
    });
  }

  const tally = (outcomes: SolveOutcome[]) => ({
    added: outcomes.filter((o) => o === 'created').length,
    reattempts: outcomes.filter((o) => o === 'attempt').length,
  });

  async function syncLeetCode(user: User): Promise<SyncResult> {
    const outcomes: SolveOutcome[] = [];
    let error: string | null = null;
    try {
      const profile: LeetCodeProfile = await leetcode.profile(user.leetcodeUsername!);
      // Oldest first, so the first solve becomes the entry and later ones attempts.
      for (const s of [...profile.recent].sort((a, b) => a.solvedAt.getTime() - b.solvedAt.getTime())) {
        const handled = await prisma.solveEvent.findUnique({
          where: { userId_source_externalId: { userId: user.id, source: 'LEETCODE', externalId: s.id } },
          select: { id: true },
        });
        if (handled) continue;
        const catalog = await byLeetCodeSlug(s.titleSlug, leetcode);
        if (!catalog) continue;
        outcomes.push(
          await prisma.$transaction((tx) =>
            recordSolve(tx, { userId: user.id, timeZone: user.timeZone, catalog, at: s.solvedAt, source: 'LEETCODE', externalId: s.id }),
          ),
        );
      }
      await saveState(user.id, 'leetcode', { data: profile as unknown as Prisma.InputJsonValue, error: null });
    } catch (err) {
      error = publicMessage(err);
      await saveState(user.id, 'leetcode', { error });
    }
    return { source: 'leetcode', ok: !error, error, ...tally(outcomes) };
  }

  async function syncGithub(user: User): Promise<SyncResult> {
    let error: string | null = null;
    try {
      const data = await github.summary(user.githubUsername!, user.timeZone);
      await saveState(user.id, 'github', { data: data as unknown as Prisma.InputJsonValue, error: null });
    } catch (err) {
      error = publicMessage(err);
      await saveState(user.id, 'github', { error });
    }
    return { source: 'github', ok: !error, error, added: 0, reattempts: 0 };
  }

  /** A TUFHub commit means takeUforward accepted it, so it ticks Commit45 too. */
  async function tickCommit45(userId: string, catalogProblemId: string, title: string, at: Date | null) {
    if (!at || challengeDay(at) < 1 || challengeDay(at) > COMMIT45.totalDays) return;
    const open = await prisma.challengeProblem.findMany({ where: { userId, challenge: COMMIT45.slug, solvedAt: null } });
    const ids = open
      .filter((p) => (p.catalogProblemId === catalogProblemId || slugify(p.title) === slugify(title)) && p.day <= challengeDay(at))
      .map((p) => p.id);
    if (ids.length) await prisma.challengeProblem.updateMany({ where: { id: { in: ids } }, data: { solvedAt: at } });
  }

  async function syncRepo(user: User, repo: SolutionRepo): Promise<{ outcomes: SolveOutcome[]; error: string | null }> {
    const outcomes: SolveOutcome[] = [];
    try {
      const commits = await github.repoCommits(repo.fullName, repo.lastCommitSha);
      const solves = solvesFromCommits(commits);
      for (const s of solves) {
        const catalog = s.kind === 'neetcode' ? await byNeetCodeSlug(s.name, leetcode) : await byTufTitle(s.name, slugify(s.name), leetcode);
        outcomes.push(
          await prisma.$transaction((tx) =>
            recordSolve(tx, {
              userId: user.id,
              timeZone: user.timeZone,
              catalog,
              at: s.at,
              source: 'GITHUB_REPO',
              externalId: `${repo.fullName.toLowerCase()}@${s.sha}`,
            }),
          ),
        );
        if (s.kind === 'tufhub') await tickCommit45(user.id, catalog.id, s.name, s.at);
      }
      await prisma.solutionRepo.updateMany({
        where: { id: repo.id },
        data: {
          kind: solves.at(-1)?.kind ?? repo.kind,
          // Only moves on once every commit before it has been handled.
          lastCommitSha: commits.at(-1)?.sha ?? repo.lastCommitSha,
          solvesFound: { increment: solves.length },
          lastSyncedAt: new Date(),
          lastError: null,
        },
      });
      return { outcomes, error: null };
    } catch (err) {
      const error = publicMessage(err);
      await prisma.solutionRepo.updateMany({ where: { id: repo.id }, data: { lastError: error } });
      return { outcomes, error };
    }
  }

  async function syncRepos(user: User): Promise<SyncResult> {
    const outcomes: SolveOutcome[] = [];
    const errors: string[] = [];
    for (const repo of await prisma.solutionRepo.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } })) {
      const r = await syncRepo(user, repo);
      outcomes.push(...r.outcomes);
      if (r.error) errors.push(`${repo.fullName}: ${r.error}`);
    }
    return { source: 'repos', ok: errors.length === 0, error: errors.join(' ') || null, ...tally(outcomes) };
  }

  async function run(userId: string, sources: readonly SyncSource[]): Promise<SyncResult[]> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return [];
    const results: SyncResult[] = [];
    if (sources.includes('leetcode') && user.leetcodeUsername) results.push(await syncLeetCode(user));
    if (sources.includes('github') && user.githubUsername) results.push(await syncGithub(user));
    if (sources.includes('repos') && (await prisma.solutionRepo.count({ where: { userId } })) > 0) results.push(await syncRepos(user));
    return results;
  }

  // One sync per user at a time; a second request waits its turn.
  const queues = new Map<string, Promise<unknown>>();
  function syncUser(userId: string, sources: readonly SyncSource[] = SYNC_SOURCES): Promise<SyncResult[]> {
    const next = (queues.get(userId) ?? Promise.resolve()).catch(() => {}).then(() => run(userId, sources));
    queues.set(userId, next);
    const clear = () => {
      if (queues.get(userId) === next) queues.delete(userId);
    };
    next.then(clear, clear);
    return next;
  }

  async function syncEveryone() {
    const users = await prisma.user.findMany({
      where: { OR: [{ leetcodeUsername: { not: null } }, { githubUsername: { not: null } }, { solutionRepos: { some: {} } }] },
      select: { id: true },
    });
    for (const { id } of users) {
      const results = await syncUser(id);
      for (const r of results) if (!r.ok) console.warn(`[Sync] ${r.source}: ${r.error}`);
    }
  }

  return { leetcode, github, syncUser, syncEveryone };
}

export type SyncService = ReturnType<typeof createSyncService>;

/** Syncs everyone shortly after start and then every `minutes`. Returns a stop function. */
export function startSyncSchedule(sync: SyncService, minutes: number): () => void {
  if (minutes <= 0) return () => {};
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await sync.syncEveryone();
    } catch (err) {
      console.error('[Sync] Scheduled sync failed:', err);
    } finally {
      running = false;
    }
  };
  const first = setTimeout(tick, 10_000);
  const timer = setInterval(tick, minutes * 60_000);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
