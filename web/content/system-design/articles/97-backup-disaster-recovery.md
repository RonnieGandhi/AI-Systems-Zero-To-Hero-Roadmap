Everyone has backups. Far fewer have restored one under pressure and timed it. This question is really about two promises, how much data you may lose and how long you may be down, and what each promise costs.

> **The answer in 30 seconds.** Give every service a tier with a recovery point and a recovery time. Replicate the critical ones to a standby region and fence the old primary before promoting it. Separately, keep immutable backups in another account, because replicas copy mistakes. Restore them on a schedule and measure how long it takes.

## Functional requirements

1. Back up databases and object stores on a schedule, with retention rules.
2. Restore to a chosen point in time.
3. Fail over to a second region, and later fail back.
4. Prove that backups work by restoring them automatically.
5. Remove one person's data from old backups when the law requires it.

**Out of scope:** undo features inside applications and laptop backup.

**Ask before designing:** how much data may each service lose, how long may it be down, and are you defending against a lost region, a bad write or an attacker? Each threat needs a different defence.

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Recovery point (RPO, data you may lose) | Tier 1 near zero, tier 2 about 1 minute, tier 3 1 hour | Synchronous, asynchronous or periodic copies |
| Recovery time (RTO, time to be back) | Tier 1 5 minutes, tier 2 15 minutes, tier 3 4 hours | Running standbys for the first two |
| Survival | Copies survive region loss and a stolen admin account | Second region, separate account, write lock |
| Recoverability | Every restore test passes | Automated restores |
| Failover safety | Never two writable primaries | Fencing |

## Capacity estimates

Take 500 TB of data, 25 TB changing daily, 2.5 times compression, a weekly full backup and hourly incrementals (only what changed). Keep everything 30 days, monthly fulls for a year and yearly fulls for seven.

| Estimate | Working | So what |
|---|---|---|
| Incremental | 25 TB ÷ 2.5 ÷ 24 = 0.4 TB an hour | Easy to keep up with |
| Weekly full | 500 TB ÷ 2.5 = 200 TB, reading 500 TB in a day is 5.8 GB/s | Read from replicas |
| Retained | 1.1 PB recent + 2.2 PB monthly + 1.2 PB yearly = 4.5 PB a copy | History, not daily change, is the bill |
| Cross-region traffic | 200 ÷ 7 + 10 = 39 TB a day, about 450 MB per second | Plan a dedicated share of the link |
| Full restore in 15 minutes | 500 TB ÷ 900 s = 556 GB per second | Not possible from backups |

That last line is the one to say: **a short recovery time needs a running copy, not a faster restore**.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Policy | Source, schedule, retention, tier | Source |
| Backup | Type, parts, checksums, parent, log position, locked until | Source and finish time |
| Log segment | A range of the database's change log | Source and position range |
| Restore job | Target time, destination, checks, duration | Job id |
| Region lease | Which region may write, and its epoch | Service |

The catalog lists what exists. Keep it, and the tool that reads it, outside the region it protects.

```
backups   (id, source, type, parent_id, start_lsn, end_lsn,
           finished_at, locked_until, last_restore_test_at)
          INDEX (source, finished_at)
parts     (backup_id, object_key, size, sha256)
segments  (source, timeline, start_lsn, end_lsn, object_key, sha256)
leases    (service, region, epoch, expires_at)      -- quorum store
```

An LSN is a position in the database's log. Write the parts first and the manifest last, so a backup without a manifest does not exist.

## API design

```
POST /v1/backups      {source, type}                        Idempotency-Key -> 202
GET  /v1/backups?source=&before=
POST /v1/restores     {source, target_time, destination}    -> 202
GET  /v1/restores/{id}
POST /v1/failovers    {service, to_region, reason}          Idempotency-Key, second approver
GET  /v1/dr/status    replication lag and last tested backup per service
```

Restores go to a new destination by default. Overwriting production should be hard. Every restore and failover writes an audit record.

## High-level design

### What do you buy for each service?

| | Restore from backup | Asynchronous standby | Synchronous standby |
|---|---|---|---|
| Data lost | Up to the backup or log interval | Whatever had not replicated | None for acknowledged writes |
| Downtime | Hours | Minutes | Minutes |
| Cost | Storage | A second running copy | That, plus a round trip on every write |
| Choose it for | Analytics, logs, internal tools | Most user-facing services | Money and orders |

**My advice:** tier by service, with the business naming the numbers. Default to asynchronous, and make a team justify synchronous.

> The patterns are compared in [Multi-Region](/system-design/core-concepts/38-multi-region-and-disaster-recovery).

### Draw this

```board
group green Fast recovery with replicas: failover prod standby
group blue Recovery from damage: agents vault copy

failover [1,0] red: Failover controller | judges from outside | holds the lease
prod [0,1] green: Primary region | databases and object stores
standby [2,1] blue: Standby region | tier 1 and 2 replicas
agents [0,2] blue: Backup agents | base copy + log archive
vault [1,2] yellow: Backup vault | separate account | write-once lock
copy [2,2] yellow: Second region copy | warm, then cold
control [0,3] white: Control plane | schedules and catalog
tester [1,3] white: Restore tester | isolated environment | checks and times it

failover !> prod: fence
failover -> standby: promote
prod -> standby: sync or async
prod -> agents
agents -> vault
vault ..> copy
control -> agents
vault -> tester
```

1. **Backups:** base copy plus change log, in another account.
2. **Retention:** hot, warm and cold tiers.
3. **Standbys:** only for services whose tier demands one.
4. **Failover:** detect, fence, promote, redirect.
5. **Proof:** restore and time it.

### From a write to a recovery, end to end

1. An order commits in the primary database. The change is in its write-ahead log.
2. The standby region receives it, before the reply for tier 1 and just after for tier 2.
3. The log segment is also shipped to the vault, within about a minute, with a checksum recorded in the catalog.
4. Once a week a full base copy goes there too, with a manifest and a lock date.
5. If the region dies, you promote the standby.
6. If someone deletes the orders table, the standby deletes it too. You restore a base copy elsewhere and replay the log to just before the mistake.

## Deep dives

### How do you restore to 14:03?

**The obvious approach** restores last night's dump. You lose everything since, which may be half a day of orders.

**Instead**, for PostgreSQL, take a periodic **base backup** and continuously archive the write-ahead log, the file of every change.

```diagram
Last Thu             Thu 00:00                    Thu 14:03
base backup─────────►base backup───log───log─────►stop replaying here
                     (latest one before target)
```

Restore the latest base that **finished** before the target, then replay the log and stop at 14:03. An `archive_timeout` of 60 seconds closes a segment within a minute while there are writes, which bounds what a lost server costs. Alert on the age of the newest archived segment, because archiving can fail quietly while backups look fine. One missing segment ends the replay there.

**The trap:** expecting PostgreSQL, Cassandra and the object store to agree at 14:03. Each recovers on its own clock. Restore each, then reconcile across them in the application, unless you have a coordinated snapshot.

> See [Write-Ahead Log](/system-design/core-concepts/23-wal-and-data-durability).

### Why is replication not a backup?

**The obvious approach** says there are three replicas in two regions. A `DROP TABLE`, a bad deploy or an attacker's encryption reaches all of them within seconds.

**Instead**, keep older versions that nobody can change:

- Store backups in a **separate account** that production can add to but never delete from.
- Turn on **object lock in compliance mode**, so no one, including an administrator, can delete a version before its date. An overwrite only creates a new version.
- Keep the backup encryption keys in that account too. A locked file whose key was deleted is lost.
- Alert when a backup's size or compression ratio changes sharply. Encrypted data stops compressing.

**What fails next:** the lock works against you too. A mistaken one-year lock on 200 TB is a year of bills. And a full must stay locked at least as long as every incremental that depends on it.

After ransomware, rotate credentials, build in a clean environment and restore from a point before the intrusion, which may be weeks earlier than the day you noticed.

Detection matters as much as protection. If nobody notices an attack until after the shortest retention has passed, every clean copy may be gone. Choose retention from how long damage can stay hidden, not only from how recent a restore you usually want.

### How do you fail over without two primaries?

**The obvious approach** promotes the standby when health checks fail. But "unreachable" is not "dead". The old primary may still be taking writes, and you merge two histories by hand.

**Instead**, the primary may write only while it holds a **lease** from a quorum in three locations:

```
primary:     renew lease(epoch) every 10 s
             no successful renewal for 30 s -> stop accepting writes
controller:  wait until the last lease has surely expired
             grant epoch + 1 to the standby region, then promote
```

The lease makes a cut-off primary stop itself, with no message reaching it. It relies only on each side measuring 30 seconds, not on their clocks agreeing, and the controller adds a margin for drift and pauses. Also revoke its credentials and network access where you can. If you cannot confirm the fence, stop and get a human.

| Time | Step, for a warm standby |
|---|---|
| 0 to 30 s | Three failed probes from several places |
| 30 to 60 s | Page, fence, wait out the lease |
| 60 to 90 s | Promote, update service discovery and DNS |
| 90 to 180 s | Clients reconnect, smoke tests pass |

With an asynchronous standby, record the last position it replayed. That tells you exactly which writes are missing.

Failback is a second migration. Rebuild the old primary as a replica of the new one, verify, then switch during a quiet period. Writes it accepted but never replicated must be reviewed, not silently merged.

> See [Leases and Fencing](/system-design/playbooks/control-plane-and-fencing) and [Replication](/system-design/core-concepts/08-replication-failover-and-leader-election).

### How do you know a backup works?

**The obvious approach** watches the backup job turn green. That proves only that bytes were written, not that they make a database.

**Instead**, test in layers:

| How often | Test |
|---|---|
| Every backup | Checksums match the manifest |
| Weekly | Restore a random one in isolation, run integrity queries |
| Monthly | Full point-in-time recovery, timed |
| Quarterly | Move real traffic to the standby region |

Compare row counts and checksums with values recorded at backup time, not with live production, which has moved on. Store the test date on the backup and alert when the newest tested one is too old.

Record the measured time. If it exceeds the target, the target is fiction until you fix it. At an assumed 5 GB per second, restoring 500 TB takes over a day.

Time both halves of a restore. Copying the base backup speeds up with more parallel streams. Replaying the log mostly does not, because PostgreSQL applies it in order. A base that is six days old can spend longer replaying than copying, and the fix is more frequent base backups, not more bandwidth. Also restore with the software version and keys the backup needs, since an old backup that no current server can read has failed too.

Automate the whole test. Create an isolated network with no route to production, so a restored service cannot send real emails or charge real cards. Restore, run the checks, record the result and time, then delete everything, because a forgotten test copy is a second place for customer data to leak.

### How do you erase one user from locked backups?

**The obvious approach** rewrites old backups without that person. The lock forbids it, and rewriting petabytes per request would be absurd anyway.

**Instead**, have the application encrypt that user's personal fields with a **per-user key** before they reach the database. Every backup then contains only ciphertext. Delete the key and all copies become unreadable, which is called crypto-shredding.

It works only for data encrypted that way, and only if old copies of the key also disappear. So the key store gets its own short backup retention, not a seven-year lock.

**The trap:** restoring a key store from before the deletion brings the key back. Keep a list of erased user ids outside the restored data, and apply it again after every restore, before the system serves traffic.

### What breaks, and what happens next?

| Failure | What you see | How you recover |
|---|---|---|
| Restore test fails | A backup is unusable | Use the previous one, take a new full now |
| Log archiving stalls | Recovery point silently grows | Page on segment age, watch the database disk |
| Synchronous standby unreachable | Writes stall | Choose in advance: stop, or continue unprotected |
| False alarm triggers failover | Needless switch | Probe from several places, require quorum |
| Production account stolen | Data deleted or encrypted | Restore from the locked vault |
| Catalog region lost | You cannot find backups | Catalog copy elsewhere, or rebuild from manifests |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Synchronous standby | No acknowledged write lost | Slower writes, and they stall if the standby is gone |
| Automatic failover | Minutes, not hours | Risk of failing over on a false alarm |
| Incremental backups | Less storage and load | Longer restores through a chain |
| Compliance lock | Nobody can destroy history | Mistakes cost storage until they expire |
| Cold tier | Cheap long retention | Hours before a restore can start |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "We replicate, so we are safe" | Replicas copy corruption, keep immutable versions |
| "Zero RPO and zero RTO for everything" | Tier services and state the price of each tier |
| "If health checks fail, promote" | Fence first, or you get two primaries |
| "Backups run nightly" | Restores are tested and timed |
| "Delete the user from the backups" | Destroy the user's key |

**How deep to go:** with one to two years of experience, RPO, RTO, full plus log backups and a second region are a strong answer. Senior candidates are expected to cover fencing, restore testing and ransomware.

## 60-second recall

- **Start:** tiers, each with a recovery point and time.
- **Backups:** base plus log, another account, locked.
- **Replicas:** for speed of recovery, not for mistakes.
- **Failover:** detect, fence with a lease, promote, redirect.
- **Proof:** scheduled restores with a stopwatch.
- **Erasure:** per-user keys, destroy the key.
- **Line to remember:** an untested backup is a hope.

:::depth Senior | The chain of incrementals | Cheap to take, slow and fragile to restore.
Restoring from a weekly full plus six days of hourly increments means applying up to 144 pieces in order. One damaged link loses everything after it.

```
full(Sun) -> inc 1 -> inc 2 -> ... -> inc 90 (damaged) -> ...
restorable: up to inc 89
```

Take fulls often enough to meet the restore target. A **synthetic full** builds a new full inside the backup store by merging the last full with its increments, so production is not read again. It saves load but inherits any silent damage in its inputs, so still restore-test it and take a real full now and then.

Never expire a parent while a child still needs it. Retention has to understand chains, not just dates.

For a database, an archived log after each base is the same kind of chain, with the same rules. Before expiring anything, walk each retained backup back to its full and confirm that every link is present. Run that check daily, since a missing piece is cheap to replace today and impossible to replace later.
:::

:::depth Senior | Not every store backs up the same way | Say this to show you have done it.
- **Cassandra:** snapshots are hard links to immutable files, taken per node, so the cluster has no single instant. Copy them off the node, or a lost disk takes both. Run repair after restoring.
- **Redis:** a snapshot plus the append-only file. If it is only a cache, rebuild it and skip the backup.
- **Object storage:** versioning and cross-region replication. Protect against deletes with versions and lock.
- **Search indexes:** usually rebuild from the source. Time that rebuild, because it may exceed your target.
- **Configuration and secrets:** small, and needed before anything else can start.

For each store, write down its restore order, its owner and the date it was last restored. A store with a blank date is the one that will surprise you. Queues need a decision too: replay them from the source, or accept that messages in flight are lost and write that down.
:::

:::depth Senior | What synchronous replication costs | Every commit waits for the other side.
Between distant regions, each commit gains tens of milliseconds. Transactions hold locks longer. A row that 500 transactions a second could update at 2 ms each manages under 20 a second at 60 ms.

And if the standby is unreachable, you must choose: stop writing, or continue unprotected. Choose before the incident and alert on it. A common compromise is a synchronous copy in another zone of the same region, plus an asynchronous copy in another region. Then region loss, not zone loss, is where data can be lost.

State two numbers for tier 2 as well: about 1 minute normally, and up to an hour if the replica and the log archive are lost together and only the hourly incremental remains.

Measure the delay on the commit path, not the average network ping. Then decide which writes truly need it. Often only the ledger or order table does, and sessions and logs can use the asynchronous path, which keeps the expensive round trip off most requests.
:::

:::depth Staff | Recovery needs things that are also down | Order matters on the worst day.
The restore tool needs identity, secrets, DNS, container images and the catalog. If any live only in the failed region, you are stuck.

Write the start order down: network and identity, then keys, then data stores, then services. Keep a break-glass account and the runbook reachable without your own platform. That account can administer, but it cannot shorten a compliance lock.

Check capacity too. A standby region sized at a tenth of production needs minutes to grow, and everyone else affected by the outage is asking the provider for the same machines. Find the circular dependencies in a game day, not during an outage.

Keep a printed or offline copy of the first ten steps, including who may approve a failover when the usual approver cannot be reached. Time the whole chain in the game day, not only the database promotion. Fix whatever surprised you, then run it again.
:::

:::depth Staff | Why not run both regions active? | It removes failover and adds conflicts.
With both regions serving writes, losing one only moves traffic. But the same record can change in both, and last-write-wins quietly discards one of them.

Give each user or tenant a home region, so each record has one writer. That keeps conflicts away, and failover becomes moving ownership, which still needs a lease and an epoch. Truly concurrent multi-region writes need consensus on every commit or a merge rule that the business accepts.

Each region also needs spare capacity for the other's load. Backups are still required either way, because active-active copies a bad write twice as eagerly.

For example, two support agents edit one customer in different regions within a second. Both see success, one edit vanishes, and nobody is told. Test a region loss this way too, because idle routing rules rot just like idle standbys.
:::
