export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────┐
│  Viewers (10M concurrent on one stream)                              │
│  ┌──────┐ ┌──────┐ ┌──────┐              ┌──────┐                  │
│  │ V1   │ │ V2   │ │ V3   │    ...       │ V_10M│                  │
│  └──┬───┘ └──┬───┘ └──┬───┘              └──┬───┘                  │
└─────┼────────┼────────┼──────────────────────┼──────────────────────┘
      │        │        │                      │
      │ WS     │ WS     │ WS                  │ WS
      ▼        ▼        ▼                      ▼
┌──────────────────────────────────────────────────────────────────────┐
│              WebSocket Gateway Cluster                               │
│                                                                       │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐  ┌──────────────┐  │
│  │ WS Server 1│  │ WS Server 2│  │ WS Server 3│  │WS Server 100 │  │
│  │ 100K conns │  │ 100K conns │  │ 100K conns │  │ 100K conns   │  │
│  │            │  │            │  │            │  │              │  │
│  │ Subscribes │  │ Subscribes │  │ Subscribes │  │ Subscribes   │  │
│  │ to Redis   │  │ to Redis   │  │ to Redis   │  │ to Redis     │  │
│  │ Pub/Sub:   │  │ Pub/Sub:   │  │ Pub/Sub:   │  │ Pub/Sub:     │  │
│  │ stream:    │  │ stream:    │  │ stream:    │  │ stream:      │  │
│  │ {stream_id}│  │ {stream_id}│  │ {stream_id}│  │ {stream_id}  │  │
│  │            │  │            │  │            │  │              │  │
│  │ Local fan- │  │ Local fan- │  │ Local fan- │  │ Local fan-   │  │
│  │ out to its │  │ out to its │  │ out to its │  │ out to its   │  │
│  │ 100K conns │  │ 100K conns │  │ 100K conns │  │ 100K conns   │  │
│  └────────────┘  └────────────┘  └────────────┘  └──────────────┘  │
└──────────────────────────────────┬───────────────────────────────────┘
                                   │ ▲
                          Comment  │ │ Sampled comments
                          submit   │ │ via Redis Pub/Sub
                                   ▼ │
┌──────────────────────────────────────────────────────────────────────┐
│                    Comment Processing Pipeline                        │
│                                                                       │
│  ┌───────────────┐     ┌────────────────┐     ┌─────────────────┐   │
│  │ Comment       │     │  Moderation    │     │ Comment         │   │
│  │ Service       │────▶│  Service       │────▶│ Sampler &       │   │
│  │               │     │                │     │ Broadcaster     │   │
│  │ • Assign ID   │     │ • Profanity    │     │                 │   │
│  │ • Validate    │     │   dictionary   │     │ • Aggregate     │   │
│  │   length/rate │     │ • ML spam      │     │   500ms window  │   │
│  │ • Check ban   │     │   classifier   │     │ • Sample top 50 │   │
│  │   list (Redis)│     │ • User shadow  │     │   comments/sec  │   │
│  │               │     │   ban check    │     │ • Publish to    │   │
│  │               │     │ • < 50ms p99   │     │   Redis Pub/Sub │   │
│  └───────┬───────┘     └────────────────┘     └────────┬────────┘   │
│          │                                              │           │
│    ┌─────▼─────┐                                       │           │
│    │   Kafka   │                                       │           │
│    │ (comments)│                                       │           │
│    └─────┬─────┘                                       │           │
│          │                                              │           │
│    ┌─────▼──────────┐                                  │           │
│    │  Cassandra     │  ← ALL comments persisted        │           │
│    │  (Persistent   │    (not just sampled ones)       │           │
│    │   Store)       │                                  │           │
│    └────────────────┘                                  │           │
└─────────────────────────────────────────────────────────────────────┘
`;
