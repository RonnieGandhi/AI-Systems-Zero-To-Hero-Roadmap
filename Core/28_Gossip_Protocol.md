# Gossip Protocol

## What It Is
A decentralized protocol where nodes periodically exchange state with random peers, leading to eventual cluster-wide convergence.

## Why It Matters in Interviews
Used for membership, liveness, and lightweight state propagation in large distributed clusters.

## Typical Uses
- Node discovery and failure suspicion
- Config/version dissemination
- Health metadata spreading without central bottlenecks

## Trade-offs
- Eventual convergence, not immediate consistency
- Background message overhead that scales with cluster size and interval settings

## Common Mistakes
- Using gossip for strict consensus workloads
- Setting gossip fanout/intervals without latency and bandwidth analysis

## Interview Follow-up Questions
- How fast does gossip converge as cluster size grows?
- What failure detector model would you pair with gossip?
