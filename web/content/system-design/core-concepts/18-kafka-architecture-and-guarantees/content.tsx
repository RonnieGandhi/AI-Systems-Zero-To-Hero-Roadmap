import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Kafka Architecture and Guarantees";
export const summary = "Kafka retains partitioned, replicated logs and lets independent groups replay them by offset. Design key order, ISR durability, consumer recovery, retention, and external side effects explicitly. Partitions and transactions do not provide global ordering or universal exactly-once effects.";

const durabilityRows = [
  {
    Setting: "acks=0 / acks=1",
    Acknowledgement: "No broker acknowledgment / leader append only",
    Exposure: "Fastest producer path. Acknowledged-at-leader records can vanish when that leader fails",
    Use: "Only when the stated loss is acceptable",
  },
  {
    Setting: "acks=all",
    Acknowledgement: "All replicas currently in the partition's ISR acknowledge",
    Exposure: "If ISR collapses to the leader, this alone can still mean leader-only durability",
    Use: "Pair with replication factor and minimum ISR",
  },
  {
    Setting: "RF=3 + min.insync.replicas=2",
    Acknowledgement: "At least two in-sync replicas required before producer success",
    Exposure: "A third unavailable replica reduces redundancy. Fewer than two ISR rejects writes",
    Use: "Common durability/availability boundary for a one-broker failure target",
  },
  {
    Setting: "Clean leader election + rack/AZ placement",
    Acknowledgement: "Only eligible in-sync replicas become leader. Replicas avoid one failure domain",
    Exposure: "Unclean election can discard records outside the high watermark. Correlated placement defeats RF",
    Use: "Required to complete the durability argument",
  },
];

export const content: ConceptContent = {
  slug: "18-kafka-architecture-and-guarantees",
  title,
  summary,
  order: 18,
  sections: [
    {
      type: "section-1",
      title: "1. A retained log changes the consumption contract",
      icon: "🪵",
      content: (
        <div className="stack-md">
          <p>Kafka appends records to topic partitions. A record carries a key, value, timestamp, headers, and a partition-local offset. Brokers retain log segments after delivery, so independent consumer groups can read the same records, maintain separate positions, and replay history while retention still contains it.</p>
          <p>A task queue normally removes work after a successful acknowledgement. Kafka instead stores a committed offset for each consumer group, topic, and partition. Search indexing, analytics, and notification groups can therefore progress and fail independently. Rebuilding a projection means starting that group at an earlier offset, not asking the producer to resend old requests.</p>
          <p>Consumers pull batches when they have capacity. Brokers append sequentially, use the OS page cache, and can use <code>sendfile</code> for unencrypted reads. TLS requires processing outside that zero-copy path. Batching improves throughput and compression but adds wait time. Choose Kafka for replayable streams, not because every asynchronous job needs a large log platform. The contrast is in <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues</Link>.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. The partition key buys order and fixes the concurrency unit",
      icon: "🗝️",
      content: (
        <div className="stack-md">
          <p>A producer normally maps a key to a partition, and only that partition guarantees offset order. Key by <code>order_id</code>, <code>vehicle_id</code>, or <code>conversation_id</code> when transitions for that entity must be consumed in sequence. Different partitions have no global order, even if their timestamps look comparable.</p>
          <p>Within one consumer group, a partition has at most one assigned consumer at a time, so <code>P</code> partitions cap that group&apos;s partition-level parallelism at <code>P</code>. Extra consumers stand idle. Extra groups each read the full stream. A worker can parallelize within a partition only if it preserves offset commit order and handles out-of-order completion correctly.</p>
          <CodeBlock language="text" code={`topic: location-events       key=vehicle-17 -> partition 9
partition 9 offsets: ... 481(10:00:01) 482(10:00:06) 483(10:00:11)
partition 10 offsets: ... 900(10:00:02) 901(10:00:07)

vehicle-17 observes 481 -> 482 -> 483.
There is no ordering promise between partition 9 and partition 10.
consumer group "latest-position": one owner for partition 9
consumer group "trail-writer":   independent owner and offset for partition 9`} />
          <p>Increasing partition count later changes the default hash mapping for new keyed records. The same key can then have an old sequence in one partition and a new sequence in another. Plan headroom or use versioned topics/migration when cross-change per-key order matters. Salting a hot key spreads writes but deliberately destroys that key&apos;s single-partition order.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Durability is a producer and replica-policy conjunction",
      icon: "🛡️",
      content: (
        <div className="stack-md">
          <p>Each partition has a leader and follower replicas. Followers fetch from the leader. Sufficiently caught-up replicas form the ISR. The high watermark marks the prefix known to be stored on all current ISR replicas and bounds ordinary committed reads. <code>acks=all</code> refers to the <em>current ISR</em>, not every replica ever configured.</p>
          <ContentTable headers={["Setting", "Acknowledgement", "Exposure", "Use"]} rows={durabilityRows} />
          <p>With RF=3 and minimum ISR=2, one unavailable replica still permits writes at increased risk. A second leaves too few ISR and sacrifices write availability rather than silently weakening durability. An in-sync replica is not necessarily on the same machine or failure domain as another, so rack/AZ-aware assignment is part of the design.</p>
          <p>Producer idempotence uses producer IDs and sequences to suppress duplicates from producer retries within its epoch and preserve ordered retry behavior. It does not deduplicate two application submissions with different producer identities, and it does not make a consumer&apos;s database update idempotent.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/32-distributed-message-broker" className="content-internal-link">Distributed Message Broker</Link> problem covers log segments, ISR, epochs, and KRaft. Modern Kafka uses a Raft-based controller metadata log rather than requiring ZooKeeper. The controller manages metadata, while partition leaders remain on the data path.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Offset placement determines what a crash repeats",
      icon: "↩️",
      content: (
        <div className="stack-md">
          <FlowList items={[
            { title: "Poll a batch.", children: "The consumer receives records from its current fetch positions. These positions are not yet a durable declaration that processing completed." },
            { title: "Apply the effect.", children: "Write the database/state change and its event dedup record, or prepare output records for a Kafka transaction. A crash before this step leaves the committed offset behind." },
            { title: "Commit after the effect.", children: "Committing offsets after an independent durable effect gives at-least-once processing: a crash between effect and commit replays records. Consumers must handle that replay." },
            { title: "Or commit atomically in Kafka.", children: "For read-process-write pipelines, a Kafka transaction can atomically publish output records and input offsets. read_committed downstream consumers see only committed transactional output." },
          ]} />
          <p>Committing before an external effect creates an at-most-once window: the offset advances, the process crashes, and the input is skipped. Committing after processing avoids that loss but not duplicates. Neither ordering makes two independent databases commit atomically.</p>
          <p>Kafka exactly-once semantics are strongest for idempotent production and transactional consume-transform-produce flows inside Kafka. If processing also charges a card or writes PostgreSQL, use the provider&apos;s stable idempotency key, a transactional consumer ledger/upsert, or reconciliation. A Kafka transaction cannot roll back an email already sent.</p>
          <p>See <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> for the external commit boundary and <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing</Link> for checkpoints and event-time state.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Rebalances and lag need different remedies",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p>A consumer group reassigns partitions after membership changes or lost heartbeats. Eager rebalancing stops the group for assignment. Cooperative rebalancing revokes only affected partitions. Static membership with <code>group.instance.id</code> lets a restarting instance retain its identity through a short absence, reducing rolling-deployment disruption.</p>
          <p><code>max.poll.interval.ms</code> bounds how long a consumer can take between polls before the group considers it stuck. Make batch size and worst-case processing fit that interval, or pause partitions/use a processing design that preserves the client contract. Simply raising the interval hides slow work and delays genuine failure detection.</p>
          <FormulaList items={[
            { label: "Partition lag", formula: String.raw`L_p=O_{end,p}-O_{committed,p}` },
            { label: "Catch-up while arrival rate stays below processing", formula: String.raw`T_{catchup}=\frac{L}{C-\lambda}\quad(C>\lambda)` },
            { label: "Retention floor for full replay", formula: String.raw`S_{replicated}\approx R\times M\times D\times RF` },
          ]} />
          <p>In the storage expression, use bytes/second <code>R</code>, seconds/day <code>D</code>, retained days <code>M</code>, and replication factor <code>RF</code>. Add indexes, metadata, filesystem reserve, and uneven partition headroom. Lag is records, but oldest-record age and projected catch-up time are usually closer to the user-visible SLO.</p>
          <p>Scale consumers only if partitions and the downstream sink can absorb them. Optimize serialization and batch writes, remove poison events, and isolate slow subscriptions. A single hot key cannot be split by adding consumers to its partition.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Retention defines the limits of replay",
      icon: "🗄️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Policy", "What remains", "Best fit", "Replay hazard"]} rows={[
            { Policy: "Delete by time/size", "What remains": "Records inside the configured retention window", "Best fit": "Clickstreams, telemetry, transient events, bounded recovery", "Replay hazard": "A lagging or rebuilt consumer can start only from the earliest retained offset" },
            { Policy: "Compact + optional delete", "What remains": "Eventually the latest value per key, with tombstones deleting keys after retention rules", "Best fit": "CDC changelogs and restorable keyed current state", "Replay hazard": "Intermediate transitions disappear. Compaction is asynchronous, not immediate truncation" },
            { Policy: "Unbounded delete retention + archive/snapshots", "What remains": "Every retained transition plus a recovery strategy outside the hot log where needed", "Best fit": "Audit/event history whose full sequence matters", "Replay hazard": "Cost and replay time grow indefinitely. Snapshot and schema evolution become necessary" },
          ]} />
          <p>Never compact an event-sourcing topic merely because every event shares an aggregate key: that would discard the transitions you promised to preserve. Conversely, retaining every CDC update when only latest keyed state is needed wastes storage. Define an explicit archive and snapshot policy for unbounded history.</p>
          <p>Replay also needs deterministic consumers. Event IDs or monotonic entity versions prevent double-applied deltas and stale overwrite. External sinks must be rebuildable or versioned, and replay should be rate-limited so recovery traffic does not starve live traffic.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Use one stream, several independent projections",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>The <Link prefetch={false} href="/system-design/problems/58-realtime-vehicle-tracking" className="content-internal-link">Realtime Vehicle Tracking</Link> design keys location events by vehicle. One group updates latest-position Redis state with a timestamp guard, another appends TimescaleDB trails, and another evaluates alerts. Retention lets lagging projections catch up. Pub/Sub alone would not.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/38-user-analytics-pipeline" className="content-internal-link">User Analytics Pipeline</Link> and <Link prefetch={false} href="/system-design/problems/33-distributed-tracing" className="content-internal-link">Distributed Tracing</Link> use Kafka to buffer ingestion from slow analytical stores. Fan-out here means independent full-stream groups, not extra application publishes. Throughput sizing must include their reads as well as follower replication.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/102-cdc-pipeline" className="content-internal-link">CDC Pipeline</Link> uses keyed changelogs for projections and search. Compaction can fit current-state rebuilds, while audit requirements may demand a separate retained history. Feed fan-out in <Link prefetch={false} href="/system-design/problems/06-news-feed-system" className="content-internal-link">News Feed</Link> similarly needs event dedup and replay-aware materialization, not just a Kafka box after the database.</p>
          <p>Keep the log&apos;s role distinct from the system of record in <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing and CQRS</Link>, and from the database durability mechanism in <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">Write-Ahead Logging</Link>. Kafka offers strong primitives. Their guarantees apply only at the boundaries you configure.</p>
        </div>
      ),
    },
  ],
};
