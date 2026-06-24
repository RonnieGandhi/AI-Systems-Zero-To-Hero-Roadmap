import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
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



const kafkaEventDesign = `Topic: ephemeral_stories-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "ephemeral_stories-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: ephemeral_stories-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design Ephemeral Stories (Instagram Stories): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrorsForProblem("49-ephemeral-stories");
export const content: ProblemContent = {
  slug: "49-ephemeral-stories",
  title: "Design Ephemeral Stories (Instagram Stories)",
  order: 49,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Story tray loads in &lt; 300 ms</li>
          <li><strong>Auto-Deletion</strong>: Stories MUST disappear after exactly 24 hours</li>
          <li><strong>High Throughput</strong>: 500M+ stories/day, 10B+ views/day</li>
          <li><strong>Availability</strong>: 99.99%</li>
          <li><strong>Consistency</strong>: View tracking must be accurate</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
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
