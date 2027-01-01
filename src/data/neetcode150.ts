/**
 * The NeetCode 150, in roadmap order. Taken on 2 Jan 2027 from the problem data
 * neetcode.io/practice ships to every visitor (entries flagged neetcode150);
 * numbers, titles, difficulties, tags and Premium flags were then checked one by
 * one against LeetCode's public GraphQL API.
 */
import type { Difficulty } from '@prisma/client';
import data from './neetcode-150.json';

const topics = [...new Set(data.map((p) => p.topic))];

export const NEETCODE_150 = {
  slug: 'neetcode-150',
  name: 'NeetCode 150',
  source: 'https://neetcode.io/practice/practice/neetcode150',
  problems: data.map((p) => ({ ...p, difficulty: p.difficulty as Difficulty, topicOrder: topics.indexOf(p.topic) })),
};
