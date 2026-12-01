export const diagram1 = `
  MVCC: one logical row (item 42), three versions, none overwritten while a snapshot can still see it

  ┌──────────────────────┐     ┌──────────────────────┐     ┌──────────────────────┐
  │ v1   stock = 10      │     │ v2   stock = 9       │     │ v3   stock = 8       │
  │ created by tx 100    │     │ created by tx 120    │     │ created by tx 150    │
  │ ended by   tx 120    │     │ ended by   tx 150    │     │ ended by   (none)    │
  └──────────────────────┘     └──────────────────────┘     └──────────────────────┘
              ▲                            ▲                            ▲
              │                            │                            │
  Reader A: snapshot taken     Reader B: snapshot taken     Reader C: snapshot taken
  before tx 120 committed      after tx 120 committed,      after tx 150 committed
  reads 10                     before tx 150 committed      reads 8
                               reads 9

  Visible to a snapshot = created by a transaction that committed before the snapshot,
                          and not ended by a transaction that committed before the snapshot.
  A writer never removes a version an older snapshot can still see, so readers never wait for writers.
  Two writers on the same row still queue: the second waits for the first to commit or abort.
  Vacuum (PostgreSQL) or purge (InnoDB) frees v1 once no live snapshot is older than tx 120.`;

export const diagram2 = `
  Deadlock: two transactions lock the same two rows in opposite order

     T1: lock account A   ok
     T2: lock account B   ok
     T1: lock account B   waits for T2
     T2: lock account A   waits for T1     cycle, so the database aborts one victim and the caller retries

  Fixed: every transaction locks rows in the same order (lowest id first)

     T1: lock account A   ok
     T2: lock account A   waits for T1
     T1: lock account B   ok, then COMMIT and release both locks
     T2: lock account A   ok
     T2: lock account B   ok, then COMMIT

  Opposite order can form a cycle. Same order only ever forms a queue.`;
