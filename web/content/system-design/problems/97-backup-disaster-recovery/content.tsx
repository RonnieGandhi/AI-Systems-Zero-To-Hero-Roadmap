import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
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
  Async replication: no added write latency, but RPO = replication lag at the moment of failure
  Use for: E-commerce orders, user data

RPO 1 hour:
  Requires: hourly backups to S3 (snapshot + incremental)
  Cheapest approach: no replication, just scheduled backups
  Use for: Analytics, non-critical data

RTO → cost relationship:
  RTO = 4 hours: ~$500/month (just S3 storage)
  RTO = 15 minutes: ~$10,000/month (duplicate infrastructure)
  RTO = 30 seconds: ~$50,000/month (full infra in 2+ regions)`;

const splitBrainPrevention = `1. Fencing (STONITH, Shoot The Other Node In The Head):
   Before promoting DR: revoke IAM write permissions, block traffic, shut DB
   Only AFTER fencing succeeds → promote DR

2. Witness/Quorum:
   Deploy "witness" node in third region. Failover requires 2-of-3 agreement.

3. Lease-based leadership:
   Primary holds lease in distributed lock, expires every 30s
   If primary can't renew → safe to promote

4. Epoch-based writes:
   Every write includes epoch number. On failover: new primary increments epoch.
   Old primary's epoch < current: writes rejected.`;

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

const immutableBackups = `Solution: S3 Object Lock (WORM: Write Once Read Many)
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
  ✓ Write-heavy workloads
  ✓ Simpler operations`;



const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "97-backup-disaster-recovery",
  quickCard: {
    kind: "hld",
    archetype: "A 500 TB data-protection problem where per-tier RPO and RTO set the cost, and tested restores plus fencing the old primary make recovery trustworthy.",
    decisions: [
      { choice: "Weekly full, hourly incremental, PITR via WAL archiving", why: "`pg_basebackup` plus continuous WAL shipped to S3 lets a restore replay to an exact transaction timestamp." },
      { choice: "Replication mode chosen per service tier", why: "Sync gives RPO 0 but adds 20-100ms per write, so only payments pay it. Orders use async plus WAL shipping every minute." },
      { choice: "Fence the old primary, then promote the DR replica", why: "A returning primary means split-brain and corruption. Epoch numbers on writes let the new primary reject stale ones." },
      { choice: "S3 Object Lock in COMPLIANCE mode, cross-account", why: "Nobody can delete for 30 days, so ransomware on live systems cannot erase backups." },
      { choice: "Per-user encryption keys for crypto-shredding", why: "Deleting a user's KMS key makes their data in 90 days of immutable backups unreadable without rewriting any files." },
    ],
    numbers: [
      { label: "daily incremental change", value: "25 TB/day" },
      { label: "total backup storage with dedup", value: "~5 PB" },
      { label: "restore throughput for the RTO", value: "556 GB/sec" },
      { label: "RTO for critical services", value: "< 15 minutes" },
    ],
    failures: [
      { what: "Old primary comes back during a failover", fix: "Revoke its IAM writes and block traffic before `pg_promote()`, and reject any write carrying an older epoch." },
      { what: "A corrupt backup is found only during a real disaster", fix: "Restore into an isolated VPC, check row counts within 0.1% and table checksums, and time it against the RTO." },
      { what: "Ransomware encrypts live systems and the backups", fix: "Object Lock COMPLIANCE mode, backups in a separate AWS account, MFA delete, and backup keys held in another account." },
    ],
    followUps: [
      "Change volume grows 10x and the hourly job overruns its interval. What do you change?",
      "How do you fail back to the primary without losing writes accepted on the DR site?",
      "When would you choose active-active over active-passive, and how do you resolve write conflicts?",
    ],
  },
  category: "infrastructure",
  difficulty: "medium",
  companies: ["AWS", "Google", "Microsoft", "Dropbox"],
  relatedConcepts: ["08-replication-failover-and-leader-election", "22-raid-and-durability-basics", "23-wal-and-data-durability", "24-distributed-file-systems-gfs-hdfs", "38-multi-region-and-disaster-recovery"],
  seniorDepth: {
    "slug": "97-backup-disaster-recovery",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Define RPO/RTO per tier. Full weekly + hourly incremental. 3-2-1 backup rule.",
      "arch50": "500 TB production data, 25 TB/day incremental, ~5 PB backup storage with dedup.",
      "arch75": "Cross-region replication, automated failover, quarterly DR drills, 15-min RTO."
    },
    "preamble": {
      "prompt": "Design a backup and disaster recovery system for 500 TB of production data with hourly incremental backups (25 TB/day change rate), 15-minute RTO, and ~5 PB total backup storage across hot/warm/cold tiers.",
      "clarifyingQuestions": [
        { "question": "RPO and RTO per service tier: payments vs analytics?", "why": "Payments: RPO 0, RTO 5 min. Analytics: RPO 1 hour, RTO 4 hours. Drives cost." },
        { "question": "Backup to same region or cross-region by default?", "why": "Regional failure destroys same-region backups; cross-region adds egress cost." },
        { "question": "Restore testing frequency: automated or manual DR drills?", "why": "Untested backups are Schrödinger's backups; quarterly drills catch silent corruption." },
        { "question": "Deduplication and compression for 5 PB storage?", "why": "500 TB full x weekly + 25 TB/day incremental without dedup exceeds 10 PB quickly." }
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
        "Standard reliability target 99.9% to 99.99% unless problem implies higher (payments, booking)",
        "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
      ]
    },
    "probes": [
      { "question": "How would you design RPO/RTO definitions?", "answer": "Invariant: each service tier has explicit recovery targets. Tier 1 (payments): RPO 0 (sync replication), RTO 5 min. Tier 2 (orders and user data): RPO about 1 minute with async replication and WAL shipping every minute, and never more than 1 hour because the hourly incrementals are the backstop, RTO 15 min. Tier 3 (analytics): RPO 1 hour from hourly backups with no replication, RTO 4 hours. Document in service catalog. 500 TB production data across tiers. DR runbook per tier with automated steps.", "level": "senior" },
      { "question": "How would you design incremental backups?", "answer": "Invariant: backups alone never lose more than 1 hour of data for Tier 2 or Tier 3. Full backup weekly (500 TB compressed to ~200 TB). Incremental hourly (25 TB/day change rate = ~1 TB/hour compressed). Block-level dedup reduces storage 3-5x. Retention: 30 days hot, 1 year warm, 7 years cold. Total ~5 PB with dedup. Verify backup integrity via checksum on write.", "level": "senior" },
      { "question": "How would you design cross-region replication?", "answer": "Invariant: a regional disaster never loses more data than each tier's RPO allows. Tier 1 replicates synchronously to the secondary region, so its RPO is about zero, at the cost of one inter-region round trip (about 20 to 100 ms) on every write. Tier 2 replicates asynchronously, so its RPO equals the replication lag at the moment of failure, up to about a minute with WAL shipping every minute, and the hourly incrementals cap the loss at 1 hour even if the replica is lost too. Tier 3 has no replication and relies on hourly backups copied to the secondary region, so its RPO is 1 hour. Alert when replication lag approaches the RPO. 3-2-1 rule: 3 copies, 2 media types, 1 offsite. Cross-region backup storage in separate cloud region. Restore throughput: 556 GB/sec needed for 15-min RTO on 500 TB.", "level": "senior" },
      { "question": "How would you design failover orchestration?", "answer": "Invariant: failover completes within RTO without manual steps for Tier 1. Automated: health check failure → promote read replica → update DNS (Route 53 failover) → notify on-call. Runbook for Tier 2/3 with manual approval gate. Chaos engineering validates quarterly. DNS TTL 60s for fast cutover. Test failover monthly in staging.", "level": "staff" },
      { "question": "How would you design DR drills?", "answer": "Invariant: backups are verified restorable, not just created. Quarterly full restore drill: pick random backup → restore to isolated environment → run smoke tests → measure actual RTO. Monthly incremental restore test. Document gaps between expected and actual RTO. Game day: simulate regional failure with traffic shift. Alert if drill RTO exceeds SLO.", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10x?", "answer": "Backup window exceeds interval: 25 TB/day incremental becomes 250 TB/day, so hourly backup takes > 1 hour, missing RPO. Mitigation: parallelize backup streams, incremental forever (no full after initial), snapshot-based backup (EBS and PD snapshots). Alert on backup duration > 80% of interval.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: Basic backups", "description": "Nightly full backup to S3. Manual restore. No defined RPO/RTO.", "components": ["Nightly cron backup", "S3 storage", "Manual restore runbook"], "trigger": "Compliance audit requires defined RPO/RTO" },
      { "phase": "Phase 2: Tiered DR", "description": "Hourly incremental, tiered RPO/RTO, cross-region replication. Automated failover for Tier 1.", "components": ["Incremental backup pipeline", "Cross-region replication", "Automated failover", "Dedup storage"], "trigger": "Backup storage exceeds 5 PB or restore test fails" },
      { "phase": "Phase 3: DR maturity", "description": "Quarterly DR drills, chaos engineering, 15-min RTO. 5 PB managed storage with lifecycle policies.", "components": ["DR drill automation", "Chaos engineering", "Lifecycle tiering (hot/warm/cold)", "Restore throughput optimization"], "trigger": "Regulatory requirement for proven recoverability" }
    ],
    "operational": {
      "slos": [
        { "metric": "Backup success rate", "target": "100% per scheduled run", "rationale": "Failed backup = unknown RPO for affected data" },
        { "metric": "RTO (Tier 1 services)", "target": "< 5 minutes", "rationale": "Automated failover with DNS cutover" },
        { "metric": "RPO (Tier 2 services)", "target": "< 1 hour worst case (about 1 minute with replication)", "rationale": "Hourly incremental backups bound the loss, and WAL shipping every minute normally does better" },
        { "metric": "DR drill success rate", "target": "100% quarterly", "rationale": "Untested backups are liability" }
      ],
      "incidents": [
        { "scenario": "Backup corruption discovered during drill", "detection": "Quarterly restore test fails checksum verification", "mitigation": "Fall back to previous backup generation; investigate corruption source; re-backup from live data immediately" },
        { "scenario": "Regional failure requires full DR activation", "detection": "All health checks fail in primary region", "mitigation": "Execute automated failover runbook; promote cross-region replica; DNS cutover; validate data integrity before traffic" },
        { "scenario": "Backup storage cost exceeds budget", "detection": "Storage growth rate > projection; 5 PB approaching 8 PB", "mitigation": "Enforce retention policy (delete beyond 7yr cold); increase dedup ratio; move warm tier to cheaper storage class" }
      ],
      "costDrivers": ["Backup storage (~5 PB with dedup and retention)", "Cross-region replication bandwidth", "Restore infrastructure (556 GB/sec for 15-min RTO)", "DR drill compute (quarterly full restore tests)"],
      "multiRegion": "Backups replicated to secondary region by default (3-2-1 rule). Primary region failure: promote secondary. Backup storage in 3 regions for Tier 1. Restore always from nearest region copy."
    }
  },
  title: "Design a Backup and Disaster Recovery System",
  order: 97,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer to define RPO and RTO, because every backup tier flows from those two numbers. Confirm which data classes are critical (databases, object storage, config) and whether automated failover is in scope.</p>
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
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>RPO and RTO are not merely bullet points; they represent the core operational contract your interviewer will stress-test. A 1-minute RPO rules out daily full backups alone, while a 15-minute RTO pushes you past backup-and-restore toward pilot light or warm standby architectures.</p>
          <ul>
            <li><strong>RPO</strong>: &lt; 1 minute for critical data</li>
            <li><strong>RTO</strong>: &lt; 15 minutes for critical services</li>
            <li><strong>Durability</strong>: 11 nines for backup data</li>
            <li><strong>Consistency</strong>: Backup must represent a consistent point-in-time snapshot</li>
            <li><strong>Encryption</strong>: All backups encrypted; key management via KMS</li>
            <li><strong>Compliance</strong>: Retention policies per regulation (GDPR)</li>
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
          <p>Backup storage cost often exceeds production, so calculate incremental vs full backup math and factor in cross-region replication egress bandwidth. Retention tiers (hot to cold to glacier) maintain 11-nines durability without exhausting operational budgets.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>Walk the diagram top-down: production workloads emit change data, backup agents capture full and incremental snapshots, and object storage in a separate region holds the durable copies. The restore orchestrator replays WAL segments for point-in-time recovery when RPO demands sub-hour precision.</p>
          <p>DR strategy tiers map directly to cost: backup-and-restore is the most economical with RTO measured in hours, whereas warm standby costs significantly more while achieving a 15-minute RTO. The tier table illustrates these trade-offs before diving into PITR mechanics.</p>
          <p>Cross-region replication is non-negotiable for Tier 1 data because a regional disaster that destroys same-region backups defeats the purpose of disaster recovery.</p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Ask for RPO and RTO per service tier before drawing components, because payments at RPO 0 require synchronous replication whereas analytics at RPO 1 hour can leverage hourly incrementals.</p>
          </div>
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
          <p>Point-in-time recovery (PITR) is a core deep-dive topic: combining base backups with continuous WAL replay delivers second-level precision. Pair it with backup consistency guarantees to defend restore correctness under concurrent writes.</p>
          <section>
            <h3>PITR (Point-in-Time Recovery) for PostgreSQL</h3>
            <p>Base backups combine with continuous write-ahead log replay to provide second-level recovery precision without storing every intermediate state.</p>
            <p>Base backups are captured via <code>pg_basebackup</code> alongside continuous WAL archiving to S3. To restore, the system deploys the latest base snapshot taken prior to the target time, then replays WAL segments up to the exact transaction timestamp.</p>
          </section>

          <section>
            <h3>Backup Consistency</h3>
            <p>Backup consistency determines whether your restore is trustworthy: crash-consistent snapshots are fast but require WAL replay, while application-quiesced backups are slower but ensure clean states.</p>
            <p>Consistency options range from database-native serializable dumps and filesystem-level frozen LVM snapshots to cloud block volume snapshots and application-level write quiescing.</p>
          </section>

          <section>
            <h3>Backup Layout (S3)</h3>
            <p>S3 key layout structures restore throughput and lifecycle tiering, placing hot backups on fast tiers for rapid restore while transitioning older archives to cold storage for long-term compliance.</p>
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
          <p>Backup control-plane APIs are operator-facing rather than user-facing, governing triggers, statuses, restores, and manual failovers. Emphasize that restoration is a complex operation rehearsed quarterly rather than a casual one-click task.</p>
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
            <li><strong>Cost optimization</strong>: Dedup + compression + lifecycle policies reduce storage 5-10x</li>
            <li><strong>Chaos engineering</strong>: Regularly test DR failover (GameDay exercises)</li>
            <li><strong>Multi-database consistency</strong>: Coordinated snapshot across systems (or accept small inconsistency window)</li>
            <li><strong>Backup bandwidth</strong>: Use incremental + local snapshot + async replication</li>
            <li><strong>Monitoring</strong>: Track backup success rate, size trends, replication lag, last successful restore test date</li>
          </ul>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>RPO/RTO per tier (8 min)</li>
                  <li>Full weekly + hourly incremental (9 min)</li>
                  <li>3-2-1 backup rule (8 min)</li>
                </ul>
              </li>
              <li>Start by defining RPO (maximum acceptable data loss) and RTO (maximum acceptable downtime), because every architectural choice flows from these two numbers.</li>
              <li>Apply the 3-2-1 backup rule (3 copies, 2 media types, 1 offsite): immutable and object-lock backups protect against ransomware that encrypts live systems.</li>
              <li>Incremental backups and log archiving for databases: schedule full snapshots weekly, incrementals daily, and continuous log shipping for point-in-time recovery.</li>
              <li>Active-passive DR with documented failover runbooks: execute DNS and load balancer switches, promote replicas, and validate data integrity before accepting traffic.</li>
              <li>Quarterly restore tests are non-negotiable, because a backup never tested is a backup you cannot trust during an actual outage.</li>
              <li>Crypto-shredding for GDPR: encrypt sensitive data with per-user keys and destroy keys upon erasure requests, rendering backup records cryptographically unreadable without rewriting storage archives.</li>
              <li>Common pitfall: backing up without ever performing a full restore test, discovering corrupted or incomplete backups only during an active disaster.</li>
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
            <p>Step 1: Rebuild the primary as a replica. Step 2: Validate integrity through row counts and checksums. Step 3: Execute planned failover during a maintenance window. Step 4: Resume post-failback monitoring. Failback duration typically requires 2 to 12 hours depending on total data volume. Rushing failback without full synchronization risks losing transactions processed on the DR site during the outage.</p>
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
