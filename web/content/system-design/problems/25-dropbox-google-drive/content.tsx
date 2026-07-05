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



const kafkaEventDesign = `Topic: file-changed
  Partitions: 128 (partition by owner_id — per-user file tree ordering)
  Retention: 7 days
  Producers: Metadata Service (create, update, delete, share)
  Consumers: Notification Service (WebSocket push), sync workers, Elasticsearch indexer
  Payload: { file_id, owner_id, version, chunk_hashes[], modified_by, timestamp }

Topic: sync-events (optional fan-out)
  Partitions: 64 (partition by user_id)
  Producers: Notification Service
  Consumers: per-device WebSocket gateways

Replication factor: 3, min.insync.replicas: 2
Producer: idempotent (enable.idempotence=true); outbox pattern on metadata commit
DLQ: file-changed-dlq

Sync path: verify chunks → metadata TX in PostgreSQL → publish file-changed → return 201
Async path: push to connected devices, shared-user notifications, search index`;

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
    "arch25": "Separate metadata (PostgreSQL file tree) from blob storage (S3 chunks). Explain CDC chunking and why a 1-byte edit should upload one chunk, not the whole file.",
    "arch50": "Cover delta sync, cross-user dedup by content hash, Kafka file-changed notifications, and conflicted-copy resolution.",
    "arch75": "Staff: 150 PB replicated storage math, reference-counted chunk GC, resumable multipart uploads at 12K uploads/sec, and sync propagation SLO."
  },
  "preamble": {
    "prompt": "Design Dropbox / Google Drive — cloud file storage and sync for 500M users. Users upload files up to 50 GB, sync across devices, share folders, and resolve conflicts when two devices edit offline.",
    "clarifyingQuestions": [
      {
        "question": "Is cross-user deduplication acceptable, or must each user's bytes be isolated?",
        "why": "Hash-based dedup saves 30–50% storage but lets you infer two users share identical content. Dropbox accepts this trade-off."
      },
      {
        "question": "How fast must changes propagate to other devices?",
        "why": "Seconds implies WebSocket push + Kafka; minutes allows polling. Drives notification service design."
      },
      {
        "question": "File-level sync or character-level collaboration (Google Docs style)?",
        "why": "Dropbox keeps both copies on conflict; Docs needs OT/CRDT. Scope changes the entire conflict model."
      },
      {
        "question": "What's the typical edit pattern — whole-file replace or small in-place changes?",
        "why": "CDC chunking saves 25× bandwidth on a 100 MB file with a 1 KB edit. Fixed-size chunks upload the entire file."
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
      "500M users, 100B files, 150 PB with 3× replication",
      "~12K uploads/sec and ~50K reads/sec; metadata must be strongly consistent",
      "11 nines durability on committed chunks; sync propagation within seconds"
    ]
  },
  "probes": [
    {
      "question": "How would you design File chunking & deduplication?",
      "answer": "Split files with content-defined chunking (Rabin fingerprint, ~4 MB target). Hash each chunk SHA-256. On upload init, client sends chunk hashes; server returns only missing hashes — identical chunks across users skip upload entirely. Metadata stores ordered hash list; S3 stores chunks content-addressed. Reference count per chunk enables GC when count hits zero.",
      "level": "senior"
    },
    {
      "question": "How would you design delta sync (rsync)?",
      "answer": "Client chunks locally with CDC, compares hash list to server metadata. Only changed chunks upload via presigned S3 URLs. A 100 MB file with a 1 KB edit uploads ~4 MB (one chunk) instead of 100 MB. Resumable: failed chunk 47 retries alone. Server publishes file-changed event to Kafka after metadata commit so other devices pull delta.",
      "level": "senior"
    },
    {
      "question": "How would you design conflict resolution?",
      "answer": "Detect via revision mismatch on metadata update. Dropbox approach: save both versions — report.pdf and report (Alice's conflicted copy).pdf. User resolves manually; no silent overwrite. For text files you could add OT/CRDT, but file-level sync keeps it simple. Binary files always get conflicted copies.",
      "level": "senior"
    },
    {
      "question": "How would you design block-level storage?",
      "answer": "Chunks keyed by SHA-256 in S3 — immutable, write-once. Compress (zstd) and encrypt (AES-256 per tenant) before write. Metadata DB never stores blobs, only hash refs + reference_count. Background GC decrements count on file delete; chunk deleted when count = 0. Cross-user dedup: same hash = same S3 object.",
      "level": "staff"
    },
    {
      "question": "How would you design metadata DB design?",
      "answer": "PostgreSQL for file tree, permissions, version history — needs ACID, UNIQUE(parent_id, name), recursive folder queries. Redis cache-aside for hot metadata. On update: transaction creates version row, updates chunk list, commits, publishes to Kafka. Soft delete with tombstone; purge after 30 days. Shard by owner_id past 100M users.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "PostgreSQL metadata writes on popular shared folders — one folder update locks the parent row. At 10× upload rate (~120K/sec), connection pool and row locks on the files table saturate. Fix: shard metadata by owner_id, cache folder listings in Redis, and move file-changed fan-out to Kafka so the sync API returns 201 without waiting for notification delivery.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MVP (whole-file upload)",
      "description": "Monolith stores files in S3 whole-object, metadata in PostgreSQL. Polling for sync changes. Works until users edit large files frequently.",
      "components": [
        "Monolith API + Metadata Service",
        "PostgreSQL",
        "S3 whole-object storage",
        "Client polling for changes"
      ],
      "trigger": "100 MB file re-uploaded on every save; bandwidth costs spike"
    },
    {
      "phase": "Phase 2 — Chunked sync (CDC + dedup)",
      "description": "Content-defined chunking, hash-based dedup, presigned multipart upload. Kafka file-changed events drive WebSocket notifications to connected clients.",
      "components": [
        "Block Server (chunk verify + S3)",
        "CDC chunker on client",
        "Kafka (file-changed)",
        "Notification Service (WebSocket)"
      ],
      "trigger": "1B files synced/day; upload bandwidth exceeds egress budget"
    },
    {
      "phase": "Phase 3 — Exabyte scale (150 PB)",
      "description": "Metadata sharding, cross-region S3 replication, storage tiering (hot/warm/cold), reference-counted chunk GC at 100B files.",
      "components": [
        "Sharded PostgreSQL by owner_id",
        "S3 cross-region replication",
        "Storage tiering (Glacier for 90+ day idle)",
        "Background chunk GC workers"
      ],
      "trigger": "Linear storage cost unsustainable; compliance requires EU data residency"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Metadata operation p99 latency",
        "target": "< 200ms",
        "rationale": "Create/rename/share must feel instant; PostgreSQL + Redis cache-aside fits"
      },
      {
        "metric": "Chunk upload completion p99",
        "target": "< 5s per 4 MB chunk",
        "rationale": "Presigned S3 PUT at ~12K uploads/sec peak; resumable on failure"
      },
      {
        "metric": "Sync propagation latency",
        "target": "< 5 seconds to other devices",
        "rationale": "Kafka → Notification Service → WebSocket push; offline clients catch up on reconnect"
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines)",
        "rationale": "S3 cross-AZ replication + client-side SHA-256 verify on upload and download"
      }
    ],
    "incidents": [
      {
        "scenario": "Partial upload failure mid-chunk",
        "detection": "Upload session timeout alert; client retry count exceeds threshold",
        "mitigation": "Client resumes from last successful chunk hash; server garbage-collects orphaned chunks after 24h"
      },
      {
        "scenario": "Metadata DB failover during active sync",
        "detection": "PostgreSQL replication lag > 5s; elevated 5xx on metadata endpoints",
        "mitigation": "Promote standby; enable read-only mode for listings; queue metadata writes to Kafka until primary recovers"
      },
      {
        "scenario": "Chunk reference count drift",
        "detection": "S3 storage exceeds expected size by >10%; GC worker finds orphaned chunks",
        "mitigation": "Hourly reconciliation job compares chunk table reference_count vs actual file references; fix drift"
      }
    ],
    "costDrivers": [
      "S3 storage: 150 PB with 3× replication dominates at exabyte scale",
      "Egress bandwidth: delta sync reduces but 50K reads/sec still adds up",
      "Cross-user dedup saves 30–50% storage — worth the privacy trade-off",
      "Metadata DB IOPS: shard before PostgreSQL becomes the bottleneck"
    ],
    "multiRegion": "Start single-region with cross-AZ S3. Add read replica region for DR. Active-active only when data residency requires EU/US split — accept conflicted-copy complexity across regions."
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
        <>
          <p>Start by asking your interviewer about file upload/download, multi-device sync, and sharing scope. Conflict resolution and content-defined chunking are key design pivots.</p>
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
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will care most about sync latency and metadata consistency across devices on this problem. We split metadata from blob storage early because they have different consistency requirements.</p>
          <ul>
          <li><strong>Durability</strong>: 99.999999999% (11 nines): files must NEVER be lost</li>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Consistency</strong>: Strong consistency for metadata (file exists or doesn't); eventual consistency for sync propagation</li>
          <li><strong>Low Latency Sync</strong>: Changes propagated to other devices within seconds</li>
          <li><strong>Bandwidth Efficiency</strong>: Minimize data transfer (send only changed portions of files)</li>
          <li><strong>Scalability</strong>: 500M+ users, billions of files, exabytes of storage</li>
          <li><strong>Security</strong>: End-to-end encryption, access control</li>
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
        <p>Run this math before you pick a chunk size. Average file size, storage per user, and sync frequency tell you metadata store load and deduplication savings.</p>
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
            <p className="text-sm text-muted">In the room: separate metadata (file tree, permissions) from blob storage before discussing sync protocol.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by write vs read path. Files are split into content-defined chunks, hashed for deduplication, and stored in object storage.
            Metadata — folder hierarchy, versions, permissions — lives in a relational store. The sync service compares client and server block lists, transfers only changed chunks, and notifies other devices of updates.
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
            Block storage, metadata service, and client sync protocol are three separate layers.
          </p>
          <section>
            <h3>Chunking: The Key Innovation</h3>
            <p><strong>Why chunk files?</strong> Delta sync (if a 1 GB file changes slightly, only upload the changed chunks), Deduplication (identical chunks across files/users stored only once), Parallel upload (multiple chunks simultaneously), Resumable upload (restart from last successful chunk).</p>
            <p><strong>Chunking Algorithm: Content-Defined Chunking (CDC)</strong> (⭐): Fixed-size chunks have a problem: inserting 1 byte at the beginning shifts all chunk boundaries. CDC uses a rolling hash (Rabin fingerprint) to find content-defined boundaries that are stable: inserting data only affects the chunk where insertion happened. Hash each chunk with SHA-256 for content-addressable storage. Before uploading, check if chunk hash already exists → skip upload.</p>
            <CodeBlock language="python" code={"def chunk_file(data):\n    chunks = []\n    window_size = 48  # bytes\n    min_chunk = 256 * 1024    # 256 KB minimum\n    max_chunk = 8 * 1024 * 1024  # 8 MB maximum\n    target_chunk = 4 * 1024 * 1024  # 4 MB target\n    \n    position = 0\n    chunk_start = 0\n    \n    while position < len(data):\n        hash = rabin_hash(data[position:position+window_size])\n        chunk_size = position - chunk_start\n        \n        if (hash % target_chunk == 0 and chunk_size >= min_chunk) or chunk_size >= max_chunk:\n            chunks.append(data[chunk_start:position])\n            chunk_start = position\n        \n        position += 1\n    \n    chunks.append(data[chunk_start:])\n    return chunks"} />
          </section>
          <section>
            <p>Client sync reconciles local state with server metadata.</p>
            <h3>Desktop Sync Agent (Client-Side)</h3>
            <ul>
              <li><strong>File system watcher</strong>: Monitors local folder for changes (inotify/FSEvents/ReadDirectoryChangesW)</li>
              <li><strong>On file change</strong>: Chunk file using CDC, hash each chunk, compare with known hashes, upload only new chunks to Block Server, send updated metadata to Metadata Service</li>
              <li><strong>On remote change notification</strong>: Receive notification, fetch new metadata, compare chunk lists, download only missing/changed chunks, reconstruct file locally</li>
            </ul>
          </section>
          <section>
            <p>Block servers store content-addressed chunks — deduplication happens at the hash level.</p>
            <h3>Block Server</h3>
            <ul>
              <li><strong>Upload flow</strong>: Receive chunk data + SHA-256 hash → verify hash → compress (LZ4/zstd) → encrypt (AES-256) → upload to S3 → return chunk reference</li>
              <li><strong>Download flow</strong>: Reverse: fetch from S3 → decrypt → decompress → verify hash → return to client</li>
            </ul>
          </section>
          <section>
            <p>Metadata service owns the file tree, versions, and permissions — strongly consistent.</p>
            <h3>Metadata Service</h3>
            <ul>
              <li>Manages file/folder tree, chunk references, sharing permissions, version history</li>
              <li>Database: PostgreSQL (ACID transactions for file operations)</li>
              <li>Cache: Redis (frequently accessed file metadata)</li>
              <li><strong>On file update</strong>: Begin transaction, create new version entry, update chunk list, commit, publish file-changed event to Kafka</li>
            </ul>
          </section>
          <section>
            <p>Channel adapters isolate provider-specific retry logic.</p>
            <h3>Notification Service</h3>
            <ul>
              <li>Purpose: Notify other devices and shared users when a file changes</li>
              <li>WebSocket/Long Polling: Each connected client maintains a persistent connection</li>
              <li>Kafka consumer receives file-changed event → looks up all devices/users → push via WebSocket</li>
              <li>Offline devices: When reconnecting, query Metadata Service for all changes since last_sync_timestamp</li>
            </ul>
          </section>
          <section>
            <p>Your interviewer will ask what happens when two clients write the same key concurrently.</p>
            <h3>Conflict Resolution</h3>
            <p><strong>Dropbox approach</strong> (⭐): Save both versions: report.docx and report (Alice's conflicted copy).docx. User manually resolves. Simple, no data loss, user resolves.</p>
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
          <p>Upload block, download block, list directory, and sync delta endpoints.</p>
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
          <p>File metadata, block manifest, and version history — separate from blob storage.</p>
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
            <CodeBlock language="text" code={`Topic: file-changed      (partition: owner_id — create, update, delete, share)
Topic: sync-events       (partition: user_id — per-device notification fan-out)`} />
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
          <p>Split-brain conflicts, partial upload recovery, and notification delivery failures.</p>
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
          <p>Deduplication, encryption at rest, and offline sync are stretch topics.</p>
          <section>
            <h3>ACL and sharing model</h3>
            <p>
              Each file/folder row stores owner_id and a permissions JSON array ({'[{user_id, role: viewer|editor|owner}]'}).
              Share link generates a token scoped to read-only with optional password and expiry. Sync API checks ACL on
              every <code>GET /metadata/{'{path}'}</code> — denied paths never leak chunk hashes. Team folders inherit
              permissions downward; explicit deny on a child overrides inherited read.
            </p>
          </section>
          <section>
            <h3>Client sync protocol (API)</h3>
            <p>
              <code>POST /sync/delta</code> accepts local file manifest (path → content_hash[]) → server returns
              missing chunks to upload and remote changes to download. Cursor-based pagination for large folders.
              Conflict: server returns both versions; client uploads as <code>conflicted copy</code> unless auto-merge
              applies to text files under 1 MB.
            </p>
          </section>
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
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>FR/NFR and metadata vs blob split (3 min)</li>
                <li>Content-defined chunking and dedup (7 min)</li>
                <li>Consistent hashing for chunk placement (5 min)</li>
                <li>Sync protocol with block lists (6 min)</li>
                <li>Conflict resolution sketch (4 min)</li>
              </ul>
            </li>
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
          <p>Your interviewer will push on sync granularity and conflict resolution. Walk through block-level vs whole-file sync and state what you&apos;d pick for multi-device file sync.</p>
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
