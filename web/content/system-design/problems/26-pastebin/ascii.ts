export const architectureAscii = `
                                   ┌─────────────┐
                                   │   Clients   │
                                   │(Browser/API)│
                                   └──────┬──────┘
                                          │
                                   ┌──────▼──────┐
                                   │ DNS / Global│
                                   │   Routing   │
                                   │ Geo routes  │
                                   │ to nearest  │
                                   │ region      │
                                   └──────┬──────┘
                                          │
                    ┌─────────────────────┴─────────────────────┐
                    │                                           │
             Public paste GETs                            API / dynamic traffic
                    │                                           │
             ┌──────▼──────┐                             ┌──────▼───────┐
             │ CDN /       │                             │ API Gateway  │
             │ CloudFront  │                             │ Auth, rate   │
             │             │                             │ limit,CAPTCHA│
             │ Public HTML │                             │ SSL / route  │
             │ + raw text  │                             └──────┬───────┘
             │ edge cache  │                                    │
             └──────┬──────┘                                    │
         cache miss └───────┐    ┌────────────────┬─────────────┴───────┐
                            │    │                │                     │          
                     ┌──────▼────▼─┐       ┌──────▼─────┐        ┌──────▼─────┐
                     │ Read Service│       │   Write    │        │ Delete /   │
                     │             │       │  Service   │        │ Expiry Svc │
                     │ Redis first │       └──────┬─────┘        └──────┬─────┘
                     │ MySQL miss  │              │                     │
                     │ S3 miss     │              │                     │
                     │ expiry check│              │                     │
                     └─┬───────────┘              │                     │
                       │                          │                     │
           ┌───────────┴─────┐              ┌─────▼────────┐            │
           │                 │              │     KGS      │            │
     ┌─────▼──────┐   ┌──────▼──────┐       │  8 char      │            │
     │   Redis    │   │    MySQL    │       │  Base62      │            │
     │   Cluster  │   │  Metadata   │◄──────│  batched     │            │
     │            │   │             │       │  allocation  │            │
     │ • Public   │   │ • owner     │       └──────┬───────┘            │
     │ • Unlisted │   │ • visibility│              │                    │
     │ • Private  │   │ • expiry    │       ┌──────▼──────┐             │
     │   auth     │   │ • consumed  │       │ KGS Key Pool│             │
     │   scoped   │   │ • deleted   │       │ MySQL       │             │
     │ • TTL ≤    │   │ • views     │       │ unused/used │             │
     │   expiry   │   │ • checksum  │       └─────────────┘             │
     └─────┬──────┘   │ • outbox    │                                   │
           │ miss     └───────┬─────┘                                   │
           │                  │                                         │
           │          ┌───────▼────────┐                                │
           │          │  S3 Object     │◄───────────────────────────────┘
           └─────────►│    Storage     │     physical delete after
                      │                │     logical delete / expiry
                      │ content ≤10 MB │
                      │ zstd compressed│
                      │ prefixed by key│
                      └───────┬────────┘
                              │
                              │ MySQL transactionally records
                              │ metadata + outbox event
                              ▼
                     ┌──────────────────┐
                     │   Outbox Relay   │
                     │ retry until      │
                     │ Kafka publish    │
                     └────────┬─────────┘
                              │
                     ┌────────▼─────────┐
                     │      Kafka       │
                     │                  │
                     │ paste-created    │
                     │ paste-deleted    │
                     │ paste-viewed     │
                     └───┬────┬────┬────┘
                         │    │    │
             ┌───────────┘    │    └──────────────────┐
             ▼                ▼                       ▼
     ┌────────────────┐ ┌───────────────┐ ┌──────────────────────┐
     │ Analytics      │ │ Moderation    │ │ View Count Updater   │
     │ Worker         │ │ Scanner       │ │ idempotent batched   │
     │ → ClickHouse   │ │ async scan    │ │ deltas → MySQL/Redis │
     └────────────────┘ └───────────────┘ └──────────────────────┘

                     paste-deleted event
                              │
                              ▼
                  ┌────────────────────────┐
                  │ Cache Invalidation     │
                  │ Worker                 │
                  │ • Redis eviction       │
                  │ • CDN purge / retry    │
                  └───────────┬────────────┘
                              │
                       ┌──────┴──────┐
                       ▼             ▼
                    Redis          CDN
                   eviction        purge

READ SEMANTICS
  Public      → CDN → Read Service → Redis → MySQL → S3
  Unlisted    → bypass public CDN → authenticated Redis → MySQL → S3
  Private     → owner authentication → auth scoped Redis → MySQL → S3
  Burn after  → bypass CDN and Redis → read S3 → atomic MySQL consume claim
                 → only successful claimant returns content
                 → consumed_at / deleted_at + outbox event
                 → async Redis/CDN invalidation and physical S3 cleanup

WRITE SEMANTICS
  Write Service → KGS → S3 upload → MySQL metadata + outbox transaction → 201 Created
  Outbox Relay → Kafka remains asynchronous and off the synchronous create path.
  S3 upload before a failed MySQL commit creates an orphan candidate for cleanup.

EXPIRATION / DELETE
  Delete or expiry → logical state change in MySQL + outbox event
                  → Redis invalidation + CDN purge
                  → retryable physical S3 deletion
  MySQL expiry / deleted state is authoritative during any CDN invalidation window.

MULTI REGION
  Primary region: MySQL writes, S3 writes, and regional application services
  Secondary region: asynchronous MySQL metadata replication + S3 cross region replication
  Regional failover promotes the secondary region according to the DR runbook.
  Redis is rebuildable cache state and is not authoritative.
`;
