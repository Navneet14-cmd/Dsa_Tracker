/**
 * takeUforward's Commit45 (NYC27), from the public rules page
 * https://takeuforward.org/commit-45: 1 Jan - 14 Feb 2027, new problems at
 * 00:00 IST, 20 points on the unlock day and 15 on any later day.
 * The daily problems are not public, so the user pastes them in.
 */
import type { CatalogProblem, ChallengeProblem } from '@prisma/client';
import { addDaysToKey, dayKey, daysBetween } from '../lib/dates';
import { slugify, titleFromSlug } from './catalog';

export const COMMIT45 = {
  slug: 'commit45',
  url: 'https://takeuforward.org/commit-45',
  startDate: '2027-01-01',
  totalDays: 45,
  perDay: 4,
  timeZone: 'Asia/Kolkata',
  pointsSameDay: 20,
  pointsLater: 15,
} as const;

export const dateOfDay = (day: number) => addDaysToKey(COMMIT45.startDate, day - 1);

/** Challenge day number of an instant: below 1 before it starts, above 45 after it ends. */
export const challengeDay = (now: Date) => daysBetween(COMMIT45.startDate, dayKey(now, COMMIT45.timeZone)) + 1;

export const challengePhase = (now: Date): 'upcoming' | 'live' | 'ended' => {
  const day = challengeDay(now);
  return day < 1 ? 'upcoming' : day > COMMIT45.totalDays ? 'ended' : 'live';
};

export function pointsFor(day: number, solvedAt: Date | null): number {
  if (!solvedAt) return 0;
  const solvedDay = challengeDay(solvedAt);
  if (solvedDay < day || solvedDay > COMMIT45.totalDays) return 0;
  return solvedDay === day ? COMMIT45.pointsSameDay : COMMIT45.pointsLater;
}

type Row = Pick<ChallengeProblem, 'day' | 'solvedAt'>;

export function summarize(rows: Row[], now: Date) {
  const day = challengeDay(now);
  const phase = challengePhase(now);
  const lastOpen = Math.min(Math.max(day, 0), COMMIT45.totalDays);

  // Days in a row with at least one Commit45 solve, alive until today ends.
  const solvedDays = new Set(rows.filter((r) => r.solvedAt).map((r) => challengeDay(r.solvedAt!)));
  let streak = 0;
  for (let d = solvedDays.has(lastOpen) ? lastOpen : lastOpen - 1; d >= 1 && solvedDays.has(d); d--) streak++;

  const today = rows.filter((r) => r.day === day);
  return {
    phase,
    day: lastOpen,
    totalDays: COMMIT45.totalDays,
    perDay: COMMIT45.perDay,
    url: COMMIT45.url,
    streak,
    points: rows.reduce((n, r) => n + pointsFor(r.day, r.solvedAt), 0),
    solved: rows.filter((r) => r.solvedAt).length,
    today: {
      entered: today.length,
      solved: today.filter((r) => r.solvedAt).length,
      done: today.length >= COMMIT45.perDay && today.every((r) => r.solvedAt),
    },
    missed: rows.filter((r) => r.day < lastOpen && !r.solvedAt).length,
    daysWithoutProblems: Array.from({ length: lastOpen }, (_, i) => i + 1).filter((d) => !rows.some((r) => r.day === d)),
  };
}

// ---------------------------------------------------------------------------
// "Paste today's problems"
// ---------------------------------------------------------------------------

export interface PastedLine {
  title: string;
  url: string | null;
  leetcodeSlug: string | null;
  neetcodeSlug: string | null;
  tufSlug: string | null;
}

const URL_RE = /https?:\/\/[^\s)\]>"]+/i;

function slugsFromUrl(raw: string) {
  const none = { leetcodeSlug: null, neetcodeSlug: null, tufSlug: null };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return none;
  }
  const host = url.hostname.replace(/^www\./, '');
  const parts = url.pathname.split('/').filter(Boolean);
  const afterProblems = parts[parts.indexOf('problems') + 1];
  const clean = (s: string | undefined) => (s ? slugify(s.replace(/%[0-9a-f]{0,2}/gi, ' ')) || null : null);
  if (/^leetcode\.(com|cn)$/.test(host) && parts.includes('problems')) return { ...none, leetcodeSlug: clean(afterProblems) };
  if (host === 'neetcode.io' && parts.includes('problems')) return { ...none, neetcodeSlug: clean(afterProblems) };
  if (host === 'takeuforward.org') return { ...none, tufSlug: clean(parts.at(-1)) };
  return none;
}

/**
 * One problem per line: a name, a link, "name link", a markdown link, or any of
 * those with numbering/bullets in front. Single-line lists may use commas or ";".
 */
export function parsePasted(text: string): PastedLine[] {
  let lines = text.split(/\r?\n/);
  if (lines.filter((l) => l.trim()).length === 1 && /[,;]/.test(text)) lines = text.split(/[,;]/);

  const seen = new Set<string>();
  const out: PastedLine[] = [];
  for (const raw of lines) {
    const url = URL_RE.exec(raw)?.[0].replace(/[.,;]+$/, '') ?? null;
    let title = raw
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // [title](link)
      .replace(URL_RE, ' ')
      .replace(/^[\s\-*•>]*(\[[ xX]?\]\s*)?/, '')
      .replace(/^(?:(?:problem|question|q)\s*)?#?\d{1,4}\s*[.):\-]\s*/i, '')
      .replace(/[\s\-–—:|]+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
    const slugs = url ? slugsFromUrl(url) : { leetcodeSlug: null, neetcodeSlug: null, tufSlug: null };
    const slug = slugs.leetcodeSlug ?? slugs.neetcodeSlug ?? slugs.tufSlug;
    if (!title && slug) title = titleFromSlug(slug);
    if (!title || !/[a-z]/i.test(title)) continue;
    const key = slugify(title);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title: title.slice(0, 200), url, ...slugs });
  }
  return out;
}

export const catalogLinks = (c: CatalogProblem | null) => ({
  leetcodeUrl: c?.leetcodeSlug ? `https://leetcode.com/problems/${c.leetcodeSlug}/` : null,
  neetcodeUrl: c?.neetcodeSlug ? `https://neetcode.io/problems/${c.neetcodeSlug}` : null,
});
