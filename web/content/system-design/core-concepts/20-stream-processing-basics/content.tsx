import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Stream Processing Basics";
export const summary = "Stream processing computes aggregations and alerts over continuous event flows, using event-time windows and watermarks to handle out-of-order arrivals.";

const tableWindows = [
  {
    "window": "Tumbling (Fixed-size)",
    "mechanic": "Non-overlapping time brackets (e.g. every 5 minutes: [10:00, 10:05), [10:05, 10:10)).",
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
    "system": "Ride ETA calculator (illustrative)",
    "engine": "Apache Flink (Streaming)",
    "rationale": "Continuous GPS telemetry streams can be aggregated in windows to emit real-time driver ETA updates."
  },
  {
    "system": "Financial fraud detector (illustrative)",
    "engine": "Kafka Streams / Spark",
    "rationale": "Evaluating transactions within sliding windows (for example 1 minute) to spot rapid multi-charge card usage."
  }
];

const tableEngines = [
  {
    "engine": "Apache Flink",
    "strength": "Stateful stream processing with event-time windows, watermarks, and checkpoint-based exactly-once semantics across failures.",
    "tradeoff": "A separate cluster to operate, and best for complex joins, CEP, and sub-second analytics at scale."
  },
  {
    "engine": "Kafka Streams",
    "strength": "A library embedded in your JVM service with no extra cluster. It reads and writes Kafka topics directly, with EOS via idempotent producer and transactional commits.",
    "tradeoff": "Tied to Kafka as source and sink, and less suited to multi-source joins or heavy stateful CEP than Flink."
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
          <p className="text-sm mb-3">Stream processing turns unbounded event flows into real-time aggregates such as windowed counts, joins, and alerts. We pick tumbling, sliding, or session windows based on what "current" means for the product.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Real-time processing engines (Apache Flink, Kafka Streams, Spark Structured Streaming) that aggregate and transform infinite message streams continuously.</p>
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
          <p className="text-sm text-muted mb-2">Batch jobs answer &quot;what happened yesterday?&quot; Stream processors answer &quot;what is happening <em>now</em>?&quot; The hard part is not throughput, it is <strong>correctness under delay</strong>: events arrive out of order, clocks lie, and state must survive crashes. The <Link prefetch={false} href="/system-design/problems/16-distributed-stream-processing" className="content-internal-link">Distributed Stream Processing</Link> problem is the full Flink HLD, while this concept covers the primitives both Flink and Kafka Streams share.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🕰️ Event vs Processing Time</p>
              <p className="text-xs mt-1">Event Time is when the update occurred on the client. Processing Time is when it reaches the server. Prefer Event Time for windowing so results do not depend on delivery delays.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🌊 Watermark advancement</p>
              <p className="text-xs mt-1">A temporal anchor signal: 'We assume all events with Event Time &lt; T have arrived.' Advance watermarks to close windows and emit states.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🗄️ Stateful RocksDB Cache</p>
              <p className="text-xs mt-1">Store running aggregate counters (e.g. click counts) inside local RocksDB key-value stores to enable fast local state updates without a network hop.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Candidates confuse stream processing with batch. Say whether you need sub-second latency (Flink or Kafka Streams) or whether micro-batch or minute-level latency is fine. Watermarks and late-arriving events trip people up, so mention allowed lateness if ordering matters.</p>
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
          <p className="text-sm mb-2">Stream processing turns unbounded event logs into real-time aggregates and alerts using Flink, Kafka Streams, or Spark Streaming. Three lenses:</p>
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
          <p className="text-sm">Walk a streaming topology as interview steps. <strong>Step 1 (source):</strong> consume from a Kafka partition with offset tracking. <strong>Step 2 (parse and transform):</strong> map, filter, and enrich with a join to reference data. <strong>Step 3 (window):</strong> a tumbling, sliding, or session window for aggregates. <strong>Step 4 (sink):</strong> write results to a DB, cache, or downstream topic. <strong>Step 5 (checkpoint):</strong> state backend snapshots for exactly-once recovery.</p>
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
          <p className="text-sm mb-2">Event time versus processing time, window types, and stateful operators are what we compare:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Window types</strong>, meaning how infinite streams are bounded for aggregation:</li>
          </ul>
          <ContentTable headers={["Window Strategy", "Operational Mechanic", "Primary Use Case"]} rows={tableWindows} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Flink versus Kafka Streams</strong>, meaning when to name which in an interview:</li>
          </ul>
          <ContentTable headers={["Engine", "Strength", "Tradeoff"]} rows={tableEngines} />
          <p className="text-sm mt-3"><strong>Exactly-once processing (EOS) summary:</strong> At-least-once delivery plus idempotent sinks is often enough. Exactly-once state updates require checkpointing operator state <em>and</em> input offsets together. Flink injects checkpoint barriers and replays from the last consistent snapshot on failure, while Kafka Streams commits output records and offsets in one Kafka transaction with <code>processing.guarantee=exactly_once_v2</code>. End to end, the sink must also be transactional or idempotent, otherwise external side effects can repeat after a replay. Watermarks are a Flink term, and Kafka Streams expresses the same idea with stream time and a grace period. Mention EOS when money or billing aggregates are at stake, since at-least-once plus idempotent counters suffices for dashboards.</p>
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say event time versus processing time when discussing windows, because interviewers probe whether you understand skewed clocks and late arrivals.</p>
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
          <p className="text-sm mb-2">Real-time insight trades against late-data handling and operational complexity, so we state both:</p>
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
          <p className="text-sm mb-2">Late events, state explosion, and duplicate processing are the usual failures, so we name mitigations:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🌩️ The Late-Event Window Closed Starvation</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A mobile client goes offline inside a subway. When it reconnects 1 hour later, it uploads coordinates. Because the event-time watermark advanced past that window, the streaming engine drops the late-arriving events, losing data.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Configure <strong>allowed lateness</strong> so closed windows accept late events for a grace period, or route very late events to a side output for manual reconciliation.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🚰 Backpressure from a Slow Operator or Sink</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> If one operator or the sink processes records more slowly than they arrive, its input buffers fill up. Without a control mechanism, memory grows without bound until workers crash.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Stream engines propagate backpressure upstream. In Flink, a full downstream buffer stops the upstream operator from sending, and ultimately the source slows its reads from Kafka, so the backlog sits safely in the log as consumer lag. Watch lag, find the slow operator, then scale it out or fix the sink. Checkpoints also slow down under backpressure, since barriers travel with the data. See <Link prefetch={false} href="/system-design/core-concepts/37-backpressure-and-load-shedding" className="content-internal-link">Backpressure and Load Shedding</Link> for the general patterns, including when to shed load instead.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 State Size Memory Bloat (OOM crashes)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Session windows tracking user states without strict expiry limits accumulate unbounded state, eventually exhausting local disk or memory and crashing the workers.</p>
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
              <li>Your latency requirement is seconds rather than hours, which rules out overnight batch engines.</li>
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
          <p className="text-sm">Stream processing sits on durable logs, event projections, and time-series sinks. The append-only event source that feeds most stream processors is <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link>. The projection workers that rebuild read models are themselves a form of stream consumption, as described in <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing and CQRS</Link>. Aggregated counters usually land in a <Link prefetch={false} href="/system-design/core-concepts/33-time-series-and-metrics-storage" className="content-internal-link">Time-Series and Metrics Storage</Link> backend. For full end-to-end builds, the <Link prefetch={false} href="/system-design/problems/16-distributed-stream-processing" className="content-internal-link">Distributed Stream Processing</Link> problem walks Flink windows, watermarks, and EOS, and the <Link prefetch={false} href="/system-design/problems/75-fraud-detection-system" className="content-internal-link">Fraud Detection System</Link> problem applies sliding-window velocity checks to payment events.</p>
        </div>
      )
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Stream Processing Fault Tolerance: Chandy-Lamport Style Checkpointing</h3>
          <p className="text-sm">To get <strong>exactly-once state updates</strong> under node failures, Flink uses asynchronous barrier snapshotting, a variation of the Chandy-Lamport distributed snapshot algorithm:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>The coordinator periodically triggers a checkpoint, and the sources inject a <strong>checkpoint barrier</strong> (a marker record) into each stream, recording their current offsets.</li>
            <li>An operator with several inputs aligns barriers, meaning it holds back records from channels whose barrier already arrived until the barrier arrives on all of them.</li>
            <li>The operator then snapshots its state (for example running click counters) and uploads it asynchronously to durable storage such as S3 or HDFS, while it keeps processing.</li>
            <li>The operator forwards the barrier downstream, and the checkpoint completes once every operator and sink has acknowledged it.</li>
            <li>If a worker crashes, Flink rolls back <em>all</em> operators to the last completed checkpoint and replays the source from the stored Kafka offsets.</li>
          </ol>
          <p className="text-sm">State is therefore exactly-once across failures, because every operator rewinds to one consistent cut of the stream. Output to external systems is exactly-once only if the sink is transactional (two-phase commit) or idempotent.</p>
        </div>
      )
    }
  ]
};
