import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "SQL vs NoSQL";
export const summary = "'Use MongoDB' or 'Use Postgres' without workload analysis is a red flag. designing at scale requires analyzing whether you choose databases based on access p...";

const tableData_0 = [
  {
    "database_type": "**Relational (SQL)**",
    "example": "Postgres, MySQL",
    "best_for": "Multi-row transactions, complex joins, strict schema, reporting",
    "weak_for": "Massive horizontal writes without sharding complexity"
  },
  {
    "database_type": "**Key-Value**",
    "example": "Redis, DynamoDB",
    "best_for": "Low-latency point lookups, caching, session stores",
    "weak_for": "Complex queries, joins, aggregations"
  },
  {
    "database_type": "**Document**",
    "example": "MongoDB, Couchbase",
    "best_for": "Flexible schemas, nested objects, rapid iteration",
    "weak_for": "Cross-document transactions (limited), joins"
  },
  {
    "database_type": "**Wide-Column**",
    "example": "Cassandra, HBase, Bigtable",
    "best_for": "High write throughput, time-series, partitioned data",
    "weak_for": "Complex queries, ad-hoc aggregations, joins"
  },
  {
    "database_type": "**Columnar**",
    "example": "ClickHouse, Redshift, Snowflake",
    "best_for": "Analytical queries, aggregations over large datasets",
    "weak_for": "Frequent row-level updates, transactional workloads"
  },
  {
    "database_type": "**Graph**",
    "example": "Neo4j, Neptune",
    "best_for": "Relationship-heavy queries, social graphs, recommendations",
    "weak_for": "Simple key-value lookups (overkill), high write throughput"
  },
  {
    "database_type": "**Search**",
    "example": "Elasticsearch, Solr",
    "best_for": "Full-text search, fuzzy matching, log analytics",
    "weak_for": "Primary data store (not ACID), write-heavy workloads"
  },
  {
    "database_type": "**Time-Series**",
    "example": "InfluxDB, TimescaleDB",
    "best_for": "Metrics, monitoring, IoT sensor data",
    "weak_for": "Random-access OLTP workloads"
  },
  {
    "database_type": "**Blob/Object**",
    "example": "S3, GCS, Azure Blob",
    "best_for": "Immutable large objects, media, backups, archives",
    "weak_for": "Frequent small writes, transactional workloads"
  }
];

const tableData_1 = [
  {
    "trap": "\"Use MongoDB because it scales\"",
    "why_it_kills_you": "No workload analysis; MongoDB has specific strengths and weaknesses",
    "how_to_avoid": "Describe the access pattern first, then map to DB"
  },
  {
    "trap": "Assuming SQL can't scale",
    "why_it_kills_you": "Postgres + Citus or Vitess handles millions of QPS",
    "how_to_avoid": "Say: \"SQL can scale with partitioning, at the cost of cross-shard query complexity\""
  },
  {
    "trap": "Defaulting to one DB for everything",
    "why_it_kills_you": "Real systems use multiple stores",
    "how_to_avoid": "Describe a polyglot persistence model"
  },
  {
    "trap": "Ignoring operational complexity",
    "why_it_kills_you": "Running 4 database types requires 4× the ops knowledge",
    "how_to_avoid": "Mention: \"We'd evaluate if the benefit justifies the ops cost\""
  },
  {
    "trap": "Not mentioning indices",
    "why_it_kills_you": "Database choice alone doesn't solve query performance",
    "how_to_avoid": "Always discuss partition key, clustering key, secondary indices"
  }
];

export const content: ConceptContent = {
  slug: "06-sql-vs-nosql",
  title,
  summary,
  order: 6,
  sections: [
    {
      type: "section-1",
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>"Use MongoDB" or "Use Postgres" without workload analysis is a red flag. designing at scale requires analyzing whether you choose databases based on access patterns, not popularity. A strong candidate says: "For user profiles, Postgres because we need ACID transactions and relational queries. For the timeline, Cassandra because write throughput dominates and we access by user_id partition key. For search, Elasticsearch because we need inverted-index-based full-text retrieval."</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>Ask these questions in order:</p>
          <h3>1. What is the primary access pattern?</h3>
          <ul>
  <li><strong>Key-value lookup</strong> (user_id {"\u2192"} profile, session_token {"\u2192"} session_data) {"\u2192"} KV store or Redis</li>
  <li><strong>Range scan or sorted queries</strong> (timestamps, leaderboards, ordered feeds) {"\u2192"} SQL or Cassandra with clustering columns</li>
  <li><strong>Full-text search</strong> (search bar, log search) {"\u2192"} Elasticsearch / Solr</li>
  <li><strong>Graph traversal</strong> (friends-of-friends, recommendations) {"\u2192"} Graph DB (Neo4j) or adjacency list in SQL</li>
  <li><strong>Complex joins across multiple entities</strong> {"\u2192"} SQL (this is where NoSQL struggles)</li>
  <li><strong>Append-only event ingestion</strong> (clickstream, logs, CDC) {"\u2192"} Kafka + TSDB or columnar DB</li>
</ul>
          <h3>2. Is strong consistency mandatory?</h3>
          <ul>
  <li><strong>Financial transactions, inventory reservation, order state</strong> {"\u2192"} SQL (ACID)</li>
  <li><strong>Social media feeds, analytics dashboards, view counts</strong> {"\u2192"} NoSQL (eventual consistency acceptable)</li>
  <li><strong>User session data, cache</strong> {"\u2192"} In-memory (Redis) with TTL</li>
</ul>
          <h3>3. How does the write volume look?</h3>
          <ul>
  <li><strong>Low-to-moderate writes, complex reads</strong> {"\u2192"} SQL (index optimization, query planning)</li>
  <li><strong>Massive writes (millions/sec)</strong> {"\u2192"} NoSQL designed for horizontal write scaling (Cassandra, DynamoDB, MongoDB sharded)</li>
  <li><strong>Burst writes with simple access patterns</strong> {"\u2192"} NoSQL + async processing pipeline</li>
</ul>
          <h3>4. Does the schema evolve rapidly?</h3>
          <ul>
  <li><strong>Stable, well-understood domain</strong> (orders, payments, user accounts) {"\u2192"} SQL (rigid schema is a feature, not a bug)</li>
  <li><strong>Rapidly changing product features, dynamic attributes</strong> {"\u2192"} Document DB (MongoDB) or wide-column (Cassandra)</li>
</ul>
          <h3>Database Type Decision Matrix</h3>
          <ContentTable headers={["Database Type","Example","Best For","Weak For"]} rows={tableData_0} />
          <h3>When SQL Is the Right Choice</h3>
          <h3>SQL Excels At:</h3>
          <ol>
  <li><strong>Multi-row ACID transactions</strong>: Payment {"\u2192"} deduct balance {"\u2192"} update ledger {"\u2192"} send notification — all-or-nothing across multiple rows/tables</li>
  <li><strong>Complex joins</strong>: "Get orders from users who bought this product AND reviewed it AND are from same city" — single SQL query</li>
  <li><strong>Schema enforcement</strong>: Payment systems where data corruption can't be tolerated; the DB rejects invalid writes</li>
  <li><strong>Ad-hoc queries</strong>: Reporting dashboards where query shapes change daily</li>
  <li><strong>Mature ecosystem</strong>: ORMs, migration tools, monitoring, backup — 40+ years of tooling</li>
</ol>
          <h3>SQL Scaling Reality:</h3>
          <ul>
  <li><strong>Vertical scaling works for most use cases</strong>: A well-indexed Postgres on modern hardware handles 5K–10K QPS easily</li>
  <li><strong>Read scaling</strong>: Read replicas (async replication) — infinite horizontal read scale</li>
  <li><strong>Write scaling</strong>: Partitioning by customer/tenant; cross-partition transactions are the pain point</li>
  <li><strong>When SQL write scaling fails</strong>: &gt; 50K write QPS, multi-region active-active writes, append-heavy event streams</li>
</ul>
          <h3>When NoSQL Is the Right Choice</h3>
          <h3>Document DB (MongoDB) Excels At:</h3>
          <ul>
  <li>Product catalogs with variable attributes per category</li>
  <li>User profiles with dynamic fields</li>
  <li>Content management with nested document structure</li>
</ul>
          <h3>Wide-Column (Cassandra) Excels At:</h3>
          <ul>
  <li>Time-series data partitioned by sensor_id + time</li>
  <li>Message history partitioned by chat_thread_id</li>
  <li>Any workload where you only query by partition key + sort by clustering column</li>
</ul>
          <h3>Key-Value (Redis/DynamoDB) Excels At:</h3>
          <ul>
  <li>Session stores, rate limiting counters, feature flags</li>
  <li>Shopping cart (short-lived, high-churn)</li>
  <li>Real-time leaderboards (sorted sets in Redis)</li>
</ul>
          <h3>The Hybrid Reality</h3>
          <p>Most production systems use multiple databases, each for its strength:</p>
          <AsciiDiagram diagram={diagram1} />
          <p>This is normal and expected at scale. The production question is: "Which database models which data?"</p>
          <h3>How to Answer This in production environments</h3>
          <ol>
  <li><strong>Don't name a DB immediately.</strong> First ask: "What are the primary access patterns? What volume of reads vs writes? Is strong consistency required?"</li>
  <li><strong>Name the DB + justify</strong>: "For the timeline, I'd use Cassandra with user_id as partition key and timestamp as clustering key. This gives us write scalability (append to partition) and efficient time-range reads."</li>
  <li><strong>Mention indices/schema</strong>: "We'd add a secondary index on tweet_id for direct lookups, or maintain a separate KV store mapping tweet_id {"\u2192"} timeline location."</li>
  <li><strong>Address operational concerns</strong>: "Cassandra is operationally complex — we'd need to staff for it. If the team is small, perhaps sharded Postgres with Citus."</li>
  <li><strong>Discuss the scaling path</strong>: "At 10× load, we'd need to reshard if partition keys become hot. We'd monitor partition size and add partitioning layers."</li>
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
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_1} />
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
  <li><strong>URL Shortener</strong> (Problem 1): NoSQL (Cassandra/DynamoDB) for URL mappings; simple key-value access</li>
  <li><strong>KV Store</strong> (Problem 10): Designing a NoSQL store from scratch — this concept IS about the internals</li>
  <li><strong>Chat</strong> (Problem 7): Message storage — Cassandra for message history, Redis for online presence</li>
  <li><strong>News Feed</strong> (Problem 6): Redis for precomputed timelines, Cassandra/SQL for persistent tweet storage</li>
  <li><strong>Payment</strong> (Problem 16): SQL mandatory for ACID ledger, Redis for idempotency keys</li>
  <li><strong>Ecommerce</strong> (Problem 23): SQL for orders + inventory, Elasticsearch for product search</li>
  <li><strong>Uber</strong> (Problem 14): Cassandra for trip data partitioned by driver_id, Redis for real-time location</li>
  <li><strong>Typeahead</strong> (Problem 12): Redis/Trie in memory, backed by a DB for persistence</li>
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
  <li>Decision order: access pattern {"\u2192"} consistency need {"\u2192"} write volume {"\u2192"} schema flexibility</li>
  <li>SQL = ACID, joins, strict schema, read replicas, vertical + sharded horizontal</li>
  <li>NoSQL = horizontal write scale, flexible schema, eventual consistency, access-pattern-optimized</li>
  <li>Reality = polyglot persistence (SQL for truth, Redis for speed, ES for search, Cassandra for scale)</li>
  <li>Always justify: "I chose [DB] because the workload is [access pattern] needing [consistency/throughput]"</li>
  <li>Always mention indices: partition key + clustering key strategy per table</li>
</ul>
        </div>
      ),
    },
  ],
};
