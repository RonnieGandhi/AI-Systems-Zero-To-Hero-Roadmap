export const title = "RAID and Durability Basics";
export const summary = "| | |";
export const content = `# RAID and Durability Basics

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Low-Medium — rarely a standalone question but shows depth in storage discussions |
| **Prerequisites** | Storage Types (21), WAL (23) |
| **Taught in** | KV Store, Distributed Cache, Blob Storage, Backup & Disaster Recovery, Time-Series DB |

## Why Interviewers Ask This

RAID tests whether you understand local vs system-level durability. A candidate who says "we have RAID, so we don't need backups" doesn't understand failure domains. A candidate who chooses RAID 6 for a write-heavy database without testing shows inexperience. The key insight interviewers look for: RAID protects against disk failure; it does NOT protect against node failure, data corruption, accidental deletion, or datacenter loss.

## RAID Levels

| Level | Name | How | Read Performance | Write Performance | Usable Capacity (N disks, size S) | Fault Tolerant |
|---|---|---|---|---|---|---|
| **RAID 0** | Striping | Data split across disks (no redundancy) | N× (parallel reads) | N× (parallel writes) | N × S | 0 disks (any failure = data loss) |
| **RAID 1** | Mirroring | Identical copy on two disks | 2× (can read from either) | 1× (write to both) | S | 1 disk |
| **RAID 5** | Striped with Distributed Parity | Data + parity spread across N disks | N× (reads from data disks) | Slower (compute + write parity) | (N-1) × S | 1 disk |
| **RAID 6** | Striped with Double Parity | Like RAID 5 with two parity blocks | N× (reads from data disks) | Even slower (two parity computations) | (N-2) × S | 2 disks |
| **RAID 10** | Striped Mirrors (1+0) | Mirror then stripe across pairs | N× | N/2× | (N/2) × S | 1 disk per mirror pair (min) |

### Which RAID to Choose?

| Workload | Recommended RAID | Why |
|---|---|---|
| **Write-heavy database** (Postgres primary, high commit rate) | RAID 10 | Best write performance; no parity computation overhead |
| **Read-heavy database** (read replicas, analytics) | RAID 10 or RAID 5 | RAID 10 for performance; RAID 5 if capacity efficiency matters |
| **Bulk storage / archive** (rare writes, capacity-focused) | RAID 6 | Best capacity efficiency; dual-disk failure protection |
| **Temporary / scratch data** (caching, staging, non-critical) | RAID 0 | Maximum performance; data loss is acceptable |
| **Boot volume / OS disk** | RAID 1 | Simple, reliable; boot recovery straightforward |
| **Never** | RAID 5 for write-heavy DB | Write penalty from parity computation kills throughput |

## What RAID Does NOT Protect Against

RAID is local disk redundancy only. It does not protect against:

| Failure | RAID Protects? | What Does? |
|---|---|---|
| Disk failure (1 disk) | Yes (RAID 1/5/6/10) | RAID itself |
| Disk failure (2+ simultaneous) | Only RAID 6 (2 disks), RAID 10 (if both mirrors fail) | Replication across nodes |
| Node failure (power, hardware, OS crash) | No | Replication; failover to replica |
| Data corruption (bit rot, silent corruption) | Limited (RAID scrub helps) | Checksums (ZFS, end-to-end); WAL verification |
| Accidental deletion | No | Backups; point-in-time recovery |
| Ransomware / malicious deletion | No | Immutable backups; off-site replicas |
| Datacenter failure (fire, flood, outage) | No | Cross-region replication; off-site backups |
| Application bug corrupting data | No | Backups; point-in-time recovery |

## RAID vs Replication vs Backups

| Strategy | Protects Against | Recovery Time | RPO |
|---|---|---|---|
| **RAID** | Single disk failure | Seconds (rebuild) | Zero (if rebuild succeeds) |
| **Replication** (sync) | Node failure | Seconds (promote replica) | Zero |
| **Replication** (async) | Node failure | Seconds (promote replica) | Seconds of data loss |
| **Snapshots** | Logical corruption, accidental deletion | Minutes (restore snapshot) | Hours (since last snapshot) |
| **Backups** | Catastrophic failure, ransomware, corruption | Hours to days (restore from backup) | Hours to days (since last backup) |
| **Off-site backups** | Datacenter loss | Days (rebuild infrastructure) | Hours to days |

## In the Cloud Era

Cloud providers abstract RAID away. When you provision an EBS volume or managed DB:

- AWS EBS \`gp3/io2\`: Data is automatically replicated within an AZ (like RAID behind the scenes)
- AWS RDS: Multi-AZ deployment = synchronous replication to standby (like RAID 1 across machines)
- GCP Persistent Disk: Automatically replicated

So why learn RAID? Because:
1. Interviewers still ask about it to test storage fundamentals
2. On-premise / hybrid deployments need it
3. Understanding the concepts helps you reason about cloud durability guarantees

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| "RAID means we don't need backups" | RAID ≠ backup; different failure domains | "RAID for disk failure; replication for node failure; backups for datacenter/ransomware protection" |
| RAID 5 for write-heavy DB | Write penalty from parity; terrible write throughput | "RAID 10 for write-heavy DB; RAID 5 for read-heavy or archival" |
| Ignoring rebuild time | Large HDD RAID 5 rebuild takes hours/days; another disk failure during rebuild = total loss | "RAID 6 for large arrays (dual parity tolerates second failure during rebuild)" |
| RAID 0 for anything important | No redundancy; any disk failure = all data lost | Only for scratch/cache/non-critical data |

## Where This Appears Across the 103 Problems

- **KV Store** (Problem 10): Storage engine uses RAID 10 for WAL + SSTable storage
- **Blob Storage S3** (Problem 15 Batch 2): Erasure coding (a modern, distributed alternative to RAID)
- **Backup & Disaster Recovery** (Problem 37 Batch 3): RAID + replication + snapshots + off-site backups = layered durability
- **Time-Series DB** (Problem 16 Batch 2): RAID 10 for hot data; erasure coding for cold data

## 5-Minute Revision Card

- RAID 0 = stripe (performance, no redundancy). RAID 1 = mirror (redundancy, 50% capacity).
- RAID 5 = distributed parity (1 disk failure OK, write penalty). RAID 6 = double parity (2 disk failure OK).
- RAID 10 = stripe of mirrors (best performance + redundancy, 50% efficiency).
- Write-heavy DB → RAID 10. Archive/capacity → RAID 6. Cache/scratch → RAID 0.
- RAID protects: disk failure. RAID does NOT protect: node failure, corruption, deletion, datacenter loss.
- Durability hierarchy: RAID < Replication < Snapshots < Backups < Off-site Backups`;
