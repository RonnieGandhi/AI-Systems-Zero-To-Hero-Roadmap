import type { ConceptContent } from "@/content/content-types";
import { ContentTable, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "RAID & Durability Basics";
export const summary = "RAID trades raw capacity and write work for disk-failure tolerance or throughput on one storage system. It neither survives every failure domain nor replaces replication and versioned backups; rebuild exposure and small-write penalties belong in the choice.";

export const content: ConceptContent = {
  slug: "22-raid-and-durability-basics",
  title,
  summary,
  order: 22,
  sections: [
    {
      type: "section-1",
      title: "1. RAID protects a particular failure, not “the data”",
      icon: "🛡️",
      content: (
        <div className="stack-md">
          <p>A RAID controller presents several physical drives as a logical volume. Striping spreads blocks for parallelism, mirroring stores copies, and parity stores enough redundancy to reconstruct selected losses. These mechanisms can keep a host available when a drive fails. They do not make corrupted writes correct, restore a deleted yesterday&apos;s version, or survive loss of the whole host and array.</p>
          <p>State the failure target before naming a level: one disk, two disks, a mirror pair, a shelf/controller, an entire host, or a region. RAID operates mostly at the first few. Database replicas protect against host loss; cross-zone placement addresses a larger fault domain; isolated backups address logical deletion and ransomware. More copies inside one chassis do not replace any of those layers.</p>
          <ContentTable headers={["Layer", "Protects against", "Still loses or replicates"]} rows={[
            { Layer: "RAID parity or mirror", protects: "The specified disk failures within the array", loses: "Controller/array loss, bad application writes, deletes, some silent corruption" },
            { Layer: "Database replica on another host/zone", protects: "Primary host and selected infrastructure failure", loses: "Logical corruption can replicate; failover durability depends on commit policy" },
            { Layer: "Versioned, isolated backup", protects: "Logical deletion/corruption and site loss within backup scope", loses: "Changes after the latest recoverable point; useless without tested restore" },
            { Layer: "Checksums + scrub + repair", protects: "Detected latent sector or in-flight corruption", loses: "Data if no valid redundant copy remains or corruption is valid-looking at that layer" },
          ]} />
          <p>Managed cloud volumes already implement provider-specific redundancy. In a cloud HLD, state the durability and failover contract you need instead of prescribing RAID inside the service. RAID remains useful for bare-metal database hosts and for understanding distributed erasure coding.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Compare usable capacity, failure sets, and write amplification",
      icon: "🧮",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Level", "Usable capacity (N equal disks)", "Failure tolerance", "Write behavior", "Reasonable fit"]} rows={[
            { Level: "RAID 0", capacity: "N", tolerance: "None; any disk loses the array", write: "Striped across disks", fit: "Rebuildable scratch only" },
            { Level: "RAID 1", capacity: "One disk for a two-way mirror", tolerance: "One per mirrored pair/set, depending on layout", write: "Every mirror receives the write", fit: "Small critical volumes, simple recovery" },
            { Level: "RAID 5", capacity: "N - 1", tolerance: "Any one disk; degraded until rebuild completes", write: "Read-modify-write parity for small writes", fit: "Read-heavy capacity where rebuild/write exposure is acceptable" },
            { Level: "RAID 6", capacity: "N - 2", tolerance: "Any two disks", write: "Two parity updates; small writes cost more", fit: "Large arrays needing a second-failure margin" },
            { Level: "RAID 10", capacity: "N / 2", tolerance: "One per mirror pair; multiple failures only if no pair is wiped out", write: "Mirror writes plus striping; no parity calculation", fit: "Latency-sensitive, write-heavy database volumes" },
          ]} />
          <p>“RAID 10 survives N/2 disks” is only a best case. If both members of any mirror pair fail, the striped array loses data. Conversely, RAID 5&apos;s “one disk” does not mean safe immediately after a failure: a second failure or unreconstructable read error before rebuild completes can be fatal.</p>
          <FormulaList items={[
            { label: "Parity for two data blocks", formula: String.raw`P=D_1\oplus D_2` },
            { label: "Recover one missing block", formula: String.raw`D_1=P\oplus D_2` },
            { label: "Illustrative 4-disk RAID 5 usable fraction", formula: String.raw`\frac{N-1}{N}=\frac{3}{4}=75\%` },
          ]} />
          <p>XOR reconstructs bytes only if the surviving blocks and parity belong to the same stripe version. Atomic stripe handling, checksums, power-loss protection, and controller behavior therefore matter; parity alone does not eliminate torn-write concerns.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. The small-write penalty is physical I/O, not a slogan",
      icon: "✍️",
      content: (
        <div className="stack-md">
          <p>For an isolated RAID 5 data-block update, parity must reflect both old and new data. A common read-modify-write sequence reads old data <code>D</code> and old parity <code>P</code>, computes <code>{"P' = P ⊕ D ⊕ D'"}</code>, then writes new data and parity. That is four device operations before considering barriers or extra checksum work. Full-stripe writes can avoid those old-block reads by computing parity from all new data.</p>
          <p>RAID 6 adds a second, independent parity calculation and update. A typical partial-stripe write can require six device I/Os: old data and two old parities read, then new data and two new parities written. Exact controller optimizations vary, but “RAID 6 is free because CPU is cheap” ignores the read-modify-write path and flush ordering.</p>
          <p>Mirroring also writes more than once, yet avoids reading old parity on the critical small-write path. RAID 10 can distribute independent writes across pairs, making it a common bare-metal OLTP choice. Its capacity cost is substantial, and synchronous WAL flushes still bound commit latency. Benchmark the real record size, queue depth, cache policy, and failure mode rather than choosing from level names alone.</p>
          <p>The <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">WAL</Link> converts much of the foreground commit path to sequential appends, but checkpoints and reads still issue other I/O. RAID does not remove the need to fsync; a volatile controller cache can acknowledge data that power loss then destroys.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Rebuild is a second-failure window and a production workload",
      icon: "🚧",
      content: (
        <div className="stack-md">
          <p>Replacing a disk starts reconstruction, not instant recovery. For parity arrays, the controller reads surviving disks and computes missing blocks; for mirrors, it copies the surviving member. During this period, redundant read capacity is lower and user I/O competes with repair. Very large drives increase the bytes and time exposed even when annualized failure rates stay unchanged.</p>
          <FormulaList items={[
            { label: "Optimistic rebuild time", formula: String.raw`T_{rebuild}\gtrsim\frac{Used\ bytes\ on\ replacement}{Effective\ repair\ throughput}` },
            { label: "Illustration only", formula: String.raw`\frac{12\ TiB}{200\ MiB/s}\approx17.5\ hours` },
          ]} />
          <p>The illustration assumes sustained repair bandwidth and ignores live traffic, retries, degraded reads, and throttling; real exposure can be much longer. RAID 6 leaves redundancy after one failure, while RAID 5 has none. RAID 10 often rebuilds from one mirror rather than reading every disk in a parity set, but the relevant pair is still a critical dependency until repair completes.</p>
          <p>Latent sector errors and undetected corruption become important during full reconstruction. Schedule scrubs, verify end-to-end checksums where the stack supports them, monitor medium errors, and alert on degraded arrays. Spares reduce time before repair can start but do not improve a failed array&apos;s redundancy by sitting unused.</p>
          <p>Backpressure repair to protect foreground SLOs, but recognize the tradeoff: slower rebuild extends the vulnerability window. This is an availability/durability decision, not just a storage tuning knob.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Erasure coding moves parity across failure domains",
      icon: "🌐",
      content: (
        <div className="stack-md">
          <p>Distributed erasure coding applies a related idea to nodes and zones. A <code>k+m</code> scheme encodes a stripe into <code>k</code> data and <code>m</code> parity fragments; any <code>k</code> surviving suitable fragments reconstruct it under the scheme&apos;s guarantees. The raw-capacity multiplier is <code>(k+m)/k</code>. An illustrative 6+3 layout stores 1.5× the original bytes and tolerates any three fragment losses.</p>
          <p>Unlike a simple local RAID array, placement can deliberately put fragments on different hosts, racks, or zones. That placement determines which correlated failures are survivable. The encoding numbers alone do not prove durability: concurrent failures, metadata loss, repair capacity, buggy clients, and retention deletion still count.</p>
          <p>Reads and repair also change. An ordinary replicated read fetches one copy; a degraded erasure-coded fragment may require reading <code>k</code> fragments and computing reconstruction. Small objects are often packed into larger sealed stripes to avoid tiny fragments and excessive metadata. Replication favors fast hot reads and simple repair; erasure coding favors capacity efficiency for suitable sealed or colder data.</p>
          <p>See <Link prefetch={false} href="/system-design/core-concepts/21-storage-types-block-file-object" className="content-internal-link">Storage Types</Link> for the object abstraction and the <Link prefetch={false} href="/system-design/problems/87-blob-storage-s3" className="content-internal-link">Blob Storage</Link> design for an explicit hot-replica/cold-erasure-code tradeoff. Its 6+3 profile is illustrative, not a claim about a provider&apos;s internals.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Make the durability argument end to end",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <p>For a bare-metal ledger host, RAID 10 can keep a disk failure off the availability critical path. A synchronous WAL flush makes the commit durable under the stated hardware/cache model; a synchronous standby addresses host loss; archived WAL and versioned snapshots provide recovery points. Each layer has a distinct acknowledgment and failure boundary. “RAID 10 therefore zero data loss” skips almost all of them.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger</Link> design depends on transactional WAL and synchronous replication, not on a named RAID level. A <Link prefetch={false} href="/system-design/problems/03-key-value-store" className="content-internal-link">Key-Value Store</Link> can use mirrored disks beneath WAL and SSTables, but replicas and repair remain application-level decisions.</p>
          <p>For <Link prefetch={false} href="/system-design/core-concepts/24-distributed-file-systems-gfs-hdfs" className="content-internal-link">HDFS/GFS</Link>, blocks are replicated across DataNodes and racks; host-level RAID is not the cluster&apos;s complete durability story. Re-replication after node failure consumes network and disk bandwidth analogous to a RAID rebuild, only at distributed scale.</p>
          <p>Finish with recovery evidence: monitor degraded time and failed repairs, test a disk/host replacement, and restore backups into an isolated environment. RPO states how much acknowledged history can be lost; RTO states how long restoration takes. Redundancy helps meet those objectives, but only a measured restore demonstrates them.</p>
        </div>
      ),
    },
  ],
};
