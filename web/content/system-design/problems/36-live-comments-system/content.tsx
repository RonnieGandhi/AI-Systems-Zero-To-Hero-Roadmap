import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Concurrent Live Streams", calculation: "Given (peak load assumption)", value: "50,000" },
  { metric: "Peak Viewers on One Stream", calculation: "Given (peak load assumption)", value: "10,000,000" },
  { metric: "Comments / sec (One Hot Stream)", calculation: "From Comments / day ÷ 86400 (+ peak factor in value)", value: "100,000" },
  { metric: "Comments / sec (Global)", calculation: "From Comments / day ÷ 86400 (+ peak factor in value)", value: "500,000" },
  { metric: "Avg Comment Size", calculation: "Given (typical workload assumption)", value: "200 bytes" },
  { metric: "Aggregate Network Throughput", calculation: "Derived", value: "100 MB/s" },
];

const commentFlowSteps = `1. Client publishes Comment → sends via WebSocket connection to Gateway.
2. Comment Service receives the message → assigns a globally unique, time-ordered Snowflake ID.
3. Moderation Service performs async checks (< 50ms):
   - Fast dictionary profanity lookup.
   - Machine Learning spam classifier (flags repetitive text, suspicious links, excessive rates).
   - Redis SET lookup to check if user is on the stream's banned list.
4. If approved → publishes immediately to Redis Pub/Sub: stream:{stream_id}:comments
5. WebSocket Gateways fan out the comment to all local client connections subscribed to that channel.
6. Async task writes event to Kafka → consumed and stored in Cassandra for long-term persistence.`;

const hierarchicalFanoutExplanation = `Problem: 10M concurrent viewers × 100 comments/sec = 1 Billion messages/sec.
Direct, per-message fan-out from a single server is a physical impossibility.

Solution: Hierarchical Fan-Out Architecture
- Tier 1: Comment Service writes directly to a Redis Pub/Sub channel per stream.
- Tier 2: WebSocket cluster nodes (100 servers) subscribe to their respective Redis channels.
- Tier 3: Each individual WebSocket server handles a capped pool of local connections (e.g., 100K clients).

Calculation:
- 10M viewers / 100K clients per server = 100 WebSocket servers.
- Each WebSocket node consumes only ~100 messages/sec from Redis.
- Local processes fan out these 100 comments/sec to the 100K connected viewers.
- Redis cluster bandwidth: 100 nodes × 100 messages = 10K events/sec globally (extremely lightweight).`;

const commentSamplingCode = `Problem: At 100K comments/sec, displaying every comment is unreadable to humans and saturates client network cards.

Solution: Dynamic Server-Side Sampling
- Take a uniform random sample of ~50 comments/sec to push to viewers.
- High-priority comments ALWAYS bypass sampling:
  - Host/Moderator comments.
  - Verified user comments.
  - Pinned comments.
  - High-engagement comments (comments with many likes).
- Stored records: ALL 100K comments/sec continue to stream to Kafka and Cassandra, enabling perfect chronological scrolling in historical replays after the stream ends.`;

const postWsCode = `// Client posts comment via WebSocket:
{
  "type": "comment",
  "stream_id": "live-123",
  "text": "Amazing performance! 🔥"
}

// Server responds with immediate acknowledgement:
{
  "type": "comment_ack",
  "comment_id": "881239589218311",
  "status": "published"
}`;

const receiveWsCode = `// WebSocket server pushes batched comments to client:
{
  "type": "new_comments",
  "stream_id": "live-123",
  "comments": [
    { "id": "cmt-101", "user": { "name": "Alice", "avatar": "https://..." }, "text": "Wow!", "ts": 1710320000 },
    { "id": "cmt-102", "user": { "name": "Bob" }, "text": "Let's go!", "ts": 1710320001 }
  ]
}`;

const getHistCode = `GET /api/v1/streams/{stream_id}/comments?before={cursor}&limit=50
Response: 200 OK
{
  "comments": [...],
  "next_cursor": "88123958921500"
}`;

const cassandraCommentsSchema = `-- Persisted comments database
CREATE TABLE comments (
    stream_id   UUID,
    comment_id  BIGINT,    -- Snowflake ID (guarantees strict time ordering)
    user_id     UUID,
    text        TEXT,
    is_pinned   BOOLEAN,
    is_deleted  BOOLEAN,
    created_at  TIMESTAMP,
    PRIMARY KEY (stream_id, comment_id)
) WITH CLUSTERING ORDER BY (comment_id DESC)
  AND default_time_to_live = 7776000;  -- Auto-expire in 90 days`;

const redisTopologyCode = `# Pub/Sub channel for live broadcasts
Channel: stream:{stream_id}:comments

# Banned users list per stream (for O(1) checks)
Key:    banned:{stream_id}
Type:   SET
Members: [ "user-921", "user-331" ]

# Recent comments list (buffer for late joiners)
Key:    recent_comments:{stream_id}
Type:   LIST (Capped at 100 items via LPUSH + LTRIM)`;

const lateJoinerExplanation = `When a user joins a stream 30 minutes in, they see a completely blank comment timeline.

Solution: Redis Recent Buffer Cache
- Maintain a Redis LIST capped at 100 items (recent_comments:{stream_id}).
- When WebSocket opens:
  1. Fetch last 100 comments from Redis LIST → send immediately.
  2. Subscribe to Redis Pub/Sub for live comment updates.
  3. Client merges: Client-side deduping by comment_id handles any comments delivered in both paths during the subscription handoff.`;

const moderationRaceExplanation = `Approach 1: Synchronous Moderation (Block until reviewed)
- Comment → Moderation Service check → Publish if clean.
- ✓ No inappropriate content is ever broadcast.
- ✗ Adds 50–100ms lag. If moderation pools experience a spike, all comments freeze.

Approach 2: Asynchronous Moderation (Publish First, Moderate Async) ⭐
- Comment → Publish immediately → Evaluate in background thread.
- If flagged, broadcast a "delete_comment" command within 2 seconds.
- ✓ Zero latency for the overwhelming majority of valid users.
- ✗ Offensive text is visible for up to 2 seconds.

Approach 3: Modern Hybrid Moderation (Fast filter + Deep Async ML) ⭐
- Pre-screen comments locally using a fast dictionary hash (< 1ms).
- If it fails the hash, block instantly. If clean, publish immediately and trigger async ML models for advanced context/spam classification.
- Shadow-banning: Allow banned/spam users to see their own comments, but hide them from all other users. Prevents bots from realizing they have been blocked.`;

const orderingExplanation = `At 100K comments/sec, packets sent from different regions reach servers out-of-order due to network propagation delays.

Why Chronological Ephemerality makes this acceptable:
- Under sampled viewing (~50 comments/sec), users do not notice a ±100ms ordering mismatch.
- Chat streams scroll off-screen rapidly, meaning strict physical timing is not a functional constraint.
- For host Q&As where order is critical:
  - Generate time-ordered Snowflake IDs at ingestion.
  - Client-side arrays buffer and sort comments by ID before rendering.`;

const websocketCrashExplanation = `If a WebSocket server hosting 100K clients crashes, all connections instantly sever.

Thundering Herd Mitigation & Recovery:
1. Client-Side Exponential Backoff & Jitter:
   - Reconnect randomly over 0–500ms to avoid slamming load balancers.
2. Resume Position Handoff:
   - Client sends its last_seen_comment_id to the new WebSocket node.
3. Node Replays Gaps:
   - Server reads recent comments from the Redis capped list where id > last_seen_comment_id.
   - Pushes missed comments, then subscribes client to live Pub/Sub updates.
   - Delivers a perfect, seamless user experience.`;

const pubsubVsKafkaExplanation = `Redis Pub/Sub:
- ✓ Ultra-low broadcast latency (< 1ms).
- ✓ Simple subscribe-unsubscribe mechanics.
- ✗ Fire-and-forget; if a client goes offline, the message is permanently lost.
Best For: ephemerally fanning out live chats and reaction animations.

Kafka Event Bus:
- ✓ Highly durable, replayable commit logs.
- ✓ Partitioned consumer groups support parallel streaming.
- ✗ 5–10ms write/read propagation latency overhead.
Best For: persistent processing, background ML moderation, and writing to Cassandra.

Hybrid System Integration:
Use Redis Pub/Sub for immediate, ultra-fast client-side delivery, and Kafka for persistent database storage and analytics pipelines.`;



const kafkaEventDesign = `Topic: live_comments_system-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "live_comments_system-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: live_comments_system-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Live Comments System (like Facebook Live / YouTube Live): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "36-live-comments-system",
    category: "realtime-systems",
  difficulty: "hard",
  companies: ["Meta","Google","Twitch","ByteDance"],
  relatedConcepts: ["31-system-design-interview-patterns","03-network-protocols-http-grpc-websocket-dns","17-message-queues-fundamentals","12-caching-patterns-and-invalidation"],
  seniorDepth: {
  "slug": "36-live-comments-system",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Live Comments System (like Facebook Live / YouTube Live).",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Ordered message delivery, Comment fan-out, Profanity filtering?",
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
      "Ordered message delivery",
      "Comment fan-out",
      "Profanity filtering",
      "Rate limiting per user",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Full ML ranking model training pipeline",
      "Direct messaging / chat (#07)",
      "Ad insertion and monetization"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for live comments system in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Ordered message delivery?",
      "answer": "Ordered message delivery: When designing ordered message delivery in live comments system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare ordered message delivery to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design comment fan-out?",
      "answer": "comment fan-out: When designing comment fan-out in live comments system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare comment fan-out to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design profanity filtering?",
      "answer": "profanity filtering: When designing profanity filtering in live comments system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare profanity filtering to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design rate limiting per user?",
      "answer": "rate limiting per user: token bucket allows controlled bursts; sliding window log is precise but memory-heavy; sliding window counter is the Redis Lua sweet spot. Enforce at gateway (coarse) + service (weighted per endpoint). Return 429 with Retry-After. Shard counters by user_id; prefetch local tokens for hot keys to reduce Redis QPS.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For live comments system: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core live comments system flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Live Comments System (like Facebook Live / YouTube Live)",
  order: 36,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Post comments</strong>: Allow users to submit real-time comments on active live videos or streaming events.</li>
          <li><strong>Real-time delivery</strong>: Broadcast posted comments to all active viewers within 1 second.</li>
          <li><strong>Pinned comments</strong>: Enable hosts/moderators to pin selected comments to the top of the chat panel.</li>
          <li><strong>Reply threads</strong>: Support structured, short reply chains attached to individual comments.</li>
          <li><strong>Automated moderation</strong>: Filter profanity, detect spam bots, and enforce block lists dynamically.</li>
          <li><strong>Comment rate throttling</strong>: Implement adaptive sampling to handle viral streams without degrading UI performance.</li>
          <li><strong>Historical comments</strong>: Persist comments long-term, keeping them scrollable after live events conclude.</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Deliver comments to millions of concurrent viewers globally within &lt; 1 second.</li>
          <li><strong>High Throughput</strong>: Design for 100K+ incoming comments per second during peak viral streams.</li>
          <li><strong>Viewer Scalability</strong>: Support up to 10 Million concurrent active connections on a single massive stream.</li>
          <li><strong>High Availability</strong>: Deliver 99.99% availability on the comment submission and viewing pipelines.</li>
          <li><strong>Approximate Ordering</strong>: Ensure comments scroll in roughly chronological order.</li>
          <li><strong>Rapid Filtering</strong>: Execute profanity checks and moderation lookups in &lt; 50 ms.</li>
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
- Ingestion Data Rate: 500,000 comments/sec (global) × 200 bytes = 100 MB/s write load.
- Storage Footprint (Raw):
  - 100 MB/s × 3,600 seconds = 360 GB per hour.
  - Cassandra compression reduces this by ~3×, requiring ~120 GB per hour of persistent disk.`} />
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
            Incoming comments submit via <strong>WebSocket Gateways</strong> to the <strong>Comment Service</strong> (assigns Snowflake IDs and runs pre-filters). 
            Approved comments write to <strong>Redis Pub/Sub</strong> which broadcasts them to <strong>WebSocket Gateways</strong> utilizing hierarchical fan-out. 
            Async tasks process comments through <strong>Kafka</strong> and persist them globally inside a clustered <strong>Cassandra</strong> database.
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
            <h3>1. End-to-End Comment Lifecycle</h3>
            <p>
              Processing comments from the keystroke to global broadcast requires coordination across multiple microservices:
            </p>
            <CodeBlock language="text" code={commentFlowSteps} />
          </section>

          <section>
            <h3>2. Hierarchical Fan-Out (Scaling to 10M Viewers) ⭐</h3>
            <p>
              Fanning out 100 comments/sec directly to 10M viewers requires broadcasting 1 Billion messages every second, 
              which saturates network cards and CPU threads. We resolve this by decoupling delivery layers:
            </p>
            <CodeBlock language="text" code={hierarchicalFanoutExplanation} />
          </section>

          <section>
            <h3>3. Dynamic Server-Side Sampling</h3>
            <p>
              Viral chat streams scroll too quickly for human reading. We maintain stream usability while preserving long-term records:
            </p>
            <CodeBlock language="text" code={commentSamplingCode} />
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
            <h3>1. Post Comment (WebSocket)</h3>
            <CodeBlock language="json" code={postWsCode} />
          </section>

          <section>
            <h3>2. Receive Comments (Server Push)</h3>
            <CodeBlock language="json" code={receiveWsCode} />
          </section>

          <section>
            <h3>3. Get Historical Comments (REST API)</h3>
            <CodeBlock language="http" code={getHistCode} />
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
            <h3>Cassandra: Long-Term Comments Database</h3>
            <CodeBlock language="sql" code={cassandraCommentsSchema} />
          </section>

          <section>
            <h3>Redis Cache & Pub/Sub Structure</h3>
            <CodeBlock language="text" code={redisTopologyCode} />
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
            headers={["Concern Scenario", "System Solution Design"]}
            rows={[
              { "Concern Scenario": "WebSocket Gateway Crash", "Mitigation Strategy": "Clients reconnect automatically, requesting backfilled messages starting from their last successfully rendered Snowflake ID." },
              { "Concern Scenario": "Moderation Pool Latency", "Mitigation Strategy": "Fall back gracefully to pre-filters, publishing comments instantly with warning flags for subsequent async review." },
              { "Concern Scenario": "Redis Pub/Sub Connection Drop", "Mitigation Strategy": "Pub/Sub is ephemeral. Surviving nodes serve recent history buffers; missing comments are fetched from Cassandra if needed." }
            ]}
          />

          <section>
            <h3>1. The Late Joiner Catch-Up Problem ⭐</h3>
            <p>
              When users join a stream that has been active for an hour, their screen should not appear empty. 
              We solve this bootstrap challenge:
            </p>
            <CodeBlock language="text" code={lateJoinerExplanation} />
          </section>

          <section>
            <h3>2. Moderation Pipeline Latency & Shadow-Banning ⭐</h3>
            <p>
              Blocking offensive text cannot add significant latency to active, clean conversations. 
              We leverage asynchronous pipelines:
            </p>
            <CodeBlock language="text" code={moderationRaceExplanation} />
          </section>

          <section>
            <h3>3. ephemerality vs Strict Comment Ordering</h3>
            <p>
              Network latency means packet arrival order naturally drifts between distant servers. We address ordering:
            </p>
            <CodeBlock language="text" code={orderingExplanation} />
          </section>

          <section>
            <h3>4. WebSocket Server Failure (Thundering Herd) ⭐</h3>
            <p>
              If a WebSocket node holding 100K clients drops, we must prevent those clients from crushing other nodes:
            </p>
            <CodeBlock language="text" code={websocketCrashExplanation} />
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
            <h3>Verified User and Host Prioritization</h3>
            <p>
              To maintain high-quality streaming discussions, comments originating from verified accounts, moderators, 
              or the stream hosts themselves are tagged with priority flags. The sampling engine routes these comments 
              into a dedicated high-priority queue, guaranteeing they bypass random sampling drops entirely.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Frame the problem as throughput mismatch: 100K comments/sec in, but viewers can only render ~10/sec — sampling is mandatory, not optional.</li>
              <li>Propose a tiered delivery pipeline: ingest → filter/sample → broadcast, with a high-priority lane for hosts and verified accounts.</li>
              <li>Compare Redis Pub/Sub (low-latency, fire-and-forget) vs Kafka (durable, replayable) for the broadcast layer and justify your pick.</li>
              <li>Use WebSocket fan-out through edge servers; do not push every comment from a single origin to millions of clients.</li>
              <li>Apply per-user rate limiting to prevent bot floods from starving legitimate viewers in the sampling pool.</li>
              <li>Persist all comments via Event Sourcing and CQRS even if only a sample is broadcast — replay and moderation require the full log.</li>
              <li>Quantify with Back-of-the-Envelope Estimation: 1M viewers × 10 comments/sec displayed = 10M WebSocket messages/sec at peak.</li>
              <li>Common pitfall: attempting to deliver every comment to every viewer on a viral stream — the system will collapse at the fan-out layer.</li>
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
            <h3>1. Redis Pub/Sub vs Kafka for Real-Time Broadcasting</h3>
            <CodeBlock language="text" code={pubsubVsKafkaExplanation} />
          </section>
        </div>
      ),
    },
  ],
};
