import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList } from "@/content/components";
import Link from "@/components/link";

export const title = "SQL vs NoSQL Databases";
export const summary = "Select storage from atomicity boundaries, query shapes, partition keys, and failure semantics. Relational and nonrelational systems can both scale; they make different work easy or expensive.";

const modelRows = [
  {
    Model: "Relational",
    "Natural unit": "Rows across constrained tables",
    "Strong path": "Multi-row transactions, joins, constraints, ad hoc predicates",
    "Watch for": "Cross-shard transactions, unbounded joins, lock contention",
  },
  {
    Model: "Key-value",
    "Natural unit": "One item addressed by a key",
    "Strong path": "Predictable get/put and horizontal key partitioning",
    "Watch for": "Secondary queries and multi-item invariants",
  },
  {
    Model: "Wide-column",
    "Natural unit": "Rows clustered inside a partition",
    "Strong path": "High-rate appends and bounded time-ordered queries",
    "Watch for": "Hot partitions, scans, and query-specific duplication",
  },
  {
    Model: "Document",
    "Natural unit": "A serialized aggregate",
    "Strong path": "Variable payloads fetched and updated together",
    "Watch for": "Large documents, cross-document invariants, unbounded arrays",
  },
  {
    Model: "Graph",
    "Natural unit": "Vertices and typed edges",
    "Strong path": "Relationship traversal with variable depth",
    "Watch for": "Supernodes and partitioning connected data",
  },
];

export const content: ConceptContent = {
  slug: "06-sql-vs-nosql",
  title,
  summary,
  order: 6,
  sections: [
    {
      type: "section-1",
      title: "1. Name the invariant before the engine",
      icon: "🧾",
      content: (
        <div className="stack-md">
          <p>&quot;SQL for consistency, NoSQL for scale&quot; is too coarse to make a design. PostgreSQL can partition and replicate; several NoSQL systems offer conditional writes and multi-item transactions. Distributed SQL systems provide relational semantics across nodes. The real question is which invariant must hold, over which records, under what concurrency and latency.</p>
          <FlowList
            items={[
              { title: "Write the atomic unit.", children: "Examples: one cart item, a trip plus its driver assignment, or two ledger entries plus two balances. State what must commit together." },
              { title: "List the hot queries.", children: "Include filters, ordering, page size, freshness, and write rate. A table is not designed from entity names alone." },
              { title: "Choose the ownership key.", children: "Keep the atomic unit and its dominant query colocated where possible. Explain what happens to the second and third access paths." },
              { title: "Assign authority.", children: "For each store, say whether it is the system of record, a derived projection, or disposable hot state." },
            ]}
          />
          <p>Only then compare products. A storage choice that cannot enforce a financial or reservation invariant in its failure mode is disqualified regardless of benchmark throughput.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Relational transactions protect cross-record rules",
      icon: "🏦",
      content: (
        <div className="stack-md">
          <p>The <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger</Link> needs a transfer&apos;s balanced entries, running balances, idempotency record, and outbox event to commit as one unit. PostgreSQL can enforce that close to the data with transactions, unique constraints, row locks, and checks.</p>
          <CodeBlock
            language="sql"
            code={`BEGIN;
-- $1 = lower account ID, $2 = higher account ID.
-- Always lock both accounts in this stable order to reduce deadlocks.
SELECT account_id, balance FROM account_balances
 WHERE account_id IN ($1, $2) ORDER BY account_id FOR UPDATE;

-- $3 = transaction ID, $4 = debit account, $5 = credit account.
INSERT INTO ledger_entries(transaction_id, account_id, amount, direction)
VALUES ($3, $4, 100, 'debit'), ($3, $5, 100, 'credit');

UPDATE account_balances SET balance = balance - 100
 WHERE account_id = $4 AND balance >= 100;
-- Require exactly one affected row; otherwise roll back.
UPDATE account_balances SET balance = balance + 100
 WHERE account_id = $5;
INSERT INTO outbox(transaction_id, topic) VALUES ($3, 'ledger-events');
COMMIT;`}
          />
          <p>The example is deliberately not complete posting code: idempotency, balance_after values, and additional constraint checks must share the same transaction too. The architectural point is that the database can reject partial or unbalanced work rather than relying on a best-effort sequence of service calls.</p>
          <p>ACID is not &quot;zero anomalies under every configuration.&quot; Isolation level determines which concurrent histories are legal; durability depends on commit and replication settings. <Link prefetch={false} href="/system-design/core-concepts/42-transaction-isolation-and-mvcc" className="content-internal-link">Transaction Isolation and MVCC</Link> and <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">WAL</Link> cover those boundaries.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Partitioned stores optimize known access paths",
      icon: "🗝️",
      content: (
        <div className="stack-md">
          <p>A key-value or wide-column design puts the query into the physical key. The partition key selects a storage location; a clustering or sort key orders entries within it. This makes bounded lookups predictable and makes arbitrary cross-partition queries expensive by construction.</p>
          <CodeBlock
            language="sql"
            code={`-- Cassandra-style author history: one bounded partition read
PRIMARY KEY ((author_id), created_at, post_id)

SELECT post_id FROM posts_by_author
WHERE author_id = ? AND created_at < ?
ORDER BY created_at DESC
LIMIT 20;`}
          />
          <p>The same post needed under a hashtag may require a second table keyed by hashtag. That duplication removes a read-time join but creates two writes and a consistency relationship. Choose which copy is authoritative and how a failed projection is rebuilt.</p>
          <p>A query without the partition key can scatter across the cluster or scan many rows. Secondary indexes are not a universal rescue: their implementation and selectivity matter, and low-selectivity lookups can still fan out widely. In DynamoDB, an alternate global secondary index is itself another partitioned projection with its own capacity and consistency behavior.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/03-key-value-store" className="content-internal-link">Key-Value Store</Link> deliberately excludes relational queries and multi-key transactions. That constraint is what lets its ring and quorum protocol stay simple.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. The storage engine changes the cost of writes",
      icon: "🌲",
      content: (
        <div className="stack-md">
          <p>Data model and storage engine are separate choices. B-tree based systems update sorted pages and offer efficient indexed point/range reads. Random updates can cause page splits and random I/O. LSM-tree based systems buffer mutations, append to a log, flush immutable sorted files, and compact them in the background.</p>
          <ContentTable headers={["Model", "Natural unit", "Strong path", "Watch for"]} rows={modelRows} />
          <p>LSM writes suit append-heavy telemetry and message history, but compaction consumes CPU and I/O and a read may consult multiple structures. A compaction backlog can turn good average write latency into bad tail reads. B-trees have read/write amplification of their own; engine labels alone do not provide throughput numbers.</p>
          <p>This is why a general relational row store is a poor default for the <Link prefetch={false} href="/system-design/problems/86-time-series-database" className="content-internal-link">Time-Series Database</Link> at very high ingestion. Specialized time partitioning, compression, and retention match the workload better. At lower volume, PostgreSQL or TimescaleDB can be the simpler and entirely correct choice, especially when joins to relational metadata matter.</p>
          <p>Benchmark with representative key distribution, record size, read/write ratio, and compaction or checkpoint behavior. A single-node synthetic write number is not a distributed-system guarantee.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Consistency belongs to a read and write path",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <p>&quot;NoSQL is eventually consistent&quot; and &quot;SQL is strongly consistent&quot; are unsafe generalizations. A relational read replica can be stale; a partitioned store can offer a conditional single-item write or a quorum read. Specify the exact operation.</p>
          <p>For N replicas, requiring W write acknowledgments and R read responses with <code>R + W &gt; N</code> makes the sets overlap in at least one replica. That improves visibility but does not alone guarantee linearizability in a leaderless system with concurrent writes, sloppy quorums, imperfect failure detection, or timestamp conflict resolution.</p>
          <p>Stronger conditional operations usually require coordination and become unavailable or slower in more failure scenarios. Last-write-wins can silently discard a valid concurrent update. Vector versions expose conflicts but push merge semantics into the application. Choose based on what a conflict means: merging a cart may be reasonable; resolving two debits by timestamp is not.</p>
          <p>Freshness also includes caches and derived search indexes. An authoritative strongly committed write followed by an asynchronous projection still yields a temporarily stale search result. See <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP and Consistency Models</Link> for the distinction between linearizability, read-your-writes, and eventual convergence.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Scale changes the transaction boundary",
      icon: "🔪",
      content: (
        <div className="stack-md">
          <p>Vertical scaling and read replicas preserve the relational model longest, but replicas do not increase primary write capacity. Once a primary exceeds write, storage, or recovery limits, choose a partition key around the invariant—not just around even row distribution.</p>
          <p>A ledger partitioned by account can post a single-account adjustment locally. A transfer between accounts on different shards cannot use the original local ACID transaction. The ledger design uses a saga with suspense accounts: each shard commits a self-balanced local posting, and money in transit remains visible until the destination completes. Reconciliation and retry become product-critical machinery.</p>
          <p>Distributed SQL and two-phase commit are alternatives when their latency, availability, and operational behavior fit. They coordinate atomic commitment; they do not eliminate network delay, contention, or participant failure. Compare them with <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">2PC and Saga</Link> rather than pretending partitioning is transparent.</p>
          <p>Hot keys remain after sharding. A merchant balance row or celebrity timeline partition can serialize far more work than the mean. Bucket writes only when their aggregate semantics and read cost are acceptable, and reserve compaction/rebalancing headroom for recovery.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Polyglot persistence needs one source of truth",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>The <Link prefetch={false} href="/system-design/problems/19-ride-hailing-uber" className="content-internal-link">Ride-Hailing</Link> design is a useful split: PostgreSQL owns trip state and driver assignment; Redis holds mutable location candidates and contention-reducing ephemeral state; a log carries events; durable historical trails can use a write-optimized store. Redis is not allowed to decide final ownership.</p>
          <p>Use a transactional outbox or CDC to connect authoritative changes to derived stores. Consumers deduplicate, indexes can be rebuilt, and the service never performs an unsafe &quot;commit database, then hopefully publish&quot; pair without a recovery mechanism. Search, cache, and analytics copies declare their staleness rather than pretending to share the primary transaction.</p>
          <p>Do not create a database for every noun. A second store is justified by a materially different access pattern or guarantee: object storage for media bytes, search indexes for token retrieval, Redis for hot ephemeral state, or wide-column storage for high-rate partitioned history. Each addition needs ownership, replay, retention, monitoring, and deletion behavior.</p>
          <p>The strongest answer is often ordinary: start with PostgreSQL and good indexes, add a cache when its working set justifies one, and introduce a specialized store only when the measured access path demands it. That is not avoiding the SQL/NoSQL decision; it is making it at the correct boundary.</p>
        </div>
      ),
    },
  ],
};
