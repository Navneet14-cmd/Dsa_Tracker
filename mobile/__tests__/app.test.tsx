/**
 * Renders the whole app against a fake server and uses it the way a person
 * would: every screen has to open, and buttons have to send the right request.
 */
import React from 'react';
import { Alert } from 'react-native';
import * as Notifications from 'expo-notifications';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import App from '../App';
import { api } from '../src/services/api';
import { removeSavedResponses, useAuthStore } from '../src/store/useAuthStore';
import { useSettingsStore } from '../src/store/useSettingsStore';

const now = new Date().toISOString();
const question = (i: number, o: object = {}) => ({
  id: `q${i}`, position: i, topic: i < 2 ? 'Arrays & Hashing' : 'Stack', title: `Question ${i}`, difficulty: 'EASY', leetcodeNumber: i + 1, isPremium: false,
  leetcodeUrl: 'https://leetcode.com/problems/x/', neetcodeUrl: 'https://neetcode.io/problems/x', status: 'not_started', logId: null, notes: null, confidence: null, dateSolved: null, needsDetails: false, ...o,
});
const commitProblem = (o: object = {}) => ({
  id: 'c1', day: 2, title: 'Majority Element-I', url: null, difficulty: 'EASY', leetcodeNumber: 169, leetcodeTitle: 'Majority Element', leetcodeUrl: 'https://leetcode.com/problems/majority-element/',
  solvedAt: null, points: 0, suggestedAt: null, ...o,
});
const summary = { phase: 'live', day: 2, totalDays: 45, perDay: 4, url: 'https://takeuforward.org/commit-45', streak: 1, points: 80, solved: 4, today: { entered: 1, solved: 0, done: false }, missed: 1, daysWithoutProblems: [] };
const synced = { id: 'p1', leetcodeNumber: null, title: 'Synced Problem', difficulty: null, confidence: null, timeTakenMins: null, solvedAlone: null, dateSolved: null, notes: null, needsRevision: true, topics: [], patterns: [] };

const defaults = (): Record<string, any> => ({
  'GET /home': {
    generatedAt: now, commit45: { ...summary, problems: [commitProblem()] },
    reviews: { due: 1, next: [{ id: 'r1', scheduledFor: now, problem: { title: 'Two Sum', leetcodeNumber: 1, difficulty: 'EASY' } }], pendingDates: [now] },
    leetcode: { username: 'ann', solved: { all: 10, easy: 6, medium: 3, hard: 1 }, streak: 2, lastSolve: { title: 'Fizz Buzz' }, lastSuccessAt: now, lastError: null },
    neetcode: { solved: 1, total: 150, nextUp: question(1) }, github: { username: null }, repos: [], needsDetails: 3,
  },
  'GET /commit45': { summary, days: [{ day: 1, date: '2027-01-01', problems: [commitProblem({ id: 'c0', day: 1, title: 'Missed One', leetcodeNumber: null })] }, { day: 2, date: '2027-01-02', problems: [commitProblem()] }] },
  'GET /lists/neetcode-150': {
    list: { slug: 'neetcode-150', name: 'NeetCode 150', source: null },
    summary: { solved: 1, total: 3, easy: { solved: 1, total: 3 }, medium: { solved: 0, total: 0 }, hard: { solved: 0, total: 0 }, needsRevision: 1, mastered: 0 },
    topics: [{ name: 'Arrays & Hashing', solved: 1, total: 2 }, { name: 'Stack', solved: 0, total: 1 }],
    nextUp: question(1, { isPremium: true }),
    problems: [question(0, { status: 'needs_revision', logId: 'p1' }), question(1, { isPremium: true }), question(2)],
  },
  'GET /problems': { problems: [synced], pagination: { page: 1, limit: 10, total: 1, totalPages: 1 } },
  'GET /problems/p1/revisions': { attempts: [{ id: 'a1', attemptedAt: now, timeTakenMins: null, confidence: null, solvedAlone: null, notes: null }], revisions: [], stats: { completedCount: 0, attemptCount: 1 } },
  'GET /dashboard/today': { data: { solved: 7, newProblems: 5, reattempts: 2 } },
  'GET /dashboard/progress': { data: { topics: [{ topicId: 't', topicName: 'Array', solvedCount: 1, targetCount: null }], difficultyStats: { easy: 1, medium: 0, hard: 0, total: 1 }, streak: { current: 1, longest: 2, lastSolvedDate: null }, heatmap: [], avgTimeByDifficulty: { overall: null }, solvedAlonePct: null, avgConfidence: null, needsDetailsCount: 3 } },
  'GET /dashboard/patterns': { data: { patterns: [{ patternId: 'x', patternName: 'Two Pointer', solvedCount: 1, topics: [{ topicId: 't', topicName: 'Array' }] }] } },
  'GET /revisions/due': { revisions: [] },
  'GET /revisions/upcoming': { data: {} },
  'GET /settings': { settings: { leetcodeUsername: 'ann', githubUsername: null, timeZone: 'Asia/Kolkata', syncedReviews: 'MEDIUM_HARD', dailyReviewLimit: 5 }, easyPendingReviews: 3, repos: [{ id: 'repo1', fullName: 'ann/solutions', kind: 'tufhub', solvesFound: 4, lastSyncedAt: now, lastError: null }], sync: {} },
  'GET /sync/leetcode': { username: 'ann', lastSuccessAt: now, lastError: null, data: { username: 'ann', ranking: 5, solved: { all: 10, easy: 6, medium: 3, hard: 1 }, streak: 2, activeDays: 3, recent: [{ id: '1', title: 'Fizz Buzz', titleSlug: 'fizz-buzz', solvedAt: now }] } },
  'GET /sync/github': { username: 'ann', lastSuccessAt: now, lastError: null, data: { username: 'ann', name: 'Ann', followers: 0, publicRepos: 1, stars: 2, totalCommits: 9, languages: [], repos: [], commits: [{ sha: 's', message: 'Fix it', repo: 'ann/one', url: 'x', at: now }], activity: [{ date: '2027-01-01', count: 0 }, { date: '2027-01-02', count: 3 }] } },
});

let routes: Record<string, any>;
let offline: boolean;
let sent: { method: string; path: string; body: any; params: any }[];
let alert: jest.SpyInstance;

beforeEach(async () => {
  routes = defaults();
  offline = false;
  sent = [];
  api.defaults.adapter = async (config: any) => {
    const method = config.method.toUpperCase();
    sent.push({ method, path: config.url, body: config.data ? JSON.parse(config.data) : undefined, params: config.params });
    if (offline) throw Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK', request: {}, config });
    const found = routes[`${method} ${config.url}`];
    if (found === undefined && method === 'GET') throw Object.assign(new Error('404'), { response: { status: 404, data: { message: `No fake for ${config.url}` } }, config });
    return { data: found ?? { status: 'success' }, status: 200, statusText: 'OK', headers: {}, config };
  };
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation((...args) => {
    // React's own complaints (bad keys, updates on unmounted trees) fail the test.
    if (typeof args[0] === 'string' && /unique "key"|Cannot update|Maximum update/.test(args[0])) throw new Error(String(args[0]));
  });
  await removeSavedResponses();
  await act(async () => {
    useSettingsStore.setState({ serverUrl: 'http://server:3000' });
    useAuthStore.setState({ token: 'tok', isHydrated: true, user: { id: 'u', email: 'ann@example.com', name: 'Ann', createdAt: now }, topics: [{ id: 't', name: 'Array' }], patterns: [] });
  });
});
afterEach(() => jest.restoreAllMocks());

const open = async () => {
  await render(<App />);
  await screen.findByText('Commit45 today');
};
const tab = async (name: string) => fireEvent.press(screen.getByRole('tab', { name: new RegExp(name) }));
const last = (method: string) => [...sent].reverse().find((r) => r.method === method);
const press = async (text: string | RegExp) => fireEvent.press((await screen.findAllByText(text)).at(-1)!);
/** Presses a button of the last Alert. */
const answer = async (label: string) => act(async () => { await alert.mock.calls.at(-1)![2].find((b: any) => b.text === label).onPress(); });

it('home shows Commit45 first, then reviews, LeetCode, NeetCode and GitHub', async () => {
  await open();
  const titles = screen.getAllByText(/^(Commit45 today|Reviews|LeetCode|NeetCode 150|GitHub)$/).map((n) => n.props.children);
  expect(titles).toEqual(['Commit45 today', 'Reviews', 'LeetCode', 'NeetCode 150', 'GitHub']);
  await waitFor(() => expect(Notifications.scheduleNotificationAsync).toHaveBeenCalled());
});

it('ticks a Commit45 problem from home', async () => {
  await open();
  await fireEvent.press(screen.getByRole('checkbox'));
  await waitFor(() => expect(last('PATCH')).toMatchObject({ path: '/commit45/problems/c1', body: { solved: true } }));
});

it('asks when a missed problem was solved', async () => {
  await open();
  await press('Commit45 today');
  await screen.findByText('Missed One');
  await fireEvent.press(screen.getByRole('checkbox', { name: /Missed One/ }));
  await answer('The day it unlocked (20)');
  expect(last('PATCH')).toMatchObject({ path: '/commit45/problems/c0', body: { solved: true, solvedOn: '2027-01-01' } });
});

it('pastes, previews and saves problems', async () => {
  routes['POST /commit45/parse'] = { problems: [{ title: 'Majority Element-I', url: null, match: { catalogProblemId: 'k', title: 'Majority Element', leetcodeNumber: 169, difficulty: 'EASY' } }, { title: 'New One', url: null, match: null }], lookupFailed: false };
  await open();
  await press(/Add the other 3/);
  await fireEvent.changeText(await screen.findByLabelText('Problems'), 'New One');
  await press('Check problems');
  expect(last('POST')!.body.text).toBe('Majority Element-I\nNew One');
  await screen.findByText(/No LeetCode version found/);
  await press('Save 2 problems');
  await waitFor(() => expect(last('PUT')).toMatchObject({ path: '/commit45/days/2', body: { problems: [{ title: 'Majority Element-I', catalogProblemId: 'k' }, { title: 'New One', catalogProblemId: null }] } }));
});

it('NeetCode: opens next up, marks it solved, filters, and bulk-selects past solves', async () => {
  await open();
  await tab('NeetCode');
  await press(/Next up: Question 1/);
  expect(await screen.findByText('Open on LeetCode (Premium)')).toBeTruthy();
  await press('Mark solved');
  await waitFor(() => expect(last('POST')!.path).toBe('/lists/neetcode-150/problems/q1/solve'));
  await fireEvent.press(screen.getAllByLabelText('Close').at(-1)!);
  await press('Needs revision');
  expect(await screen.findByText('1 match')).toBeTruthy();
  await press('Any status');
  await press('Select past solves');
  await fireEvent.press(screen.getByRole('button', { name: /^Arrays & Hashing/ }));
  await press('Select all in this topic');
  await press(/Mark 1 as solved in the past/);
  await answer('Mark solved');
  expect(last('POST')).toMatchObject({ path: '/lists/neetcode-150/bulk-solved', body: { ids: ['q1'] } });
});

it('log: server-side tally, filters kept after opening an entry, details can stay empty', async () => {
  await open();
  await tab('Ledger');
  expect(await screen.findByText(/SOLVED_TODAY: 7/)).toBeTruthy();
  await press('MEDIUM');
  await waitFor(() => expect(last('GET')!.params).toMatchObject({ difficulty: 'MEDIUM' }));
  await press('Synced Problem');
  await screen.findByText(/This solve was synced/);
  expect(await screen.findByText('Synced, needs details')).toBeTruthy();
  sent = [];
  await press('Save Changes');
  expect(last('PATCH')).toMatchObject({ path: '/problems/p1', body: { leetcodeNumber: null, timeTakenMins: null, confidence: null, solvedAlone: null, dateSolved: null, difficulty: null } });
  await answer('OK');
  await waitFor(() => expect(sent.filter((r) => r.path === '/problems').at(-1)?.params).toMatchObject({ difficulty: 'MEDIUM' }));
});

it('review never claims "all caught up" when loading failed', async () => {
  await open();
  offline = true;
  await tab('Review');
  expect((await screen.findAllByText(/Can't reach the server/)).length).toBeGreaterThan(0);
  expect(screen.queryByText(/All caught up/)).toBeNull();
  offline = false;
  await press('Try again');
  expect(await screen.findByText(/All caught up/)).toBeTruthy();
});

it('review shows the daily limit first, then the rest on "show more"', async () => {
  const revision = (i: number) => ({ id: `r${i}`, scheduledFor: now, intervalDays: 1, nextIntervals: {}, problem: { title: `Due ${i}`, leetcodeNumber: null, difficulty: 'HARD' } });
  routes['GET /revisions/due'] = { limit: 2, completedToday: 0, remainingToday: 2, revisions: [0, 1, 2, 3].map(revision) };
  await open();
  await tab('Review');
  expect(await screen.findByText('Due 1')).toBeTruthy();
  expect(screen.queryByText('Due 2')).toBeNull();
  await press('Show 2 more');
  expect(await screen.findByText('Due 3')).toBeTruthy();
  await press('Show fewer');
  routes['GET /revisions/due'] = { limit: 2, completedToday: 2, remainingToday: 0, revisions: [revision(2)] };
  await tab('Today');
  await tab('Review');
  expect(await screen.findByText('Done for today')).toBeTruthy();
  expect(screen.queryByText(/All caught up/)).toBeNull();
  expect(screen.getByText('Show 1 more')).toBeTruthy();
});

it('settings: review choices, daily limit and clearing Easy reviews', async () => {
  await open();
  await fireEvent.press(screen.getByLabelText('Settings'));
  await press('None');
  await waitFor(() => expect(last('PATCH')!.body).toEqual({ syncedReviews: 'NONE' }));
  await waitFor(() => expect(screen.getByLabelText('More reviews per day')).toBeEnabled());
  await fireEvent.press(screen.getByLabelText('More reviews per day'));
  await waitFor(() => expect(last('PATCH')!.body).toEqual({ dailyReviewLimit: 6 }));
  await waitFor(() => expect(screen.getByText('Remove 3 pending Easy reviews')).toBeEnabled());
  await press('Remove 3 pending Easy reviews');
  await answer('Remove');
  expect(last('DELETE')!.path).toBe('/revisions/easy');
});

it('shows saved data marked as offline', async () => {
  await open();
  await screen.unmount();
  offline = true;
  await render(<App />);
  expect(await screen.findByText('Commit45 today')).toBeTruthy();
  expect(screen.getByText(/OFFLINE · saved/)).toBeTruthy();
});

it('opens LeetCode, stats, patterns and settings', async () => {
  await open();
  await fireEvent.press(screen.getByLabelText('Open LeetCode'));
  expect(await screen.findByText('Recent accepted')).toBeTruthy();
  await act(async () => screen.unmount());
  await open();
  await tab('Stats');
  await press('Patterns coverage');
  expect(await screen.findByText('Two Pointer')).toBeTruthy();
});

it('opens GitHub', async () => {
  routes['GET /home'].github = { username: 'ann', totalCommits: 9, last7Days: 3, lastCommit: { message: 'Fix it' }, lastSuccessAt: now };
  await open();
  await fireEvent.press(screen.getByLabelText('Open GitHub'));
  expect(await screen.findByText('Recent commits')).toBeTruthy();
});

it('settings: saves usernames and logs out', async () => {
  await open();
  await fireEvent.press(screen.getByLabelText('Settings'));
  await fireEvent.changeText(await screen.findByLabelText('GitHub username'), 'ann-gh');
  await press('Save and sync');
  await waitFor(() => expect(last('PATCH')).toMatchObject({ path: '/settings', body: { leetcodeUsername: 'ann', githubUsername: 'ann-gh' } }));
  expect(screen.getByText('ann/solutions')).toBeTruthy();
  await press('Log out');
  await answer('Log out');
  expect(await screen.findByText(/Initiate Session/)).toBeTruthy();
  expect(useAuthStore.getState().token).toBeNull();
});

it('can change the server before logging in', async () => {
  await act(async () => useAuthStore.setState({ token: null }));
  await render(<App />);
  await press(/Server: http:\/\/server:3000/);
  await fireEvent.changeText(await screen.findByLabelText('Server address'), 'nonsense address');
  await press('Save');
  expect(await screen.findByText(/Enter an address like/)).toBeTruthy();
  expect(useSettingsStore.getState().serverUrl).toBe('http://server:3000');
});
