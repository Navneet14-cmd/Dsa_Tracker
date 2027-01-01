import { RequestHandler, Router } from 'express';
import { asyncHandler } from '../lib/errors';
import { validate } from '../middleware/validate';
import { IdParams } from '../schemas';
import {
  AddRepoSchema,
  BulkSolvedSchema,
  DayParams,
  ListItemParams,
  ListSlugParams,
  ParsePasteSchema,
  SaveDaySchema,
  SyncSchema,
  TickSchema,
  UpdateSettingsSchema,
} from '../schemas/tracker';
import { addRepo, getSettings, getSyncData, removeRepo, syncNow, updateSettings } from '../controllers/settingsController';
import { bulkSolved, getList, solveListProblem } from '../controllers/listController';
import { getCommit45, parsePaste, saveDay, tickProblem } from '../controllers/commit45Controller';
import { getHome } from '../controllers/homeController';
import type { SyncService } from '../services/sync';

/** Home, settings, sync, problem lists and Commit45. Mounted at / after requireAuth. */
export function createTrackerRouter(sync: SyncService, syncLimiter: RequestHandler): Router {
  const router = Router();

  router.get('/home', asyncHandler(getHome));

  router.get('/settings', asyncHandler(getSettings));
  router.patch('/settings', validate({ body: UpdateSettingsSchema }), asyncHandler(updateSettings));
  router.post('/settings/repos', validate({ body: AddRepoSchema }), asyncHandler(addRepo));
  router.delete('/settings/repos/:id', validate({ params: IdParams }), asyncHandler(removeRepo));

  router.post('/sync', syncLimiter, validate({ body: SyncSchema }), asyncHandler(syncNow(sync)));
  router.get('/sync/leetcode', asyncHandler(getSyncData('leetcode')));
  router.get('/sync/github', asyncHandler(getSyncData('github')));

  router.get('/lists/:slug', validate({ params: ListSlugParams }), asyncHandler(getList));
  router.post('/lists/:slug/problems/:id/solve', validate({ params: ListItemParams }), asyncHandler(solveListProblem));
  router.post('/lists/:slug/bulk-solved', validate({ params: ListSlugParams, body: BulkSolvedSchema }), asyncHandler(bulkSolved));

  router.get('/commit45', asyncHandler(getCommit45));
  router.post('/commit45/parse', syncLimiter, validate({ body: ParsePasteSchema }), asyncHandler(parsePaste(sync.leetcode)));
  router.put('/commit45/days/:day', validate({ params: DayParams, body: SaveDaySchema }), asyncHandler(saveDay));
  router.patch('/commit45/problems/:id', validate({ params: IdParams, body: TickSchema }), asyncHandler(tickProblem));

  return router;
}
