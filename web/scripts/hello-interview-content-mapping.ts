/**
 * Internal reference only — NOT rendered on the website.
 * Maps scraped Hello Interview HLD material (content-ref/) to our problems & core concepts.
 * Used for content-gap analysis; never link to or expose content-ref paths in the UI.
 *
 * Run: npx tsx scripts/hello-interview-content-mapping.ts
 */

export type MappingKind =
  | "direct-problem"
  | "partial-problem"
  | "core-concept"
  | "interview-pattern"
  | "technology-deep-dive"
  | "framework"
  | "meta";

export type HelloInterviewMapping = {
  /** Short label derived from scraped page title */
  helloTopic: string;
  kind: MappingKind;
  /** Our system-design problem slug(s), e.g. "01-url-shortener" */
  problemSlugs: string[];
  /** Our core-concept slug(s), e.g. "12-caching-patterns-and-invalidation" */
  conceptSlugs: string[];
  /** Gaps we addressed or still worth enriching in our content */
  enrichmentNotes: string;
};

/** Hello Interview scraped pages → our catalog */
export const HELLO_INTERVIEW_MAPPINGS: HelloInterviewMapping[] = [
  // ─── Direct problem matches ───────────────────────────────────────────────
  {
    helloTopic: "URL Shortener (Bitly)",
    kind: "direct-problem",
    problemSlugs: ["01-url-shortener"],
    conceptSlugs: ["01-back-of-the-envelope-estimation", "05-consistent-hashing", "12-caching-patterns-and-invalidation"],
    enrichmentNotes: "KGS vs hash trade-off, 301/302 analytics, cache-aside — already strong; add interview delivery framing.",
  },
  {
    helloTopic: "Distributed Rate Limiter",
    kind: "direct-problem",
    problemSlugs: ["02-api-rate-limiter"],
    conceptSlugs: ["13-redis-patterns-for-interview-systems", "15-proxy-and-reverse-proxy-patterns"],
    enrichmentNotes: "Token bucket at gateway vs app; Lua atomicity; sliding window counter.",
  },
  {
    helloTopic: "Distributed Cache (Redis)",
    kind: "direct-problem",
    problemSlugs: ["27-distributed-cache"],
    conceptSlugs: ["05-consistent-hashing", "12-caching-patterns-and-invalidation", "13-redis-patterns-for-interview-systems"],
    enrichmentNotes: "Virtual nodes, hot-key mitigation, cache stampede singleflight.",
  },
  {
    helloTopic: "Distributed Job Scheduler (Airflow)",
    kind: "direct-problem",
    problemSlugs: ["28-distributed-job-scheduler"],
    conceptSlugs: ["17-message-queues-fundamentals", "29-observability-and-distributed-tracing"],
    enrichmentNotes: "Exactly-once vs at-least-once, cron parsing, DAG dependencies.",
  },
  {
    helloTopic: "News Feed (Facebook)",
    kind: "direct-problem",
    problemSlugs: ["06-news-feed-system", "08-twitter-timeline"],
    conceptSlugs: ["04-scaling-0-to-1m-users", "12-caching-patterns-and-invalidation", "31-system-design-interview-patterns"],
    enrichmentNotes: "Fan-out on write vs read vs hybrid; celebrity threshold; cursor pagination not offset.",
  },
  {
    helloTopic: "Messaging App (WhatsApp)",
    kind: "direct-problem",
    problemSlugs: ["07-real-time-chat"],
    conceptSlugs: ["03-network-protocols-http-grpc-websocket-dns", "17-message-queues-fundamentals", "31-system-design-interview-patterns"],
    enrichmentNotes: "WebSocket connection registry, offline queue, delivery receipts, E2E optional.",
  },
  {
    helloTopic: "Photo Sharing (Instagram)",
    kind: "direct-problem",
    problemSlugs: ["09-instagram"],
    conceptSlugs: ["16-cdn-and-edge-delivery", "21-storage-types-block-file-object", "31-system-design-interview-patterns"],
    enrichmentNotes: "Large blob upload pattern; CDN for media; explore feed vs home feed.",
  },
  {
    helloTopic: "Video Streaming (YouTube)",
    kind: "direct-problem",
    problemSlugs: ["15-video-streaming-platform", "61-live-streaming-platform"],
    conceptSlugs: ["16-cdn-and-edge-delivery", "20-stream-processing-basics", "31-system-design-interview-patterns"],
    enrichmentNotes: "Adaptive bitrate, transcoding pipeline, chunked upload, view aggregation.",
  },
  {
    helloTopic: "Top K Videos (YouTube)",
    kind: "direct-problem",
    problemSlugs: ["14-top-k-rankings", "44-top-k-shared-articles"],
    conceptSlugs: ["20-stream-processing-basics", "26-bloom-filter"],
    enrichmentNotes: "Min-heap per partition, tumbling windows, approximate top-K with Count-Min Sketch.",
  },
  {
    helloTopic: "Ride-Sharing (Uber)",
    kind: "direct-problem",
    problemSlugs: ["19-ride-hailing-uber", "20-proximity-server", "57-eta-calculation-service"],
    conceptSlugs: ["09-sharding-and-partitioning", "31-system-design-interview-patterns"],
    enrichmentNotes: "Geospatial indexing (S2/H3), supply-demand matching, surge pricing cross-link.",
  },
  {
    helloTopic: "Food / Local Delivery (Gopuff)",
    kind: "partial-problem",
    problemSlugs: ["21-food-delivery", "59-bike-sharing-system"],
    conceptSlugs: ["11-distributed-transactions-2pc-vs-saga", "31-system-design-interview-patterns"],
    enrichmentNotes: "Three-sided marketplace, dispatch batching, inventory at dark stores.",
  },
  {
    helloTopic: "Payment System (Stripe)",
    kind: "direct-problem",
    problemSlugs: ["24-payment-gateway", "74-digital-wallet-system", "79-multi-currency-payment"],
    conceptSlugs: ["11-distributed-transactions-2pc-vs-saga", "23-wal-and-data-durability"],
    enrichmentNotes: "Idempotency keys, authorize/capture, ledger immutability, reconciliation.",
  },
  {
    helloTopic: "File Storage (Dropbox)",
    kind: "direct-problem",
    problemSlugs: ["25-dropbox-google-drive", "87-blob-storage-s3"],
    conceptSlugs: ["21-storage-types-block-file-object", "24-distributed-file-systems-gfs-hdfs", "27-merkle-tree", "31-system-design-interview-patterns"],
    enrichmentNotes: "Chunking, delta sync, block dedup, resumable multipart upload.",
  },
  {
    helloTopic: "Web Crawler",
    kind: "direct-problem",
    problemSlugs: ["13-web-crawler"],
    conceptSlugs: ["26-bloom-filter", "27-merkle-tree", "28-gossip-protocol"],
    enrichmentNotes: "URL frontier, politeness, Bloom filter sizing, SimHash dedup.",
  },
  {
    helloTopic: "Post Search (Facebook)",
    kind: "direct-problem",
    problemSlugs: ["12-search-engine", "47-quora"],
    conceptSlugs: ["10-indexing-and-query-optimization", "26-bloom-filter"],
    enrichmentNotes: "Inverted index, sharded retrieval, bad solution = unindexed DB scan.",
  },
  {
    helloTopic: "Live Comments",
    kind: "direct-problem",
    problemSlugs: ["36-live-comments-system", "35-live-likes-reactions"],
    conceptSlugs: ["31-system-design-interview-patterns", "03-network-protocols-http-grpc-websocket-dns"],
    enrichmentNotes: "Real-time push pattern; avoid offset pagination for live feeds; WebSocket fan-out.",
  },
  {
    helloTopic: "Collaborative Docs (Google Docs)",
    kind: "direct-problem",
    problemSlugs: ["82-google-docs-collaborative-editing"],
    conceptSlugs: ["03-network-protocols-http-grpc-websocket-dns", "07-cap-theorem-and-consistency-models"],
    enrichmentNotes: "OT vs CRDT; server-side merge requires TLS not E2E for content inspection.",
  },
  {
    helloTopic: "Dating App (Tinder)",
    kind: "direct-problem",
    problemSlugs: ["46-tinder"],
    conceptSlugs: ["09-sharding-and-partitioning", "26-bloom-filter"],
    enrichmentNotes: "Geospatial candidate generation, mutual match atomicity, swipe stack pagination.",
  },
  {
    helloTopic: "Ticket Booking (Ticketmaster)",
    kind: "direct-problem",
    problemSlugs: ["23-ticketing-system", "96-hotel-booking-system"],
    conceptSlugs: ["11-distributed-transactions-2pc-vs-saga", "31-system-design-interview-patterns"],
    enrichmentNotes: "Contention pattern: seat locks, optimistic vs pessimistic, waiting room.",
  },
  {
    helloTopic: "Stock Trading (Robinhood)",
    kind: "direct-problem",
    problemSlugs: ["77-stock-exchange-matching-engine", "94-cryptocurrency-exchange"],
    conceptSlugs: ["23-wal-and-data-durability", "31-system-design-interview-patterns"],
    enrichmentNotes: "Order book price-time priority; matching engine single-threaded per symbol.",
  },
  {
    helloTopic: "Metrics Monitoring (Datadog)",
    kind: "direct-problem",
    problemSlugs: ["39-distributed-metrics-aggregation", "40-realtime-dashboard-metrics", "33-distributed-tracing"],
    conceptSlugs: ["29-observability-and-distributed-tracing", "20-stream-processing-basics"],
    enrichmentNotes: "Time-series rollups, cardinality explosion, downsampling tiers.",
  },
  {
    helloTopic: "Ad Click Aggregator",
    kind: "direct-problem",
    problemSlugs: ["98-ad-click-prediction", "90-realtime-bidding-system"],
    conceptSlugs: ["20-stream-processing-basics", "26-bloom-filter"],
    enrichmentNotes: "Stream aggregation, idempotent click dedup, sub-100ms RTB budget.",
  },
  {
    helloTopic: "Price Tracking (CamelCamelCamel)",
    kind: "direct-problem",
    problemSlugs: ["71-price-comparison-engine"],
    conceptSlugs: ["20-stream-processing-basics", "12-caching-patterns-and-invalidation"],
    enrichmentNotes: "Crawler + time-series price history; alert on threshold crossing.",
  },
  {
    helloTopic: "News Aggregator (Google News)",
    kind: "partial-problem",
    problemSlugs: ["06-news-feed-system", "43-trending-topics"],
    conceptSlugs: ["20-stream-processing-basics", "26-bloom-filter"],
    enrichmentNotes: "Topic clustering, freshness ranking, publisher crawl pipeline.",
  },
  {
    helloTopic: "Local Business Reviews (Yelp)",
    kind: "partial-problem",
    problemSlugs: ["70-review-rating-system", "56-foursquare-checkins"],
    conceptSlugs: ["10-indexing-and-query-optimization", "09-sharding-and-partitioning"],
    enrichmentNotes: "Geospatial search, Wilson score ranking, review spam detection.",
  },
  {
    helloTopic: "Online Auction (eBay)",
    kind: "partial-problem",
    problemSlugs: ["23-ticketing-system", "68-flash-sale-system"],
    conceptSlugs: ["31-system-design-interview-patterns", "11-distributed-transactions-2pc-vs-saga"],
    enrichmentNotes: "Strong consistency for bids; contention on hot items; proxy bidding.",
  },
  {
    helloTopic: "Fitness Tracking (Strava)",
    kind: "partial-problem",
    problemSlugs: ["58-realtime-vehicle-tracking", "50-user-presence-system", "95-leaderboard-system"],
    conceptSlugs: ["20-stream-processing-basics", "29-observability-and-distributed-tracing"],
    enrichmentNotes: "GPS track ingestion, activity feed, leaderboards — maps to vehicle tracking + leaderboard.",
  },
  {
    helloTopic: "Coding Platform (LeetCode)",
    kind: "partial-problem",
    problemSlugs: ["60-video-transcoding-pipeline", "28-distributed-job-scheduler"],
    conceptSlugs: ["17-message-queues-fundamentals", "31-system-design-interview-patterns"],
    enrichmentNotes: "Sandboxed code execution as async jobs; never run user code in API tier.",
  },
  {
    helloTopic: "ChatGPT",
    kind: "partial-problem",
    problemSlugs: ["48-recommendation-system", "99-ml-feature-store"],
    conceptSlugs: ["31-system-design-interview-patterns"],
    enrichmentNotes: "Token streaming (SSE/WebSocket), context window storage, inference queue — no direct problem yet.",
  },

  // ─── Core concept matches ─────────────────────────────────────────────────
  {
    helloTopic: "CAP Theorem",
    kind: "core-concept",
    problemSlugs: ["03-key-value-store", "07-real-time-chat"],
    conceptSlugs: ["07-cap-theorem-and-consistency-models"],
    enrichmentNotes: "CP vs AP examples; tunable consistency; not binary in practice.",
  },
  {
    helloTopic: "Caching",
    kind: "core-concept",
    problemSlugs: ["27-distributed-cache", "01-url-shortener"],
    conceptSlugs: ["12-caching-patterns-and-invalidation"],
    enrichmentNotes: "Cache-aside, write-through, write-behind; CDN as cache layer; eviction policies.",
  },
  {
    helloTopic: "Consistent Hashing",
    kind: "core-concept",
    problemSlugs: ["27-distributed-cache", "03-key-value-store", "30-load-balancer"],
    conceptSlugs: ["05-consistent-hashing"],
    enrichmentNotes: "Virtual nodes; minimal data movement on scale-out.",
  },
  {
    helloTopic: "Sharding",
    kind: "core-concept",
    problemSlugs: ["03-key-value-store", "22-ecommerce-platform", "51-social-graph-store"],
    conceptSlugs: ["09-sharding-and-partitioning"],
    enrichmentNotes: "Shard key selection; hot spots; cross-shard queries.",
  },
  {
    helloTopic: "Data Modeling",
    kind: "core-concept",
    problemSlugs: [],
    conceptSlugs: ["06-sql-vs-nosql", "10-indexing-and-query-optimization"],
    enrichmentNotes: "Access-pattern-first schema; denormalize for read paths.",
  },
  {
    helloTopic: "Database Indexing",
    kind: "core-concept",
    problemSlugs: ["12-search-engine"],
    conceptSlugs: ["10-indexing-and-query-optimization"],
    enrichmentNotes: "B-tree vs LSM vs inverted; composite and covering indexes.",
  },
  {
    helloTopic: "Data Structures for Big Data",
    kind: "core-concept",
    problemSlugs: ["13-web-crawler", "43-trending-topics", "14-top-k-rankings"],
    conceptSlugs: ["26-bloom-filter"],
    enrichmentNotes: "Bloom filter, Count-Min Sketch, HyperLogLog — expanded in concept 26.",
  },
  {
    helloTopic: "Networking Essentials",
    kind: "core-concept",
    problemSlugs: ["07-real-time-chat", "83-video-conferencing-zoom"],
    conceptSlugs: ["03-network-protocols-http-grpc-websocket-dns"],
    enrichmentNotes: "TCP vs UDP; HTTP/2; WebSocket; DNS Anycast.",
  },
  {
    helloTopic: "API Design",
    kind: "core-concept",
    problemSlugs: [],
    conceptSlugs: ["32-api-contract-and-integration-design", "03-network-protocols-http-grpc-websocket-dns", "15-proxy-and-reverse-proxy-patterns"],
    enrichmentNotes: "Contract layer (errors, webhooks, idempotency) in concept 32; transport in concept 03.",
  },
  {
    helloTopic: "Numbers to Know",
    kind: "core-concept",
    problemSlugs: [],
    conceptSlugs: ["01-back-of-the-envelope-estimation"],
    enrichmentNotes: "Hardware limits cheat sheet added to concept 01.",
  },
  {
    helloTopic: "Time Series Databases",
    kind: "core-concept",
    problemSlugs: ["86-time-series-database", "39-distributed-metrics-aggregation"],
    conceptSlugs: ["33-time-series-and-metrics-storage", "20-stream-processing-basics"],
    enrichmentNotes: "Dedicated TSDB concept 33; rollup tiers and cardinality discipline.",
  },

  // ─── Interview patterns ───────────────────────────────────────────────────
  {
    helloTopic: "Real-time Updates Pattern",
    kind: "interview-pattern",
    problemSlugs: ["07-real-time-chat", "36-live-comments-system", "50-user-presence-system", "58-realtime-vehicle-tracking"],
    conceptSlugs: ["31-system-design-interview-patterns"],
    enrichmentNotes: "WebSocket vs SSE vs long-poll; fan-out to connection servers.",
  },
  {
    helloTopic: "Managing Long Running Tasks",
    kind: "interview-pattern",
    problemSlugs: ["28-distributed-job-scheduler", "60-video-transcoding-pipeline", "62-image-processing-pipeline"],
    conceptSlugs: ["31-system-design-interview-patterns", "17-message-queues-fundamentals"],
    enrichmentNotes: "Async job queue + workers; poll status endpoint; never block HTTP.",
  },
  {
    helloTopic: "Dealing with Contention",
    kind: "interview-pattern",
    problemSlugs: ["23-ticketing-system", "68-flash-sale-system", "96-hotel-booking-system", "77-stock-exchange-matching-engine"],
    conceptSlugs: ["31-system-design-interview-patterns", "11-distributed-transactions-2pc-vs-saga"],
    enrichmentNotes: "Pessimistic vs optimistic locks; queue-based serialization; compare-and-swap.",
  },
  {
    helloTopic: "Scaling Reads",
    kind: "interview-pattern",
    problemSlugs: ["06-news-feed-system", "01-url-shortener", "12-search-engine"],
    conceptSlugs: ["31-system-design-interview-patterns", "08-replication-failover-and-leader-election", "12-caching-patterns-and-invalidation"],
    enrichmentNotes: "Replicas, cache, CDN, read-through, cache stampede mitigation.",
  },
  {
    helloTopic: "Scaling Writes",
    kind: "interview-pattern",
    problemSlugs: ["07-real-time-chat", "35-live-likes-reactions", "38-user-analytics-pipeline"],
    conceptSlugs: ["31-system-design-interview-patterns", "09-sharding-and-partitioning"],
    enrichmentNotes: "Sharding, queues, batching, hierarchical aggregation.",
  },
  {
    helloTopic: "Handling Large Blobs",
    kind: "interview-pattern",
    problemSlugs: ["25-dropbox-google-drive", "87-blob-storage-s3", "09-instagram", "15-video-streaming-platform"],
    conceptSlugs: ["31-system-design-interview-patterns", "21-storage-types-block-file-object"],
    enrichmentNotes: "Presigned URLs, multipart upload, direct-to-object-store.",
  },
  {
    helloTopic: "Multi-step Processes",
    kind: "interview-pattern",
    problemSlugs: ["24-payment-gateway", "69-order-management-system", "103-workflow-orchestration-temporal"],
    conceptSlugs: ["31-system-design-interview-patterns", "19-event-sourcing-and-cqrs", "30-microservices-patterns-strangler-saga-outbox"],
    enrichmentNotes: "Saga orchestration vs choreography; Temporal-style durable workflows.",
  },

  // ─── Technology deep dives ────────────────────────────────────────────────
  {
    helloTopic: "Kafka Deep Dive",
    kind: "technology-deep-dive",
    problemSlugs: ["32-distributed-message-broker", "31-distributed-worker-queue"],
    conceptSlugs: ["18-kafka-architecture-and-guarantees"],
    enrichmentNotes: "Partitions, consumer groups, ISR, log compaction caveats.",
  },
  {
    helloTopic: "Redis Deep Dive",
    kind: "technology-deep-dive",
    problemSlugs: ["27-distributed-cache", "02-api-rate-limiter", "95-leaderboard-system"],
    conceptSlugs: ["13-redis-patterns-for-interview-systems"],
    enrichmentNotes: "Sorted sets, pub/sub, distributed locks, rate limiting.",
  },
  {
    helloTopic: "PostgreSQL Deep Dive",
    kind: "technology-deep-dive",
    problemSlugs: ["78-banking-ledger-system", "24-payment-gateway"],
    conceptSlugs: ["06-sql-vs-nosql", "10-indexing-and-query-optimization"],
    enrichmentNotes: "ACID, MVCC, read replicas, when to shard out.",
  },
  {
    helloTopic: "Cassandra Deep Dive",
    kind: "technology-deep-dive",
    problemSlugs: ["01-url-shortener", "03-key-value-store"],
    conceptSlugs: ["07-cap-theorem-and-consistency-models", "09-sharding-and-partitioning"],
    enrichmentNotes: "Partition key design, quorum reads/writes, LWT for conditional writes.",
  },
  {
    helloTopic: "DynamoDB Deep Dive",
    kind: "technology-deep-dive",
    problemSlugs: ["03-key-value-store", "51-social-graph-store"],
    conceptSlugs: ["06-sql-vs-nosql", "09-sharding-and-partitioning"],
    enrichmentNotes: "Single-table design, GSI, on-demand vs provisioned.",
  },
  {
    helloTopic: "Elasticsearch Deep Dive",
    kind: "technology-deep-dive",
    problemSlugs: ["12-search-engine", "41-log-aggregation-search"],
    conceptSlugs: ["10-indexing-and-query-optimization"],
    enrichmentNotes: "Inverted index, sharding, near-real-time refresh interval.",
  },
  {
    helloTopic: "Flink Deep Dive",
    kind: "technology-deep-dive",
    problemSlugs: ["16-distributed-stream-processing", "38-user-analytics-pipeline"],
    conceptSlugs: ["20-stream-processing-basics", "18-kafka-architecture-and-guarantees"],
    enrichmentNotes: "Watermarks, state, exactly-once checkpointing.",
  },
  {
    helloTopic: "ZooKeeper Deep Dive",
    kind: "technology-deep-dive",
    problemSlugs: ["29-distributed-lock-manager", "88-service-discovery"],
    conceptSlugs: ["08-replication-failover-and-leader-election", "28-gossip-protocol"],
    enrichmentNotes: "ZAB consensus, ephemeral nodes, watches — contrast with etcd/Raft.",
  },
  {
    helloTopic: "Vector Databases",
    kind: "technology-deep-dive",
    problemSlugs: ["48-recommendation-system", "65-video-recommendation-engine", "99-ml-feature-store"],
    conceptSlugs: ["26-bloom-filter"],
    enrichmentNotes: "ANN indexes (HNSW, IVF-PQ); hybrid search with metadata filters.",
  },
  {
    helloTopic: "API Gateway Deep Dive",
    kind: "technology-deep-dive",
    problemSlugs: ["30-load-balancer", "76-auth-system-oauth-sso"],
    conceptSlugs: ["15-proxy-and-reverse-proxy-patterns"],
    enrichmentNotes: "Auth termination, rate limits, routing, global distribution.",
  },

  // ─── Framework / meta ─────────────────────────────────────────────────────
  {
    helloTopic: "System Design Delivery Framework",
    kind: "framework",
    problemSlugs: [], // applies to all 103
    conceptSlugs: ["31-system-design-interview-patterns"],
    enrichmentNotes: "Requirements → entities → API → HLD → deep dives timing.",
  },
  {
    helloTopic: "System Design Interview Patterns (index)",
    kind: "framework",
    problemSlugs: [],
    conceptSlugs: ["31-system-design-interview-patterns"],
    enrichmentNotes: "Seven reusable patterns consolidated in concept 31.",
  },
  {
    helloTopic: "How to scale reads / writes",
    kind: "framework",
    problemSlugs: [],
    conceptSlugs: ["04-scaling-0-to-1m-users", "31-system-design-interview-patterns"],
    enrichmentNotes: "Read scaling playbook and write scaling playbook in concept 31.",
  },
];

/** Problems with no direct Hello Interview page — enrich from patterns & concepts only */
export const OUR_PROBLEMS_WITHOUT_HI_DIRECT_MATCH: string[] = [
  "03-key-value-store",
  "04-unique-id-generator",
  "05-notification-system",
  "10-reddit-discussion-forum",
  "11-typeahead-autocomplete",
  "17-cdn",
  "18-music-streaming",
  "22-ecommerce-platform",
  "26-pastebin",
  "29-distributed-lock-manager",
  "30-load-balancer",
  "33-distributed-tracing",
  "34-event-sourcing-system",
  "37-oncall-escalation-system",
  "41-log-aggregation-search",
  "42-like-count-high-profile",
  "45-tiktok",
  "49-ephemeral-stories",
  "51-social-graph-store",
  "52-follower-following-system",
  "53-mentions-tagging-system",
  "54-map-rendering-navigation",
  "55-geofencing-service",
  "63-thumbnail-generation-service",
  "64-podcast-delivery-platform",
  "66-inventory-management-system",
  "67-shopping-cart-system",
  "69-order-management-system",
  "72-coupon-discount-engine",
  "73-surge-pricing-system",
  "75-fraud-detection-system",
  "80-ab-testing-platform",
  "81-content-moderation-system",
  "84-distributed-consensus-raft-paxos",
  "85-circuit-breaker",
  "86-time-series-database",
  "88-service-discovery",
  "89-feature-flag-system",
  "91-multiplayer-game-backend",
  "92-p2p-file-transfer-bittorrent",
  "93-email-service-gmail",
  "97-backup-disaster-recovery",
  "100-shared-calendar-system",
  "101-search-ranking-learning-to-rank",
  "102-cdc-pipeline",
];

function main() {
  const direct = HELLO_INTERVIEW_MAPPINGS.filter((m) => m.kind === "direct-problem").length;
  const concepts = HELLO_INTERVIEW_MAPPINGS.filter((m) => m.kind === "core-concept").length;
  const patterns = HELLO_INTERVIEW_MAPPINGS.filter((m) => m.kind === "interview-pattern").length;
  const tech = HELLO_INTERVIEW_MAPPINGS.filter((m) => m.kind === "technology-deep-dive").length;

  console.log(`Hello Interview mapping entries: ${HELLO_INTERVIEW_MAPPINGS.length}`);
  console.log(`  Direct problems: ${direct}`);
  console.log(`  Core concepts: ${concepts}`);
  console.log(`  Interview patterns: ${patterns}`);
  console.log(`  Technology deep dives: ${tech}`);
  console.log(`  Our problems without HI direct page: ${OUR_PROBLEMS_WITHOUT_HI_DIRECT_MATCH.length}`);
}

if (require.main === module) {
  main();
}
