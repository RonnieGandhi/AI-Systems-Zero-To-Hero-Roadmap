import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Storage Types: Block, File, & Object";
export const summary = "Storage decisions set system limits: deploy Block Storage for low-latency database engines; use Shared File systems for legacy app mounts; select Object Storage for flat, infinite assets scales.";

const tableDataComparison = [
  {
    "dimension": "Block Storage",
    "access": "Sector volumes over FC/iSCSI.",
    "latency": "Sub-millisecond (ultra-fast raw disk access).",
    "scalability": "Fixed-capacity volumes (requires manual volume extension)."
  },
  {
    "dimension": "File Storage",
    "access": "Shared directory paths over NFS/SMB.",
    "latency": "Moderate (network lookup overheads).",
    "scalability": "Elastic up to file-server storage limits."
  },
  {
    "dimension": "Object Storage",
    "access": "REST HTTP API calls (GET/PUT).",
    "latency": "High (HTTP handshake roundtrips).",
    "scalability": "Strictly infinite capacity scaling."
  }
];

const tableUsage = [
  {
    "system": "PostgreSQL Data Directory",
    "storage": "Block Storage (AWS EBS GP3)",
    "rationale": "High-velocity random transaction updates require raw block sector access and stable, provisioned IOPS throughput."
  },
  {
    "system": "YouTube User Video Uploads",
    "storage": "Object Storage (AWS S3)",
    "rationale": "Flat metadata models, infinite scalability targets, low hosting costs, and trivial CDN edge cache integration."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Block low latency** (interacts directly with raw sectors, bypassing OS filesystem abstractions for maximum database performance)",
    "cost": "**No Multi-Node Writes** (cannot be attached to multiple active servers concurrently without immediate block corruption)"
  },
  {
    "benefit": "**Object infinite scale** (flat directory structure maps keys to values, scaling to Exabytes without sizing updates)",
    "cost": "**No Random Modifies** (files are completely immutable; editing a single byte requires rewriting the entire object)"
  }
];

export const content: ConceptContent = {
  slug: "21-storage-types-block-file-object",
  title,
  summary,
  order: 21,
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
              <p className="text-sm mt-1">Comparing Block (raw disk partitions), File (hierarchical shared folders), and Object (flat metadata buckets) storage architectures.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Matching workload I/O profiles (low-latency writes vs massive immutable files) to the optimal storage engine to balance performance, cost, and scale.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
              <p className="text-sm mt-1">Database transactional volumes, shared legacy app server mounts, and large media files distributions.</p>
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
              <span className="text-xs font-bold text-accent-2 font-mono">💾 Raw Block Sectors</span>
              <p className="text-xs mt-1">Like a blank slate disk volume. Operating systems format Block drives with native filesystems (ext4) to host databases.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">📂 Hierarchical Files</span>
              <p className="text-xs mt-1">Organized in nested folders. Shared File systems (NFS) enable multiple hosts to read/write shared configuration files.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🪣 Flat HTTP Objects</span>
              <p className="text-xs mt-1">No nested folders. Objects represent key-value states accessed via HTTP APIs. Ideal for holding static media assets.</p>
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
              <p className="text-xs mt-1">Sizing databases, designing media ingress systems, configuring shared application assets, or calculating monthly hosting budgets.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Database CPU/disk stalls due to network storage latency spikes, high cloud costs from misallocated block volumes, and file corruptions.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
              <p className="text-xs mt-1">Storage cost efficiency, data throughput speeds, random write capacities, and absolute storage scale limits.</p>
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
          <p className="text-sm">Storage types represent distinct data models, from raw sector block arrays to shared NFS files and flat key-value HTTP buckets:</p>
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
            <li><strong>Storage Paradigm Classifications Matrix</strong>: Comparing the structural dimensions:</li>
          </ul>
          <ContentTable headers={["Storage Dimension", "Access Interface", "Access Latency Bounds", "Capacity Scalability"]} rows={tableDataComparison} />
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
            <span className="text-sm font-bold text-accent">🌩️ The Block Concurrent Write Corruption</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Attaching a single raw block storage volume (e.g. AWS EBS) to two concurrent server instances to write files directly. Since typical operating system filesystems assume sole ownership of block device locks, dual-writes corrupt the block headers, destroying the partition.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Banish concurrent raw block mounts. Use **Shared File Systems (NFS/AWS EFS)** which coordinate multi-node file-level locking, or interface via HTTP **Object Stores**.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 Object Store Metadata Search Meltdown</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Object stores feature a flat layout with zero native directory hierarchies or SQL join queries. Executing `SELECT * FROM bucket WHERE uploaded_by = 'user_123'` requires sequentially scanning billions of objects, rendering lookup operations slow and costly.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Never query object stores directly. Maintain a secondary index catalog database (e.g., PostgreSQL or DynamoDB) that maps user IDs to specific Object S3 HTTP URLs.</p>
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
          <ContentTable headers={["Production Workload", "Selected Storage Tier", "Architectural Rationale"]} rows={tableUsage} />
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
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Storage Selection When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing databases requiring high-concurrency random block updates.</li>
              <li>You must scale media asset pipelines (user avatars, videos, invoice PDFs) to handle infinite data growth at minimal hosting costs.</li>
              <li>You need to mount a shared directory path across multiple legacy monolith application containers.</li>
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
            <li><strong>Distributed File Systems: GFS & HDFS</strong>: High-scale cluster filesystems.</li>
            <li><strong>RAID & Durability Basics</strong>: Low-level disk reliability designs.</li>
            <li><strong>Write-Ahead Logging (WAL) & Data Durability</strong>: Streaming database updates directly onto block partitions.</li>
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
          <h3>S3 Object Lifecycle Policies (Cloud Budget Economy)</h3>
          <p className="text-sm">For massive, high-volume analytics systems, static assets and log files accumulate rapidly. Retaining all raw files inside primary High-Performance Object storage tiers forever wastes immense budget resources.</p>
          <p className="text-sm font-semibold mb-2">**Solution: Dynamic Tiered Lifecycle Transitions**</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li><strong>Active Tier (0 - 30 days)</strong>: Store new logs inside standard S3 buckets for instant sub-second retrieval.</li>
            <li><strong>Infrequent Access Tier (30 - 90 days)</strong>: Automatically transition logs to **S3-IA** (Infrequent Access) to cut hosting costs by 50% (introduces small retrieval fees).</li>
            <li><strong>Glacier Archive Tier (90 - 365 days)</strong>: Transition logs to **S3 Glacier Flexible** for long-term backups (reduces storage costs by 80%, retrieval takes 1-5 hours).</li>
            <li><strong>Permanent Deletion (365+ days)</strong>: Configure strict deletion policies to purge expired log files, keeping storage footprint bounded.</li>
          </ol>
        </div>
      )
    }
  ]
};
