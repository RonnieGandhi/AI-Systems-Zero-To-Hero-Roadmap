import type { SeniorDepth } from "../types";

/** Hand-crafted senior/staff depth for Notification System */
export const seniorDepth: SeniorDepth = {
  slug: "05-notification-system",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "Multi-channel fan-out (push/SMS/email), priority queues, idempotent dedup keys, and per-user rate limits. Separate hot path (enqueue) from delivery workers talking to FCM/APNs/Twilio/SES.",
    arch50:
      "Template rendering pipeline, quiet hours, device token lifecycle, bounce handling, and poison-message DLQ for bad payloads.",
    arch75:
      "Staff: global incident blast vs per-user caps, cross-channel dedup ('already notified via push'), and compliance (opt-out, regional SMS rules, PII in payload logs).",
  },
  preamble: {
    prompt:
      "Design a notification system that sends push notifications, SMS, and email to users based on events (order shipped, friend request, security alert). Support priorities, user preferences, and delivery status tracking.",
    clarifyingQuestions: [
      {
        question: "Real-time (< 5s) or best-effort batch delivery?",
        why: "Security alerts need priority queues; marketing email can lag minutes.",
      },
      {
        question: "Exactly-once delivery or at-least-once with dedup?",
        why: "Providers duplicate; idempotency keys and dedup store are standard.",
      },
      {
        question: "Per-user daily caps and quiet hours?",
        why: "Prevents notification fatigue and legal issues (TCPA, GDPR marketing consent).",
      },
      {
        question: "Who produces events — 100 microservices or one monolith?",
        why: "Kafka topic design, schema registry, and fan-in to notification service.",
      },
    ],
    inScope: [
      "Multi-channel delivery (push, SMS, email)",
      "Priority and scheduling",
      "User preferences and opt-out",
      "Dedup and per-user rate limiting",
      "Delivery status / retry",
    ],
    outOfScope: [
      "In-app notification UI component library",
      "Full email marketing campaign builder",
      "ML for send-time optimization",
    ],
    assumptions: [
      "100M DAU, 500M notifications/day peak",
      "10:1 push : SMS : email mix by volume",
      "At-least-once from event bus; dedup window 24h",
    ],
  },
  probes: [
    {
      question: "How do you architect push vs SMS vs email paths?",
      answer:
        "Single ingress API validates event → enrich user profile (locale, devices, opt-outs) → write notification record → publish to channel-specific Kafka topics (push.high, sms, email.bulk). Workers per channel: Push worker calls FCM/APNs with device tokens; SMS via Twilio; email via SES with MIME templates. Why split: different SLAs, rate limits, and failure modes — SMS costs money per segment; email allows batching. Shared: idempotency key, user_id, template_id, payload hash.",
      level: "senior",
    },
    {
      question: "Priority queues — how do security alerts jump the line?",
      answer:
        "Separate topics or priority levels (P0–P3). P0: dedicated consumer pool, no batching, max 1s queue time. P3 marketing: rate-limited, batched SES send. Redis sorted set scheduler for delayed sends ('remind in 1h'). Never let bulk email consumers starve P0 — physical isolation of consumer groups. Backpressure: if FCM throttles, shed P3 first.",
      level: "senior",
    },
    {
      question: "Dedup — same 'order shipped' event fired twice?",
      answer:
        "Idempotency key = hash(user_id + event_type + entity_id + channel). Redis SET NX with TTL 24h before enqueue; or DB unique constraint on dedup_key. At-least-once Kafka → consumer checks dedup store before calling provider. Staff: cross-channel dedup — user already got push, skip SMS unless preference says 'all channels'.",
      level: "staff",
    },
    {
      question: "Per-user rate limiting — 50 pushes in one minute?",
      answer:
        "Token bucket per user_id in Redis: e.g., 20 push/hour, 5 SMS/day. Check at ingress before enqueue — cheap. Separate limits per channel. Aggregate cap: max 100 notifications/day all channels. Exceed → drop with metric 'rate_limited' or collapse into digest (staff). VIP override flag for account security team.",
      level: "senior",
    },
    {
      question: "Device token invalidation and provider errors?",
      answer:
        "FCM returns NotRegistered → delete token from user_devices table, stop retrying. APNs 410 same. SMS hard bounce → mark phone invalid. Exponential backoff for 5xx; circuit breaker per provider region. DLQ for malformed templates — don't block partition.",
      level: "staff",
    },
    {
      question: "How do you send a global incident email to 50M users?",
      answer:
        "Not through real-time push path. Batch job: segment users, write to email.bulk topic with sharded partitions, SES sending limits (14/sec default — request increase), stagger over hours. Per-ISP throttling. Unsubscribe link mandatory. Parallel: status page + in-app banner for immediate visibility.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — Monolith + direct provider calls",
      description:
        "Synchronous send on event handler. Works to ~100/sec then blocks request path.",
      components: ["Monolith", "FCM/SES SDK inline"],
      trigger: "Provider latency and failures cascade to core API",
    },
    {
      phase: "Phase 2 — Async pipeline",
      description:
        "Kafka ingress, channel workers, PostgreSQL for preferences and delivery log, Redis dedup + rate limits.",
      components: ["Kafka", "Channel workers", "PostgreSQL", "Redis"],
      trigger: "Priority mixing and multi-region users need scheduling",
    },
    {
      phase: "Phase 3 — Global + compliance",
      description:
        "Regional SMS sender IDs, template versioning, digest queue, analytics on delivery funnel. Separate blast infrastructure from transactional tier.",
      components: ["Regional providers", "Digest service", "Blast tier", "Opt-out sync"],
      trigger: "Regulatory audit requires provable consent and channel-specific caps",
    },
  ],
  operational: {
    slos: [
      { metric: "P0 delivery latency", target: "p99 < 5s", rationale: "Security and fraud alerts" },
      { metric: "Transactional delivery success", target: "99.5%", rationale: "After retries; excludes invalid tokens" },
      { metric: "Dedup false-send rate", target: "0", rationale: "Duplicate OTP is UX and cost disaster" },
      { metric: "Ingress availability", target: "99.99%", rationale: "Enqueue must survive provider outages" },
    ],
    incidents: [
      {
        scenario: "FCM global outage",
        detection: "Push worker error rate 100%, provider status page",
        mitigation: "Fail over to SMS for P0 only if user opted in; queue push with TTL; extend retry window; status comms",
      },
      {
        scenario: "Bug sends duplicate billing emails to 2M users",
        detection: "SES complaint rate spike, support tickets",
        mitigation: "Kill email consumer; dedup retroactive by campaign_id; apology campaign; root cause in idempotency key gap",
      },
      {
        scenario: "Redis dedup cluster down",
        detection: "Dedup check fails open → duplicate sends",
        mitigation: "Fail closed (drop non-P0) or fallback to DB dedup with higher latency; restore Redis; reconcile duplicate metrics",
      },
    ],
    costDrivers: [
      "SMS: $0.01–0.08 per message × volume — dominant if SMS ratio high",
      "SES email: cheap at scale but attachment storage adds up",
      "Kafka retention for 7-day replay and audit",
    ],
    multiRegion:
      "Users homed to region for data residency; events processed in home region. Cross-region only for global P0 (security) with explicit routing. Provider credentials per region (EU SMS sender ID). Async replication of preferences is eventual — accept stale opt-out up to 60s with fail-closed on marketing.",
  },
};
