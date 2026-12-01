import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "DAU", calculation: "Given", value: "500M" },
  { metric: "Stories posted / day", calculation: "Given", value: "500M" },
  { metric: "Story views / day", calculation: "Given", value: "10B" },
  { metric: "Avg story media size", calculation: "Given", value: "2 MB" },
  { metric: "Upload storage / day", calculation: "500M x 2 MB", value: "1 PB logical media volume (24h window)" },
  { metric: "Average view event rate", calculation: "10B ÷ 86400", value: "~115.7K events/sec" },
  { metric: "Peak story view requests / sec", calculation: "Scenario peak", value: "200K" },
  { metric: "Theoretical CDN transfer / day", calculation: "10B x 2 MB", value: "20 PB/day upper bound before cache savings" },
  { metric: "Storage steady state", calculation: "Given", value: "~1 PB logical raw media (24h window, excluding variants and overhead)" },
];

const createStoryUploadExample = `POST /api/v1/story-uploads HTTP/1.1
Host: api.instagram.com
Authorization: Bearer <user_token>
Content-Type: application/json

{
  "media_type": "video/mp4",
  "size_bytes": 2097152
}

HTTP/1.1 201 Created
Content-Type: application/json

{
  "upload_id": "upload-uuid",
  "upload_url": "https://object-store.example/signed-put-token",
  "expires_at": "2026-03-15T10:15:00Z"
}`;

const postStoryExample = `POST /api/v1/stories HTTP/1.1
Host: api.instagram.com
Authorization: Bearer <user_token>
Idempotency-Key: create-story-uuid
Content-Type: application/json

{
  "upload_id": "upload-uuid",
  "audience": "everyone",
  "stickers": [],
  "mentions": ["@alice"]
}

HTTP/1.1 201 Created
Content-Type: application/json

{
  "story_id": "s-uuid",
  "expires_at": "2026-03-16T10:00:00Z",
  "status": "processing"
}`;

const deleteStoryExample = `DELETE /api/v1/stories/s-uuid HTTP/1.1
Host: api.instagram.com
Authorization: Bearer <user_token>

HTTP/1.1 202 Accepted
Content-Type: application/json

{
  "story_id": "s-uuid",
  "status": "deleting"
}`;

const highlightStoryExample = `POST /api/v1/stories/s-uuid/highlight HTTP/1.1
Host: api.instagram.com
Authorization: Bearer <user_token>
Idempotency-Key: highlight-event-uuid

HTTP/1.1 202 Accepted
Content-Type: application/json

{
  "story_id": "s-uuid",
  "status": "copying_to_highlight_storage"
}`;

const getTrayExample = `GET /api/v1/stories/tray HTTP/1.1
Host: api.instagram.com
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "tray": [
    {
      "user_id": "u-alice",
      "username": "alice",
      "has_unviewed": true,
      "story_count": 3,
      "latest_at": "2026-03-15T09:45:00Z"
    }
  ]
}`;

const viewStoryExample = `GET /api/v1/stories/s-uuid HTTP/1.1
Host: api.instagram.com
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "story_id": "s-uuid",
  "media_url": "https://cdn.instagram.com/stories/s-uuid.mp4?token=<short lived-signature>",
  "posted_at": "2026-03-15T10:00:00Z",
  "view_count": 342,
  "view_count_consistency": "eventual",
  "view_session_id": "view-session-uuid"
}`;

const getStoryViewersExample = `GET /api/v1/stories/s-uuid/viewers?cursor=<opaque_cursor>&limit=100 HTTP/1.1
Host: api.instagram.com
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "viewers": [
    {"user_id": "u-alice", "viewed_at": "2026-03-15T10:02:11Z"}
  ],
  "next_cursor": "<opaque_cursor>"
}`;

const reactStoryExample = `POST /api/v1/stories/s-uuid/reactions HTTP/1.1
Host: api.instagram.com
Authorization: Bearer <user_token>
Idempotency-Key: reaction-event-uuid
Content-Type: application/json

{
  "reaction": "❤️"
}

HTTP/1.1 202 Accepted
Content-Type: application/json

{
  "story_id": "s-uuid",
  "status": "accepted"
}`;

const replyToStoryExample = `POST /api/v1/stories/s-uuid/replies HTTP/1.1
Host: api.instagram.com
Authorization: Bearer <user_token>
Content-Type: application/json

{
  "text": "Great story!"
}

HTTP/1.1 202 Accepted
Content-Type: application/json

{
  "status": "accepted",
  "delivery": "messaging-service"
}`;

const storiesSchema = `CREATE TABLE stories (
    author_id   UUID,
    story_id    TIMEUUID,
    media_url   TEXT,
    processed_media_manifest TEXT,
    media_type  TEXT,
    audience    TEXT,
    status      TEXT,        -- processing, ready, failed
    is_deleted  BOOLEAN,
    posted_at   TIMESTAMP,
    expires_at  TIMESTAMP,
    PRIMARY KEY (author_id, story_id)
) WITH CLUSTERING ORDER BY (story_id DESC)
  AND default_time_to_live = 86400;
-- Per-write updates preserve the remaining lifetime until expires_at.

-- Bucket viewers to avoid a hot Cassandra partition for viral stories.
-- viewer_bucket is derived from a stable hash of viewer_id using 256 buckets.
CREATE TABLE story_viewers (
    story_id      UUID,
    viewer_bucket SMALLINT,
    viewer_id     UUID,
    viewed_at     TIMESTAMP,
    PRIMARY KEY ((story_id, viewer_bucket), viewer_id)
);
-- Each write uses USING TTL with the remaining lifetime until the parent story's expires_at.

CREATE TABLE story_reactions (
    story_id        UUID,
    reaction_bucket SMALLINT,    -- hash(reactor_id) % 256
    reactor_id      UUID,
    reaction        TEXT,
    reacted_at      TIMESTAMP,
    PRIMARY KEY ((story_id, reaction_bucket), reactor_id)
);
-- Each write uses USING TTL with the remaining lifetime until the parent story's expires_at.

-- Durable, bucketed expiry schedule. expiry_bucket is an hour boundary.
CREATE TABLE story_expiry_queue (
    expiry_bucket TIMESTAMP,
    expiry_shard  SMALLINT,
    expires_at    TIMESTAMP,
    story_id      UUID,
    author_id     UUID,
    PRIMARY KEY ((expiry_bucket, expiry_shard), expires_at, story_id)
) WITH default_time_to_live = 172800;
-- expiry_shard = hash(story_id) % 256, allowing the expiry worker to process due buckets incrementally.`;

const redisKeyDesign = `Key                                  Type      TTL      Description
────────────────────────────────────────────────────────────────────────────────────────────
active_stories:{shard}               ZSET      Derived  Author IDs scored by latest active expires_at across 256 shards
tray:{user_id}                       List      5m       Ordered author IDs for the story tray
story_viewed:{viewer}:{author}       ZSET      48h      Derived story IDs scored by expires_at, pruning expired members on access
story_views:{story_id}:{bucket}      Integer   48h      Derived sharded unique-view counter where 32 buckets prevent a viral hot key
Shard counts: 256 active-story shards, 32 view-counter shards
active_shard = hash(author_id) % 256
view_shard = hash(viewer_id) % 32`;

const kafkaEventDesign = `topics:
  story-uploaded:
    partition_key: author_id
    partitions: 64
    retention_hours: 48
    replication_factor: 3
    purpose: "Media processing and transcoding pipeline"
  story-ready:
    partition_key: author_id
    partitions: 64
    retention_hours: 48
    replication_factor: 3
    purpose: "Fan-out only after media processing and moderation succeed"
  story-viewed:
    partition_key: viewer_id
    partitions: 64
    retention_hours: 48
    replication_factor: 3
    purpose: "Asynchronous view tracking and tray state updates"
  story-expired:
    partition_key: author_id
    partitions: 64
    retention_hours: 48
    replication_factor: 3
    purpose: "Derived-state invalidation after logical expiry"
  story-invalidated:
    partition_key: author_id
    partitions: 64
    retention_hours: 48
    replication_factor: 3
    purpose: "Derived-state invalidation after manual deletion or audience changes"
  story-reacted:
    partition_key: reactor_id
    partitions: 32
    retention_hours: 48
    replication_factor: 3
    purpose: "Asynchronous story reaction persistence and notifications"

event_schemas:
  story_uploaded:
    event_id: "uuid"
    story_id: "uuid"
    author_id: "uuid"
    s3_key: "string"
    audience: "everyone | close_friends"
    posted_at: "timestamp"
    expires_at: "timestamp"
  story_ready:
    event_id: "uuid"
    story_id: "uuid"
    author_id: "uuid"
    processed_media_manifest: "string"
    ready_at: "timestamp"
    expires_at: "timestamp"
  story_viewed:
    event_id: "uuid"
    viewer_id: "uuid"
    author_id: "uuid"
    story_id: "uuid"
    viewer_bucket: "integer"
    view_session_id: "uuid"
    timestamp: "timestamp"
  story_reacted:
    event_id: "uuid"
    reactor_id: "uuid"
    author_id: "uuid"
    story_id: "uuid"
    reaction: "string"
    timestamp: "timestamp"
  story_expired:
    event_id: "uuid derived deterministically from story_id + expires_at"
    story_id: "uuid"
    author_id: "uuid"
    expires_at: "timestamp"
    timestamp: "timestamp"
  story_invalidated:
    event_id: "uuid"
    story_id: "uuid"
    author_id: "uuid"
    reason: "deleted | privacy_changed"
    timestamp: "timestamp"

consumer_groups:
  media-processor:
    actions:
      - "Generate image resizes, transcoded video variants, and thumbnails"
      - "Execute automated content moderation"
      - "Upload processed assets to S3 and persist status=ready with the processed media manifest only when expires_at is still in the future and the story is not deleted"
      - "Cassandra CDC publishes story-ready on the verified status=ready transition"
      - "On processing or moderation failure, persist status=failed and do not publish story-ready"
  tray-fanout:
    actions:
      - "Execute ZADD on active_stories:{shard} with score=expires_at after story-ready"
      - "Insert a bucketed story_expiry_queue record keyed by expiry_bucket and expiry_shard"
      - "Invalidate follower tray caches via tray:{follower_id}, where repeated story ready events remain idempotent by story_id"
      - "On story-expired, remove the author from the derived active-story index when no active story remains"
  view-tracker:
    actions:
      - "Use story_id + viewer_id as the durable idempotency key and derive viewer_bucket from viewer_id"
      - "Batch idempotent view records to Cassandra story_viewers and commit Kafka offsets only after the durable write succeeds"
      - "After durable persistence, ZADD story_viewed:{viewer}:{author} with score=expires_at and increment the counter only when the viewer is newly added. Prune members whose score is at or below now, and use replay to repair missing derived Redis state"
  reaction-tracker:
    actions:
      - "Validate active-story visibility before accepting the reaction"
      - "Idempotently upsert the current reaction by story_id + reactor_id and batch write to Cassandra story_reactions"
      - "Emit author notification events only after the durable reaction write"
  invalidation-tracker:
    actions:
      - "Invalidate follower tray caches after story invalidated events"
      - "Refresh or remove derived active-story state after manual deletion or audience changes"

execution_paths:
  synchronous: "Client uploads media through a server-issued object-storage upload reference, the service verifies ownership and records metadata with status=processing, and Cassandra CDC publishes story-uploaded"
  asynchronous: "Media processing and moderation publish story-ready, which drives CDN edge warm-up and tray fan out. An expiry worker processes due story_expiry_queue buckets incrementally and publishes story-expired for derived-state invalidation. Manual deletion and audience changes publish story-invalidated. Cassandra TTL and S3 lifecycle rules perform physical cleanup, while the serving path enforces expires_at"
  staging_cleanup: "An object-storage lifecycle rule reclaims abandoned staging uploads after a short retention window, such as 6 hours"
  dead_letter_queue:
    topic: "story-uploaded-dlq"
    alert_condition: "Media processor consumer lag exceeds 2 minutes"`;

const commonApiErrors = buildApiErrors([], []);

export const content: ProblemContent = {
  slug: "49-ephemeral-stories",
  quickCard: {
    kind: "hld",
    archetype: "A 24-hour media feed with 10B views a day where `expires_at` is checked on every read and TTLs only reclaim space later.",
    decisions: [
      { choice: "Enforce `expires_at` on every serving path", why: "Cassandra TTL and S3 lifecycle rules delete late, so reads reject any story at or after expiry and stale caches cannot extend it." },
      { choice: "Kafka by viewer ID into 256 bucketed viewer partitions", why: "`story_id` + `viewer_id` is the idempotency key, and buckets stop a viral story becoming one hot Cassandra partition." },
      { choice: "Hybrid tray fan-out around a 10,000 follower cutoff", why: "Normal authors push invalidations into follower trays, while celebrities are pulled at tray load to avoid write amplification." },
      { choice: "Publish `story-ready` only after processing and moderation", why: "CDN warm-up and tray fan-out start only for approved media, and Cassandra CDC emits events so there is no dual write." },
    ],
    numbers: [
      { label: "story views per day", value: "10B" },
      { label: "average view events per second", value: "~115.7K events/sec" },
      { label: "daily rotating story media", value: "1 PB" },
      { label: "story tray load p99", value: "< 300ms" },
    ],
    failures: [
      { what: "A celebrity story overloads the CDN origin", fix: "Pre-warm edge PoPs on publish, route fetches through an origin shield, and rate limit concurrent origin fetches per media key." },
      { what: "The tray shows an expired story from a stale Redis entry", fix: "Publish `story-expired` to invalidate `tray:{user_id}`, cut the tray TTL to 2 minutes, and rebuild from Cassandra." },
      { what: "Cassandra compaction lags behind TTL expiry", fix: "Check TTL and TWCS window alignment, inspect the compaction backlog, and run manual major compaction only as a careful operator step." },
    ],
    followUps: [
      "How does a Highlight survive when the original story expires at 24 hours?",
      "An author deletes a story early. How does it vanish from every follower tray?",
      "How would you rank the tray using close friends, unviewed state and affinity?",
    ],
  },
  category: "social",
  difficulty: "medium",
  companies: ["Meta", "Snap", "LinkedIn", "WhatsApp"],
  relatedConcepts: [
    "16-cdn-and-edge-delivery",
    "12-caching-patterns-and-invalidation",
    "04-scaling-0-to-1m-users",
    "31-system-design-interview-patterns",
  ],
  seniorDepth: {
    slug: "49-ephemeral-stories",
    targetLevel: "senior",
    preamble: {
      prompt:
        "Design Instagram Stories with ephemeral photo and video posts that auto-delete after 24 hours. A daily active user base of 500M posts 500M stories per day, and users view a story tray of followed accounts with unviewed ring indicators.",
      clarifyingQuestions: [
        {
          question: "Must the story become inaccessible at exactly 24 hours, or is a few minutes of physical cleanup lag acceptable?",
          why: "Serving authorization can enforce expires_at precisely, while storage cleanup is asynchronous and may require a small operational grace window.",
        },
        {
          question: "Does the poster see who viewed their story?",
          why: "The viewer list generates 10B writes per day, or roughly 115K writes per second, which requires a dedicated high volume asynchronous write path isolated from media serving.",
        },
        {
          question: "How is the story tray ordered, such as pure recency or close friends first?",
          why: "Combining close friends affinity, interaction score, and unviewed ring state requires a multi signal ranking function rather than a simple timestamp sort.",
        },
        {
          question: "Do Highlights (pinned stories) opt out of deletion?",
          why: "Highlights copy media to permanent storage before the 24h TTL fires on the original.",
        },
      ],
      inScope: [
        "24 hour TTL",
        "Viewer list tracking",
        "Story ring ordering",
        "CDN pre warming",
        "Soft delete",
        "Capacity estimation with shown math",
      ],
      outOfScope: [
        "Full ML ranking model training pipeline",
        "Direct messaging and real time chat",
        "Ad insertion and monetization",
      ],
      assumptions: [
        "500M stories/day, 10B views/day, ~1 PB steady-state storage (24h window)",
        "Story tray loads in under 300ms, with logical story inaccessibility enforced within 24 hours plus or minus five minutes",
        "200K peak story view requests/sec",
      ],
    },
    probes: [
      {
        question: "How do you enforce 24 hour expiry without a nightly cron?",
        answer:
          "We enforce story visibility through an explicit expires_at timestamp and use coordinated expiry mechanisms across storage tiers for physical cleanup. The serving path rejects any story at or after expires_at, even if a Redis entry or object remains temporarily. At the database layer, Cassandra story records use a 86400-second default TTL as a guardrail, but each write uses a TTL based on the remaining lifetime until expires_at. Updates preserve that remaining TTL so a soft delete or status update does not accidentally extend retention. Time-Window Compaction Strategy (TWCS) helps reclaim expired TTL data efficiently when the configured time windows align with the write pattern. For media blobs, an S3 lifecycle rule makes /stories/ objects eligible for deletion after 24 hours, but physical object deletion is asynchronous. In memory, Redis metadata and tray keys use TTLs where appropriate, while scored active-story and viewed-state entries are pruned by expires_at. The expiry worker publishes story expired events to invalidate derived indexes and caches, while a sweeper remains only as an operational recovery path. If an author saves a story as a Highlight, the service copies the asset to permanent storage and verifies the copy before the original story expires. At steady state, 500M stories per day averaging 2 MB produce 1 PB of daily rotating logical media volume.",
        level: "senior",
      },
      {
        question: "How do you track viewers without blocking the view path?",
        answer:
          "Tracking 10B views per day requires handling an average of 115.7K events per second asynchronously. When an authorized client starts playback, the service issues a short lived view session and accepts a view beacon only when that session is valid for the viewer and story. The view service then publishes an event to Kafka partitioned by viewer_id to avoid blocking synchronous playback. Each event carries an event_id and view_session_id, and consumers use the story_id + viewer_id pair as the durable idempotency key. Cassandra stores viewers in 256 story-specific buckets, which prevents a viral story from creating one unbounded hot partition. Each viewer row write uses a TTL equal to the remaining lifetime until the parent story's expires_at rather than a fresh 24 hour TTL. Consumer workers batch-write these events and commit Kafka offsets only after the durable write succeeds. For ring state and rapid UI lookups, workers maintain a Redis sorted set keyed as story_viewed:{viewer}:{author}, with each story ID scored by its expires_at and the derived key expiring after 48 hours. Unique view counters use 32 sharded Redis keys per story with a 48 hour TTL so viral content does not create one hot key or unbounded derived-state retention. The counter state is periodically reconciled from Cassandra and Kafka replay can rebuild it after cache loss. When an author requests the viewer list, the service queries the 256 Cassandra buckets with bounded parallelism and merges bucket-local pages using the opaque cursor. The API does not promise a strict global viewed_at ordering, because viewer_id is the Cassandra clustering key used for durable deduplication.",
        level: "senior",
      },
      {
        question: "What signals order the story tray rings?",
        answer:
          "The ranking engine scores each followed author using the formula: Tray score = interaction_score x recency x unviewed_multiplier x close_friend_multiplier − fatigue. The exact weights are scenario assumptions rather than universal ranking constants. An offline Apache Spark pipeline calculates historical interaction affinity daily from direct messages, profile visits, and likes. Story tray results are cached in Redis under tray:{user_id} with a 5 minute TTL. Unviewed stories from an author receive the highest unviewed multiplier. Close friends receive an explicit 2x close_friend_multiplier based on the author's curated audience list, whose durable source of truth is MySQL with Redis as the low latency cache. A fatigue penalty diminishes the rank of authors whose stories the user skipped three or more times during the trailing week.",
        level: "senior",
      },
      {
        question: "How does CDN pre warming avoid origin meltdown on celebrity stories?",
        answer:
          "When a story becomes ready, an asynchronous worker enqueues the processed media manifest into a CDN pre warming pipeline. Background jobs pull the asset from the S3 origin and populate selected edge points of presence before the first viewer opens the tray. For celebrity accounts with more than 10M followers, the system can pre warm the top 20 global edge PoPs as an illustrative capacity strategy. Without pre warming, a celebrity upload could theoretically drive up to 200K story view starts per second toward the origin if every request missed the cache and each viewer downloaded the full 2 MB asset. Operational telemetry monitors edge cache miss ratio and origin bandwidth, with the 5% miss-rate threshold treated as a scenario-specific alert heuristic.",
        level: "staff",
      },
      {
        question: "How do close friends stories differ in privacy and distribution?",
        answer:
          "Close friends membership has a durable MySQL source of truth, with versioned Redis sets used as the fast authorization cache. When an author posts with visibility set to close_friends, the tray and playback services authorize the caller against the current membership version rather than trusting client side filtering. To prevent unauthorized media access, CDN media URLs use short lived signed tokens whose expiration is no later than the story's expires_at. Because an already-issued signed URL is not universally revocable, immediate removal requires very short token lifetimes or an additional CDN authorization and revocation layer. If an author deletes a story before the 24 hour mark, a soft delete sets is_deleted to true and emits an invalidation event through Kafka to purge follower tray caches immediately. The playback path checks status, is_deleted, expires_at, and audience before returning a signed URL. When an author pins a story as a Highlight, the service copies the asset into permanent object storage and verifies the copy before bypassing the original story's 24 hour lifecycle.",
        level: "staff",
      },
      {
        question: "What is the first thing that breaks as traffic grows 10x?",
        answer:
          "The initial point of failure is the CDN origin during a celebrity story upload. If 10M followers receive push notifications and open their trays simultaneously, cold edge caches could request the same 2 MB video from origin, creating a theoretical 20 TB transfer burst if every request misses and downloads the full asset. To mitigate this thundering herd, the platform automatically triggers CDN pre warming on publish for accounts with more than 100K followers, using 100K as an illustrative scenario threshold. It also deploys an origin shield layer to coalesce identical backend requests and rate-limits concurrent origin fetches per media key.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: MVP with S3 and Cron Cleanup",
        description:
          "Upload to S3, metadata in PostgreSQL, and cron jobs delete stories older than 24 hours. The tray is sorted purely by recency without viewer list tracking.",
        components: [
          "Upload API + S3",
          "PostgreSQL story metadata",
          "Cron TTL cleanup",
        ],
        trigger:
          "A scale of 500M stories per day causes cron cleanup jobs to lag and degrades tray load latency beyond 300ms",
      },
      {
        phase: "Phase 2: Native TTL and Viewer Tracking",
        description:
          "Cassandra storage with native TTL set to 86400 seconds, Kafka buffered viewer writes, Redis tray caching with interaction scoring, versioned close friends authorization data, and automated S3 lifecycle rules for media blobs.",
        components: [
          "Cassandra (stories, viewers)",
          "Kafka (view-events)",
          "Redis (tray cache, viewed SETs)",
          "S3 lifecycle policies",
        ],
        trigger:
          "Traffic scaling to 10B views per day generates a viewer list write volume that requires an asynchronous ingestion pipeline",
      },
      {
        phase: "Phase 3: Global Scale with Daily 1 PB Rotation",
        description:
          "CDN edge pre warming for high follower accounts, story ready gating after moderation, close friends ranking boosts, permanent Highlights storage, and soft deletion with instant cache invalidation.",
        components: [
          "CDN pre warm pipeline",
          "Close-friends boost ranking",
          "Highlights permanent storage",
          "Multi-region CDN",
        ],
        trigger:
          "Viral celebrity stories crash the CDN origin and support for the close friends feature launches",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Story tray load p99",
          target: "< 300ms",
          rationale: "Redis cached tray list combined with CDN signed media URLs",
        },
        {
          metric: "Story logical expiry target",
          target: "24h ± 5 minutes",
          rationale: "The serving path enforces expires_at logically. Cassandra TTL and S3 lifecycle provide asynchronous physical reclamation, while the 24h ± 5 minute figure is the scenario target for logical inaccessibility rather than a guarantee of exact physical object deletion timing",
        },
        {
          metric: "Story view start latency",
          target: "< 1 second",
          rationale: "Edge caching on CDN PoPs with proactive pre warming for high follower accounts",
        },
        {
          metric: "View tracking write throughput",
          target: "200K view events/sec peak",
          rationale: "Kafka buffered asynchronous ingestion with bucketed Cassandra writes and idempotent consumer processing",
        },
      ],
      incidents: [
        {
          scenario: "Celebrity story CDN origin overload",
          detection: "Origin bandwidth spike where the cache miss ratio exceeds 20% on stories under one hour old",
          mitigation: "Deploy emergency CDN pre warm routines, route through origin shielding, and rate-limit concurrent upstream fetches",
        },
        {
          scenario: "Cassandra TTL compaction lag",
          detection: "Disk usage grows beyond modeled 24 hour working-set headroom or compaction backlog prevents expected reclamation of expired data",
          mitigation: "Verify TTL and TWCS window alignment, inspect compaction backlog and expired-data reclamation, tune compaction throughput safely, and use manual major compaction only as a controlled operator action after assessing cluster load",
        },
        {
          scenario: "Tray shows expired story",
          detection: "Users report blank story playback caused by stale Redis tray cache entries after story expiry",
          mitigation: "Publish a Kafka story expired event to invalidate the tray:{user_id} cache and reduce tray cache TTL to 2 minutes. Rebuild the affected derived entry from Cassandra when necessary",
        },
      ],
      costDrivers: [
        "CDN transfer upper bound: 10B views/day x 2 MB = 20 PB/day if every view downloads the full asset, while cache hits and partial playback reduce actual egress",
        "S3 storage: 1 PB steady-state logical story media rotating daily, plus processed variants and temporary staging overhead",
        "Cassandra: viewer list writes at 115K/sec average",
        "Kafka: view-event buffering before Cassandra batch write",
      ],
      multiRegion:
        "The CDN layer operates globally with Anycast edge routing. Cassandra and S3 run in regional deployments where story uploads route to the user's home region. Redis tray caches and close friends membership caches are maintained locally in each region, while MySQL remains the durable source of truth for close friends authorization and cache versions are invalidated on membership changes. Story metadata and critical event streams use a tested regional replication path so a secondary region can rebuild derived state after failover. Regional failover requires replicated story metadata and media to a secondary region, or the availability SLO must explicitly exclude a complete regional outage.",
    },
  },
  title: "Design Ephemeral Stories (Instagram Stories)",
  order: 49,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Confirm 24 hour TTL and viewer list tracking constraints. The architecture must support story uploads, follower tray assembly, asynchronous view tracking, and automatic expiry, while clarifying requirements for permanent story highlights.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In the room: ask whether viewer lists must be updated in real time or can tolerate slight lag, because real time writes introduce significant database load.
            </p>
          </div>
          <ul>
            <li><strong>Post stories</strong>: Upload photo and video stories that become inaccessible after 24 hours, with physical storage reclamation occurring asynchronously</li>
            <li><strong>View stories</strong>: Retrieve and watch stories from followed users through a ranked story tray</li>
            <li><strong>Story ring</strong>: Display a colored ring indicator highlighting unviewed stories</li>
            <li><strong>View tracking</strong>: Track and display which accounts viewed each posted story</li>
            <li><strong>Story reactions</strong>: Allow direct replies and emoji reactions to active stories</li>
            <li><strong>Close friends</strong>: Restrict story visibility to an author-curated subset of followers</li>
            <li><strong>Highlights</strong>: Pin selected stories permanently to a user profile to opt out of 24 hour deletion</li>
            <li><strong>Story ordering</strong>: Prioritize close friends and unviewed stories before sorting by recency</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>
            Story tray rendering must load under a few hundred milliseconds. Storage must reclaim expired media automatically. Measure CDN egress for story views separately from upload bandwidth because CDN delivery dominates network costs, and reliable TTL deletion prevents storage bloat across billions of daily views.
          </p>
          <ul>
            <li><strong>Low Latency</strong>: Story tray loads in under 300 ms and media playback begins within 1 second</li>
            <li><strong>Auto-Deletion</strong>: Stories must reliably disappear after 24 hours within a tight operational window</li>
            <li><strong>High Throughput</strong>: Support 500M stories posted per day and 10B daily story views</li>
            <li><strong>High Availability</strong>: Maintain 99.99% availability for story tray rendering and playback</li>
            <li><strong>Eventual Consistency</strong>: View counts and tray indicators converge within seconds in the serving region, while cross-region state follows the configured replication lag</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>
            Daily active users multiplied by stories posted per day and average media file size dictates object storage requirements, while total daily views dictate CDN edge bandwidth and egress capacity.
          </p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            Stories are ephemeral media governed by a 24 hour product lifecycle. The upload workflow stores raw assets in object storage, indexes metadata with explicit expires_at timestamps and processing status, publishes a story ready event only after media processing and moderation succeed, serves follower trays from an in-memory timeline cache, and enforces logical expiry at read time while storage level TTL mechanisms in Amazon S3 and Apache Cassandra handle physical reclamation. Background sweepers remain a recovery mechanism rather than the primary deletion path.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In the room: confirm whether viewer lists fall within primary scope because real time per viewer writes create immense database pressure, whereas batch processing or approximate counters absorb peak traffic gracefully.
            </p>
          </div>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>24 Hour Auto-Deletion Architecture</h3>
            <p>
              The lifecycle moves media from upload through processing, moderation, CDN distribution, tray assembly, and logical expiration. Cassandra story records use a native TTL of 86400 seconds, while Time-Window Compaction Strategy (TWCS) helps reclaim expired TTL data when its windows align with the workload. Amazon S3 lifecycle rules make raw and transcoded media under the <code>/stories/</code> prefix eligible for deletion after 24 hours, but physical deletion is asynchronous. Redis metadata and tray entries use explicit TTLs. The serving path always checks expires_at and is_deleted, so stale caches or objects cannot extend story visibility. A recovery sweeper can repair derived state if an expiry event is missed. For Highlights, the service copies the asset into permanent object storage and verifies the copy before the original story lifecycle ends. When an expired story record is updated, the remaining TTL is preserved so the update does not extend retention.
            </p>
          </section>

          <section>
            <h3>View Tracking and High Volume Writes</h3>
            <p>
              Handling 10B story views per day translates to an average write rate of about 115.7K view events per second. To prevent database degradation on the critical playback path, client view beacons publish directly to a Kafka topic partitioned by viewer ID. Each event carries a stable event_id, and consumer workers batch idempotent writes into a Cassandra <code>story_viewers</code> table bucketed by <code>(story_id, viewer_bucket)</code> with 256 buckets and a 24 hour TTL. For rapid ring rendering in the user interface, workers update a Redis set to answer whether a user has viewed an author&apos;s story. Unique view counters are incremented from deduplicated state and periodically reconciled from Cassandra so at-least-once replays cannot permanently inflate counts. Consumer offsets are committed only after the durable batch write succeeds.
            </p>
          </section>

          <section>
            <h3>Story Tray Ordering Algorithm</h3>
            <p>
              The story tray ranks followed accounts using a dynamic scoring function that balances unviewed state, historical affinity, content freshness, user fatigue, and audience tiering: <code>Score = interaction_score x recency x unviewed_multiplier x close_friend_multiplier − fatigue</code>. The exact weights are scenario assumptions. Offline Apache Spark jobs compute historical interaction scores daily by evaluating direct messages, comments, and profile visits. Close friends receive an explicit 2x multiplier, while unviewed stories receive the highest unviewed multiplier. To maintain sub-300 millisecond response times, computed tray orderings are cached in Redis under <code>tray:&#123;user_id&#125;</code> with a 5 minute TTL. The tray service still filters cached authors against current status and expires_at before returning results.
            </p>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              An event driven Kafka backbone decouples media ingestion from heavy processing, fan out invalidation, expiry events, and asynchronous view logging. Cassandra CDC prevents a direct database-to-Kafka dual write on the story creation path, while story-ready acts as the gate before derived distribution.
            </p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Create Story Upload</h3>
            <p>
              Creates a server-issued upload reference so the client never chooses an arbitrary object-storage path. The upload URL targets a temporary staging object, is scoped to the authenticated user, media type, and size limit, and has a short expiration. Only verified uploads are finalized into the story storage namespace.
            </p>
            <CodeBlock language="http" code={createStoryUploadExample} />
          </section>

          <section>
            <h3>Post Story</h3>
            <p>
              Finalizes a new ephemeral story record after the uploaded object in the staging area is verified, then moves or copies it to the immutable story object path and begins asynchronous media processing and moderation.
            </p>
            <CodeBlock language="http" code={postStoryExample} />
          </section>

          <section>
            <h3>Delete Story</h3>
            <p>
              Authorizes the owner, marks the story deleted immediately for serving authorization, and emits an invalidation event so derived tray state is removed asynchronously.
            </p>
            <CodeBlock language="http" code={deleteStoryExample} />
          </section>

          <section>
            <h3>Save Story to Highlights</h3>
            <p>
              Starts an asynchronous copy of the processed media into permanent highlight storage. The original story remains governed by its 24 hour lifecycle until the durable copy has been verified.
            </p>
            <CodeBlock language="http" code={highlightStoryExample} />
          </section>

          <section>
            <h3>Get Story Tray</h3>
            <p>
              Retrieves the ordered tray of active story circles for the authenticated user, indicating unviewed status and story counts.
            </p>
            <CodeBlock language="http" code={getTrayExample} />
          </section>

          <section>
            <h3>View Story</h3>
            <p>
              Fetches media metadata and a short lived signed CDN playback URL for a specific story while asynchronously recording a view event. The returned view count is eventually consistent. The service rejects stories that are not ready, are deleted, are expired, or are outside the caller&apos;s audience.
            </p>
            <CodeBlock language="http" code={viewStoryExample} />
          </section>

          <section>
            <h3>Get Story Viewers</h3>
            <p>
              Returns a paginated viewer list for the story author after an ownership check. The opaque cursor records progress across the 256 Cassandra viewer buckets. The API does not promise a strict global viewed_at ordering because the durable deduplication key uses viewer_id as the Cassandra clustering column.
            </p>
            <CodeBlock language="http" code={getStoryViewersExample} />
          </section>

          <section>
            <h3>React to Story</h3>
            <p>
              Records an emoji reaction for an active story. Reaction delivery is asynchronous, and the story service enforces the same visibility rules used for playback.
            </p>
            <CodeBlock language="http" code={reactStoryExample} />
          </section>

          <section>
            <h3>Reply to Story</h3>
            <p>
              Accepts a reply and hands delivery to the existing messaging service because real time chat is outside this problem&apos;s scope.
            </p>
            <CodeBlock language="http" code={replyToStoryExample} />
          </section>

          <section>
            <h3>Common Error Responses</h3>
            <p>
              Standard HTTP status codes and error payloads returned by the stories service endpoints.
            </p>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>Cassandra: Stories and Viewers Schema</h3>
            <p>
              Cassandra provides horizontal write scalability and native Time-To-Live (TTL) metadata. Compaction reclaims expired data asynchronously, while the serving path relies on expires_at rather than waiting for compaction to enforce visibility. MySQL owns close friends membership, while Redis contains only derived audience and tray state.
            </p>
            <CodeBlock language="sql" code={storiesSchema} />
          </section>

          <section>
            <h3>Redis Data Structures and Caching Layout</h3>
            <p>
              In-memory data structures accelerate tray assembly, unviewed indicator lookups, and low latency story view metrics. Redis is derived state. Cassandra and MySQL remain the durable sources of truth for story records and close friends membership respectively.
            </p>
            <CodeBlock language="text" code={redisKeyDesign} />
          </section>

          <section>
            <h3>Close Friends Membership Schema</h3>
            <p>
              MySQL is the durable source of truth for close friends membership. Membership changes and the per-author membership version update occur in the same transaction so cached authorization state can be invalidated safely.
            </p>
            <CodeBlock language="sql" code={`CREATE TABLE close_friends_membership_version (
    author_id          BINARY(16) PRIMARY KEY,
    membership_version BIGINT NOT NULL,
    updated_at         TIMESTAMP
);

CREATE TABLE close_friends (
    author_id BINARY(16),
    member_id BINARY(16),
    PRIMARY KEY (author_id, member_id)
);`} />
          </section>

          <section>
            <h3>Close Friends Authorization</h3>
            <p>
              Close friends membership is durable in MySQL and cached in Redis with a membership version. Authorization checks use the versioned cache when fresh, fall back to MySQL on a cache miss or version mismatch, and fail closed when membership state cannot be verified.
            </p>
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <ContentTable
          headers={["Concern", "Solution"]}
          rows={[
            {
              concern: "Story remains visible after 24h",
              solution: "Enforce expires_at on every serving path, then use Cassandra TTL, S3 lifecycle cleanup, Redis derived-state cleanup, and an asynchronous story expired event. Keep the sweeper as a recovery path for missed derived-state updates.",
            },
            {
              concern: "View tracking loss",
              solution: "Buffer view events in Kafka, deduplicate by story_id + viewer_id, write bucketed batches to Cassandra, and commit offsets only after durable success",
            },
            {
              concern: "Media processing failure",
              solution: "Retry transcoding three times with exponential backoff before routing to a dead letter queue and flagging as failed",
            },
            {
              concern: "Story tray staleness",
              solution: "Enforce a 5 minute cache TTL and invalidate entries immediately upon new story posts, story expired events, or manual pull to refresh",
            },
            {
              concern: "Reaction replay or duplicate notification",
              solution: "Idempotently upsert by story_id + reactor_id, use the event_id for replay detection, and publish notification events only after the durable reaction is accepted",
            },
            {
              concern: "Expires while viewing",
              solution: "Revoke new playback authorization at expires_at. If product requirements allow a 5 minute grace period, let already-authorized sessions continue without issuing fresh signed URLs after expiry",
            },
          ]}
        />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Fan-Out for Story Tray</h3>
            <p>
              To assemble the story tray efficiently without overwhelming storage, the system implements a hybrid fan out model. For regular users with fewer than 10,000 followers, using 10,000 as an illustrative scenario cutoff, publishing a story pushes an invalidation signal into each follower&apos;s cached tray. For high profile celebrity accounts with millions of followers, a pure push model would cause massive fan out write amplification. Instead, the system adopts a pull on read approach for celebrity accounts by querying active story state dynamically during tray assembly. Active author membership is sharded across Redis sets. A parallel multi-shard Redis batch can evaluate 1,000 author checks in approximately 5 milliseconds as an illustrative benchmark assumption.
            </p>
          </section>

          <section>
            <h3>Close Friends Privacy</h3>
            <p>
              Close friends relationships have a durable MySQL source of truth and a versioned Redis cache containing approved user identifiers. Privacy rules are strictly enforced on the server during story fetch and playback authorization rather than delegating filtering to client applications. If an author removes a follower from their close friends list, the membership version increments and cache invalidations propagate. A stale or unverifiable membership state fails closed. Existing signed media URLs are short lived and bounded by the story&apos;s expires_at, but immediate revocation of an already issued URL requires very short token lifetimes or an additional CDN authorization and revocation layer.
            </p>
          </section>

          <section>
            <h3>Related Problems and Core Concepts</h3>
            <p>
              Ephemeral media distribution and friend feed assembly connect directly to{" "}
              <Link prefetch={false} href="/system-design/problems/09-instagram" className="content-internal-link">
                Instagram
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/problems/06-news-feed-system" className="content-internal-link">
                News Feed System
              </Link>, and{" "}
              <Link prefetch={false} href="/system-design/problems/08-twitter-timeline" className="content-internal-link">
                Twitter Timeline
              </Link>.
              Direct messaging and conversational interaction excluded from this scope are explored in{" "}
              <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">
                Real-Time Chat
              </Link>.
              High volume video processing and chunked delivery align with{" "}
              <Link prefetch={false} href="/system-design/problems/15-video-streaming-platform" className="content-internal-link">
                Video Streaming Platform
              </Link>.
              To deepen your architectural foundation, review{" "}
              <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">
                CDN and Edge Delivery
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">
                Caching Patterns and Invalidation
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/04-scaling-0-to-1m-users" className="content-internal-link">
                Scaling 0 to 1M Users
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">
                Kafka Architecture and Guarantees
              </Link>, and{" "}
              <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">
                System Design Interview Patterns
              </Link>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25 minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">
                  Skip the advanced staff-level depth unless the interview calls for detailed global scale failure handling.
                </p>
                <ul className="minute-cut-list">
                  <li>Emphasize the 24 hour TTL constraint and storage lifecycle (5 min)</li>
                  <li>Separate media delivery via CDN and S3 from Cassandra metadata storage (6 min)</li>
                  <li>Design the story tray using hybrid push and pull fan out (5 min)</li>
                  <li>Track views with deduplicated counters and asynchronous Kafka pipelines (5 min)</li>
                  <li>Enforce Close Friends privacy, story readiness, deletion, and CDN authorization at fetch time (4 min)</li>
                </ul>
              </li>
              <li>
                Emphasize the 24 hour lifecycle constraint early because stories are ephemeral by design. Explain that Cassandra native TTL marks data for expiry and TWCS helps reclaim expired data efficiently when its windows align with the workload. The serving path still enforces expires_at independently.
              </li>
              <li>
                Decouple large media delivery from structured metadata by serving photos and video via{" "}
                <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">
                  CDN and Edge Delivery
                </Link>{" "}
                backed by Amazon S3, while Cassandra manages story records, view counts, and expiry timestamps.
              </li>
              <li>
                Architect the story tray using a hybrid fan out pattern that pushes new-story invalidation signals for accounts below the illustrative 10,000 follower cutoff while pulling active story state on tray load for high follower celebrity accounts.
              </li>
              <li>
                Implement view tracking with deduplicated viewer and story pairs in bucketed Cassandra partitions, using Redis state for low latency indicators and sharded counters that are reconciled from durable data. Expose the author-only viewer list through a paginated API over the Cassandra buckets, without promising a strict global timestamp order.
              </li>
              <li>
                Enforce Close Friends privacy strictly at fetch time by verifying caller identity against a versioned Redis cache backed by the durable MySQL membership source rather than trusting client side visibility logic.
              </li>
              <li>
                Serve media assets through CDN edge nodes using signed URLs whose expiry never exceeds the story&apos;s expires_at, and direct metadata queries to Cassandra partitions keyed deterministically by author ID.
              </li>
              <li>
                Quantify storage requirements using{" "}
                <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">
                  Back-of-the-Envelope Estimation
                </Link>, calculating that 500M daily active users posting 500M stories at 2 MB each generate 1 PB of fresh media daily, making proactive CDN caching and automated TTL reclamation indispensable.
              </li>
              <li>
                Highlight the common interview pitfall of naive fan out on write, warning that pushing uploads to hundreds of millions of followers instantly triggers massive write storms that crash messaging queues and inbox caches.
              </li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Cassandra Native TTL vs Application Level Sweepers</h3>
            <p>
              Relying on scheduled application cron sweepers to decide whether stories are still visible requires scanning large indexes and can create sustained read spikes. In contrast, <strong>Cassandra Native TTL</strong> attaches expiration metadata inside the storage layer. Time-Window Compaction Strategy (TWCS) can make TTL-heavy workloads easier to reclaim when write times align with configured windows. Expired data is physically reclaimed during compaction rather than precisely at the TTL boundary, so the application must still enforce expires_at on reads. This makes TTL plus serving-path expiry a better fit for ephemeral content than relying on a batch sweep as the primary mechanism.
            </p>
          </section>

          <section>
            <h3>Pull vs Push Fan Out for Story Trays</h3>
            <p>
              A pure <strong>Push Model</strong> delivers instant story tray rendering because follower timelines are precomputed in Redis at write time. However, when high profile accounts with tens of millions of followers publish content, push fan out produces catastrophic write amplification that saturates message queues and storage backends. Conversely, a pure <strong>Pull Model</strong> incurs zero write amplification on publish by querying every followed user upon tray load, but this shifts substantial read latency and Redis round-trips to the client rendering path.
            </p>
            <p style={{ marginTop: "1rem" }}>
              The production approach is a <strong>Hybrid Model</strong> using the 10,000 follower boundary as an illustrative scenario cutoff. Stories from standard users below that cutoff push invalidation signals to follower inbox caches, while celebrity accounts bypass fan out queues. The story tray service retrieves follower caches and performs targeted read time lookups only for the small subset of followed celebrity accounts. This preserves sub-300 millisecond tray latency in the scenario while limiting celebrity write amplification.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
