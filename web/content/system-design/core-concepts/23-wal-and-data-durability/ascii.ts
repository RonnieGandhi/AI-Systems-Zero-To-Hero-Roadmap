export const diagram1 = `
 [ Client Request ]
        │
        ▼
 ┌───────────────────────────────────────────────┐
 │ Database (In-Memory Buffer Pool)              │
 │  1. Log transaction intent to WAL buffer      │
 └──────────────────────┬────────────────────────┘
                        │
                        ▼
 ┌───────────────────────────────────────────────┐
 │ Disk Storage (Durable WAL)                    │
 │  2. fsync WAL record sequentially to disk     │
 └──────────────────────┬────────────────────────┘
                        │
                        ▼
 [ Acknowledgment ] ◄───┘ (Transaction marked "Committed" in < 1ms)
        │
        │ (Async / Lazy / Batch)
        ▼
 ┌───────────────────────────────────────────────┐
 │ Disk Storage (Data Pages / B+Tree)            │
 │  3. Flush dirty memory pages to disk          │
 └───────────────────────────────────────────────┘`;

export const diagram2 = `
                [ System Crash / Memory Lost ]
                              │
                              ▼
                ┌──────────────────────────┐
                │ Load Last Checkpoint     │ (Consistent starting state)
                └─────────────┬────────────┘
                              │
                              ▼
                ┌──────────────────────────┐
                │ Replay WAL on Disk       │ (Log Sequence scan forward)
                └─────────────┬────────────┘
                              │
                ┌─────────────┴─────────────┐
                ▼                           ▼
   [ Committed Transactions ]  [ Uncommitted Transactions ]
          │                           │
          ▼ (REDO)                    ▼ (UNDO)
   Apply to Data Pages         Rollback Data Pages
          │                           │
          └─────────────┬─────────────┘
                        ▼
            [ Consistent DB State ]`;

export const diagram3 = `
 ┌────────────────────────────────┐       ┌────────────────────────────────┐
 │ Primary Database               │       │ Replica Database               │
 │  ┌──────────────────────────┐  │       │                                │
 │  │ WAL (Log Sequence: LSN)  │  │       │                                │
 │  └────────────┬─────────────┘  │       │                                │
 │               │ (Stream Log)   │       │                                │
 │               └────────────────┼───────┼──► Receive WAL Stream          │
 │                                │       │       │                        │
 │                                │       │       ▼                        │
 │                                │       │    Apply WAL to Local Pages    │
 └────────────────────────────────┘       └────────────────────────────────┘`;
