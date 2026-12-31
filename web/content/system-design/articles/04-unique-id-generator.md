Generating a unique number sounds like a one-liner until a thousand processes must do it without talking to each other. The whole answer rests on trusting a clock, and clocks sometimes run backwards.

> **The answer in 30 seconds.** Build each 64-bit ID inside the application from a millisecond timestamp, a worker number and a per-millisecond sequence. Lease worker numbers from etcd or ZooKeeper at start-up. If the clock moves back or the lease is in doubt, stop generating.

No network call per ID. That sentence is the point of the design.

## Functional requirements

1. Generate 64-bit numeric IDs that never repeat.
2. IDs increase on each worker and sort roughly by creation time across workers.
3. Parse an ID back into its time, worker and sequence.

**Out of scope:** a single global order. Two machines' clocks differ, so an event with a smaller ID may have happened later.

**Ask before designing:** must the ID fit in 64 bits, how many processes will generate IDs, and does anyone need a strict global order or only a rough one?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Uniqueness | Zero collisions, across restarts too | One holder per worker number |
| Throughput | 1 million IDs per second across the fleet | Generate on many workers |
| Latency | Well under 1 ms at p99 | No network call per ID |
| Availability | 99.999% | No central service on the hot path |
| Size | 64 bits | Every bit has a budget |

## Capacity estimates

The numbers that matter are the limits of a 41 + 10 + 12 bit split.

| Estimate | Working | So what |
|---|---|---|
| Lifetime | 2^41 ms = 69.7 years | Counting from 2020, you run out around 2089 |
| Workers | 2^10 = 1,024 | 32 in each of 32 datacentres |
| Per worker | 2^12 = 4,096 per ms, about 4 million per second | One worker could cover the fleet target |
| Real load | 1M per second ÷ 200 processes = 5 per ms each | Sequence overflow is a rare burst, not the normal case |
| Key size | 8 bytes less than a UUID × 10 billion rows = 80 GB | Saved once in the table and again in every index and foreign key |

So you are not short of throughput. **You are short of worker numbers**, because every application process that generates IDs takes one.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Worker slot | Datacentre and worker number, holder, lease expiry | Slot key in etcd or ZooKeeper, the truth for ownership |
| High-water mark | The latest timestamp a slot may have used | Same slot number, kept permanently |
| Generator state | Last millisecond and sequence | In memory, one per process |
| ID | Time, datacentre, worker, sequence | Parsed from its own bits, no lookup |

```
/ids/slot/{dc}/{worker}   -> {host, pid, incarnation}   tied to a lease, disappears with it
/ids/hwm/{dc}/{worker}    -> high_water_ms              permanent, outlives the lease

claim a slot (one transaction):
    if slot key does not exist: create it with my lease
    else try the next worker number
```

The two keys have different lifetimes on purpose. The slot must vanish when its owner dies, and the high-water mark must not.

## API design

```
next()      -> int64
nextBatch(n) -> [int64]
parse(id)   -> {time, datacenter, worker, seq}
JSON        {"id": "924180125483704321"}
```

It is a library, not a service. If the generator has frozen itself, `next()` returns an error, and the caller lets another instance handle the request. Never catch that error and fall back to a random or database ID, because mixing schemes in one column breaks both ordering and uniqueness.

## High-level design

### Which kind of ID do you need?

| | Ticket server | UUIDv7 | Snowflake style |
|---|---|---|---|
| Size | 64 bits | 128 bits | 64 bits |
| Network call | One per block of IDs | None | None after start-up |
| Ordered by time | Loosely, per block | Yes, roughly | Yes, roughly |
| Needs | A highly available database | Good randomness | Unique worker numbers and a sane clock |

**My advice:** if 128 bits are acceptable, use UUIDv7 and go home. There are no worker numbers to manage. The interview question almost always asks for a numeric 64-bit ID, and then Snowflake is the right answer. Say you know the easier option exists.

A single auto-increment column is fine for one database. It stops being fine when writes span several shards that must not coordinate.

### How are the 64 bits spent?

```diagram
┌──────┬──────────────────┬────────────┬────────┬──────────┐
│ sign │ time in ms       │ datacenter │ worker │ sequence │
│ 1    │ 41 bits          │ 5 bits     │ 5 bits │ 12 bits  │
└──────┴──────────────────┴────────────┴────────┴──────────┘
```

Time sits in the high bits, which is why sorting by ID sorts by time. If the requirement says "thousands of workers", move bits from sequence to identity: 8 sequence bits give 16,384 workers and still 256,000 IDs a second each.

The sign bit stays zero so the number is positive in every language and database.

### Draw this

```board
group green Inside one process: app engine watchdog

web [0,0] white: Web client | gets the ID as a string
app [1,0] white: Application code | asks for an ID, then | writes its row
db [2,0] yellow: Database | ID as primary key
clock [0,1] white: NTP clock | slews, does not step
engine [1,1] green: ID engine (library) | last millisecond + seq | stops if clock goes back
watchdog [1,2] red: Lease watchdog | freezes the engine early
etcd [2.5,2] yellow: etcd lease store | worker slots | high-water mark

app -> engine: next()
app -> db
app -> web
clock ..> engine
watchdog !> engine: freeze
watchdog -> etcd: renew
```

Draw the engine first, then the clock it trusts, then the lease that gives it a worker number. A central ID service brings back the network hop and becomes something whose outage stops every write.

### One ID, from start-up to stored row

1. The process starts and takes a lease in etcd.
2. It claims a free worker slot in one transaction.
3. It reads that slot's high-water mark and waits until its own clock is past it.
4. It records the end of its own lease window as the new mark and starts serving.
5. A request calls `next()`. The engine reads the clock, sets the sequence and packs the bits, all in memory.
6. The application writes its row with that ID as the primary key and returns it to the client as a string.
7. In the background the watchdog renews the lease and moves the mark forward with it.
8. On a clean shutdown it records the last millisecond used and releases the slot.

## Deep dives

### What happens inside next()?

**The obvious approach** is timestamp plus a random number. Two calls in one millisecond collide by chance, and "rarely" is not "never".

**Instead**, count within the millisecond. The core is a few lines, run under a lock:

```
next():
  now = clock_ms()
  if now < last:
      if last - now > 5:  fail "clock moved back"
      now = wait_until(last)          -- same millisecond, so the sequence continues
  if now == last:
      seq = (seq + 1) & 4095
      if seq == 0:        now = wait_until(last + 1)
  else:
      seq = 0
  if now >= lease_window_end:  fail "lease in doubt"
  last = now
  return (now - EPOCH) << 22 | dc << 17 | worker << 12 | seq
```

**The trap is the wrap to zero.** When the sequence is used up, you must wait for the next millisecond, or the ID repeats the first one of this millisecond. Code that masks with `& 4095` and forgets the check passes every light test and duplicates under load.

The lock is not a problem. The critical section is a few instructions, and a process generating 5 IDs a millisecond almost never contends. If it did, pack `last` and `seq` into one 64-bit word and update it with compare-and-swap.

Read the clock once per call and use that value everywhere. Reading it again after the checks means the ID may carry a time you never validated.

### What if the clock goes backwards?

**The obvious approach** is to trust the system clock. Time sync can step it, and a virtual machine can resume with the wrong time. If the generator carries on, it can reuse a millisecond and a sequence number it already used. That is a duplicate ID.

The engine remembers the last millisecond it used.

- **Small step, say up to 5 ms:** wait until the clock passes it. Callers see a short delay.
- **Larger step:** refuse to generate, take the worker out of service and raise an alarm. Other workers carry the load.

Also configure time sync to **slew** rather than step once the machine is running. Slewing corrects the clock by running it slightly fast or slow. With chrony, `makestep 1.0 3` allows a step only during the first three updates after boot. Ask for smeared leap seconds too. Slewing helps, but it does not replace the check, because hypervisors and operators can still move a clock.

**What fails next** is a jump forwards. If the clock leaps an hour ahead and is then corrected, `last` and the stored high-water mark are both an hour in the future. The worker is stuck for an hour. Compare each wall-clock advance with a monotonic clock, refuse implausible jumps, and if a mark was already poisoned, give the process a different slot.

### How do two processes never share a worker number?

At start-up, a process claims a free slot with a lease and renews it in the background. **The obvious approach** stops there. The hard case is not start-up. It is this:

```diagram
time    worker A                        etcd                       worker B
  0 s   renews lease, TTL 60 s          slot 7 is A's
  5 s   long pause, or cut off
 60 s                                   lease expires, slot free
 61 s                                                              claims slot 7
 70 s   wakes up, still holds 7                                    generating as 7
```

The lease store cannot stop A. **A must stop itself.** Give it a deadline shorter than the lease, counted from when the last successful renewal was *sent*, not when the reply arrived:

```
freeze_at = send_time_of_last_good_renewal + TTL - safety_margin
```

Measure it on a clock that only moves forward and keeps counting while the machine is suspended, which on Linux is `CLOCK_BOOTTIME`. Check it on every ID, and freeze well before the store would hand the slot to anyone else.

**What breaks next** is the store itself. With a 60 second lease, an etcd outage of a minute freezes every generator you have, and all writes stop together. Use a long lease, such as 10 minutes renewed every 30 seconds. You pay with slower reuse of a dead process's slot, which hardly matters while you have slots to spare. Release the slot on clean shutdown so deploys do not use them up.

An "epoch" number that increases on each reassignment is often suggested. It helps only if whatever receives the ID checks it, and an ordinary database insert does not. See [control plane and fencing](/system-design/playbooks/control-plane-and-fencing) and [leader election](/system-design/core-concepts/08-replication-failover-and-leader-election).

On Kubernetes, a StatefulSet pod ordinal gives a stable number with no lease service. It is only unique within that one StatefulSet, so combine it with a distinct prefix per cluster. A forced deletion of a pod on an unreachable node can leave two running with one ordinal.

### What happens after a restart?

A restarted process has forgotten the last millisecond it used. If its clock is now a little behind and it has the same worker number, it can repeat itself. The same is true of a new holder of the slot on a machine whose clock runs behind the old one.

**The obvious approach** is to save `last` on shutdown. A crash skips that step, and crashes are the case you care about.

**Instead**, write the mark ahead of time. It is the end of your lease window: "I may use timestamps up to here, and never beyond". Move it forward with each lease renewal. A new holder of the slot waits until its clock passes the mark.

```
on each renewal:  window_end = time_sent + TTL - safety_margin
                  etcd.txn(if slot is still mine: put(hwm, window_end))
next():           if now >= window_end: fail
on claim:         wait until clock_ms() > etcd.get(hwm)
```

The write is conditional so that a late renewal from an old holder cannot lower a newer mark. The store is touched once per renewal, never per ID, and the mark adds no new dependency: a worker that can keep its lease can keep its mark. On a clean shutdown, overwrite the mark with the last millisecond used and release the slot, so the next holder starts at once.

After a crash, the old slot stays leased until it expires, so the restarted process takes a different one. That is why you keep spare slots. A crash loop can eat through them, so alert on the number free.

### What goes wrong when other systems use the IDs?

- **JavaScript:** numbers are exact only up to 2^53 − 1. IDs pass that about 25 days after the epoch. Send them as strings in JSON, or browsers silently change the last digits.
- **Range sharding:** never range-shard on the raw ID. Every new write lands on the last shard.
- **Modulo sharding:** this one surprises people. At low traffic the sequence is almost always 0, so `id % 16` is 0 for nearly every row. Hash the ID first, or shard by user or tenant and keep the ID for ordering inside the shard. See [sharding and partitioning](/system-design/core-concepts/09-sharding-and-partitioning).
- **Pagination:** sorting by ID is only roughly time order. A row from a slow clock can appear behind a cursor you already passed. If that matters, re-read a few seconds behind the cursor and remove repeats.
- **Privacy:** anyone can read the creation time from an ID and guess volume. Use a separate random token where that matters.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| One process crashes | Nothing | Others carry on, its slot returns when the lease ends |
| Clock steps back a few ms | A short delay | Wait it out |
| Clock steps back further | That instance returns errors | Remove it from service and fix time sync |
| Paused or cut-off worker | Errors from that instance | It froze itself, then claims a slot again |
| etcd unavailable | Nothing at first, no new workers can start | Running workers continue until their deadline |
| All 1,024 slots taken | New instances fail to start | Release on shutdown, or move bits to identity in a new layout |
| A duplicate slips through | Primary key violation on insert | Treat it as an incident, find the two holders |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Generator in the application | No network hop, no central outage | Every process needs a worker number |
| 64-bit time-ordered ID | Compact, index-friendly keys | Creation time is visible to anyone |
| Stop on clock rollback | No duplicates | That worker is down for a while |
| Leased worker numbers | Automatic assignment and recovery | A coordination store to run |
| Long lease | Survives a store outage | Dead workers' slots return slowly |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "IDs are globally ordered by time" | Ordered per worker, only roughly across workers |
| "A central service hands out each ID" | Generate locally and coordinate only at start-up |
| "NTP keeps clocks right" | Detect rollback and stop rather than duplicate |
| "The lease expires, so it is safe" | The old worker must stop before the lease ends |
| "Just use UUIDs" | Say what 128 bits and random order cost, and that v7 fixes the order |

**How deep to go:** with one to two years of experience, the bit layout, sequence overflow and clock rollback make a strong answer. Senior candidates are expected to cover paused workers, restarts and the hot shard.

## 60-second recall

- **Layout:** 1 sign, 41 time, 5 datacentre, 5 worker, 12 sequence.
- **Limits:** 69.7 years, 1,024 workers, 4,096 IDs per millisecond each.
- **Hot path:** in memory, no network.
- **Clock back:** wait if tiny, otherwise stop.
- **Worker number:** leased, and the holder stops itself early.
- **Restart:** wait past a high-water mark written in advance.
- **Web:** send as a string.

:::depth Senior | Sequence overflow and bursts | Waiting a millisecond is usually the right answer.
The 4,097th ID in one millisecond has no sequence number left. Spinning until the next millisecond costs under 1 ms and keeps the ID honest.

A batch request for 10,000 IDs therefore takes about 3 milliseconds on one worker: 4,096, then 4,096, then the rest. Say that number if asked about bulk inserts.

If a single worker hits this often, you have a skew problem, so spread the calls across more processes or give the sequence more bits.

Some generators borrow from the future by advancing their own logical timestamp instead of waiting. That avoids the pause, but now the ID's time is ahead of the clock. If unbounded, a restart can collide with timestamps already used, and a burst can push the generator seconds ahead, which distorts ordering against other workers. If you borrow, cap how far ahead you may run, and make sure the high-water mark covers it.

A third answer is to fail with a clear error and let the caller back off. It is rarely better than a sub-millisecond wait.
:::

:::depth Senior | Making a late ID harmless | Check the timestamp against the lease, not only the lease against the clock.
A process can pause between checking its deadline and returning an ID. Is that ID dangerous?

Read the time once, check that this millisecond falls inside your lease window, and build the ID from that same reading. An ID released late still carries an old millisecond. The next holder of the slot only uses milliseconds after your window ended, plus a margin for clock difference, so the two cannot match.

A worked case: the window ends at 12:00:30.000. A reads 12:00:29.999, passes the check and then sleeps for two minutes. B claims the slot later and starts at 12:01:00 or after. A wakes and returns an ID stamped 12:00:29.999. B never used that millisecond.

The guarantee rests on the two machines' clocks differing by less than the margin. Say that assumption out loud. With NTP the offset is normally a few milliseconds, so a margin of several seconds is generous. Alert when any host's measured offset goes above a small fraction of the margin.
:::

:::depth Senior | Why ordered keys help the database | Random keys scatter writes across the whole index.
A B-tree keeps keys sorted. With random UUIDv4 keys, each insert lands on an arbitrary page. Once the index is larger than memory, most inserts must first read that page from disk, and pages split all over the tree and end up partly empty.

Time-ordered keys append near the right-hand edge. Those few pages stay cached, splits happen at one end, and recent rows sit together, so "the newest 50" reads very few pages.

The same property has two costs. Many threads inserting at the same edge contend for one page at very high rates. And range-sharding by the key sends every write to one shard. Ordering helps inside a shard and hurts across shards.

The size argument is separate. In PostgreSQL or MySQL, an 8-byte key is repeated in each foreign key, and in InnoDB in each secondary index. A wider key means fewer entries per page. More in [indexing](/system-design/core-concepts/10-indexing-and-query-optimization).
:::

:::depth Senior | The two alternatives, properly | Know why you rejected each one.
**Ticket server.** A database row holds the next number, and each application server reserves a block of 10,000 with one atomic update. At a million IDs a second that is only 100 updates a second. IDs are unique and roughly increasing, with gaps when a server dies. There are no clocks and no worker numbers. You give up ordering by time across servers, since one server may still be using an old block while another uses a newer one. The database must be highly available, and a failover to a lagging replica could reissue a block.

**UUIDv7.** 48 bits of Unix time in milliseconds, then 74 random bits apart from the version and variant fields. No coordination at all, and any process, including a phone, can generate one. Collisions are not a practical concern. It costs 16 bytes, and ordering within a millisecond is random unless the library adds a counter.

If the interviewer drops the 64-bit requirement, move to UUIDv7 and delete the lease service from your drawing. Saying what you would delete is a strong signal.
:::

:::depth Staff | Planning for 2089 and for mistakes | The layout is a contract you cannot quietly change.
Changing the epoch or moving bits after IDs exist can make a new ID equal an old one or sort before it. A safe change picks a new layout whose values are all larger than anything issued, and updates every parser before the first new ID appears.

For example, moving from 12 to 10 sequence bits to gain 2 worker bits shifts nothing in the time field, so new IDs still sort after old ones. Changing the epoch is the dangerous one: a later epoch makes the time field smaller, and new rows would sort before old ones.

So decide the split with room to grow, and keep parsing in one shared library. Services that decode bits by hand are what make migration slow.

Watch clock offset, lease renewal failures, sequence waits per worker and the number of free slots. Clock offset and free slots are the two early warnings, since both give you hours to act before anything fails.
:::
