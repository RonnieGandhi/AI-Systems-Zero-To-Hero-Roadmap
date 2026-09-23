export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                                       CLIENTS                                          │
│                                                                                        │
│  ┌──────────────────────────────────────────────────────────────────────────────────┐  │
│  │  Client Application (Mobile / Desktop / Web)                                     │  │
│  │                                                                                  │  │
│  │  • Local message DB (SQLite / IndexedDB) for offline access & client-side search │  │
│  │  • E2EE: derives session keys via prekey bundles and encrypt/decrypt client-side │  │
│  │  • WebSocket: full-duplex framing for real-time send, receive, and receipts      │  │
│  │  • Sync: tracks per-conversation sync cursor (last_synced_conversation_seq)      │  │
│  │  • Ephemeral typing indicators & heartbeat pings sent every 30s                  │  │
│  └────────────────────────────────────────┬─────────────────────────────────────────┘  │
│                                           │ WebSocket (persistent, full-duplex TCP)    │
└───────────────────────────────────────────│────────────────────────────────────────────┘
                                            │
┌───────────────────────────────────────────│────────────────────────────────────────────┐
│                       CHAT GATEWAY LAYER (Stateful)                                    │
│                                           │                                            │
│  L4 / L7 Load Balancer (TLS termination & Session Service in Redis tracks active pods) │
│                                           │                                            │
│  ┌────────────────────────────────────────▼─────────────────────────────────────────┐  │
│  │  Chat Gateway Server Instance (horizontally scaled stateful gateway pod)         │  │
│  │                                                                                  │  │
│  │  • In-memory map: (user_id, device_id) → active WebSocket connection             │  │
│  │  • On connect: register device session in Redis Session Service                  │  │
│  │  • On incoming message from sender:                                              │  │
│  │    1. Validate auth token, rate limits, payload schema, and attachment size      │  │
│  │    2. Call Message Service for durable write to Cassandra (write-before-ACK)     │  │
│  │    3. Send ACK to sender ({status: "sent", server_message_id, conversation_seq}) │  │
│  │       (Note: recipient "delivered" and "read" receipts arrive asynchronously)    │  │
│  │    4. Query Session Service in Redis for recipient's active device sessions      │  │
│  │    5a. Recipient ONLINE on same pod: push directly to local device WebSocket     │  │
│  │    5b. Recipient ONLINE on other pod:                                            │  │
│  │        → fast-path route via Redis Pub/Sub                                       │  │
│  │        → failed/stale delivery recovers via Cassandra sync                       │  │
│  │    5c. Recipient OFFLINE / unreachable: publish wake-up event to Kafka push topic│  │
│  │  • On disconnect: remove device session from Redis, update last_seen timestamp   │  │
│  └──────────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                        │
└───────────────┬───────────────────────────────┬───────────────────────────────┬────────┘
                │                               │                               │
        ┌───────▼───────┐               ┌───────▼───────┐               ┌───────▼───────┐
        │ Session       │               │ Message       │               │ Message       │
        │ Service       │               │ Router        │               │ Service       │
        │ (Redis)       │               │               │               │               │
        │               │               │ Redis Pub/Sub:│               │ • Assigns /   │
        │ sessions:{uid}│               │  Fast-path low│               │   validates   │
        │ = Set of {    │               │  latency push │               │   Snowflake ID│
        │   device_id,  │               │  to recipient │               │ • Durably     │
        │   server_id,  │               │  gateway pods │               │   persists to │
        │   connected_at│               │               │   RPC Call    │   Cassandra   │
        │ }             │               │ Kafka topics: │ ────────────► │   before ACK  │
        │               │               │  Durable async│ (Write-Before-│ • Serves sync │
        │ presence:{uid}│               │  queues for   │      ACK)     │   and history │
        │ = "online"    │               │  large group  │               │   queries     │
        │ (TTL: 60s,    │               │  fan-out and  │               │               │
        │  heartbeat-   │               │  push notif.  │               │               │
        │  refreshed)   │               │  events       │               │               │
        └───────────────┘               └───────────────┘               └───────┬───────┘
                                                                                │
                                                                 ┌──────────────▼───────┐
                                                                 │ Cassandra            │
                                                                 │ (Messages)           │
                                                                 │                      │
                                                                 │ PK: (conv_id, bucket)│
                                                                 │ CK: conversation_seq │
                                                                 │ (message_id stored   │
                                                                 │ separately for       │
                                                                 │ identity/idempotency)│
                                                                 └──────────────────────┘

┌────────────────────────────────────────────────────────────────────────────────────────┐
│                                 SUPPORTING SERVICES                                    │
│                                                                                        │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐  ┌────────────────┐  │
│  │ Push Notification│  │ Group Service    │  │ Media Service    │  │ E2EE Key       │  │
│  │ Service          │  │                  │  │                  │  │ Service        │  │
│  │                  │  │ • Manages group  │  │ • Client encrypts│  │                │  │
│  │ • Consumes Kafka │  │   CRUD, rosters, │  │   media client-  │  │ • Public key & │  │
│  │   push-notifs    │  │   and permissions│  │   side (if E2EE) │  │   prekey       │  │
│  │ • APNs & FCM     │  │ • Small groups:  │  │ • Direct upload  │  │   directory    │  │
│  │   dispatch with  │  │   direct fan-out │  │   via signed S3  │  │ • Identity,    │  │
│  │   collapse keys  │  │ • Large groups:  │  │   PUT URLs       │  │   signed &     │  │
│  │   ("5 new msgs") │  │   shared Kafka   │  │ • Message carries│  │   one-time     │  │
│  │ • Best-effort    │  │   group fan-out  │  │   CDN URL, thumb,│  │   prekeys (no  │  │
│  │   wake-up with   │  │ • Client-side    │  │   & encrypted key│  │   private keys)│  │
│  │   zero plaintext │  │   Sender Keys for│  │ • Recipients     │  │ • X3DH session │  │
│  │   in push (E2EE) │  │   group E2EE     │  │   fetch & decrypt│  │   initiation   │  │
│  └──────────────────┘  └──────────────────┘  └──────────────────┘  └────────────────┘  │
│                                                                                        │
│  Data Stores:                                                                          │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐  ┌────────────────┐  │
│  │ MySQL Database   │  │ Amazon S3 + CDN  │  │ Redis In-Memory  │  │ Apache Kafka   │  │
│  │ (Users, Groups,  │  │ (Encrypted Media │  │ (Device Sessions,│  │ (Group Fan-out,│  │
│  │  Rosters, Auth)  │  │  Blobs, Attach.) │  │  Presence TTLs)  │  │  Push Events)  │  │
│  └──────────────────┘  └──────────────────┘  └──────────────────┘  └────────────────┘  │
└────────────────────────────────────────────────────────────────────────────────────────┘
`;
