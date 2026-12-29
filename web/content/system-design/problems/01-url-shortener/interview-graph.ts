import type { GraphDefinition } from "@/content/content-types";

export const interviewGraph: GraphDefinition = {
  title: "URL Shortener: create, redirect, and analyze",
  description: "Creation commits a unique mapping. Redirects use Redis before a bounded store lookup. Click aggregation stays independent of the redirect response.",
  nodes: [
    { id: "clients", label: "Owners and visitors", type: "client", responsibility: "create, redirect, report", column: 0, row: 1 },
    { id: "gateway", label: "API gateway", type: "gateway", responsibility: "authenticate and route", column: 1, row: 1 },
    { id: "write", label: "Link command service", type: "service", responsibility: "create and delete", column: 2, row: 0 },
    { id: "allocator", label: "Code allocator", type: "service", responsibility: "unique code ranges", column: 3, row: 0 },
    { id: "mappings", label: "Mapping store", type: "storage", responsibility: "source of truth", column: 4, row: 0 },
    { id: "read", label: "Redirect service", type: "service", responsibility: "resolve short codes", column: 2, row: 2 },
    { id: "redis", label: "Redis", type: "cache", responsibility: "hot redirect lookups", column: 3, row: 2 },
    { id: "events", label: "Click event log", type: "queue", responsibility: "off-path telemetry", column: 0, row: 3 },
    { id: "rollups", label: "Stream processor", type: "service", responsibility: "click aggregation", column: 1, row: 3 },
    { id: "analytics", label: "Analytics store", type: "analytics", responsibility: "owner reports", column: 2, row: 3 },
    { id: "report-api", label: "Analytics API", type: "service", responsibility: "report reads", column: 3, row: 3 },
  ],
  edges: [
    { id: "entry", source: "clients", target: "gateway", label: "HTTPS" },
    { id: "create", source: "gateway", target: "write", label: "create, delete" },
    { id: "allocate", source: "write", target: "allocator", label: "reserve range" },
    { id: "commit", source: "write", target: "mappings", label: "commit mapping" },
    { id: "redirect", source: "gateway", target: "read", label: "resolve" },
    { id: "hot", source: "read", target: "redis", label: "read hot mapping" },
    { id: "miss", source: "redis", target: "mappings", label: "load on miss" },
    { id: "fill", source: "write", target: "redis", label: "refresh after commit", style: "dashed" },
    { id: "emit", source: "read", target: "events", label: "emit click", style: "dashed" },
    { id: "aggregate", source: "events", target: "rollups", label: "replay events", style: "dashed" },
    { id: "store", source: "rollups", target: "analytics", label: "write rollups", style: "dashed" },
    { id: "report", source: "analytics", target: "report-api", label: "read rollups", style: "dashed" },
  ],
};
