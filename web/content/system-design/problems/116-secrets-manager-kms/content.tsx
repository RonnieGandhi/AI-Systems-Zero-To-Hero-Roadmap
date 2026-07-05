import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, envelopeEncryptionAscii } from "./ascii";

const capacityRows = [
  { metric: "Registered services / workloads", calculation: "Given", value: "100K" },
  { metric: "Secret versions (total)", calculation: "Given", value: "10M" },
  { metric: "Peak secret reads / sec", calculation: "Given", value: "50K" },
  { metric: "Avg secret payload size", calculation: "API keys ~256 B; TLS bundles ~8 KB; use 2 KB avg", value: "~2 KB" },
  { metric: "Encrypted blob storage", calculation: "10M versions × 2 KB", value: "~20 GB (+ replicas)" },
  { metric: "Metadata rows", calculation: "10M versions + 100K secret names", value: "~10M rows" },
  { metric: "KMS decrypt ops / sec (peak)", calculation: "1 decrypt per read (DEK unwrap)", value: "50K" },
  { metric: "Audit events / sec (peak)", calculation: "1 event per read + writes/rotations", value: "~55K" },
  { metric: "Audit storage / day", calculation: "55K × 86400 × 500 B", value: "~2.4 TB/day (compressed ~400 GB)" },
  { metric: "Dynamic secret leases active", calculation: "10% of services × 2 leases avg", value: "~20K concurrent" },
  { metric: "Rotation jobs / day", calculation: "5% of secrets on 30-day cycle", value: "~17K rotations/day" },
];

const ftRows = [
  {
    concern: "KMS / HSM unavailable during read",
    solution:
      "Cache wrapped DEKs in regional Redis (TTL 5 min, encrypted at rest). Reads degrade to cached unwrap only for hot secrets. Fail closed if cache miss + KMS down. Multi-AZ HSM cluster with automatic failover (#08)",
  },
  {
    concern: "Rotation breaks running workloads",
    solution:
      "Versioned secrets: new version marked CURRENT; old version DEPRECATED with 24–72h grace. Clients use version-aware SDK or polling. Dynamic secrets: old lease valid until TTL; no in-place password swap",
  },
  {
    concern: "Cross-region read after write",
    solution:
      "Metadata replicated via PostgreSQL logical replication (#08). Blob store cross-region replication (S3 CRR). Read-your-writes: route to primary region or wait for replication lag < 1s before ACK on PUT",
  },
  {
    concern: "Tenant A reads tenant B secret",
    solution:
      "tenant_id enforced at API + row-level security in PostgreSQL. CMK per tenant (or per-env). Policy engine denies cross-tenant principal. Integration tests for isolation on every deploy",
  },
  {
    concern: "Insider exfiltration via bulk read",
    solution:
      "Rate limits per principal (100 reads/min default). Anomaly detection on audit stream (impossible volume). Break-glass requires dual approval + 1h max TTL. DLP: alert on unusual export patterns",
  },
  {
    concern: "CMK compromise",
    solution:
      "HSM root keys never exportable. Disable compromised CMK version; re-wrap all DEKs with new version. Force rotation of all secrets under CMK. Incident runbook with customer notification SLA",
  },
  {
    concern: "Audit log tampering",
    solution:
      "Append-only Kafka → ClickHouse with WORM storage tier. Hash chain per partition (#23). Separate security account owns audit pipeline. SIEM export with independent credentials",
  },
];

const kafkaEventDesign = `Topic: secret-access-events
  Partitions: 128 (partition by tenant_id — per-tenant ordering for compliance export)
  Retention: 7 years (SOC 2 / PCI audit)
  Events: secret.read, secret.write, secret.rotate, dynamic_lease.issued, dynamic_lease.revoked,
          break_glass.access, kms.decrypt, policy.denied
  Payload: { event_id, tenant_id, secret_id, version, principal, ip, trace_id (#29), outcome, timestamp }

Consumer groups:
  1. audit-indexer — ClickHouse immutable store, compliance dashboards
  2. siem-forwarder — Splunk/Datadog security analytics
  3. anomaly-detector — bulk read, geo anomaly, break-glass usage
  4. billing-metering — API call counts per tenant (optional)

Sync path: GET /secrets/{id} → authZ → KMS unwrap → decrypt → audit (async publish, never block read)
Async path: rotation scheduler, cross-region replication, re-wrap jobs

DLQ: secret-access-events-dlq (alert on any message — audit loss is P0)`;

const rotationFlow = `Zero-downtime rotation for static secret (e.g., DB password):

  T0: Secret v3 is CURRENT (password: old_pw)
  T1: Rotation job generates new_pw, creates v4 as PENDING
  T2: Rotation hook updates upstream (e.g., ALTER USER in PostgreSQL with admin creds)
  T3: Smoke test: dynamic engine verifies new_pw works (SELECT 1)
  T4: v4 → CURRENT, v3 → DEPRECATED (grace_until = T4 + 48h)
  T5: Workloads still on v3 succeed until grace ends; SDK polls version every 5 min
  T6: After grace: v3 → DISABLED (reads return 410); audit confirms zero v3 reads

Rollback: if smoke test fails at T3, delete v4, alert operator, v3 remains CURRENT

Dynamic secret rotation (Vault-style):
  - Each lease is independent; no shared password across services
  - Lease TTL 1h; renew up to max_ttl 24h
  - On expiry: background revoker DROP USER in DB; no coordination needed`;

const dynamicSecretFlow = `POST /v1/dynamic/database/creds (lease request)

1. AuthZ: principal must have dynamic-creds:issue on database role
2. Dynamic engine connects to target DB with stored admin creds (from static secret)
3. CREATE USER svc_abc123 WITH PASSWORD 'random' VALID UNTIL now() + interval '1 hour'
4. GRANT readwrite TO svc_abc123
5. Store lease record: { lease_id, username, expires_at, secret_id_ref }
6. Return { username, password, lease_id, lease_duration: 3600 }
7. Audit: dynamic_lease.issued

Renew: POST /v1/dynamic/leases/{lease_id}/renew — extends VALID UNTIL (max 24h total)
Revoke: DELETE /v1/dynamic/leases/{lease_id} — DROP USER immediately (on compromise)

Revoker daemon (every 30s):
  SELECT leases WHERE expires_at < NOW() AND status = 'active'
  → DROP USER → mark revoked → audit dynamic_lease.revoked`;

const commonApiErrors = buildApiErrors(["auth"], []);

export const content: ProblemContent = {
  slug: "116-secrets-manager-kms",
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
        "Add versioned rotation with grace period, dynamic DB creds with lease TTL, multi-tenant RBAC, and Kafka audit pipeline (#29 tracing on every call).",
      arch75:
        "Staff: HSM-backed CMK with cross-region replication (#08), zero-downtime rotation hooks, break-glass dual-control, 50K reads/sec with DEK cache and KMS pooling.",
    },
    preamble: {
      prompt:
        "Design a centralized Secrets Manager and KMS (HashiCorp Vault / AWS Secrets Manager style) for 100K services, 10M secret versions, and 50K peak secret reads per second. Support API keys, database passwords, and TLS certificates with envelope encryption, dynamic short-lived credentials, rotation without downtime, and a complete audit trail. Enforce multi-tenant isolation, RBAC, and break-glass emergency access.",
      clarifyingQuestions: [
        {
          question: "Static secrets vs dynamic secrets — which is the hot path?",
          why: "Static secrets (long-lived API keys) dominate read volume (50K/sec). Dynamic secrets add lease management, DB admin connectivity, and revoker daemons — design separately.",
        },
        {
          question: "Do we build the HSM or integrate with cloud KMS?",
          why: "Interview scope: design the envelope encryption flow and key hierarchy. Root keys live in FIPS 140-2 Level 3 HSM; you orchestrate Encrypt/Decrypt APIs, not manufacture hardware.",
        },
        {
          question: "How do services authenticate to fetch secrets?",
          why: "Workload identity via mTLS (SPIFFE), IAM roles (AWS IRSA), or OIDC tokens from #76. Never long-lived bootstrap secrets in config files.",
        },
        {
          question: "What does rotation without downtime mean for callers?",
          why: "Versioned secrets with grace period — old version readable for 24–72h while workloads pick up new version. Dynamic secrets rotate by issuing new leases; old leases expire naturally.",
        },
        {
          question: "Multi-tenant: shared infrastructure or dedicated clusters?",
          why: "Shared control plane with strict tenant_id isolation and per-tenant CMKs is the AWS model. Enterprise may require dedicated HSM partitions — mention as premium tier.",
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
        "Full identity provider (#76) — integrate via workload IAM/OIDC",
        "Certificate Authority (CA) issuance — store PEM bundles, not operate public CA",
        "Secrets scanning in git repos (separate product: GitGuardian, TruffleHog)",
      ],
      assumptions: [
        "100K services, 10M secret versions, 50K peak reads/sec",
        "Envelope encryption: AES-256-GCM for data, RSA/EC wrap for DEK via HSM",
        "99.99% availability for read path; writes/rotation tolerate seconds of delay",
        "Audit retention 7 years; audit loss is a P0 incident",
        "Multi-region active-active reads; writes funnel to regional primary with replication",
      ],
    },
    probes: [
      {
        question: "Explain envelope encryption and why you never store plaintext DEKs.",
        answer:
          "Generate a random 256-bit DEK per secret version. Encrypt the secret with AES-256-GCM using the DEK. Call KMS.Encrypt(DEK, CMK_id) — the HSM wraps the DEK; only ciphertext + wrapped_DEK persist. On read: KMS.Decrypt returns DEK in volatile memory, decrypt blob, return plaintext, zeroize. Benefits: CMK rotation re-wraps DEKs without decrypting secret plaintext at scale. Compromise of blob store does not expose secrets without KMS access. DEK per version limits blast radius.",
        level: "senior",
      },
      {
        question: "How do dynamic secrets differ from static secrets?",
        answer:
          dynamicSecretFlow,
        level: "senior",
      },
      {
        question: "Design rotation without downtime for a shared database password.",
        answer: rotationFlow,
        level: "senior",
      },
      {
        question: "How do you achieve 50K reads/sec with HSM latency?",
        answer:
          "HSM decrypt is ~5–15ms — cannot do 50K synchronous HSM calls from one node. Mitigations: (1) DEK cache in regional Redis — cache wrapped_DEK + decrypted DEK for hot secrets with short TTL (60s) and mTLS-bound cache keys. (2) Horizontal scale: 50+ read replicas, each handling ~1K RPS. (3) KMS connection pooling to HSM cluster. (4) Batch decrypt for bulk startup (sidecar pre-warms cache on pod init). (5) Dynamic secrets bypass blob store — generate creds on demand, lower read amplification. Staff pitfall: caching plaintext DEKs — only cache with encrypted enclave or accept short TTL in locked memory.",
        level: "staff",
      },
      {
        question: "How does multi-tenant isolation work at every layer?",
        answer:
          "API: tenant_id from JWT claim (#76) or mTLS SPIFFE ID → namespace prefix on all paths. PostgreSQL: row-level security WHERE tenant_id = current_tenant(). Blob store: s3://bucket/{tenant_id}/{secret_id}/{version}. KMS: per-tenant CMK or key policy restricting Encrypt/Decrypt to tenant principals. Audit: partition by tenant_id for compliance export. Rate limits per tenant. Integration tests: attempt cross-tenant read must return 403, not 404 (don't leak existence).",
        level: "senior",
      },
      {
        question: "What is break-glass access and how do you implement it safely?",
        answer:
          "Emergency access when normal RBAC blocks recovery (e.g., production DB down, only DBA role can read root creds). Implementation: break_glass role requires (1) two-person approval via ticketing webhook, (2) MFA step-up, (3) time-bound token (1h max), (4) mandatory incident ticket ID, (5) real-time alert to security channel on every read, (6) post-incident access review. Audit events tagged break_glass=true for SIEM rules. Never disable audit for break-glass.",
        level: "staff",
      },
      {
        question: "How do you replicate secrets across regions?",
        answer:
          "Metadata (PostgreSQL): logical replication or CockroachDB multi-region (#08). Blob store: S3 cross-region replication with encryption in transit. KMS: multi-region keys (MRK) — same CMK material replicated; decrypt works in any region. Conflict: secret writes go to regional primary; global secret name resolves to nearest replica with staleness bound < 5s. Leader election (#08) for rotation scheduler — only one region runs rotation job per secret. Failover: promote secondary region, replay WAL (#23), verify HSM quorum.",
        level: "staff",
      },
      {
        question: "What is the first thing that breaks at 10× traffic?",
        answer:
          "KMS/HSM decrypt throughput — 500K reads/sec cannot each call HSM synchronously. Fix: aggressive DEK caching, read replica scale-out, and push dynamic secrets for high-churn workloads so fewer static blob reads. Second bottleneck: audit pipeline — 500K events/sec to ClickHouse needs partition scale and async buffering with backpressure, never drop audit events.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1 — Static secrets + envelope encryption",
        description:
          "Single region. PostgreSQL metadata + S3 blobs. KMS with cloud HSM. REST API: create, get, list versions. IAM auth via #76 OIDC. Append-only audit table.",
        components: ["Secrets API", "PostgreSQL", "S3 blob store", "Cloud KMS", "Audit table"],
        trigger: "Need dynamic creds, automated rotation, multi-tenant SaaS",
      },
      {
        phase: "Phase 2 — Dynamic secrets, rotation, RBAC",
        description:
          "Dynamic secrets engine for PostgreSQL/MySQL. Rotation scheduler with hooks and grace-period versioning. Policy engine (RBAC + path-based ACLs). Kafka audit pipeline (#29 trace_id on all events).",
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
        phase: "Phase 3 — Global secrets platform",
        description:
          "Multi-region active-active reads with MRK. DEK cache tier. Break-glass dual-control. Per-tenant CMK with auto-rotation. HSM-backed root of trust. Cross-region replication with leader-elected rotation (#08). SOC 2 / PCI audit export API.",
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
          rationale: "Missing audit = compliance failure; SOC 2 auditor finding",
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
          scenario: "KMS HSM cluster degraded — decrypt latency 10×",
          detection: "KMS p99 > 500ms; HSM health check failures; read error rate spike",
          mitigation:
            "Serve from DEK cache only; extend cache TTL temporarily; failover to secondary HSM AZ; disable non-critical rotations; page crypto team",
        },
        {
          scenario: "Audit pipeline lag — events 30 min behind",
          detection: "Kafka consumer lag alert; ClickHouse insert rate drop",
          mitigation:
            "Scale audit indexer consumers; never drop events — backpressure read API only as last resort; replay from Kafka after recovery",
        },
        {
          scenario: "Rotation cutover broke production DB connections",
          detection: "Application auth errors spike; rotation job marked SUCCESS but smoke test was skipped",
          mitigation:
            "Rollback: re-enable DEPRECATED version; extend grace period; fix rotation hook; post-mortem on smoke-test gate",
        },
        {
          scenario: "Break-glass credentials used without ticket",
          detection: "SIEM alert: break_glass.access without approved incident_id",
          mitigation:
            "Revoke break-glass token immediately; rotate affected secrets; security investigation; tighten approval webhook",
        },
      ],
      costDrivers: [
        "KMS/HSM operations (50K decrypt/sec peak — largest cost at scale)",
        "Audit storage (7-year retention, ~400 GB/day compressed)",
        "S3 blob storage and cross-region replication egress",
        "PostgreSQL storage for 10M version metadata rows",
        "Redis DEK cache memory (hot secret working set)",
      ],
      multiRegion:
        "Active-active reads in 3 regions. Metadata + blobs replicated async (#08). MRK for CMK — decrypt local in each region. Rotation scheduler: leader-elected per secret (#08) — only primary region mutates. Failover: promote region, verify replication lag < RPO, resume rotations from WAL checkpoint (#23).",
    },
  } as any,
  title: "Design a Secrets Manager & KMS (Vault / AWS Secrets Manager style)",
  order: 116,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether static secrets, dynamic short-lived credentials, or both dominate the hot path. Clarify envelope encryption, rotation grace periods, and break-glass policy before discussing KMS hardware.</p>
          <ul>
          <li>
            <strong>Static secret storage</strong>: Store API keys, database passwords, TLS certificate bundles,
            and arbitrary key-value payloads with versioning
          </li>
          <li>
            <strong>Envelope encryption</strong>: All secrets encrypted at rest with per-version DEKs wrapped by
            KMS master keys (CMK) in HSM
          </li>
          <li>
            <strong>Secret retrieval</strong>: Authenticated workloads fetch secret values by ID, name, or alias;
            optional version pin or <code>AWSCURRENT</code> pointer
          </li>
          <li>
            <strong>Dynamic secrets</strong>: Issue short-lived database credentials (username/password) with
            configurable lease TTL and automatic revocation
          </li>
          <li>
            <strong>Automated rotation</strong>: Scheduled rotation with upstream hook (e.g., ALTER USER) and
            zero-downtime version grace period
          </li>
          <li>
            <strong>Audit logging</strong>: Immutable record of every read, write, deny, rotation, and
            break-glass access with principal, IP, and trace ID
          </li>
          <li>
            <strong>Multi-tenant isolation</strong>: Hard tenant boundaries at API, metadata, blob, and KMS
            policy layers
          </li>
          <li>
            <strong>RBAC</strong>: Path-based policies (e.g., <code>secret/data/prod/db/*</code> → read for
            role:app-backend)
          </li>
          <li>
            <strong>Break-glass access</strong>: Time-limited emergency access with dual approval and enhanced
            alerting
          </li>
          <li>
            <strong>Cross-region replication</strong>: Secrets readable in DR region within RPO bounds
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
          <p>Your interviewer will stress-test read-path availability at 99.99% — a secrets outage halts the entire fleet. They will also ask how you hit 50K reads/sec when HSM decrypt is ~5–15ms (DEK cache and horizontal read replicas are the answer).</p>
          <ul>
          <li>
            <strong>Security</strong>: Plaintext secrets never at rest outside HSM boundary; zeroize buffers after
            read; mTLS for all service-to-service calls
          </li>
          <li>
            <strong>Scale</strong>: 100K services, 10M secret versions, 50K peak reads/sec
          </li>
          <li>
            <strong>Availability</strong>: 99.99% on read path — secrets outage halts the entire fleet
          </li>
          <li>
            <strong>Latency</strong>: p99 &lt; 50ms for cached reads; &lt; 200ms cold path with KMS decrypt
          </li>
          <li>
            <strong>Durability</strong>: No secret loss — WAL-backed metadata (#23), blob versioning, replicated
            storage
          </li>
          <li>
            <strong>Compliance</strong>: SOC 2, PCI DSS (secrets for cardholder envs), 7-year audit retention
          </li>
          <li>
            <strong>Observability</strong>: Distributed tracing on every API call (#29); metrics on KMS latency,
            cache hit rate, rotation success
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
          <p>HSM decrypt throughput is the read-path bottleneck — size DEK cache hit rate before API replica count. Audit event volume (~55K/sec) drives Kafka partition count and ClickHouse retention tiering.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            Read path scales horizontally: 50 API replicas × ~1K RPS each with DEK cache. KMS HSM cluster sized
            for ~10K synchronous decrypts/sec; remaining 40K served from Redis DEK cache (hit rate ~80% on steady
            state). Audit pipeline: 128 Kafka partitions, 55K events/sec, ClickHouse merge tree with 7-year TTL
            tiering to cold storage.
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
            Walk envelope encryption first — it is the mental model for the whole system. Secrets Manager is a <strong>control plane</strong> for credential lifecycle; it integrates with #76 for workload identity but never stores plaintext outside the HSM boundary.
          </p>
          <p>
            A random DEK encrypts each secret version with AES-GCM; the KMS wraps the DEK with a customer master key (CMK) inside an HSM. On read: unwrap DEK, decrypt blob, return plaintext, zeroize. CMK rotation re-wraps DEKs without touching secret plaintext at scale.
          </p>
          <p>
            I draw three paths: static secret CRUD (versioned blobs in object storage), dynamic secrets engine (lease-based DB creds), and the audit pipeline (every read, write, and deny — async to Kafka, never skipped).
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Draw the envelope diagram before any API: &quot;DEK encrypts data, CMK in HSM wraps DEK — plaintext DEKs never persist.&quot; If they ask rotation, walk versioned secrets with a 24–72h grace period, not in-place password swap.</p>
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
          <p>Next we walk through each box. Key hierarchy and rotation grace periods are where staff interviews spend the most time — have concrete numbers ready.</p>
          <section>
            <p>Root keys never export; CMKs wrap DEKs; DEKs encrypt payloads — three layers, each with a distinct rotation story.</p>
            <h3>1. Key Hierarchy (KMS)</h3>
            <ul>
              <li>
                <strong>Root KMS Key (RKK)</strong>: HSM-generated, never exportable. Signs/wraps regional CMKs.
                Stored in FIPS 140-2 Level 3 HSM.
              </li>
              <li>
                <strong>Customer Master Key (CMK)</strong>: Per-tenant or per-environment. Used only to wrap/unwrap
                DEKs — never encrypts secret plaintext directly at scale.
              </li>
              <li>
                <strong>Data Encryption Key (DEK)</strong>: Random 256-bit AES key per secret version. Encrypted
                with AES-256-GCM for the payload; DEK wrapped by CMK.
              </li>
              <li>
                <strong>CMK rotation</strong>: Annual automatic rotation creates new CMK version. Re-wrap job
                decrypts DEK with old version, wraps with new — secret plaintext never exposed.
              </li>
            </ul>
          </section>

          <section>
            <p>Every read and write is authorized, audited, and traced — denied reads log too.</p>
            <h3>2. Secret Lifecycle API</h3>
            <ul>
              <li>
                <strong>Create/Update</strong>: Accept plaintext over TLS → envelope encrypt → store blob + metadata
                row → mark version CURRENT → audit <code>secret.write</code>
              </li>
              <li>
                <strong>Read</strong>: AuthZ → load metadata → KMS unwrap DEK → decrypt blob → audit{" "}
                <code>secret.read</code> → return (optionally auto-refresh dynamic lease)
              </li>
              <li>
                <strong>List</strong>: Metadata only — never returns secret values. Paginated by tenant namespace.
              </li>
              <li>
                <strong>Delete</strong>: Soft-delete with 30-day recovery window; cryptographic erase by deleting
                wrapped DEK (blob orphaned, unrecoverable).
              </li>
            </ul>
          </section>

          <section>
            <p>Dynamic secrets eliminate long-lived passwords — each lease is independent and auto-expires.</p>
            <h3>3. Dynamic Secrets Engine ⭐</h3>
            <CodeBlock language="text" code={dynamicSecretFlow} />
            <p>
              Dynamic secrets eliminate long-lived passwords in config. Each workload gets unique credentials with
              TTL — compromise of one lease does not expose others. Trade-off: requires live connectivity to target
              DB and admin credentials stored as static secrets (bootstrap problem solved via HSM-sealed admin
              cred).
            </p>
          </section>

          <section>
            <p>Zero-downtime rotation means versioned secrets with grace — old version stays readable while workloads pick up the new one.</p>
            <h3>4. Rotation Scheduler</h3>
            <CodeBlock language="text" code={rotationFlow} />
            <ul>
              <li>
                Rotation policies: <code>rotation_interval_days</code>, <code>grace_period_hours</code>,{" "}
                <code>rotation_hook_url</code> (Lambda/webhook for custom targets)
              </li>
              <li>
                Leader election (#08) ensures one scheduler instance owns each secret&apos;s rotation
              </li>
              <li>
                Smoke test gate: rotation does not promote version without successful verify query
              </li>
            </ul>
          </section>

          <section>
            <p>Path-based policies with explicit deny — tenant boundary check runs before any allow rule.</p>
            <h3>5. Policy Engine & RBAC</h3>
            <CodeBlock
              language="text"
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

Cache: policy decisions in Redis (TTL 60s); invalidate on policy change via pub/sub`}
            />
          </section>

          <section>
            <p>Audit loss is a P0 — async Kafka fan-out, never block the read path, never skip on deny.</p>
            <h3>6. Audit Pipeline</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
            <p>
              Audit is <strong>never optional</strong> — even denied reads are logged (<code>policy.denied</code>
              ). Correlate with #29 distributed traces via <code>trace_id</code> on every event. Compliance
              export: <code>GET /audit/export?tenant_id=&amp;from=&amp;to=</code> returns signed CSV for
              auditors.
            </p>
          </section>

          <section>
            <p>Multi-region reads are active-active; rotation leadership is elected per secret (#08) so only one region mutates.</p>
            <h3>7. Cross-Region Replication (#08)</h3>
            <ul>
              <li>
                <strong>Metadata</strong>: PostgreSQL logical replication or CockroachDB — sync commit on write
                for critical secrets
              </li>
              <li>
                <strong>Blobs</strong>: S3 cross-region replication; eventual consistency acceptable for reads
                within 5s lag SLO
              </li>
              <li>
                <strong>KMS</strong>: Multi-region keys (MRK) — same key material, local decrypt in each region
              </li>
              <li>
                <strong>Rotation</strong>: Leader-elected per secret; followers serve reads only during normal
                operation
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
          <p>Workloads authenticate via OIDC or mTLS — never long-lived bootstrap secrets in config files. Every response includes trace context (#29); dynamic secret responses carry lease_id for renew and revoke.</p>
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

# Dynamic secret response includes lease:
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

# After both approvers confirm:
GET /v1/secrets/prod/db/root?break_glass_token=bg_tok_uuid
# Returns secret; audit tagged break_glass=true; SIEM alert fired`}
            />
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
    max_ttl         TIMESTAMPTZ NOT NULL,
    status          VARCHAR(16) NOT NULL,        -- active, revoked, expired
    INDEX idx_expiry (status, expires_at)
);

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
              language="text"
              code={`dek:{tenant_id}:{secret_id}:{version}  -> encrypted DEK bytes, TTL 60s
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
    principal_ip    IPv4,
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
            <CodeBlock language="text" code={kafkaEventDesign} />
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
            <h3>Relationship to #76 Auth System</h3>
            <p>
              <strong>#76</strong> authenticates humans and issues OIDC tokens. <strong>#116</strong> stores and
              delivers secrets to authenticated workloads. Workloads authenticate via IAM roles (AWS IRSA), SPIFFE
              mTLS, or OIDC tokens from #76 — never via stored passwords. The secrets manager trusts #76&apos;s
              token issuer; RBAC maps JWT claims to secret path policies.
            </p>
          </section>
          <section>
            <h3>TLS Certificate Storage</h3>
            <p>
              Store cert + private key as a single JSON payload (envelope encrypted). Support expiry alerting
              (30/14/7 days before). Optional integration with ACME/Let&apos;s Encrypt for auto-renewal — renewal
              writes new version, same rotation grace flow. Private keys never logged in audit metadata.
            </p>
          </section>
          <section>
            <h3>SDK / Sidecar Pattern</h3>
            <p>
              Services should not call the REST API on every request. Sidecar agent (Vault Agent, AWS SDK
              caching) fetches secrets on startup, watches for version changes, and injects into env or files.
              Reduces 50K RPS to ~100 RPS of actual API calls with local cache + long poll on version stream.
            </p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Start with envelope encryption diagram (5 min)</li>
                <li>static vs dynamic secrets (6 min)</li>
                <li>Rotation: versioned secrets with grace period; smoke… (5 min)</li>
                <li>50K reads/sec: horizontal scale + DEK cache; HSM is… (5 min)</li>
                <li>Every read audited (4 min)</li>
              </ul>
            </li>
              <li>
                Start with envelope encryption diagram — DEK encrypts data, CMK in HSM wraps DEK. Never store
                plaintext DEKs.
              </li>
              <li>
                Clarify static vs dynamic secrets — static for API keys, dynamic for DB creds with lease TTL.
              </li>
              <li>
                Rotation: versioned secrets with grace period; smoke test before promoting CURRENT pointer.
              </li>
              <li>
                50K reads/sec: horizontal scale + DEK cache; HSM is the bottleneck — quantify and mitigate.
              </li>
              <li>
                Every read audited — async Kafka, never skip on deny. Include trace_id (#29).
              </li>
              <li>
                Multi-tenant: tenant_id at every layer; per-tenant CMK; cross-tenant read returns 403.
              </li>
              <li>
                Break-glass: dual approval, time-bound, enhanced alerting — not a bypass of audit.
              </li>
              <li>
                Common pitfall: encrypting secrets with a single global key (no envelope), or rotation that
                immediately invalidates old version with no grace.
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
              Encrypting each secret directly with CMK requires an HSM call per read — too slow at 50K/sec and
              expensive. Envelope encryption: one HSM call per version (or cached DEK), AES-GCM for bulk data
              locally. CMK rotation re-wraps DEKs without touching secret plaintext. Cost: more complex key
              hierarchy and cache invalidation on CMK version change.
            </p>
          </section>
          <section>
            <h3>Static vs Dynamic Secrets</h3>
            <p>
              Static secrets are simple — store and retrieve. Dynamic secrets eliminate long-lived passwords but
              require live DB connectivity, admin cred bootstrap, and revoker daemons. Use dynamic for databases
              and high-churn creds; static for third-party API keys that cannot be generated on demand. Staff
              probe: dynamic secrets shift blast radius from &quot;one password leaked&quot; to &quot;one lease
              leaked, auto-expires in 1h.&quot;
            </p>
          </section>
          <section>
            <h3>DEK Cache: Performance vs Security</h3>
            <p>
              Caching decrypted DEKs in Redis reduces KMS load 10× but increases exposure if Redis is compromised.
              Mitigations: short TTL (60s), encrypt cache values with a regional cache key, mTLS-only Redis
              access, never cache highly sensitive secrets (root CMK, break-glass). Alternative: Intel SGX /
              enclave caching for highest assurance — higher ops complexity.
            </p>
          </section>
          <section>
            <h3>Rotation Grace Period Duration</h3>
            <p>
              Short grace (1h): faster credential invalidation, higher risk of broken workloads if SDK does not
              refresh. Long grace (72h): safer cutover, wider window for attacker using old version. Default 24–48h
              with SDK polling every 5 min. Dynamic secrets avoid this trade-off entirely — each lease is
              independent.
            </p>
          </section>
          <section>
            <h3>Shared vs Dedicated HSM per Tenant</h3>
            <p>
              Shared multi-tenant HSM (AWS KMS model): cost-efficient, strict logical isolation via key policies.
              Dedicated HSM partition (CloudHSM dedicated): required for some regulated enterprises (PCI, FedRAMP
              High). Trade-off: 10× cost, simpler compliance story, harder to operate at 100K-tenant scale.
            </p>
          </section>
          <section>
            <h3>Fail-Open vs Fail-Closed on KMS Outage</h3>
            <p>
              Fail-open (serve from cache indefinitely): keeps services running but may serve stale/revoked creds.
              Fail-closed (reject reads when KMS unavailable): protects security, causes fleet-wide outage.
              Pragmatic: fail-closed for writes and break-glass; fail-open from DEK cache for reads with bounded
              TTL and alert. Document the trade-off explicitly in SLO reviews.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
