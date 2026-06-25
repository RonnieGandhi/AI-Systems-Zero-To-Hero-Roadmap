import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Total stored objects", calculation: "Given (assumption documented in value)", value: "100+ trillion (S3-scale)" },
  { metric: "Total storage", calculation: "Given (assumption documented in value)", value: "Exabytes" },
  { metric: "Requests / sec (global)", calculation: "From Requests / day ÷ 86400 (+ peak factor in value)", value: "100M+" },
  { metric: "Avg object size", calculation: "Given (typical workload assumption)", value: "100 KB (highly variable)" },
  { metric: "Metadata per object", calculation: "Given", value: "~1 KB" },
  { metric: "Metadata storage", calculation: "100T × 1KB", value: "100 PB" },
  { metric: "Write throughput", calculation: "Given (assumption documented in value)", value: "10M objects/sec" },
  { metric: "Replication factor", calculation: "Given (assumption documented in value)", value: "3 (cross-AZ) + erasure coding for cold" },
];



const kafkaEventDesign = `Topic: blob_storage_s3-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "blob_storage_s3-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: blob_storage_s3-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Blob Storage System (like S3): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "87-blob-storage-s3",
  category: "storage",
  difficulty: "hard",
  companies: ["AWS","Google","Microsoft","Backblaze"],
  relatedConcepts: ["21-storage-types-block-file-object","24-distributed-file-systems-gfs-hdfs","27-merkle-tree","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "87-blob-storage-s3",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch50": "Show domain depth beyond the baseline: async pipelines, consistency semantics, and operational SLOs.",
    "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  "preamble": {
    "prompt": "Design Blob Storage System (like S3).",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Object metadata store, Erasure coding vs replication, Multipart upload?",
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
      "Object metadata store",
      "Erasure coding vs replication",
      "Multipart upload",
      "Garbage collection",
      "Pre-signed URLs",
      "Consistency model (strong read-after-write)"
    ],
    "outOfScope": [
      "Client desktop/mobile app implementation",
      "End-user file preview rendering for every format",
      "Building raw block storage hardware"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for blob storage s3 in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Object metadata store?",
      "answer": "Object metadata store: When designing object metadata store in blob storage s3, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare object metadata store to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design erasure coding vs replication?",
      "answer": "erasure coding vs replication: shard by tenant_id or hash(key); virtual nodes for even spread. RF=3, W=2 R=2 for strong quorum reads. Active-passive multi-region first; active-active needs conflict strategy. Automate failover with health checks + DNS/connection drain. State RPO/RTO explicitly in the design review.",
      "level": "senior"
    },
    {
      "question": "How would you design multipart upload?",
      "answer": "multipart upload: immutable objects by key; multipart for large files. Pre-signed URLs for direct upload. Erasure coding for durability.",
      "level": "senior"
    },
    {
      "question": "How would you design garbage collection?",
      "answer": "garbage collection: When designing garbage collection in blob storage s3, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare garbage collection to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design pre-signed URLs?",
      "answer": "pre-signed URLs: When designing pre-signed urls in blob storage s3, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare pre-signed urls to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core blob storage s3 flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Blob Storage System (like S3)",
  order: 87,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li>Upload objects (blobs) of any size (1 byte to 5 TB) via PUT</li>
          <li>Download objects via GET with support for range requests (partial downloads)</li>
          <li>Delete objects (immediate metadata removal, lazy storage reclamation)</li>
          <li>List objects in a bucket with prefix filtering and pagination</li>
          <li>Multipart upload: upload large objects in parts, assemble on completion</li>
          <li>Versioning: maintain multiple versions of the same object key</li>
          <li>Object metadata: custom key-value headers, content-type, content-encoding</li>
          <li>Access control: per-bucket and per-object ACLs, IAM policies</li>
          <li>Pre-signed URLs: generate time-limited URLs for upload/download without credentials</li>
          <li>Lifecycle policies: auto-transition to cheaper storage tiers, auto-delete after N days</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Durability</strong>: 99.999999999% (11 nines): virtually never lose data</li>
          <li><strong>Availability</strong>: 99.99% for reads, 99.9% for writes</li>
          <li><strong>Scalability</strong>: Exabytes of storage, millions of objects per bucket</li>
          <li><strong>Throughput</strong>: 100K+ requests/sec per bucket, multi-Gbps per object</li>
          <li><strong>Consistency</strong>: Strong read-after-write consistency</li>
          <li><strong>Low Latency</strong>: First-byte in &lt; 100ms for most objects</li>
          <li><strong>Cost Efficiency</strong>: Tiered storage (hot, warm, cold, archive)</li>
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
        <>
          <p><em>S3-style blob storage with Object Service, Placement Service, Metadata Store (KV DB), and replicated Data Nodes. Write path streams data to primary node which replicates, then metadata is written last for strong consistency.</em></p>
          <AsciiDiagram diagram={architectureAscii} />
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Write Path (PUT Object)</h3>
            <ol>
              <li>Client → API Gateway → Object Service (authenticates + authorizes)</li>
              <li>If object &gt; 5GB → require multipart upload</li>
              <li>Object Service asks Placement Service: "Where to store 3 replicas?"</li>
              <li>Object Service streams data to primary data node</li>
              <li>Primary replicates to secondary nodes (chain replication)</li>
              <li>After all 3 replicas written + checksums verified: write metadata</li>
              <li>Metadata write is LAST step → ensures strong read-after-write consistency</li>
            </ol>
          </section>

          <section>
            <h3>Read Path (GET Object)</h3>
            <ol>
              <li>Client → API Gateway → Object Service</li>
              <li>Object Service queries Metadata Store with (bucket, key)</li>
              <li>Gets data locations: <code>[{"{dn-17, vol-3, offset-4096}"}, ...]</code></li>
              <li>Selects closest/healthiest data node</li>
              <li>Streams data directly from data node to client</li>
              <li>Verifies checksum on the fly</li>
              <li>If checksum mismatch → try next replica + trigger repair</li>
            </ol>
            <p>Optimization for small objects (&lt; 256 KB): cache in Redis/in-memory. For large objects: range requests for parallel download.</p>
          </section>

          <section>
            <h3>Data Node: Block Format</h3>
            <p>Storage is organized as an <strong>append-only volume file</strong> (log-structured). Volume file contains fixed-size 64 MB blocks appended sequentially. Objects ≥ 64 MB span multiple blocks. Multiple small objects are packed into a single 64 MB block to avoid wasted space. An in-memory block index maps object_id → (volume_id, block_offset, length) for O(1) random access. Deletion is soft-delete (remove index entry); compaction reclaims space.</p>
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
            <CodeBlock language="text" code={`# Object operations
PUT    /{bucket}/{key}                    → Upload object
GET    /{bucket}/{key}                    → Download object
HEAD   /{bucket}/{key}                    → Get object metadata
DELETE /{bucket}/{key}                    → Delete object
GET    /{bucket}/{key}?versionId={v}      → Get specific version

# Multipart upload
POST   /{bucket}/{key}?uploads           → Initiate multipart upload
PUT    /{bucket}/{key}?partNumber={n}&uploadId={id}  → Upload part
POST   /{bucket}/{key}?uploadId={id}     → Complete multipart upload

# Bucket operations
PUT    /{bucket}                          → Create bucket
DELETE /{bucket}                          → Delete bucket (must be empty)
GET    /{bucket}?list-type=2              → List objects

# Pre-signed URLs
POST   /api/presign
  { "method": "PUT", "bucket": "my-bucket", "key": "photo.jpg", "expires": 3600 }
  → Returns: "https://s3.example.com/my-bucket/photo.jpg?X-Sig=xxx&X-Expires=3600"`} />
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
            <h3>Metadata Store (FoundationDB / DynamoDB)</h3>
            <CodeBlock language="json" code={`Primary key: (bucket_name, object_key, version_id)
{
  "bucket": "my-photos",
  "key": "2026/march/sunset.jpg",
  "version_id": "v_abc123",
  "is_latest": true,
  "size": 2457600,
  "etag": "\\"d41d8cd98f00b204e9800998ecf8427e\\"",
  "content_type": "image/jpeg",
  "storage_class": "STANDARD",
  "checksum_sha256": "abc123...",
  "data_locations": [
    {"node_id": "dn-17", "volume_id": "vol-3", "offset": 4096, "length": 2457600},
    {"node_id": "dn-42", "volume_id": "vol-1", "offset": 8192, "length": 2457600},
    {"node_id": "dn-63", "volume_id": "vol-7", "offset": 2048, "length": 2457600}
  ],
  "custom_metadata": { "x-amz-meta-photographer": "Alice" },
  "delete_marker": false,
  "created_at": "2026-03-14T10:00:00Z"
}`} />
          </section>
          <section>
            <h3>Bucket Metadata</h3>
            <CodeBlock language="sql" code={`CREATE TABLE buckets (
    bucket_name     TEXT PRIMARY KEY,
    owner_id        UUID NOT NULL,
    region          TEXT NOT NULL,
    versioning      TEXT DEFAULT 'disabled',
    storage_class   TEXT DEFAULT 'STANDARD',
    lifecycle_rules JSONB,
    cors_config     JSONB,
    policy          JSONB,
    created_at      TIMESTAMPTZ DEFAULT NOW()
);`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <section>
            <h3>How 11-Nines Durability Is Achieved</h3>
            <ol>
              <li><strong>3× replication across AZs</strong>: Probability of all 3 AZs failing simultaneously ~10^-9</li>
              <li><strong>Checksums at every layer</strong>: Object-level SHA-256, block-level checksum, network checksum (TCP + TLS). Verified on every read → detect bit-rot.</li>
              <li><strong>Background scrubbing</strong>: Weekly comparison of all replica checksums. Any mismatch → re-replicate from healthy replica.</li>
              <li><strong>Rebuild on failure</strong>: Placement Service detects via heartbeat, triggers re-replication. Throttled at 100 MB/s per node.</li>
              <li><strong>Erasure coding for cold data</strong>: RS(10,4): lose 4 fragments, still recoverable. 1.4× overhead vs 3× for replication.</li>
              <li><strong>Cross-region replication</strong> (optional): Asynchronous replication to another region.</li>
            </ol>
          </section>

          <section>
            <h3>Strong Read-After-Write Consistency</h3>
            <p>Pre-2020 S3 had eventual consistency: PUT → 200 OK → GET might return 404. How S3 achieved strong consistency: PUT writes data to storage nodes FIRST, then writes metadata atomically with version number. GET reads from metadata store (always returns latest). If metadata says object exists → data must exist (data written first). This is the "data-before-metadata" pattern.</p>
          </section>

          <section>
            <h3>Multipart Upload Recovery</h3>
            <p>5TB file upload fails at 90%? No problem: 1) Initiate → get upload_id. 2) Upload parts independently (each 5MB-5GB). 3) Failed parts retried individually. 4) Complete → server assembles parts (metadata only, no data copy!). Incomplete uploads cleaned up by lifecycle rule after 7 days.</p>
          </section>

          <section>
            <h3>Handling Hot Objects</h3>
            <p>Solutions: CDN caching (CloudFront), request coalescing at API layer (1000 concurrent GETs → 1 read from data node), read replicas expansion (dynamically add more for hot objects), and pre-signed URLs pointing to CDN.</p>
          </section>

          <section>
            <h3>Garbage Collection</h3>
            <p>Lazy GC: Scanner reads metadata store for live objects, reads data nodes for stored blocks. Blocks NOT referenced → marked as garbage. After 48h grace period: reclaimed. Similar to JVM GC, LSM tree compaction.</p>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Storage Tiers</h3>
            <ContentTable
              headers={["Tier", "Use Case", "Durability", "Availability", "Access Time"]}
              rows={[
                { tier: "Standard", use: "Frequently accessed", dur: "11 nines", avail: "99.99%", access: "< 100ms" },
                { tier: "Infrequent Access", use: "Monthly access", dur: "11 nines", avail: "99.9%", access: "< 100ms" },
                { tier: "Glacier", use: "Quarterly access", dur: "11 nines", avail: "99.99%", access: "1-5 min" },
                { tier: "Deep Archive", use: "Yearly access", dur: "11 nines", avail: "99.99%", access: "12 hours" },
              ]}
            />
            <p>Lifecycle automation: "After 30 days → IA, after 90 days → Glacier, after 365 days → Deep Archive": applied daily by Lifecycle Manager.</p>
          </section>
          <section>
            <h3>Event Notifications</h3>
            <p>S3 emits events for ObjectCreated, ObjectRemoved, and lifecycle transitions. Sent to Kafka/SQS or Lambda. Use cases: image uploaded → trigger thumbnail generation, log uploaded → trigger ETL, object deleted → update search index.</p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Split metadata store (bucket, key, version, replica locations) from blob data (append-only volumes on data nodes) — the defining architectural boundary.</li>
              <li>Write path order matters: stream data to 3 replicas and verify checksums FIRST, write metadata LAST — this is how strong read-after-write consistency is achieved.</li>
              <li>Multipart upload for objects &gt; 5 GB: upload parts independently, complete assembles metadata only with no data copy.</li>
              <li>Erasure coding (RS 10+4) for cold/archive tiers — 1.4× storage overhead vs 3× for hot replication.</li>
              <li>Background scrubbing compares replica checksums weekly; bit-rot detected on read triggers re-replication from healthy copy.</li>
              <li>Lifecycle policies automate tier transitions (Standard → IA → Glacier) to optimize cost without manual intervention.</li>
              <li>Common pitfall: writing metadata before all replicas confirm — GET after PUT can return 404 or stale data, the classic eventual-consistency trap.</li>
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
            <h3>Erasure Coding vs Replication for Durability</h3>
            <p><strong>Pure replication (3 copies)</strong>: 3x storage overhead. Simple, fast recovery. Used for hot tier.</p>
            <p style={{ marginTop: "1rem" }}><strong>Erasure Coding ⭐ (Reed-Solomon)</strong>: S3 Standard uses 6+3 coding (6 data + 3 parity = 9 chunks, survives loss of any 3). Storage overhead: 1.5x vs 3x. S3 Glacier uses 20+3 coding (1.15x overhead). Trade-off: lower storage cost (saves billions/year at exabyte scale) but higher I/O during reconstruction (must read k chunks). Hot tier: 3-copy replication for instant recovery. Cold tier: erasure coding for cost efficiency.</p>
          </section>

          <section>
            <h3>Consistency: Eventual vs Strong Read-After-Write</h3>
            <p>S3 achieved strong read-after-write consistency in December 2020. Before that, GET after PUT might return 404 for 1-2 seconds. How: Metadata service atomically updates "current version" pointer on PUT. GET reads through metadata service. Metadata service uses Raft-like protocol for replication. <strong>Caveat</strong>: as of the Dec 2020 change, LIST is also strongly consistent (a write is immediately reflected in subsequent listings); only bucket-level configuration changes (versioning, policies) remain eventually consistent. Interview tip: S3 is strongly consistent for GET/PUT/DELETE and LIST alike.</p>
          </section>

          <section>
            <h3>Multipart Upload: How Large File Uploads Work</h3>
            <p>Single PUT of 5 TB is impractical: network interruption at 99% wastes hours, client needs 5TB in memory, single TCP connection saturated. Multipart upload: upload parts in PARALLEL (e.g., 100 parts at once → 100x throughput). Failed parts retried independently. Server side: no data copy on completion (just metadata update). Best practice: lifecycle rule to abort incomplete uploads after 7 days to prevent orphaned storage.</p>
          </section>
        </div>
      ),
    },
  ],
};
