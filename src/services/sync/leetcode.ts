/** Public LeetCode data over GraphQL. Never sends a login, cookie or password. */
import type { Difficulty } from '@prisma/client';
import { FetchFn, UpstreamError, fetchWithTimeout } from './http';

const ENDPOINT = 'https://leetcode.com/graphql';

/** LeetCode returns at most this many recent accepted submissions. */
export const RECENT_LIMIT = 20;

export interface LeetCodeSubmission {
  id: string;
  title: string;
  titleSlug: string;
  solvedAt: Date;
}

export interface LeetCodeQuestion {
  number: number;
  title: string;
  slug: string;
  difficulty: Difficulty;
  isPremium: boolean;
  tags: string[];
}

export interface LeetCodeProfile {
  username: string;
  ranking: number | null;
  solved: { all: number; easy: number; medium: number; hard: number };
  streak: number | null;
  activeDays: number | null;
  recent: LeetCodeSubmission[];
}

const PROFILE_QUERY = `query profile($username: String!, $limit: Int!) {
  matchedUser(username: $username) {
    username
    profile { ranking }
    submitStatsGlobal { acSubmissionNum { difficulty count } }
    userCalendar { streak totalActiveDays }
  }
  recentAcSubmissionList(username: $username, limit: $limit) { id title titleSlug timestamp }
}`;

const QUESTION_QUERY = `query question($slug: String!) {
  question(titleSlug: $slug) { questionFrontendId title titleSlug difficulty isPaidOnly topicTags { name } }
}`;

export function createLeetCodeClient(fetchFn: FetchFn = fetch) {
  async function query(query: string, variables: Record<string, unknown>): Promise<any> {
    const res = await fetchWithTimeout(fetchFn, 'LeetCode', ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': 'dsa-tracker', referer: 'https://leetcode.com' },
      body: JSON.stringify({ query, variables }),
    });
    if (res.status === 429) throw new UpstreamError('LeetCode is limiting requests. The next sync will try again.');
    const body: any = await res.json().catch(() => null);
    // Unknown usernames come back as GraphQL errors with data.matchedUser = null.
    if (!body?.data) throw new UpstreamError(`LeetCode answered with an error (${res.status}).`);
    return body.data;
  }

  return {
    async profile(username: string): Promise<LeetCodeProfile> {
      const data = await query(PROFILE_QUERY, { username, limit: RECENT_LIMIT });
      const u = data.matchedUser;
      if (!u) throw new UpstreamError(`There is no public LeetCode profile called "${username}".`, 404);
      const count = (d: string) => u.submitStatsGlobal?.acSubmissionNum?.find((x: any) => x.difficulty === d)?.count ?? 0;
      return {
        username: u.username,
        ranking: u.profile?.ranking ?? null,
        solved: { all: count('All'), easy: count('Easy'), medium: count('Medium'), hard: count('Hard') },
        streak: u.userCalendar?.streak ?? null,
        activeDays: u.userCalendar?.totalActiveDays ?? null,
        recent: (data.recentAcSubmissionList ?? []).map((s: any) => ({
          id: String(s.id),
          title: s.title,
          titleSlug: s.titleSlug,
          solvedAt: new Date(Number(s.timestamp) * 1000),
        })),
      };
    },

    /** null when LeetCode has no problem with this slug. */
    async question(slug: string): Promise<LeetCodeQuestion | null> {
      const { question: q } = await query(QUESTION_QUERY, { slug });
      if (!q || !/^\d+$/.test(q.questionFrontendId)) return null;
      return {
        number: Number(q.questionFrontendId),
        title: q.title,
        slug: q.titleSlug,
        difficulty: q.difficulty.toUpperCase() as Difficulty,
        isPremium: !!q.isPaidOnly,
        tags: (q.topicTags ?? []).map((t: any) => t.name),
      };
    },
  };
}

export type LeetCodeClient = ReturnType<typeof createLeetCodeClient>;
