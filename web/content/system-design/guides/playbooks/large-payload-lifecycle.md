Photos, videos, backups and build artifacts are too big to treat like ordinary request data. The pattern is to let your services decide who may move the bytes, while object storage and a CDN do the moving.

> **The answer in 30 seconds.** Keep metadata in a database and bytes in object storage. The client uploads straight to storage with a short-lived signed URL, in parts so it can resume. Nothing becomes visible until your service has verified it, and downloads go through a CDN with access checked first.

## The problem

A user on a 20 Mbps uplink uploads a 5 GB video.

```
5 GB = 40,000 megabits
40,000 / 20 Mbps = 2,000 seconds, about 33 minutes
```

If that passes through your API server, it holds a connection for half an hour, you pay for the bytes twice, a deploy kills the upload and a dropped connection at 95% starts it again. A few hundred such uploads exhaust a fleet that could otherwise serve tens of thousands of ordinary requests.

So split the system in two. The **control path** handles identity, permissions and metadata in small requests. The **byte path** moves data between the client and storage.

## Solutions, simplest first

### 1. Through your server into the database

Fine for small things like a 20 KB avatar in an internal tool, and it commits with the row. It makes backups and replication heavy as soon as files grow.

### 2. Through your server into object storage

The server streams the upload to storage and keeps the metadata. You can validate on the way through. This is reasonable for files of a few megabytes and modest traffic.

**Move on when** files are large, uploads are slow or your servers spend their bandwidth relaying.

### 3. Direct upload with a signed URL

```
POST /uploads {name: "trip.mp4", size: 5368709120, type: "video/mp4"}
-> {upload_id: "u-31", url: "https://storage/...signature...", expires_in: 900}

PUT <url>                       client sends bytes to storage
POST /uploads/u-31/complete     client says it is done
```

The server checks quota and permission, picks the object key and signs a URL that allows one operation on that key until it expires. Storage credentials never reach the client.

Choose the key yourself, such as `tenant/42/uploads/u-31/original`. A client-chosen name invites overwriting someone else's object. Anyone holding the URL can use it, so keep expiry short and do not log it.

Limits belong in the signature where the service supports it. S3 presigned POST policies can restrict size and content type. Either way, check the stored object afterwards.

### 4. Multipart and resumable

A single S3 upload request is capped at 5 GB, and long before that a retry becomes painful. Split the file.

1. Start a multipart upload and get an id.
2. Sign a URL for each part. In S3, parts are 5 MB to 5 GB, except the last, with at most 10,000 of them.
3. Upload several parts in parallel. Retry only the ones that fail.
4. After a restart, ask storage which parts it has and send the rest.
5. Complete with the list of part numbers and their returned tags.

With 100 MB parts, a 5 GB file is about 50 parts, and a dropped connection costs at most a few hundred megabytes of repeat work. Incomplete uploads still occupy paid storage, so add a lifecycle rule that aborts them after a few days.

### 5. Verify, process, then publish

Bytes arriving does not mean the file is complete, safe or ready. Make publication a state change.

```board
title: Upload to publication
group green Control path: api db
client [0,0] white: Client | splits into parts
api [1,0] white: Upload API | checks quota, signs URLs
db [2,0] green: Metadata DB | status and object key
staging [0,1] yellow: Staging storage | private, expires
q [1,1] purple: Processing queue | storage event or complete
worker [2,1] white: Workers | verify, scan, transcode
final [3,1] yellow: Published objects | versioned keys
cdn [3,2] blue: CDN | serves downloads

client -> api
api -> db
client -> staging: parts
api ..> q: complete
q -> worker
worker -> db: READY
worker -> final
final -> cdn
```

The states are `PENDING`, `UPLOADED`, `PROCESSING`, then `READY` or `REJECTED`. Readers only ever see `READY`.

Do not rely on the client's "complete" call alone, because the app may close first. Storage events also trigger processing, and they can arrive late or twice. Make processing idempotent, and sweep records stuck in `PENDING` by checking storage.

Processing is a [long-running task](/system-design/playbooks/durable-work-and-scheduling). The [transcoding pipeline](/system-design/problems/60-video-transcoding-pipeline) splits one video into segments, encodes them in parallel and publishes the playlist only when all renditions needed for playback exist.

### 6. Deliver through a CDN

| Content | Delivery | What must stay true |
|---|---|---|
| Public media | Versioned key, long edge cache | A new version gets a new name |
| Private documents | Short-lived signed URL after an access check | Permission is checked before the URL is issued |
| Paid or expiring media | Signed URL or cookie, bounded by the content's expiry | Every path enforces current visibility |
| Very large downloads | Range requests | Parts come from the same version |

For HLS video with hundreds of segments, a signed cookie for the path is easier than signing every segment. The CDN verifies the signature itself, so one cached copy can serve many authorised viewers. See [CDN delivery](/system-design/core-concepts/16-cdn-and-edge-delivery) and [object storage and edge](/system-design/technologies/object-storage-and-edge).

Never make the bucket public to make this easier. Let only the CDN read it.

## Hard parts

### Knowing the file is what was sent

Compute a checksum per part on the client and have storage verify it on receipt. On completion, compare the size with what was declared and check the whole-object checksum your workflow needs. A multipart object's S3 `ETag` is not the MD5 of the file, so do not compare them.

### Hostile files

A file called `photo.jpg` can be anything. Detect the type from the content, not the name. Scan it, re-encode images, cap decompressed size to stop archive and image bombs, and run parsers in an isolated worker with limits. Serve user files from a separate domain with `Content-Disposition: attachment` unless you mean to render them, so an uploaded HTML file cannot run as your site.

### Replacing a file safely

Do not overwrite in place. Write a new key, then move one pointer:

```sql
UPDATE files SET current_version = 4, object_key = 'f/88/v4'
WHERE id = 88 AND current_version = 3;
```

Readers see the old version or the new one, never a mix. A zero row count means someone else published first, which is a conflict to surface. Cached copies of version 3 stay correct under their own name, so no purge is needed.

For generated outputs, include the processor version in the key. A new encoder produces different bytes, and mixing old and new segments breaks playback.

### Deleting

Mark the record deleted first, so it disappears from the product at once. Remove objects asynchronously. Signed URLs already issued keep working until they expire unless the object or the signing key goes, and edge caches may need a purge. State that window. A nightly reconciliation compares storage listings with metadata to find orphans, with a grace period so it does not delete uploads in progress.

### Chunking and deduplication

A file sync product should not re-upload 2 GB because one paragraph changed. Cut the file into chunks of a few megabytes, name each by the hash of its content and store a manifest listing the hashes. Upload only unknown chunks. [Dropbox](/system-design/problems/25-dropbox-google-drive) is built this way.

Fixed-size chunks all shift when a byte is inserted near the start. Content-defined boundaries avoid that. Across users, "I already have this hash" can reveal that someone else holds a file, so deduplicate within a tenant or require proof of possession. Shared chunks need reference counting or a mark and sweep before deletion.

### Cost

Outbound bandwidth usually costs more than storage. A high CDN hit rate is the main lever. Move old originals to colder tiers with lifecycle rules, knowing that retrieval then costs time and money. [Blob storage](/system-design/problems/87-blob-storage-s3) shows what the provider does underneath to keep data durable.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Proxy upload | Simple, inline validation | Server bandwidth and fragile long requests |
| Direct signed upload | Servers stay light | Validation happens after arrival |
| Multipart | Resume and parallelism | More client logic and cleanup |
| Short signed URLs | Small leak window | Reissuing during long sessions |
| Chunk deduplication | Less transfer and storage | Manifests and garbage collection |

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "The API receives the file and saves it" | The API authorises, and the client uploads to storage |
| "Store the video in the database" | Database holds metadata and the object key |
| "Upload done, so show it" | Verify and process first, then publish |
| "Signed URLs make it secure" | Anyone with the URL can use it until it expires |
| "Put a CDN in front" | Say what is cached, for how long and how private files are checked |

## 60-second recall

- **Split:** control path for permission and metadata, byte path to storage.
- **Upload:** signed URL, server-chosen key, parts for large files.
- **Publish:** `PENDING` to `READY` only after checks.
- **Events:** late or repeated, so process idempotently and sweep.
- **Delivery:** versioned keys, CDN, access check before signing.
- **Cleanup:** abort incomplete uploads, reconcile orphans.
- **Line to remember:** uploaded is not the same as published.

:::depth Senior | Resume and part size | The part size is a trade between retry cost and request count.
Small parts lose little on failure but need more signed URLs and requests. Large parts are efficient on a good network and painful on a poor one. Around 8 to 16 MB suits mobile clients, and 64 to 128 MB suits servers on fast links.

Check the ceiling: with a 10,000 part limit, 8 MB parts top out near 80 GB. Pick the part size from the declared file size.

For resume, the client stores the upload id and a fingerprint of the file, such as size, modification time and hashes of a few blocks. On restart it asks the server, which lists the parts storage holds. Trust that list over the client's memory. If the file changed in between, abort and start again, or you will assemble a file from two versions.

Sign part URLs in small batches as the client proceeds. Signing 10,000 at the start means most expire before use. Limit parallelism to a handful, because on a slow link extra parallel parts compete and all of them time out together.
:::

:::depth Senior | Serving private files at scale | Do not turn every download into a database query.
The simple design checks permission and returns a signed URL per file. A gallery with 200 thumbnails then needs 200 signatures. Signing is cheap local computation, so batch it in the listing response after one permission check for the folder.

Signed URLs differ on every issue, which can defeat caching if the signature is part of the cache key. Have the CDN validate the signature and then exclude it from the key. Verify that validation happens before the cache lookup is served, or a cached private object leaks.

Choose expiry from how access is revoked. Five minutes means a removed user keeps access for up to five minutes. If the requirement is immediate revocation, you need a check on each request, either at the edge with a fresh permission source or through your service, and you pay latency for it.

Say this trade aloud. It is the follow-up interviewers like most.
:::

:::depth Staff | Durability and regions | Storage that rarely loses bytes does not protect you from yourself.
Object stores replicate or erasure code across devices and zones, which covers hardware failure. It does nothing about a buggy job that deletes a prefix or overwrites keys. Turn on versioning, restrict delete rights and keep a copy under separate credentials for data you cannot recreate.

Metadata and objects must be recovered together. Restoring the database to yesterday leaves newer objects orphaned, which is harmless, while objects deleted since yesterday leave rows pointing at nothing, which is not. Delay physical deletion longer than your recovery window.

For global users, upload to a nearby region or an edge acceleration endpoint and replicate to the processing region asynchronously. Until replication finishes, the other region does not have the object, so the metadata needs to record where it is available.

Data residency can forbid replication altogether. Then the tenant has a home region, the control path routes to it and the CDN caching rules have to respect the same boundary.
:::
