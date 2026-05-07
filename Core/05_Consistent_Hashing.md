  # Consistent Hashing

## What It Is
Consistent hashing maps keys and nodes onto a hash ring so that when nodes are added or removed, only a small subset of keys move.

## Why It Matters in Interviews
It appears in distributed caches, key-value stores, partition routing, and sometimes load balancing. Interviewers use it to test your ability to reduce rebalance blast radius.

## Core Idea
- Hash each server to points on a ring.
- Hash each key to a point on the ring.
- Assign key to the next server clockwise.

When a server changes, only nearby keys remap.

## Virtual Nodes (vNodes)
Instead of one point per server, place multiple virtual points for each server.
Benefits:
- Better distribution balance
- Smoother scaling with uneven hardware

## When to Use / When Not to Use
Use when:
- You need stable partition ownership at scale
- Frequent node churn is expected
- Rebalancing cost must stay low

Avoid when:
- Dataset is tiny and static
- Centralized partition mapping is simpler and acceptable

## Key Trade-offs
| Choice | Benefit | Cost |
|---|---|---|
| More vNodes | Better key distribution | More metadata and routing complexity |
| Fewer vNodes | Simpler management | Higher hotspot risk |
| Client-side hashing | Lower hop latency | Harder upgrades and version consistency |

## Practical Patterns
- Add replication by selecting next `N` clockwise nodes.
- Use bounded-load variants for skewed key distributions.
- Pair with health checks and hinted handoff for temporary failures.

## Common Mistakes
- Ignoring hotspot keys (consistent hashing does not solve skew alone)
- No plan for data migration speed and throttling
- Not versioning hash function changes safely

## Interview Follow-up Questions
- How do you rebalance with minimal user impact?
- How do you handle replication and failover on the ring?
- What if one key becomes 1000x hotter than others?
- Why not modulo-based partitioning?
