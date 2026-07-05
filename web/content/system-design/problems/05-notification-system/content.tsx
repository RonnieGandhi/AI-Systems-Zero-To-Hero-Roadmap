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



const kafkaEventDesign = `Topic: push_notifications
  Partitions: 128
  Partition key: user_id (preserves per-user delivery order)
  Retention: 7 days
  Replication factor: 3, min.insync.replicas: 2

Topic: email_notifications
  Partitions: 64
  Partition key: user_id
  Retention: 7 days

Topic: sms_notifications
  Partitions: 32
  Partition key: user_id
  Retention: 7 days

Topic: notification_status
  Partitions: 32
  Partition key: notification_id
  Retention: 30 days (delivery webhook audit trail)

Producer: Notification Service (after validate + dedup + template render)
  Event: { notification_id, request_id, user_id, channel, template_id, priority, payload, created_at }
Consumer groups (per channel):
  1. push-workers — APNs/FCM with connection pooling
  2. email-workers — SendGrid/SES with provider failover
  3. sms-workers — Twilio/Nexmo with per-country routing
  4. status-tracker — writes delivery receipts to Cassandra + ClickHouse
  DLQ: {channel}_notifications-dlq after 3 retries; lag alert > 60s

Sync path: validate → Redis dedup (request_id) → fan-out to channel topics → return 202
Async path: channel workers deliver; Delivery Tracker ingests provider webhooks`;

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
      "100M DAU, 1B notifications/day peak",
      "60% push / 30% email / 10% SMS by volume",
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
        <>
          <p>Scope this with your interviewer: push, email, and SMS delivery are the core channels. Confirm templating, user preferences, scheduling, and whether analytics are in-band.</p>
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
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Delivery reliability and channel-specific latency matter more than sub-second API response. Your interviewer will ask about retries, idempotency, and whether marketing blasts can starve transactional alerts.</p>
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
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
        <p>Queue depth and daily volume tell you how many workers per channel you need and how long events can buffer. Quantify peak vs average — marketing bursts are what break naive single-queue designs.</p>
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
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: return 202 after enqueue, not after delivery — a slow SMS provider must never block your API thread.</p>
          </div>
          <p>
            Walk left to right: API accepts a notification request, we persist it, enqueue by channel, and fan out to provider adapters. Each channel has its own retry and rate-limit logic.
          </p>
          <p>
            In the interview, emphasize the sync/async split: producers get a 202 after enqueue, never waiting on Twilio or
            APNs latency. At 1B notifications/day (~12K/sec, 60K peak), the diagram below shows how the hot enqueue path
            stays isolated from the delivery pipeline so a slow email provider cannot block push alerts.
          </p>
          <p>
            Separate topics per channel (push, email, SMS) so a 100K-email marketing burst cannot head-of-line block a P0
            security push. Preference and dedup filters run before enqueue — a stale opt-out is a compliance failure, not a
            retry problem downstream.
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
          <p>
            We&apos;ll separate the orchestration layer from channel-specific delivery — that&apos;s how you add new channels without rewriting the core.
            Start with the ingress API and dedup gate, then walk each channel worker and how retries differ per provider.
          </p>
          <section>
            <h3>Notification Service (API Layer)</h3>
            <p>
              The API layer is the single ingress for all internal producers. It validates the request, checks user
              preferences and quiet hours, renders templates, and fans out to channel-specific Kafka topics — then
              returns 202 without waiting for provider delivery.
            </p>
            <ul>
              <li><strong>Validation</strong>: Required fields, valid user IDs, template existence</li>
              <li><strong>Preference filter</strong>: Skip channels the user has opted out of (per type and per channel)</li>
              <li><strong>Rate limiting</strong>: Token bucket per user per channel (e.g., max 10 push/hour)</li>
              <li><strong>Quiet hours</strong>: Defer non-critical sends until the window ends (unless priority = critical)</li>
              <li><strong>Template render</strong>: Resolve <code>template_id + locale</code>, substitute variables, attach rendered payload to Kafka message</li>
              <li><strong>Idempotency</strong>: Each notification has a <code>request_id</code>; Redis <code>SET NX</code> dedup before enqueue</li>
            </ul>
            <p>Decoupling notification logic here means any microservice sends a simple POST — this service owns channel routing, compliance filters, and provider complexity.</p>
          </section>

          <section>
            <p>We&apos;ll walk through Template rendering pipeline next on the diagram.</p>
            <h3>Template rendering pipeline</h3>
            <p>
              After preference and quiet-hours checks, the API layer resolves <code>template_id + locale</code> from
              PostgreSQL, fetches variable bindings from the event payload (<code>{'{{order_id}}'}</code>,
              <code>{'{{user_name}}'}</code>), and renders channel-specific output: push title/body (≤256 chars),
              email MIME (HTML + plain-text fallback via MJML compile), SMS segment-limited text (160 chars × segment count).
              Rendered payloads are attached to the Kafka message so channel workers are dumb deliverers — they never
              re-fetch templates, which keeps push workers fast and isolates template bugs to the API tier.
            </p>
          </section>

          <section>
            <p>We&apos;ll walk through User Preferences &amp; Template Service next on the diagram.</p>
            <h3>User Preferences &amp; Template Service</h3>
            <p>
              Preferences and templates live in PostgreSQL because both need strong consistency — a stale opt-out is a
              compliance violation, and a missing template blocks the entire send path. Templates are versioned per
              channel and locale so push stays under 256 chars while email carries full HTML.
            </p>
            <ul>
              <li><strong>User preferences</strong>: Per notification type (marketing, order_update, social) and per channel (push, email, SMS), plus quiet hours and language</li>
              <li><strong>Templates</strong>: Variable substitution (<code>Hello {'{{'}user_name{'}}'}, your order {'{{'}order_id{'}}'} has shipped</code>), channel-specific formats, A/B variant support</li>
            </ul>
          </section>

          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
            <h3>Kafka (Message Queue)</h3>
            <p>
              Kafka sits between enqueue and delivery because channels have different SLAs — a burst of 100K marketing
              emails must not block a P0 security push waiting in the same queue. Separate topics per channel let each
              worker pool scale independently and replay after a bug fix.
            </p>
            <ul>
              <li><strong>Topics</strong>: <code>push_notifications</code>, <code>email_notifications</code>, <code>sms_notifications</code>, <code>notification_status</code> — partitioned by <code>user_id</code> for per-user ordering</li>
              <li><strong>Why Kafka</strong>: Millions of messages/sec throughput, durable replication (RF=3, <code>min.insync.replicas=2</code>), consumer-group scaling, 7-day replay</li>
              <li><strong>Isolation</strong>: If SendGrid is slow, only the email topic backs up; push and SMS continue normally</li>
            </ul>
          </section>

          <section>
            <p>Workers pull or receive jobs and report completion.</p>
            <h3>Push Worker Pool</h3>
            <p>
              Push workers are I/O-bound on persistent HTTP/2 connections to APNs and FCM. Each worker consumes from
              <code>push_notifications</code>, looks up device tokens, sends, and handles invalid-token responses by
              pruning stale entries from the device store.
            </p>
            <ul>
              <li><strong>APNs</strong>: iOS devices; HTTP/2 persistent connections; handle token invalidation on uninstall</li>
              <li><strong>FCM</strong>: Android and web; REST API; supports topic messaging for broadcast</li>
              <li><strong>Connection pooling</strong>: Reuse HTTP/2 sessions — connection setup dominates per-message cost</li>
            </ul>
          </section>

          <section>
            <p>Workers pull or receive jobs and report completion.</p>
            <h3>Email Worker Pool</h3>
            <p>
              Email workers render the pre-compiled MIME payload from the Kafka message and send via a primary provider
              with automatic failover. Bounce and complaint webhooks feed back into the suppression list so future sends
              skip dead addresses.
            </p>
            <ul>
              <li><strong>Providers</strong>: SendGrid primary, AWS SES failover, Mailgun tertiary</li>
              <li><strong>Deliverability</strong>: SPF, DKIM, DMARC; warm up IPs before bulk campaigns</li>
            </ul>
          </section>

          <section>
            <p>Workers pull or receive jobs and report completion.</p>
            <h3>SMS Worker Pool</h3>
            <p>
              SMS is the most expensive channel ($0.01–0.05 per segment) and the most regulated (TCPA opt-in, regional
              sender IDs). Workers apply strict per-user caps and route by country to the cheapest qualified provider.
            </p>
            <ul>
              <li><strong>Providers</strong>: Twilio, Nexmo/Vonage — regional routing for cost and deliverability</li>
              <li><strong>Flow</strong>: Same consume-and-deliver pattern as email, with segment-count limits on message body</li>
            </ul>
          </section>

          <section>
            <p>We&apos;ll walk through Delivery Tracker next on the diagram.</p>
            <h3>Delivery Tracker</h3>
            <p>
              Providers call back asynchronously with delivery receipts — sent, delivered, read, bounced. The tracker
              ingests these webhooks and writes status transitions to Cassandra so producers and users can query
              per-channel delivery state.
            </p>
            <ul>
              <li><strong>Status flow</strong>: <code>QUEUED → SENT → DELIVERED → READ → FAILED → BOUNCED</code></li>
              <li><strong>Storage</strong>: Cassandra notification log (high write throughput, time-series access by user)</li>
            </ul>
          </section>

          <section>
            <p>Pre-computed rankings live here so reads never sort at query time.</p>
            <h3>Redis (Deduplication Cache)</h3>
            <p>
              At-least-once Kafka delivery plus client retries means the same notification can arrive twice. Redis
              <code>SET NX</code> on <code>request_id</code> with a 24-hour TTL is the cheap gate before any provider
              call; the same cluster holds per-user rate-limit counters.
            </p>
            <ul>
              <li><strong>Dedup key</strong>: <code>SET notification:{'{'}request_id{'}'} 1 EX 86400 NX</code> — if key exists, skip send</li>
              <li><strong>Rate limits</strong>: <code>INCR notif:rate:{'{'}user_id{'}'}:{'{'}channel{'}'}:{'{'}hour{'}'}</code> with hourly TTL</li>
            </ul>
          </section>
          <section>
            <p>Analytics runs on a separate SLA from the hot path.</p>
            <h3>ClickHouse (Delivery Analytics)</h3>
            <p>
              Delivery funnel dashboards need columnar aggregation over billions of status events — PostgreSQL cannot
              scan fast enough. ClickHouse consumes from the <code>notification_status</code> Kafka topic for queries
              like P0 push p99 latency or SendGrid vs SES success rate.
            </p>
          </section>

          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              The bus design below ties together partition keys, consumer groups, and DLQ policy. Partitioning by
              <code>user_id</code> preserves per-user delivery order; separate consumer groups per channel let push,
              email, and SMS workers scale and fail independently.
            </p>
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
          <p>Sketch the send and status endpoints first. Batch send and preference APIs are common follow-ups.</p>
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
          <p>Notifications, templates, and user preferences live in different tables — match schema to query patterns.</p>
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
Topic: notification_status   (delivery webhook callbacks)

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
          <p>Provider outages and duplicate delivery are the failure scenarios to prepare for.</p>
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
          <p>Unsubscribe compliance, quiet hours, and priority queues show production maturity.</p>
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
            <h3>Related problems</h3>
            <p>
              Multi-channel fan-out patterns overlap with <strong>#07 Real-Time Chat</strong> (push for offline users)
              and calendar reminders in <strong>#100 Shared Calendar</strong>. Idempotency and dedup mirror <strong>#24 Payment Gateway</strong>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>channels upfront (5 min)</li>
                <li>Separate the hot path (accept notification request,… (6 min)</li>
                <li>Design per-channel workers with provider-specific rate… (5 min)</li>
                <li>Store user preferences and suppression lists before… (5 min)</li>
                <li>idempotency keys on the enqueue API so retries from… (4 min)</li>
              </ul>
            </li>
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
          <p>Compare push vs pull for each channel and when you'd use a message queue vs direct HTTP to providers.</p>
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
