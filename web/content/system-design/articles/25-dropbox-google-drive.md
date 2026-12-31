Syncing files sounds like upload and download until someone edits one byte of a 1 GB file, or two laptops change the same document on a plane. You must move as little data as possible and never silently lose anyone's work.

> **The answer in 30 seconds.** Cut files into chunks named by their hash and upload only the missing ones, straight to object storage. Commit a new version only if it builds on the current one. Write every change to a journal that devices read from where they left off. Push notifications are only a nudge.

## Functional requirements

1. Upload and download files up to 50 GB, with resume.
2. Sync folders across devices, including edits made offline.
3. Keep old versions and restore them.
4. Share files and folders with permissions.

**Out of scope:** live co-editing inside a document, previews and content search.

**Ask before designing:** what is the largest file and the typical one, must sync work offline, and may you share identical data between users?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Durability | Eleven nines for stored bytes | Object storage with checksums |
| No lost work | A conflicting edit is never silently overwritten | A version check on every commit |
| Scale | 500 million users, 100 billion files | Sharded metadata |
| Metadata latency | Under 200 ms at p99 | Bytes kept off the metadata path |
| Sync delay | Online devices see changes within 5 s | A push channel |
| Availability | 99.99% for downloads and metadata | Standbys per shard |

## Capacity estimates

Take an average file of 500 KB.

| Estimate | Working | So what |
|---|---|---|
| Bytes | 100 billion files × 500 KB = 50 PB | Object storage, never your app servers |
| Metadata | 100 billion × about 300 bytes = 30 TB, before versions | Too big for one database, shard it |
| Changes | 1 billion a day ≈ 12,000 a second | Modest once spread over shards |
| Connections | 50 million devices online ÷ 100,000 per server = 500 servers | The gateway tier deserves a box |
| Biggest file | 50 GB ÷ 4 MB ≈ 12,800 chunks | Resume must work per chunk |

Say this aloud: **bytes and metadata are two different systems**. Most files are a single chunk, so chunking pays for itself on the large ones.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| File | Name, parent folder, current version | Owner shard, then id or parent and name |
| Version | Ordered list of chunk hashes (the manifest) | File id and version number |
| Chunk | Immutable bytes in object storage | SHA-256 of the content |
| Chunk index | Size and reference count | Chunk hash |
| Journal entry | What changed, with a sequence number | Sync scope and sequence |

Files, versions and the journal share the owner's database shard. The chunk index is sharded by hash.

```
Owner shard (PostgreSQL)
  files    (owner_id, file_id PK, parent_id, name, content_version,
            tree_revision, deleted_at)
           UNIQUE (parent_id, name) WHERE deleted_at IS NULL
  versions (file_id, version, chunk_hashes[], size, created_by)
           PRIMARY KEY (file_id, version)
  uploads  (upload_id PK, file_id, base_version, chunk_hashes[],
            status, result_version, expires_at)
  scopes   (scope_id PK, last_seq)
  journal  (scope_id, seq, file_id, operation, version)
           PRIMARY KEY (scope_id, seq)
  shares   (file_id, user_id, role)
  outbox   (version and journal events to publish)

Chunk index shard (by hash)
  chunks   (hash PK, size, storage_key, ref_count, zero_since,
            pinned_until, state)

Object storage
  chunks/{first 2 hex chars}/{hash}/{generation}
```

The unique index is what stops two devices creating "notes.txt" in one folder at the same moment.

## API design

```
POST /v1/uploads   path, baseVersion, hashes
PUT  {presignedUrl}     one chunk, direct
POST /v1/uploads/{id}/commit
GET  /v1/changes?scope&cursor
GET  /v1/files/{id}?version=      manifest + download URLs
POST /v1/files/{id}/restore       version, baseVersion
POST /v1/files/{id}/shares        userId, role
```

The first call returns short-lived URLs only for chunks the server needs, and calling it again says what is still missing. A stale commit gets `409 VERSION_MISMATCH`. A repeated commit of the same upload returns the first result. Restore creates a new version with the old contents, so history is never rewritten.

## High-level design

### Fixed blocks or content-defined chunks?

| | Fixed 4 MB blocks | Content-defined chunks |
|---|---|---|
| Boundaries | Every 4 MB | Where a rolling hash of the content matches a pattern |
| Insert one byte at the start | Every later block changes | Usually only nearby chunks change |
| Client cost | Trivial | Rolls a hash over the whole file |
| Choose it for | Appends and in-place edits | Files that get content inserted or removed |

**My advice:** content-defined chunks, with about a 4 MB target, a 256 KB minimum and an 8 MB maximum. Fixed blocks are a respectable answer, and Dropbox has described using them. Name the insertion problem either way.

### Draw this

```board
group green Commit path: meta metadb
group blue Change hints: notify queue

agent [0,0] white: Sync agent | chunks and hashes files | works offline
meta [1,0] green: Metadata service | checks access + base version
metadb [2,0] yellow: Metadata DB | sharded by owner | files + versions + journal
store [0,1] yellow: Object store | immutable chunks by hash
notify [1,1] white: Notify gateway | "something changed"
queue [2,1] purple: Event queue | from the outbox
gc [1,2] red: Cleanup | zero refs + 48 h grace
index [2,2] yellow: Chunk index | reference count per hash

agent -> meta: save
meta -> metadb: tx
agent -> store: chunk PUT, GET
metadb ..> queue: outbox
queue ..> notify
notify ..> agent: change hint
queue ..> index
gc -> index
gc !> store: delete chunk
```

Build it in this order:

1. The split between metadata and bytes.
2. The version check on commit.
3. The journal and the sync path.
4. The chunk index for deduplication and cleanup.

### One save, end to end

1. The sync agent sees a file change from the operating system and waits for writes to settle.
2. It cuts the file into chunks, hashes each and compares with the hashes it had before.
3. It sends the new list and the base version. The metadata service checks permission and records an upload session.
4. The agent uploads the missing chunks straight to object storage and then commits.
5. One transaction bumps the file version, stores the chunk list and appends a journal entry.
6. An event goes out, and the gateway nudges the user's other devices.
7. Each device reads the journal from its cursor, fetches only the chunks it lacks, writes a temporary file and renames it into place.

## Deep dives

### How do you upload only what changed?

**The obvious approach** uploads the whole file on every save. Saving a 1 GB file ten times sends 10 GB.

**Fixed blocks help until content shifts.** Insert one byte at the start of that file and all 256 blocks of 4 MB hold different bytes, so you send the whole gigabyte again.

**Content-defined chunking** places boundaries by looking at the bytes themselves, so they move with the content:

```
h = 0;  start = 0
for i, b in enumerate(data):
    h = ((h << 1) + TABLE[b]) & MASK_64          # rolling "gear" hash
    size = i - start + 1
    if size < 256 KB:  continue
    if (h >> 42) == 0 or size == 8 MB:           # top 22 bits zero
        emit(data[start : i + 1]);  h = 0;  start = i + 1
emit what is left
```

The top 22 bits are all zero about once in 4 million positions, which gives chunks of roughly 4 MB beyond the minimum. After an insertion, the next boundary depends on nearby bytes only, so the chunks soon line up with the old ones again.

```diagram
Sync agent               Metadata                 Object store
  │  hash list           │                        │
  ├─────────────────────▶│                        │
  │  missing chunk URLs  │                        │
  │◀─────────────────────┤                        │
  │  PUT missing chunks  │                        │
  ├──────────────────────┼───────────────────────▶│
  │  commit              │                        │
  ├─────────────────────▶│                        │
  ▼                      ▼                        ▼
```

**Bytes first, metadata last.** A version nobody can download must never be visible. Sign the expected checksum into each upload URL, so the store rejects bytes that do not match the hash they are filed under. A dropped connection just means asking again which chunks are missing.

Edit 1 KB in a 100 MB file and you typically send one or two chunks, about 4 to 8 MB. Say "typically": boundaries usually realign quickly, but nothing promises exactly one changed chunk.

> Related: [Large Files](/system-design/playbooks/large-payload-lifecycle) and [Storage Types](/system-design/core-concepts/21-storage-types-block-file-object).

### Two devices edited the same file. Who wins?

**The obvious approach** is last write wins. The laptop that reconnects after a flight silently erases a day of work done on the desktop.

**Instead**, each commit says which version it started from:

```
BEGIN;
SELECT status, result_version, expires_at FROM uploads
 WHERE upload_id = :u FOR UPDATE;       -- committed? return that. expired? refuse
UPDATE files SET content_version = content_version + 1, deleted_at = NULL
 WHERE file_id = :file AND content_version = :base;    -- 0 rows: 409
INSERT INTO versions ...;
UPDATE scopes SET last_seq = last_seq + 1 WHERE scope_id = :s RETURNING last_seq;
INSERT INTO journal ...;
INSERT INTO outbox ...;
UPDATE uploads SET status = 'COMMITTED', result_version = ...;
COMMIT;
```

The first commit succeeds. The second changes no rows and gets 409. That client commits the same chunks as a new file, "report (Alice's conflicted copy)". You cannot merge arbitrary binary files, so let the person decide.

**The trap:** a commit succeeds but the reply is lost. Without the upload record, the retry looks stale and creates a bogus conflicted copy. Because the upload id and its result are saved in the same transaction, the retry gets the original answer.

Keep renames and moves on a separate `tree_revision` from content, so renaming a file on one laptop does not conflict with editing it on another. A delete racing an edit should keep the edit: restore the file, because a wrongly kept file is easy to remove again.

### How does a device that was off for a week catch up?

**The obvious approach** lists the whole tree and compares. With 100,000 files and millions of devices reconnecting each morning, most of that work finds nothing.

**Instead**, each sync scope, your own tree or a shared folder, has a **journal** with an increasing sequence number, written in the same transaction as the change. A device stores one cursor per scope and asks for everything after it, in pages. Online devices get a tiny push and then make the same call. A lost push costs some delay and no data. The queue keeps events for days and is not your history.

**One subtlety worth raising:** sequence numbers must become visible in order.

| Step | Transaction A | Transaction B | Reader at cursor 10 |
|---|---|---|---|
| 1 | Takes 11 | | |
| 2 | | Takes 12, commits | Sees 12, moves to 12 |
| 3 | Commits 11 | | Never sees 11 |

A database sequence allows exactly that. Instead, allocate from the scope's own row with `UPDATE ... RETURNING`. The row stays locked until commit, so B cannot take 12 until A has finished. It serializes writes in that folder, perhaps a few hundred commits a second, which is the price.

Expire journal entries after something like 90 days. A device with an older cursor lists the whole tree again.

**On the device**, write downloads to a temporary file, verify each hash, then rename over the old file. Save the cursor only after the change is applied, so a crash replays it, and ignore the file system events your own writes cause.

> Cursors and derived views: [Derived Views](/system-design/playbooks/ordered-facts-and-derived-views).

### How do you shard without breaking folders?

**The obvious approach** hashes each file id to a shard. Listing one folder then queries every shard, and moving a file or keeping names unique needs a distributed transaction.

**Instead**, shard the file tree **by owner**. Unique names in a folder, moves within a tree, the journal and permissions then stay inside one database transaction. Use many logical shards, such as 256, on fewer machines, and keep a small map from shard to machine so you can move them later.

**Sharing crosses that line.** A shared folder lives in its owner's shard, and members read it from there. Keep a second table, sharded by member, that lists which folders are shared with them, updated from events. It is only an index for "Shared with me". The owner's shard still decides access.

Check permission before returning a chunk list or a download URL. A URL that has been issued works until it expires, so keep that short.

**What fails next:** moving a folder from your tree to another owner's cannot be one transaction. Run it as a tracked job that copies the metadata, verifies it, then removes the original. The chunks do not move at all.

> Choosing a shard key: [Sharding](/system-design/core-concepts/09-sharding-and-partitioning).

### When is it safe to delete a chunk?

**The obvious approach** deletes a file's chunks when the file is deleted. Another file, or an older version, may point at the same chunk.

**Instead**, the chunk index counts references. Update it from the outbox and record which version changes were applied, so a redelivered event does not count twice. Delete only when the count is zero, a grace period of at least 48 hours has passed, no legal hold applies and a fresh check agrees.

**One race remains:** an upload is told "we already have it" just before cleanup removes it, and then commits a version that points at nothing. So the upload session pins every chunk it skips, and pin and cleanup both **write** the same row:

```
pin:    UPDATE chunks SET pinned_until = greatest(pinned_until, :session_expiry)
         WHERE hash = :h AND state = 'LIVE';        -- 0 rows: report it missing
clean:  UPDATE chunks SET state = 'DELETING'
         WHERE hash = :h AND state = 'LIVE' AND ref_count = 0
           AND zero_since < now() - interval '48 hours'
           AND (pinned_until IS NULL OR pinned_until < now());
```

Whichever writes first wins, because the second one waits for the row and rechecks its condition. A pin lasts as long as the upload session could, and cleanup pauses while the reference counter is lagging, since a committed reference may not be counted yet. If cleanup won, the client uploads the chunk again under a new generation in its storage key, so a slow delete of the old object cannot remove the new one.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Upload interrupted | Progress pauses | Ask for missing chunks and continue |
| Metadata primary dies | Saves pause for that shard | Promote the synchronous standby, fence the old primary |
| Notify gateway dies | Sync is slower for a moment | Devices reconnect with a random delay and read the journal |
| Queue down | No push hints | Devices poll the journal, events wait in the outbox |
| Reference count drifts | Nothing, if you catch it | Audit counts against manifests before deleting |
| Corrupt stored chunk | A download fails its hash check | Restore from a replica, or ask a device that has it |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Content-defined chunks | Small uploads after insertions | Client CPU and more metadata |
| Presigned direct upload | App servers never carry bytes | Harder to inspect content on the way in |
| Shard by owner | Folder operations stay transactional | Very active shared folders become hot |
| Conflicted copy | No work is ever lost | The user has to merge by hand |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Upload the file to the server, which stores it" | Presigned URLs, so bytes go straight to object storage |
| "Last write wins" | Version check, and keep a conflicted copy |
| "Send changes through Kafka to offline devices" | A durable journal read by cursor |
| "Delete the chunk when the file is deleted" | Count references, wait, then check again |
| "Deduplicate everything globally, it is free" | It leaks which files exist, so say who shares the dedup pool |

**How deep to go:** with one to two years of experience, chunking, direct upload, version conflicts and a change cursor make a strong answer. Senior candidates should raise the lost commit reply, journal ordering and safe deletion.

## 60-second recall

- **Split:** metadata in a sharded database, bytes in object storage.
- **Chunks:** rolling hash boundaries, about 4 MB, named by SHA-256.
- **Upload:** send missing ones, commit last.
- **Conflict:** base version check, conflicted copy, idempotent commit.
- **Catch-up:** journal plus cursor, numbers allocated in commit order, push is a hint.
- **Delete:** zero references, grace period, pins, recheck.
- **Line to remember:** the journal is truth, the notification is a nudge.

:::depth Senior | Deduplication can leak and can steal | Knowing a hash must not be the same as owning the file.
If the server says "already stored", anyone can probe whether a particular document exists. Worse, if a hash alone is accepted, someone who learns it can attach the chunk to their account and download it.

Require proof of possession for skipped chunks. Send a random nonce and byte range, have the client return the hash of the nonce plus those bytes, and compare it with your own result over the same bytes. That costs a read of the stored object per challenge and stops theft by hash.

It does not stop probing, because someone who already holds the file passes the challenge and still learns it was stored. That matters for documents with little variation, such as a form letter with a guessable salary filled in: an attacker can try each value and see which upload is skipped.

Deduplicating only within one account or one company removes that signal and saves less. Another option is to always accept the upload from the client and deduplicate afterwards on the server, which keeps the storage saving and gives up the bandwidth saving. Client-side encryption with per-user keys gives up cross-user deduplication entirely.
:::

:::depth Senior | What the 30 to 50 percent saving costs | A shared chunk is a shared point of failure.
The assumed saving turns 50 PB of logical data into roughly 25 to 35 PB stored. The object store keeps several copies or coded fragments behind that figure to reach its durability.

But one corrupted or wrongly deleted chunk now damages every file that points to it, possibly across many users. So verify checksums on upload, scrub stored objects on a schedule, keep deleted objects recoverable for a while and alert when a reference count disagrees with the manifests. Treat an audit mismatch as a reason to stop cleanup entirely until it is explained.

Move cold chunks to infrequent-access classes that still read instantly, since most files are not opened after the first weeks. Watch the minimum billable size and retrieval fees, which can make tiering small objects cost more than it saves. An automatic tiering option suits unpredictable access.

Compression is optional and worth it for text, not for video or photos. Keep the hash over the uncompressed bytes, so changing the codec does not change a chunk's identity or break deduplication.
:::

:::depth Staff | The hot spots at ten times the load | Average write rate is fine, and three particular rows are not.
A very busy shared folder serializes on its sequence row. If each commit holds that row for 5 ms, the folder takes about 200 commits a second, which a build tool writing thousands of small files into it will exceed. Let the client send many changes in one commit, taking a block of sequence numbers with a single update.

A popular chunk, such as a common installer, gets a count update from every user who stores it. Apply deltas in batches, or split the count over several rows and sum them when cleanup looks.

One change in a folder with 100,000 members becomes 100,000 notifications. Coalesce per device over a short window, since members need only one nudge to read the journal, however many entries it holds. For very large folders, let devices poll instead of pushing to them.

The same folder also produces a read storm when all members then fetch the new chunks. Serve popular chunks through a CDN with signed URLs, after the permission check.
:::

:::depth Staff | Failing over a region | Metadata can arrive before the bytes it describes.
Database rows and objects replicate separately and asynchronously. After failover, the newest version of a file may list chunks that have not arrived. Serve the previous complete version and mark the newer one pending, or fail that download clearly. Never return a file assembled from the chunks you happen to have.

Fence the old region before promoting, so that it cannot keep accepting commits that will be discarded.

The journal may also have lost its tail. A device with cursor 5,000 talking to a recovered shard that ends at 4,990 would wait forever, and new entries would reuse numbers it has already passed. Put an epoch in the cursor, raise it on failover, and make devices with an old epoch resync by comparing their tree with the server's.

During that resync, a device must not treat "missing on the server" as "deleted". Its local copy may be the only surviving copy of the lost changes, so upload it again as a new version or a conflicted copy.
:::

:::depth Senior | Versions, restore and the recycle bin | Old versions cost little because unchanged chunks are shared.
Each version is just a list of hashes. Editing one chunk of a 100 MB file adds about 4 MB of data and about a kilobyte of manifest, not another 100 MB. So keeping history is mostly a metadata cost.

Set a retention rule, for example every version for 30 days, then a thinner set, with longer periods as a paid feature. When a version ages out, lower the reference counts for its chunks in the same way as any change, and let cleanup handle the rest.

Restore never rewrites history. It commits a new version whose chunk list equals the old one, so other devices receive it as a normal change and nothing needs uploading.

Deleting a folder marks its root as deleted and writes one journal entry, so clients hide the whole subtree at once without one entry per file. Restoring within the window clears the mark. After the window, a background job walks the subtree in batches and releases references. A legal hold overrides every one of these timers, so check it at the point of destruction, not only when the delete was requested.
:::
