import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Services in production", calculation: "Given", value: "500" },
  { metric: "Inter-service RPC calls / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "10M" },
  { metric: "Circuit breakers (per service × endpoint)", calculation: "Given", value: "~5,000" },
  { metric: "State transitions / min (normal)", calculation: "Given", value: "< 10" },
  { metric: "Metric data points / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "50K" },
];



const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "85-circuit-breaker",
  category: "infrastructure",
  difficulty: "medium",
  companies: ["Netflix","Microsoft","Google","AWS"],
  relatedConcepts: ["25-circuit-breaker-retries-and-bulkheads","14-load-balancing-algorithms","29-observability-and-distributed-tracing","04-scaling-0-to-1m-users"],
  seniorDepth: {
  "slug": "85-circuit-breaker",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch50": "Show domain depth beyond the baseline: async pipelines, consistency semantics, and operational SLOs.",
    "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  "preamble": {
    "prompt": "Design Circuit Breaker.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: State machine (closed → open → half-open), Failure rate thresholds, Bulkhead pattern?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
    ],
    "inScope": [
      "State machine (closed → open → half-open)",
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
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design State machine (closed → open → half-open)?",
      "answer": "State machine (closed → open → half-open): When designing state machine (closed → open → half-open) in circuit breaker, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare state machine (closed → open → half-open) to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design failure rate thresholds?",
      "answer": "failure rate thresholds: When designing failure rate thresholds in circuit breaker, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare failure rate thresholds to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design bulkhead pattern?",
      "answer": "bulkhead pattern: circuit opens after error rate threshold — fail fast, probe half-open. Bulkhead thread pools isolate dependencies. Retries with jitter on idempotent ops only. Timeout budget per hop (100ms × 3 hops = 300ms client budget). Shed load before retry storm collapses upstream.",
      "level": "senior"
    },
    {
      "question": "How would you design fallback strategies?",
      "answer": "fallback strategies: When designing fallback strategies in circuit breaker, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare fallback strategies to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design integration with service mesh?",
      "answer": "integration with service mesh: When designing integration with service mesh in circuit breaker, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare integration with service mesh to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core circuit breaker flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
  }
} as any,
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
