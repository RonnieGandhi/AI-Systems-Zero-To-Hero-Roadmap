export const title = "SQL vs NoSQL";
export const summary = "| | |";
export const content = `# SQL vs NoSQL

| | |
|---|---|
| **Study time** | 20 min |
| **Interview weight** | Critical — "What database would you use?" is asked in every design problem |
| **Prerequisites** | Estimation (01), CAP Theorem (07) |
| **Taught in** | URL Shortener, KV Store, Chat, News Feed, Payment, Ecommerce, Ticketing, Uber, Search Engine, Typeahead, Dropbox, every data-heavy problem |

## Why Interviewers Ask This

"Use MongoDB" or "Use Postgres" without workload analysis is a red flag. Interviewers test whether you choose databases based on access patterns, not popularity. A strong candidate says: "For user profiles, Postgres because we need ACID transactions and relational queries. For the timeline, Cassandra because write throughput dominates and we access by user_id partition key. For search, Elasticsearch because we need inverted-index-based full-text retrieval."

## The Decision Framework

Ask these questions in order:

### 1. What is the primary access pattern?
- **Key-value lookup** (user_id → profile, session_token → session_data) → KV store or Redis
- **Range scan or sorted queries** (timestamps, leaderboards, ordered feeds) → SQL or Cassandra with clustering columns
- **Full-text search** (search bar, log search) → Elasticsearch / Solr
- **Graph traversal** (friends-of-friends, recommendations) → Graph DB (Neo4j) or adjacency list in SQL
- **Complex joins across multiple entities** → SQL (this is where NoSQL struggles)
- **Append-only event ingestion** (clickstream, logs, CDC) → Kafka + TSDB or columnar DB

### 2. Is strong consistency mandatory?
- **Financial transactions, inventory reservation, order state** → SQL (ACID)
- **Social media feeds, analytics dashboards, view counts** → NoSQL (eventual consistency acceptable)
- **User session data, cache** → In-memory (Redis) with TTL

### 3. How does the write volume look?
- **Low-to-moderate writes, complex reads** → SQL (index optimization, query planning)
- **Massive writes (millions/sec)** → NoSQL designed for horizontal write scaling (Cassandra, DynamoDB, MongoDB sharded)
- **Burst writes with simple access patterns** → NoSQL + async processing pipeline

### 4. Does the schema evolve rapidly?
- **Stable, well-understood domain** (orders, payments, user accounts) → SQL (rigid schema is a feature, not a bug)
- **Rapidly changing product features, dynamic attributes** → Document DB (MongoDB) or wide-column (Cassandra)

## Database Type Decision Matrix

| Database Type | Example | Best For | Weak For |
|---|---|---|---|
| **Relational (SQL)** | Postgres, MySQL | Multi-row transactions, complex joins, strict schema, reporting | Massive horizontal writes without sharding complexity |
| **Key-Value** | Redis, DynamoDB | Low-latency point lookups, caching, session stores | Complex queries, joins, aggregations |
| **Document** | MongoDB, Couchbase | Flexible schemas, nested objects, rapid iteration | Cross-document transactions (limited), joins |
| **Wide-Column** | Cassandra, HBase, Bigtable | High write throughput, time-series, partitioned data | Complex queries, ad-hoc aggregations, joins |
| **Columnar** | ClickHouse, Redshift, Snowflake | Analytical queries, aggregations over large datasets | Frequent row-level updates, transactional workloads |
| **Graph** | Neo4j, Neptune | Relationship-heavy queries, social graphs, recommendations | Simple key-value lookups (overkill), high write throughput |
| **Search** | Elasticsearch, Solr | Full-text search, fuzzy matching, log analytics | Primary data store (not ACID), write-heavy workloads |
| **Time-Series** | InfluxDB, TimescaleDB | Metrics, monitoring, IoT sensor data | Random-access OLTP workloads |
| **Blob/Object** | S3, GCS, Azure Blob | Immutable large objects, media, backups, archives | Frequent small writes, transactional workloads |

## When SQL Is the Right Choice

### SQL Excels At:
1. **Multi-row ACID transactions**: Payment → deduct balance → update ledger → send notification — all-or-nothing across multiple rows/tables
2. **Complex joins**: "Get orders from users who bought this product AND reviewed it AND are from same city" — single SQL query
3. **Schema enforcement**: Payment systems where data corruption can't be tolerated; the DB rejects invalid writes
4. **Ad-hoc queries**: Reporting dashboards where query shapes change daily
5. **Mature ecosystem**: ORMs, migration tools, monitoring, backup — 40+ years of tooling

### SQL Scaling Reality:
- **Vertical scaling works for most use cases**: A well-indexed Postgres on modern hardware handles 5K–10K QPS easily
- **Read scaling**: Read replicas (async replication) — infinite horizontal read scale
- **Write scaling**: Partitioning by customer/tenant; cross-partition transactions are the pain point
- **When SQL write scaling fails**: > 50K write QPS, multi-region active-active writes, append-heavy event streams

## When NoSQL Is the Right Choice

### Document DB (MongoDB) Excels At:
- Product catalogs with variable attributes per category
- User profiles with dynamic fields
- Content management with nested document structure

### Wide-Column (Cassandra) Excels At:
- Time-series data partitioned by sensor_id + time
- Message history partitioned by chat_thread_id
- Any workload where you only query by partition key + sort by clustering column

### Key-Value (Redis/DynamoDB) Excels At:
- Session stores, rate limiting counters, feature flags
- Shopping cart (short-lived, high-churn)
- Real-time leaderboards (sorted sets in Redis)

## The Hybrid Reality

Most production systems use multiple databases, each for its strength:

\`\`\`
├── Postgres: User profiles, orders, payments (ACID source of truth)
├── Redis: Session cache, rate limiting, feed cache, feature flags
├── Elasticsearch: Product search, full-text query
├── Cassandra: Message history, timeline storage, time-series events
├── S3: User uploads, media, backups
└── Kafka: Event queue, CDC pipeline, async integration boundary
\`\`\`

This is normal and expected at scale. The interview question is: "Which database models which data?"

## How to Answer This in an Interview

1. **Don't name a DB immediately.** First ask: "What are the primary access patterns? What volume of reads vs writes? Is strong consistency required?"
2. **Name the DB + justify**: "For the timeline, I'd use Cassandra with user_id as partition key and timestamp as clustering key. This gives us write scalability (append to partition) and efficient time-range reads."
3. **Mention indices/schema**: "We'd add a secondary index on tweet_id for direct lookups, or maintain a separate KV store mapping tweet_id → timeline location."
4. **Address operational concerns**: "Cassandra is operationally complex — we'd need to staff for it. If the team is small, perhaps sharded Postgres with Citus."
5. **Discuss the scaling path**: "At 10× load, we'd need to reshard if partition keys become hot. We'd monitor partition size and add partitioning layers."

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| "Use MongoDB because it scales" | No workload analysis; MongoDB has specific strengths and weaknesses | Describe the access pattern first, then map to DB |
| Assuming SQL can't scale | Postgres + Citus or Vitess handles millions of QPS | Say: "SQL can scale with partitioning, at the cost of cross-shard query complexity" |
| Defaulting to one DB for everything | Real systems use multiple stores | Describe a polyglot persistence model |
| Ignoring operational complexity | Running 4 database types requires 4× the ops knowledge | Mention: "We'd evaluate if the benefit justifies the ops cost" |
| Not mentioning indices | Database choice alone doesn't solve query performance | Always discuss partition key, clustering key, secondary indices |

## Where This Appears Across the 103 Problems

- **URL Shortener** (Problem 1): NoSQL (Cassandra/DynamoDB) for URL mappings; simple key-value access
- **KV Store** (Problem 10): Designing a NoSQL store from scratch — this concept IS about the internals
- **Chat** (Problem 7): Message storage — Cassandra for message history, Redis for online presence
- **News Feed** (Problem 6): Redis for precomputed timelines, Cassandra/SQL for persistent tweet storage
- **Payment** (Problem 16): SQL mandatory for ACID ledger, Redis for idempotency keys
- **Ecommerce** (Problem 23): SQL for orders + inventory, Elasticsearch for product search
- **Uber** (Problem 14): Cassandra for trip data partitioned by driver_id, Redis for real-time location
- **Typeahead** (Problem 12): Redis/Trie in memory, backed by a DB for persistence

## 5-Minute Revision Card

- Decision order: access pattern → consistency need → write volume → schema flexibility
- SQL = ACID, joins, strict schema, read replicas, vertical + sharded horizontal
- NoSQL = horizontal write scale, flexible schema, eventual consistency, access-pattern-optimized
- Reality = polyglot persistence (SQL for truth, Redis for speed, ES for search, Cassandra for scale)
- Always justify: "I chose [DB] because the workload is [access pattern] needing [consistency/throughput]"
- Always mention indices: partition key + clustering key strategy per table`;
