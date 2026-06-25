import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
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

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "53-mentions-tagging-system",
  category: "social",
  difficulty: "medium",
  companies: ["Meta","Twitter","Slack","LinkedIn"],
  relatedConcepts: ["10-indexing-and-query-optimization","17-message-queues-fundamentals","12-caching-patterns-and-invalidation","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "53-mentions-tagging-system",
  "targetLevel": "senior",
  "preamble": {
    "prompt": "Design Mentions & Tagging System.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: @-mention parsing & indexing, Notification trigger, Privacy checks?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
    ],
    "inScope": [
      "@-mention parsing & indexing",
      "Notification trigger",
      "Privacy checks",
      "Reverse index",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Full ML ranking model training pipeline",
      "Direct messaging / chat (#07)",
      "Ad insertion and monetization"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for mentions tagging system in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design @-mention parsing & indexing?",
      "answer": "@-mention parsing & indexing: parse @username on publish; async notification fan-out. Mentions inbox table with pagination.",
      "level": "senior"
    },
    {
      "question": "How would you design notification trigger?",
      "answer": "notification trigger: priority queues (OTP > marketing). Dedup by (user, template, window) to prevent spam. Template render async; provider webhooks for delivery status. Push via FCM/APNs; SMS via Twilio with rate limits. Best-effort for marketing; at-least-once for transactional with idempotent send_id.",
      "level": "senior"
    },
    {
      "question": "How would you design privacy checks?",
      "answer": "privacy checks: When designing privacy checks in mentions tagging system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare privacy checks to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design reverse index?",
      "answer": "reverse index: When designing reverse index in mentions tagging system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare reverse index to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For mentions tagging system: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core mentions tagging system flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
  }
} as any,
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
