import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Users", calculation: "Given (assumption documented in value)", value: "500M" },
  { metric: "Avg files per user", calculation: "Given (typical workload assumption)", value: "200" },
  { metric: "Total files", calculation: "Given (assumption documented in value)", value: "100B" },
  { metric: "Avg file size", calculation: "Given (typical workload assumption)", value: "500 KB" },
  { metric: "Total storage", calculation: "100B × 500 KB", value: "50 PB" },
  { metric: "With replication (3x)", calculation: "Given (assumption documented in value)", value: "150 PB" },
  { metric: "DAU", calculation: "Given (product assumption)", value: "100M" },
  { metric: "Files synced / day", calculation: "Given", value: "1B" },
  { metric: "Uploads / sec", calculation: "1B ÷ 86400", value: "~12K" },
  { metric: "Reads / sec", calculation: "Given", value: "~50K" },
  { metric: "Avg file change (delta)", calculation: "Given (typical workload assumption)", value: "50 KB (10% of file)" },
];

const ftRows = [
  { concern: "Chunk loss in S3", solution: "S3 provides 11 nines durability. Cross-region replication for DR" },
  { concern: "Metadata DB loss", solution: "PostgreSQL with synchronous replication to standby. Daily backups to S3" },
  { concern: "Partial upload failure", solution: "Resumable uploads: client retries only failed chunks" },
  { concern: "Sync conflict", solution: "Conflicted copy created; no data loss" },
  { concern: "Client crash mid-sync", solution: "On restart, client compares local state with server → resync delta" },
  { concern: "Dedup reference counting", solution: "Chunk's reference_count decremented on file delete. Chunk deleted only when count = 0 (background GC)" },
];



const kafkaEventDesign = `Topic: dropbox_google_drive-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "dropbox_google_drive-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: dropbox_google_drive-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design Dropbox / Google Drive (File Storage + Sync): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "25-dropbox-google-drive",
      stars: 4,
  category: "storage",
  difficulty: "medium",
  companies: ["Dropbox","Google","Microsoft","Apple"],
  relatedConcepts: ["21-storage-types-block-file-object","24-distributed-file-systems-gfs-hdfs","27-merkle-tree","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "25-dropbox-google-drive",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch50": "Show domain depth beyond the baseline: async pipelines, consistency semantics, and operational SLOs.",
    "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  "preamble": {
    "prompt": "Design Design Dropbox / Google Drive (File Storage + Sync).",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: File chunking & deduplication, Delta sync (rsync), Conflict resolution?",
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
      "File chunking & deduplication",
      "Delta sync (rsync)",
      "Conflict resolution",
      "Block-level storage",
      "Metadata DB design",
      "Notification of changes across devices"
    ],
    "outOfScope": [
      "Client desktop/mobile app implementation",
      "End-user file preview rendering for every format",
      "Building raw block storage hardware"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for dropbox google drive in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design File chunking & deduplication?",
      "answer": "File chunking & deduplication: split files into 4MB chunks; content-hash (SHA-256) each chunk. Dedup: identical hash → store once, reference count. Upload only missing chunks (rsync-style). Metadata maps file → ordered chunk hash list.",
      "level": "senior"
    },
    {
      "question": "How would you design delta sync (rsync)?",
      "answer": "delta sync (rsync): rolling hash (Rabin fingerprint) finds changed 4KB blocks without full file compare. Client sends weak hashes; server returns strong hash mismatches → client uploads delta blocks only. Bandwidth savings 90%+ on small edits.",
      "level": "senior"
    },
    {
      "question": "How would you design conflict resolution?",
      "answer": "conflict resolution: detect conflict via version vector or file revision. Strategies: last-writer-wins (simple), keep both copies (Dropbox), or OT/CRDT for text. User prompt for manual merge on binary files. Never silent overwrite without user ack.",
      "level": "senior"
    },
    {
      "question": "How would you design block-level storage?",
      "answer": "block-level storage: chunks addressed by content hash in object store — immutable, deduplicated. Metadata DB maps (user, path) → chunk list + revision. Garbage collect unreferenced chunks after retention. Encrypt at rest per tenant key optional.",
      "level": "staff"
    },
    {
      "question": "How would you design metadata DB design?",
      "answer": "metadata DB design: SQL for path tree, permissions, revision history. Blobs never in DB — only chunk hash refs. Index on (user_id, parent_path). Soft delete with tombstone; purge async after 30 days.",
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
      "description": "Monolith or minimal services proving core dropbox google drive flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design Dropbox / Google Drive (File Storage + Sync)",
  order: 25,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Upload files</strong>: Upload files of any type and size (up to 50 GB)</li>
          <li><strong>Download files</strong>: Download any stored file</li>
          <li><strong>Sync</strong>: Automatically sync files across multiple devices (desktop, mobile, web)</li>
          <li><strong>File versioning</strong>: Maintain version history; rollback to previous versions</li>
          <li><strong>Sharing</strong>: Share files/folders with other users via link or email (view/edit permissions)</li>
          <li><strong>Offline access</strong>: Work offline; sync changes when reconnected</li>
          <li><strong>Conflict resolution</strong>: Handle simultaneous edits of the same file by multiple users</li>
          <li><strong>Notifications</strong>: Notify users when shared files are modified</li>
          <li><strong>Folder structure</strong>: Support hierarchical folder organization</li>
          <li><strong>Deduplication</strong>: Don't store duplicate files/chunks multiple times</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Durability</strong>: 99.999999999% (11 nines): files must NEVER be lost</li>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Consistency</strong>: Strong consistency for metadata (file exists or doesn't); eventual consistency for sync propagation</li>
          <li><strong>Low Latency Sync</strong>: Changes propagated to other devices within seconds</li>
          <li><strong>Bandwidth Efficiency</strong>: Minimize data transfer (send only changed portions of files)</li>
          <li><strong>Scalability</strong>: 500M+ users, billions of files, exabytes of storage</li>
          <li><strong>Security</strong>: End-to-end encryption, access control</li>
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
            <h3>Chunking: The Key Innovation</h3>
            <p><strong>Why chunk files?</strong> Delta sync (if a 1 GB file changes slightly, only upload the changed chunks), Deduplication (identical chunks across files/users stored only once), Parallel upload (multiple chunks simultaneously), Resumable upload (restart from last successful chunk).</p>
            <p><strong>Chunking Algorithm: Content-Defined Chunking (CDC)</strong> (⭐): Fixed-size chunks have a problem: inserting 1 byte at the beginning shifts all chunk boundaries. CDC uses a rolling hash (Rabin fingerprint) to find content-defined boundaries that are stable: inserting data only affects the chunk where insertion happened. Hash each chunk with SHA-256 for content-addressable storage. Before uploading, check if chunk hash already exists → skip upload.</p>
            <CodeBlock language="python" code={"def chunk_file(data):\n    chunks = []\n    window_size = 48  # bytes\n    min_chunk = 256 * 1024    # 256 KB minimum\n    max_chunk = 8 * 1024 * 1024  # 8 MB maximum\n    target_chunk = 4 * 1024 * 1024  # 4 MB target\n    \n    position = 0\n    chunk_start = 0\n    \n    while position < len(data):\n        hash = rabin_hash(data[position:position+window_size])\n        chunk_size = position - chunk_start\n        \n        if (hash % target_chunk == 0 and chunk_size >= min_chunk) or chunk_size >= max_chunk:\n            chunks.append(data[chunk_start:position])\n            chunk_start = position\n        \n        position += 1\n    \n    chunks.append(data[chunk_start:])\n    return chunks"} />
          </section>
          <section>
            <h3>Desktop Sync Agent (Client-Side)</h3>
            <ul>
              <li><strong>File system watcher</strong>: Monitors local folder for changes (inotify/FSEvents/ReadDirectoryChangesW)</li>
              <li><strong>On file change</strong>: Chunk file using CDC, hash each chunk, compare with known hashes, upload only new chunks to Block Server, send updated metadata to Metadata Service</li>
              <li><strong>On remote change notification</strong>: Receive notification, fetch new metadata, compare chunk lists, download only missing/changed chunks, reconstruct file locally</li>
            </ul>
          </section>
          <section>
            <h3>Block Server</h3>
            <ul>
              <li><strong>Upload flow</strong>: Receive chunk data + SHA-256 hash → verify hash → compress (LZ4/zstd) → encrypt (AES-256) → upload to S3 → return chunk reference</li>
              <li><strong>Download flow</strong>: Reverse: fetch from S3 → decrypt → decompress → verify hash → return to client</li>
            </ul>
          </section>
          <section>
            <h3>Metadata Service</h3>
            <ul>
              <li>Manages file/folder tree, chunk references, sharing permissions, version history</li>
              <li>Database: PostgreSQL (ACID transactions for file operations)</li>
              <li>Cache: Redis (frequently accessed file metadata)</li>
              <li><strong>On file update</strong>: Begin transaction, create new version entry, update chunk list, commit, publish file-changed event to Kafka</li>
            </ul>
          </section>
          <section>
            <h3>Notification Service</h3>
            <ul>
              <li>Purpose: Notify other devices and shared users when a file changes</li>
              <li>WebSocket/Long Polling: Each connected client maintains a persistent connection</li>
              <li>Kafka consumer receives file-changed event → looks up all devices/users → push via WebSocket</li>
              <li>Offline devices: When reconnecting, query Metadata Service for all changes since last_sync_timestamp</li>
            </ul>
          </section>
          <section>
            <h3>Conflict Resolution</h3>
            <p><strong>Dropbox approach</strong> (⭐): Save both versions: report.docx and report (Alice's conflicted copy).docx. User manually resolves. Simple, no data loss, user resolves.</p>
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
            <h3>Upload File</h3>
            <CodeBlock language="http" code={"POST /api/v1/files/upload/init\n{\n  \"file_name\": \"report.pdf\",\n  \"file_size\": 10485760,\n  \"parent_folder_id\": \"folder-uuid\",\n  \"chunk_hashes\": [\"sha256:abc...\", \"sha256:def...\", \"sha256:ghi...\"]\n}\nResponse: 200 OK\n{\n  \"file_id\": \"file-uuid\",\n  \"upload_id\": \"upload-uuid\",\n  \"chunks_needed\": [\"sha256:def...\"],    // only chunks not already stored (dedup!)\n  \"upload_urls\": {\n    \"sha256:def...\": \"https://s3.presigned-url...\"\n  }\n}"} />
          </section>
          <section>
            <h3>Upload Chunk</h3>
            <CodeBlock language="http" code={"PUT {presigned_upload_url}\nContent-Type: application/octet-stream\nBody: [chunk binary data]"} />
          </section>
          <section>
            <h3>Complete Upload</h3>
            <CodeBlock language="http" code={"POST /api/v1/files/upload/complete\n{\n  \"upload_id\": \"upload-uuid\",\n  \"chunk_hashes_ordered\": [\"sha256:abc...\", \"sha256:def...\", \"sha256:ghi...\"]\n}"} />
          </section>
          <section>
            <h3>Download File</h3>
            <CodeBlock language="http" code={"GET /api/v1/files/{file_id}/download\nResponse: 200 OK\n{\n  \"chunks\": [\n    {\"hash\": \"sha256:abc...\", \"url\": \"https://s3.presigned...\", \"size\": 4194304},\n    {\"hash\": \"sha256:def...\", \"url\": \"https://s3.presigned...\", \"size\": 4194304},\n    ...\n  ]\n}"} />
          </section>
          <section>
            <h3>Share File</h3>
            <CodeBlock language="http" code={"POST /api/v1/files/{file_id}/share\n{\n  \"user_email\": \"alice@example.com\",\n  \"permission\": \"edit\"     // \"view\" or \"edit\"\n}"} />
          </section>
          <section>
            <h3>Get Changes Since</h3>
            <CodeBlock language="http" code={"GET /api/v1/sync/changes?since=1710320000&cursor=abc123"} />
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
            <h3>PostgreSQL: File Metadata</h3>
            <CodeBlock language="sql" code={"CREATE TABLE files (\n    file_id         UUID PRIMARY KEY,\n    owner_id        UUID NOT NULL,\n    name            VARCHAR(256) NOT NULL,\n    parent_id       UUID,                   -- parent folder\n    is_folder       BOOLEAN DEFAULT FALSE,\n    size            BIGINT,\n    mime_type       VARCHAR(128),\n    current_version INT DEFAULT 1,\n    is_deleted      BOOLEAN DEFAULT FALSE,  -- soft delete\n    created_at      TIMESTAMP,\n    updated_at      TIMESTAMP,\n    UNIQUE (parent_id, name, owner_id),     -- no duplicate names in same folder\n    INDEX idx_owner (owner_id),\n    INDEX idx_parent (parent_id)\n);"} />
          </section>
          <section>
            <h3>PostgreSQL: File Versions</h3>
            <CodeBlock language="sql" code={"CREATE TABLE file_versions (\n    version_id      UUID PRIMARY KEY,\n    file_id         UUID REFERENCES files,\n    version_number  INT,\n    size            BIGINT,\n    chunk_hashes    TEXT[],                  -- ordered list of chunk hashes\n    modified_by     UUID,\n    created_at      TIMESTAMP,\n    UNIQUE (file_id, version_number)\n);"} />
          </section>
          <section>
            <h3>PostgreSQL: Chunks (Content-Addressable)</h3>
            <CodeBlock language="sql" code={"CREATE TABLE chunks (\n    chunk_hash      VARCHAR(64) PRIMARY KEY, -- SHA-256\n    size            INT,\n    storage_path    TEXT,                     -- S3 key\n    reference_count INT DEFAULT 1,           -- for garbage collection\n    compressed_size INT,\n    created_at      TIMESTAMP\n);"} />
          </section>
          <section>
            <h3>PostgreSQL: Sharing</h3>
            <CodeBlock language="sql" code={"CREATE TABLE sharing (\n    share_id        UUID PRIMARY KEY,\n    file_id         UUID REFERENCES files,\n    shared_with     UUID,                    -- user_id\n    permission      ENUM('view', 'edit'),\n    shared_by       UUID,\n    created_at      TIMESTAMP,\n    UNIQUE (file_id, shared_with)\n);"} />
          </section>
          <section>
            <h3>S3: Chunk Storage</h3>
            <CodeBlock language="text" code={"Bucket: file-chunks\nKey:    chunks/{sha256_hash_prefix_2chars}/{full_sha256_hash}\nValue:  encrypted, compressed chunk binary data"} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="text" code={"Topic: file-events      (created, updated, deleted, shared)\nTopic: sync-events      (per-user sync notifications)"} />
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
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftRows}
          />
          <section>
            <h3>Specific: Data Integrity</h3>
            <ol>
              <li><strong>End-to-end checksums</strong>: SHA-256 computed client-side before upload → verified server-side after upload → verified again on download</li>
              <li><strong>Encryption</strong>: Client-side encryption (optional, user holds keys) or server-side AES-256 with per-user keys managed by KMS</li>
              <li><strong>Immutable chunk storage</strong>: Chunks are write-once, never modified → eliminates corruption risk</li>
            </ol>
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
            <h3>Bandwidth Optimization</h3>
            <ul>
              <li><strong>Delta sync</strong>: Only upload changed chunks (CDC ensures minimal chunks change)</li>
              <li><strong>Compression</strong>: LZ4 (fast) or zstd (better ratio) applied to each chunk</li>
              <li><strong>Deduplication</strong>: Same file uploaded by 1000 users → stored once. Cross-user dedup: hash-based. Storage savings: 30-50%</li>
            </ul>
          </section>
          <section>
            <h3>Storage Tiering</h3>
            <ul>
              <li>Hot storage (SSD-backed S3): Files accessed in last 30 days</li>
              <li>Warm storage (S3 Standard): Files accessed in last 90 days</li>
              <li>Cold storage (S3 Glacier): Files not accessed in 90+ days</li>
              <li>Automatic tiering based on last access timestamp</li>
            </ul>
          </section>
          <section>
            <h3>Quota Management</h3>
            <ul>
              <li>Free tier: 15 GB; Paid tiers: 100 GB, 2 TB, unlimited</li>
              <li>Track usage: user_storage_used = sum(unique chunks owned by user)</li>
              <li>Shared files: storage counted against the file owner, not the viewer</li>
            </ul>
          </section>
          <section>
            <h3>Team/Enterprise Features</h3>
            <ul>
              <li>Admin console, audit log, DLP (scan files for sensitive content)</li>
              <li>Legal hold (prevent deletion under legal investigation)</li>
              <li>Single Sign-On (SSO) with SAML/OIDC integration</li>
            </ul>
          </section>
          <section>
            <h3>Real-Time Collaborative Editing (Google Docs Extension)</h3>
            <ul>
              <li>Beyond file-level sync: character-level real-time collaboration</li>
              <li><strong>Operational Transform (OT)</strong>: Central server transforms concurrent operations</li>
              <li><strong>CRDT</strong>: Each character has unique ID, merge operations are commutative and idempotent: no central coordination needed</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Separate metadata (file tree, permissions) from blob storage (chunks in object store) — interviewers expect this split on day one.</li>
              <li>Explain content-defined chunking (CDC) over fixed-size blocks: a 1-byte edit should upload one chunk, not the entire file.</li>
              <li>Use content hashes for deduplication — identical chunks across users and versions are stored once, saving 30–50% storage.</li>
              <li>Apply Consistent Hashing to map chunk hashes to storage nodes for even distribution and minimal reshuffling on scale-out.</li>
              <li>Describe the sync protocol: client lists local hashes → server returns missing chunks → client uploads deltas only.</li>
              <li>Address conflict resolution for concurrent edits on the same file — version vectors or last-modified timestamps with merge policies.</li>
              <li>Quantify bandwidth savings with Back-of-the-Envelope Estimation: CDC reduces a 100 MB re-upload to ~4 MB for a small edit.</li>
              <li>Common pitfall: uploading the full file on every save instead of block-level delta sync with hash-based dedup.</li>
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
            <h3>Fixed-Size Chunking vs Content-Defined Chunking (CDC)</h3>
            <p>Fixed-size chunks: inserting 1 byte at position 0 shifts all chunk boundaries: ALL chunks appear changed. CDC with Rabin fingerprint: boundaries are content-defined and stable: only 1 chunk changes. Savings in practice: For a 100 MB file with a 1 KB edit, CDC uploads ~4 MB (one chunk) vs 100 MB with fixed-size. 25x less bandwidth.</p>
          </section>
          <section>
            <h3>Why PostgreSQL for Metadata (Not MongoDB/Cassandra)?</h3>
            <p>File metadata access patterns require relational queries: list files in a folder with B-tree index on parent_id + name, UNIQUE constraint preventing duplicate names, ACID transactions for atomic version creation, relational JOINs for permission checks, recursive CTEs for folder tree traversal. MongoDB has no real transactions. Cassandra has no JOINs, no transactions, no unique constraints: terrible fit.</p>
          </section>
          <section>
            <h3>Conflict Resolution: OT vs CRDT vs Last-Write-Wins</h3>
            <p>Dropbox uses Last-Write-Wins with conflicted copies: simple, no data loss, user resolves manually, best for file-level sync. Google Docs uses Operational Transform for real-time character-level collaboration but requires central coordination. Figma uses CRDT with no central server needed but higher memory overhead.</p>
          </section>
          <section>
            <h3>Deduplication: Within-User vs Cross-User</h3>
            <p>Within-User dedup is always safe (same file uploaded twice → stored once). Cross-User dedup saves 30-50% storage but has privacy concerns (can infer another user has the same file). Dropbox's actual approach: cross-user dedup on chunk hashes, accepting the minor privacy trade-off for massive storage savings.</p>
          </section>
          <section>
            <h3>Upload Strategy: Whole File vs Chunked vs Streaming</h3>
            <p>Whole file upload: if 1 GB fails at 999 MB → restart from scratch. Chunked upload (⭐): resumable (chunk 47 fails, restart only chunk 47), parallel upload, dedup, delta sync. For a 100 MB file with 1 KB change: uploads ~4 MB (1 chunk) instead of 100 MB.</p>
          </section>
        </div>
      ),
    },
  ],
};
