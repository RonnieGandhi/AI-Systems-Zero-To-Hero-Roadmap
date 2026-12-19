import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagramOverview, diagram1, diagram2, diagram3, diagram4, diagram5, diagram6 } from "./ascii";

export const title = "Kafka Architecture and Guarantees";
export const summary = "Kafka is a distributed append-only log for high-throughput event streaming. Producers write to partitioned topics, while consumer groups pull at their own pace and can replay history when retention allows.";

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
    "problem": "Order Fulfillment Pipeline",
    "usage": "Durable event log decoupling checkout from inventory, shipping, and notification workers"
  },
  {
    "problem": "Real-time Activity Feeds (e.g. LinkedIn, Twitter)",
    "usage": "Fanout event pipelines to processing workers"
  },
  {
    "problem": "Ride Dispatch Matching (illustrative design)",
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
          <p className="text-sm mb-3">Kafka is the answer when multiple consumers need to replay the same event stream, not when you need a simple task queue. We think in topics, partitions, offsets, and consumer groups.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">A distributed, partitioned, replicated append-only event log. Brokers store topics split into ordered partitions, and replication keeps data available when nodes fail.</p>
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
          <p className="text-sm text-muted mb-2">Kafka is not a task queue, it is a <strong>replayable log</strong>. Think &quot;who needs to read this stream, in what order, and for how long?&quot; before drawing a broker box. Contrast with <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link> for consume-once tasks, and the <Link prefetch={false} href="/system-design/problems/32-distributed-message-broker" className="content-internal-link">Distributed Message Broker</Link> problem for a full broker design interview.</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">⚡ Durable Event Pipeline</p>
              <p className="text-xs mt-1">Unlike transient queues that delete messages after ACK, Kafka retains records on disk for a configurable window. Consumers read from an offset and can rewind.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📥 Pull-Based Consumption</p>
              <p className="text-xs mt-1">Consumers poll brokers on their own schedule. Slow consumers simply fall behind (consumer lag) instead of overwhelming the broker with push traffic.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📊 Partitioned Ordered Log</p>
              <p className="text-xs mt-1">Concurrency is scaled by breaking topics into partitions. Ordering is strictly guaranteed <strong>only</strong> within a partition.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🛡️ Shock-Absorbing Async Layer</p>
              <p className="text-xs mt-1">Sits between fast producers and slower downstream writers, absorbing bursts so spikes do not propagate as synchronous load.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">The classic mistake is using Kafka like SQS. Emphasize ordering is per-partition only, consumers track offsets, and retention means replay is possible. If they ask about exactly-once, mention idempotent producers plus transactional writes, and note that it is hard and applies to read-process-write flows inside Kafka (a side effect in an external database is still at-least-once unless the consumer is idempotent).</p>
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
          <p className="text-sm mb-2">Kafka fits when multiple consumers need the same durable, replayable stream, not for simple task queues. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">You require high-volume data ingestion, async event decoupling, or replayable streams.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Tight synchronous coupling, cascading outages when one service slows down, and downstream databases overwhelmed by write spikes.</p>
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
          <p className="text-sm">Walk write and read paths as interview steps. <strong>Step 1 (produce):</strong> the producer batches records and picks a partition via key hash. <strong>Step 2 (replicate):</strong> the leader appends to the log, and ISR followers sync before acks=all. <strong>Step 3 (consume):</strong> the consumer group polls batches and tracks an offset per partition. <strong>Step 4 (commit offset):</strong> after processing, commit the offset, which is at-least-once by default. <strong>Step 5 (scale):</strong> add partitions and consumers up to the partition count, and state that ordering is per-partition only.</p>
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
          <p className="text-sm mb-2">Partition keys, ISR, and pull-based consumption are the characteristics we cite on the whiteboard:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Message record shape</strong>: Each record has a value (payload), optional key (partition routing), timestamp, and headers (metadata). Ordering is by offset within a partition, not by timestamp.</li>
            <li><strong>Partition-Level Ordering</strong>: Messages are ordered strictly within a single partition, not globally across the topic.</li>
            <li><strong>Partition key routing</strong>: Messages with the same key land on the same partition, preserving order per entity (e.g., per match, per user, per order).</li>
            <li><strong>High Throughput via Sequential Writes</strong>: Kafka appends to partition logs sequentially, which maps well to disk and OS page cache.</li>
            <li><strong>Zero-Copy Message Transfer</strong>: Data is copied directly from disk to network sockets without crossing into user-space memory.</li>
            <li><strong>Offset-based progress</strong>: Consumers track their read position per partition and commit offsets back to Kafka. On restart they resume from the last commit (at-least-once by default).</li>
            <li><strong>Decoupled Pull Protocol</strong>: Consumers request batches when they are ready, preventing memory exhaustion.</li>
          </ul>
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Emphasize ordering is per-partition only. If they ask exactly-once, mention idempotent producers plus transactional writes, then say it is hard and that most teams aim for at-least-once with idempotent consumers.</p>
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
          <p className="text-sm mb-2">Throughput and replay cost operational complexity and eventual consumer lag, so we compare:</p>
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
          <p className="text-sm mb-2">Hot partitions, consumer lag, and rebalance pauses are the usual failures, so we lead with mitigations before diagrams:</p>
          <div className="stack-md">
            <div className="p-4 rounded-xl border border-line bg-panel">
              <span className="text-sm font-bold text-accent">🔥 Hot Partitions (Skew)</span>
              <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> When key-based partitioning (e.g. partition by country code) sends a massive percentage of traffic to a single partition (like key: 'US'), overloading that broker while others sit idle.</p>
              <p className="text-xs mb-2"><strong>Mitigation:</strong> Introduce composite partition keys (e.g. <code>user_id + '_' + event_type</code>) or add random salt suffixes to distribute heavy workloads evenly, accepting that salting gives up ordering for that key.</p>
              <AsciiDiagram diagram={diagram2} />
            </div>

            <div className="p-4 rounded-xl border border-line bg-panel">
              <span className="text-sm font-bold text-accent">🐢 Consumer Lag</span>
              <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Downstream consumers process events slower than producers are publishing them, causing the consumer to fall further behind (lag grows). This can exhaust storage or delay business workflows.</p>
              <p className="text-xs mb-2"><strong>Mitigation:</strong> Add more partitions to the topic (note that this changes the key-to-partition mapping for new records, so per-key ordering across the change is not preserved) and increase consumer instances within the Consumer Group (up to the partition count) or optimize consumer processing with batching/multi-threading.</p>
              <AsciiDiagram diagram={diagram4} />
            </div>

            <div className="p-4 rounded-xl border border-line bg-panel">
              <span className="text-sm font-bold text-accent">🛑 Rebalance Pauses (Stop-The-World)</span>
              <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> When a consumer joins or leaves the group (or crashes or fails to heartbeat), the group rebalances. With the classic eager protocol every consumer revokes all of its partitions, pauses, then receives a new assignment, which induces latency spikes. The cooperative protocol (Kafka 2.4+) moves only the affected partitions.</p>
              <p className="text-xs font-mono mb-2"><strong>Mitigation:</strong> Tune <code>session.timeout.ms</code>, <code>heartbeat.interval.ms</code>, and <code>max.poll.interval.ms</code> so slow processing is not mistaken for a dead consumer. Use Static Group Membership (<code>group.instance.id</code>, Kafka 2.3+) and the cooperative assignor to avoid rebalances during short network blips or rolling deployments.</p>
              <AsciiDiagram diagram={diagram6} />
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
          <p className="text-sm mb-2">These HLD problems map to Kafka when replay, fan-out, or per-entity ordering matter:</p>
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
          <p className="text-sm mb-2">Choose Kafka over SQS/Rabbit when replay, multiple independent consumers, or high-volume ingest dominate:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Kafka When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You need async, fire-and-forget workflows with durable delivery (tune producer <code>acks</code> and replication for your SLA).</li>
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
          <p className="text-sm">Kafka connects to event sourcing, stream processing, durability internals, and broker design problems. The distinction between a consume-once task queue and a durable replayable log, including when RabbitMQ or SQS beats Kafka, is drawn in <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link>. Using the log itself as the system of record, with projections built on top, is the heart of <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing and CQRS</Link>. The Flink and Kafka Streams consumers that compute over the stream are covered in <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link>. The same sequential-append durability idea lives inside databases as the <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">Write-Ahead Log</Link>. And the end-to-end broker design with partitions, ISR, and compaction is the <Link prefetch={false} href="/system-design/problems/32-distributed-message-broker" className="content-internal-link">Distributed Message Broker</Link> problem.</p>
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
          <p className="text-sm">Kafka achieves partition reliability via replication. The leader replica handles producer writes and consumer reads (by default). Followers that are caught up with the leader form the <strong>ISR (In-Sync Replicas)</strong> set, and lagging replicas drop out of the <code>acks=all</code> quorum:</p>
          <AsciiDiagram diagram={diagram3} />
          <p className="text-sm">To balance write speed against durability risk, tune the producer's <code>acks</code> configuration:</p>
          <ul>
            <li><code>acks=0</code>: Producer fire-and-forget. Zero durability guarantee.</li>
            <li><code>acks=1</code>: Returns success the instant the leader broker writes it locally. Risk: leader dies before replication.</li>
            <li><code>acks=all</code>: Leader writes locally and waits until every replica currently in the ISR has the record. Durability also depends on <code>min.insync.replicas</code> (for example 2 with replication factor 3), because if the ISR shrinks to just the leader, <code>acks=all</code> alone no longer protects against a leader loss. Higher write latency.</li>
          </ul>
          
          <h3>Log Compaction Internals</h3>
          <p className="text-sm">Normally, Kafka deletes old log segments by age (<code>retention.ms</code>, default 7 days) or by size (<code>retention.bytes</code>, unlimited by default). But for key-value streams (like database records captured via CDC), we only care about the latest state of a key. <strong>Log Compaction</strong> periodically garbage-collects old keys, keeping only the final updated version per key:</p>
          <AsciiDiagram diagram={diagram5} />
          
          <h3>Zero-Copy Reads & OS Page Cache</h3>
          <p className="text-sm">Traditional brokers read file contents into kernel buffer, copy them to user-space application memory, copy them back to kernel socket buffer, and then to network card. Kafka bypasses this entirely using the <strong>sendfile</strong> system call. The OS transfers data directly from the kernel page cache to the network NIC, cutting CPU copies and context switches. Zero-copy does not apply when brokers encrypt traffic with TLS, because the data must pass through user space.</p>

          <h3>ZooKeeper vs KRaft Consensus</h3>
          <p className="text-sm">Historically, Kafka relied on ZooKeeper to manage cluster states, partition assignments, and broker membership. Under KRaft (modern Kafka), consensus is integrated directly into Kafka brokers using a customized <strong>Raft-based metadata log</strong>. This removes the external coordination dependency, speeds up controller failover and recovery, and raises the practical partition limit per cluster. KRaft became production-ready in Kafka 3.3, and ZooKeeper mode was removed in Kafka 4.0.</p>

          <h3>Retention vs Compaction: Know Your Stream Type</h3>
          <p className="text-sm">Kafka offers two log lifecycle modes, and choosing wrong breaks downstream consumers:</p>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>Time or size retention (delete)</strong>: Old segments drop after N days or N GB. Correct for clickstreams, metrics, and audit logs where history beyond the window is worthless.</li>
            <li><strong>Log compaction</strong>: Keeps the latest record per key forever, and tombstones with null values delete keys. Correct for CDC changelog topics where consumers rebuild current state from the log.</li>
          </ul>
          <p className="text-sm"><strong>Event sourcing pitfall:</strong> Never enable compaction on an append-only event-sourcing topic where every state transition must be preserved, because compaction garbage-collects intermediate events and destroys the audit trail. Pair event sourcing with unlimited retention (<code>retention.ms=-1</code> with the delete policy) or an external snapshot and archive, not key compaction.</p>
        </div>
      )
    }
  ]
};
