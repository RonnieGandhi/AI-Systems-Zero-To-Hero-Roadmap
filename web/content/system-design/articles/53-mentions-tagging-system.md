Typing @ looks like a text feature. It is really a tiny write that ends as a notification on someone else's phone, so the design is mostly about who may reach whom and what happens when the text changes.

> **The answer in 30 seconds.** Resolve handles to permanent user IDs once, at publish time, after checking blocks and privacy. Save the accepted mentions with the post. Build each person's mention inbox and notifications from an event. Serve suggestions while typing from a separate prefix index.

## Functional requirements

1. Suggest usernames as the author types @.
2. Publish text mentions and photo tags, respecting blocks and privacy.
3. Notify the people mentioned.
4. List the posts that mention me.
5. Handle edits, and let people untag themselves.

**Out of scope:** push delivery, which is the [notification system](/system-design/problems/05-notification-system), and training a spam model.

**Ask before designing:** can people rename their handle, who is allowed to mention whom, and are there group mentions such as `@channel` that reach thousands?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Suggestion latency | Under 50 ms at p99 | A prefix index of its own |
| Publish latency | Under 200 ms at p99 | Notify after replying |
| Inbox latency | Under 100 ms at p99 | An inbox keyed by the reader |
| Notification delay | Within 30 seconds | A queue and consumers |
| Safety | Blocked or private targets are never notified | Checks at publish, dispatch and read |
| Scale | 200 million posts with mentions a day | A sharded inbox |

## Capacity estimates

Take 2 mentions a post, 200 bytes per inbox row and 1 billion handles at about 100 bytes each in memory.

| Estimate | Working | So what |
|---|---|---|
| Mentions | 200M posts × 2 = 400M a day, 4,600 a second | A modest write stream |
| Suggestions | 50,000 queries a second | Ten times the mention rate |
| Inbox storage | 400M × 200 bytes = 80 GB a day, 29 TB a year | Shard the inbox |
| Handle index | 1B × 100 bytes = 100 GB | Split the index across nodes |

Say this aloud: **suggestions are the hot path**, so they get their own service and index, and a burst of typing cannot slow publishing.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Post | Text, spans, author, version | Post ID |
| Mention (truth) | Who, on which post, status | `(post_id, user_id)`, unique |
| Inbox row (copy) | One post that mentions one person | `(user_id, created_at, post_id)` |
| Handle index | Handles and popular names per prefix | Prefix |
| Privacy rule | Blocks and "who can mention me" | Target user ID |
| Notification record | Whether this person was told | `(user_id, post_id)` |

```
Post shard (truth, sharded by post_id)
  posts     PK id              body, entities JSON, version, audience, deleted_at
            entity: {user_id, start, length}  or  {user_id, x, y}
  mentions  PK (post_id, user_id)       status, version (raised on each change)
  outbox    PK id                       post_id, version, payload

Recipient shard (copy, sharded by user_id)
  inbox     PK (user_id, post_id)       kind, status, version, created_at
            INDEX (user_id, created_at DESC, post_id)
  notified  PK (user_id, post_id)       sent_at
```

Positions live on the post, and there can be several per person. The mention row is one per person per post, so "@sam and again @sam" still notifies once. `kind` separates text mentions from photo tags, which powers "photos of me".

## API design

```
GET    /v1/users/suggest?q=al&limit=8
POST   /v1/posts        Idempotency-Key
                        {text, mentions: [{user_id, start, length}],
                         tags: [{user_id, x, y}]}
PATCH  /v1/posts/{id}   same shape, plus the version being edited, 409 if stale
GET    /v1/me/mentions?cursor=
DELETE /v1/me/mentions/{post_id}          untag me
```

The user IDs and positions sent by the client are claims. The server verifies them.

## High-level design

### Resolve at publish or at render?

| | Store text, find mentions when rendering | Resolve at publish, store IDs |
|---|---|---|
| Someone renames | Old posts point at nobody, or at the wrong person | Links keep working |
| "Posts that mention me" | Search through all text | One keyed lookup |
| Blocks and privacy | Worked out on every render | Decided at publish, rechecked where it matters |
| Cost | Nothing at publish | A lookup per handle |

**My advice:** resolve at publish. A post is written once and rendered thousands of times. Parsing at render only suits a product with no notifications and no mention inbox.

### Draw this

```board
group blue Suggestions: suggest index
group green Publish path: post db queue
group purple Fan out: inbox worker notify

suggest [1,0] blue: Suggest service | ranks by who you know | 150 ms debounce
index [2,0] yellow: Prefix index | top lists for short input | alphabetical range beyond
client [0,1] white: Composer | picker stores user IDs | filters nearby people
post [1,1] white: Post service | verifies spans | drops disallowed mentions
db [2,1] green: Post database | post + mentions + outbox | one transaction
queue [3,1] purple: Mention events | at least once
rules [1,2] yellow: Blocks and privacy | who can mention whom
worker [3,2] blue: Fan-out workers | one event per recipient | diff on edit
inbox [2,2] yellow: Mention inbox | sharded by recipient | unique per post
notify [3,3] blue: Notifications | recheck access, digest | one per person per post

client -> suggest: typing
suggest -> index
client -> post: post
post -> rules: check
post -> db: save
db ..> queue
queue -> worker
worker -> inbox
worker ..> notify
```

Build it in this order:

1. **One application:** on publish, find handles and insert mention rows.
2. **Publishing is slow:** move notifications behind a queue.
3. **Typing hammers the database:** a prefix index of its own.
4. **The inbox grows:** shard it by the person mentioned.

### One mention, end to end

1. Priya types `@al`. The app filters people she already knows and shows Alex at once.
2. She keeps typing, the app asks the suggest service, and she picks Alex. The app records his user ID and the span.
3. She posts. The server checks the span against Alex's handle, then checks blocks and his privacy setting.
4. One transaction saves the post, a mention row and an outbox record. Priya gets her reply.
5. A worker writes a row into Alex's inbox shard.
6. The notifier checks Alex can still see the post, records that it is telling him, and sends.
7. Alex opens the post. The link shows his current handle, even if he renamed a minute ago.

## Deep dives

### How do suggestions stay fast and useful?

**The obvious approach** is `WHERE handle LIKE 'al%'`. **It breaks** at 50,000 queries a second across a billion rows, and the matches come back in no useful order. A Redis sorted set queried by name range is fast, but returns **alphabetical order**. The first ten of the millions of names starting with "al" are useless to almost everyone.

**Instead**, rank in layers:

| Typed | Source | Cost |
|---|---|---|
| Anything | People in the thread and followed accounts, loaded into the client | No server call |
| A short or common prefix | A precomputed top list per prefix, by popularity | One key read |
| A rare prefix, with few matches | Name range, small enough to rank in full | A range scan of a few hundred |

```
ZRANGE handles:al "[alex" "[alex\xff" BYLEX LIMIT 0 200
```

A prefix is common if it matches more than a range scan can return, and those get a top list however long they are. The server takes the candidates, boosts people the author interacts with and returns eight. Wait about 150 ms after a keystroke before calling, and cancel the previous request. That removes most of the calls a fast typist would make.

**Why the client list matters most.** It answers before any network call, so it feels instant even on a bad connection. Load the thread's participants with the thread, and keep a few hundred recently used accounts on the device. Merge server results underneath as they arrive, without reordering what the person is about to tap.

The suggest path must obey the same privacy rules as publishing. Leave out people who blocked the author. Offering a name that publishing will then silently drop is confusing and leaks information.

**What fails next:** 100 GB of handles does not fit under one key on one node. Split by the first two characters and expect uneven shards, so place hot prefixes deliberately and add replicas. A rename updates the index from an event and may lag briefly, which is why publishing resolves against the user database. Use a [search index](/system-design/core-concepts/40-search-and-inverted-index-fundamentals) only as the fallback for typos and display names.

### What happens on publish?

**The obvious approach** saves the post, then loops over the mentions calling the notification service. **It breaks** the latency target with 20 mentions, and a crash in the loop leaves some people told and others not.

**Instead**, check first, commit once, and leave everything else for later:

1. Check that the text at each span really is that user's handle. Reject or drop anything that does not match.
2. Check the whole list in one call: blocks either way, private accounts and each target's "who can mention me".
3. Save the post, its accepted mentions and an outbox record in **one transaction**.
4. Reply. Consumers write inbox rows and send notifications.

```
BEGIN;
INSERT INTO posts    (id, author_id, body, entities, version, audience) VALUES (...);
INSERT INTO mentions (post_id, user_id, status, version)
       VALUES (:post, :user, 'ACTIVE', 1), ... ;
INSERT INTO outbox   (post_id, version, payload) VALUES (:post, 1, ...);
COMMIT;
```

The request carries an idempotency key, unique per author. Derive the post ID from the author and that key, so a retry after a lost reply lands on the same shard, hits the primary key and returns the first post. A unique column alone would not work, because shards chosen by post ID cannot see each other. The outbox relay publishes after commit and may publish twice, which every consumer must tolerate.

A mention that fails a check stays as plain text. The post still succeeds, and the author is not told why, or you would reveal who blocked them.

Do not write the recipient's shard inside the request. Two databases cannot commit together, so a crash leaves a post without its inbox entry, or an entry without a post.

**The trap:** positions. JavaScript counts UTF-16 units, so one emoji usually counts as two, while your server may count code points or bytes. Pick a unit, write it into the API and test with an emoji placed before a mention. Parse with your real handle rules too: if periods are allowed, `@sam.lee` is one person, and the full stop ending a sentence is not part of it.

**What fails next:** checking blocks adds a network call to every publish. Cache each target's block set and mention setting for a short time, and invalidate on change. A stale cache at publish is tolerable only because the notifier and the reader check again.

> The pattern is [Derived Views](/system-design/playbooks/ordered-facts-and-derived-views), using an [outbox](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox).

### What happens on edit, untag and delete?

**The obvious approach** deletes all mention rows and inserts the new set. **It breaks** because every save re-notifies everyone, and an untag is forgotten the next time the author fixes a typo.

**Instead**, keep one row per person per post and change its status:

```board
title: One mention row
active [1.5,0] green: ACTIVE | linked and listed
removed [0,0] white: REMOVED | author edited it out
untagged [3,0] red: UNTAGGED | recipient's choice, final
hidden [1.5,1] yellow: HIDDEN | post was deleted

active -> removed: edit
removed -> active: re-add
active -> untagged: untag
active -> hidden: delete
```

On an edit, compare old and new sets. Only a person with no row at all gets a notification. Removed then re-added restores the row silently. `UNTAGGED` ignores later edits, and rendering drops the link for that person.

Every change to a mention row, by the author or the recipient, raises that row's version. Events can arrive out of order, so the inbox applies one only if it is newer:

```
INSERT INTO inbox (...) VALUES (...)
ON CONFLICT (user_id, post_id) DO UPDATE
  SET status = excluded.status, version = excluded.version
  WHERE inbox.version < excluded.version;
```

An untag writes to the post shard first, because that is the truth, then reaches the inbox the same way. Edits send the version they started from, so two devices cannot silently overwrite each other.

### How do you avoid 10,000 notifications?

**The obvious approach** sends one push per mention event. **It breaks** for a popular person: a viral thread produces thousands of mentions a minute, and the phone becomes unusable.

**Instead**, group per recipient:

1. Insert `(user_id, post_id)` into `notified`. If it already exists and was sent, stop.
2. If this person had no push in the last five minutes, send now and open a window.
3. Otherwise add to the window, and when it closes send one summary: "Priya and 240 others mentioned you".

The inbox still holds every entry, so nothing is lost by grouping.

**What fails next:** the push provider times out. It may or may not have delivered. Retry with a collapse key, so a repeat replaces the earlier notification on the phone instead of adding one.

Limit authors too, such as 20 mentions a post and 200 a day. Mention spam is a cheap way to reach strangers. `@channel` is one mention row that points at a group, allowed only to people with that permission. Expand the members when notifying, not when saving.

> Read [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Suggest service down | No global suggestions | The local list still works, and typing is never blocked |
| Block check unavailable | Post succeeds, mentions not yet linked | Fail closed and recheck from the queue |
| Queue down | Inbox and pushes lag | The outbox holds events |
| Consumer replays | Nothing | Unique inbox row and notification record |
| Inbox shard down | Some people cannot open their mentions | Publishing continues, events wait and replay |

"Fail closed" is the important row. If you cannot tell whether someone is blocked, do not notify them.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Resolve at publish | Renames never break, inbox is one lookup | Work and checks on every publish |
| Inbox built from an event | Publish never spans two shards | The inbox lags by moments |
| Layered suggestions | Results people actually want | Several sources to keep fresh |
| Digests for popular people | No notification storm | Some notices arrive minutes later |
| Keep rows with a status | Re-adding and untags behave | Dead rows stay stored |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Run a regular expression when showing the post" | Resolve once and store user IDs with positions |
| "`LIKE 'al%'` for suggestions" | A prefix index, ranked by who the author knows |
| "Send notifications, then return" | Commit, reply, then notify from a queue |
| "Check blocks when saving" and nothing more | Check again when notifying and when showing |
| "Delete the row when an edit removes it" | Keep it with a status, or adding it back notifies again |

**How deep to go:** with one to two years of experience, ID resolution, an inbox index, async notifications and block checks make a solid answer. Senior candidates raise edits, replays and the cost of a viral account.

## 60-second recall

- **Resolve:** once at publish, store user ID, start and length.
- **Commit:** post, mentions and outbox together.
- **Inbox:** derived, sharded by recipient, one row per person per post.
- **Suggestions:** people in reach, then popular, then alphabetical.
- **Edits:** diff the sets, apply by version, and an untag stays untagged.
- **Safety:** check at publish, dispatch and read, and fail closed.
- **Numbers:** 4,600 mentions against 50,000 suggestion queries a second.

:::depth Senior | An event with many recipients has no good key | A list of people cannot be partitioned by person.
A post event carrying a list of mentioned users has no single recipient to partition by. Publish it keyed by post ID, so versions of one post stay in order. A small fan-out consumer works out the changes and writes one event per recipient, keyed by recipient.

The inbox writer and the notifier read that second topic, where everything about one person arrives on one partition. Grouping "Priya and 240 others" becomes cheap, because one consumer sees all of that person's mentions and can hold the window.

Commit offsets only after the inbox write. A crash then replays, and the unique key absorbs the repeat. The second topic may receive the same recipient event twice if the fan-out consumer crashes halfway, which the same key handles.

For example, a post with 20 mentions becomes one event on the first topic and 20 on the second. At 400 million mentions a day the second topic carries about 4,600 events a second on average, which a few dozen partitions handle. An edit that changes one name writes only the events that differ.
:::

:::depth Senior | Inbox paging and the unread badge | Shard by the reader and expect the counter to drift.
The inbox query is "my mentions, newest first", so index `(user_id, created_at DESC, post_id)` and shard by the recipient. Page with a cursor made of the last two values, which stays stable while new mentions arrive.

The badge is a cached counter, raised only when an inbox row is truly new. It will still drift after crashes and untags. Rebuild it by counting rows newer than the last time the person opened the inbox, and stop at 100 to show "99+", which also bounds the query.

"Who is mentioned in this post" comes from the post's own record, never from a scan of every inbox shard. That is why the truth lives on the post shard and the inbox is only a copy.

For example, someone with 30,000 unread mentions costs a query that reads at most 100 index entries. Untagging removes the row from the list and lowers the badge only if it was still unread.
:::

:::depth Staff | Permissions that change after publishing | A check made once is soon out of date.
Alice mentions Bob in a post Bob cannot see. Notifying him leaks that the post exists. So the rule is "can this recipient read this content", not only "has either side blocked the other".

Recheck at dispatch, because time passes in a queue, and again at read, because months pass. A block added today also applies to a mention from last year. A mention in a comment takes the audience of the post above it. If that post later becomes private, the read-time check hides the inbox entry without any backfill.

Photo tags are more sensitive than text, since they attach a face to a place. Many products hold a tag as pending until the person approves it, and keep pending tags off their profile. Coordinates stored as fractions from 0 to 1 survive any screen size.

State the rule in one line in the interview: the inbox may hold an entry the reader can no longer see, and the read path is what enforces access. That is cheaper and safer than rewriting millions of inbox rows each time one account switches to private.
:::

:::depth Staff | Storms and spam | Author limits do not protect a popular target.
A viral thread has thousands of different authors mentioning one person, each well within their limit. Add limits per recipient and per thread, such as one push for a thread every few minutes.

For spam, look for patterns in the event stream: new accounts, many mentions of strangers, repeated text, and a high rate of untags or blocks afterwards. Suppress notifications from suspicious authors while leaving the post up, which gives attackers less feedback.

Suggestions can also leak your user directory. Require a signed-in session, limit queries per account and return no more than a screenful.

A worked case: 3,000 authors mention one person in a minute. Every author is within limits. With grouping per recipient the person gets one push at once and one summary five minutes later, while the inbox lists all 3,000.
:::
