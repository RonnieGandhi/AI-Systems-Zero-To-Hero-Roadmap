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



const editMentionDiffCode = `User edits post text after publish:
  Original: "Lunch with @alice"
  Edited:   "Lunch with @alice and @bob"

Diff algorithm (on PATCH /posts/{id}):
  1. Parse old and new mention sets from stored offsets + fresh regex pass
  2. added = new_mentions - old_mentions   → insert rows + Kafka notify
  3. removed = old_mentions - new_mentions → mark status='removed', no re-notify
  4. unchanged = intersection              → skip

Idempotency: UNIQUE(content_id, mentioned_user) prevents duplicate rows on re-save.
Notification policy: notify only on *added* mentions, never on removal.
Rate limit edits: max 5 edits/post/hour to prevent mention-spam via edit loop.`;

const mentionSpamLimitsCode = `Per-author limits (Redis counters, sliding window):
  max 20 mentions per post
  max 50 mentions per hour per author
  max 200 mentions per day per author
  max 10 distinct users mentioned per minute (burst)

Per-target protection:
  Celebrity digest mode: >100 mentions/min → batch notifications
  Block list: mention stored but notification suppressed
  New account (<7 days): cap 30 mentions/day until trust score rises

Abuse signals → shadow suppress notify:
  >80% mentions to non-followers
  Same @target spammed from >20 accounts in 1 hour
  Autocomplete enumeration: >100 prefix queries/min → 429`;

const kafkaEventDesign = `Topic: mentions
  Partitions: 64
  Partition key: mentioned_user_id (routes notifications to correct shard)
  Retention: 7 days
  Replication factor: 3, min.insync.replicas: 2

Producer: Mention Service after validation + permission check
  Event: { event_id, post_id, author_id, mentioned_user_ids[], content_type, timestamp }

Consumer groups:
  1. notification — push/email to each mentioned user
  2. mention-feed — build "tagged in" feed index per user
  3. analytics — mention volume tracking → ClickHouse

Sync path: POST content → store post → validate mentions → publish → 201
Async path: notifications and feed indexes without blocking post creation
DLQ: mentions-dlq; alert when notification consumer lag > 30s`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "53-mentions-tagging-system",
  category: "social",
  difficulty: "medium",
  companies: ["Meta", "Twitter", "Slack", "LinkedIn"],
  relatedConcepts: ["10-indexing-and-query-optimization", "17-message-queues-fundamentals", "12-caching-patterns-and-invalidation", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "53-mentions-tagging-system",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Parse @mentions on publish, write reverse index, async notify via Kafka. Quantify 400M mention events/day and 50K autocomplete QPS.",
      "arch50": "Privacy/block checks before notify, photo tag coordinates, Redis autocomplete trie, idempotent mention dedup.",
      "arch75": "Staff: celebrity mention storms, mention spam detection, cross-content-type indexing (posts, comments, stories)."
    },
    "preamble": {
      "prompt": "Design a mentions and tagging system like Instagram or Twitter. Users @mention others in posts and comments, tag people in photos, get autocomplete suggestions, and receive notifications.",
      "clarifyingQuestions": [
        {
          "question": "Text mentions only, or photo coordinate tags too?",
          "why": "Photo tags need (x,y) position storage and a different notification UX than text @mentions."
        },
        {
          "question": "Must blocked users be prevented from mentioning?",
          "why": "Privacy check runs before insert and before notification fan-out."
        },
        {
          "question": "Autocomplete latency target?",
          "why": "50K QPS at < 50ms requires prefix trie in Redis, not DB LIKE queries."
        },
        {
          "question": "Sync or async notifications?",
          "why": "Post publish must return fast; mention notifications are Kafka consumers."
        }
      ],
      "inScope": [
        "@-mention parsing and indexing",
        "Reverse index (mentions inbox)",
        "Notification trigger via Kafka",
        "Privacy and block list checks",
        "Username autocomplete",
        "Photo coordinate tagging"
      ],
      "outOfScope": [
        "Full ML ranking model training pipeline",
        "Direct messaging / chat (#07)",
        "Ad insertion and monetization"
      ],
      "assumptions": [
        "400M mention events/day (~4.6K/sec), 50K autocomplete QPS",
        "Post publish p99 < 200ms; notifications async within 30s",
        "Username lookup < 50ms via Redis trie"
      ]
    },
    "probes": [
      {
        "question": "How do you parse @mentions from post text?",
        "answer": "Regex tokenize on publish: /@([a-zA-Z0-9_]{1,30})/g. Resolve each username to user_id via Redis hash username→id (O(1)). Invalid usernames silently skipped. Store mention rows indexed by (mentioned_user, created_at DESC). Dedup: UNIQUE(content_id, mentioned_user). Parse is sync on publish; notifications async via Kafka mention-events topic.",
        "level": "senior"
      },
      {
        "question": "How does the reverse index power the mentions inbox?",
        "answer": "mentions(mentioned_user, created_at, content_id, mentioned_by) — query by mentioned_user. GET /mentions paginates 20/page via index scan. At 400M events/day, shard by mentioned_user % 64. Cache unread count: mention_count:{user_id} INCR on new mention.",
        "level": "senior"
      },
      {
        "question": "50K autocomplete QPS at < 50ms — how?",
        "answer": "Redis sorted set keyed by username prefix: ZRANGEBYLEX usernames [al [am LIMIT 10 — sub-5ms. Warm trie on signup/rename. Fallback to Elasticsearch ngram for fuzzy match. Rate limit 100 req/min per user to prevent enumeration.",
        "level": "senior"
      },
      {
        "question": "What privacy checks run before notifying?",
        "answer": "Before insert: is mentioned_user blocking mentioned_by? Is mentioner's account private and mentioned_user not a follower? Before notify: re-check block. Photo tags: tagged user can remove tag (status='removed'). Failed privacy = mention stored but notification suppressed.",
        "level": "senior"
      },
      {
        "question": "Celebrity gets 10K mentions in a minute — what breaks?",
        "answer": "Notification fan-out queue backs up; push provider rate limits. Mitigations: batch notifications ('50 people mentioned you'), digest mode for high-mention accounts, rate-limit to 1 per 5 min per source. Auto-enable digest above 100 mentions/min.",
        "level": "staff"
      },
      {
        "question": "How do photo coordinate tags differ from text mentions?",
        "answer": "Photo tag stores (tag_x, tag_y) as normalized 0-1 floats. Notification: 'Alice tagged you in a photo.' Same mentions table with mention_type='photo_tag'. Tagged user can untag without deleting the photo.",
        "level": "staff"
      },
      {
        "question": "What happens when a user edits a post and changes @mentions?",
        "answer": "Re-parse on PATCH, diff old vs new mention sets. Added users get new rows + Kafka notify; removed users get status='removed' without a second notification. UNIQUE(content_id, mentioned_user) prevents duplicates on re-save. Cap edits at 5/post/hour to block mention-spam loops. Store user_id not username so renames do not break historical links.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1 — Sync parse + notify in monolith",
        "description": "Parse mentions in post handler, insert rows, send push inline. Works until publish latency exceeds 200ms.",
        "components": ["Monolith post service", "MySQL mentions table", "Sync push"],
        "trigger": "Publish p99 > 500ms during viral post"
      },
      {
        "phase": "Phase 2 — Async notifications + Redis autocomplete",
        "description": "Sync: parse + insert + Kafka event. Async consumer sends push. Redis trie for autocomplete. Block list checked pre-insert.",
        "components": ["Kafka mention-events", "Notification consumer", "Redis autocomplete trie", "Privacy service"],
        "trigger": "50K autocomplete QPS; DB LIKE queries timeout"
      },
      {
        "phase": "Phase 3 — Scale + anti-abuse",
        "description": "Sharded mentions table. Batched/digest notifications for celebrities. Mention spam ML scoring.",
        "components": ["Sharded mentions DB", "Digest notifications", "Spam scorer"],
        "trigger": "Coordinated mention spam attack"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Post publish p99 (with mention parse)",
          "target": "< 200ms",
          "rationale": "Mention parsing is on the critical publish path"
        },
        {
          "metric": "Autocomplete p99",
          "target": "< 50ms",
          "rationale": "Typeahead UX at 50K QPS"
        },
        {
          "metric": "Notification delivery lag",
          "target": "< 30s",
          "rationale": "Async path; users expect timely mention alerts"
        },
        {
          "metric": "Mention inbox query p99",
          "target": "< 100ms",
          "rationale": "Reverse index read on every mentions tab open"
        }
      ],
      "incidents": [
        {
          "scenario": "Kafka consumer lag — mentions not notified",
          "detection": "Consumer lag > 5 min; missing notification reports",
          "mitigation": "Scale consumers; check DLQ; replay from offset"
        },
        {
          "scenario": "Username enumeration via autocomplete",
          "detection": "Single IP doing 10K prefix queries/min",
          "mitigation": "Rate limit; require auth for autocomplete"
        },
        {
          "scenario": "Duplicate notifications on Kafka replay",
          "detection": "Users report 2-3 identical pushes for one mention",
          "mitigation": "Idempotent notify keyed by (mentioned_user, content_id)"
        }
      ],
      "costDrivers": [
        "Mentions table: 400M rows/day × 200B = 80 GB/day",
        "Push provider: scales with mention volume",
        "Redis autocomplete trie: ~1.6 GB for 50M usernames",
        "Kafka: 400M events/day"
      ],
      "multiRegion": "Mentions stored in mentioned_user's home region. Autocomplete trie replicated per region."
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
        <>
          <p>Confirm @mention parsing, notification delivery, and mention feed. You&apos;ll want text parsing, user lookup, async notification, and privacy (can strangers mention me?).</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: ask about edit-after-post — do mentions get re-parsed on edit?</p>
          </div>
          <ul>
            <li><strong>Mention users</strong>: @username syntax in posts, comments, stories</li>
            <li><strong>Tag in media</strong>: Tag users in photos/videos at specific positions</li>
            <li><strong>Mention notifications</strong>: Notify mentioned users in real-time</li>
            <li><strong>Mention feed</strong>: "Posts you're mentioned in" aggregated view</li>
            <li><strong>Autocomplete</strong>: Suggest usernames as user types "@"</li>
            <li><strong>Mention permissions</strong>: Control who can mention you</li>
            <li><strong>Remove tags</strong>: Users can remove themselves from mentions</li>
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
          <p>Mention detection on post and notification delivery within seconds. Parsing must not block the post API.</p>
          <ul>
            <li><strong>Low Latency</strong>: Autocomplete in &lt; 100 ms</li>
            <li><strong>Notification Speed</strong>: Notified within 5 seconds</li>
            <li><strong>Scale</strong>: 100M+ mentions/day</li>
            <li><strong>Accuracy</strong>: Handle dots, underscores in usernames</li>
            <li><strong>Anti-Spam</strong>: Rate limiting on mentions</li>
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
          <p>Posts per second and mention rate drive async queue and notification fan-out sizing.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <>
          <p>Parse @mentions at publish time on the write path, resolve against a username directory, write a reverse index for notification feeds, and enqueue async delivery via Kafka — autocomplete is a separate read-heavy prefix index (Redis ZSET), not a full scan.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: group notifications per (user, post) — a viral thread with 50 tags should not send 50 separate pushes.</p>
          </div>
          <p>
            The publish API stays synchronous only for parsing, validation, and index writes — notifications,
            feed updates, and analytics fan out asynchronously through Kafka so authors get a sub-200ms response
            even when a post tags dozens of users.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Walk post → parse → resolve → notify. Username-to-id resolution and ambiguous handles are common probes.</p>
          <p>
            The write path must be fast and idempotent: parse mentions once at publish time, validate against
            permissions and block lists, persist rows in a separate mentions table, then hand off side effects
            to async consumers. The sections below walk through extraction, edit diffing, abuse controls, and
            the event bus that decouples notification fan-out from post creation.
          </p>
          <section>
            <h3>Mention Extraction and Validation</h3>
            <p>
              The client sends structured mention metadata alongside post text — each entry includes the
              @username, character offset, and length so the server does not re-parse on every read. On publish,
              the server batch-resolves usernames to user IDs via a Redis hash, checks mention permissions
              (everyone / followers only / nobody), and consults the block list before inserting rows. Invalid
              or blocked mentions are stored as plain text with no notification. Rate limits (20 mentions per
              post, 50 per hour per author) run in Redis sliding windows before any insert.
            </p>
          </section>
          <section>
            <h3>Edit-After-Publish Mention Diffing</h3>
            <p>
              Users edit captions after posting; mentions must diff cleanly without duplicate notifications.
              Compare parsed mention sets on PATCH, notify only newly added users, and mark removed mentions
              inactive without deleting post text.
            </p>
            <CodeBlock language="text" code={editMentionDiffCode} />
          </section>
          <section>
            <h3>Mention Spam Rate Limits</h3>
            <p>
              Mention spam often bypasses post-level filters by editing or tagging strangers at scale.
              Layer per-author, per-target, and per-minute burst limits in Redis before insert and before notify.
            </p>
            <CodeBlock language="text" code={mentionSpamLimitsCode} />
          </section>
          <section>
            <h3>Autocomplete</h3>
            <p>
              At 50K autocomplete queries per second, a database <code>LIKE</code> prefix scan will not survive —
              the typeahead path needs sub-50ms latency. A two-tier strategy keeps UX snappy: the client caches the
              user&apos;s following list for instant suggestions among people they already know, and the server
              handles everyone else via a Redis sorted set with lexicographic range queries (
              <code>ZRANGEBYLEX usernames &quot;[al&quot; &quot;[al\xff&quot; LIMIT 0 5</code>). Results are
              re-ranked by follow relationship, mutual friends, popularity, and recency. The full username trie
              occupies roughly 20 GB in Redis for 1B accounts.
            </p>
          </section>
          <section>
            <h3>Photo/Video Tagging</h3>
            <p>
              Photo tags differ from text @mentions: each tag stores normalized (x, y) coordinates in the
              0–1 range so positions stay correct across thumbnail and full-resolution renders. Tags live in
              a JSONB column or a dedicated <code>media_tags</code> table with an index on
              <code>tagged_user_id</code> to power &quot;photos of me&quot; queries. The same notification and
              privacy pipeline applies, but the UX copy reads &quot;Alice tagged you in a photo&quot; rather than
              a text mention.
            </p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              Once mention rows are committed, the publish path publishes a single event keyed by
              <code>mentioned_user_id</code> so all downstream consumers — push notifications, the mentions
              inbox feed, and analytics — process in parallel without blocking the author.
            </p>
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
          <p>Show create-post with mentions and get-mentions-feed endpoints.</p>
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
            <h3>Edit-After-Publish &amp; Spam Limits</h3>
            <p>
              On caption edit, diff mention sets and notify only net-new users; cap edits at 5/post/hour.
              Enforce 20 mentions/post, 50/hour, and 200/day per author via Redis sliding windows before insert.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Parse @mentions at write time with a tokenizer, not… (5 min)</li>
                  <li>Validate usernames against a user directory before… (6 min)</li>
                  <li>Build autocomplete with Redis sorted sets for prefix… (5 min)</li>
                  <li>Fire notifications asynchronously via Kafka (5 min)</li>
                  <li>Group notifications for the same (user, post) pair in… (4 min)</li>
                </ul>
              </li>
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
          <p>Sync vs async notification, prefix trie for username autocomplete, and spam mention limits.</p>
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
