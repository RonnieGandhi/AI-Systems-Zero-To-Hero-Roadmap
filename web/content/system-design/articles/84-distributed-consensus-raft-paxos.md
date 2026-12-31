Five machines must agree on one ordered list of commands while any of them can crash, stall or lose the network. Most systems that claim "no split brain" rest on this, and interviewers use it to see whether you can argue safety instead of drawing boxes.

> **The answer in 30 seconds.** Use Raft with five nodes. One leader per term orders every write into a log and copies it to the others. A write is committed once three nodes have it on disk. A node votes once per term and only for a candidate whose log is at least as current as its own. Those two rules mean no committed write is ever lost.

## Functional requirements

1. Clients write to a key-value or configuration store, and every node applies the same commands in the same order.
2. A new leader is elected automatically when the old one fails.
3. Reads return the latest committed value, with an optional faster stale read.
4. A node that fell behind can catch up.
5. Nodes can be added or removed while the cluster serves.

**Out of scope:** nodes that lie (Byzantine faults), transactions across shards and writes accepted in several regions at once.

**Ask before designing:** how many node failures must it survive, are the nodes in one region or spread across several, and may any reads be slightly stale?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Safety | A committed write is never lost or reordered | Majority agreement, saved to disk first |
| Fault tolerance | Survive 2 dead nodes | 5 nodes, quorum of 3 |
| Write latency | Single-digit milliseconds in one region | One round trip and one disk flush per batch |
| Throughput | 10,000 writes/s, stretch to 100,000 | Batching and pipelining |
| Failover | New leader within about 2 s | Short, randomized election timeouts |

## Capacity estimates

Take the stretch case: 100,000 writes per second at 200 bytes each.

| Estimate | Working | So what |
|---|---|---|
| Failures tolerated | 3 nodes: 1, 5 nodes: 2, 7 nodes: 3 | Five is the usual choice |
| Leader network out | 100,000 × 200 B × 4 followers = 80 MB/s | The leader is the busiest node |
| Disk flushes | At 2 to 10 ms a flush, 100 to 500 a second in series | Hundreds of writes must share each flush |
| Log growth | 20 MB/s × 86,400 = about 1.7 TB a day | You must snapshot and trim |

The sentence to say: **adding nodes buys fault tolerance, not write throughput.** Every write still goes through one leader.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Hard state | Current term and who got this node's vote (on disk) | One per node |
| Log entry | Term and command (on disk) | Index |
| Progress | Next entry to send and how far each follower matches (leader memory) | Follower id |
| Client session | Last sequence number applied and its reply | Client id |
| Snapshot | Applied state, sessions, last index and term, member list | Last included index |

The log is the truth. The key-value state is just the result of replaying it.

```
On disk, flushed before the node replies to anyone
  currentTerm, votedFor
  log[index] = {term, command, checksum}     append-only segment files

In memory, on every node
  commitIndex    highest index known to be on a majority
  lastApplied    highest index run through the state machine

In memory, on the leader only, rebuilt after each election
  nextIndex[follower], matchIndex[follower]

State machine, rebuilt from snapshot + log
  kv[key] = value
  sessions[client_id] = {last_seq, last_reply}
```

The split matters. Forget `votedFor` in a restart and a node can vote twice in one term. The commit index can be lost safely, because a new leader works it out again.

## API design

```
PUT /kv/{key}      client_id, seq
GET /kv/{key}?consistency=linearizable | stale
POST /cluster/members        add or remove one node

RequestVote(term, candidate, last_log_index, last_log_term)
AppendEntries(term, leader, prev_log_index, prev_log_term, entries, leader_commit)
InstallSnapshot(term, leader, last_index, last_term, data)
```

Any message with a higher term makes the receiver a follower, and any with a lower term is refused. A follower that receives a client write replies with the leader's address. A write that times out may still commit, so the client retries with the same `client_id` and `seq`, and the state machine skips a command it already applied.

## High-level design

### Raft or Paxos?

| | Raft | Multi-Paxos |
|---|---|---|
| Leader | Required and central | An optimisation on top |
| Log | No gaps | Gaps allowed, filled later |
| New leader | Must already hold all committed entries | Learns missing ones while taking over |
| Choose it for | New systems (etcd, CockroachDB, TiKV) | Codebases that already run it, such as Spanner |

**My advice:** explain Raft. Its rules are few and you can defend each one. Then add that in production you would run etcd, ZooKeeper or Consul, not write your own.

### Draw this

```board
group green Raft group: leader wal followers flog

client [0,0] white: Client library | finds the leader | retries with same seq
leader [1,0] green: Leader | orders every write | commits on majority
followers [2,0] white: Followers (4) | check previous index, term | reject gaps
sm [0,1] yellow: State machine | applies committed entries
wal [1,1] yellow: Leader disk | term, vote, log | flush before counting
flog [2,1] yellow: Follower disks | flush before replying
snap [0,2] yellow: Snapshot | state at index N | lets old log go
lag [2,2] red: Lagging node | too far behind the log

client -> leader: write
leader -> followers
leader -> wal
followers -> flog
leader -> sm
sm ..> snap
snap !> lag: install
```

Build it in this order:

1. **One server:** a log on disk and a state machine that replays it.
2. **Copies:** a leader that sends entries to followers.
3. **Commit:** answer the client only after a majority has the entry.
4. **Failure:** terms and elections.
5. **Forever:** snapshots, catch-up and membership changes.

### One write, end to end

1. The client sends `PUT x=5` with `client_id` and `seq` to the node it believes leads.
2. The leader appends the command to its log at index 91 with its current term.
3. It flushes to disk and, in parallel, sends `AppendEntries` naming index 90 and its term as the previous entry.
4. Each follower checks that it holds that entry, appends, flushes and replies.
5. Once the leader and two followers have index 91 on disk, the leader moves its commit index to 91.
6. It applies the command, records the reply in the client's session and answers the client.
7. Followers learn the new commit index from the next message and apply it too.

If the leader dies after step 5 but before step 6, the write is committed and the client never heard. The retry reaches the new leader, which finds `seq` already applied and returns the stored reply.

## Deep dives

### How is a leader elected, and why never two?

**The obvious approach** is a heartbeat and a backup that takes over when it stops. With a slow network both sides are alive, both believe they lead, and two histories form.

**Instead**, leadership is numbered by **term** and needs a majority:

```diagram
          no heartbeat                     3 of 5 votes
Follower ---------------> Candidate ----------------------> Leader
    ^                        |                                 |
    +------------------------+---------------------------------+
                    sees a higher term
```

A follower that hears nothing for a random 150 to 300 ms raises the term, votes for itself and asks for votes. Heartbeats arrive every 50 ms or so. The randomness means one node usually moves first, instead of all splitting the vote. Real deployments often use longer timeouts (etcd defaults to 1 s). Each voter runs:

```
on RequestVote(term, candidate, lastIndex, lastTerm):
    if term < currentTerm: refuse
    if term > currentTerm: currentTerm = term, votedFor = none, be a follower
    upToDate = lastTerm > myLastTerm
               or (lastTerm == myLastTerm and lastIndex >= myLastIndex)
    if votedFor in (none, candidate) and upToDate:
        votedFor = candidate, flush to disk, reset timer, grant
    else refuse
```

Two rules make it safe. **One vote per term, saved to disk first:** two majorities of five always share a node, so two candidates cannot both win a term. **No vote for a stale log:** a committed entry is on a majority, so any winning majority includes a node that has it, and that node refuses anyone without it.

**What breaks:** the vote splits. No one wins, timers expire at new random times and a later term succeeds. Raft guarantees safety always, but progress only while messages usually arrive faster than the election timeout.

> Background: [Replication](/system-design/core-concepts/08-replication-failover-and-leader-election).

### When is a write actually committed?

**The obvious approach** is "the followers have it, so it is safe". Which followers, on disk or in memory, and what if their logs already disagree?

```diagram
index       1    2    3    4    5        current term: 3
leader     t1   t1   t2   t3   t3
node B     t1   t1   t2   t3   t3
node C     t1   t1   t2   t3
node D     t1   t1   t2
node E     t1   t1
                          |    |
                          |    +-- on 2 of 5: not committed
                          +------- on 3 of 5: committed
```

The leader sends each entry with the index and term of the one before it:

```
on AppendEntries(term, prevIndex, prevTerm, entries, leaderCommit):
    if term < currentTerm: refuse
    adopt term, be a follower, reset timer
    if I have no entry at prevIndex with prevTerm: refuse, with a hint
    for each entry:
        if I hold a different term at that index: delete it and all after
        append it if missing
    flush to disk
    lastNew = index of the last entry sent, or prevIndex for a heartbeat
    commitIndex = max(commitIndex, min(leaderCommit, lastNew))
    accept
```

On refusal the leader moves `nextIndex` back and tries again. The hint (the conflicting term and where it starts) lets it skip a whole term instead of one entry per round trip. So two logs that match at one entry match everywhere before it.

Delete only on a real conflict. An old, delayed message must not chop off newer entries the follower already holds.

**The trap:** a new leader may not count copies of an entry from an *older* term and call it committed. It commits an empty entry in its own term first, which carries the older ones with it.

> Why the disk flush matters: [Write-Ahead Log](/system-design/core-concepts/23-wal-and-data-durability).

### Can the leader just answer reads from memory?

Not safely. It may have been replaced a moment ago and not know it, and it would return an old value after a newer write was confirmed elsewhere.

| Read type | How | Cost | Risk |
|---|---|---|---|
| Through the log | Treat the read as a command | A disk flush | None, but slow |
| Read index | Note the commit index, confirm leadership with a majority heartbeat, apply up to it, answer | One round trip | None |
| Lease | Answer locally for a short window after a majority heartbeat | Nothing extra | Stale if clocks drift past the bound |
| Follower, stale | Answer from local state | Nothing | May be behind |

A new leader must commit its no-op before serving reads, because until then it does not know the latest commit index. One heartbeat round can confirm thousands of waiting reads, so read index costs little under load.

A follower can also serve a linearizable read: it asks the leader for a confirmed commit index, waits until it has applied that far, then answers locally.

**My advice:** read index by default. Use leases only when the round trip matters, with monotonic clocks, followers that refuse to vote during the window, and a margin for drift.

### How do you add a node without creating two majorities?

**The obvious approach** is to push a new member list to every node. Switching straight from 3 members to 5 is unsafe, because nodes switch at different moments: two old members can be a majority of the old list while three others form a majority of the new one.

**Instead**, change **one voter at a time**, because any old majority and new majority then share a node. The change is itself a log entry. For bigger jumps, joint consensus logs a combined configuration that requires majorities of both lists, then logs the new one.

A new node first joins as a non-voting **learner** and catches up. Otherwise it counts towards the quorum while holding nothing. Go from 3 to 4 voters with an empty fourth and the quorum becomes 3, so one old node failing stalls all writes until the newcomer catches up.

**What breaks:** the new node needs entries the leader already trimmed. The leader sends a snapshot, then the log after it. Send it in throttled chunks, or the transfer starves heartbeats and triggers the election you were trying to avoid.

> The same ownership thinking appears in [Leases and Fencing](/system-design/playbooks/control-plane-and-fencing).

### How do you get from hundreds of writes a second to 100,000?

**The obvious approach** handles one write at a time: append, flush, replicate, wait, reply. With a 5 ms flush that is at most 200 writes a second.

**Instead**, do the same work for many writes at once:

| Technique | What it does | Watch out for |
|---|---|---|
| Group commit | All writes that arrive during one flush share the next | At 500 flushes a second, 200 writes per flush |
| Batched `AppendEntries` | One message carries many entries | Cap the size so heartbeats are not delayed |
| Pipelining | Send the next batch without waiting | On a refusal, rewind `nextIndex` and resend |
| Parallel disk and network | Leader sends while it flushes | It counts itself only after its own flush |
| Apply off the hot path | A separate thread runs committed entries in order | Bound the lag, or memory grows |

Commit latency is set by the leader's flush and the second fastest of four followers. Two slow followers cost nothing. Three slow ones set the pace for every write.

**What breaks:** clients send faster than the disk can flush. The queue grows, latency climbs, clients time out and retry, which adds load. Bound the queue and reject early.

### What breaks, and what happens next?

Start with the partition. Split five nodes 3 and 2. The side with three elects a leader if it needs one and keeps committing. The side with two can never reach three, so it commits nothing. An old leader stuck there may still accept writes into its log, but never acknowledges them. When the network heals, it sees the higher term, steps down and has its uncommitted tail overwritten. This is choosing consistency over availability, as [CAP](/system-design/core-concepts/07-cap-theorem-and-consistency-models) describes.

| Failure | What the client sees | How you recover |
|---|---|---|
| Leader crashes | Writes pause for about 0.5 to 2 s | Election, then retry with the same `seq` |
| One or two followers down | Nothing | Leader resends from `nextIndex` when they return |
| Three nodes down | All writes and linearizable reads fail | Restore nodes. Forcing a smaller cluster can lose data |
| Leader pauses, then wakes | Its pending requests time out | Higher term makes it step down |
| Disk flush stalls | Latency spikes, maybe an election | Alert on flush time, move to a better disk |
| Corrupt log or lost disk | Nothing | Checksum fails, remove the node and add it back empty as a learner |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| 5 nodes over 3 | Survives two failures | Two more copies of every write |
| Single leader | One simple order | Write ceiling of one machine |
| Short election timeout | Fast failover | False elections during stalls |
| Lease reads | No round trip | A dependency on clocks |
| Batching writes | Far more throughput | A little latency |
| Spreading across regions | Survives a region loss | A cross-region round trip per write |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "The leader replicates, so it is safe" | Say when it commits and who may win the next election |
| "Two leaders can never exist" | One leader per term. A stale one may linger but cannot commit |
| "Add nodes to scale writes" | Split the keys into several groups |
| "On timeout, the write failed" | It is unknown, so retry with the same sequence number |
| "I would use 4 nodes for more safety" | 4 tolerates one failure, the same as 3 |
| "The leader can serve reads directly" | Only after confirming it still leads, or inside a lease |

**How deep to go:** with one to two years of experience, explain leader election, majority commit and the 3 and 2 split. Seniors are expected to cover the voting restriction, safe reads, client retries and membership changes.

## 60-second recall

- **Cluster:** 2f+1 nodes survive f failures, so 5 survive 2.
- **Election:** random timeout, one vote per term, up-to-date logs only.
- **Commit:** on disk on a majority, for an entry of the current term.
- **Repair:** matching previous index and term, then overwrite the tail.
- **Reads:** read index, or a lease if you trust your clocks.
- **Membership:** one voter at a time, learners first.
- **Line to remember:** any two majorities overlap.

:::depth Senior | Why old-term entries cannot be counted | A majority copy is not always a committed entry.
A leader in term 2 copies an entry to two of five nodes and crashes. A second node wins term 3, writes something else at that index, and crashes too. The first leader returns, wins term 4 and finishes copying the old entry to a third node.

It now sits on a majority. It is still not safe: the term 3 node has a newer last term, can win another election and overwrite it.

The fix is the commit rule. A leader only counts replicas for entries of its own term. Once a term 4 entry is on a majority, no node lacking it can win, and everything before it is committed too. This is why a new leader writes a no-op immediately.

Note what was promised along the way. While the old entry was only copied, no client had been told it succeeded, so overwriting it would have been legal. The danger is only in declaring it committed too early and then losing it.
:::

:::depth Senior | Stopping disruptive elections | A node that was cut off should not knock over a healthy leader.
A partitioned node keeps timing out and raising its term. When it reconnects, that high term forces the working leader to step down for nothing.

- **Pre-vote:** before raising its term, a node asks whether it could win. Peers that hear a live leader say no.
- **Check quorum:** a leader that has not heard from a majority recently steps down by itself, so clients stop waiting on it.

For election storms, look at disk flush time and process pauses before touching timeouts. A leader stuck in a slow flush or a long garbage collection misses heartbeats. Raising the timeout hides it and lengthens real failovers.

A rough guide is an election timeout at least ten times the round trip plus flush time. Across regions with 80 ms round trips, a 150 ms timeout would flap constantly.

Pre-vote does not change safety. It only filters out candidates that had no chance of winning.
:::

:::depth Senior | Snapshots, sessions and determinism | Every node must compute exactly the same state from the same log.
Each node periodically saves its applied state with the last index and term, then drops the log before it. Trigger on log size or time, not a small entry count: 10,000 entries at 100,000 writes per second would mean ten snapshots a second.

The snapshot must include client sessions. Leave them out and a node restored from it applies a retried command a second time, so its data differs from its peers.

Apply must be deterministic. No reading the local clock, no random numbers, no iteration over unordered maps that affects results. If keys expire, the leader writes a timestamp or an expire command into the log, and every node acts on that. The same rule covers expiring old client sessions.

A node whose disk is lost must **not** rejoin under the same identity with empty state. It may vote twice in a term. Remove it and add it back as a new learner.
:::

:::depth Staff | Single-server changes have a sharp edge | The simple method needs one extra rule.
With one-at-a-time changes, two leaders from different terms can each start a different change from the same starting list, and their new majorities need not overlap.

The rule that closes this: a leader must commit an entry from its own term before it starts a membership change. A node also uses a configuration as soon as the entry is in its log, not when it commits.

Also never run two changes at once. Wait for the first to commit. To replace a dead node, remove it first, then add the replacement, so the quorum size does not grow while a member is down. Five members with one dead need 3 of 5. Adding a sixth first needs 4 of 6 while the newcomer is still empty.

A removed node needs care too. It may not learn of its removal, time out and ask for votes. Peers that hear a live leader ignore it.
:::

:::depth Staff | Where Multi-Paxos differs | Same two ideas, majority promises and majority accepts.
Single-decree Paxos agrees on one value in two phases. A proposer picks a unique number and asks acceptors to promise to ignore anything lower. Each reply carries the value that acceptor already accepted, if any. With a majority of promises, the proposer must send the highest-numbered value it heard about, or its own if none, and the value is chosen once a majority accepts it.

Multi-Paxos runs one instance per log position. A stable leader performs the first phase once for all future positions, so each command then costs one round trip, the same as Raft.

The difference shows on failover. Raft only elects a node that already has every committed entry, so data flows one way. A Paxos leader can be any node, which then runs the first phase to discover accepted values, re-proposes them and fills holes with no-ops.

That freedom helps when you want a particular node to lead. The price is more cases to reason about.
:::

:::depth Staff | Past one group: Multi-Raft | Split the keys, and you give up cheap cross-key operations.
One group is capped by its leader's disk and network. Cut the key space into ranges, run a Raft group for each, and spread the leaders across machines. A small routing table maps ranges to groups.

The costs: many groups send many heartbeats, so batch them per machine, and share one disk flush across groups. Splitting and moving ranges needs its own care. An operation touching two ranges needs a transaction protocol such as [two-phase commit](/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga) on top.

Spreading one group across three regions survives a region loss, but every write then waits for a cross-region round trip. Non-voting replicas in a far region serve stale reads or disaster recovery without slowing writes. For how a small cluster like this is used for locks and configuration, see [coordination and discovery](/system-design/technologies/coordination-and-discovery).

Mention this only when one group is truly the limit, and say which limit: disk, network or data size.
:::
