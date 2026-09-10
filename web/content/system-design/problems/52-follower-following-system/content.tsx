import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Total users", calculation: "Given", value: "1B" },
  { metric: "Avg followers per user", calculation: "Given (power-law: most users < 500, celebrities skew avg)", value: "200" },
  { metric: "Total follow edges", calculation: "1B users × 200 avg followers", value: "200B" },
  { metric: "Follow events / day", calculation: "Given (~0.2 follows/user/day)", value: "200M" },
  { metric: "Follow events / sec", calculation: "200M/day ÷ 86400 ≈ 2.3K (peak 50K = 20×)", value: "~2.3K (peak 50K)" },
  { metric: "Follow check queries / sec", calculation: "Given (is-following on every profile/timeline render)", value: "500K" },
  { metric: "Edge record size", calculation: "follower_id (8B) + followee_id (8B) + timestamp (8B)", value: "24 bytes" },
  { metric: "Edge storage", calculation: "200B edges × 24 bytes", value: "~4.8 TB" },
  { metric: "Celebrity fan-out writes/post", calculation: "100M followers × 64B feed entry", value: "~6.4 GB per celebrity post (fan-out-on-read above 100K threshold)" },
];

const followExample = `POST /api/v1/users/{target_uid}/follow
Authorization: Bearer <token>
Idempotency-Key: follow-{actor}-{target}-{timestamp}

Response: 201 Created
{ "following": true, "followee_id": "uuid", "created_at": "2026-03-14T10:00:00Z" }

Errors:
  400 Bad Request     — cannot follow yourself
  401 Unauthorized    — invalid/missing token
  403 Forbidden       — blocked by target user or rate limited
  404 Not Found       — target user does not exist
  409 Conflict        — already following (idempotent: returns 200 with same body)
  429 Too Many Requests — follow spam (>100 follows/hour)

DELETE /api/v1/users/{target_uid}/follow
Response: 200 OK { "following": false }

GET /api/v1/users/{uid}/followers?cursor={last_id}&limit=50
Response: 200 OK
{ "followers": [{ "id", "name", "avatar" }], "total": 15234, "next_cursor": "..." }

GET /api/v1/users/{uid}/is-following/{target_uid}
Response: 200 OK { "following": true }  // p99 < 2ms via Redis/lookup table`;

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



const kafkaEventDesign = `Topic: follow-events
  Partitions: 64
  Partition key: followee_id (groups fan-out work per target user)
  Retention: 7 days
  Replication factor: 3, min.insync.replicas: 2

Producer: Follow Service after Cassandra BATCH + Redis cache update
  Event: { event_id, event: "follow"|"unfollow", actor_id, target_id, timestamp }

Consumer groups:
  1. feed-fanout — LPUSH new posts to follower feeds (skip if target > 100K followers)
  2. notification — push "Alice followed you"
  3. suggestion-indexer — update mutual-friend graphs incrementally
  4. analytics — follow/unfollow trends → ClickHouse

Sync path: validate → Cassandra dual write → Redis → publish → 201 (< 100ms p99)
Async path: feed fan-out and notifications tolerate 5s lag
DLQ: follow-events-dlq; alert when feed-fanout lag > 30s`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "52-follower-following-system",
  category: "social",
  difficulty: "medium",
  companies: ["Meta", "Twitter", "LinkedIn", "Pinterest"],
  relatedConcepts: ["06-sql-vs-nosql", "09-sharding-and-partitioning", "12-caching-patterns-and-invalidation", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "52-follower-following-system",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Draw the dual-table Cassandra model (following + followers). Explain is-following hot path, celebrity bucket sharding, and fan-out threshold (100K). Show follow write sequence with idempotency.",
      "arch50": "Count reconciliation, block list interaction, Kafka fan-out lag SLOs, and Redis failure fallback to Cassandra. Quantify celebrity fan-out cost (100M × 64B).",
      "arch75": "Staff: TAO pattern vs graph DB for multi-hop queries, follow spam bot detection, and cross-region follow consistency (celebrity in US, follower in EU)."
    },
    "preamble": {
      "prompt": "Design a follower/following system like Twitter. Users can follow/unfollow, view follower and following lists, see counts on profiles, and get follow suggestions. The system must handle celebrities with 100M+ followers.",
      "clarifyingQuestions": [
        {
          "question": "Is the graph directed or bidirectional?",
          "why": "Follow is directed (A follows B ≠ B follows A). Affects storage model and suggestion algorithms."
        },
        {
          "question": "What's the fan-out model for feed delivery?",
          "why": "Fan-out-on-write vs read determines whether follow graph is on critical path for posts."
        },
        {
          "question": "How fresh must follower counts be?",
          "why": "Eventual consistency (seconds lag) is acceptable for counts; follow action must be immediately visible to actor."
        },
        {
          "question": "Do we need multi-hop queries (friends-of-friends)?",
          "why": "1-hop is O(1) with lookup table; 2-hop requires graph traversal or pre-computation."
        }
      ],
      "inScope": [
        "Follow/unfollow with block list",
        "Follower/following lists with pagination",
        "Follower/following counts",
        "Is-following check at 500K QPS",
        "Celebrity scaling (100M followers)",
        "Follow suggestions (friends-of-friends)"
      ],
      "outOfScope": [
        "Graph storage internals and offline 2-hop batch (see #51 Social Graph Store)",
        "Full news feed design (reference fan-out integration only)",
        "Direct messaging",
        "Account verification / blue check"
      ],
      "assumptions": [
        "1B users, 200 avg followers, 200M follows/day",
        "Follow/unfollow p99 < 100ms",
        "Celebrity threshold: 100K followers → fan-out-on-read"
      ]
    },
    "probes": [
      {
        "question": "Why dual Cassandra tables instead of one adjacency list?",
        "answer": "Follow graph queries are asymmetric: 'who does Alice follow?' scans following:(alice) partition; 'who follows Bob?' scans followers:(bob). A single edge table requires secondary index or full scan for one direction — O(n) at scale. Dual denormalized tables make both directions O(log n) within partition. Cost: 2× write on follow/unfollow, acceptable at 2.3K writes/sec.",
        "level": "senior"
      },
      {
        "question": "How do you handle a celebrity with 100M followers?",
        "answer": "Bucket followers into 100 partitions: PRIMARY KEY ((user_id, bucket), follower_id) where bucket = hash(follower_id) % 100. Never cache full follower list in Redis (100M × 64B = 6GB+). Count via Redis INCR, not COUNT(*). Fan-out-on-read for posts — writing to 100M feeds costs ~6.4GB and 100M Redis ops per post. Paginate follower list from Cassandra with cursor, 50/page = 2M pages.",
        "level": "senior"
      },
      {
        "question": "500K is-following checks/sec — how do you serve that?",
        "answer": "Dedicated is_following(follower_id, followee_id) table — O(1) partition lookup. Redis cache with 24h TTL: is_following:{a}:{b}. Negative cache '0' with 5min TTL for misses. Pipelined MGET for batch checks (mutual friends: 50 keys in one round trip). p99 target < 2ms. At 500K QPS, Redis cluster with 20 shards × 25K ops each.",
        "level": "senior"
      },
      {
        "question": "What happens when Redis dies mid-follow?",
        "answer": "Cassandra BATCH is source of truth — follow edge exists. Redis rebuild: async worker reads is_following table, populates cache. Counts may lag seconds (acceptable per NFR). is-following checks fall back to Cassandra (+3ms latency). Alert on cache miss rate spike. Never auto-overwrite counts from DB without reconciliation — masks INCR bugs.",
        "level": "staff"
      },
      {
        "question": "Graph DB (Neo4j) vs TAO pattern — when does each win?",
        "answer": "Neo4j wins for multi-hop (2-3 hops): friends-of-friends, shortest path, recommendation graph walks. Breaks at ~10B edges for write throughput. TAO (Cassandra + Redis) wins for 1-hop at billions of edges: 200B edges, 2.3K writes/sec, proven at Facebook/Twitter scale. Hybrid: TAO for follow/unfollow + Redis for hot 1-hop; offline Spark for 2-hop suggestions daily.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1 — MVP (single Postgres)",
        "description": "Single followers table with indexes. Redis cache for is-following. Fan-out-on-write for all users.",
        "components": [
          "PostgreSQL",
          "Redis",
          "Sync fan-out"
        ],
        "trigger": "Hash hot partitions or celebrity fan-out exceeds Redis write budget"
      },
      {
        "phase": "Phase 2 — Cassandra + hybrid fan-out",
        "description": "Dual Cassandra tables, bucketed celebrity partitions, fan-out-on-read above 100K followers.",
        "components": [
          "Cassandra",
          "Redis counts",
          "Kafka follow-events",
          "Hybrid fan-out"
        ],
        "trigger": "500M+ users; count drift requires reconciliation pipeline"
      },
      {
        "phase": "Phase 3 — TAO at billion scale",
        "description": "Dedicated is_following service, geo-replicated Cassandra, offline graph ML for suggestions, bot detection.",
        "components": [
          "Multi-region Cassandra",
          "Spark reconciliation",
          "Graph ML",
          "Bot detection"
        ],
        "trigger": "Cross-region follow latency > 100ms p99; follow spam attacks"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Follow/unfollow p99 latency",
          "target": "< 100ms",
          "rationale": "User-facing write — must feel instant to actor"
        },
        {
          "metric": "Is-following p99",
          "target": "< 2ms",
          "rationale": "Called on every profile/timeline render at 500K QPS"
        },
        {
          "metric": "Count drift after reconciliation",
          "target": "< 1%",
          "rationale": "Eventual consistency acceptable but bounded"
        }
      ],
      "incidents": [
        {
          "scenario": "Celebrity follow causes hot partition timeout",
          "detection": "Cassandra write timeout rate spikes for single user_id partition",
          "mitigation": "Verify bucket distribution; rate-limit follows to celebrity; enable fan-out-on-read for that user"
        },
        {
          "scenario": "Follower count shows 0 for active user",
          "detection": "User reports vs reconciliation job drift > 1%",
          "mitigation": "Check Redis INCR/DECR logs; run reconciliation; find root cause before blind overwrite"
        }
      ],
      "costDrivers": [
        "Cassandra storage: 200B edges × 24B = 4.8 TB",
        "Redis: is-following cache ~50GB at 95% hit rate",
        "Kafka follow-events: 200M/day × 200B = 40 GB/day"
      ],
      "multiRegion": "Follow edges stored in home region of followee. Cross-region follow adds ~50ms. Celebrity reads use local read replica. Counts are eventually consistent across regions (CRDT or periodic sync)."
    }
  } as any,
  title: "Design a Follower/Following System",
  order: 52,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Scope the follower/following product: follow/unfollow, paginated lists, and denormalized counts. Graph storage internals live in <strong>#51 Social Graph Store</strong>.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: distinguish from #51 (graph store internals) — here you&apos;re designing the product API.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel mb-4">
            <p className="text-sm">
              <strong>Variant of #51 Social Graph Store</strong> — follow/unfollow API, is-following at 500K QPS, celebrity
              fan-out-on-read. Read <strong>#51</strong> first for graph storage internals and multi-hop batch jobs.
            </p>
          </div>
          <ul>
            <li><strong>Follow/Unfollow</strong>: Directed edge between users</li>
            <li><strong>Follower list</strong>: Paginated, sorted by recency</li>
            <li><strong>Following list</strong>: Paginated list</li>
            <li><strong>Follower/following count</strong>: Display on profile</li>
            <li><strong>Follow suggestions</strong>: "People you may know"</li>
            <li><strong>Follow status check</strong>: Fast "does A follow B?" lookup</li>
            <li><strong>Fan-out on write</strong>: Deliver posts to followers' feeds</li>
            <li><strong>Notifications</strong>: "Alice started following you"</li>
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
          <p>Follow action under 100ms; follower lists paginated efficiently. Read:write ratio is heavily read-biased.</p>
          <ul>
            <li><strong>Low Latency</strong>: Follow/unfollow &lt; 100 ms</li>
            <li><strong>Scale</strong>: Handle 100M+ followers (celebrities)</li>
            <li><strong>Consistency</strong>: Follow action immediately visible to actor</li>
            <li><strong>Eventual Consistency</strong>: Count can lag by seconds</li>
            <li><strong>Availability</strong>: 99.99%</li>
            <li><strong>Hot spot handling</strong>: 100K follows/sec on one user</li>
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
          <p>Users, average follow count, and celebrity fan-out drive storage and cache sizing.</p>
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
            We persist follow edges, maintain counts asynchronously, and serve paginated follower/following lists from cache.</p>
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
          <p>Walk follow/unfollow and how counts stay consistent under concurrent updates.</p>
          <section>
            <h3>Write Path: Follow Action</h3>
            <p>Alice follows Bob: validate (not blocked, not self, not already following) → Cassandra BATCH INSERT into <code>following</code> + <code>followers</code> tables → Redis ZADD following/followers sorted sets + INCR counts → Kafka <code>follow-events</code> for feed fan-out and notifications. Target: &lt; 100ms p99.</p>
            <CodeBlock language="text" code={`Follow write sequence:
1. Check block list: GET block:{alice}:{bob} — 403 if blocked
2. Idempotency: SET follow:idem:{key} NX EX 86400 — return cached if exists
3. Cassandra BATCH:
   INSERT INTO following (alice, now, bob)
   INSERT INTO followers (bob, bucket(alice), alice, now)
   INSERT INTO is_following (alice, bob)
4. Redis pipeline: ZADD following:{alice}, ZADD followers:{bob} (if < 100K)
   INCR follower_count:{bob}, INCR following_count:{alice}
5. Kafka publish: { event: "follow", actor, target, ts }
6. Return 201`} />
          </section>
          <section>
            <h3>Event Bus (Kafka)</h3>
            <p>
              Follow writes return quickly after persisting to Cassandra and Redis. Kafka <code>follow-events</code>
              drives async feed fan-out, notifications, and suggestion indexing without blocking the follow API.
            </p>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>
          <section>
            <h3>Is-Following Lookup: 500K QPS Hot Path</h3>
            <p>Every profile view, timeline render, and DM permission check calls this. Three-tier lookup:</p>
            <ol>
              <li><strong>Redis</strong>: <code>is_following:{'{a}'}:{'{b}'}</code>: 1ms, 95% hit rate</li>
              <li><strong>Cassandra is_following table</strong>: O(1) partition key lookup: 5ms</li>
              <li><strong>Negative cache</strong>: <code>is_following:{'{a}'}:{'{b}'} = &quot;0&quot;</code> with 5min TTL to avoid repeated misses</li>
            </ol>
            <p>Pipelined batch lookups: check 50 friends in one Redis MGET round trip when rendering mutual friends.</p>
          </section>
          <section>
            <h3>Celebrity Hot Partition: 100M Followers</h3>
            <p>Bucketed partitioning: <code>PRIMARY KEY ((user_id, bucket), follower_id)</code> with <code>bucket = hash(follower_id) % 100</code>. 100 sub-partitions × 1M rows each = manageable compaction. Count stored separately via Redis INCR/DECR (never <code>SELECT COUNT(*)</code>). Do NOT cache celebrity follower lists in Redis: list is 100M entries; paginate from Cassandra only.</p>
            <p><strong>Fan-out threshold</strong>: Users with &gt; 100K followers switch to fan-out-on-read. A celebrity post would require 100M Redis LPUSH ops (~6.4 GB) if fan-out-on-write: unacceptable. Hybrid model matches Twitter/Instagram production architecture.</p>
          </section>
          <section>
            <h3>Unfollow, Block, and Consistency</h3>
            <p><strong>Unfollow</strong>: DELETE from both tables + Redis ZREM + DECR counts. Eventual consistency on counts (± few seconds) is acceptable per NFR.</p>
            <p><strong>Block</strong>: INSERT into <code>blocks</code> table + remove existing follow edge if present + purge from both follower lists. Block check runs before every follow attempt.</p>
            <p><strong>Count reconciliation</strong>: Hourly Spark job counts edges per user, compares to Redis counters, alerts on drift &gt; 1%. Fixes via admin tool, not automatic overwrite (prevents masking bugs).</p>
          </section>
          <section>
            <h3>Follow Suggestions: Friends-of-Friends</h3>
            <p>Mutual friends algorithm: for each user Alice follows, get their following lists → aggregate → rank by frequency → filter already-followed and blocked. Offline Spark job daily → store top 50 in Redis <code>suggestions:{'{uid}'}</code>. Online refresh on new follow (incremental update for 1-hop only).</p>
            <p>For celebrities: intersect viewer&apos;s following list (~500) with celebrity&apos;s followers using pipelined <code>is_following</code> checks: never materialize full celebrity follower set.</p>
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
          <p>Show follow, unfollow, and list endpoints with cursor pagination.</p>
          <section>
            <CodeBlock language="http" code={followExample} />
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
            <h3>Cassandra: Source of Truth</h3>
            <CodeBlock language="sql" code={followingSchema} />
            <p><strong>Why Cassandra?</strong> Write-heavy workload (200M writes/day), bucketed partitioning for celebrities, Last-Writer-Wins conflict resolution, tunable consistency.</p>
          </section>
          <section>
            <h3>Redis: Cache Layer</h3>
            <CodeBlock language="text" code={`following:{uid}       → Sorted Set (score=timestamp)
followers:{uid}       → Sorted Set (non-celebrity, < 100K)
is_following:{a}:{b}  → "1" (TTL: 24h)
follower_count:{uid}  → Integer
following_count:{uid} → Integer
suggestions:{uid}     → List (pre-computed, TTL: 24h)`} />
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
            { concern: "Dual table write failure", solution: "Cassandra BATCH is atomic per partition; retry on timeout; idempotency key prevents duplicate edges" },
            { concern: "Count drift", solution: "Hourly Spark reconciliation: count edges → compare Redis → alert + manual fix if drift > 1%" },
            { concern: "Celebrity hot partition", solution: "100-way bucket sharding; fan-out-on-read above 100K followers; never cache full list" },
            { concern: "Follow spam / bot farms", solution: "Rate limit 100 follows/hour; CAPTCHA after 50; graph analysis for bot clusters" },
            { concern: "Redis failure", solution: "Fallback to Cassandra is_following table; rebuild cache async; counts may lag seconds" },
            { concern: "Kafka lag on follow events", solution: "Feed fan-out is async: acceptable 5s delay; notifications use separate priority topic" },
            { concern: "Split-brain on follow/unfollow race", solution: "Last-writer-wins on timestamp; unfollow always wins over concurrent follow retry" },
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
            <p>For normal users: Redis ZINTERSTORE on follower sets (&lt; 10K). For celebrities: intersect the viewer's following list (small, ~500): check <code>is_following:{'\u007b'}friend{'\u007d'}:taylor</code> with pipelined lookups.</p>
          </section>
          <section>
            <h3>Feed Fan-Out Integration</h3>
            <p>Normal users (&lt; 10K followers): fan-out on write (LPUSH to each follower's feed). Celebrities (&gt; 100K): fan-out on read (pull latest posts at read time). Hybrid model used by Twitter/Instagram.</p>
          </section>

          <section>
            <h3>Related problems</h3>
            <p>
              <strong>#51 Social Graph Store</strong> is the storage and traversal layer beneath this API:
              dual adjacency tables, TAO cache, Neo4j vs Cassandra trade-offs, and offline 2-hop Spark jobs.
              In interviews, draw #51 first if asked about graph storage; use this article for follow UX and fan-out.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Draw dual-table Cassandra model (following + followers) and the is-following hot path (5 min)</li>
                  <li>Explain celebrity bucket sharding when a single follower list exceeds partition limits (6 min)</li>
                  <li>Walk follow write sequence with idempotency keys and fan-out threshold (~100K followers) (5 min)</li>
                  <li>Contrast push vs pull feed fan-out for normal users vs celebrities (5 min)</li>
                  <li>Staff only: block/mute edges, rate limits, and eventual consistency on follower counts (4 min)</li>
                </ul>
              </li>
              <li>Store edges as (follower_id, followee_id) pairs in Cassandra with indexes on both columns — follow and follower queries are both hot paths.</li>
              <li>Cache paginated follower/following lists in Redis sorted sets (score = timestamp) with cache-aside on read, invalidate on write.</li>
              <li>Maintain denormalized counts in a Redis hash (<code>follow_count:{'{uid}'}</code>) updated atomically on follow/unfollow — never COUNT(*) on read.</li>
              <li>Apply hybrid feed fan-out: write fan-out for users with &lt;10K followers, read fan-out (pull) for celebrities above 100K.</li>
              <li>Compute mutual friends via Redis ZINTERSTORE for normal users; for celebrity profiles, intersect the viewer's small following list instead.</li>
              <li>Use the TAO pattern (Cassandra + Redis) rather than a graph database — no graph DB scales to 500B+ edges at Facebook/Twitter scale.</li>
              <li>Handle follow/unfollow races with Last-Writer-Wins timestamps so out-of-order packets don't leave stale follow state.</li>
              <li>Common pitfall: pure write fan-out when a celebrity with 100M followers posts — 100M inbox writes per post is structurally impossible.</li>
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
          <p>Counter denormalization vs on-read count, and suggestion graph precomputation.</p>
          <section>
            <h3>Graph DB (Neo4j) vs Cassandra + Redis (TAO Pattern)</h3>
            <p>1-hop queries: Redis fastest (&lt; 1ms). Multi-hop (friend-of-friend): Graph DB native but limited to ~10B edges. Write throughput: Cassandra excels. Scale: Cassandra + Redis scales to 500B+ edges. Recommendation: TAO pattern (Cassandra + Redis) for social networks at scale.</p>
          </section>
          <section>
            <h3>Feed Fan-Out: Write vs Read</h3>
            <p>Write fan-out: immediate delivery, cost O(followers) per post. Read fan-out: pull at read time, cost O(celebrities followed) per read. Hybrid with threshold-based split is the proven approach at Twitter/Instagram scale.</p>
          </section>
        </div>
      ),
    },
  ],
};
