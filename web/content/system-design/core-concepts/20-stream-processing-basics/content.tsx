import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Stream Processing Basics";
export const summary = "Stream processing computes aggregations and alerts over continuous event flows, using event-time windows and watermarks to handle out-of-order arrivals.";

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

const tableEngines = [
  {
    "engine": "Apache Flink",
    "strength": "Stateful stream processing with event-time windows, watermarks, and checkpoint-based exactly-once semantics across failures.",
    "tradeoff": "Separate cluster to operate; best for complex joins, CEP, and sub-second analytics at scale."
  },
  {
    "engine": "Kafka Streams",
    "strength": "Library embedded in your JVM service — no extra cluster. Reads/writes Kafka topics directly; EOS via idempotent producer + transactional commits.",
    "tradeoff": "Tied to Kafka as source/sink; less suited to multi-source joins or heavy stateful CEP than Flink."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Sub-second latency** (evaluate each event as it arrives instead of waiting for batch jobs)",
    "cost": "**Stateful storage** (open windows and counters live in local RocksDB or similar, adding memory and recovery complexity)"
  },
  {
    "benefit": "**Correct ordering under delay** (watermarks let late events land in the right window before it closes)",
    "cost": "**Memory for open windows** (waiting for late data keeps window state in memory longer)"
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
          <p className="text-sm mb-3">Stream processing turns unbounded event flows into real-time aggregates — windowed counts, joins, and alerts. We pick tumbling, sliding, or session windows based on what "current" means for the product.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Real-time processing engines (Apache Flink, Spark Streaming) that aggregate and transform infinite message streams continuously.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Extracting analytical insights, metric counters, or fraud signals from event logs instantly as they occur.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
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
          <p className="text-sm text-muted mb-2">Batch jobs answer &quot;what happened yesterday?&quot; Stream processors answer &quot;what is happening <em>now</em>?&quot; The hard part is not throughput — it is <strong>correctness under delay</strong>: events arrive out of order, clocks lie, and state must survive crashes. Problem <strong>#16 Distributed Stream Processing</strong> is the full Flink HLD; this concept covers the primitives both Flink and Kafka Streams share.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🕰️ Event vs Processing Time</p>
              <p className="text-xs mt-1">Event Time is when the update occurred on the client. Processing Time is when it reaches the server. Always process using Event Time.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🌊 Watermark advancement</p>
              <p className="text-xs mt-1">A temporal anchor signal: 'We assume all events with Event Time &lt; T have arrived.' Advance watermarks to close windows and emit states.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🗄️ Stateful RocksDB Cache</p>
              <p className="text-xs mt-1">Store running aggregate counters (e.g. click counts) inside local RocksDB key-value stores to enable micro-second local state updates.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Candidates confuse stream processing with batch. Say whether you need sub-second latency (Flink/Spark Streaming) or minute-level is fine. Watermarks and late-arriving events trip people up — mention allowed lateness if ordering matters.</p>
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
          <p className="text-sm mb-2">Stream processing turns unbounded event logs into real-time aggregates and alerts — Flink, Kafka Streams, Spark Streaming. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Designing real-time analytical systems where batch jobs (e.g. Spark/Hadoop running nightly) are too slow to drive immediate decisions.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Stale analytical dashboards, database locks from continuous aggregate writing, and lost telemetry insights.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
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
          <p className="text-sm">Walk a streaming topology as interview steps. <strong>Step 1 — Source:</strong> consume from Kafka partition with offset tracking. <strong>Step 2 — Parse/transform:</strong> map, filter, enrich with join to reference data. <strong>Step 3 — Window:</strong> tumbling/sliding/session window for aggregates. <strong>Step 4 — Sink:</strong> write results to DB, cache, or downstream topic. <strong>Step 5 — Checkpoint:</strong> state backend snapshots for exactly-once recovery.</p>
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
          <p className="text-sm mb-2">Event time vs processing time, window types, and stateful operators — we compare:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Window types</strong> — how infinite streams are bounded for aggregation:</li>
          </ul>
          <ContentTable headers={["Window Strategy", "Operational Mechanic", "Primary Use Case"]} rows={tableWindows} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Flink vs Kafka Streams</strong> — when to name which in an interview:</li>
          </ul>
          <ContentTable headers={["Engine", "Strength", "Tradeoff"]} rows={tableEngines} />
          <p className="text-sm mt-3"><strong>Exactly-once processing (EOS) summary:</strong> At-least-once delivery + idempotent sinks is often enough. True EOS requires atomic checkpoint of operator state <em>and</em> output offsets together — Flink injects checkpoint barriers and replays from the last consistent snapshot on failure; Kafka Streams uses transactional writes with <code>processing.guarantee=exactly_once_v2</code>. Mention EOS when money or billing aggregates are at stake; at-least-once + idempotent counters suffices for dashboards.</p>
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say event time vs processing time when discussing windows — interviewers probe whether you understand skewed clocks and late arrivals.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Real-time insight trades late-data handling and operational complexity — we state both:</p>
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
          <p className="text-sm mb-2">Late events, state explosion, and duplicate processing — we name mitigations:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🌩️ The Late-Event Window Closed Starvation</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A mobile client goes offline inside a subway. When it reconnects 1 hour later, it uploads coordinates. Because the event-time watermark advanced past that window, the streaming engine drops the late-arriving events, losing data.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Configure <strong>allowed lateness</strong> so closed windows accept late events for a grace period, or route very late events to a side output for manual reconciliation.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 State Size Memory Bloat (OOM crashes)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Session windows tracking user states without strict expiry limits accumulate infinite RocksDB states, eventually triggering JVM Out-Of-Memory crashes.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Set TTL on state entries, cap session idle timeouts, and checkpoint state to durable storage (e.g., S3) so workers can recover after restarts.</p>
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
          <p className="text-sm mb-2">Metrics dashboards, fraud detection, and live leaderboards use stream processing:</p>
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
          <p className="text-sm mb-2">Add stream processing when batch latency (hours) is too slow for the product SLA:</p>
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
          <p className="text-sm mb-2">Stream processing sits on Kafka, event sourcing, and time-series storage:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>#18 Kafka Architecture &amp; Guarantees</strong> — append-only event source for stream processors.</li>
            <li><strong>#19 Event Sourcing &amp; CQRS</strong> — projection workers are a form of stream consumption.</li>
            <li><strong>#33 Time-Series &amp; Metrics Storage</strong> — downstream sink for aggregated counters.</li>
            <li><strong>#16 Distributed Stream Processing</strong> (problem) — Flink windows, watermarks, and EOS in a full HLD.</li>
            <li><strong>#75 Fraud Detection</strong> (problem) — sliding-window velocity checks on payment events.</li>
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
          <p className="text-sm">This gives exactly-once processing semantics across failures: on crash, Flink rewinds to the last checkpoint and replays Kafka from the stored offsets.</p>
        </div>
      )
    }
  ]
};
