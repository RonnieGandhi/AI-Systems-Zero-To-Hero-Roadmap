import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "DAU", calculation: "Given (product assumption)", value: "100M" },
  { metric: "Notifications / day", calculation: "100M DAU × 10/user", value: "1B (10 per user/day average)" },
  { metric: "Notifications / sec", calculation: "1B ÷ 86400", value: "~12K (peak 5×: ~60K)" },
  { metric: "Push notifications", calculation: "Given (assumption documented in value)", value: "60% → 600M/day" },
  { metric: "Emails", calculation: "Given (assumption documented in value)", value: "30% → 300M/day" },
  { metric: "SMS", calculation: "Given (assumption documented in value)", value: "10% → 100M/day" },
  { metric: "Notification record size", calculation: "Given", value: "~500 bytes" },
  { metric: "Storage / day", calculation: "1B × 500B", value: "500 GB" },
  { metric: "Storage / year", calculation: "Given", value: "~180 TB" },
];

const sendNotifExample = `POST /api/v1/notifications
Authorization: Bearer <service_token>

{
  "request_id": "uuid-v4",        // idempotency key
  "user_ids": ["user123", "user456"],
  "notification_type": "order_shipped",
  "priority": "high",             // critical, high, normal, low
  "channels": ["push", "email"],  // optional; if omitted, use user prefs
  "template_id": "order_shipped_v2",
  "template_vars": {
    "order_id": "ORD-12345",
    "tracking_url": "https://track.ly/abc"
  },
  "scheduled_at": null,           // null = immediate
  "metadata": {
    "campaign_id": "spring_sale_2026"
  }
}

Response: 202 Accepted
{
  "notification_id": "notif-uuid",
  "status": "queued",
  "channels_targeted": ["push", "email"]
}`;

const getStatusExample = `GET /api/v1/notifications/{notification_id}

Response: 200 OK
{
  "notification_id": "notif-uuid",
  "user_id": "user123",
  "channels": {
    "push": {"status": "delivered", "delivered_at": "..."},
    "email": {"status": "sent", "sent_at": "..."}
  }
}`;

const updatePrefsExample = `PUT /api/v1/users/{user_id}/notification-preferences
{
  "channels": {
    "push": true,
    "email": true,
    "sms": false
  },
  "quiet_hours": {
    "start": "22:00",
    "end": "08:00",
    "timezone": "America/New_York"
  },
  "notification_types": {
    "marketing": {"push": false, "email": true},
    "social": {"push": true, "email": false},
    "order_updates": {"push": true, "email": true, "sms": true}
  }
}`;

const getHistoryExample = `GET /api/v1/users/{user_id}/notifications?page=1&limit=20

Response: 200 OK
{
  "notifications": [
    {
      "notification_id": "...",
      "type": "order_shipped",
      "title": "Your order has shipped!",
      "body": "Order ORD-12345 is on its way.",
      "channel": "push",
      "status": "read",
      "created_at": "2026-03-13T10:00:00Z"
    }
  ],
  "pagination": {"page": 1, "total": 150}
}`;

const userPrefsSchema = `CREATE TABLE user_notification_preferences (
    user_id             UUID PRIMARY KEY,
    push_enabled        BOOLEAN DEFAULT TRUE,
    email_enabled       BOOLEAN DEFAULT TRUE,
    sms_enabled         BOOLEAN DEFAULT FALSE,
    quiet_hours_start   TIME,
    quiet_hours_end     TIME,
    timezone            VARCHAR(64),
    language            VARCHAR(10) DEFAULT 'en',
    updated_at          TIMESTAMP
);

CREATE TABLE user_type_preferences (
    user_id             UUID,
    notification_type   VARCHAR(64),
    push_enabled        BOOLEAN DEFAULT TRUE,
    email_enabled       BOOLEAN DEFAULT TRUE,
    sms_enabled         BOOLEAN DEFAULT FALSE,
    PRIMARY KEY (user_id, notification_type)
);`;

const notifLogSchema = `CREATE TABLE notification_log (
    user_id           UUID,
    created_at        TIMESTAMP,
    notification_id   UUID,
    notification_type VARCHAR,
    channel           VARCHAR,
    title             TEXT,
    body              TEXT,
    status            VARCHAR,   -- queued, sent, delivered, read, failed
    metadata          MAP<TEXT, TEXT>,
    PRIMARY KEY (user_id, created_at, notification_id)
) WITH CLUSTERING ORDER BY (created_at DESC)
  AND default_time_to_live = 7776000;  -- 90 days retention`;

const notifTemplatesSchema = `CREATE TABLE notification_templates (
    template_id     VARCHAR(128) PRIMARY KEY,
    version         INT,
    channel         ENUM('push', 'email', 'sms'),
    subject         TEXT,           -- for email
    title           TEXT,           -- for push
    body_template   TEXT,           -- "Hello {{user_name}}, ..."
    html_template   TEXT,           -- for email HTML
    language        VARCHAR(10),
    active          BOOLEAN,
    created_at      TIMESTAMP,
    UNIQUE KEY (template_id, version, channel, language)
);`;



const kafkaEventDesign = `Topic: notification_system-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "notification_system-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: notification_system-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Notification System (Push, Email, SMS): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "05-notification-system",
      stars: 3,
  category: "infrastructure",
  difficulty: "easy",
  companies: ["Apple","Meta","Amazon","Google","Uber"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["17-message-queues-fundamentals","31-system-design-interview-patterns","04-scaling-0-to-1m-users","25-circuit-breaker-retries-and-bulkheads"],
  seniorDepth: {
  "slug": "05-notification-system",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Multi-channel fan-out (push/SMS/email), priority queues, idempotent dedup keys, and per-user rate limits. Separate hot path (enqueue) from delivery workers talking to FCM/APNs/Twilio/SES.",
    "arch50": "Template rendering pipeline, quiet hours, device token lifecycle, bounce handling, and poison-message DLQ for bad payloads.",
    "arch75": "Staff: global incident blast vs per-user caps, cross-channel dedup ('already notified via push'), and compliance (opt-out, regional SMS rules, PII in payload logs)."
  },
  "preamble": {
    "prompt": "Design a notification system that sends push notifications, SMS, and email to users based on events (order shipped, friend request, security alert). Support priorities, user preferences, and delivery status tracking.",
    "clarifyingQuestions": [
      {
        "question": "Real-time (< 5s) or best-effort batch delivery?",
        "why": "Security alerts need priority queues; marketing email can lag minutes."
      },
      {
        "question": "Exactly-once delivery or at-least-once with dedup?",
        "why": "Providers duplicate; idempotency keys and dedup store are standard."
      },
      {
        "question": "Per-user daily caps and quiet hours?",
        "why": "Prevents notification fatigue and legal issues (TCPA, GDPR marketing consent)."
      },
      {
        "question": "Who produces events — 100 microservices or one monolith?",
        "why": "Kafka topic design, schema registry, and fan-in to notification service."
      }
    ],
    "inScope": [
      "Multi-channel delivery (push, SMS, email)",
      "Priority and scheduling",
      "User preferences and opt-out",
      "Dedup and per-user rate limiting",
      "Delivery status / retry"
    ],
    "outOfScope": [
      "In-app notification UI component library",
      "Full email marketing campaign builder",
      "ML for send-time optimization"
    ],
    "assumptions": [
      "100M DAU, 500M notifications/day peak",
      "10:1 push : SMS : email mix by volume",
      "At-least-once from event bus; dedup window 24h"
    ]
  },
  "probes": [
    {
      "question": "How do you architect push vs SMS vs email paths?",
      "answer": "Single ingress API validates event → enrich user profile (locale, devices, opt-outs) → write notification record → publish to channel-specific Kafka topics (push.high, sms, email.bulk). Workers per channel: Push worker calls FCM/APNs with device tokens; SMS via Twilio; email via SES with MIME templates. Why split: different SLAs, rate limits, and failure modes — SMS costs money per segment; email allows batching. Shared: idempotency key, user_id, template_id, payload hash.",
      "level": "senior"
    },
    {
      "question": "Priority queues — how do security alerts jump the line?",
      "answer": "Separate topics or priority levels (P0–P3). P0: dedicated consumer pool, no batching, max 1s queue time. P3 marketing: rate-limited, batched SES send. Redis sorted set scheduler for delayed sends ('remind in 1h'). Never let bulk email consumers starve P0 — physical isolation of consumer groups. Backpressure: if FCM throttles, shed P3 first.",
      "level": "senior"
    },
    {
      "question": "Dedup — same 'order shipped' event fired twice?",
      "answer": "Idempotency key = hash(user_id + event_type + entity_id + channel). Redis SET NX with TTL 24h before enqueue; or DB unique constraint on dedup_key. At-least-once Kafka → consumer checks dedup store before calling provider. Staff: cross-channel dedup — user already got push, skip SMS unless preference says 'all channels'.",
      "level": "staff"
    },
    {
      "question": "Per-user rate limiting — 50 pushes in one minute?",
      "answer": "Token bucket per user_id in Redis: e.g., 20 push/hour, 5 SMS/day. Check at ingress before enqueue — cheap. Separate limits per channel. Aggregate cap: max 100 notifications/day all channels. Exceed → drop with metric 'rate_limited' or collapse into digest (staff). VIP override flag for account security team.",
      "level": "senior"
    },
    {
      "question": "Device token invalidation and provider errors?",
      "answer": "FCM returns NotRegistered → delete token from user_devices table, stop retrying. APNs 410 same. SMS hard bounce → mark phone invalid. Exponential backoff for 5xx; circuit breaker per provider region. DLQ for malformed templates — don't block partition.",
      "level": "staff"
    },
    {
      "question": "How do you send a global incident email to 50M users?",
      "answer": "Not through real-time push path. Batch job: segment users, write to email.bulk topic with sharded partitions, SES sending limits (14/sec default — request increase), stagger over hours. Per-ISP throttling. Unsubscribe link mandatory. Parallel: status page + in-app banner for immediate visibility.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Monolith + direct provider calls",
      "description": "Synchronous send on event handler. Works to ~100/sec then blocks request path.",
      "components": [
        "Monolith",
        "FCM/SES SDK inline"
      ],
      "trigger": "Provider latency and failures cascade to core API"
    },
    {
      "phase": "Phase 2 — Async pipeline",
      "description": "Kafka ingress, channel workers, PostgreSQL for preferences and delivery log, Redis dedup + rate limits.",
      "components": [
        "Kafka",
        "Channel workers",
        "PostgreSQL",
        "Redis"
      ],
      "trigger": "Priority mixing and multi-region users need scheduling"
    },
    {
      "phase": "Phase 3 — Global + compliance",
      "description": "Regional SMS sender IDs, template versioning, digest queue, analytics on delivery funnel. Separate blast infrastructure from transactional tier.",
      "components": [
        "Regional providers",
        "Digest service",
        "Blast tier",
        "Opt-out sync"
      ],
      "trigger": "Regulatory audit requires provable consent and channel-specific caps"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "P0 delivery latency",
        "target": "p99 < 5s",
        "rationale": "Security and fraud alerts"
      },
      {
        "metric": "Transactional delivery success",
        "target": "99.5%",
        "rationale": "After retries; excludes invalid tokens"
      },
      {
        "metric": "Dedup false-send rate",
        "target": "0",
        "rationale": "Duplicate OTP is UX and cost disaster"
      },
      {
        "metric": "Ingress availability",
        "target": "99.99%",
        "rationale": "Enqueue must survive provider outages"
      }
    ],
    "incidents": [
      {
        "scenario": "FCM global outage",
        "detection": "Push worker error rate 100%, provider status page",
        "mitigation": "Fail over to SMS for P0 only if user opted in; queue push with TTL; extend retry window; status comms"
      },
      {
        "scenario": "Bug sends duplicate billing emails to 2M users",
        "detection": "SES complaint rate spike, support tickets",
        "mitigation": "Kill email consumer; dedup retroactive by campaign_id; apology campaign; root cause in idempotency key gap"
      },
      {
        "scenario": "Redis dedup cluster down",
        "detection": "Dedup check fails open → duplicate sends",
        "mitigation": "Fail closed (drop non-P0) or fallback to DB dedup with higher latency; restore Redis; reconcile duplicate metrics"
      }
    ],
    "costDrivers": [
      "SMS: $0.01–0.08 per message × volume — dominant if SMS ratio high",
      "SES email: cheap at scale but attachment storage adds up",
      "Kafka retention for 7-day replay and audit"
    ],
    "multiRegion": "Users homed to region for data residency; events processed in home region. Cross-region only for global P0 (security) with explicit routing. Provider credentials per region (EU SMS sender ID). Async replication of preferences is eventual — accept stale opt-out up to 60s with fail-closed on marketing."
  }
} as any,
  title: "Design a Notification System (Push, Email, SMS)",
  order: 5,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li>Send notifications via multiple channels: <strong>Push (iOS/Android/Web)</strong>, <strong>Email</strong>, <strong>SMS</strong></li>
          <li>Support both <strong>real-time</strong> and <strong>scheduled</strong> notifications</li>
          <li>Support <strong>user preferences</strong>: users choose which channels they want, per notification type</li>
          <li>Support <strong>template-based</strong> notifications with variable substitution</li>
          <li>Support <strong>bulk/batch</strong> notifications (e.g., marketing campaign to 10M users)</li>
          <li>Track notification delivery status: sent, delivered, read, failed, bounced</li>
          <li>Rate limit notifications per user to prevent spam</li>
          <li>Support notification grouping/bundling (e.g., "5 people liked your photo")</li>
          <li>Priority levels: critical (immediately), high, normal, low (batched)</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>High Throughput</strong>: Send 1M+ notifications per minute</li>
          <li><strong>Low Latency</strong>: Real-time notifications delivered within 1-2 seconds</li>
          <li><strong>Reliability</strong>: No notification should be lost (at-least-once delivery)</li>
          <li><strong>Scalability</strong>: Handle 100M+ users, billions of notifications/day</li>
          <li><strong>Fault Tolerant</strong>: If one channel (e.g., SMS provider) is down, other channels still work</li>
          <li><strong>Ordered</strong>: Notifications for a user should arrive in chronological order (best-effort)</li>
          <li><strong>Idempotent</strong>: Same notification should not be sent twice to the same user</li>
          <li><strong>Extensible</strong>: Easy to add new channels (WhatsApp, Slack, etc.)</li>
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
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Notification Service (API Layer)</h3>
            <ul>
              <li><strong>Purpose</strong>: Entry point for all notification requests from internal services</li>
              <li><strong>Responsibilities</strong>:
                <ol>
                  <li>Validate request (required fields, valid user IDs)</li>
                  <li>Check user preferences (does user want push? email?)</li>
                  <li>Apply rate limiting (max 10 push notifications/hour per user)</li>
                  <li>Check quiet hours (don't send at 3am unless critical)</li>
                  <li>Render template with variables</li>
                  <li>Fan out to appropriate Kafka topics per channel</li>
                </ol>
              </li>
              <li><strong>Idempotency</strong>: Each notification has a <code>request_id</code>. Check Redis dedup cache before processing</li>
              <li><strong>Why separate service</strong>: Decouples notification logic from business services. Any service just sends a notification request; this service handles all complexity</li>
            </ul>
          </section>

          <section>
            <h3>User Preferences &amp; Template Service</h3>
            <ul>
              <li><strong>User Preferences</strong>: Stored in a user preferences DB (PostgreSQL)
                <ul>
                  <li>Per notification type (e.g., "marketing", "order_update", "social")</li>
                  <li>Per channel (push: yes, email: yes, SMS: no)</li>
                  <li>Quiet hours (10pm - 8am)</li>
                  <li>Language preference</li>
                </ul>
              </li>
              <li><strong>Templates</strong>: Stored in a template DB with version control
                <ul>
                  <li>Support variable substitution: <code>Hello {'{{'}user_name{'}}'}, your order {'{{'}order_id{'}}'} has shipped</code></li>
                  <li>Templates per channel (push is short, email is HTML, SMS is 160 chars)</li>
                  <li>A/B testing support for template variants</li>
                </ul>
              </li>
            </ul>
          </section>

          <section>
            <h3>Kafka (Message Queue)</h3>
            <ul>
              <li><strong>Why Kafka over RabbitMQ/SQS</strong>:
                <ul>
                  <li>Massive throughput (millions of messages/sec)</li>
                  <li>Durable: messages persisted to disk with replication</li>
                  <li>Consumer groups: easy to scale workers independently per channel</li>
                  <li>Replay capability: if a worker has a bug, fix it and replay</li>
                </ul>
              </li>
              <li><strong>Topics</strong>: Separate topic per channel (<code>push_notifications</code>, <code>email_notifications</code>, <code>sms_notifications</code>)
                <ul>
                  <li>Allows independent scaling of each channel's worker pool</li>
                  <li>If email provider is slow, email queue backs up without affecting push</li>
                </ul>
              </li>
              <li><strong>Partitioning</strong>: By <code>user_id</code> → ensures notifications for the same user are processed in order</li>
              <li><strong>Config</strong>: RF=3, <code>min.insync.replicas=2</code>, retention = 7 days</li>
            </ul>
          </section>

          <section>
            <h3>Push Worker Pool</h3>
            <ul>
              <li><strong>APNs (Apple Push Notification Service)</strong>: For iOS devices. HTTP/2 persistent connections. Must handle token invalidation (user uninstalled app)</li>
              <li><strong>FCM (Firebase Cloud Messaging)</strong>: For Android and web. REST API. Supports topic messaging for broadcast</li>
              <li><strong>Flow</strong>:
                <ol>
                  <li>Consume from <code>push_notifications</code> topic</li>
                  <li>Look up device tokens for user from Device Token DB</li>
                  <li>Send to APNs/FCM</li>
                  <li>Handle response: success → update status; invalid token → remove token; rate limited → retry with backoff</li>
                </ol>
              </li>
              <li><strong>Connection pooling</strong>: Maintain persistent HTTP/2 connections to APNs/FCM (connection setup is expensive)</li>
            </ul>
          </section>

          <section>
            <h3>Email Worker Pool</h3>
            <ul>
              <li><strong>Providers</strong>: SendGrid, AWS SES, Mailgun (use multiple for redundancy)</li>
              <li><strong>Flow</strong>:
                <ol>
                  <li>Consume from <code>email_notifications</code> topic</li>
                  <li>Render HTML template</li>
                  <li>Send via primary provider (SendGrid)</li>
                  <li>If primary fails → failover to secondary (SES)</li>
                  <li>Track bounce/complaint callbacks via webhooks</li>
                </ol>
              </li>
              <li><strong>Considerations</strong>: SPF, DKIM, DMARC for deliverability. Warm up IPs for bulk sends</li>
            </ul>
          </section>

          <section>
            <h3>SMS Worker Pool</h3>
            <ul>
              <li><strong>Providers</strong>: Twilio, Nexmo/Vonage (use multiple; some are better in certain regions)</li>
              <li><strong>Flow</strong>: Similar to email worker</li>
              <li><strong>Considerations</strong>: SMS costs money ($0.01-0.05 per SMS). Apply strict rate limiting. Support country-specific routing (cheapest provider per country)</li>
            </ul>
          </section>

          <section>
            <h3>Delivery Tracker</h3>
            <ul>
              <li><strong>Purpose</strong>: Receive delivery receipts from providers (webhooks/callbacks)</li>
              <li><strong>Tracks</strong>: <code>QUEUED → SENT → DELIVERED → READ → FAILED → BOUNCED</code></li>
              <li><strong>Webhooks</strong>: Providers call back with delivery status updates</li>
              <li><strong>Stores</strong>: Status updates in Cassandra notification log</li>
            </ul>
          </section>

          <section>
            <h3>Redis (Deduplication Cache)</h3>
            <ul>
              <li><strong>Purpose</strong>: Prevent duplicate notifications</li>
              <li><strong>How</strong>: <code>SET notification:{'\u007b'}request_id{'\u007d'} 1 EX 86400 NX</code>: if key exists, it's a duplicate</li>
              <li><strong>Also used for</strong>: Rate limiting counters per user per channel</li>
            </ul>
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
          <section>
            <h3>Send Notification</h3>
            <CodeBlock language="http" code={sendNotifExample} />
          </section>
          <section>
            <h3>Get Notification Status</h3>
            <CodeBlock language="http" code={getStatusExample} />
          </section>
          <section>
            <h3>Update User Preferences</h3>
            <CodeBlock language="http" code={updatePrefsExample} />
          </section>
          <section>
            <h3>Get User's Notification History</h3>
            <CodeBlock language="http" code={getHistoryExample} />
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
            <h3>PostgreSQL: User Preferences</h3>
            <p><strong>Why PostgreSQL</strong>: Relational data with clear schema, strong consistency needed for preferences.</p>
            <CodeBlock language="sql" code={userPrefsSchema} />
          </section>
          <section>
            <h3>Cassandra: Notification Log</h3>
            <p><strong>Why Cassandra</strong>: High write throughput (billions of notifications), time-series access pattern (user's recent notifications), TTL support.</p>
            <CodeBlock language="sql" code={notifLogSchema} />
          </section>
          <section>
            <h3>Redis: Dedup &amp; Rate Limiting</h3>
            <CodeBlock language="text" code={`# Deduplication
Key:    notif:dedup:{request_id}
Value:  1
TTL:    86400 (24 hours)

# Rate limiting (per user per channel)
Key:    notif:rate:{user_id}:{channel}:{hour}
Value:  counter (INCR)
TTL:    3600`} />
          </section>
          <section>
            <h3>Redis: Device Tokens</h3>
            <CodeBlock language="text" code={`Key:    device_tokens:{user_id}
Value:  SET of {device_token, platform, app_version, last_active}`} />
            <p>Alternatively, store in PostgreSQL if you need complex queries.</p>
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="text" code={`Topic: push_notifications    (partitioned by user_id)
Topic: email_notifications   (partitioned by user_id)
Topic: sms_notifications     (partitioned by user_id)
Topic: notification_status   (delivery status callbacks)

Message Schema (push_notifications):
{
  "notification_id": "uuid",
  "user_id": "user123",
  "title": "Your order has shipped!",
  "body": "Order ORD-12345 is on its way.",
  "data": {"order_id": "ORD-12345", "deep_link": "app://orders/12345"},
  "priority": "high",
  "created_at": "2026-03-13T10:00:00Z"
}`} />
          </section>
          <section>
            <h3>MySQL: Notification Templates</h3>
            <CodeBlock language="sql" code={notifTemplatesSchema} />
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
          <h3>General</h3>
          <ContentTable
            headers={["Technique", "Application"]}
            rows={[
              { technique: "Kafka durability", application: "RF=3, min.insync.replicas=2. Notifications survive broker failures" },
              { technique: "Consumer group rebalancing", application: "If a push worker dies, Kafka rebalances partitions to surviving workers" },
              { technique: "Retry with exponential backoff", application: "On provider errors (APNs, SendGrid timeouts)" },
              { technique: "Dead Letter Queue (DLQ)", application: "After N retries, move to DLQ for manual investigation" },
              { technique: "Idempotent processing", application: "Dedup by notification_id in Redis before sending" },
              { technique: "Circuit breaker", application: "Per provider — if Twilio is down, stop sending to it, alert ops" },
            ]}
          />

          <h3>Problem-Specific Fault Tolerance</h3>

          <section>
            <h4>1. Provider Outage (e.g., SendGrid is down)</h4>
            <ul>
              <li>Circuit breaker trips after 5 consecutive failures</li>
              <li>Automatic failover to secondary provider (AWS SES)</li>
              <li>Provider abstraction layer makes switching transparent</li>
              <li>Queue keeps growing → process backlog when provider recovers</li>
            </ul>
          </section>

          <section>
            <h4>2. Push Token Invalidation</h4>
            <ul>
              <li>APNs/FCM return "invalid token" (user uninstalled app)</li>
              <li>Worker removes the invalid token from device token store</li>
              <li>If all tokens invalid → can't send push; fall back to email/SMS based on preferences</li>
            </ul>
          </section>

          <section>
            <h4>3. Duplicate Notifications</h4>
            <ul>
              <li>Kafka consumer commits offset after processing → if crash before commit, message re-processed</li>
              <li><strong>Solution</strong>: Check Redis dedup cache (<code>notification_id</code>) before calling provider</li>
              <li>Also: providers themselves deduplicate (APNs has <code>apns-collapse-id</code>)</li>
            </ul>
          </section>

          <section>
            <h4>4. Notification Storm (Bulk Campaign)</h4>
            <ul>
              <li>Marketing sends a campaign to 50M users at once</li>
              <li><strong>Solution</strong>:
                <ul>
                  <li>Separate Kafka topic/partition for bulk vs. transactional notifications</li>
                  <li>Bulk notifications are throttled (processed at controlled rate)</li>
                  <li>Transactional notifications (order confirmation) always prioritized</li>
                </ul>
              </li>
            </ul>
          </section>

          <section>
            <h4>5. User Device Offline</h4>
            <ul>
              <li>Push notification is sent to APNs/FCM but device is offline</li>
              <li>APNs/FCM handle this: they store the notification and deliver when device comes online</li>
              <li>We track status as "sent" (not "delivered") until device acks</li>
            </ul>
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
            <h3>Notification Grouping / Bundling</h3>
            <ul>
              <li>Instead of "User A liked your photo", "User B liked your photo" × 50 times</li>
              <li>Group into: "User A, User B, and 48 others liked your photo"</li>
              <li><strong>Implementation</strong>: Hold notifications in a buffer (Redis sorted set by user_id) for 5 minutes. If multiple notifications of same type arrive, merge them. Timer triggers the bundled notification</li>
            </ul>
          </section>

          <section>
            <h3>Priority Queue Implementation</h3>
            <CodeBlock language="text" code={`Kafka topics by priority:
  notifications_critical  → immediate processing, dedicated worker pool
  notifications_high      → normal processing
  notifications_normal    → best-effort
  notifications_low       → batched processing (hourly digest)`} />
          </section>

          <section>
            <h3>Analytics</h3>
            <ul>
              <li>Track delivery rate per channel, per provider</li>
              <li>Track open rates, click-through rates for emails</li>
              <li>Track notification-to-action conversion</li>
              <li>Store in ClickHouse for dashboarding</li>
            </ul>
          </section>

          <section>
            <h3>Quiet Hours / Timezone Handling</h3>
            <ul>
              <li>Store user's timezone in preferences</li>
              <li>Before sending, check if current time in user's timezone is within quiet hours</li>
              <li>If yes → schedule for delivery at quiet hours end (unless priority = critical)</li>
              <li>Use a <strong>scheduled notification queue</strong> backed by a distributed scheduler</li>
            </ul>
          </section>

          <section>
            <h3>Unsubscribe / Compliance</h3>
            <ul>
              <li>Every email must have an unsubscribe link (CAN-SPAM / GDPR)</li>
              <li>SMS requires opt-in (TCPA compliance)</li>
              <li>Push can be disabled at OS level (handle gracefully)</li>
              <li>Maintain a suppression list (bounced emails, unsubscribed users)</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Clarify channels upfront — push, email, SMS, in-app — each has different latency, cost, and delivery guarantees.</li>
              <li>Separate the hot path (accept notification request, return 202) from the async delivery pipeline via a durable message queue.</li>
              <li>Design per-channel workers with provider-specific rate limits (APNs, FCM, SendGrid, Twilio) and circuit breakers on provider failures.</li>
              <li>Store user preferences and suppression lists before enqueueing — GDPR/CAN-SPAM compliance is a first-class filter, not an afterthought.</li>
              <li>Use idempotency keys on the enqueue API so retries from client apps do not duplicate notifications.</li>
              <li>Quantify throughput with Back-of-the-Envelope Estimation: batch similar notifications, prioritize transactional over marketing.</li>
              <li>Common pitfall: synchronous delivery in the API handler — a slow SMS provider blocks the entire request and causes cascading timeouts.</li>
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
            <h3>Push vs Pull for Notification Delivery</h3>
            <CodeBlock language="text" code={`Push (Server-initiated) ⭐:
  Server pushes notification to client via APNs/FCM/WebSocket
  ✓ Real-time delivery (< 1 second)
  ✓ No wasted bandwidth (only sent when there's something to send)
  ✗ Requires persistent connection or OS-level push service
  ✗ APNs/FCM can throttle or drop notifications under load
  Best for: Real-time alerts, chat messages, critical notifications

Pull (Client-initiated):
  Client polls server: "Any new notifications?"
  ✓ Simple server-side implementation
  ✓ Client controls frequency
  ✗ Wastes bandwidth (most polls return nothing)
  ✗ Latency = poll interval (if polling every 30s, avg delay = 15s)
  Best for: Non-real-time (email digests, weekly summaries)

Hybrid:
  Push a lightweight "you have notifications" signal → client pulls full details
  ✓ Push is tiny (no payload, just a trigger)
  ✓ Client fetches exactly what it needs
  Used by: Instagram, Twitter (push wake-up → pull feed)`} />
          </section>

          <section>
            <h3>Why Kafka Per Channel (Not a Single Topic)?</h3>
            <CodeBlock language="text" code={`Single topic approach:
  All notifications → one "notifications" topic → one consumer group

  Problem: SMS delivery takes 2s; push takes 50ms; email takes 500ms
  A burst of 100K emails BLOCKS push notifications waiting in the same queue

Per-channel topics ⭐:
  notifications_push   → fast consumers (50ms avg)
  notifications_email  → medium consumers (500ms avg)
  notifications_sms    → slow consumers (2s avg)

  Each channel scales independently:
    Push: 20 consumers (high volume, fast)
    Email: 50 consumers (high volume, medium speed)
    SMS: 10 consumers (lower volume, slow provider)

  Bonus: If email provider is down, only email topic backs up.
         Push and SMS continue normally. Circuit breaker per channel.`} />
          </section>

          <section>
            <h3>At-Least-Once vs Exactly-Once vs At-Most-Once</h3>
            <CodeBlock language="text" code={`At-Most-Once:
  Send and forget. If delivery fails, don't retry.
  ✓ No duplicates ever
  ✗ Notifications can be lost
  Use for: Marketing, non-critical (better to miss than annoy with duplicates)

At-Least-Once ⭐ (Recommended for most):
  Retry on failure. May result in duplicates.
  ✓ No notification is ever lost
  ✗ User might get "You have a new message" twice
  Mitigation: Client-side deduplication by notification_id
  Use for: Transactional (order confirmation, OTP, alerts)

Exactly-Once:
  Guarantee each notification delivered exactly once.
  ✗ Extremely hard in distributed systems (requires idempotency + dedup)
  ✗ Higher latency (need to check dedup before every delivery)
  Implementation:
    Store notification_id in Redis SET → before sending, check if already sent
    TTL = 24 hours (dedup window)
  Use for: Financial alerts, critical one-time codes`} />
          </section>

          <section>
            <h3>Provider Failover Strategy</h3>
            <CodeBlock language="text" code={`For each channel, maintain primary and fallback providers:
  Email:  Primary: AWS SES  → Fallback: SendGrid → Fallback: Mailgun
  SMS:    Primary: Twilio   → Fallback: AWS SNS  → Fallback: MessageBird
  Push:   Primary: APNs/FCM → (no fallback — platform-specific)

Failover logic:
  try:
    primary_provider.send(notification)
  except ProviderError, Timeout:
    circuit_breaker.record_failure(primary)
    if circuit_breaker.is_open(primary):
      fallback_provider.send(notification)
    else:
      retry(primary, max_retries=2, backoff=exponential)

Circuit breaker thresholds:
  - Open after 5 consecutive failures OR > 50% error rate in last 60s
  - Half-open after 30 seconds → try 1 request → if success, close
  - Closed (healthy) → normal operation

Why not always use the cheapest provider?
  - Reliability varies (provider-specific outages)
  - Deliverability differs (SES has better inbox placement than some)
  - Regional performance (Twilio better in US, MessageBird better in EU)
  - Cost optimization: Route 80% through cheapest, 20% through most reliable`} />
          </section>

          <section>
            <h3>Template Engine: Server-Side vs Client-Side Rendering</h3>
            <CodeBlock language="text" code={`Server-side rendering (compile template + data → final content):
  Template: "Hi {{name}}, your order #{{order_id}} is confirmed!"
  Data: {name: "Alice", order_id: "12345"}
  Output: "Hi Alice, your order #12345 is confirmed!"

  ✓ Works for all channels (email, SMS, push — all get final content)
  ✓ Consistent rendering regardless of client
  ✗ Template changes require redeployment (unless stored in DB)

  Best practice: Store templates in DB (versioned), compile at runtime
  Cache compiled templates in Redis (TTL = 5 min)

Client-side rendering:
  Send template + data separately → client renders
  ✓ Reduces payload size (template cached on client)
  ✗ Only works for push/in-app (not email/SMS)
  ✗ Client must handle rendering logic`} />
          </section>
        </div>
      ),
    },
  ],
};
