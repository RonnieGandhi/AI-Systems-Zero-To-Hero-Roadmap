export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────┐
│                        Client Layer                               │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐        │
│  │ Viewer 1 │  │ Viewer 2 │  │ Viewer 3 │  │ Viewer N │        │
│  │ (WS conn)│  │ (WS conn)│  │ (WS conn)│  │ (WS conn)│        │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  └────┬─────┘        │
└───────┼──────────────┼──────────────┼──────────────┼─────────────┘
        │  HTTP POST   │              │              │ WebSocket
        │  (reaction)  │              │              │ (receive updates)
        ▼              ▼              ▼              ▼
┌──────────────────────────────────────────────────────────────────┐
│                     API Gateway / L7 LB                          │
│  • Rate limit: 5 reactions/sec per user (sliding window)        │
│  • Auth: JWT validation                                          │
│  • Route: POST → Reaction Service; WS → WebSocket Gateway       │
└───────┬──────────────────────────────────────┬───────────────────┘
        │                                       │
┌───────▼──────────────┐              ┌─────────▼──────────────┐
│   Reaction Service   │              │  WebSocket Gateway      │
│   (Stateless Pool)   │              │  (Stateful — per conn)  │
│                      │              │                         │
│  1. Validate request │              │  • 100K conns/server    │
│  2. Dedup check      │              │  • Subscribe to Redis   │
│     (Redis SISMEMBER)│              │    Pub/Sub channel per  │
│  3. Increment count  │              │    content_id           │
│     (Redis HINCRBY)  │              │  • Push batched deltas  │
│  4. Publish to Kafka │              │    to clients every     │
│  5. Return ACK       │              │    500ms                │
└───────┬──────────────┘              └───────┬─────────────────┘
        │                                      │
  ┌─────┴──────┐                              │
  │            │                              │
┌─▼────┐   ┌──▼──────┐                ┌──────▼──────────────┐
│Redis │   │  Kafka  │                │   Redis Pub/Sub     │
│Cluster│   │         │                │                     │
│      │   │ Topic:  │                │ Channel per content:│
│ Data:│   │reactions│                │ reactions:{cid}     │
│ ─────│   │         │                │                     │
│ Hash:│   │Partition│                │ Aggregator publishes│
│ count│   │  by     │                │ batched deltas every│
│ ─────│   │content_ │                │ 500ms               │
│ Set: │   │  id     │                │                     │
│ dedup│   │         │                └─────────────────────┘
└──┬───┘   └──┬──────┘                         ▲
   │          │                                 │
   │     ┌────▼─────────────────────┐          │
   │     │ Reaction Aggregator      │          │
   │     │ (Flink / Custom Worker)  │──────────┘
   │     │                          │  publishes batched deltas
   │     │ • Window: 500ms tumbling │  to Redis Pub/Sub
   │     │ • Batch by content_id    │
   │     │ • Sample for animations  │
   │     │ • Write to Cassandra     │
   │     │   (batch INSERT every 5s)│
   │     └────┬─────────────────────┘
   │          │
   │     ┌────▼─────────────┐
   │     │   Cassandra      │
   │     │  (Persistent)    │
   │     │                  │
   │     │  user_reactions  │ ← individual reactions (dedup by PK)
   │     │  reaction_counts │ ← aggregate counters
   │     └──────────────────┘
   │
   └──── Redis also serves GET /counts (read path)
`;
