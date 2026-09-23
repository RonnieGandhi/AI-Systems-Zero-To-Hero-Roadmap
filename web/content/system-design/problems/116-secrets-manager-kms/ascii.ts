export const architectureAscii = `
┌──────────────┐   ┌──────────────┐  ┌──────────────┐
│ Microservice │   │ CI/CD Runner │  │ Admin Console│
│ (workload)   │   │ (deploy)     │  │ (operators)  │
└──────┬───────┘   └──────┬───────┘  └──────┬───────┘
       │ mTLS + IAM       │ OIDC token      │ SSO + MFA
       └──────────────────┼─────────────────┘
                          │
┌─────────────────────────▼───────────────────────────────────────────────┐
│                         API Gateway / Edge                              │
│       AuthN, tenant isolation, RBAC policy check, rate limits,          │
│                         trace correlation                               │
└─────────────────────────┬───────────────────────────────────────────────┘
                          │
┌─────────────────────────▼───────────────────────────────────────────────┐
│                    Secrets Manager Control Plane                        │
│  ┌─────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  │
│  │ Secret      │  │ Dynamic      │  │ Rotation     │  │ Policy &     │  │
│  │ Lifecycle   │  │ Secrets      │  │ Scheduler    │  │ RBAC Engine  │  │
│  │ API         │  │ Engine       │  │ + Leader     │  │ + Versioned  │  │
│  │             │  │ + Leases     │  │ Election     │  │ Cache        │  │
│  └──────┬──────┘  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  │
│         │                │                 │                 │          │
│  ┌──────▼────────────────▼─────────────────▼─────────────────▼───────┐  │
│  │              Envelope Encryption Orchestrator                     │  │
│  │     Generate DEK → AES-256-GCM → KMS wrap/unwrap → zeroize        │  │
│  └──────┬───────────────────────────────────────────────┬────────────┘  │
└─────────┼───────────────────────────────────────────────┼───────────────┘
          │                                               │
          │ hot DEK cache                                 │ lease/admin access
┌─────────▼────────────────┐                   ┌──────────▼──────────────┐
│ Redis Regional Cache     │                   │ Target Database Engines │
│ - plaintext DEK TTL 60s  │                   │ - dynamic users/roles   │
│   only in protected path │                   │ - VALID UNTIL / revoke  │
│ - mTLS + tenant scope    │                   └─────────────────────────┘
│ - policy versions        │
│ - rate-limit counters    │
└─────────┬────────────────┘
          │ cache miss / KMS operation
┌─────────▼─────────┐   ┌─────────────────┐   ┌─────────────────────────┐
│  KMS / Crypto     │   │  Metadata DB    │   │  Encrypted Blob Store   │
│  Service (HSM)    │   │  (PostgreSQL)   │   │  (S3 / object storage)  │
│  - CMK in HSM     │   │  secrets,       │   │  ciphertext + wrapped   │
│  - Encrypt/Decrypt│   │  versions,      │   │  DEK per version        │
│  - Key rotation   │   │  leases, ACLs   │   │                         │
│  - FIPS 140-3 L3  │   │  RLS + WAL/rep. │   │  cross-region replica   │
└─────────┬─────────┘   └────────┬────────┘   └────────────┬────────────┘
          │                      │                         │
          │                      └──────────┬──────────────┘
          │                                 │ async replication
          │                    ┌────────────▼────────────┐
          │                    │ Secondary Regions       │
          │                    │ read replicas + object  │
          │                    │ replicas + regional KMS │
          │                    │ failover / RPO checks   │
          │                    └─────────────────────────┘
          │
          │ access event
┌─────────▼──────────────────────────────────────────────────────────────┐
│ Durable Audit Spool / WAL                                              │
│ Append before request completion, then retry until Kafka acknowledges  │
└─────────┬──────────────────────────────────────────────────────────────┘
          │ async publish
┌─────────▼──────────────────────────────────────────────────────────────┐
│ Kafka: secret-access-events                                            │
│ 128 partitions, partition by tenant_id, 7-year replay/retention window │
│ Consumers: audit-indexer, SIEM forwarder, anomaly detector, metering   │
└─────────┬──────────────────────────────────────────────────────────────┘
          │
┌─────────▼──────────────────────────────┐
│ ClickHouse Immutable Audit Store       │
│ WORM tier + hash chaining + tenant     │
│ partitioning + compliance export       │
└────────────────────────────────────────┘
`;

export const envelopeEncryptionAscii = `
WRITE (store secret):
  ┌─────────────┐
  │  Plaintext  │  API key, DB password, TLS certificate PEM
  │  (volatile  │  service memory only
  │   memory)   │
  └──────┬──────┘
         │ 1. Generate random DEK (256-bit AES key, never persisted raw)
         ▼
  ┌─────────────┐     2. AES-256-GCM encrypt plaintext
  │ Ciphertext  │───────────────────────────────────────────┐
  └──────┬──────┘                                           │
         │                                                  │
         │ 3. KMS.Encrypt(DEK, CMK_id): wrap DEK in HSM     │
         ▼                                                  ▼
  ┌─────────────┐                              ┌─────────────────────────┐
  │ Wrapped DEK │                              │ Persist                 │
  │ + cmk_ver   │                              │ ciphertext + wrapped    │
  └─────────────┘                              │ DEK + metadata row      │
                                               └─────────────────────────┘

READ (get secret value):
  ┌─────────────┐
  │ AuthZ pass  │  RBAC + tenant check + mTLS/OIDC identity
  └──────┬──────┘
         │ 1. Load metadata (version, cmk_id, blob_ref)
         ▼
  ┌──────────────────┐
  │ Redis DEK cache? │── hit ──► use unwrapped DEK within bounded TTL
  └────────┬─────────┘
           │ miss
           ▼
  ┌─────────────┐     2. KMS.Decrypt(wrapped_DEK)
  │ Wrapped DEK │────────► HSM unwraps CMK, returns plaintext DEK
  └──────┬──────┘          into authorized service memory
         │
         │ 3. AES-256-GCM decrypt ciphertext in volatile memory
         ▼
  ┌─────────────┐
  │  Plaintext  │  4. Return over TLS and zeroize plaintext and DEK buffers
  └──────┬──────┘
         │
         │ 5. Durable audit staging before response completion
         ▼
  ┌───────────────────┐
  │ Audit Spool / WAL │──► Kafka ──► ClickHouse immutable store
  └───────────────────┘

CMK ROTATION (no secret re-encryption required):
  - New CMK version wraps future DEKs, while old versions remain available to unwrap existing DEKs
  - Background re-wrap job unwraps each DEK with the old CMK version, then wraps it with the new version
  - Secret ciphertext is never decrypted during re-wrap
  - Re-wrap is idempotent and can resume from a persisted checkpoint after failure
`;
