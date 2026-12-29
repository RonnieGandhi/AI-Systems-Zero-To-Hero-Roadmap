import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Distributed File Systems: GFS & HDFS";
export const summary = "GFS and HDFS optimize large sequential files by separating metadata coordination from block transfer. Their scale comes from large blocks, direct client-to-worker I/O, and rack-aware repair; metadata availability, small files, and single-writer semantics are the important limits.";

export const content: ConceptContent = {
  slug: "24-distributed-file-systems-gfs-hdfs",
  title,
  summary,
  order: 24,
  sections: [
    {
      type: "section-1",
      title: "1. Keep metadata off the bulk-data path",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p>GFS and HDFS divide a large file into fixed-size logical chunks/blocks distributed across worker machines. GFS calls its metadata coordinator the master and workers chunkservers; HDFS calls them the NameNode and DataNodes. The coordinator owns namespace, file-to-block mapping, placement, leases or write coordination, and repair decisions. Workers store block files on local disks and serve bytes.</p>
          <ContentTable headers={["Component", "Owns", "Does not do"]} rows={[
            { Component: "GFS master / HDFS NameNode", owns: "Directory and file metadata, block IDs and locations, placement/repair control, coordination state", does: "Stream every file payload through its own network interface" },
            { Component: "GFS chunkserver / HDFS DataNode", owns: "Local block bytes, checksums, read/write serving, heartbeat and block reports", does: "Independently decide the authoritative global namespace" },
            { Component: "Client library", owns: "Metadata requests, direct worker connections, block verification, pipeline/lease protocol and retries", does: "Assume a metadata lookup means the whole file lives on one node" },
          ]} />
          <p>A read asks the coordinator for the relevant block locations once, then streams from a suitable replica. Subsequent blocks can reuse metadata/cache when allowed. A large sequential read therefore scales across worker disks and network links instead of bottlenecking on the NameNode.</p>
          <p>Classic GFS chunks are 64 MB; current HDFS commonly defaults to 128 MB blocks. HDFS does not preallocate the entire configured block size for a short final block. Large logical blocks reduce namespace entries, metadata requests, and transfer setup overhead; they are not a claim that every small file consumes 128 MB of disk.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. A write is a coordinated pipeline with a publication point",
      icon: "🧱",
      content: (
        <div className="stack-md">
          <FlowList items={[
            { title: "Create metadata.", children: "The client asks the NameNode to create the file. Permission and namespace checks happen before data transfer; the NameNode chooses DataNodes for each new block." },
            { title: "Stream packets.", children: "The client sends data to the first DataNode. It forwards bytes to the second, which forwards to the third in a typical three-replica pipeline." },
            { title: "Acknowledge along the chain.", children: "Checksums detect damaged transfer/storage. Acknowledgments flow back through the pipeline. A failed node causes pipeline recovery using the successful data and a new generation/placement as required." },
            { title: "Complete and close.", children: "The client finishes all blocks and the NameNode records completion. Readers must see a coherent file length and committed blocks, not an arbitrarily growing metadata state." },
          ]} />
          <p>The pipeline uses each node&apos;s outbound link for forwarding rather than making the client serialize three full copies. It does not reduce total stored bytes. Replication is commonly three by configuration, not a universal constant, and a write acknowledgement means the configured pipeline succeeded—not that every future failure is survivable.</p>
          <CodeBlock language="text" code={`client --packets--> DN-A --forward--> DN-B --forward--> DN-C
        <--ack-------- DN-A <--ack------- DN-B <--ack------- DN-C

If DN-B fails, do not report a normal successful write and leave one hidden copy.
Recover the pipeline/generation, replace the target as needed, and retain only
replicas at the accepted block generation. Client retries must follow the write protocol.`} />
          <p>GFS uses a lease to select a primary chunkserver that orders mutations for a chunk; secondaries follow that order. Record append has special at-least-once semantics and can leave duplicates/padding after retries, so applications must handle them. HDFS favors a single writer with append support and file leases; it does not offer arbitrary concurrent POSIX writes or general in-place random updates.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Placement and repair determine the durability envelope",
      icon: "🌐",
      content: (
        <div className="stack-md">
          <p>Three copies on one rack survive independent disk failures better than one copy, but a rack power or top-of-rack switch failure removes all three. HDFS&apos;s usual three-replica placement favors a local first replica, a second off-rack, and a third on another node in that remote rack. This balances write traffic with rack-failure tolerance; administrators can define different policies.</p>
          <p>DataNodes send heartbeats and block reports. The NameNode uses them to discover missing, excess, corrupt, or under-replicated blocks and schedules replication from surviving copies. A temporary heartbeat timeout should not trigger an uncontrolled copy storm. Repair priority depends on how few copies remain and whether a block is expected on decommissioning or stale nodes.</p>
          <FormulaList items={[
            { label: "Replicated raw capacity", formula: String.raw`S_{raw}\approx S_{logical}\times RF + S_{metadata/scratch}` },
            { label: "Repair bandwidth floor", formula: String.raw`B_{repair}\geq\frac{Bytes\ to\ restore}{Target\ repair\ time}` },
            { label: "Illustrative k+m erasure overhead", formula: String.raw`Overhead=\frac{k+m}{k}` },
          ]} />
          <p>Restoring 20 TiB in one hour needs at least about <code>20 TiB / 3600 s ≈ 5.8 GiB/s</code> of effective end-to-end copy bandwidth. That competes with reads and writes and assumes surviving replicas can supply it. Rack placement plus fast repair is the actual failure argument, not “replication factor three” alone.</p>
          <p>Modern HDFS also supports erasure coding for suitable immutable/cold data. It reduces raw overhead versus three replicas but increases reconstruction I/O and small/random-read complexity. This is distinct from classic GFS&apos;s replicated chunks and from the host-local parity in <Link prefetch={false} href="/system-design/core-concepts/22-raid-and-durability-basics" className="content-internal-link">RAID</Link>.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Metadata is both a capacity ceiling and an availability dependency",
      icon: "🧠",
      content: (
        <div className="stack-md">
          <p>The NameNode keeps serving metadata structures in memory for fast lookup. Every file, directory, and block adds entries; millions of tiny files increase heap, garbage collection, namespace persistence, restart work, and block-report processing even if their byte count is small. Pack records into larger SequenceFiles, Parquet files, or archives when the access pattern permits. Compaction changes the layout, not the application&apos;s small-object semantics automatically.</p>
          <p>A classic single active NameNode makes namespace operations unavailable during failure even though DataNode bytes remain on disk. HDFS HA keeps an active and standby synchronized through a quorum of JournalNodes (or another supported shared-edit mechanism). Failover controllers promote one active, and fencing prevents an isolated old active from continuing writes. A standby without safe fencing risks split-brain metadata.</p>
          <p>The edit log records namespace changes; the fsimage is a checkpoint of namespace state. A secondary/checkpointing NameNode can merge those to bound edit-log growth, but that alone is not a hot HA standby. Distinguish faster restart from automatic failover.</p>
          <p>Federation lets multiple NameNodes own independent namespaces and share DataNode storage. It scales administrative/namespace islands; it does not transparently shard one giant directory. Router-based federation or a redesigned metadata service can add a routing layer. Migrating to object storage changes consistency and operation semantics rather than simply deleting the NameNode problem.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Sequential analytics fits; interactive mutable state does not",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Workload property", "GFS/HDFS consequence", "Choose differently when"]} rows={[
            { property: "Multi-GB/TB files, sequential scans", consequence: "Large transfers amortize metadata and connection setup; schedule compute near replicas when useful", alternative: "Tiny interactive requests dominated by lookup latency" },
            { property: "Create, append, close, read many times", consequence: "Immutable/sealed blocks simplify replication and compute recovery", alternative: "Concurrent range updates and POSIX rename/lock contracts" },
            { property: "Commodity disk/node failures expected", consequence: "Checksums, replicas and background re-replication are normal operation", alternative: "Single-node durability is the only requirement; distributed operation is unnecessary" },
            { property: "Many small mutable records", consequence: "Metadata and lookup overhead dominate", alternative: "Use PostgreSQL, a key-value store, or a database above a suitable storage layer" },
          ]} />
          <p>HBase can put WAL files and immutable SSTables on HDFS while providing indexed record access above it. HDFS remains the block store; HBase owns regions, MemStores, compaction, and query routing. Spark/MapReduce similarly exploit large file splits, but task locality is an optimization, not a correctness requirement.</p>
          <p>Cloud data lakes often store the same large Parquet files in object storage. That separates storage from compute and avoids operating HDFS, while introducing provider-specific listing, request-rate, consistency, and metadata-catalog concerns. It does not make GFS/HDFS mechanisms obsolete: large immutable objects, direct byte paths, placement, and repair remain useful ideas.</p>
          <p>Compare the interface in <Link prefetch={false} href="/system-design/core-concepts/21-storage-types-block-file-object" className="content-internal-link">Storage Types</Link>. Shared NFS paths, HDFS analytical blocks, and HTTP object keys are not interchangeable labels.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Carry the mechanism into our storage problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>The <Link prefetch={false} href="/system-design/problems/41-log-aggregation-search" className="content-internal-link">Log Aggregation</Link> design benefits from large sequential log segments: ingestion can append, compact into analytical files, and let workers scan without routing bytes through a metadata service. Its search indexes and hot query state are separate responsibilities; a distributed file store alone does not provide log search.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/38-user-analytics-pipeline" className="content-internal-link">User Analytics Pipeline</Link> uses durable analytical files plus stream processing. <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Flink checkpoints</Link> and savepoints can live on durable distributed/object storage, while the stream processor still owns source offsets and consistent state.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/87-blob-storage-s3" className="content-internal-link">Blob Storage (S3)</Link> design applies metadata/data separation and checksum-based repair at object scale. <Link prefetch={false} href="/system-design/technologies/object-storage-and-edge" className="content-internal-link">Object Storage and CDN</Link> explains the modern managed alternative, and <Link prefetch={false} href="/system-design/technologies/partitioned-and-analytical-stores" className="content-internal-link">Partitioned and Analytical Stores</Link> covers the query engines above those files.</p>
          <p>When proposing GFS/HDFS, finish with four boundaries: maximum namespace objects, writer/mutation semantics, placement and repair capacity, and NameNode HA/fencing. Without them, “split the file into 128 MB blocks and replicate three ways” describes only the happy path.</p>
        </div>
      ),
    },
  ],
};
