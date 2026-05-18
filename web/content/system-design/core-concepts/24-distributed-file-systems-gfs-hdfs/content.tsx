import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3 } from "./ascii";

export const title = "Distributed File Systems: GFS and HDFS";
export const summary = "GFS/HDFS are the most-cited distributed systems in academic literature. evaluators use them to test: (1) Can you separate metadata from data? (2) Do you unde...";

const tableData_0 = [
  {
    "large_blocks__128_mb": "Fewer metadata entries in NameNode memory",
    "small_blocks__4_kb": "Massive metadata explosion (10M files × 4KB blocks = 40M entries)"
  },
  {
    "large_blocks__128_mb": "Fewer network round trips per file",
    "small_blocks__4_kb": "More round trips → higher latency"
  },
  {
    "large_blocks__128_mb": "Higher sequential throughput",
    "small_blocks__4_kb": "More random I/O"
  },
  {
    "large_blocks__128_mb": "Wastes space for tiny files (a 1 KB file occupies 128 MB)",
    "small_blocks__4_kb": "No space waste"
  }
];

const tableData_1 = [
  {
    "property": "**Access**",
    "gfs_hdfs": "HDFS API, file:// mount (FUSE)",
    "object_storage__s3": "HTTP/S3 API",
    "modern_parallel_fs__lustre__gpfs": "POSIX mount"
  },
  {
    "property": "**Block size**",
    "gfs_hdfs": "Large (64–128 MB)",
    "object_storage__s3": "Variable (object size)",
    "modern_parallel_fs__lustre__gpfs": "Medium (1–16 MB)"
  },
  {
    "property": "**Metadata**",
    "gfs_hdfs": "Single NameNode (HA)",
    "object_storage__s3": "Fully distributed metadata",
    "modern_parallel_fs__lustre__gpfs": "Distributed metadata"
  },
  {
    "property": "**Write model**",
    "gfs_hdfs": "Append, write-once",
    "object_storage__s3": "Replace entire object",
    "modern_parallel_fs__lustre__gpfs": "Full POSIX write"
  },
  {
    "property": "**Small files**",
    "gfs_hdfs": "Poor",
    "object_storage__s3": "Good",
    "modern_parallel_fs__lustre__gpfs": "Good"
  },
  {
    "property": "**Latency**",
    "gfs_hdfs": "Moderate (coordination overhead)",
    "object_storage__s3": "Moderate (HTTP overhead)",
    "modern_parallel_fs__lustre__gpfs": "Low (POSIX)"
  },
  {
    "property": "**Best for**",
    "gfs_hdfs": "Analytics, Hadoop ecosystem",
    "object_storage__s3": "General cloud storage, web serving",
    "modern_parallel_fs__lustre__gpfs": "HPC, scientific computing"
  }
];

const tableData_2 = [
  {
    "trap": "Ignoring small-file metadata explosion",
    "why_it_kills_you": "100M tiny files → NameNode OOM",
    "how_to_avoid": "\"We batch small files into larger archives, or use object storage for small files\""
  },
  {
    "trap": "Using HDFS for random read/write workloads",
    "why_it_kills_you": "HDFS optimizes for sequential access, not random",
    "how_to_avoid": "\"For transactional random access, use a database. HDFS is batch/analytics.\""
  },
  {
    "trap": "No failover plan for NameNode",
    "why_it_kills_you": "Single NameNode = SPOF",
    "how_to_avoid": "\"HDFS HA with standby NameNode + JournalNode quorum; failover in < 2 minutes\""
  },
  {
    "trap": "No block placement strategy",
    "why_it_kills_you": "Replicas on same rack → rack failure = data loss",
    "how_to_avoid": "\"Rack-aware placement: replica 1 on local rack, replica 2 on different rack, replica 3 on another rack\""
  },
  {
    "trap": "Forgetting storage overhead",
    "why_it_kills_you": "3× replication on 1 PB = 3 PB actual storage",
    "how_to_avoid": "\"3 PB raw for 1 PB usable. Erasure coding reduces overhead for cold data.\""
  }
];

export const content: ConceptContent = {
  slug: "24-distributed-file-systems-gfs-hdfs",
  title,
  summary,
  order: 24,
  sections: [
    {
      type: "section-1",
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>GFS/HDFS are the most-cited distributed systems in academic literature. evaluators use them to test: (1) Can you separate metadata from data? (2) Do you understand why large blocks work better than small? (3) Can you handle failure as a normal condition? A candidate who understands GFS architecture can reason about any large-scale storage system — S3, HDFS, Bigtable, Cassandra — because they share the same principles.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <AsciiDiagram diagram={diagram1} />
          <h3>NameNode / Master (Metadata Server)</h3>
          <ul>
  <li>Stores: directory tree, filename {"\u2192"} block mapping, block {"\u2192"} DataNode mapping</li>
  <li>All metadata in memory for speed (operations require no disk I/O for metadata lookup)</li>
  <li>Persisted via: edit log (journal of changes) + fsimage (periodic snapshot)</li>
  <li>Single point of failure (classic GFS/HDFS1): failover to Standby via shared edit log or JournalNodes (HDFS HA)</li>
  <li>Does NOT store data — clients read/write data directly to DataNodes</li>
</ul>
          <h3>DataNodes / ChunkServers (Storage)</h3>
          <ul>
  <li>Store data blocks on local disks</li>
  <li>Report to NameNode: "I have blocks A, B, C" via heartbeat</li>
  <li>Replicate blocks to other DataNodes (pipeline replication)</li>
  <li>Block reports + heartbeat = NameNode knows which blocks exist where</li>
  <li>No metadata about files — just raw block storage</li>
</ul>
          <h3>Client</h3>
          <ol>
  <li>Asks NameNode: "Where is block X of file Y?"</li>
  <li>NameNode replies: DataNode 1, 2, 3 (ordered by proximity)</li>
  <li>Client reads/writes directly to DataNodes (no NameNode in data path)</li>
  <li>Client caches block locations (reduces NameNode load)</li>
</ol>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <h3>1. Large Block Sizes (64 MB – 128 MB)</h3>
          <p>Why large blocks? GFS/HDFS are designed for large files (GB to TB), not millions of small files.</p>
          <ContentTable headers={["Large Blocks (128 MB)","Small Blocks (4 KB)"]} rows={tableData_0} />
          <p><strong>Trade-off</strong>: Excellent for analytics (large sequential reads). Terrible for many small files.</p>
          <h3>2. Write-Once, Read-Many (Append-Optimized)</h3>
          <p>GFS/HDFS optimize for:</p>
          <ul>
  <li>Large sequential appends</li>
  <li>Batch reads of entire files</li>
  <li>Few random writes (no in-place modification)</li>
</ul>
          <p><strong>Why</strong>: Analytics workloads (MapReduce) read entire files sequentially. You don't update byte 537 of a terabyte log file.</p>
          <h3>3. Replication by Default (Typically 3×)</h3>
          <p>Replication (not RAID, not erasure coding originally):</p>
          <ul>
  <li>Simple to implement</li>
  <li>3 copies = 200% storage overhead</li>
  <li>Provides both durability and read bandwidth (can read from any replica)</li>
</ul>
          <p><strong>Modern HDFS</strong>: Supports erasure coding (Reed-Solomon) for cold data — same durability as 3× replication with ~50% overhead.</p>
          <h3>4. Move Computation to Data</h3>
          <p>In MapReduce/Hadoop:</p>
          <ul>
  <li>Don't stream terabytes of data to the compute node</li>
  <li>Place compute tasks on the DataNode that already has the data</li>
  <li>This is "data locality" — reduces network I/O, increases throughput</li>
</ul>
          <h3>5. Failure Is Normal</h3>
          <p>Thousands of commodity machines {"\u2192"} failures are continuous, not exceptional:</p>
          <ul>
  <li>DataNode failure {"\u2192"} re-replicate under-replicated blocks</li>
  <li>NameNode failure {"\u2192"} failover to standby</li>
  <li>Disk failure {"\u2192"} block loss detected via heartbeat timeout</li>
  <li>Network partition {"\u2192"} some DataNodes unreachable; NameNode schedules re-replication</li>
</ul>
          <h3>Write Path (Pipeline Replication)</h3>
          <AsciiDiagram diagram={diagram2} />
          <p>Pipeline replication reduces client bandwidth: client sends once; DataNodes forward among themselves.</p>
          <h3>Read Path</h3>
          <AsciiDiagram diagram={diagram3} />
          <h3>Small File Problem</h3>
          <p>GFS/HDFS are terrible for billions of small files:</p>
          <p><strong>Problem</strong>: Each file (regardless of size) needs a metadata entry in NameNode memory. 100 million 1 KB files:</p>
          <ul>
  <li>Data on disk: ~100 GB (tiny)</li>
  <li>Metadata in NameNode memory: ~100M × 150 bytes ≈ 15 GB (massive — exceeds practical NameNode heap)</li>
</ul>
          <p><strong>Solutions</strong>:</p>
          <ul>
  <li><strong>HAR (Hadoop Archive)</strong>: Pack small files into a larger archive file</li>
  <li><strong>SequenceFile</strong>: Append small files into a single large file with index</li>
  <li><strong>Use object storage (S3)</strong> for small files instead of HDFS</li>
  <li><strong>CombineFileInputFormat</strong> in MapReduce to process multiple small files as one split</li>
</ul>
          <h3>GFS/HDFS vs Modern Alternatives</h3>
          <ContentTable headers={["Property","GFS/HDFS","Object Storage (S3)","Modern Parallel FS (Lustre, GPFS)"]} rows={tableData_1} />
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_2} />
        </div>
      ),
    },
    {
      type: "section-5",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <ul>
  <li><strong>Distributed File Systems</strong> (Problem 24 Batch 2): Core GFS/HDFS architecture</li>
  <li><strong>Blob Storage S3</strong> (Problem 15 Batch 2): S3 is the spiritual successor — similar architecture without the single-NameNode limitation</li>
  <li><strong>Dropbox</strong> (Problem 19): The Delta sync + block storage design borrows from GFS principles</li>
  <li><strong>Analytics Pipeline</strong> (Problem 9 Batch 2): HDFS as the data lake storage</li>
  <li><strong>Search Engine</strong> (Problem 11): Distributed index storage can follow GFS-like block replication</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "5. Key Takeaways & Core Concepts Summary",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <ul>
  <li>Architecture: NameNode (metadata, in-memory) + DataNodes (data blocks, 64–128 MB)</li>
  <li>Client reads/writes directly to DataNodes; NameNode only for block location lookup</li>
  <li>Large blocks: fewer metadata entries, higher sequential throughput, poor for small files</li>
  <li>Pipeline replication: Client {"\u2192"} DN1 {"\u2192"} DN2 {"\u2192"} DN3; minimizes client bandwidth</li>
  <li>Write-once, append-optimized; random in-place updates not supported</li>
  <li>Rack-aware placement: replicas across racks for fault tolerance</li>
  <li>Small file problem: metadata overload in NameNode memory</li>
  <li>Move computation to data: run MapReduce on nodes that hold the data</li>
</ul>
        </div>
      ),
    },
  ],
};
