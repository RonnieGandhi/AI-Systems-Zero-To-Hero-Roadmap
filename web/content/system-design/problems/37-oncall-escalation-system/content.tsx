import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { "Metric": "Alerts / day", "Value": "10,000,000" },
  { "Metric": "Alerts / sec", "Value": "~115 avg (peak 10,000 during cascading failures)" },
  { "Metric": "Active On-Call Schedules", "Value": "50,000 teams" },
  { "Metric": "Notifications / day", "Value": "5,000,000 (alerts × channels)" },
  { "Metric": "Escalations / day", "Value": "500,000" }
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
    created_at       TIMESTAMP DEFAULT NOW(),
    -- Enforce single active alert per unique dedup_key
    UNIQUE (dedup_key) WHERE status != 'resolved'
);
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

export const content: ProblemContent = {
  slug: "37-oncall-escalation-system",
  category: "devops",
  title: "Design an On-Call Escalation System (like PagerDuty / OpsGenie)",
  order: 37,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Five Nines Availability</strong>: Deliver 99.999% availability. If the alerting engine fails, system health goes unnoticed.</li>
          <li><strong>Low Propagation Latency</strong>: Route alerts from initial ingestion to device notification in under 30 seconds.</li>
          <li><strong>Durable Notification</strong>: Ensure notifications reach the on-call person, falling back through channels if delivery fails.</li>
          <li><strong>Cascading Scale</strong>: Handle 100K+ concurrent alerts per minute during severe, cascading site outages.</li>
          <li><strong>Idempotency</strong>: Enforce exactly-once delivery alerts per level to prevent redundant phone calls.</li>
          <li><strong>Immutable Audit Logs</strong>: Record an unalterable log tracking alert timing, responders paged, and ACK response actions.</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Metric", "Value"]}
            rows={capacityRows}
          />
          <CodeBlock language="text" code={`I/O and Scale Derivations:
- Average Alerts Ingestion: 10,000,000 / 86,400 sec = ~115 alerts/sec.
- Peak Load Ingestion: 10,000 alerts/sec during cascading core failures.
- Daily Notification Dispatch Volume:
  - 5,000,000 notifications/day.
  - Requires deep SMS/Voice API connection concurrency with providers (Twilio, MessageBird) to avoid throttle queues.`} />
        </div>
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            Alarms from Prometheus or Datadog land on the **Alert Ingestion Service** (normalized, validated, and de-duplicated). 
            Events flow through **Kafka** topics to **Alert Routers** and **Escalation Engines**. The stateful **Escalation Engine** 
            tracks incident lifecycles, and a Redis Sorted Set manages timers. Non-ACK events route through **Notification Routers** 
            across multiple delivery channels.
          </p>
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
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
        <div className="stack-md">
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
