import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Supported currencies", calculation: "Given", value: "150+" },
  { metric: "FX rate updates", calculation: "Given", value: "Every 30 seconds from providers" },
  { metric: "Cross-currency transactions / day", calculation: "Given", value: "10M" },
  { metric: "FX rate lookups / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "50K" },
  { metric: "Locked rate records", calculation: "Given", value: "5M active at any time" },
];

const faultToleranceRows = [
  { concern: "FX provider down", solution: "Multiple providers with fallback; use last known rate with staleness warning" },
  { concern: "Rate lock expired mid-payment", solution: "Extend lock by 5 min on active payment; or re-quote" },
  { concern: "Rounding errors", solution: "Use DECIMAL(18,6) for rates; banker's rounding" },
  { concern: "FX risk", solution: "Platform treasury team hedges FX exposure daily; automated rebalancing" },
  { concern: "Sanctioned currencies", solution: "Country/currency blocklist enforced at API gateway level" },
];

const rateMgmt = `Rate ingestion:
  Multiple FX rate providers (redundancy + best rate selection):
    - Reuters/Bloomberg: institutional rates
    - ECB (European Central Bank): reference rates
    - Open Exchange Rates API: retail rates

Rate with markup:
  Raw rate: 1.0845
  Platform markup: 2% (revenue)
  Buy rate (user buys USD with EUR): 1.0845 * 0.98 = 1.0628
  Sell rate (user sells USD for EUR): 1.0845 * 1.02 = 1.1062

Rate triangulation:
  No direct rate for NGN->BRL?
  NGN -> USD -> BRL (via common intermediate currency)
  rate = ngn_usd_rate * usd_brl_rate`;

const rateLock = `Checkout flow with rate lock:

1. User sees price: "$100 USD" -> "Show in my currency" -> "€92.17 EUR"
2. User clicks "Pay €92.17":
   FX Service locks rate:
     INSERT INTO rate_locks (lock_id, from_ccy, to_ccy, rate, expires_at)
     VALUES ('lock-uuid', 'EUR', 'USD', 1.0850, NOW() + '15 min');
3. User completes payment within 15 min:
   Payment Service: validate lock_id is not expired
   Charge: €92.17 EUR -> convert at locked rate 1.0850 -> $100.00 USD to merchant
4. If user takes > 15 min:
   Lock expired -> re-quote with current rate`;

const multiCurrencyLedger = `Transaction: Buyer pays €92.17, Merchant receives $100.00

EUR ledger:
  Entry 1: { account: buyer_eur,     DEBIT,  €92.17 }
  Entry 2: { account: platform_eur,  CREDIT, €92.17 }

USD ledger:
  Entry 3: { account: platform_usd,  DEBIT, $100.00 }
  Entry 4: { account: merchant_usd, CREDIT, $100.00 }

FX conversion record:
  { from: €92.17 EUR, to: $100.00 USD, rate: 1.0850, lock_id: "lock-uuid" }

Per-currency balancing:
  SUM(EUR debits) = SUM(EUR credits) ?
  SUM(USD debits) = SUM(USD credits) ?`;

const settlementTreasury = `Platform accumulates various currencies throughout the day:
  EUR balance: +€500K, USD balance: -$542K, GBP balance: +£100K

Daily settlement:
  1. Calculate net position per currency
  2. Execute FX trades in wholesale market (better rates than retail)
  3. Transfer settled amounts to merchants' bank accounts
  4. T+1 or T+2 settlement (1-2 business days)

FX hedging:
  If platform knows it will receive €1M tomorrow (from European sales):
  Buy a EUR/USD forward contract today -> lock in today's rate
  Eliminates FX risk on the $1M settlement.`;

const minorUnits = `Different currencies have different decimal places:
  USD: 2 decimals ($1.00 = 100 cents)
  JPY: 0 decimals (¥100 = 100 yen, no fractional yen)
  BHD: 3 decimals (0.001 BHD = 1 fils)

Best practice: store amounts as integers in smallest unit.
  $100.00 -> 10000 (cents)
  ¥100 -> 100
  0.500 BHD -> 500 (fils)

Avoids all decimal arithmetic issues. Integer math is exact.`;

const fxApi = `GET /api/v1/fx/quote?from=EUR&to=USD&amount=100
-> { "from": "EUR", "to": "USD", "amount": 100.00,
     "converted": 106.28, "rate": 1.0845, "markup": 0.02,
     "effective_rate": 1.0628, "valid_for_seconds": 30 }

POST /api/v1/fx/lock
{ "from_currency": "EUR", "to_currency": "USD", "rate": 1.0850, "ttl_seconds": 900 }
-> { "lock_id": "lock-uuid", "expires_at": "2026-03-14T11:15:00Z" }

POST /api/v1/payments/cross-currency
{ "buyer_currency": "EUR", "buyer_amount": 92.17,
  "merchant_currency": "USD", "merchant_amount": 100.00,
  "fx_lock_id": "lock-uuid", "merchant_id": "m-uuid" }
-> { "payment_id": "pay-uuid", "status": "completed",
     "fx_rate_used": 1.0850, "fx_fee": 1.84 }`;

const pgSchema = `CREATE TABLE rate_locks (
    lock_id UUID PRIMARY KEY, from_currency CHAR(3), to_currency CHAR(3),
    locked_rate DECIMAL(12,6), expires_at TIMESTAMPTZ, used BOOLEAN DEFAULT FALSE,
    payment_id UUID, created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE fx_conversions (
    conversion_id UUID PRIMARY KEY, payment_id UUID,
    from_currency CHAR(3), from_amount DECIMAL(18,2),
    to_currency CHAR(3), to_amount DECIMAL(18,2),
    rate_used DECIMAL(12,6), lock_id UUID,
    platform_fee DECIMAL(18,2), created_at TIMESTAMPTZ
);`;

const rateStaleness = `Multi-provider strategy:
  Priority order: Reuters (best quality) -> Bloomberg -> ECB -> OpenExchangeRates
  
  Every 30 seconds:
    1. Try primary provider (Reuters)
    2. If fails: fall to Bloomberg
    3. If both fail: use ECB (updated hourly)
    4. If all fail: use last known rate with staleness flag
  
  Staleness rules:
    Rate < 1 min old: "live" (green)
    Rate 1-5 min old: "recent" (yellow)
    Rate 5-30 min old: "stale" (orange) — show warning
    Rate > 30 min old: "expired" (red)`;

const fxRiskMgmt = `Problem: Platform locks EUR/USD at 1.0850 for 15 min for buyer.
  If EUR/USD moves to 1.0750, platform loses on conversion.
  At 10M cross-currency txns/day x avg $50 = $500M daily volume

Mitigation:
  1. Markup covers most risk: 2% markup >> average 15-min FX movement (0.05%)
  2. Auto-hedging: if net position in any currency exceeds $1M, execute FX hedge
  3. Dynamic lock TTL: normal=15min, high volatility=5min, extreme=2min+larger markup`;

const paymentRouting = `Different PSPs have different strengths per currency/country:
  Stripe: excellent for USD, EUR, GBP
  Adyen: strong in EU and Asia, 150+ currencies
  Local PSPs: Razorpay (INR), iDEAL (NL), Alipay (CNY)

Smart routing:
  For INR payments: route to Razorpay (lower fees, higher approval rates)
  For EUR payments: route to Adyen (native EUR processing)
  For USD payments: route to Stripe (lowest processing fee)

Benefits: higher approval rates, lower fees, fewer chargebacks`;



const commonApiErrors = buildApiErrors(["payment"], []);
export const content: ProblemContent = {
  slug: "79-multi-currency-payment",
  category: "fintech-payments",
  difficulty: "medium",
  companies: ["Stripe","PayPal","Wise","Airbnb"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["11-distributed-transactions-2pc-vs-saga","07-cap-theorem-and-consistency-models","08-replication-failover-and-leader-election","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "79-multi-currency-payment",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Multi-Currency Payment System.",
    "clarifyingQuestions": [
      {
        "question": "Authorize-only vs capture later? Refunds and chargebacks in scope?",
        "why": "Sets idempotency, ledger, and reconciliation boundaries."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
    ],
    "inScope": [
      "FX rate service",
      "Settlement currency",
      "Rounding rules",
      "Multi-PSP routing",
      "Cross-border compliance",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Fraud ML model training (#75) — rules engine is enough unless asked",
      "Merchant onboarding / KYC workflows",
      "Building a PSP or bank from scratch"
    ],
    "assumptions": [
      "Strong consistency required on money/inventory paths — clarify idempotency early",
      "External PSP or bank APIs exist; design integration boundaries only",
      "99.99% availability target for the commit/authorize path"
    ]
  },
  "probes": [
    {
      "question": "How would you design FX rate service?",
      "answer": "FX rate service: minor units + ISO currency. Lock FX rate at authorize. Rounding rules per currency (no fractional JPY).",
      "level": "senior"
    },
    {
      "question": "How would you design settlement currency?",
      "answer": "settlement currency: minor units + ISO currency. Lock FX rate at authorize. Rounding rules per currency (no fractional JPY).",
      "level": "senior"
    },
    {
      "question": "How would you design rounding rules?",
      "answer": "rounding rules: When designing rounding rules in multi currency payment, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare rounding rules to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design multi-PSP routing?",
      "answer": "multi-PSP routing: abstract PSP behind adapter interface (Stripe/Adyen swap). Webhooks for async outcomes — verify HMAC signature. Treat HTTP timeout as UNKNOWN, not failure — reconcile via webhook or polling. Circuit breaker per PSP; fallback routing for multi-PSP.",
      "level": "staff"
    },
    {
      "question": "How would you design cross-border compliance?",
      "answer": "cross-border compliance: minor units + ISO currency. Lock FX rate at authorize. Rounding rules per currency (no fractional JPY).",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "Database connection pool exhaustion and lock contention on hot inventory rows — p99 latency spikes cause timeout retries that make it worse. Fix: queue writes, partition ledger, shorten transactions, idempotent retries with dedup.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core multi currency payment flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
  }
} as any,
  title: "Design a Multi-Currency Payment System",
  order: 79,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Accept payments in any currency</strong>: Buyer pays in their local currency (EUR, GBP, JPY, INR...)</li>
          <li><strong>Settle in merchant's currency</strong>: Convert and settle to merchant's preferred currency</li>
          <li><strong>Real-time exchange rates</strong>: Use live FX rates for conversion at payment time</li>
          <li><strong>FX rate locking</strong>: Lock exchange rate for a window (15-30 min) during checkout</li>
          <li><strong>Multi-currency wallets</strong>: Users/merchants hold balances in multiple currencies</li>
          <li><strong>Cross-border transfers</strong>: Send money internationally with transparent FX fees</li>
          <li><strong>FX markup/fee</strong>: Configurable spread on exchange rates for revenue</li>
          <li><strong>Currency display</strong>: Show prices in buyer's local currency across the platform</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Accuracy</strong>: FX rates accurate to 6 decimal places; no rounding errors</li>
          <li><strong>Low Latency</strong>: Currency conversion decision in &lt; 50 ms</li>
          <li><strong>Consistency</strong>: Locked FX rate honored even if market moves during checkout</li>
          <li><strong>Compliance</strong>: Adhere to currency regulations per country (capital controls, sanctioned currencies)</li>
          <li><strong>Scale</strong>: 10M+ cross-currency transactions/day</li>
          <li><strong>Availability</strong>: 99.99%</li>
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
            <h3>FX Rate Management</h3>
            <CodeBlock language="text" code={rateMgmt} />
          </section>

          <section>
            <h3>FX Rate Locking</h3>
            <p>Without locking: user sees €92.17, takes 5 min to fill payment form, rate changes. With locking: platform absorbs FX risk for 15 min. At scale (10M txns/day), average FX movement in 15 min is &lt; 0.05%.</p>
            <CodeBlock language="text" code={rateLock} />
          </section>

          <section>
            <h3>Multi-Currency Ledger</h3>
            <CodeBlock language="text" code={multiCurrencyLedger} />
          </section>

          <section>
            <h3>Smallest Currency Units</h3>
            <CodeBlock language="text" code={minorUnits} />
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
            <CodeBlock language="http" code={fxApi} />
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
            <h3>Redis: Live Rates</h3>
            <CodeBlock language="text" code={`fx_rate:{base}:{quote}  -> Hash { rate, bid, ask, provider, updated_at }
TTL: 60 (stale after 1 min without update)`} />
          </section>
          <section>
            <h3>PostgreSQL: Locks & Ledger</h3>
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
          <ContentTable headers={["Concern", "Solution"]} rows={faultToleranceRows} />
          <section>
            <h3>Rate Staleness and Provider Failover</h3>
            <CodeBlock language="text" code={rateStaleness} />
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
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Frame the problem as FX risk management, not just currency conversion — the platform holds exposure between charge and settlement.</li>
              <li>Walk through checkout: lock FX rate at payment initiation (15-min window), charge in buyer currency, settle to merchant in their currency.</li>
              <li>Explain rate sourcing hierarchy: primary provider → secondary fallback → last-known-good with staleness flag and wider spread.</li>
              <li>Cover treasury hedging: net daily FX exposure per currency pair and execute forward contracts to limit platform P&amp;L swings.</li>
              <li>Mention payment routing: route USD through Stripe US, EUR through Adyen EU, local methods (UPI, PIX) through regional acquirers.</li>
              <li>Discuss multi-currency ledger with separate balance accounts per currency and cross-currency transfers via FX conversion entries.</li>
              <li>Common pitfall: using live mid-market rates without locking at checkout — a 2% currency move between cart and capture creates merchant disputes.</li>
            </ul>
          </section>
          <section>
            <h3>Settlement and Treasury</h3>
            <CodeBlock language="text" code={settlementTreasury} />
          </section>
          <section>
            <h3>Payment Routing by Currency</h3>
            <CodeBlock language="text" code={paymentRouting} />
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
            <h3>FX Risk Management: Platform Exposure</h3>
            <CodeBlock language="text" code={fxRiskMgmt} />
          </section>
        </div>
      ),
    },
  ],
};
