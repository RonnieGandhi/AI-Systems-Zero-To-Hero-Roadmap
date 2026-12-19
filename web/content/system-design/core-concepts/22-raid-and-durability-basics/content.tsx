import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "RAID & Durability Basics";
export const summary = "RAID groups multiple disks into one logical volume for fault tolerance and higher throughput, but it is not a substitute for off-site backups.";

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
    "read_write": "Good Read, Normal Write (must write to both mirrors).",
    "use": "OS Boot drives, critical single-database WAL partitions."
  },
  {
    "level": "RAID 5 (Parity)",
    "fault_tolerance": "1 Disk (Survives single disk crash via XOR parity blocks).",
    "read_write": "Good Read, Poor Write (requires reading and re-computing parities).",
    "use": "Large analytical read-heavy clusters, corporate NAS volumes."
  },
  {
    "level": "RAID 6 (Double Parity)",
    "fault_tolerance": "2 Disks (capacity of N - 2 disks).",
    "read_write": "Good Read, Poorer Write than RAID 5 (two parities to update, six I/Os per small write).",
    "use": "Large arrays of big disks where a second failure during rebuild is a real risk."
  },
  {
    "level": "RAID 10 (1+0 Striped Mirrors)",
    "fault_tolerance": "1 Disk guaranteed, up to N/2 Disks if each failure hits a different mirror pair (losing both disks of one pair loses the array).",
    "read_write": "Ultra-fast Read & Write (combines mirroring and striping).",
    "use": "High-throughput production database storage disks (SQL/NoSQL)."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Server Uptime Protection** (survives hard drive hardware crashes without server reboots, maintaining SLAs)",
    "cost": "**Storage Capacity Penalty** (mirroring costs 50% of raw capacity, while single parity costs 1/N, for example 25% with 4 disks)"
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
          <p className="text-sm mb-3">RAID protects a single machine's disks from hardware failure, but not from fires or accidental deletes. In cloud interviews we mention it when discussing bare-metal DB hosts or explaining why S3 uses erasure coding instead.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">RAID (Redundant Array of Independent Disks) coordinates multiple physical drives into a single logical volume managed by a hardware or software controller.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Protect physical hosts against hardware hard drive failures and increase disk read/write throughput concurrency.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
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
          <p className="text-sm text-muted mb-2">RAID protects a <strong>single machine&apos;s disks</strong> from hardware failure, not from fires, ransomware, or accidental deletes. In cloud interviews, EBS already replicates under the hood, so mention RAID when discussing bare-metal DB hosts or explaining why S3 durability is erasure-coded across racks rather than mirrored with RAID 1.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📊 Striping (Performance)</p>
              <p className="text-xs mt-1">RAID 0 splits data files across multiple disks sequentially. With N disks this multiplies sequential throughput by up to about N, but guarantees data loss on single disk crash.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🪞 Mirroring (Redundancy)</p>
              <p className="text-xs mt-1">RAID 1 duplicates the exact same bytes onto a secondary disk clone. Simple, fast-to-recover resilience at the cost of 2x raw capacity.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🧮 XOR Parity (Efficiency)</p>
              <p className="text-xs mt-1">RAID 5 writes logical mathematical XOR blocks across drives. If one drive fails, the controller recomputes missing bytes on-the-fly.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Don't propose RAID for a cloud-native design, because EBS already replicates. RAID matters for on-prem DB servers or when explaining durability layers. Know RAID 0 (striping, no redundancy), RAID 1 (mirror), and RAID 5/6 (parity) at a high level.</p>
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
          <p className="text-sm mb-2">RAID trades disks for redundancy, and interviewers use it to discuss durability before distributed replication. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Configuring bare-metal database instances, sizing cloud storage IOPS bounds, or planning physical high-availability datacenters.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Catastrophic host downtimes from routine hardware disk crashes, database write performance bottlenecks, and single-drive capacity halts.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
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
          <p className="text-sm">Walk RAID levels as interview comparison steps. <strong>Step 1 (RAID 0):</strong> striping only, which is fast with zero redundancy. <strong>Step 2 (RAID 1):</strong> mirror, which doubles capacity cost and survives one disk. <strong>Step 3 (RAID 5):</strong> parity striping, which survives one disk but carries a rebuild penalty. <strong>Step 4 (RAID 10):</strong> mirror plus stripe, the common DB choice that survives disk failure with lower rebuild risk. <strong>Step 5 (distributed step):</strong> note that RAID protects one machine, while cross-node replication protects the rack.</p>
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
          <p className="text-sm mb-2">Capacity overhead, read/write performance, and fault tolerance vary by level, comparing fault tolerance, the I/O profile, and typical use:</p>
          <ContentTable headers={["RAID Level", "Fault Tolerance Limit", "Read / Write Performance Impact", "Primary Use Case"]} rows={tableRaidLevels} />
          <p className="text-sm mt-3"><strong>Erasure coding (cloud-scale durability):</strong> RAID parity protects one disk in one server. Object stores (S3, GCS) split each object into <em>k</em> data fragments plus <em>m</em> parity fragments (for example, an illustrative 8+3 Reed-Solomon layout) distributed across separate disks, racks, and AZs. With 8+3 you can lose any 3 fragments and still reconstruct, which is 11/8, or 1.375x, storage overhead versus RAID 1&apos;s 2x. Large object stores generally use erasure coding rather than RAID mirrors, though exact schemes are provider-specific. In interviews, use RAID for on-prem DB hosts and erasure coding for distributed blob durability, which ties to <Link prefetch={false} href="/system-design/core-concepts/21-storage-types-block-file-object" className="content-internal-link">Storage Types: Block, File, Object</Link> and the <Link prefetch={false} href="/system-design/problems/87-blob-storage-s3" className="content-internal-link">Blob Storage (S3)</Link> problem.</p>

          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say "RAID is not backup", because it protects against disk failure, not accidental delete or ransomware. Interviewers nod when you distinguish redundancy from backup.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Local redundancy is simpler than distributed replication but does not survive node loss, so we state both:</p>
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
          <p className="text-sm mb-2">Rebuild storms, unrecoverable read errors during rebuild, and RAID-not-backup confusion are the usual traps, so we volunteer them:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">RAID is not a backup</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> RAID mirrors or parity protect against disk failure, not user error. A deleted folder or ransomware infection replicates across all drives immediately.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Keep isolated, versioned backups in separate object storage with retention locks, independent of the RAID array.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">RAID 5 write penalty</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Each RAID 5 write reads old data and parity, recomputes parity, then writes both blocks, which is four I/O operations per logical write. Write-heavy databases suffer.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Avoid RAID 5 for transactional write workloads. Prefer RAID 10 (striped mirrors) for concurrent read/write performance without parity recompute cost.</p>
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
          <p className="text-sm mb-2">Database servers and NAS appliances cite RAID levels in HLD discussions:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Transactional Database Servers (RAID 10)</strong>: Enterprise database clusters combine mirroring safety and striped performance to maximize disk transaction speeds.</li>
            <li><strong>Large Object Stores (Erasure Coding)</strong>: Modern cloud stores bypass physical RAID limits entirely by using distributed Erasure Coding, splitting user data into N data chunks + M parity fragments distributed across separate disks, racks, and availability zones.</li>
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
          <p className="text-sm mb-2">Mention RAID when discussing single-node durability before jumping to distributed replicas:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think RAID &amp; Disk Durability When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing physical database host infrastructure requiring stable server-level disk resilience.</li>
              <li>Your disk write/read requirements outgrow the performance limitations of a single SSD drive.</li>
              <li>You want to explain RAID 5 write penalties or XOR parity when justifying RAID 10 for OLTP workloads.</li>
            </ul>
            <span className="text-sm font-bold text-accent block mt-3 mb-2">🚫 Skip deep RAID detail when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>The design is fully managed cloud (RDS, DynamoDB, S3), where you can say &quot;provider handles disk replication&quot; and pivot to erasure coding or cross-AZ replication instead.</li>
              <li>The problem is application-level durability (WAL, Kafka ISR), which sits above the abstraction that RAID operates at.</li>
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
          <p className="text-sm">RAID connects to WAL durability, block storage, and cluster replication. The block volumes that sit atop RAID arrays on bare metal are described in <Link prefetch={false} href="/system-design/core-concepts/21-storage-types-block-file-object" className="content-internal-link">Storage Types: Block, File, Object</Link>. The low-latency mirrored writes of RAID 10 benefit the segments discussed in <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">Write-Ahead Log and Data Durability</Link>. At cluster scale, rack-level replication replaces RAID entirely, which is the model in <Link prefetch={false} href="/system-design/core-concepts/24-distributed-file-systems-gfs-hdfs" className="content-internal-link">Distributed File Systems (GFS/HDFS)</Link>. For object durability, the <Link prefetch={false} href="/system-design/problems/87-blob-storage-s3" className="content-internal-link">Blob Storage (S3)</Link> problem uses erasure coding across AZs instead of host-level RAID.</p>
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
          <p className="text-sm">To secure data with minimal storage overhead, RAID 5 leverages the logical <strong>Exclusive OR (XOR)</strong> operator, shown here with two data disks and one parity block:</p>
          <CodeBlock language="text" code={"Data Block 1 = 10101010\nData Block 2 = 11110000\nParity Block = Block 1 ⊕ Block 2\n             = 01011010"} />
          <p className="text-sm">If Disk A crashes (losing Data Block 1), the controller recomputes it dynamically by executing the XOR operation across the surviving drive and the parity block:</p>
          <CodeBlock language="text" code={"Block 1 = Block 2 ⊕ Parity Block\n        = 11110000 ⊕ 01011010\n        = 10101010  (Perfect recovery!)"} />
          <p className="text-sm">This mathematically restores missing bytes on-the-fly, sacrificing slight CPU computation cycles to achieve substantial hardware economy.</p>
        </div>
      )
    }
  ]
};
