import { AsciiDiagram } from "@/components/ascii-diagram";
import {
  architectureAscii,
  producerWritePathAscii,
  consumerReadPathAscii,
  recordBatchFormatAscii
} from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";

export const content: ProblemContent = {
  slug: "32-distributed-message-broker",
  category: "infrastructure",
  title: "Design a Distributed Message Broker (Kafka-style)",
  order: 32,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Publish</strong>: Producers publish messages to named topics.</li>
          <li><strong>Subscribe</strong>: Consumers subscribe to topics and receive messages in strict partition-level order.</li>
          <li><strong>Persistence</strong>: Messages durably stored on disk for a configurable retention period (time or size-based).</li>
          <li><strong>Consumer Groups</strong>: Multiple consumers in a group share processing load; each message goes to exactly one group member.</li>
          <li><strong>Ordering</strong>: Messages within a partition are strictly ordered (FIFO) via monotonically increasing offsets.</li>
          <li><strong>Delivery Semantics</strong>: Support at-least-once, at-most-once, and exactly-once delivery guarantees.</li>
          <li><strong>Replay</strong>: Consumers can re-read historic messages by seeking to any offset or timestamp.</li>
          <li><strong>Partitioning</strong>: Topics split into partitions for parallelism, load distribution, and horizontal scaling.</li>
          <li><strong>Log Compaction</strong>: Retain only the latest value per key, essential for changelogs and CDC use cases.</li>
          <li><strong>Schema Evolution</strong>: Support schema validation and evolutionary compatibility checks via an external Schema Registry.</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>High Throughput</strong>: 1M+ messages/sec per broker (multiple GBs per second across the cluster).</li>
          <li><strong>Low Latency</strong>: End-to-end latency &lt; 10 ms (producer to consumer write-to-read path).</li>
          <li><strong>Durability</strong>: Zero message loss during leader or node broker failures (using <code>acks=all</code> and ISR consensus).</li>
          <li><strong>Horizontal Scalability</strong>: Dynamically add brokers to scale partitions, storage, and throughput linearly.</li>
          <li><strong>Fault Tolerance</strong>: Survive broker, rack, and even full Availability Zone (AZ) failures with rack-aware replication.</li>
          <li><strong>Backpressure</strong>: Bounded pull model naturally protects slow consumers from getting overwhelmed.</li>
          <li><strong>Multi-Tenancy</strong>: Quotas (bandwidth, rate limits) per client-id to prevent noisy-neighbor congestion.</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Metric", "Calculation", "Value"]}
            rows={[
              { "Metric": "Messages / sec (system-wide)", "Calculation": "", "Value": "10 Million" },
              { "Metric": "Avg message size", "Calculation": "", "Value": "1 KB" },
              { "Metric": "Throughput (write)", "Calculation": "10M × 1 KB", "Value": "10 GB/sec" },
              { "Metric": "Throughput (read)", "Calculation": "3 consumer groups × 10 GB/s", "Value": "30 GB/sec" },
              { "Metric": "Retention Period", "Calculation": "", "Value": "7 Days" },
              { "Metric": "Storage per day (raw)", "Calculation": "10 GB/s × 86400", "Value": "~864 TB" },
              { "Metric": "Storage for 7 days", "Calculation": "864 TB × 7", "Value": "~6 PB" },
              { "Metric": "Replication factor 3", "Calculation": "6 PB × 3", "Value": "~18 PB total storage" },
              { "Metric": "Brokers (12 TB usable each)", "Calculation": "18 PB / 12 TB", "Value": "~1500 brokers" },
              { "Metric": "Topics count", "Calculation": "", "Value": "10,000" },
              { "Metric": "Partitions (total)", "Calculation": "", "Value": "500,000" },
              { "Metric": "Network per broker", "Calculation": "Peak throughput", "Value": "~40 Gbps peak" }
            ]}
          />
          <CodeBlock language="text" code={`Why These Numbers Matter:
Producer network: 10 GB/s ingress across cluster
Replication network: 10 GB/s × 2 (RF=3 means 2 copies) = 20 GB/s intra-cluster
Consumer network: 30 GB/s egress (multiple consumer groups)
Total cluster I/O: ~60 GB/s → requires 25GbE or 100GbE NICs

Per broker (1500 brokers):
  Write: ~7 MB/s per broker (easily handled)
  Replicate: ~14 MB/s
  Serve reads: ~20 MB/s
  Disk: sequential writes at ~200 MB/s per SSD → comfortable headroom`} />
        </div>
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            The Kafka HLD decouples producers, brokers, and consumers. Producers bypass API gateways and publish
            directly to partition leaders. Metadata is managed via KRaft (Kafka Raft consensus) instead of ZooKeeper.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>1. Topics and Partitions ⭐</h3>
            <p>
              Topics are divided into partitions for parallelism. Partitions enable horizontal scale-out as different
              partitions are spread across different brokers.
            </p>
            <CodeBlock language="text" code={`Topic: user-events (3 partitions)

Partition 0: [msg0, msg1, msg2, msg3, ...]  → Offset 0, 1, 2, 3
Partition 1: [msg0, msg1, msg2, ...]         → Offset 0, 1, 2
Partition 2: [msg0, msg1, ...]               → Offset 0, 1

Key insight: ordering is ONLY within a partition, NOT across partitions.
- All events for user_id=123 go to same partition → ordered.
- Events across user_id=123 and user_id=456 have NO ordering guarantee.`} />
          </section>

          <section>
            <h3>2. Broker Storage Engine: Why Append-Only is Fast ⭐</h3>
            <p>
              Kafka's core innovation is treating log data as an append-only ring buffer of segment files.
            </p>
            <ul>
              <li><strong>Sequential I/O</strong>: Sequential writes (600 MB/s on SSD) are 10-100x faster than random I/O.</li>
              <li><strong>OS Page Cache</strong>: The JVM heap is kept small (~6 GB). The rest of RAM acts as the OS Page Cache. Read paths hit memory instead of disk.</li>
              <li><strong>Zero-Copy (sendfile)</strong>: Transfers data directly from kernel space to network cards, bypassing user-space copies (saves 2 copies and CPU cycles).</li>
              <li><strong>Batched I/O</strong>: Groups multiple messages before flushing to amortize fsync overhead.</li>
            </ul>
            <CodeBlock language="text" code={`/data/user-events-0/
  00000000000000000000.log      (segment 1: offsets 0 – 999,999)
  00000000000000000000.index    (sparse index: maps offset → byte position)
  00000000000000000000.timeindex
  00000000000001000000.log      (segment 2: offsets 1,000,000 – 1,999,999)`} />
          </section>

          <section>
            <h3>3. Replication Consensus (In-Sync Replicas) ⭐</h3>
            <p>
              Replication ensures high availability and zero data loss.
            </p>
            <ul>
              <li><strong>Leader</strong>: Serves all producer writes and consumer reads.</li>
              <li><strong>Followers</strong>: Continuously pull (fetch) from leader to replicate logs.</li>
              <li><strong>ISR (In-Sync Replicas)</strong>: Followers caught up within <code>replica.lag.time.max.ms</code> (default 30s).</li>
              <li><strong>High Watermark (HW)</strong>: The offset up to which all ISR replicas have matched. Consumers only see committed data (up to HW).</li>
            </ul>
          </section>

          <section>
            <h3>4. Producer Write Path ⭐</h3>
            <AsciiDiagram diagram={producerWritePathAscii} />
            <ul>
              <li><strong>acks=0</strong>: Fire-and-forget (fastest, high data-loss risk).</li>
              <li><strong>acks=1</strong>: Await leader confirmation (vulnerable if leader dies before replicating).</li>
              <li><strong>acks=all</strong>: Await all ISR confirmations (safest, zero data loss with <code>min.insync.replicas=2</code>).</li>
            </ul>
          </section>

          <section>
            <h3>5. Consumer Read Path ⭐</h3>
            <AsciiDiagram diagram={consumerReadPathAscii} />
            <p>
              Consumers poll brokers for data and maintain offsets in the internal <code>__consumer_offsets</code> topic.
            </p>
          </section>

          <section>
            <h3>6. Consumer Group Rebalancing ⭐</h3>
            <ul>
              <li><strong>Eager Rebalance (Legacy)</strong>: Pauses all consumers in the group, revokes all partitions, and assigns them from scratch ("Stop the World" pause).</li>
              <li><strong>Cooperative Incremental (Modern)</strong>: Only revokes/assigns affected partitions. Unaffected consumers process uninterrupted.</li>
              <li><strong>Static Membership (group.instance.id)</strong>: Tells coordinator pod is in Kubernetes; brief pod restarts do not trigger rebalance.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Producer API Example (Java)</h3>
            <CodeBlock language="java" code={`// Asynchronous send with callback
ProducerRecord<String, String> record = new ProducerRecord<>("order-events", orderId, orderJson);
producer.send(record, (metadata, exception) -> {
    if (exception != null) {
        log.error("Produce failed: {}", exception.getMessage());
    } else {
        log.info("Partition: {}, Offset: {}", metadata.partition(), metadata.offset());
    }
});

// Transactional send (Exactly-Once consume-transform-produce)
producer.beginTransaction();
producer.send(new ProducerRecord<>("orders", key, value));
producer.sendOffsetsToTransaction(offsets, consumerGroupId);
producer.commitTransaction();`} />
          </section>

          <section>
            <h3>Consumer API Example (Java)</h3>
            <CodeBlock language="java" code={`consumer.subscribe(List.of("order-events"));
while (true) {
    ConsumerRecords<String, String> records = consumer.poll(Duration.ofMillis(100));
    for (ConsumerRecord<String, String> record : records) {
        processOrder(record.key(), record.value());
    }
    consumer.commitSync(); // Commit offset after processing
}

// Replay: seek to target offset or timestamp
consumer.seek(new TopicPartition("orders", 0), 5000000L);`} />
          </section>

          <section>
            <h3>Admin API Example</h3>
            <CodeBlock language="java" code={`// Create Topic
admin.createTopics(List.of(
    new NewTopic("order-events", 12, (short) 3)
        .configs(Map.of(
            "retention.ms", "604800000",      // 7 days
            "min.insync.replicas", "2"
        ))
));`} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>Record Batch Format (On-Disk Segment Layout)</h3>
            <p>
              Producers serialize and pack records into a compact batch layout to maximize disk and network compression.
            </p>
            <AsciiDiagram diagram={recordBatchFormatAscii} />
          </section>

          <section>
            <h3>Sparse Segment Index Layout</h3>
            <CodeBlock language="text" code={`Offset      Position (file byte offset)
0           0
4096        32768        ← Entry every ~4 KB of log data
8192        65536
12288       98304

Lookup offset 10000:
1. Binary search index → nearest ≤ entry = 8192 at position 65536
2. Seek to 65536 in log, scan forward to offset 10000.`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Failure Case", "System Solution Design"]}
            rows={[
              { "Failure Case": "Broker Leader Crash", "System Solution Design": "KRaft elects a new leader from the partition's ISR list; client metadata is refreshed." },
              { "Failure Case": "Message Loss", "System Solution Design": "Enforce acks=all + min.insync.replicas=2 + replication.factor=3 for durability." },
              { "Failure Case": "Consumer Failure", "System Solution Design": "Group Coordinator triggers partition rebalancing to re-assign tasks to active consumers." },
              { "Failure Case": "AZ or Rack Failure", "System Solution Design": "Rack-aware partition replica allocation (broker.rack) distributes data copies across physical racks/AZs." },
              { "Failure Case": "Split-Brain Controllers", "System Solution Design": "KRaft consensus maintains single leader metadata log with strict epoch fencing." },
              { "Failure Case": "Duplicate Retries", "System Solution Design": "Idempotent producer validates Producer ID (PID) + Sequence Number to filter duplicates." }
            ]}
          />

          <section>
            <h3>1. Race Condition: Stale Leader split-brain (Fencing via Epochs) ⭐</h3>
            <p>
              If an isolated leader continues accepting writes after being replaced, divergence occurs.
              Kafka prevents this using **Leader Epochs**.
            </p>
            <CodeBlock language="text" code={`T=0:   B1 is leader, epoch=5. All writes include epoch=5.
T=10s: Network isolates B1. Controller elects B2 as leader, epoch=6.
T=11s: B1's network recovers. 
       - Producer attempts to send message to B1 with epoch=5.
       - B1 checks request: my epoch < current → REJECT.
       - B1 learns new epoch=6, truncates uncommitted log entries, and steps down to follower.`} />
          </section>

          <section>
            <h3>2. Race Condition: Consumer Offset Commit Gap ⭐</h3>
            <p>
              If a consumer crashes after processing but before committing offsets, it will reprocess on restart,
              violating exactly-once guarantees.
            </p>
            <p><strong>Solutions:</strong></p>
            <ul>
              <li><strong>Idempotent Consumer</strong>: Make downstream actions idempotent (e.g. UPSERT with unique constraint: <code>INSERT INTO results (id, data) VALUES ('orders-7-50', ...) ON CONFLICT DO NOTHING</code>).</li>
              <li><strong>Kafka Transactions (consume-transform-produce)</strong>: Commit offsets and write output atomically in a single transaction.</li>
            </ul>
          </section>

          <section>
            <h3>3. Controlled Shutdown vs Uncontrolled Shutdown</h3>
            <ul>
              <li><strong>Controlled</strong>: Admin requests shutdown. Leader moves active partition leadership off the broker BEFORE stopping. **Zero downtime**.</li>
              <li><strong>Uncontrolled</strong>: Broker crashes. Controller takes up to 10s to detect heartbeat timeout, causing temporary partition unavailability.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>1. Schema Registry & Compatibility Modes ⭐</h3>
            <p>
              Decoupling producer and consumer deployments requires strict schema validation to prevent structural breaking changes.
            </p>
            <ContentTable
              headers={["Compatibility Mode", "Evolution Rule", "Deployment Order"]}
              rows={[
                {
                  "Compatibility Mode": "BACKWARD (Default)",
                  "Evolution Rule": "New schema can read data written by old schemas. Can add optional fields, delete fields.",
                  "Deployment Order": "Upgrade Consumers first, then upgrade Producers."
                },
                {
                  "Compatibility Mode": "FORWARD",
                  "Evolution Rule": "Old schema can read data written by new schemas. Can remove fields, add optional fields.",
                  "Deployment Order": "Upgrade Producers first, then upgrade Consumers."
                },
                {
                  "Compatibility Mode": "FULL",
                  "Evolution Rule": "Schemas are fully bi-directional compatible. Can only add/delete optional fields with defaults.",
                  "Deployment Order": "Deploy independently in any order."
                }
              ]}
            />
          </section>

          <section>
            <h3>2. Tiered Storage (Solving Cost at Petabyte Scale)</h3>
            <p>
              Holding petabytes of historical logs on fast local NVMe SSDs is cost-prohibitive. Tiered storage separates computing and storage.
            </p>
            <ul>
              <li><strong>Hot Tier (Local Disk)</strong>: Holds last 4-24 hours for real-time consumers (reads hit page cache / SSDs).</li>
              <li><strong>Cold Tier (S3 / Object Store)</strong>: Automatically uploads closed segment files to cheap cloud storage (S3/GCS) for long-term retention. Saves ~75% storage costs.</li>
            </ul>
          </section>

          <section>
            <h3>3. Kafka Connect — CDC and Database Integrations</h3>
            <p>
              Instead of writing bespoke microservices to pull database mutations (CDC) or push data to warehouses, Kafka Connect
              provides a robust, distributed connector runtime. Debezium (CDC) and S3/Snowflake sinks automate this scaling.
            </p>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs & Deep Dives",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>1. Message Log vs. Task Queue</h3>
            <ContentTable
              headers={["Architectural Aspect", "Event Log (Kafka / Pulsar)", "Worker Queue (RabbitMQ / SQS)"]}
              rows={[
                { "Architectural Aspect": "Consumption Pattern", "Event Log (Kafka / Pulsar)": "Read, process, retain history (Replay supported)", "Worker Queue (RabbitMQ / SQS)": "Process and delete immediately upon ACK" },
                { "Architectural Aspect": "Consumer Scaling", "Event Log (Kafka / Pulsar)": "Bounded by partition count (highly ordered)", "Worker Queue (RabbitMQ / SQS)": "Add unlimited consumers dynamically to drain" },
                { "Architectural Aspect": "Routing Power", "Event Log (Kafka / Pulsar)": "Simple partition hashing based on key", "Worker Queue (RabbitMQ / SQS)": "Rich content, topic, wildcard, and header routing" },
                { "Architectural Aspect": "Storage Life", "Event Log (Kafka / Pulsar)": "Durable, scales to petabytes of historical events", "Worker Queue (RabbitMQ / SQS)": "Transient, ideally close to zero at steady state" }
              ]}
            />
          </section>

          <section>
            <h3>2. Choosing the Right Partition Count ⭐</h3>
            <p>
              Partition count is an **irreversible decision** (you can increase, but never decrease partitions without breaking partition-key hash ordering).
            </p>
            <ul>
              <li><strong>Too Few</strong>: Limits consumer scaling and throughput; creates single broker hotspots.</li>
              <li><strong>Too Many</strong>: Exhausts file descriptors (each segment has .log, .index, .timeindex files), delays controller elections on crash, and slows down consumer rebalances.</li>
              <li><strong>Sizing Formula</strong>: <code>partitions = max(target_throughput / throughput_per_partition, max_consumer_count_per_group)</code>.</li>
            </ul>
          </section>
        </div>
      ),
    },
  ],
};

