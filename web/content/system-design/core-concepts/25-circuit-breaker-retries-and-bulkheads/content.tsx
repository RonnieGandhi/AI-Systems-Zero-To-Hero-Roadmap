import type { ConceptContent } from "@/content/content-types";
import { ContentTable, FlowList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Circuit Breakers, Retries, & Bulkheads";
export const summary = "Circuit breakers fail fast when dependencies are unhealthy, retries with backoff handle transient errors, and bulkheads isolate resource pools so one slow dependency cannot exhaust the whole service.";

const tableBreakerStates = [
  {
    "state": "CLOSED (Normal Ops)",
    "mechanic": "Requests pass through to downstream services while it tracks successful and failed query ratios.",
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
    "trigger": "If enough probes succeed (the exact rule is configurable) it transitions to CLOSED, and if probes fail it returns to OPEN."
  }
];

const tableUsage = [
  {
    "system": "Netflix Streaming API Gateway",
    "pattern": "Bulkhead Threads + Circuit Breaker (Hystrix / Resilience4j)",
    "rationale": "Hystrix gave each dependency its own small thread pool (10 threads by default), so a slow recommendation call can be isolated in a restricted pool, preventing them from consuming the gateway's core threads."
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
          <p className="mb-3">In a microservices diagram, things will fail, and your job is to keep one slow dependency from taking down the whole request path. We stack timeouts, retries, circuit breakers, and bulkheads.</p>
          <div className="-col gap-3">
            <div>
              <p className="font-bold concept-subsection">What:</p>
              <p className="concept-subsection">Fault-tolerance patterns (Circuit Breaker, Exponential Backoff Retries, and Bulkheads resource isolation) designed to stop cascading microservice failures.</p>
            </div>
            <div>
              <p className="font-bold concept-subsection">Purpose:</p>
              <p className="concept-subsection">Prevent single-component performance degradations from starving resources, ensuring overall system liveness.</p>
            </div>
            <div>
              <p className="font-bold concept-subsection">Common uses:</p>
              <p className="concept-subsection">Microservices internal RPC communications, public payment integrations, and API gateways edge protection.</p>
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
          <p className="mb-2">These patterns stack. <strong>Timeouts</strong> bound the wait, <strong>retries</strong> handle transients, <strong>breakers</strong> stop calling dead dependencies, and <strong>bulkheads</strong> cap how much any one dependency can starve the pool. The <Link prefetch={false} href="/system-design/problems/85-circuit-breaker" className="content-internal-link">Circuit Breaker</Link> problem is the dedicated HLD, and <Link prefetch={false} href="/system-design/core-concepts/32-api-contract-and-integration-design" className="content-internal-link">API Contract and Integration Design</Link> covers the idempotency keys that make retries safe.</p>
          <div >
            <div >
              <p className="font-bold concept-subsection">🔌 Short-Circuit Open</p>
              <p className="concept-subsection">Do not beat a dead horse. If downstream is failing, trip the breaker OPEN to reject requests immediately, allowing the service time to recover.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">🚢 Bulkhead Compartments</p>
              <p className="concept-subsection">Inspired by ship hulls. Divide application threads or database connections into isolated pools so a slow payment component cannot freeze order flows.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">🎲 Backoff with Jitter</p>
              <p className="concept-subsection">When retrying, double the base wait time on each attempt and inject random noise (jitter) to prevent all retrying nodes from hammering the DB together.</p>
            </div>
          </div>
          <div className="concept-subsection">
            <p className="font-bold">Practical guidance</p>
            <p className="concept-subsection">Retries without jitter create retry storms, so always mention exponential backoff with jitter. Circuit breaker states (closed, open, half-open) are worth sketching. Pair retries with idempotency keys so duplicate attempts are safe.</p>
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
          <p className="mb-2">Resilience patterns prevent cascading failures, where circuit breakers, retries with jitter, and bulkheads isolate the blast radius. Consider three factors:</p>
          <div >
            <div >
              <p className="font-bold concept-subsection">Use when:</p>
              <p className="concept-subsection">Building complex microservices graphs where a slow node in service D can trigger resource starvation cascades upward to A.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">Avoids:</p>
              <p className="concept-subsection">Thread pool exhaustion lockups, cascading microservices downtime, thundering herd database storms, and transaction failures.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">Optimizes for:</p>
              <p className="concept-subsection">Cluster fault tolerance limits, tail latency distributions (p99), system uptime SLAs, and network safety boundaries.</p>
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
          <p>The failure path bounds downstream calls, trips the breaker, and contains resource exhaustion.</p>
          <FlowList
            items={[
              { title: "Normal.", children: "The client calls downstream with a timeout." },
              { title: "Failures accumulate.", children: "The error rate crosses the threshold." },
              { title: "Open circuit.", children: "Fail fast without calling the sick dependency." },
              { title: "Half-open.", children: "Probe with limited traffic after a cooldown." },
              { title: "Bulkhead.", children: "Separate thread pools so one slow dependency cannot exhaust all workers." },
            ]}
          />
          <AsciiDiagram diagram={diagram1} />

          <div className="concept-subsection">
            <p className="font-bold">Practical guidance</p>
            <p className="concept-subsection">Say &ldquo;retries with exponential backoff and jitter&rdquo;, not just &ldquo;we&apos;ll retry.&rdquo; Jitter prevents synchronized retry storms that take down the recovering service.</p>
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
          <p className="mb-2">The closed, open, and half-open states, exponential backoff, and pool isolation are what we compare, starting with how the circuit breaker gate opens, probes, and closes:</p>
          <ContentTable headers={["State Phase", "Operational Mechanic", "State Transition Trigger"]} rows={tableBreakerStates} />
          <ul className="list-disc pl-4 space-y-1 concept-subsection">
            <li><strong>Bulkhead thread pools</strong>: Assign each downstream dependency its own bounded executor (for example, 10 threads for recommendations and 50 for payments). When the rec pool fills, new rec calls reject immediately instead of queuing on the shared gateway pool. The same pattern applies to DB connection pools per schema.</li>
            <li><strong>Hedged requests (optional)</strong>: For tail-latency-sensitive reads, fire a duplicate request to a second replica after a delay (for example, p95 plus 10ms) and take whichever responds first. Because the hedge only fires for requests slower than the delay, a p95 trigger adds roughly 5% extra load, but a hedge fired too early (or on every request) approaches 2x load. Use it sparingly for idempotent read paths only, not writes.</li>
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
          <p className="mb-2">Fast failure and isolation trade vs retry storms and resource overhead, so each choice has a cost:</p>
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
          <p className="mb-2">Retry amplification, circuit flapping, and bulkhead mis-sizing are the usual pitfalls, so we name mitigations:</p>
          <div >
            <span className="font-bold text-accent">🌩️ The Thundering Herd Retry Storm</span>
            <p className="concept-subsection mb-2"><strong>Problem:</strong> When a database suffers a brief CPU spike, 100 client hosts time out simultaneously. If all 100 hosts retry immediately at exactly 1-second intervals, the database is hit with mounting waves of requests, preventing recovery.</p>
            <p ><strong>Mitigation:</strong> Use exponential backoff with full jitter on all client retries so recovery attempts spread out instead of arriving in synchronized waves.</p>
          </div>

          <div >
            <span className="font-bold text-accent">☠️ The Double-Charge Non-Idempotent Retry</span>
            <p className="concept-subsection mb-2"><strong>Problem:</strong> A client calls <code>chargeCard()</code>. The server processes the card, but a network disconnect drops the HTTP response packet. The client times out and retries. Without deduplication, the server charges the card twice.</p>
            <p ><strong>Mitigation:</strong> Require a unique <strong>idempotency key</strong> on every mutating retry, and dedupe against a short-TTL cache before executing the operation again.</p>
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
          <p className="mb-2">Payment gateways, third-party APIs, and microservice meshes use these patterns:</p>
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
          <p className="mb-2">Add circuit breakers when external dependencies can slow or fail independently:</p>
          <div >
            <span className="font-bold text-accent-2 block mb-2">🎯 Think Resilience Patterns When:</span>
            <ul className="list-disc pl-4 space-y-1">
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
          <p >Resilience patterns connect to message buffering, observability, and API contracts. The queue buffers that absorb retry volume live in <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link>, while breaker trips and retry counts are measured through <Link prefetch={false} href="/system-design/core-concepts/29-observability-and-distributed-tracing" className="content-internal-link">Observability and Distributed Tracing</Link>. Idempotency keys and the 503 and 429 retry semantics are defined in <Link prefetch={false} href="/system-design/core-concepts/32-api-contract-and-integration-design" className="content-internal-link">API Contract and Integration Design</Link>. For full builds, the <Link prefetch={false} href="/system-design/problems/85-circuit-breaker" className="content-internal-link">Circuit Breaker</Link> problem is the full resilience HLD with Hystrix and Resilience4j patterns, and the <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link> problem applies idempotent retries on charge endpoints.</p>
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
          <p >In deep call chains that run from the client through ingress to services A, B, and C, identical static timeouts on every hop waste work, because the client may cancel while downstream services keep processing.</p>
          <ol className="list-decimal pl-4 space-y-1">
            <li>Service C becomes extremely slow, taking 8 seconds per query.</li>
            <li>A client calls ingress. Because the path from ingress through A and B to C accumulates latency, the client&apos;s 10-second gateway timeout is exceeded, and the user cancels.</li>
            <li>Because downstream microservices are unaware of the cancellation, they continue processing slow transactions in the background, wasting CPU and thread pools on dead requests.</li>
          </ol>
          <p className="font-semibold mb-2">Solution: distributed timeout budgets</p>
          <p className="mb-2">API Gateway sets an initial request deadline timestamp header (e.g. <code>X-Request-Deadline: current_time + 5s</code>).</p>
          <p >As the RPC chain progresses, each downstream node inspects the deadline, calculates the <em>remaining</em> time budget, and automatically terminates processing instantly if the deadline is exceeded. This completely prevents zombie transactions from wasting system resources.</p>
        </div>
      )
    }
  ]
};
