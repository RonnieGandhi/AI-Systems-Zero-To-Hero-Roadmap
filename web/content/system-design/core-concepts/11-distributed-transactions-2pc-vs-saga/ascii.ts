export const diagram1 = `
               Two-Phase Commit (2PC) Operational Flow

     Phase 1: PREPARE (lock rows)              Phase 2: COMMIT or ABORT
  ┌─────────────────────┐                  ┌─────────────────────┐
  │     Coordinator     │                  │     Coordinator     │
  └─────┬─────────┬─────┘                  └─────┬─────────┬─────┘
        │ Prepare │ Prepare                        │ Commit  │ Commit
        ▼         ▼                                ▼         ▼
  ┌──────────┐┌──────────┐                 ┌──────────┐┌──────────┐
  │ Worker A ││ Worker B │                 │ Worker A ││ Worker B │
  │ vote YES ││ vote YES │                 │ unlock   ││ unlock   │
  └──────────┘└──────────┘                 └──────────┘└──────────┘
        │         │
        └─ any NO / timeout ──► ABORT all (release locks)

  Risk: coordinator crash after PREPARE leaves YES-voters in doubt, holding locks until recovery.`;

export const diagram2 = `
                 Saga Execution & Compensation Flow

   Success path (event-driven):
   ┌──────────────┐  OrderCreated   ┌──────────────┐  PaymentOK   ┌──────────────┐
   │  Order Svc   │──────────────►│ Payment Svc  │─────────────►│ Inventory Svc│
   └──────────────┘               └──────────────┘              └──────────────┘

   Failure path (reverse compensations):
   ┌──────────────┐  CancelOrder   ┌──────────────┐
   │  Order Svc   │◄───────────────│ Payment Svc  │  PaymentFailed
   │ (Cancelled)  │                │   (Failed)   │
   └──────────────┘                └──────────────┘

  Each step commits locally; compensations must be idempotent (safe to retry).`;

export const diagram3 = `
               Transactional Outbox Pattern

  ┌────────────────────────────────────────────────────────┐
  │ 1. Single local DB transaction                         │
  │    BEGIN;                                              │
  │      INSERT INTO orders (id, status) VALUES (...);     │
  │      INSERT INTO outbox (id, payload) VALUES (...);     │
  │    COMMIT;   ← business row + event row atomic         │
  └──────────────────────────┬─────────────────────────────┘
                             │
                             ▼ (relay: poll outbox or Debezium CDC)
  ┌────────────────────────────────────────────────────────┐
  │ 2. Message broker publish                              │
  │    relay reads unpublished rows → Kafka/SQS            │
  │    marks outbox.published = true                       │
  └────────────────────────────────────────────────────────┘`;
