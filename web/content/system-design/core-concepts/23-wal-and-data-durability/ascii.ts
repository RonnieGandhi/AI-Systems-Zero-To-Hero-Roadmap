export const diagram1 = `1. Client: UPDATE accounts SET balance = 500 WHERE id = 123
2. DB: Write log record to WAL: [TXN_42, UPDATE, accounts, id=123, old_balance=400, new_balance=500]
3. DB: fsync WAL to disk → ACK to client ("committed")
4. DB (later, async): Apply change to data page in buffer pool
5. DB (even later): Flush dirty pages to disk (checkpoint)`;

export const diagram2 = `System crashes. Data pages in memory are lost. WAL on disk survives.

Recovery:
1. Load last checkpoint (consistent snapshot of data pages)
2. Replay WAL entries after checkpoint:
   - Committed transactions → REDO (apply to data pages)
   - Uncommitted transactions → UNDO (rollback from data pages)
3. System is now in a consistent state`;

export const diagram3 = `Primary:                    Replica:
  Write to WAL  ──────→     Receive WAL stream
  Apply to pages             Apply WAL to local pages
  (WAL shipping / streaming replication)`;

