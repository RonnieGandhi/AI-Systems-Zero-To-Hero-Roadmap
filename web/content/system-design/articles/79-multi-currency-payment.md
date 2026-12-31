A buyer sees a price in euros, the merchant expects dollars, and the exchange rate moves while the buyer is still typing a card number. Someone has to carry that risk, and your design decides who, for how long and how much.

> **The answer in 30 seconds.** Quote a rate that includes your margin and hold it for 15 minutes. When the buyer pays, record the claim on that quote durably, then charge through a payment provider. After confirmation, post a ledger that balances in each currency, and hedge whatever currency you are left holding.

## Functional requirements

1. Show prices in the buyer's currency using a rate that is held for them.
2. Charge in that currency and credit the merchant in theirs.
3. Choose a payment provider by currency, country and method.
4. Refund a cross-currency payment.
5. Track the platform's currency exposure.

**Out of scope:** holding multi-currency balances for users, which is [the digital wallet](/system-design/problems/74-digital-wallet-system), and building the card rails.

**Ask before designing:** who carries the rate risk, how long must a price hold, and does the merchant have to receive an exact amount in their own currency?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Rate honesty | The buyer pays exactly the quoted amount while it is valid | The server stores the rate, the client never sends it |
| Correctness | One charge per payment, ledger balanced per currency | Idempotency and a payment state machine |
| Quote speed | Conversion decision under 50 ms | Rates held in memory |
| Payment latency | Provider charge under 500 ms in the normal case | No extra hops on checkout |
| Availability | 99.99% | Several rate sources and several payment providers |

## Capacity estimates

Take 10 million payments a day worth 500 million dollars, and ten quotes for every payment made.

| Estimate | Working | So what |
|---|---|---|
| Payment rate | 10M / 86,400 = 116 per second, about 580 at 5 times peak | One ledger database can cope today |
| Quotes | 100M a day, about 5,800 per second at peak | Live quotes at peak: 5,800 × 900 s = about 5M |
| Quote memory | 5M × 200 bytes = 1 GB | Trivial for Redis |
| Ledger | 4 entries × 10M = 40M a day, at 300 bytes = 30 TB in seven years | Partition by month |
| Exposure | A 1% move on one day's volume = 5 million dollars | Hedging is part of the design |

Say this aloud: **the traffic is modest, the money at risk is not**.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Rate | Pair, mid rate, provider, time received | Currency pair, in memory |
| Quote | Rate, amounts, expiry, merchant | `quote_id`, in Redis |
| Payment | State, claimed quote and its rate, provider reference | `payment_id`, unique idempotency key, unique live `quote_id` |
| Conversion | Both amounts, rate, mid rate, fee | Unique `payment_id` |
| Ledger entry | Account, currency, debit or credit, minor units | `payment_id`, account |

PostgreSQL is the truth from the moment the buyer presses pay. Before that, a lost quote only costs a new quote.

```sql
CREATE TABLE payments (
  payment_id uuid PRIMARY KEY,
  merchant_id uuid, idempotency_key text, quote_id uuid,
  charge_minor bigint, charge_ccy char(3),
  payout_minor bigint, payout_ccy char(3),
  rate numeric(20,10), mid_rate numeric(20,10),
  state text, provider text, provider_ref text,
  refunded_minor bigint NOT NULL DEFAULT 0,
  UNIQUE (merchant_id, idempotency_key)
);
CREATE UNIQUE INDEX one_use_per_quote ON payments (quote_id)
  WHERE state <> 'FAILED';

CREATE TABLE conversions (payment_id uuid PRIMARY KEY, ...);
CREATE TABLE ledger_entries (
  payment_id uuid, account text, currency char(3),
  direction text, amount_minor bigint CHECK (amount_minor > 0),
  posted_at timestamptz);
CREATE TABLE rate_history (pair text, mid numeric(20,10),
  provider text, received_at timestamptz);
```

The partial index is the whole "use a quote once" rule in one line. The payment row copies the rate, so the quote may expire from Redis and the proof remains.

## API design

```
POST /v1/quotes     {merchantId, amountMinor, fromCurrency: USD, toCurrency: EUR}
                    -> {quoteId, chargeMinor: 9217, rate, expiresAt}
POST /v1/payments   Idempotency-Key, {quoteId, paymentMethod}
                    -> {paymentId, status: captured | processing | failed}
GET  /v1/payments/{id}
POST /v1/payments/{id}/refunds   Idempotency-Key
```

The client sends a `quoteId`, never a rate or a charge amount. `processing` means the outcome is not known yet. An expired quote returns a clear error with a new one to accept.

## High-level design

### When do you fix the exchange rate?

| | At quote time, locked | At charge time, live | Left to the buyer's card issuer |
|---|---|---|---|
| Buyer sees | An exact amount | An estimate | The merchant's currency |
| Rate risk | Yours, for the lock window | The buyer's | The buyer's |
| Complexity | Quotes, expiry, hedging | Low | None |
| Choose it for | Consumer checkout | Business invoices that accept variation | Small volumes abroad |

**My advice:** lock it. An exact price converts better and causes fewer disputes, and you charge a margin for carrying the risk. Be able to say how large that margin is compared with the movement you are exposed to.

### Draw this

```board
group green Checkout: buyer pay psp
group purple After commit: db events

redis [1,1] yellow: Live quotes | 15 min expiry
quote [0,1] blue: Quote service | adds margin
rates [0,0] blue: Rate service | validates ticks | keeps history
feeds [1,0] white: Rate providers | polled every 30 s

buyer [0,2] white: Buyer checkout | sends quoteId only
pay [1,2] green: Payment service | claims quote once | state machine
psp [2,2] white: Payment providers | routed per country | breaker on each
resolver [3,2] red: Resolver | settles UNKNOWN charges

screen [0,3] blue: Compliance check | sanctions screening
db [1,3] yellow: PostgreSQL | payments, conversions | ledger, outbox
events [2,3] purple: Event log | treasury, settlement | receipts

feeds -> rates
rates -> quote
quote -> redis
buyer -> quote
buyer -> pay
pay -> redis
pay -> screen
pay -> psp
resolver !> psp
pay -> db
db ..> events
```

Build it up on a real whiteboard in this order:

1. **Quote:** rates in memory, margin added, held with an expiry.
2. **Pay:** claim once, charge, record the result.
3. **Books:** a balanced entry pair in each currency.
4. **Risk:** events feed exposure tracking, hedging and settlement.
5. **Failure:** unknown charges, stale rates and provider outages.

### One payment, end to end

The merchant prices an item at 100.00 dollars and the buyer pays in euros. The mid rate is 1.1071 dollars per euro.

1. The quote service applies a 2% margin (1.1071 × 0.98 = 1.0850) and returns 92.17 euros, valid for 15 minutes.
2. The buyer presses pay with a `quoteId` and an idempotency key.
3. The payment service inserts a payment row, copying the rate and amounts. That claims the quote.
4. It screens the parties, saves `CHARGING`, and sends 92.17 euros to the chosen provider with `payment_id` as the provider's key.
5. The provider confirms and the state becomes `CAPTURED`. One transaction then writes the conversion, four ledger entries and an outbox event, and marks it `POSTED`.
6. Events feed the receipt, the exposure tracker and settlement.

## Deep dives

### How do you honour the quote exactly once?

**The obvious approach** marks the quote used in Redis with an atomic script, then charges. It stops double clicks. But a crash after the flag leaves a burned quote with no payment behind it, and a Redis failover can forget the flag and let it be used twice.

**Instead**, keep the claim where the money records are. The pay request reads the quote, checks that it has not expired, then inserts the payment row. The unique index on live `quote_id` decides:

- **Double click or retry** with the same key: the idempotency constraint fires, and you return the existing payment.
- **Second payment** on the same quote: the quote index rejects it.
- **Declined card:** that row becomes `FAILED`, leaves the index, and the buyer can try another card at the same price.

At a few hundred payments a second, the database write is cheap.

**What fails next** is the clock. If a 3-D Secure challenge is running when the quote runs out, allow one 5 minute extension and keep the Redis key long enough to cover it. After that, quote again and show the new amount before charging. Never charge a different number from the one on screen.

### How can the charge and the ledger both be right?

**The obvious approach** wraps the provider call and the ledger write in one database transaction. The provider is outside your database. A rollback cannot take back a charge, and the transaction holds locks for as long as the provider is slow.

**Instead**, use states, saved before each external call:

```diagram
CREATED───>CHARGING───>CAPTURED───>POSTED
              │
              ├───>FAILED     definite decline
              │
              └───>UNKNOWN    timeout, so ask the provider, then decide
```

Every move is `UPDATE ... WHERE state = :expected`, so the request thread, a webhook and a recovery job cannot each apply it. Send `payment_id` as the provider's idempotency key.

On a timeout the state is `UNKNOWN`: query the provider or wait for its signed webhook. **Never retry on a different provider** while unknown, or the buyer can be charged twice. A resolver also sweeps rows stuck in `CHARGING`, which is what a crash looks like.

Once captured, one local transaction writes the conversion, the entries and the outbox event. `conversions.payment_id` is unique, so posting twice fails. If posting fails, retry it. The money has moved, so the books must catch up.

> See [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state) and [Distributed Transactions](/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga).

### What does the ledger look like?

**The obvious approach** writes one debit of 92.17 and one credit of 100.00. Those are different units. Nothing sums to zero, so no check can ever prove the books.

**Instead**, balance each currency through an FX position account:

| Currency | Debit | Credit |
|---|---|---|
| EUR | Due from provider 92.17 | FX position 92.17 |
| USD | FX position 100.00 | Due to merchant 100.00 |

Each currency balances on its own, and the conversion record links them. At mid rate the buyer would have paid 90.33 euros, so the margin is 1.84 euros. The position accounts are your exposure: you are holding euros and owe dollars.

Use integers in minor units. Yen has no decimals and Bahraini dinar has three, so the conversion must use each currency's exponent. Keep rates as exact decimals, never floats. Convert once and apply one rounding rule. Here 100 / 1.0850 = 92.1659, rounded up to 92.17, and the extra 0.4 of a cent is recorded as part of your fee, not lost.

**What fails next** is a lazy check. Verify debits equal credits per payment **and** currency, or two errors in different payments can cancel. Later the provider pays out, usually net of its fee. Post the fee to an expense account and clear `Due from provider` against your bank, so anything left in that account is money still owed to you.

> The double-entry rules in full: [banking ledger](/system-design/problems/78-banking-ledger-system).

### What if the rate feed goes wrong?

**The obvious approach** quotes whatever the provider sends. One misplaced decimal point, and buyers purchase at a tenth of the price until someone notices.

**Instead**, treat a bad price as worse than no price. Poll several providers every 30 seconds. Reject a tick that differs by more than 1% from the last accepted rate on a major pair unless a second provider agrees. Store every accepted rate with its source. If all providers are down, use the last accepted rate with these limits:

| Rate age | Action |
|---|---|
| Under 5 minutes | Quote normally |
| 5 to 30 minutes | Widen the margin by 0.5% |
| Over 30 minutes | Stop quoting that pair |

Age comes from the time the rate was received, stored with it. A cache expiry cannot tell you how old a value is.

With no direct pair, such as naira to real, go through dollars and add the margin **once**, not on each leg.

**What fails next** is a real crash in a currency, which the 1% filter rejects too. When providers agree on a large move, accept it, and pause quoting for a moment rather than serving the old price. Quotes already issued still stand, so this is the moment your exposure limit matters.

### Who carries the currency risk?

**The obvious approach** says the margin covers it. Test that claim.

You carry the risk from quote until treasury converts the money. A held rate is also a free option for the buyer, who finishes more often when the market moved in their favour. Over 15 minutes, a major pair with 0.5% daily volatility moves about 0.5% × √(15/1440), or 0.05%. A 2% margin covers that easily.

The larger risk is the days until settlement. Sell the 92.17 euros at 1.098 and you receive 101.20 dollars against 100.00 owed. Sell at 1.080 and you receive 99.54, a loss.

So net the positions per currency, hedge automatically above a limit such as 1 million dollars, and for volatile currencies shorten quote lifetimes and widen the margin.

**What fails next** is an exposure number that drifts. Rebuild it from the position accounts, not from a counter that repeated events can inflate.

### What breaks, and what happens next?

| Failure | What the buyer sees | How you recover |
|---|---|---|
| Redis loses quotes | "Price expired", a new quote | Nothing to repair, no money moved |
| Provider times out | "Processing" | Query or webhook, no second charge |
| Provider down | A slightly longer checkout | Route new charges elsewhere |
| Crash after capture | "Processing" briefly | Resolver posts the ledger |
| Ledger database down | Checkout pauses | Do not charge without a saved state |
| All rate feeds down | Quotes, then none for that pair | Widen, then stop |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Locked quote | An exact price for the buyer | You carry the rate risk |
| Claim in the database | No burned or doubly used quotes | One write before charging |
| Several providers | Better approval rates and fewer outages | Routing and reconciliation per provider |
| Wider margin | More safety | Fewer completed payments |
| Daily netting | Cheaper currency trades | Exposure during the day |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "The client sends the amount and rate" | The server computes both from a stored quote |
| "On timeout, try the next provider" | Unknown is resolved before any other attempt |
| "One ledger row with both currencies" | Balance each currency, link them with a conversion record |
| "Refund at today's rate" | Return what the buyer paid, and book the difference as your gain or loss |
| "Shard the ledger by currency" | Dollars would be one hot shard, so shard by merchant |

**How deep to go:** with one to two years of experience, a locked quote, safe charging and integer money make a good answer. Senior candidates are expected to discuss unknown outcomes, the two-currency ledger and exposure.

## 60-second recall

- **Quote:** rate plus margin, 15 minute expiry, server side.
- **Claim:** unique `quote_id` on the payment row.
- **Charge:** states saved first, timeout means unknown.
- **Ledger:** balanced per currency, FX position shows exposure.
- **Feeds:** validate, fail over, widen, then stop.
- **Numbers:** 580 payments a second at peak, 5M live quotes, 5 million dollars per 1% move.
- **Line to remember:** every quoted price is a promise you must be able to afford.

:::depth Senior | Refunds across currencies | Make the buyer whole and book the movement yourself.
A buyer who paid 92.17 euros expects 92.17 euros back, whatever the market did. Post new entries that reverse the original ones at the original rate, linked to the payment. You then have to buy those euros at today's rate, which produces a gain or loss that you record separately.

For example, if the euro has risen to 1.12, returning 92.17 euros costs 103.23 dollars against the 100.00 you took back from the merchant, a loss of 3.23.

A refund is its own payment flow, with its own idempotency key and unknown state. For partial refunds, reserve the amount first:

```sql
UPDATE payments SET refunded_minor = refunded_minor + :x
 WHERE payment_id = :p AND refunded_minor + :x <= charge_minor;
```

Run it in the same transaction that inserts the refund row under its unique key, so a retry does not reserve twice. Two concurrent refunds then cannot exceed the charge. Release the amount only on a definite failure. Whether you return your margin is a product decision.
:::

:::depth Senior | Routing between providers | Send each payment where it is most likely to be approved.
Keep a table per currency, country and method, ranking providers by approval rate and cost, updated from real outcomes. Send a small share of traffic to the second choice all the time, or you have no fresh data on it and discover its problems during an outage. A local provider often approves more cards and charges less than a foreign one. Put a [circuit breaker](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads) on each.

Failover is safe only **before** a charge is sent, or after a definite refusal. A decline for insufficient funds should not be sprayed across providers, because it annoys issuers and will fail anyway. An error such as "provider unavailable" is a fair reason to try another.

Record each attempt as its own row with its provider and outcome, so a late webhook from the first attempt is still understood.

Saved cards are often tied to the provider that stored them, so switching needs tokens that work across providers. Reconcile each provider's settlement file against your ledger daily: it shows fees, charges you thought had failed and charges that never arrived.
:::

:::depth Senior | Publishing to treasury and settlement | Downstream systems must hear about every capture, and only real ones.
Write the event to an outbox in the same transaction as the ledger entries. A relay publishes it, possibly more than once.

So the exposure tracker must not simply add each event it receives. Store processed payment ids with the running total, updated together, or rebuild positions from the ledger's FX position accounts on a schedule. Comparing the two is a cheap alarm: if the tracker and the ledger disagree about how many euros you hold, hedge from the ledger and find the bug.

A settlement job that pays out twice on a repeated event is the expensive version of this bug. Give every payout a row with a unique `(merchant_id, settlement_date, currency)`, mark which payments it covers, and send your payout id as the bank's idempotency key.

See [the outbox pattern](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox).
:::

:::depth Staff | Checkout in several regions | Quotes can be local. The claim must have one owner.
Rates and quotes can be served from every region. Give each merchant a home region that owns its payments and ledger, and encode that region in the `quoteId` so the pay request is routed there.

Claiming in whichever region received the request would let two regions each accept the same quote during a partition, since a unique index only protects one database.

Quotes themselves can live only in the region that made them. Losing them costs a re-quote.

If the home region fails, asynchronous copies may lack the latest captures. Reconcile with the providers before letting those payments be retried, because they are the outside record of what was charged. State that checkout for those merchants pauses while you do it.

Rate tables differ by a few seconds between regions, which is harmless, because each quote records the rate it used and you honour that number. Watch for a region whose feed has stalled: apply the same age limits there.
:::
