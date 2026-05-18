export const diagram1 = `Phase 1 (Prepare):
  Coordinator: "Are you ready to commit?"
  Participant A: "YES" (writes to local log, locks resources)
  Participant B: "YES" (writes to local log, locks resources)

Phase 2 (Commit/Abort):
  If ALL say YES:
    Coordinator: "COMMIT" → All participants commit
  If ANY say NO or timeout:
    Coordinator: "ABORT" → All participants rollback`;

export const diagram2 = `Steps:
  1. Create Order (Order Service)     → SUCCESS → publish "OrderCreated"
  2. Reserve Inventory (Inventory Svc) → SUCCESS → publish "InventoryReserved"
  3. Process Payment (Payment Svc)    → FAILS!   → publish "PaymentFailed"

Compensation:
  2'. Release Inventory (Inventory Svc) → undo step 2
  1'. Cancel Order (Order Service)      → undo step 1`;

export const diagram3 = `BEGIN;
  INSERT INTO orders (id, status) VALUES (123, 'CREATED');
  INSERT INTO outbox (event_type, payload) VALUES ('OrderCreated', '{"order_id": 123}');
COMMIT;

-- Relay process (async)
SELECT * FROM outbox WHERE published = false;
→ publish to Kafka
→ UPDATE outbox SET published = true;`;

