import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Stream Processing Basics";
export const summary = "Stream processing extracts real-time insights from continuous message flows, using bounded time windows and watermarks to reconcile out-of-order logs safely.";

const tableWindows = [
  {
    "window": "Tumbling (Fixed-size)",
    "mechanic": "Non-overlapping time brackets (e.g. every 5 minutes: [10:00, 10:05], [10:05, 10:10]).",
    "use": "Hourly active user counts, summary billing aggregations."
  },
  {
    "window": "Sliding (Overlapping)",
    "mechanic": "Fixed duration evaluating at regular steps (e.g. 5-min window rolling every 1 min).",
    "use": "Real-time system CPU spike trackers, sliding-window rate limiters."
  },
  {
    "window": "Session (Dynamic)",
    "mechanic": "Tiers grouped by user inactivity thresholds (e.g. closes after 30 mins idle).",
    "use": "Analyzing website visitor navigation paths or user gaming sessions."
  }
];

const tableUsage = [
  {
    "system": "Uber Ride ETA Calculator",
    "engine": "Apache Flink (Streaming)",
    "rationale": "Continuous GPS coordinates telemetry streams must be aggregated inside tumbling windows to emit real-time driver ETA updates."
  },
  {
    "system": "Financial Fraud Detector",
    "engine": "Kafka Streams / Spark",
    "rationale": "Evaluating transactions within sliding 1-minute windows to spot rapid multi-charge card usage attempts."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Sub-Second Latencies** (evaluates data logs on-the-fly as they arrive, enabling immediate alert actions)",
    "cost": "**Complex Stateful Storage** (keeping active window states inside local RocksDB memories consumes significant hardware storage)"
  },
  {
    "benefit": "**Out-of-Order Resiliency** (using event-time watermarks guarantees late-arriving logs are merged into correct windows)",
    "cost": "**Memory State Accumulations** (waiting too long for late events forces the system to preserve active window states in RAM)"
  }
];

export const content: ConceptContent = {
  slug: "20-stream-processing-basics",
  title,
  summary,
  order: 20,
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
              <p className="text-sm mt-1">Real-time processing engines (Apache Flink, Spark Streaming) that aggregate and transform infinite message streams continuously.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Extracting analytical insights, metric counters, or fraud signals from event logs instantly as they occur.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
              <p className="text-sm mt-1">Real-time GPS coordinate ETAs, live payment fraud alerts, and sliding-window system health trackers.</p>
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
              <span className="text-xs font-bold text-accent-2 font-mono">🕰️ Event vs Processing Time</span>
              <p className="text-xs mt-1">Event Time is when the update occurred on the client. Processing Time is when it reaches the server. Always process using Event Time.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🌊 Watermark advancement</span>
              <p className="text-xs mt-1">A temporal anchor signal: 'We assume all events with Event Time &lt; T have arrived.' Advance watermarks to close windows and emit states.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🗄️ Stateful RocksDB Cache</span>
              <p className="text-xs mt-1">Store running aggregate counters (e.g. click counts) inside local RocksDB key-value stores to enable micro-second local state updates.</p>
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
              <p className="text-xs mt-1">Designing real-time analytical systems where batch jobs (e.g. Spark/Hadoop running nightly) are too slow to drive immediate decisions.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Stale analytical dashboards, database locks from continuous aggregate writing, and lost telemetry insights.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
              <p className="text-xs mt-1">Insight delivery speed, state consistency metrics, network resource conservation, and local storage utilization.</p>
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
          <p className="text-sm">In stream processing, event-time watermarks reconcile out-of-order networks, ensuring late events are correctly counted before windows close:</p>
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
            <li><strong>Streaming Window Strategies</strong>: Partitioning infinite time loops:</li>
          </ul>
          <ContentTable headers={["Window Strategy", "Operational Mechanic", "Primary Use Case"]} rows={tableWindows} />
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
            <span className="text-sm font-bold text-accent">🌩️ The Late-Event Window Closed Starvation</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A mobile client goes offline inside a subway. When it reconnects 1 hour later, it uploads coordinates. Because the event-time watermark advanced past that window, the streaming engine drops the late-arriving events, losing data.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Configure **Allowed Lateness** margins (preserving closed window states for a safety buffer) or route severely late events to a **Side Output** dead-letter store for manual reconciliation.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 State Size Memory Bloat (OOM crashes)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Session windows tracking user states without strict expiry limits accumulate infinite RocksDB states, eventually triggering JVM Out-Of-Memory crashes.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Enforce strict **TTL (Time-To-Live)** limits on state maps, and store checkpoints to durable object storage (AWS S3) for quick worker recovery.</p>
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
          <ContentTable headers={["Production System", "Streaming Engine Selection", "Architectural Rationale"]} rows={tableUsage} />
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
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Stream Processing When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing telemetry monitors, ride ETA calculators, financial trade alerts, or sliding rate limiters.</li>
              <li>Your processing latency requirements are strictly under 5 seconds (invalidating overnight batch engines).</li>
              <li>You must evaluate event logs that arrive out-of-order due to variable mobile network latencies.</li>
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
            <li><strong>Kafka Architecture & Guarantees</strong>: Serving as the append-only event source.</li>
            <li><strong>Event Sourcing & CQRS</strong>: Reconstructing state projections via event consumers.</li>
            <li><strong>Observability & Distributed Tracing</strong>: Tracking event latencies across distributed stream stages.</li>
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
          <h3>Stream Processing Fault Tolerance: Chandy-Lamport Distributed Checkpointing</h3>
          <p className="text-sm">To guarantee **Exactly-Once Processing** under node failures, Flink uses a variation of the **Chandy-Lamport algorithm** for asynchronous state checkpointing:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>The stream source periodically injects a **Checkpoint Barrier** (metadata packet) into the event stream.</li>
            <li>As the barrier flows through processing operators, each operator pauses its stream processing.</li>
            <li>The operator copies its active state (e.g. running click counters) asynchronously to a durable backup store (e.g. AWS S3).</li>
            <li>Once the operator finishes saving its checkpoint, it forwards the barrier down-stream.</li>
            <li>If a worker node crashes mid-stream, Flink rolls back *all* operators to the last successful checkpoint barrier index and replays logs from the Kafka event offsets.</li>
          </ol>
          <p className="text-sm">This enables flawless state consistency recovery without stopping active streaming executions.</p>
        </div>
      )
    }
  ]
};
