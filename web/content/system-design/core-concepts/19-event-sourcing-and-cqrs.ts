export const title = "Event Sourcing and CQRS";
export const summary = "| | |";
export const content = `# Event Sourcing and CQRS

| | |
|---|---|
| **Study time** | 20 min |
| **Interview weight** | Medium-High — appears in advanced designs and staff-level rounds |
| **Prerequisites** | Kafka (18), Distributed Transactions (11), CAP Theorem (07) |
| **Taught in** | Event Sourcing System, Payment Gateway, Banking Ledger, CDC Pipeline, Workflow Orchestration, Order Management, Stock Exchange |

## Why Interviewers Ask This

Event sourcing and CQRS test whether you can think beyond CRUD. The interviewer is probing: (1) Do you understand when audit trail matters more than query simplicity? (2) Can you design for independent read/write scaling? (3) Are you aware of the operational cost — eventual consistency, event versioning, projection lag? A candidate who proposes event sourcing for a simple blog underestimates the complexity. A candidate who says "never use it" misses where it's genuinely the right tool.

## Event Sourcing

### The Core Idea

Instead of storing the current state, store the sequence of state-changing events:

\`\`\`
Traditional (CRUD):
  Wallet Table: { user_id: 123, balance: 500 }

Event Sourcing:
  Wallet Events: 
    [0] WalletCreated(user: 123, initial: 0)
    [1] Deposit(user: 123, amount: 1000)
    [2] Withdraw(user: 123, amount: 300)
    [3] Deposit(user: 123, amount: 200)
    [4] Withdraw(user: 123, amount: 400)
    
  Current balance = sum(events) = 0 + 1000 - 300 + 200 - 400 = 500
\`\`\`

The event log IS the source of truth. Current state is a derived projection.

### Why Event Sourcing?

| Benefit | Example |
|---|---|
| **Complete audit trail** | Banking regulation: every transaction immutably recorded |
| **Time travel** | Rebuild state at any point in time (debugging, compliance, analytics) |
| **Temporal queries** | "What was the cart state before the price change?" |
| **Multiple projections** | Same events → different read models (analytics, reporting, search index) |
| **Event replay** | Fix a bug → replay events with corrected logic → rebuild projections |
| **Decoupling** | Downstream services consume the event stream independently |

### The Cost of Event Sourcing

| Cost | Mitigation |
|---|---|
| **Eventual consistency** between event log and projections | Define staleness bounds; use synchronous projections for critical reads |
| **Event versioning**: schema changes break replay | Upcasters (transform old event format to new); never delete event types, only add |
| **Query complexity**: current state requires replay | Snapshots: periodically save current state so replay starts from snapshot, not event 0 |
| **Storage growth**: event log grows unbounded | Compaction (keep latest per entity); archival to cold storage |
| **Debugging complexity**: state is implicit, not explicit | Monitoring: projection lag, event processing errors, replay duration |

### Snapshots

\`\`\`
Event log:
  [0]... [9999] [10000] ... [20000] ...

Snapshot at offset 10000:
  { user: 123, balance: 500, last_txn: "txn_9999" }

To rebuild state at offset 15000:
  Load snapshot(10000) + replay events 10001 to 15000
\`\`\`

Snapshots bound replay time. Without snapshots, replay time grows linearly with events.

## CQRS (Command Query Responsibility Segregation)

### The Core Idea

Separate the model that handles writes (commands) from the model that handles reads (queries).

\`\`\`
          ┌──────────────┐
 Write →  │ Command Model │ → Events → Event Store
          └──────────────┘                │
                                          ├→ Projection 1 (Current State DB)
                                          ├→ Projection 2 (Search Index)
                                          └→ Projection 3 (Analytics)

 Read ← ── Projection 1 (optimized for query patterns)
\`\`\`

### Why CQRS?

| Problem without CQRS | CQRS Solution |
|---|---|
| Complex domain logic mixed with query optimization | Command model focuses on business rules; Query model focuses on read performance |
| Single data model must serve both writes and reads | Write model (normalized, ACID) and Read model (denormalized, read-optimized) differ |
| Different scaling requirements for reads vs writes | Scale command side independently from query side |
| Multiple read use cases (dashboard, search, reporting) sharing one data model | Each query type gets its own optimized projection |

### When to Use CQRS

| Signal | Action |
|---|---|
| Read and write patterns are fundamentally different | CQRS worth considering |
| You need multiple read-optimized views of the same data | CQRS shines |
| Audit trail is legally required | Event sourcing + CQRS |
| Read/write scaling requirements differ by ≥ 10× | CQRS lets you scale independently |
| Domain logic is complex (not just CRUD) | CQRS helps separate concerns |

### When NOT to Use CQRS

| Signal | Action |
|---|---|
| Simple CRUD application (blog, basic inventory) | CQRS is over-engineering |
| Strong consistency between read and write models required | CQRS is eventually consistent |
| Small team without ops capacity | CQRS doubles the number of data stores to manage |
| Low traffic (doesn't justify the complexity) | Simple monolith with read replicas is sufficient |

## Event Sourcing ≠ CQRS

You can use:
- **Event sourcing without CQRS**: Events as audit log; still query the same model
- **CQRS without event sourcing**: Separate read/write tables in same database
- **Event sourcing + CQRS**: Event store as write model; projections as read models (most common combination)

## Production Architecture Example

\`\`\`
API Layer:
  POST /orders → Command Handler → validate → save OrderPlaced event → Event Store (Kafka)
  GET /orders/{id} → Query Handler → read from Order Projection DB (Postgres read replica)
  GET /orders/report → Report Handler → read from Analytics Projection (ClickHouse/columnar)

Event Processing:
  Event Store → Event Processor 1 → updates Order Projection DB
              → Event Processor 2 → updates Search Index (Elasticsearch)
              → Event Processor 3 → streams to Analytics (ClickHouse)
\`\`\`

### Handling Read-Your-Writes

Problem: User places an order → redirects to order detail → order not yet in read projection (eventual consistency lag).

Solutions:
1. **Client-side**: After POST, client polls GET until order appears (with timeout)
2. **Server-side**: Route user to same node for N seconds after write (sticky session)
3. **Synchronous projection update**: For critical entities, update read model synchronously in the response path
4. **Client-side cache**: Return order data from POST response; client renders from cache

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| Event sourcing for everything | Unnecessary complexity for CRUD systems | "Event sourcing adds audit trail and replay; we use it only for the ledger subsystem" |
| No snapshot strategy | Replay 10 years of events to rebuild state | "Snapshots every 100K events; replay bounded to < 10 seconds" |
| Tight coupling between event schema and consumers | Changing event format breaks all consumers | Upcasting: transform old events to new format; schema registry enforces compatibility |
| Ignoring projection lag | User sees stale data after update | "Read-your-writes within 200ms via synchronous update for critical entities" |
| No idempotency on event handlers | Replayed events cause duplicate side effects | "Every event handler checks processed_event_ids before executing" |
| Forgetting event ordering | Events must be processed in order per entity | "Partition by entity_id in Kafka; single-threaded handler per partition" |

## Where This Appears Across the 103 Problems

- **Event Sourcing System** (Problem 22): Core design — event log, CQRS, projections, snapshots
- **Payment Gateway** (Problem 16): Event-sourced ledger for immutable audit trail
- **Banking Ledger** (Problem 24 Batch 2): Double-entry bookkeeping as event stream
- **CDC Pipeline** (Problem 31 Batch 2): Database changes as event stream → CQRS projections
- **Order Management** (Problem 26 Batch 3): Order lifecycle as event stream; multiple read models
- **Workflow Orchestration** (Problem 32 Batch 2): Temporal uses event sourcing for durable execution
- **Stock Exchange** (Problem 28): Event-sourced order book; trading journal as immutable log

## 5-Minute Revision Card

- Event Sourcing: store events, not current state. State = fold over events.
- Benefits: audit trail, time travel, multiple projections, replay, decoupling
- Costs: eventual consistency, event versioning, query complexity, storage growth
- Snapshots: periodic state save; replay from snapshot, not event 0
- CQRS: separate write model (commands) from read models (queries)
- Use when: read/write patterns differ, multiple read views needed, audit trail required
- Avoid when: simple CRUD, small team, low traffic, strong read-your-writes consistency
- Event handlers MUST be idempotent (dedup by event ID)
- Event ordering: partition by entity ID; process sequentially per entity`;
