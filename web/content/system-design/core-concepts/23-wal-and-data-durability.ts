export const title = "WAL and Data Durability";
export const summary = "| | |";
export const content = `# WAL and Data Durability

| | |
|---|---|
| **Study time** | 15 min |
| **Interview weight** | Medium-High — core to database internals and crash recovery |
| **Prerequisites** | RAID (22), Replication & Failover (08) |
| **Taught in** | KV Store, Stock Exchange, CDC Pipeline, Event Sourcing, Payment, Kafka, Distributed Consensus, Time-Series DB |

## Why Interviewers Ask This

"What happens if the database crashes mid-transaction?" The answer is WAL. Interviewers use this to test whether you understand the difference between "data acknowledged to the client" and "data safely on disk." A candidate who says "we use Redis for durability" or "the transaction is committed once the SQL executes" doesn't understand crash recovery. WAL is the most fundamental durability mechanism in databases, message brokers, and consensus systems.

## The Problem WAL Solves

Databases store data in two places:
1. **In-memory** (buffer pool): Fast reads/writes, but lost on crash
2. **On-disk** (data files/pages): Durable, but random writes are slow

If you write directly to disk data pages, a crash mid-write leaves the page in an inconsistent state. You cannot atomically update a complex data structure (B-tree page, index entry, data row) with a single disk write.

**WAL solves this**: Write the INTENT to a sequential log FIRST. Then apply to data pages lazily. If the system crashes, replay the log from the last checkpoint to recover.

## How WAL Works

### Normal Operation

\`\`\`
1. Client: UPDATE accounts SET balance = 500 WHERE id = 123
2. DB: Write log record to WAL: [TXN_42, UPDATE, accounts, id=123, old_balance=400, new_balance=500]
3. DB: fsync WAL to disk → ACK to client ("committed")
4. DB (later, async): Apply change to data page in buffer pool
5. DB (even later): Flush dirty pages to disk (checkpoint)
\`\`\`

### Crash Recovery

\`\`\`
System crashes. Data pages in memory are lost. WAL on disk survives.

Recovery:
1. Load last checkpoint (consistent snapshot of data pages)
2. Replay WAL entries after checkpoint:
   - Committed transactions → REDO (apply to data pages)
   - Uncommitted transactions → UNDO (rollback from data pages)
3. System is now in a consistent state
\`\`\`

### Key Design Decision: WAL Write Frequency

| Policy | Durability | Write Latency | Write Throughput |
|---|---|---|---|
| \`fsync\` every commit | No data loss on crash | High (disk sync per transaction) | Low |
| \`fsync\` every N seconds (group commit) | Lose up to N seconds of committed data | Medium | High (batching) |
| No \`fsync\` (async) | All data since last \`fsync\` at risk | Lowest | Highest |

**Interview answer**: "For financial data, we use \`fsync\` on every commit — durability > latency. For analytics, group commit every 1 second is acceptable. For cache, no WAL at all."

## WAL in Different Systems

| System | WAL Implementation | Notes |
|---|---|---|
| **PostgreSQL** | WAL (Write-Ahead Log) | 16 MB segment files; used for replication (streaming), PITR (archive) |
| **MySQL/InnoDB** | Redo Log | Circular; two files by default; \`innodb_flush_log_at_trx_commit\` controls sync |
| **RocksDB / LevelDB** | WAL + MemTable → SSTable | LSM-tree: WAL protects MemTable; SSTables are persistent |
| **Kafka** | Commit log IS the WAL | Append-only; replication for durability; no separate WAL + data separation |
| **etcd / Raft** | Raft log = WAL | Log entries replicated to majority before applied to state machine |
| **Redis** (AOF) | Append-Only File | Optional; \`appendfsync always/everysec/no\`; not the primary storage model |
| **ZooKeeper** | Transaction log | Write-ahead log + snapshot for recovery |

## WAL and Replication

In primary-replica replication:

\`\`\`
Primary:                    Replica:
  Write to WAL  ──────→     Receive WAL stream
  Apply to pages             Apply WAL to local pages
  (WAL shipping / streaming replication)
\`\`\`

The primary's WAL is the replication stream. This is how PostgreSQL streaming replication, MySQL binlog replication, and Kafka partition replication work.

## WAL Retention and Checkpointing

WAL cannot grow forever. Checkpointing truncates the WAL:

1. **Checkpoint**: Flush all dirty pages from buffer pool to disk data files
2. **WAL truncation**: All WAL entries BEFORE the checkpoint LSN (Log Sequence Number) are no longer needed for recovery → can be deleted/archived
3. **PITR** (Point-in-Time Recovery): If WAL is archived (shipped to separate storage), you can replay to any point in time → recover from logical errors

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| "Data is committed when SQL returns" | Until WAL is fsync'd, crash = data loss | Explicitly say: "acknowledgment after WAL fsync, not after SQL execution" |
| Confusing WAL with backup | WAL protects against crash, not accidental deletion or datacenter loss | "WAL for crash recovery; snapshots for logical recovery; backups for disaster recovery" |
| No checkpoint strategy | WAL grows unbounded → disk fills → system halts | "Checkpoints every N minutes or WAL segments; archive old WAL if PITR needed" |
| Ignoring checkpoint I/O impact | Checkpoint flushes dirty pages → spike in disk I/O → latency spike | "Rate-limited checkpointing (spread I/O over time); monitor checkpoint duration" |
| Async WAL for financial data | \`fsync=off\` for payment database = catastrophic | "For payments, \`fsync\` every commit. Durability is non-negotiable." |

## Where This Appears Across the 103 Problems

- **KV Store** (Problem 10): LSM-tree WAL + MemTable + SSTable design
- **Kafka** (Problem 5): The commit log IS the WAL — same append-only, sequential-write design
- **Stock Exchange** (Problem 28): WAL + event-sourced order book for crash recovery
- **CDC Pipeline** (Problem 31 Batch 2): CDC reads the database WAL (MySQL binlog, Postgres WAL) — the CDC pipeline IS WAL consumption
- **Payment** (Problem 16): WAL with synchronous replication for financial durability
- **Distributed Consensus** (Problem 30): Raft log = WAL; log replication = WAL shipping
- **Event Sourcing** (Problem 22): Event log as immutable WAL; state rebuilt from log replay

## 5-Minute Revision Card

- WAL: write intent to sequential log BEFORE updating data pages
- Crash recovery: checkpoint (consistent snapshot) + replay WAL (redo committed, undo uncommitted)
- Write policies: \`fsync\` every commit (max durability), group commit (balance), async (max throughput)
- Checkpointing: flush dirty pages → truncate WAL → bound recovery time
- WAL is the replication stream: primary WAL → streamed to replicas → applied locally
- Not a backup: WAL protects against crash. Backups protect against deletion/datacenter loss.
- Every database, consensus system, and durable queue uses WAL or a variant of it`;
