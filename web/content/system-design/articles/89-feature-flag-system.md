A flag check looks like an `if` statement, and it must stay that cheap. Yet someone in a browser must be able to flip it and see 100,000 running servers change within seconds, even while parts of your flag system are broken.

> **The answer in 30 seconds.** Store flags in a database. Push a snapshot of them to every SDK through relay servers, and evaluate in memory with no network call. Roll out by hashing the flag and user id, so users stay in their group. If anything fails, keep the last snapshot, then the default in code.

## Functional requirements

1. Create and change flags per environment, with history.
2. Target specific users, attributes or a percentage.
3. Turn a feature off everywhere quickly (a kill switch).
4. Serve server, browser and mobile apps.
5. Report which variants users actually saw.

**Out of scope:** statistical analysis of experiments, general application configuration and secrets.

**Ask before designing:** how fast must a kill switch take effect, are there browser and mobile clients, and are flags used for experiments or only for releases?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Evaluation latency | Under 1 ms, usually microseconds | Evaluate in process |
| Availability | Flag checks keep working if the service is down | Local snapshot and code defaults |
| Propagation | 99th percentile under 5 s for connected SDKs | Push, not polling |
| Stickiness | The same user gets the same answer | Deterministic hashing |
| Auditability | Every change has an author and a time | History written with the change |

## Capacity estimates

Take 100,000 server SDKs, about 200 flags per project, 12,000 checks a second per SDK and 50 changes a day.

| Estimate | Working | So what |
|---|---|---|
| Checks | 100,000 × 12,000 = 1.2 billion/s | No server could answer these remotely |
| Snapshot | 200 flags × 250 B = 50 KB, about 15 KB compressed | Small enough to send whole |
| One change, pushed | 100,000 × 15 KB = 1.5 GB at worst | 75 GB a day, under 1 MB/s on average |
| Connections | 100,000 open streams | About 10 relays at 10,000 each, 30 across 3 regions |
| Polling for 5 s freshness | 100,000 ÷ 5 = 20,000 requests/s | Mostly wasted, so push instead |

The sentence to say: **reads never leave the process, and writes are tiny, so the work is distribution.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Flag | Key, type, variants, owner | Project, key |
| Flag environment | On or off, rules, rollout, row version | Flag, environment |
| Environment version | A counter that grows with every change | Project, environment |
| Snapshot | All flags of one environment at one version | Project, environment |
| Audit entry | Who changed what, before and after | Flag, time |

```
PostgreSQL (the truth)
  flags              (project, key, type, variants, owner, archived_at)
                     UNIQUE (project, key)
  flag_environments  (flag_id, env_id, enabled, rules JSONB, rollout,
                      prerequisites, row_version)
  environments       (env_id, project, version)
  audit              (flag_id, env_id, actor, before, after, at)
  outbox             (env_id, env_version, published_at)

SDK memory and disk
  {env_version, flags: {key -> definition}}
```

`row_version` protects one flag from two editors. `environments.version` orders everything an SDK receives. Raising it locks that row until commit, so versions are handed out one at a time and in commit order.

## API design

```
PATCH /v1/flags/{key}/environments/{env}   expected_version, changes   -> 409 if stale
GET   /v1/sdk/snapshot?since={env_version}                             -> 304 if current
GET   /v1/sdk/stream                       server-sent events
POST  /v1/client/evaluate                  {user context}              -> variants only
POST  /v1/sdk/events                       variant counts, exposures   -> 202, batched

sdk.boolVariation("new-checkout", user, false)     # last argument is the default
```

Two admins editing one flag do not silently overwrite each other: the second gets a 409 and a diff. SDK keys are read-only and scoped to one environment.

## High-level design

### Where is the flag evaluated?

| | In the SDK | In a flag service |
|---|---|---|
| Latency | Microseconds | 5 to 20 ms per check |
| If the flag system is down | Keeps working | Falls back to defaults |
| Rules | Visible to whoever holds the SDK | Stay on your servers |
| Freshness | Seconds behind | Current |
| Choose it for | Your own backend | Browsers, mobile, sensitive rules |

**My advice:** evaluate in the SDK on servers you control. For browsers and phones, evaluate on your side and send only that user's results, or you publish every unreleased feature name and targeting rule.

### Draw this

```board
group blue Change path: admin api db bus
group green Delivery: cfg sdk relay

admin [0,0] white: Admin UI and CI | edits a flag
api [1,0] blue: Admin API | validates rules | 409 on stale version
db [2,0] green: PostgreSQL | flags and versions | audit, outbox
bus [3,0] purple: Change stream | Kafka | keyed by environment
web [0,1] white: Browser, mobile | gets results only
cfg [1,1] blue: Config API | serves polls from cache | evaluates for browsers
sdk [2,1] white: Server SDK | snapshot in memory | evaluates locally
relay [3,1] blue: Regional relays | each reads every change | stream to SDKs
seen [2,2] purple: Exposure collector | batched variant reports

admin -> api
api -> db
db ..> bus
bus -> relay
relay -> sdk: push
sdk ..> cfg: poll
sdk ..> seen
web -> cfg
db ..> cfg
```

Build it in this order:

1. **A table of flags** and an admin API.
2. **An SDK** that loads them and evaluates locally, polling for updates.
3. **Push:** a change stream and relays, keeping the poll as backup.
4. **Safety:** versions, audit, defaults and a disk copy.
5. **Browsers:** an evaluation endpoint.

### One kill switch, end to end

1. An on-call engineer turns `new-checkout` off in production.
2. The API checks permission and the row version, then commits the flag, environment version 4,812, an audit row and an outbox row.
3. A publisher reads the outbox, builds the snapshot and sends it to the change stream.
4. Every relay in every region consumes it and keeps it as the latest.
5. Each relay writes it down its open streams.
6. Each SDK sees 4,812 is newer than 4,811 and swaps its map.
7. The next request that checks the flag takes the old path.

## Deep dives

### How do users keep the feature when 25% becomes 50%?

**The obvious approach** draws a random number per request. A user sees the new checkout, refreshes and gets the old one. Storing each user's choice fixes that and adds a lookup and a huge table.

**Instead**, compute a stable bucket and walk the rules in a fixed order:

```
evaluate(key, user, default):
    flag = snapshot[key]                    missing or any error -> default
    if not flag.enabled:          return flag.off_variant
    for p in flag.prerequisites:  if evaluate(p) is not the wanted value:
                                       return flag.off_variant
    if user.id in flag.targets:   return flag.targets[user.id]
    for rule in flag.rules:       if rule matches user: return rule.result
    bucket = murmurhash3(flag.key + ":" + user.id) % 100
    return variant whose range holds bucket
```

A user in bucket 17 is in at 25% and still in at 50%. Raising the number only adds users. Including the flag key stops the same people being the guinea pigs for every feature. If you need steps smaller than 1%, choose 10,000 buckets on day one.

**The traps:** changing the hash input (user id to session id) reshuffles everyone. With several variants, give each a fixed range with room to grow, such as control from 0 upwards and the new variant from 50 upwards, or widening one moves its neighbour's users. Anonymous visitors need a stable device or cookie id, and signing in can change their bucket.

A user targeted by id skips the percentage, which is how staff try a feature at 0%. Keep rules as data with a small set of operators, such as equals, in list and version at least. Letting admins write code would need a sandbox in every SDK.

**What breaks:** SDKs in two languages hash strings differently and one user gets two answers across services. Publish a shared set of test vectors and run it against every SDK.

### How does a kill switch reach 100,000 servers?

**The obvious approach** is a cache with a 5 minute lifetime, which makes the kill switch take 5 minutes. Cutting it to 5 seconds means 20,000 polls a second, nearly all returning nothing new.

**Instead**, push:

```diagram
save -> database commit -> change stream -> every relay -> every SDK
                                                              |
                                                     swap the whole snapshot
```

Each SDK holds one streaming connection to a relay. **Every relay must receive every change**, so each is its own Kafka consumer group. Put relays in one shared group, and each change reaches only one of them.

The SDK builds a new map and swaps one reference, so a request never sees half an update. On reconnect it states its version and gets anything newer.

A stream can die silently behind a proxy. The relay sends a small heartbeat carrying the current version every few seconds. No heartbeat means reconnect, and a higher version than yours means fetch.

Quote the promise honestly: about 5 s for connected SDKs, about 30 s on polling, and **no bound** for a server cut off from you. A flag is not an access control.

**What breaks:** a relay dies and 10,000 SDKs reconnect at once, each asking for a snapshot. Reconnect with jitter, send nothing if they are current, and keep spare relay capacity.

> See [WebSockets, SSE and Polling](/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling) and [Real-Time Updates](/system-design/playbooks/live-state-delivery).

### How do you avoid a change that is saved but never sent?

**The obvious approach** commits to the database and then publishes to Kafka. A crash in between loses the publish. The admin UI says off and the servers still say on.

**Instead**, write everything in one transaction:

```sql
UPDATE flag_environments SET enabled = false, row_version = row_version + 1
 WHERE flag_id = :flag AND env_id = :env AND row_version = :expected;
-- no row changed: roll back and return 409
UPDATE environments SET version = version + 1 WHERE env_id = :env
RETURNING version;
INSERT INTO audit  (...);
INSERT INTO outbox (env_id, env_version) VALUES (:env, :version);
```

A publisher drains the outbox, retrying as needed. It reads all the environment's flags and its version in one consistent transaction and sends the **whole snapshot**. Duplicates and reordering are then harmless, because receivers ignore any version that is not newer than theirs. With single-flag deltas, that rule would drop a late change to another flag.

Apply the same check when filling any cache, so a slow refill cannot put old rules back.

A stale writer is stopped by the first statement: it updates nothing, so nothing else in the transaction runs. Because the environment row is locked from the second statement until commit, two edits to different flags take turns, and version 4,813 can never be committed before 4,812.

**What breaks:** the publisher stalls and nothing is wrong on the surface. Alert on the age of the oldest unsent outbox row.

> The pattern: [Microservices Patterns](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox).

### What does an SDK do when it cannot reach you?

**The obvious approach** treats a fetch failure as "flags unavailable" and returns false. Every feature that had been at 100% for months switches off during your outage.

**Instead**, degrade in layers:

| State | Source of the answer |
|---|---|
| Stream connected | Latest pushed snapshot |
| Stream down | Snapshot in memory, refreshed by a 30 s poll |
| API also unreachable | Snapshot in memory, unchanged |
| Process restarts during the outage | Snapshot saved on disk |
| New server, no snapshot | The default in the code |

So write defaults as the **safe** behaviour. At startup, wait briefly for the first snapshot, such as a second, then carry on. Blocking startup on the flag service turns its outage into yours.

Measure staleness correctly. With 50 changes a day, an old snapshot is normal. Alert when a server has not **confirmed** it is current for over a minute. Silent staleness is the dangerous failure.

### How do browsers and phones get flags safely?

**The obvious approach** gives the browser the same SDK and snapshot. Anyone can open developer tools and read next quarter's features, internal user lists and discount rules.

**Instead**, the client sends its user context and receives only results:

```
POST /v1/client/evaluate  {userId, country, appVersion}
  -> {envVersion: 4812, variants: {"new-checkout": true, "layout": "B"}}
```

The client key is public, and the context can be forged. So a flag may hide a button, but **the server must still check permission** for what the button does.

To avoid the page flashing the old design before results arrive, render the variants into the page on the server, or keep the last results in local storage and use them while fetching.

Cache the evaluation response briefly on the client and send the environment version with it, so a reload costs one cheap "nothing changed" reply.

**What breaks:** old mobile versions live for months. Never reuse a flag key or change what a variant means, or an old app acts on the new flag with old code.

### What breaks, and what happens next?

| Failure | What users see | How you recover |
|---|---|---|
| Relay dies | Nothing | SDKs reconnect to another with jitter |
| Change stream down | Changes arrive by poll or not at all | Outbox keeps them, alert on its age |
| Database down | Evaluation unaffected, edits pause | Fail over, keep serving cached snapshots |
| Region lost | Nothing for flag checks | Other regions' relays take the connections |
| Bad rule published | Wrong variant at scale | Publish the previous version as a new one |
| Corrupt or oversized snapshot | Nothing, if rejected | SDK validates it and keeps the old one |

A kill switch needs the write path to work. If your database is in a region that is down, you cannot flip anything, so know how to fail it over.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Local evaluation | Speed and independence | Exposed rules, an SDK per language |
| Push with poll backup | Seconds of delay | Many open connections to run |
| Full snapshots | Simple, self-healing recovery | Some wasted bandwidth |
| Serving stale flags | Stays up during outages | A kill switch can be delayed |
| Hash bucketing | No per-user storage | No hand-picked balancing |
| Remote evaluation for clients | Rules stay private | A network call and a dependency |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Each check calls the flag service" | Evaluate in memory |
| "Cache flags with a 5 minute TTL" | Push changes, and keep the old copy on failure |
| "Pick 10% of users at random" | Hash the flag and user id |
| "The kill switch is instant" | Give the number, and the disconnected case |
| "Send all rules to the browser" | Send evaluated results only |
| "Save it, then publish to Kafka" | One transaction with an outbox |

**How deep to go:** with one to two years of experience, local evaluation, stable bucketing and defaults are a strong answer. Seniors add propagation, ordering and failure behaviour unprompted.

## 60-second recall

- **Evaluate:** in process, from a full snapshot.
- **Rollout:** hash of flag and user, bucket below percentage.
- **Deliver:** outbox, Kafka, relays, server-sent events.
- **Order:** environment version, ignore anything older.
- **Failure:** memory, disk, code default.
- **Browser:** results only.
- **Line to remember:** the flag service may be down, the flag check may not.

:::depth Senior | Full snapshots or deltas? | Send everything until the arithmetic tells you not to.
A full snapshot is self-contained. A client that missed five changes, or just restarted, is correct after one message. There is nothing to replay and no gap to detect.

Deltas save bandwidth and bring a protocol: sequence numbers, gap detection, a resync path and a full snapshot anyway. A single missed delta leaves a server quietly wrong.

At 1.5 GB per change across the fleet, full snapshots are fine. Switch when projects reach thousands of flags or segments hold large user lists. A segment of 1 million user ids is many megabytes, sent to 100,000 servers on every unrelated edit. Often the better first move is to split projects, or keep big lists out of the snapshot and compile them into a compact set that is fetched only when it changes.

Compression helps a lot here, since flag definitions repeat the same field names.
:::

:::depth Senior | Flags that depend on flags | Cheap to add, easy to turn into a maze.
"New checkout needs new cart" is a prerequisite. Reject cycles when saving, by walking the dependency graph inside the same transaction, with a per-project lock. Without it, one admin saves "A needs B" while another saves "B needs A", each valid alone.

Also cap depth at evaluation, in case a corrupt snapshot slips through, and return the default if the cap is hit.

Turning off a base flag silently turns off everything above it. Show that list in the UI before the admin confirms. Both flags must come from the same snapshot, which whole-snapshot swaps already guarantee.

A worked case: "new-checkout" requires "new-cart" to be on. An engineer turns the cart off during an incident. Checkout falls back to its off variant in the same snapshot, on every server, with no second action. That is the feature working, and it surprises whoever owns checkout unless the dialog named it. Keep chains to one or two levels.
:::

:::depth Senior | Experiments and exposure data | A rollout answers "is it safe?", an experiment asks "is it better?".
Run overlapping experiments in **layers**, each hashing with its own seed, so membership in one says nothing about the other. Experiments in the same layer take separate ranges, so a user sees at most one.

Do not emit an event per check, at 1.2 billion a second. Counting per SDK per minute gives about 1,700 messages a second and shows that a variant is live. It cannot support per-user statistics. For an experiment, also record each user's first exposure, deduplicated, and send it to the analysis pipeline described in [A/B testing](/system-design/problems/80-ab-testing-platform).

Record exposure when the user actually meets the feature, not when a page preloads every flag, or the results are diluted by people who never saw it.

Treat exposure delivery as lossy unless you buffer and retry, and check that the groups arrive in the ratio you asked for. A 50/50 split that shows up as 52/48 on large numbers usually means lost or misattributed events, and the result should not be trusted.
:::

:::depth Staff | Guardrails and automatic rollback | Roll out in steps, and let the metrics stop you.
Go 1%, 10%, 50%, 100%, and watch error rate and latency for the enabled group against the rest. Roll back when the difference is large and lasts, not on one noisy sample, or you will revert good releases every week.

Checking many metrics every minute finds false alarms by chance, so keep the list short and require several windows in a row. Use the same rule your experiment platform uses, or two systems will disagree about one release.

The rollback is just another versioned flag change, with the automation recorded as author. It cannot undo writes the feature already made, so risky data changes need their own plan.

Set a minimum number of requests before judging. At 1% of a small service there may be a dozen requests a minute, where one error looks like an 8% error rate. Wait, or widen the first step. Record every automatic action where on-call engineers will see it.
:::

:::depth Staff | Flags are debt | Old flags are untested branches waiting for someone to flip them.
Give each flag an owner, a type (release, experiment, operational) and an expiry date. Report release flags stuck at 100% and remove them from code first, then from the system.

With 20 independent flags there are about a million combinations, and you test very few. Keep live release flags few, and test each with the others in their production state.

Never reuse a key. An old server still holding the old meaning will act on the new flag.

Require review for production changes, but keep a fast path for the kill switch, with permission and audit. Ownership of risky changes is discussed in [control planes and fencing](/system-design/playbooks/control-plane-and-fencing).

Removal is a two-step job. First ship code that no longer reads the flag, then archive it once usage reports show no SDK has asked for it for a few weeks. Archiving first makes old code fall back to its default, which may be the old behaviour.
:::
