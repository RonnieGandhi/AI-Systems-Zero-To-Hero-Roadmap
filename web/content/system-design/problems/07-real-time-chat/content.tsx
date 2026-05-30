import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Total users", calculation: "Given (product assumption)", value: "2B" },
  { metric: "DAU", calculation: "Given (product assumption)", value: "500M" },
  { metric: "Concurrent connections", calculation: "Given (peak load assumption)", value: "100M" },
  { metric: "Messages / day", calculation: "500M DAU × 100 msgs", value: "50B (~100 msgs per user/day)" },
  { metric: "Messages / sec", calculation: "50B ÷ 86400", value: "~580K" },
  { metric: "Avg message size", calculation: "Given (typical workload assumption)", value: "200 bytes (text)" },
  { metric: "Storage / day", calculation: "50B × 200B", value: "10 TB" },
  { metric: "Storage / year", calculation: "Given", value: "~3.6 PB" },
  { metric: "Media messages (10%)", calculation: "5B/day × 500KB avg", value: "2.5 PB/day" },
];

const sendMsgExample = `WebSocket Frame:
{
  "type": "send_message",
  "message_id": "client-generated-uuid",
  "conversation_id": "conv-uuid",
  "content": "Hey, how are you?",
  "content_type": "text",
  "timestamp": 1710320000000
}

Server Acknowledgment:
{
  "type": "ack",
  "message_id": "client-generated-uuid",
  "server_message_id": "snowflake-id",
  "status": "sent",
  "timestamp": 1710320000050
}`;

const recvMsgExample = `WebSocket Frame (pushed to recipient):
{
  "type": "new_message",
  "message_id": "snowflake-id",
  "conversation_id": "conv-uuid",
  "sender_id": "user-123",
  "content": "Hey, how are you?",
  "content_type": "text",
  "timestamp": 1710320000050
}`;

const statusExample = `WebSocket Frame:
{
  "type": "message_status",
  "message_id": "snowflake-id",
  "status": "delivered" | "read",
  "timestamp": 1710320001000
}`;

const restExample = `GET /api/v1/conversations/{conv_id}/messages?before={message_id}&limit=50
GET /api/v1/conversations
POST /api/v1/groups
POST /api/v1/groups/{group_id}/members`;

const messagesSchema = `CREATE TABLE messages (
    conversation_id   UUID,
    message_id        BIGINT,       -- Snowflake ID (time-ordered)
    sender_id         UUID,
    content           TEXT,         -- encrypted ciphertext
    content_type      VARCHAR,      -- text, image, video, voice
    media_url         TEXT,
    created_at        TIMESTAMP,
    PRIMARY KEY (conversation_id, message_id)
) WITH CLUSTERING ORDER BY (message_id DESC);`;

const userConvSchema = `CREATE TABLE user_conversations (
    user_id             UUID,
    last_message_at     TIMESTAMP,
    conversation_id     UUID,
    conversation_type   VARCHAR,     -- '1:1' or 'group'
    last_message_preview TEXT,
    unread_count        INT,
    PRIMARY KEY (user_id, last_message_at)
) WITH CLUSTERING ORDER BY (last_message_at DESC);`;

const usersSchema = `CREATE TABLE users (
    user_id     UUID PRIMARY KEY,
    phone       VARCHAR(20) UNIQUE,
    name        VARCHAR(128),
    avatar_url  TEXT,
    public_key  BLOB,           -- for E2EE
    created_at  TIMESTAMP
);`;

const groupsSchema = `CREATE TABLE groups (
    group_id    UUID PRIMARY KEY,
    name        VARCHAR(256),
    avatar_url  TEXT,
    created_by  UUID,
    max_members INT DEFAULT 256,
    created_at  TIMESTAMP
);

CREATE TABLE group_members (
    group_id    UUID,
    user_id     UUID,
    role        ENUM('admin', 'member'),
    joined_at   TIMESTAMP,
    PRIMARY KEY (group_id, user_id)
);`;



const commonApiErrors = buildApiErrorsForProblem("07-real-time-chat");
export const content: ProblemContent = {
  slug: "07-real-time-chat",
  category: "messaging",
  difficulty: "hard",
  stars: 4,
  title: "Design a Real-Time Chat Application (WhatsApp / Slack)",
  order: 7,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>1:1 messaging</strong>: Send and receive text messages between two users in real-time</li>
          <li><strong>Group messaging</strong>: Support group chats with up to 256 members (WhatsApp) or thousands (Slack channels)</li>
          <li><strong>Online/Offline presence</strong>: Show whether a user is online, offline, or last seen</li>
          <li><strong>Read receipts</strong>: Show sent ✓, delivered ✓✓, and read (blue ✓✓) status</li>
          <li><strong>Media sharing</strong>: Send images, videos, documents, voice messages</li>
          <li><strong>Message history</strong>: Persist messages and allow history retrieval with pagination</li>
          <li><strong>Push notifications</strong>: Notify offline users of new messages</li>
          <li><strong>End-to-end encryption</strong> (for WhatsApp-style): Messages encrypted on device, server cannot read content</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Ultra-Low Latency</strong>: Message delivered in &lt; 100 ms between online users</li>
          <li><strong>High Availability</strong>: 99.99% uptime: chat is a core communication tool</li>
          <li><strong>Message Ordering</strong>: Messages within a conversation must appear in correct order</li>
          <li><strong>Durability</strong>: Messages must never be lost (stored reliably)</li>
          <li><strong>Scalability</strong>: Support 1B+ users, 100M+ concurrent connections</li>
          <li><strong>Consistency</strong>: Messages must be delivered at least once (at-least-once, idempotent on client)</li>
          <li><strong>Offline Support</strong>: Messages sent to offline users are delivered when they come back online</li>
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
            <h3>WebSocket Connection &amp; Chat Servers</h3>
            <ul>
              <li><strong>Why WebSocket</strong>: HTTP is request-response (half-duplex). WebSocket provides full-duplex, persistent connection: essential for real-time messaging</li>
              <li><strong>How</strong>:
                <ol>
                  <li>Client opens WebSocket connection to a chat server (via load balancer)</li>
                  <li>Connection is kept alive with heartbeats (every 30 seconds)</li>
                  <li>Messages are sent/received over this connection in real-time</li>
                  <li>If connection drops, client reconnects with exponential backoff</li>
                </ol>
              </li>
              <li><strong>Scaling</strong>: Each chat server handles ~100K concurrent WebSocket connections
                <ul>
                  <li>100M concurrent users / 100K per server = <strong>1,000 chat servers</strong></li>
                </ul>
              </li>
              <li><strong>Sticky sessions</strong>: A user's WebSocket must remain on the same server for the duration of the connection. Use consistent hashing on <code>user_id</code> at the L4 load balancer</li>
              <li><strong>Connection state</strong>: Each server maintains an in-memory map: <code>user_id → WebSocket connection</code></li>
            </ul>
          </section>

          <section>
            <h3>Session Service + Redis</h3>
            <ul>
              <li><strong>Purpose</strong>: Track which chat server each user is connected to</li>
              <li><strong>Data</strong>: <code>session:{'\u007b'}user_id{'\u007d'}</code> → <code>{'\u007b'}server_id, connected_at, last_active{'\u007d'}</code></li>
              <li><strong>Why Redis</strong>: In-memory, sub-ms lookups, supports TTL for auto-cleanup</li>
              <li><strong>Flow</strong>: When user connects, chat server registers in Redis. When user disconnects, entry is removed</li>
            </ul>
          </section>

          <section>
            <h3>Message Router (Cross-Server Communication)</h3>
            <ul>
              <li><strong>Problem</strong>: User A is on Chat Server 1, User B is on Chat Server 2. How does the message get from Server 1 to Server 2?</li>
              <li><strong>Solution 1: Redis Pub/Sub</strong>:
                <ul>
                  <li>Each chat server subscribes to a Redis channel named after its server_id</li>
                  <li>To route a message: look up recipient's server_id in Session Service → publish to that server's channel</li>
                  <li><strong>Pros</strong>: Simple, low latency</li>
                  <li><strong>Cons</strong>: Redis Pub/Sub is fire-and-forget (no persistence). If the subscriber is slow, messages can be lost</li>
                </ul>
              </li>
              <li><strong>Solution 2: Kafka</strong> (recommended for durability):
                <ul>
                  <li>Topic per chat server or per user-range</li>
                  <li>Each chat server is a consumer for its assigned partitions</li>
                  <li><strong>Pros</strong>: Durable, replayable, handles backpressure</li>
                  <li><strong>Cons</strong>: Slightly higher latency (~5-10ms) vs Redis Pub/Sub (~1ms)</li>
                </ul>
              </li>
              <li><strong>Hybrid</strong>: Use Redis Pub/Sub for online → online delivery (fast path). Use Kafka as durable fallback for offline users and reliability</li>
            </ul>
          </section>

          <section>
            <h3>Message Service</h3>
            <ul>
              <li><strong>Purpose</strong>: Persist messages, retrieve chat history</li>
              <li><strong>Write flow</strong>:
                <ol>
                  <li>Receive message from chat server</li>
                  <li>Assign a monotonically increasing <code>message_id</code> per conversation (using Snowflake or per-conversation counter)</li>
                  <li>Write to Cassandra</li>
                  <li>Update conversation's <code>last_message</code> in cache</li>
                </ol>
              </li>
              <li><strong>Read flow</strong>: Paginated retrieval: <code>SELECT * FROM messages WHERE conversation_id = ? AND message_id &lt; ? ORDER BY message_id DESC LIMIT 20</code></li>
            </ul>
          </section>

          <section>
            <h3>Cassandra (Message Store)</h3>
            <ul>
              <li><strong>Why Cassandra</strong>:
                <ul>
                  <li>Write-heavy workload (580K writes/sec)</li>
                  <li>Natural time-series access pattern (messages by conversation, ordered by time)</li>
                  <li>Horizontal scaling, multi-DC replication</li>
                  <li>No complex joins needed</li>
                </ul>
              </li>
              <li><strong>Partition key</strong>: <code>conversation_id</code> (all messages for a chat are co-located)</li>
              <li><strong>Clustering key</strong>: <code>message_id</code> (ordered retrieval)</li>
            </ul>
          </section>

          <section>
            <h3>Presence / Online Status</h3>
            <ul>
              <li><strong>How</strong>:
                <ul>
                  <li>When user connects → set <code>presence:{'\u007b'}user_id{'\u007d'}</code> = "online" in Redis (with TTL 60s)</li>
                  <li>Heartbeat every 30s resets the TTL</li>
                  <li>If no heartbeat → key expires → user is "offline"</li>
                  <li>Last seen = <code>last_active</code> timestamp from session entry</li>
                </ul>
              </li>
              <li><strong>Fan-out</strong>: When user's presence changes, notify their contacts who are online
                <ul>
                  <li>For users with many contacts, this is expensive → batch and throttle presence updates</li>
                  <li>Only show presence for active conversations (Slack approach)</li>
                </ul>
              </li>
            </ul>
          </section>

          <section>
            <h3>Group Service</h3>
            <ul>
              <li><strong>Manages</strong>: Group creation, membership, admin roles</li>
              <li><strong>Group message delivery</strong>:
                <ol>
                  <li>Sender sends message to group</li>
                  <li>Group Service fetches member list</li>
                  <li>For each member: look up session → route message to their chat server</li>
                  <li>Store one copy of the message in DB (not N copies)</li>
                </ol>
              </li>
              <li><strong>Optimization</strong>: For large groups (1000+ members), use Kafka topic per group. Members' chat servers subscribe to the group topic</li>
            </ul>
          </section>

          <section>
            <h3>Media Service</h3>
            <ul>
              <li><strong>Flow</strong>:
                <ol>
                  <li>Client uploads media to Media Service (HTTP, not WebSocket: WebSocket is for text)</li>
                  <li>Media Service stores in S3, generates a CDN URL</li>
                  <li>Client sends a message with the media URL (not the binary) over WebSocket</li>
                  <li>Recipient fetches media from CDN</li>
                </ol>
              </li>
              <li><strong>Thumbnail generation</strong>: For images/videos, generate a low-res thumbnail (&lt; 10 KB) stored inline in the message: displayed before full media is downloaded</li>
              <li><strong>Size limits</strong>: Max file size ~100 MB. For large files, use multipart upload with resumable support</li>
            </ul>
          </section>

          <section>
            <h3>Push Notification Service</h3>
            <ul>
              <li><strong>When triggered</strong>: Chat Server detects recipient is OFFLINE (no session in Redis) → publishes to Kafka topic <code>push-notifications</code></li>
              <li><strong>Consumer</strong> picks up the event and sends via:
                <ul>
                  <li><strong>APNs</strong> (Apple Push Notification Service) for iOS</li>
                  <li><strong>FCM</strong> (Firebase Cloud Messaging) for Android</li>
                  <li><strong>Web Push</strong> for browser clients</li>
                </ul>
              </li>
              <li><strong>Notification content</strong>: "Alice sent you a message" (NOT the full message content: for E2EE, server can't read it)</li>
              <li><strong>Batching / collapsing</strong>: If multiple messages arrive while user is offline, collapse into "Alice sent you 5 messages" (not 5 separate push notifications)</li>
              <li><strong>Badge count</strong>: Update unread badge count via silent push (iOS) or data message (Android)</li>
              <li><strong>Rate limiting</strong>: Max 1 push per conversation per 30 seconds to avoid spamming</li>
            </ul>
          </section>

          <section>
            <h3>E2EE Key Service</h3>
            <ul>
              <li><strong>Public key directory</strong>: Each user registers their public key (identity key + signed pre-key + one-time pre-keys) with the server</li>
              <li><strong>Key exchange (X3DH)</strong>: When Alice wants to message Bob for the first time:
                <ol>
                  <li>Alice fetches Bob's pre-key bundle from Key Service</li>
                  <li>Alice performs X3DH to derive a shared secret</li>
                  <li>Alice encrypts the first message with this shared secret</li>
                  <li>Bob receives the message + Alice's ephemeral public key → derives the same shared secret</li>
                </ol>
              </li>
              <li><strong>Pre-key rotation</strong>: One-time pre-keys are consumed on use. Client periodically uploads new batches (100 pre-keys at a time). If exhausted → fall back to signed pre-key (less forward secrecy)</li>
              <li><strong>Double Ratchet</strong>: After initial key exchange, each message derives a new key: so compromise of one key doesn't expose other messages</li>
            </ul>
          </section>

          <section>
            <h3>End-to-End Encryption (E2EE)</h3>
            <ul>
              <li><strong>Signal Protocol</strong> (used by WhatsApp):
                <ul>
                  <li>Each user generates a key pair (public + private)</li>
                  <li>Public key registered with the server</li>
                  <li>Messages encrypted with recipient's public key on sender's device</li>
                  <li>Server stores encrypted ciphertext: cannot read the content</li>
                  <li>Key exchange uses X3DH (Extended Triple Diffie-Hellman)</li>
                  <li>Forward secrecy via Double Ratchet algorithm</li>
                </ul>
              </li>
            </ul>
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
            <h3>Send Message</h3>
            <CodeBlock language="json" code={sendMsgExample} />
          </section>
          <section>
            <h3>Receive Message</h3>
            <CodeBlock language="json" code={recvMsgExample} />
          </section>
          <section>
            <h3>Message Status Updates</h3>
            <CodeBlock language="json" code={statusExample} />
          </section>
          <section>
            <h3>REST APIs (for non-real-time operations)</h3>
            <CodeBlock language="http" code={restExample} />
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
            <h3>Cassandra: Messages</h3>
            <CodeBlock language="sql" code={messagesSchema} />
          </section>
          <section>
            <h3>Cassandra: Conversations per User</h3>
            <CodeBlock language="sql" code={userConvSchema} />
          </section>
          <section>
            <h3>Redis: Session &amp; Presence</h3>
            <CodeBlock language="text" code={`# Session (which server is user connected to)
Key:    session:{user_id}
Value:  Hash { server_id, connected_at, device_type }
TTL:    300 (5 min, refreshed by heartbeat)

# Presence
Key:    presence:{user_id}
Value:  "online"
TTL:    60 (refreshed by heartbeat every 30s)

# Last Seen (persisted separately)
Key:    last_seen:{user_id}
Value:  epoch_timestamp`} />
          </section>
          <section>
            <h3>MySQL: User &amp; Group Metadata</h3>
            <CodeBlock language="sql" code={usersSchema} />
            <CodeBlock language="sql" code={groupsSchema} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="text" code={`Topic: messages          (partitioned by conversation_id)
Topic: presence-updates  (partitioned by user_id)
Topic: push-notifications`} />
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
          <h3>General</h3>
          <ContentTable
            headers={["Technique", "Application"]}
            rows={[
              { technique: "Message persistence before ack", application: "Message written to Cassandra before server sends 'sent' ack to sender" },
              { technique: "Client-side retry", application: "Client retries sending if no ack received within timeout" },
              { technique: "Idempotent writes", application: "message_id generated by client → duplicate sends are idempotent" },
              { technique: "Multi-DC replication", application: "Cassandra + Redis replicated across data centers" },
            ]}
          />

          <h3>Problem-Specific</h3>

          <section>
            <h4>1. Chat Server Crashes (User Loses WebSocket)</h4>
            <ul>
              <li>Client detects connection loss, reconnects to another chat server</li>
              <li>New server registers new session in Redis</li>
              <li>Client sends "sync" request: "Give me all messages after message_id X"</li>
              <li>Server fetches from Cassandra and delivers missed messages</li>
              <li><strong>No messages lost</strong>: All messages are persisted in Cassandra before ack</li>
            </ul>
          </section>

          <section>
            <h4>2. Message Ordering</h4>
            <ul>
              <li>Scenario: Two rapid messages arrive at different servers out of order</li>
              <li><strong>Solution</strong>:
                <ul>
                  <li>Messages have Snowflake IDs (time-ordered within sender)</li>
                  <li>Client sorts by message_id before displaying</li>
                  <li>Server stores with clustering by message_id → reads are ordered</li>
                </ul>
              </li>
            </ul>
          </section>

          <section>
            <h4>3. Offline Message Delivery</h4>
            <ul>
              <li>User B is offline when User A sends a message</li>
              <li>Message is persisted in Cassandra</li>
              <li><code>unread_count</code> incremented in <code>user_conversations</code></li>
              <li>Push notification sent via APNs/FCM</li>
              <li>When User B comes online → sync: fetch all messages with <code>message_id &gt; last_seen_message_id</code></li>
            </ul>
          </section>

          <section>
            <h4>4. Group Message Fan-Out</h4>
            <ul>
              <li>256-member group: message must be delivered to 256 users</li>
              <li><strong>Solution</strong>: Don't fan out to all 256 as individual messages. Store once in DB. Each online member's chat server pulls/receives the message. Offline members sync on reconnect</li>
            </ul>
          </section>

          <section>
            <h4>5. Presence Thundering Herd</h4>
            <ul>
              <li>User with 10,000 contacts comes online → must notify all 10K contacts</li>
              <li><strong>Solution</strong>:
                <ul>
                  <li>Only notify contacts who have an active conversation open with this user</li>
                  <li>Batch presence updates (send every 5 seconds, not instantly)</li>
                  <li>For contacts not in the active view, fetch presence lazily when they open the chat</li>
                </ul>
              </li>
            </ul>
          </section>

          <section>
            <h4>6. Split Brain (Network Partition Between DCs)</h4>
            <ul>
              <li>Users in DC-A and DC-B both send messages to the same conversation</li>
              <li><strong>Solution</strong>: Cassandra's eventual consistency + LWW (Last-Write-Wins) with Snowflake timestamps. Both messages are preserved (no conflict for chat: append-only model)</li>
            </ul>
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
            <h3>Message Sync Protocol</h3>
            <ul>
              <li>Each client tracks <code>last_synced_message_id</code> per conversation</li>
              <li>On reconnect: <code>GET /messages?conversation_id=X&amp;after=last_synced_message_id</code></li>
              <li>For first-time device: full sync of recent N messages per conversation</li>
            </ul>
          </section>

          <section>
            <h3>Typing Indicators</h3>
            <ul>
              <li>User A starts typing → send <code>{'\u007b'}&quot;type&quot;: &quot;typing&quot;, &quot;conversation_id&quot;: &quot;...&quot;, &quot;user_id&quot;: &quot;...&quot;{'\u007d'}</code> over WebSocket</li>
              <li>Ephemeral: not persisted, only forwarded to online participants</li>
              <li>Auto-expires after 5 seconds of inactivity</li>
            </ul>
          </section>

          <section>
            <h3>Message Search</h3>
            <ul>
              <li>Full-text search on messages using <strong>Elasticsearch</strong></li>
              <li>Index: messages by <code>user_id</code> + <code>conversation_id</code> + <code>content</code></li>
              <li>Note: With E2EE, server can't index encrypted content. Search must happen client-side (WhatsApp approach)</li>
            </ul>
          </section>

          <section>
            <h3>Multi-Device Support</h3>
            <ul>
              <li>One user on phone + tablet + web simultaneously</li>
              <li>Session Service stores multiple sessions per user: <code>sessions:{'\u007b'}user_id{'\u007d'}</code> → SET of <code>{'{'}server_id, device_id{'}'}</code></li>
              <li>Messages delivered to ALL active devices</li>
              <li>Read receipts synced across devices</li>
            </ul>
          </section>

          <section>
            <h3>Rate Limiting</h3>
            <ul>
              <li>Max 100 messages per minute per user (prevent spam bots)</li>
              <li>Max 256 members per group (WhatsApp) or configurable (Slack)</li>
              <li>Max file size: 100 MB</li>
            </ul>
          </section>

          <section>
            <h3>Data Retention</h3>
            <ul>
              <li>Store messages for 90 days (WhatsApp doesn't store after delivery for E2EE)</li>
              <li>Or indefinitely (Slack enterprise) with archival to cold storage (S3 Glacier)</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Scope the chat modes first — 1:1, group, and channels have different fan-out and storage costs; pick one to depth, mention others.</li>
              <li>Draw the connection lifecycle: WebSocket handshake → session registry → heartbeat/reconnect — this is where scaling interviews focus.</li>
              <li>Guarantee per-conversation message ordering with a monotonic sequence ID; cross-conversation ordering is not required.</li>
              <li>Frame delivery guarantees using CAP Theorem and Consistency Models — online users get real-time push; offline users sync on reconnect.</li>
              <li>Persist messages through Kafka or a write-ahead log before acknowledging delivery, so crashes do not lose in-flight messages.</li>
              <li>For large groups, avoid naive broadcast — use a fan-out service or channel-based pub/sub rather than N individual WebSocket writes.</li>
              <li>Address multi-device sync: deliver to all active sessions and reconcile read receipts across devices.</li>
              <li>Common pitfall: storing every WebSocket on a single server without a connection registry and sticky routing strategy.</li>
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
            <h3>WebSocket vs Long Polling vs SSE: Why WebSocket?</h3>
            <ContentTable
              headers={["Protocol", "How", "Latency", "Bi-directional", "Connection Cost", "Best For"]}
              rows={[
                { protocol: "WebSocket ⭐", how: "Persistent TCP connection, full-duplex", latency: "< 100ms", bidir: "✓ (both ways)", cost: "1 TCP connection per client", best: "Chat, gaming, collaborative editing" },
                { protocol: "Long Polling", how: "Client sends request, server holds until data available", latency: "100-500ms", bidir: "✗ (simulated)", cost: "New HTTP request per message received", best: "Fallback when WebSocket not available" },
                { protocol: "SSE", how: "Persistent HTTP connection, server to client only", latency: "< 100ms", bidir: "✗ (server to client only)", cost: "1 HTTP connection per client", best: "News feeds, notifications" },
                { protocol: "HTTP Polling", how: "Client polls every N seconds", latency: "N seconds", bidir: "✗", cost: "New HTTP request every N seconds", best: "Not suitable for chat" },
              ]}
            />
            <p><strong>Why WebSocket is ideal for chat</strong>:</p>
            <ol>
              <li>Bi-directional: Client sends messages AND receives messages on the same connection</li>
              <li>Low latency: No HTTP overhead per message (WebSocket frames are tiny: 2-14 bytes header vs 200+ bytes for HTTP headers)</li>
              <li>Efficient: 500M users × 1 WebSocket each = 500M connections. With HTTP polling every 1s, that's 500M HTTP requests/sec (30× the load)</li>
            </ol>
            <p><strong>When Long Polling is acceptable</strong>: As a WebSocket fallback behind corporate proxies that block WebSocket upgrades. Implement auto-detection: try WebSocket → if fails, fall back to Long Polling.</p>
          </section>

          <section>
            <h3>Why Cassandra for Messages (Not MySQL/PostgreSQL/MongoDB)?</h3>
            <CodeBlock language="text" code={`Message access patterns:
  1. Write a message (append-only, VERY frequent)
  2. Read recent messages for a conversation (time-range query, VERY frequent)
  3. Search messages (not on Cassandra — use Elasticsearch)
  4. Never: JOINs, transactions, or complex queries on messages

Cassandra ✓:
  - Partition key = conversation_id → all messages for a conversation on same node
  - Clustering key = message_id (time-sorted) → efficient range reads
  - LSM-tree storage → optimized for high write throughput (50K msgs/sec easily)
  - TTL support → auto-expire messages after retention period
  - Linear horizontal scaling → add nodes as message volume grows
  - Multi-DC replication built-in → low latency reads globally

MySQL/PostgreSQL ✗:
  - Single-writer primary → write bottleneck at scale
  - Sharding required (by conversation_id) — Cassandra gives this natively
  - No built-in TTL → need cron jobs for data cleanup

MongoDB:
  - Could work (document model, sharding, TTL indexes)
  - But: Cassandra's time-series data model (partition + clustering key) is a
    more natural fit for "messages ordered by time within a conversation"
  - MongoDB's WiredTiger engine handles writes well but Cassandra's LSM-tree
    is better for append-heavy workloads`} />
          </section>

          <section>
            <h3>E2EE: Why Signal Protocol (Not PGP/TLS)?</h3>
            <CodeBlock language="text" code={`Option 1: TLS only (transport encryption)
  ✓ Simple — HTTPS encrypts in transit
  ✗ Server sees plaintext → compromised server exposes all messages
  ✗ Government subpoena → server can hand over messages

Option 2: PGP (Pretty Good Privacy)
  ✓ End-to-end encrypted
  ✗ No forward secrecy (one key compromise exposes ALL past messages)
  ✗ Manual key management (user must manage public/private keys)
  ✗ No key ratcheting → same key for all messages in a session

Option 3: Signal Protocol ⭐ (Double Ratchet)
  ✓ End-to-end encrypted
  ✓ Forward secrecy (new ephemeral key per message → past messages safe even if key leaked)
  ✓ Post-compromise security (future messages safe after device recovers from compromise)
  ✓ Transparent key exchange (Diffie-Hellman, no manual key sharing)
  ✗ Complex implementation
  ✗ Server cannot index/search message content (search must be client-side)

Why Signal Protocol wins:
  - Forward secrecy is critical: leaked key only compromises ONE message, not all history
  - Double Ratchet derives a new key per message → each message has a unique encryption key
  - Used by: WhatsApp, Signal, Facebook Messenger (secret conversations), Skype`} />
          </section>

          <section>
            <h3>Message Ordering: The Distributed Systems Challenge</h3>
            <CodeBlock language="text" code={`Problem: User A sends "Hello" then "How are you?" from two different devices.
  Due to network delays, "How are you?" might arrive at the server BEFORE "Hello"

Solutions:
  1. Client-generated timestamp → but clocks are not synchronized across devices

  2. Snowflake ID ⭐ (recommended):
     - Server assigns a monotonically increasing ID on receipt
     - Within a single server: guaranteed ordered
     - Across servers: approximately ordered (Snowflake embeds timestamp)
     - Per-conversation ordering: route all messages for a conversation to
       the same Kafka partition (partition key = conversation_id) → strict FIFO

  3. Lamport Clock / Vector Clock:
     - Tracks causal ordering (A happened before B)
     - Overkill for chat — Snowflake + Kafka partition ordering is sufficient

  4. Client sequence number:
     - Each client maintains a per-conversation sequence counter
     - Server detects gaps: "Got seq 5, missing seq 4" → requests retransmission
     - Useful for offline-first sync`} />
          </section>

          <section>
            <h3>Connection Management: The WebSocket Server Scaling Problem</h3>
            <CodeBlock language="text" code={`Problem: 500M WebSocket connections. Each connection is stateful (tied to one server).
  If a server dies, all its connections are lost.

Solution 1: Sticky Load Balancing
  - L4 LB hashes client IP → always routes to same WS server
  - ✓ Simple
  - ✗ Uneven distribution; server failure drops all its clients

Solution 2: Connection Registry (Redis) ⭐
  - Redis stores: user_id → {ws_server_id, device_id}
  - When message needs to be delivered:
    1. Lookup recipient's WS server from Redis
    2. Send message to that server via internal RPC
    3. Server pushes to client over existing WebSocket
  - ✓ Decoupled: any server can route to any other
  - ✓ Server failure: client reconnects to any server, Redis updated
  - ✗ Extra hop (Redis lookup + internal RPC)

Solution 3: Pub/Sub Fan-Out
  - Each WS server subscribes to user-specific Redis Pub/Sub channels
  - Message for user X → PUBLISH to channel "user:X" → reaches the right server
  - ✓ Simpler than direct RPC routing
  - ✗ Redis Pub/Sub doesn't persist → if server is down, message lost from this channel
  - → Combine with message store (Cassandra) for durability

Production approach:
  Redis for connection registry + internal gRPC for message delivery +
  Cassandra for persistence + Kafka for async processing`} />
          </section>

          <section>
            <h3>Group Chat: Small Groups vs Large Channels</h3>
            <CodeBlock language="text" code={`Small Groups (< 256 members, WhatsApp-style):
  - Store members list in a Redis SET
  - Message delivery: iterate members, send to each connected user
  - Fan-out is small (< 256) → done synchronously
  - Every member gets every message (no threading)

Large Channels (1000+ members, Slack/Discord-style):
  - Message delivery is fan-out-on-read (too expensive to push to 100K members)
  - Channel messages stored in Cassandra
  - Client polls for new messages or subscribes to channel WebSocket room
  - Unread count tracked per user per channel (Redis counter)
  - Threading: messages have parent_id → tree structure (like Reddit comments)

  Why fan-out-on-read for large channels:
    10K members × 100 messages/hour = 1M deliveries/hour per channel
    With 1000 active channels = 1B deliveries/hour → infeasible with fan-out-on-write
    Instead: each member fetches new messages when they open the channel`} />
          </section>
        </div>
      ),
    },
  ],
};
