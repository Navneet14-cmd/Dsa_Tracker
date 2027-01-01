import { Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { notFound } from '../lib/errors';
import { BulkSolvedSchema } from '../schemas/tracker';
import { loadList } from '../services/lists';
import { recordSolve } from '../services/solves';

async function requireUser(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, timeZone: true } });
  if (!user) throw notFound('User');
  return user;
}

/** GET /lists/:slug */
export const getList = async (req: Request, res: Response) => {
  res.json({ status: 'success', ...(await loadList(req.userId!, req.params.slug)) });
};

/** POST /lists/:slug/problems/:id/solve - solved today. */
export const solveListProblem = async (req: Request, res: Response) => {
  const { slug, id } = req.params;
  const user = await requireUser(req.userId!);
  const item = await prisma.problemListItem.findFirst({ where: { id, list: { slug } }, include: { problem: true } });
  if (!item) throw notFound('Problem');
  const now = new Date();
  const outcome = await prisma.$transaction((tx) =>
    recordSolve(tx, { userId: user.id, timeZone: user.timeZone, catalog: item.problem, at: now, source: 'LIST', externalId: `${id}@${now.toISOString()}` }, now),
  );
  res.status(201).json({ status: 'success', outcome });
};

/**
 * POST /lists/:slug/bulk-solved { ids } - solved some time in the past. No solve
 * date, so they stay out of streaks; first reviews are spread over the days.
 */
export const bulkSolved = async (req: Request, res: Response) => {
  const { slug } = req.params;
  const { ids } = req.body as z.infer<typeof BulkSolvedSchema>;
  const user = await requireUser(req.userId!);
  const items = await prisma.problemListItem.findMany({
    where: { id: { in: ids }, list: { slug } },
    include: { problem: true },
    orderBy: { position: 'asc' },
  });
  const added = await prisma.$transaction(
    async (tx) => {
      let n = 0;
      for (const item of items) {
        const outcome = await recordSolve(tx, {
          userId: user.id,
          timeZone: user.timeZone,
          catalog: item.problem,
          at: null,
          source: 'PAST',
          externalId: `${item.id}@${new Date().toISOString()}`,
        });
        if (outcome === 'created') n++;
      }
      return n;
    },
    { timeout: 60_000 },
  );
  res.status(201).json({ status: 'success', added, alreadyLogged: items.length - added });
};
