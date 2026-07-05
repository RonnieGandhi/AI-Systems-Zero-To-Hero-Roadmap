import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Circuit Breakers, Retries, & Bulkheads";
export const summary = "Circuit breakers fail fast when dependencies are unhealthy; retries with backoff handle transient errors; bulkheads isolate resource pools so one slow dependency cannot exhaust the whole service.";

const tableBreakerStates = [
  {
    "state": "CLOSED (Normal Ops)",
    "mechanic": "Requests pass through to downstream services; tracks successful/failed query ratios.",
    "trigger": "Fails &gt; threshold (e.g. 50% failures over 10s window) triggers transition to OPEN."
  },
  {
    "state": "OPEN (Fail-Fast)",
    "mechanic": "Rejects incoming client calls immediately with short-circuit errors.",
    "trigger": "Timeout expires (e.g. 30 seconds wait) triggers transition to HALF-OPEN."
  },
  {
    "state": "HALF-OPEN (Probe)",
    "mechanic": "Allows a limited number of test requests to check downstream recovery health.",
    "trigger": "All probes succeed -&gt; CLOSED; any probe fails -&gt; OPEN."
  }
];

const tableUsage = [
  {
    "system": "Netflix Streaming API Gateway",
    "pattern": "Bulkhead Threads + Circuit Breaker (Hystrix / Resilience4j)",
    "rationale": "Slow recommendation algorithms are isolated in a restricted 10-thread bulkhead pool, preventing them from consuming the gateway's core threads."
  },
  {
    "system": "Stripe Payment Clients",
    "pattern": "Idempotent Retries + Exponential Backoff",
    "rationale": "Downstream timeouts trigger retries using randomized jitter delays and unique idempotency keys, avoiding duplicate charges."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Blast Radius Isolation** (bulkheads prevent localized downstream dependency failures from starving the primary app resources)",
    "cost": "**Operational Integration Overhead** (requires configuring timeouts, failure metrics, thread pools, and fallbacks)"
  },
  {
    "benefit": "**Fail-Fast Performance** (circuit breakers reject calls to downed services immediately, saving network threads)",
    "cost": "**Temporary Data Staleness** (fallback states route users to degraded/cached states temporarily)"
  }
];

export const content: ConceptContent = {
  slug: "25-circuit-breaker-retries-and-bulkheads",
  title,
  summary,
  order: 25,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-3">In a microservices diagram, things will fail — your job is to keep one slow dependency from taking down the whole request path. We stack timeouts, retries, circuit breakers, and bulkheads.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Fault-tolerance patterns (Circuit Breaker, Exponential Backoff Retries, and Bulkheads resource isolation) designed to stop cascading microservice failures.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Prevent single-component performance degradations from starving resources, ensuring overall system liveness.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Microservices internal RPC communications, public payment integrations, and API gateways edge protection.</p>
            </div>
          </div>
        </div>
      )
    },
    {
      type: "section-2",
      title: "2. Core Mental Model",
      icon: "🧠",
      content: (
        <div className="stack-md">
          <p className="text-sm text-muted mb-2">These three patterns stack: <strong>timeouts</strong> bound wait, <strong>retries</strong> handle transients, <strong>breakers</strong> stop calling dead dependencies, and <strong>bulkheads</strong> cap how much any one dependency can starve the pool. Problem <strong>#85 Circuit Breaker</strong> is the dedicated HLD; concept <strong>#32 API Contract</strong> covers idempotency keys that make retries safe.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔌 Short-Circuit Open</p>
              <p className="text-xs mt-1">Do not beat a dead horse. If downstream is failing, trip the breaker OPEN to reject requests immediately, allowing the service time to recover.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🚢 Bulkhead Compartments</p>
              <p className="text-xs mt-1">Inspired by ship hulls. Divide application threads or database connections into isolated pools so a slow payment component cannot freeze order flows.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🎲 Backoff with Jitter</p>
              <p className="text-xs mt-1">When retrying, double wait times (`2^attempt * base`) and inject random noise (jitter) to prevent all retrying nodes from hammering the DB together.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Retries without jitter create retry storms — always mention exponential backoff with jitter. Circuit breaker states (closed/open/half-open) are worth sketching. Pair retries with idempotency keys so duplicate attempts are safe.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-3",
      title: "3. Why It Matters in HLD",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Resilience patterns prevent cascading failures — circuit breakers, retries with jitter, and bulkheads isolate blast radius. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Building complex microservices graphs where a slow node in service D can trigger resource starvation cascades upward to A.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Thread pool exhaustion lockups, cascading microservices downtime, thundering herd database storms, and transaction failures.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Cluster fault tolerance limits, tail latency distributions (p99), system uptime SLAs, and network safety boundaries.</p>
            </div>
          </div>
        </div>
      )
    },
    {
      type: "section-4",
      title: "4. Architecture & Data Flow",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p className="text-sm">Walk the failure path as interview steps. <strong>Step 1 — Normal:</strong> client calls downstream with timeout. <strong>Step 2 — Failures accumulate:</strong> error rate crosses threshold. <strong>Step 3 — Open circuit:</strong> fail fast without calling sick dependency. <strong>Step 4 — Half-open:</strong> probe with limited traffic after cooldown. <strong>Step 5 — Bulkhead:</strong> separate thread pools so one slow dependency cannot exhaust all workers.</p>
          <AsciiDiagram diagram={diagram1} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say "retries with exponential backoff and jitter" — not just "we'll retry." Jitter prevents synchronized retry storms that take down the recovering service.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Closed/open/half-open states, exponential backoff, and pool isolation — we compare:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Circuit breaker states</strong> — how the gate opens, probes, and closes:</li>
          </ul>
          <ContentTable headers={["State Phase", "Operational Mechanic", "State Transition Trigger"]} rows={tableBreakerStates} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Bulkhead thread pools</strong> — assign each downstream dependency its own bounded executor (e.g., 10 threads for recommendations, 50 for payments). When the rec pool fills, new rec calls reject immediately instead of queuing on the shared gateway pool. Same pattern applies to DB connection pools per schema.</li>
            <li><strong>Hedged requests (optional)</strong> — for tail-latency-sensitive reads, fire a duplicate request to a second replica after a delay (e.g., p95 + 10ms); take whichever responds first. Costs 2× load on the happy path — use sparingly for critical read paths only, not writes.</li>
          </ul>
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Fast failure and isolation trade retry storms and resource overhead — we state both:</p>
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
        </div>
      )
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Retry amplification, circuit flapping, and bulkhead mis-sizing — we name mitigations:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🌩️ The Thundering Herd Retry Storm</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> When a database suffers a brief CPU spike, 100 client hosts time out simultaneously. If all 100 hosts retry immediately at exactly 1-second intervals, the database is hit with mounting waves of requests, preventing recovery.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Use exponential backoff with full jitter on all client retries so recovery attempts spread out instead of arriving in synchronized waves.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">☠️ The Double-Charge Non-Idempotent Retry</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A client calls `chargeCard()`. The server processes the card, but a network disconnect drops the HTTP response packet. The client times out and retries. Without deduplication, the server charges the card twice.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Require a unique <strong>idempotency key</strong> on every mutating retry; dedupe against a short-TTL cache before executing the operation again.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-8",
      title: "8. Common HLD Usage",
      icon: "💼",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Payment gateways, third-party APIs, and microservice meshes use these patterns:</p>
          <ContentTable headers={["Production System", "Resilience Pattern Selected", "Architectural Rationale"]} rows={tableUsage} />
        </div>
      )
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Add circuit breakers when external dependencies can slow or fail independently:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Resilience Patterns When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing multi-tier microservices systems where downstream downtime must not affect upstream services.</li>
              <li>You integrate with external third-party payment gateways, mailing pipelines, or authentication services.</li>
              <li>You must scale API client connections that tolerate occasional network disconnects.</li>
            </ul>
          </div>
        </div>
      )
    },
    {
      type: "section-10",
      title: "10. Related Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Resilience patterns connect to load balancing, observability tracing, and saga compensations:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>#17 Message Queues Fundamentals</strong> — queue buffers absorb retry volume.</li>
            <li><strong>#29 Observability &amp; Distributed Tracing</strong> — measure breaker trips and retry counts.</li>
            <li><strong>#32 API Contract &amp; Integration Design</strong> — idempotency keys and 503/429 retry semantics.</li>
            <li><strong>#85 Circuit Breaker</strong> (problem) — full resilience HLD with Hystrix/Resilience4j patterns.</li>
            <li><strong>#24 Payment Gateway</strong> (problem) — idempotent retries on charge endpoints.</li>
          </ul>
        </div>
      )
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>The Cascading Timeout Avalanche: Timeout Budgets</h3>
          <p className="text-sm">In deep call chains (Client → Ingress → A → B → C), identical static timeouts on every hop waste work: the client may cancel while downstream services keep processing.</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Service C becomes extremely slow, taking 8 seconds per query.</li>
            <li>A client calls Ingress. Because the path (Ingress-&gt;A-&gt;B-&gt;C) accumulates latency, the Client's 10-second gateway timeout is exceeded, and the user cancels.</li>
            <li>Because downstream microservices are unaware of the cancellation, they continue processing slow transactions in the background, wasting CPU and thread pools on dead requests.</li>
          </ol>
          <p className="text-sm font-semibold mb-2">Solution: distributed timeout budgets</p>
          <p className="text-xs text-muted mb-2">API Gateway sets an initial request deadline timestamp header (e.g. `X-Request-Deadline: current_time + 5s`).</p>
          <p className="text-xs">As the RPC chain progresses, each downstream node inspects the deadline, calculates the *remaining* time budget, and automatically terminates processing instantly if the deadline is exceeded. This completely prevents zombie transactions from wasting system resources.</p>
        </div>
      )
    }
  ]
};
