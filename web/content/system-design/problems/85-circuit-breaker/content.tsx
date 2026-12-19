import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Services in production", calculation: "Given", value: "500" },
  { metric: "Logical breakers (service x endpoint)", calculation: "500 services x ~10 endpoints each", value: "~5,000" },
  { metric: "Caller instances per dependency (assumed)", calculation: "Assumption, each instance keeps its own breaker", value: "10" },
  { metric: "Live breaker objects", calculation: "5,000 x 10", value: "50,000" },
  { metric: "Inter-service RPC calls / sec", calculation: "Given", value: "10M" },
  { metric: "Calls / sec per logical breaker", calculation: "10M / 5,000", value: "2,000 (200 per instance)" },
  { metric: "Time to fill a 100-call window", calculation: "100 / 200 per sec", value: "0.5 sec on a busy endpoint" },
  { metric: "Breaker CPU at 1µs per call", calculation: "10M x 1µs", value: "10 cores fleet wide" },
  { metric: "Ring buffer memory", calculation: "50,000 x ~1 KB (100 byte slots plus counters)", value: "~50 MB fleet wide" },
  { metric: "Metric series", calculation: "5 per breaker x 50,000", value: "250K" },
  { metric: "Metric samples / sec at a 5s scrape", calculation: "250K / 5", value: "50K" },
  { metric: "State transitions / min (normal)", calculation: "Assumption", value: "< 10 fleet wide" },
];



const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "85-circuit-breaker",
  quickCard: {
    kind: "hld",
    archetype: "A per-endpoint, in-process state machine over a sliding window. It fails fast so a dying dependency cannot exhaust the caller's threads.",
    decisions: [
      { choice: "In-process ring buffer, not a network check", why: "O(1) per call with fixed memory keeps the check under 1µs, which costs about 10 cores across 10M RPC per second." },
      { choice: "Trip on failure rate with a minimum call count", why: "For example 50% over the last 100 calls with at least 20 calls, so a cold start cannot cause a false open. Slow calls count as failures too." },
      { choice: "Exponential backoff on the OPEN wait", why: "A failed HALF-OPEN probe restarts the wait at 30s, then 60s, 120s, 240s and a cap of 300s, so a recovering service is not hammered." },
      { choice: "Breaker outside the retry, bulkhead inside", why: "`circuit_breaker(retry(3, call))` fires no retries while OPEN. A per-dependency bulkhead then caps how many threads one slow service can hold." },
    ],
    numbers: [
      { label: "inter-service RPC calls per second", value: "10M" },
      { label: "circuit breakers (service x endpoint)", value: "~5,000" },
      { label: "breaker overhead per call", value: "< 1µs" },
      { label: "time to OPEN after a failure spike", value: "< 5 seconds" },
    ],
    failures: [
      { what: "Circuit flaps between OPEN and CLOSED", fix: "Lengthen the recovery timeout from 30s to 120s, raise the failure threshold temporarily, and fix the upstream root cause." },
      { what: "Every circuit opens at once after a DNS failure", fix: "Page on correlated OPEN events, fail over DNS, and use a global kill switch to bypass breakers for the known infra issue." },
      { what: "Bulkhead pool exhausted while the circuit stays CLOSED", fix: "Make the breaker track slow-call rate too, shrink pools for non-critical dependencies, and shed load." },
    ],
    followUps: [
      "How would you set thresholds differently for a payment endpoint and a recommendations endpoint?",
      "Library or Istio and Envoy outlier detection, and why might you run both?",
      "Metric cardinality grows 10x. What do you aggregate and what stays per endpoint?",
    ],
  },
  category: "infrastructure",
  difficulty: "medium",
  companies: ["Netflix", "Microsoft", "Google", "AWS"],
  relatedConcepts: ["25-circuit-breaker-retries-and-bulkheads", "14-load-balancing-algorithms", "29-observability-and-distributed-tracing", "04-scaling-0-to-1m-users"],
  seniorDepth: {
    "slug": "85-circuit-breaker",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Draw CLOSED, OPEN and HALF-OPEN in that order with the trip rule (50% over the last 100 calls, at least 20 calls) and the 30s wait. State that an open breaker fails fast instead of retrying into a dying service.",
      "arch50": "Size it: 5,000 breakers across 500 services, 10M RPC per second, 2,000 calls per second per breaker, a count window that fills in about 0.5 seconds, and a ring buffer that costs about 10 cores and 50 MB fleet wide.",
      "arch75": "Add layered timeouts, bulkhead sizing from Little's law, the retry and breaker ordering, fallback rules per endpoint, mesh outlier detection beside the library, and what breaks first at 10x (metric series)."
    },
    "preamble": {
      "prompt": "Design a circuit breaker library for 500 microservices making 10M inter-service RPC calls per second, with about 5,000 per-endpoint breakers, configurable thresholds, bulkheads and fallbacks.",
      "clarifyingQuestions": [
        { "question": "Is this an in-process library, a sidecar proxy, or both?", "why": "A library adds under a microsecond but must be written per language, while a sidecar works for every language but adds a network hop. The answer decides whether semantic checks such as slow calls and business fallbacks live in the app or the mesh." },
        { "question": "Do we trip on error rate only, or also on slow calls?", "why": "A dependency that answers 200 after 30 seconds looks healthy by error rate but eats the caller's whole thread pool. Counting calls slower than 2 seconds as failures catches it." },
        { "question": "Is one breaker per service enough, or per endpoint?", "why": "One bad endpoint should not cut off the healthy ones. Per endpoint gives 500 services x about 10 endpoints = 5,000 logical breakers, and each caller instance keeps its own copy." },
        { "question": "Which calls may use a fallback, and which must fail closed?", "why": "A cached catalog page is an acceptable stale answer, but a payment charge must never be faked. Each endpoint needs an explicit fallback type, and writes default to failing closed." }
      ],
      "inScope": [
        "CLOSED, OPEN and HALF-OPEN state machine with a count or time based sliding window",
        "Failure rate and slow-call rate thresholds with a minimum call count",
        "Layered timeouts, bulkheads and retry ordering around the breaker",
        "Fallback types per endpoint and manual force-open or force-close",
        "Metrics, alerts and the cardinality cost of 5,000 breakers",
        "Running service mesh outlier detection alongside the library"
      ],
      "outOfScope": [
        "Building the full service mesh control plane",
        "Business logic inside the downstream services",
        "Distributed rate limiting of callers, covered by the Design an API Rate Limiter problem",
        "Autoscaling the dependency that is failing"
      ],
      "assumptions": [
        "500 services, about 10 endpoints each, so about 5,000 logical breakers",
        "10M inter-service calls per second in total, which is about 2,000 per second per logical breaker",
        "About 10 caller instances per dependency, so 50,000 live breaker objects that each decide locally",
        "Per call budgets: 500ms connect timeout, 2s slow-call threshold, 3s read timeout, 10s total deadline including retries",
        "Prometheus scrapes every 5 seconds and each breaker exposes 5 series"
      ]
    },
    "probes": [
      { "question": "Walk me through the state machine and exactly when each transition fires.", "answer": "CLOSED passes every call and records outcomes in a ring buffer of the last 100 calls. It trips to OPEN when the failure or slow rate is above 50% and at least 20 calls were seen, so a cold start with 3 failed calls cannot trip it. OPEN rejects instantly and runs the fallback for 30 seconds. Then HALF-OPEN lets 5 probe calls through. If all 5 succeed it returns to CLOSED and clears the window. If any fails it returns to OPEN and the wait doubles from 30s to 60s, 120s, 240s and a cap of 300s. Without the breaker, 10M calls per second keep hitting a dead dependency and every caller thread blocks until its timeout.", "level": "senior" },
      { "question": "How do you choose the sliding window and thresholds, and what about low-traffic endpoints?", "answer": "A busy endpoint sees about 200 calls per second per instance, so a count window of 100 turns over in 0.5 seconds and detection takes a few seconds. An endpoint that gets 1 call per second would need 100 seconds to fill, so it uses a time window of 60 seconds with the same minimum of 20 calls, and below that minimum it never trips. Thresholds are per endpoint: 70% for a catalog read, 50% for an internal service and 30% for payments, where each failure costs more. The trade-off is sensitivity against false opens, and the check is that a healthy dependency produces under 10 transitions per minute fleet wide.", "level": "senior" },
      { "question": "A dependency answers 200 but takes 25 seconds. The error rate is 0%. What happens, and how do you fix it?", "answer": "Threads pile up, because with 200 calls per second and 25 seconds per call about 5,000 threads would be needed and the pool is gone in seconds. We layer limits: 500ms connect timeout, 3s read timeout, and a 2s slow-call threshold that counts calls over 2s as failures when the slow rate passes 80%. The short read timeout bounds the pile-up, and the 10s deadline travels with the request so downstream hops stop working on abandoned calls. Detection then needs about 20 slow calls, which finish within the 3s read timeout, so the breaker opens within the 5 second target.", "level": "senior" },
      { "question": "How do you size a bulkhead, and why do you still need one if you have a breaker?", "answer": "Use Little's law: concurrent calls equals rate times latency. At 200 calls per second per instance and a 50ms median, about 10 threads are busy, so we grant 20 permits, which is 2x headroom. When a dependency slows to 500ms the pool fills at 20 and further calls are rejected with a 503 instead of queueing, so one slow service can hold only 20 threads. The breaker alone does not help here because slow calls under the 2s threshold never trip it. We alert when pool use stays above 80%. Semaphore isolation is cheaper than a thread pool but cannot abandon a call that is already stuck, which is why timeouts are still required.", "level": "senior" },
      { "question": "Where does retry sit relative to the breaker, and how do you stop retries from amplifying an outage?", "answer": "The breaker wraps the retry, so circuit_breaker(retry(3, call)). One logical call counts as one outcome, and while the circuit is OPEN no retry is attempted at all. We retry only idempotent calls and never 4xx, use exponential backoff with full jitter, and cap retries with a budget of about 10% of calls per dependency. Without the budget, 3 attempts triple 10M calls per second to 30M against a service that is already failing. The cost of this ordering is that the breaker sees fewer samples and reacts slightly later than if it counted every attempt, and the 10s total deadline bounds the whole chain.", "level": "senior" },
      { "question": "What fallback do you choose for each kind of endpoint, and when does it run?", "answer": "The fallback runs for any rejected call (OPEN or bulkhead full) and for a failed call on endpoints that allow it. Reads degrade in tiers: serve a cached stale value, then a hardcoded default, then a secondary service. A recommendations call returns a cached popular list. Writes fail closed. A payment charge returns 503 and the caller retries later with its idempotency key, because a fake success would lose money or double charge. Every fallback increments a counter and we alert when the fallback rate on one endpoint stays above 5%, since a silent fallback hides a long outage. The risk is stale data, so each cache entry carries an age limit.", "level": "staff" },
      { "question": "Library or service mesh outlier detection? Why would you run both?", "answer": "They fail differently. Envoy outlier detection ejects a single host from the load balancing pool after 5 consecutive 5xx responses by default, for a base ejection time of 30s, and never ejects more than 10% of hosts by default. That handles one bad pod for every language with no code. It cannot see slow calls on one endpoint, run a business fallback or distinguish endpoints. The library does those and it adds under 1µs, while a sidecar adds a proxy hop on every call. So the mesh removes bad hosts and the library handles whole-dependency failures, and the max ejection cap means a mesh alone cannot protect you when every host is sick.", "level": "staff" },
      { "question": "Each of 10 instances keeps its own breaker. What happens when the dependency recovers, and should they share state?", "answer": "Each instance opens at slightly different moments and probes after 30s. With 10 instances and 5 probes each, the recovering service sees 50 probe calls, not full traffic. We add 20% jitter to the wait so probes do not arrive together. Sharing state through Redis would put a network call on every request, break the 1µs budget and add a new single point of failure. So decisions stay local, and instances publish their state every 5 seconds only for dashboards and for correlated alerts. Gossip of open states is an optional extra for critical paths, where it converges in seconds.", "level": "staff" },
      { "question": "What breaks first as the fleet grows 10x?", "answer": "Metric cardinality. Today 5 series x 5,000 breakers x 10 instances is 250K series and 50K samples per second at a 5s scrape. At 10x instances that is 2.5M series and 500K samples per second, and Prometheus ingestion and memory fail before the ring buffers do (CPU stays at 100 cores fleet wide, which is small). We drop the instance label for dashboards using recording rules, keep per-endpoint state gauges only, move counters to a 15s scrape, and alert if scrape duration passes 10s. The breaker's own logic is still O(1), so nothing in the call path changes.", "level": "staff" },
      { "question": "How do you keep the breaker from causing the outage itself?", "answer": "A bad threshold can open breakers on a healthy dependency and turn a blip into a full outage. We protect against it three ways. The minimum of 20 calls stops low-volume false trips. Threshold changes roll out through the config service to 1% of instances first, with a one-call force-close override and a global kill switch. And when more than 20% of one dependency's callers go OPEN within a minute we page, because that pattern usually means a shared cause such as DNS, not 5,000 separate failures. Chaos tests that kill a dependency and inject 5s latency run weekly to prove both the trip and the recovery.", "level": "staff" }
    ],
    "evolution": [
      { "phase": "Phase 1: Library MVP", "description": "In-process breaker with CLOSED, OPEN and HALF-OPEN, a 100-call ring buffer, a 50% threshold with at least 20 calls, a 30s wait and Prometheus metrics for the 5 series per breaker.", "components": ["Circuit breaker library", "Ring buffer window", "Prometheus exporter", "Per-endpoint config file"], "trigger": "Retry storms cause cascading failures across the 500 services" },
      { "phase": "Phase 2: Bulkheads and fallbacks", "description": "Per-dependency permits sized with Little's law (20 for a 50ms dependency at 200 calls per second), slow-call counting at 2s, tiered fallbacks and a fleet dashboard of open circuits.", "components": ["Bulkhead permits", "Fallback chain", "Open circuit dashboard", "Config service with force-open override"], "trigger": "One slow dependency exhausts a shared thread pool" },
      { "phase": "Phase 3: Mesh alongside the library", "description": "Envoy and Istio outlier detection ejects bad hosts for every language, the library keeps endpoint semantics and fallbacks, and weekly chaos tests validate trip and recovery.", "components": ["Envoy outlier detection", "Istio DestinationRules", "Chaos test jobs", "Correlated OPEN alerting"], "trigger": "Per-language library upkeep or mesh adoption across the fleet" }
    ],
    "operational": {
      "slos": [
        { "metric": "Breaker evaluation overhead", "target": "< 1µs per call", "rationale": "At 10M calls per second this is about 10 cores fleet wide, so it must stay negligible against network latency" },
        { "metric": "Time to OPEN after a failure spike", "target": "< 5 seconds", "rationale": "The 3s read timeout plus a 20 call minimum must trip fast enough to stop a cascade" },
        { "metric": "False opens", "target": "< 0.1% of state transitions", "rationale": "Normal fleet wide transitions stay under 10 per minute, so false opens cause needless degradation" },
        { "metric": "First HALF-OPEN probe success", "target": "> 90%", "rationale": "Probing too early causes re-open flapping and the wait doubling" }
      ],
      "incidents": [
        { "scenario": "Circuit flapping between OPEN and CLOSED", "detection": "More than 10 transitions per minute on one breaker and failed HALF-OPEN probes", "mitigation": "Increase the wait from 30s to 120s, raise the failure threshold temporarily and fix the upstream root cause" },
        { "scenario": "All circuits open at once after an upstream DNS failure", "detection": "OPEN count spikes across many services that share one dependency", "mitigation": "Fail over DNS, use the global kill switch to bypass breakers for the known infra issue, and page on correlated OPEN events" },
        { "scenario": "Bulkhead pool exhausted while the circuit stays CLOSED", "detection": "Pool use above 80%, rejected permits rising and a latency SLO breach with a low error rate", "mitigation": "Count slow calls as failures, shrink pools for non-critical dependencies and shed load" }
      ],
      "costDrivers": ["Prometheus storage for 250K series and 50K samples per second", "Dashboard load for 5,000 breakers", "Chaos testing compute", "Engineering time maintaining per-language libraries"],
      "multiRegion": "Breaker state is per instance and in memory, so each region detects and isolates failures on its own with no cross-region coordination. Global dashboards aggregate state across regions to spot correlated failures, and a regional dependency failure can be bypassed with a region-scoped force-open."
    }
  },
  title: "Design a Circuit Breaker",
  order: 85,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>We are building a resilience layer that wraps every outbound call between services, so a failing dependency is isolated instead of spreading. Confirm first whether it is an in-process library or a mesh sidecar, then ask which calls may use a fallback. The core ideas are covered in <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Circuit Breakers, Retries &amp; Bulkheads</Link>, and here we turn them into a fleet-scale design.</p>
          <ul>
            <li>Track the success, failure and slow-call rate of each downstream endpoint</li>
            <li>Stop sending requests to an unhealthy endpoint (OPEN) and answer with a fallback</li>
            <li>Probe periodically (HALF-OPEN) and resume traffic when the endpoint recovers (CLOSED)</li>
            <li>Configurable failure rate, slow-call rate, window size and minimum call count</li>
            <li>Breakers per service, per endpoint and optionally per client</li>
            <li>Bulkhead permits per dependency so one slow service cannot take every thread</li>
            <li>Fallback responses such as a cached value, a default or a degraded mode</li>
            <li>Dashboard of circuit states across all services</li>
            <li>Manual override to force a circuit open or closed</li>
            <li>Works as an application library, with a service mesh sidecar running beside it</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>The interviewer will care most about negligible overhead on the hot path and fast failure detection. The breaker must add almost nothing in CLOSED state, because it is a local counter check and not a network hop.</p>
          <ul>
            <li><strong>Ultra-low overhead</strong>: under 1µs per call, which is about 10 cores across 10M calls per second</li>
            <li><strong>Fast detection</strong>: open within 5 seconds of a failure spike</li>
            <li><strong>Fast recovery</strong>: probe after 30 seconds and resume traffic as soon as 5 probes succeed</li>
            <li><strong>No single point of failure</strong>: every instance decides locally, so a control plane outage cannot block calls</li>
            <li><strong>Eventual agreement</strong>: instances of one service may briefly disagree on state, and that is acceptable</li>
            <li><strong>Observability</strong>: emit state transitions, call outcomes and fallback counts</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>The breaker itself is cheap. The numbers that matter are how fast a window fills, which sets detection time, and how many metric series 50,000 breaker objects create. Calls per second per breaker tell you whether to use a count or a time window, and the series count is what limits scale.</p>
          <CapacityTable rows={capacityRows} />
          <p>The takeaway is that the library costs about 10 cores and 50 MB for the whole fleet, while its metrics cost 50K samples per second. Metrics are the part that grows first.</p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <>
          <p>Draw the state machine first. Inside the caller, application code goes through a bulkhead and then the breaker, which wraps the call to Service B. The breaker moves between CLOSED, OPEN and HALF-OPEN, and each arrow is labeled with its trigger. Metrics flow to Prometheus, and an optional control plane holds per-endpoint config, manual overrides and the mesh settings.</p>
          <AsciiDiagram diagram={architectureAscii} />
          <p>Decisions are always local to the instance. The control plane only pushes configuration and collects metrics, so if it goes down every breaker keeps working with its last known config.</p>
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: draw the state machine with CLOSED, OPEN and HALF-OPEN before any boxes, because the transitions and thresholds are the whole answer.</p>
          </div>

          <section>
            <h3>State Machine Deep Dive</h3>
            <p>Each transition has one trigger, and you should state it before the interviewer asks about false positives.</p>
            <p><strong>CLOSED to OPEN</strong> happens when the failure rate is above the threshold (for example 50%) over the sliding window and the minimum call count is met (for example 20). The window is count-based (last N calls) or time-based (last T seconds). Failures include exceptions, HTTP 5xx, timeouts and slow calls above <code>slow_call_duration_ms</code>.</p>
            <p><strong>OPEN to HALF-OPEN</strong> happens after the wait duration (30 seconds), which gives the dependency time to restart or drain its queue.</p>
            <p><strong>HALF-OPEN to CLOSED</strong> happens when all 5 permitted probe calls succeed. We then reset the window and resume normal traffic.</p>
            <p><strong>HALF-OPEN to OPEN</strong> happens when any probe fails. The wait restarts and doubles on each repeat, from 30s to 60s, 120s, 240s and a cap of 300s, so a service that is still sick is not hit every 30 seconds. Library defaults differ from our numbers. For example Resilience4j lets 10 calls through in HALF-OPEN and waits 60 seconds by default, so state your own values explicitly.</p>
          </section>

          <section>
            <h3>In-Process Sliding Window (Count-Based)</h3>
            <p>The window is a ring buffer, which is why an in-process breaker is almost free. It costs O(1) per call and a fixed amount of memory, about 1 KB per breaker.</p>
            <p>Each slot stores one outcome: 0 for success, 1 for failure and 2 for slow. On each result we overwrite the oldest slot, adjust the running counters by the evicted and new values, and compare the rate to the threshold. A count window suits busy endpoints, which fill 100 slots in about 0.5 seconds. Endpoints with about 1 call per second use a 60 second time window, because a count window would take 100 seconds to fill.</p>
          </section>

          <section>
            <h3>Distributed Circuit Breaker State</h3>
            <p>Sharing state across instances is a common follow-up. The answer is to keep the decision in-process and use shared storage for visibility only.</p>
            <p>Each instance can publish its state every 5 seconds, for example <code>HSET cb:payment:/charge instance-7 OPEN</code> in Redis, so dashboards and alerts see the fleet. Using that shared value on the hot path would add a network call to every request, break the 1µs budget and create a new single point of failure. Instances of one service may disagree for a few seconds, and that is fine because each protects itself.</p>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Configuration API</h3>
            <p>Config is pushed per service and endpoint. Instances poll or watch it, but they never block a call on it.</p>
            <CodeBlock language="http" code={`PUT /api/circuit-breakers/{service}/{endpoint}
{
  "failure_rate_threshold": 50,
  "slow_call_rate_threshold": 80,
  "slow_call_duration_ms": 2000,
  "sliding_window_type": "COUNT",
  "sliding_window_size": 100,
  "minimum_calls": 20,
  "wait_duration_open_ms": 30000,
  "max_wait_duration_open_ms": 300000,
  "permitted_calls_half_open": 5,
  "fallback_type": "CACHE",
  "manual_override": null
}

GET /api/circuit-breakers/status
  returns the state of every breaker

POST /api/circuit-breakers/{service}/{endpoint}/override
  { "state": "FORCE_OPEN" }`} />
          </section>
          <section>
            <h3>Metrics API</h3>
            <p>The metrics endpoint reports the window and counters of one dependency, as aggregated across instances.</p>
            <CodeBlock language="json" code={`GET /api/circuit-breakers/metrics?service=payment-service
{
  "circuit_state": "OPEN",
  "failure_rate": 67.5,
  "total_calls": 1500,
  "successful_calls": 487,
  "failed_calls": 1013,
  "not_permitted_calls": 2300,
  "fallback_calls": 2300,
  "state_transitions": [
    {"from": "CLOSED", "to": "OPEN", "at": "2026-03-14T10:05:00Z"}
  ]
}`} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>

        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>Ring Buffer Implementation (Count-Based)</h3>
            <p>This sketch shows the call path. For brevity it folds failures and slow calls into one bad-call rate against one threshold, while the config API keeps separate failure (50%) and slow-call (80%) thresholds as Resilience4j does. All state is local, and the fallback runs for rejected calls and for failed calls on endpoints that allow it.</p>
            <CodeBlock language="typescript" code={`type State = "CLOSED" | "OPEN" | "HALF_OPEN";
type Outcome = 0 | 1 | 2; // 0 success, 1 failure, 2 slow

class CircuitBreaker<T> {
  private state: State = "CLOSED";
  private outcomes: Uint8Array; // ring buffer
  private head = 0;
  private calls = 0;
  private bad = 0; // failures plus slow calls in the window
  private openedAt = 0;
  private waitMs: number;
  private probesLeft = 0;
  private probesOk = 0;

  constructor(private config: Config) {
    this.outcomes = new Uint8Array(config.windowSize);
    this.waitMs = config.waitMs;
  }

  async execute(call: () => Promise<T>, fallback: () => T): Promise<T> {
    if (this.state === "OPEN") {
      if (Date.now() - this.openedAt < this.waitMs) return fallback();
      this.state = "HALF_OPEN";
      this.probesLeft = this.config.probes; // 5
      this.probesOk = 0;
    }
    if (this.state === "HALF_OPEN") {
      if (this.probesLeft <= 0) return fallback();
      this.probesLeft--;
    }
    const start = Date.now();
    try {
      const result = await call(); // call itself has a 3s read timeout
      this.record(Date.now() - start > this.config.slowMs ? 2 : 0);
      return result;
    } catch {
      this.record(1);
      return fallback();
    }
  }

  private record(outcome: Outcome) {
    if (this.state === "HALF_OPEN") {
      if (outcome !== 0) return this.open(true);
      if (++this.probesOk === this.config.probes) this.close();
      return;
    }
    const evicted = this.outcomes[this.head];
    this.bad += (outcome ? 1 : 0) - (evicted ? 1 : 0);
    this.outcomes[this.head] = outcome;
    this.head = (this.head + 1) % this.outcomes.length;
    this.calls = Math.min(this.calls + 1, this.outcomes.length);
    const rate = this.bad / this.calls;
    if (this.calls >= this.config.minCalls && rate > this.config.threshold) this.open(false);
  }

  private open(backoff: boolean) {
    this.waitMs = backoff ? Math.min(this.waitMs * 2, this.config.maxWaitMs) : this.config.waitMs;
    this.state = "OPEN";
    this.openedAt = Date.now();
  }

  private close() {
    this.state = "CLOSED";
    this.outcomes.fill(0); this.head = 0; this.calls = 0; this.bad = 0;
    this.waitMs = this.config.waitMs;
  }
}`} />
          </section>
          <section>
            <h3>Prometheus Metrics</h3>
            <p>Each breaker exposes 5 series (state plus the four outcome counters), which is what drives the 250K series estimate. The transitions counter below is sparse, so it is not counted.</p>
            <CodeBlock language="text" code={`# Circuit breaker state (0=closed, 1=open, 2=half-open)
circuit_breaker_state{service="payment", endpoint="/charge"} 1

# Call outcomes
circuit_breaker_calls_total{service="payment", outcome="success"} 487
circuit_breaker_calls_total{service="payment", outcome="failure"} 1013
circuit_breaker_calls_total{service="payment", outcome="slow"} 94
circuit_breaker_calls_total{service="payment", outcome="not_permitted"} 2300

# State transitions
circuit_breaker_transitions_total{service="payment", from="closed", to="open"} 3`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <section>
            <h3>Cascading Failure Prevention</h3>
            <p>Without a breaker, Service C goes down and B gets timeouts, so B's thread pool fills, then A's thread pool fills, and the whole path is down. With a breaker, C goes down and B's breaker trips after the failure rate passes 50%, so B returns a fallback immediately, its threads stay free, and A stays healthy. The key insight is that the breaker prevents resource exhaustion by failing fast.</p>
          </section>

          <section>
            <h3>Bulkhead Pattern (Complementary to the Breaker)</h3>
            <p>Even with a breaker, a slow service can consume every thread, because calls slower than normal but under the trip threshold never open it. A bulkhead gives each downstream its own permits, sized by rate times latency. At 200 calls per second and a 50ms median, 10 threads are busy, so we grant 20 for service B, 10 for C and 15 for D. If C slows down, at most 10 threads are blocked and further calls to C are rejected with a 503. Implementations include a Hystrix-style thread pool (Hystrix is in maintenance mode, Resilience4j is the usual replacement), a semaphore (lighter) and Envoy connection limits per upstream.</p>
          </section>

          <section>
            <h3>Timeout Strategy</h3>
            <p>Timeouts are layered so no single call can wait long. The connect timeout is 500ms, the read timeout is 3s, calls above 2s count as slow, and a request deadline of 10s covers all retries and travels with the request so downstream hops stop working once it expires. With a single 30 second client timeout, every failing call holds a thread for 30 seconds. With these limits the breaker trips after about 20 calls (each at most 3 seconds), and later callers get an instant fallback.</p>
          </section>

          <section>
            <h3>Distributed Breaker Coordination</h3>
            <p>With 10 instances, each may see a different failure rate for a moment. There are three options. No coordination is simplest, and instances converge because they see the same dependency. Shared metrics through Redis are consistent but add a dependency. Gossip from a control plane converges in seconds with nothing on the critical path. We recommend no coordination for most calls and gossip only for critical paths.</p>
          </section>

          <section>
            <h3>Retry and Breaker Interaction</h3>
            <p>We wrap retries inside the breaker, so <code>circuit_breaker(retry(3, call))</code>. One logical call is one recorded outcome, and when the circuit is OPEN no retry is attempted. Retries are limited to idempotent calls with exponential backoff, full jitter and a budget of about 10% of calls. The reverse, <code>retry(3, circuit_breaker(call))</code>, makes the breaker count every attempt, so it trips sooner, but a rejected call must then be marked non-retryable or each retry sleeps through a backoff only to be rejected again. Either order works if you handle that case, and the important point is that retries never fire into an open circuit.</p>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Real-World Configurations</h3>
            <p>Thresholds follow the cost of a wrong answer, and a payment endpoint is the strictest because a fallback is never acceptable there.</p>
            <ContentTable
              headers={["Service", "Failure Threshold", "Wait Duration", "Fallback"]}
              rows={[
                { svc: "Low-risk (catalog)", threshold: "70%", wait: "10s", fallback: "cached catalog data" },
                { svc: "High-risk (payment)", threshold: "30%", wait: "60s", fallback: "none, fail closed with a 503 and the caller retries with its idempotency key" },
                { svc: "Internal microservice", threshold: "50%", wait: "30s", fallback: "return error" },
              ]}
            />
          </section>
          <section>
            <h3>Testing Circuit Breakers</h3>
            <p>Use three kinds of tests. Chaos tests kill a downstream service and verify the breaker trips, then inject latency and verify slow-call detection. Load tests verify that the breaker does not trip under normal load and trips quickly under failure. Integration tests configure low thresholds, send a mix of success and failure, and assert each state transition.</p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Fail-fast against cascading failures (5 min)</li>
                  <li>Three states in order: CLOSED, OPEN, then HALF-OPEN (6 min)</li>
                  <li>Sliding window: count-based or time-based (5 min)</li>
                  <li>Count failures broadly: 5xx, timeouts, slow calls (5 min)</li>
                  <li>Fallback strategies and bulkhead isolation (4 min)</li>
                </ul>
              </li>
              <li>Frame it as fail-fast protection against cascading failures, where a slow downstream must not exhaust the caller&apos;s thread pool and take down upstream services.</li>
              <li>Walk through the three states in order. CLOSED is normal operation, OPEN rejects requests and serves a fallback after a threshold breach, and HALF-OPEN probes recovery with 5 calls.</li>
              <li>Explain the sliding window: a count-based ring buffer or a time-based window, with <code>minimum_calls</code> before tripping to avoid false positives on cold start.</li>
              <li>Count failures broadly, including exceptions, HTTP 5xx, timeouts and calls slower than <code>slow_call_duration_ms</code>.</li>
              <li>Pair the breaker with bulkheads (isolated permits per downstream) and layered timeouts, because a breaker alone does not stop exhaustion from slow calls under the trip threshold.</li>
              <li>Say the ordering out loud: wrap retries inside the breaker so that retries do not fire when it is open.</li>
              <li>Run a library (under 1µs, semantic failures) next to mesh outlier detection (connection-level ejection, any language).</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Circuit Breaker vs Bulkhead vs Rate Limiter vs Timeout</h3>
            <p>Each pattern protects against a different failure, and a resilient call uses all of them. The breaker trades fast failure against recovery probing, so threshold tuning and the HALF-OPEN probe count are the knobs.</p>
            <ContentTable
              headers={["Pattern", "Problem", "Solution"]}
              rows={[
                { pattern: "Timeout", problem: "Downstream hangs, so threads pile up", solution: "Set a max wait (connect 500ms, read 3s). ALWAYS use this." },
                { pattern: "Retry", problem: "Transient failures", solution: "Retry idempotent calls with exponential backoff and jitter. Don't retry 4xx." },
                { pattern: "Circuit Breaker", problem: "Consistent failures waste resources", solution: "Trip the breaker, fail fast for 30s or more, then probe recovery" },
                { pattern: "Bulkhead", problem: "One slow dependency exhausts the thread pool", solution: "Separate permits per dependency" },
                { pattern: "Rate Limiter", problem: "Caller overloads the callee", solution: "Limit calls per second to the downstream, as in the API Rate Limiter design" },
              ]}
            />
            <p>For the caller-side limiter, see <Link prefetch={false} href="/system-design/problems/02-api-rate-limiter" className="content-internal-link">Design an API Rate Limiter</Link>. For how the traffic is balanced across healthy hosts, see <Link prefetch={false} href="/system-design/problems/30-load-balancer" className="content-internal-link">Design a Load Balancer</Link>.</p>
          </section>

          <section>
            <h3>Half-Open State: The Critical Recovery Mechanism</h3>
            <p>Without HALF-OPEN a circuit that opened would never recover. When the wait ends, a few probe calls are allowed. If they succeed the circuit goes to CLOSED, and if one fails it goes back to OPEN. There are two approaches.</p>
            <p style={{ marginTop: "1rem" }}><strong>Conservative</strong> (1 probe at a time) has minimal risk, but recovery is slow if traffic is low.</p>
            <p style={{ marginTop: "1rem" }}><strong>Aggressive</strong> (for example 10% of requests) recovers faster and risks hurting a service that is only partly healthy. We use 5 probes per instance, which is a middle path, and set the wait from how long the dependency usually takes to restart, not from its latency.</p>
          </section>

          <section>
            <h3>Service Mesh vs Application Code</h3>
            <p><strong>Application code</strong> (Resilience4j) is fine-grained per method and supports custom fallbacks with a near-zero check. Its cons are one implementation per language and coupling to code.</p>
            <p style={{ marginTop: "1rem" }}><strong>Service mesh</strong> (Istio and Envoy) is language-agnostic with central observability and no code changes. Its cons are coarser granularity, network-level signals only and an extra proxy hop on every call.</p>
            <p><strong>Best practice</strong> is to run both. The mesh ejects bad hosts for every language, and the library handles endpoint semantics, slow calls and fallbacks. The mesh alone is not enough because outlier detection will not eject more than a capped share of hosts (10% by default in Envoy).</p>
          </section>
        </div>
      ),
    },
  ],
};
