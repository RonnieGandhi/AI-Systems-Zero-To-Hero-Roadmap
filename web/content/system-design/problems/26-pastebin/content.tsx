import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, Formula } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "New pastes / day", calculation: "Given", value: "1M" },
  { metric: "Reads / day", calculation: "Given", value: "5M" },
  { metric: "Writes / sec", calculation: "1M ÷ 86400", value: "~12 average" },
  { metric: "Reads / sec", calculation: "5M ÷ 86400", value: "~58 average, peak 300" },
  { metric: "Avg paste size", calculation: "Given", value: "10 KB" },
  { metric: "Storage / day", calculation: "1M x 10 KB", value: "10 GB raw before compression" },
  { metric: "Storage / year", calculation: "10 GB x 365", value: "3.65 TB" },
  { metric: "Metadata per paste", calculation: "Given", value: "500 bytes" },
];

const pastebinApiInterface = `export type PasteKey = string;
export type AuthToken = string;
export type ISODateTime = string;
export type ExpiryOption = "10m" | "1h" | "1d" | "1w" | "never";
export type PasteVisibility = "public" | "unlisted" | "private";

export interface CreatePasteRequest {
  content: string;
  title?: string;
  language?: string;
  expiry?: ExpiryOption;
  visibility?: PasteVisibility;
  burn_after_reading?: boolean;
  idempotency_key?: string;
}

export interface CreatePasteResponse {
  key: PasteKey;
  url: string;
  raw_url: string;
  expires_at: ISODateTime | null;
}

export interface PasteMetadata {
  key: PasteKey;
  title: string | null;
  language: string;
  content_size: number;
  s3_path: string;
  visibility: PasteVisibility;
  burn_after_reading: boolean;
  view_count: number;
  expires_at: ISODateTime | null;
  created_at: ISODateTime;
}

export type Paste = PasteMetadata & { content: string };

export interface PastebinService {
  createPaste(request: CreatePasteRequest, authToken?: AuthToken): Promise<CreatePasteResponse>;
  getPaste(key: PasteKey, authToken?: AuthToken): Promise<Paste>;
  deletePaste(key: PasteKey, authToken: AuthToken): Promise<void>;
}`;

const createPasteExample = `POST /api/v1/pastes
Content-Type: application/json
Idempotency-Key: 01JPASTEEXAMPLE000000000000

{
  "content": "print('Hello, World!')",
  "language": "python",
  "expiry": "1d",
  "visibility": "public",
  "burn_after_reading": false,
  "title": "My first paste"
}

Response: 201 Created
Content-Type: application/json

{
  "key": "abc12345",
  "url": "https://pastebin.com/abc12345",
  "raw_url": "https://pastebin.com/raw/abc12345",
  "expires_at": "2026-03-14T10:00:00Z"
}`;

const readPasteExample = `GET /api/v1/pastes/{key}

Response: 200 OK
Content-Type: application/json

{
  "key": "abc12345",
  "content": "print('Hello, World!')",
  "language": "python",
  "title": "My first paste",
  "created_at": "2026-03-13T10:00:00Z",
  "expires_at": "2026-03-14T10:00:00Z",
  "burn_after_reading": false,
  "view_count": 42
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
    sha256_checksum CHAR(64) NOT NULL,
    visibility      ENUM('public', 'unlisted', 'private') NOT NULL DEFAULT 'public',
    burn_after_reading BOOLEAN NOT NULL DEFAULT FALSE,
    view_count      BIGINT UNSIGNED NOT NULL DEFAULT 0,
    idempotency_key VARCHAR(64),
    idempotency_scope VARCHAR(128),
    expires_at      TIMESTAMP NULL,
    consumed_at     TIMESTAMP NULL,
    deleted_at      TIMESTAMP NULL,
    created_at      TIMESTAMP NOT NULL,
    UNIQUE KEY uniq_idempotency (idempotency_scope, idempotency_key),
    INDEX idx_user (user_id, created_at DESC),
    INDEX idx_expiry (expires_at)
);`;

const s3StorageLayout = `bucket: pastebin-content
key_pattern: "pastes/{first_2_chars_of_key}/{paste_key}"
storage_class: STANDARD
compression: zstd
metadata:
  content_type: text/plain
  max_size_bytes: 10485760
  sha256_checksum: e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855

checksum_policy: "store SHA-256 in MySQL metadata and object metadata; validate on read"`;

const redisCacheLayout = `key_pattern: "paste:{key}"
private_key_pattern: "private-paste:{user_id}:{key}"
data_structure: HASH
ttl_strategy: "min(paste_expiry_remaining, 3600 seconds)"
fields:
  content: "print('Hello, World!')"
  language: python
  title: "My first paste"
  visibility: public
  expires_at: "2026-03-14T10:00:00Z"
  view_count: 42`;

const kgsSchema = `CREATE TABLE unused_keys (
    key_value   CHAR(8) PRIMARY KEY
);

CREATE TABLE used_keys (
    key_value   CHAR(8) PRIMARY KEY,
    used_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);`;

const outboxSchema = `CREATE TABLE paste_event_outbox (
    event_id        CHAR(36) PRIMARY KEY,
    paste_key       CHAR(8) NOT NULL,
    event_type      VARCHAR(32) NOT NULL,
    payload         JSON NOT NULL,
    created_at      TIMESTAMP NOT NULL,
    published_at    TIMESTAMP NULL,
    INDEX idx_publish (published_at, created_at)
);`;

const kafkaEventDesign = `topics:
  paste-created:
    partitions: 16
    partition_key: paste_key
    retention_days: 7
    producers:
      - Outbox Relay (publishes after the MySQL metadata and outbox row commit)
    consumers:
      - Analytics Worker (batch writes to ClickHouse)
      - Content Moderation Scanner (asynchronous security scan)
    dlq: paste-created-dlq

  paste-deleted:
    partitions: 8
    partition_key: paste_key
    retention_days: 7
    producers:
      - Delete Service (writes the delete event to the MySQL outbox)
      - Cleanup Worker (writes the delete event to the MySQL outbox)
    consumers:
      - Analytics Worker
      - Cache Invalidation Worker (CDN and Redis)

  paste-viewed:
    partitions: 32
    partition_key: paste_key
    retention_days: 3
    producers:
      - Read Service (buffers every counted view in memory. Optional sampling is reserved for analytics telemetry only)
    consumers:
      - View Count Batch Updater (idempotent aggregate updates and Redis refresh/invalidation)

replication:
  replication_factor: 3
  min_insync_replicas: 2`;

export const content: ProblemContent = {
  slug: "26-pastebin",
  quickCard: {
    kind: "hld",
    archetype: "A 5:1 read-heavy text store with blobs in S3 and metadata in MySQL, where a CDN plus Redis tier keeps under 10% of reads at the origin.",
    decisions: [
      { choice: "MySQL for metadata, S3 for paste bodies", why: "Pastes reach 10 MB and bloat InnoDB buffer pools. MySQL keeps 500 byte rows and S3 gives 11 nines durability." },
      { choice: "KGS handing out 8-character Base62 keys", why: "Pre-allocated keys skip collision checks, and each app node caches 1000 keys so a short KGS pause does not block writes." },
      { choice: "CDN, then Redis, then MySQL and S3 on reads", why: "The CDN serves about 40% and Redis absorbs about 85% of the rest. Burn after reading pastes bypass every cache." },
      { choice: "Hourly cleanup worker plus S3 lifecycle rules", why: "Scheduled MySQL events and Cassandra TTL leave S3 objects behind. Reads check `expires_at` first, so cleanup lag is invisible." },
      { choice: "Transactional outbox feeding Kafka", why: "Metadata and the outbox row commit together, so there is no dual write gap and create latency excludes Kafka." },
    ],
    numbers: [
      { label: "new pastes per day", value: "1M" },
      { label: "peak reads per second", value: "300" },
      { label: "raw storage per year", value: "3.65 TB" },
      { label: "read p99 latency target", value: "< 100 ms" },
    ],
    failures: [
      { what: "A viral paste causes a 10x read spike", fix: "Extend the CDN edge TTL, pin the object in Redis, and apply per IP rate limits on origin fallback." },
      { what: "A deleted paste is still served from CDN", fix: "Mark it deleted and write the outbox event in one transaction, purge Redis at once, and retry the CDN purge asynchronously." },
      { what: "The process dies after a burn after reading claim", fix: "The `consumed_at` and `deleted_at` markers already block a second read, and cleanup retries the S3 deletion." },
    ],
    followUps: [
      "Two readers open a burn after reading paste at the same instant. Who gets the content?",
      "Reads grow to about 3,000 per second. Which tier saturates first?",
      "Should identical pastes share one key to save storage?",
    ],
  },
  stars: 2,
  category: "web-services",
  difficulty: "easy",
  companies: ["Google", "Dropbox", "Amazon", "Microsoft"],
  relatedConcepts: [
    "01-back-of-the-envelope-estimation",
    "12-caching-patterns-and-invalidation",
    "06-sql-vs-nosql",
    "31-system-design-interview-patterns",
  ],
  seniorDepth: {
    slug: "26-pastebin",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "Separate MySQL metadata from S3 blob content. Evaluate KGS vs random keys where random keys easily suffice at this scale, detail cache sizing calculations, and explain the background expiry worker. Trace the end to end read path through CDN, Redis, MySQL, and S3.",
      arch50:
        "Add private, unlisted, and burn after reading semantics, abuse prevention, and asynchronous analytics pipelines decoupled from the synchronous creation path, with a transactional outbox for reliable Kafka publication.",
      arch75:
        "Staff level: coordinate S3 lifecycle rules with worker cleanup routines, configure multi region read replicas, and implement reliable deletion propagation across global caches.",
    },
    preamble: {
      prompt:
        "Design a Pastebin style service where users paste text or code snippets and receive a short shareable URL",
      clarifyingQuestions: [
        {
          question:
            "Should the same content always map to the same URL, or does every paste get a unique key?",
          why: "Deduplication saves storage but alters privacy semantics. Pastebin assigns a fresh key per paste even when payloads are identical to prevent cross account metadata leaks.",
        },
        {
          question:
            "What expiration options do we support, and what happens to expired pastes?",
          why: "Expiration policies dictate background cleanup workers, Redis TTL alignment, CDN cache-control headers, and S3 lifecycle rules.",
        },
        {
          question: "Are private, unlisted, and burn after reading pastes in scope?",
          why: "Private pastes are owner only, require authenticated authorization, and must bypass public edge CDN caching. Unlisted pastes use secret URL access without authentication. Burn after reading requires atomic distributed locking and immediate destructive purging after the initial retrieval.",
        },
        {
          question: "What scale are we designing for?",
          why: "The capacity model assumes 1M new pastes per day, roughly 12 writes per second, 300 peak reads per second, and 10 GB of new text storage daily. Scale assumptions dictate component choices.",
        },
      ],
      inScope: [
        "Create, read, and delete paste APIs",
        "Key generation service delivering collision free 8 character Base62 keys",
        "Hybrid storage separating MySQL metadata from S3 content blobs",
        "Multi tier read caching utilizing edge CDN and Redis clusters",
        "Configurable expiration with background garbage collection",
        "Private owner only and unlisted pastes with IP rate limiting",
        "Asynchronous analytics pipelines via Kafka off the critical path",
      ],
      outOfScope: [
        "Client desktop and mobile applications",
        "Real time collaborative editing",
        "Full machine learning content moderation pipelines beyond asynchronous scanning queues",
      ],
      assumptions: [
        "1M new pastes per day and 5M reads per day, producing roughly 12 writes per second and 300 peak reads per second as the baseline traffic profile. The platform can scale beyond 10,000 read requests per second during larger viral spikes by expanding CDN and Redis capacity.",
        "Average paste size is 10 KB, with a maximum limit of 10 MB per paste",
        "99.99% read availability, with a separate target of under 100 ms p99 for typical cache served reads",
        "Managed cloud infrastructure including relational databases, object storage, and memory caches is acceptable",
        "Public pastes may be cached at the edge. Unlisted pastes use secret URL access without authentication. Private pastes are owner only, require authenticated authorization, bypass public edge caching, and use auth aware caching",
      ],
    },
    probes: [
      {
        question: "Why not store paste content directly in MySQL?",
        answer:
          "Pastes can reach up to 10 MB in size. At 1M pastes per day that produces 10 GB daily of raw blob data that bloats InnoDB buffer pools, slows backup procedures, and increases index scan costs. MySQL holds only compact 500 byte metadata records containing the key, expiry, user ID, visibility, idempotency scope, idempotency key, and S3 path. Content resides in S3 with 11 nines durability and native CDN caching compatibility. Compressing payloads with zstd before upload yields 3x to 10x savings on text content.",
        level: "senior",
      },
      {
        question:
          "How does the Key Generation Service avoid collisions without checking on every write?",
        answer:
          "The system pre allocates 8 character Base62 identifiers in batches from a theoretical key space of 62^8, which exceeds 218 trillion possible combinations. A database maintains unused_keys and used_keys tables. During paste creation, workers atomically pop an allocated batch from the pool. This avoids runtime collision checks and sequential IDs that expose creation volumes. Each application instance caches a batch of 1000 keys locally so short KGS database pauses do not block write traffic while the local batch remains available. At 12 writes per second, the key pool replenishes trivially.",
        level: "senior",
      },
      {
        question:
          "Walk through the read path and where each cache layer helps.",
        answer:
          "Read traffic flows from client to edge CDN, serving roughly 40% of anonymous public reads, then to Read Service and Redis cache, which absorbs roughly 85% of CDN misses. Cache misses fall back to MySQL metadata and S3 content. Redis keys use a TTL equal to min(paste_expiry_remaining, 3600s). Public pastes may use the edge cache, unlisted pastes bypass public edge caching and use the secret URL as the access control boundary, and private pastes require owner authentication and use an auth scoped Redis key. Burn after reading pastes bypass all caches. In aggregate, under 10% of total read requests reach MySQL and S3. At 300 peak reads/sec that produces approximately 30 origin hits per second, which fits within the database capacity assumption.",
        level: "senior",
      },
      {
        question:
          "How do you expire pastes reliably across MySQL, S3, and Redis?",
        answer:
          "A background cleanup worker runs hourly to query expired records from MySQL in manageable batches. For each expired batch, the worker marks records logically deleted and writes a paste deleted event to the MySQL outbox in the same transaction. After that transaction commits, the cleanup path deletes the underlying objects from S3, purges eligible metadata rows from MySQL, and evicts matching Redis keys. The Outbox Relay publishes the deletion event to Kafka for downstream analytics and cache invalidation. The Cache Invalidation Worker retries Redis invalidation when needed and purges public CDN objects for the deleted paste. S3 lifecycle policies target orphaned objects for deletion after six months. Origin metadata and expiration checks are authoritative immediately, while public CDN invalidation is asynchronous, so a bounded stale edge cache window can exist until the purge completes. A burn after reading paste uses the same deletion pipeline after its atomic consume claim, and if physical deletion fails after the claim, the consumed and deleted markers prevent another read while cleanup retries the storage deletion.",
        level: "senior",
      },
      {
        question: "Where does Kafka fit, and what stays synchronous?",
        answer:
          "Kafka remains decoupled from the synchronous creation flow. The create path validates input, retrieves a unique key from KGS, uploads the payload to S3, and commits the metadata plus a paste created outbox row in MySQL. The service then returns 201 Created with the shareable URL. The Outbox Relay publishes events to Kafka, which fans them out to ClickHouse analytics, view count batch workers, optional moderation scanners, and cache invalidation consumers. This removes the MySQL to Kafka dual write gap without adding Kafka latency to create requests. If consumer lag increases, user paste creation remains unaffected. Alert rules should trigger on consumer lag only if moderation backlog delays public discovery, never on create latency.",
        level: "staff",
      },
      {
        question: "What breaks first if traffic grows 10x?",
        answer:
          "At 10x baseline read scale, peak traffic reaches roughly 3,000 requests per second. S3 GET request cost and MySQL connection pool exhaustion on cache misses become primary bottlenecks well before write throughput reaches roughly 120 requests per second. Recommended mitigations include increasing CDN cache duration for popular permanent pastes, scaling Redis horizontally, and adding MySQL read replicas for metadata lookups. The design is also intended to grow toward the 10,000 plus read requests per second target with additional CDN and Redis capacity.",
        level: "senior",
      },
      {
        question: "What would you monitor, and what pages you at 2am?",
        answer:
          "Critical operational indicators include read p99 latency, create p99 latency, 5xx error percentages, CDN edge hit ratio, Redis hit ratio, KGS pool depth, and cleanup worker backlog. Engineers are paged when read p99 exceeds 200 ms for 5 minutes, 5xx errors exceed 0.1%, or unused_keys fall below 10K. Immediate remediation begins with CDN and Redis health validation before inspecting MySQL connection limits. A cleanup worker backlog exceeding 100K rows indicates that expiration delays are becoming visible to users.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: MVP monolith in a single region",
        description:
          "A unified service handles creation and retrieval. MySQL stores metadata, while S3 stores paste content. Caching tiers are omitted initially, and key generation operates directly from a database table, providing an economical starting point.",
        components: [
          "Monolithic application (write and read handlers)",
          "MySQL database (metadata and key pool)",
          "Amazon S3 (paste content storage)",
          "Hourly cleanup cron job",
        ],
        trigger:
          "Read p99 exceeds 100 ms or MySQL CPU sustains above 70% during peak read periods",
      },
      {
        phase: "Phase 2: Layered CDN and Redis caching (scaling to 1M pastes per day)",
        description:
          "Split write and read microservices into dedicated tiers. Add Redis cache aside for popular reads and deploy CloudFront CDN for public pastes. KGS becomes an independent service with in memory key caches, while Kafka processes analytics asynchronously.",
        components: [
          "CloudFront CDN for public read acceleration",
          "Redis Cluster for cache aside reads",
          "Dedicated Write and Read microservices",
          "KGS with local memory batching",
          "Kafka event bus for analytics workers",
        ],
        trigger:
          "Origin hit rate exceeds 50% of read traffic, or Redis experiences memory pressure from viral pastes",
      },
      {
        phase: "Phase 3: Multi region deployment for global latency and disaster recovery",
        description:
          "GeoDNS routes user traffic to the nearest geographic region. S3 cross region replication provides object availability in the secondary region. MySQL metadata is asynchronously replicated to the secondary region, with controlled promotion during regional failover. Local MySQL replicas serve regional reads, while writes remain pinned to the primary region to avoid metadata write conflicts. Global CDN PoPs serve as the primary caching boundary.",
        components: [
          "Multi region infrastructure with active passive writes",
          "S3 cross region replication for object durability",
          "GeoDNS and regional API gateways",
          "Regional Redis clusters and global CDN PoPs",
          "Asynchronous MySQL metadata replication with controlled secondary promotion",
          "Disaster recovery runbook targeting RPO under 1 minute and RTO under 15 minutes",
        ],
        trigger:
          "International users experience time to first byte exceeding 200 ms, or regulatory compliance and regional outage risks mandate geographic distribution",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Read paste p99 latency",
          target: "< 100 ms",
          rationale:
            "Nonfunctional requirements dictate paste retrieval under 100 ms, where CDN and Redis together absorb over 90% of reads without origin round trips",
        },
        {
          metric: "Create paste p99 latency",
          target: "< 300 ms",
          rationale:
            "Creation includes KGS key retrieval, S3 upload, and MySQL metadata and outbox insertion for typical payload sizes. Kafka remains decoupled from the synchronous path",
        },
        {
          metric: "Read availability",
          target: "99.99%",
          rationale:
            "Read traffic represents 5x write volume at 5M operations per day, making read availability essential to system utility",
        },
        {
          metric: "Data durability (committed pastes)",
          target: "11 nines target object durability in S3 for content, with synchronous replica pairing for MySQL metadata",
          rationale:
            "Pastes should remain durable until their configured expiration timestamp, using S3 object durability, replicated MySQL metadata, and checksum verification",
        },
        {
          metric: "Cleanup lag (expired records or objects pending deletion)",
          target: "< 1 hour past expires_at",
          rationale:
            "Cleanup workers execute on an hourly cadence, triggering operational alerts if uncollected records exceed 100K rows or roughly 10 GB of stale storage per day. Read paths enforce expiration before cleanup, so cleanup lag does not imply that expired content remains user visible",
        },
      ],
      incidents: [
        {
          scenario: "Viral paste drives 10x read spike (~3000 requests per second)",
          detection: "CDN origin miss rate spikes, or Redis triggers hot key QPS alerts on paste:{key}",
          mitigation:
            "Extend CDN edge TTL for the targeted paste, pin the object in Redis with an extended duration, and enforce per IP rate limits on origin fallback requests",
        },
        {
          scenario: "Key Generation Service pool exhausted",
          detection: "Unused key counts fall below 10K, or elevated HTTP 503 errors occur on POST /pastes",
          mitigation:
            "Execute an emergency key batch generation procedure, serve requests from local application server caches holding 1000 keys each, and page the on call engineer",
        },
        {
          scenario: "S3 unavailable in primary region",
          detection: "S3 returns 5xx status codes on PUT or GET calls, resulting in elevated paste creation errors",
          mitigation:
            "Serve read traffic from Redis cache where available, buffer pending creates with exponential backoff retries, and fail over to the secondary S3 replica region",
        },
        {
          scenario: "Cleanup worker stalled",
          detection: "Expired but not deleted metrics increase steadily, and storage consumption exceeds the 10 GB per day baseline",
          mitigation:
            "Scale cleanup worker concurrency, trigger catch up batch routines, and verify that the S3 lifecycle rule functions as an active safety backstop",
        },
      ],
      costDrivers: [
        "S3 storage: 10 GB daily new content, producing 3.65 TB cumulative yearly volume before lifecycle expiration",
        "CDN egress bandwidth: represents the primary cost driver because more than 40% of 5M daily reads are served from edge PoPs",
        "S3 GET requests: approximately 9% of 5M daily reads (~450K requests daily) miss both CDN and Redis to query origin S3",
        "Redis memory: dedicated hot paste cache storing ~10 KB average payloads across the active working set",
      ],
      multiRegion:
        "Begin with a single primary region using multi AZ deployments for MySQL and S3, then deploy global CDN PoPs before adding multi region compute. Transition to an active passive multi region topology when time to first byte SLOs fail for international users, while keeping write operations pinned to the primary region. Asynchronous MySQL metadata replication and S3 cross region replication provide recoverable data in the secondary region, while controlled promotion handles regional failover. Redis data is treated as rebuildable cache state after a regional failover. Keeping writes pinned to one region also avoids key pool coordination conflicts.",
    },
  },
  title: "Design Pastebin",
  order: 26,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Start by asking your interviewer about paste creation, raw text viewing, and expiration defaults. This problem is simpler than a full URL shortener, so confirm functional scope before introducing complex components.
          </p>
          <ul>
            <li><strong>Create paste</strong>: Submit text content and receive a unique short URL</li>
            <li><strong>Read paste</strong>: Retrieve and view the paste using its shareable URL</li>
            <li><strong>Expiration</strong>: Support configurable duration including 10 minutes, 1 hour, 1 day, 1 week, or permanent retention</li>
            <li><strong>Syntax highlighting</strong>: Support automatic or user selected programming languages</li>
            <li><strong>Unlisted pastes</strong>: Restrict discovery to clients possessing the secret URL</li>
            <li><strong>Private pastes</strong>: Restrict access to the authenticated owner. Private cache entries are scoped to the owner and are never publicly edge cached.</li>
            <li><strong>User accounts</strong>: Allow authenticated users to view, manage, and delete their saved pastes</li>
            <li><strong>Raw view</strong>: Provide plain text retrieval without HTML formatting or styling</li>
            <li><strong>Paste size limit</strong>: Enforce a strict payload ceiling of 10 MB per paste</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Nonfunctional Requirements",
      icon: "◈",
      content: (
        <>
          <p>
            Interviewers focus primarily on read latency for popular pastes in this design. The 5:1 read to write ratio justifies a dedicated caching layer in front of object storage, following the caching patterns demonstrated in{" "}
            <Link prefetch={false} href="/system-design/problems/01-url-shortener" className="content-internal-link">
              URL Shortener
            </Link>{" "}
            at an accessible operational scale.
          </p>
          <ul>
            <li><strong>High Availability</strong>: Deliver 99.99% uptime for the read path because paste viewing represents the core user experience</li>
            <li><strong>Low Latency</strong>: Ensure paste retrieval returns in under 100 ms at p99</li>
            <li><strong>Read Heavy</strong>: Support a read to write ratio of approximately 5:1</li>
            <li><strong>Scalability</strong>: Handle millions of stored pastes and scale beyond 10,000 read requests per second during peak viral traffic</li>
            <li><strong>Durability</strong>: Target durable committed paste content until its scheduled expiration, with S3 durability and replicated MySQL metadata</li>
            <li><strong>Unique URLs</strong>: Guarantee zero collisions across generated paste identifiers</li>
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
          <p>
            New pastes per day and average paste payload sizes determine the primary storage and cache requirements. These values provide the baseline numbers for sizing.
          </p>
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
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In an interview setting, this system represents a read heavy key value architecture where MySQL metadata, S3 blob storage, and a Redis cache tier satisfy requirements.
            </p>
          </div>
          <p>
            Walk your interviewer through the system by traffic type. On the create path, the service generates a short key, stores metadata in MySQL, and writes content to S3. On the read path, where the vast majority of traffic lands, requests query CloudFront CDN, then Redis cache, and fall back to MySQL and S3 only on a cache miss. Time to live settings and background workers clean up expired pastes without requiring blocking full table scans.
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
          <section>
            <h3>CDN (CloudFront / Fastly)</h3>
            <p>Key generation, object storage, and read caching paths are straightforward. This keeps the design lean and cost effective.</p>
            <p>
              Paste reads are globally distributed and content is immutable once created. The CDN caches rendered HTML and raw text pages at edge locations using the paste URL path as the cache key, applying a time to live of min(expiry_remaining, 24 hours) for expiring pastes and 7 days for permanent pastes.
            </p>
          </section>

          <section>
            <h3>API Gateway</h3>
            <p>
              The API gateway centralizes authentication, rate limiting, and request routing before traffic reaches internal services. It enforces token bucket rate limiting by client IP, allowing 10 pastes per hour for anonymous users and 100 pastes per hour for authenticated accounts. Anonymous creation requests require a CAPTCHA challenge during burst traffic, while the gateway handles SSL termination and uniform request validation.
            </p>
          </section>

          <section>
            <h3>Key Generation Service (KGS)</h3>
            <p>
              At Pastebin scale, random key generation often suffices, whereas a dedicated Key Generation Service becomes necessary when write throughput increases, as explored in{" "}
              <Link prefetch={false} href="/system-design/problems/01-url-shortener" className="content-internal-link">
                URL Shortener
              </Link>
              .
            </p>
            <p>
              The Key Generation Service pre allocates 8 character Base62 identifiers in batches from a theoretical space of 218 trillion keys, persisting them in a dedicated key pool database partitioned into <code>unused_keys</code> and <code>used_keys</code> tables. During paste creation, application workers atomically pop a preallocated batch of keys from memory. This approach eliminates runtime collision checks, generates non sequential identifiers that make enumeration impractical, and maintains submillisecond key allocation times while local batches remain available.
            </p>
          </section>

          <section>
            <h3>Write Service</h3>
            <p>
              The write path must remain durable and idempotent. The Write Service receives the paste payload, expiration policy, syntax language, visibility, and idempotency key, acquires a pregenerated unique key from the local KGS buffer, and uploads the compressed body to S3 under <code>s3://pastebin-content/{"{key_prefix}"}/{"{key}"}</code>. Once the S3 upload succeeds, it commits the metadata record and a paste created row to the MySQL outbox in the same transaction. The API returns 201 Created after the database commit. If the database transaction fails after the S3 upload, the object is treated as an orphan candidate and cleaned by the lifecycle worker or retry path. For authenticated users, the idempotency key is scoped to the user so retries return the original result without creating a second paste. The server derives idempotency_scope from the authenticated user or anonymous request principal. Anonymous requests that need retry safety therefore use a stable request principal together with the idempotency key.
            </p>
          </section>

          <section>
            <h3>Read Service</h3>
            <p>
              The read path is the latency critical workflow that demands multi tier caching. The Read Service resolves visibility before serving a cached document. Public and unlisted requests use the standard Redis key. Private requests require owner authorization and use an auth aware Redis key. On a cache miss, the service queries MySQL to confirm that the paste exists, verifies authorization when the paste is private, and checks that it has not expired. Burn after reading pastes bypass all caches and use an atomic MySQL consume claim so only one request can obtain the right to read the content. For a standard paste, the service fetches compressed content from S3 and asynchronously warms Redis with a time to live of min(paste expiry, 1 hour) before returning the content with syntax highlighting.
            </p>
          </section>

          <section>
            <h3>Safe Rendering and Raw Content</h3>
            <p>
              Rendered paste pages must HTML escape user supplied content and use a strict Content Security Policy so pasted code cannot become stored cross site scripting. Raw responses should use <code>text/plain</code> with MIME sniffing disabled. Syntax highlighting must operate on escaped text and never execute the pasted content.
            </p>
          </section>

          <section>
            <h3>Content Storage: S3 vs Database</h3>
            <p>
              Large pastes are stored in S3, while compact metadata stays in MySQL for fast indexed key lookups. Paste bodies reach up to 10 MB, making them ill suited for relational database storage where large text blobs bloat buffer pools, degrade index traversal, and complicate backup schedules. Amazon S3 provides 11 nines durability and cost effective object storage, allowing MySQL to retain only compact 500 byte metadata records that index cleanly. Compressing text payloads with zstd prior to S3 upload yields 3x to 10x storage reduction and significantly curtails bandwidth expenses.
            </p>
          </section>

          <section>
            <h3>Cleanup Worker</h3>
            <p>
              Background workers pull expired records and report completion without blocking user traffic. A background cleanup worker runs on an hourly schedule to query expired records from MySQL in manageable batches. For each expired batch, the worker marks records expired when needed, deletes the underlying objects from S3, purges eligible metadata rows from MySQL, evicts matching keys from Redis, and writes a <code>paste-deleted</code> event to the MySQL outbox. The Outbox Relay then publishes that event to Kafka for downstream analytics and cache invalidation. The delete path immediately invalidates Redis entries after the MySQL transaction and publishes the deletion through the outbox. The Cache Invalidation Worker retries Redis invalidation when needed and purges public CDN objects. Origin metadata and expiration checks are authoritative immediately, while public CDN invalidation is asynchronous, so a bounded stale edge cache window can exist until the purge completes. A burn after reading paste uses the same deletion pipeline after its atomic consume claim, and if physical deletion fails after the claim, the consumed marker prevents another read while cleanup retries the storage deletion.
            </p>
          </section>

          <section>
            <h3>Analytics Worker</h3>
            <p>
              Analytics runs on a separate SLA from the hot path. The Analytics Worker consumes <code>paste-created</code> and <code>paste-viewed</code> events from Kafka and executes periodic micro batch inserts into ClickHouse. The View Count Batch Updater applies idempotent aggregate deltas to MySQL and updates or invalidates affected Redis entries after successful commits so cached view counts converge. This keeps view counts and trending metrics eventually consistent without imposing latency penalties or database write contention on the primary read path.
            </p>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              The event bus decouples producers from consumers and buffers traffic spikes across downstream subsystems. Database state changes use a transactional outbox so Kafka publication does not depend on a second non atomic write.
            </p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
            <h3>Service Interface (TypeScript)</h3>
            <p>Create, read, and delete endpoints form the core API surface. Strong typing and explicit expiration controls keep the contract clear.</p>
            <p>Typed contract defining paste lifecycle operations, payload schemas, and client responses:</p>
            <CodeBlock language="typescript" code={pastebinApiInterface} />
          </section>
          <section>
            <h3>Create Paste</h3>
            <p>HTTP POST endpoint for uploading text payloads with optional expiration and privacy settings. Creating a private paste requires the authenticated owner&apos;s identity.</p>
            <CodeBlock language="http" code={createPasteExample} />
          </section>
          <section>
            <h3>Read Paste</h3>
            <p>HTTP GET endpoint for retrieving paste content, metadata, and view metrics by key:</p>
            <CodeBlock language="http" code={readPasteExample} />
          </section>
          <section>
            <h3>Delete Paste</h3>
            <p>HTTP DELETE endpoint requiring bearer token authentication to logically delete a paste and begin asynchronous storage and cache cleanup:</p>
            <CodeBlock language="http" code={deletePasteExample} />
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
            <p>Structured metadata resides in MySQL for transactional lookups. Raw text payloads are persisted in S3 object storage and served through a multi layer Redis cache.</p>
            <p>Relational schema storing indexed metadata, user associations, and expiration timestamps:</p>
            <CodeBlock language="sql" code={pasteSchema} />
          </section>
          <section>
            <h3>S3: Paste Content</h3>
            <p>Object storage key prefixing and storage class configuration for compressed paste bodies:</p>
            <CodeBlock language="yaml" code={s3StorageLayout} />
          </section>
          <section>
            <h3>Redis Cache</h3>
            <p>In memory cache aside hash structure storing active paste payloads and TTL bounds:</p>
            <CodeBlock language="redis" code={redisCacheLayout} />
          </section>
          <section>
            <h3>KGS: Key Pool</h3>
            <p>Relational schema supporting atomic key preallocation and assignment tracking. Idempotency scope is derived server side from the authenticated user or the anonymous request principal so retries remain isolated between callers.</p>
            <p>
              At approximately 12 writes per second, a Key Generation Service is optional because cryptographically random 8 character Base62 keys with a Bloom filter precheck and MySQL UNIQUE constraint easily suffice. The service is included here because it mirrors{" "}
              <Link prefetch={false} href="/system-design/problems/01-url-shortener" className="content-internal-link">
                URL Shortener
              </Link>{" "}
              and eliminates collision retries under higher write traffic.
            </p>
            <CodeBlock language="sql" code={kgsSchema} />
          </section>
          <section>
            <h3>Transactional Outbox</h3>
            <p>Reliable event publication that closes the database to Kafka dual write gap.</p>
            <CodeBlock language="sql" code={outboxSchema} />
            <FlowList items={[
              { title: "Commit", children: "Commit paste metadata and the outbox row in one MySQL transaction." },
              { title: "Publish", children: <>The Outbox Relay publishes the event to Kafka with <code>event_id</code>.</> },
              { title: "Retry", children: "The relay retries until Kafka acknowledges publication." },
              { title: "Deduplicate", children: <>Consumers deduplicate by <code>event_id</code> so retries do not duplicate effects.</> },
            ]} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <p>Topic partition strategies and consumer group bindings for asynchronous event fan out:</p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
            { concern: "S3 unavailable", solution: "Use cached reads where available, retry writes, and fail over reads to the secondary S3 region" },
            { concern: "MySQL failure", solution: "Promote the standby replica to primary and route reads to remaining replicas" },
            { concern: "KGS failure", solution: "Application servers serve from local in memory buffers containing 1000 keys each" },
            { concern: "Expired paste served", solution: "Enforce expires_at on origin reads and align Redis TTL with expiration" },
            { concern: "Content corruption", solution: "Cryptographic SHA 256 checksum stored in metadata and validated on read" },
            { concern: "Duplicate key", solution: "KGS preallocation uniqueness backed by database primary key constraints" },
            { concern: "Lost Kafka event", solution: "Commit metadata and the outbox row atomically, then relay to Kafka with retries and event ID deduplication" },
            { concern: "Stale CDN or Redis cache after delete", solution: "Mark the paste deleted and write the deletion event in the MySQL transaction, then invalidate Redis immediately and publish through the outbox so cache invalidation and public CDN purge can be retried. Origin metadata remains authoritative, and a bounded stale CDN edge window can exist until invalidation completes" },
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
            <h3>Related Problems</h3>
            <p>Operational safeguards for viral paste spikes, background garbage collection, and defensive security measures. These areas connect directly to the related systems and patterns below.</p>
            <p>
              Key generation and read heavy caching overlap with{" "}
              <Link prefetch={false} href="/system-design/problems/01-url-shortener" className="content-internal-link">
                URL Shortener
              </Link>
              . Object storage patterns match{" "}
              <Link prefetch={false} href="/system-design/problems/25-dropbox-google-drive" className="content-internal-link">
                Dropbox or Google Drive
              </Link>{" "}
              at a simpler scale. Foundational caching patterns connect to{" "}
              <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">
                Caching Patterns and Invalidation
              </Link>
              .
            </p>
          </section>

          <section>
            <h3>Abuse Prevention</h3>
            <p>
              Defensive controls combine IP based token bucket rate limiting with automated CAPTCHA challenges on burst creation attempts. Incoming paste content undergoes asynchronous machine learning scans to detect phishing URLs, malware payloads, and credentials, while size constraints restrict anonymous pastes to 512 KB and authenticated uploads to a maximum of 10 MB.
            </p>
          </section>
          <section>
            <h3>Analytics</h3>
            <p>
              View counts are eventually consistent. The Read Service buffers view events for Kafka, and the batch updater applies aggregate deltas to MySQL in batches to minimize write pressure during viral traffic surges. Consumers deduplicate repeated event IDs before applying the deltas. A Read Service or process failure can lose events that remain only in memory, so the displayed count can temporarily undercount views until reconciliation. The displayed count is therefore an operational metric rather than an authoritative ledger of every read. These event streams also feed operational dashboards that visualize trending pastes, geographic readership patterns, and programming language popularity distributions.
            </p>
          </section>
          <section>
            <h3>Burn After Reading</h3>
            <p>
              Burn after reading pastes enforce single view consumption by claiming the paste exactly once before allowing it to be served. The Read Service bypasses CDN and Redis, fetches the content from S3, and then executes a conditional MySQL transaction such as <code>UPDATE pastes SET consumed_at = NOW(), deleted_at = NOW() WHERE paste_key = ? AND consumed_at IS NULL AND deleted_at IS NULL</code> while inserting the corresponding <code>paste-deleted</code> outbox event. Only the request that successfully changes one row may return the fetched content. A losing concurrent request receives a not found or already consumed response. Physical S3 deletion and cache invalidation happen asynchronously after the transaction commits. If the process fails after the consume claim, the consumed and deleted markers still prevent another read, and cleanup retries the physical deletion. A Redis lock or Lua script may be used as an optimization for contention, but MySQL provides the authoritative single consume decision.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25 minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip multi region and deep scale mechanics unless interviewing for staff roles.</p>
                <ul className="minute-cut-list">
                  <li>Functional requirements, nonfunctional requirements, and the 5:1 read ratio (3 min)</li>
                  <li>Separating MySQL metadata from S3 blob content (6 min)</li>
                  <li>Key generation strategies at this operational scale (5 min)</li>
                  <li>Four tier read path traversing CDN, Redis, MySQL, and S3 (7 min)</li>
                  <li>Time to live expiration without expensive table sweep jobs (4 min)</li>
                </ul>
              </li>
              <li>Compare the design to a URL shortener while emphasizing whether content addressable keys or random identifiers should be used, clarifying whether identical content maps to the same URL.</li>
              <li>Explain the read heavy ratio where reads outnumber writes by 5:1, and layer caching patterns on hot pastes across edge CDN nodes and Redis memory clusters.</li>
              <li>Detail expiration time to live mechanisms and asynchronous garbage collection of expired content from object storage and the relational metadata store.</li>
              <li>Discuss syntax highlighting as an asynchronous processing step rather than blocking the synchronous creation response.</li>
              <li>Describe content moderation workflows for malware and spam detection through an asynchronous queue. Flagged public pastes can be quarantined or removed after creation, and moderation can run before any optional search or discovery indexing.</li>
              <li>Avoid the common pitfall of storing paste bodies directly in the relational database, because large text belongs in S3 blob storage with only a lightweight metadata row in MySQL.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Tradeoffs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Storage Architecture: MySQL + S3 vs Pure NoSQL</h3>
            <p>Key architectural decisions center on blob storage partitioning and garbage collection cadence for expired content.</p>
            <p>Evaluating relational metadata pairing against single store NoSQL architectures:</p>
            <ContentTable
              headers={["Option", "Advantages", "Drawbacks"]}
              rows={[
                {
                  option: "MySQL (metadata) + S3 (content) [Selected]",
                  advantages: "S3 provides 11 nines durability, cost effective storage, and native CDN caching compatibility. MySQL provides ACID transactions for metadata, indexed key lookups, and clear lifecycle queries.",
                  drawbacks: "Paste content reaches up to 10 MB, whereas relational database rows are not optimized for large text blobs, so the two stores must be coordinated.",
                },
                {
                  option: "Cassandra for both metadata and content",
                  advantages: "Eliminates single points of failure with native peer to peer replication.",
                  drawbacks: "2 GB maximum cell ceiling. TTL is available on column writes, but generated tombstones and compaction can degrade read performance. Does not manage the lifecycle of external S3 objects.",
                },
                {
                  option: "DynamoDB + S3",
                  advantages: "Fully managed infrastructure with automated capacity scaling.",
                  drawbacks: "Cloud vendor lock-in and higher request and indexing costs at high read volume.",
                },
              ]}
            />
            <p>MySQL plus S3 delivers the optimal balance of transactional metadata integrity and cost effective blob storage.</p>
          </section>
          <section>
            <h3>Expiry Implementation</h3>
            <p>Comparing scheduled database triggers, NoSQL cell TTLs, and asynchronous lifecycle workers:</p>
            <ContentTable
              headers={["Option", "Advantages", "Drawbacks"]}
              rows={[
                {
                  option: "MySQL Scheduled Events",
                  advantages: "Operates without external infrastructure and runs within database transactions.",
                  drawbacks: "Fails to purge S3 objects and degrades performance during burst expirations.",
                },
                {
                  option: "Cassandra TTL",
                  advantages: "Requires zero application tier cleanup logic.",
                  drawbacks: "Generates tombstones that cause read performance degradation and does not clean S3 objects.",
                },
                {
                  option: "Background Worker + S3 Lifecycle Policy [Selected]",
                  advantages: "An hourly background worker deletes matching database rows, S3 objects, and Redis cache entries in manageable transactional batches. Amazon S3 Lifecycle rules target an orphan cleanup prefix or tag and serve as a safety net after six months.",
                  drawbacks: "Expired database rows and orphaned objects can remain until cleanup runs, but read paths enforce expiration immediately.",
                },
              ]}
            />
          </section>
          <section>
            <h3>Read Path Optimization</h3>
            <p>Multi tier caching efficiency across edge CDN, in memory Redis, and origin storage tiers:</p>
            <p>The standard read path goes from Client to CDN, with an edge hit around 40%, then Redis, hitting around 85%, and finally MySQL metadata and S3 content.</p>
            <ContentTable
              headers={["Paste Visibility", "Cache Policy"]}
              rows={[
                { pasteVisibility: "Public pastes", cachePolicy: "CloudFront CDN caches rendered HTML and raw text pages" },
                { pasteVisibility: "Unlisted pastes", cachePolicy: "Bypass public edge CDN and cache in Redis because access is controlled by the secret URL" },
                { pasteVisibility: "Private pastes", cachePolicy: "Require authentication, bypass public edge CDN, and use an auth aware Redis key" },
                { pasteVisibility: "Burn after reading pastes", cachePolicy: "Strictly bypass all caches to enforce single view semantics" },
              ]}
            />
            <Formula>{String.raw`\mathrm{origin\ share} = (1 - 0.40) \times (1 - 0.85) = 0.09 = 9\%`}</Formula>
            <p>The CDN edge tier serves approximately 40% of total read traffic, Redis absorbs approximately 85% of remaining requests, and MySQL plus S3 handles approximately 9%. Under 10% of total read requests reach origin storage.</p>
          </section>
          <section>
            <h3>Deduplication: Same Content, Same URL?</h3>
            <p>
              Pastebin deliberately avoids content based deduplication because the storage savings for lightweight text snippets are negligible and do not justify the added architectural complexity. Furthermore, assigning unique cryptographic identifiers to identical content preserves user privacy expectations and prevents cross account enumeration leaks that arise when deduplication is enforced across tenants.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
