export const title = "Indexing and Query Optimization";
export const summary = "| | |";
export const content = `# Indexing and Query Optimization

| | |
|---|---|
| **Study time** | 20 min |
| **Interview weight** | Medium-High — "What indexes do you need?" comes up whenever data models are discussed |
| **Prerequisites** | SQL vs NoSQL (06), Sharding & Partitioning (09) |
| **Taught in** | Search Engine, Typeahead, Chat, Ecommerce, News Feed, URL Shortener, Payment, Analytics, Ticketing |

## Why Interviewers Ask This

Most production outages are not compute failures — they're slow queries. A candidate who designs the data model but doesn't discuss indexes hasn't actually designed a working system. Interviewers look for: (1) Can you identify which queries need indexes? (2) Do you understand composite index ordering? (3) Are you aware of the trade-off between read speed and write speed?

## Indexing Fundamentals

### What an Index Does
An index is a secondary data structure that provides an alternative access path to data. Without an index, the DB scans every row (full table scan). With an index, it traverses a B-tree (O(log n)) or hash table (O(1)) to find matching rows.

### Index Types

| Index Type | Lookup | Range | Use Case |
|---|---|---|---|
| **B-Tree / B+Tree** | O(log n) | Excellent | General purpose — most SQL default indexes |
| **Hash** | O(1) | None | Point lookups by exact key (Redis, some SQL) |
| **Composite** | O(log n) per prefix | Per prefix columns | Multi-column queries: \`WHERE a=X AND b=Y ORDER BY c\` |
| **Covering** | Same as underlying | Same | Index contains all needed columns → no table lookup |
| **Full-Text** | Token-based | N/A | Text search (Elasticsearch, PostgreSQL GIN/GiST) |
| **Geospatial** | R-tree, Geohash | Proximity | Location queries (PostGIS, MongoDB 2dsphere) |
| **Bitmap** | Bitwise operations | Limited | Low-cardinality columns (status, category, flag) |
| **Inverted** | Term → Document mapping | N/A | Search engines (Elasticsearch, Lucene) |

### The B+Tree Index (Most Common)

\`\`\`
             [30 | 70]
            /    |    \
    [10|20]  [40|50|60]  [80|90]
    /  |  \   / / | \ \   /  |  \
   [1]..[20] [31]..[60]   [71]..[100]

Leaf nodes are linked for efficient range scans.
\`\`\`

- Internal nodes: keys for navigation
- Leaf nodes: actual row pointers (or data in clustered indexes)
- Linked leaf nodes enable efficient ORDER BY and range scans

## Composite Indexes — The Most Interview-Relevant

A composite index on \`(A, B, C)\` supports these queries efficiently:
- \`WHERE A = ?\` — uses A
- \`WHERE A = ? AND B = ?\` — uses A + B
- \`WHERE A = ? AND B = ? AND C = ?\` — uses all three
- \`WHERE A = ? ORDER BY B\` — uses A for filter, B for sort
- \`WHERE A = ? AND C = ?\` — uses A only; C is skipped (B is missing)

It does NOT efficiently support:
- \`WHERE B = ?\` — index on (A, B) is useless without A (leftmost prefix rule)
- \`WHERE C = ?\` — useless
- \`WHERE B = ? AND C = ?\` — useless

### Index Column Ordering Rule
1. **Equality columns first** (WHERE col = ?)
2. **Range/Order columns next** (WHERE col > ? or ORDER BY col)
3. **Selective columns before less-selective** (unique values before binary flags)

Example: Query: \`WHERE status = 'ACTIVE' AND user_id = 123 AND created_at > '2024-01-01' ORDER BY created_at DESC\`

Best index: \`(user_id, status, created_at)\`
- \`user_id\` is most selective (many unique values)
- \`status\` is an equality filter (low cardinality but useful after user_id)
- \`created_at\` supports both the range filter and the ORDER BY

## Index Trade-offs

| Action | Impact |
|---|---|
| Add index | +Read speed, -Write speed (every INSERT/UPDATE/DELETE must update index), +Storage |
| Remove index | -Read speed, +Write speed, -Storage |
| Wider index (more columns) | More queries covered, larger index size, slower writes |
| Narrower index | Faster writes, less coverage, more table lookups |
| Covering index | Reads never touch main table (fastest), but widest index (largest storage) |

**Rule of thumb**: Index only what queries need. Monitor slow query logs. Add incrementally.

## Database-Specific Indexing Notes

### MySQL/PostgreSQL
- Primary key is always a clustered index (data physically ordered by PK)
- Secondary indexes store PK as row pointer
- EXPLAIN ANALYZE to verify index usage
- Partial indexes: \`CREATE INDEX ... WHERE status = 'ACTIVE'\` (index only active rows)

### MongoDB
- Default _id index is B-tree on \`_id\`
- Compound indexes follow same leftmost-prefix rule
- Multikey indexes for array fields
- Text indexes for full-text search
- TTL indexes auto-delete documents after expiry

### Elasticsearch
- Inverted index: term → list of document IDs + positions
- Analyzers tokenize text before indexing
- Doc values: columnar storage for sorting/aggregations (separate from inverted index)
- Segment merging: immutable mini-indexes merged in background

### Cassandra
- Primary key = (partition_key, clustering_columns)
- Partition key determines which node stores the data
- Clustering columns determine on-disk sort order within a partition
- No secondary indexes by default (they require scatter-gather); use materialized views or manually maintained lookup tables

## Query Optimization Patterns

### 1. Pagination at Scale

**Bad** (OFFSET-based):
\`\`\`sql
SELECT * FROM posts ORDER BY created_at DESC LIMIT 20 OFFSET 100000;
\`\`\`
→ Must scan and discard 100,020 rows. Gets slower as offset grows.

**Good** (Keyset/Cursor-based):
\`\`\`sql
SELECT * FROM posts WHERE created_at < '2024-01-15' ORDER BY created_at DESC LIMIT 20;
\`\`\`
→ Uses index on created_at; always fetches exactly 20 rows.

### 2. N+1 Query Problem
\`\`\`python
# Bad: 1 + 1000 queries
users = db.query("SELECT * FROM users")
for user in users:
    user.posts = db.query("SELECT * FROM posts WHERE user_id = ?", user.id)

# Good: 2 queries
user_ids = [u.id for u in users]
posts = db.query("SELECT * FROM posts WHERE user_id IN (?)", user_ids)
\`\`\`

### 3. Avoiding Full Table Scans
- Use \`WHERE\` on indexed columns
- Don't wrap indexed columns in functions: \`WHERE YEAR(created_at) = 2024\` → cannot use index
- Use \`WHERE created_at >= '2024-01-01' AND created_at < '2025-01-01'\` → uses index
- Avoid \`SELECT *\` when you only need a few columns (enable covering indexes)

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| No indexes mentioned | Data model without access optimization is incomplete | For each entity, describe at least one index: "We'd index user_id for timeline queries" |
| Wrong composite column order | Index exists but the optimizer can't use it | Follow: equality first → range → sort |
| OFFSET pagination | Doesn't scale past page ~10 | Use cursor-based pagination (WHERE id > last_seen_id) |
| Ignoring write penalty | Every index slows writes; too many = write bottleneck | "We'd index user_id, created_at; no more until we measure" |
| No query analysis | Guessing which queries are slow instead of measuring | Mention query profiling (EXPLAIN, slow query log) |
| Function on indexed column | \`WHERE LOWER(email) = 'x'\` defeats index | Index computed column or use functional index |

## Where This Appears Across the 103 Problems

- **Search Engine** (Problem 11): Inverted index construction and querying — the entire problem
- **Typeahead** (Problem 12): Trie-based prefix index; precomputed top-K
- **Chat** (Problem 7): Index on (chat_thread_id, timestamp) for message history
- **Ecommerce** (Problem 23): Composite indexes for faceted product search
- **Payment** (Problem 16): Index on (user_id, timestamp) for transaction history; idempotency_key index
- **News Feed** (Problem 6): Index on (user_id, timestamp) for timeline reconstruction
- **Uber** (Problem 14): Geospatial index (S2 cells) for driver proximity
- **Ticketing** (Problem 24): Index on (event_id, seat_id) for seat selection
- **Analytics** (Problem 9 Batch 2): Columnar indexes for aggregation queries

## 5-Minute Revision Card

- Index types: B-Tree (general, range), Hash (point lookup), Composite (multi-column), Covering (no table lookup), Inverted (text search)
- Composite column order: equality first → range → sort; most selective first
- Leftmost prefix rule: index on (A, B, C) only works if query filters on A (or A+B, or A+B+C)
- OFFSET pagination doesn't scale → use cursor-based (WHERE id > last_seen_id)
- N+1 queries → batch with IN clause
- Function on column defeats index → rewrite query to avoid function wrapping
- Write penalty: every index slows INSERT/UPDATE/DELETE`;
