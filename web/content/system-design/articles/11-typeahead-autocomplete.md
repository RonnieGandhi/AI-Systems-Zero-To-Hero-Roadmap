Every keystroke is a request, and the answer has to arrive before the next one. The way out is to notice that everyone who types `mou` gets the same list, so you can work it out long before anyone asks.

> **The answer in 30 seconds.** Build a compressed trie offline, with the best ten strings stored at every node. It is small enough to load on every server. A request walks a few characters and reads one list, a CDN caches the reply, and new versions are swapped in whole.

## Functional requirements

1. Show ranked suggestions that start with what the user has typed.
2. Rank them by what people actually search for.
3. Give the same list to everyone with the same prefix and locale.
4. Let an operator remove a bad suggestion within minutes.

**Out of scope:** running the search itself, personalised ranking and typo correction. Offer them as follow-ups.

**Ask before designing:** does the ranking come from search logs or from a list you are given, how fresh must it be, and how fast must a harmful suggestion disappear?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Latency | p99 under 100 ms, measured at the client | Lists are computed before the request |
| Scale | 175K requests per second at peak | CDN and identical replicas |
| Availability | 99.99%, and search still works without it | Suggestions never block typing |
| Ranking freshness | Within 24 hours | A batch build is enough |
| Takedown | Gone everywhere within 2 minutes | A removal path separate from the build |

## Capacity estimates

Take 100 million daily users, 5 searches each, about 10 suggestion requests per search, 100 million distinct strings of 20 bytes, and a peak of three times the average.

| Estimate | Working | So what |
|---|---|---|
| Traffic | 500M searches × 10 = 5B a day = 58K per second, 175K peak | Reads must be almost free |
| Index size | 2 GB of text + 200M nodes × 60 bytes + 0.4 GB of offsets = about 15 GB | Every server holds all of it |
| Fleet | One server does 20K per second, so 9 cover the peak | Run 15, five in each of three zones |
| Search logs | 500M × 200 bytes = 100 GB a day | A batch job reads 30 days, about 3 TB |

The sentence to say aloud: **the whole index is about 15 GB, so I replicate it and do not shard.** That size assumes a tight layout of flat arrays, and 20K requests per second is an assumption, so say you would measure both. The method is in [back-of-the-envelope estimation](/system-design/core-concepts/01-back-of-the-envelope-estimation).

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Search event | Query, user or session, locale, server time | Raw logs in object storage. The truth for ranking |
| Trie node | Edge label, children, ids of the best 10 strings | Walking the prefix |
| Snapshot | An immutable, versioned file with one whole index | Version and checksum |
| Manifest | Which snapshot servers should run | One small file, written last |
| Block entry | A phrase or term that must never be shown | Blocklist database, held in each server's memory |

There is no database on the read path. These are the shapes behind it:

```
search_events   (event_id, query, user_id, locale, ts)   object storage, by day
query_scores    (locale, query, score, distinct_users)   output of each build

snapshot file (immutable, memory mapped)
  nodes[]    label_offset, label_len, first_child, child_count,
             match_count, top[10] string ids            about 60 bytes
  strings[]  offset table, then UTF-8 bytes
  footer     version, locale, entry_count, checksum

manifest   {locale: {version, file, checksum}}
blocklist  (id, locale, text, match_type, created_at), plus one version number
```

A node's children sit next to each other in the array, sorted by first character, so one node needs only the position of the first child and a count.

## API design

```
GET /v1/suggestions?q=mou&locale=en-US&limit=5
    -> {q, indexVersion, complete, suggestions: []}
    Cache-Control: public, max-age=0, s-maxage=3600

POST   /v1/blocklist      {text, locale, matchType}
DELETE /v1/blocklist/{id}
```

Keep the user id and cookies out of the request's cache key, so one cached copy serves everyone. Echo `q` back, so the client can drop late replies. `complete` means the list holds every match, not only the best ones. No matches is an empty list, not a 404. The client never retries a suggestion, because the next keystroke is already on its way.

## High-level design

### When do you do the ranking?

| | At request time | Updated on every search | Rebuilt offline |
|---|---|---|---|
| A read costs | Scanning every match | Walk and read | Walk and read |
| Short prefixes like `s` | Millions of rows to sort | Fast | Fast |
| Concurrency | None | Locks up to the root, replicas drift | Read only |
| A spammer | Limited by the query | Moves rankings at once | Filtered before publishing |

**My advice:** rebuild offline. You give up freshness, and you get a read path with no database, no locks and an easy rollback. Add a small trending layer only if the interviewer asks for suggestions that react within minutes.

### Draw this

![Typeahead architecture: client, CDN, load balancer and suggestion servers on the read path, with a log pipeline, index builder, snapshots and blocklist below](/diagrams/hld/11-typeahead-autocomplete/architecture-1-typeahead.3440c987.svg "/diagrams/hld/11-typeahead-autocomplete/board-1-typeahead.db3a2843.svg")

Build it up in this order:

1. **One server:** a trie in memory with a list at each node.
2. **Where do scores come from?** Log searches, count them in a batch job, publish a snapshot.
3. **Too much traffic:** identical replicas, a CDN and a well-behaved client.
4. **A harmful suggestion:** a blocklist that does not wait for the next build.

### One keystroke, end to end

1. The user types `mou`. The app waits about 50 ms for another key.
2. It checks its own memory cache, then sends the request.
3. The nearest CDN location answers if it has `mou` for this locale. The reply ends here.
4. On a miss, the load balancer picks any healthy server.
5. The server walks the trie to the node for `mou` and reads its ten string ids.
6. It drops blocked strings, returns five and sets the cache headers.
7. The app renders the reply only if the box still says `mou`.
8. Later, the search the user actually runs is logged, and the next build counts it.

## Deep dives

### Why a trie, and what do you store in it?

**The obvious approach** is `WHERE query LIKE 'mo%' ORDER BY score DESC LIMIT 5`. A B-tree finds the range, but the database then sorts every match to keep five. The shortest prefixes match millions of rows, and they are also the most popular requests. At 175K per second that cannot work.

![A radix trie for a few words, with a ranked list stored at each node](/diagrams/hld/11-typeahead-autocomplete/radix-trie.9025df7c.svg)

**Instead**, use a **radix trie**, which merges chains of single children into one edge, so N strings need at most 2N nodes. Each node keeps the ids of its best 10 strings.

```
suggest(q):
  node = root, i = 0
  while i < len(q):
    child = child of node whose label starts with q[i]    -- binary search
    if no child: return []
    n = length of the shared prefix of child.label and q[i:]
    if n < len(child.label) and i + n < len(q): return []  -- diverged
    i += n, node = child
  return first 5 of node.top that are not blocked
```

If the prefix ends in the middle of an edge, the walk stops at the node at the end of that edge. Every string that matches the prefix passes through that node, so its list is exactly right. The cost depends on the length of what was typed, not on how many strings match.

Build the lists bottom up: a node's list is the best 10 of its own string and its children's lists. This is exact only when a string's rank does not depend on the user or the prefix. If it does, fetch a larger candidate set and re-rank it, and admit the result is approximate.

Serve 5 of the 10. The spares fill gaps left by blocked strings.

**What fails next:** memory. Ten ids at 4 bytes are 40 of each node's 60 bytes. Storing pointers and copies of the strings in every node would multiply the size several times, which is why the file holds flat arrays and integer ids.

### How do you turn search logs into a ranking?

**The obvious approach** counts events per query and keeps the biggest. One script searching a phrase a million times then owns a prefix, and a private phone number searched once can appear for anyone who types its first digits.

**Instead**, count people, not events, and let old days fade:

```
daily  = SELECT day, locale, normalise(query) AS q,
                COUNT(DISTINCT user_id) AS users
           FROM search_events            -- last 30 days
          GROUP BY day, locale, q

score  = SUM(users * 0.5 ^ (age_in_days / 7))      -- half weight each week
keep q only if at least 50 distinct users searched it in the window
drop q if it matches the blocklist or looks like personal data
```

One bot counts once a day, however often it searches. A redelivered log event changes nothing either, because the same user is already in the set. Run every string through the same normalisation used at query time: Unicode form, case and spacing.

The builder then sorts the surviving strings, lays out the nodes and fills the top lists from the leaves upward.

**What fails next:** a thousand fake accounts beat a distinct-user threshold. Weight accounts by trust, discard traffic your abuse system has flagged, and cap how far one query may jump between builds without review.

> Why a replayed event is harmless here but not in a plain counter: [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### How do you publish a new index without downtime?

**The obvious approach** updates the live trie in place. Readers then need locks, a failed update leaves half old and half new, and there is nothing to roll back to.

![The build pipeline and the swap inside one server](/diagrams/hld/11-typeahead-autocomplete/build-and-swap.2b50731d.svg)

**Instead**, publish whole files in this order:

1. Upload the snapshot under a new, versioned name. Nothing reads it yet.
2. Check it: checksum, entry count, size, and a set of sample prefixes whose results should barely move.
3. Update the manifest **last**, with compare-and-set on its version, so a slow old build cannot overwrite a newer one.
4. Roll out to one server, then one zone, then everywhere.

```
on new manifest version:
  download file, verify checksum
  next = mmap(file), touch its pages to warm them
  current.store(next)            -- one atomic pointer swap
  free the old mapping when its last request finishes

on request:
  index = current.load()         -- read once, use for the whole request
```

Each server loads the new index beside the old one, so it needs about 30 GB for a moment. Size the machines for that, or the deploy itself causes an outage. Rollback is pointing the manifest at the previous file, which servers still have on disk.

**The trap:** a day of logs is half missing and the builder happily publishes it. Compare input volume and entry count with the usual figures, and stop if they fall outside a band. A stale index is a good result. A half-empty one is not.

### What does the client have to get right?

**The obvious approach** sends a request on every key and paints whatever comes back. Replies arrive out of order, so the list for `mo` can overwrite the list for `mount`.

![Cache layers and a late reply arriving after a newer one](/diagrams/hld/11-typeahead-autocomplete/caching-and-client.790abab4.svg)

```
on input(q):
  if cache[q] is younger than 60 s: render it, stop
  if a fresh, complete list exists for a prefix of q:
      render that list filtered by q, stop
  after 50 ms without another key: fetch(q)

on reply(r):
  cache[r.q] = r
  if r.q == text in the box: render r
```

- **Debounce about 50 ms.** Longer waits feel laggy and eat the latency budget.
- **Compare `q`, always.** Cancelling the old request saves bandwidth but does not make it correct.
- **Filter locally only when `complete` is true.** A top five for `mo` does not contain every match for `mon`.
- **Keep the app's cache to 60 seconds**, because a purge cannot reach a user's device.

Do not put Redis in front of the trie. A network hop is slower than the memory lookup it would cache.

> Layers and purging in general: [Caching](/system-design/core-concepts/12-caching-patterns-and-invalidation) and [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery).

### How do you remove a bad suggestion in two minutes?

**The obvious approach** rebuilds the index without the string. The next build may be a day away, so removal needs its own path.

1. The operator writes a block entry and bumps the blocklist version.
2. Every server polls each 10 seconds, filters the string out, and reports the version it applied.
3. Only when all servers have it does a worker purge the CDN, within about 30 seconds.
4. Copies in app caches expire within 60 seconds.

Worst case is about 10 + 30 + 60 = 100 seconds.

For an exact phrase the purge list is small and known. A string can appear only in replies for its own prefixes, so purge one key per prefix, per locale. A blocked word that hits thousands of strings cannot be listed that way, so purge the whole locale by tag and let the replicas absorb the misses.

**Order matters.** Purge first and a lagging server refills the CDN with the bad string. A server that cannot fetch the list while others can is taken out of rotation. If the blocklist database is down, servers keep their last copy. The filter sits outside the snapshot, so rolling back an index cannot bring the string back.

### What if the index no longer fits on one machine?

**The obvious approach** hashes each string to a shard. Matches for one prefix then sit on every shard, and every keystroke fans out to all of them and waits for the slowest.

![Sharding the index by prefix range behind a router](/diagrams/hld/11-typeahead-autocomplete/sharding.775d00a5.svg)

**Instead**, shard by **prefix range**, sized by measured bytes and traffic, not by the alphabet. A router holds the range table, so one request hits one shard. Short prefixes that span ranges get their lists precomputed into the router. A very hot range gets more replicas, because moving the boundary only helps if the heat spreads across several prefixes.

> [Sharding](/system-design/core-concepts/09-sharding-and-partitioning) covers range against hash.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| One server dies | Nothing | The load balancer removes it, others take the load |
| A whole zone dies | Nothing | Ten servers still carry 200K per second |
| CDN outage or full purge | Slightly slower replies | The replicas are sized for the full peak |
| Log pipeline stops | Rankings stop improving | Reads continue on the last snapshot |
| Builder publishes a bad file | Odd or missing suggestions | Point the manifest back, roll out again |
| Blocklist database down | New removals wait | Servers keep their last copy |
| The whole service fails | No dropdown, search still works | The client times out quickly and stays quiet |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Precomputed lists in a trie | A lookup proportional to prefix length | Memory, and no cheap updates |
| Full replication | No fan-out and no hot shard | A 15 GB download per server per build |
| Daily immutable snapshots | Validation and instant rollback | Rankings up to a day old |
| CDN for one hour | Most repeated prefixes never reach you | A purge is needed to remove anything |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Query the database on each keystroke" | Precompute the list for every node |
| "Walk the subtree to find the top five" | The common prefixes have the largest subtrees |
| "Update the trie on every search" | Publish immutable versions |
| "Shard it" before any arithmetic | 15 GB fits in memory, so replicate |
| Nothing about removals | A blocklist filter, then a purge, in that order |

**How deep to go:** with one to two years of experience, a trie with stored lists, caching and replicas is a good answer. Senior candidates are expected to do the memory sizing, the swap and the takedown order without prompting.

## 60-second recall

- **Insight:** same answer for everyone, changes slowly, so compute it first.
- **Structure:** radix trie, top 10 per node, serve 5.
- **Size:** 100M strings, about 15 GB, replicate on 15 servers.
- **Build:** logs, distinct users, decay, filter, validate, manifest last.
- **Client:** 50 ms debounce, check `q`, filter only complete lists.
- **Takedown:** blocklist on every server, then purge the CDN.
- **Scale further:** prefix ranges, never a hash.

:::depth Senior | Trending terms within minutes | A small second index beats rebuilding the big one.
Rebuilding 15 GB every few minutes is wasteful. Keep the daily base and add a **trending overlay**: a stream job counts unique users per query over recent windows, compares the count with the same query's usual rate, and publishes a small trie of perhaps 100K strings.

Comparing with the usual rate matters. A query that is always popular is not trending, and without a baseline the overlay just repeats the base list.

The server takes the list from both, removes duplicates and keeps the best five. The merge is exact if the overlay only raises scores.

Two consequences. A one-hour CDN lifetime would hide the trend, so shorten it to match your freshness target or serve trending prefixes under a shorter rule. And trends are easier to manipulate, so require more distinct users and keep a switch that turns the overlay off.
:::

:::depth Senior | The leaner structure: one sorted array | A quarter of the memory for more work per request.
Keep all strings in one sorted array. Two binary searches find the range for a prefix. A segment tree over the scores then pulls the highest entries from that range one at a time.

For 100 million strings that is 2 GB of text, 0.4 GB of offsets, 0.4 GB of scores and about 0.8 GB of tree, under 4 GB instead of 15 GB. Each request costs hundreds of steps instead of a short walk, and the code is harder to get right.

Pick it when memory is tight. Finite state transducers, which Lucene uses, are another compact option.
:::

:::depth Senior | A given list of strings, not search logs | The same lookup with a sharper contract.
Some prompts hand you a catalogue and a ranking function, and ask for at most five suggestions after each typed character.

- Walk the trie once and emit one list per character. After the first miss, every later list is empty.
- Hold one index reference for the whole request, so all lists agree during a swap.
- Break ties by text, then id, so results are stable.
- Never pad to five.

[The second whiteboard](/diagrams/hld/11-typeahead-autocomplete/board-2-prefix-top5.cb904bcf.svg) draws this version. If the list is small and arrives with the request, a sort and a filtering loop is already a correct answer.
:::

:::depth Staff | Operating the fleet | What to page on, and what is allowed to break.
Size the origin for the **full** peak. Then a CDN purge or outage is uncomfortable but not an incident. With one zone gone, ten servers still carry 200K requests a second.

Watch latency at the client, empty-result rate (a jump means a broken build), index age, versions running across the fleet, and blocklist lag per server. Page on the last one, because it is a promise about harmful content.

A rollout that changes the file layout needs both formats to be readable, or a rollback of the server binary strands it with a file it cannot open. Put a format number in the footer and keep the previous reader for one release.
:::

:::depth Staff | Languages, any-word matching and typos | Each one multiplies something.
- **Locales:** one trie each, with locale in the cache key. It is often the easiest first way to split the index.
- **Unicode:** normalise the same way at build and query time. Do not send requests while an input method is still composing a character.
- **Any word:** to find `new york` from `york`, also index the suffix starting at each word. Entries grow by the number of words.
- **Typos:** only when exact matching returns too few, allow one edit over the trie, or use corrections mined from retyped queries. Skip it for one or two characters.
- **Personal history:** merge it on the client, so the shared answer stays cacheable.
:::
