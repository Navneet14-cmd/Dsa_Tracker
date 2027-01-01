import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { createProblem, daysFromNow, prisma, registerUser, TestUser } from './helpers';
import { fakeUpstream } from './fakeUpstream';
import { dayKey } from '../src/lib/dates';

let up: ReturnType<typeof fakeUpstream>;
let app: ReturnType<typeof createApp>;
let user: TestUser;
const call = (method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, body?: object) => request(app)[method](path).set(user.auth).send(body);
const logs = () => prisma.problem.findMany({ where: { userId: user.id }, include: { attempts: true, revisions: true, topics: { include: { topic: true } } }, orderBy: { leetcodeNumber: 'asc' } });

beforeEach(async () => {
  up = fakeUpstream();
  app = createApp({ authRateLimitMax: 10_000, sync: up.sync, syncRateLimitMax: 10_000 });
  user = await registerUser();
});
afterEach(() => vi.useRealTimers());

describe('settings', () => {
  it('saves usernames, clears them, and rejects bad ones', async () => {
    const res = await call('patch', '/settings', { leetcodeUsername: ' ann ', githubUsername: 'ann-gh' });
    expect(res.body.settings).toMatchObject({ leetcodeUsername: 'ann', githubUsername: 'ann-gh', timeZone: 'Asia/Kolkata' });
    expect((await call('patch', '/settings', { githubUsername: 'not a name!' })).status).toBe(400);
    expect((await call('patch', '/settings', { leetcodeUsername: '' })).body.settings.leetcodeUsername).toBeNull();
  });
  it('adds repos from links without duplicates and keeps users apart', async () => {
    const res = await call('post', '/settings/repos', { repo: 'https://github.com/Ann-gh/Sol.git' });
    expect(res.body.repo.fullName).toBe('Ann-gh/Sol');
    expect((await call('post', '/settings/repos', { repo: 'ann-gh/sol' })).status).toBe(409);
    expect((await call('post', '/settings/repos', { repo: 'nonsense' })).status).toBe(400);
    const other = await registerUser();
    expect((await request(app).delete(`/settings/repos/${res.body.repo.id}`).set(other.auth)).status).toBe(404);
    expect((await call('delete', `/settings/repos/${res.body.repo.id}`)).status).toBe(200);
  });
});

describe('LeetCode sync', () => {
  beforeEach(() => call('patch', '/settings', { leetcodeUsername: 'ann' }));

  it('imports solves with empty details, records re-solves, and never duplicates', async () => {
    up.state.submissions = [
      { id: '3', slug: 'two-sum', at: daysFromNow(-1) },
      { id: '2', slug: 'fizz-buzz', at: daysFromNow(-4) },
      { id: '1', slug: 'two-sum', at: daysFromNow(-4) },
    ];
    const first = await call('post', '/sync');
    expect(first.body.results).toEqual([{ source: 'leetcode', ok: true, error: null, added: 2, reattempts: 1 }]);
    const again = await call('post', '/sync');
    expect(again.body.results[0]).toMatchObject({ added: 0, reattempts: 0 });

    const [two, fizz] = await logs();
    expect(two).toMatchObject({ leetcodeNumber: 1, source: 'LEETCODE', timeTakenMins: null, confidence: null, solvedAlone: null, difficulty: 'EASY' });
    expect(two.topics.map((t) => t.topic.name).sort()).toEqual(['Array', 'Hash Table']);
    expect(two.attempts).toHaveLength(1);
    expect(two.attempts[0]).toMatchObject({ source: 'LEETCODE', timeTakenMins: null, confidence: null });
    expect(fizz.attempts).toHaveLength(0);

    const progress = (await call('get', '/dashboard/progress')).body.data;
    expect(progress).toMatchObject({ solvedAlonePct: null, avgConfidence: null, needsDetailsCount: 2, avgTimeByDifficulty: { easy: null, overall: null } });
    expect(progress.difficultyStats.total).toBe(2);
    expect((await call('get', '/problems?needsDetails=true')).body.pagination.total).toBe(2);
  });

  it('treats a manual log on the same day as the same solve', async () => {
    const at = daysFromNow(-3);
    await createProblem(user, { leetcodeNumber: 1, title: 'Two Sum', dateSolved: at, confidence: 4 });
    up.state.submissions = [{ id: '1', slug: 'two-sum', at }];
    expect((await call('post', '/sync')).body.results[0]).toMatchObject({ added: 0, reattempts: 0 });
    const [p] = await logs();
    expect(p).toMatchObject({ confidence: 4, source: 'MANUAL' });
    expect(p.attempts).toHaveLength(0);
  });

  it('does not bring back a deleted entry', async () => {
    up.state.submissions = [{ id: '1', slug: 'two-sum', at: daysFromNow(-1) }];
    await call('post', '/sync');
    await call('delete', `/problems/${(await logs())[0].id}`);
    await call('post', '/sync');
    expect(await logs()).toHaveLength(0);
  });

  it('two syncs at once add each solve once', async () => {
    up.state.submissions = [{ id: '1', slug: 'two-sum', at: daysFromNow(-1) }, { id: '2', slug: 'fizz-buzz', at: daysFromNow(-1) }];
    await Promise.all([call('post', '/sync'), call('post', '/sync'), call('post', '/sync')]);
    expect(await logs()).toHaveLength(2);
  });

  it('reports errors and keeps the last good stats', async () => {
    await call('post', '/sync');
    up.state.offline = true;
    const res = await call('post', '/sync');
    expect(res.body.results[0]).toMatchObject({ ok: false, error: expect.stringMatching(/Couldn't reach LeetCode/) });
    const data = (await call('get', '/sync/leetcode')).body;
    expect(data).toMatchObject({ username: 'ann', data: { solved: { all: 10, easy: 6, medium: 3, hard: 1 } }, lastSuccessAt: expect.any(String), lastError: expect.any(String) });
    up.state.offline = false;
    await call('patch', '/settings', { leetcodeUsername: 'nobody' });
    expect((await call('get', '/sync/leetcode')).body.data).toBeNull();
    expect((await call('post', '/sync')).body.results[0].error).toMatch(/no public LeetCode profile called "nobody"/);
  });

  it('never sends credentials', async () => {
    await call('post', '/sync');
    for (const r of up.state.requests) expect(Object.keys(r.headers).map((h) => h.toLowerCase())).not.toEqual(expect.arrayContaining(['cookie']));
  });

  it('lets details be filled in later, including on a re-solve', async () => {
    up.state.submissions = [{ id: '2', slug: 'two-sum', at: daysFromNow(-1) }, { id: '1', slug: 'two-sum', at: daysFromNow(-3) }];
    await call('post', '/sync');
    const [p] = await logs();
    expect((await call('patch', `/problems/${p.id}`, { timeTakenMins: 12, confidence: null, solvedAlone: true })).status).toBe(200);
    const res = await call('patch', `/problems/${p.id}/attempts/${p.attempts[0].id}`, { timeTakenMins: 6, confidence: 5, solvedAlone: true });
    expect(res.body.attempt).toMatchObject({ timeTakenMins: 6, confidence: 5 });
    expect((await logs())[0]).toMatchObject({ timeTakenMins: 12, confidence: 5 });
  });
});

describe('GitHub sync', () => {
  it('stores repos, commits and daily activity', async () => {
    await call('patch', '/settings', { githubUsername: 'ann-gh' });
    up.state.githubCommits = [
      { sha: 'b', message: 'Second\n\nbody', at: daysFromNow(0).toISOString(), repo: 'ann-gh/one' },
      { sha: 'a', message: 'First', at: daysFromNow(-1).toISOString(), repo: 'ann-gh/one' },
    ];
    expect((await call('post', '/sync', { sources: ['github'] })).body.results[0]).toMatchObject({ source: 'github', ok: true });
    const { data } = (await call('get', '/sync/github')).body;
    expect(data).toMatchObject({ username: 'ann-gh', stars: 4, totalCommits: 2, languages: [{ name: 'Python', repos: 1 }] });
    expect(data.commits[0]).toMatchObject({ message: 'Second', repo: 'ann-gh/one' });
    expect(data.activity).toHaveLength(30);
    expect(data.activity.at(-1).count).toBe(1);
  });
});

describe('NeetCode 150', () => {
  const list = async () => (await call('get', '/lists/neetcode-150')).body;

  it('works out status from the log, matching entries by number', async () => {
    await createProblem(user, { leetcodeNumber: 1, confidence: 4 });
    await createProblem(user, { leetcodeNumber: 217, confidence: 1 });
    const body = await list();
    expect(body.summary).toMatchObject({ solved: 2, total: 150, needsRevision: 1, easy: { solved: 2, total: 28 }, medium: { solved: 0, total: 101 }, hard: { solved: 0, total: 21 } });
    expect(body.topics).toHaveLength(18);
    expect(body.topics[0]).toEqual({ name: 'Arrays & Hashing', solved: 2, total: 9 });
    expect(body.nextUp).toMatchObject({ title: 'Valid Anagram', status: 'not_started', neetcodeUrl: 'https://neetcode.io/problems/is-anagram' });
  });

  it('marks a premium problem solved by hand, once', async () => {
    const p = (await list()).problems.find((x: { leetcodeNumber: number }) => x.leetcodeNumber === 271);
    expect(p).toMatchObject({ isPremium: true, neetcodeUrl: expect.any(String) });
    expect((await call('post', `/lists/neetcode-150/problems/${p.id}/solve`)).body.outcome).toBe('created');
    expect((await call('post', `/lists/neetcode-150/problems/${p.id}/solve`)).body.outcome).toBe('already');
    expect((await list()).problems.find((x: { id: string }) => x.id === p.id)).toMatchObject({ status: 'solved', needsDetails: true });
    expect((await call('get', '/dashboard/today?tz=Asia/Kolkata')).body.data.solved).toBe(1);
  });

  it('bulk-adds past solves with no date, off the streak, with reviews spread out', async () => {
    await call('patch', '/settings', { syncedReviews: 'ALL' });
    const ids = (await list()).problems.slice(0, 20).map((p: { id: string }) => p.id);
    const res = await call('post', '/lists/neetcode-150/bulk-solved', { ids });
    expect(res.body).toMatchObject({ added: 20, alreadyLogged: 0 });
    expect((await call('post', '/lists/neetcode-150/bulk-solved', { ids })).body).toMatchObject({ added: 0, alreadyLogged: 20 });
    const all = await logs();
    expect(all.every((p) => p.dateSolved === null && p.source === 'PAST')).toBe(true);
    const perDay = new Map<string, number>();
    for (const p of all) for (const r of p.revisions) { const k = dayKey(r.scheduledFor, 'Asia/Kolkata'); perDay.set(k, (perDay.get(k) ?? 0) + 1); }
    expect(perDay.size).toBe(7);
    expect(Math.max(...perDay.values())).toBe(3);
    const d = (await call('get', '/dashboard/progress')).body.data;
    expect(d.streak).toEqual({ current: 0, longest: 0, lastSolvedDate: null });
    expect(d.heatmap.every((h: { count: number }) => h.count === 0)).toBe(true);
    expect((await call('get', '/problems')).body.pagination.total).toBe(20);
    expect((await call('get', '/revisions/upcoming')).status).toBe(200);
  });

  it('404s for an unknown list', async () => expect((await call('get', '/lists/nope')).status).toBe(404));
});

describe('solution repos', () => {
  const add = (repo: string) => call('post', '/settings/repos', { repo });
  const at = (days: number) => daysFromNow(days).toISOString();

  it('marks problems solved from NeetCode sync commits', async () => {
    up.state.repos['ann-gh/nc'] = [
      { sha: 's3', message: 'Add: two-integer-sum - submission-2', at: at(-1) },
      { sha: 's2', message: 'Add: two-integer-sum - submission-1', at: at(-5) },
      { sha: 's1', message: 'Add: two-integer-sum - submission-0', at: at(-5) },
      { sha: 's0', message: 'Initial commit', at: at(-6) },
    ];
    await add('ann-gh/nc');
    expect((await call('post', '/sync')).body.results[0]).toMatchObject({ source: 'repos', ok: true, added: 1, reattempts: 1 });
    const body = (await call('get', '/lists/neetcode-150')).body;
    expect(body.problems.find((p: { leetcodeNumber: number }) => p.leetcodeNumber === 1).status).toBe('solved');
    expect((await call('get', '/settings')).body.repos[0]).toMatchObject({ kind: 'neetcode', solvesFound: 3, lastError: null });
    // Only the new commit is read next time.
    up.state.repos['ann-gh/nc'].unshift({ sha: 's4', message: 'Add: is-anagram - submission-0', at: at(0) });
    expect((await call('post', '/sync')).body.results[0]).toMatchObject({ added: 1, reattempts: 0 });
  });

  it('shows a clear error for a missing repo', async () => {
    await add('ann-gh/gone');
    expect((await call('post', '/sync')).body.results[0]).toMatchObject({ ok: false, error: expect.stringMatching(/Couldn't find the public repo/) });
  });

  it('logs takeUforward-only problems with no LeetCode number', async () => {
    up.state.repos['ann-gh/tuf'] = [{ sha: 't1', message: 'Sync 237. Left Rotate Array by K Places [DSA] (TUFHub)', at: at(-1) }];
    await add('ann-gh/tuf');
    await call('post', '/sync');
    const [p] = await logs();
    expect(p).toMatchObject({ title: 'Left Rotate Array by K Places', leetcodeNumber: null, difficulty: null });
    for (const path of ['/problems', '/dashboard/progress', '/dashboard/patterns', '/revisions/upcoming', '/home', '/problems/' + p.id]) expect((await call('get', path)).status).toBe(200);
    for (const path of ['/ai/weakness-analysis', '/ai/study-plan']) expect((await call('post', path, { minutesAvailable: 60 })).status).toBe(200);
  });
});

describe('Commit45', () => {
  // Day 3, 10:00 IST
  const day3 = new Date('2027-01-03T04:30:00Z');
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: day3 });
    user = await registerUser();
  });
  const paste = async (day: number, text: string) => {
    const { problems } = (await call('post', '/commit45/parse', { text })).body;
    return call('put', `/commit45/days/${day}`, {
      problems: problems.map((p: { title: string; url: string | null; match: { catalogProblemId: string } | null }) => ({ title: p.title, url: p.url, catalogProblemId: p.match?.catalogProblemId ?? null })),
    });
  };
  const today = "Majority Element-I\nKadane's Algorithm\nLeft Rotate Array by K Places\nTwo Sum";

  it('matches pasted names and supports problems with no LeetCode version', async () => {
    const parsed = (await call('post', '/commit45/parse', { text: today })).body.problems;
    expect(parsed.map((p: { match: { leetcodeNumber: number } | null }) => p.match?.leetcodeNumber ?? null)).toEqual([169, 53, null, 1]);
    const { summary, days } = (await paste(3, today)).body;
    expect(summary).toMatchObject({ day: 3, totalDays: 45, points: 0, today: { entered: 4, solved: 0 }, daysWithoutProblems: [1, 2] });
    expect(days[2].problems[2]).toMatchObject({ title: 'Left Rotate Array by K Places', leetcodeNumber: null });
  });

  it('still works when LeetCode is unreachable', async () => {
    up.state.offline = true;
    const res = await call('post', '/commit45/parse', { text: 'Some Brand New Problem' });
    expect(res.body).toMatchObject({ lookupFailed: true, problems: [{ title: 'Some Brand New Problem', match: null }] });
  });

  it('refuses days that are still locked', async () => {
    expect((await call('put', '/commit45/days/4', { problems: [] })).body.message).toMatch(/unlocks on 2027-01-04/);
    expect((await call('put', '/commit45/days/46', { problems: [] })).status).toBe(400);
  });

  it('ticks by hand with the right points and logs the solve; unticking undoes it', async () => {
    const { days } = (await paste(3, today)).body;
    const [a, , tufOnly] = days[2].problems;
    let res = await call('patch', `/commit45/problems/${a.id}`, { solved: true });
    expect(res.body.summary).toMatchObject({ points: 20, streak: 1, today: { solved: 1 } });
    await call('patch', `/commit45/problems/${tufOnly.id}`, { solved: true });
    expect((await logs()).map((p) => p.title)).toEqual(['Majority Element', 'Left Rotate Array by K Places']);
    res = await call('patch', `/commit45/problems/${a.id}`, { solved: false });
    expect(res.body.summary.points).toBe(20);
    expect(await logs()).toHaveLength(1);

    // Missed day: 15 today, or 20 when it really was solved on the day.
    const old = (await paste(1, 'Two Sum\nFizz Buzz')).body.days[0].problems;
    expect((await call('patch', `/commit45/problems/${old[0].id}`, { solved: true })).body.summary.points).toBe(35);
    expect((await call('patch', `/commit45/problems/${old[1].id}`, { solved: true, solvedOn: '2027-01-01' })).body.summary.points).toBe(55);
    expect((await call('patch', `/commit45/problems/${old[1].id}`, { solved: false })).body.summary.missed).toBe(1);
    expect((await call('patch', `/commit45/problems/${old[1].id}`, { solved: true, solvedOn: '2026-12-31' })).status).toBe(400);
  });

  it('a LeetCode solve only suggests; it never ticks', async () => {
    await paste(3, today);
    await call('patch', '/settings', { leetcodeUsername: 'ann' });
    up.state.submissions = [{ id: '9', slug: 'two-sum', at: day3 }];
    await call('post', '/sync');
    const p = (await call('get', '/commit45')).body.days[2].problems[3];
    expect(p).toMatchObject({ title: 'Two Sum', solvedAt: null, suggestedAt: day3.toISOString(), points: 0 });
    // A solve from before it unlocked is not a hint.
    expect((await call('get', '/commit45')).body.days[2].problems[0].suggestedAt).toBeNull();
  });

  it('a TUFHub commit ticks it, whether pasted before or after the sync', async () => {
    up.state.repos['ann-gh/tuf'] = [
      { sha: 't2', message: "Sync Kadane's Algorithm [DSA] (TUFHub)", at: '2027-01-03T04:00:00Z' },
      { sha: 't1', message: 'Sync Majority Element-I [DSA] (TUFHub)', at: '2027-01-03T03:00:00Z' },
    ];
    await call('post', '/settings/repos', { repo: 'ann-gh/tuf' });
    await paste(3, 'Majority Element-I');
    await call('post', '/sync');
    expect((await call('get', '/commit45')).body.summary).toMatchObject({ solved: 1, points: 20 });
    const res = await paste(3, today);
    expect(res.body.summary).toMatchObject({ solved: 2, points: 40 });
  });

  it('keeps ticks when a day is edited and protects ticked problems', async () => {
    const { days } = (await paste(3, 'Two Sum\nFizz Buzz')).body;
    await call('patch', `/commit45/problems/${days[2].problems[0].id}`, { solved: true });
    expect((await paste(3, 'Fizz Buzz')).body.message).toMatch(/already ticked/);
    expect((await paste(3, 'Two Sum\nMajority Element-I')).body.summary).toMatchObject({ solved: 1, today: { entered: 2 } });
  });

  it('home brings everything together', async () => {
    await paste(3, today);
    await createProblem(user, { leetcodeNumber: 217, needsRevision: true });
    await prisma.revision.updateMany({ where: { problem: { userId: user.id } }, data: { scheduledFor: new Date(day3.getTime() - 1000) } });
    const home = (await call('get', '/home')).body;
    expect(home.commit45).toMatchObject({ day: 3, problems: expect.arrayContaining([expect.objectContaining({ title: 'Two Sum' })]) });
    expect(home.reviews).toMatchObject({ due: 1, pendingDates: [expect.any(String)] });
    expect(home.neetcode).toMatchObject({ solved: 1, total: 150, nextUp: { title: 'Valid Anagram' } });
    expect(home.leetcode).toMatchObject({ username: null, solved: null });
    expect(home.github).toMatchObject({ username: null });
  });

  it("keeps one user's challenge away from another", async () => {
    const { days } = (await paste(3, 'Two Sum')).body;
    const other = await registerUser();
    expect((await request(app).patch(`/commit45/problems/${days[2].problems[0].id}`).set(other.auth).send({ solved: true })).status).toBe(404);
    expect((await request(app).get('/commit45').set(other.auth)).body.summary.solved).toBe(0);
  });
});
