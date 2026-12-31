When copies of data cannot talk to each other, you must either refuse some requests or risk answering with old data. CAP is that fact. Consistency models describe what clients see the rest of the time.

> **The answer in 30 seconds.** Network partitions will happen, so during one you choose per operation: stay correct and reject some requests (CP), or answer on every side and reconcile later (AP). Seats, money and locks lean CP. Carts, likes and feeds lean AP. With no partition you still trade latency against consistency. Never label a whole system.

## Why it matters

Consistency is a promise about operations, not a badge on a product. PostgreSQL can return stale data from an asynchronous replica. A Dynamo-style store can use quorum reads and still not behave like a single copy.

So start with what must never happen, then follow the exact read and write that prevent it.

- "Never spend the same money twice" needs the check and the update to happen atomically against the current balance. Checking a lagging replica breaks it.
- "Never lose an item a shopper added" points the other way. Accept writes on both sides of a failure and merge later.

One checkout has both. Cart edits stay available, the final stock reservation can fail, and search updates arrive later.

| Operation | During a partition | Why |
|---|---|---|
| Reserve the last seat | Reject or hold as pending unless the owner can commit | Two accepted bookings cannot be merged into one seat |
| Add to a cart | Accept on each side and merge later | Losing what the shopper wanted is worse than a merge oddity |
| Search for a changed product | Serve the last indexed version | Search is a copy, and checkout re-reads price and stock |
| Grant a lock | Only the side with a majority | An old holder may still act, so the resource checks a fencing token |

## How it works

### The impossible pair

Two replicas, A and B, hold `x = 1`. The link between them fails.

```board
title: The link is down and B is asked for x
w [0,0] white: Writer | sets x = 2
a [1,0] green: Replica A | now holds x = 2
b [2,0] yellow: Replica B | still holds x = 1
r [3,0] white: Reader | asks B for x
cp [1,1] red: CP choice | B refuses or waits | correct, not available
ap [2,1] blue: AP choice | B answers 1 | available, stale

w -> a: write
a !> b: cut
r -> b: read
b -> cp: either
b -> ap: or
```

A client writes `x = 2` to A. Another client then reads from B. B cannot know about the write. It can answer `1`, which is stale, or it can decline until the link returns. No retry policy and no extra replica removes this gap.

The words have narrow meanings:

- **C** is linearizability: the system behaves like one copy, and once a write completes, every later read sees it. It is not "the copies match eventually".
- **A** means every request to a node that has not failed gets a response. It is not an uptime percentage.
- **P** is the network losing or delaying messages between nodes. You do not opt out of it.

A timeout cannot tell a crashed node from a slow one, so in practice a long delay forces the same choice as a broken link.

### PACELC: the everyday trade

PACELC reads as two questions. **P**artitioned? Then you trade **A** against **C**. **E**lse, on a normal day, you trade **L**atency against **C**onsistency.

With a healthy network, strong consistency still needs coordination. A synchronous commit across regions adds a long round trip to every write. Asynchronous copies avoid the wait and can lose recent writes if the primary region is lost, so the recovery point is not zero.

[Service discovery](/system-design/problems/88-service-discovery) shows both sides. Registry changes go through Raft consensus and need a majority. If the registry loses its majority, clients keep routing from their cached list. Writes are CP, while callers deliberately carry on with stale data.

### The consistency models

| Model | What a client can rely on | Worth it for | Does not give you |
|---|---|---|---|
| Linearizable | Each operation happens at one instant between its start and end, in real-time order | Locks, seat booking, balance checks | A multi-step business workflow |
| Sequential | Everyone sees one order, matching each client's own order | Replicated logs as seen by one reader | Real-time freshness |
| Causal | Effects never appear before their causes. Unrelated events may differ in order | Comments, chat, collaboration | One order for concurrent events |
| Read-your-writes and monotonic reads | You see your own changes and never go back in time | Profile and settings pages | Other users seeing them at once |
| Eventual | If updates stop and repair runs, copies converge | Search, counters, feeds | Any deadline, or a correct merge |

### Read-your-writes, concretely

A user saves a setting and reloads. If the reload hits a lagging replica, the change seems lost.

```
write  -> primary returns log position 900
read   -> send min_position = 900
replica at 850 cannot serve it: wait briefly, or use the primary
```

Sticking a user to one server is not enough. Connections move, and that replica can fall behind.

### Causal order

If Bob replies after reading Alice's comment, nobody should see the reply first. That is causality, and it is about dependencies, not clock time. Send the reply with a note of what it depends on, and a replica shows it only after that arrives.

A **Lamport clock** gives an order that respects causes, but cannot tell you whether two events were concurrent. **Vector clocks** (or version vectors) can.

In [collaborative editing](/system-design/problems/82-google-docs-collaborative-editing), your typing shows at once, one owner per document orders operations, a replicated log makes acknowledged edits durable, and OT or CRDT rules make concurrent edits converge. The phrase "eventual consistency" specifies none of that.

### Quorums

With N replicas, wait for W to acknowledge a write and ask R on a read.

```
R + W > N  means the two sets share at least R + W - N replicas

N = 3, W = 2, R = 2
write lands on   [1] [2]  .
read asks         .  [2] [3]
overlap               [2]     -> the reader can see the new version
```

"Can" is important. The reader must compare versions and pick the newest. Overlap still does not order concurrent writes. A write reported as failed may sit on one replica and appear later. Another writer can race your read.

A **sloppy quorum** weakens it further. If a home replica is down, a stand-in accepts the write and holds a hint. Those W acknowledgements may not come from the same N nodes a later read asks, so the overlap argument no longer holds until the hint is delivered.

The [key-value store](/system-design/problems/03-key-value-store) uses N=3, R=2, W=2 as a tunable choice, not a promise of linearizability. The usual way to get that, including compare and set, is consensus: one ordered log, a leader and a safe read path.

### Healing after a partition

1. **Detect.** Keep version information with each value. Version vectors tell an older value apart from a concurrent one. Wall-clock timestamps cannot.
2. **Merge.** Replace a single value, union a set, add up counter increments, or return both versions for the application to resolve. Match what the user meant.
3. **Repair.** Read repair fixes keys as they are read, hinted handoff covers short outages, and anti-entropy compares whole ranges.
4. **Re-check authority.** A converged cached value must not override a newer permission, price, stock level or deletion at the point of use.

**Last write wins** is simple and drops one of the concurrent updates on purpose. Clock skew can make the loser a surprising one. Hybrid logical clocks order better, but discarding intent is still discarding intent.

**Deletes need tombstones**, a marker saying "removed", kept long enough for every replica to learn it. Without it, an old replica brings the value back.

A union of cart items is not automatically safe either. If one device removes an item while another adds it, the product must decide who wins. The [shopping cart](/system-design/problems/67-shopping-cart-system) design states its merge rule for guest and signed-in carts.

## Choosing and trade-offs

Decide per operation, and say the behaviour when things are broken: reject, accept as pending, serve stale, or queue for later.

| Choose | When | You pay |
|---|---|---|
| Linearizable with a single leader or consensus | Two winners would be wrong | Latency, and rejection on the minority side |
| Causal or read-your-writes | People notice order and their own edits | Tracking positions or dependencies |
| Eventual with a merge rule | Availability matters more and merging makes sense | Stale reads and conflict handling |
| Stale cache with expiry | Data is read far more than it changes | A window of old answers |

**Durability is not freshness.** A write can be safely on a majority while a follower still returns the old value. Synchronous replication and fresh reads are separate decisions. [Replication and failover](/system-design/core-concepts/08-replication-failover-and-leader-election) covers ownership and recovery. [Isolation levels](/system-design/core-concepts/42-transaction-isolation-and-mvcc) cover anomalies inside one database, which is a different question from CAP.

## Failure modes

- **Stale authorisation.** A revoked user is still allowed by an old copy. An expiry limits the window but guarantees nothing, so fail closed where a stale answer would leak data.
- **Split brain.** Both sides accept writes that needed one owner. Require a majority and fence old leaders.
- **Resurrected deletes.** A replica offline longer than the tombstone retention returns with old data. Rebuild it instead.
- **Ambiguous timeout.** The write may have committed. Retry with the same [idempotency key](/system-design/core-concepts/34-idempotency-and-exactly-once-effects) and check the recorded state.
- **Unnoticed lag.** Measure it: replica position and age, read-your-writes violations, number of conflicting versions, hint backlog and time since the last successful repair.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Pick two of the three" | "Partitions happen, so during one I pick consistency or availability per operation" |
| "Our database is CP" | "This write is rejected without a majority, and these reads can be stale" |
| "Eventual consistency is fine here" | "Stale for a few seconds is fine, and conflicts merge by this rule" |
| "Quorum reads make it strongly consistent" | "They overlap with writes, and concurrent writes still need ordering" |
| "We need strong consistency everywhere" | "Only booking does. Search and recommendations can lag" |

## 60-second recall

- **CAP:** during a partition, linearizability or availability.
- **PACELC:** otherwise, latency or consistency.
- **Models:** linearizable, sequential, causal, session guarantees, eventual.
- **Quorum:** `R + W > N` gives overlap, not a total order.
- **AP needs** versions, a merge rule, tombstones and repair.
- **Per operation:** say what is rejected, stale or pending.

:::depth Senior | Why a quorum read can still go backwards | Overlap does not stop a half-finished write from appearing and disappearing.
Three replicas, W=2, R=2. A writer sends `x = 2`. It has reached replica 1 but not yet 2 or 3.

Reader A asks replicas 1 and 2, sees version 2 and returns it. A moment later reader B asks replicas 2 and 3, sees only version 1 and returns that. B started after A finished, yet got an older value. That breaks linearizability even though `R + W > N`.

The known repair is for a reader to write the newest value back to a quorum **before** returning it, so no later reader can miss it. This makes reads cost a write. It still does not handle two writers using their own clocks, or conditional operations such as compare and set, which need consensus.

A failed write causes a similar surprise. The writer gets an error because only one replica acknowledged, but that replica keeps the value, and repair may later spread it. "Failed" meant "not confirmed", not "did not happen".

Mention either case when someone says quorums give strong consistency, then offer a leader-based design for the data that needs it.
:::

:::depth Senior | Merging without losing intent | Choose a data type whose concurrent updates cannot fight.
A like counter replicated in two regions starts at 10. Region A adds 1, region B adds 1. Last write wins leaves 11. One like is gone.

Keep a count per region instead:

```
A sees  {A: 6, B: 5}
B sees  {A: 5, B: 6}
merge = max of each  {A: 6, B: 6}  -> 12
```

This is a grow-only counter, the simplest CRDT (a conflict-free replicated data type). Merging is safe in any order and safe to repeat. Unlikes need a second set of counts that is subtracted.

For a set such as a cart, an "observed remove" set gives every add a unique tag, and a remove deletes only the tags it has seen. A concurrent add survives the remove, which is one defensible product rule.

CRDTs make copies converge. They cannot enforce a global limit. "Never below zero stock" needs coordination, or each region must be given its own share of the stock to sell, which is a neat design when slight under-selling is acceptable.
:::

:::depth Staff | Consistency for one user across many caches | A guarantee is only as strong as the weakest layer on the read path.
A team sends writes to a primary and routes a user's reads there for ten seconds, and declares read-your-writes solved. Users still report old data.

The read path was client cache, CDN, application cache, then database. The application cache held the old value with a five minute expiry, so the database routing never ran. Deleting the key after the write helps, but a reader that loaded the old row just before the delete can put it back.

Trace every layer. For the user's own data, either bypass caches for a short window, or carry a version: the write returns version 41, the client asks for at least 41, and any layer holding 40 treats it as a miss. Caches compare versions before overwriting. CDN responses for private data should not be shared at all.

Also handle the second device. A session token in one browser does nothing for the phone. If the promise is per user rather than per tab, the latest version must be stored somewhere both can see it.
:::
