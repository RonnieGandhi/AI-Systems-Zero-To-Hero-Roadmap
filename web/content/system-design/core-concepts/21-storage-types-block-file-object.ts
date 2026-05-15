export const title = "Storage Types: Block, File, Object";
export const summary = "| | |";
export const content = `# Storage Types: Block, File, Object

| | |
|---|---|
| **Study time** | 15 min |
| **Interview weight** | Medium — "Where do you store this data?" is a design hygiene question |
| **Prerequisites** | SQL vs NoSQL (06) |
| **Taught in** | Blob Storage (S3), Dropbox, Video Streaming, CDN, KV Store, Search Engine, Chat (media), Instagram (photos) |

## Why Interviewers Ask This

"Just store it in a database" is wrong for photos, videos, logs, and backups. Storage type choice determines cost, latency, and access patterns for the lifetime of the system. A candidate who stores 50 MB video files in Postgres or uses S3 for a transactional database workload reveals inexperience with storage fundamentals. The interviewer wants to hear: data type → access pattern → storage tier.

## The Three Storage Types

### Block Storage

Raw storage volumes attached to a single machine. The OS sees it as a disk.

\`\`\`
VM/Database → [Block Device] /dev/sda
\`\`\`

| Characteristic | Value |
|---|---|
| **Access** | Block-level (random read/write at specific byte offsets) |
| **Granularity** | Sectors (512 bytes to 4 KB) |
| **Performance** | Lowest latency, highest IOPS |
| **Sharing** | Single attachment (one-to-one with instance) |
| **Protocol** | iSCSI, NVMe-oF |
| **Example** | AWS EBS, GCP Persistent Disk, local SSD |
| **Typical latency** | < 1 ms (SSD), 5–10 ms (HDD) |

**Use block storage for**:
- Database primary storage (Postgres, MySQL, MongoDB data directory)
- VM boot disks
- Any write-heavy, low-latency random I/O workload

**Don't use block storage for**:
- Shared access across multiple servers (use file or object)
- Massive scale (> 16 TB per volume on most cloud providers)
- Archival / cold data (expensive per GB)

### File Storage

Network-attached filesystem that multiple servers can mount simultaneously.

\`\`\`
Server 1, Server 2, Server 3 → [File Server] → /mnt/shared/
\`\`\`

| Characteristic | Value |
|---|---|
| **Access** | File-level (path-based: \`/data/images/photo.jpg\`) |
| **Granularity** | Files and directories |
| **Performance** | Moderate (network overhead) |
| **Sharing** | Multi-attach (many-to-many) |
| **Protocol** | NFS, SMB/CIFS |
| **Example** | AWS EFS, Azure Files, NFS servers |
| **Typical latency** | 1–10 ms |

**Use file storage for**:
- Shared code repositories (multiple servers need same codebase)
- Legacy applications expecting a filesystem
- Shared configuration files
- Content management systems with file-based workflows

**Don't use file storage for**:
- High-throughput databases (block is far faster)
- Massive-scale object storage (object is cheaper and simpler)
- Globally distributed access (latency kills; use object + CDN)

### Object Storage

Immutable blobs accessed via HTTP API. Designed for massive scale and durability.

\`\`\`
Application → [HTTP API] → GET /bucket/user_uploads/vacation.jpg
\`\`\`

| Characteristic | Value |
|---|---|
| **Access** | Object-level (HTTP GET/PUT/DELETE on object keys) |
| **Granularity** | Whole objects (no partial update — replace entirely) |
| **Performance** | Slightly higher latency; massive throughput via parallelism |
| **Sharing** | Multi-access via HTTP (global) |
| **Protocol** | S3 API (REST over HTTP) |
| **Example** | AWS S3, GCS, Azure Blob, MinIO |
| **Typical latency** | 10–50 ms first byte; highly parallelizable |

**Use object storage for**:
- User uploads (photos, videos, documents)
- Static website hosting
- Data lake (analytics raw data)
- Backups and archives
- Log storage (with lifecycle policies)
- CDN origin

**Don't use object storage for**:
- Transactional databases (high latency, no in-place updates)
- Frequent small writes (each PUT is a full object replacement)
- POSIX filesystem semantics (no file locking, no append, no directory hierarchy)

## Comparison Table

| Dimension | Block | File | Object |
|---|---|---|---|
| **Best for** | Databases, VMs | Shared app data, legacy | Media, backups, archives |
| **Latency** | < 1 ms | 1–10 ms | 10–50 ms |
| **Throughput** | GB/s (local) | 100s MB/s | Unlimited (parallel PUTs/GETs) |
| **Max size** | 16–64 TB per volume | Unlimited | Unlimited (billions of objects) |
| **Durability** | Replicated (AZ) or RAID | Replicated | 99.999999999% (11 9's) erasure coding |
| **Sharing** | Single instance | Multiple instances (LAN) | Global (HTTP) |
| **Metadata** | Minimal | File attributes (permissions, timestamps) | Rich (custom metadata, tags) |
| **Cost per GB** | High (\$0.08–\$0.10) | Medium (\$0.08–\$0.30) | Low (\$0.02–\$0.02) |
| **Update model** | In-place random write | In-place write | Replace entire object |

## Storage Tiering

Most production systems use all three:

\`\`\`
Application Layer:
├── Postgres → Block Storage (EBS with provisioned IOPS)
├── User Uploads → Object Storage (S3)
├── CDN Origin → Object Storage (S3)
├── Shared Config → File Storage (EFS)
└── Logs → Object Storage (S3, with lifecycle: 30d → Glacier)
\`\`\`

### Lifecycle Policies (Hot → Warm → Cold)

| Tier | Latency | Cost | Use |
|---|---|---|---|
| **Hot** (SSD/Block) | < 1 ms | \$\$\$\$ | Active database |
| **Warm** (Object — Standard) | 10–50 ms | \$\$ | Recent uploads, current analytics |
| **Cool** (Object — Infrequent Access) | 10–50 ms | \$ (lower storage, higher retrieval) | 30-day+ files, backups |
| **Cold** (Archive — Glacier) | Minutes to hours | ¢ (lowest storage, highest retrieval) | Compliance, 1-year+ archives |

## How to Choose in an Interview

\`\`\`
What is the data?
├── Database files (Postgres data, MongoDB WAL) → Block Storage
├── User photos/videos → Object Storage → CDN for serving
├── Shared application files (configs, plugins) → File Storage
├── Logs → Object Storage (streaming append to block → batch upload to object)
├── Backups → Object Storage (Cold tier for old backups)
└── VM boot disk → Block Storage
\`\`\`

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| DB on object storage | 50ms latency for a DB random read kills performance | "Database primary on SSD block storage with provisioned IOPS" |
| User uploads in database | Photos/videos in BLOB columns → massive DB size, slow queries | "Uploads to S3; DB stores only the S3 URL + metadata" |
| Logs on block storage forever | Expensive; fills disk | "Stream logs to local disk → batch upload to S3 (object) → lifecycle to Glacier after 30 days" |
| No lifecycle policy | Cold data stays on expensive storage forever | "30 days in Standard → 90 days in Infrequent Access → Archive after 1 year" |
| Object storage for frequent small writes | Each 4 KB update is a full 4 KB object replacement + metadata update | "Batch small writes; use KV store for frequent small updates" |

## Where This Appears Across the 103 Problems

- **Blob Storage S3** (Problem 15 Batch 2): Object storage architecture — metadata store, erasure coding, multipart upload
- **Dropbox** (Problem 19): Block storage for file chunks + object storage for long-term persistence
- **Video Streaming** (Problem 17): Object storage for video files; CDN for distribution
- **Instagram** (Problem 2 Batch 2): Object storage for photos; CDN for serving
- **Chat** (Problem 7): Object storage for shared media (photos, videos, documents)
- **CDN** (Problem 18): Object storage as origin; CDN edge as distribution layer
- **Search Engine** (Problem 11): Index stored on block storage for low-latency random access
- **Distributed File Systems** (Problem 24): Block storage underneath GFS/HDFS

## 5-Minute Revision Card

- Block: raw disk, < 1ms, single-attach, DB/VMs, most expensive per GB
- File: network filesystem, 1–10ms, multi-attach, shared config/legacy apps
- Object: HTTP API, 10–50ms, global access, media/backups/archives, cheapest per GB
- No partial updates in object storage — replace entire object
- Lifecycle: Hot (SSD) → Warm (Standard) → Cool (Infrequent) → Cold (Archive)
- Interview rule: user uploads → Object + CDN; database → Block; logs → Object with lifecycle`;
