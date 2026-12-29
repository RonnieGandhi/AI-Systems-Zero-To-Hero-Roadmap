import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Write-Ahead Logging (WAL)";
export const summary = "A write-ahead log orders durable change records before their data pages can be flushed. Commit acknowledgment, redo/undo recovery, checkpoints, and replication use different positions in that log; a WAL write or asynchronous replica alone does not prove a durable acknowledged commit.";

export const content: ConceptContent = {
  slug: "23-wal-and-data-durability",
  title,
  summary,
  order: 23,
  sections: [
    {
      type: "section-1",
      title: "1. “Write ahead” orders the log before the page flush",
      icon: "🪵",
      content: (
        <div className="stack-md">
          <p>A B-tree update changes bytes inside a page that also contains unrelated rows. Re-writing that whole page on every commit is expensive and creates torn/corrupt states if the process or machine dies midway. The storage engine instead appends a redo description to a sequential WAL and gives it a log sequence number (LSN). A page can be flushed only after the WAL needed to redo its latest changes is durable.</p>
          <p>This does <strong>not</strong> mean data pages are written only after commit. Engines may flush pages containing uncommitted changes before commit, provided their WAL is already durable. Recovery can then undo those changes or make their row versions invisible. The invariant is log-before-page, not commit-before-every-page.</p>
          <CodeBlock language="text" code={`transaction T updates page 42 at in-memory LSN 180
1. Append redo record for T's change to WAL.
2. Make WAL through the required LSN durable before page 42 may flush.
3. At commit, append a commit record.
4. Under synchronous commit, flush through the commit LSN before acknowledging.
5. Dirty page 42 can be flushed later, during normal eviction/checkpoint work.

Crash after page flush but before durable commit:
redo as required, then roll back T or leave its versions invisible.
Crash after durable commit but before page flush:
redo from the log; the acknowledged update is not dependent on that page write.`} />
          <p>The LSN identifies a position/progress in the log, not merely a transaction counter. Durable redo can describe physical page changes, physiological operations, or logical changes depending on the engine. Those details matter to replication and CDC, but the core ordering boundary is the same.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. An acknowledgment has a precise durability boundary",
      icon: "🤝",
      content: (
        <div className="stack-md">
          <p><code>write()</code> copies bytes into kernel-controlled buffers. It does not necessarily put them on persistent media. <code>fsync</code> or an equivalent data-sync operation asks the operating system and device to flush the required data; drives and controllers must also honor their cache guarantees. A successful database acknowledgment under synchronous commit follows the required durable log flush, not just an append to userspace memory.</p>
          <ContentTable headers={["Commit policy", "When the client succeeds", "Crash exposure", "Appropriate requirement"]} rows={[
            { Policy: "Synchronous local WAL flush", when: "After commit WAL reaches durable local storage", exposure: "Local machine/disk loss can still remove the only copy", requirement: "Low RPO for process/OS crash; combine with replicas for host loss" },
            { Policy: "Synchronous replication + required flushes", when: "After the configured local and standby durability points", exposure: "Depends on quorum, promotion, and which nodes are lost", requirement: "Acknowledged writes survive the stated host/zone failure" },
            { Policy: "Periodic/asynchronous flush", when: "Before the next scheduled WAL sync", exposure: "A bounded time interval of acknowledged writes can vanish on crash", requirement: "Explicit nonzero RPO and acceptable data loss" },
            { Policy: "OS decides when to flush", when: "After buffered writes, without a commit durability wait", exposure: "Dirty buffers and device-cache contents can be lost", requirement: "Rebuildable data only" },
          ]} />
          <p>“Every commit fsync means zero data loss” is too broad. It addresses a specific crash model on one storage stack. To survive primary-host loss, define whether a replica must receive, flush, or apply the commit and whether failover can promote a node missing that LSN. Asynchronous replication can have lag even when the primary fsyncs every transaction.</p>
          <p>Redis AOF illustrates the policy rather than being identical to PostgreSQL WAL: <code>always</code> syncs for each write workload, <code>everysec</code> normally allows roughly a second of loss, and <code>no</code> leaves flush timing to the OS. Exact behavior and latency depend on disk stalls and configuration; do not promise universal millisecond numbers.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Group commit amortizes waiting, not the durability rule",
      icon: "📦",
      content: (
        <div className="stack-md">
          <p>Concurrent transactions append their records and a committer flushes a contiguous WAL range containing several commits. Every participant waits until that flush succeeds, then acknowledges. This turns many synchronous commits into fewer physical syncs without intentionally losing an acknowledged transaction under the same failure model.</p>
          <FormulaList items={[
            { label: "Idealized synchronous commit throughput", formula: String.raw`\lambda_{commits}\lesssim\frac{G}{L_{flush}+L_{wait}}` },
            { label: "Queued work behind one flush", formula: String.raw`Q\approx\lambda_{commits}\times L_{flush}` },
          ]} />
          <p><code>G</code> is the effective commits coalesced per flush. More concurrency improves batching, but queuing adds latency and a stalled flush delays the whole cohort. Fast persistent storage and power-loss-safe write caches help; blindly disabling flushes changes the guarantee instead.</p>
          <p>WAL append is sequential at the file level, not constant-cost. Every change still consumes bytes, filesystem/device bandwidth, and potentially replication bandwidth. A hot primary can saturate WAL I/O before data-page IOPS. Batch application operations where business semantics permit, avoid enormous transactions that delay commit and recovery, and measure commit flush tails separately from query latency.</p>
          <p>The <Link prefetch={false} href="/system-design/technologies/postgresql-for-authoritative-state" className="content-internal-link">PostgreSQL field guide</Link> places this boundary inside a transaction. The database can make row changes, constraints, WAL, and outbox intent atomic; a broker publish after commit remains a separate milestone.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Checkpoints move recovery work out of startup",
      icon: "📍",
      content: (
        <div className="stack-md">
          <p>A checkpoint records a recovery starting position and flushes enough dirty state to bound how much later WAL must be examined. Engines can retain earlier WAL for other reasons: replicas, CDC consumers, point-in-time recovery, or long-running operations. Checkpoint completion is therefore not synonymous with immediately deleting every older segment.</p>
          <FlowList items={[
            { title: "Analyze.", children: "Start from checkpoint metadata, inspect later WAL, reconstruct dirty-page and active-transaction information. Exact phases differ by engine." },
            { title: "Redo.", children: "Repeat logged changes whose target pages are behind the recorded LSN. ARIES-style recovery repeats history, including changes belonging to transactions that later need undo." },
            { title: "Resolve losers.", children: "Undo active uncommitted transactions where the engine requires it. PostgreSQL redo leaves their row versions invisible under MVCC and transaction-status rules rather than physically undoing each one at startup." },
            { title: "Open safely.", children: "Some systems can serve before all rollback completes; others expose only after required recovery. Users still observe restart/recovery delay." },
          ]} />
          <p>Long intervals reduce checkpoint work but increase potential replay and WAL retention. A checkpoint that flushes too quickly creates an I/O burst. Spread writes over the interval and provision headroom for replication plus foreground traffic. Incremental/dirty-page tracking avoids redoing pages already current beyond a log position.</p>
          <FormulaList items={[
            { label: "First-order restart replay", formula: String.raw`T_{recovery}\gtrsim T_{scan/replay}+T_{undo}+T_{replication\ catch-up}` },
            { label: "Required WAL reserve", formula: String.raw`S_{WAL}\geq R_{WAL}\times T_{retention}+S_{checkpoint}+S_{consumer\ lag}` },
          ]} />
          <p>Those terms overlap in real engines; the expression is a capacity checklist, not a literal allocator formula. Monitor the actual oldest required LSN and its reason. Raising a checkpoint-size target cannot fix a broken replication slot that pins all subsequent WAL.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Retention failure becomes database failure",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Symptom", "Mechanism", "Response"]} rows={[
            { Symptom: "WAL volume fills", Mechanism: "Archive failure, lagging slot/consumer, long transaction, or checkpoint pressure retains segments", Response: "Alert on bytes, oldest retained age, and cause; repair consumers or bound retention without silently breaking recovery promises" },
            { Symptom: "Commit p99 spikes", Mechanism: "Flush queue, device cache stall, checkpoint burst, or slow synchronous replica", Response: "Separate local flush from remote wait; spread checkpoints and apply backpressure rather than hiding the loss policy" },
            { Symptom: "Replica falls irreversibly behind", Mechanism: "Required WAL is removed before the replica receives it", Response: "Re-seed from a base backup/snapshot; retained WAL cannot be recreated from current rows alone" },
            { Symptom: "Restart takes too long", Mechanism: "Large replay/undo backlog or state restoration competes with live traffic", Response: "Tune checkpoints and transaction sizes, test recovery, and include replay in RTO" },
          ]} />
          <p>PostgreSQL&apos;s <code>max_wal_size</code> is a soft checkpoint-pacing target, not a strict cap that protects the disk. <code>max_slot_wal_keep_size</code> can bound WAL retained for replication slots, but exceeding it can invalidate a lagging slot and force replica rebuilding. Availability controls must not masquerade as durability guarantees.</p>
          <p>Log rotation and archiving also need checksums and monitored completion. For point-in-time recovery, restore a consistent base backup and replay archived WAL to the chosen target. A current data-directory copy without the required log history is not a general PITR solution.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. One log, several different consumers",
      icon: "🔀",
      content: (
        <div className="stack-md">
          <p><strong>Physical replication</strong> ships WAL positions/records so a standby reconstructs the same storage state. <strong>Logical decoding</strong> converts committed changes into row-level messages for selective replication and CDC. A CDC connector&apos;s source position must not be confused with its Kafka offset or a projection&apos;s applied position. Delivery across those systems remains at least once unless their commit protocols explicitly compose.</p>
          <p>In an LSM key-value store, WAL protects the in-memory MemTable until its sorted table is durable. Manifest/state changes then make the table visible, and obsolete WAL can be reclaimed subject to recovery needs. In Raft, a replicated log stores commands for a state machine; a leader normally commits after majority replication and applies committed entries. It is WAL-like ordering, but its quorum and leader-election rules are not PostgreSQL&apos;s commit protocol.</p>
          <p>Kafka is an application-facing retained partition log. Its acknowledgment depends on producer policy, ISR, and leader election, not on a database WAL flush alone. Use <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture</Link> to reason about that boundary and <Link prefetch={false} href="/system-design/core-concepts/22-raid-and-durability-basics" className="content-internal-link">RAID</Link> for disk failures beneath either log.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger</Link> needs synchronous database and standby durability, archived WAL, and point-in-time recovery. The <Link prefetch={false} href="/system-design/problems/102-cdc-pipeline" className="content-internal-link">CDC Pipeline</Link> tails committed changes and must preserve source positions through replay. The <Link prefetch={false} href="/system-design/problems/03-key-value-store" className="content-internal-link">Key-Value Store</Link> combines WAL with MemTable/SSTable recovery.</p>
          <p>For the publication and derived-view boundary, use <Link prefetch={false} href="/system-design/playbooks/ordered-facts-and-derived-views" className="content-internal-link">Preserve the Facts, Rebuild the Views</Link> and <Link prefetch={false} href="/system-design/technologies/kafka-as-replayable-log" className="content-internal-link">Kafka as a Replayable Log</Link>. A WAL protects database state; it does not atomically include every external effect.</p>
        </div>
      ),
    },
  ],
};
