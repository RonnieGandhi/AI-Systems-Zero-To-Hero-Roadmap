Which server is the leader? Who holds the lock? Which workers are alive? A coordination service answers these for a whole fleet, so it must stay correct when machines pause, die or get cut off from each other.

> **The answer in 30 seconds.** Run five servers holding the same small tree of nodes in memory. One leader orders every write and commits it once three have logged it. Any server in touch with the leader answers reads. Clients keep a session, and nodes tied to a session vanish when it expires, which gives you membership, election and locks.

## Functional requirements

1. A tree of small named nodes: create, read, update, delete, list children.
2. Temporary (ephemeral) nodes that disappear with the client's session, and numbered (sequential) nodes.
3. Watches that notify a client when something changes.
4. Conditional writes by version, and several writes applied as one.

**Out of scope:** storing large files, message streaming and use across distant regions.

**Ask before designing:** what will clients build on it (locks, election, configuration), does all the data fit in one server's memory, and may a read be slightly out of date?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Consistency | All servers apply writes in one order | A single leader |
| Fault tolerance | Survive 2 of 5 servers failing | Majority quorum |
| Read latency | p99 under 2 ms | Serve reads from local memory |
| Write latency | p99 under 10 ms | Fast log disk, servers close together |
| Availability | 99.99% | Automatic leader election |

Under a network split, the minority side refuses writes. That is the point of the design, so say it early.

## Capacity estimates

Take 1 million nodes of 256 bytes, 100,000 reads and 10,000 writes a second, and 50,000 sessions.

| Estimate | Working | So what |
|---|---|---|
| Data size | 1M × 256 B = 256 MB, near 500 MB with overhead | Every server keeps all of it in memory |
| Reads | 100,000 ÷ 5 = 20,000 per server | Reads scale by adding servers |
| Writes | 10,000 a second, all through one leader | Writes do not scale by adding servers |
| Log flushes | At 2 ms a flush, one disk does 500 a second | Each flush must carry about 20 writes |
| Sessions | 50,000 ÷ 5 = 10,000 per server | Heartbeats are a real load |

The sentence to say aloud: **there is no sharding here, because a single order for every write is the product.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Node (znode) | Up to 1 MB of data, versions, access rules | Path |
| Session | Client id, password and timeout | Session id |
| Watch | Who to tell about a path | Path, on the connected server |
| Transaction | One write with its global order number | zxid |
| Log and snapshot | Everything needed to rebuild memory | zxid, on each server's disk |

The fields on a node are what every recipe is built from:

```
znode /locks/report/lock-0000000012
  data            small byte array
  czxid           zxid of the write that created it
  mzxid           zxid of the write that last changed its data
  version         +1 on every data change, used for compare-and-set
  cversion        +1 on every change to its children
  ephemeralOwner  owning session id, or 0 if the node is permanent

zxid = [ 32-bit epoch | 32-bit counter ]     one order for the whole tree
```

The truth is the replicated log. The tree in memory is what you get by applying that log in order, and a snapshot is only a shortcut for replaying it. Watches are not replicated at all: each server remembers the watches of the clients connected to it.

## API design

```
create(path, data, PERSISTENT | EPHEMERAL, sequential?)  -> actual path
getData(path, watch)      getChildren(path, watch)     exists(path, watch)
setData(path, data, expectedVersion)                   -> new version
delete(path, expectedVersion)
multi([check, create, setData, delete, ...])           all or nothing
sync(path)                                             catch up, then read
```

A wrong `expectedVersion` fails the write, which is compare-and-set.

Two retry rules matter more than the method list:

- **Connection loss means unknown.** The write may or may not have committed. Reconnect and read before trying again. If you retry a conditional write and get "bad version", your own first attempt may be the reason.
- **Session expired means start over.** Your temporary nodes are gone. Open a new session and re-register, and stop any work that depended on a lock.

## High-level design

### Should every read go through the leader?

| | Read from any server | Read through the leader or a quorum |
|---|---|---|
| Freshness | May lag slightly | Sees the latest committed write |
| Read capacity | Grows with servers | Limited by the leader |
| Used by | ZooKeeper | etcd by default |

**My advice:** for this problem, serve reads locally and offer `sync` for the moments that need fresh data. A client still sees its own writes and never goes back in time, because a server that is behind the client's last seen zxid will not accept its connection. If you are picking a tool for a new system, etcd is usually the simpler choice because reads are up to date by default. Pick ZooKeeper when existing software needs its primitives. (Kafka 4.0 and later no longer use it.)

> See [CAP Theorem](/system-design/core-concepts/07-cap-theorem-and-consistency-models) and [ZooKeeper and etcd](/system-design/technologies/coordination-and-discovery).

### Draw this

```board
group green Voting quorum of five: leader followers
group blue Read scale: observers

clients [0,0] white: Clients | session and heartbeats | cache plus watches
follower [1,0] white: Any server | serves reads | forwards writes
leader [2,0] green: Leader | assigns zxid | tracks sessions
followers [3,0] green: Other followers | log, then acknowledge
tree [1,1] yellow: In-memory tree | full copy on every server
disk [2,1] yellow: Log and snapshots | fsync before ack
observers [3,1] blue: Observers | serve reads | do not vote
locks [0,1] red: Expiry and watches | delete ephemerals, notify

clients -> follower
follower -> leader
leader -> followers
follower -> tree: read
leader -> disk
leader ..> observers: inform
locks ..> clients
```

Build it up in this order:

1. **One server:** a tree in memory with a log on disk.
2. **It dies:** replicate to five, with a leader and majority commit.
3. **Too many reads:** answer them locally, then add observers.
4. **Clients die:** sessions, ephemeral nodes and watches.

### One leader election, end to end

Three copies of a billing service want exactly one of them to be active.

1. Each opens a session, agreeing a timeout with the server (say 10 seconds).
2. Each creates an ephemeral sequential node under `/election/billing`. Three writes go to the leader and get numbers 1, 2 and 3.
3. Each lists the children. The owner of number 1 is the primary. Number 2 watches number 1, and number 3 watches number 2.
4. The primary passes its node's `czxid` with every write to the billing database, which refuses anything older.
5. The primary's machine dies and its heartbeats stop.
6. After 10 seconds of silence the leader commits a "close session" transaction, which deletes node 1.
7. The server holding number 2's watch sends one event. Number 2 lists again, sees it is lowest and takes over.
8. If the old machine comes back, it is told its session expired. It rejoins at the back of the line.

The takeover time is mostly the session timeout, not the election recipe.

## Deep dives

### What happens on a write?

**The obvious approach** has the leader apply the write, reply, and copy it to the others afterwards. If the leader dies in that gap, a client was told "done" about data that no longer exists. A lock granted that way can be granted twice.

**Instead**, nothing is applied until a majority has it on disk:

1. The server receiving the write forwards it to the leader.
2. The leader checks the access rules and expected version, gives it the next **zxid** and proposes it.
3. Each follower appends it to its log, flushes and acknowledges.
4. With **three of five** (the leader counts), the leader sends a commit.
5. Servers apply it in zxid order, and the server the client is connected to replies.

Two details make this work under load. First, the leader checks the version against **pending** changes as well as committed ones. It has many proposals in flight, so two writers both expecting version 7 must not both pass. Second, it turns the request into its result ("set data, version becomes 8") before proposing it, so applying a transaction twice is harmless.

**Why the disk is the limit:** at 10,000 writes a second, one flush per write would need a flush every 0.1 ms. Servers instead let writes queue while a flush runs and cover them all with the next one. Give the log its own SSD, because a slow flush slows every write in the cluster.

This protocol is called ZAB, and Raft would do the same job.

**What fails next:** a follower is slow. It does not matter, because the leader only waits for the fastest two of four. If it falls too far behind, the leader drops it and sends it the missing entries, or a whole snapshot, when it returns.

> More in [Replication](/system-design/core-concepts/08-replication-failover-and-leader-election) and [Write-Ahead Logging](/system-design/core-concepts/23-wal-and-data-durability).

### How does a new leader avoid losing or inventing writes?

**The obvious approach** is "the next server in the list takes over". It may never have received the last few commits, and it would carry on as if they had not happened.

**Instead**, servers vote, comparing the epoch, then the highest zxid in each log, then server id as a tie-break. A server only votes for a candidate at least as up to date as itself, and the winner needs three votes. Every committed write is on three servers, and any two groups of three in five share a member. So the winner has every committed write.

It then does two things before accepting new work:

1. **Raises the epoch**, the high half of the zxid. Followers that accepted the new epoch refuse proposals from the old one.
2. **Synchronises followers**: send missing entries, or tell a follower to discard entries only the old leader had.

```diagram
epoch 4 leader L1                epoch 5 leader L2
log: 4.1  4.2  4.3  4.4          log: 4.1  4.2  4.3  5.1
     |--- on 3 ---|  ^                                ^
       committed     |                                new write
                     only L1 had it: never acknowledged,
                     so L1 discards it when it rejoins
```

A proposal logged by only one or two servers was never acknowledged. It may survive (if the winner has it) or vanish. That is why a client that saw no reply must read before retrying.

**The trap:** the old leader was only paused and wakes up believing it leads. It can propose all it likes, but the followers are in a newer epoch and it cannot collect a majority.

**What breaks:** writes stop for the whole election and sync. A crashed process is noticed at once because its connections close. A frozen one is noticed only after missed heartbeats, several seconds with typical settings. Clients must tolerate that pause. Servers cut off from the majority stop serving clients by default, unless you turn on a read-only mode and accept stale answers.

### How do you build a lock that does not stampede?

**The obvious approach** is that everyone tries to create `/locks/report`, one wins, and the rest watch it. With 1,000 waiters, each release wakes all of them, one succeeds and 999 watch again. Draining the queue costs about 500,000 wake-ups, each followed by a request to the same leader.

**Instead**, make a queue out of numbered nodes:

```diagram
/locks/report/
  lock-0000000011   client A   <- lowest number: holds the lock
  lock-0000000012   client B   watches ...11
  lock-0000000013   client C   watches ...12
```

```
me = create("/locks/report/<myUuid>-lock-", EPHEMERAL, sequential)
loop:
    kids = getChildren("/locks/report") sorted by number
    if me is first: return held
    prev = the node just before me
    if exists(prev, watch=true): wait for the event
    # otherwise prev is already gone, so look again
```

Each waiter watches **only the node just before it**, so one release wakes one client.

Three details separate a working recipe from a whiteboard one:

- **Re-list after waking.** The predecessor may have given up without ever holding the lock. Being woken does not mean it is your turn.
- **The lost create reply.** If the connection drops during `create`, the node may exist with a number you never learned. It belongs to your live session, so it will not expire, and the queue blocks behind it forever. The unique id in the name lets you list the children and find it.
- **Release by delete.** Unlock deletes your node. Expiry is the safety net, not the normal path.

Read locks follow the same shape: a reader watches the nearest writer ahead of it, not the nearest node.

**What breaks:** one lock with 1,000 waiters is now cheap to hand over, but it still runs one holder at a time through quorum writes. If you need thousands of lock operations a second on one key, rethink the work rather than tune the lock.

### When is a client dead, and is its lock then safe?

The client pings its server, and the leader tracks every session's deadline. After the session timeout with nothing heard, the leader expires it and deletes its ephemeral nodes. By default the timeout you can ask for is between 2 and 20 ticks, which is 4 to 40 seconds with a 2 second tick.

A dropped connection is **not** expiry. The client library tries another server and keeps the same session if it gets there in time. It learns about expiry only once it reconnects, so on disconnect it should pause anything only a lock holder may do.

**The obvious assumption** is that holding the lock means being the only writer. It breaks like this:

| Time | Client A | Client B |
|---|---|---|
| 1 | Takes the lock | Waits |
| 2 | Long garbage collection pause | |
| 3 | Session expires | Gets the lock, writes |
| 4 | Wakes and writes, still "holding" it | |

No timeout value fixes this. A pause can always be longer than the timeout, or can land between the check and the write.

The fix is a **fencing token**: a number that grows with every new holder. The lock node's `czxid` works, because each holder's node was created after the previous one. The protected resource checks it:

```
UPDATE report SET body = :body, fence = :token
 WHERE id = :id AND fence <= :token;    -- 0 rows: you are no longer the holder
```

The resource rejects a stale token only after it has seen a newer one. So the new holder writes its token there **before** reading the data it will work on. The coordination service cannot do any of this for you. If the resource cannot check a number, the lock only reduces the chance of a clash.

**Choosing the timeout:** short ones detect death quickly and expire healthy clients during a pause. Set it above your worst observed pause.

> This is the heart of [Leases and Fencing](/system-design/playbooks/control-plane-and-fencing). The full lock problem is [here](/system-design/problems/29-distributed-lock-manager).

### What can you rely on from a watch?

**The obvious approach** to keeping configuration fresh is polling. 50,000 clients polling once a second is half your read budget, spent mostly on "no change".

**Instead**, a read can leave a watch on the server you are connected to. A classic watch fires **once** and says only that something changed. You re-read and set the watch again in the same call, so no change slips between them. Several quick changes may show up as one event.

What you get is ordering: you receive the event before you can see the new data on that connection. What you do not get is a history of every value. If each change matters, this is the wrong tool and you want a log.

Persistent watches remove the re-arming, but still treat an event as a hint.

**The load problem:** one configuration node watched by 50,000 clients means 50,000 notifications and then 50,000 reads of the same node. At 1 KB each that is a 50 MB burst. Watch narrow paths, cache locally, and spread the re-reads with a small random delay.

### What breaks, and what happens next?

| Failure | What users see | How you recover |
|---|---|---|
| One follower dies | Its clients reconnect elsewhere | Four of five still commit |
| Leader dies | Writes pause | Elect, raise the epoch, synchronise, resume |
| Three servers die | No writes, and by default no reads | Restore a majority. Never force the two survivors on without knowing they hold every commit |
| Client pauses past its timeout | Its nodes vanish | New session, re-register, fencing stops late writes |
| Log disk is slow | Every write is slow | Dedicated SSD, no swap or noisy neighbours |
| Disk fills with old logs | A server stops | Turn on automatic purging, alert on free space |
| Data grows large | Long pauses, slow elections | Set quotas, store a pointer instead of the data |
| Everything loses power | Full outage | Each server loads its snapshot and replays its log |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Single leader | One order for all writes | A write ceiling and election pauses |
| Local reads | Cheap, scalable reads | Slightly stale answers |
| Full tree in memory | Fast and simple | Data must stay small |
| Five voters, not three | Survive two failures | Slightly slower writes |
| Sessions and ephemerals | Automatic cleanup | False expiry on long pauses |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Add more servers to scale writes" | More voters make writes slower, so split into separate clusters by domain |
| "Reads are strongly consistent" | They may lag, use `sync` before a read that must be fresh |
| "The lock guarantees only one writer" | Add a fencing token checked by the resource |
| "All waiters watch the lock" | Each watches its predecessor |
| "The disconnect means the client is dead" | Only session expiry does, and the client may not know yet |
| "Store the jobs or files in it" | Store a pointer, keep the data elsewhere |

**How deep to go:** with one to two years of experience, a quorum, a leader, sessions and a correct lock recipe is a strong answer. Senior candidates are expected to raise stale reads, fencing and election behaviour.

## 60-second recall

- **Shape:** five voters, one leader, full tree in memory.
- **Write:** propose, three of five flush, commit in zxid order.
- **Election:** most up-to-date log wins, new epoch shuts out the old leader.
- **Read:** local and possibly stale, `sync` to catch up.
- **Lock:** ephemeral sequential, watch your predecessor, fence the resource.
- **Limits:** small data, writes do not scale out.
- **Line to remember:** a session can expire while its owner still thinks it is alive.

:::depth Senior | What sync really promises | A barrier, not a general strong read.
`sync` asks the server to catch up with the leader before it serves your next read on that connection. Use it when another system told you something changed and you need to see it: "the config was updated, go and read it".

The example that needs it: service A writes `/config/flag`, then sends a message to service B. B is connected to a follower that has not applied the write. B reads the old value and acts on it. Calling `sync` then `getData` closes that gap.

It is not the same as making every read linearizable. In the open-source implementation, `sync` does not itself go through a quorum, so around a leader change there is a narrow window where it can return without being fully current. If you truly need a read that is ordered with writes, perform a write on the same session and then read, or use a system with quorum reads such as etcd.

Ordering within your own session is already guaranteed: you always see your own writes. You do not need `sync` for that, even after your client reconnects to a different server.
:::

:::depth Senior | Restarting from disk | A snapshot taken while data is changing is still usable.
Each server appends to its log, and every so often (by default around every 100,000 transactions, with some randomness) it writes its tree to a snapshot without pausing writes. That snapshot is "fuzzy": it may include some of the changes made while it was being written and miss others.

Recovery loads the snapshot and replays the log from the zxid at which the snapshot **started**. This works because each logged transaction states resulting values. Suppose the snapshot already caught "`/a` is now `v2`, version 3". Replaying that sets the same value and version again. An "increment the version" record would not survive this.

A server rejoining after a long outage may be sent a full snapshot by the leader instead of millions of log entries. At 500 MB over a 1 Gbit link that is about 4 seconds, so a small tree also means quick recovery.

Purge old snapshots and logs. Automatic purging is off by default in ZooKeeper, and a full log disk takes a server out. Keep a few recent snapshots rather than one, so a damaged file does not leave you with nothing to load.
:::

:::depth Senior | Watches across a reconnect | The client library re-registers them, with one gap worth knowing.
Watches live only on the server you were connected to. If it dies, the library connects elsewhere and, by default, re-sends your watches along with the last zxid you saw. The new server compares each node with that zxid and fires at once for anything that changed while you were away.

So you do not silently miss that a node's data changed. You can still miss intermediate states. If `/config` went from A to B and back to A during the gap, you learn that it changed and read A. A node that was created and then deleted while you were disconnected can pass unnoticed by an `exists` watch.

If the session expired instead, nothing is restored. You start with a new session, create your ephemeral nodes again, read the current state and set watches from scratch. Write that path as your normal startup code, so it is exercised on every boot rather than only during an outage.
:::

:::depth Senior | Changing several nodes safely | multi turns a check and a change into one transaction.
Suppose a controller must update `/config/db` and `/config/pool` together, and only while it is still the leader of its election.

```
multi(
  check("/election/controller/n-0000000007", version),
  setData("/config/db",   newUrl,  dbVersion),
  setData("/config/pool", newSize, poolVersion))
```

The whole list is one transaction with one zxid. If the leadership node is gone or either version has moved, nothing changes, and no reader can see the new URL with the old pool size.

The `check` on your own election node is a cheap fence for writes **inside** the coordination service: once your session expires, the node does not exist and the transaction fails. It does nothing for an external database, which still needs the token.

Keep the batch small. The request is bound by the same size limit of about 1 MB, and a large one delays every write behind it.
:::

:::depth Staff | Running it across zones and regions | Latency between voters is your write latency.
Spread five voters over three availability zones as 2, 2 and 1, so losing any zone leaves a majority. With only two zones there is no safe layout: one zone holds three, and losing it stops the cluster.

Keep the voters in one region. Across regions, every commit would pay a long round trip, say 70 ms instead of 1 ms, and heartbeat timeouts would need to grow, which slows failure detection.

For local reads elsewhere, add observers. They receive committed changes without voting, so they add no commit latency, but a write from that region still crosses to the leader. For real independence, run a separate cluster per region and keep anything global somewhere designed for it.

Isolate tenants too. One noisy application creating millions of nodes or watches hurts everyone sharing the cluster, so set quotas per subtree (ZooKeeper only logs a warning unless enforcement is switched on) and watch node counts. When a single cluster's write rate is the limit, split unrelated users onto separate clusters. There is no resharding inside one.
:::
