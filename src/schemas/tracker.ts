import { z } from 'zod';
import { id, isValidTimeZone, req } from './common';
import { SYNC_SOURCES } from '../services/sync';
import { PROBLEM_STATUSES } from '../services/status';
import { COMMIT45 } from '../services/commit45';

/** Blank clears the value. */
const username = (label: string, pattern: RegExp) =>
  z
    .string({ error: `${label} must be a string` })
    .trim()
    .refine((v) => v === '' || pattern.test(v), { error: `That doesn't look like a ${label}` })
    .transform((v) => v || null)
    .nullable();

export const UpdateSettingsSchema = z
  .object({
    leetcodeUsername: username('LeetCode username', /^[A-Za-z0-9_-]{1,40}$/).optional(),
    githubUsername: username('GitHub username', /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/).optional(),
    syncedReviews: z.enum(['ALL', 'MEDIUM_HARD', 'NONE'], { error: 'syncedReviews must be ALL, MEDIUM_HARD or NONE' }).optional(),
    dailyReviewLimit: z
      .number({ error: 'The daily review limit must be a number' })
      .int()
      .min(1, { error: 'The daily review limit must be at least 1' })
      .max(50, { error: 'The daily review limit can be at most 50' })
      .optional(),
    timeZone: z.string().refine(isValidTimeZone, { error: 'timeZone must be a valid IANA time zone' }).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { error: 'No settings to update' });
export type UpdateSettingsInput = z.infer<typeof UpdateSettingsSchema>;

export const AddRepoSchema = z.object({
  repo: z
    .string(req('Repository', 'a string'))
    .trim()
    .transform((v) => v.replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '').replace(/(\.git)?\/*$/i, ''))
    .refine((v) => /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(v), {
      error: 'Enter the repo as owner/name or a github.com link',
    }),
});

export const SyncSchema = z.preprocess(
  (v) => v ?? {},
  z.object({ sources: z.array(z.enum(SYNC_SOURCES)).min(1).optional() }),
);

export const ListSlugParams = z.object({ slug: z.string().regex(/^[a-z0-9-]{1,64}$/, { error: 'Invalid list' }) });
export const ListItemParams = ListSlugParams.extend({ id: id('id') });
export const ListQuerySchema = z.object({ status: z.enum(PROBLEM_STATUSES).optional() });
export const BulkSolvedSchema = z.object({ ids: z.array(id('id')).min(1, { error: 'Select at least one problem' }).max(500) });

const day = z.coerce.number().int().min(1).max(COMMIT45.totalDays);
export const DayParams = z.object({ day });
export const ParsePasteSchema = z.object({ text: z.string(req('Text', 'a string')).min(1, { error: 'Paste at least one problem' }).max(10_000) });
export const SaveDaySchema = z.object({
  problems: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        url: z.url({ protocol: /^https?$/ }).max(500).nullable().optional(),
        catalogProblemId: id('catalogProblemId').nullable().optional(),
      }),
    )
    .max(10, { error: 'At most 10 problems per day' }),
});
export const TickSchema = z.object({
  solved: z.boolean(req('solved', 'a boolean')),
  /** IST date it was solved on takeUforward; defaults to now. */
  solvedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'solvedOn must be YYYY-MM-DD' }).optional(),
});
