Object storage keeps files, small or huge, under a key, very durably and cheaply. A content delivery network (CDN) keeps copies of them near users, so most downloads never reach your storage.

> **The answer in 30 seconds.** Put images, video, documents and backups in object storage, and keep only their key and metadata in your database. Let clients upload and download directly with short-lived signed URLs, so large files never pass through your servers. Serve popular content through a CDN, and give each version a new URL so you never have to invalidate.

## When to reach for it

| You need | Use | Think twice when |
|---|---|---|
| Store large files durably | Object storage | You must edit bytes in the middle of a file |
| Serve the same file to many people far away | CDN in front of it | Each file is read once |
| Raw events for later batch processing | Object storage in columnar files | You need millisecond row lookups |
| A disk for a database | Block storage | Not object storage |
| A shared folder with file system behaviour | File storage | Not object storage |
| Millions of tiny records | A database | Per-request costs add up |

**Figures to quote, taking Amazon S3 as the example:** designed for eleven nines of durability, around 2 cents per GB per month in the standard class, and at least 3,500 writes and 5,500 reads a second per key prefix. Time to first byte is typically tens to hundreds of milliseconds. See [storage types](/system-design/core-concepts/21-storage-types-block-file-object).

## How it works

### Objects, not files

You `PUT`, `GET` and `DELETE` whole objects in a bucket by key. The `/` in `users/7/avatar.png` is part of the name. There is no real directory, no rename and, in ordinary buckets, no editing in place. To change one byte you write the object again.

Durability comes from spreading copies or erasure-coded fragments across several devices and facilities. Durability is not backup: if your code deletes the object, it is durably gone. Turn on versioning for data you cannot recreate.

S3 has offered **strong read-after-write consistency** since late 2020: after a successful write, a read or list shows it. A CDN in front can still serve the old copy.

It also supports conditional writes. `If-None-Match: *` creates an object only if the key is free, and `If-Match` overwrites only if it has not changed. Without them, the last writer wins.

### Upload directly from the client

```board
title: Direct upload, then publish
client [0,0] white: Client
api [1,0] green: API | authorizes | signs URL
db [2,0] yellow: Metadata database | owner, status, key
store [1,1] yellow: Object storage | the bytes
worker [2,1] blue: Processor | verify and transcode
cdn [0,1] white: CDN | cached near users

client -> api
api -> db
client -> store: PUT bytes
store ..> worker
worker -> db: mark ready
cdn -> store
client -> cdn: download
```

1. The client says what it wants to upload. The API checks permission, creates a `pending` row and returns a **presigned URL**.
2. The client sends the bytes straight to storage. Your servers carry none of them.
3. Storage emits an event.
4. A worker checks the file and marks the row `ready`. Only then can anyone see it.

```python
url = s3.generate_presigned_url(
    "put_object",
    Params={"Bucket": "uploads", "Key": f"pending/{upload_id}",
            "ContentType": "image/png"},
    ExpiresIn=600,
)
```

A presigned URL is a **bearer token**. Anyone holding it can use it until it expires, so keep it short and scoped to one key.

A presigned `PUT` does not by itself cap the size. Use a presigned POST policy with a `content-length-range` condition, or check the size afterwards and delete. Never trust the filename or declared content type. Inspect the bytes.

Events arrive **at least once** and can be delayed, so processing must be safe to repeat. Run a sweep for rows stuck in `pending`.

### Large files: multipart upload

Split the file into parts, upload them in parallel, then ask storage to assemble them.

| Limit (S3) | Value |
|---|---|
| Largest single `PUT` | 5 GB |
| Parts per upload | Up to 10,000 |
| Part size | 5 MB to 5 GB, except the last |

```
4 GB video / 16 MB parts = 250 parts
a dropped connection resends one 16 MB part, not 4 GB
```

The object appears only when you complete the upload. Unfinished parts stay stored and billed, so add a lifecycle rule that aborts incomplete uploads after a few days.

### The CDN

An edge location near the user checks its cache. On a hit it replies at once. On a miss it fetches from the **origin**, your storage or server, keeps a copy and replies.

The **cache key** is usually the host, path and whichever query strings, headers or cookies you include. Include too much, such as a session cookie, and every user misses. Include too little and one user receives another's response.

The origin controls lifetime:

```
Cache-Control: public, max-age=31536000, immutable      # versioned asset
Cache-Control: public, s-maxage=60, stale-while-revalidate=30
Cache-Control: private, no-store                        # never cache
```

`s-maxage` applies to shared caches only.

**Version the URL instead of purging.** Publish `avatar/7/v12.jpg` and point the record at it. Old copies expire on their own, and browsers cannot show a stale file under a new name. A purge cannot reach a user's browser cache.

### Private content

Keep the bucket private and let only the CDN read it. Your API checks permission, then issues a signed URL or signed cookie that the edge verifies. Cookies suit video, where one viewer fetches hundreds of segments.

A signed URL keeps working until it expires, even after you revoke access. Choose the expiry from how fast revocation must take effect. A [document sharing](/system-design/problems/25-dropbox-google-drive) product wants minutes.

## Scaling and failure

### Hit ratio is the number that matters

```
peak demand      = 200,000 users x 5 Mbps       = 1 Tbps from the edge
hit ratio 95%    = 5% of that reaches origin    = 50 Gbps
hit ratio 80%    = 20%                          = 200 Gbps
```

A few points of hit ratio change origin load several times over. Raise it with long TTLs on versioned URLs, a lean cache key and fixed segment sizes.

When a popular new video is released, many edges miss at once. An **origin shield**, a second cache layer in front of the origin, and request collapsing turn thousands of fetches into a few. See [CDN and edge delivery](/system-design/core-concepts/16-cdn-and-edge-delivery) and design the [CDN](/system-design/problems/17-cdn) itself.

### Request rates and keys

S3 scales by key prefix automatically, but a sudden jump can get `503 Slow Down` while it adapts. Retry with backoff, and spread very heavy workloads over several prefixes.

Listing is slow and paginated, at up to 1,000 keys a call. Do not use it as a query. Your database knows which objects exist.

### Cost

You pay for storage, requests and data sent out. For popular media, **egress dominates**. For billions of small files, request charges and minimum billable sizes in cold classes can exceed storage.

| Class | For | Catch |
|---|---|---|
| Standard | Frequently read | Highest storage price |
| Infrequent access | Old but must load quickly | Retrieval fee, minimum duration |
| Archive | Compliance, disaster copies | Restore takes minutes to hours, or longer in the deepest tier |

Lifecycle rules move and delete objects on a schedule. They run in the background, so do not use them to enforce access expiry.

### Failures

| Failure | Result | Response |
|---|---|---|
| Upload stops half way | Pending row, orphan parts | Resume by part, expire both |
| File uploaded, event lost | Stuck in pending | Periodic sweep |
| Database row without object | Broken link | Mark ready only after verifying |
| Object without a row | Wasted storage | Scheduled reconciliation |
| CDN outage | Downloads fail or slow | Fallback to origin or a second CDN, within its capacity |
| Region outage | Unavailable | Cross-region replication, which is asynchronous |

Object storage and your database cannot commit together. The `pending` then `ready` state is what keeps them honest. See the [large payload lifecycle](/system-design/playbooks/large-payload-lifecycle).

## When not to use it

- Small, frequently updated values such as counters or session state.
- Anything you need to query by content. Store searchable fields in a database.
- Low latency random reads and writes, which need block storage.
- Appending log lines one at a time. Batch them into larger objects first.
- Do not put a CDN in front of per-user dynamic responses expecting a speed-up from caching. It can still help with TLS and network routing.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Upload goes through our API to S3" | The API signs, the client uploads directly |
| "Store the image in the database" | Store the key and metadata, the bytes live in object storage |
| "Invalidate the CDN on update" | New version, new URL |
| "The CDN makes private files safe" | Signed URLs or cookies, private origin |
| "S3 is eventually consistent" | Reads after writes are strongly consistent, CDN copies may be stale |
| "Delete the object to delete the video" | Hide it in metadata first, then remove objects and purge |

## 60-second recall

- **Model:** whole objects by key, no in-place edits.
- **Split:** bytes in storage, facts and permissions in the database.
- **Upload:** presigned URL, multipart for large files.
- **Publish:** pending, verify, ready.
- **Deliver:** CDN, versioned URLs, shield the origin.
- **Private:** short-lived signed access.
- **Money:** egress for popular content, requests for tiny files.

:::depth Senior | Video delivery | Small segments turn one huge file into cacheable pieces.
Nobody wants to download a two hour file to watch a minute. A transcoder cuts each video into segments of a few seconds at several quality levels, and writes a manifest listing them. The player reads the manifest, then fetches segments one at a time, moving down a quality level when the network slows. HLS and DASH are the common formats.

Each segment is an immutable object with a long TTL, so CDNs cache it extremely well. The manifest of a finished video is also stable. A **live** manifest changes every few seconds, so give it a TTL of about a second or two while segments stay long.

Transcoding is where the compute goes. Split the source into chunks, process them in parallel, and publish the manifest only after all required renditions exist. That single switch is your commit point. A failed chunk is retried alone and writes to the same key.

Not every upload deserves every quality level. Produce the common ones immediately and the rest when a video gets views. See [video streaming](/system-design/problems/15-video-streaming-platform).
:::

:::depth Senior | Deduplication and sync | Address content by its hash, then worry about privacy.
A file sync client splits files into chunks and hashes each one. It asks the server which hashes it lacks and uploads only those. Editing one paragraph then sends one chunk, and two copies of the same installer are stored once.

Fixed-size chunks break when bytes are inserted near the start, because every later boundary shifts. Content-defined chunking places boundaries based on the data itself, so only the chunks near the edit change.

A file version is just an ordered list of chunk hashes in the database. Switching versions is a metadata update, which is atomic and cheap.

Two dangers. First, deletion: a chunk may be referenced by many versions, so remove it only when nothing points to it, and leave a grace period so a concurrent upload does not lose a chunk it just decided to reuse. Second, leakage: if you deduplicate across users, "you already have this hash" reveals that someone else holds the file. Deduplicate within one user or one company, and require the bytes before granting access.
:::

:::depth Staff | Deleting data for real | Copies live in more places than you listed.
A user deletes a private photo. The bytes may exist as an original, several thumbnails, older versions, a replica in another region, edge caches, browser caches and backups.

Make the delete two stages. First, mark it deleted in the database, which stops new signed URLs at once. That is what the user experiences. Second, a background job removes every derived object, deletes all versions, and purges the CDN paths. Track it as a durable task with retries, so a failed step is not forgotten.

With versioning on, a plain delete only adds a delete marker. The old bytes remain until you delete that version or a lifecycle rule expires it.

Backups are the awkward one. Either let them age out within a published window, or encrypt each user's data with its own key and destroy the key. Destroying the key makes every copy unreadable, at the cost of managing many keys and losing cross-user deduplication.

State your actual promise: hidden immediately, removed from primary storage within a day, gone from backups within the retention period.
:::
