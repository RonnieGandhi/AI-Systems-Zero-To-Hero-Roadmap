import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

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



const commonApiErrors = buildApiErrorsForProblem("97-backup-disaster-recovery");
export const content: ProblemContent = {
  slug: "97-backup-disaster-recovery",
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
