import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Total stored objects", value: "100+ trillion (S3-scale)" },
  { metric: "Total storage", value: "Exabytes" },
  { metric: "Requests / sec (global)", value: "100M+" },
  { metric: "Avg object size", value: "100 KB (highly variable)" },
  { metric: "Metadata per object", value: "~1 KB" },
  { metric: "Metadata storage", value: "100T Ãƒâ€” 1KB = 100 PB" },
  { metric: "Write throughput", value: "10M objects/sec" },
  { metric: "Replication factor", value: "3 (cross-AZ) + erasure coding for cold" },
];

export const content: ProblemContent = {
  slug: "87-blob-storage-s3",
  title: "Design a Blob Storage System (like S3)",
  order: 87,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "Ã¢Å“Â¦",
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
      icon: "Ã¢â€”Ë†",
      content: (
        <ul>
          <li><strong>Durability</strong>: 99.999999999% (11 nines) Ã¢â‚¬â€ virtually never lose data</li>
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
      icon: "Ã¢Å Å¾",
      content: (
        <ContentTable
          headers={["Metric", "Value"]}
          rows={capacityRows}
        />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "Ã¢Â¬Â¡",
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
      icon: "Ã¢â€¡Å’",
      content: (
        <div className="stack-md">
          <section>
            <h3>Write Path (PUT Object)</h3>
            <ol>
              <li>Client Ã¢â€ â€™ API Gateway Ã¢â€ â€™ Object Service (authenticates + authorizes)</li>
              <li>If object &gt; 5GB Ã¢â€ â€™ require multipart upload</li>
              <li>Object Service asks Placement Service: "Where to store 3 replicas?"</li>
              <li>Object Service streams data to primary data node</li>
              <li>Primary replicates to secondary nodes (chain replication)</li>
              <li>After all 3 replicas written + checksums verified: write metadata</li>
              <li>Metadata write is LAST step Ã¢â€ â€™ ensures strong read-after-write consistency</li>
            </ol>
          </section>

          <section>
            <h3>Read Path (GET Object)</h3>
            <ol>
              <li>Client Ã¢â€ â€™ API Gateway Ã¢â€ â€™ Object Service</li>
              <li>Object Service queries Metadata Store with (bucket, key)</li>
              <li>Gets data locations: <code>[{"{dn-17, vol-3, offset-4096}"}, ...]</code></li>
              <li>Selects closest/healthiest data node</li>
              <li>Streams data directly from data node to client</li>
              <li>Verifies checksum on the fly</li>
              <li>If checksum mismatch Ã¢â€ â€™ try next replica + trigger repair</li>
            </ol>
            <p>Optimization for small objects (&lt; 256 KB): cache in Redis/in-memory. For large objects: range requests for parallel download.</p>
          </section>

          <section>
            <h3>Data Node Ã¢â‚¬â€ Block Format</h3>
            <p>Storage is organized as an <strong>append-only volume file</strong> (log-structured). Volume file contains fixed-size 64 MB blocks appended sequentially. Objects Ã¢â€°Â¥ 64 MB span multiple blocks. Multiple small objects are packed into a single 64 MB block to avoid wasted space. An in-memory block index maps object_id Ã¢â€ â€™ (volume_id, block_offset, length) for O(1) random access. Deletion is soft-delete (remove index entry); compaction reclaims space.</p>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
        <CodeBlock language="text" code={`# Object operations
PUT    /{bucket}/{key}                    Ã¢â€ â€™ Upload object
GET    /{bucket}/{key}                    Ã¢â€ â€™ Download object
HEAD   /{bucket}/{key}                    Ã¢â€ â€™ Get object metadata
DELETE /{bucket}/{key}                    Ã¢â€ â€™ Delete object
GET    /{bucket}/{key}?versionId={v}      Ã¢â€ â€™ Get specific version

# Multipart upload
POST   /{bucket}/{key}?uploads           Ã¢â€ â€™ Initiate multipart upload
PUT    /{bucket}/{key}?partNumber={n}&uploadId={id}  Ã¢â€ â€™ Upload part
POST   /{bucket}/{key}?uploadId={id}     Ã¢â€ â€™ Complete multipart upload

# Bucket operations
PUT    /{bucket}                          Ã¢â€ â€™ Create bucket
DELETE /{bucket}                          Ã¢â€ â€™ Delete bucket (must be empty)
GET    /{bucket}?list-type=2              Ã¢â€ â€™ List objects

# Pre-signed URLs
POST   /api/presign
  { "method": "PUT", "bucket": "my-bucket", "key": "photo.jpg", "expires": 3600 }
  Ã¢â€ â€™ Returns: "https://s3.example.com/my-bucket/photo.jpg?X-Sig=xxx&X-Expires=3600"`} />
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "Ã¢â€”Â«",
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
  "etag": "\"d41d8cd98f00b204e9800998ecf8427e\"",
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
      icon: "Ã¢â€ºÂ¨",
      content: (
        <div className="stack-md">
          <section>
            <h3>How 11-Nines Durability Is Achieved</h3>
            <ol>
              <li><strong>3Ãƒâ€” replication across AZs</strong>: Probability of all 3 AZs failing simultaneously ~10^-9</li>
              <li><strong>Checksums at every layer</strong>: Object-level SHA-256, block-level checksum, network checksum (TCP + TLS). Verified on every read Ã¢â€ â€™ detect bit-rot.</li>
              <li><strong>Background scrubbing</strong>: Weekly comparison of all replica checksums. Any mismatch Ã¢â€ â€™ re-replicate from healthy replica.</li>
              <li><strong>Rebuild on failure</strong>: Placement Service detects via heartbeat, triggers re-replication. Throttled at 100 MB/s per node.</li>
              <li><strong>Erasure coding for cold data</strong>: RS(10,4) Ã¢â‚¬â€ lose 4 fragments, still recoverable. 1.4Ãƒâ€” overhead vs 3Ãƒâ€” for replication.</li>
              <li><strong>Cross-region replication</strong> (optional): Asynchronous replication to another region.</li>
            </ol>
          </section>

          <section>
            <h3>Strong Read-After-Write Consistency</h3>
            <p>Pre-2020 S3 had eventual consistency: PUT Ã¢â€ â€™ 200 OK Ã¢â€ â€™ GET might return 404. How S3 achieved strong consistency: PUT writes data to storage nodes FIRST, then writes metadata atomically with version number. GET reads from metadata store (always returns latest). If metadata says object exists Ã¢â€ â€™ data must exist (data written first). This is the "data-before-metadata" pattern.</p>
          </section>

          <section>
            <h3>Multipart Upload Recovery</h3>
            <p>5TB file upload fails at 90%? No problem: 1) Initiate Ã¢â€ â€™ get upload_id. 2) Upload parts independently (each 5MB-5GB). 3) Failed parts retried individually. 4) Complete Ã¢â€ â€™ server assembles parts (metadata only, no data copy!). Incomplete uploads cleaned up by lifecycle rule after 7 days.</p>
          </section>

          <section>
            <h3>Handling Hot Objects</h3>
            <p>Solutions: CDN caching (CloudFront), request coalescing at API layer (1000 concurrent GETs Ã¢â€ â€™ 1 read from data node), read replicas expansion (dynamically add more for hot objects), and pre-signed URLs pointing to CDN.</p>
          </section>

          <section>
            <h3>Garbage Collection</h3>
            <p>Lazy GC: Scanner reads metadata store for live objects, reads data nodes for stored blocks. Blocks NOT referenced Ã¢â€ â€™ marked as garbage. After 48h grace period: reclaimed. Similar to JVM GC, LSM tree compaction.</p>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "Ã¢â€”Å½",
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
            <p>Lifecycle automation: "After 30 days Ã¢â€ â€™ IA, after 90 days Ã¢â€ â€™ Glacier, after 365 days Ã¢â€ â€™ Deep Archive" Ã¢â‚¬â€ applied daily by Lifecycle Manager.</p>
          </section>
          <section>
            <h3>Event Notifications</h3>
            <p>S3 emits events for ObjectCreated, ObjectRemoved, and lifecycle transitions. Sent to Kafka/SQS or Lambda. Use cases: image uploaded Ã¢â€ â€™ trigger thumbnail generation, log uploaded Ã¢â€ â€™ trigger ETL, object deleted Ã¢â€ â€™ update search index.</p>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "Ã¢â€¡â€ ",
      content: (
        <div className="stack-md">
          <section>
            <h3>Erasure Coding vs Replication for Durability</h3>
            <p><strong>Pure replication (3 copies)</strong>: 3Ãƒâ€” storage overhead. Simple, fast recovery. Used for hot tier. <strong>Erasure Coding Ã¢Â­Â (Reed-Solomon)</strong>: S3 Standard uses 6+3 coding (6 data + 3 parity = 9 chunks, survives loss of any 3). Storage overhead: 1.5Ãƒâ€” vs 3Ãƒâ€”. S3 Glacier uses 20+3 coding (1.15Ãƒâ€” overhead). Trade-off: lower storage cost (saves billions/year at exabyte scale) but higher I/O during reconstruction (must read k chunks). Hot tier: 3-copy replication for instant recovery. Cold tier: erasure coding for cost efficiency.</p>
          </section>

          <section>
            <h3>Consistency: Eventual vs Strong Read-After-Write</h3>
            <p>S3 achieved strong read-after-write consistency in December 2020. Before that, GET after PUT might return 404 for 1-2 seconds. How: Metadata service atomically updates "current version" pointer on PUT. GET reads through metadata service. Metadata service uses Raft-like protocol for replication. <strong>Caveat</strong>: LIST operations are still eventually consistent. Interview tip: S3 is strongly consistent for individual GET/PUT/DELETE but LIST is eventually consistent.</p>
          </section>

          <section>
            <h3>Multipart Upload: How Large File Uploads Work</h3>
            <p>Single PUT of 5 TB is impractical: network interruption at 99% wastes hours, client needs 5TB in memory, single TCP connection saturated. Multipart upload: upload parts in PARALLEL (e.g., 100 parts at once Ã¢â€ â€™ 100Ãƒâ€” throughput). Failed parts retried independently. Server side: no data copy on completion (just metadata update). Best practice: lifecycle rule to abort incomplete uploads after 7 days to prevent orphaned storage.</p>
          </section>
        </div>
      ),
    },
  ],
};

