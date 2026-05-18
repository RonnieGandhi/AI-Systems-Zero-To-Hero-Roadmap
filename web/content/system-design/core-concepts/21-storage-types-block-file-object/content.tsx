import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3, diagram4, diagram5 } from "./ascii";

export const title = "Storage Types: Block, File, Object";
export const summary = "'Just store it in a database' is wrong for photos, videos, logs, and backups. Storage type choice determines cost, latency, and access patterns for the lifet...";

const tableData_0 = [
  {
    "characteristic": "**Access**",
    "value": "Block-level (random read/write at specific byte offsets)"
  },
  {
    "characteristic": "**Granularity**",
    "value": "Sectors (512 bytes to 4 KB)"
  },
  {
    "characteristic": "**Performance**",
    "value": "Lowest latency, highest IOPS"
  },
  {
    "characteristic": "**Sharing**",
    "value": "Single attachment (one-to-one with instance)"
  },
  {
    "characteristic": "**Protocol**",
    "value": "iSCSI, NVMe-oF"
  },
  {
    "characteristic": "**Example**",
    "value": "AWS EBS, GCP Persistent Disk, local SSD"
  },
  {
    "characteristic": "**Typical latency**",
    "value": "< 1 ms (SSD), 5–10 ms (HDD)"
  }
];

const tableData_1 = [
  {
    "characteristic": "**Access**",
    "value": "File-level (path-based: \\`/data/images/photo.jpg\\`)"
  },
  {
    "characteristic": "**Granularity**",
    "value": "Files and directories"
  },
  {
    "characteristic": "**Performance**",
    "value": "Moderate (network overhead)"
  },
  {
    "characteristic": "**Sharing**",
    "value": "Multi-attach (many-to-many)"
  },
  {
    "characteristic": "**Protocol**",
    "value": "NFS, SMB/CIFS"
  },
  {
    "characteristic": "**Example**",
    "value": "AWS EFS, Azure Files, NFS servers"
  },
  {
    "characteristic": "**Typical latency**",
    "value": "1–10 ms"
  }
];

const tableData_2 = [
  {
    "characteristic": "**Access**",
    "value": "Object-level (HTTP GET/PUT/DELETE on object keys)"
  },
  {
    "characteristic": "**Granularity**",
    "value": "Whole objects (no partial update — replace entirely)"
  },
  {
    "characteristic": "**Performance**",
    "value": "Slightly higher latency; massive throughput via parallelism"
  },
  {
    "characteristic": "**Sharing**",
    "value": "Multi-access via HTTP (global)"
  },
  {
    "characteristic": "**Protocol**",
    "value": "S3 API (REST over HTTP)"
  },
  {
    "characteristic": "**Example**",
    "value": "AWS S3, GCS, Azure Blob, MinIO"
  },
  {
    "characteristic": "**Typical latency**",
    "value": "10–50 ms first byte; highly parallelizable"
  }
];

const tableData_3 = [
  {
    "dimension": "**Best for**",
    "block": "Databases, VMs",
    "file": "Shared app data, legacy",
    "object": "Media, backups, archives"
  },
  {
    "dimension": "**Latency**",
    "block": "< 1 ms",
    "file": "1–10 ms",
    "object": "10–50 ms"
  },
  {
    "dimension": "**Throughput**",
    "block": "GB/s (local)",
    "file": "100s MB/s",
    "object": "Unlimited (parallel PUTs/GETs)"
  },
  {
    "dimension": "**Max size**",
    "block": "16–64 TB per volume",
    "file": "Unlimited",
    "object": "Unlimited (billions of objects)"
  },
  {
    "dimension": "**Durability**",
    "block": "Replicated (AZ) or RAID",
    "file": "Replicated",
    "object": "99.999999999% (11 9's) erasure coding"
  },
  {
    "dimension": "**Sharing**",
    "block": "Single instance",
    "file": "Multiple instances (LAN)",
    "object": "Global (HTTP)"
  },
  {
    "dimension": "**Metadata**",
    "block": "Minimal",
    "file": "File attributes (permissions, timestamps)",
    "object": "Rich (custom metadata, tags)"
  },
  {
    "dimension": "**Cost per GB**",
    "block": "High (\\$0.08–\\$0.10)",
    "file": "Medium (\\$0.08–\\$0.30)",
    "object": "Low (\\$0.02–\\$0.02)"
  },
  {
    "dimension": "**Update model**",
    "block": "In-place random write",
    "file": "In-place write",
    "object": "Replace entire object"
  }
];

const tableData_4 = [
  {
    "tier": "**Hot** (SSD/Block)",
    "latency": "< 1 ms",
    "cost": "\\$\\$\\$\\$",
    "use": "Active database"
  },
  {
    "tier": "**Warm** (Object — Standard)",
    "latency": "10–50 ms",
    "cost": "\\$\\$",
    "use": "Recent uploads, current analytics"
  },
  {
    "tier": "**Cool** (Object — Infrequent Access)",
    "latency": "10–50 ms",
    "cost": "\\$ (lower storage, higher retrieval)",
    "use": "30-day+ files, backups"
  },
  {
    "tier": "**Cold** (Archive — Glacier)",
    "latency": "Minutes to hours",
    "cost": "¢ (lowest storage, highest retrieval)",
    "use": "Compliance, 1-year+ archives"
  }
];

const tableData_5 = [
  {
    "trap": "DB on object storage",
    "why_it_kills_you": "50ms latency for a DB random read kills performance",
    "how_to_avoid": "\"Database primary on SSD block storage with provisioned IOPS\""
  },
  {
    "trap": "User uploads in database",
    "why_it_kills_you": "Photos/videos in BLOB columns → massive DB size, slow queries",
    "how_to_avoid": "\"Uploads to S3; DB stores only the S3 URL + metadata\""
  },
  {
    "trap": "Logs on block storage forever",
    "why_it_kills_you": "Expensive; fills disk",
    "how_to_avoid": "\"Stream logs to local disk → batch upload to S3 (object) → lifecycle to Glacier after 30 days\""
  },
  {
    "trap": "No lifecycle policy",
    "why_it_kills_you": "Cold data stays on expensive storage forever",
    "how_to_avoid": "\"30 days in Standard → 90 days in Infrequent Access → Archive after 1 year\""
  },
  {
    "trap": "Object storage for frequent small writes",
    "why_it_kills_you": "Each 4 KB update is a full 4 KB object replacement + metadata update",
    "how_to_avoid": "\"Batch small writes; use KV store for frequent small updates\""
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
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>"Just store it in a database" is wrong for photos, videos, logs, and backups. Storage type choice determines cost, latency, and access patterns for the lifetime of the system. A candidate who stores 50 MB video files in Postgres or uses S3 for a transactional database workload reveals inexperience with storage fundamentals. The architectural evaluation requires: data type {"\u2192"} access pattern {"\u2192"} storage tier.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <h3>Block Storage</h3>
          <p>Raw storage volumes attached to a single machine. The OS sees it as a disk.</p>
          <AsciiDiagram diagram={diagram1} />
          <ContentTable headers={["Characteristic","Value"]} rows={tableData_0} />
          <p><strong>Use block storage for</strong>:</p>
          <ul>
  <li>Database primary storage (Postgres, MySQL, MongoDB data directory)</li>
  <li>VM boot disks</li>
  <li>Any write-heavy, low-latency random I/O workload</li>
</ul>
          <p><strong>Don't use block storage for</strong>:</p>
          <ul>
  <li>Shared access across multiple servers (use file or object)</li>
  <li>Massive scale (&gt; 16 TB per volume on most cloud providers)</li>
  <li>Archival / cold data (expensive per GB)</li>
</ul>
          <h3>File Storage</h3>
          <p>Network-attached filesystem that multiple servers can mount simultaneously.</p>
          <AsciiDiagram diagram={diagram2} />
          <ContentTable headers={["Characteristic","Value"]} rows={tableData_1} />
          <p><strong>Use file storage for</strong>:</p>
          <ul>
  <li>Shared code repositories (multiple servers need same codebase)</li>
  <li>Legacy applications expecting a filesystem</li>
  <li>Shared configuration files</li>
  <li>Content management systems with file-based workflows</li>
</ul>
          <p><strong>Don't use file storage for</strong>:</p>
          <ul>
  <li>High-throughput databases (block is far faster)</li>
  <li>Massive-scale object storage (object is cheaper and simpler)</li>
  <li>Globally distributed access (latency kills; use object + CDN)</li>
</ul>
          <h3>Object Storage</h3>
          <p>Immutable blobs accessed via HTTP API. Designed for massive scale and durability.</p>
          <AsciiDiagram diagram={diagram3} />
          <ContentTable headers={["Characteristic","Value"]} rows={tableData_2} />
          <p><strong>Use object storage for</strong>:</p>
          <ul>
  <li>User uploads (photos, videos, documents)</li>
  <li>Static website hosting</li>
  <li>Data lake (analytics raw data)</li>
  <li>Backups and archives</li>
  <li>Log storage (with lifecycle policies)</li>
  <li>CDN origin</li>
</ul>
          <p><strong>Don't use object storage for</strong>:</p>
          <ul>
  <li>Transactional databases (high latency, no in-place updates)</li>
  <li>Frequent small writes (each PUT is a full object replacement)</li>
  <li>POSIX filesystem semantics (no file locking, no append, no directory hierarchy)</li>
</ul>
          <h3>Comparison Table</h3>
          <ContentTable headers={["Dimension","Block","File","Object"]} rows={tableData_3} />
          <h3>Storage Tiering</h3>
          <p>Most production systems use all three:</p>
          <AsciiDiagram diagram={diagram4} />
          <h3>Lifecycle Policies (Hot {"\u2192"} Warm {"\u2192"} Cold)</h3>
          <ContentTable headers={["Tier","Latency","Cost","Use"]} rows={tableData_4} />
          <h3>How to Choose in production environments</h3>
          <AsciiDiagram diagram={diagram5} />
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_5} />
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
  <li><strong>Blob Storage S3</strong> (Problem 15 Batch 2): Object storage architecture — metadata store, erasure coding, multipart upload</li>
  <li><strong>Dropbox</strong> (Problem 19): Block storage for file chunks + object storage for long-term persistence</li>
  <li><strong>Video Streaming</strong> (Problem 17): Object storage for video files; CDN for distribution</li>
  <li><strong>Instagram</strong> (Problem 2 Batch 2): Object storage for photos; CDN for serving</li>
  <li><strong>Chat</strong> (Problem 7): Object storage for shared media (photos, videos, documents)</li>
  <li><strong>CDN</strong> (Problem 18): Object storage as origin; CDN edge as distribution layer</li>
  <li><strong>Search Engine</strong> (Problem 11): Index stored on block storage for low-latency random access</li>
  <li><strong>Distributed File Systems</strong> (Problem 24): Block storage underneath GFS/HDFS</li>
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
  <li>Block: raw disk, &lt; 1ms, single-attach, DB/VMs, most expensive per GB</li>
  <li>File: network filesystem, 1–10ms, multi-attach, shared config/legacy apps</li>
  <li>Object: HTTP API, 10–50ms, global access, media/backups/archives, cheapest per GB</li>
  <li>No partial updates in object storage — replace entire object</li>
  <li>Lifecycle: Hot (SSD) {"\u2192"} Warm (Standard) {"\u2192"} Cool (Infrequent) {"\u2192"} Cold (Archive)</li>
  <li>Architectural rule: user uploads {"\u2192"} Object + CDN; database {"\u2192"} Block; logs {"\u2192"} Object with lifecycle</li>
</ul>
        </div>
      ),
    },
  ],
};
