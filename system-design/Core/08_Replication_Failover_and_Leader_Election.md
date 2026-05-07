# Replication, Failover, and Leader Election

## What It Is
Replication copies state across nodes for durability and availability. Failover promotes healthy replicas after primary failure. Leader election selects a node responsible for ordered writes or coordination.

## Why It Matters in Interviews
These topics appear in nearly every production-grade design where availability targets are strict.

## Replication Modes
- Synchronous: safer durability, higher latency.
- Asynchronous: lower write latency, possible data loss window.
- Semi-synchronous: compromise between latency and durability.

## Failover Basics
- Detect primary failure using health checks/timeouts.
- Promote a replica with up-to-date state.
- Redirect traffic and prevent split-brain.

## Leader Election
- Common approaches use quorum-based consensus systems.
- Safety goals: one leader at a time, monotonic term/epoch progression.

## Common Mistakes
- No plan for replication lag during reads
- Split-brain risk from weak fencing
- Ignoring failback and data reconciliation

## Interview Follow-up Questions
- How do you avoid stale leader writes?
- What is your RPO/RTO target?
- How do clients discover the new leader?
