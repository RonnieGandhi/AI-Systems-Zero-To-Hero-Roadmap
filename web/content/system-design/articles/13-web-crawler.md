A crawler is a loop: fetch a page, find its links, fetch those. The hard part is doing it a billion times a day without hammering anyone's server, crawling the same thing twice or getting lost in an endless calendar.

> **The answer in 30 seconds.** Keep a queue of URLs per host and give each host exactly one owner, which enforces the delay between requests. Skip URLs already seen with a Bloom filter backed by an exact store. Save each page before announcing it to the indexer.

## Functional requirements

1. Start from seed URLs and discover new links.
2. Obey `robots.txt` and limit the request rate for each host.
3. Download pages and store them for indexing.
4. Skip duplicate URLs and duplicate content.
5. Revisit pages so the copies stay fresh.

**Out of scope:** indexing and ranking, running JavaScript, and logging in to sites. Link extraction is in, because it feeds the crawl. See the [search engine](/system-design/problems/12-search-engine) for what happens next.

**Ask before designing:** how many pages a day, is this a one-off crawl or continuous with revisits, and do any pages need a browser to render?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Throughput | 1 billion pages a day | Thousands of hosts fetched in parallel |
| Politeness | At most 1 request per second to a host by default | One owner per host |
| Durability | A crashed worker loses no URL | URLs are leased, not removed |
| Freshness | Important pages revisited within hours | A recrawl schedule, not one pass |
| Robustness | One bad site cannot absorb the crawl | Per-host budgets and timeouts |

## Capacity estimates

Take 1 billion pages a day at 50 KB each, 10 billion URLs waiting, and an average fetch of 2 seconds.

| Estimate | Working | So what |
|---|---|---|
| Fetch rate | 1B / 86,400 = 11.6K per second, about 50K at peak | At least that many hosts must be active |
| Open connections | 11.6K × 2 s = 23,000 at once | Asynchronous I/O, not a thread per fetch |
| Bandwidth | 11.6K × 50 KB = 580 MB per second, under 5 Gbps | Manageable |
| Storage | 1B × 50 KB = 50 TB a day, 1.5 PB a month | Object storage, compressed |
| Waiting URLs | 10B × 200 bytes = 2 TB | The queue lives on disk, not only in memory |

The sentence to say aloud: **with one request per second per host, speed comes from crawling many hosts at once, not from crawling one host faster.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| URL record | URL, priority, depth, next crawl time, last ETag, lease | Hash of the normalised URL |
| Host state | Robots rules, next allowed time, page budget | Host name, held by its owner |
| Page content | Compressed body and headers | Content hash in object storage |
| Fingerprint | SimHash of the text | Four 16-bit blocks of the hash |
| Seen set | Every URL ever queued | Bloom filter, then an exact key-value store |

The keys are chosen so that one owner reads only its own hosts:

```
frontier   partition (host), sorted by (priority, due_at, url_hash)
           url, depth, retries, lease_until
urls       url_hash -> url, last_fetch, etag, content_hash, interval, status
hosts      host -> robots rules, fetched_at, delay, page_count, blocked,
                   owner_epoch
content    object storage, key = SHA-256 of the body
simhash    (block_number, block_value) -> [(fingerprint, content_hash)]
```

A wide-column store suits `frontier` and `urls`: huge, written constantly, read by one key. The Bloom filter and the next allowed time live in the owner's memory and can be rebuilt.

## API design

The crawler is mostly internal. The surface is small.

```
POST /v1/seeds               {urls, priority}
PUT  /v1/hosts/{host}/policy {blocked, maxRps, maxPages}
GET  /v1/urls/{urlHash}      lastFetch, status, nextFetch

event url.discovered {url, fromUrl, depth}         keyed by host
event page.crawled   {url, contentHash, objectKey}
```

`page.crawled` carries a pointer to the body, never the body. Consumers must accept the same event twice. A blocked host takes effect at its owner at once, which is the button you press when a site complains.

## High-level design

### Who decides when a host may be fetched?

| | One shared queue | Owner per host |
|---|---|---|
| Any worker takes | The next URL | Only URLs for its own hosts |
| Rate limit | A shared counter or lock on each fetch | A local timer |
| Adding workers | More contention | Some hosts move to the new worker |
| Weak point | The queue becomes the bottleneck | A very large host can overload its owner |

**My advice:** an owner per host, chosen by [consistent hashing](/system-design/core-concepts/05-consistent-hashing) on the host name. Politeness becomes a timer in one process's memory, and a change in the fleet moves only a small share of hosts. A shared queue is fine for a small crawler on a handful of machines.

### Draw this

```board
group green Owned by host hash: hosts fetcher
group blue Link discovery: seen parser

seeds [0,0] white: Seed URLs | starting points
front [1,0] purple: Priority queues | importance and freshness
hosts [2,0] green: Host queues | one per host | next allowed time
fetcher [3,0] white: Fetchers | DNS cache, robots rules | timeouts and size caps

recrawl [0,1] blue: Recrawl scheduler | due pages return
seen [1,1] yellow: Seen URL set | Bloom filter | plus exact store
parser [2,1] blue: Parser | checks content hash | normalises links
store [3,1] yellow: Content store | body keyed by hash

events [2,2] purple: page.crawled | Kafka
indexer [3,2] white: Search indexer | downstream

seeds -> front
front -> hosts
hosts -> fetcher
fetcher -> store: save first
store -> parser
parser -> seen
seen -> front: new only
recrawl ..> front
parser ..> events: then tell
events ..> indexer
```

Build it up in this order:

1. **One loop:** queue, fetch, parse, enqueue.
2. **Loops and repeats:** add the seen set and URL normalisation.
3. **You are being rude:** add host queues and `robots.txt`.
4. **One machine is not enough:** split hosts between owners.
5. **Pages change:** add recrawl scheduling.

### One URL, end to end

1. A parser finds a link, normalises it and publishes `url.discovered`, keyed by host.
2. The host's owner receives it, checks its seen set and adds it to the frontier if new.
3. When the host is due, the owner leases the URL and hands it to a fetcher.
4. The fetcher resolves DNS, checks the robots rules and downloads with a time and size limit.
5. The body is written to object storage under its hash.
6. The parser checks for duplicate content and extracts links, which start again at step 1.
7. It publishes `page.crawled` and waits for the acknowledgement.
8. Only then is the URL marked done, with its next visit time.

The order of steps 5, 7 and 8 is the safety argument. A crash anywhere leaves the lease to expire, so the URL is fetched again, the same object is written again and the indexer sees a repeat it can ignore. Mark the URL done before publishing and a crash loses the page for the indexer.

## Deep dives

### How does the frontier balance priority and politeness?

**The obvious approach** is one priority queue. The top thousand entries are then likely to be pages of the same news site, so workers either hammer it or sit idle waiting out its delay.

**Instead**, use two layers, because one queue cannot do both.

```diagram
front queues              back queues, one per host        may fetch at
[ high   ]                [ a.com : /1 /2 /3 ]             12:00:01
[ medium ] -- refill -->  [ b.org : /7       ]             12:00:00  <- next
[ low    ]                [ c.net : /4 /5    ]             12:00:03
```

- **Front queues** hold URLs by priority. A news home page goes high, a deep archive page goes low.
- **Back queues** hold URLs for one host each. A heap orders the hosts by the next time each may be fetched.

```
loop:
  host = heap.peek()                 -- smallest next_allowed
  wait until host.next_allowed
  heap.pop()
  url = host.queue.pop()             -- refill from front queues if low
  lease(url), fetch(url) asynchronously
  host.next_allowed = now + max(host.delay, robots_crawl_delay)
  heap.push(host)
```

Allow at most two requests in flight to a host. On 429 or 503, honour `Retry-After` and double the host's delay, then bring it down slowly after successes. A slow site should also get more space: waiting a multiple of its last response time is a simple rule. Only a slice of each queue sits in memory. The rest is on disk.

**`robots.txt` rules.** Fetch it per host and cache it for up to a day. A 404 means you may crawl. A 5xx or a timeout means **stop**: treat the whole host as disallowed until you can read the file.

**What fails next:** many host names on one server. Each is polite alone and together they flood it, so also limit the rate per resolved address.

### What happens when a host's owner dies?

**The obvious approach** pops a URL off the queue and fetches it. If the process dies, the URL is gone and nothing notices.

**Instead**, a URL being fetched is **leased**, not deleted. It is removed only after step 8 above. Hosts move to other owners, which reload their queues from the durable frontier, and expired leases become fetchable again. A duplicate download is acceptable. Losing the URL is not.

The harder case is an owner that is only cut off and still fetching.

| Time | Old owner | New owner |
|---|---|---|
| 0 s | Loses contact with the coordinator | Not yet assigned |
| up to 10 s | Its lease runs out, so it stops starting fetches | Waits |
| 10 s | Silent | Receives the host |
| 10 s plus one delay | Silent | First fetch |

You cannot ask a stranger's web server to reject your stale worker, so fencing tokens do not protect the site. The old owner must stop on its own when it cannot renew its lease, timed on its own monotonic clock, and the new owner waits out that lease plus one crawl delay. This relies on clocks running at roughly the same speed. Fencing does protect your own tables: a write to the frontier carrying an old `owner_epoch` is rejected.

**What fails next:** a URL that crashes the fetcher every time it is tried. Count attempts on the record and park it after a few.

> [Long-Running Tasks](/system-design/playbooks/durable-work-and-scheduling) covers leases, and [Leases and Fencing](/system-design/playbooks/control-plane-and-fencing) covers their limits.

### How do you avoid crawling the same thing twice?

**The obvious approach** looks each link up in a database before queuing it. A page has many links, so 11.6K pages a second can mean hundreds of thousands of lookups a second, mostly for URLs you have never seen.

**URLs first.** Normalise safely: lowercase the scheme and host, drop default ports and fragments, resolve `..`. Do not reorder or remove query parameters unless you know the site, because they can change the page.

```
on url.discovered(url) at the host's owner:
  h = hash(normalise(url))
  if not bloom.might_contain(h)       -- certainly new
     or urls[h] does not exist:       -- false positive
      enqueue, then insert urls[h], bloom.add(h)
  else: skip
```

Enqueue before recording the URL. A crash in between then causes a repeat fetch, whereas the other order loses the URL, because the redelivered event would be skipped.

Because links are routed by host, one owner handles all of a host's URLs, so there is no race between two workers admitting the same one. Each owner holds a [Bloom filter](/system-design/core-concepts/26-bloom-filter) for its own hosts. Never skip on the filter alone, or a false positive means that page is never crawled. At 1% false positives, 10 billion URLs need about 12 GB of filter across the fleet.

**Content second.** Different URLs often serve the same page. A SHA-256 of the body catches exact copies. **SimHash** produces a 64-bit fingerprint where similar text gives similar bits. Index it as four 16-bit blocks: two fingerprints that differ in at most 3 bits must share at least one block. Look up candidates by each block, then count differing bits. That lookup is exact, but SimHash itself is only a heuristic for similar pages.

**What fails next:** the filter fills and false positives climb, so every check falls through to the database. Watch its fill level and rebuild a larger one from `urls`.

### How do you get out of a spider trap?

**The obvious approach** is to follow every new URL, and the seen set will stop the loops. It does not: a calendar with a "next month" link produces new URLs for ever, and session ids make every visit look new.

- A page budget per host that grows with the site's importance, and a depth limit such as 15.
- A maximum URL length, and a limit on repeated path segments.
- A limit on URLs matching one path template, such as `/calendar/{n}/{n}`.
- Alerts when one host produces many URLs but little new content.
- Timeouts and a maximum body size, such as 10 MB after decompression, so one server cannot hold a connection or fill memory.

The duplicate-content check helps here too: do not follow links from a body you have already processed. No rule catches every trap. The budget is what guarantees the damage is bounded.

### When do you revisit a page?

**The obvious approach** recrawls everything on one cycle. Revisiting 10 billion pages at 1 billion a day takes ten days, which is far too slow for a news page and a waste on one that never changes.

**Instead**, learn each page's rhythm:

```
after a fetch:
  if content_hash changed: interval = max(interval / 2, floor)
  else:                    interval = min(interval * 1.5, ceiling)
  due_at = now + interval / importance_factor
```

Send `If-None-Match` or `If-Modified-Since`. A 304 reply costs almost no bandwidth, though it still counts against politeness. Keep recrawls in their own queues with a fixed share of fetches, so they cannot starve new pages or the other way round.

**What fails next:** ads and timestamps change on every load, so every page looks new. Compare the extracted main text or its SimHash, not the raw bytes.

### What breaks, and what happens next?

| Failure | What you see | How you recover |
|---|---|---|
| Fetcher dies | A few URLs run late | Leases expire and they are fetched again |
| Owner dies | Its hosts pause briefly | A new owner waits out the lease, then loads the frontier |
| DNS resolver slow | Throughput falls | Cached answers, several resolvers, negative caching |
| Object storage errors | URLs stay leased | Retry with backoff, do not publish |
| Kafka down | Pages saved, indexer starves | Keep URLs not done, pause when too many pile up |
| One site returns errors | That host slows | Back off and lower its priority, others are unaffected |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| One owner per host | Politeness without shared locks | Uneven load from very large hosts |
| Lease instead of delete | No lost URLs | Occasional duplicate fetches |
| Bloom filter in front | Most new URLs cost no database read | Memory, and a second check on every hit |
| Breadth with priority | Important pages early | A more complex frontier than a plain queue |
| Save before publishing | The indexer never sees a missing page | One more step per page |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Put all URLs in one queue and add workers" | Show who enforces the delay per host |
| "Use depth first search" | Crawl by priority, mostly breadth first, or one site swallows you |
| "A Bloom filter removes duplicates" | Say what a false positive does and how you confirm |
| "If robots.txt fails, carry on" | A server error means do not crawl |
| "The lease prevents duplicate fetches" | Duplicates can happen, so storing is idempotent |

**How deep to go:** with one to two years of experience, a working loop with politeness and URL dedup is solid. Senior candidates are expected to cover the two-layer frontier, failover and traps.

## 60-second recall

- **Math:** 1B pages a day is 11.6K per second and 50 TB a day.
- **Frontier:** priority in front, one queue per host behind.
- **Owner:** consistent hashing on host, timer in memory.
- **Robots:** 404 allows, 5xx blocks.
- **Dedup:** normalise, Bloom plus exact, body hash, SimHash.
- **Safety:** lease URLs, save content, publish, then mark done.
- **Line to remember:** be polite even while failing over.

:::depth Senior | DNS is a hidden bottleneck | Thousands of fetches a second means thousands of name lookups.
Many standard library resolvers block a thread while they wait, and public resolvers will throttle you. An uncached lookup can take tens or hundreds of milliseconds, which is a large part of a fetch.

Run your own caching resolvers, keep an in-process cache per owner, and respect record lifetimes within sensible bounds. Because each owner handles a fixed set of hosts, its cache hit rate is high. Resolve the next hosts in the heap before they are due.

Check the resolved address before connecting. A crawler that follows any link can be pointed at private network addresses, so reject those ranges after resolution and again on every redirect, and follow only a few redirects. Connect to the address you checked, or a second lookup can return a different one.
:::

:::depth Senior | One host too big for one owner | Split the queue, not the politeness.
A huge site can have hundreds of millions of URLs. Its frontier can be split across several owners by path prefix, so storage and parsing spread out.

The request rate must not multiply with the number of owners. Keep a single token source for the host, or give each shard a fixed slice of the allowed rate that adds up to the limit.

The arithmetic is worth saying: at one request a second, a site with 100 million pages takes more than three years to crawl once. No amount of hardware changes that. Only a higher agreed rate, a sitemap with change dates, or crawling fewer of its pages helps. If the site grants you a higher rate, raise the budget for that host only.
:::

:::depth Senior | Pages that need JavaScript | A headless browser costs far more than a plain fetch.
Some sites return an almost empty page and build the content in the browser. Rendering it needs a headless browser that uses many times the CPU and memory of a simple download.

Do not render everything. Fetch normally first, detect pages with little text and many scripts, and send only those that look important to a separate rendering fleet with its own queue and budget.

Extra requests made by the browser count against the same politeness limit.
:::

:::depth Staff | Backpressure from the indexer | When downstream slows, decide what to drop first.
Content is already safe in object storage and events wait in Kafka, so a short indexer outage is harmless. A long one lets the backlog approach the retention limit.

Watch consumer lag. As it grows, pause low-priority recrawls first, then deep discovery, and keep important news pages flowing. If events do expire, you can rebuild them from the URL records that point at stored content.

The wider pattern is in [backpressure and load shedding](/system-design/core-concepts/37-backpressure-and-load-shedding).
:::
