/**
 * Idempotent seed: topics, patterns and their links, then the NeetCode 150.
 * It never deletes anything, so re-running it is safe for existing users'
 * problems, goals and topic/pattern tags (deleting a topic would cascade to
 * them). Renaming an entry here creates a new one; rename existing rows with
 * a migration instead.
 */
import { PrismaClient } from '@prisma/client';
import { PATTERNS, TOPICS } from '../src/data/taxonomy';
import { NEETCODE_150 } from '../src/data/neetcode150';

const prisma = new PrismaClient();

/**
 * NeetCode 150. Upserts by LeetCode number, so problems already known from a
 * sync are reused and nothing users have logged is touched.
 */
async function seedNeetCode150() {
  const { slug, name, source, problems } = NEETCODE_150;
  await prisma.$transaction(
    async (tx) => {
      const list = await tx.problemList.upsert({ where: { slug }, update: { name, source }, create: { slug, name, source } });
      const keep: string[] = [];
      for (const [position, { topic, topicOrder, ...problem }] of problems.entries()) {
        const { id } = await tx.catalogProblem.upsert({ where: { leetcodeNumber: problem.leetcodeNumber }, update: problem, create: problem });
        const item = { topic, topicOrder, position };
        await tx.problemListItem.upsert({
          where: { listId_catalogProblemId: { listId: list.id, catalogProblemId: id } },
          update: item,
          create: { ...item, listId: list.id, catalogProblemId: id },
        });
        keep.push(id);
      }
      // If NeetCode ever swaps a problem, drop it from the list only.
      await tx.problemListItem.deleteMany({ where: { listId: list.id, catalogProblemId: { notIn: keep } } });
    },
    { timeout: 60_000 },
  );
  console.log(`${name} seeded: ${problems.length} problems.`);
}

async function main() {
  const topicIds = new Map<string, string>();
  for (const name of TOPICS) {
    const topic = await prisma.topic.upsert({ where: { name }, update: {}, create: { name } });
    topicIds.set(name, topic.id);
  }

  let links = 0;
  for (const [name, topics] of Object.entries(PATTERNS) as [string, readonly string[]][]) {
    const pattern = await prisma.pattern.upsert({ where: { name }, update: {}, create: { name } });
    for (const topicName of topics) {
      const topicId = topicIds.get(topicName)!;
      await prisma.patternTopic.upsert({
        where: { topicId_patternId: { topicId, patternId: pattern.id } },
        update: {},
        create: { topicId, patternId: pattern.id },
      });
      links++;
    }
  }

  console.log(`Taxonomy seeded: ${TOPICS.length} topics, ${Object.keys(PATTERNS).length} patterns, ${links} links.`);
  await seedNeetCode150();
}

main()
  .catch((e) => {
    console.error('Error seeding taxonomy:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
