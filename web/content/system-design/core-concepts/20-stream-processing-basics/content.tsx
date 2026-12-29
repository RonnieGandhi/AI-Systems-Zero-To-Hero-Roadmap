import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Stream Processing Basics";
export const summary = "Stateful stream processing maintains results over unbounded input. Event-time windows, watermarks, checkpoints, and sink semantics decide what a result means and what replay can duplicate; throughput alone does not define the design.";

export const content: ConceptContent = {
  slug: "20-stream-processing-basics",
  title,
  summary,
  order: 20,
  sections: [
    {
      type: "section-1",
      title: "1. Define the time axis before drawing the topology",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <p>An event has at least two useful timestamps: when it occurred and when the processor observed it. Processing-time windows are easier to advance and useful for “requests arriving now.” Event-time windows answer “user activity during this interval,” even when devices reconnect late. Keep the original event timestamp and a unique event ID through enrichment; otherwise replay cannot reproduce the answer.</p>
          <ContentTable headers={["Window", "Membership", "State and output behavior"]} rows={[
            { Window: "Tumbling: 5 minutes", Membership: "Each event enters [10:00,10:05) or [10:05,10:10), never both", state: "One pane per active key; emit after the event-time frontier passes the end plus policy" },
            { Window: "Sliding: 5 minutes every 1 minute", Membership: "An event can contribute to five panes", state: "More state and updates; evaluate on the one-minute slide, not whenever an event happens" },
            { Window: "Session: 30-minute gap", Membership: "Nearby activity joins one session; a large gap starts another", state: "Late events can merge sessions, so corrections may need to replace earlier outputs" },
            { Window: "Unbounded keyed state", Membership: "No artificial window; payment or vehicle state changes over time", state: "Expire by lifecycle/TTL only when absence has defined semantics" },
          ]} />
          <p>For example, a five-minute payment-velocity result evaluated every minute is a sliding window. A per-minute billing count is tumbling. Do not use a session window when the actual invariant is a durable trip lifecycle with explicit start and end events.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. A watermark is a completeness estimate, not a fact",
      icon: "🌊",
      content: (
        <div className="stack-md">
          <p>A watermark <code>W</code> tells the event-time operator that it currently expects no events at or before <code>W</code>. Delayed mobile traffic can violate that expectation. An illustrative generator sets <code>W = max_observed_event_time - allowed_skew</code>, aggregated across input partitions; one idle partition can hold back the minimum unless idleness detection excludes it temporarily.</p>
          <CodeBlock language="text" code={`key=user-42, five-minute tumbling window [10:00, 10:05)
10:05:04 processing time: watermark=10:04:50 -> window remains open
10:05:20 processing time: watermark=10:05:10 -> emit first result
10:06:00 processing time: event(event_time=10:04:58) arrives

If allowed lateness covers it: update state and emit a correction/retraction.
If state has been purged: route to a late-data output and apply the stated repair policy.
The watermark alone neither recovers the event nor proves it was absent.`} />
          <p><strong>Allowed lateness</strong> is additional retained-state time after the first firing. It is different from watermark skew: skew delays the initial close; allowed lateness keeps closed-window state available for revisions. Set both from the delay distribution, state budget, and product correction contract. Very late events can go to a side output, durable dead-letter path, or batch reconciliation. Silently dropping them makes a lossy policy look like an exact aggregate.</p>
          <p>Choose how a sink represents revisions. A keyed upsert such as <code>(metric, window_start, window_end, revision)</code> can replace a previous value. An append-only dashboard feed needs retractions or a visible correction event. Multiple updates are not automatically double counting; blindly summing every revision is.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Recovery is a consistent cut of state, input, and output",
      icon: "📍",
      content: (
        <div className="stack-md">
          <p>Stateless mapping can restart from a replayable partition with little coordination. Windowed aggregation also owns counters, timers, session state, and deduplication history. A local RocksDB backend makes large keyed state practical, but local disk alone is not a recovery guarantee when the worker disappears.</p>
          <FlowList items={[
            { title: "Take a checkpoint.", children: "Flink injects barriers into input streams. Operators snapshot state at a consistent barrier and persist it to durable storage; source positions belong to the same completed checkpoint." },
            { title: "Publish within the guarantee.", children: "A transactional sink participates in the checkpoint protocol, or an idempotent sink deterministically replaces results. An external nontransactional call may already have happened." },
            { title: "Restore the whole topology.", children: "After failure, Flink restores the last completed checkpoint and rewinds sources to its positions. Records after that checkpoint are processed again." },
            { title: "Make replay converge.", children: "Deduplicate by stable identity where needed and make sink updates idempotent or transactional. Exactly-once state does not retract an email or card charge." },
          ]} />
          <p>Barrier alignment can pause faster input channels while a slower channel catches up; unaligned checkpoints can reduce alignment delay by including in-flight data, at the cost of larger checkpoint work. Backpressure slows barriers too. Monitor checkpoint duration, consecutive failures, and oldest completed age: continued processing on failed checkpoints increases replay after a crash.</p>
          <p>Kafka Streams expresses related boundaries differently: source offsets, state-store changelogs, and transactional output can be committed together for consume-transform-produce flows. Flink&apos;s checkpointed state is not interchangeable with Kafka consumer offsets, and neither guarantees exactly-once effects in an arbitrary database.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Size the state and the slowest path, not just events/second",
      icon: "📐",
      content: (
        <div className="stack-md">
          <FormulaList items={[
            { label: "Ingress payload bandwidth", formula: String.raw`B=R_{events}\times S_{event}` },
            { label: "Approximate live window state", formula: String.raw`M\approx K_{active}\times P_{windows/key}\times S_{entry}\times RF_{state}` },
            { label: "Catch-up when processing capacity exceeds arrivals", formula: String.raw`T=\frac{Backlog}{C-\lambda},\qquad C>\lambda` },
          ]} />
          <p>The state expression exposes what an event rate hides: active keys, overlapping panes, timers, and retained dedup entries. A five-minute window sliding each minute gives an event as many as five pane memberships. Checkpoint replication and serialization add more than the raw counter size. Use exact state for money and state machines; approximate cardinality or frequency only when the answer explicitly permits error.</p>
          <p>Partition by user or vehicle when the operator needs keyed state. Parallelism is bounded by source partitions and key distribution; adding workers cannot split one ordered hot key. Additive aggregates can use local pre-aggregation or salted subkeys, but salting a per-user state machine destroys the ordering it needs.</p>
          <p>A slow sink fills network buffers and propagates backpressure until sources stop consuming. The backlog remains in Kafka as lag rather than unbounded heap, but recovery and output freshness deteriorate. Scale the limiting operator or batch the sink; enlarging queues only delays the same failure. Poison events need a bounded retry and diagnosable side path so one record cannot block a partition forever.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Match the engine to ownership and latency",
      icon: "🛠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Choice", "Operational shape", "Good boundary", "Cost or limit"]} rows={[
            { Choice: "Flink", shape: "Dedicated stateful streaming cluster", good: "Complex event-time windows, joins, large state, checkpoint/savepoint operations", cost: "Cluster and state lifecycle to operate" },
            { Choice: "Kafka Streams", shape: "Library embedded in JVM services", good: "Kafka-centered keyed transforms with state-store recovery and transactional topics", cost: "Kafka-centric sources/sinks; application deployment owns processing lifecycle" },
            { Choice: "Spark Structured Streaming", shape: "Continuous or micro-batch execution on Spark", good: "Analytics that can use the Spark ecosystem and tolerate its chosen trigger latency", cost: "Do not claim identical low-latency/operator semantics to Flink" },
            { Choice: "SQL batch", shape: "Scheduled scans over retained facts", good: "Minute/hour-old results, simple ownership, deterministic backfills", cost: "Not a live alerting path" },
          ]} />
          <p>See <Link prefetch={false} href="/system-design/technologies/flink-for-event-time-state" className="content-internal-link">Flink for Event-Time State</Link> and <Link prefetch={false} href="/system-design/technologies/kafka-as-replayable-log" className="content-internal-link">Kafka as a Replayable Log</Link> for their separate responsibilities. A broker retains input; a processor computes and checkpoints; an analytical store serves scans; Redis can hold hot derived results. Naming one product for all four hides the failure boundaries.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Apply the semantics to real outputs",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>The <Link prefetch={false} href="/system-design/problems/75-fraud-detection-system" className="content-internal-link">Fraud Detection System</Link> can key card activity by account and evaluate velocity over sliding event-time panes. Deduplication prevents retry-inflated counts. The final authorization still needs a bounded decision deadline: if the stream is late, fail according to risk policy rather than waiting indefinitely for a watermark.</p>
          <p><Link prefetch={false} href="/system-design/problems/57-eta-calculation-service" className="content-internal-link">ETA Calculation</Link> and <Link prefetch={false} href="/system-design/problems/58-realtime-vehicle-tracking" className="content-internal-link">Vehicle Tracking</Link> need stale-location guards as well as aggregation. A delayed GPS point may belong in a historical trail but must not overwrite a newer current position. Event-time correctness is therefore not always “put it back into a window.”</p>
          <p>The <Link prefetch={false} href="/system-design/problems/38-user-analytics-pipeline" className="content-internal-link">User Analytics Pipeline</Link> combines streaming counters with durable historical data and batch repair. Approximate live distinct counts are acceptable only when labeled as estimates; exact billing or reconciliation uses exact retained facts. Replay should be rate-limited so a backfill does not starve live processing.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/16-distributed-stream-processing" className="content-internal-link">Distributed Stream Processing</Link> design walks through checkpoints, idle sources, late outputs, and recovery. Use <Link prefetch={false} href="/system-design/playbooks/event-time-and-aggregation" className="content-internal-link">Make Event-Time Answers Reproducible</Link> to choose the window and correction policy, and <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> to bound what the sink actually guarantees.</p>
        </div>
      ),
    },
  ],
};
