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
  { metric: "Metadata storage", calculation: "100T x 1KB", value: "100 PB logical metadata before index/replication overhead" },
  { metric: "Logical payload at avg size", calculation: "100T × 100 KB", value: "~10 EB" },
  { metric: "3x raw capacity if all payload were hot", calculation: "10 EB × 3", value: "~30 EB before filesystem / parity overhead" },
  { metric: "Write throughput", calculation: "Given (assumption documented in value)", value: "10M objects/sec" },
  { metric: "Full payload write bandwidth", calculation: "10M × 100 KB", value: "~1 TB/sec peak-equivalent" },
  { metric: "Replicated hot tier write bandwidth", calculation: "10M × 100 KB × 3", value: "~3 TB/sec including 3 copies" },
  { metric: "Full payload request bandwidth upper bound", calculation: "100M × 100 KB", value: "~10 TB/sec if every request transfers a full object" },
  { metric: "Replication factor", calculation: "Given (assumption documented in value)", value: "3 (cross-AZ) + erasure coding for cold" },
];

const kafkaEventDesign = `Topic: object-lifecycle-events
  Partitions: 128 (partition by hash(bucket_name, object_key))
  Events: ObjectCreated, ObjectRemoved, ObjectRestoreInitiated, StorageClassTransition
  Retention: 30 days (billing dispute + compliance replay)
  Producers: Object Service after metadata commit through a durable outbox/event log
  Consumers: Lifecycle Manager, Garbage Collector, usage metering, audit pipeline

Topic: replication-repair-events
  Partitions: 64 (partition by data_node_id)
  Events: ReplicaLost, ChecksumMismatch, RebuildStarted, RebuildCompleted
  Producers: Anti-entropy scrubber, Placement Service
  Consumers: Replication Repair workers (rebuild 3rd replica cross-AZ)

Topic: multipart-upload-events
  Events: UploadInitiated, PartUploaded, UploadCompleted, UploadAborted
  Partition key: upload_id
  Consumers: stale multipart abort job (Lifecycle Manager)

PUT path:
  validate IAM → write data nodes → commit metadata + durable event record → publish lifecycle event → 200
  Async: GC scans tombstones, lifecycle rules transition IA → Glacier, repair fixes bit-rot

Publication rule:
  If metadata commits but Kafka is temporarily unavailable, the durable event record is retried
  Object visibility does not depend on a one-shot Kafka publish succeeding`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "87-blob-storage-s3",
  quickCard: {
    kind: "hld",
    archetype: "A linearizable metadata store split from append-only data nodes. Replicate and checksum the bytes first, commit metadata last, so a visible object is always durable.",
    decisions: [
      { choice: "Commit metadata only after 3 replicas and checksums are verified", why: "This gives strong read after write, and a failed commit leaves only orphan bytes for GC to reclaim." },
      { choice: "Metadata keyed by `(bucket_name, object_key, version_id)`", why: "A current-version pointer or conditional ETag write orders concurrent writers, and `If-Match` stops lost updates." },
      { choice: "3x cross-AZ replication for hot data, erasure coding for cold", why: "Replication recovers fast. An illustrative 6+3 Reed-Solomon profile costs 1.5x storage but needs more reconstruction I/O." },
      { choice: "Multipart upload completed by metadata only", why: "Failed parts retry alone and no bytes are copied. A 10,000 part cap means a 5 TB object needs parts near 500 MB." },
      { choice: "HMAC-SHA256 pre-signed URLs to a regional data endpoint", why: "Bulk payload bytes skip the API control plane, while the data plane still validates signature, expiry and key." },
    ],
    numbers: [
      { label: "stored objects", value: "100+ trillion" },
      { label: "requests per second, global", value: "100M+" },
      { label: "object write throughput", value: "10M objects/sec" },
      { label: "durability target", value: "99.999999999%" },
    ],
    failures: [
      { what: "Data node dies and chunks drop below 3 replicas", fix: "Placement Service heartbeats detect it, re-replicate from survivors with rebuild throttled per node, and alert if RF falls below 2." },
      { what: "A viral bucket overloads one metadata shard", fix: "Auto-split the shard, scatter keys with a hash prefix and cache metadata for hot objects." },
      { what: "Orphan data piles up from failed metadata commits", fix: "Lazy GC compares metadata with data node blocks, reclaims after a 48-hour grace period, and a reconciliation job finds the failing write pattern." },
    ],
    followUps: [
      "Two clients overwrite the same key at once. How do you stop a lost update?",
      "Metadata commits but Kafka is down. How do lifecycle events still get published?",
      "Why is the LIST index range partitioned while point lookups are hashed?",
    ],
  },
  category: "storage",
  difficulty: "hard",
  companies: ["AWS", "Google", "Microsoft", "Backblaze"],
  relatedConcepts: ["21-storage-types-block-file-object", "24-distributed-file-systems-gfs-hdfs", "27-merkle-tree", "31-system-design-interview-patterns", "38-multi-region-and-disaster-recovery"],
  seniorDepth: {
    "slug": "87-blob-storage-s3",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Metadata last (strong read after write). Data replicated before metadata commit.",
      "arch50": "100T+ objects, 100M+ req/sec, 10M writes/sec. Multipart for large objects. This design uses a 5 TB maximum object size as an assumption, whereas current Amazon S3 supports objects up to 50 TB.",
      "arch75": "Erasure coding for cold tier, garbage collection, pre signed URLs, placement service."
    },
    "preamble": {
      "prompt": "Design an S3-style blob storage system storing 100+ trillion objects at exabyte scale, serving 100M+ requests/sec with 11 nines durability and strong read after write consistency.",
      "clarifyingQuestions": [
        { "question": "Consistency model: strong read after write or eventual?", "why": "The design chooses strong read after write so a successful object write is immediately visible to GET, HEAD, and LIST in the authoritative namespace. Eventual consistency would require clients or services to tolerate stale reads and possibly use retries or read repair." },
        { "question": "Replication (3x full copies) or erasure coding for durability?", "why": "Replication = 3x storage cost and simpler fast recovery. A Reed-Solomon design such as 6+3 uses 1.5x storage overhead and slower reconstruction. The exact coding profile is a system design choice, not an assumption about S3 internals." },
        { "question": "Max object size and multipart threshold?", "why": "This design uses a 5 TB maximum object size and a 100 MB threshold as interview assumptions. A single S3 PUT supports up to 5 GB, while multipart upload handles larger objects." },
        { "question": "Pre-signed URLs for direct client upload: in scope?", "why": "Signed data-plane URLs offload large payload transfer from the API control plane. The storage nodes still validate the signature and authorization context." }
      ],
      "inScope": [
        "Object metadata store",
        "Erasure coding vs replication",
        "Multipart upload",
        "Garbage collection",
        "Pre-signed URLs",
        "Consistency model (strong read after write)"
      ],
      "outOfScope": [
        "Client desktop/mobile app implementation",
        "End-user file preview rendering for every format",
        "Building raw block storage hardware"
      ],
      "assumptions": [
        "Baseline design uses 100+ trillion objects, exabyte scale, 100M+ requests/sec, 10M object writes/sec, 100 KB typical object size, and 1 KB metadata per object",
        "This design uses a 5 TB maximum object size and a 100 MB multipart threshold as interview assumptions. Current Amazon S3 supports objects up to 50 TB, while a single PUT supports up to 5 GB",
        "Strong read after write consistency is required within the authoritative namespace region. Cross-region disaster recovery replication is asynchronous unless a synchronous cross region protocol is explicitly designed",

        "Managed cloud services are acceptable building blocks for metadata, messaging, caching, and cold storage"
      ]
    },
    "probes": [
      { "question": "How would you design Object metadata store?", "answer": "Invariant: after a successful PUT, GET and HEAD observe the committed current version immediately, and concurrent updates to the same key are ordered atomically. Use a strongly consistent metadata KV store keyed by (bucket, key, version_id) with a linearizable current-version pointer or compare-and-swap condition. Write path: replicate data first, verify checksums, then commit the object version and current-version pointer in one metadata transaction. If metadata commit fails, the unreferenced data is reclaimed later by GC. 100T objects x 1 KB metadata = 100 PB metadata. Shard by a hash of bucket and key to avoid hot bucket concentration. Alert on metadata write latency p99 > 50ms.", "level": "senior" },
      { "question": "How would you design erasure coding vs replication?", "answer": "Invariant: target 11 nines durability while reducing cold tier storage overhead. Hot tier: 3x replication (RF=3, cross-AZ). Cold tier (> 30 days): one possible design is erasure coding 6+3 (1.5x overhead, survives 3 fragment losses). Placement service assigns fragments across failure domains. Recovery reconstructs the missing fragments from the surviving data and parity shards. 10M writes/sec is mostly hot in this workload, and lifecycle policy transitions colder data to erasure coding. The 6+3 layout is an illustrative design choice rather than a claim about undisclosed S3 internals.", "level": "senior" },
      { "question": "How would you design multipart upload?", "answer": "Invariant: upload 5 TB objects reliably over unreliable networks. Initiate → upload parts in parallel → complete with the ordered ETag list. Use a 100 MB default part size for smaller large objects, but increase the part size for a 5 TB object because the service limits multipart uploads to 10,000 parts. A 5 TB object therefore needs at least about 500 MB per part when using 10,000 parts. Incomplete uploads are GC'd after 7 days. Pre-allocate or lazily reserve part placement on data nodes. At 10M writes/sec, ~1% are multipart (large files). Coordinator tracks part ETags and checksums in the metadata store. Retry semantics are keyed by upload_id and part_number, and CompleteMultipartUpload is idempotent for the same ordered manifest.", "level": "senior" },
      { "question": "How would you design garbage collection?", "answer": "Invariant: deleted objects don't consume storage indefinitely. For an unversioned bucket, delete removes the current object mapping immediately and schedules physical storage reclamation. For a versioned bucket, delete creates a delete marker that hides the current version while older versions remain addressable until lifecycle policy removes them. Data nodes mark unreferenced chunks for GC. Background GC scans data nodes and metadata for orphaned chunks, including data from failed metadata commits. Alert on storage reclamation lag > 48h.", "level": "staff" },
      { "question": "How would you design pre signed URLs?", "answer": "Invariant: clients upload or download directly through a signed data endpoint without proxying the payload through the API control plane. Use HMAC-SHA256 signing with expiry (15 min default), permissions (PUT/GET), bucket and key scope, and optional content-type or checksum constraints. The storage gateway or data-plane endpoint validates the signature before accepting the transfer. This keeps bulk payload bandwidth off the API control plane, so gateway CPU, NIC, connection, and egress capacity scale primarily with control traffic rather than object bytes. Keep the signed endpoint short lived and bound to the authorized region or placement token.", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10x?", "answer": "Metadata store hot partitions, where a viral bucket gets 10x traffic on single shard. Fix: scatter bucket keys with hash prefix (bucket/a3f9/key), auto-split hot shards, cache metadata for frequently accessed objects. Alert on single-shard RPS > 10K.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: Single-region object store", "description": "Metadata KV + replicated data nodes. PUT/GET/DELETE. 3x replication.", "components": ["Metadata KV store", "Data nodes (RF=3)", "API gateway", "Placement service"], "trigger": "Storage exceeds single-region capacity or durability requirements increase" },
      { "phase": "Phase 2: Scale to S3-level", "description": "100M req/sec, multipart upload, pre signed URLs, versioning. Erasure coding for cold tier.", "components": ["Multipart coordinator", "Pre-signed URL service", "Lifecycle policies", "Erasure coding pipeline"], "trigger": "Storage cost unsustainable with 3x replication for cold data" },
      { "phase": "Phase 3: Global storage", "description": "Cross-region replication, strong consistency via metadata ordering, GC at exabyte scale.", "components": ["Cross-region replication", "Global metadata federation", "Distributed GC", "Storage analytics"], "trigger": "Multi-region durability or compliance data residency" }
    ],
    "operational": {
      "slos": [
        { "metric": "PUT/GET latency p99", "target": "< 100ms", "rationale": "100M req/sec combining metadata lookup and data node read" },
        { "metric": "Durability", "target": "99.999999999% (11 nines)", "rationale": "RF=3 cross-AZ + erasure coding for cold + integrity checks + continuous repair" },
        { "metric": "Read-after-write consistency", "target": "100%", "rationale": "Metadata is committed only after data replication, ensuring a GET after PUT always succeeds" },
        { "metric": "GC reclamation lag", "target": "< 48 hours", "rationale": "Deleted objects should not accumulate storage cost" },
        { "metric": "Degraded replica repair", "target": "Begin within minutes to minimize time below RF=3", "rationale": "Fast repair reduces the window in which a second failure can cause durable data loss" }
      ],
      "incidents": [
        { "scenario": "Data node failure with under-replicated chunks", "detection": "Replication factor drops below 3 for chunks, or node health checks fail", "mitigation": "Re-replicate from surviving replicas immediately, reassign chunks via the placement service, and alert if RF drops below 2" },
        { "scenario": "Metadata store shard overload (hot bucket)", "detection": "Single shard p99 exceeds 200ms with throttling errors on hot key prefixes", "mitigation": "Auto-split the shard, guide clients to use hash prefixes in object keys, and enable metadata caching for hot objects" },
        { "scenario": "Orphan data accumulation from failed writes", "detection": "Storage growth outpaces the ingestion rate while the GC scanner discovers unmatched chunks", "mitigation": "Accelerate the GC scanner, identify the failing write pattern, and run a metadata reconciliation job" }
      ],
      "costDrivers": ["Storage (exabytes, where the hot tier carries 3x logical replication overhead)", "Data node hardware (disk + network)", "Cross-region replication bandwidth", "Metadata store (100 PB at 1 KB/object)"],
      "multiRegion": "Data replicated within the authoritative region (RF=3 cross-AZ). Cross-region replication is asynchronous for disaster recovery. Strong read after write is guaranteed within the authoritative namespace. Global namespace federation must route writes to a single authority per bucket or add a synchronous cross region consistency protocol. Pre-signed URLs are scoped to a regional data endpoint."
    }
  },
  title: "Design a Blob Storage System (like S3)",
  order: 87,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by confirming object size range and consistency model with your interviewer. Ask about multipart uploads, versioning, lifecycle tiers, and pre signed URL requirements.</p>
          <ul>
            <li>Upload objects (blobs) from 1 byte to a 5 TB design limit. Single PUT operations handle up to 5 GB, whereas larger objects use multipart uploads.</li>
            <li>Download objects via GET with support for range requests (partial downloads)</li>
            <li>Delete objects with immediate namespace visibility change and lazy physical storage reclamation</li>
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
          <p>Call out durability and commit ordering early. Strong read after write consistency means the current object version becomes visible only after the required durable data has been acknowledged and the metadata transaction commits. For architectural fundamentals of object stores compared to POSIX filesystems, see <Link prefetch={false} href="/system-design/core-concepts/21-storage-types-block-file-object" className="content-internal-link">Storage Types: Block vs File vs Object</Link>.</p>
          <ul>
            <li><strong>Durability target</strong>: 99.999999999% (11 nines), achieved through replication, erasure coding, integrity checks, and continuous repair</li>
            <li><strong>Availability target</strong>: 99.99% for reads, 99.9% for writes in this design</li>
            <li><strong>Scalability</strong>: Exabytes of storage, millions of objects per bucket</li>
            <li><strong>Throughput</strong>: 100K+ requests/sec per bucket, multi-Gbps per object</li>
            <li><strong>Consistency</strong>: Strong read after write consistency</li>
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
          <p>Run this math before you size data nodes. Total exabytes and object count determine metadata store pressure. Replication factor then determines the raw storage multiplier.</p>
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
          <p>Walk your interviewer through the write path first. The system has an Object Service, Placement Service, Metadata Store, and replicated Data Nodes. The write path streams data to a primary node, replicates it across the selected failure domains, verifies integrity, and then commits the object version in the metadata store. A linearizable metadata commit makes the new version visible to subsequent reads.</p>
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
            <p className="text-sm text-muted">In the room: write path order matters. Replicate data to three nodes and verify checksums BEFORE writing metadata for strong read after write.</p>
          </div>

          <section>
            <h3>Write Path (PUT Object)</h3>
            <p>Walk your interviewer through each stage on the diagram, starting with the PUT write path because the ordering between data durability and metadata visibility is the consistency guarantee your interviewer will probe. This follows all seven write steps: placement, replication, checksum verification, and metadata commit last.</p>
            <ol>
              <li>Client &rarr; API Gateway &rarr; Object Service (authenticates + authorizes)</li>
              <li>If object &gt; 5GB &rarr; require multipart upload</li>
              <li>Object Service asks Placement Service: "Where to store 3 replicas?"</li>
              <li>Object Service streams data to primary data node</li>
              <li>Primary replicates to secondary nodes using the chosen replication protocol</li>
              <li>After all 3 replicas written + checksums verified: atomically commit the new object version, current-version pointer, and durable lifecycle event record</li>
              <li>Metadata commit is LAST step &rarr; the object becomes visible only after durable data exists</li>
            </ol>
          </section>

          <section>
            <h3>Read Path (GET Object)</h3>
            <p>The GET path is simpler but still metadata-first. Query the current version and data locations, then stream from the closest healthy replica.</p>
            <ol>
              <li>Client &rarr; API Gateway &rarr; Object Service</li>
              <li>Object Service queries Metadata Store with (bucket, key)</li>
              <li>Gets data locations: <code>[{"{dn-17, vol-3, offset-4096}"}, ...]</code></li>
              <li>Selects closest/healthiest data node</li>
              <li>Streams data directly from data node to client</li>
              <li>Verifies checksum on the fly</li>
              <li>If checksum mismatch &rarr; try next replica + trigger repair</li>
            </ol>
            <p>For small objects below 256 KB, cache metadata and payloads in Redis or memory when the hot object rate justifies it. Key cached reads by object version or invalidate them from the same metadata commit path so a successful overwrite or delete cannot leave stale data behind. For large objects, use range requests so clients can download different byte ranges in parallel.</p>
          </section>

          <section>
            <h3>Data Node: Block Format</h3>
            <p>Storage is organized as an <strong>append only volume file</strong> (log structured). The volume file contains fixed-size 64 MB blocks appended sequentially, similar to chunk abstractions in a <Link prefetch={false} href="/system-design/core-concepts/24-distributed-file-systems-gfs-hdfs" className="content-internal-link">Distributed File System (HDFS)</Link>. Objects &ge; 64 MB span multiple blocks. Multiple small objects are packed into a single 64 MB block to avoid wasted space. An in-memory block index maps object_id &rarr; (volume_id, block_offset, length) for O(1) random access. Deletion marks the version or block references unreachable, and compaction later reclaims the physical space.</p>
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
            <h3>Object and Multipart APIs</h3>
            <p>Use conditional writes when concurrent clients may update the same key. A current version pointer or ETag lets the metadata store enforce optimistic concurrency.</p>
            <CodeBlock language="http" code={`PUT    /{bucket}/{key}                    # Up to 5 GB in one request
GET    /{bucket}/{key}                    # Full or ranged download
HEAD   /{bucket}/{key}                    # Read current metadata
DELETE /{bucket}/{key}                    # Delete current version or add delete marker
GET    /{bucket}/{key}?versionId={v}      # Read a specific version
If-None-Match: *                           # Create only if current key is absent
If-Match: <etag>                           # Replace only if current version matches

POST   /{bucket}/{key}?uploads             # Initiate multipart upload
PUT    /{bucket}/{key}?partNumber={n}&uploadId={id}  # Upload part
GET    /{bucket}/{key}?uploadId={id}       # List uploaded parts
POST   /{bucket}/{key}?uploadId={id}       # Complete multipart upload
DELETE /{bucket}/{key}?uploadId={id}       # Abort multipart upload

PUT    /{bucket}                           # Create bucket
DELETE /{bucket}                           # Delete bucket when empty
GET    /{bucket}?list-type=2               # List objects with prefix and continuation token

POST   /api/presign
  { "method": "PUT", "bucket": "my-bucket", "key": "photo.jpg", "expires": 900 }
  Returns a short lived signed regional data endpoint`} />
            <p>For retries, use an idempotency key for control plane operations where duplicate submission would be harmful. Multipart parts are naturally deduplicated by upload_id and part_number, while versioned PUTs may intentionally create a new version for each accepted write.</p>
          </section>
          <section>
            <h3>Pre-signed URL Contract</h3>
            <CodeBlock language="typescript" code={`interface PresignRequest {
  method: "GET" | "PUT";
  bucket: string;
  key: string;
  expiresInSeconds: number;
  contentType?: string;
  checksumSha256?: string;
}

interface PresignResponse {
  url: string;
  expiresAt: string;
}`} />
            <p>The signed request carries only the permissions and constraints needed for the transfer. The data plane validates the signature, expiry, bucket, key, and any declared content constraints before accepting the request.</p>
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
            <p>Primary key: <code>(bucket_name, object_key, version_id)</code>.</p>
            <CodeBlock language="json" code={`
{
  "bucket": "my-photos",
  "key": "2026/march/sunset.jpg",
  "version_id": "v_abc123",
  "size": 2457600,
  "etag": "etag-abc123",
  "content_type": "image/jpeg",
  "storage_class": "STANDARD",
  "checksum_sha256": "abc123...",
  "data_chunks": [
    {"object_start": 0, "length": 2457600, "node_id": "dn-17", "volume_id": "vol-3", "offset": 4096},
    {"object_start": 0, "length": 2457600, "node_id": "dn-42", "volume_id": "vol-1", "offset": 8192},
    {"object_start": 0, "length": 2457600, "node_id": "dn-63", "volume_id": "vol-7", "offset": 2048}
  ],
  "custom_metadata": { "x-amz-meta-photographer": "Alice" },
  "delete_marker": false,
  "created_at": "2026-03-14T10:00:00Z",
  "version_generation": 17
}`} />
          </section>
          <section>
            <h3>Object and Listing Indexes</h3>
            <CodeBlock language="text" code={`Point lookup index:
  hash(bucket_name, object_key) -> current_version_id
  used for GET/HEAD/DELETE and updated atomically with the metadata transaction

Version index:
  (bucket_name, object_key, version_id) -> object metadata + data locations

Current namespace index:
  (bucket_name, object_key) -> current_version_id
  ordered by object_key so LIST can range scan by prefix with a continuation cursor
  delete markers are represented in the current namespace state
  range partition this index by key ranges rather than hashing so prefix scans stay efficient

Multipart state:
  (bucket_name, object_key, upload_id) -> uploaded part numbers, ETags, checksums, placement` } />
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
            <h3>How 11 Nines Durability Is Approached</h3>
            <p>The 11 nines figure is a design target. Replication, erasure coding, integrity verification, repair speed, and failure domain separation all contribute to the probability of losing an object.</p>
            <ol>
              <li><strong>3x replication across AZs</strong>: For illustration only, if one AZ has a 10<sup>-3</sup> probability of a relevant failure over a stated period and the failures are independent, simultaneous loss of all 3 AZs is 10<sup>-9</sup>. This redundancy math is not a proof of 11 nines object durability.</li>
              <li><strong>Checksums at every storage layer</strong>: Object-level SHA-256 and block-level checksums detect corruption. TCP and TLS protect transport integrity but do not substitute for persistent object checksums.</li>
              <li><strong>Background scrubbing</strong>: Continuously scrub stored blocks so every object is checked at least weekly. Any checksum mismatch triggers repair from a healthy replica.</li>
              <li><strong>Rebuild on failure</strong>: Placement Service detects failure through heartbeat, triggers re-replication, and throttles rebuild traffic at 100 MB/s per node.</li>
              <li><strong>Erasure coding for cold data</strong>: Example design RS(10,4) can lose any 4 fragments and still recover. It has 1.4x storage overhead versus 3x full replication. This is an illustrative coding profile, not a claim about S3 internals.</li>
              <li><strong>Cross-region replication</strong> (optional): Asynchronous replication to another region provides disaster recovery rather than immediate cross region consistency.</li>
            </ol>
          </section>

          <section>
            <h3>Strong Read-After-Write Consistency</h3>
            <p>Amazon S3 provides strong read after write consistency for object operations and LIST. The internal implementation details are not fully public. In this S3 style design, strong consistency comes from writing durable data first and then atomically publishing the new object version through a linearizable metadata store. GET, HEAD, DELETE, and LIST read the committed metadata state, so a successful write is immediately visible to subsequent reads. For concurrent writers, use an atomic current-version update or conditional ETag based write to prevent lost updates.</p>
          </section>

          <section>
            <h3>Multipart Upload Recovery</h3>
            <p>A 5 TB file upload fails at 90%? Multipart upload keeps the completed parts. 1) Initiate and get upload_id. 2) Upload parts independently and in parallel. 3) Retry only failed parts. 4) Complete with the ordered part ETag list. The service publishes the completed object by committing metadata and part references rather than copying the full payload again. With at most 10,000 parts, a 5 TB design requires an average part size of about 500 MB or larger. Incomplete uploads are cleaned up by a lifecycle rule after 7 days.</p>
          </section>

          <section>
            <h3>Handling Hot Objects</h3>
            <p>Use CDN caching with CloudFront, request coalescing on cache misses so 1000 concurrent GETs can share one backend fetch, dynamic read replica expansion for hot objects, and signed URLs that target the CDN or an authorized regional data endpoint.</p>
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
              headers={["Tier", "Use Case", "Durability", "Availability", "Access / Retrieval"]}
              rows={[
                { tier: "Standard", use: "Frequently accessed", dur: "11 nines", avail: "99.99%", access: "< 100ms" },
                { tier: "Infrequent Access", use: "Monthly access", dur: "11 nines", avail: "99.9%", access: "< 100ms" },
                { tier: "Glacier Flexible Retrieval", use: "Rare archive access", dur: "11 nines", avail: "99.99% after restore", access: "Minutes to 12 hours after restore" },
                { tier: "Deep Archive", use: "Long term archive", dur: "11 nines", avail: "99.99% after restore", access: "9 to 48 hours after restore" },
              ]}
            />
            <p>For this interview design, the &lt; 100ms values for the online tiers are latency targets, not universal AWS guarantees. Glacier retrieval depends on the selected restore tier, and Deep Archive requires a restore before normal object access.</p>
            <p>Lifecycle automation transitions data predictably (such as after 30 days to IA, after 90 days to Glacier, and after 365 days to Deep Archive), applied daily by the Lifecycle Manager.</p>
          </section>
          <section>
            <h3>Security, Encryption, and Tenant Isolation</h3>
            <p>Object storage is multi tenant, so authorization and data isolation must apply to both metadata and the data plane. Authenticate through IAM or an equivalent identity layer, authorize bucket and object operations before placement, and carry the authorization context into pre signed URLs.</p>
            <ul>
              <li><strong>Encryption in transit</strong>: Require TLS for client, metadata, and data node traffic.</li>
              <li><strong>Encryption at rest</strong>: Encrypt object data and metadata with managed keys or customer managed KMS keys, with key rotation and audit logging.</li>
              <li><strong>Tenant isolation</strong>: Scope metadata partitions, quotas, lifecycle policies, and signed URLs by tenant and bucket.</li>
              <li><strong>Data exposure</strong>: Do not expose internal data node addresses directly when a gateway or CDN can issue a signed regional endpoint. The endpoint should resolve to current healthy placement rather than permanently binding the client to one storage node.</li>
              <li><strong>Audit</strong>: Record object writes, deletes, policy changes, permission failures, and administrative actions in an append only audit stream.</li>
            </ul>
          </section>
          <section>
            <h3>Event Notifications</h3>
            <p>In this design, object events are published to Kafka after the metadata commit. Consumers must be idempotent because event delivery is asynchronous and may contain duplicates. For Amazon S3, native event notification destinations include SQS, SNS, Lambda, and EventBridge, and S3 event notifications are designed for at least once delivery. Example use cases include thumbnail generation when an image is uploaded, ETL pipeline triggers when logs are uploaded, and search index updates when an object is deleted.</p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip the deeper storage internals unless the interview targets staff level.</p>
                <ul className="minute-cut-list">
                  <li>Split metadata store from blob data nodes (5 min)</li>
                  <li>Write path: replicate data before metadata commit (6 min)</li>
                  <li>Multipart upload for objects &gt; 5 GB (5 min)</li>
                  <li>Erasure coding for cold and archive tiers (5 min)</li>
                  <li>Background scrubbing compares replica checksums (4 min)</li>
                </ul>
              </li>
              <li>Split metadata store (bucket, key, version, replica locations) from blob data (append only volumes on data nodes), establishing the defining architectural boundary.</li>
              <li>Write path order matters: stream data to 3 replicas and verify checksums first, then atomically publish the current metadata state. The linearizable metadata commit provides the namespace visibility guarantee in this design.</li>
              <li>Multipart upload for objects &gt; 5 GB: upload parts independently, then complete assembly by updating metadata only with no data copy.</li>
              <li>An illustrative RS(10,4) erasure coding profile yields 1.4x storage overhead versus 3x for hot replication and survives loss of any 4 fragments.</li>
              <li>Background scrubbing covers the stored corpus continuously with each region of data targeted at least weekly, while any bit-rot detected on read triggers re-replication from a healthy copy.</li>
              <li>Lifecycle policies automate tier transitions (Standard to IA to Glacier) to optimize cost without manual intervention.</li>
              <li>Strong consistency applies to object reads, writes, deletes, and LIST. A newly committed object is immediately visible to subsequent reads and listings in this design.</li>
              <li>Common pitfall: publishing the metadata pointer before durable data exists. The design prevents this by committing metadata only after the required replicas and checksums are verified.</li>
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
            <p>Blob storage trades durability cost against read latency. Replication is simpler for hot data, while erasure coding reduces storage overhead for colder data.</p>
            <p><strong>Pure replication (3 copies)</strong>: 3x storage overhead. Simple, fast recovery. Used for hot tier.</p>
            <p style={{ marginTop: "1rem" }}><strong>Erasure Coding ⭐ (Reed-Solomon)</strong>: An illustrative 6+3 scheme stores 6 data fragments plus 3 parity fragments, so it has 1.5x storage overhead and survives loss of any 3 fragments. An illustrative RS(10,4) scheme has 1.4x overhead and survives loss of any 4 fragments. These are design choices rather than claims about undisclosed S3 internals. The trade-off is lower storage cost with higher reconstruction I/O because recovery must read enough surviving fragments. Hot tier: 3 copy replication for simpler fast recovery. Cold tier: erasure coding for cost efficiency.</p>
          </section>

          <section>
            <h3>Consistency: Eventual vs Strong Read After Write</h3>
            <p>Amazon S3 introduced strong read after write consistency for object operations in December 2020, and LIST is also strongly consistent. The internal metadata implementation is not fully public. In this S3 style design, the metadata service atomically publishes the current object version only after the required data replicas are durable. GET, HEAD, DELETE, and LIST then read the committed metadata state. Concurrent writers use conditional ETag or version checks so one write cannot silently overwrite another.</p>
          </section>

          <section>
            <h3>Multipart Upload: How Large File Uploads Work</h3>
            <p>A single PUT is limited to 5 GB in Amazon S3, while current S3 objects can be up to 50 TB, so a 5 TB interview design must use multipart upload. A network interruption at 99% should not force a full restart. Multipart upload sends parts in parallel, for example 100 parts at once for much higher throughput, and failed parts are retried independently. Completion publishes the assembled object through metadata and part references rather than copying the full payload again. For a 5 TB object, at most 10,000 parts means the average part size must be about 500 MB or larger. A lifecycle rule aborts incomplete uploads after 7 days to prevent orphaned storage.</p>
          </section>
        </div>
      ),
    },
  ],
};
