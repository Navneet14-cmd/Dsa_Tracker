/** Public GitHub data over REST. GITHUB_TOKEN is optional and only raises limits. */
import { dayKey, addDaysToKey } from '../../lib/dates';
import { FetchFn, UpstreamError, fetchWithTimeout } from './http';

const API = 'https://api.github.com';
const ACTIVITY_DAYS = 30;

export interface GithubSummary {
  username: string;
  name: string | null;
  followers: number;
  publicRepos: number;
  stars: number;
  totalCommits: number;
  languages: { name: string; repos: number }[];
  repos: { name: string; url: string; description: string | null; language: string | null; stars: number; pushedAt: string }[];
  commits: { sha: string; message: string; repo: string; url: string; at: string }[];
  /** Commits per day, oldest first. Counted from the newest 100 commits. */
  activity: { date: string; count: number }[];
}

export interface RepoCommit {
  sha: string;
  message: string;
  at: Date;
}

export function createGithubClient(token?: string, fetchFn: FetchFn = fetch) {
  async function get(path: string, notFound: string): Promise<any> {
    const res = await fetchWithTimeout(fetchFn, 'GitHub', `${API}${path}`, {
      headers: {
        accept: 'application/vnd.github+json',
        'user-agent': 'dsa-tracker',
        'x-github-api-version': '2022-11-28',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
    });
    if (res.status === 404 || res.status === 422) throw new UpstreamError(notFound, 404);
    if (res.status === 409) return []; // empty repository
    if (res.status === 401) throw new UpstreamError('GitHub rejected GITHUB_TOKEN. Fix or remove it in the server .env.');
    if (res.status === 403 || res.status === 429) {
      throw new UpstreamError(
        token ? 'GitHub is limiting requests. The next sync will try again.' : "GitHub's hourly limit was reached. The next sync will try again; a GITHUB_TOKEN on the server raises the limit.",
      );
    }
    if (!res.ok) throw new UpstreamError(`GitHub answered with an error (${res.status}).`);
    return res.json();
  }

  return {
    async summary(username: string, timeZone: string, now = new Date()): Promise<GithubSummary> {
      const missing = `There is no GitHub user called "${username}".`;
      const u = encodeURIComponent(username);
      const user = await get(`/users/${u}`, missing);
      const [repos, search] = await Promise.all([
        get(`/users/${u}/repos?sort=pushed&per_page=100`, missing),
        get(`/search/commits?q=author:${u}&sort=author-date&order=desc&per_page=100`, missing),
      ]);

      const own = repos.filter((r: any) => !r.fork);
      const languages = new Map<string, number>();
      for (const r of own) if (r.language) languages.set(r.language, (languages.get(r.language) ?? 0) + 1);

      const perDay = new Map<string, number>();
      for (const c of search.items) {
        const key = dayKey(new Date(c.commit.author.date), timeZone);
        perDay.set(key, (perDay.get(key) ?? 0) + 1);
      }
      const today = dayKey(now, timeZone);

      return {
        username: user.login,
        name: user.name ?? null,
        followers: user.followers ?? 0,
        publicRepos: user.public_repos ?? 0,
        stars: own.reduce((n: number, r: any) => n + (r.stargazers_count ?? 0), 0),
        totalCommits: search.total_count ?? 0,
        languages: [...languages].map(([name, n]) => ({ name, repos: n })).sort((a, b) => b.repos - a.repos).slice(0, 6),
        repos: own.slice(0, 10).map((r: any) => ({
          name: r.full_name,
          url: r.html_url,
          description: r.description ?? null,
          language: r.language ?? null,
          stars: r.stargazers_count ?? 0,
          pushedAt: r.pushed_at,
        })),
        commits: search.items.slice(0, 20).map((c: any) => ({
          sha: c.sha,
          message: String(c.commit.message).split('\n')[0],
          repo: c.repository?.full_name ?? '',
          url: c.html_url,
          at: new Date(c.commit.author.date).toISOString(),
        })),
        activity: Array.from({ length: ACTIVITY_DAYS }, (_, i) => {
          const date = addDaysToKey(today, i - ACTIVITY_DAYS + 1);
          return { date, count: perDay.get(date) ?? 0 };
        }),
      };
    },

    /** Commits newer than `sinceSha`, oldest first (at most 1000 per call). */
    async repoCommits(fullName: string, sinceSha: string | null): Promise<RepoCommit[]> {
      const out: RepoCommit[] = [];
      for (let page = 1; page <= 10; page++) {
        const batch = await get(
          `/repos/${fullName}/commits?per_page=100&page=${page}`,
          `Couldn't find the public repo "${fullName}". Private repos need a GITHUB_TOKEN on the server.`,
        );
        for (const c of batch) {
          if (c.sha === sinceSha) return out.reverse();
          out.push({ sha: c.sha, message: String(c.commit.message).split('\n')[0], at: new Date(c.commit.author.date) });
        }
        if (batch.length < 100) break;
      }
      return out.reverse();
    },
  };
}

export type GithubClient = ReturnType<typeof createGithubClient>;
