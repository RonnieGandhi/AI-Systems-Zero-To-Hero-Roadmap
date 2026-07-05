import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Alerts / day (normal)", calculation: "Given (steady-state operations)", value: "10,000" },
  { metric: "Alerts / sec (avg)", calculation: "10,000 ÷ 86400", value: "~0.12" },
  { metric: "Alerts / sec (cascade peak)", calculation: "100K alerts/min ÷ 60, before grouping", value: "~1,667 (ungrouped); effective pages << 1/sec after dedup" },
  { metric: "Active On-Call Schedules", calculation: "Derived", value: "50,000 teams" },
  { metric: "Notifications / day", calculation: "10K alerts × ~2.5 channels avg", value: "~25,000" },
  { metric: "Escalations / day", calculation: "~5% of alerts reach L1+", value: "~500" },
];

const timerComparisonHeaders = ["Approach", "Precision", "Durability", "DB Load", "Complexity"];
const timerComparisonRows = [
  { "Approach": "Redis Sorted Set ⭐", "Precision": "Sub-second", "Durability": "Volatile (mitigated via AOF/Snapshotting)", "DB Load": "Extremely Low", "Complexity": "Low" },
  { "Approach": "Database Polling", "Precision": "Low (bounded by polling frequency)", "Durability": "High", "DB Load": "High (frequent sequential queries)", "Complexity": "Low" },
  { "Approach": "Kafka Delayed Messages", "Precision": "Low (requires bucketed queues)", "Durability": "High", "DB Load": "None", "Complexity": "High" }
];

const timelineCode = `Alert received for team "backend-infra":
Escalation Policy Definition:
  Level 0: Primary on-call (Alice) — notify via push + SMS. Wait 5 min.
  Level 1: Secondary on-call (Bob) — notify via push + SMS + phone call. Wait 10 min.
  Level 2: Engineering Manager (Carol) — notify via phone call. Wait 15 min.
  Level 3: VP of Engineering (Dave) — notify via phone call + SMS.

Escalation Execution Timeline:
  T=0:00  Alert Ingested → Dispatch alerts to Alice (Push + SMS)
  T=5:00  No ACK received from Alice → Escalate to Level 1 → Dispatch to Bob (Push + SMS + Call)
  T=15:00 No ACK received from Bob → Escalate to Level 2 → Dispatch to Carol (Phone Call)
  T=30:00 No ACK received from Carol → Escalate to Level 3 → Dispatch to Dave (Phone Call + SMS)

Stop Condition:
  If any engineer acknowledges (ACK) at any point, the escalation timer is immediately terminated.`;

const redisTimerCode = `Redis Sorted Set: ZADD escalation_timers {fire_epoch_timestamp} {alert_id}:{level}

Worker execution loop (polling every 10 seconds):
  # Fetch all timers that are due
  due_timers = ZRANGEBYSCORE escalation_timers 0 {current_epoch_time}
  
  for each timer in due_timers:
      trigger_escalation(timer.alert_id, timer.level)
      ZREM escalation_timers timer
      
      if has_next_escalation_level(timer.alert_id):
          next_lvl = get_next_level(timer.alert_id)
          timeout = get_level_timeout(timer.alert_id, next_lvl)
          ZADD escalation_timers {now + timeout} {timer.alert_id}:{next_lvl}`;

const groupingExplanation = `Without grouping: On-call engineer receives 500 pages → alarm fatigue → ignores alerts.

With Grouping Architecture:
- Collect alerts in sliding windows (e.g., 5 minutes).
- Group by shared attributes: service, alert_name, or custom labels.
- Outcome: A single consolidated Incident ticket:
  "DB connection timeout (503 occurrences across 50 downstream microservices)"
- Action: The engineer receives 1 notification page; acknowledging it silences all related alerts.`;

const ingestApiCode = `POST /api/v1/alerts
Content-Type: application/json
Authorization: Bearer <integration_token>

{
  "source": "prometheus",
  "alert_name": "HighCPUUsage",
  "severity": "critical",
  "service": "payment-service",
  "labels": {
    "env": "production",
    "cluster": "us-east-1"
  },
  "description": "CPU usage > 90% for 5 consecutive minutes",
  "dedup_key": "high_cpu_payment_us_east"
}

Response: 202 Accepted
{
  "alert_id": "8a219b1b-640a-4289-9812-42171542fca1",
  "status": "triggered"
}`;

const ackApiCode = `POST /api/v1/alerts/8a219b1b-640a-4289-9812-42171542fca1/acknowledge
Content-Type: application/json

{
  "acknowledged_by": "alice@company.com"
}

Response: 200 OK
{
  "alert_id": "8a219b1b-640a-4289-9812-42171542fca1",
  "status": "acknowledged",
  "acknowledged_at": "2026-03-14T10:05:12Z"
}`;

const scheduleApiCode = `GET /api/v1/schedules/team-backend-infra/on-call?at=2026-03-14T10:00:00Z

Response: 200 OK
{
  "team_id": "team-backend-infra",
  "primary": {
    "user_id": "user-881",
    "email": "alice@company.com",
    "phone": "+15550199"
  },
  "secondary": {
    "user_id": "user-902",
    "email": "bob@company.com",
    "phone": "+15550212"
  }
}`;

const databaseSchemaCode = `-- Primary alerts store
CREATE TABLE alerts (
    alert_id         UUID PRIMARY KEY,
    dedup_key        VARCHAR(256) NOT NULL,
    alert_name       VARCHAR(256) NOT NULL,
    severity         VARCHAR(20) NOT NULL,
    service          VARCHAR(128) NOT NULL,
    labels           JSONB,
    description      TEXT,
    status           VARCHAR(20) DEFAULT 'triggered', -- triggered, acknowledged, resolved
    escalation_level INT DEFAULT 0,
    team_id          UUID NOT NULL,
    acknowledged_by  VARCHAR(256),
    acknowledged_at  TIMESTAMP,
    resolved_at      TIMESTAMP,
    created_at       TIMESTAMP DEFAULT NOW()
);
-- Enforce single active alert per unique dedup_key (partial unique index)
CREATE UNIQUE INDEX idx_alerts_active_dedup ON alerts(dedup_key) WHERE status != 'resolved';
CREATE INDEX idx_alerts_status ON alerts(status) WHERE status = 'triggered';

-- Escalation Policy configuration table
CREATE TABLE escalation_policies (
    policy_id        UUID PRIMARY KEY,
    team_id          UUID NOT NULL,
    levels           JSONB NOT NULL  -- [{level: 0, wait_min: 5, channels: ["push", "sms"]}, ...]
);

-- Rotation Schedules table
CREATE TABLE on_call_schedules (
    schedule_id      UUID PRIMARY KEY,
    team_id          UUID NOT NULL,
    rotation_type    VARCHAR(20) NOT NULL, -- weekly, daily, custom
    participants     JSONB NOT NULL,       -- [{user_id: "usr-1", start: "timestamp", end: "timestamp"}]
    timezone         VARCHAR(64) DEFAULT 'UTC'
);`;

const ackRaceCode = `Alice (primary) and Bob (secondary) both receive notifications.
Alice clicks ACK at T=5:00.000. Bob clicks ACK at T=5:00.050.

Atomic CAS Query Execution:
  UPDATE alerts 
  SET status = 'acknowledged', acknowledged_by = 'alice', acknowledged_at = NOW()
  WHERE alert_id = 'alert-9912' AND status = 'triggered';

Results:
- Alice's Query: Finds status = 'triggered' → Updates database. rows_affected = 1. Success!
- Bob's Query: status is now 'acknowledged' → Query matches 0 rows. rows_affected = 0.
  - Return friendly error: "Alert already acknowledged by Alice".
  - Cancel any remaining escalation timers.`;

const alertStormCode = `Mitigation Hierarchy:
1. Ingestion Deduplication:
   - Calculate a hash (dedup_key) from alert name + service + labels.
   - If an active alert exists with that key, discard/merge the payload, incrementing the counter instead of generating new pages.

2. Sliding-Window Grouping:
   - Window related alerts within 5 minutes into single consolidated incidents.

3. Downstream Correlation Engines:
   - Map dependencies (e.g. if the physical database is down, suppress downstream connection failure alarms).

4. Strict Personal Rate Limiting:
   - Cap paging frequency to max 10 pages per hour per responder.
   - Exceeded counts queue into hourly digest summaries (excluding P0 blockages).`;

const scheduleGapCode = `Alice's shift ends Saturday 18:00. Bob's shift starts Sunday 09:00.
An alert fires Saturday 23:00. Who gets paged?

Pre-emptive Health Checks:
- Run background cron jobs daily to scan all team schedules for gaps 7 days out.
- Alert administrators if schedule gaps are identified.

Active Escalation Resolution Rules:
1. Fallback to Secondary: Try paging the secondary on-call directly.
2. Fallback to Team Lead: Escalate to the team's designated Engineering Manager.
3. VP Emergency: Root escalation escalates to the VP of Engineering as a safety net.
4. Alerts MUST be delivered; ignoring them is not permitted.`;

const twilioVoiceExplanation = `Push notifications and SMS texts are easily ignored or suppressed by "Do Not Disturb" profiles. 
Voice calls force audible phone rings on most modern devices.

Twilio Interactive Voice Response (IVR) Implementation:
1. Ingest alert → triggering Twilio REST API voice call.
2. Twilio establishes a connection and streams synthesized Text-to-Speech (TTS):
   "Alert: payment-service CPU usage exceeded 90%. 
    Press 1 to acknowledge this alert. Press 2 to escalate to the secondary responder."
3. User interaction captures DTMF tones:
   - User presses 1 → triggers Twilio webhook payload → updates DB using atomic CAS → terminates timer.
   - User hangs up or presses 2 → triggers immediate escalation, paging secondary.
4. Call Failure Recovery:
   - If the call hits busy signals or fails, retry within 60 seconds.
   - Max 3 call attempts per escalation level.`;

const overrideExplanation = `Alice is on-call but has a doctor's appointment Tuesday 14:00 to 16:00. She swaps coverage with Bob.

System Data Architecture:
- on_call_schedules: Base rotations (weekly/daily).
- schedule_overrides: Table containing override records:
  { user: "bob", start: "Tuesday 14:00", end: "Tuesday 16:00", covers_for: "alice" }

Resolution Hierarchy:
1. Check schedule_overrides for active overrides matching current timestamp (highest priority).
2. If none, check the primary rotation schedules.
3. Fall back to designated managers if both paths are empty.`;

const fiveNinesExplanation = `Target: 99.999% Availability (No more than 5 minutes of downtime per calendar year).

Architectural Path to Five Nines:
1. Active-Active Cross-Region Deployment:
   - Replicate primary database clusters synchronously across regions (e.g., us-east-1 and eu-west-1).
   - If a regional infrastructure failure occurs, Route53 dns queries failover traffic automatically.

2. Provider Redundancy (No Single Point of Failure):
   - Push APIs: Support both Apple APNs and Google FCM pipelines.
   - SMS Gateways: Route through Twilio, fallback to MessageBird or Sinch if Twilio suffers latency.
   - Voice Calls: Route calls through Twilio, falling back to Vonage / Nexmo.

3. Chaos Engineering:
   - Regularly execute automated tests cutting regional data links, dropping primary database writes, or simulating complete Twilio API blackouts to confirm flawless fallback routing.`;



const kafkaEventDesign = `Topic: alert-events
  Partitions: 32
  Partition key: service_name (groups related alerts for correlation)
  Retention: 7 days
  Replication factor: 3, min.insync.replicas: 2

Producer: Alert Ingestion Service after PostgreSQL persist
  Event: { alert_id, dedup_key, severity, service, labels, status: "triggered", source, timestamp }

Consumer groups:
  1. alert-grouper — merge duplicates within 5-min window by alert_name + labels
  2. alert-router — lookup on-call schedule, route to escalation engine
  3. analytics — sink to ClickHouse (MTTA, MTTR, alert volume)

Sync path: webhook → normalize → dedup (Redis SETNX) → PostgreSQL → publish → 202
Async path: grouper → router → escalation timers (Redis ZSET) → notification router
DLQ: alert-events-dlq after 3 retries; alert when consumer lag > 30s`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "37-oncall-escalation-system",
    category: "observability-devops",
  difficulty: "medium",
  companies: ["PagerDuty","Atlassian","Microsoft","Google"],
  relatedConcepts: ["17-message-queues-fundamentals","29-observability-and-distributed-tracing","25-circuit-breaker-retries-and-bulkheads","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "37-oncall-escalation-system",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Alert ingestion → dedup/group → route to on-call schedule → multi-channel notify → ACK timeout → escalate. Mirror Datadog/Alertmanager notification separation.",
    "arch50": "Add schedule overrides, maintenance silences, incident correlation, and durable notification queue.",
    "arch75": "Staff: 100K alerts/min during cascading outage, dedup state machine, and never page on monitoring-system-down."
  },
  "preamble": {
    "prompt": "Design an on-call escalation system like PagerDuty. Ingest alerts from monitoring systems, route to the right on-call engineer via schedules and escalation policies, notify across channels, and escalate if unacknowledged.",
    "clarifyingQuestions": [
      {
        "question": "Alert volume — normal vs cascading outage peak?",
        "why": "100K alerts/min during site-wide incident drives grouping/dedup — can't page per alert."
      },
      {
        "question": "ACK timeout and escalation chain depth?",
        "why": "5 min primary → 5 min secondary → manager is standard; drives state machine timers."
      },
      {
        "question": "Notification channels and delivery guarantees?",
        "why": "SMS/voice/push have different latency; need durable queue if Slack API fails."
      },
      {
        "question": "Schedule complexity — weekly rotation, overrides, follow-the-sun?",
        "why": "Timezone/DST edge cases break naive cron schedules."
      }
    ],
    "inScope": [
      "Escalation policy state machine",
      "Schedule management",
      "Acknowledgment timeout",
      "Multi-channel alert",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Full incident management war-room UI",
      "Building PagerDuty from scratch vs integrating",
      "Log search and trace analysis (#41, #33)"
    ],
    "assumptions": [
      "10K alerts/day normal; 100K alerts/min during cascading outage",
      "99.999% availability for paging path — if alerting is down, incidents go unnoticed",
      "Alert delivery to device within 30 seconds",
      "Dedup window 5 min per incident+severity"
    ]
  },
  "probes": [
    {
      "question": "How does the escalation policy state machine work?",
      "answer": "Alert arrives with service, severity, labels. Match escalation policy (service=checkout → policy P1). States: TRIGGERED → NOTIFIED_PRIMARY → (ACK within 5min?) → ACKNOWLEDGED | ESCALATED_SECONDARY → ... → RESOLVED. Each transition persisted with timestamp for incident timeline. Unacked at T+5min: notify next person in chain via all channels. Severity maps to SLA: P1 = phone call + SMS, P3 = Slack only. Idempotent: same alert fingerprint within 5 min → update existing incident, don't re-page.",
      "level": "senior"
    },
    {
      "question": "How do on-call schedules handle rotations and overrides?",
      "answer": "Schedule = layers of rotations (primary weekly, secondary daily). Store as PostgreSQL: schedule_id, user_id, start_at, end_at, layer. Query 'who is on-call now?' = SELECT user WHERE now() BETWEEN start AND end ORDER BY layer. Overrides: vacation entry replaces rotation for date range. DST: store UTC, display local; use timezone-aware library (never manual offset). Follow-the-sun: three 8-hour layers across regions. Cache current on-call in Redis (TTL 60s) — hot path on every alert.",
      "level": "senior"
    },
    {
      "question": "ACK timeout — what if engineer's phone is on silent?",
      "answer": "Multi-channel waterfall: push → SMS at T+30s → voice call at T+2min if unacked. Each channel has delivery webhook (Twilio callback). Escalation timer starts at first successful delivery, not alert creation. Engineer ACKs via app, SMS reply, or phone keypress. If primary unacked at T+5min: escalate to secondary without resolving primary incident. Snooze: ACK with 1-hour snooze suppresses re-notify unless condition worsens.",
      "level": "senior"
    },
    {
      "question": "How do you prevent 100 pages for one cascading outage?",
      "answer": "Grouping: alerts with same cluster+alertname within 30s window → one incident. Dedup state: incident is FIRING or RESOLVED — only notify on FIRING transition, not every evaluation cycle. Suppression: maintenance window mutes matching alerts. Dependency-aware: if load balancer is down, suppress alerts from all backends behind it. Rate limit: max 1 page per engineer per 5 min unless P1 critical.",
      "level": "staff"
    },
    {
      "question": "Why separate alert evaluation from notification delivery?",
      "answer": "HI/Datadog pattern: evaluator determines condition breached; Notification Service handles delivery, grouping, dedup, silencing. If Slack API is down during incident, alerts queue in Kafka — retry with backoff — never drop. Evaluator can be polling (Prometheus every 1 min); notifier must be durable. Monitoring the monitor: external heartbeat checks paging path; never use same system to alert on itself.",
      "level": "staff"
    },
    {
      "question": "What breaks first at 10× alert volume?",
      "answer": "Notification provider rate limits (Twilio SMS, FCM push) and dedup store write QPS. Ungrouped alerts create notification storm. Fix: aggressive grouping before notify; queue notifications with backpressure; pre-provision higher Twilio throughput; circuit breaker per channel with failover.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Basic paging",
      "description": "Webhook ingest → lookup static on-call → send Slack + email. Manual ACK in UI. No dedup — works for one team.",
      "components": [
        "Webhook API",
        "Static schedule",
        "Slack integration",
        "PostgreSQL incidents"
      ],
      "trigger": "Cascading outage pages every engineer 50 times"
    },
    {
      "phase": "Phase 2 — Escalation + multi-channel",
      "description": "Escalation policies with timers. SMS/voice via Twilio. Dedup/grouping service. Schedule rotations with overrides. Kafka notification queue.",
      "components": [
        "Escalation state machine",
        "Twilio SMS/voice",
        "Dedup/grouping",
        "Rotation schedules",
        "Kafka notify queue"
      ],
      "trigger": "99.999% availability requirement; need multi-region failover"
    },
    {
      "phase": "Phase 3 — Enterprise on-call platform",
      "description": "100K alerts/min ingestion with correlation. Maintenance silences. Follow-the-sun schedules. External heartbeat for paging path health. Multi-region active-passive.",
      "components": [
        "Alert correlation",
        "Silence API",
        "Global schedules",
        "External heartbeat",
        "Multi-region DR"
      ],
      "trigger": "Acquisition integrates 50 teams with different escalation policies"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Alert ingest to first notification",
        "target": "< 30 sec p99",
        "rationale": "On-call engineer must know quickly — includes queue + provider delivery"
      },
      {
        "metric": "Paging path availability",
        "target": "99.999%",
        "rationale": "If paging is down during outage, complete blind spot"
      },
      {
        "metric": "Dedup correctness",
        "target": "100%",
        "rationale": "Duplicate pages erode trust; missed pages are worse"
      },
      {
        "metric": "Schedule lookup p99",
        "target": "< 10ms",
        "rationale": "Every alert hits schedule resolution — cache in Redis"
      }
    ],
    "incidents": [
      {
        "scenario": "Twilio outage — SMS/voice fail",
        "detection": "Delivery webhook failure rate > 50%",
        "mitigation": "Failover to push + email; queue retries; status page; manual bridge line"
      },
      {
        "scenario": "Cascading alert storm — 100K alerts/min",
        "detection": "Ingest rate 1000× baseline; notification queue depth growing",
        "mitigation": "Enable aggressive grouping; widen dedup window; suppress dependent alerts"
      },
      {
        "scenario": "Wrong person paged — schedule bug",
        "detection": "ACK from unexpected user; DST transition correlation",
        "mitigation": "Fix schedule data; manual re-route; add DST integration tests"
      }
    ],
    "costDrivers": [
      "Twilio SMS/voice: $0.01–0.05 per notification × on-call volume",
      "Kafka notification queue retention during outages",
      "Voice calls for P1: 10× SMS cost"
    ],
    "multiRegion": "Active-passive: secondary region standby for paging path. Schedule data replicated; notification queue mirrored. Failover when primary region health check fails — accept 60s DNS TTL for webhook endpoints."
  }
} as any,
  title: "Design an On-Call Escalation System (like PagerDuty / OpsGenie)",
  order: 37,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Open with the incident lifecycle: alert ingestion, on-call routing, escalation policies, and acknowledgment. Confirm integrations (PagerDuty-style) and whether scheduling and override are in scope.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: mention alert fatigue and dedup — firing 500 pages for one root cause is a design failure.</p>
          </div>
          <ul>
          <li><strong>Alert ingestion</strong>: Accept incoming alarm webhooks from Prometheus, Datadog, CloudWatch, and custom monitoring backends.</li>
          <li><strong>On-call rotations</strong>: Define calendar schedules (weekly, daily, custom) with primary and secondary engineers.</li>
          <li><strong>Escalation chains</strong>: Automatically escalate alerts if the primary engineer fails to acknowledge within N minutes.</li>
          <li><strong>Multi-channel alerts</strong>: Page responders across push notifications, SMS texts, interactive voice calls, emails, and Slack.</li>
          <li><strong>Acknowledge & Resolve</strong>: Provide clear ACK APIs to silence active alerts, stopping downstream escalation loops.</li>
          <li><strong>Alert aggregation</strong>: Correlate related alerts into unified incidents to prevent on-call notification overload.</li>
          <li><strong>Maintenance silencing</strong>: Allow scheduling maintenance windows to suppress active alerts during scheduled down times.</li>
          <li><strong>Incident timeline</strong>: Log complete histories from initial trigger to final resolution, tracking team MTTR.</li>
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
          <p>Notification delivery in under a minute and no missed pages are the core SLOs. Your interviewer cares about reliability of the paging path itself — meta-observability matters.</p>
          <ul>
          <li><strong>Five Nines Availability</strong>: Deliver 99.999% availability. If the alerting engine fails, system health goes unnoticed.</li>
          <li><strong>Low Propagation Latency</strong>: Route alerts from initial ingestion to device notification in under 30 seconds.</li>
          <li><strong>Durable Notification</strong>: Ensure notifications reach the on-call person, falling back through channels if delivery fails.</li>
          <li><strong>Cascading Scale</strong>: Handle 100K+ concurrent alerts per minute during severe, cascading site outages.</li>
          <li><strong>Alert deduplication</strong>: At-least-once delivery with dedup window (5 min) per incident+level: prevents redundant pages without claiming transport exactly-once</li>
          <li><strong>Immutable Audit Logs</strong>: Record an unalterable log tracking alert timing, responders paged, and ACK response actions.</li>
        </ul>
      </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
          <p>Alert volume is lower than metrics pipelines but escalation fan-out multiplies notifications — size for burst during outages.</p>
          <CapacityTable rows={capacityRows} />
          <CodeBlock language="text" code={`I/O and Scale Derivations:
- Normal operations: 10,000 alerts/day ≈ 0.12 alerts/sec average.
- Cascading outage peak: 100K alerts/min (≈1,667/sec) before grouping; post-dedup effective pages are far lower.
- Daily notification volume (normal): ~25K notifications/day across push, SMS, and voice.
- Storm mode still requires deep SMS/voice API concurrency with providers (Twilio, MessageBird) to avoid throttle queues.`} />
        </div>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            We ingest alerts, match on-call schedules and escalation rules, then fan out via SMS/push/phone with ack tracking and automatic escalation on timeout.</p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Start with alert ingestion and dedup, then escalation policy evaluation — that&apos;s where interview depth usually goes.</p>
          <section>
            <h3>1. Stateful Escalation Policy State Machine</h3>
            <p>
              Escalating alarms through responder levels must occur reliably, regardless of user interaction. 
              The escalation path transitions alerts across states:
            </p>
            <CodeBlock language="text" code={timelineCode} />
          </section>

          <section>
            <h3>2. Escalation Timer Implementation (Redis Sorted Set) ⭐</h3>
            <p>
              Relying on database table scanning creates heavy query overhead. We implement a sub-second, highly scalable 
              timer using Redis Sorted Sets:
            </p>
            <CodeBlock language="python" code={redisTimerCode} />
          </section>

          <section>
            <h3>3. Alert Grouping & Noise Reduction</h3>
            <p>
              During cascading infrastructure failures, hundreds of downstream microservices will fire alerts simultaneously. 
              We group incoming alarms:
            </p>
            <CodeBlock language="text" code={groupingExplanation} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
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
          <p>Show alert trigger, ack, and escalation override APIs — concrete contracts help interviewers see you&apos;ve operated on-call.</p>
          <section>
            <h3>1. Ingest Alert</h3>
            <CodeBlock language="http" code={ingestApiCode} />
          </section>

          <section>
            <h3>2. Acknowledge Alert</h3>
            <CodeBlock language="http" code={ackApiCode} />
          </section>

          <section>
            <h3>3. Retrieve Active On-Call Schedule</h3>
            <CodeBlock language="http" code={scheduleApiCode} />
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
            <h3>PostgreSQL Database Schema</h3>
            <CodeBlock language="sql" code={databaseSchemaCode} />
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
          <ContentTable
            headers={["Concern Scenario", "System Solution Design"]}
            rows={[
              { "Concern Scenario": "Timer Worker Node Crashes", "Mitigation Strategy": "Timer state resides in highly-available Redis. New instances leverage leader election to resume polling pending keys immediately." },
              { "Concern Scenario": "Telecom Provider Blackouts", "Mitigation Strategy": "Integrate redundant message gateways. Switch Twilio SMS to Vonage or MessageBird automatically on timeout." },
              { "Concern Scenario": "Timer Resolution Drift", "Mitigation Strategy": "Align system clocks using NTP across all hosts, maintaining precision within &lt; 10ms." }
            ]}
          />

          <section>
            <h3>1. Concurrent Acknowledge Race Conditions ⭐</h3>
            <p>
              If two engineers click to acknowledge an alert simultaneously, both must be handled cleanly. 
              We employ atomic Compare-And-Swap (CAS) updates:
            </p>
            <CodeBlock language="text" code={ackRaceCode} />
          </section>

          <section>
            <h3>2. Alert Storm Failures ⭐</h3>
            <p>
              When a core database crashes, thousands of connection alerts can overwhelm downstream responders. 
              We defend the team using multi-level filtering:
            </p>
            <CodeBlock language="text" code={alertStormCode} />
          </section>

          <section>
            <h3>3. Handling Schedule Gaps ⭐</h3>
            <p>
              If team transitions leave a calendar gap where no responder is active, alarms must not be lost:
            </p>
            <CodeBlock language="text" code={scheduleGapCode} />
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
            <h3>1. Interactive Voice Response (IVR) Verification ⭐</h3>
            <p>
              Phone calls provide the most reliable way to wake engineers during off-hours incidents. 
              We implement Twilio Voice workflows:
            </p>
            <CodeBlock language="text" code={twilioVoiceExplanation} />
          </section>

          <section>
            <h3>2. Schedule Overrides & Swap Handling</h3>
            <p>
              On-call engineers frequently need to cover slots for peers temporarily. 
              The routing engine handles overrides dynamically:
            </p>
            <CodeBlock language="text" code={overrideExplanation} />
          </section>

          <section>
            <h3>3. Achieving Five Nines (99.999% SLA) ⭐</h3>
            <p>
              Building a system that can only fail for 5 minutes per year requires deep infrastructure redundancy:
            </p>
            <CodeBlock language="text" code={fiveNinesExplanation} />
          </section>

          <section>
            <h3>Maintenance Silences & Scheduled Suppression</h3>
            <p>
              Planned deploys should not page on-call. A silence rule matches alert labels (service, cluster, alertname)
              and suppresses notifications for a window — while still recording FIRING events for audit. Silences
              stack with dedup: an alert in silence increments the incident counter but never triggers a page.
              Override path: P0 critical alerts can bypass silences with explicit policy flag (use sparingly).
            </p>
            <CodeBlock language="text" code={`POST /api/v1/silences
{
  "matchers": [{"label": "service", "value": "payment-service"}],
  "starts_at": "2026-03-14T22:00:00Z",
  "ends_at": "2026-03-14T23:00:00Z",
  "created_by": "alice@company.com",
  "comment": "Scheduled DB migration"
}
→ 201 Created { "silence_id": "sil-881" }

During silence: alerts still ingested → grouped → stored; notification router skips dispatch.`} />
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Walk the core loop: alert ingested → dedup → match on-call schedule → notify → ACK timeout → escalate (5 min)</li>
                <li>Model on-call schedules as time-bounded rotations with override and handoff semantics (6 min)</li>
                <li>Design an escalation ladder: push → SMS → phone call with per-step timeouts (5 min)</li>
                <li>Deduplicate alerts by fingerprint (service + error type) to fight alert fatigue (5 min)</li>
                <li>Back timeouts with a durable timer engine — Redis ZSET or a workflow scheduler (4 min)</li>
              </ul>
            </li>
              <li>Clarify the core loop: alert ingested → match on-call schedule → notify primary → start escalation timer if unacknowledged.</li>
              <li>Model on-call schedules as time-bounded rotations with override support for temporary swaps and holiday coverage.</li>
              <li>Design an escalation ladder: push notification → SMS → phone call (IVR press-1-to-ack) with configurable per-step timeouts.</li>
              <li>Deduplicate alerts by fingerprint (service + error signature) to prevent notification storms during cascading failures.</li>
              <li>Use a durable timer engine (Redis ZSET or dedicated scheduler) so escalation steps fire even if the alerting service restarts.</li>
              <li>Track delivery and acknowledgment state per channel — an unacked push should trigger the next escalation tier automatically.</li>
              <li>For 99.999% SLA, describe multi-region active-active deployment with external paging provider failover (Twilio/PagerDuty).</li>
              <li>Common pitfall: synchronous phone-call initiation blocking the alert ingestion path — the hot path must enqueue and return immediately.</li>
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
          <p>Push vs pull notification, escalation timing, and multi-team routing conflicts.</p>
          <section>
            <h3>1. Timer Engine Implementations</h3>
            <ContentTable
              headers={timerComparisonHeaders}
              rows={timerComparisonRows}
            />
          </section>
        </div>
      ),
    },
  ],
};
