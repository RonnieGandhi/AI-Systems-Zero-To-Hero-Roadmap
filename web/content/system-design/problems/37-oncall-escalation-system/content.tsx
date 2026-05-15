import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Alerts / day", value: "10M" },
  { metric: "Alerts / sec", value: "~115 (peak 10K during cascading failures)" },
  { metric: "Active on-call schedules", value: "50K (teams)" },
  { metric: "Notifications / day", value: "5M (alerts Ã— channels)" },
  { metric: "Escalations / day", value: "500K" },
];

const ingestAlert = `POST /api/v1/alerts
{
  "source": "prometheus",
  "alert_name": "HighCPUUsage",
  "severity": "critical",
  "service": "payment-service",
  "labels": {"env": "production", "cluster": "us-east-1"},
  "description": "CPU usage > 90% for 5 minutes",
  "dedup_key": "high_cpu_payment_us_east"
}`;

const ackAlert = `POST /api/v1/alerts/{alert_id}/acknowledge
{ "acknowledged_by": "alice@company.com" }`;

const getSchedule = `GET /api/v1/schedules/{team_id}/on-call?at=2026-03-14T10:00:00Z
â†’ { "primary": "alice@company.com", "secondary": "bob@company.com" }`;

const pgSchema = `CREATE TABLE alerts (
    alert_id        UUID PRIMARY KEY,
    dedup_key       VARCHAR(256),
    alert_name      VARCHAR(256),
    severity        VARCHAR(20),
    service         VARCHAR(128),
    labels          JSONB,
    description     TEXT,
    status          VARCHAR(20) DEFAULT 'triggered',
    escalation_level INT DEFAULT 0,
    team_id         UUID,
    acknowledged_by VARCHAR(256),
    acknowledged_at TIMESTAMP,
    resolved_at     TIMESTAMP,
    created_at      TIMESTAMP DEFAULT NOW(),
    UNIQUE (dedup_key) WHERE status != 'resolved'
);

CREATE TABLE escalation_policies (
    policy_id       UUID PRIMARY KEY,
    team_id         UUID,
    levels          JSONB
);

CREATE TABLE on_call_schedules (
    schedule_id     UUID PRIMARY KEY,
    team_id         UUID,
    rotation_type   VARCHAR(20),
    participants    JSONB,
    timezone        VARCHAR(64)
);`;

export const content: ProblemContent = {
  slug: "37-oncall-escalation-system",
  title: "Design an On-Call Escalation System (like PagerDuty / OpsGenie)",
  order: 37,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
        <ul>
          <li><strong>Alert ingestion</strong>: Receive alerts from monitoring systems</li>
          <li><strong>On-call schedules</strong>: Define rotation schedules with primary and secondary</li>
          <li><strong>Escalation policies</strong>: If primary doesn't acknowledge â†’ escalate</li>
          <li><strong>Multi-channel notification</strong>: Push, SMS, phone call, email, Slack</li>
          <li><strong>Acknowledge / Resolve</strong>: ACK stops escalation; resolve closes it</li>
          <li><strong>Alert grouping</strong>: Group related alerts to prevent noise</li>
          <li><strong>Maintenance windows</strong>: Suppress alerts during planned maintenance</li>
          <li><strong>Incident management</strong>: Create incidents, assign severity, track timeline</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Ultra-High Availability</strong>: 99.999% â€” if PagerDuty is down, nobody gets alerted</li>
          <li><strong>Low Latency</strong>: Alert â†’ notification in &lt; 30 seconds</li>
          <li><strong>Reliable Delivery</strong>: Notification MUST reach the on-call person</li>
          <li><strong>Scalability</strong>: Handle 100K+ alerts/min during cascading failures</li>
          <li><strong>Exactly-Once Alerting</strong>: Don't alert the same person multiple times</li>
          <li><strong>Audit Trail</strong>: Complete log of who was alerted, when they ACKed</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: (
        <ContentTable
          headers={["Metric", "Value"]}
          rows={capacityRows}
        />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "â‡Œ",
      content: (
        <div className="stack-md">
          <section>
            <h3>Escalation Engine â€” The Core State Machine</h3>
            <CodeBlock language="text" code={`Escalation Policy:
  Level 0: Primary on-call (Alice) â€” notify via push + SMS. Wait 5 min.
  Level 1: Secondary on-call (Bob) â€” notify via push + SMS + phone call. Wait 10 min.
  Level 2: Engineering Manager (Carol) â€” notify via phone call. Wait 15 min.

Timeline:
  T=0:00  Alert arrives â†’ notify Alice
  T=5:00  No ACK â†’ escalate to Level 1 â†’ notify Bob
  T=15:00 No ACK â†’ escalate to Level 2 â†’ notify Carol
  At any point: if someone ACKs â†’ stop escalation timer`} />
          </section>
          <section>
            <h3>Timer Implementation (Redis Sorted Set)</h3>
            <CodeBlock language="text" code={`Redis Sorted Set: ZADD escalation_timers {fire_time} {alert_id}:{level}
  
Worker loop (every 10 seconds):
  due = ZRANGEBYSCORE escalation_timers 0 {now}
  for each due item:
    escalate(alert_id, level)
    ZREM escalation_timers {item}
    if next_level exists:
      ZADD escalation_timers {now + next_timeout} {alert_id}:{next_level}`} />
          </section>
          <section>
            <h3>Alert Grouping (Noise Reduction)</h3>
            <CodeBlock language="text" code={`During a database outage: 500+ alerts in 1 minute

Without grouping: On-call gets 500 pages â†’ alert fatigue
With grouping: Group by {alert_name + labels} within 5-minute window
  â†’ One incident: "DB connection timeout (503 occurrences across 50 services)"
  â†’ One page, one ACK resolves all`} />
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
            <h3>Ingest Alert</h3>
            <CodeBlock language="http" code={ingestAlert} />
          </section>
          <section>
            <h3>Acknowledge Alert</h3>
            <CodeBlock language="http" code={ackAlert} />
          </section>
          <section>
            <h3>Get On-Call Schedule</h3>
            <CodeBlock language="http" code={getSchedule} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
      content: (
        <section>
          <h3>PostgreSQL</h3>
          <CodeBlock language="sql" code={pgSchema} />
        </section>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "â›¨",
      content: (
        <ContentTable
          headers={["Concern", "Solution"]}
          rows={[
            { concern: "Escalation engine failure", solution: "Multiple instances with leader election. Timer state in Redis" },
            { concern: "Notification delivery failure", solution: "Multi-channel: if push fails â†’ SMS â†’ phone call. Retry 3Ã—" },
            { concern: "Alert storm", solution: "Rate limiting + grouping. Max 10 pages/hour per person" },
            { concern: "Schedule gap (nobody on-call)", solution: "System detects gap â†’ alerts team admin; fallback to manager" },
            { concern: "Timer drift", solution: "Redis sorted set is clock-based; NTP sync across instances" },
            { concern: "System-wide outage", solution: "Multi-region deployment. Secondary takes over if primary down" },
          ]}
        />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "â—Ž",
      content: (
        <div className="stack-md">
          <section>
            <h3>ACK Race â€” Two Responders ACK Simultaneously</h3>
            <CodeBlock language="text" code={`Solution: Atomic ACK with CAS
  UPDATE alerts SET status = 'acknowledged', acknowledged_by = 'alice'
  WHERE alert_id = ? AND status = 'triggered';
  
  rows_affected = 1 for Alice (first ACK wins)
  rows_affected = 0 for Bob â†’ "Already acknowledged by Alice"`} />
          </section>
          <section>
            <h3>Alert Storm During Cascading Failure</h3>
            <CodeBlock language="text" code={`Multi-level grouping:
  Level 1: Dedup by dedup_key (exact match)
  Level 2: Group by {alert_name, severity} within 5-minute window
  Level 3: Group by root cause (correlation)
  Level 4: Rate limiting per on-call person (max 10 pages/hour)`} />
          </section>
          <section>
            <h3>Phone Call ACK â€” The Most Reliable Channel</h3>
            <CodeBlock language="text" code={`PagerDuty data shows phone calls have 95%+ ACK rate vs 70% for push.
At 3am, phone call is the ONLY thing that wakes most people up.

Implementation (Twilio Voice):
  1. Initiate call via Twilio API
  2. TTS: "Alert: Payment service error rate above 5%. Press 1 to acknowledge."
  3. Engineer presses 1 â†’ webhook â†’ ACK alert
  4. If no answer â†’ auto-escalate to next level`} />
          </section>
          <section>
            <h3>Schedule Override and Swap Handling</h3>
            <CodeBlock language="text" code={`Resolution order: 37 Check overrides (highest priority)
  2. Check schedule rotations
  3. Fallback to engineering manager

Override types: temporary (one-time), recurring (every Tuesday), swap (both adjusted)`} />
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "â‡†",
      content: (
        <div className="stack-md">
          <section>
            <h3>Timer Implementation: Redis Sorted Set vs DB Polling vs Kafka</h3>
            <ContentTable
              headers={["Approach", "Precision", "Durability", "Complexity"]}
              rows={[
                { approach: "Redis Sorted Set â­", precision: "Sub-second", durability: "Volatile (need AOF)", complexity: "Low" },
                { approach: "DB Polling", precision: "Poll interval = latency floor", durability: "High", complexity: "Low" },
                { approach: "Kafka Delayed Messages", precision: "Depends on bucket design", durability: "High", complexity: "High" },
              ]}
            />
          </section>
        </div>
      ),
    },
  ],
};
