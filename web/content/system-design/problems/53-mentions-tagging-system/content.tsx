import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Posts with mentions / day", calculation: "Given", value: "200M" },
  { metric: "Avg mentions per post", calculation: "Given", value: "2" },
  { metric: "Total mention events / day", calculation: "200M x 2", value: "400M" },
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
Response: 201 Created { "post_id": "p-uuid" }`;

const autocompleteExample = `GET /api/v1/users/autocomplete?prefix=al&limit=5
Response: 200 OK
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

const kafkaEventDesign = `topic: mentions
partitions: 64
partition_key: mentioned_user_id # routes notifications to correct shard
retention: 7 days
replication_factor: 3
min_insync_replicas: 2

producer: Mention Service after validation + permission check
event: { event_id, post_id, author_id, mentioned_user_ids[], content_type, timestamp }

consumer_groups:
  notification: "push and email dispatch to each mentioned user"
  mention-feed: "compile the tagged in feed index per user"
  analytics: "stream mention volume metrics to ClickHouse"

execution_paths:
  sync: "POST content -> store post -> validate mentions -> publish -> 201 Created"
  async: "notifications and feed indexes proceed without blocking post creation"
  dlq: "mentions-dlq, alerting when notification consumer lag exceeds 30 seconds"`;

export const content: ProblemContent = {
  slug: "53-mentions-tagging-system",
  quickCard: {
    kind: "hld",
    archetype: "Parse mentions once at publish, write a reverse index, and let Kafka consumers send notifications so the author never waits. Typeahead is a separate Redis prefix index.",
    decisions: [
      { choice: "Separate mentions table keyed by `user_id` and offset", why: "Post text stays untouched, so handle renames do not break old links and removing a tag does not corrupt the caption." },
      { choice: "Batch-resolve handles through a Redis hash at publish", why: "Invalid or blocked mentions are stored as plain text with no notification, so a bad handle never fails the post." },
      { choice: "Redis sorted set with `ZRANGEBYLEX` for autocomplete", why: "A database LIKE scan cannot survive this rate. Elasticsearch is only the typo-tolerant fallback." },
      { choice: "One Kafka event keyed by `mentioned_user_id`", why: "Push, the inbox feed and analytics consume it in parallel while publish returns right after the index write." },
      { choice: "Diff the mention sets when a post is edited", why: "Only net-new users are notified and removals stay silent. A unique key on `(content_id, mentioned_user)` blocks duplicates." },
    ],
    numbers: [
      { label: "mention events per day", value: "400M" },
      { label: "autocomplete queries per second", value: "50K" },
      { label: "autocomplete latency target", value: "< 50 ms" },
      { label: "publish p99 including mention parse", value: "< 200ms" },
    ],
    failures: [
      { what: "A celebrity receives thousands of mentions in a minute", fix: "Switch to digest mode above 100 mentions per minute, batch the copy, and cap pushes per source thread." },
      { what: "A Kafka replay sends duplicate push alerts", fix: "Take an idempotency lock keyed by `(mentioned_user, content_id)` and collapse repeats inside the 5-minute buffer." },
      { what: "A scraper enumerates usernames through autocomplete", fix: "Return 429 past 100 prefix queries per minute and require an authenticated session token for typeahead." },
    ],
    followUps: [
      "How do you handle @everyone in a huge channel without writing one mention row per member?",
      "A user edits a caption to add one handle and drop another. Who gets notified and why?",
      "How do photo tags differ from text mentions in storage and recipient control?",
    ],
  },
  category: "social",
  difficulty: "medium",
  companies: ["Meta", "Twitter", "Slack", "LinkedIn"],
  relatedConcepts: ["10-indexing-and-query-optimization", "17-message-queues-fundamentals", "12-caching-patterns-and-invalidation", "31-system-design-interview-patterns"],
  seniorDepth: {
    slug: "53-mentions-tagging-system",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Parse @mentions on publish, write reverse index, and dispatch asynchronous notifications via Kafka. Quantify 400M mention events daily and 50K autocomplete QPS.",
      arch50: "Detail privacy and block list checks prior to notification, photo coordinate tagging, Redis autocomplete trie implementation, and idempotent deduplication.",
      arch75: "Staff: celebrity mention storms, mention spam detection, and cross-content-type indexing across posts, comments, and ephemeral stories."
    },
    preamble: {
      prompt: "Design a mentions and tagging system like Instagram or Twitter. Users can @mention others in posts and comments, tag people in media at specific coordinates, receive autocomplete suggestions, and get real-time notifications.",
      clarifyingQuestions: [
        {
          question: "Text mentions only, or photo coordinate tags too?",
          why: "Photo tags require normalized (x,y) coordinate storage and different notification copy than inline text @mentions."
        },
        {
          question: "Must blocked users be prevented from mentioning?",
          why: "Privacy checks must run before database insertion and before notification event fan-out."
        },
        {
          question: "What is the autocomplete latency target?",
          why: "50K QPS at sub-50ms latency requires an in-memory prefix trie in Redis rather than database LIKE queries."
        },
        {
          question: "Are notifications synchronous or asynchronous?",
          why: "Post publication must return immediately, so mention notifications must process via asynchronous Kafka consumers."
        }
      ],
      inScope: [
        "@mention parsing and token indexing",
        "Reverse index for mentions inbox",
        "Asynchronous notification triggering via Kafka",
        "Privacy and block list enforcement",
        "Username prefix autocomplete",
        "Photo coordinate tagging"
      ],
      outOfScope: [
        "Full ML ranking model training pipeline",
        "Direct messaging and chat channels",
        "Ad insertion and monetization"
      ],
      assumptions: [
        "400M mention events daily (~4.6K/sec) with 50K autocomplete QPS.",
        "Post publication p99 latency under 200 ms, with asynchronous notifications delivered within 30 seconds.",
        "Username prefix lookups resolve in under 50 ms via a Redis trie."
      ]
    },
    probes: [
      {
        question: "How do you parse @mentions from post text?",
        answer: "Tokenize via regular expression during publish: /@([a-zA-Z0-9_]{1,30})/g. Resolve each handle to a user ID via a Redis username-to-id hash in O(1) time. Invalid or non-existent usernames are silently ignored. Mention records persist indexed by (mentioned_user, created_at DESC) with a UNIQUE(content_id, mentioned_user) constraint to prevent duplicate rows. Parsing runs synchronously on publish, while notifications dispatch asynchronously via Kafka.",
        level: "senior"
      },
      {
        question: "How does the reverse index power the mentions inbox?",
        answer: "The mentions table indexes (mentioned_user, created_at, content_id, mentioned_by), enabling GET /mentions to paginate 20 entries per page via index seek. At 400M events daily, tables shard by mentioned_user % 64. Unread badges update via atomic Redis INCR commands on mention_count:{user_id}.",
        level: "senior"
      },
      {
        question: "50K autocomplete QPS at under 50ms: how do we achieve this?",
        answer: "A Redis sorted set keyed by username prefix executes ZRANGEBYLEX usernames [al [am LIMIT 10 in sub-5ms time. The prefix trie warms on account creation and handle changes. Elasticsearch n-grams provide fuzzy fallback for typos, backed by a rate limit of 100 requests per minute per user to prevent directory scraping.",
        level: "senior"
      },
      {
        question: "What privacy checks run before notifying?",
        answer: "Before insertion: verify if mentioned_user has blocked mentioned_by, or if the author account is private and the target is not an approved follower. Before notification: recheck block status. For photo tags: the tagged user can delete the association (marking status='removed'). If privacy checks fail, the mention is stored as inert text with notification delivery suppressed.",
        level: "senior"
      },
      {
        question: "Celebrity gets 10K mentions in a minute: what breaks?",
        answer: "Notification worker queues experience heavy lag and third-party push gateways trigger rate limits. Mitigations include batching notifications ('Alice and 49 others mentioned you'), enabling digest mode for viral accounts, and capping pushes to 1 per 5 minutes per source thread.",
        level: "staff"
      },
      {
        question: "How do photo coordinate tags differ from text mentions?",
        answer: "Photo tags record (tag_x, tag_y) as normalized floats between 0 and 1, ensuring positions stay aligned across varying image dimensions. Notifications indicate 'Alice tagged you in a photo.' Records share the mentions schema under mention_type='photo_tag', allowing recipients to untag themselves without deleting the underlying image.",
        level: "staff"
      },
      {
        question: "What happens when a user edits a post and changes @mentions?",
        answer: "The service re-parses content on PATCH and diffs old vs new mention sets. Newly added users receive insert records and Kafka notification events, while removed users are marked inactive without triggering removal notices. A UNIQUE(content_id, mentioned_user) constraint prevents duplicate rows on re-saving, and edits are capped at 5 per post per hour.",
        level: "staff"
      }
    ],
    evolution: [
      {
        phase: "Phase 1: Synchronous parsing and notification in monolith",
        description: "Parse mentions in post handler, insert relational rows, and send push alerts inline until publication latency exceeds 200 ms.",
        components: ["Monolith post service", "MySQL mentions table", "Synchronous push"],
        trigger: "Publish p99 exceeds 500 ms during viral post bursts"
      },
      {
        phase: "Phase 2: Asynchronous notifications with Redis autocomplete",
        description: "Synchronous path executes parsing and event publishing, asynchronous workers deliver pushes, Redis trie powers autocomplete, and block lists evaluate pre-insert.",
        components: ["Kafka mention-events", "Notification consumer", "Redis autocomplete trie", "Privacy service"],
        trigger: "50K autocomplete QPS causing relational database prefix queries to timeout"
      },
      {
        phase: "Phase 3: Horizontal scale with anti-abuse detection",
        description: "Sharded mentions storage, digest notifications for celebrity accounts, and machine learning models for mention spam scoring.",
        components: ["Sharded mentions database", "Digest notifications", "Spam scorer"],
        trigger: "Coordinated mention spam attacks and celebrity notification storms"
      }
    ],
    operational: {
      slos: [
        {
          metric: "Post publish p99 (with mention parse)",
          target: "< 200ms",
          rationale: "Mention parsing resides on the critical publish path"
        },
        {
          metric: "Autocomplete p99",
          target: "< 50ms",
          rationale: "Typeahead interactive UX under 50K QPS"
        },
        {
          metric: "Notification delivery lag",
          target: "< 30s",
          rationale: "Asynchronous delivery pipeline"
        },
        {
          metric: "Mention inbox query p99",
          target: "< 100ms",
          rationale: "Reverse index read executed on every mentions tab navigation"
        }
      ],
      incidents: [
        {
          scenario: "Kafka consumer lag causing delayed mention notifications",
          detection: "Consumer lag exceeds 5 minutes and missing notification reports rise",
          mitigation: "Scale notification consumers, inspect dead-letter queues, and replay from safe checkpoints"
        },
        {
          scenario: "Username enumeration via autocomplete",
          detection: "Single client IP executing over 10K prefix queries per minute",
          mitigation: "Apply strict IP rate limits and require authenticated session tokens for typeahead calls"
        },
        {
          scenario: "Duplicate notifications on Kafka replay",
          detection: "Recipients receive repeated push alerts for identical content",
          mitigation: "Enforce idempotency locks keyed by (mentioned_user, content_id)"
        }
      ],
      costDrivers: [
        "Mentions table: 400M rows/day x 200B = 80 GB/day",
        "Push provider: scales with mention volume",
        "Redis autocomplete trie: ~1.6 GB for 50M usernames",
        "Kafka: 400M events/day"
      ],
      multiRegion: "Mentions are stored in the mentioned user's home region, while autocomplete prefix tries are replicated globally across edge clusters."
    }
  },
  title: "Design a Mentions & Tagging System",
  order: 53,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Confirm @mention parsing rules, notification delivery bounds, and mention inbox requirements. Core capabilities include text tokenization, user directory lookups, asynchronous notifications, and privacy permissions (such as controlling who can mention a user).</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: ask about edit-after-post semantics, specifically whether mentions get re-parsed on edit.</p>
          </div>
          <ul>
            <li><strong>Mention Users</strong>: Support @username syntax across posts, comments, and ephemeral stories.</li>
            <li><strong>Media Tagging</strong>: Tag users in photos and videos at normalized coordinate positions.</li>
            <li><strong>Real-Time Notifications</strong>: Dispatch push alerts to mentioned recipients within seconds.</li>
            <li><strong>Mention Inbox Feed</strong>: Maintain an aggregated &quot;Posts you are mentioned in&quot; reverse index feed.</li>
            <li><strong>Typeahead Autocomplete</strong>: Suggest valid usernames with sub-50ms latency as the user types &quot;@&quot;.</li>
            <li><strong>Mention Privacy Controls</strong>: Allow users to restrict mentions to followers or disable tagging entirely. For relationship checks, consult the <Link prefetch={false} href="/system-design/problems/52-follower-following-system" className="content-internal-link">Follower and Following System</Link>.</li>
            <li><strong>Tag Removal</strong>: Allow recipients to detach tags from their profile without modifying the original media.</li>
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
          <p>Mention detection during publication must complete without delaying client responses, and notifications must deliver within seconds.</p>
          <ul>
            <li><strong>Low Latency</strong>: Return autocomplete suggestions in under 50 ms and complete publish-time parsing in under 200 ms.</li>
            <li><strong>Notification Speed</strong>: Deliver push notifications within 5 seconds under normal operational load.</li>
            <li><strong>Scale</strong>: Ingest over 400M mention events daily across 200M published posts.</li>
            <li><strong>Parsing Accuracy</strong>: Reliably extract handles containing periods and underscores while filtering invalid delimiters.</li>
            <li><strong>Anti-Abuse Protections</strong>: Enforce rate limits on per-post and hourly mention counts to suppress mass spam.</li>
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
          <p>Posts per second and average mention density determine message queue partitioning and notification fan-out sizing.</p>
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
            Parse @mentions at publish time on the write path, resolve against a username directory, write a reverse index for notification feeds, and enqueue async delivery via Kafka. Autocomplete operates as a separate read-heavy prefix index in Redis, rather than a full scan.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: group notifications per user and post pair, because a viral thread with 50 tags should not trigger 50 separate push alerts.</p>
          </div>
          <p>
            The publish API stays synchronous only for parsing, validation, and index writes, while notifications, feed updates, and analytics fan out asynchronously through Kafka so authors get a sub-200ms response even when a post tags dozens of users.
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
          <section>
            <h3>Mention Extraction and Validation</h3>
            <p>
              The write path must be fast and idempotent: parse mentions once at publish time, validate against permissions and block lists, persist rows in a separate mentions table, and hand off side effects to asynchronous consumers.
            </p>
            <p>
              The client sends structured mention metadata alongside post text, where each entry includes the @username, character offset, and length so the server does not re-parse on every read. On publish, the server batch-resolves usernames to user IDs via a Redis hash, checks mention permissions (everyone, followers only, or nobody), and consults the block list before inserting rows. Invalid or blocked mentions are stored as plain text with no notification. Rate limits (20 mentions per post, 50 per hour per author) run in Redis sliding windows before any insert.
            </p>
          </section>
          <section>
            <h3>Edit-After-Publish Mention Diffing</h3>
            <p>
              Users frequently edit captions after publishing, requiring mention sets to diff cleanly without triggering duplicate alerts. On PATCH requests, compare parsed mention sets against stored records, notify only net-new recipients, and mark removed mentions inactive without mutating historical post body text.
            </p>
            <p>A user edits post text after publish. The original is &quot;Lunch with @alice&quot;, and the edited text is &quot;Lunch with @alice and @bob&quot;.</p>
            <FlowList items={[
              { title: "Parse the sets.", children: <>On <code>PATCH /posts/{"{id}"}</code>, parse old and new mention sets from stored offsets + a fresh regex pass.</> },
              { title: "Add mentions.", children: <><code>added = new_mentions - old_mentions</code>, then insert rows + Kafka notify.</> },
              { title: "Remove mentions.", children: <><code>removed = old_mentions - new_mentions</code>, then mark <code>status=&apos;removed&apos;</code> with no re-notify.</> },
              { title: "Skip unchanged mentions.", children: <><code>unchanged = intersection</code>.</> },
            ]} />
            <p><code>UNIQUE(content_id, mentioned_user)</code> prevents duplicate rows on re-save. Notify only on newly added mentions, never on removal. Rate limit edits to max 5 edits/post/hour to prevent mention-spam via an edit loop.</p>
          </section>
          <section>
            <h3>Mention Spam Rate Limits</h3>
            <p>
              Automated spam syndicates attempt to bypass feed filters by tagging high volumes of strangers. Defenses apply sliding window counters in Redis across author, target, and minute burst dimensions before insertion.
            </p>
            <ContentTable
              headers={["Control", "Limits and behavior"]}
              rows={[
                { control: "Per-author limits (Redis counters, sliding window)", behavior: "Max 20 mentions per post, max 50 mentions per hour per author, max 200 mentions per day per author, max 10 distinct users mentioned per minute (burst)." },
                { control: "Per-target protection", behavior: "Celebrity digest mode: >100 mentions/min -> batch notifications. Block list: mention stored but notification suppressed. New account (<7 days): cap 30 mentions/day until trust score rises." },
                { control: "Abuse signals trigger shadow suppression", behavior: ">80% mentions to non-followers. Same @target spammed from >20 accounts in 1 hour. Autocomplete enumeration: >100 prefix queries/min -> 429." },
              ]}
            />
          </section>
          <section>
            <h3>Autocomplete Architecture</h3>
            <p>
              At 50K autocomplete queries per second, a database LIKE prefix scan will not survive, so the typeahead path requires sub-50ms latency. A two-tier strategy maintains responsive user interactions: the client caches the user following list from the <Link prefetch={false} href="/system-design/problems/51-social-graph-store" className="content-internal-link">Social Graph Store</Link> for instant suggestions among familiar connections, while the server handles global lookups via a Redis sorted set with lexicographic range queries:
            </p>
            <p><code>ZRANGEBYLEX usernames &quot;[al&quot; &quot;[al\xff&quot; LIMIT 0 5</code></p>
            <p>Results re-rank based on social proximity, mutual connections, popularity, and interaction recency. The full username index occupies approximately 20 GB of memory across 1B accounts.</p>
          </section>
          <section>
            <h3>Photo and Video Tagging</h3>
            <p>
              Photo tags differ structurally from text mentions: each tag records normalized coordinates in the 0 to 1 range so positions stay correct across thumbnail and full-resolution renders. Tags persist in a dedicated table indexed by <code>tagged_user_id</code> to power &quot;photos of me&quot; queries, dispatching alerts that read &quot;Alice tagged you in a photo&quot;.
            </p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              Once mention rows commit, the publish path emits a single event keyed by <code>mentioned_user_id</code> so all downstream consumers, including push notifications, the mentions inbox feed, and analytics, process in parallel without blocking the author. For messaging architecture patterns, review <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link>.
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
            <h3>Mentions and Autocomplete Endpoints</h3>
            <p>The API provides endpoints for publishing posts with structured mention metadata, querying user autocomplete suggestions, and fetching mention feeds.</p>
            <h4>Post with Mentions</h4>
            <CodeBlock language="http" code={postWithMentionsExample} />
            <h4>Autocomplete</h4>
            <CodeBlock language="http" code={autocompleteExample} />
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
            <p>Relational tables persist content associations, character offsets, normalized media coordinates, and lifecycle statuses. Review <Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing and Query Optimization</Link> for query tuning.</p>
            <CodeBlock language="sql" code={mentionsSchema} />
          </section>
          <section>
            <h3>Redis and Kafka Architecture</h3>
            <p>Redis maintains lexicographic autocomplete sets, privacy configurations, and unread badges, while Kafka partitions event streams by mentioned user ID.</p>
            <ContentTable
              headers={["Redis key", "Value and policy"]}
              rows={[
                { key: "usernames", value: "Sorted Set (lexicographic autocomplete)" },
                { key: "mention_settings:{uid}", value: "Hash { allow_from: \"everyone\" | \"followers\" | \"nobody\" }" },
                { key: "blocked_by:{uid}", value: "SET of blocked user_ids" },
                { key: "mentions_feed:{uid}", value: "List (TTL: 5 min)" },
              ]}
            />
            <p>Kafka topic: <code>mention-events</code>, partitioned by <code>mentioned_user_id</code>.</p>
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
            { concern: "Mention spam floods", solution: "Enforce multi-tiered rate limits: max 20 per post, 50 per hour, and 200 per day per author." },
            { concern: "Deleted parent content", solution: "Cascade delete or softly mark associated mentions as inactive upon post removal." },
            { concern: "User handle renames", solution: "Store permanent user_id values and resolve current usernames dynamically at render time." },
            { concern: "Autocomplete index staleness", solution: "Update the Redis sorted set synchronously during account registration and handle change workflows." },
            { concern: "Notification duplication", solution: "Deduplicate events by (user, post) pairs within a 5-minute buffering window." },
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
            <p>Buffer mentions for the same user and post pair in a 5-minute window. An initial mention triggers an immediate individual notification, while subsequent mentions collapse into aggregated copy: &quot;Bob, Carol, and 45 others mentioned you.&quot; Buffering tracks via atomic Redis INCR counters with a 300-second TTL.</p>
          </section>
          <section>
            <h3>Broadcasting Mentions (@everyone and @channel)</h3>
            <p>For community or channel mentions, record a single group mention entity rather than creating thousands of individual rows. Enforce administrative privilege verification, and allow members to mute channel-level notifications.</p>
          </section>
          <section>
            <h3>Edit-After-Publish and Spam Controls</h3>
            <p>
              On caption edits, diff mention sets to notify only net-new users, capping post edits at 5 per hour. Sliding window counters in Redis prevent mention spam across accounts.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute pacing strategy</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Prioritize write-time parsing, reverse indexing, and asynchronous notification decoupling before addressing media tagging edge cases.</p>
                <ul className="minute-cut-list">
                  <li>Parse @mentions at write time with a tokenizer rather than at render time (5 min)</li>
                  <li>Validate usernames against user directories before persistence (6 min)</li>
                  <li>Build low-latency autocomplete with Redis sorted sets for prefix lookups (5 min)</li>
                  <li>Fire mention notifications asynchronously via Kafka (5 min)</li>
                  <li>Group notifications for identical user and post pairs in five-minute buffers (4 min)</li>
                </ul>
              </li>
              <li>Parse @mentions at write time with a tokenizer rather than render time, storing (post_id, mentioned_user_id, char_offset) in a separate mentions table.</li>
              <li>Validate usernames against a user directory before persisting, rejecting or queuing mentions for deleted or renamed accounts.</li>
              <li>Build autocomplete with Redis sorted sets for prefix lookups (&lt;2ms), falling back to Elasticsearch for fuzzy matching on typos.</li>
              <li>Fire notifications asynchronously via Kafka, never blocking the post-creation API on fan-out to all mentioned users.</li>
              <li>Group notifications for the same user and post pair in a 5-minute buffer, collapsing 50 mentions into &quot;Bob, Carol, and 48 others mentioned you.&quot;</li>
              <li>Handle @everyone and @channel as a single group-mention record with admin permission checks rather than writing N individual mention rows.</li>
              <li>Render mentions client-side by overlaying clickable links at stored offsets, so username changes do not break historical post text.</li>
              <li>Common pitfall: storing only the raw @username string inline, because renames break historical links and deduplication becomes impossible across username changes.</li>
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
            <h3>System Trade-offs</h3>
            <p>Mentions architectures balance synchronous vs asynchronous notification delivery, in-memory prefix tries against full-text search engines, and aggressive spam filters against friction.</p>
          </section>
          <section>
            <h3>Inline vs Separate Table for Mentions</h3>
            <p>A separate mentions table stores raw post text untouched and links (post_id, user_id, offset). On render, clients fetch mentions and overlay clickable anchors. Historical text remains intact across handle changes, and users who remove tags cleanly sever the association without corrupting captions.</p>
          </section>
          <section>
            <h3>Redis Sorted Set vs Elasticsearch for Autocomplete</h3>
            <p>Redis delivers ~2ms responses for exact prefix matches, consuming approximately 20 GB across 1B users. Elasticsearch requires ~20ms but supports fuzzy matching and rich scoring. The recommended production pattern pairs Redis for instant prefix hits with Elasticsearch fallback for typo tolerance.</p>
          </section>
        </div>
      ),
    },
  ],
};
