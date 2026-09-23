export const diagram1 = `
                         Message Queue Topology

  ┌──────────────┐   publish    ┌────────────────────────────┐   pull/ack   ┌──────────────┐
  │  Producers   │─────────────►│  Broker (queue / topic)    │─────────────►│  Consumers   │
  │ (API servers)│              │  visibility timeout hides  │              │ (worker pool)│
  └──────────────┘              │  in-flight msgs            │              └──────┬───────┘
                                └─────────────┬──────────────┘                     │
                                              │                                      │
                         no ACK before timeout│                                      ▼
                                              │ (retry)                       persist result
                                              ▼
                                       ┌──────────────┐
                                       │ Dead Letter  │  after max retries
                                       │ Queue (DLQ)  │  (poison pill isolation)
                                       └──────────────┘

  Delivery default: at-least-once → consumers must be idempotent.`;
