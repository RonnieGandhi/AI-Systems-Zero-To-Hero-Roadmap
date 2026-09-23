export const architectureAscii = `
                    ┌──────────────────────────────────────────────────────────┐
                    │                      PRODUCER POOL                       │
                    │                                                          │
                    │       P1        P2        P3        ...        P_N       │
                    │                                                          │
                    │ Retries + idempotency key travel with each task          │
                    └─────────────────────────────┬────────────────────────────┘
                         ┌────────────────────────┴────────────────────────┐
                         │                                                 │
                      RabbitMQ / AMQP                                SQS / HTTPS
                         │                                                 │
                         ▼                                                 ▼
     ┌──────────────────────────────────────┐               ┌──────────────────────────────────────┐
     │          EXCHANGE / ROUTER           │               │            SQS QUEUE API             │
     │  RabbitMQ: never publish to a queue  │               │     direct enqueue, no exchange      │
     │                                      │               │                                      │
     │ • Direct: exact routing-key match    │               │ • Named queues: standard or FIFO     │
     │ • Fanout: broadcast to bound queues  │               │ • Message attributes (app metadata)  │
     │ • Topic: wildcards (* one, # many)   │               │ • Delay <= 15 min, per-msg timers    │
     │ • Headers: attribute-based routing   │               │ • FIFO: MessageGroupId + dedup id    │
     │ • Publisher confirm after durability │               │ • SendMessage 200 = service accepted │
     └───────────────────┬──────────────────┘               └──────────────┬───────────────────────┘
                         └────────────────────────┬────────────────────────┘
                                                  │
                                                  ▼
               ┌────────────────────────────────────────────────────────────────────┐
               │                       DURABLE QUEUE STORAGE                        │
               │         per-message delivery state, not an append-only log         │
               │                                                                    │
               │ RabbitMQ:                                                          │
               │   • Ready list: FIFO or priority heap (classic 0-255, quorum 0-31) │
               │   • Unacked map: delivery_tag, consumer_tag, redelivered flag      │
               │   • Delayed set (per-msg / per-queue TTL), DLX routing             │
               │   • Quorum queues replicate the queue log through Raft             │
               │                                                                    │
               │ SQS:                                                               │
               │   • Managed distributed storage, internals not exposed             │
               │   • Visibility state: visible_after, receipt handle, receive count │
               │   • Redrive policy to DLQ once maxReceiveCount is exhausted        │
               │                                                                    │
               │ Example queues:   orders  |  emails  |  images  |  orders-dlq      │
               └──────────────────────────────────┬─────────────────────────────────┘
                                                  │ RabbitMQ push / SQS ReceiveMessage
                                                  ▼
               ┌────────────────────────────────────────────────────────────────────┐
               │                            WORKER POOL                             │
               │                                                                    │
               │  ┌────────────────┐     ┌────────────────┐     ┌────────────────┐  │
               │  │ Worker 1       │     │ Worker 2       │     │ Worker 3       │  │
               │  │                │     │                │     │                │  │
               │  │ Process task   │     │ Process task   │     │ Process task   │  │
               │  │                │     │                │     │                │  │
               │  │ RabbitMQ       │     │ RabbitMQ       │     │ SQS Delete /   │  │
               │  │ ACK / NACK     │     │ ACK / NACK     │     │ renew lease    │  │
               │  └────────────────┘     └────────────────┘     └────────────────┘  │
               │                                                                    │
               │ Competing consumers share one queue's work.                        │
               │ SQS FIFO serializes only within a MessageGroupId. RabbitMQ order   │
               │ depends on queue type, consumer concurrency, ACKs and redelivery.  │
               │                                                                    │
               │ Backpressure: prefetch, polling concurrency, broker flow control,  │
               │ producer rate limiting, depth/lag-based autoscaling.               │
               └──────────────────────────────────┬─────────────────────────────────┘
                                                  │ retry budget exhausted
                                                  ▼
                            ┌──────────────────────────────────────────┐
                            │                DLQ / DLX                 │
                            │                                          │
                            │ • Poison messages after 3-5 attempts     │
                            │ • Keeps delivery ids, error, count, ts   │
                            │ • Alert on DLQ depth                     │
                            │ • Redrive replays into the primary queue │
                            └──────────────────────────────────────────┘
`;

export const messageStatesAscii = `
Message State Lifecycle:

                    ┌──────────────────────────────────────────────────────────┐
                    │                          READY                           │
                    │                                                          │
                    │ RabbitMQ:  sits in the ready list, not yet delivered     │
                    │ SQS:       visible, now() >= visible_after               │
                    └───────────────────────────┬──────────────────────────────┘
                                                │ RabbitMQ push / SQS ReceiveMessage
                                                ▼
                    ┌──────────────────────────────────────────────────────────┐
                    │                        IN-FLIGHT                         │
                    │                                                          │
                    │ RabbitMQ:  unacked delivery held under delivery_tag      │
                    │ SQS:       visibility lease until visible_after          │
                    └───────┬───────────────────┬───────────────────┬──────────┘
                            │                   │                   │
                ┌───────────┘                   │                   └─────────┐
                │                               │                             │
                │ NACK / reject                 │ RabbitMQ ACK                │ requeue=false or
                │ requeue=true, or              │ or SQS                      │ DLX, or maxReceive-
                │ SQS lease expiry              │ DeleteMessage               │ Count exhausted
                ▼                               ▼                             ▼
    ┌───────────────────────┐       ┌───────────────────────┐     ┌───────────────────────┐
    │         READY         │       │        DELETED        │     │       DLQ / DLX       │
    │     (redelivered)     │       │  (removed from queue) │     │  (isolated / replay)  │
    └───────────────────────┘       └───────────────────────┘     └───────────────────────┘

Redelivery returns the message to the READY state above, and the receive count
survives so repeated failures eventually reach the DLQ instead of looping.

Retry / DLQ behaviour:
  • SQS: each receive increments the receive count. The redrive policy moves the
    message to its DLQ once maxReceiveCount is exhausted.
  • RabbitMQ: NACK / reject with requeue=true returns the delivery to READY.
    requeue=false can dead-letter through a configured DLX, and quorum-queue
    delivery limits can also trigger dead lettering.

The primitives differ: RabbitMQ uses ACK / NACK / reject on a delivery_tag, SQS uses
DeleteMessage and ChangeMessageVisibility on a receipt handle. Both give at-least-once
processing with possible redelivery, so consumers still need idempotency keys.
`;

export const messageSchemaAscii = `
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│                     CONCEPTUAL MESSAGE MODEL WITH BROKER-SPECIFIC FIELDS                     │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Common / conceptual fields                                                                   │
│  message_id         UUID / opaque ID          (broker-assigned identity)                     │
│  queue_id           VARCHAR                   (target queue)                                 │
│  idempotency_key    VARCHAR                   (application dedup key)                        │
│  body               BLOB <= 1 MiB             (conceptual max, matches the SQS limit)        │
│  attributes         MAP<string,string>        (application metadata)                         │
│  sent_timestamp     BIGINT                    (producer timestamp)                           │
│  delivery_attempts  INT                       (conceptual retry count)                       │
│                                                                                              │
│ SQS-specific fields                                                                          │
│  receipt_handle     VARCHAR                   (receive/delete token, new per receive)        │
│  visible_after      BIGINT                    (visibility deadline)                          │
│  first_receive_ts   BIGINT                    (first delivery time)                          │
│  receive_count      INT                       (drives the redrive policy)                    │
│  message_group_id   VARCHAR                   (FIFO ordering group)                          │
│  sequence_number    BIGINT                    (FIFO ordering sequence)                       │
│  dedup_id           VARCHAR                   (FIFO dedup key, 5 min window)                 │
│                                                                                              │
│ RabbitMQ-specific fields                                                                     │
│  delivery_tag       BIGINT                    (per-channel delivery tag)                     │
│  consumer_tag       VARCHAR                   (consumer identity)                            │
│  redelivered        BOOLEAN                   (broker redelivery flag)                       │
│  routing_key        VARCHAR                   (evaluated against exchange bindings)          │
│  priority           INT                       (classic 0-255, quorum 0-31 in 4.3+)           │
│  expiration         BIGINT                    (per-message or per-queue TTL)                 │
│  correlation_id     VARCHAR                   (RPC correlation)                              │
│  reply_to           VARCHAR                   (RPC reply queue)                              │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
`;