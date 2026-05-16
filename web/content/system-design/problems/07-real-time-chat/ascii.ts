export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                         CLIENTS                                        │
│                                                                        │
│  ┌──────────────────────────────────────────────┐                      │
│  │  Client (Mobile / Web / Desktop)             │                      │
│  │                                              │                      │
│  │  • Local message DB (SQLite / IndexedDB)     │                      │
│  │  • E2EE: encrypt with recipient's public key │                      │
│  │  • WebSocket for real-time send/receive      │                      │
│  │  • Sync: track last_synced_message_id        │                      │
│  │  • Typing indicator (ephemeral, no persist)  │                      │
│  └──────────────────────┬───────────────────────┘                      │
│                         │ WebSocket (persistent, full-duplex)          │
└─────────────────────────│──────────────────────────────────────────────┘
                          │
┌─────────────────────────│──────────────────────────────────────────────┐
│                  CHAT SERVER LAYER (Stateful)                          │
│                         │                                              │
│  L4 LB (consistent hash on user_id for sticky sessions)                │
│                         │                                              │
│  ┌──────────────────────▼────────────────────────────────────────┐     │
│  │  Chat Server Instance (one of ~1,000 servers)                 │     │
│  │                                                               │     │
│  │  In-memory map: user_id → WebSocket connection                │     │
│  │  On connect:  register in Session Service (Redis)             │     │
│  │  On message:                                                  │     │
│  │    1. Validate (auth, rate limit, content size)               │     │
│  │    2. Persist to Cassandra (before ACK — durability guarantee)│     │
│  │    3. ACK to sender (message_id + "sent" status)              │     │
│  │    4. Lookup recipient's server via Session Service           │     │
│  │    5a. Recipient ONLINE (same server):                        │     │
│  │        → deliver via local WebSocket                          │     │
│  │    5b. Recipient ONLINE (different server):                   │     │
│  │        → publish to Message Router (Kafka/Redis Pub-Sub)      │     │
│  │        → recipient's Chat Server delivers via WebSocket       │     │
│  │    5c. Recipient OFFLINE:                                     │     │
│  │        → publish to Push Notification Service (Kafka)         │     │
│  │        → message stored in Cassandra (synced on reconnect)    │     │
│  │  On disconnect: remove from Session Service, set last_seen    │     │
│  └───────────────────────────────────────────────────────────────┘     │
│                                                                        │
└────────┬─────────────────┬──────────────────┬──────────────────────────┘
         │                 │                  │
┌────────▼──────┐   ┌──────▼──────┐    ┌──────▼──────┐
│ Session       │   │ Message     │    │ Message     │
│ Service       │   │ Router      │    │ Service     │
│               │   │             │    │             │
│ Redis:        │   │ Kafka:      │    │ Persist +   │
│ session:{uid} │   │  per-server │    │ retrieve    │
│ = {server_id, │   │  topic or   │    │ messages    │
│  device_id,   │   │  partition  │    │             │
│  connected_at}│   │             │    │ Assign      │
│               │   │ Redis P/S:  │    │ Snowflake   │
│ presence:{uid}│   │  fast path  │    │ message_id  │
│ = "online"    │   │  for online │    │             │
│ TTL: 60s      │   │  delivery   │    │             │
│ (heartbeat    │   │             │    │             │
│  refreshes)   │   │             │    │             │
└───────────────┘   └─────────────┘    └──────┬──────┘
                                              │
                                       ┌──────▼──────┐
                                       │ Cassandra   │
                                       │ (Messages)  │
                                       │             │
                                       │ PK: conv_id │
                                       │ CK: msg_id  │
                                       │ (time-      │
                                       │  ordered)   │
                                       └─────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                   SUPPORTING SERVICES                                  │
│                                                                        │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌───────────┐   │
│  │ Push Notif   │  │ Group        │  │ Media        │  │ E2EE Key  │   │
│  │ Service      │  │ Service      │  │ Service      │  │ Service   │   │
│  │              │  │              │  │              │  │           │   │
│  │ Kafka topic: │  │ Group CRUD,  │  │ 1. Upload    │  │ Public key│   │
│  │ push-notifs  │  │ membership,  │  │    media via │  │ directory │   │
│  │              │  │ admin roles  │  │    HTTP → S3 │  │           │   │
│  │ APNs (iOS)   │  │              │  │ 2. Generate  │  │ X3DH key  │   │
│  │ FCM (Android)│  │ Msg fan-out: │  │    CDN URL   │  │ exchange  │   │
│  │              │  │ look up all  │  │ 3. Send URL  │  │ protocol  │   │
│  │ Rate: batch  │  │ members →    │  │    in msg    │  │           │   │
│  │ "Alice sent  │  │ route to     │  │    over WS   │  │           │   │
│  │  you a msg"  │  │ each member's│  │              │  │           │   │
│  │ (collapse    │  │ chat server  │  │ Thumbnail    │  │           │   │
│  │  multiple    │  │              │  │ generation   │  │           │   │
│  │  into one)   │  │ Large groups:│  │ for preview  │  │           │   │
│  │              │  │ Kafka topic  │  │              │  │           │   │
│  │              │  │ per group    │  │              │  │           │   │
│  └──────────────┘  └──────────────┘  └──────────────┘  └───────────┘   │
│                                                                        │
│  Data Stores:                                                          │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐                  │
│  │ MySQL        │  │ S3 + CDN     │  │ Kafka        │                  │
│  │ (Users,      │  │ (Media       │  │ (messages,   │                  │
│  │  Groups,     │  │  Storage)    │  │  presence,   │                  │
│  │  Contacts)   │  │              │  │  push-notifs)│                  │
│  └──────────────┘  └──────────────┘  └──────────────┘                  │
└────────────────────────────────────────────────────────────────────────┘
`;
