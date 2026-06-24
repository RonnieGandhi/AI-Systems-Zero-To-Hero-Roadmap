import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Services in production", calculation: "Given", value: "500" },
  { metric: "Inter-service RPC calls / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "10M" },
  { metric: "Circuit breakers (per service × endpoint)", calculation: "Given", value: "~5,000" },
  { metric: "State transitions / min (normal)", calculation: "Given", value: "< 10" },
  { metric: "Metric data points / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "50K" },
];



const commonApiErrors = buildApiErrorsForProblem("85-circuit-breaker");
export const content: ProblemContent = {
  slug: "85-circuit-breaker",
  title: "Design a Circuit Breaker",
  order: 85,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Ultra-Low Overhead</strong>: &lt; 1µs per call decision (in-process check)</li>
          <li><strong>Fast Detection</strong>: Detect failures within 5–10 seconds</li>
          <li><strong>Fast Recovery</strong>: Resume traffic within seconds of downstream recovery</li>
          <li><strong>No SPOF</strong>: Circuit breaker itself must not become a single point of failure</li>
          <li><strong>Consistency</strong>: All instances of a service should have similar circuit state (eventual)</li>
          <li><strong>Observability</strong>: Emit metrics for open/close transitions, fallback invocations</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <>
          <p><em>An in-process circuit breaker library wrapping calls to downstream services. The state machine transitions between CLOSED (normal operation), OPEN (rejecting requests), and HALF-OPEN (probing recovery). Metrics are emitted to Prometheus for dashboarding.</em></p>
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
          <section>
            <h3>State Machine Deep Dive</h3>
            <p><strong>CLOSED → OPEN</strong>: Triggered when failure_rate &gt; threshold (e.g., 50%) over sliding window AND minimum_calls met (e.g., 20). Sliding window types: count-based (last N calls) or time-based (last T seconds). Failure types counted: exceptions/HTTP 5xx, timeouts, and slow calls (&gt; slow_call_threshold).</p>
            <p><strong>OPEN → HALF-OPEN</strong>: After wait_duration (e.g., 30 seconds) to give downstream time to recover.</p>
            <p><strong>HALF-OPEN → CLOSED</strong>: If permitted probe calls succeed (e.g., 5/5). Reset failure metrics, resume normal traffic.</p>
            <p><strong>HALF-OPEN → OPEN</strong>: If any probe fails. Restart wait_duration timer. Optimization: exponential backoff (30s → 60s → 120s → max 300s).</p>
          </section>

          <section>
            <h3>In-Process Sliding Window (Count-Based)</h3>
            <p>Implemented as a ring buffer: O(1) per call, fixed memory. Each slot stores outcome: 0=success, 1=failure, 2=slow. On each call result, update ring buffer head, increment/decrement counters, check threshold, and possibly trip to OPEN.</p>
          </section>

          <section>
            <h3>Distributed Circuit Breaker State</h3>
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
            <p>Without CB: Service C is down → B gets timeouts → B's thread pool exhausted → A's thread pool exhausted → TOTAL SYSTEM DOWN. With CB: C is down → B's CB trips after 50% failures → B returns fallback immediately → B's thread pool stays healthy → A stays healthy. Key insight: CB prevents resource exhaustion by failing fast.</p>
          </section>

          <section>
            <h3>Bulkhead Pattern (Complementary to CB)</h3>
            <p>Even with CB, a slow service can consume all threads. Bulkhead isolates thread pools per downstream service (e.g., 20 threads for B, 10 for C, 15 for D). If C is slow, only 10 threads blocked. Implementations: Hystrix-style thread pool isolation, semaphore isolation (lighter weight), Envoy max_connections per upstream.</p>
          </section>

          <section>
            <h3>Timeout Strategy</h3>
            <p>Layered timeouts (defense in depth): connection timeout (1s), read timeout (5s), CB slow-call threshold (3s), retry budget (max 3, total 10s), deadline propagation. Without layered timeouts: client timeout of 30s waits 30s for each failing call. With CB + timeouts: after 20 failures (each 5s timeout) → CB trips → instant fallback.</p>
          </section>

          <section>
            <h3>Distributed CB Coordination</h3>
            <p>Problem: 10 instances may each see different failure rates. Options: 1) No coordination (simplest, eventually converge). 2) Shared metrics via Redis (consistent but adds dependency). 3) Control plane gossip (eventual consistency, no critical-path dependency). Recommendation: Option 1 for most cases, Option 3 for critical paths.</p>
          </section>

          <section>
            <h3>Retry vs Circuit Breaker Interaction</h3>
            <p>Bad: <code>retry(3, circuit_breaker(call))</code>: retries waste attempts even when CB is open. Good: <code>circuit_breaker(retry(3, call))</code>: CB wraps retries. When open, no retries attempted. When persistent failures → CB trips, stops all attempts.</p>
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
            <p>Chaos engineering: kill downstream service → verify CB trips, inject latency → verify slow-call detection. Load testing: verify CB doesn't trip under normal load, trips quickly under failure. Integration test: configure low thresholds, send mix of success/failure, assert state transitions.</p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Frame as fail-fast protection against cascading failures — a slow downstream must not exhaust the caller&apos;s thread pool and take down upstream services.</li>
              <li>Walk through the three states: CLOSED (normal) → OPEN (reject + fallback after threshold breach) → HALF-OPEN (probe recovery with limited calls).</li>
              <li>Explain the sliding window: count-based ring buffer or time-based window with <code>minimum_calls</code> before tripping — avoids false positives on cold start.</li>
              <li>Count failures broadly: exceptions, HTTP 5xx, timeouts, and slow calls exceeding <code>slow_call_duration_ms</code>.</li>
              <li>Pair with Bulkheads (isolated thread pools per downstream) and layered timeouts — CB alone does not prevent resource exhaustion from slow calls below the trip threshold.</li>
              <li>Critical ordering: wrap retries inside the circuit breaker (<code>circuit_breaker(retry(call))</code>), not the reverse — retries must not fire when the breaker is open.</li>
              <li>Common pitfall: sharing circuit breaker state via Redis on the hot path — adds latency and introduces a new failure dependency; keep CB in-process, share metrics for visibility only.</li>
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
            <ContentTable
              headers={["Pattern", "Problem", "Solution"]}
              rows={[
                { pattern: "Timeout", problem: "Downstream hangs → threads pile up", solution: "Set max wait time (e.g., 500ms). ALWAYS use this." },
                { pattern: "Retry", problem: "Transient failures", solution: "Retry with exponential backoff + jitter. Don't retry 4xx." },
                { pattern: "Circuit Breaker", problem: "Consistent failures → wasted resources", solution: "Trip breaker → fast fail for 30-60s → probe recovery" },
                { pattern: "Bulkhead", problem: "One slow dependency exhausts thread pool", solution: "Separate thread pools per dependency" },
                { pattern: "Rate Limiter", problem: "Caller overloads the callee", solution: "Limit calls per second to downstream" },
              ]}
            />
          </section>

          <section>
            <h3>Half-Open State: The Critical Recovery Mechanism</h3>
            <p>Without Half-Open: once OPEN, circuit never recovers. With Half-Open: wait duration elapses → allow probe → if succeeds, CLOSED; if fails, OPEN again. Two approaches:</p>
            <p style={{ marginTop: "1rem" }}><strong>Conservative</strong> (1 probe at a time): minimal risk but slow recovery if traffic is low.</p>
            <p style={{ marginTop: "1rem" }}><strong>Aggressive</strong> (sliding window, e.g., 10% of requests): faster recovery, more risk. Resilience4j default: 10 permitted calls in half-open. Best practice: set wait_duration slightly longer than P95 downstream latency.</p>
          </section>

          <section>
            <h3>Service Mesh vs Application Code</h3>
            <p><strong>Application code</strong> (Resilience4j, Hystrix): fine-grained per method, custom fallbacks in app logic, zero latency check. Cons: per-language implementation, code coupling.</p>
            <p style={{ marginTop: "1rem" }}><strong>Service Mesh</strong> (Istio/Envoy): language-agnostic, centralized observability, no code changes. Cons: coarser granularity, network-level only, ~1ms overhead.</p>
            <p style={{ marginTop: "1rem" }}><strong>Best practice</strong>: service mesh for basic CB + library for complex fallback logic. Istio handles connection-level failures; Resilience4j handles business logic exceptions.</p>
          </section>
        </div>
      ),
    },
  ],
};
