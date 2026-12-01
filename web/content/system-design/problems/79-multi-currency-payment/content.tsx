import Link from "@/components/link";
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
    Rate 5-30 min old: "stale" (orange): show warning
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

const kafkaEventDesign = `Topic: payment-events
  Partitions: 64
  Partition key: payment_id
  Retention: 7 years (FX audit trail)

Producer: Payment Service after multi-currency charge + ledger posting
  Event: { payment_id, buyer_currency, seller_currency, fx_rate, fx_lock_id, amount_local, amount_settlement }

Consumer groups:
  1. notification: receipt with FX breakdown
  2. fx-risk-engine: monitor net exposure per currency; auto-hedge if > $1M
  3. settlement: daily batch payouts in local currencies

Sync path: FX quote + lock in Redis; charge via PSP < 500ms
Async path: settlement and hedging never block payment authorization
DLQ: payment-events-dlq`;
export const content: ProblemContent = {
  slug: "79-multi-currency-payment",
  quickCard: {
    kind: "hld",
    archetype: "Checkout where a 15-minute FX rate lock leaves the platform holding exposure between charge and settlement, which markup and treasury hedging must cover.",
    decisions: [
      { choice: "A `rate_locks` row with an `expires_at` of 15 minutes", why: "The quoted rate is honored if payment completes in the window. An expired lock forces a re-quote at the current rate." },
      { choice: "Amounts stored as integers in the smallest currency unit", why: "JPY has 0 decimals and BHD has 3. Integer math is exact, and conversions use banker's rounding." },
      { choice: "Per-currency double-entry ledger plus an `fx_conversions` record", why: "Debits equal credits independently in EUR and USD, and the conversion row ties both sides to one `lock_id`." },
      { choice: "Daily net settlement through wholesale FX trades", why: "Netting each currency's position gets better rates than retail, and forward contracts lock in the rate on known future receipts." },
    ],
    numbers: [
      { label: "cross-currency transactions per day", value: "10M" },
      { label: "FX rate lookups per second", value: "50K" },
      { label: "locked rate records", value: "5M active at any time" },
      { label: "currency conversion decision", value: "< 50 ms" },
    ],
    failures: [
      { what: "The primary FX provider goes down", fix: "Fall through Bloomberg then ECB, then serve the last known rate with a staleness warning and a 0.5% wider markup." },
      { what: "A rate lock expires mid-payment", fix: "Extend the lock by 5 minutes while the payment session is active, otherwise re-quote the buyer at the current rate." },
      { what: "The market moves against a locked rate", fix: "A 2% markup dwarfs the 0.05% typical 15-minute move. Auto-hedge past $1M net exposure and shorten the lock TTL when volatility rises." },
    ],
    followUps: [
      "Who absorbs FX risk between charge and settlement, and how does that change lock TTL and markup?",
      "How do you quote NGN to BRL when no direct rate exists?",
      "How do you route across PSPs by currency and country, and what happens when one PSP is down?",
    ],
  },
  category: "fintech-payments",
  difficulty: "medium",
  companies: ["Stripe", "PayPal", "Wise", "Airbnb"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["11-distributed-transactions-2pc-vs-saga", "07-cap-theorem-and-consistency-models", "08-replication-failover-and-leader-election", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "79-multi-currency-payment",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "FX quote, then lock, then charge, then settle. Minor units (integer cents). Rate lock at authorize protects buyer and merchant.",
      "arch50": "Multi-provider FX ingestion every 30s, Redis hot rates, PostgreSQL ledger per currency. PSP routing by currency/country.",
      "arch75": "Treasury hedging for net FX exposure, triangulation for exotic pairs, 5M active rate locks, 50K FX lookups/sec."
    },
    "preamble": {
      "prompt": "Design a multi-currency payment system that accepts payments in 150+ currencies, locks FX rates during checkout, and settles to merchants in their preferred currency at 10M cross-currency transactions/day.",
      "clarifyingQuestions": [
        {
          "question": "Does the platform hold FX risk between charge and settlement, or pass it to the merchant?",
          "why": "Determines rate-lock TTL, treasury hedging, and markup strategy, which is core to the business model."
        },
        {
          "question": "Authorize-only vs capture later? Refunds and chargebacks in scope?",
          "why": "Sets idempotency, ledger, and reconciliation boundaries; lock may expire between auth and capture."
        },
        {
          "question": "Who sets rounding rules across buyer display, charge amount, and merchant settlement?",
          "why": "JPY has 0 decimals while BHD has 3; mismatched rounding causes penny drift across 10M txns/day."
        },
        {
          "question": "Single PSP or multi-PSP routing by currency and region?",
          "why": "Stripe excels at USD/EUR; Razorpay for INR; routing affects approval rates and fees."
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
        "Fraud ML model training (covered in Fraud Detection System): a rules engine is sufficient unless explicitly requested",
        "Merchant onboarding and KYC workflows",
        "Building a PSP or bank from scratch"
      ],
      "assumptions": [
        "Strong consistency required on money/inventory paths; clarify idempotency early",
        "External PSP or bank APIs exist; design integration boundaries only",
        "99.99% availability target for the commit/authorize path"
      ]
    },
    "probes": [
      {
        "question": "How would you design FX rate service?",
        "answer": "Invariant: buyer sees a fair, fresh conversion rate. FX Service polls Reuters, then Bloomberg, then ECB every 30s, and stores rates in Redis (fx_rate:{base}:{quote}, 60s TTL). 50K lookups/sec are served from cache, and exotic pairs are triangulated (NGN to BRL via USD). Alert on rate staleness > 5 min. An alternative live API call per quote breaks at 50K/sec because it adds 200ms of latency and exhausts provider rate limits.",
        "level": "senior"
      },
      {
        "question": "How would you design settlement currency?",
        "answer": "Invariant: merchant receives exact agreed amount in their currency. Charge buyer in EUR, credit merchant in USD via locked rate in fx_conversions table. Per-currency ledger (SUM debits = SUM credits per currency). Daily treasury batch nets positions and executes wholesale FX trades. At 10M cross-currency txns/day, T+1 settlement with forward hedging when net exposure exceeds $1M per pair.",
        "level": "senior"
      },
      {
        "question": "How would you design rounding rules?",
        "answer": "Invariant: no fractional minor units (no 0.5 yen). Store all amounts as integers in smallest unit ($100.00 = 10000 cents, ¥100 = 100). Banker's rounding on conversion; round buyer charge up, merchant credit down (platform keeps dust). FX rates in DECIMAL(12,6). Alert on ledger imbalance > $0.01 across 5M active rate locks.",
        "level": "senior"
      },
      {
        "question": "How would you design multi-PSP routing?",
        "answer": "Invariant: highest approval rate per currency. Adapter interface behind Payment Router: Stripe (USD/EUR/GBP), Adyen (EU/Asia, 150+ currencies), Razorpay (INR). Circuit breaker per PSP; on open, route to secondary. Webhook HMAC verification; HTTP timeout = UNKNOWN, reconcile via polling. At 10M txns/day, a 1% approval-rate gain on INR alone is material revenue.",
        "level": "staff"
      },
      {
        "question": "How would you design cross-border compliance?",
        "answer": "Invariant: no payments to sanctioned currencies or blocked countries. Currency/country blocklist at API gateway (OFAC lists, capital controls). Validate merchant KYC tier before enabling exotic currencies. Audit trail on every fx_conversion. Fail closed on compliance check timeout for new merchants; trusted merchants get cached clearance.",
        "level": "staff"
      },
      {
        "question": "What is the first thing that breaks as traffic grows 10x?",
        "answer": "FX rate lock table: 5M active locks at steady state becomes 50M at 10x, and expired-lock cleanup lags cause table bloat and index scan slowdowns. Fix: partition rate_locks by expires_at, employ a TTL-based purge job, and extend lock only on active payment rather than idle carts. Alert on lock table row count > 10M.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Single-currency MVP",
        "description": "One PSP, one settlement currency (USD). PostgreSQL ledger, Redis for rate cache. Proves the flow from charge to settle.",
        "components": [
          "Single PSP adapter",
          "PostgreSQL ledger",
          "Redis FX cache",
          "Basic rate lock (15 min TTL)"
        ],
        "trigger": "Merchants request local-currency settlement"
      },
      {
        "phase": "Phase 2: Multi-currency with FX locks",
        "description": "150+ currencies, multi-provider FX ingestion, rate locks at checkout. Multi-PSP routing by currency. Per-currency ledger accounts.",
        "components": [
          "FX rate service (30s refresh)",
          "Rate lock service (5M active)",
          "Multi-PSP router",
          "Treasury daily netting"
        ],
        "trigger": "FX conversion p99 exceeds 50ms at 50K lookups/sec"
      },
      {
        "phase": "Phase 3: Global treasury and hedging",
        "description": "Automated FX hedging, forward contracts, regional PSP endpoints. Shard ledger by currency. Real-time exposure dashboard.",
        "components": [
          "Treasury hedging engine",
          "Regional payment endpoints",
          "Ledger sharding by currency",
          "Compliance blocklist service"
        ],
        "trigger": "Platform FX exposure exceeds hedging threshold or regulatory audit"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "FX quote latency p99",
          "target": "< 50ms",
          "rationale": "50K FX lookups/sec; conversion decision must not block checkout"
        },
        {
          "metric": "Rate lock honor rate",
          "target": "100%",
          "rationale": "Locked rate must be honored if payment completes within the 15-minute window as a contractual invariant"
        },
        {
          "metric": "Payment availability",
          "target": "99.99%",
          "rationale": "Money path; degraded mode serves last-known rates with staleness warning"
        },
        {
          "metric": "Ledger balance accuracy",
          "target": "Zero drift per currency per day",
          "rationale": "SUM(debits) = SUM(credits) per currency; reconcile nightly"
        }
      ],
      "incidents": [
        {
          "scenario": "Primary FX provider down, all rates stale",
          "detection": "Rate age > 5 min for major pairs; provider health check failures",
          "mitigation": "Fail over from Reuters to Bloomberg to ECB, serve last-known-good with an orange staleness badge, and widen the markup by 0.5% on stale rates"
        },
        {
          "scenario": "Rate lock expired mid-payment",
          "detection": "Payment attempts with expired lock_id spike",
          "mitigation": "Extend lock 5 min on active payment session; re-quote with current rate if extension fails; absorb FX delta if < 0.1%"
        },
        {
          "scenario": "PSP circuit breaker open for major currency",
          "detection": "Circuit state OPEN for Stripe/Adyen; approval rate drops > 20%",
          "mitigation": "Route to secondary PSP; queue payments for retry; alert treasury on settlement delay"
        }
      ],
      "costDrivers": [
        "FX provider API fees for Reuters and Bloomberg institutional feeds",
        "PSP processing fees varying from 1.5% to 3.5% by currency and region",
        "Platform FX exposure hedging via forward contract premiums",
        "Rate lock storage and cleanup for 5M active locks in PostgreSQL"
      ],
      "multiRegion": "FX rates authoritative in one region near primary provider; replicate read-only to edge for quote API. PSP routing respects data residency; for example, EU payments route through Adyen EU endpoint. Treasury netting runs in settlement timezone (T+1 London/NY)."
    }
  },
  title: "Design a Multi-Currency Payment System",
  order: 79,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by confirming buyer vs merchant currency flows with your interviewer. Ask whether FX rate locking during checkout and multi-currency ledger balances are in scope for this round.</p>
          <ul>
            <li><strong>Accept payments in any currency</strong>: Buyer pays in their local currency (EUR, GBP, JPY, INR...)</li>
            <li><strong>Settle in merchant's currency</strong>: Convert and settle to merchant's preferred currency</li>
            <li><strong>Real-time exchange rates</strong>: Use live FX rates for conversion at payment time</li>
            <li><strong>FX rate locking</strong>: Lock exchange rate for a window (15-30 min) during checkout</li>
            <li><strong>Multi-currency wallets</strong>: Users and merchants hold balances in multiple currencies, coordinating with our <Link prefetch={false} href="/system-design/problems/74-digital-wallet-system" className="content-internal-link">Digital Wallet System</Link> architecture.</li>
            <li><strong>Cross-border transfers</strong>: Send money internationally with transparent FX fees</li>
            <li><strong>FX markup/fee</strong>: Configurable spread on exchange rates for revenue</li>
            <li><strong>Currency display</strong>: Show prices in buyer's local currency across the platform</li>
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
          <p>Your interviewer will care most about FX accuracy and rate-lock consistency. A locked rate must hold through checkout even if the market moves, so explicitly clarify who absorbs FX risk during the lock window.</p>
          <ul>
            <li><strong>Accuracy</strong>: FX rates accurate to 6 decimal places; no rounding errors</li>
            <li><strong>Low Latency</strong>: Currency conversion decision in &lt; 50 ms</li>
            <li><strong>Consistency</strong>: Locked FX rate honored even if market moves during checkout</li>
            <li><strong>Compliance</strong>: Adhere to currency regulations per country (capital controls, sanctioned currencies)</li>
            <li><strong>Scale</strong>: 10M+ cross-currency transactions/day</li>
            <li><strong>Availability</strong>: 99.99%</li>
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
          <p>Run this math before you size the FX rate cache. Cross-currency transactions per day and supported currency pairs tell you rate-ingestion frequency; lock TTL drives Redis key volume at checkout.</p>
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
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: FX rate lock at checkout means the platform holds exposure between charge and settlement; treasury hedging serves as a staff-level follow-up.</p>
          </div>

          <p>Walk your interviewer through the checkout FX path first. FX Rate Service ingests live rates from multiple providers, Payment Router selects PSP by currency, and a per-currency ledger records every debit/credit with rate locks bridging buyer and merchant currencies at checkout. Frame rate ingestion, locking, and settlement as three distinct architectural hops.</p>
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
          <p>Next we examine each component in the architecture, starting with FX rate management because every downstream conversion decision depends on fresh, multi-source rates.</p>
          <section>
            <h3>FX Rate Management</h3>
            <p>Multi-provider rate ingestion with staleness detection is worth stating before your interviewer asks what happens when an upstream rate feed goes stale.</p>
            <CodeBlock language="text" code={rateMgmt} />
          </section>

          <section>
            <h3>FX Rate Locking</h3>
            <p>Rate locking establishes the checkout user experience contract. Explain who absorbs FX risk during the 15-minute window before diving into the lock token flow.</p>
            <p>Without locking, the user sees €92.17, takes 5 minutes to fill payment details, and the rate changes before completion. With locking, the platform absorbs FX risk for 15 minutes. At scale (10M transactions/day), average FX movement in 15 minutes remains &lt; 0.05%.</p>
            <CodeBlock language="text" code={rateLock} />
          </section>

          <section>
            <h3>Multi-Currency Ledger</h3>
            <p>Per-currency ledger accounts keep FX conversions auditable, aligning with the double-entry bookkeeping detailed in our <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger System</Link>, ensuring that every cross-border payment creates balanced entries in both currencies.</p>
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
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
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
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>FX quote, then lock, then charge, then settle flow (8 min)</li>
                  <li>Minor units as integer cents rather than floating point numbers (9 min)</li>
                  <li>Rate lock at authorize protects buyer and merchant (8 min)</li>
                </ul>
              </li>
              <li>Frame the problem as FX risk management rather than basic currency conversion, because the platform holds exposure between charge and settlement.</li>
              <li>Walk through checkout: lock FX rate at payment initiation (15-min window), charge in buyer currency, settle to merchant in their currency.</li>
              <li>Explain the rate sourcing hierarchy. Start with the primary provider, fall back to the secondary, and finally use last-known-good with a staleness flag and wider spread.</li>
              <li>Cover treasury hedging: net daily FX exposure per currency pair and execute forward contracts to limit platform P&amp;L swings.</li>
              <li>Mention payment routing: route USD through Stripe US, EUR through Adyen EU, local methods (UPI, PIX) through regional acquirers.</li>
              <li>Discuss multi-currency ledger with separate balance accounts per currency and cross-currency transfers via FX conversion entries, coordinating with the <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger System</Link> and <Link prefetch={false} href="/system-design/problems/74-digital-wallet-system" className="content-internal-link">Digital Wallet System</Link>.</li>
              <li>Orchestrate multi-step cross-currency payments and merchant payouts using the saga pattern detailed in <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>.</li>
              <li>Common pitfall: using live mid-market rates without locking at checkout, because a 2% currency move between cart and capture creates merchant disputes.</li>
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
            <p>Multi-currency checkout balances FX spread revenue against buyer trust, governed by rate-lock windows and platform hedging policy.</p>
            <CodeBlock language="text" code={fxRiskMgmt} />
          </section>
        </div>
      ),
    },
  ],
};
