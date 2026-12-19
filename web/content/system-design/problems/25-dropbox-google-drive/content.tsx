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
  { metric: "Average file size", calculation: "Typical cloud storage workload distribution. Most files are smaller than the 4 MB chunk target, so most files are one chunk", value: "500 KB" },
  { metric: "Total logical storage", calculation: "100B files x 500 KB average file size", value: "50 PB" },
  { metric: "Unique bytes after cross-user dedup", calculation: "50 PB x (1 - 30% to 50% planning assumption for savings, which varies a lot by workload)", value: "25 to 35 PB" },
  { metric: "With replication (3x), before dedup", calculation: "50 PB x 3 copies. This is the physical ceiling. S3 keeps its copies across availability zones inside the per-GB price, so the billed footprint is the unique bytes, per region", value: "150 PB" },
  { metric: "Metadata size", calculation: "100B file rows x ~300 bytes with indexes, before version history and chunk rows", value: "~30 TB" },
  { metric: "DAU", calculation: "Product usage assumption", value: "100M" },
  { metric: "File sync events / day", calculation: "Workload assumption (10 sync events per active user per day)", value: "1B" },
  { metric: "Sync events / sec", calculation: "1B file sync events ÷ 86,400 seconds", value: "~12K" },
  { metric: "Metadata reads / sec", calculation: "Assume ~4 metadata reads per sync event: 12K x 4 = 48K, rounded", value: "~50K" },
  { metric: "Average changed data per sync", calculation: "Typical document or code delta modification (10% of file)", value: "50 KB" },
  { metric: "Chunks in the largest file", calculation: "50 GB maximum file ÷ 4 MB average chunk", value: "~12,800" },
  { metric: "Online devices at peak", calculation: "Assumption: 100M DAU x 2 devices x 25% connected at once", value: "~50M" },
  { metric: "Notification gateway nodes", calculation: "50M connections ÷ 100K connections per node", value: "~500" },
];

const ftRows = [
  { concern: "Chunk loss in S3", solution: "The storage layer targets 99.999999999% (11 nines) object durability inside a region, backed by asynchronous cross region replication for disaster recovery. Because dedup makes one chunk back many files, a background scrubber also re-hashes a sample of chunks and repairs from the replica." },
  { concern: "Metadata DB loss", solution: "Each PostgreSQL shard has a primary with synchronous replication to an in region standby in another availability zone, an asynchronous replica in the second region, and daily snapshot backups to S3." },
  { concern: "Partial upload failure", solution: "Resumable chunk uploads allow the client to retry only failed or missing chunks without reuploading the entire file. The upload session lasts 24 hours." },
  { concern: "Sync conflict", solution: "The commit is rejected with 409 and the client saves its copy as an explicit conflicted copy, which preserves both revisions without silently overwriting data." },
  { concern: "Client crash during sync", solution: "After restart, the client compares its local hash state with server metadata and requests only the missing delta chunks." },
  { concern: "Dedup reference counting", solution: "Reference changes are idempotent per (version, chunk) and reconciled hourly. Garbage collection removes a chunk only after the count reaches zero, a grace period of at least 48 hours has elapsed, and a fresh recheck still shows zero." },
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
      - "Notification Service (fans one change out to every user who can see the file)"
      - "Sync Workers (extend the journal for shared scopes and apply chunk reference deltas to the chunk index)"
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
    retention: "1 day"
    producers:
      - "Notification Service"
    consumers:
      - "Delivery workers, which look up the user's gateway in the Redis connection registry and push over an internal RPC"

cluster_configuration:
  replication_factor: 3
  min_insync_replicas: 2
  producer_guarantees: "Idempotent publishing with enable.idempotence=true and a transactional outbox on metadata commits"
  dead_letter_queue: "file-changed-dlq"

processing_paths:
  synchronous_path: "Client verifies uploaded chunks, the Metadata Service commits the metadata transaction and outbox event in PostgreSQL, then returns HTTP 201 Created without waiting for Kafka delivery"
  asynchronous_path: "CDC publishes file-changed events to Kafka. The Notification Service fans them out to sync-events, delivery workers push compact notifications to the connected devices, Sync Workers process downstream state, and the Elasticsearch Indexer updates derived search documents."`;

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
    "c6a1f3d2b4e5968778a9b0c1d2e3f405162738495a6b7c8d9e0f1a2b3c4d5e6f",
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
    "c6a1f3d2b4e5968778a9b0c1d2e3f405162738495a6b7c8d9e0f1a2b3c4d5e6f",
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
      "chunk_hash": "c6a1f3d2b4e5968778a9b0c1d2e3f405162738495a6b7c8d9e0f1a2b3c4d5e6f",
      "download_url": "https://storage.driveplatform.com/chunks/c6/c6a1f3d2b4e5968778a9b0c1d2e3f405162738495a6b7c8d9e0f1a2b3c4d5e6f?signature=abc123",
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
  "409 Conflict (VERSION_MISMATCH): client base version is stale. The client retries the commit as a new file with a conflicted copy name, which needs no chunk uploads",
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
    archive_tier: "S3 Glacier Instant Retrieval for chunks after 90 days under the lifecycle policy, because it still serves a read in milliseconds. Glacier Flexible Retrieval takes minutes to hours and would make an old file unopenable"
    note: "Lifecycle rules look at object age, not last read. A chunk shared by a hot file can be tiered by age, so S3 Intelligent-Tiering is the alternative when access patterns are unpredictable"`;

const kafkaTopicsSummary = `# Kafka Topic Architecture for File Synchronization
topics:
  file-changed:
    partition_key: "owner_id"
    description: "Emitted when a file or directory changes. The event identifies the committed version and change type so consumers can fetch authoritative metadata or the file manifest when needed."
  sync-events:
    partition_key: "user_id"
    description: "Carries one delta notification per affected user. Delivery workers resolve the user's gateway through the Redis connection registry and push over a persistent WebSocket"`;

export const content: ProblemContent = {
  slug: "25-dropbox-google-drive",
  quickCard: {
    kind: "hld",
    archetype: "Keep relational metadata in PostgreSQL apart from content-addressed S3 chunks, and let content-defined chunking make a small edit upload only its changed chunk.",
    decisions: [
      { choice: "Content-defined chunking with a Rabin fingerprint, 4 MB target", why: "Boundaries follow content, so an insertion disturbs a local region. Fixed-size blocks would shift every later hash." },
      { choice: "Presigned S3 uploads for missing chunks only", why: "The client sends ordered SHA-256 hashes and gets URLs for unknown chunks, so app servers never proxy file payloads." },
      { choice: "PostgreSQL metadata sharded by `owner_id`, with a separate chunk index", why: "Trees need ACID within one owner. Cross-user dedup counts live in a chunk index sharded by hash, updated idempotently from the outbox." },
      { choice: "Commit with `base_version` and keep conflicted copies", why: "A stale version is rejected and saved under a conflicted copy name, since binary files cannot be merged automatically." },
      { choice: "Reference-counted chunks with delayed garbage collection", why: "GC deletes only at count zero, after a 48 hour grace period, with no legal hold." },
    ],
    numbers: [
      { label: "storage with 3x replication, before dedup", value: "150 PB" },
      { label: "file sync events per second", value: "~12K" },
      { label: "chunk durability target", value: "99.999999999%" },
      { label: "propagation to online devices", value: "< 5 seconds" },
    ],
    failures: [
      { what: "Chunk reference counts drift from reality", fix: "An hourly job compares `reference_count` with actual `file_versions` references before GC runs." },
      { what: "An upload dies partway through a large file", fix: "The client resumes within the 24 hour session, asks which hashes are stored, and retries only the missing ones." },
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
    "22-raid-and-durability-basics",
  ],
  seniorDepth: {
    slug: "25-dropbox-google-drive",
    targetLevel: "staff",
    sheetGuidance: {
      arch25: "Separate metadata in PostgreSQL from content addressed chunks in S3. Explain content defined chunking, why a 1 KB edit to a 100 MB file uploads one chunk of about 4 MB, and how the client commits with a base version.",
      arch50: "Cover delta sync, cross user deduplication by content hash, resumable uploads for 50 GB files, the durable change journal for offline catch up, Kafka file change notifications, and conflicted copy resolution.",
      arch75: "Staff: metadata sizing near 30 TB and owner_id sharding with a separate chunk index, reference counted garbage collection with a 48 hour grace period, 50M notification connections, dedup privacy, and a warm standby second region."
    },
    preamble: {
      prompt: "Design Dropbox or Google Drive cloud file storage and multi device synchronization for 500M users. Users upload files up to 50 GB, sync across desktop, mobile, and web devices, share folders, and resolve conflicts when multiple devices edit while offline.",
      clarifyingQuestions: [
        {
          question: "Is cross user deduplication acceptable, or must each user's bytes be isolated?",
          why: "Global dedup is planned at 30 to 50 percent savings on 50 PB of logical data, but the upload handshake tells a client which chunks already exist, so an attacker can learn whether someone stores a file. Early Dropbox clients were publicly shown to leak this through the upload handshake, and a proof of possession check on skipped chunks reduces the risk."
        },
        {
          question: "How fast must changes reach the other devices, and what happens to a device offline for weeks?",
          why: "A 5 second target for online devices needs persistent connections (about 50M at peak here), while a multi minute target would allow polling. Offline devices cannot rely on Kafka, which keeps events for 7 days, so the answer decides whether we need a durable change journal."
        },
        {
          question: "Is this file sync or character level collaboration such as Google Docs?",
          why: "File sync preserves both revisions as a conflicted copy because binary files cannot be merged. Character level editing needs Operational Transformation or CRDTs, which is a different concurrency model that belongs to the Google Docs problem."
        },
        {
          question: "What is the typical edit, a full replacement or a small in place change, and how large are the files?",
          why: "With a 500 KB average file most files are a single chunk, so chunking only pays off for the large files where a 1 KB edit would otherwise force a 100 MB upload. CDC with a 4 MB target turns that into about 4 MB, while fixed blocks would shift on any insertion."
        }
      ],
      inScope: [
        "Content defined chunking, SHA-256 content addressing and cross user deduplication",
        "Presigned direct chunk uploads, resumable for files up to 50 GB",
        "Version commit with base_version, conflicted copies, and version restore",
        "PostgreSQL metadata sharded by owner_id, a chunk index, and reference counted garbage collection",
        "Change notification to online devices and a durable journal for offline catch up",
        "Warm standby disaster recovery in a second region"
      ],
      outOfScope: [
        "Character level collaborative editing, covered in Google Docs Collaborative Editing",
        "Desktop and mobile client implementation and file preview rendering",
        "Building the object store itself, which Blob Storage (S3) covers",
        "Virus and DLP scanning internals"
      ],
      assumptions: [
        "500M users with 200 files each, so 100B files, at 500 KB on average, which is 50 PB logical and about 30 TB of file metadata",
        "100M DAU with 10 sync events each, so about 12K sync events per second and about 50K metadata reads per second",
        "About 50M devices connected at peak, and propagation to online devices within 5 seconds",
        "11 nines object durability inside a region, 99.99% availability for downloads and metadata queries, and 30 to 50 percent dedup savings as a planning figure"
      ]
    },
    probes: [
      {
        question: "Walk me through how a file is split and deduplicated. Why not simply cut it into fixed 4 MB blocks?",
        answer: "The client cuts the file with content defined chunking, a Rabin rolling hash over a 48 byte window that declares a boundary when the hash matches a pattern, with a 256 KB minimum, a 4 MB target and an 8 MB maximum. Each chunk gets a SHA-256 digest that is both its identity and its S3 key. Fixed 4 MB blocks are simpler, and Dropbox's published design uses them, but one inserted byte near the start shifts every later block and changes every later hash. The client sends the ordered hash list at upload init, the server replies with the hashes it has not stored, and only those chunks are uploaded. The honest caveat is that the average file is 500 KB, so most files are one chunk and gain nothing from chunking, and the gain comes from large files and from dedup across users, which is planned at 30 to 50 percent savings. The cost is that one chunk now backs many files, so a lost or wrongly deleted chunk damages all of them, which is why deletion is conservative.",
        level: "senior"
      },
      {
        question: "A user changes 1 KB in a 100 MB file. What exactly crosses the network, and in what order?",
        answer: "The agent re-chunks the file locally, and because boundaries follow content only the chunk holding the edit gets a new hash, while its neighbours keep theirs once the boundary pattern realigns. That chunk averages about 4 MB and is at most 8 MB, so the upload is 4 to 8 MB instead of 100 MB, which is 12 to 25 times less. The order matters. The client uploads the new chunk to S3 through a presigned URL first, then calls complete with the base version and the ordered hash list, and the Metadata Service commits the new version and an outbox row in one transaction. If the client crashes after the upload, nothing is visible and the retry finds the chunk already stored, so it costs no bandwidth. CDC then publishes the change event and other devices download only the chunks they lack. Smaller chunks would shrink the delta but multiply the metadata rows, so 4 MB is the balance.",
        level: "senior"
      },
      {
        question: "Two devices edit the same file at version 2, one of them offline. What does each see?",
        answer: "The commit carries base_version 2. Whichever device commits first creates version 3. The second commit finds the file at version 3, so the server rejects it with 409 VERSION_MISMATCH and the current version. The losing client then commits the same chunks as a new file named like report (Alice's conflicted copy).pdf with base_version 0. Its chunks are already in S3, so this costs no upload. Both revisions survive, and the user merges them by hand, because binary files such as images, archives and spreadsheets cannot be merged automatically. Operational Transformation or CRDTs would only help for files with a known structure, and they are a different problem. Two edge cases need a stated rule. In this design an edit against a concurrent deletion restores the file so no work is lost, and a rename against an edit both succeed because the rename changes the name and not the version content.",
        level: "senior"
      },
      {
        question: "How does a 50 GB upload survive a laptop sleeping at hour three?",
        answer: "A 50 GB file is about 12,800 chunks of 4 MB. The init call sends the ordered hash list, which is under 1 MB as hex, and creates an upload session that lasts 24 hours. Presigned URLs are issued in batches and each lives 1 hour, so a resumed client simply asks for fresh URLs. Each chunk is its own PUT with a SHA-256 checksum, so there is no multipart state to lose, and the client uploads several chunks in parallel. To resume, the client asks the server which hashes are already stored, rather than trusting a local offset, so a crash at any point costs at most the chunks in flight. At 20 Mbps the full upload takes about 5.6 hours, so the 24 hour session leaves room for several sleeps. Chunks uploaded for a session that never commits stay unreferenced and are swept by garbage collection after the grace period.",
        level: "senior"
      },
      {
        question: "A device was offline for three weeks and Kafka only keeps events for 7 days. How does it catch up?",
        answer: "Notifications are only hints, and the source of truth is a durable change journal written in the same transaction as the metadata. Each synchronization scope, either the user's own tree or one shared folder, has a monotonically increasing sequence, and a journal record holds the file, version, change type, deletion state and timestamp. The device stores one cursor per scope and calls getChangesSince in pages of 100 until has_more is false, so Kafka retention never matters. The journal keeps at least 90 days, and a cursor older than that gets a 410 so the client does a full tree listing and diffs it against its local hashes. The cost is a counter row per scope, so a very busy shared folder serializes its commits on that row, which is acceptable at hundreds of changes per second per folder.",
        level: "senior"
      },
      {
        question: "Cross user dedup tells a client that a chunk already exists. Why is that a security problem, and what do you do?",
        answer: "There are two attacks. The first is existence probing, where an attacker uploads a known file's hashes and learns from the skipped chunks that another user has it. The second is worse, because if a hash alone proves ownership, anyone who learns a chunk's SHA-256 can claim it and then download the file. The defence is proof of possession. For each chunk the server is asked to skip, it sends a random nonce and a few random byte ranges, and the client must return a SHA-256 over the nonce plus those ranges, which the server checks with ranged GETs on S3. Pair that with per account rate limits on init calls, and offer tenants who cannot accept any leak two options, within account dedup only or client side encryption, which disables dedup for them. The residual leak is real, so the design states plainly that global dedup trades a little privacy for 30 to 50 percent less storage.",
        level: "staff"
      },
      {
        question: "Metadata is about 30 TB and dedup is global. How do you shard it, and where do reference counts live?",
        answer: "Files and versions are sharded by owner_id into 256 logical shards (hash of owner_id mod 256), mapped onto fewer physical PostgreSQL clusters at first, so about 120 GB of file rows per logical shard before versions, and a shard can move to its own cluster without rehashing. The tree, sibling name uniqueness and permissions all live inside one owner's shard, so they stay ACID. Reference counts cannot, because one chunk is referenced from many owners. They live in a chunk index sharded by chunk_hash. The version commit in the owner shard writes the version and an outbox row, and Sync Workers apply the deltas to the chunk index idempotently, keyed by (version_id, chunk_hash). The race is garbage collection running before the delta lands or after a client was told a chunk exists. So GC needs a zero count, an age of at least 48 hours, which exceeds the 24 hour upload session, and a fresh recheck, and an hourly job compares counts with real version references. Moving a file across owners is a copy plus a delete, because it would otherwise be a cross shard transaction.",
        level: "staff"
      },
      {
        question: "50M devices are connected. How do you deliver a change in a folder shared with 100K people?",
        answer: "Connections terminate on about 500 gateway nodes at 100K connections each, and a Redis registry maps user to gateway. The Notification Service consumes file-changed, resolves everyone who can see the file, and writes one compact event per affected user to sync-events, partitioned by user_id so each user's events stay in order. Delivery workers look up the user's gateway and push. For the 100K member folder that is 100K events from one change, so the service coalesces changes inside a 1 second window into a single note that the scope advanced to sequence N, and the device then pulls the journal. Delivery is deliberately at most once, because a lost push is repaired by the next heartbeat or reconnect, where the client calls getChangesSince. That keeps gateways stateless, and a dead gateway costs only a reconnect storm, which jittered backoff smooths.",
        level: "staff"
      },
      {
        question: "The primary region is lost. What do you promise, and what is the failure mode?",
        answer: "This is the warm standby tier described in Multi-Region and Disaster Recovery, with an RPO of seconds and an RTO of about 15 minutes. Each metadata shard has a synchronous standby in a second availability zone and an asynchronous replica in the second region, so the loss on a regional failure is the replication lag. Chunks reach the second region through S3 cross region replication, and S3 Replication Time Control is backed by an SLA of 99.9 percent of objects within 15 minutes. The failure mode is ordering, because metadata can replicate faster than chunks, so after promotion a version may point at a chunk that has not arrived. The standby marks those versions pending, serves the previous version, and reconciles when the chunk lands. Writes inside the lag window are lost on the server, but devices still hold them locally and re-sync. The old primary is fenced before promotion to prevent split brain. Active active waits for EU residency, and then the answer is placing an owner's shards in the owner's home region, not multiple writers.",
        level: "staff"
      },
      {
        question: "What breaks first at 10x, which is about 120K sync events per second?",
        answer: "Raw write rate is not the first problem, because 120K events per second over 256 logical shards is under 500 per shard, which a primary handles. The hot spots break first. A very busy shared folder serializes on its scope sequence row, a popular chunk such as an operating system image takes a refcount update from every user who stores it, and a large folder multiplies one change into 100K notifications. The fixes are batching sequence allocation per scope, applying refcount deltas in batches in the chunk index instead of one row update per version, and the coalescing window on notifications. Metadata reads at about 500K per second go to Redis and read replicas, and the commit path returns 201 after the database commit, without waiting for Kafka or the WebSocket push.",
        level: "senior"
      }
    ],
    evolution: [
      {
        phase: "Phase 1: MVP (Whole File Storage and Polling Sync)",
        description: "A monolith stores whole files in S3 and directory metadata in one PostgreSQL instance, and clients poll for modifications. This works until users start editing large files, because each save reuploads the entire file.",
        components: [
          "Monolith API and Metadata Service",
          "PostgreSQL primary",
          "S3 whole object storage",
          "Client polling sync agent"
        ],
        trigger: "Large 100 MB files are reuploaded on every save, which creates bandwidth overhead and cost spikes."
      },
      {
        phase: "Phase 2: Chunked Sync (CDC and Event Driven Push)",
        description: "Content defined chunking targets 4 MB average chunks with SHA-256 deduplication and presigned direct S3 uploads. A durable change journal backs cursor based catch up, and Kafka file-changed events drive WebSocket notifications through delivery workers. One PostgreSQL cluster still holds the version, the reference counts and the outbox row in a single transaction.",
        components: [
          "Chunk Storage Gateway (upload authorization and S3 verification)",
          "Client side chunker (Rabin fingerprint)",
          "Change journal and getChangesSince",
          "Kafka event bus (file-changed and sync-events)",
          "Notification Service and WebSocket gateways"
        ],
        trigger: "File metadata approaches what one PostgreSQL primary can hold and back up, which is a few TB of rows, or the 12K sync events per second peak saturates it."
      },
      {
        phase: "Phase 3: Multi PB Scale (Sharded Metadata, Chunk Index and Second Region)",
        description: "Shard file metadata by owner_id into 256 logical shards and move reference counts into a chunk index sharded by chunk_hash. Add S3 tiering to Standard, Infrequent Access and Glacier Instant Retrieval, cross region replication with a warm standby metadata replica, and a distributed garbage collection fleet.",
        components: [
          "Sharded PostgreSQL by owner_id",
          "Chunk index sharded by chunk_hash",
          "S3 cross region replication",
          "Storage lifecycle tiering",
          "Distributed chunk garbage collection fleet"
        ],
        trigger: "File rows pass about 30 TB, the single transaction can no longer cover cross user reference counts, and European Union data residency requires owner shards to live in a home region."
      }
    ],
    operational: {
      slos: [
        {
          metric: "Metadata operation p99 latency",
          target: "< 200ms",
          rationale: "File creation, renaming, and permission updates must feel instantaneous. A single shard primary key transaction plus the Redis cache aside layer for listings keeps it inside the budget."
        },
        {
          metric: "Chunk upload completion p99",
          target: "< 5s per 4 MB chunk",
          rationale: "Presigned PUTs go straight to S3, so the time is dominated by the client uplink. 4 MB in 5 seconds needs about 6.4 Mbps, and a failed chunk retries on its own."
        },
        {
          metric: "Sync propagation latency",
          target: "< 5 seconds to online devices",
          rationale: "The budget is the commit, CDC into Kafka, fan out to sync-events, the gateway push, and the device fetching the journal page. Offline devices catch up from the journal on reconnect."
        },
        {
          metric: "Data durability",
          target: "99.999999999% (11 nines)",
          rationale: "S3 stores each chunk redundantly across availability zones. End to end SHA-256 checks on upload and download, and a background scrubber, catch silent corruption."
        }
      ],
      incidents: [
        {
          scenario: "Partial upload failure during a chunk transfer",
          detection: "Upload session timeout alerts fire when client retry counts exceed allowable thresholds.",
          mitigation: "The client resumes by asking which hashes are stored. Unreferenced chunks from sessions that never commit are swept by garbage collection after the grace period."
        },
        {
          scenario: "Metadata DB failover during active sync",
          detection: "PostgreSQL replication lag exceeds 5 seconds accompanied by elevated HTTP 5xx errors on metadata endpoints.",
          mitigation: "Promote the standby database to primary, enable temporary read only mode for folder listings, and buffer change events in Kafka until write capability is restored."
        },
        {
          scenario: "Chunk reference count drift",
          detection: "S3 storage volume exceeds expected analytical totals by more than 10 percent, which indicates unreferenced orphaned chunks, or the hourly reconciliation finds a mismatch.",
          mitigation: "The hourly reconciliation compares chunk index counts with real file_versions references and corrects the counts. Garbage collection stays paused for the affected range until it matches."
        },
        {
          scenario: "Reconnect storm after a gateway node fails",
          detection: "Connection count on one gateway drops to zero while getChangesSince traffic spikes.",
          mitigation: "Clients reconnect with jittered exponential backoff and pull the journal, so no change is lost. Shed low priority polls first and keep the commit path unaffected."
        }
      ],
      costDrivers: [
        "S3 storage: 25 to 35 PB of unique bytes after dedup is the main ongoing expenditure, and a second region's replica roughly doubles it.",
        "Egress bandwidth: delta sync minimizes payload transfers, though 50,000 file reads per second still require edge caching for downloads.",
        "Cross user deduplication can save 30 to 50 percent of storage, with a privacy trade off because skipped chunks reveal that a file exists.",
        "Metadata database capacity: about 30 TB of file rows plus versions, and the chunk index, which is why sharding is driven by size more than by write rate.",
        "About 500 notification gateway nodes for 50M connections."
      ],
      multiRegion: "Run one primary region and a warm standby second region, which matches the warm standby tier in the multi region concept (RPO of seconds, RTO of about 15 minutes). Metadata shards replicate asynchronously across regions on top of a synchronous in region standby, and chunks replicate through S3 cross region replication with Replication Time Control. After promotion, versions whose chunks have not yet arrived stay pending and the previous version is served. Fence the old primary before promoting. Move to active active only when EU residency or global latency justifies it, and then place each owner's shards in a home region rather than accepting concurrent writers."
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
            <li><strong>Global Scalability</strong>: Support 500 million registered users, 100 billion files, and up to 150 petabytes of replicated storage before dedup.</li>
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
            <p>
              Be honest about where this pays off. The average file is 500 KB, below the 4 MB target, so most files are a single chunk and chunking adds nothing for them. The saving comes from large files that are edited in place and from deduplication of identical chunks across users. Dropbox&apos;s published design uses fixed 4 MB blocks, so treat content defined chunking as the stronger alternative for edit heavy files, at the price of a more complex client and variable chunk sizes. A 1 KB edit to a 100 MB file then uploads one chunk, about 4 MB on average and 8 MB at most, which is 12 to 25 times less than the whole file.
            </p>
            <CodeBlock language="text" code={"Simplified pseudocode: content defined chunking with a Rabin fingerprint\n    chunks = []\n    window_size = 48  # bytes\n    min_chunk = 256 * 1024    # 256 KB minimum\n    max_chunk = 8 * 1024 * 1024  # 8 MB maximum\n    target_chunk = 4 * 1024 * 1024  # 4 MB target\n    \n    position = 0\n    chunk_start = 0\n    \n    while position < len(data):\n        hash = rolling_rabin_update(hash, data[position])  # O(1) per byte, not a rehash of the window\n        chunk_size = position - chunk_start\n        \n        if (hash % target_chunk == 0 and chunk_size >= min_chunk) or chunk_size >= max_chunk:\n            chunks.append(data[chunk_start:position])\n            chunk_start = position\n        \n        position += 1\n    \n    chunks.append(data[chunk_start:])\n    return chunks"} />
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
              <li><strong>Upload Pipeline</strong>: The Metadata Service checks the ordered canonical SHA-256 manifest and returns pre signed S3 URLs only for missing chunks. The client uploads each chunk directly to S3 with an object-level checksum for the uploaded payload and records the canonical SHA-256 of the uncompressed content. S3 validates the uploaded bytes, while a background verifier can decompress and recheck the canonical content hash when compression is enabled. A 50 GB file has about 12,800 chunks, so upload URLs are issued in batches and each lives about 1 hour, while the upload session lasts 24 hours.</li>
              <li><strong>Proof of Possession</strong>: A hash alone must never be enough to claim an existing chunk, or anyone who learns a SHA-256 could read someone else&apos;s file. For each chunk the server is asked to skip, it issues a random nonce and a few random byte ranges, and the client must return a digest over the nonce and those ranges, which the server verifies with ranged reads from S3.</li>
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
              <li><strong>Atomic Version Commit</strong>: When an upload finishes, the service executes one ACID transaction in the owner&apos;s shard that checks base_version, creates the new version entry, updates the active chunk hash array, appends the change journal record, and writes an event to the transactional outbox for reliable Kafka dispatch. Reference counts for the chunks are updated in the chunk index, which is sharded by chunk hash because one chunk is shared by many owners. Sync Workers apply those deltas from the outbox event idempotently, keyed by version and chunk hash. While the metadata still fits one PostgreSQL cluster, the same transaction can update the counts directly.</li>
              <li><strong>Folder Move Validation</strong>: Before changing a folder's parent_id, the service verifies that the target parent exists, is itself a folder, and is not the folder being moved or one of its descendants. The parent change and related permission checks commit atomically. A move between two different owners would cross shards, so it runs as a copy followed by a delete.</li>
            </ul>
          </section>

          <section>
            <h3>Notification Service</h3>
            <p>
              The notification service delivers real time synchronization alerts to registered user devices and collaborators when files are modified. Device fan out is asynchronous and bounded so a large shared resource does not block the metadata commit path.
            </p>
            <ul>
              <li><strong>Persistent Edge Connections</strong>: Maintains bidirectional WebSocket connections or HTTP long polling channels for about 50M devices at peak, which is roughly 500 gateway nodes at 100K connections each. A Redis registry maps each user to the gateway that holds the connection.</li>
              <li><strong>Kafka Driven Dispatch</strong>: Consumes file-changed events from Kafka, resolves the affected owner and shared-resource subscriber set, and writes one compact event per user to sync-events. Delivery workers look up the user&apos;s gateway in the registry and push it. Changes within a 1 second window for the same scope are coalesced, so a folder shared with 100K people produces one note per member saying the scope advanced to sequence N.</li>
              <li><strong>Offline Catch Up Protocol</strong>: When a disconnected device regains network connectivity, it issues a cursor based query to the Metadata Service for changes in each synchronization scope since its last recorded cursor. Notifications are only hints and may be lost, because the journal is the source of truth.</li>
            </ul>
          </section>

          <section>
            <h3>Conflict Resolution</h3>
            <p>
              Concurrent edits across offline or disconnected devices are handled gracefully through optimistic concurrency control without silent data loss.
            </p>
            <p>
              Dropbox resolves concurrency by detecting revision mismatches during metadata commits. When two clients edit the same file simultaneously, the first commit succeeds in updating the primary version. The second client commit is rejected with a 409 for revision conflict, prompting the sync agent to commit the alternate file as a new file under an explicit conflicted copy name such as quarterly_financials (Alice's conflicted copy).pdf. Its chunks are already stored, so this second commit uploads nothing. This preserves both complete versions on disk, eliminates the risk of overwriting collaborator edits, and allows users to manually merge changes at their convenience.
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
              Tracks global content addressed chunks with reference counting to support cross user deduplication and asynchronous garbage collection. Once metadata is sharded by owner, this table becomes the chunk index sharded by chunk hash, and the counts are updated idempotently from outbox events. The canonical chunk hash covers the uncompressed content, while the stored representation may use the deployment's selected compression codec.
            </p>
            <CodeBlock language="sql" code={"CREATE TABLE chunks (\n    chunk_hash      VARCHAR(64) PRIMARY KEY, -- SHA-256 hexadecimal digest of uncompressed content\n    size            INT NOT NULL,            -- Canonical uncompressed byte size\n    storage_path    TEXT NOT NULL,           -- S3 object key\n    reference_count INT NOT NULL DEFAULT 0,  -- References from committed file versions\n    compressed_size INT,                     -- Stored size when compression is enabled\n    compression    VARCHAR(8) DEFAULT 'none',\n    created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP\n);\n\n-- While metadata fits one cluster, count changes occur in the same transaction as the file version commit.\n-- After sharding they are applied idempotently per (version_id, chunk_hash) from the outbox.\n-- Garbage collection rechecks after a grace period of at least 48 hours before deleting an object whose count is zero."} />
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
              A delete operation first marks the file or folder as deleted in PostgreSQL and records the change in the transactional outbox. A folder delete hides the subtree immediately at the metadata and authorization layer and emits a subtree deletion marker so clients can treat all descendants as deleted even while individual descendant tombstones are materialized asynchronously. The soft delete keeps historical versions available during the retention window. When a version becomes eligible for permanent purge, the purge worker removes the version metadata and decrements the reference counters for its chunks in a PostgreSQL transaction. A separate garbage collector deletes an S3 object only after the reference count reaches zero, a grace period of at least 48 hours has elapsed, a fresh recheck still shows zero, and no legal hold still applies. The 48 hours is longer than the 24 hour upload session, so a chunk that a client was told already exists cannot disappear before that client commits. Public share links are revoked as soon as the resource is soft deleted. A version marked with legal_hold remains protected from permanent purge.
            </p>
          </section>

          <section>
            <h3>Durable Sync Change Log</h3>
            <p className="text-sm text-muted">
              Cursor based offline catch up should not depend on Kafka retention alone. The Metadata Service writes a compact durable change journal alongside the metadata transaction or materializes it from the file change stream. Each record contains the resource owner, the affected file identifier, the version, the change type, the deletion state, the timestamp, and a monotonically increasing sequence within the synchronization scope. A synchronization scope represents either the user owned tree or a shared resource visible to that user. Online devices can use Kafka driven notifications for low latency delivery, while devices that reconnect after the Kafka retention window resume from the durable journal using the appropriate scope sequence as their synchronization cursor. This ensures shared folder changes are included even when the original Kafka notification has expired. The journal keeps at least 90 days of records, and a cursor older than that receives a 410 so the client lists the full tree and diffs it against its local hashes. The per scope sequence is a counter row, so one very busy shared folder serializes its commits on it.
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
              <li><strong>Payload Compression</strong>: Applying zstd or LZ4 compression to chunks prior to transmission reduces network egress volume and object storage consumption for text, documents and code. Media that is already compressed gains little, so the saving depends on the file mix.</li>
              <li><strong>Global Deduplication</strong>: Identical chunks uploaded across thousands of users are stored once globally, reducing total platform storage footprint by a planning figure of 30 to 50 percent, depending on the workload.</li>
            </ul>
          </section>

          <section>
            <h3>Storage Lifecycle Tiering</h3>
            <ul>
              <li><strong>Hot Storage (S3 Standard)</strong>: Keeps newly written chunks in the S3 Standard tier for their first 30 days.</li>
              <li><strong>Warm Storage (S3 Infrequent Access)</strong>: Automatically transitions chunks between 30 and 90 days old to a lower cost tier. Lifecycle rules look at object age, not last read, so a chunk shared by a hot file can still be tiered.</li>
              <li><strong>Cold Archive (S3 Glacier Instant Retrieval)</strong>: Moves chunks older than 90 days into S3 Glacier Instant Retrieval, which still serves a read in milliseconds. Glacier Flexible Retrieval is not used for live file content because a restore takes minutes to hours.</li>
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
              <li>Explain content addressable storage where chunk SHA-256 hashes act as S3 keys, enabling global deduplication across files and user accounts to save a planning figure of 30 to 50 percent of total storage capacity, and state the privacy cost.</li>
              <li>Map owner_id to a metadata shard and chunk_hash to a chunk index shard with a fixed set of 256 logical shards, as in <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link> and the sharding concept, so that scaling out moves whole logical shards instead of rehashing every key.</li>
              <li>Detail the delta sync protocol where the client compares its local hash list against server metadata, downloading only missing chunks and uploading only newly generated deltas.</li>
              <li>Walk through conflict resolution for offline concurrent edits, explaining why general purpose file storage platforms adopt the conflicted copy pattern rather than complex collaborative text algorithms.</li>
              <li>Quantify network bandwidth using <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link>, calculating that a 1 KB modification to a 100 MB file reduces network transfer from 100 MB down to about 4 MB with CDC, or 8 MB in the worst case.</li>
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
              Fixed size chunking divides files into static byte blocks such as 4 MB segments. When a user inserts a single byte at the beginning of a document, later boundaries shift and the resulting hashes can change across the rest of the file, which can force a full reupload. Content Defined Chunking instead uses a sliding window rolling hash such as a Rabin fingerprint to place boundaries according to the data content rather than byte offset. An insertion changes a local region until the boundary pattern realigns. For a 100 MB file with a 1 KB modification, content defined chunking uploads the one changed chunk, which averages about 4 MB and is at most 8 MB, compared with 100 MB for a whole file upload. That is a 12 to 25 fold reduction in bandwidth. Fixed size blocks also upload only one block for an in place edit, so the real advantage of CDC is for insertions and deletions.
            </p>
          </section>

          <section>
            <h3>Why PostgreSQL for Metadata (Not MongoDB or Cassandra)</h3>
            <p>
              File metadata workloads require strong relational capabilities including directory hierarchy traversal, B tree indexes on parent folder identifiers, and strict uniqueness constraints on directory names. PostgreSQL provides ACID transaction guarantees to ensure that creating a file version and updating its chunk list happen atomically. While NoSQL databases like MongoDB or Cassandra offer horizontal scalability, Cassandra lacks relational joins and multi row transactions, and it offers unique constraints only through slower lightweight transactions, which makes directory tree consistency fragile. PostgreSQL with horizontal sharding by owner_id and a Redis cache aside layer provides the relational integrity inside one owner&apos;s tree and the throughput required at this scale. The only data that crosses owners, the chunk reference counts, moves to a separate chunk index.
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
              Within user deduplication stores duplicate files or chunks only once per account. It limits storage savings compared with global deduplication. Cross user deduplication compares chunk hashes across all users and can save 30 to 50 percent of total platform storage. It also introduces an existence disclosure risk because an attacker may infer whether another user stores a specific file by observing whether an upload initialization skips the chunk. Production systems mitigate this with a proof of possession check on every chunk that is skipped, per account rate limits on upload initialization, within account dedup or client side encryption for tenants that cannot accept the leak, or by accepting the privacy trade off in exchange for the storage savings.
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
