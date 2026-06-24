import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Posts with mentions / day", calculation: "Given", value: "200M" },
  { metric: "Avg mentions per post", calculation: "Given", value: "2" },
  { metric: "Total mention events / day", calculation: "200M × 2", value: "400M" },
  { metric: "Mention events / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "~4.6K" },
  { metric: "Autocomplete queries / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "50K" },
  { metric: "Username lookup latency", calculation: "Given", value: "< 50 ms" },
];

const postWithMentionsExample = `POST /api/v1/posts
{
  "text": "Great photo with @alice and @bob!",
  "mentions": [
    {"username": "alice", "offset": 17, "length": 6},
    {"username": "bob", "offset": 28, "length": 4}
  ],
  "media_tags": [
    {"user_id": "u-alice", "x": 0.35, "y": 0.62}
  ]
}
→ 201 Created { "post_id": "p-uuid" }`;

const autocompleteExample = `GET /api/v1/users/autocomplete?prefix=al&limit=5
→ 200 OK
{
  "suggestions": [
    {"user_id": "u1", "username": "alice_smith", "name": "Alice Smith"},
    {"user_id": "u2", "username": "alex_jones", "name": "Alex Jones"}
  ]
}`;

const mentionsSchema = `CREATE TABLE mentions (
    mention_id      BIGINT PRIMARY KEY AUTO_INCREMENT,
    content_type    ENUM('post', 'comment', 'story') NOT NULL,
    content_id      BIGINT NOT NULL,
    mentioned_user  BIGINT NOT NULL,
    mentioned_by    BIGINT NOT NULL,
    mention_type    ENUM('text', 'photo_tag') DEFAULT 'text',
    text_offset     INT,
    text_length     INT,
    tag_x           FLOAT,
    tag_y           FLOAT,
    status          ENUM('active', 'removed') DEFAULT 'active',
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_mentioned_user (mentioned_user, created_at DESC)
);`;



const kafkaEventDesign = `Topic: mentions_tagging_system-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "mentions_tagging_system-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: mentions_tagging_system-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Mentions & Tagging System: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrorsForProblem("53-mentions-tagging-system");
export const content: ProblemContent = {
  slug: "53-mentions-tagging-system",
  title: "Design a Mentions & Tagging System",
  order: 53,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Mention users</strong>: @username syntax in posts, comments, stories</li>
          <li><strong>Tag in media</strong>: Tag users in photos/videos at specific positions</li>
          <li><strong>Mention notifications</strong>: Notify mentioned users in real-time</li>
          <li><strong>Mention feed</strong>: "Posts you're mentioned in" aggregated view</li>
          <li><strong>Autocomplete</strong>: Suggest usernames as user types "@"</li>
          <li><strong>Mention permissions</strong>: Control who can mention you</li>
          <li><strong>Remove tags</strong>: Users can remove themselves from mentions</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Autocomplete in &lt; 100 ms</li>
          <li><strong>Notification Speed</strong>: Notified within 5 seconds</li>
          <li><strong>Scale</strong>: 100M+ mentions/day</li>
          <li><strong>Accuracy</strong>: Handle dots, underscores in usernames</li>
          <li><strong>Anti-Spam</strong>: Rate limiting on mentions</li>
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
            <h3>Mention Extraction and Validation</h3>
            <p>Client extracts mentions via regex. Sends structured data with offsets. Server validates: does username exist? (batch DB lookup), permission check (everyone/followers/nobody), blocklist check. Rate limit: max 20 mentions per post, 50 per hour. Invalid mentions rendered as plain text.</p>
          </section>
          <section>
            <h3>Autocomplete</h3>
            <p>Tier 1: Client-side cache of following list (instant). Tier 2: Server-side with Redis sorted set using <code>ZRANGEBYLEX usernames "[al" "[al\xff" LIMIT 0 5</code>. Ranking: is_following × mutual_friends × popularity × recency. Redis: ~20 GB for 1B usernames.</p>
          </section>
          <section>
            <h3>Photo/Video Tagging</h3>
            <p>Store normalized coordinates [0, 1] for resolution-independence. JSONB column or separate media_tags table. Index on tagged user_id for "photos of me" queries.</p>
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
            <h3>Post with Mentions</h3>
            <CodeBlock language="http" code={postWithMentionsExample} />
          </section>
          <section>
            <h3>Autocomplete</h3>
            <CodeBlock language="http" code={autocompleteExample} />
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
            <h3>MySQL: Mention Records</h3>
            <CodeBlock language="sql" code={mentionsSchema} />
          </section>
          <section>
            <h3>Redis + Kafka</h3>
            <CodeBlock language="text" code={`Redis:
  usernames              → Sorted Set (lexicographic autocomplete)
  mention_settings:{uid} → Hash { allow_from: "everyone"|"followers"|"nobody" }
  blocked_by:{uid}       → SET of blocked user_ids
  mentions_feed:{uid}    → List (TTL: 5 min)

Kafka topic: mention-events (partitioned by mentioned_user_id)`} />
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
            { concern: "Mention spam", solution: "Rate limit: max 20/post, 50/hour, 200/day" },
            { concern: "Deleted post", solution: "Cascade delete mentions (or mark inactive)" },
            { concern: "User renames", solution: "Store user_id not username; render current username" },
            { concern: "Autocomplete staleness", solution: "Add to Redis sorted set immediately on registration" },
            { concern: "Notification dedup", solution: "Group by (user, post): one notification" },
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
            <h3>Notification Grouping</h3>
            <p>Buffer mentions for same (user, post) pair in 5-minute window. First mention → individual notification. &gt; 5 → grouped: "Bob, Carol, and 45 others mentioned you." Uses Redis INCR with TTL=300 for buffering.</p>
          </section>
          <section>
            <h3>@everyone and @channel</h3>
            <p>For group/channel mentions, store as a single "group" mention type rather than individual records. Permission: only admins can use. Users can mute per channel.</p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Parse @mentions at write time with a tokenizer, not render time — store (post_id, mentioned_user_id, char_offset) in a separate mentions table.</li>
              <li>Validate usernames against a user directory before persisting — reject or queue mentions for deleted/renamed accounts.</li>
              <li>Build autocomplete with Redis sorted sets for prefix lookup (&lt;2ms); fall back to Elasticsearch for fuzzy matching on typos.</li>
              <li>Fire notifications asynchronously via Kafka — never block the post-creation API on fan-out to all mentioned users.</li>
              <li>Group notifications for the same (user, post) pair in a 5-minute buffer — collapse 50 mentions into "Bob, Carol, and 48 others mentioned you."</li>
              <li>Handle @everyone/@channel as a single group-mention record with admin permission checks, not N individual mention rows.</li>
              <li>Render mentions client-side by overlaying clickable links at stored offsets — username changes don't break historical post text.</li>
              <li>Common pitfall: storing only the raw @username string inline — renames break old links and dedup becomes impossible across username changes.</li>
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
            <h3>Inline vs Separate Table for Mentions</h3>
            <p><strong>Separate table ⭐</strong>: Post text stored as-is, mentions table links (post_id, user_id, offset). Rendering: fetch mentions, overlay clickable links. Username changes don't break old posts. User removes tag → text stays but link removed.</p>
          </section>
          <section>
            <h3>Redis Sorted Set vs Elasticsearch for Autocomplete</h3>
            <p>Redis: ~2ms, exact prefix match, 20GB for 1B users. Elasticsearch: ~20ms, fuzzy matching, richer ranking. Recommended: Redis for speed + Elasticsearch for fuzzy fallback.</p>
          </section>
        </div>
      ),
    },
  ],
};
