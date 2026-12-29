import type { GraphDefinition } from "@/content/content-types";

export const interviewGraph: GraphDefinition = {
  title: "Rate Limiter: admission, configuration, and audit paths",
  description: "Middleware checks Redis before the protected API. Rules arrive through a separate versioned control path. Audit never blocks the decision.",
  nodes: [
    { id: "client", label: "API caller", type: "client", responsibility: "identified requests", column: 0, row: 1 },
    { id: "middleware", label: "Gateway middleware", type: "gateway", responsibility: "admission decision", column: 1, row: 1 },
    { id: "redis", label: "Redis", type: "cache", responsibility: "atomic quota state", column: 2, row: 1 },
    { id: "api", label: "Protected API", type: "service", responsibility: "admitted traffic only", column: 3, row: 1 },
    { id: "rules", label: "Rules store", type: "storage", responsibility: "configuration authority", column: 1, row: 0 },
    { id: "versions", label: "Version distributor", type: "queue", responsibility: "rule propagation", column: 2, row: 0 },
    { id: "audit", label: "Audit event log", type: "queue", responsibility: "off-path decisions", column: 1, row: 2 },
    { id: "analytics", label: "Abuse analytics", type: "analytics", responsibility: "denials and fallback", column: 2, row: 3 },
    { id: "fallback", label: "Local policy", type: "service", responsibility: "bounded degradation", column: 3, row: 2 },
  ],
  edges: [
    { id: "request", source: "client", target: "middleware", label: "request" },
    { id: "decide", source: "middleware", target: "redis", label: "consume" },
    { id: "allow", source: "redis", target: "api", label: "admit" },
    { id: "admin", source: "rules", target: "versions", label: "publish version", style: "dashed" },
    { id: "snapshot", source: "versions", target: "middleware", label: "sync rules", style: "dashed" },
    { id: "events", source: "middleware", target: "audit", label: "emit decision", style: "dashed" },
    { id: "aggregate", source: "audit", target: "analytics", label: "aggregate", style: "dashed" },
    { id: "degrade", source: "redis", target: "fallback", label: "timeout", style: "dotted" },
    { id: "local", source: "middleware", target: "fallback", label: "fallback decision", style: "dotted" },
  ],
};
