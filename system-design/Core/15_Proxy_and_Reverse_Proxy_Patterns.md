# Proxy, Reverse Proxy, and API Gateway

## What It Is
- Forward proxy: represents clients to external services.
- Reverse proxy: represents backend services to clients.
- API gateway: policy and routing layer for APIs, often built on reverse proxy capabilities.

## Why It Matters in Interviews
Most production systems have an edge tier. Interviewers expect you to know where to place TLS, auth, rate limits, and request routing.

## Role Separation
| Component | Primary Role | Typical Placement |
|---|---|---|
| Forward proxy | Client egress control | Enterprise/client side |
| Reverse proxy | Entry point to backend | Service edge |
| API gateway | API policy + aggregation | Public API boundary |

## When to Use / When Not to Use
Use reverse proxy when:
- You need TLS termination, compression, static serving, path routing.

Use API gateway when:
- You need auth enforcement, quotas, version routing, tenant policies.

Avoid overloading gateway with business logic; keep domain logic in services.

## Key Trade-offs
- Centralized policy simplifies governance but can create bottlenecks.
- Gateway aggregation reduces client complexity but may increase coupling and latency.

## Practical Patterns
- TLS terminate at edge; re-encrypt internal hops if required.
- Global rate limit at gateway + local guardrails in services.
- Canary rollout via weighted route rules.

## Common Mistakes
- Treating gateway as a full application layer
- No fallback strategy when gateway degrades
- Missing idempotency and retry semantics at API boundary

## Interview Follow-up Questions
- Where should authentication and authorization happen?
- How do you protect against abusive clients?
- How do you roll out new API versions safely?
- What observability signals are critical at gateway level?
