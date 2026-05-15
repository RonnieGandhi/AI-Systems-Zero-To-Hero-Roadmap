export const title = "In-Memory SQL Database";
export const summary = "Design an in-memory relational database supporting CREATE TABLE, INSERT, SELECT (with WHERE, ORDER BY, LIMIT), DELETE, and basic transactions.";
export const category = "Infrastructure";
export const difficulty = 4;
export const keyFocus = "Query Parser, Row Storage";
export const content = `# In-Memory SQL Database

## Problem statement

Design an in-memory relational database supporting CREATE TABLE, INSERT, SELECT (with WHERE, ORDER BY, LIMIT), DELETE, and basic transactions.

## Core entities

- \`Table\` with schema (\`Map<String, ColumnType>\`) and row storage (\`List<Map<String, Object>>\`)
- \`QueryParser\` tokenizing SQL strings into \`Query\` AST nodes
- \`QueryExecutor\` evaluating \`Query\` against in-memory tables
- \`Predicate\` chain for WHERE clause (AND/OR of column comparisons)
- \`TransactionLog\` for rollback support

## Key design decisions

- Rows stored as \`List<Map<String,Object>>\` — schema validates types on insert
- WHERE evaluation: compile condition string to a tree of \`ColumnPredicate\` nodes composed with \`&&\`/\`||\`
- ORDER BY: sort row list by column value using \`Comparator.comparing\` with direction flag

## Critical interview points

- Type coercion: comparing int column with string literal — strict type enforcement vs implicit cast
- Full table scan: no indexes → O(n) WHERE evaluation; add \`HashMap\` index per column as optimization
- Concurrent reads: allow parallel reads with \`ReadWriteLock\`; writes are exclusive

## Interview checklist

1. Parse and execute \`CREATE TABLE\` building schema
2. Implement \`INSERT\` with schema validation
3. Implement \`SELECT\` with predicate filtering, sorting, and limit
4. Add simple transaction (BEGIN/COMMIT/ROLLBACK) with undo log
5. Discuss B-tree index structure for faster WHERE lookups`;
