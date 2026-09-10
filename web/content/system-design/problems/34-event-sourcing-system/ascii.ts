export const architectureAscii = `
WRITE PATH  (commands)
────────────────────────────────────────────────────────────────────────────────────────────────────
    ┌────────────────────────────────────────────────────────────┐
    │                           CLIENT                           │
    │                                                            │
    │ POST /api/v1/orders/order-12345/ship                       │
    │ Idempotency-Key: cmd-ship-7f3a9c1e   If-Match-Version: 3   │
    └──────────────────────────────┬─────────────────────────────┘
                                   ▼
    ┌────────────────────────────────────────────────────────────┐
    │               COMMAND VALIDATOR / API LAYER                │
    │                                                            │
    │ • Auth, schema, and business command validation            │
    │ • Idempotency key = (actor_id, command_id, payload_hash)   │
    │ • Same command retried → return the original result        │
    │ • Same command_id, different payload → reject as conflict  │
    └──────────────────────────────┬─────────────────────────────┘
                                   ▼
    ┌────────────────────────────────────────────────────────────┐    ┌────────────────────────────┐
    │               AGGREGATE ROOT  (domain logic)               │    │       SNAPSHOT STORE       │
    │                                                            │    │                            │
    │ 1. Load state:   snapshot @ v100 → replay v101..v105       │◄──►│ snapshots(stream_id,       │
    │ 2. Validate:     assert(status == 'paid')                  │    │   stream_version, state)   │
    │ 3. Emit event:   OrderShipped{tracking: "UPS981242"}       │    │                            │
    │                                                            │    │ • Every N events (~100)    │
    │ Hydration must be deterministic and side-effect free.      │    │ • Or by size / hot key     │
    └──────────────────────────────┬─────────────────────────────┘    │ • Hydration < 50 ms        │
                                   │                                  │ • Verify by replay from v0 │
                                   │                                  │   and rebuild on drift     │
                                   │                                  └────────────────────────────┘
                                   ▼
    ┌────────────────────────────────────────────────────────────┐
    │          EVENT STORE  (PostgreSQL, authoritative)          │
    │                                                            │
    │ events(event_id, aggregate_type, stream_id,                │
    │        stream_version, schema_version, event_type,         │
    │        data, metadata, global_position)                    │
    │                                                            │
    │ PRIMARY KEY (stream_id, stream_version)                    │
    │   → append v106: if it already exists, CONFLICT            │
    │   → reload, revalidate invariants, retry                   │
    │                                                            │
    │ processed_commands(actor_id, command_id,                   │
    │        payload_hash, result_version)                       │
    │                                                            │
    │ global_position is monotonic in this store, but gaps can   │
    │ occur and it is not a cross-stream causality guarantee.    │
    │ Append p99 target < 20 ms.                                 │
    └──────────────────────────────┬─────────────────────────────┘
                                   │ committed events only
                                   └─────────────┐
                                                 │ Transactional Outbox or Debezium CDC
                                                 │ no application dual write
                                                 ▼
    ┌──────────────────────────────────────────────────────────────────────────────────────────┐
    │                                     KAFKA EVENT BUS                                      │
    │                                                                                          │
    │ topic: domain-events        partition key: stream_id                                     │
    │                                                                                          │
    │ • Strict total order within one stream, with no cross-stream ordering guarantee          │
    │ • RF=3, min.insync.replicas=2, acks=all                                                  │
    │ • cleanup.policy=delete, retention.ms=-1  — never compact: the history is the truth      │
    │ • Historical segments tier to S3   (~2.5 TB/day, ~900 TB/year)                           │
    │ • Throughput: ~58K events/s average, 200K peak                                           │
    │                                                                                          │
    │ Envelope: event_id | aggregate_type | stream_id | stream_version |                       │
    │           schema_version | event_type | global_position | metadata | payload             │
    └──────┬────────────────────────┬────────────────────────┬────────────────────────┬────────┘
           │                        │                        │                        │
           ▼                        ▼                        ▼                        ▼
┌──────────────────────┐ ┌──────────────────────┐ ┌──────────────────────┐ ┌──────────────────────┐
│ Order View           │ │ Other Read           │ │ Analytics            │ │ Downstream + Saga    │
│ Projection           │ │ Projections          │ │ Projection           │ │ Consumers            │
│                      │ │                      │ │                      │ │                      │
│ • own consumer group │ │ • own consumer group │ │ • ClickHouse OLAP    │ │ • notifications      │
│ • durable offset     │ │ • durable offset     │ │ • daily_revenue rows │ │ • billing / workflows│
│ • apply only if the  │ │ • idempotent, keyed  │ │ • own offset + dedupe│ │ • saga steps append  │
│   event's version >  │ │   by event_id        │ │                      │ │   compensating events│
│   last applied       │ │                      │ │                      │ │   (VoidPayment, ...) │
│ • lag p99 < 5 s      │ │                      │ │                      │ │ • idempotent handlers│
└──────────┬───────────┘ └──────────┬───────────┘ └──────────────────────┘ └──────────────────────┘
           │                        │
           ▼                        ▼
┌──────────────────────┐ ┌──────────────────────┐
│ PostgreSQL           │ │ Redis / domain       │
│ read model           │ │ specific views       │
│                      │ │                      │
│ denormalized orders  │ │ counters, velocity   │
│ p99 read < 10 ms     │ │ INCR order_count     │
└──────────┬───────────┘ └──────────────────────┘
           │ GET /orders
           └─────────────────────────────────────┐
                                                 ▼
    ┌──────────────────────────────────────────────────────────────────────────────────────────┐
    │                                    QUERY / READ PATH                                     │
    │                                                                                          │
    │ Client → Read API → materialized read model. No raw event replay on                      │
    │ user-facing requests.                                                                    │
    │                                                                                          │
    │ GET /orders/{id}                    → projection row, p99 < 10 ms                        │
    │ GET /orders/{id}/history            → paged event stream from the store                  │
    │ GET /orders/{id}/state-at?ts=...    → snapshot + replay, offline path                    │
    │                                                                                          │
    │ Read-your-writes: the command response returns the new stream_version, so                │
    │ the gateway can poll until the projection has reached that version.                      │
    └──────────────────────────────────────────────────────────────────────────────────────────┘

    ┌────────────────────────────────────────────┐  ┌────────────────────────────────────────────┐
    │              REBUILD / REPLAY              │  │              SCHEMA EVOLUTION              │
    │                                            │  │                                            │
    │ 1. New consumer group from offset 0        │  │ • Stored events are immutable: no rewrite  │
    │ 2. Build into an isolated store            │  │ • Read-time upcasters map v1 → v2          │
    │ 3. Validate, then atomic alias swap        │  │ • Registry enforces backward compatibility │
    │ 4. Projections are derived caches:         │  │ • No field deletions                       │
    │    never mutate one without an event       │  │ • schema_version is not stream_version     │
    └────────────────────────────────────────────┘  └────────────────────────────────────────────┘

    ┌────────────────────────────────────────────┐  ┌────────────────────────────────────────────┐
    │         DURABILITY / MULTI-REGION          │  │       SCALE LIMITS + HOT PARTITIONS        │
    │                                            │  │                                            │
    │ • Single authoritative write region        │  │ • First to break at 10× writes: projection │
    │ • Event store: sync primary → standby, an  │  │   lag — alert on per-group offset lag      │
    │   11-nines target inside that domain       │  │ • One stream always stays on one partition │
    │ • Cross-region: async replication, so the  │  │ • Hot aggregate → decompose it or apply    │
    │   RPO is bounded by replication lag        │  │   command backpressure and never split a   │
    │   (zero RPO needs consensus writes)        │  │   single stream across partitions          │
    │ • Kafka mirrored for downstream replay     │  │ • Above ~100K events/s, shard the event    │
    │ • Projections deployed region-local        │  │   store or move to EventStoreDB            │
    └────────────────────────────────────────────┘  └────────────────────────────────────────────┘

CAPACITY ANCHORS
────────────────────────────────────────────────────────────────────────────────────────────────────
5B events/day × 500 B  →  2.5 TB/day, ~900 TB/year (historical segments tiered to S3)
500M aggregates × ~50 events average lifetime  •  ~58K events/s sustained, 200K peak
`;