import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Storage Types: Block, File, & Object";
export const summary = "Block storage gives databases low-latency random I/O, file storage shares hierarchical paths across hosts, and object storage scales cheaply for large, mostly immutable blobs via HTTP.";

const tableDataComparison = [
  {
    "dimension": "Block Storage",
    "access": "Sector volumes over FC/iSCSI.",
    "latency": "Lowest of the three (sub-millisecond for local NVMe, typically low single-digit milliseconds for network volumes such as EBS).",
    "scalability": "Fixed-capacity volumes (requires manual volume extension)."
  },
  {
    "dimension": "File Storage",
    "access": "Shared directory paths over NFS/SMB.",
    "latency": "Moderate (network lookup overheads).",
    "scalability": "Self-managed NFS is bounded by the file server, while managed services such as EFS grow elastically."
  },
  {
    "dimension": "Object Storage",
    "access": "REST HTTP API calls (GET/PUT).",
    "latency": "High (HTTP handshake roundtrips).",
    "scalability": "Effectively unlimited capacity scaling."
  }
];

const tableUsage = [
  {
    "system": "PostgreSQL Data Directory",
    "storage": "Block Storage (AWS EBS GP3)",
    "rationale": "High-velocity random transaction updates require raw block sector access and stable, provisioned IOPS throughput."
  },
  {
    "system": "Shared Config / Media Processing Staging",
    "storage": "File Storage (NFS / AWS EFS)",
    "rationale": "Multiple transcode workers mount the same directory tree to read source files and write intermediate chunks, where hierarchical paths matter more than HTTP key semantics."
  },
  {
    "system": "YouTube User Video Uploads",
    "storage": "Object Storage (AWS S3) + multipart upload",
    "rationale": "Clients upload 5 GB files in parallel parts via presigned URLs, and S3 assembles parts server-side. The flat key namespace scales infinitely, and the CDN pulls from object keys."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Block low latency** (exposes raw sectors to one host, which formats them with a local filesystem or lets the database manage them directly, giving the lowest latency and best random I/O)",
    "cost": "**No Multi-Node Writes** (a standard volume is meant for one host at a time, so concurrent writers corrupt it unless a cluster-aware filesystem is used (EBS Multi-Attach exists for specific volume types but needs that coordination))"
  },
  {
    "benefit": "**Object infinite scale** (flat directory structure maps keys to values, scaling to exabytes without capacity planning per volume)",
    "cost": "**No Random Modifies** (objects are replaced whole, so editing a single byte means uploading the entire object again)"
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
          <p className="text-sm mb-3">Picking storage isn't just "S3 or database", because block, file, and object stores solve different problems. We match the abstraction to access pattern: random I/O, shared filesystem, or immutable blobs.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Comparing Block (raw disk partitions), File (hierarchical shared folders), and Object (flat metadata buckets) storage architectures.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Matching workload I/O profiles (low-latency writes vs massive immutable files) to the optimal storage engine to balance performance, cost, and scale.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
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
          <p className="text-sm text-muted mb-2">Pick storage by <strong>access pattern</strong>, not brand names. Random small writes go to block, a shared folder tree across pods goes to NFS or EFS, and large immutable blobs at web scale go to object storage. The <Link prefetch={false} href="/system-design/problems/87-blob-storage-s3" className="content-internal-link">Blob Storage (S3)</Link> problem is the object-store HLD, while <Link prefetch={false} href="/system-design/core-concepts/24-distributed-file-systems-gfs-hdfs" className="content-internal-link">Distributed File Systems (GFS/HDFS)</Link> covers cluster file systems for analytics.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">💾 Raw Block Sectors</p>
              <p className="text-xs mt-1">Like a blank slate disk volume. Operating systems format Block drives with native filesystems (ext4) to host databases.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📂 Hierarchical Files</p>
              <p className="text-xs mt-1">Organized in nested folders. Shared File systems (NFS) enable multiple hosts to read/write shared configuration files.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🪣 Flat HTTP Objects</p>
              <p className="text-xs mt-1">No nested folders. Objects represent key-value states accessed via HTTP APIs. Ideal for holding static media assets.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">For most web apps, object storage (S3) handles media and backups, while block storage backs databases. File storage (NFS or EFS) appears when legacy apps need a shared POSIX filesystem. Don't put a database on object storage.</p>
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
          <p className="text-sm mb-2">Storage tier choice follows access pattern, using block for databases, file for shared POSIX, and object for blobs. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Sizing databases, designing media ingress systems, configuring shared application assets, or calculating monthly hosting budgets.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Database CPU/disk stalls due to network storage latency spikes, high cloud costs from misallocated block volumes, and file corruptions.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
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
          <p className="text-sm">Walk data placement as interview steps. <strong>Step 1 (hot structured):</strong> block storage (EBS) attached to DB servers for low-latency random I/O. <strong>Step 2 (shared files):</strong> NFS or EFS when multiple nodes need POSIX paths. <strong>Step 3 (blobs):</strong> an object store (S3) for images, video, and backups over HTTP GET and PUT, with 11-nines durability. <strong>Step 4 (lifecycle):</strong> tier cold data to Glacier, and state the retrieval-latency trade-off.</p>
          <AsciiDiagram diagram={diagram1} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say S3 plus presigned multipart upload for large files, not "store video in PostgreSQL BLOB columns." That redirect shows storage maturity.</p>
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
          <p className="text-sm mb-2">Block, file, and object storage differ on interface, consistency, and cost, so we compare:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Storage type comparison</strong> across access model, latency, and scale limits:</li>
          </ul>
          <ContentTable headers={["Storage Dimension", "Access Interface", "Access Latency Bounds", "Capacity Scalability"]} rows={tableDataComparison} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>File and NFS tier in practice</strong>: NFS, or cloud EFS and Azure Files, suits legacy apps expecting <code>/mnt/shared/config</code>, ML training sets read by many GPU nodes, and video transcode pipelines where workers need hierarchical paths. The trade-offs are metadata latency (every <code>open()</code> is a network round-trip), weak cross-region performance, and file-lock semantics that differ from local ext4. Prefer object storage for internet-scale uploads, and NFS when POSIX directory semantics are required.</li>
            <li><strong>Multipart object upload</strong>: for files larger than 100 MB, clients split into parts (e.g., 8 MB each), upload in parallel via presigned URLs, then call <code>CompleteMultipartUpload</code>. Failed parts retry individually without restarting the whole file. Mention this in any large-blob interview such as <Link prefetch={false} href="/system-design/problems/15-video-streaming-platform" className="content-internal-link">Video Streaming</Link>, <Link prefetch={false} href="/system-design/problems/25-dropbox-google-drive" className="content-internal-link">Dropbox / Google Drive</Link>, and <Link prefetch={false} href="/system-design/problems/87-blob-storage-s3" className="content-internal-link">Blob Storage (S3)</Link>.</li>
          </ul>
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Durability and scale trade against latency and semantic richness, so we articulate both:</p>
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
          <p className="text-sm mb-2">The wrong tier for the workload, and small-file overhead in object stores, are the usual pitfalls, so we name them:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">Dual-mount block corruption</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Mounting one ordinary block volume on two active instances for concurrent writes. Most local filesystems assume exclusive ownership, so dual writers corrupt metadata and destroy the partition.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Do not share raw block volumes across writers. Use a shared file system (NFS, EFS) with coordinated locking, or route through object storage APIs.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">Object store metadata gaps</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Object stores have a flat key namespace with no SQL or directory queries. Scanning billions of objects to find &quot;uploaded_by = user_123&quot; is slow and expensive.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Keep a secondary index in a database (PostgreSQL, DynamoDB) mapping business keys to object URLs, and treat the bucket as blob storage only.</p>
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
          <p className="text-sm mb-2">Video, backups, and user uploads map to object storage, while databases map to block:</p>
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
          <p className="text-sm mb-2">Pick object storage when payloads are large blobs with HTTP access, and block when random I/O matters:</p>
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
          <p className="text-sm">Storage tiers connect to physical redundancy, cluster file systems, and edge delivery. The disk-level redundancy that sits beneath a block volume is covered in <Link prefetch={false} href="/system-design/core-concepts/22-raid-and-durability-basics" className="content-internal-link">RAID and Durability Basics</Link>. Cluster-scale file storage for analytics workloads is the subject of <Link prefetch={false} href="/system-design/core-concepts/24-distributed-file-systems-gfs-hdfs" className="content-internal-link">Distributed File Systems (GFS/HDFS)</Link>. Object storage frequently acts as the origin behind the edge caches in <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN and Edge Delivery</Link>. For full builds, the <Link prefetch={false} href="/system-design/problems/87-blob-storage-s3" className="content-internal-link">Blob Storage (S3)</Link> problem covers multipart upload, lifecycle tiers, and presigned URLs, and the <Link prefetch={false} href="/system-design/problems/25-dropbox-google-drive" className="content-internal-link">Dropbox / Google Drive</Link> problem covers chunking and delta sync atop object and block layers.</p>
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
          <p className="text-sm font-semibold mb-2">Solution: tiered lifecycle transitions</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li><strong>Active Tier (0 to 30 days)</strong>: Store new logs inside standard S3 buckets for instant sub-second retrieval.</li>
            <li><strong>Infrequent Access Tier (30 to 90 days)</strong>: Automatically transition logs to <strong>S3 Standard-IA</strong> (Infrequent Access), which has a lower per-GB price than Standard (roughly 40 to 50 percent lower at typical list prices) but adds per-GB retrieval fees.</li>
            <li><strong>Glacier Archive Tier (90 to 365 days)</strong>: Transition logs to <strong>S3 Glacier Flexible Retrieval</strong> for long-term backups (storage is far cheaper, often over 80 percent below Standard at list prices, and standard retrieval takes hours, with faster paid tiers measured in minutes).</li>
            <li><strong>Permanent Deletion (365+ days)</strong>: Configure strict deletion policies to purge expired log files, keeping storage footprint bounded.</li>
          </ol>
        </div>
      )
    }
  ]
};
