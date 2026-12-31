In a gossip protocol, each node regularly tells a few random peers what it knows, and they pass it on. News reaches the whole cluster quickly with no central sender to fail or overload.

> **The answer in 30 seconds.** Use gossip to spread cluster membership and small metadata when every node needs it eventually and nothing depends on everyone agreeing right now. It reaches `N` nodes in roughly `log N` rounds and survives lost messages and dead nodes. It does not elect a leader, grant a lock or settle conflicting writes. For those you need consensus.

## Why it matters

A cluster of 1,000 storage nodes needs each node to know who else is there, which key ranges they own, and who looks unhealthy.

One central monitor makes the monitor a bottleneck and a single point of failure. Every node pinging every other node costs about a million messages per interval. Gossip sits between them: each node does a small, fixed amount of work, and information still reaches everyone.

It also degrades gently. If a peer is dead, the news travels by another route. Nobody has to reconfigure anything.

## How it works

### One round

Every interval, often about a second, a node does this:

1. Picks one or a few peers, at random or weighted toward ones it has not heard from.
2. Sends recent changes or a compact digest of what it knows.
3. Merges what it receives, keeping the newer version of each fact.
4. Forwards new facts in later rounds.

```diagram
  Round 0   A learns "E joined"                      informed: A
  Round 1   A tells C                                informed: A C
  Round 2   A tells B, C tells F                     informed: A B C F
  Round 3   each of those four picks a random peer   informed: up to 8
  ...       growth slows as picks hit informed nodes
  Result    everyone knows after roughly log N rounds
```

Seed nodes give a new member somewhere to start. A seed is only a first contact. It has no special authority.

### Three ways to exchange

| Style | What happens | Good at |
|---|---|---|
| Push | "Here is what I know" | Spreading new facts fast while few know them |
| Pull | "What do you know?" | Catching the last few nodes |
| Push-pull | Swap digests, send each other what is missing | Both, at the cost of a round trip |

A digest lists each node and the highest version you hold for it. The peer replies with anything newer and asks for anything it lacks, so full state is not resent.

```python
state = {}   # node_id -> (generation, version, data)

def merge(incoming):
    for node_id, (gen, ver, data) in incoming.items():
        held = state.get(node_id)
        if held is None or (gen, ver) > (held[0], held[1]):
            state[node_id] = (gen, ver, data)
```

`generation` goes up when a node restarts, so its new facts beat its old ones even though its version counter began again.

### Merging must be deterministic

Two nodes receiving the same facts in any order must end up with the same state. The easy design is to let each node **own** the facts about itself and number them. Then "higher number wins" is always right.

Avoid "latest wall-clock time wins". Clocks disagree, and a valid update can be thrown away. When several nodes can write the same item, you need version vectors or a merge rule that is safe in any order (a CRDT), so that real conflicts are detected rather than overwritten.

### How fast, and at what cost

In the simple push model, where each informed node tells one random peer per round, a standard estimate is `log₂N + ln N` rounds.

| Nodes | Estimate | At one round per second |
|---|---|---|
| 1,000 | 10 + 6.9, about 17 rounds | About 17 s |
| 10,000 | 13.3 + 9.2, about 23 rounds | About 23 s |

Ten times more nodes adds about 6 rounds. Treat this as an average, not a guarantee. Packet loss, partitions, uneven peer choice and a flood of updates all stretch the tail. Contacting more peers per round (higher fanout) is faster and produces more duplicates.

Per node, the cost is steady: `f` peers times the message size. Across the cluster it is `O(N × f)` messages every interval, forever. So keep messages small: cap the list of updates, stop resending old ones after a set number of rounds, and use digests.

Stopping early can leave a node that never heard the fact. A slower **anti-entropy** pass, where two peers compare full digests, catches that.

### Detecting failure: SWIM

A missed reply does not mean a node is dead. Perhaps only the path between you and it is broken. SWIM asks for a second opinion.

```board
title: SWIM probing
helper1 [1,0] blue: Helper C | pings B for A
observer [0,1] white: Node A | probes one random peer
target [2,1] green: Node B | does not reply to A
helper2 [1,2] blue: Helper D | pings B for A
suspect [0,3] purple: Suspect B | gossiped with a timer
dead [2,3] red: Declare B failed | only after timer expires

observer !> target: 1 ping, no ack
observer -> helper1: 2 ping-req
observer -> helper2: 2 ping-req
helper1 -> target: 3 ping
helper2 -> target: 3 ping
observer ..> suspect: 4 no indirect ack
suspect !> dead: no refutation
```

1. A pings B directly.
2. No answer, so A asks a few other members to ping B.
3. If any of them gets a reply, B is fine.
4. Otherwise A marks B **suspect** and gossips that.
5. B, if alive, hears the rumour and refutes it by raising its **incarnation number**. If the timer expires first, B is declared failed.

Membership updates ride along on the ping and acknowledgement messages, so no extra traffic is needed. Each node probes one member per interval, which keeps probe load per node constant as the cluster grows. Consul's Serf library uses a SWIM-based design.

### Phi accrual: a suspicion score

A fixed timeout ("dead after 5 s") is too eager on a jittery network and too slow on a fast one. A phi accrual detector learns how far apart heartbeats normally arrive, then scores how surprising the current silence is:

```
phi(t) = -log10( P(next heartbeat arrives later than t) )
```

A phi of 1 means a gap this long happens about 1 time in 10. A phi of 8 means about 1 in 100 million, according to the learned model. It is not proof of death. Cassandra uses this alongside gossip, with a default `phi_convict_threshold` of 8. Tune it against your own heartbeat timings and the cost of being wrong.

SWIM and phi accrual are different things. SWIM says how to probe, suspect and refute. Phi says how late is too late. A system can use one or both.

## Choosing and trade-offs

| Mechanism | Good for | Limit |
|---|---|---|
| Push dissemination | A new member or config version, fast | Duplicates grow as more nodes know |
| Anti-entropy | Repairing what was missed | Traffic continues even when everyone agrees |
| SWIM probing | Membership at large scale | Suspicion is one view, not a fact |
| Heartbeats to a registry | Small clusters, one clear view | The registry must be available |
| Consensus store | Leaders, locks, fencing, authoritative config | Needs a majority to accept writes |

My advice: below a few dozen nodes, send heartbeats to a registry or a [coordination service](/system-design/technologies/coordination-and-discovery) and keep it simple. Choose gossip when the cluster is large, members come and go, and slightly different views for a few seconds are harmless.

Keep three jobs separate in your head. **Dissemination** spreads a fact. **Failure detection** raises suspicion. **Data repair** fixes records. Gossip can carry a version or digest saying data differs, and then [Merkle-tree comparison](/system-design/core-concepts/27-merkle-tree) finds which records. Do not put the records themselves in gossip packets.

The [key-value store](/system-design/problems/03-key-value-store) uses gossip for membership, quorums for reads and writes, hinted handoff for short outages and Merkle repair for the rest. No single one of these provides consistency. [Service discovery](/system-design/problems/88-service-discovery) shows the split: agents gossip for membership while a Raft-backed server group holds the catalogue, and clients cache routes so they survive a registry outage.

## Failure modes

| What goes wrong | Why | Fix |
|---|---|---|
| Split views in a partition | Each side keeps gossiping its own version | Accept it, or require a majority for anything that must be single |
| False suspicion | GC pause, CPU starvation, congestion, one-way link | Indirect probes, suspect period, refutation |
| Flapping member | It keeps crossing the threshold | Damp state changes, require sustained health |
| Removed node reappears | A lagging peer still spreads the old entry | Keep a tombstone for longer than the maximum lag |
| Traffic grows with cluster | Full state in every message | Digests, capped deltas |

Keep suspicion away from destructive action. Stopping traffic to a node is reversible. Deleting its data, copying terabytes elsewhere or taking away ownership is not cheap to undo, so require stronger evidence and a deliberate policy.

During a partition, two nodes may each believe they own a range. Gossip reconciles the views after the network heals, but it does not stop both from accepting writes meanwhile. That is what [quorums, leases and fencing](/system-design/playbooks/control-plane-and-fencing) are for.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Gossip elects the leader" | Election needs consensus, gossip only spreads information |
| "Every node knows immediately" | Within about `log N` rounds, with no hard bound |
| "No reply means dead" | It means suspect, confirm through others |
| "Gossip replicates the data" | It spreads metadata, repair moves data |
| "Latest timestamp wins" | Per-owner version numbers, or version vectors |

## 60-second recall

- **Idea:** tell a few random peers, repeat.
- **Speed:** about `log₂N + ln N` rounds in the push model.
- **Merge:** versions per owner, plus a generation for restarts.
- **Failure:** SWIM probes directly then indirectly, phi scores lateness.
- **Use:** membership and metadata, not decisions.
- **Line to remember:** gossip spreads opinions, consensus makes decisions.

:::depth Senior | Fanout and the retransmit limit | A few numbers control both speed and bandwidth.
Take 1,000 nodes, a one second interval, fanout 3 and messages of 1 KB. Each node sends 3 KB a second, and the cluster sends about 3 MB a second in total. Per node that is trivial.

Now let each message carry the whole membership table at 200 bytes per node. That is 200 KB per message, 600 KB a second per node and 600 MB a second across the cluster. This is why you send digests and changes.

Each change needs a retransmit limit. SWIM-style systems use a small multiple of `log N`, so a node forwards an update a few dozen times at most and then drops it. Too low and some members miss it. Too high and old news crowds out new news during churn.

When many nodes restart at once, as in a rolling deploy, updates compete for space. Send the least-transmitted ones first. Measure how long a change takes to reach the last member, not the average one, because the laggard causes the odd routing errors.
:::

:::depth Senior | The node that is slow, not dead | A sick observer can accuse healthy peers.
SWIM's weakness is that the observer may be the problem. A node stalled by garbage collection or CPU starvation misses acknowledgements that arrived on time, then announces that others have failed.

One remedy, used in HashiCorp's Lifeguard extensions, is for a node to track its own health. If it keeps missing replies, or finds itself being suspected, it assumes it may be slow and lengthens its own timeouts before accusing anyone.

The suspect period also helps, as does sending the suspicion directly to the accused so it can answer quickly.

Some failures still slip through. A node that answers pings but fails every real request looks healthy to gossip. Membership checks test that the process can talk, not that it can serve. Keep application health checks and client timeouts on top. Those catch the gray failures that a small ping cannot see. Report both views to your monitoring system.
:::

:::depth Staff | Gossip next to consensus | Real systems often use both and draw a clear line.
Redis Cluster gossips node state over its cluster bus. One node's view that a peer is unreachable is only a local flag. The peer is marked failed when a majority of primaries agree, and a replica needs votes from a majority of primaries to take over, stamped with an increasing epoch.

The pattern is general. Gossip carries observations cheaply. A quorum turns observations into a decision. A monotonically increasing term or epoch lets everyone reject decisions from the past.

When you design this, list each thing the cluster must know and ask what happens if two nodes disagree for 30 seconds. Endpoint lists, load hints and software versions tolerate it. Range ownership and leadership do not, unless the storage layer checks an epoch on every write. Put only the first group on gossip alone. The rest needs an authority, however quickly gossip appears to converge in normal running. Say that split aloud.
:::
