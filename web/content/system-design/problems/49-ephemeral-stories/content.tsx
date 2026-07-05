import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "DAU", calculation: "Given", value: "500M" },
  { metric: "Stories posted / day", calculation: "Given", value: "500M" },
  { metric: "Story views / day", calculation: "Given", value: "10B" },
  { metric: "Avg story media size", calculation: "Given", value: "2 MB" },
  { metric: "Upload storage / day", calculation: "500M × 2 MB", value: "1 PB (deleted after 24h)" },
  { metric: "Peak concurrent views / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "200K" },
  { metric: "Storage steady state", calculation: "Given", value: "~1 PB (24h window)" },
];

const postStoryExample = `POST /api/v1/stories
{ "media_url": "s3://...", "audience": "everyone" | "close_friends",
  "stickers": [...], "mentions": ["@alice"] }
→ 201 Created { "story_id": "s-uuid", "expires_at": "2026-03-15T10:00:00Z" }`;

const getTrayExample = `GET /api/v1/stories/tray
→ 200 OK
{ "tray": [
    { "user_id": "u-alice", "username": "alice",
      "has_unviewed": true, "story_count": 3, "latest_at": "..." }
]}`;

const viewStoryExample = `GET /api/v1/stories/{story_id}
→ 200 OK { "story_id": "...", "media_url": "https://cdn.../...",
           "posted_at": "...", "view_count": 342 }`;

const storiesSchema = `CREATE TABLE stories (
    author_id   UUID,
    story_id    TIMEUUID,
    media_url   TEXT,
    media_type  TEXT,
    audience    TEXT,
    posted_at   TIMESTAMP,
    PRIMARY KEY (author_id, story_id)
) WITH CLUSTERING ORDER BY (story_id DESC)
  AND default_time_to_live = 86400;

CREATE TABLE story_viewers (
    story_id    UUID,
    viewer_id   UUID,
    viewed_at   TIMESTAMP,
    PRIMARY KEY (story_id, viewer_id)
) WITH default_time_to_live = 86400;`;



const kafkaEventDesign = `Topics:
  story-uploaded — partition key: author_id (media processing pipeline)
  story-viewed — partition key: viewer_id (view tracking, tray state)
  Partitions: 64 each; Retention: 48 hours; RF=3

Producer events:
  story-uploaded: { story_id, author_id, s3_key, audience, posted_at, expires_at }
  story-viewed: { viewer_id, author_id, story_id, timestamp }

Consumer groups:
  1. media-processor — resize, thumbnail, moderation → S3 + CDN warm-up
  2. tray-fanout — SADD active_stories, invalidate tray:{follower} cache
  3. view-tracker — update story_viewed:{viewer}:{author} in Redis + Cassandra

Sync path: upload → S3 → Cassandra metadata (status=processing) → publish story-uploaded
Async path: media processing + tray fan-out; 24h TTL auto-expiry via Cassandra + S3 lifecycle
DLQ: story-uploaded-dlq; alert when media processor lag > 2 min`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "49-ephemeral-stories",
  category: "social",
  difficulty: "medium",
  companies: ["Meta","Snap","LinkedIn","WhatsApp"],
  relatedConcepts: ["16-cdn-and-edge-delivery","12-caching-patterns-and-invalidation","04-scaling-0-to-1m-users","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "49-ephemeral-stories",
  "targetLevel": "senior",
  "preamble": {
    "prompt": "Design Instagram Stories — ephemeral photo/video posts that auto-delete after 24 hours. 500M DAU post 500M stories/day; users view a story tray of followed accounts with unviewed ring indicators.",
    "clarifyingQuestions": [
      {
        "question": "Must deletion happen at exactly 24 hours, or is within a few minutes acceptable?",
        "why": "Exact timing needs TTL at write time. A few minutes of slack allows batch cleanup jobs."
      },
      {
        "question": "Does the poster see who viewed their story?",
        "why": "Viewer list is 10B writes/day (~115K/sec) — a separate high-volume write path from the view itself."
      },
      {
        "question": "How is the story tray ordered — pure recency or close-friends-first?",
        "why": "Close friends boost + interaction score + unviewed ring state drives a ranking function, not just timestamp sort."
      },
      {
        "question": "Do Highlights (pinned stories) opt out of deletion?",
        "why": "Highlights copy media to permanent storage before the 24h TTL fires on the original."
      }
    ],
    "inScope": [
      "24-hour TTL",
      "Viewer list tracking",
      "Story ring ordering",
      "CDN pre-warming",
      "Soft delete",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Full ML ranking model training pipeline",
      "Direct messaging / chat (#07)",
      "Ad insertion and monetization"
    ],
    "assumptions": [
      "500M stories/day, 10B views/day, ~1 PB steady-state storage (24h window)",
      "Story tray loads in < 300ms; TTL enforced at 24h ± few minutes",
      "200K peak concurrent story views/sec"
    ]
  },
  "probes": [
    {
      "question": "How do you enforce 24-hour expiry without a nightly cron?",
      "answer": "Triple TTL: Cassandra TTL=86400 on story rows (automatic compaction deletes). S3 lifecycle policy expires /stories/ prefix after 24h. Redis EXPIRE on story metadata keys. Set expires_at at write time — no cron sweeper needed. Highlights: copy to permanent bucket before TTL fires. Steady-state storage: 500M stories × 2 MB = 1 PB rotating daily.",
      "level": "senior"
    },
    {
      "question": "How do you track viewers without blocking the view path?",
      "answer": "10B views/day = ~115K writes/sec. Kafka buffers view events; consumer batch-writes to Cassandra (story_id, viewer_id) with TTL matching story. Redis SET viewed:{user_id}:{poster_id} for fast 'has user seen this poster's stories?' check. Poster fetches viewer list from Cassandra — not real-time, eventual within seconds. Dedup: PRIMARY KEY (story_id, viewer_id) prevents double-count.",
      "level": "senior"
    },
    {
      "question": "What signals order the story tray rings?",
      "answer": "Tray score = has_unviewed × interaction_score × recency − fatigue + close_friend_boost. Interaction score computed offline (Spark daily). Redis caches tray:{user_id} sorted list with 5-min TTL. Unviewed ring: any unviewed story from poster → colored ring. Close friends list stored per user; boost factor 2×. Fatigue: penalize posters user skipped 3+ times this week.",
      "level": "senior"
    },
    {
      "question": "How does CDN pre-warming avoid origin meltdown on celebrity stories?",
      "answer": "On story publish: push media URL to CDN pre-warm queue. Worker fetches from S3 origin to edge PoPs in user's region before first viewer arrives. Celebrity account (10M followers): fan-out pre-warm to top 20 PoPs. Without pre-warm, 200K concurrent views/sec on one story hits origin. Monitor cache miss ratio; alert when > 5% for stories < 1h old.",
      "level": "staff"
    },
    {
      "question": "How do close-friends stories differ in privacy and distribution?",
      "answer": "Close-friends list stored per user; story.visibility='close_friends' filters tray fan-out to that SET only. CDN URLs can carry signed tokens scoped to allowed viewer IDs. Soft delete sets is_deleted=true; tray cache invalidated via Kafka. Highlights bypass 24h TTL by copying to permanent bucket before expiry.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "CDN origin for a celebrity story — 10M followers open tray simultaneously, all cache-miss on a freshly posted 2 MB video. Origin bandwidth spikes to 20 TB in minutes. Fix: CDN pre-warm on publish for accounts > 100K followers; origin shield; limit concurrent origin fetches per story.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MVP (S3 + cron cleanup)",
      "description": "Upload to S3, metadata in PostgreSQL, cron job deletes stories older than 24h. Tray sorted by recency. No viewer list.",
      "components": [
        "Upload API + S3",
        "PostgreSQL story metadata",
        "Cron TTL cleanup"
      ],
      "trigger": "500M stories/day makes cron cleanup unreliable; tray load exceeds 300ms"
    },
    {
      "phase": "Phase 2 — Native TTL + viewer tracking",
      "description": "Cassandra with TTL=86400. Kafka-buffered viewer writes. Redis tray cache with interaction scoring. S3 lifecycle for media.",
      "components": [
        "Cassandra (stories, viewers)",
        "Kafka (view-events)",
        "Redis (tray cache, viewed SETs)",
        "S3 lifecycle policies"
      ],
      "trigger": "10B views/day; viewer list write volume requires async pipeline"
    },
    {
      "phase": "Phase 3 — Global scale (1 PB/day rotation)",
      "description": "CDN pre-warming for high-follower accounts, close-friends ranking, Highlights permanent copy, soft delete with cache invalidation.",
      "components": [
        "CDN pre-warm pipeline",
        "Close-friends boost ranking",
        "Highlights permanent storage",
        "Multi-region CDN"
      ],
      "trigger": "Celebrity story crashes CDN origin; close-friends feature launches"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Story tray load p99",
        "target": "< 300ms",
        "rationale": "Redis cached tray list + CDN-signed media URLs"
      },
      {
        "metric": "TTL enforcement accuracy",
        "target": "24h ± 5 minutes",
        "rationale": "Cassandra TTL + S3 lifecycle; no application sweeper"
      },
      {
        "metric": "Story view start latency",
        "target": "< 1 second",
        "rationale": "CDN edge cache; pre-warm for high-follower accounts"
      },
      {
        "metric": "View tracking write throughput",
        "target": "200K views/sec peak",
        "rationale": "Kafka-buffered async writes to Cassandra"
      }
    ],
    "incidents": [
      {
        "scenario": "Celebrity story CDN origin overload",
        "detection": "Origin bandwidth spike; cache miss ratio > 20% on story < 1h old",
        "mitigation": "Emergency CDN pre-warm; origin shield; rate-limit concurrent fetches"
      },
      {
        "scenario": "Cassandra TTL compaction lag",
        "detection": "Storage exceeds 1 PB steady-state; deleted stories still queryable",
        "mitigation": "Force major compaction; verify TTL on all tables; alert on disk usage trend"
      },
      {
        "scenario": "Tray shows expired story",
        "detection": "User reports viewing blank story; Redis tray cache stale after TTL",
        "mitigation": "Kafka story-expired event invalidates tray:{user_id} cache; reduce tray TTL to 2 min"
      }
    ],
    "costDrivers": [
      "CDN egress: 10B views/day × 2 MB = 20 PB/day served (cache hit ratio critical)",
      "S3 storage: 1 PB steady-state rotating daily",
      "Cassandra: viewer list writes at 115K/sec average",
      "Kafka: view-event buffering before Cassandra batch write"
    ],
    "multiRegion": "CDN is global by default. Cassandra and S3 in regional clusters; story publish routes to user's home region. Tray cache per region in Redis."
  }
} as any,
  title: "Design Ephemeral Stories (Instagram Stories)",
  order: 49,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Confirm 24-hour TTL and viewer list requirements. You&apos;ll want upload, feed of friends&apos; stories, view tracking, and automatic expiry — ask about highlights (permanent saves).</p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: ask if viewer lists must be real-time or can lag — that adds significant write load.</p>
          </div>
          <ul>
          <li><strong>Post stories</strong>: Upload photo/video stories that auto-delete after 24 hours</li>
          <li><strong>View stories</strong>: See stories from followed users in a tray/carousel</li>
          <li><strong>Story ring</strong>: Colored ring indicator for unviewed stories</li>
          <li><strong>View tracking</strong>: Track who viewed your story</li>
          <li><strong>Story reactions</strong>: Reply to a story or react with emoji</li>
          <li><strong>Close friends</strong>: Post visible only to a selected list</li>
          <li><strong>Highlights</strong>: Pin stories to profile (opt out of deletion)</li>
          <li><strong>Story ordering</strong>: Closest friends first, then by recency</li>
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
          <p>Upload and feed load under a few hundred ms. Storage must reclaim expired media automatically — size CDN egress for story views separately from write volume; TTL deletion is a cost driver at billions of daily views.</p>
          <ul>
          <li><strong>Low Latency</strong>: Story tray loads in &lt; 300 ms</li>
          <li><strong>Auto-Deletion</strong>: Stories MUST disappear after exactly 24 hours</li>
          <li><strong>High Throughput</strong>: 500M+ stories/day, 10B+ views/day</li>
          <li><strong>Availability</strong>: 99.99%</li>
          <li><strong>Consistency</strong>: View tracking must be accurate</li>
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
          <p>DAU × stories per day × media size drives object storage and CDN egress.</p>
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
            Stories are ephemeral media with a hard 24-hour TTL. We upload to object storage, index metadata with expiry timestamps, serve friend trays from a timeline cache, and rely on storage-level TTL (S3 lifecycle + Cassandra TTL) so sweeper jobs are a safety net, not the primary deletion path.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: viewer lists are optional scope — real-time per-viewer writes explode load; batch or approximate if they allow lag.</p>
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
          <p>Walk upload → CDN → friend feed → expiry. TTL enforcement can be lazy (on read) or active (background job).</p>
          <section>
            <h3>24-Hour Auto-Deletion</h3>
            <p>Triple TTL approach: <strong>Cassandra</strong> TTL 86400 on story rows → automatic deletion. <strong>S3</strong> lifecycle policy on /stories/ prefix → expire after 24h. <strong>Redis</strong> EXPIRE on all story keys. Zero application-level cleanup needed. Highlights: copy to permanent table/bucket before original expires.</p>
          </section>
          <section>
            <h3>View Tracking: High-Volume Writes</h3>
            <p>10B views/day = ~115K writes/sec. Cassandra table keyed by (story_id, viewer_id) with TTL. Redis SET for fast "has user viewed?" check. INCR for view count per story. Kafka buffer before Cassandra write for at-least-once delivery.</p>
          </section>
          <section>
            <h3>Story Tray Ordering</h3>
            <p>Score = unviewed stories × interaction score × recency - fatigue + close friend boost. Interaction score computed offline via Spark. Cached in Redis with 5-minute TTL.</p>
          </section>
          <section>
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
          <p>Show upload, get-stories-feed, and mark-viewed endpoints.</p>
          <section>
            <h3>Post Story</h3>
            <CodeBlock language="http" code={postStoryExample} />
          </section>
          <section>
            <h3>Get Story Tray</h3>
            <CodeBlock language="http" code={getTrayExample} />
          </section>
          <section>
            <h3>View Story</h3>
            <CodeBlock language="http" code={viewStoryExample} />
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
          <section>
            <h3>Cassandra: Stories + Viewers</h3>
            <CodeBlock language="sql" code={storiesSchema} />
          </section>
          <section>
            <h3>Redis</h3>
            <CodeBlock language="text" code={`active_stories              → SET of user_ids with active stories
tray:{user_id}              → List of author_ids (TTL: 5 min)
story_viewed:{viewer}:{author} → SET of viewed story_ids (TTL: 24h)
story_views:{story_id}      → Integer (TTL: 24h)`} />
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
            { concern: "Story not deleted after 24h", solution: "Triple TTL: Cassandra + S3 + Redis" },
            { concern: "View tracking loss", solution: "Kafka buffer before Cassandra; at-least-once" },
            { concern: "Media processing failure", solution: "Retry 3×; mark as processing_failed" },
            { concern: "Story tray staleness", solution: "Cache TTL = 5 min; pull-to-refresh" },
            { concern: "Expires while viewing", solution: "Soft expiry: 5 min grace period" },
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
            <p>Pull model: on tray request, check each followed user (1000 Redis SISMEMBER checks → ~5ms with pipeline). Push for regular users, pull for celebrities (&gt; 10K followers).</p>
          </section>
          <section>
            <h3>Close Friends Privacy</h3>
            <p>Redis SET of friend IDs. Permission check at story FETCH time. If removed while viewing, next tap skips remaining close-friends stories from that author.</p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Emphasize the 24-hour TTL constraint (5 min)</li>
                <li>Separate media (CDN/S3 for photos and video) from… (6 min)</li>
                <li>Build the story tray with a hybrid model: push… (5 min)</li>
                <li>Track views with deduplicated counters (5 min)</li>
                <li>Enforce Close Friends privacy at fetch time by… (4 min)</li>
              </ul>
            </li>
              <li>Emphasize the 24-hour TTL constraint — stories are ephemeral by design; Cassandra native TTL with TWCS compaction avoids tombstone bloat.</li>
              <li>Separate media (CDN/S3 for photos and video) from metadata (Cassandra for story records, view counts, and expiry timestamps).</li>
              <li>Build the story tray with a hybrid model: push new-story signals for normal users (&lt;10K followers), pull on tray load for celebrities.</li>
              <li>Track views with deduplicated counters — one view per (viewer, story) pair stored in Cassandra with a Redis cache for real-time counts.</li>
              <li>Enforce Close Friends privacy at fetch time by checking a Redis SET — never rely on client-side filtering alone.</li>
              <li>Serve story media through CDN with pre-signed URLs; metadata queries hit Cassandra partitioned by author_id.</li>
              <li>Quantify storage: 500M DAU × 2 stories/day × 500 KB ≈ 500 TB/day raw media — aggressive CDN caching and TTL expiry are mandatory.</li>
              <li>Common pitfall: fan-out on write to push every new story into 100M follower inboxes — celebrity posts create 100M writes per upload.</li>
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
          <p>Lazy vs active expiry, precomputed friend feeds vs on-read assembly, and CDN cache TTL.</p>
          <section>
            <h3>Cassandra TTL vs Application-Level Deletion</h3>
            <p><strong>Cassandra TTL ⭐</strong>: Zero application code. Tombstone issue mitigated by Time-Window Compaction Strategy (TWCS): each SSTable covers 1 hour window. When entire window expires, drop whole SSTable. Perfect for TTL-heavy workloads.</p>
          </section>
          <section>
            <h3>Pull vs Push Model for Tray</h3>
            <p><strong>Pull</strong>: Simple, no fan-out cost.</p>
            <p style={{ marginTop: "1rem" }}><strong>Push</strong>: Fast tray loads but expensive for celebrities.</p>
            <p style={{ marginTop: "1rem" }}><strong>Hybrid</strong>: Push for &lt; 10K followers, pull for celebrities. This is Instagram's actual approach.</p>
          </section>
        </div>
      ),
    },
  ],
};
