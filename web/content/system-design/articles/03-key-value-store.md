`put`, `get`, `delete`. Three calls, and one of the most revealing interview questions there is, because every hard idea in distributed storage hides behind them.

> **The answer in 30 seconds.** Hash keys into a few thousand partitions. Keep three copies of each partition in three zones, with one leader. Write to a log first, confirm once two copies have it, and store large values outside that log.

Read the rest to be able to defend each of those sentences.

## Functional requirements

1. `put`, `get` and `delete` a value by key.
2. Data survives restarts.
3. Values range from a few bytes to 2 GB.
4. A key can expire, and a write can be made conditional on the version you last read.

**Out of scope:** transactions across keys, range scans and secondary indexes. Offer them as follow-ups.

**Ask before designing:** must a read always see the last write, how large can a value be, and should writes keep succeeding when a majority of copies is unreachable?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Consistency | A read returns the latest acknowledged write | One authority per key |
| Durability | No acknowledged write is lost when a zone fails | Three copies in three zones |
| Latency | Small operations under 10 ms on average | No cross-region round trips |
| Scale | 2 million operations per second, 10 billion keys | Partitioning |
| Availability | Keeps serving when a machine dies | Automatic failover |

## Capacity estimates

Take 1.5 million reads and 500,000 writes per second, 1 KB per value, and a cautious 50,000 operations per second per node.

| Estimate | Working | So what |
|---|---|---|
| Storage | 10 billion × 1 KB × 3 copies = 30 TB | A dozen machines could hold it |
| Throughput | 1.5M reads + 500K writes × 3 = 3M operations per second | At least 60 machines |
| Fleet | 90 nodes, 30 per zone | Losing a zone still leaves 60 |
| Partition size | 10 TB ÷ 4096 = about 2.5 GB | Small enough to copy in under a minute |
| Per node | 4096 × 3 ÷ 90 = about 137 replicas, a third of them leaders | A dead node's work spreads over many peers |

The fleet is sized by **throughput, not storage**. Say that sentence, then move on. The method is in [back-of-the-envelope estimation](/system-design/core-concepts/01-back-of-the-envelope-estimation).

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Record | Key, value or chunk list, version, expiry | Key |
| Partition | A slice of the key space and its replica group | `hash(key) % 4096` |
| Partition map | Members and a leader hint per partition, with an epoch | Partition id, in the metadata service |
| Node | Address, zone and the partitions it holds | Node id |
| Chunk | 4 MB of a large value and its checksum | Chunk id |

```
on each replica, per partition
  log      (term, index) -> {op, key, value | manifest, request_id, stamped_at}
  data     key -> {version = log index, value | manifest, expires_at | tombstone}
  dedup    (client_id, request_id) -> result, kept for a bounded window

metadata service (its own Raft group)
  map      partition -> {replicas[3], leader_hint, epoch}
```

The version of a record is the log index of the write that produced it. It only goes up, it is the same on every replica, and it comes free. The dedup table is part of the replicated data, not a local cache, so a new leader still recognises a retry.

## API design

```
PUT    /v1/kv/{key}     Idempotency-Key, If-Match: {version}, TTL-Seconds
GET    /v1/kv/{key}     -> value, ETag: {version}
DELETE /v1/kv/{key}     Idempotency-Key, If-Match

POST   /v1/uploads            {key, size}        -> {uploadId}
PUT    /v1/uploads/{id}/parts/{n}                (checksum header)
POST   /v1/uploads/{id}/complete {checksums}     -> {version}
```

`If-Match` that does not match returns `412`. A partition with no majority returns `503` with a retry hint, never a success it cannot keep. Large values use the upload session, so one slow connection can resume a single part.

## High-level design

### Which store are you building?

This is the decision that separates candidates. There are two good designs, and they disagree.

| | Leader per partition | Leaderless (Dynamo, Cassandra) |
|---|---|---|
| A read returns | The latest write | Possibly an older one |
| During a network split | The smaller side refuses writes | Both sides keep accepting |
| Conflicting writes | Cannot happen | Must be resolved later |
| Choose it for | Configuration, sessions, inventory, anything people read right after writing | Carts, activity, telemetry, anything that must never reject a write |

**My advice:** default to a leader per partition. It is easier to explain, has fewer traps, and interviewers can push you towards leaderless if they want it. Say the choice out loud and why.

> New to the trade-off? Read [CAP Theorem](/system-design/core-concepts/07-cap-theorem-and-consistency-models) first.

### Draw this

![Key-value store architecture: client SDK, router, partition leader and followers, metadata service, and a separate path for large values](/diagrams/hld/03-key-value-store/architecture.3eb9066a.svg "/diagrams/hld/03-key-value-store/board.65d6d4b8.svg")

Do not draw it all at once. Earn each box:

1. **One machine:** a log for safety, memory for speed, sorted files on disk.
2. **Too much traffic:** hash keys into partitions and spread them.
3. **Machines die:** three copies of each partition, one of them the leader.
4. **Values get huge:** send their bytes somewhere else.

### One write and one read, end to end

1. The client SDK computes `hash(key) % 4096` and looks up the leader in its cached map.
2. It sends the write with a request id. A router does this for clients that keep no map.
3. The leader appends the entry to its log and sends it to the two followers.
4. When two of the three have it on disk, the entry is committed.
5. The leader applies it to its data, checking `If-Match` at this point, and replies with the new version.
6. A later read goes to the same leader, which confirms it still leads and then looks up the key.
7. If the node answers "not the leader", the client refreshes the map and tries again.

## Deep dives

### What happens on a write?

![Sequence of a replicated write: the leader appends, two of three replicas confirm, then the client is answered](/diagrams/hld/03-key-value-store/replication.8efe8a8c.svg)

**The obvious approach** is to write to one machine and copy to the others afterwards. It loses every write the followers had not received when that machine dies, and you had already told the client it succeeded.

**Instead**, the three copies run a consensus protocol such as Raft, one group per partition. An entry counts only when a majority has it on disk. One slow follower delays nobody, and it catches up from the leader's log later. You do not need to derive the protocol. Know two rules: a write commits on a majority, and only a replica holding all committed entries can win an election.

With zones about a millisecond apart, a write costs one round trip plus a disk flush. Do not flush once per write. Collect whatever is waiting and flush it together, which is called group commit. At about 17,000 replica writes a second per node, that turns thousands of flushes into a few hundred.

**Reads go to the leader**, because followers may lag. Even the leader must check it has not been replaced, either by hearing from a majority or by trusting a short lease.

**The trap:** a timeout does not mean the write failed. It means *you do not know*. A blind retry can write an old value over a newer one that arrived in between. Send a request id, record it with the result when the entry is applied, and return that result on a retry:

```
apply(entry):
    if dedup has (entry.client, entry.request_id): return the stored result
    record = data[entry.key]                  -- expiry judged at entry.stamped_at
    if entry.if_match and record.version != entry.if_match:
        result = 412
    else:
        data[entry.key] = entry.new_record, version = entry.index
        result = 200
    dedup[entry.client, entry.request_id] = result
```

Notice `stamped_at`. Replicas apply the same entry at different moments, so anything time-based must use a time the leader wrote into the entry. Using each machine's own clock would let replicas disagree about whether a key had expired.

> Go deeper: [Replication](/system-design/core-concepts/08-replication-failover-and-leader-election), then [Safe commands](/system-design/playbooks/safe-commands-and-exclusive-state).

### How is data stored on one machine?

![Storage engine: writes go to a log and an in-memory table, then sorted files. Reads check newest data first](/diagrams/hld/03-key-value-store/storage-engine.6d3f774b.svg)

**The obvious approach** is one big file or a B-tree updated in place. Updating a 1 KB value means rewriting a whole page somewhere random on disk, and at tens of thousands of writes a second per node that becomes the limit.

**Instead**, use an **LSM tree**, which only ever appends:

| Step | What it does | Why it is there |
|---|---|---|
| Write-ahead log | Saves the change to disk first | A crash loses nothing |
| Memtable | Keeps recent keys sorted in memory, about 64 MB | Fast writes and reads |
| Sorted files | A full memtable is written out, never edited | Sequential disk writes |
| Compaction | Merges files in the background | Reclaims space, keeps reads short |

In this design the Raft log already is the write-ahead log, so you do not write everything twice.

A read checks the memtable, then files from newest to oldest. Each file has a [Bloom filter](/system-design/core-concepts/26-bloom-filter) that says "definitely not here" without reading data, and a small index of block offsets for when the answer is "maybe". At about 10 bits per key the filter is wrong roughly 1% of the time.

A delete writes a marker called a tombstone. The marker must stay until compaction has reached every older file that holds the key. Drop it early and the old value comes back.

**What fails next** is compaction falling behind. Files pile up, each read checks more of them, and disk use climbs. Slow the incoming writes before the disk fills, and alert on pending compaction bytes, not only on free space.

**If asked "why not a B-tree?"** B-trees read faster and more predictably but rewrite pages in place. LSM trees write faster and pay for it later in compaction.

### How do you spread the keys?

![Keys hash into 4096 partitions, each with one replica in every zone](/diagrams/hld/03-key-value-store/partitioning.4e79616f.svg)

**The obvious approach** is `hash(key) % number_of_nodes`. Add one node to 90 and almost every key now belongs somewhere else, so you move nearly the whole dataset at once.

**Instead**, `partition = hash(key) % 4096`. That formula never changes. What changes is **which machines hold each partition**, and a small metadata service records it. Adding a machine moves whole partitions to it, without rehashing any key.

Clients cache the map. A stale client is told "not the leader", refreshes and retries. A wrong cache costs one hop, never a wrong answer, because a node that does not lead the group cannot commit anything.

The metadata service is not on the request path. If it goes down, clients keep using cached maps and groups still elect their own leaders. You only lose the ability to move or repair partitions until it returns.

**Where it breaks:** 4096 is chosen once. It is plenty for 90 nodes but not for thousands. Because the formula is a modulus, doubling to 8192 splits partition `p` into `p` and `p + 4096`, so a split moves no key between unrelated partitions. It is still a planned operation. Spreading keys also does nothing for one hot key, which stays in one partition.

> Compare [Consistent Hashing](/system-design/core-concepts/05-consistent-hashing) and [Sharding](/system-design/core-concepts/09-sharding-and-partitioning).

### What about a 2 GB value?

![Large value upload: parts go to the chunk store, then a small manifest is committed through the partition leader](/diagrams/hld/03-key-value-store/large-values.268e9722.svg)

**The obvious approach** puts the value in the log like any other. Push 2 GB through it and every other write in that partition waits, for more than 15 seconds on a 1 Gbps share of the network.

So separate **the bytes** from **the fact that they exist**:

1. Upload the value as 4 MB chunks to a chunk store, each with a checksum.
2. Commit a small list of those chunks, the manifest, through the leader. Only now does the value exist.
3. Sweep away chunks that no list mentions.

A 2 GB value is 512 chunks, so the manifest is a few tens of kilobytes. Anything above about 64 KB takes this path. Readers read the manifest once and then stream its chunks, so they get the whole old value or the whole new one, never a mixture.

**The cleanup job is where the bugs are.** A half-uploaded value and an orphan look the same: chunks with no manifest. So the collector must also spare chunks belonging to a live upload session. And `complete` must check, inside the apply step, that the session has not expired. Otherwise the collector can delete chunks a moment before a late commit points at them. After an overwrite or delete, keep old chunks for a grace period longer than your slowest download.

The same move appears in [handling large payloads](/system-design/playbooks/large-payload-lifecycle).

### What happens when a machine dies?

![Failover takes seconds through an election, and repair takes minutes by copying data to a new node](/diagrams/hld/03-key-value-store/failover.9576acb7.svg)

**In seconds:** followers stop hearing heartbeats and elect a new leader. Only partitions the dead node led pause, about 46 of 4096, or 1%. Writes in flight on them end as unknown, and the request id makes the retry safe.

**In minutes:** if the node stays dead, a controller builds new copies elsewhere. A new replica joins without a vote, loads a snapshot, follows the log, and only then replaces the dead one. Making it a voter immediately would count an empty copy towards the majority.

Wait a few minutes before repairing. Most missing machines are only restarting, and copying hundreds of gigabytes for a reboot hurts live traffic.

A recovered old leader is rejected because its term is out of date, which is called [fencing](/system-design/playbooks/control-plane-and-fencing).

**The harder case is a slow machine.** A leader with a failing disk still sends heartbeats, so nobody replaces it, yet every write on its partitions crawls. Measure commit latency per node and move leadership away from an outlier.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Leader dies | A few seconds of errors on its partitions | Election, then clients retry with the same request id |
| Follower dies | Nothing | It catches up from the log, or is replaced |
| A whole zone is lost | A short pause while leaders move | The other two copies form a majority |
| Two of three copies lost | That partition refuses writes | Restore a replica, and do not force a leader without accepting data loss |
| Metadata service down | Nothing for normal traffic | Cached maps keep working, repairs wait |
| Block fails its checksum | Nothing | Read from a healthy replica and rebuild the bad one |
| Upload abandoned | Nothing | The session expires and its chunks are collected |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Leader per partition | Simple, up-to-date reads and writes | A short pause during failover |
| Majority commit | No loss when one zone fails | A cross-zone round trip on every write |
| Hash partitioning | An even spread | Range scans |
| LSM tree | Fast writes | Compaction work and extra disk |
| Separate chunk store | Large values never block small ones | A second system and a cleanup job |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "We will use consistent hashing" as the whole answer | Explain what moves when a machine joins, and who decides |
| "It is replicated, so it is consistent" | Say which copy answers reads, and why it is current |
| "If it times out, we retry" | Retry with an idempotency key, because the write may have happened |
| "We will add a cache" | Say which keys are hot and how stale a cached read may be |
| Ten minutes of storage arithmetic | One calculation that changes a decision |

**How deep to go:** with one to two years of experience, a correct partitioned and replicated design with honest trade-offs is a strong answer. Senior candidates are expected to raise failover and safe retries before being asked.

## 60-second recall

- **Shape:** 4096 partitions, three copies each, one leader, one copy per zone.
- **Write:** log, two of three confirm, apply, reply. **Read:** ask the leader.
- **Retries:** request id stored in replicated state.
- **Disk:** log, memtable, sorted files, compaction.
- **Big values:** chunks outside the log, visible when the manifest commits.
- **Numbers:** 3M node operations per second, 90 nodes, sized by throughput.
- **Line to remember:** a timeout means unknown.

:::depth Senior | The other design: leaderless, always writable | Quorums, hinted handoff and repair, and where they bite.
Any of the three replicas accepts a write. The client waits for `W` of them and reads from `R`. With three copies, `W = 2` and `R = 2` overlap, so a read normally meets at least one fresh copy. `W = 1, R = 1` is faster and reads can be stale.

- **Placement:** consistent hashing with many virtual nodes, and membership shared by gossip.
- **A replica is down:** another node holds the write with a note saying whom it belongs to (hinted handoff). Hints are kept for a few hours, not for ever.
- **Replicas drift:** fix them when a read notices (read repair), and compare [Merkle trees](/system-design/core-concepts/27-merkle-tree) in the background so only the differing ranges are copied.
- **Two writes collide:** keep the latest timestamp, or keep both and let the application merge them using vector clocks.
- **Deletes:** tombstones must outlive the longest repair gap, often days, or a replica that missed the delete brings the key back.

**Where it bites.** Hinted handoff can satisfy `W` on nodes a later read never asks, so the overlap guarantee is gone. "Latest timestamp wins" silently discards a write: with clocks 200 ms apart, the earlier write can beat the later one. Hybrid logical clocks keep causally related writes in order but still pick one of two concurrent writes and drop the other. If either loss is unacceptable, you wanted a leader.
:::

:::depth Senior | Why R + W > N is not linearizable | Overlap tells you a fresh copy was touched, not that everyone agrees on order.
Take three replicas with `W = 2` and `R = 2`, and a value of 1 everywhere.

A client writes 2. It reaches replica A and has not yet reached B or C. Reader X asks A and B, sees versions 2 and 1, and returns 2. A moment later reader Y asks B and C, sees 1 and 1, and returns 1. Time went backwards for anyone comparing the two answers, and no rule was broken, because the write had not finished.

It gets worse if the write then fails. The client is told it did not happen, yet A still holds 2, and read repair may spread it later.

Concurrent writes add another problem. Replicas receive them in different orders, so "which came first" is decided by timestamps rather than by anything that happened.

Read repair before returning narrows the window but does not handle the failed write. A leader removes these problems by choosing a single order for every key in its partition and exposing a value only after it commits.
:::

:::depth Senior | Fresh reads without logging every read | A replaced leader must never answer.
A leader that was paused by a long garbage collection, or cut off from its followers, may not know it has been replaced. If it answers from its own copy, a client reads a value that was overwritten elsewhere.

- **Log the read:** put reads through consensus like writes. Always correct, and it triples your work for 1.5 million reads a second.
- **Check first (ReadIndex):** note the current commit index, confirm with a majority that no newer term exists, wait until that index is applied, then answer. One round trip, no disk write, and many reads can share one check.
- **Lease:** after a successful heartbeat, the leader serves reads locally for a window shorter than the election timeout. Followers promise not to elect anyone during it. Reads stay local, but you now depend on clocks drifting at bounded rates, and on the leader checking the lease after any pause.

A new leader must also commit one empty entry in its own term before serving reads, so that it knows how far the log is really committed.

Say ReadIndex first, offer the lease as the optimisation, and name the clock assumption. If slightly old data is acceptable, let followers answer and label the call as such.
:::

:::depth Senior | Compare-and-set and retries, done properly | Decide where the write is applied, not where it arrives.
Two clients read a counter at version 40 and both write 6. Without a condition, one increment is lost.

With `If-Match: 40` the check happens when the log entry is applied. The log orders the two updates: the first succeeds and creates version 87, say, and the second finds 87 where it expected 40 and fails with 412. It reads again and retries.

Checking on arrival is wrong, because both requests can pass before either has been applied.

The dedup table needs a bound. Keep results for a set window, for example an hour, or keep only the latest sequence number per client session, which is constant size. A retry after the window is treated as new, so tell clients the window and have them read before retrying beyond it. Expire entries using the stamped time in the log, so all replicas forget the same ones.

Compare-and-set on one key is also how callers build locks. Such a lock needs a fencing token, and the version number serves: the protected resource rejects anything older than what it has seen.
:::

:::depth Staff | Hot keys and overload | Partitioning spreads keys, not the traffic on one key.
- **Hot reads:** one key at 200,000 reads a second lands on one leader rated for 50,000. Cache it briefly in the client or router, and admit those reads are no longer strong. Or let followers serve it with a stated staleness bound.
- **Hot writes:** split the key in the application, such as a counter kept in 16 sub-keys and summed on read, or batch the writes.
- **Hot partition:** when several busy keys share a partition, move its leadership to a quieter node. Splitting helps only if the keys end up apart.
- **Overload:** reject early with 429 and a retry hint. Bound every queue. An unbounded queue turns a slow node into an outage, because clients time out and retry while the work they gave up on is still waiting.
- **Fairness:** quota per client, so one batch job cannot starve everyone else in the same partition.
- **Compaction debt:** read latency climbs first. Watch pending compaction and slow writes before the disk fills.

The signals worth alerting on are commit latency per node, the gap between leader and follower log positions, election count and pending compaction. A rising election count with healthy machines usually points to the network or to long pauses.
:::

:::depth Staff | Rebalancing and multiple regions | Move copies without losing the majority.
Adding ten nodes to 90 means moving about a tenth of the replicas, roughly 1,200 of them at 2.5 GB each, around 3 TB. Throttle it. At 500 MB per second in total it takes under two hours and live traffic barely notices.

A new replica joins without a vote, loads a snapshot, follows the log, and only then replaces the old one. Change one member at a time, so any old majority and any new majority share a node.

Across regions there are two honest choices. Spread the voters, for example three regions with a majority in any two, and every write pays a cross-region round trip of perhaps 70 to 150 ms. You survive a region loss with nothing lost. Or give each key a home region and copy asynchronously. Writes stay fast near home, and losing that region loses whatever had not been shipped, typically the last few seconds.

The second choice also needs a fence before promoting the standby, or both regions accept writes to the same key and one side's data is discarded. Ask which the product needs, and state the recovery point out loud.
:::
