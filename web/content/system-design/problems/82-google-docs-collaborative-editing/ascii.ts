export const architectureAscii = `
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│                                         CLIENTS                                             │
│  Browser / Mobile / Desktop                                                                 │
│  500M docs | 50M DAU | 10M active or open docs | 20M WebSocket connections                  │
│  500K ops/sec peak | up to 200 editors per actively coedited document | remote < 200ms      │
│                                                                                             │
│  ┌─────────────────────────────────────────────────────────────────────────────────────┐    │
│  │ Local Document Model                                                                │    │
│  │ • Optimistic local apply                                                            │    │
│  │ • OT buffer or CRDT state                                                           │    │
│  │ • CRDT causal metadata / version vectors                                            │    │
│  │ • Offline queue in IndexedDB / SQLite                                               │    │
│  │ • Retry dedup: highest client_seq per client_id                                     │    │
│  └───────────────────────────────────────────────┬─────────────────────────────────────┘    │
│                                                  │ WebSocket                                │
└──────────────────────────────────────────────────│──────────────────────────────────────────┘
                                                   │
┌──────────────────────────────────────────────────│──────────────────────────────────────────┐
│                                      EDGE / GATEWAY LAYER                                   │
│                                                  │                                          │
│                      ┌───────────────────────────▼─────────────────────────┐                │
│                      │                    WebSocket Gateway                │                │
│                      │ • Authenticate user and authorize document access   │                │
│                      │ • Connection management + heartbeat                 │                │
│                      │ • Route by hash(doc_id) to the shard owner          │                │
│                      │ • Reconnect with backoff to the same shard owner    │                │
│                      │ • Nearest gateway relays users to home region       │                │
│                      └───────────────────────────┬─────────────────────────┘                │
│                                                  │                                          │
└──────────────────────────────────────────────────│──────────────────────────────────────────┘
                                                   │
┌──────────────────────────────────────────────────│──────────────────────────────────────────┐
│                                   COLLABORATION LAYER                                       │
│                                                  │                                          │
│       ┌──────────────────────────────────────────▼───────────────────────────────────┐      │
│       │              Collaboration Server for actively coedited doc                  │      │
│       │                                                                              │      │
│       │  ┌────────────────────────────────────────────────────────────────────────┐  │      │
│       │  │                         OT / CRDT ENGINE                               │  │      │
│       │  │ • Check editor permission, dedup by client_seq per client_id           │  │      │
│       │  │ • OT: transform against canonical server state and base sequence       │  │      │
│       │  │ • CRDT: merge using unique IDs + causal metadata / version vectors     │  │      │
│       │  │ • OT uses server_seq, whereas CRDT does not require a global sequence  │  │      │
│       │  │ • Undo creates an inverse operation against current state              │  │      │
│       │  │ • ACK only after durable operation log quorum                          │  │      │
│       │  │ • Broadcast accepted operations to connected clients                   │  │      │
│       │  │ • Snapshot comparison detects convergence failures                     │  │      │
│       │  └────────────────────────────────────────────────────────────────────────┘  │      │
│       │                                                                              │      │
│       │  ┌────────────────────────────────────────────────────────────────────────┐  │      │
│       │  │                         PRESENCE MANAGER                               │  │      │
│       │  │ • Cursor + selection + typing state                                    │  │      │
│       │  │ • Separate ephemeral WebSocket channel                                 │  │      │
│       │  │ • Throttle to 10 updates/sec/user                                      │  │      │
│       │  │ • Batch and broadcast every 100ms                                      │  │      │
│       │  │ • 200 editors: ~398K naive deliveries/sec → ~1,990 batched/sec         │  │      │
│       │  └────────────────────────────────────────────────────────────────────────┘  │      │
│       │                                                                              │      │
│       │  ┌────────────────────────────────────────────────────────────────────────┐  │      │
│       │  │                     IN-MEMORY DOCUMENT STATE                           │  │      │
│       │  │ • Current document tree                                                │  │      │
│       │  │ • Pending operation tail                                               │  │      │
│       │  │ • Connected client set                                                 │  │      │
│       │  │ • Snapshot before 5 min idle eviction                                  │  │      │
│       │  └────────────────────────────────────────────────────────────────────────┘  │      │
│       └───────────────────────────────┬──────────────────────────┬───────────────────┘      │
│                                       │                          │                          │
│                              ┌────────▼────────┐        ┌────────▼────────┐                 │
│                              │ Operation Log   │        │ Snapshot Writer │                 │
│                              │ Writer          │        │ every 1,000 ops │                 │
│                              │ • durable quorum│        │ or every 5 min  │                 │
│                              │ • per doc order │        │ • recovery point│                 │
│                              └────────┬────────┘        └────────┬────────┘                 │
└───────────────────────────────────────│──────────────────────────│──────────────────────────┘
                                        │                          │
┌───────────────────────────────────────│──────────────────────────│──────────────────────────┐
│                                      DATA LAYER                  │                          │
│                                       │                          │                          │
│        ┌──────────────────────────────▼──────┐  ┌────────────────▼────────────────┐         │
│        │ Cassandra / ScyllaDB                │  │ PostgreSQL                      │         │
│        │ Operation Log                       │  │ Document Snapshots              │         │
│        │ • Partition: (doc_id, seq_bucket)   │  │ • latest content_snapshot       │         │
│        │ • seq_num ASC within bucket         │  │ • snapshot_seq                  │         │
│        │ • client_id, client_seq, epoch      │  │ • client_seq_marks (dedupe)     │         │
│        │ • RF=3 LOCAL_QUORUM, 3 zones        │  │ • title / owner / home_region   │         │
│        │ • 30 day op retention               │  │ • sharing / comment metadata    │         │
│        └─────────────────────────────────────┘  └─────────────────────────────────┘         │
│                                                                                             │
│        ┌─────────────────────────────────────┐  ┌─────────────────────────────────┐         │
│        │ Redis                               │  │ Blob Storage (S3 / GCS)         │         │
│        │ • Active session metadata           │  │ • Images / embedded files       │         │
│        │ • Shard → server map (cache)        │  │ • Export artifacts              │         │
│        │ • Permission cache, TTL 5 min       │  │                                 │         │
│        │ • Invalidate on sharing changes     │  │                                 │         │
│        └─────────────────────────────────────┘  └─────────────────────────────────┘         │
└─────────────────────────────────────────────────────────────────────────────────────────────┘

                                  CONTROL PLANE
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│ ZooKeeper                                                                                   │
│ • Owns the shard to server map (4,096 shards) and a fencing epoch per shard                 │
│ • Detects failed servers (about 3 s session timeout) and reassigns shards                   │
│ • Gateways route by hash and cache the map                                                  │
└──────────────────────────────────────────────┬──────────────────────────────────────────────┘
                                               │ failover / reassignment
                                               ▼
                              ┌───────────────────────────────────────┐
                              │ New Collaboration Server              │
                              │ • Load latest PostgreSQL snapshot     │
                              │ • Replay durable Cassandra ops (at most 1,000) │
                              │ • Discard older-epoch rows, accept pending ops    │
                              │ • Recovery target < 5 seconds         │
                              └───────────────────────────────────────┘

                                  MULTI REGION ROUTING
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│ • Each document has a home region, and collaboration state stays in that region             │
│ • Nearest WebSocket gateway relays users to the document home region                        │
│ • Cross region adds an inter-region round trip, so it misses a sub 100ms cursor budget      │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
`;
