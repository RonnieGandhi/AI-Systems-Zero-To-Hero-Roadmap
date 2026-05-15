import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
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
      icon: "âœ§",
      content: (
        <ul>
          <li><strong>Publish/Subscribe</strong>: Producers publish to topics; consumers subscribe and pull messages</li>
          <li><strong>Persistence & Retention</strong>: Messages are durably stored on disk for a configurable retention period</li>
          <li><strong>Consumer Groups</strong>: Multiple consumers share load; each message consumed by exactly one consumer per group</li>
          <li><strong>Ordering</strong>: Strict ordering (FIFO) per partition</li>
          <li><strong>Delivery Semantics</strong>: At-least-once, at-most-once, exactly-once (transactional)</li>
          <li><strong>Replay</strong>: Consumers can seek to any offset to re-read old messages</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â¬–",
      content: (
        <ul>
          <li><strong>High Throughput</strong>: 1M+ messages/sec per broker (GBs/sec)</li>
          <li><strong>Low Latency</strong>: End-to-end &lt; 10 ms for real-time use cases</li>
          <li><strong>Durability</strong>: No message loss on broker failure (acks=all + ISR)</li>
          <li><strong>Scalability</strong>: Horizontal scaling by adding brokers and partitions</li>
          <li><strong>Fault Tolerant</strong>: Survive broker/rack/AZ failures without data loss</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: (
        <ContentTable
          headers={["Metric", "Value"]}
          rows={[
            { metric: "Messages / sec (system-wide)", value: "10M" },
            { metric: "Throughput (write)", value: "10 GB/sec" },
            { metric: "Throughput (read)", value: "30 GB/sec (multiple consumer groups)" },
            { metric: "Storage for 7 days (raw)", value: "~6 PB" },
            { metric: "Replication factor 3", value: "~18 PB total storage" },
            { metric: "Brokers needed (12TB each)", value: "~1500 brokers" },
          ]}
        />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "â‡‹",
      content: (
        <div className="stack-md">
          <section>
            <h3>Topics and Partitions â­</h3>
            <ul>
              <li><strong>Topic</strong>: Logical category (e.g., `user-events`)</li>
              <li><strong>Partition</strong>: Topics are split into partitions for parallelism</li>
              <li><strong>Ordering</strong>: Messages are STRICTLY ORDERED within a partition, but NOT across partitions.</li>
            </ul>
            <CodeBlock language="text" code={`Partition assignment: Producer specifies partition key â†’ hash(key) % num_partitions
All events for user_id=123 go to same partition â†’ ordered.`} />
          </section>

          <section>
            <h3>Broker â€” Storage Engine â­</h3>
            <p><strong>Why append-only is fast</strong>:</p>
            <ul>
              <li><strong>Sequential writes</strong>: 600 MB/s on SSD vs 10 MB/s random writes.</li>
              <li><strong>OS Page Cache</strong>: Data lives in OS page cache; recent reads hit RAM directly.</li>
              <li><strong>Zero-copy transfer</strong>: <code>sendfile()</code> syscall bypasses user-space copy (disk â†’ kernel â†’ NIC).</li>
              <li><strong>Batched I/O</strong>: Multiple messages per write amortize fsync overhead.</li>
            </ul>
            <CodeBlock language="text" code={`/data/user-events-0/
  00000000000000000000.log      (segment 1: offsets 0 â€“ 999,999)
  00000000000000000000.index    (sparse index: offset â†’ position)
  00000000000000000000.timeindex`} />
          </section>

          <section>
            <h3>Replication â€” ISR (In-Sync Replicas) â­</h3>
            <p>Each partition has a Leader (handles reads/writes) and Followers (fetch from leader).</p>
            <ul>
              <li><strong>ISR (In-Sync Replica Set)</strong>: Followers that are "caught up" (fetched within <code>replica.lag.time.max.ms</code>).</li>
              <li><strong>High Watermark (HW)</strong> = min(ISR offsets). Consumers can only read up to HW.</li>
            </ul>
            <CodeBlock language="text" code={`Safety guarantee (RF=3, min.ISR=2, acks=all):
Can tolerate 1 broker failure with ZERO data loss.
If 2 brokers fail â†’ partition becomes unavailable (rejects writes), preventing data loss.`} />
          </section>

          <section>
            <h3>Consumer Group Rebalancing â­</h3>
            <ul>
              <li><strong>Eager Rebalancing (Legacy)</strong>: "Stop the World" â€” all consumers stop, revoke partitions, and reassign. Causes 10-30s pause.</li>
              <li><strong>Cooperative Incremental Rebalancing (Modern)</strong>: Only affected consumers revoke partitions. Others continue processing without pause.</li>
              <li><strong>Static Group Membership</strong>: Consumers have fixed <code>group.instance.id</code>. On restart, same partitions assigned instantly (ideal for Kubernetes rolling deploys).</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "â‡„",
      content: (
        <div className="stack-md">
          <section>
            <h3>Exactly-Once Semantics (EOS)</h3>
            <ContentTable
              headers={["Guarantee", "Producer", "Consumer"]}
              rows={[
                { guarantee: "At-most-once", producer: "acks=0 (fire and forget)", consumer: "commit offset BEFORE process" },
                { guarantee: "At-least-once", producer: "acks=all + retries", consumer: "commit offset AFTER process" },
                { guarantee: "Exactly-once", producer: "Idempotent producer (PID+Seq)", consumer: "Transactional consume-transform-produce" },
              ]}
            />
          </section>

          <section>
            <h3>High Watermark (HW) vs Log End Offset (LEO)</h3>
            <CodeBlock language="text" code={`LEO: Offset of the NEXT message to be written.
HW: Offset up to which ALL ISR replicas have replicated (min LEO of ISR).
Consumers ONLY see messages up to HW-1 (committed data).
Prevents consumers from reading messages that might be lost if leader crashes.`} />
          </section>
        </div>
      ),
    },
  ],
};

