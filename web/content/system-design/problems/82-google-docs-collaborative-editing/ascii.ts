export const architectureAscii = `
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│                                         CLIENTS                                             │
│  Browser / Mobile / Desktop                                                                 │
│  500M docs | 50M DAU | 10M active or open docs | 20M WebSocket connections                  │
│  500K ops/sec global | up to 200 editors per actively coedited document | remote < 200ms    │
│                                                                                             │
│  ┌─────────────────────────────────────────────────────────────────────────────────────┐    │
│  │ Local Document Model                                                                │    │
│  │ • Optimistic local apply                                                            │    │
│  │ • OT buffer or CRDT state                                                           │    │
│  │ • CRDT causal metadata / version vectors                                            │    │
│  │ • Offline queue in IndexedDB / SQLite                                               │    │
│  │ • Retry dedup key: (doc_id, client_id, client_seq)                                  │    │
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
│                      │ • Cached doc → server routing                       │                │
│                      │ • Sticky reconnect while assignment lease is valid  │                │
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
│       │  │ • Check editor permission and dedup (doc_id, client_id, client_seq)    │  │      │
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
│                              │ Writer          │        │ every 100 ops   │                 │
│                              │ • durable quorum│        │ or every 30 sec │                 │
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
│        │ • Partition: (doc_id, seq_bucket)   │  │ • content_snapshot              │         │
│        │ • seq_num ASC within bucket         │  │ • snapshot_seq                  │         │
│        │ • client_id + client_seq            │  │ • title / owner / flags         │         │
│        │ • RF=3 quorum durability            │  │ • sharing metadata              │         │
│        │ • 90 day op retention               │  │ • comments / suggestion metadata│         │
│        └─────────────────────────────────────┘  └─────────────────────────────────┘         │
│                                                                                             │
│        ┌─────────────────────────────────────┐  ┌─────────────────────────────────┐         │
│        │ Redis                               │  │ Blob Storage (S3 / GCS)         │         │
│        │ • Active session metadata           │  │ • Images / embedded files       │         │
│        │ • Document → server mapping         │  │ • Export artifacts              │         │
│        │ • Permission cache, TTL 5 min       │  │                                 │         │
│        │ • Invalidate on sharing changes     │  │                                 │         │
│        └─────────────────────────────────────┘  └─────────────────────────────────┘         │
└─────────────────────────────────────────────────────────────────────────────────────────────┘

                                  CONTROL PLANE
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│ ZooKeeper                                                                                   │
│ • Owns one collaboration server assignment lease per actively coedited document             │
│ • Detects failed servers and assigns a replacement                                          │
│ • Gateway uses the cached assignment while the lease is valid                               │
└──────────────────────────────────────────────┬──────────────────────────────────────────────┘
                                               │ failover / reassignment
                                               ▼
                              ┌───────────────────────────────────────┐
                              │ New Collaboration Server              │
                              │ • Load latest PostgreSQL snapshot     │
                              │ • Replay durable Cassandra operations │
                              │ • Accept reconnect and pending ops    │
                              │ • Recovery target < 5 seconds         │
                              └───────────────────────────────────────┘

                                  MULTI REGION ROUTING
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│ • Each document has a home region, and collaboration state stays in that region             │
│ • Nearest WebSocket gateway relays users to the document home region                        │
│ • Cross region adds about 50ms, so it misses a sub 100ms cursor budget                      │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
`;
