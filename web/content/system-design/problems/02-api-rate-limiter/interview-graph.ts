import type { GraphDefinition } from "@/content/content-types";

export const interviewGraph: GraphDefinition = {
  title: "Rate Limiter: decide before forwarding",
  description: "Middleware uses versioned rules and atomic Redis quota state. Allowed requests continue to the API. Decisions are audited off the request path.",
  nodes: [
    { id: "client", label: "Client", type: "client", responsibility: "API request", column: 0, row: 1 },
    { id: "middleware", label: "Rate limit middleware", type: "gateway", responsibility: "admit or reject", column: 1, row: 1 },
    { id: "redis", label: "Redis", type: "cache", responsibility: "atomic quota", column: 2, row: 1 },
    { id: "api", label: "Protected API", type: "service", responsibility: "allowed traffic", column: 3, row: 1 },
    { id: "rules", label: "Rules DB", type: "storage", responsibility: "rule authority", column: 1, row: 0 },
    { id: "audit", label: "Audit log", type: "queue", responsibility: "off-path events", column: 1, row: 2 },
    { id: "fallback", label: "Local fallback", type: "service", responsibility: "Redis failure", column: 2, row: 2 },
  ],
  edges: [
    { id: "request", source: "client", target: "middleware", label: "request" },
    { id: "decide", source: "middleware", target: "redis", label: "consume" },
    { id: "allow", source: "redis", target: "api", label: "admit" },
    { id: "admin", source: "rules", target: "middleware", label: "sync rules", style: "dashed" },
    { id: "events", source: "middleware", target: "audit", label: "audit", style: "dashed" },
    { id: "degrade", source: "redis", target: "fallback", label: "on failure", style: "dotted" },
  ],
};
