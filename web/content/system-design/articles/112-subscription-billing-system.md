Charging a card once is a payments problem. Charging 50 million cards on the right day, every month, through timeouts, plan changes and February, without ever double charging, is a billing problem.

> **The answer in 30 seconds.** Keep subscriptions and invoices in PostgreSQL. A scheduler finds what is due, workers create one invoice per period under a unique key, record a payment attempt, and only then call the payment gateway. A timeout leaves the attempt `unknown` until the gateway tells you the truth.

## Functional requirements

1. Merchants define plans and prices. Customers subscribe, trial, change plan, pause and cancel.
2. Each billing period produces an invoice with base, proration, tax and discount lines.
3. Charge it, retry failed payments over two weeks, and notify the customer.
4. Send signed webhooks to merchants and keep the invoice history.

**Out of scope:** storing card numbers, computing tax rules and revenue recognition. A payment gateway and a tax service do those.

**Ask before designing:** is billing flat, per seat or by usage, how many charges a second does the gateway allow, and does access continue while a payment is failing?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| No double charge | At most one effective successful charge per invoice | Unique keys, attempt records, reconciliation |
| Auditability | Explain any charge years later | Immutable invoices and an event history |
| Batch speed | 99% of renewals processed within 2 hours | Parallel workers over shards |
| Availability | 99.99% for the subscription API | Billing jobs never block it |
| Webhooks | Over 99.5% delivered within 5 minutes | Outbox, retries, dead letter queue |

## Capacity estimates

Take 50 million active subscriptions, mostly monthly, and about 2 KB per invoice with its lines.

| Estimate | Working | So what |
|---|---|---|
| Renewals | 50M ÷ 30 = 1.7M a day, about 20 a second | Tiny on average |
| Billing day spike | If 30% renew on the 1st: 15M ÷ 2 hours = 2,100 a second | Averages lie. Plan for 5,000 a second |
| Workers | 5,000 ÷ 100 a second per worker = 50 workers | Easy, but pool database connections |
| Storage | 1.7M × 2 KB = 3.4 GB a day | Partition by month, archive old ones |

The sentence to say: **the load is a calendar spike, and the slowest part is the payment gateway's rate limit, not your database.** See [back-of-the-envelope estimation](/system-design/core-concepts/01-back-of-the-envelope-estimation).

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Subscription | Price version, anchor day, time zone, current period, status, `version` | Id, and `(shard, next_billing_at)` |
| Invoice | Frozen prices and tax, status, line items | Unique `(subscription_id, period_start, kind)` for renewals |
| Payment attempt | Attempt number, gateway key and id, status | Unique `(invoice_id, attempt_number)` |
| Subscription event | What changed, who did it, when | `(subscription_id, version)` |
| Outbox row | An event waiting to be published | Unpublished flag |

The indexes are where the guarantees live:

```
subscriptions (shard, next_billing_at, id)       the scheduler's scan

UNIQUE invoices (subscription_id, period_start)  WHERE kind = 'renewal'
UNIQUE invoices (source_change_id)               WHERE kind = 'proration'
UNIQUE payment_attempts (invoice_id, attempt_number)
UNIQUE payment_attempts (invoice_id)  WHERE status IN ('pending','unknown')
UNIQUE payment_attempts (invoice_id)  WHERE status = 'succeeded' AND effective
UNIQUE gateway_events (provider_event_id)
```

Money is an integer in the currency's smallest unit. Calculate proration in decimal, round by a stated rule, and never use floating point. Prices are versioned and never edited, so an old subscriber keeps the old amount until you move them on purpose.

## API design

```
POST  /v1/subscriptions          Idempotency-Key  { customerId, priceId }
PATCH /v1/subscriptions/{id}     Idempotency-Key  { priceId, expectedVersion }
POST  /v1/subscriptions/{id}/cancel                { atPeriodEnd: true }
POST  /v1/gateway/webhooks       signature verified, deduplicated by event id
GET   /v1/invoices?customerId=   invoice history
```

`expectedVersion` makes two concurrent plan changes safe: the second gets a 409 and rereads. Store a hash of the request with each idempotency key, and reject the same key with a different body. An idempotency key covers one request. It does not protect you from a scheduler running twice, which is the job of the database keys above.

## High-level design

### Charge first, or record first?

| | A nightly job that calls the gateway | Rows first, then call |
|---|---|---|
| Crash mid-run | Unknown who was charged | Restart and continue from the rows |
| Running it twice | Double charges | The unique key rejects the second invoice |
| Gateway timeout | Looks like a failure | Recorded as `unknown` |

**My advice:** record first, always. Every step commits a row before it does anything outside your database. Keep the current state in normal tables and append an event in the same transaction. Full event sourcing is defensible for disputes, but rebuilding state from events is more than most interviews need.

> The pattern is [Safe Commands and Exclusive State](/system-design/playbooks/safe-commands-and-exclusive-state).

### Draw this

```board
group green Billing run: scheduler queue workers gateway
group blue Fan-out: relay merchant

scheduler [0,0] white: Scheduler | due renewals and retries | sharded, leased
queue [1,0] purple: Billing queue | one job per renewal
workers [2,0] blue: Invoice workers | invoice + attempt | then charge
gateway [3,0] white: Payment gateway | tokenized cards | idempotency keys

api [0,1] white: Subscription API | plans and changes
db [1.5,1] green: PostgreSQL | invoices, attempts | unique keys, outbox
hooks [3,1] blue: Payment handler | webhooks and polling | settles unknowns

relay [1.5,2] purple: Outbox relay | publishes events | feeds customer emails
merchant [2.5,2] white: Merchant webhooks | signed, retried

scheduler -> queue
queue -> workers
workers -> gateway
api -> db
workers -> db
gateway ..> hooks: result
hooks -> db
db ..> relay
relay ..> merchant
```

On a real whiteboard, build it up in this order:

1. **One subscription:** create an invoice, record an attempt, charge, store the result.
2. **Millions due:** a scheduler and queue feeding workers, with a unique renewal key.
3. **The gateway is asynchronous:** verified webhooks plus polling settle each attempt.
4. **Others need to know:** an outbox, then dunning emails and merchant webhooks.

### One renewal, end to end

1. The scheduler finds a subscription whose `next_billing_at` has passed and queues `(subscription_id, period_start)`.
2. A worker reads the row and checks it is still due and not cancelled.
3. It computes the lines and tax.
4. In one transaction it locks the row, rechecks its version, inserts the invoice and lines, moves the subscription to the next period, inserts attempt 1 as `pending`, and writes an outbox row.
5. After commit it calls the gateway with that attempt's key.
6. The gateway answers or sends a webhook. One transaction settles the attempt and the invoice.
7. The relay publishes "invoice paid", and the merchant is told.

## Deep dives

### How do you guarantee a customer is not charged twice?

**The obvious approach** checks "is there already an invoice this month?" and then creates one. Two workers both check, both find nothing, and the customer pays twice. Queues redeliver and schedulers restart, so this will happen.

**Instead**, let the database refuse. You cannot get exactly-once execution across a network. You get **one effective charge** from layers:

| Layer | Stops |
|---|---|
| API idempotency key | A client retrying a request |
| Unique renewal key | The scheduler or queue creating a second invoice |
| Gateway idempotency key, one per attempt | A worker retrying the same charge |
| Only one open attempt per invoice | A new charge while the last is unresolved |
| Only one effective success per invoice | A second capture being counted |

The worker's job is safe to run any number of times:

```
compute lines and tax                            -- outside the transaction
BEGIN
  lock the subscription row
  if version changed: stop and recompute
  if status or period no longer matches the job: stop
  INSERT invoice ... ON CONFLICT DO NOTHING      -- 0 rows: stop
  INSERT lines, attempt 1 'pending', outbox
  UPDATE subscription SET next period, version = version + 1
COMMIT
call gateway(key = attempt id)                   -- outside the transaction
```

Never hold the transaction open across the gateway call. A slow gateway would pin locks and connections.

**What fails next:** the worker dies after commit and before calling. A sweeper finds `pending` attempts older than a few minutes and sends them with the **same** key. If two captures still happen, record both, mark one effective and refund the other with its own stable key.

> Background: [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### The gateway timed out. Now what?

**The obvious approach** treats a timeout as a failure and tries again as a new charge. The first charge may have succeeded, with only the reply lost.

**Instead**, record what you know, which is nothing:

```diagram
created -> pending -> succeeded
                   -> failed     --> dunning creates the NEXT attempt
                   -> unknown    --> ask the gateway, then succeeded or failed
```

A timeout means **unknown**, not failed. Do not create a new attempt. Retry the same one with the same key, or look the charge up by your attempt id (sent as metadata), and wait for the webhook. The one-open-attempt index makes a mistaken new charge impossible to record.

**The trap:** gateways forget idempotency keys after a while, often a day or so. A replay after that can charge again. Past that window, query the gateway first.

A 429 is different. The gateway did not process it, so reschedule the same attempt.

**What fails next:** the gateway is down for hours and unknowns pile up. Stop sending new charges with a circuit breaker, keep access running under your grace policy, and resolve the oldest first when it returns.

### How do you find what is due, safely?

**The obvious approach** is a midnight cron that selects every due subscription. It is one machine, one long query and no way to resume.

**Instead**, split subscriptions into 64 shards of about 780,000 each. One scheduler holds a lease per shard and walks the index in pages:

```
SELECT id, next_billing_at FROM subscriptions
 WHERE shard = :s AND next_billing_at <= now()
   AND (next_billing_at, id) > (:last_time, :last_id)
 ORDER BY next_billing_at, id
 LIMIT 1000;
```

A cancelled subscription has its `next_billing_at` cleared, so it drops out of the scan. The scheduler queues the page, then saves the cursor. A crash between the two queues the page again, which the unique key absorbs. Each sweep starts from the beginning of the due range, so a row is not missed because a cursor passed it.

A paused scheduler can wake up believing it still leads, so each lease carries a rising epoch and workers reject old ones. The unique renewal key is what actually protects money. The epoch only stops wasted and stale work.

**The calendar trap:** store the **anchor day**, not "previous date plus one month". A subscription anchored on the 31st bills on 28 February and then 31 March. Adding a month to 28 February would leave it on the 28th forever. Compute in the merchant's chosen time zone, decide what happens to a local time that daylight saving skips or repeats, and store the result as UTC.

> See [Durable Work and Scheduling](/system-design/playbooks/durable-work-and-scheduling).

### How do you handle plan changes mid-period?

**The obvious approach** edits the price on the subscription and charges the difference. Nobody can later explain the number, and two changes in a month collide.

**Instead**, write separate lines, never one net figure. A customer on a $30 plan upgrades to $100 halfway through a 30-day month:

| Line | Working | Amount |
|---|---|---|
| Unused time on $30 plan | $30 × 15 ÷ 30 | -$15.00 |
| Rest of month on $100 plan | $100 × 15 ÷ 30 | +$50.00 |
| Due now | | $35.00 |

A proration invoice needs its own key, the id of the change that caused it. Otherwise two upgrades in one month collide with each other or with the renewal. A downgrade produces a negative total, which becomes credit on the next invoice rather than a refund, unless the merchant says otherwise. Finalized invoices never change. Correct them with a credit note.

**The race:** an upgrade arrives as the renewal runs. Both take the subscription row and both check `version`. If the renewal commits first, the upgrade gets a 409, and the retry computes against the new period instead of crediting days from the old one. If the upgrade commits first, the worker sees a changed version and recomputes its lines before writing.

### How do you get through billing day?

**The obvious approach** adds workers until the run finishes in time. At 500 charges a second from the gateway, 15 million charges take over eight hours, however many workers you have.

**Instead**:

- Build draft invoices hours early, leaving only finalize and charge for the billing moment.
- Put charging behind its own queue with a rate limiter matched to the gateway's limit, and honour its 429 responses.
- Order the queue so that trial conversions and dunning retries are not stuck behind millions of routine renewals.
- To meet a two-hour target, get a higher contracted limit, use several gateways or stagger anchor times. Say that out loud. It is often the real constraint.

Size the workers from the limit, not the other way round. At 500 charges a second and 2 seconds per gateway call, you need 1,000 calls in flight. That is cheap for asynchronous workers and ruinous if each call holds a thread and a database connection.

Keep a switch that pauses charging for one merchant or for everyone. When a pricing bug appears at 00:10 on the 1st, stopping the queue is worth more than any clever recovery afterwards.

Alert on the age of the oldest uncharged invoice and the count of unknown attempts, not on queue length alone.

### What breaks, and what happens next?

| Failure | What the customer sees | How you recover |
|---|---|---|
| Worker dies mid-job | Nothing | Redelivery, the unique key makes it safe |
| Scheduler dies | A later charge | Another takes the lease with a higher epoch |
| Database primary dies | Changes pause briefly | Promote a synchronous replica, reconcile with the gateway |
| Gateway webhook lost | "Processing" for longer | Polling and daily reconciliation |
| Tax service down | A later invoice | Keep it in draft, do not charge without tax |
| Outbox relay stops | Late emails and webhooks | Resume from unpublished rows |
| Bug bills wrong amounts | Wrong charges | Stop the run with a switch, issue credit notes, keep the evidence |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Rows before external calls | Safe restarts and a clear history | More writes and states |
| Event history beside current state | Explains any disputed charge | Storage and schema care |
| All renewals at midnight | Simple to reason about | A large spike |
| Spread renewal times | Smooth load | Less predictable charge time |
| Keep access during dunning | Fewer lost customers | Some free usage |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "A cron job charges everyone" | Invoices and attempts are rows first, under unique keys |
| "If the charge times out, retry" | Mark it unknown and reconcile before any new attempt |
| "Kafka gives us exactly once" | Delivery repeats. The database constraint makes the effect single |
| "Update the invoice when the plan changes" | Invoices are immutable. Add an adjustment or credit note |
| "Retry every declined card" | Retry soft declines. A stolen or closed card needs a new payment method |

**How deep to go:** with one to two years of experience, the state model, idempotency and dunning are enough. Senior candidates are expected to raise unknown outcomes, reconciliation and calendar edge cases unprompted.

## 60-second recall

- **Flow:** schedule, invoice, attempt, charge, settle, notify.
- **Keys:** renewal is subscription plus period start plus kind.
- **Unknown:** blocks new attempts until the gateway answers.
- **Money:** integers in minor units, immutable invoices, credit notes.
- **Spike:** 20 a second on average, thousands on billing day.
- **Line to remember:** commit the intent before the side effect.

:::depth Senior | Dunning without annoying anyone | Declines are not all the same.
Retry soft declines, such as insufficient funds, on days 0, 3, 7 and 14. Each retry is a **new** attempt with a new gateway key, and only starts once the previous one is definitely failed. Store each planned retry as a row with a due time, so the same scheduler finds it and a restart loses nothing.

Hard declines, such as a closed or stolen card, should not be retried. Ask for a new payment method. Card networks penalise repeated retries. Some declines need the customer to approve the payment, so send them a link instead.

When the schedule ends, the merchant's policy decides: cancel, pause or mark unpaid. Keep that as configuration.

Send the customer a message that says what failed, when the next try is and how to fix it. Stop the messages the moment a payment succeeds, or people who have paid get told they have not.

A customer who updates their card mid-cycle should be charged at once without racing the scheduled retry. The one-open-attempt index settles that race. Check the invoice is still open before every attempt, since it may have been paid or voided meanwhile.
:::

:::depth Senior | Gateway webhooks arrive twice and out of order | Treat them as hints and verify.
Check the signature and timestamp, then do the whole job in one transaction:

```
INSERT gateway_events (provider_event_id) ON CONFLICT DO NOTHING
  -- 0 rows: seen before, reply 200
UPDATE invoices SET status = 'paid' WHERE id = :invoice AND status = 'open'
UPDATE payment_attempts SET status = 'succeeded',
       effective = :invoice_row_changed
 WHERE id = :attempt AND status <> 'succeeded'   -- 'failed' too
  -- changed, but not effective: money moved twice, queue a refund
INSERT outbox
```

Reply 200 only after commit, or a crash loses the event.

Never let a late event move state backwards: `succeeded` does not return to `pending`. But never ignore a success either. If an attempt you marked failed turns out to have captured money, record it, and refund it if the invoice was paid another way. When an event is surprising, fetch the object from the gateway and trust that.

Run a daily reconciliation comparing the gateway's charge list with your attempts. It catches webhooks that never arrived and charges with no matching row. Report every difference to a person until you trust the automatic repair, because a wrong repair moves real money.
:::

:::depth Senior | Merchant webhooks safely | You are calling URLs that strangers typed in.
Sign each delivery with HMAC over the timestamp and body so the receiver can reject forgeries and replays. Retry with growing delays for about a day, then park it in a dead letter queue the merchant can replay.

Delivery is at least once and may arrive out of order, so include an event id and the object's version. A merchant who grants access on "subscription updated" should ignore a version older than the one they hold. Offering strict ordering means holding back every later event while one fails, so offer it only if someone needs it.

Store each delivery's status and last response, so a merchant can see why nothing arrived.

Block private and link-local addresses, including after DNS resolution and redirects, or your delivery workers become a way into your network. Give each merchant its own concurrency limit so one dead endpoint does not delay everyone.
:::

:::depth Senior | Trials, pause and cancel | Each is a policy, so write the policy down.
A trial is a subscription with no charge until `trial_end`. The first invoice is created then, by the same scheduler. Ask whether a card is collected up front, because without one the conversion is a new payment flow, not a background charge.

Cancel at period end sets a flag, and clearing it before the boundary undoes the cancellation. The subscription is still picked up at the period boundary, and the worker ends it instead of billing it. Filtering such rows out of the due query would leave them active forever. Cancel immediately needs a decision: credit the unused time or not.

Pause needs the same care. Does the billing date move when the customer resumes, or stay on the anchor? Do they keep access? Does an open invoice still collect?

Every change here goes through the same versioned update and appends an event, so support can show who did what and when. That history is what settles a "you charged me after I cancelled" complaint.
:::

:::depth Staff | Usage-based billing | Late events meet an immutable invoice.
Collect usage events with a unique event id, aggregate per subscription and period, and freeze the total when the invoice is finalized. The unique id matters because clients retry, and a duplicate event is an overcharge.

Events arrive late. Choose a grace window before finalizing, say a few hours after the period ends, then put anything later on the next invoice as an adjustment. Do not reopen a finalized one.

Keep raw events long enough to defend a dispute, and reconcile the aggregate against them. Usage pipelines are high volume and can lag, so billing must be able to say "not complete yet" and hold the invoice as a draft. Check how far ingestion has got, not only the clock: finalizing on time with a stalled pipeline undercharges everyone silently, and nobody who is undercharged will tell you.
:::
