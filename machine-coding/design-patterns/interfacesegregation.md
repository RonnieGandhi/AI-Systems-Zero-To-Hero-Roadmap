# Interface Segregation Principle (ISP)

## Core Idea

Clients should not depend on methods they do not use.

## Why it matters in machine coding

Large interfaces create brittle implementations and force no-op methods. ISP keeps contracts focused and reduces accidental coupling.

## Practical example

Instead of one `UserRepository` with read, write, audit, and analytics methods, split into:
- `UserReader`
- `UserWriter`
- `UserAuditReader`

Services consume only the smallest interface they need.

## Interview checklist

1. Start from use-cases, not from entities.
2. Design narrow interfaces around workflows.
3. Inject smallest required contract in each service.
4. Keep method names intent-driven.

## Common pitfall

Creating too many interfaces with no ownership boundary; group by cohesive behavior.
