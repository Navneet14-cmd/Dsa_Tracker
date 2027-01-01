import { Request, Response } from 'express';
import { z } from 'zod';
import type { CatalogProblem, ChallengeProblem } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { badRequest, notFound } from '../lib/errors';
import { dayKey } from '../lib/dates';
import { IdParams } from '../schemas';
import { DayParams, ParsePasteSchema, SaveDaySchema, TickSchema } from '../schemas/tracker';
import { byLeetCodeSlug, byNeetCodeSlug, leetCodeMatchForName, slugify } from '../services/catalog';
import { catalogLinks, challengeDay, challengePhase, COMMIT45, dateOfDay, parsePasted, pointsFor, summarize } from '../services/commit45';
import { recordSolve, undoSolve } from '../services/solves';
import type { LeetCodeClient } from '../services/sync/leetcode';

type Row = ChallengeProblem & { catalog: CatalogProblem | null };

const rowsFor = (userId: string): Promise<Row[]> =>
  prisma.challengeProblem.findMany({
    where: { userId, challenge: COMMIT45.slug },
    include: { catalog: true },
    orderBy: [{ day: 'asc' }, { position: 'asc' }],
  });

const unlockAt = (day: number) => new Date(`${dateOfDay(day)}T00:00:00+05:30`);

/** Solves in the log since a problem unlocked: a hint that it may be done, never a tick. */
async function suggestions(userId: string, rows: Row[]) {
  const open = rows.filter((r) => !r.solvedAt && r.catalogProblemId);
  if (!open.length) return new Map<string, Date>();
  const logged = await prisma.problem.findMany({
    where: {
      userId,
      OR: [
        { catalogProblemId: { in: open.map((r) => r.catalogProblemId!) } },
        { leetcodeNumber: { in: open.map((r) => r.catalog?.leetcodeNumber).filter((n): n is number => n != null) } },
      ],
    },
    select: { catalogProblemId: true, leetcodeNumber: true, dateSolved: true, attempts: { select: { attemptedAt: true } } },
  });
  const out = new Map<string, Date>();
  for (const r of open) {
    const dates = logged
      .filter((p) => p.catalogProblemId === r.catalogProblemId || (p.leetcodeNumber !== null && p.leetcodeNumber === r.catalog?.leetcodeNumber))
      .flatMap((p) => [p.dateSolved, ...p.attempts.map((a) => a.attemptedAt)])
      .filter((d): d is Date => d !== null && d >= unlockAt(r.day))
      .sort((a, b) => a.getTime() - b.getTime());
    if (dates[0]) out.set(r.id, dates[0]);
  }
  return out;
}

export async function loadCommit45(userId: string, now = new Date()) {
  const rows = await rowsFor(userId);
  const hints = await suggestions(userId, rows);
  const summary = summarize(rows, now);
  const view = (r: Row) => ({
    id: r.id,
    day: r.day,
    title: r.title,
    url: r.url,
    difficulty: r.catalog?.difficulty ?? null,
    leetcodeNumber: r.catalog?.leetcodeNumber ?? null,
    leetcodeTitle: r.catalog?.leetcodeNumber ? r.catalog.title : null,
    ...catalogLinks(r.catalog),
    solvedAt: r.solvedAt,
    points: pointsFor(r.day, r.solvedAt),
    suggestedAt: hints.get(r.id) ?? null,
  });
  const days = Array.from({ length: summary.day }, (_, i) => i + 1).map((day) => ({
    day,
    date: dateOfDay(day),
    problems: rows.filter((r) => r.day === day).map(view),
  }));
  return { summary, days };
}

/** GET /commit45 */
export const getCommit45 = async (req: Request, res: Response) => {
  res.json({ status: 'success', ...(await loadCommit45(req.userId!)) });
};

/** POST /commit45/parse { text } - previews pasted problems; saves nothing to the challenge. */
export const parsePaste = (leetcode: LeetCodeClient) => async (req: Request, res: Response) => {
  const { text } = req.body as z.infer<typeof ParsePasteSchema>;
  const lines = parsePasted(text);
  if (lines.length === 0) throw badRequest("Couldn't find any problem names or links in that text.");
  if (lines.length > 10) throw badRequest('That looks like more than one day. Paste at most 10 problems at a time.');

  const problems = [];
  let lookupFailed = false;
  for (const l of lines) {
    let match: CatalogProblem | null = null;
    try {
      if (l.leetcodeSlug) match = await byLeetCodeSlug(l.leetcodeSlug, leetcode);
      else if (l.neetcodeSlug) match = await byNeetCodeSlug(l.neetcodeSlug, leetcode);
      else {
        if (l.tufSlug) match = await prisma.catalogProblem.findUnique({ where: { tufSlug: l.tufSlug } });
        match ??= await leetCodeMatchForName(l.title, leetcode);
      }
    } catch {
      lookupFailed = true; // still usable, just without a LeetCode link
    }
    problems.push({
      title: l.title,
      url: l.url,
      match: match && { catalogProblemId: match.id, title: match.title, leetcodeNumber: match.leetcodeNumber, difficulty: match.difficulty },
    });
  }
  res.json({ status: 'success', problems, lookupFailed });
};

/** A takeUforward-only problem for a title with no LeetCode match. */
async function tufOnly(title: string) {
  const slug = slugify(title) || 'problem';
  const known = await prisma.catalogProblem.findUnique({ where: { tufSlug: slug } });
  // The same TUF slug may already belong to a LeetCode match the user rejected here.
  if (known && known.leetcodeNumber === null) return known;
  const own = known ? `${slug}--tuf` : slug;
  return prisma.catalogProblem.upsert({ where: { tufSlug: own }, update: {}, create: { title, tufSlug: own } });
}

/** PUT /commit45/days/:day { problems } - sets a day's problems, keeping ticks. */
export const saveDay = async (req: Request, res: Response) => {
  const { day } = req.params as unknown as z.infer<typeof DayParams>;
  const { problems } = req.body as z.infer<typeof SaveDaySchema>;
  const userId = req.userId!;
  const now = new Date();
  if (challengeDay(now) < day) throw badRequest(`Day ${day} unlocks on ${dateOfDay(day)} at 00:00 IST.`);

  const wanted: { key: string; title: string; url: string | null; catalogProblemId: string }[] = [];
  const seen = new Set<string>();
  for (const p of problems) {
    const key = slugify(p.title);
    if (seen.has(key)) continue;
    seen.add(key);
    const matched = p.catalogProblemId ? await prisma.catalogProblem.findUnique({ where: { id: p.catalogProblemId } }) : null;
    const catalog = matched ?? (await tufOnly(p.title));
    // Lets TUFHub commits, which only carry the title, find this problem too.
    if (matched && !matched.tufSlug && key && !(await prisma.catalogProblem.findUnique({ where: { tufSlug: key } }))) {
      await prisma.catalogProblem.update({ where: { id: matched.id }, data: { tufSlug: key } });
    }
    wanted.push({ key, title: p.title, url: p.url ?? null, catalogProblemId: catalog.id });
  }

  const current = (await rowsFor(userId)).filter((r) => r.day === day);
  const removedSolved = current.filter((r) => r.solvedAt && !seen.has(slugify(r.title)));
  if (removedSolved.length) {
    throw badRequest(`"${removedSolved[0].title}" is already ticked. Untick it before removing it.`);
  }

  // Already accepted on takeUforward according to a TUFHub repo.
  const tufRepos = await prisma.solutionRepo.findMany({ where: { userId, kind: 'tufhub' }, select: { fullName: true } });
  const accepted = tufRepos.length
    ? await prisma.solveEvent.findMany({
        where: {
          userId,
          source: 'GITHUB_REPO',
          solvedAt: { gte: unlockAt(day) },
          problem: { catalogProblemId: { in: wanted.map((w) => w.catalogProblemId) } },
          OR: tufRepos.map((r) => ({ externalId: { startsWith: `${r.fullName.toLowerCase()}@` } })),
        },
        select: { solvedAt: true, problem: { select: { catalogProblemId: true } } },
        orderBy: { solvedAt: 'asc' },
      })
    : [];

  await prisma.$transaction(async (tx) => {
    await tx.challengeProblem.deleteMany({
      where: { id: { in: current.filter((r) => !seen.has(slugify(r.title))).map((r) => r.id) } },
    });
    for (const [position, { key, ...data }] of wanted.entries()) {
      const row = current.find((r) => slugify(r.title) === key);
      if (row) await tx.challengeProblem.update({ where: { id: row.id }, data: { ...data, position } });
      else {
        const solvedAt = accepted.find((a) => a.problem?.catalogProblemId === data.catalogProblemId)?.solvedAt ?? null;
        await tx.challengeProblem.create({ data: { ...data, userId, day, position, solvedAt } });
      }
    }
  });
  res.json({ status: 'success', ...(await loadCommit45(userId)) });
};

/** PATCH /commit45/problems/:id { solved, solvedOn? } - the user's own tick. */
export const tickProblem = async (req: Request, res: Response) => {
  const { id } = req.params as IdParams;
  const { solved, solvedOn } = req.body as z.infer<typeof TickSchema>;
  const userId = req.userId!;
  const now = new Date();
  const row = await prisma.challengeProblem.findFirst({ where: { id, userId }, include: { catalog: true, user: { select: { timeZone: true } } } });
  if (!row) throw notFound('Problem');

  if (solved && !row.solvedAt) {
    if (challengePhase(now) === 'ended' && !solvedOn) throw badRequest('Commit45 has ended. Choose the day you solved it.');
    const today = dayKey(now, COMMIT45.timeZone);
    if (solvedOn && (solvedOn < dateOfDay(row.day) || solvedOn > today)) {
      throw badRequest(`Choose a day from ${dateOfDay(row.day)} to today.`);
    }
    const at = !solvedOn || solvedOn === today ? now : new Date(`${solvedOn}T12:00:00+05:30`);
    const catalog = row.catalog ?? (await tufOnly(row.title));
    await prisma.$transaction(async (tx) => {
      await tx.challengeProblem.update({ where: { id }, data: { solvedAt: at, catalogProblemId: catalog.id } });
      await recordSolve(tx, { userId, timeZone: row.user.timeZone, catalog, at, source: 'COMMIT45', externalId: id });
    });
  } else if (!solved && row.solvedAt) {
    await prisma.$transaction(async (tx) => {
      await tx.challengeProblem.update({ where: { id }, data: { solvedAt: null } });
      await undoSolve(tx, userId, 'COMMIT45', id);
    });
  }
  res.json({ status: 'success', ...(await loadCommit45(userId)) });
};
