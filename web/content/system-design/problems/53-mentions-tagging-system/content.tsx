import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Posts with mentions / day", value: "200M" },
  { metric: "Avg mentions per post", value: "2" },
  { metric: "Total mention events / day", value: "400M" },
  { metric: "Mention events / sec", value: "~4.6K" },
  { metric: "Autocomplete queries / sec", value: "50K" },
  { metric: "Username lookup latency", value: "< 50 ms" },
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
â†’ 201 Created { "post_id": "p-uuid" }`;

const autocompleteExample = `GET /api/v1/users/autocomplete?prefix=al&limit=5
â†’ 200 OK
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

export const content: ProblemContent = {
  slug: "53-mentions-tagging-system",
  title: "Design a Mentions & Tagging System",
  order: 53,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "\u2726",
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
      icon: "\u25C8",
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
      icon: "\u229E",
      content: (
        <ContentTable headers={["Metric", "Value"]} rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "\u2A21",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "\u21CC",
      content: (
        <div className="stack-md">
          <section>
            <h3>Mention Extraction and Validation</h3>
            <p>Client extracts mentions via regex. Sends structured data with offsets. Server validates: does username exist? (batch DB lookup), permission check (everyone/followers/nobody), blocklist check. Rate limit: max 20 mentions per post, 50 per hour. Invalid mentions rendered as plain text.</p>
          </section>
          <section>
            <h3>Autocomplete</h3>
            <p>Tier 1: Client-side cache of following list (instant). Tier 2: Server-side with Redis sorted set using <code>ZRANGEBYLEX usernames "[al" "[al\xff" LIMIT 0 5</code>. Ranking: is_following Ã— mutual_friends Ã— popularity Ã— recency. Redis: ~20 GB for 1B usernames.</p>
          </section>
          <section>
            <h3>Photo/Video Tagging</h3>
            <p>Store normalized coordinates [0, 1] for resolution-independence. JSONB column or separate media_tags table. Index on tagged user_id for "photos of me" queries.</p>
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
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "\u25EB",
      content: (
        <div className="stack-md">
          <section>
            <h3>MySQL â€” Mention Records</h3>
            <CodeBlock language="sql" code={mentionsSchema} />
          </section>
          <section>
            <h3>Redis + Kafka</h3>
            <CodeBlock language="text" code={`Redis:
  usernames              â†’ Sorted Set (lexicographic autocomplete)
  mention_settings:{uid} â†’ Hash { allow_from: "everyone"|"followers"|"nobody" }
  blocked_by:{uid}       â†’ SET of blocked user_ids
  mentions_feed:{uid}    â†’ List (TTL: 5 min)

Kafka topic: mention-events (partitioned by mentioned_user_id)`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "\u26E8",
      content: (
        <ContentTable
          headers={["Concern", "Solution"]}
          rows={[
            { concern: "Mention spam", solution: "Rate limit: max 20/post, 50/hour, 200/day" },
            { concern: "Deleted post", solution: "Cascade delete mentions (or mark inactive)" },
            { concern: "User renames", solution: "Store user_id not username; render current username" },
            { concern: "Autocomplete staleness", solution: "Add to Redis sorted set immediately on registration" },
            { concern: "Notification dedup", solution: "Group by (user, post) â€” one notification" },
          ]}
        />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "\u25CE",
      content: (
        <div className="stack-md">
          <section>
            <h3>Notification Grouping</h3>
            <p>Buffer mentions for same (user, post) pair in 5-minute window. First mention â†’ individual notification. &gt; 5 â†’ grouped: "Bob, Carol, and 45 others mentioned you." Uses Redis INCR with TTL=300 for buffering.</p>
          </section>
          <section>
            <h3>@everyone and @channel</h3>
            <p>For group/channel mentions, store as a single "group" mention type rather than individual records. Permission: only admins can use. Users can mute per channel.</p>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "\u21C6",
      content: (
        <div className="stack-md">
          <section>
            <h3>Inline vs Separate Table for Mentions</h3>
            <p><strong>Separate table â­</strong>: Post text stored as-is, mentions table links (post_id, user_id, offset). Rendering: fetch mentions, overlay clickable links. Username changes don't break old posts. User removes tag â†’ text stays but link removed.</p>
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

