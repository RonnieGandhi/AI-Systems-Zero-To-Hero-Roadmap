import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Daily active users (DAU)", calculation: "Given product scale", value: "50M" },
  { metric: "Peak concurrent connections", calculation: "Estimated 20% active peak concurrency", value: "~10M concurrent WebSockets" },
  { metric: "Daily messages processed", calculation: "50M DAU x 10 messages per user", value: "500M messages / day" },
  { metric: "Average message throughput", calculation: "500M messages ÷ 86,400 seconds", value: "~5,787 messages / sec" },
  { metric: "Peak message throughput (10x)", calculation: "Peak surge traffic multiplier", value: "~58,000 messages / sec" },
  { metric: "Average text message payload", calculation: "Text, metadata, and encryption wrappers", value: "~200 bytes" },
  { metric: "Daily text storage volume", calculation: "500M x 200 bytes", value: "~100 GB / day (36.5 TB / year)" },
  { metric: "Daily media storage volume (10%)", calculation: "50M media messages x 500 KB average", value: "~25 TB / day (Amazon S3)" },
];

const clientWebSocketInterfaces = `export type MessageContentType = "text" | "image" | "video" | "audio" | "document";
export type DeliveryReceiptStatus = "sent" | "delivered" | "read";

export interface SendMessagePayload {
  type: "send_message";
  clientMessageId: string; // Client-generated UUID for retry idempotency
  conversationId: string;
  contentType: MessageContentType;
  content: string; // Plaintext or E2EE encrypted ciphertext
  mediaUrl?: string; // Encrypted media blob URL (if media attachment)
  encryptedMediaKey?: string; // Client-encrypted symmetric media key
  encryptedThumbnail?: string; // Client-encrypted base64 thumbnail preview
  clientTimestamp: number;
}

export interface ServerAckPayload {
  type: "ack";
  clientMessageId: string;
  serverMessageId: string; // Globally unique 64-bit Snowflake ID (server message identity & correlation)
  conversationId: string;
  conversationSeq: number; // Monotonically increasing sequence within this conversation
  status: "sent"; // Confirms durable acceptance in Cassandra (not recipient delivery)
  serverTimestamp: number;
}

export interface IncomingMessagePush {
  type: "new_message";
  messageId: string;
  conversationId: string;
  conversationSeq: number; // Deterministic sequence number for client ordering
  senderId: string;
  contentType: MessageContentType;
  content: string;
  mediaUrl?: string;
  encryptedMediaKey?: string;
  encryptedThumbnail?: string;
  timestamp: number;
}

export interface DeliveryStatusUpdate {
  type: "message_status";
  conversationId: string;
  messageId: string;
  conversationSeq: number;
  recipientId: string;
  deviceId?: string; // Device acknowledging delivery
  status: DeliveryReceiptStatus;
  timestamp: number;
}

export interface ReadCursorUpdate {
  type: "read_cursor";
  conversationId: string;
  readUpToSeq: number; // Highest conversation sequence number read by the user
  timestamp: number;
}

export interface UserPresenceEvent {
  type: "presence_change";
  userId: string;
  status: "online" | "offline";
  lastActiveTimestamp?: number;
}

export interface RealtimeChatClient {
  sendMessage(payload: SendMessagePayload): Promise<ServerAckPayload>;
  sendReceipt(status: DeliveryStatusUpdate): Promise<void>;
  updateReadCursor(update: ReadCursorUpdate): Promise<void>;
  syncConversation(conversationId: string, afterSeq: number, limit?: number): Promise<IncomingMessagePush[]>;
}`;

const sendMsgExample = `{
  "type": "send_message",
  "client_message_id": "c9a1b8e4-7d2f-4a31-90ef-112233445566",
  "conversation_id": "conv_8839102830",
  "content_type": "text",
  "content": "Hey, are we still meeting at 3 PM?",
  "client_timestamp": 1710320000000
}`;

const serverAckExample = `{
  "type": "ack",
  "client_message_id": "c9a1b8e4-7d2f-4a31-90ef-112233445566",
  "server_message_id": "1541815603606036480",
  "conversation_id": "conv_8839102830",
  "conversation_seq": 48201,
  "status": "sent",
  "server_timestamp": 1710320000045
}`;

const recvMsgExample = `{
  "type": "new_message",
  "message_id": "1541815603606036480",
  "conversation_id": "conv_8839102830",
  "conversation_seq": 48201,
  "sender_id": "usr_99201481",
  "content_type": "text",
  "content": "Hey, are we still meeting at 3 PM?",
  "timestamp": 1710320000045
}`;

const statusExample = `{
  "type": "message_status",
  "conversation_id": "conv_8839102830",
  "message_id": "1541815603606036480",
  "conversation_seq": 48201,
  "recipient_id": "usr_10293847",
  "status": "read",
  "timestamp": 1710320001200
}`;

const restExample = `GET /api/v1/conversations/{conversation_id}/messages?after_seq={conversation_seq}&limit=50
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "messages": [
    {
      "message_id": "1541815603606036480",
      "conversation_id": "conv_8839102830",
      "conversation_seq": 48201,
      "sender_id": "usr_99201481",
      "content": "Hey, are we still meeting at 3 PM?",
      "content_type": "text",
      "created_at": "2026-03-13T10:00:00.045Z"
    }
  ],
  "next_cursor_seq": 48201,
  "has_more": false
}

POST /api/v1/groups
Authorization: Bearer <user_token>
Content-Type: application/json

{
  "name": "Architecture Working Group",
  "member_ids": ["usr_99201481", "usr_10293847", "usr_55667788"]
}

HTTP/1.1 201 Created
Content-Type: application/json

{
  "group_id": "grp_3344556677",
  "created_at": "2026-03-13T10:05:00.000Z"
}`;

const messagesSchema = `CREATE TABLE messages (
    conversation_id       UUID,
    bucket                INT,          -- Sequence bucket (conversation_seq / 100000) to bound partition size
    conversation_seq      BIGINT,       -- Monotonically increasing sequence within this conversation
    message_id            BIGINT,       -- Globally unique 64-bit Snowflake ID (server message identity & lookup)
    sender_id             UUID,
    content               TEXT,         -- Encrypted ciphertext or plaintext
    content_type          VARCHAR(32),  -- 'text', 'image', 'video', 'voice', 'document'
    media_url             TEXT,         -- Object storage reference for encrypted media blob
    encrypted_media_key   TEXT,         -- Client-encrypted symmetric key for media decryption
    encrypted_thumbnail   TEXT,         -- Client-encrypted preview thumbnail
    created_at            TIMESTAMP,
    PRIMARY KEY ((conversation_id, bucket), conversation_seq)
) WITH CLUSTERING ORDER BY (conversation_seq DESC);`;

const userConvSchema = `CREATE TABLE user_conversations (
    user_id              UUID,
    last_message_at      TIMESTAMP,
    conversation_id      UUID,
    conversation_type    VARCHAR(16),  -- '1:1' or 'group'
    last_read_seq        BIGINT,       -- User's local read watermark in this conversation
    last_message_preview TEXT,
    unread_count         INT,
    PRIMARY KEY (user_id, last_message_at)
) WITH CLUSTERING ORDER BY (last_message_at DESC);`;

const usersSchema = `CREATE TABLE users (
    user_id     UUID PRIMARY KEY,
    phone       VARCHAR(20) UNIQUE,
    name        VARCHAR(128),
    avatar_url  TEXT,
    public_key  BLOB,           -- Identity public key for E2EE
    created_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);`;

const groupsSchema = `CREATE TABLE groups (
    group_id    UUID PRIMARY KEY,
    name        VARCHAR(256),
    avatar_url  TEXT,
    created_by  UUID,
    max_members INT DEFAULT 256,
    created_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE group_members (
    group_id    UUID,
    user_id     UUID,
    role        VARCHAR(16) DEFAULT 'member', -- 'admin', 'member'
    joined_at   TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (group_id, user_id)
);`;

const kafkaEventDesign = `Topic: group-fanout
  Partitions: 64
  Partition key: group_id
  Retention: 24 hours
  Producer: Group Service when coordinating asynchronous fan-out for groups with many participants
  Event Schema: { message_id, conversation_id, conversation_seq, sender_id, payload, timestamp }

Topic: push-notifications
  Partitions: 64
  Partition key: user_id
  Retention: 7 days
  Producer: Chat Gateway Server when recipient has no active sessions
  Event Schema: { user_id, conversation_id, sender_name, unread_count, collapse_key }

Consumer Groups:
  1. group-fanout-workers: Resolves group membership rosters and dispatches to member chat servers via Redis Pub/Sub
  2. push-workers: Dispatches batched push notifications to Apple APNs and Google FCM
  Dead Letter Queue: push-notifications-dlq after 3 retries

Synchronous Ingress Flow:
  Client WebSocket frame -> Chat Gateway validates auth & payload -> Message Service allocates monotonically increasing conversation_seq and persists to Cassandra with local quorum -> Server ACK returned to sender -> Chat Gateway queries Session Service in Redis for active recipient device sockets

Cross-Pod Delivery & Offline Catch-Up Flow:
  If recipient is ONLINE on another server -> Publish to recipient server Redis Pub/Sub channel (fast path)
  If delivery fails, socket disconnects, or session is stale -> No message is lost; Cassandra holds durable copy
  If recipient has no active sessions -> Publish wake-up event to push-notifications Kafka topic
  Authoritative recovery -> Offline and reconnecting clients sync missing messages directly from Cassandra by querying where conversation_seq > last_synced_conversation_seq across sequence buckets`;

const commonApiErrors = buildApiErrors(["realtime"], []);

export const content: ProblemContent = {
  slug: "07-real-time-chat",
  quickCard: {
    kind: "hld",
    archetype: "Ten million stateful WebSockets where a per-conversation sequence and write-before-ACK in Cassandra make delivery ordered, durable and recoverable on reconnect.",
    decisions: [
      { choice: "WebSocket gateways plus a Redis session registry", why: "Each gateway holds about 100,000 sockets, and `sessions:{user_id}` maps every device to its `server_id` with a 5-minute TTL." },
      { choice: "Persist to Cassandra with local quorum before the ACK", why: "An ACK means durable, so a gateway crash or dropped signal never loses an acknowledged message." },
      { choice: "Server-assigned `conversation_seq` from a per-conversation sequencer", why: "Only per-conversation order matters, and `clientMessageId` makes client resends idempotent." },
      { choice: "Redis Pub/Sub fast path with Cassandra as the source of truth", why: "Cross-pod routing takes sub-5 ms, and any lost signal is repaired by sync on `conversation_seq` at reconnect." },
      { choice: "Partition key `(conversation_id, bucket)`", why: "`bucket` is `conversation_seq / 100000`, which bounds partition size even for very active groups." },
      { choice: "Write fan-out up to 256 members, read fan-out for 1,000+", why: "Pushing to every member of a huge channel causes quadratic write amplification." },
    ],
    numbers: [
      { label: "peak concurrent WebSockets", value: "10 million" },
      { label: "sockets per gateway instance", value: "100,000" },
      { label: "peak message throughput per second", value: "58,000" },
      { label: "online delivery latency", value: "p99 < 100 ms" },
    ],
    failures: [
      { what: "A gateway crashes and all its sockets drop", fix: "Clients reconnect with backoff to another pod, which re-registers `server_id` and syncs from `last_synced_conversation_seq`." },
      { what: "The Redis session registry partitions", fix: "Drain affected gateways, let clients reconnect with jitter, and fall back to durable Cassandra history sync." },
      { what: "A viral group creates a hot Cassandra partition", fix: "Bucket by sequence range, apply temporary per-user rate limits in the group, and pre-warm coordinators." },
    ],
    followUps: [
      "How do read receipts work in a large group without an N-squared event storm?",
      "How does the design change for a channel with thousands of members?",
      "What changes on the server if end-to-end encryption is required?",
    ],
  },
  stars: 4,
  category: "messaging",
  difficulty: "medium",
  companies: ["Meta", "Slack", "Microsoft", "Discord"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: [
    "03-network-protocols-http-grpc-websocket-dns",
    "31-system-design-interview-patterns",
    "12-caching-patterns-and-invalidation",
    "17-message-queues-fundamentals",
    "37-backpressure-and-load-shedding",
    "39-real-time-delivery-websocket-sse-and-polling",
    "02-client-server-vs-peer-to-peer",
  ],
  seniorDepth: {
    slug: "07-real-time-chat",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "Address the stateful connection challenge. Structure WebSocket gateway scaling using consistent hash routing, multi-device session registries in Redis, per-conversation sequence ordering, group fan-out, and offline delivery without blocking the hot path.",
      arch50:
        "Design read receipts via monotonic cursor updates, debounced presence tracking, ephemeral typing indicators, and media upload pipelines. Compare server-assigned conversation sequence IDs against client-side deduplication keys.",
      arch75:
        "Staff-level depth: End-to-end encryption key exchange via Signal protocol (X3DH and Double Ratchet), client-side media encryption, Sender Keys for group encryption, multi-device synchronization, and connection handling at 100M concurrent users.",
    },
    preamble: {
      prompt:
        "Design a real-time messaging application like WhatsApp or Slack. Users send one-to-one and group messages with sub-second delivery. The system must support offline message delivery, read receipts, online presence tracking, media sharing, and optional end-to-end encryption.",
      clarifyingQuestions: [
        {
          question: "What is the expected group size distribution: private small chats or large broadcast channels?",
          why: "A bounded private group of up to 256 members uses write fan-out, whereas large channels with thousands of members require fan-out on read to prevent quadratic write amplification.",
        },
        {
          question: "Do we require strict message ordering across conversations or only within a single conversation?",
          why: "Per-conversation total order requires a single sequence authority per conversation ID, while global ordering across disparate chats is unnecessary.",
        },
        {
          question: "Is message delivery online-only or must offline messages be durably buffered?",
          why: "Offline delivery mandates durable persistence before acknowledging message receipt to prevent data loss during network disconnects.",
        },
        {
          question: "Is end-to-end encryption required, or can the server parse message plaintext?",
          why: "End-to-end encryption restricts the server to storing opaque ciphertext, shifting full-text search, moderation parsing, and read receipt verification to client devices.",
        },
      ],
      inScope: [
        "One-to-one and group messaging with sub-second delivery",
        "Horizontal scaling of stateful WebSocket connection gateways",
        "Message persistence, ordering, and offline sync retrieval",
        "Delivery receipts (sent, delivered, read) and user presence",
        "High-level end-to-end encryption architecture using the Signal Protocol",
      ],
      outOfScope: [
        "Live voice and video streaming infrastructure (WebRTC mesh and SFU topologies)",
        "Deep cryptographic implementation of zero-knowledge proofs",
        "Enterprise single sign-on and billing integrations",
      ],
      assumptions: [
        "50 million daily active users generating 500 million messages daily",
        "10 million peak concurrent WebSocket connections across the gateway tier",
        "Private small groups bounded up to 256 members, and large public channels with 1,000+ members handled via read fan-out",
        "Sub-100 ms delivery latency between online users and 99.9% delivery within 5 seconds",
      ],
    },
    probes: [
      {
        question: "How do you scale WebSocket connections to 10 million concurrent users across chat servers?",
        answer:
          "WebSocket connections are stateful TCP connections terminated at an edge gateway fleet. Each gateway instance manages approximately 100,000 concurrent sockets using event-driven I/O (such as epoll on Linux or kqueue on BSD), requiring roughly 6.4 GB of RAM per instance for 64 KB connection buffers. Around 100 chat servers support 10 million active connections. A central Session Service backed by Redis maps each user ID to a collection of active device session descriptors. L4 load balancers distribute long-lived TCP connections across the gateway fleet, while TLS termination occurs at a TLS-aware edge proxy/gateway layer (or L7 ingress), and heartbeats sent every 30 seconds refresh connection leases in Redis.",
        level: "senior",
      },
      {
        question: "How do you guarantee message ordering within a single conversation?",
        answer:
          "Message ordering within a single conversation is guaranteed by separating global identity from conversation sequence position. The client sends a unique client-side UUID (clientMessageId) for retry idempotency. The Message Service acts as the sequencing authority for that conversation ID, coordinating writes through a conversation partition sequencer to assign a monotonically increasing conversation_seq and persisting the record into Cassandra with local quorum before returning an ingress ACK. The client-generated clientMessageId ensures retry idempotency, while the server-assigned 64-bit Snowflake message_id provides globally unique server-side message identity, and conversation_seq establishes deterministic total ordering. Clients buffer packets and render messages strictly by conversation_seq.",
        level: "senior",
      },
      {
        question: "How does the system execute message fan-out for private groups vs large public channels?",
        answer:
          "For private small groups (up to 256 members), the Message Service persists the payload once in Cassandra under the group conversation ID, and the Gateway performs write fan-out by querying active device sessions in Redis and publishing messages directly to member chat servers via Redis Pub/Sub. For large public channels (1,000+ members in enterprise chats), the system avoids quadratic write amplification by writing the message once to the channel timeline and having clients subscribe to room channels or fetch recent messages on demand via fan-out on read.",
        level: "senior",
      },
      {
        question: "How do you implement read receipts without generating quadratic N-squared network storms in groups?",
        answer:
          "Rather than broadcasting individual read events for every single message, the client maintains a read cursor representing the highest conversation_seq viewed in a conversation. When the user opens a chat or scrolls to the bottom, the client sends a single read_up_to_seq update. For one-to-one chats, the server notifies the sender only when the cursor advances. For group chats, the server aggregates read states lazily, updating a counter in Redis and exposing summary views (such as 12 of 15 members read) on demand rather than broadcasting individual push notifications to all participants.",
        level: "staff",
      },
      {
        question: "What happens when an offline user reconnects after missing hours of chat activity?",
        answer:
          "While offline, incoming messages are durably persisted in Cassandra, unread counters increment, and collapsed push notifications alert the user. When the client establishes a new WebSocket connection, the gateway registers the active device session and triggers a catch-up sync. The client provides its last synced conversation sequence cursor (last_synced_conversation_seq). The Message Service maps this cursor to the appropriate Cassandra sequence bucket and fetches missing messages in paginated 50-item batches, advancing across subsequent buckets as needed. The client deduplicates payloads using message_id before rendering.",
        level: "senior",
      },
      {
        question: "How does end-to-end encryption alter the architecture of servers and supporting services?",
        answer:
          "Under end-to-end encryption, the server functions strictly as an untrusted blind relay and public key directory. Key exchange uses the Signal Protocol with Extended Triple Diffie-Hellman (X3DH) and Double Ratchet. The server stores only pre-key bundles and encrypted ciphertext, meaning server-side full-text search, content moderation parsing, and server-side preview generation are impossible. For group chats, clients maintain ratchet-based sender-key state distributed to participants over pairwise encrypted channels, rotating keys whenever membership changes.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Monolithic Gateway with Relational Message Storage",
        description:
          "Single-cluster monolithic service maintaining in-memory WebSocket connection maps with PostgreSQL message storage. Sufficient for early prototypes with fewer than 10,000 concurrent users.",
        components: ["Monolithic Web API", "PostgreSQL Database", "Single Node WebSocket Server"],
        trigger: "Concurrent connection count saturates single-node socket limits and connection memory.",
      },
      {
        phase: "Phase 2: Distributed Connection Gateway Fleet with Cassandra and Pub/Sub",
        description:
          "Dedicated stateful connection gateway fleet coordinated by a multi-device Redis session registry. Cassandra stores time-series messages by conversation ID and sequence bucket, while Redis Pub/Sub handles cross-pod delivery and Kafka drives push notifications and group fan-out.",
        components: ["Gateway Server Fleet", "Redis Session Registry", "Cassandra Message Store", "Kafka Fan-Out Queue", "APNs and FCM Push Service"],
        trigger: "Active group chats and multi-region user growth require sub-100 ms global delivery and partitioned fan-out.",
      },
      {
        phase: "Phase 3: Multi-Region Replication and End-to-End Encryption Directory",
        description:
          "Multi-datacenter Cassandra replication with local quorum writes, an end-to-end encryption public key directory, client-side encrypted media pipelines, and edge CDN distribution.",
        components: ["Multi-DC Cassandra", "E2EE Key Management Service", "Amazon S3 Object Storage", "CloudFront CDN", "Regional Gateway Clusters"],
        trigger: "Global expansion mandates local low-latency connection termination and strict privacy compliance.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "One-to-one message delivery (online recipient)",
          target: "p99 < 100 ms",
          rationale: "Ensures immediate conversational feel over active WebSocket connections",
        },
        {
          metric: "Offline message push notification dispatch",
          target: "p99 < 5 seconds",
          rationale: "Accounts for Kafka event queuing and external APNs or FCM delivery latency",
        },
        {
          metric: "WebSocket connection handshake success rate",
          target: "99.95%",
          rationale: "Guarantees reliable socket establishment during client reconnect surges",
        },
        {
          metric: "Message durability guarantee",
          target: "99.999%",
          rationale: "Write-before-ACK persistence with local quorum in Cassandra ensures acknowledged messages are durably committed before confirming to sender",
        },
      ],
      incidents: [
        {
          scenario: "Redis session registry partition causes cross-pod message delivery failures",
          detection: "Cross-pod delivery error rates rise while WebSocket connections remain healthy",
          mitigation:
            "Drain affected gateway pods, allow clients to reconnect with exponential jitter, and fall back to durable Cassandra history sync upon reconnect.",
        },
        {
          scenario: "Hot Cassandra partition caused by an active viral group conversation",
          detection: "Write latency spikes for a specific conversation ID with coordinator timeouts",
          mitigation:
            "Partition messages into sequence-range buckets (such as conversation_seq / 100,000), apply temporary rate limits per user within the group, and pre-warm Cassandra coordinators.",
        },
        {
          scenario: "Thundering herd push notification storm following regional network recovery",
          detection: "Push notification queue lag grows and APNs or FCM return HTTP 429 rate limit responses",
          mitigation:
            "Collapse multiple pending messages into single digest notifications, prioritize one-to-one direct messages over group alerts, and enforce backoff on client reconnect waves.",
        },
      ],
      costDrivers: [
        "Stateful WebSocket gateway fleet: managing 10 million concurrent TCP sockets requires significant memory across roughly 100 gateway nodes",
        "Cassandra storage cluster: storing 500 million messages daily consumes approximately 36.5 TB per year before compression and replication",
        "Push notification delivery: external push notification services and mobile carrier SMS fallbacks constitute major recurring operational costs",
        "Media storage and CDN bandwidth: rich image and video attachments in S3 and CloudFront dominate aggregate infrastructure spend",
      ],
      multiRegion:
        "User sessions terminate at the closest geographical edge gateway cluster. Conversation data resides in Cassandra using multi-region asynchronous replication with local quorum consistency. Cross-region messages route through internal backbone message brokers to reach recipient gateways with under 200 ms inter-continental latency.",
    },
  },
  title: "Design a Real-Time Chat Application (WhatsApp / Slack)",
  order: 7,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Real-time chat architectures balance low-latency full-duplex socket transport with persistent history and offline notification pipelines.
          </p>
          <ul>
            <li><strong>One-to-One Direct Messaging</strong>: Send and receive real-time text and multimedia messages between two users.</li>
            <li><strong>Group Messaging</strong>: Support private group conversations with up to 256 participants as well as large public channels.</li>
            <li><strong>Online and Offline Presence</strong>: Track real-time connection status (online, offline, and last seen timestamps).</li>
            <li><strong>Delivery and Read Receipts</strong>: Track message lifecycle states including sent (durably accepted), delivered to recipient device, and read by recipient.</li>
            <li><strong>Media Sharing</strong>: Securely upload, preview, and share images, videos, audio clips, and documents.</li>
            <li><strong>Message History Synchronization</strong>: Durably store messages and support paginated historical retrieval across multiple devices using conversation sequence cursors.</li>
            <li><strong>Offline Push Notifications</strong>: Alert disconnected recipients through mobile push notifications when new messages arrive without leaking private message content.</li>
            <li><strong>End-to-End Encryption</strong>: Optional client-side encryption ensuring the server acts only as an opaque ciphertext relay.</li>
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
          <p>
            Chat systems prioritize message delivery latency, deterministic per-conversation ordering, and continuous availability across transient mobile disconnects.
          </p>
          <ul>
            <li><strong>Ultra-Low Latency</strong>: Deliver messages between online users in under 100 ms at p99.</li>
            <li><strong>High Availability</strong>: Maintain 99.99% service availability with graceful degradation during gateway node failures.</li>
            <li><strong>Deterministic Per-Conversation Ordering</strong>: Guarantee that messages within any given conversation render in exact sequence order defined by the conversation sequencing authority.</li>
            <li><strong>High Durability (Write-Before-ACK)</strong>: Persist all incoming messages to disk in Cassandra with local quorum consistency before returning an ingress acknowledgment to the sender.</li>
            <li><strong>Massive Scalability</strong>: Support 50 million daily active users and 10 million concurrent WebSocket connections.</li>
            <li><strong>At-Least-Once Delivery with Deduplication</strong>: Ensure reliable message delivery while client applications deduplicate via unique message IDs and servers enforce send idempotency via clientMessageId.</li>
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
          <p>
            Evaluating socket connection density, message throughput, and storage growth dictates gateway fleet sizing and database partitioning.
          </p>
          <CapacityTable rows={capacityRows} />
          <h4>Throughput and Storage Sizing Details</h4>
          <ul>
            <li><strong>Connection Gateway Sizing</strong>: 10 million concurrent connections handled across gateway servers supporting 100,000 connections each requires roughly 100 stateful chat server instances. Each connection allocates 64 KB of kernel and user-space socket buffers (~6.4 GB RAM per instance).</li>
            <li><strong>Message Throughput</strong>: 500 million messages daily averages roughly 5,787 messages per second, with peak traffic reaching approximately 58,000 messages per second during major events.</li>
            <li><strong>Text Storage Growth</strong>: 500 million messages at 200 bytes each generates 100 GB of text storage daily, totaling approximately 36.5 TB per year before replication.</li>
            <li><strong>Media Storage Growth</strong>: If 10% of messages include media attachments averaging 500 KB, media storage grows by 25 TB daily, managed via Amazon S3 with automated lifecycle transitions to cold storage.</li>
          </ul>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              Interview strategy: Separate stateful WebSocket connection termination from stateless business services and the Message Service persistence layer. Explain how the Session Service in Redis coordinates cross-pod message routing when sender and receiver devices terminate on different gateway instances.
            </p>
          </div>
          <p>
            The system separates stateful WebSocket termination from message sequencing, business logic, and persistent storage. Each connected device maintains an open WebSocket with an assigned Chat Gateway Server.
          </p>
          <p>
            When a message arrives, the Chat Gateway delegates persistence to the Message Service, which assigns a monotonic sequence number within that conversation and commits the record to Cassandra with local quorum consistency. Once persisted, the gateway returns a server ACK ({'{'}status: &quot;sent&quot;, server_message_id, conversation_seq{'}'}) to the sender and queries the Session Service in Redis to locate active device sockets for the recipient. If the recipient is connected to another gateway instance, the message routes via the Redis Pub/Sub fast path directly to the recipient&apos;s gateway instance. If the delivery signal fails or the socket disconnects, the message is already durable in Cassandra and will be retrieved during client sync. If the recipient has no active sessions, the gateway publishes a wake-up event to the Push Notification Service via Kafka.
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
          <p>
            Comprehensive breakdown of WebSocket connection lifecycle, multi-device routing, sequence allocation, bounded time-series storage in Cassandra, group fan-out strategies, presence tracking, and end-to-end encryption.
          </p>

          <section>
            <h3>WebSocket Connection Gateway Layer</h3>
            <p>
              The gateway fleet manages persistent full-duplex TCP connections, handling socket keep-alives, connection heartbeats, and client reconnection storms.
            </p>
            <ul>
              <li><strong>Transport Protocol</strong>: WebSocket provides full-duplex framing with tiny headers (2 to 14 bytes) compared to HTTP request-response overhead.</li>
              <li><strong>Connection Density</strong>: Each instance runs an event-driven networking runtime (Netty or Go epoll/kqueue) managing approximately 100,000 concurrent sockets with 64 KB buffers.</li>
              <li><strong>Load Balancing</strong>: L4 load balancers distribute long-lived TCP connections across the gateway fleet, while TLS termination is handled by a TLS-aware edge proxy or gateway ingress, with the Session Service in Redis acting as the authoritative registry for user device locations.</li>
              <li><strong>Session Heartbeats</strong>: Clients dispatch lightweight ping frames every 30 seconds. If no heartbeat arrives within 90 seconds, the gateway terminates the connection and removes the device session.</li>
            </ul>
          </section>

          <section>
            <h3>Session Registry Service (Redis)</h3>
            <p>
              The Session Service maintains an in-memory directory mapping user IDs to their active device sessions, server identifiers, and socket descriptors.
            </p>
            <ul>
              <li><strong>Multi-Device Data Model</strong>: Stored as <code>sessions:{'{'}user_id{'}'}</code> containing a hash of active device records, where each field maps a <code>device_id</code> to its host <code>server_id</code>, connection timestamp, and last heartbeat.</li>
              <li><strong>Automatic Expiration</strong>: Each device session carries a 5-minute time-to-live (TTL) refreshed periodically by client heartbeats, ensuring disconnected devices clean up automatically without stale routing entries.</li>
            </ul>
          </section>

          <section>
            <h3>Message Router (Cross-Server Communication)</h3>
            <p>
              The Message Router bridges isolated gateway instances so that devices connected to different physical servers can communicate with minimal latency.
            </p>
            <ul>
              <li><strong>Fast Path (Redis Pub/Sub)</strong>: For online-to-online direct messages, the gateway publishes the payload to a channel named after the recipient&apos;s <code>server_id</code>, achieving sub-5 ms cross-pod routing. Because the message is already safely persisted in Cassandra before routing, any dropped Pub/Sub notification or network glitch is safely recovered by the client via Cassandra sync upon reconnect.</li>
              <li><strong>Durable Asynchronous Streams (Kafka)</strong>: For offline wake-up alerts, large group fan-out, and search indexing pipelines, messages route through partitioned Kafka topics to provide backpressure buffering and replay capabilities. Kafka is strictly used for asynchronous background jobs and not as an ordinary mailbox for direct messages.</li>
            </ul>
          </section>

          <section>
            <h3>Message Persistence &amp; Sequencing Service</h3>
            <p>
              The Message Service coordinates message idempotency, assigns deterministic sequence identifiers, and commits records to Cassandra before acknowledging delivery to the sender.
            </p>
            <ul>
              <li><strong>Identity, Idempotency, and Ordering</strong>: The client attaches a <code>clientMessageId</code> for retry idempotency, enabling safe resends without duplicate processing if an ACK is lost. The Message Service assigns a globally unique 64-bit Snowflake <code>message_id</code> for internal server-side identity and correlation. Within the specific conversation, it assigns a monotonically increasing <code>conversation_seq</code> to establish an authoritative, deterministic total order.</li>
              <li><strong>Sequence Allocation Mechanism</strong>: To prevent race conditions and duplicate sequence numbers across concurrent senders, the Message Service coordinates sequencing per conversation. Writes for a given <code>conversation_id</code> route through a conversation partition sequencer (such as an assigned consistent-hash worker node or atomic sequence counter lease) that increments and assigns the next sequential integer atomically before writing to Cassandra.</li>
              <li><strong>Write-Before-ACK Guarantee</strong>: Messages are written to Cassandra with local quorum consistency before the server returns an acknowledgment frame ({'{'}status: &quot;sent&quot;, server_message_id, conversation_seq{'}'}) to the sender, ensuring durability against server node crashes before confirming receipt.</li>
            </ul>
          </section>

          <section>
            <h3>Cassandra Message Store Architecture &amp; Bucket-Aware Sync</h3>
            <p>
              Cassandra serves as the primary time-series message repository, optimized for high-throughput write workloads and chronological range scans within bounded partitions.
            </p>
            <ul>
              <li><strong>Bounded Partition Key</strong>: <code>((conversation_id, bucket), conversation_seq)</code> groups messages by conversation and sequence range bucket (such as <code>bucket = conversation_seq / 100000</code>). This bounds partition size to under 100 MB even for active groups with millions of messages, preventing hot partition degradation.</li>
              <li><strong>Clustering Key</strong>: <code>conversation_seq DESC</code> stores rows physically sorted by descending conversation sequence number, enabling single-seek retrieval of recent chat history.</li>
              <li><strong>Bucket-Aware Sync Progression</strong>: When a client issues a sync request with its sync cursor (<code>last_synced_conversation_seq</code>), the Message Service calculates the starting bucket (<code>last_synced_conversation_seq / 100000</code>) and queries Cassandra for rows where <code>conversation_seq &gt; last_synced_conversation_seq</code> within that bucket. If the returned batch is smaller than the requested limit and newer sequence buckets exist, the service queries subsequent buckets until the page size is fulfilled or the latest sequence is reached.</li>
              <li><strong>LSM-Tree Storage Engine</strong>: Append-only sequential writes handle over 58,000 peak writes per second without random disk seek bottlenecks.</li>
            </ul>
          </section>

          <section>
            <h3>Real-Time User Presence and Heartbeats</h3>
            <p>
              The presence subsystem tracks online status and last-seen timestamps without generating broadcast storms across large contact lists.
            </p>
            <ul>
              <li><strong>Heartbeat Mechanism</strong>: Active device sessions maintain <code>presence:{'{'}user_id{'}'} = &quot;online&quot;</code> in Redis with a 60-second TTL, refreshed every 30 seconds as long as at least one device session is active.</li>
              <li><strong>Throttled Presence Fan-Out</strong>: Rather than broadcasting presence changes to all 10,000 contacts of a user, the system broadcasts updates only to mutual contacts in active open chat windows, batching updates every 5 seconds.</li>
            </ul>
          </section>

          <section>
            <h3>Group Message Fan-Out Service</h3>
            <p>
              The Group Service manages membership rosters, admin permissions, and distribution strategies for multi-party conversations.
            </p>
            <ul>
              <li><strong>Private Small Groups (&le; 256 members)</strong>: Uses fan-out on write (push model). The gateway synchronously queries active device session records in Redis and delivers frames directly to connected participant gateway instances via Redis Pub/Sub fast path.</li>
              <li><strong>Large Public Channels (1,000+ members)</strong>: For large enterprise channels (such as Slack or Discord), fan-out on write creates quadratic write amplification. The system persists the message once in the channel timeline, and clients fetch updates via fan-out on read (pull model) or subscribe to channel event rooms.</li>
              <li><strong>Group End-to-End Encryption (Sender Keys)</strong>: Group messaging under E2EE uses Signal-style Sender Keys. Each sender maintains a ratchet-based sender-key state for the group and distributes the symmetric key material to other members through pairwise 1:1 encrypted channels (using Double Ratchet). When group membership changes (a member leaves or is removed), the sender rotates the sender key to preserve backward and forward secrecy.</li>
            </ul>
          </section>

          <section>
            <h3>Media Ingestion and CDN Distribution</h3>
            <p>
              Multimedia assets (images, videos, documents) bypass the stateful WebSocket connection to keep socket buffers lightweight and responsive.
            </p>
            <ul>
              <li><strong>Client-Side Encryption</strong>: For E2EE chats, the client generates an ephemeral symmetric key, encrypts the media locally, and uploads the encrypted blob directly to Amazon S3 via a signed HTTP PUT URL.</li>
              <li><strong>Encrypted Thumbnails</strong>: The client generates a low-resolution thumbnail preview, encrypts it locally, and embeds the ciphertext thumbnail along with the encrypted media key inside the WebSocket message payload. Recipients download the encrypted blob from the CDN and decrypt it client-side.</li>
            </ul>
          </section>

          <section>
            <h3>Push Notification Integration</h3>
            <p>
              When a recipient has no active device sessions, the gateway delegates message alerting to native mobile push notification networks.
            </p>
            <ul>
              <li><strong>Trigger Condition</strong>: If the Session Service reports no active sessions in Redis, the gateway publishes a wake-up event to the <code>push-notifications</code> Kafka topic.</li>
              <li><strong>Privacy and Collapsing</strong>: Push notifications convey generic alerts (such as &quot;Alice sent 5 messages&quot;) without exposing private message ciphertext or sensitive plaintext to Apple APNs or Google FCM. The durable message remains in Cassandra, ready to be fetched when the recipient launches the app.</li>
            </ul>
          </section>

          <section>
            <h3>End-to-End Encryption (Signal Protocol Architecture)</h3>
            <p>
              For privacy-first messaging (such as WhatsApp), the server operates solely as an untrusted ciphertext router and public key directory.
            </p>
            <ul>
              <li><strong>Key Agreement (X3DH)</strong>: Users publish pre-key bundles (identity key, signed pre-key, one-time pre-keys) to the E2EE Key Service. Initiators fetch the bundle and derive shared session secrets without server knowledge.</li>
              <li><strong>Ratchet Forward Secrecy &amp; Healing</strong>: The Double Ratchet algorithm derives fresh ephemeral encryption keys for every message. This ensures forward secrecy (protecting past messages if current ephemeral keys are compromised) and post-compromise security (healing future session security once a new Diffie-Hellman ratchet exchange occurs).</li>
            </ul>
          </section>

          <section>
            <h3>Kafka Event Streaming Topology</h3>
            <p>
              Detailed topic layout, partition keys, and consumer group responsibilities:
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
          <p>
            WebSocket framing protocol for real-time messaging combined with RESTful APIs for chat history synchronization and group management.
          </p>

          <section>
            <h3>Client WebSocket Type Definitions</h3>
            <p>TypeScript interfaces defining message frames, server acknowledgments, receipts, and presence events:</p>
            <CodeBlock language="typescript" code={clientWebSocketInterfaces} />
          </section>

          <section>
            <h3>Send Message Frame</h3>
            <p>Dispatched by the sender client over an established WebSocket connection:</p>
            <CodeBlock language="json" code={sendMsgExample} />
          </section>

          <section>
            <h3>Server Acknowledgment Frame</h3>
            <p>Returned immediately to the sender once the message is durably committed to Cassandra:</p>
            <CodeBlock language="json" code={serverAckExample} />
          </section>

          <section>
            <h3>Incoming Message Delivery Frame</h3>
            <p>Pushed by the recipient&apos;s gateway server over their active WebSocket socket:</p>
            <CodeBlock language="json" code={recvMsgExample} />
          </section>

          <section>
            <h3>Delivery and Read Status Updates</h3>
            <p>Emitted when a recipient device receives or renders a message:</p>
            <CodeBlock language="json" code={statusExample} />
          </section>

          <section>
            <h3>REST Endpoints (History and Group Operations)</h3>
            <p>Used for catching up on missed messages during reconnect and managing group rosters:</p>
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
          <p>
            Polyglot data architecture pairing Cassandra for bounded time-series message streams with Redis for transient multi-device session state and MySQL for relational user and group metadata.
          </p>

          <section>
            <h3>Cassandra: Messages Table</h3>
            <p>
              Stores immutable message records clustered physically by descending sequence number within bounded partitions:
            </p>
            <CodeBlock language="sql" code={messagesSchema} />
          </section>

          <section>
            <h3>Cassandra: User Conversation Index</h3>
            <p>
              Maintains the user&apos;s active inbox view sorted by latest message activity:
            </p>
            <CodeBlock language="sql" code={userConvSchema} />
          </section>

          <section>
            <h3>Redis: Multi-Device Session and Presence Schema</h3>
            <p>
              High-speed in-memory hash keys supporting multiple concurrent devices per user with automatic TTL expiration:
            </p>
            <CodeBlock language="text" code={`# Active Multi-Device WebSocket Session Registry
Key:    sessions:{user_id}
Type:   Hash {
  "dev_ios_901": "{ server_id: 'chat-gw-042', connected_at: 1710320000000, last_heartbeat: 1710320030000 }",
  "dev_web_412": "{ server_id: 'chat-gw-019', connected_at: 1710319500000, last_heartbeat: 1710320025000 }"
}
TTL:    300 seconds (refreshed per device on heartbeat)

# User Online Presence Key (cached aggregated state)
Key:    presence:{user_id}
Type:   String "online"
TTL:    60 seconds (refreshed while at least one device session is active)

# Last Seen Timestamp Store
Key:    last_seen:{user_id}
Type:   String "1710320001200"`} />
          </section>

          <section>
            <h3>MySQL: User and Group Metadata Tables</h3>
            <p>
              Relational schemas managing user identity, group rosters, and public encryption keys:
            </p>
            <CodeBlock language="sql" code={usersSchema} />
            <CodeBlock language="sql" code={groupsSchema} />
          </section>

          <section>
            <h3>Kafka Event Streaming Layout</h3>
            <p>
              Message routing queues and push notification topologies:
            </p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
            Resilience patterns for gateway failover, transient network partitions, ordering recovery, and offline synchronization.
          </p>

          <h3>Fault Tolerance Strategies</h3>
          <ContentTable
            headers={["Failure Domain", "Resilience Mechanism"]}
            rows={[
              {
                technique: "Write-Before-ACK Persistence",
                application: "Messages are committed to Cassandra with local quorum replication before returning an ingress confirmation to the sender, ensuring durable persistence against node crashes.",
              },
              {
                technique: "Client Retry Idempotency (clientMessageId)",
                application: "Clients attach a unique clientMessageId to outgoing packets, allowing the server to detect duplicate resends and return existing results safely without creating duplicate database records.",
              },
              {
                technique: "Multi-Datacenter Cassandra Replication",
                application: "Cross-region asynchronous replication with local quorum reads and writes protects against complete datacenter outages.",
              },
              {
                technique: "Redis Pub/Sub Fast-Path with Cassandra Catch-Up",
                application: "Cross-pod delivery routes via Redis Pub/Sub for sub-millisecond delivery to online users. If a delivery signal drops or the socket disconnects, the message is already durable in Cassandra, and the recipient catches up via normal sync upon reconnect.",
              },
            ]}
          />

          <h3>Problem-Specific Failure Scenarios</h3>

          <section>
            <h4>1. Chat Gateway Server Crashes</h4>
            <ul>
              <li>When a gateway instance fails, all active WebSockets on that server drop simultaneously.</li>
              <li>Client applications detect socket closure and reconnect with exponential backoff to another available gateway pod.</li>
              <li>The new gateway registers the updated <code>server_id</code> in the Redis Session Service and initiates a sync query to fetch messages received during the disconnect window.</li>
            </ul>
          </section>

          <section>
            <h4>2. Out-of-Order Message Arrival and Client Retries</h4>
            <ul>
              <li>Network latency variations on mobile connections can cause rapid messages to arrive out of sequence or trigger duplicate client retries.</li>
              <li>If network interruptions trigger client retries, the server checks the <code>clientMessageId</code> to return the existing ACK without creating duplicate rows. The Message Service assigns an authoritative <code>conversation_seq</code> upon initial ingestion, allowing clients to buffer incoming packets and render items strictly in order of <code>conversation_seq</code>.</li>
            </ul>
          </section>

          <section>
            <h4>3. Offline Recipient Catch-Up Synchronization</h4>
            <ul>
              <li>When a user is offline, incoming messages are durably stored in Cassandra and unread counters increment.</li>
              <li>Upon reconnecting, the client issues a sync request providing its <code>last_synced_conversation_seq</code>. The Message Service calculates the starting sequence bucket and fetches all newer messages from Cassandra across bounded partitions in paginated 50-item batches.</li>
            </ul>
          </section>

          <section>
            <h4>4. Group Fan-Out Queue Congestion</h4>
            <ul>
              <li>High-velocity group conversations can saturate single-worker queues during viral discussions.</li>
              <li>The Group Service separates large groups into dedicated Kafka topic partitions, enabling independent consumer scaling without impacting one-to-one message traffic.</li>
            </ul>
          </section>

          <section>
            <h4>5. Multi-Region Network Partitions and Replication</h4>
            <ul>
              <li>Messages are immutable records identified by globally unique <code>message_id</code>s. Within a conversation, sequence allocation is assigned by the designated conversation partition sequencer.</li>
              <li>Normal message writes append distinct immutable records rather than competing to overwrite existing rows. Cross-region multi-master configurations route sequencing through a partition owner or allocate partitioned sequence ranges per region to prevent sequence collisions, while Cassandra asynchronous replication synchronizes committed records across datacenters.</li>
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
          <p>
            Advanced topics covering typing indicators, full-text message search, multi-device synchronization, and data lifecycle management.
          </p>

          <section>
            <h3>Ephemeral Typing Indicators</h3>
            <p>
              Typing events are lightweight ephemeral signals that are never persisted to disk. When User A types, the client sends a typing frame over the WebSocket. The gateway looks up active session IDs for conversation participants in Redis and forwards the frame directly, automatically expiring the indicator after 5 seconds of inactivity.
            </p>
          </section>

          <section>
            <h3>Full-Text Message Search</h3>
            <p>
              For non-E2EE deployments (such as Slack), messages are ingested asynchronously into Elasticsearch clusters indexed by <code>conversation_id</code> and message content. For end-to-end encrypted chats (such as WhatsApp), the server stores only ciphertext, while full-text search runs locally on client devices using embedded SQLite databases.
            </p>
          </section>

          <section>
            <h3>Multi-Device Synchronization</h3>
            <p>
              When a user operates multiple concurrent devices (mobile, tablet, desktop web), the Session Service stores multiple active sessions under <code>sessions:{'{'}user_id{'}'}</code>. Incoming messages and read receipt cursor updates are duplicated across all registered device sockets. At the product level, the message status transitions to &quot;delivered&quot; once at least one registered recipient device acknowledges receipt, and transitions to &quot;read&quot; once the user advances their monotonic read cursor (<code>read_up_to_seq</code>).
            </p>
          </section>

          <section>
            <h3>Rate Limiting and Abuse Prevention</h3>
            <p>
              Token bucket rate limiters in the gateway enforce a cap of 100 messages per minute per user to block automated spam bots, with file attachments restricted to 100 MB per upload.
            </p>
          </section>

          <section>
            <h3>Related Problems and Concepts</h3>
            <p>
              WebSocket scaling and socket registry patterns connect directly to <Link prefetch={false} href="/system-design/problems/50-user-presence-system" className="content-internal-link">Design a Real-Time User Presence Service</Link>. Offline push delivery pipelines integrate with <Link prefetch={false} href="/system-design/problems/05-notification-system" className="content-internal-link">Design a Distributed Notification System</Link>, while group fan-out mathematics mirror principles from <Link prefetch={false} href="/system-design/problems/06-news-feed-system" className="content-internal-link">Design a News Feed System</Link>. Deepen your foundational networking and messaging knowledge in <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols (HTTP, gRPC, WebSocket, DNS)</Link>, <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link>, <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>, and <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">System Design Interview Patterns</Link>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-Minute Interview Strategy</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on the stateful connection lifecycle and cross-pod routing before discussing Cassandra time-series models and E2EE key exchanges.</p>
                <ul className="minute-cut-list">
                  <li>Requirements and Scope: 1:1 vs Group Chat (3 min)</li>
                  <li>WebSocket Gateway Fleet and Redis Session Registry (6 min)</li>
                  <li>Cross-Pod Routing via Redis Pub/Sub and Push Dispatch (6 min)</li>
                  <li>Cassandra Bounded Storage Model and Sequence Ordering (5 min)</li>
                  <li>Offline Push Notifications and Reconnect Sync (5 min)</li>
                </ul>
              </li>
              <li>Establish the communication scope early, differentiating the low-latency direct push model for 1:1 chats from fan-out architectures for large groups.</li>
              <li>Illustrate the stateful connection lifecycle clearly, showing how TCP load balancing with TLS termination, in-memory socket maps, and Redis session registries coordinate cross-server delivery.</li>
              <li>Emphasize per-conversation ordering over global ordering, explaining how server-assigned conversation sequence numbers guarantee deterministic client rendering.</li>
              <li>Highlight write-before-ACK persistence in Cassandra to prove that acknowledged messages are committed before returning ingress confirmation.</li>
              <li>Describe how read receipts operate via monotonic cursors rather than quadratic per-message broadcast updates.</li>
              <li>Outline the Signal Protocol (X3DH and Double Ratchet) when E2EE is in scope, clarifying that encrypted messaging transforms the server into an untrusted blind relay.</li>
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
          <p>
            Key architectural trade-offs across transport protocols, database storage engines, encryption standards, sequence ordering mechanisms, and group distribution models.
          </p>

          <section>
            <h3>Transport Protocol: WebSocket vs Long Polling vs Server-Sent Events</h3>
            <p>
              Evaluating client-server transport protocols for real-time bidirectional messaging latency and connection efficiency.
            </p>
            <ContentTable
              headers={["Protocol", "Operational Mechanism", "Latency", "Bidirectional", "Connection Overhead", "Target Use Case"]}
              rows={[
                {
                  protocol: "WebSocket ⭐",
                  how: "Persistent full-duplex TCP socket with lightweight framing headers (2 to 14 bytes)",
                  latency: "< 100 ms",
                  bidir: "True full-duplex",
                  cost: "1 persistent TCP socket per client",
                  best: "Real-time chat, collaborative workspaces, multiplayer gaming",
                },
                {
                  protocol: "HTTP Long Polling",
                  how: "Client sends HTTP request held open by server until new message data arrives",
                  latency: "100 to 500 ms",
                  bidir: "Simulated via separate POST",
                  cost: "New HTTP handshake and header overhead per message batch",
                  best: "Fallback transport behind restrictive enterprise corporate firewalls",
                },
                {
                  protocol: "Server-Sent Events (SSE)",
                  how: "Persistent HTTP connection streaming server-to-client events over standard HTTP/2",
                  latency: "< 100 ms",
                  bidir: "Server to client only",
                  cost: "1 HTTP/2 stream per client",
                  best: "Unidirectional event feeds, stock tickers, notification streams",
                },
              ]}
            />
          </section>

          <section>
            <h3>Message Storage Engine: Cassandra vs Relational SQL vs Document Stores</h3>
            <p>
              Analyzing database engines against append-only time-series message patterns.
            </p>
            <ContentTable
              headers={["Database Engine", "Architectural Characteristics", "Trade-off Assessment"]}
              rows={[
                {
                  factor: "Cassandra (NoSQL) ⭐",
                  lsm: "Partition by (conversation_id, bucket) with conversation_seq clustering order and LSM-tree writes",
                  btree: "Handles over 58,000 writes per second effortlessly, scales horizontally linearly, and natively clusters chronological messages for single-seek reads while bucketing bounds partition sizes.",
                },
                {
                  factor: "MySQL / PostgreSQL (Sharded)",
                  lsm: "Relational B-tree tables sharded horizontally by conversation_id",
                  btree: "Strong ACID consistency for metadata, but B-tree page splits and index locking create severe write bottlenecks at scale.",
                },
                {
                  factor: "MongoDB (Document Store)",
                  lsm: "Document-per-conversation or bucketed message arrays",
                  btree: "Flexible schema, but document size limits and WiredTiger memory overhead make append-heavy time-series chat less efficient than Cassandra.",
                },
              ]}
            />
          </section>

          <section>
            <h3>End-to-End Encryption: Signal Protocol vs Transport-Only TLS</h3>
            <p>
              Balancing user privacy and security guarantees against server-side feature capabilities.
            </p>
            <ContentTable
              headers={["Security Architecture", "Cryptographic Properties", "Trade-off Profile"]}
              rows={[
                {
                  factor: "Transport Layer Security (TLS Only)",
                  lsm: "Encrypted in transit over HTTPS and WSS while the server stores plaintext",
                  btree: "Enables server-side full-text search, server-side content moderation, and rich link parsing, but server compromise exposes all user communications.",
                },
                {
                  factor: "Signal Protocol (E2EE) ⭐",
                  lsm: "X3DH key exchange with Double Ratchet per-message ephemeral keys",
                  btree: "Provides forward secrecy and post-compromise healing so the server cannot read content, but shifts search and moderation to client devices.",
                },
              ]}
            />
          </section>

          <section>
            <h3>Cross-Server Message Routing: Redis Pub/Sub vs Distributed Kafka Queue</h3>
            <p>
              Comparing low-latency memory brokers with durable partitioned event streams.
            </p>
            <ContentTable
              headers={["Routing Mechanism", "Execution Model", "Trade-off Assessment"]}
              rows={[
                {
                  factor: "Redis Pub/Sub (Fast Path) ⭐",
                  lsm: "Publish directly to recipient gateway server channel",
                  btree: "Sub-millisecond routing latency for active online users. Because messages are committed to Cassandra before routing, any dropped signals recover via client sync upon reconnect.",
                },
                {
                  factor: "Kafka Broker (Durable Path) ⭐",
                  lsm: "Partitioned topic per group ID or background worker pool",
                  btree: "Provides durable buffering, replay capabilities, and consumer backpressure, making it ideal for push notification batches and large group fan-out workflows.",
                },
              ]}
            />
          </section>

          <section>
            <h3>Group Chat Delivery: Push Fan-Out vs Pull on Read</h3>
            <p>
              Managing delivery overhead between small private chats and massive public channels.
            </p>
            <ContentTable
              headers={["Group Scale", "Delivery Paradigm", "Architectural Rationale"]}
              rows={[
                {
                  factor: "Small Groups (< 256 members)",
                  lsm: "Fan-out on write (push model)",
                  btree: "Iterates through member session list and pushes directly to active sockets with small, bounded write amplification.",
                },
                {
                  factor: "Large Channels (1,000+ members)",
                  lsm: "Fan-out on read (pull model)",
                  btree: "Messages are stored once in the channel timeline, so clients fetch new entries on demand or subscribe to channel rooms, avoiding massive write amplification.",
                },
              ]}
            />
          </section>
        </div>
      ),
    },
  ],
};
