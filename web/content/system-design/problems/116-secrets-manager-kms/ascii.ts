export const architectureAscii = `
┌──────────────┐  ┌──────────────┐  ┌──────────────┐
│ Microservice │  │ CI/CD Runner │  │ Admin Console│
│ (workload)   │  │ (deploy)     │  │ (operators)  │
└──────┬───────┘  └──────┬───────┘  └──────┬───────┘
       │ mTLS + IAM      │ OIDC token      │ SSO + MFA
┌──────▼─────────────────▼─────────────────▼──────────────────────────────┐
│                         API Gateway / Edge                              │
│              (AuthN, RBAC policy check, rate limit, audit correlation)  │
└──────┬──────────────────────────────────────────────────────────────────┘
       │
┌──────▼──────────────────────────────────────────────────────────────────┐
│                    Secrets Manager Control Plane                        │
│  ┌─────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  │
│  │ Secret      │  │ Dynamic      │  │ Rotation     │  │ Policy &     │  │
│  │ Lifecycle   │  │ Secrets      │  │ Scheduler    │  │ RBAC Engine  │  │
│  │ API         │  │ Engine       │  │              │  │              │  │
│  └──────┬──────┘  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  │
│         │                │                 │                 │          │
│  ┌──────▼────────────────▼─────────────────▼─────────────────▼───────┐  │
│  │              Envelope Encryption Orchestrator                     │  │
│  │   (generate DEK → encrypt payload → KMS wrap DEK → store blob)    │  │
│  └──────┬────────────────────────────────────────────────────────────┘  │
└─────────┼───────────────────────────────────────────────────────────────┘
          │
┌─────────▼─────────┐   ┌─────────────────┐   ┌─────────────────────────┐
│  KMS / Crypto     │   │  Metadata DB    │   │  Encrypted Blob Store   │
│  Service (HSM)    │   │  (PostgreSQL)   │   │  (S3 / object storage)  │
│  - CMK in HSM     │   │  secrets,       │   │  ciphertext + wrapped   │
│  - Encrypt/Decrypt│   │  versions,      │   │  DEK per version        │
│  - Key rotation   │   │  leases, ACLs   │   │                         │
│  - FIPS 140-2 L3  │   │  WAL replication│   │                         │
└─────────┬─────────┘   └────────┬────────┘   └────────────┬────────────┘
          │                      │                         │
┌─────────▼──────────────────────▼─────────────────────────▼─────────────┐
│  Kafka: secret-access-events → Audit Service → ClickHouse (immutable)  │
│  Regional replication bus (leader-elected replication per region)       │
└────────────────────────────────────────────────────────────────────────┘
`;

export const envelopeEncryptionAscii = `
WRITE (store secret):
  ┌─────────────┐
  │  Plaintext  │  API key, DB password, TLS cert PEM
  │  (in memory)│
  └──────┬──────┘
         │ 1. Generate random DEK (256-bit AES key, never persisted raw)
         ▼
  ┌─────────────┐     2. AES-256-GCM encrypt plaintext
  │ Ciphertext  │───────────────────────────────────────────┐
  └─────────────┘                                           │
         │                                                  │
         │ 3. KMS.Encrypt(DEK, CMK_id): DEK wrapped in HSM  │
         ▼                                                  ▼
  ┌─────────────┐                              ┌─────────────────────────┐
  │ Wrapped DEK │                              │ Persist to blob store   │
  │ + key_ver   │                              │ + metadata row          │
  └─────────────┘                              └─────────────────────────┘

READ (get secret value):
  ┌─────────────┐     RBAC + mTLS identity check + audit event (pre-commit)
  │ AuthZ pass  │
  └──────┬──────┘
         │ 1. Load metadata (version, cmk_id, blob_ref)
         ▼
  ┌─────────────┐     2. KMS.Decrypt(wrapped_DEK) → plaintext DEK (in HSM boundary)
  │ Wrapped DEK │
  └──────┬──────┘
         │ 3. AES-256-GCM decrypt ciphertext in memory
         ▼
  ┌─────────────┐     4. Return to caller over TLS; zeroize buffers
  │  Plaintext  │     5. Append immutable audit: who, what, when, trace_id
  └─────────────┘

CMK ROTATION (no secret re-encryption required immediately):
  - New CMK version signs future wraps; old version unwraps existing DEKs
  - Background re-wrap job: decrypt DEK with old CMK ver, then wrap with new ver
  - Secret plaintext never leaves envelope during re-wrap
`;
