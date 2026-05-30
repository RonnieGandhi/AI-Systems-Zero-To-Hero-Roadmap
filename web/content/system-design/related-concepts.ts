/** Problem slug → related core concept slugs (extend as needed). */
const RELATED_BY_PROBLEM: Record<string, string[]> = {
  "01-url-shortener": ["01-back-of-the-envelope-estimation", "12-caching-patterns-and-invalidation"],
  "02-api-rate-limiter": ["14-load-balancing-algorithms", "25-circuit-breaker-retries-and-bulkheads"],
  "03-key-value-store": ["06-sql-vs-nosql", "09-sharding-and-partitioning"],
};

export function getRelatedConceptSlugs(problemSlug: string): string[] {
  return RELATED_BY_PROBLEM[problemSlug] ?? [];
}
