import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Users (nodes)", calculation: "Given", value: "2B" },
  { metric: "Edges (follow relationships)", calculation: "2B users x 250 avg connections", value: "500B" },
  { metric: "Follow/unfollow ops / day", calculation: "Given", value: "500M" },
  { metric: "Follow/unfollow ops / sec", calculation: "500M ÷ 86400 ≈ 5.8K", value: "~6K" },
  { metric: "Follower list queries / sec", calculation: "Given (read-heavy, roughly 17x the write rate)", value: "100K" },
  { metric: "Edge record size", calculation: "Given", value: "32 bytes" },
  { metric: "Total edge storage", calculation: "500B edges x 32 bytes per copy (dual tables double it to 32 TB, before replication)", value: "16 TB" },
];

const ftRows = [
  { concern: "Dual write consistency", solution: "Write both tables within the same Cassandra batch to prevent asymmetric edges, and let a repair job insert any missing mirror edge." },
  { concern: "Counter drift", solution: "Run an asynchronous hourly reconciliation job comparing counter values against raw edge tables." },
  { concern: "Cache invalidation", solution: "On follow or unfollow mutations, invalidate the cached sorted sets for both involved user IDs." },
  { concern: "Celebrity hot partition", solution: "Shard followers across compound keys using (followee_id, bucket) where bucket is hash(follower_id) % 100." },
];

const kafkaEventDesign = `Topic: graph-events
  Partitions: 64
  Partition key: source_id (routes edge-change events consistently, so one user's follow and unfollow events stay in order)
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
      { label: "edge storage per copy at 32 bytes", value: "16 TB" },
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
      arch25:
        "Draw the two Cassandra tables (following keyed by follower_id, followers keyed by followee_id and bucket) and explain why each direction is a single partition lookup, O(1), while two-hop traversals need offline Spark. Quantify 500B edges at 32 bytes each as 16 TB per copy and 32 TB for both tables.",
      arch50:
        "Add the TAO-style cache with a hit rate above 99.8% and walk the write path of BATCH, invalidate both user IDs, then publish to graph-events. Cover celebrity bucket sharding with hash(follower_id) % 100, mutual friends with ZINTERSTORE, and hourly count reconciliation.",
      arch75:
        "Staff: argue edge-cut against vertex-cut for mega-celebrities, explain why graph databases stop short of 500B edges (their limit sits near 100B), and reason about where the dual tables live when a follow crosses regions at about 50 ms of extra latency.",
    },
    preamble: {
      prompt:
        "Design a distributed social graph store that supports follow and unfollow mutations, follower listings, mutual friend queries, and two-hop friend-of-friend lookups across 2B users and 500B edges.",
      clarifyingQuestions: [
        {
          question: "Which queries dominate: single-hop lists and checks, or multi-hop traversals?",
          why: "Over 99% of production queries are single-hop lookups of followers or following, so the online path is two keyed tables behind a cache. Multi-hop exploration then becomes an offline Spark batch whose results are cached, which keeps traversal cost off the 50 ms read path.",
        },
        {
          question: "Are edges directed follows, bidirectional friendships, or both?",
          why: "A follow is one directed edge, while a friendship is either two directed edges or one ordered (min_id, max_id) row. That choice sets write amplification and decides how a mutual friendship check is expressed.",
        },
        {
          question: "How skewed is the follower distribution, and are there accounts with 100M or more followers?",
          why: "One followee partition holding 100M edges is a hot spot for both reads and writes. If such accounts exist, the followers table needs a compound partition key with bucket = hash(follower_id) % 100, and follows to those accounts may need rate limits or async handling.",
        },
        {
          question: "Must a follow be visible immediately, and may follower counts lag?",
          why: "Read-your-writes for the acting user forces the edge write and cache invalidation to finish before the response. Public counts can lag until the hourly reconciliation, so counters can live in Redis hashes that are updated asynchronously through Kafka.",
        },
      ],
      inScope: [
        "Dual Cassandra adjacency tables for following and followers, behind a TAO-style read-through cache",
        "Single-hop queries: follower lists, following lists and is-following checks",
        "Celebrity bucket sharding and graph partitioning choices",
        "Mutual friends with Redis sorted set intersection",
        "Bidirectional friendship edges and last-writer-wins for concurrent follow and unfollow",
        "Offline two-hop friend-of-friend computation in Spark",
      ],
      outOfScope: [
        "Product API concerns such as idempotency keys and 500K is-following checks per second, which the Follower and Following System problem covers",
        "News feed fan-out when a followed account posts",
        "Graph machine learning recommendation models",
        "Real-time global influence scoring",
      ],
      assumptions: [
        "2B users and 500B edges, about 250 connections per user, with 500M follow and unfollow operations per day (about 6K per second).",
        "Each edge record is 32 bytes, so one copy of the edges is 16 TB and the two Cassandra tables together hold 32 TB before replication.",
        "Follower list queries reach 100K per second, and the cache hit rate stays above 99.8%.",
        "Single-hop reads finish under 50 ms p99, follows finish under 100 ms p99, and two-hop batch computations run offline over several hours.",
        "A follow is immediately visible to the acting user, while public follower counts can tolerate lag until the hourly reconciliation.",
      ],
    },
    probes: [
      {
        question: "Why keep two Cassandra tables instead of one edge table with a secondary index?",
        answer:
          "The two directions are different queries, because 'who does Alice follow' reads the following table by follower_id while 'who follows Bob' reads the followers table by followee_id. A single edge table can answer the reverse question only through a secondary index or a full cluster scan, and both degrade toward O(n) across 500B edges because every node must be consulted. Two denormalized tables make each direction one partition lookup at the cost of 2x write amplification. That is comfortable at 500M operations per day, which is about 6K operations per second or roughly 12K table writes per second.",
        level: "senior",
      },
      {
        question: "How does the TAO-style cache keep 100K reads per second away from Cassandra, and what does a write do to it?",
        answer:
          "Reads hit the cache tier first, which holds a hit rate above 99.8% and serves in under 1 ms, so at 100K queries per second only about 200 reads per second reach Cassandra (a 99.5% hit rate would mean about 500). A write goes to the Cassandra tables first, then invalidates the cached sorted sets for both user IDs, then publishes to graph-events, and only then returns 200 OK. Writing the store before invalidating means the next miss reloads the new edge set instead of caching a stale one. Follower counts update asynchronously from the same event, which is why they can lag while the edge itself is immediately visible.",
        level: "senior",
      },
      {
        question: "How do you show '12 mutual friends' in under 5 ms, and what do you do for a celebrity with 100M followers?",
        answer:
          "Intersect the two cached follower sets with ZINTERSTORE mutual_temp 2 followers:alice followers:bob and read the size with ZCARD mutual_temp. In memory this takes under 5 ms for sets up to 10K members, and profile views cache the result with a 5-minute TTL. For larger sets an approximate count is enough. A Redis HyperLogLog has a standard error of about 0.81%, but it estimates unions directly and intersections only through inclusion and exclusion, which widens the error. A celebrity's 100M followers are never intersected in real time, so the count is precomputed in batch or the page shows which of the viewer's followed accounts also follow the celebrity. That last check costs one lookup per followed account, so it is bounded by the viewer's following count and not by the celebrity's follower count.",
        level: "senior",
      },
      {
        question: "Both tables are written in one Cassandra BATCH. What does that guarantee, and what happens if a mirror edge is still missing?",
        answer:
          "A logged batch is written to a batchlog first, so the mutations are replayed and both the following and followers rows eventually apply even if the coordinator dies mid-write. It gives atomicity but not isolation, so a reader can briefly see one direction without the other. When the reconciliation job finds an orphan edge, a repair job inserts the missing mirror, and an alert fires when the BATCH failure rate rises. The hourly reconciliation also compares counters against the raw edge tables, which keeps count drift under 1%.",
        level: "senior",
      },
      {
        question: "Alice follows and then unfollows Bob 50 ms apart, and the DELETE reaches Cassandra first. Why does the stale edge not survive?",
        answer:
          "Every write carries the timestamp that the Social Graph Service assigned when it accepted the request, and Cassandra resolves conflicts per cell with last-writer-wins. The early DELETE writes a tombstone with the later timestamp, so the INSERT that arrives afterward carries an older timestamp and loses. A relational edge table would not give this for free, because a DELETE of a missing row is a no-op and the late INSERT would win. The cost is that service clocks must stay closely synchronized, because skew larger than the gap between the two requests can reverse the order.",
        level: "senior",
      },
      {
        question: "A user has 100M followers and lands in one followee_id partition. How do you shard it, and what does that cost you?",
        answer:
          "The followers table uses PRIMARY KEY ((followee_id, bucket), follower_id) where bucket equals hash(follower_id) % 100, which splits 100M edges into 100 partitions of about 1M rows each and spreads writes across them. A new follow touches exactly one bucket, so write load for a viral account is divided by 100, while a full follower listing must read up to 100 partitions and merge them. The count never comes from scanning, because it lives in the follow_count hash. If one account still saturates its buckets, rate limit follows to it and make follows async for mega-accounts, and remember that changing the bucket count remaps every follower, so it needs a one-time rebucketing job.",
        level: "staff",
      },
      {
        question: "Edge-cut or vertex-cut partitioning: which suits 500B edges, and when would you switch?",
        answer:
          "Edge-cut places every outgoing edge of a vertex on one node, which keeps single-hop lookups local, and Facebook's TAO hash-partitions by user_id in this way. Its weakness is a vertex with 100M followers that turns one node into a hot partition, so this design adds compound bucket sharding rather than abandoning edge-cut. Vertex-cut splits a high-degree vertex across machines and stores each edge once on the lowest-loaded node, which balances load but makes every traversal and count gather from several machines. That cost is why vertex-cut appears only in the third evolution phase, and only for the few mega-celebrity accounts whose buckets still saturate.",
        level: "staff",
      },
      {
        question: "When would you choose Neo4j over the TAO-style design?",
        answer:
          "Neo4j follows pointers natively and answers 2 to 3 hop Cypher queries in under 50 ms, so it wins for knowledge graphs and smaller graphs where multi-hop traversal is the main workload. It becomes harder to scale beyond about 100B edges, especially under heavy concurrent writes, and this graph holds 500B edges. The TAO-style pattern of Cassandra dual tables behind a cache handles 500B edges and high write throughput, but it pushes multi-hop traversals to offline Spark jobs. A hybrid keeps the TAO-style store for real-time 1-hop checks and uses offline Spark for friend suggestions.",
        level: "staff",
      },
      {
        question: "How do you store a bidirectional friendship and check it?",
        answer:
          "One option writes two directed edges (A to B and B to A) into both the following and followers tables, which is four rows per friendship. The other keeps a single friendship row keyed by the ordered pair (min_id, max_id), which stores one row but means listing a user's friends needs a lookup on both sides of the pair. When a friendship request is accepted, an atomic Cassandra BATCH writes both directions together. A mutual friendship check then runs is_following(A, B) AND is_following(B, A).",
        level: "senior",
      },
      {
        question: "What breaks first at 10x traffic?",
        answer:
          "At 10x the service sees 1M follower list queries per second and about 58K follow operations per second (5B per day), which is about 116K table writes per second across the two tables. Reads are shielded, because a 99.8% hit rate still lets only about 2K reads per second through to Cassandra. Writes break first, but not because of total cluster capacity. They break on the hottest followee partitions, since follows concentrate on a few accounts and the 100 buckets of one celebrity cap how far its writes can spread. The fixes are rate limiting and async follows for mega-accounts, more cache capacity so the hit rate holds, and a rebucket or vertex-cut move for the worst accounts.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: MySQL edge table with Redis cache",
        description:
          "A single follows table keyed by (follower_id, followee_id), with a secondary index on (followee_id, follower_id) for reverse lookups and Redis sorted sets for active lists. Writes are synchronous and each follow touches one row.",
        components: ["MySQL follows table", "Secondary index on followee_id", "Redis sorted sets", "Synchronous writes"],
        trigger: "Two-hop JOIN queries exceed 5 seconds and edge counts surpass 1B records",
      },
      {
        phase: "Phase 2: Cassandra dual tables with a TAO-style cache",
        description:
          "Denormalized following and followers tables written in one Cassandra BATCH, a read-through cache tier with a hit rate above 99.8%, celebrity bucket sharding with hash(follower_id) % 100, Kafka graph-events for async consumers, and nightly Spark jobs for two-hop suggestions. This phase is what carries the graph to 500B edges and absorbs hot celebrity partitions.",
        components: ["Cassandra dual tables", "TAO-style cache layer", "Celebrity bucket sharding", "Kafka graph-events", "Spark offline batch"],
        trigger: "Cross-region follow latency exceeds 100 ms, or coordinated follow bot networks start skewing counts and suggestions",
      },
      {
        phase: "Phase 3: Global graph at billion-user scale",
        description:
          "Multi-region Cassandra with geo-replicated associations, vertex-cut partitioning for the few mega-celebrity accounts whose buckets still saturate, graph machine learning pipelines for influence scoring, and follow spam detection.",
        components: ["Multi-region Cassandra", "Vertex-cut partitioning", "Graph ML pipeline", "Follow spam detection"],
        trigger: "Real-time influence scoring or online two-hop product features appear, which would justify adding a native graph engine beside the TAO-style store",
      },
    ],
    operational: {
      slos: [
        {
          metric: "1-hop query p99 (followers and following)",
          target: "< 50ms",
          rationale: "Profile and timeline pages block on follower list loads, and cache misses that reach Cassandra must still fit this budget",
        },
        {
          metric: "Follow and unfollow p99",
          target: "< 100ms",
          rationale: "A user-facing write where the actor must see immediate confirmation, covering the Cassandra BATCH, the cache invalidation and the Kafka publish",
        },
        {
          metric: "Cache hit rate (TAO-style layer)",
          target: "> 99.5%",
          rationale: "This is the alert floor while the typical rate is above 99.8%. At 100K queries per second, 99.8% leaves about 200 reads per second for Cassandra and 99.5% leaves about 500, so any lower and the read load becomes unsustainable",
        },
        {
          metric: "Count drift after reconciliation",
          target: "< 1%",
          rationale: "Follower counts are eventually consistent but bounded, and the hourly job compares them against the raw edge tables",
        },
        {
          metric: "Availability of core graph queries",
          target: "99.99%",
          rationale: "Every profile and timeline render depends on these reads, and 99.99% allows roughly 53 minutes of downtime per year",
        },
        {
          metric: "graph-events consumer lag",
          target: "< 60 seconds",
          rationale: "The dead letter alert fires when lag passes this threshold, because notifications and count updates then fall behind the edge writes",
        },
      ],
      incidents: [
        {
          scenario: "Celebrity partition hot key timeout",
          detection: "Cassandra write timeouts concentrate on a single followee_id, and follow p99 latency exceeds 1s",
          mitigation:
            "Verify the bucket distribution across all 100 partitions, rate limit follows to that account, and enable async follows for mega-accounts.",
        },
        {
          scenario: "Cache invalidation storm after a bulk unfollow",
          detection:
            "Cache miss rate spikes from about 0.2% to 30%, which lifts Cassandra reads from about 200 per second to about 30K per second, roughly 150x baseline",
          mitigation:
            "Batch invalidations with a 1s debounce, warm the cache from Cassandra for the affected users, and scale the read replicas.",
        },
        {
          scenario: "Dual write inconsistency (a following row exists but the followers row is missing)",
          detection: "The reconciliation job finds orphan edges, users report missing entries in a follower list, or the BATCH failure rate alert fires",
          mitigation:
            "Write both tables in one Cassandra BATCH, run a repair job that inserts the missing mirror edge, and alert on the BATCH failure rate.",
        },
        {
          scenario: "graph-events consumer lag after a deploy or downstream outage",
          detection: "Consumer lag on graph-events passes 60 seconds and poison messages accumulate in graph-events-dlq",
          mitigation:
            "Scale the lagging consumer group up to the 64 partitions, inspect the dead letter topic for poison messages, and let the hourly reconciliation repair counts while the backlog drains. Follow writes are unaffected because consumers run on the async path.",
        },
      ],
      costDrivers: [
        "Cassandra storage: 500B edges x 32B = 16 TB per copy, so the two tables hold 32 TB before replication.",
        "TAO-style cache: about 100GB for hot 1-hop queries at a 99.8% hit rate.",
        "Spark two-hop batch: nightly compute on a full graph snapshot.",
        "Kafka graph-events: 500M events per day for async count updates and notifications, kept for 7 days at replication factor 3.",
      ],
      multiRegion:
        "Edges are stored in the followee's home region, so a celebrity's bucketed follower partitions live in one region. A cross-region follow adds about 50 ms, and reads use the local cache replica. Two-hop Spark jobs run per region with a periodic cross-region merge for global suggestions.",
    },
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
            Clarify directed versus undirected edge semantics and the query patterns with your interviewer. The design must accommodate follow and unfollow actions, follower and following listings, and mutual friend lookups, while confirming the scope of multi-hop graph traversals. The storage model decision directly determines whether queries can meet the 50 ms p99 latency target.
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
            <li><strong>Traversal Performance</strong>: Complete cached two-hop queries, whose results Spark precomputes offline, in under 200 ms.</li>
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
          <p>Billion-edge graphs require sharding, so run this math before picking Cassandra versus a graph database. Edge count multiplied by bytes per edge sets the storage footprint and the partition count, while celebrity fan-out drives hot-key mitigation more than raw storage capacity does.</p>
          <CapacityTable rows={capacityRows} />
          <p className="mt-3">
            Reads outnumber writes by roughly 17 to 1 (100K list queries against about 5.8K follow operations per second), so the design optimizes the read path with a cache and accepts 2x write amplification from the dual tables. That amplification works out to roughly 12K table writes per second, and the 32 TB across both tables is the storage figure to plan against.
          </p>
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
            The architecture shards the graph by user ID and keeps adjacency lists in two Cassandra tables, following and followers, so checking who follows a user and who a user follows are both single partition lookups (O(1)). A TAO-style Redis cache tier absorbs reads at a hit rate above 99.8%, celebrity accounts use bucket-sharded follower lists, and multi-hop traversals run offline in Apache Spark.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: distinguish this design from the <Link prefetch={false} href="/system-design/problems/52-follower-following-system" className="content-internal-link">Follower and Following System</Link>, which handles product API endpoints, because here you are designing the underlying distributed graph storage layer.</p>
          </div>
          <AsciiDiagram diagram={architectureAscii} />
          <section>
            <h3>Write Path and Read Path</h3>
            <p>A follow is acknowledged only after the edge is durable and the cache is clean, while the slower work happens asynchronously from Kafka.</p>
            <ol>
              <li>The Social Graph Service writes the edge to both Cassandra tables in one BATCH, stamped with a timestamp.</li>
              <li>The service invalidates the cached sorted sets for both user IDs.</li>
              <li>The service publishes the edge change to <code>graph-events</code>.</li>
              <li>The service returns 200 OK, which keeps follow and unfollow under the 100 ms p99 target.</li>
            </ol>
            <p>
              Notifications, hourly count reconciliation, suggestion index updates, and analytics all consume <code>graph-events</code> asynchronously, so none of them block the follow. A read checks the cache first and falls back to Cassandra only on a miss, which is how 1-hop queries stay under 50 ms p99.
            </p>
          </section>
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
            <p>Storage model choices dictate throughput and query boundaries in a social graph. The trade-offs below examine an edge table, Cassandra dual adjacency tables, and native graph databases.</p>
            <CodeBlock language="text" code={`Approach 1: Edge Table (MySQL)
  CREATE TABLE follows (follower_id BIGINT, followee_id BIGINT, PRIMARY KEY (follower_id, followee_id));
  ✓ Simple, strong consistency
  ✗ 2-hop traversals require JOIN -> expensive at scale

Approach 2: Adjacency List in Cassandra (Facebook TAO-inspired)
  Two tables: following(follower_id, followee_id) + followers((followee_id, bucket), follower_id)
  ✓ Scales horizontally, fast single-hop queries
  ✗ Dual writes needed

Approach 3: Graph DB (Neo4j, Neptune)
  ✓ Native graph traversals in < 50ms
  ✗ Harder to scale beyond 100B edges`} />
            <p>
              This design adopts Approach 2. Approach 1 is the Phase 1 starting point, and its secondary index gives way to a second table once reverse lookups and two-hop JOINs outgrow a single relational store (see <Link prefetch={false} href="/system-design/core-concepts/06-sql-vs-nosql" className="content-internal-link">SQL vs NoSQL</Link> and <Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing and Query Optimization</Link>). Approach 3 stays out because the graph holds 500B edges, five times the roughly 100B edges where graph databases get harder to scale.
            </p>
          </section>
          <section>
            <h3>Facebook TAO: The Industry Standard</h3>
            <p>Meta designed TAO to scale association reads and writes across billions of edges by layering a read-through distributed cache over MySQL. This design borrows the same shape and puts the Cassandra dual tables in the source-of-truth role.</p>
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
            <p>
              Here the same three steps apply with Cassandra as the source of truth. The service writes both tables in one BATCH, invalidates the cached sorted sets for both user IDs, and then updates the <code>follow_count</code> hashes asynchronously. The invalidate-on-write rule and the read-through behavior follow the standard approach in <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>.
            </p>
          </section>
          <section>
            <h3>Event Bus (Kafka)</h3>
            <p>
              Graph mutations invalidate the TAO-style cache synchronously and publish events to <code>graph-events</code> so that notifications, downstream analytics, and offline suggestion pipelines never block the critical follow path. Keying events by <code>source_id</code> keeps every event for one user on one partition, so consumers see that user&apos;s follow and unfollow events in order. For partitioning and delivery guarantees, review <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link>.
            </p>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>
          <section>
            <h3>Mutual Friends: The Interview Favorite</h3>
            <p>
              Computing mutual connections between two users is an interview staple requiring fast set operations in memory. To show &quot;Alice and Bob have 12 mutual friends&quot;, intersect the two cached follower sorted sets in Redis and count the result, using the sorted set patterns from <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns for Interview Systems</Link>.
            </p>
            <CodeBlock language="redis" code={`# Intersect the two cached follower sets into a per-request temporary key
ZINTERSTORE mutual_temp 2 followers:alice followers:bob
# Read the number of mutual friends, then expire or delete the temporary key
ZCARD mutual_temp`} />
            <p>
              Redis performs this intersection in memory in under 5 ms for sets up to 10K members. Celebrities with 100M followers are different, because the service should not compute their mutual friends in real time. Instead, precompute the mutual count in batch, or show a cheaper line such as &quot;You follow [3 friends who follow this celebrity]&quot;.
            </p>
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
            <p>The API provides endpoints for follow and unfollow operations, cursor-paginated follower and following lists, mutual friend calculations, and friend suggestions served from the offline two-hop index.</p>
            <CodeBlock language="http" code={`POST /api/v1/follow
{ "target_user_id": "bob" }
Response: 200 OK

DELETE /api/v1/follow
{ "target_user_id": "bob" }
Response: 200 OK

GET /api/v1/users/{uid}/followers?cursor=...&limit=50
Response: { "followers": [{id, name, avatar}, ...], "cursor": "..." }

GET /api/v1/users/{uid}/following?cursor=...&limit=50
Response: { "following": [...], "cursor": "..." }

GET /api/v1/users/{uid}/mutual-friends?with=bob
Response: { "mutual": [{id, name}, ...], "count": 12 }

GET /api/v1/users/{uid}/friend-suggestions?cursor=...&limit=50
Response: { "suggestions": [{id, name, mutual_count}, ...], "cursor": "..." }`} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <p>The shared error catalog applies to every endpoint, where 403 covers blocked relations and private account restrictions and 404 covers invalid target identities.</p>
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
            <h3>Cassandra Schema: Source of Truth</h3>
            <p>Cassandra stores the edges in two denormalized tables, one per query direction, so each single-hop query reads one partition. The followers table adds a bucket to its partition key so a celebrity&apos;s edges spread across 100 partitions. Review <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link> for distribution details.</p>
            <CodeBlock language="sql" code={`-- Outgoing edges: one partition per user answers "who does Alice follow"
CREATE TABLE following (
    follower_id  BIGINT,
    followee_id  BIGINT,
    created_at   TIMESTAMP,
    PRIMARY KEY (follower_id, followee_id)
);

-- Incoming edges: bucket = hash(follower_id) % 100 spreads a celebrity's followers across 100 partitions
CREATE TABLE followers (
    followee_id  BIGINT,
    bucket       INT,
    follower_id  BIGINT,
    created_at   TIMESTAMP,
    PRIMARY KEY ((followee_id, bucket), follower_id)
);`} />
            <p>A follow writes both rows in one logged batch, and an unfollow deletes both rows the same way with a newer timestamp, so the last-writer-wins rule always favors the latest action.</p>
            <CodeBlock language="sql" code={`-- Follow: write both directions with a service-assigned timestamp
BEGIN BATCH USING TIMESTAMP ?
  INSERT INTO following (follower_id, followee_id, created_at) VALUES (?, ?, ?);
  INSERT INTO followers (followee_id, bucket, follower_id, created_at) VALUES (?, ?, ?, ?);
APPLY BATCH;

-- Unfollow: delete both directions with a newer timestamp
BEGIN BATCH USING TIMESTAMP ?
  DELETE FROM following WHERE follower_id = ? AND followee_id = ?;
  DELETE FROM followers WHERE followee_id = ? AND bucket = ? AND follower_id = ?;
APPLY BATCH;`} />
          </section>
          <section>
            <h3>Redis Cache Layer</h3>
            <p>Redis Sorted Sets maintain paginated follower and following lists ordered by follow timestamp, with companion hash structures tracking aggregate relationship counters.</p>
            <CodeBlock language="yaml" code={`"followers:{uid}":
  type: sorted set
  score: follow timestamp
  member: user_id
"following:{uid}":
  type: sorted set
  score: follow timestamp
  member: user_id
"follow_count:{uid}":
  type: hash
  example: { followers: 1523, following: 342 }`} />
          </section>
          <section>
            <h3>MySQL Edge Table: Phase 1 Baseline</h3>
            <p>The first version of the system runs on a single relational edge table, where a secondary index serves reverse lookups. This is Approach 1 from the storage comparison, and the Cassandra dual tables replace it once two-hop JOINs and edge counts outgrow it.</p>
            <CodeBlock language="sql" code={`CREATE TABLE follows (
    follower_id  BIGINT, followee_id  BIGINT,
    created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (follower_id, followee_id)
);
CREATE INDEX idx_followee ON follows (followee_id, follower_id);`} />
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
          <p>
            The graph store has four recurring failure concerns, and each has a specific mitigation that keeps the two tables, the counters, and the cache consistent with the edges.
          </p>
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
            <p>
              Because the Social Graph Service stamps each write when it accepts the request, the tombstone from the early DELETE carries a later timestamp than the INSERT that arrives second, so Cassandra discards the stale INSERT. The remaining risk is clock skew between service instances, which must stay smaller than the gap between two rapid actions.
            </p>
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
              The <Link prefetch={false} href="/system-design/problems/52-follower-following-system" className="content-internal-link">Follower and Following System</Link> covers the product API layer: idempotent follow and unfollow operations, is-following checks at 500K QPS, and feed fan-out thresholds. This article focuses on the <em>graph storage layer</em>, which covers the TAO pattern, 500B edges, celebrity bucket sharding, and offline two-hop traversals. Feed fan-out when a followed account posts belongs to the <Link prefetch={false} href="/system-design/problems/06-news-feed-system" className="content-internal-link">News Feed System</Link>. You can discuss these as separate modules or stack the product API on top of this graph storage layer.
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
              <li>Model the social graph as directed edges from follower to followee, stored in Cassandra with one table for each direction (following and followers).</li>
              <li>Apply the TAO pattern: Cassandra is the source of truth, with a read-through Redis cache tier serving hot single-hop queries in under 1 ms.</li>
              <li>Cache follower and following lists in Redis sorted sets paginated by cursor, and invalidate the cache entries for both users on every follow and unfollow write.</li>
              <li>Maintain denormalized edge counts in Redis hashes rather than running expensive COUNT(*) queries across billions of rows on the read path.</li>
              <li>For mutual friends, intersect the two follower sets in Redis. For degrees of separation and friend suggestions, use bidirectional BFS or pre-computed second-degree indexes, because unidirectional BFS at depth 3 visits millions of nodes.</li>
              <li>Handle concurrent follow and unfollow mutations with Last-Writer-Wins timestamps so that out-of-order writes cannot leave stale edges.</li>
              <li>Explain why graph databases such as Neo4j struggle beyond roughly 100B edges: Facebook built TAO specifically because off-the-shelf graph databases could not scale to their operational throughput.</li>
              <li>Common pitfall: proposing Neo4j or a graph database for a billion-user social network, when interviewers expect the TAO-style adjacency storage and distributed cache pattern instead.</li>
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
            <p>Social graph architectures balance adjacency list partitioning against edge stores, a cached relational pattern against native graph databases, and traversal cost against precomputation.</p>
          </section>
          <section>
            <h3>Graph DB vs Relational + Cache</h3>
            <p>For a social network at this scale, a cached adjacency store beats a native graph database, while graph databases remain the right tool for knowledge graphs and smaller graphs.</p>
            <CodeBlock language="text" code={`For social networks at scale: adjacency tables + cache (TAO pattern).
For knowledge graphs / small-scale: Graph DB.

At Facebook scale: 2B users x 250 avg connections = 500B edges.
  No graph DB scales to this level (limits sit near 100B edges).
  TAO: MySQL + massive cache layer -> custom-built for their scale.
  This design: Cassandra dual tables + the same cache layer.`} />
          </section>
          <section>
            <h3>Degree of Separation: Bidirectional BFS</h3>
            <p>Degree-of-separation queries explode with depth, so searching from both ends and meeting in the middle cuts the work dramatically. The figures below assume an illustrative branching factor of about 200 connections per user.</p>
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
            <p>Three partitioning options trade even distribution, traversal locality, and operational complexity. This design uses the third option, with the celebrity buckets described earlier.</p>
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
