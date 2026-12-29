import type { GraphDefinition } from "@/content/content-types";

export const interviewGraph: GraphDefinition = {
  title: "Rate limiter: atomic admission, versioned rules, independent audit",
  description: "Gateway middleware reads local rule versions and atomically consumes Redis budget before forwarding. Configuration and audit use separate durable paths.",
  nodes: [
    { id: "client", label: "API caller", type: "client", responsibility: "Send an identified request and observe allowance or 429", column: 0, row: 1 },
    { id: "middleware", label: "Gateway middleware", type: "gateway", responsibility: "Resolve identity and local rule version before admission", column: 1, row: 1 },
    { id: "redis", label: "Redis admission shards", type: "cache", responsibility: "Atomically refill and consume the correct quota bucket", column: 2, row: 1 },
    { id: "api", label: "Protected API", type: "service", responsibility: "Serve only requests admitted by middleware", column: 3, row: 1 },
    { id: "rules", label: "Rules service and store", type: "storage", responsibility: "Own durable tier, endpoint, and versioned rule configuration", column: 1, row: 0 },
    { id: "versions", label: "Rule-version distributor", type: "queue", responsibility: "Propagate validated rule snapshots without resetting buckets", column: 1, row: 2 },
    { id: "audit", label: "Audit event log", type: "queue", responsibility: "Buffer decisions for replay without delaying admission", column: 2, row: 2 },
    { id: "analytics", label: "Audit and abuse analytics", type: "analytics", responsibility: "Aggregate denials, rule versions, and fallback signals", column: 3, row: 2 },
    { id: "fallback", label: "Bounded local policy", type: "service", responsibility: "Apply endpoint-specific limits when Redis cannot decide", column: 2, row: 3 },
  ],
  edges: [
    { id: "request", source: "client", target: "middleware", label: "API key, route, and request cost" },
    { id: "decide", source: "middleware", target: "redis", label: "One Lua decision using Redis time" },
    { id: "allow", source: "middleware", target: "api", label: "Allowed request only" },
    { id: "admin", source: "rules", target: "versions", label: "Committed version snapshot", style: "dashed" },
    { id: "snapshot", source: "versions", target: "middleware", label: "New rules, preserved bucket identity", style: "dashed" },
    { id: "events", source: "middleware", target: "audit", label: "Decision and fallback event", style: "dashed" },
    { id: "aggregate", source: "audit", target: "analytics", label: "Idempotent audit aggregation", style: "dashed" },
    { id: "degrade", source: "redis", target: "fallback", label: "Timeout or failover", style: "dotted" },
    { id: "local", source: "fallback", target: "middleware", label: "Conservative endpoint decision", style: "dotted" },
  ],
};
