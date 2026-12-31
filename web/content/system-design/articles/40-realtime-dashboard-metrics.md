A dashboard stores almost nothing. It is a polite way of firing queries at other people's databases, and it gets the most traffic exactly when those databases are struggling, because everyone opens it during an outage.

> **The answer in 30 seconds.** Keep dashboard definitions in PostgreSQL. Send every panel through a stateless query proxy that checks permissions, limits the query, and answers from a Redis cache, so a hundred identical requests become one. Panels load and fail independently. Browsers poll every 10 to 60 seconds. Add WebSockets only for true sub-second needs.

## Functional requirements

1. Create, edit and share dashboards made of panels and variables.
2. Query several kinds of data source: metrics, SQL and search.
3. Show charts that refresh while you watch.
4. Alert when a value crosses a threshold for long enough.

**Out of scope:** collecting and storing the telemetry itself, which belongs to the [metrics system](/system-design/problems/39-distributed-metrics-aggregation).

**Ask before designing:** how fresh must the charts be, do different users see different data from the same panel, and how many dashboards are open at once during an incident?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Panel latency | Under 500 ms at p99 | Caching and downsampling |
| Full load | 20 panels under 3 seconds at p99 | Parallel, independent panel queries |
| Freshness | 10 to 60 seconds behind | Polling is enough |
| Availability | 99.99% for the query path | Stale but labelled results beat a blank page |
| Isolation | No result crosses a permission boundary | Permissions inside the cache key |
| Source safety | One query cannot sink a database | Time limits and size limits |

## Capacity estimates

Take 50,000 dashboards refreshing at once, 10 panels each, every 10 seconds.

| Estimate | Working | So what |
|---|---|---|
| Panel requests | 50K × 10 / 10 s = 50,000 per second at most | Far more than the sources should see |
| Shared views | 100 people on one 10-panel dashboard: 1,000 requests, 10 distinct queries | Caching and merging can cut 99% |
| Chart points | 30 days at 10-second detail = 259,000 points per line, for about 1,000 pixels | Downsample on the server |
| Definitions | Under 1 GB | One relational database |

Say this aloud: **the load that matters is the number of distinct queries, not the number of viewers.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Dashboard | Panels, variables, permissions, `version` | `(org_id, dashboard_id)`, with every old version kept |
| Data source | Type, credentials, limits | `(org_id, source_id)` |
| Cached result | Normalised data and when it was computed | Hash of org, permission scope, source, query, time range, step |
| Alert rule | Query, threshold, duration | `rule_id` |
| Alert state | `OK`, `PENDING` or `FIRING`, and since when | `(rule_id, series)` |

```
PostgreSQL (the truth)
  dashboards          (id, org_id, config jsonb, version)
  dashboard_versions  (dashboard_id, version, config, updated_by)   key: first two
  alert_rules         (id, org_id, query, fire_above, clear_below, for, next_eval_at)
  alert_state         (rule_id, series_hash, state, pending_since)  key: first two
  outbox              (notification_id, payload, sent_at)

Redis (safe to lose)
  q:{org}:{scope}:{hash}       compressed series + computed_at
  last:{org}:{scope}:{hash}    latest good result, kept longer
  lock:q:{org}:{scope}:{hash}  owner token, expires in 35 s
```

The telemetry itself stays in its own stores. Losing Redis costs speed, never data.

## API design

```
GET  /v1/dashboards/{id}
PUT  /v1/dashboards/{id}        If-Match: {version}            -> 200 | 412
POST /v1/panels/{id}/query      { variables, from, to, maxPoints }
                                -> { series, computedAt, stale }
POST /v1/alert-rules
```

The browser names a saved panel and sends variable values, not raw query text. Editors get a separate, permission-checked preview call.

## High-level design

### Poll or push?

| | Polling | WebSocket push |
|---|---|---|
| Server state | None | A subscription per open panel |
| Caching | Easy, identical requests share a result | Built by you |
| After a failure | The next poll fixes it | Reconnect and resynchronise |
| Choose it for | Refresh every 10 seconds or slower | Sub-second views, such as a live deploy |

**My advice:** poll, with about 10% random jitter so tabs do not fire together. Data scraped every 10 to 15 seconds gains nothing from a faster transport.

> Compare them in [WebSockets, SSE and Polling](/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling).

### Draw this

```board
group green Config: api pg
group blue Query path: browser proxy redis

api [0,0] blue: Dashboard API | edit, share, versions
pg [1,0] yellow: PostgreSQL | dashboards, rules
browser [0,1] white: Browser | one request per panel | polls with jitter
proxy [1,1] blue: Query proxy | permissions and limits | merges duplicates
redis [2,1] yellow: Redis cache | key includes permissions
eval [0,2] blue: Alert evaluator | same query limits | state kept in PostgreSQL
sources [1,2] yellow: Data sources | metrics, SQL, search
warm [2,2] white: Pre-warm worker | refreshes key dashboards
notify [0,3] white: Notifications | pager and chat

browser -> api
api -> pg
browser -> proxy
proxy -> redis
proxy -> sources
eval -> sources
eval -> notify
warm -> sources
warm -> redis
```

Build it in this order:

1. **Browser to database:** save a dashboard, run its queries.
2. **A proxy in between:** credentials, permissions and limits.
3. **Many viewers:** cache and merge identical queries.
4. **Nobody watching:** an alert evaluator that runs on a schedule.

### One dashboard load, end to end

1. The browser fetches the definition and sees 20 panels.
2. It sends one query request per visible panel, in parallel.
3. The proxy identifies the user, loads the saved panel and checks their access to its data source.
4. It binds the variables, applies the limits, rounds the time range and builds the cache key.
5. A hit returns at once. On a miss, one caller queries the source and the others wait for it.
6. The proxy downsamples, applies units and names, and returns data with `computedAt`.
7. Each panel draws as soon as its answer arrives, then polls on its own timer.

## Deep dives

### 200 engineers open the same dashboard during an outage. What happens?

**The obvious approach** sends every panel request to the source. That is 2,000 queries hitting a database that is already in trouble, repeated on every refresh.

**Instead**, first make the requests identical. "Last hour" from two browsers differs by milliseconds, so **round the time range** before hashing it:

```
step = max(range / maxPoints, source resolution)
end  = now rounded down to the refresh interval
from = end - range, with bucket edges on multiples of step
key  = q:{org}:{scope}:sha256(source, query, from, end, step)
```

Each new `end` makes a new key, so this entry only needs to live about one refresh interval. For the fallback, also write every good result under `last:{org}:{scope}:hash`, where the hash keeps the range length but leaves out `from` and `end`, and keep it much longer.

Then handle the moment a key is new. Inside one proxy, let one request run while the others wait for its result. Across proxies, take a short lock:

```
if cache has key:                      return it
if SET lock:key me NX EX 35:           query, store, delete the lock if still mine
else:  wait briefly for the key;       then serve the last good result, or an error
```

The lock lives a little longer than the 30 second query limit. It is only an optimisation: if it expires and a query runs twice, nothing breaks.

**The trap:** a failed query. Without caching the error for a few seconds, every waiter retries at once against the sick source. The newest bucket is also still filling, so mark it partial or users will read a dip that is not there. For your most important dashboards, a pre-warm worker refreshes entries before anyone asks, so the first engineer in an incident does not pay the cold miss. Keep that list short, since every warmed query costs the source something even when nobody is watching.

> See [Caching](/system-design/core-concepts/12-caching-patterns-and-invalidation).

### How could the cache leak another team's data?

If the key is only the query text, the first viewer's result is served to anyone who asks the same thing, including someone restricted to fewer rows.

Check permissions **before** the cache lookup, and put the organisation and permission scope into the key. The scope describes what the data is filtered to, such as `team=payments`, not who is asking, so users with the same access still share entries. Enforce that filter in the proxy by parsing the query and adding the condition. Gluing text onto it can be escaped.

Variables are the other hole. Never paste them into query text. Bind them as parameters or check them against allowed values, and connect with read-only credentials.

Two side doors are easy to miss. A pre-warm worker that runs as an administrator must not fill entries that restricted users can read, so it warms per scope. A shared or embedded link carries a signed, expiring token limited to that dashboard.

**What breaks:** access is revoked but the cache still holds results. Because the scope is computed on every request, a changed permission produces a new key at once. Cache the permission lookup itself only briefly. Test this boundary directly: run the same panel as two users with different scopes and assert that the keys and results differ. A leak like this raises no error and shows up in no latency graph, so only a test or a customer will find it.

### One data source is slow. Does the page hang?

**The obvious approach** loads the whole dashboard in one call. It is as slow as its worst panel, and one error blanks everything.

**Instead**, each panel is its own request with its own deadline.

- Give each source a separate connection pool, so a slow one cannot use up every worker. A source answering in 30 seconds instead of 0.3 holds 100 times more connections for the same request rate.
- After repeated failures, stop calling it for a while using a [circuit breaker](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads).
- Serve the last good result, clearly marked with its age.
- Cancel the query at the source when the user leaves, unless others are waiting for it.

An error in one box is fine. A silent old number during an incident is dangerous.

**What fails next** is the browser itself. Over HTTP/1.1 it opens only about six connections to one host, so 20 slow panels queue behind each other. Use HTTP/2, and query only panels that are on screen. Stop polling hidden tabs as well. A wall of forgotten tabs can be a large share of the load. If a panel's previous request has not returned, skip the next tick instead of stacking a second one on top of it. Stretch the interval after errors too, so recovery is not met by a wall of retries.

### How do you draw 30 days on one screen?

**The obvious approach** fetches every point and lets the browser cope. A panel with 20 lines is 5 million points, tens of megabytes and a frozen tab.

**Instead**, ask the source for less: set the step to the range divided by `maxPoints`, about 43 minutes here, and use rollups where they exist.

For results that are still too dense, a downsampler such as LTTB keeps the visual shape at about 1,000 points. It splits the series into buckets and keeps the point in each that changes the line's shape most.

Averaging hides spikes. One minute at 5,000 ms inside a 43 minute bucket of 100 ms averages to about 214 ms. For latency or errors use the max, or draw a min-to-max band.

Cache the normalised data, then apply renames and unit conversions, so panels that differ only in presentation share one query. Also cap the number of lines, since 10,000 series is unreadable at any resolution. Show the top 20 by the value that matters and say how many were left out. Zooming in sends a new query with a smaller range, so detail returns without ever shipping it all up front.

### How do alerts avoid flapping and survive a restart?

**The obvious approach** fires whenever the value is above the threshold. A value hovering at 5% then pages every few seconds.

**Instead**, fire only after the condition holds for, say, 5 minutes, and clear at a lower value than the one that fired, such as 3%.

```diagram
OK -> PENDING -> FIRING -> OK
      (above 5%)            (below 3%)

PENDING -> OK if it drops before the duration ends
```

Store `pending_since` in the database, or every restart resets the clock. Save each state change and an outbox row for its notification in one transaction, or a crash between them loses the page. Send from the outbox with a stable ID, so a retry is recognised.

Run several evaluators and let each claim due rules by `next_eval_at` with `SKIP LOCKED`, so one rule is not evaluated twice and a dead evaluator's rules are picked up.

**The trap:** treating a failed or empty query as healthy. "No data" and "query error" are their own states. Never evaluate a stale cached fallback, and look slightly behind real time so late points have arrived. Alert queries also get their own share of source capacity, so a crowd refreshing dashboards cannot delay a page. Group notifications by rule, or one failing cluster sends 500 messages for 500 series.

### What breaks, and what happens next?

| Failure | What users see | How you recover |
|---|---|---|
| Redis down | Slower panels | Proxies still merge requests locally. Cap source concurrency so it survives |
| Proxy instance dies | One failed refresh | The next poll reaches another |
| Data source down | Old data with an age label | Breaker, then probe before resuming |
| PostgreSQL down | Cannot edit or open new dashboards | Serve cached definitions, fail over |
| Evaluator stops | Nothing, which is the danger | An outside check expects a heartbeat alert |
| Heavy query | One panel times out | Limits, then show its owner the cost |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Polling | Simple, cacheable | Up to one interval of delay |
| Longer cache TTL | Protects the sources | Older numbers |
| Proxy in front of every source | One place for security and limits | A critical tier to run |
| Server-side downsampling | Small payloads | Detail until you zoom in |
| Pre-warming | Instant key dashboards | Queries nobody may look at |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Use WebSockets, it is real-time" | State the freshness needed, then choose |
| "We build a time series database" | Query the existing stores through a proxy |
| "Cache by query string" | Include the permission scope and aligned time |
| "The page loads all panels in one call" | One call per panel, so one failure stays local |
| "Alerts run in the dashboard UI" | A server evaluates them when nobody is looking |

**How deep to go:** with one to two years of experience, a proxy, a cache and independent panels make a solid answer. Senior candidates raise stampedes, permission leaks and source protection unprompted.

## 60-second recall

- **Store:** definitions in PostgreSQL, data stays at the source.
- **Read:** check permissions, check cache, query once.
- **Share:** round time ranges so requests match.
- **Fail:** per panel, stale and labelled.
- **Shrink:** about 1,000 points per line.
- **Alerts:** server side, durable pending time.

:::depth Senior | When WebSockets earn their keep | Push one result to many, only for views that need it.
Group subscribers by the same key as the cache: scope, query and step. One worker refreshes each group and sends changes to its sockets, so cost follows distinct queries, not viewers. With 100 people on 10 panels, the worker runs 10 queries a tick and sends 1,000 messages.

On connect or reconnect, send a full snapshot before any changes, or a client will apply updates to missing data. Number the updates and resend the snapshot on a gap.

Drop subscriptions that stop sending heartbeats, and disconnect slow clients rather than buffering for them. Recheck permissions periodically, because a socket can outlive someone's access. If you need true sub-second values, polling the source harder will not do it: a stream job must compute them from the raw events. Keep polling as the fallback when a socket cannot be established. See [live state delivery](/system-design/playbooks/live-state-delivery). Start with polling and add this only for the panels that prove they need it.
:::

:::depth Senior | Two people edit one dashboard | The second save must not silently erase the first.
Each save sends the version it started from. One transaction does both steps:

`UPDATE dashboards SET config = ..., version = 8 WHERE id = ... AND version = 7`

Then insert the history row for version 8. Zero rows updated means someone saved first, so return 412 and let the user reload and merge. Checking the version with a separate read first does not work, because both editors pass the check.

History gives you undo and an answer to "who removed the panel?". Restoring an old version is a new save with the old content, not a rewind. Do not build live collaborative editing unless asked. Dashboards are edited rarely, and optimistic versions are enough. For dashboards managed as code, mark them read only in the UI, or the next deploy overwrites someone's manual change. Show who saved the newer version and when, so the two editors can simply talk.
:::

:::depth Staff | Protecting the sources | The proxy is the only place that can say no.
Before running a query, bound the time range, the step, the number of series and the result size. Give each team a concurrency budget so one auto-refreshing wall screen cannot use it all.

A quick sizing rule: concurrent queries equal arrival rate times duration. At 1,000 distinct queries a second and 200 ms each, that is 200 running at once. If the source slows to 2 seconds it becomes 2,000, so a hard cap with a short queue is what keeps it alive.

Reserve capacity for incident dashboards and alert rules, and shed casual refreshes first by stretching their interval. Record which dashboard and panel produced each expensive query. A handful of panels usually cause most of the load, and fixing them beats adding machines. Show that cost to the owner on the panel itself, where they can act on it. Never let a retry bypass these limits. Log every rejection with its reason.
:::

:::depth Staff | Data in several regions | Move summaries, not raw points.
Keep each region's telemetry where it was produced. A global panel sends the query to every region, which aggregates locally and returns a small result to merge. Sums and counts merge correctly, while percentiles need histograms rather than per-region percentiles. An average needs each region's sum and count, not its average.

Set a deadline and show partial results with the missing region named. A global total that silently lacks one region looks like a 30% traffic drop.

Alternatively, copy 1-minute rollups to one place, which makes global views fast and 30 to 60 seconds older. Keep each region's critical alerts evaluated locally, so a broken link does not silence them. Cache each region's partial result separately, so one slow region does not invalidate the others. Test by blocking one region and checking that every global panel says which one is missing, instead of drawing a smaller number with confidence. Agree in advance whether a partial result may trigger a global alert.
:::
