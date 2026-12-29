import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Indexing and Query Optimization";
export const summary = "Design an access path that reads approximately the rows it returns, in the required order. Verify the optimizer plan and account for write amplification, heap fetches, stale statistics, and pagination before adding infrastructure.";

const structureRows = [
  {
    Structure: "B+Tree",
    "Best access": "Equality, ordered ranges, prefix search, sorted pagination",
    Cost: "O(log N) descent plus matching entries. random page maintenance on writes",
    "HLD example": "Chat history, orders by customer, unique idempotency key",
  },
  {
    Structure: "Hash",
    "Best access": "Exact equality only. no useful key order",
    Cost: "Average O(1), with collision and resize behavior depending on implementation",
    "HLD example": "Session/token lookup, in-memory order map",
  },
  {
    Structure: "Inverted",
    "Best access": "Token/label to posting-list or bitset lookup, intersections and ranking",
    Cost: "Indexing pipeline, segment merges, cardinality and freshness lag",
    "HLD example": "Product search, logs, time-series label matching",
  },
  {
    Structure: "Spatial cells / R-tree",
    "Best access": "Nearby candidates and bounding regions",
    Cost: "Cell size/coverage, hot dense cells, exact distance and fresh location filtering",
    "HLD example": "Driver dispatch, nearby places, geofences",
  },
  {
    Structure: "LSM + SSTable indexes",
    "Best access": "Append-heavy writes with sorted immutable files and key/range pruning",
    Cost: "Compaction write amplification and multiple levels/files on reads",
    "HLD example": "Kafka-like logs, metrics blocks, write-heavy KV",
  },
];

export const content: ConceptContent = {
  slug: "10-indexing-and-query-optimization",
  title,
  summary,
  order: 10,
  sections: [
    {
      type: "section-1",
      title: "1. Optimize rows examined before rows returned",
      icon: "🔍",
      content: (
        <div className="stack-md">
          <p>A useful index narrows the search space before the database touches row payloads. Without one, a predicate may scan a million-row table to return twenty messages. With a suitable B+Tree, the engine descends a shallow, high-fanout tree, seeks to the first matching leaf, and scans only the matching range.</p>
          <FormulaList items={[
            { label: "Index seek and return", formula: String.raw`T\approx O(\log N+M),\qquad M=\text{matching entries read}` },
            { label: "Scan efficiency signal", formula: String.raw`\text{excess work}\propto \frac{\text{rows examined}}{\max(1,\text{rows returned})}` },
          ]} />
          <p>The formula is not a latency promise. Cold pages, random heap fetches, lock waits, spills, network transfer, and poor estimates dominate real queries. A selective index that returns half the table can lose to a sequential scan. the optimizer uses statistics and cost estimates to make that choice.</p>
          <p>At HLD level, write the query beside every proposed index. &ldquo;Add an index on user_id&rdquo. says nothing about sort order, pagination, selectivity, or whether the read lands on the right shard. Local indexes also do not repair a missing global routing key. <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">partitioning</Link> comes first.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Compose the key around equality, order, and range",
      icon: "🧱",
      content: (
        <div className="stack-md">
          <p>A B+Tree on <code>(A,B,C)</code> is ordered by A, then B inside equal A, then C inside equal A and B. It can seek on A or A,B. A predicate only on B normally cannot use that ordering for a direct seek, although engine-specific skip scans exist.</p>
          <CodeBlock language="sql" code={`-- newest page in one conversation
SELECT message_id, sender_id, body, conversation_seq, sent_at
FROM messages
WHERE conversation_id = :conversation
  AND (conversation_seq, message_id) < (:last_seq, :last_message_id)
ORDER BY conversation_seq DESC, message_id DESC
LIMIT 50;

-- seek once, then read the next 50 entries in index order
CREATE INDEX messages_history
  ON messages (conversation_id, conversation_seq DESC, message_id DESC);`} />
          <p>Equality columns normally lead. The sort column follows them so results emerge in the requested order. a range column usually comes after equalities because later columns cannot narrow the same contiguous seek. This is a guideline, not a replacement for a plan: multiple ranges, grouping, index direction, and engine rewrites change the best layout.</p>
          <p>The cursor includes a unique tie-breaker. Filtering only <code>conversation_seq &lt. last_seq</code> skips other messages at the same sequence if a page ended between them. For ascending feeds, reverse the comparison and directions.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">Real-Time Chat</Link> design applies the same locality in Cassandra: conversation ID and a bounded sequence bucket select a partition, while clustering order serves recent messages. A relational composite index and Cassandra partition/clustering key are different mechanisms solving related access problems.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Cover the result, not the whole table",
      icon: "📦",
      content: (
        <div className="stack-md">
          <p>A secondary index often stores the search columns plus a row identifier. If the query requests other columns, every match can require another heap or clustered-primary-key lookup. A covering index includes the selected columns too, allowing an index-only result when the engine can use it.</p>
          <CodeBlock language="sql" code={`-- narrow, frequent inbox projection
SELECT conversation_id, last_message_seq, updated_at
FROM user_conversations
WHERE user_id = :uid
  AND (updated_at, conversation_id) < (:cursor_time, :cursor_id)
ORDER BY updated_at DESC, conversation_id DESC
LIMIT 30;

CREATE INDEX inbox_page ON user_conversations
  (user_id, updated_at DESC, conversation_id DESC)
  INCLUDE (last_message_seq);`} />
          <p>Do not append every column &ldquo;just in case.&rdquo. Wide indexes consume buffer-pool memory and increase mutation work. PostgreSQL index-only scans can still consult table pages when the visibility map is not sufficiently current. covering does not literally guarantee zero heap access in every execution.</p>
          <p>Clustered storage determines the main row layout. InnoDB&apos;s primary index contains the row and secondary entries carry the primary key. PostgreSQL tables are heaps and secondary indexes point to row locations. Long primary keys therefore inflate every InnoDB secondary index. This is physical layout, not a claim that one engine is universally faster.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Match the structure to retrieval semantics",
      icon: "🗂️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Structure", "Best access", "Cost", "HLD example"]} rows={structureRows} />
          <p>Full-text search is not a B+Tree <code>LIKE &apos;%term%&apos;</code> problem. An inverted index maps terms to documents and supports Boolean filters, postings intersection, and relevance scoring. The <Link prefetch={false} href="/system-design/problems/22-ecommerce-platform" className="content-internal-link">E-commerce Platform</Link> treats Elasticsearch as a denormalized discovery model fed by CDC. stale &ldquo;in stock&rdquo. facets never authorize checkout.</p>
          <p>Geospatial retrieval returns candidates, not the final answer. S2/geohash/H3-style cells bound the nearby set, after which exact distance, road suitability, freshness, and availability filter it. Dense city centers can make one cell hot. See <Link prefetch={false} href="/system-design/core-concepts/41-geospatial-indexing-geohash-quadtree-and-s2" className="content-internal-link">Geospatial Indexing</Link> and the <Link prefetch={false} href="/system-design/problems/19-ride-hailing-uber" className="content-internal-link">Ride-Hailing</Link> design.</p>
          <p>Metrics systems commonly invert labels into series-ID sets and intersect them, then prune blocks by time. The <Link prefetch={false} href="/system-design/problems/86-time-series-database" className="content-internal-link">Time-Series Database</Link> also caps cardinality: indexing every request ID can create more series metadata than useful samples.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Use small indexes for predicates and derived values",
      icon: "✂️",
      content: (
        <div className="stack-md">
          <p>A partial index stores only rows matching a stable predicate, such as unpublished outbox rows or active reservations. It fits a hot queue when completed rows vastly outnumber pending ones. The query must imply the index predicate. arbitrary changing filters will not use it.</p>
          <CodeBlock language="sql" code={`CREATE INDEX outbox_pending ON outbox (created_at, outbox_id)
WHERE published_at IS NULL;

-- A plain email index does not store this expression's values:
SELECT user_id FROM users WHERE lower(email) = lower(:email);
CREATE UNIQUE INDEX users_email_normalized ON users (lower(email));`} />
          <p>Functional indexes make a specific expression searchable, but every write now computes and maintains it. Normalize at write time instead when one canonical representation serves many queries and uniqueness rules. Either way, state the collation/case semantics. lowercasing is not a universal solution to internationalized identifiers.</p>
          <p>Foreign keys and uniqueness deserve deliberate indexes too. PostgreSQL does not automatically index the referencing side of a foreign key, so a child lookup or cascading delete can scan. A unique index is also a concurrency mechanism: it arbitrates duplicate idempotency claims instead of merely speeding a SELECT.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Deep OFFSET and live rankings break cheap pages",
      icon: "📄",
      content: (
        <div className="stack-md">
          <p><code>LIMIT 50 OFFSET 50000</code> still locates and discards 50,000 qualifying entries before returning the page. Keyset pagination seeks after the last returned sort tuple, keeping work proportional to page size. Sign or encode the cursor so clients cannot silently change its ordering or model version.</p>
          <p>Keyset works when the ordering is stable enough between requests. New rows ahead of the cursor do not disturb the next older page. A live relevance score can change every item&apos;s position, so a score cursor can still skip or duplicate results. Ranked feeds need a snapshot/generation cursor over a bounded candidate list or explicit session state. the <Link prefetch={false} href="/system-design/problems/06-news-feed-system" className="content-internal-link">News Feed</Link> distinguishes this from ordinary chronological pagination.</p>
          <p>Stable ordering needs a unique final key such as <code>(created_at DESC, id DESC)</code>. Without it, equal timestamps make page boundaries nondeterministic. Cursors do not make authorization optional: re-check visibility when serving a cached or snapshotted result.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Prove the plan, then budget the writes",
      icon: "🧪",
      content: (
        <div className="stack-md">
          <p>Run <code>EXPLAIN (ANALYZE, BUFFERS)</code> on representative data and compare estimated with actual rows, loops, buffer hits/reads, sort spills, and execution time. <code>EXPLAIN ANALYZE</code> executes the statement. avoid casually running a mutation in production. MySQL exposes different plan fields, so &ldquo;using filesort&rdquo. or &ldquo;eq_ref&rdquo. is not portable vocabulary.</p>
          <ul className="list-disc pl-4 space-y-1">
            <li><strong>Large estimate error:</strong> refresh statistics and inspect correlated predicates or skew. an index cannot fix a misleading cardinalities model by itself.</li>
            <li><strong>Index not selected:</strong> check leftmost prefix, implicit casts, function-wrapped columns, low selectivity, and whether a sequential scan is actually cheaper.</li>
            <li><strong>Many row lookups:</strong> narrow the result, cover selected fields, or change sort/filter layout rather than blindly increasing memory.</li>
            <li><strong>Write latency rose:</strong> every insert/update/delete maintains affected secondary indexes. Remove unused or redundant ones and measure index-build/backfill load.</li>
          </ul>
          <p>LSM engines trade in-place tree maintenance for immutable files and compaction. Reads consult metadata and potentially several levels, with Bloom filters skipping some absent-key reads. write-heavy does not mean amplification-free. The <Link prefetch={false} href="/system-design/problems/105-relational-database-postgresql" className="content-internal-link">PostgreSQL internals</Link> design connects these query choices to heap pages, WAL, and MVCC.</p>
          <p>The desired end state is a bounded access path: few partitions, few matching entries, no unnecessary sort or heap fetch, and an acceptable mutation tax. A cache is justified only after that work, not as a way to conceal an accidental table scan.</p>
        </div>
      ),
    },
  ],
};
