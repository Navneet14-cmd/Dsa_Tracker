import { describe, expect, it } from 'vitest';
import { NEETCODE_150 } from '../../src/data/neetcode150';
import { challengeDay, challengePhase, dateOfDay, parsePasted, pointsFor, summarize } from '../../src/services/commit45';
import { slugify, titleFromSlug } from '../../src/services/catalog';
import { problemStatus } from '../../src/services/status';
import { parseCommit, solvesFromCommits } from '../../src/services/sync/repos';

const DAY = 86_400_000;

describe('NeetCode 150 data', () => {
  const { problems } = NEETCODE_150;
  it('has 150 unique problems', () => {
    expect(problems).toHaveLength(150);
    for (const key of ['leetcodeNumber', 'leetcodeSlug', 'neetcodeSlug'] as const) expect(new Set(problems.map((p) => p[key])).size).toBe(150);
  });
  it('has the topic counts neetcode.io shows, in roadmap order', () => {
    const counts = new Map<string, number>();
    for (const p of problems) counts.set(p.topic, (counts.get(p.topic) ?? 0) + 1);
    // neetcode.io files Generate Parentheses under Backtracking, hence Stack 6 and Backtracking 10.
    expect([...counts]).toEqual([
      ['Arrays & Hashing', 9], ['Two Pointers', 5], ['Sliding Window', 6], ['Stack', 6], ['Binary Search', 7], ['Linked List', 11],
      ['Trees', 15], ['Heap / Priority Queue', 7], ['Backtracking', 10], ['Tries', 3], ['Graphs', 13], ['Advanced Graphs', 6],
      ['1-D Dynamic Programming', 12], ['2-D Dynamic Programming', 11], ['Greedy', 8], ['Intervals', 6], ['Math & Geometry', 8], ['Bit Manipulation', 7],
    ]);
    expect(problems.find((p) => p.leetcodeNumber === 22)!.topic).toBe('Backtracking');
  });
  it('has the difficulty split and LeetCode Premium problems', () => {
    const n = (d: string) => problems.filter((p) => p.difficulty === d).length;
    expect([n('EASY'), n('MEDIUM'), n('HARD')]).toEqual([28, 101, 21]);
    expect(problems.filter((p) => p.isPremium).map((p) => p.leetcodeNumber).sort((a, b) => a - b)).toEqual([252, 253, 261, 269, 271, 286, 323]);
  });
});

describe('Commit45 rules', () => {
  const ist = (s: string) => new Date(`${s}+05:30`);
  it('turns days over at 00:00 IST', () => {
    expect(challengeDay(ist('2026-12-31T23:59:59'))).toBe(0);
    expect(challengeDay(ist('2027-01-01T00:00:00'))).toBe(1);
    expect(challengeDay(ist('2027-02-14T23:59:59'))).toBe(45);
    expect(challengePhase(ist('2027-02-15T00:00:00'))).toBe('ended');
    expect(dateOfDay(45)).toBe('2027-02-14');
  });
  it('gives 20 points on the unlock day, 15 later, none outside the challenge', () => {
    expect(pointsFor(2, ist('2027-01-02T23:59:00'))).toBe(20);
    expect(pointsFor(2, ist('2027-01-03T00:00:00'))).toBe(15);
    expect(pointsFor(2, ist('2027-02-15T00:00:00'))).toBe(0);
    expect(pointsFor(2, null)).toBe(0);
  });
  it('summarizes today, missed problems, streak and points', () => {
    const rows = [
      { day: 1, solvedAt: ist('2027-01-01T10:00:00') },
      { day: 1, solvedAt: ist('2027-01-02T10:00:00') },
      { day: 1, solvedAt: null },
      ...[1, 2, 3, 4].map(() => ({ day: 3, solvedAt: null })),
    ];
    const s = summarize(rows, ist('2027-01-03T09:00:00'));
    expect(s).toMatchObject({ phase: 'live', day: 3, streak: 2, points: 35, missed: 1, daysWithoutProblems: [2], today: { entered: 4, solved: 0, done: false } });
    expect(summarize(rows, ist('2027-01-04T09:00:00')).streak).toBe(0);
  });
});

describe('pasting problems', () => {
  it('accepts names, numbering, links and markdown', () => {
    const got = parsePasted(`
      1. Majority Element-I
      - [ ] Kadane's Algorithm
      Two Sum https://leetcode.com/problems/two-sum/description/
      [Majority Element-II](https://takeuforward.org/plus/dsa/problems/majority-element-ii)
      https://neetcode.io/problems/anagram-groups
      3Sum
      majority element i`);
    expect(got.map((g) => g.title)).toEqual(['Majority Element-I', "Kadane's Algorithm", 'Two Sum', 'Majority Element-II', 'Anagram Groups', '3Sum']);
    expect(got[2].leetcodeSlug).toBe('two-sum');
    expect(got[3]).toMatchObject({ tufSlug: 'majority-element-ii', leetcodeSlug: null });
    expect(got[4].neetcodeSlug).toBe('anagram-groups');
  });
  it('splits a single line on commas and ignores rubbish', () => {
    expect(parsePasted('Two Sum, 3Sum; 4Sum').map((g) => g.title)).toEqual(['Two Sum', '3Sum', '4Sum']);
    expect(parsePasted('\n 1234 \n ---')).toEqual([]);
    expect(parsePasted('https://leetcode.com/problems/%E0%A4%A/')).toBeDefined();
  });
  it('slugs', () => {
    expect(slugify("Kadane's Algorithm")).toBe('kadanes-algorithm');
    expect(titleFromSlug('majority-element-ii')).toBe('Majority Element II');
  });
});

describe('solution repo commits', () => {
  const c = (message: string, at = '2027-01-01T10:00:00Z', sha = message) => ({ sha, message, at: new Date(at) });
  it('reads the formats NeetCode and TUFHub really use', () => {
    expect(parseCommit(c('Add: two-integer-sum - submission-0'))).toMatchObject({ kind: 'neetcode', name: 'two-integer-sum' });
    expect(parseCommit(c('Sync 262. Number of provinces [DSA] (TUFHub)'))).toMatchObject({ kind: 'tufhub', name: 'Number of provinces' });
    expect(parseCommit(c("Sync Kadane's Algorithm [DSA] (TUFHub)"))).toMatchObject({ kind: 'tufhub', name: "Kadane's Algorithm" });
    for (const m of ['Sync 12. Joins [SQL] (TUFHub)', 'Update README', 'Initial commit', 'Add: something']) expect(parseCommit(c(m))).toBeNull();
  });
  it('leaves the date unknown for a bulk sync, but not for quick resubmissions', () => {
    const bulk = ['a', 'b', 'c', 'd'].map((n, i) => c(`Add: ${n} - submission-0`, `2027-01-01T10:0${i}:00Z`));
    expect(solvesFromCommits(bulk).every((s) => s.at === null)).toBe(true);
    const retries = [0, 1, 2, 3, 4].map((i) => c(`Add: a - submission-${i}`, `2027-01-01T10:0${i}:00Z`));
    expect(solvesFromCommits(retries).every((s) => s.at !== null)).toBe(true);
  });
});

describe('problem status', () => {
  const now = new Date();
  const rev = (o: object) => ({ completed: false, scheduledFor: new Date(now.getTime() + DAY), completedAt: null, intervalDays: 1, rating: null, ...o });
  const done = (intervalDays: number, rating: 'GOOD' | 'EASY' | 'HARD') => rev({ completed: true, completedAt: now, intervalDays, rating });
  it('is worked out from the log', () => {
    expect(problemStatus(null)).toBe('not_started');
    expect(problemStatus({ confidence: null, revisions: [rev({})] })).toBe('solved');
    expect(problemStatus({ confidence: 4, revisions: [rev({ scheduledFor: new Date(now.getTime() - 1) })] }, now)).toBe('needs_revision');
    expect(problemStatus({ confidence: 2, revisions: [] })).toBe('needs_revision');
    expect(problemStatus({ confidence: 4, revisions: [done(30, 'GOOD')] })).toBe('mastered');
    expect(problemStatus({ confidence: null, revisions: [done(14, 'EASY')] })).toBe('mastered');
    // Taken out of revision part-way: not mastered.
    expect(problemStatus({ confidence: 4, revisions: [done(3, 'GOOD')] })).toBe('solved');
  });
});
