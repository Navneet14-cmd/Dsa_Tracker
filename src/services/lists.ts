import { prisma } from '../lib/prisma';
import { notFound } from '../lib/errors';
import { catalogLinks } from './commit45';
import { needsDetails, problemStatus, ProblemStatus } from './status';

export interface ListProblem {
  id: string;
  position: number;
  topic: string;
  title: string;
  difficulty: string | null;
  leetcodeNumber: number | null;
  isPremium: boolean;
  leetcodeUrl: string | null;
  neetcodeUrl: string | null;
  status: ProblemStatus;
  logId: string | null;
  notes: string | null;
  confidence: number | null;
  dateSolved: Date | null;
  needsDetails: boolean;
}

/** A list with every problem's status worked out from the user's log. */
export async function loadList(userId: string, slug: string, now = new Date()) {
  const list = await prisma.problemList.findUnique({
    where: { slug },
    include: { items: { orderBy: { position: 'asc' }, include: { problem: true } } },
  });
  if (!list) throw notFound('List');

  const numbers = list.items.map((i) => i.problem.leetcodeNumber).filter((n): n is number => n !== null);
  const logged = await prisma.problem.findMany({
    where: {
      userId,
      OR: [{ catalogProblemId: { in: list.items.map((i) => i.catalogProblemId) } }, { leetcodeNumber: { in: numbers } }],
    },
    include: { revisions: true },
    orderBy: { createdAt: 'desc' }, // the oldest entry wins below
  });
  const byCatalog = new Map(logged.filter((p) => p.catalogProblemId).map((p) => [p.catalogProblemId!, p]));
  const byNumber = new Map(logged.filter((p) => p.leetcodeNumber).map((p) => [p.leetcodeNumber!, p]));

  const problems: ListProblem[] = list.items.map((item) => {
    const c = item.problem;
    const log = byCatalog.get(c.id) ?? (c.leetcodeNumber !== null ? byNumber.get(c.leetcodeNumber) : undefined) ?? null;
    return {
      id: item.id,
      position: item.position,
      topic: item.topic,
      title: c.title,
      difficulty: c.difficulty,
      leetcodeNumber: c.leetcodeNumber,
      isPremium: c.isPremium,
      ...catalogLinks(c),
      status: problemStatus(log, now),
      logId: log?.id ?? null,
      notes: log?.notes ?? null,
      confidence: log?.confidence ?? null,
      dateSolved: log?.dateSolved ?? null,
      needsDetails: log ? needsDetails(log) : false,
    };
  });

  const done = (p: ListProblem) => p.status !== 'not_started';
  const count = (ps: ListProblem[]) => ({ solved: ps.filter(done).length, total: ps.length });
  const topics = [...new Set(problems.map((p) => p.topic))].map((name) => ({ name, ...count(problems.filter((p) => p.topic === name)) }));
  const difficulty = (d: string) => count(problems.filter((p) => p.difficulty === d));

  return {
    list: { slug: list.slug, name: list.name, source: list.source },
    summary: {
      ...count(problems),
      easy: difficulty('EASY'),
      medium: difficulty('MEDIUM'),
      hard: difficulty('HARD'),
      needsRevision: problems.filter((p) => p.status === 'needs_revision').length,
      mastered: problems.filter((p) => p.status === 'mastered').length,
    },
    topics,
    nextUp: problems.find((p) => !done(p)) ?? null,
    problems,
  };
}
