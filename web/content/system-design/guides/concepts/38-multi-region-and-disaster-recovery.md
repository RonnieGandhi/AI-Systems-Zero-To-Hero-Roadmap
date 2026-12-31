A whole region can fail or become unreachable. Surviving that means deciding in advance how much data you can lose, how long you can be down and who is allowed to accept writes afterwards.

> **The answer in 30 seconds.** Set an RPO (data you can lose) and an RTO (time you can be down) for each class of data, then buy the cheapest design that meets them. Most systems want several zones, one write region and a standby in another. On failover, fence the old writer before promoting the new one. Go active-active for writes only when each key has one owner or concurrent writes can be merged.

## Why it matters

- **RPO**, recovery point objective: how much recent data may be lost, measured in time.
- **RTO**, recovery time objective: how long the service may be unavailable.
- **Blast radius:** how many customers one region, cell or bad deployment can hurt.

The first two are independent. Synchronous replication can keep every committed write while a manual rebuild of the application still takes six hours.

| Tier | Already running in the recovery region | RPO set by | RTO set by | Cost |
|---|---|---|---|---|
| Backup and restore | Backups and infrastructure code only | Backup age, often hours | Restore and rebuild, hours | $ |
| Pilot light | Replicated data and a few core services | Replication lag, often minutes | Tens of minutes | $$ |
| Warm standby | A small full stack, ready for traffic | Replication lag, often seconds | Minutes | $$$ |
| Active-active | Full production in every region | Depends on the data, not automatically zero | Near zero for surviving paths | $$$$ |

These are planning anchors. A warm standby waiting for human approval can miss its target, and a rehearsed automated pilot light can beat an untested active-active setup. Mix tiers: payment records may need synchronous durability while recommendations are restored from a snapshot.

Do not add multi-region writes just to speed up reads. Read replicas, caches and [edge delivery](/system-design/technologies/object-storage-and-edge) usually solve that with no write conflicts. A second region is justified when its tested benefit in data loss, downtime, latency or legal residency exceeds its running cost. Otherwise, several zones plus backups in another region is the honest design.

The [backup and disaster recovery](/system-design/problems/97-backup-disaster-recovery) design assigns these targets per service.

## How it works

### Two serving regions and a witness

```board
title: Active-passive with a witness
group green Region A (primary): appa dba
group blue Region B (standby): appb dbb

edge [1.5,0] white: GeoDNS or anycast | probes from 3 places | TTL about 60 s
appa [0,1] white: App tier A | takes all traffic
appb [3,1] white: App tier B | scaled down
dba [0,2] green: DB primary | epoch 7 | holds lease
dbb [3,2] yellow: DB replica | lag = data at risk
witness [1.5,3] red: Witness region C | one vote, epoch count

edge -> appa: all traffic
edge ..> appb: on failover
appa -> dba
dba ..> dbb: async log stream
dba ..> witness: renew lease
dbb ..> witness: ask vote
```

The primary in A streams its log to the replica in B asynchronously. Region C holds almost nothing: a vote and the current **epoch**, a number that increases every time write ownership changes. It exists because with only two regions, B cannot tell a dead A from a broken link to A.

### Replication lag is your real RPO

| Mode | What you can lose | Write latency | If the remote side fails |
|---|---|---|---|
| Asynchronous | Every acknowledged write not yet copied | No remote wait | Writes continue, lag grows, RPO silently worsens |
| Synchronous remote | Nearly nothing, if the reply needs a durable remote receipt | One cross-region round trip per commit | Writes stall, or you fall back to async and drop the claim |
| Three-region quorum | Nearly nothing while a committed majority survives | Wait for the needed votes, not the slowest region | One region can be lost, a leader change may pause writes |

Put numbers on it. At 5,000 writes a second of about 1 KB:

```
2 s of lag     5,000 x 2    =  10,000 writes at risk (about 10 MB)
30 s of lag    5,000 x 30   = 150,000 writes at risk
synchronous    3 commits in a row x 70 ms round trip = 210 ms added
```

If the business RPO is one second and your p99 lag is two, you are already failing it. Do not call asynchronous replication "near zero". Make only the critical commit synchronous, use a quorum store where it fits, or agree a larger RPO. Alert well before lag reaches the RPO.

### Quorum placement

A majority of voters must survive.

| Voters by region | Lose the largest region | Still a majority? |
|---|---|---|
| 1 + 1 + 1 | 2 of 3 left | Yes |
| 2 + 2 + 1 | at least 3 of 5 left | Yes |
| 3 + 1 + 1 | 2 of 5 left | No |

See [replication and leader election](/system-design/core-concepts/08-replication-failover-and-leader-election) for who is eligible to lead.

### Failover is a change of ownership

1. **Detect.** Several outside locations see repeated failures of a real service probe. One observer's network fault must not evict a healthy region.
2. **Decide.** A surviving majority, including the witness, authorises promotion. A minority never elects itself.
3. **Fence.** Revoke the old writer's credentials, block its network or storage path, or power it off. Advance the epoch and have storage enforce it.
4. **Promote and move.** Promote an eligible replica, send new connections there, drain old ones and run smoke tests.
5. **Reconcile and rebuild.** Deal with acknowledged writes the new primary never got, rebuild the old region as a replica, and plan failback separately.

```ts
function promote(votes: number, voters: number): number | null {
  if (votes < Math.floor(voters / 2) + 1) return null;
  const epoch = advanceEpochInQuorum();
  fencePreviousWriter(epoch);       // before new writes are accepted
  promoteEligibleReplica(epoch);
  return epoch;
}

function acceptWrite(currentEpoch: number, presentedEpoch: number): boolean {
  return presentedEpoch === currentEpoch; // rejects delayed old-epoch writes
}
```

The old primary may be paused, not dead. A lease limits how long an isolated writer keeps going, but clocks and pauses mean it is no substitute for the resource itself rejecting a stale epoch. More in [control planes and fencing](/system-design/playbooks/control-plane-and-fencing).

A sample timeline for an automated failover:

```
t =   0 s   Region A stops answering (crash or partition, unknown)
t =  10 s   first probe fails from all 3 locations
t =  30 s   3 failures in a row, decision opens
t =  32 s   B gets the witness vote: B + C = 2 of 3
t =  35 s   FENCE A, epoch 7 → 8
t =  40 s   promote B's replica (writes inside the lag window are gone)
t =  45 s   scale B toward full size
t =  50 s   change DNS to B
t = 110 s   most clients moved, smoke tests, declare recovered
```

About 110 seconds, before slow clients. A 15 minute plan with human approval and a three minute rehearsed automated one can both be right. Only drills tell you the real number.

If A was merely cut off, it cannot renew its lease, so it stops accepting writes when the lease runs out. You may not be able to reach A to fence it, so B must not accept writes until that lease has certainly expired (this timeline assumes a lease under 30 s). Anything A still sends carries epoch 7 and is rejected.

### Moving traffic

| Method | How it moves | Delay | Caveat |
|---|---|---|---|
| GeoDNS or latency DNS | Stop returning the failed region | Resolver and client caches, some of which outlive the TTL | Open connections may never look up again. The DNS provider must survive |
| Anycast | The site withdraws its route | Route convergence, often tens of seconds, sometimes longer | Connections reset, routing knows nothing about app health or spare capacity |
| Global proxy or client SDK | Choose another region per request | Seconds | The proxy becomes a dependency, blind retries flood the survivor |

[CDN and edge delivery](/system-design/core-concepts/16-cdn-and-edge-delivery) explains the DNS and anycast mechanics.

### Spare capacity is part of the RTO

With total load `T` over `N` equal regions, each carries `T/N`. After losing one, each survivor carries `T/(N−1)`. To absorb that without scaling first:

| Regions | Maximum normal utilisation | Extra capacity to provision |
|---|---|---|
| 2 | 50% | 100% |
| 3 | 67% | 50% |

A standby can scale during failover, but instance startup, cold caches, new connections and quota limits all spend RTO. Shed low-priority work and cap retries meanwhile. Moving everyone into a cold region just moves the outage.

Health checks need limits too. Probe enough of the path to catch a real regional fault, but not so much that one slow shared dependency marks every region dead. Require repeated failures, and if all regions look unhealthy, keep serving rather than withdrawing every route.

## Choosing and trade-offs

Active-active reads are easy when slightly old data is fine. Active-active writes are not: two regions can accept changes before either hears of the other.

| Strategy | Behaviour | Cost | Fits |
|---|---|---|---|
| Home region per key | One region orders all writes for a user, tenant or hotel | Far writers pay a round trip, moving ownership needs fencing | Inventory, payments, per-tenant SaaS |
| Last write wins | A timestamp picks one value | Concurrent updates are discarded by design, clock skew picks odd winners | Profile fields, cache-like data |
| Version vectors | Detect concurrent versions and keep both | Application merge code and metadata | Shopping carts |
| CRDTs | Data types that merge to the same result everywhere | Limited types, tombstones, no cross-record rules | Counters, sets, presence, collaboration |

None of the merge strategies can enforce "never oversell" or "never overdraw". Those need one place that sees every competing write: a home region, or a quorum protocol with transactions. During a partition, some writes are then refused. That is the practical face of [CAP](/system-design/core-concepts/07-cap-theorem-and-consistency-models).

Split by data, not by system:

| Design | Regional choice | Why |
|---|---|---|
| [Payment gateway](/system-design/problems/24-payment-gateway) | One write region, passive recovery region | Two writers cannot merge an external charge |
| [Video streaming](/system-design/problems/15-video-streaming-platform) | Play everywhere, one primary for metadata | Rebuildable delivery needs no conflict handling |
| [Key-value store](/system-design/problems/03-key-value-store) | Local quorums, async between regions | Availability matters and conflict loss is stated |
| [Blob storage](/system-design/problems/87-blob-storage-s3) | One authoritative region per bucket, async copies | Copies are for recovery, not global read-after-write |
| [Hotel booking](/system-design/problems/96-hotel-booking-system) | Writes go to the hotel's home region | One owner per inventory key |
| [Banking ledger](/system-design/problems/78-banking-ledger-system) | One ordered writer, analytics may lag | Divergent histories cannot be reconciled into invariants |
| [CDN](/system-design/problems/17-cdn) | Anycast or GeoDNS over independent sites | Cached delivery is naturally active-active, the origin is separate |

### Residency limits your choices

A tenant's home region covers more than the primary database: indexes, queues, caches, logs, backups, exports and keys can all hold regulated data. Keep a small global directory from tenant to region that does not copy the records themselves. An EU tenant's recovery pair normally stays inside the permitted area, so a US region is not a valid standby.

### Cells shrink what you have to recover

A **cell** is a full stack serving a fixed group of tenants. A thin, stateless router maps tenant to cell from a small cached table, and cells never call each other.

```
                  request (tenant 8421)
                          │
                    ┌─────┴─────┐
                    │  router   │
                    └─┬───┬───┬─┘
                      │   │   │
              ┌───────┘   │   └───────┐
          [cell 1]    [cell 2]    [cell N]     each: app, cache, queue, db
              │
          [cell 1 standby in a second region]
```

A bad deploy or poisonous request stays in one cell. With 20 cells and a gradual rollout, a bad release first hits about 5% of customers. Each cell still needs its own recovery pair, and the router must be simple and independently available. Choose the cell key as carefully as a [shard key](/system-design/core-concepts/09-sharding-and-partitioning).

## Failure modes

### Replicas copy your mistakes

A bad migration, an accidental delete or ransomware reaches every replica within the lag. Promoting the newest replica undoes nothing. Keep **immutable snapshots in a separate security boundary** plus archived logs, then restore a base backup and replay to just before the damage. [WAL and durability](/system-design/core-concepts/23-wal-and-data-durability) explains the log positions involved.

A backup you have never restored is a hope. Restore into an isolated environment, compare counts and checksums, run application queries and time the whole thing against the RTO.

### The standby has rotted

Failover code runs rarely. Standbys drift: old schema, expired certificates, missing quotas, stale secrets, too little capacity. Login, DNS, secrets, artifact storage or the failover controller itself may secretly depend on the region you are escaping.

- **Restore regularly** and record the time.
- **Rehearse in staging**, from detection through fencing, promotion and routing.
- **Run game days** in production with a bounded traffic slice and a way back.
- **Use the path routinely**, by serving real reads from the standby or swapping primaries.

Treat a missed RPO or RTO in a drill as an incident, with an owner. Know which store is the truth and which is rebuildable, as [PostgreSQL](/system-design/technologies/postgresql-for-authoritative-state) and [hot state](/system-design/playbooks/hot-state-with-an-authority) discuss.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Deploy active-active for availability" | State RPO and RTO first, then what owns each write |
| "Replicate async, so no data loss" | The loss equals the lag, give the number |
| "Flip DNS to fail over" | Fence, promote, then route, and budget client caching |
| "Two regions with automatic failover" | Add a third voter or keep a human in the decision |
| "Replicas are our backup" | Keep immutable point-in-time backups |
| "The standby takes over" | Show it has capacity and has been tested |

## 60-second recall

- **RPO** is data lost, **RTO** is time down. Set both per data class.
- **Tiers:** backup, pilot light, warm standby, active-active.
- **Lag:** writes at risk equal write rate times lag.
- **Order:** detect, vote, fence, promote, route.
- **Capacity:** two regions run at 50%, three at 67%.
- **Writes:** home region per key, or a stated merge rule.
- **Line to remember:** fence before you promote.

:::depth Senior | Failing back without losing data twice | The return trip is where unprepared teams hurt themselves.
B has been primary for two hours. A comes back with its old database, which contains writes that B never received and lacks everything B has accepted since.

Do not point traffic back. Do not let A rejoin as if nothing happened.

1. Keep A fenced. Extract the writes past the point where B was promoted and set them aside.
2. Review them. A 2 second lag at 5,000 writes a second is about 10,000 records. Some are safe to reapply with their idempotency keys, some conflict with what happened since, such as a seat sold again in B, and need a product decision.
3. Rebuild A as a replica of B, by rewinding to the divergence point or copying from scratch.
4. Let it catch up and watch lag for long enough to trust it.
5. Move ownership back as a **planned** switch: stop writes briefly, wait for zero lag, advance the epoch, switch. A planned switch loses nothing.

Often the best answer is not to fail back at all. If B is healthy and sized for the load, let A be the standby and save a second risky event.
:::

:::depth Senior | Who decides to fail over | Automation is fast, and a false positive costs real data.
An automated failover on a network blip promotes a lagging replica, discards the lag window and moves every client, all to escape a problem that would have cleared in 40 seconds.

| Approach | Typical RTO | Risk |
|---|---|---|
| Fully automated | A few minutes | Acts on wrong signals, can flap |
| Automated steps, human trigger | 10 to 30 minutes | Waits for a person at 3 a.m. |
| Manual runbook | Hours | Mistakes under pressure |

A sensible line: automate failover between zones, where replication is synchronous and nothing is lost. For region failover with asynchronous data, automate every step and keep one human button, unless the RTO leaves no time for it. If you do automate fully, require agreement from several locations, a sustained failure, a lag check that refuses promotion beyond the RPO, and a cooldown so it cannot bounce back and forth.

Decide now who holds the button, what they look at, and what happens if they do not answer in five minutes.
:::

:::depth Staff | Paying for synchronous only where it matters | One product can run two durability contracts.
Take an order system across regions 70 ms apart. Making every write synchronous adds 70 ms to each, including page views and cart edits nobody would miss.

Classify the writes:

| Write | Contract |
|---|---|
| Payment accepted, order placed | Commit on a quorum across regions before replying |
| Cart, preferences | Local commit, asynchronous copy |
| Analytics events | Best effort, rebuilt from logs where possible |

The order path pays one round trip once. Watch for the trap of several sequential synchronous commits inside one request, which pays 70 ms each time. Group them into one transaction.

The subtle part is references across the two classes. After failover, an order exists (it was synchronous) but the cart revision it points to may not (it was not). So the order must carry a **copy** of what was bought and at what price, not a pointer into data with a weaker contract. Apply that rule to every record in the strong class: it must be understandable on its own after the weak data has lost its last few seconds.
:::
