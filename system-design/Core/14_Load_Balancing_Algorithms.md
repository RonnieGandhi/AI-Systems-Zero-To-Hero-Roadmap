# Load Balancing Algorithms

## What It Is
Load balancing distributes incoming traffic across service instances to improve reliability, utilization, and latency.

## Why It Matters in Interviews
Interviewers look for algorithm choice based on workload, not buzzwords. Different algorithms perform better under different traffic shapes.

## Common Algorithms
| Algorithm | Best For | Limitation |
|---|---|---|
| Round Robin | Similar-capacity nodes, uniform requests | Ignores request cost differences |
| Weighted Round Robin | Uneven node capacity | Still blind to active load |
| Least Connections | Long-lived sessions | Can misbehave if request cost varies wildly |
| Least Response Time / EWMA | Latency-sensitive workloads | Needs robust, fresh telemetry |
| Consistent Hashing | Session affinity/cache locality | Can create skew without balancing controls |

## L4 vs L7
- L4 (TCP/UDP): fast, simple, protocol-agnostic.
- L7 (HTTP): path/header-aware routing, richer policies, higher overhead.

## When to Use / When Not to Use
Use simple algorithms first (RR/weighted RR) for homogeneous traffic.
Use latency/load-aware methods when request cost variance is high.
Use consistent-hash LB for sticky sessions or cache locality.

## Practical Patterns
- Health checks + outlier ejection
- Connection draining on deployments
- Regional and global load balancing tiers

## Common Mistakes
- Sticky sessions without considering uneven key popularity
- No warm-up handling for new instances
- Ignoring retry storms when a backend is slow

## Interview Follow-up Questions
- How do you avoid overload during sudden traffic spikes?
- Which algorithm would you pick for WebSocket traffic?
- How do you do zero-downtime deployments with active connections?
- How do you combine LB with autoscaling decisions?
