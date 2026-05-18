import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3, diagram4, diagram5, diagram6, diagram7 } from "./ascii";

export const title = "Circuit Breaker, Retries, and Bulkheads";
export const summary = "A distributed system's most dangerous failure mode is cascading failure: Service A calls Service B, which is slow → Service A's thread pool fills with waitin...";

const tableData_0 = [
  {
    "parameter": "**Failure threshold**",
    "description": "Consecutive or percentage failures before opening",
    "typical_value": "50% error rate over 60s window, or 5 consecutive failures"
  },
  {
    "parameter": "**Open timeout**",
    "description": "How long to stay open before allowing half-open probes",
    "typical_value": "30–60 seconds"
  },
  {
    "parameter": "**Half-open probes**",
    "description": "Number of requests allowed through to test downstream",
    "typical_value": "1–3 requests"
  },
  {
    "parameter": "**Success threshold**",
    "description": "Consecutive successful probes before closing",
    "typical_value": "2–5 consecutive successes"
  },
  {
    "parameter": "**Sliding window**",
    "description": "Time window for calculating failure rate",
    "typical_value": "60–120 seconds"
  }
];

const tableData_1 = [
  {
    "should_retry": "Transient network error (connection timeout)",
    "should_not_retry": "HTTP 400 (bad request — will always fail)"
  },
  {
    "should_retry": "Temporary overload (503 + Retry-After header)",
    "should_not_retry": "HTTP 403 (forbidden — retry won't help)"
  },
  {
    "should_retry": "Timeout on idempotent operation (GET, safe PUT)",
    "should_not_retry": "Non-idempotent POST without idempotency key"
  },
  {
    "should_retry": "Database deadlock (will resolve on retry)",
    "should_not_retry": "Request exceeded max payload size"
  }
];

const tableData_2 = [
  {
    "strategy": "**Thread pool isolation**",
    "how": "Separate thread pool per dependency",
    "pros": "Strongest isolation",
    "cons": "Thread overhead; more context switching"
  },
  {
    "strategy": "**Semaphore isolation**",
    "how": "Limit concurrent calls per dependency",
    "pros": "Lower overhead",
    "cons": "Blocking calls still consume threads"
  },
  {
    "strategy": "**Connection pool isolation**",
    "how": "Separate HTTP connection pool per service",
    "pros": "Network-level isolation",
    "cons": "More connections; higher resource usage"
  },
  {
    "strategy": "**Request queue isolation**",
    "how": "Separate queue per dependency",
    "pros": "Backpressure without thread waste",
    "cons": "Still uses shared threads"
  }
];

const tableData_3 = [
  {
    "trap": "No idempotency before retries",
    "why_it_kills_you": "Retrying a non-idempotent POST = duplicate charge",
    "how_to_avoid": "\"Our retry strategy requires idempotency keys on all write operations\""
  },
  {
    "trap": "Retry without backoff + jitter",
    "why_it_kills_you": "Thundering herd kills the recovering service",
    "how_to_avoid": "\"Exponential backoff: 100ms → 200ms → 400ms. Random jitter ±30%.\""
  },
  {
    "trap": "Infinite retries",
    "why_it_kills_you": "Never fails; just accumulates threads → OOM",
    "how_to_avoid": "\"Max 3 retries → dead-letter queue. Retry budget: max 10% of total throughput.\""
  },
  {
    "trap": "Circuit breaker at the wrong place",
    "why_it_kills_you": "Breaker on service side means it can't control its callers",
    "how_to_avoid": "\"Circuit breaker on the CALLER (client) side. Service mesh makes this transparent.\""
  },
  {
    "trap": "No timeout layering",
    "why_it_kills_you": "Client timeout > service timeout = wasted waiting",
    "how_to_avoid": "\"Timeout waterfall: Client 10s > Gateway 8s > Service 5s > DB 2s\""
  },
  {
    "trap": "No fallback strategy",
    "why_it_kills_you": "Circuit is open → user sees an error page",
    "how_to_avoid": "\"Fallback: serve stale cache, return degraded response, or queue for async processing\""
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
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>A distributed system's most dangerous failure mode is cascading failure: Service A calls Service B, which is slow {"\u2192"} Service A's thread pool fills with waiting requests {"\u2192"} Service A is now slow {"\u2192"} Service C (which calls A) fills its thread pool {"\u2192"} the entire system collapses. designing at scale requires analyzing whether you can design systems that fail gracefully, contain damage, and self-heal — not just systems that work on the happy path.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <h3>The State Machine</h3>
          <AsciiDiagram diagram={diagram1} />
          <h3>Key Parameters</h3>
          <ContentTable headers={["Parameter","Description","Typical Value"]} rows={tableData_0} />
          <h3>What to Count as Failure</h3>
          <ul>
  <li>Connection refused / timeout</li>
  <li>HTTP 5xx responses</li>
  <li>Exception from client library</li>
  <li>Responses exceeding maximum latency (slow = effectively failed)</li>
</ul>
          <p>Do NOT count:</p>
          <ul>
  <li>HTTP 4xx (caller's fault, not downstream)</li>
  <li>Business logic rejections (e.g., "insufficient balance" — the service is working correctly)</li>
</ul>
          <h3>Where Should the Circuit Breaker Live?</h3>
          <p>Always on the <strong>caller</strong> side (the client making the request). The caller has the context: "This dependency is failing. I should stop calling it."</p>
          <p>In a service mesh (Envoy, Linkerd, Istio):</p>
          <ul>
  <li>The sidecar proxy implements circuit breaking transparently</li>
  <li>Service code doesn't need to know about circuit breakers</li>
  <li>Centralized policy via control plane</li>
</ul>
          <h3>Retry Patterns</h3>
          <h3>When to Retry</h3>
          <ContentTable headers={["Should Retry","Should NOT Retry"]} rows={tableData_1} />
          <h3>Retry Strategy</h3>
          <AsciiDiagram diagram={diagram2} />
          <p><strong>Why jitter?</strong> Without jitter, N clients all retry at exactly the same time {"\u2192"} thundering herd {"\u2192"} overloads the recovering service. Jitter spreads retries across a window.</p>
          <h3>Retry Budget</h3>
          <p>Limit retries globally, not just per-request:</p>
          <ul>
  <li>Max 10% of total requests can be retries</li>
  <li>If retry budget exhausted {"\u2192"} fail fast (don't add load to the struggling system)</li>
  <li>Prevents retry storms from overwhelming downstream</li>
</ul>
          <h3>Idempotency and Retries</h3>
          <p>This is the critical connection point:</p>
          <AsciiDiagram diagram={diagram3} />
          <p>Without idempotency: duplicate charge, duplicate order, duplicate notification. With idempotency: safe to retry.</p>
          <h3>Bulkhead Pattern</h3>
          <h3>The Problem</h3>
          <AsciiDiagram diagram={diagram4} />
          <p>Payment is slow {"\u2192"} 1000 threads all waiting for Payment {"\u2192"} Order and Notification, which are healthy, have no threads available {"\u2192"} entire app is down.</p>
          <h3>The Solution</h3>
          <AsciiDiagram diagram={diagram5} />
          <p>Payment pool fills up {"\u2192"} Payment calls queue/block {"\u2192"} but Order, Notification, and Search pools are unaffected.</p>
          <h3>Bulkhead Strategies</h3>
          <ContentTable headers={["Strategy","How","Pros","Cons"]} rows={tableData_2} />
          <h3>Combining Patterns: Resilience Stack</h3>
          <AsciiDiagram diagram={diagram6} />
          <h3>Timeout Layering</h3>
          <AsciiDiagram diagram={diagram7} />
          <p>Each layer should have a shorter timeout than the layer calling it. This ensures:</p>
          <ul>
  <li>Service B timeout (5s) happens first {"\u2192"} Service A gets a meaningful error</li>
  <li>Service A can retry or fallback within its remaining budget</li>
  <li>API Gateway gets a response within its 8s budget</li>
</ul>
          <p>Failure to layer timeouts: Client waits 10 seconds {"\u2192"} Gateway times out at 8 seconds {"\u2192"} returns error {"\u2192"} but Client doesn't see it for 10 seconds.</p>
          <h3>How to Answer in production environments</h3>
          <ol>
  <li><strong>Identify the failure</strong>: "If the Payment service becomes slow, synchronous calls from Order service will block..."</li>
  <li><strong>Propose the pattern</strong>: "We'd use a circuit breaker on the Order {"\u2192"} Payment call path. After 5 consecutive timeouts or 50% failure rate in a 60-second window, the circuit opens and we fail fast."</li>
  <li><strong>Add layers</strong>: "We'd combine with bulkheads: Payment calls have a dedicated thread pool; Order and Inventory calls are unaffected. Retries with exponential backoff + jitter for transient failures. A fallback that allows orders to be created without immediate payment confirmation."</li>
  <li><strong>Discuss idempotency</strong>: "Payment retries use idempotency keys to prevent double-charging."</li>
  <li><strong>Observability</strong>: "Circuit state changes trigger alerts. We monitor open circuit duration, retry rate, and fallback frequency."</li>
</ol>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_3} />
        </div>
      ),
    },
    {
      type: "section-4",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <ul>
  <li><strong>Circuit Breaker</strong> (Problem 18 Batch 2): The full circuit breaker design — state machine, failure detection, fallback</li>
  <li><strong>Microservices</strong> (Problem 30): Circuit breaker + retry + bulkhead + timeout layering</li>
  <li><strong>Payment</strong> (Problem 16): Payment retry with idempotency keys; circuit breaker on PSP integration; timeout layering</li>
  <li><strong>Chat</strong> (Problem 7): WebSocket connection retry with exponential backoff; circuit breaker on push notification service</li>
  <li><strong>Ecommerce</strong> (Problem 23): Order {"\u2192"} Inventory {"\u2192"} Payment saga with per-step retry and compensation</li>
  <li><strong>Notification System</strong> (Problem 8): Per-channel circuit breaker (SMS down {"\u2192"} circuit open; push continues)</li>
  <li><strong>Service Discovery</strong> (Problem 19 Batch 2): Circuit breaker integration — unhealthy instance detected {"\u2192"} circuit opens for that instance</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Takeaways & Core Concepts Summary",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <ul>
  <li>Circuit breaker states: CLOSED (normal) {"\u2192"} OPEN (fail fast) {"\u2192"} HALF-OPEN (probe) {"\u2192"} CLOSED or OPEN</li>
  <li>Parameters: failure threshold, open timeout, half-open probes, success threshold, sliding window</li>
  <li>Retry: exponential backoff + jitter, idempotency required for writes, retry budget (max % of traffic)</li>
  <li>Bulkhead: isolate resource pools per dependency {"\u2192"} failure in one pool doesn't cascade</li>
  <li>Timeout layering: each hop has shorter timeout than caller; client waits longest</li>
  <li>Fallback: cached response, degraded output, async queuing, graceful message</li>
  <li>Circuit breaker lives on CALLER side (client/service making the call)</li>
  <li>Resilience is layers: circuit breaker + bulkhead + retry + timeout + fallback working together</li>
</ul>
        </div>
      ),
    },
  ],
};
