import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Total users", calculation: "Given", value: "1B" },
  { metric: "Avg followers per user", calculation: "Given (power-law: most users < 500, celebrities skew avg)", value: "200" },
  { metric: "Total follow edges", calculation: "1B users x 200 avg followers", value: "200B" },
  { metric: "Follow events / day", calculation: "Given (~0.2 follows/user/day)", value: "200M" },
  { metric: "Follow events / sec", calculation: "200M/day ÷ 86400 ≈ 2.3K (peak 50K = 20x)", value: "~2.3K (peak 50K)" },
  { metric: "Follow check queries / sec", calculation: "Given (is-following on every profile/timeline render)", value: "500K" },
  { metric: "Edge record size", calculation: "follower_id (8B) + followee_id (8B) + timestamp (8B)", value: "24 bytes" },
  { metric: "Edge storage", calculation: "200B edges x 24 bytes", value: "~4.8 TB" },
  { metric: "Celebrity fan-out writes/post", calculation: "100M followers x 64B feed entry", value: "~6.4 GB per celebrity post (fan-out-on-read above 100K threshold)" },
];

const followExample = `POST /api/v1/users/{target_uid}/follow
Authorization: Bearer <token>
Idempotency-Key: follow-{actor}-{target}-{timestamp}

Response: 201 Created
{ "following": true, "followee_id": "uuid", "created_at": "2026-03-14T10:00:00Z" }

Errors:
  400 Bad Request: cannot follow yourself
  401 Unauthorized: invalid or missing token
  403 Forbidden: blocked by target user or rate limited
  404 Not Found: target user does not exist
  409 Conflict: already following (idempotent: returns 200 with same body)
  429 Too Many Requests: follow rate limit exceeded (>100 follows/hour)

DELETE /api/v1/users/{target_uid}/follow
Response: 200 OK { "following": false }

GET /api/v1/users/{uid}/followers?cursor={last_id}&limit=50
Response: 200 OK
{ "followers": [{ "id", "name", "avatar" }], "total": 15234, "next_cursor": "..." }

GET /api/v1/users/{uid}/is-following/{target_uid}
Response: 200 OK { "following": true }`;

const followingSchema = `CREATE TABLE following (
    user_id    UUID,
    follows    UUID,
    created_at TIMESTAMP,
    PRIMARY KEY (user_id, created_at, follows)
) WITH CLUSTERING ORDER BY (created_at DESC);

CREATE TABLE followers (
    user_id    UUID,
    bucket     INT,
    follower   UUID,
    created_at TIMESTAMP,
    PRIMARY KEY ((user_id, bucket), created_at, follower)
) WITH CLUSTERING ORDER BY (created_at DESC);

CREATE TABLE is_following (
    follower_id UUID,
    followee_id UUID,
    PRIMARY KEY (follower_id, followee_id)
);`;

const kafkaEventDesign = `topic: follow-events
partitions: 64
partition_key: followee_id # groups fan-out work per target user
retention: 7 days
replication_factor: 3
min_insync_replicas: 2

producer: Follow Service after Cassandra BATCH + Redis cache update
event: { event_id, event: "follow | unfollow", actor_id, target_id, timestamp }

consumer_groups:
  feed-fanout: "LPUSH new posts to follower feeds (skipped if target > 100K followers)"
  notification: "push alerts for Alice followed you"
  suggestion-indexer: "update mutual-friend graphs incrementally"
  analytics: "stream follow and unfollow trends to ClickHouse"

execution_paths:
  sync: "validate, execute Cassandra dual write, update Redis, publish event, and return 201 Created (< 100ms p99)"
  async: "feed fan-out and notifications tolerate up to 5 seconds of lag"
  dlq: "follow-events-dlq, alerting when feed-fanout lag exceeds 30 seconds"`;

export const content: ProblemContent = {
  slug: "52-follower-following-system",
  quickCard: {
    kind: "hld",
    archetype: "A directed follow graph taking 500K is-following checks a second, where a key-lookup table and a 100K follower fan-out cutoff keep celebrities from breaking it.",
    decisions: [
      { choice: "Cassandra tables for following, followers and `is_following`", why: "Each list scans one partition, and `is_following` gives an O(1) key lookup for the check that runs on every render." },
      { choice: "Cassandra BATCH first, then Redis, then Kafka", why: "Cassandra is the durable truth, so lost Redis state is repairable, and `follow-events` drive fan-out and notifications async." },
      { choice: "Bucket celebrity followers into 100 sub-partitions", why: "`hash(follower_id) % 100` splits 100M edges into 1M-row partitions, and counts use Redis INCR rather than `COUNT(*)`." },
      { choice: "Fan-out-on-read above 100K followers", why: "Pushing one celebrity post to 100M inboxes means 100M Redis writes and about 6.4 GB, so those posts are pulled at timeline load." },
      { choice: "Idempotency key and block check before every follow", why: "`SET NX EX 86400` returns the cached response on retries, and a blocked actor gets a 403 before anything is written." },
    ],
    numbers: [
      { label: "is-following checks per second", value: "500K" },
      { label: "follow events per second", value: "~2.3K (peak 50K)" },
      { label: "edge storage at 24 bytes each", value: "~4.8 TB" },
      { label: "is-following p99 target", value: "< 2ms" },
    ],
    failures: [
      { what: "A celebrity follow hot-spots one partition", fix: "Verify bucket distribution, rate limit follows to that account, and switch that user to fan-out-on-read." },
      { what: "A follower badge shows 0 for an active user", fix: "Check Redis INCR and DECR logs, run Spark reconciliation, and find the root cause before any overwrite from edge scans." },
      { what: "Redis goes down during a follow", fix: "The Cassandra BATCH is already durable, checks fall back to `is_following` at about 3ms, and workers rebuild the cache." },
    ],
    followUps: [
      "How would you detect and throttle follow bot farms?",
      "How do you show mutual followers on a profile with 100M followers?",
      "Feed fan-out lags behind `follow-events`. What alerts and what protects notifications?",
    ],
  },
  category: "social",
  difficulty: "medium",
  companies: ["Meta", "Twitter", "LinkedIn", "Pinterest"],
  relatedConcepts: ["06-sql-vs-nosql", "09-sharding-and-partitioning", "12-caching-patterns-and-invalidation", "31-system-design-interview-patterns"],
  seniorDepth: {
    slug: "52-follower-following-system",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Draw the dual-table Cassandra model (following and followers). Explain the is-following hot path, celebrity bucket sharding, and fan-out threshold (100K). Show the follow write sequence with idempotency.",
      arch50: "Detail count reconciliation, block list enforcement, Kafka fan-out lag SLOs, and Redis failure fallback to Cassandra. Quantify celebrity fan-out cost (100M x 64B).",
      arch75: "Staff: analyze the TAO pattern vs native graph databases for multi-hop queries, follow spam bot detection, and cross-region follow consistency."
    },
    preamble: {
      prompt: "Design a follower/following system like Twitter. Users can follow and unfollow accounts, view paginated follower and following lists, inspect counter badges on profiles, and receive follow suggestions while handling celebrity accounts with 100M+ followers.",
      clarifyingQuestions: [
        {
          question: "Is the relationship graph directed or bidirectional?",
          why: "Follow relationships are strictly directed (A follows B does not imply B follows A), which dictates storage modeling and recommendation traversals."
        },
        {
          question: "What is the fan-out strategy for feed delivery?",
          why: "Balancing fan-out-on-write vs fan-out-on-read determines whether the follow graph resides on the critical write path for posts."
        },
        {
          question: "How fresh must follower counts appear?",
          why: "Eventual consistency with seconds of lag is acceptable for aggregate counters, whereas follow state must be immediately visible to the acting user."
        },
        {
          question: "Do we need to evaluate multi-hop queries in real time?",
          why: "Single-hop checks are O(1) via partition lookups, whereas two-hop friend-of-friend queries require offline precomputation."
        }
      ],
      inScope: [
        "Follow and unfollow actions with block list enforcement",
        "Cursor-paginated follower and following lists",
        "Follower and following aggregate counts",
        "High-throughput is-following verification at 500K QPS",
        "Celebrity scaling patterns for accounts with 100M+ followers",
        "Social follow suggestions based on mutual connections"
      ],
      outOfScope: [
        "Graph storage internals and offline 2-hop batch",
        "Full news feed delivery engine",
        "Direct messaging infrastructure",
        "Account verification and badge management"
      ],
      assumptions: [
        "1B registered users, 200 average followers per user, and 200M follow mutations daily.",
        "Follow and unfollow p99 latency under 100 ms.",
        "Celebrity threshold set at 100K followers, switching post delivery to fan-out-on-read."
      ]
    },
    probes: [
      {
        question: "Why maintain dual Cassandra tables instead of a single adjacency list?",
        answer: "Follow graph queries are asymmetric: 'who does Alice follow?' scans the following:(alice) partition, whereas 'who follows Bob?' scans the followers:(bob) partition. A single edge table requires a secondary index or full cluster scan for reverse lookups, degrading to O(n) at scale. Dual denormalized tables ensure both directions are O(log n) within their local partition at the cost of a 2x write amplification, which is easily absorbed at 2.3K writes per second.",
        level: "senior"
      },
      {
        question: "How do you handle a celebrity account with 100M followers?",
        answer: "Bucket followers across 100 sub-partitions: PRIMARY KEY ((user_id, bucket), follower_id) where bucket = hash(follower_id) % 100. Never cache the complete follower list in Redis because 100M IDs consume over 6 GB of memory. Increment counts using Redis INCR rather than running COUNT(*). Post delivery switches to fan-out-on-read, because writing to 100M inboxes on every post would generate 100M Redis operations and consume ~6.4 GB per post. Follower lists paginate from Cassandra using cursor tokens.",
        level: "senior"
      },
      {
        question: "500K is-following checks/sec: how do you serve that?",
        answer: "A dedicated is_following(follower_id, followee_id) table provides an O(1) partition lookup, fronted by a Redis cache key with a 24-hour TTL: is_following:{a}:{b}. Misses write a negative cache token '0' with a 5-minute TTL to prevent cache stampedes. Mutual friend lookups pipeline MGET queries across 50 keys in a single network round trip, maintaining sub-2ms p99 latency across a 20-shard Redis cluster.",
        level: "senior"
      },
      {
        question: "What happens when Redis fails during a follow mutation?",
        answer: "The Cassandra BATCH serves as the authoritative source of truth, guaranteeing the follow edge is durable. Asynchronous reconciliation workers read the is_following table to repopulate Redis. During outages, is-following checks fall back to Cassandra with ~3ms latency. Counters never blindly overwrite from database scans without reconciliation to prevent masking atomic INCR bugs.",
        level: "staff"
      },
      {
        question: "Graph DB (Neo4j) vs TAO pattern: when does each win?",
        answer: "Native graph databases like Neo4j win for multi-hop graph walks (such as 2-hop to 3-hop friend recommendations and shortest paths) but become hard to shard and to scale for writes at this size, because writes funnel through a few leaders and multi-hop traversals cross shards. The TAO pattern (Cassandra paired with Redis) handles single-hop lookups across 200B+ edges at massive write throughput. Production systems adopt a hybrid model: TAO for online 1-hop checks and offline Spark batch jobs for daily 2-hop suggestion generation.",
        level: "staff"
      }
    ],
    evolution: [
      {
        phase: "Phase 1: Minimum Viable Product with single PostgreSQL",
        description: "Single relational followers table with composite indexes, backed by Redis for is-following checks and synchronous fan-out-on-write.",
        components: [
          "PostgreSQL",
          "Redis",
          "Synchronous fan-out"
        ],
        trigger: "Celebrity fan-out volume exhausts database connection pools and Redis memory"
      },
      {
        phase: "Phase 2: Cassandra dual tables with hybrid fan-out",
        description: "Dual Cassandra tables, bucketed celebrity partitions, asynchronous Kafka follow events, and fan-out-on-read for accounts exceeding 100K followers.",
        components: [
          "Cassandra",
          "Redis atomic counters",
          "Kafka follow-events",
          "Hybrid fan-out engine"
        ],
        trigger: "Scaling past 500M users and requiring counter drift reconciliation"
      },
      {
        phase: "Phase 3: TAO architecture at billion scale",
        description: "Dedicated is-following microservice, geo-replicated Cassandra storage, offline graph machine learning for recommendations, and bot detection pipelines.",
        components: [
          "Multi-region Cassandra",
          "Spark reconciliation",
          "Graph ML",
          "Bot detection"
        ],
        trigger: "Cross-region follow latency exceeding 100 ms and coordinated follow bot spam"
      }
    ],
    operational: {
      slos: [
        {
          metric: "Follow/unfollow p99 latency",
          target: "< 100ms",
          rationale: "User-facing write: must feel instant to actor"
        },
        {
          metric: "Is-following p99",
          target: "< 2ms",
          rationale: "Called on every profile and timeline render at 500K QPS"
        },
        {
          metric: "Count drift after reconciliation",
          target: "< 1%",
          rationale: "Eventual consistency acceptable but bounded"
        }
      ],
      incidents: [
        {
          scenario: "Celebrity follow causes hot partition timeout",
          detection: "Cassandra write timeout rate spikes for single user_id partition",
          mitigation: "Verify bucket distribution, rate-limit follows to the celebrity, and enable fan-out-on-read for that user"
        },
        {
          scenario: "Follower count shows 0 for active user",
          detection: "User reports vs reconciliation job drift > 1%",
          mitigation: "Check Redis INCR/DECR logs, run reconciliation, and find the root cause before any blind overwrite"
        }
      ],
      costDrivers: [
        "Cassandra storage: 200B edges x 24B = 4.8 TB",
        "Redis: is-following cache ~50GB at 95% hit rate",
        "Kafka follow-events: 200M/day x 200B = 40 GB/day"
      ],
      multiRegion: "Follow edges stored in home region of followee. Cross-region follow adds ~50ms. Celebrity reads use local read replica. Counts are eventually consistent across regions (CRDT or periodic sync)."
    }
  },
  title: "Design a Follower/Following System",
  order: 52,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Scope the follower/following product: follow and unfollow actions, paginated lists, and denormalized counts. For the underlying storage engine, see the <Link prefetch={false} href="/system-design/problems/51-social-graph-store" className="content-internal-link">Social Graph Store</Link>.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: distinguish this design from the <Link prefetch={false} href="/system-design/problems/51-social-graph-store" className="content-internal-link">Social Graph Store</Link>, which handles distributed adjacency lists, because here you are designing the user-facing product API.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel mb-4">
            <p className="text-sm">
              Variant of the <Link prefetch={false} href="/system-design/problems/51-social-graph-store" className="content-internal-link">Social Graph Store</Link>: focus on follow and unfollow APIs, is-following lookups at 500K QPS, and celebrity fan-out-on-read mechanics.
            </p>
          </div>
          <ul>
            <li><strong>Follow and Unfollow</strong>: Create or remove directed social connections between users.</li>
            <li><strong>Follower List</strong>: Paginated collection of users following an account, sorted by follow recency.</li>
            <li><strong>Following List</strong>: Paginated collection of accounts that a given user follows.</li>
            <li><strong>Counter Badges</strong>: Maintain accurate follower and following totals on user profiles.</li>
            <li><strong>Follow Suggestions</strong>: Generate &quot;People you may know&quot; recommendations via mutual connections.</li>
            <li><strong>Status Check</strong>: Ultra-low latency &quot;Does User A follow User B?&quot; verification.</li>
            <li><strong>Feed Fan-Out Integration</strong>: Route newly published posts to eligible follower inboxes.</li>
            <li><strong>Activity Notifications</strong>: Dispatch push alerts when a user gains a new follower.</li>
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
          <p>Follow mutations must complete in under 100 ms, while follower lists must paginate efficiently under heavy read-to-write traffic ratios.</p>
          <ul>
            <li><strong>Low Latency</strong>: Process follow and unfollow actions in under 100 ms p99.</li>
            <li><strong>Scale</strong>: Accommodate celebrity accounts with over 100M followers without partition failure.</li>
            <li><strong>Read-Your-Writes Consistency</strong>: Follow actions must immediately reflect to the initiating actor.</li>
            <li><strong>Bounded Eventual Consistency</strong>: Displayed follower counts can lag underlying edges by a few seconds.</li>
            <li><strong>High Availability</strong>: Deliver 99.99% service availability.</li>
            <li><strong>Hot Spot Resilience</strong>: Absorb sudden spikes of 100K follows per second on trending profiles.</li>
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
          <p>Registered users, average follow relationships, and celebrity fan-out limits determine storage footprint and memory sizing.</p>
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
            The system persists follow relationships in dual Cassandra tables, maintains aggregate counts asynchronously, and serves paginated follower and following lists from cache.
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
            <h3>Write Path: Follow Action</h3>
            <p>Walk through the complete follow and unfollow pipeline and how counter values remain consistent under concurrent mutations.</p>
            <p>When Alice follows Bob, the system validates permissions (ensuring Alice is not blocked, is not following herself, and does not hold an existing edge), writes an atomic Cassandra BATCH across both tables, updates Redis sorted sets and counters, and publishes an event to Kafka. The entire write path executes in under 100 ms p99.</p>
            <FlowList items={[
              { title: "Check block list.", children: <>Run <code>GET block:{"{alice}"}:{"{bob}"}</code>, returning 403 if blocked.</> },
              { title: "Enforce idempotency.", children: <>Run <code>SET follow:idem:{"{key}"} NX EX 86400</code>, returning the cached response if the key exists.</> },
              { title: "Write the Cassandra BATCH.", children: <>Run <code>INSERT INTO following (alice, now, bob)</code>, <code>INSERT INTO followers (bob, bucket(alice), alice, now)</code>, and <code>INSERT INTO is_following (alice, bob)</code>.</> },
              { title: "Update Redis.", children: <>Pipeline <code>ZADD following:{"{alice}"}</code> and <code>ZADD followers:{"{bob}"}</code> if &lt; 100K, then <code>INCR follower_count:{"{bob}"}</code> and <code>INCR following_count:{"{alice}"}</code>.</> },
              { title: "Publish to Kafka.", children: <><code>{"{ event: \"follow\", actor, target, ts }"}</code></> },
              { title: "Return 201 Created.", children: <>The follow is complete.</> },
            ]} />
          </section>
          <section>
            <h3>Event Bus (Kafka)</h3>
            <p>
              Follow writes return quickly after persisting to Cassandra and Redis. The Kafka <code>follow-events</code> topic drives asynchronous feed fan-out, push notifications, and suggestion index updates without adding latency to the client response.
            </p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
          </section>
          <section>
            <h3>Is-Following Lookup: 500K QPS Hot Path</h3>
            <p>Every profile visit, timeline load, and direct messaging authorization check evaluates follow status. The lookup follows a three-tier hierarchy:</p>
            <ol>
              <li><strong>Redis Cache</strong>: Key <code>is_following:{'{a}'}:{'{b}'}</code> returns in 1 ms with a 95% hit rate.</li>
              <li><strong>Cassandra Table</strong>: Performs an O(1) primary key lookup in approximately 5 ms on cache misses.</li>
              <li><strong>Negative Caching</strong>: Writes <code>is_following:{'{a}'}:{'{b}'} = &quot;0&quot;</code> with a 5-minute TTL to shield the database from repeated missing lookups.</li>
            </ol>
            <p>Pipelined batch queries check 50 candidate connections in a single Redis MGET round trip when rendering mutual connections.</p>
          </section>
          <section>
            <h3>Celebrity Hot Partition: 100M Followers</h3>
            <p>Celebrity accounts apply compound partition keys: <code>PRIMARY KEY ((user_id, bucket), follower_id)</code> using <code>bucket = hash(follower_id) % 100</code>. This distributes 100M follower edges across 100 partitions of 1M rows each, ensuring stable compaction and read performance. Total counts update via atomic Redis INCR and DECR commands rather than executing expensive <code>SELECT COUNT(*)</code> queries.</p>
            <p><strong>Fan-out threshold</strong>: Accounts with over 100K followers switch dynamically to fan-out-on-read. Delivering a post to 100M inboxes via fan-out-on-write would require 100M Redis operations and ~6.4 GB of memory, which is operationally unsustainable. This hybrid architecture matches modern social network standards.</p>
          </section>
          <section>
            <h3>Unfollow, Block, and Consistency</h3>
            <p><strong>Unfollow</strong>: Deletes rows from both tables, removes members from Redis sorted sets, and decrements counters atomically.</p>
            <p><strong>Block</strong>: Inserts into the blocks table, deletes existing follow relationships, and purges entries from both follower caches. The block check executes before every follow mutation.</p>
            <p><strong>Count Reconciliation</strong>: A scheduled Spark job aggregates edges per user, compares totals against Redis counters, and generates alerts if drift exceeds 1%. Remediation applies through administrative tooling rather than automatic overwrites to prevent masking counter bugs.</p>
          </section>
          <section>
            <h3>Follow Suggestions: Friends-of-Friends</h3>
            <p>Mutual connections calculate by gathering the following lists of users Alice follows, aggregating overlapping targets, ranking by shared frequency, and filtering out accounts already followed or blocked. An offline Spark job runs daily to populate the top 50 suggestions in Redis under <code>suggestions:{'{uid}'}</code>.</p>
            <p>For celebrity profiles, the system intersects the viewing user&apos;s following list (~500 accounts) against the celebrity&apos;s followers using pipelined checks rather than materializing the full 100M-member set.</p>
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
            <h3>Follower and Following Endpoints</h3>
            <p>The API provides endpoints for follow and unfollow actions, cursor-paginated list queries, and fast relationship checks.</p>
            <CodeBlock language="http" code={followExample} />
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
            <h3>Cassandra: Source of Truth</h3>
            <CodeBlock language="sql" code={followingSchema} />
            <p>Cassandra provides horizontal write scalability across 200M daily events, bucketed partitioning for celebrity accounts, Last-Writer-Wins conflict resolution, and tunable consistency levels. For sharding foundations, review <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link>.</p>
          </section>
          <section>
            <h3>Redis: Cache Layer</h3>
            <ContentTable
              headers={["Key", "Value and policy"]}
              rows={[
                { key: "following:{uid}", value: "Sorted Set (score=timestamp)" },
                { key: "followers:{uid}", value: "Sorted Set (non-celebrity, < 100K)" },
                { key: "is_following:{a}:{b}", value: "\"1\" (TTL: 24h)" },
                { key: "follower_count:{uid}", value: "Integer" },
                { key: "following_count:{uid}", value: "Integer" },
                { key: "suggestions:{uid}", value: "List (pre-computed, TTL: 24h)" },
              ]}
            />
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
            { concern: "Dual table write failure", solution: "Cassandra BATCH provides atomic partition writes with retry logic and idempotency deduplication." },
            { concern: "Count drift", solution: "Hourly Spark reconciliation compares edge counts against Redis and alerts if discrepancy exceeds 1%." },
            { concern: "Celebrity hot partition", solution: "100-way bucket sharding paired with fan-out-on-read above 100K followers." },
            { concern: "Follow spam and bot farms", solution: "Rate limit to 100 follows per hour with CAPTCHA challenges and graph cluster anomaly detection." },
            { concern: "Redis failure", solution: "Fall back to Cassandra is_following table queries with asynchronous cache reconstruction." },
            { concern: "Kafka follow event lag", solution: "Feed fan-out runs asynchronously with separate high-priority topics for critical notifications." },
            { concern: "Follow and unfollow race condition", solution: "Apply Last-Writer-Wins timestamp semantics so unfollow actions always supersede concurrent retries." },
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
            <h3>Mutual Friends Computation</h3>
            <p>For standard users, Redis ZINTERSTORE intersects follower sets with under 10K members. For celebrity profiles, the system intersects the viewer&apos;s following list (~500 accounts) using pipelined lookups against <code>is_following:{'\u007b'}friend{'\u007d'}:celebrity</code>.</p>
          </section>
          <section>
            <h3>Feed Fan-Out Integration</h3>
            <p>Standard users with under 10K followers utilize fan-out-on-write (pushing posts to follower inboxes), whereas celebrities with over 100K followers use fan-out-on-read (pulling posts at timeline load time). Review <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns</Link> for cache-aside nuances.</p>
          </section>

          <section>
            <h3>Related Problems</h3>
            <p>
              The <Link prefetch={false} href="/system-design/problems/51-social-graph-store" className="content-internal-link">Social Graph Store</Link> details the storage and traversal layer beneath this API, including dual adjacency tables, TAO cache architecture, and offline two-hop Spark jobs. In interviews, present the graph storage design if asked about low-level storage engines, or use this article when the prompt focuses on follow user experience and feed fan-out delivery.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute pacing strategy</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on the dual-table model and celebrity fan-out thresholds before diving into recommendation algorithms.</p>
                <ul className="minute-cut-list">
                  <li>Draw the dual-table Cassandra model (following and followers) and explain the is-following hot path (5 min)</li>
                  <li>Explain celebrity bucket sharding when a single follower list exceeds partition boundaries (6 min)</li>
                  <li>Walk through the follow write sequence with idempotency keys and fan-out thresholds (~100K followers) (5 min)</li>
                  <li>Contrast push vs pull feed fan-out for standard users vs celebrities (5 min)</li>
                  <li>Staff depth: account blocking, rate limits, and eventual consistency on follower counts (4 min)</li>
                </ul>
              </li>
              <li>Store edges as (follower_id, followee_id) pairs in Cassandra with indexes on both columns, because both follow and follower queries are hot paths.</li>
              <li>Cache paginated follower and following lists in Redis sorted sets ordered by follow timestamp, invalidating cache entries on mutation.</li>
              <li>Maintain denormalized counts in a Redis hash updated atomically on follow and unfollow actions, avoiding expensive COUNT(*) database scans.</li>
              <li>Apply hybrid feed fan-out: push fan-out on write for users under 10K followers, and pull fan-out on read for celebrities above 100K.</li>
              <li>Compute mutual friends via Redis ZINTERSTORE for standard users, and for celebrity profiles intersect the viewer&apos;s following list instead.</li>
              <li>Use the TAO pattern (Cassandra paired with Redis) rather than a graph database, because a native graph cluster is hard to shard and to scale for writes at this size.</li>
              <li>Handle follow and unfollow races with Last-Writer-Wins timestamps so out-of-order packets do not leave stale follow states.</li>
              <li>Common pitfall: attempting pure write fan-out when a celebrity with 100M followers posts, because 100M inbox writes per post is structurally impossible.</li>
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
            <h3>Architecture Trade-offs</h3>
            <p>Social follower systems balance counter denormalization against on-read aggregation, and push vs pull fan-out delivery.</p>
          </section>
          <section>
            <h3>Graph DB (Neo4j) vs Cassandra + Redis (TAO Pattern)</h3>
            <p>Single-hop queries complete fastest in Redis under 1 ms. Multi-hop friend-of-friend traversals run natively in graph databases but sharding and write scaling become the limit at this size. Under high write throughput, Cassandra excels and scales past 200B+ edges. The TAO pattern remains the recommended choice for large-scale social networks.</p>
          </section>
          <section>
            <h3>Feed Fan-Out: Write vs Read</h3>
            <p>Write fan-out delivers posts instantly at O(followers) cost per post, whereas read fan-out pulls posts at feed render time at O(celebrities followed) cost per read. A threshold-based hybrid split provides the optimal balance at massive scale.</p>
          </section>
        </div>
      ),
    },
  ],
};
