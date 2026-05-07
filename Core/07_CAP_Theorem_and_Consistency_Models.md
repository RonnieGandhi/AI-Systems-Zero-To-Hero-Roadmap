# CAP Theorem and Consistency Models

## What It Is
CAP states that during a network partition, a distributed system must choose between consistency and availability. You cannot guarantee both simultaneously under partition.

## Why It Matters in Interviews
This is a core reasoning framework for trade-offs in databases, caches, and distributed coordination systems.

## CAP in Practice
- C: every read sees the latest write.
- A: every request gets a non-error response.
- P: system keeps operating despite network splits.

Because partitions happen in real systems, practical design is usually about how consistency and availability are balanced under failure.

## Consistency Spectrum
- Strong consistency: reads return latest committed value.
- Read-your-writes/session consistency: user sees their own recent writes.
- Eventual consistency: replicas converge over time.
- Tunable consistency: choose quorum levels per operation.

## Common Mistakes
- Treating CAP as "choose two" at all times (it is specifically about partition scenarios)
- Assuming eventual consistency means random behavior
- Ignoring client-visible consistency requirements

## Interview Follow-up Questions
- What consistency level is needed for this feature?
- What behavior do users see during partition?
- How would you explain staleness bounds?
