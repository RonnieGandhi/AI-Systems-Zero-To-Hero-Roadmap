An API is a promise that other people build on and you cannot easily take back. The routes are the easy part. The contract is what a caller can rely on when things time out, repeat or change.

> **The answer in 30 seconds.** Default to REST over HTTPS with clear resource ids. Make every risky write safe to retry with an idempotency key. Return machine-readable errors that say what to do next. Page lists with a cursor. Turn long work into an operation the caller can check. Sign webhooks and expect duplicates. Change the API only in ways old clients survive.

## Why it matters

`POST /payments` tells an integrator almost nothing. They need to know who creates the payment's identity, what happens on a timeout, whether sending it again charges twice, and how they learn the final result. If the contract does not answer, their engineers ask yours during an incident.

Keep three things apart. **Transport** (HTTP, gRPC, GraphQL) carries requests. **Schemas** describe data. **Behaviour** (idempotency, errors, pagination, deadlines, webhooks) covers what happens across attempts and versions. Well-designed JSON is not vague, and Protobuf does not by itself make a retry safe.

In an interview, spend about five minutes here: a few endpoints, then the retry and paging rules that this problem really needs.

## How it works

### Resources first, then operations

Turn your core entities into nouns, then expose only what the flows need. A checkout needs create, read and maybe cancel. It does not need a general "update any field".

```http
POST /reservations                      create
GET  /reservations/{id}                 read one
GET  /events/{id}/seats?status=free     list, filtered
POST /reservations/{id}/cancel          a state change with its own rules
```

| Input goes in | Use for | Example |
|---|---|---|
| Path | Which resource | `/orders/ord_82` |
| Query | Filtering, sorting, paging | `?status=paid&limit=50` |
| Body | The data being created or changed | `{"seats": 2}` |
| Header | Metadata about the call | `Authorization`, `Idempotency-Key` |

| Method | Meaning | Repeating it |
|---|---|---|
| `GET` | Read | Safe, changes nothing |
| `PUT` | Replace the whole resource | Same end state |
| `DELETE` | Remove | Same end state |
| `POST` | Create or act | May do it twice |
| `PATCH` | Partial change | Depends: "set to 5" repeats safely, "add 5" does not |

An explicit action like `/cancel` often states preconditions more clearly than a generic `PATCH`. Take the caller's identity from their token, never from a user id in the body.

### Stop stale writes

Two people edit the same record. Without a check, the second silently erases the first. Return a version as an `ETag` and require it back:

```http
PUT /documents/doc_7
If-Match: "v12"

412 Precondition Failed      someone else saved v13, re-read first
```

Use `412` for a failed `If-Match`. Use `409` for a conflict with current state that was not a header precondition, such as a version sent in the body. Letting the last write win is a choice, so make it on purpose.

### Make timeouts recoverable

A client sends a charge and hears nothing. Did it happen? Without a plan, both answers are wrong: retrying may charge twice, not retrying may not charge at all.

```board
title: A charge that can be retried
client [0,0] white: Client | one key per operation | reuses it on retry
api [1,0] white: Payment API | scopes key to the tenant
record [2,0] green: Key record | unique insert claims it | fingerprint and result
processor [3,0] blue: Processor | receives the same key
replay [1,1] white: Duplicate request | gets the stored result
reconcile [3,1] red: Reconcile | when outcome is unknown

client -> api
api -> record: claim
record -> processor
api -> replay: key already seen
processor !> reconcile: timeout
```

1. The client makes one key per **logical operation** and keeps it across retries.
2. The server scopes it to tenant and operation, stores a fingerprint of the body, and claims it with a unique constraint. Two concurrent copies cannot both win.
3. It commits the key record with the business write where it can, and passes the same key downstream.
4. A duplicate gets the original response. If the first is still running, return `409` or an operation to check. Never start a second charge.
5. A processor timeout is not a decline. Keep the key, then query the processor or wait for settlement.

The same key with a **different** body is a client bug. Reject it, commonly with `422` or `409`, and document which.

A 24-hour key lifetime may cover normal retries, but a queue replay or late settlement can come later. Keep records as long as the longest replay and audit need. Redis alone is not a durable payment ledger. See [idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects) and [safe commands](/system-design/playbooks/safe-commands-and-exclusive-state).

### Errors that tell the caller what to do

```json
{
  "error": {
    "code": "INSUFFICIENT_FUNDS",
    "message": "Available balance is below the requested amount.",
    "request_id": "req_8f3a2b",
    "retryable": false,
    "details": [{ "field": "amount", "issue": "exceeds_available_balance" }]
  }
}
```

The `code` is stable and for programs. The `message` is for people and may change. Include a request id, never a stack trace or secret. A `retryable` flag alone is not enough, since a safe retry also needs a key and a deadline.

| Status | Meaning | Caller should |
|---|---|---|
| `400`, `422` | Malformed, or breaks a business rule | Fix it, do not resend unchanged |
| `401`, `403` | Not authenticated, or not allowed | Sign in again, or get permission |
| `404`, `409` | Not found, or conflicts with current state | Re-read and resolve |
| `429` | A rate or quota limit was hit | Honour `Retry-After`, back off with jitter |
| `500`, `502`, `503`, `504` | Server, upstream, overload or timeout | Retry within a budget, only if safe |
| `202` | Accepted, not finished | Check the operation |

`401` asks "who are you?" and `403` says "I know, and no". If a `403` would reveal that a private record exists, return `404`. Never turn every business failure into a `500`. After a `500`, `502` or `504` the write may already have happened, so look it up or retry with the same key.

### Page lists with a cursor

Offset paging suits a small admin table with page numbers. On deep pages the database reads and discards every earlier row, and inserts or deletes shift items, so a moving feed shows duplicates and gaps.

```http
GET /orders?limit=50&after=eyJjcmVhdGVkX2F0IjoiMjAyNi0x...
```

```sql
SELECT * FROM orders
WHERE customer_id = :me AND (created_at, id) < (:created_at, :id)
ORDER BY created_at DESC, id DESC
LIMIT 51;   -- the 51st row only tells you has_more
```

The cursor holds the last sort value plus a unique tie-breaker. Index the same order. Treat it as opaque, and sign it if editing it could widen what the query returns. State the maximum page size, cursor expiry and that results are a live view, not a snapshot. For huge exports, create a background job.

### Long work and webhooks

If work takes longer than a user will wait, save a job and answer at once:

```http
POST /exports            Idempotency-Key: 7c1e...
202 Accepted             Location: /operations/op_123

GET /operations/op_123   {"state": "running", "progress": 40}
```

States run `queued`, `running`, then `succeeded` or `failed`. Save the job before acknowledging, define retries and cancellation, and keep the final status long enough to be read. Never hold a gateway connection through a ten-minute transcode. [Durable work](/system-design/playbooks/durable-work-and-scheduling) covers the job lifecycle.

A **webhook** is you calling the customer's server:

- **Retry** with backoff and jitter, and record each attempt. Delivery is at least once, so each event needs an id for the receiver to deduplicate.
- **Sign** the raw body with HMAC, including a timestamp. The receiver verifies before parsing and rejects old timestamps. Support two secrets at once so rotation has no outage.
- **Recover** with a way to replay or list past events. Ordering holds at most per resource, never across independent retries.

For **batch writes**, cap the item count and return a result per item. A `200` with a results array is often simpler than `207 Multi-Status`. Do not imply the batch was atomic if items can fail alone.

## Choosing and trade-offs

| Style | Use it for | Watch |
|---|---|---|
| REST with OpenAPI | Public and web APIs, the default | Caching rules, null versus missing, long deprecations |
| gRPC with Protobuf | Internal service calls and streaming | Deadlines, status mapping, field-number compatibility |
| GraphQL | Varied clients needing different related fields | Query cost, N+1 lookups, partial errors |
| Events and webhooks | Telling others something happened | Duplicates, ordering scope, signatures |

GraphQL moves field selection to the client, not the cost. Limit depth and complexity, paginate list fields, batch resolver lookups and check authorisation per field or object. Decide how errors behave with non-null fields. For live server push, define reconnect, replay cursor and token refresh, as in [real-time delivery](/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling).

### Security at the edge

Use short-lived tokens or OAuth for users and scoped API keys or mutual TLS for services, with the least privilege that works. A [gateway](/system-design/technologies/gateway-and-load-balancing) handles TLS, authentication, routing and coarse quotas. Each service still checks that **this** caller may touch **this** record. Keep a customer's contractual quota separate from per-IP abuse limits, and tell the caller which one they hit. The [API gateway design](/system-design/problems/110-api-gateway-kong) covers the edge.

## Failure modes

### Changes that break clients

| Usually safe | Breaking |
|---|---|
| Add an optional request field | Make a field required |
| Add a response field | Remove or rename a field |
| Add an endpoint | Change a default or a meaning |
| Loosen validation | Tighten validation on existing traffic |

A new enum value can break a client that assumed the list was complete. Keeping `/v1` in the URL does not stop any of these. When you must break, run both versions, mark the old one deprecated with a sunset date, watch who still calls it and publish examples. Ninety days may suit some partners. Mobile apps and enterprise integrations often need far longer.

Check schema compatibility in CI, with contract tests generated from OpenAPI, Protobuf or GraphQL definitions. [Schema evolution](/system-design/core-concepts/36-data-serialization-and-schema-evolution) covers the format rules underneath.

### At run time

| What goes wrong | Fix |
|---|---|
| Retries at client, gateway, service and driver multiply load | Retry at one layer, see [retries and breakers](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads) |
| Caller gave up, server still working | Pass deadlines and cancellation down |
| One client's huge query starves others | Maximum page size, cost limits, per-client quotas |

The [payment gateway](/system-design/problems/24-payment-gateway) applies all of this: idempotent commands, pending states and settlement callbacks.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| Twenty CRUD endpoints | Three or four that serve the core flows |
| "The client just retries" | With which key, and what the server does on a repeat |
| "Offset and limit" for a feed | A cursor on time plus id |
| `userId` in the request body | Identity comes from the token |
| "Version the URL" | Prefer additive change, version only for real breaks |

## 60-second recall

- **Model:** nouns, few operations, identity from the token.
- **Retries:** one key per operation, claimed atomically.
- **Errors:** stable code, request id, next action.
- **Lists:** keyset cursor, bounded page.
- **Async:** `202` plus an operation, or signed webhooks.
- **Line to remember:** design for the second attempt.

:::depth Senior | The webhook receiver's side | Acknowledge fast, process later.
A receiver that does the work before replying will time out under load. The sender retries, and the same event now runs twice in parallel.

Do the minimum in the request: verify the signature over the raw bytes, check the timestamp, insert the event id into a table with a unique constraint, and return `200`. A worker processes the row afterwards. A duplicate hits the constraint and is acknowledged without work.

Events can arrive out of order, so "payment succeeded" may reach you before "payment created". Do not treat the payload as the latest state. Use a version on the resource and ignore older ones, or fetch the current object from the sender's API when it matters.

On the sending side, isolate slow receivers. One customer whose endpoint takes 30 seconds should not delay everyone else's deliveries. Give each destination its own concurrency limit. Alert the customer and pause a destination that has failed for days, instead of retrying it forever.
:::

:::depth Senior | Rate limits that callers can live with | Say which limit, and when to come back.
A bare `429` makes clients guess, and guessing clients retry immediately. Return `Retry-After`, plus the limit and remaining count if your platform publishes them.

A token bucket suits most APIs: it allows short bursts while holding a long-run average. At 100 requests a second with a bucket of 200, a client can send 200 at once, then settles to 100 a second.

Decide the unit. Requests are simple but unfair when one call costs a thousand times another, so charge by cost for search or GraphQL. Decide the scope too: per key, per tenant and a global safety limit, with the most specific reported.

Enforcing an exact global limit across many gateways needs a shared counter and a round trip per request. Most systems give each gateway a slice of the budget and accept some overshoot. State that overshoot openly, and keep hard limits such as spending caps in an authoritative store.
:::

:::depth Staff | Changing a contract you cannot see | Measure who depends on what before you remove it.
The risk in a breaking change is the caller you did not know about. Log which client uses which version, endpoint and, where cheap, which fields, such as fields selected in GraphQL or parameters sent.

Migrate in phases. Add the new shape alongside the old. Write both, read old. Move readers. Stop writing the old, then remove it. Each phase can be rolled back.

For behaviour changes, pin versions per client, so existing integrations keep the old behaviour until they opt in. The price is a compatibility layer you must maintain and test, so set an end date.

Short scheduled brownouts, where the old endpoint returns errors for a few minutes, find callers who ignored every email. Announce them, and only use them where a brief failure is tolerable. Contact the biggest users of the old behaviour directly, and agree a date with each of them before you schedule the removal.
:::
