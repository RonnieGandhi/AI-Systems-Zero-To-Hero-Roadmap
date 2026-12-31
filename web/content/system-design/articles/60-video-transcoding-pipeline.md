One upload becomes hundreds of small encoding jobs that must all succeed, in any order, on machines that can vanish, and only then may the video appear. It is a distributed job system where each job is expensive and one missing piece ruins the result.

> **The answer in 30 seconds.** Upload straight to object storage. A workflow probes the file, cuts it at keyframes into short segments, encodes each segment and resolution as its own retryable task, and encodes audio separately. When every output is present and checked, publish the manifest last. Encode the cheap codec for everything and the expensive ones only for videos people watch.

## Functional requirements

1. Upload videos in common formats, with resume.
2. Produce several resolutions, packaged for adaptive streaming (HLS and DASH).
3. Generate thumbnails.
4. Show processing status and progress.
5. Let priority uploads jump the queue.

**Out of scope:** [live streams](/system-design/problems/61-live-streaming-platform) and recommendations. Treat subtitles, moderation and DRM as extra steps in the same workflow.

**Ask before designing:** how long are the videos, how soon must they be playable, and which codecs do the players need?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Turnaround | A 10-minute video ready within 30 minutes | Parallel work on short segments |
| Durability | An original is never lost | Replicated object storage |
| Reliability | Over 99.5% of valid videos finish after retries | State and retries per task |
| Visibility | A half-processed video is never playable | Publish the manifest last |
| Scale | 10,000 uploads an hour | Queues and stateless workers |
| Fairness | Priority never starves normal uploads | Reserved capacity and aging |

## Capacity estimates

Take 10,000 uploads an hour, each 10 minutes and 1 GB, and assume a full H.264 set of six resolutions costs 2 core-hours.

| Estimate | Working | So what |
|---|---|---|
| Originals | 240,000 videos × 1 GB = 240 TB a day | Bytes must never pass through your API servers |
| Outputs | Assume at most 3 × the originals = 720 TB a day | Lifecycle rules are part of the design |
| Compute | 240,000 × 2 core-hours = 480,000 a day | About 20,000 busy cores, so use interruptible machines |
| Tasks | 6 resolutions × 60 ten-second segments = 360 a video, 1,000 a second | About 20 core-seconds each |
| Time with 40 cores | 7,200 core-seconds ÷ 40 = 3 minutes | Against 20 minutes or more unsplit, one core per resolution |

A two-hour film is 4,320 tasks. On 40 cores that takes 36 minutes, on 400 under 4. Say this aloud: **give each video parallelism in proportion to its length.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Video (truth) | Owner, status, priority, encoding version, manifest URL | Video ID |
| Original | The uploaded bytes, never changed | Object key from video ID |
| Task | Attempt, state, heartbeat, output key | `(video, version, rendition, segment)` |
| Workflow run | Which steps are done | Video ID and version |
| Rendition segment | A few seconds of encoded video | Object storage path |

Paths carry the version, so a re-encode never overwrites something a player may have cached:

```
videos (video_id PK, creator_id, status, priority, version,
        duration_s, width, height, manifest_url, error)
tasks  (video_id, version, rendition, segment,  -- PK
        state, attempt, lease_until, output_key, error)

originals/{video_id}/source                           kept, replicated
scratch/{video_id}/{version}/src/seg_005.mp4          expires in 7 days
out/{video_id}/{version}/h264_720p/seg_005.m4s        immutable
out/{video_id}/{version}/master.m3u8                  written last
```

`status` moves `uploaded → probing → transcoding → packaging → ready`, or to `failed`.

## API design

```
POST /v1/uploads                  -> videoId, uploadId, presigned part URLs
POST /v1/uploads/{id}/complete
GET  /v1/videos/{id}              -> status, tasks done and total, manifestUrl
POST /v1/videos/{id}/retry        reruns only the failed tasks
```

Resumable upload and publication are the same problem as any [large payload](/system-design/playbooks/large-payload-lifecycle). Storage events are delivered at least once, so use the video ID and version as the workflow ID and refuse duplicates. A second event then starts nothing.

## High-level design

### One job per video, or one per segment?

| | One worker per resolution | One task per segment and resolution |
|---|---|---|
| Time to finish | Grows with video length | Depends on how many workers you add |
| A crash loses | The whole encode | A few seconds of video |
| Coordination | Almost none | Hundreds of tasks to track and join |
| Stitching risks | None | Audio gaps, uneven quality at joins |
| Choose it for | Short clips | Anything long, or a tight deadline |

**My advice:** split into segments. It is the design that survives a two-hour upload and cheap, interruptible machines. Mention that a 30-second clip is not worth splitting.

### Draw this

```board
group blue Control: flow db
group green Delivery: cdn out

user [0,0] white: Uploader | multipart upload | presigned URLs
orig [1,0] yellow: Originals | object storage | never changed
flow [2,0] blue: Workflow | probe, split, join | publishes manifest last
db [3,0] green: Video database | status and progress | truth for readers
queue [2,1] purple: Task queues | CPU and GPU | priority with aging
cdn [0,2] white: CDN | long cache for segments
out [1,2] yellow: Renditions | segments + manifests | versioned paths
workers [2,2] blue: Encode workers | FFmpeg, sandboxed | safe to kill

user -> orig: PUT
orig ..> flow: event
flow -> db: state
flow -> queue: tasks
queue -> workers: pull
orig -> workers: read source
workers -> out: write
cdn -> out: miss
workers ..> flow: done
```

Build it up:

1. **One worker** running FFmpeg.
2. **A queue** with many workers.
3. **Segments**, so a long video runs in parallel.
4. **A workflow** that joins them and publishes.

### One upload, end to end

1. The creator asks for an upload, then sends the parts straight to object storage and completes it.
2. A storage event starts the workflow for that video and version.
3. **Probe** reads duration, resolution, codecs and audio tracks, and rejects garbage early.
4. **Split** cuts the video stream at keyframes into about 10 second pieces without re-encoding.
5. The workflow creates one task per piece and resolution, plus one audio task and one thumbnail task.
6. Workers lease tasks, encode, write the output and report done.
7. When the set is complete, **package** writes the playlists and checks durations and sync.
8. The master manifest is written last, and only then does the database say `ready`.

## Deep dives

### How do you know every task finished?

```diagram
┌───────┐    ┌───────┐    ┌────────────────┐    ┌─────────┐    ┌──────────┐
│ Probe │───▶│ Split │───▶│ Video tasks    │───▶│ Package │───▶│ Publish  │
└───┬───┘    └───────┘    │ 60 x 6 = 360   │    │ + check │    │ manifest │
    │                     └────────────────┘    └────▲────┘    └──────────┘
    │                     ┌────────────────┐         │
    └────────────────────▶│ Audio, 1 task  │─────────┘
                          │ for whole file │
                          └────────────────┘
```

**The obvious approach** keeps a counter and starts packaging when it reaches 360. It breaks on the first redelivery: one completion counted twice, and packaging starts with a hole in the video.

**Instead**, record completion per task and ask whether any task is still open:

```sql
UPDATE tasks SET state = 'done', output_key = :key
 WHERE video_id = :v AND version = :ver
   AND rendition = :r AND segment = :s AND state <> 'done';
-- commit, then in a new transaction:
UPDATE videos SET status = 'packaging'
 WHERE video_id = :v AND version = :ver AND status = 'transcoding'
   AND NOT EXISTS (SELECT 1 FROM tasks
        WHERE video_id = :v AND version = :ver AND state <> 'done');
```

The check must come after the commit. If it ran inside the same transaction, the last two workers could each see the other's task as open, and nobody would start packaging. Checked afterwards, whoever commits last sees everything. If two see it, the condition on `status` lets only one win. A crash between the two steps is caught by a sweeper that reruns the second statement.

A workflow engine such as [Temporal](/system-design/technologies/temporal-for-durable-workflows) gives you this join, plus retries, backoff and heartbeats. Plain Kafka consumers have no way to express "wait for all".

**What fails next:** the engine has limits. Temporal caps the event history of one workflow (50 MB or 51,200 events) and, by default, 2,000 pending activities. A two-hour film with 4,320 tasks cannot all be pending at once, and its history passes the warning level. Start one child workflow per resolution and send its segments in windows.

### Where do you cut?

**The obvious approach** cuts every 10 seconds exactly. Video is stored as full pictures (keyframes) followed by frames that only describe changes, so a cut in between gives a segment that cannot be decoded without its neighbour.

**Instead:**

1. **Split the source without re-encoding**, at its existing keyframes. Pieces are cut at the first keyframe after each 10 second mark, so lengths vary. A source with keyframes a minute apart needs a re-encoding pass first.
2. **Force identical keyframe times in every output resolution**, for example one every 2 seconds from the start of the segment. A player switches quality at these points, and misaligned ones cause stutters.
3. **Give each output its real start time.** Each task sees a file starting at zero, so shift its timestamps by the offset the split step recorded, not by `index × 10`.
4. **Encode audio once, over the whole file.** Encoding it in pieces leaves tiny gaps or clicks at every join, because audio encoders add padding.

```
ffmpeg -i seg_005.mp4 -an -vf scale=-2:720 -c:v libx264 \
  -crf 23 -maxrate 3M -bufsize 6M \
  -force_key_frames "expr:gte(t,n_forced*2)" -sc_threshold 0 \
  -output_ts_offset 51.2 \
  -movflags +frag_keyframe+empty_moov+default_base_moof \
  -f mp4 seg_005.m4s
```

In a real package the initialisation header is split out once per rendition. Cap the ladder at the source resolution, since upscaling a 480p upload to 1080p spends money to add nothing.

**What fails next:** files that lie. Variable frame rates, rotation flags and audio that starts later than video all shift sync at joins. Normalise these at probe time and compare output duration with the source before publishing.

### What happens when a task fails?

**The obvious approach** retries the job three times. That treats a reclaimed machine and a corrupt file as the same thing.

**Separate them.** A reclaimed machine or a storage timeout should be retried with backoff, many times if needed. A file that crashes the decoder will crash it every time, so fail the video fast and tell the creator. FFmpeg parses hostile input, so run it sandboxed with memory, CPU and time limits, and no network beyond storage.

A worker holds a lease it renews by heartbeat. A missed heartbeat does not prove the worker is dead: it may be paused, and finish after its replacement. So make late writes harmless:

- Write each output with "create only if absent" (`If-None-Match: *` on S3). The first complete object wins, and it never changes afterwards.
- A retry that finds the object present validates it and marks the task done.
- If an output is present but bad, do not overwrite it. Raise the encoding version and rebuild.

This gives at-least-once execution with a single visible result, not exactly-once execution. [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects) is the property you are relying on.

**Publish last.** Write every segment, verify durations and audio sync, then write the master manifest. Until that file exists, the video does not.

**What fails next:** a bad encoder release produces broken output that passes duration checks. Stamp the encoder version on every task, sample perceptual quality, roll new versions out to a small share of uploads first, and keep originals so anything can be rebuilt.

### Who runs next when the queue is deep?

**The obvious approach** is one first-in, first-out queue. A two-hour upload drops 4,320 tasks in front of everyone, and a 30 second clip behind it waits.

**Instead**, keep separate queues for CPU and GPU work, and order each by a score. One simple rule gives priority and aging together:

```
score = enqueued_at - boost          take the lowest score first
boost = 600 s for priority uploads, 0 for normal ones
```

A priority task jumps the line by 10 minutes, but a normal task that has waited longer than that still goes first. Nothing can starve.

Also cap the tasks one video may run at once, in proportion to its length, so one film cannot take the whole fleet. Reserve a slice of workers for priority and short videos.

Scale the fleet on the **age of the oldest task**, not on CPU use. Busy encoders sit at full CPU whether the backlog is a minute or a day.

> When demand beats capacity, degrade on purpose: see [Backpressure](/system-design/core-concepts/37-backpressure-and-load-shedding). Here that means publishing a short H.264 ladder now and filling in the rest later.

### Which videos get the expensive codecs?

**The obvious approach** encodes H.264, H.265 and AV1 for every upload. Most uploads are barely watched, so most of that compute buys nothing.

H.265 and AV1 give smaller files at the same quality, so they cut delivery cost, but encoding them is far slower and usually wants specialised hardware. Give every video H.264 at once, and queue a better codec when views cross a threshold.

Work the break-even. Assume a view delivers 150 MB, delivery costs $0.05 per GB, and the new codec saves 30%. One view saves about $0.0023. If the extra encode costs $0.50, it pays for itself near 220 views, so a threshold of a few thousand leaves a wide margin.

**The trap:** hardware encoders differ. Many GPUs can decode AV1 but not encode it, so check the instance type before sizing that pool. And players that cannot decode the new codec still need H.264, so you add storage rather than replace it.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Spot machine reclaimed | Nothing | Lease expires, another worker takes the task |
| Corrupt or hostile upload | "Processing failed" with a reason | Fail fast, no retries, keep it for inspection |
| Upload event lost | Stuck in "uploaded" | A sweeper starts workflows for completed uploads |
| Workflow service down | Progress freezes | State is persisted, runs resume |
| Traffic spike | Longer waits | Ship low rungs first, defer better codecs |
| GPU pool unavailable | No AV1 or H.265 yet | Defer them, H.264 already plays |
| Storage throttling | Tasks slow down | Backoff, spread keys, keep workers in the same region |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Split into segments | Fast finish and cheap retries | A join to track and seams to check |
| Interruptible machines | A much lower compute bill | Every task must be safe to kill |
| Workflow engine | Joins, retries and heartbeats built in | Another control plane to run |
| H.264 first, better codecs later | Videos are playable soon and cheaply | More delivery bandwidth until the upgrade |
| Publish the manifest last | Viewers never see a broken video | The slowest task sets the ready time |
| Outputs written once | Late workers cannot corrupt anything | A rebuild needs a new version and more storage |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Put the file on a queue" | The queue carries a pointer, the bytes stay in object storage |
| "Split every 10 seconds" | Split at keyframes and align outputs across resolutions |
| "Increment a counter when a task finishes" | Track completion per task, so duplicates are harmless |
| "Retry three times" | Retry machine failures, fail bad input at once |
| "Encode every format for every video" | Spend the expensive encodes where views repay them |
| "The workflow gives exactly-once encoding" | Tasks may run twice, and only one output is visible |

**How deep to go:** with one to two years of experience, direct upload, segment tasks, retries and an explicit join are a strong answer. Senior candidates are expected to raise alignment, audio and codec economics.

## 60-second recall

- **Shape:** object storage, workflow, task queues, stateless workers.
- **Split:** at keyframes, one task per segment and resolution, audio on its own.
- **Join:** a set of completed tasks, checked after commit, never a bare counter.
- **Retries:** write-once outputs, and publish the manifest last.
- **Queue:** score by arrival time minus a priority boost.
- **Cost:** H.264 for all, newer codecs for popular videos.
- **Numbers:** 240 TB a day in, about 20,000 busy cores, 360 tasks per 10-minute video.

:::depth Senior | Playable early, complete later | Readiness is a product decision, not a single flag.
Encode a low and a middle resolution first, publish a manifest listing only those, and mark the video playable. Add higher resolutions by publishing an updated master manifest.

For a 10-minute video on 40 cores this matters less, but for a two-hour film it turns a 36 minute wait into a few minutes. Low rungs are cheap, since cost grows roughly with pixel count: a 360p task is a small fraction of a 1080p one. Give them a better score in the queue so they finish first.

This needs care with caching. The master manifest now changes, so give it a short lifetime at the CDN, or publish a new URL per revision, while segments stay immutable and cached for a long time. Status becomes per rendition instead of one "ready" flag.

A player that already loaded the old manifest keeps the lower quality until it reloads, which is usually acceptable. Never remove a rendition from a manifest that players are using.
:::

:::depth Senior | Quality that does not jump at segment joins | Each chunk is encoded without knowing about its neighbours.
A two-pass encode over a whole file can move bits from calm scenes to busy ones. Independent segments cannot, so a fixed bitrate wastes bits on easy segments and starves hard ones. Viewers see quality pulse every 10 seconds.

Use a constant quality target with a maximum bitrate cap. Easy segments come out small, and hard ones are limited so players can still keep up.

Check output with a perceptual score such as VMAF against the source. Full comparison is expensive, so sample a few segments per rendition and flag any far below the rest. Run the cheap checks, duration, frame count and black frames, on everything.

Per-title tuning goes further: trial encodes of each video at several resolutions and quality levels, then picking the ladder with the best quality per bit. A flat cartoon needs far fewer bits than a grainy action film. It multiplies encode cost, so reserve it for videos whose views repay it.
:::

:::depth Senior | One set of segments for HLS and DASH | Store the media once and write two manifests.
Fragmented MP4 segments in the CMAF format can be listed by both an HLS playlist and a DASH manifest. Each rendition has one initialisation file and a run of media segments.

Compared with keeping separate transport-stream copies for HLS and MP4 copies for DASH, you store about half as much. The CDN hit rate improves too, because an Apple phone and an Android phone now request the same bytes.

With DRM, check that your target devices agree on one encryption mode. Modern players support a common one (cbcs), but some older devices only support the other (cenc), and then you are back to two encrypted copies. Encrypt at packaging time and keep keys in a licence service, never beside the segments.

Audio stays in its own renditions, listed separately in both manifests. A viewer switching language or video quality then never downloads the same audio twice, and adding a dubbed track later touches only the manifest.
:::

:::depth Staff | What breaks at ten times the uploads | Accelerator supply, then the control plane.
At 100,000 uploads an hour you need about 200,000 busy cores. No single pool of spot machines in one region should be assumed to provide that, so spread across instance types and regions, keeping each job near its source bytes. Moving 2.4 PB of originals a day between regions would cost more than it saves.

Task volume grows from 1,000 to 10,000 a second. A single relational task table now takes several writes per task, so shard it by video ID, or keep fine-grained state in the workflow system and store only video-level status and failures in the database.

Internal reads grow too. Each source segment is fetched once per resolution, so a worker that leases all six resolutions of one segment downloads it once and encodes them in one pass over the decoded frames. The cost is a bigger retry unit.

Storage lifecycle becomes a first-class cost. Move old originals to colder storage, delete renditions of unwatched videos, and regenerate them on demand.
:::
