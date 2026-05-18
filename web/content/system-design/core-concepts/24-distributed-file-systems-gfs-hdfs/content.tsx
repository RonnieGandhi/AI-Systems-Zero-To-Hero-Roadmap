import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Distributed File Systems: GFS & HDFS";
export const summary = "Google File System (GFS) and Hadoop Distributed File System (HDFS) are master-worker storage clusters optimized for sequentially reading and appending massive Multi-Gigabyte log assets across commodity server fleets.";

const tableNodes = [
  {
    "node": "Master / NameNode",
    "mechanic": "Maintains directory tree hierarchy and maps file paths to block arrays in RAM.",
    "role": "Single Coordinator (saves metadata edit logs to disk; does NOT touch file data bytes)."
  },
  {
    "node": "Worker / DataNode",
    "mechanic": "Stores raw 64 MB / 128 MB data block segments on local Linux file disks.",
    "role": "Data Store (streams block bytes directly to clients; executes 3x replication loops)."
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
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Sequential Throughput Economy** (streaming massive 128 MB blocks directly from DataNodes achieves bare-metal disk throughput speeds)",
    "cost": "**No Random Modifies** (files are strictly append-only; editing bytes inside the middle of a file is completely unsupported)"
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
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">What:</span>
              <p className="text-sm mt-1">Master-worker distributed filesystems (GFS, HDFS) designed to store and stream massive, Multi-Terabyte files across clusters of commodity hardware servers.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Providing high-throughput sequential data access for analytics engines while surviving frequent physical server disk failures.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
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
          <p className="text-sm text-muted mb-2">How should I think about this inside system architectures?</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">👑 Decoupled Master Control</span>
              <p className="text-xs mt-1">The NameNode manages directory mappings *only*. Clients query the Master for block addresses, then read data bytes directly from DataNodes.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🧱 Massive Block Segmentation</span>
              <p className="text-xs mt-1">Files are cut into massive 64 MB or 128 MB blocks (rather than standard 4 KB OS filesystem sectors) to minimize NameNode metadata RAM footprints.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🧱 Pipeline replication</span>
              <p className="text-xs mt-1">During file writes, clients stream block chunks to DataNode A in a pipeline. Node A forwards bytes to B, which forwards to C, minimizing network bottlenecks.</p>
            </div>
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
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <span className="text-xs font-bold text-accent-2 font-mono">Needed When:</span>
              <p className="text-xs mt-1">Designing massive big-data batch analytics platforms, or configuring file-level storage systems for Exabyte-scale log pipelines.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Master metadata storage exhaustion, data pipeline network congestions, and critical data loss from frequent hardware server disk crashes.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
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
          <p className="text-sm">In GFS/HDFS clusters, metadata lookups route to the NameNode, while high-volume data streams bypass the master entirely through worker pipeline writes:</p>
          <AsciiDiagram diagram={diagram1} />
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Distributed Cluster Node Matrix</strong>: Structuring master and worker boundaries:</li>
          </ul>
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
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🌩️ The Small-File Master Memory Choke</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Storing millions of small files (e.g. 10 KB PDFs) inside GFS/HDFS. Because the NameNode maps every file's block address metadata inside RAM (consuming ~150 bytes per block), storing millions of blocks chokes the Master's memory, triggering OOM crashes.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Banish small files. Pack small records into larger sequential container archives (e.g. SequenceFiles or HAR files) to bound block counts.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 NameNode Single Point of Failure (SPOF)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> If the single active Master NameNode crashes, metadata mappings are inaccessible, completely freezing all cluster write/read operations.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Deploy a **Secondary NameNode** combined with active-passive **ZooKeeper HA** failover configurations to promote passive standby Masters instantly.</p>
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
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Storage Types: Block, File, Object</strong>: Contrasting shared filesystems (NFS) with analytical DFS architectures.</li>
            <li><strong>RAID & Durability Basics</strong>: Implementing durability at the network layer vs physical disk arrays.</li>
            <li><strong>Write-Ahead Logging (WAL) & Data Durability</strong>: Appending WAL logs to HDFS blocks sequentially.</li>
          </ul>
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
