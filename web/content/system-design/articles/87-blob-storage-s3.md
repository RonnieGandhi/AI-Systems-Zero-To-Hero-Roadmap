Put bytes in, get the same bytes back years later. The hard parts are hidden in that promise: a listing that is correct the moment a write returns, disks that fail every day, and deleting data without ever deleting the wrong data.

> **The answer in 30 seconds.** Keep metadata and bytes in separate systems. Write three copies across three zones, then commit one metadata record that makes the object visible. Order metadata by key so listing works. Move cold data to erasure coding, and repair and clean up in the background.

## Functional requirements

1. PUT, GET (including byte ranges) and DELETE an object by bucket and key.
2. List keys by prefix, in order, page by page.
3. Upload large objects in parts and resume after a failure.
4. Keep object versions when a bucket asks for it.
5. Hand out temporary links for direct upload and download.

**Out of scope:** editing an object in place, file-system semantics such as rename, and search inside objects.

**Ask before designing:** what is the object size mix, must a listing reflect a write immediately, and which durability and region promises matter? Small objects and strong listing shape the whole metadata design.

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Durability | 99.999999999% of objects per year | Copies across zones, fast repair, integrity checks |
| Consistency | GET and LIST see a successful write at once | Commit metadata after the bytes are safe |
| Availability | 99.99% reads, 99.9% writes | Survive the loss of a zone |
| Latency | Small objects under 100 ms at the 99th percentile | One metadata lookup, then a direct read |
| Scale | 100 trillion objects, 100 million requests/s | Partitioned metadata and data |

## Capacity estimates

Take 100 trillion objects averaging 100 KB, and 10 million writes a second.

| Estimate | Working | So what |
|---|---|---|
| Object data | 100T × 100 KB = 10 EB | Storage cost dominates |
| Three copies | 30 EB ÷ 240 TB = about 125,000 nodes | Several disks or nodes die daily |
| Metadata | 100T × 1 KB = 100 PB | A large database of its own |
| Write bandwidth | 10M × 100 KB = 1 TB/s | Bytes must skip the control servers |
| Cold data at 6+3 | 1.5 times instead of 3 times | Halves the cost of cold data |

The sentence to say: **metadata is limited by requests and data by bytes, so scale them separately.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Object version | Size, checksum, chunk locations, delete marker | Bucket, key, version |
| Current pointer | Which version is live, and its ETag | Bucket, key |
| Volume | A large append-only file holding many objects | Volume id |
| Multipart upload | Parts received, with checksums | Bucket, key, upload id |
| Node | Zone, health, free space | Node id |

The metadata store is the truth about what exists, and each of its ranges is replicated across the three zones by consensus. Data nodes only hold bytes.

```
Metadata store, ordered by key, split into ranges
  (bucket, key, 0)               -> current version id, etag, deleted?
  (bucket, key, 1, version)      -> size, checksum, chunk list, delete marker
  (bucket, key, 2, upload, part) -> etag, size, chunk list
  (bucket, key, 3, event_seq)    -> outbox record

Data node
  volume-000812.dat              appended objects, each with its checksum
  volume index                   chunk_id -> (volume, offset, length)

Placement service
  volume or chunk group -> node, node, node   (one per zone)
  node -> zone, rack, health, free space
```

Everything about one key sorts together, so it lives in one range and one commit can change the version, the pointer and the outbox at once. Version ids sort newest first.

## API design

```
PUT    /{bucket}/{key}            If-None-Match: * | If-Match: {etag}
GET    /{bucket}/{key}            Range: bytes=0-1023
HEAD   /{bucket}/{key}
DELETE /{bucket}/{key}
GET    /{bucket}?prefix=&delimiter=/&limit=&continuation_token=

POST   /{bucket}/{key}?uploads                       -> upload_id
PUT    /{bucket}/{key}?partNumber=7&uploadId=...
POST   /{bucket}/{key}?uploadId=...                  complete
DELETE /{bucket}/{key}?uploadId=...                  abort
```

A PUT that times out may have succeeded. Uploading again is safe for the same content, but in a versioned bucket it creates another version. With `If-None-Match: *`, a retry that returns 412 means something is already there: compare its checksum before assuming it was yours.

## High-level design

### How do you partition the metadata?

| | Hash of the key | Ranges of ordered keys |
|---|---|---|
| Point lookup | One partition | One partition, using a cached range map |
| List a prefix in order | Ask every partition and merge | Read one or a few ranges |
| Hot spots | Rare | A busy prefix needs splitting |
| Choose it for | Pure key lookups | Lookups and listing |

**My advice:** order by `(bucket, key)` and split ranges automatically. LIST is part of the product, and a second ordered index would make every PUT a two-partition transaction.

> Compare the two in [Sharding](/system-design/core-concepts/09-sharding-and-partitioning).

### Draw this

```board
group blue Namespace: meta events
group green Bytes: nodes cold

client [0,0] white: Client | SDK or signed URL | retries parts
api [1,0] blue: Object service | auth, streams bytes | verifies checksums
meta [2,0] green: Metadata store | ordered by bucket, key | version, pointer, outbox
events [3,0] purple: Event stream | lifecycle, audit
place [0,1] blue: Placement | node health and zones
nodes [1,1] yellow: Data nodes | 3 copies, 3 zones | append-only volumes
cold [2,1] yellow: Cold tier | 6+3 erasure coding
repair [1,2] red: Scrub, repair, GC | runs all the time

client -> api
api -> place
api -> nodes: bytes first
api -> meta
meta ..> events
nodes ..> cold
repair !> nodes
```

Build it in this order:

1. **One server:** bytes in a file, a table from key to file.
2. **Split them:** a metadata database and a fleet of data nodes.
3. **Survive failure:** three copies in three zones, committed metadata last.
4. **Scale listing:** ordered ranges that split.
5. **Cut cost and clean up:** erasure coding, repair, garbage collection.

### One upload and one download

1. The object service authenticates the PUT and asks placement for three nodes in three zones.
2. It streams the bytes to them, computing a checksum on the way. Each node appends to a volume, flushes and returns its own checksum.
3. If the checksums match the client's, it commits the version and current pointer in one transaction, then returns 200 with the ETag.
4. A GET reads the current pointer and version record, then picks the nearest healthy copy.
5. It streams the bytes while checking the checksum. A range request reads only the needed offset.
6. If a copy is missing or corrupt, it reads another and queues a repair.

## Deep dives

### Why is metadata committed last?

**The obvious approach** records the object first and then uploads. A crash in between leaves a key that lists and then fails to download.

**Instead**, make the bytes safe first:

```diagram
Client            Object service          Data nodes (3 zones)     Metadata
  |---- PUT ------------>|                        |                    |
  |                      |---- stream bytes ----->|                    |
  |                      |<--- 3 durable acks ----|                    |
  |                      |---- commit version, pointer, event -------->|
  |                      |<--- committed ------------------------------|
  |<--- 200 -------------|                        |                    |
```

The commit is one transaction in one key range: the version record, the current pointer and an event record. Before it, nobody can see the object. After it, every GET and LIST can. A relay publishes the event records afterwards, so a broken event stream delays thumbnails and audits but not uploads.

If anything fails earlier, you are left with unreferenced bytes, which cleanup removes later. You are never left with a visible object whose data is missing.

If a node fails mid-stream, placement picks a replacement and the service completes the third copy. If a zone is down, place three copies across the two healthy zones and move one back later, so writes keep working.

Conditional writes are checked **inside** that transaction. `If-Match` compares the stored ETag as the pointer moves, so of two writers holding the same ETag, one gets 412.

**The trap:** caching the current pointer in the API tier. One stale entry breaks read-after-write. Cache immutable version records freely, and check the pointer with the range owner.

### How does LIST stay correct and fast?

**The obvious approach** keeps a separate listing index updated from events. It lags, so a client uploads a file, lists, and does not see it.

**Instead**, list from the same ordered index that serves GET. A listing is a range scan:

```
start = position in continuation token, else prefix
scan pointer records after start while key has prefix:
    skip keys whose current version is a delete marker
    with delimiter "/": report "photos/2026/" once, then seek past it
stop at 1,000 results, return where the scan would resume as the token
```

The token is a position, not a snapshot. Keys added behind it during paging are missed and keys added ahead appear, which is worth saying aloud. The seek matters: one folder with 10 million files costs one result, not 10 million reads.

**What breaks:** keys that start with today's date all land in the last range, which gets every write. Split ranges by load as well as size, and let clients spread keys under several prefixes. A bucket with millions of delete markers also makes listing slow, so expire them with lifecycle rules.

> The index is the same idea as in [the key-value store](/system-design/problems/03-key-value-store), with ordering added.

### How do you store trillions of small objects?

**The obvious approach** is one file per object. A 240 TB node would hold over two billion files, and the file system would spend its time on its own metadata, with several disk seeks per read.

**Instead**, append objects into large **volume files** (say 64 MB), and keep `object -> volume, offset, length` in memory on the node. One read seeks once. Many concurrent PUTs share one flush.

New data stays replicated. Once a volume is sealed and cold, encode it into 6 data and 3 parity fragments, three per zone. Any 6 rebuild it.

| | 3 copies | 6+3 erasure coding |
|---|---|---|
| Disk per byte | 3 | 1.5 |
| Read | One node | One node normally, six to reconstruct |
| Repair of 1 TB lost | Copy 1 TB | Read 6 TB |

Deleted objects leave holes. When a volume is mostly dead, compaction copies the live objects into a new one, updates their locations and drops the old one.

**What breaks:** compaction moves data while reads are using the old location. Publish the new location first, keep the old volume for a short while, then delete it.

### A 5 TB upload fails at 90%. Now what?

**The obvious approach** restarts the upload. At 1 Gbps, 5 TB takes about 11 hours, so one dropped connection is painful.

**Instead**, use multipart upload. The client sends numbered parts in parallel and resends only the missing ones. Sending a part number again replaces it, so retries are safe. Each part is stored and checksummed like an object, but invisible. With at most 10,000 parts, a 5 TB object needs parts of at least 500 MB.

**Complete** sends the ordered list of part numbers and ETags. The service verifies each one and commits a version whose chunk list points at those parts. No bytes are copied, and the object appears whole or not at all.

A range read then finds the right part from the cumulative sizes. A repeated Complete after a timeout should return the same result, so keep the finished upload id for a while.

**What breaks:** abandoned uploads keep their parts forever and someone pays for them. Expire them with a lifecycle rule after a few days.

> The pattern is [Large Files](/system-design/playbooks/large-payload-lifecycle).

### How do you delete without destroying live data?

**The obvious approach** removes the bytes during DELETE. A crash halfway leaves a visible key with missing data, and one bug destroys data for good.

**Instead**, DELETE only changes metadata. In a versioned bucket it adds a delete marker. A garbage collector later compares what nodes hold with what metadata references:

```
for each chunk on a node:
    if referenced by any version or open upload: keep
    if younger than 48 hours: keep       -- its commit may be in flight
    mark as garbage
later, check metadata again, then reclaim by compaction
```

The commit that first references a chunk must also refuse one older than the grace period, or a very late commit can race the delete. A multipart part is referenced when its own upload commits, so a Complete days later is still safe. If a key is overwritten in an unversioned bucket, the old chunks become unreferenced and follow the same path.

**What fails next:** the collector has a bug and marks live data. Cap how much it may delete per hour, alert on unusual volume, and keep a quarantine period before space is reused.

### What happens when disks, nodes and zones fail?

Durability is a race between failures and repair, so repair must be fast.

- Spread the copies of one node's data across thousands of peers. Then 2,000 of them copying at 100 MB/s each rebuild 240 TB in about 20 minutes. One node doing it alone would take about 28 days.
- Checksum every chunk, and verify on read.
- **Scrub** everything monthly, about 93 MB/s per node, or silent corruption waits until the other copies are gone.

Present eleven nines as a design target. Independent disk maths overstates it, because racks, zones, bad deploys and operator mistakes fail things together.

| Failure | What clients see | How you recover |
|---|---|---|
| Disk or node dies | Nothing, reads use another copy | Many peers re-copy its chunks |
| Zone lost | Reads and writes continue, slower | Serve from two zones, delay mass repair until it is clearly permanent |
| Silent corruption | Nothing | Checksum fails, repair from a good copy |
| Metadata range leader dies | Brief errors on those keys | Elect another replica of the range |
| Range overloaded | 503 with a retry hint | Split by load, clients back off |
| Event stream down | Late notifications | Outbox keeps records until it returns |

> Background: [RAID and durability](/system-design/core-concepts/22-raid-and-durability-basics).

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Ordered metadata | Strong, ordered LIST | Hot ranges to split |
| 3 copies | Fast reads and simple repair | Three times the disks |
| Erasure coding | Half that cost | Repair reads 6 fragments to rebuild one |
| Commit after all copies | No visible but missing objects | Latency of the slowest copy |
| Packing into volumes | One seek per read | Compaction work |
| Lazy deletion | Safety against races and mistakes | Space is freed late |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Store the files in a database" | Metadata in a database, bytes on data nodes |
| "Write metadata, then upload" | Upload, verify, then publish |
| "Hash the keys" | Then explain how LIST works |
| "Replication gives durability" | Add repair speed and scrubbing |
| "Delete the chunks on DELETE" | Unlink now, reclaim after a safe delay |
| "Cache the metadata for speed" | Cache immutable versions, never the current pointer blindly |

**How deep to go:** with one to two years of experience, the metadata and data split, the write order, replication and multipart are enough. Seniors add ordered partitioning, erasure coding, repair and garbage collection.

## 60-second recall

- **Split:** metadata by requests, data by bytes.
- **Write:** three zones first, one metadata commit last.
- **LIST:** ranges ordered by bucket and key.
- **Cost:** replicate hot, erasure code cold.
- **Upload:** parts, retried alone, published by one commit.
- **Numbers:** 10 EB of data, 100 PB of metadata.
- **Line to remember:** orphan bytes are fine, a missing object is not.

:::depth Senior | Temporary links without opening the front door | A signed URL is a key that works for one thing, for a short time.
The control plane computes a keyed hash (HMAC-SHA256) over the method, bucket, key and expiry with a secret. The client sends bytes straight to a regional data endpoint, which recomputes it and checks the limits before accepting.

Also sign the size and content type when they matter, or a link meant for a profile photo accepts a 4 GB file.

Anyone holding the link can use it until it expires, and revoking one link is awkward. You can rotate the signing key, which kills every link signed with it, or check a deny list, which adds a lookup. Keep the lifetime short, around 15 minutes, and do not log full URLs.

Public downloads belong behind a [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery). Use versioned keys there, so an overwrite does not leave old bytes cached at the edge while the origin already shows new ones.

Check permission when you issue the link, because the endpoint will trust the signature and not ask again who the holder is.
:::

:::depth Senior | Two writers, one key | The metadata store picks an order, and conditional writes stop lost updates.
Each write makes its own version and then moves the current pointer inside a transaction. Without conditions, the last commit wins, and both clients are told they succeeded.

A client that must not clobber another sends `If-Match` with the ETag it read, or `If-None-Match: *` to create only when absent. The check happens **inside** the commit, not before it, or two writers both pass the check. The loser gets 412, reads again and reapplies its change.

Work it through: two jobs add a line to the same manifest. Both read ETag `a1`. The first commits `a2`. The second sends `If-Match: a1`, fails, rereads and produces a file holding both lines.

This one primitive lets users build leader election and table formats on top of the store, without a separate lock service.

On a heavily contested key, losers retry again and again, so back off with jitter.
:::

:::depth Senior | Where erasure coding hurts | The savings are real, and so is the thin margin.
With 6+3 spread three per zone, losing one zone leaves exactly six fragments. The data is readable, with **no spare** until repair finishes. One more bad disk loses it. If that is unacceptable, use a wider code over more zones, or keep a local parity, and pay more.

A wider code such as 10+4 costs only 1.4 times, but three zones cannot each hold four or fewer of 14 fragments, so a zone loss could take five and destroy data.

Reads of a missing fragment must fetch six others, so degraded reads are slower and busier. That is why fresh and popular data stays replicated, and why small objects are packed into volumes before encoding. Encoding each 100 KB object alone would mean nine tiny fragments and nine seeks.

Moving data to the cold tier is itself a write: encode, verify the fragments, update the chunk locations, and only then drop the three copies.
:::

:::depth Staff | A viral object or a hot prefix | Range partitioning concentrates traffic, so plan for it.
Splitting by size alone does not help with sequential keys, because the hot spot moves with the newest key. Split ranges by **load**, and let gateways cache the range map, refreshing it when a range says it has moved.

A single hot key cannot be split. Serve its bytes from caches keyed by version, collapse concurrent misses into one backend read, and add temporary extra copies. Its pointer check stays cheap, and can be served from the range leader's memory.

When a range is overloaded, answer 503 with a retry hint and let clients back off with jitter.

At 10 times the traffic, metadata breaks first. 100 million requests a second against ranges that each handle some tens of thousands means thousands of ranges under constant splitting and moving. Data nodes just multiply.

Also rate limit per bucket, so one tenant's burst does not slow everyone who shares those ranges.
:::

:::depth Staff | A second region | Asynchronous copies protect you from disaster, not from staleness.
Strong consistency holds inside the bucket's home region. Copy objects to another region from the same committed event stream, fetching bytes first and then publishing metadata there, in the same order as a local write.

The copy lags, so losing the home region can lose the newest writes. State that recovery point, and measure replication lag in seconds and bytes. Writing synchronously to two regions removes the gap and adds cross-region latency to every PUT.

Events can arrive twice or out of order, so apply them by version id, not by arrival.

Replicate deletes with care. If an accidental mass delete copies instantly, the second region is not a backup. Keep versioning and a delayed or locked copy.

Test a restore from the second region. A copy nobody has read back is an assumption, and permissions and keys often turn out to be missing there.
:::
