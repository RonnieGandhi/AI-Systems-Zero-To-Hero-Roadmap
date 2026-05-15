export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────┐
│                         CLIENTS                                   │
│  Browser / Mobile / Desktop App                                   │
│  ┌─────────────────────────────────────────────┐                  │
│  │  Local Document Model (CRDT / OT buffer)    │                  │
│  │  - Apply local edits instantly               │                  │
│  │  - Queue ops for server                      │                  │
│  │  - Apply remote ops from server              │                  │
│  │  - Offline queue (IndexedDB / SQLite)        │                  │
│  └──────────────────────┬──────────────────────┘                  │
│                         │ WebSocket (persistent)                  │
└─────────────────────────│─────────────────────────────────────────┘
                          │
┌─────────────────────────│─────────────────────────────────────────┐
│                  EDGE / GATEWAY LAYER                              │
│                         │                                          │
│              ┌──────────▼──────────┐                               │
│              │   WebSocket Gateway  │  (Sticky sessions per doc)   │
│              │   - Auth validation  │                               │
│              │   - Connection mgmt  │                               │
│              │   - Heartbeat/ping   │                               │
│              │   - Route to correct │                               │
│              │     collaboration    │                               │
│              │     server           │                               │
│              └──────────┬──────────┘                               │
│                         │                                          │
└─────────────────────────│──────────────────────────────────────────┘
                          │
┌─────────────────────────│──────────────────────────────────────────┐
│               COLLABORATION LAYER                                  │
│                         │                                          │
│    ┌────────────────────▼────────────────────┐                     │
│    │      Collaboration Server               │                     │
│    │      (One logical server per document)  │                     │
│    │                                          │                     │
│    │  ┌──────────────────────────────────┐    │                     │
│    │  │   OT Engine / CRDT Engine       │    │                     │
│    │  │   - Receive client ops           │    │                     │
│    │  │   - Transform against concurrent │    │                     │
│    │  │     ops (OT) or merge (CRDT)     │    │                     │
│    │  │   - Assign global sequence number│    │                     │
│    │  │   - Broadcast to all clients     │    │                     │
│    │  └──────────────────────────────────┘    │                     │
│    │                                          │                     │
│    │  ┌──────────────────────────────────┐    │                     │
│    │  │   Presence Manager               │    │                     │
│    │  │   - Cursor positions              │    │                     │
│    │  │   - Selection ranges              │    │                     │
│    │  │   - User colors                   │    │                     │
│    │  │   - Typing indicators             │    │                     │
│    │  └──────────────────────────────────┘    │                     │
│    │                                          │                     │
│    │  ┌──────────────────────────────────┐    │                     │
│    │  │   In-Memory Document State       │    │                     │
│    │  │   - Current doc content           │    │                     │
│    │  │   - Pending op queue              │    │                     │
│    │  │   - Connected client list         │    │                     │
│    │  └──────────────────────────────────┘    │                     │
│    └─────────────┬───────────┬───────────────┘                     │
│                  │           │                                      │
│       ┌──────────▼──┐  ┌────▼─────────┐                            │
│       │ Op Log      │  │  Snapshot    │                             │
│       │ Writer      │  │  Writer     │                              │
│       │ (every op)  │  │  (periodic) │                              │
│       └──────┬──────┘  └──────┬──────┘                              │
│              │                │                                      │
└──────────────│────────────────│──────────────────────────────────────┘
               │                │
┌──────────────│────────────────│──────────────────────────────────────┐
│           DATA LAYER          │                                      │
│              │                │                                      │
│    ┌─────────▼──────┐  ┌─────▼────────┐   ┌─────────────────┐      │
│    │  Operation Log │  │  Document    │   │  Blob Storage   │      │
│    │  (Cassandra /  │  │  Snapshots   │   │  (S3 / GCS)     │      │
│    │  ScyllaDB)     │  │  (PostgreSQL)│   │                 │      │
│    │                │  │              │   │  - Images        │      │
│    │  - doc_id      │  │  - doc_id    │   │  - Embedded files│      │
│    │  - seq_num     │  │  - version   │   │  - Export PDFs   │      │
│    │  - op_type     │  │  - content   │   │                 │      │
│    │  - op_data     │  │  - snapshot  │   └─────────────────┘      │
│    │  - user_id     │  │    at seq_n  │                             │
│    │  - timestamp   │  │  - metadata  │   ┌─────────────────┐      │
│    │                │  │              │   │  Redis           │      │
│    │  (append-only, │  │  (periodic   │   │  - Active doc    │      │
│    │   immutable)   │  │   checkpoint)│   │    sessions      │      │
│    └────────────────┘  └──────────────┘   │  - Presence      │      │
│                                           │  - Cursor cache  │      │
│    ┌────────────────┐                     │  - Permission    │      │
│    │  Metadata DB   │                     │    cache         │      │
│    │  (PostgreSQL)  │                     └─────────────────┘      │
│    │                │                                               │
│    │  - doc_id, title, owner             ┌─────────────────┐      │
│    │  - sharing permissions              │  Search Index    │      │
│    │  - created_at, updated_at           │  (Elasticsearch) │      │
│    │  - folder structure                 │  - Full-text     │      │
│    │  - comments, suggestions            │    search across │      │
│    └────────────────┘                    │    all user docs │      │
│                                          └─────────────────┘      │
└────────────────────────────────────────────────────────────────────┘
`;
