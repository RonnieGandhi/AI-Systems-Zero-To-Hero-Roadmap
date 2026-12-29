import Link from "@/components/link";
import { ContentTable } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "technologies",
  slug: "kafka-as-replayable-log",
  title: "Kafka: A Replayable Boundary, Not a Magic Transaction",
  summary: "Use Kafka when independent consumers need a retained, partitioned event history. Choose keys, acknowledgment policy, retention, and sink recovery from the correctness requirement.",
  order: 4,
  sections: [
    {
      type: "fit",
      title: "Choose a log when consumers need independent history",
      icon: "◈",
      content: <div className="stack-md">
        <p>Kafka fits event streams that several consumers read at different positions: click aggregation, CDC, search projection, audit, and replayable analytics. A simple work queue is enough when one worker claims a job and removes it. Do not pay for a distributed log just to make an API asynchronous.</p>
        <ContentTable headers={["Decision", "Correctness consequence"]} rows={[
          { decision: "Topic key", consequence: "One key retains partition order and fixes one consumer's concurrency unit; unrelated keys can process in parallel" },
          { decision: "Partition count", consequence: "Bounds group parallelism and changes future key-to-partition mapping assumptions" },
          { decision: "acks, replication, min ISR", consequence: "Defines which broker failures can lose an acknowledged write; throughput alone says nothing about it" },
          { decision: "Retention", consequence: "Bounds replay and recovery. A compacted latest value is not a complete audit history" },
          { decision: "Consumer group", consequence: "Provides an independent position, not independent exactly-once external effects" },
        ]} />
      </div>,
    },
    {
      type: "ack",
      title: "Put each acknowledgment on the right timeline",
      icon: "🔀",
      content: <div className="stack-md">
        <p>The producer can learn that the required brokers accepted a record. The consumer can then parse it, update a projection, and record an offset. Those milestones must not collapse into <code>processed</code>. Committing an offset before the derived update can skip work; committing afterward can repeat it.</p>
        <p>At-least-once delivery is normal. Use an idempotent sink, source-version check, deterministic file/output, or transaction that includes the actual sink and positions. Kafka transactions can coordinate supported Kafka writes and offsets; they do not make an email, payment, or arbitrary database update exactly once.</p>
      </div>,
    },
    {
      type: "hotspots",
      title: "Order selectively and observe the backlog age",
      icon: "⊞",
      content: <div className="stack-md">
        <p>A per-seat or per-conversation state machine needs ordered commands. Additive click counts can be salted into subpartitions and merged later. If one key saturates a partition, more brokers do not automatically help. Choose between preserving order and allowing a correct second-stage merge.</p>
        <p>Track consumer lag in messages and estimated time. A high-rate partition can violate freshness before broker storage alarms fire. Scale consumers or reduce per-record work, but do not blindly add partitions beyond available parallelism and metadata/recovery budgets.</p>
      </div>,
    },
    {
      type: "recovery",
      title: "Replay needs a source boundary and a deterministic consumer",
      icon: "⛨",
      content: <div className="stack-md">
        <p>Rebuilding a view starts from a snapshot or known retained position, applies schema-compatible events, and writes idempotent/versioned output. A missing source-log range requires a fresh snapshot, not silently skipping to the latest offset.</p>
        <p>The <Link prefetch={false} href="/system-design/playbooks/ordered-facts-and-derived-views" className="content-internal-link">ordered-facts playbook</Link> covers this contract. The <Link prefetch={false} href="/system-design/problems/102-cdc-pipeline" className="content-internal-link">CDC design</Link> applies it to source logs, and <Link prefetch={false} href="/system-design/problems/38-user-analytics-pipeline" className="content-internal-link">analytics</Link> adds event-time windows and corrections.</p>
      </div>,
    },
  ],
});
