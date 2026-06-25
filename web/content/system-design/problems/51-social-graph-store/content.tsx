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



const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "51-social-graph-store",
  category: "storage",
  difficulty: "hard",
  companies: ["Meta","LinkedIn","Twitter","Neo4j"],
  relatedConcepts: ["06-sql-vs-nosql","09-sharding-and-partitioning","10-indexing-and-query-optimization","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "51-social-graph-store",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Social Graph Store.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Graph DB vs adjacency list in relational, Fan-out queries (friends-of-friends), Graph partitioning (edge-cut vs vertex-cut)?",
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
      "Graph DB vs adjacency list in relational",
      "Fan-out queries (friends-of-friends)",
      "Graph partitioning (edge-cut vs vertex-cut)",
      "Bidirectional edges",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Detailed frontend/UI pixel implementation",
      "Org structure, staffing, and hiring plan"
    ],
    "assumptions": [
      "Millions of DAU with heavy fan-out — clarify celebrity/hot-key cases early",
      "Eventual consistency acceptable for non-critical side effects (counts, notifications)",
      "WebSocket or push infrastructure available at the edge"
    ]
  },
  "probes": [
    {
      "question": "How would you design Graph DB vs adjacency list in relational?",
      "answer": "Graph DB vs adjacency list in relational: When designing graph db vs adjacency list in relational in social graph store, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare graph db vs adjacency list in relational to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design fan-out queries (friends-of-friends)?",
      "answer": "fan-out queries (friends-of-friends): When designing fan-out queries (friends-of-friends) in social graph store, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare fan-out queries (friends-of-friends) to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design graph partitioning (edge-cut vs vertex-cut)?",
      "answer": "graph partitioning (edge-cut vs vertex-cut): When designing graph partitioning (edge-cut vs vertex-cut) in social graph store, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare graph partitioning (edge-cut vs vertex-cut) to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design bidirectional edges?",
      "answer": "bidirectional edges: When designing bidirectional edges in social graph store, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare bidirectional edges to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "Fan-out write amplification for celebrities — one post becomes millions of timeline writes. Fix: hybrid fan-out (write for normal, read merge for celebrities), async workers with backpressure, and rate limits on publish.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For social graph store: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core social graph store flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Social Graph Store",
  order: 51,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Follower/following list in &lt; 50 ms</li>
          <li><strong>High Write Throughput</strong>: Millions of follow/unfollow per day</li>
          <li><strong>Scale</strong>: 2B+ users, 500B+ edges</li>
          <li><strong>Consistency</strong>: Follow action must be immediately visible to the actor</li>
          <li><strong>Availability</strong>: 99.99%</li>
          <li><strong>Traversal Performance</strong>: 2-hop queries in &lt; 200 ms</li>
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
            <h3>Interview Walkthrough</h3>
            <ul>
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
