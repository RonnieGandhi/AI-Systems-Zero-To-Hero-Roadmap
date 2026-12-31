The writes here are tiny, so reaching for a giant NoSQL cluster is the wrong reflex. The interest is in finding places fast, stopping people checking in from their sofa, and keeping a "mayor" title correct over a moving 60-day window.

> **The answer in 30 seconds.** Verify each check-in and save it in PostgreSQL. Publish it through change data capture to Kafka, where separate consumers update friend feeds, mayors and trending places. Search venues in Elasticsearch, fed from the same database. Cache derived results in Redis.

## Functional requirements

1. Check in at a venue you are near, with a message, photo and visibility setting.
2. Search nearby venues by text, category and rating, and read venue pages with tips.
3. Get personalised and trending places around you.
4. See friends' check-ins, and hold the title of mayor at places you visit most.

**Out of scope:** payments, bookings, turn-by-turn directions and messaging.

**Ask before designing:** how exactly is the mayor decided, how much does cheating matter, and how fresh must a new venue be in search?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Latency | Check-in and search under 200 ms at p99, recommendations under 500 ms | Indexed search, precomputed signals |
| Correctness | A retried check-in counts once | A unique request key in the database |
| Side effects | Feeds and mayors update within 5 seconds | Asynchronous consumers |
| Integrity | Obvious location spoofing is blocked | Server-side checks |
| Privacy | Hidden check-ins never leak into any view | Visibility checked on every read |
| Availability | 99.99% | Search and recommendations can fall back |

## Capacity estimates

Take 100 million venues, 15 million daily users and 10 million check-ins a day.

| Estimate | Working | So what |
|---|---|---|
| Check-ins | 10M / 86,400 = 115 per second, 500 at peak | One PostgreSQL primary is enough |
| Searches | 10,000 per second, plus 5,000 recommendations | About 130 reads for every write, so build for reads |
| Check-in storage | 10M × 500 bytes = 5 GB a day, 1.8 TB a year | Partition the table by month and archive old ones |
| Venues | 100M × 2 KB = 200 GB | A sharded search index |
| Visit days kept | Up to 10M a day × 60 = 600M rows | One indexed table, old days dropped |

Say this aloud: **writes are small and need to be right, reads are big and can be a few seconds old.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Venue | Name, location, category, hours, rating, version | ID, spatial index in PostGIS |
| Check-in | User, venue, time, message, visibility, verdict | User and time, venue and time |
| Visit day | One row per user, venue and date | `(venue_id, user_id, day)` |
| Mayorship | Current mayor and their day count | `venue_id` |
| Tip | A short note on a venue | `(venue_id, time)` |
| Feed | Recent friend check-in IDs, derived | `user_id` in Redis |

```
PostgreSQL (the truth)
  venues        PK id            geog (GiST), name, category, hours, version
  checkins      partitioned by month
                INDEX (user_id, created_at), INDEX (venue_id, created_at)
  checkin_keys  PK (user_id, client_checkin_id)  -> checkin_id   unpartitioned
  visit_days    PK (venue_id, user_id, day)
  mayorships    PK venue_id      user_id, days, since
```

The request key has its own unpartitioned table because PostgreSQL cannot enforce a unique constraint across partitions unless it includes the partition key. A retry an hour later at month end would otherwise slip into a new partition.

## API design

```
POST /v1/check-ins   { clientCheckinId, venueId, lat, lng, accuracy, visibility,
                       message, photoId }
GET  /v1/venues/search?lat=&lng=&q=&category=&cursor=
GET  /v1/venues/{id}
GET  /v1/explore?lat=&lng=
GET  /v1/feed?cursor=
```

A check-in returns `201` once saved. It does not promise the feed or mayorship has updated. On a timeout, resend with the same `clientCheckinId` and get the original result.

## High-level design

### What answers "coffee near me"?

| | PostGIS only | PostgreSQL plus Elasticsearch |
|---|---|---|
| Systems to run | One | Two, with a sync between them |
| Location plus fuzzy text plus ranking | Possible, gets awkward | What it is built for |
| Freshness | Immediate | A second or so behind |
| Choose it for | One city or modest traffic | Thousands of searches per second |

**My advice:** PostgreSQL with PostGIS is the truth, and Elasticsearch is a copy for search. A new venue appearing a second late harms nobody. Keep a rate-limited PostGIS query as the fallback.

> See [Geospatial Indexing](/system-design/core-concepts/41-geospatial-indexing-geohash-quadtree-and-s2) and [Elasticsearch](/system-design/technologies/elasticsearch-for-retrieval).

### Draw this

```board
group green Check-in: app ci pg
group blue Discovery: search es redis

app [0,0] white: Mobile app | retries with same ID
ci [1,0] blue: Check-in service | distance, speed, rate
pg [2,0] green: PostgreSQL + PostGIS | venues, check-ins | visit days, mayors
jobs [3,0] white: Nightly jobs | expire old visits | merge duplicate venues
search [0,1] blue: Search and explore | rank and filter
es [1,1] yellow: Elasticsearch | venues by place and text
kafka [2,1] purple: CDC + Kafka | committed changes
redis [0,2] yellow: Redis | feeds, trending | cached suggestions
workers [2,2] blue: Consumers | feed, mayor, trending | mayor is saved in PostgreSQL

app -> ci
app -> search
ci -> pg
jobs -> pg
pg ..> kafka
kafka ..> es
search -> es
search -> redis
kafka ..> workers
workers -> redis
```

Build it in this order:

1. **One database:** venues, check-ins and a nearby query.
2. **Search gets slow:** copy venues into Elasticsearch.
3. **Check-ins do too much:** move side effects behind Kafka.
4. **Discovery:** trending and personalised ranking.

### One check-in, end to end

1. Dev opens the app at a café. Search returns nearby venues from Elasticsearch.
2. He taps check in. The app sends the venue, his position and a new `clientCheckinId`.
3. The service checks distance, speed and rate, then commits the check-in and its key in one transaction.
4. It replies 201. Change data capture reads the commit and publishes it to Kafka.
5. The feed consumer adds the check-in ID to each friend's feed.
6. The mayor consumer records today's visit and finds Dev now has more days than the holder.
7. The trending consumer counts him once for that café this hour.

## Deep dives

### What happens when someone checks in?

**The obvious approach** saves the row, then updates the feed, mayor and trending before replying. **It breaks** the latency target for anyone with many friends, and a crash halfway leaves some updated and others not.

**Instead**, do only what must be right now:

1. Is the point within about 200 m of the venue, allowing for the reported GPS accuracy?
2. Is the implied speed since the last check-in possible? Two cities ten minutes apart is not.
3. Is the user under the limit, say 20 an hour?

```
BEGIN;
INSERT INTO checkin_keys (user_id, client_checkin_id, checkin_id)
  VALUES (...) ON CONFLICT DO NOTHING;
-- no row inserted: return the earlier result
INSERT INTO checkins (...) VALUES (...);
COMMIT;
```

The distance check is one spatial query, `ST_DWithin(venue.geog, :point, 200 + :accuracy)`, with a cap on how much accuracy can widen it. A phone that claims to be accurate to 5 km should not be able to check in anywhere in town. The rate limit lives in Redis. If Redis is down, let check-ins through and score them later.

A photo is uploaded straight to object storage before the check-in, and the request carries only its ID. A large upload never holds the transaction open.

GPS is weak indoors and easy to fake, so no check is proof. Reject the impossible. Accept the doubtful but **flag** it, so it earns no points and can be appealed.

Change data capture reads the database's log, so a committed check-in gets its event, and a rolled-back one never produces one. The exception is a primary failover, which can lose the capture position unless the replication slot is kept on the standby (PostgreSQL 17 can do this). Without that, republish recent rows after a failover.

**What fails next:** the capture process stops. The database keeps the log it has not yet read, and the disk on your primary slowly fills. Alert on that lag, and set a limit with a plan to resync. Consumers may also see an event twice, so each update must be safe to repeat. See [ordered facts and derived views](/system-design/playbooks/ordered-facts-and-derived-views).

### How do you decide who is mayor?

The mayor has visited on the **most days in the last 60**. Counting days, not check-ins, stops someone tapping twenty times.

**The obvious approach** is a Redis sorted set with `ZINCRBY` on each check-in. **It breaks** because a counter that only goes up never forgets. A regular who moved away a year ago stays mayor forever.

```diagram
        <---------------- last 60 days ---------------->
  Asha  x x x x x x . . . . . . . . . . . . . . . . . .    6 days, fading
  Ben   . . . . . . . . . . . . . . . . . x x . x x x x    6 days, recent
        ^ leaves the window tomorrow: Asha drops to 5 without doing anything
```

**Instead**, keep the facts and count them:

```
BEGIN;
INSERT INTO mayorships (venue_id) VALUES (:v) ON CONFLICT DO NOTHING;
SELECT * FROM mayorships WHERE venue_id = :v FOR UPDATE;
INSERT INTO visit_days VALUES (:v, :u, :today) ON CONFLICT DO NOTHING;
SELECT user_id, count(*) FROM visit_days
 WHERE venue_id = :v AND user_id IN (:u, :holder) AND day > :today - 60
 GROUP BY user_id;
-- replace the holder only if the challenger has strictly more
COMMIT;
```

Each count reads at most 60 index entries. The lock stops two challengers both winning, and it is held only for this small transaction. If the mayor changes, the same transaction writes an outbox row, so the "you are the mayor" notification goes out only after the change has committed. Ties go to the holder, so no tie-break score is needed. `today` is the date at the venue, not in UTC.

**What fails next:** days expire when nobody is checking in. A nightly job takes the venues whose visits just left the window and recounts their leaders. At this write rate PostgreSQL handles it, and Redis is only a cache. See [making updates safe](/system-design/playbooks/safe-commands-and-exclusive-state).

### How do you search venues quickly?

**The obvious approach** filters by latitude and longitude in SQL and matches names with `LIKE`. **It breaks** on typos, on ranking and at 10,000 searches a second.

**Instead**, send one query to the search index:

```
filter:  geo_distance <= 2 km, category = coffee, open now
match:   "blue botle" against name and tags, with typo tolerance
rank:    text score, then nearer, better rated, more visited
```

Change data capture also feeds venue changes into the index. Send each with the venue's version, and have the index reject older ones, so a replay cannot roll a venue back. Popularity counts change constantly, so update them in periodic batches instead of on every check-in.

Page results with `search_after` on the sort values, not with a large offset, which makes every shard collect and throw away the earlier pages. Venue pages and tips are read from a cache in front of PostgreSQL, since a popular place is opened far more often than it changes.

A brand new venue is the one case where the delay shows. Return it to its creator directly from the create call, so they can check in without waiting for the index.

**What fails next:** the index is down. Serve a plain PostGIS radius query from a replica, with no fuzzy matching and a strict rate limit.

### How do friends see the check-in?

**The obvious approach** builds the feed on each read from all friends' check-ins. With hundreds of friends that is a wide query on every app open.

**Instead**, push IDs as check-ins happen: `ZADD feed:{friend} time checkinId`, then trim to a few hundred. A repeated event changes nothing. With about 100 friends each, 115 check-ins a second become roughly 12,000 small writes, which is easy.

Check friendship and visibility again **when reading**, because someone may have unfriended or hidden the check-in since. For accounts with a huge following, do not push. Merge their recent check-ins at read time.

**What fails next:** Redis loses a feed. Rebuild it from friends' recent check-ins in PostgreSQL on the next read.

### How do you find trending and recommended places?

**The obvious approach** to trending keeps one counter per venue. **It breaks** because an all-time total ranks old favourites, not what is busy now.

**Instead**, count per area in 5 minute buckets and add up the last hour:

```
if SADD seen:{cell}:{venue}:{hour} user == 1:
    ZINCRBY trend:{cell}:{bucket} 1 venue
score = last_hour_count / (usual_for_this_hour + 5)
```

Both keys carry an expiry of a few hours. The `{cell}` tag keeps one area's buckets on one shard, so they can be combined in a single command. Old buckets expire, so places cool off on their own. Counting each person once per venue per hour stops one fan inflating a place, and dividing by the usual level stops the airport winning every time. The added 5 stops a venue with one visit and no history from topping the list.

Recommendations run in two stages. **Candidates:** a few hundred open venues nearby from search, plus places friends liked. **Ranking:** score them by your history, taste similarity, friends, distance and time of day. A batch job learns taste vectors overnight, and results are cached by user and map area for a few minutes.

New users get what is popular nearby. Reserve a few slots for places unlike your history, or suggestions narrow forever.

**What fails next:** ranking is slow or down. Serve the cached list, then popularity alone. See [retrieval and ranking](/system-design/playbooks/retrieval-and-ranking).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Reply lost | The app retries | The request key returns the first result |
| Kafka down | Feeds and mayors lag | Capture resumes from the database log |
| Consumer replays | Nothing | Set-based feeds, unique visit days |
| Database primary dies | Check-ins pause briefly | Promote a synchronous replica, fence the old one |
| Trending key is hot | Slow explore in one city | Cache the area's result for a few seconds |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| PostgreSQL as truth | Transactions and simple constraints | Sharding work if writes grow a lot |
| Separate search index | Fast, rich search | A sync to watch, slightly stale |
| Side effects after commit | Quick check-ins | Mayor and feed lag |
| Push feeds | Cheap reads | Wasted writes for inactive friends |
| Strict location checks | Less cheating | Honest indoor users rejected |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Cassandra, because it scales" | 115 writes a second fits one database |
| "`ZINCRBY` picks the mayor" | A 60 day window must also subtract |
| "Trust the phone's location" | Check distance and speed, flag doubtful ones |
| "Update everything, then reply" | Save, reply, then fan out |
| "Elasticsearch stores the venues" | It is a copy that can be rebuilt |

**How deep to go:** with one to two years of experience, a clean check-in path and geo search with a sensible database choice are strong. Senior candidates raise the moving mayor window, spoofing and feed privacy unprompted.

## 60-second recall

- **Truth:** PostgreSQL with PostGIS.
- **Search:** Elasticsearch copy, fed by CDC with versions.
- **Check-in:** verify, save, reply, then events.
- **Mayor:** most visit days in 60, ties to the holder.
- **Feed:** push IDs, check visibility on read.
- **Trending:** time buckets, distinct people, compared with usual.
- **Numbers:** 115 writes against 15,000 reads a second.

:::depth Senior | One café, three listings | Duplicate venues split check-ins, tips and the mayorship.
People add the same place with different spellings. Compare only venues in nearby cells, say within 50 metres, then score name similarity, address, phone and category. Merge automatically only when very sure, and queue the rest for review.

Pick one canonical ID and keep the old IDs pointing to it, so links and late check-ins still work. Merging must combine visit days (the unique key removes double days), recount the mayor and update the search index. Keep enough history to undo, because two branches of a chain next door look exactly like a duplicate.

For example, "Blue Cup" and "Blue Cup Coffee", 20 metres apart with the same phone number, is a safe automatic merge. The same names 40 metres apart with different street numbers go to review. A wrong merge costs more than a duplicate, so set the automatic threshold high.
:::

:::depth Senior | Judging a doubtful check-in | One signal rejects honest people, so combine them.
A basement bar gives a fix that is 400 metres out. A hard distance rule rejects a real customer, while a spoofing app passes it with perfect coordinates.

Score several signals: distance against reported accuracy, implied speed, wifi or cell hints, device integrity checks, and patterns such as an account that checks in at exactly the venue's pin every time. Real positions are never that precise.

Reject only the impossible. For the rest, store a verdict with the check-in. A flagged one still appears in the user's history but earns no visit day, and a later review can flip it, after which the mayorship is recounted. Keeping the verdict also lets you improve the rules and rescore old data.

Tell the user the outcome honestly without explaining the rule. "Checked in, but it will not count towards the mayorship" is enough. Listing which signal failed teaches a cheater what to fix next.
:::

:::depth Senior | Search and database drifting apart | The copy will eventually be wrong, so plan the repair.
Change events can be delayed or rejected by the index, for example after a mapping change. Watch the age of the newest indexed change, not only consumer lag, and send rejected documents somewhere you will look.

To rebuild, fill a new index from a database snapshot, apply the changes that happened meanwhile, then switch an alias. Versions make the overlap safe, because an older document cannot replace a newer one.

Compare a sample of venues between the two now and then. A count that matches can still hide stale fields. Deletions deserve special care, since a lost delete leaves a closed venue searchable.

For example, a mapping change rejects every venue with opening hours. Consumer lag stays at zero, because the events were read, while thousands of venues quietly stop updating. Only a count of rejected documents or a freshness check would show it.
:::

:::depth Staff | Location history is sensitive data | It shows home, work and habits.
Store precise device coordinates only as long as fraud checks need them, and keep the venue ID as the long-term record. Offer off-the-grid check-ins that count for you and appear to nobody, including trending if small numbers could identify someone.

Taste vectors learned from visits are still personal data: do not treat them as anonymous. Deleting an account must remove check-ins, visit days, feeds, vectors and caches, then recount the mayorships it held. Delay or blur "who is here now" so it cannot be used to follow a person.

Retention is a design decision, not a cleanup task. Partitioning precise coordinates by day in their own table lets you drop a day in one operation after, say, 90 days, while check-ins and visit days stay. Say the number you chose and why the fraud checks need that long.
:::

:::depth Staff | When one database is no longer enough | Split by what the queries need.
First add read replicas and partition check-ins by month, moving old months to cheap storage. Venue reads already go to search and caches.

If writes grow many times over, shard check-ins by `user_id`, which keeps a user's history and retry key in one place. Venue-centred data such as visit days and mayorships is then a different partitioning, built from events keyed by venue. You lose one transaction across both, so consumers must be replayable and a reconciliation job must be able to rebuild mayors from the check-ins. See [sharding](/system-design/core-concepts/09-sharding-and-partitioning).

Say the number that would make you do it. At 500 writes a second at peak you have a lot of headroom. Measure the primary's write load and replica lag, and start planning when you are past about half of what you have tested.
:::
