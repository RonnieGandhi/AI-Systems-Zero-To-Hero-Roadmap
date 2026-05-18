import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3, diagram4, diagram5, diagram6 } from "./ascii";

export const title = "Microservices Design Patterns";
export const summary = "Most 'senior' follow-ups are about service boundaries and cross-service correctness: 'How do you migrate from monolith? How do you reliably publish events? H...";

const tableData_0 = [
  {
    "question": "**How to share data?**",
    "answer": "Start with monolith DB (anti-corruption layer). Eventually migrate tables to service's own DB."
  },
  {
    "question": "**How to handle shared tables?**",
    "answer": "Identify aggregate roots. One service owns each aggregate. Other services access via API."
  },
  {
    "question": "**Rollback strategy?**",
    "answer": "Keep monolith endpoint alive. Feature flag to route back to monolith instantly."
  },
  {
    "question": "**How long to keep dual path?**",
    "answer": "Until confidence is high (weeks without incidents)."
  }
];

const tableData_1 = [
  {
    "approach": "**CDC (Debezium)**",
    "pros": "Zero application code; reads WAL directly",
    "cons": "Infrastructure complexity; WAL format dependency"
  },
  {
    "approach": "**Transactional Outbox** (above)",
    "pros": "Simple; application-controlled",
    "cons": "Slight latency; polling overhead"
  },
  {
    "approach": "**2PC / XA**",
    "pros": "Atomicity guaranteed",
    "cons": "Heavy; blocking; poor availability"
  },
  {
    "approach": "**Event Sourcing**",
    "pros": "Inherently reliable (events ARE the source of truth)",
    "cons": "Entirely different data model"
  }
];

const tableData_2 = [
  {
    "concern": "**Orchestrator crash mid-saga**",
    "solution": "Persist saga state; on restart, continue from last step"
  },
  {
    "concern": "**Duplicate step execution**",
    "solution": "Idempotency keys in each step command"
  },
  {
    "concern": "**Compensation failure**",
    "solution": "Retry compensation N times → escalate to manual ops"
  },
  {
    "concern": "**Step timeout**",
    "solution": "Each step has a timeout; on timeout → compensate"
  },
  {
    "concern": "**Concurrent sagas for same entity**",
    "solution": "Optimistic locking / version check on aggregate"
  },
  {
    "concern": "**Observability**",
    "solution": "Trace_id across all saga steps; saga status dashboard"
  }
];

const tableData_3 = [
  {
    "bff_type": "**Mobile BFF**",
    "responsibility": "Minimal data, paginated, no large binary"
  },
  {
    "bff_type": "**Web BFF**",
    "responsibility": "Full page data, SSR support"
  },
  {
    "bff_type": "**Third-party BFF**",
    "responsibility": "Rate-limited, coarse-grained, no internal data"
  },
  {
    "bff_type": "**IoT BFF**",
    "responsibility": "Binary protocol, minimal power, batch uploads"
  }
];

const tableData_4 = [
  {
    "trap": "Too many services",
    "why_it_kills_you": "50 services for 5 engineers = operational nightmare",
    "how_to_avoid": "\"Start with 3-5 services; decompose only when team/scale requires it\""
  },
  {
    "trap": "Shared database",
    "why_it_kills_you": "Microservices sharing a DB = distributed monolith",
    "how_to_avoid": "\"Each service owns its data. Cross-service access via API only.\""
  },
  {
    "trap": "No Outbox pattern",
    "why_it_kills_you": "DB writes succeed but events lost → data inconsistency",
    "how_to_avoid": "\"Transactional Outbox for reliable event publication\""
  },
  {
    "trap": "Ignoring dual-write problems",
    "why_it_kills_you": "Writing to service DB + publishing event in separate transactions",
    "how_to_avoid": "\"Outbox or CDC for atomic DB+event\""
  },
  {
    "trap": "No migration strategy",
    "why_it_kills_you": "\"We'll rewrite it as microservices\" → 2 years later, monolith still running",
    "how_to_avoid": "\"Strangler Fig pattern: incremental migration with traffic routing\""
  },
  {
    "trap": "Chatty services",
    "why_it_kills_you": "20 API calls to render one page → high latency",
    "how_to_avoid": "\"BFF aggregation, coarse-grained APIs, GraphQL federation\""
  }
];

export const content: ConceptContent = {
  slug: "30-microservices-patterns-strangler-saga-outbox",
  title,
  summary,
  order: 30,
  sections: [
    {
      type: "section-1",
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Most "senior" follow-ups are about service boundaries and cross-service correctness: "How do you migrate from monolith? How do you reliably publish events? How do you handle retries across services?" A candidate who proposes 50 microservices without discussing patterns like Strangler, Outbox, or Saga has designed a distributed monolith. the primary design check is operational maturity — can you run what you've designed?</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <h3>The Problem</h3>
          <p>You have a monolith you want to decompose. You cannot rewrite it from scratch (too risky). You need to migrate incrementally with zero downtime and the ability to rollback at any point.</p>
          <h3>The Solution</h3>
          <p>Incrementally replace monolith endpoints with new services:</p>
          <AsciiDiagram diagram={diagram1} />
          <h3>Migration Strategy</h3>
          <AsciiDiagram diagram={diagram2} />
          <h3>Key Decisions</h3>
          <ContentTable headers={["Question","Answer"]} rows={tableData_0} />
          <h3>Pattern 2: Outbox — Reliable Event Publishing</h3>
          <h3>The Problem</h3>
          <p>Service A writes to its database AND publishes an event to Kafka. If the DB write succeeds but Kafka publish fails, you have inconsistency. If Kafka publish succeeds but DB write fails, you have a phantom event.</p>
          <h3>The Solution</h3>
          <p>Write the event to an OUTBOX table in the SAME database transaction as the business data change. A separate relay process publishes events to the message broker.</p>
          <CodeBlock language="sql" code={"BEGIN;\n  -- Business operation\n  INSERT INTO orders (id, user_id, status, total) VALUES (123, 456, 'CREATED', 99.99);\n  \n  -- Outbox entry (same transaction)\n  INSERT INTO outbox (id, aggregate_type, aggregate_id, event_type, payload, created_at)\n  VALUES (uuid(), 'Order', '123', 'OrderCreated',\n          '{\"order_id\": 123, \"user_id\": 456, \"total\": 99.99}', NOW());\nCOMMIT;\n\n-- Relay process (async, separate transaction)\nBEGIN;\n  SELECT * FROM outbox WHERE published = false ORDER BY created_at LIMIT 100;\n  FOR EACH event:\n    publish_to_kafka(event.topic, event.payload);\n    UPDATE outbox SET published = true WHERE id = event.id;\nCOMMIT;"} />
          <h3>Delivery Guarantees</h3>
          <ul>
  <li><strong>At-least-once</strong>: Relay may publish an event and crash before updating \<code>published = true\</code> {"\u2192"} duplicate event. Consumers must be idempotent.</li>
  <li><strong>Ordering</strong>: Events published in \<code>created_at\</code> order per aggregate (if relay processes sequentially).</li>
  <li><strong>Latency</strong>: Relay polls on interval (typically 100ms–1s). Additional 100ms–1s latency on event publication.</li>
</ul>
          <h3>Alternatives to Outbox</h3>
          <ContentTable headers={["Approach","Pros","Cons"]} rows={tableData_1} />
          <h3>Pattern 3: Saga — Distributed Transaction Orchestration</h3>
          <p>(See also: Distributed Transactions (11) — this section focuses on the microservice-specific aspects.)</p>
          <h3>Saga Orchestrator Design</h3>
          <AsciiDiagram diagram={diagram3} />
          <h3>Orchestrator Implementation</h3>
          <CodeBlock language="json" code={"{\n  \"saga_id\": \"saga_abc123\",\n  \"saga_type\": \"CreateOrder\",\n  \"status\": \"IN_PROGRESS\",\n  \"current_step\": 2,\n  \"steps\": [\n    {\"step_name\": \"CreateOrder\", \"status\": \"COMPLETED\", \"response\": {\"order_id\": 123}},\n    {\"step_name\": \"ReserveInventory\", \"status\": \"IN_PROGRESS\", \"request\": {...}},\n    {\"step_name\": \"ProcessPayment\", \"status\": \"PENDING\"},\n    {\"step_name\": \"CreateShipment\", \"status\": \"PENDING\"}\n  ],\n  \"compensations_executed\": []\n}"} />
          <h3>Saga Production Concerns</h3>
          <ContentTable headers={["Concern","Solution"]} rows={tableData_2} />
          <h3>Pattern 4: API Composition / Backend for Frontend (BFF)</h3>
          <h3>The Problem</h3>
          <p>A mobile client needs data from 5 microservices to render one screen. 5 sequential API calls = high latency and battery drain.</p>
          <h3>The Solution</h3>
          <AsciiDiagram diagram={diagram4} />
          <h3>BFF Variations</h3>
          <ContentTable headers={["BFF Type","Responsibility"]} rows={tableData_3} />
          <p><strong>Caution</strong>: BFF should NOT contain business logic. It's a data aggregation layer with minimal transformation.</p>
          <h3>Pattern 5: Sidecar / Service Mesh</h3>
          <h3>The Problem</h3>
          <p>Every service needs TLS, retry, circuit breaker, metrics, tracing, service discovery. Copy-pasting these into every service = unmaintainable.</p>
          <h3>The Solution</h3>
          <p>A sidecar proxy (Envoy, Linkerd) runs alongside each service, handling cross-cutting concerns transparently.</p>
          <AsciiDiagram diagram={diagram5} />
          <p>Benefits: applications don't need circuit breaker libraries, retry logic, or tracing instrumentation. The mesh handles it.</p>
          <h3>Pattern 6: Anti-Corruption Layer</h3>
          <h3>The Problem</h3>
          <p>A legacy system has a messy API. You don't want the legacy model to leak into your clean new service.</p>
          <h3>The Solution</h3>
          <p>An anti-corruption layer (ACL) translates between the legacy model and your clean model. It's a deliberate boundary that prevents contamination.</p>
          <AsciiDiagram diagram={diagram6} />
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_4} />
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
  <li><strong>Microservices Patterns</strong> (Problem 30): THE concept — all patterns in one place</li>
  <li><strong>Ecommerce</strong> (Problem 23): Saga for order processing; Strangler for legacy migration; Outbox for events</li>
  <li><strong>Payment</strong> (Problem 16): Outbox for payment event publication; Saga for PSP integration</li>
  <li><strong>CDC Pipeline</strong> (Problem 31 Batch 2): Outbox + CDC as event publication strategy</li>
  <li><strong>Workflow Orchestration</strong> (Problem 32 Batch 2): Saga orchestrator for long-running workflows</li>
  <li><strong>Order Management</strong> (Problem 26 Batch 3): Saga for order lifecycle; API composition for order views</li>
  <li><strong>Auth System</strong> (Problem 23 Batch 2): BFF for auth token validation; sidecar for mTLS</li>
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
  <li>Strangler: incremental migration with traffic routing. New service {"\u2192"} canary {"\u2192"} full cutover. Keep rollback path.</li>
  <li>Outbox: write event in same DB transaction as data change. Relay publishes async. Guarantees at-least-once delivery.</li>
  <li>Saga: sequence of local transactions + compensating actions. Orchestration (central) vs choreography (event-driven).</li>
  <li>BFF: aggregate data from multiple services for frontend. No business logic. Per-client BFF (mobile, web, third-party).</li>
  <li>Sidecar/Service Mesh: proxy handles TLS, retry, circuit breaker, metrics, tracing — transparent to application.</li>
  <li>Anti-Corruption Layer: translate between legacy and clean models. Prevent contamination.</li>
  <li>Golden rule: one service owns one aggregate. Cross-service = API call, not DB join.</li>
  <li>Start small: 3-5 services. Decompose when measured bottleneck demands it.</li>
</ul>
        </div>
      ),
    },
  ],
};
