Block, file and object storage all keep bytes. They differ in what you are allowed to do with those bytes, who can share them and what breaks under load. Choose by the operations your workload performs.

> **The answer in 30 seconds.** Block storage is a raw disk for one machine, so put databases on it. File storage is a shared directory tree, so use it when programs need paths, partial writes and locks. Object storage is whole values behind an HTTP key, so put media, backups and logs there and keep the searchable facts about them in a database. Large uploads go straight to object storage and become visible only when your metadata says so.

## Why it matters

Almost every design with photos, videos or documents has a storage decision, and "put it in S3" is half an answer. The interviewer wants to know how the upload works, what happens when it fails halfway, how you find a user's files and who is allowed to download them.

A 4 KB database page update and a 4 GB video upload both move bytes, but they optimise opposite things. The database needs small random writes that are durable within milliseconds. The video needs a resumable transfer, cheap retention and fast delivery to many readers.

## How it works

| | Block | File | Object |
|---|---|---|---|
| You do | Read and write numbered blocks | Open paths, list folders, write ranges, rename, lock | `PUT`, `GET`, `DELETE` by bucket and key |
| Shared by | Normally one host | Many hosts | Anything that can speak HTTP and is authorised |
| Change part of a value | Yes | Yes | No, write a new object |
| Typical use | Database files, write-ahead log, VM disks | Legacy applications, shared build or job directories | Media, documents, backups, logs, analytics files |
| Examples | Local NVMe, EBS | NFS, SMB, EFS | S3, GCS, Azure Blob |

These are interfaces, not a speed ranking. A cloud block volume is itself a replicated network service that presents a disk, so "block" does not mean a drive bolted into your server.

### Block storage

The operating system or database gets numbered blocks and decides what they mean. PostgreSQL normally runs on a file system on a block volume. Reads hit the page cache when they can. Writes change memory first, and safety depends on flushing the [write-ahead log](/system-design/core-concepts/23-wal-and-data-durability) in the right order.

Capacity is the easy number. What decides your commit latency is operations per second and flush time.

```
IOPS needed    = uncached operations/s ÷ operations merged per device I/O
in flight      ≈ IOPS × latency in seconds
transfer time  ≥ bytes ÷ real throughput

20,000 page reads/s at 1 ms   -> about 20 requests in flight at once
1 TB copy at 250 MB/s         -> 4,000 s, a bit over an hour
```

If your application only keeps four requests in flight at 1 ms each, it tops out near 4,000 operations a second however many IOPS you bought. A cloud volume also has provisioned limits. An AWS gp3 volume starts at 3,000 IOPS and 125 MB/s unless you pay for more. Averages are only the floor, because slow flushes, checkpoint bursts and noisy neighbours set the tail.

Do not mount an ordinary ext4 or XFS volume read-write on two hosts. Some services let you attach one volume to several machines, but the file system still assumes it is alone and will corrupt itself. Use one writer, a cluster file system with [fencing](/system-design/playbooks/control-plane-and-fencing), or a file or object service.

### File storage

NFS or SMB gives many machines one directory tree. It suits software that already expects `/mnt/jobs/417/input`, range writes, rename and advisory locks, and it saves you rewriting that software around object keys.

Sharing does not make concurrent writers safe. You still decide who owns a file and whether everyone honours the locks.

The hidden cost is **metadata**. Scanning a folder of 100,000 tiny files can spend longer on lookups than on reading data. Clients cache attributes and names, so another host may see a change late, depending on mount options. Across regions, every open, lookup, lock and flush pays the round trip. Measure your real mix of operations, not sequential read speed.

For temporary working data, local disks plus an explicit "publish the result" step often beat a shared mount. Use shared files when common paths are the requirement, not just because you have several containers.

[HDFS and GFS](/system-design/core-concepts/24-distributed-file-systems-gfs-hdfs) are a different thing: very large, mostly write-once files for analytics, without general in-place updates.

### Object storage

An object is a value and some metadata under a key. You replace it, you do not edit it. A range `GET` lets you resume a download or seek in a video, but there is no range `PUT`.

A key such as `tenant/42/files/91/v3` contains slashes without creating a real folder. Rename is often a copy followed by a delete. Request rates have limits: Amazon S3 documents at least 3,500 writes and 5,500 reads a second per prefix.

A database cannot run on it. Uploading database files now and then does not give you random writes or crash recovery. Object storage is the right home for archived log segments, snapshots and backups, once you have a procedure that makes them consistent.

### Uploading a large object

Keep your API servers on the **control path**. They check who is asking and issue short-lived, narrowly scoped upload URLs. The bytes go from the client straight to storage, so they do not tie up application connections or cross your servers twice.

```board
title: Publishing an uploaded object
client [0,0] white: Client | sends parts directly
api [1,0] white: API | grants short-lived URLs
meta [2,0] green: Metadata database | status + active version
gc [0,1] red: Garbage collector | old parts and orphans
obj [1,1] yellow: Object storage | staged parts and objects
worker [2,1] blue: Scan and transcode | writes versioned keys
cdn [1,2] white: CDN | serves published version

client -> api: start
api -> meta
client -> obj: parts
obj ..> worker
worker -> meta: publish
gc !> obj
cdn -> obj: on miss
```

1. **Register.** The API records an upload id, the owner, a new object version and the expected size and checksum.
2. **Stage parts.** The client splits the file, sends parts in parallel and retries only the failed ones.
3. **Complete.** Storage assembles the parts. Check length, checksum and ownership before treating it as a real file.
4. **Process privately.** Scan or transcode. Write outputs under keys that include the source and processing version, so retries never mix two runs.
5. **Publish.** Move the "current version" pointer with a conditional update. Nobody infers readiness from the bytes existing.
6. **Collect garbage.** Expire abandoned parts, orphaned objects and old versions.

```
5 GiB file in 64 MiB parts = 5 × 1,024 / 64 = 80 parts
```

Bigger parts mean fewer requests. Smaller parts mean less to resend after a failure. Providers set minimum and maximum part sizes and a maximum part count, so check them. Completing an upload says nothing about malware, whether it really is a video, or whether this user may publish it.

```sql
UPDATE file
SET    active_version = 4, status = 'READY'
WHERE  id = 91 AND owner_id = 42 AND active_version = 3;
```

Zero rows means someone else published first, so reread and decide. An object store's `ETag` can support conditional writes, but do not treat it as a hash of the content: multipart uploads compute it differently.

### Metadata, delivery and lifecycle

Never answer "which files does user 42 own?" by listing a bucket. Keep owner, visibility, active version, retention and processing state in an indexed database such as [PostgreSQL](/system-design/technologies/postgresql-for-authoritative-state).

The order of writes is the safety rule. Store bytes first, then point metadata at them. If the metadata write fails you have orphaned bytes, which are harmless and collectable. If metadata points at bytes before they are validated, readers see broken or unsafe files.

A [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery) caches delivery and is never the source of truth. Give public, immutable versions long cache lifetimes and a new key when content changes. Private objects need authorisation at delivery and carefully scoped cache keys, so one tenant's cached response is not served to another. A link expiring and the object being physically deleted are two separate events.

Cheaper storage tiers charge you in retrieval delay and per-request or retrieval fees, often with a minimum storage period. Decide from real access frequency and how fast you must restore.

## Choosing and trade-offs

| Question | Block | File | Object |
|---|---|---|---|
| What dominates? | Random pages and durable flushes | Path operations and shared access | Large immutable transfers |
| How do writers coordinate? | One owning host | Locks and the protocol's rules | Conditional writes or a metadata pointer |
| What breaks first? | IOPS, queue depth, slow flushes, losing the host | Metadata server, lock contention, tiny files | Request rate, listing, multipart waste, egress cost |
| What must recovery prove? | Consistent pages and log, volume reattaches | Namespace and locks come back | Checksums, surviving copies, complete objects, tested restore |

My advice: databases on block, user content on object, file storage only when software needs a file system.

Do not quote a provider's durability figure as your answer. Say how copies are made (replication or erasure coding), which failures are independent, whether versions protect against deletion, and that you test restores.

The [blob storage](/system-design/problems/87-blob-storage-s3) design builds object storage itself, with metadata ordering, conditional writes, multipart integrity and placement. [Dropbox](/system-design/problems/25-dropbox-google-drive) adds chunk deduplication and a manifest commit. [Video streaming](/system-design/problems/15-video-streaming-platform) publishes immutable renditions and serves ranges from the edge.

> The full upload state machine is in [large payload lifecycle](/system-design/playbooks/large-payload-lifecycle), and delivery is in [object storage and CDN](/system-design/technologies/object-storage-and-edge).

## Failure modes

| What breaks | What you see | Fix |
|---|---|---|
| Upload stops halfway | Parts billed but no object | Lifecycle rule that aborts old multipart uploads |
| Metadata commit fails after upload | Orphaned object | Periodic reconciliation against metadata |
| Metadata published too early | Broken or unscanned files served | Publish only after validation |
| Two writers, same key | One silently wins | New key per version plus a conditional pointer |
| Deleted or overwritten by mistake | Data gone, replicas included | Versioning, restricted delete rights, separate backups |
| Block volume or its host lost | Database down | Replica on another host or zone, snapshots and archived log |
| Hot key or prefix | Throttling errors | CDN in front, spread keys, back off and retry |

Replication underneath any of these copies your mistakes too. [RAID](/system-design/core-concepts/22-raid-and-durability-basics) covers some disk failures and nothing else. Backups that are versioned and stored elsewhere are what undo a bad delete.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Upload through the API server to S3" | The client uploads directly with a short-lived signed URL |
| "Store the file in the database" | Bytes in object storage, facts about them in the database |
| "List the bucket to get the user's files" | Query the metadata table by owner |
| "The upload finished, so it is available" | It is available after validation moves the version pointer |
| "Put the database on shared storage for failover" | One writer per volume, and replicate at the database |
| "Signed URLs keep it secure" | Anyone holding the link can use it until it expires, so keep it short and scoped |

## 60-second recall

- **Block:** a disk for one host. Databases.
- **File:** shared paths, range writes, locks. Metadata is the cost.
- **Object:** whole values by key, over HTTP. Replace, do not edit.
- **Upload:** grant, parts, complete, validate, move the pointer, collect garbage.
- **Metadata:** lives in an indexed database.
- **Order:** bytes first, pointer last.
- **Safety:** replicas are not backups.

:::depth Senior | What a signed URL does and does not do | It is a bearer ticket, so treat it like one.
A signed or presigned URL carries a signature over the method, key and expiry. Storage can verify it without calling your service. Whoever holds the URL can use it.

That shapes the design. Sign one method for one key, with a lifetime of minutes. For uploads, have the server choose the key, never the client, or one user can overwrite another's object. Constrain what you can, such as content length and type where the upload method supports it, and verify the real size and type afterwards anyway.

Revocation is weak. You cannot call back one URL that has been shared. Your options are short expiry, revoking the credential that signed it, which affects every URL it signed, or changing the object's permissions.

For downloads of many small pieces, such as video segments, signing each URL is noisy. CDNs offer signed cookies or path-scoped tokens that cover a set of files.

And check authorisation when you issue the link, not only when the file was first uploaded. A user removed from a project should get no new links, even if old ones live a few more minutes.
:::

:::depth Senior | Chunking and deduplication | Splitting files by content saves bandwidth and creates a bookkeeping problem.
A sync client that re-uploads a 1 GB file for a one-line change wastes almost all of it. Split the file into chunks of a few megabytes, hash each, and upload only hashes the server does not have. The file becomes a **manifest**: an ordered list of chunk hashes.

Fixed-size chunks fail when bytes are inserted near the start, because every later boundary shifts. **Content-defined chunking** picks boundaries from the data itself with a rolling hash, so boundaries realign soon after the edit.

Publication order still applies: upload missing chunks, verify their hashes, then commit the manifest as one version.

Deletion is the hard part. A chunk may belong to many files. Reference counts must change atomically with manifests, or a periodic mark and sweep must find unreferenced chunks with a grace period, so an upload in progress is not collected.

Be careful with deduplication across users. "You do not need to upload, we have that hash" tells a user that someone else already stored that content. Many systems deduplicate only within one account or organisation for this reason.
:::

:::depth Staff | Replication is not a backup, and a restore is the proof | Most storage losses are caused by software or people, not by disks.
Three replicas faithfully apply a bad delete three times. So plan separately for hardware loss and for logical damage.

Versioning keeps old copies when an object is overwritten or deleted. Object lock or a write-once setting, in its strictest mode (S3 calls it compliance mode), stops even an administrator from removing them for a set period. A copy in another account protects against stolen credentials, and another region against losing the first.

Then define two targets per data class. **RPO** is how much recent data you may lose. **RTO** is how long recovery may take. Retrieval from a cold tier can take hours, which may break the RTO even though the data is safe.

Do the arithmetic before promising. Restoring 100 TB at 1 GB/s takes about 28 hours, so a four hour RTO needs a warm replica, partial restore of what matters first, or far more parallelism.

Finally, a database restore is not finished when files are copied. Metadata and objects were backed up at different moments, so reconcile them: find rows pointing at missing objects and objects with no row. Run this drill on a schedule.
:::
