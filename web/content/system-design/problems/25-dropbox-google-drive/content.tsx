import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Users", calculation: "Given platform baseline assumption", value: "500M" },
  { metric: "Average files per user", calculation: "Typical active workload assumption", value: "200" },
  { metric: "Total files", calculation: "500M users x 200 files/user", value: "100B" },
  { metric: "Average file size", calculation: "Typical cloud storage workload distribution", value: "500 KB" },
  { metric: "Total logical storage", calculation: "100B files x 500 KB average file size", value: "50 PB" },
  { metric: "With replication (3x)", calculation: "50 PB x 3 replicas across availability zones", value: "150 PB" },
  { metric: "DAU", calculation: "Product usage assumption", value: "100M" },
  { metric: "File sync events / day", calculation: "Workload assumption (10 sync events per active user per day)", value: "1B" },
  { metric: "Sync events / sec", calculation: "1B file sync events ÷ 86,400 seconds", value: "~12K" },
  { metric: "Metadata reads / sec", calculation: "Assume ~4 metadata reads per sync event: 12K x 4", value: "~50K" },
  { metric: "Average changed data per sync", calculation: "Typical document or code delta modification (10% of file)", value: "50 KB" },
];

const ftRows = [
  { concern: "Chunk loss in S3", solution: "The storage layer targets 99.999999999% (11 nines) object durability, backed by asynchronous cross region replication for disaster recovery." },
  { concern: "Metadata DB loss", solution: "PostgreSQL primary with synchronous replication to an in region standby and daily snapshot backups to S3." },
  { concern: "Partial upload failure", solution: "Resumable chunk uploads allow the client to retry only failed or missing chunks without reuploading the entire file." },
  { concern: "Sync conflict", solution: "The system creates an explicit conflicted copy that preserves both revisions without silently overwriting data." },
  { concern: "Client crash during sync", solution: "After restart, the client compares its local hash state with server metadata and requests only the missing delta chunks." },
  { concern: "Dedup reference counting", solution: "Reference counts change inside metadata transactions, and background garbage collection removes a chunk only after the reference count reaches zero and a safety grace period has elapsed." },
];

const kafkaEventDesign = `# Kafka Event Bus Topology for File State Propagation and Sync Notifications
topics:
  file-changed:
    partitions: 128
    partition_key: "owner_id (preserves file tree ordering for each user)"
    retention: "7 days"
    producers:
      - "Metadata Service through the transactional outbox and CDC"
    consumers:
      - "Notification Service"
      - "Sync Workers"
      - "Elasticsearch Indexer"
    payload_schema:
      file_id: "UUID"
      owner_id: "UUID"
      version: "integer (committed metadata version)"
      change_type: "create | update | rename | move | delete | share"
      is_deleted: "boolean"
      manifest_version: "integer (committed chunk manifest version)"
      modified_by: "UUID"
      timestamp: "ISO-8601 string"

  sync-events:
    partitions: 64
    partition_key: "user_id"
    producers:
      - "Notification Service"
    consumers:
      - "WebSocket gateways for each device"

cluster_configuration:
  replication_factor: 3
  min_insync_replicas: 2
  producer_guarantees: "Idempotent publishing with enable.idempotence=true and a transactional outbox on metadata commits"
  dead_letter_queue: "file-changed-dlq"

processing_paths:
  synchronous_path: "Client verifies uploaded chunks, the Metadata Service commits the metadata transaction and outbox event in PostgreSQL, then returns HTTP 201 Created without waiting for Kafka delivery"
  asynchronous_path: "CDC publishes file-changed events to Kafka. Notification workers deliver delta notifications, Sync Workers process downstream state, and the Elasticsearch Indexer updates derived search documents."`;

const syncApiSignatures = `// Core cloud file storage and delta sync API contracts
interface InitiateUploadRequest {
  fileName: string;
  fileSizeBytes: number;
  parentFolderId: string;
  chunkHashes: string[]; // Ordered list of SHA-256 chunk hashes
}

interface InitiateUploadResponse {
  fileId: string;
  uploadId: string;
  chunksNeeded: string[]; // Chunks missing from storage
  uploadUrls: Record<string, string>; // Presigned S3 PUT URLs keyed by chunk hash
  expiresInSeconds: number;
}

interface CompleteUploadRequest {
  uploadId: string;
  baseVersion: number;
  chunkHashesOrdered: string[];
}

interface CompleteUploadResponse {
  fileId: string;
  version: number;
  status: "committed";
}

interface ChunkDownloadDescriptor {
  chunkHash: string; // SHA-256 of canonical uncompressed content
  downloadUrl: string;
  byteSize: number;
  compression: "none" | "zstd" | "lz4";
}

interface FileDownloadResponse {
  fileId: string;
  fileName: string;
  fileSizeBytes: number;
  requestedVersion: number;
  chunks: ChunkDownloadDescriptor[];
  nextCursor?: string;
  hasMoreChunks: boolean;
}

interface ShareResourceRequest {
  resourceId: string;
  resourceType: "file" | "folder";
  userEmail: string;
  permission: "view" | "edit";
}

interface CreateShareLinkRequest {
  resourceId: string;
  resourceType: "file" | "folder";
  permission: "view" | "edit";
  expiresAt?: string;
  password?: string;
}

interface CreateShareLinkResponse {
  shareId: string;
  shareUrl: string;
  expiresAt?: string;
}

interface CreateFolderRequest {
  name: string;
  parentFolderId?: string;
}

interface RenameResourceRequest {
  resourceId: string;
  newName: string;
}

interface MoveResourceRequest {
  resourceId: string;
  newParentFolderId: string;
}

interface RestoreVersionRequest {
  version: number;
}

interface RestoreVersionResponse {
  fileId: string;
  sourceVersion: number;
  newVersion: number;
  status: "restored";
}

interface FileDeltaChange {
  fileId: string;
  name: string;
  parentFolderId: string;
  version: number;
  changeType: "create" | "update" | "rename" | "move" | "delete" | "share";
  isDeleted: boolean;
  updatedAt: string;
}

interface SyncChangesResponse {
  cursor: string;
  hasMore: boolean;
  changes: FileDeltaChange[];
}

// Client synchronization and metadata service interface
interface CloudStorageSyncService {
  initiateUpload(request: InitiateUploadRequest): Promise<InitiateUploadResponse>;
  uploadChunk(presignedUrl: string, chunkData: Uint8Array): Promise<void>;
  completeUpload(fileId: string, request: CompleteUploadRequest): Promise<CompleteUploadResponse>;
  downloadFile(fileId: string, version?: number, cursor?: string): Promise<FileDownloadResponse>;
  shareResource(request: ShareResourceRequest): Promise<{ shareId: string }>;
  createShareLink(request: CreateShareLinkRequest): Promise<CreateShareLinkResponse>;
  createFolder(request: CreateFolderRequest): Promise<{ folderId: string }>;
  renameResource(request: RenameResourceRequest): Promise<void>;
  moveResource(request: MoveResourceRequest): Promise<void>;
  restoreVersion(fileId: string, request: RestoreVersionRequest): Promise<RestoreVersionResponse>;
  getChangesSince(cursor: string, limit?: number): Promise<SyncChangesResponse>;
}`;

const uploadInitExample = `POST /api/v1/files/upload/init HTTP/1.1
Host: api.driveplatform.com
Authorization: Bearer <token>
Content-Type: application/json

{
  "file_name": "quarterly_financials.pdf",
  "file_size": 10485760,
  "parent_folder_id": "8f3a9e1b-4c2d-4e5f-9a1b-3c4d5e6f7a8b",
  "chunk_hashes": [
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    "4a5a9c9f6d7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c",
    "b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7"
  ]
}

HTTP/1.1 200 OK
Content-Type: application/json

{
  "file_id": "d1c2b3a4-5e6f-7a8b-9c0d-1e2f3a4b5c6d",
  "upload_id": "upl_9f8e7d6c-5b4a-3c2d-1e0f-9a8b7c6d5e4f",
  "chunks_needed": [
    "4a5a9c9f6d7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c"
  ],
  "upload_urls": {
    "4a5a9c9f6d7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c": "https://storage.driveplatform.com/chunks/4a/4a5a9c9f6d7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c?signature=xyz789&expires=3600"
  },
  "expires_in_seconds": 3600
}`;

const uploadChunkExample = `PUT /chunks/4a/4a5a9c9f6d7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c?signature=xyz789&expires=3600 HTTP/1.1
Host: storage.driveplatform.com
Content-Type: application/octet-stream
Content-Length: 4194304

[Raw binary chunk payload: 4,194,304 bytes]

HTTP/1.1 200 OK
x-amz-checksum-sha256: <base64-sha256-of-uploaded-payload-bytes>
x-amz-meta-canonical-sha256: <sha256-of-uncompressed-chunk-content>`;

const completeUploadExample = `POST /api/v1/files/upload/complete HTTP/1.1
Host: api.driveplatform.com
Authorization: Bearer <token>
Content-Type: application/json

{
  "upload_id": "upl_9f8e7d6c-5b4a-3c2d-1e0f-9a8b7c6d5e4f",
  "base_version": 0,
  "chunk_hashes_ordered": [
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    "4a5a9c9f6d7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c",
    "b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7"
  ]
}

HTTP/1.1 201 Created
Content-Type: application/json

{
  "file_id": "d1c2b3a4-5e6f-7a8b-9c0d-1e2f3a4b5c6d",
  "version": 1,
  "status": "committed"
}`;

const downloadFileExample = `GET /api/v1/files/d1c2b3a4-5e6f-7a8b-9c0d-1e2f3a4b5c6d/download?version=1 HTTP/1.1
Host: api.driveplatform.com
Authorization: Bearer <token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "file_id": "d1c2b3a4-5e6f-7a8b-9c0d-1e2f3a4b5c6d",
  "file_name": "quarterly_financials.pdf",
  "file_size": 10485760,
  "requested_version": 1,
  "has_more_chunks": false,
  "chunks": [
    {
      "chunk_hash": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      "download_url": "https://storage.driveplatform.com/chunks/e3/e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855?signature=abc123",
      "byte_size": 4194304,
      "compression": "none"
    },
    {
      "chunk_hash": "4a5a9c9f6d7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c",
      "download_url": "https://storage.driveplatform.com/chunks/4a/4a5a9c9f6d7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c?signature=def456",
      "byte_size": 4194304,
      "compression": "none"
    },
    {
      "chunk_hash": "b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7",
      "download_url": "https://storage.driveplatform.com/chunks/b8/b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7?signature=ghi789",
      "byte_size": 2097152,
      "compression": "none"
    }
  ]
}`;

const shareFileExample = `POST /api/v1/files/d1c2b3a4-5e6f-7a8b-9c0d-1e2f3a4b5c6d/share HTTP/1.1
Host: api.driveplatform.com
Authorization: Bearer <token>
Content-Type: application/json

{
  "user_email": "colleague@example.com",
  "permission": "edit"
}

HTTP/1.1 200 OK
Content-Type: application/json

{
  "share_id": "shr_3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f",
  "permission": "edit",
  "status": "granted"
}`;

const shareLinkExample = `POST /api/v1/files/d1c2b3a4-5e6f-7a8b-9c0d-1e2f3a4b5c6d/share-link HTTP/1.1
Host: api.driveplatform.com
Authorization: Bearer <token>
Content-Type: application/json

{
  "resource_id": "d1c2b3a4-5e6f-7a8b-9c0d-1e2f3a4b5c6d",
  "resource_type": "file",
  "permission": "view",
  "expires_at": "2026-09-06T10:15:30Z"
}

HTTP/1.1 201 Created
Content-Type: application/json

{
  "share_id": "shr_8a7b6c5d-4e3f-2d1c-0b9a-8f7e6d5c4b3a",
  "share_url": "https://driveplatform.com/s/shr_8a7b6c5d",
  "expires_at": "2026-09-06T10:15:30Z"
}`;

const syncChangesExample = `GET /api/v1/sync/changes?cursor=cur_948f2b1a&limit=100 HTTP/1.1
Host: api.driveplatform.com
Authorization: Bearer <token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "cursor": "cur_a8b7c6d5",
  "has_more": false,
  "changes": [
    {
      "file_id": "d1c2b3a4-5e6f-7a8b-9c0d-1e2f3a4b5c6d",
      "name": "quarterly_financials.pdf",
      "parent_folder_id": "8f3a9e1b-4c2d-4e5f-9a1b-3c4d5e6f7a8b",
      "version": 2,
      "change_type": "update",
      "is_deleted": false,
      "updated_at": "2026-09-05T10:15:30Z"
    }
  ]
}`;

const commonApiErrors = buildApiErrors(["auth", "realtime"], [
  "400 Bad Request (INVALID_CHUNK_HASH): provided SHA-256 hash does not match uploaded chunk payload",
  "403 Forbidden (INSUFFICIENT_PERMISSIONS): authenticated user lacks required view or edit permissions on target resource",
  "404 Not Found (FILE_NOT_FOUND): specified file or folder identifier does not exist or has been soft deleted",
  "409 Conflict (VERSION_MISMATCH): client base version is stale. Server generates a conflicted copy to preserve data",
  "413 Payload Too Large (QUOTA_EXCEEDED): upload would exceed user storage quota limit",
]);

const s3ChunkStorageDesign = `# S3 Object Storage Layout for Content Addressed Chunks
bucket_name: "file-chunks-prod"
prefix_format: "chunks/{sha256_prefix_2chars}/{full_sha256_hash}"
example_key: "chunks/4a/4a5a9c9f6d7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c"
storage_properties:
  immutability: "Immutable objects that are never modified in place"
  compression: "The deployment may use one canonical client side zstd or LZ4 representation. The object checksum validates the uploaded payload, while chunk_hash remains the SHA-256 digest of the canonical uncompressed content"
  encryption: "Server side AES-256 with KMS envelope encryption"
  lifecycle_rules:
    active_tier: "S3 Standard for newly written chunks"
    infrequent_access: "S3 Infrequent Access for older chunks after 30 days under the lifecycle policy"
    archive_tier: "S3 Glacier Flexible Retrieval for chunks after 90 days under the lifecycle policy"`;

const kafkaTopicsSummary = `# Kafka Topic Architecture for File Synchronization
topics:
  file-changed:
    partition_key: "owner_id"
    description: "Emitted when a file or directory changes. The event identifies the committed version and change type so consumers can fetch authoritative metadata or the file manifest when needed."
  sync-events:
    partition_key: "user_id"
    description: "Carries delta notifications for each device through persistent WebSocket gateways"`;

export const content: ProblemContent = {
  slug: "25-dropbox-google-drive",
  quickCard: {
    kind: "hld",
    archetype: "Keep relational metadata in PostgreSQL apart from content-addressed S3 chunks, and let content-defined chunking make a small edit upload only its changed chunk.",
    decisions: [
      { choice: "Content-defined chunking with a Rabin fingerprint, 4 MB target", why: "Boundaries follow content, so an insertion disturbs a local region. Fixed-size blocks would shift every later hash." },
      { choice: "Presigned S3 uploads for missing chunks only", why: "The client sends ordered SHA-256 hashes and gets URLs for unknown chunks, so app servers never proxy file payloads." },
      { choice: "PostgreSQL metadata sharded by `owner_id`", why: "Trees need ACID and sibling-name uniqueness. One transaction writes the version, chunk reference counts and outbox row." },
      { choice: "Commit with `base_version` and keep conflicted copies", why: "A stale version is rejected and saved under a conflicted copy name, since binary files cannot be merged automatically." },
      { choice: "Reference-counted chunks with delayed garbage collection", why: "GC removes an S3 object only at count zero, after a grace period, with no legal hold on any version." },
    ],
    numbers: [
      { label: "storage with 3x replication", value: "150 PB" },
      { label: "file sync events per second", value: "~12K" },
      { label: "chunk durability target", value: "99.999999999%" },
      { label: "propagation to online devices", value: "< 5 seconds" },
    ],
    failures: [
      { what: "Chunk reference counts drift from reality", fix: "An hourly reconciliation job compares `reference_count` against actual `file_versions` references before garbage collection runs." },
      { what: "An upload dies partway through a large file", fix: "The client resumes from the last confirmed chunk hash and retries only missing chunks. A cleaner drops orphaned parts after 24 hours." },
      { what: "The metadata database fails over during active sync", fix: "Promote the standby, serve folder listings read-only, and buffer change events in Kafka until writes resume." },
    ],
    followUps: [
      "What do you tell a privacy reviewer about dedup leaking whether another user stores a file?",
      "How does a device offline for weeks catch up after Kafka events have expired?",
      "How do you delete a shared folder while honoring the 30 day purge and legal holds?",
    ],
  },
  stars: 4,
  category: "storage",
  difficulty: "medium",
  companies: ["Dropbox", "Google", "Microsoft", "Apple"],
  relatedConcepts: [
    "21-storage-types-block-file-object",
    "24-distributed-file-systems-gfs-hdfs",
    "27-merkle-tree",
    "31-system-design-interview-patterns",
    "38-multi-region-and-disaster-recovery",
  ],
  seniorDepth: {
    slug: "25-dropbox-google-drive",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Separate metadata in PostgreSQL from content addressed chunks in S3. Explain content defined chunking and why a 1 byte edit should normally upload only the affected chunk region rather than the whole file.",
      arch50: "Cover delta sync, cross user deduplication by content hash, Kafka file change notifications, and conflicted copy resolution.",
      arch75: "Staff: 150 PB replicated storage math, reference counted chunk GC, resumable chunk uploads at 12K sync events/sec, and sync propagation SLO."
    },
    preamble: {
      prompt: "Design Dropbox or Google Drive cloud file storage and multi device synchronization for 500M users. Users upload files up to 50 GB, sync across desktop, mobile, and web devices, share folders, and resolve conflicts when multiple devices edit while offline.",
      clarifyingQuestions: [
        {
          "question": "Is cross user deduplication acceptable, or must each user's bytes be isolated?",
          "why": "Hash based deduplication saves 30 to 50 percent of storage capacity but introduces the risk that an attacker can infer whether another user stores an identical file. Dropbox historically accepted this trade off for global efficiency."
        },
        {
          "question": "How fast must changes propagate to other devices?",
          "why": "Synchronization under one second requires persistent WebSocket connections paired with Kafka event streaming, whereas multi minute propagation allows simpler client polling. That choice directly shapes the notification service architecture."
        },
        {
          "question": "File sync or character level collaboration such as Google Docs?",
          "why": "Dropbox preserves both files by creating a conflicted copy upon concurrent edits, whereas Google Docs requires Operational Transformation or Conflict Free Replicated Data Types for character level collaboration, fundamentally altering the concurrency model."
        },
        {
          "question": "What is the typical edit pattern, such as full file replacement or small in place modification?",
          "why": "Content defined chunking saves up to 25 times more bandwidth on a 100 MB file with a 1 KB edit, whereas fixed size chunking shifts boundaries and forces reuploading the entire file."
        }
      ],
      inScope: [
        "File chunking and deduplication",
        "Delta sync (rsync)",
        "Conflict resolution",
        "Content addressed chunk storage",
        "Metadata DB design",
        "Notification of changes across devices"
      ],
      outOfScope: [
        "Client desktop/mobile app implementation",
        "End user file preview rendering for every format",
        "Building raw block storage hardware"
      ],
      assumptions: [
        "500M users, 100B files, 150 PB with 3x replication",
        "~12K sync events/sec and ~50K reads/sec, requiring strongly consistent relational metadata for directory trees",
        "99.999999999% (11 nines) durability for committed storage chunks, with sync propagation completing within 5 seconds across online devices"
      ]
    },
    probes: [
      {
        question: "How would you design File chunking & deduplication?",
        answer: "Files are partitioned using content defined chunking with a Rabin fingerprint targeting 4 MB average chunk sizes (with 256 KB minimum and 8 MB maximum bounds). The client computes a SHA-256 cryptographic digest for each chunk. During upload initialization, the client transmits this ordered list of hashes to the Metadata Service, which checks the chunks table and returns only missing hashes. Identical chunks across different files or users are skipped completely, saving 30 to 50 percent of total storage. Metadata stores the ordered hash list inside PostgreSQL, while S3 stores the chunks keyed directly by their SHA-256 digest. A reference counter on each chunk record enables asynchronous garbage collection when permanently removed file versions reduce the count to zero.",
        level: "senior"
      },
      {
        question: "How would you design delta sync (rsync)?",
        answer: "The client agent executes content defined chunking locally and compares the resulting SHA-256 hash list against its local snapshot of server metadata. Only newly generated chunks are uploaded directly to S3 through pre signed URLs. For example, editing 1 KB of data in a 100 MB file changes a small local region and, under the example workload, transfers approximately 4 MB rather than the full 100 MB file, saving 25 times the bandwidth. Chunk uploads are individually resumable so that if chunk 47 fails, only that specific chunk retries. Once all missing chunks are confirmed in S3, the Metadata Service commits the new version in PostgreSQL and writes the metadata commit to the transactional outbox. CDC then publishes a compact file change event to Kafka, and the Notification Service alerts other online devices to fetch the new manifest.",
        level: "senior"
      },
      {
        question: "How would you design conflict resolution?",
        answer: "Conflicts are detected through optimistic concurrency control using an explicit base version during metadata commit. If a client submits an update based on version 2 but the server is already at version 3 because another device committed first, the server rejects the in place update. The platform implements the conflicted copy strategy by saving the concurrent modification under a distinct name such as report (Alice's conflicted copy).pdf. This preserves both versions and prevents silent overwrites while allowing users to reconcile differences manually. While character level collaboration tools like Google Docs employ Operational Transformation or CRDTs for collaborative text, general purpose file sync platforms rely on conflicted copies because binary assets like images, archives, and spreadsheets cannot be automatically merged.",
        level: "senior"
      },
      {
        question: "How would you design content addressed chunk storage?",
        answer: "Storage chunks are content addressed and stored in S3 using their SHA-256 digest as the object key, making them completely immutable and write once. The deployment can use one canonical client side compression format such as zstd or LZ4 before upload. The upload path validates the checksum of the transmitted payload, while metadata retains the canonical SHA-256 digest of the uncompressed content for identity and deduplication. The Storage Gateway authorizes the presigned upload without proxying the large payload. The metadata database never stores raw file payloads, persisting only ordered chunk hash arrays and reference counters. Cross user deduplication maps identical canonical hashes to the same S3 object, ensuring that popular shared documents or operating system images are stored only once globally. When a file or historical version becomes eligible for permanent purge, an asynchronous worker decrements the reference counts for the chunks referenced by that version. A background garbage collector permanently removes the underlying S3 object only when its reference count reaches zero and the safety grace period has elapsed.",
        level: "staff"
      },
      {
        question: "How would you design metadata DB design?",
        answer: "The metadata architecture uses PostgreSQL to store directory trees, file versions, chunk manifests, and access permissions because these relationships demand ACID transactions, uniqueness constraints for sibling names within each parent folder, and recursive queries for folder hierarchies. Redis provides a cache aside layer for hot directory listings and file lookup paths. During a file update, one database transaction inserts the new entry into file_versions, updates the active version pointer in files, changes the reference counters for the affected chunks, and writes the event to the transactional outbox table. File deletions create soft delete tombstones that preserve historical snapshots before a 30 day purge worker performs permanent cleanup. The purge job decrements chunk references for each permanently removed version and respects legal holds. As user volume scales past 100 million accounts, the metadata database is horizontally sharded by owner_id to isolate file trees and prevent global lock contention.",
        level: "staff"
      },
      {
        question: "What is the first thing that breaks as traffic grows 10x?",
        answer: "PostgreSQL metadata writes on popular shared folders become the primary bottleneck because concurrent file updates lock parent folder rows and contend on the files table. At 10 times the baseline sync rate, reaching approximately 120,000 sync events per second, database connection pools and write locks on shared directory nodes become exhausted. To resolve this, metadata is horizontally sharded by owner_id, directory listings are aggressively cached in Redis with short TTLs, and file change notifications are decoupled through Kafka so the sync API returns HTTP 201 Created immediately after the database commit without blocking on downstream WebSocket delivery.",
        level: "senior"
      }
    ],
    evolution: [
      {
        phase: "Phase 1: MVP (Whole File Storage and Polling Sync)",
        description: "Monolithic API stores whole files in S3 and directory metadata in a single PostgreSQL instance. Clients poll the API periodically to detect file modifications. This architecture works effectively until users begin frequently editing large files.",
        components: [
          "Monolith API + Metadata Service",
          "PostgreSQL Primary",
          "S3 whole object storage",
          "Client Polling Sync Agent"
        ],
        trigger: "Large 100 MB files are reuploaded on every save, creating severe bandwidth overhead and cost spikes"
      },
      {
        phase: "Phase 2: Chunked Sync (CDC and Event Driven Push)",
        description: "Content defined chunking targets 4 MB average chunks with SHA-256 deduplication and pre signed direct S3 chunk uploads. Kafka file-changed events drive persistent WebSocket notifications to connected devices.",
        components: [
          "Chunk Storage Gateway (Upload Authorization & S3 Verification)",
          "Client Side CDC Chunker (Rabin Fingerprint)",
          "Kafka Event Bus (file-changed topic)",
          "Notification Service (WebSocket Gateways)"
        ],
        trigger: "Scaling to 1 billion synced files per day causes upload bandwidth to exceed origin network budgets"
      },
      {
        phase: "Phase 3: Exabyte Scale (Sharded Metadata and Multi Tier Storage)",
        description: "Horizontal metadata sharding by owner_id, cross region S3 replication, automatic storage tiering across Standard, Infrequent Access, and Glacier, and background reference counted chunk garbage collection at 100 billion files.",
        components: [
          "Sharded PostgreSQL by owner_id",
          "S3 cross region replication (CRR)",
          "Storage Lifecycle Tiering (Glacier for cold data)",
          "Distributed Chunk Garbage Collection Fleet"
        ],
        trigger: "Linear storage expansion reaches 150 PB and international compliance mandates European Union data residency"
      }
    ],
    operational: {
      slos: [
        {
          metric: "Metadata operation p99 latency",
          target: "< 200ms",
          rationale: "File creation, renaming, and permission updates must feel instantaneous to users, which PostgreSQL with a Redis cache aside layer satisfies."
        },
        {
          metric: "Chunk upload completion p99",
          target: "< 5s per 4 MB chunk",
          rationale: "Direct pre signed S3 PUT operations sustain peak throughput across 12,000 sync events per second with individual chunk retries on failure."
        },
        {
          metric: "Sync propagation latency",
          target: "< 5 seconds to online devices",
          rationale: "Kafka pipelines push events to the Notification Service for immediate WebSocket delivery, while offline devices synchronize upon reconnection."
        },
        {
          metric: "Data durability",
          target: "99.999999999% (11 nines)",
          rationale: "S3 replication across availability zones combined with end to end SHA-256 checksum verification during upload and download prevents silent corruption."
        }
      ],
      incidents: [
        {
          scenario: "Partial upload failure during a chunk transfer",
          detection: "Upload session timeout alerts trigger when client retry counts exceed allowable thresholds",
          mitigation: "Client resumes from the last confirmed chunk hash, and an automated server cleaner removes orphaned chunk parts after 24 hours."
        },
        {
          scenario: "Metadata DB failover during active sync",
          detection: "PostgreSQL replication lag exceeds 5 seconds accompanied by elevated HTTP 5xx errors on metadata endpoints",
          mitigation: "Promote the standby database to primary, enable temporary read only mode for folder listings, and buffer metadata change events in Kafka until write capability is restored."
        },
        {
          scenario: "Chunk reference count drift",
          detection: "S3 storage volume exceeds expected analytical totals by more than 10 percent, indicating unreferenced orphaned chunks",
          mitigation: "An hourly reconciliation batch job compares chunk table reference counts against actual file_versions references and corrects count discrepancies before garbage collection runs."
        }
      ],
      costDrivers: [
        "S3 storage volume: 150 PB across 3 way replication represents the primary ongoing expenditure at exabyte scale.",
        "Egress bandwidth: delta sync minimizes payload transfers, though 50,000 file reads per second still requires multi region edge caching.",
        "Cross user deduplication can save 30 to 50 percent of total storage capacity, with a privacy trade off because content hash matching can expose file existence information.",
        "Metadata database IOPS: horizontal sharding by owner_id prevents write lock contention on directory tree modifications."
      ],
      multiRegion: "Deploy in a single primary region with durability across availability zones for the MVP, adding a standby read replica region for disaster recovery. Transition to active active multi region deployments when latency, availability, or regional data residency requirements justify the additional conflict reconciliation complexity."
    }
  },
  title: "Design Dropbox / Google Drive (File Storage + Sync)",
  order: 25,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Start by asking your interviewer about file upload and download sizes, multi device synchronization expectations, and collaboration scope. Conflict resolution and content defined chunking are the main design pivots for scalable cloud storage.
          </p>
          <ul>
            <li><strong>Upload Files</strong>: Support uploading files of any type and size up to 50 GB.</li>
            <li><strong>Download Files</strong>: Allow authenticated users to download stored files quickly and reliably.</li>
            <li><strong>Cross Device Synchronization</strong>: Automatically synchronize file modifications across desktop, mobile, and web clients.</li>
            <li><strong>File Versioning</strong>: Maintain complete revision history and support point in time rollbacks to previous versions.</li>
            <li><strong>Sharing and Permissions</strong>: Enable sharing files and folders with specific users or via public links with view or edit permissions.</li>
            <li><strong>Offline Access</strong>: Permit users to read and edit files offline, queuing updates to synchronize automatically upon reconnection.</li>
            <li><strong>Conflict Resolution</strong>: Detect and resolve simultaneous concurrent edits on the same file without silent data loss.</li>
            <li><strong>Real Time Notifications</strong>: Push instant notifications to connected devices whenever shared folders or files are updated.</li>
            <li><strong>Hierarchical Organization</strong>: Support nested directory structures with folder creation, renaming, and moving operations.</li>
            <li><strong>Block Level Deduplication</strong>: Prevent duplicate chunks from being stored multiple times across files and user accounts.</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>
            Interview discussions focus heavily on synchronization latency and metadata consistency across devices. Separating relational metadata from raw object storage early is critical because they operate under fundamentally different latency and durability requirements.
          </p>
          <ul>
            <li><strong>Extreme Durability</strong>: Target 99.999999999% (11 nines) durability for all committed file chunks, keeping the probability of permanent data loss extremely low.</li>
            <li><strong>High Availability</strong>: Maintain 99.99% availability for file downloads and directory metadata queries.</li>
            <li><strong>Consistency Separation</strong>: Enforce strong consistency for directory metadata and access control lists, while allowing eventual consistency for multi device sync notification propagation.</li>
            <li><strong>Low Latency Sync</strong>: Propagate file changes to all online connected devices within 5 seconds of upload completion.</li>
            <li><strong>Bandwidth Efficiency</strong>: Minimize network data transfer by transmitting only modified byte chunks rather than full files.</li>
            <li><strong>Global Scalability</strong>: Support 500 million registered users, 100 billion files, and 150 petabytes of replicated storage.</li>
            <li><strong>End to End Security</strong>: Protect assets using server side AES-256 encryption at rest, TLS 1.3 in transit, and granular access control lists. Optional client side zero knowledge encryption can be enabled for workloads that do not require server side content deduplication.</li>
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
            Work through storage and bandwidth calculations before choosing a chunking strategy. Quantifying average file sizes, storage allocations per user, and synchronization frequencies dictates your metadata throughput and reveals the magnitude of deduplication savings.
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
              In an interview setting, separate directory metadata (file tree, versions, permissions) from blob storage (content addressed chunks) before detailing the synchronization protocol.
            </p>
          </div>
          <p>
            Walk your interviewer through the architecture by distinguishing between the file write path and the read path. Files are partitioned into content defined chunks, hashed for deduplication, and stored directly in immutable object storage. Directory metadata, including folder hierarchies, version histories, and sharing permissions, resides in PostgreSQL. The client sync agent compares local chunk hashes with server metadata, uploads only newly detected delta chunks through pre signed S3 URLs, and triggers asynchronous notifications across registered user devices.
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
            <h3>Chunking: The Key Innovation</h3>
            <p>
              The platform architecture divides responsibilities across three core layers: client side synchronization agents, content addressed block storage services, and relational metadata services.
            </p>
            <p>
              Partitioning files into discrete chunks provides four essential architectural advantages. Delta synchronization allows the client to upload only altered chunks when a large file is modified. Deduplication ensures that identical chunks across different files or users are stored only once. Parallel transfers allow multiple HTTP connections to use available bandwidth efficiently. Resumability lets an interrupted upload restart from the last successfully written chunk rather than retransmitting the entire file.
            </p>
            <p>
              Fixed size chunking has a boundary shift problem. If a byte is inserted at the beginning of a file, the byte offset of every later block changes and all later hashes may change. Content defined chunking instead uses a rolling hash such as a Rabin fingerprint across a sliding byte window, typically 48 bytes, to identify content dependent boundaries. Because the cut points depend on local byte sequences, an insertion or deletion usually changes only a small local region before the boundary pattern realigns. Each chunk is hashed with SHA-256 to create a content addressed identifier. During upload initialization, the client sends the ordered hash list to the server, which returns only the chunks that are missing from storage.
            </p>
            <CodeBlock language="text" code={"Simplified pseudocode: content defined chunking with a Rabin fingerprint\n    chunks = []\n    window_size = 48  # bytes\n    min_chunk = 256 * 1024    # 256 KB minimum\n    max_chunk = 8 * 1024 * 1024  # 8 MB maximum\n    target_chunk = 4 * 1024 * 1024  # 4 MB target\n    \n    position = 0\n    chunk_start = 0\n    \n    while position < len(data):\n        hash = rabin_hash(data[position:position+window_size])\n        chunk_size = position - chunk_start\n        \n        if (hash % target_chunk == 0 and chunk_size >= min_chunk) or chunk_size >= max_chunk:\n            chunks.append(data[chunk_start:position])\n            chunk_start = position\n        \n        position += 1\n    \n    chunks.append(data[chunk_start:])\n    return chunks"} />
          </section>

          <section>
            <h3>Desktop Sync Agent</h3>
            <p>
              Client sync agents continuously reconcile local file system state with remote cloud metadata while minimizing CPU and battery consumption.
            </p>
            <ul>
              <li><strong>File System Watcher</strong>: Monitors local folders using native OS kernel events such as inotify on Linux, FSEvents on macOS, and ReadDirectoryChangesW on Windows to detect file additions, modifications, and deletions without continuous disk polling.</li>
              <li><strong>Local Chunking and Diffing</strong>: When a local file is modified, the agent executes content defined chunking, computes SHA-256 hashes for all chunks, compares the result against its local SQLite cache of known hashes, and uploads only newly generated chunks through pre signed S3 URLs.</li>
              <li><strong>Remote Change Reconciliation</strong>: Upon receiving a WebSocket notification from the server, the agent requests metadata updates, compares the remote chunk manifest against local blocks, downloads only missing chunks, and reconstructs the updated file atomically.</li>
            </ul>
          </section>

          <section>
            <h3>Chunk Storage Gateway</h3>
            <p>
              The Chunk Storage Gateway is a stateless control and verification tier. The normal data path sends chunk payloads directly between the client and S3 through pre signed URLs. The gateway authorizes uploads, coordinates storage references, and validates object metadata without proxying large payloads through application servers.
            </p>
            <ul>
              <li><strong>Upload Pipeline</strong>: The Metadata Service checks the ordered canonical SHA-256 manifest and returns pre signed S3 URLs only for missing chunks. The client uploads each chunk directly to S3 with an object-level checksum for the uploaded payload and records the canonical SHA-256 of the uncompressed content. S3 validates the uploaded bytes, while a background verifier can decompress and recheck the canonical content hash when compression is enabled.</li>
              <li><strong>Download Pipeline</strong>: The Metadata Service returns short lived signed URLs for the required chunks. The client fetches chunks directly from S3, decompresses them when required, verifies the canonical SHA-256 digest of the original chunk content, and reconstructs the file.</li>
            </ul>
          </section>

          <section>
            <h3>Metadata Service</h3>
            <p>
              The Metadata Service maintains the authoritative state of directory hierarchies, version manifests, and user access permissions with strict transactional consistency. It also maintains the durable change journal used for offline catch up after notification events have expired.
            </p>
            <ul>
              <li><strong>Authoritative Relational Store</strong>: Uses PostgreSQL to store file and folder relationships, enforce uniqueness constraints, and support ACID transactions for metadata operations.</li>
              <li><strong>Low Latency Cache Aside</strong>: Employs Redis to cache frequently accessed directory trees, user permissions, and file metadata to reduce read load on primary database instances.</li>
              <li><strong>Atomic Version Commit</strong>: When an upload finishes, the service executes one ACID transaction that creates the new version entry, updates the active chunk hash array, changes reference counters for the chunks whose references changed, and writes an event to the transactional outbox for reliable Kafka dispatch.</li>
              <li><strong>Folder Move Validation</strong>: Before changing a folder's parent_id, the service verifies that the target parent exists, is itself a folder, and is not the folder being moved or one of its descendants. The parent change and related permission checks commit atomically.</li>
            </ul>
          </section>

          <section>
            <h3>Notification Service</h3>
            <p>
              The notification service delivers real time synchronization alerts to registered user devices and collaborators when files are modified. Device fan out is asynchronous and bounded so a large shared resource does not block the metadata commit path.
            </p>
            <ul>
              <li><strong>Persistent Edge Connections</strong>: Maintains bidirectional WebSocket connections or HTTP long polling channels across millions of active desktop and mobile clients.</li>
              <li><strong>Kafka Driven Dispatch</strong>: Consumes file-changed events from Kafka, resolves the affected owner and shared-resource subscriber set, and asynchronously delivers compact delta notifications containing the updated version identifier.</li>
              <li><strong>Offline Catch Up Protocol</strong>: When a disconnected device regains network connectivity, it issues a cursor based query to the Metadata Service for changes in each synchronization scope since its last recorded cursor.</li>
            </ul>
          </section>

          <section>
            <h3>Conflict Resolution</h3>
            <p>
              Concurrent edits across offline or disconnected devices are handled gracefully through optimistic concurrency control without silent data loss.
            </p>
            <p>
              Dropbox resolves concurrency by detecting revision mismatches during metadata commits. When two clients edit the same file simultaneously, the first commit succeeds in updating the primary version. The second client commit is rejected for revision conflict, prompting the sync agent to upload the alternate file under an explicit conflicted copy name such as quarterly_financials (Alice's conflicted copy).pdf. This preserves both complete versions on disk, eliminates the risk of overwriting collaborator edits, and allows users to manually merge changes at their convenience.
            </p>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              An asynchronous event bus decouples the metadata commit path from downstream notification delivery, search indexing, and audit logging.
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
            <h3>Sync Service Contracts</h3>
            <p>
              The synchronization protocol exposes RESTful endpoints for chunk upload initialization, direct to storage binary transfers, upload completion, file downloads, and cursor based delta synchronization.
            </p>
            <CodeBlock language="typescript" code={syncApiSignatures} />
          </section>

          <section>
            <h3>Initiate Chunked Upload</h3>
            <p>
              The client initiates an upload by sending the file name, total byte size, destination folder, and an ordered list of SHA-256 chunk hashes. The server inspects its database and returns presigned S3 upload URLs strictly for chunks that are not already present in storage.
            </p>
            <CodeBlock language="http" code={uploadInitExample} />
          </section>

          <section>
            <h3>Upload Chunk Binary Data</h3>
            <p>
              The client streams binary chunk payloads directly to object storage using time limited presigned S3 URLs, bypassing application servers to maximize throughput.
            </p>
            <CodeBlock language="http" code={uploadChunkExample} />
          </section>

          <section>
            <h3>Complete Upload</h3>
            <p>
              Once all missing chunks are confirmed in object storage, the client submits the ordered hash manifest to finalize the version commit.
            </p>
            <CodeBlock language="http" code={completeUploadExample} />
          </section>

          <section>
            <h3>Download File Manifest</h3>
            <p>
              To retrieve a file or a specific historical version, the client requests its download manifest. The response contains an ordered chunk list and temporary download URLs. Large manifests are paginated so the client can reconstruct the file incrementally.
            </p>
            <CodeBlock language="http" code={downloadFileExample} />
          </section>

          <section>
            <h3>Share File or Folder</h3>
            <p>
              Users grant access permissions to collaborators by specifying their email address and permission level.
            </p>
            <CodeBlock language="http" code={shareFileExample} />
          </section>

          <section>
            <h3>Create Share Link</h3>
            <p>
              Users can create a public or restricted link for a file or folder. The link carries a scoped permission, can expire independently of membership permissions, and can require a password.
            </p>
            <CodeBlock language="http" code={shareLinkExample} />
          </section>

          <section>
            <h3>Restore Historical Version</h3>
            <p>
              A restore operation creates a new active version that references the selected historical manifest. It does not rewind the current version number, so existing sync cursors and audit history remain monotonic.
            </p>
          </section>

          <section>
            <h3>Get Changes Since Cursor</h3>
            <p>
              Clients retrieve incremental directory tree changes using cursor based pagination, allowing quick recovery after network interruptions or offline work sessions.
            </p>
            <CodeBlock language="http" code={syncChangesExample} />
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
            <p>
              The data layer separates relational metadata for directory hierarchies and file versions from content addressed binary chunk storage in S3.
            </p>
            <p className="text-sm text-muted">
              Stores directory tree nodes with unique constraints on parent folder and name to prevent duplicate siblings, using index structures optimized for folder listings.
            </p>
            <CodeBlock language="sql" code={"CREATE TABLE files (\n    file_id         UUID PRIMARY KEY,\n    owner_id        UUID NOT NULL,\n    name            VARCHAR(256) NOT NULL,\n    parent_id       UUID REFERENCES files(file_id) ON DELETE RESTRICT, -- Parent folder UUID (NULL for root)\n    is_folder       BOOLEAN DEFAULT FALSE,\n    size            BIGINT,\n    mime_type       VARCHAR(128),\n    current_version INT DEFAULT 1,\n    is_deleted      BOOLEAN DEFAULT FALSE,  -- Soft delete tombstone\n    created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,\n    updated_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,\n    deleted_at      TIMESTAMP WITH TIME ZONE NULL\n);\n\n-- PostgreSQL NULL values do not make a normal UNIQUE(parent_id, name, owner_id) constraint unique for root entries.\nCREATE UNIQUE INDEX uq_files_child_name\n    ON files(owner_id, parent_id, name)\n    WHERE parent_id IS NOT NULL AND is_deleted = FALSE;\n\nCREATE UNIQUE INDEX uq_files_root_name\n    ON files(owner_id, name)\n    WHERE parent_id IS NULL AND is_deleted = FALSE;\n\nCREATE INDEX idx_files_owner\n    ON files(owner_id);\n\nCREATE INDEX idx_files_parent\n    ON files(parent_id);"} />
          </section>

          <section>
            <h3>PostgreSQL: File Versions</h3>
            <p className="text-sm text-muted">
              Maintains an immutable historical record of every file revision, linking each version to its ordered array of SHA-256 chunk hashes.
            </p>
            <CodeBlock language="sql" code={"CREATE TABLE file_versions (\n    version_id      UUID PRIMARY KEY,\n    file_id         UUID NOT NULL REFERENCES files(file_id) ON DELETE RESTRICT,\n    version_number  INT NOT NULL,\n    size            BIGINT NOT NULL,\n    chunk_hashes    TEXT[] NOT NULL,         -- Ordered SHA-256 chunk digests\n    modified_by     UUID NOT NULL,\n    legal_hold      BOOLEAN NOT NULL DEFAULT FALSE, -- Prevent permanent purge during legal hold\n    created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,\n    UNIQUE (file_id, version_number)\n);\n\n-- For very large manifests, normalize chunk_hashes into a child table keyed by file_id and version_number.\n-- That keeps metadata rows bounded while preserving ordered manifest reads."} />
          </section>

          <section>
            <h3>PostgreSQL: Chunks (Content Addressable)</h3>
            <p className="text-sm text-muted">
              Tracks global content addressed chunks with atomic reference counting to support cross user deduplication and asynchronous garbage collection. The canonical chunk hash covers the uncompressed content, while the stored representation may use the deployment's selected compression codec.
            </p>
            <CodeBlock language="sql" code={"CREATE TABLE chunks (\n    chunk_hash      VARCHAR(64) PRIMARY KEY, -- SHA-256 hexadecimal digest of uncompressed content\n    size            INT NOT NULL,            -- Canonical uncompressed byte size\n    storage_path    TEXT NOT NULL,           -- S3 object key\n    reference_count INT NOT NULL DEFAULT 0,  -- References from committed file versions\n    compressed_size INT,                     -- Stored size when compression is enabled\n    compression    VARCHAR(8) DEFAULT 'none',\n    created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP\n);\n\n-- Reference count changes occur in the same PostgreSQL transaction as the file version commit.\n-- Garbage collection rechecks metadata after a grace period before deleting an object whose count is zero."} />
          </section>

          <section>
            <h3>PostgreSQL: Sharing and Permissions</h3>
            <p className="text-sm text-muted">
              Manages detailed user access control lists on individual files and shared folders. Public and restricted share links use separate capability records so link expiry does not change membership permissions.
            </p>
            <CodeBlock language="sql" code={"CREATE TABLE sharing (\n    share_id        UUID PRIMARY KEY,\n    file_id         UUID REFERENCES files(file_id) ON DELETE CASCADE,\n    folder_id       UUID REFERENCES files(file_id) ON DELETE CASCADE,\n    shared_with     UUID NOT NULL,\n    permission      VARCHAR(16) NOT NULL CHECK (permission IN ('view', 'edit')),\n    shared_by       UUID NOT NULL,\n    created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,\n    CHECK ((file_id IS NOT NULL) <> (folder_id IS NOT NULL))\n);\n\nCREATE UNIQUE INDEX uq_sharing_file_user\n    ON sharing(file_id, shared_with)\n    WHERE file_id IS NOT NULL;\n\nCREATE UNIQUE INDEX uq_sharing_folder_user\n    ON sharing(folder_id, shared_with)\n    WHERE folder_id IS NOT NULL;\n\n-- Public and restricted share links are separate capabilities. Their expiration can change without changing membership ACLs.\nCREATE TABLE share_links (\n    share_id        UUID PRIMARY KEY,\n    file_id         UUID REFERENCES files(file_id) ON DELETE CASCADE,\n    folder_id       UUID REFERENCES files(file_id) ON DELETE CASCADE,\n    token_hash      CHAR(64) NOT NULL UNIQUE,\n    permission      VARCHAR(16) NOT NULL CHECK (permission IN ('view', 'edit')),\n    created_by      UUID NOT NULL,\n    password_hash   TEXT,\n    expires_at      TIMESTAMP WITH TIME ZONE,\n    created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,\n    CHECK ((file_id IS NOT NULL) <> (folder_id IS NOT NULL))\n);"} />
          </section>

          <section>
            <h3>Deletion and Garbage Collection</h3>
            <p className="text-sm text-muted">
              A delete operation first marks the file or folder as deleted in PostgreSQL and records the change in the transactional outbox. A folder delete hides the subtree immediately at the metadata and authorization layer and emits a subtree deletion marker so clients can treat all descendants as deleted even while individual descendant tombstones are materialized asynchronously. The soft delete keeps historical versions available during the retention window. When a version becomes eligible for permanent purge, the purge worker removes the version metadata and decrements the reference counters for its chunks in a PostgreSQL transaction. A separate garbage collector deletes an S3 object only after the reference count reaches zero, the safety grace period has elapsed, and no legal hold still applies. Public share links are revoked as soon as the resource is soft deleted. A version marked with legal_hold remains protected from permanent purge.
            </p>
          </section>

          <section>
            <h3>Durable Sync Change Log</h3>
            <p className="text-sm text-muted">
              Cursor based offline catch up should not depend on Kafka retention alone. The Metadata Service writes a compact durable change journal alongside the metadata transaction or materializes it from the file change stream. Each record contains the resource owner, the affected file identifier, the version, the change type, the deletion state, the timestamp, and a monotonically increasing sequence within the synchronization scope. A synchronization scope represents either the user owned tree or a shared resource visible to that user. Online devices can use Kafka driven notifications for low latency delivery, while devices that reconnect after the Kafka retention window resume from the durable journal using the appropriate scope sequence as their synchronization cursor. This ensures shared folder changes are included even when the original Kafka notification has expired.
            </p>
          </section>

          <section>
            <h3>S3: Content Addressed Chunk Storage</h3>
            <CodeBlock language="yaml" code={s3ChunkStorageDesign} />
          </section>

          <section>
            <h3>Kafka Topics Summary</h3>
            <CodeBlock language="yaml" code={kafkaTopicsSummary} />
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
            <h3>Specific: Data Integrity and Corruption Prevention</h3>
            <p>
              The system is designed to preserve data integrity, support fault recovery, and maintain high availability across network disconnections, storage failures, and concurrent modification conflicts.
            </p>
            <ContentTable
              headers={["Concern", "Solution"]}
              rows={ftRows}
            />
            <ol>
              <li><strong>End to End Cryptographic Checksums</strong>: The client calculates a SHA-256 digest for each uncompressed chunk. The storage verification path decompresses the object when needed and checks the original chunk content against the recorded digest, and the downloading client verifies the digest again before reassembling the file on disk.</li>
              <li><strong>Robust Encryption at Rest and Transit</strong>: Chunks are transmitted over TLS 1.3 and encrypted server side using AES-256 with KMS key rotation, with optional client side zero knowledge encryption where users retain private decryption keys.</li>
              <li><strong>Immutable Write Once Storage</strong>: Content addressed chunks in S3 are write once and never updated in place. Modifying file content generates new chunks under distinct hashes, so an existing chunk object is never overwritten in place.</li>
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
            <h3>Access Control Lists and Sharing Model</h3>
            <p>
              Access control inheritance, storage lifecycle tiering, quota attribution, and real time collaborative editing represent advanced architectural considerations for enterprise deployments.
            </p>
            <p>
              Each file and directory record stores ownership metadata and permission references. Shareable links use cryptographically signed capability tokens with limited lifetime and explicit read or edit permissions, with optional passwords and expiration times. The Metadata Service evaluates permissions on every metadata request so unauthorized clients never receive valid chunk hashes or download URLs. Team folders support downward permission inheritance, while an explicit child ACL can override inherited access.
            </p>
          </section>

          <section>
            <h3>Client Synchronization Protocol</h3>
            <p>
              The delta synchronization endpoint accepts a local file manifest that maps paths to ordered chunk hashes. The server compares that manifest with PostgreSQL metadata and returns only the chunks that are missing along with remote metadata changes that the client must apply. Cursor based pagination streams large change sets without loading an entire directory tree into memory. When concurrent edits are detected, the server keeps both versions and instructs the client to persist the alternate version as a conflicted copy. A restore operation creates a new active version that references the selected historical manifest instead of rewinding the current version number.
            </p>
          </section>

          <section>
            <h3>Bandwidth Optimization</h3>
            <ul>
              <li><strong>Delta Synchronization</strong>: By transferring only modified chunks, content defined chunking ensures that small edits within large documents consume negligible network bandwidth.</li>
              <li><strong>Payload Compression</strong>: Applying zstd or LZ4 compression to chunks prior to transmission reduces network egress volume and object storage consumption by an average of 20 to 40 percent.</li>
              <li><strong>Global Deduplication</strong>: Identical chunks uploaded across thousands of users are stored once globally, reducing total platform storage footprint by 30 to 50 percent.</li>
            </ul>
          </section>

          <section>
            <h3>Storage Lifecycle Tiering</h3>
            <ul>
              <li><strong>Hot Storage (S3 Standard)</strong>: Retains frequently accessed files and newly modified chunks from the preceding 30 days in the hot S3 Standard tier.</li>
              <li><strong>Warm Storage (S3 Infrequent Access)</strong>: Automatically transitions chunks that have been idle for 30 to 90 days to a lower cost storage tier according to the lifecycle policy.</li>
              <li><strong>Cold Archive (S3 Glacier)</strong>: Moves chunks that have remained untouched for more than 90 days into S3 Glacier Flexible Retrieval to reduce ongoing storage costs.</li>
            </ul>
          </section>

          <section>
            <h3>Quota Management and Accounting</h3>
            <ul>
              <li><strong>Tier Allocations</strong>: Supports a 15 GB free tier alongside paid enterprise tiers ranging from 100 GB to unlimited storage.</li>
              <li><strong>Usage Attribution</strong>: A user's quota is measured using the logical bytes referenced by the user's files, independent of physical savings from cross user deduplication.</li>
              <li><strong>Shared Folders</strong>: Shared file storage is billed against the file owner rather than invited viewers or editors, preventing quota double charging.</li>
            </ul>
          </section>

          <section>
            <h3>Enterprise Security and Governance</h3>
            <ul>
              <li><strong>Administrative Audit Logging</strong>: Records immutable audit trails capturing every file access, modification, deletion, and sharing event.</li>
              <li><strong>Data Loss Prevention (DLP)</strong>: Scans uploaded files asynchronously for sensitive data such as credit card numbers, personal health information, or API credentials.</li>
              <li><strong>Legal Hold</strong>: Allows administrators to freeze file versions and prevent permanent deletion during active regulatory or legal investigations.</li>
            </ul>
          </section>

          <section>
            <h3>Real Time Collaborative Editing Extension</h3>
            <p>
              While file synchronization systems like Dropbox operate on complete file chunks, real time multi user document editors require character level synchronization:
            </p>
            <ul>
              <li><strong>Operational Transformation (OT)</strong>: Employs a centralized server to serialize and transform concurrent editing operations, as explored in <Link prefetch={false} href="/system-design/problems/82-google-docs-collaborative-editing" className="content-internal-link">Google Docs Collaborative Editing</Link>.</li>
              <li><strong>Conflict Free Replicated Data Types (CRDT)</strong>: Uses unique operation or element identifiers and deterministic merge metadata so clients can reconcile concurrent edits without requiring a single centralized ordering point.</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough Strategy</h3>
            <ul>
              <li>
                <strong>25 Minute Interview Strategy</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">
                  Prioritize content defined chunking and metadata separation before diving into staff level storage math or cross user deduplication privacy trade offs.
                </p>
                <ul className="minute-cut-list">
                  <li>Functional and Non Functional Requirements (3 min)</li>
                  <li>Metadata Database vs Blob Storage Separation (4 min)</li>
                  <li>Content Defined Chunking and Deduplication Mechanics (7 min)</li>
                  <li>Delta Synchronization Protocol and Conflict Resolution (6 min)</li>
                  <li>Resumable Uploads and Storage Lifecycle Tiering (5 min)</li>
                </ul>
              </li>
              <li>Separate directory metadata in PostgreSQL from raw binary chunks in S3 early in the interview using <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">System Design Interview Patterns</Link>, explaining why relational metadata and content addressed blobs have completely different consistency profiles.</li>
              <li>Contrast fixed size chunking with Content Defined Chunking (CDC) using Rabin fingerprints, demonstrating how a 1 byte insertion at position zero can invalidate every fixed block while CDC limits the changed region until the content dependent boundaries realign.</li>
              <li>Explain content addressable storage where chunk SHA-256 hashes act as S3 keys, enabling global deduplication across files and user accounts to save 30 to 50 percent of total storage capacity.</li>
              <li>Apply <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link> to distribute chunk hashing workloads and partition block storage gateways across servers evenly without cascading rebalances during scale out.</li>
              <li>Detail the delta sync protocol where the client compares its local hash list against server metadata, downloading only missing chunks and uploading only newly generated deltas.</li>
              <li>Walk through conflict resolution for offline concurrent edits, explaining why general purpose file storage platforms adopt the conflicted copy pattern rather than complex collaborative text algorithms.</li>
              <li>Quantify network bandwidth using <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link>, calculating that a 1 KB modification to a 100 MB file reduces network transfer from 100 MB down to approximately 4 MB with CDC.</li>
              <li>Highlight the common architectural anti pattern of proxying multi gigabyte file uploads through application servers, demonstrating that clients must stream binary chunks directly to S3 via pre signed URLs.</li>
            </ul>
          </section>

          <section>
            <h3>Related Problems</h3>
            <p>
              File chunking, content addressable storage, and collaborative editing connect directly to these related system design architectures:
            </p>
            <ul>
              <li>
                <Link prefetch={false} href="/system-design/problems/82-google-docs-collaborative-editing" className="content-internal-link">
                  Google Docs Collaborative Editing
                </Link> explores real time character level synchronization using Operational Transformation and CRDTs.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/87-blob-storage-s3" className="content-internal-link">
                  Blob Storage (S3)
                </Link> examines distributed content addressed object storage, LSM tree chunk indexing, and multi region durability.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/92-p2p-file-transfer-bittorrent" className="content-internal-link">
                  P2P File Transfer (BitTorrent)
                </Link> details decentralized chunk verification, torrent piece selection algorithms, and Merkle tree hash integrity.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/21-storage-types-block-file-object" className="content-internal-link">
                  Storage Types: Block, File, and Object Storage
                </Link> provides foundational comparisons across storage abstractions and file system semantics.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/27-merkle-tree" className="content-internal-link">
                  Merkle Tree
                </Link> explores hierarchical cryptographic data verification for rapid diff detection across distributed replicas.
              </li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade Offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Fixed Size Chunking vs Content Defined Chunking (CDC)</h3>
            <p>
              Interview discussions frequently challenge your choices on chunking algorithms, metadata database selection, and conflict handling. Walk through each trade off and state what you would pick for a cloud storage platform operating at Dropbox scale.
            </p>
            <p>
              Fixed size chunking divides files into static byte blocks such as 4 MB segments. When a user inserts a single byte at the beginning of a document, later boundaries shift and the resulting hashes can change across the rest of the file, which can force a full reupload. Content Defined Chunking instead uses a sliding window rolling hash such as a Rabin fingerprint to place boundaries according to the data content rather than byte offset. An insertion changes a local region until the boundary pattern realigns. For a 100 MB file with a 1 KB modification, the example assumes CDC transfers approximately 4 MB compared with 100 MB for fixed size chunking, giving a 25 fold reduction in bandwidth.
            </p>
          </section>

          <section>
            <h3>Why PostgreSQL for Metadata (Not MongoDB or Cassandra)</h3>
            <p>
              File metadata workloads require strong relational capabilities including directory hierarchy traversal, B tree indexes on parent folder identifiers, and strict uniqueness constraints on directory names. PostgreSQL provides ACID transaction guarantees to ensure that creating a file version and updating its chunk list happen atomically. While NoSQL databases like MongoDB or Cassandra offer horizontal scalability, Cassandra lacks relational joins, transactions, and unique constraints, making directory tree consistency fragile. PostgreSQL with horizontal sharding by owner_id and a Redis cache aside layer provides both the relational integrity and the throughput required at exabyte scale.
            </p>
          </section>

          <section>
            <h3>Conflict Resolution: Operational Transformation vs CRDT vs Conflicted Copies</h3>
            <p>
              Real time collaboration engines such as Google Docs use Operational Transformation with centralized operation ordering. Some collaborative editors use Conflict Free Replicated Data Types to merge concurrent edits without a single centralized coordinator. These techniques require document aware data models and can carry additional memory and algorithmic complexity. General purpose cloud storage platforms synchronize arbitrary binary files, including compiled binaries, videos, and spreadsheets, where automatic merging is generally not possible. Dropbox style storage uses optimistic concurrency control with the conflicted copy pattern, preserving both versions when a conflict occurs.
            </p>
          </section>

          <section>
            <h3>Deduplication: Within User vs Cross User</h3>
            <p>
              Within user deduplication stores duplicate files or chunks only once per account. It limits storage savings compared with global deduplication. Cross user deduplication compares chunk hashes across all users and can save 30 to 50 percent of total platform storage. It also introduces an existence disclosure risk because an attacker may infer whether another user stores a specific file by observing whether an upload initialization skips the chunk. Production systems can mitigate this through blinded hash verification, rate limits, or by accepting the privacy trade off in exchange for the storage savings.
            </p>
          </section>

          <section>
            <h3>Upload Strategy: Whole File vs Chunked Direct Upload vs Direct Streaming</h3>
            <p>
              Uploading files as monolithic single objects creates severe reliability issues because a network failure near the end of a 10 GB transfer can force a restart from byte zero. Streaming large payloads through application servers also turns backend instances into high bandwidth bottlenecks. The preferred architecture uses direct chunk uploads with pre signed S3 URLs. The client uploads multiple 4 MB chunks in parallel directly to object storage, retries failed chunks independently, skips chunks that already exist through deduplication, and keeps application servers focused on metadata operations.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
