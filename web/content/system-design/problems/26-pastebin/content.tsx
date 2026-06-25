import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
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

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "26-pastebin",
      stars: 2,
  category: "web-services",
  difficulty: "easy",
  companies: ["Google","Dropbox","Amazon","Microsoft"],
  relatedConcepts: ["01-back-of-the-envelope-estimation","12-caching-patterns-and-invalidation","06-sql-vs-nosql","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "26-pastebin",
  "targetLevel": "senior",
  "preamble": {
    "prompt": "Design Design Pastebin.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Simpler variant of URL Shortener, Blob storage, Access control. Good warm-up.?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
    ],
    "inScope": [
      "Simpler variant of URL Shortener",
      "Blob storage",
      "Access control. Good warm-up.",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Client desktop/mobile app implementation",
      "End-user file preview rendering for every format",
      "Building raw block storage hardware"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for pastebin in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Simpler variant of URL Shortener?",
      "answer": "Simpler variant of URL Shortener: When designing simpler variant of url shortener in pastebin, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare simpler variant of url shortener to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design blob storage?",
      "answer": "blob storage: immutable objects by key; multipart for large files. Pre-signed URLs for direct upload. Erasure coding for durability.",
      "level": "senior"
    },
    {
      "question": "How would you design access control. Good warm-up.?",
      "answer": "access control. Good warm-up.: When designing access control. good warm-up. in pastebin, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare access control. good warm-up. to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For pastebin: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      "level": "staff"
    },
    {
      "question": "What would you monitor, and what page would you at 2am?",
      "answer": "Golden signals tied to user impact for pastebin: p99 latency on core API, 5xx rate, queue consumer lag, cache hit ratio, error budget burn. Page when: p99 > 2× SLO for 5min OR error rate > 0.5% OR lag > 120s. First action: rollback/canary halt before deep debugging. Runbook links from alert annotation.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core pastebin flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
  }
} as any,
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
