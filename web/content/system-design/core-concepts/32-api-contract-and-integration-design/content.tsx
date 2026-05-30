import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3 } from "./ascii";

export const title = "API Contract & Integration Design";
export const summary =
  "Stable service boundaries need versioned contracts, predictable error models, idempotent mutations, and deliberate sync-vs-async integration—so teams can ship independently without silent breakage.";

const tableContractTypes = [
  {
    style: "REST + OpenAPI",
    mechanic: "Resource-oriented HTTP with JSON schemas published as versioned specs.",
    role: "Broad compatibility, easy debugging; watch for over-fetching and ambiguous status codes.",
  },
  {
    style: "gRPC + Protobuf",
    mechanic: "Strongly typed RPC with binary payloads and backward-compatible field numbers.",
    role: "Low-latency internal mesh; requires codegen and load-balancer awareness (HTTP/2).",
  },
  {
    style: "Events (AsyncAPI / Avro)",
    mechanic: "Immutable facts on a bus with schema registry and consumer-driven contracts.",
    role: "Loose coupling and replay; harder to trace and debug than sync calls.",
  },
];

const tableVersioning = [
  {
    strategy: "Additive schema changes",
    when: "New optional fields, new endpoints",
    risk: "Low if clients ignore unknown fields",
  },
  {
    strategy: "Parallel major versions (/v1, /v2)",
    when: "Semantic behavior change",
    risk: "Ops overhead maintaining two stacks",
  },
  {
    strategy: "Expand–contract (dual write/read)",
    when: "Migrating field semantics or storage",
    risk: "Temporary complexity; must metric old version traffic",
  },
];

const tableUsage = [
  {
    system: "Checkout orchestration",
    integration: "Sync order API + async payment events",
    rationale:
      "User needs immediate order ID (sync); payment settlement and inventory react to events with retries.",
  },
  {
    system: "Partner webhook delivery",
    integration: "Signed callbacks + idempotent receiver",
    rationale:
      "Partners retry aggressively; your handler must dedupe by event_id and return stable 2xx.",
  },
  {
    system: "Mobile app + BFF",
    integration: "Versioned REST + feature flags",
    rationale:
      "Old app versions linger for months; additive JSON fields and explicit min-client-version headers avoid forced upgrades.",
  },
];

const tableTradeoffs = [
  {
    benefit:
      "**Independent team velocity** (consumers compile against explicit contracts, not tribal knowledge)",
    cost: "**Contract governance overhead** (reviews, compatibility tests, deprecation windows)",
  },
  {
    benefit:
      "**Idempotent mutations** (safe retries from gateways, mobile clients, and message consumers)",
    cost: "**Storage + TTL management** for idempotency keys and dedupe tables",
  },
  {
    benefit:
      "**Async decoupling** (spikes absorbed by queues; consumers scale independently)",
    cost: "**Distributed debugging** (need correlation IDs across bus and HTTP boundaries)",
  },
];

const errorEnvelope = `// Standard error shape (all public REST APIs)
{
  "error": {
    "code": "INSUFFICIENT_INVENTORY",
    "message": "Only 2 units available for SKU-9912",
    "request_id": "req_8f2c1a",
    "details": [{ "field": "quantity", "issue": "max_available", "value": 2 }]
  }
}

// HTTP mapping discipline
// 400 = client mistake (validation)
// 401/403 = authz
// 404 = missing resource (not "hide existence" for security-sensitive IDs)
// 409 = conflict / duplicate idempotency replay with different body
// 429 = rate limit + Retry-After
// 5xx = server fault (retryable with backoff)`;

const idempotencyExample = `POST /v1/transfers
Idempotency-Key: 7b3e9f2a-4c1d-4e8a-9f0a-2d8c1e5a6b7f
Content-Type: application/json

{ "from_account": "A1", "to_account": "B9", "amount_cents": 2500 }

// Server logic (pseudocode)
if store.exists(key):
    return store.get_response(key)  // same status + body as first success
result = ledger.transfer(...)
store.save(key, snapshot=result, ttl=24h)
return result`;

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
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">
                API contract design is the set of rules, schemas, and lifecycle practices that define how
                services expose capabilities and integrate—across HTTP, RPC, and event streams.
              </p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">
                Prevent integration drift: breaking changes, ambiguous errors, unsafe retries, and “works on my
                machine” coupling between teams.
              </p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">
                Public product APIs, internal microservice meshes, partner integrations, and event-driven
                pipelines.
              </p>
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
          <p className="text-sm text-muted mb-2">How should I think about contracts in system design?</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📜 Contract is the product</p>
              <p className="text-xs mt-1">
                The OpenAPI/Proto file is what other teams ship against—not your internal class names. Version
                and document it like a release artifact.
              </p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔁 Retries need semantics</p>
              <p className="text-xs mt-1">
                Only idempotent operations can be blindly retried. Mutations require idempotency keys or natural
                keys (dedupe by business ID).
              </p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🧭 Sync for queries, async for facts</p>
              <p className="text-xs mt-1">
                Read current state synchronously when the user waits; broadcast state changes asynchronously when
                latency and decoupling matter more than immediacy.
              </p>
            </div>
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
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">
                Multiple clients (web, mobile, partners) or services evolve on different release trains.
              </p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">
                Silent JSON breakage, double-charge on retries, unbounded coupling, and undebuggable event chains.
              </p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">
                Safe evolution, clear SLAs per endpoint, and operability (SLOs per dependency).
              </p>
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
          <p className="text-sm">Layered contracts from edge to async consumers:</p>
          <AsciiDiagram diagram={diagram1} />
          <p className="text-sm text-muted">Version sunset path:</p>
          <AsciiDiagram diagram={diagram2} />
          <p className="text-sm text-muted">Idempotent mutation path:</p>
          <AsciiDiagram diagram={diagram3} />
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Contract style", "Mechanic", "Best fit"]} rows={tableContractTypes} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-4">
            <li><strong>Versioning strategies</strong>:</li>
          </ul>
          <ContentTable headers={["Strategy", "When to use", "Risk"]} rows={tableVersioning} />
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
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
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">💸 Double-Apply on Retry</span>
            <p className="text-xs text-muted mt-1 mb-2">
              <strong>Problem:</strong> Client retries POST after timeout; server already committed payment—user
              charged twice.
            </p>
            <p className="text-xs">
              <strong>Mitigation:</strong> Require idempotency keys; store response snapshot; return 409 if same
              key arrives with different body hash.
            </p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🧩 Schema Drift on Events</span>
            <p className="text-xs text-muted mt-1 mb-2">
              <strong>Problem:</strong> Producer adds required field; old consumers deserialize fail and stall
              partition processing.
            </p>
            <p className="text-xs">
              <strong>Mitigation:</strong> Schema registry with compatibility checks; only additive Avro/Proto
              changes in hot paths.
            </p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🌊 Thundering Herd on Version Cutover</span>
            <p className="text-xs text-muted mt-1 mb-2">
              <strong>Problem:</strong> Forced client upgrade on deadline spikes traffic to new cluster without
              warm caches.
            </p>
            <p className="text-xs">
              <strong>Mitigation:</strong> Gradual rollout, dual-run period, and cache pre-warm jobs before
              deprecating v1.
            </p>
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
          <ContentTable headers={["System", "Integration pattern", "Rationale"]} rows={tableUsage} />
        </div>
      ),
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Invest in formal contracts when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>More than one independent consumer team integrates with your API.</li>
              <li>Mobile or partner clients cannot ship synchronously with your backend.</li>
              <li>Financial or inventory mutations require provably safe retries.</li>
            </ul>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent block mb-2">⏭️ Keep contracts lightweight when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>Single deployable monolith with one client—internal modules suffice.</li>
              <li>Prototype phase where schema churn is intentional (still document error codes early).</li>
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
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Network Protocols (HTTP, gRPC, WebSocket, DNS)</strong>: Transport choices under the contract.</li>
            <li><strong>Message Queues Fundamentals</strong>: Async leg of integration design.</li>
            <li><strong>Distributed Transactions: 2PC vs Saga</strong>: Cross-service consistency beyond a single API call.</li>
            <li><strong>Microservices Patterns (Strangler, Saga, Outbox)</strong>: Reliable event publication after writes.</li>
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
          <h3>Standard Error Envelope</h3>
          <p className="text-sm">
            Interviewers notice when every service invents its own error JSON. A shared envelope simplifies
            client SDKs and observability (index <code>error.code</code> in logs).
          </p>
          <CodeBlock language="json" code={errorEnvelope} />
          <h3>Idempotency Key Flow</h3>
          <CodeBlock language="http" code={idempotencyExample} />
        </div>
      ),
    },
  ],
};
