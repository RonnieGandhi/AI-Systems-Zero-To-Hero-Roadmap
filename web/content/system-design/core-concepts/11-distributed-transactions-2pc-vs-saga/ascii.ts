export const diagram1 = `
               Two-Phase Commit (2PC) Operational Flow
                  
     Phase 1: Prepare                         Phase 2: Commit / Abort
  ┌─────────────────────┐                  ┌─────────────────────┐
  │     Coordinator     │                  │     Coordinator     │
  └─────┬─────────┬─────┘                  └─────┬─────────┬─────┘
        │         │                              │         │
        │ Prepare │                              │ Commit  │
        ▼         ▼                              ▼         ▼
  ┌──────────┐┌──────────┐                 ┌──────────┐┌──────────┐
  │ Worker A ││ Worker B │                 │ Worker A ││ Worker B │
  │ (Locked) ││ (Locked) │                 │ (Unlock) ││ (Unlock) │
  └──────────┘└──────────┘                 └──────────┘└──────────┘`;

export const diagram2 = `
                 Saga Execution & Compensation Flow
                       
   Success Path:
   ┌──────────────┐    OrderCreated     ┌──────────────┐    PaymentProcessed
   │  Order Svc   │────────────────────►│ Payment Svc  │───────────────────► Done
   └──────────────┘                     └──────┬───────┘
                                               │ (Payment Fails!)
                                               ▼
   Compensation Path:
   ┌──────────────┐     CancelOrder     ┌──────────────┐
   │  Order Svc   │◄────────────────────│ Payment Svc  │
   │ (Cancelled)  │  (Refund Trigger)   │   (Failed)   │
   └──────────────┘                     └──────────────┘`;

export const diagram3 = `
               Transactional Outbox Pattern
                      
  ┌────────────────────────────────────────────────────────┐
  │ 1. Atomic Database Transaction (Local SQL)             │
  │    BEGIN;                                              │
  │      INSERT INTO orders (id, status) VALUES (123...);  │
  │      INSERT INTO outbox (id, event_data) VALUES (...); │
  │    COMMIT;                                             │
  └──────────────────────────┬─────────────────────────────┘
                             │
                             ▼ (Poll Outbox / Tail WAL)
  ┌────────────────────────────────────────────────────────┐
  │ 2. Async Message Relay (Polling / Debezium CDC)        │
  │    SELECT * FROM outbox WHERE published = false;       │
  │    - Publish records to Kafka event stream topics      │
  │    - UPDATE outbox SET published = true;               │
  └────────────────────────────────────────────────────────┘`;
