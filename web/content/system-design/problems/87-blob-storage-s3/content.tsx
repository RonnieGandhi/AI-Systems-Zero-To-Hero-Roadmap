import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Total stored objects", calculation: "Given (assumption documented in value)", value: "100+ trillion (S3-scale)" },
  { metric: "Total storage", calculation: "100T x 100 KB", value: "~10 EB logical" },
  { metric: "Requests / sec (global)", calculation: "Given (peak design target)", value: "100M+" },
  { metric: "Avg object size", calculation: "Given (typical workload assumption)", value: "100 KB (highly variable)" },
  { metric: "Metadata per object", calculation: "Given", value: "~1 KB" },
  { metric: "Metadata storage", calculation: "100T x 1 KB", value: "100 PB logical, about 300 PB with 3 replicas of the metadata store" },
  { metric: "Raw capacity if all payload were 3x replicated", calculation: "10 EB x 3", value: "~30 EB before filesystem overhead (cold data uses erasure coding, so the real figure is lower)" },
  { metric: "Data nodes in that upper bound", calculation: "30 EB / 240 TB per node", value: "~125,000 nodes" },
  { metric: "Write throughput", calculation: "Given (peak design target, with heavy overwrite and delete churn)", value: "10M objects/sec" },
  { metric: "Objects written per day at that peak", calculation: "10M x 86,400", value: "~864B/day, so 10M/sec cannot be sustained all day against 100T stored objects" },
  { metric: "Full payload write bandwidth", calculation: "10M x 100 KB", value: "~1 TB/sec peak" },
  { metric: "Replicated hot tier write bandwidth", calculation: "10M x 100 KB x 3", value: "~3 TB/sec including 3 copies" },
  { metric: "Full payload request bandwidth upper bound", calculation: "100M x 100 KB", value: "~10 TB/sec if every request transfers a full object" },
  { metric: "Scrub rate for a 30-day cycle", calculation: "30 EB / 2.6M s = 11.6 TB/s, divided by 125,000 nodes", value: "~93 MB/s of background reads per node" },
  { metric: "Node rebuild time", calculation: "240 TB / (2,000 peers x 100 MB/s throttle = 200 GB/s)", value: "~1,200 s, about 20 minutes" },
  { metric: "Lifecycle event volume", calculation: "10M events/s x 200 B", value: "~2 GB/s, about 0.5 PB for a 3-day Kafka retention" },
];

const kafkaEventDesign = `Topic: object-lifecycle-events
  Partitions: 1,024 (partition by hash(bucket_name, object_key))
  Volume: 10M events/sec x 200 B = 2 GB/sec at peak, about 10K events/sec per partition
  Events: ObjectCreated, ObjectRemoved, ObjectRestoreInitiated, StorageClassTransition
  Retention: 3 days (replay window, billing and audit records go to durable usage logs)
  Producers: Outbox relay that reads the durable event record committed with the metadata
  Consumers: Lifecycle Manager, Garbage Collector, usage metering, audit pipeline

Topic: replication-repair-events
  Partitions: 64 (partition by data_node_id)
  Events: ReplicaLost, ChecksumMismatch, RebuildStarted, RebuildCompleted
  Producers: Anti-entropy scrubber, Placement Service
  Consumers: Replication Repair workers (rebuild the missing copy in the right AZ)

Topic: multipart-upload-events
  Events: UploadInitiated, PartUploaded, UploadCompleted, UploadAborted
  Partition key: upload_id
  Consumers: stale multipart abort job (Lifecycle Manager)

PUT path:
  validate IAM -> write data nodes -> commit metadata + durable event record -> 200
  Async: relay publishes the event, GC scans tombstones, lifecycle rules transition IA to Glacier, repair fixes bit-rot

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
      { what: "Data node dies and chunks drop below 3 replicas", fix: "Heartbeats detect it and survivors re-replicate in parallel, so a 240 TB node rebuilds in about 20 minutes." },
      { what: "A viral bucket overloads one metadata range", fix: "Auto-split the range by load, cache metadata for hot objects, and advise clients to spread key prefixes." },
      { what: "Orphan data piles up from failed metadata commits", fix: "Lazy GC compares metadata with data node blocks and reclaims after a 48-hour grace period." },
    ],
    followUps: [
      "Two clients overwrite the same key at once. How do you stop a lost update?",
      "Metadata commits but Kafka is down. How do lifecycle events still get published?",
      "Why is the metadata index range partitioned instead of hashed when GET is a point lookup?",
    ],
  },
  category: "storage",
  difficulty: "hard",
  companies: ["AWS", "Google", "Microsoft", "Backblaze"],
  relatedConcepts: ["21-storage-types-block-file-object", "24-distributed-file-systems-gfs-hdfs", "27-merkle-tree", "31-system-design-interview-patterns", "38-multi-region-and-disaster-recovery", "22-raid-and-durability-basics"],
  seniorDepth: {
    "slug": "87-blob-storage-s3",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Split a linearizable metadata store from append-only data nodes. Replicate and checksum 3 copies first, then commit metadata last, so a visible object is always durable and reads are strongly consistent.",
      "arch50": "100T objects, 100 PB of metadata, 10M writes per second and 100M requests per second. Metadata is an ordered range partitioned store, multipart upload handles objects above 5 GB (a 5 TB design maximum needs parts near 500 MB), and the Placement Service spreads copies across AZs.",
      "arch75": "Erasure code sealed cold blocks with 6+3 spread 3 per AZ, rebuild a failed 240 TB node in about 20 minutes by repairing from thousands of peers, run lazy GC with a 48-hour grace period, and say what breaks first at 10x. Amazon S3 itself now allows 50 TB objects, and this design assumes 5 TB."
    },
    "preamble": {
      "prompt": "Design an S3-style blob storage system that holds 100+ trillion objects at exabyte scale, serves 100M+ requests per second at peak, targets 11 nines durability, and gives strong read after write consistency.",
      "clarifyingQuestions": [
        {
          "question": "Must a GET or LIST right after a successful PUT see the new object?",
          "why": "We choose strong read after write, which Amazon S3 has offered since December 2020. It forces the metadata commit to be linearizable and to happen only after the bytes are durable, whereas eventual consistency would let us commit metadata first and repair later."
        },
        {
          "question": "What object sizes and upload patterns matter?",
          "why": "A 100 KB average object is metadata and IOPS bound, while a multi-terabyte object is bandwidth bound. A single PUT up to 5 GB and multipart above that, with a 10,000 part cap, set part sizes near 500 MB for a 5 TB design maximum."
        },
        {
          "question": "How cold is the data, and what durability target do we need?",
          "why": "Hot data uses 3 copies for fast reads and repair. Cold data can use 6+3 erasure coding at 1.5x storage instead of 3x, and the 11 nines target decides how fast we must rebuild after a disk or node failure."
        },
        {
          "question": "Do clients upload and download directly, and is multi-region in scope?",
          "why": "Pre-signed URLs keep bulk bytes off the API control plane. Cross-region replication is asynchronous disaster recovery, so strong consistency holds within one authoritative region per bucket."
        }
      ],
      "inScope": [
        "Object metadata store with versioning, conditional writes and ordered LIST",
        "Write path with replication before metadata commit",
        "Multipart upload up to a 5 TB design maximum",
        "Replication for hot data and erasure coding for cold data",
        "Failure repair, scrubbing and garbage collection",
        "Pre-signed URLs and lifecycle tier transitions"
      ],
      "outOfScope": [
        "Client SDK and console implementation",
        "Object processing such as thumbnails, transcoding and queries",
        "Billing and pricing logic",
        "Designing disks, servers or raw block storage hardware"
      ],
      "assumptions": [
        "100T objects of about 100 KB with about 1 KB of metadata each, so about 10 EB of payload and 100 PB of metadata",
        "10M object writes per second and 100M requests per second as peak design targets, with 1 TB per second of payload writes",
        "Data nodes hold 240 TB each, so about 125,000 nodes in the all-replicated upper bound",
        "A 5 TB maximum object size and 10,000 part cap as design assumptions, since Amazon S3 itself now allows 50 TB objects",
        "Strong consistency inside the authoritative region of a bucket, and asynchronous cross-region replication"
      ]
    },
    "probes": [
      {
        "question": "Why must metadata be committed last, and what happens if the commit fails?",
        "answer": "The metadata commit is what makes an object visible, so it must come after the bytes are safe. The Object Service asks the Placement Service for 3 nodes in 3 AZs, streams the data, waits for 3 acknowledgements with verified checksums, and only then commits the version record, current-version pointer and durable event record in one metadata transaction. A GET or LIST right after the 200 therefore sees the object, and a visible object always has 3 durable copies. If the commit fails, the bytes are orphans that nobody references, and lazy GC reclaims them after 48 hours. The failure mode to watch is a spike in orphan bytes, which usually means metadata timeouts, so we alert on orphan growth versus ingest.",
        "level": "senior"
      },
      {
        "question": "Two clients overwrite the same key at the same moment. Who wins, and how do you stop a lost update?",
        "answer": "The metadata store orders them. Each version has its own record, and the current-version pointer is changed with a compare-and-swap inside a single transaction, so exactly one write is ordered last and the other becomes the previous version in a versioned bucket. A client that must not clobber another sends If-None-Match: * to create only when absent, or If-Match with an ETag to replace only the version it read. The loser gets 412 Precondition Failed. Because the version record and pointer share one partition, this is a single partition transaction and does not need two-phase commit. The cost is a hot key serializing at the rate one partition can commit, so a heavily overwritten key needs a client side queue.",
        "level": "senior"
      },
      {
        "question": "Why is the metadata index range partitioned, when GET is a point lookup?",
        "answer": "LIST must return keys in order with a prefix and a continuation token, and it must be strongly consistent. If we hashed keys for point lookups, we would need a second ordered index and every PUT would update both, which is a cross-partition transaction on every write. So we keep one authoritative index ordered by (bucket, key), with the version records and pointer for a key stored together. Point lookups use a cached partition map, and LIST is a range scan. The cost is that sequential key prefixes such as timestamps concentrate load on one range. Mitigations are splitting ranges by load as well as size, caching metadata for hot objects, and advising clients to spread prefixes. We alert when a single range exceeds a request threshold such as 10K requests per second.",
        "level": "senior"
      },
      {
        "question": "How do you cut the 3x storage cost for cold data without risking durability?",
        "answer": "Keep 3 copies for hot data, because reads need no reconstruction and repair is a simple copy. When lifecycle policy marks data cold, say after 30 days, seal packed 64 MB blocks and erasure code them with Reed-Solomon 6+3, which stores 9 fragments for 1.5x overhead instead of 3x and survives any 3 fragment losses. Placing 3 fragments in each of 3 AZs means a whole AZ outage still leaves 6 fragments, which is exactly enough to read, but there is no margin for a further loss until repair finishes. Reconstruction must read 6 fragments to rebuild one, so repair I/O and read latency on a degraded stripe rise. We code sealed blocks rather than individual 100 KB objects, because a 100 KB object split 6 ways yields tiny fragments. The 6+3 profile is illustrative and not a claim about S3 internals.",
        "level": "senior"
      },
      {
        "question": "A 5 TB upload fails at 90 percent. How does multipart upload recover?",
        "answer": "Initiate returns an upload_id, and the client uploads numbered parts in parallel and retries only failed ones, keyed by upload_id and part_number, so a retry is idempotent. S3 allows at most 10,000 parts, so a 5 TB object needs parts of about 500 MB or larger (S3 allows up to 5 GB each), which is why a 100 MB default is wrong for the biggest objects. The coordinator stores each part's ETag, checksum and placement in the metadata store, and Complete takes the ordered ETag list and commits the object by metadata only, so no bytes are copied. Complete is idempotent for the same manifest. Incomplete uploads are aborted after 7 days, and the GC must treat uploaded parts as live until then. The failure mode is abandoned uploads that quietly accumulate, so we alert on multipart storage growth.",
        "level": "staff"
      },
      {
        "question": "A data node holding 240 TB dies. How do you keep 11 nines durability?",
        "answer": "The Placement Service detects the loss through heartbeats and starts repair within minutes, because durability depends on how long a chunk stays below 3 copies. The failed node's chunks are spread across thousands of peers, so each lost chunk is copied from a surviving replica to a new node, throttled at 100 MB/s per node. With 2,000 peers contributing, that is 200 GB/s and the 240 TB rebuild takes about 1,200 seconds, roughly 20 minutes. A single node rebuilding alone at 100 MB/s would take about 28 days, which is why distribution matters. Background scrubbing reads every block each 30 days, which at 125,000 nodes is about 93 MB/s per node, and any checksum mismatch triggers repair from a healthy copy. We alert when any chunk falls below 2 replicas.",
        "level": "staff"
      },
      {
        "question": "How does garbage collection avoid deleting a live object, and when does it reclaim space?",
        "answer": "On delete in an unversioned bucket, we remove the current mapping at once and schedule the physical bytes for reclamation. In a versioned bucket, delete adds a delete marker and older versions stay addressable until lifecycle removes them. The scanner compares the set of chunks referenced by metadata with the chunks present on data nodes. Unreferenced chunks are marked, and they are reclaimed only after a 48-hour grace period, so an in-flight write whose metadata commit has not landed is never deleted. Uploaded multipart parts count as referenced until the upload completes or is aborted after 7 days. Compaction then rewrites sparse volumes to free space. The risk is a bug that frees live data, so reclamation is gated by a second metadata check right before deletion, and we alert when reclamation lag exceeds 48 hours.",
        "level": "staff"
      },
      {
        "question": "How do pre-signed URLs keep bulk bytes off the API tier without becoming a security hole?",
        "answer": "The control plane signs a URL with HMAC-SHA256 over the method, bucket, key, expiry, and optional content type and checksum constraints, with a short expiry such as 15 minutes. The client sends the bytes straight to a regional data endpoint, which validates the signature, expiry and scope before accepting them. Gateway CPU, NIC and connection capacity then scale with control requests and not with payload bytes. At 1 TB per second of writes, proxying the bytes through the API tier would require far more gateway capacity. The risk is a leaked URL, so expiry is short, the scope is a single key and method, and revoking the signer's credentials invalidates outstanding URLs. We alert on signature failure rates, which signal attacks or clock skew.",
        "level": "senior"
      },
      {
        "question": "The metadata commit succeeds but Kafka is down. How do lifecycle events still get published?",
        "answer": "The event record is written in the same metadata transaction as the version and pointer, so an event exists if and only if the object committed. A relay reads the durable record and publishes it to the 1,024 partition object-lifecycle-events topic, retrying until Kafka accepts it. Object visibility never depends on Kafka, and at 10M events per second the lag simply grows while Kafka is out. Delivery is at least once, so consumers such as GC, metering and audit must dedupe on the event id. The cost is a bounded backlog, so we alert on relay lag and size the outbox for the longest outage we tolerate.",
        "level": "staff"
      },
      {
        "question": "What breaks first when traffic grows 10x?",
        "answer": "The metadata tier breaks first. Data nodes scale out by adding more of the 125,000 nodes, but 100M requests per second becomes 1B, and every request is a metadata read or transaction. A viral bucket or a sequential prefix can push one range past what a single partition commits, so we split ranges by load, cache metadata for hot objects, and put range maps in the gateways. Second is background load, because scrubbing and repair traffic grows with capacity, so we throttle repair per node. Third is the Kafka event stream, which at 10x is about 20 GB/s and needs more partitions. We alert on per-range request rate and on commit latency p99 above 50 ms.",
        "level": "senior"
      }
    ],
    "evolution": [
      { "phase": "Phase 1: Single-region object store", "description": "Ordered transactional metadata store plus replicated data nodes. PUT, GET, DELETE and LIST with 3x replication across AZs and checksums on every block.", "components": ["Metadata store", "Data nodes (RF=3)", "API gateway", "Placement service"], "trigger": "Storage cost or object count outgrows a single metadata cluster, or large uploads start failing" },
      { "phase": "Phase 2: Scale to S3-level", "description": "Multipart upload, pre-signed URLs, versioning, lifecycle rules and 6+3 erasure coding for cold sealed blocks, with load-based range splits in the metadata store.", "components": ["Multipart coordinator", "Pre-signed URL service", "Lifecycle Manager", "Erasure coding pipeline", "Garbage collector"], "trigger": "Cold data dominates capacity and 3x replication becomes the largest cost" },
      { "phase": "Phase 3: Global storage", "description": "Asynchronous cross-region replication, one authoritative region per bucket, distributed repair and scrubbing at exabyte scale.", "components": ["Cross-region replication", "Regional metadata authority", "Distributed repair and scrubbing", "Storage analytics"], "trigger": "Regional durability requirements or data residency rules" }
    ],
    "operational": {
      "slos": [
        { "metric": "PUT and GET latency p99 for objects up to 1 MB", "target": "< 100ms", "rationale": "Covers a metadata lookup plus one data node read, or 3 parallel replica writes plus a metadata commit" },
        { "metric": "Durability", "target": "99.999999999% (11 nines)", "rationale": "Three AZ replicas or 6+3 coding, checksums, scrubbing every 30 days and fast repair" },
        { "metric": "Read-after-write consistency", "target": "100%", "rationale": "Metadata is committed only after data replication, so a GET after a successful PUT always finds the object" },
        { "metric": "GC reclamation lag", "target": "< 48 hours", "rationale": "Deleted objects should not accumulate storage cost" },
        { "metric": "Degraded replica repair", "target": "Begin within minutes, and finish a 240 TB node in about 20 minutes", "rationale": "The window below 3 copies is when a second failure can cause data loss" }
      ],
      "incidents": [
        { "scenario": "Data node failure with under-replicated chunks", "detection": "Replication factor drops below 3 for chunks, or node health checks fail", "mitigation": "Re-replicate from surviving replicas across thousands of peers, reassign chunks via the placement service, and alert if RF drops below 2" },
        { "scenario": "Metadata range overload (hot bucket)", "detection": "A single range p99 exceeds 200ms with throttling errors on hot key prefixes", "mitigation": "Split the range by load, advise clients to spread key prefixes, and enable metadata caching for hot objects" },
        { "scenario": "Orphan data accumulation from failed writes", "detection": "Storage growth outpaces the ingestion rate while the GC scanner discovers unmatched chunks", "mitigation": "Accelerate the GC scanner, identify the failing write pattern, and run a metadata reconciliation job" },
        { "scenario": "Kafka outage during peak writes", "detection": "Outbox relay lag grows and consumer groups stall", "mitigation": "Writes continue because events sit in the durable outbox, the relay catches up after recovery, and consumers dedupe replayed events" }
      ],
      "costDrivers": ["Storage (up to 30 EB raw if everything were 3x replicated)", "Data node hardware (about 125,000 nodes in that bound)", "Cross-region replication bandwidth", "Metadata store (100 PB logical at 1 KB per object)"],
      "multiRegion": "Data is replicated across AZs within the authoritative region of each bucket. Cross-region replication is asynchronous for disaster recovery. Strong read after write is guaranteed within the authoritative namespace region, so global writes route to one authority per bucket or need an explicitly designed synchronous protocol. Pre-signed URLs are scoped to a regional data endpoint."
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
            <li><strong>Low Latency</strong>: First byte in under 100 ms for most objects, and p99 PUT or GET under 100 ms for objects up to 1 MB</li>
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
          <p>Run this math before you size data nodes. Total exabytes and object count determine metadata store pressure. Replication factor then determines the raw storage multiplier. Treat the 30 EB figure as an upper bound, since cold data uses 1.5x erasure coding. The 10M writes per second is a peak target, because sustaining it for a day would write 864B objects.</p>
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
              <li>The client calls the API Gateway, which forwards to the Object Service. It authenticates and authorizes the request.</li>
              <li>If the object is larger than 5 GB, the request must use multipart upload.</li>
              <li>The Object Service asks the Placement Service where to store 3 replicas, one per AZ.</li>
              <li>The Object Service streams the data to the primary data node.</li>
              <li>The primary replicates to the secondary nodes using the chosen replication protocol.</li>
              <li>After all 3 replicas are written and checksums are verified, one metadata transaction commits the new object version, the current-version pointer, and a durable lifecycle event record.</li>
              <li>The metadata commit is the last step, so the object becomes visible only after durable data exists. If a replica node fails mid-write, the Placement Service picks a replacement and the write continues.</li>
            </ol>
          </section>

          <section>
            <h3>Read Path (GET Object)</h3>
            <p>The GET path is simpler but still metadata-first. Query the current version and data locations, then stream from the closest healthy replica.</p>
            <ol>
              <li>The client calls the API Gateway, which forwards to the Object Service.</li>
              <li>The Object Service queries the Metadata Store with (bucket, key).</li>
              <li>It gets the data locations, such as <code>[{"{dn-17, vol-3, blob-9f3a}"}, ...]</code>.</li>
              <li>It selects the closest and healthiest data node.</li>
              <li>The data node streams data directly to the client.</li>
              <li>The checksum is verified on the fly.</li>
              <li>On a checksum mismatch, the read tries the next replica and triggers repair.</li>
            </ol>
            <p>For small objects below 256 KB, cache metadata and payloads in Redis or memory when the hot object rate justifies it. Key cached reads by object version or invalidate them from the same metadata commit path so a successful overwrite or delete cannot leave stale data behind. For large objects, use range requests so clients can download different byte ranges in parallel.</p>
          </section>

          <section>
            <h3>Data Node: Block Format</h3>
            <p>Storage is organized as an <strong>append only volume file</strong> (log structured). The volume file contains fixed-size 64 MB blocks appended sequentially, similar to chunk abstractions in a <Link prefetch={false} href="/system-design/core-concepts/24-distributed-file-systems-gfs-hdfs" className="content-internal-link">Distributed File System (HDFS)</Link>. Objects of 64 MB or more span multiple blocks. Multiple small objects are packed into a single 64 MB block to avoid wasted space. Each volume keeps an index from blob_id to (block, offset, length), which gives O(1) random access. In the all-replicated upper bound each node holds about 2.4B blobs (300T copies over 125,000 nodes), so the index is about 77 GB at 32 bytes per entry. It lives on local SSD with hot entries cached in memory. Because the metadata store records only the blob_id, compaction can move data inside a volume without touching metadata. Deletion marks the version or block references unreachable, and compaction later reclaims the physical space. Sealed blocks of cold data are the unit that gets erasure coded.</p>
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
            <h3>Metadata Store (ordered, transactional key-value store)</h3>
            <p>Primary key: <code>(bucket_name, object_key, version_id)</code>. A store in the style of FoundationDB or Spanner fits, because it offers ordered keys, range scans and multi-key transactions inside a partition. All versions of a key sit in the same range as its current-version pointer, so an overwrite is a single partition transaction.</p>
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
    {"object_start": 0, "length": 2457600, "node_id": "dn-17", "volume_id": "vol-3", "blob_id": "9f3a"},
    {"object_start": 0, "length": 2457600, "node_id": "dn-42", "volume_id": "vol-1", "blob_id": "9f3a"},
    {"object_start": 0, "length": 2457600, "node_id": "dn-63", "volume_id": "vol-7", "blob_id": "9f3a"}
  ],
  "custom_metadata": { "x-amz-meta-photographer": "Alice" },
  "delete_marker": false,
  "created_at": "2026-03-14T10:00:00Z",
  "version_generation": 17
}`} />
          </section>
          <section>
            <h3>Object and Listing Indexes</h3>
            <CodeBlock language="text" code={`Authoritative namespace index (one ordered index, range partitioned by key):
  (bucket_name, object_key, version_id) -> version record + data locations
  (bucket_name, object_key)             -> current_version_id (pointer, stored next to its versions)
  Delete markers are versions. A commit touches one key, so it is one partition transaction.
  GET/HEAD find the range through a cached partition map. LIST range scans by prefix with a continuation cursor.
  Ranges split by size and by request load, so a hot prefix gets its own range.

Multipart state:
  (bucket_name, object_key, upload_id) -> uploaded part numbers, ETags, checksums, placement

Durable event record:
  stored in the same range and committed in the same transaction as the version, read by the outbox relay`} />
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
              <li><strong>Background scrubbing</strong>: Continuously scrub stored blocks so every block is checked at least every 30 days. In the all-replicated upper bound that is about 93 MB/s of reads per node (30 EB over 30 days across 125,000 nodes). Any checksum mismatch triggers repair from a healthy replica.</li>
              <li><strong>Rebuild on failure</strong>: Placement Service detects failure through heartbeat and triggers re-replication, throttled at 100 MB/s per node. A failed 240 TB node has its chunks spread over thousands of peers, so with 2,000 peers the aggregate is 200 GB/s and the rebuild takes about 20 minutes. One node rebuilding alone would need about 28 days.</li>
              <li><strong>Erasure coding for cold data</strong>: An example RS 6+3 profile can lose any 3 fragments and still recover, with 1.5x storage overhead versus 3x full replication. Placing 3 fragments in each AZ lets the data survive a whole AZ outage with no margin left. This is an illustrative coding profile, not a claim about S3 internals.</li>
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
            <p>Lazy GC: The scanner reads the metadata store for live objects, and reads data nodes for stored blocks. Blocks not referenced are marked as garbage, and parts of in-progress multipart uploads count as referenced. After a 48-hour grace period and a final metadata check, they are reclaimed, similar to JVM garbage collection and LSM tree compaction. The grace period protects writes whose metadata commit is still in flight.</p>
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
                { tier: "Glacier Flexible Retrieval", use: "Rare archive access", dur: "11 nines", avail: "99.99% after restore", access: "Minutes to 12 hours depending on the restore tier" },
                { tier: "Deep Archive", use: "Long term archive", dur: "11 nines", avail: "99.99% after restore", access: "Up to 12 hours (standard) or 48 hours (bulk) after restore" },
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
                  <li>Background scrubbing compares checksums (4 min)</li>
                </ul>
              </li>
              <li>Split metadata store (bucket, key, version, replica locations) from blob data (append only volumes on data nodes), establishing the defining architectural boundary.</li>
              <li>Write path order matters: stream data to 3 replicas and verify checksums first, then atomically publish the current metadata state. The linearizable metadata commit provides the namespace visibility guarantee in this design.</li>
              <li>Multipart upload for objects &gt; 5 GB: upload parts independently, then complete assembly by updating metadata only with no data copy.</li>
              <li>An illustrative 6+3 erasure coding profile yields 1.5x storage overhead versus 3x for hot replication and survives loss of any 3 fragments.</li>
              <li>Background scrubbing covers the stored corpus continuously with every block targeted at least every 30 days, while any bit-rot detected on read triggers re-replication from a healthy copy.</li>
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
            <p style={{ marginTop: "1rem" }}><strong>Erasure Coding ⭐ (Reed-Solomon)</strong>: An illustrative 6+3 scheme stores 6 data fragments plus 3 parity fragments, so it has 1.5x storage overhead and survives loss of any 3 fragments. A wider scheme such as 10+4 would cost 1.4x but cannot place fragments so that one AZ holds no more than the 4 it can lose. These are design choices rather than claims about undisclosed S3 internals. The trade-off is lower storage cost with higher reconstruction I/O because recovery must read enough surviving fragments. Hot tier: 3 copy replication for simpler fast recovery. Cold tier: erasure coding for cost efficiency.</p>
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
