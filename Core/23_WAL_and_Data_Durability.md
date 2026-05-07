# WAL and Data Durability

## What It Is
Write-Ahead Logging (WAL) persists intent before applying in-memory/page updates so committed operations survive crashes.

## Why It Matters in Interviews
WAL is foundational to database durability guarantees and crash recovery behavior.

## Core Mechanism
1. Append log record.
2. Flush log according to durability policy.
3. Apply/propagate data page changes.
4. Recover via redo/undo after crash.

## Durability Trade-offs
- Frequent fsync: stronger durability, higher latency.
- Batched flush: better throughput, wider loss window.

## Related Concepts
- Checkpointing limits recovery time.
- Replication + WAL shipping supports read replicas and backup recovery.

## Common Mistakes
- Assuming in-memory acknowledgment equals durable commit
- No clear policy for sync vs async durability modes
- Ignoring recovery time objectives

## Interview Follow-up Questions
- What can be lost under async commit?
- How does WAL interact with replication?
- How do you balance latency with durability?
