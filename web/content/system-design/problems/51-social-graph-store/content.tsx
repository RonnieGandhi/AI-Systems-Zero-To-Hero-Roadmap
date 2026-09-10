import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Users (nodes)", calculation: "Given", value: "2B" },
  { metric: "Edges (follow relationships)", calculation: "Given", value: "500B" },
  { metric: "Follow/unfollow ops / day", calculation: "Given", value: "500M" },
  { metric: "Follower list queries / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "100K" },
  { metric: "Edge record size", calculation: "Given", value: "32 bytes" },
  { metric: "Total edge storage", calculation: "Given", value: "16 TB" },
];

const ftRows = [
  { concern: "Dual write", solution: "Write both tables in same Cassandra batch or MySQL transaction" },
  { concern: "Count drift", solution: "Async count reconciliation job (hourly) from edge table" },
  { concern: "Cache invalidation", solution: "On follow/unfollow -> invalidate both users' cache entries" },
  { concern: "Celebrity hot partition", solution: "Shard followers by (followee_id, follower_id_prefix)" },
];



const kafkaEventDesign = `Topic: graph-events
  Partitions: 64
  Partition key: source_user_id (routes edge-change events consistently)
  Retention: 7 days
  Replication factor: 3, min.insync.replicas: 2

Producer: Social Graph Service after primary store write + cache invalidation
  Event: { event_id, action: "follow"|"unfollow"|"friend", source_id, target_id, timestamp }

Consumer groups:
  1. notification — async push/email on new edges
  2. count-reconciler — periodic counter validation against edge tables
  3. suggestion-batch — incremental mutual-friend index updates
  4. analytics — graph growth metrics → ClickHouse

Sync path: write edge → invalidate TAO cache → publish graph-events → return 200
Async path: notifications and count reconciliation without blocking graph writes
DLQ: graph-events-dlq; alert when consumer lag > 60s`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "51-social-graph-store",
  category: "storage",
  difficulty: "hard",
  companies: ["Meta", "LinkedIn", "Twitter", "Neo4j"],
  relatedConcepts: ["06-sql-vs-nosql", "09-sharding-and-partitioning", "10-indexing-and-query-optimization", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "51-social-graph-store",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Draw dual Cassandra tables (following + followers). Explain why 1-hop is O(1) but 2-hop needs offline Spark. Quantify 500B edges and 16 TB storage.",
      "arch50": "Add TAO cache layer (>99.8% hit rate), celebrity bucket sharding, mutual friends via ZINTERSTORE, and count reconciliation.",
      "arch75": "Staff: edge-cut vs vertex-cut partitioning, Neo4j vs TAO at 500B edges, and cross-region graph consistency."
    },
    "preamble": {
      "prompt": "Design a social graph store that supports follow/unfollow, follower lists, mutual friends, and 2-hop friend-of-friend queries at 2B users and 500B edges.",
      "clarifyingQuestions": [
        {
          "question": "What query patterns matter — 1-hop only or multi-hop traversals?",
          "why": "99%+ of production queries are 1-hop (get followers/following). Multi-hop is offline batch only at this scale."
        },
        {
          "question": "Directed or bidirectional edges?",
          "why": "Follow is directed; friendship is bidirectional (two edges or one undirected row). Affects write amplification."
        },
        {
          "question": "Graph DB (Neo4j) or adjacency list (Cassandra)?",
          "why": "Neo4j excels at 2-3 hop traversals but struggles past 100B edges. Cassandra TAO pattern is proven at Facebook scale."
        },
        {
          "question": "How do celebrities with 100M+ followers affect partitioning?",
          "why": "A single followee partition becomes a hot key. Bucket sharding by follower_id prefix is required."
        }
      ],
      "inScope": [
        "Adjacency list in Cassandra (TAO pattern)",
        "1-hop queries (followers, following, is-following)",
        "2-hop offline (friends-of-friends via Spark)",
        "Graph partitioning for celebrities",
        "Mutual friends computation",
        "Bidirectional friendship edges"
      ],
      "outOfScope": [
        "Follow/unfollow API and feed fan-out (see #52 Follower/Following)",
        "Full news feed fan-out (reference only)",
        "Graph ML recommendation models",
        "Real-time influence scoring"
      ],
      "assumptions": [
        "2B users, 500B edges, 500M follow/unfollow ops/day",
        "1-hop queries < 50ms; 2-hop offline batch < hours",
        "Follow action immediately visible to actor; counts can lag seconds"
      ]
    },
    "probes": [
      {
        "question": "Why dual Cassandra tables instead of one edge table?",
        "answer": "Queries are asymmetric: 'who does Alice follow?' scans following:(alice); 'who follows Bob?' scans followers:(bob). One edge table needs a secondary index or full scan for one direction — O(n) at 500B edges. Dual denormalized tables make both directions O(log n) within partition. Cost: 2× write on follow/unfollow, acceptable at 500M ops/day (~6K/sec).",
        "level": "senior"
      },
      {
        "question": "How does the TAO cache layer work?",
        "answer": "TAO (The Associations and Objects) stores objects (users) and associations (follows) in MySQL, cached in a distributed cache. Cache hit rate > 99.8%, read from cache < 1ms. Write path: write to MySQL → invalidate cache for both user IDs → async update denormalized counts. Key insight: at 100K follower list queries/sec, cache eliminates almost all DB reads. Only cache misses hit Cassandra.",
        "level": "senior"
      },
      {
        "question": "How do you compute mutual friends in < 5ms?",
        "answer": "Redis sorted set intersection: ZINTERSTORE mutual_temp followers:alice followers:bob, then ZCARD mutual_temp. Redis does this in-memory in < 5ms for sets up to 10K members. For larger sets, approximate with HyperLogLog (±2% error). Batch API: pipelined ZINTERSTORE for '12 mutual friends' on profile view. Cache result for 5 minutes.",
        "level": "senior"
      },
      {
        "question": "Edge-cut vs vertex-cut partitioning — which for 500B edges?",
        "answer": "Edge-cut: partition by source vertex. All of Alice's outgoing edges on one machine. Problem: celebrity with 100M followers → one partition holds 100M edges. Vertex-cut: split high-degree vertices across machines. Each edge stored once on the machine with lowest load. Facebook's TAO uses edge-cut with bucket sharding for celebrities: PRIMARY KEY ((followee_id, bucket), follower_id) where bucket = hash(follower_id) % 100.",
        "level": "staff"
      },
      {
        "question": "Neo4j vs TAO — when does each win?",
        "answer": "Neo4j: native graph traversals, 2-3 hop queries in < 50ms, Cypher query language. Breaks at ~10B edges for write throughput and cluster size. TAO (Cassandra + cache): proven at 500B+ edges, 6K writes/sec, but multi-hop requires offline Spark jobs (hours, not milliseconds). Hybrid: TAO for follow/unfollow + 1-hop online; Spark nightly for 2-hop friend suggestions.",
        "level": "staff"
      },
      {
        "question": "How do bidirectional friendship edges work?",
        "answer": "Option A: two directed edges (A→B and B→A) in both following and followers tables. Option B: single friendship table with sorted pair (min_id, max_id) as key to avoid duplicates. Writes on accept: insert both directions atomically via Cassandra BATCH. Unfriend: delete both. 'Mutual follow' check: is_following(A,B) AND is_following(B,A). Friend count = half the bidirectional edge count.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1 — MySQL edge table + Redis cache",
        "description": "Single follows(follower_id, followee_id) table. Redis caches follower lists and is-following checks. Works until JOIN-based 2-hop queries timeout.",
        "components": [
          "MySQL edge table",
          "Redis cache",
          "Sync writes"
        ],
        "trigger": "2-hop JOIN queries exceed 5s; table exceeds 1B rows"
      },
      {
        "phase": "Phase 2 — Cassandra dual tables + TAO cache",
        "description": "Following + followers tables in Cassandra. TAO distributed cache (>99.8% hit). Bucket sharding for celebrities. Spark nightly for 2-hop suggestions.",
        "components": [
          "Cassandra dual tables",
          "TAO cache layer",
          "Celebrity bucketing",
          "Spark 2-hop batch"
        ],
        "trigger": "500B edges; count drift requires hourly reconciliation"
      },
      {
        "phase": "Phase 3 — Global graph at billion-user scale",
        "description": "Multi-region Cassandra with geo-replicated edges. Vertex-cut for mega-celebrities. Graph ML pipeline for influence scoring. Bot detection on follow patterns.",
        "components": [
          "Multi-region Cassandra",
          "Vertex-cut partitioning",
          "Graph ML pipeline",
          "Follow spam detection"
        ],
        "trigger": "Cross-region follow latency > 100ms; coordinated bot follow attacks"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "1-hop query p99 (followers/following)",
          "target": "< 50ms",
          "rationale": "Profile and timeline pages block on follower list loads"
        },
        {
          "metric": "Follow/unfollow p99",
          "target": "< 100ms",
          "rationale": "User-facing write — actor must see immediate confirmation"
        },
        {
          "metric": "Cache hit rate (TAO layer)",
          "target": "> 99.5%",
          "rationale": "Below 99.5% and Cassandra read load becomes unsustainable at 100K QPS"
        },
        {
          "metric": "Count drift after reconciliation",
          "target": "< 1%",
          "rationale": "Follower counts are eventually consistent but bounded"
        }
      ],
      "incidents": [
        {
          "scenario": "Celebrity partition hot key timeout",
          "detection": "Cassandra write timeout for single followee_id; p99 follow latency > 1s",
          "mitigation": "Verify bucket distribution across 100 partitions; rate-limit follows to celebrity; enable async follow for mega-accounts"
        },
        {
          "scenario": "Cache invalidation storm after bulk unfollow",
          "detection": "Cache miss rate spikes to 30%; Cassandra read QPS 10× baseline",
          "mitigation": "Batch invalidation with 1s debounce; warm cache from Cassandra for affected users; scale read replicas"
        },
        {
          "scenario": "Dual-write inconsistency (following exists but followers missing)",
          "detection": "Reconciliation job finds orphan edges; user reports missing from follower list",
          "mitigation": "Cassandra BATCH for atomic dual write; repair job inserts missing mirror edge; alert on BATCH failure rate"
        }
      ],
      "costDrivers": [
        "Cassandra storage: 500B edges × 32B = 16 TB (dual tables = 32 TB)",
        "TAO cache: ~100GB for hot 1-hop queries at 99.8% hit rate",
        "Spark 2-hop batch: nightly compute on full graph snapshot",
        "Kafka follow-events: 500M/day for async count updates and notifications"
      ],
      "multiRegion": "Edges stored in followee's home region. Cross-region follow adds ~50ms. Reads use local cache replica. 2-hop Spark jobs run per-region with periodic cross-region merge for global suggestions."
    }
  } as any,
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
            Ask directed vs undirected edges and query patterns with your interviewer. You&apos;ll want follow/unfollow, follower/following lists, and mutual friend lookups — confirm graph traversals (friends-of-friends) scope. The storage model you pick (adjacency lists vs edge table vs graph DB) follows directly from which queries must be sub-50ms.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: 2-hop &quot;friends of friends&quot; is not an online query at billion-edge scale — say you precompute with Spark and cache hot results.</p>
          </div>
          <ul>
            <li><strong>Follow/Unfollow</strong>: User A follows/unfollows User B (directed edge)</li>
            <li><strong>Friend request</strong>: Mutual follow / bidirectional friendship (undirected edge)</li>
            <li><strong>Get followers</strong>: List of users following User A</li>
            <li><strong>Get following</strong>: List of users User A follows</li>
            <li><strong>Mutual friends</strong>: "You and Alice have 12 mutual friends"</li>
            <li><strong>Friend-of-friend</strong>: 2nd degree connections for recommendations</li>
            <li><strong>Graph queries</strong>: Shortest path, connected components, influence scoring</li>
            <li><strong>Blocking</strong>: Exclude blocked users from all graph queries</li>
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
          <p>Follow/unfollow in under 100ms and paginated list reads at scale. Celebrity accounts are the hot-key edge case.</p>
          <ul>
            <li><strong>Low Latency</strong>: Follower/following list in &lt; 50 ms</li>
            <li><strong>High Write Throughput</strong>: Millions of follow/unfollow per day</li>
            <li><strong>Scale</strong>: 2B+ users, 500B+ edges</li>
            <li><strong>Consistency</strong>: Follow action must be immediately visible to the actor</li>
            <li><strong>Availability</strong>: 99.99%</li>
            <li><strong>Traversal Performance</strong>: 2-hop queries in &lt; 200 ms</li>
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
          <p>Billion-edge graphs need sharding — run this math before picking Cassandra vs a graph database. Edge count × bytes per edge tells you partition count; celebrity fan-out drives hot-key mitigation, not just raw storage.</p>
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
          <p>
            We shard the graph by user_id, store adjacency lists in dual Cassandra tables (following + followers), and index reverse edges so &quot;who follows X&quot; and &quot;who does X follow&quot; are both O(1) partition lookups. Celebrity accounts get bucket-sharded follower lists; multi-hop traversals stay offline in Spark.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: distinguish from #52 (product follow API) — here you&apos;re designing the graph storage layer underneath.</p>
          </div>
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
          <p>Start with data model (adjacency lists vs edge table), then hot-key mitigation for celebrities.</p>
          <p>
            Storage model choice drives everything in a social graph. The comparisons below cover adjacency lists,
            Cassandra dual tables, and when a graph database is worth the operational cost.
          </p>
          <section>
            <h3>Storage: Adjacency List vs Edge Table</h3>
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
            <CodeBlock language="text" code={`TAO (The Associations and Objects) — Facebook's custom graph store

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
              Graph writes invalidate the TAO cache synchronously, then publish to <code>graph-events</code> so
              notifications and offline suggestion jobs never block the follow API.
            </p>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>
          <section>
            <h3>Mutual Friends: The Interview Favorite</h3>
            <CodeBlock language="text" code={`"Alice and Bob have 12 mutual friends" — how to compute?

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
          <p>Show follow, unfollow, and paginated list endpoints.</p>
          <section>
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
            <h3>MySQL/Cassandra: Source of Truth</h3>
            <CodeBlock language="sql" code={`CREATE TABLE follows (
    follower_id  BIGINT, followee_id  BIGINT,
    created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (follower_id, followee_id)
);
CREATE INDEX idx_followee ON follows (followee_id, follower_id);`} />
          </section>
          <section>
            <h3>Redis: Cache Layer</h3>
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
            <h3>Race: Follow + Unfollow in Quick Succession</h3>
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
            <h3>Related problems</h3>
            <p>
              <strong>#52 Follower/Following System</strong> covers the product API layer: idempotent follow/unfollow,
              is-following at 500K QPS, and feed fan-out thresholds. This article is the <em>graph storage layer</em>
              (TAO pattern, 500B edges, celebrity bucket sharding, offline 2-hop) — interview them separately or
              stack #52 on top of #51.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Draw dual Cassandra tables (following + followers) and why both directions are hot paths (5 min)</li>
                  <li>Explain 1-hop follow queries are O(1) but 2-hop needs offline Spark precomputation (6 min)</li>
                  <li>Quantify 500B edges and ~16 TB storage — shard by user_id with celebrity bucket fan-out (5 min)</li>
                  <li>Cover graph DB vs adjacency lists: when Neo4j ops cost is worth multi-hop traversals (5 min)</li>
                  <li>Staff only: blocking edges, influence scoring, and cache warming for celebrity follower lists (4 min)</li>
                </ul>
              </li>
              <li>Model the social graph as directed edges (follower_id → followee_id) stored in Cassandra with indexes on both directions.</li>
              <li>Apply the TAO pattern: Cassandra/MySQL as source of truth, Redis as a cache-aside layer for hot 1-hop queries (&lt;1ms).</li>
              <li>Cache follower/following lists in Redis sorted sets paginated by cursor — invalidate the cache entry on follow/unfollow writes.</li>
              <li>Maintain denormalized edge counts in Redis hashes; never run COUNT(*) across billions of rows on the read path.</li>
              <li>For mutual-friend queries, use bidirectional BFS or pre-computed 2nd-degree indexes — unidirectional BFS at depth 3 visits millions of nodes.</li>
              <li>Handle concurrent follow/unfollow with Last-Writer-Wins timestamps to prevent out-of-order writes from leaving stale edges.</li>
              <li>Explain why graph databases (Neo4j) fail at 500B+ edges — Facebook built TAO specifically because no graph DB scaled to their needs.</li>
              <li>Common pitfall: proposing Neo4j or a graph DB for a billion-user social network — interviewers expect the TAO relational+cache pattern instead.</li>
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
          <p>Adjacency list vs edge store, pull vs push fan-out, and cache invalidation on graph updates.</p>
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
