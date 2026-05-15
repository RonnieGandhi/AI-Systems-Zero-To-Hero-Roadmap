import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Concurrent live streams", value: "50K" },
  { metric: "Peak viewers on one stream", value: "10M" },
  { metric: "Comments / sec (one hot stream)", value: "100K" },
  { metric: "Comments / sec (global)", value: "500K" },
  { metric: "Avg comment size", value: "200 bytes" },
  { metric: "Throughput", value: "100 MB/s" },
];

const postCommentWs = `{"type": "comment", "stream_id": "live-123", "text": "Amazing performance! ðŸ”¥"}
// Server ACK: {"type": "comment_ack", "comment_id": "cmt-uuid", "status": "published"}`;

const receiveCommentsWs = `{"type": "new_comments", "stream_id": "live-123", "comments": [
  {"id": "cmt-1", "user": {"name": "Alice", "avatar": "..."}, "text": "Wow!", "ts": 1710320000},
  {"id": "cmt-2", "user": {"name": "Bob"}, "text": "Let's go!", "ts": 1710320001}
]}`;

const historicalComments = `GET /api/v1/streams/{stream_id}/comments?before={cursor}&limit=50`;

const cassandraSchema = `CREATE TABLE comments (
    stream_id   UUID,
    comment_id  BIGINT,    -- Snowflake ID (time-ordered)
    user_id     UUID,
    text        TEXT,
    is_pinned   BOOLEAN,
    is_deleted  BOOLEAN,
    created_at  TIMESTAMP,
    PRIMARY KEY (stream_id, comment_id)
) WITH CLUSTERING ORDER BY (comment_id DESC)
  AND default_time_to_live = 7776000;`;

export const content: ProblemContent = {
  slug: "36-live-comments-system",
  title: "Design a Live Comments System (like Facebook Live / YouTube Live)",
  order: 36,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
        <ul>
          <li><strong>Post comments</strong>: Users post real-time comments on live videos/streams</li>
          <li><strong>Real-time delivery</strong>: Comments appear for all viewers within 1 second</li>
          <li><strong>Pinned comments</strong>: Host/moderator can pin a comment to top</li>
          <li><strong>Reply threads</strong>: Comments can have short reply chains</li>
          <li><strong>Moderation</strong>: Filter spam, profanity, block users</li>
          <li><strong>Comment rate throttling</strong>: During viral events, show sampled comments (can't display 50K comments/sec)</li>
          <li><strong>Historical comments</strong>: After stream ends, comments persist and are scrollable</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Comment visible to all viewers within 1 second</li>
          <li><strong>High Throughput</strong>: Handle 100K+ comments/sec on viral streams</li>
          <li><strong>Scalability</strong>: Support 10M concurrent viewers on a single stream</li>
          <li><strong>Availability</strong>: 99.99%</li>
          <li><strong>Ordering</strong>: Comments displayed in roughly chronological order</li>
          <li><strong>Content filtering</strong>: Profanity/spam filtered in &lt; 50 ms before broadcast</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: (
        <ContentTable
          headers={["Metric", "Value"]}
          rows={capacityRows}
        />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "â‡Œ",
      content: (
        <div className="stack-md">
          <section>
            <h3>Comment Flow</h3>
            <CodeBlock language="text" code={`1. User types comment â†’ sends via WebSocket
2. Comment Service receives â†’ assigns Snowflake ID
3. Moderation Service checks (async, < 50ms):
   - Profanity filter (dictionary + ML classifier)
   - Spam detection (repeated text, links, rate)
   - User ban check (Redis SET of banned users per stream)
4. If approved â†’ publish to Redis Pub/Sub channel: stream:{stream_id}:comments
5. Fan-Out Service delivers to all WebSocket connections subscribed to this stream
6. Async: Write to Kafka â†’ Cassandra for persistence`} />
          </section>
          <section>
            <h3>Scaling to 10M Viewers â€” The Fan-Out Challenge</h3>
            <CodeBlock language="text" code={`Problem: 10M viewers Ã— 100 comments/sec = 1B messages/sec (impossible per-message fan-out)

Solution: Hierarchical Fan-Out

Level 1: Comment Service â†’ Redis Pub/Sub channel per stream
Level 2: Multiple WebSocket servers subscribe to that channel
Level 3: Each WS server fans out to its local clients (e.g., 100K connections each)

10M viewers / 100K per server = 100 WebSocket servers
Each server receives ~100 comments/sec from Redis Pub/Sub â†’ fans out to 100K local connections
Total: 100 Ã— 100 = 10K messages between Redis and WS servers (manageable)`} />
          </section>
          <section>
            <h3>Comment Sampling for Viral Streams</h3>
            <CodeBlock language="text" code={`At 100K comments/sec, displaying ALL comments is:
  1. Visually overwhelming (unreadable)
  2. Technically expensive (bandwidth to 10M clients)

Solution: Server-side sampling
  - Take a uniform random sample of ~50 comments/sec
  - Always include: host comments, pinned, verified users, comments with many likes
  - Fan out only the sampled set
  
  Client receives ~50 comments/sec â†’ smooth scroll, readable
  Stored comments: ALL 100K/sec persisted to Cassandra for post-stream replay`} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Post Comment (WebSocket)</h3>
            <CodeBlock language="json" code={postCommentWs} />
          </section>
          <section>
            <h3>Receive Comments (WebSocket â€” server push)</h3>
            <CodeBlock language="json" code={receiveCommentsWs} />
          </section>
          <section>
            <h3>Get Historical Comments (REST â€” after stream ends)</h3>
            <CodeBlock language="http" code={historicalComments} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
      content: (
        <div className="stack-md">
          <section>
            <h3>Cassandra â€” Comment Storage</h3>
            <CodeBlock language="sql" code={cassandraSchema} />
          </section>
          <section>
            <h3>Redis</h3>
            <CodeBlock language="text" code={`# Pub/Sub channel for live comment broadcast
Channel: stream:{stream_id}:comments

# Banned users per stream (moderation)
Key:    banned:{stream_id}
Type:   SET
Members: user_ids

# Recent comments buffer (for late joiners)
Key:    recent_comments:{stream_id}
Type:   LIST (capped at 100 items)`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "â›¨",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { concern: "WS server crash", solution: "Client reconnects to another server; fetches missed comments from recent buffer" },
              { concern: "Moderation service down", solution: "Fallback: publish comment with warning flag; async moderation later" },
              { concern: "Comment flood", solution: "Rate limit: 1 comment/sec per user; sampling for display" },
              { concern: "Redis Pub/Sub missed messages", solution: "Acceptable for live â€” missed comment is transient. Historical replay from Cassandra" },
              { concern: "Offensive content slip-through", solution: "Report button â†’ manual review queue; retroactive deletion" },
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "â—Ž",
      content: (
        <div className="stack-md">
          <section>
            <h3>Late Joiner Problem â€” Missing Historical Context</h3>
            <CodeBlock language="text" code={`User joins a live stream at T=30 minutes.
They see no comments because they missed everything before.

Solution: Recent comments buffer
  Redis LIST: recent_comments:{stream_id} (capped at 100 items)
  Every comment also LPUSHed to this list (LTRIM to keep 100 max)
  
  When user connects via WebSocket:
    1. Fetch last 100 comments from Redis LIST â†’ send immediately
    2. Subscribe to Redis Pub/Sub for new comments
    3. Client merges: no gap, no duplicates (dedup by comment_id)`} />
          </section>
          <section>
            <h3>Moderation Pipeline Race â€” Published Before Moderated</h3>
            <CodeBlock language="text" code={`Approach 1: Synchronous moderation (block until reviewed)
  Comment â†’ Moderation â†’ if approved â†’ publish
  âœ“ No bad content ever displayed
  âœ— Adds 50-100ms latency to every comment
  âœ— If moderation service is slow/down â†’ ALL comments blocked

Approach 2: Publish first, moderate async â­
  Comment â†’ publish immediately â†’ moderate in background
  If flagged â†’ remove from display within 2 seconds
  âœ“ Zero added latency for legitimate comments`} />
          </section>
          <section>
            <h3>WebSocket Server Failure â€” 100K Users Drop</h3>
            <CodeBlock language="text" code={`WS Server 3 crashes â†’ 100K users lose their WebSocket connection
  
  Recovery:
    1. Client detects connection drop (WebSocket onclose event)
    2. Client reconnects with exponential backoff (100ms, 200ms, 400ms...)
    3. Client sends last_seen_comment_id to new WS server
    4. New WS server:
       a) Fetch comments from Redis LIST where id > last_seen_comment_id
       b) Send missed comments to client
       c) Subscribe client to Redis Pub/Sub`} />
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "â‡†",
      content: (
        <div className="stack-md">
          <section>
            <h3>Redis Pub/Sub vs Kafka for Live Comment Broadcast</h3>
            <CodeBlock language="text" code={`Redis Pub/Sub:
  âœ“ Ultra-low latency (< 1 ms)
  âœ“ Simple publish/subscribe model
  âœ— Fire-and-forget (no persistence, no replay)
  âœ— If subscriber is slow/offline â†’ messages lost
  Best for: Real-time ephemeral broadcast (live comments, reactions)

Kafka:
  âœ“ Durable, replayable
  âœ“ Consumer groups for parallel processing
  âœ— Higher latency (5-10 ms)
  âœ— Overhead for ephemeral data
  Best for: Persistent processing (analytics, moderation pipeline, storage)

Use BOTH:
  Redis Pub/Sub for real-time broadcast to viewers (speed)
  Kafka for durable pipeline to Cassandra + moderation (reliability)`} />
          </section>
        </div>
      ),
    },
  ],
};
