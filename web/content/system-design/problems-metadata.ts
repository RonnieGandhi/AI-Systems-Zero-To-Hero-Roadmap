export const PROBLEMS_METADATA: Record<string, { tripsPeopleUp: string }> = {
  "01-url-shortener": {
    "tripsPeopleUp": "Key generation service (KGS), base62 vs hashing, 301 vs 302, cache-aside with Redis, Cassandra partitioning ΓÇö the \"simple\" problem where interviewers go **very deep** on trade-offs"
  },
  "02-api-rate-limiter": {
    "tripsPeopleUp": "Token bucket vs sliding window log vs sliding window counter, distributed rate limiting with Redis + Lua, race conditions in `GET-then-SET`, rate limiting at API gateway vs application layer"
  },
  "27-distributed-cache": {
    "tripsPeopleUp": "Consistent hashing with virtual nodes, eviction policies (LRU/LFU internals), cache stampede / thundering herd, write-through vs write-behind vs write-around, hot key mitigation"
  },
  "31-distributed-worker-queue": {
    "tripsPeopleUp": "Partitioning & consumer groups, exactly-once semantics, ISR replication, offset management, dead-letter queues, backpressure ΓÇö **foundational** for half the other problems"
  },
  "32-distributed-message-broker": {
    "tripsPeopleUp": "Append-only log, offset-based consumer tracking, consumer groups, message replay, pull-based consumption, log compaction, schema evolution ΓÇö **contrast with Worker Queue (31_1)**"
  },
  "06-news-feed-system": {
    "tripsPeopleUp": "Fan-out on write vs read vs **hybrid**, celebrity problem, feed ranking with ML, precomputed timelines in Redis, sharding social graph"
  },
  "07-real-time-chat": {
    "tripsPeopleUp": "WebSocket connection management at scale, message ordering guarantees, read receipts, group chat fan-out, offline message queue, end-to-end encryption architecture"
  },
  "05-notification-system": {
    "tripsPeopleUp": "Multi-channel delivery (push/SMS/email), priority queues, deduplication, rate limiting per user, template rendering, delivery guarantees vs best-effort"
  },
  "04-unique-id-generator": {
    "tripsPeopleUp": "Snowflake ID, UUID trade-offs, clock skew handling, database ticket servers, k-sortable IDs ΓÇö tiny problem but the **depth of clock reasoning** catches people"
  },
  "03-key-value-store": {
    "tripsPeopleUp": "LSM trees vs B-trees, WAL, compaction strategies, consistent hashing, vector clocks for conflict resolution, tunable consistency (quorum reads/writes)"
  },
  "12-search-engine": {
    "tripsPeopleUp": "Inverted index construction, TF-IDF / BM25 scoring, index sharding & replication, query parsing & spell correction, ranking pipeline (retrieval ΓåÆ re-ranking), snippet generation"
  },
  "11-typeahead-autocomplete": {
    "tripsPeopleUp": "Trie with frequency, precomputed top-K per prefix, data collection pipeline, sampling for scale, prefix-based sharding, Zookeeper for trie updates"
  },
  "13-web-crawler": {
    "tripsPeopleUp": "BFS with politeness, URL frontier design, robots.txt, duplicate detection (simhash/minhash), DNS resolution caching, distributed coordination"
  },
  "19-ride-hailing-uber": {
    "tripsPeopleUp": "Geospatial indexing (S2/H3 cells), real-time supply/demand matching, dispatch algorithm, ETA prediction, surge pricing trigger, trip state machine"
  },
  "28-distributed-job-scheduler": {
    "tripsPeopleUp": "Exactly-once execution, task deduplication, priority scheduling, cron expression parsing, fault-tolerant task pickup with distributed locks, job DAGs"
  },
  "24-payment-gateway": {
    "tripsPeopleUp": "Idempotency keys, two-phase payment (authorize ΓåÆ capture), PSP integration, reconciliation, ledger design, PCI compliance, handling partial failures"
  },
  "15-video-streaming-platform": {
    "tripsPeopleUp": "Adaptive bitrate streaming (HLS/DASH), video transcoding pipeline, CDN edge caching, pre-signed URLs, chunked upload with resume, view count aggregation"
  },
  "17-cdn": {
    "tripsPeopleUp": "PoP architecture, cache hierarchies (edge ΓåÆ shield ΓåÆ origin), cache invalidation strategies, consistent hashing for origin shielding, TLS termination, geo-routing"
  },
  "25-dropbox-google-drive": {
    "tripsPeopleUp": "File chunking & deduplication, delta sync (rsync), conflict resolution, block-level storage, metadata DB design, notification of changes across devices"
  },
  "33-distributed-tracing": {
    "tripsPeopleUp": "Span propagation (context injection), sampling strategies (head vs tail), trace assembly from distributed spans, storage in columnar DBs, trace ID correlation"
  },
  "41-log-aggregation-search": {
    "tripsPeopleUp": "Agent ΓåÆ collector ΓåÆ indexer pipeline, structured logging, index rotation & retention, full-text search at scale, hot-warm-cold tiering, log-based alerting"
  },
  "34-event-sourcing-system": {
    "tripsPeopleUp": "Event log as source of truth, CQRS pattern, projections/materialized views, snapshot optimization, saga pattern for distributed transactions, temporal queries"
  },
  "22-ecommerce-platform": {
    "tripsPeopleUp": "Catalog service, cart Γåö inventory reservation, order state machine, search with faceted filtering, payment orchestration, seller/buyer split architecture"
  },
  "23-ticketing-system": {
    "tripsPeopleUp": "Seat locking with TTL, distributed transactions for booking, double-booking prevention, pessimistic vs optimistic locking, waiting queue fairness"
  },
  "29-distributed-lock-manager": {
    "tripsPeopleUp": "Redlock algorithm, fencing tokens, lease-based locks, ZooKeeper vs etcd for coordination, lock contention & fairness, clock drift issues"
  },
  "82-google-docs-collaborative-editing": {
    "tripsPeopleUp": "OT (Operational Transformation) vs CRDT, cursor position sync, version vectors, WebSocket session management, conflict-free merges, undo/redo in collaborative context"
  },
  "75-fraud-detection-system": {
    "tripsPeopleUp": "Real-time feature computation, rule engine + ML model ensemble, graph-based fraud rings, false positive management, model retraining pipeline, PII handling"
  },
  "77-stock-exchange-matching-engine": {
    "tripsPeopleUp": "Order book data structure (price-time priority), matching algorithm, lock-free queues, nanosecond latency, market data dissemination, regulatory audit trail"
  },
  "48-recommendation-system": {
    "tripsPeopleUp": "Two-tower model, candidate generation (ANN search), ranking stage, feature store, cold start, exploration vs exploitation, A/B testing integration"
  },
  "84-distributed-consensus-raft-paxos": {
    "tripsPeopleUp": "Leader election, log replication, safety guarantees, membership changes, split-brain prevention ΓÇö **the theoretical backbone** interviewers expect staff engineers to articulate"
  },
  "30-load-balancer": {
    "tripsPeopleUp": "L4 vs L7, consistent hashing, health checks, connection draining, sticky sessions, global server load balancing (GSLB), direct server return"
  },
  "08-twitter-timeline": {
    "tripsPeopleUp": "Fan-out trade-offs from a different angle than News Feed, timeline merging, list-based feeds, retweet mechanics"
  },
  "09-instagram": {
    "tripsPeopleUp": "Photo upload pipeline, CDN + S3 storage, explore/discovery feed, story rendering, hashtag search"
  },
  "45-tiktok": {
    "tripsPeopleUp": "Interest graph vs social graph, engagement-loop optimization, cold-start exploration, short-video pipeline, content safety at upload"
  },
  "21-food-delivery": {
    "tripsPeopleUp": "Three-sided marketplace (user, restaurant, driver), order dispatch, real-time tracking, kitchen prep time estimation, batching orders"
  },
  "68-flash-sale-system": {
    "tripsPeopleUp": "Inventory pre-warming, request queuing, atomic decrement, fairness under extreme write contention, graceful degradation"
  },
  "16-distributed-stream-processing": {
    "tripsPeopleUp": "Windowing (tumbling, sliding, session), watermarks & late data, exactly-once in Flink/Spark, stateful operators, checkpointing"
  },
  "43-trending-topics": {
    "tripsPeopleUp": "Sliding window counting, exponential decay, Count-Min Sketch, heavy hitters algorithm, spam/bot filtering"
  },
  "14-top-k-rankings": {
    "tripsPeopleUp": "Min-heap per partition, map-reduce merge, approximate algorithms, time-decay scoring, multi-level aggregation"
  },
  "38-user-analytics-pipeline": {
    "tripsPeopleUp": "Lambda vs Kappa architecture, event schema evolution, data warehouse star schema, ETL vs ELT, data lake partitioning"
  },
  "61-live-streaming-platform": {
    "tripsPeopleUp": "Ingest ΓåÆ transcode ΓåÆ distribute pipeline, WebRTC vs RTMP, low-latency HLS, chat overlay at scale, DVR functionality"
  },
  "60-video-transcoding-pipeline": {
    "tripsPeopleUp": "DAG-based job orchestration, GPU worker pools, codec selection, chunk-level parallelism, retry & poison pill handling"
  },
  "54-map-rendering-navigation": {
    "tripsPeopleUp": "Tile pyramid (zoom levels), vector vs raster tiles, Dijkstra/A* with contraction hierarchies, offline maps, turn-by-turn state machine"
  },
  "20-proximity-server": {
    "tripsPeopleUp": "Geohash vs QuadTree vs S2, spatial indexing in Redis, radius search, ranking by distance + relevance, geo-sharding"
  },
  "58-realtime-vehicle-tracking": {
    "tripsPeopleUp": "High-frequency location ingestion, geospatial pub/sub, trajectory compression, map matching, historical replay"
  },
  "87-blob-storage-s3": {
    "tripsPeopleUp": "Object metadata store, erasure coding vs replication, multipart upload, garbage collection, pre-signed URLs, consistency model (strong read-after-write)"
  },
  "86-time-series-database": {
    "tripsPeopleUp": "Write-optimized storage (LSM/columnar), downsampling, rollup aggregation, retention policies, tag-based indexing, out-of-order write handling"
  },
  "83-video-conferencing-zoom": {
    "tripsPeopleUp": "SFU vs MCU media servers, WebRTC data channels, bandwidth estimation (REMB/TWCC), simulcast/SVC layers, screen sharing, recording pipeline"
  },
  "85-circuit-breaker": {
    "tripsPeopleUp": "State machine (closed ΓåÆ open ΓåÆ half-open), failure rate thresholds, bulkhead pattern, fallback strategies, integration with service mesh"
  },
  "88-service-discovery": {
    "tripsPeopleUp": "Client-side vs server-side discovery, health check mechanisms, DNS-based vs registry (Consul/etcd), self-registration, stale entry eviction"
  },
  "89-feature-flag-system": {
    "tripsPeopleUp": "Flag evaluation engine, percentage rollouts, user segmentation, kill switches, flag dependency graph, audit trail"
  },
  "80-ab-testing-platform": {
    "tripsPeopleUp": "Experiment assignment (deterministic hashing), metric pipeline, statistical significance engine, interaction effects, guardrail metrics, ramp-up"
  },
  "81-content-moderation-system": {
    "tripsPeopleUp": "Multi-modal detection (text, image, video), ML classifier + human review queue, appeal flow, false positive handling, latency vs accuracy trade-off"
  },
  "76-auth-system-oauth-sso": {
    "tripsPeopleUp": "OAuth 2.0 flows (authorization code, PKCE), JWT lifecycle, refresh token rotation, RBAC vs ABAC, session management, token revocation"
  },
  "78-banking-ledger-system": {
    "tripsPeopleUp": "Double-entry bookkeeping, immutable append-only ledger, ACID at scale, balance snapshot optimization, regulatory audit, cross-ledger settlements"
  },
  "10-reddit-discussion-forum": {
    "tripsPeopleUp": "Nested comment trees (materialized path vs adjacency list vs closure table), hot/best/controversial ranking, subreddit isolation, vote aggregation"
  },
  "51-social-graph-store": {
    "tripsPeopleUp": "Graph DB vs adjacency list in relational, fan-out queries (friends-of-friends), graph partitioning (edge-cut vs vertex-cut), bidirectional edges"
  },
  "91-multiplayer-game-backend": {
    "tripsPeopleUp": "Game loop tick rate, client-side prediction, server reconciliation, lag compensation, spatial partitioning (interest management), UDP vs TCP"
  },
  "98-ad-click-prediction": {
    "tripsPeopleUp": "Feature engineering at serving time, model serving latency, click-through rate prediction, bid optimization, feedback loop, online learning"
  },
  "90-realtime-bidding-system": {
    "tripsPeopleUp": "100ms bid deadline, bid request/response protocol (OpenRTB), budget pacing, frequency capping, auction types (first-price vs second-price)"
  },
  "92-p2p-file-transfer-bittorrent": {
    "tripsPeopleUp": "Piece selection (rarest first), peer discovery (DHT/tracker), tit-for-tat incentive, NAT traversal (STUN/TURN), swarm management"
  },
  "102-cdc-pipeline": {
    "tripsPeopleUp": "Log-based CDC (WAL/binlog), replication slots, outbox pattern, schema evolution, initial snapshot + streaming, exactly-once via idempotent sinks ΓÇö **the pattern that enables microservice decomposition and CQRS**"
  },
  "103-workflow-orchestration-temporal": {
    "tripsPeopleUp": "Durable execution via event-sourced replay, saga pattern with compensation, activity idempotency, workflow versioning, long-running timers, orchestration vs choreography ΓÇö **the answer to \"how do you coordinate multi-step distributed transactions?\"**"
  },
  "26-pastebin": {
    "tripsPeopleUp": "Simpler variant of URL Shortener ΓÇö blob storage, TTL, access control. Good warm-up."
  },
  "18-music-streaming": {
    "tripsPeopleUp": "Audio streaming protocols, playlist service, offline sync, codec selection, CDN delivery"
  },
  "64-podcast-delivery-platform": {
    "tripsPeopleUp": "RSS ingestion, audio processing, CDN distribution, subscription management, download tracking"
  },
  "63-thumbnail-generation-service": {
    "tripsPeopleUp": "Async job queue, image resizing, format conversion, CDN caching, idempotent generation"
  },
  "62-image-processing-pipeline": {
    "tripsPeopleUp": "Multi-step pipeline, worker pools, retry logic, output storage, webhook callbacks"
  },
  "49-ephemeral-stories": {
    "tripsPeopleUp": "24-hour TTL, viewer list tracking, story ring ordering, CDN pre-warming, soft delete"
  },
  "50-user-presence-system": {
    "tripsPeopleUp": "Heartbeat mechanism, WebSocket state, presence fan-out to friends, coalescing updates"
  },
  "52-follower-following-system": {
    "tripsPeopleUp": "Denormalized counters, fan-out implications, asymmetric follows, count consistency"
  },
  "53-mentions-tagging-system": {
    "tripsPeopleUp": "@-mention parsing & indexing, notification trigger, privacy checks, reverse index"
  },
  "35-live-likes-reactions": {
    "tripsPeopleUp": "High-throughput write aggregation, buffered counters, WebSocket broadcast, animation sync"
  },
  "36-live-comments-system": {
    "tripsPeopleUp": "Ordered message delivery, comment fan-out, profanity filtering, rate limiting per user"
  },
  "42-like-count-high-profile": {
    "tripsPeopleUp": "Eventual consistency for counters, sharded counters, read-your-writes for liker, cache warming"
  },
  "44-top-k-shared-articles": {
    "tripsPeopleUp": "Lossy counting, time-window leaderboards, map-reduce aggregation, approximation algorithms"
  },
  "39-distributed-metrics-aggregation": {
    "tripsPeopleUp": "StatsD-style push model, pre-aggregation at agents, rollup storage, percentile computation"
  },
  "40-realtime-dashboard-metrics": {
    "tripsPeopleUp": "WebSocket push, materialized view refresh, time-range queries, downsampling for display"
  },
  "37-oncall-escalation-system": {
    "tripsPeopleUp": "Escalation policy state machine, schedule management, acknowledgment timeout, multi-channel alert"
  },
  "55-geofencing-service": {
    "tripsPeopleUp": "Point-in-polygon tests, geofence event triggers, R-tree indexing, batch vs streaming detection"
  },
  "56-foursquare-checkins": {
    "tripsPeopleUp": "Location verification, venue search, check-in feed, gamification (badges), privacy controls"
  },
  "57-eta-calculation-service": {
    "tripsPeopleUp": "Real-time traffic data ingestion, graph-based routing with live weights, ML-based prediction, caching route segments"
  },
  "59-bike-sharing-system": {
    "tripsPeopleUp": "Station inventory, rebalancing algorithm, trip lifecycle, pricing engine, IoT lock integration"
  },
  "46-tinder": {
    "tripsPeopleUp": "Recommendation + geo filtering, swipe queue pre-computation, mutual match detection, Elo/Glicko scoring"
  },
  "47-quora": {
    "tripsPeopleUp": "Question deduplication, answer ranking, topic graph, expertise scoring, knowledge base search"
  },
  "65-video-recommendation-engine": {
    "tripsPeopleUp": "Two-stage retrieval + ranking (variant of Batch 1 #28), user/item embeddings, real-time feature updates, diversity injection"
  },
  "67-shopping-cart-system": {
    "tripsPeopleUp": "Guest vs logged-in cart merge, cart Γåö inventory sync, pricing at checkout, session management"
  },
  "66-inventory-management-system": {
    "tripsPeopleUp": "Reserved vs available stock, warehouse distribution, eventual consistency, oversell protection"
  },
  "69-order-management-system": {
    "tripsPeopleUp": "Order state machine, fulfillment orchestration, return/refund flow, event-driven status updates"
  },
  "70-review-rating-system": {
    "tripsPeopleUp": "Aggregated rating computation, spam detection, verified purchase, helpful vote ranking"
  },
  "71-price-comparison-engine": {
    "tripsPeopleUp": "Web scraping pipeline, price normalization, product matching (entity resolution), alerting"
  },
  "72-coupon-discount-engine": {
    "tripsPeopleUp": "Rule engine, stacking policies, redemption limits (atomic counter), coupon code generation"
  },
  "73-surge-pricing-system": {
    "tripsPeopleUp": "Real-time supply/demand ratio, dynamic multiplier, zone-level pricing, price smoothing, passenger communication"
  },
  "74-digital-wallet-system": {
    "tripsPeopleUp": "Balance consistency (serializable transactions), top-up/withdraw flows, P2P transfer, fraud checks, KYC integration"
  },
  "79-multi-currency-payment": {
    "tripsPeopleUp": "FX rate service, settlement currency, rounding rules, multi-PSP routing, cross-border compliance"
  },
  "93-email-service-gmail": {
    "tripsPeopleUp": "SMTP relay, mailbox storage, search indexing, spam filtering (Bayesian + ML), threading, attachment storage"
  },
  "94-cryptocurrency-exchange": {
    "tripsPeopleUp": "Variant of stock exchange + wallet ΓÇö hot/cold wallet, blockchain confirmation, order matching"
  },
  "95-leaderboard-system": {
    "tripsPeopleUp": "Redis sorted sets, rank queries, sharded leaderboards, time-scoped boards, tie-breaking"
  },
  "96-hotel-booking-system": {
    "tripsPeopleUp": "Variant of ticketing ΓÇö room availability calendar, overbooking policy, cancellation, price optimization"
  },
  "97-backup-disaster-recovery": {
    "tripsPeopleUp": "RPO/RTO definitions, incremental backups, cross-region replication, failover orchestration, DR drills"
  },
  "99-ml-feature-store": {
    "tripsPeopleUp": "Online vs offline store, feature freshness, point-in-time correctness, feature serving latency, backfill"
  },
  "100-shared-calendar-system": {
    "tripsPeopleUp": "Recurring event expansion, timezone handling, free/busy lookup, invitation RSVP, CalDAV sync"
  },
  "101-search-ranking-learning-to-rank": {
    "tripsPeopleUp": "Pointwise/pairwise/listwise ranking, feature engineering for search, NDCG evaluation, online/offline metrics"
  }
};
