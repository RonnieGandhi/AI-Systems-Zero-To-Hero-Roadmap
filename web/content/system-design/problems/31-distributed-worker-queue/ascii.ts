export const architectureAscii = `
                    ┌────────────────────────────────────────────┐
                    │            Producer Pool                   │
                    │  ┌─────┐ ┌─────┐ ┌─────┐ ┌─────┐           │
                    │  │P1   │ │P2   │ │P3   │ │P_N  │           │
                    │  └──┬──┘ └──┬──┘ └─┬───┘ └─┬───┘           │
                    └─────┼───────┼──────┼───────┼───────────────┘
                          │       │      │       │
                          │      AMQP / HTTPS / gRPC
                          │       │      │       │
                    ┌─────▼───────▼──────▼───────▼─────────────────┐
                    │          Exchange / Router Layer             │
                    │                                              │
                    │  ┌────────────┐  ┌────────────┐              │
                    │  │  Direct    │  │  Fanout    │              │
                    │  │  Exchange  │  │  Exchange  │              │
                    │  └─────┬──┬───┘  └──┬──┬──┬───┘              │
                    │        │  │         │  │  │                  │
                    │  Routing key       Copies to all bound queues│
                    │  matching          (broadcast)               │
                    │                                              │
                    │  ┌────────────┐  ┌────────────┐              │
                    │  │   Topic    │  │  Headers   │              │
                    │  │  Exchange  │  │  Exchange  │              │
                    │  │ *.order.#  │  │ x-type=pdf │              │
                    │  └────────────┘  └────────────┘              │
                    └─────────┬────────────┬───────────────────────┘
                              │            │
              ┌───────────────▼────────────▼──────────────────────┐
              │              Queue Store (Broker Cluster)         │
              │                                                   │
              │  ┌───────────────┐ ┌──────────────┐ ┌───────────┐ │
              │  │  Queue:       │ │  Queue:      │ │  Queue:   │ │
              │  │  "orders"     │ │  "emails"    │ │  "images" │ │
              │  │               │ │              │ │           │ │
              │  │ ┌───────────┐ │ │ ┌──────────┐ │ │┌─────────┐│ │
              │  │ │Ready      │ │ │ │Ready     │ │ ││Ready    ││ │
              │  │ │Messages   │ │ │ │Messages  │ │ ││Messages ││ │
              │  │ │[M1,M2,M5] │ │ │ │[M3,M7]   │ │ ││[M4,M8]  ││ │
              │  │ ├───────────┤ │ │ ├──────────┤ │ │├─────────┤│ │
              │  │ │Unacked    │ │ │ │Unacked   │ │ ││Unacked  ││ │
              │  │ │(In-flight)│ │ │ │{M6→W2,   │ │ ││{M9→W5}  ││ │
              │  │ │{M4→W1}    │ │ │ │ M8→W3}   │ │ ││         ││ │
              │  │ ├───────────┤ │ │ ├──────────┤ │ │├─────────┤│ │
              │  │ │Delayed    │ │ │ │DLQ       │ │ ││Priority ││ │
              │  │ │(Timer)    │ │ │ │[M_fail]  │ │ ││Heap     ││ │
              │  │ └───────────┘ │ │ └──────────┘ │ │└─────────┘│ │
              │  └───────────────┘ └──────────────┘ └───────────┘ │
              │                                                   │
              │  Mirrored / Replicated across nodes (Quorum Qs)   │
              └────────────────────┬──────────────────────────────┘
                                   │
                                   │  Push (prefetch) / Pull
                                   │
              ┌────────────────────▼─────────────────────────────┐
              │              Worker Pool (Consumers)             │
              │                                                  │
              │  ┌─────────┐  ┌─────────┐  ┌─────────┐           │
              │  │Worker 1 │  │Worker 2 │  │Worker 3 │           │
              │  │         │  │         │  │         │           │
              │  │Process  │  │Process  │  │Process  │           │
              │  │→ ACK    │  │→ ACK    │  │→ NACK   │           │
              │  │→ Delete │  │→ Delete │  │→ Requeue│           │
              │  └─────────┘  └─────────┘  └─────────┘           │
              └──────────────────────────────────────────────────┘
`;

export const messageStatesAscii = `
Message States Lifecycle:

  ┌─────────┐    Dequeue    ┌────────────┐    ACK     ┌─────────┐
  │  READY  │──────────────→│ IN-FLIGHT  │───────────→│ DELETED │
  │         │               │ (invisible)│            │         │
  └─────────┘               └─────┬──────┘            └─────────┘
       ▲                          │
       │     Visibility timeout   │ NACK / timeout
       │     expires              │
       └──────────────────────────┘
                                  │ After N retries
                                  ▼
                            ┌──────────┐
                            │   DLQ    │
                            └──────────┘
`;

export const messageSchemaAscii = `
┌──────────────────────────────────────────────────────┐
│ message_id          UUID                             │ (globally unique)
│ queue_id            VARCHAR                          │ (which queue)
│ body                BLOB (up to 256 KB)              │ (message payload)
│ attributes          MAP<string, string>              │ (user metadata)
│ system_attributes:                                   │
│   sent_timestamp    BIGINT                           │ (when produced)
│   visible_after     BIGINT                           │ (visibility deadline)
│   receive_count     INT                              │ (delivery attempts)
│   first_receive_ts  BIGINT                           │ (when first delivered)
│   sequence_number   BIGINT (FIFO only)               │ (ordering within group)
│   message_group_id  VARCHAR (FIFO only)              │ (partition key for ordering)
│   dedup_id          VARCHAR (FIFO only)              │ (deduplication window key)
│ receipt_handle      VARCHAR                          │ (opaque token for ACK/NACK)
│ priority            INT (0-9)                        │ (for priority queues)
│ expiration          BIGINT                           │ (message TTL)
│ routing_key         VARCHAR (AMQP)                   │ (exchange routing)
│ correlation_id      VARCHAR                          │ (RPC correlation)
│ reply_to            VARCHAR                          │ (RPC reply queue)
└──────────────────────────────────────────────────────┘
`;