import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagramOverview, diagram1, diagram2, diagram3, diagram4, diagram5 } from "./ascii";

export const title = "Kafka Architecture and Guarantees";
export const summary = "Kafka is the standard for high-throughput async processing and durable event streaming in modern system architecture.";

const tableTradeoffs = [
  {
    "benefit": "**High Throughput** (millions of events/sec via sequential I/O and zero-copy)",
    "cost": "**Operational Complexity** (managing partitions, ZooKeeper/KRaft metadata, and client configs)"
  },
  {
    "benefit": "**Durable Retries & Message Replay** (allows historic data replay and easy recovery)",
    "cost": "**Eventual Consistency** (readers might experience slight lag or delay across partitions)"
  },
  {
    "benefit": "**Asynchronous Decoupling** (isolates producers from consumer downtime/spikes)",
    "cost": "**Harder Debugging** (tracing requests across async boundaries is complex)"
  }
];

const tableUsage = [
  {
    "problem": "WhatsApp Message Queueing",
    "usage": "Broker-style message delivery queue"
  },
  {
    "problem": "Real-time Activity Feeds (e.g. LinkedIn, Twitter)",
    "usage": "Fanout event pipelines to processing workers"
  },
  {
    "problem": "Uber Proximity / Dispatch matching",
    "usage": "Geo-partitioned streaming pipeline to match riders and drivers"
  },
  {
    "problem": "Application Metrics & Clickstream (Netflix, YouTube)",
    "usage": "High-volume telemetry ingestion and log aggregation"
  },
  {
    "problem": "Database Audit Logging / Change Data Capture (CDC)",
    "usage": "Compacted state capture events streamed to search engines (Elasticsearch)"
  }
];

export const content: ConceptContent = {
  slug: "18-kafka-architecture-and-guarantees",
  title,
  summary,
  order: 18,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Kafka is a distributed, partitioned, replicated, append-only event log.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">High-throughput, durable asynchronous event streaming and ingestion.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Event-driven pipelines, real-time analytics, decoupled microservices, and log aggregation.</p>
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
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">⚡ Durable Event Pipeline</p>
              <p className="text-xs mt-1">Unlike transient queues that delete items on consume, Kafka is a permanent record of truth on disk.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📥 Pull-Based Consumption</p>
              <p className="text-xs mt-1">Consumers poll the broker for data at their own pace, naturally resolving the backpressure problem.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📊 Partitioned Ordered Log</p>
              <p className="text-xs mt-1">Concurrency is scaled by breaking topics into partitions. Ordering is strictly guaranteed <strong>only</strong> within a partition.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🛡️ Shock-Absorbing Async Layer</p>
              <p className="text-xs mt-1">Acts as a massive buffer that isolates fast upstream systems from slower database updates downstream.</p>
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
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">You require high-volume data ingestion, async event decoupling, or replayable streams.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Tight synchronous coupling, system cascading outages, and downstream write exhaustion.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Write scalability, event ordering per entity, high-throughput durability, and reliable retries.</p>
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
          <p className="text-sm">Here is where Kafka sits in the system, how data gets routed, and how consumers coordinate:</p>
          <AsciiDiagram diagram={diagramOverview} />
          
          <h3>The Partition Model</h3>
          <p className="text-sm">Each topic consists of one or more partitions distributed across the cluster. Partitions allow Kafka to scale horizontally:</p>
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
            <li><strong>Partition-Level Ordering</strong>: Messages are ordered strictly within a single partition, not globally across the topic.</li>
            <li><strong>High Throughput via Sequential Writes</strong>: Kafka writes to disk sequentially (O(1) append speed), leveraging disk cache.</li>
            <li><strong>Zero-Copy Message Transfer</strong>: Data is copied directly from disk to network sockets without crossing into user-space memory.</li>
            <li><strong>Durable & Replayable Consumers</strong>: Messages remain in the log even after consumption, allowing consumers to replay history.</li>
            <li><strong>Decoupled Pull Protocol</strong>: Consumers request batches when they are ready, preventing memory exhaustion.</li>
          </ul>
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
          <div className="stack-md">
            <div className="p-4 rounded-xl border border-line bg-panel">
              <span className="text-sm font-bold text-accent">🔥 Hot Partitions (Skew)</span>
              <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> When key-based partitioning (e.g. partition by country code) sends a massive percentage of traffic to a single partition (like key: 'US'), overloading that broker while others sit idle.</p>
              <p className="text-xs mb-2"><strong>Mitigation:</strong> Introduce composite partition keys (e.g. <code>user_id + '_' + event_type</code>) or add random salt suffixes to distribute heavy workloads evenly.</p>
              <AsciiDiagram diagram={diagram2} />
            </div>

            <div className="p-4 rounded-xl border border-line bg-panel">
              <span className="text-sm font-bold text-accent">🐢 Consumer Lag</span>
              <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Downstream consumers process events slower than producers are publishing them, causing the consumer to fall further behind (lag grows). This can exhaust storage or delay business workflows.</p>
              <p className="text-xs"><strong>Mitigation:</strong> Add more partitions to the topic and increase consumer instances within the Consumer Group (up to the partition limit) or optimize consumer processing with batching/multi-threading.</p>
            </div>

            <div className="p-4 rounded-xl border border-line bg-panel">
              <span className="text-sm font-bold text-accent">🛑 Rebalance Pauses (Stop-The-World)</span>
              <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> When a consumer joins or leaves the group (or crashes/fails to heartbeat), Kafka stops processing all partitions to reassign them among surviving group members, inducing periodic latency spikes.</p>
              <p className="text-xs font-mono mb-2"><strong>Mitigation:</strong> Tune heartbeat intervals (<code>session.timeout.ms</code>) and use Static Group Membership (Kafka 2.3+) to prevent rebalances during short networking blips or rolling deployments.</p>
              <AsciiDiagram diagram={diagram4} />
            </div>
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
          <ContentTable headers={["Problem", "Usage"]} rows={tableUsage} />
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
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Kafka When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You need async, fire-and-forget workflows with bulletproof durability.</li>
              <li>You must replay and re-process historic messages (e.g. rebuilding read-model caches).</li>
              <li>You require event ordering strictly per entity (e.g. tracking banking transaction ledger events).</li>
              <li>You face high-volume streaming ingest (clickstreams, metrics, IoT sensors).</li>
              <li>Multiple independent microservices need to consume the exact same stream of events.</li>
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
            <li><strong>Replication & Quorums</strong> (how leaders replicate writes to followers safely)</li>
            <li><strong>Event Sourcing & CQRS</strong> (using an append-only log to build projection engines)</li>
            <li><strong>Stream Processing</strong> (real-time stream manipulations via Apache Flink / Spark)</li>
            <li><strong>Change Data Capture (CDC)</strong> (turning DB updates into clean event streams)</li>
            <li><strong>Write-Ahead Log (WAL)</strong> (durable sequential logging used in databases)</li>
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
          <h3>ISR & Durability Mathematics</h3>
          <p className="text-sm">Kafka achieves partition reliability via replication. The leader replica handles all client reads and writes. Followers that are caught up with the leader form the <strong>ISR (In-Sync Replicas)</strong> set:</p>
          <AsciiDiagram diagram={diagram3} />
          <p className="text-sm">To balance write speed against durability risk, tune the producer's <code>acks</code> configuration:</p>
          <ul>
            <li><code>acks=0</code>: Producer fire-and-forget. Zero durability guarantee.</li>
            <li><code>acks=1</code>: Returns success the instant the leader broker writes it locally. Risk: leader dies before replication.</li>
            <li><code>acks=all</code>: Leader writes locally and waits for all active ISR followers to sync. Full durability, higher write latency.</li>
          </ul>
          
          <h3>Log Compaction Internals</h3>
          <p className="text-sm">Normally, Kafka purges logs by age (TTL) or log size limit. But for key-value streams (like database records captured via CDC), we only care about the latest state of a key. <strong>Log Compaction</strong> periodically garbage-collects old keys, keeping only the final updated version per key:</p>
          <AsciiDiagram diagram={diagram5} />
          
          <h3>Zero-Copy Reads & OS Page Cache</h3>
          <p className="text-sm">Traditional brokers read file contents into kernel buffer, copy them to user-space application memory, copy them back to kernel socket buffer, and then to network card. Kafka bypasses this entirely using the <strong>sendfile</strong> system call. The OS transfers data directly from the kernel page cache to the network NIC, eliminating CPU overhead and context switches.</p>

          <h3>ZooKeeper vs KRaft Consensus</h3>
          <p className="text-sm">Historically, Kafka relied on ZooKeeper to manage cluster states, partition assignments, and broker membership. Under KRaft (modern Kafka), consensus is integrated directly into Kafka brokers using a customized <strong>Raft-based metadata log</strong>. This eliminates the external coordination dependency, allows instant cluster boots, and supports millions of partitions.</p>

          <h3>Retention vs Compaction: Know Your Stream Type</h3>
          <p className="text-sm">Kafka offers two log lifecycle modes — choosing wrong breaks downstream consumers:</p>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>Time/size retention (delete)</strong>: Old segments drop after N days or N GB. Correct for clickstreams, metrics, and audit logs where history beyond the window is worthless.</li>
            <li><strong>Log compaction</strong>: Keeps the latest record per key forever; tombstones with null values delete keys. Correct for CDC changelog topics where consumers rebuild current state from the log.</li>
          </ul>
          <p className="text-sm"><strong>Event sourcing pitfall:</strong> Never enable compaction on an append-only event-sourcing topic where every state transition must be preserved — compaction garbage-collects intermediate events and destroys the audit trail. Pair event sourcing with infinite retention (delete policy disabled) or external snapshot + archive, not key compaction.</p>
        </div>
      )
    }
  ]
};
