Replication keeps copies of data on several machines. Failover chooses which copy takes over when the leader is lost. The first is copying, the second is a change of authority, and that is where data gets lost.

> **The answer in 30 seconds.** Use one leader for writes and followers that copy its log. Asynchronous copying is fast and can lose recent writes on failover. Waiting for a synchronous follower or a majority protects them at the cost of latency and availability. Elect the new leader by majority, give it a higher term number, and have storage reject anything from the old one.

## Why it matters

A primary with two replicas on a diagram says very little. You also need to say what is sent between them, when the client hears "saved", who takes over and how the old leader is stopped.

Replication serves three different goals, and they pull apart:

| Goal | What it needs |
|---|---|
| Survive a machine loss without losing data | Another durable copy before acknowledging |
| Stay available | A follower ready to take over quickly |
| Serve more reads | Followers that can answer, possibly with old data |

A read replica is not automatically safe to promote, and does not by itself protect acknowledged writes.

## How it works

### What travels between copies

| Kind | Sends | Used for |
|---|---|---|
| Physical | The [write-ahead log](/system-design/core-concepts/23-wal-and-data-durability) as written | An exact standby for failover |
| Logical | Decoded row changes | Migrations, partial copies, other kinds of consumers |

With a single leader, every write for a key passes through one place, which gives one order. The leader appends to its log, followers apply that log, and the **acknowledgement rule** decides how much must exist elsewhere before the client hears success.

Multi-leader and leaderless designs accept writes in several places. They need conflict rules. Calling every node a primary does not provide them.

```board
title: One leader, two kinds of follower
group green Commit path: client leader sync

client [0,0] white: Client | keeps write position
leader [1,0] green: Leader | orders all writes | appends to its log
sync [2,0] blue: Synchronous follower | confirms before the ack
asyncr [2,1] white: Async follower | serves reads, may lag
coord [1,1] purple: Election service | majority picks leader | issues the term number

client -> leader: write
leader -> sync: log
leader ..> asyncr: log later
coord !> leader: fence old leader
coord !> sync: promote
```

### The acknowledgement rule

| Policy | Before the client hears success | What you can lose | Good for |
|---|---|---|---|
| Asynchronous | The leader has saved it locally | Anything the new leader had not received | Read replicas, derived data, apps that accept some loss |
| Synchronous standby | Named standbys confirm the log position | Nothing for covered failures, but writes stall if the standby is unavailable | Ledgers, control data |
| Majority (consensus) | Most voting members have stored the entry | Nothing while a majority survives, and no progress without one | etcd, Consul, per-partition replicated logs |

Two terms to use correctly. **RPO** (recovery point objective) is how much data you may lose. **RTO** (recovery time objective) is how long you may be down.

With asynchronous replication, what is at risk is the gap between the leader's last durable position `L` and the position `A` applied or stored by the best standby: the history `L - A`. An average "lag in seconds" hides the bad moment. You can only bound the loss if you bound and monitor the lag.

For synchronous replication, check what "confirmed" means in your database: **received**, **flushed to disk** or **applied**. These are different promises. Also ask what happens when the standby dies. If the system quietly drops to asynchronous to stay writable, your RPO is no longer zero. And zero data loss does not mean zero downtime.

A [banking ledger](/system-design/problems/78-banking-ledger-system) typically posts in one region with a synchronous standby there, and ships asynchronous copies elsewhere for statements and analytics. The posting is strict and the report may lag.

### Majorities

```
quorum q = floor(N / 2) + 1
crash failures tolerated = N - q
```

| Voters | Quorum | Failures tolerated |
|---|---|---|
| 3 | 2 | 1 |
| 4 | 3 | 1 |
| 5 | 3 | 2 |

Any two majorities share at least one member. So a new leader chosen by a majority can learn about every entry a previous majority committed. A fourth voter adds coordination without tolerating any more failures, which is why clusters have 3 or 5.

Members must fail independently. Five nodes on one power supply are one failure. The [Kubernetes control plane](/system-design/problems/119-kubernetes-control-plane) design spreads etcd as 2, 2 and 1 across three zones, so losing either zone with two members still leaves three.

In a split of 3 and 2, only the group of 3 can elect a leader and commit. The group of 2 may still serve old reads if the API allows it, but must not add to the log.

### Raft election and log repair

1. **Timeout.** A follower hears nothing from a leader for a randomised period, raises its term number, votes for itself and asks the others.
2. **Vote.** Each member votes at most once per term, and only for a candidate whose log is at least as up to date as its own (compare last term, then last index). A majority wins.
3. **Lead.** The leader sends `AppendEntries`, which doubles as a heartbeat. Anyone who sees a higher term steps down. A cut-off leader cannot commit, because it cannot reach a majority.
4. **Repair.** Each append carries the previous entry's index and term. If a follower does not match, the leader steps back to the last shared entry and replaces the follower's uncommitted tail.
5. **Read with care.** A committed write is not yet on every follower. A linearizable read needs the leader to confirm it is still leader (ReadIndex), or a follower to catch up to that point. Plain follower reads can be stale.

One subtlety: a leader counts copies to commit only entries from **its own term**. Older entries become committed along with them. An old entry sitting on a majority can otherwise still be overwritten.

Paxos-family protocols also give quorum agreement with a different structure, and ZooKeeper uses its own broadcast protocol, ZAB. In practice you rarely write consensus yourself. A database usually relies on a proven failover manager backed by one of these. See [consensus](/system-design/problems/84-distributed-consensus-raft-paxos) and [coordination services](/system-design/technologies/coordination-and-discovery).

### Fencing the old leader

A leader can be paused by garbage collection or cut off, miss that it was replaced, and wake up still believing it is in charge. A lease (leadership that expires) makes this less likely, not impossible.

The fix is a number that only goes up, checked by whatever is being written to.

```
grant leader = A, token = 41
grant leader = B, token = 42     # A's lease expired

B -> storage: write(row, token=42)   accept, remember 42
A -> storage: write(row, token=41)   reject, lower than 42
```

A lock service handing out tokens protects nothing if storage accepts every write. For "only one server rebuilds this cache entry", a plain expiring lock is fine, because a double rebuild is harmless. For ledger writes or exclusive job ownership, fence. The [lock manager](/system-design/problems/29-distributed-lock-manager) and [ZooKeeper](/system-design/problems/106-distributed-coordination-zookeeper) designs show this, and the wider pattern is in [control plane and fencing](/system-design/playbooks/control-plane-and-fencing).

### Reading from followers

A user writes at log position 900 and reads a replica at 850. The change is missing. Options: return the new value from the write response, route that user to the leader, or have the replica wait until it reaches 900. Return the position with the write so none of this relies on guessed delays.

Read-only followers that do not vote add read capacity without slowing commits. Adding **voters** can slow writes and adds no write throughput, because one leader still orders everything.

## Choosing and trade-offs

| Need | Choose | Accept |
|---|---|---|
| Fast writes, small loss tolerable | Async replication | A non-zero RPO |
| No acknowledged loss in one region | Synchronous standby, ideally two so one can fail | A little latency per commit |
| Automatic, safe leadership | Majority consensus across three zones | Writes stop without a majority |
| Writes in several regions | Multi-leader or leaderless | Conflict resolution |
| Survive loss of a region | Cross-region copy, usually async | Loss of the latest writes on regional failover |

For most interview designs: one primary, a synchronous standby in another zone, asynchronous read replicas, and a managed failover service. Regional disasters are a separate plan, covered in [multi-region and disaster recovery](/system-design/core-concepts/38-multi-region-and-disaster-recovery).

## Failure modes

Failover is a chain: detect, choose, promote, redirect, stop the old leader. Each link breaks on its own.

| Step | Tempting shortcut | What to do |
|---|---|---|
| Detect | One missed heartbeat means dead | Time out well beyond normal pauses, randomise timers |
| Promote | Pick the replica with the longest uptime or lowest reported lag | Compare durable log positions, then start a new term |
| Redirect | Update DNS and finish | Refresh proxies and clients, mind TTLs and pooled connections, reject old-leader writes |
| Old leader returns | Let it resume | It sees the higher term, steps down, discards its uncommitted tail and catches up as a follower |

RTO is detection plus election plus redirection plus any catch-up and warm-up. Very short timeouts cut detection and cause needless elections during ordinary pauses. Raft's pre-vote (ask whether an election could win before raising the term), jitter and a warm standby reduce churn.

Watch these: bytes behind, age of the oldest unapplied change and apply speed. A standby receiving the log but not applying it is still stale. A disconnected standby holding a replication slot can make the leader keep log files until its disk fills, so set a limit and a rebuild rule.

Test the ugly cases: cut off the old leader while clients can still reach it, pause a lock holder past its lease, crash the coordinator just after a commit, fill a replica's disk, and bring back a node with extra uncommitted entries. Then check that no acknowledged write was lost and no stale leader wrote anything.

Replication is not a backup. A bad `DELETE` is copied faithfully to every replica. Keep backups with point-in-time recovery and practise restoring them.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Add replicas and we have no data loss" | "Only if the commit waits for one, and here is what happens when it is down" |
| "The replica takes over automatically" | "A majority elects it, it gets a new term, and storage rejects the old one" |
| "Four nodes are safer than three" | "Both tolerate one failure, so I use three or five" |
| "Replicas scale writes" | "They scale reads, and writes need batching or sharding" |
| "The lock stops two leaders" | "A paused holder can outlive its lease, so the resource checks a token" |

## 60-second recall

- **Copying** and **changing leader** are separate problems.
- **Ack rule** sets the data you can lose.
- **Quorum** is half plus one. Use 3 or 5 voters in separate zones.
- **Raft:** randomised timeout, one vote per term, up-to-date log wins.
- **Fencing:** a rising token checked by the storage.
- **Follower reads:** pass the write position.
- **Backups** still needed, because mistakes replicate.

:::depth Senior | Tracing a lost write | Asynchronous failover loses data without any machine losing its disk.
The leader is at position 1,000. The follower has received 990. A client's order was written at 998 and acknowledged.

The leader's network drops. The failover service promotes the follower, which starts a new history from 990 and accepts new writes as 991 onwards. The order at 998 is not in it. The client was told it succeeded.

Later the old leader reconnects. Its entries 991 to 1,000 conflict with the new history. It cannot merge them, so it is rewound to the shared point and resynchronised, and those ten writes are discarded. In PostgreSQL the `pg_rewind` tool does this rewind.

Two consequences matter beyond the lost rows. Sequence numbers or IDs handed out in 991 to 1,000 may be issued again to different records, which is dangerous if other systems already stored them. And anything downstream, such as an email or an event already published, now refers to data that does not exist.

To prevent it, make the commit wait for the follower. If you accept the risk, say which data it covers and how you would reconcile it, for example by replaying from the client's idempotent request log.
:::

:::depth Senior | Synchronous replication without the stall | With one synchronous standby, two machines must be healthy to write.
Require the single standby to confirm every commit, and any failure or restart of that standby stops all writes. You have traded data loss for availability on both nodes.

The usual answer is **quorum commit**: keep two or three candidate standbys and wait for any one of them. PostgreSQL expresses this as `synchronous_standby_names = 'ANY 1 (s1, s2)'`. One standby can be slow or down and commits continue, and the slowest node no longer sets your latency.

Failover must then pick correctly. Any one of the two may hold the latest commit, so the manager has to compare both positions and promote the further one. If it cannot reach one of them, it cannot be sure it has the latest, and should wait rather than guess.

Put standbys in different zones. The added latency is one round trip to the nearest healthy standby plus its disk flush, usually a few milliseconds inside a region. Across regions it can be 100 ms or more on every commit, which is why cross-region copies are usually asynchronous.
:::

:::depth Staff | Who decides the leader is dead | The failover controller needs a quorum too, or it creates split brain.
A single monitoring process watches the database and promotes the replica when the primary stops answering. Then the network between the monitor and the primary fails, while application servers can still reach the primary. The monitor promotes. Now two databases accept writes.

The decision needs several observers in separate failure domains that agree through a consensus store. A common arrangement: the primary holds a lease in etcd and keeps renewing it. If it cannot renew, it must **stop accepting writes itself** before the lease can be given to another node. A hardware or software watchdog reboots it if the process is too stuck to do so.

This depends on timing, so keep a margin: the primary gives up earlier than others are allowed to take over. Where the storage can check a term number, add that as the guarantee that does not rely on clocks.

Also decide when automation should not act. During a region-wide event, many teams require a human to approve a cross-region promotion, because a wrong automatic failover with asynchronous copies loses data that waiting would have kept.
:::
