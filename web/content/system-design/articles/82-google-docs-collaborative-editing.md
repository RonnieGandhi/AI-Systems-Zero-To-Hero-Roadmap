Two people type in the same sentence at the same moment. Each sees their own keystroke immediately, neither waits for the other, and seconds later both screens must show exactly the same text.

> **The answer in 30 seconds.** Apply edits locally at once and send them as operations. Give each open document one owner server that puts all operations in a single order, adjusts them for what happened concurrently (operational transformation), saves them, then broadcasts. Snapshots plus the operation log rebuild the document after a crash, and the log itself rejects a stale owner.

## Functional requirements

1. Several people edit one rich-text document and see each other's changes and cursors.
2. Editing keeps working offline and merges on reconnect.
3. Owner, editor, commenter and viewer permissions, including link sharing.
4. Version history for 30 days, with view, restore and per-user undo.

**Out of scope:** the text rendering engine, comment threads in detail, export formats and full-text search across documents.

**Ask before designing:** how many people edit one document at once, how long can someone be offline, and is there a central server or must peers sync directly? The last answer picks the merge algorithm.

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Typing feel | Local apply under 50 ms | Apply before the server answers |
| Remote updates | Under 200 ms at p99 within a region | A persistent connection and a nearby owner |
| Convergence | All copies end identical | A merge algorithm, never last write wins |
| Durability | No acknowledged operation lost if a node or zone fails | Quorum write before acknowledging |
| Availability | 99.99%, failover in about 5 s | Fast reassignment and replay |
| Scale | 10 million open documents, 20 million connections | Shard by document |

## Capacity estimates

Take 10 million documents open at once, 20 million connections, 500,000 operations per second at peak and 100 bytes per operation.

| Estimate | Working | So what |
|---|---|---|
| Gateways | 20M ÷ 100K sockets each = 200 | Connections are their own fleet |
| Document servers | 10M open documents ÷ 500 servers = 20K each | Load documents on demand, evict idle ones |
| Document memory | 10M × 50 KB = 500 GB | About 1 GB per server, plus operation tails |
| Operation log | 500K × 100 bytes = 50 MB per second | At most 4.3 TB a day before replication |
| One busy document | 200 editors × 5 operations = 1,000 per second | Small for a machine, but all on one owner |
| Cursor traffic | 200 editors × 10 per second × 199 readers = 398K sends per second | Batch presence, or one document melts a server |

Say this aloud: the global rate shards away, but **the load is per document, and one busy document cannot be split**.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Document | Title, owner, home region, latest snapshot pointer | `doc_id` |
| Permission | User, role | `(doc_id, user_id)` |
| Operation | Sequence number, client id, client sequence, change | `(doc_id, bucket)`, then `seq` |
| Snapshot | Content at one sequence, last sequence seen per client | `(doc_id, seq)` |
| Shard owner | Server and epoch for each shard | Shard number, in the coordinator |
| Session | Connected users and cursors | Memory and Redis, never saved |

The operation log is the truth. Snapshots only shorten recovery.

```
Operation log (Cassandra, 3 replicas, quorum in the home region)
  doc_ops (doc_id, bucket, seq, client_id, client_seq, change,
           epoch STATIC)                   -- one epoch per partition
  PRIMARY KEY ((doc_id, bucket), seq)      -- bucket = seq / 1,000,000

PostgreSQL, sharded by doc_id
  documents   (doc_id PK, owner_id, title, home_region, snapshot_seq)
  permissions (doc_id, user_id, role)      PRIMARY KEY (doc_id, user_id)
  snapshots   (doc_id, seq, content, client_marks)
  versions    (doc_id, name, seq)

Coordinator (ZooKeeper or etcd)
  shard 0..4095 -> server, epoch
```

The bucket stops a long-lived document from growing one unbounded partition. A million operations of 100 bytes is about 100 MB. `client_marks` stores, for each client, the last `client_seq` applied and the `seq` it received, so a resend can be answered even after a failover.

## API design

```
GET  /v1/docs/{id}                          -> snapshot + serverSeq
PUT  /v1/docs/{id}/permissions/{userId}     { role }, owner only
GET  /v1/docs/{id}/versions
POST /v1/docs/{id}/restore                  { seq }

WS   open    {docId, lastSeenSeq}
     op      {clientId, clientSeq, baseSeq, changes[]}
     ack     {clientSeq, serverSeq}
     remote  {serverSeq, changes[]}
     cursor  {baseSeq, anchor, length}      never stored
     resync  {snapshot, serverSeq}          client too far behind
```

`(clientId, clientSeq)` makes a resend safe: the server acknowledges it again and does not apply it twice. A missing acknowledgement means unknown, not failed, so the client resends the same numbers and never invents new ones. Check permission on open **and on every operation**, because access can be revoked mid-session.

## High-level design

### Operational transformation or CRDT?

| | Operational transformation (OT) | CRDT |
|---|---|---|
| Needs a central order | Yes, in practice | No |
| Data per character | Just the text | An identity, plus markers for deletions |
| Hard part | Writing correct transform rules | Memory and cleanup |
| Choose it for | Server-based editors | Offline-first and peer-to-peer apps |

**My advice:** OT here, because you already have a server and it keeps documents small. If the interviewer asks for peer-to-peer or weeks of offline work, switch to a CRDT and say why. Both are used in real products, so neither answer is wrong if you can defend it.

### Draw this

```board
group green Edit path: client gateway owner oplog
group purple Recovery and history: snaps export

client [0,0] white: Editor in browser | applies locally first | offline queue
gateway [1,0] white: WebSocket gateway | auth, routes by doc
owner [2,0] green: Document owner | transforms, orders | then broadcasts
oplog [3,0] yellow: Operation log | 3 copies, quorum | rejects old epochs

presence [1,1] blue: Presence | cursors, batched | never stored
coord [2,1] red: Coordinator | shard owners | epoch per shard
snaps [3,1] yellow: Snapshots, metadata | every 1K ops or 5 min

export [3,2] blue: History and export | runs in background

client -> gateway: ops
gateway -> owner
owner -> oplog
gateway -> presence
coord !> owner: lease
owner ..> snaps
snaps ..> export
```

Build it up on a real whiteboard in this order:

1. **One server:** order operations and broadcast them.
2. **Crashes:** save each to a log before acknowledging, snapshot now and then.
3. **Scale:** shard documents, add gateways and a coordinator.
4. **Feel:** offline queue and a separate presence channel.

### One keystroke, end to end

1. You type a letter. The browser applies it to its own copy and shows it at once.
2. It sends the change with `baseSeq`, the last server revision it has seen, and its next `clientSeq`.
3. The gateway maps `hash(doc_id)` to one of 4,096 shards, looks up the owner and forwards the message.
4. If the document is not in memory, the owner loads the latest snapshot and replays the log after it.
5. The owner checks your role and drops the change if it has already applied that `clientSeq`.
6. It transforms the change against everything numbered after `baseSeq`.
7. It takes the next sequence number and appends to the log, which succeeds only if its epoch is still current.
8. Only then does it send you an `ack` and send the change to everyone else.

Broadcasting before saving could show others text that a crash then erases. When the last person leaves and the document has been idle for a few minutes, the owner writes a snapshot and evicts it.

> Fan-out to open sockets is covered in [Real-Time Updates](/system-design/playbooks/live-state-delivery) and [WebSockets, SSE and Polling](/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling).

## Deep dives

### How does operational transformation work?

**The obvious approach** is to send the whole document on save and keep the newest one. Two people editing at once means one person's work disappears with no error. Sending small operations is better, but raw positions go stale the moment someone else types.

**Instead**, rewrite each incoming position to account for what it has not seen. Both users start from `abcdefgh`, counting from zero:

```diagram
A: insert X at 5          B: delete 1 character at 3 (the "d")

server applies A first    ->  abcdeXfgh
then B: delete at 3       ->  abceXfgh      3 is before 5, so B is unchanged

on B's screen             ->  abcefgh       B already deleted "d"
then A's insert, moved    ->  abceXfgh      5 becomes 4
```

Both converge. The core of the rule, for the common pairs:

```
transform(op, done):            -- done was applied first, op did not see it
  insert after insert:  if done.pos < op.pos, or same pos and done wins the tie:
                            op.pos += done.length
  insert after delete:  if done.pos < op.pos:
                            op.pos -= min(done.length, op.pos - done.pos)
  delete after insert:  if done.pos <= op.pos:  op.pos += done.length
                        else if done.pos inside op's range: split op in two
  delete after delete:  shift left by what done removed before op,
                        and shrink by the overlap
```

The tie-break for two inserts at one position must be fixed, such as the lower client id first. The split rule matters too: without it, your delete swallows text a colleague typed inside the range.

**What breaks:** every operation type must be transformed against every other. Three types give nine pairs. Add formatting, list indents and table rows and it grows with the square, and a single wrong pair makes two screens differ for good. Use a proven library, fuzz it by applying random concurrent edits in both orders, and have clients compare a checksum at the same revision so divergence is caught and repaired by a `resync`.

### How does the browser stay consistent while typing?

**The obvious approach** is to send every keystroke as it happens. With 300 ms round trips and five keystrokes a second, several are in flight at once, and each incoming remote change must be transformed against a moving set of unconfirmed ones. It is easy to get wrong.

**Instead**, keep **one batch in flight** and buffer the rest. The client then tracks only three states:

```diagram
State                 Pending                   You type             Ack arrives
--------------------  ------------------------  -------------------  ---------------
Synced                nothing                   send it, go to (2)   not expected
(2) Awaiting ack      one batch in flight       buffer it, go to (3) go to Synced
(3) Awaiting+buffer   one in flight, one queued merge into buffer    send buffer,
                                                                     go to (2)
```

When a remote change arrives while something is pending, transform it against the in-flight batch and then the buffer before applying it on screen. Transform your pending changes against it too, so the next send is based on the new revision. The server only ever sees a client that is behind by some range of its own log, which keeps its job to one loop: transform against each entry after `baseSeq`.

Batching also helps storage. Typing at 5 characters a second with a 200 ms round trip sends about one operation per message, while on a slow link the buffer merges a whole word into one insert.

**What breaks:** the tab is closed with a buffered change. Write pending batches to the browser's local database (IndexedDB) before sending, and warn on close while anything is unacknowledged. The screen should say "saving" until the `ack` arrives, because local text is not saved text.

### The owner stalls and another takes over. Can both write?

This is the dangerous case. The obvious design is a coordinator that notices a missed heartbeat after about 3 seconds and assigns a new owner. But the old server may only be paused, for example by a long garbage collection. It wakes up, still believes it owns the document, and appends.

**Why checking first fails:** the old server can check its lease, pause, then write. No check on the writer's side closes that gap. Tagging rows with the old epoch and ignoring them later is not enough either, since users were already told those edits were saved.

**Instead, make the log refuse it.** The coordinator raises the shard's epoch on every reassignment. Before accepting any edit, the new owner claims the document's current bucket with that epoch, then reads the tail at serial consistency. Every append is conditional:

```sql
-- new owner, before reading the tail
UPDATE doc_ops SET epoch = 8
 WHERE doc_id = ? AND bucket = ? IF epoch < 8;

-- every append, by whoever thinks it owns the document
BEGIN BATCH
  UPDATE doc_ops SET epoch = 7 WHERE doc_id = ? AND bucket = ? IF epoch = 7;
  INSERT INTO doc_ops (doc_id, bucket, seq, client_id, client_seq, change)
  VALUES (?, ?, 1042, ?, ?, ?) IF NOT EXISTS;
APPLY BATCH;
```

Once the claim succeeds, the stale owner's condition fails, its whole batch is rejected, and it drops the document. Anything it appended before the claim is in the tail the new owner reads, so no acknowledged edit disappears. A new bucket has no epoch, so claim it with `IF epoch = null` before first use. If the claimed bucket turns out to be full, claim the next one and read again.

These are Cassandra lightweight transactions. A quorum write alone does **not** give you this, because two writers can each reach a quorum.

**What fails next:** a conditional write that times out may or may not have applied. Read the row back at serial consistency before acknowledging or retrying. That is [fencing](/system-design/playbooks/control-plane-and-fencing), and naming it is worth a lot.

### How do you recover a document and keep its history?

**The obvious approach** replays the log from the first operation. A document with 2 million operations would take minutes to open.

**Instead**, snapshot every 1,000 operations or 5 minutes, whichever comes first, and before eviction. Opening a document becomes: load the newest snapshot, then replay at most about 1,000 operations.

```
snapshot, seqSnap, marks = latest_snapshot(doc_id)
claim_epoch(doc_id, bucket_of(seqSnap + 1), my_epoch)
for op in log.read(doc_id, after = seqSnap):
    snapshot = apply(snapshot, op.change)
    marks[op.client_id] = (op.client_seq, op.seq)
next_seq = last seq read + 1
```

The second line inside the loop is what people miss. The snapshot's marks are stale by up to 1,000 operations, so replay must update them, or a client resending after a failover gets its text inserted twice.

Version history uses the same parts. To show last Tuesday at noon, take the checkpoint before it and replay up to that time. **Restore is a forward change:** write new operations that produce the old content. History is never rewritten, and a restore can itself be undone.

**What breaks:** the snapshot write fails for hours. Nothing is lost, since the log is the truth, but cold opens get slower with every edit. Alert on the gap between the log head and the last snapshot, not on snapshot errors alone.

> The same log-plus-checkpoint idea appears in [Event Sourcing and CQRS](/system-design/core-concepts/19-event-sourcing-and-cqrs).

### How do offline edits merge?

**The obvious approach** is to upload the offline copy when the network returns. That overwrites everyone who kept working.

**Instead**, the browser stores pending operations and the revision they started from. On reconnect it sends `open` with `lastSeenSeq`. The server returns what the client missed, the client transforms its pending changes across it, then sends them as ordinary batches. Dedupe by `clientSeq` covers the batch that was in flight when the connection dropped.

The cost is the product of the two sides. 500 offline operations against 10,000 server operations is 5 million transforms. Compose each side first, so that a typed paragraph is one insert, and the work shrinks by orders of magnitude.

**What breaks:** someone returns after a week on a busy document. The transform is large, the old log may be trimmed, and the result may be technically merged but unreadable, for example edits to a section that was rewritten. Past a limit, keep the user's text as a separate copy and ask them to merge it. Never discard it silently. Also recheck permission: an editor removed while offline cannot push their queue.

### One document has 200 editors. What breaks?

One owner must transform, save and fan out everything, and adding servers does not help that document. Unbatched, 1,000 operations a second to 199 other people is about 199,000 sends a second, before cursors.

| Lever | Effect |
|---|---|
| Group operations every 50 ms | 20 messages a second to each person, 4,000 sends in total |
| Keep one log append in flight per document | Whatever arrives meanwhile forms the next write |
| Batch cursors every 100 ms | 398,000 sends drop to about 2,000 |
| Cap live editors at 200 | Later arrivals watch read-only, with slower updates |

Cursors never enter the log. A cursor is an offset at a revision, so it is transformed like an insert position and does not drift when someone types above it.

**What breaks:** one slow phone cannot drain its socket, and its send buffer grows on the gateway. Bound the buffer. When it fills, drop queued messages and send a `resync`. Never let one reader delay the owner.

> See [backpressure and load shedding](/system-design/core-concepts/37-backpressure-and-load-shedding).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Document server dies | "Saving" for about 5 s, typing still works | Reassign shards with a new epoch, snapshot plus tail, clients resend |
| Gateway dies | A reconnect | Clients back off with random delay and reopen with `lastSeenSeq` |
| Log quorum unavailable | Edits stay local, not marked saved | Refuse to acknowledge. Do not buffer acknowledged edits in memory |
| Coordinator unavailable | Open documents keep working | Pause reassignment. The log still fences any stale owner |
| Snapshot store down | New opens of cold documents slow or fail | Serve loaded documents, take snapshots later |
| Permission revoked | Editor is disconnected | Invalidate the cached role and tell the owner to drop the socket |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| One owner per document | Simple, single order | A ceiling per document and a failover pause |
| OT | Small documents and messages | Tricky transform code and a central server |
| Conditional log appends | A stale owner cannot write | Extra round trips on every batch |
| Save before acknowledging | No lost confirmed edits | Some milliseconds per batch |
| Frequent snapshots | Fast recovery | More write bandwidth |
| Home region per document | One writer | Far-away editors see more delay |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Lock the paragraph" | Everyone types freely and operations are transformed |
| "Save the document every few seconds" | Log each operation and snapshot occasionally |
| "WebSocket guarantees delivery" | Acknowledge, resend and dedupe by client sequence |
| "Undo restores the previous version" | Undo sends a new operation reversing only your change |
| "The coordinator ensures one owner" | A stalled owner is stopped by the log rejecting its epoch |
| "Put cursors in the operation log" | Cursors are temporary, batched and thrown away |

**How deep to go:** with one to two years of experience, explain optimistic editing, one ordering server, the log with snapshots and a worked OT example. Senior candidates are expected to cover failover fencing, duplicates, offline rebase and hot documents before being asked.

## 60-second recall

- **Client:** apply locally, one batch in flight, buffer the rest, queue offline.
- **Owner:** dedupe, transform, number, save, acknowledge, broadcast.
- **Storage:** operation log plus snapshots, with per-client marks.
- **Failover:** new epoch claimed in the log first, so the old owner is rejected.
- **Presence:** separate, batched, never stored.
- **Numbers:** 500K operations a second, 20M connections, 200 editors per document.
- **Line to remember:** order in one place, merge the positions, never overwrite the document.

:::depth Senior | The other design: a CRDT | Give every character an identity and order stops mattering.
In a sequence CRDT such as RGA, each character carries a unique id made of a logical clock and a replica id, and records which character it was typed after. To insert between `H` and `i`, you say "after the id of `H`", not "at position 1". Positions shift, identities do not.

Two inserts after the same parent are ordered by id, the same way on every replica, so replicas that receive the same operations in causal order reach the same text with no server deciding.

A delete leaves a marker called a tombstone, because a late operation may still name that character. Removing tombstones safely means knowing every replica has seen the delete, so one device offline for months holds up cleanup. A document with 10,000 visible characters and 90,000 deleted ones carries both.

Modern libraries compress runs of characters and are far leaner than the textbook version. You still need a server for permissions, storage and backup. Choose it when two laptops must sync with no server between them.
:::

:::depth Senior | Undo that only undoes your own work | The last operation in the log may belong to someone else.
Each client keeps a stack of its own operations. Undo takes your last one, builds its inverse (an insert becomes a delete of the same range), transforms that inverse over everything applied since, and sends it like any new edit.

Work an example. You type `cat` at position 0. A colleague inserts `s` after it, giving `cats`. Your undo is "delete 3 characters at 0", and transforming it over their insert at 3 leaves it unchanged, so the result is `s`. Had they typed inside your word, the delete would split around their character and keep it.

A delete operation must remember the text it removed, or its inverse cannot be built. Redo is the inverse of the undo, pushed through the same path. Permission still applies: someone downgraded to viewer cannot undo.

Restoring an old version is different. It affects everyone's work, so require owner or editor rights and show it in the history as its own entry.
:::

:::depth Senior | Keeping 30 days of history without keeping everything | Delete operations only after a snapshot covers them.
At the peak upper bound the log writes 4.3 TB a day, or about 130 TB over 30 days and 390 TB with three copies. Real traffic is well below peak all day, but compaction still matters.

Keep the newest snapshot in PostgreSQL and older checkpoints in object storage, compressed. Adjacent checkpoints differ little, so deltas work well if you write a full copy now and then to bound the chain.

Trim operations older than the window, but only past a retained checkpoint, and never trim what a named version still needs. After trimming you can show checkpoints, not every keystroke, so say which the product promises.

Images and embeds go to object storage and operations carry only a reference. Delete the file only when no retained version points at it. See [large payload lifecycle](/system-design/playbooks/large-payload-lifecycle).

Take an extra checkpoint when a user names a version or shares the document, since those are the moments people come back to.
:::

:::depth Staff | When conditional writes cost too much | The fencing guarantee can come from a different log.
A lightweight transaction in Cassandra costs several replica round trips, commonly several times the latency of a normal quorum write. Batching helps a busy document, but most documents have one slow typist, so their batches stay tiny and the cluster pays for consensus on nearly every one.

The alternative is one consensus-replicated log per shard, for example a Raft group whose leader is the document owner. The leader's term is the fence: a deposed leader cannot commit, because a majority rejects its term. Appends for all documents in the shard are group-committed together, so 500,000 small operations become a few thousand disk flushes.

You pay by building or operating that log, moving old entries to cheaper storage, and tying ownership moves to leader elections. Pick it when the edit path dominates cost. Otherwise keep the managed store and measure. The mechanism is the same one as in [Raft consensus](/system-design/problems/84-distributed-consensus-raft-paxos).

Say the number you would watch: the 99th percentile time from receiving an operation to acknowledging it.
:::

:::depth Staff | Losing a whole region | The zero-loss promise stops at the region boundary unless you pay for it.
Each document has a home region that owns its ordering. Other regions connect users through to it, so a distant editor pays one long round trip while their own typing still feels instant. Collaborators far from home see each other's changes later than the 200 ms target, which is why that target says within a region.

Copying the log to another region asynchronously means a regional disaster can lose the last few seconds of acknowledged edits. Say so. Clients that still hold recent operations can resend them, and dedupe makes that safe, but do not count on every client being there.

Before promoting the standby region, fence the old one, or two regions will number the same document differently. A synchronous cross-region quorum closes the loss window and adds that round trip to every acknowledgement. For documents, most products accept the small window.

State the recovery point as a number, a few seconds, and measure the replication lag so you know when the promise is broken.
:::
