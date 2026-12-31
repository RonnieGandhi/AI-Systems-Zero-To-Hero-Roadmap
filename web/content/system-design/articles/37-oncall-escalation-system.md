The data is tiny and the stakes are high. A missed page means an outage nobody is working on, and a thousand pages in a minute means a responder who mutes their phone. You have to avoid both while parts of your own infrastructure are failing.

> **The answer in 30 seconds.** Save each alert to PostgreSQL before acknowledging it. Deduplicate and group alerts into incidents. Store on every incident the time of its next action, and let workers claim due incidents and page the on-call person by push, SMS and voice until someone acknowledges. Watch the whole path from outside.

## Functional requirements

1. Accept alerts from monitoring tools and group related ones into one incident.
2. Find who is on call from rotating schedules with overrides.
3. Page that person, and escalate to the next level if nobody acknowledges.
4. Acknowledge, snooze, resolve and silence, with a history of everything that happened.

**Out of scope:** collecting metrics, deciding when a metric is unhealthy, and incident chat or postmortems.

**Ask before designing:** how large is the worst alert storm, how fast must an urgent page go out, and which is worse here, a duplicate page or a missed one?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Paging latency | First attempt for urgent alerts within 30 seconds at p99 | Urgent alerts skip grouping delays |
| No lost alerts | An accepted alert survives any single machine or zone failure | Replicated commit before the 202 |
| Persistence | Escalation continues until acknowledged or resolved | Timers stored durably, not in memory |
| Availability | 99.999%, about 5 minutes a year | Several regions and several providers |
| Burst | 100,000 alerts in a minute without delaying urgent ones | Queues, separate lanes and grouping |

## Capacity estimates

| Estimate | Working | So what |
|---|---|---|
| Normal load | 10,000 alerts a day = about 0.12 per second | One database is plenty |
| Alert storm | 100,000 a minute = about 1,700 per second | 14,000 times normal, so buffer and collapse it |
| Pages if ungrouped | 100,000 alerts across 50 responders = 2,000 each in a minute | Grouping is a core feature, not polish |
| Open timers | Thousands of unacknowledged incidents at once | An indexed column can hold them all |

Say this aloud: **this is a correctness and burst problem, not a storage problem.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Source event | The raw payload as received | Unique `(source_id, source_event_id)` |
| Alert | Fingerprint, severity, repeat count, incident | One open row per `(team_id, fingerprint)` |
| Incident | Status, level, `next_action_at`, version. **The truth** | Id, index on `next_action_at` |
| Policy | Levels and timeouts, versioned | `(team_id, version)` |
| Shift | Who, from when to when, in UTC, plus overrides | `(schedule_id, time range)` |
| Attempt | One page to one person on one channel, and its outcome | Unique `(incident_id, cycle, level, user_id, channel, vendor)` |

A **fingerprint** identifies "the same problem", such as service plus alert name.

```
source_events (source_id, source_event_id, payload)   UNIQUE (source_id, source_event_id)
alerts     (id, team_id, fingerprint, severity, status, count, last_seen_at, incident_id)
  UNIQUE (team_id, fingerprint)          WHERE status <> 'RESOLVED'
incidents  (id, team_id, correlation_key, status, level, cycle,
            policy_version, next_action_at, claim_token, version)
  UNIQUE (team_id, correlation_key)      WHERE status <> 'RESOLVED'
  INDEX  (next_action_at)                WHERE next_action_at IS NOT NULL
attempts   (id, incident_id, cycle, level, user_id, channel, vendor,
            status, provider_message_id)
  UNIQUE (incident_id, cycle, level, user_id, channel, vendor)
timeline   (incident_id, seq, actor, what, at)      -- append only
outbox     (id, payload, published_at)
```

Those unique indexes are the deduplication. Everything in a cache is a shortcut in front of them.

## API design

```
POST /v1/alerts                     signed { sourceEventId, fingerprint, severity } -> 202
POST /v1/incidents/{id}/ack         If-Match: {version}   -> 200, or 409 if changed
POST /v1/incidents/{id}/resolve     If-Match: {version}
POST /v1/incidents/{id}/snooze      { until }, moves next_action_at
GET  /v1/incidents/{id}             status and full history
GET  /v1/schedules/{id}/oncall?at=
POST /v1/silences                   { matcher, until, reason }
```

A monitoring tool retries until it gets a 202, and the source event ID makes that safe. Verify a signature and timestamp, or anyone can page your company.

## High-level design

### Where do the escalation timers live?

"Page the secondary in 5 minutes if nobody answers" is the heart of the system.

| | Timer in worker memory | Delayed message in a queue | Due time in the database |
|---|---|---|---|
| Survives a restart | No | Yes | Yes |
| Cancel on acknowledge | Easy | Awkward | Change the row |
| See what is pending | No | Barely | A query |

**My advice:** put `next_action_at` on the incident row and have workers poll it every second with `FOR UPDATE SKIP LOCKED`. A Redis sorted set as a faster index is a reasonable addition later, rebuilt from the database if lost. At thousands of timers you do not need it.

> See [durable work and scheduling](/system-design/playbooks/durable-work-and-scheduling) and the [job scheduler](/system-design/problems/28-distributed-job-scheduler).

### Draw this

```board
group green Accept: monitor ingest db kafka
group blue Escalate: sched engine notify providers

responder [1,0] white: Responder | paged by push, SMS, call
ack [2,0] blue: Ack API | compare and set on version
monitor [0,1] white: Monitoring tools | signed webhooks
ingest [1,1] blue: Ingest API | verify, store, then 202
db [2,1] green: PostgreSQL | incidents + outbox | next_action_at
kafka [3,1] purple: Kafka | urgent and normal lanes
sched [1,2] blue: Schedule service | who is on call now
engine [2,2] blue: Escalation workers | claim due incidents | advance the level
group [3,2] blue: Grouping | urgent passes straight through
watch [0,3] red: External watchdog | sends test alerts | expects the page
providers [1,3] white: Push, SMS, voice | two or more vendors
notify [2,3] blue: Notification router | one row per attempt

responder -> ack
ack -> db
monitor -> ingest
ingest -> db
db ..> kafka
kafka -> group
group -> engine
engine -> db
engine -> sched
engine -> notify
notify -> providers
providers !> watch
```

Build it in this order:

1. **One table and one loop:** save the alert, page one person, repeat until acknowledged.
2. **More people:** schedules and escalation levels.
3. **Storms:** queue, deduplicate and group.
4. **Your own failures:** several providers and an outside watchdog.

### One alert, end to end

1. The monitoring tool posts "checkout error rate high", signed, with its event ID.
2. Ingest verifies it, writes the source event, the alert and an outbox row in one transaction, then returns 202.
3. The relay publishes it to the urgent lane, because it is a P1.
4. An incident is created with `next_action_at = now()`, or the alert joins an open one.
5. A worker claims the incident, asks who is primary, records the attempts and sends push and SMS.
6. It sets `next_action_at` five minutes ahead.
7. The primary taps acknowledge. The row becomes `ACKNOWLEDGED` and `next_action_at` is cleared.
8. If they had not, the next claim would page level 2 and set the next timer.

## Deep dives

### How do you survive an alert storm without delaying the real page?

**The obvious approach** turns every alert into a page. A dead database makes hundreds of services complain, and one person's phone rings hundreds of times while they are trying to fix it.

**Instead**, collapse in two steps. **Deduplicate** identical alerts with the open-alert index:

```
INSERT INTO alerts (id, team_id, fingerprint, ...) VALUES (...)
ON CONFLICT (team_id, fingerprint) WHERE status <> 'RESOLVED'
DO UPDATE SET count = alerts.count + 1, last_seen_at = now();
```

A single fingerprint firing 1,700 times a second makes 1,700 transactions queue on one row lock. Have each ingest server gather a fingerprint's repeats for 50 ms and commit them as one `count + n`, together with their source events, before answering any of them.

**Group** different alerts that share a correlation key, such as cluster or upstream service. A non-urgent incident is created with `next_action_at` 30 to 60 seconds ahead, and alerts arriving meanwhile join it. The window is just a delayed timer, so it survives restarts. Related alerts can keep joining for about 5 minutes.

Urgent alerts must not wait, or you miss the 30 second target. Page immediately and attach related alerts afterwards.

**The trap:** a cache key that suppresses a page by itself. It can outlive a resolved incident and swallow the next real failure. A resolved and re-firing alert is a **new** incident. Use the source's timestamps, so a delayed "resolved" cannot close a newer firing, and hold a flapping alert's incident open for a few minutes. Silenced alerts are still stored and counted, so the history shows what happened during the window.

### How do you make sure an escalation actually fires?

**The obvious approach** sleeps for 5 minutes in the process that sent the page. The next deploy kills it, and nobody is ever escalated.

**Instead**, any worker can claim any due row:

```
UPDATE incidents SET claim_token = :me,
       next_action_at = now() + interval '30 seconds'      -- the lease
 WHERE id IN (SELECT id FROM incidents
               WHERE next_action_at <= now()
               ORDER BY next_action_at
               FOR UPDATE SKIP LOCKED LIMIT 20)
RETURNING id, level, cycle, policy_version;
```

It commits, records the attempts, calls the providers, then moves the level and sets the real next time, only `WHERE claim_token = :me` and the incident is still open. No transaction stays open during a network call. Use the database clock, so a skewed worker cannot fire early.

```diagram
TRIGGERED -> L1 paged -(5m)-> L2 paged -(10m)-> manager -(15m)-> director

ack at any level    -> ACKNOWLEDGED, escalation stops
resolve at any time -> RESOLVED
```

If the worker dies, the lease expires and another takes over. The unique attempt key shows what was already tried. After the last level, start a new cycle, say every 15 minutes, and notify someone broader. Silence is never the end state.

Copy the policy version onto the incident, so editing a policy does not change an escalation already running.

**What breaks:** a storm leaves a backlog of due rows and one worker falls behind. Claim in priority order, urgent first, and add workers. `SKIP LOCKED` lets them share without coordinating. Watch the age of the oldest due row. It is the single best measure of whether pages are going out on time, and it should be near zero.

### What if the SMS provider times out?

**The obvious approach** treats a timeout as a failure and retries, or worse, treats the request as sent. A timeout means **unknown**.

**Instead**, insert the attempt as `PENDING` before calling, then mark it `ACCEPTED`, `FAILED` or `UNKNOWN`. Put your attempt ID in the provider's status callback URL. Then a delivery report can be matched even if you never received the provider's message ID.

For urgent pages, do not wait long for the answer. If there is no delivery report after a short window, try another channel or vendor. A rare duplicate page is annoying, a missing one is a disaster, so choose at-least-once and say so.

"Accepted by the provider" is not "seen by a human". Only the acknowledgement stops escalation. A voice call asks the person to press a key, because a voicemail answering the call is not an acknowledgement.

**What fails next** is a slow vendor tying up every sending thread. Give each channel and vendor its own pool and a [circuit breaker](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads), so hanging SMS calls cannot starve push. When the breaker opens, new attempts go to the second vendor, while attempts already in flight stay `UNKNOWN` and may arrive twice. Include the vendor in the attempt key, so the failover send is a new row rather than a conflict.

### What if the ack and the escalation happen together?

The worker reads "not acknowledged", the responder taps acknowledge, and the worker pages the manager anyway.

The acknowledge is a compare-and-set:

```
UPDATE incidents
   SET status = 'ACKNOWLEDGED', next_action_at = NULL,
       claim_token = NULL, version = version + 1
 WHERE id = :id AND version = :version AND status = 'TRIGGERED';
```

One point matters here. Bump `version` only on status changes, not on claims or level advances. Otherwise a responder acknowledging just as level 2 is paged gets a 409 for the very thing that should stop the noise.

The worker re-reads the status immediately before each provider call, and its final update fails because its claim is gone. An ack can still land during the call itself. No database can recall a ringing phone, so accept that one late page and say it. More in [safe commands](/system-design/playbooks/safe-commands-and-exclusive-state).

### Who is on call right now?

**The obvious approach** evaluates the rotation rules at page time: cycle length, handoff hour, time zone, daylight saving, overrides. A bug there surfaces at 3 a.m. during an outage.

**Instead**, expand the rules into concrete shifts in UTC for the next few weeks. The lookup becomes one indexed range query, with overrides ranked above the base rotation. A database exclusion constraint can reject two overlapping overrides, so the answer is never ambiguous. Daylight saving is handled once, at expansion time, and you can show people the result in advance.

A change to a rotation regenerates the future shifts under a new schedule version, and caches are keyed by that version. Read the shift at each escalation step, not once when the incident opens, so a handover in the middle of an outage reaches the person now on duty.

Gaps happen. Check the coming week every day and warn the team. If there is still nobody at page time, go to the secondary, then the manager, and never drop the alert. See [time-ordered state and fencing](/system-design/playbooks/control-plane-and-fencing) for how ownership changes stay safe.

### What breaks, and what happens next?

| Failure | What the responder sees | How you recover |
|---|---|---|
| Worker dies mid-page | Possibly a repeat | The lease expires and another finishes |
| Kafka down | Nothing, if handled | A sweeper opens incidents for urgent alerts with no attempt and pages, straight from the database |
| Database primary dies | Ingest pauses briefly | Promote the synchronous standby. Senders retry until 202 |
| One vendor down | Slightly later page | Breaker opens, second vendor takes over |
| Push silenced on the phone | No page seen | No ack, so SMS, voice, then the next person |
| The whole pager is down | Silence | The external watchdog raises it by another route |

**What pages you when the pager is down?** Not itself. An outside probe injects a test alert every few minutes and expects it on a test phone within 3 minutes. If it does not arrive, the probe alerts humans through a completely separate service. Do the same in reverse for monitoring tools: a source that normally sends heartbeats and stops has probably died.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Timers in PostgreSQL | One durable, queryable truth | Polling, and about a second of jitter |
| Grouping window | Far fewer pages | Delay for non-urgent alerts |
| At-least-once paging | Pages are not silently lost | Occasional duplicates |
| Short escalation timeouts | Faster response | More people woken |
| Several vendors | Survives a vendor or carrier outage | Cost and more integration work |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Set a timer in the worker" | The due time is stored, so any worker can fire it |
| "Put alerts on a queue and return OK" | Say what is durable at the moment you reply |
| "The provider guarantees delivery" | Track attempts, treat timeouts as unknown, fail over |
| "Deduplicate with a Redis TTL" | The open-alert unique index decides |
| "Add replicas for five nines" | Several regions, and a watchdog outside all of them |

**How deep to go:** with one to two years of experience, durable alerts, stored timers and a clean escalation loop are enough. Senior candidates raise storms, provider uncertainty and self-monitoring unprompted.

## 60-second recall

- **Accept:** verify, commit, then 202.
- **Collapse:** fingerprint dedup, group, urgent bypasses.
- **Timers:** `next_action_at`, claimed with a lease.
- **Page:** record the attempt, unknown is not failed.
- **Stop:** compare-and-set acknowledge.
- **Trust:** an external watchdog tests the whole path.

:::depth Senior | Why an outbox, not two writes | The alert must not be saved and then forgotten.
If the ingest API writes PostgreSQL and then publishes to Kafka, a crash in between leaves an alert that nobody will process. The sender already has its 202, so it will never retry. Write the alert and an outbox row in one transaction, and relay the outbox with change data capture. See the [outbox pattern](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox).

The relay delivers at least once, so consumers must tolerate repeats. Here that is free: the open-alert index and the open-incident index absorb them.

A sweeper is a cheap extra defence. Every few seconds, look for urgent alerts older than 20 seconds with no attempt, open or join their incidents and page them directly from the database. It covers a stuck relay, a Kafka outage and a consumer bug alike. Alert on how often it fires, since a busy sweeper means the main path is broken even though pages are still going out. The sweeper uses the same attempt keys as the normal path, so the two cannot page the same step twice.
:::

:::depth Senior | Protecting the responder | A correct system can still page someone into ignoring it.
Rate limit per person for low priority work: after, say, ten pages an hour, fold the rest into one summary. Never apply that cap to P0 and P1. Forty urgent alerts for one person should still collapse, but into one page listing forty, which is grouping rather than dropping.

Snooze sets `next_action_at` to a later time and clears `claim_token`, so a worker mid-page cannot overwrite it. It needs no other machinery. Give it a maximum, or "snooze until next year" becomes a silent delete.

Measure the noise: pages per person per night, the share acknowledged without action and the time to acknowledge. A rule whose pages are always snoozed is a bug in the rule. Show that to its owner rather than filtering it in secret. Hand over open incidents at shift change too, so a snoozed problem does not wake someone who has never seen it and has no context. Review those numbers with each team every month, not only after a bad night.
:::

:::depth Staff | What five nines really needs | One region cannot deliver it, however many replicas.
Run in at least two regions, with each team owned by one of them so timers do not fire twice. Failover moves ownership, and a [fencing token](/system-design/playbooks/control-plane-and-fencing) stops the old region acting on stale state. Ingest in either region forwards to the owner.

If replication between regions is asynchronous, the last few alerts before a region dies may be missing. Senders that retry until accepted help only for alerts not yet accepted. For the accepted ones, either commit across regions before replying, accepting the latency, or state the small loss window.

A budget of 5 minutes a year leaves no time for a person to decide to fail over, so detection and switching must be automatic and rehearsed. Automatic failover needs a witness in a third location, or two regions cut off from each other will both believe they own the same team. See [multi-region design](/system-design/core-concepts/38-multi-region-and-disaster-recovery). Test it by switching regions on a schedule.
:::

:::depth Staff | Maintenance windows and dependencies | Suppression is powerful, so make it narrow and visible.
A silence has a matcher, an owner, a reason and an end time. No end time is how a team goes unpaged for months. Workers check silences just before sending, so a new one also stops pages already queued. The alert is still stored, and the screen shows what each silence suppressed. When it expires, anything still firing pages then.

Dependency-aware grouping can fold "checkout is slow" into "database is down". It relies on a service graph that is usually out of date, so use it to group and annotate rather than to drop. If the guess is wrong, the second problem is still in the incident for the responder to see. Review silences that keep getting renewed. A silence that has lived for a month is really a broken alert rule, and someone should either fix the rule or delete it. Page a human if a silence would cover a P0, rather than applying it quietly.
:::
