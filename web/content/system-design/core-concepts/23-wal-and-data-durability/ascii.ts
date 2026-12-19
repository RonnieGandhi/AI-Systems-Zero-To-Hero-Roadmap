export const diagram1 = `
  Transaction commit path (WAL before data pages)

 [ Client COMMIT request ]
            │
            ▼
 ┌───────────────────────────────────────────────┐
 │ Database (in-memory buffer pool)              │
 │  1. Append transaction record to WAL buffer   │
 └──────────────────────┬────────────────────────┘
                        │ fsync (sync path)
                        ▼
 ┌───────────────────────────────────────────────┐
 │ Disk — Write-Ahead Log (sequential append)    │
 │  2. Durably persisted on disk                   │
 └──────────────────────┬────────────────────────┘
                        │
            ◄───────────┘  3. ACK client ("committed")
                        │
                        │ async / batched (background)
                        ▼
 ┌───────────────────────────────────────────────┐
 │ Disk — Data pages (B+Tree / heap files)       │
 │  4. Flush dirty pages during checkpoint       │
 └───────────────────────────────────────────────┘`;

export const diagram2 = `
  Crash recovery after power loss (memory wiped)

                [ Crash — buffer pool lost ]
                              │
                              ▼
                ┌──────────────────────────┐
                │ 1. Load last checkpoint  │  (known-good data pages)
                └─────────────┬────────────┘
                              │
                              ▼
                ┌──────────────────────────┐
                │ 2. Replay WAL forward    │  (scan LSN sequence)
                └─────────────┬────────────┘
                              │
                ┌─────────────┴─────────────┐
                ▼                           ▼
     [ Committed tx in log ]      [ Uncommitted tx in log ]
                │                           │
                ▼ REDO (all logged)         ▼ UNDO (losers only)
     Repeat history on pages       Roll back partial writes
                │                           │
                └─────────────┬─────────────┘
                              ▼
                   [ Consistent database state ]`;

export const diagram3 = `
  Streaming replication — WAL shipped to standby

 ┌────────────────────────────────┐       ┌────────────────────────────────┐
 │ Primary                        │       │ Standby / Replica              │
 │  ┌──────────────────────────┐  │       │                                │
 │  │ WAL stream (LSN sequence)│  │──────►│ Apply WAL → local data pages   │
 │  └──────────────────────────┘  │       │ (read-only queries optional)   │
 │  Client writes ──► leader only │       │                                │
 └────────────────────────────────┘       └────────────────────────────────┘`;
