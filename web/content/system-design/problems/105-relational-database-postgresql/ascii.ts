export const architectureAscii = `
                              ┌─────────────────────────┐
                              │    Client Connection    │
                              │     (JDBC/ODBC/libpq)   │
                              └────────────┬────────────┘
                                           │
                              ┌────────────▼────────────┐
                              │     Postmaster Process  │
                              │ (Connection Acceptor)   │
                              └────────────┬────────────┘
                                           │ Forks backend
                              ┌────────────▼────────────┐
                              │     Backend Process     │  ← 1 process per connection
                              └────────────┬────────────┘
                                           │
                   ┌───────────────────────┼────────────────────────┐
                   │                       │                        │
            ┌──────▼──────┐         ┌──────▼──────┐          ┌──────▼──────┐
            │   Parser    │         │  Optimizer  │          │  Executor   │
            │ (AST / Lex) │         │ (Cost-based)│          │ (Volcano)   │
            └─────────────┘         └─────────────┘          └──────┬──────┘
                                                                    │
                              ┌─────────────────────────────────────▼─────────────────────────────────────┐
                              │                        Storage Engine                                     │
                              │                                                                           │
                              │  ┌──────────────────────┐                  ┌───────────────────────────┐  │
                              │  │    Buffer Manager    │                  │  Transaction Manager      │  │
                              │  │  (Shared Memory Pool)│                  │  (Concurrency Control)    │  │
                              │  └──────────┬───────────┘                  └─────────────┬─────────────┘  │
                              │             │                                            │                │
                              │  ┌──────────▼───────────┐                  ┌─────────────▼─────────────┐  │
                              │  │  Access Methods      │                  │  Write-Ahead Log (WAL)    │  │
                              │  │ (B-Tree, Heap, GiST) │                  │  (Redo Logs & LSN)        │  │
                              │  └──────────┬───────────┘                  └─────────────┬─────────────┘  │
                              └─────────────┼────────────────────────────────────────────┼────────────────┘
                                            │ fsync / pwrite                             │ fsync (commit)
                              ┌─────────────▼─────────────┐                ┌─────────────▼─────────────┐
                              │   Data Files (Tables)     │                │       WAL Segments        │
                              │   (8KB Pages / Blocks)    │                │      (16MB Log Files)     │
                              └───────────────────────────┘                └───────────────────────────┘
`;

export const btreeAscii = `
                                       [ Root Page ]
                                     /       |       \\
                                   /         |         \\
                    [ 100 | 250 | 500 ] ...             ... [ 800 | 950 ]
                    /        |        \\                         |        \\
                  /          |          \\                       |          \\
   [ Leaf Page 1 ]   [ Leaf Page 2 ]   [ Leaf Page 3 ] ... [ Leaf Page N ]
   [10|45|88|99]     [100|150|240]     [250|255|400]       [950|990|999]
        │                 │                 │                     │
        └─────────────────┴─────────────────┴──────► (Double Linked List for Range Scans)
`;

export const mvccAscii = `
[ Heap Page Structure ]

Tuple 1:
┌──────────┬──────────┬──────┬─────────────┐
│ xmin:100 │ xmax:105 │ id:1 │ name:Alice  │  ← Created by TX 100. Deleted/Updated by TX 105.
├──────────┼──────────┼──────┼─────────────┤
│          │          │      │             │  (Dead Tuple, waiting for VACUUM)
└──────────┴──────────┴──────┴─────────────┘

Tuple 2: (Update of Tuple 1)
┌──────────┬──────────┬──────┬─────────────┐
│ xmin:105 │ xmax:0   │ id:1 │ name:A.Smith│  ← Created by TX 105. Currently active.
├──────────┼──────────┼──────┼─────────────┤
│          │          │      │             │  (Visible to all TXs >= 105)
└──────────┴──────────┴──────┴─────────────┘
`;
