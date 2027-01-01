import { Prisma } from '@prisma/client';
import type { PatternName, TopicName } from '../data/taxonomy';

/** LeetCode's topic tags -> our topics/patterns. Tags with no clear match are ignored. */
const TOPIC_TAGS: Record<string, TopicName> = {
  Array: 'Array',
  'Linked List': 'Linked List',
  'Doubly-Linked List': 'Linked List',
  Tree: 'Trees',
  'Binary Tree': 'Trees',
  Graph: 'Graphs',
  'Graph Theory': 'Graphs',
  'Dynamic Programming': 'DP',
  String: 'String',
  'Hash Table': 'Hash Table',
  Stack: 'Stack',
  Queue: 'Queue',
  'Heap (Priority Queue)': 'Heap',
  'Binary Search Tree': 'Binary Search Tree',
  Trie: 'Trie',
  'Bit Manipulation': 'Bit Manipulation',
  Math: 'Math',
  Matrix: 'Matrix',
  Greedy: 'Greedy',
  Sorting: 'Sorting',
  Recursion: 'Recursion',
};

const PATTERN_TAGS: Record<string, PatternName> = {
  'Two Pointers': 'Two Pointer',
  'Sliding Window': 'Sliding Window',
  'Binary Search': 'Binary Search',
  Backtracking: 'Backtracking',
  Greedy: 'Greedy',
  Trie: 'Trie',
  'Union Find': 'Union Find',
  'Union-Find': 'Union Find',
  'Prefix Sum': 'Prefix Sum',
  'Monotonic Stack': 'Monotonic Stack',
  'Monotonic Queue': 'Monotonic Queue',
  'Breadth-First Search': 'BFS',
  'Depth-First Search': 'DFS',
  'Topological Sort': 'Topological Sort',
  "Dijkstra's Algorithm": 'Dijkstra',
  'Knapsack Problem': 'Knapsack',
  Bitmask: 'Bitmask',
};

export async function taxonomyForTags(tx: Prisma.TransactionClient, tags: string[]) {
  const names = (map: Record<string, string>) => [...new Set(tags.map((t) => map[t]).filter(Boolean))];
  const [topics, patterns] = await Promise.all([
    tx.topic.findMany({ where: { name: { in: names(TOPIC_TAGS) } }, select: { id: true } }),
    tx.pattern.findMany({ where: { name: { in: names(PATTERN_TAGS) } }, select: { id: true } }),
  ]);
  return { topicIds: topics.map((t) => t.id), patternIds: patterns.map((p) => p.id) };
}
