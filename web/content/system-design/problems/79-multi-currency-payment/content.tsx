import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, Formula, FormulaList } from "@/content/components";

const capacityRows = [
  { metric: "Supported currencies", calculation: "Given", value: "150+" },
  { metric: "Cross-currency payments / day", calculation: "Given", value: "10M" },
  { metric: "Average and peak payment rate", calculation: "10M ÷ 86,400 ≈ 116/s average, x 5 assumed peak factor", value: "~580/s peak" },
  { metric: "Daily payment volume", calculation: "10M x ~$50 average ticket (assumed)", value: "~$500M" },
  { metric: "FX rate table", calculation: "150 USD-based rates x ~100 B, refreshed every 30 s (about 5 writes/s)", value: "~15 KB" },
  { metric: "FX rate lookups / sec", calculation: "Given peak. Price display and quotes read an in-memory copy of the 15 KB table", value: "50K/s" },
  { metric: "Rate locks created / day", calculation: "10M paid payments x 10 (assumed 1 in 10 checkouts pays)", value: "100M (~1,160/s)" },
  { metric: "Active rate locks", calculation: "1,160/s x 900 s TTL ≈ 1.04M average, x 5 peak factor", value: "~5M at peak" },
  { metric: "Lock storage in Redis", calculation: "5M x ~200 B", value: "~1 GB" },
  { metric: "Ledger entries / day", calculation: "10M payments x 4 entries (2 per currency)", value: "40M (~460/s)" },
  { metric: "Ledger storage", calculation: "40M x ~300 B = 12 GB/day, x 365 x 7 years", value: "~30 TB over 7 years" },
];

const faultToleranceRows = [
  { concern: "FX provider down", solution: "Priority failover across LSEG, Bloomberg and Open Exchange Rates, then the last accepted rate with a staleness flag and a 0.5% wider markup after 5 minutes" },
  { concern: "Rate lock expires mid-payment", solution: "Extend the lock once by 5 minutes while a payment session is active (for example a 3DS challenge), otherwise re-quote the buyer" },
  { concern: "Rounding errors", solution: "Integer minor units, rates as NUMERIC(20,10), one conversion per payment, buyer charge rounded up and merchant credit rounded down, with the dust posted to an explicit account" },
  { concern: "FX risk", solution: "A 2% markup covers the lock window, and the risk engine hedges any currency whose net open position passes $1M while treasury nets and hedges the rest daily" },
  { concern: "Redis loses a lock", solution: "The lock is replicated with AOF, and a lost lock only means a re-quote before any money moves, because the charge claims the lock first" },
  { concern: "Sanctioned countries and parties", solution: "Static country and currency blocks at the API gateway, plus sanctions screening of buyer and merchant in the Compliance Service before the charge" },
];

const fxConversionRecord = `{ "from": "9217 EUR", "to": "10000 USD", "rate": 1.0850, "mid_rate": 1.1071,
  "fee": "184 EUR", "lock_id": "lock-uuid", "payment_id": "pay-uuid" }`;

const fxApi = `GET /api/v1/fx/quote?buyer_currency=EUR&merchant_currency=USD&merchant_amount_minor=10000
-> { "quote_id": "q-uuid", "buyer_currency": "EUR", "buyer_amount_minor": 9217,
     "merchant_currency": "USD", "merchant_amount_minor": 10000,
     "rate": 1.0850, "mid_rate": 1.1071, "markup": 0.02, "valid_for_seconds": 30 }

POST /api/v1/fx/lock
{ "quote_id": "q-uuid" }
-> { "lock_id": "lock-uuid", "rate": 1.0850, "ttl_seconds": 900,
     "expires_at": "2026-03-14T11:15:00Z" }

POST /api/v1/payments/cross-currency
Idempotency-Key: 7c1e5b0a-...
{ "fx_lock_id": "lock-uuid", "merchant_id": "m-uuid",
  "merchant_amount_minor": 10000, "payment_method_token": "pm_..." }
-> { "payment_id": "pay-uuid", "status": "completed",
     "buyer_currency": "EUR", "buyer_amount_minor": 9217,
     "fx_rate_used": 1.0850, "fx_fee_minor": 184 }`;

const pgSchema = `CREATE TABLE fx_conversions (
    conversion_id UUID PRIMARY KEY, payment_id UUID NOT NULL UNIQUE, lock_id UUID NOT NULL,
    from_currency CHAR(3), from_amount_minor BIGINT,
    to_currency CHAR(3), to_amount_minor BIGINT,
    rate_used NUMERIC(20,10), mid_rate NUMERIC(20,10),
    platform_fee_minor BIGINT, created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE fx_rate_history (
    pair CHAR(7), provider VARCHAR(20), rate NUMERIC(20,10),
    observed_at TIMESTAMPTZ, PRIMARY KEY (pair, observed_at, provider)
);

CREATE TABLE ledger_entries (
    entry_id BIGINT PRIMARY KEY, txn_id UUID, account_id UUID,
    currency CHAR(3), direction CHAR(1), amount_minor BIGINT CHECK (amount_minor > 0),
    created_at TIMESTAMPTZ DEFAULT NOW()
);
-- hourly check: GROUP BY txn_id, currency, HAVING SUM(debits) <> SUM(credits) must return 0 rows`;

const kafkaEventDesign = `topic: payment-events
partitions: 24
partition_key: payment_id
retention: 7 days (replay) # The 7-year FX audit trail lives in PostgreSQL and is archived to object storage, not in Kafka.

producer: "relay of the transactional outbox, written in the same transaction as the ledger entries, so an event exists if and only if the payment posted"
event: { payment_id, buyer_currency, merchant_currency, fx_rate, fx_lock_id, buyer_amount_minor, merchant_amount_minor }

consumer_groups:
  notification: "receipt with FX breakdown"
  fx-risk-engine: "monitor net exposure per currency, auto-hedge if > $1M"
  settlement: "daily batch payouts in merchant currencies"

execution_paths:
  sync: "quote and lock from Redis in under 50 ms, charge through the PSP in under 500 ms"
  async: "settlement and hedging never block payment authorization"
  dlq: "payment-events-dlq (consumers dedupe on payment_id, delivery is at least once)"`;

export const content: ProblemContent = {
  slug: "79-multi-currency-payment",
  quickCard: {
    kind: "hld",
    archetype: "Checkout where a 15-minute FX rate lock gives the platform exposure until settlement, which a 2% markup and treasury hedging must cover.",
    decisions: [
      { choice: "A Redis `fx_lock` with a 15-minute `expires_at`, claimed atomically at payment", why: "The quoted rate is honored if payment completes in the window, and the Lua claim stops a lock being spent twice. An expired lock forces a re-quote." },
      { choice: "Amounts stored as integers in the smallest currency unit", why: "JPY has 0 decimals and BHD has 3. Integer math is exact, and the buyer charge rounds up." },
      { choice: "Per-currency double-entry ledger plus an `fx_conversions` record", why: "Debits equal credits independently in EUR and USD, and the conversion row ties both sides to one `lock_id`." },
      { choice: "Daily net settlement through wholesale FX trades", why: "Netting each currency's position gets better rates than retail, and forward contracts lock in the rate on known future receipts." },
    ],
    numbers: [
      { label: "cross-currency transactions per day", value: "10M" },
      { label: "FX rate lookups per second", value: "50K" },
      { label: "locked rate records", value: "~5M active at peak" },
      { label: "currency conversion decision", value: "< 50 ms" },
    ],
    failures: [
      { what: "The primary FX provider goes down", fix: "Fail over across providers, then serve the last accepted rate with a staleness warning and a 0.5% wider markup." },
      { what: "A rate lock expires mid-payment", fix: "Extend it once by 5 minutes during an active session, otherwise re-quote." },
      { what: "The market moves against a locked rate", fix: "A 2% markup dwarfs the 0.05% typical 15-minute move. Auto-hedge past $1M net exposure and shorten the TTL." },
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
      "arch25": "Quote, then lock, then charge, then settle. Amounts are integer minor units, and a 15-minute Redis rate lock with a 2% markup protects the buyer's price and the platform's margin.",
      "arch50": "Pollers feed LSEG, Bloomberg and Open Exchange Rates every 30 seconds into Redis and an in-memory table that serves 50K lookups per second. A per-currency ledger and a routing table of PSPs by currency complete the path.",
      "arch75": "Go to staff depth with treasury exposure limits and hedging, triangulation for exotic pairs, rounding dust accounts, refunds at the locked rate, and what breaks first at 10x."
    },
    "preamble": {
      "prompt": "Design a multi-currency payment system. A buyer pays in EUR for a merchant price in USD, the platform locks the FX rate for 15 minutes at checkout, and merchants settle in their own currency. It supports 150+ currencies and about 10M cross-currency payments per day.",
      "clarifyingQuestions": [
        {
          "question": "Does the platform keep the FX risk between charge and settlement, or pass it to the merchant?",
          "why": "If the platform keeps it, the lock TTL, the markup and a treasury hedging desk are core to the design. If the merchant carries it, the system only needs to quote and convert, and the lock can be shorter."
        },
        {
          "question": "Is the price fixed in the merchant's currency or in the buyer's?",
          "why": "A merchant-currency price means the merchant receives an exact amount and the buyer charge is derived from the locked rate and rounded up. A buyer-currency price flips the rounding direction."
        },
        {
          "question": "Is it a single capture or authorize now and capture later, and are refunds in scope?",
          "why": "A lock that expires between authorization and capture needs a re-quote or an extension rule, and a refund must say whether it reverses at the original locked rate."
        },
        {
          "question": "One PSP or several, and do we need local methods such as UPI or PIX?",
          "why": "Several PSPs force a routing table, a circuit breaker per PSP and a rule for unknown outcomes, while one PSP removes that layer."
        }
      ],
      "inScope": [
        "FX rate ingestion from several providers with validation and staleness rules",
        "Quote, 15-minute rate lock and atomic claim at payment",
        "Integer minor units, rounding direction and a per-currency double-entry ledger",
        "Daily net settlement, exposure monitoring and hedging",
        "PSP routing by currency and country",
        "Sanctions and country blocks on the payment path"
      ],
      "outOfScope": [
        "Fraud model training (see the Fraud Detection System problem), a rules engine is enough here",
        "Merchant onboarding and KYC workflows",
        "Building a PSP, card network or bank",
        "Pricing the wholesale FX trades themselves"
      ],
      "assumptions": [
        "10M cross-currency payments per day at about $50 average, so about 116 per second on average and about 580 per second at an assumed 5x peak",
        "50K FX rate lookups per second at peak, mostly price display and quotes served from an in-memory table of 150 rates",
        "About 1 in 10 checkouts ends in a payment, so about 100M locks per day, 15-minute TTL and about 5M active locks at peak",
        "Four ledger entries per payment (two per currency), about 300 B each, so about 12 GB per day and about 30 TB over 7 years",
        "99.99% availability on the quote and payment path, with the conversion decision under 50 ms and the PSP charge under 500 ms"
      ]
    },
    "probes": [
      {
        "question": "The buyer sees EUR 92.17 at checkout and pays four minutes later. How do you guarantee they are charged exactly that amount?",
        "answer": "Quote Service creates a lock in Redis at checkout open, holding the pair, the rate 1.0850 and an expires_at 900 seconds out. At payment a Lua script atomically checks used = 0 and expires_at > now, then marks the lock used with the payment_id, so a double click or retry cannot spend it twice. The charge is computed on the server from the merchant amount and the locked rate, ceil(10000 / 1.0850) = 9217, and the client never sends a rate. Losing a lock in Redis only causes a re-quote, because no money has moved yet.",
        "level": "senior"
      },
      {
        "question": "Your primary FX provider goes down. What do buyers see, and how do you avoid quoting garbage?",
        "answer": "A poller per provider refreshes 150 USD-based rates every 30 seconds, and the quote path fails over by priority from LSEG to Bloomberg to Open Exchange Rates. Each tick is validated first, so a tick more than 1% away from the last accepted rate on a major pair is rejected unless a second provider confirms it. If every provider fails, the last accepted rate stays in use and its age drives the label: after 5 minutes it is marked stale with a 0.5% wider markup, and after 30 minutes the pair stops quoting. ECB reference rates publish once per working day, so they only serve as a sanity bound.",
        "level": "senior"
      },
      {
        "question": "How do you represent money, and where does rounding happen so cents never go missing?",
        "answer": "Every amount is a BIGINT in minor units with a currency code, because JPY has 0 decimals and BHD has 3. A conversion multiplies by the rate and by 10^(to_exp - from_exp), for example JPY 10,000 at 0.0067 gives 6700 cents. Each payment converts once, with the buyer charge rounded up and the merchant credit rounded down, so the sub-cent difference (0.42 cent on the $100 example) stays with the platform. Rates are stored as NUMERIC(20,10), because low-value currencies such as VND quote around 0.00004 USD and six decimals would leave about two significant digits.",
        "level": "senior"
      },
      {
        "question": "The client times out on the charge call and retries. How do you avoid charging twice and keep both ledgers balanced?",
        "answer": "Every write carries an Idempotency-Key, and payment_id has a UNIQUE constraint on fx_conversions, so a replay returns the first result. The ledger entries, the fx_conversions row and the outbox event commit in one PostgreSQL transaction. The ledger balances per currency, which means EUR debits equal EUR credits and USD debits equal USD credits, and an hourly query grouped by txn_id and currency must return 0 rows. A PSP timeout is treated as UNKNOWN and resolved by polling the PSP, never by charging again.",
        "level": "senior"
      },
      {
        "question": "What breaks first when traffic grows 10x?",
        "answer": "The single ledger primary breaks first. At 10x the average is about 1,160 payments per second and the peak about 5,800, which means about 23K entry inserts per second plus balance updates, more than one PostgreSQL primary should carry in a synchronous design. Shard by merchant or account hash, not by currency, because USD would become one hot shard. Redis is fine, since 50M active locks at about 200 B is about 10 GB and shards by lock_id, and the rate table stays at 15 KB. Treasury exposure also grows 10x, so the $1M hedge trigger needs per-currency limits.",
        "level": "senior"
      },
      {
        "question": "A rate lock is a free option for the buyer. How do you size the markup, TTL and hedge so the platform does not lose money?",
        "answer": "Buyers complete the payment mostly when the market moved in their favor, so losses are adverse-selected. With an assumed 0.5% daily volatility on a major pair, a 15-minute standard deviation is about 0.5% / sqrt(96) = 0.05%, so a 2% markup covers it by about 40 times. Exotic pairs move several times more, so the TTL shrinks from 15 minutes to 5 minutes under high volatility and to 2 minutes with a larger markup under extreme volatility. The risk engine hedges any currency whose net open position passes $1M, and treasury nets the rest daily and sells forward on known future receipts.",
        "level": "staff"
      },
      {
        "question": "The buyer is stuck in a 3DS challenge when the lock expires. What do you do?",
        "answer": "If a payment session is active, the lock is extended once by 5 minutes, and the Redis key already outlives expires_at by 6 minutes to cover it. A second expiry forces a re-quote, and the client shows the new amount before any charge. If the rate moved against the platform by under 0.1%, the platform absorbs the difference instead of interrupting the buyer. The cost is a longer free option, which is why extension is limited to sessions that are already authenticating.",
        "level": "staff"
      },
      {
        "question": "How do you route payments across PSPs by currency and country, and what if one PSP degrades?",
        "answer": "A routing table keyed by currency, country and method ranks PSPs by measured approval rate and fee, refreshed daily from outcomes, behind one adapter interface. Each PSP has a circuit breaker, so when it opens, traffic moves to the next PSP in the ranking. A timeout is UNKNOWN and gets resolved by polling the PSP or its webhook, which is HMAC-verified, before any retry elsewhere. At 10M payments per day, a 1% approval gain on a corridor is real revenue, so routing is measured data and not a hard-coded vendor preference.",
        "level": "staff"
      },
      {
        "question": "There is no direct NGN to BRL rate. How do you quote it without compounding spread?",
        "answer": "Triangulate through USD, so the cross rate is ngn_usd times usd_brl. Use the bid on one leg and the ask on the other, then apply the 2% markup once to the final cross rate and not once per leg, which would charge the buyer about 4%. Exotic pairs have wider spreads and more volatility, so they get a shorter TTL and a wider markup. The quote stores both leg rates in fx_rate_history so the conversion can be audited.",
        "level": "staff"
      },
      {
        "question": "A buyer refunds a cross-currency payment three days later. Which rate do you use, and who pays the difference?",
        "answer": "Refund the buyer the original EUR amount, so the buyer is made whole regardless of how the market moved. The ledger reverses the entries at the original locked rate stored in fx_conversions, and the platform books any difference between that and the current rate as an FX gain or loss account. Whether the platform also refunds its 1.84 EUR fee is a product decision. Because the reversal is itself an idempotent posting with a new key, a retried refund cannot pay out twice.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Single-currency MVP",
        "description": "One PSP and USD settlement only. PostgreSQL ledger, a Redis rate cache and a basic 15-minute lock, which proves the path from charge to settlement.",
        "components": [
          "Single PSP adapter",
          "PostgreSQL ledger",
          "Redis FX cache",
          "Basic rate lock (15 min TTL)"
        ],
        "trigger": "Merchants ask for local-currency settlement"
      },
      {
        "phase": "Phase 2: Multi-currency with FX locks",
        "description": "150+ currencies, several FX providers with failover and validation, atomic lock claims, a per-currency ledger and a PSP routing table.",
        "components": [
          "FX rate service (30 s refresh)",
          "Rate lock service (~5M active at peak)",
          "Multi-PSP router",
          "Treasury daily netting"
        ],
        "trigger": "The conversion decision p99 exceeds 50 ms at 50K lookups per second, or a second PSP is needed for approval rates"
      },
      {
        "phase": "Phase 3: Global treasury and hedging",
        "description": "Automated hedging with per-currency exposure limits, forward contracts and regional PSP endpoints. Shard the ledger by account hash and add a real-time exposure dashboard.",
        "components": [
          "Treasury hedging engine",
          "Regional payment endpoints",
          "Ledger sharding by account hash",
          "Compliance screening service"
        ],
        "trigger": "Peak ledger inserts approach what one primary can carry, or net exposure regularly passes the hedging threshold"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Conversion decision latency p99",
          "target": "< 50 ms",
          "rationale": "The quote and lock read an in-memory rate table and one Redis write, which must not slow checkout at a 50K per second lookup peak."
        },
        {
          "metric": "Rate lock honor rate",
          "target": "100% of claimed locks",
          "rationale": "A claimed lock is a contract with the buyer, so the charge always uses the stored rate and never a recomputed one."
        },
        {
          "metric": "Payment path availability",
          "target": "99.99%",
          "rationale": "That allows about 4.3 minutes of downtime per month, and degraded mode serves the last accepted rate with a staleness label."
        },
        {
          "metric": "Ledger balance accuracy",
          "target": "0 unbalanced transactions per hourly check",
          "rationale": "Debits equal credits per transaction and currency, so any row from the hourly query is a bug and pages immediately."
        }
      ],
      "incidents": [
        {
          "scenario": "Primary FX provider down and rates going stale",
          "detection": "Rate age passes 5 minutes for major pairs, or provider health checks fail",
          "mitigation": "Fail over from LSEG to Bloomberg to Open Exchange Rates, serve the last accepted rate with an orange staleness badge, and widen the markup by 0.5% after 5 minutes."
        },
        {
          "scenario": "Rate lock expired mid-payment",
          "detection": "Payment attempts with an expired lock_id spike",
          "mitigation": "Extend the lock once by 5 minutes on an active session and re-quote if that fails. Absorb the difference when the rate moved by under 0.1%."
        },
        {
          "scenario": "PSP circuit breaker open for a major currency",
          "detection": "Circuit state OPEN for a PSP and approval rate down more than 20%",
          "mitigation": "Route to the next PSP in the routing table, treat timeouts as UNKNOWN and poll them, and alert treasury about settlement delays."
        }
      ],
      "costDrivers": [
        "Institutional FX feed fees for LSEG and Bloomberg",
        "PSP processing fees, which vary by currency, region and payment method",
        "Forward contract premiums and bid-ask costs when hedging exposure",
        "Redis memory for about 5M active locks at peak, about 1 GB"
      ],
      "multiRegion": "FX rates are authoritative in one region near the primary provider and replicated read-only to edge Quote Services. Payment and ledger data follow data residency rules, so EU payments route through an EU PSP endpoint. Treasury netting runs in the settlement timezone."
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
          <p>Start by confirming with your interviewer which side holds the price and the FX risk. The requirements below assume the merchant prices in their own currency, the buyer pays in theirs, and the platform locks the rate during checkout.</p>
          <ul>
            <li><strong>Accept payments in any currency</strong>: Buyer pays in their local currency (EUR, GBP, JPY, INR...)</li>
            <li><strong>Settle in merchant&apos;s currency</strong>: Convert and settle to merchant&apos;s preferred currency</li>
            <li><strong>Real-time exchange rates</strong>: Use live FX rates for conversion at payment time</li>
            <li><strong>FX rate locking</strong>: Lock the exchange rate for a 15-minute window during checkout, with a single 5-minute extension while a payment is in progress</li>
            <li><strong>Multi-currency wallets</strong>: Users and merchants hold balances in multiple currencies, coordinating with our <Link prefetch={false} href="/system-design/problems/74-digital-wallet-system" className="content-internal-link">Digital Wallet System</Link> architecture.</li>
            <li><strong>Cross-border transfers</strong>: Send money internationally with transparent FX fees</li>
            <li><strong>FX markup/fee</strong>: Configurable spread on exchange rates for revenue</li>
            <li><strong>Currency display</strong>: Show prices in buyer&apos;s local currency across the platform</li>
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
          <p>Your interviewer will care most about FX accuracy and rate-lock consistency. A locked rate must hold through checkout even if the market moves, so state clearly that the platform absorbs the FX risk during the lock window and recovers it through the markup and hedging.</p>
          <ul>
            <li><strong>Accuracy</strong>: Amounts are exact integers in minor units, rates are stored with 10 decimal places, and no rounding error is left unexplained</li>
            <li><strong>Low Latency</strong>: Currency conversion decision in &lt; 50 ms</li>
            <li><strong>Consistency</strong>: A claimed lock is honored even if the market moves during checkout</li>
            <li><strong>Compliance</strong>: Adhere to currency regulations per country (capital controls, sanctions screening)</li>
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
          <p>Run this math before you size the rate cache. The key insight is that the whole rate table is only 150 numbers, so 50K lookups per second never needs a network hop, while the lock count depends on how many checkouts are opened and not on how many are paid.</p>
          <CapacityTable rows={capacityRows} />
          <p>The 5M active locks come from an assumption that about 1 in 10 checkouts ends in a payment. If that ratio is 1 in 2, the same math gives about 1M locks at peak, so say the assumption out loud.</p>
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
            <p className="text-sm text-muted">In the room: the FX rate lock at checkout means the platform holds exposure between charge and settlement, and treasury hedging is the staff-level follow-up.</p>
          </div>

          <p>Walk your interviewer through the checkout path first. The Payment Service calls the FX Service for the quote and lock, the Compliance Service for screening, the Ledger Service for double-entry posting, and the Payment Processor for the PSP charge. Rate ingestion runs separately in the background, and payment events flow to Kafka for notifications, risk and settlement. Frame ingestion, locking and settlement as three distinct hops.</p>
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
          <p>Next we examine each component in the architecture, starting with FX rate management because every downstream conversion depends on fresh, validated rates.</p>
          <section>
            <h3>FX Rate Management</h3>
            <p>Say how rates are sourced, validated and marked up before your interviewer asks what happens when a feed goes bad.</p>
            <p>Rate ingestion uses one poller per provider, every 30 s, for 150 USD-based rates:</p>
            <ol>
              <li>Priority 1: LSEG (Reuters) institutional feed.</li>
              <li>Priority 2: Bloomberg institutional feed.</li>
              <li>Priority 3: Open Exchange Rates (retail aggregator, slower refresh).</li>
            </ol>
            <p>ECB euro reference rates, published once per working day, are for cross-check only.</p>
            <p>Before a rate is accepted, reject a tick that differs from the last accepted rate by more than 1% on a major pair unless a second provider confirms it, guarding against bad ticks. Append every accepted rate to <code>fx_rate_history</code> with its provider.</p>
            <p>For a rate with markup, rates are USD per EUR:</p>
            <FormulaList items={[
              { label: "Mid-market rate", formula: String.raw`1.1071` },
              { label: "Platform markup", formula: String.raw`2\%\ \mathrm{against\ the\ customer}` },
              { label: "Customer rate", formula: String.raw`1.1071 \times 0.98 = 1.0850` },
              { label: "Merchant price $100.00", formula: String.raw`100 / 1.0850 = 92.166 \rightarrow \mathrm{buyer\ pays\ EUR\ }92.17` },
              { label: "FX fee", formula: String.raw`100 / 1.1071 = \mathrm{EUR\ }90.33;\quad 92.17 - 90.33 = \mathrm{EUR\ }1.84` },
            ]} />
            <p>On rates older than 5 minutes the markup widens to 2.5%.</p>
            <p>For rate triangulation when there is no direct rate for NGN/BRL, go through USD:</p>
            <Formula>{String.raw`\mathrm{rate} = \mathrm{ngn\_usd\_rate} \times \mathrm{usd\_brl\_rate}`}</Formula>
            <p>Apply the markup once to the final cross rate, not once per leg, and use the bid on one leg and the ask on the other.</p>
          </section>

          <section>
            <h3>FX Rate Locking</h3>
            <p>Rate locking sets the checkout contract. Without it, the buyer sees EUR 92.17, takes five minutes to enter card details, and the price changes before they pay. With a lock, the platform absorbs FX risk for 15 minutes. For a major pair the typical move in that window is about 0.05% (see the sizing in the trade-offs section), far below the 2% markup, but each lock is a free option for the buyer, so the exposure is real.</p>
            <FlowList items={[
              { title: "Create the quote and lock.", children: <>The buyer opens checkout for a $100.00 USD price. Quote Service reads the rate table, applies the markup, and creates the lock. The page shows &quot;EUR 92.17&quot;.</> },
              { title: "Claim the lock when the buyer clicks Pay.", children: <>Payment Service uses a Lua script: if <code>used = 0</code> and <code>expires_at &gt; now</code>, set <code>used = 1</code> and <code>payment_id</code>. The claim is atomic, so a double click or retry cannot spend the lock twice.</> },
              { title: "Charge through the PSP.", children: <>Payment Service computes the charge from the merchant amount and locked rate, then charges the buyer&apos;s card.</> },
              { title: "Post the transaction.", children: <>Write the ledger entries and the <code>fx_conversions</code> row with <code>lock_id</code> together, so the rate used is always provable.</> },
              { title: "Re-quote after expiry.", children: <>If the buyer takes longer than 15 minutes, the claim fails with <code>LOCK_EXPIRED</code> and the client re-quotes at the current rate.</> },
            ]} />
            <CodeBlock language="redis" code={`SET fx_lock:{lock_id} { pair: EUR/USD, rate: 1.0850,
    expires_at: now + 900 s, used: 0 }  EX 1260`} />
            <p>The key outlives <code>expires_at</code> by 6 minutes to cover one 5-minute extension.</p>
            <Formula>{String.raw`\mathrm{buyer\_amount} = \left\lceil 10000\mathrm{\ cents} / 1.0850 \right\rceil = 9217\mathrm{\ euro\ cents}`}</Formula>
          </section>

          <section>
            <h3>Multi-Currency Ledger</h3>
            <p>Per-currency ledger accounts keep FX conversions auditable. This follows the double-entry bookkeeping in our <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger System</Link>, so every cross-border payment creates balanced entries in both currencies.</p>
            <p>Transaction: the buyer pays EUR 92.17 (9217 minor units) and the merchant receives USD 100.00 (10000).</p>
            <ContentTable
              headers={["Entry", "Account", "Direction", "Amount"]}
              rows={[
                { entry: "Entry 1 (EUR ledger)", account: "buyer_eur", direction: "DEBIT", amount: "9217 EUR" },
                { entry: "Entry 2 (EUR ledger)", account: "platform_eur", direction: "CREDIT", amount: "9217 EUR" },
                { entry: "Entry 3 (USD ledger)", account: "platform_usd", direction: "DEBIT", amount: "10000 USD" },
                { entry: "Entry 4 (USD ledger)", account: "merchant_usd", direction: "CREDIT", amount: "10000 USD" },
              ]}
            />
            <p>The EUR ledger sums to zero in EUR and the USD ledger sums to zero in USD. This FX conversion record joins the two ledgers:</p>
            <CodeBlock language="json" code={fxConversionRecord} />
            <p>Per-currency balancing is a check per <code>txn_id</code> and currency: SUM(EUR debits) = SUM(EUR credits), and SUM(USD debits) = SUM(USD credits).</p>
            <p>Rounding dust: <code>10000 / 1.0850 = 9216.58</code>, rounded up to 9217. The 0.42 cent stays in <code>platform_eur</code>, so it shows up inside the 184 cent fee and not as a ledger gap.</p>
          </section>

          <section>
            <h3>Smallest Currency Units</h3>
            <p>Different currencies have different numbers of decimals, so amounts are stored as integers in the smallest unit and conversions adjust for the exponent.</p>
            <ContentTable
              headers={["Currency", "ISO 4217 exponent", "Integer minor-unit example"]}
              rows={[
                { currency: "USD", exponent: "2 decimals ($1.00 = 100 cents)", example: "$100.00 -> 10000 (cents)" },
                { currency: "JPY", exponent: "0 decimals (JPY 100 = 100 yen, no fractional yen)", example: "JPY 100 -> 100" },
                { currency: "BHD", exponent: "3 decimals (0.001 BHD = 1 fils)", example: "0.500 BHD -> 500 (fils)" },
              ]}
            />
            <p>Best practice: store amounts as integers in the smallest unit. Integer math is exact, and converting across currencies must adjust for the exponent:</p>
            <FormulaList items={[
              { label: "Conversion", formula: String.raw`\mathrm{to\_minor} = \mathrm{round}(\mathrm{from\_minor} \times \mathrm{rate} \times 10^{(\mathrm{to\_exp} - \mathrm{from\_exp})})` },
              { label: "JPY 10,000 (10000 minor, exp 0) at 0.0067 USD/JPY", formula: String.raw`10000 \times 0.0067 \times 10^{(2 - 0)} = 6700\mathrm{\ cents} = \$67.00` },
            ]} />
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
            <p>The client never sends a rate. It asks for a quote, exchanges the quote for a lock, and pays against the lock, so the server controls every figure that moves money.</p>
            <CodeBlock language="http" code={fxApi} />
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
            <h3>Redis: Live Rates and Rate Locks</h3>
            <p>Rates keep an <code>updated_at</code> so the age rules in the fault tolerance section can be computed, and the key TTL is only garbage collection. Locks carry their own TTL and are claimed atomically.</p>
            <CodeBlock language="redis" code={`HSET fx_rate:{base}:{quote} rate 1.1071 bid 1.1069 ask 1.1073 provider lseg updated_at 1773486000
EXPIRE fx_rate:{base}:{quote} 3600

HSET fx_lock:{lock_id} pair EUR/USD rate 1.0850 expires_at 1773486900 used 0
EXPIRE fx_lock:{lock_id} 1260`} />
          </section>
          <section>
            <h3>PostgreSQL: Conversions, Rate History and Ledger</h3>
            <p>Locks live in Redis while they are open, and the durable record is written in the same transaction as the ledger entries, so the rate used for any payment can be proven for 7 years.</p>
            <CodeBlock language="sql" code={pgSchema} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
            <p>Rates fail gradually and not all at once, so the label and the markup follow the age of the rate.</p>
            <p>The provider priority order is LSEG, then Bloomberg, then Open Exchange Rates. Every 30 seconds, per pair:</p>
            <FlowList items={[
              { title: "Select a provider.", children: <>Take the rate from the highest-priority provider that answered.</> },
              { title: "Fail over.", children: <>If it fails or times out, fall to the next provider.</> },
              { title: "Retain the last accepted rate.", children: <>If all fail, keep it and mark it with its age.</> },
              { title: "Cross-check only.", children: <>ECB reference rates (daily) are only a sanity bound, never a live source.</> },
            ]} />
            <p>Staleness rules compute age from <code>updated_at</code>:</p>
            <ContentTable
              headers={["Rate age", "Status", "Action"]}
              rows={[
                { age: "< 1 min old", status: "\"live\" (green)", action: "Quote normally" },
                { age: "1-5 min old", status: "\"recent\" (yellow)", action: "Quote normally" },
                { age: "5-30 min old", status: "\"stale\" (orange)", action: "Show a warning; markup widens by 0.5%" },
                { age: "> 30 min old", status: "\"expired\" (red)", action: "Stop quoting this pair" },
              ]}
            />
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
                  <li>Quote, then lock, then charge, then settle flow (8 min)</li>
                  <li>Minor units as integers rather than floating point numbers (9 min)</li>
                  <li>Rate lock claimed at payment protects buyer and merchant (8 min)</li>
                </ul>
              </li>
              <li>Frame the problem as FX risk management rather than basic currency conversion, because the platform holds exposure between charge and settlement.</li>
              <li>Walk through checkout. Lock the FX rate when checkout opens (15-minute window), charge in the buyer currency, and settle to the merchant in their currency.</li>
              <li>Explain the rate sourcing hierarchy. Start with the primary provider, fall back to the next provider, and finally use the last accepted rate with a staleness flag and a wider spread.</li>
              <li>Cover treasury hedging by netting daily FX exposure per currency and executing forward contracts to limit platform P&amp;L swings.</li>
              <li>Mention payment routing from a data-driven table, with regional acquirers for local methods such as UPI and PIX.</li>
              <li>Discuss the multi-currency ledger with separate balance accounts per currency and cross-currency transfers through FX conversion entries, coordinating with the <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger System</Link> and <Link prefetch={false} href="/system-design/problems/74-digital-wallet-system" className="content-internal-link">Digital Wallet System</Link>.</li>
              <li>Orchestrate multi-step cross-currency payments and merchant payouts using the saga pattern detailed in <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>, and make every step safe to retry with the ideas in <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency &amp; Exactly-Once Effects</Link>.</li>
              <li>Common pitfall: quoting live mid-market rates without locking at checkout, because a move between cart and capture creates merchant disputes and unpredictable buyer prices.</li>
            </ul>
          </section>
          <section>
            <h3>Settlement and Treasury</h3>
            <p>Payments pile up exposure in several currencies during the day, and treasury nets it before trading.</p>
            <p>The platform accumulates various currencies throughout the day: EUR balance: +EUR 500K, USD balance: -USD 542K, GBP balance: +GBP 100K.</p>
            <FlowList items={[
              { title: "Net the positions.", children: <>Calculate the net position per currency.</> },
              { title: "Trade wholesale FX.", children: <>Execute FX trades in the wholesale market, with tighter spreads than retail.</> },
              { title: "Pay merchants.", children: <>Pay out merchants in their settlement currency.</> },
              { title: "Settle payouts.", children: <>Payouts settle T+1 to T+2 (1-2 business days), depending on the corridor.</> },
            ]} />
            <p>For FX hedging, if the platform knows it will receive EUR 1M tomorrow from European sales and owes USD to merchants, it sells EUR forward today and locks in today&apos;s rate. That removes FX risk on the amount until the real EUR arrives.</p>
          </section>
          <section>
            <h3>Payment Routing by Currency</h3>
            <p>No single PSP is best everywhere, so routing is a ranked table per currency, country and method.</p>
            <p>Different PSPs have different strengths per currency and country. Routing is data-driven: a routing table keyed by <code>(currency, country, method)</code> ranks PSPs by measured approval rate and cost, refreshed daily.</p>
            <ContentTable
              headers={["Payment type", "Routing order"]}
              rows={[
                { type: "INR cards and UPI", routing: "Razorpay first (local acquiring), global PSP second" },
                { type: "EUR cards", routing: "An EU-acquiring PSP first (such as Adyen), global PSP second" },
                { type: "USD cards", routing: "Global PSP first" },
                { type: "Local methods (iDEAL, PIX)", routing: "Regional acquirers" },
              ]}
            />
            <p>When a per-PSP circuit breaker opens, route to the next PSP in the ranking. A timeout is UNKNOWN, not failed: poll the PSP before retrying anywhere else.</p>
            <p>Benefits: higher approval rates, lower fees, fewer chargebacks.</p>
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
            <p>Multi-currency checkout balances FX spread revenue against buyer trust, governed by the lock window and the platform hedging policy.</p>
            <p>The platform locks EUR/USD at 1.0850 for 15 min for the buyer. A lock is a free option: the buyer pays only if the market moved in the buyer&apos;s favor, and then the platform loses on the conversion, say if EUR/USD falls to 1.0750.</p>
            <Formula>{String.raw`10\mathrm{M\ cross\text{-}currency\ payments/day} \times {\sim}\$50 = {\sim}\$500\mathrm{M\ daily\ volume}`}</Formula>
            <p>Sizing the markup assumes ~0.5% daily volatility on a major pair:</p>
            <Formula>{String.raw`\mathrm{15\text{-}minute\ standard\ deviation} = 0.5\% / \sqrt{96} \approx 0.05\%`}</Formula>
            <p>A 2% markup is about 40 times that, so it covers the lock window with room for exotic pairs that move several times more.</p>
            <FlowList ordered={false} items={[
              { title: "Markup.", children: <>Covers the expected move on majors.</> },
              { title: "Auto-hedging.", children: <>If the net open position in any currency exceeds $1M, execute a hedge.</> },
              { title: "Dynamic lock TTL.", children: <>Normal = 15 min, high volatility = 5 min, extreme = 2 min with a larger markup.</> },
            ]} />
          </section>
        </div>
      ),
    },
  ],
};
