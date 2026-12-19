import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList } from "@/content/components";

const capacityRows = [
  { metric: "Total production data", calculation: "Given, assumed split Tier 1 25 TB, Tier 2 175 TB, Tier 3 300 TB", value: "500 TB" },
  { metric: "Daily change", calculation: "5% × 500 TB", value: "25 TB/day" },
  { metric: "Hourly incremental", calculation: "25 TB ÷ 24", value: "about 1 TB/hour raw, about 0.4 TB compressed" },
  { metric: "Compression", calculation: "Given", value: "500 TB to about 200 TB (2.5x)" },
  { metric: "Weekly full backup", calculation: "500 TB × 0.4", value: "200 TB compressed" },
  { metric: "Full backup throughput", calculation: "500 TB ÷ 86,400 s", value: "about 5.8 GB/s to finish in a day" },
  { metric: "Hot (0 to 30 days)", calculation: "4 weekly fulls × 200 TB + 30 days × 25 TB × 0.4", value: "800 TB + 300 TB = 1.1 PB" },
  { metric: "Warm (30 days to 1 year)", calculation: "11 monthly fulls × 200 TB", value: "2.2 PB" },
  { metric: "Cold (1 to 7 years)", calculation: "6 yearly fulls × 200 TB", value: "1.2 PB" },
  { metric: "Total backup storage", calculation: "1.1 + 2.2 + 1.2 PB, before dedup headroom", value: "4.5 PB, about 5 PB per copy (about 10 PB in two regions)" },
  { metric: "Cross-region transfer", calculation: "10 TB incrementals + 200 TB ÷ 7 per day", value: "about 39 TB/day, about 450 MB/s (3.6 Gbps)" },
  { metric: "Restore throughput to rebuild all data in 15 min (RTO)", calculation: "500 TB ÷ 900 s", value: "556 GB/s" },
];

const pgSchema = `CREATE TABLE backup_jobs (
    backup_id      UUID PRIMARY KEY,
    source_system  TEXT NOT NULL,
    rpo_tier       SMALLINT NOT NULL,
    backup_type    TEXT NOT NULL,
    status         TEXT DEFAULT 'running',
    storage_path   TEXT,
    size_bytes     BIGINT,
    checksum       TEXT,
    started_at     TIMESTAMPTZ DEFAULT NOW(),
    completed_at   TIMESTAMPTZ,
    retention_tier TEXT DEFAULT 'hot',
    expires_at     TIMESTAMPTZ,
    immutable_until TIMESTAMPTZ,
    last_restore_tested_at TIMESTAMPTZ,
    encrypted      BOOLEAN DEFAULT TRUE
);

CREATE TABLE restore_jobs (
    restore_id     UUID PRIMARY KEY,
    backup_id      UUID REFERENCES backup_jobs(backup_id),
    target_system  TEXT NOT NULL,
    restore_point  TIMESTAMPTZ,
    status         TEXT DEFAULT 'running',
    duration_sec   INTEGER,
    validated      BOOLEAN DEFAULT FALSE
);`;

export const content: ProblemContent = {
  slug: "97-backup-disaster-recovery",
  quickCard: {
    kind: "hld",
    archetype: "A 500 TB data-protection problem where per-tier RPO and RTO set the cost, a promoted standby meets the RTO, and tested immutable backups cover corruption and ransomware.",
    decisions: [
      { choice: "Weekly full, hourly incremental, PITR via WAL archiving", why: "`pg_basebackup` plus WAL shipped to S3 at least every 60 seconds lets a restore replay to an exact transaction timestamp." },
      { choice: "Replication mode chosen per service tier", why: "Sync gives RPO about 0 but adds an inter-region round trip per write, so only payments pay it. Orders use async." },
      { choice: "Meet the 15 minute RTO by promoting a standby", why: "Restoring 500 TB in 15 minutes needs 556 GB/s, so backups serve corruption and ransomware instead." },
      { choice: "Fence the old primary, then promote the DR replica", why: "A returning primary means split-brain. Epoch numbers on writes let the new primary reject stale ones." },
      { choice: "S3 Object Lock in COMPLIANCE mode, cross-account", why: "Nobody can delete locked versions, so ransomware on live systems cannot erase the backups." },
    ],
    numbers: [
      { label: "daily incremental change", value: "25 TB/day" },
      { label: "backup storage per copy", value: "~5 PB" },
      { label: "restore rate for a 15 minute RTO", value: "556 GB/s" },
      { label: "automated failover time", value: "~3 minutes" },
    ],
    failures: [
      { what: "Old primary comes back during a failover", fix: "Fence it before `pg_promote()` and reject any write carrying an older epoch." },
      { what: "A corrupt backup is found only during a real disaster", fix: "Restore into an isolated VPC weekly, check row counts and table checksums, and time it against the RTO." },
      { what: "Ransomware encrypts live systems and the backups", fix: "Object Lock COMPLIANCE mode, backups in a separate AWS account, break-glass deletion with MFA, and separate KMS keys." },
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
      "arch25": "Define RPO and RTO per tier. Weekly full plus hourly incremental plus WAL for PITR. Promote a standby to meet the RTO, and use immutable cross-region backups for everything else.",
      "arch50": "500 TB production data, 25 TB/day change, 200 TB compressed full, about 5 PB of retained backups per copy, and 556 GB/s as the proof that backups cannot meet a 15 minute RTO.",
      "arch75": "Add fencing and epochs for split-brain, a 3 minute automated failover timeline, three restore-test cadences, Object Lock in a separate account, crypto-shredding for erasure, and a precise answer to what breaks first at 10x."
    },
    "preamble": {
      "prompt": "Design backup and disaster recovery for 500 TB of production data that changes 5% per day (25 TB/day), with hourly incrementals, per-tier RPO and RTO (Tier 1 payments RPO about 0 and RTO 5 minutes, analytics RPO 1 hour and RTO 4 hours), and about 5 PB of retained backups across hot, warm and cold storage.",
      "clarifyingQuestions": [
        { "question": "What RPO and RTO does each service tier need, and how much data is in each?", "why": "The tiers decide the cost. Payments need synchronous replication (RPO about 0), orders can use async replication (RPO about 1 minute), and analytics can live on hourly backups (RPO 1 hour). The data split decides how large each standby has to be." },
        { "question": "What are we protecting against: a lost region, a lost disk, or a bad write and ransomware?", "why": "Replication protects against the first two but copies a bad write immediately. Only immutable, versioned backups with PITR protect against deletes and corruption, so the answer decides whether we need both." },
        { "question": "Must the 15 minute RTO hold for a full 500 TB, or only for critical services?", "why": "Rebuilding 500 TB in 15 minutes needs 556 GB/s, which no restore path delivers, so the RTO has to be met by promoting a standby for the critical tiers only." },
        { "question": "How long must backups be kept, and do erasure requests apply to them?", "why": "Seven year retention drives the cold-tier storage math, and GDPR erasure against immutable backups forces crypto-shredding." }
      ],
      "inScope": [
        "Per-tier RPO and RTO and the replication mode for each",
        "Full, incremental and WAL-based PITR backups",
        "Hot, warm and cold retention with lifecycle policies",
        "Cross-region copies and automated failover with fencing",
        "Immutable backups, restore testing and DR game days",
        "Crypto-shredding for the right to erasure"
      ],
      "outOfScope": [
        "Application-level high availability inside one region",
        "Choosing a commercial backup product",
        "Organization structure, staffing and hiring plan"
      ],
      "assumptions": [
        "500 TB of production data split into Tier 1 payments (25 TB), Tier 2 orders and user data (175 TB), and Tier 3 analytics (300 TB)",
        "5% daily change gives 25 TB/day, about 1 TB per hour raw and about 0.4 TB compressed, with 2.5x compression (a 500 TB full becomes 200 TB)",
        "Retention is 30 days hot, monthly fulls to 1 year warm, and yearly fulls to 7 years cold, which is about 4.5 PB or about 5 PB per copy, so about 10 PB across two regions",
        "The primary region is us-east-1 and the DR region is us-west-2, with S3 cross-region replication for backups",
        "Planning RPO and RTO per tier: Tier 1 about 0 and 5 minutes, Tier 2 about 1 minute (at most 1 hour) and 15 minutes, Tier 3 1 hour and 4 hours"
      ]
    },
    "probes": [
      { "question": "Your CTO says everything needs zero data loss and a 5 minute RTO. How do you respond?", "answer": "I would split the 500 TB into tiers with a cost per tier. Tier 1 (payments, 25 TB) gets synchronous replication for RPO about 0, which adds one inter-region round trip (roughly 20 to 100 ms) to every write, and a hot standby for a 5 minute RTO. Tier 2 (orders and user data, 175 TB) gets async replication plus WAL archived at least every 60 seconds, so its RPO equals the replication lag (about 1 minute normally, at most 1 hour from the hourly incrementals) and its RTO is 15 minutes on a warm standby. Tier 3 (analytics, 300 TB) uses hourly backups with RPO 1 hour and RTO 4 hours. Applying Tier 1 to all 500 TB would multiply the infrastructure bill and slow every write, and the failure mode of Tier 1 is that writes block if the DR site is unreachable.", "level": "senior" },
      { "question": "Show the math for 25 TB per day, hourly incrementals and about 5 PB of storage.", "answer": "A 5% daily change on 500 TB is 25 TB per day, about 1 TB per hour raw and about 0.4 TB compressed at 2.5x. A weekly full compresses to 200 TB. Hot storage for 30 days holds 4 fulls (800 TB) plus 30 days of compressed incrementals (300 TB), which is 1.1 PB. Warm holds 11 monthly fulls (2.2 PB) and cold holds 6 yearly fulls (1.2 PB), so the total is about 4.5 PB, or about 5 PB per copy and about 10 PB across two regions. This is before dedup, so block-level dedup and incremental-forever chains are the headroom. The risk is that retained history dominates the bill, not daily change, so lifecycle rules matter more than backup speed.", "level": "senior" },
      { "question": "Why can't you just restore from backup to meet a 15 minute RTO?", "answer": "Rebuilding 500 TB in 15 minutes (900 seconds) needs 556 GB per second, and even the 200 TB compressed copy needs about 222 GB per second, which is far beyond any network or storage restore path. Even a single 25 TB Tier 1 restore in 5 minutes needs about 83 GB per second. So the RTO is met by promoting an already-replicated standby, and backups answer different questions: recover from deletion, corruption or ransomware, and rewind to an exact timestamp. The trade-off is cost, because a warm standby pays for idle capacity, and the failure mode is that a standby replicates bad writes, which is why we keep PITR backups as well.", "level": "staff" },
      { "question": "How does each tier replicate to the DR region, and what does each mode lose?", "answer": "Tier 1 replicates synchronously, so a commit is acknowledged only after the DR site confirms it and RPO is about 0, at the cost of one inter-region round trip per write and blocked writes if the DR link fails. Tier 2 replicates asynchronously, so RPO equals the replication lag at the instant of failure, and we alert when lag nears the RPO. Backups copy through S3 replication, which is also asynchronous, so the DR region's backup copy can trail by minutes. Tier 3 has no replica and relies on hourly backups copied to the DR region, which gives RPO 1 hour. Cross-region transfer is about 39 TB per day, or about 450 MB per second, which sets the link capacity.", "level": "senior" },
      { "question": "Walk through an automated failover for Tier 2 and what can go wrong.", "answer": "Probes run every 10 seconds from several vantage points, and three consecutive failures at T=30s declare the region down. Then on-call is paged (T=35s), the old primary is fenced (T=40s), the DR replica is promoted with pg_promote (T=45s), service discovery is updated (T=50s), the fleet scales to full capacity (T=55s), and DNS flips with a 60 second TTL (T=60s). Traffic flows by about T=120s, smoke tests pass by T=150s, and DR is declared active at T=180s, so the RTO is about 3 minutes. The key rule is to fence before promoting, because an old primary that returns would cause split-brain. Because the failed region cannot be reached, fencing must run from a control plane outside it, and a stalled step is why we require a human gate for Tier 3 only.", "level": "staff" },
      { "question": "How do you prevent split-brain, and how do you fail back afterwards?", "answer": "Combine fencing (revoke the old primary's credentials and block its endpoints before promotion), a witness node in a third region so that a partitioned region cannot promote itself with 2 of 3 agreeing, a 30 second leader lease that the primary must renew or stop writing, and epoch numbers on every write so storage rejects an older epoch. Failback is a planned event. Rebuild the old primary as a replica of the DR site (with pg_rewind if timelines diverged), verify row counts and checksums, then switch over in a maintenance window. It usually takes hours depending on the data to resync. Rushing it risks losing the transactions that the DR site accepted during the outage.", "level": "staff" },
      { "question": "How do you know the backups actually work?", "answer": "Test at three cadences. Weekly, an automated job restores a random recent backup (or sampled tables) into an isolated VPC, checks row counts within 0.1% and critical table checksums, runs smoke queries, times the restore against the RTO, and tears everything down. Monthly, a full PITR restore of one database to a chosen timestamp. Quarterly, a regional game day that fails a tier over with a real traffic shift. Each test updates last_restore_tested_at in the control plane, and an alert fires if any backup has gone unverified for longer than its interval. The failure mode this catches is silent corruption that only shows up during a real disaster.", "level": "senior" },
      { "question": "Ransomware gets admin access to production. What protects the backups, and why isn't RAID or replication enough?", "answer": "RAID, erasure coding and replication protect against hardware and site failures, and they copy a delete or an encryption within seconds, so they are not backups. We use S3 Object Lock in COMPLIANCE mode, which blocks deletion even by root until retention expires (at least 30 days, matching each tier), backups replicated into a separate AWS account, separate KMS keys, and a break-glass role with MFA for any deletion. The trade-off is that mistakes are expensive too, since a wrongly locked backup cannot be removed early. The failure to name is a compromised backup account, so access to it is tightly limited and monitored.", "level": "senior" },
      { "question": "A user invokes the right to erasure, but their data is in 7 years of immutable backups. What do you do?", "answer": "Use crypto-shredding. The application encrypts each user's sensitive fields with a per-user data key that is wrapped by a KMS key, so every backup contains ciphertext. On an erasure request we delete that user's key, and the data in all retained generations becomes unreadable without modifying a single backup object. The limit is that it covers only the encrypted fields, so identifying metadata must be encrypted or kept out of the backups. The trade-off is key management at scale, and the failure mode is deleting the wrong key or losing the key store itself, which is why key backups follow the same immutability rules.", "level": "staff" },
      { "question": "What breaks first when change volume grows 10x?", "answer": "The backup window breaks first. Change grows from 25 TB per day to 250 TB per day, so an hourly incremental holds about 10 TB raw and must finish in under an hour, which needs about 3 GB per second out of the source systems and competes with production IO. Mitigations are parallel backup streams, snapshot-based incrementals (EBS and similar snapshots are incremental by design), incremental-forever chains, and replica-based backups so production is not read. Alert when a backup takes more than 80% of its interval. The second problem is restore time, which grows with the chain length, so we add periodic synthetic fulls and keep re-measuring the restore against the RTO.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: Nightly backups", "description": "A nightly full backup to S3 with a manual restore runbook and no stated RPO or RTO.", "components": ["Nightly cron backup", "S3 storage", "Manual restore runbook"], "trigger": "A compliance audit requires stated RPO and RTO." },
      { "phase": "Phase 2: Tiered DR", "description": "Hourly incrementals, WAL archiving for PITR, per-tier replication, cross-region copies, and automated failover with fencing for Tier 1 and Tier 2.", "components": ["Incremental backup pipeline", "WAL archive", "Cross-region replication", "Automated failover", "Dedup storage"], "trigger": "Backup storage approaches 5 PB or a restore test fails." },
      { "phase": "Phase 3: Proven recoverability", "description": "Weekly, monthly and quarterly restore tests, Object Lock in a separate account, crypto-shredding, and lifecycle tiering from hot to warm to cold.", "components": ["Restore-test automation", "Object Lock account", "Chaos game days", "Lifecycle tiering", "Crypto-shredding"], "trigger": "A regulator or customer requires proof of recoverability." }
    ],
    "operational": {
      "slos": [
        { "metric": "Backup freshness", "target": "Every scheduled run succeeds or pages within 15 minutes of its deadline", "rationale": "A missed backup silently widens the RPO of the affected data." },
        { "metric": "RTO (Tier 1 services)", "target": "< 5 minutes", "rationale": "Only automated failover to a hot standby can meet it." },
        { "metric": "RPO (Tier 2 services)", "target": "About 1 minute normally, at most 1 hour", "rationale": "WAL archiving and async replication normally keep it near the lag, and hourly incrementals bound the worst case." },
        { "metric": "Restore test pass rate", "target": "100% of weekly, monthly and quarterly tests", "rationale": "A backup that fails a restore test is not a backup, so any failure is an incident." }
      ],
      "incidents": [
        { "scenario": "Backup corruption found by a restore test", "detection": "The weekly restore fails a checksum or row-count check.", "mitigation": "Fall back to the previous generation, find the source of corruption, and take a new backup from live data immediately." },
        { "scenario": "Regional failure requires full DR activation", "detection": "Probes from several vantage points fail for 30 seconds.", "mitigation": "Run the automated failover with fencing first, promote the DR replica, flip DNS, verify with smoke tests, and track data loss against each tier's RPO." },
        { "scenario": "Backup storage cost exceeds budget", "detection": "Storage growth outpaces the projection and the total approaches 8 PB.", "mitigation": "Enforce retention expiry, raise dedup and compression, and move warm data to a cheaper storage class." },
        { "scenario": "Ransomware encrypts production", "detection": "Mass object overwrites or an unexpected spike in change volume.", "mitigation": "Isolate affected systems, restore from the last clean locked backup using PITR, and rotate credentials and keys before reconnecting." }
      ],
      "costDrivers": ["Backup storage (about 5 PB per copy, 10 PB across two regions)", "Cross-region transfer (about 39 TB per day)", "Standby infrastructure for Tier 1 and Tier 2", "Restore-test and game-day compute"],
      "multiRegion": "Backups replicate to a second region by default (the 3-2-1 rule). Tier 1 and Tier 2 keep a standby in the DR region and promote it on failure, while Tier 3 restores from the DR region's backup copy. Restores read from the nearest healthy copy, and backup replication lag is monitored because it bounds the RPO of the last hour."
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
          <p>Start by asking the interviewer to define RPO (how much data we may lose) and RTO (how long we may be down), because every backup tier flows from those two numbers. Then confirm which data classes are critical (databases, object storage, configuration) and whether automated failover is in scope.</p>
          <ul>
            <li><strong>Full backups</strong>: a complete copy of every data source, weekly</li>
            <li><strong>Incremental backups</strong>: only the changes since the last backup, hourly</li>
            <li><strong>Point-in-time recovery (PITR)</strong>: restore a database to any second inside the retention window</li>
            <li><strong>Cross-region copies</strong>: backups and replicas in a geographically separate region</li>
            <li><strong>Backup scheduling and retention</strong>: configurable policies per data source, with automatic aging from hot to warm to cold storage</li>
            <li><strong>Restore testing</strong>: automated, periodic verification that backups really restore</li>
            <li><strong>RPO and RTO enforcement</strong>: per-tier targets with alerts when they are at risk</li>
            <li><strong>Disaster recovery runbook</strong>: automated failover to the DR region for the critical tiers</li>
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
          <p>RPO and RTO are the operational contract the interviewer will stress-test. A 1 minute RPO rules out nightly backups alone, and a 15 minute RTO rules out restoring from backup, so it pushes you toward a warm standby that is promoted rather than rebuilt.</p>
          <ul>
            <li><strong>RPO</strong>: about 0 for Tier 1, about 1 minute for Tier 2 (never more than 1 hour), and 1 hour for Tier 3</li>
            <li><strong>RTO</strong>: 5 minutes for Tier 1, 15 minutes for Tier 2, and 4 hours for Tier 3</li>
            <li><strong>Durability</strong>: 11 nines for backup objects, which comes from erasure-coded object storage and not from RAID on one machine. See <Link prefetch={false} href="/system-design/core-concepts/22-raid-and-durability-basics" className="content-internal-link">RAID &amp; Durability Basics</Link> for why disk-level redundancy is not a backup.</li>
            <li><strong>Consistency</strong>: a backup must represent one consistent point in time</li>
            <li><strong>Encryption</strong>: all backups encrypted, with keys managed in KMS</li>
            <li><strong>Compliance</strong>: retention per regulation, plus the right to erasure under GDPR</li>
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
          <p>Backup storage is often larger than production, so the retention arithmetic matters as much as the daily volume. The table assumes 500 TB of production data split into three tiers, and it counts compressed bytes for everything that is stored.</p>
          <CapacityTable rows={capacityRows} />
          <p>Two conclusions drive the design. First, the 556 GB per second needed to rebuild all 500 TB in 15 minutes is far beyond any realistic restore path, so a 15 minute RTO can only be met by promoting a replica, and backups serve a different purpose. Second, retention rather than daily change dominates storage, because only 1.1 PB of the 4.5 PB covers the last 30 days and the rest is long-term history, which is why the tiering policy is part of the design.</p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>Walk the diagram top-down. Production systems feed backup agents that take full and incremental snapshots and ship WAL. The copies land in object storage that is replicated to a second region, and a control plane schedules, monitors and tests it all. The DR region also holds a standby that can take over traffic.</p>
          <p>The DR strategy tiers map directly to cost. Backup and restore is the cheapest and its RTO is measured in hours, while a warm standby costs much more and reaches about 15 minutes. The table below shows these trade-offs before we go deeper into PITR.</p>
          <p>Cross-region copies are non-negotiable for Tier 1 and Tier 2 data, because a regional disaster that also destroys the same-region backups defeats the purpose of disaster recovery.</p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Ask for RPO and RTO per service tier before drawing components. Payments at RPO 0 require synchronous replication, whereas analytics at RPO 1 hour can live on hourly incrementals.</p>
          </div>
          <section>
            <h3>DR Strategy Tiers</h3>
            <p>These four strategies are the standard ladder from the AWS disaster recovery guidance. The figures are planning anchors that we confirm in drills, and one product can mix strategies across its tiers.</p>
            <ContentTable headers={["Strategy", "RPO", "RTO", "Cost", "Description"]} rows={[
              { Strategy: "Backup & Restore", RPO: "Hours", RTO: "Hours", Cost: "$", Description: "Restore from S3 on demand" },
              { Strategy: "Pilot Light", RPO: "Minutes", RTO: "30 min", Cost: "$$", Description: "Minimal infra, scale on failover" },
              { Strategy: "Warm Standby", RPO: "Seconds", RTO: "15 min", Cost: "$$$", Description: "Reduced capacity, always running" },
              { Strategy: "Active-Active", RPO: "0", RTO: "~0", Cost: "$$$$", Description: "Both regions serve traffic" },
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
          <p>Point-in-time recovery is the core deep dive, because it turns a base backup plus a log stream into second-level precision. Pair it with a consistency guarantee so that the restored data is trustworthy.</p>
          <section>
            <h3>PITR (Point-in-Time Recovery) for PostgreSQL</h3>
            <p>Base backups combine with continuous write-ahead log (WAL) archiving to give second-level recovery without storing every intermediate state. For the log mechanics, see <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">Write-Ahead Logging (WAL)</Link>.</p>
            <p>Base backups are taken with <code>pg_basebackup</code> while WAL segments are archived to S3 continuously. Setting <code>archive_timeout</code> to 60 seconds forces a segment switch at least once a minute, so even an idle database ships its log, and the archived loss window stays near 1 minute. To restore, the system deploys the latest base backup taken before the target time and replays WAL segments up to the exact transaction timestamp.</p>
          </section>

          <section>
            <h3>Backup Consistency</h3>
            <p>Consistency decides whether a restore is trustworthy. Crash-consistent snapshots are fast but need WAL replay on restore, while application-quiesced backups are slower but start clean.</p>
            <p>The options range from database-native dumps and filesystem snapshots (such as LVM) to cloud block-volume snapshots and application-level write quiescing. Across several databases, a coordinated snapshot is rarely free, so we usually accept a small inconsistency window and reconcile it after the restore.</p>
          </section>

          <section>
            <h3>Backup Layout (S3)</h3>
            <p>The S3 key layout shapes restore throughput and lifecycle tiering. Hot backups stay on fast storage for quick restores, and older generations move to cold classes for compliance retention. Lifecycle rules do the moving, which fits S3&apos;s 30 day minimum before a transition to Standard-IA.</p>
            <CodeBlock language="text" code={`s3://backups/
+-- postgresql/
|   +-- 2026-03-14/
|   |   +-- full/base.tar.gz.enc           (weekly full backup)
|   |   +-- wal/000000010000001A000000FF   (continuous WAL archive)
|   |   +-- manifest.json
+-- cassandra/
|   +-- keyspace_orders/sstable-*.gz
+-- redis/
|   +-- rdb-snapshot.rdb.enc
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
          <p>The backup control-plane APIs are operator-facing rather than user-facing. They govern triggers, statuses, restores and manual failovers. Restoration is a rehearsed operation and not a casual one-click task, so the restore and failover calls require an authorized operator and write an audit record.</p>
          <section>
            <CodeBlock language="http" code={`POST /api/backups/trigger        -> Trigger manual backup {source, type}
GET  /api/backups                -> List backups with status
GET  /api/backups/{id}/status    -> Backup job status
POST /api/restore                -> Initiate restore {backup_id, target, restore_point}
POST /api/dr/failover            -> Initiate DR failover (manual trigger)
GET  /api/dr/status              -> DR region health, replication lag`} />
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
            <p>The control plane records every backup and restore, so that it can prove RPO compliance, enforce retention and show when each backup was last verified by a real restore.</p>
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
            <h3>Which Layer Protects Against What</h3>
            <p>Durability comes in layers, and each layer covers a different failure. Candidates often stop at RAID or replication, but neither protects against a deleted table or ransomware. Only an independent, immutable backup does.</p>
            <ContentTable headers={["Layer", "Protects against", "Does not protect against"]} rows={[
              { Layer: "RAID or erasure coding", "Protects against": "A failed disk or a failed node inside a data center", "Does not protect against": "Deletes, corruption, ransomware and a lost site" },
              { Layer: "Synchronous replica in another zone", "Protects against": "A failed machine or zone with no data loss", "Does not protect against": "Bad writes, which replicate instantly" },
              { Layer: "Asynchronous cross-region replica", "Protects against": "A lost region, with RPO equal to replication lag", "Does not protect against": "Bad writes and corruption, which also replicate" },
              { Layer: "Immutable, versioned backups with PITR", "Protects against": "Deletes, corruption and ransomware, back to an exact second", "Does not protect against": "Fast failover, because restore takes hours" },
            ]} />
            <p>For the mechanics, see <Link prefetch={false} href="/system-design/core-concepts/22-raid-and-durability-basics" className="content-internal-link">RAID &amp; Durability Basics</Link>, which explains why object stores use erasure coding instead of mirroring, and <Link prefetch={false} href="/system-design/problems/87-blob-storage-s3" className="content-internal-link">Blob Storage (S3)</Link> for how that gives 11 nines on the backup objects themselves. For leader promotion, see <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Replication, Failover, &amp; Leader Election</Link>, and for the regional picture see <Link prefetch={false} href="/system-design/core-concepts/38-multi-region-and-disaster-recovery" className="content-internal-link">Multi-Region Architecture and Disaster Recovery</Link>.</p>
          </section>

          <section>
            <h3>Automated Failover Runbook</h3>
            <p>This timeline is the RTO budget for Tier 1 and Tier 2 with a warm standby. It lasts about 3 minutes, and the worst delay is DNS clients that cache the old record.</p>
            <p><strong>Detection</strong>: probes run every 10 s from several vantage points; 3 consecutive failures mean the region is down. T=0 is the first failed probe.</p>
            <ContentTable
              headers={["Time", "Automated failover step"]}
              rows={[
                { time: "T=0s", step: "First failed health probe (Route 53 fast health check, 10 s interval)" },
                { time: "T=30s", step: "Third consecutive failure: declare the primary region down" },
                { time: "T=35s", step: "Page on-call (PagerDuty) and post to the incident channel" },
                { time: "T=40s", step: "Fence the old primary: revoke its credentials and block its endpoints from the control plane, which lives outside the failed region" },
                { time: "T=45s", step: "Promote the DR PostgreSQL replica to primary (pg_promote(), usually seconds)" },
                { time: "T=50s", step: "Update service discovery (Consul or etcd) to the DR endpoints" },
                { time: "T=55s", step: "Scale DR auto-scaling groups to full capacity (continues in the background)" },
                { time: "T=60s", step: "DNS failover: Route 53 switches records to the DR region, TTL 60 s" },
                { time: "T=120s", step: "Clients have re-resolved, traffic is flowing to the DR region" },
                { time: "T=150s", step: "Run smoke tests" },
                { time: "T=180s", step: "Declare DR active" },
              ]}
            />
            <p><strong>Total RTO</strong>: about 3 minutes automated, versus 30 minutes or more with a human in the loop.</p>
            <p><strong>CRITICAL</strong>: fence the old primary BEFORE promoting the DR replica. If the old primary comes back online, you have two writers (split-brain) and corrupt data.</p>
          </section>

          <section>
            <h3>Restore Testing</h3>
            <p>A backup that has never been restored is only a hope. We test at three cadences so that each failure mode is covered: weekly automated checks, monthly PITR restores, and quarterly regional game days.</p>
            <blockquote><p>&quot;A backup that has never been tested is not a backup&quot;</p></blockquote>
            <FlowList ordered={false} items={[
              { title: "Weekly, automated.", children: "Restore a random recent backup (sampled tables or one shard)." },
              { title: "Monthly.", children: "Restore one full database to a chosen timestamp using PITR and time it." },
              { title: "Quarterly.", children: "Run a regional game day: fail a tier over to the DR region with traffic shift." },
            ]} />
            <p>Each automated restore test follows this sequence:</p>
            <FlowList items={[
              { title: "Pick a random recent backup generation.", children: "Select the generation to verify." },
              { title: "Restore into an isolated environment.", children: "Use a separate VPC." },
              { title: "Run validation checks.", children: "Verify that row counts match the source at the restore point (within 0.1%), checksums of critical tables match, and the application can connect and run its smoke queries. Measure actual restore time against the RTO target." },
              { title: "Report the result.", children: "Update a dashboard and alert on any failure." },
              { title: "Tear down the isolated environment.", children: "Remove the temporary restore infrastructure." },
            ]} />
          </section>

          <section>
            <h3>Immutable Backups (Ransomware Protection)</h3>
            <p>Ransomware that gets admin access will try to delete or encrypt backups first, so backups need protection that even an administrator cannot lift.</p>
            <p><strong>Solution</strong>: S3 Object Lock (WORM: write once, read many) in COMPLIANCE mode. No user can delete or overwrite a locked version, including the root user, until its retention date passes. Retention is at least 30 days and matches each generation&apos;s tier (1 year warm, 7 years cold).</p>
            <ul>
              <li><strong>Cross-account replication</strong>: backups copied to a separate AWS account</li>
              <li><strong>Break-glass access</strong>: deleting anything in the backup account needs a separate role with MFA</li>
              <li><strong>Separate KMS keys</strong>: backup encryption keys live in the backup account, not production</li>
              <li><strong>Versioning</strong>: an overwrite creates a new version and keeps the old one</li>
            </ul>
          </section>

          <section>
            <h3>Crypto-Shredding (GDPR Right to Erasure from Backups)</h3>
            <p>Immutable backups cannot be edited, so erasure requests are met by destroying the key instead of rewriting the backups.</p>
            <p><strong>Problem</strong>: a user requests deletion, but their data sits in every retained backup (up to 7 years of generations) that we are not allowed to modify.</p>
            <FlowList items={[
              { title: "Encrypt per user.", children: "The application encrypts each user's sensitive fields with a per-user data key, itself wrapped by a KMS key. Backups therefore contain ciphertext." },
              { title: "Delete the key on a deletion request.", children: "Delete that user's data key." },
              { title: "Leave the backup bytes unreadable.", children: "The bytes still exist but cannot be decrypted." },
              { title: "Erase without modifying backups.", children: "The data is effectively erased without modifying any backup." },
              { title: "Satisfy both requirements.", children: "Immutable backups and the right to erasure are both satisfied." },
            ]} />
            <p><strong>Limit</strong>: this protects only fields encrypted under the per-user key. Keep metadata that could identify the user out of those backups or encrypt it too.</p>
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
            <li><strong>Cost optimization</strong>: compression, block-level dedup and lifecycle policies keep the retained history near 5 PB and not several times that</li>
            <li><strong>Chaos engineering</strong>: run regular failover game days to find the steps that only work on paper</li>
            <li><strong>Multi-database consistency</strong>: use a coordinated snapshot across systems, or accept a small inconsistency window and document it</li>
            <li><strong>Backup bandwidth</strong>: use incrementals, local snapshots and asynchronous replication, so production disks are not saturated</li>
            <li><strong>Monitoring</strong>: track backup success rate, size trends, replication lag and the date of the last successful restore test</li>
          </ul>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip the arch50 and arch75 depth unless the interviewer pushes for staff level.</p>
                <ul className="minute-cut-list">
                  <li>RPO and RTO per tier (8 min)</li>
                  <li>Full weekly, hourly incremental, and WAL for PITR (9 min)</li>
                  <li>3-2-1 rule, immutability and restore tests (8 min)</li>
                </ul>
              </li>
              <li>Start by defining RPO (maximum acceptable data loss) and RTO (maximum acceptable downtime), because every architectural choice flows from these two numbers.</li>
              <li>Apply the 3-2-1 rule (3 copies, 2 media types, 1 offsite). Immutable, object-locked backups in a separate account protect against ransomware that encrypts live systems.</li>
              <li>Schedule a weekly full, hourly incrementals and continuous WAL archiving for point-in-time recovery.</li>
              <li>Meet the 15 minute RTO by promoting a warm standby with a documented runbook. State that backups cannot meet it, because 500 TB in 15 minutes needs 556 GB per second.</li>
              <li>Restore tests are non-negotiable, because a backup never tested is a backup you cannot trust during an outage.</li>
              <li>Use crypto-shredding for GDPR. Encrypt sensitive data with per-user keys and destroy the key on an erasure request, which makes every retained backup unreadable without rewriting it.</li>
              <li>Common pitfall: backing up without ever doing a full restore test, and discovering corrupted or incomplete backups only during a real disaster.</li>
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
            <p>RPO is set by how data is copied, and RTO is set by how much infrastructure is waiting. Each step down in either one costs more, so we choose the cheapest option that meets each tier.</p>
            <ContentTable
              headers={["Tier and RPO", "Mechanism", "Cost, behavior and use"]}
              rows={[
                { tier: "Tier 1: RPO 0 (zero data loss)", mechanism: "Synchronous replication to the DR site. The primary WAITS for the DR site to confirm each write", behavior: "One inter-region round trip per write, roughly 20 to 100 ms by distance. Use for financial transactions, ledgers, payment data. If the DR site is unreachable, writes block or you degrade to async and lose the RPO promise" },
                { tier: "Tier 2: RPO about 1 minute", mechanism: "Asynchronous replication plus WAL archiving (archive_timeout = 60 s)", behavior: "No added write latency, but RPO equals the replication lag at the moment of failure. Alert when lag nears the RPO. In the worst case, when the replica and the WAL stream are lost together, the hourly incrementals cap the loss at 1 hour. Use for e-commerce orders, user data" },
                { tier: "Tier 3: RPO 1 hour", mechanism: "Hourly incremental backups copied to the DR region, with no replication", behavior: "The cheapest approach. Use for analytics and other rebuildable data" },
              ]}
            />
            <ContentTable
              caption="RTO and cost"
              headers={["Target RTO", "Strategy and infrastructure cost"]}
              rows={[
                { rto: "Hours", strategy: "Backup and restore. Pay for storage only" },
                { rto: "About 15 to 30 minutes", strategy: "Pilot light or warm standby. Pay for always-on replicas and a reduced fleet" },
                { rto: "Seconds", strategy: "Active-active. Pay for full capacity in two or more regions" },
              ]}
            />
            <p>Each step down in RTO multiplies the infrastructure bill, so assign tiers instead of giving everything the strongest option.</p>
          </section>

          <section>
            <h3>Split-Brain Prevention During Failover</h3>
            <p>Split-brain means two nodes both believe they are the primary and accept writes. Several mechanisms exist, and a robust design uses more than one.</p>
            <FlowList items={[
              { title: "Fencing (STONITH, Shoot The Other Node In The Head).", children: "Before promoting the DR site, revoke the old primary's credentials, block its traffic, and shut its database down if reachable. Only AFTER fencing succeeds, promote the DR site." },
              { title: "Witness and quorum.", children: "Deploy a witness node in a third region. Failover needs 2 of 3 to agree, so a region that is merely partitioned from the others cannot promote itself." },
              { title: "Lease-based leadership.", children: "The primary holds a lease in a distributed lock that expires after 30 seconds. If the primary cannot renew it, it must stop accepting writes, so promotion is safe." },
              { title: "Epoch-based writes.", children: "Every write carries an epoch number. On failover the new primary increments the epoch, and storage rejects writes carrying an older epoch." },
            ]} />
          </section>

          <section>
            <h3>Failback: Returning to Primary After DR</h3>
            <p>Failback is a planned event and not an emergency. First rebuild the old primary as a replica of the DR site, using <code>pg_rewind</code> when timelines diverged or a fresh base backup if not. Then validate integrity through row counts and checksums, and execute a planned switchover in a maintenance window. Finally, keep monitoring closely after the switch. The duration depends on the data volume to resync and typically takes hours. Rushing failback without full synchronization risks losing the transactions that the DR site accepted during the outage.</p>
          </section>

          <section>
            <h3>Active-Active Multi-Region</h3>
            <p>Active-active removes the cutover, but every region now accepts writes, so concurrent updates need a conflict rule.</p>
            <p>Instead of active-passive, run BOTH regions as active simultaneously. This is hard because concurrent writes require conflict resolution: last-write-wins (LWW), application-level merge, CRDTs, or region-owned data. Referential integrity also requires routing a user and all related entities to the same region.</p>
            <ContentTable
              headers={["When active-active makes sense", "When active-passive is better"]}
              rows={[
                { active: "Read-heavy workloads (global CDN-like caching)", passive: "Strong consistency required (financial, inventory)" },
                { active: "Partitionable data (each user assigned a home region)", passive: "Complex transactions spanning multiple entities" },
                { active: "CRDT-compatible operations (counters, sets, append-only logs)", passive: "Write-heavy workloads" },
                { active: "", passive: "Simpler operations" },
              ]}
            />
          </section>
        </div>
      ),
    },
  ],
};
