export const title = "Distributed File Systems: GFS and HDFS";
export const summary = "| | |";
export const content = `# Distributed File Systems: GFS and HDFS

| | |
|---|---|
| **Study time** | 20 min |
| **Interview weight** | Medium — appears in storage, analytics, and deep-dive architecture rounds |
| **Prerequisites** | Storage Types (21), RAID (22), Replication & Failover (08) |
| **Taught in** | Distributed File Systems, Blob Storage, Dropbox, Analytics Pipeline, Search Engine |

## Why Interviewers Ask This

GFS/HDFS are the most-cited distributed systems in academic literature. Interviewers use them to test: (1) Can you separate metadata from data? (2) Do you understand why large blocks work better than small? (3) Can you handle failure as a normal condition? A candidate who understands GFS architecture can reason about any large-scale storage system — S3, HDFS, Bigtable, Cassandra — because they share the same principles.

## The Architecture

\`\`\`
Client
  │  ┌───────────────┐
  ├──►  NameNode/Master   ← metadata: filename → block locations
  │    (single active)      in-memory for speed; backed by edit log + fsimage
  │
  │  ┌─────────────────────────────────────┐
  └──► DataNode 1    DataNode 2    DataNode 3   ...
       [Block A, C]   [Block B, A]   [Block C, B]
       
       (each block: typically 64–128 MB, replicated 3×)
\`\`\`

### NameNode / Master (Metadata Server)

- Stores: directory tree, filename → block mapping, block → DataNode mapping
- All metadata in memory for speed (operations require no disk I/O for metadata lookup)
- Persisted via: edit log (journal of changes) + fsimage (periodic snapshot)
- Single point of failure (classic GFS/HDFS1): failover to Standby via shared edit log or JournalNodes (HDFS HA)
- Does NOT store data — clients read/write data directly to DataNodes

### DataNodes / ChunkServers (Storage)

- Store data blocks on local disks
- Report to NameNode: "I have blocks A, B, C" via heartbeat
- Replicate blocks to other DataNodes (pipeline replication)
- Block reports + heartbeat = NameNode knows which blocks exist where
- No metadata about files — just raw block storage

### Client

1. Asks NameNode: "Where is block X of file Y?"
2. NameNode replies: DataNode 1, 2, 3 (ordered by proximity)
3. Client reads/writes directly to DataNodes (no NameNode in data path)
4. Client caches block locations (reduces NameNode load)

## Design Principles

### 1. Large Block Sizes (64 MB – 128 MB)

Why large blocks? GFS/HDFS are designed for large files (GB to TB), not millions of small files.

| Large Blocks (128 MB) | Small Blocks (4 KB) |
|---|---|
| Fewer metadata entries in NameNode memory | Massive metadata explosion (10M files × 4KB blocks = 40M entries) |
| Fewer network round trips per file | More round trips → higher latency |
| Higher sequential throughput | More random I/O |
| Wastes space for tiny files (a 1 KB file occupies 128 MB) | No space waste |

**Trade-off**: Excellent for analytics (large sequential reads). Terrible for many small files.

### 2. Write-Once, Read-Many (Append-Optimized)

GFS/HDFS optimize for:
- Large sequential appends
- Batch reads of entire files
- Few random writes (no in-place modification)

**Why**: Analytics workloads (MapReduce) read entire files sequentially. You don't update byte 537 of a terabyte log file.

### 3. Replication by Default (Typically 3×)

Replication (not RAID, not erasure coding originally):
- Simple to implement
- 3 copies = 200% storage overhead
- Provides both durability and read bandwidth (can read from any replica)

**Modern HDFS**: Supports erasure coding (Reed-Solomon) for cold data — same durability as 3× replication with ~50% overhead.

### 4. Move Computation to Data

In MapReduce/Hadoop:
- Don't stream terabytes of data to the compute node
- Place compute tasks on the DataNode that already has the data
- This is "data locality" — reduces network I/O, increases throughput

### 5. Failure Is Normal

Thousands of commodity machines → failures are continuous, not exceptional:
- DataNode failure → re-replicate under-replicated blocks
- NameNode failure → failover to standby
- Disk failure → block loss detected via heartbeat timeout
- Network partition → some DataNodes unreachable; NameNode schedules re-replication

## Write Path (Pipeline Replication)

\`\`\`
1. Client → NameNode: "Create file /data/events.log"
2. NameNode → Client: "Write block 0 to DataNode 1 (pipeline: DN1 → DN2 → DN3)"
3. Client → DN1: Chunk of data
4. DN1 → DN2: Forward chunk
5. DN2 → DN3: Forward chunk
6. DN3 → DN2 → DN1 → Client: ACK chain
7. Client → NameNode: "Block 0 complete"
8. NameNode updates metadata
\`\`\`

Pipeline replication reduces client bandwidth: client sends once; DataNodes forward among themselves.

## Read Path

\`\`\`
1. Client → NameNode: "Read /data/events.log, block 0"
2. NameNode → Client: "Block 0 replicas: DN3 (closest), DN1 (further), DN2 (furthest)"
3. Client → DN3: Read block 0
4. If DN3 fails → Client → DN1: Read block 0 (transparent failover)
\`\`\`

## Small File Problem

GFS/HDFS are terrible for billions of small files:

**Problem**: Each file (regardless of size) needs a metadata entry in NameNode memory. 100 million 1 KB files:
- Data on disk: ~100 GB (tiny)
- Metadata in NameNode memory: ~100M × 150 bytes ≈ 15 GB (massive — exceeds practical NameNode heap)

**Solutions**:
- **HAR (Hadoop Archive)**: Pack small files into a larger archive file
- **SequenceFile**: Append small files into a single large file with index
- **Use object storage (S3)** for small files instead of HDFS
- **CombineFileInputFormat** in MapReduce to process multiple small files as one split

## GFS/HDFS vs Modern Alternatives

| Property | GFS/HDFS | Object Storage (S3) | Modern Parallel FS (Lustre, GPFS) |
|---|---|---|---|
| **Access** | HDFS API, file:// mount (FUSE) | HTTP/S3 API | POSIX mount |
| **Block size** | Large (64–128 MB) | Variable (object size) | Medium (1–16 MB) |
| **Metadata** | Single NameNode (HA) | Fully distributed metadata | Distributed metadata |
| **Write model** | Append, write-once | Replace entire object | Full POSIX write |
| **Small files** | Poor | Good | Good |
| **Latency** | Moderate (coordination overhead) | Moderate (HTTP overhead) | Low (POSIX) |
| **Best for** | Analytics, Hadoop ecosystem | General cloud storage, web serving | HPC, scientific computing |

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| Ignoring small-file metadata explosion | 100M tiny files → NameNode OOM | "We batch small files into larger archives, or use object storage for small files" |
| Using HDFS for random read/write workloads | HDFS optimizes for sequential access, not random | "For transactional random access, use a database. HDFS is batch/analytics." |
| No failover plan for NameNode | Single NameNode = SPOF | "HDFS HA with standby NameNode + JournalNode quorum; failover in < 2 minutes" |
| No block placement strategy | Replicas on same rack → rack failure = data loss | "Rack-aware placement: replica 1 on local rack, replica 2 on different rack, replica 3 on another rack" |
| Forgetting storage overhead | 3× replication on 1 PB = 3 PB actual storage | "3 PB raw for 1 PB usable. Erasure coding reduces overhead for cold data." |

## Where This Appears Across the 103 Problems

- **Distributed File Systems** (Problem 24 Batch 2): Core GFS/HDFS architecture
- **Blob Storage S3** (Problem 15 Batch 2): S3 is the spiritual successor — similar architecture without the single-NameNode limitation
- **Dropbox** (Problem 19): The Delta sync + block storage design borrows from GFS principles
- **Analytics Pipeline** (Problem 9 Batch 2): HDFS as the data lake storage
- **Search Engine** (Problem 11): Distributed index storage can follow GFS-like block replication

## 5-Minute Revision Card

- Architecture: NameNode (metadata, in-memory) + DataNodes (data blocks, 64–128 MB)
- Client reads/writes directly to DataNodes; NameNode only for block location lookup
- Large blocks: fewer metadata entries, higher sequential throughput, poor for small files
- Pipeline replication: Client → DN1 → DN2 → DN3; minimizes client bandwidth
- Write-once, append-optimized; random in-place updates not supported
- Rack-aware placement: replicas across racks for fault tolerance
- Small file problem: metadata overload in NameNode memory
- Move computation to data: run MapReduce on nodes that hold the data`;
