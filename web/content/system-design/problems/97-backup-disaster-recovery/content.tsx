import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Total production data", calculation: "Given", value: "500 TB" },
  { metric: "Daily change rate", calculation: "Given", value: "5% → 25 TB/day incremental" },
  { metric: "Full backup size", calculation: "Given", value: "500 TB (compressed: ~200 TB)" },
  { metric: "Full backup frequency", calculation: "Given", value: "Weekly" },
  { metric: "Incremental backup frequency", calculation: "Given", value: "Hourly" },
  { metric: "Retention", calculation: "Given", value: "30 days hot, 1 year warm, 7 years cold" },
  { metric: "Total backup storage", calculation: "Given", value: "~5 PB (with retention + dedup)" },
  { metric: "Restore throughput needed (RTO=15min)", calculation: "Given", value: "556 GB/sec" },
];

const drStrategyTiers = `| Strategy | RPO | RTO | Cost | Description |
|---|---|---|---|---|
| Backup & Restore | Hours | Hours | $ | Restore from S3 on demand |
| Pilot Light | Minutes | 30 min | $$ | Minimal infra, scale on failover |
| Warm Standby | Seconds | 15 min | $$$ | Reduced capacity, always running |
| Active-Active | 0 | ~0 | $$$$ | Both regions serve traffic |`;

const automatedFailover = `Trigger: Primary region health check fails for > 60 seconds

Automated sequence:
  T=0s:   Health check failure detected (Route53 health checker)
  T=5s:   Alert PagerDuty + Slack channel
  T=10s:  Fence old primary (revoke DNS, block writes via security group)
  T=15s:  Promote DR PostgreSQL replica to primary (pg_promote(), < 5s)
  T=20s:  Update service discovery (Consul/etcd) → DR endpoints
  T=25s:  Scale DR auto-scaling groups to full capacity
  T=30s:  DNS failover: Route53 switches to DR region
  T=60s:  Traffic flowing to DR region
  T=120s: Run smoke tests
  T=180s: Declare DR active

Total RTO: ~3 minutes (automated) vs 30+ minutes (manual)

CRITICAL: Fence old primary BEFORE promoting DR
  If old primary comes back online → split-brain → data corruption`;

const rpoVsRto = `RPO 0 (zero data loss):
  Requires: synchronous replication to DR site
  Sync replication: primary WAITS for DR to confirm write
  Latency cost: +20-100ms per write
  Use for: Financial transactions, ledger systems, payment data

RPO 1 minute:
  Requires: async replication + WAL shipping every minute
  Primary writes freely → ships WAL logs to DR every 60 seconds
  Use for: E-commerce orders, user data

RPO 1 hour:
  Requires: hourly backups to S3 (snapshot + incremental)
  Cheapest approach — no replication, just scheduled backups
  Use for: Analytics, non-critical data

RTO → cost relationship:
  RTO = 4 hours: ~$500/month (just S3 storage)
  RTO = 15 minutes: ~$10,000/month (duplicate infrastructure)
  RTO = 30 seconds: ~$50,000/month (full infra in 2+ regions)`;

const splitBrainPrevention = `1. Fencing (STONITH — Shoot The Other Node In The Head):
   Before promoting DR: revoke IAM write permissions, block traffic, shut DB
   Only AFTER fencing succeeds → promote DR

2. Witness/Quorum:
   Deploy "witness" node in third region. Failover requires 2-of-3 agreement.

3. Lease-based leadership:
   Primary holds lease in distributed lock, expires every 30s
   If primary can't renew → safe to promote

4. Epoch-based writes:
   Every write includes epoch number. On failover: new primary increments epoch.
   Old primary's epoch < current ? writes rejected.`;

const restoreTesting = `"A backup that has never been tested is not a backup"

Weekly automated restore test:
1. Pick random recent backup
2. Restore to isolated environment (separate VPC)
3. Run validation checks:
   a. Row counts match expected (within 0.1%)
   b. Checksums of critical tables match
   c. Application can connect and query
   d. Measure actual restore time vs RTO target
4. Report results → dashboard + alert on failure
5. Tear down isolated environment`;

const immutableBackups = `Solution: S3 Object Lock (WORM — Write Once Read Many)
  COMPLIANCE mode: NOBODY can delete (not even root/admin) for 30 days

  Combined with:
  - Cross-account replication: backups in separate AWS account
  - MFA delete: require MFA token to delete any backup
  - Separate KMS keys: backup encryption keys in different account`;

const cryptoshredding = `Problem: User requests data deletion, but data exists in 90 days of backups

Crypto-shredding:
  1. Each user's data encrypted with per-user key before backup
  2. User deletion request → delete their encryption key from KMS
  3. Backup data still exists but is unreadable (key is gone)
  4. Effectively deleted without modifying backup files
  5. Immutable backups + GDPR compliance = both satisfied`;

const pgSchema = `CREATE TABLE backup_jobs (
    backup_id      UUID PRIMARY KEY,
    source_system  TEXT NOT NULL,
    backup_type    TEXT NOT NULL,
    status         TEXT DEFAULT 'running',
    storage_path   TEXT,
    size_bytes     BIGINT,
    checksum       TEXT,
    started_at     TIMESTAMPTZ DEFAULT NOW(),
    completed_at   TIMESTAMPTZ,
    retention_tier TEXT DEFAULT 'hot',
    expires_at     TIMESTAMPTZ,
    encrypted      BOOLEAN DEFAULT TRUE
);

CREATE TABLE restore_jobs (
    restore_id     UUID PRIMARY KEY,
    backup_id      UUID REFERENCES backup_jobs(backup_id),
    target_system  TEXT NOT NULL,
    restore_point  TIMESTAMPTZ,
    status         TEXT DEFAULT 'running',
    validated      BOOLEAN DEFAULT FALSE
);`;

const activeActive = `Instead of active-passive, run BOTH regions as active simultaneously.

Why it's hard:
  Conflict resolution: Last-write-wins (LWW), application-level merge, CRDTs, region-owned data
  Referential integrity: route user + all related entities to same region

When active-active makes sense:
  ✓ Read-heavy workloads (global CDN-like caching)
  ✓ Partition-able data (each user assigned to home region)
  ✓ CRDT-compatible operations (counters, sets, append-only logs)

When active-passive is better:
  ✓ Strong consistency required (financial, inventory)
  ✓ Complex transactions spanning multiple entities
  ? Write-heavy workloads
  ? Simpler operations`;



const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "97-backup-disaster-recovery",
  category: "infrastructure",
  difficulty: "medium",
  companies: ["AWS","Google","Microsoft","Dropbox"],
  relatedConcepts: ["08-replication-failover-and-leader-election","22-raid-and-durability-basics","23-wal-and-data-durability","24-distributed-file-systems-gfs-hdfs"],
  seniorDepth: {
  "slug": "97-backup-disaster-recovery",
  "targetLevel": "staff",
  "preamble": {
    "prompt": "Design Backup and Disaster Recovery System.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: RPO/RTO definitions, Incremental backups, Cross-region replication?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
    ],
    "inScope": [
      "RPO/RTO definitions",
      "Incremental backups",
      "Cross-region replication",
      "Failover orchestration",
      "DR drills",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Detailed frontend/UI pixel implementation",
      "Org structure, staffing, and hiring plan"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for backup disaster recovery in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design RPO/RTO definitions?",
      "answer": "RPO/RTO definitions: define RPO/RTO per tier. Incremental backups + cross-region replication. Runbook: detect → promote replica → DNS cutover. DR drills quarterly.",
      "level": "senior"
    },
    {
      "question": "How would you design incremental backups?",
      "answer": "incremental backups: define RPO/RTO per tier. Incremental backups + cross-region replication. Runbook: detect → promote replica → DNS cutover. DR drills quarterly.",
      "level": "senior"
    },
    {
      "question": "How would you design cross-region replication?",
      "answer": "cross-region replication: shard by tenant_id or hash(key); virtual nodes for even spread. RF=3, W=2 R=2 for strong quorum reads. Active-passive multi-region first; active-active needs conflict strategy. Automate failover with health checks + DNS/connection drain. State RPO/RTO explicitly in the design review.",
      "level": "senior"
    },
    {
      "question": "How would you design failover orchestration?",
      "answer": "failover orchestration: define RPO/RTO per tier. Incremental backups + cross-region replication. Runbook: detect → promote replica → DNS cutover. DR drills quarterly.",
      "level": "staff"
    },
    {
      "question": "How would you design DR drills?",
      "answer": "DR drills: When designing dr drills in backup disaster recovery, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare dr drills to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core backup disaster recovery flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
  }
} as any,
  title: "Design a Backup and Disaster Recovery System",
  order: 97,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Full backups</strong>: Complete copy of all data (databases, object storage, config)</li>
          <li><strong>Incremental backups</strong>: Only changes since last backup</li>
          <li><strong>Point-in-time recovery (PITR)</strong>: Restore to any second within retention window</li>
          <li><strong>Cross-region replication</strong>: Backups stored in geographically separate region</li>
          <li><strong>Backup scheduling</strong>: Configurable policies (hourly incremental, daily full, weekly archive)</li>
          <li><strong>Restore testing</strong>: Automated periodic restore verification</li>
          <li><strong>Multi-tier storage</strong>: Recent on fast storage, older on cold/archive</li>
          <li><strong>RPO and RTO enforcement</strong></li>
          <li><strong>Disaster recovery runbook</strong>: Automated failover to DR region</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>RPO</strong>: &lt; 1 minute for critical data</li>
          <li><strong>RTO</strong>: &lt; 15 minutes for critical services</li>
          <li><strong>Durability</strong>: 11 nines for backup data</li>
          <li><strong>Consistency</strong>: Backup must represent a consistent point-in-time snapshot</li>
          <li><strong>Encryption</strong>: All backups encrypted; key management via KMS</li>
          <li><strong>Compliance</strong>: Retention policies per regulation (GDPR)</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <AsciiDiagram diagram={architectureAscii} />
          <section>
            <h3>DR Strategy Tiers</h3>
            <ContentTable headers={["Strategy", "RPO", "RTO", "Cost", "Description"]} rows={[
              { strategy: "Backup & Restore", rpo: "Hours", rto: "Hours", cost: "$", desc: "Restore from S3 on demand" },
              { strategy: "Pilot Light", rpo: "Minutes", rto: "30 min", cost: "$$", desc: "Minimal infra, scale on failover" },
              { strategy: "Warm Standby", rpo: "Seconds", rto: "15 min", cost: "$$$", desc: "Reduced capacity, always running" },
              { strategy: "Active-Active", rpo: "0", rto: "~0", cost: "$$$$", desc: "Both regions serve traffic" },
            ]} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Key Design Decisions",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>PITR (Point-in-Time Recovery) for PostgreSQL</h3>
            <p>Base backup via pg_basebackup. Continuous WAL archiving to S3. Restore: restore latest base backup before target time, replay WAL segments up to target time. Result: exact database state at time T (second-level precision).</p>
          </section>

          <section>
            <h3>Backup Consistency</h3>
            <p>Database-native: pg_dump --serializable. Filesystem: LVM snapshot ? backup from frozen snapshot. Cloud: EBS snapshot (crash-consistent). Application-level: quiesce writes ? snapshot ? resume.</p>
          </section>

          <section>
            <h3>Backup Layout (S3)</h3>
            <CodeBlock language="text" code={`s3://backups/
+-- postgresql/
¦   +-- 2026-03-14/
¦   ¦   +-- full/base.tar.gz.enc           (weekly full backup)
¦   ¦   +-- wal/000000010000001A000000FF   (continuous WAL archive)
¦   ¦   +-- manifest.json
+-- cassandra/
¦   +-- keyspace_orders/sstable-*.gz
+-- redis/
¦   +-- rdb-snapshot.rdb.enc
+-- config/
    +-- etcd-snapshot.db`} />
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
            <CodeBlock language="http" code={`POST /api/backups/trigger        → Trigger manual backup {source, type}
GET  /api/backups                → List backups with status
GET  /api/backups/{id}/status    → Backup job status
POST /api/restore                → Initiate restore {backup_id, target}
POST /api/dr/failover            → Initiate DR failover (manual trigger)
GET  /api/dr/status              → DR region health, replication lag`} />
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
            <h3>PostgreSQL (Backup Metadata: Control Plane)</h3>
            <CodeBlock language="sql" code={pgSchema} />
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
            <h3>Automated Failover Runbook</h3>
            <CodeBlock language="text" code={automatedFailover} />
          </section>

          <section>
            <h3>Restore Testing</h3>
            <CodeBlock language="text" code={restoreTesting} />
          </section>

          <section>
            <h3>Immutable Backups (Ransomware Protection)</h3>
            <CodeBlock language="text" code={immutableBackups} />
          </section>

          <section>
            <h3>Crypto-Shredding (GDPR Right to Erasure from Backups)</h3>
            <CodeBlock language="text" code={cryptoshredding} />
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
          <ul>
            <li><strong>Cost optimization</strong>: Dedup + compression + lifecycle policies reduce storage 5-10×</li>
            <li><strong>Chaos engineering</strong>: Regularly test DR failover (GameDay exercises)</li>
            <li><strong>Multi-database consistency</strong>: Coordinated snapshot across systems (or accept small inconsistency window)</li>
            <li><strong>Backup bandwidth</strong>: Use incremental + local snapshot + async replication</li>
            <li><strong>Monitoring</strong>: Track backup success rate, size trends, replication lag, last successful restore test date</li>
          </ul>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Start by defining RPO (max acceptable data loss) and RTO (max acceptable downtime) — every architectural choice flows from these two numbers.</li>
              <li>3-2-1 backup rule: 3 copies, 2 media types, 1 offsite — immutable/object-lock backups protect against ransomware that encrypts live systems.</li>
              <li>Incremental backups + WAL/binlog archiving for databases — full snapshots weekly, incrementals daily, continuous log shipping for point-in-time recovery.</li>
              <li>Active-passive DR with documented failover runbooks — DNS/load balancer switch, promote replica, validate data integrity before accepting traffic.</li>
              <li>Quarterly restore tests are non-negotiable — a backup never tested is a backup you cannot trust during an actual outage.</li>
              <li>Crypto-shredding for GDPR: encrypt PII with per-user keys, destroy keys on erasure request — data in backups becomes unreadable without rewriting tapes.</li>
              <li>Common pitfall: backing up without ever performing a full restore test — corrupted or incomplete backups are discovered only during a real disaster.</li>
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
            <h3>RPO vs RTO: The Fundamental Trade-off</h3>
            <CodeBlock language="text" code={rpoVsRto} />
          </section>

          <section>
            <h3>Split-Brain Prevention During Failover</h3>
            <CodeBlock language="text" code={splitBrainPrevention} />
          </section>

          <section>
            <h3>Failback: Returning to Primary After DR</h3>
            <p>Step 1: Rebuild primary as replica. Step 2: Validate (row counts, checksums). Step 3: Planned failover during maintenance window. Step 4: Post-failback monitoring. Total failback time: 2-12 hours (depending on data volume). Danger: if you failback too quickly without full sync, transactions done on DR during outage are LOST.</p>
          </section>

          <section>
            <h3>Active-Active Multi-Region</h3>
            <CodeBlock language="text" code={activeActive} />
          </section>
        </div>
      ),
    },
  ],
};
