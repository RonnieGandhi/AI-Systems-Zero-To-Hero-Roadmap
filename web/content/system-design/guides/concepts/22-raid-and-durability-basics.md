RAID joins several drives in one machine into one volume, to survive a drive failure, go faster or both. It is a useful tool with a narrow job, and the interview trap is treating it as the whole durability story.

> **The answer in 30 seconds.** RAID 0 stripes for speed and loses everything with one drive. RAID 1 mirrors. RAID 5 and 6 use parity to survive one or two drive failures at the price of slow small writes. RAID 10 stripes over mirrors and is the usual pick for a self-hosted database. None of them protects against losing the machine or deleting data, so you still need replicas on other hosts and backups you have restored.

## Why it matters

Drives fail. RAID keeps a server running when one does, which turns a midnight outage into a part you swap the next morning.

But "the data is safe, it is on RAID" confuses one kind of failure with all of them. Name the failure you are designing against first: one drive, two drives, a controller, a whole server, a data centre or a bad `DELETE`.

| Layer | Protects against | Still loses, or copies |
|---|---|---|
| RAID mirror or parity | The stated drive failures inside one array | Controller or array loss, bad writes, deletes, some silent corruption |
| Database replica on another host or zone | Losing the primary machine | Logical damage replicates. Recent writes depend on commit policy |
| Versioned, isolated backup | Deletion, corruption, site loss | Changes since the last recovery point. Worthless if the restore fails |
| Checksums with scrubbing | Detects bad sectors and damaged data | The data, if no good copy remains |

More copies inside one chassis do not replace any of the other rows. In the cloud, managed volumes already replicate internally, so state the durability and failover you need instead of drawing RAID inside them. RAID still matters for your own database servers, and it is the easiest way to understand erasure coding.

## How it works

Three ideas do all the work:

- **Striping** spreads consecutive blocks across drives, so they work in parallel.
- **Mirroring** writes the same block to two or more drives.
- **Parity** stores a value from which one missing block can be calculated.

```diagram
RAID 10: mirrored pairs, with data striped across the pairs

        pair 1              pair 2
   ┌──────┬──────┐     ┌──────┬──────┐
   │  D1  │  D1  │     │  D2  │  D2  │
   │  D3  │  D3  │     │  D4  │  D4  │
   └──────┴──────┘     └──────┴──────┘

RAID 5: one parity block per stripe, rotating between drives

    drive A    drive B    drive C    drive D
   ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐
   │   D1   │ │   D2   │ │   D3   │ │  P123  │
   │   D4   │ │   D5   │ │  P456  │ │   D6   │
   │   D7   │ │  P789  │ │   D8   │ │   D9   │
   └────────┘ └────────┘ └────────┘ └────────┘
```

### Parity is XOR

XOR gives 1 where bits differ. Apply it twice with the same value and you get the original back.

```
D1 = 1011 0010
D2 = 0110 1100
P  = D1 ⊕ D2 = 1101 1110

drive with D1 dies:
D1 = P ⊕ D2  = 1011 0010
```

This works only if the surviving blocks and the parity come from the same version of the stripe. If power fails after the data is written but before the parity is, the two disagree, and a later rebuild produces garbage. This is the **write hole**. Battery or flash-backed controller cache, journals or a copy-on-write design such as ZFS's RAID-Z are how systems close it.

RAID 6 keeps two parity values calculated in different ways, so it can solve for two missing blocks.

### The levels

| Level | Usable capacity with `N` equal drives | Survives | Small write costs | Fits |
|---|---|---|---|---|
| RAID 0 | `N` | Nothing | 1 I/O | Scratch data you can recreate |
| RAID 1 (two drives) | Half | One drive | 2 writes | Boot and small critical volumes |
| RAID 5 | `N - 1` | Any one drive | 4 I/Os | Read-heavy bulk storage |
| RAID 6 | `N - 2` | Any two drives | 6 I/Os | Large arrays needing a second margin |
| RAID 10 | `N / 2` | One drive in each mirror pair | 2 writes | Write-heavy, latency-sensitive databases |

With four drives of 4 TB, RAID 5 gives 12 TB (75%), RAID 6 gives 8 TB and RAID 10 gives 8 TB.

RAID 10 "survives half the drives" only in the lucky case. Lose both drives of one pair and the whole stripe set is gone. RAID 5 "survives one drive" does not mean you are safe after that failure: a second failure, or one unreadable sector, before the rebuild finishes can lose data.

### The small write penalty

Changing one block on RAID 5 means the parity must change too. Rather than read the whole stripe, the array does this:

```
1. read old data D
2. read old parity P
3. compute P' = P ⊕ D ⊕ D'
4. write new data D'
5. write new parity P'          four device I/Os for one logical write
```

RAID 6 reads old data and both parities and writes all three, six I/Os. A **full stripe write** avoids the reads, because parity can be computed from the new data alone, so large sequential writes are fine.

```
8 drives at 200 random IOPS each = 1,600 IOPS of raw writes
RAID 10:  1,600 / 2  =  800 small writes/s
RAID 5:   1,600 / 4  =  400 small writes/s
RAID 6:   1,600 / 6  ≈  267 small writes/s
```

These are first-order figures that ignore controller caching. Mirroring also writes twice, but reads no old parity, which is why RAID 10 is the common choice for transaction processing.

A [write-ahead log](/system-design/core-concepts/23-wal-and-data-durability) makes the commit path mostly sequential, but checkpoints and reads still do random I/O. And RAID does not remove the need to flush. A controller cache without power protection can acknowledge a write and then lose it.

## Choosing and trade-offs

| You care most about | Choose | You give up |
|---|---|---|
| Write latency on a database | RAID 10 | Half the raw capacity |
| Capacity on mostly-read data | RAID 6 | Small write speed, and rebuild reads every drive |
| Raw speed for disposable data | RAID 0 | All of it on one failure |
| Simple two-drive safety | RAID 1 | Half the capacity |

My advice for a self-hosted database: RAID 10, plus replication to another machine, plus backups. Avoid RAID 5 with large drives when the data matters. Benchmark with your record size, concurrency and cache settings, including with a drive removed.

### Erasure coding: parity across machines

Distributed storage applies the same idea across servers. A `k+m` code splits data into `k` data fragments and adds `m` parity fragments. With a code such as Reed-Solomon, **any `k`** of the `k+m` can rebuild the data.

```
raw bytes stored = (k + m) / k × original

3 copies    3.0×    survives 2 losses
6+3         1.5×    survives 3 losses
```

The difference from a local array is placement. Put the nine fragments on nine hosts in different racks or zones and you survive failures no single server could. The numbers alone prove nothing: correlated failures, lost metadata, slow repair, buggy clients and deletion still count.

| | Replication | Erasure coding |
|---|---|---|
| Healthy read | One copy from one node | Data fragments from several nodes |
| Read with a fragment missing | Another copy | Fetch `k` fragments and compute |
| Repair traffic for one lost unit | About one unit | About `k` units |
| Small objects | Fine | Usually packed into large sealed stripes first |
| Fits | Hot data | Large, cold or immutable data |

The [blob storage](/system-design/problems/87-blob-storage-s3) design replicates hot data and erasure codes cold data, with 6+3 as an illustrative profile. It is not a claim about how any provider works. The [object storage guide](/system-design/core-concepts/21-storage-types-block-file-object) covers the interface on top.

## Failure modes

### The rebuild window

Replacing a drive starts a repair. It does not finish one. A parity array reads every surviving drive to compute the missing blocks, while still serving users. A mirror copies the partner drive.

```
rebuild time ≳ bytes to rebuild ÷ sustained repair speed

12 TiB ÷ 200 MiB/s ≈ 62,900 s ≈ 17.5 hours
```

That assumes full speed with no user traffic, retries or throttling, so real windows are often much longer. Classic arrays rebuild the whole drive. Some file systems, such as ZFS, rebuild only the used data.

| During the window | What protects you |
|---|---|
| RAID 5 | Nothing. Any further failure or bad sector can lose data |
| RAID 6 | One more drive failure |
| RAID 10 | Other pairs can fail, but the partner of the dead drive is critical |

Bigger drives mean longer windows even if failure rates stay the same. Drives from one batch can also fail close together.

Throttling the rebuild protects user latency and lengthens the exposure. That is a durability decision, not a tuning detail. A hot spare starts the repair sooner but adds no redundancy while idle.

### Silent errors

A sector can rot without anyone noticing until a rebuild needs it. Schedule **scrubs** that read and verify everything, use end-to-end checksums where your stack has them, watch media error counters and alert on degraded arrays. An array that has run degraded for a month without an alert is a RAID 0 waiting to happen.

### Making the argument end to end

For a ledger on your own hardware:

1. RAID 10 keeps a drive failure from taking the host down.
2. A synchronous log flush makes a commit survive a crash or power cut, given hardware that honours flushes.
3. A synchronous standby covers losing the host.
4. Archived log and versioned snapshots give recovery points against mistakes.

Saying "RAID 10, so no data loss" skips three of the four. The [banking ledger](/system-design/problems/78-banking-ledger-system) depends on transactional logging and synchronous replication, not on a RAID level. A [key-value store](/system-design/problems/03-key-value-store) may mirror drives under its log and sorted tables, but replicas and repair are still the application's job.

Clusters such as [HDFS and GFS](/system-design/core-concepts/24-distributed-file-systems-gfs-hdfs) copy blocks across machines and racks, so host-level RAID is not their durability mechanism. Re-replicating after a lost node is a rebuild at cluster scale, using network and disk bandwidth.

Finish with proof. **RPO** is how much acknowledged history you may lose, **RTO** how long restoring takes. Redundancy helps you meet them. Only a measured restore shows that you do.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "RAID is our backup" | It covers drive failure. Deletes are copied to every drive |
| "RAID 10 survives half the drives" | One per pair. Two in the same pair is total loss |
| "RAID 5 is safe with one spare" | It has no redundancy until the rebuild completes |
| "Parity is cheap" | A small write costs four or six device I/Os |
| "We will use RAID on our cloud volume" | The volume already replicates, so state what host or zone failure needs |
| "Replicas mean we do not need backups" | Replicas faithfully copy the bad write |

## 60-second recall

- **0:** speed, no safety. **1:** mirror.
- **5:** one drive, four I/Os per small write.
- **6:** two drives, six I/Os.
- **10:** mirrored pairs, two writes, half capacity.
- **Rebuild:** hours to days, the dangerous period.
- **Across machines:** erasure coding, `(k+m)/k` overhead.
- **Never:** a substitute for replicas or backups.

:::depth Senior | The unreadable sector during rebuild | Large RAID 5 arrays can fail to rebuild without a second dead drive.
Drive data sheets give an unrecoverable read error rate, often one error in 10^14 bits for desktop drives and 10^15 for enterprise ones.

Take four 12 TB drives in RAID 5. Rebuilding one reads the other three in full: 36 TB, about 2.9 × 10^14 bits. At the enterprise figure of 10^-15, you expect 0.29 errors, roughly a one in four chance of at least one. At 10^-14 you would expect nearly three.

Treat this as a warning, not a forecast. The data sheet number is a bound, many drives do far better, and errors cluster rather than spread evenly. But it shows why the risk grows with capacity while the level's label stays "survives one failure".

What helps: RAID 6, which can correct a bad sector while one drive is missing. Regular scrubs, which find rotten sectors while redundancy still exists to repair them. Smaller arrays. And controllers or file systems that lose one file or stripe on an error instead of abandoning the whole rebuild.
:::

:::depth Senior | Controller cache and lying drives | A fast acknowledgement is only as good as the power protection behind it.
RAID controllers and drives keep a volatile write cache and can reply before data is on stable media. That makes writes look very fast.

A **battery or flash-backed** cache keeps that data through a power cut and writes it out afterwards. With it, write-back caching is both fast and safe, and it also helps the parity penalty by gathering small writes into full stripes.

Without protection, switch the controller to write-through, or accept that a power cut can lose acknowledged commits and damage pages. Watch for the failing case: many controllers silently drop to write-through when the battery degrades, and commit latency jumps for no visible reason.

Check the drives too. An SSD without power-loss protection may hold acknowledged data in its own cache. Database flushes are only meaningful if every layer passes them down and honours them.

A quick sanity test is to measure flush latency. A spinning disk that reports thousands of durable writes a second on a single thread is not really writing to the platter, since each rotation takes several milliseconds.
:::

:::depth Staff | Choosing an erasure code | Lower overhead is paid for during repair.
Compare 6+3 with 12+4. The first stores 1.5 times the data and tolerates three losses. The second stores about 1.33 times and tolerates four. The wider code looks better on both counts.

The bill arrives in repair. Rebuilding one lost 1 GB fragment reads 6 GB across the network with 6+3 and 12 GB with 12+4. A failed 20 TB server holds many fragments, so repair traffic is many times 20 TB and competes with users. Slower repair means a longer window in which more losses can stack up.

Wider codes also need more independent places. Sixteen fragments should sit in sixteen failure domains, and surviving the loss of a whole zone limits how many fragments each zone may hold. With three zones and 6+3 at three per zone, losing a zone leaves exactly six: readable, with no margin left.

Locally repairable codes add extra parity over small groups, so a single loss is fixed by reading a few fragments, at slightly higher storage.

A common design writes new data with three copies, then converts sealed, cooled data to an erasure code in the background. Do not delete the copies until the fragments are written and verified.
:::
