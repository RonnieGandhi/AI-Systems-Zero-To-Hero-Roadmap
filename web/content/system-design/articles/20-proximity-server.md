"Restaurants near me" and "friends near me" sound like one feature. One reads data that barely changes and the other writes data that never stops changing, and noticing that early is most of the interview.

> **The answer in 30 seconds.** Index businesses by geohash, small enough to copy whole into the memory of every search server, and update it from the database change stream. Find every cell the circle touches, filter by exact distance, then rank. Put moving friends in a separate Redis geo store where positions expire in seconds.

## Functional requirements

1. Search businesses within a radius, by category and text, in ranked pages.
2. Show a business's details and reviews.
3. Let owners edit their listing.
4. Show which friends are nearby, if the interviewer wants it in scope.

**Out of scope:** driving routes, review moderation and ads.

**Ask before designing:** is nearby friends in scope, how fresh must an owner's edit be, and what radius and city density should you plan for?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Search latency | Under 100 ms at p99 | The index lives in memory |
| Availability | 99.99% for search | Any server can answer any query |
| Freshness | An owner's edit appears within 30 seconds | A change stream to every copy |
| Presence | A silent friend disappears after 15 seconds | Positions that expire |
| Privacy | Never expose another user's coordinates | Rounding and permissions on the server |

## Capacity estimates

Take 200 million businesses, 100,000 searches a second, 10 million people sharing a position every 4 seconds, and 1 million listing edits a day.

| Estimate | Working | So what |
|---|---|---|
| Index size | 200 million × about 32 bytes = 6.4 GB | Fits on one machine, so **do not shard it** |
| Search CPU | 100,000 per second × about 1 ms = 100 busy cores | Provision around 250 for headroom |
| Profile reads | 100,000 × 20 results = 2 million a second | Cache popular profiles inside each search server |
| Friend writes | 10 million ÷ 4 s = 2.5 million per second | A store built for overwrites |
| Business edits | About 12 per second | Nothing like the friend traffic |

Say it aloud: keep the two apart, or **the friend traffic will ruin search**.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Business | Name, category, location, rating totals | Business id. The database is the truth |
| Index entry | Category, 8-character geohash, id, coordinates | Sorted `(category, geohash)` in each server |
| Profile | Details shown in results | `biz:{id}` in Redis |
| Friend position | Latest point and expiry time | `geo:{geohash4}` and an expiry set in Redis |
| Visibility rule | Who may see whom | User id, cached on the friend gateway |

```
MySQL (truth)
  business(id PK, name, category, lat, lng, geohash CHAR(8),
           rating_sum, rating_count, version, updated_at)
      INDEX (category, geohash)
  review(id PK, business_id, user_id, stars, body)
      UNIQUE (business_id, user_id)

Search server memory (derived)
  entries[category]  sorted by geohash: {geohash, id, lat, lng, rating}
  location[id]       current (category, geohash), to find the old entry

Redis (disposable)
  geo:{9q8y}          GEO set, member = user id
  geo_expiry:{9q8y}   sorted set, member = user id, score = expires at
```

The index on `(category, geohash)` is also the fallback. A prefix range scan in MySQL answers the same query, only slower. The braces in the Redis keys put both keys for one area in the same cluster slot.

## API design

```
GET /v1/search?lat&lng&radius
      &category&q&cursor
GET /v1/businesses/{id}
PUT /v1/businesses/{id}          owner edit, with version
WS  /v1/nearby-friends
      up: my position
      down: friend distances
```

The cursor is the score and id of the last result, not an offset, so page two does not repeat page one when nothing has changed. An edit carries the version the owner last saw and is rejected if stale.

## High-level design

### Which spatial index?

| | Geohash | Quadtree | R-tree (PostGIS) |
|---|---|---|---|
| Idea | A point becomes a string, nearby points often share a prefix | Split a square into four where it is crowded | Nested bounding boxes |
| Updates | Move one entry | Split and merge nodes | Database handles it |
| Dense areas | Same cell size everywhere | Adapts by itself | Adapts by itself |
| Choose it for | Points, sorted arrays, Redis | Very uneven density in your own memory | Polygons and modest query load |

**My advice:** geohash. It is a sortable key, so it works in an in-memory array, a plain B-tree index and Redis. Pick a quadtree if the interviewer pushes hard on density, and PostGIS if the load is small enough that you should not be building this at all.

> The mechanics of all three are in [Geospatial Indexing](/system-design/core-concepts/41-geospatial-indexing-geohash-quadtree-and-s2).

### Draw this

```board
group green Business search: search profiles queue db
group purple Friends nearby: gateway locs sweeper

client [0,0] white: Client | searches and pings
search [1,0] blue: Search servers | full geohash index | in memory
profiles [2,0] yellow: Profile cache | top 20 details
queue [1,1] purple: Change queue | keyed by business id
db [2,1] green: Business database | the truth
owner [3,1] white: Owner edits | listing service
gateway [0,2] blue: Friend gateway | holds the socket | checks visibility
locs [1,2] yellow: Redis geo | keys per geohash4 | expires in 15 s
sweeper [2,2] red: Sweeper | removes silent users

client -> search
search -> profiles
owner -> db
db ..> queue: CDC
queue ..> search: apply
client -> gateway: pings
gateway -> locs
sweeper !> locs
```

Start with the database and one search server holding the index. Add copies for load, then the change stream to keep the copies fresh. Draw the friend path last, clearly separate.

### One search, end to end

1. The phone sends its position, a 2 km radius and "restaurant". The request reaches any search server in the nearest region.
2. The server picks a geohash length for that radius and lists every cell the circle touches.
3. For each cell it binary searches the restaurant array for that prefix and scans the matching entries.
4. It computes the true distance to each candidate and drops those outside the circle.
5. It scores the rest and keeps the best 20 in a small heap.
6. It loads the 20 profiles from its own cache, then Redis, then the database.
7. It returns the results with a cursor for the next page.

## Deep dives

### Why do places at the edge go missing?

**The obvious approach** searches the user's own cell. Two points a few metres apart can sit on different sides of a cell boundary, and their hashes can differ from the first characters, so the place across the street vanishes.

The usual fix is "the home cell plus its 8 neighbours". That is **only correct when the radius is no larger than the shorter side of a cell**. Take a 5 km search at San Francisco's latitude. A 5-character cell is about 3.9 km wide and 4.9 km tall, so one ring of neighbours can fall short of the circle.

| Length | Cell size at the equator | Fits a radius up to |
|---|---|---|
| 4 | about 39 × 19.5 km | 19 km |
| 5 | about 4.9 × 4.9 km | 4.9 km, less away from the equator |
| 6 | about 1.2 × 0.6 km | 0.6 km |

You could drop to length 4, which fetches far too much. **Instead, compute the exact set of cells that intersect the circle**:

```
cells = cells_covering(centre, radius, length = 5)    # at most 16 for 5 km here
for cell in cells:
    for e in entries[category].range(prefix = cell):
        d = haversine(centre, e)
        if d <= radius: top20.offer(score(d, e), e)
```

The distance check trims the corners, which is where most candidates outside the circle come from. Neighbouring cells often form one continuous key range, so you can merge them into fewer scans.

**What fails next:** the maths near the edges of the map. Longitude wraps at 180 degrees, so the covering set must continue on the other side, or places near that line vanish. Cells also become narrow towards the poles, which raises the cell count for the same radius.

### How do you rank without scoring the whole city?

Retrieve, then rank. Assume 50 businesses per km² and 15% restaurants. The 16 cells cover about 300 km², so you fetch about 2,300 restaurants, and about 590 are inside the 5 km circle. Scoring 590 items in memory takes well under a millisecond.

Score on a mix such as:

```
score = w1 * (1 - distance / radius)
      + w2 * (rating_sum + prior) / (rating_count + prior_count)
      + w3 * log(1 + recent_views)
```

The prior stops one five-star review from outranking a place with 4.7 from two thousand people. Load full profiles only for the 20 winners.

**The trap:** taking the nearest 100 first and ranking those. A superb place 500 metres away disappears behind 100 average ones next door.

**Text search** such as "ramen" filters the candidates against names and tags held in memory. That is fine for simple matching. Once you need stemming, typos and relevance across long text, hand the query to a search engine that supports geo filters.

**What fails next:** a 50 km radius in a dense region returns hundreds of thousands of candidates. Cap the radius, or for large ones use a coarser index that holds only the most popular places per cell.

### How does an owner's edit reach every server?

The edit commits to the database. A change data capture tool reads the database log and publishes to a queue keyed by business id, so changes to one business stay in order.

```board
title: From an edit to every copy
db [0,0] green: Database commit | business.version + 1
queue [1,0] purple: Change queue | keyed by business id
s1 [2,0] blue: Search server A | own consumer group
s2 [2,1] blue: Search server B | own consumer group
cache [1,1] red: Cache invalidator | deletes biz:{id}

db ..> queue
queue -> s1
queue -> s2
queue ..> cache
```

Give **each search server its own consumer group**. In a shared group the queue splits events among members, and every replica ends up with a different fraction of the changes. That is a lovely bug to mention.

**Applying a change is the subtle part.** Inserting into the middle of one sorted 6.4 GB array shifts gigabytes of memory, and 12 edits a second cannot afford that. Keep a large sorted array that never changes, plus a small sorted delta of new entries and a set of removed ids. A search reads both and skips removed ids. A move is one removal and one insert. Merge the delta into a new array in the background and swap a pointer. Splitting the array into blocks, like a B-tree, works too.

Small errors accumulate, so rebuild nightly: snapshot at a known log position, replay what followed, verify counts and sample queries, then swap. A new server starts the same way, from the latest snapshot plus the log.

**What fails next:** one server's consumer falls behind and serves old data while its neighbours are current. Track the lag per server and take it out of the load balancer beyond 30 seconds.

> This is a derived view of an authoritative store. See [Derived Views](/system-design/playbooks/ordered-facts-and-derived-views).

### What changes for moving friends?

Positions are overwritten constantly and only matter for seconds. A database index would do 2.5 million updates a second to keep history nobody reads. Use Redis geo sets, one per 4-character geohash prefix (a metro-sized cell), plus a sorted set of expiry times beside each.

One script writes both, so a position never exists without an expiry:

```
-- KEYS[1] = geo:{9q8y}   KEYS[2] = geo_expiry:{9q8y}
redis.call('GEOADD', KEYS[1], lng, lat, userId)
redis.call('ZADD',   KEYS[2], now + 15, userId)
```

The sweeper reads members of the expiry set with a score in the past and removes them from both sets, in one script too, so a ping that lands in between is not deleted. At about 50,000 writes a second per primary, 2.5 million needs around 50 primaries.

- **Crossing into a new prefix:** add to the new one before removing from the old, and ignore duplicates on read. Losing sight of a friend is worse than seeing them twice.
- **Silence:** 15 seconds is three missed pings. Check expiry when reading, so a stalled sweeper cannot show ghosts.
- **Query:** search the few prefix keys covering the circle and intersect with the friend list held in the gateway.

**The trap:** asking Redis for the nearest 500 before intersecting. In a crowded city those are 500 strangers, and your friend is dropped. Either fetch the whole radius, or, when the crowd is far bigger than the friend list, ask for the friends by id with `GEOPOS` and `ZMSCORE` and compute distance yourself. That costs work in proportion to friends, not to the city.

Be careful with freshness. A 4-second ping and a 4-second viewer refresh can add up to about 8 seconds. If you promise 5, say you measure from when the gateway receives the ping, or push updates instead of polling.

> The push side is covered in [Real-Time Updates](/system-design/playbooks/live-state-delivery) and [Redis Patterns](/system-design/core-concepts/13-redis-patterns-for-interview-systems).

### Who is allowed to see where you are?

**The obvious approach** sends friends' coordinates to the phone and lets the app decide what to draw. Anyone who reads the network traffic then has exact positions.

Do it on the server. The gateway keeps the list of people who have agreed to share with this user, checks it on every response and sends only a rounded distance or a coarse zone, never coordinates. When someone stops sharing or blocks a friend, publish an event so that gateways drop their cached rule within seconds, and delete the position on disconnect.

**Rounding alone is not enough.** Someone who reports three false positions of their own and reads "1.2 km away" from each can intersect the circles and find you. So rate limit queries, reject viewer movement faster than is physically possible, round more coarsely at short range and let users share only a neighbourhood.

**What fails next:** a stale rule cache shows a blocked user your position. Give cached rules a short expiry as a backstop, and when the rule cannot be loaded, show nothing.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Search server dies | A retried request | Others hold the same index, a new one loads a snapshot |
| Change stream stalls | Old listings for a while | Alert on lag, replay from the stored offset |
| Database primary dies | Edits pause, search works | Promote a replica, search never depended on it |
| Profile cache lost | Slower results | Refill from the database with one request per key |
| Friend Redis shard lost | Some friends vanish briefly | The next pings rebuild it within 4 seconds |
| Gateway dies | Sockets reconnect | Clients retry after a random delay and resend position |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Geohash | One simple sortable key | Fixed cell sizes in dense areas |
| Full index copy on every server | No scatter-gather | CPU cost grows with each replica |
| Change stream plus nightly rebuild | Fresh copies with drift removed | A pipeline and a rebuild job |
| Separate friend store | Search is untouched by ping traffic | A second system to run |
| Rounded distances | Better privacy | A less precise product |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Query the database for lat and lng between bounds" | An in-memory spatial index, with the database as truth |
| "Search the cell and its neighbours" | Only if the radius fits the cell, otherwise cover the circle |
| "Shard businesses by geohash" | 6.4 GB fits everywhere, so replicate and avoid scatter-gather |
| "Friends and businesses share one index" | Their write rates differ about 200,000 times |
| "Show the friend's location on a map" | Say what precision is shared, with whom and for how long |

**How deep to go:** one to two years of experience, a correct geohash search with edges handled is strong. Senior candidates should separate the two workloads and discuss dense cities and privacy without prompting.

## 60-second recall

- **Businesses:** 6.4 GB geohash index, full copy per server, scale on CPU.
- **Search:** cover the circle, exact distance, score, top 20, then details.
- **Freshness:** database log to queue, one consumer group per server, nightly rebuild.
- **Updates:** frozen sorted array plus a small delta and removals.
- **Friends:** Redis geo by prefix, 15-second expiry, intersect before any limit.
- **Privacy:** rounded distance, visibility rules, rate limits.
- **Line to remember:** static and moving data need different systems.

:::depth Senior | The quadtree alternative | It gives dense neighbourhoods small cells, and you pay for that in tree maintenance.
Split a node into four once it holds more than, say, 100 businesses. A city centre ends up many levels deep and a desert stays one large leaf, so each query touches a predictable number of candidates.

The size is modest. 200 million businesses at about 100 per leaf is around 2 million leaves, plus a third again for inner nodes. The tree structure costs far less memory than the business entries themselves.

The costs are operational. The tree lives in memory and must be built at startup on every server, which takes minutes for 200 million points. Live updates need splits and merges, and readers must not see a half-split node, so you need locks or copy-on-write. A radius search walks every node that intersects the circle instead of doing a few range scans. Nothing outside your process understands it, while a geohash string works in MySQL and Redis too.

Geohash handles density more crudely, by picking a longer prefix in busy places. You can get part of the quadtree's benefit by storing how many entries each prefix holds and choosing the query length from that count.
:::

:::depth Senior | A stadium empties into one Redis key | Geographic keys are hot exactly when the feature is most used.
A crowd of 80,000 pinging every 4 seconds is 20,000 writes a second from one place, all on one metro prefix, on top of the rest of the city. Queries for that key also get slower as it grows.

Split the hot key into its 32 children, one character longer, each on its own slot, add read replicas for queries, and ask clients in that area to ping every 10 seconds, which cuts the crowd's writes to 8,000 a second.

Splitting means readers search several child keys and merge the results, so keep a small map that says which prefixes are split. Raise the expiry along with the ping interval, say to 30 seconds, or people flicker in and out between pings. During the changeover, write to both layouts and switch readers afterwards, so that nobody disappears.

Decide the trigger in advance, such as members in a key or CPU on its shard, and split before a scheduled event rather than during it.
:::

:::depth Senior | When the region no longer fits one server | Partition by geography only when memory or update volume forces it.
Names, tags, opening hours and many attributes can push the index from 6.4 GB to many times that. Then split by continent or country first, because a query rarely crosses one. Each regional fleet still holds a full copy of its region, so queries stay single-server.

Sharding further by cell prefix brings back two problems. Border queries fan out to several shards, so tail latency becomes that of the slowest. And city shards run hot while rural ones sit idle, so you end up moving prefix ranges around by hand.

If you must, shard by ranges of prefixes chosen from measured load, not by hashing, which would scatter neighbours and make every query touch every shard.

A search engine with geo filtering is a reasonable choice once text ranking matters as much as distance. It shards for you, at the price of scatter-gather on every query and a cluster to operate.
:::

:::depth Staff | Ten times more people sharing | The cheapest write to scale is the one you never send.
100 million people at 4-second pings is 25 million writes a second, or about 500 primaries at 50,000 writes each. Cut the rate before adding machines.

Skip the position update when a user has moved less than about 20 metres, and send only a keep-alive as expiry approaches, which can be far less often if you lengthen the expiry for stationary users. Ping slowly when no friend has the map open, since nobody can see the result, and speed up when someone subscribes. Most people are stationary and unwatched most of the time, so the saving is large.

Then reconsider the query side. Instead of each viewer polling every area, push a friend's new position to the gateways of friends who are watching, using a channel per user. Work now scales with watched friendships, not with the crowd.

Keep each user's live position in the region where they are now. A viewer on another continent then needs a cross-region subscription, and the privacy rules of both places apply. Decide which wins before the first case arrives.
:::

:::depth Senior | Keeping ratings right | A rating shown in search is a derived number that can drift.
Computing the average from all reviews on every search is out of the question, so the business row holds `rating_sum` and `rating_count`. Insert the review and update both totals in one transaction:

`UPDATE business SET rating_sum = rating_sum + 4, rating_count = rating_count + 1 WHERE id = ?`

The unique key on `(business_id, user_id)` means a retried submit fails instead of counting twice. An edited review changes the sum by the difference and leaves the count alone. A deleted review subtracts, only if the delete actually removed a row.

A very popular business makes that one row contended. Then record reviews only and let a consumer of the change stream update totals in batches every few seconds. Ratings lag slightly, which nobody will notice.

The new total reaches search servers through the same change stream as any edit. Run a periodic job that recomputes totals from the reviews and repairs differences, because a counter that is only ever incremented will eventually be wrong after some bug or manual fix.
:::
