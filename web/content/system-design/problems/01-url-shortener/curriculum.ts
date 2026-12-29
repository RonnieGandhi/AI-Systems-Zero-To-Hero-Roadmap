import type { CurriculumMapping } from "@/content/content-types";

export const curriculum: CurriculumMapping = {
  concepts: [
    { slug: "01-back-of-the-envelope-estimation", title: "Back-of-the-Envelope Estimation", reason: "Separate modest creation volume from the hot redirect working set and analytics bytes." },
    { slug: "12-caching-patterns-and-invalidation", title: "Caching Patterns and Invalidation", reason: "Choose cache freshness, miss admission, and deletion behavior without making Redis authoritative." },
  ],
  technologies: [
    { slug: "redis-as-derived-state", title: "Redis: Fast State With an Exit Plan", reason: "Serve repeated mappings in memory while preserving the ability to rebuild after cache loss." },
  ],
  playbooks: [
    { slug: "hot-state-with-an-authority", title: "Keep Hot State Fast Without Losing the Truth", reason: "Bound cache staleness, origin misses, and link deletion while the durable mapping owns the truth." },
    { slug: "safe-commands-and-exclusive-state", title: "Make Retries Safe and Scarcity Enforceable", reason: "Arbitrate custom aliases with the mapping store and make creation retries return one original code." },
  ],
};
