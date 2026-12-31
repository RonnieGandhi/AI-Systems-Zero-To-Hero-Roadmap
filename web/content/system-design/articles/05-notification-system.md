A notification system is a thin API in front of services you do not control. Apple, Google, email and SMS providers are slow, fail on their own schedule and cannot take a message back, so the design is about containing them.

> **The answer in 30 seconds.** Accept a request, save it durably, and reply 202. Publish it to queues split by channel and priority, each with its own workers. Make retries safe with idempotency keys, respect user preferences at send time, and admit that a duplicate send is possible.

A login code stuck behind a marketing campaign is the bug this design exists to prevent.

## Functional requirements

1. Send push, email and SMS from templates, now or at a scheduled time.
2. Honour opt-outs, quiet hours and frequency caps.
3. Report the status of each notification per channel.

**Out of scope:** chat, and any guarantee that a handset received anything. Only the provider and the device know that.

**Ask before designing:** which messages are urgent, what is worse for the business, a missed message or a repeated one, and are there bulk campaigns?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Urgent latency | Handed to the provider within 5 seconds at p99 | Urgent work never waits behind bulk |
| Availability | Accepts requests 99.99% of the time | Accepting does not wait on any provider |
| Durability | No accepted request is lost | A durable write before the reply |
| Safe retries | A repeated call creates one request | An idempotency key with a unique constraint |
| Scale | 1 billion a day, 60,000 per second at peak | Partitioned queues and database |

## Capacity estimates

Take 1 billion notifications a day: 60% push, 30% email, 10% SMS. That averages 11,600 per second with a peak of about 60,000.

| Estimate | Working | So what |
|---|---|---|
| Open SMS calls | 6,000 per second × 1 s reply | 6,000 in flight at once |
| Open push calls | 36,000 per second × 50 ms | Only 1,800 in flight, so pools must be separate |
| Campaign drain | 50 million ÷ 60,000 per second = 14 minutes | Anything queued behind it waits that long |
| Database writes | Accept, claim and result = about 180,000 per second at peak | Shard the request and delivery tables |
| Logs | 1 billion × 500 bytes = 500 GB a day, 45 TB in 90 days | A write-heavy store such as Cassandra |

In real life, provider rate limits are often lower than your own capacity. Say so, and size workers to those limits.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Request | User, category, template, data, send time, expiry | Unique `(producer, idempotency_key)`. The truth |
| Delivery | One per recipient, channel and device, with status | Notification, recipient, channel, device |
| Preference | Opt-ins, quiet hours, time zone | `(user_id, category)` |
| Suppression | An address that must not be contacted | `(channel, address)` |
| Device token | A push address for one device | `user_id` |
| Template | Versioned text per locale | Template id, version, locale |
| Status log | Delivery events for 90 days | `(user_id, created_at)` |

```
requests     UNIQUE (producer, idempotency_key), payload_hash, send_at, expires_at
outbox       (request_id, channel, priority, published_at)     same database, same commit
deliveries   PRIMARY KEY (notification_id, user_id, channel, device_id)
             status, lease_until, attempts, provider, provider_message_id
suppressions PRIMARY KEY (channel, address)
tokens       UNIQUE (token), user_id, platform, last_seen
```

The delivery key is the unit of deduplication. One notification to a user with a phone and a tablet is two rows, and each can succeed or fail alone.

## API design

```
POST /v1/notifications     Idempotency-Key
     {user_id, category, template_id,
      data, priority, send_at?, expires_at?}   202 {id}
GET  /v1/notifications/{id}
PUT  /v1/users/{id}/preferences
```

The caller names a category, not a phone number. The system chooses channels from preferences and device records. The same key with a different payload returns `409`, because it is a bug in the caller, not a retry. Every message should carry `expires_at`: a login code is useless after ten minutes.

## High-level design

### How do you split the queues?

| | One queue | One per channel | Per channel and priority |
|---|---|---|---|
| Slow SMS provider | Delays everything | Delays SMS only | Delays SMS only |
| 50 million email campaign | Delays everything | Delays password reset emails | Delays campaign mail only |
| Operational cost | Lowest | Moderate | More topics and worker pools |

**My advice:** split by channel and priority. You need only two or three priority levels per channel, say urgent and bulk. A priority field inside one queue does not help, because a log such as Kafka is read in order.

### Draw this

```board
group green Accept path: api db
group purple Delivery path: kafka workers providers

prod [0,0] white: Producers | orders, auth, marketing
api [1,0] blue: Notify API | checks preferences | 202 after the commit
db [2,0] green: Request database | request + outbox | unique idempotency key
sched [3,1] white: Scheduler | holds send_at | and quiet hours
kafka [2,1] purple: Kafka topics | one per channel | and priority
workers [1,1] blue: Worker pools | one per channel | rechecks preferences
providers [0,1] white: Providers | APNs, FCM, SES, Twilio
tracker [0,2] blue: Delivery tracker | status only moves forward
log [1,2] yellow: Status log | 90 days

prod -> api: send
api -> db
db ..> kafka: relay
db ..> sched: later
sched ..> kafka: due
kafka ..> workers
workers -> providers
providers ..> tracker: webhooks
workers ..> log: sent
tracker -> log
```

Start with an API that calls providers directly, then show it breaking: a slow provider ties up every request thread. Add the queue, then the split, then the status path.

### One order update, end to end

1. The order service calls the API with an idempotency key such as `order-881-shipped`.
2. The API validates the template and reads preferences to pick the channels.
3. In one transaction it writes the request and one outbox row per channel, then returns 202.
4. A relay publishes each outbox row to its channel and priority topic.
5. A push worker creates a delivery row for each of the user's devices and claims it.
6. It rechecks opt-out and expiry, renders the template for the locale and calls APNs.
7. It records the provider's message ID and writes a status event.
8. A provider callback or the app later moves the status to delivered or read.

## Deep dives

### What does 202 actually promise?

It promises that the message will not be forgotten. So something durable must exist before you answer.

**The obvious approach** is "set a dedup key in Redis, publish to Kafka, return 202". If the publish fails after the key is set, the caller's retry is treated as a duplicate and the message is gone. Reverse the two steps and a crash between them publishes twice.

**Instead**, write the request and an **outbox** row in one database transaction:

```
BEGIN
  INSERT INTO requests (...) ON CONFLICT (producer, idempotency_key) DO NOTHING
  -- nothing inserted? read the first request, compare payload_hash, return its id
  INSERT INTO outbox (request_id, channel, priority) VALUES (...)
COMMIT
return 202
```

A relay reads unpublished outbox rows, publishes them and marks them. It repeats until it succeeds, so a crash at any point leaves the work findable, at the cost of an occasional second publish that the workers must absorb.

**What fails next** is the database. At 60,000 accepts a second, one server will not do it, so shard by producer and idempotency key. The unique constraint stays correct because a retry lands on the same shard. Watch the age of the oldest unpublished row: it is your best early warning.

> This is the outbox pattern from [Microservices Patterns](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox).

### How do workers keep up with a slow provider?

**The obvious approach** is one consumer per partition that sends a message, waits, then takes the next. With a 1 second SMS reply that is one message a second per partition, so 6,000 a second would need 6,000 partitions.

**Instead**, each worker keeps many calls in flight from each partition, hundreds at a time, and commits only up to the oldest message that has not finished. A crash replays some finished ones, which the delivery rows catch.

Bound the in-flight count and stop reading when it is full. The backlog then waits in Kafka, where it is safe and visible, not in worker memory. This is [backpressure](/system-design/core-concepts/37-backpressure-and-load-shedding).

**Then respect the provider's limit.** If your SMS account allows 1,000 a second, more workers only produce more errors. Share one token bucket across the pool, as in the [rate limiter](/system-design/problems/02-api-rate-limiter), and reserve part of it for urgent traffic so a campaign cannot spend the whole allowance.

**What fails next** is a backlog that outlives its usefulness. Alert on the age of the oldest message per topic, not only on its length, and drop expired messages instead of sending them late.

### Can you promise exactly-once delivery?

No. A worker calls the SMS provider, and the call times out. The provider may or may not have sent it. A timeout means unknown.

What you can do is stop your own system from repeating itself. Each delivery moves through explicit states:

```board
title: One delivery
pend [0,0] white: pending | waiting for a worker
send [1,0] blue: sending | claimed with a lease
sent [2,0] green: sent | provider accepted
deliv [3,0] green: delivered | only if reported
unk [1,1] yellow: unknown | the call timed out
fail [2,1] red: failed | permanent error

pend -> send: claim
send -> sent
sent ..> deliv
send -> unk: timeout
send !> fail
```

```sql
UPDATE deliveries SET status = 'sending', lease_until = now() + interval '30 seconds'
 WHERE notification_id = :n AND user_id = :u AND channel = :c AND device_id = :d
   AND status = 'pending';
```

One row changed means you own the send. Zero means someone else has it, it is done, or its outcome is unknown. A temporary error sets the row back to `pending` for the retry. An expired `sending` row is itself an unknown outcome, so a sweeper moves it to `unknown`. The category's rule then decides whether to set it back to `pending` and publish it again.

- Pass the delivery key to the provider if it supports idempotency. Many do not.
- For push, set a collapse ID so a repeat replaces the notification on screen.
- Choose per category when the outcome is unknown: resend a login code at once, but for a payment notice wait for a provider callback before trying again.

> See [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### How do you avoid pinging people at the wrong time?

Check in this order: hard suppression (unsubscribed, bounced number), category preference, quiet hours in the user's time zone, then the frequency cap.

**The obvious approach** checks once, at the API. A message held until morning then ignores whatever the user changed overnight.

A message held for quiet hours gets a `deliver_at` time and waits in a scheduler table. Schedulers claim due rows with `FOR UPDATE SKIP LOCKED`, so two never take the same one. **Check preferences again when it wakes**, and drop it if it has expired. A "driver is arriving" alert is useless at 8 a.m.

**What breaks** is 8 a.m. itself: everyone in one time zone becomes due in the same second. Spread releases over several minutes with a random offset.

Make the frequency cap an atomic increment with an expiry, then compare. Read-then-send lets two workers both slip under the limit.

Security alerts bypass quiet hours and caps. They do not bypass a channel the user never consented to.

For 50 likes on one post, do not send 50 pushes. The first like opens a digest row for that user and post with a flush time. Later likes add to it. When it closes, send one summary.

### What happens when a provider fails?

**The obvious approach** retries at once, in place. That blocks the messages behind it and hits a struggling provider harder.

| Failure | Response |
|---|---|
| 429 or 5xx | Retry with growing delay and jitter, through delayed retry topics |
| Timeout | Treat as unknown and follow the category's rule |
| Many failures in a row | Open a circuit breaker and stop calling for a while |
| Dead device token | Delete it and never retry |
| Hard email bounce | Add to the suppression list |
| Message that always fails to process | Move to a dead-letter queue and alert |

Kafka has no built-in delay, so keep a topic per delay, such as 30 seconds and 5 minutes, and let its consumer pause until each message is due. Cap the attempts and respect `expires_at`.

Email and SMS can fail over to a second provider. Push cannot: an iPhone is reached only through APNs. During an outage, hold pushes until they expire, and use SMS for critical alerts only if the user agreed to it.

> Read [Circuit Breakers](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads) and [Durable work](/system-design/playbooks/durable-work-and-scheduling).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Worker crashes mid-send | Possibly one duplicate | The lease expires and the unknown rule applies |
| Relay stops | Messages arrive late | Restart it, the outbox rows are still there |
| Kafka unavailable | Delays, no loss | The API keeps committing and the relay catches up |
| Database shard down | Some producers get errors | Fail over, producers retry with the same key |
| One provider down | One channel is late | Break the circuit, fail over email or SMS |
| Webhooks stop | Statuses stick at sent | Poll the provider where possible, never resend for this |
| Producer bug floods you | Users get a burst | Per-producer quota and a kill switch by category |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Queues per channel and priority | Urgent mail never waits behind a campaign | More topics and pools to run |
| Commit, then reply 202 | Nothing accepted is lost | A database write on the request path, plus a relay |
| At-least-once sending | Messages are not silently dropped | A rare duplicate after a timeout |
| Claim before each send | Your own replays do not resend | Two extra writes per delivery |
| Preferences rechecked at send time | Late opt-outs are honoured | An extra read per send |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Kafka gives us exactly-once" | It cannot cover the provider call, so describe the duplicate window |
| "Return 202 after validation" | Return it after a durable write |
| "Use a priority field" | Urgent work needs its own queue and workers |
| "Retry until it succeeds" | Separate temporary from permanent errors and stop |
| "Check preferences at the API" | Check again at send time for delayed messages |
| "Add more workers" | The provider's rate limit is usually the ceiling |

**How deep to go:** with one to two years of experience, a queued design with per-channel isolation, retries and preferences is strong. Senior candidates should raise the lost-message and duplicate-send windows themselves.

## 60-second recall

- **Accept:** save request and outbox together, then 202.
- **Isolate:** queues and workers per channel and priority.
- **Throughput:** many calls in flight, capped by provider limits.
- **Dedup:** unique key at ingress, claimed delivery row at the worker.
- **Honesty:** duplicates are possible after a timeout or crash.
- **Respect:** suppression, preference, quiet hours, cap, rechecked at send time.
- **Failures:** delayed retries, breaker, dead-letter queue, remove dead tokens.

:::depth Senior | Status that does not lie | Each provider tells you something different.
"Sent" means the provider accepted the request. "Delivered" exists only when the provider reports it, which SMS carriers and email services do in varying ways. APNs does not send you a delivery receipt for each push, so your app must report it if you need it. "Read" also comes from your app, or from email open tracking, which is unreliable because mail clients preload or block images.

Webhooks arrive late, twice and out of order. Verify the signature, store the event and answer quickly. Then move status only forward:

`pending < sent < delivered < read`, with `failed` and `bounced` as end states.

Write it as a conditional update, so a late "sent" cannot overwrite "delivered".

One race surprises people: the callback can arrive before the worker has saved the provider's message ID. Send your delivery key to the provider as custom metadata where it allows, so the callback carries it. Otherwise keep unmatched events for a while and join them when the ID appears.

Report funnels from an analytics store fed by these events, never by scanning the delivery table.
:::

:::depth Senior | Device tokens rot | A stale token wastes capacity, and deleting a live one silences a user.
A token identifies one app install on one device. It changes on reinstall, restore and sometimes without warning, so the app should register it on every start. Store it with `last_seen`, and make the token unique: when a phone changes hands, the row must move to the new user, or the old owner's messages show up on it.

APNs answers 410 for a token that is no longer valid and includes the time it learned that. FCM returns `UNREGISTERED`. Delete the token, but only if the app has not registered it again since that time.

One user with five old devices means five calls per push. Expire tokens not seen for some months.

Never retry a dead token, and never let its failure mark the whole notification failed while another device succeeded. If no device remains, fall back to email or SMS only where the user's preferences allow it.
:::

:::depth Senior | Ordering between messages | A partition key orders the queue, not the phone.
Partitioning by user keeps one user's messages in order inside one topic. It says nothing across topics, concurrent sends within a partition reorder them, and retries reorder them again. Providers and networks reorder too.

If order matters, such as "order shipped" before "order delivered", put a sequence or event time in the data and let the app show the newest. Better still, give related updates the same collapse ID so only the latest one stays visible.

You can also check before sending: if the order has already moved past "shipped", drop the "shipped" message. That needs a version from the producer, such as `order-881` at version 4, stored with the last version sent. A conditional update on that row rejects anything older.

Promise best effort. Making notification order strict would mean one message in flight per user and a stalled user whenever one send stalls, which buys very little.
:::

:::depth Senior | When Redis dies | The accelerator goes, the constraints stay.
Redis holds frequency counters, provider token buckets and a fast duplicate check. The unique constraint and delivery records live in the database, so correctness survives.

Decide the policy in advance. Pause marketing campaigns, because blowing through frequency caps earns unsubscribes and spam complaints. Let login codes and security alerts through using the database checks, with a simple per-server limit to stop a runaway producer.

Provider limits need a fallback too. Give each worker a fixed share, the account limit divided by the number of workers, so the pool stays under quota without coordination. With 50 workers and 1,000 SMS a second, that is 20 each.

When Redis returns, counters restart at zero and some users get a few more messages than their cap that day. Say that plainly. If a cap is a legal requirement rather than a courtesy, keep the counter in the database and pay for the write.
:::

:::depth Staff | Sending to 50 million people | A broadcast is a batch job, not 50 million API calls.
Store one campaign with an audience definition. A job expands it into pages of recipients, saves a cursor after each page and publishes to the bulk queue at a controlled rate. A restart resumes from the cursor, and per-recipient keys absorb the repeated page.

At 5,000 a second, 50 million takes under three hours. Choose that number from your provider quota and your database headroom, not from your Kafka throughput.

Ramp the rate to protect your email reputation. A new sending address that suddenly mails millions is treated as spam, so warm it up over days and watch bounce and complaint rates.

Give the campaign a pause and cancel switch that workers check before each send, because the worst incident here is a wrong message still going out while nobody can stop it. Messages already handed to a provider cannot be recalled, so send a small slice first, check it, then release the rest.
:::
