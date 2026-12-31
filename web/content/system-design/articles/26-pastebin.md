Pastebin looks like a [URL shortener](/system-design/problems/01-url-shortener) with bigger values. The difference is that some of those values must stop being readable on time, be readable only by the right people, or vanish after one look.

> **The answer in 30 seconds.** Keep a small metadata row in a relational database and the compressed text in object storage. Give every paste a random 8-character key. Cache public pastes at a CDN, check expiry and visibility at your own service, and let a background job reclaim the bytes later.

The traffic here is small. What gets tested is whether your caches can ever leak or revive a paste.

## Functional requirements

1. Create a paste of up to 10 MB and get a short URL.
2. Read it raw or highlighted.
3. Expire it at a chosen time or never, and let the owner delete it.
4. Set visibility: public, unlisted (anyone with the link) or private (owner only).
5. Optionally burn after reading.

**Out of scope:** editing pastes, live collaboration and search across paste text.

**Ask before designing:** what is the largest paste, may anyone read a link without signing in, and how quickly must a delete take effect?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Read latency | Under 100 ms at p99 | Caching for popular pastes |
| Create latency | Under 300 ms at p99 | Two quick writes, no slow steps |
| Read availability | 99.99% | Reads survive a lost cache |
| Privacy | Deleted, expired or private text never reaches the wrong reader | A check at your service on every read that the CDN does not answer |
| Durability | An accepted paste is not lost before it expires | Object storage and a replicated database |
| Cleanup lag | Bytes reclaimed within an hour of expiry | A sweeper that is allowed to run behind |

Privacy and cleanup lag look alike and are not. Refusing to serve an expired paste must be exact. Freeing its disk space can be late.

## Capacity estimates

Take 1 million new pastes and 5 million reads a day, with a 10 KB average and a read peak of 300 a second.

| Estimate | Working | So what |
|---|---|---|
| Traffic | About 12 writes and 58 reads a second | One database primary is plenty |
| Bodies | 10 GB a day ≈ 3.65 TB a year before compression | Object storage, not the database |
| Rows | 1M a day × 500 bytes ≈ 180 GB a year | No sharding for a long time |
| Bandwidth | 300 reads × 10 KB = 3 MB a second | Trivial, until one large paste goes viral |
| Keys | 62^8 ≈ 218 trillion, against 3.65 billion pastes in ten years | Random keys rarely collide |

Say this aloud: **almost all the growth is bytes, and there is very little traffic**. The method is in [back-of-the-envelope estimation](/system-design/core-concepts/01-back-of-the-envelope-estimation).

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Paste row | Owner, visibility, expiry, size, checksum, object path | Paste key, unique |
| Paste body | Compressed bytes, never edited | Object path stored in the row |
| Idempotency record | Request hash and the paste it created | `(caller, idem_key)` |
| Outbox event | A delete or a burn still to be carried out | Row id, in send order |

The row is the truth about who may read what. Caches hold copies of bodies.

```
pastes      (paste_key PK, owner_id, visibility, burn, object_path,
             size_bytes, sha256, language, created_at, expires_at,
             consumed_at, deleted_at)
idempotency (caller, idem_key, request_hash, paste_key)
outbox      (id, paste_key, event, created_at, sent_at)

PRIMARY KEY (caller, idem_key) on idempotency
INDEX (expires_at) WHERE deleted_at IS NULL     -- the sweeper
INDEX (owner_id, created_at)                    -- "my pastes"
```

Every hot read is one primary key lookup. The other two indexes exist for work that can wait. `consumed_at` and `deleted_at` are timestamps, not a removed row, so a key is never handed out again while a cache might still hold its old content.

## API design

```
POST   /v1/pastes      Idempotency-Key
       {content, visibility, expiry, burn, language}  -> 201 {key, url}
GET    /{key}          highlighted page
GET    /raw/{key}      text/plain
POST   /v1/pastes/{key}/reveal     burn only
DELETE /v1/pastes/{key}            owner only
```

- A create that times out is **unknown** to the client. Retrying with the same `Idempotency-Key` returns the first paste. The same key with different content is refused.
- Missing, expired, consumed and deleted pastes all answer `404`. A different answer for each tells a stranger which keys once existed.
- A private paste requested by the wrong user also answers `404`, not `403`.
- Reject oversized bodies at the gateway, before reading 10 MB into memory.

## High-level design

### Where does the text live?

A paste can be 3 lines or 10 MB, and that range decides the design.

| | Text inside the database row | Row in the database, text in object storage |
|---|---|---|
| Create | One transaction | Two writes that can half fail |
| 10 MB pastes | Swell tables, backups and replicas | No effect on the database |
| Serving through a CDN | Through your service and database | Natural fit |
| Choose it for | An internal tool with a small size cap | A public service with large pastes |

**My advice:** split them. The row holds everything you need to decide, and the object holds the bytes. You pay for this with a two-step write, which is covered below.

> The same split appears in [Large Files](/system-design/playbooks/large-payload-lifecycle) and the [Object Storage and CDN](/system-design/technologies/object-storage-and-edge).

### Draw this

```board
group green Source of truth: store sql

client [0,0] white: Client | browser or CLI
cdn [1,0] white: CDN | public pastes only | short lifetime
svc [2,0] green: Paste service | checks expiry and owner | rate limits
store [3,0] yellow: Object store | compressed bodies | immutable
redis [2,1] yellow: Redis cache | hot bodies only
sql [3,1] yellow: SQL database | one row per paste | unique key
sweeper [3,2] red: Sweeper | works in batches | marks rows, deletes bytes

client -> cdn: GET
cdn -> svc: miss
client -> svc: private, create
svc -> store: body
svc -> redis: hot body
svc -> sql: row
sweeper !> sql: mark deleted
sweeper !> store
```

Build it in this order:

1. One service, one database row and one object per paste.
2. A CDN for public pastes, because popular pastes are read over and over.
3. Redis for hot bodies that are not allowed on the CDN.
4. A sweeper that removes expired and deleted pastes.

### One paste, end to end

1. The client sends the text. The gateway checks its size and the caller's rate limit.
2. The service compresses the body, computes a checksum and uploads it under a fresh random object name.
3. In one transaction it inserts the paste row and the idempotency record. Only then does it answer `201`.
4. A reader asks the CDN. A public paste may be answered right there. Anything else passes through to your service.
5. The service reads the row and checks deleted, consumed, expiry and visibility.
6. It takes the body from Redis, or from object storage and then fills Redis.
7. It sends the text with cache headers that match the visibility.
8. Later the owner deletes it. One transaction marks the row and writes an outbox event, and a worker purges caches and removes the bytes.

## Deep dives

### How do you make the key?

**The obvious approach** is an auto-increment id encoded in Base62. It never collides, and it breaks privacy at once. Anyone who creates two pastes can see the sequence, walk backwards and download every unlisted paste you hold.

**The next idea** is to hash the content. Two people pasting the same text would then share a key, so one person's delete or expiry would hit the other. Anyone could also test whether a given text had been pasted.

**Instead**, draw 8 characters from `a-z A-Z 0-9` with a cryptographically secure generator, and let the primary key catch collisions. After ten years you hold under 4 billion pastes, so roughly one insert in 60,000 needs a second try.

```
for attempt in 1..3:
    key = secureRandomBase62(8)
    INSERT ... VALUES (key, ...)     -- primary key decides
    on unique violation: continue
    return key
```

Do not check whether the key exists and then insert. Two requests can both pass the check.

**The trap:** the upload happens before the row is inserted. If the object is named after the paste key, a collision overwrites a stranger's paste before the database can object. Name each object with its own random id and store that path in the row. Now a collision costs one retried insert and touches nobody.

> Where ids must be ordered or shorter, the choices are different. See [Unique ID Generator](/system-design/problems/04-unique-id-generator).

### How do two writes stay safe?

The create touches object storage and the database, and no transaction covers both. Pick the order by asking which half failure is harmless.

| Step that fails | Upload first, then row | Row first, then upload |
|---|---|---|
| The second step | An unreferenced object, only wasted space | A live paste pointing at nothing |
| What a reader sees | Nothing | An error on a link you already returned |
| Repair | A later comparison removes it | Retries, pending states and timeouts |

**Upload first.** The row is the commit point. Until it exists, the paste does not.

Three failures remain:

- **The upload times out.** You do not know whether the object landed. Upload again under a new name. A spare object is harmless.
- **The commit times out.** The row may exist. Do not delete the object, or you may break a committed paste. Retry with the same idempotency key and let the constraint answer.
- **The client retries after a lost reply.** The idempotency insert fails on its primary key. Read the stored record, compare the request hash and return the first paste.

The idempotency record and the paste row go into the **same transaction**. Written separately, a crash between them produces either a duplicate paste or a key that points at nothing. Checking the record before inserting is a useful shortcut that avoids a second upload, but the constraint is what makes it correct.

For an anonymous caller, "who" is a client token you issue, not the IP address, which many people share.

> More on this in [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### Who is allowed to cache what?

**The obvious approach** is to put every paste behind a CDN with a long lifetime. It breaks the first time someone deletes a paste that held a password. A cache that answers without asking you cannot know that.

**Instead**, decide by visibility.

| Paste type | CDN | What your service does | Response header |
|---|---|---|---|
| Public | Yes, short lifetime | Serves misses | `public, max-age=N` |
| Unlisted | No | Checks the row every read | `private, no-store` |
| Private | No | Authenticates, then checks the owner | `private, no-store` |
| Burn after reading | No | Claims it, once | `no-store` |

At your own service, read the metadata row for **every** request and cache only the body. A primary key lookup at 300 a second is trivial, and bodies never change, so they never go stale. Delete and expiry take effect at once, with no invalidation race.

For public pastes, `N` is the smaller of your cap, say 300 seconds, and the time left until expiry. A paste expiring in 40 seconds must not be cached for 300.

A delete still needs a purge request, retried until it succeeds. Until then an edge may serve the old copy, and a browser may keep its own copy for the lifetime you set. So do not promise instant removal for public pastes. Say "within five minutes, usually much sooner".

Pasted text is hostile input. Serve raw content as `text/plain` with `X-Content-Type-Options: nosniff`, escape it in the highlighted view, and set a strict content security policy. Serving raw pastes from a separate domain keeps your session cookies out of reach. Otherwise a paste full of script is stored cross-site scripting on your own site.

> See [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery) and [Caching](/system-design/core-concepts/12-caching-patterns-and-invalidation).

### What if two people open a burn-after-reading paste?

Exactly one may see it. **The obvious approach** reads the row, sees it unused, returns the text and then marks it used. Two readers arriving together both see it unused.

Let the database decide, in one statement:

```
UPDATE pastes SET consumed_at = now()
WHERE  paste_key = ? AND burn
  AND  consumed_at IS NULL AND deleted_at IS NULL
  AND  (expires_at IS NULL OR expires_at > now())
```

```diagram
Reader A                 Database                 Reader B
  │  reveal              │                        │
  ├─────────────────────▶│                        │
  │  1 row: show it      │                reveal  │
  │◀─────────────────────┤◀───────────────────────┤
  │                      │        0 rows: 404     │
  │                      ├───────────────────────▶│
  ▼                      ▼                        ▼
```

A Redis lock adds nothing here. The row update already serialises the two readers. Fetch the body from storage **before** the update, so a failed storage read does not burn the paste, and send it only if your update changed a row. Never put it in Redis or the CDN. The same transaction writes an outbox event so the bytes get removed.

Two traps follow. If the winner's connection drops after the update, nobody ever reads the paste. That is the price of "at most once", so say it. And chat apps fetch links to build previews, which would burn the paste before a human clicks. So `GET` shows a "reveal" button and only the `POST` consumes.

### How do expiry and cleanup work?

**The obvious approach** is a job that deletes expired pastes on time. Its lateness then becomes a privacy bug: if the job stalls overnight, expired text stays readable all night.

Expiry is a **read check**, not a delete job. Once `expires_at` has passed, the service refuses the paste, even if the sweeper is days behind. The sweeper only reclaims space, at about 12 pastes a second if everything expires eventually.

```
-- one batch, safe to run on several workers
UPDATE pastes SET deleted_at = now()
WHERE paste_key IN (
  SELECT paste_key FROM pastes
  WHERE deleted_at IS NULL AND expires_at < now()
  LIMIT 1000 FOR UPDATE SKIP LOCKED)
RETURNING paste_key, object_path;
-- same transaction: one outbox row per returned paste
```

A worker then handles each event: evict Redis, purge the CDN, delete the object, mark the event sent. Every step is safe to repeat. The order matters. Delete the object first and a crash leaves a live row pointing at nothing. Mark first, and the worst case is bytes that linger.

An owner's delete runs the same path, with one paste instead of a batch.

> The relay pattern is in [durable work and scheduling](/system-design/playbooks/durable-work-and-scheduling).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Redis lost | Slightly slower reads | Every read goes to object storage until it refills. Cap concurrent fetches |
| Database primary dies | Creates and uncached reads fail briefly | Promote the synchronous replica and fence the old primary |
| Object storage errors | Creates fail, cached bodies still serve | Return a retryable error, never accept a paste you cannot store |
| Sweeper stalls | Nothing | Read checks still refuse expired pastes. Alert on the oldest expired row not yet marked |
| CDN purge fails | A deleted public paste lingers at the edge | Retry from the outbox, and the short lifetime bounds it |
| One paste goes viral | Origin traffic spikes | Let the CDN collapse misses into one, and pin the body in Redis |

The row check means a database outage takes down unlisted and private reads. Do not "fail open" from cache to fix that. A privacy rule that switches off during an outage is not a rule.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Body in object storage | A small, cheap database | A two-step write and orphaned objects |
| Random key with a primary key | No extra service | A rare retry on insert |
| No CDN for unlisted and private | Delete and expiry are immediate | Every such read reaches you |
| Short CDN lifetime for public | A small stale window | More misses at the origin |
| Row check on every origin read | No stale metadata | Reads depend on the database |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "A cron job deletes expired pastes" | Reads check expiry. The job only reclaims space |
| "Put a CDN in front" | Say which visibility types may be cached, and for how long |
| "Lock in Redis for burn after reading" | One conditional update on the row |
| "We need a key generation service" | Random keys and a primary key are enough at 12 writes a second |
| "Shard by paste key" | 180 GB of rows a year fits one primary for a long time |
| "Hash the text to get the key" | Every paste gets a fresh key, or one delete removes a stranger's paste |

**How deep to go:** with one to two years of experience, a clean split between rows and bytes, correct expiry and sensible caching is a strong answer. Senior candidates are expected to raise burn races, CDN staleness and link guessing themselves.

## 60-second recall

- **Shape:** metadata row in SQL, compressed immutable body in object storage.
- **Write:** upload to a fresh path, insert row and idempotency record together, return 201.
- **Read:** check the row, then fetch the body from cache or storage.
- **Caching:** only public pastes go on the CDN, with a short lifetime.
- **Burn:** conditional update picks one winner, triggered by a POST.
- **Cleanup:** mark and write an outbox event first, delete bytes after.
- **Numbers:** 12 writes a second, 3.65 TB of bodies a year, one primary.

:::depth Senior | When a key generation service earns its place | It removes retries and adds a system you now have to run.
A key generation service fills a table with unused random keys. Each app server claims a batch, say 1,000, in one transaction and hands them out from memory:

```
UPDATE unused_keys SET owner = :server
WHERE key IN (SELECT key FROM unused_keys WHERE owner IS NULL
              LIMIT 1000 FOR UPDATE SKIP LOCKED)
RETURNING key
```

You gain an insert that never collides and a short buffer if the key table is unavailable. A crashed server wastes its unused batch, which does not matter in a space of 218 trillion. What you take on is a filler job, an alarm for a low pool and one more thing to fail.

Choose it when keys must be reserved before the row exists, or when the space is crowded enough that retries become common. With 6-character keys there are about 57 billion, and at 3.65 billion used, one insert in 16 would collide. Keys must still be random. A counter encoded in Base62 lets anyone walk through every paste.
:::

:::depth Senior | Unlisted is only as secret as the key is sparse | Guessing a particular paste is hopeless, but guessing any paste is not.
With 3.65 billion live pastes in 218 trillion keys, about one random guess in 60,000 hits something. A botnet trying 1,000 keys a second would find a paste every minute. An attacker who wants any leaked password does not care which paste it is.

- Rate limit by client on `404` responses, not only on creates. A real reader rarely misses.
- Give unlisted pastes longer keys, such as 16 characters. The URL is rarely typed by hand, and the space grows to about 4.8 × 10^28.
- Never list, index or log unlisted URLs where others can see them. Watch referrer headers too: set `Referrer-Policy: no-referrer` so a link inside a paste does not carry the paste URL to another site.

If the content truly must stay secret, use a private paste, or encrypt in the browser and keep the decryption key in the URL fragment, which is not sent to the server. You can then no longer scan or highlight that paste on the server, so say what you give up.
:::

:::depth Senior | Caching metadata too, and the race it brings | A slow reader can put a deleted paste back into the cache.
If row lookups ever become the bottleneck, you will want metadata in Redis. Then this can happen: a reader loads the live row, the owner deletes it and evicts the key, and the reader writes its old copy back. The deleted paste is readable again until the entry expires.

Ways to limit it, weakest first:

- A short TTL, which bounds the damage to that many seconds.
- A version on the row. A delete writes a marker carrying the new version instead of removing the entry, and a refill is stored only if its version is not older. The marker must outlive the slowest refill.

Keep `expires_at` inside the cached value and check it on every hit, so expiry never depends on eviction.

Read replicas cause the same problem through lag. A delete commits on the primary, and a replica still says the paste is alive. Route the check to the primary, or state how stale a deleted paste may be. At 300 reads a second the primary can simply take them all.
:::

:::depth Staff | Orphaned objects and reliable purges | A storage lifecycle rule cannot tell an orphan from a permanent paste.
Failed inserts leave objects with no row. A blanket "delete after six months" rule would also destroy every paste marked never expire. Instead, compare a daily storage inventory with the database, and delete objects that are older than a day and have no row. The age guard matters, because an upload whose transaction has not committed yet looks exactly like an orphan.

An alternative is to upload under a `pending/` prefix with a lifecycle rule and copy to the permanent prefix after the commit. That adds a copy to every create, so the inventory comparison is usually cheaper.

Purges have a similar gap. If the service marks a row deleted and then crashes before calling the CDN, nobody retries. The outbox row written in the same transaction closes it: a relay retries the purge until the CDN accepts it. Delivery is at least once, which is fine because purging twice is harmless.

If a legal takedown must be complete, also check the object is gone, including old versions if bucket versioning is on.
:::

:::depth Staff | A viral paste and a second region | Protect the origin first, then copy data.
A viral public paste is the CDN's job. Turn on request collapsing at the edge, so that when its 300 seconds run out, one request goes to the origin instead of thousands. A viral unlisted paste cannot use the CDN. Keep its body in Redis, add a tiny in-process cache on each service instance, and rate limit it.

The row read is still there for unlisted pastes. At a few thousand reads a second on one key, a primary still copes, because the row is in its memory.

For a second region, keep a single writer and replicate rows and objects asynchronously. A failover can lose the most recent pastes, and can bring back one whose delete had not replicated. Name both. Keep delete events in a log that survives the region, and reapply them after promotion, before you open reads.

Test the promotion before you need it, and say how long reads may be down while it happens. View counts are approximate by design. CDN hits never reach your service, so count them from edge logs in batches and never update the paste row on a read.
:::
