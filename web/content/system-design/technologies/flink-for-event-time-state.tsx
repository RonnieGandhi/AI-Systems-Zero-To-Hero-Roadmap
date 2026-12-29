import Link from "@/components/link";
import { ContentTable } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "technologies",
  slug: "flink-for-event-time-state",
  title: "Flink: Stateful Streams With a Recovery Barrier",
  summary: "Use Flink for keyed event-time state, watermarks, windows, and checkpointed recovery. Keep external sink effects idempotent and size state by active keys and history, not only event rate.",
  order: 6,
  sections: [
    {
      type: "fit",
      title: "Choose it for stateful computation, not every queue consumer",
      icon: "◈",
      content: <div className="stack-md">
        <p>Flink fits continuous computations that must remember keyed state: session windows, geofence transitions, traffic aggregation, feature updates, and deduplication. A stateless worker is simpler for parsing or forwarding individual messages. Batch Spark is often simpler for a large historical rebuild.</p>
        <ContentTable headers={["Choice", "What it determines"]} rows={[
          { choice: "Event-time assigner and watermark", consequence: "Which occurrence times belong together and when a pane appears complete enough to emit" },
          { choice: "Key and partition", consequence: "Which events share ordered state and where hot-key pressure lands" },
          { choice: "Window and allowed lateness", consequence: "How long state remains and whether late facts update, correct, or get sidelined" },
          { choice: "Checkpoint/sink protocol", consequence: "What repeats after recovery and whether that repetition is safe" },
        ]} />
      </div>,
    },
    {
      type: "recovery",
      title: "A checkpoint does not reach into the outside world",
      icon: "⛨",
      content: <div className="stack-md">
        <p>A consistent checkpoint records processor state and source positions. On recovery, the job resumes and may emit a result again. A transactional or idempotent sink must handle that duplicate according to the actual external system. Exactly-once processor state is not exactly-once email, payment, cache mutation, or arbitrary database effect.</p>
        <p>Use stable event IDs and source versions, deterministic output files, or sink transactions where supported. When replaying a changed computation, version the output and compare it before activation rather than silently mixing old and new logic.</p>
      </div>,
    },
    {
      type: "capacity",
      title: "Measure state and backpressure as first-class resources",
      icon: "⊞",
      content: <div className="stack-md">
        <p>Active keys, window width, dedup history, session merges, and checkpoint size can dominate payload throughput. RocksDB/state backends and retention policies change both memory and I/O needs. Set timers for real transitions such as dwell; a cache TTL alone does not guarantee a scheduled callback.</p>
        <p>Scale hot additive aggregation by subkeys and merge partials. Preserve a hot entity&apos;s order when transitions depend on it. Backpressure means downstream work is limiting the pipeline; adding source partitions may make recovery and skew worse without removing that limit.</p>
      </div>,
    },
    {
      type: "applications",
      title: "Use the same machinery for different correctness goals",
      icon: "⬡",
      content: <div className="stack-md">
        <p><Link prefetch={false} href="/system-design/problems/16-distributed-stream-processing" className="content-internal-link">Distributed stream processing</Link> focuses on the engine itself. <Link prefetch={false} href="/system-design/problems/55-geofencing-service" className="content-internal-link">Geofencing</Link> needs keyed transition state and durable timers. <Link prefetch={false} href="/system-design/problems/99-ml-feature-store" className="content-internal-link">Feature stores</Link> add event/knowledge-time lineage. The <Link prefetch={false} href="/system-design/playbooks/event-time-and-aggregation" className="content-internal-link">event-time playbook</Link> gives the shared decision framework.</p>
      </div>,
    },
  ],
});
