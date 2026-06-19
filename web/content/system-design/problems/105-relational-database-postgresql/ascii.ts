export const architectureAscii = `
  ┌───────────────────┐
  │      Client       │
  └─────────┬─────────┘
            │ SQL Query
  ┌─────────▼─────────┐
  │  Query Parser &   │
  │     Analyzer      │
  └─────────┬─────────┘
            │ Parse Tree
  ┌─────────▼─────────┐
  │ Query Optimizer   │
  │ (Cost-based)      │
  └─────────┬─────────┘
            │ Query Plan
  ┌─────────▼─────────┐
  │ Execution Engine  │
  └─────────┬─────────┘
            │
  ┌─────────▼─────────┐         ┌─────────────────────┐
  │  Storage Engine   ├────────►│ Write-Ahead Log (WAL)│
  │  (Buffer Pool)    │         └─────────────────────┘
  └─────────┬─────────┘
            │ 
  ┌─────────▼─────────┐
  │       Disk        │
  │ (Heap & B-Trees)  │
  └───────────────────┘
`;

export const btreeAscii = `
               [ 50 ]
              /      \\
             /        \\
        [ 20 | 35 ]   [ 70 | 85 ]
        /    |    \\    /   |   \\
  [1..19] [20..34] [35..49] [50..69] [70..84] [85..99]
`;

export const mvccAscii = `
Row structure with MVCC metadata:
┌──────────┬──────────┬──────────┬─────────────┐
│ xmin     │ xmax     │ id       │ name        │
├──────────┼──────────┼──────────┼─────────────┤
│ 100      │ 105      │ 1        │ Alice       │  <-- Old version (deleted by TX 105)
├──────────┼──────────┼──────────┼─────────────┤
│ 105      │ 0        │ 1        │ Alice Smith │  <-- New version (created by TX 105)
└──────────┴──────────┴──────────┴─────────────┘
* Transactions < 105 see "Alice".
* Transactions >= 105 see "Alice Smith".
`;
