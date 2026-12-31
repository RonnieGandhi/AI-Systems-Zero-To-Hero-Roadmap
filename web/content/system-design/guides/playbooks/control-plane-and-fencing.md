Many systems need exactly one machine in charge of something: one scheduler firing jobs, one writer for a shard. The difficulty is that a machine you think is dead may only be slow, and it will come back still believing it is in charge.

> **The answer in 30 seconds.** Grant ownership as a lease that expires, so a crash frees it. Give each new owner a higher number, the fencing token, and make the protected resource reject anything lower. For small critical state, keep leases in a consensus store, and run controllers that compare desired with actual state rather than trusting every notification.

## The problem

You run a billing job that must run on one server at a time.

- Run it on one server only, and nothing happens when that server dies.
- Run it on two, and customers are billed twice.
- Let a standby take over when the leader "seems dead", and you must define "seems dead".

In a network you cannot tell a crashed machine from a slow or unreachable one. A missing heartbeat proves only that you did not hear it. So any takeover rule must be safe even when the old owner is still running.

## Solutions, simplest first

### 1. Do not elect anyone

Make the work safe to run twice, or let the data settle it. If each invoice has a unique key on `(customer, month)`, five schedulers can all try and only one row is created. No leader, no failover, no split brain. Check this first.

**Move on when** duplicate work is too expensive, or the resource cannot reject duplicates.

### 2. One instance, restarted automatically

A platform that restarts a failed process is enough for many internal jobs. Expect a gap of seconds to minutes. During a rollout or a network split, two copies can briefly exist, so this is not exclusivity.

### 3. A lease in your database

```sql
UPDATE leases
SET owner = 'node-b', token = token + 1,
    expires_at = now() + interval '15 seconds'
WHERE name = 'billing' AND expires_at < now()
RETURNING token;
```

One contender updates the row and receives the new token. It renews every few seconds with `WHERE owner = 'node-b' AND token = 8`. The database clock is the only clock used for expiry, so node clocks do not need to agree.

This is a fine choice when the database is already critical to the work. Its failure and failover behaviour become the lease's behaviour.

### 4. A coordination service

etcd, ZooKeeper and Consul replicate small amounts of state with a consensus protocol and give you leases, ordering and watches.

- **etcd:** write a key attached to a lease, only if it does not exist. The key vanishes when the lease lapses. The key's creation revision only ever increases and works as a fencing token.
- **ZooKeeper:** each contender creates an ephemeral sequential node. The lowest number leads. Each other node watches only the one just ahead of it, so one failure wakes one waiter instead of all of them.

They survive the loss of a minority of members. They are not for large data or high write rates. See [coordination and discovery](/system-design/technologies/coordination-and-discovery) and the [ZooKeeper design](/system-design/problems/106-distributed-coordination-zookeeper).

A Redis lock with `SET NX PX` is fine for avoiding duplicate effort. It does not issue an ordered token, and asynchronous failover can grant the same lock twice.

### 5. Fence the resource

A lease alone is not safe. This is the failure:

```diagram
Node A                  Lease store                 Storage
  |  acquire: token 7        |                          |
  |------------------------->|                          |
  |  long pause              |                          |
  :                          |  A's lease expires       |
  :        Node B acquires: token 8                     |
  :        Node B writes with token 8  ---------------->|  accepted
  |  wakes, writes with token 7 ----------------------->|  rejected
  |                          |                          |
```

Node A cannot reliably notice this itself. It can pause between checking the lease and sending the write. So the check happens at the receiver:

```sql
UPDATE ledger_state
SET value = 'new', fence = 8
WHERE id = 'billing' AND fence <= 8;
```

The pause can be garbage collection, a stalled disk or a frozen virtual machine. The request can also sit in the network and arrive long after it was sent. A token check covers all of them.

If the resource cannot check anything, such as a third-party API, you cannot get a strict guarantee from a lease. Use an idempotency key there, as in [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state).

```board
title: Lease, fence, reconcile
group green Decides ownership: store
store [1,0] green: Consensus store | lease, token, desired state
a [0,1] red: Old owner | token 7, was paused
b [2,1] white: New owner | token 8
res [1,2] green: Protected resource | keeps highest token
world [3,2] blue: Actual state | workers, shards, routes

b -> store: acquire, watch
a !> res: write 7: rejected
b -> res: write 8
b -> world: reconcile
world ..> b: observe
```

### 6. Replicate the whole log

When the owner's state itself must survive, replicate every command with a consensus protocol such as Raft. A leader is elected for a numbered term, appends commands and treats one as committed once a majority has stored it. A node that sees a higher term steps down, which is fencing built into the protocol.

A group of 3 tolerates 1 failure and a group of 5 tolerates 2. Each write waits for a majority, so spreading members across distant regions adds latency. Use a proven library or service, never your own election code. The [consensus design](/system-design/problems/84-distributed-consensus-raft-paxos) and [replication and failover](/system-design/core-concepts/08-replication-failover-and-leader-election) cover the mechanics.

A quorum stops two halves committing different histories. It does not make a client's lock safe against pauses. You still need the token outside the group.

## Hard parts

### How long should a lease be

| Lease | Failover | Risk |
|---|---|---|
| 2 seconds | Fast | A pause or blip causes needless takeovers |
| 15 seconds | Moderate | A common starting point |
| 5 minutes | Slow | Work stalls after every crash |

Renew at about a third of the duration. The owner should measure time with a monotonic clock from before it sent the renewal request, and stop early with a margin. That reduces overlap. Fencing makes the remaining overlap harmless.

### Taking over properly

A new owner inherits unfinished work. Before acting it must:

1. Get a higher token.
2. Make the resource aware of it, so older writes fail from now on.
3. Read committed state or replay the log.
4. Reconcile anything in flight with external systems.
5. Only then serve.

Skipping the second step leaves a window in which the old owner's late write is still accepted and then silently overwritten or, worse, built upon.

### Reading current state

A successful write does not mean every replica can serve it. ZooKeeper answers reads from whichever server you are connected to, which may be behind, unless you sync first. etcd reads are linearizable by default, and you can opt into cheaper possibly stale ones. If a decision depends on a read, use the fresh kind, or make the following write conditional on the version you read. [Consistency models](/system-design/core-concepts/07-cap-theorem-and-consistency-models) explains the difference.

### Watches and reconciliation

A watch tells you something changed. It can disconnect, and old history can be compacted away. A controller that acts only on the events it receives drifts for ever after one miss.

Build it **level triggered**: compare what should be with what is, and fix the difference.

```
loop:
    desired = read desired state      # 3 replicas of service X
    actual  = observe the world       # 2 are running
    for each difference:
        apply an idempotent action    # start "X-3", not "start one more"
    wait for a change or a timer
```

Watch events only say "look again". After a reconnect, list everything and resume watching from that version. Write back with a version check, so a controller working from old data gets a conflict and rereads. This is the core of the [Kubernetes control plane](/system-design/problems/119-kubernetes-control-plane).

### The control plane is down

Decide what running systems do. Usually the data plane should keep working with its last known configuration: traffic still routes, containers keep running. Only changes and failovers wait. An owner holding exclusive write access is different: if it cannot renew, it must stop.

### Scaling ownership

One leader for everything is a bottleneck. Elect one per shard, so 1,000 shards spread across 50 nodes, each with its own lease and token. A hot entity still has one owner, and that owner's speed is its limit. Do not put every heartbeat or request through the consensus store.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| No leader, idempotent work | Nothing to fail over | Duplicate effort |
| Database lease | No new system | Tied to the database's availability |
| Coordination service | Leases, ordering, watches | A cluster to run carefully |
| Fencing token | Safety against stale owners | The resource must check it |
| Consensus log per shard | State survives failures | Write latency and complexity |

A [lock manager](/system-design/problems/29-distributed-lock-manager) or a [job scheduler](/system-design/problems/28-distributed-job-scheduler) is where these choices show up most directly.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Take a distributed lock" | Say what rejects the old holder after expiry |
| "Heartbeats tell us it is dead" | They tell us we stopped hearing from it |
| "Sync clocks with NTP" | Do not let safety depend on clock agreement |
| "Quorum prevents split brain" | It protects the replicated log, and outside writes still need a token |
| "The watch keeps us up to date" | It is a hint, and we relist and reconcile |

## 60-second recall

- **First:** can duplicates be made harmless without a leader?
- **Lease:** ownership that expires, renewed early.
- **Fence:** rising token, checked by the resource.
- **Consensus:** majority commit, 3 tolerate 1, 5 tolerate 2.
- **Takeover:** new token, fence, recover, reconcile, serve.
- **Controllers:** level triggered, idempotent, version checked.
- **Line to remember:** the old owner may still be alive.

:::depth Senior | Where the token must be checked | Fencing is only as good as the narrowest door.
A token works when every path to the resource compares it, atomically with the write. A service that reads the current token, compares it in code and then writes has rebuilt the race it was trying to close.

For a database, store the highest token on the row or on a per-shard row and include it in the `WHERE` clause or lock that row in the same transaction. For object storage, use conditional writes on the object's version, or write to a key that includes the token and let a fenced metadata update publish it. For a service you own, have it persist the highest token seen, so a restart does not forget.

Note the order problem. The resource learns of token 8 only when someone presents it. Until the new owner touches the resource, a late write with 7 is still accepted. So the first act of a new owner is a write that records its token.

Tokens must never go backwards, including after the lease store is restored from backup. Restoring an old counter re-issues numbers that the resource has already seen.
:::

:::depth Senior | Elections in Raft terms | Terms and the voting rule do the safety work.
A follower that hears nothing for a randomised timeout becomes a candidate, increments the term and asks for votes. Each node votes once per term, and only for a candidate whose log is at least as up to date as its own. A candidate with a majority leads. The randomness makes repeated ties unlikely.

The voting rule is why committed entries survive: a committed entry is on a majority, any winning candidate needs a majority, and the two overlap.

A leader cut off from the majority may still think it leads. It cannot commit anything, so writes are safe. Reads are the trap, because it could answer from old state. Linearizable reads therefore confirm leadership with a majority or rely on a time-based leader lease with assumptions about bounded clock drift.

After a timeout, a client does not know whether its command committed. Give commands unique ids and let the state machine ignore repeats, or a retried "append" happens twice.
:::

:::depth Staff | Losing quorum | The system is supposed to stop, so plan for that.
With 2 of 3 members gone, a consensus group refuses writes. That is correct behaviour. The dangerous moment is the manual recovery, where someone forces a single surviving member to form a new cluster. If that member was behind, committed writes are gone, and if the others return believing they are still members, you have two histories.

Write the procedure in advance. Confirm the lost members cannot come back, pick the member with the most advanced log, restore, and then advance fencing tokens well past anything previously issued.

Placement decides how often you get there. With three members in two zones, losing the zone that holds two loses quorum, so use three zones. Five members placed 2, 2 and 1 survive the loss of any one zone. After losing a two-member zone, though, you have no room for another failure.

Change membership one step at a time, adding a non-voting learner first so it catches up before it counts towards the majority.
:::
