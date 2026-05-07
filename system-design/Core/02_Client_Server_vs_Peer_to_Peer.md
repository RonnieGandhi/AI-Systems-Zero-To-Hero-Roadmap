# Client-Server vs Peer-to-Peer Architecture

## What It Is
Client-server uses centralized services for coordination and data. Peer-to-peer (P2P) distributes data and responsibility across participating nodes.

## Why It Matters in Interviews
This decision affects reliability, latency, consistency, cost, and abuse handling. Interviewers use it to test whether you can choose architecture based on workload, not preference.

## Quick Comparison
| Dimension | Client-Server | P2P |
|---|---|---|
| Control plane | Centralized | Distributed |
| Consistency | Easier to enforce | Harder globally |
| Scalability cost | Infra-heavy | Shares load with peers |
| Security/trust | Easier governance | Harder trust model |
| NAT/firewall issues | Minimal | Significant |

## When to Use / When Not to Use
Use client-server when:
- Strong consistency or auditing is required
- Access control and compliance matter
- Product logic must be centrally enforced

Use P2P when:
- Large file distribution is dominant
- Best-effort availability is acceptable
- Bandwidth cost is a major concern

Avoid pure P2P when:
- Regulatory controls are strict
- You cannot tolerate partition behavior

## Practical Design Patterns
- Hybrid model: centralized control + P2P data plane
- Supernodes: a subset of stronger peers assists routing
- Tracker + DHT: bootstrap + decentralized discovery

## Key Trade-offs
- Centralization simplifies debugging and policy, but raises infra cost and potential single-region bottlenecks.
- P2P improves distribution efficiency, but makes ordering, abuse prevention, and deterministic debugging harder.

## Common Mistakes
- Ignoring NAT traversal complexity (STUN/TURN/relay costs)
- Assuming P2P is automatically cheaper in all geographies
- Forgetting incentive mechanisms in P2P systems

## Interview Follow-up Questions
- How do you handle offline peers or churn?
- How does your model prevent malicious peers?
- Which components remain centralized and why?
- How would you evolve from client-server to hybrid?
