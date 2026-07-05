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



const kafkaEventDesign = `Topic: reactions
  Partitions: 128
  Partition key: content_id (all reactions for one stream land on one partition)
  Retention: 24 hours (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer (enable.idempotence=true)
  Event: { event_id, user_id, content_id, type: "heart"|"laugh"|..., action: "add"|"remove", timestamp }

Consumer groups:
  1. aggregator — 500ms tumbling window, batch deltas, publish to Redis Pub/Sub
  2. db-writer — batch INSERT into Cassandra every 5 seconds
  3. analytics — sink to ClickHouse

Sync path: validate → Redis dedup + HINCRBY → publish event → return ACK (< 50ms)
Async path: aggregator batches deltas for WebSocket broadcast; db-writer persists
DLQ: reactions-dlq after 3 retries; alert when consumer lag > 10s`;

const animationSyncCode = `Problem: 1M viewers each sending a reaction creates 1M floating emoji renders/sec.

Client-side sampling:
  Server sends delta: { "heart": +342, "laugh": +89 }
  Client picks 5 random emojis from the delta pool to animate
  Counter still increments by the full delta (+342)

Server-side sampling (optional):
  Aggregator includes a "sample" array of 10 user_ids for avatar bubbles
  Remaining count shown as "+332 others reacted"

Timing:
  Aggregator publishes every 500ms (matches diagram)
  Client interpolates counter increments smoothly over the 500ms window
  WebSocket message includes server timestamp for drift correction`;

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
    "arch25": "Cover the write/broadcast mismatch: 1M reactions/sec in, but viewers only need 500ms batched deltas. Redis HINCRBY + Kafka aggregator is the core loop.",
    "arch50": "Add WebSocket gateway scaling, hot key sharding, and Bloom filter dedup for mega-streams.",
    "arch75": "Staff: animation sampling, toggle race handling, and cost of 50 GB/day reaction storage."
  },
  "preamble": {
    "prompt": "Design a live reaction system for streaming events. Viewers tap emoji reactions during a live stream, see counts update in real time, and watch floating reaction animations on screen.",
    "clarifyingQuestions": [
      {
        "question": "Is this for live streams only, or also static posts?",
        "why": "Live streams have a WebSocket broadcast path and much higher peak throughput than static posts."
      },
      {
        "question": "Do we broadcast every individual reaction, or just count updates?",
        "why": "1M individual emoji events/sec will melt the WebSocket layer. Batched deltas every 500ms is the realistic path."
      },
      {
        "question": "Can a user change their reaction type (heart to laugh)?",
        "why": "Toggle semantics need SADD/SREM idempotency, not just INCR."
      },
      {
        "question": "How many concurrent viewers on a peak stream?",
        "why": "10M viewers × 1 reaction each in 10 seconds = 1M reactions/sec. That drives the entire aggregation design."
      }
    ],
    "inScope": [
      "High-throughput reaction ingestion (1M+/sec)",
      "Buffered counter aggregation (500ms windows)",
      "WebSocket broadcast of batched deltas",
      "Floating emoji animation sync",
      "Per-user dedup (one reaction per content item)"
    ],
    "outOfScope": [
      "Static post likes at celebrity scale (see #42 Like Count)",
      "Full ML ranking model training pipeline",
      "Direct messaging / chat",
      "Ad insertion and monetization"
    ],
    "assumptions": [
      "Peak 1M reactions/sec during viral streams (Super Bowl scale)",
      "Aggregate counts can lag 1-5 seconds; formatted display (1.2K) hides drift",
      "99.99% availability; reaction loss during aggregator crash is acceptable for seconds"
    ]
  },
  "probes": [
    {
      "question": "Why not write every reaction directly to the database?",
      "answer": "At 1M reactions/sec, even Cassandra struggles with individual row inserts at that rate. Redis HINCRBY handles 1M+ atomic increments/sec in memory. The aggregator batches Kafka events into 500ms windows, publishes one delta per content_id to WebSocket clients, and flushes to Cassandra every 5 seconds. You trade synchronous durability for sub-second viewer experience.",
      "level": "senior"
    },
    {
      "question": "How does the 500ms aggregation window work?",
      "answer": "The Reaction Aggregator (Flink or custom worker) consumes Kafka, groups by content_id in a 500ms tumbling window, and sums deltas: {heart: +342, laugh: +89}. One message goes to Redis Pub/Sub channel reactions:{content_id}. WebSocket gateways subscribed to that channel push to all viewers. Viewers animate 5 sample emojis from the delta, not all 342.",
      "level": "senior"
    },
    {
      "question": "How do you scale WebSocket gateways for 10M viewers?",
      "answer": "Each gateway holds ~100K connections (diagram assumption). You need ~100 gateway instances for 10M viewers. Gateways subscribe to Redis Pub/Sub per content_id they serve. Sticky routing by content_id at the L7 LB groups viewers of the same stream onto gateways that already hold the subscription. Cross-gateway fan-out uses Pub/Sub, not point-to-point.",
      "level": "senior"
    },
    {
      "question": "What happens when a user rapidly toggles heart → unlike → heart?",
      "answer": "Redis SET semantics handle out-of-order packets. SADD on like returns 1 → INCR. SREM on unlike returns 1 → DECR. Second SADD returns 1 again → INCR. Final state: heart +1. The SET membership is the source of truth for whether the user reacted, not the order of arrival. Cassandra upsert on PRIMARY KEY (content_id, user_id) provides durable dedup.",
      "level": "staff"
    },
    {
      "question": "How do you handle dedup memory on a stream with 50M unique reactors?",
      "answer": "Redis SET at 16 bytes per UUID = 800 MB per stream. Switch to Bloom filter at ~93 MB (15 bits/element, 1% false positive). False positives drop a tiny fraction of reactions, invisible when count shows 1.2K. TTL the dedup key at 24h after stream ends. Static post reactions query Cassandra directly.",
      "level": "staff"
    },
    {
      "question": "What breaks first at 10× reaction traffic?",
      "answer": "The single Redis hash key reaction_count:{content_id} becomes a hot key. One node handles all HINCRBYs. Fix: shard into sub-hashes or buffer in the Reaction Service (accumulate 100ms locally, send one batch HINCRBY). Monitor per-key QPS and auto-promote when a stream crosses 100K reactions/sec on one node.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MVP (low-traffic streams)",
      "description": "Single Reaction Service writes to Redis and PostgreSQL synchronously. WebSocket gateway pushes individual reaction events. Works for streams under 10K viewers.",
      "components": [
        "Monolith Reaction Service",
        "PostgreSQL",
        "Redis",
        "WebSocket gateway (single instance)"
      ],
      "trigger": "Stream hits 50K viewers; individual WebSocket broadcasts saturate gateway CPU"
    },
    {
      "phase": "Phase 2 — Aggregation layer (100K–1M viewers)",
      "description": "Add Kafka + Reaction Aggregator with 500ms windows. Cassandra replaces PostgreSQL for reaction rows. Redis Pub/Sub feeds WebSocket gateways batched deltas.",
      "components": [
        "Kafka (reactions topic)",
        "Reaction Aggregator (500ms windows)",
        "Cassandra (user_reactions, reaction_counts)",
        "Redis Pub/Sub + WebSocket gateway pool"
      ],
      "trigger": "Viral stream hits 1M reactions/sec; single Redis hash key saturates one node"
    },
    {
      "phase": "Phase 3 — Mega-stream scale (10M+ viewers)",
      "description": "Hot key sharding, Bloom filter dedup, in-process write batching at Reaction Service, client-side animation sampling.",
      "components": [
        "Sharded Redis counters",
        "Bloom filter dedup",
        "100+ WebSocket gateway instances",
        "ClickHouse analytics"
      ],
      "trigger": "Multiple concurrent mega-streams exceed Redis memory for dedup SETs"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Reaction ACK p99 latency",
        "target": "< 50ms",
        "rationale": "User taps emoji and expects instant feedback; Redis HINCRBY + SADD is sub-ms"
      },
      {
        "metric": "Broadcast freshness",
        "target": "< 1 second end-to-end",
        "rationale": "500ms aggregation window + Pub/Sub + WebSocket push"
      },
      {
        "metric": "Reaction service availability",
        "target": "99.99%",
        "rationale": "Core engagement during live events"
      },
      {
        "metric": "Cassandra write lag",
        "target": "< 10s consumer lag",
        "rationale": "Redis is current for display; Cassandra catches up async"
      }
    ],
    "incidents": [
      {
        "scenario": "Super Bowl halftime reaction spike",
        "detection": "Per-key Redis QPS on reaction_count:{content_id} exceeds 100K/sec; gateway connection count near limit",
        "mitigation": "Enable in-process batching; shard counter hash; scale WebSocket gateway pool horizontally"
      },
      {
        "scenario": "Aggregator crash mid-stream",
        "detection": "WebSocket clients stop receiving deltas; Kafka consumer lag grows",
        "mitigation": "Restart aggregator from last Flink checkpoint; up to 500ms of deltas may replay (idempotent HINCRBY absorbs duplicates)"
      },
      {
        "scenario": "Redis dedup SET memory exhaustion",
        "detection": "Redis memory alert on reacted:{content_id} keys exceeding 500 MB",
        "mitigation": "Switch stream to Bloom filter dedup; TTL old stream keys after event ends"
      }
    ],
    "costDrivers": [
      "Reaction storage: 1B reactions/day × 50B = 50 GB/day in Cassandra",
      "WebSocket gateway compute: ~100 instances for 10M concurrent viewers",
      "Kafka throughput: 1M events/sec peak, 50 MB/s ingestion bandwidth"
    ],
    "multiRegion": "Live streams are region-local for latency. Deploy Reaction Service + gateways in the region closest to the event CDN edge. Cross-region only for analytics aggregation into ClickHouse."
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
        <>
          <p>Scope live reactions with your interviewer: real-time broadcast, per-user dedup, and whether floating emoji animations are required for this round.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: distinguish this from #42 (static celebrity like counts) — here latency to every viewer matters more than audit-grade accuracy.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel mb-4">
            <p className="text-sm">
              <strong>Essential for live streams</strong> — real-time reaction broadcast and sub-second counts.
              Static post like counts at celebrity scale: <strong>#42 Like Count (High Profile)</strong>.
            </p>
          </div>
        <ul>
          <li><strong>React to content</strong>: Allow users to emit live reactions (❤️ 😂 😮 😢 😡) to posts, videos, or active live streams.</li>
          <li><strong>Real-time count</strong>: Display reaction counts that update instantly for all active viewers.</li>
          <li><strong>Reaction animations</strong>: Render floating reaction emojis on live streaming screens in real-time.</li>
          <li><strong>Toggle reactions</strong>: Allow users to change or withdraw their reaction instantly.</li>
          <li><strong>Aggregate totals</strong>: Show the cumulative total counts grouped per reaction type (e.g., 1.2K ❤️, 300 😂).</li>
          <li><strong>Deduplication</strong>: Restrict every user to exactly one reaction per content item.</li>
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
          <p>Sub-second broadcast latency and 1M+ reactions/sec at peak are the headline NFRs. Call out eventual consistency on counts — approximate is fine for a live audience.</p>
          <ul>
          <li><strong>Ultra-low latency</strong>: Broadcast reaction updates to all viewers within 1 second</li>
          <li><strong>High throughput</strong>: 1M+ reactions/sec during peak viral streams</li>
          <li><strong>Eventual consistency</strong>: Display counts can lag a few seconds; approximate counters are fine</li>
          <li><strong>High availability</strong>: 99.99% since reactions drive engagement during live events</li>
          <li><strong>Idempotency</strong>: Double-taps and retries must not duplicate counts</li>
        </ul>
      </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
          <p>Viral live streams spike reaction rate — size WebSocket fan-out and counter aggregation before you draw the diagram.</p>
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
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            We take reactions over WebSocket, aggregate counts in memory or Redis, and push deltas to every connected viewer. The hot path must never touch a relational DB.
            Viewers send reactions over HTTP POST. The Reaction Service validates, deduplicates, and increments
            counts in Redis, then publishes to Kafka. A separate aggregator batches those events every 500ms and
            pushes deltas to WebSocket gateways through Redis Pub/Sub. Viewers never wait for Cassandra; persistence
            happens in the background every 5 seconds.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: viewers need 500ms batched deltas, not per-reaction pushes — state the throughput mismatch before drawing boxes.</p>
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
          <p>Walk the reaction path from client tap to broadcast. Dedup and idempotency belong on the write path before counters increment.</p>
          <section>
            <h3>Hot Counter Aggregation</h3>
            <p>
              A viral stream can generate 1M reactions per second. Writing each one to the database with
              <code> UPDATE counters SET count = count + 1</code> locks rows and crashes the DB within seconds.
              Redis HINCRBY on a hash handles the real-time count in memory, while Cassandra gets batched writes every 5 seconds.
            </p>
            <CodeBlock language="text" code={hotCounterExplanation} />
          </section>

          <section>
            <h3>Deduplication</h3>
            <p>
              Each user gets one reaction per content item. Redis SADD checks membership before incrementing.
              If the user already reacted, we update the reaction type instead of adding a duplicate count.
              Cassandra PRIMARY KEY (content_id, user_id) provides durable dedup on the async write path.
            </p>
            <CodeBlock language="text" code={fastDedupCode} />
          </section>

          <section>
            <h3>Real-Time Broadcast</h3>
            <p>
              Pushing 1M individual reaction events to 10M WebSocket clients is not feasible.
              The aggregator collects 500ms of reactions, sums them into one delta frame, and publishes
              a single message per content_id to Redis Pub/Sub. Clients animate a sample of emojis from the delta.
            </p>
            <CodeBlock language="text" code={realTimeBroadcastCode} />
          </section>

          <section>
            <h3>Animation Sync</h3>
            <p>
              Floating emoji animations are a visual effect, not a data contract. The counter increments by the
              full delta (+342 hearts) but the client only renders 5 random emojis from that pool.
              This keeps the browser responsive even when reaction rates spike.
            </p>
            <CodeBlock language="text" code={animationSyncCode} />
          </section>

          <section>
            <h3>Event Bus (Kafka)</h3>
            <p>
              Kafka decouples the fast ACK path from persistence and broadcast. Partitioning by content_id
              keeps all reactions for one stream ordered on a single partition.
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
          <p>Show the react endpoint and the WebSocket push format — interviewers want to see how counts reach all viewers.</p>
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
            <h3>Related problems</h3>
            <p>
              <strong>#42 Like Count for High-Profile Posts</strong> covers static posts and celebrity-scale counters
              (tiered sync/async paths, sharded INCR, read-your-writes). This article is the live-stream path:
              WebSocket batched deltas and 500ms aggregation — do not merge the two designs in an interview.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>the throughput mismatch: 1M reactions/sec in during a… (5 min)</li>
                <li>Propose tiered counters: Redis HINCRBY for real-time… (6 min)</li>
                <li>Enforce one-reaction-per-user via Redis SADD dedup;… (5 min)</li>
                <li>Broadcast delta frames ({"{heart: +342, laugh: +89}"})… (5 min)</li>
                <li>Shard hot counter keys across N sub-counters when a… (4 min)</li>
              </ul>
            </li>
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
          <p>Exact vs approximate counts, push vs poll, and regional fan-out are where this problem usually ends.</p>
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
