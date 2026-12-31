A thumbnail is tiny, but it decides whether anyone clicks. The service behind it has to choose a good frame from a video, keep quick image jobs from waiting behind slow video jobs, and change a picture that browsers were told to cache forever.

> **The answer in 30 seconds.** Uploads trigger jobs on separate queues for video and images, each with its own workers. Video workers sample a few frames, score them and pick one. Outputs go to object storage under versioned names that never change, and a small metadata table says which version is current.

## Functional requirements

1. Make several thumbnail sizes for videos, images and documents.
2. Choose a video frame automatically.
3. Let creators override the choice.
4. Build scrub previews for the video player.

**Out of scope:** transcoding video (that is the [transcoding pipeline](/system-design/problems/60-video-transcoding-pipeline)) and deciding what appears in a feed.

**Ask before designing:** what is the mix of video and images, how soon must a thumbnail appear, and may creators change it later?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Readiness | A default thumbnail within 30 seconds | Generate at upload |
| Delivery latency | Under 50 ms at p99 from the edge | A CDN and immutable files |
| Job success | Over 99.5% | Retries and a fallback frame |
| Isolation | A video burst never delays images | Separate queues and workers |
| Correctness | A creator's choice is never overwritten by a job | A conditional update |
| Availability | 99.9% | A placeholder when generation fails |

## Capacity estimates

Take 50,000 videos and 500,000 images an hour. Assume a video job costs 8 seconds of CPU and an image job 0.2.

| Estimate | Working | So what |
|---|---|---|
| Video load | 14 jobs/s × 8 s = about 110 busy cores | 9% of jobs, 80% of the work |
| Image load | 139 jobs/s × 0.2 s = about 28 busy cores | Must not queue behind video |
| Peak | Assume 3 times the average: about 330 and 85 cores | Keep a warm pool and autoscale |
| Storage | 1.8M files an hour × 20 KB = under 1 TB a day | Not the problem |
| Delivery | 100 Gbps of 20 KB files = over 600,000 requests/s | The CDN must answer almost all |

The file count assumes six outputs per video and three per image. Say this aloud: **video is few jobs but most of the work**, so each pool scales on its own backlog.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Thumbnail | URL, size, format | `(content_id, version, variant)` |
| Current default (truth) | Current version and who chose it | Content ID |
| Candidate frame | Time in the video and score | Content ID and source version |
| Source file | The uploaded video, image or document | Object key from content ID |
| Sprite sheet and VTT | Preview frames and their times | Content ID and version |
| Job | Work for one content item | Per-type queue |

```
thumbnails (content_id, version, variant, object_key, width, height, bytes)
           PRIMARY KEY (content_id, version, variant)

defaults   (content_id PK, version, chosen_by 'auto' | 'creator',
            source_version, updated_at)

candidates (content_id, source_version, n, at_seconds, score, phash)
           PRIMARY KEY (content_id, source_version, n)

Objects    t/{contentId}/{version}/w320.webp
           t/{contentId}/{version}/sprite_0.jpg, sprites.vtt
```

`version` is a hash of the source object's version, the recipe and the chosen frame. The same inputs give the same name, and any change gives a new one.

## API design

```
GET  /v1/content/{id}/thumbnails            -> [{variant, url, width}]
PUT  /v1/content/{id}/thumbnails/default    { candidateId | uploadId }
POST /v1/content/{id}/thumbnails/regenerate
GET  cdn/t/{id}/{version}/w320.webp
```

The image URL carries a version, so it can be cached for a year. The list call carries the current version, so it is cached only briefly. A feed should get URLs for all its items in one batched call, not one per thumbnail.

## High-level design

### Generate at upload, or on first view?

| | At upload | On first view |
|---|---|---|
| Feed load | Always ready | A slow or blank first view |
| Video frames | Fine, it runs in the background | Seconds of work while a user waits |
| Storage | Includes sizes never viewed | Only what is used |
| Choose it for | Videos, and standard sizes | Rare sizes of still images |

**My advice:** generate at upload. A thumbnail is shown the moment content appears, often dozens on one screen, and extracting a video frame inside a page request is far too slow. Documents get a third, isolated queue and pool of the same shape. For general on-demand resizing, borrow the approach from the [image processing pipeline](/system-design/problems/62-image-processing-pipeline).

### Draw this

```board
group purple Video pool: vq vw
group blue Image pool: iq iw

uploads [0,1] white: Uploads | event on completion | keyed by content ID
vq [1,0] purple: Video queue | retry, then dead letter
vw [2,0] blue: Video workers | sample and score | build sprite sheets
api [1,1] white: Thumbnail API | lists URLs | sets the default
meta [2,1] green: Metadata | current version | a person's pick wins
store [3,1] yellow: Thumb store | versioned names | written first
iq [1,2] purple: Image queue | scales on its backlog
iw [2,2] blue: Image workers | resize | WebP, AVIF, JPEG
cdn [3,2] white: CDN | immutable files | answers almost all
viewer [3,3] white: Viewer | dozens of images a page

uploads -> vq
uploads -> iq
vq -> vw
iq -> iw
vw -> store: 1 store
iw -> store
vw -> meta: 2 record
iw -> meta
api -> meta
viewer -> cdn: GET
cdn -> store: miss
```

Note the order: **store the file, then record it**. A crash in between leaves an unused file. The other order leaves a record pointing at nothing, which users see.

Build it up:

1. **One worker** that resizes on upload and stores the result.
2. **Video arrives:** split the queues and pools by type.
3. **Heavy reads:** a CDN with versioned URLs.
4. **Creator control:** a metadata record that names the current version.

### One upload, end to end

1. The upload completes, and a storage event puts a job on the queue for its type.
2. A video worker probes the file for duration and resolution.
3. It extracts a handful of frames, scores them and picks the best.
4. It resizes the winner into the standard sizes and writes them to storage.
5. It records the files, then sets the default if no person has chosen one.
6. It acknowledges the job, and queues sprite building as a lower-priority job.
7. A feed asks the API for URLs and the browser fetches them from the CDN.

## Deep dives

### Why not one queue for everything?

**The obvious approach** is one queue and one pool. It breaks as soon as videos arrive in a burst. A thousand video jobs ahead of an image are 8,000 core-seconds, so on 140 cores a 200 ms image job waits about a minute, twice your target.

**Instead**, give each type its own queue and pool. Each scales on its own backlog, fails on its own, and can use a different machine shape: video wants CPU and local disk, images want memory.

Scale on the **age of the oldest job**, not CPU. A worker pulling from a queue is busy whether the backlog is ten jobs or a million.

Acknowledge a job only after its files and rows are written. A crashed worker's job then reappears after the visibility timeout, and a worker on a long video must keep extending that timeout, or a second worker starts the same job. Running twice is harmless here because both write the same names.

**What fails next:** one account bulk-imports 100,000 videos and everyone else waits. Put interactive uploads and bulk imports on separate priority lanes, and cap jobs per account. See [queues](/system-design/core-concepts/17-message-queues-fundamentals).

### How do you pick a good video frame?

**The obvious approach** takes the first frame. It is often black or a title card.

**Instead**, sample about five points spread through the video, such as 10%, 30%, 50%, 70% and 90%:

```
for t in [0.1, 0.3, 0.5, 0.7, 0.9] × duration:
    ffmpeg -ss t -i source -frames:v 1 frame.png
```

Seek **before** opening the input (`-ss` ahead of `-i`). FFmpeg jumps to the keyframe just before your point and decodes only from there. Placed after the input, it decodes everything up to that point, which on a long video wrecks your time budget. Reading the source over HTTP range requests also avoids downloading gigabytes to take five pictures.

Then score each candidate with cheap checks first:

| Check | Rejects |
|---|---|
| Average brightness | Black or blown-out frames |
| Variance of pixel values | Flat colour cards |
| Edge sharpness | Motion blur |
| Face present and large enough | Nothing, but raises the score |

Drop near-identical candidates using a perceptual hash, so a creator sees five different choices. A model can rank what remains, but keep a fallback: if scoring fails, take the middle frame and ship it.

**What fails next:** a damaged section or an odd codec. Try a neighbouring timestamp. If nothing decodes, mark the job failed and show a placeholder. A 4K or 8K source can also exhaust memory, so downscale in the same FFmpeg filter chain and cap worker memory.

### How are the sizes and formats produced?

**The obvious approach** runs one job per size and format, each downloading and decoding the source again. Six outputs cost six decodes, and they can end up from slightly different frames.

**Instead**, decode once and fan out in memory:

- Crop to the target aspect ratio around the face or focal point, then resize. A vertical phone video needs this, or it gets stretched or heavily letterboxed.
- Resize from the largest size downwards, and never upscale a small source.
- Encode WebP and a JPEG fallback now. Add AVIF for popular items, since it costs much more CPU for the bytes it saves.
- Put the format in the URL, such as `w320.webp`, so the CDN never has to vary on a request header.

Write every output before recording any of them. A record then always points at a complete set, and a browser never finds a missing size.

**What fails next:** a new device layout needs a size you never made. Produce it on first request from the largest stored thumbnail, which is far cheaper than reopening the video.

### What powers the preview when you scrub?

**The obvious approach** makes a separate image every 10 seconds. A two-hour video is 720 images and, as the viewer drags, hundreds of requests.

**Instead**, shrink each frame to 160 × 90 and tile them into a **sprite sheet**. A 10 × 10 sheet is 1600 × 900 and covers about 17 minutes, so two hours needs 8 sheets. A small WebVTT text file maps each time range to a rectangle:

```
00:00:10.000 --> 00:00:20.000
sprite_0.jpg#xywh=160,0,160,90
```

The player downloads the VTT once, then draws the right rectangle as the pointer moves.

Make all sheets in one decoding pass, not one seek per frame. Exact timing does not matter much here, so decoding only keyframes is a large saving when they are frequent enough.

**What fails next:** this pass reads the whole file and can take minutes for a film, far past the 30 second target. That is why it is a separate, lower-priority job. The player works without previews until it finishes.

### How do you change a thumbnail cached for a year?

**The obvious approach** overwrites `default.webp` and purges the CDN. A purge does not reach browser caches, so some viewers keep the old picture for a year while others see the new one.

**Instead**, never change a file. Publish a **new URL**:

- **A retry** of the same job computes the same version and names, and leaves any file already written as it is.
- **A new recipe or a creator's choice** gives a new version.
- **Old files** are deleted later, after pages have moved on.

The record that points at the current version is not immutable, so delete its cache entry on change and give it a short lifetime in case the delete is missed. See [caching and invalidation](/system-design/core-concepts/12-caching-patterns-and-invalidation).

**What fails next:** storage grows with every version. A cleanup job removes versions that were replaced longer ago than any page could hold them, say 30 days. Count from the day a version was replaced, not the day it was made. An old link then fails, which is why pages should fetch URLs from the API rather than store them.

### What if the creator and the machine race?

**The obvious approach** has the worker set the default when it finishes. A creator who uploaded a custom picture in the meantime loses it.

```diagram
time   creator                     worker (started at upload)
  │                                extracting frames ...
  │    picks custom image
  │    default = v9 (creator)      scoring ...
  │                                done, wants default = v3 (auto)
  ▼                                refused: a person has chosen
```

**Instead**, store who set the default and make the worker's write conditional:

```sql
INSERT INTO defaults (content_id, version, chosen_by, source_version)
VALUES (:id, :v, 'auto', :src)
ON CONFLICT (content_id) DO UPDATE
   SET version = :v, source_version = :src
 WHERE defaults.chosen_by = 'auto'
   AND defaults.source_version <= :src;
```

The last line handles a second race: the video was replaced, and the job for the old file finishes late. It assumes source versions only increase.

Checking first and writing second does not work, because the creator can act between the two. One statement does. This is a small detail interviewers remember.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Video worker crashes | Thumbnail a little late | Job reappears, same names |
| Corrupt source | Placeholder | A few retries, then dead letter queue |
| Upload event lost | Placeholder that never changes | Sweep for content with no default |
| Scoring model down | A plainer frame | Rule-based score, then middle frame |
| Metadata database down | Feeds show cached URLs | Jobs stay unacknowledged and retry |
| CDN miss surge | Slower images | Origin shield, files are immutable |
| Object storage errors | New thumbnails delayed | Backoff, never record a file not written |

> Retries and dead letters are covered in [durable jobs](/system-design/playbooks/durable-work-and-scheduling).

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Generate at upload | Feeds load at once | Work and storage for unseen sizes |
| Separate pools by type | Images never wait behind video | More queues to size and watch |
| Versioned URLs | Year-long caching with safe changes | Old files pile up until cleaned |
| Cheap frame scoring | Fast and easy to explain | It misses what a model or person would pick |
| Sprites as a later job | The default appears fast | No scrub preview for the first few minutes |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "One queue and a pool of workers" | Separate pools, because work differs by 40 times |
| "Grab a frame at second zero" | Sample several, score, keep a fallback |
| "Overwrite the file and purge the CDN" | New version, new URL |
| "The model chooses the best thumbnail" | A creator's choice always wins, even against a late job |
| "Optimise for click rate" | Check watch time too |
| "Autoscale on CPU" | Scale on the age of the oldest job |

**How deep to go:** with one to two years of experience, separate queues, deterministic outputs and CDN delivery are a strong answer. Senior candidates are expected to raise versioned URLs and the override race.

## 60-second recall

- **Shape:** per-type queues and workers, object storage, metadata pointer, CDN.
- **Numbers:** video is 9% of jobs and 80% of work.
- **Frames:** seek before input, sample, score, fall back to the middle.
- **Scrubbing:** sprite sheets plus a WebVTT map.
- **Updates:** immutable files, versioned URLs.
- **Override:** a person's choice beats the worker, in one conditional write.
- **Order:** store the file, then record it.

:::depth Senior | Testing which thumbnail wins | The picture with the most clicks can be the worst one.
Assign each viewer by hashing viewer ID with experiment ID, so they see the same picture on every visit and on every device where they are signed in. No assignment needs storing.

The list API then returns a different URL per viewer, so that response can no longer be cached by content alone. The image files themselves stay fully cacheable, since each variant has its own URL. Cache the experiment definition and compute the choice in the service.

Log an impression when the picture is actually on screen, not when the URL is sent.

Judge the winner by watch time per impression as well as clicks, or you reward the most misleading image. Decide the sample size before starting. Checking every hour and stopping at the first "significant" result finds winners that are noise.

When the test ends, promote the winner through the same conditional write. It counts as a creator's decision only if the creator asked for the test.
:::

:::depth Senior | Animated previews, only where they pay | A short clip costs far more than a still.
An animated preview needs several seconds decoded and re-encoded, and the file is many times larger than a still, so every hover costs bandwidth. Assume a 300 KB preview against a 20 KB still: playing it on even one view in ten more than doubles the bytes for that item.

Generate them only for content that already gets traffic, such as the most viewed tenth, triggered by a view threshold. Pick two or three short segments from different parts of the video, avoiding the intro.

Prefer a short muted video or animated WebP over GIF, which is large and limited to 256 colours per frame. Load the preview only on hover or when the item is in view, and never let it delay the still.

It is a new file under the same versioning scheme. If the source changes, the preview must be rebuilt too, or a hover shows the old video.
:::

:::depth Senior | Documents are the risky input | An office file renderer is a large piece of code reading untrusted data.
Thumbnailing a PDF or slide deck means running a complex renderer. Such files can fetch remote resources, consume all memory or exploit the parser.

Run document workers in their own isolated pool with no outbound network, a read-only file system apart from a scratch directory, a time limit and a memory limit. Start a fresh sandbox per job, so one file cannot affect the next. Render only the first page, at a fixed maximum size, because a page can declare itself metres wide.

Keeping them separate also means a flood of huge PDFs cannot starve images or video. Patch the renderer quickly, since it is the most likely way in.

If rendering fails, a generic file-type icon is a perfectly good result, and much better than retrying a hostile file. Remember that a thumbnail leaks content: give a private document's thumbnail the same access check as the document, using signed URLs.
:::

:::depth Staff | Regenerating a billion thumbnails | A recipe change should not become an outage.
A new size or better scorer tempts you to reprocess everything. At an assumed 8 CPU-seconds per video, a billion videos is 8 billion core-seconds, or about 9 days on 10,000 cores. Check that number before agreeing.

Do it lazily where you can: new recipe for new uploads, and regenerate old items when they are next viewed, serving the old version meanwhile.

If you must backfill, use a separate queue with a rate limit and checkpoints, starting with the most viewed. Old sources may be in cold storage with retrieval delays and fees. Where only a new size is needed, resize from the largest stored thumbnail instead of reopening the video.

Keep the old version until the new one is recorded, so there is never a gap. Do not replace thumbnails a creator chose, and roll out gradually so you can compare click and watch behaviour before continuing. If the new recipe looks worse, repoint to the old versions, which still exist.
:::
