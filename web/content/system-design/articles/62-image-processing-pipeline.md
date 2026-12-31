Resizing an image is one library call. Doing it for 100 million uploads a day, where any file may be hostile, may carry the uploader's home coordinates, and may be something you must never show, is a design problem.

> **The answer in 30 seconds.** The client uploads straight to object storage. A queue drives isolated workers that validate the file, strip metadata and make a few standard sizes, while moderation decides whether it may be published. Rare sizes are made on first request from the untouched original, then cached on a CDN.

## Functional requirements

1. Upload JPEG, PNG, WebP and HEIC images.
2. Create resized WebP and AVIF versions, with a JPEG fallback.
3. Crop around faces.
4. Serve other allowed sizes on request.
5. Block unsafe content.

**Out of scope:** feed ranking and in-app photo filters. Video previews are a [separate thumbnail service](/system-design/problems/63-thumbnail-generation-service).

**Ask before designing:** how many sizes do the screens really need, may an image be seen before moderation finishes, and are uploads public or private?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Readiness | Standard sizes within 30 seconds for 99% of uploads | A queue and scaling workers |
| Delivery | 95% or more of views served by the CDN | Stable URLs and a size allowlist |
| Cold transform | A CDN miss answered within 1 second | A transform pool near storage |
| Durability | An original is never lost | Replicated object storage |
| Privacy | No location metadata in any public copy | Strip on every derived file |
| Safety | Nothing public before moderation | A publication gate |

## Capacity estimates

Take 100 million uploads a day at 3 MB each, and a peak of 3,000 a second.

| Estimate | Working | So what |
|---|---|---|
| Upload traffic | 1,200 a second × 3 MB = 3.6 GB/s, more at peak | Never proxy bytes through your API |
| Originals | 100M × 3 MB = 300 TB a day | Move old ones to a cheaper class that reads instantly |
| Generated sizes | 100M × about 400 KB = 40 TB a day | Originals are the storage bill |
| Upload workers | 3,000 at peak × about 1 CPU-second = 3,000 cores | Scale them on queue age |
| Misses at 95% hits | 50,000 custom requests/s × 5% = 2,500/s | At 80% it is 10,000/s |
| Moderation | Assume 200 images a second per GPU: 15 GPUs at peak | Sized by uploads, never by views |

Say this aloud: **the CDN hit rate sizes the transform fleet**, which is why you limit the sizes people can ask for.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Image (truth) | Owner, dimensions, focal point, moderation state | Image ID |
| Original | Untouched bytes, private | Object key from image ID |
| Variant | One size and format, and its status | Image ID, size, format, recipe version |
| Processing job | Work still to do | Queue keyed by image ID |
| Review item | A borderline image for a person | Moderation queue |

```
images   (image_id PK, owner_id, original_key, format, width, height,
          focal_x, focal_y,
          processing    uploaded | processing | ready | failed,
          moderation    pending | approved | review | rejected,
          published_at, created_at)
          INDEX (owner_id, created_at DESC)

variants (image_id, spec, recipe_version, status, object_key, bytes)
          PRIMARY KEY (image_id, spec, recipe_version)

Objects
  originals/{imageId}                private, replicated
  variants/{imageId}/w640.v3.webp    private, served only through the origin
```

The **recipe version** changes whenever the encoder or its settings change. A new version is a new name, so no URL ever changes its bytes.

## API design

```
POST /v1/images        { contentType, bytes } -> { imageId, uploadUrl }
GET  /v1/images/{id}   -> { processing, moderation, urls }
GET  cdn/img/{id}/w640.v3.webp
DELETE /v1/images/{id}
```

Upload through a short-lived signed URL with a size limit, as in [large payload lifecycle](/system-design/playbooks/large-payload-lifecycle). The storage event, not the client, starts processing. A client that uploads and then vanishes still gets its image processed, and an abandoned upload is swept away.

## High-level design

### Make sizes at upload, or on request?

| | Everything at upload | Everything on request | Common sizes now, the rest later |
|---|---|---|---|
| First view | Instant | Slow | Instant for most views |
| Wasted work | Sizes nobody opens | None | Little |
| A new layout needs | A backfill of every image | Nothing | Nothing at first |
| A viral image | Already made | Many misses at once | Mostly safe |

**My advice:** the third column. Pick three to five sizes that cover nearly all your screens, and generate anything else lazily from an allowlist. Choose "everything at upload" only for a small, fixed set of layouts, such as avatars.

### Draw this

```board
group green Upload and process: orig queue workers
group blue View path: cdn resize

api [1,0] white: Upload API | signs a short-lived URL | never sees the bytes
db [2,0] green: Metadata | publish status | focal point
client [0,1] white: Client | uploads direct | views via CDN
orig [1,1] yellow: Originals | private, untouched | replicated
queue [2,1] purple: Job queue | storage events | dead letter queue
workers [3,1] blue: Image workers | check pixels first | rotate, strip, resize
cdn [0,2] white: CDN | approved images only | immutable URLs
resize [1,2] blue: Transformer | allowlisted sizes | checks approval
variants [2,2] yellow: Variants | named by recipe | safe to rebuild
moderate [3,2] red: Moderation | reject, review, approve

client -> api: URL
api -> db
client -> orig: PUT
orig ..> queue
queue -> workers
workers -> db: status
workers -> moderate: check
workers -> variants
client -> cdn: view
cdn -> resize: miss
resize -> orig: read
resize -> variants
```

Build it in this order:

1. **Direct upload** to storage, with a metadata row.
2. **A queue and workers** that make the standard sizes.
3. **A CDN** in front, with a transformer for the rare sizes.
4. **A moderation gate** before anything is public.

### One photo, end to end

1. The app asks for an upload URL. The API records an image row and signs a URL that expires in minutes.
2. The phone sends the bytes straight to object storage.
3. A storage event puts a job on the queue.
4. A worker reads the header, rejects anything oversized, and decodes in a sandbox.
5. It rotates, converts colour, strips metadata, writes the standard sizes and records each one.
6. Moderation scores a small version and records a decision.
7. When both are done, one conditional update publishes the image and notifies the owner.
8. A viewer requests a size. The CDN serves it, or asks the origin, which checks approval first.

## Deep dives

### Why can one small file take down a worker?

**The obvious approach** checks the file size, then decodes. But a compressed image says little about its decoded size. A 20,000 × 20,000 PNG of one colour can be tiny on disk and needs 1.6 GB of memory at four bytes per pixel. This is a decompression bomb.

**Instead**, check in this order, cheapest first:

1. **Size limit in the signed upload**, so storage refuses a 2 GB upload. On S3 that is a presigned POST with a length condition, since a presigned PUT cannot state a maximum.
2. **Real type** from the first bytes. Ignore the file name and the content type the client sent.
3. **Header dimensions** before decoding. Reject over a limit such as 100 megapixels, which is about 400 MB decoded.
4. **Frame count** for animated formats, since 2,000 small frames are also a bomb.
5. **A streaming library** such as libvips, which processes many formats without holding the whole image.
6. **A sandbox** with memory and time limits and no network access beyond storage.

Decoders are a common source of security bugs, so the sandbox is not optional. Treat SVG as a program, not a picture: reject it unless you truly need it.

**What fails next:** a file that kills the worker outright. The process cannot record its own failure, so it must be counted by the queue. After three deliveries, move the job to a dead letter queue and mark the image `failed`, or it will take down workers forever.

### What should you strip, and what should you keep?

**The obvious approach** deletes all metadata and resizes. Two things break.

Phone photos carry EXIF metadata, including GPS position and device details, and it must come out of every public version. But:

- **Orientation** is stored in EXIF. Rotate the pixels first, then strip, or portraits appear sideways.
- **Colour profile** matters too. Convert to sRGB or keep the profile, or wide-gamut photos look washed out.

So the recipe is: decode, apply orientation, convert colour, resize, encode with no metadata. Every path that produces public bytes must run it, including the on-request transformer. Test with a photo that has GPS data and check every output.

The original stays byte for byte and private. That lets you regenerate every size later with a better encoder, and it means the public must never be able to reach it, even by guessing its name.

**For smart crops,** detect faces once, on a small copy, and store a focal point. Every later crop centres on it without running a model again. With no face, fall back to a saliency estimate, then the centre.

**What fails next:** someone adds a "download original" feature that serves your private file, coordinates included. Downloads need their own stripped, full-size variant.

### When may an image be seen?

**The obvious approach** publishes on upload and removes bad images later. For a public feed that means unsafe content is visible until a model gets to it.

**Instead**, processing and moderation run independently and publication needs both. Whichever finishes last performs this:

```sql
UPDATE images SET published_at = now()
 WHERE image_id = :id AND processing = 'ready'
   AND moderation = 'approved' AND published_at IS NULL;
```

```board
title: Publishing needs both branches
job [0,0] purple: Upload job
check [1,0] blue: Validate | header first | pixel limit
var [2,0] blue: Variants | rotate, strip, resize
mod [2,1] red: Moderation | on a small copy
pub [3,0] green: Publish | ready and approved | notify once

job -> check
check -> var
check -> mod
var -> pub
mod -> pub
```

Each side commits its own result first and then runs it. Exactly one call changes a row, and that one sends the notification, through an outbox so a crash cannot lose it.

A confident score rejects, a middle score goes to a person, and the rest is approved. The thresholds are policy, so make them configuration, and see [content moderation](/system-design/problems/81-content-moderation-system).

The gate has to be enforced where bytes are served, not only in your app. The transformer checks the state before returning anything, and returns a placeholder otherwise.

**The trap:** caching the placeholder. If it goes out with a one year lifetime, the approved image never appears. Send placeholders and errors with a few seconds of cache at most.

**What fails next:** the model is down. Uploads keep working and images stay `pending`. Do not fail open for public content.

### How do on-request sizes avoid a meltdown?

**The obvious approach** accepts any `?w=&h=&q=`. Then `w=641`, `w=642` and so on create endless cache entries, and one script can keep your whole transform fleet busy.

**Instead:**

- Accept only listed widths, formats and quality levels, and round everything else to one of them.
- Sign URLs with an HMAC if outsiders should not invent them.
- Put the format in the path, or reduce the browser's `Accept` header to two or three values at the edge. Varying on the raw header splits the cache.

On a miss, the transformer looks for a stored variant first, and only then reads the original, makes the size, stores it and returns the bytes directly. A redirect would add a round trip to the slowest request.

When a popular image misses, hundreds of requests arrive together. Let one do the work and the others wait, which is request coalescing: at the [CDN shield](/system-design/core-concepts/16-cdn-and-edge-delivery), and again inside each transformer. Route requests by image ID so duplicates meet on the same instance. A distributed lock is optional, since doing the work twice writes the same name.

**What fails next:** the transform pool saturates. Serve the nearest existing size for a short time and let the browser scale it.

### How do the workers survive duplicates and backlogs?

**The obvious approach** acknowledges a job when it is taken. A crashed worker then loses the upload silently.

**Instead**, acknowledge only after the variants are written and their rows saved. That means a job may run twice, and it is safe: the recipe-versioned name makes a repeat write the same object, and the row is an upsert. On a retry, redo only the variants that are missing. See [idempotent effects](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

Scale on the age of the oldest job, not on queue length or CPU. Past 60 seconds, add workers. Past 5 minutes, pause backfills and reprocessing so new uploads go first. If it still grows, make only the smallest size now and the rest later.

> More on shedding in [Backpressure](/system-design/core-concepts/37-backpressure-and-load-shedding).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Worker crashes mid-job | A slightly longer wait | Redelivery, missing variants only |
| Decompression bomb | Upload rejected | Header check, then dead letter queue |
| Storage event lost | Image stuck as uploaded | A sweeper requeues old rows |
| Moderation down | New images stay private | Queue them, never publish unchecked |
| Metadata database fails over | Uploads pause briefly | Retry, workers hold their jobs |
| CDN outage | Images fail to load | Second CDN with the same paths |
| Region lost | Recent uploads unavailable | Replicated originals, regenerate or copy variants |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Common sizes now, the rest later | Little wasted work | The first request for a rare size is slow |
| Keep originals untouched | Regenerate anything, any time | The largest storage cost |
| Gate publication on moderation | Unsafe images never go public | A short wait before others can see it |
| Allowlisted sizes | A high cache hit rate | Clients cannot ask for any width |
| Long immutable caching | Cheap delivery | Takedowns need a purge |
| Approval check at the origin | One place enforces the gate | The origin is on every cache miss |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Upload to the API, then resize in the request" | Direct upload, then asynchronous work |
| "Workers will autoscale" for huge files | Check pixel dimensions before decoding |
| "We strip EXIF" | Rotate first, strip, and keep colour right |
| "Moderation runs in the background" | Say what viewers see until it finishes |
| "Any width via query parameter" | An allowlist, so the cache can work |
| "Just delete it from storage" | Delete, then purge, and admit browser copies remain |

**How deep to go:** with one to two years of experience, direct upload, a queue, standard sizes and a CDN make a solid answer. Senior candidates are expected to raise hostile files, cache cardinality and takedowns.

## 60-second recall

- **Shape:** signed upload, queue, sandboxed workers, variants, CDN.
- **Sizes:** a few precomputed, the rest on demand from an allowlist.
- **Safety:** check pixels before decoding, and let the queue count crashes.
- **Privacy:** originals private, rotate then strip metadata.
- **Publish:** needs processing and approval, and never cache the placeholder.
- **Numbers:** 3.6 GB a second in, 300 TB of originals a day.

:::depth Senior | AVIF is not free | Smaller files cost much more encoding time.
AVIF usually beats WebP and JPEG on size at similar quality, but it is far slower to encode. Generating it for every upload can multiply worker cost for images nobody revisits.

A sensible split is WebP and a JPEG fallback at upload, then AVIF only for images that become popular, where the saved bytes repay the CPU. Work it through with assumed numbers: if AVIF saves 30 KB on a feed image and takes 2 extra CPU-seconds, an image viewed ten times saves 300 KB of delivery, which is nearly worthless. At 100,000 views it saves 3 GB, which repays the CPU many times over.

Run it as a low-priority job triggered by a view threshold. The URL for the format is new, so nothing already cached changes. The same reasoning applies to any expensive encoder.

Keep the recipe version in the object name, so you can change quality settings or add formats later without touching existing URLs.
:::

:::depth Senior | Duplicate uploads | Identical bytes are easy, similar pictures are not.
A content hash of the original finds exact duplicates, so you can store the bytes once and point two records at them. Then deletion needs reference counting: removing one user's image must not remove the other's.

The count is easy to get wrong under concurrency. Increment and decrement it in the same transaction that creates or deletes the record, and let a delayed sweeper delete objects whose count has stayed at zero, so an upload arriving in that window can revive it.

Perceptual hashes find resized or recompressed copies, which helps moderation block known bad images at upload, before any model runs. They give false matches, so use them to flag and review, never to merge two users' files automatically.

Be careful deduplicating across accounts. If an upload finishes suspiciously fast, or the response differs, a user can learn that someone else already holds that file. Keep metadata, permissions and URLs strictly per user. The storage saved across strangers is often small, so deduplicating within one account is a reasonable stopping point.
:::

:::depth Senior | Takedowns that actually take down | Long caching and fast removal pull against each other.
To remove an image: set its state to rejected, so the origin stops serving it. Then delete the variants and purge the CDN. Tag every response with the image ID, a surrogate key, so one purge removes all sizes and formats.

Order matters. Purging first lets the next request refill the cache from an origin that still says yes.

A purge can fail or take minutes across providers. Record it as a job, retry it, and verify by fetching the URL from several regions. A copy already in someone's browser stays there, so say so, and do not promise instant removal.

For user deletion, remove the original too, including its replicas and backups on their schedule. For illegal content, law may require you to preserve the file instead, in a locked store with restricted access. Those are two different flows with different permissions and audit needs, so do not build one "delete" button for both.
:::

:::depth Senior | Backfills without hurting uploads | A new size means billions of old images.
At 100 million a day, one year of history is over 36 billion images. Regenerating them at 1,000 a second takes more than a year.

So never reprocess history through the same queue as live uploads. Use a separate low-priority queue with its own worker pool and a rate limit, record progress in checkpoints so a restart resumes, and pause it automatically when live lag grows. Start with the most recently viewed images.

Old originals may sit in a cheaper storage class with retrieval fees, which a full backfill pays on every object.

Often you should not backfill at all. The on-request path already creates a missing size the first time someone needs it, and only for images that are still viewed. Switch the client to the new URL, watch the miss rate, and roll the change out gradually so misses do not all arrive on one day.
:::
