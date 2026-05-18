import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Stream Processing Basics";
export const summary = "Stream processing is the 'batch is too slow, we need real-time' answer. designing at scale requires analyzing: (1) Can you distinguish event time from proces...";

const tableData_0 = [
  {
    "property": "**Input**",
    "batch_processing": "Bounded dataset (files, DB snapshots)",
    "stream_processing": "Unbounded event stream"
  },
  {
    "property": "**Latency**",
    "batch_processing": "Minutes to hours",
    "stream_processing": "Milliseconds to seconds"
  },
  {
    "property": "**Output**",
    "batch_processing": "Complete result after entire computation",
    "stream_processing": "Continuous updates as events arrive"
  },
  {
    "property": "**State**",
    "batch_processing": "Stateless or checkpoint-based",
    "stream_processing": "Continuous state with fault tolerance"
  },
  {
    "property": "**Use cases**",
    "batch_processing": "Daily reports, ML training, ETL",
    "stream_processing": "Real-time dashboards, fraud detection, alerts"
  },
  {
    "property": "**Example tools**",
    "batch_processing": "Spark (batch), Hadoop MapReduce",
    "stream_processing": "Flink, Kafka Streams, Spark Streaming, Storm"
  }
];

const tableData_1 = [
  {
    "window_type": "**Tumbling**",
    "how_it_works": "Fixed-size, non-overlapping, consecutive windows",
    "use_case": "Count per minute/hour",
    "example": "\"Clicks per 1-minute window\""
  },
  {
    "window_type": "**Hopping/Sliding**",
    "how_it_works": "Fixed-size, overlapping, fixed-interval slide",
    "use_case": "Moving average",
    "example": "\"Clicks in last 5 minutes, updated every 1 minute\""
  },
  {
    "window_type": "**Session**",
    "how_it_works": "Dynamic size based on activity gaps; window closes after gap timeout",
    "use_case": "User sessions",
    "example": "\"User activity from first click to 30-min inactivity gap\""
  },
  {
    "window_type": "**Global**",
    "how_it_works": "Single window across all time (rare; state grows unbounded)",
    "use_case": "Global count",
    "example": "Almost never used with unbounded streams"
  }
];

const tableData_2 = [
  {
    "strategy": "**Discard**",
    "behavior": "Ignore late events",
    "when_to_use": "Approximate metrics; strict window semantics"
  },
  {
    "strategy": "**Update + re-emit**",
    "behavior": "Update the already-emitted result and emit corrected version",
    "when_to_use": "Dashboard with \"corrected\" values; user expects eventual accuracy"
  },
  {
    "strategy": "**Side output**",
    "behavior": "Route late events to a separate stream",
    "when_to_use": "Auditing; debugging; offline reprocessing"
  }
];

const tableData_3 = [
  {
    "model": "**At-most-once**",
    "guarantee": "Events may be lost on failure",
    "how": "No checkpointing; no retry",
    "example": "Simple stateless transforms"
  },
  {
    "model": "**At-least-once**",
    "guarantee": "Events processed ≥1 time",
    "how": "Checkpoint after processing (not during); may replay overlapping range",
    "example": "Kafka Streams (default)"
  },
  {
    "model": "**Exactly-once**",
    "guarantee": "Each event affects state exactly once",
    "how": "Checkpoint containing offset + state atomically; idempotent writes to sinks",
    "example": "Flink (checkpoint+barrier), Kafka Streams (transactional)"
  }
];

const tableData_4 = [
  {
    "join_type": "**Stream-Stream**",
    "how_it_works": "Join two event streams on a key within a time window",
    "challenge": "Both streams unbound; must buffer events on both sides until window closes"
  },
  {
    "join_type": "**Stream-Table**",
    "how_it_works": "Join stream events against a lookup table (slowly changing)",
    "challenge": "Table updates must be atomically consistent with stream processing"
  },
  {
    "join_type": "**Table-Table**",
    "how_it_works": "Join two tables (materialized views) at a point in time",
    "challenge": "Both evolve over time; need snapshot consistency"
  }
];

const tableData_5 = [
  {
    "model": "**Micro-batch**",
    "how": "Process events in small batches (seconds to minutes)",
    "tools": "Spark Streaming, Storm Trident",
    "best_for": "Throughput-optimized; tolerates second-level latency"
  },
  {
    "model": "**Record-at-a-time**",
    "how": "Process each event individually",
    "tools": "Flink, Kafka Streams",
    "best_for": "Lowest latency (ms); complex state and event-time semantics"
  },
  {
    "model": "**Lambda Architecture**",
    "how": "Batch layer + Speed layer → merged view",
    "tools": "Spark + Flink",
    "best_for": "Historical accuracy + real-time; complex to maintain two code paths"
  },
  {
    "model": "**Kappa Architecture**",
    "how": "Stream only; batch = replay from start of stream",
    "tools": "Kafka + Flink",
    "best_for": "Simpler; all processing via stream; \"batch\" is just historical replay"
  }
];

const tableData_6 = [
  {
    "trap": "Confusing event time and processing time",
    "why_it_kills_you": "Incorrect results for any time-based aggregation",
    "how_to_avoid": "Explicitly state: \"We use event time with watermarking for correctness\""
  },
  {
    "trap": "Stream processing for hourly reports",
    "why_it_kills_you": "Flink/Kafka Streams for hourly batch is over-engineered",
    "how_to_avoid": "\"For hourly, a cron job + SQL is simpler. Stream processing is for sub-second to minute latency.\""
  },
  {
    "trap": "No late data strategy",
    "why_it_kills_you": "Real-world events always have delays",
    "how_to_avoid": "\"Events up to 5 minutes late update the window. After 5 minutes, they go to a dead-letter stream.\""
  },
  {
    "trap": "Unbounded state",
    "why_it_kills_you": "\"Join stream with user table\" — user table has 500M rows",
    "how_to_avoid": "\"State TTL of 24 hours; RocksDB for spilling to disk; monitor state size\""
  },
  {
    "trap": "Ignoring exactly-once complexity",
    "why_it_kills_you": "Claiming exactly-once without acknowledging idempotency requirement",
    "how_to_avoid": "\"Exactly-once requires: checkpoint + barrier alignment + idempotent sink writes\""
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
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Stream processing is the "batch is too slow, we need real-time" answer. designing at scale requires analyzing: (1) Can you distinguish event time from processing time? (2) Do you understand windowing semantics? (3) Can you handle late data and out-of-order events? (4) Do you know when stream processing is overkill vs a simple cron job? A candidate who wants Flink for hourly reports hasn't matched the tool to the SLA.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Property","Batch Processing","Stream Processing"]} rows={tableData_0} />
          <h3>Core Concepts</h3>
          <h3>Event Time vs Processing Time</h3>
          <CodeBlock language="text" code={"Event Time:     When the event actually happened (embedded in event)\nProcessing Time: When the system processed the event\n\nExample: A user clicked at 10:00:00 AM.\n  Due to network delay, the event arrived at the system at 10:05:00 AM.\n  Event time = 10:00:00. Processing time = 10:05:00."} />
          <p><strong>Why this matters</strong>: If you count "clicks per minute" by processing time, a delayed event from 10:00 arriving at 10:05 gets counted in the 10:05 window {"\u2192"} wrong answer.</p>
          <p><strong>Solution</strong>: Window by event time. Late events update the correct window retroactively.</p>
          <h3>Watermarks</h3>
          <p>A watermark is a threshold that declares: "No events with event time &lt; T will arrive after this point."</p>
          <AsciiDiagram diagram={diagram1} />
          <p><strong>Watermark strategies</strong>:</p>
          <ul>
  <li><strong>Periodic</strong>: Emit watermark every N milliseconds (simpler, common)</li>
  <li><strong>Punctuated</strong>: Emit watermark on specific events (more precise, complex)</li>
  <li><strong>Bounded out-of-orderness</strong>: \<code>watermark = max_event_time_seen - allowed_lateness\</code></li>
</ul>
          <h3>Windowing</h3>
          <p>Windowing divides an unbounded stream into finite chunks for aggregation.</p>
          <ContentTable headers={["Window Type","How It Works","Use Case","Example"]} rows={tableData_1} />
          <CodeBlock language="text" code={"Tumbling (size=5 min):\n  [0-5] [5-10] [10-15] [15-20]\n\nSliding (size=5 min, slide=1 min):\n  [0-5] [1-6] [2-7] [3-8] [4-9] ...\n\nSession (gap=5 min inactivity):\n  [user_activity_0.....idle_5min] [user_activity_1.....idle_5min]"} />
          <h3>Late Data Handling</h3>
          <p>Events arriving after the watermark (late data) have three options:</p>
          <ContentTable headers={["Strategy","Behavior","When to Use"]} rows={tableData_2} />
          <h3>State and Checkpoints</h3>
          <p><strong>State</strong>: What the operator remembers across events (counters, aggregations, join tables).</p>
          <p><strong>Checkpoint</strong>: A consistent snapshot of all operator states, saved to durable storage (HDFS, S3).</p>
          <p>On failure:</p>
          <ol>
  <li>Restart from most recent checkpoint</li>
  <li>Replay events from the offset stored in the checkpoint</li>
  <li>Restored state + replay = exactly-once processing (with idempotent sinks)</li>
</ol>
          <h3>Fault Tolerance Models</h3>
          <ContentTable headers={["Model","Guarantee","How","Example"]} rows={tableData_3} />
          <h3>Stream Joins</h3>
          <p>Joining streams is significantly harder than joining tables:</p>
          <ContentTable headers={["Join Type","How It Works","Challenge"]} rows={tableData_4} />
          <h3>Processing Models</h3>
          <ContentTable headers={["Model","How","Tools","Best For"]} rows={tableData_5} />
          <h3>Production Concerns</h3>
          <h3>Backpressure</h3>
          <p>When consumers are slower than producers: pipeline operators buffer events {"\u2192"} memory fills {"\u2192"} pipeline crashes.</p>
          <p><strong>Handling</strong>:</p>
          <ul>
  <li><strong>Flink</strong>: Natural backpressure — slow consumer slows all upstream operators and sources</li>
  <li><strong>Kafka Streams</strong>: Consumer lag grows; monitor and alert; auto-scale consumers</li>
  <li><strong>Manual</strong>: Rate-limit producers; add queue between stages</li>
</ul>
          <h3>State Size Management</h3>
          <p>State grows with unique keys seen. A windowed aggregation on 100M unique keys = massive state.</p>
          <p><strong>Solutions</strong>:</p>
          <ul>
  <li><strong>TTL on state</strong>: Expire state entries not updated in N time</li>
  <li><strong>RocksDB backend</strong>: Spill state to disk (not purely in-memory)</li>
  <li><strong>Approximate algorithms</strong>: Count-Min Sketch, HyperLogLog for bounded-memory aggregation</li>
  <li><strong>Key eviction</strong>: Remove stale keys; accept approximate results</li>
</ul>
          <h3>Reprocessing</h3>
          <p>Reprocessing = replay the entire stream with updated logic (bug fix, new feature).</p>
          <ul>
  <li><strong>Kafka</strong>: Reset consumer offsets to earliest {"\u2192"} replay</li>
  <li><strong>Flink</strong>: Savepoints enable stop {"\u2192"} update {"\u2192"} restart from savepoint with new code</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_6} />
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
  <li><strong>Stream Processing (Flink)</strong> (Problem 6 Batch 2): Core design — windowing, watermarks, state, exactly-once</li>
  <li><strong>Analytics Pipeline</strong> (Problem 9 Batch 2): Lambda/Kappa architecture; stream + batch unification</li>
  <li><strong>Fraud Detection</strong> (Problem 27): Real-time feature computation over transaction stream</li>
  <li><strong>Trending Topics</strong> (Problem 7 Batch 2): Sliding window counting + heavy hitters algorithm</li>
  <li><strong>Top K Rankings</strong> (Problem 8 Batch 2): Stream aggregation with min-heap merge</li>
  <li><strong>CDC Pipeline</strong> (Problem 31 Batch 2): Stream processing for change data capture transformations</li>
  <li><strong>Ad Click Prediction</strong> (Problem 28 Batch 2): Stream processing for real-time feature updates</li>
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
  <li>Stream processing = continuous computation on unbounded event streams</li>
  <li>Event time (when it happened) vs Processing time (when system processed it)</li>
  <li>Watermarks: "no events &lt; T expected after this" {"\u2192"} window finalization</li>
  <li>Windowing: tumbling (fixed, non-overlapping), sliding (fixed, overlapping), session (activity-gap based)</li>
  <li>Late data: discard, update-and-re-emit, or side output</li>
  <li>State + checkpointing = fault tolerance. Restore from checkpoint + replay = at-least-once/exactly-once.</li>
  <li>Backpressure: slow consumer slows entire pipeline (natural in Flink, visible as lag in Kafka)</li>
  <li>Lambda (batch + speed) vs Kappa (stream only): Kappa simpler; batch = replay from beginning</li>
  <li>When NOT to use: hourly aggregation (use cron + SQL), single event per day (not a stream), when correctness &gt; freshness</li>
</ul>
        </div>
      ),
    },
  ],
};
