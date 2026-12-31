GFS and HDFS store files too large for one machine by cutting them into big blocks and spreading copies across many. One server knows where everything is, and the file bytes never pass through it.

> **The answer in 30 seconds.** A metadata server (GFS master, HDFS NameNode) maps files to blocks. Worker machines hold the blocks. A client asks the metadata server where to go, then reads and writes the workers directly. Blocks are large, usually 128 MB in HDFS, and copied three times across racks. It is built for huge files read sequentially. Millions of small files and in-place updates are what it does badly.

## Why it matters

The pattern of **separating metadata from data** shows up in object stores, databases and message brokers. GFS and HDFS are the clearest example of it, so interviewers use them to ask how you would store petabytes, survive constant hardware failure and avoid one machine becoming the bottleneck.

On a cluster of thousands of drives, something is always broken. These systems treat failure as routine: detect it, copy the data again, carry on.

You may never run HDFS. Many teams keep analytics files in [object storage](/system-design/core-concepts/21-storage-types-block-file-object) instead. The mechanisms still apply.

## How it works

| Part | GFS name | HDFS name | Owns | Does not do |
|---|---|---|---|---|
| Metadata server | Master | NameNode | Directory tree, file to block mapping, block locations, placement, repair, write coordination | Carry file contents |
| Storage worker | Chunkserver | DataNode | Block bytes on local disks, checksums, heartbeats, block reports | Decide what the namespace is |
| Client library | Client | Client | Asks for locations, talks to workers, verifies data, runs the write protocol, retries | Assume a file lives on one machine |

```board
title: Metadata on one path, bytes on another
client [0,0] white: Client library | asks where, then streams
nn [1.5,0] green: NameNode | namespace and block map | held in memory
standby [3,0] blue: Standby NameNode | replays the edit log
jn [3,1] purple: JournalNodes | majority stores edits
d1 [0,1] yellow: DataNode A, rack 1 | first replica
d2 [1,2] yellow: DataNode B, rack 2 | second replica
d3 [2,2] yellow: DataNode C, rack 2 | third replica

client -> nn: where?
client -> d1: packets
d1 -> d2
d2 -> d3
nn -> jn: edits
standby -> jn: tail
d1 ..> nn: heartbeat
```

### Why blocks are so large

GFS used 64 MB chunks. HDFS commonly defaults to 128 MB.

```
1 TB file in 4 KB blocks    ≈ 250 million blocks to track
1 TB file in 128 MB blocks  ≈ 7,800 blocks
```

Fewer blocks mean less metadata, fewer lookups and fewer connections, and long sequential transfers. A 1 MB file does not waste 127 MB: a block takes only as much disk as its data.

### Reading a file

1. The client asks the NameNode for the block locations of a file or a range.
2. The NameNode replies with block ids and the DataNodes holding each, nearest first.
3. The client reads from a DataNode directly, checking checksums.
4. If a replica is dead or corrupt, it tries another and reports the bad one.

Locations are cached, so one short metadata call can serve gigabytes of reading. Total read throughput grows with the number of workers, not with the size of the NameNode.

### Writing a file

The client creates the file, then for each block the NameNode picks DataNodes and the client builds a **pipeline**.

```text
client --packets--> DN-A --forward--> DN-B --forward--> DN-C
client <----ack---- DN-A <----ack---- DN-B <----ack---- DN-C
```

1. **Create.** The NameNode checks permissions and the name, then chooses DataNodes for the first block.
2. **Stream.** The client sends small packets to the first node, which forwards to the second, which forwards to the third.
3. **Acknowledge.** Acks travel back up the chain. A packet is done when every node in the pipeline has it.
4. **Close.** After the last block, the NameNode records the file as complete.

Forwarding uses each node's outbound link, so the client sends the data once instead of three times. The total bytes stored are the same.

If DN-B dies mid-block, the client rebuilds the pipeline from the survivors under a new **generation stamp**, adds a replacement if needed and continues. A replica with the old stamp is stale and gets deleted. An acknowledgement means this pipeline succeeded, not that no future failure can hurt.

Three replicas is a configurable default, not a law.

### Who orders the writes

GFS allowed concurrent mutation of a chunk. The master granted a **lease** to one replica, the primary, which chose the order and made the others follow. Its **record append** let many writers add to one file with at-least-once behaviour, so retries could leave duplicates or padding that applications had to skip.

HDFS is stricter: **one writer per file** at a time, held by a lease, with append but no random overwrite. There is no POSIX-style concurrent editing. That limit is what keeps replication and recovery simple.

### Placement

Three copies on one rack survive a dead disk, but not the loss of the rack's power or switch. HDFS by default places:

| Replica | Where | Why |
|---|---|---|
| 1 | The writer's node, or a nearby one | Cheap local write |
| 2 | A different rack | Survives losing the first rack |
| 3 | Another node on that second rack | Only one hop across racks |

You get rack failure tolerance while the data crosses between racks once. Operators can define other policies.

### Failure detection and repair

DataNodes send frequent **heartbeats** and periodic **block reports** listing what they hold. The NameNode compares reports with what should exist and finds missing, extra, corrupt or under-replicated blocks, then orders copies from surviving replicas.

It should not overreact. A node that pauses briefly must not trigger terabytes of copying, so HDFS waits about ten minutes by default before declaring one dead. A block down to its last copy is repaired before one that still has two, and a planned decommission is handled more gently than a sudden loss.

```
raw capacity ≈ data × replication factor + working space
repair speed ≥ bytes to restore ÷ target time

1 PB of data, 3 copies            = 3 PB raw, before working space
restore 20 TiB within one hour    = 20,480 GiB / 3,600 s ≈ 5.7 GiB/s
```

That 5.7 GiB/s must come from surviving disks and network while users are reading and writing. Safety comes from rack placement **and** fast repair, not from the number three.

Newer HDFS versions also offer [erasure coding](/system-design/core-concepts/22-raid-and-durability-basics) for cold, unchanging data. A 6+3 layout stores 1.5 times the data instead of 3 times, but rebuilding costs more I/O and small or random reads get harder. Classic GFS used replication.

## Choosing and trade-offs

| Your workload | Fit | Choose differently when |
|---|---|---|
| Files of gigabytes, scanned end to end | Good. Metadata cost is spread over big transfers | You need tiny low-latency lookups |
| Write once, append, read many times | Good. Sealed blocks are easy to copy and recompute from | You need concurrent range updates, or POSIX rename and lock behaviour |
| Cheap machines that fail often | Good. Checksums and re-replication are normal operation | One server is enough, so a distributed system is pure cost |
| Billions of small mutable records | Poor. Metadata and lookups dominate | Use a database or key-value store |

**HBase** shows the layering. It keeps its write-ahead log and immutable sorted files on HDFS and provides record access on top, owning regions, in-memory tables, compaction and routing itself. Spark and MapReduce split large files into tasks and try to run them near the data, which saves network but is not needed for correct results.

| | HDFS | Object storage |
|---|---|---|
| Operated by | You, usually | The provider |
| Compute and storage | Often together | Separate, scaled independently |
| Watch out for | NameNode limits and operations | Request rates, listing, rename cost, keeping a table catalogue |

My advice: on a public cloud, start with object storage and columnar files such as Parquet. Choose HDFS when you run your own hardware or need its append and locality behaviour.

The [log aggregation](/system-design/problems/41-log-aggregation-search) design appends large sequential segments and compacts them into analytical files that workers scan. Search indexes and hot query state are separate systems, since a file store does not search. The [analytics pipeline](/system-design/problems/38-user-analytics-pipeline) keeps durable analytical files beside [stream processing](/system-design/core-concepts/20-stream-processing-basics), whose checkpoints can live on such storage while the processor still owns its offsets and state. The [blob storage](/system-design/problems/87-blob-storage-s3) design applies the same metadata and data split to objects.

> For the managed alternative see [object storage and CDN](/system-design/technologies/object-storage-and-edge), and for the query engines above the files see [partitioned and analytical stores](/system-design/technologies/partitioned-and-analytical-stores).

## Failure modes

### The NameNode's memory

The whole namespace lives in the NameNode's memory. Every file, directory and block is an object, often estimated at about 150 bytes each.

```
100 million files of 1 MB = 200 million objects (file + block)
                          ≈ 30 GB of heap

the same 100 TB in 1 GB files = 100,000 files + 800,000 blocks
                              ≈ 135 MB of heap
```

Small files also slow restarts, block reports and garbage collection. This is the **small files problem**. Pack records into larger Parquet files, SequenceFiles or archives when the access pattern allows. Your application then has to find a record inside a file, so it is not a free fix.

### The NameNode's availability

With a single NameNode, a failure makes the whole file system unusable even though every byte is safe on DataNodes.

**High availability** runs an active and a standby. The active writes each namespace change to an edit log held by a quorum of **JournalNodes** (or other shared storage), and the standby replays it. Failover controllers promote one, and **fencing** stops a cut-off old active from continuing to write. Without fencing you can get two NameNodes changing the namespace, which is the [leader election](/system-design/core-concepts/08-replication-failover-and-leader-election) problem again.

Do not confuse this with checkpointing. The **fsimage** is a snapshot of the namespace and the edit log records changes since. A secondary NameNode merges them to keep restarts fast. Despite its name, it is not a standby that can take over.

### Scaling the namespace

**Federation** runs several NameNodes, each owning a separate part of the namespace, over shared DataNodes. It adds room for more subtrees but does not split one enormous directory. Router-based federation puts a routing layer in front. Moving to object storage changes the operations and consistency you get, so it is a migration, not a switch.

### Four things to state in an interview

1. The largest number of files and blocks you expect.
2. Who may write a file and whether updates happen in place.
3. Where replicas go and how fast you can repair.
4. How the metadata server fails over and how the old one is fenced.

"Split into 128 MB blocks and keep three copies" covers only the good day.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Data goes through the master" | The master gives locations, and bytes go client to worker |
| "Three replicas, so it is safe" | On different racks, with repair fast enough to matter |
| "Store all the thumbnails in HDFS" | Small files exhaust metadata memory, so use object storage or pack them |
| "Edit the record in the file" | Append or rewrite. There is no random update |
| "The secondary NameNode takes over" | It merges checkpoints. HA needs a standby and fencing |
| "Block size 128 MB wastes space for small files" | Disk use matches the data. The cost is metadata |

## 60-second recall

- **Split:** metadata server for where, workers for bytes.
- **Blocks:** large, to keep metadata small and reads sequential.
- **Write:** pipeline through replicas, acks return up the chain.
- **Semantics:** one writer, append, no random overwrite in HDFS.
- **Placement:** one local, two on another rack.
- **Limits:** small files, NameNode memory and failover.

:::depth Senior | When can a reader see new data | Written, visible and durable are three different moments.
A writer has sent half a block and not closed the file. What can a reader see? Not necessarily anything: data sits in client buffers and in DataNode memory, and the NameNode's idea of the file length lags.

HDFS gives the writer two calls. `hflush` pushes buffered data through the whole pipeline, so new readers can see it. It does not mean the bytes are on disk. `hsync` additionally asks the DataNodes to sync to disk.

A service that appends a log to HDFS and calls neither can lose a lot on a crash, even with three replicas. Calling `hsync` after every record is safe and slow, so batch records and sync on an interval that matches how much you can lose.

If a writer dies, its lease eventually expires and the NameNode runs **lease recovery**: replicas of the last block are brought to an agreed length and the file is closed. Bytes that had not reached the replicas are gone.

So the safe pattern for batch jobs is to write to a temporary path, close, then rename into place. Rename in HDFS is an atomic metadata change, which readers can rely on. Object stores usually lack that.
:::

:::depth Senior | Data locality | Moving code to data mattered most when the network was the slow part.
The classic MapReduce idea is that shipping a program of a few megabytes is cheaper than shipping terabytes. Because the client can ask where each block lives, a scheduler can run the task for block 7 on a machine that holds block 7, or failing that on the same rack.

Three replicas help here too: each block has three places where local work is possible.

Locality is an optimisation. If no holder has a free slot, the task runs elsewhere and reads over the network with the same result. Waiting a long time for a local slot can cost more than the remote read.

Faster data centre networks have weakened the argument, and that is why separating compute from storage became popular. You can add compute for a nightly job and remove it afterwards without moving data or paying for idle disks. The price is network traffic on every cold read, usually softened by columnar formats that read only needed columns, and local caching.
:::

:::depth Staff | How the design evolved past one metadata server | The single master was a choice that bought simplicity and then ran out.
One machine holding all metadata in memory makes decisions easy: placement, leases and repair have a single, consistent view. It also puts a ceiling on file count and makes restarts slow, because block locations are rebuilt from DataNode reports.

The routes past that ceiling each give something up. Federation partitions the namespace by directory, so operations spanning two parts, such as rename, stop being simple. Putting metadata in a distributed database, as Google did with Colossus on top of Bigtable, removes the single machine but makes the file system depend on that database's design and failure behaviour.

Object stores take another route: a flat key space that partitions naturally, with no real directory tree to keep consistent. That scales well and is why renaming a "folder" means touching each object.

When an interviewer asks you to design a file system at huge scale, start with one metadata service, show the arithmetic that breaks it, then [shard](/system-design/core-concepts/09-sharding-and-partitioning) metadata by directory or file id. Say which operation now crosses shards and how you make it atomic. Caching locations in clients keeps metadata load far below data load.
:::
