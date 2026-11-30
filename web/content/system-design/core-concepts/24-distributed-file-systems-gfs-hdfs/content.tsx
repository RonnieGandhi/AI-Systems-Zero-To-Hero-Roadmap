import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Distributed File Systems: GFS & HDFS";
export const summary = "GFS and HDFS spread large files across commodity servers as fixed-size blocks. A NameNode holds metadata, while DataNodes store bytes and replicate for rack-aware durability.";

const tableNodes = [
  {
    "node": "Master / NameNode",
    "mechanic": "Maintains directory tree hierarchy and maps file paths to block arrays in RAM.",
    "role": "Single Coordinator (saves metadata edit logs to disk and does NOT touch file data bytes)."
  },
  {
    "node": "Worker / DataNode",
    "mechanic": "Stores raw 64 MB / 128 MB data block segments on local Linux file disks.",
    "role": "Data Store (streams block bytes directly to clients and executes 3x replication loops)."
  }
];

const tableUsage = [
  {
    "system": "Hadoop MapReduce / Spark",
    "dfs": "HDFS (Distributed File System)",
    "rationale": "High-volume sequential data-analytics jobs stream blocks locally from neighboring DataNodes, conserving cross-rack network bandwidth."
  },
  {
    "system": "BigTable / HBase",
    "dfs": "GFS / HDFS Storage Layer",
    "rationale": "Appends database WAL records and SSTable segments sequentially to immutable DFS blocks, utilizing native 3x replica durability."
  },
  {
    "system": "ML Training Data Lake",
    "dfs": "HDFS or cloud object store (S3 + Spark)",
    "rationale": "Terabyte Parquet datasets land as large sequential files. Many teams now skip on-prem HDFS and read S3 directly, which keeps the same append-only access pattern with managed durability."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Sequential Throughput Economy** (streaming massive 128 MB blocks directly from DataNodes achieves bare-metal disk throughput speeds)",
    "cost": "**No Random Modifies** (files are strictly append-only, so editing bytes inside the middle of a file is completely unsupported)"
  },
  {
    "benefit": "**Commodity Fleet Durability** (built-in 3x replication across distinct hardware server racks shields against routine host failures)",
    "cost": "**Master Metadata RAM Limits** (because the NameNode maps every block in RAM, small-file proliferation exhausts Master memory)"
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
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-3">When data is too big for one disk, distributed file systems split files into chunks across commodity machines. GFS and HDFS are the textbook models, with a master for metadata and chunkservers for bytes.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Master-worker distributed filesystems (GFS, HDFS) designed to store and stream massive, Multi-Terabyte files across clusters of commodity hardware servers.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Providing high-throughput sequential data access for analytics engines while surviving frequent physical server disk failures.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Analytical data lakes, MapReduce/Spark data sources, and LSM-tree database storage backings (HBase, Cassandra SSTables).</p>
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
          <p className="text-sm text-muted mb-2">GFS/HDFS solved &quot;store multi-TB files on cheap disks&quot; for the MapReduce era. Modern cloud data lakes often replace HDFS with <strong>S3 plus Spark or Presto</strong>, as covered in <Link prefetch={false} href="/system-design/core-concepts/21-storage-types-block-file-object" className="content-internal-link">Storage Types: Block, File, Object</Link>, which keeps the same sequential read pattern with no NameNode RAM ceiling. Still name GFS/HDFS when the interviewer asks about Hadoop-era architecture or block replication mechanics.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">👑 Decoupled Master Control</p>
              <p className="text-xs mt-1">The NameNode manages directory mappings *only*. Clients query the Master for block addresses, then read data bytes directly from DataNodes.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🧱 Massive Block Segmentation</p>
              <p className="text-xs mt-1">Files are cut into massive 64 MB or 128 MB blocks (rather than standard 4 KB OS filesystem sectors) to minimize NameNode metadata RAM footprints.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🧱 Pipeline replication</p>
              <p className="text-xs mt-1">During file writes, clients stream block chunks to DataNode A in a pipeline. Node A forwards bytes to B, which forwards to C, minimizing network bottlenecks.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">You rarely design a new GFS, but the pattern appears in S3 (object and metadata separation) and HBase. Mention the single master bottleneck, the large chunk size (64MB), and append-only writes. It is good for batch analytics, not low-latency OLTP.</p>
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
          <p className="text-sm mb-2">Distributed file systems split large files across commodity nodes, and GFS and HDFS are the textbook models. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Designing massive big-data batch analytics platforms, or configuring file-level storage systems for Exabyte-scale log pipelines.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Master metadata storage exhaustion, data pipeline network congestions, and critical data loss from frequent hardware server disk crashes.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Data pipeline sequential read throughput, cluster storage cost boundaries, rack-aware durability, and fault recovery speeds.</p>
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
          <p className="text-sm">Walk GFS architecture as interview steps. <strong>Step 1 (client):</strong> the library splits the file into 64 MB chunks. <strong>Step 2 (master):</strong> the metadata server maps each chunk to its chunkserver locations. <strong>Step 3 (write):</strong> pipeline chain replication writes to chunkservers. <strong>Step 4 (read):</strong> the client contacts the master for locations and reads from the nearest replica. <strong>Step 5 (fault):</strong> the master re-replicates under-replicated chunks.</p>
          <AsciiDiagram diagram={diagram1} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Note the single master metadata bottleneck, since interviewers often ask how you'd scale metadata (sharded namespace, ZFS-style, or object store migration).</p>
          </div>
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Large chunk size, a single master, and append-only writes are the design characteristics we compare, starting with the cluster roles that separate who holds metadata from who holds the data bytes:</p>
          <ContentTable headers={["Node Type", "Operational Mechanic", "Architectural Role"]} rows={tableNodes} />
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Petabyte scale on cheap hardware trades against the master bottleneck and latency, so we state both:</p>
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
          <p className="text-sm mb-2">The master SPOF, small-file overhead, and hotspot chunks are the usual pitfalls, so we volunteer mitigations:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">Small-file NameNode pressure</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Millions of small files (10 KB each) each consume block metadata in NameNode RAM (~150 bytes per block). The master runs out of memory and the cluster stalls.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Pack small records into larger archive files (SequenceFile, HAR) so one logical file maps to fewer blocks.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 NameNode Single Point of Failure (SPOF)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> If the single active Master NameNode crashes, metadata mappings are inaccessible, completely freezing all cluster write/read operations.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Run a standby NameNode with ZooKeeper-managed failover so a passive node can take over when the active master fails.</p>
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
          <p className="text-sm mb-2">MapReduce, log storage, and ML training datasets use HDFS-style systems:</p>
          <ContentTable headers={["Big Data Workload", "Distributed File System Use", "Architectural Rationale"]} rows={tableUsage} />
        </div>
      )
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Reach for distributed FS when files are huge, append-heavy, and sequential read dominates:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Distributed File Systems When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are architecting massive MapReduce batch analytics, clickstream log pools, or ML data lake houses.</li>
              <li>Files are extremely massive (Multi-Gigabyte to Terabyte scales) and strictly append-only (no random modifications).</li>
              <li>You want to build highly-durable data storage tiers using cheap commodity hardware servers rather than expensive SAN storage arrays.</li>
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
          <p className="text-sm">GFS/HDFS connect to object storage evolution, RAID, and stream processing inputs. The positioning of NFS versus DFS versus S3 is covered in <Link prefetch={false} href="/system-design/core-concepts/21-storage-types-block-file-object" className="content-internal-link">Storage Types: Block, File, Object</Link>, while rack replication replaces the host-level RAID described in <Link prefetch={false} href="/system-design/core-concepts/22-raid-and-durability-basics" className="content-internal-link">RAID and Durability Basics</Link>. HBase WAL segments, from <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">Write-Ahead Logging (WAL)</Link>, are stored as HDFS blocks. For full builds, the <Link prefetch={false} href="/system-design/problems/38-user-analytics-pipeline" className="content-internal-link">User Analytics Pipeline</Link> problem shows how a modern S3-based lake often supersedes HDFS, and the <Link prefetch={false} href="/system-design/problems/41-log-aggregation-search" className="content-internal-link">Log Aggregation</Link> problem stores large sequential log files on distributed storage.</p>
        </div>
      )
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Rack-Aware HDFS Replication Policy (Data Safety Economy)</h3>
          <p className="text-sm">To shield data against physical switch failures and electrical outages, GFS/HDFS implements a highly specific **Rack-Aware Placement Policy** during write pipelines:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li><strong>Replica 1</strong>: Placed on a local DataNode node in the same rack as the client (minimizes initial network latency).</li>
            <li><strong>Replica 2</strong>: Placed on a DataNode located in a *different* remote physical server rack (shields against complete local rack power outages).</li>
            <li><strong>Replica 3</strong>: Placed on a secondary DataNode located in the *same* remote physical server rack as Replica 2 (avoids paying high inter-rack network routing overheads for the third copy).</li>
          </ol>
          <p className="text-sm">This optimizes the write pipeline path, balancing local rack writing speed with complete rack-failure survivability.</p>
        </div>
      )
    }
  ]
};
