/**
 * The topics on the Core Concepts page, in study order. Within a topic the list is the reading order:
 * concept folder numbers, then pattern and technology slugs where they belong.
 */
const TOPICS = [
  { key: "start-here", label: "Start Here", items: [1, 31, 4, 2, 3, 32] },
  { key: "databases", label: "Databases", items: [6, 10, "postgresql-for-authoritative-state", 9, 5, "partitioned-and-analytical-stores", 33] },
  {
    key: "consistency",
    label: "Consistency and Transactions",
    items: [7, 8, 42, 11, 34, "safe-commands-and-exclusive-state", "control-plane-and-fencing", "coordination-and-discovery", 28, 27],
  },
  {
    key: "scaling",
    label: "Scaling and Caching",
    items: ["hot-state-with-an-authority", 12, "redis-as-derived-state", 13, 16, 14, 15, "gateway-and-load-balancing"],
  },
  {
    key: "queues",
    label: "Queues and Streams",
    items: [
      17, "kafka-as-replayable-log", 18, "durable-work-and-scheduling", "temporal-for-durable-workflows", 19,
      "ordered-facts-and-derived-views", 20, "event-time-and-aggregation", "flink-for-event-time-state",
    ],
  },
  { key: "storage", label: "Storage and Files", items: [21, 23, 22, 24, "large-payload-lifecycle", "object-storage-and-edge"] },
  {
    key: "search-realtime",
    label: "Search, Live Updates and Maps",
    items: [39, "live-state-delivery", 40, "elasticsearch-for-retrieval", "retrieval-and-ranking", 26, 41],
  },
  { key: "reliability", label: "Reliability and Operations", items: [25, 37, 29, 38, 30, 36] },
  { key: "ai", label: "AI Systems", items: [35, "vector-retrieval", "inference-and-agent-runtime", "ai-execution-boundaries"] },
] as const;

export type CoreCategoryKey = (typeof TOPICS)[number]["key"];

export const CORE_CATEGORY_CONFIG: Array<{ key: CoreCategoryKey; label: string }> = TOPICS.map(({ key, label }) => ({ key, label }));

/** Where an item sits: a concept by its number, a pattern or technology by its slug. */
export function topicPlacement(item: number | string): { topic: CoreCategoryKey; rank: number } {
  let rank = 0;
  for (const topic of TOPICS) {
    for (const entry of topic.items as readonly (number | string)[]) {
      if (entry === item) return { topic: topic.key, rank };
      rank++;
    }
  }
  throw new Error(`Add ${item} to a topic in lib/core-concept-categories.ts`);
}
