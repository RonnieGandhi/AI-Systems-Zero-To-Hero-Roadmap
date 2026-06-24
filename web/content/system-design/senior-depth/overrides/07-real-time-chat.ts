import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "07-real-time-chat",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "The connection-state problem. Nail WebSocket scaling (sticky sessions vs pub/sub), message ordering per conversation, group fan-out math, and offline delivery without blocking the hot path.",
    arch50: "Add read receipts, presence, typing indicators, and media upload flow. Discuss when to use CRDTs vs server-assigned sequence numbers.",
    arch75: "Staff: E2E encryption key exchange (Signal protocol sketch), multi-device sync, and what breaks at 500M concurrent connections.",
  },
  preamble: {
    prompt:
      "Design a real-time chat application like WhatsApp or Slack. Users send 1:1 and group messages with delivery in under 1 second. Support offline message delivery, read receipts, and optional end-to-end encryption.",
    clarifyingQuestions: [
      {
        question: "1:1 only or groups — and what's the max group size?",
        why: "Group fan-out is O(members) per message. 256-member Slack channel vs 50-person WhatsApp group drives completely different push architecture.",
      },
      {
        question: "Do we need message ordering guarantees within a conversation?",
        why: "Per-conversation total order requires a single sequence authority; cross-device sync adds complexity.",
      },
      {
        question: "Online-only delivery or persistent offline queue?",
        why: "Offline queue means durable write before ACK — changes write path from fire-and-forget to at-least-once with idempotency.",
      },
      {
        question: "E2E encryption required or server-readable messages?",
        why: "E2E means server stores ciphertext only — search, moderation, and read receipts become client-side problems.",
      },
    ],
    inScope: [
      "1:1 and group messaging with sub-second delivery",
      "WebSocket connection management at scale",
      "Message persistence and offline delivery",
      "Read receipts and delivery status",
      "High-level E2E encryption architecture",
    ],
    outOfScope: [
      "Voice/video calling (WebRTC is a separate design)",
      "Full Signal protocol implementation details",
      "Content moderation ML pipeline",
      "Billing and enterprise SSO",
    ],
    assumptions: [
      "50M DAU, 500M messages/day (~5.8K msg/sec avg, 50K peak)",
      "Average group size 8, max 256 members",
      "Messages retained 1 year; media in object storage",
      "99.9% message delivery within 5 seconds when recipient online",
    ],
  },
  probes: [
    {
      question: "How do you scale WebSockets to 50M concurrent connections?",
      answer:
        "Connection gateway tier: stateful pods with consistent-hash routing (user_id → pod). Each pod holds ~50K connections (epoll/kqueue, 64KB buffers ≈ 3GB RAM). Horizontal scale to ~1000 pods. Cross-pod delivery via Redis Pub/Sub or dedicated message bus (NATS/Kafka with compacted presence topic). Sticky sessions at L4 LB (IP hash or session cookie). Heartbeat every 30s; dead connections cleaned in 90s. Never store connection state in a central DB — it's ephemeral per pod. Monitor: connections/pod, pub/sub lag, memory per connection.",
      level: "senior",
    },
    {
      question: "How do you guarantee message ordering within a conversation?",
      answer:
        "Server-assigned monotonic sequence number per conversation_id (Cassandra counter or Redis INCR on conversation partition). Client sends message with client-side UUID for idempotency; server assigns seq and broadcasts {seq, msg}. Clients buffer out-of-order arrivals and display when seq is contiguous. For multi-device: same user_id receives same seq stream — all devices show identical order. Trade-off: single sequence authority per conversation creates a hot partition for celebrity DMs — shard by conversation_id hash, acceptable because one conversation = one ordering domain. CRDTs only if offline-first collaborative editing; overkill for chat.",
      level: "senior",
    },
    {
      question: "Group message fan-out — push to 256 members how?",
      answer:
        "Write path: (1) persist message once to Cassandra (conversation_id, seq, payload); (2) publish to fan-out service. Small groups (≤50): synchronous push via pub/sub to each member's gateway pod — 50 Redis PUBLISH calls, ~2ms. Large groups (≤256): async fan-out via Kafka topic partitioned by member_id hash; each gateway pod consumes its partition and pushes to local connections. Offline members: write to per-user inbox queue (Cassandra: user_id → message_ids) — pull on reconnect. Math: 50K msg/sec × 8 avg members = 400K pushes/sec peak — pub/sub handles this; 256-member groups are rare, batch them async.",
      level: "senior",
    },
    {
      question: "Read receipts — how without N² updates?",
      answer:
        "Don't broadcast per-read to all members. Store read_cursor per (user_id, conversation_id) in Redis — highest seq the user has seen. On app foreground or scroll-to-bottom, client sends read_up_to_seq. Server updates cursor; for 1:1, notify sender only if cursor advanced (single push). For groups: aggregate — only notify message author when all members read (or show '12/15 read' computed lazily on open). Typing indicators: ephemeral, no persistence, TTL 5s in Redis, max 1 update/2s per user. Receipt storms during large group reads are the failure mode — debounce cursor updates to 1/sec per user.",
      level: "staff",
    },
    {
      question: "Offline user sends a message — what happens?",
      answer:
        "Client queues locally with client_uuid. On reconnect: POST /messages with idempotency key. Server: check idempotency table (client_uuid → server_seq); if exists, return cached ACK; else assign seq, persist, fan-out. Recipient offline: message lands in inbox table; push notification via APNs/FCM with truncated preview (no E2E content). On recipient connect: WebSocket session starts → sync API returns messages where seq > last_seen_seq, paginated 100 at a time. At-least-once delivery: client deduplicates by server seq. Write-before-ACK: server persists to Cassandra before returning 200 — prevents message loss on gateway crash.",
      level: "senior",
    },
    {
      question: "E2E encryption — what changes in your architecture?",
      answer:
        "Server stores ciphertext + metadata (sender, timestamp, seq) only. Key exchange: Signal protocol (X3DH + Double Ratchet) — clients exchange pre-key bundles via server relay, server never sees private keys. Multi-device: each device has own key bundle; sender encrypts per-device or uses sender keys for groups. Implications: (1) no server-side search — client indexes locally; (2) read receipts are encrypted control messages; (3) new device = key re-distribution to contacts; (4) group E2E uses Sender Keys (WhatsApp model) — one symmetric key per sender per group, rotated on member change. Server role: opaque relay + key directory. Legal/compliance: you can't read messages — state this explicitly.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — MVP (monolith, online-only)",
      description:
        "Single Node.js/Go service with WebSocket + REST. PostgreSQL for messages. In-memory connection map. No offline delivery, no groups >10.",
      components: ["Monolith WS gateway", "PostgreSQL", "In-memory connections"],
      trigger: "Connection count exceeds 10K per instance; need horizontal WS scaling",
    },
    {
      phase: "Phase 2 — Scale (50M DAU, offline + groups)",
      description:
        "Dedicated connection gateway fleet with sticky LB. Cassandra for message store (partition by conversation_id). Redis Pub/Sub for cross-pod delivery. Kafka for async group fan-out. Push notification service for offline.",
      components: ["WS gateway fleet", "Cassandra", "Redis Pub/Sub", "Kafka fan-out", "APNs/FCM"],
      trigger: "Celebrity DM hot partitions; multi-region latency >100ms for international users",
    },
    {
      phase: "Phase 3 — Global + E2E (multi-DC, encryption)",
      description:
        "Multi-region Cassandra (LOCAL_QUORUM writes, LOCAL_ONE reads). CRDT-free ordering via region-local seq with cross-region replication lag accepted (<500ms). Client-side E2E with key server. CDN for media attachments (S3 + CloudFront).",
      components: ["Multi-DC Cassandra", "Key directory service", "S3 + CDN", "Geo-routed gateways"],
      trigger: "Regulatory requirement for E2E in EU; or 500M+ concurrent connections",
    },
  ],
  operational: {
    slos: [
      { metric: "Message delivery (online recipient)", target: "p99 < 1s", rationale: "Core UX — users expect instant chat" },
      { metric: "Message delivery (offline → push)", target: "p99 < 30s", rationale: "Push pipeline includes APNs/FCM latency" },
      { metric: "WebSocket connection success rate", target: "99.9%", rationale: "Failed handshakes = user can't chat at all" },
      { metric: "Message durability", target: "99.999%", rationale: "Write-before-ACK; no accepted message may be lost" },
    ],
    incidents: [
      {
        scenario: "Redis Pub/Sub cluster partition during peak hours",
        detection: "Cross-pod message delivery lag >5s; users report messages not appearing despite send ACK",
        mitigation: "Failover to Kafka-based delivery (pre-provisioned dual path); drain affected gateway pods; clients auto-reconnect with exponential backoff; replay from last_seen_seq on reconnect",
      },
      {
        scenario: "Cassandra hot partition on viral group chat",
        detection: "Single conversation_id p99 write latency >200ms; seq assignment timeouts",
        mitigation: "Temporary rate limit on group message sends; split conversation into threads; pre-warm partition with dedicated coordinator node; alert when any conversation exceeds 100 msg/sec",
      },
      {
        scenario: "Push notification storm after regional outage recovery",
        detection: "APNs/FCM rate limit 429s; inbox sync API QPS 10× baseline",
        mitigation: "Throttle push to 1 per user per 30s with batch summary ('47 unread messages'); prioritize 1:1 over group; scale inbox sync read replicas; stagger reconnect waves via jittered client backoff",
      },
    ],
    costDrivers: [
      "WebSocket gateway fleet: ~1000 pods × 50K connections — dominated by RAM and cross-AZ traffic",
      "Cassandra storage: 500M msgs/day × 500 bytes × 365 days ≈ 90 TB/year before compaction",
      "Push notifications: $0.001/notification × offline delivery volume — often largest ops cost",
      "Media in S3: eclipses message text storage; lifecycle to Glacier after 90 days",
    ],
    multiRegion:
      "User home region owns conversation state (conversation_id hashed to region). Cross-region messages replicate async — accept 200-500ms inter-region delivery. Gateways route to home region via global load balancer + user region registry in Redis. E2E keys replicated separately via key directory with conflict-free merge on device registration.",
  },
};
