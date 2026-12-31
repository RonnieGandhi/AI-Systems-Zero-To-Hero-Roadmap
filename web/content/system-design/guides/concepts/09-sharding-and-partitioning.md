Sharding splits one logical dataset across several machines, so each one owns only part of the rows and takes only part of the writes. The routing is the easy part. The hard part is choosing a key that keeps your common operations on one machine, and living with everything that no longer works.

> **The answer in 30 seconds.** List your hottest reads and writes first, then pick the partition key that lets each of them touch one shard. Hash that key into many fixed slots and map slots to machines, so you can move data later. Say what you give up: cross-shard joins, global uniqueness, global ordering and cheap multi-row transactions. Do not shard until indexes, caching, replicas and a bigger machine have stopped being enough.

## Why it matters

One primary database has a ceiling on writes, on the data it can keep warm in memory, on disk, and on how long it takes to restore. Read replicas help reads. They do nothing for writes, because every replica applies every write.

Sharding raises that ceiling, but only if requests can use shards independently. If every request goes to all shards and merges the results, adding machines adds coordination and slow tails instead of capacity.

| Term | What is split | Machines added | Raises write capacity |
|---|---|---|---|
| Vertical partitioning | Columns or features, for example large blobs moved out of a hot row | Sometimes, by service | Only for the part that moved |
| Table partitioning | Rows into pieces inside one database, often by month | None | No, though pruning and dropping old data get cheap |
| Sharding | Rows across independent databases | Many | Yes |

Only the last one changes who owns a row and what can fail on its own.

A quick sizing, with assumed numbers. You expect 40,000 writes a second at peak, one primary handles 10,000 comfortably, and you want to run at half of that. You need 40,000 / 5,000 = **8 shards**. If you also hold 12 TB and want at most 2 TB per machine for tolerable restores, storage asks for 6. Take the larger number, 8, and remember each shard still needs replicas.

## How it works

### Two separate decisions

The **partition key** answers "which rows belong together?". The **placement method** answers "which machine holds that group?". You can change the second without touching the first. Changing the first means rewriting the whole dataset.

A good key has many distinct values, rarely or never changes for a row, and appears in the predicate of your hottest queries. "Shard by user" is an unfinished answer if the important query is per merchant or global.

So write the access paths down before naming a key:

| Hot access path | Layout | The other path you now owe |
|---|---|---|
| Messages in one conversation, newest first | Route by `conversation_id`, split long histories into sequence buckets, order by sequence descending | A user's inbox is a separate per-user table, not a search of every shard |
| Who does A follow, and who follows B | Store both directions, bucket a celebrity's follower list | Friend-of-friend recommendations run offline |
| One customer's orders and checkout | Keep their rows together by `user_id` or `tenant_id` | Merchant search needs its own merchant-keyed copy |
| Move money from A to B | Shard by account so each balance is local | Most pairs cross shards, so you need an explicit in-flight state |

For each path, name the routing predicate, the rows returned, the order, and what must commit together.

### Placement methods

| Placement | Good at | Best fit | Watch for |
|---|---|---|---|
| Hash of the key | Spreading independent keys evenly | Point lookups and short lists per user or conversation | No ordered scan across keys, and a hot key stays hot |
| Ranges | Keeping neighbours together, for example user IDs 0 to 99,999 on shard A | Time windows, ordered scans, dropping old data | The newest range or sequential IDs take every insert |
| Lookup directory | Putting any key anywhere and moving it | Tenant pinning, uneven tenants, live migration, mixed hardware | The directory must be consistent, cached and highly available, and may add a hop |
| Home region | Keeping data near its users | Residency rules, tenant isolation, local writes | Travellers, relationships across regions, moving a user's home |

### Why not `hash(key) % N`

It works until N changes. Going from N to N + 1 machines remaps about N / (N + 1) of all keys, so from 8 to 9 you move roughly 89% of your data.

Use **fixed slots** instead. Hash the key into a number of slots that never changes, far more than the number of machines, and keep a small table saying which machine owns each slot.

```
slot  = hash(user_id) % 1024        -- never changes
shard = slot_map[slot]              -- changes when you rebalance
```

With 1,024 slots on 8 shards, each owns 128. Adding a ninth means moving about 114 slots, one at a time, and no key ever rehashes. [Consistent hashing](/system-design/core-concepts/05-consistent-hashing) is the other way to get small movement. Neither chooses a good partition key for you. Redis Cluster's 16,384 slots are a placement method, not a reason to split the rows of one transaction across slots.

```board
title: Routing through a shard map
app [0,1] white: Application | sends the shard key
map [1,0] blue: Shard map | versioned ownership
router [1,1] white: Router | key to slot | slot to shard
a [2.5,0] yellow: Shard A | slots 0 to 341
b [2.5,1] yellow: Shard B | slots 342 to 682
c [2.5,2] yellow: Shard C | slots 683 to 1023

app -> router
map ..> router: updates
router -> a
router -> b: one shard
router -> c
```

### Where the routing lives

| Router | You gain | You pay |
|---|---|---|
| Client library | No extra hop | Every service and language needs the new map |
| Proxy | Simple applications | One more hop and a fleet to scale |
| Database coordinator | Built in, less code | You accept its rules and limits |

All three need one versioned map, timeouts and retries, and a way to reject a request that arrives at a shard which no longer owns the slot.

## Choosing and trade-offs

### Keep the rule together, not only the rows

The strongest reason to co-locate data is an **invariant**, a rule that must always hold. A seat and its reservation count need one writer. A wallet balance and its ledger entries should commit together. A conversation's messages need one source of sequence numbers.

When a transaction spans shards, the local database no longer protects it. You either use two-phase commit and accept that it can block, or record intermediate states and finish or undo them with retries. A "distributed SQL" label does not remove the cost. Ask what consensus the product runs and what latency it adds. [Distributed Transactions](/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga) covers both routes.

Check how often you pay that price. If a transfer picks two random accounts on S equal shards:

```
P(cross-shard) = 1 - 1/S
S = 64  ->  63/64  =  98.4%
```

So in the [digital wallet](/system-design/problems/74-digital-wallet-system), the cross-shard path is the normal path, not an edge case. Your options are to co-locate accounts that usually trade, change the flow, or use a database built for distributed transactions. Adding shards only makes it more common.

### Reverse queries need their own data

An index on a shard helps once a request is already there. If rows are placed by `user_id`, it cannot tell you which shard holds `email = 'a@b.com'`. You have three answers: a global lookup table keyed by email, a second copy of the data keyed the other way, or asking every shard. Each has a different freshness and write cost.

A follow graph usually stores both directions:

```
following: partition = (follower_id)          -> who does Alice follow?
followers: partition = (followee_id)          -> who follows Bob?
celebrity: partition = (followee_id, bucket)  -> bucket = hash(follower_id) % B
                                                 read B partitions, merge
```

The [social graph store](/system-design/problems/51-social-graph-store) does this because two single-partition reads beat one scan of the cluster. The price is two writes per follow and a job that reconciles them. A multi-partition logged batch, as in Cassandra, eventually applies both, but it is not an isolated transaction.

Keep **scatter-gather** for rare admin work and bounded analytics. It is as slow as the slowest shard. If each shard answers slowly 1% of the time, a query across 64 shards hits at least one slow shard 1 - 0.99^64 = 47% of the time. Sorted pagination also has to merge every shard's results with a stable tie-breaker. Product search and recommendations belong in a purpose-built index instead.

### Should you shard at all?

Try the cheaper fixes first, roughly in this order:

1. Fix queries and [indexes](/system-design/core-concepts/10-indexing-and-query-optimization), and pool connections.
2. Cache results that are read again and again.
3. Archive cold data and use table partitioning.
4. Add read replicas for reads that can tolerate lag.
5. Buy a bigger primary and faster storage.

None of these grows single-writer capacity forever. Each can save you years of cross-shard operational work. Shard when measured write throughput, working set, storage, restore time, tenant isolation or data residency still exceeds one machine after those steps. Count replication and rebuild headroom: a disk at 90% is already too late, because copying data out needs time and free space.

Then say out loud what you are giving up: cross-shard joins, global unique constraints, ordered global pagination, multi-key transactions and a simple consistent backup.

## Failure modes

### Even bytes, uneven load

Measure requests, write bytes, lock time and result size **per partition**. A celebrity can saturate one machine while average bytes per shard look perfect. Hashing the celebrity's ID again only picks a different hot machine.

| Problem | Fix | New cost |
|---|---|---|
| Many independent writes to one key | Split into `(key, bucket)` sub-keys | Full reads gather B pieces, ordering is harder |
| Many reads of one value that rarely changes | Copy it to several nodes, add a small local cache | A freshness policy |
| One balance or one scarce-seat counter | Keep it serialized, queue or batch in front of it | Its throughput is bounded by one writer |
| One huge tenant | Give it a dedicated shard through the directory | Idle capacity and more placement work |

The third row is the trap. Salting a key that guards an invariant breaks the single atomic check, unless you add a protocol that hands each piece its own share of the quota.

Range sharding has the opposite problem. Recent time ranges are lovely to scan and expire, but they take every insert. Split the active range further, batch writes, or use a compound key that spreads writes and still lets you prune by time.

### Moving data while serving it

Rebalancing is a change of ownership, so give it explicit states:

1. **Copy** a consistent snapshot of the slot to the destination.
2. **Catch up** by replaying changes made during the copy. The source stays in charge, with a clear rule for forwarding or dual writing.
3. **Cut over** once the destination has applied the required position. Publish a newer map version, drain old routes, and make the old owner reject or forward stale writes.
4. **Clean up** only when the destination is durable and no client still uses the old version.

Throttle the copy, because it competes with live traffic for disk, network, compaction and index building. Moving only 1/N of the keys can still be terabytes. Keep headroom, and do not let autoscaling or deploys keep starting new transfers.

For a cache, "migration" can be as simple as a burst of misses, because values can be rebuilt. For a database, an empty destination is data loss. They need different procedures even when they share a hash ring.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "We shard the database" | Name the key, the queries it serves in one shard, and the ones it does not |
| "Hash the ID mod N" | Fixed slots or consistent hashing, so adding a machine moves a small part |
| "Consistent hashing fixes hot keys" | It reduces movement. A hot key still lands on one node |
| "We join across shards" | Keep a second copy keyed for that read, or move it to search or analytics |
| "We add shards when the disk fills" | Plan earlier, since moving data needs spare capacity |
| "Sharding scales reads and writes" | Only for requests that route to one shard |

## 60-second recall

- **Order:** access paths, then partition key, then placement.
- **Key:** many values, stable, present in the hot queries.
- **Placement:** fixed slots plus a versioned map. Plain modulo moves almost everything.
- **Invariants:** keep what must commit together on one shard.
- **Reverse reads:** a second copy or a lookup table, not scatter-gather.
- **Skew:** split independent work, keep guarded counters serialized.
- **Rebalance:** copy, catch up, cut over by version, then delete.

:::depth Senior | Unique emails and IDs across shards | A unique constraint only covers one shard, so global uniqueness needs its own owner.
Users are sharded by `user_id`, and two signups with the same email land on different shards. Each local unique index passes. Both succeed.

Give uniqueness its own table, sharded by email, and claim the email before creating the user:

```
INSERT INTO email_claim (email, user_id, status)
VALUES (:email, :new_id, 'PENDING');      -- primary key is email
-- then create the user on the user_id shard
UPDATE email_claim SET status = 'ACTIVE' WHERE email = :email AND user_id = :new_id;
```

The first insert arbitrates. If the process dies before creating the user, a sweeper looks for old `PENDING` rows, checks whether the user exists, and either activates or releases the claim. It must ask the user shard first, or it can free the email of an account that was in fact created. Before releasing, it must also block the slow signup, for example with a tombstone for `new_id` on the user shard that makes a late create fail. A retry of the same signup should reuse `new_id` so it recognises its own claim.

The same table doubles as the login lookup, so `email -> user_id` costs one routed read.

IDs have a similar problem. A per-shard sequence collides. Use IDs that are unique without coordination, or hand each shard a distinct range, as in the [ID generator](/system-design/problems/04-unique-id-generator). Time-ordered IDs keep indexes compact but concentrate inserts if you also range-shard on them.
:::

:::depth Senior | Fencing a stale route during cutover | A router with an old map must be refused by the data node, not trusted.
The map moves slot 17 from shard A to shard B at version 42. One application server missed the update and still sends writes to A. If A accepts them, they are lost: nobody reads slot 17 from A any more.

Refuse at the owner. Each shard stores which slots it owns and at what version, and checks in the same transaction as the write:

```
BEGIN;
SELECT version FROM owned_slots
 WHERE slot = 17 AND state = 'OWNER' FOR SHARE;   -- no row: reject
INSERT INTO messages (...) VALUES (...);
COMMIT;
```

The cutover updates that row to `MOVED`. The share lock makes it wait for writes already in flight, then blocks new ones. Only then does B become the owner, after it has applied everything A committed. The rejected client refreshes its map and retries with the same operation ID, so a write that did commit before the move is not applied twice.

The expected pause is a short write stall on one slot, often well under a second, while the last changes replay. Say that honestly instead of promising zero downtime.
:::

:::depth Staff | Choosing a key you can live with for years | Keys chosen for today's query become migrations when the product changes.
Suppose a B2B product shards by `tenant_id`. Every query is tenant-scoped, joins stay local and isolation is easy. Then one customer grows to 30% of all traffic.

Three escapes exist, in rising order of cost. Move that tenant to its own shard using the directory, which is cheap if you planned for a directory. Split only that tenant by a second field, such as `(tenant_id, project_id)`, which needs queries to carry the project. Re-shard everyone by a finer key, which means dual writes, a backfill, verification by comparing counts and checksums, a switch of reads, and finally removal of the old path.

Two habits keep the door open. Put the future sub-key into primary keys early, even while routing ignores it. Route through logical slots and a directory from the first day, so physical moves are routine.

In an interview, naming the largest tenant or account as the first thing likely to break your key is a strong signal. It shows you sized the skew and not only the average. A follow-up is usually "how would you move it live?", and the four ownership states above are the answer.
:::
