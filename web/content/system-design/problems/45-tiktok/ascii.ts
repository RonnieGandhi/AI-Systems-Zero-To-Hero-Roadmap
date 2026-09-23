export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                      CLIENTS                                                                                     │
│                                                                                                                                  │
│  ┌────────────────────┐      ┌────────────────────────┐      ┌─────────────────────────┐                                         │
│  │ Feed Player        │      │ Upload + Creation      │      │ Social / Engagement     │                                         │
│  │ • Prefetch N+1..N+3│      │ • Record / edit        │      │ • Like / comment        │                                         │
│  │ • Adaptive bitrate │      │ • Effects / music      │      │ • Share / follow        │                                         │
│  │ • Swipe / watch    │      │ • Presigned S3 URL     │      │ • Watch / skip signals  │                                         │
│  │   beacons          │      │ • Direct raw upload    │      │   through API           │                                         │
│  └──────────┬─────────┘      └───────────┬────────────┘      └───────────┬─────────────┘                                         │
└─────────────┼────────────────────────────┼───────────────────────────────┼───────────────────────────────────────────────────────┘
              │                            │                               │
              │ API requests               │                               │
              ▼                            ▼                               ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                           API GATEWAY / L7 LOAD BALANCER                                                                         │
│                    Auth (JWT), rate limits, routing, geo routing                                                                 │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
              │                         │                         │                         │
              ▼                         ▼                         ▼                         ▼
        ┌─────────────┐           ┌────────────┐           ┌─────────────┐           ┌─────────────┐
        │ Feed        │           │ Upload /   │           │ Social      │           │ Engagement  │
        │ Service     │           │ Publish    │           │ Service     │           │ Ingest      │
        │ GET FYP /   │           │ Publish API│           │ Likes /     │           │ validate +  │
        │ Following   │           │            │           │ Comments /  │           │ batch/event │
        └──────┬──────┘           └──────┬─────┘           │ Follows     │           └──────┬──────┘
               │                         │                 └──────┬──────┘                  │
               │                         │                        │                         │
               │                         ▼                        ├──► MySQL Social Graph   │
               │               ┌─────────────────────┐            │                         │ engagement events
               │               │ MySQL + Tx Outbox   │            └──► Cassandra Likes /    │
               │               │ Video metadata      │                 Comments             │
               │               │ upload_ready event  │                                      │
               │               └──────────┬──────────┘                                      │
               │                          │ Debezium CDC                                    │
               │                          ▼                                                 │
               │               ┌───────────────────────────────┐                            │
               │               │       KAFKA EVENT BACKBONE    │◄───────────────────────────┘
               │               │ Sources: CDC | telemetry      │
               │               │ RF=3 | 7 day retention        │
               │               │ video-lifecycle | engagement  │
               │               │ social-events                 │
               │               └───────────────┬───────────────┘
               │                               │
               │                               │ async fan-out
               │                               ▼
               │       ┌───────────────────────────────────────────────────────────────────────────────┐
               │       │ ASYNC CONSUMERS                                                               │
               │       │ - Video Ingestion / Safety → S3 + MySQL     Flink Features → Redis            │
               │       │ - Trending → Redis                         Vector Indexer → HNSW              │
               │       │ - Search Indexer → Search Index            Notifications → APNs / FCM         │
               │       │ - Analytics → ClickHouse                   Spark Training → Offline Features  │
               │       └───────────────────────────────────────────────────────────────────────────────┘
               │
               └──► Recommendation request / refresh → ranking pipeline → Redis feed:{user_id}

┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                            VIDEO INGESTION / PUBLICATION PIPELINE                                                                │
│  Scale: 10M uploads/day | 150 TB/day ingest | automated pass path targets < 60 s to watchable                                    │
│                                                                                                                                  │
│  Client ──presigned URL / raw upload──► S3                                                                                       │
│                  │                                                                                                               │
│                  │ publish request                                                                                               │
│                  ▼                                                                                                               │
│  Upload / Publish ──► MySQL + Tx Outbox ──► Debezium CDC ──► Kafka: upload_ready                                                 │
│                                                                        │                                                         │
│                                                                        ▼                                                         │
│  GPU workers ──► 360p / 480p / 720p / 1080p HLS + thumbnails + audio fingerprint ──► Automated safety checks                     │
│                                                                        │                                                         │
│  Video embeddings ──► 128 dimension vector ──► HNSW Vector Index after transcoding and safety eligibility                        │
│                                                                        │                                                         │
│                                  PROCESSING OUTCOME                                                                              │
│                                  Safe ──► MySQL publish tx ──► status = published ──► Kafka: published                           │
│                                  Borderline ──► processing + human review                                                        │
│                                  Unsafe ──► rejected                                                                             │
│                                  Removed ──► MySQL status = removed ──► Kafka: removed ──► invalidate derived state              │
│                                                                                                                                  │
│                                  Published / removed events fan out independently to vector, search, recommendation,             │
│                                  discovery, and playback consumers. CDN purge runs when the safety SLO requires it.              │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                              RECOMMENDATION / FOR YOU PAGE                                                                       │
│                       Feature store + retrieval + ranking + reranking                                                            │
│                                                                                                                                  │
│  Feed Service ──► recommendation request / refresh ──► ranking pipeline ──► Redis feed:{user_id}                                 │
│  Kafka engagement ──► Flink ──► Redis user/video features | published video lifecycle ──► HNSW / eligibility                     │
│  Offline feature store ──► cold-start profiles                                                                                   │
│                                                                                                                                  │
│  Scale: 500M DAU | 75B plays/day | ~870K plays/sec | ~43.4K feed req/sec                                                         │
│  Feature fetch: 20 ms | HNSW ANN: 30 ms | Neural ranker: 50 ms | Business reranking: 10 ms                                       │
│                                                                                                                                  │
│  STAGE 1  Two Tower Dual Encoder + HNSW ANN                                                                                      │
│           10M active published videos ─────────► 10,000 candidates                                                               │
│           128 dimension user/video embeddings | regional ANN read replicas                                                       │
│                                             │                                                                                    │
│                                             ▼                                                                                    │
│  PRE RANKER  10,000 ─────────► 1,000 candidates before expensive neural inference                                                │
│                                             │                                                                                    │
│                                             ▼                                                                                    │
│  STAGE 2  Single Tower Neural Ranker / Mixture of Experts                                                                        │
│           Predict P(complete), P(rewatch), P(share), P(comment), P(like), P(skip)                                                │
│           1,000 ───────────────────────────► 500 ranked videos                                                                   │
│                                              │                                                                                   │
│                                              ▼                                                                                   │
│  STAGE 3  Business Rules + Diversity                                                                                             │
│           • Max 2 consecutive same creator or theme  • Epsilon greedy 10% fresh slots                                            │
│           • Creator fatigue penalty                    • Safety verification                                                     │
│           500 ─────────────────────────────► 200 curated video IDs                                                               │
│                                              │                                                                                   │
│                                              ▼                                                                                   │
│  Redis feed:{user_id}: 200 item buffer | 2h TTL                                                                                  │
│  Replenish when the session is active and the buffer is low, features change materially, or refresh is due.                      │
│  Read path: Redis first, then lightweight session aware reranking using seen, skip, and completion state.                        │
│  Cache miss / expiry: serve regional trending or popular candidates while rebuilding personalization in background.              │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                      FEED SERVING                                                                                │
│                                                                                                                                  │
│  PRIMARY FYP | Client → API Gateway → Feed Service → Redis → filter/rerank → MySQL metadata → signed HLS URL                     │
│              | Recommendation → Redis feed:{user_id} → Feed Service | p99 < 500 ms | availability 99.99%                         │
│    1. Read up to 20 candidate IDs from Redis feed:{user_id}.                                                                     │
│    2. Filter to status = published, then enforce privacy, blocks, availability, and recently seen state.                         │
│    3. Apply lightweight session aware reranking using recent completions, skips, and seen state.                                 │
│    4. Hydrate final items with authoritative metadata and return short lived signed HLS playlist URLs.                           │
│    5. On cache miss, use regional trending / popular pools and rebuild personalization asynchronously.                           │
│                                                                                                                                  │
│  SECONDARY FOLLOWING FEED                                                                                                        │
│    Social Service → MySQL Social Graph → ordinary creators fan out on write → Redis follower timelines → Feed Service.           │
│    High follower creators use creator timelines / posts for fan out on read.                                                     │
│    Separate creator → follower and follower → followee graph paths avoid cross shard scans.                                      │
│    Privacy and block rules are authoritative before candidates reach the client.                                                 │
│                                                                                                                                  │
│  PLAYBACK: Client ──► signed HLS URL ──► CDN edge ──► S3 on origin miss                                                          │
│  Prefetch: current video ──► N+1 / N+2 / N+3 | Playback start < 2 s | CDN TTFB < 100 ms                                          │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                           NOTIFICATIONS + TRENDING + ANALYTICS                                                                   │
│                                                                                                                                  │
│  Kafka committed events ──► Notifications ──► recipient → preferences → dedupe → rate limit → APNs / FCM → retry → DLQ           │
│  Kafka engagement ────────► Flink Trending ──► Redis trending:{region} ──► discovery / viral notification triggers               │
│  Kafka engagement/social ─► Flink Analytics ──► ClickHouse ──► daily Spark reconciliation                                        │
│                                                                                                                                  │
│  APNs / FCM ──► Client | Redis trending:{region} ──► discovery | ClickHouse ──► creator analytics                                │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                  DATA / STORAGE                                                                                  │
│                                                                                                                                  │
│  ┌──────────────────────┐  ┌──────────────────────┐  ┌──────────────────────┐  ┌──────────────────────┐                          │
│  │ S3 + Multi Region CDN│  │ MySQL + Vitess       │  │ Redis Cluster        │  │ Cassandra            │                          │
│  │ Raw + HLS media      │  │ Video metadata       │  │ FYP + follower feeds │  │ Likes                │                          │
│  │ Thumbnails           │  │ Privacy / status     │  │ User/video features  │  │ Comments             │                          │
│  │ Signed playback      │  │ Social graph         │  │ Seen state           │  │ Time buckets         │                          │
│  │ 225 PB/day egress    │  │ Notification prefs   │  │ Trending ZSETs       │  │ High write load      │                          │
│  │                      │  │ Transactional outbox │  │ Regional fallback    │  │                      │                          │
│  └──────────────────────┘  └──────────────────────┘  └──────────────────────┘  └──────────────────────┘                          │
│                                                                                                                                  │
│  ┌──────────────────────┐  ┌──────────────────────┐  ┌──────────────────────┐  ┌──────────────────────┐                          │
│  │ HNSW Vector Index    │  │ Search Index         │  │ ClickHouse           │  │ Offline Feature      │                          │
│  │ 10M active videos    │  │ Published metadata   │  │ Creator analytics    │  │ Store                │                          │
│  │ 128 dim embeddings   │  │ hashtags / handles   │  │ Near real time       │  │ Cold user profiles   │                          │
│  │ Regional replicas    │  │ captions / sounds    │  │ + daily reconcile    │  │ Training features    │                          │
│  │ ANN candidate recall │  │ tombstone on delete  │  │                      │  │ S3 backed            │                          │
│  └──────────────────────┘  └──────────────────────┘  └──────────────────────┘  └──────────────────────┘                          │
│                                                                                                                                  │
│  Recovery: replay retained Kafka events to rebuild Redis derived state and counters, and regenerate expired feed buffers.        │
│  MySQL remains authoritative for video status, privacy, notification preferences, and relationship metadata. Derived indexes     │
│  and feature replicas repair asynchronously from durable sources when required.                                                  │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
`;
