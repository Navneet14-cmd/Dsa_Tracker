import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { createProblem, daysFromNow, prisma, registerUser, TestUser } from './helpers';
import { fakeUpstream } from './fakeUpstream';
import { challengeDay, challengePhase } from '../src/services/commit45';
import { wantsReviews } from '../src/services/solves';

let up: ReturnType<typeof fakeUpstream>;
let app: ReturnType<typeof createApp>;
let user: TestUser;
const call = (method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, body?: object) => request(app)[method](path).set(user.auth).send(body);
const reviewed = async () =>
  (await prisma.problem.findMany({ where: { userId: user.id }, include: { revisions: true }, orderBy: { title: 'asc' } })).map((p) => {
    expect(p.needsRevision).toBe(p.revisions.length === 1);
    return [p.title, p.revisions.length === 1];
  });

beforeEach(async () => {
  up = fakeUpstream();
  app = createApp({ sync: up.sync, authRateLimitMax: 10_000, syncRateLimitMax: 10_000 });
  user = await registerUser();
});

describe('"Add synced solves to reviews"', () => {
  it('defaults to medium and hard, with unknown difficulty as medium', async () => {
    expect((await call('get', '/settings')).body.settings).toMatchObject({ syncedReviews: 'MEDIUM_HARD', dailyReviewLimit: 5 });
    const answers = (s: 'ALL' | 'MEDIUM_HARD' | 'NONE') => (['EASY', 'MEDIUM', 'HARD', null] as const).map((d) => wantsReviews(s, d));
    expect(answers('ALL')).toEqual([true, true, true, true]);
    expect(answers('MEDIUM_HARD')).toEqual([false, true, true, true]);
    expect(answers('NONE')).toEqual([false, false, false, false]);
    for (const bad of [{ syncedReviews: 'SOME' }, { dailyReviewLimit: 0 }, { dailyReviewLimit: 51 }, { dailyReviewLimit: 2.5 }]) expect((await call('patch', '/settings', bad)).status).toBe(400);
  });

  it.each([
    ['ALL', [true, true, true]],
    ['MEDIUM_HARD', [false, true, true]],
    ['NONE', [false, false, false]],
  ] as const)('%s applies to LeetCode and solution repos', async (syncedReviews, [easy, medium, unknown]) => {
    await call('patch', '/settings', { syncedReviews, leetcodeUsername: 'ann' });
    up.state.submissions = [{ id: '1', slug: 'two-sum', at: daysFromNow(-1) }, { id: '2', slug: 'maximum-subarray', at: daysFromNow(-1) }];
    up.state.repos['ann-gh/tuf'] = [{ sha: 't', message: 'Sync Left Rotate Array by K Places [DSA] (TUFHub)', at: daysFromNow(-1).toISOString() }];
    await call('post', '/settings/repos', { repo: 'ann-gh/tuf' });
    await call('post', '/sync');
    expect(await reviewed()).toEqual([['Left Rotate Array by K Places', unknown], ['Maximum Subarray', medium], ['Two Sum', easy]]);
  });

  it('applies to NeetCode ticks and bulk-select, and everything still counts as solved', async () => {
    const problems = (await call('get', '/lists/neetcode-150')).body.problems as { id: string; difficulty: string }[];
    const pick = (d: string, n: number) => problems.filter((p) => p.difficulty === d)[n].id;
    await call('post', `/lists/neetcode-150/problems/${pick('EASY', 0)}/solve`);
    await call('post', `/lists/neetcode-150/problems/${pick('MEDIUM', 0)}/solve`);
    await call('post', '/lists/neetcode-150/bulk-solved', { ids: [pick('EASY', 1), pick('HARD', 0)] });
    expect((await reviewed()).filter(([, r]) => r)).toHaveLength(2);

    const list = (await call('get', '/lists/neetcode-150')).body;
    expect(list.summary).toMatchObject({ solved: 4, easy: { solved: 2 }, medium: { solved: 1 }, hard: { solved: 1 } });
    expect(list.problems.filter((p: { status: string }) => p.status === 'solved')).toHaveLength(4);
    expect((await call('get', '/home')).body.neetcode.solved).toBe(4);
    expect((await call('get', '/dashboard/progress')).body.data.difficultyStats).toEqual({ easy: 2, medium: 1, hard: 1, total: 4 });
    expect((await call('get', '/dashboard/today?tz=Asia/Kolkata')).body.data.solved).toBe(2);
    expect((await call('get', '/problems')).body.pagination.total).toBe(4);
  });

  // The day only exists while the challenge runs (1 Jan - 14 Feb 2027).
  it.runIf(challengePhase(new Date()) === 'live')('applies to Commit45 ticks, which still score', async () => {
    const { problems } = (await call('post', '/commit45/parse', { text: 'Two Sum\nMaximum Subarray' })).body;
    const { days } = (await call('put', `/commit45/days/${challengeDay(new Date())}`, { problems: problems.map((p: { title: string; match: { catalogProblemId: string } }) => ({ title: p.title, catalogProblemId: p.match.catalogProblemId })) })).body;
    for (const p of days.at(-1).problems) await call('patch', `/commit45/problems/${p.id}`, { solved: true });
    expect(await reviewed()).toEqual([['Maximum Subarray', true], ['Two Sum', false]]);
    expect((await call('get', '/commit45')).body.summary).toMatchObject({ solved: 2, points: 40 });
  });

  it('leaves manual logs and existing reviews alone', async () => {
    await call('patch', '/settings', { syncedReviews: 'NONE' });
    await createProblem(user, { title: 'Manual easy', difficulty: 'EASY', needsRevision: true });
    await createProblem(user, { title: 'Manual hard', difficulty: 'HARD', needsRevision: false });
    expect(await reviewed()).toEqual([['Manual easy', true], ['Manual hard', false]]);
  });
});

describe('daily review limit', () => {
  const overdue = async (n: number, difficulty = 'MEDIUM') => {
    for (let i = 0; i < n; i++) {
      const p = await createProblem(user, { title: `P${i}`, difficulty, needsRevision: true });
      await prisma.revision.updateMany({ where: { problemId: p.id }, data: { scheduledFor: daysFromNow(-1 - i) } });
    }
  };
  const due = async () => (await call('get', '/revisions/due')).body;
  const home = async () => (await call('get', '/home')).body.reviews;

  it('asks for the limit, most overdue first, and counts down as reviews are done', async () => {
    await overdue(8);
    const first = await due();
    expect(first).toMatchObject({ limit: 5, completedToday: 0, remainingToday: 5 });
    expect(first.revisions.map((r: { problem: { title: string } }) => r.problem.title)).toEqual(['P7', 'P6', 'P5', 'P4', 'P3', 'P2', 'P1', 'P0']);
    expect(await home()).toMatchObject({ due: 5, backlog: 8, limit: 5, next: [{ problem: { title: 'P7' } }, {}, {}] });

    for (const r of first.revisions.slice(0, 4)) await call('post', `/revisions/${r.id}/complete`, { rating: 'good' });
    expect(await home()).toMatchObject({ due: 1, backlog: 4, remainingToday: 1, next: [{ problem: { title: 'P3' } }] });
    await call('post', `/revisions/${first.revisions[4].id}/complete`, { rating: 'good' });
    expect(await home()).toMatchObject({ due: 0, backlog: 3, next: [] });
    expect((await due()).revisions).toHaveLength(3); // still there for "show more"

    await call('patch', '/settings', { dailyReviewLimit: 7 });
    expect(await home()).toMatchObject({ due: 2 });
  });

  it("doesn't count yesterday's reviews", async () => {
    await overdue(6);
    const { revisions } = await due();
    await prisma.revision.update({ where: { id: revisions[0].id }, data: { completed: true, completedAt: daysFromNow(-1) } });
    expect(await home()).toMatchObject({ due: 5, completedToday: 0 });
  });

  it('removes pending Easy reviews only, for this user only', async () => {
    const other = await registerUser();
    await createProblem(other, { difficulty: 'EASY', needsRevision: true });
    await overdue(2, 'EASY');
    await overdue(1, 'HARD');
    const done = (await due()).revisions.find((r: { problem: { difficulty: string } }) => r.problem.difficulty === 'EASY');
    await call('post', `/revisions/${done.id}/complete`, { rating: 'good' });
    expect((await call('get', '/settings')).body.easyPendingReviews).toBe(2);
    expect((await call('delete', '/revisions/easy')).body.removed).toBe(2);
    expect((await call('get', '/settings')).body.easyPendingReviews).toBe(0);
    const left = await prisma.revision.findMany({ where: { problem: { userId: user.id } }, include: { problem: true } });
    expect(left.map((r) => [r.problem.difficulty, r.completed]).sort()).toEqual([['EASY', true], ['HARD', false]]);
    expect((await call('get', '/dashboard/progress')).body.data.difficultyStats.total).toBe(3);
    expect(await prisma.revision.count({ where: { problem: { userId: other.id }, completed: false } })).toBe(1);
  });
});
