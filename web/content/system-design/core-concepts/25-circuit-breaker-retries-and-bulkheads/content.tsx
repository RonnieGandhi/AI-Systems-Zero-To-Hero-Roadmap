import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Circuit Breakers, Retries, & Bulkheads";
export const summary = "Distributed resilience patterns protect systems against downstream failures: Circuit Breakers stop failed operations; Retries handle transient glitches; Bulkheads isolate resource pools.";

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
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">What:</span>
              <p className="text-sm mt-1">Fault-tolerance patterns (Circuit Breaker, Exponential Backoff Retries, and Bulkheads resource isolation) designed to stop cascading microservice failures.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Preventing single-component performance degradations from starving resources, ensuring overall system liveness.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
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
          <p className="text-sm text-muted mb-2">How should I think about this inside system architectures?</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🔌 Short-Circuit Open</span>
              <p className="text-xs mt-1">Do not beat a dead horse. If downstream is failing, trip the breaker OPEN to reject requests immediately, allowing the service time to recover.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🚢 Bulkhead Compartments</span>
              <p className="text-xs mt-1">Inspired by ship hulls. Divide application threads or database connections into isolated pools so a slow payment component cannot freeze order flows.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🎲 Backoff with Jitter</span>
              <p className="text-xs mt-1">When retrying, double wait times (`2^attempt * base`) and inject random noise (jitter) to prevent all retrying nodes from hammering the DB together.</p>
            </div>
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
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <span className="text-xs font-bold text-accent-2 font-mono">Needed When:</span>
              <p className="text-xs mt-1">Building complex microservices graphs where a slow node in service D can trigger resource starvation cascades upward to A.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Thread pool exhaustion lockups, cascading microservices downtime, thundering herd database storms, and transaction failures.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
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
          <p className="text-sm">Circuit breakers track query failure ratios to short-circuit downed services, while Bulkheads isolate execution resource pools completely:</p>
          <AsciiDiagram diagram={diagram1} />
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Circuit Breaker State Machine Matrix</strong>: Coordinating dynamic gate transitions:</li>
          </ul>
          <ContentTable headers={["State Phase", "Operational Mechanic", "State Transition Trigger"]} rows={tableBreakerStates} />
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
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
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🌩️ The Thundering Herd Retry Storm</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> When a database suffers a brief CPU spike, 100 client hosts time out simultaneously. If all 100 hosts retry immediately at exactly 1-second intervals, the database is hit with mounting waves of requests, preventing recovery.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Enforce strict **Exponential Backoff with Full Random Jitter** inside all retry algorithms. Randomizing wait times spreads the request volume uniformly, allowing the database to recover.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">☠️ The Double-Charge Non-Idempotent Retry</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A client calls `chargeCard()`. The server processes the card, but a network disconnect drops the HTTP response packet. The client times out and retries. Without deduplication, the server charges the card twice.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Banish duplicate writes. Require a unique **Idempotency Key** header for all write-retry requests, checking keys against a central cache before processing updates.</p>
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
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Message Queues Fundamentals</strong>: Utilizing queue buffers to absorb client retry volumes.</li>
            <li><strong>Load Balancing Algorithms</strong>: Using active health checks to bypass downed hosts.</li>
            <li><strong>Observability & Distributed Tracing</strong>: Measuring RPC transaction latencies across nodes.</li>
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
          <p className="text-sm">In deep microservice call paths (Client -&gt; Ingress -&gt; A -&gt; B -&gt; C), flat timeout limits trigger cascading resource melts under load. If every service features a static 10-second timeout:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Service C becomes extremely slow, taking 8 seconds per query.</li>
            <li>A client calls Ingress. Because the path (Ingress-&gt;A-&gt;B-&gt;C) accumulates latency, the Client's 10-second gateway timeout is exceeded, and the user cancels.</li>
            <li>Because downstream microservices are unaware of the cancellation, they continue processing slow transactions in the background, wasting CPU and thread pools on dead requests.</li>
          </ol>
          <p className="text-sm">**Solution: Distributed Timeout Budgets**</p>
          <p className="text-xs text-muted mb-2">API Gateway sets an initial request deadline timestamp header (e.g. `X-Request-Deadline: current_time + 5s`).</p>
          <p className="text-xs">As the RPC chain progresses, each downstream node inspects the deadline, calculates the *remaining* time budget, and automatically terminates processing instantly if the deadline is exceeded. This completely prevents zombie transactions from wasting system resources.</p>
        </div>
      )
    }
  ]
};
