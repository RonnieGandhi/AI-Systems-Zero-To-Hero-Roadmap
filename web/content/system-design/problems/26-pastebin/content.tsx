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



const kafkaEventDesign = `Topic: paste-created
  Partitions: 16 (partition by paste_key)
  Retention: 7 days
  Producers: Write Service (after S3 + MySQL commit)
  Consumers: Analytics Worker (ClickHouse), optional content-moderation scanner
  Note: NOT on sync create path — fire-and-forget after 201 returned

Topic: paste-deleted
  Partitions: 8
  Producers: Delete Service, Cleanup Worker (expiry)
  Consumers: Analytics Worker, CDN cache invalidation

Topic: paste-viewed (optional, high volume)
  Partitions: 32 (partition by paste_key)
  Producers: Read Service (sampled 1% or batched)
  Consumers: view-count batch updater

Replication factor: 3, min.insync.replicas: 2
DLQ: paste-created-dlq

Sync path: KGS pop key → S3 PUT + MySQL insert → return 201 with URL
Async path: analytics, view counts, moderation scan`;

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
  "sheetGuidance": {
    "arch25": "MySQL metadata + S3 blobs split. Nail KGS vs random keys (random suffices at this scale), cache math, and expiry worker. Show read path: CDN → Redis → MySQL → S3.",
    "arch50": "Add private/burn-after-reading semantics, abuse prevention, and async analytics off the create path.",
    "arch75": "Staff: S3 lifecycle vs worker cleanup coordination, multi-region read replicas, and GDPR delete propagation."
  },
  "preamble": {
    "prompt": "Design a Pastebin-like service where users paste text/code and get a shareable URL",
    "clarifyingQuestions": [
      {
        "question": "Should the same content always map to the same URL, or does every paste get a unique key?",
        "why": "Deduplication saves storage but changes privacy semantics. Pastebin typically assigns a fresh key per paste even if content is identical."
      },
      {
        "question": "What expiration options do we support, and what happens to expired pastes?",
        "why": "TTL drives cleanup workers, Redis TTL alignment, CDN cache headers, and S3 lifecycle policies."
      },
      {
        "question": "Are private and burn-after-reading pastes in scope?",
        "why": "Private pastes skip CDN caching. Burn-after-reading needs a Redis lock and immediate delete after first serve."
      },
      {
        "question": "What scale are we designing for?",
        "why": "The capacity table assumes 1M pastes/day, ~12 writes/sec, ~300 peak reads/sec, and 10 GB/day storage. Scale assumptions drive every component choice."
      }
    ],
    "inScope": [
      "Create, read, and delete paste APIs",
      "Key generation service (8-char Base62, collision-free)",
      "MySQL metadata + S3 content storage split",
      "CDN and Redis layered read caching",
      "Configurable expiration with background cleanup",
      "Private/unlisted pastes and rate limiting",
      "Async analytics via Kafka (off critical path)"
    ],
    "outOfScope": [
      "Client desktop/mobile app implementation",
      "Real-time collaborative editing",
      "Full content moderation ML pipeline (mention async scan only)"
    ],
    "assumptions": [
      "1M new pastes/day, 5M reads/day (~12 writes/sec, ~300 peak reads/sec)",
      "Average paste size 10 KB; max 10 MB per paste",
      "99.99% availability for reads; paste loads in under 100 ms",
      "Managed cloud services (RDS, S3, Redis, Kafka) are acceptable"
    ]
  },
  "probes": [
    {
      "question": "Why not store paste content in MySQL?",
      "answer": "Pastes can be up to 10 MB. At 1M pastes/day that is 10 GB/day of blob data bloating InnoDB pages, slowing backups, and making index scans expensive. MySQL holds only ~500 bytes of metadata per paste (key, expiry, user_id, s3_path). Content lives in S3 with 11-nines durability and CDN-friendly URLs. Compress with zstd before upload for 3–10× savings on text.",
      "level": "senior"
    },
    {
      "question": "How does the Key Generation Service avoid collisions without checking on every write?",
      "answer": "Pre-generate the full 8-char Base62 key space (62^8 ≈ 218 trillion, far more than needed). Maintain unused_keys and used_keys tables. On create, atomically pop one key from the pool. No runtime collision check, no sequential IDs that leak volume. Each app server caches a batch of 1000 keys locally so a KGS outage does not block writes. At ~12 writes/sec the pool refills trivially.",
      "level": "senior"
    },
    {
      "question": "Walk through the read path and where each cache layer helps.",
      "answer": "Client → CDN (edge hit ~40% for anonymous public pastes) → Read Service → Redis (hit ~85% of CDN misses) → MySQL metadata → S3 content. Populate Redis with TTL = min(paste_expiry_remaining, 3600s). Private and burn-after-reading pastes bypass CDN entirely. Net result: under 10% of requests reach MySQL/S3. At 300 peak reads/sec that is ~30 origin hits/sec, well within capacity.",
      "level": "senior"
    },
    {
      "question": "How do you expire pastes reliably across MySQL, S3, and Redis?",
      "answer": "Background cleanup worker runs hourly: query pastes WHERE expires_at < NOW(), delete S3 object, delete MySQL row, invalidate Redis key. S3 lifecycle policy (6-month max) is a safety net for orphaned objects. Trade-off: paste may remain visible up to 1 hour past expiry. Redis TTL aligned to expiry prevents serving stale content on cache hits. Burn-after-reading deletes synchronously on first read with a Redis lock so only one reader succeeds.",
      "level": "senior"
    },
    {
      "question": "Where does Kafka fit, and what stays synchronous?",
      "answer": "Kafka is off the critical path. Create flow: validate → pop key from KGS → write S3 + MySQL in one transaction → return 201 with URL. Kafka events (paste-created) fan out async to analytics (ClickHouse), view-count batch updates, and optional content moderation scans. If the consumer lags, users still get their URL. Page on consumer lag only if moderation backlog delays public indexing, not on create latency.",
      "level": "staff"
    },
    {
      "question": "What breaks first if traffic grows 10×?",
      "answer": "At 10× reads (~3000/sec peak), S3 GET costs and MySQL connection pool on cache misses become the bottleneck before writes (~120/sec) do. Mitigations in order: (1) raise CDN cache TTL on popular never-expiring pastes, (2) scale Redis cluster horizontally, (3) add MySQL read replicas for metadata lookups. Writes at 120/sec are still modest; KGS and S3 PUT throughput are not the constraint yet.",
      "level": "senior"
    },
    {
      "question": "What would you monitor, and what pages you at 2am?",
      "answer": "Golden signals: read p99 latency, create p99 latency, 5xx rate, CDN hit ratio, Redis hit ratio, KGS pool depth, cleanup worker backlog (expired-but-not-deleted count). Page when: read p99 > 200ms for 5 min, 5xx > 0.1%, or KGS unused_keys < 10K (write path at risk). First action: check CDN/Redis health before digging into MySQL. Cleanup backlog > 100K rows means expiry lag is user-visible.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MVP monolith (single region)",
      "description": "One service handles create and read. MySQL stores metadata, S3 stores content. No CDN or Redis yet. KGS can be a table in the same DB. Good enough for early traffic and interview baseline.",
      "components": [
        "Monolith app (write + read)",
        "MySQL (metadata + key pool)",
        "S3 (paste content)",
        "Hourly cleanup cron"
      ],
      "trigger": "Read p99 exceeds 100 ms or MySQL CPU sustained above 70% at ~300 reads/sec"
    },
    {
      "phase": "Phase 2 — CDN + Redis (growth to 1M pastes/day)",
      "description": "Split write and read services. Add Redis cache-aside on reads and CDN for public paste pages. KGS becomes its own service with local key batches. Kafka handles view counts and analytics async.",
      "components": [
        "CDN (CloudFront) for public reads",
        "Redis Cluster (cache-aside)",
        "Dedicated Write / Read services",
        "KGS with local key cache",
        "Kafka → analytics worker"
      ],
      "trigger": "Origin hit rate exceeds 50% of reads; Redis memory pressure on hot pastes"
    },
    {
      "phase": "Phase 3 — Multi-region (global latency + DR)",
      "description": "GeoDNS routes to nearest region. S3 cross-region replication for content. MySQL read replicas per region; writes still funnel to primary or use region-local writes with async replication for metadata. CDN becomes the primary global read layer.",
      "components": [
        "Multi-region deployment (active-passive writes)",
        "S3 cross-region replication",
        "GeoDNS + regional API gateways",
        "Per-region Redis + CDN PoPs",
        "Formal DR runbook (RPO < 1 min, RTO < 15 min)"
      ],
      "trigger": "Non-US users see > 200 ms TTFB; regional outage risk or data residency requirement"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Read paste p99 latency",
        "target": "< 100 ms",
        "rationale": "NFR states paste loads under 100 ms; CDN + Redis should serve 90%+ of reads without origin round-trip"
      },
      {
        "metric": "Create paste p99 latency",
        "target": "< 300 ms",
        "rationale": "Includes KGS pop + S3 PUT + MySQL insert; no Kafka on sync path"
      },
      {
        "metric": "Read availability",
        "target": "99.99%",
        "rationale": "Reads are 5× writes (5M/day); downtime blocks the core use case"
      },
      {
        "metric": "Data durability (committed pastes)",
        "target": "11 nines (S3) for content; MySQL synced replica for metadata",
        "rationale": "Paste must survive until expiry; S3 durability + checksum in metadata on read"
      },
      {
        "metric": "Cleanup lag (expired pastes still visible)",
        "target": "< 1 hour past expires_at",
        "rationale": "Hourly worker cadence; alert if backlog exceeds 100K rows (~10 GB stale storage/day)"
      }
    ],
    "incidents": [
      {
        "scenario": "Viral paste drives 10× read spike (~3000/sec)",
        "detection": "CDN origin miss rate spikes; Redis hot-key QPS alert on paste:{key}",
        "mitigation": "Extend CDN TTL on that paste; pin in Redis with longer TTL; rate-limit per-IP on origin fallback"
      },
      {
        "scenario": "KGS key pool exhausted",
        "detection": "unused_keys count < 10K; elevated 503 on POST /pastes",
        "mitigation": "Emergency key batch generation job; serve from local app-server cache (1000 keys each); page on-call"
      },
      {
        "scenario": "S3 unavailable in primary region",
        "detection": "S3 5xx on PUT/GET; elevated create failures",
        "mitigation": "Serve reads from Redis cache where possible; queue creates with retry; failover to S3 replica region"
      },
      {
        "scenario": "Cleanup worker stalled",
        "detection": "expired-but-not-deleted count growing; storage growth exceeds 10 GB/day baseline",
        "mitigation": "Scale worker concurrency; run catch-up batch; verify S3 lifecycle policy as backstop"
      }
    ],
    "costDrivers": [
      "S3 storage: 10 GB/day new content, 3.6 TB/year cumulative before TTL cleanup",
      "CDN egress: dominates at scale since 40%+ of 5M daily reads served from edge",
      "S3 GET requests: ~9% of 5M reads/day (~450K/day) miss both CDN and Redis",
      "Redis memory: hot paste cache; ~10 KB avg × active hot set"
    ],
    "multiRegion": "Start single-region with cross-AZ MySQL and S3. Add CDN PoPs globally before multi-region compute. Move to active-passive multi-region when TTFB SLO fails for distant users; writes stay on primary region to avoid key-pool conflicts. S3 cross-region replication handles content DR without dual-write complexity."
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
        <>
          <p>Start by asking your interviewer about paste creation, raw text viewing, and expiration defaults. This problem is simpler than a URL shortener — confirm scope before over-engineering.</p>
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
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will care most about read latency for popular pastes on this problem. The 5:1 read ratio justifies a cache layer in front of object storage — same pattern as #01 URL shortener at lower scale.</p>
          <ul>
          <li><strong>High Availability</strong>: 99.99%: reads are critical</li>
          <li><strong>Low Latency</strong>: Paste loads in &lt; 100 ms</li>
          <li><strong>Read-Heavy</strong>: Read:Write ratio ~ 5:1</li>
          <li><strong>Scalability</strong>: Support millions of pastes, 10K+ reads/sec</li>
          <li><strong>Durability</strong>: Pastes must not be lost before their expiry</li>
          <li><strong>Unique URLs</strong>: No collisions on paste identifiers</li>
        </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
        <p>Pastes per day and average paste size tell you storage and cache needs. Often small enough to skip heavy math.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: this is a read-heavy key-value problem — MySQL metadata plus S3 blobs plus Redis cache is enough for most interviews.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by traffic type. On create, we generate a short key, store metadata in MySQL, and write content to S3.
            On read — where most traffic lands — we go CDN to Redis to MySQL/S3 on cache miss. TTL-based expiration cleans up old pastes without a sweep job.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Key generation, storage, and read path are straightforward — keep the design lean.
          </p>
          <section>
            <h3>CDN (CloudFront / Fastly)</h3>
            <p>Paste reads are globally distributed and content is immutable once created. Cache rendered paste pages at edge with cache key = paste URL path. TTL = min(expiry_remaining, 24h) for expiring pastes, 7 days for never-expiring.</p>
          </section>
          <section>
            <p>Centralize auth, rate limiting, and routing before traffic hits your services.</p>
            <h3>API Gateway</h3>
            <p>Rate limiting (token bucket per IP): anonymous 10 pastes/hour, authenticated 100/hour. CAPTCHA for anonymous writes. SSL termination at gateway.</p>
          </section>
          <section>
            <p>At Pastebin scale, random keys suffice — KGS is overkill compared to problem #01.</p>
            <h3>Key Generation Service (KGS)</h3>
            <p>Pre-generate all possible 8-character Base62 keys (62^8 ~ 218 trillion). Store in key pool DB with <code>unused_keys</code> and <code>used_keys</code> tables. On paste creation: atomically pop a key. No collision checking, very fast, non-sequential.</p>
          </section>
          <section>
            <p>Keep the write path durable and idempotent.</p>
            <h3>Write Service</h3>
            <p>Receive paste content + expiration + language. Get unique key from KGS. Store content in S3: <code>s3://pastes/{"{key_prefix}"}/{"{key}"}</code>. Store metadata in MySQL. Return URL.</p>
          </section>
          <section>
            <p>This is the latency-critical path — optimize it first.</p>
            <h3>Read Service</h3>
            <p>Check Redis cache → if hit, return. If miss → check MySQL for metadata. If valid → fetch content from S3. Populate Redis cache (TTL = min(paste expiry, 1 hour)). Return with syntax highlighting.</p>
          </section>
          <section>
            <p>Large pastes go to S3; small metadata stays in MySQL for fast key lookups.</p>
            <h3>Content Storage: S3 vs Database</h3>
            <p>Paste content can be up to 10 MB: too large for relational DB rows. S3 is optimized for object storage with 11-nines durability. DB stores only metadata (small, indexed, queryable). Compress with zstd before storing (3-10× savings).</p>
          </section>
          <section>
            <p>Workers pull or receive jobs and report completion.</p>
            <h3>Cleanup Worker</h3>
            <p>Runs every hour. Queries expired pastes, deletes content from S3, deletes metadata from MySQL, invalidates Redis cache. Publishes <code>paste-deleted</code> to Kafka for analytics.</p>
          </section>
          <section>
            <p>Analytics runs on a separate SLA from the hot path.</p>
            <h3>Analytics Worker</h3>
            <p>Consumes <code>paste-created</code> and <code>paste-viewed</code> from Kafka → batch inserts into ClickHouse. View counts updated asynchronously (not on read hot path).</p>
          </section>
          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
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
          <p>Create paste and get paste are the two endpoints. Show expiration handling.</p>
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
          <p>Paste metadata in DB, content in blob store or inline for small pastes.</p>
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
            <p>
              At ~12 writes/sec, a Key Generation Service is optional — cryptographically random 8-char Base62 keys
              with a Bloom-filter pre-check and MySQL UNIQUE constraint suffice. KGS is included here because it mirrors
              <strong> #01 URL Shortener</strong> and eliminates collision retries at higher write rates.
            </p>
            <CodeBlock language="sql" code={`CREATE TABLE unused_keys (key_value CHAR(8) PRIMARY KEY);
CREATE TABLE used_keys (key_value CHAR(8) PRIMARY KEY, used_at TIMESTAMP);`} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="text" code={`Topic: paste-created   (partition: paste_key — Write Service publishes after commit)
Topic: paste-deleted   (partition: paste_key — Cleanup / Delete Service)
Topic: paste-viewed    (optional — sampled view analytics)`} />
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
          <p>Hot paste overload and expiration cleanup at scale.</p>
          <p>Syntax highlighting, password protection, and abuse prevention are nice-to-haves.</p>
          <section>
            <h3>Related problems</h3>
            <p>
              Key generation and read-heavy caching overlap with <strong>#01 URL Shortener</strong>. Object storage
              patterns match <strong>#25 Dropbox/Google Drive</strong> at a simpler scale.
            </p>
          </section>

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
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>FR/NFR and read-heavy ratio (3 min)</li>
                <li>MySQL metadata plus S3 blob split (6 min)</li>
                <li>Key generation at this scale (5 min)</li>
                <li>Four-layer read path: CDN, Redis, MySQL, S3 (7 min)</li>
                <li>TTL expiration without sweep jobs (4 min)</li>
              </ul>
            </li>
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
          <p>Your interviewer will push on storage backend and key generation. Walk through SQL vs S3 for content and state what you&apos;d pick at Pastebin scale.</p>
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
