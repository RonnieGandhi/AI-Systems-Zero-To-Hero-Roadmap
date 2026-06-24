/**
 * Problem-specific Interview Setup preamble for senior-depth generation.
 */

/** Legacy boilerplate — used to detect stale generated content in the UI */
export const LEGACY_GENERIC_IN_SCOPE = [
  "Core functional flows and API contracts",
  "High-level architecture with major components",
  "Data model and storage choices with rationale",
  "Capacity estimation with shown math",
  "Failure modes and mitigations",
] as const;

export const LEGACY_GENERIC_OUT_OF_SCOPE = [
  "Full ML model training pipeline internals (unless core to the problem)",
  "Detailed frontend/UI implementation",
  "Organization-level team structure",
  "Exact cloud pricing negotiations",
] as const;

export const LEGACY_GENERIC_ASSUMPTIONS = [
  "Multi-tenant SaaS with global user base unless stated otherwise",
  "Standard 3-tier reliability target (99.9%–99.99%) — clarify early",
  "Team can operate managed services (RDS, S3, Kafka) where appropriate",
] as const;

export function isLegacyGenericPreamble(preamble: {
  inScope: string[];
  outOfScope: string[];
  assumptions: string[];
}): boolean {
  return (
    arraysEqual(preamble.inScope, [...LEGACY_GENERIC_IN_SCOPE]) &&
    arraysEqual(preamble.outOfScope, [...LEGACY_GENERIC_OUT_OF_SCOPE]) &&
    arraysEqual(preamble.assumptions, [...LEGACY_GENERIC_ASSUMPTIONS])
  );
}

function arraysEqual(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function capitalize(s: string): string {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function cleanTripTopic(raw: string): string {
  return capitalize(raw.replace(/\*\*/g, "").replace(/\s+/g, " ").trim());
}

/** Split tripsPeopleUp on commas/em-dashes, but not inside parentheses */
export function splitTripsPeopleUp(trips: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";

  for (const ch of trips) {
    if (ch === "(") {
      depth++;
      current += ch;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (depth === 0 && (ch === "," || ch === "—" || ch === "–")) {
      if (current.trim()) parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }

  if (current.trim()) parts.push(current.trim());
  return parts;
}

export function splitTripsIntoScopeTopics(trips: string): string[] {
  return splitTripsPeopleUp(trips)
    .map(cleanTripTopic)
    .filter((s) => s.length > 8)
    .slice(0, 6);
}

function slugMatches(slug: string, patterns: RegExp[]): boolean {
  return patterns.some((re) => re.test(slug));
}

export function buildInScope(trips: string | undefined, topic: string): string[] {
  const fromTrips = trips ? splitTripsIntoScopeTopics(trips) : [];

  if (fromTrips.length >= 3) {
    const scope = [...fromTrips];
    if (!scope.some((s) => /capacity|estimation|math|scale/i.test(s))) {
      scope.push("Capacity estimation with shown math");
    }
    return scope.slice(0, 6);
  }

  const label = topic.replace(/\b\w/g, (c) => c.toUpperCase());
  return [
    `End-to-end ${label} flows and API contracts`,
    "High-level architecture with major components",
    "Data model and storage choices with rationale",
    "Capacity estimation with shown math",
    "Primary failure modes and mitigations",
  ];
}

export function buildOutOfScope(slug: string, _topic: string): string[] {
  for (const rule of OUT_OF_SCOPE_RULES) {
    if (rule.test.test(slug)) {
      return [...rule.items];
    }
  }
  return [...DEFAULT_OUT_OF_SCOPE];
}

/** Adjacent systems candidates often wrongly expand into — never a global ML/payment/OAuth checklist */
const OUT_OF_SCOPE_RULES: { test: RegExp; items: string[] }[] = [
  {
    test: /distributed-lock-manager/,
    items: [
      "Application business logic that acquires and releases locks",
      "Building ZooKeeper or etcd from scratch (use as coordination backends)",
      "Workflow / saga orchestration (#103) — locks are a primitive, not an orchestrator",
      "Multi-region active-active lock federation (unless staff asks)",
    ],
  },
  {
    test: /consensus|raft|paxos/,
    items: [
      "Byzantine fault tolerance (PBFT)",
      "Full production KV store on top (mention as application layer only)",
      "Batching/pipeline performance tuning — brief mention only",
    ],
  },
  {
    test: /distributed-cache/,
    items: [
      "Persistent durability internals (AOF/RDB) unless explicitly asked",
      "Full Redis command surface (streams, pub/sub, modules)",
      "Custom consensus protocol for cache cluster metadata",
    ],
  },
  {
    test: /api-rate-limiter/,
    items: [
      "WAF / volumetric DDoS mitigation (assume L3/L4 handled elsewhere)",
      "Billing metering for usage-based pricing",
      "OAuth / identity platform design (#76)",
    ],
  },
  {
    test: /distributed-message-broker|distributed-worker-queue/,
    items: [
      "Kafka broker log-segment / controller election internals",
      "Stream processing (Flink) — downstream consumer only",
      "Cross-service exactly-once distributed transactions",
    ],
  },
  {
    test: /distributed-job-scheduler/,
    items: [
      "Full workflow engine with sagas and compensation (#103)",
      "Container orchestrator design (Kubernetes handles that layer)",
      "Real-time streaming job processing (#16)",
    ],
  },
  {
    test: /distributed-tracing/,
    items: [
      "Full APM agent bytecode instrumentation",
      "Metrics and centralized logging (integration points only)",
      "ML-based anomaly detection on trace data",
    ],
  },
  {
    test: /load-balancer/,
    items: [
      "Custom hardware load-balancer ASIC",
      "Full service mesh (Istio/Linkerd) — mention as L7 evolution",
      "Edge DDoS scrubbing / WAF internals",
    ],
  },
  {
    test: /service-discovery|circuit-breaker/,
    items: [
      "Full service mesh control plane",
      "Application business logic in downstream services",
      "Building a custom service registry from scratch when managed options exist",
    ],
  },
  {
    test: /workflow-orchestration|temporal/,
    items: [
      "Temporal server implementation internals (discuss architecture only)",
      "Visual workflow designer UI",
      "Simple cron scheduling (#28) — different problem class",
    ],
  },
  {
    test: /key-value-store/,
    items: [
      "SQL queries and rich secondary indexes",
      "Full Raft per-key consensus (optional compare to leader-based)",
      "Cross-DC active-active product conflict resolution",
    ],
  },
  {
    test: /unique-id-generator/,
    items: [
      "Two-phase commit transaction IDs across services",
      "Human-readable short codes (URL shortener problem)",
      "Blockchain-style global consensus per ID",
    ],
  },
  {
    test: /url-shortener/,
    items: [
      "Link preview / Open Graph unfurling",
      "User authentication platform (#76)",
      "Billing and subscription tiers",
    ],
  },
  {
    test: /notification-system/,
    items: [
      "In-app notification UI components",
      "Full email marketing campaign builder",
      "ML send-time optimization",
    ],
  },
  {
    test: /news-feed|twitter-timeline|instagram|reddit|follower-following|mentions-tagging|ephemeral-stories|live-likes|live-comments/,
    items: [
      "Full ML ranking model training pipeline",
      "Direct messaging / chat (#07)",
      "Ad insertion and monetization",
    ],
  },
  {
    test: /real-time-chat|user-presence/,
    items: [
      "Voice/video calling (WebRTC)",
      "Full Signal E2E protocol implementation",
      "Content moderation ML pipeline",
    ],
  },
  {
    test: /web-crawler/,
    items: [
      "HTML parsing and inverted-index construction (#12)",
      "JavaScript rendering farm (headless Chrome at scale)",
      "Authenticated / logged-in crawling",
    ],
  },
  {
    test: /typeahead|autocomplete/,
    items: [
      "Full web search result pages (suggestions only)",
      "Natural-language intent detection",
      "Per-language morphology and stemming",
    ],
  },
  {
    test: /search-engine/,
    items: [
      "Web crawler and ingestion pipeline (#13)",
      "Ad auction and sponsored results",
      "Full PageRank iterative cluster computation",
    ],
  },
  {
    test: /search-ranking|learning-to-rank/,
    items: [
      "Full index construction (#12)",
      "Crawling and document ingestion (#13)",
      "Ad auction / monetization ranking",
    ],
  },
  {
    test: /recommendation|feature-store|ad-click|video-recommendation/,
    items: [
      "GPU cluster training and hyperparameter tuning",
      "Content moderation of recommended items",
      "Ad auction / sponsored placement ranking",
    ],
  },
  {
    test: /payment|wallet|ledger|banking|multi-currency|cryptocurrency/,
    items: [
      "Fraud ML model training (#75) — rules engine is enough unless asked",
      "Merchant onboarding / KYC workflows",
      "Building a PSP or bank from scratch",
    ],
  },
  {
    test: /map-rendering/,
    items: [
      "Ride dispatch and matching (#19)",
      "Map tile data collection / OpenStreetMap ingestion",
      "Offline maps storage on device",
    ],
  },
  {
    test: /ride-hailing|food-delivery|surge-pricing|eta-|vehicle-tracking|geofenc|proximity|bike-sharing|foursquare/,
    items: [
      "Full payment processing (#24)",
      "Turn-by-turn map rendering (#54)",
      "Driver/rider identity verification and background checks",
    ],
  },
  {
    test: /video-streaming|music-streaming|live-streaming|transcod|podcast/,
    items: [
      "Recommendation / home feed ranking (#48, #65)",
      "Live chat and comments (#36)",
      "DRM license server internals",
    ],
  },
  {
    test: /cdn/,
    items: [
      "Full DNS provider design (assume GeoDNS exists)",
      "DDoS scrubbing center internals",
      "Origin application design",
    ],
  },
  {
    test: /ecommerce|shopping-cart|order-management|flash-sale|inventory-management/,
    items: [
      "Recommendation engine (#48)",
      "Review/rating system (#70)",
      "Warehouse management (WMS) internals",
    ],
  },
  {
    test: /ticketing/,
    items: [
      "Payment processing details (#24)",
      "Secondary resale marketplace",
      "Gate access control / barcode scanning hardware",
    ],
  },
  {
    test: /hotel-booking|shared-calendar/,
    items: [
      "Flight and travel package bundling",
      "Property management / housekeeping systems",
      "Revenue-management ML model internals",
    ],
  },
  {
    test: /dropbox|pastebin|blob-storage|google-docs/,
    items: [
      "Client desktop/mobile app implementation",
      "End-user file preview rendering for every format",
      "Building raw block storage hardware",
    ],
  },
  {
    test: /fraud-detection/,
    items: [
      "Full payment gateway design (#24)",
      "Regulatory reporting and SAR filing workflows",
      "Graph neural network training infrastructure",
    ],
  },
  {
    test: /auth-system|oauth/,
    items: [
      "Full HR employee directory / SCIM provisioning product",
      "Hardware security module manufacturing",
      "Building a social network on top",
    ],
  },
  {
    test: /oncall-escalation/,
    items: [
      "Full incident management war-room UI",
      "Building PagerDuty from scratch vs integrating",
      "Log search and trace analysis (#41, #33)",
    ],
  },
  {
    test: /log-aggregation|metrics-aggregation|realtime-dashboard/,
    items: [
      "Application instrumentation SDK design",
      "Full distributed tracing system (#33)",
      "On-call paging and escalation policy (#37)",
    ],
  },
  {
    test: /event-sourcing|cdc-pipeline/,
    items: [
      "Full analytics warehouse modeling (dbt/Star schema)",
      "Exactly-once end-to-end across all downstream consumers",
      "Building Kafka from scratch",
    ],
  },
  {
    test: /stock-exchange|matching-engine/,
    items: [
      "Retail brokerage mobile app",
      "Regulatory reporting to SEC/FINRA",
      "Blockchain settlement layer",
    ],
  },
  {
    test: /quora|tiktok|tinder/,
    items: [
      "Full ads auction and monetization stack",
      "Content moderation at scale (#81)",
      "Direct messaging (#07)",
    ],
  },
  {
    test: /leaderboard|price-comparison|coupon|review-rating/,
    items: [
      "Full catalog/search infrastructure (#12)",
      "Payment checkout flow (#24)",
      "Fraud and abuse ML pipelines",
    ],
  },
  {
    test: /distributed-stream-processing/,
    items: [
      "Batch ETL warehouse design (Spark offline)",
      "Exactly-once Kafka broker internals",
      "ML feature store (#99) unless ranking is in scope",
    ],
  },
];

const DEFAULT_OUT_OF_SCOPE = [
  "Detailed frontend/UI pixel implementation",
  "Org structure, staffing, and hiring plan",
] as const;

export function buildAssumptions(slug: string, topic: string): string[] {
  if (slugMatches(slug, [/ride-hailing|food-delivery|geofenc|proximity|eta-|vehicle-tracking|bike-sharing/])) {
    return [
      "Single metro / region unless interviewer asks for multi-city",
      "Mobile clients with intermittent connectivity — server is source of truth",
      "Managed geo + messaging infra (Kafka, Redis, RDS) is acceptable",
    ];
  }

  if (slugMatches(slug, [/payment|wallet|ledger|banking|cryptocurrency|ticketing|ecommerce|order-management/])) {
    return [
      "Strong consistency required on money/inventory paths — clarify idempotency early",
      "External PSP or bank APIs exist; design integration boundaries only",
      "99.99% availability target for the commit/authorize path",
    ];
  }

  if (slugMatches(slug, [/chat|messaging|presence|notification|news-feed|twitter|instagram|reddit|social/])) {
    return [
      "Millions of DAU with heavy fan-out — clarify celebrity/hot-key cases early",
      "Eventual consistency acceptable for non-critical side effects (counts, notifications)",
      "WebSocket or push infrastructure available at the edge",
    ];
  }

  if (slugMatches(slug, [/search|typeahead|crawler|recommendation|ranking|quora/])) {
    return [
      "Index staleness of minutes is acceptable unless real-time is stated",
      "Clarify query QPS vs index update rate early",
      "Managed search/stream stack (Elasticsearch, Kafka) is fine to propose",
    ];
  }

  if (slugMatches(slug, [/consensus|raft|paxos|lock-manager|tracing|broker|cache|job-scheduler/])) {
    return [
      "Distributed systems interview — prioritize correctness under partition/failure",
      "Clarify consistency vs availability trade-off before picking quorum sizes",
      "Team can run managed Kafka/etcd/RDS; focus on application semantics",
    ];
  }

  return [
    `Clarify scale (DAU, QPS, data volume) for ${topic} in the first 5 minutes`,
    "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
    "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks",
  ];
}

export function buildClarifyingQuestions(slug: string, topic: string, trips: string | undefined) {
  const tripTopics = trips ? splitTripsIntoScopeTopics(trips) : [];
  const specific: { question: string; why: string }[] = [];

  if (slugMatches(slug, [/ride-hailing|food-delivery|vehicle-tracking/])) {
    specific.push({
      question: "What city scale — concurrent trips, drivers, location update rate?",
      why: "Drives geo-index choice, matching QPS, and streaming ingestion throughput.",
    });
  } else if (slugMatches(slug, [/payment|wallet|ledger|banking/])) {
    specific.push({
      question: "Authorize-only vs capture later? Refunds and chargebacks in scope?",
      why: "Sets idempotency, ledger, and reconciliation boundaries.",
    });
  } else if (slugMatches(slug, [/news-feed|twitter|instagram|timeline/])) {
    specific.push({
      question: "Fan-out on write vs read vs hybrid? Any celebrity users?",
      why: "The defining trade-off for social feed architecture.",
    });
  } else if (slugMatches(slug, [/search|typeahead|crawler/])) {
    specific.push({
      question: "Query QPS vs document corpus size vs index freshness SLA?",
      why: "Separates retrieval path from indexing pipeline design.",
    });
  } else if (tripTopics.length > 0) {
    specific.push({
      question: `Which of these is highest priority: ${tripTopics.slice(0, 3).join(", ")}?`,
      why: "Forces scope negotiation — senior candidates trim before drawing boxes.",
    });
  }

  const universal = [
    {
      question: "What scale should we design for — DAU, QPS, data volume?",
      why: "Drives every capacity decision; shows structured thinking.",
    },
    {
      question: "What are the read vs write patterns on the critical path?",
      why: "Determines caching, DB choice, and replication topology.",
    },
    {
      question: "What consistency and durability guarantees are required?",
      why: "Separates strong-consistency paths from eventual ones — a senior differentiator.",
    },
  ];

  return [...specific, ...universal].slice(0, 5);
}
