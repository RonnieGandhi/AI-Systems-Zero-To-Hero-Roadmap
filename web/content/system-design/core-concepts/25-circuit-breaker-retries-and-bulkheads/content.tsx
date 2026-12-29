import type { ConceptContent } from "@/content/content-types";
import { ContentTable, FlowList, Formula } from "@/content/components";
import Link from "@/components/link";

export const title = "Circuit Breakers, Retries, & Bulkheads";
export const summary = "Contain dependency failure with bounded deadlines, retry-safe commands, health-based circuit breaking, and per-dependency concurrency limits.";

const breakerStates = [
  {
    State: "Closed",
    "What the caller does": "Send calls and record outcomes in a bounded time or count window.",
    "Exit condition": "Enough qualifying failures or slow calls cross the configured threshold; require a minimum sample so two errors do not trip an idle endpoint.",
  },
  {
    State: "Open",
    "What the caller does": "Reject immediately or run an explicit fallback; do not consume downstream connections.",
    "Exit condition": "After a cooldown, permit a small number of half-open probes rather than releasing the full traffic rate.",
  },
  {
    State: "Half-open",
    "What the caller does": "Limit concurrent trial calls and judge their results.",
    "Exit condition": "Sustained probe success closes the breaker; a qualifying failure opens it and restarts the cooldown.",
  },
];

const retryOutcomes = [
  {
    Outcome: "Connection refused before sending",
    "Retry decision": "Usually retryable on another healthy instance, within the remaining deadline.",
    "Required safeguard": "Still use the command's idempotency key; the client cannot prove every intermediate proxy behavior.",
  },
  {
    Outcome: "429 or 503",
    "Retry decision": "Retry only when the operation and server contract allow it; honor Retry-After.",
    "Required safeguard": "Backoff, jitter, and a total attempt/deadline cap. Shed load instead if the service is saturated.",
  },
  {
    Outcome: "Timeout after a charge may have committed",
    "Retry decision": "The outcome is unknown, not failed. Query status or repeat the identical command.",
    "Required safeguard": "The same stable idempotency key and payload; never generate a new payment or order identity.",
  },
  {
    Outcome: "400 validation error or 403 denial",
    "Retry decision": "Do not retry the unchanged request.",
    "Required safeguard": "Return actionable failure; retrying cannot repair deterministic rejection.",
  },
];

export const content: ConceptContent = {
  slug: "25-circuit-breaker-retries-and-bulkheads",
  title,
  summary,
  order: 25,
  sections: [
    {
      type: "section-1",
      title: "1. Contain the dependency, not just the error",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>A slow recommendation service can hold gateway workers until checkout and authentication also run out of capacity. Returning an error is not enough: the caller must stop spending resources on work whose user has already left.</p>
          <p>Four controls protect different resources. A <strong>deadline</strong> bounds elapsed time, a <strong>retry</strong> spends some of that budget on another attempt, a <strong>circuit breaker</strong> avoids a dependency with recent evidence of failure, and a <strong>bulkhead</strong> caps concurrent work or connections assigned to that dependency. None makes an unavailable dependency correct or durable.</p>
          <p>Apply these controls per caller, dependency, and operation where behavior differs. A health check and a payment capture should not share one failure budget. A breaker also does not replace backpressure: if callers keep arriving faster than fallbacks complete, queues and memory still grow.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. One outbound call has a strict spending order",
      icon: "↗",
      content: (
        <div className="stack-md">
          <FlowList
            items={[
              { title: "Receive the caller's deadline.", children: "Propagate an absolute deadline or remaining time across RPCs. Reject work with no usable budget instead of starting downstream calls that cannot be observed by the client." },
              { title: "Acquire the dependency's permit.", children: "Use a bounded semaphore, connection pool, or isolated executor. Bound any permit queue too; an unbounded wait is just hidden resource exhaustion." },
              { title: "Ask the breaker before each attempt.", children: "An open breaker fails fast. Keeping the breaker outside the retry loop prevents one logical request from making several calls while the circuit is open." },
              { title: "Run one attempt with its own timeout.", children: "The attempt timeout must fit inside the remaining end-to-end budget. Cancel downstream work where the transport supports cancellation." },
              { title: "Retry only an eligible outcome.", children: "Consume backoff time from the same deadline, then release the permit and return either a real result or an explicit degraded result." },
            ]}
          />
          <p>A gateway with a 500 ms budget cannot use three independent 500 ms attempts and claim a bounded request path. After 120 ms of work and a jittered 60 ms delay, only 320 ms remains for the next attempt, including scheduling and response handling.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Retries multiply work before they improve success",
      icon: "↻",
      content: (
        <div className="stack-md">
          <Formula>{String.raw`d_n = \min(d_{\max},\,b2^{n-1}),\qquad \mathrm{sleep}_n \sim U(0,d_n)`}</Formula>
          <p>Full jitter spreads attempts across the interval instead of restarting every caller together. Cap attempts and total elapsed time, not just backoff duration. With one initial call and <Formula inline>R</Formula> retries, the worst case is <Formula inline>R + 1</Formula> downstream calls: 1,000 logical requests/s with three retries can become 4,000 attempts/s. N retrying hops multiply again.</p>
          <ContentTable headers={["Outcome", "Retry decision", "Required safeguard"]} rows={retryOutcomes} />
          <p>Usually put retries at one layer that understands the operation. Retrying at the client, gateway, service, and database driver turns a small transient into a storm. For mutating commands, durable deduplication must cover the retry and recovery window; a short in-memory cache entry is not a sufficient idempotency record. The <Link prefetch={false} href="/system-design/playbooks/safe-commands-and-exclusive-state" className="content-internal-link">safe-command playbook</Link> develops that contract.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. A breaker is a local traffic gate",
      icon: "◫",
      content: (
        <div className="stack-md">
          <ContentTable headers={["State", "What the caller does", "Exit condition"]} rows={breakerStates} />
          <p>Keep breaker state in the caller for the common case. Different instances see different routes and failures, and a shared breaker store adds a dependency to every failure decision. Classify errors deliberately: an expected 404 is not dependency ill health, while timeouts, connection failures, and selected 5xx responses may be. Latency thresholds catch slow-but-successful degradation that an error-rate-only breaker misses.</p>
          <p>Fallbacks need product semantics. Recommendations can use a bounded-age cached list; an account balance generally cannot silently use an arbitrary stale value. A failed charge must return pending or failure, never fabricated success. Record breaker transitions, open duration, rejection counts, and fallback age so graceful degradation does not become an invisible outage.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Size isolation from concurrency",
      icon: "▥",
      content: (
        <div className="stack-md">
          <Formula>{String.raw`L = \lambda W`}</Formula>
          <p>Little&rsquo;s law gives mean in-flight work <Formula inline>L</Formula> from arrival rate <Formula inline>{String.raw`\lambda`}</Formula> and latency <Formula inline>W</Formula>. At 200 calls/s and 50 ms latency, about 10 calls are in flight. A limit of 20 provides burst headroom while ensuring a dependency that slows to 500 ms cannot hold more than 20 callers. Size from observed percentiles and bursts, then verify under load; doubling the mean is a starting example, not a universal setting.</p>
          <p>A semaphore is cheap and limits concurrency in the current process. A separate thread pool also isolates queued work and scheduling, at higher memory and context-switch cost; it still cannot forcibly abandon arbitrary stuck code. Network connection limits protect sockets but not application queues. Keep limits per dependency so recommendations cannot consume the payment pool, and reserve capacity for control and health traffic.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Protection can become the outage",
      icon: "⚠",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-2">
            <li><strong>Flapping:</strong> aggressive half-open probes close the breaker, full traffic returns, and the dependency fails again. Require several successful probes, limit probe concurrency, and back off repeated open periods.</li>
            <li><strong>Retry amplification:</strong> retries during overload reduce useful capacity further. Use server load signals, attempt caps, jitter, and admission control; a retry is not free availability.</li>
            <li><strong>False fallback health:</strong> cached responses make the user-facing success metric look healthy. Emit dependency outcome and fallback metrics separately from request outcome.</li>
            <li><strong>Hedged-read overload:</strong> a duplicate read after the normal p95 delay adds roughly 5% extra calls before cancellations, not a second copy of every request. Use only idempotent reads, cancel the loser, and account for work already started.</li>
            <li><strong>Zombie work:</strong> upstream timeout does not stop downstream execution. Propagate deadlines and cancellation, and make completion of an abandoned mutation safe to reconcile.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. The catalog applies different failure contracts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>The <Link prefetch={false} href="/system-design/problems/85-circuit-breaker" className="content-internal-link">Circuit Breaker design</Link> combines per-endpoint breakers, permit sizing, fallbacks, and fleet configuration. The <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link> is stricter: a provider timeout is an ambiguous financial outcome, so status reconciliation and stable idempotency precede any replay or provider switch.</p>
          <p>Use <Link prefetch={false} href="/system-design/core-concepts/32-api-contract-and-integration-design" className="content-internal-link">API Contract and Integration Design</Link> for retryable status and idempotency semantics, and <Link prefetch={false} href="/system-design/core-concepts/29-observability-and-distributed-tracing" className="content-internal-link">Observability and Distributed Tracing</Link> to connect deadline exhaustion, retries, breaker state, and downstream spans. <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link> covers what to do when even rejected work exceeds capacity.</p>
        </div>
      ),
    },
  ],
};
