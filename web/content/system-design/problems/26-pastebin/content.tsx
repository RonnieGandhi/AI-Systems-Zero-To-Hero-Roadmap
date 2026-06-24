import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "New pastes / day", calculation: "Given", value: "1M" },
  { metric: "Reads / day", calculation: "Given", value: "5M" },
  { metric: "Writes / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "~12" },
  { metric: "Reads / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "~58 (peak 300)" },
  { metric: "Avg paste size", calculation: "Given", value: "10 KB" },
  { metric: "Storage / day", calculation: "1M × 10 KB", value: "10 GB" },
  { metric: "Storage / year", calculation: "Given", value: "3.6 TB" },
  { metric: "Metadata per paste", calculation: "Given", value: "500 bytes" },
];

const createPasteExample = `POST /api/v1/pastes
{
  "content": "print('Hello, World!')",
  "language": "python",
  "expiry": "1d",
  "is_private": false,
  "title": "My first paste"
}
Response: 201 Created
{
  "key": "abc12345",
  "url": "https://pastebin.com/abc12345",
  "raw_url": "https://pastebin.com/raw/abc12345",
  "expires_at": "2026-03-14T10:00:00Z"
}`;

const readPasteExample = `GET /api/v1/pastes/{key}
Response: 200 OK
{
  "key": "abc12345",
  "content": "print('Hello, World!')",
  "language": "python",
  "title": "My first paste",
  "created_at": "2026-03-13T10:00:00Z",
  "expires_at": "2026-03-14T10:00:00Z",
  "views": 42
}`;

const deletePasteExample = `DELETE /api/v1/pastes/{key}
Authorization: Bearer <token>
Response: 204 No Content`;

const pasteSchema = `CREATE TABLE pastes (
    paste_key       CHAR(8) PRIMARY KEY,
    user_id         UUID,
    title           VARCHAR(256),
    language        VARCHAR(32) DEFAULT 'text',
    content_size    INT,
    s3_path         VARCHAR(256),
    is_private      BOOLEAN DEFAULT FALSE,
    view_count      INT DEFAULT 0,
    expires_at      TIMESTAMP,
    created_at      TIMESTAMP NOT NULL,
    INDEX idx_user (user_id, created_at DESC),
    INDEX idx_expiry (expires_at)
);`;

const tradeoffs = `Option 1: MySQL (metadata) + S3 (content) ✓
  - Paste content up to 10 MB — relational DB rows not designed for blobs
  - S3: 11-nines durability, cheap, CDN-friendly
  - MySQL: ACID transactions for metadata, indexed lookups, TTL via events

Option 2: Cassandra for both
  ✓ No SPOF, auto-replication
  ✗ 2GB max cell size, no TTL for partial row data
  ✗ More complex than MySQL + S3

Option 3: DynamoDB + S3
  ✓ Fully managed, auto-scaling
  ✗ AWS vendor lock-in, higher cost at scale

Decision: MySQL + S3 is the right choice for Pastebin's scale.`;

const expiryTradeoffs = `Option 1: MySQL Scheduled Events
  ✓ No external infra, transactional
  ✗ Doesn't clean S3, can't handle burst expirations

Option 2: Cassandra TTL
  ✓ Zero application code
  ✗ Tombstones → read slowdown, doesn't clean S3

Option 3: Background Worker + S3 Lifecycle Policy ✓
  Worker hourly cleans DB + S3 + Redis together
  S3 Lifecycle as safety net (6-month expiry)
  ✓ Transactional, handles batches gracefully
  ✗ Small delay: visible up to 1 hour past expiry`;

const readPathOpt = `Standard read path:
Client → CDN (edge hit ~40%) → Redis (hit ~85%) → MySQL → S3

For anonymous pastes: CDN caches rendered page
For burn-after-reading: never cached
For private pastes: no public CDN caching

Effective cache hit rates:
  CDN: ~40% of total requests
  Redis: ~85% of remaining
  MySQL + S3: ~9% of requests
  Result: < 10% reach MySQL/S3`;



const kafkaEventDesign = `Topic: pastebin-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "pastebin-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: pastebin-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design Pastebin: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrorsForProblem("26-pastebin");
export const content: ProblemContent = {
  slug: "26-pastebin",
  category: "web-services",
  difficulty: "easy",
  stars: 2,
  title: "Design Pastebin",
  order: 26,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Create paste</strong>: Submit text content, get a unique short URL</li>
          <li><strong>Read paste</strong>: Anyone with the URL can view the paste</li>
          <li><strong>Expiration</strong>: Configurable duration (10 min, 1 hour, 1 day, 1 week, never)</li>
          <li><strong>Syntax highlighting</strong>: Support multiple programming languages</li>
          <li><strong>Private pastes</strong>: Only accessible via exact URL</li>
          <li><strong>User accounts</strong>: Registered users can manage their pastes</li>
          <li><strong>Raw view</strong>: Plain text view without formatting</li>
          <li><strong>Paste size limit</strong>: Max 10 MB per paste</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>High Availability</strong>: 99.99%: reads are critical</li>
          <li><strong>Low Latency</strong>: Paste loads in &lt; 100 ms</li>
          <li><strong>Read-Heavy</strong>: Read:Write ratio ~ 5:1</li>
          <li><strong>Scalability</strong>: Support millions of pastes, 10K+ reads/sec</li>
          <li><strong>Durability</strong>: Pastes must not be lost before their expiry</li>
          <li><strong>Unique URLs</strong>: No collisions on paste identifiers</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>CDN (CloudFront / Fastly)</h3>
            <p>Paste reads are globally distributed and content is immutable once created. Cache rendered paste pages at edge with cache key = paste URL path. TTL = min(expiry_remaining, 24h) for expiring pastes, 7 days for never-expiring.</p>
          </section>
          <section>
            <h3>API Gateway</h3>
            <p>Rate limiting (token bucket per IP): anonymous 10 pastes/hour, authenticated 100/hour. CAPTCHA for anonymous writes. SSL termination at gateway.</p>
          </section>
          <section>
            <h3>Key Generation Service (KGS)</h3>
            <p>Pre-generate all possible 8-character Base62 keys (62^8 ~ 218 trillion). Store in key pool DB with <code>unused_keys</code> and <code>used_keys</code> tables. On paste creation: atomically pop a key. No collision checking, very fast, non-sequential.</p>
          </section>
          <section>
            <h3>Write Service</h3>
            <p>Receive paste content + expiration + language. Get unique key from KGS. Store content in S3: <code>s3://pastes/{"{key_prefix}"}/{"{key}"}</code>. Store metadata in MySQL. Return URL.</p>
          </section>
          <section>
            <h3>Read Service</h3>
            <p>Check Redis cache → if hit, return. If miss → check MySQL for metadata. If valid → fetch content from S3. Populate Redis cache (TTL = min(paste expiry, 1 hour)). Return with syntax highlighting.</p>
          </section>
          <section>
            <h3>Content Storage: S3 vs Database</h3>
            <p>Paste content can be up to 10 MB: too large for relational DB rows. S3 is optimized for object storage with 11-nines durability. DB stores only metadata (small, indexed, queryable). Compress with zstd before storing (3-10× savings).</p>
          </section>
          <section>
            <h3>Cleanup Worker</h3>
            <p>Runs every hour. Queries expired pastes, deletes content from S3, deletes metadata from MySQL, invalidates Redis cache.</p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>

        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Create Paste</h3>
            <CodeBlock language="http" code={createPasteExample} />
          </section>
          <section>
            <h3>Read Paste</h3>
            <CodeBlock language="http" code={readPasteExample} />
          </section>
          <section>
            <h3>Delete Paste</h3>
            <CodeBlock language="http" code={deletePasteExample} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>

        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>MySQL: Paste Metadata</h3>
            <CodeBlock language="sql" code={pasteSchema} />
          </section>
          <section>
            <h3>S3: Paste Content</h3>
            <CodeBlock language="text" code={`Bucket: pastebin-content
Key: pastes/{first_2_chars_of_key}/{paste_key}
Value: compressed text content`} />
          </section>
          <section>
            <h3>Redis Cache</h3>
            <CodeBlock language="text" code={`Key: paste:{key}
Value: Hash { content, language, title, expires_at, view_count }
TTL: min(paste_expiry_remaining, 3600)`} />
          </section>
          <section>
            <h3>KGS: Key Pool</h3>
            <CodeBlock language="sql" code={`CREATE TABLE unused_keys (key_value CHAR(8) PRIMARY KEY);
CREATE TABLE used_keys (key_value CHAR(8) PRIMARY KEY, used_at TIMESTAMP);`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <ContentTable
          headers={["Concern", "Solution"]}
          rows={[
            { concern: "S3 unavailable", solution: "Multi-region S3 replication; serve from cache" },
            { concern: "MySQL failure", solution: "Read replicas + standby for failover" },
            { concern: "KGS failure", solution: "Each app server caches a batch of 1000 keys locally" },
            { concern: "Expired paste served", solution: "Redis TTL alignment + MySQL check on cache miss" },
            { concern: "Content corruption", solution: "Checksum stored in metadata; verified on read" },
            { concern: "Duplicate key", solution: "KGS guarantees uniqueness + DB primary key constraint" },
          ]}
        />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Abuse Prevention</h3>
            <p>Rate limiting, CAPTCHA, content scanning (ML-based malware/phishing detection), size limits (10 MB per paste, 512 KB for anonymous).</p>
          </section>
          <section>
            <h3>Analytics</h3>
            <p>Track view count per paste (async via Kafka → batch update DB). Popular pastes dashboard, language distribution analytics.</p>
          </section>
          <section>
            <h3>Burn After Reading</h3>
            <p>Special paste type deleted after first read. After serving content, immediately delete from S3 + MySQL + Redis. Use Redis lock to ensure only one reader gets the content.</p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Similar to URL shortener but emphasize content-addressable keys vs random IDs — clarify whether same content maps to same URL.</li>
              <li>Explain read-heavy ratio (views &gt;&gt; creates) and layer Caching Patterns on hot pastes at CDN + Redis.</li>
              <li>Cover expiration TTL and garbage collection of expired content from Blob Storage and metadata store.</li>
              <li>Discuss syntax highlighting as async post-processing, not blocking the create response.</li>
              <li>Mention content moderation scan (virus, spam) via async queue before making paste publicly indexable.</li>
              <li>Common pitfall: storing paste body in the database — large text belongs in Blob Storage with metadata row only.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Storage Architecture: MySQL + S3 vs Pure NoSQL</h3>
            <CodeBlock language="text" code={tradeoffs} />
          </section>
          <section>
            <h3>Expiry Implementation</h3>
            <CodeBlock language="text" code={expiryTradeoffs} />
          </section>
          <section>
            <h3>Read Path Optimization</h3>
            <CodeBlock language="text" code={readPathOpt} />
          </section>
          <section>
            <h3>Deduplication: Same Content, Same URL?</h3>
            <p>Decision: No dedup for Pastebin. Storage savings are negligible for text content. Dedup makes sense for binary content where cost matters.</p>
          </section>
        </div>
      ),
    },
  ],
};
