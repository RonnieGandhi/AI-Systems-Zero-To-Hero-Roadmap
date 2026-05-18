import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";

export const title = "RAID and Durability Basics";
export const summary = "RAID tests whether you understand local vs system-level durability. A candidate who says 'we have RAID, so we don't need backups' doesn't understand failure ...";

const tableData_0 = [
  {
    "level": "**RAID 0**",
    "name": "Striping",
    "how": "Data split across disks (no redundancy)",
    "read_performance": "N× (parallel reads)",
    "write_performance": "N× (parallel writes)",
    "usable_capacity__n_disks__size_s": "N × S",
    "fault_tolerant": "0 disks (any failure = data loss)"
  },
  {
    "level": "**RAID 1**",
    "name": "Mirroring",
    "how": "Identical copy on two disks",
    "read_performance": "2× (can read from either)",
    "write_performance": "1× (write to both)",
    "usable_capacity__n_disks__size_s": "S",
    "fault_tolerant": "1 disk"
  },
  {
    "level": "**RAID 5**",
    "name": "Striped with Distributed Parity",
    "how": "Data + parity spread across N disks",
    "read_performance": "N× (reads from data disks)",
    "write_performance": "Slower (compute + write parity)",
    "usable_capacity__n_disks__size_s": "(N-1) × S",
    "fault_tolerant": "1 disk"
  },
  {
    "level": "**RAID 6**",
    "name": "Striped with Double Parity",
    "how": "Like RAID 5 with two parity blocks",
    "read_performance": "N× (reads from data disks)",
    "write_performance": "Even slower (two parity computations)",
    "usable_capacity__n_disks__size_s": "(N-2) × S",
    "fault_tolerant": "2 disks"
  },
  {
    "level": "**RAID 10**",
    "name": "Striped Mirrors (1+0)",
    "how": "Mirror then stripe across pairs",
    "read_performance": "N×",
    "write_performance": "N/2×",
    "usable_capacity__n_disks__size_s": "(N/2) × S",
    "fault_tolerant": "1 disk per mirror pair (min)"
  }
];

const tableData_1 = [
  {
    "workload": "**Write-heavy database** (Postgres primary, high commit rate)",
    "recommended_raid": "RAID 10",
    "why": "Best write performance; no parity computation overhead"
  },
  {
    "workload": "**Read-heavy database** (read replicas, analytics)",
    "recommended_raid": "RAID 10 or RAID 5",
    "why": "RAID 10 for performance; RAID 5 if capacity efficiency matters"
  },
  {
    "workload": "**Bulk storage / archive** (rare writes, capacity-focused)",
    "recommended_raid": "RAID 6",
    "why": "Best capacity efficiency; dual-disk failure protection"
  },
  {
    "workload": "**Temporary / scratch data** (caching, staging, non-critical)",
    "recommended_raid": "RAID 0",
    "why": "Maximum performance; data loss is acceptable"
  },
  {
    "workload": "**Boot volume / OS disk**",
    "recommended_raid": "RAID 1",
    "why": "Simple, reliable; boot recovery straightforward"
  },
  {
    "workload": "**Never**",
    "recommended_raid": "RAID 5 for write-heavy DB",
    "why": "Write penalty from parity computation kills throughput"
  }
];

const tableData_2 = [
  {
    "failure": "Disk failure (1 disk)",
    "raid_protects": "Yes (RAID 1/5/6/10)",
    "what_does": "RAID itself"
  },
  {
    "failure": "Disk failure (2+ simultaneous)",
    "raid_protects": "Only RAID 6 (2 disks), RAID 10 (if both mirrors fail)",
    "what_does": "Replication across nodes"
  },
  {
    "failure": "Node failure (power, hardware, OS crash)",
    "raid_protects": "No",
    "what_does": "Replication; failover to replica"
  },
  {
    "failure": "Data corruption (bit rot, silent corruption)",
    "raid_protects": "Limited (RAID scrub helps)",
    "what_does": "Checksums (ZFS, end-to-end); WAL verification"
  },
  {
    "failure": "Accidental deletion",
    "raid_protects": "No",
    "what_does": "Backups; point-in-time recovery"
  },
  {
    "failure": "Ransomware / malicious deletion",
    "raid_protects": "No",
    "what_does": "Immutable backups; off-site replicas"
  },
  {
    "failure": "Datacenter failure (fire, flood, outage)",
    "raid_protects": "No",
    "what_does": "Cross-region replication; off-site backups"
  },
  {
    "failure": "Application bug corrupting data",
    "raid_protects": "No",
    "what_does": "Backups; point-in-time recovery"
  }
];

const tableData_3 = [
  {
    "strategy": "**RAID**",
    "protects_against": "Single disk failure",
    "recovery_time": "Seconds (rebuild)",
    "rpo": "Zero (if rebuild succeeds)"
  },
  {
    "strategy": "**Replication** (sync)",
    "protects_against": "Node failure",
    "recovery_time": "Seconds (promote replica)",
    "rpo": "Zero"
  },
  {
    "strategy": "**Replication** (async)",
    "protects_against": "Node failure",
    "recovery_time": "Seconds (promote replica)",
    "rpo": "Seconds of data loss"
  },
  {
    "strategy": "**Snapshots**",
    "protects_against": "Logical corruption, accidental deletion",
    "recovery_time": "Minutes (restore snapshot)",
    "rpo": "Hours (since last snapshot)"
  },
  {
    "strategy": "**Backups**",
    "protects_against": "Catastrophic failure, ransomware, corruption",
    "recovery_time": "Hours to days (restore from backup)",
    "rpo": "Hours to days (since last backup)"
  },
  {
    "strategy": "**Off-site backups**",
    "protects_against": "Datacenter loss",
    "recovery_time": "Days (rebuild infrastructure)",
    "rpo": "Hours to days"
  }
];

const tableData_4 = [
  {
    "trap": "\"RAID means we don't need backups\"",
    "why_it_kills_you": "RAID ≠ backup; different failure domains",
    "how_to_avoid": "\"RAID for disk failure; replication for node failure; backups for datacenter/ransomware protection\""
  },
  {
    "trap": "RAID 5 for write-heavy DB",
    "why_it_kills_you": "Write penalty from parity; terrible write throughput",
    "how_to_avoid": "\"RAID 10 for write-heavy DB; RAID 5 for read-heavy or archival\""
  },
  {
    "trap": "Ignoring rebuild time",
    "why_it_kills_you": "Large HDD RAID 5 rebuild takes hours/days; another disk failure during rebuild = total loss",
    "how_to_avoid": "\"RAID 6 for large arrays (dual parity tolerates second failure during rebuild)\""
  },
  {
    "trap": "RAID 0 for anything important",
    "why_it_kills_you": "No redundancy; any disk failure = all data lost",
    "how_to_avoid": "Only for scratch/cache/non-critical data"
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
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>RAID tests whether you understand local vs system-level durability. A candidate who says "we have RAID, so we don't need backups" doesn't understand failure domains. A candidate who chooses RAID 6 for a write-heavy database without testing shows inexperience. The key insight systems require: RAID protects against disk failure; it does NOT protect against node failure, data corruption, accidental deletion, or datacenter loss.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Level","Name","How","Read Performance","Write Performance","Usable Capacity (N disks, size S)","Fault Tolerant"]} rows={tableData_0} />
          <h3>Which RAID to Choose?</h3>
          <ContentTable headers={["Workload","Recommended RAID","Why"]} rows={tableData_1} />
          <h3>What RAID Does NOT Protect Against</h3>
          <p>RAID is local disk redundancy only. It does not protect against:</p>
          <ContentTable headers={["Failure","RAID Protects?","What Does?"]} rows={tableData_2} />
          <h3>RAID vs Replication vs Backups</h3>
          <ContentTable headers={["Strategy","Protects Against","Recovery Time","RPO"]} rows={tableData_3} />
          <h3>In the Cloud Era</h3>
          <p>Cloud providers abstract RAID away. When you provision an EBS volume or managed DB:</p>
          <ul>
  <li>AWS EBS \<code>gp3/io2\</code>: Data is automatically replicated within an AZ (like RAID behind the scenes)</li>
  <li>AWS RDS: Multi-AZ deployment = synchronous replication to standby (like RAID 1 across machines)</li>
  <li>GCP Persistent Disk: Automatically replicated</li>
</ul>
          <p>So why learn RAID? Because:</p>
          <ol>
  <li>evaluators still ask about it to test storage fundamentals</li>
  <li>On-premise / hybrid deployments need it</li>
  <li>Understanding the concepts helps you reason about cloud durability guarantees</li>
</ol>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_4} />
        </div>
      ),
    },
    {
      type: "section-4",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <ul>
  <li><strong>KV Store</strong> (Problem 10): Storage engine uses RAID 10 for WAL + SSTable storage</li>
  <li><strong>Blob Storage S3</strong> (Problem 15 Batch 2): Erasure coding (a modern, distributed alternative to RAID)</li>
  <li><strong>Backup &amp; Disaster Recovery</strong> (Problem 37 Batch 3): RAID + replication + snapshots + off-site backups = layered durability</li>
  <li><strong>Time-Series DB</strong> (Problem 16 Batch 2): RAID 10 for hot data; erasure coding for cold data</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Takeaways & Core Concepts Summary",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <ul>
  <li>RAID 0 = stripe (performance, no redundancy). RAID 1 = mirror (redundancy, 50% capacity).</li>
  <li>RAID 5 = distributed parity (1 disk failure OK, write penalty). RAID 6 = double parity (2 disk failure OK).</li>
  <li>RAID 10 = stripe of mirrors (best performance + redundancy, 50% efficiency).</li>
  <li>Write-heavy DB {"\u2192"} RAID 10. Archive/capacity {"\u2192"} RAID 6. Cache/scratch {"\u2192"} RAID 0.</li>
  <li>RAID protects: disk failure. RAID does NOT protect: node failure, corruption, deletion, datacenter loss.</li>
  <li>Durability hierarchy: RAID &lt; Replication &lt; Snapshots &lt; Backups &lt; Off-site Backups</li>
</ul>
        </div>
      ),
    },
  ],
};
