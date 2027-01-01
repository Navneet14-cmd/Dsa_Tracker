/**
 * Reads solves out of the commits that NeetCode's GitHub Sync and TUFHub push.
 * Formats checked against public repos on 2 Jan 2027:
 *   NeetCode  "Add: two-integer-sum - submission-0"
 *             file "Data Structures & Algorithms/two-integer-sum/submission-0.py"
 *   TUFHub    "Sync 262. Number of provinces [DSA] (TUFHub)"  (number optional)
 *             file "DSA/Graph/number-of-provinces/solution.cpp"
 */
import type { RepoCommit } from './github';

export interface RepoSolve {
  kind: 'neetcode' | 'tufhub';
  /** neetcode: the neetcode.io slug. tufhub: the problem title. */
  name: string;
  sha: string;
  /** null when the commit date is not the solve date (bulk sync). */
  at: Date | null;
}

const NEETCODE = /^Add: ([a-z0-9-]+) - submission-\d+$/i;
const TUFHUB = /^Sync (?:\d+\.\s+)?(.+?) \[([^\]]+)\] \(TUFHub\)$/;

export function parseCommit(c: RepoCommit): RepoSolve | null {
  const nc = NEETCODE.exec(c.message);
  if (nc) return { kind: 'neetcode', name: nc[1].toLowerCase(), sha: c.sha, at: c.at };
  const tuf = TUFHUB.exec(c.message);
  // TUFHub also syncs SQL and design exercises; only DSA belongs in this log.
  if (tuf && tuf[2].toUpperCase() === 'DSA') return { kind: 'tufhub', name: tuf[1].trim(), sha: c.sha, at: c.at };
  return null;
}

const BULK_WINDOW_MS = 5 * 60 * 1000;
const BULK_PROBLEMS = 4;

/**
 * "Bulk Sync" pushes old solutions in one go, so those commits carry the sync
 * date. Four different problems within five minutes is taken as bulk, and the
 * solve date is left unknown rather than wrong.
 */
export function solvesFromCommits(commits: RepoCommit[]): RepoSolve[] {
  const solves = commits.map(parseCommit).filter((s): s is RepoSolve => s !== null);
  const times = solves.map((s) => s.at!.getTime());
  const bulk = new Set<number>();
  for (let i = 0; i < solves.length; i++) {
    const inWindow = solves.map((_, j) => j).filter((j) => times[j] >= times[i] && times[j] - times[i] <= BULK_WINDOW_MS);
    if (new Set(inWindow.map((j) => solves[j].name)).size >= BULK_PROBLEMS) inWindow.forEach((j) => bulk.add(j));
  }
  return solves.map((s, i) => (bulk.has(i) ? { ...s, at: null } : s));
}
