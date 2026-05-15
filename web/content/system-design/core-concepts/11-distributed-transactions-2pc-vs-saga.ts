export const title = "Distributed Transactions: 2PC vs Saga";
export const summary = "| | |";
export const content = `# Distributed Transactions: 2PC vs Saga

| | |
|---|---|
| **Study time** | 25 min |
| **Interview weight** | High — the defining question for payment, order, and multi-service workflow designs |
| **Prerequisites** | CAP Theorem (07), Replication & Failover (08), Message Queues (17), Kafka (18) |
| **Taught in** | Payment Gateway, Ticketing, Ecommerce, Digital Wallet, Order Management, CDC Pipeline, Workflow Orchestration, Banking Ledger, Flash Sale, Stock Exchange |

## Why Interviewers Ask This

When an operation spans multiple services (deduct payment → reserve inventory → create shipment), you can't have a single ACID transaction. Interviewers test: can you choose between atomic coordination (2PC) and eventual consistency with compensation (Saga)? The wrong choice for a payment system loses money. The wrong choice for a social media post might be overly complex. The skill is matching the transaction model to the business tolerance for inconsistency.

## The Distributed Transaction Problem

A single DB transaction gives you ACID:
\`\`\`sql
BEGIN;
  UPDATE accounts SET balance = balance - 100 WHERE id = 1;
  UPDATE accounts SET balance = balance + 100 WHERE id = 2;
COMMIT;
\`\`\`
Both succeed, or both roll back. Guaranteed.

A distributed transaction spans multiple databases/services:
\`\`\`
Service A: Debit user wallet
Service B: Credit merchant wallet
Service C: Record in ledger
\`\`\`
No single database can enforce atomicity. You need a protocol.

## Approach 1: Two-Phase Commit (2PC)

### How It Works

\`\`\`
Phase 1 (Prepare):
  Coordinator: "Are you ready to commit?"
  Participant A: "YES" (writes to local log, locks resources)
  Participant B: "YES" (writes to local log, locks resources)

Phase 2 (Commit/Abort):
  If ALL say YES:
    Coordinator: "COMMIT" → All participants commit
  If ANY say NO or timeout:
    Coordinator: "ABORT" → All participants rollback
\`\`\`

### 2PC Characteristics

| Property | Behavior |
|---|---|
| **Atomicity** | Yes — all-or-nothing across participants |
| **Consistency** | Yes — all participants end in same state |
| **Availability** | Poor — coordinator failure blocks all participants until recovery |
| **Latency** | 2 network round trips + disk fsync per participant |
| **Blocking** | During prepare phase, participants hold locks; if coordinator dies, locks held indefinitely |
| **Scalability** | Limited — more participants = higher latency and failure probability |

### When to Use 2PC

- Within a single datacenter (low latency, reliable network)
- Few participants (2–3 services)
- Short transactions (less lock holding)
- When strict atomicity is mandatory (financial settlement, inventory in high-contention flash sales)
- When recovery time is acceptable (coordinator recovery might take minutes)

### When NOT to Use 2PC

- Across regions (high latency, network partitions common)
- Many participants (failure probability kills you)
- Long-running transactions (locks held too long)
- High-throughput systems (blocking nature limits concurrency)
- When availability matters more than absolute consistency

## Approach 2: Saga Pattern

### How It Works

A Saga is a sequence of local transactions. Each step updates its local database and publishes an event. If a step fails, compensating transactions undo the previous steps.

\`\`\`
Steps:
  1. Create Order (Order Service)     → SUCCESS → publish "OrderCreated"
  2. Reserve Inventory (Inventory Svc) → SUCCESS → publish "InventoryReserved"
  3. Process Payment (Payment Svc)    → FAILS!   → publish "PaymentFailed"

Compensation:
  2'. Release Inventory (Inventory Svc) → undo step 2
  1'. Cancel Order (Order Service)      → undo step 1
\`\`\`

### Saga Coordination Styles

| Style | How | Pros | Cons |
|---|---|---|---|
| **Choreography** | Each service listens to events and reacts; no central coordinator | Loose coupling, no single point of failure | Hard to understand the full workflow; implicit dependencies |
| **Orchestration** | Central saga orchestrator tells each service what to do next; handles compensation on failure | Explicit workflow, easy to reason about, centralized retry/error handling | Orchestrator is a single point of control (but can be made highly available) |

### Saga Characteristics

| Property | Behavior |
|---|---|
| **Atomicity** | Eventual — compensating transactions may briefly leave system in intermediate state |
| **Consistency** | Eventual — read models may see intermediate state |
| **Availability** | High — each service operates independently |
| **Latency** | Variable — each step is asynchronous |
| **Blocking** | None — no distributed locks held |
| **Scalability** | Good — each step is an independent local transaction |

### Compensation Design Principles

1. **Idempotency**: Every step and compensation must be safely retried
2. **Semantic undo**: "Cancel order" is not a database rollback; it's a business operation (refund payment, release inventory, send cancellation email)
3. **Compensation ordering**: Usually reverse of forward order
4. **Compensation failure**: What if the compensation fails? → retry or escalate to manual intervention

## 2PC vs Saga — Decision Matrix

| Criterion | Use 2PC When | Use Saga When |
|---|---|---|
| **Consistency requirement** | Absolute (ledger, balance) | Acceptably eventual (order flow) |
| **Transaction duration** | Seconds | Minutes to hours |
| **Participants** | 2–3 services | Many services (3+) |
| **Geography** | Single datacenter | Cross-region |
| **Throughput** | Moderate | High |
| **Availability target** | Can tolerate brief blocking | Must be highly available |
| **Business impact of inconsistency** | Money lost | Slight delay; self-correcting |
| **Operational complexity** | Coordinator management | Compensation logic and testing |

## Beyond 2PC and Saga

### Outbox Pattern (Reliable Event Publishing)

Problem: You write to your local DB AND publish an event. If either fails, you have inconsistency (DB updated but no event published, or event published but DB not updated).

Solution: Write the event to an outbox table in the SAME local transaction as the data change. A separate relay process reads the outbox table and publishes events to the message broker.

\`\`\`sql
BEGIN;
  INSERT INTO orders (id, status) VALUES (123, 'CREATED');
  INSERT INTO outbox (event_type, payload) VALUES ('OrderCreated', '{"order_id": 123}');
COMMIT;

-- Relay process (async)
SELECT * FROM outbox WHERE published = false;
→ publish to Kafka
→ UPDATE outbox SET published = true;
\`\`\`

This guarantees at-least-once event delivery (idempotent consumers handle duplicates).

### Workflow Engines (Temporal/Cadence)

For complex long-running workflows (multi-day: approve expense → manager review → payment):
- Temporal provides durable execution: the workflow state is event-sourced; if the server crashes, it replays from events
- Activities (steps) have built-in retry, timeout, and idempotency
- Compensation patterns are first-class

## How to Answer in an Interview

1. **Acknowledge the distributed transaction problem**: "Since this operation spans multiple services, we can't use a single DB transaction."
2. **Pick the model with reasoning**: "For payment processing, I'd use Saga with orchestration because: (a) we need high availability, (b) the workflow is well-defined, (c) compensating actions exist (refund, release inventory)."
3. **Detail the flow**: "Step 1: Order service creates order and publishes OrderCreated. Step 2: Payment service processes. If payment fails, Step 1 compensates via OrderCancelled."
4. **Address failure**: "Each step is idempotent. The orchestrator retries failed steps with exponential backoff. If a compensation fails, we notify ops for manual reconciliation."
5. **Discuss observability**: "Each step logs a correlation ID to distributed tracing. We monitor saga completion rate and compensation rate."

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| Proposing 2PC for a high-scale system | Coordinator bottleneck + blocking = unusable at scale | Discuss availability trade-off; suggest Saga instead |
| Ignoring compensation failure | "We'll just rollback" — but compensations can also fail | Mention retry, dead-letter queue, manual intervention |
| No idempotency | Retried steps cause duplicate charges | Explicit idempotency keys on every saga step |
| Saga vs eventual consistency confusion | Saga IS eventual consistency; don't claim strong guarantees | Acknowledge intermediate states; state your staleness bound |
| Missing the outbox pattern | How do you reliably publish events after DB writes? | Describe outbox table + relay for guaranteed at-least-once delivery |

## Where This Appears Across the 103 Problems

- **Payment Gateway** (Problem 16): Saga for authorize → capture → settle flow
- **Ticketing** (Problem 24): Saga for seat-lock → payment → confirmation; compensation = release seat + refund
- **Ecommerce** (Problem 23): Saga for order → payment → inventory → shipment
- **Digital Wallet** (Problem 31 Batch 3): 2PC for balance transfers (strict ACID)
- **Banking Ledger** (Problem 24 Batch 2): 2PC for cross-account transfers; Saga for external integrations
- **CDC Pipeline** (Problem 31 Batch 2): Outbox pattern for reliable event delivery
- **Workflow Orchestration** (Problem 32 Batch 2): Saga + Temporal for long-running workflows
- **Order Management** (Problem 26 Batch 3): Saga for order state machine across fulfillment, payment, shipment
- **Stock Exchange** (Problem 28): Event-sourced journal (not Saga) for immutable audit trail

## 5-Minute Revision Card

- 2PC: atomicity via prepare + commit; blocking; coordinator SPOF; good for low-latency, few-participant, strict ACID
- Saga: sequence of local transactions + compensating actions; eventual consistency; high availability
- Choreography: services react to events (decoupled, harder to understand)
- Orchestration: central coordinator directs steps (explicit, centralized control)
- Outbox: write event + data in same local transaction; relay publishes asynchronously
- Every saga step MUST be idempotent (idempotency key + deduplication)
- Compensation design: business-level undo, retryable, potentially needs manual intervention`;
