Hundreds of millions of posts a day, a few of which are illegal and many of which are merely borderline. You cannot run your best model or a human on everything, so the design is about deciding what deserves the expensive check, and who has to wait for it.

> **The answer in 30 seconds.** Run a cascade: hash matching for known illegal content, then cheap rules, then classifiers, then humans for what is still unclear. Turn model scores into actions through versioned regional policy. Make low-trust users wait for the checks, let trusted users publish first, and never let a failure mean "allow".

## Functional requirements

1. Check text, images, audio and video, plus user reports.
2. Decide to allow, remove, restrict by region or send to review.
3. Give reviewers a prioritized queue, and users an appeal.
4. Record why each action was taken.
5. Block re-uploads of content already judged.

**Out of scope:** training the models in detail, account security and the content policy itself.

**Ask before designing:** which content must be checked before anyone sees it, how many human reviewers exist, and which legal regimes apply?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Known child abuse material | Never served | A blocking hash check before publish |
| Text latency | Under 100 ms p99 for the inline check | Rules and a small model inline |
| Media latency | Image under 5 s, video first pass under 30 s | Queues and GPU workers |
| Recall | Over 99.5% child abuse material, over 95% hate speech | Low thresholds that hide and escalate |
| Fairness | At least 95% of automatic removals upheld on audit | Humans for the unsure middle |
| Explainability | Every action traceable | Policy and model versions on each decision |

## Capacity estimates

Take 500 million text posts, 100 million images and 10 million videos a day, a 2x peak and 15,000 reviewers.

| Estimate | Working | So what |
|---|---|---|
| Rates | About 6K texts, 1.2K images and 120 videos per second | Separate queues per type |
| Video frames | 10 sampled, all 300 for the 10% that look bad: average 39 | About 4.7K frames per second, not 36K |
| Image GPUs | (1.2K + 4.7K) × 2 / 500 per GPU = about 24 | Sampling is what makes video affordable |
| Large model on unclear text | 50M × 1 cent = 500K dollars a day | On all 500M it would be 5 million dollars |
| Review time | 5M cases / 15K people = 333 per 8 hour shift, about 86 s each before appeals | Priority order matters, and there is no slack |

Say this aloud: **cost should follow uncertainty, not volume**. Upload spikes wait in [queues](/system-design/core-concepts/17-message-queues-fundamentals) rather than overloading the GPUs.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Content | Type, author, region, visibility state, perceptual hash | `(content_id, version)` |
| Scores | One score per harm category, model version | `(content_id, version)` |
| Policy | Region, type, category, thresholds, effective date | Region and category, newest effective |
| Case | Priority, lease, reviewer, verdict | Queue, then `case_id` |
| Decision | Action, scope, policy and model versions, actor | `content_id`, append-only |
| Appeal and strike | Challenge, outcome, user penalty | User and decision |

PostgreSQL holds cases, decisions, policies and strikes. Redis holds the working queue and a cached trust score.

```sql
content  (content_id, version, author_id, state, phash,
          PRIMARY KEY (content_id, version))
policies (region, content_type, category, review_at, remove_at, scope,
          effective_from,
          UNIQUE (region, content_type, category, effective_from))
cases    (case_id PRIMARY KEY, content_id, version, queue, priority, state,
          holder, lease_until, lease_token,
          UNIQUE (content_id, version, queue))
decisions(decision_id PRIMARY KEY, content_id, version, action, scope, actor,
          policy_version, model_version, supersedes, decided_at)
strikes  (user_id, decision_id UNIQUE, weight, reversed_at)
```

An edit creates a new `version`, so a verdict on the old text never clears the new one. The unique case key turns a hundred reports of one post into one case. The unique `decision_id` on strikes stops a redelivered event striking a user twice. Plain allows are not rows here. Their scores and versions flow to an analytics store with a set retention, which keeps the case database small.

## API design

```
POST /v1/content/check      {contentId, version, type, text | mediaUrl, userId, region}
                            -> allow | block | hold | publish_then_check
POST /v1/reports            {contentId, reason}
POST /v1/cases/claim        -> case with a lease token
POST /v1/cases/{id}/verdict {action, category, leaseToken}
                            rejected if the lease moved on
POST /v1/appeals            {decisionId}
```

Checks are keyed by `content_id` and version, so a retry returns the same answer and an edited post is checked again.

## High-level design

### Check before publishing, or after?

| | Before publish | After publish |
|---|---|---|
| Harmful content seen | Never, if caught | Briefly |
| User waits | Seconds for media | Not at all |
| Capacity problem | Delays every upload | Grows a backlog |
| Choose it for | New or risky accounts | Accounts with a clean history |

**My advice:** mix them by trust, with two checks that nobody skips: the known-content hash for media and the fast inline check for text.

| Author | Text | Image and video |
|---|---|---|
| Trusted | Inline check, publish | Hash check, publish, classify after |
| New or low trust | Hold if unclear | Hash check, hold for the first pass |

### Draw this

```board
group green Blocking checks: upload gate
group purple Scoring: queues models

upload [0,0] white: Upload service | extracts media, text
gate [1,0] green: Inline gate | hash and keyword | trust check
queues [2,0] purple: Queue per type | text, image, video
models [3,0] blue: Classifier workers | GPU models, speech | LLM if unclear

evidence [1,1] red: Evidence store | restricted access | legal reporting
review [2,1] yellow: Review queue | priority and lease
policy [3,1] green: Policy engine | region thresholds | versioned

db [3,2] yellow: PostgreSQL | cases, decisions | strikes
people [2,2] white: Reviewers | specialists, appeals
events [3,3] purple: Decision log | from an outbox | notify, retrain

upload -> gate
gate -> queues
queues -> models
gate !> evidence
models -> policy: scores
policy -> review
review -> people
people -> db
policy -> db
db ..> events
```

Build it up on a real whiteboard in this order:

1. **Known and obvious:** hash and keyword checks at upload.
2. **Unknown:** queues and classifiers per content type.
3. **Judgement:** policy thresholds and a human queue.
4. **Mistakes:** appeals, audits, rollback and retraining.

### One upload, end to end

A new account posts a video.

1. The upload service stores the file, not yet visible, and computes perceptual hashes.
2. The inline gate matches the hashes against the known list and reads the author's trust. Trust is low, so the video is held.
3. A job goes to the video queue. A worker scores 10 frames and runs speech to text on the audio.
4. The policy engine reads the thresholds for the region. One category lands in the unclear band.
5. A case is opened with a priority. A reviewer claims it, watches and decides.
6. One transaction writes the decision, the new visibility state and an outbox event.
7. The event notifies the author, adds any strike, and publishes the hashes so copies are caught.

## Deep dives

### How does the cascade work for each type?

**The obvious approach** sends every item to the best model. At a cent a call, 610 million items is about 6 million dollars a day, and video frames alone would multiply it.

**Instead**, each type settles most items at the cheapest layer that can:

| Type | Cheap first | Then | Last |
|---|---|---|---|
| Text | Normalize tricks, match blocklists | Small transformer | Large model on scores 0.3 to 0.9 |
| Image | Perceptual hash | Image classifiers, text read from the image | Human |
| Video | Hash | 10 sampled frames, speech to text | All frames if flagged, then human |

Normalizing means folding look-alike characters, removing zero-width ones and undoing number-for-letter swaps before matching. A [Bloom filter](/system-design/core-concepts/26-bloom-filter) can speed up list lookups, but a hit must be confirmed against the real list before anything is removed.

Text read from images goes back through the text path, or memes walk straight past you. Workers batch 32 texts per model call, about 50 ms a batch or 640 texts a second per GPU, so roughly 19 GPUs cover the text peak.

**What fails next:** sampling misses a harmful clip of a few seconds. Sample more densely for risky accounts, scan the rest later at low priority, and admit the gap. That later scan is a backlog of its own, outside the 30 second promise.

### How do you handle known illegal material?

**The obvious approach** compares a cryptographic hash of the file. Change one pixel or re-save the image and the hash is completely different.

**Instead**, use a perceptual hash (PhotoDNA or similar), which survives resizing and recompression. Keep a replica of the hash list in memory on the ingest nodes, so the check takes under 10 ms and needs no network. A match blocks the file, preserves it in a tightly restricted store and starts the legally required report. No ordinary reviewer or log ever gets a copy.

If the hash service is unreachable, keep matching against the local replica. If even that is unusable, **hold uploads**. This is the one place where availability loses.

New material has no hash. A classifier hides and escalates it to specialists on a low threshold, because a false alarm costs far less than a miss. A confirmed case adds its hash to the list.

**What fails next** is a stale replica. Version the list, and alert when any ingest node is behind.

### How do scores become actions?

**The obvious approach** puts `if score > 0.9` in the worker code. Laws differ by country, thresholds change weekly, and months later nobody can say which rule removed a post.

**Instead**, models output probabilities and a policy table turns them into actions by region, content type and category. A reasonable starting point:

| Category | Hide or remove at | Review from | Severity |
|---|---|---|---|
| Child abuse signals | 0.5, hide and escalate | Same | 1000 |
| Violence | 0.9 | 0.3 | 100 |
| Hate speech | 0.9 | 0.3 | 50 |
| Nudity | 0.85 | 0.3 | 30 |
| Spam | 0.8 | 0.3 | 10 |

Never edit a policy row. Add a new one with an effective date, and store its version on every decision. Then you can answer "why was this removed?" and test a new threshold on past scores before applying it.

Each version of a post moves between a few visibility states:

```diagram
held --pass--> visible --unclear--> limited --violates--> removed
                  ^                    |                     |
                  +------cleared-------+----appeal upheld----+
```

A held item that fails its checks goes straight to removed.

**The trap is ordering.** A slow model result can arrive after a human has already decided. Automatic writes must be conditional: change the state only if no human decision exists for this version. And a removal must reach what serves the content, so the feed checks the visibility state and you purge the CDN.

**Also decide what "held" means to the author.** Show them their own post with a pending note, so a slow queue does not look like a lost upload and trigger a second one. Give every hold a deadline by category. When it passes, raise the priority instead of releasing the item.

### How does the review queue stay sane?

**The obvious approach** works first in, first out. A spreading violent video waits behind thousands of spam posts.

**Instead**, order by `severity × reach × time sensitivity`, and have a background job raise the score of old cases so minor ones do not starve. Keep separate queues per category and language, so people see only what they are trained for. High-severity content stays hidden while it waits. Lower severity can stay visible with limited distribution.

Redis sorted sets suggest the next case. PostgreSQL grants it:

```sql
UPDATE cases
   SET holder = :reviewer, lease_until = now() + interval '15 minutes',
       lease_token = lease_token + 1
 WHERE case_id = :suggested AND state = 'open'
   AND (lease_until IS NULL OR lease_until < now())
RETURNING lease_token;
```

Two reviewers cannot both get it. A verdict is accepted only with the current token, so someone returning from a long break cannot overwrite the person who took over. A lost Redis queue is rebuilt from open cases.

> The lease pattern: [Long-Running Tasks](/system-design/playbooks/durable-work-and-scheduling), and [distributed worker queue](/system-design/problems/31-distributed-worker-queue).

### What if a new model starts removing everything?

**The obvious approach** ships a better model to all traffic. A calibration slip turns 0.6 into 0.92, and legitimate posts vanish by the million before users' complaints add up.

**Instead**, run it in shadow first. Once live, send it a small share and compare the automatic removal rate per category, region and language with its baseline. At three times normal, stop acting automatically, send those decisions to review and roll back.

Then repair. Restore wrongly removed content and reverse the strikes by selecting every decision with that model version that no human confirmed. That is possible only because each decision recorded it.

**What fails next** is the review queue, which just received the flood. Sample it: confirm the error on a few hundred cases, then restore the rest in bulk.

### What breaks, and what happens next?

| Failure | What users see | How you recover |
|---|---|---|
| Classifier workers down | Media from new users stays held | Queues keep the jobs, scale and drain |
| Large model slow or down | Unclear posts from new users wait | Send to review by priority |
| One item crashes workers | That item stays held | After 3 attempts, dead-letter it to a human |
| Hash list unusable | Uploads held | Restore the replica |
| Redis lost | Reviewers pause briefly | Rebuild queues from open cases |
| Event log down | Late notices and strikes | The outbox holds events |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Cascade | Affordable accuracy | Anything a cheap layer passes is rarely re-examined |
| Trust-based publishing | No delay for most users | Brief exposure if a trusted account turns |
| Frame sampling | Far fewer GPUs | Short clips can slip through |
| Low thresholds that hide | High recall on severe harm | More reviewer work and some wrong hides |
| Regional policy | Legal compliance | Many rules to test and audit |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Send everything to an LLM" | Price it, then show what only the unclear share costs |
| "The model decides" | The model scores, a versioned policy decides |
| "If moderation is down, publish anyway" | Say per content type and risk what is held |
| "Humans review flagged content" | Give the arrival rate, the capacity and the order |
| "Delete the removed content" | Keep evidence and an audit trail under strict access and retention |

**How deep to go:** with one to two years of experience, a cascade with queues and a human fallback is a strong answer. Senior candidates are expected to cover trust tiers, policy versioning, backlog and rollback.

## 60-second recall

- **Cascade:** hash, rules, classifier, large model, human.
- **Publish:** trusted after, new before, hash check for all media.
- **Action:** score plus regional, versioned policy.
- **Queue:** priority with aging, atomic lease.
- **Failure:** hold or review, never silently allow.
- **Numbers:** 610M items a day, 5M reviews, 86 seconds each.
- **Line to remember:** the model gives a number, you decide what it means.

:::depth Senior | A harmful video going viral | Judge it once, then block every copy.
Re-uploads are often cropped, recolored, mirrored or re-encoded to dodge exact matching.

After one confirmed verdict, publish the perceptual hashes of its frames and its audio to every ingest node. A few matching frames in order, or a matching audio track, is enough to hold a new upload. For harder edits, compare embeddings with a nearest-neighbour search and send near matches to review rather than removing blindly, because news reports and commentary often contain the same footage.

Also search what is **already posted**, not only new uploads. Every copy that arrived before the verdict is still live, so store hashes for all content and run a lookup when a new one is added.

Track how long it takes for a new hash to reach every region, because that delay is your exposure window. A viral item also multiplies reports, so make sure they attach to one case instead of creating thousands.
:::

:::depth Senior | When the review backlog passes two days | Choose what to skip before the queue chooses for you.
The arithmetic is unforgiving. With 5 million cases and 15,000 reviewers at 86 seconds each, a 10% surge leaves 500,000 cases over at the end of the day, and nothing absorbs them.

Alert on the age of the oldest case per severity, not only the queue length.

- Group near-identical items so one verdict closes all of them.
- Narrow the review band for low-severity categories, for example reviewing spam only from 0.6, and accept more automatic allows.
- Pause low-priority rescans.
- Move trained reviewers from other queues, respecting language and clearance.

Write these steps down in advance, with who may trigger each, and record when they were active.

Do not loosen anything for the most severe categories. Reviewer wellbeing is a real constraint: limit exposure to graphic material, blur by default, mute audio until asked, and rotate people. Reviewers who burn out decide worse, which shows up later as overturned appeals.
:::

:::depth Senior | Trust scores get farmed | A good history is something an attacker can manufacture.
Spammers post harmless content for weeks, then use the trust they earned.

Make trust slow to rise and fast to fall. A single confirmed strike drops it at once, and unusual behaviour such as a new device, a login from a new country or a burst of links lowers it too. A trusted account posting at ten times its usual rate should lose post-publish privileges until someone looks. Weigh stolen accounts too: the history belongs to the real owner, and the behaviour does not.

The score cached in Redis is a speed aid. Strikes and verdicts are durable in PostgreSQL, and the score is rebuilt from them. If the cache is unavailable, treat the author as untrusted.

Reports need the same suspicion. A group can mass-report a post to get it hidden, so reports should raise priority, weighted by how often that reporter has been right, and never remove anything by themselves.
:::

:::depth Staff | Appeals and audits as a measuring instrument | They are the only way to learn what you got wrong.
An appeal goes to a different reviewer, and an upheld appeal restores the content and removes the strike. With 1 million appeals a day on top of 5 million cases, the 86 seconds drop to about 72.

Appeals only reveal wrong **removals**, and only from people who bother. To find misses, audit a random sample of allowed content. Without it you cannot estimate recall at all. Because harm is rare, a purely random sample finds little, so sample more heavily near the thresholds and reweight the result.

Mix known cases into reviewer queues too, so you can measure reviewer accuracy.

Label both samples back into training, and compare error rates across languages and regions. A model that is accurate on average can be badly wrong for a smaller language.

Keep records long enough for legal duties, and delete what the law requires you to delete. Decide both before launch.
:::
