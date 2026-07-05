export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                        CLIENTS                                         │
│   SDKs (Python boto3, Java, Go), CLI, Console, REST API                │
└───────────────────────────┬────────────────────────────────────────────┘
                            │ HTTPS
┌───────────────────────────▼────────────────────────────────────────────┐
│                   API GATEWAY / LOAD BALANCER                          │
│  - TLS termination                                                     │
│  - Authentication (IAM signature verification: AWS Signature V4)       │
│  - Rate limiting per account                                           │
│  - Request routing by bucket name                                      │
│  - Large request handling (chunked transfer encoding)                  │
└───────────────────────────┬────────────────────────────────────────────┘
                            │
┌───────────────────────────▼────────────────────────────────────────────┐
│                   API SERVICE LAYER                                    │
│                                                                        │
│  ┌────────────────┐  ┌──────────────────┐  ┌────────────────────┐      │
│  │ Object Service │  │ Bucket Service   │  │ IAM / Auth Service │      │
│  │                │  │                  │  │                    │      │
│  │ - PUT object   │  │ - Create bucket  │  │ - Policy eval      │      │
│  │ - GET object   │  │ - List buckets   │  │ - ACL check        │      │
│  │ - DELETE object│  │ - Bucket policies│  │ - Pre-signed URL   │      │
│  │ - HEAD object  │  │ - Versioning cfg │  │   generation       │      │
│  │ - Multipart    │  │ - Lifecycle rules│  │ - Cross-account    │      │
│  │   upload       │  │ - CORS config    │  │   access           │      │
│  └───────┬────────┘  └────────┬─────────┘  └────────────────────┘      │
│          │                    │                                        │
└──────────│────────────────────│────────────────────────────────────────┘
           │                    │
┌──────────│────────────────────│─────────────────────────────────────────┐
│     METADATA LAYER            │                                         │
│          │                    │                                         │
│  ┌───────▼────────────────────▼─────────────────────────┐               │
│  │  Metadata Store (Distributed KV / Sharded DB)        │               │
│  │                                                      │               │
│  │  Key:   bucket_name + "/" + object_key               │               │
│  │  Value: {                                            │               │
│  │    object_id: UUID,                                  │               │
│  │    version_id: UUID,                                 │               │
│  │    size: 1048576,                                    │               │
│  │    content_type: "image/jpeg",                       │               │
│  │    checksum_sha256: "abc123...",                     │               │
│  │    storage_class: "STANDARD",                        │               │
│  │    data_locations: [                                 │               │
│  │      {node: "dn-17", volume: "vol-3", offset: 4096}, │               │
│  │      {node: "dn-42", volume: "vol-1", offset: 8192}, │               │
│  │      {node: "dn-63", volume: "vol-7", offset: 2048}  │               │
│  │    ],                                                │               │
│  │    created_at: "2026-03-14T10:00:00Z",               │               │
│  │    custom_metadata: {"x-amz-meta-author": "alice"}   │               │
│  │  }                                                   │               │
│  │                                                      │               │
│  │  Implementation options:                             │               │
│  │  - DynamoDB / FoundationDB (S3's actual choice)      │               │
│  │  - TiKV + Raft                                       │               │
│  │  - CockroachDB (for strong consistency)              │               │
│  │  - Sharded by hash(bucket + key)                     │               │
│  └──────────────────────────────────────────────────────┘               │
│                                                                         │
└─────────────────────────────────────────────────────────────────────────┘

┌───────────────────────────────────────────────────────────────────────────┐
│                    DATA STORAGE LAYER                                     │
│                                                                           │
│  ┌─────────────────────────────────────────────────────────┐              │
│  │  Data Nodes (hundreds to thousands)                     │              │
│  │                                                         │              │
│  │  Each data node:                                        │              │
│  │  ┌───────────────────────────────────────┐              │              │
│  │  │  Volumes (logical disk groups)        │              │              │
│  │  │  - Volume 1: [block1][block2][block3] │              │              │
│  │  │  - Volume 2: [block1][block2]         │              │              │
│  │  │                                       │              │              │
│  │  │  Each block: ~64MB (like GFS/HDFS)    │              │              │
│  │  │  Small objects: packed into a single  │              │              │
│  │  │    block with other small objects     │              │              │
│  │  │  Large objects: split across multiple │              │              │
│  │  │    blocks                             │              │              │
│  │  └───────────────────────────────────────┘              │              │
│  │                                                         │              │
│  │  Data placement:                                        │              │
│  │  - 3 replicas across 3 Availability Zones               │              │
│  │  - Placement decided by Placement Service               │              │
│  │  - Rebalancing: background process moves data when      │              │
│  │    nodes added/removed                                  │              │
│  └─────────────────────────────────────────────────────────┘              │
│                                                                           │
│  ┌─────────────────────────────────────────────────────────┐              │
│  │  Erasure Coding (for cold/archive storage)              │              │
│  │                                                         │              │
│  │  Instead of 3× replication (3× storage cost):           │              │
│  │  Reed-Solomon (10, 4): split into 10 data + 4 parity    │              │
│  │  Storage overhead: 1.4× (vs 3× for replication)         │              │
│  │  Can tolerate loss of any 4 of 14 fragments             │              │
│  │  Trade-off: higher CPU for encode/decode, slower reads  │              │
│  │                                                         │              │
│  │  Used for: Infrequent Access, Glacier, Archive tiers    │              │
│  └─────────────────────────────────────────────────────────┘              │
│                                                                           │
│  ┌────────────────────────────────────────────────────────┐               │
│  │  Placement Service                                     │               │
│  │  - Tracks all data nodes + volumes + disk health       │               │
│  │  - Decides where to place new object replicas          │               │
│  │  - Ensures replicas span different AZs/racks           │               │
│  │  - Triggers rebalancing on node failure                │               │
│  │  - Consistent hashing ring or CRUSH-like algorithm     │               │
│  └────────────────────────────────────────────────────────┘               │
│                                                                           │
└───────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                   BACKGROUND SERVICES                                  │
│                                                                        │
│  ┌─────────────────┐  ┌──────────────────┐  ┌─────────────────────┐    │
│  │ Garbage         │  │ Lifecycle        │  │ Replication         │    │
│  │ Collector       │  │ Manager          │  │ Repair              │    │
│  │                 │  │                  │  │                     │    │
│  │ - Scan for      │  │ - Evaluate rules │  │ - Anti-entropy:     │    │
│  │   orphaned data │  │ - Transition to  │  │   compare checksums │    │
│  │   blocks        │  │   cheaper tiers  │  │   across replicas   │    │
│  │ - Delete data   │  │ - Delete expired │  │ - Rebuild lost      │    │
│  │   for deleted   │  │   objects        │  │   replicas (bit-rot │    │
│  │   objects       │  │ - Abort stale    │  │   or disk failure)  │    │
│  │ - Reclaim space │  │   multipart      │  │ - Background scrub  │    │
│  │   from old      │  │   uploads        │  │   (weekly)          │    │
│  │   versions      │  │                  │  │                     │    │
│  └────────┬────────┘  └──────────────────┘  └─────────────────────┘    │
│           │                                                            │
│  ┌────────▼────────────────────────────────────────────────────────┐   │
│  │  Kafka (Async Event Bus)                                        │   │
│  │  - object-lifecycle-events (PUT/DELETE/tier transitions)        │   │
│  │  - replication-repair-events (anti-entropy, checksum mismatch)  │   │
│  │  - multipart-upload-events (stale upload abort)                 │   │
│  └─────────────────────────────────────────────────────────────────┘   │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
`;
