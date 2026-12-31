import type { CurriculumMapping } from "@/content/content-types";

export const curriculum: CurriculumMapping = {
  concepts: [
    { slug: "13-redis-patterns-for-interview-systems", title: "Redis Patterns", reason: "Understand atomic Lua decisions, hash-slot ownership, refill TTLs, and failover behavior." },
    { slug: "15-proxy-and-reverse-proxy-patterns", title: "Proxies", reason: "Place admission before the protected request reaches an application worker." },
  ],
  technologies: [
    { slug: "redis-as-derived-state", title: "Redis", reason: "Use hot quota state while keeping rule configuration and degraded admission behavior explicit." },
    { slug: "gateway-and-load-balancing", title: "API Gateway", reason: "Apply the admission policy before backend work and bound retries and fallback." },
  ],
  playbooks: [
    { slug: "hot-state-with-an-authority", title: "Scaling Reads", reason: "Separate ephemeral quota state from durable rules and recover after Redis failover." },
    { slug: "safe-commands-and-exclusive-state", title: "Dealing with Contention", reason: "Make check-and-consume atomic so competing gateways cannot spend the same quota twice." },
  ],
};
