Consistent hashing decides which node owns a key, in a way that moves very few keys when a node joins or leaves. That is the whole point, and everything else is engineering around it.

> **The answer in 30 seconds.** Place nodes and keys on a ring by hashing them. A key belongs to the first node clockwise from it. Adding a node takes keys only from its neighbours, about one in N+1, where `hash(key) % N` would move most of them. Give each machine many positions (virtual nodes) to even out the load. It does not fix hot keys, replicate data or move data for you.

## Why it matters

The obvious way to spread keys over servers is `node = hash(key) % N`. It works until N changes. Then the divisor changes and almost every key maps somewhere new.

Move from 4 to 5 nodes with 10 million keys:

| Scheme | Keys that move | Why |
|---|---|---|
| `hash % N` | About 8 million | Only a fifth keep the same remainder |
| Ring | About 2 million | Only what the new node takes |

In a cache, moving 80% of keys means a flood of misses and a database that receives load it never sized for. In a database, it means copying most of the data across the network while serving traffic.

On a balanced ring, adding one node to N moves about `1/(N+1)` of the keys, and removing one moves about `1/N`. You meet this in caches, Dynamo-style databases and any system that assigns keys to a changing set of workers.

## How it works

### The ring

Hash each node to a position in a large circular number space. Hash each key into the same space. The key belongs to the first node at or after it, wrapping past the end to the start.

Three nodes sit at positions 10, 60 and 120. Four keys hash to 15, 35, 80 and 150.

```board
title: Each key walks clockwise to a node
s1 [0,0] green: S1 at 10
s2 [1.5,0] green: S2 at 60
s3 [3,0] green: S3 at 120
k150 [0,1] white: K3 at 150 | wraps to the start
k15 [1,1] white: K4 at 15
k35 [2,1] white: K1 at 35
k80 [3,1] white: K2 at 80

s1 -> s2: clockwise
s2 -> s3: clockwise
k150 ..> s1
k15 ..> s2
k35 ..> s2
k80 ..> s3
```

Now remove S2. K1 and K4 move to S3, the next node along. K2 stays on S3 and K3 stays on S1. Nothing else changes, because no other key's next node changed.

### The lookup

Keep the positions in a sorted array and binary search it.

```python
from bisect import bisect_left

tokens = [1000, 2500, 5000, 6000, 7500]
owner  = ["A",  "B",  "A",  "C",  "B"]

def node_for(key_hash):
    i = bisect_left(tokens, key_hash)
    return owner[i % len(tokens)]     # past the last token wraps to the first

node_for(3000)  # "A"  (next token is 5000)
node_for(9000)  # "A"  (wraps to 1000)
```

The cost is `O(log V)` where V is the number of tokens, not the number of machines. Use a fast hash that spreads well and never changes between versions or languages. It does not need to be cryptographic. Cassandra, for example, uses Murmur3 by default.

Three events matter:

- **Join.** The new token claims only the range between the token before it and itself. Copy that data before the node is treated as ready.
- **Leave.** The next tokens absorb its ranges. The data must already be replicated or be rebuilt. Moving few keys is not the same as keeping them safe.
- **Route.** Every client or coordinator must use the same version of the ring. A stale copy sends writes to the old owner.

### Virtual nodes

With one position per machine, the gaps between positions are very uneven, so some machines own far more than others. And when a machine dies, its whole load lands on one neighbour, which may then fail too.

The fix is to give each physical machine many positions.

```
S1 -> positions 10, 250, 500
S2 -> positions 80, 320, 560
```

More tokens mean more small ranges, which average out. With `T` tokens per machine, the relative spread of load is roughly `1/sqrt(T)`: about 10% with 100 tokens each and 7% with 200, so the busiest machine can still sit 15 to 25% above average. A dead machine's ranges also scatter across many survivors.

There is no magic number. More tokens mean a bigger routing table and more transfers to coordinate. Give a machine with twice the capacity twice the tokens. Some newer systems assign evenly sized ranges deliberately instead of relying on random positions.

### Replication

One owner per key is not enough for a database. In a Dynamo-style store with replication factor 3, walk clockwise from the key until you have **three different physical machines**, skipping extra virtual nodes of a machine you already picked. Also require different racks or zones, so one failure cannot take every copy.

That list is called the preference list, and the [key-value store](/system-design/problems/03-key-value-store) design uses it. A coordinator writes to the replicas and waits for W acknowledgements, and reads from R of them. With `R + W > N` the two sets share at least one replica (here N means copies, not cluster size). That helps a read see the latest write, but it does not by itself give [linearizable behaviour](/system-design/core-concepts/07-cap-theorem-and-consistency-models) under concurrent writes.

If a home replica is down, a **sloppy quorum** writes to a stand-in that keeps a hint and hands the data back later. Writes stay available, but the ring no longer tells you where every newest copy is. Read repair and background comparison (anti-entropy, often with [Merkle trees](/system-design/core-concepts/27-merkle-tree)) close the gap.

A cache is different. If ownership moves, the new owner simply misses and reloads from the database. A database must transfer the data. Do not describe both as "just go to the next node".

## Choosing and trade-offs

| Scheme | Lookup | When nodes change | Use when |
|---|---|---|---|
| Modulo | `O(1)` | Most keys move | The bucket count is fixed, or a full rehash is cheap |
| Ring with virtual nodes | `O(log V)` | Only ranges next to changed tokens move | Dynamo-style databases and client-routed caches |
| Rendezvous (highest random weight) | `O(N)` | Only keys of the changed node move | A small or medium set of nodes and simple client code |
| Jump consistent hash | `O(log N)`, almost no memory | Minimal | Numbered buckets added or removed at the end only |
| Fixed slots | `O(1)` plus a slot map | Chosen slots are moved | Your system already provides it |

**Rendezvous hashing** is worth knowing because it is tiny. Score every node for the key and take the highest. Replicas are simply the top R.

```python
def node_for(key, nodes):
    return max(nodes, key=lambda n: hash64(n + key))
```

**Redis Cluster is not a ring.** It hashes each key into one of 16,384 slots and keeps an explicit table of which node holds which slot. Say that, and see [Redis](/system-design/technologies/redis-as-derived-state) for the details.

My advice for an interview: name a ring with virtual nodes for a self-built distributed cache or key-value store, and say what your chosen database already does otherwise.

### Do not use a ring to pin connections

Hashing can send a user to the same gateway, but it cannot move a live TCP connection. If that gateway dies, the socket dies with it. Recovery needs heartbeats, reconnect with jitter, re-registration and a history the client can resume from.

Long connections also stay where they are when membership changes. New connections spread out, while old servers stay loaded until you drain them. That is why the [chat design](/system-design/problems/07-real-time-chat) keeps a registry of which gateway holds each device and stores messages durably, instead of relying on a hash.

For stateless requests, ordinary [load balancing](/system-design/core-concepts/14-load-balancing-algorithms) is better. Hash-based stickiness earns its place only when local state or cache warmth saves real work.

## Failure modes

**Hot keys.** Even keys do not mean even load. One viral key sits at one position, and virtual nodes do nothing for it. Options: cache it in the application, copy a read-only value to several nodes, merge concurrent requests for it, or split a counter into parts and add them on read. Splitting something that needs one serial order changes its meaning.

**Overloaded node.** Bounded-load hashing sends a request to the next candidate when a node is above a set share of the average. It is an extra rule with its own consistency implications, not part of the plain ring.

**Unsafe handover.** A ring update can look atomic while data is still copying. A safe move has explicit states:

```
1. new owner joins as "pending"
2. writes go to old and new owner
3. copy the existing range in the background, never overwriting a newer version
4. reads switch once the copy is complete
5. old owner deletes the range
```

**Rebalancing overload.** Moving less data is still moving data. It competes for disk, network and compaction with live traffic. Limit its rate and watch the oldest unfinished range.

**Cold cache.** A new cache node owns keys it has never seen. Warm it, or merge duplicate misses, as in the [distributed cache](/system-design/problems/27-distributed-cache) design.

**Flapping.** A node that keeps leaving and rejoining triggers repeated movement. Wait before rebalancing, and never let movement start faster than it can finish. Keep spare capacity for rebuilding replicas after a failure.

**Disagreeing views.** Two routers with different rings write the same key to different places. Version the ring, spread it through one authority or a [gossip protocol](/system-design/core-concepts/28-gossip-protocol), and have nodes reject requests carrying an old version.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Consistent hashing balances the load" | "It bounds key movement. Virtual nodes even out ranges, and hot keys need separate handling" |
| "Adding a node is free" | "About 1/(N+1) of keys move, and I throttle that transfer" |
| "Replicas go on the next two positions" | "The next two distinct machines, in different zones" |
| "Redis Cluster uses consistent hashing" | "It uses 16,384 fixed slots with a slot map" |
| "Hash users to a chat server and we are done" | "Sockets cannot move, so I need reconnect and durable history" |

## 60-second recall

- **Problem:** `% N` moves almost everything when N changes.
- **Ring:** hash both, walk clockwise, wrap around. Lookup is a binary search.
- **Change:** about 1/(N+1) moves on join, 1/N on leave.
- **Virtual nodes:** even ranges and spread the load of a dead node.
- **Replicas:** next distinct machines, across zones.
- **Not solved:** hot keys, data transfer, stale ring views, live connections.
- **Alternatives:** rendezvous, jump hash, fixed slots.

:::depth Senior | Rendezvous versus the ring | No tokens, no ring, and replicas come for free.
For each key, hash every node together with the key and sort by the result. The top node owns it, and the next R minus 1 are its replicas. When a node disappears, only the keys it won change hands, and each goes to its own second choice, so the load of a dead node spreads evenly without any virtual nodes.

The cost is scoring all N nodes per lookup. With 20 nodes that is 20 cheap hashes, which is nothing. With 10,000 nodes it matters, and you would group nodes into a hierarchy or use a ring.

Weighting is possible with a weighted score formula, so bigger machines win more often.

Choose rendezvous for a load balancer or a small cache pool where clients know the full node list. Choose a ring or explicit range assignment when you need to list the ranges a node owns, since a database streaming data wants to say "send me everything between these two positions" and rendezvous has no ranges to name.

In an interview, offering it as the alternative and giving that reason shows you understand both.
:::

:::depth Staff | Hot keys survive every hashing scheme | One key maps to one place, however clever the map.
A cache cluster runs 20 nodes at 30% CPU. A celebrity posts, and one key takes 200,000 reads a second. Its node saturates, requests time out, and if the client fails over to the next node, the load follows and takes that one down too. This chain can walk around the ring.

First detect it: sample request keys on the client or server and track the top few. Then pick a fix by the kind of value. A read-only object can be cached in application memory for a second or two, which turns 200,000 reads into one per application server per second. It can also be written under `key#1` to `key#8` and read from a random one, at the cost of eight updates on each change and brief disagreement between copies.

A counter can be split across shards and summed on read. A lock or a balance cannot be split this way. There the honest answer is admission control: queue, batch or reject.

Never fail over blindly to the next node for an overloaded key. Shed instead.
:::

:::depth Staff | Who owns the ring | The algorithm is easy, agreeing on the membership is the hard part.
Every description of consistent hashing assumes all parties know the same node list. In production something must provide it.

One choice is a **central source**: a coordination service or control plane publishes a versioned ring, and clients watch it. Changes are ordered and easy to reason about, and clients keep the last version if the service is briefly down. The other is **gossip**: nodes swap membership information with random peers, which has no central piece but lets different nodes hold different views for a while.

Either way, attach a version or epoch to requests. A node that sees an older version replies with the new map rather than accepting a write it may no longer own. This is the same idea as Redis answering `MOVED`.

Separate "is it alive" from "does it own data". A missed heartbeat should not immediately move terabytes. Many databases treat a brief failure with hinted writes and replica reads, and move ownership only when an operator or a long timeout declares the node gone.
:::
