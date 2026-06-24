import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "24-payment-gateway",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "Money path — interviewers probe idempotency keys, authorize→capture flow, double-charge prevention, and reconciliation. Never store raw PAN; know PCI scope boundaries.",
    arch50: "Add multi-PSP routing, partial failure handling (auth succeeds, capture fails), ledger double-entry, and webhook idempotency.",
    arch75: "Staff: discuss settlement vs authorization timing, chargeback lifecycle, multi-currency FX hedging, and audit trail for regulators.",
  },
  preamble: {
    prompt:
      "Design a payment gateway that processes card payments for merchants. Support authorization, capture, refunds, and voids. Integrate with external payment service providers (PSPs) like Stripe or Adyen. Ensure no double-charging and provide reconciliation with PSP settlement files.",
    clarifyingQuestions: [
      {
        question: "Auth-only or auth+capture in one step?",
        why: "Two-phase (auth→capture) is standard for e-commerce (ship later). Single-step for digital goods. Drives state machine complexity.",
      },
      {
        question: "What's the transaction volume and peak TPS?",
        why: "10K TPS peak drives async webhook processing, idempotency store sharding, and PSP rate limit handling.",
      },
      {
        question: "Do we hold funds or pass through to merchant accounts?",
        why: "Platform model (marketplace) requires ledger + split payouts. Pass-through is simpler — PSP handles settlement.",
      },
      {
        question: "Which PCI scope are we targeting?",
        why: "SAQ A (redirect/tokenization) vs SAQ D (store card data). Determines whether we ever touch PAN.",
      },
    ],
    inScope: [
      "Authorize, capture, void, refund APIs",
      "Idempotency key handling",
      "PSP adapter layer (Stripe/Adyen)",
      "Internal ledger (double-entry)",
      "Reconciliation with PSP settlement files",
      "Webhook ingestion from PSPs",
    ],
    outOfScope: [
      "Fraud ML model training (mention rules engine + 3DS)",
      "Merchant onboarding/KYC",
      "Chargeback dispute workflow (mention as async process)",
      "Building a PSP from scratch",
    ],
    assumptions: [
      "50M transactions/month, 500 TPS peak",
      "Tokenized cards only — never store raw PAN (PCI SAQ A)",
      "99.99% availability for payment API; reconciliation can lag 24h",
      "USD primary; multi-currency via PSP FX",
    ],
  },
  probes: [
    {
      question: "How do idempotency keys prevent double-charging on client retry?",
      answer:
        "Client sends Idempotency-Key header (UUID) with every POST. Gateway checks idempotency store (Redis + PostgreSQL durable log): if key exists with completed response, return cached response (same HTTP status + body). If key exists with in-flight status, return 409 or block until completion. If new, acquire lock on key, process payment, persist result atomically, release lock. TTL on keys: 24h minimum (Stripe uses 24h). Critical: idempotency applies to the request fingerprint (amount + merchant + operation), not just the key — reject key reuse with different params (400).",
      level: "senior",
    },
    {
      question: "Walk through authorize → capture and what happens if capture fails after auth succeeds.",
      answer:
        "Auth: hold funds on issuer side, create PaymentIntent in AUTHORIZED state, ledger entry DR auth_hold / CR pending. Capture (within 7-day window): call PSP capture API, transition to CAPTURED, ledger DR pending / CR merchant_balance. Partial capture supported (capture $80 of $100 auth). If capture fails (PSP timeout): retry with exponential backoff; auth hold expires in 7 days if never captured. If auth succeeded but our DB write failed: reconciliation job matches PSP auth list against our ledger — orphan auths get voided or backfilled. Never auto-capture without explicit merchant trigger or fulfillment signal.",
      level: "senior",
    },
    {
      question: "How do you integrate multiple PSPs without duplicating business logic?",
      answer:
        "Adapter pattern: PaymentProvider interface with authorize(), capture(), refund(), void(). Each PSP adapter translates to Stripe/Adyen API calls and normalizes responses to internal PaymentResult enum. Routing layer picks PSP by: merchant config, card BIN (local acquirer), cost optimization, or failover (primary down → secondary). Circuit breaker per PSP — after 5 consecutive 5xx, route to backup for 60s. All adapters write to same internal ledger schema. Webhook handlers are PSP-specific (signature verification differs) but emit normalized PaymentEvent to internal Kafka topic.",
      level: "senior",
    },
    {
      question: "Describe the reconciliation process with PSP settlement files.",
      answer:
        "Daily batch: PSP sends settlement CSV/SFTP (txn_id, gross, fees, net, status, settlement_date). Reconciliation engine: (1) match by PSP txn_id to our ledger entries — flag mismatches (amount drift, missing on either side); (2) aggregate net settlement vs our merchant_balance credits; (3) generate exception report for finance. Unmatched PSP rows → investigate (webhook missed?); unmatched ledger rows → PSP didn't settle (chargeback? hold?). Idempotent reconciliation runs — use settlement_date + PSP as partition key. Target: 99.9% auto-match; manual queue for exceptions > $1.",
      level: "staff",
    },
    {
      question: "How does the internal ledger work and why double-entry?",
      answer:
        "Every money movement is two entries: DR one account, CR another, sum = 0. Accounts: auth_hold, pending, merchant_balance, platform_fee, refund_reserve. Example capture: DR pending $100, CR merchant_balance $97, CR platform_fee $3. Immutable append-only ledger table (no UPDATE/DELETE) — corrections via reversing entries. Balance = SUM(entries) per account. Enables audit trail regulators require. Separate from PSP balance — our ledger is source of truth for merchant payouts; PSP settlement confirms external movement.",
      level: "staff",
    },
    {
      question: "What breaks with partial failures — PSP succeeds, we fail, or vice versa?",
      answer:
        "Four dangerous quadrants: (1) PSP auth OK, our DB fails → orphan auth; mitigation: outbox pattern, reconciliation void. (2) Our DB OK, PSP fails → return error, no ledger entry (safe). (3) PSP capture OK, our DB fails → money moved but merchant not credited; mitigation: webhook retry + reconciliation backfill. (4) Our DB OK, PSP capture fails → ledger shows captured but funds not moved; mitigation: mark PENDING_CAPTURE, retry job, alert if stuck > 1h. Golden rule: never return success to merchant until both PSP confirms AND ledger committed in same transaction boundary (or saga with compensating void).",
      level: "staff",
    },
    {
      question: "PCI scope — what data can we store and where?",
      answer:
        "Never store PAN, CVV, or full track data. Use PSP tokenization (Stripe Elements, Adyen Drop-in) — card data goes browser→PSP directly. We store: PSP token, last4, brand, exp_month/year. SAQ A scope if all card data on PSP-hosted fields. Our servers are out of PCI scope for card data. Logs must scrub PAN patterns. HSM for any encryption keys we manage. Annual PCI audit for SAQ A is questionnaire-only; SAQ D is full QSA audit — avoid at all costs.",
      level: "senior",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — Single PSP, synchronous flow",
      description:
        "Monolith + PostgreSQL ledger. Stripe-only adapter. Synchronous auth/capture. Idempotency keys in Redis. Webhooks processed inline.",
      components: ["Monolith", "PostgreSQL ledger", "Redis idempotency", "Stripe adapter", "Webhook endpoint"],
      trigger: "Webhook backlog during peak; need async processing and second PSP for failover",
    },
    {
      phase: "Phase 2 — Multi-PSP, async pipeline",
      description:
        "Payment service + ledger service split. Kafka for PaymentEvents. Multi-PSP routing with circuit breakers. Nightly reconciliation batch. Outbox for PSP calls.",
      components: ["Payment service", "Ledger service", "Kafka", "PSP router", "Reconciliation batch", "Outbox pattern"],
      trigger: "Regulatory audit requires immutable audit log; settlement latency blocks merchant payouts",
    },
    {
      phase: "Phase 3 — Global marketplace platform",
      description:
        "Multi-currency ledger with FX snapshots. Split payouts (marketplace). Real-time reconciliation streaming. Chargeback reserve accounts. Multi-region active-passive with sticky merchant routing.",
      components: ["Multi-currency ledger", "Split payout engine", "Streaming reconciliation", "Chargeback reserve", "Multi-region failover"],
      trigger: "Cross-border volume exceeds 30%; single PSP settlement currency becomes bottleneck",
    },
  ],
  operational: {
    slos: [
      { metric: "Payment API availability", target: "99.99%", rationale: "Revenue-blocking — 52 min downtime/month max" },
      { metric: "Auth p99 latency", target: "< 500ms", rationale: "Includes PSP round-trip; user waits at checkout" },
      { metric: "Idempotency correctness", target: "100%", rationale: "Zero double-charges — non-negotiable" },
      { metric: "Reconciliation auto-match rate", target: "> 99.9%", rationale: "Manual exceptions don't scale past 50M txns/month" },
    ],
    incidents: [
      {
        scenario: "PSP outage during Black Friday peak",
        detection: "Circuit breaker opens; auth error rate > 5%; PSP status page confirms",
        mitigation: "Auto-failover to secondary PSP for new auths; queue captures for retry; extend auth hold window via PSP support ticket; display 'payment temporarily unavailable' rather than double-charge",
      },
      {
        scenario: "Duplicate charges reported by merchants",
        detection: "Support ticket spike; reconciliation finds same idempotency key with two ledger entries",
        mitigation: "Halt payouts; identify root cause (idempotency store split-brain?); auto-refund duplicates; post-mortem on Redis failover config",
      },
      {
        scenario: "Webhook delivery storm after PSP maintenance",
        detection: "Kafka consumer lag > 1M; stale payment statuses in merchant dashboard",
        mitigation: "Scale webhook consumers horizontally; dedupe by PSP event_id; prioritize CAPTURED/FAILED over informational events; backfill via reconciliation if lag exceeds 4h",
      },
    ],
    costDrivers: [
      "PSP interchange + scheme fees (~2-3% of GMV — largest cost, not infra)",
      "PostgreSQL ledger storage: append-only grows ~500 GB/year at 50M txns",
      "Reconciliation compute: batch jobs dwarf real-time API infra cost",
    ],
    multiRegion:
      "Active-passive initially: primary region handles writes, secondary for read-only merchant dashboards. Payment state must not split across regions (no dual-write to PSP). Failover: DNS flip + replay unprocessed webhooks from PSP. Merchant payout batches run in primary only.",
  },
};
