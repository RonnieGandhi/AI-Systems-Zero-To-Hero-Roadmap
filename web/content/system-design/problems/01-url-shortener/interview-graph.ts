import type { GraphDefinition } from "@/content/content-types";

export const interviewGraph: GraphDefinition = {
  title: "URL Shortener: create, redirect, analyze",
  description: "The mapping store owns links. Creation allocates a code and commits it. Redirects check Redis before loading a miss. Click events are aggregated separately.",
  nodes: [
    { id: "clients", label: "Clients", type: "client", responsibility: "create and redirect", column: 0, row: 1 },
    { id: "gateway", label: "API gateway", type: "gateway", responsibility: "route requests", column: 1, row: 1 },
    { id: "write", label: "URL service", type: "service", responsibility: "create links", column: 2, row: 0 },
    { id: "allocator", label: "Code generator", type: "service", responsibility: "unique codes", column: 3, row: 0 },
    { id: "mappings", label: "Mapping DB", type: "storage", responsibility: "source of truth", column: 4, row: 0 },
    { id: "read", label: "Redirect service", type: "service", responsibility: "resolve links", column: 2, row: 2 },
    { id: "redis", label: "Redis", type: "cache", responsibility: "hot mappings", column: 3, row: 2 },
    { id: "events", label: "Kafka", type: "queue", responsibility: "click events", column: 3, row: 3 },
    { id: "analytics", label: "ClickHouse", type: "analytics", responsibility: "click analytics", column: 4, row: 3 },
  ],
  edges: [
    { id: "entry", source: "clients", target: "gateway", label: "HTTPS" },
    { id: "create", source: "gateway", target: "write", label: "create" },
    { id: "allocate", source: "write", target: "allocator", label: "get code" },
    { id: "commit", source: "write", target: "mappings", label: "commit" },
    { id: "redirect", source: "gateway", target: "read", label: "redirect" },
    { id: "hot", source: "read", target: "redis", label: "lookup" },
    { id: "miss", source: "redis", target: "mappings", label: "on miss" },
    { id: "emit", source: "read", target: "events", label: "emit click", style: "dashed" },
    { id: "aggregate", source: "events", target: "analytics", label: "aggregate", style: "dashed" },
  ],
};
