import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList } from "@/content/components";
import Link from "@/components/link";

export const title = "API Contract & Integration Design";
export const summary = "Design an API as a retry and evolution protocol, not a route list: stable resource identities, explicit outcome semantics, bounded pagination, durable asynchronous operations, signed webhooks, and changes old clients can survive.";

const errorRows = [
  { outcome: "400 / 422", meaning: "Malformed request, or a well-formed request that violates a business rule", retry: "Do not repeat unchanged. Return field-level detail where safe" },
  { outcome: "401 / 403", meaning: "Credentials absent or invalid / authenticated caller lacks permission", retry: "Reauthenticate or change authorization. Retrying the same credentials is pointless" },
  { outcome: "404 / 409", meaning: "No such visible resource / version or state conflict with the current resource", retry: "Re-read or resolve the conflict. Define duplicate-create behavior separately" },
  { outcome: "429", meaning: "A specific quota or rate budget is exhausted", retry: "Honor Retry-After when present. Use backoff with jitter" },
  { outcome: "500 / 502 / 503 / 504", meaning: "Server, upstream, overload, or timeout failure", retry: "Retry only within a budget and only when replay is safe. Outcome may be unknown" },
  { outcome: "202", meaning: "Work was accepted but is not complete", retry: "Follow the operation resource. Do not treat this as success of the final effect" },
];

const transportRows = [
  { surface: "Public resource API", fit: "HTTP + JSON with OpenAPI", watch: "Cache rules, browser compatibility, explicit null versus absent, and long deprecation windows" },
  { surface: "Internal typed RPC", fit: "gRPC + Protobuf for streaming and generated clients", watch: "Deadlines, metadata, status mapping, and field-number compatibility" },
  { surface: "Client-driven graph", fit: "GraphQL when clients genuinely need selectable related fields", watch: "Depth/complexity limits, persisted queries where appropriate, null propagation, resolver batching" },
  { surface: "Durable asynchronous integration", fit: "Events or webhooks with stable IDs and replay", watch: "At-least-once delivery, ordering scope, deduplication, signature verification" },
];

export const content: ConceptContent = {
  slug: "32-api-contract-and-integration-design",
  title,
  summary,
  order: 32,
  sections: [
    {
      type: "section-1",
      title: "1. The contract begins after the happy path",
      icon: "🤝",
      content: (
        <div className="stack-md">
          <p><code>POST /payments</code> tells an integrator almost nothing. The useful contract says who owns the payment identity, which fields are immutable, what happens on timeout, whether the same key can return the original response, and how a partner learns the final state. Those decisions let a client recover without asking your on-call engineer what happened.</p>
          <p>Separate transport, representation, and integration behavior. HTTP, gRPC, and GraphQL move requests. Schemas describe data. Idempotency, pagination, errors, deadlines, and webhooks define behavior across attempts and versions. A sound design can use JSON without becoming vague, and Protobuf does not by itself make retries safe.</p>
          <p>At a gateway, keep authentication, routing, and coarse quotas separate from business authorization and invariants. The <Link prefetch={false} href="/system-design/problems/110-api-gateway-kong" className="content-internal-link">API Gateway</Link> design covers that enforcement boundary. <Link prefetch={false} href="/system-design/technologies/gateway-and-load-balancing" className="content-internal-link">Gateway and Load Balancing</Link> explains connection and overload responsibilities.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Model operations and outcomes, not just nouns",
      icon: "🧾",
      content: (
        <div className="stack-md">
          <p>Start with resource ownership and identifiers, then expose the few operations that implement the required flows. A checkout needs create, read, and perhaps cancel. It does not need arbitrary field updates. For state transitions, an action such as <code>POST /reservations/{"{id}"}/cancel</code> can express preconditions more clearly than a generic PATCH.</p>
          <p>Use resource versions for optimistic concurrency: return an ETag or version and accept <code>If-Match</code>. A stale writer receives 409 (or 412 with HTTP preconditions), reads current state, and decides whether its intent still applies. Blind last-write-wins is a semantic choice, not a neutral default.</p>
          <CodeBlock language="json" code={`{
  "error": {
    "code": "INSUFFICIENT_FUNDS",
    "message": "Available balance is below the requested amount.",
    "request_id": "req_8f3a2b",
    "retryable": false,
    "details": [{ "field": "amount", "issue": "exceeds_available_balance" }]
  }
}`} />
          <p>A machine-readable code is stable. Prose is for people and can change. Include a correlation ID, but never a stack trace, secret, or sensitive account detail. Do not rely on <code>retryable</code> alone: a retry also needs an idempotency contract and a deadline.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Make timeout recovery deterministic",
      icon: "🔑",
      content: (
        <div className="stack-md">
          <p>For a non-idempotent create or charge, the client generates one key per logical operation and persists it across retries. The server scopes it to tenant and operation, stores a request fingerprint, atomically claims first use, and returns the stored outcome to duplicates. Reusing the key with a different body is a contract violation, commonly reported as 409 or 422. Choose one and document it.</p>
          <FlowList items={[
            { title: "First attempt claims the operation.", children: "A unique constraint or equivalent atomic claim prevents two concurrent handlers from executing the same command." },
            { title: "The effect and result become recoverable.", children: "Commit deduplication with the authoritative business write where possible, and pass the same key to the downstream processor." },
            { title: "A duplicate reads the outcome.", children: "Return the original response when complete. While still running, wait briefly, return 409, or expose an operation resource. Never start a second charge." },
            { title: "An unknown result is reconciled.", children: "A processor timeout is not a declined payment. Keep the key and query or receive settlement before permitting a new attempt." },
          ]} />
          <p>A 24-hour key lifetime may cover a product&apos;s normal retry window, but a broker replay or delayed settlement can outlive it. Retention must match the longest replay and audit requirement. Redis alone is not a durable payment ledger. See <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> and <Link prefetch={false} href="/system-design/playbooks/safe-commands-and-exclusive-state" className="content-internal-link">Safe Commands and Exclusive State</Link>.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Give errors a recovery instruction",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Outcome", "Contract meaning", "Caller behavior"]} rows={errorRows} />
          <p>401 asks &ldquo;who are you?&rdquo;, while 403 says the authenticated identity cannot perform this action. A 402 can represent a payment-specific business outcome, but it is not a universal billing protocol. Do not turn every domain failure into 500, and do not expose a different 404/403 response if that leaks the existence of a private resource.</p>
          <p>Time on the wire makes 500, 502, and 504 ambiguous: the mutation may already have happened. The safe recovery is status lookup or replay with the same operation key, not a new request with a new key. Propagate deadlines and cancellation so an abandoned request does not keep consuming downstream capacity.</p>
          <p>Rate responses should identify the applicable budget and reset/retry hint. Separate contractual per-key quotas from per-IP abuse controls. Put retries at a layer that understands the operation. Retrying at client, gateway, service, and driver multiplies load. <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Retries, Circuit Breakers, and Bulkheads</Link> covers that amplification.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Make collections stable and bounded",
      icon: "📄",
      content: (
        <div className="stack-md">
          <p>Offset pagination is reasonable for small admin lists that need arbitrary page jumps. It degrades on deep scans because the database finds and discards preceding rows, and inserts or deletes can shift items between pages. A changing feed paginated by offset can show duplicates and omissions.</p>
          <CodeBlock language="http" code={`GET /orders?limit=50&after=eyJjcmVhdGVkX2F0IjoiMjAyNi0xMi0zMFQwNDowMDowMFoiLCJpZCI6Im9yZF84MiJ9

# Server applies a deterministic keyset predicate:
WHERE (created_at, id) < (:created_at, :id)
ORDER BY created_at DESC, id DESC
LIMIT 51`} />
          <p>The extra row determines <code>has_more</code>. Include both sort value and unique tie-breaker in an opaque, signed or otherwise tamper-resistant cursor when the cursor grants query scope. Index the same ordering. Cursors need not be encrypted unless they contain sensitive information, but clients must treat them as opaque.</p>
          <p>Specify filter consistency, maximum page size, cursor expiry, and whether results are a snapshot or a moving live view. A keyset cursor prevents offset drift. It does not freeze the entire result set. For exports that cannot complete interactively, create an asynchronous export rather than allowing an unbounded page.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Long work and webhooks need their own state machines",
      icon: "📬",
      content: (
        <div className="stack-md">
          <p>When processing exceeds the interactive latency budget, persist the job and return 202 with an operation URL. <code>POST /exports</code> returns <code>Location: /operations/op_123</code>. Reads expose <code>queued</code>, <code>running</code>, <code>succeeded</code>, <code>failed</code>, progress where meaningful, and a terminal result or actionable error. Job creation itself needs an idempotency key.</p>
          <p>Do not hold a gateway connection for a multi-minute transcode. Poll with an advertised interval or use signed callbacks. Persist the job before acknowledging it, define worker retry and cancellation rules, and retain terminal status long enough for clients to recover. <Link prefetch={false} href="/system-design/playbooks/durable-work-and-scheduling" className="content-internal-link">Durable Work and Scheduling</Link> develops this lifecycle.</p>
          <ul className="list-disc pl-4 space-y-1">
            <li><strong>Webhook delivery:</strong> store an event ID and outbound attempt state. Retry with backoff and jitter. Delivery is normally at least once, so receivers deduplicate.</li>
            <li><strong>Authentication:</strong> sign the exact raw body with HMAC and include a timestamp or delivery ID. Receivers verify before parsing and enforce a replay window. Rotate secrets without an outage.</li>
            <li><strong>Recovery:</strong> provide a replay mechanism or retained event listing. Ordering is usually scoped to an aggregate or partition, not a global promise across independent retries.</li>
            <li><strong>Batch writes:</strong> cap items and return per-item outcomes. A 200 with a result array is often simpler than 207 Multi-Status. Do not claim the entire batch was atomic when rows can succeed independently.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Choose the surface that fits the caller",
      icon: "🔌",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Surface", "Good fit", "Contract risks to control"]} rows={transportRows} />
          <p>GraphQL moves selection to the client but not cost control to the database. Enforce depth and complexity budgets, paginate list fields, batch resolver lookups to avoid N+1 queries, and decide how partial errors interact with non-null fields. A flexible query language is not permission to expose unrestricted joins.</p>
          <p>For service-to-service calls, attach authentication scopes with least privilege, deadlines, request IDs, and idempotency metadata. Distinguish transport status from domain outcome. For server-push updates, specify reconnect, replay cursor, and authorization refresh. <Link prefetch={false} href="/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling" className="content-internal-link">Real-Time Delivery</Link> handles that protocol choice.</p>
        </div>
      ),
    },
    {
      type: "section-8",
      title: "8. Evolve without synchronized client releases",
      icon: "🌱",
      content: (
        <div className="stack-md">
          <p>Prefer additive evolution: add optional response fields and new endpoints, accept unknown fields where appropriate, and keep old request behavior intact. Removing a field, tightening validation on existing traffic, changing a default, or changing meaning can all break clients even if the URL stays <code>/v1</code>.</p>
          <p>When a break is unavoidable, run old and new behavior during a measured migration. Mark deprecation and sunset dates, observe old-client usage, and publish examples and tests. A 90-day window may fit some partners but is not a standard. Mobile versions and enterprise integrations can require much longer.</p>
          <p>Generate contract tests from OpenAPI, Protobuf, or GraphQL schemas and run compatibility checks in CI. Documentation that is not tested drifts. The <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link> applies retry-safe commands and settlement callbacks. <Link prefetch={false} href="/system-design/core-concepts/36-data-serialization-and-schema-evolution" className="content-internal-link">Serialization and Schema Evolution</Link> covers the bytes and compatibility rules beneath these APIs.</p>
        </div>
      ),
    },
  ],
};
