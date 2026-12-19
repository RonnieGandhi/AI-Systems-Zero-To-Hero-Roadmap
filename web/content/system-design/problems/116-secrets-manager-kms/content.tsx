import Link from "@/components/link";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, envelopeEncryptionAscii } from "./ascii";

const capacityRows = [
  { metric: "Registered services / workloads", calculation: "Given", value: "100K" },
  { metric: "Secret versions (total)", calculation: "Given", value: "10M" },
  { metric: "Peak secret reads / sec", calculation: "Given", value: "50K" },
  { metric: "Avg secret payload size", calculation: "API keys ~256 B, TLS bundles ~8 KB, use 2 KB avg", value: "~2 KB" },
  { metric: "Encrypted blob storage", calculation: "10M versions x 2 KB", value: "~20 GB (+ replicas)" },
  { metric: "Metadata rows", calculation: "10M versions + 100K secret names", value: "~10M rows" },
  { metric: "KMS decrypt ops / sec (peak)", calculation: "1 decrypt per read (DEK unwrap)", value: "50K" },
  { metric: "Audit events / sec (peak)", calculation: "1 event per read + writes/rotations", value: "~55K" },
  { metric: "Audit storage / day", calculation: "55K x 86400 x 500 B", value: "~2.4 TB/day (compressed ~400 GB)" },
  { metric: "Dynamic secret leases active", calculation: "10% of services x 2 leases avg", value: "~20K concurrent" },
  { metric: "Rotation jobs / day", calculation: "5% of secrets on 30-day cycle", value: "~17K rotations/day" },
];

const ftRows = [
  {
    concern: "KMS or HSM unavailable during read",
    solution:
      "Cache unwrapped DEKs in regional Redis instances as app-encrypted values with a short TTL and encryption at rest. Reads can use a locally decrypted cached DEK for hot secrets, while failing closed on cache misses during KMS outages. Multi-AZ HSM clusters ensure automated hardware failover.",
  },
  {
    concern: "Rotation breaks running workloads",
    solution:
      "Versioned secrets maintain the new version as CURRENT while keeping the previous version DEPRECATED with a 24 to 72 hour grace window. Clients use version-aware SDKs or polling. Dynamic secrets leave existing leases valid until TTL expiration rather than executing in-place password swaps.",
  },
  {
    concern: "Cross-region read after write inconsistency",
    solution:
      "Metadata replicates via PostgreSQL logical replication, while blob storage leverages cross-region object replication. Read-your-writes requests route to the regional primary or wait for a replication watermark before serving from a replica. General replica reads tolerate the documented five-second staleness bound.",
  },
  {
    concern: "Tenant cross-access attempt",
    solution:
      "The tenant identifier is validated at the API layer and enforced via row-level security in PostgreSQL. Dedicated customer master keys isolate cryptographic envelopes per tenant, and policy engines reject cross-tenant principals with automated integration tests verifying isolation on each deploy.",
  },
  {
    concern: "Insider exfiltration via bulk read",
    solution:
      "Per-principal rate limits restrict volume to 100 reads per minute by default, with additional tenant and cluster budgets protecting KMS and the audit pipeline. Real-time anomaly detection flags abnormal retrieval patterns on the audit stream, while emergency break-glass procedures mandate two-person approval and one-hour maximum token lifetimes.",
  },
  {
    concern: "Customer master key compromise",
    solution:
      "HSM root keys are physically non-exportable. Compromised key versions are immediately disabled, triggering a background job to re-wrap all data encryption keys under a newly generated key version alongside automated secret rotation runbooks.",
  },
  {
    concern: "Audit log tampering",
    solution:
      "Audit records stream to Kafka and persist in ClickHouse using Write-Once-Read-Many (WORM) storage tiers with cryptographic hash chaining per partition. A segregated security account governs the audit pipeline with separate credentials.",
  },
];

const kafkaEventDesign = `secret-access-events:
  partitions: 128
  partition_key: tenant_id # per-tenant ordering during compliance export
  retention: 7 days hot replay buffer, while compliance retention lives in immutable WORM storage for 7 years
  events:
    - secret.read
    - secret.write
    - secret.rotate
    - dynamic_lease.issued
    - dynamic_lease.revoked
    - break_glass.access
    - kms.decrypt
    - policy.denied
  payload: { event_id, tenant_id, secret_id, version, principal_id, principal_ip, trace_id, outcome, timestamp }
  consumer_groups:
    audit-indexer: ClickHouse immutable store, compliance dashboards
    siem-forwarder: Splunk/Datadog security analytics
    anomaly-detector: bulk read, geo anomaly, break-glass usage
    billing-metering: API call counts per tenant (optional)
  sync_path: GET /secrets/{id} -> authZ -> load ciphertext metadata -> unwrap DEK if not cached -> decrypt -> durable audit staging -> async Kafka publish
  async_path: [rotation scheduler, cross-region replication, re-wrap jobs]
  dlq: secret-access-events-dlq, alert on any message because audit loss is P0`;

const dynamicSecretFlow = `POST /v1/dynamic/database/creds (lease request)

1. AuthZ: principal must have dynamic-creds:issue on database role
2. Dynamic engine connects to target DB with stored admin creds (from static secret)
3. CREATE USER svc_abc123 WITH PASSWORD 'random' VALID UNTIL now() + interval '1 hour'
4. GRANT readwrite TO svc_abc123
5. Store lease record: { lease_id, username, expires_at, secret_id_ref }
6. Return { username, password, lease_id, lease_duration: 3600 }
7. Audit: dynamic_lease.issued

Renew: POST /v1/dynamic/leases/{lease_id}/renew: extends VALID UNTIL (max 24h total)
Revoke: DELETE /v1/dynamic/leases/{lease_id}: atomically transition the lease to revoke_pending, then DROP USER and mark revoked, where retries are idempotent

Revoker daemon (every 30s):
  SELECT leases WHERE expires_at < NOW() AND status = 'active'
  → claim active lease with compare-and-set → DROP USER → mark revoked only after successful revocation → audit dynamic_lease.revoked`;

export const content: ProblemContent = {
  slug: "116-secrets-manager-kms",
  quickCard: {
    kind: "hld",
    archetype: "A read-heavy secret store where envelope encryption keeps the HSM to key wrapping, rotation uses grace-period versions, and audit events must never be lost.",
    decisions: [
      { choice: "Envelope encryption with a per-version AES-256-GCM key", why: "The HSM only unwraps DEKs, and CMK rotation re-wraps them without touching any secret payload." },
      { choice: "Regional Redis cache of unwrapped DEKs with a 60-second TTL", why: "An HSM decrypt takes 5 to 15ms, so cached DEKs absorb most reads. Values are app-encrypted and keys are scoped by tenant." },
      { choice: "Rotation as a smoke-tested compare-and-set promotion", why: "A PENDING version is verified first, then CURRENT swaps atomically while the old one stays DEPRECATED for a grace window." },
      { choice: "Dynamic database credentials with one lease per workload", why: "A leak is limited to one lease with a 1h TTL, and a revoker daemon drops the database user after expiry." },
      { choice: "Stage the audit event durably, then publish to Kafka", why: "Kafka stays off the read path, yet the request fails if staging fails because audit loss is a P0 incident." },
    ],
    numbers: [
      { label: "peak secret reads per second", value: "50K" },
      { label: "secret versions stored", value: "10M" },
      { label: "read path availability target", value: "99.99%" },
      { label: "HSM decrypt latency", value: "5 to 15ms" },
    ],
    failures: [
      { what: "KMS or HSM degraded during reads", fix: "Serve only unexpired cached DEKs and fail closed on misses while the secondary HSM AZ takes over." },
      { what: "Rotation cutover breaks production DB connections", fix: "Re-enable the DEPRECATED version, extend the grace period, then enforce the skipped smoke-test gate." },
      { what: "Audit pipeline lags 30 minutes behind", fix: "Scale audit indexer consumers, never drop events, and replay from Kafka after recovery." },
    ],
    followUps: [
      "Why not encrypt every secret directly with the CMK, and what happens when the CMK rotates?",
      "A read right after a write in another region returns the old version. How do you give read-your-writes?",
      "How does an on-call engineer get emergency access without bypassing the audit trail?",
    ],
  },
  stars: 4,
  category: "security-trust",
  difficulty: "hard",
  companies: ["HashiCorp", "AWS", "Google", "Azure", "Stripe"],
  apiErrorDomains: ["auth"],
  relatedConcepts: [
    "08-replication-failover-and-leader-election",
    "23-wal-and-data-durability",
    "32-api-contract-and-integration-design",
    "29-observability-and-distributed-tracing",
  ],
  seniorDepth: {
    slug: "116-secrets-manager-kms",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "Central secret store with envelope encryption: DEK encrypts payload, KMS/HSM wraps DEK. GET /secrets/{id} with IAM auth. Immutable audit on every access.",
      arch50:
        "Add versioned rotation with grace period, dynamic DB creds with lease TTL, multi-tenant RBAC, and Kafka audit pipeline with distributed tracing on every call.",
      arch75:
        "Staff: HSM-backed CMK with cross-region replication and failover, zero-downtime rotation hooks, break-glass dual-control, 50K reads/sec with DEK cache and KMS pooling.",
    },
    preamble: {
      prompt:
        "Design a centralized Secrets Manager and KMS (HashiCorp Vault / AWS Secrets Manager style) for 100K services, 10M secret versions, and 50K peak secret reads per second. Support API keys, database passwords, and TLS certificates with envelope encryption, dynamic short-lived credentials, rotation without downtime, and a complete audit trail. Enforce multi-tenant isolation, RBAC, and break-glass emergency access.",
      clarifyingQuestions: [
        {
          question: "Static secrets vs dynamic secrets: which is the hot path?",
          why: "Static secrets (long-lived API keys) dominate read volume at 50K requests per second. Dynamic secrets add lease management, database admin connectivity, and revoker daemons, which are designed as separate subsystems.",
        },
        {
          question: "Do we build the HSM or integrate with cloud KMS?",
          why: "Interview scope focuses on designing envelope encryption workflows and key hierarchies. Root keys reside inside FIPS 140-3 Level 3 or an equivalent certified HSM boundary, and our service orchestrates Encrypt and Decrypt APIs rather than manufacturing physical appliances.",
        },
        {
          question: "How do services authenticate to fetch secrets?",
          why: "Workload identity uses mTLS (SPIFFE), IAM roles (AWS IRSA), or OIDC tokens from an identity provider. Services should never rely on long-lived bootstrap secrets stored in plain configuration files.",
        },
        {
          question: "What does rotation without downtime mean for callers?",
          why: "Secrets are versioned with a grace period where older versions remain readable for 24 to 72 hours while workloads pick up the new version. Dynamic secrets rotate by issuing fresh leases while allowing older leases to expire naturally.",
        },
        {
          question: "Multi-tenant: shared infrastructure or dedicated clusters?",
          why: "A shared control plane with strict tenant isolation and per-tenant customer master keys reflects standard cloud architectures. Regulated enterprise tenants may additionally mandate dedicated HSM partitions as a premium tier.",
        },
      ],
      inScope: [
        "Centralized storage for API keys, DB passwords, TLS certificates",
        "Envelope encryption with KMS master keys (CMK) in HSM",
        "Dynamic secrets: short-lived database credentials with lease TTL",
        "Automated rotation with zero-downtime version grace period",
        "Immutable audit log of every secret access (read, write, deny)",
        "Multi-tenant isolation, RBAC, break-glass emergency access",
        "Cross-region replication for disaster recovery",
      ],
      outOfScope: [
        "Building HSM hardware or FIPS certification process",
        "Full identity provider (integrate via workload IAM and OIDC)",
        "Certificate Authority (CA) issuance (store PEM bundles, do not operate public CA)",
        "Secrets scanning in git repos (separate product area)",
      ],
      assumptions: [
        "100K services, 10M secret versions, 50K peak reads/sec",
        "Envelope encryption: AES-256-GCM for data, provider-supported KMS/HSM wrapping for DEKs",
        "99.99% availability for read path, while writes and rotation can tolerate seconds of delay",
        "Audit retention is 7 years, and audit loss is a P0 incident",
        "Multi-region active-active reads, with writes funneling to the regional primary and replication across regions",
      ],
    },
    probes: [
      {
        question: "Explain envelope encryption and why you never store plaintext DEKs.",
        answer:
          "Generate a random 256-bit DEK per secret version. Encrypt the secret with AES-256-GCM using the DEK. Call KMS.Encrypt(DEK, CMK_id) where the HSM wraps the DEK, persisting only the ciphertext and wrapped DEK. On read, KMS.Decrypt unwraps the DEK into volatile memory to decrypt the blob, returning plaintext and immediately zeroizing memory buffers. This allows CMK rotation to re-wrap DEKs without bulk re-encrypting secret payloads, ensures blob store compromises never expose secrets without KMS authorization, and constrains blast radius via per-version keys.",
        level: "senior",
      },
      {
        question: "How do dynamic secrets differ from static secrets?",
        answer:
          "Static secrets are fixed values such as API tokens or long-lived master passwords that are stored encrypted in the blob repository, rotated periodically, and shared across services. In contrast, dynamic secrets are generated on demand with a finite lease time and do not exist until a client requests them. When a client authenticates and requests database credentials, the dynamic engine connects to the target database using administrative credentials, executes an automated create user command with a randomized password valid for a short TTL such as one hour, and grants specific role permissions. The engine returns the unique username, password, and lease ID without persisting plaintext credentials to disk. Clients can renew active leases up to a maximum threshold, while an automated revoker daemon claims expired leases to issue drop user commands on the target database, guaranteeing that credentials cannot linger or be shared across services.",
        level: "senior",
      },
      {
        question: "Design rotation without downtime for a shared database password.",
        answer:
          "Zero-downtime rotation for a shared static database credential requires a multi-stage version lifecycle so consuming workloads can transition without connection drops. The rotation worker first generates a new secure password and stages it as a pending secret version. It then connects to the database using elevated administrative credentials and updates the database user password. Next, the worker executes a synthetic smoke test query against the database using the new credentials to verify connectivity. Once verified, a transactional compare-and-swap operation atomically promotes the new version to current while marking the previous version as deprecated with a 48-hour grace period. Services polling the secret or receiving rotation webhooks reload the new password dynamically during the grace window, while database connections established under the previous password remain valid. If the smoke test fails before promotion, the pending version is deleted and the existing version remains current without impact, preventing unverified updates from causing outages.",
        level: "senior",
      },
      {
        question: "How do you achieve 50K reads/sec with HSM latency?",
        answer:
          "HSM decryption requires roughly 5 to 15ms, preventing a single node from handling 50K synchronous HSM calls. We mitigate this through five mechanisms: (1) DEK caching in regional Redis instances with short 60-second TTLs and mTLS-bound cache keys, (2) horizontal scale-out across 50 or more read replicas handling roughly 1K RPS each, (3) KMS connection pooling to the HSM cluster, (4) batch decryption on pod startup to pre-warm sidecar caches, and (5) dynamic secrets that bypass the blob store by issuing credentials on demand. Plaintext DEKs are cached only for the short TTL required by the hot read path, with access restricted by mTLS and tenant scoped cache keys.",
        level: "staff",
      },
      {
        question: "How does multi-tenant isolation work at every layer?",
        answer:
          "At the API layer, tenant identifiers from JWT claims or mTLS SPIFFE IDs prefix all resource paths. In PostgreSQL, row-level security enforces tenant boundaries on all queries. In blob storage, object paths partition by tenant, secret, and version. In KMS, distinct customer master keys or key policies restrict cryptographic operations to authorized tenant principals. Audit pipelines partition by tenant identifier for compliance reporting, and integration tests verify that cross-tenant access attempts return HTTP 403 rather than leaking resource existence with 404.",
        level: "senior",
      },
      {
        question: "What is break-glass access and how do you implement it safely?",
        answer:
          "Break-glass access provides emergency credential retrieval when standard RBAC would block incident resolution, such as during primary database outages. The implementation requires two-person approval via webhook, step-up multi-factor authentication, a one-hour maximum token lifetime, mandatory incident ticket IDs, real-time security alerts on every read, and post-incident compliance reviews. Every access event is tagged with break_glass=true for SIEM indexing, and auditing is never bypassed.",
        level: "staff",
      },
      {
        question: "How do you replicate secrets across regions?",
        answer:
          "Metadata replicates asynchronously across regions via PostgreSQL logical replication or multi-region relational engines. Blob stores utilize cross-region object replication with encryption in transit. Provider-supported multi-region KMS keys, or an equivalent regional key hierarchy, allow local cryptographic operations in each geography. Secret writes route to the regional primary. Read-your-writes requests stay on the primary or wait for a replication watermark, while general replica reads remain within a five-second staleness bound. Leader election ensures only one region executes rotation jobs per secret, and regional failover promotes the secondary, validates the replication watermark against the RPO, replays write-ahead logs where applicable, and verifies HSM quorum.",
        level: "staff",
      },
      {
        question: "What is the first thing that breaks at 10x traffic?",
        answer:
          "KMS HSM decryption throughput is the primary bottleneck because 500K reads per second cannot invoke hardware modules synchronously. Remediation requires aggressive DEK caching, scaling read replicas, and shifting workloads to dynamic secrets to avoid static blob lookups. The secondary bottleneck is the audit pipeline, where 500K events per second requires expanding Kafka partitions and scaling ClickHouse ingestion buffers under strict backpressure guarantees to prevent event loss.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Static secrets and envelope encryption",
        description:
          "Single-region deployment with PostgreSQL metadata, S3 blob storage, cloud HSM KMS, REST APIs for secret versions, OIDC workload authentication, and an append-only audit log.",
        components: ["Secrets API", "PostgreSQL", "S3 blob store", "Cloud KMS", "Audit table"],
        trigger: "Need dynamic creds, automated rotation, multi-tenant SaaS",
      },
      {
        phase: "Phase 2: Dynamic secrets, rotation, and RBAC",
        description:
          "Dynamic secrets engine for database engines, automated rotation scheduler with verification hooks and grace-period versioning, path-based RBAC policy engine, and Kafka audit pipeline with distributed tracing across all events.",
        components: [
          "Dynamic secrets engine",
          "Rotation scheduler",
          "Policy engine",
          "Kafka audit bus",
          "Lease revoker daemon",
        ],
        trigger: "50K reads/sec, multi-region DR, enterprise compliance",
      },
      {
        phase: "Phase 3: Global secrets platform",
        description:
          "Multi-region active-active reads with multi-region keys, Redis DEK cache tier, dual-control break-glass workflows, per-tenant customer master keys with automated rotation, cross-region replication with leader-elected rotation, and compliance export APIs.",
        components: [
          "Multi-region KMS (MRK)",
          "DEK cache (Redis)",
          "Break-glass workflow",
          "Cross-region replicator",
          "Compliance export API",
        ],
        trigger: "Regulatory requirement for dedicated HSM partitions per enterprise tenant",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Secret read p99 latency",
          target: "< 50ms (cached DEK) / < 200ms (cold KMS)",
          rationale: "50K reads/sec on service startup and steady-state config refresh",
        },
        {
          metric: "Availability (read path)",
          target: "99.99%",
          rationale: "Secrets unavailable = cascading service failures across 100K workloads",
        },
        {
          metric: "Audit completeness",
          target: "100% of access events persisted within 5s",
          rationale: "Missing audit is a compliance failure and can become a SOC 2 auditor finding",
        },
        {
          metric: "Rotation success rate",
          target: "> 99.9% within scheduled window",
          rationale: "Failed rotation leaves stale creds or breaks DB auth if cutover is abrupt",
        },
        {
          metric: "Cross-region replication lag",
          target: "< 5s p99",
          rationale: "DR failover must serve recent secret versions",
        },
      ],
      incidents: [
        {
          scenario: "KMS HSM cluster degraded with elevated decryption latency",
          detection: "KMS p99 > 500ms, HSM health check failures, and read error rate spike",
          mitigation:
            "Serve only from unexpired DEK cache entries. Fail over to the secondary HSM AZ, disable non-critical rotations, and page the crypto team",
        },
        {
          scenario: "Audit pipeline lag with events falling 30 minutes behind",
          detection: "Kafka consumer lag alert along with ClickHouse insert rate drop",
          mitigation:
            "Scale audit indexer consumers, never drop events, backpressure read API only as last resort, and replay from Kafka after recovery",
        },
        {
          scenario: "Rotation cutover broke production DB connections",
          detection: "Application auth errors spike, and rotation job marked SUCCESS but smoke test was skipped",
          mitigation:
            "Rollback by re-enabling the DEPRECATED version and extending the grace period. Fix the rotation hook, then run a post-mortem on the smoke-test gate",
        },
        {
          scenario: "Break-glass credentials used without ticket",
          detection: "SIEM alert: break_glass.access without approved incident_id",
          mitigation:
            "Revoke the break-glass token immediately. Rotate affected secrets, investigate the incident, and tighten the approval webhook",
        },
      ],
      costDrivers: [
        "KMS/HSM operations (50K decrypt/sec peak, largest cost at scale)",
        "Audit storage (7-year retention, ~400 GB/day compressed)",
        "S3 blob storage and cross-region replication egress",
        "PostgreSQL storage for 10M version metadata rows",
        "Redis DEK cache memory (hot secret working set)",
      ],
      multiRegion:
        "Active-active reads in 3 regions. Metadata and blobs are replicated asynchronously. Multi-region keys (MRK) for customer master keys enable local decryption in each region. The rotation scheduler runs with leader election per secret so only the primary region mutates. Upon failover, promote a secondary region, verify replication lag is within RPO, and resume rotations from the WAL checkpoint.",
    },
  },
  title: "Design a Secrets Manager & KMS (Vault / AWS Secrets Manager style)",
  order: 116,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Start by clarifying whether static secrets, dynamic short-lived credentials, or both dominate the hot path. Establish envelope encryption workflows, rotation grace periods, and break-glass policies before discussing KMS hardware.
          </p>
          <ul>
            <li>
              <strong>Static secret storage</strong>: Store API keys, database passwords, TLS certificate bundles, and arbitrary key-value payloads with versioning.
            </li>
            <li>
              <strong>Envelope encryption</strong>: Encrypt all secrets at rest with per-version data encryption keys wrapped by customer master keys inside hardware security modules.
            </li>
            <li>
              <strong>Secret retrieval</strong>: Authenticated workloads retrieve secret values by identifier, path, or alias, with optional explicit version pinning or current version pointers.
            </li>
            <li>
              <strong>Dynamic secrets</strong>: Provision ephemeral database credentials with configurable lease time-to-live and automated background revocation.
            </li>
            <li>
              <strong>Automated rotation</strong>: Execute scheduled rotation with upstream verification hooks and zero-downtime version grace periods.
            </li>
            <li>
              <strong>Audit logging</strong>: Maintain an immutable audit record of every read, write, denial, rotation, and break-glass access with principal, IP, and distributed trace metadata.
            </li>
            <li>
              <strong>Multi-tenant isolation</strong>: Enforce strict tenant boundaries at API routing, metadata storage, blob storage, and KMS key policy tiers.
            </li>
            <li>
              <strong>Role-based access control</strong>: Evaluate path-based policies with explicit deny semantics and condition validation.
            </li>
            <li>
              <strong>Break-glass access</strong>: Support time-bound emergency access requiring dual human approval and elevated security alerts.
            </li>
            <li>
              <strong>Cross-region replication</strong>: Keep secrets readable in secondary disaster recovery regions within strict recovery point objectives.
            </li>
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
          <p>
            Interviewers will stress-test read-path availability at 99.99%, as a secrets outage halts the entire fleet. They will also inquire how to maintain 50K reads per second when HSM decryption requires roughly 5 to 15ms (where DEK caching and horizontal read replicas provide the answer).
          </p>
          <ul>
            <li>
              <strong>Security</strong>: Plaintext secrets exist only transiently in authorized service memory during decryption and response handling. They are never persisted to disk, durable storage, or logs, are zeroized as soon as practical, and all internal traffic enforces mutual TLS.
            </li>
            <li>
              <strong>Scale</strong>: 100K services, 10M secret versions, and 50K peak reads per second.
            </li>
            <li>
              <strong>Availability</strong>: 99.99% availability on the read path because secrets outages trigger cascading service outages.
            </li>
            <li>
              <strong>Latency</strong>: p99 latency under 50ms for cached reads and under 200ms on cold paths requiring KMS decryption.
            </li>
            <li>
              <strong>Durability</strong>: Zero secret loss, backed by <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">Write-Ahead Logging (WAL)</Link>, blob versioning, and replicated storage.
            </li>
            <li>
              <strong>Compliance</strong>: Adhere to SOC 2, PCI DSS cardholder environment requirements, and 7-year audit retention mandates.
            </li>
            <li>
              <strong>Observability</strong>: <Link prefetch={false} href="/system-design/core-concepts/29-observability-and-distributed-tracing" className="content-internal-link">Distributed Tracing</Link> on every API call, tracking KMS latency, cache hit rates, and rotation success metrics.
            </li>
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
            HSM decrypt throughput forms the primary read-path bottleneck, making DEK cache hit rate optimization essential before scaling API replicas. An audit event volume of roughly 55K events per second drives Kafka partition sizing and ClickHouse retention tiering.
          </p>
          <CapacityTable rows={capacityRows} />
          <p>
            The read path scales horizontally: 50 API replicas handle roughly 1K RPS each when backed by a Redis DEK cache. The KMS HSM cluster is sized for approximately 10K synchronous decrypts per second, with the remaining 40K RPS served from cache (achieving roughly 80% steady-state hit rate). The audit pipeline leverages 128 Kafka partitions to ingest 55K events per second into ClickHouse MergeTree tables with 7-year retention tiering to cold storage.
          </p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            Walk through envelope encryption first because it establishes the foundational security model for the entire system. Secrets Manager acts as a control plane for credential lifecycles, integrating with an <Link prefetch={false} href="/system-design/problems/76-auth-system-oauth-sso" className="content-internal-link">Auth System (OAuth & SSO)</Link> for workload identity while ensuring plaintext credentials never persist to durable storage outside the authorized service memory required to serve a request.
          </p>
          <p>
            A random data encryption key encrypts each secret version with AES-GCM, and the KMS wraps this key using a customer master key inside a hardware security module. On reads, the system unwraps the key, decrypts the blob, returns the plaintext payload, and immediately zeroizes memory. Customer master key rotation re-wraps data encryption keys without touching secret payloads at scale.
          </p>
          <p>
            The architecture spans three primary pipelines: static secret versioned blobs in object storage, a dynamic secrets engine managing lease-based database credentials, and an immutable audit bus streaming all read, write, and denial events asynchronously to Kafka.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">
              Draw the envelope encryption diagram before detailing API endpoints: data encryption keys protect payloads, customer master keys in the HSM wrap data encryption keys, and plaintext keys never hit disk. When asked about rotation, walk through versioned secrets with a 24 to 72 hour grace period rather than in-place password swaps.
            </p>
          </div>
          <section>
            <h3>Envelope Encryption Flow</h3>
            <AsciiDiagram diagram={envelopeEncryptionAscii} />
          </section>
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
            <h3>1. Key Hierarchy (KMS)</h3>
            <p>
              Key hierarchies, envelope boundaries, and rotation grace periods form the operational focus of enterprise secrets architectures.
            </p>
            <p>
              The cryptographic architecture organizes into three distinct tiers: root keys never export from hardware boundaries, customer master keys wrap data encryption keys, and data encryption keys protect secret payloads.
            </p>
            <ul>
              <li>
                <strong>Root KMS Key (RKK)</strong>: Generated inside hardware security modules and physically non-exportable, signing and wrapping regional customer master keys within FIPS 140-3 Level 3 or an equivalent certified HSM boundary boundaries.
              </li>
              <li>
                <strong>Customer Master Key (CMK)</strong>: Provisioned per tenant or per environment, used exclusively to wrap and unwrap data encryption keys rather than encrypting secret payloads directly.
              </li>
              <li>
                <strong>Data Encryption Key (DEK)</strong>: A random 256-bit AES key generated per secret version, encrypting payloads via AES-256-GCM and stored only in wrapped ciphertext form.
              </li>
              <li>
                <strong>CMK rotation</strong>: Annual automated rotation provisions a new key version, while a background re-wrap job unwraps data encryption keys using the previous version and re-wraps them under the new version without exposing secret plaintexts.
              </li>
            </ul>
          </section>

          <section>
            <h3>2. Secret Lifecycle API</h3>
            <p>
              Every lifecycle operation is authenticated and authorized against path policies. Mutations are durably committed before returning, while asynchronous audit publication and indexing do not extend the request path unnecessarily.
            </p>
            <ul>
              <li>
                <strong>Create and update</strong>: Accepts secret payloads over TLS, executes envelope encryption, persists the ciphertext blob and metadata row, designates the version as CURRENT, and emits an audit event.
              </li>
              <li>
                <strong>Read</strong>: Validates workload authorization, loads version metadata, requests KMS to unwrap the data encryption key, decrypts the blob in memory, emits an audit event, and returns the plaintext payload while zeroizing volatile memory.
              </li>
              <li>
                <strong>List</strong>: Returns metadata collections filtered by tenant namespace, omitting secret values to prevent bulk exfiltration.
              </li>
              <li>
                <strong>Delete</strong>: Enforces a soft-delete retention window of 30 days. After the retention and backup lifecycle requirements are satisfied, deleting the wrapped data encryption key provides cryptographic erasure while leaving the underlying ciphertext irrecoverable.
              </li>
              <li>
                <strong>Idempotency and audit durability</strong>: Create and update honor an <code>Idempotency-Key</code>. Read and deny events are appended to a local durable WAL or spool before the response completes, then published to Kafka asynchronously with retry and replay. If durable audit staging is unavailable, the request fails rather than silently losing the event.
              </li>
            </ul>
          </section>

          <section>
            <h3>3. Dynamic Secrets Engine ⭐</h3>
            <p>
              Dynamic secrets eliminate static passwords by provisioning ephemeral database roles on demand with automatic lease expiration.
            </p>
            <CodeBlock language="http" code={dynamicSecretFlow} />
            <p>
              By provisioning unique database users per workload instance, the blast radius of a credential leak is confined to a single short-lived lease. The trade-off requires direct network connectivity from the secrets cluster to target database engines and bootstrapping admin credentials stored securely within the envelope store.
            </p>
          </section>

          <section>
            <h3>4. Rotation Scheduler</h3>
            <p>
              Zero-downtime rotation requires versioned credentials with overlapping grace windows so existing workload instances continue functioning while new instances adopt fresh credentials.
            </p>
            <ContentTable
              headers={["Stage", "Static Secret Rotation"]}
              rows={[
                { stage: "T0", staticSecretRotation: "Secret v3 is CURRENT with password old_pw" },
                { stage: "T1", staticSecretRotation: "The rotation job generates new_pw and creates v4 as PENDING" },
                { stage: "T2", staticSecretRotation: "The rotation hook updates upstream, for example ALTER USER in PostgreSQL with admin credentials" },
                { stage: "T3", staticSecretRotation: "Smoke test: the dynamic engine verifies new_pw works with SELECT 1" },
                { stage: "T4", staticSecretRotation: "Transactionally compare-and-set v3 CURRENT to v4 CURRENT and v3 to DEPRECATED, with grace_until = T4 + 48h" },
                { stage: "T5", staticSecretRotation: "Workloads still on v3 succeed until grace ends. The SDK polls version every 5 min, and repeated retries are idempotent" },
                { stage: "T6", staticSecretRotation: "After grace, v3 becomes DISABLED and reads return 410. Audit confirms zero v3 reads before destructive cleanup" },
              ]}
            />
            <p>If the smoke test fails at T3, delete v4, alert the operator, and leave v3 CURRENT. Every state transition is guarded by the secret version and expected current-version value so retries cannot promote a stale version.</p>
            <p><strong>Dynamic secret rotation, Vault-style:</strong></p>
            <ul>
              <li>Each lease is independent. There is no shared password across services.</li>
              <li>Lease TTL is 1h. Renewal is allowed up to max_ttl 24h.</li>
              <li>On expiry, the background revoker claims the lease with compare-and-set, executes DROP USER in the database, then marks it revoked. Failed database revocation remains retryable.</li>
            </ul>
            <ul>
              <li>
                <strong>Rotation policies</strong>: Specify rotation intervals, grace period durations, and webhook target URLs for custom upstream systems.
              </li>
              <li>
                <strong>Coordination and idempotency</strong>: Leverages <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Leader Election</Link> to coordinate one scheduler per secret, while transactional compare-and-set state transitions make retries safe if a worker crashes after an upstream mutation.
              </li>
              <li>
                <strong>Verification smoke testing</strong>: Prohibits promoting a new version to CURRENT until an end-to-end verification query succeeds against the target database.
              </li>
            </ul>
          </section>

          <section>
            <h3>5. Policy Engine & RBAC</h3>
            <p>
              Path-based access policies enforce explicit deny precedence and tenant boundary verification before evaluating allow rules.
            </p>
            <CodeBlock
              language="yaml"
              code={`Policy example (path-based, Vault ACL style):

  path "secret/data/prod/db/*" {
    capabilities = ["read"]
    allowed_principals = ["role:payment-service", "role:order-service"]
  }

  path "secret/data/prod/db/admin" {
    capabilities = ["read"]
    allowed_principals = ["role:break-glass"]
    require_mfa = true
    max_ttl = 3600
  }

Evaluation order:
  1. Deny rules (explicit deny wins)
  2. Tenant boundary check (principal.tenant_id == resource.tenant_id)
  3. Allow rules by longest path match
  4. Default deny

Cache: policy decisions in Redis (TTL 60s), including a policy version in cache keys and invalidating through pub/sub. A durable policy version check prevents stale allows after a subscriber reconnects`}
            />
          </section>

          <section>
            <h3>6. Audit Pipeline</h3>
            <p>
              Audit durability is non-negotiable. All access attempts, including rejected requests, are durably staged before the request is considered complete and then published asynchronously to Kafka so the Kafka path does not block the read path.
            </p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
            <p>
              Audit records correlate with <Link prefetch={false} href="/system-design/core-concepts/29-observability-and-distributed-tracing" className="content-internal-link">Distributed Tracing</Link> via a trace identifier on every event. The compliance export API allows authorized auditors to extract cryptographically signed logs partitioned by tenant.
            </p>
          </section>

          <section>
            <h3>7. Cross-Region Replication and Failover</h3>
            <p>
              Multi-region deployments operate with active-active read capacity across regions, while mutation leadership relies on <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Leader Election</Link> to ensure single-region write coordination per secret.
            </p>
            <ul>
              <li>
                <strong>Metadata replication</strong>: Synchronizes PostgreSQL state or CockroachDB tables across regions asynchronously for the normal path, while critical writes can wait for a configured replication quorum when the RPO requires it.
              </li>
              <li>
                <strong>Blob replication</strong>: Leverages cross-region object storage replication with eventual consistency bounded by a five-second replication lag SLO.
              </li>
              <li>
                <strong>Multi-region keys</strong>: Uses provider-supported multi-region KMS keys or an equivalent regional key hierarchy so each region can perform local cryptographic operations without shipping secret plaintext across regions.
              </li>
              <li>
                <strong>Failover coordination</strong>: Follower regions serve local read traffic during normal operation and promote to primary coordinators upon leader loss.
              </li>
            </ul>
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
          <p>
            Workloads authenticate using OIDC tokens or mutual TLS rather than hardcoded bootstrap passwords. Every response propagates trace headers conforming to <Link prefetch={false} href="/system-design/core-concepts/29-observability-and-distributed-tracing" className="content-internal-link">Distributed Tracing</Link>. API semantics also follow the <Link prefetch={false} href="/system-design/core-concepts/32-api-contract-and-integration-design" className="content-internal-link">API Contract and Integration Design</Link> principles for idempotency, error contracts, and versioning. Dynamic secret responses include lease identifiers for renewal and revocation.
          </p>
          <section>
            <h3>Get Secret Value</h3>
            <CodeBlock
              language="http"
              code={`GET /v1/secrets/prod/db/payment-password?version=current
Authorization: Bearer <workload_oidc_token>
X-Request-Id: req_uuid
X-Trace-Id: trace_abc123

Response: 200 OK
{
  "secret_id": "sec_payment_db",
  "version": 7,
  "value": "s3cr3t_p@ssw0rd",
  "created_at": "2026-06-15T10:00:00Z",
  "rotation_next": "2026-07-15T10:00:00Z",
  "lease_id": null
}

Dynamic secret response includes lease:
{
  "username": "svc_k8s_pod_abc",
  "password": "xK9#mQ2...",
  "lease_id": "lease_uuid",
  "lease_duration": 3600,
  "renewable": true
}`}
            />
          </section>
          <section>
            <h3>Create / Update Secret</h3>
            <CodeBlock
              language="http"
              code={`PUT /v1/secrets/prod/api/stripe-key
Authorization: Bearer <admin_token>
Idempotency-Key: idem-uuid-12345
Content-Type: application/json

{
  "value": "sk_live_...",
  "description": "Stripe production API key",
  "rotation_policy": {
    "automatic": true,
    "interval_days": 90,
    "grace_period_hours": 48
  }
}

Response: 201 Created
{
  "secret_id": "sec_stripe_key",
  "version": 3,
  "arn": "arn:secrets:us-east-1:tenant:secret/prod/api/stripe-key"
}`}
            />
          </section>
          <section>
            <h3>Issue Dynamic Database Credentials</h3>
            <CodeBlock
              language="http"
              code={`POST /v1/dynamic/database/creds
Authorization: Bearer <workload_token>

{
  "role": "readonly",
  "database": "payments",
  "ttl_seconds": 3600
}

Response: 200 OK
{
  "username": "v-dynamic-ro-abc123",
  "password": "generated_password",
  "lease_id": "lease_uuid",
  "lease_duration": 3600
}

POST /v1/dynamic/leases/lease_uuid/renew
Response: 200 { "lease_duration": 3600, "renewable": true }

DELETE /v1/dynamic/leases/lease_uuid
Response: 204 No Content`}
            />
          </section>
          <p>
            Dynamic credential issuance is intentionally non-idempotent because each successful request creates a distinct lease and database principal. Renew and revoke are idempotent, and revocation uses a lease state transition before changing the target database so concurrent renewals cannot extend a lease that has already entered revoke_pending.
          </p>
          <section>
            <h3>Break-Glass Access Request</h3>
            <CodeBlock
              language="http"
              code={`POST /v1/break-glass/request
Authorization: Bearer <operator_token>

{
  "secret_id": "sec_prod_db_root",
  "incident_ticket": "INC-98765",
  "justification": "Production DB failover requires root creds",
  "approver_ids": ["mgr_uuid_1", "mgr_uuid_2"]
}

Response: 202 Accepted (pending dual approval)
{
  "request_id": "bg_req_uuid",
  "status": "pending_approval"
}

After both approvers confirm:
GET /v1/secrets/prod/db/root
Authorization: Bearer <break_glass_token>
Returns secret, records audit tagged break_glass=true, and fires SIEM alert`}
            />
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
            <h3>PostgreSQL: Secrets Metadata</h3>
            <CodeBlock
              language="sql"
              code={`CREATE TABLE secrets (
    secret_id       UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL,
    path            VARCHAR(512) NOT NULL,       -- e.g. prod/db/payment-password
    secret_type     VARCHAR(32) NOT NULL,        -- static, dynamic, certificate
    current_version INT NOT NULL DEFAULT 1,
    rotation_policy JSONB,
    created_at      TIMESTAMPTZ NOT NULL,
    updated_at      TIMESTAMPTZ NOT NULL,
    deleted_at      TIMESTAMPTZ,
    UNIQUE (tenant_id, path)
);

CREATE TABLE secret_versions (
    version_id      UUID PRIMARY KEY,
    secret_id       UUID NOT NULL REFERENCES secrets(secret_id),
    version_num     INT NOT NULL,
    status          VARCHAR(16) NOT NULL,        -- current, deprecated, disabled, pending
    cmk_id          UUID NOT NULL,
    cmk_version     INT NOT NULL,
    blob_ref        VARCHAR(512) NOT NULL,       -- s3://bucket/tenant/secret/v7
    wrapped_dek     BYTEA NOT NULL,
    grace_until     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL,
    UNIQUE (secret_id, version_num)
);

CREATE INDEX idx_secrets_tenant ON secrets(tenant_id, path);
CREATE INDEX idx_versions_current ON secret_versions(secret_id, status)
    WHERE status IN ('current', 'deprecated');`}
            />
          </section>
          <section>
            <h3>PostgreSQL: Dynamic Leases & Policies</h3>
            <CodeBlock
              language="sql"
              code={`CREATE TABLE dynamic_leases (
    lease_id        UUID PRIMARY KEY,
    secret_id       UUID NOT NULL,
    tenant_id       UUID NOT NULL,
    principal_id    VARCHAR(256) NOT NULL,
    target_username VARCHAR(128) NOT NULL,
    issued_at       TIMESTAMPTZ NOT NULL,
    expires_at      TIMESTAMPTZ NOT NULL,
    max_ttl_seconds BIGINT NOT NULL,
    status          VARCHAR(16) NOT NULL         -- active, revoke_pending, revoked, expired
);

CREATE INDEX idx_dynamic_leases_expiry ON dynamic_leases(status, expires_at);

CREATE TABLE policies (
    policy_id       UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL,
    name            VARCHAR(128) NOT NULL,
    path_pattern    VARCHAR(512) NOT NULL,
    capabilities    TEXT[] NOT NULL,             -- read, write, delete, list
    principal_roles TEXT[] NOT NULL,
    conditions      JSONB                        -- require_mfa, max_ttl
);

CREATE TABLE kms_keys (
    cmk_id          UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL,
    alias           VARCHAR(256),
    hsm_key_ref     VARCHAR(512) NOT NULL,
    current_version INT NOT NULL DEFAULT 1,
    rotation_enabled BOOLEAN DEFAULT true,
    created_at      TIMESTAMPTZ NOT NULL
);`}
            />
          </section>
          <section>
            <h3>Redis: DEK Cache</h3>
            <CodeBlock
              language="redis"
              code={`dek:{tenant_id}:{secret_id}:{version}  -> app-encrypted unwrapped DEK bytes, TTL 60s
policy:{tenant_id}:{principal_hash}:{path}     -> allow|deny, TTL 60s
rate:{tenant_id}:{principal_id}:read           -> counter, TTL 60s (100/min default)`}
            />
          </section>
          <section>
            <h3>ClickHouse: Audit Events (immutable)</h3>
            <CodeBlock
              language="sql"
              code={`CREATE TABLE secret_audit_events (
    event_id        UUID,
    tenant_id       UUID,
    secret_id       UUID,
    version         Nullable(Int32),
    event_type      LowCardinality(String),
    principal_id    String,
    principal_ip    String,
    trace_id        String,
    outcome         Enum8('success' = 1, 'denied' = 2, 'error' = 3),
    break_glass     UInt8 DEFAULT 0,
    metadata        String,
    event_time      DateTime64(3)
) ENGINE = MergeTree()
PARTITION BY toYYYYMM(event_time)
ORDER BY (tenant_id, event_time, secret_id)
TTL event_time + INTERVAL 7 YEAR;`}
            />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
            <h3>Fault Tolerance Scenarios</h3>
            <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />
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
            <h3>Relationship to Auth System (OAuth & SSO)</h3>
            <p>
              An <Link prefetch={false} href="/system-design/problems/76-auth-system-oauth-sso" className="content-internal-link">Auth System (OAuth & SSO)</Link> authenticates human operators and issues workload OIDC tokens, whereas a Secrets Manager & KMS stores and delivers credentials to authenticated workloads. Workloads authenticate using IAM roles, SPIFFE mutual TLS, or OIDC tokens issued by the identity provider rather than static stored passwords. The secrets manager trusts token issuers, and the policy engine maps token claims directly to secret path access rules.
            </p>
          </section>
          <section>
            <h3>TLS Certificate Storage</h3>
            <p>
              Store certificates and private keys as a unified payload protected by envelope encryption. The system monitors certificate lifecycles to trigger alerts at 30, 14, and 7 days prior to expiration. Integrations with automated ACME certificate authorities can trigger automated renewal workflows that persist new versions through standard rotation grace periods. Private key plaintexts are never logged in audit metadata.
            </p>
          </section>
          <section>
            <h3>SDK and Sidecar Ingestion Pattern</h3>
            <p>
              Microservices should avoid calling the central secrets API on every incoming request. Sidecar agents fetch credentials at container initialization, subscribe to version updates, and inject secrets directly into memory or local filesystems. This sidecar pattern compresses 50K application requests per second down to approximately 100 API queries per second against the centralized cluster.
            </p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute interview pacing:</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip internal hardware cryptographic accelerator details unless targeting staff-level evaluation.</p>
                <ul className="minute-cut-list">
                  <li>5 minutes: Envelope encryption architecture, illustrating how customer master keys wrap data encryption keys within the hardware security module.</li>
                  <li>6 minutes: Static secret versioning compared against ephemeral dynamic credentials issued with lease timers.</li>
                  <li>5 minutes: Automated rotation workflows covering version state transitions (pending, current, deprecated, disabled) and smoke test gates.</li>
                  <li>5 minutes: Scaling the read path to 50K reads per second using horizontal replicas and Redis DEK caches while mitigating HSM latency.</li>
                  <li>4 minutes: Audit pipeline guarantees, streaming all access attempts to Kafka and immutable ClickHouse storage with <Link prefetch={false} href="/system-design/core-concepts/29-observability-and-distributed-tracing" className="content-internal-link">Distributed Tracing</Link>.</li>
                </ul>
              </li>
              <li>
                Start with the envelope encryption flow: data encryption keys protect payloads, customer master keys in the HSM wrap data encryption keys, and plaintext keys never persist to disk.
              </li>
              <li>
                Distinguish static secrets from dynamic credentials: use static versioning for third-party API tokens and dynamic short-lived leases for database access.
              </li>
              <li>
                Automated rotation: maintain versioned records with overlapping grace periods and enforce validation smoke tests before advancing the CURRENT pointer.
              </li>
              <li>
                Scale to 50K reads per second: deploy horizontal read replicas paired with short-lived Redis DEK caches to prevent hardware security modules from becoming latency bottlenecks.
              </li>
              <li>
                Every access audited: stream all events, including access denials, asynchronously to Kafka while embedding distributed trace context.
              </li>
              <li>
                Multi-tenant isolation: enforce tenant boundaries at the API layer, database row level, blob path, and KMS key policy tiers, returning HTTP 403 on cross-tenant probes.
              </li>
              <li>
                Break-glass access: implement dual human authorization, short time-to-live tokens, and elevated alerting without bypassing audit logs.
              </li>
              <li>
                Common interview pitfall: attempting to encrypt all secrets directly with a single global master key or invalidating older credentials abruptly without a grace window.
              </li>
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
            <h3>Envelope Encryption vs Direct CMK Encryption</h3>
            <p>
              Directly encrypting every secret with a customer master key requires synchronous HSM invocations on every read operation, which is prohibitively slow and expensive at 50K reads per second. Envelope encryption performs local AES-GCM operations with per-version data encryption keys, invoking the HSM only to unwrap keys. Furthermore, customer master key rotation simply re-wraps data encryption keys without decrypting the underlying secret data at scale.
            </p>
          </section>
          <section>
            <h3>Static vs Dynamic Secrets</h3>
            <p>
              Static secrets are simple to store and retrieve but require manual or scheduled credential updates. Dynamic secrets eliminate long-lived passwords by generating short-lived roles on demand, though they require direct connectivity to target database clusters and background revocation daemons. Dynamic credentials shrink the blast radius of a credential leak from an indefinite exposure to a single hour-long window.
            </p>
          </section>
          <section>
            <h3>DEK Cache: Performance vs Security</h3>
            <p>
              Caching decrypted data encryption keys in Redis reduces KMS load by roughly tenfold but expands exposure if the cache layer is compromised. Mitigations include encrypting the cached DEK value before storing it, enforcing short 60-second time-to-live intervals, requiring mutual TLS on Redis connections, scoping cache keys by tenant and secret version, and refusing to cache high-risk master keys. The cache encryption key is loaded into protected service memory and rotated independently of the customer master keys.
            </p>
          </section>
          <section>
            <h3>Rotation Grace Period Duration</h3>
            <p>
              A short grace period (such as one hour) accelerates credential invalidation but increases the risk of breaking workloads that fail to refresh promptly. A longer grace period (such as 48 to 72 hours) provides safer operational transitions at the cost of a wider exposure window. Standard practice uses a 24 to 48 hour window with clients polling every five minutes.
            </p>
          </section>
          <section>
            <h3>Shared vs Dedicated HSM per Tenant</h3>
            <p>
              A shared multi-tenant hardware security module cluster offers cost efficiency and strong logical isolation through cryptographic policies. Dedicated hardware partitions satisfy stringent compliance regimes, such as PCI DSS or FedRAMP High, at significantly higher infrastructure cost and operational complexity.
            </p>
          </section>
          <section>
            <h3>Fail-Open vs Fail-Closed on KMS Outage</h3>
            <p>
              Failing open by serving from cache indefinitely preserves workload availability but risks serving revoked credentials. Failing closed during KMS outages protects security at the risk of causing widespread service outages. A pragmatic hybrid fails closed on write operations and break-glass requests, while serving reads from local caches only within a strictly bounded TTL. Once that TTL expires, the service fails closed until KMS recovers.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
