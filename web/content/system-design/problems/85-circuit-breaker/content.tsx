import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Services in production", calculation: "Given", value: "500" },
  { metric: "Inter-service RPC calls / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "10M" },
  { metric: "Circuit breakers (per service x endpoint)", calculation: "Given", value: "~5,000" },
  { metric: "State transitions / min (normal)", calculation: "Given", value: "< 10" },
  { metric: "Metric data points / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "50K" },
];



const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "85-circuit-breaker",
  quickCard: {
    kind: "hld",
    archetype: "A per-endpoint, in-process state machine over a sliding window. It fails fast so a dying dependency cannot exhaust the caller's threads.",
    decisions: [
      { choice: "In-process ring buffer, not a network check", why: "O(1) per call with fixed memory keeps the check under 1µs, which is negligible at 10M RPC per second." },
      { choice: "Trip on failure rate with a minimum call count", why: "For example 50% over the window with at least 20 calls, so a cold start cannot cause a false open. Slow calls count as failures too." },
      { choice: "Exponential backoff on the OPEN wait", why: "A failed HALF-OPEN probe restarts the wait at 30s, then 60s, 120s and up to 300s, so a recovering service is not hammered." },
      { choice: "Wrap retries inside the breaker", why: "`circuit_breaker(retry(3, call))` fires no retries while OPEN. The reverse order wastes attempts on a known-dead dependency." },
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
      "Metric cardinality explodes at 10x. What do you aggregate and what stays per endpoint?",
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
      "arch25": "A CLOSED, OPEN and HALF-OPEN state machine, in that order. Fail fast, don't retry into a dying service.",
      "arch50": "5,000 circuit breakers across 500 services, 10M RPC calls/sec. Sliding window failure rate.",
      "arch75": "Bulkhead isolation, fallback strategies, service mesh integration (Envoy/Istio outlier detection)."
    },
    "preamble": {
      "prompt": "Design a circuit breaker library/middleware protecting 500 microservices making 10M inter-service RPC calls/sec, with ~5,000 per-service circuit breakers and configurable failure thresholds.",
      "clarifyingQuestions": [
        { "question": "In-process library or sidecar/service-mesh proxy?", "why": "Library = zero latency overhead but per-language; sidecar = universal but adds hop." },
        { "question": "Failure rate or slow-call rate as trigger, or both?", "why": "A service returning 200 in 30s is 'healthy' by error rate but kills caller latency budget." },
        { "question": "Per-endpoint or per-service circuit breakers?", "why": "5,000 breakers = per-endpoint; one bad endpoint shouldn't open circuit for entire service." },
        { "question": "Fallback strategies in scope?", "why": "Cache stale data, default response, or alternate service; each needs different circuit breaker config." }
      ],
      "inScope": [
        "State machine with closed, open and half-open states",
        "Failure rate thresholds",
        "Bulkhead pattern",
        "Fallback strategies",
        "Integration with service mesh",
        "Capacity estimation with shown math"
      ],
      "outOfScope": [
        "Full service mesh control plane",
        "Application business logic in downstream services",
        "Building a custom service registry from scratch when managed options exist"
      ],
      "assumptions": [
        "Clarify scale (DAU, QPS, data volume) for circuit breaker in the first 5 minutes",
        "Standard reliability target 99.9% to 99.99% unless problem implies higher (payments, booking)",
        "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
      ]
    },
    "probes": [
      { "question": "How would you design State machine with closed, open and half-open states?", "answer": "Invariant: callers stop hammering a failing dependency. CLOSED: pass all requests, track failures in sliding window (last 100 calls or 60s). OPEN: reject immediately (fail fast), start recovery timer (30s default). HALF-OPEN: allow 1 probe request. A success moves the breaker to CLOSED and a failure moves it back to OPEN. State stored in-memory per instance; 50K metric data points/sec to Prometheus. Alternative (no circuit breaker) causes retry storm collapsing upstream at 10M RPC/sec.", "level": "senior" },
      { "question": "How would you design failure rate thresholds?", "answer": "Invariant: circuit opens before user-visible degradation. Default: 50% failure rate over minimum 20 calls in 60s sliding window. Configurable per endpoint: payment service 10% threshold, analytics 80%. Slow-call threshold: > 5s counts as failure even on HTTP 200. Alert on circuit OPEN events. At 10M RPC/sec, a 1% failure rate on one dependency = 100K failures/sec without circuit breaker.", "level": "senior" },
      { "question": "How would you design bulkhead pattern?", "answer": "Invariant: one slow dependency cannot exhaust all threads. Separate thread pools per downstream service (e.g., 50 threads for payments, 20 for recommendations). When payment pool is full, reject with 503; recommendations still work. Combined with circuit breaker: bulkhead prevents thread exhaustion, circuit breaker prevents wasted calls. Alert on pool utilization > 80%.", "level": "senior" },
      { "question": "How would you design fallback strategies?", "answer": "Invariant: degraded response beats no response. Tiered fallbacks: (1) return cached stale data, (2) return hardcoded default, (3) route to secondary service. Fallback only triggers when circuit is OPEN. Log every fallback invocation for monitoring. Payment service: no fallback (fail closed). Product recommendations: cached defaults acceptable.", "level": "staff" },
      { "question": "How would you design integration with service mesh?", "answer": "Invariant: circuit breaking works without application code changes. Envoy outlier detection: eject host after 5 consecutive 5xx or 3 consecutive timeouts. Istio DestinationRule configures outlier detection per service. App-level circuit breaker adds business-logic-aware thresholds (slow-call rate). Mesh handles L4/L7; library handles semantic failures. 500 services x ~10 endpoints = 5,000 breakers.", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10x?", "answer": "Metric cardinality explosion: 5,000 breakers x 10 instances x 5 metrics each = 250K time series; Prometheus scrape exceeds 15s interval. Fix: aggregate metrics at service level (not per-endpoint) for dashboards; keep per-endpoint only for alerting. Alert on scrape duration > 10s.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: Library MVP", "description": "In-process circuit breaker library with CLOSED/OPEN/HALF-OPEN. Configurable thresholds. Prometheus metrics.", "components": ["Circuit breaker library", "Sliding window counter", "Prometheus exporter", "Per-service config"], "trigger": "Retry storms cause cascading failures across 500 services" },
      { "phase": "Phase 2: Bulkhead + fallbacks", "description": "Thread pool isolation per dependency. Tiered fallback strategies. Dashboard for circuit state across fleet.", "components": ["Bulkhead thread pools", "Fallback chain", "Circuit state dashboard", "Auto-tuning thresholds"], "trigger": "One slow dependency exhausts shared thread pool" },
      { "phase": "Phase 3: Service mesh integration", "description": "Envoy/Istio outlier detection as L7 circuit breaker. App-level breaker for business semantics. Chaos testing validates behavior.", "components": ["Envoy outlier detection", "Istio DestinationRules", "Chaos monkey integration", "Cross-service circuit correlation"], "trigger": "Per-language library maintenance burden or mesh adoption" }
    ],
    "operational": {
      "slos": [
        { "metric": "Circuit breaker evaluation overhead", "target": "< 1μs per call", "rationale": "10M RPC/sec; breaker must be negligible vs network latency" },
        { "metric": "Time to circuit OPEN after failure spike", "target": "< 5 seconds", "rationale": "Sliding window must detect 50% failure rate quickly enough to prevent cascade" },
        { "metric": "False positive circuit opens", "target": "< 0.1% of state transitions", "rationale": "< 10 transitions/min normal; false opens cause unnecessary degradation" },
        { "metric": "Recovery probe success rate", "target": "> 90% on first HALF-OPEN probe", "rationale": "Premature recovery causes re-open flapping" }
      ],
      "incidents": [
        { "scenario": "Circuit flapping (rapid OPEN/CLOSED cycles)", "detection": "State transitions > 10/min per breaker; HALF-OPEN probe failures", "mitigation": "Increase the recovery timeout from 30s to 120s, raise the failure threshold temporarily, and investigate the root cause upstream" },
        { "scenario": "All circuits OPEN simultaneously (upstream DNS failure)", "detection": "Circuit OPEN count spikes across all services for same dependency", "mitigation": "DNS failover; global kill switch to bypass circuit breaker for known infra issue; page on correlated OPEN events" },
        { "scenario": "Bulkhead pool exhaustion without circuit OPEN", "detection": "Thread pool queue depth > 100; latency SLO breach but low error rate", "mitigation": "Circuit breaker should also track slow-call rate; reduce pool size for non-critical deps; shed load" }
      ],
      "costDrivers": ["Prometheus metric storage (50K data points/sec)", "Dashboard infrastructure for 5,000 breakers", "Chaos testing compute", "Engineering time maintaining per-language libraries"],
      "multiRegion": "Circuit breaker state is per-instance (in-memory) with no cross-region coordination needed. Each region's instances independently detect and isolate failures. Global dashboards aggregate state across regions for correlated failure detection."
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
          <p>Start by confirming whether you are designing an in-process library or a service-mesh sidecar. Ask about fallback strategies, per-endpoint breakers, and manual override requirements.</p>
          <ul>
            <li>Monitor health of downstream service calls (success/failure rates)</li>
            <li>Automatically stop sending requests to unhealthy services (circuit OPEN)</li>
            <li>Periodically probe to check if service has recovered (HALF-OPEN state)</li>
            <li>Resume traffic when service recovers (circuit CLOSED)</li>
            <li>Configurable thresholds: failure rate, slow-call rate, minimum call volume</li>
            <li>Support per-service, per-endpoint, per-client circuit breakers</li>
            <li>Dashboard showing circuit breaker states across all services</li>
            <li>Integration with service mesh (Envoy/Istio sidecar) or application library</li>
            <li>Fallback responses when circuit is open (cached response, default value, degraded mode)</li>
            <li>Manual override: force-open or force-close circuits</li>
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
          <p>Your interviewer will care most about sub-microsecond overhead and fast failure detection, as explored in <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Circuit Breakers, Retries &amp; Bulkheads</Link>. The breaker must add almost zero latency in CLOSED state: it is a local counter check, not a network hop.</p>
          <ul>
            <li><strong>Ultra-Low Overhead</strong>: &lt; 1µs per call decision (in-process check)</li>
            <li><strong>Fast Detection</strong>: Detect failures within 5 to 10 seconds</li>
            <li><strong>Fast Recovery</strong>: Resume traffic within seconds of downstream recovery</li>
            <li><strong>No SPOF</strong>: Circuit breaker itself must not become a single point of failure</li>
            <li><strong>Consistency</strong>: All instances of a service should have similar circuit state (eventual)</li>
            <li><strong>Observability</strong>: Emit metrics for open/close transitions, fallback invocations</li>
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
          <p>Run this math before you size the sliding window. Calls per second per service and failure threshold tell you ring buffer size; probe count in HALF-OPEN drives recovery latency.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <>
          <p>Walk your interviewer through the three-state machine first. An in-process circuit breaker library wraps calls to downstream Service B. The state machine transitions between CLOSED (normal operation), OPEN (rejecting requests), and HALF-OPEN (probing recovery). Metrics are emitted to Prometheus for dashboarding; I label each transition and its trigger condition on the whiteboard.</p>
          <AsciiDiagram diagram={architectureAscii} />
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
            <p className="text-sm text-muted">In the room: draw the state machine with CLOSED, OPEN and HALF-OPEN before any boxes, because transitions and thresholds are the whole answer.</p>
          </div>

          <p>I start with the state machine because the transitions from CLOSED to OPEN to HALF-OPEN are the entire interview answer.</p>
          <section>
            <h3>State Machine Deep Dive</h3>
            <p>Walk through each transition trigger (failure rate threshold, wait duration, and probe success criteria) before your interviewer asks about false positives.</p>
            <p><strong>CLOSED to OPEN</strong>: Triggered when failure_rate &gt; threshold (e.g., 50%) over sliding window AND minimum_calls met (e.g., 20). Sliding window types: count-based (last N calls) or time-based (last T seconds). Failure types counted: exceptions/HTTP 5xx, timeouts, and slow calls (&gt; slow_call_threshold).</p>
            <p><strong>OPEN to HALF-OPEN</strong>: After wait_duration (e.g., 30 seconds) to give downstream time to recover.</p>
            <p><strong>HALF-OPEN to CLOSED</strong>: If permitted probe calls succeed (e.g., 5/5). Reset failure metrics, resume normal traffic.</p>
            <p><strong>HALF-OPEN to OPEN</strong>: If any probe fails. Restart wait_duration timer. Optimization: exponential backoff, where the wait grows from 30s to 60s to 120s and is capped at 300s.</p>
          </section>

          <section>
            <h3>In-Process Sliding Window (Count-Based)</h3>
            <p>The ring buffer implementation is worth mentioning: O(1) per call with fixed memory is why in-process breakers add negligible overhead.</p>
            <p>Implemented as a ring buffer: O(1) per call, fixed memory. Each slot stores outcome: 0=success, 1=failure, 2=slow. On each call result, update ring buffer head, increment/decrement counters, check threshold, and possibly trip to OPEN.</p>
          </section>

          <section>
            <h3>Distributed Circuit Breaker State</h3>
            <p>Distributed state sharing is a common follow-up: explain why you keep the breaker in-process and use Redis only for visibility, not decisions.</p>
            <p>Redis can be used for cross-instance CB state sharing: <code>HSET cb:payment:/charge state "OPEN"</code>. Each instance publishes local metrics every 5 seconds. Trade-off: adds Redis latency to hot path. Recommendation: keep CB in-process, share state for visibility only.</p>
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
            <CodeBlock language="text" code={`PUT /api/circuit-breakers/{service}/{endpoint}
{
  "failure_rate_threshold": 50,
  "slow_call_rate_threshold": 80,
  "slow_call_duration_ms": 5000,
  "sliding_window_type": "COUNT",
  "sliding_window_size": 100,
  "minimum_calls": 20,
  "wait_duration_open_ms": 30000,
  "permitted_calls_half_open": 5,
  "fallback_type": "CACHE",
  "manual_override": null
}

GET /api/circuit-breakers/status → All CB states
POST /api/circuit-breakers/{service}/{endpoint}/override
  { "state": "FORCE_OPEN" }`} />
          </section>
          <section>
            <h3>Metrics API</h3>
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
            <CodeBlock language="java" code={`class CircuitBreaker {
    enum State { CLOSED, OPEN, HALF_OPEN }

    State state = CLOSED;
    int[] outcomes;          // ring buffer: 0=success, 1=failure, 2=slow
    int head = 0;
    int totalFailures = 0;
    int totalCalls = 0;
    long openedAt;
    Config config;

    Result execute(Supplier<Result> call, Supplier<Result> fallback) {
        if (state == OPEN) {
            if (System.nanoTime() - openedAt > config.waitDuration) {
                state = HALF_OPEN;
                halfOpenPermits = config.permittedCallsHalfOpen;
            } else {
                metrics.increment("not_permitted");
                return fallback.get();
            }
        }

        if (state == HALF_OPEN && halfOpenPermits <= 0) {
            return fallback.get();
        }

        try {
            long start = System.nanoTime();
            Result r = call.get();
            long duration = System.nanoTime() - start;
            recordSuccess(duration);
            return r;
        } catch (Exception e) {
            recordFailure();
            return fallback.get();
        }
    }
}`} />
          </section>
          <section>
            <h3>Prometheus Metrics</h3>
            <CodeBlock language="text" code={`# Circuit breaker state (0=closed, 1=open, 2=half-open)
circuit_breaker_state{service="payment", endpoint="/charge"} 1

# Call outcomes
circuit_breaker_calls_total{service="payment", outcome="success"} 487
circuit_breaker_calls_total{service="payment", outcome="failure"} 1013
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
            <p>Without CB, Service C goes down and B gets timeouts, so B's thread pool is exhausted, then A's thread pool is exhausted, and the TOTAL SYSTEM IS DOWN. With CB, C goes down and B's CB trips after 50% failures, so B returns a fallback immediately, B's thread pool stays healthy, and A stays healthy. Key insight: CB prevents resource exhaustion by failing fast.</p>
          </section>

          <section>
            <h3>Bulkhead Pattern (Complementary to CB)</h3>
            <p>Even with CB, a slow service can consume all threads. Bulkhead isolates thread pools per downstream service (e.g., 20 threads for B, 10 for C, 15 for D). If C is slow, only 10 threads blocked. Implementations: Hystrix-style thread pool isolation, semaphore isolation (lighter weight), Envoy max_connections per upstream.</p>
          </section>

          <section>
            <h3>Timeout Strategy</h3>
            <p>Layered timeouts (defense in depth): connection timeout (1s), read timeout (5s), CB slow-call threshold (3s), retry budget (max 3, total 10s), deadline propagation. Without layered timeouts: client timeout of 30s waits 30s for each failing call. With CB + timeouts, after 20 failures (each 5s timeout) the CB trips and callers get an instant fallback.</p>
          </section>

          <section>
            <h3>Distributed CB Coordination</h3>
            <p>Problem: 10 instances may each see different failure rates. Options: 1) No coordination (simplest, eventually converge). 2) Shared metrics via Redis (consistent but adds dependency). 3) Control plane gossip (eventual consistency, no critical-path dependency). Recommendation: Option 1 for most cases, Option 3 for critical paths.</p>
          </section>

          <section>
            <h3>Retry vs Circuit Breaker Interaction</h3>
            <p>Bad: <code>retry(3, circuit_breaker(call))</code>: retries waste attempts even when CB is open. Good: <code>circuit_breaker(retry(3, call))</code>: CB wraps retries. When open, no retries attempted. When failures persist, the CB trips and stops all attempts.</p>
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
            <ContentTable
              headers={["Service", "Failure Threshold", "Wait Duration", "Fallback"]}
              rows={[
                { svc: "Low-risk (catalog)", threshold: "70%", wait: "10s", fallback: "cached catalog data" },
                { svc: "High-risk (payment)", threshold: "30%", wait: "60s", fallback: "queue for later" },
                { svc: "Internal microservice", threshold: "50%", wait: "30s", fallback: "return error" },
              ]}
            />
          </section>
          <section>
            <h3>Testing Circuit Breakers</h3>
            <p>Chaos engineering: kill a downstream service and verify the CB trips, then inject latency and verify slow-call detection. Load testing: verify CB doesn't trip under normal load, trips quickly under failure. Integration test: configure low thresholds, send mix of success/failure, assert state transitions.</p>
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
              <li>Frame as fail-fast protection against cascading failures: a slow downstream must not exhaust the caller&apos;s thread pool and take down upstream services.</li>
              <li>Walk through the three states in order. CLOSED is normal operation, OPEN rejects requests and serves a fallback after a threshold breach, and HALF-OPEN probes recovery with limited calls.</li>
              <li>Explain the sliding window: count-based ring buffer or time-based window with <code>minimum_calls</code> before tripping to avoid false positives on cold start.</li>
              <li>Count failures broadly: exceptions, HTTP 5xx, timeouts, and slow calls exceeding <code>slow_call_duration_ms</code>.</li>
              <li>Pair with Bulkheads (isolated thread pools per downstream) and layered timeouts; CB alone does not prevent resource exhaustion from slow calls below the trip threshold.</li>
              <li>Critical ordering: wrap retries inside the circuit breaker (<code>circuit_breaker(retry(call))</code>), not the reverse: retries must not fire when the breaker is open.</li>
              <li>Pair Resilience4j (~&lt;1μs in-process check) with Istio outlier detection (~1ms sidecar hop): library for semantic failures, mesh for connection-level ejection.</li>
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
            <p>Circuit breakers trade fast failure against recovery probing, balancing threshold tuning and the half-open probe rate.</p>
            <ContentTable
              headers={["Pattern", "Problem", "Solution"]}
              rows={[
                { pattern: "Timeout", problem: "Downstream hangs, so threads pile up", solution: "Set max wait time (e.g., 500ms). ALWAYS use this." },
                { pattern: "Retry", problem: "Transient failures", solution: "Retry with exponential backoff + jitter. Don't retry 4xx." },
                { pattern: "Circuit Breaker", problem: "Consistent failures waste resources", solution: "Trip the breaker, fail fast for 30-60s, then probe recovery" },
                { pattern: "Bulkhead", problem: "One slow dependency exhausts thread pool", solution: "Separate thread pools per dependency" },
                { pattern: "Rate Limiter", problem: "Caller overloads the callee", solution: "Limit calls per second to downstream as seen in distributed rate limiting" },
              ]}
            />
          </section>

          <section>
            <h3>Half-Open State: The Critical Recovery Mechanism</h3>
            <p>Without Half-Open: once OPEN, circuit never recovers. With Half-Open, the wait duration elapses and a probe is allowed. If it succeeds the circuit goes to CLOSED, and if it fails the circuit goes back to OPEN. Two approaches:</p>
            <p style={{ marginTop: "1rem" }}><strong>Conservative</strong> (1 probe at a time): minimal risk but slow recovery if traffic is low.</p>
            <p style={{ marginTop: "1rem" }}><strong>Aggressive</strong> (sliding window, e.g., 10% of requests): faster recovery, more risk. Resilience4j default: 10 permitted calls in half-open. Best practice: set wait_duration slightly longer than P95 downstream latency.</p>
          </section>

          <section>
            <h3>Service Mesh vs Application Code</h3>
            <p><strong>Application code</strong> (Resilience4j, Hystrix): fine-grained per method, custom fallbacks in app logic, zero latency check. Cons: per-language implementation, code coupling.</p>
            <p style={{ marginTop: "1rem" }}><strong>Service Mesh</strong> (Istio/Envoy): language-agnostic, centralized observability, no code changes. Cons: coarser granularity, network-level only, ~1ms overhead.</p>
            <p><strong>Best practice</strong>: service mesh for basic CB (~1ms sidecar overhead per hop) + library for complex fallback logic (~&lt;1μs in-process). Istio handles connection-level failures; Resilience4j handles business logic exceptions.</p>
          </section>
        </div>
      ),
    },
  ],
};
