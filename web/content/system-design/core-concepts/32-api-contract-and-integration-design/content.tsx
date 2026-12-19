import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "API Contract & Integration Design";
export const summary = "How to shape the surface between services and clients through structured errors, idempotent mutations, pagination contracts, webhooks, long-running job APIs, auth scopes, and versioning policy, independent of whether you choose REST, GraphQL, or gRPC on the wire.";

const tableErrorCodes = [
  {
    status: "400 Bad Request",
    when: "Client sent malformed JSON or violated field constraints",
    clientAction: "Fix the payload and do not retry blindly",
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
    clientAction: "Honor the Retry-After header with exponential backoff",
  },
  {
    status: "503 Service Unavailable",
    when: "Overload or dependency outage that may be transient",
    clientAction: "Retry with jitter and circuit-break after N failures",
  },
];

const tableContractTraits = [
  {
    trait: "Structured errors",
    detail: "Machine-readable codes plus human messages, and never expose stack traces publicly.",
  },
  {
    trait: "Safe retries",
    detail: "Idempotency keys on POST, with GET, PUT, and DELETE documented as naturally idempotent where applicable.",
  },
  {
    trait: "Stable pagination",
    detail: "Cursor tokens over deep offset scans, with documented sort order guarantees.",
  },
  {
    trait: "Explicit auth scopes",
    detail: "Least-privilege tokens that separate read, write, and admin capabilities.",
  },
  {
    trait: "Versioned evolution",
    detail: "Deprecation headers, sunset dates, parallel /v1 and /v2 routes during migration.",
  },
  {
    trait: "GraphQL contracts",
    detail: "Schema-first SDL that makes nullable against non-null fields explicit, deprecates fields via the @deprecated directive, caps query depth and complexity to bound the cost of a single request, and batches resolver lookups (for example with a DataLoader) to avoid N+1 query storms.",
  },
];
const tableTradeoffs = [
  {
    benefit: "**Explicit contracts** (clients and services agree on error shapes, pagination tokens, and webhook signatures before code ships)",
    cost: "**Documentation debt** (contracts drift unless OpenAPI and schema checks run in CI)",
  },
  {
    benefit: "**Integration resilience** (idempotency keys and signed webhooks survive network retries without duplicate side effects)",
    cost: "**Storage overhead** (idempotency records and webhook delivery logs consume Redis and DB capacity)",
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
    usage: "202 Accepted with a job_id, then GET /jobs/{id} polling or a callback URL on completion",
  },
  {
    problem: "Bulk user import",
    usage: "Batch POST with a per-row error array, allowing partial success without failing the entire upload",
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
              <p className="text-sm mt-1">The set of conventions that define how callers interact with your system beyond transport choice, covering request and response shapes, failure semantics, auth boundaries, and evolution rules.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Make integrations predictable for humans and machines, so clients know how to retry, paginate, authenticate, and handle partial failures without tribal knowledge.</p>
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
              <p className="text-xs mt-1">HTTP/2, gRPC, and WebSocket describe how bytes move, which is covered in <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols</Link>.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📜 Contract</p>
              <p className="text-xs mt-1">Resources, fields, error codes, pagination tokens, and idempotency rules are what callers may depend on.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔌 Integration</p>
              <p className="text-xs mt-1">Webhooks, batch imports, OAuth scopes, and SLA headers are how external systems stay in sync over time.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Name idempotency keys for POST retries, cursor-based pagination for large lists, and structured error codes rather than just 500. Versioning strategy, whether URL or header, comes up often, so pick one and explain the migration.</p>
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
          <p className="text-sm mb-2">API contracts define how services integrate, where versioning, errors, idempotency, and pagination shape reliability. Three lenses:</p>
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
              <p className="text-xs mt-1">Operability, so that on-call engineers and partner developers can debug from logs and documented error codes alone.</p>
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
          <p className="text-sm">Walk API design as interview steps. <strong>Step 1 (resource model):</strong> nouns, IDs, and ownership boundaries. <strong>Step 2 (endpoints):</strong> the key CRUD and action routes with their HTTP verbs. <strong>Step 3 (errors):</strong> a structured envelope with a code, message, and retryable flag. <strong>Step 4 (idempotency):</strong> an Idempotency-Key header on POST and payment routes. <strong>Step 5 (pagination):</strong> cursor-based for deep lists, and state why not offset.</p>
          <AsciiDiagram diagram={diagram1} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Propose cursor pagination for infinite feeds, because avoiding offset pagination at page 10,000 is a classic senior signal. Mention idempotency keys on any money-moving POST.</p>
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
          <p className="text-sm mb-2">REST against GraphQL against RPC, sync against webhook, and the version strategy are the contract choices we compare:</p>
          <ContentTable headers={["Contract Trait", "What to Specify"]} rows={tableContractTraits} />
          <section>
            <h3>Common HTTP Error Responses</h3>
            <p>Use a small, consistent set of errors. Return a machine-readable code and a safe message, and tell the client whether retrying is useful.</p>
            <ul>
              <li><strong>400 Bad Request</strong>: The input is malformed or missing required fields. Fix the request instead of retrying it.</li>
              <li><strong>401 Unauthorized</strong>: Authentication is missing or invalid. Provide valid credentials.</li>
              <li><strong>403 Forbidden</strong>: The caller is authenticated but cannot access this resource.</li>
              <li><strong>404 Not Found</strong>: The requested resource does not exist.</li>
              <li><strong>409 Conflict</strong>: The write conflicts with current state, such as a duplicate request or an outdated version. Read the latest state before trying again.</li>
              <li><strong>422 Unprocessable Entity</strong>: The request has valid syntax but fails a business rule.</li>
              <li><strong>429 Too Many Requests</strong>: The client exceeded its rate limit. Honor the <code>Retry-After</code> header and back off.</li>
              <li><strong>500 Internal Server Error</strong>: The server failed unexpectedly. Retry only when the operation is idempotent.</li>
              <li><strong>503 Service Unavailable</strong>: A dependency is overloaded or unavailable. Retry with exponential backoff and jitter.</li>
            </ul>
            <p>Payment APIs may also return <strong>402 Payment Required</strong> for insufficient funds and <strong>502 Bad Gateway</strong> when the provider fails. Asynchronous APIs can return <strong>202 Accepted</strong> with a job URL for status checks. Real-time connections may require a fresh session after expiry, and search or provider timeouts can return <strong>504 Gateway Timeout</strong>.</p>
          </section>
          <section>
            <h3>HTTP Status Quick Reference</h3>
            <ContentTable headers={["Status", "When", "Client Action"]} rows={tableErrorCodes} />
          </section>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Strict contracts improve integration but slow iteration, so we state both:</p>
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
          <p className="text-sm mb-2">Breaking changes, N+1 GraphQL queries, and missing idempotency on payments are the usual pitfalls, so we name them:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🔁 Retry Storms Without Idempotency</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A mobile client retries a failed payment POST three times. Without an idempotency key, the gateway creates three charges.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Require an Idempotency-Key on mutating endpoints, store the key-to-response mapping in Redis with a 24-hour TTL, and return the cached response on a duplicate key.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">📬 Webhook Delivery Gaps</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A partner endpoint is down for 10 minutes, so order-shipped events are lost with a fire-and-forget POST.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Persist outbound events in a queue, retry with exponential backoff, expose GET /webhooks/events for manual replay, and sign payloads with HMAC so partners can verify authenticity.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">📄 Offset Pagination Cliff</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> An admin dashboard requests page 5000 with offset=100000, so the database scans and discards 100k rows per request.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Use cursor pagination keyed on indexed columns, and document that arbitrary page jumps are unsupported for large datasets.</p>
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
              <li><strong>Money or inventory moves</strong>, where idempotency and conflict codes are non-negotiable.</li>
              <li><strong>Third parties integrate</strong>, where you publish OpenAPI, webhook schemas, and sandbox environments.</li>
              <li><strong>Jobs exceed 2 seconds</strong>, where you return a 202 with a job resource instead of blocking the HTTP connection.</li>
              <li><strong>Lists exceed 10k rows</strong>, where you use cursor pagination and optional export-to-file async endpoints.</li>
              <li><strong>Breaking changes ship</strong>, where you bump the version, add a deprecation header, and give a long sunset window for public APIs (90 days or more is a common policy, not a standard).</li>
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
          <p className="text-sm">API design complements the transport, resilience, and idempotency layers around it. The transport beneath the contract layer is <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols</Link>, and the client retry policy that aligns with your error semantics comes from <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Circuit Breakers, Retries, and Bulkheads</Link>. The API-surface time budget in a 45-minute session is covered in <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">System Design Interview Patterns</Link>, and the exactly-once semantics behind idempotency keys live in <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link>. For full builds, the <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link> problem uses idempotency keys and webhook settlement, and the <Link prefetch={false} href="/system-design/problems/110-api-gateway-kong" className="content-internal-link">API Gateway</Link> problem covers gateway-enforced contracts and rate limits.</p>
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
          <p className="text-sm">Map HTTP status to retry semantics explicitly in the docs. The 4xx codes are generally non-retryable except for 429, while 5xx and 503 are retryable with backoff. Interviewers notice when you distinguish <strong>401</strong> (who are you?) from <strong>403</strong> (I know you, but you cannot do this).</p>

          <h3>Long-Running Operations: 202 Accepted Pattern</h3>
          <p className="text-sm">When work exceeds HTTP timeout budgets (video transcode, report generation), accept the request synchronously and process asynchronously:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li><strong>POST /exports</strong> returns <strong>202 Accepted</strong> with <code>Location: /jobs/abc123</code> and body <code>{`{"status":"queued"}`}</code>.</li>
            <li>Client polls <strong>GET /jobs/abc123</strong> until status is <code>completed</code> or <code>failed</code>.</li>
            <li>Alternatively, the client supplies a <code>callback_url</code>, and the server POSTs a signed webhook on the terminal state.</li>
          </ol>
          <p className="text-sm">Never hold a TCP connection open for minutes, because load balancers and mobile networks will kill it.</p>

          <h3>Batch APIs with Partial Success</h3>
          <p className="text-sm">Importing 500 users in one request should not fail entirely because row 237 has an invalid email. Return <strong>207 Multi-Status</strong> (defined by WebDAV in RFC 4918) or a plain 200 with a per-item result array. The <code>index</code> field below is zero-based, so index 236 is row 237:</p>
          <CodeBlock language="json" code={`{
  "succeeded": 498,
  "failed": 2,
  "results": [
    { "index": 235, "status": "ok", "id": "usr_991" },
    { "index": 236, "status": "error", "code": "INVALID_EMAIL" }
  ]
}`} />
          <p className="text-sm">Cap batch size server-side (e.g., max 1,000 items) and document throughput limits so clients chunk larger imports themselves.</p>

          <h3>Webhook Security &amp; Delivery Guarantees</h3>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>HMAC signature</strong>: Include <code>X-Signature: sha256=...</code> over the raw body so partners can verify it with the shared secret.</li>
            <li><strong>Idempotent delivery</strong>: Each event carries a unique <code>event_id</code>, and receivers dedupe within a 72-hour window.</li>
            <li><strong>At-least-once delivery</strong>: Retry with backoff, and document that partners must handle duplicates.</li>
            <li><strong>Replay endpoint</strong>: GET /webhooks/events?since=timestamp for partners to backfill after outage.</li>
          </ul>

          <h3>Rate Limit Transparency</h3>
          <p className="text-sm">When returning 429, include headers so clients self-throttle without guessing:</p>
          <CodeBlock language="text" code={`X-RateLimit-Limit: 1000
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1717084800
Retry-After: 42`} />
          <p className="text-sm">Differentiate per-API-key quotas from per-IP throttling, because B2B partners expect contractual limits rather than surprise blocks.</p>

        </div>
      ),
    },
  ],
};
