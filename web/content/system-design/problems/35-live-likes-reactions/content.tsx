import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Peak Reactions / sec (viral live event)", calculation: "From Peak Reactions / day ÷ 86400 (+ peak factor in value)", value: "1,000,000" },
  { metric: "Avg Reactions / sec", calculation: "From Avg Reactions / day ÷ 86400 (+ peak factor in value)", value: "50,000" },
  { metric: "Reaction Record Size", calculation: "Derived", value: "50 bytes (user_id + content_id + type)" },
  { metric: "Write Throughput (Peak)", calculation: "Given (peak load assumption)", value: "50 MB/s" },
  { metric: "Active Live Events", calculation: "Derived", value: "10,000" },
  { metric: "Reactions per Event (Avg)", calculation: "Given (typical workload assumption)", value: "100,000" },
];

const dbComparisonHeaders = ["Approach", "Latency", "Accuracy", "Durability", "Best For"];
const dbComparisonRows = [
  { "Approach": "Redis HINCRBY ⭐", "Latency": "< 1 ms", "Accuracy": "Exact in Redis memory", "Durability": "Volatile (syncs periodically)", "Best For": "Real-time viewer display updates" },
  { "Approach": "Cassandra COUNTER", "Latency": "~5 ms", "Accuracy": "Exact", "Durability": "Highly durable", "Best For": "Persistent aggregate history" },
  { "Approach": "Flink window aggregation", "Latency": "1-5 sec window", "Accuracy": "Exact within window", "Durability": "Highly durable output", "Best For": "Complex analytics (region, time)" },
  { "Approach": "HyperLogLog (HLL)", "Latency": "< 1 ms", "Accuracy": "~0.81% error rate", "Durability": "Volatile", "Best For": "Unique reactor count (approximate)" }
];

const hotCounterExplanation = `Layer 1 — Redis (real-time, approximate):
  HINCRBY reaction_count:{content_id} heart 1
  HINCRBY reaction_count:{content_id} laugh 1
  
  Reads: HGETALL reaction_count:{content_id} → {heart: 15234, laugh: 3421}
  - Redis handles 1M+ INCR/sec easily (single-threaded atomic operations in memory).

Layer 2 — Cassandra (persistent, exact):
  Kafka consumer batches reactions every 5 seconds.
  Batch write to Cassandra:
    INSERT INTO reactions (content_id, user_id, type, timestamp) ...
  Update aggregate counts:
    UPDATE reaction_counts SET count = count + batch_size WHERE content_id = ?;
  
  5-second eventual consistency is completely invisible to users.`;

const fastDedupCode = `Fast dedup check in Redis:
  SADD reacted:{content_id} {user_id}
  If SADD returns 0 → already reacted → update type (toggle) instead of increment.

Persistent dedup in Cassandra:
  PRIMARY KEY (content_id, user_id) → natural dedup on upsert.`;

const realTimeBroadcastCode = `For live streams with millions of viewers, don't broadcast individual reactions:
- Every 500ms, aggregate reactions received in that window:
    { "heart": +342, "laugh": +89, "wow": +23 }
- Broadcast ONE message with deltas to all WebSocket clients.
- Client-side: Smoothly animate counters incrementing by the delta, and trigger a random sample of 5 floating emojis (rather than rendering all 342).`;

const reactApiCode = `POST /api/v1/reactions
{
  "content_id": "post-123",
  "type": "heart"
}
→ Response: 200 OK
{
  "current_counts": { "heart": 15235, "laugh": 3421 }
}`;

const removeApiCode = `DELETE /api/v1/reactions?content_id=post-123
→ Response: 200 OK`;

const getCountsApiCode = `GET /api/v1/reactions/counts?content_id=post-123
→ Response: 200 OK
{
  "heart": 15234,
  "laugh": 3421,
  "wow": 892,
  "total": 19547
}`;

const wsPushCode = `// Server pushes deltas over WebSocket every 500ms:
{
  "type": "reaction_update",
  "content_id": "live-456", 
  "deltas": { "heart": 342, "laugh": 89 },
  "total": 1523400
}`;

const cassandraReactionsSchema = `-- Individual user reactions for persistence and dedup
CREATE TABLE user_reactions (
    content_id  UUID,
    user_id     UUID,
    type        TEXT,       -- heart, laugh, wow, sad, angry
    created_at  TIMESTAMP,
    PRIMARY KEY (content_id, user_id)
);

-- Persisted aggregate reaction counts
CREATE TABLE reaction_counts (
    content_id  UUID PRIMARY KEY,
    heart       COUNTER,
    laugh       COUNTER,
    wow         COUNTER,
    sad         COUNTER,
    angry       COUNTER,
    total       COUNTER
);`;

const toggleRaceCode = `User rapidly clicks: Like → Unlike → Like (within 100ms)

Expected arrival order:
  T=0ms:  LIKE received → SADD reacted:{cid} user-1 → returns 1 → HINCRBY heart +1
  T=30ms: UNLIKE received → SREM reacted:{cid} user-1 → returns 1 → HINCRBY heart -1
  T=60ms: LIKE received → SADD reacted:{cid} user-1 → returns 1 → HINCRBY heart +1
  Result: heart count is +1 (correct)

What if network delays reverse arrival order?
  T=0ms:  UNLIKE arrives first → SREM user-1 → returns 0 (not in set) → no decrement
  T=30ms: LIKE arrives → SADD user-1 → returns 1 → HINCRBY heart +1
  T=60ms: LIKE (second) arrives → SADD user-1 → returns 0 (already in) → no increment
  Result: heart count is +1. Redis SET structures resolve idempotency naturally.`;

const hotKeyScaleCode = `Problem: content_id "super-bowl-2026" → 1M reactions/sec hitting ONE Redis node.

Solutions:
1. In-Memory In-Process Aggregation (Reaction Service):
   - Buffer reactions in service memory for 100ms.
   - Send a single batch HINCRBY with cumulative counts (e.g. +342).
   - Reduces 1M write commands to ~200 Redis ops/sec across 20 nodes.

2. Sharded Sub-Counters:
   - Split single count key into N sharded keys:
     reaction_count:{cid}:0, reaction_count:{cid}:1, ..., reaction_count:{cid}:7
   - Query: SUM across all 8 sub-counters.

3. Local Redis Sidecars with Write-Behind:
   - Accept writes into local host Redis instances.
   - Background tasks sync accumulated deltas to the central cluster.`;

const dedupMemoryCode = `Problem: SADD reacted:{content_id} stores all user_ids.
- 50M unique users × 16 bytes (UUID) = 800 MB memory for one post.

Solutions:
1. Bloom Filters ⭐:
   - Use ~15 bits per element.
   - 50M elements × 15 bits = 93 MB (88% memory reduction).
   - Trade-off: ~1% false-positive rate (some clicks are dropped, which is fine for reactions).

2. TTL cleanup:
   - Set TTL to 24h. Old historical events fall back to Cassandra checks.

3. Split-Tier checking:
   - Use Redis dedup exclusively for active live streams. 
   - Static post reactions run queries directly against Cassandra.`;



const kafkaEventDesign = `Topic: live_likes_reactions-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "live_likes_reactions-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: live_likes_reactions-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design Live Likes & Reactions: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "35-live-likes-reactions",
    category: "realtime-systems",
  difficulty: "medium",
  companies: ["Meta","ByteDance","Twitter","LinkedIn"],
  relatedConcepts: ["31-system-design-interview-patterns","13-redis-patterns-for-interview-systems","03-network-protocols-http-grpc-websocket-dns","09-sharding-and-partitioning"],
  seniorDepth: {
  "slug": "35-live-likes-reactions",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Design Live Likes & Reactions.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: High-throughput write aggregation, Buffered counters, WebSocket broadcast?",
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
      "High-throughput write aggregation",
      "Buffered counters",
      "WebSocket broadcast",
      "Animation sync",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Full ML ranking model training pipeline",
      "Direct messaging / chat (#07)",
      "Ad insertion and monetization"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for live likes reactions in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design High-throughput write aggregation?",
      "answer": "High-throughput write aggregation: When designing high-throughput write aggregation in live likes reactions, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare high-throughput write aggregation to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design buffered counters?",
      "answer": "buffered counters: When designing buffered counters in live likes reactions, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare buffered counters to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design WebSocket broadcast?",
      "answer": "WebSocket broadcast: shard gateways by user_id hash; sticky sessions or shared pub/sub for cross-node delivery. Heartbeat 30s, offline TTL 2.5× interval. Per-conversation sequence numbers for ordering + gap fetch. Offline: persist to inbox queue, push on reconnect. Group fan-out: write once to Kafka, N delivery workers.",
      "level": "senior"
    },
    {
      "question": "How would you design animation sync?",
      "answer": "animation sync: When designing animation sync in live likes reactions, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare animation sync to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For live likes reactions: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core live likes reactions flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design Live Likes & Reactions",
  order: 35,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>React to content</strong>: Allow users to emit live reactions (❤️ 😂 😮 😢 😡) to posts, videos, or active live streams.</li>
          <li><strong>Real-time count</strong>: Display reaction counts that update instantly for all active viewers.</li>
          <li><strong>Reaction animations</strong>: Render floating reaction emojis on live streaming screens in real-time.</li>
          <li><strong>Toggle reactions</strong>: Allow users to change or withdraw their reaction instantly.</li>
          <li><strong>Aggregate totals</strong>: Show the cumulative total counts grouped per reaction type (e.g., 1.2K ❤️, 300 😂).</li>
          <li><strong>Deduplication</strong>: Restrict every user to exactly one reaction per content item.</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Ultra-Low Latency</strong>: Broadcast reactions to all viewers globally within 1 second.</li>
          <li><strong>Extreme Scale & Throughput</strong>: Handle 1M+ reactions per second during peak viral streams (e.g., Super Bowl, live concerts).</li>
          <li><strong>Eventual Consistency</strong>: Display aggregate counts can lag by a few seconds; approximate counters are perfectly acceptable.</li>
          <li><strong>High Availability</strong>: 99.99% availability since reactions are core engagement indicators.</li>
          <li><strong>Idempotency</strong>: Ensure accidental double clicks or retry requests do not duplicate reaction counts.</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
          <CapacityTable rows={capacityRows} />
          <CodeBlock language="text" code={`I/O and Bandwidth Calculations:
- Ingestion Bandwidth (Peak): 1,000,000 reactions/sec × 50 bytes = 50 MB/s incoming bandwidth.
- Daily Aggregate Counts:
  - 10,000 active events × 100,000 reactions = 1 Billion reactions recorded per day.
  - 1 Billion × 50 bytes = 50 GB storage space needed per day (raw persistence).`} />
        </div>
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            Reactions are submitted via a fast POST path to stateless <strong>Reaction Services</strong> which validate and record events in memory. 
            Simultaneously, events stream into a <strong>Kafka</strong> partition pipeline. <strong>Reaction Aggregators</strong> batch and publish updates to <strong>Redis Pub/Sub</strong> 
            every 500ms. Stateful <strong>WebSocket Gateways</strong> receive updates and broadcast batched delta animations to all viewers.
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
            <h3>1. The Hot Counter Aggregation Path ⭐</h3>
            <p>
              Under viral conditions, issuing direct database updates (e.g., <code>UPDATE counters SET count = count + 1</code>) 
              will lock rows and immediately crash the database. We implement a hybrid, tiered storage solution:
            </p>
            <CodeBlock language="text" code={hotCounterExplanation} />
          </section>

          <section>
            <h3>2. Deduplication Mechanisms</h3>
            <p>
              To maintain the "one reaction per user per content" rule, the system checks and dedups writes at two distinct levels:
            </p>
            <CodeBlock language="text" code={fastDedupCode} />
          </section>

          <section>
            <h3>3. Real-Time Broadcast & Batching</h3>
            <p>
              Broadcasting 1M individual messages/sec to WebSocket connections will overload client browsers and network pipes. 
              We batch updates using delta frames:
            </p>
            <CodeBlock language="text" code={realTimeBroadcastCode} />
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
            <h3>1. React to Content</h3>
            <CodeBlock language="http" code={reactApiCode} />
          </section>

          <section>
            <h3>2. Remove Reaction</h3>
            <CodeBlock language="http" code={removeApiCode} />
          </section>

          <section>
            <h3>3. Retrieve Reaction Counts</h3>
            <CodeBlock language="http" code={getCountsApiCode} />
          </section>

          <section>
            <h3>4. WebSocket Live Updates</h3>
            <CodeBlock language="json" code={wsPushCode} />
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
            <h3>Redis Structure</h3>
            <CodeBlock language="text" code={`# Real-time reaction counts stored in a Hash structure
Key:   reaction_count:{content_id}
Type:  Hash
Fields: { "heart": 15234, "laugh": 3421, "angry": 88 }

# Dedup tracking set
Key:   reacted:{content_id}
Type:  Set (or Bloom Filter)
TTL:   24 hours for live streams`} />
          </section>

          <section>
            <h3>Cassandra Schema Design</h3>
            <CodeBlock language="sql" code={cassandraReactionsSchema} />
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
          <ContentTable
            headers={["Concern Scenario", "Mitigation Strategy"]}
            rows={[
              { "Concern Scenario": "Redis Cluster Node Outage", "Mitigation Strategy": "Redis Cluster employs primary-standby failover. If memory is lost, counts can be completely reconstructed by executing aggregate count jobs on Cassandra." },
              { "Concern Scenario": "Double Counting / Retries", "Mitigation Strategy": "Checked atomically using SADD in Redis. Cassandra inserts are fully idempotent since primary keys naturally overwrite duplicate rows." },
              { "Concern Scenario": "Kafka Consumer Backlog", "Mitigation Strategy": "Persistent database records may experience brief lag, but real-time client traffic continues uninterrupted via Redis memory." }
            ]}
          />

          <section>
            <h3>1. Toggle Reaction Race Conditions ⭐</h3>
            <p>
              If a user rapidly taps Like, Unlike, and Like again, out-of-order packet delivery could corrupt the count. 
              We leverage Redis set idempotency to defend the state:
            </p>
            <CodeBlock language="text" code={toggleRaceCode} />
          </section>

          <section>
            <h3>2. Viral Hot Keys (1M+ events on a single stream) ⭐</h3>
            <p>
              When 1M users react to a single stream, all traffic hits a single Redis node partition. We prevent node saturation:
            </p>
            <CodeBlock language="text" code={hotKeyScaleCode} />
          </section>

          <section>
            <h3>3. Redis Deduplication Set Memory Exhaustion ⭐</h3>
            <p>
              Storing 50M user IDs in a Redis set consumes ~800MB per event, causing rapid cluster memory exhaustion. 
              We solve this memory bottleneck:
            </p>
            <CodeBlock language="text" code={dedupMemoryCode} />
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
            <h3>Count Display Formatting & User Perception</h3>
            <p>
              Since numbers above 1K are shortened (e.g. 15.2K, 1.5M), minor discrepancies between Redis counts and Cassandra 
              persisted counts are completely invisible to users. This permits us to prioritize eventual consistency 
              and in-memory aggregation over heavy transactional write architectures.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>State the throughput mismatch: 1M reactions/sec in during a viral stream, but viewers only need batched counter updates every 500ms.</li>
              <li>Propose tiered counters: Redis HINCRBY for real-time display, Kafka → Cassandra for durable persistence with 5-second batching.</li>
              <li>Enforce one-reaction-per-user via Redis SADD dedup; switch to Bloom filters when dedup sets exceed memory on mega-streams.</li>
              <li>Broadcast delta frames (<code>{"{heart: +342, laugh: +89}"}</code>) over WebSocket, not individual reaction events to every viewer.</li>
              <li>Shard hot counter keys across N sub-counters when a single Redis node becomes the bottleneck for one content ID.</li>
              <li>Accept eventual consistency — formatted counts (15.2K) hide small discrepancies between Redis and Cassandra.</li>
              <li>Handle toggle races with set-based idempotency: SADD/SREM semantics resolve out-of-order Like/Unlike packets naturally.</li>
              <li>Common pitfall: fanning out every individual reaction emoji to millions of WebSocket clients — the broadcast layer collapses first.</li>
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
            <h3>1. Write Path Tiering (Speed vs Durability)</h3>
            <p>
              Writing every transaction synchronously to disk at 1M/sec is structurally impossible. We trade off absolute 
              synchronous durability for highly responsive in-memory writes. If a collector crash occurs, up to 5 seconds 
              of transient counts might be lost, but the system stays fast and operational.
            </p>
          </section>

          <section>
            <h3>2. Counter Implementation Architectures</h3>
            <ContentTable
              headers={dbComparisonHeaders}
              rows={dbComparisonRows}
            />
          </section>
        </div>
      ),
    },
  ],
};
