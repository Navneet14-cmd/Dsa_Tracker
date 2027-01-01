/** Stand-ins for LeetCode's GraphQL and GitHub's REST API, at the fetch level. */
import { createSyncService } from '../src/services/sync';
import { createGithubClient } from '../src/services/sync/github';
import { createLeetCodeClient } from '../src/services/sync/leetcode';

export interface FakeQuestion { number: number; title: string; difficulty?: string; paid?: boolean; tags?: string[] }
export interface FakeCommit { sha: string; message: string; at: string }

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export function fakeUpstream() {
  const state = {
    offline: false,
    leetcodeUser: 'ann' as string | null,
    submissions: [] as { id: string; slug: string; at: Date }[],
    questions: {
      'two-sum': { number: 1, title: 'Two Sum', difficulty: 'Easy', tags: ['Array', 'Hash Table'] },
      'majority-element': { number: 169, title: 'Majority Element', difficulty: 'Easy', tags: ['Array'] },
      'maximum-subarray': { number: 53, title: 'Maximum Subarray', difficulty: 'Medium', tags: ['Array', 'Dynamic Programming'] },
      'fizz-buzz': { number: 412, title: 'Fizz Buzz', difficulty: 'Easy', tags: ['Math'] },
    } as Record<string, FakeQuestion>,
    repos: {} as Record<string, FakeCommit[]>, // newest first, like GitHub
    githubCommits: [] as { sha: string; message: string; at: string; repo: string }[],
    requests: [] as { url: string; headers: Record<string, string>; body: string }[],
  };

  const fetchFn = (async (input: string, init: RequestInit = {}) => {
    const url = String(input);
    state.requests.push({ url, headers: init.headers as Record<string, string>, body: String(init.body ?? '') });
    if (state.offline) throw new TypeError('fetch failed');
    if (url.startsWith('https://leetcode.com/graphql')) {
      const { query, variables } = JSON.parse(String(init.body));
      if (query.includes('matchedUser')) {
        if (variables.username !== state.leetcodeUser) {
          return json({ errors: [{ message: 'That user does not exist.' }], data: { matchedUser: null, recentAcSubmissionList: null } });
        }
        return json({
          data: {
            matchedUser: {
              username: variables.username,
              profile: { ranking: 1234 },
              submitStatsGlobal: { acSubmissionNum: [{ difficulty: 'All', count: 10 }, { difficulty: 'Easy', count: 6 }, { difficulty: 'Medium', count: 3 }, { difficulty: 'Hard', count: 1 }] },
              userCalendar: { streak: 2, totalActiveDays: 30 },
            },
            recentAcSubmissionList: state.submissions.map((s) => ({
              id: s.id, title: state.questions[s.slug]?.title, titleSlug: s.slug, timestamp: String(Math.floor(s.at.getTime() / 1000)),
            })),
          },
        });
      }
      const q = state.questions[variables.slug];
      return json({
        data: {
          question: q
            ? { questionFrontendId: String(q.number), title: q.title, titleSlug: variables.slug, difficulty: q.difficulty ?? 'Medium', isPaidOnly: !!q.paid, topicTags: (q.tags ?? []).map((name) => ({ name })) }
            : null,
        },
      });
    }
    const u = new URL(url);
    const repo = /^\/repos\/([^/]+\/[^/]+)\/commits$/.exec(u.pathname);
    if (repo) {
      const commits = state.repos[repo[1]];
      if (!commits) return json({ message: 'Not Found' }, 404);
      const page = Number(u.searchParams.get('page'));
      return json(commits.slice((page - 1) * 100, page * 100).map((c) => ({ sha: c.sha, commit: { message: c.message, author: { date: c.at } } })));
    }
    if (u.pathname === '/users/ann-gh') return json({ login: 'ann-gh', name: 'Ann', followers: 3, public_repos: 2 });
    if (u.pathname === '/users/ann-gh/repos') {
      return json([
        { full_name: 'ann-gh/one', html_url: 'https://github.com/ann-gh/one', language: 'Python', stargazers_count: 4, pushed_at: '2027-01-01T00:00:00Z', fork: false },
        { full_name: 'ann-gh/fork', html_url: 'x', language: 'C', stargazers_count: 99, pushed_at: '2027-01-01T00:00:00Z', fork: true },
      ]);
    }
    if (u.pathname === '/search/commits') {
      return json({
        total_count: state.githubCommits.length,
        items: state.githubCommits.map((c) => ({ sha: c.sha, html_url: `https://github.com/${c.repo}/commit/${c.sha}`, commit: { message: c.message, author: { date: c.at } }, repository: { full_name: c.repo } })),
      });
    }
    return json({ message: 'Not Found' }, 404);
  }) as unknown as typeof fetch;

  return { state, sync: createSyncService({ leetcode: createLeetCodeClient(fetchFn), github: createGithubClient(undefined, fetchFn) }) };
}
