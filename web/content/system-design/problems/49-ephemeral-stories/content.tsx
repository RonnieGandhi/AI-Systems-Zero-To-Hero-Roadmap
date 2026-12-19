import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "DAU", calculation: "Given", value: "500M" },
  { metric: "Stories posted / day", calculation: "Given. 500M ÷ 86,400 = ~5.8K stories/sec on average", value: "500M" },
  { metric: "Story views / day", calculation: "Given", value: "10B" },
  { metric: "Avg story media size", calculation: "Given", value: "2 MB" },
  { metric: "Upload storage / day", calculation: "500M x 2 MB", value: "1 PB logical media volume (24h window)" },
  { metric: "Average view event rate", calculation: "10B ÷ 86,400", value: "~115.7K events/sec" },
  { metric: "Peak story view requests / sec", calculation: "Scenario peak, about 1.7x the average (200K ÷ 115.7K)", value: "200K" },
  { metric: "Theoretical CDN transfer / day", calculation: "10B x 2 MB. Average = 20 PB ÷ 86,400 = ~231 GB/s (about 1.9 Tbps)", value: "20 PB/day upper bound before cache savings" },
  { metric: "Storage steady state", calculation: "One 24h window of uploads. S3 lifecycle works in whole days, so physical storage can briefly reach about 2 PB before deletion catches up", value: "~1 PB logical raw media (24h window, excluding variants and overhead)" },
  { metric: "Viewer rows / day", calculation: "At most 10B views, minus repeat views of the same story by the same viewer. About 50 bytes per row x 10B = ~500 GB/day, x 3 replicas = ~1.5 TB/day", value: "~500 GB/day logical" },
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
    viewer_bucket_count SMALLINT, -- 1 for authors under the 10K follower cutoff, 256 above it
    status      TEXT,        -- processing, ready, failed
    is_deleted  BOOLEAN,
    posted_at   TIMESTAMP,
    expires_at  TIMESTAMP,
    PRIMARY KEY (author_id, story_id)
) WITH CLUSTERING ORDER BY (story_id DESC)
  AND default_time_to_live = 86400;
-- A write without USING TTL falls back to the 86400 default and would extend the story.
-- So every INSERT or UPDATE passes USING TTL = seconds remaining until expires_at.

-- Bucket viewers to avoid a hot Cassandra partition for viral stories.
-- viewer_bucket = hash(viewer_id) % viewer_bucket_count, where the count is fixed on the story row at creation.
-- An ordinary story (20 views on average) uses 1 bucket. A story from an author above the cutoff uses 256.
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
    reaction_bucket SMALLINT,    -- hash(reactor_id) % viewer_bucket_count of the story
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
-- expiry_shard = hash(story_id) % 256. At 500M stories/day an hour holds ~20.8M stories, so each of the 256 shards
-- gets ~81K rows per hour, and the expiry worker drains one (bucket, shard) partition at a time.`;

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
      { choice: "Kafka keyed by viewer ID, viewer rows bucketed in Cassandra", why: "`story_id` + `viewer_id` is the idempotency key, and up to 256 buckets per story stop a viral story becoming one hot Cassandra partition." },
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
        "Design Instagram Stories. 500M daily active users post 500M photo and video stories a day, each story disappears 24 hours after posting, and the 10B story views a day come from a tray of followed accounts with rings for unviewed stories. Authors see who viewed their story, and a story can be saved to a permanent Highlight.",
      clarifyingQuestions: [
        {
          question: "Must a story be unreachable at exactly 24 hours, or is a few minutes of lag acceptable?",
          why: "Authorization can enforce expires_at exactly on every read, while physical deletion by Cassandra TTL and S3 lifecycle is late by design (S3 lifecycle works in whole days). That lets us promise logical expiry within about 5 minutes and treat physical cleanup as a cost concern.",
        },
        {
          question: "Does the author get a full viewer list, and must it be real time?",
          why: "A viewer list turns 10B views a day into about 115.7K durable writes per second on average and 200K at peak. That forces a Kafka buffered write path, a dedup key of story and viewer, and bucketed partitions, whereas an approximate counter would not.",
        },
        {
          question: "How is the tray ordered, and does it change per viewer?",
          why: "Close friends, unviewed state and affinity make the order per-viewer, so the tray cannot be a single shared list per author. It must be assembled per user from a ranked candidate set and cached for a short time.",
        },
        {
          question: "How large do audiences get, and are there accounts with tens of millions of followers?",
          why: "At 5.8K stories per second on average, pushing to every follower of a celebrity would be a write storm. The follower distribution decides the cutoff (10K here) between push invalidation and pull on read, and the threshold (100K) for CDN pre-warming.",
        },
        {
          question: "Do Highlights live forever, and what happens if the author saves one right before the story expires?",
          why: "A Highlight is a copy in permanent storage, not a flag on the original. The copy must finish and be verified before the original is reclaimed, so a late save needs a clear failure answer.",
        },
      ],
      inScope: [
        "24 hour expiry enforced on every read, with TTL and lifecycle rules as physical cleanup",
        "Upload through signed staging URLs, media processing and moderation gating before story-ready",
        "Per-viewer ranked story tray with hybrid push and pull fan-out",
        "Deduplicated view tracking, author-only viewer list and reactions",
        "Close friends audience with fail-closed authorization and signed CDN URLs",
        "Early delete and Highlights",
        "CDN pre-warming and origin protection for large accounts",
      ],
      outOfScope: [
        "Training the ML ranking model (the tray uses a scenario scoring formula)",
        "Direct messaging and real time chat (replies are handed to the messaging service)",
        "Ads in the story tray",
        "Story creation tools such as stickers and filters",
      ],
      assumptions: [
        "500M DAU, 500M stories per day (about 5.8K per second) and 10B views per day (about 115.7K per second on average, 200K at peak)",
        "About 2 MB per story, so 1 PB of raw media rotates through a 24 hour window, before processed variants",
        "The average story has about 20 views (10B ÷ 500M), but a viral story can have tens of millions",
        "Tray p99 under 300 ms, playback start under 1 second, and logical inaccessibility within 24 hours plus or minus 5 minutes",
        "99.99% availability for tray and playback",
      ],
    },
    probes: [
      {
        question: "How do you make a story vanish at exactly 24 hours without a nightly cron?",
        answer:
          "Visibility is a rule, not a deletion. Every serving path rejects a story when expires_at is at or before now, so a stale Redis entry or a leftover S3 object can never extend it, and signed CDN URLs expire no later than expires_at. Physical cleanup is layered underneath. Cassandra rows carry a TTL, and because a write without USING TTL falls back to the 86400 table default, every write passes the seconds remaining until expires_at so a status update cannot extend retention. TWCS groups data by write time so whole SSTables expire together. S3 lifecycle rules work in whole days, so media can stay for 1 to 2 days, which is why storage can briefly reach about 2 PB and why the rule is a cost control and not a privacy control. A durable expiry queue, bucketed by hour into 256 shards (about 81K stories per shard per hour), feeds a worker that publishes story-expired so derived Redis state is cleaned. A sweeper exists only to repair a missed event.",
        level: "senior",
      },
      {
        question: "How do you record 10B views a day without slowing playback, and without double counting?",
        answer:
          "Playback never waits on tracking. Authorizing a view issues a short-lived view_session_id, and the client beacon is published to Kafka keyed by viewer_id, so repeats from one viewer land on one partition. That is about 115.7K events per second on average and 200K at peak, roughly 3K per second per partition across 64 partitions. Consumers batch writes to Cassandra with story_id plus viewer_id as the primary key, so a replay overwrites the same row instead of adding one, and they commit offsets only after the durable write. Redis holds derived state only, the story_viewed ZSET for ring state and 32 sharded counters per story, which increment only when the viewer was newly added. The trade-off is that counts are eventually consistent and repeat views are not counted, and after a Redis loss the counters are rebuilt from Cassandra or Kafka replay (48 hour retention).",
        level: "senior",
      },
      {
        question: "Why bucket the viewer table, and how does the author page through viewers?",
        answer:
          "The average story has only about 20 views, but a celebrity story can collect tens of millions, which would turn one (story_id) partition into an unbounded hot partition. The bucket count is fixed on the story row when it is created, 1 for authors under the 10K follower cutoff and 256 above it, because changing the count later would break the dedup key. A 256-bucket story spreads 10M viewer rows at about 50 bytes (500 MB) into about 2 MB per partition. The viewer list queries the buckets with bounded parallelism and merges bucket-local pages behind an opaque cursor, so there is no strict global viewed_at order, because viewer_id is the clustering key that gives deduplication. We trade a global ordering the product does not need for even write spread.",
        level: "senior",
      },
      {
        question: "Fan-out for the tray: push to every follower, pull on load, or both?",
        answer:
          "Hybrid, with a cutoff at 10K followers. At 5.8K stories per second and an assumed 300 followers on average, pushing a tray invalidation to every follower would be about 1.7M Redis operations per second if every follower had a cached tray. Only followers with a live tray:{user_id} key need touching, and the story-ready consumer invalidates those and lets the next load rebuild. Above 10K followers nothing is pushed, the author is added to active_stories:{shard} (256 sorted-set shards scored by expires_at), and the tray service resolves them at read time with a batched multi-shard lookup, about 5 ms for 1,000 authors as an illustrative figure. The trade-off is extra read work for users who follow many large accounts, which is why the pull set is bounded and the result is cached for 5 minutes.",
        level: "senior",
      },
      {
        question: "Why publish story-ready only after processing and moderation, and what if processing fails?",
        answer:
          "Creating a story writes a Cassandra row with status processing and Cassandra CDC emits story-uploaded, so there is no dual write between database and Kafka. A media worker transcodes variants and runs moderation, then sets status ready, and CDC emits story-ready only on that transition. Tray fan-out, expiry queue insertion and CDN pre-warming all wait on story-ready, so unapproved media is never distributed. A failure retries 3 times with backoff, then the event goes to story-uploaded-dlq and the row becomes failed. The cost is added latency before a story appears, so lag on the processor consumer group above 2 minutes alerts. The processor also checks that the story has not expired or been deleted before it marks it ready.",
        level: "senior",
      },
      {
        question: "A celebrity with 20M followers posts. How do you keep the origin alive?",
        answer:
          "A 2 MB video fetched by 10M followers is 20 TB, which would reach the origin in minutes if every edge missed. Accounts over 100K followers trigger pre-warming on story-ready, which pushes the processed variants to the top edge PoPs (for example the top 20) before the first tray opens. An origin shield collapses simultaneous misses into one fetch per object, and concurrent origin fetches are rate limited per media key. The alert is a cache miss ratio above 20% on stories under one hour old. The cost is extra egress and storage for pre-warmed copies that may never be played, accepted for the few accounts that cross the threshold. The 100K pre-warm threshold and the 10K fan-out cutoff are separate mechanisms.",
        level: "staff",
      },
      {
        question: "How do close friends stories stay private when media sits on a CDN?",
        answer:
          "Membership lives in MySQL with a per-author membership_version, and Redis holds a versioned authorization cache. Every tray assembly and playback request authorizes against the current version, falls back to MySQL on a miss or mismatch, and fails closed if membership cannot be verified. Media URLs are short-lived signed tokens that never outlive expires_at. A signed URL already issued cannot be revoked, so removing a friend takes effect for new requests immediately but an in-flight URL stays valid until its short expiry, which is why token lifetimes are kept short. Hard revocation would need CDN authorization on every request, which adds latency and cost on a path serving 200K requests per second at peak.",
        level: "staff",
      },
      {
        question: "An author deletes a story early, or saves it as a Highlight right before expiry. What happens?",
        answer:
          "Delete sets is_deleted immediately, so every playback check rejects it, then publishes story-invalidated so follower trays and active_stories are corrected, removing the author from the index only if no other active story remains. Redis cleanup is eventually consistent, but playback is not, because it checks the Cassandra row. A Highlight is a separate asset copied from processed media to permanent storage and verified before it is linked, so deletion of the original never affects it. If the copy has not finished when expires_at arrives, the original is still reclaimed on schedule and the request is marked failed, so a Highlight save must start early enough to finish, which is why the API returns 202 with a copying status.",
        level: "senior",
      },
      {
        question: "What breaks first at 10x, and what do you do?",
        answer:
          "The viewer write stream breaks first. At 10x the average is about 1.2M view events per second and 2M at peak, which is more durable Cassandra writes per second than a replica set sized for today sustains, and viewer rows grow to about 5 TB per day logical (15 TB with replication). The levers are coalescing events per client session before they reach Kafka, bigger consumer batches, and capping the stored viewer list for viral stories after a limit such as the first few million viewers while the counter stays exact. CDN egress at 10x is about 200 PB per day, a cost and capacity-planning problem rather than a design problem, because the origin is protected by shielding and pre-warming.",
        level: "staff",
      },
      {
        question: "How do you rank the tray, and how do you keep it fast?",
        answer:
          "Each followed author gets Score = interaction_score x recency x unviewed_multiplier x close_friend_multiplier minus fatigue. A daily Spark job computes interaction affinity from messages, profile visits and likes. Close friends get a 2x multiplier, unviewed stories the highest unviewed multiplier, and an author the viewer skipped 3 or more times in a week is penalized. The weights are scenario assumptions. The first 20 authors are returned and cached under tray:{user_id} for 5 minutes, and the cache is filtered against current status and expires_at before it is served, so a stale cache can hide a story but never show an expired one. The 300 ms p99 depends on that cache and on the bounded pull set for large accounts.",
        level: "staff",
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
          "Kafka (story-viewed)",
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
        "Cassandra: viewer list writes at up to 115K/sec on average (repeat views by the same viewer overwrite the same row), about 500 GB of logical rows per day or about 1.5 TB with 3 replicas",
        "Kafka: story-viewed carries up to 10B events a day. At an assumed 200 bytes each that is about 2 TB a day, so 48 hours of retention at replication factor 3 is about 12 TB",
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
              The lifecycle moves media from upload through processing, moderation, CDN distribution, tray assembly, and logical expiration. Cassandra story records have a table default TTL of 86400 seconds, and every write passes an explicit TTL equal to the seconds left until expires_at, because a write without one would restart the 86400 clock. Time-Window Compaction Strategy (TWCS) helps reclaim expired TTL data when its windows align with the workload. Amazon S3 lifecycle rules make raw and transcoded media under the <code>/stories/</code> prefix eligible for deletion after 1 day, because lifecycle rules count in whole days, and physical deletion is asynchronous, so objects can remain for up to about 2 days. Redis metadata and tray entries use explicit TTLs. The serving path always checks expires_at and is_deleted, so stale caches or objects cannot extend story visibility. A recovery sweeper can repair derived state if an expiry event is missed. For Highlights, the service copies the asset into permanent object storage and verifies the copy before the original story lifecycle ends. Because each update re-sends the remaining TTL, an update to an old story does not extend retention.
            </p>
          </section>

          <section>
            <h3>View Tracking and High Volume Writes</h3>
            <p>
              Handling 10B story views per day translates to an average write rate of about 115.7K view events per second. To prevent database degradation on the critical playback path, client view beacons publish directly to a Kafka topic partitioned by viewer ID. Each event carries a stable event_id, and consumer workers batch idempotent writes into a Cassandra <code>story_viewers</code> table bucketed by <code>(story_id, viewer_bucket)</code>. The bucket count is stored on the story row, 1 for ordinary authors and 256 above the 10,000 follower cutoff, and each row carries a TTL equal to the time left until the story expires. For rapid ring rendering in the user interface, workers update a Redis sorted set to answer whether a user has viewed an author&apos;s story. Unique view counters are sharded over 32 Redis keys per story and are incremented from deduplicated state and periodically reconciled from Cassandra so at-least-once replays cannot permanently inflate counts. Consumer offsets are committed only after the durable batch write succeeds.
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
              Fetches media metadata and a short lived signed CDN playback URL for a specific story while asynchronously recording a view event. The view count is returned only when the caller is the author and is eventually consistent. The service rejects stories that are not ready, are deleted, are expired, or are outside the caller&apos;s audience.
            </p>
            <CodeBlock language="http" code={viewStoryExample} />
          </section>

          <section>
            <h3>Get Story Viewers</h3>
            <p>
              Returns a paginated viewer list for the story author after an ownership check. The opaque cursor records progress across the story&apos;s Cassandra viewer buckets (1 for ordinary authors, up to 256). The API does not promise a strict global viewed_at ordering because the durable deduplication key uses viewer_id as the Cassandra clustering column.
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
              To assemble the story tray efficiently without overwhelming storage, the system implements a hybrid fan out model. For regular users with fewer than 10,000 followers, using 10,000 as an illustrative scenario cutoff, publishing a story pushes an invalidation signal into each follower&apos;s cached tray. At about 5.8K stories per second and an assumed 300 followers on average, that is up to about 1.7M tray invalidations per second, and only followers who currently have a cached tray key need one. For high profile celebrity accounts with millions of followers, a pure push model would cause massive fan out write amplification. Instead, the system adopts a pull on read approach for celebrity accounts by querying active story state dynamically during tray assembly. Active authors are kept in 256 Redis sorted sets scored by expires_at. A parallel multi-shard Redis batch can evaluate 1,000 author checks in approximately 5 milliseconds as an illustrative benchmark assumption.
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
