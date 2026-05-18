import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3, diagram4, diagram5 } from "./ascii";

export const title = "Kafka Architecture and Guarantees";
export const summary = "Kafka is the 'go deeper' topic for async architecture questions. evaluators who ask about Kafka are testing: (1) Do you understand partitions as the unit of ...";

const tableData_0 = [
  {
    "component": "**Topic**",
    "role": "Logical channel for a category of events (\\`orders\\`, \\`user-clicks\\`, \\`page-views\\`)"
  },
  {
    "component": "**Partition**",
    "role": "Ordered, immutable sequence of messages within a topic. Unit of parallelism and ordering."
  },
  {
    "component": "**Producer**",
    "role": "Writes messages to topic partitions. Can specify partition explicitly or let Kafka hash the key."
  },
  {
    "component": "**Consumer**",
    "role": "Reads messages from partitions sequentially by offset."
  },
  {
    "component": "**Consumer Group**",
    "role": "Set of consumers that cooperatively consume from a topic. Each partition is assigned to exactly one consumer in the group."
  },
  {
    "component": "**Broker**",
    "role": "Kafka server. Stores partitions, handles produce/consume requests."
  },
  {
    "component": "**ZooKeeper / KRaft**",
    "role": "Cluster metadata: controller election, broker membership, topic config. (KRaft replaces ZooKeeper in modern Kafka.)"
  },
  {
    "component": "**Replication**",
    "role": "Each partition has a leader broker + N follower brokers for fault tolerance."
  }
];

const tableData_1 = [
  {
    "more_partitions": "Higher parallelism (more consumers can work concurrently)",
    "fewer_partitions": "Lower overhead per broker (metadata, file handles)"
  },
  {
    "more_partitions": "Higher throughput ceiling",
    "fewer_partitions": "Better for ordering-dependent workloads"
  },
  {
    "more_partitions": "More memory/CPU per broker (each partition has overhead)",
    "fewer_partitions": "Faster rebalancing (fewer partitions to reassign)"
  },
  {
    "more_partitions": "Consumer group rebalance takes longer",
    "fewer_partitions": "Simpler operational model"
  }
];

const tableData_2 = [
  {
    "key_choice": "**Same key for related events**",
    "behavior": "All events for same entity in same partition → ordered",
    "when_to_use": "User timeline events, order status updates, session events"
  },
  {
    "key_choice": "**Random/NULL key**",
    "behavior": "Round-robin distribution",
    "when_to_use": "High-throughput with no ordering requirement"
  },
  {
    "key_choice": "**Composite key**",
    "behavior": "\\`user_id + event_type\\` → fine-grained distribution",
    "when_to_use": "Mixed event types per user"
  },
  {
    "key_choice": "**Bad key (low cardinality)**",
    "behavior": "Few unique values → skew → some partitions idle, others overloaded",
    "when_to_use": "Never. Always ensure key cardinality >> partition count"
  }
];

const tableData_3 = [
  {
    "acks": "\\`acks=0\\`",
    "behavior": "Producer doesn't wait for broker ack",
    "durability": "No guarantee (data loss on broker failure)",
    "latency": "Lowest"
  },
  {
    "acks": "\\`acks=1\\`",
    "behavior": "Leader broker writes to local log → acks",
    "durability": "Leader crash before replication → data loss",
    "latency": "Low"
  },
  {
    "acks": "\\`acks=all\\`",
    "behavior": "All in-sync replicas confirm → acks",
    "durability": "No data loss (as long as ≥1 ISR survives)",
    "latency": "Higher"
  },
  {
    "acks": "\\`min.insync.replicas\\`",
    "behavior": "Minimum ISR count required for writes to succeed",
    "durability": "Balance between durability and availability",
    "latency": "When < min, writes rejected"
  }
];

const tableData_4 = [
  {
    "criterion": "**Throughput**",
    "kafka": "Millions/sec",
    "rabbitmq": "5K–20K/sec",
    "sqs": "Unlimited (auto-scales)"
  },
  {
    "criterion": "**Message retention**",
    "kafka": "Days to forever",
    "rabbitmq": "Until consumed",
    "sqs": "Up to 14 days"
  },
  {
    "criterion": "**Message replay**",
    "kafka": "Yes (seek offset)",
    "rabbitmq": "No",
    "sqs": "No"
  },
  {
    "criterion": "**Ordering**",
    "kafka": "Partition-level",
    "rabbitmq": "FIFO queue (limited throughput)",
    "sqs": "FIFO queue (300/sec)"
  },
  {
    "criterion": "**Push vs Pull**",
    "kafka": "Pull (consumer polls)",
    "rabbitmq": "Push (broker pushes to consumer)",
    "sqs": "Pull (long polling)"
  },
  {
    "criterion": "**Complex routing**",
    "kafka": "No (simple topic/partition)",
    "rabbitmq": "Yes (exchanges, bindings, routing keys)",
    "sqs": "Simple queue"
  },
  {
    "criterion": "**Operational complexity**",
    "kafka": "High (ZooKeeper, broker tuning, partition rebalancing)",
    "rabbitmq": "Medium",
    "sqs": "Low (fully managed)"
  },
  {
    "criterion": "**Best for**",
    "kafka": "Event streaming, analytics, CDC, high-throughput ingest",
    "rabbitmq": "Task distribution, RPC-style async, complex routing",
    "sqs": "Simple queuing, serverless consumers, zero ops"
  }
];

const tableData_5 = [
  {
    "trap": "Expecting global ordering",
    "why_it_kills_you": "Kafka orders within partition, not across",
    "how_to_avoid": "\"We partition by user_id so all events for a user are ordered\""
  },
  {
    "trap": "Bad partition key → skew",
    "why_it_kills_you": "Some partitions idle, others overwhelmed",
    "how_to_avoid": "High-cardinality key; monitor partition sizes"
  },
  {
    "trap": "Consumer > partitions",
    "why_it_kills_you": "Extra consumers sit idle (waste)",
    "how_to_avoid": "Partitions >= max consumer parallelism"
  },
  {
    "trap": "Ignoring rebalance impact",
    "why_it_kills_you": "Consumer restarts cause stop-the-world",
    "how_to_avoid": "Static group membership; session timeout tuning"
  },
  {
    "trap": "Kafka for low-throughput task queue",
    "why_it_kills_you": "Kafka overhead not justified; RabbitMQ/SQS simpler",
    "how_to_avoid": "Match tool to workload complexity"
  },
  {
    "trap": "No replication",
    "why_it_kills_you": "Data loss on broker failure",
    "how_to_avoid": "\\`replication.factor=3\\` + \\`acks=all\\` + \\`min.insync.replicas=2\\`"
  },
  {
    "trap": "Assuming exactly-once end-to-end",
    "why_it_kills_you": "Kafka EOS is producer-broker only; consumer must still be idempotent",
    "how_to_avoid": "\"Idempotent consumer + idempotent producer = effectively exactly-once\""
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
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Kafka is the "go deeper" topic for async architecture questions. evaluators who ask about Kafka are testing: (1) Do you understand partitions as the unit of parallelism? (2) Can you pick partition keys to avoid skew? (3) Do you understand the consumer group rebalancing problem? (4) Where does Kafka fit vs RabbitMQ vs a database? A candidate who uses Kafka for task distribution (that's what RabbitMQ/SQS is for) misunderstands the tool.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <h3>The Log Model</h3>
          <p>Kafka is a distributed, partitioned, replicated commit log. Data is NOT deleted after consumption — it's retained according to policy.</p>
          <AsciiDiagram diagram={diagram1} />
          <h3>Key Components</h3>
          <ContentTable headers={["Component","Role"]} rows={tableData_0} />
          <h3>Partitions — The Critical Concept</h3>
          <h3>Why Partitions Matter</h3>
          <ol>
  <li><strong>Parallelism</strong>: Multiple consumers can read from different partitions concurrently {"\u2192"} horizontal throughput scaling</li>
  <li><strong>Ordering</strong>: Messages within a partition are strictly ordered (no global ordering)</li>
  <li><strong>Scalability</strong>: A topic can span many brokers; each broker hosts some partitions</li>
  <li><strong>Key-based routing</strong>: Messages with the same key go to the same partition {"\u2192"} ordered processing per key</li>
</ol>
          <h3>Partition Count Trade-offs</h3>
          <ContentTable headers={["More Partitions","Fewer Partitions"]} rows={tableData_1} />
          <p><strong>Rule of thumb</strong>: Partition count = max(expected throughput / partition, desired consumer parallelism). Typical range: 1–100 per topic for moderate scale; 100–1000 for very high throughput.</p>
          <h3>Partition Key Selection</h3>
          <p>The partition key determines which partition a message lands on:</p>
          <CodeBlock language="text" code={"partition = hash(key) % num_partitions"} />
          <ContentTable headers={["Key Choice","Behavior","When to Use"]} rows={tableData_2} />
          <h3>Partition Skew</h3>
          <AsciiDiagram diagram={diagram2} />
          <p>If you partition by country, US traffic dominates. Solution: partition by \<code>(country, user_id)\</code> or \<code>(country, hour_bucket)\</code>.</p>
          <h3>Replication and Durability</h3>
          <h3>In-Sync Replicas (ISR)</h3>
          <p>Each partition has a leader replica and follower replicas. Followers that are caught up form the ISR set.</p>
          <AsciiDiagram diagram={diagram3} />
          <h3>Acknowledgment Modes (acks)</h3>
          <ContentTable headers={["\\`acks\\`","Behavior","Durability","Latency"]} rows={tableData_3} />
          <p><strong>Production best practice</strong>: \<code>acks=all\</code> + \<code>min.insync.replicas=2\</code> (for 3-replica setup). Allows 1 broker failure while maintaining durability.</p>
          <h3>Consumer Groups and Rebalancing</h3>
          <h3>Consumer Group Model</h3>
          <AsciiDiagram diagram={diagram4} />
          <h3>Rebalancing</h3>
          <p>When consumer joins or leaves group, partitions are reassigned. During rebalancing, consumption pauses (stop-the-world).</p>
          <p><strong>Rebalance triggers</strong>:</p>
          <ul>
  <li>Consumer joins group (scale up)</li>
  <li>Consumer leaves (scale down, crash, or heartbeat timeout)</li>
  <li>New partitions added to topic</li>
</ul>
          <p><strong>Performance impact</strong>: Rebalance is expensive. Minimize by:</p>
          <ul>
  <li>Choosing appropriate \<code>session.timeout.ms\</code> and \<code>heartbeat.interval.ms\</code> (not too aggressive)</li>
  <li>Using \<code>group.initial.rebalance.delay.ms\</code> to defer rebalance during rolling restarts</li>
  <li>Avoiding frequent consumer scale up/down</li>
  <li>Using static group membership (Kafka 2.3+) to avoid rebalance on temporary disconnection</li>
</ul>
          <h3>Offset Management</h3>
          <p>Consumers track their position via offsets:</p>
          <ul>
  <li><strong>Auto-commit</strong> (\<code>enable.auto.commit=true\</code>): Kafka commits offset periodically. At-most-once or at-least-once depending on commit timing.</li>
  <li><strong>Manual commit</strong>: Consumer commits after processing. Guarantees at-least-once if commit after process.</li>
  <li><strong>Commit after process</strong>: Process msg {"\u2192"} commit offset. If crash before commit {"\u2192"} duplicate processing.</li>
  <li><strong>Commit before process</strong>: Commit offset {"\u2192"} process. If crash during process {"\u2192"} message lost. Avoid.</li>
</ul>
          <h3>Kafka vs RabbitMQ vs SQS — When to Use What</h3>
          <ContentTable headers={["Criterion","Kafka","RabbitMQ","SQS"]} rows={tableData_4} />
          <h3>Log Compaction</h3>
          <p>Normal retention: delete messages older than N days.</p>
          <p>Compacted topics: keep only the latest value per key.</p>
          <AsciiDiagram diagram={diagram5} />
          <p>Use for: CDC (always have latest DB row), configuration topics, snapshot-style state.</p>
          <h3>Exactly-Once Semantics (EOS) in Kafka</h3>
          <p>Kafka supports "exactly-once" between producer and broker (idempotent producer) and within stream processing (Kafka Streams transactional).</p>
          <p><strong>Idempotent producer</strong> (\<code>enable.idempotence=true\</code>):</p>
          <ul>
  <li>Producer assigned a Producer ID (PID)</li>
  <li>Each message has PID + sequence number</li>
  <li>Broker deduplicates by PID + sequence number</li>
  <li>Eliminates duplicates from producer retries (but NOT from consumer reprocessing)</li>
</ul>
          <p><strong>Transactions</strong> (\<code>transactional.id\</code>):</p>
          <ul>
  <li>Write to multiple topics atomically</li>
  <li>\<code>beginTransaction()\</code> {"\u2192"} produce {"\u2192"} \<code>commitTransaction()\</code> {"\u2192"} all-or-nothing visibility to consumers with \<code>isolation.level=read_committed\</code></li>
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
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_5} />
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
  <li><strong>Distributed Message Broker</strong> (Problem 5): Core Kafka architecture design — THIS is the concept applied</li>
  <li><strong>News Feed</strong> (Problem 6): Tweet publish {"\u2192"} Kafka {"\u2192"} fan-out workers {"\u2192"} timeline Redis</li>
  <li><strong>CDC Pipeline</strong> (Problem 31 Batch 2): Kafka as the CDC event backbone; log compaction for snapshot</li>
  <li><strong>Stream Processing</strong> (Problem 6 Batch 2): Kafka as source + sink for Flink/Spark streaming jobs</li>
  <li><strong>Analytics Pipeline</strong> (Problem 9 Batch 2): Clickstream {"\u2192"} Kafka {"\u2192"} stream processor {"\u2192"} data warehouse</li>
  <li><strong>Event Sourcing</strong> (Problem 22): Kafka as immutable event log; replay capability essential</li>
  <li><strong>Notification System</strong> (Problem 8): Kafka distributes notifications to per-channel workers</li>
  <li><strong>Payment</strong> (Problem 16): Kafka for async settlement events (not the payment itself — that stays synchronous)</li>
  <li><strong>Chat</strong> (Problem 7): Kafka for cross-region message replication</li>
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
  <li>Kafka = distributed, partitioned, replicated commit log. Retained (not deleted after consume). Replayable.</li>
  <li>Partition = unit of parallelism + ordering + scale. Key {"\u2192"} hash {"\u2192"} partition.</li>
  <li>Partition count = max(throughput / per-partition limit, consumer parallelism target)</li>
  <li>Replication: leader + followers (ISR). \<code>acks=all\</code> + \<code>min.insync=2\</code> for durability.</li>
  <li>Consumer group: each partition {"\u2192"} exactly 1 consumer. Rebalance = stop-the-world (minimize).</li>
  <li>Offset commit after processing = at-least-once delivery. Need idempotent consumer.</li>
  <li>Log compaction: keep latest value per key. Perfect for CDC + config topics.</li>
  <li>Kafka for: event streaming, analytics, CDC, high-throughput ingest</li>
  <li>NOT for: task distribution (use RabbitMQ/SQS), low-throughput work queues, complex routing</li>
</ul>
        </div>
      ),
    },
  ],
};
