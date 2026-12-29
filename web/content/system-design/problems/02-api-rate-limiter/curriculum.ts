import type { CurriculumMapping } from "@/content/content-types";

export const curriculum: CurriculumMapping = {
  concepts: [
    { slug: "13-redis-patterns-for-interview-systems", title: "Redis Patterns for Interview Systems", reason: "Understand atomic Lua decisions, hash-slot ownership, refill TTLs, and failover behavior." },
    { slug: "15-proxy-and-reverse-proxy-patterns", title: "Proxy & Reverse Proxy Patterns", reason: "Place admission before the protected request reaches an application worker." },
  ],
  technologies: [
    { slug: "redis-as-derived-state", title: "Redis: Fast State With an Exit Plan", reason: "Use hot quota state while keeping rule configuration and degraded admission behavior explicit." },
    { slug: "gateway-and-load-balancing", title: "Gateways and Load Balancers: Policy on the Real Request Path", reason: "Apply the admission policy before backend work and bound retries and fallback." },
  ],
  playbooks: [
    { slug: "hot-state-with-an-authority", title: "Keep Hot State Fast Without Losing the Truth", reason: "Separate ephemeral quota state from durable rules and recover after Redis failover." },
    { slug: "safe-commands-and-exclusive-state", title: "Make Retries Safe and Scarcity Enforceable", reason: "Make check-and-consume atomic so competing gateways cannot spend the same quota twice." },
  ],
};
