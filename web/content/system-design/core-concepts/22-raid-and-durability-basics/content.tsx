import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "RAID & Durability Basics";
export const summary = "RAID structures physical hardware redundancy across multi-disk arrays, ensuring server-level disk fault-tolerance and predictable IOPS throughput profiles.";

const tableRaidLevels = [
  {
    "level": "RAID 0 (Striping)",
    "fault_tolerance": "0 Disks (Any disk failure crashes the entire partition).",
    "read_write": "Excellent Read & Write (concurrency across all disks).",
    "use": "Non-critical temporary caches, scratch files."
  },
  {
    "level": "RAID 1 (Mirroring)",
    "fault_tolerance": "N - 1 Disks (Can survive until last mirrored replica fails).",
    "read_write": "Good Read; Normal Write (must write to both mirrors).",
    "use": "OS Boot drives, critical single-database WAL partitions."
  },
  {
    "level": "RAID 5 (Parity)",
    "fault_tolerance": "1 Disk (Survives single disk crash via XOR parity blocks).",
    "read_write": "Good Read; Poor Write (requires reading and re-computing parities).",
    "use": "Large analytical read-heavy clusters, corporate NAS volumes."
  },
  {
    "level": "RAID 10 (1+0 Striped Mirrors)",
    "fault_tolerance": "Up to N/2 Disks (1 disk per mirror pool).",
    "read_write": "Ultra-fast Read & Write (combines mirroring and striping).",
    "use": "High-throughput production database storage disks (SQL/NoSQL)."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Server Uptime Protection** (survives hard drive hardware crashes without server reboots, maintaining SLAs)",
    "cost": "**Storage Capacity Penalty** (mirroring and parity require 30-50% redundant capacity overheads)"
  },
  {
    "benefit": "**Enhanced IOPS Speed** (striping routes read/write queues across multiple spindles concurrently, bypassing single disk limits)",
    "cost": "**No Disaster Protection** (does not shield against accidental file deletions, malware, or complete datacenter fires)"
  }
];

export const content: ConceptContent = {
  slug: "22-raid-and-durability-basics",
  title,
  summary,
  order: 22,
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
              <p className="text-sm mt-1">RAID (Redundant Array of Independent Disks) coordinates multiple physical drives into a single logical volume managed by a hardware or software controller.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Protecting physical hosts against hardware hard drive failures and increasing disk read/write throughput concurrency.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
              <p className="text-sm mt-1">Bare-metal server storage clusters, network-attached storage (NAS) arrays, and database hosts disk pools.</p>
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
              <span className="text-xs font-bold text-accent-2 font-mono">📊 Striping (Performance)</span>
              <p className="text-xs mt-1">RAID 0 splits data files across multiple disks sequentially. This doubles read/write concurrency, but guarantees data loss on single disk crash.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🪞 Mirroring (Redundancy)</span>
              <p className="text-xs mt-1">RAID 1 duplicates the exact same bytes onto a secondary disk clone. Ideal for zero-latency data resilience.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🧮 XOR Parity (Efficiency)</span>
              <p className="text-xs mt-1">RAID 5 writes logical mathematical XOR blocks across drives. If one drive fails, the controller recomputes missing bytes on-the-fly.</p>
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
              <p className="text-xs mt-1">Configuring bare-metal database instances, sizing cloud storage IOPS bounds, or planning physical high-availability datacenters.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Catastrophic host downtimes from routine hardware disk crashes, database write performance bottlenecks, and single-drive capacity halts.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
              <p className="text-xs mt-1">Disk write IOPS throughputs, single-host liveness SLAs, hardware capacity ratios, and physical storage costs.</p>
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
          <p className="text-sm">RAID levels utilize striping to scale bandwidth, mirroring to secure replication, and parities to optimize cost efficiency:</p>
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
            <li><strong>Core RAID Level Configurations Matrix</strong>: Evaluating hardware arrays:</li>
          </ul>
          <ContentTable headers={["RAID Level", "Fault Tolerance Limit", "Read / Write Performance Impact", "Primary Use Case"]} rows={tableRaidLevels} />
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
            <span className="text-sm font-bold text-accent">🌩️ RAID is NOT a Backup System (Fatal delusion)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Assuming RAID 1/5 redundancy guards against data loss. If a user deletes a folder or malware encrypts the filesystem, the RAID controller mirrors the deletion/corruption instantly across all drives, destroying data.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Implement automated, isolated **Multi-region Daily Backups** stored in distinct object storage pools featuring version retention locks.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 The RAID 5 Write Parity Penalty (Write amplification)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Every write query inside a RAID 5 array requires reading the old data block, reading the old parity block, recalculating the new XOR parity, and writing both blocks to disks. This four-I/O overhead chokes high-write databases.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Banish RAID 5 from transactional write-heavy databases. Deploy **RAID 10** (striped mirrors) which provides concurrent performance without computational parity penalties.</p>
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
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Transactional Database Servers (RAID 10)</strong>: Enterprise database clusters combine mirroring safety and striped performance to maximize disk transaction speeds.</li>
            <li><strong>Glacier Cold Object Storage (Erasure Coding)</strong>: Modern cloud stores bypass physical RAID limits entirely by using distributed Erasure Coding, splitting user data into N data chunks + M parity fragments distributed across separate datacenter regions.</li>
          </ul>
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
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think RAID & Disk Durability When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing physical database host infrastructure requiring stable server-level disk resilience.</li>
              <li>Your disk write/read requirements outgrow the performance limitations of a single SSD drive.</li>
              <li>You want to prove how deep systems knowledge (like RAID write penalties or XOR parities) affects cloud EBS volumes selections.</li>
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
            <li><strong>Write-Ahead Logging (WAL) & Data Durability</strong>: Streaming WAL events to local RAID 1/10 partitions.</li>
            <li><strong>Storage Types: Block, File, Object</strong>: Storage abstractions mapping down to physical disks arrays.</li>
            <li><strong>Distributed File Systems: GFS & HDFS</strong>: Managing block durability over multiple nodes decentralized.</li>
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
          <h3>The XOR Math behind RAID 5</h3>
          <p className="text-sm">To secure data with minimal storage overhead, RAID 5 leverages the logical **Exclusive OR (XOR)** operator:</p>
          <CodeBlock language="text" code={"Data Block 1 = 10101010\nData Block 2 = 11110000\nParity Block = Block 1 ⊕ Block 2\n             = 01011010"} />
          <p className="text-sm">If Disk A crashes (losing Data Block 1), the controller recomputes it dynamically by executing the XOR operation across the surviving drive and the parity block:</p>
          <CodeBlock language="text" code={"Block 1 = Block 2 ⊕ Parity Block\n        = 11110000 ⊕ 01011010\n        = 10101010  (Perfect recovery!)"} />
          <p className="text-sm">This mathematically restores missing bytes on-the-fly, sacrificing slight CPU computation cycles to achieve substantial hardware economy.</p>
        </div>
      )
    }
  ]
};
