export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                             CLIENTS                                                    │
│  SDKs / CLI / Console / REST API                                                                       │
└───────────────────────────────────────────────────────────────┬────────────────────────────────────────┘
                                                                │ HTTPS / signed requests
                                                                ▼
┌────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                      API GATEWAY / LOAD BALANCER                                       │
│  • TLS termination  • IAM / policy authentication  • Rate limiting  • Tenant / bucket routing          │
│  • Request validation  • Control-plane routing  • Large-transfer handoff to signed data endpoint       │
└───────────────────────────────────────────────────────────────┬────────────────────────────────────────┘
                                                                │
                                                                ▼
┌────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                           OBJECT API LAYER                                             │
│                                                                                                        │
│  ┌──────────────────────┐   ┌──────────────────────┐   ┌────────────────────────┐                      │
│  │ Object Service       │   │ Bucket / IAM Service │   │ Multipart Coordinator  │                      │
│  │                      │   │                      │   │                        │                      │
│  │ PUT / GET / HEAD     │   │ Bucket lifecycle     │   │ Initiate / part / list │                      │
│  │ DELETE / LIST        │   │ Versioning / CORS    │   │ Complete / abort       │                      │
│  │ Range requests       │   │ Policy / ACL checks  │   │ upload_id + part state │                      │
│  │ Metadata validation  │   │ Pre-signed URLs      │   │ ETag + checksum state  │                      │
│  │ ≤ 5 GB single PUT    │   │ Short-lived scope    │   │ Retry by part number   │                      │
│  │ > 5 GB → multipart   │   │                      │   │ Idempotent completion  │                      │
│  │ 5 TB design max      │   │                      │   │                        │                      │
│  └──────────┬───────────┘   └──────────┬───────────┘   └───────────┬────────────┘                      │
│             │                          │                           │                                   │
└─────────────┼──────────────────────────┼───────────────────────────┼───────────────────────────────────┘
              │                          │                           │
              │ object metadata          │ bucket config / auth      │ multipart state
              ▼                          ▼                           ▼
┌─────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                        METADATA / CONTROL PLANE                                         │
│                                                                                                         │
│  ┌──────────────────────────────────────┐      ┌─────────────────────────────────────────────────────┐  │
│  │ Strongly Consistent Metadata Store   │      │ Placement Service                                   │  │
│  │                                      │      │                                                     │  │
│  │ Version records:                     │      │ • Tracks nodes / volumes / disk health              │  │
│  │  (bucket, key, version_id)           │      │ • Chooses failure-domain-aware placement            │  │
│  │                                      │      │ • Keeps RF=3 hot copies across distinct AZs/racks   │  │
│  │ Current-version pointer:             │      │ • Allocates replica / fragment destinations         │  │
│  │  (bucket, key) → current version     │      │ • Rebalances after node add / remove / failure      │  │
│  │                                      │      │ • Detects under-replication and starts repair       │  │
│  │ Namespace index:                     │      └───────────────────────────┬─────────────────────────┘  │
│  │  ordered + range partitioned for LIST│                                  │                            │
│  │                                      │                                  │ placement                  │
│  │ Multipart state: upload_id + parts   │                                  │                            │
│  │                                      │                                  │                            │
│  │ Linearizable CAS / version ordering  │                                  │                            │
│  │ Delete markers + custom metadata     │                                  │                            │
│  │ Data locations + checksums           │                                  │                            │
│  └──────────────────────────┬───────────┘                                  │                            │
│                             │                                              │                            │
│  Bucket metadata: owner / region / versioning / lifecycle / CORS / policy  │                            │
│                             │                                              │                            │
│                             │ metadata transaction                         │                            │
│                             ▼                                              │                            │
│  ┌──────────────────────────────────────────────────────────────────────┐  │                            │
│  │ Durable Outbox / Event Log                                           │  │                            │
│  │ Metadata commit + durable lifecycle event record persist together.   │  │                            │
│  │ Kafka publication is retried asynchronously, so object visibility    │  │                            │
│  │ never depends on a one-shot event publish succeeding.                │  │                            │
│  └───────────────────────────────────┬──────────────────────────────────┘  │                            │
└──────────────────────────────────────┼─────────────────────────────────────┼────────────────────────────┘
                                       │                                     │
                                       │ durable events                      │ placement decisions
                                       ▼                                     ▼
┌───────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                             DATA PLANE                                                    │
│                                                                                                           │
│  ┌──────────────────────────────────────────────────────┐    ┌─────────────────────────────────────────┐  │
│  │ Optional Signed Data Endpoint / CDN                  │    │ Data Nodes                              │  │
│  │                                                      │    │                                         │  │
│  │ • Pre-signed PUT / GET for bulk payloads             │    │ Hot tier: RF=3 across 3 AZs             │  │
│  │ • HMAC-SHA256 + expiry + bucket/key scope            │    │ • Append-only volume files              │  │
│  │ • Content-type / checksum constraints                │    │ • Fixed-size 64 MB logical blocks       │  │
│  │ • Routes to current healthy placement                │    │ • Small objects packed into blocks      │  │
│  │ • Optional CDN caching for hot objects               │    │ • Large objects span multiple blocks    │  │
│  │ • Request coalescing on cache misses                 │    │ • In-memory block index for O(1) lookup │  │
│  └──────────────────────────────┬───────────────────────┘    │ • Object / block checksums              │  │
│                                 │                            │ • Encryption at rest                    │  │
│                                 │ bulk object bytes          │ • Read replicas can expand for hotspots │  │
│                                 └───────────────────────────►│                                         │  │
│                                                              └───────────────────┬─────────────────────┘  │
│                                                                                  │ replicas / blocks      │
│  ┌───────────────────────────────────────────────────────────────────────────────▼──────────────────┐     │
│  │ Cold / Archive Erasure-Coding Pipeline                                                           │     │
│  │ Lifecycle transitions colder data here. Illustrative 6+3 or RS(10,4) profiles place fragments    │     │
│  │ across failure domains, reduce storage overhead versus 3x replication, and cost more CPU/I/O     │     │ 
│  │ during reconstruction. Exact coding is a design choice, not a claim about S3 internals.          │     │
│  └──────────────────────────────────────────────────────────────────────────────────────────────────┘     │
└───────────────────────────────────────────────────────────────────────────────────────────────────────────┘
          ▲                         ▲                                    ▲
          │ regular GET / PUT       │ read / write placement             │ repair / reconstruction
          │                         │                                    │
          └─────────────────────────┴────────────── Object Service ──────┘

┌─────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                         ASYNCHRONOUS EVENT BUS                                          │
│                                                                                                         │
│  ┌────────────────────────────────────────────────────────────────────────────────────────────────────┐ │
│  │ Kafka                                                                                              │ │
│  │ object-lifecycle-events: 128 partitions, key = hash(bucket_name, object_key)                       │ │
│  │ replication-repair-events: 64 partitions, key = data_node_id                                       │ │
│  │ multipart-upload-events: key = upload_id                                                           │ │
│  │ Events: ObjectCreated / ObjectRemoved / restore / tier transition / repair / multipart lifecycle   │ │
│  │ Delivery: durable, asynchronous, at-least-once, with idempotent and replay-safe consumers          │ │
│  │ Consumers: Lifecycle Manager / GC / repair workers / usage metering / audit / downstream flows     │ │
│  └───────────────────────────────────────────────────────┬────────────────────────────────────────────┘ │
│                                                          │                                              │
└──────────────────────────────────────────────────────────┼──────────────────────────────────────────────┘
                                                           │ events
                                                           ▼
┌────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                      BACKGROUND / MAINTENANCE PLANE                                    │
│                                                                                                        │
│  ┌──────────────────────┐  ┌──────────────────────┐  ┌────────────────────────┐  ┌──────────────────┐  │
│  │ Lifecycle Manager    │  │ Garbage Collector    │  │ Anti-entropy / Repair  │  │ Compaction       │  │
│  │                      │  │                      │  │                        │  │                  │  │
│  │ • Daily tier rules   │  │ • Scan tombstones    │  │ • Continuous scrub     │  │ • Reclaim blocks │  │
│  │ • Standard → IA      │  │ • Find orphan chunks │  │ • Weekly corpus cover  │  │ • Rewrite sparse │  │
│  │ • IA → Glacier       │  │ • Version cleanup    │  │ • Detect checksum loss │  │   volumes        │  │
│  │ • Glacier → Archive  │  │ • 48h reclaim target │  │ • Rebuild lost copy    │  │ • Update indexes │  │
│  │ • Abort stale uploads│  │                      │  │ • Throttle rebuilds    │  │                  │  │
│  └──────────┬───────────┘  └──────────┬───────────┘  └───────────┬────────────┘  └────────┬─────────┘  │
│             │                         │                          │                        │            │
│             └─────────────────────────┴──────────────┬───────────┴────────────────────────┘            │
│                                                      │                                                 │
│                                                      ▼                                                 │
│                     Metadata Store / Data Nodes / Placement Service                                    │
│                     • tier metadata  • delete markers  • orphan detection • replica repair             │
└────────────────────────────────────────────────────────────────────────────────────────────────────────┘

                                      OPTIONAL MULTI-REGION DR
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│  Cross-region replication of object versions and metadata is asynchronous. Strong read-after-write holds │
│  within the authoritative namespace region. Global writes require one regional authority per bucket or   │
│  an explicitly designed synchronous cross-region consistency protocol. Signed endpoints remain scoped to │
│  an authorized region / placement token.                                                                 │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────┘

WRITE PATH:
  Client → API Gateway → Object Service → Placement Service → write / verify RF=3 data →
  atomically commit version + current-version pointer + namespace state + durable event record → 200

READ PATH:
  Client → API Gateway / signed endpoint → Object Service → metadata lookup → healthy replica / EC fragments →
  stream bytes → verify checksum → fail over and trigger repair on corruption

LIST PATH:
  Client → Object Service → ordered namespace index(bucket, prefix, continuation token) → committed keys only

DELETE PATH:
  Unversioned: remove current mapping immediately → mark physical data unreachable → lazy GC
  Versioned: create delete marker → hide current version → older versions remain addressable until lifecycle cleanup
`;
