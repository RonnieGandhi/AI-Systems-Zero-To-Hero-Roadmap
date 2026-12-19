import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";

const capacityRows = [
  { metric: "Daily active users (DAU)", calculation: "Given product assumption", value: "100M" },
  { metric: "Total notifications per day", calculation: "100M DAU x 10 per user", value: "1B (10 per user daily average)" },
  { metric: "Average notification throughput", calculation: "1B ÷ 86,400 seconds", value: "~11,574 / sec (peak 5x: ~60,000 / sec)" },
  { metric: "Push notifications volume", calculation: "60% of total traffic", value: "600M per day (~7,000 / sec avg)" },
  { metric: "Email notifications volume", calculation: "30% of total traffic", value: "300M per day (~3,500 / sec avg)" },
  { metric: "SMS notifications volume", calculation: "10% of total traffic", value: "100M per day (~1,150 / sec avg)" },
  { metric: "Average notification payload size", calculation: "Rendered message record with metadata", value: "~500 bytes" },
  { metric: "Daily storage ingestion rate", calculation: "1B x 500 bytes", value: "500 GB per day" },
  { metric: "Annual storage footprint", calculation: "500 GB x 365 days", value: "~182.5 TB per year" },
];

const sendNotifHttpExample = `POST /api/v1/notifications
Authorization: Bearer <service_token>
Content-Type: application/json

{
  "request_id": "9f8b4c2e-6d1a-4f5e-8b3c-1a2b3c4d5e6f",
  "user_ids": ["user_101", "user_102"],
  "notification_type": "order_shipped",
  "priority": "high",
  "channels": ["push", "email"],
  "template_id": "order_shipped_v2",
  "template_vars": {
    "order_id": "ORD-12345",
    "tracking_url": "https://track.example.com/ORD-12345"
  },
  "scheduled_at": null,
  "metadata": {
    "campaign_id": "spring_launch_2026"
  }
}

HTTP/1.1 202 Accepted
Content-Type: application/json

{
  "notification_id": "notif_7a8b9c0d-1e2f-3a4b-5c6d-7e8f9a0b1c2d",
  "status": "queued",
  "channels_targeted": ["push", "email"],
  "queued_at": "2026-03-13T10:00:00Z"
}`;

const clientApiInterface = `export type NotificationPriority = "critical" | "high" | "normal" | "low";
export type NotificationChannel = "push" | "email" | "sms" | "in_app";
export type DeliveryStatus = "queued" | "sent" | "delivered" | "read" | "failed" | "bounced";

export interface SendNotificationRequest {
  requestId: string;
  userIds: string[];
  notificationType: string;
  priority: NotificationPriority;
  channels?: NotificationChannel[];
  templateId: string;
  templateVars: Record<string, string>;
  scheduledAt?: string | null;
  metadata?: Record<string, string>;
}

export interface ChannelDeliveryStatus {
  status: DeliveryStatus;
  provider: string;
  sentAt?: string;
  deliveredAt?: string;
  failureReason?: string;
}

export interface NotificationStatusResponse {
  notificationId: string;
  userId: string;
  channels: Record<NotificationChannel, ChannelDeliveryStatus>;
  createdAt: string;
}

export interface NotificationServiceClient {
  send(request: SendNotificationRequest): Promise<{ notificationId: string; status: "queued" }>;
  getStatus(notificationId: string): Promise<NotificationStatusResponse>;
  getUserHistory(userId: string, page: number, limit: number): Promise<NotificationStatusResponse[]>;
}`;

const getStatusHttpExample = `GET /api/v1/notifications/notif_7a8b9c0d-1e2f-3a4b-5c6d-7e8f9a0b1c2d
Authorization: Bearer <service_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "notification_id": "notif_7a8b9c0d-1e2f-3a4b-5c6d-7e8f9a0b1c2d",
  "user_id": "user_101",
  "channels": {
    "push": {
      "status": "delivered",
      "provider": "APNs",
      "delivered_at": "2026-03-13T10:00:01.240Z"
    },
    "email": {
      "status": "sent",
      "provider": "AWS_SES",
      "sent_at": "2026-03-13T10:00:01.850Z"
    }
  }
}`;

const updatePrefsHttpExample = `PUT /api/v1/users/user_101/notification-preferences
Authorization: Bearer <user_token>
Content-Type: application/json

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
    "marketing": { "push": false, "email": true },
    "social": { "push": true, "email": false },
    "order_updates": { "push": true, "email": true, "sms": true }
  }
}

HTTP/1.1 200 OK
Content-Type: application/json

{
  "user_id": "user_101",
  "updated_at": "2026-03-13T10:05:00Z",
  "status": "updated"
}`;

const getHistoryHttpExample = `GET /api/v1/users/user_101/notifications?page=1&limit=20
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "notifications": [
    {
      "notification_id": "notif_7a8b9c0d-1e2f-3a4b-5c6d-7e8f9a0b1c2d",
      "type": "order_shipped",
      "title": "Your order has shipped!",
      "body": "Order ORD-12345 is on its way.",
      "channel": "push",
      "status": "read",
      "created_at": "2026-03-13T10:00:00Z"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 150
  }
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
    updated_at          TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE user_type_preferences (
    user_id             UUID,
    notification_type   VARCHAR(64),
    push_enabled        BOOLEAN DEFAULT TRUE,
    email_enabled       BOOLEAN DEFAULT TRUE,
    sms_enabled         BOOLEAN DEFAULT FALSE,
    PRIMARY KEY (user_id, notification_type)
);

CREATE TABLE user_device_tokens (
    user_id             UUID,
    device_token        VARCHAR(256),
    platform            VARCHAR(32), -- 'ios', 'android', 'web'
    app_version         VARCHAR(32),
    is_valid            BOOLEAN DEFAULT TRUE,
    last_active_at      TIMESTAMP WITH TIME ZONE,
    created_at          TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, device_token)
);`;

const notifLogSchema = `CREATE TABLE notification_log (
    user_id           UUID,
    created_at        TIMESTAMP,
    notification_id   UUID,
    notification_type VARCHAR,
    channel           VARCHAR,
    title             TEXT,
    body              TEXT,
    status            VARCHAR, -- queued, sent, delivered, read, failed, bounced
    metadata          MAP<TEXT, TEXT>,
    PRIMARY KEY (user_id, created_at, notification_id)
) WITH CLUSTERING ORDER BY (created_at DESC)
  AND default_time_to_live = 7776000; -- 90 days retention`;

const notifTemplatesSchema = `CREATE TABLE notification_templates (
    template_id     VARCHAR(128) NOT NULL,
    version         INT NOT NULL,
    channel         VARCHAR(16) NOT NULL, -- 'push', 'email', 'sms'
    language        VARCHAR(10) NOT NULL, -- 'en', 'es', 'de'
    subject         TEXT,                 -- used for email subject lines
    title           TEXT,                 -- used for push headers
    body_template   TEXT NOT NULL,        -- parameterized text: "Hello {{user_name}}, ..."
    html_template   TEXT,                 -- parameterized HTML structure for email
    active          BOOLEAN DEFAULT TRUE,
    created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (template_id, version, channel, language)
);`;

const kafkaEventDesign = `topics:
  push_notifications:
    partitions: 128
    partition_key: user_id # preserves per-user delivery order
    retention: 7 days
    replication_factor: 3
    min_insync_replicas: 2
  email_notifications:
    partitions: 64
    partition_key: user_id
    retention: 7 days
  sms_notifications:
    partitions: 32
    partition_key: user_id
    retention: 7 days
  notification_status:
    partitions: 32
    partition_key: notification_id
    retention: 30 days # delivery webhook audit trail

producer: Notification Service (executes validation, deduplication, and template rendering)
event_schema: { notification_id, request_id, user_id, channel, template_id, priority, payload, created_at }

consumer_groups:
  push-workers: "Persistent HTTP/2 connection pooling to APNs and FCM"
  email-workers: "SendGrid and AWS SES with automated circuit-breaker failover"
  sms-workers: "Twilio and Nexmo with regional country routing"
  status-tracker: "Streams delivery receipts into Cassandra and ClickHouse"
  dlq: "{channel}_notifications-dlq after 3 retries, with lag alerts above 60s"

execution_paths:
  synchronous: "Validate request -> Redis deduplication on request_id -> Enqueue to channel topics -> Return 202 Accepted"
  asynchronous: "Channel worker pools deliver to providers -> Delivery Tracker processes provider webhooks"`;

export const content: ProblemContent = {
  slug: "05-notification-system",
  quickCard: {
    kind: "hld",
    archetype: "A write-heavy fan-out to external providers where a fast 202 ingress is split from per-channel Kafka pipelines, so one slow provider never blocks the rest.",
    decisions: [
      { choice: "Return 202 once the message is validated, deduped and enqueued", why: "Provider latency never blocks the API, and 202 means durable acceptance, not delivery." },
      { choice: "One Kafka topic and worker pool per channel", why: "A slow SMS or email backlog lags only its own topic, so 50ms push traffic is not stuck behind 2s SMS calls." },
      { choice: "Redis `SET NX` on `request_id` with a 24-hour TTL", why: "At-least-once Kafka plus idempotency keys simulates exactly-once, since two-phase commit with providers is impractical." },
      { choice: "Partition topics by `user_id`", why: "Preserves chronological delivery order for each individual recipient." },
      { choice: "Preferences in PostgreSQL, delivery log in Cassandra", why: "Strong consistency makes opt-outs apply immediately, while the 90-day log needs write-optimized storage." },
    ],
    numbers: [
      { label: "notifications per day", value: "1 billion" },
      { label: "peak ingress per second", value: "60,000" },
      { label: "log storage per day", value: "500 GB" },
      { label: "P0 critical alert delivery latency", value: "p99 < 5 seconds" },
    ],
    failures: [
      { what: "FCM suffers a global outage", fix: "Queue push with an extended TTL, route P0 security alerts to SMS if the user opted in, and delay non-urgent sends until recovery." },
      { what: "Redis dedup cluster loses a node", fix: "Fail closed on marketing campaigns, fall back to relational dedup lookups for P0 transactional alerts, and restore replicas." },
      { what: "An upstream bug emits duplicate invoices to 2 million users", fix: "Pause the email consumer group, apply retroactive dedup by campaign identifier, and deploy a corrected idempotency key filter." },
    ],
    followUps: [
      "How do you broadcast a global incident email to 50 million users without hurting sender reputation?",
      "How do you stop 50 likes on one post from sending 50 separate pushes?",
      "How do quiet hours work across time zones, and which alerts bypass them?",
    ],
  },
  stars: 3,
  category: "infrastructure",
  difficulty: "easy",
  companies: ["Apple", "Meta", "Amazon", "Google", "Uber"],
  apiErrorDomains: ["queue"],
  relatedConcepts: [
    "17-message-queues-fundamentals",
    "25-circuit-breaker-retries-and-bulkheads",
    "04-scaling-0-to-1m-users",
    "31-system-design-interview-patterns",
    "39-real-time-delivery-websocket-sse-and-polling",
  ],
  seniorDepth: {
    slug: "05-notification-system",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "Multi-channel fan-out across push, SMS, and email, priority queues, idempotent deduplication keys, and per-user rate limits. Clearly isolate the hot enqueue path returning 202 Accepted from asynchronous delivery workers communicating with FCM, APNs, Twilio, and AWS SES.",
      arch50:
        "Template rendering pipelines, quiet-hours scheduling, device token lifecycle management, bounce suppression lists, and poison-message dead letter queues for malformed payloads.",
      arch75:
        "Staff-level depth: global broadcast incident blasts vs transactional per-user caps, cross-channel suppression rules, and regulatory compliance including TCPA, GDPR marketing consent, and PII masking in delivery logs.",
    },
    preamble: {
      prompt:
        "Design a notification system that delivers push notifications, SMS, and emails to users across global distributed platforms based on business events such as order updates, social interactions, and urgent security alerts. The system must support priority levels, custom user preferences, quiet hours, and end-to-end delivery tracking.",
      clarifyingQuestions: [
        {
          question: "What delivery latency SLA is expected across different notification types?",
          why: "Critical security alerts require priority queues with delivery under 5 seconds, whereas bulk marketing emails can tolerate several minutes of queue delay.",
        },
        {
          question: "Is delivery expected to be strictly exactly-once or at-least-once with deduplication?",
          why: "External notification providers duplicate webhooks and retry deliveries, making at-least-once transport combined with idempotency keys the standard architecture.",
        },
        {
          question: "Does the system need to enforce per-user daily caps and localized quiet hours?",
          why: "Daily caps prevent user notification fatigue, while quiet hours ensure compliance with regulations such as TCPA and GDPR.",
        },
        {
          question: "Who produces notification events: a centralized monolith or hundreds of distributed microservices?",
          why: "Microservice environments require standardized Kafka event schemas, schema registries, and robust ingress fan-in validation.",
        },
      ],
      inScope: [
        "Multi-channel delivery across push notifications, SMS, and email",
        "Priority scheduling and asynchronous queue decoupling",
        "User preferences, quiet-hours suppression, and regulatory opt-outs",
        "Idempotent deduplication and per-user token-bucket rate limiting",
        "Delivery receipt tracking, provider failover, and dead letter queues",
      ],
      outOfScope: [
        "In-app notification client UI component libraries",
        "Full WYSIWYG email marketing visual campaign builders",
        "Machine learning models for individual send-time optimization",
      ],
      assumptions: [
        "100 million daily active users producing 1 billion total notifications daily at peak",
        "Traffic breakdown: 60% push notifications, 30% email, and 10% SMS by volume",
        "At-least-once message transport via Kafka with a 24-hour Redis deduplication window",
      ],
    },
    probes: [
      {
        question: "How do you architect independent delivery paths for push notifications, SMS, and email?",
        answer:
          "A single ingress API validates incoming events, enriches user profiles with locale, registered devices, and opt-out preferences, persists the notification record, and publishes messages to channel-specific Kafka topics such as push.high, sms, and email.bulk. Dedicated worker pools then process each channel: push workers connect to FCM and APNs using stored device tokens, SMS workers route requests through Twilio, and email workers send pre-compiled MIME templates via AWS SES. Isolating channels into separate pipelines is critical because each channel operates under different delivery SLAs, provider rate limits, cost structures, and failure domains. For instance, SMS incurs per-segment carrier charges, whereas email accommodates high-volume bulk batching. Across all channels, events share a common schema containing the idempotency key, user identifier, template identifier, and payload hash.",
        level: "senior",
      },
      {
        question: "How do priority queues ensure that critical security alerts bypass bulk marketing backlogs?",
        answer:
          "Security alerts and critical updates route through dedicated high-priority topics from P0 through P3. P0 critical alerts are processed by an isolated consumer pool with zero batching to maintain queue delivery times under one second, while P3 marketing emails are heavily rate-limited and batched through SES. A Redis sorted set scheduler coordinates delayed sends such as scheduled reminders. Physically separating consumer groups ensures high-volume bulk email campaigns never starve P0 transactional alerts. When downstream providers like FCM throttle requests, workers apply backpressure by shedding low-priority P3 queues first.",
        level: "senior",
      },
      {
        question: "How does the system prevent sending duplicate notifications when upstream events fire multiple times?",
        answer:
          "To deduplicate identical events, the system computes an idempotency key from a hash of the user ID, event type, entity ID, and target channel. Ingress workers issue a Redis SET NX command with a 24-hour TTL before enqueueing, or enforce a unique constraint on the deduplication key in the database. When consumers read from Kafka with at-least-once semantics, workers verify the deduplication store before invoking downstream providers. Cross-channel deduplication further suppresses secondary channels if a user has already received an alert via push notification, unless their profile explicitly mandates delivery across all channels.",
        level: "staff",
      },
      {
        question: "How do you implement per-user rate limiting to prevent spam bursts such as 50 pushes in one minute?",
        answer:
          "Ingress services evaluate per-user token buckets in Redis to enforce limits such as 20 push notifications per hour and 5 SMS messages per day. Checking rate limits at the API gateway before message enqueueing minimizes wasted queue capacity and compute overhead. In addition to per-channel limits, the system enforces an aggregate daily cap across all channels. When a user exceeds their threshold, notifications are dropped with rate-limit telemetry metrics or collapsed into a periodic digest. A dedicated VIP override flag allows the security operations team to bypass rate limits during urgent account security events.",
        level: "senior",
      },
      {
        question: "How are device token invalidations, network timeouts, and provider errors handled?",
        answer:
          "When FCM returns a NotRegistered error or APNs returns an HTTP 410 Gone status indicating app uninstallation, workers immediately delete the stale token from the user devices table and cease retries. For SMS hard bounces, the worker flags the phone number as invalid. Transient 5xx server errors trigger exponential backoff with jitter and per-provider regional circuit breakers. Malformed payloads or invalid templates route directly to a dead-letter queue so poison messages do not block topic partitions.",
        level: "staff",
      },
      {
        question: "How do you safely broadcast a global incident email to 50 million users without crashing providers?",
        answer:
          "Global broadcast emails are decoupled entirely from the real-time push and transactional paths. A dedicated batch orchestration job segments users, writes events to an email.bulk topic across sharded partitions, and regulates throughput according to provider sending quotas. Deliveries are staggered across several hours with per-ISP throttling to safeguard domain reputation, while including mandatory one-click unsubscribe headers. In parallel, operations teams publish status page updates and in-app banners for immediate real-time visibility.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Synchronous Monolith with Direct Provider SDK Calls",
        description:
          "Application handlers invoke external provider SDKs synchronously during web requests. While simple to deploy, provider latency spikes and network failures directly block upstream API worker threads.",
        components: ["Monolithic Web Server", "Inline APNs/Twilio SDKs", "Relational Database"],
        trigger: "Provider outages and latency spikes cause cascading HTTP thread pool exhaustion.",
      },
      {
        phase: "Phase 2: Asynchronous Distributed Pipeline with Channel Queues",
        description:
          "Ingress APIs return 202 Accepted immediately after enqueueing events to channel-specific Kafka topics. Dedicated worker pools consume each channel with Redis deduplication and token-bucket rate limiting.",
        components: ["Notification Ingress Service", "Kafka Event Bus", "Channel Worker Pools", "Redis Dedup Store", "PostgreSQL Preferences"],
        trigger: "Traffic surges to tens of thousands of messages per second with distinct channel SLAs.",
      },
      {
        phase: "Phase 3: Global Federated Delivery with Compliance and Digest Engine",
        description:
          "Deploy regional SMS sender identities, automated provider failover, a periodic notification bundling digest engine, and real-time ClickHouse delivery funnel analytics.",
        components: ["Regional Provider Gateways", "Digest Bundling Service", "ClickHouse Analytics", "Regulatory Opt-Out Sync"],
        trigger: "Global compliance mandates audit-traceable opt-out lists, localized data residency, and high-volume broadcast blasts.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "P0 critical alert delivery latency",
          target: "p99 < 5 seconds",
          rationale: "Ensures urgent security, fraud, and login two-factor alerts reach users immediately",
        },
        {
          metric: "Transactional delivery success rate",
          target: "99.5%",
          rationale: "Measures successful delivery across providers after automated retries, excluding invalid device tokens",
        },
        {
          metric: "Deduplication false-send rate",
          target: "0 (absolute)",
          rationale: "Duplicate one-time passwords or order notifications cause customer confusion and substantial carrier costs",
        },
        {
          metric: "Ingress API availability",
          target: "99.99%",
          rationale: "The message enqueue path must remain operational even when third-party delivery providers experience outages",
        },
      ],
      incidents: [
        {
          scenario: "FCM experiences a global push notification outage",
          detection: "Push worker error rates reach 100% and provider status dashboards report degradation",
          mitigation:
            "Queue push notifications with an extended TTL, route P0 security alerts to SMS if the user opted in, and delay non-urgent notifications until the provider recovers.",
        },
        {
          scenario: "Upstream billing service bug emits duplicate invoices to 2 million users",
          detection: "AWS SES complaint rates spike alongside surges in customer support inquiries",
          mitigation:
            "Temporarily pause the email consumer group, apply retroactive deduplication by campaign identifier, and deploy a corrected idempotency key filter.",
        },
        {
          scenario: "Redis deduplication cluster experiences node failure",
          detection: "Ingress error alarms trigger on failed Redis commands",
          mitigation:
            "Fail closed on non-critical marketing campaigns, fall back to relational database deduplication lookups for P0 transactional alerts, and restore Redis replicas.",
        },
      ],
      costDrivers: [
        "SMS carrier fees: $0.01 to $0.08 per message segment, which dominates operational spend if SMS traffic expands",
        "Email delivery infrastructure: highly cost-effective at scale, though attachment storage and dedicated IP warmups add expenses",
        "Kafka log retention: provisioned for 7 days of raw event replay and compliance audit requirements",
      ],
      multiRegion:
        "Users are assigned to their home region to satisfy data residency requirements, with notification events processed locally. Cross-region routing is reserved exclusively for global P0 security alerts. Provider credentials and sender IDs are managed on a per-region basis. Preferences replicate asynchronously across regions, with a fail-closed policy that honors marketing opt-outs during replication lag windows.",
    },
  },
  title: "Design a Notification System (Push, Email, SMS)",
  order: 5,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Scope the core capabilities with the interviewer upfront. The system must support multi-channel delivery across push, email, and SMS, handle user preferences and scheduling, and track delivery lifecycles reliably.
          </p>
          <ul>
            <li>Deliver notifications across multiple channels: <strong>Push (iOS, Android, Web)</strong>, <strong>Email</strong>, and <strong>SMS</strong>.</li>
            <li>Support both <strong>real-time</strong> delivery (under 5 seconds) and <strong>scheduled</strong> future delivery.</li>
            <li>Enforce <strong>user preferences</strong>, allowing users to opt into or out of specific channels per notification category.</li>
            <li>Support <strong>dynamic templating</strong> with localized variable substitution across languages and device formats.</li>
            <li>Execute <strong>bulk broadcast campaigns</strong> (such as promotional updates to 10 million users) without starving transactional alerts.</li>
            <li>Track end-to-end <strong>delivery lifecycle status</strong>: queued, sent, delivered, read, failed, and bounced.</li>
            <li>Enforce <strong>rate limits and daily caps</strong> per user to prevent notification fatigue and spam.</li>
            <li>Support <strong>notification bundling and digests</strong> (such as collapsing multiple social likes into a single summary).</li>
            <li>Enforce <strong>priority levels</strong>: critical (immediate), high, normal, and low (batched).</li>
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
          <p>
            Delivery reliability, channel isolation, and sub-second ingress latency are foundational non-functional requirements. The system must handle third-party provider downtime gracefully.
          </p>
          <ul>
            <li><strong>High Throughput</strong>: Support over 1 million notifications per minute cluster-wide with peak traffic exceeding 60,000 requests per second.</li>
            <li><strong>Low Latency</strong>: Deliver real-time P0 notifications to end-user devices within 1 to 2 seconds under normal network conditions.</li>
            <li><strong>High Reliability</strong>: Ensure at-least-once message delivery so that no valid notification is dropped silently.</li>
            <li><strong>Horizontal Scalability</strong>: Scale to 100 million daily active users generating billions of notifications daily.</li>
            <li><strong>Channel Fault Tolerance</strong>: An outage in an external provider (such as an SMS carrier) must never block or degrade other channels.</li>
            <li><strong>Best-Effort Ordering</strong>: Preserve chronological delivery order for sequential notifications sent to an individual user.</li>
            <li><strong>Idempotency</strong>: Prevent duplicate sends when client apps or upstream services retry requests.</li>
            <li><strong>Extensibility</strong>: Support seamless addition of new channels (such as WhatsApp, Slack, or webhook integrations) without modifying core ingress logic.</li>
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
          <p>
            Evaluate daily notification volumes and queue depth requirements to size worker pools and storage retention buffers across peak operating windows.
          </p>
          <CapacityTable rows={capacityRows} />
          <h4>Throughput and Storage Sizing Details</h4>
          <ul>
            <li><strong>Peak Ingress Rate</strong>: 1 billion daily notifications average roughly 11,574 requests per second. Factoring in a 5x peak traffic multiplier during flash sales yields a target peak ingress of approximately 60,000 notifications per second.</li>
            <li><strong>Channel Distribution</strong>: Push accounts for 600 million daily messages (~7,000/sec avg), email accounts for 300 million (~3,500/sec avg), and SMS represents 100 million (~1,150/sec avg).</li>
            <li><strong>Log Storage Footprint</strong>: Storing 500-byte notification records for 1 billion daily notifications generates 500 GB of logs daily, requiring roughly 45 TB for a 90-day retention window in Cassandra.</li>
          </ul>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              Interview strategy: Emphasize the synchronous and asynchronous split early. The ingress API returns a 202 Accepted status immediately after validating, checking deduplication, and enqueueing the message into Kafka. Returning 202 Accepted acknowledges durable acceptance for asynchronous processing rather than guaranteed or completed delivery to the end user.
            </p>
          </div>
          <p>
            The architecture separates synchronous request intake from asynchronous channel delivery. Internal services submit notifications through a central API layer that validates requests, filters opt-outs and quiet hours, enforces Redis deduplication and rate limits, renders channel-specific templates, and enqueues messages onto channel-specific Kafka topics before returning 202 Accepted.
          </p>
          <p>
            Independent worker pools consume from dedicated Kafka topics to communicate with external delivery providers such as APNs, FCM, AWS SES, and Twilio. As providers emit delivery receipts, an asynchronous Delivery Tracker service streams status updates into Cassandra for notification history and ClickHouse for analytics dashboards.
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
            Deconstructing the notification architecture reveals how the ingress gateway, template rendering engine, Kafka event bus, and worker pools maintain isolation across channels.
          </p>

          <section>
            <h3>Notification Service (Ingress API Gateway)</h3>
            <p>
              The API layer serves as the single ingress point for all internal microservices. It validates request payloads, verifies recipient preferences and quiet hours, renders localized templates, and fans out messages to channel-specific Kafka topics before returning an immediate 202 Accepted response.
            </p>
            <ul>
              <li><strong>Validation</strong>: Enforces schema correctness, verifies user existence, and confirms template availability.</li>
              <li><strong>Preference Filtering</strong>: Queries cached user preferences to suppress channels the user has disabled for that notification category.</li>
              <li><strong>Rate Limiting</strong>: Executes token-bucket checks in Redis to enforce per-user channel thresholds (such as a maximum of 10 push notifications per hour).</li>
              <li><strong>Quiet Hours Evaluation</strong>: Converts the current timestamp to the user&apos;s local timezone and defers non-critical notifications until the quiet window concludes.</li>
              <li><strong>Idempotency Enforcement</strong>: Checks the <code>request_id</code> against Redis using a <code>SET NX</code> command with a 24-hour expiration to prevent duplicate enqueueing.</li>
            </ul>
          </section>

          <section>
            <h3>Template Rendering Pipeline</h3>
            <p>
              After preference and quiet-hours checks pass, the API layer resolves the corresponding <code>template_id</code> and user locale from PostgreSQL. It substitutes dynamic parameters (such as customer name and tracking links) to produce channel-tailored payloads: push headers under 256 characters, full responsive HTML email MIME bodies, and segment-optimized SMS text.
            </p>
            <p>
              Pre-rendering templates at the API layer allows downstream channel workers to operate as lightweight delivery agents that never execute secondary database lookups.
            </p>
          </section>

          <section>
            <h3>User Preferences and Suppression Service</h3>
            <p>
              User preferences and global suppression lists reside in PostgreSQL to guarantee strong consistency, ensuring marketing opt-outs take effect immediately without violating regulatory compliance standards.
            </p>
            <ul>
              <li><strong>Granular Settings</strong>: Configurable per notification category (marketing, transactional, social) and per channel (push, email, SMS).</li>
              <li><strong>Suppression Registry</strong>: Maintains bounced email addresses, unsubscribed phone numbers, and invalidated push tokens to prevent repetitive failed deliveries.</li>
            </ul>
          </section>

          <section>
            <h3>Kafka Message Bus and Topic Topology</h3>
            <p>
              Kafka isolates high-volume marketing traffic from critical alerts and buffers transient downstream provider slowdowns. Topics are partitioned by <code>user_id</code> to preserve strict chronological ordering for each individual recipient.
            </p>
            <ul>
              <li><strong>Dedicated Channel Topics</strong>: <code>push_notifications</code>, <code>email_notifications</code>, <code>sms_notifications</code>, and <code>notification_status</code>.</li>
              <li><strong>Durable Asynchronous Decoupling</strong>: Configured with a replication factor of 3 and <code>min.insync.replicas=2</code>, supporting a 7-day retention period. Kafka guarantees at-least-once message delivery to worker pools, while final handset delivery depends on provider responses and retries.</li>
              <li><strong>Blast Isolation</strong>: If an external email provider experiences latency, only the email topic accumulates lag while push notifications and SMS alerts proceed uninterrupted.</li>
            </ul>
          </section>

          <section>
            <h3>Push Notification Worker Pool</h3>
            <p>
              Push workers manage persistent HTTP/2 connections to Apple Push Notification service (APNs) and Firebase Cloud Messaging (FCM), minimizing handshake latency across high-throughput bursts.
            </p>
            <ul>
              <li><strong>Connection Pooling</strong>: Reuses warm HTTP/2 multiplexed connections to avoid per-message TLS handshake overhead.</li>
              <li><strong>Token Invalidation Handling</strong>: When APNs returns an HTTP 410 Gone or FCM returns a NotRegistered error, workers flag the device token as invalid in PostgreSQL to suppress future attempts.</li>
            </ul>
          </section>

          <section>
            <h3>Email Worker Pool</h3>
            <p>
              Email workers ingest pre-compiled MIME payloads from Kafka and dispatch them through primary and secondary delivery providers with automated circuit breakers.
            </p>
            <ul>
              <li><strong>Multi-Provider Routing</strong>: Routes bulk traffic through AWS SES and transactional alerts through SendGrid, failing over automatically if error rates rise.</li>
              <li><strong>Deliverability Guardrails</strong>: Enforces SPF, DKIM, and DMARC record signing while managing dedicated IP warmup schedules to safeguard domain reputation.</li>
            </ul>
          </section>

          <section>
            <h3>SMS Worker Pool</h3>
            <p>
              Because SMS carries significant per-segment carrier costs, SMS workers apply strict rate caps and dynamically route messages to the most cost-effective provider by destination country code.
            </p>
            <ul>
              <li><strong>Regional Routing</strong>: Directs domestic North American traffic through Twilio and international deliveries through regional aggregators like Sinch or MessageBird.</li>
              <li><strong>Segment Optimization</strong>: Validates character encodings (GSM-7 vs UCS-2) to avoid accidental multi-segment billing overhead.</li>
            </ul>
          </section>

          <section>
            <h3>Delivery Tracker and Telemetry Service</h3>
            <p>
              Delivery Tracker processes worker dispatch receipts and asynchronous provider webhooks to record lifecycle milestones in Cassandra and ClickHouse.
            </p>
            <ul>
              <li><strong>State Transitions</strong>: Tracks progression across <code>QUEUED</code>, <code>SENT</code>, <code>DELIVERED</code>, <code>READ</code>, <code>FAILED</code>, and <code>BOUNCED</code>, distinguishing between successful provider acceptance and confirmed handset delivery based on provider capabilities.</li>
              <li><strong>Storage Split</strong>: Writes notification records to Cassandra for fast user-facing inbox lookups and streams analytics events to ClickHouse for delivery funnel dashboards.</li>
            </ul>
          </section>

          <section>
            <h3>Event Bus Configuration Reference</h3>
            <p>
              The Kafka event bus schema and consumer group topology structure message flow across partitions and dead-letter queues:
            </p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
          <p>
            The system exposes RESTful HTTP endpoints for internal service integration, status querying, user preference management, and historical inbox access.
          </p>

          <section>
            <h3>Client API Type Definitions</h3>
            <p>TypeScript domain types defining notification payloads, priority tiers, and delivery status models:</p>
            <CodeBlock language="typescript" code={clientApiInterface} />
          </section>

          <section>
            <h3>Send Notification Endpoint</h3>
            <p>Primary ingress endpoint accepting notification dispatch requests with idempotency keys:</p>
            <CodeBlock language="http" code={sendNotifHttpExample} />
          </section>

          <section>
            <h3>Get Notification Status Endpoint</h3>
            <p>Retrieves per-channel delivery timestamps and provider feedback for a specific notification:</p>
            <CodeBlock language="http" code={getStatusHttpExample} />
          </section>

          <section>
            <h3>Update User Preferences Endpoint</h3>
            <p>Configures channel opt-ins, quiet-hours boundaries, and notification category rules:</p>
            <CodeBlock language="http" code={updatePrefsHttpExample} />
          </section>

          <section>
            <h3>Get User Notification History Endpoint</h3>
            <p>Paginated query returning recent notifications delivered to a user:</p>
            <CodeBlock language="http" code={getHistoryHttpExample} />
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
          <p>
            Data storage balances relational consistency for preferences and templates with high-throughput distributed stores for logs and caching.
          </p>

          <section>
            <h3>PostgreSQL: User Preferences and Device Tokens</h3>
            <p>
              Relational schemas enforce strict data integrity for user notification settings, channel opt-outs, and active mobile device tokens:
            </p>
            <CodeBlock language="sql" code={userPrefsSchema} />
          </section>

          <section>
            <h3>Cassandra: Notification Delivery Log</h3>
            <p>
              Cassandra provides write-optimized time-series storage partitioned by <code>user_id</code> with a default 90-day time-to-live expiration:
            </p>
            <CodeBlock language="sql" code={notifLogSchema} />
          </section>

          <section>
            <h3>MySQL: Parameterized Notification Templates</h3>
            <p>
              Templates are stored with composite primary keys supporting versioning, language localization, and channel formatting:
            </p>
            <CodeBlock language="sql" code={notifTemplatesSchema} />
          </section>

          <section>
            <h3>Redis Key Structure: Deduplication and Rate Limiting</h3>
            <p>
              In-memory data structures enforce request deduplication windows and hourly token-bucket rate limits:
            </p>
            <ContentTable
              headers={["Purpose", "Key", "Value and TTL"]}
              rows={[
                { purpose: "Deduplication key (expires after 24 hours)", key: "notif:dedup:{request_id}", value: "1; TTL: 86400" },
                { purpose: "Per-user hourly rate limiter counter", key: "notif:rate:{user_id}:{channel}:{hour}", value: "Integer counter incremented via INCR; TTL: 3600" },
                { purpose: "Active device tokens cache", key: "device_tokens:{user_id}", value: "SET of serialized {device_token, platform, app_version, last_active}" },
              ]}
            />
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
          <p>
            External provider outages, duplicate deliveries, and burst-traffic spikes require layered resilience mechanisms.
          </p>

          <h3>Resilience Strategy Matrix</h3>
          <ContentTable
            headers={["Technique", "Application Mechanism"]}
            rows={[
              {
                technique: "Kafka Broker Durability",
                application: "Replication factor of 3 with min.insync.replicas=2 ensures notifications survive broker failures without data loss.",
              },
              {
                technique: "Consumer Group Rebalancing",
                application: "If a worker instance crashes, Kafka automatically rebalances partitions across surviving workers within seconds.",
              },
              {
                technique: "Exponential Backoff with Jitter",
                application: "Transient 5xx errors from APNs, FCM, or SendGrid trigger retries with randomized backoff delays to prevent thundering herds.",
              },
              {
                technique: "Dead Letter Queue (DLQ)",
                application: "Malformed payloads or unrecoverable provider rejections move to a channel DLQ after 3 failed retries for investigation.",
              },
              {
                technique: "Idempotent Processing Gate",
                application: "Workers verify Redis deduplication keys before executing external provider API calls to prevent duplicate sends.",
              },
              {
                technique: "Provider Circuit Breakers",
                application: "Monitors consecutive provider errors and trips open after 5 consecutive failures, routing traffic to secondary providers.",
              },
            ]}
          />

          <h3>Problem-Specific Failure Handling</h3>

          <section>
            <h4>1. Downstream Provider Outages (e.g., SendGrid Downtime)</h4>
            <ul>
              <li>Circuit breakers trip after 5 consecutive request failures or when error rates exceed 50% across a 60-second window.</li>
              <li>Traffic automatically shifts to secondary providers such as AWS SES without requiring manual operator intervention.</li>
              <li>If all providers for a channel fail, messages buffer safely in Kafka topics until provider connectivity recovers.</li>
            </ul>
          </section>

          <section>
            <h4>2. Mobile Device Token Invalidation</h4>
            <ul>
              <li>When APNs or FCM returns an invalid-token response after an app uninstallation, the worker marks the token invalid in the database.</li>
              <li>Future notifications skip the invalidated token, and if no valid tokens remain, the system falls back to email or SMS if allowed by user preferences.</li>
            </ul>
          </section>

          <section>
            <h4>3. Duplicate Notification Mitigation</h4>
            <ul>
              <li>Kafka consumers commit offsets only after receiving provider acknowledgment, meaning that if a worker crashes before completing the commit, the message is re-delivered to another worker.</li>
              <li>Workers check the Redis deduplication cache using <code>notification_id</code> before dispatching to the external provider.</li>
              <li>Provider-native deduplication headers (such as <code>apns-collapse-id</code> for iOS) provide an additional safety net.</li>
            </ul>
          </section>

          <section>
            <h4>4. Broadcast Campaign Surges (Marketing Blasts)</h4>
            <ul>
              <li>Bulk promotional campaigns publish to low-priority Kafka partitions with dedicated rate-limited worker pools.</li>
              <li>Transactional alerts (such as password resets and order confirmations) publish to dedicated high-priority topics with isolated consumer instances to prevent head-of-line blocking.</li>
            </ul>
          </section>

          <section>
            <h4>5. Offline Recipient Devices</h4>
            <ul>
              <li>Push notifications dispatched while a user&apos;s device is disconnected are buffered by APNs and FCM until the device reconnects.</li>
              <li>The notification status remains in the <code>SENT</code> state until the device emits a delivery receipt, updating the record to <code>DELIVERED</code>.</li>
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
          <p>
            Advanced topics evaluate notification bundling, priority queues, quiet-hours timezone logic, and compliance standards.
          </p>

          <section>
            <h3>Notification Grouping and Digest Bundling</h3>
            <p>
              To prevent flooding users with high-frequency social events (such as 50 likes on a post), the system buffers events in a Redis sorted set for 5 minutes. When the timer fires, the engine collapses individual items into a single consolidated summary notification (for example, &quot;User A, User B, and 48 others liked your photo&quot;).
            </p>
          </section>

          <section>
            <h3>Priority Queue Routing Architecture</h3>
            <p>
              Kafka topics are partitioned by priority tier, ensuring critical alerts receive immediate processing resources:
            </p>
            <ContentTable
              headers={["Topic", "Allocation"]}
              rows={[
                { topic: "notifications_critical", allocation: "Dedicated non-batched worker pool with p99 delivery latency under 5 seconds" },
                { topic: "notifications_high", allocation: "Standard transactional processing for order updates and account changes" },
                { topic: "notifications_normal", allocation: "General activity alerts and social updates" },
                { topic: "notifications_low", allocation: "Batched marketing campaigns and periodic digest summaries" },
              ]}
            />
          </section>

          <section>
            <h3>Delivery Funnel Analytics</h3>
            <ul>
              <li>Tracks real-time delivery conversion rates across providers to detect regional carrier anomalies.</li>
              <li>Captures email open rates and link click-through metrics via tracking pixels and redirect gateways.</li>
              <li>Streams status events into ClickHouse for operational monitoring dashboards and SLA tracking.</li>
            </ul>
          </section>

          <section>
            <h3>Quiet Hours and Timezone Processing</h3>
            <ul>
              <li>Maintains user timezone preferences and checks whether the current local time falls within configured quiet hours.</li>
              <li>Non-critical notifications arriving during quiet hours are routed to a delayed scheduling queue and dispatched once quiet hours end.</li>
              <li>Critical P0 security alerts bypass quiet-hours restrictions to ensure urgent safety notifications deliver immediately.</li>
            </ul>
          </section>

          <section>
            <h3>Regulatory Compliance and Privacy Standards</h3>
            <ul>
              <li>Includes mandatory one-click unsubscribe links and physical mailing headers in all marketing emails (CAN-SPAM and GDPR).</li>
              <li>Enforces verifiable opt-in verification and opt-out keywords (such as STOP) for all SMS workflows (TCPA compliance).</li>
              <li>Sanitizes personally identifiable information (PII) from payload logs before streaming records to analytics data warehouses.</li>
            </ul>
          </section>

          <section>
            <h3>Related Problems and Concepts</h3>
            <p>
              Multi-channel fan-out patterns connect directly to offline push notifications in <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">Design a Real-Time Chat System</Link> and scheduled reminders in <Link prefetch={false} href="/system-design/problems/100-shared-calendar-system" className="content-internal-link">Design a Shared Calendar</Link>. Distributed idempotency and deduplication mechanisms mirror patterns in <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Design a Payment Gateway</Link>. Review foundational architectural concepts in <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link>, <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Circuit Breaker, Retries, and Bulkheads</Link>, <Link prefetch={false} href="/system-design/core-concepts/04-scaling-0-to-1m-users" className="content-internal-link">Scaling 0 to 1M Users</Link>, and <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">System Design Interview Patterns</Link>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-Minute Interview Strategy</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on the synchronous ingress split, Kafka channel isolation, and deduplication before diving into worker pool failover.</p>
                <ul className="minute-cut-list">
                  <li>Requirements and Channel Scope Definition (5 min)</li>
                  <li>High-Level Architecture and Synchronous/Asynchronous Split (6 min)</li>
                  <li>Kafka Topic Partitioning and Deduplication Pipeline (5 min)</li>
                  <li>Channel Worker Pools and Provider Circuit Breakers (5 min)</li>
                  <li>User Preferences, Quiet Hours, and Compliance Guardrails (4 min)</li>
                </ul>
              </li>
              <li>Clarify channel requirements upfront across push, email, SMS, and in-app, highlighting their differing latency targets, cost models, and delivery guarantees.</li>
              <li>Separate the synchronous ingress path (returning 202 Accepted) from asynchronous delivery workers using durable Kafka message queues.</li>
              <li>Design dedicated worker pools per channel with provider-specific connection pooling, rate limiters, and automated circuit breakers.</li>
              <li>Evaluate user preferences and suppression lists at the API gateway before enqueueing to guarantee immediate compliance with opt-out rules.</li>
              <li>Apply Redis-backed idempotency keys on the enqueue API to ensure upstream retries do not produce duplicate notifications.</li>
              <li>Walk through capacity calculations, explaining how priority partitioning prevents high-volume marketing blasts from starving critical transactional alerts.</li>
              <li>Highlight the common pitfall of calling external providers synchronously in web request handlers, which causes cascading timeouts when providers slow down.</li>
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
          <p>
            Designing a large-scale notification platform requires evaluating delivery patterns, queue topology isolation, transport reliability semantics, and multi-provider failover strategies.
          </p>

          <section>
            <h3>Push vs Pull for Notification Delivery</h3>
            <p>
              Choosing between server-initiated push delivery and client-initiated polling determines real-time latency and network efficiency.
            </p>
            <ContentTable
              headers={["Delivery Paradigm", "Operational Mechanism", "Advantages", "Disadvantages"]}
              rows={[
                {
                  approach: "Server-Initiated Push ⭐",
                  how: "Servers push messages to clients via APNs, FCM, or persistent WebSockets",
                  pros: "Sub-second real-time delivery with zero wasted bandwidth when idle",
                  cons: "Requires persistent connection management and remains subject to provider throttling",
                },
                {
                  approach: "Client-Initiated Pull",
                  how: "Client applications periodically poll the server for new notification items",
                  pros: "Simple server implementation where client applications control query frequency",
                  cons: "Wastes bandwidth on empty polls and introduces latency bounded by polling interval",
                },
                {
                  approach: "Hybrid Signal and Fetch",
                  how: "Server sends a lightweight push notification trigger while client fetches full payload upon receipt",
                  pros: "Minimizes push payload overhead while allowing clients to retrieve updated context",
                  cons: "Introduces secondary network round-trip on notification open",
                },
              ]}
            />
          </section>

          <section>
            <h3>Channel-Specific Topics vs Unified Topic Architecture</h3>
            <p>
              Partitioning Kafka topics by delivery channel prevents slow providers from introducing head-of-line blocking across the system.
            </p>
            <ContentTable
              headers={["Queue Architecture", "Structural Design", "Trade-off Assessment"]}
              rows={[
                {
                  factor: "Single Unified Topic",
                  lsm: "All notifications stream into a single shared topic consumed by a unified worker pool",
                  btree: "A backlog in slow SMS delivery (2s per request) or bulk email blasts blocks fast push notifications (50ms) in the same queue.",
                },
                {
                  factor: "Dedicated Channel Topics ⭐",
                  lsm: "Separate Kafka topics for push, email, and SMS with independent consumer groups",
                  btree: "Enables independent horizontal scaling and ensures SendGrid slowdowns isolate strictly to email without degrading push alerts.",
                },
              ]}
            />
          </section>

          <section>
            <h3>Delivery Guarantees: At-Least-Once vs Exactly-Once</h3>
            <p>
              Distributed notification systems balance delivery guarantees against latency overhead and deduplication complexity.
            </p>
            <ContentTable
              headers={["Delivery Guarantee", "Implementation Mechanism", "Recommended Workload"]}
              rows={[
                {
                  factor: "At-Most-Once",
                  lsm: "Dispatch and forget with zero retries on provider failure",
                  btree: "Acceptable for non-critical marketing broadcasts where missing a delivery is preferable to duplicate spam.",
                },
                {
                  factor: "At-Least-Once with Dedup ⭐",
                  lsm: "Retry on provider failure combined with Redis deduplication keys and client-side deduplication",
                  btree: "Recommended for transactional notifications (order confirmations, security alerts, one-time passwords).",
                },
                {
                  factor: "Strict Exactly-Once",
                  lsm: "Two-phase commit and distributed locking across provider calls",
                  btree: "Impractical at scale due to external provider boundaries, but simulated effectively via at-least-once transport with idempotency keys.",
                },
              ]}
            />
          </section>

          <section>
            <h3>Provider Failover and Routing Strategy</h3>
            <p>
              Managing multiple external delivery providers protects against third-party outages while optimizing delivery costs and deliverability rates.
            </p>
            <ContentTable
              headers={["Channel", "Primary Provider", "Secondary Fallback", "Routing Criteria"]}
              rows={[
                {
                  factor: "Email Delivery",
                  lsm: "AWS SES (cost-effective high-volume tier)",
                  btree: "SendGrid or Mailgun for transactional failover and specialized deliverability tools",
                },
                {
                  factor: "SMS Messaging",
                  lsm: "Twilio (high deliverability in North America)",
                  btree: "Sinch or MessageBird for regional international cost optimization and carrier failover",
                },
                {
                  factor: "Push Notifications",
                  lsm: "APNs (iOS) and FCM (Android / Web)",
                  btree: "Platform-specific targets with zero cross-platform provider substitution",
                },
              ]}
            />
          </section>
        </div>
      ),
    },
  ],
};
