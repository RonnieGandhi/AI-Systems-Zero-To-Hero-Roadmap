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

const commentFlowSteps = `1. Viewer posts comment over WebSocket → Comment Service on the gateway path.
2. Comment Service assigns a Snowflake ID (time-ordered), checks rate limits and banned:{stream_id} SET.
3. Fast moderation (< 50ms): dictionary profanity filter + spam heuristics. ML runs async after publish.
4. Comment Sampler aggregates in a 500ms window, then publishes ~50 comments/sec to Redis Pub/Sub: stream:{stream_id}:comments
   (host, moderator, and pinned comments bypass sampling).
5. WebSocket gateways subscribed to that channel fan out to their local 100K connections each.
6. Every comment also goes to Kafka → Cassandra for full persistence and replay.`;

const kafkaEventDesign = `Topic: live-comments
  Partitions: 128
  Partition key: stream_id (keeps comments for one stream ordered)
  Retention: 90 days (matches Cassandra TTL)
  Replication factor: 3, min.insync.replicas: 2

Producer: Comment Service after Snowflake ID assignment
  Event: { event_id, stream_id, comment_id, user_id, text, is_pinned, timestamp }

Consumer groups:
  1. cassandra-writer — persist all comments (not just sampled broadcast)
  2. moderation-ml — async spam/toxicity scoring, emit delete_comment if flagged
  3. analytics — ClickHouse for engagement metrics

Live path: WebSocket → Comment Service → Redis Pub/Sub → gateways (< 200ms target)
Durable path: Kafka → Cassandra (async, all 100K comments/sec on hot stream)
DLQ: live-comments-dlq; alert when consumer lag > 30s`;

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
    "arch25": "Cover the throughput mismatch: 100K comments/sec in, ~50/sec to viewers. Hierarchical fan-out through Redis Pub/Sub and WebSocket gateways.",
    "arch50": "Add sampling with priority bypass, late-joiner Redis buffer, and hybrid Pub/Sub + Kafka.",
    "arch75": "Staff: moderation shadow-ban, WebSocket crash recovery with last_seen_comment_id, 10M viewer math."
  },
  "preamble": {
    "prompt": "Design a live comment system for streaming video. Viewers post comments during a live stream, see new comments in near real time, and can scroll comments posted before they joined.",
    "clarifyingQuestions": [
      {
        "question": "How many concurrent viewers on a peak stream?",
        "why": "10M viewers changes fan-out from a simple broadcast to a hierarchical WebSocket cluster."
      },
      {
        "question": "Do viewers need every comment, or is sampling OK?",
        "why": "100K comments/sec is unreadable. Sampling ~50/sec to viewers while persisting all comments is the standard trade-off."
      },
      {
        "question": "How strict does ordering need to be?",
        "why": "Snowflake IDs give approximate chronological order. Perfect ordering across regions is expensive and usually unnecessary for live chat."
      },
      {
        "question": "Sync or async moderation?",
        "why": "Blocking on ML adds latency. Fast dictionary filter + async ML with delete_comment is the usual hybrid."
      }
    ],
    "inScope": [
      "Post and broadcast comments in near real time",
      "Hierarchical fan-out to 10M viewers",
      "Server-side sampling with priority bypass",
      "Late joiner history (last 100 comments)",
      "Profanity filtering and rate limiting",
      "Full persistence for replay after stream ends"
    ],
    "outOfScope": [
      "Reply threads and reactions on comments",
      "Video streaming infrastructure",
      "Training moderation ML models from scratch"
    ],
    "assumptions": [
      "Peak hot stream: 10M viewers, 100K comments/sec in, ~50/sec displayed",
      "End-to-end delivery target under 200ms for sampled comments",
      "Eventual consistency is fine; availability over strong ordering"
    ]
  },
  "probes": [
    {
      "question": "Why can't you push every comment to every viewer?",
      "answer": "100K comments/sec × 10M viewers = 1 trillion messages/sec. No network or CPU can do that. Instead, the Comment Sampler reduces to ~50 comments/sec on Redis Pub/Sub, and 100 WebSocket servers each fan out to 100K local connections. Each gateway only processes ~50 messages/sec from Redis.",
      "level": "senior"
    },
    {
      "question": "Why Redis Pub/Sub for live delivery but Kafka for persistence?",
      "answer": "Pub/Sub delivers in under 1ms but is fire-and-forget: offline clients miss messages. That's fine for live chat. Kafka gives durable replay for Cassandra writes, async ML moderation, and analytics. All 100K comments/sec go to Kafka; only the sampled subset hits Pub/Sub.",
      "level": "senior"
    },
    {
      "question": "How do late joiners see comments from before they connected?",
      "answer": "Keep a Redis LIST recent_comments:{stream_id} capped at 100 items. On WebSocket connect, send that list immediately, then subscribe to Pub/Sub. Client deduplicates by comment_id during the handoff. Full history after the stream ends comes from Cassandra via GET with cursor pagination.",
      "level": "senior"
    },
    {
      "question": "How does moderation work without blocking clean users?",
      "answer": "Fast dictionary check under 1ms blocks obvious profanity synchronously. Clean comments publish immediately to the sampler. ML toxicity scoring runs async via Kafka consumer; flagged comments get a delete_comment WebSocket message within ~2 seconds. Shadow-banned users see their own comments but nobody else does.",
      "level": "staff"
    },
    {
      "question": "What happens when a WebSocket server with 100K clients crashes?",
      "answer": "Clients reconnect with exponential backoff + jitter (0-500ms) to avoid thundering herd. They send last_seen_comment_id; the new gateway replays from the Redis recent buffer, then subscribes to live Pub/Sub. Snowflake IDs make gap detection straightforward.",
      "level": "senior"
    },
    {
      "question": "What breaks first at 10× comment traffic?",
      "answer": "The Comment Service ingest path and Redis Pub/Sub channel for one stream_id. Single-channel Pub/Sub becomes a hot spot. Mitigations: shard gateways by stream, rate limit per user (5 comments/sec), and rely on sampling so gateway fan-out stays at ~50/sec regardless of ingest rate.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MVP (polling)",
      "description": "REST POST + GET with since=cursor polling every few seconds. DynamoDB or PostgreSQL for storage. Works for small streams.",
      "components": ["REST API", "PostgreSQL", "Client polling"],
      "trigger": "Stream exceeds 10K viewers; polling crushes the database"
    },
    {
      "phase": "Phase 2 — WebSocket + Pub/Sub (100K viewers)",
      "description": "WebSocket gateways, Redis Pub/Sub per stream, Snowflake IDs, fast dictionary moderation. Kafka → Cassandra for persistence.",
      "components": ["WebSocket gateways", "Redis Pub/Sub", "Comment Sampler", "Kafka", "Cassandra"],
      "trigger": "Viral stream hits 100K comments/sec; unreadable scroll and gateway CPU saturation"
    },
    {
      "phase": "Phase 3 — Mega-stream (10M viewers)",
      "description": "Hierarchical fan-out (100 gateway nodes × 100K conns), server-side sampling at 50/sec, late-joiner Redis buffer, async ML moderation with shadow-ban.",
      "components": ["100+ WS gateways", "Priority comment queue", "Recent comments LIST", "ML moderation consumer"],
      "trigger": "Single stream exceeds 1M concurrent viewers"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Comment delivery latency (sampled)",
        "target": "< 200ms end-to-end",
        "rationale": "Humans perceive sub-200ms as real-time for chat"
      },
      {
        "metric": "Comment ingest ACK",
        "target": "< 50ms p99",
        "rationale": "Poster sees comment_ack quickly; sampler and Kafka run async"
      },
      {
        "metric": "Gateway availability",
        "target": "99.99%",
        "rationale": "Chat is core engagement during live events"
      },
      {
        "metric": "Kafka → Cassandra lag",
        "target": "< 30s",
        "rationale": "Replay and moderation need durable log; live display uses Pub/Sub"
      }
    ],
    "incidents": [
      {
        "scenario": "Viral stream overwhelms single Pub/Sub channel",
        "detection": "Redis channel message rate exceeds 100K/sec; gateway CPU pegged",
        "mitigation": "Enable sampling if not already active; scale gateway pool; rate limit per user"
      },
      {
        "scenario": "WebSocket gateway crash during mega-stream",
        "detection": "100K connections drop; reconnect storm on remaining gateways",
        "mitigation": "Client jittered backoff; gap replay from Redis recent buffer; auto-scale gateways"
      },
      {
        "scenario": "Moderation ML consumer lag",
        "detection": "Kafka lag on moderation-ml group > 60s; offensive comments visible longer than 2s",
        "mitigation": "Scale ML workers; tighten sync dictionary filter temporarily; manual mod queue"
      }
    ],
    "costDrivers": [
      "WebSocket gateway compute: 100 nodes for 10M viewers on one stream",
      "Cassandra storage: ~120 GB/hour compressed at 100K comments/sec on hot stream",
      "Kafka throughput: 500K comments/sec global, 100 MB/s ingestion"
    ],
    "multiRegion": "Live comments are region-local for latency. Deploy gateways near the stream CDN edge. Cross-region only for post-stream replay from Cassandra."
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
        <>
          <p>Start by asking moderation and ordering requirements. You&apos;ll want post comment, real-time delivery to viewers, pagination for late joiners, and spam filtering — confirm whether threaded replies are in scope.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: ask whether deleted comments must disappear from all clients instantly or can lag briefly.</p>
          </div>
          <ul>
          <li><strong>Post comments</strong>: Allow users to submit real-time comments on active live videos or streaming events.</li>
          <li><strong>Real-time delivery</strong>: Broadcast posted comments to all active viewers within 200 ms (human perception threshold for "instant").</li>
          <li><strong>Pinned comments</strong>: Enable hosts/moderators to pin selected comments to the top of the chat panel.</li>
          <li><strong>Flat comment stream</strong>: Comments appear in a single chronological panel (nested reply threads are out of scope for this design — see note below).</li>
          <li><strong>Automated moderation</strong>: Filter profanity, detect spam bots, and enforce block lists dynamically.</li>
          <li><strong>Comment rate throttling</strong>: Implement adaptive sampling to handle viral streams without degrading UI performance.</li>
          <li><strong>Historical comments</strong>: Persist comments long-term, keeping them scrollable after live events conclude.</li>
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
          <p>Broadcast latency under a few seconds and high write throughput during viral streams. Your interviewer will ask about ordering guarantees and toxic content at scale.</p>
          <ul>
          <li><strong>Low Latency</strong>: Deliver comments to millions of concurrent viewers globally within &lt; 200 ms.</li>
          <li><strong>High Throughput</strong>: Design for 100K+ incoming comments per second during peak viral streams.</li>
          <li><strong>Viewer Scalability</strong>: Support up to 10 Million concurrent active connections on a single massive stream.</li>
          <li><strong>High Availability</strong>: Deliver 99.99% availability on the comment submission and viewing pipelines.</li>
          <li><strong>Approximate Ordering</strong>: Ensure comments scroll in roughly chronological order.</li>
          <li><strong>Rapid Filtering</strong>: Execute profanity checks and moderation lookups in &lt; 50 ms.</li>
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
          <p>Comment rate during a viral live stream drives Kafka partitions and WebSocket fan-out — run the math before sizing.</p>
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
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            We ingest comments asynchronously, moderate in a fast path, then fan out approved comments to viewers over WebSocket while persisting for replay.</p>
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
          <p>Follow a comment from POST to every viewer&apos;s screen. Moderation can be sync (small streams) or async (viral).</p>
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
          <p>Show post-comment and subscribe endpoints — late joiners need a REST backfill plus live WebSocket stream.</p>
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
            <h3>Reply Threads (Deferred — Staff Extension)</h3>
            <p>
              Nested reply threads are listed in many product specs but conflict with mega-stream sampling: a thread with
              50K replies still cannot be pushed to every viewer. If an interviewer asks, scope threads as a
              <strong> post-stream VOD feature</strong> backed by Cassandra (<code>parent_comment_id</code> clustering)
              with paginated REST reads — not on the live WebSocket broadcast path. Live chat stays flat; threads are a
              separate, lower-QPS surface after the event ends.
            </p>
          </section>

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
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Frame the throughput mismatch: 100K comments/sec in, viewers need batched delivery not per-comment push (5 min)</li>
                <li>Propose tiered pipeline: ingest → Kafka → aggregator → WebSocket fan-out to edge gateways (6 min)</li>
                <li>Compare Redis Pub/Sub (low-latency, no persistence) vs Kafka (durable, replayable) for the bus (5 min)</li>
                <li>WebSocket fan-out through edge servers — never push from one origin to millions of sockets (5 min)</li>
                <li>Apply per-user rate limits and async moderation to prevent bot floods during viral streams (4 min)</li>
              </ul>
            </li>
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
          <p>Sync vs async moderation, ordering per stream, and storage for replay vs ephemeral chat.</p>
          <section>
            <h3>1. Redis Pub/Sub vs Kafka for Real-Time Broadcasting</h3>
            <CodeBlock language="text" code={pubsubVsKafkaExplanation} />
          </section>
        </div>
      ),
    },
  ],
};
