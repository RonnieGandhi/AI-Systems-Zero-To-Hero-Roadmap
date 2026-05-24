import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "DAU", value: "500M" },
  { metric: "Stories posted / day", value: "500M" },
  { metric: "Story views / day", value: "10B" },
  { metric: "Avg story media size", value: "2 MB" },
  { metric: "Upload storage / day", value: "1 PB (deleted after 24h)" },
  { metric: "Peak concurrent views / sec", value: "200K" },
  { metric: "Storage steady state", value: "~1 PB (24h window)" },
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
        <ContentTable headers={["Metric", "Value"]} rows={capacityRows} />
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
            <h3>View Tracking — High-Volume Writes</h3>
            <p>10B views/day = ~115K writes/sec. Cassandra table keyed by (story_id, viewer_id) with TTL. Redis SET for fast "has user viewed?" check. INCR for view count per story. Kafka buffer before Cassandra write for at-least-once delivery.</p>
          </section>
          <section>
            <h3>Story Tray Ordering</h3>
            <p>Score = unviewed stories Ã— interaction score Ã— recency - fatigue + close friend boost. Interaction score computed offline via Spark. Cached in Redis with 5-minute TTL.</p>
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
            <h3>Cassandra — Stories + Viewers</h3>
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
            { concern: "Media processing failure", solution: "Retry 3Ã—; mark as processing_failed" },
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
            <p><strong>Cassandra TTL ⭐</strong>: Zero application code. Tombstone issue mitigated by Time-Window Compaction Strategy (TWCS) — each SSTable covers 1 hour window. When entire window expires, drop whole SSTable. Perfect for TTL-heavy workloads.</p>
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
