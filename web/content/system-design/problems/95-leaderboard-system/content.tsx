import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Total players", calculation: "Given (assumption documented in value)", value: "100M" },
  { metric: "Active players per leaderboard", calculation: "Given (assumption documented in value)", value: "10M" },
  { metric: "Score updates / sec (peak)", calculation: "From Score updates / day ÷ 86400 (+ peak factor in value)", value: "100K" },
  { metric: "Top-K queries / sec", calculation: "From Top-K queries / day ÷ 86400 (+ peak factor in value)", value: "50K" },
  { metric: "Rank lookup queries / sec", calculation: "From Rank lookup queries / day ÷ 86400 (+ peak factor in value)", value: "200K" },
  { metric: "Leaderboards (total)", calculation: "Given", value: "~1,000" },
  { metric: "Memory per leaderboard", calculation: "Given", value: "~1.5 GB" },
];

const faultToleranceRows = [
  { technique: "Redis persistence", application: "RDB snapshots + AOF → recover on restart" },
  { technique: "Redis Cluster", application: "3 masters + 3 replicas; auto-failover" },
  { technique: "Rebuild from Kafka", application: "If Redis lost → replay score events → rebuild leaderboard" },
  { technique: "Read replicas", application: "Separate read replicas for top-K (heavy read load)" },
  { technique: "Leaderboard rotation", application: "Weekly reset → archive to PostgreSQL → DEL key" },
];

const redisSortedSet = `ZADD lb:weekly {score} {user_id}           → O(log N) insert/update
ZREVRANK lb:weekly {user_id}               → O(log N) get user's rank
ZREVRANGE lb:weekly 0 99 WITHSCORES        → O(log N + K) top K
ZINCRBY lb:weekly {delta} {user_id}        → O(log N) atomic increment
ZREVRANGE lb:weekly rank-5 rank+5          → O(log N + K) neighbors

Internal: Skip List — balanced probabilistic data structure
  10M members: ~20 operations per query (log₂(10M) ≈ 23)
  Each operation: ~1µs → total: ~20µs per query
  Memory: ~1.5 GB for 10M entries (key + score + overhead)`;

const tieBreaking = `Problem: Two users have score=1000 → who ranks higher?
Rule: Earlier achievement = higher rank

Implementation: Encode timestamp into the score
  score_key = score × 10^10 + (MAX_TIMESTAMP - actual_timestamp)

Example (MAX_TIMESTAMP = 9999999999, must be < 10^10 so it never
         disturbs the score ordering):
  User A: score=1000 at t=100 → key = 1000_0000000000 + 9999999899
  User B: score=1000 at t=200 → key = 1000_0000000000 + 9999999799
  User A's key > User B's key → User A ranks higher ✓`;

const scaling = `Approach 1: Single Redis Sorted Set (recommended up to ~100M)
  100M × 150 bytes = 15 GB → fits in single large Redis instance
  All operations still O(log N) ≈ O(27)

Approach 2: Sharded by Score Range (for > 100M)
  Shard 0: scores 0-999 → Redis instance 0
  Shard N: scores 9000-9999 → Redis instance N
  Top-K: query highest shard → get top from that shard
  Rank: sum counts in all higher shards + ZREVRANK within shard

Approach 3: Fenwick Tree / Binary Indexed Tree (for percentile rank)
  Score range [0, MAX_SCORE] → array of counts
  rank(score) = prefix_sum(MAX_SCORE) - prefix_sum(score)
  O(log S) where S = max score range, regardless of user count`;

const leaderboardRotation = `Problem: At midnight, rotate weekly leaderboard

Naive approach (WRONG):
  At 00:00:
    1. ZRANGEBYSCORE → snapshot top 10K to PostgreSQL
    2. DEL lb:weekly
    3. New week begins
  Race: score update arrives between step 1 and 2 → lost forever

Correct approach: Key rotation with grace period ⭐
  Leaderboard key includes time bucket: lb:weekly:2026-W11
  At 00:00:
    1. Update "current week" pointer: SET current_lb_week "2026-W12"
    2. All NEW scores go to lb:weekly:2026-W12
    3. Background job: snapshot old to PostgreSQL
    4. After snapshot confirmed: DEL old key
  ✓ No race: "current week" atomically switches with SET`;

const leaderboardApi = `# Score updates
POST /api/leaderboard/{lb_id}/score
{ "user_id": "u_123", "score_delta": 50 }

# Read operations
GET /api/leaderboard/{lb_id}/top?k=100            → Top K players
GET /api/leaderboard/{lb_id}/rank/{user_id}        → User's rank + score
GET /api/leaderboard/{lb_id}/around/{user_id}?n=10 → 10 above + 10 below
GET /api/leaderboard/{lb_id}/friends/{user_id}     → Rank among friends
GET /api/leaderboard/{lb_id}/percentile/{user_id}  → "Top 5%" info

# Historical
GET /api/leaderboard/{lb_id}/history?date=2026-03-01 → Archived standings`;

const dbSchema = `-- PostgreSQL (Historical Snapshots)
CREATE TABLE leaderboard_snapshots (
    leaderboard_id TEXT,
    snapshot_date  DATE,
    rank           INT,
    user_id        UUID,
    score          BIGINT,
    PRIMARY KEY (leaderboard_id, snapshot_date, rank)
);

-- Redis (Active Leaderboard)
-- ZADD lb:weekly:game1 {score_with_tiebreak} {user_id}
-- HSET user:display:{user_id} name "Alice" avatar_url "..." level 42`;

const whyRedisWins = `| Solution | Top-K | User Rank | Update | Memory | Complexity |
|---|---|---|---|---|---|---|
| MySQL ORDER BY score | O(N log N) | O(N) | O(log N) | Disk | High |
| Redis Sorted Set ⭐ | O(log N + K) | O(log N) | O(log N) | RAM | Low |
| Fenwick Tree | O(S) | O(log S) | O(log S) | RAM | Medium |
| Pre-computed ranks | O(1) | O(1) | O(N) recompute | RAM | High |

Redis Sorted Set wins because:
  1. O(log N) for ALL operations — no trade-offs
  2. Built-in ZREVRANK for instant rank lookup
  3. ZREVRANGE for top-K in one command
  4. ZINCRBY for atomic score updates
  5. Fits in memory for realistic user counts (100M = 15 GB)`;



const kafkaEventDesign = `Topic: leaderboard_system-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "leaderboard_system-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: leaderboard_system-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Leaderboard System: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "95-leaderboard-system",
  category: "data-analytics",
  difficulty: "medium",
  companies: ["Sony","Microsoft","Apple","Riot Games"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["13-redis-patterns-for-interview-systems","09-sharding-and-partitioning","12-caching-patterns-and-invalidation","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "95-leaderboard-system",
  "targetLevel": "staff",
  "preamble": {
    "prompt": "Design Leaderboard System.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Redis sorted sets, Rank queries, Sharded leaderboards?",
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
      "Redis sorted sets",
      "Rank queries",
      "Sharded leaderboards",
      "Time-scoped boards",
      "Tie-breaking",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Full catalog/search infrastructure (#12)",
      "Payment checkout flow (#24)",
      "Fraud and abuse ML pipelines"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for leaderboard system in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Redis sorted sets?",
      "answer": "Redis sorted sets: Redis ZSET for top-K (O(log N) update). Shard by game/board_id; merge for global board periodically. Tie-break: earliest timestamp wins (composite score = score + time fraction). For massive scale, approximate top-K with Count-Min + heap refinement.",
      "level": "senior"
    },
    {
      "question": "How would you design rank queries?",
      "answer": "rank queries: When designing rank queries in leaderboard system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare rank queries to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design sharded leaderboards?",
      "answer": "sharded leaderboards: shard by tenant_id or hash(key); virtual nodes for even spread. RF=3, W=2 R=2 for strong quorum reads. Active-passive multi-region first; active-active needs conflict strategy. Automate failover with health checks + DNS/connection drain. State RPO/RTO explicitly in the design review.",
      "level": "senior"
    },
    {
      "question": "How would you design time-scoped boards?",
      "answer": "time-scoped boards: When designing time-scoped boards in leaderboard system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare time-scoped boards to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design tie-breaking?",
      "answer": "tie-breaking: Redis ZSET for top-K (O(log N) update). Shard by game/board_id; merge for global board periodically. Tie-break: earliest timestamp wins (composite score = score + time fraction). For massive scale, approximate top-K with Count-Min + heap refinement.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core leaderboard system flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Leaderboard System",
  order: 95,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Real-time global leaderboard</strong> showing top-K users by score</li>
          <li><strong>User can query their own rank</strong> among millions of players</li>
          <li><strong>Update scores in real time</strong> (increment, set, decay)</li>
          <li><strong>Multiple leaderboards</strong>: daily, weekly, seasonal, all-time, per-game-mode</li>
          <li><strong>Friends leaderboard</strong>: rank among friends only</li>
          <li><strong>Historical leaderboards</strong>: view past week/season final standings</li>
          <li><strong>Tie-breaking</strong>: same score → earlier achievement time ranks higher</li>
          <li><strong>Percentile ranking</strong>: "You are in the top 5% of all players"</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Top-K query &lt; 10ms; rank lookup &lt; 50ms</li>
          <li><strong>High Write Throughput</strong>: 100K score updates/sec during peak</li>
          <li><strong>Consistency</strong>: Eventual consistency OK (1-2 second delay acceptable)</li>
          <li><strong>Scalability</strong>: 100M+ players per leaderboard</li>
          <li><strong>Availability</strong>: 99.99%: leaderboard is core game feature</li>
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
            <h3>Redis Sorted Set: Core Data Structure</h3>
            <CodeBlock language="text" code={redisSortedSet} />
          </section>

          <section>
            <h3>Tie-Breaking Mechanism</h3>
            <CodeBlock language="text" code={tieBreaking} />
          </section>

          <section>
            <h3>Scaling Beyond 100M Members</h3>
            <CodeBlock language="text" code={scaling} />
          </section>

          <section>
            <h3>Friends Leaderboard</h3>
            <p>Fetch all friend IDs from social graph, ZSCORE lb:weekly {"{friend_id}"} for each friend (pipelined), sort in application. Cost: O(F) where F = friend count.</p>
          </section>

          <section>
            <h3>Percentile Rank at Scale</h3>
            <p>Approach 1: ZCARD + ZREVRANK (exact, two Redis calls). Approach 2: Maintain 1000 score buckets, each tracking count. percentile = sum(buckets above user's score) / total_users. O(1) lookup, refreshed every 1 minute.</p>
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
            <CodeBlock language="http" code={leaderboardApi} />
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
          <CodeBlock language="sql" code={dbSchema} />
          <section>
            <h3>Kafka (Score Events)</h3>
            <CodeBlock language="text" code={`Topic: score-events
  Key: user_id
  Value: { "lb_id": "weekly:game1", "user_id": "u_123", "delta": 50,
           "new_score": 1250, "timestamp": "..." }`} />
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
          <ContentTable headers={["Technique", "Application"]} rows={faultToleranceRows} />

          <section>
            <h3>Leaderboard Rotation: Race Condition</h3>
            <CodeBlock language="text" code={leaderboardRotation} />
          </section>

          <section>
            <h3>Cache Stampede</h3>
            <p>Many users request top-K simultaneously. Solution: Read from Redis replicas (eventual consistency OK). If Redis master fails → replica promotes in ~seconds.</p>
          </section>

          <section>
            <h3>Score Tampering</h3>
            <p>Server validates scores (never trust client-submitted scores). Anti-cheat: anomaly detection (score increase too fast → flag + review).</p>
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
            <h3>Score Decay</h3>
            <p>Inactive players sit at top forever → leaderboard feels stale. Solutions: Separate leaderboards with time windows (weekly resets), daily decay job (ZINCRBY), or recency-weighted score.</p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Explain Redis sorted set (ZADD/ZREVRANK) as the canonical leaderboard structure for O(log N) updates.</li>
              <li>Cover sharded leaderboards for global vs friends vs weekly scopes.</li>
              <li>Discuss approximate rank at billion-player scale via HyperLogLog or bucketed tiers.</li>
              <li>Mention async score updates from game events via queue — don&apos;t block gameplay on leaderboard write.</li>
              <li>Cover tie-breaking policy (timestamp, user_id) and state it explicitly.</li>
              <li>Common pitfall: SQL ORDER BY on every read — relational DB cannot serve real-time global rankings at scale.</li>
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
            <h3>Why Redis Sorted Set Wins</h3>
            <CodeBlock language="text" code={whyRedisWins} />
          </section>

          <section>
            <h3>Multi-Game, Multi-Region at Scale</h3>
            <p>2,500 leaderboards × 1.5 GB avg = 3.75 TB. Won't fit in single Redis cluster. Solution: Shard by leaderboard_id (consistent hashing). Hot leaderboards (&gt; 1M active): dedicated Redis shard. Cold (&lt; 100K): shared.</p>
          </section>

          <section>
            <h3>Percentile at 1B+ Players</h3>
            <p>Score Histogram: 1000 buckets × 8 bytes = 8 KB. Accuracy ±0.1%. Update: decrement old bucket, increment new. Precompute prefix sums → O(1) lookup. This is how games like Candy Crush show "Top 5%" without 15 GB Redis sorted sets.</p>
          </section>
        </div>
      ),
    },
  ],
};
