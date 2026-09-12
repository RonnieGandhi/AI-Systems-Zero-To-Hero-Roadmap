import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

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



const kafkaEventDesign = `Topic: object-lifecycle-events
  Partitions: 128 (partition by bucket_name)
  Events: ObjectCreated, ObjectRemoved, ObjectRestoreInitiated, StorageClassTransition
  Retention: 30 days (billing dispute + compliance replay)
  Producers: Object Service after metadata commit
  Consumers: Lifecycle Manager, Garbage Collector, usage metering, CloudTrail audit

Topic: replication-repair-events
  Partitions: 64 (partition by data_node_id)
  Events: ReplicaLost, ChecksumMismatch, RebuildStarted, RebuildCompleted
  Producers: Anti-entropy scrubber, Placement Service
  Consumers: Replication Repair workers (rebuild 3rd replica cross-AZ)

Topic: multipart-upload-events
  Events: UploadInitiated, PartUploaded, UploadCompleted, UploadAborted
  Consumers: stale multipart abort job (Lifecycle Manager)

PUT path: validate IAM → write data nodes → commit metadata → publish object-lifecycle-events → 200
  Async: GC scans tombstones, lifecycle rules transition IA → Glacier, repair fixes bit-rot`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "87-blob-storage-s3",
  category: "storage",
  difficulty: "hard",
  companies: ["AWS", "Google", "Microsoft", "Backblaze"],
  relatedConcepts: ["21-storage-types-block-file-object", "24-distributed-file-systems-gfs-hdfs", "27-merkle-tree", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "87-blob-storage-s3",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Metadata last (strong read-after-write). Data replicated before metadata commit.",
      "arch50": "100T+ objects, 100M+ req/sec, 10M writes/sec. Multipart for large objects.",
      "arch75": "Erasure coding for cold tier, garbage collection, pre-signed URLs, placement service."
    },
    "preamble": {
      "prompt": "Design an S3-style blob storage system storing 100+ trillion objects at exabyte scale, serving 100M+ requests/sec with 11-nines durability and strong read-after-write consistency.",
      "clarifyingQuestions": [
        { "question": "Consistency model: strong read-after-write or eventual?", "why": "S3 guarantees strong read-after-write; eventual is cheaper but breaks PUT-then-GET workflows." },
        { "question": "Replication (3× full copies) or erasure coding (6+3) for durability?", "why": "Replication = 3× storage cost; erasure coding = 1.5× but slower recovery." },
        { "question": "Max object size and multipart threshold?", "why": "5 TB max with multipart; threshold at 100 MB drives upload API design." },
        { "question": "Pre-signed URLs for direct client upload: in scope?", "why": "Offloads 10M writes/sec from API gateway to data nodes directly." }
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
        "Standard reliability target 99.9% to 99.99% unless problem implies higher (payments, booking)",
        "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
      ]
    },
    "probes": [
      { "question": "How would you design Object metadata store?", "answer": "Invariant: PUT then GET always returns what was written. Metadata KV store (DynamoDB-style) keyed by (bucket, key). Write path: replicate data to 3 nodes first, then write metadata last; if metadata write fails, orphan data GC'd later. 100T objects × 1 KB metadata = 100 PB metadata. Shard by bucket prefix. Alert on metadata write latency p99 > 50ms.", "level": "senior" },
      { "question": "How would you design erasure coding vs replication?", "answer": "Invariant: 11-nines durability without 3× storage cost for cold data. Hot tier: 3× replication (RF=3, cross-AZ). Cold tier (> 30 days): erasure coding 6+3 (1.5× overhead, survives 3 node failures). Placement service assigns data nodes. Recovery: reconstruct from 6 data shards. 10M writes/sec mostly hot; lifecycle policy transitions to EC.", "level": "senior" },
      { "question": "How would you design multipart upload?", "answer": "Invariant: upload 5 TB objects reliably over unreliable networks. Initiate → upload parts (100 MB each, parallel) → complete with ETag list. Incomplete uploads GC'd after 7 days. Pre-allocate parts on data nodes. At 10M writes/sec, ~1% are multipart (large files). Coordinator tracks part ETags in metadata store.", "level": "senior" },
      { "question": "How would you design garbage collection?", "answer": "Invariant: deleted objects don't consume storage indefinitely. Delete = metadata tombstone immediately; data nodes mark chunks for GC. Background GC scanner walks data nodes, checks metadata for orphaned chunks. Versioned buckets: delete marker hides object; GC after retention period. Orphan detection from failed metadata writes. Alert on storage reclamation lag > 48h.", "level": "staff" },
      { "question": "How would you design pre-signed URLs?", "answer": "Invariant: clients upload/download directly to data nodes without proxying through API. HMAC-SHA256 signed URL with expiry (15 min default), permissions (PUT/GET), and content-type constraint. Client PUTs directly to data node; node validates signature. Offloads 10M writes/sec from API gateway. Alternative (proxy all traffic) requires 10× API gateway capacity.", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10×?", "answer": "Metadata store hot partitions, where a viral bucket gets 10× traffic on single shard. Fix: scatter bucket keys with hash prefix (bucket/a3f9/key), auto-split hot shards, cache metadata for frequently accessed objects. Alert on single-shard RPS > 10K.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: Single-region object store", "description": "Metadata KV + replicated data nodes. PUT/GET/DELETE. 3× replication.", "components": ["Metadata KV store", "Data nodes (RF=3)", "API gateway", "Placement service"], "trigger": "Storage exceeds single-region capacity or durability requirements increase" },
      { "phase": "Phase 2: Scale to S3-level", "description": "100M req/sec, multipart upload, pre-signed URLs, versioning. Erasure coding for cold tier.", "components": ["Multipart coordinator", "Pre-signed URL service", "Lifecycle policies", "Erasure coding pipeline"], "trigger": "Storage cost unsustainable with 3× replication for cold data" },
      { "phase": "Phase 3: Global storage", "description": "Cross-region replication, strong consistency via metadata ordering, GC at exabyte scale.", "components": ["Cross-region replication", "Global metadata federation", "Distributed GC", "Storage analytics"], "trigger": "Multi-region durability or compliance data residency" }
    ],
    "operational": {
      "slos": [
        { "metric": "PUT/GET latency p99", "target": "< 100ms", "rationale": "100M req/sec; metadata lookup + data node read" },
        { "metric": "Durability", "target": "99.999999999% (11 nines)", "rationale": "RF=3 cross-AZ + erasure coding for cold; industry standard for object storage" },
        { "metric": "Read-after-write consistency", "target": "100%", "rationale": "Metadata written after data replication; GET after PUT always succeeds" },
        { "metric": "GC reclamation lag", "target": "< 48 hours", "rationale": "Deleted objects should not accumulate storage cost" }
      ],
      "incidents": [
        { "scenario": "Data node failure with under-replicated chunks", "detection": "Replication factor < 3 for chunks; node health check failure", "mitigation": "Re-replicate from surviving replicas immediately; placement service reassigns chunks; alert if RF < 2" },
        { "scenario": "Metadata store shard overload (hot bucket)", "detection": "Single shard p99 > 200ms; throttling errors on hot prefix", "mitigation": "Auto-split shard; advise client to use hash prefix in keys; enable metadata cache for hot objects" },
        { "scenario": "Orphan data accumulation from failed writes", "detection": "Storage growth exceeds ingestion rate; GC scanner finds unmatched chunks", "mitigation": "Accelerate GC scanner; identify failing write pattern; metadata reconciliation job" }
      ],
      "costDrivers": ["Storage (exabytes at 3× replication for hot tier)", "Data node hardware (disk + network)", "Cross-region replication bandwidth", "Metadata store (100 PB at 1 KB/object)"],
      "multiRegion": "Data replicated within region (RF=3 cross-AZ). Cross-region replication async for disaster recovery. Metadata authoritative per region; global namespace via federation. Pre-signed URLs scoped to regional endpoint."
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
        <>
          <p>Start by confirming object size range and consistency model with your interviewer. Ask about multipart uploads, versioning, lifecycle tiers, and pre-signed URL requirements.</p>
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
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will care most about 11-nines durability and metadata-last write ordering. Strong read-after-write consistency means metadata is committed only after all replicas acknowledge; call that out early. For architectural fundamentals of object stores compared to POSIX filesystems, see <Link prefetch={false} href="/system-design/core-concepts/21-storage-types-block-file-object" className="content-internal-link">Storage Types: Block vs File vs Object</Link>.</p>
          <ul>
            <li><strong>Durability</strong>: 99.999999999% (11 nines): virtually never lose data</li>
            <li><strong>Availability</strong>: 99.99% for reads, 99.9% for writes</li>
            <li><strong>Scalability</strong>: Exabytes of storage, millions of objects per bucket</li>
            <li><strong>Throughput</strong>: 100K+ requests/sec per bucket, multi-Gbps per object</li>
            <li><strong>Consistency</strong>: Strong read-after-write consistency</li>
            <li><strong>Low Latency</strong>: First-byte in &lt; 100ms for most objects</li>
            <li><strong>Cost Efficiency</strong>: Tiered storage (hot, warm, cold, archive)</li>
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
          <p>Run this math before you size data nodes. Total exabytes and objects per bucket tell you metadata store pressure; replication factor drives raw storage multiplier.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <>
          <p>Walk your interviewer through the write path first. S3-style blob storage with Object Service, Placement Service, Metadata Store (KV DB), and replicated Data Nodes. The write path streams data to a primary node which replicates, then metadata is written last for strong consistency; data replication must complete before the metadata commit.</p>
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
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: write path order matters. Replicate data to three nodes and verify checksums BEFORE writing metadata for strong read-after-write.</p>
          </div>

          <section>
            <h3>Write Path (PUT Object)</h3>
            <p>Walk your interviewer through each stage on the diagram, starting with the PUT write path because metadata-last ordering is the consistency guarantee your interviewer will probe. This follows all seven write steps: placement, replication, checksum verification, and metadata commit last.</p>
            <ol>
              <li>Client &rarr; API Gateway &rarr; Object Service (authenticates + authorizes)</li>
              <li>If object &gt; 5GB &rarr; require multipart upload</li>
              <li>Object Service asks Placement Service: "Where to store 3 replicas?"</li>
              <li>Object Service streams data to primary data node</li>
              <li>Primary replicates to secondary nodes (chain replication)</li>
              <li>After all 3 replicas written + checksums verified: write metadata</li>
              <li>Metadata write is LAST step &rarr; ensures strong read-after-write consistency</li>
            </ol>
          </section>

          <section>
            <h3>Read Path (GET Object)</h3>
            <p>The GET path is simpler but still metadata-first: query locations, then stream from the closest healthy data node.</p>
            <ol>
              <li>Client &rarr; API Gateway &rarr; Object Service</li>
              <li>Object Service queries Metadata Store with (bucket, key)</li>
              <li>Gets data locations: <code>[{"{dn-17, vol-3, offset-4096}"}, ...]</code></li>
              <li>Selects closest/healthiest data node</li>
              <li>Streams data directly from data node to client</li>
              <li>Verifies checksum on the fly</li>
              <li>If checksum mismatch &rarr; try next replica + trigger repair</li>
            </ol>
            <p>Optimization for small objects (&lt; 256 KB): cache in Redis/in-memory. For large objects: range requests for parallel download.</p>
          </section>

          <section>
            <h3>Data Node: Block Format</h3>
            <p>Storage is organized as an <strong>append-only volume file</strong> (log-structured). The volume file contains fixed-size 64 MB blocks appended sequentially, similar to chunk abstractions in a <Link prefetch={false} href="/system-design/problems/88-distributed-file-system" className="content-internal-link">Distributed File System (HDFS)</Link>. Objects &ge; 64 MB span multiple blocks. Multiple small objects are packed into a single 64 MB block to avoid wasted space. An in-memory block index maps object_id &rarr; (volume_id, block_offset, length) for O(1) random access. Deletion is soft-delete (remove index entry); compaction reclaims space.</p>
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
            <p>Lazy GC: The scanner reads the metadata store for live objects, and reads data nodes for stored blocks. Blocks not referenced are marked as garbage. After a 48-hour grace period, they are reclaimed, similar to JVM garbage collection and LSM tree compaction.</p>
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
            <p>Lifecycle automation transitions data predictably (such as after 30 days to IA, after 90 days to Glacier, and after 365 days to Deep Archive), applied daily by the Lifecycle Manager.</p>
          </section>
          <section>
            <h3>Event Notifications</h3>
            <p>S3 emits events for ObjectCreated, ObjectRemoved, and lifecycle transitions. These are sent to Kafka, SQS, or Lambda. Example use cases include thumbnail generation when an image is uploaded, ETL pipeline triggers when logs are uploaded, and search index updates when an object is deleted.</p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Split metadata store from blob data nodes (5 min)</li>
                  <li>Write path: replicate data before metadata commit (6 min)</li>
                  <li>Multipart upload for objects &gt; 5 GB (5 min)</li>
                  <li>Erasure coding (RS 10+4) for cold/archive tiers (5 min)</li>
                  <li>Background scrubbing compares replica checksums (4 min)</li>
                </ul>
              </li>
              <li>Split metadata store (bucket, key, version, replica locations) from blob data (append-only volumes on data nodes), establishing the defining architectural boundary.</li>
              <li>Write path order matters: stream data to 3 replicas and verify checksums first, then write metadata last. This is how strong read-after-write consistency is achieved.</li>
              <li>Multipart upload for objects &gt; 5 GB: upload parts independently, then complete assembly by updating metadata only with no data copy.</li>
              <li>Erasure coding (RS 10+4) for cold and archive tiers yields 1.4× storage overhead versus 3× for hot replication.</li>
              <li>Background scrubbing compares replica checksums weekly; bit-rot detected on read triggers re-replication from a healthy copy.</li>
              <li>Lifecycle policies automate tier transitions (Standard to IA to Glacier) to optimize cost without manual intervention.</li>
              <li>Strong consistency applies to GET, PUT, DELETE, and LIST alike (since Dec 2020); a new object appears in listObjects immediately. Only bucket-level config changes remain eventually consistent.</li>
              <li>Common pitfall: writing metadata before all replicas confirm, which can cause GET after PUT to return 404 or stale data: the classic eventual-consistency trap.</li>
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
            <p>Blob storage trades durability cost against read latency, balancing replication factor against erasure coding tiers.</p>
            <p><strong>Pure replication (3 copies)</strong>: 3x storage overhead. Simple, fast recovery. Used for hot tier.</p>
            <p style={{ marginTop: "1rem" }}><strong>Erasure Coding ⭐ (Reed-Solomon)</strong>: S3 Standard uses 6+3 coding (6 data + 3 parity = 9 chunks, survives loss of any 3). Storage overhead: 1.5x vs 3x. S3 Glacier uses 20+3 coding (1.15x overhead). Trade-off: lower storage cost (saves billions/year at exabyte scale) but higher I/O during reconstruction (must read k chunks). Hot tier: 3-copy replication for instant recovery. Cold tier: erasure coding for cost efficiency.</p>
          </section>

          <section>
            <h3>Consistency: Eventual vs Strong Read-After-Write</h3>
            <p>S3 achieved strong read-after-write consistency in December 2020. Before that, GET after PUT might return 404 for 1-2 seconds. How: Metadata service atomically updates "current version" pointer on PUT. GET reads through metadata service. Metadata service uses Raft-like protocol for replication. <strong>Caveat</strong>: as of the Dec 2020 change, LIST is also strongly consistent (a write is immediately reflected in subsequent listings); only bucket-level configuration changes (versioning, policies) remain eventually consistent. Interview tip: S3 is strongly consistent for GET/PUT/DELETE and LIST alike.</p>
          </section>

          <section>
            <h3>Multipart Upload: How Large File Uploads Work</h3>
            <p>Single PUT of 5 TB is impractical: network interruption at 99% wastes hours, client needs 5TB in memory, single TCP connection saturated. Multipart upload: upload parts in PARALLEL (e.g., 100 parts at once for 100x throughput). Failed parts retried independently. Server side: no data copy on completion (just metadata update). Best practice: lifecycle rule to abort incomplete uploads after 7 days to prevent orphaned storage.</p>
          </section>
        </div>
      ),
    },
  ],
};
