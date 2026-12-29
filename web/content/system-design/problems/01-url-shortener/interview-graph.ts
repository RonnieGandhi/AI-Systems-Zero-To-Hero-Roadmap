import type { GraphDefinition } from "@/content/content-types";

export const interviewGraph: GraphDefinition = {
  title: "URL Shortener: three workloads, one authoritative mapping",
  description: "Creation allocates a unique code and commits the mapping. Redirects read the hot mapping and emit telemetry without waiting for analytics. Owners read aggregates separately.",
  nodes: [
    { id: "clients", label: "Link owners and visitors", type: "client", responsibility: "Create links, follow short codes, and request analytics", column: 0, row: 1, group: "Clients" },
    { id: "gateway", label: "API gateway", type: "gateway", responsibility: "Authenticate owners, validate quotas, and route requests", column: 1, row: 1, group: "Entry" },
    { id: "write", label: "Link command service", type: "service", responsibility: "Allocate codes, enforce aliases, and commit link lifecycle", column: 2, row: 1, group: "Application" },
    { id: "allocator", label: "Code allocator", type: "service", responsibility: "Issue nonoverlapping Base62 ranges to command instances", column: 3, row: 1, group: "Application" },
    { id: "read", label: "Redirect service", type: "service", responsibility: "Resolve active mappings with bounded cache misses", column: 2, row: 2, group: "Application" },
    { id: "redis", label: "Redis hot mappings", type: "cache", responsibility: "Serve reusable destinations, expiry, and tombstone state", column: 3, row: 2, group: "Derived state" },
    { id: "mappings", label: "Partitioned mapping store", type: "storage", responsibility: "Own code, destination, owner, expiry, and deletion", column: 4, row: 2, group: "Authority" },
    { id: "events", label: "Click event log", type: "queue", responsibility: "Buffer telemetry for replay without blocking redirects", column: 3, row: 3, group: "Analytics" },
    { id: "rollups", label: "Stream aggregation", type: "service", responsibility: "Deduplicate clicks and compute time-windowed rollups", column: 4, row: 3, group: "Analytics" },
    { id: "analytics", label: "Analytics store and API", type: "analytics", responsibility: "Answer owner reports from derived aggregates", column: 1, row: 3, group: "Analytics" },
  ],
  edges: [
    { id: "entry", source: "clients", target: "gateway", label: "HTTPS commands and redirects" },
    { id: "create", source: "gateway", target: "write", label: "Create, alias, delete" },
    { id: "redirect", source: "gateway", target: "read", label: "GET /{code}" },
    { id: "allocate", source: "write", target: "allocator", label: "Reserve a key range" },
    { id: "commit", source: "write", target: "mappings", label: "Conditional durable commit" },
    { id: "fill", source: "write", target: "redis", label: "Refresh after commit" },
    { id: "hot", source: "read", target: "redis", label: "Hot lookup" },
    { id: "miss", source: "read", target: "mappings", label: "Coalesced miss and expiry check" },
    { id: "emit", source: "read", target: "events", label: "Click accepted asynchronously", style: "dashed" },
    { id: "aggregate", source: "events", target: "rollups", label: "Replayable event stream", style: "dashed" },
    { id: "store", source: "rollups", target: "analytics", label: "Idempotent aggregate writes", style: "dashed" },
    { id: "report", source: "gateway", target: "analytics", label: "Owner report query" },
  ],
};
