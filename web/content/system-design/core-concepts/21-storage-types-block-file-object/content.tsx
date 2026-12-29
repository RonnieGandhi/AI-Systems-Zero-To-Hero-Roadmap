import type { ConceptContent } from "@/content/content-types";
import { ContentTable, FlowList, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Storage Types: Block, File, & Object";
export const summary = "Block, file, and object storage expose different operations and consistency boundaries. Choose from I/O shape and sharing semantics, then design multipart publication, metadata, durability, and delivery rather than treating storage as a capacity-only choice.";

export const content: ConceptContent = {
  slug: "21-storage-types-block-file-object",
  title,
  summary,
  order: 21,
  sections: [
    {
      type: "section-1",
      title: "1. Start with the operations the workload performs",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Storage abstraction", "Client operation", "Natural workload", "Boundary to respect"]} rows={[
            { abstraction: "Block volume", operation: "Read/write addressed sectors through an OS or storage engine", workload: "Database pages, WAL, local filesystems, VM root disks", boundary: "Provision capacity and I/O; ordinary local filesystems require exclusive ownership" },
            { abstraction: "Shared file", operation: "Open a path, traverse directories, read/write ranges, rename, lock", workload: "POSIX applications, shared scratch, worker mounts", boundary: "Network metadata and lock semantics matter as much as bandwidth" },
            { abstraction: "Object", operation: "HTTP PUT/GET/DELETE by bucket and key; range GET and multipart upload", workload: "Media generations, documents, backups, logs, analytical files", boundary: "Keep business indexes elsewhere; do not assume POSIX mutation or directory behavior" },
          ]} />
          <p>These are interfaces, not disk-speed rankings. Local NVMe, a network block volume, NFS, and an object service have different latency distributions and failure modes. A cloud block device is already a distributed storage product beneath its block API; “block” does not imply a directly attached physical disk.</p>
          <p>A 4 KB database page update and a 4 GB video upload both consume bytes, but they optimize different paths. The database needs durable, low-latency random writes and atomic page semantics. The video needs resumable large transfers, cheap retention, and scalable delivery. Putting either workload on the other abstraction adds an emulation layer rather than solving the requirement.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Database storage is an IOPS and flush-latency problem",
      icon: "💾",
      content: (
        <div className="stack-md">
          <p>PostgreSQL normally runs on a filesystem backed by block storage. Reads hit the OS page cache when possible; misses fetch pages from the volume. Writes dirty memory, while WAL and data-page durability require explicit flush ordering. An advertised capacity number says nothing about whether those operations fit the commit SLO.</p>
          <FormulaList items={[
            { label: "Required average IOPS", formula: String.raw`IOPS=\frac{\text{uncached logical operations per second}}{\text{logical operations coalesced per device I/O}}` },
            { label: "Little's Law for queued I/O", formula: String.raw`Concurrency\approx IOPS\times Latency_{seconds}` },
            { label: "Sequential transfer floor", formula: String.raw`T\geq\frac{Bytes}{Effective\ throughput}` },
          ]} />
          <p>For example, 20,000 uncached page operations/s at 1 ms average require about 20 operations in flight. A queue depth far below that cannot sustain the workload even if the volume&apos;s nominal IOPS is high. Tail flush latency, noisy neighbors, replication, and checkpoint bursts still matter; this average calculation is only a sizing floor.</p>
          <p>Keep WAL and database pages on storage with the required flush semantics. An object store cannot safely replace the hot database volume by periodically uploading database files: it does not reproduce live random writes, page-cache behavior, or atomic crash recovery. Object storage is appropriate for archived WAL, snapshots, and backups once their consistency procedure is defined.</p>
          <p>Ordinary ext4 or XFS volumes must not be mounted read-write by two independent hosts. Multi-attach hardware does not make a local filesystem cluster-aware. Use one writer, a clustered filesystem with fencing, or move shared access to a file/object service.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Choose shared files for paths and locks, not magical sharing",
      icon: "📁",
      content: (
        <div className="stack-md">
          <p>NFS or SMB gives many hosts a directory tree and file-descriptor operations. This suits applications that already expect <code>/mnt/jobs/417/input</code>, range writes, rename, or advisory locks. It avoids rewriting those applications around object keys. It does not turn independent writers into a safe application: coordinate file ownership and lock behavior explicitly.</p>
          <p>A directory scan with 100,000 tiny files may spend more time on namespace operations than byte transfer. Cache attribute and pathname behavior varies with mount options, and client caching can affect when another host observes an update. Cross-region mounts add round trips to opens, metadata lookups, locks, and flushes. Measure the whole operation mix rather than quoting sequential read bandwidth.</p>
          <p>Shared file storage is also distinct from <Link prefetch={false} href="/system-design/core-concepts/24-distributed-file-systems-gfs-hdfs" className="content-internal-link">GFS/HDFS</Link>. HDFS is optimized for very large, usually immutable analytical blocks and does not offer general POSIX in-place mutation. NFS preserves a different application contract; neither is automatically the right internet upload store.</p>
          <p>For high-throughput temporary shards, local disks plus explicit result publication can outperform a shared mount. Use shared files when common paths and range mutation are the requirement, not merely because several containers exist.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Object upload ends at publication, not PUT",
      icon: "📦",
      content: (
        <div className="stack-md">
          <p>Keep API instances on the control path. They authenticate the owner, allocate an upload ID and object generation, record expected size/checksum, and issue narrowly scoped short-lived upload grants. Clients send parts directly to storage. This prevents a large payload from consuming application-tier connections and egress twice.</p>
          <FlowList items={[
            { title: "Stage parts.", children: "Split a large payload into stable numbered parts. Parallelize transfers and retry only failed parts; multipart size/count limits are provider-specific." },
            { title: "Complete the manifest.", children: "Storage assembles the named parts. Verify checksums, length, and ownership before treating the upload as an application file." },
            { title: "Process privately.", children: "Scan or transcode the staged generation. Write derived objects under source/processing-version keys so retries do not mix generations." },
            { title: "Commit metadata.", children: "Conditionally switch the active file/version pointer only after required validation. Readers never infer readiness from the existence of bytes." },
            { title: "Collect garbage.", children: "Expire abandoned parts, unreferenced staging objects, and old generations according to retention. The current pointer protects live content." },
          ]} />
          <p>A 5 GiB object using 64 MiB parts needs <code>5 × 16 = 80</code> parts. That arithmetic chooses a retry unit and parallelism envelope, not a universal recommended part size. Large parts reduce request count; small parts reduce repeated bytes after failure. Multipart completion does not itself validate malware, media format, or application-level authorization.</p>
          <p>Object values are generally replaced by generation rather than edited as arbitrary byte ranges. Range GET supports resumable downloads; it does not imply range PUT. Use conditional writes or a transactional metadata pointer when concurrent clients must not overwrite each other. An ETag identifies a representation for that API, but is not a portable content hash across multipart implementations.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Metadata, listing, and delivery remain separate design jobs",
      icon: "🗂️",
      content: (
        <div className="stack-md">
          <p>A bucket key such as <code>tenant/42/files/91/v3</code> can contain slashes without creating a POSIX directory. Listing and rename semantics depend on the service. Do not scan every object to answer <code>owner_id=42</code>; keep ownership, visibility, active version, retention, and processing state in an indexed metadata store. Blob storage holds bytes, not every business relationship.</p>
          <p>The <Link prefetch={false} href="/system-design/technologies/postgresql-for-authoritative-state" className="content-internal-link">PostgreSQL authority</Link> can commit the active generation after storage has acknowledged durable bytes. If metadata commit fails, orphaned bytes need garbage collection. If metadata points at bytes before validation, readers can observe incomplete content. Publication order is the correctness boundary.</p>
          <p>A CDN is a delivery tier in front of cacheable object responses, not another authority. Immutable public generations get long cache lifetimes and new keys on change. Private objects require authorization at delivery and carefully scoped caches; a signed origin URL is not permission to share one tenant&apos;s cached response with another. Expiry enforcement and physical object deletion are separate milestones.</p>
          <p>Lifecycle tiers trade storage charge for retrieval delay and request/retrieval charges. Put actual access frequency, minimum retention, and restore SLO into that decision. Do not invent a provider durability or discount figure as a substitute for stating replication/erasure coding, independent failure domains, versioning, and tested restore objectives.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Select and verify the tier in our designs",
      icon: "✅",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Question", "Block answer", "File answer", "Object answer"]} rows={[
            { Question: "What dominates?", Block: "Random pages and durable flushes", File: "Namespace plus shared file operations", Object: "Large immutable transfers and reads" },
            { Question: "How do writers coordinate?", Block: "One owning host or clustered filesystem", File: "Application locks plus protocol semantics", Object: "Conditional metadata/version transitions" },
            { Question: "What breaks first?", Block: "IOPS, queue depth, flush tail, attached-host loss", File: "Metadata server/network, lock contention, tiny files", Object: "Request rate, listing/index design, multipart waste, egress" },
            { Question: "What must recovery prove?", Block: "Crash-consistent pages/WAL and replacement attach", File: "Namespace and locks recover without lost ownership", Object: "Checksums, independent replicas/fragments, complete manifest, tested restore" },
          ]} />
          <p><Link prefetch={false} href="/system-design/problems/87-blob-storage-s3" className="content-internal-link">Blob Storage (S3)</Link> makes ordered metadata, conditional writes, multipart integrity, and placement part of the product. <Link prefetch={false} href="/system-design/problems/25-dropbox-google-drive" className="content-internal-link">Dropbox / Google Drive</Link> adds chunk deduplication and a file-manifest commit. <Link prefetch={false} href="/system-design/problems/15-video-streaming-platform" className="content-internal-link">Video Streaming</Link> publishes immutable renditions and serves ranges through an edge tier.</p>
          <p>Use the <Link prefetch={false} href="/system-design/playbooks/large-payload-lifecycle" className="content-internal-link">Large Payload Lifecycle</Link> playbook for that publication state machine and <Link prefetch={false} href="/system-design/technologies/object-storage-and-edge" className="content-internal-link">Object Storage and CDN</Link> for delivery responsibilities. Below the abstraction, <Link prefetch={false} href="/system-design/core-concepts/22-raid-and-durability-basics" className="content-internal-link">RAID</Link> addresses selected disk failures, while <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">WAL</Link> makes acknowledged database changes recoverable. Neither replaces off-host, versioned backups.</p>
        </div>
      ),
    },
  ],
};
