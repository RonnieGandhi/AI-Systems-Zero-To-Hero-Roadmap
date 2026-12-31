Two people like each other within the same second, on two different servers. Each server checks for the other's like, finds nothing, and saves its own. Both wanted a match and neither gets one. Add the fact that your candidates must be nearby and unseen, and you have the whole problem.

> **The answer in 30 seconds.** Build each user's stack of cards ahead of time from a location index, and keep it in Redis. Save every swipe durably first. For a right swipe, check for the return like in one atomic step keyed by the *pair* of users. A unique constraint on that pair makes exactly one match row, and an outbox sends the notification.

## Functional requirements

1. Show nearby people where each side fits the other's preferences.
2. Record left and right swipes, with undo.
3. Create a match when two people like each other.
4. Support block, Super Like and Boost.

**Out of scope:** chat. A match simply grants permission to chat, and [the chat system](/system-design/problems/07-real-time-chat) is its own design.

**Ask before designing:** how large can the search radius be, must a match appear instantly, and can a swipe be undone?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Card load | Under 200 ms at p99 | Stacks built ahead |
| Swipe | Saved under 50 ms at p99 | Partitioned writes |
| Match | Confirmed under 100 ms, never missed or doubled | Atomic check, unique pair |
| Peak | 100,000 swipes a second | A store that scales out |
| Privacy | Exact position never leaves the server | Snapped, rounded distance |

## Capacity estimates

Take 25 million daily users.

| Estimate | Working | So what |
|---|---|---|
| Swipes | 2B a day ≈ 23,000 a second | Partitioned storage |
| Swipe storage | 2B × 100 bytes = 200 GB a day, before copies | A sharded store |
| Matches | 30M a day ≈ 350 a second | A transaction is affordable |
| Stack builds | 2B ÷ 200 cards = 10M a day ≈ 120 a second | Building ahead is cheap |
| Positions | 25M × 100 bytes = 2.5 GB | The location index fits in memory |

**Swipes are heavy and matches are rare**, so spend your transaction on the match. Building stacks ahead also beats running a location search on every swipe.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| User | Profile, preferences, position | `user_id` |
| Swipe | Action, request key, undone time | `(swiper_id, target_id)`, sharded by swiper |
| Match | The two users and a time | Unique `(lower_id, higher_id)` |
| Outbox | A notification still to send | Written with the match |
| Card stack | 200 candidate IDs | `deck:{user_id}` in Redis |
| Map cell | Positions of users in one area | Cell ID, a Redis geo set |

```
SQL, sharded (the truth)
  swipes   PRIMARY KEY (swiper_id, target_id)
           action, undone_at, request_id, request_hash
           UNIQUE (swiper_id, request_id)
  matches  UNIQUE (lower_id, higher_id), created_at      sharded by lower_id
  outbox   (event_type, match key) unique                same shard as matches

Redis (rebuildable)
  geo:<cell>          positions of users in that cell
  deck:{user}         list of candidate IDs
  seen:{user}         Bloom filter of swiped IDs
  match_pair:{lo:hi}  each side: liked or undone
```

## API design

```
GET  /v1/deck?limit=20
POST /v1/swipes       Idempotency-Key, {target_id, action}
                      -> {matched}
POST /v1/swipes/undo  Idempotency-Key
GET  /v1/matches?cursor=
PUT  /v1/me/location
PUT  /v1/me/blocks/{target_id}
POST /v1/me/boosts    Idempotency-Key
```

A retry with the same key returns the first result, and the same key with a different body is rejected. Once a match exists, taking it back is an unmatch, not an undo.

## High-level design

### How is a match detected?

| | Read, then write | Atomic script on a pair key | Write, then read |
|---|---|---|---|
| Two likes at once | Can miss the match | One of them sees both | At least one sees the other |
| Where it runs | Anywhere | Redis | The database primary |
| If the cache is lost | Not relevant | Needs repair from stored swipes | Nothing to repair |
| Verdict | A bug | Fastest | Simplest |

**My advice:** save the swipe first, then run the script on `match_pair:{lower_id:higher_id}`. It sets your side and returns whether the other side is already set. Sorting the two IDs gives both users the same key.

The database stays the judge. If the pair key is missing, you cannot tell "they never liked you" from "Redis forgot". So read the reverse swipe from the database when the key is new. If that read is cheap enough for you, drop Redis and use the third column.

> The general technique is in [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state).

### Draw this

```board
group blue Cards: deck cache builder
group green Match path: swipe pair swipes matches

app [0,0] white: App | sees distance, never | coordinates
deck [1,0] white: Deck service | reads the stack
cache [2,0] yellow: Card stacks (Redis) | 200 cards per user
builder [3,0] blue: Stack builder | filters both ways | ranks, keeps 200
swipe [1,1] white: Swipe service | checks block and status
pair [2,1] yellow: Pair check (Redis) | one script per | lower:higher ID
geo [3,1] yellow: Location index | one geo set per cell | fed by location updates
swipes [1,2] yellow: Swipes (truth) | sharded by swiper
matches [2,2] green: Matches + outbox | unique ordered pair | one transaction
push [3,2] blue: Notifier | skips repeats
repair [2,3] red: Repair job | two likes, no match

app -> deck: cards
deck -> cache: pop
builder -> cache: fill
builder -> geo: near
app -> swipe: swipe
swipe -> swipes: save
swipe -> pair: then
swipe -> matches: match
matches ..> push
swipes ..> repair
repair !> matches: create
```

Build it in this order:

1. **One database:** save the swipe, then look for the reverse swipe.
2. **Two likes at once:** make the check atomic per pair, with a unique match row and an outbox.
3. **Slow cards:** precompute a stack for each user.
4. **Nearby:** index positions by map cell and filter out people already seen.
5. **Crashes:** add the repair job.

### One match, end to end

1. Asha opens the app. The deck service pops 20 IDs from her stack and drops anyone who has since blocked her or left.
2. She swipes right on Ravi. The swipe service saves the swipe under her request key.
3. The pair script marks her side. Ravi's side is empty, so the answer is `matched: false`.
4. An hour later Ravi swipes right. His swipe is saved and the script now sees both sides.
5. One transaction inserts the match and an outbox row.
6. Ravi's response says `matched: true`. A relay reads the outbox and notifies Asha.

## Deep dives

### What happens on a right swipe?

**The obvious approach** reads the other person's like, then writes yours. Two requests can both read "nothing" before either writes, and the match is lost for good, because neither will ever swipe again.

**Instead**, save the swipe, then run one script that writes and reads together:

```
-- KEYS[1] = match_pair:{lo:hi}   ARGV: my side, other side
new   = not EXISTS KEYS[1]
HSET    KEYS[1] mySide "liked"
other = HGET KEYS[1] otherSide
EXPIRE  KEYS[1] 30 days
return {new, other}
```

Redis runs scripts one at a time, so for two simultaneous likes the second one sees the first. If `new` is true, also read the reverse swipe from the database. If both sides like each other, insert the match and the outbox row **in one transaction**. The unique pair means a second attempt finds the existing match.

```board
title: Right swipe
save [0,0] yellow: Save swipe | durable
pair [1,0] blue: Pair script | set mine, read theirs
one [1,1] white: Only one side | done
tx [2,0] green: Insert match | + outbox row
fix [2,1] red: Repair job

save -> pair
pair -> one: not yet
pair -> tx: both
tx !> fix: crash before
```

The swipe table also makes retries safe. It stores the request key and a hash of the body, so a repeated request returns the stored result and runs the pair check again, unless that swipe has since been undone. Skip it then, or a late retry turns "undone" back into "liked". Otherwise running the check twice is harmless, because setting your side to "liked" a second time changes nothing.

**What fails next:** the service dies between the script and the transaction. The client's retry, or a repair job that joins recent right swipes against matches, finds two likes and no match, and creates it. Because the insert is unique, running it twice is harmless. The notification may be sent twice, so the sender records what it has sent.

> The outbox is explained in [Microservices Patterns](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox).

### How do undo and block avoid a ghost match?

**The obvious approach** marks the swipe undone in the database. Meanwhile the other person's request has already read your like, and creates a match you believe you withdrew.

**Instead**, send undo through the same pair key, so the two are ordered. The first check reads the database, and the other two lines are one script:

```
if a match row exists:              return "too late"
if HGET pair otherSide == "liked": return "too late"
HSET pair mySide "undone"
```

Either your undo runs first, and their script sees "undone", or their like ran first, and you are told this is now a match, where the answer is unmatch. Keep the "undone" marker and do not delete the key. An absent key would send them to a database row you may not have updated yet. Then mark the stored swipe undone. The match transaction and the repair job both ignore undone swipes.

A **block** must hold at every step. Check it when serving cards, when accepting a swipe and when inserting a match, because a card can be an hour old. A block after a match removes the match and revokes chat.

**What fails next:** undo arrives after the pair key has expired. Allow undo only for the last swipe and only for a few minutes, which is far inside the key's life. Anything older is refused, and the user can block instead.

### How do you build the card stack?

**The obvious approach** queries the database for people within 50 km on every swipe. That is a location search and several filters 23,000 times a second.

**Instead**, put each position in a Redis geo set, one key per map cell, so a dense city does not sit on a single key. A builder queries every cell the search circle touches, then filters, cheapest test first:

1. Already swiped. Load your Bloom filter once and test candidates in memory.
2. Exact distance.
3. Preferences **in both directions**, from a small cached record per person. There is no point showing you someone whose settings exclude you.
4. Blocked, inactive or deleted.

```
if not SET build:{user} 1 NX EX 30: stop
ids  = union of GEOSEARCH over covering cells
ids  = ids - seenFilter
for batch in ids: load cached records, apply 2, 3, 4
deck:{user} = top 200 by score
```

It ranks the survivors, perhaps 10,000 in a dense city, and keeps 200. A per-user lock stops two workers building the same stack. Store a compact record per person in a cache, holding age, gender, preferences and last active time, so filtering never reads full profiles. Refill in the background below about 50 cards. An empty result widens the radius.

Cell size is a trade. Small cells mean many queries for a 50 km circle, and large cells mean one hot key holding a whole city. Start with cells roughly the size of a city district group and split the busy ones.

**What fails next:** you fly to London and the stack still shows New York. On a significant move, remove the old cell entry, add the new one and delete the stack.

> Cells and neighbours are explained in [Geospatial Indexing](/system-design/core-concepts/41-geospatial-indexing-geohash-quadtree-and-s2). Compare with a [proximity server](/system-design/problems/20-proximity-server).

### How do you remember who they have seen?

**The obvious approach** loads every past swipe and excludes it. At 80 swipes a day, one active user passes about 29,000 profiles a year, loaded again on each build.

**Instead**, keep a [Bloom filter](/system-design/core-concepts/26-bloom-filter). At 0.1% false positives it needs about 14 bits an entry, so roughly 50 KB for a year. A false positive hides someone you never saw, and nobody notices.

Add the ID when the swipe is saved. If the filter is lost, rebuild it from that user's swipe rows, which all sit on one shard. Until it is back, check candidates against the swipe table in one batched read.

**The trap:** using the filter to decide a **match** or an **undo**. Those use the exact history. A plain Bloom filter also cannot delete, so an undone card must be re-added to the stack from that history. A filter that fills past its design size gets much worse, so keep one per period and drop or rebuild old ones.

### How do you protect location?

Never send coordinates to the app, only a rounded distance.

Compute distance on the server and return a whole number of kilometres, with a floor such as "less than 2 km".

**The trap:** rounding alone is not enough. An attacker who fakes their own position can watch where "3 km" turns into "4 km" from three directions and locate someone. Snap stored positions to a grid of a few hundred metres **before** computing distance, and limit how often a position may jump.

Pick the snapped point deterministically, not with fresh random noise on each request. Random noise averages out if you ask often enough. A jump that implies an impossible speed is held back, and repeated jumps flag the account.

> See [Geospatial Indexing](/system-design/core-concepts/41-geospatial-indexing-geohash-quadtree-and-s2).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Crash after saving a swipe | A match appears late | Retry or repair job completes it |
| Redis pair key lost | Nothing | A new key triggers the database check |
| Card stacks lost | A slow first load | Rebuild on demand, limit concurrent builds |
| Location index lost | Fewer cards for a while | Reload positions from the user store |
| Notifier down | Late notifications | The outbox holds them |
| Swipe database shard down | Those users cannot swipe | Fail over to a synchronous replica |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Redis pair script | The fastest match confirmation | A repair path for lost keys |
| Stacks built ahead | Cards load at once | Stale cards, so recheck on every swipe |
| Bloom filter for seen people | Tiny memory per user | A few people are wrongly hidden |
| Snap, then round distance | Hard to pinpoint anyone | Distances are approximate |
| Capped Boost slots | Predictable, fair paid reach | Less to sell in busy areas |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Check if they liked me, then save" | Two concurrent swipes both miss. Make it atomic per pair |
| "Redis holds the swipes" | Save durably first, Redis is a shortcut |
| "Run a location query on every swipe" | Precompute a stack and refill it |
| "The Bloom filter tells us if they matched" | It can be wrong. Matches use exact data |
| "Show the most popular people first" | They get swamped and everyone else gets nothing |

**How deep to go:** with one to two years of experience, a precomputed stack, a location index and a correct mutual-match check are a strong answer. Senior candidates cover crashes mid-match, stale stacks and location privacy.

## 60-second recall

- **Match:** save first, check atomically by ordered pair, unique match row, outbox.
- **Undo:** same pair key, so it is ordered against their like.
- **Stack:** built ahead, 200 cards, filtered both ways.
- **Location:** one set per cell, query all cells the circle touches.
- **Seen:** Bloom filter as a hint, exact history as truth.
- **Privacy:** snap, then round.
- **Numbers:** 23K swipes a second, 100K peak, 350 matches a second.
- **Line to remember:** write before you look.

:::depth Senior | No script at all: write, then read | A short argument shows that a match cannot be missed.
Each side saves its own swipe, then reads the other's from the primary. Suppose A's read finds nothing. Then B's swipe was not yet committed at that moment. B reads only after its own commit, which is later still, and A committed before A read. So B sees A.

So at least one side detects the match. Sometimes both do, and the unique pair constraint keeps one row. It works across shards too, provided each read sees every write already confirmed on that shard. It breaks the moment you read from a lagging replica.
:::

:::depth Senior | Rank for a match, not a like | The goal needs two yeses.
Ordering by "how likely am I to like them" fills every stack with the same popular people. A better score multiplies two estimates: the chance you like them and the chance they like you back.

Older descriptions use a chess-style rating, where being liked by highly rated people raises yours. It is easy to explain and concentrates attention. A learned two-sided score is the better answer. Add some exploration so new profiles get shown enough to be judged, and cap how often one person appears in others' stacks.
:::

:::depth Senior | Super Like and Boost | Paid visibility gets reserved, limited slots.
A Super Like goes into a small per-recipient list that the builder places near the top, and it sends a notification. It never creates a match by itself.

A Boost marks a profile for 30 minutes, kept in a per-cell sorted set scored by expiry time, so expired entries are easy to remove. The builder may insert boosted profiles into nearby stacks, capped at about 2 of 200 cards, and only people who pass the normal filters. A reserved, capped slot is easy to reason about. Secretly inflating the ranking score is not. If too many people boost at once in one area, share the slots rather than raising the cap.
:::

:::depth Staff | Dense cells and moving users | The index is derived, so make it easy to rebuild.
Downtown cells hold far more people than rural ones. Use smaller cells where density is high, or split a busy cell's set into several keys and merge results. Sample rather than returning every person in a huge cell.

Location updates arrive constantly. Write only when someone has moved meaningfully, and run a sweep that removes entries not refreshed for about a day, since Redis cannot expire single members of a geo set. Keep a last-seen sorted set beside each cell so the sweep knows which members are old. The source of positions is the user store, so a lost Redis node is rebuilt from it rather than recovered.
:::
