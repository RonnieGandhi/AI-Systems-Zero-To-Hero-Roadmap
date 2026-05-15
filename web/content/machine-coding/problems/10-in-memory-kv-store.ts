export const title = "In-Memory Key-Value Store";
export const summary = "Design an in-memory key-value store supporting GET, SET, DELETE, and ACID transactions with BEGIN, COMMIT, and ROLLBACK.";
export const category = "Infrastructure";
export const difficulty = 4;
export const keyFocus = "Transactions (Begin/Commit)";
export const content = `# In-Memory Key-Value Store

## Problem statement

Design an in-memory key-value store supporting GET, SET, DELETE, and ACID transactions with BEGIN, COMMIT, and ROLLBACK.

## Core entities

- \`KVStore\` with committed data map
- \`Transaction\` with a write-ahead undo log and dirty write buffer
- \`TransactionManager\` tracking active transactions per thread
- Commands as value objects for log replay

## Key design decisions

- Read-your-writes: reads within a transaction see the dirty buffer first, then committed store
- Undo log (not redo): on ROLLBACK reverse the undo entries in reverse order
- Thread isolation: each transaction holds its own dirty buffer — no cross-transaction visibility

## Critical interview points

- Nested transactions: BEGIN inside BEGIN — support savepoints or flat transaction model only?
- Concurrent commits: two transactions modifying the same key — detect conflict with version stamps
- Memory management: evict committed entries under memory pressure using LRU

## Interview checklist

1. Implement GET/SET/DELETE on committed store
2. Add transaction with dirty buffer and undo log
3. Implement COMMIT (flush dirty → committed) and ROLLBACK (apply undo)
4. Show read-your-writes behavior in test
5. Discuss MVCC for concurrent isolation`;
