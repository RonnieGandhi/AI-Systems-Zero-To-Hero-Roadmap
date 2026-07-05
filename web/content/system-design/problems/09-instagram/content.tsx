import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "DAU", calculation: "Given (product assumption)", value: "500M" },
  { metric: "Photo uploads / day", calculation: "500M DAU × 0.2", value: "100M" },
  { metric: "Avg photo size (original)", calculation: "Given (typical workload assumption)", value: "3 MB" },
  { metric: "Photo storage / day", calculation: "100M × 3 MB", value: "300 TB" },
  { metric: "Photo storage / year", calculation: "Given", value: "~110 PB" },
  { metric: "Resized versions per photo", calculation: "Given (assumption documented in value)", value: "4 (thumbnail, small, medium, large)" },
  { metric: "Total storage with resizes", calculation: "300 TB × 2", value: "600 TB/day" },
  { metric: "Feed reads / day", calculation: "500M DAU × 10", value: "5B" },
  { metric: "Stories uploads / day", calculation: "500M DAU × 1", value: "500M" },
];

const uploadPostExample = `POST /api/v1/posts
{
  "media_ids": ["media-uuid-1"],
  "caption": "Beautiful sunset! #nature",
  "location": {"lat": 37.7749, "lng": -122.4194, "name": "San Francisco"},
  "tagged_users": ["user-456"],
  "filter": "clarendon"
}
Response: 201 Created`;

const presignedUrlExample = `GET /api/v1/media/upload-url?type=image&content_type=image/jpeg
Response: 200 OK
{
  "upload_url": "https://s3.amazonaws.com/instagram-media/...",
  "media_id": "media-uuid-1"
}`;

const getFeedExample = `GET /api/v1/feed?cursor={post_id}&limit=10`;

const getStoriesExample = `GET /api/v1/stories/feed
Response: 200 OK
{
  "story_trays": [
    {
      "user": {"user_id": "...", "username": "...", "avatar_url": "..."},
      "stories": [
        {"story_id": "...", "media_url": "...", "created_at": "...", "expires_at": "..."}
      ]
    }
  ]
}`;

const postStoryExample = `POST /api/v1/stories
{
  "media_id": "media-uuid",
  "stickers": [...],
  "music_id": "..."
}`;

const likeCommentExample = `POST /api/v1/posts/{post_id}/like
POST /api/v1/posts/{post_id}/comments
{ "text": "Amazing photo!" }`;

const postsSchema = `CREATE TABLE posts (
    post_id         BIGINT,         -- Snowflake ID
    user_id         UUID,
    caption         TEXT,
    media_urls      LIST<TEXT>,     -- CDN URLs for different sizes
    location        TEXT,
    hashtags        SET<TEXT>,
    tagged_users    SET<UUID>,
    like_count      COUNTER,
    comment_count   COUNTER,
    created_at      TIMESTAMP,
    PRIMARY KEY (post_id)
);

-- User's own posts (profile grid)
CREATE TABLE user_posts (
    user_id     UUID,
    post_id     BIGINT,
    media_thumb TEXT,
    created_at  TIMESTAMP,
    PRIMARY KEY (user_id, post_id)
) WITH CLUSTERING ORDER BY (post_id DESC);`;

const storiesSchema = `CREATE TABLE stories (
    user_id     UUID,
    story_id    BIGINT,
    media_url   TEXT,
    media_type  VARCHAR,          -- image, video
    created_at  TIMESTAMP,
    PRIMARY KEY (user_id, story_id)
) WITH CLUSTERING ORDER BY (story_id DESC)
  AND default_time_to_live = 86400;`;

const usersSchema = `CREATE TABLE users (
    user_id       UUID PRIMARY KEY,
    username      VARCHAR(30) UNIQUE,
    display_name  VARCHAR(64),
    bio           TEXT,
    avatar_url    TEXT,
    post_count    INT DEFAULT 0,
    follower_count INT DEFAULT 0,
    following_count INT DEFAULT 0,
    is_private    BOOLEAN DEFAULT FALSE,
    created_at    TIMESTAMP
);

CREATE TABLE follows (
    follower_id  UUID,
    followee_id  UUID,
    status       ENUM('active', 'pending'),
    created_at   TIMESTAMP,
    PRIMARY KEY (follower_id, followee_id),
    INDEX idx_followee (followee_id)
);`;

const s3Structure = `Bucket: instagram-media
Path:   /{user_id}/{year}/{month}/{media_id}/
Files:  original.jpg
        thumb_150.jpg
        small_320.jpg
        medium_640.jpg
        large_1080.jpg
        blurhash.txt`;

const moderationPipeline = `Upload → NSFW Detection (ML) → Hate Speech (NLP) ?
  → Score > threshold → Auto-reject + notify user
  → Score borderline → Queue for human review
  → Score OK → Publish`;

const kafkaEventDesign = `Topics (each with dedicated consumer groups):
  post-events          — post created / published / deleted
  story-events         — story uploaded / expired
  like-events          — like / unlike on posts
  follow-events        — follow / unfollow
  comment-events       — new comment on post
  notification-events  — batched push triggers

post-events:
  Partitions: 128
  Partition key: author_id (ordering per creator; fan-out reads follower list async)
  Retention: 7 days
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer (enable.idempotence=true)
  Event: { event_id, post_id, author_id, status: "processing"|"published", media_urls, created_at }

Consumer groups:
  1. media-pipeline    — resize, blurhash, NSFW moderation → flip status to published
  2. fan-out-worker    — ZADD post_id to follower feeds (< 50K followers; skip celebrities)
  3. notification      — "X liked your photo", "X started following you" (batched)
  4. analytics         — Flink → ClickHouse creator metrics

Sync path: pre-signed S3 upload → persist post (status=processing) → publish post-events → return 201
Async path: media processing must complete before fan-out; notifications never block upload
DLQ: post-events-dlq after 3 retries; alert when fan-out consumer lag > 60s`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "09-instagram",
      stars: 3,
  category: "social",
  difficulty: "easy",
  companies: ["Meta","Pinterest","Snap","Amazon"],
  relatedConcepts: ["16-cdn-and-edge-delivery","21-storage-types-block-file-object","12-caching-patterns-and-invalidation","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "09-instagram",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Cover the upload path (pre-signed S3, async resize, two-phase publish) and hybrid feed fan-out. State 500M DAU, 100M uploads/day, and why you never fan-out before media is ready.",
    "arch50": "Add Stories (24h TTL, story tray in Redis), Explore ranking pipeline, and hashtag search via Elasticsearch. Tie celebrity threshold (~50K followers) to the Fan-Out Service in the diagram.",
    "arch75": "Staff: 600 TB/day storage tiering (S3 Glacier for originals), multi-region CDN, media processing backpressure at 1,200 uploads/sec peak, and cost of serving 5B feed reads/day."
  },
  "preamble": {
    "prompt": "Design Instagram — a photo-sharing app with a personalized feed, ephemeral Stories, and content discovery.",
    "clarifyingQuestions": [
      {
        "question": "For the home feed, do we fan-out on write, read, or a hybrid? How do celebrity accounts (50M+ followers) change the answer?",
        "why": "This is the central feed trade-off. A celebrity post that fans out on write becomes 50M Redis writes — you need the hybrid model before anything else scales."
      },
      {
        "question": "What's the Stories TTL and do expired stories need hard deletion or is lazy expiry OK?",
        "why": "Stories are 500M uploads/day with a 24-hour lifetime. TTL drives Cassandra row expiry, S3 lifecycle rules, and whether the story tray cache needs hourly refresh."
      },
      {
        "question": "How do we store photos — original plus resized variants? What's acceptable upload-to-visible latency?",
        "why": "At 100M uploads/day (3 MB originals, four resized versions), you're looking at 600 TB/day. The answer determines S3 layout, CDN warming, and the two-phase publish gate."
      },
      {
        "question": "What scale are we designing for — DAU, feed reads, and storage growth?",
        "why": "Anchors the math: 500M DAU, 5B feed reads/day (~58K/sec), 100M photo uploads/day. Without these numbers every component choice is guesswork."
      }
    ],
    "inScope": [
      "Photo upload pipeline (pre-signed S3, media processing, moderation)",
      "CDN + S3 storage with four resized variants",
      "Hybrid feed fan-out (write for normal users, read-merge for celebrities)",
      "Stories (24h TTL, story tray, CDN delivery)",
      "Hashtag search and Explore discovery",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Full ML ranking model training pipeline",
      "Direct messaging / chat (#07)",
      "Ad insertion and monetization"
    ],
    "assumptions": [
      "500M DAU, 100M photo uploads/day, 5B feed reads/day, 500M story uploads/day",
      "Hybrid fan-out: push to follower feeds for users under ~50K followers; pull-merge for celebrities",
      "Eventual consistency OK for like counts, follower counts, and notifications",
      "Uploaded media must never be lost (S3 11-nines durability)"
    ]
  },
  "probes": [
    {
      "question": "Walk me through the photo upload pipeline end to end.",
      "answer": "Client requests a pre-signed S3 URL from Post Service, then uploads the original directly to S3 — your servers never proxy 3 MB files. Once S3 confirms, the client sends post metadata (caption, hashtags, location). Post Service writes to Cassandra with status = 'processing' and publishes a post-created event to Kafka. The Media Processing Pipeline (triggered by S3 notification) generates four sizes (150, 320, 640, 1080), a blurhash placeholder, strips EXIF, and runs NSFW moderation. Only when all variants pass moderation does status flip to 'published' and the Fan-Out Service starts. At 100M uploads/day that's ~1,200/sec average, ~6K/sec peak — Lambda auto-scales, but you need a DLQ for failed jobs and a 3-retry cap before asking the user to re-upload.",
      "level": "senior"
    },
    {
      "question": "How do CDN and S3 work together for photo delivery?",
      "answer": "S3 is the durable store: /{user_id}/{year}/{month}/{media_id}/ with original plus four JPEG/WebP variants. CloudFront sits in front as the CDN — thumbnails and feed-resolution images get edge-cached because 80% of serves hit content from the last 30 days. Originals (>1 MB) are never served directly; users get the 1080px variant. At 600 TB/day ingested, storage tiering matters: hot (CDN edge) for recent thumbnails, S3 Standard for 30–180 day content, Glacier for originals older than 180 days. A celebrity photo served 1B times costs zero S3 egress because CDN hit rate on hot content runs ~95%. Purge CDN by URL pattern on delete; new uploads warm the edge via the processing pipeline's final step.",
      "level": "senior"
    },
    {
      "question": "How does hybrid feed fan-out work at Instagram scale?",
      "answer": "Regular users (<50K followers): on publish, the Fan-Out Service reads the follower list from MySQL and writes post_id into each follower's Redis sorted set (feed:{user_id}, max 500 entries). Feed reads are O(1) — just ZREVRANGE the pre-built cache. Celebrities (>50K followers): skip fan-out entirely. On feed load, Feed Service merges the pre-computed Redis feed with the latest ~50 posts pulled from each followed celebrity's timeline. An ML Ranking Service scores the merged ~500 candidates and returns the top 50. At 5B feed reads/day (~58K/sec), almost all reads hit Redis. The expensive path — celebrity pull-merge — only runs for the handful of celebs a user follows, keeping p99 under 200ms.",
      "level": "senior"
    },
    {
      "question": "How do Stories work differently from the main feed?",
      "answer": "Stories are ephemeral: 24-hour TTL enforced at every layer. Cassandra rows use default_time_to_live = 86400, S3 lifecycle deletes story media after 24h, and the client checks expires_at as a backstop. On publish, Story Service writes to Cassandra and updates a Redis story tray (story_tray:{user_id}) — a sorted set of poster user_ids ranked by latest story timestamp, refreshed hourly. Stories don't fan-out to the main feed; followers fetch the tray on open and pull media from CDN. View counts batch through Kafka to avoid write amplification. At 500M story uploads/day (~5,800/sec), the TTL keeps storage bounded — you're never retaining more than one day of story data per user.",
      "level": "staff"
    },
    {
      "question": "How would you implement hashtag search and trending?",
      "answer": "When a post publishes, an async indexer normalizes hashtags (lowercase, strip #) and updates an Elasticsearch inverted index: hashtag → post_ids sorted by created_at. User search and hashtag search share the Elasticsearch cluster but use different ranking: hashtags rank by post count plus trending velocity (z-score of likes in the last hour, not raw count). A trending hashtag like #WorldCup gets a dedicated Redis cache key so 10M searches/hour don't hammer Elasticsearch. Hashtag pages support 'recent' (time-ordered from the index) and 'top' (engagement-weighted). Caption full-text search is intentionally out of scope — discovery flows through hashtags, Explore, and location pages.",
      "level": "staff"
    },
    {
      "question": "What breaks first when a celebrity with 100M followers posts a photo?",
      "answer": "Fan-out write amplification. Pre-computing that post into 100M follower feeds means 100M Redis ZADDs in minutes — the Fan-Out Service chokes and Redis hot-shards the celebrity's follower graph. That's why celebrities are on the pull path: zero writes at publish time. The second failure mode is the like counter: 100M followers liking within an hour creates a single hot Redis key. Mitigate with sharded counters (like_count:{post_id}:0..7) and async Cassandra writes. Third: CDN origin load if the photo isn't edge-cached before the notification push goes out — warm CDN in the media processing pipeline's final step, before fan-out or notification.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MVP (0 to 1M DAU)",
      "description": "Monolith with direct-to-S3 upload, single-region PostgreSQL for users and follows, and chronological feed built on read. No fan-out, no ranking — just ship upload and feed.",
      "components": [
        "Monolith (Post + Feed + Social)",
        "PostgreSQL (users, follows, posts)",
        "S3 + CloudFront CDN",
        "Synchronous image resize on upload"
      ],
      "trigger": "Feed p99 exceeds 500ms at 100K DAU; synchronous resize blocks upload path"
    },
    {
      "phase": "Phase 2 — Growth (1M to 50M DAU)",
      "description": "Split into Post, Feed, Story, and Social services. Introduce Kafka for post-created events, async media processing (Lambda resize + moderation), Redis feed cache with fan-out on write, and Cassandra for posts and stories. Hybrid fan-out kicks in when celebrity accounts appear.",
      "components": [
        "Kafka (post-events, story-events, like-events)",
        "Fan-Out Service + Redis feed cache",
        "Media Processing Pipeline (async, 4 sizes)",
        "Cassandra (posts, stories with TTL)",
        "Elasticsearch (user + hashtag search)",
        "Hybrid fan-out (write <50K followers, read for celebrities)"
      ],
      "trigger": "Celebrity account with 1M+ followers causes 30-minute fan-out lag; 10M uploads/day saturates synchronous resize workers"
    },
    {
      "phase": "Phase 3 — Instagram scale (50M to 500M DAU)",
      "description": "Full diagram architecture: ML Ranking Service for feed and Explore, Flink analytics pipeline to ClickHouse, notification batching, S3 storage tiering (Glacier for >180-day originals), and multi-region CDN. MySQL social graph moves to Vitess sharding. Storage hits 600 TB/day — compaction, TTL, and tiering become the top cost lever.",
      "components": [
        "Vitess-sharded MySQL (social graph)",
        "ML Ranking Service (feed + Explore)",
        "Explore Service (collab filtering + content signals)",
        "Notification Service (APNs/FCM, batched pushes)",
        "Analytics Pipeline (Flink → ClickHouse)",
        "S3 tiering (Standard → Glacier) + multi-region CDN",
        "Content moderation pipeline (NSFW ML + human review queue)"
      ],
      "trigger": "600 TB/day storage cost unsustainable without tiering; 5B feed reads/day requires ML ranking latency budget <100ms; regional outage needs cross-region CDN failover"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Feed load p99 latency",
        "target": "< 200ms",
        "rationale": "5B feed reads/day (~58K/sec); Redis ZREVRANGE + ML ranking of 500 candidates must complete in one round trip"
      },
      {
        "metric": "Image render p99 (CDN)",
        "target": "< 500ms",
        "rationale": "Thumbnails are 2–3 KB (blurhash → 150px → viewport-appropriate size); 95% CDN hit rate on recent content"
      },
      {
        "metric": "Upload-to-published p99",
        "target": "< 8s",
        "rationale": "Covers S3 upload + 4-variant resize + moderation; client shows spinner until status = 'published'"
      },
      {
        "metric": "Service availability",
        "target": "99.99%",
        "rationale": "Feed and upload are core paths; degraded mode serves cached feed without ranking if ML service is down"
      },
      {
        "metric": "Media durability",
        "target": "99.999999999% (11 nines)",
        "rationale": "S3 cross-region replication for originals; 110 PB/year growth means you cannot afford silent data loss"
      }
    ],
    "incidents": [
      {
        "scenario": "Celebrity posts during peak hours (100M+ followers)",
        "detection": "Fan-Out Service queue depth spikes; Redis ZADD latency on feed:* keys exceeds 10ms p99",
        "mitigation": "Celebrity is already on pull path — verify no accidental fan-out. Pre-warm CDN before push notification. Enable sharded like counters. Rate-limit Explore indexing for the post."
      },
      {
        "scenario": "Media processing backlog (resize/moderation)",
        "detection": "Kafka consumer lag on post-created topic; posts stuck in 'processing' >30s",
        "mitigation": "Auto-scale Lambda workers; route borderline moderation to human review queue instead of blocking; DLQ failed jobs after 3 retries"
      },
      {
        "scenario": "S3 storage growth exceeds budget (600 TB/day)",
        "detection": "Daily storage cost alert; S3 Standard bucket size growing linearly without tiering",
        "mitigation": "Enforce lifecycle policy: originals → Glacier after 180 days; delete orphaned uploads (metadata saved but processing never completed) after 7 days"
      }
    ],
    "costDrivers": [
      "CDN egress: 5B feed reads/day × ~30 KB avg thumbnail = ~150 PB/month served; WebP compression saves ~40%",
      "S3 storage: 600 TB/day ingest × 365 = ~210 PB/year with tiering; ~110 PB without tiering",
      "Media processing compute: 100M uploads/day × 4 resize operations = 400M Lambda invocations/day",
      "Redis memory: 500M DAU × ~500 feed entries × 8 bytes/post_id ≈ 2 TB for feed cache cluster"
    ],
    "multiRegion": "Start single-region (us-east-1) with cross-AZ redundancy. Add CloudFront edge POPs globally for media — latency SLO is CDN-driven, not API-driven. Move Cassandra and Vitess to multi-region active-active only when data residency (EU GDPR) requires it; accept conflict resolution on follower counts and like totals."
  }
} as any,
  title: "Design Instagram (Photo Sharing + Social Features)",
  order: 9,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Ask about photo upload, feed, stories, and social graph scope. Confirm whether direct messaging and explore/discovery are in-band.</p>
          <ul>
          <li><strong>Upload photos/videos</strong> with captions, tags, location, filters</li>
          <li><strong>News feed</strong>: Personalized feed of posts from followed users</li>
          <li><strong>Stories</strong>: Ephemeral content that disappears after 24 hours</li>
          <li><strong>Follow / Unfollow</strong> users</li>
          <li><strong>Like, Comment, Save</strong> posts</li>
          <li><strong>Explore page</strong>: Discover new content based on interests</li>
          <li><strong>Direct Messaging</strong> (DMs)</li>
          <li><strong>User profiles</strong> with grid of posts, follower/following counts</li>
          <li><strong>Hashtags</strong> and location-based discovery</li>
          <li><strong>Notifications</strong> for likes, comments, follows, mentions</li>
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
          <p>Photo upload latency and feed read speed matter most. Your interviewer will ask whether fan-out starts before transcoding finishes — CDN and object storage choices follow from media size.</p>
          <ul>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Low Latency</strong>: Feed loads in &lt; 200 ms, image renders in &lt; 500 ms</li>
          <li><strong>Scalability</strong>: 2B+ registered users, 500M+ DAU</li>
          <li><strong>Durability</strong>: Uploaded photos/videos must never be lost</li>
          <li><strong>Read-Heavy</strong>: 100:1 read to write ratio</li>
          <li><strong>Eventual Consistency</strong>: OK for feed, likes count, follower count</li>
          <li><strong>Global</strong>: CDN for media delivery worldwide</li>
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
        <p>Storage for photos and feed fan-out math are the numbers that change your architecture.</p>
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
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: separate upload from fan-out — never push a post to followers until all media variants are ready.</p>
          </div>
          <p>
            Walk two pipelines in parallel: media upload (client → S3 via presigned URL → async transcoding) and feed
            delivery (post metadata → hybrid fan-out → Redis timeline → CDN-served thumbnails). They meet only after
            <code>status = published</code> — fan-out never fires on a processing post.
          </p>
          <p>
            Normal accounts (&lt;10K followers) get fan-out on write into each follower&apos;s Redis sorted-set timeline.
            Influencers skip push fan-out; followers merge celebrity posts at read time, same hybrid pattern as
            <strong> #06 News Feed</strong> and <strong>#08 Twitter</strong>. Stories are a third path: 24-hour TTL in
            Redis, separate CDN objects, no main-feed fan-out.
          </p>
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
          <p>
            Media handling and feed fan-out are separate concerns — we&apos;ll tackle each on its own path. Start with the
            upload gate that blocks fan-out, then walk hybrid timeline merge and Stories TTL.
          </p>
          <section>
            <h3>Post Service</h3>
            <ul>
              <li>Handles photo/video upload and post creation</li>
              <li><strong>Upload Flow</strong>:
                <ol>
                  <li>Client requests a pre-signed S3 URL from Post Service</li>
                  <li>Client uploads media directly to S3 (avoids routing through our servers)</li>
                  <li>Client sends post metadata (caption, tags, location) to Post Service</li>
                  <li>Post Service writes to Posts DB</li>
                  <li>Publishes <code>post-created</code> event to Kafka</li>
                </ol>
              </li>
            </ul>
          </section>

          <section>
            <p>We&apos;ll walk through Media Processing Pipeline next on the diagram.</p>
            <h3>Media Processing Pipeline</h3>
            <ul>
              <li><strong>Triggered by</strong>: S3 event notification or Kafka event</li>
              <li><strong>Processing steps</strong>:
                <ol>
                  <li><strong>Resize</strong>: Generate 4 versions (150×150 thumbnail, 320×320, 640×640, 1080×1080)</li>
                  <li><strong>Apply filters</strong>: If user selected a filter, apply server-side (or client-side pre-upload)</li>
                  <li><strong>Generate blurhash</strong>: Low-res placeholder for progressive loading</li>
                  <li><strong>Extract EXIF</strong>: GPS coordinates, camera info (strip sensitive data)</li>
                  <li><strong>Content moderation</strong>: NSFW detection, violence detection (ML model)</li>
                  <li><strong>Video processing</strong>: Transcode to multiple resolutions (360p, 720p, 1080p), generate thumbnails</li>
                </ol>
              </li>
              <li><strong>Technology</strong>: AWS Lambda for image processing, FFmpeg for video, GPU instances for ML</li>
              <li><strong>Output</strong>: Multiple resized images stored back in S3, CDN URLs generated</li>
            </ul>
          </section>

          <section>
            <p>We&apos;ll walk through Fan-Out Service next on the diagram.</p>
            <h3>Fan-Out Service</h3>
            <ul>
              <li>Kafka consumer on <code>post-events</code> (only when status = <code>published</code>)</li>
              <li><strong>Normal users (&lt; 50K followers)</strong>: fetch follower list from MySQL social graph → ZADD <code>post_id</code> into each follower's <code>feed:{'{'}user_id{'}'}</code> Redis ZSET (max 500 entries)</li>
              <li><strong>Celebrities (≥ 50K followers)</strong>: skip fan-out; posts stay in author's <code>user_posts</code> Cassandra partition and are pulled at feed read time</li>
              <li><strong>Media gate</strong>: fan-out starts only after Media Processing Pipeline marks all variants ready and CDN-warmed</li>
            </ul>
          </section>

          <section>
            <p>We&apos;ll walk through Feed Service (Hybrid Fan-Out) next on the diagram.</p>
            <h3>Feed Service (Hybrid Fan-Out)</h3>
            <ul>
              <li>Same hybrid approach as Twitter/Facebook (see News Feed design)</li>
              <li>Normal users: fan-out on write to Redis</li>
              <li>Celebrities: fan-out on read</li>
              <li><strong>Feed ranking</strong>: ML model considers:
                <ul>
                  <li>Relationship strength (how often you interact with the poster)</li>
                  <li>Post recency</li>
                  <li>Engagement velocity (how fast it's getting likes)</li>
                  <li>Content type (photos vs. videos vs. carousels)</li>
                  <li>User's historical preferences</li>
                </ul>
              </li>
            </ul>
          </section>

          <section>
            <p>We&apos;ll walk through Story Service next on the diagram.</p>
            <h3>Story Service</h3>
            <ul>
              <li><strong>24-hour ephemeral content</strong></li>
              <li><strong>Storage</strong>: S3 with TTL (lifecycle policy deletes after 24 hours)</li>
              <li><strong>Serving</strong>: Stories for users you follow are pre-fetched</li>
              <li><strong>Data model</strong>: Cassandra with TTL = 86400 seconds</li>
              <li><strong>Viewing</strong>: Stories are displayed in a horizontal carousel, ordered by recency and relationship strength</li>
              <li><strong>Story tray</strong>: Pre-computed list of users who have active stories → stored in Redis</li>
            </ul>
          </section>

          <section>
            <p>We&apos;ll walk through Explore Service next on the diagram.</p>
            <h3>Explore Service</h3>
            <ul>
              <li><strong>Purpose</strong>: Surface interesting content from users you don't follow</li>
              <li><strong>How</strong>:
                <ol>
                  <li>Collaborative filtering: "Users similar to you liked these posts"</li>
                  <li>Content-based: Posts with hashtags/locations matching your interests</li>
                  <li>Engagement signals: High like velocity posts</li>
                </ol>
              </li>
              <li><strong>Implementation</strong>:
                <ul>
                  <li>Offline: Spark job computes candidate posts per interest cluster</li>
                  <li>Online: ML ranking model scores candidates for each user</li>
                  <li>Cached in Redis with TTL</li>
                </ul>
              </li>
            </ul>
          </section>

          <section>
            <p>Threaded comments need a tree-friendly storage model.</p>
            <h3>Social Service (Follow, Like, Comment)</h3>
            <ul>
              <li><strong>Follow</strong>: Write to MySQL (source of truth for social graph) + update Redis follower sets + publish <code>follow-event</code> to Kafka</li>
              <li><strong>Like</strong>: Atomic check-and-set in Redis (<code>SADD liked:{'\u007b'}post_id{'\u007d'} {'{'}user_id{'}'}</code>) + increment counter (<code>INCR like_count:{'\u007b'}post_id{'\u007d'}</code>) + Kafka event for async DB write + notification</li>
              <li><strong>Comment</strong>: Write to Cassandra (partition key = post_id, clustering = comment_id for time ordering) + Kafka event → Notification Service</li>
              <li><strong>Dedup</strong>: Redis SET for <code>liked:{'\u007b'}post_id{'\u007d'}</code> prevents double-likes; idempotent on retry</li>
              <li><strong>Anti-spam</strong>: Rate limit comments (max 20/min per user), ML-based spam classifier on comment text</li>
            </ul>
          </section>

          <section>
            <p>Channel adapters isolate provider-specific retry logic.</p>
            <h3>Notification Service</h3>
            <ul>
              <li>Consumes events from Kafka (<code>like-events</code>, <code>follow-events</code>, <code>comment-events</code>, <code>mention-events</code>)</li>
              <li><strong>Channels</strong>: APNs (iOS push), FCM (Android push), in-app notification feed</li>
              <li><strong>Batching</strong>: Multiple likes on the same post → collapse into "Alice and 42 others liked your photo" (not 43 separate pushes)</li>
              <li><strong>Notification feed</strong>: Stored in Cassandra (partition key = user_id, ordered by timestamp): the "Activity" tab</li>
              <li><strong>Rate limiting</strong>: Max 1 push per post per 5-minute window for the same event type</li>
            </ul>
          </section>

          <section>
            <p>We&apos;ll walk through Search Service (Elasticsearch) next on the diagram.</p>
            <h3>Search Service (Elasticsearch)</h3>
            <ul>
              <li><strong>Indexed entities</strong>: Users (username, full name, bio), Hashtags (#sunset → post count, trending score), Locations (place name, coordinates)</li>
              <li><strong>Features</strong>: Prefix autocomplete on usernames, fuzzy matching, trending hashtags</li>
              <li><strong>Ranking</strong>: For user search: verified badge boost + follower count + mutual followers. For hashtag search: post count + trending velocity</li>
              <li><strong>Sync</strong>: User profile changes → Kafka CDC → Elasticsearch consumer updates index</li>
              <li><strong>Note</strong>: Post content (captions) are NOT full-text searchable (Instagram design choice: discovery is via hashtags and Explore, not text search)</li>
            </ul>
          </section>

          <section>
            <p>The read API serves pre-computed boards — no computation on the hot path.</p>
            <h3>ML Ranking Service</h3>
            <ul>
              <li>Scores merged feed candidates (~500 post_ids from Redis cache + celebrity pulls)</li>
              <li><strong>Features</strong>: relationship strength, recency, engagement velocity, content type (photo vs video vs carousel), historical preferences</li>
              <li><strong>Used by</strong>: Feed Service (home feed) and Explore Service (discovery candidates)</li>
              <li><strong>Fallback</strong>: reverse-chronological sort if ranker unavailable</li>
            </ul>
          </section>

          <section>
            <p>Analytics runs on a separate SLA from the hot path.</p>
            <h3>Analytics Pipeline</h3>
            <ul>
              <li>Consumes all Kafka event streams → Flink aggregation → ClickHouse</li>
              <li><strong>Metrics</strong>: Post engagement rates, story completion rates, follower growth, creator analytics dashboard</li>
              <li><strong>Used by</strong>: Explore ranking model training, content moderation signal enrichment, ad targeting</li>
            </ul>
          </section>

          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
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
          <p>Upload (multipart), feed read, and follow/unfollow are the three endpoints to sketch first.</p>
          <section>
            <h3>Upload Photo</h3>
            <CodeBlock language="http" code={uploadPostExample} />
          </section>
          <section>
            <h3>Get Pre-signed Upload URL</h3>
            <CodeBlock language="http" code={presignedUrlExample} />
          </section>
          <section>
            <h3>Get Feed</h3>
            <CodeBlock language="http" code={getFeedExample} />
          </section>
          <section>
            <h3>Get Stories</h3>
            <CodeBlock language="http" code={getStoriesExample} />
          </section>
          <section>
            <h3>Post Story</h3>
            <CodeBlock language="http" code={postStoryExample} />
          </section>
          <section>
            <h3>Like / Comment</h3>
            <CodeBlock language="http" code={likeCommentExample} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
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
          <p>Photos in object storage; metadata, feeds, and graph in separate tables.</p>
          <section>
            <h3>Cassandra: Posts</h3>
            <CodeBlock language="sql" code={postsSchema} />
          </section>
          <section>
            <h3>Cassandra: Stories (with TTL)</h3>
            <CodeBlock language="sql" code={storiesSchema} />
          </section>
          <section>
            <h3>Redis: Feed Cache</h3>
            <CodeBlock language="text" code={`Key:    feed:{user_id}
Type:   Sorted Set
Members: post_id
Scores:  ranking_score (not just timestamp — ML-ranked)
Max:     500 entries`} />
          </section>
          <section>
            <h3>Redis: Story Tray</h3>
            <CodeBlock language="text" code={`Key:    story_tray:{user_id}
Type:   Sorted Set
Members: poster_user_id
Scores:  latest_story_timestamp
TTL:     3600 (refresh hourly)`} />
          </section>
          <section>
            <h3>MySQL: Users &amp; Social Graph</h3>
            <CodeBlock language="sql" code={usersSchema} />
          </section>
          <section>
            <h3>S3: Media Storage Structure</h3>
            <CodeBlock language="text" code={s3Structure} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <h3>General</h3>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { concern: "Media loss", solution: "S3 with 11 nines durability, cross-region replication" },
              { concern: "Upload failure", solution: "Client retries with idempotent media_id; S3 multipart upload for large files" },
              { concern: "Feed cache loss", solution: "Rebuild from DB; degrade to reverse-chronological (no ranking)" },
              { concern: "Story expiration accuracy", solution: "Cassandra TTL handles deletion; client also checks expires_at" },
              { concern: "CDN cache invalidation", solution: "On post delete, purge CDN cache by URL pattern" },
              { concern: "Media processing failure", solution: "DLQ for failed processing jobs; retry with different worker" },
            ]}
          />

          <h3>Specific: Handling Image Upload Failures</h3>
          <ol>
            <li>Client uploads to S3 using multipart upload (resumable)</li>
            <li>If upload fails mid-way, client retries from last successful part</li>
            <li>If post metadata is saved but media processing fails → post is in "processing" state</li>
            <li>Background retry processes failed media</li>
            <li>After 3 failures → notify user to re-upload</li>
          </ol>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Image processing pipeline, stories TTL, and content moderation are strong follow-ups.</p>
          <section>
            <h3>Progressive Image Loading</h3>
            <ol>
              <li>First: Show blurhash placeholder (tiny hash → instant blur preview)</li>
              <li>Then: Load thumbnail (150px)</li>
              <li>Then: Load appropriate resolution based on device/viewport</li>
              <li>Uses <code>srcset</code> and <code>sizes</code> attributes for responsive images</li>
            </ol>
          </section>

          <section>
            <h3>Content Moderation Pipeline</h3>
            <CodeBlock language="text" code={moderationPipeline} />
          </section>

          <section>
            <h3>Hashtag and Location Pages</h3>
            <ul>
              <li>Hashtag page: Elasticsearch query for posts with specific hashtag</li>
              <li>Location page: Geospatial query (PostGIS or Elasticsearch geo_point)</li>
              <li>Both sorted by recency or "top" (engagement-based)</li>
            </ul>
          </section>

          <section>
            <h3>Private Accounts</h3>
            <ul>
              <li>Follow requires approval (status = 'pending')</li>
              <li>Posts only visible to approved followers</li>
              <li>Feed fan-out only to approved followers</li>
              <li>Explore page excludes private account posts</li>
            </ul>
          </section>

          <section>
            <h3>Instagram Reels (Video Feed)</h3>
            <ul>
              <li>Separate vertical video feed (like TikTok)</li>
              <li>Video transcoded to HLS/DASH adaptive streaming</li>
              <li>Recommendation engine: engagement-based + content understanding (video embeddings)</li>
              <li>Pre-fetch next 3 reels for smooth scrolling experience</li>
            </ul>
          </section>

          <section>
            <h3>Feed Ranking Model: ML Deep Dive</h3>
            <CodeBlock language="text" code={`Instagram's feed is NOT chronological. It's ranked by predicted engagement.

Features fed to the ranking model:
  User-author affinity:
    - interaction_score: how often user likes/comments author's posts (decay over time)
    - profile_visit_count: how often user visits author's profile
    - DM frequency: users who DM each other see each other's posts first

  Post features:
    - age_minutes: exponential decay (post from 1 hr ago >> post from 24 hrs ago)
    - content_type: photo / video / carousel (video gets ~1.3x implicit boost)
    - engagement_velocity: likes_in_first_30_min / impressions_in_first_30_min
    - caption_length, hashtag_count, has_location

  Context features:
    - time_of_day (user's local time), day_of_week
    - session_number_today: 1st open = best content; 5th open = deeper inventory
    - network_quality: on slow network, deprioritize video

Model: Multi-task learning — predict P(like), P(comment), P(save), P(share), P(dwell_time > 3s)
  Final score = w1*P(like) + w2*P(comment) + w3*P(save) + w4*P(share) + w5*P(dwell)
  Weights: save and share are weighted highest (stronger engagement signals than likes)

Serving: candidate generation (500 posts from fan-out cache) → ML ranking → top 50 served
Latency budget: < 100 ms for scoring 500 candidates (batched inference, ONNX on CPU)
Diversity injection: after ranking, ensure no 3 consecutive posts from same author`} />
          </section>

          <section>
            <h3>Race Condition: Post Visible Before Media Processed</h3>
            <CodeBlock language="text" code={`Problem: User creates post → metadata saved to DB → fan-out starts → followers see post
  But media is still processing (resize, filter, moderation). Followers see broken image.

Solution: Two-phase publishing
  Phase 1: Upload media + process (resize, moderate). Post status = "processing"
  Phase 2: Only after ALL media variants ready → set status = "published" → start fan-out

  Client shows spinner until post is "published" (typically 3-8 seconds).
  Fan-out never triggers for "processing" posts → followers never see broken images.`} />
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Phase 1 (10 min): Upload pipeline (5 min)</li>
                <li>Phase 2 (10 min): Hybrid feed fan-out (#06 pattern) (6 min)</li>
                <li>Phase 3 (8 min): Stories TTL (24h at every layer) and… (5 min)</li>
                <li>Phase 4 (7 min): CDN/storage math and failure modes… (5 min)</li>
                <li>Separate media upload (async, multi-resolution… (4 min)</li>
              </ul>
            </li>
              <li><strong>Phase 1 (10 min):</strong> Upload pipeline — presigned S3 URL, async transcoding, status=processing gate before fan-out.</li>
              <li><strong>Phase 2 (10 min):</strong> Hybrid feed fan-out (#06 pattern) — Redis ZSET timelines, celebrity pull at read.</li>
              <li><strong>Phase 3 (8 min):</strong> Stories TTL (24h at every layer) and Explore tab as a separate ranked feed (velocity score, not chronological).</li>
              <li><strong>Phase 4 (7 min):</strong> CDN/storage math and failure modes (processing stuck, moderation reject).</li>
              <li>Separate media upload (async, multi-resolution transcoding) from feed fan-out — never fan-out until all variants are ready.</li>
              <li>Use object storage (S3) for originals and CDN for delivery; discuss thumbnail, feed, and full-resolution pipelines.</li>
              <li>Apply the same hybrid fan-out strategy as Twitter: push for normal accounts, pull-merge for celebrity/influencer posts.</li>
              <li>Store the social graph in a graph DB or adjacency lists sharded by user_id; feed generation reads follower lists from cache.</li>
              <li>Cover Stories separately: ephemeral TTL in Redis, separate CDN paths, no fan-out to main feed.</li>
              <li>Quantify storage with Back-of-the-Envelope Estimation: 100M photos/day × 2 MB average = 200 TB/day ingest before compression tiers.</li>
              <li>Common pitfall: triggering fan-out before transcoding completes, showing broken or single-resolution images to millions of followers.</li>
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
          <p>Object storage vs block storage for media, and push vs pull feed fan-out.</p>
          <section>
            <h3>Fan-Out on Write vs Fan-Out on Read for Feed Generation</h3>
            <CodeBlock language="text" code={`Instagram's core design decision: how to deliver posts to followers' feeds?

Fan-Out on Write (push model):
  When Alice posts → immediately write Alice's post_id to every follower's feed cache

  ✓ Feed reads are O(1): just read pre-populated feed list
  ✓ Consistent feed across devices (pre-computed, same order)
  ✗ Write amplification: Alice has 100M followers → 100M Redis writes per post
  ✗ Celebrities cause thundering herd on write path
  ✗ Wasted work: most followers won't see the post in their next session

Fan-Out on Read (pull model):
  When Bob opens his feed → fetch latest posts from all 500 users he follows

  ✓ No write amplification
  ✓ Always fresh (no stale cached feed)
  ✗ Read fan-out: 500 followees × DB query per = 500 queries per feed load
  ✗ Latency: N queries serialized or N parallel with fan-out overhead

Instagram's Hybrid Approach ⭐:
  Regular users (< 50K followers): Fan-out on WRITE
    Post → async worker → write post_id to Redis feed:{follower_id} for each follower
    Each follower's feed is a sorted set of post_ids
    Cost: manageable for typical users (200-1000 followers)

  Celebrities (> 50K followers): Fan-out on READ
    Don't pre-compute their posts in follower feeds
    On feed request: fetch 500 posts from each followed celebrity (pull)

  Feed assembly on read:
    pre_computed_feed = Redis: feed:{user_id} (from regular users)
    celebrity_posts = merge(query latest 50 posts from each followed celeb)
    final_feed = merge_sorted(pre_computed_feed, celebrity_posts)
              → ML rank → return top 50

  This is called the "Hybrid Fan-out" and is used by Instagram, Twitter, and Facebook.`} />
          </section>

          <section>
            <h3>Photo Storage Optimization: CDN Tiering and Image Compression</h3>
            <CodeBlock language="text" code={`Instagram serves 100B+ photos/day across multiple resolutions.
Storage and CDN bandwidth are the largest cost drivers.

Resolution variants stored per photo:
  thumbnail: 150×150 (for feed grid, 2-3 KB)
  low_res: 480×480 (feed display on mobile, 20-40 KB)
  standard: 1080×1080 (full view, 100-200 KB)
  original: as uploaded (up to 10 MB, never served directly)

Storage tiers:
  Hot (CDN edge): thumbnails + low_res for recent posts (last 30 days)
    → ~80% of serves come from recent content
    Cost: higher per GB but zero origin load

  Warm (S3 Standard): standard + all sizes for 30-180 day old posts
    → Served via CDN on demand, cached on first access

  Cold (S3 Glacier): original files + all sizes for > 180 days old
    → Retrieved on-demand with 1-12 hour delay (acceptable for old content)
    → 70% cheaper than S3 Standard per GB

Compression strategy:
  JPEG → WebP: 30-40% smaller at same visual quality
  Lossy compression: quality=85 for thumbnails, quality=92 for standard
  Progressive JPEG: browser shows low-quality preview while downloading
  Result: 40% reduction in CDN egress cost

CDN cache hit rate: ~95% for thumbnails, ~80% for standard resolution
  (recently uploaded photos by celebrities get >1B serves from CDN, zero S3 cost)`} />
          </section>

          <section>
            <h3>Explore Page: Content Discovery via Graph Signals</h3>
            <CodeBlock language="text" code={`Instagram Explore shows content from people you DON'T follow.
Goal: maximize engagement while introducing users to new creators.

Signal types:

  1. Interest graph (most important):
     Cluster users by engagement patterns
     "Users like Alice (who likes dog photos) also engage with these accounts"
     Graph-based clustering → interest communities

  2. Content understanding:
     Computer vision: classify photo content (food, fashion, travel, etc.)
     Match user's historically engaged categories

  3. Social graph proximity:
     Posts liked by people I follow → second-degree signal
     "12 people you follow saved this post" → strong interest signal

  4. Trending:
     Posts with unusually high engagement velocity in past 1 hour
     ZADD trending:explore post_id {velocity_score}

Candidate generation → ranking pipeline:
  1. Retrieve ~10K candidates from interest graph + social graph + trending
  2. ML ranking model (same as feed): predict P(like), P(save), P(follow)
  3. Diversity enforcement: max 1 post per creator in top 50
  4. Safety filter: verified brand-safe content only for non-personalized positions
  5. Novelty boost: content user hasn't seen before gets a slight rank boost

Key difference from Feed:
  Feed: optimize for engagement with KNOWN creators (satisfaction)
  Explore: optimize for engagement + creator DISCOVERY (growth)
  Explore uses slightly higher novelty weight to surface new creators`} />
          </section>
        </div>
      ),
    },
  ],
};
