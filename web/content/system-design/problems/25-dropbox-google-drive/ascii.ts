export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────────────┐
│                                   CLIENTS                                    │
│                                                                              │
│  ┌────────────────────────────────────────────────────────────────────────┐  │
│  │  Desktop / Mobile Sync Agent                                           │  │
│  │                                                                        │  │
│  │  • File watcher: detects local changes through OS events               │  │
│  │  • Chunker: content defined chunking with Rabin fingerprint            │  │
│  │  • Sync engine: compares local chunks with server metadata             │  │
│  │  • Delta upload: sends only missing or changed chunks                  │  │
│  │  • Dedup: skips chunks already present by canonical SHA 256 hash       │  │
│  │  • Offline queue: keeps changes until the device reconnects            │  │
│  └───────────────────────────────┬────────────────────────────────────────┘  │
│                                  │                                           │
└──────────────────────────────────┼───────────────────────────────────────────┘
                                   │
            ┌──────────────────────┼───────────────────────────────────┐
            │                      │                                   │
      Metadata API          Direct chunk upload                 Change delivery
            │               and download through                       │
            │               pre signed S3 URLs                         │
            ▼                      │                                   ▼
┌──────────────────┐               │                         ┌──────────────────────┐
│   API Gateway    │               │                         │ Notification Service │
│                  │               │                         │                      │
│ • Auth           │               │                         │ • Consumes           │
│ • Rate limiting  │               │                         │   file changed events│
│ • Routing        │               │                         │ • Resolves owner and │
└────────┬─────────┘               │                         │   shared subscribers │
         │                         │                         │ • WebSocket /        │
         ▼                         │                         │   long polling       │
┌──────────────────┐               │                         │ • Offline devices use│
│ Metadata Service │               │                         │   durable sync cursor│
│                  │               │                         └──────────────────────┘
│ • File tree      │               │
│ • File versions  │               │                         ┌──────────────────────┐
│ • Chunk refs     │               └────────────────────────►│ Chunk Storage Gateway│
│ • Sharing ACLs   │                                         │  (control / verify)  │
│ • Legal holds    │                                         │                      │
│ • Sync journal   │                                         │ • Issues / validates │
│ • Cache aside    │                                         │   pre signed access  │
│ • Atomic commit  │                                         │ • Checks object meta │
│   + outbox row   │                                         │ • Does not proxy     │
└───────┬──────────┘                                         │   large payloads     │
        │                                                    └───────────┬──────────┘
        │ ACID transaction                                               │
        ▼                                                                │
┌───────────────────────────┐                                            │
│ PostgreSQL Metadata DB    │                                            │
│                           │                                            │
│ • files                   │                                            │
│ • file_versions           │                                            │
│ • 256 shards by owner_id  │                                            │
│ • sharing ACLs            │                                            │
│ • sync journal (90d min)  │                                            │
│ • legal holds / tombstones│                                            │
│                           │                                            │
│ Chunk index is separate,  │                                            │
│ sharded by chunk_hash     │                                            │
└────────────┬──────────────┘                                            │
             │ WAL / CDC                                                 │
             ▼                                                           │
┌──────────────────────────┐                                             │
│ Debezium CDC             │                                             │
│                          │                                             │
│ Metadata commit + outbox │                                             │
│       → Kafka events     │                                             │
└────────────┬─────────────┘                                             │
             │                                                           │
             ▼                                                           │
┌───────────────────────────────────────────────────────────────────┐    │
│                               KAFKA                               │    │
│                                                                   │    │
│  file-changed • sync-events (fan out per user)                    │    │
│  partition key: owner_id / user_id                                │    │
│                                                                   │    │
│  Consumers:                                                       │    │
│    ├─► Notification Service ► delivery workers ► gateways         │    │
│    ├─► Sync Workers (chunk ref deltas, shared scope journal)      │    │
│    └─► Elasticsearch Indexer                                      │    │
└────────────┬───────────────────────────────┬──────────────────────┘    │
             │                               │                           │
             │                               │                           │
             ▼                               ▼                           │
┌─────────────────────┐           ┌───────────────────────┐              │
│ Sync Workers        │           │ Elasticsearch         │              │
│                     │           │                       │              │
│ • Process downstream│           │ • Derived search      │              │
│   file state        │           │   index               │              │
│ • Maintain sync     │           │ • Eventual consistency│              │
│   workflows         │           │ • Tombstone handling  │              │
└─────────────────────┘           └───────────────────────┘              │
                                                                         ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                         OBJECT STORAGE AND CACHE                            │
│                                                                             │
│  ┌──────────────────────────────┐       ┌────────────────────────────────┐  │
│  │ S3 Content Addressed Chunks  │       │ Redis Cache Aside              │  │
│  │                              │       │                                │  │
│  │ chunks/{2 chars}/{sha256}    │       │ • Hot directory listings       │  │
│  │ • Immutable chunk objects    │       │ • File lookup paths            │  │
│  │ • SHA 256 of canonical       │       │ • Permission / metadata cache  │  │
│  │   uncompressed content       │       │                                │  │
│  │ • Optional zstd / LZ4        │       │ • Not authoritative            │  │
│  │   canonical representation   │       │                                │  │
│  │ • AES 256 + KMS at rest      │       └────────────────────────────────┘  │
│  │ • Standard → IA → Glacier IR │                                           │
│  └──────────────────────────────┘                                           │
│                                                                             │
│  Cross user deduplication: identical canonical hashes reference one chunk   │
└─────────────────────────────────────────────────────────────────────────────┘

DIRECT DATA PATHS:

  Upload:
    Client ──pre signed PUT──► S3 chunk object
             │
             └──metadata / authorization──► Metadata Service

  Download:
    Client ──metadata request──► Metadata Service
    Client ──signed GET────────► S3 chunk objects

  Important:
    Large chunk payloads bypass application servers. The Chunk Storage Gateway
    handles authorization and verification rather than proxying the payload.

CONFLICT RESOLUTION:

  Device A (offline edit)          Device B (online edit)
           │                              │
           │ both edit same file          │
           └──────────────┬───────────────┘
                          │
                          ▼
               Metadata Service checks
                    explicit base_version
                          │
                    version mismatch
                          │
                          ▼
               ┌───────────────────────┐
               │ Reject stale update   │
               │ with 409 Conflict     │
               └──────────┬────────────┘
                          │
                          ▼
                 Preserve both revisions
                          │
              ┌───────────┴───────────┐
              ▼                       ▼
        report.pdf          report (Alice's conflicted copy).pdf
                          │
                          ▼
                 User resolves manually
`;

export const dagPipelineAscii = `Client Local File
       │
       ▼
Content Defined Chunking
(Rabin fingerprint, 4 MB target,
 256 KB min, 8 MB max)
       │
       ├─► SHA 256 per chunk
       │
       └─► Compare against local and server metadata
                         │
                         ▼
                   Missing chunks only
                         │
                         ▼
              Optional canonical compression
                    (zstd / LZ4)
                         │
                         ▼
             Direct upload to S3 via
                pre signed URLs
                         │
                         ▼
                Object integrity check
                         │
                         ▼
              Metadata Service commits
                   new file version
                         │
                         ├─► file_versions
                         ├─► chunk reference counts
                         ├─► durable sync journal
                         └─► transactional outbox
                                      │
                                      ▼
                                 CDC → Kafka
                                      │
                         ┌────────────┼────────────┐
                         ▼            ▼            ▼
                   Notification   Sync Workers   Elasticsearch
                     Service                       Indexer

DELETE / RESTORE:

  Delete:
    Metadata tombstone → outbox → CDC / Kafka
                       ├─► revoke share links
                       ├─► notify other devices
                       ├─► update search index
                       └─► after retention, decrement version chunk refs
                                      │
                                      ▼
                             Reference count = 0
                                      │
                                      ▼
                             Delayed S3 garbage collection

  Restore:
    Select historical version → create a new active version
    with the selected manifest; keep version numbers and sync cursors monotonic.
`;
