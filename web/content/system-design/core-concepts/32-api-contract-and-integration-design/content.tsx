import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "API Contract & Integration Design";
export const summary = "How to shape the surface between services and clients — structured errors, idempotent mutations, pagination contracts, webhooks, long-running job APIs, auth scopes, and versioning policy — independent of whether you choose REST, GraphQL, or gRPC on the wire.";

const tableErrorCodes = [
  {
    status: "400 Bad Request",
    when: "Client sent malformed JSON or violated field constraints",
    clientAction: "Fix payload; do not retry blindly",
  },
  {
    status: "401 / 403",
    when: "Missing token vs authenticated but forbidden",
    clientAction: "Refresh credentials or request elevated scope",
  },
  {
    status: "409 Conflict",
    when: "Optimistic lock version mismatch or duplicate resource",
    clientAction: "Fetch latest state and merge or surface to user",
  },
  {
    status: "429 Too Many Requests",
    when: "Rate or quota limit exceeded",
    clientAction: "Honor Retry-After header; exponential backoff",
  },
  {
    status: "503 Service Unavailable",
    when: "Overload or dependency outage; may be transient",
    clientAction: "Retry with jitter; circuit-break after N failures",
  },
];

const tableContractTraits = [
  {
    trait: "Structured errors",
    detail: "Machine-readable codes plus human messages; never expose stack traces publicly.",
  },
  {
    trait: "Safe retries",
    detail: "Idempotency keys on POST; GET/PUT/DELETE documented as naturally idempotent where applicable.",
  },
  {
    trait: "Stable pagination",
    detail: "Cursor tokens over deep offset scans; document sort order guarantees.",
  },
  {
    trait: "Explicit auth scopes",
    detail: "Least-privilege tokens; separate read vs write vs admin capabilities.",
  },
  {
    trait: "Versioned evolution",
    detail: "Deprecation headers, sunset dates, parallel /v1 and /v2 routes during migration.",
  },
  {
    trait: "GraphQL contracts",
    detail: "Schema-first SDL with nullable vs non-null fields explicit; deprecate fields via @deprecated directive; cap query depth and complexity to prevent N+1 resolver storms.",
  },
];
const tableTradeoffs = [
  {
    benefit: "**Explicit contracts** — clients and services agree on error shapes, pagination tokens, and webhook signatures before code ships",
    cost: "**Documentation debt** — contracts drift unless OpenAPI/schema checks run in CI",
  },
  {
    benefit: "**Integration resilience** — idempotency keys and signed webhooks survive network retries without duplicate side effects",
    cost: "**Storage overhead** — idempotency records and webhook delivery logs consume Redis/DB capacity",
  },
];

const tableUsage = [
  {
    problem: "Payment checkout API",
    usage: "Idempotency-Key header, structured 402/409 errors, webhook on settlement",
  },
  {
    problem: "Partner B2B integration",
    usage: "OAuth2 client-credentials scopes, rate-limit response headers, versioned base path",
  },
  {
    problem: "Video transcoding job",
    usage: "202 Accepted + job_id, GET /jobs/{id} polling or callback URL on completion",
  },
  {
    problem: "Bulk user import",
    usage: "Batch POST with per-row error array; partial success without failing entire upload",
  },
];

export const content: ConceptContent = {
  slug: "32-api-contract-and-integration-design",
  title,
  summary,
  order: 32,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-3">Beyond picking HTTP vs gRPC, we define the contract: error shapes, pagination, idempotency, versioning, and webhook semantics. Integrators judge your API by predictability, not throughput alone.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">The set of conventions that define how callers interact with your system beyond transport choice — request/response shapes, failure semantics, auth boundaries, and evolution rules.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Make integrations predictable for humans and machines: clients know how to retry, paginate, authenticate, and handle partial failures without tribal knowledge.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Public REST/GraphQL products, B2B partner APIs, payment and booking flows, async job platforms, and webhook-driven event notifications.</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Mental Model",
      icon: "🧠",
      content: (
        <div className="stack-md">
          <p className="text-sm text-muted mb-2">We separate three layers in every API discussion:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📡 Transport</p>
              <p className="text-xs mt-1">HTTP/2, gRPC, WebSocket — how bytes move. Covered in Network Protocols.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📜 Contract</p>
              <p className="text-xs mt-1">Resources, fields, error codes, pagination tokens, idempotency rules — what callers may depend on.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔌 Integration</p>
              <p className="text-xs mt-1">Webhooks, batch imports, OAuth scopes, SLA headers — how external systems stay in sync over time.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Name idempotency keys for POST retries, cursor-based pagination for large lists, and structured error codes (not just 500). Versioning strategy (URL vs header) comes up — pick one and explain migration.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Why It Matters in HLD",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">API contracts define how services integrate — versioning, errors, idempotency, and pagination shape reliability. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Multiple clients (web, mobile, partners) consume the same backend, or money-moving operations require exactly-once business semantics.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Ambiguous 500 errors, duplicate charges on retry, and breaking mobile apps silently when response fields disappear.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Operability — on-call engineers and partner developers can debug from logs and documented error codes alone.</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Architecture & Data Flow",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p className="text-sm">Walk API design as interview steps. <strong>Step 1 — Resource model:</strong> nouns, IDs, and ownership boundaries. <strong>Step 2 — Endpoints:</strong> key CRUD + action routes with HTTP verbs. <strong>Step 3 — Errors:</strong> structured envelope with code, message, retryable flag. <strong>Step 4 — Idempotency:</strong> Idempotency-Key header on POST/payment. <strong>Step 5 — Pagination:</strong> cursor-based for deep lists; state why not offset.</p>
          <AsciiDiagram diagram={diagram1} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Propose cursor pagination for infinite feeds — offset pagination at page 10,000 is a classic senior signal. Mention idempotency keys on any money-moving POST.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">REST vs GraphQL vs RPC, sync vs webhook, version strategy — we compare contract choices:</p>
          <ContentTable headers={["Contract Trait", "What to Specify"]} rows={tableContractTraits} />
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Strict contracts improve integration but slow iteration — we state both:</p>
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Breaking changes, N+1 GraphQL, missing idempotency on payments — we name pitfalls:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🔁 Retry Storms Without Idempotency</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A mobile client retries a failed payment POST three times. Without an idempotency key, the gateway creates three charges.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Require Idempotency-Key on mutating endpoints; store key → response mapping in Redis with 24-hour TTL; return cached response on duplicate key.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">📬 Webhook Delivery Gaps</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Partner endpoint is down for 10 minutes; order-shipped events are lost with fire-and-forget POST.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Persist outbound events in a queue; exponential backoff retries; expose GET /events for manual replay; sign payloads with HMAC so partners verify authenticity.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">📄 Offset Pagination Cliff</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Admin dashboard requests page 5000 with offset=100000; database scans and discards 100k rows per request.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Cursor pagination keyed on indexed columns; document that arbitrary page jumps are unsupported for large datasets.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-8",
      title: "8. Common HLD Usage",
      icon: "💼",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Public developer platforms, webhook integrations, and mobile clients drive API design depth:</p>
          <ContentTable headers={["Problem", "Usage"]} rows={tableUsage} />
        </div>
      ),
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Deep-dive API contracts when the interviewer focuses on integration, not just storage:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Design contract details when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li><strong>Money or inventory</strong> moves — idempotency and conflict codes are non-negotiable.</li>
              <li><strong>Third parties integrate</strong> — publish OpenAPI, webhook schemas, and sandbox environments.</li>
              <li><strong>Jobs exceed 2 seconds</strong> — return 202 + job resource instead of blocking HTTP connection.</li>
              <li><strong>Lists exceed 10k rows</strong> — cursor pagination and optional export-to-file async endpoints.</li>
              <li><strong>Breaking changes ship</strong> — version bump, deprecation header, minimum 90-day sunset for public APIs.</li>
            </ul>
          </div>
        </div>
      ),
    },
    {
      type: "section-10",
      title: "10. Related Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">API design complements network protocols (#03), proxy gateways (#15), and idempotency (#34):</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>#03 Network Protocols</strong> — transport beneath the contract layer.</li>
            <li><strong>#25 Circuit Breaker, Retries &amp; Bulkheads</strong> — client retry policy aligned with error semantics.</li>
            <li><strong>#31 System Design Interview Patterns</strong> — API surface time budget in 45-min sessions.</li>
            <li><strong>#24 Payment Gateway</strong> (problem) — idempotency keys and webhook settlement.</li>
            <li><strong>#110 API Gateway</strong> (problem) — gateway-enforced contracts and rate limits.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Structured Error Envelopes</h3>
          <p className="text-sm">Avoid returning plain text or generic <code>{`{"error": "something went wrong"}`}</code>. Production APIs expose a stable machine code, a safe human message, optional field-level validation details, and a correlation ID for support:</p>
          <CodeBlock language="json" code={`{
  "error": {
    "code": "INSUFFICIENT_FUNDS",
    "message": "Account balance too low for this transfer.",
    "request_id": "req_8f3a2b",
    "details": [{ "field": "amount", "issue": "exceeds_available_balance" }]
  }
}`} />
          <p className="text-sm">Map HTTP status to retry semantics explicitly in docs — 4xx generally non-retryable except 429; 5xx and 503 retryable with backoff. Interviewers notice when you distinguish <strong>401</strong> (who are you?) from <strong>403</strong> (I know you, but you cannot do this).</p>

          <h3>Long-Running Operations: 202 Accepted Pattern</h3>
          <p className="text-sm">When work exceeds HTTP timeout budgets (video transcode, report generation), accept the request synchronously and process asynchronously:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li><strong>POST /exports</strong> → <strong>202 Accepted</strong> with <code>Location: /jobs/abc123</code> and body <code>{`{"status":"queued"}`}</code>.</li>
            <li>Client polls <strong>GET /jobs/abc123</strong> until status is <code>completed</code> or <code>failed</code>.</li>
            <li>Alternatively, client supplies <code>callback_url</code>; server POSTs signed webhook on terminal state.</li>
          </ol>
          <p className="text-sm">Never hold a TCP connection open for minutes — load balancers and mobile networks will kill it.</p>

          <h3>Batch APIs with Partial Success</h3>
          <p className="text-sm">Importing 500 users in one request should not fail entirely because row 237 has an invalid email. Return <strong>207 Multi-Status</strong> or 200 with a per-item result array:</p>
          <CodeBlock language="json" code={`{
  "succeeded": 498,
  "failed": 2,
  "results": [
    { "index": 236, "status": "ok", "id": "usr_991" },
    { "index": 237, "status": "error", "code": "INVALID_EMAIL" }
  ]
}`} />
          <p className="text-sm">Cap batch size server-side (e.g., max 100 items) and document throughput limits so clients chunk large imports themselves.</p>

          <h3>Webhook Security &amp; Delivery Guarantees</h3>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>HMAC signature</strong>: Include <code>X-Signature: sha256=...</code> over raw body; partners verify with shared secret.</li>
            <li><strong>Idempotent delivery</strong>: Each event carries unique <code>event_id</code>; receivers dedupe in a 72-hour window.</li>
            <li><strong>At-least-once delivery</strong>: Retry with backoff; document that partners must handle duplicates.</li>
            <li><strong>Replay endpoint</strong>: GET /webhooks/events?since=timestamp for partners to backfill after outage.</li>
          </ul>

          <h3>Rate Limit Transparency</h3>
          <p className="text-sm">When returning 429, include headers so clients self-throttle without guessing:</p>
          <CodeBlock language="text" code={`X-RateLimit-Limit: 1000
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1717084800
Retry-After: 42`} />
          <p className="text-sm">Differentiate per-API-key quotas from per-IP throttling — B2B partners expect contractual limits, not surprise blocks.</p>

          <h3>HTTP Status Quick Reference</h3>
          <ContentTable headers={["Status", "When", "Client Action"]} rows={tableErrorCodes} />
        </div>
      ),
    },
  ],
};
