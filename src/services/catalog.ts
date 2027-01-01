/** Finds (or adds) the known problem behind a slug, link or name. */
import type { CatalogProblem, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import neetcodeSlugs from '../data/neetcode-slugs.json';
import type { LeetCodeClient, LeetCodeQuestion } from './sync/leetcode';

const NEETCODE_TO_LEETCODE = neetcodeSlugs as Record<string, string>;

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/**
 * takeUforward titles whose LeetCode version has a different name. Only exact
 * equivalents belong here; anything else is kept as a takeUforward-only problem.
 */
const TUF_TO_LEETCODE: Record<string, string> = {
  'kadanes-algorithm': 'maximum-subarray',
  'majority-element-i': 'majority-element',
  'maximum-product-subarray-in-an-array': 'maximum-product-subarray',
  'longest-consecutive-sequence-in-an-array': 'longest-consecutive-sequence',
};

const saveQuestion = (q: LeetCodeQuestion, extra: Prisma.CatalogProblemUpdateInput = {}) => {
  const data = { title: q.title, difficulty: q.difficulty, leetcodeNumber: q.number, leetcodeSlug: q.slug, isPremium: q.isPremium, tags: q.tags };
  return prisma.catalogProblem.upsert({
    where: { leetcodeNumber: q.number },
    update: { ...data, ...extra },
    create: { ...data, ...(extra as Prisma.CatalogProblemCreateInput) },
  });
};

/** By LeetCode slug; asks LeetCode only when we don't know it yet. */
export async function byLeetCodeSlug(slug: string, leetcode: LeetCodeClient): Promise<CatalogProblem | null> {
  const known = await prisma.catalogProblem.findUnique({ where: { leetcodeSlug: slug } });
  if (known) return known;
  const q = await leetcode.question(slug);
  return q ? saveQuestion(q) : null;
}

export const titleFromSlug = (slug: string) =>
  slug.split('-').filter(Boolean).map((w) => (/^(i|ii|iii|iv|v)$/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(' ');

/** By the problem's slug on neetcode.io, which often differs from LeetCode's. */
export async function byNeetCodeSlug(slug: string, leetcode: LeetCodeClient): Promise<CatalogProblem> {
  const known = await prisma.catalogProblem.findUnique({ where: { neetcodeSlug: slug } });
  if (known) return known;
  const match = await byLeetCodeSlug(NEETCODE_TO_LEETCODE[slug] ?? slug, leetcode);
  if (match) {
    return match.neetcodeSlug ? match : prisma.catalogProblem.update({ where: { id: match.id }, data: { neetcodeSlug: slug } });
  }
  return prisma.catalogProblem.create({ data: { title: titleFromSlug(slug), neetcodeSlug: slug } });
}

/** LeetCode version of a problem name, or null. Exact names and known equivalents only. */
export async function leetCodeMatchForName(name: string, leetcode: LeetCodeClient): Promise<CatalogProblem | null> {
  const slug = slugify(name);
  if (!slug) return null;
  return byLeetCodeSlug(TUF_TO_LEETCODE[slug] ?? slug, leetcode);
}

/** The takeUforward problem with this title/slug, created when new. */
export async function byTufTitle(title: string, slug: string, leetcode: LeetCodeClient): Promise<CatalogProblem> {
  const known = await prisma.catalogProblem.findUnique({ where: { tufSlug: slug } });
  if (known) return known;
  const match = await leetCodeMatchForName(title, leetcode);
  if (match) {
    return match.tufSlug ? match : prisma.catalogProblem.update({ where: { id: match.id }, data: { tufSlug: slug } });
  }
  return prisma.catalogProblem.create({ data: { title, tufSlug: slug } });
}
