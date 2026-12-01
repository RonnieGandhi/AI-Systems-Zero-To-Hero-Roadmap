import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Users (nodes)", calculation: "Given", value: "2B" },
  { metric: "Edges (follow relationships)", calculation: "Given", value: "500B" },
  { metric: "Follow/unfollow ops / day", calculation: "Given", value: "500M" },
  { metric: "Follower list queries / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "100K" },
  { metric: "Edge record size", calculation: "Given", value: "32 bytes" },
  { metric: "Total edge storage", calculation: "Given", value: "16 TB" },
];

const ftRows = [
  { concern: "Dual write consistency", solution: "Write both tables within the same Cassandra batch or MySQL transaction to prevent asymmetric edges." },
  { concern: "Counter drift", solution: "Run an asynchronous hourly reconciliation job comparing counter values against raw edge tables." },
  { concern: "Cache invalidation", solution: "On follow or unfollow mutations, invalidate the cached sorted sets for both involved user IDs." },
  { concern: "Celebrity hot partition", solution: "Shard followers across compound keys using (followee_id, follower_id_prefix) bucketing." },
];

const kafkaEventDesign = `Topic: graph-events
  Partitions: 64
  Partition key: source_user_id (routes edge-change events consistently)
  Retention: 7 days
  Replication factor: 3, min.insync.replicas: 2

Producer: Social Graph Service after primary store write + cache invalidation
  Event: { event_id, action: "follow" | "unfollow" | "friend", source_id, target_id, timestamp }

Consumer groups:
  1. notification: asynchronous push and email notifications on new edges
  2. count-reconciler: periodic counter validation against raw edge tables
  3. suggestion-batch: incremental mutual-friend index updates
  4. analytics: graph growth metrics streamed to ClickHouse

Sync path: write edge, invalidate TAO cache, publish graph-events, and return 200 OK.
Async path: notification delivery and count reconciliation proceed without blocking graph writes.
DLQ: graph-events-dlq, alerting when consumer lag exceeds 60 seconds.`;

const commonApiErrors = buildApiErrors([], []);

export const content: ProblemContent = {
  slug: "51-social-graph-store",
  quickCard: {
    kind: "hld",
    archetype: "A 500B-edge adjacency store where over 99% of reads are single-hop, so dual denormalized tables behind a TAO-style cache win and multi-hop runs offline.",
    decisions: [
      { choice: "Dual tables for following and followers", why: "Each direction is one partition lookup instead of a secondary index or full scan, at the cost of 2x write amplification." },
      { choice: "TAO-style read-through cache over the source of truth", why: "Hits above 99.8% serve in under 1 ms, and writes hit the store first, then invalidate the cache for both user IDs." },
      { choice: "Bucket celebrity followers with `hash(follower_id) % 100`", why: "`PRIMARY KEY ((followee_id, bucket), follower_id)` spreads a 100M follower account instead of creating one hot key." },
      { choice: "Friends-of-friends computed offline in Spark", why: "Two-hop traversals over billions of edges are not viable online, so results are precomputed and hot ones cached." },
      { choice: "Redis `ZINTERSTORE` for mutual friends", why: "In-memory intersection runs under 5 ms up to 10K members, while celebrities get batch-precomputed counts." },
    ],
    numbers: [
      { label: "graph edges", value: "500B" },
      { label: "total edge storage at 32 bytes each", value: "16 TB" },
      { label: "TAO cache hit rate", value: "> 99.8%" },
      { label: "1-hop query p99", value: "< 50ms" },
    ],
    failures: [
      { what: "A celebrity followee partition times out on writes", fix: "Verify spread across the 100 buckets, rate limit follows to that account, and make follows async for mega-accounts." },
      { what: "A dual write leaves a follow edge without its mirror", fix: "Write both tables in one Cassandra BATCH, run a repair job that inserts the missing edge, and alert on BATCH failures." },
      { what: "An unfollow arrives before its follow and leaves a stale edge", fix: "Timestamp every write and resolve with last-writer-wins, which Cassandra gives through cell-level timestamps." },
    ],
    followUps: [
      "When would you pick Neo4j over the TAO pattern for this graph?",
      "How do you store a bidirectional friendship edge, and how do you check it?",
      "When do mega-celebrities justify moving from edge-cut to vertex-cut partitioning?",
    ],
  },
  category: "storage",
  difficulty: "hard",
  companies: ["Meta", "LinkedIn", "Twitter", "Neo4j"],
  relatedConcepts: ["06-sql-vs-nosql", "09-sharding-and-partitioning", "10-indexing-and-query-optimization", "31-system-design-interview-patterns"],
  seniorDepth: {
    slug: "51-social-graph-store",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Draw dual Cassandra tables (following and followers). Explain why 1-hop lookups are O(1) while 2-hop traversals require offline Spark processing. Quantify 500B edges and 16 TB storage.",
      arch50: "Introduce the TAO cache layer (>99.8% hit rate), celebrity bucket sharding, mutual friend lookups via ZINTERSTORE, and asynchronous count reconciliation.",
      arch75: "Staff: analyze edge-cut vs vertex-cut partitioning, contrast Neo4j vs TAO at 500B edges, and evaluate cross-region graph consistency."
    },
    preamble: {
      prompt: "Design a distributed social graph store that supports follow and unfollow mutations, follower listings, mutual friend queries, and two-hop friend-of-friend lookups across 2B users and 500B edges.",
      clarifyingQuestions: [
        {
          question: "What query patterns matter: 1-hop only or multi-hop traversals?",
          why: "Over 99% of production queries are single-hop lookups (retrieving followers or following). Multi-hop exploration operates as an offline batch process at this scale."
        },
        {
          question: "Are edges directed or bidirectional?",
          why: "Follow actions are directed, whereas friendships are bidirectional (stored as two directed edges or one undirected row), directly impacting write amplification."
        },
        {
          question: "Should we choose a native graph database (Neo4j) or an adjacency list (Cassandra)?",
          why: "Graph databases excel at multi-hop traversals but struggle past 100B edges. The Cassandra and TAO pattern has proven scalability at multi-billion-edge production workloads."
        },
        {
          question: "How do celebrity accounts with 100M+ followers affect partition distribution?",
          why: "A single followee partition becomes an extreme hot spot, making bucket sharding by follower ID prefix mandatory."
        }
      ],
      inScope: [
        "Adjacency list storage in Cassandra (TAO pattern)",
        "Single-hop queries (followers, following, is-following checks)",
        "Two-hop offline graph computation (friends-of-friends via Spark)",
        "Graph partitioning and bucket sharding for celebrities",
        "Mutual friends computation",
        "Bidirectional friendship edge semantics"
      ],
      outOfScope: [
        "Follow and unfollow product API and feed fan-out",
        "Full news feed fan-out",
        "Graph machine learning recommendation models",
        "Real-time global influence scoring"
      ],
      assumptions: [
        "2B registered users, 500B graph edges, and 500M follow/unfollow operations daily.",
        "Single-hop queries complete in under 50 ms, while two-hop batch computations run offline over several hours.",
        "A follow action must be immediately visible to the acting user, while public follower counts can tolerate brief eventual consistency lag."
      ]
    },
    probes: [
      {
        question: "Why maintain dual Cassandra tables instead of a single edge table?",
        answer: "Query patterns are asymmetric: 'who does Alice follow?' queries the following table by alice, whereas 'who follows Bob?' queries the followers table by bob. Storing a single edge table requires a secondary index or full cluster scan for reverse lookups, degrading to O(n) across 500B edges. Maintaining dual denormalized tables ensures both query directions remain O(log n) local partition lookups at the cost of a 2x write amplification, which is well within capacity for 500M operations daily (~6K ops/sec).",
        level: "senior"
      },
      {
        question: "How does the TAO cache layer achieve extreme read throughput?",
        answer: "TAO (The Associations and Objects) stores nodes and association edges in a durable database (such as MySQL or Cassandra) fronted by an aggressive distributed cache tier. Cache hit rates exceed 99.8%, serving reads in under 1 ms. On writes, the service updates the primary store, synchronously invalidates the cache for both user IDs, and publishes an event to update denormalized counts asynchronously. At 100K follower queries per second, this architecture shields the underlying database from almost all read traffic.",
        level: "senior"
      },
      {
        question: "How do you compute mutual friends in under 5 ms?",
        answer: "Using Redis sorted set intersection: execute ZINTERSTORE mutual_temp followers:alice followers:bob, followed by ZCARD mutual_temp. In-memory set intersection executes in under 5 ms for collections with up to 10K members. For larger sets, count approximations using HyperLogLog provide results with a low 2% error margin. For profile views, results cache with a 5-minute TTL.",
        level: "senior"
      },
      {
        question: "Edge-cut vs vertex-cut partitioning: which suits 500B edges?",
        answer: "Edge-cut partitions the graph by source vertex, placing all outgoing edges for a user on one node. However, celebrity accounts with 100M followers create hot partition bottlenecks. Vertex-cut splits high-degree vertices across multiple machines, storing each edge once on the lowest-loaded node. Facebook TAO applies edge-cut with compound bucket sharding for celebrities: PRIMARY KEY ((followee_id, bucket), follower_id) where bucket equals hash(follower_id) % 100.",
        level: "staff"
      },
      {
        question: "Neo4j vs TAO: when does each approach win?",
        answer: "Neo4j provides native pointer-hopping graph traversals, evaluating 2 to 3 hop queries in under 50 ms via Cypher. However, it encounters severe scaling bottlenecks beyond 10B edges under high concurrent write loads. The TAO pattern (Cassandra or MySQL paired with a cache tier) handles 500B+ edges and high write throughput, but delegates multi-hop traversals to offline batch Spark jobs. A hybrid design leverages TAO for real-time 1-hop checks and offline Spark for friend suggestions.",
        level: "staff"
      },
      {
        question: "How do bidirectional friendship edges function?",
        answer: "One approach inserts two directed edges (A to B and B to A) across both following and followers tables. Alternatively, a single friendship table uses an ordered pair (min_id, max_id) as the primary key. When a friendship request is accepted, an atomic Cassandra BATCH writes both directions simultaneously. A mutual friendship check executes is_following(A, B) AND is_following(B, A).",
        level: "senior"
      }
    ],
    evolution: [
      {
        phase: "Phase 1: MySQL edge table with Redis cache",
        description: "Single relational follows table with follower_id and followee_id, backed by Redis for active lists until multi-hop queries timeout.",
        components: [
          "MySQL edge table",
          "Redis cache",
          "Synchronous writes"
        ],
        trigger: "Two-hop JOIN queries exceed 5 seconds and edge counts surpass 1B records"
      },
      {
        phase: "Phase 2: Cassandra dual tables with TAO cache",
        description: "Denormalized following and followers tables in Cassandra, a distributed cache layer with over 99.8% hit rate, celebrity bucket sharding, and nightly Spark jobs.",
        components: [
          "Cassandra dual tables",
          "TAO cache layer",
          "Celebrity bucket sharding",
          "Spark offline batch"
        ],
        trigger: "Scaling to 500B edges and mitigating hot celebrity partitions"
      },
      {
        phase: "Phase 3: Global graph at billion-user scale",
        description: "Multi-region Cassandra with geo-replicated associations, vertex-cut partitioning for mega-celebrities, and graph machine learning pipelines for influence scoring.",
        components: [
          "Multi-region Cassandra",
          "Vertex-cut partitioning",
          "Graph ML pipeline",
          "Follow spam detection"
        ],
        trigger: "Cross-region follow latency exceeding 100 ms and coordinated follow bot networks"
      }
    ],
    operational: {
      slos: [
        {
          metric: "1-hop query p99 (followers/following)",
          target: "< 50ms",
          rationale: "Profile and timeline pages block on follower list loads"
        },
        {
          metric: "Follow/unfollow p99",
          target: "< 100ms",
          rationale: "User-facing write where the actor must see immediate confirmation"
        },
        {
          metric: "Cache hit rate (TAO layer)",
          target: "> 99.5%",
          rationale: "Below 99.5% and Cassandra read load becomes unsustainable at 100K QPS"
        },
        {
          metric: "Count drift after reconciliation",
          target: "< 1%",
          rationale: "Follower counts are eventually consistent but bounded"
        }
      ],
      incidents: [
        {
          scenario: "Celebrity partition hot key timeout",
          detection: "Cassandra write timeout for single followee_id; p99 follow latency > 1s",
          mitigation: "Verify bucket distribution across 100 partitions; rate-limit follows to celebrity; enable async follow for mega-accounts"
        },
        {
          scenario: "Cache invalidation storm after bulk unfollow",
          detection: "Cache miss rate spikes to 30%; Cassandra read QPS 10x baseline",
          mitigation: "Batch invalidation with 1s debounce; warm cache from Cassandra for affected users; scale read replicas"
        },
        {
          scenario: "Dual-write inconsistency (following exists but followers missing)",
          detection: "Reconciliation job finds orphan edges; user reports missing from follower list",
          mitigation: "Cassandra BATCH for atomic dual write; repair job inserts missing mirror edge; alert on BATCH failure rate"
        }
      ],
      costDrivers: [
        "Cassandra storage: 500B edges x 32B = 16 TB (dual tables = 32 TB)",
        "TAO cache: ~100GB for hot 1-hop queries at 99.8% hit rate",
        "Spark 2-hop batch: nightly compute on full graph snapshot",
        "Kafka follow-events: 500M/day for async count updates and notifications"
      ],
      multiRegion: "Edges stored in followee's home region. Cross-region follow adds ~50ms. Reads use local cache replica. 2-hop Spark jobs run per-region with periodic cross-region merge for global suggestions."
    }
  },
  title: "Design a Social Graph Store",
  order: 51,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Clarify directed vs undirected edge semantics and query patterns with your interviewer. The design must accommodate follow and unfollow actions, follower and following listings, and mutual friend lookups, while confirming the scope of multi-hop graph traversals. Storage model decisions directly dictate whether queries can complete within sub-50ms latency targets.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: two-hop &quot;friends of friends&quot; traversals are not viable as real-time online queries across billions of edges, so state clearly that you precompute traversals with Spark and cache hot results.</p>
          </div>
          <ul>
            <li><strong>Follow and Unfollow</strong>: User A creates or deletes a directed edge to User B.</li>
            <li><strong>Bidirectional Friendship</strong>: Support mutual follow confirmations and symmetric connections.</li>
            <li><strong>Follower List Retrieval</strong>: Fetch paginated lists of users who follow a given account.</li>
            <li><strong>Following List Retrieval</strong>: Fetch paginated lists of accounts that a given user follows.</li>
            <li><strong>Mutual Friends Calculation</strong>: Surface shared connections (such as &quot;You and Alice have 12 mutual friends&quot;) in real time.</li>
            <li><strong>Friend-of-Friend Suggestions</strong>: Discover second-degree connections for social recommendations.</li>
            <li><strong>Graph Analytics Queries</strong>: Support shortest-path analysis, connected component discovery, and influence scoring offline.</li>
            <li><strong>Account Blocking</strong>: Strictly exclude blocked users from relationship listings and suggestion algorithms.</li>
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
          <p>The system must deliver follow and unfollow operations in under 100 ms and provide paginated list reads at massive scale, with dedicated mitigations for celebrity hot keys.</p>
          <ul>
            <li><strong>Low Latency</strong>: Return follower and following lists in under 50 ms p99.</li>
            <li><strong>High Write Throughput</strong>: Sustain hundreds of millions of follow and unfollow operations daily.</li>
            <li><strong>Scale</strong>: Scale to 2B+ registered users and 500B+ relationship edges.</li>
            <li><strong>Immediate Read-Your-Writes Consistency</strong>: A follow action must be immediately reflected to the acting user.</li>
            <li><strong>High Availability</strong>: Guarantee 99.99% uptime for core social graph queries.</li>
            <li><strong>Traversal Performance</strong>: Complete cached two-hop queries in under 200 ms.</li>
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
          <p>Billion-edge graphs require sharding, so run this math before picking Cassandra vs a graph database. Edge count multiplied by bytes per edge tells you partition count, while celebrity fan-out drives hot-key mitigation rather than just raw storage capacity.</p>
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
            The architecture shards the graph by user ID, maintains adjacency lists across dual Cassandra tables (following and followers), and indexes reverse edges so that checking who follows a user and who a user follows are both O(1) partition lookups. Celebrity accounts use bucket-sharded follower lists, while multi-hop traversals run offline in Apache Spark.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: distinguish this design from the <Link prefetch={false} href="/system-design/problems/52-follower-following-system" className="content-internal-link">Follower and Following System</Link>, which handles product API endpoints, because here you are designing the underlying distributed graph storage layer.</p>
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
          <section>
            <h3>Storage: Adjacency List vs Edge Table</h3>
            <p>Storage model choices dictate throughput and query boundaries in a social graph. The trade-offs below examine edge tables, Cassandra dual adjacency tables, and native graph databases.</p>
            <CodeBlock language="text" code={`Approach 1: Edge Table (MySQL)
  CREATE TABLE follows (follower_id BIGINT, followee_id BIGINT, PRIMARY KEY (follower_id, followee_id));
  ✓ Simple, strong consistency
  ✗ 2-hop traversals require JOIN -> expensive at scale

Approach 2: Adjacency List in Cassandra (Facebook TAO-inspired)
  Two tables: following(user_id, follows) + followers(user_id, follower)
  ✓ Scales horizontally, fast single-hop queries
  ✗ Dual writes needed

Approach 3: Graph DB (Neo4j, Neptune)
  ✓ Native graph traversals in < 50ms
  ✗ Harder to scale beyond 100B edges`} />
          </section>
          <section>
            <h3>Facebook TAO: The Industry Standard</h3>
            <p>Meta designed TAO to scale association reads and writes across billions of edges by layering a read-through distributed cache over MySQL.</p>
            <CodeBlock language="text" code={`TAO (The Associations and Objects): Facebook's custom graph store

Core abstraction:
  Objects: users, pages, groups, posts (nodes)
  Associations: follows, likes, friendships (edges)

Stored in MySQL, cached aggressively in distributed cache layer:
  Cache hit rate: > 99.8%
  Read from cache: < 1ms

Write path:
  1. Write to MySQL (source of truth)
  2. Invalidate cache for both id1 and id2
  3. Async: update denormalized count tables

Key insight: 99%+ of queries are single-hop (get followers/get following).
  Only friend suggestions need multi-hop -> done offline in Spark.`} />
          </section>
          <section>
            <h3>Event Bus (Kafka)</h3>
            <p>
              Graph mutations invalidate the TAO cache synchronously and publish events to <code>graph-events</code> so that notifications, downstream analytics, and offline suggestion pipelines never block the critical follow path.
            </p>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>
          <section>
            <h3>Mutual Friends: The Interview Favorite</h3>
            <p>Computing mutual connections between two users is an interview staple requiring fast set operations in memory.</p>
            <CodeBlock language="text" code={`"Alice and Bob have 12 mutual friends": how to compute?

Optimization: Redis sorted set intersection
  ZINTERSTORE mutual_temp followers:alice followers:bob
  ZCARD mutual_temp -> count

Redis does this in-memory in < 5ms for sets up to 10K members.

For celebrities (100M followers):
  Don't compute real-time. Pre-compute mutual count in batch.
  Or show: "You follow [3 friends who follow this celebrity]"`} />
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
            <h3>Social Graph Endpoints</h3>
            <p>The API provides endpoints for follow and unfollow operations, cursor-paginated follower and following lists, and mutual friend calculations.</p>
            <CodeBlock language="http" code={`POST /api/v1/follow
{ "target_user_id": "bob" }  -> 200 OK

DELETE /api/v1/follow
{ "target_user_id": "bob" }  -> 200 OK

GET /api/v1/users/{uid}/followers?cursor=...&limit=50
-> { "followers": [{id, name, avatar}, ...], "cursor": "..." }

GET /api/v1/users/{uid}/following?cursor=...&limit=50
-> { "following": [...], "cursor": "..." }

GET /api/v1/users/{uid}/mutual-friends?with=bob
-> { "mutual": [{id, name}, ...], "count": 12 }`} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <p>Structured error schemas handle blocked relations, private account restrictions, and invalid target identities.</p>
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
            <h3>Relational and Cassandra Schema: Source of Truth</h3>
            <p>Relational stores maintain primary edge entries, while Cassandra stores denormalized following and followers tables to optimize single-hop query paths. Review <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link> for distribution details.</p>
            <CodeBlock language="sql" code={`CREATE TABLE follows (
    follower_id  BIGINT, followee_id  BIGINT,
    created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (follower_id, followee_id)
);
CREATE INDEX idx_followee ON follows (followee_id, follower_id);`} />
          </section>
          <section>
            <h3>Redis Cache Layer</h3>
            <p>Redis Sorted Sets maintain paginated follower and following lists ordered by follow timestamp, with companion hash structures tracking aggregate relationship counters.</p>
            <CodeBlock language="text" code={`followers:{uid}  -> Sorted Set (score=timestamp, member=user_id)
following:{uid}  -> Sorted Set (score=timestamp, member=user_id)
follow_count:{uid} -> Hash {followers: 1523, following: 342}`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />
          <section>
            <h3>Race Conditions: Follow and Unfollow in Quick Succession</h3>
            <p>When users rapidly toggle follow state, network reordering can cause stale overwrites if timestamps are omitted.</p>
            <CodeBlock language="text" code={`T=0: Follow Bob -> INSERT follows (alice, bob)
T=50ms: Unfollow Bob -> DELETE follows (alice, bob)

If out of order at DB:
  DELETE arrives first (no-op, row doesn't exist)
  INSERT arrives second -> alice follows bob (WRONG!)

Solution: Include timestamp, use LWW (Last-Writer-Wins).
  Or use Cassandra (naturally LWW with cell-level timestamps).`} />
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Related Problems</h3>
            <p>
              The <Link prefetch={false} href="/system-design/problems/52-follower-following-system" className="content-internal-link">Follower and Following System</Link> covers the product API layer: idempotent follow and unfollow operations, is-following checks at 500K QPS, and feed fan-out thresholds. This article focuses on the <em>graph storage layer</em> (the TAO pattern, 500B edges, celebrity bucket sharding, and offline two-hop traversals). You can discuss them as separate modules or stack the product API on top of this graph storage layer.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute pacing strategy</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Prioritize core dual-table sharding and cache invalidation before discussing offline recommendation pipelines.</p>
                <ul className="minute-cut-list">
                  <li>Draw dual Cassandra tables (following and followers) and explain why both directions are hot paths (5 min)</li>
                  <li>Explain single-hop follow queries are O(1) while two-hop traversals need offline Spark precomputation (6 min)</li>
                  <li>Quantify 500B edges and ~16 TB storage: shard by user_id with celebrity bucket fan-out (5 min)</li>
                  <li>Cover graph databases vs adjacency lists: evaluate when Neo4j operational cost is justified (5 min)</li>
                  <li>Staff depth: blocking edges, influence scoring, and cache warming for celebrity follower lists (4 min)</li>
                </ul>
              </li>
              <li>Model the social graph as directed edges from follower to followee stored in Cassandra with indexes on both directions.</li>
              <li>Apply the TAO pattern: Cassandra or MySQL as source of truth, with Redis as a cache-aside layer for hot single-hop queries under 1 ms.</li>
              <li>Cache follower and following lists in Redis sorted sets paginated by cursor, invalidating the cache entry on follow and unfollow writes.</li>
              <li>Maintain denormalized edge counts in Redis hashes rather than running expensive COUNT(*) queries across billions of rows on the read path.</li>
              <li>For mutual-friend queries, use bidirectional BFS or pre-computed second-degree indexes, because unidirectional BFS at depth 3 visits millions of nodes.</li>
              <li>Handle concurrent follow and unfollow mutations with Last-Writer-Wins timestamps to prevent out-of-order writes from leaving stale edges.</li>
              <li>Explain why graph databases such as Neo4j struggle at 500B+ edges: Facebook built TAO specifically because off-the-shelf graph databases could not scale to their operational throughput.</li>
              <li>Common pitfall: proposing Neo4j or a graph database for a billion-user social network, when interviewers expect the TAO relational storage and distributed cache pattern instead.</li>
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
            <h3>Architectural Trade-offs</h3>
            <p>Social graph architectures balance adjacency list partitioning against edge stores, pull vs push fan-out mechanics, and cache invalidation consistency.</p>
          </section>
          <section>
            <h3>Graph DB vs Relational + Cache</h3>
            <CodeBlock language="text" code={`For social networks at scale: Relational + cache (TAO pattern).
For knowledge graphs / small-scale: Graph DB.

At Facebook scale: 2B users x 250 avg connections = 500B edges.
  No graph DB scales to this level.
  TAO: MySQL + massive cache layer -> custom-built for their scale.`} />
          </section>
          <section>
            <h3>Degree of Separation: Bidirectional BFS</h3>
            <CodeBlock language="text" code={`Why bidirectional?
  Unidirectional BFS at depth 3: visits ~200^3 = 8M nodes
  Bidirectional BFS at depth 3: visits ~2 x 200^1.5 = ~5.6K nodes
  -> 1400x fewer nodes explored!

LinkedIn's approach:
  Pre-compute 1st and 2nd degree connections offline (Spark)
  Store in graph index: 2nd_degree:{uid} = [user_ids]`} />
          </section>
          <section>
            <h3>Graph Partitioning: Sharding Edges</h3>
            <CodeBlock language="text" code={`Option 1: Hash partition by user_id
  ✓ Even distribution
  ✗ Cross-shard queries for friend-of-friend

Option 2: Social-aware partitioning (METIS)
  ✓ Most traversals stay within one shard
  ✗ Complex to compute, must re-partition periodically

Option 3: Hash + replicated edge list + aggressive caching
  Facebook TAO: hash partition by user_id with 99.8% cache hit rate`} />
          </section>
        </div>
      ),
    },
  ],
};
