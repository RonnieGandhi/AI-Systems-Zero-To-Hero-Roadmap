ZooKeeper and etcd are small, strongly consistent stores that many machines use to agree on things: who is the leader, which servers are alive, what the current configuration is.

> **The answer in 30 seconds.** Use a coordination service for a small amount of critical metadata that changes rarely and must never be contradictory. Run three or five nodes, and a write succeeds only when a majority stores it. Membership is a key that disappears when its owner stops renewing it. A lock or leadership from this service is only safe if the resource being protected also rejects stale owners.

## When to reach for it

| You need | Use this for it | Think twice when |
|---|---|---|
| Elect one leader | Compare-and-set on a key with a lease | A database row with a lease column is enough |
| Know which instances are alive | Keys that expire with a session or lease | DNS and load balancer health checks already do it |
| Share configuration and react to changes | Watches | Config changes only at deploy time |
| Assign shards to workers | A small ownership map | Kafka consumer groups already assign the work |
| Store user data or events | Not this | Use a database or a log |
| Lock per user request at high rate | Not this | Every lock is a replicated disk write |

Many systems need the capability without running it. Kubernetes already stores its state in etcd, and your database or cloud platform may offer leases.

## How it works

### Majority agreement

One node is the **leader**. Every write goes to it, it appends the write to its log, and sends it to the others. Once a majority has saved it to disk, it is committed. etcd uses the Raft protocol and ZooKeeper uses ZAB. Both follow this shape.

| Nodes | Majority | Failures survived |
|---|---|---|
| 3 | 2 | 1 |
| 4 | 3 | 1 |
| 5 | 3 | 2 |

Four nodes are no better than three, so use odd numbers. Five lets you take one down for maintenance and still survive a failure.

If the network splits, only the side with a majority can accept writes. The minority stops. That is deliberate: it chooses consistency over availability, as in [CAP and consistency models](/system-design/core-concepts/07-cap-theorem-and-consistency-models).

```board
title: Registration and discovery
w1 [0,0] white: API instance | registers with a lease
follower [1,0] blue: Follower | forwards writes
leader [2,0] green: Leader | orders every write
f2 [3,0] blue: Follower | stores the log
lb [1,1] white: Router | watches the prefix

w1 -> follower
follower -> leader
leader -> f2
follower ..> lb: watch events
```

### The two data models

| | ZooKeeper | etcd |
|---|---|---|
| Shape | A tree of nodes, like a file system | Flat sorted keys, read by prefix |
| Liveness | **Ephemeral** nodes, removed when the session ends | Keys attached to a **lease** with a TTL |
| Unique ordering | Sequential node names | A global revision number |
| Atomic change | Versioned writes, `multi` | Transactions: compare, then put or delete |
| Change feed | Watches, classically one-time | Watch a key or prefix from a revision |
| Size limit | About 1 MB per node | About 1.5 MB per request |
| Typical users | Hadoop, HBase, older Kafka | Kubernetes, many newer systems |

For a new system, pick etcd. Pick ZooKeeper when software you run already depends on it. Kafka has replaced its ZooKeeper dependency with a built-in Raft quorum.

### Service discovery

```
etcdctl lease grant 10                          # returns a lease ID
etcdctl put /svc/api/i-7 10.0.4.7:8080 --lease=<id>
etcdctl lease keep-alive <id>                   # while the process is healthy
etcdctl get /svc/api/ --prefix                  # who is there
etcdctl watch /svc/api/ --prefix                # tell me about changes
```

If the instance crashes, it stops renewing and the key vanishes after the TTL. Routers watching the prefix remove it.

The TTL is a trade. A short one notices death quickly but removes healthy instances during a long garbage collection pause or a brief network blip. Something around 10 seconds is a common start. Callers must still handle a dead address, because there is always a window.

Routers should keep the last known list in memory. If the coordination service goes down, serving from a slightly old list is far better than serving nothing.

### Leader election

In etcd, candidates race to create the same key only if it does not exist:

```
txn:
  if   create_revision("/leader/billing") == 0
  then put "/leader/billing" = me, with my lease
  else read who holds it
```

One wins. The others watch the key and try again when it disappears.

In ZooKeeper, each candidate creates an **ephemeral sequential** node such as `/election/n_0000000012`. The lowest number leads. Every other candidate watches only the node just below its own. When the leader dies, exactly one candidate wakes, instead of all of them rushing at once. The same recipe builds a fair lock.

Do not write these recipes by hand in production. Use `clientv3/concurrency` for etcd or Apache Curator for ZooKeeper.

### A lock is not a guarantee

A leader pauses for 20 seconds. Its lease expires. A new leader is elected. The old one wakes up and, for a moment, still believes it leads, and writes to the database.

No timeout setting removes this. The fix is a **fencing token**: a number that only increases, issued with leadership, and checked by whatever you are protecting.

```sql
UPDATE jobs SET owner_epoch = 34, payload = $1
WHERE  id = $2 AND owner_epoch <= 34;
```

The old leader carries 33 and its update matches nothing. In etcd the revision at which the lock key was created works as the token. In ZooKeeper use the transaction ID or the sequence number. See [control planes and fencing](/system-design/playbooks/control-plane-and-fencing).

### Reads can be stale

| Read | etcd | ZooKeeper |
|---|---|---|
| Default | Linearizable: reflects every completed write, confirms with the leader | Served by the connected server, may lag |
| Other option | `serializable`: local, faster, may be stale | `sync` before reading to catch up |

For "what is the current config for display", stale is fine. For "am I still the owner", it is not. Even a fresh read can be out of date a millisecond later, so put the check inside the write.

## Scaling and failure

Adding nodes does **not** add write capacity. Every node stores everything, and more voters means more copies to confirm. Expect thousands to low tens of thousands of writes a second on fast disks, depending on size and hardware. Treat that as a ceiling to stay far under.

To scale reads, use watches and local caches, serve stale reads where safe, or add non-voting ZooKeeper observers. To scale writes, split unrelated concerns into separate clusters. Kubernetes can keep its high-churn events in their own etcd.

| Problem | Symptom | Response |
|---|---|---|
| Slow disk | Missed heartbeats, repeated elections | Dedicated SSDs, watch fsync latency |
| Majority lost | No writes | Restore quorum, or rebuild from a snapshot |
| Leader dies | A short write pause during election | Clients retry with backoff |
| etcd over its space quota | Cluster rejects writes | Compact, defragment, clear the alarm |
| Thousands of watchers on one key | Notification storm | Narrower watches, jittered re-reads |
| Spread across distant regions | Every write pays the round trip | Keep voters close, one cluster per region |

etcd keeps old revisions until they are compacted, and its default storage quota is 2 GB. That small default tells you what it is for.

**Treat a watch as a hint to re-read, not as your source of truth.** A client that was disconnected may have missed intermediate states. etcd lets you resume from a revision, unless that revision has been compacted, in which case you list everything again and then watch from there.

## When not to use it

- Storing large values, high write rates or anything that grows with your user count.
- As a message queue. Watchers have no acknowledgments or consumer groups.
- For a lock on every checkout. Use a conditional write in the database that holds the stock.
- To share a config file that changes monthly. Ship it with the deployment or keep it in object storage.
- When a lease row in your existing database does the job, as in many [job schedulers](/system-design/problems/28-distributed-job-scheduler).

See the designs for [ZooKeeper itself](/system-design/problems/106-distributed-coordination-zookeeper), [service discovery](/system-design/problems/88-service-discovery) and a [distributed lock manager](/system-design/problems/29-distributed-lock-manager).

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "ZooKeeper gives us a lock, so it is safe" | The resource checks a fencing token |
| "Add nodes to handle more writes" | More voters make writes slower, so split the domain |
| "All reads are up to date" | Name the read mode and what staleness costs |
| "Store the job queue in etcd" | It holds ownership and metadata, not the work |
| "Four nodes for safety" | Three or five |
| "If it is down, the system is down" | Data paths keep running on cached state |

## 60-second recall

- **Purpose:** small, critical metadata that everyone must agree on.
- **Writes:** through one leader, committed by a majority.
- **Size:** three tolerates one failure, five tolerates two.
- **Liveness:** ephemeral nodes or leases.
- **Election:** create-if-absent, or lowest sequence number.
- **Safety:** fencing tokens at the resource.
- **Limits:** no write scaling, small data, stale reads where chosen.

:::depth Senior | Keep the data plane alive | Coordination should not sit on every request.
A router that asks etcd for the backend list on each request has turned a metadata store into a bottleneck and a single point of failure. Load the list once, watch for changes, and route from memory.

Then decide what happens when the coordination service is unreachable. For routing, keep the last list and rely on health checks to skip dead backends. For feature flags, keep the last values and know the safe default for a cold start. For exclusive ownership, the answer is the opposite: a holder that cannot renew its lease must stop working before the lease can expire elsewhere.

That last rule needs care with clocks. Measure the lease from when you **sent** the renewal, not from when the reply arrived, and stop with a margin. It still is not a proof, which is why fencing matters.

Restarts deserve a thought too. If every client reconnects and lists everything at once after an outage, the recovering cluster falls over again. Back off with jitter, and resume watches from the last revision where possible.
:::

:::depth Senior | What a new leader must do | Winning the election is the start of the work.
The new leader may inherit half-finished actions from the old one. It must not assume its memory matches reality.

Read the desired state from the coordination store. Observe the actual state from the workers or the database. Then take the steps that close the gap, each safe to repeat. This reconcile loop is how Kubernetes controllers work, and it survives missed events because it compares states instead of replaying messages.

Stamp every command with the leadership epoch. Workers remember the highest epoch they have seen and refuse lower ones. Without this, a delayed "stop shard 4" from the old leader can undo the new leader's assignment.

For shard assignment, move ownership in two steps: tell the old owner to stop and wait for its acknowledgment or lease expiry, then grant the new owner. Granting first gives you two writers. The gap is a brief unavailability of that shard, and that is the right trade when duplicates corrupt data.
:::

:::depth Staff | Recovering a lost quorum | Forcing a new cluster can rewrite history.
Two of three nodes are destroyed. The survivor cannot commit anything, correctly, since it cannot know whether the others accepted writes it never received.

The recovery options restore from a snapshot or force a new single-member cluster from the survivor. Both can lose committed writes. Revision numbers can then go **backwards**, which breaks fencing tokens and confuses watchers that remember a higher revision.

After such a restore, assume every lease holder and cached view is wrong. Restart or re-register clients, and jump the token space forward, for example by storing an epoch prefix that you increase by hand during recovery. etcd offers options on restore to bump the revision for this reason.

Prevent the situation: spread three or five voters across three failure zones, never two, because one of two zones holds the majority and losing it stops everything. Take snapshots on a schedule and practise the restore. A recovery runbook that nobody has run is a guess.
:::
