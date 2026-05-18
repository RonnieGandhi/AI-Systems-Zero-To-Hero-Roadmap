import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3, diagram4 } from "./ascii";

export const title = "Sharding and Partitioning";
export const summary = "When a dataset exceeds single-node capacity, you must partition. The shard key choice defines query performance, rebalancing cost, and hot partition risk for...";

const tableData_0 = [
  {
    "pros": "Efficient range scans: \\`WHERE user_id BETWEEN 100000 AND 150000\\` hits only Shard B",
    "cons": "Hotspot risk: recent users cluster on the newest shard"
  },
  {
    "pros": "Predictable: you know which shard based on key value",
    "cons": "Uneven distribution if key distribution is not uniform"
  },
  {
    "pros": "Easy to add new shards (append range)",
    "cons": "Manual rebalancing needed to split hot ranges"
  }
];

const tableData_1 = [
  {
    "pros": "Near-uniform distribution regardless of key distribution",
    "cons": "Range queries require scatter-gather (query ALL shards)"
  },
  {
    "pros": "Simple, predictable",
    "cons": "Rebalancing on N change causes massive data movement → use consistent hashing instead"
  },
  {
    "pros": "No natural hotspots from key values",
    "cons": "No locality for related data"
  }
];

const tableData_2 = [
  {
    "pros": "Maximum flexibility — add/remove/move partitions independently",
    "cons": "Extra hop to lookup table (cached but adds latency)"
  },
  {
    "pros": "Heterogeneous hardware support — powerful nodes get more partitions",
    "cons": "Lookup table is a dependency; if it fails, entire system fails"
  },
  {
    "pros": "Dynamic rebalancing: just update the mapping",
    "cons": "More operational complexity"
  }
];

const tableData_3 = [
  {
    "system": "**Twitter Timeline**",
    "bad_shard_key": "\\`user_id\\` for tweets",
    "why_bad": "Celebrity user → hot partition (500M followers all hitting one shard)",
    "good_shard_key": "\\`(user_id, timestamp_bucket)\\`",
    "why_good": "Spreads celebrity across time buckets"
  },
  {
    "system": "**Chat**",
    "bad_shard_key": "\\`message_id\\`",
    "why_bad": "Need to query by chat thread → every message read becomes scatter-gather",
    "good_shard_key": "\\`chat_thread_id\\`",
    "why_good": "All messages in a thread on one shard"
  },
  {
    "system": "**Uber**",
    "bad_shard_key": "\\`city\\`",
    "why_bad": "Mumbai has 10× rides of Pune → city-level imbalance",
    "good_shard_key": "\\`(geohash_prefix, timestamp)\\`",
    "why_good": "Spatial + temporal even distribution"
  },
  {
    "system": "**Ecommerce**",
    "bad_shard_key": "\\`product_category\\`",
    "why_bad": "Electronics has 100× volume of Garden",
    "good_shard_key": "\\`product_id\\` (hashed)",
    "why_good": "Uniform hash distribution"
  },
  {
    "system": "**Analytics**",
    "bad_shard_key": "\\`customer_id\\`",
    "why_bad": "Large enterprise customer has 1000× events of small customer",
    "good_shard_key": "\\`(customer_id, date)\\`",
    "why_good": "Combines customer with temporal partition"
  }
];

const tableData_4 = [
  {
    "strategy": "**Static (fixed N)**",
    "how": "Pre-allocate many partitions; move partitions across nodes on topology change",
    "impact": "Only metadata changes; no data migration on node add/remove",
    "best_for": "Consistent hashing approach; used in Cassandra, Redis Cluster"
  },
  {
    "strategy": "**Dynamic splitting**",
    "how": "When partition grows too large, split into two",
    "impact": "Affects only that partition",
    "best_for": "Range-based systems; used in HBase, Bigtable"
  },
  {
    "strategy": "**Consistent hashing**",
    "how": "Only adjacent data moves when nodes change",
    "impact": "~1/N of data moves",
    "best_for": "Distributed caches, KV stores with churn"
  },
  {
    "strategy": "**Double-write migration**",
    "how": "Write to old AND new shard during migration; switch reads after sync",
    "impact": "Zero downtime but double write cost",
    "best_for": "Production zero-downtime migrations"
  }
];

const tableData_5 = [
  {
    "trap": "Low-cardinality shard key",
    "why_it_kills_you": "\"Shard by country\" → 200 shards, huge imbalance (US vs Fiji)",
    "how_to_avoid": "Always check cardinality and distribution"
  },
  {
    "trap": "Scatter-gather for primary query",
    "why_it_kills_you": "Every page load queries all shards → latency nightmare",
    "how_to_avoid": "Primary access pattern must hit exactly one shard"
  },
  {
    "trap": "No hot key plan",
    "why_it_kills_you": "Celebrity user, trending topic, viral post → destroys one shard",
    "how_to_avoid": "Describe key splitting or caching for hot keys"
  },
  {
    "trap": "Forgetting rebalancing",
    "why_it_kills_you": "\"We'll add shards\" but no migration plan",
    "how_to_avoid": "Describe zero-downtime migration (dual write + bulk backfill + cutover)"
  },
  {
    "trap": "Cross-shard joins without denormalization",
    "why_it_kills_you": "Application-side joins at scale are slow",
    "how_to_avoid": "Denormalize or use CQRS read stores"
  },
  {
    "trap": "One shard key for all queries",
    "why_it_kills_you": "Different queries need different shard keys",
    "how_to_avoid": "Consider secondary indexes or materialized views"
  }
];

export const content: ConceptContent = {
  slug: "09-sharding-and-partitioning",
  title,
  summary,
  order: 9,
  sections: [
    {
      type: "section-1",
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>When a dataset exceeds single-node capacity, you must partition. The shard key choice defines query performance, rebalancing cost, and hot partition risk for the lifetime of the system. designing at scale requires analyzing three things: (1) Can you pick a good shard key? (2) Do you understand the query trade-offs? (3) Do you have a rebalancing strategy? A bad shard key haunts you forever — you can't "just change it later" without a massive migration.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p><strong>Partitioning</strong> = dividing data into smaller, independently managed subsets.</p>
          <p><strong>Sharding</strong> = distributing those partitions across separate physical nodes (each node hosts one or more partitions).</p>
          <p>You can partition without sharding (for query optimization on a single node). But at scale, you almost always do both.</p>
          <h3>Partitioning Strategies</h3>
          <h3>1. Range-Based Partitioning</h3>
          <AsciiDiagram diagram={diagram1} />
          <ContentTable headers={["Pros","Cons"]} rows={tableData_0} />
          <p><strong>Best for</strong>: Time-series data when you frequently query by time range. Timestamp-based partitioning is naturally range-based.</p>
          <h3>2. Hash-Based Partitioning</h3>
          <AsciiDiagram diagram={diagram2} />
          <ContentTable headers={["Pros","Cons"]} rows={tableData_1} />
          <p><strong>Best for</strong>: Key-value workloads where you look up by key and never need range scans. URL mappings, user profiles, session data.</p>
          <h3>3. Directory/Table-Based Partitioning</h3>
          <p>A separate metadata store maps logical partitions to physical nodes:</p>
          <AsciiDiagram diagram={diagram3} />
          <ContentTable headers={["Pros","Cons"]} rows={tableData_2} />
          <p><strong>Best for</strong>: Large-scale systems where you need dynamic rebalancing and can afford a metadata layer. Used in HDFS NameNode, GFS Master, DynamoDB, Bigtable.</p>
          <h3>4. Geo-Partitioning</h3>
          <p>Data partitioned by geographic region:</p>
          <AsciiDiagram diagram={diagram4} />
          <p><strong>Best for</strong>: Regulatory compliance (data sovereignty) and latency optimization (data close to users).</p>
          <h3>Shard Key Selection — The Critical Decision</h3>
          <h3>Good Shard Key Properties</h3>
          <ol>
  <li><strong>High cardinality</strong>: Many unique values {"\u2192"} fine-grained distribution</li>
  <li><strong>Even distribution</strong>: No single key gets disproportionately more traffic</li>
  <li><strong>Query alignment</strong>: Your most common queries should hit a single shard (not scatter-gather)</li>
  <li><strong>Stability</strong>: Once chosen, the data for a key doesn't change which shard it belongs to</li>
</ol>
          <h3>Shard Key Examples (Good and Bad)</h3>
          <ContentTable headers={["System","Bad Shard Key","Why Bad","Good Shard Key","Why Good"]} rows={tableData_3} />
          <h3>The Hot Key / Hot Partition Problem</h3>
          <p>A hot key is a specific key that receives disproportionately high traffic, overwhelming its shard. Consistent hashing does NOT solve this.</p>
          <h3>Solutions</h3>
          <ol>
  <li><strong>Key splitting</strong>: Add a random suffix to the key for fan-out writes, merge on read</li>
</ol>
          <ul>
  <li>\<code>celebrity_tweet\</code> {"\u2192"} \<code>celebrity_tweet_0\</code>, \<code>celebrity_tweet_1\</code>, ..., \<code>celebrity_tweet_9\</code></li>
  <li>Write to one random suffix; read from all 10 and merge</li>
</ul>
          <ol>
  <li><strong>Application-level caching</strong>: Cache hot key values locally (on app server) or in a dedicated small Redis</li>
  <li><strong>Rate limiting</strong>: Limit writes to a specific key; queue and batch-process</li>
  <li><strong>Adaptive splitting</strong>: Monitor partition load; dynamically split hot partitions into sub-partitions</li>
</ol>
          <h3>Rebalancing: Adding/Removing Shards</h3>
          <h3>When to Rebalance</h3>
          <ul>
  <li>Shard exceeds storage threshold (e.g., 500 GB)</li>
  <li>Shard exceeds throughput threshold (e.g., 5K write QPS)</li>
  <li>Adding new nodes to reduce load</li>
  <li>Planned maintenance (removing old hardware)</li>
</ul>
          <h3>Rebalancing Strategies</h3>
          <ContentTable headers={["Strategy","How","Impact","Best For"]} rows={tableData_4} />
          <h3>Production Migration Pattern (Zero-Downtime)</h3>
          <ol>
  <li><strong>Dual write</strong>: New writes go to both old and new shard</li>
  <li><strong>Backfill</strong>: Bulk-copy historical data from old to new shard</li>
  <li><strong>Verify</strong>: Checksum comparison; ensure both shards agree</li>
  <li><strong>Switch reads</strong>: Point reads to new shard</li>
  <li><strong>Stop dual write</strong>: Old shard is clean to remove</li>
</ol>
          <h3>Cross-Shard Operations</h3>
          <h3>Cross-Shard Queries (Scatter-Gather)</h3>
          <p>When your query doesn't include the shard key, you must query ALL shards and merge results:</p>
          <CodeBlock language="text" code={"SELECT * FROM orders WHERE status = 'PENDING' ORDER BY created_at DESC LIMIT 100"} />
          <p>{"\u2192"} Query N shards for top 100 each {"\u2192"} merge 100×N results {"\u2192"} return top 100</p>
          <p><strong>Cost</strong>: Linear in shard count. Can be optimized with async parallel queries and early result termination.</p>
          <h3>Cross-Shard Transactions</h3>
          <p>ACID transactions across shards are expensive. Options:</p>
          <ol>
  <li><strong>Avoid</strong>: Design data model so transactions stay within one shard (co-locate related data)</li>
  <li><strong>2PC</strong>: Atomicity across shards, but blocking and low availability</li>
  <li><strong>Saga</strong>: Compensating transactions, eventual consistency, higher availability</li>
</ol>
          <h3>Cross-Shard Joins</h3>
          <p>NoSQL stores don't support joins natively. Options:</p>
          <ol>
  <li><strong>Denormalize</strong>: Store joined data redundantly (update complexity increases)</li>
  <li><strong>Application join</strong>: Fetch from multiple shards, join in application code</li>
  <li><strong>CQRS read model</strong>: Maintain a separate denormalized read view</li>
</ol>
          <h3>How to Answer "How Would You Shard This?" in production environments</h3>
          <ol>
  <li><strong>Ask about access patterns</strong>: "What queries are most common? Do you need range scans? Is ordering important?"</li>
  <li><strong>Propose a shard key</strong>: "I'd use \<code>user_id\</code> as the shard key. This means all data for a user — tweets, likes, profile — lives on one shard."</li>
  <li><strong>Justify</strong>: "This gives us single-shard reads for user profiles, timelines, and follower lists. The trade-off is that queries across users (trending topics, global search) need scatter-gather."</li>
  <li><strong>Address hot keys</strong>: "For celebrity users, I'd use key splitting: their tweets go to multiple sub-partitions with a random suffix. Reads merge from all sub-partitions."</li>
  <li><strong>Plan for rebalancing</strong>: "We'd use consistent hashing with virtual nodes so that adding shards moves only ~10% of data. Migration is rate-limited to avoid network saturation."</li>
</ol>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_5} />
        </div>
      ),
    },
    {
      type: "section-4",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <ul>
  <li><strong>URL Shortener</strong> (Problem 1): Hash-based sharding on short_code</li>
  <li><strong>Key-Value Store</strong> (Problem 10): Consistent hashing for partition assignment</li>
  <li><strong>News Feed</strong> (Problem 6): User-based sharding; celebrity key splitting</li>
  <li><strong>Chat</strong> (Problem 7): Thread-based sharding; all messages in a thread on same shard</li>
  <li><strong>Uber</strong> (Problem 14): Geo-spatial sharding with S2/H3 cell-based partitioning</li>
  <li><strong>Search Engine</strong> (Problem 11): Document-based sharding; scatter-gather for queries</li>
  <li><strong>Typeahead</strong> (Problem 12): Prefix-based sharding (a-z0 to a-z9)</li>
  <li><strong>Payment</strong> (Problem 16): Customer-based sharding for transaction isolation</li>
  <li><strong>Twitter</strong> (Problem 1 Batch 2): User + timeline-bucket composite shard key</li>
  <li><strong>Time-Series DB</strong> (Problem 16 Batch 2): Time-range partitioning with retention</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Takeaways & Core Concepts Summary",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <ul>
  <li>Partitioning strategies: range (range scans, hotspots), hash (uniform, no range), directory (flexible, metadata overhead), geo (compliance, latency)</li>
  <li>Shard key MUST: high cardinality, even distribution, single-shard primary query alignment</li>
  <li>Hot key fix: key splitting (random suffix), application caching, rate limiting, adaptive splitting</li>
  <li>Rebalancing: dual-write {"\u2192"} backfill {"\u2192"} verify {"\u2192"} switch reads {"\u2192"} cleanup</li>
  <li>Cross-shard queries: scatter-gather (costly), denormalize (duplication), CQRS read views (complex)</li>
  <li>Always mention: "I'd choose [shard key] because [access pattern] hits a single shard"</li>
</ul>
        </div>
      ),
    },
  ],
};
