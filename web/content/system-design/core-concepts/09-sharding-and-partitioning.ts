export const title = "Sharding and Partitioning";
export const summary = "| | |";
export const content = `# Sharding and Partitioning

| | |
|---|---|
| **Study time** | 25 min |
| **Interview weight** | Critical — "How do you shard this data?" is asked in 80%+ of design problems |
| **Prerequisites** | Consistent Hashing (05), SQL vs NoSQL (06), CAP Theorem (07) |
| **Taught in** | URL Shortener, KV Store, News Feed, Chat, Uber, Search Engine, CDN, Typeahead, Payment, Ecommerce, Twitter, Instagram, almost every system with data storage |

## Why Interviewers Ask This

When a dataset exceeds single-node capacity, you must partition. The shard key choice defines query performance, rebalancing cost, and hot partition risk for the lifetime of the system. Interviewers test three things: (1) Can you pick a good shard key? (2) Do you understand the query trade-offs? (3) Do you have a rebalancing strategy? A bad shard key haunts you forever — you can't "just change it later" without a massive migration.

## Key Concepts

**Partitioning** = dividing data into smaller, independently managed subsets.
**Sharding** = distributing those partitions across separate physical nodes (each node hosts one or more partitions).

You can partition without sharding (for query optimization on a single node). But at scale, you almost always do both.

## Partitioning Strategies

### 1. Range-Based Partitioning

\`\`\`
users_000000_099999 → Shard A
users_100000_199999 → Shard B
users_200000_299999 → Shard C
\`\`\`

| Pros | Cons |
|---|---|
| Efficient range scans: \`WHERE user_id BETWEEN 100000 AND 150000\` hits only Shard B | Hotspot risk: recent users cluster on the newest shard |
| Predictable: you know which shard based on key value | Uneven distribution if key distribution is not uniform |
| Easy to add new shards (append range) | Manual rebalancing needed to split hot ranges |

**Best for**: Time-series data when you frequently query by time range. Timestamp-based partitioning is naturally range-based.

### 2. Hash-Based Partitioning

\`\`\`
hash(user_id) % N → Shard assignment
\`\`\`

| Pros | Cons |
|---|---|
| Near-uniform distribution regardless of key distribution | Range queries require scatter-gather (query ALL shards) |
| Simple, predictable | Rebalancing on N change causes massive data movement → use consistent hashing instead |
| No natural hotspots from key values | No locality for related data |

**Best for**: Key-value workloads where you look up by key and never need range scans. URL mappings, user profiles, session data.

### 3. Directory/Table-Based Partitioning

A separate metadata store maps logical partitions to physical nodes:

\`\`\`
Lookup Table:
  partition_A → Node 1
  partition_B → Node 2
  partition_C → Node 3
\`\`\`

| Pros | Cons |
|---|---|
| Maximum flexibility — add/remove/move partitions independently | Extra hop to lookup table (cached but adds latency) |
| Heterogeneous hardware support — powerful nodes get more partitions | Lookup table is a dependency; if it fails, entire system fails |
| Dynamic rebalancing: just update the mapping | More operational complexity |

**Best for**: Large-scale systems where you need dynamic rebalancing and can afford a metadata layer. Used in HDFS NameNode, GFS Master, DynamoDB, Bigtable.

### 4. Geo-Partitioning

Data partitioned by geographic region:

\`\`\`
region=US-East → Shard US-1
region=EU-West → Shard EU-1
region=AP-South → Shard AP-1
\`\`\`

**Best for**: Regulatory compliance (data sovereignty) and latency optimization (data close to users).

## Shard Key Selection — The Critical Decision

### Good Shard Key Properties

1. **High cardinality**: Many unique values → fine-grained distribution
2. **Even distribution**: No single key gets disproportionately more traffic
3. **Query alignment**: Your most common queries should hit a single shard (not scatter-gather)
4. **Stability**: Once chosen, the data for a key doesn't change which shard it belongs to

### Shard Key Examples (Good and Bad)

| System | Bad Shard Key | Why Bad | Good Shard Key | Why Good |
|---|---|---|---|---|
| **Twitter Timeline** | \`user_id\` for tweets | Celebrity user → hot partition (500M followers all hitting one shard) | \`(user_id, timestamp_bucket)\` | Spreads celebrity across time buckets |
| **Chat** | \`message_id\` | Need to query by chat thread → every message read becomes scatter-gather | \`chat_thread_id\` | All messages in a thread on one shard |
| **Uber** | \`city\` | Mumbai has 10× rides of Pune → city-level imbalance | \`(geohash_prefix, timestamp)\` | Spatial + temporal even distribution |
| **Ecommerce** | \`product_category\` | Electronics has 100× volume of Garden | \`product_id\` (hashed) | Uniform hash distribution |
| **Analytics** | \`customer_id\` | Large enterprise customer has 1000× events of small customer | \`(customer_id, date)\` | Combines customer with temporal partition |

## The Hot Key / Hot Partition Problem

A hot key is a specific key that receives disproportionately high traffic, overwhelming its shard. Consistent hashing does NOT solve this.

### Solutions

1. **Key splitting**: Add a random suffix to the key for fan-out writes, merge on read
   - \`celebrity_tweet\` → \`celebrity_tweet_0\`, \`celebrity_tweet_1\`, ..., \`celebrity_tweet_9\`
   - Write to one random suffix; read from all 10 and merge

2. **Application-level caching**: Cache hot key values locally (on app server) or in a dedicated small Redis
3. **Rate limiting**: Limit writes to a specific key; queue and batch-process
4. **Adaptive splitting**: Monitor partition load; dynamically split hot partitions into sub-partitions

## Rebalancing: Adding/Removing Shards

### When to Rebalance
- Shard exceeds storage threshold (e.g., 500 GB)
- Shard exceeds throughput threshold (e.g., 5K write QPS)
- Adding new nodes to reduce load
- Planned maintenance (removing old hardware)

### Rebalancing Strategies

| Strategy | How | Impact | Best For |
|---|---|---|---|
| **Static (fixed N)** | Pre-allocate many partitions; move partitions across nodes on topology change | Only metadata changes; no data migration on node add/remove | Consistent hashing approach; used in Cassandra, Redis Cluster |
| **Dynamic splitting** | When partition grows too large, split into two | Affects only that partition | Range-based systems; used in HBase, Bigtable |
| **Consistent hashing** | Only adjacent data moves when nodes change | ~1/N of data moves | Distributed caches, KV stores with churn |
| **Double-write migration** | Write to old AND new shard during migration; switch reads after sync | Zero downtime but double write cost | Production zero-downtime migrations |

### Production Migration Pattern (Zero-Downtime)
1. **Dual write**: New writes go to both old and new shard
2. **Backfill**: Bulk-copy historical data from old to new shard
3. **Verify**: Checksum comparison; ensure both shards agree
4. **Switch reads**: Point reads to new shard
5. **Stop dual write**: Old shard is clean to remove

## Cross-Shard Operations

### Cross-Shard Queries (Scatter-Gather)
When your query doesn't include the shard key, you must query ALL shards and merge results:

\`\`\`
SELECT * FROM orders WHERE status = 'PENDING' ORDER BY created_at DESC LIMIT 100
\`\`\`
→ Query N shards for top 100 each → merge 100×N results → return top 100

**Cost**: Linear in shard count. Can be optimized with async parallel queries and early result termination.

### Cross-Shard Transactions
ACID transactions across shards are expensive. Options:
1. **Avoid**: Design data model so transactions stay within one shard (co-locate related data)
2. **2PC**: Atomicity across shards, but blocking and low availability
3. **Saga**: Compensating transactions, eventual consistency, higher availability

### Cross-Shard Joins
NoSQL stores don't support joins natively. Options:
1. **Denormalize**: Store joined data redundantly (update complexity increases)
2. **Application join**: Fetch from multiple shards, join in application code
3. **CQRS read model**: Maintain a separate denormalized read view

## How to Answer "How Would You Shard This?" in an Interview

1. **Ask about access patterns**: "What queries are most common? Do you need range scans? Is ordering important?"
2. **Propose a shard key**: "I'd use \`user_id\` as the shard key. This means all data for a user — tweets, likes, profile — lives on one shard."
3. **Justify**: "This gives us single-shard reads for user profiles, timelines, and follower lists. The trade-off is that queries across users (trending topics, global search) need scatter-gather."
4. **Address hot keys**: "For celebrity users, I'd use key splitting: their tweets go to multiple sub-partitions with a random suffix. Reads merge from all sub-partitions."
5. **Plan for rebalancing**: "We'd use consistent hashing with virtual nodes so that adding shards moves only ~10% of data. Migration is rate-limited to avoid network saturation."

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| Low-cardinality shard key | "Shard by country" → 200 shards, huge imbalance (US vs Fiji) | Always check cardinality and distribution |
| Scatter-gather for primary query | Every page load queries all shards → latency nightmare | Primary access pattern must hit exactly one shard |
| No hot key plan | Celebrity user, trending topic, viral post → destroys one shard | Describe key splitting or caching for hot keys |
| Forgetting rebalancing | "We'll add shards" but no migration plan | Describe zero-downtime migration (dual write + bulk backfill + cutover) |
| Cross-shard joins without denormalization | Application-side joins at scale are slow | Denormalize or use CQRS read stores |
| One shard key for all queries | Different queries need different shard keys | Consider secondary indexes or materialized views |

## Where This Appears Across the 103 Problems

- **URL Shortener** (Problem 1): Hash-based sharding on short_code
- **Key-Value Store** (Problem 10): Consistent hashing for partition assignment
- **News Feed** (Problem 6): User-based sharding; celebrity key splitting
- **Chat** (Problem 7): Thread-based sharding; all messages in a thread on same shard
- **Uber** (Problem 14): Geo-spatial sharding with S2/H3 cell-based partitioning
- **Search Engine** (Problem 11): Document-based sharding; scatter-gather for queries
- **Typeahead** (Problem 12): Prefix-based sharding (a-z0 to a-z9)
- **Payment** (Problem 16): Customer-based sharding for transaction isolation
- **Twitter** (Problem 1 Batch 2): User + timeline-bucket composite shard key
- **Time-Series DB** (Problem 16 Batch 2): Time-range partitioning with retention

## 5-Minute Revision Card

- Partitioning strategies: range (range scans, hotspots), hash (uniform, no range), directory (flexible, metadata overhead), geo (compliance, latency)
- Shard key MUST: high cardinality, even distribution, single-shard primary query alignment
- Hot key fix: key splitting (random suffix), application caching, rate limiting, adaptive splitting
- Rebalancing: dual-write → backfill → verify → switch reads → cleanup
- Cross-shard queries: scatter-gather (costly), denormalize (duplication), CQRS read views (complex)
- Always mention: "I'd choose [shard key] because [access pattern] hits a single shard"`;
