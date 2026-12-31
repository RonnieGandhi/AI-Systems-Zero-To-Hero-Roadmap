Surge pricing turns millions of GPS pings and ride requests into one number per neighbourhood, refreshed every minute. The number changes what people pay, so it has to be fresh, stable and the same one the rider was shown.

> **The answer in 30 seconds.** Divide cities into hexagonal cells. A stream job counts ride demand over a sliding window and distinct available drivers in each cell, turns the ratio into a multiplier, smooths it and writes it to a cache with an expiry. Quotes read that number, apply a cap and lock it for two minutes. If anything is missing, the multiplier is 1.0.

## Functional requirements

1. Take in driver locations and ride requests by area.
2. Recompute a multiplier for each active area every minute.
3. Return it with a fare quote, and honour that quote for two minutes.
4. Apply city and emergency caps, and show drivers a demand heatmap.

**Out of scope:** matching riders to drivers, the base fare and payment.

**Ask before designing:** how large is a pricing area, how fresh must the number be, and what should a rider pay when pricing is broken?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Lookup latency | Under 10 ms at p99 | Precomputed values, no counting at quote time |
| Freshness | Multiplier less than 2 minutes old | Streaming computation |
| Availability | 99.99% for quotes | A safe default when pricing fails |
| Stability | No violent swings minute to minute | Smoothing and rate limits on change |
| Honesty | The rider pays no more than the quoted multiplier | A stored quote with an expiry |

## Capacity estimates

Take 8 million online drivers reporting every 4 seconds, 100,000 quotes a second and 500,000 active cells.

| Estimate | Working | So what |
|---|---|---|
| Location events | 8M ÷ 4 = 2M per second, about 200 MB/s at 100 bytes | A partitioned stream and stream processing |
| Driver state | 8M × 100 bytes = 800 MB | Fits in the stream job, spread over many tasks |
| Cell changes | If a driver changes cell or status every 2 minutes, 8M ÷ 120 = about 67K per second | Aggregate changes, not pings |
| Cache reads | 100K quotes × 2 keys = 200K per second | A small Redis cluster |
| Surge table | 500K cells × 200 bytes = 100 MB | Tiny, rewritten every minute |
| Live quotes | 100K per second × 120 s = 12M keys, about 1.8 GB | Expiry does the cleanup |

The sentence to say: **the input is huge and the output is tiny, so compute once and read many times.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Driver state | Latest cell, status, last ping time | Driver id, inside the stream job |
| Cell state | Available driver ids, demand by minute, last multiplier | H3 cell id, inside the stream job |
| Surge value | Multiplier, window end | Cell, in Redis with expiry |
| City cap | Maximum multiplier | City |
| Quote | Rider, cell, multiplier, fare | Quote id, expires in 120 s |
| Surge history | Raw and published value per cell per minute | Cell and time, in a column store |

```
Redis
  surge:{cell}       multiplier, window_end      TTL 120 s
  surge_cap:{city}   max multiplier              copied from the config database
  quote:{id}         rider, cell, multiplier     TTL 120 s

Column store
  surge_history (cell, window_end, demand, supply, raw, published)
    ORDER BY (cell, window_end)
```

Cells are [H3](/system-design/core-concepts/41-geospatial-indexing-geohash-quadtree-and-s2) resolution 7, about 5 km² each. Its hexagons have neighbours at a roughly even distance, which makes blending simple.

## API design

```
POST /v1/quotes        { pickup, dropoff }
     -> { quote_id, surge: 1.5, fare, expires_at }
POST /v1/rides         Idempotency-Key, { quote_id }
     -> 201 | 410 quote expired
GET  /v1/surge/heatmap?bounds=..
PUT  /v1/admin/caps/{city}   { max: 1.0, until }
```

Booking takes a `quote_id`, never a multiplier from the client. An expired quote means showing the new price and asking again. A retried booking with the same key returns the same ride.

## High-level design

### When do you compute the multiplier?

| | At quote time | A batch job each minute | A streaming job |
|---|---|---|---|
| Quote latency | Counting on the request path | One lookup | One lookup |
| Late and repeated events | Ignored | Handled awkwardly | Event time and watermarks |
| State such as last value | Elsewhere | Reloaded each run | Kept and checkpointed |
| Choose it for | A prototype | One city, modest volume | Global, continuous pricing |

**My advice:** a streaming job that looks at the last 5 minutes of demand and publishes every minute. Five minutes gives enough samples to be meaningful, and the slide gives a new number each minute. Tumbling windows would reset the counts and make the price jump.

> Windows and watermarks are covered in [Stream Aggregation](/system-design/playbooks/event-time-and-aggregation) and [Flink](/system-design/technologies/flink-for-event-time-state).

### Draw this

```board
group purple Compute path: drivers riders stream flink
group green Quote path: app api redis

drivers [0,0] white: Driver app | location every 4 s
riders [0,1] white: Ride demand | requests by rider
stream [1,0] purple: Event streams | pings by driver id, | demand by H3 cell
flink [2,0] blue: Surge job | count, ratio, curve | smooth and blend
history [3,0] yellow: Surge history | analytics, training

redis [2,2] green: Redis | cell multiplier, city cap | expires in 120 s
api [1,2] white: Pricing service | min of surge and cap
app [0,2] white: Rider app | quote and book
quotes [1,3] yellow: Quote store | locked for 120 s

drivers -> stream
riders -> stream
stream -> flink
flink ..> history
flink -> redis: every minute
api -> redis: read
app -> api
api -> quotes: save
```

Build it up in this order:

1. **A formula:** demand over supply for one area.
2. **Millions of events:** cells, a stream and a windowed job.
3. **Jumpy prices:** smoothing, ramp limits, neighbours.
4. **Riders:** cache, caps and a locked quote.
5. **Failure:** expiry and a default of 1.0.

### One minute of surge, end to end

1. Pings arrive. The job updates each driver's latest cell and tells the cells only when something changed.
2. Ride requests add rider ids to the current one-minute bucket of their cell.
3. On the minute, each active cell computes ratio, curve and smoothing, then exchanges values with its neighbours.
4. The blended number is written to Redis with a 120 second expiry.
5. A rider asks for a fare. The pricing service reads the cell and the cap, takes the lower and stores a quote.
6. The rider books within two minutes and pays that number.

## Deep dives

### How do you turn events into a multiplier?

**The obvious approach** counts pings and requests per cell. One driver sends 75 pings in 5 minutes, so supply looks 75 times larger than it is. Counting distinct ids per cell still counts a moving driver in every cell they crossed.

**Instead**, use two stages. The first is keyed by driver id, so load spreads evenly:

```
on ping(driver, cell, status, time):
  if time <= state.time: ignore               -- late
  if cell or status changed:
      emit leave(state.cell, driver) if state was available
      emit join(cell, driver)        if status is available
  state = (cell, status, time), set a 30 s silence timer
on silence timer:
  emit leave(state.cell, driver) if state was available
  state.status = offline                      -- so the next ping joins again
```

The second is keyed by cell. It keeps the **set** of available drivers there now, and one set of distinct rider ids per minute, keeping five. A join and a leave reach different cells and may arrive in either order, which is harmless because each touches one set.

Every minute, `ratio = demand / max(drivers, 1)`, where demand is the union of the five rider sets. Below 5 requests stay at 1.0, because 2 requests and 1 driver is noise, not a shortage. Above that, apply a continuous piecewise curve, for example:

| Ratio | Multiplier |
|---|---|
| Up to 1.0 | 1.0 |
| 1.0 to 1.5 | rises by 0.5 per unit, to 1.25 |
| 1.5 to 3.0 | rises by 1.0 per unit, to 2.75 |
| Above 3.0 | rises by 1.5 per unit, capped at 8.0 |

No jumps between bands, so a tiny change in ratio never causes a big change in price. The exact numbers are a business choice. Supply is "now" and demand is "5 minutes", so tune the curve for that definition.

**What fails next:** a restart loses the sets. Checkpoint both stages and replay the stream from the checkpoint. Join and leave are set operations, so applying them twice changes nothing. Use event time with about 10 seconds of allowed lateness, and drop later pings: a fresher one has already arrived.

### How do you stop the price from flapping?

**The obvious approach** publishes each new raw value. Surge hits 3x, riders wait, demand drops, it falls to 1x, they all return and it hits 3x again.

**Instead**, smooth, then limit the step. Take `0.7 × previous + 0.3 × raw`, then allow at most +0.5 or -0.3 per minute. With a steady raw value of 3.0, starting from 1.0:

```diagram
minute       0       1       2       3       4
smoothed     -     1.60    1.95    2.27    2.49
shown      1.00    1.50    1.95    2.27    2.49
                     ^
                     +-- 1.60 cut to 1.50 by the +0.5 limit
```

The next minute starts from the value **shown**, after the limit and before any neighbour blending. It is kept in the job's checkpointed state, so a restart does not reset prices to 1.0. A replayed window writes the same cell and minute again, so it overwrites instead of adding.

The limits are uneven on purpose. Prices rise faster than they fall, so drivers who head toward a surge still find it when they arrive. If the fall were as quick, they would arrive to 1.0x, leave, and push it up again.

Smoothing state is per cell and tiny. Drop it when a cell has been at 1.0 with no demand for a while, or the job keeps state for every street anyone ever crossed. Tune the three numbers per city by replaying recorded events and counting how often the price reverses direction.

**What fails next:** a real shortage is priced late. After four minutes you are only three quarters of the way. That is the trade you chose, so say it.

### What about the hard edge between two cells?

**The obvious approach** prices each cell alone. A rider walks across a street and the price halves.

**Instead**, publish `0.6 × own + 0.4 × average of the 6 neighbours`. An airport cell at 4.0x with quiet neighbours publishes 2.8x, and each neighbour publishes 1.2x.

Neighbours live on other workers, so this is one more stage: each active cell sends its value to itself and its neighbours, keyed by receiving cell, and the receiver blends when the minute closes. That is about 500K × 7 = 3.5M small messages a minute. Treat a quiet neighbour as 1.0. Blend for publishing only, and keep the unblended value for smoothing, or blending compounds each minute.

H3 makes the lookup cheap. A point converts to its cell with a local calculation, and the six neighbours come from the same library, so neither needs a database or a spatial query. A few cells are pentagons with five neighbours, so average over however many you get.

Compute all blended values for one minute from that minute's unblended values. Reading a neighbour's already blended number would let a spike spread one ring further every minute.

**What fails next:** the airport spike leaks into nearby streets and is weakened at the terminal. Airports and stadiums need custom zones.

### What price does the rider actually pay?

**The obvious approach** reads the current multiplier at booking. The rider saw 2.3x, tapped confirm 90 seconds later and was charged 2.8x.

**Instead**, the pricing service reads the cell's value and the city cap, takes the lower, and stores a quote for 120 seconds. Booking within that time copies the stored multiplier onto the ride record, even if surge rose.

One exception goes in the rider's favour: apply the cap again at booking. An emergency cap of 1.0 must take effect immediately, including for quotes already on screen. The cap's truth is a durable config store, refreshed into Redis, so losing the cache does not silently lift it.

The quote also answers disputes. It records the cell, the multiplier and the window that produced it, so support can show why a ride cost what it did. Copy those onto the ride record at booking, because the quote itself disappears in two minutes.

A rider can request quote after quote hoping for a lower one. That is fine: each is a real current price. Rate limit it anyway, since quote requests feed demand. Counting distinct riders already stops one person from raising it.

**What fails next:** the quote store loses keys. Bookings get 410 and riders see a fresh price. Never fall back to a number sent by the app.

### What if the pipeline falls behind?

**The obvious approach** keeps the last known value. A dead job then charges 3x all night.

**Instead**, surge values expire after 120 seconds. A missing key means 1.0: you lose some revenue and never charge an old high price during an outage.

Expiry only catches missing writes. A lagging job can keep writing **fresh keys with old data**. Store the window's end time in the value, ignore values that are too old, and write only if the window is not older than the stored one, so a replay cannot step backwards. Alert on consumer lag and watermark delay, and mark idle stream partitions, or one quiet partition holds the watermark back for everyone.

Recovery has its own trap. A restored job reads a backlog at full speed and closes old windows one after another. Let it rebuild state, but do not publish windows older than the age limit, or riders see yesterday's rush replayed in seconds. The smoothing state should restart from 1.0 if the gap was long, since a half hour old multiplier says nothing about now.

A dead job and a quiet city look the same to a reader, so publish a heartbeat and alert when it stops.

> See [hot state with an authority](/system-design/playbooks/hot-state-with-an-authority).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Surge job crashes | Prices drop to 1.0 within 2 minutes | Restore from checkpoint, replay the stream |
| Redis unreachable | Normal fares | Short timeout, treat as 1.0, repopulated next minute |
| Location feed breaks in a city | Surge for no reason | Supply collapses while demand is flat, so hold and alert |
| Demand stream lags | Surge too low | Age check falls back to 1.0, scale consumers |
| Bad curve deployed | Wild prices | Kill switch to 1.0, previous config version |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Resolution 7 cells | Enough samples per cell | Very local shortages are averaged away |
| Smoothing and ramp limits | Prices people can trust | A slow reaction to real shortages |
| Neighbour blending | Soft edges | Surge leaks into calm areas |
| Locked quote | What you see is what you pay | Up to 2 minutes of underpricing |
| Fail to 1.0 | Rides continue during failures | Lost margin and unbalanced demand |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Count drivers from the GPS stream" | Distinct available drivers |
| "Compute surge when the rider asks" | Precompute per cell and read it |
| "Use the current price at booking" | Honour the stored quote |
| "Use the last known value if the job dies" | Expire it and fall back to 1.0 |
| "ML predicts the price" | The live ratio prices, forecasts guide drivers |

**How deep to go:** with one to two years of experience, explain cells, the windowed ratio and caching. Senior candidates are expected to raise smoothing, edges, quote locking and stale data.

## 60-second recall

- **Area:** H3 resolution 7.
- **Signal:** distinct riders over 5 minutes, divided by drivers available now.
- **Stages:** by driver for supply, by cell for the ratio, neighbours for blending.
- **Stability:** smooth, limit the step, blend.
- **Serve:** Redis with expiry, capped, default 1.0.
- **Promise:** quote locked for 120 seconds.
- **Line to remember:** when unsure, do not surge.

:::depth Senior | A stadium empties into one cell | One key is one worker, however many machines you have.
The driver stage is safe, because its key is the driver. The cell stage is not: one cell receives every request from the stadium.

Add a salt from the rider id, so one cell is processed as several sub-keys, then merge the partial results in a second step.

Adding partial distinct counts is correct only if each id always lands in the same salt and you add within one window. Across one-minute buckets the same rider appears repeatedly, so union the sets instead of adding numbers. For very large cells use a mergeable distinct-count sketch such as HyperLogLog, which trades about 1% error for a few kilobytes of state. That error is far smaller than the noise in the signal.

Splitting the venue into its own finer zones also helps, but it changes the product behaviour. Load test with one cell taking a large share of all traffic, not with an even spread.
:::

:::depth Senior | A signed quote instead of a stored one | The client can carry the price if it cannot change it.
The quote can be a token holding rider, cell, multiplier, fare and expiry, signed by the pricing service. Booking verifies the signature and the expiry. There is no store of 12 million keys to size or lose, and any instance can check it.

You give up easy revocation and need care with reuse. Bind the token to the rider and pickup, and put a unique constraint on the quote id in the rides table so one quote books once. The city cap still applies at booking, which covers the emergency case. Rotate signing keys with a key id so old quotes still verify for their two minutes.

Keep the token small, since the app sends it back on every booking attempt.

Choose the stored quote if support or regulators need every price shown, including ones never booked. Otherwise log them from the stream and sign the token.

Sign only what booking needs, and never trust a field that is not covered by the signature.
:::

:::depth Senior | Drivers who game supply | Supply is a number that drivers control.
A group logs off together near a venue, the ratio jumps, surge rises and they log back in. Smoothing and the ramp limit slow this but do not stop it.

Watch for correlated exits, for example more than 30% of a cell's drivers going offline within 2 minutes while demand is flat. Hold that cell's multiplier at its previous value until supply settles. The threshold is a starting assumption to tune against history.

Drivers leaving for honest reasons, such as a sudden storm, look similar. The hold only delays the rise, and it lifts by itself after a few minutes.

Apply the hold only to rises caused by falling supply, never to rises caused by demand, or a concert ending would be held too. Feed repeat offenders into an offline review, and keep fraud models off the live pricing path.

Also compare the signal with an independent one, such as drivers on the dispatch side, before acting against anyone.
:::

:::depth Staff | Demand that surge itself suppresses | Price changes the signal you use to set the price.
When the multiplier rises, some riders never request. Counting only requests then shows demand falling, the price drops, and requests return. That is an oscillation.

Measure intent earlier, such as distinct riders asking for a quote, which price affects less. Smoothing damps what remains.

Watch completed rides per quote as well as the multiplier. If quotes are steady and bookings collapse, the price is too high, whatever the ratio says.

Forecasting from history, weather and events is useful for moving drivers before a concert ends. Keep it out of the quoted price until you can explain it to a rider and a regulator. Test pricing changes by switching whole areas and time slots, because riders and drivers in one area share a market.

Show riders why a fare is high in plain words.
:::

:::depth Staff | Operating pricing across many cities | A global formula with no off switch is a news story.
Keep the curve, caps and thresholds as versioned configuration per city, with a kill switch that forces 1.0. Some places restrict surge during declared emergencies, so the cap must be settable per city, take effect at once and leave an audit record of who set it and why.

Alert on a very high multiplier that persists, on cells with demand and zero supply, which may be a broken location feed, and on a jump in cells at the cap.

Run each region's pipeline next to its data, so one region's lag or bad deploy stays local. Roll formula changes out city by city, replaying recorded events first to compare results. Keep raw and published values in history, so you can tell whether a strange price came from the data, the curve or the smoothing.

Practise the kill switch, because the first time should not be during an incident.
:::
