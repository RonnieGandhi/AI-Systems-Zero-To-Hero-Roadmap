The same headphones have 50 different titles on 50 sites, and their price changes while you read. A price comparison engine is only useful if it compares the same product and admits how old each price is.

> **The answer in 30 seconds.** Fetch prices ahead of time, refreshing popular products hourly and the long tail every couple of days. Match each listing to a canonical product, preferring no match over a wrong one. Keep the latest price per offer by observation time, keep history separately, and fire alerts from the stream of changes.

## Functional requirements

1. Ingest offers from affiliate APIs, data feeds and scraping, and match them to products.
2. Search for a product and compare total price and stock across retailers, showing how fresh each is.
3. Show price history and flag suspicious "was" prices.
4. Alert a user when a product drops to their target price.

**Out of scope:** checkout, affiliate commission accounting and product recommendations.

**Ask before designing:** how old may a price be, how much of the data has no API or feed, and does an alert compare the sticker price or the delivered total?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Freshness | Popular products refreshed at least hourly | Priority-based refresh |
| Match quality | Wrong-product matches close to zero | Conservative matching with human review |
| Search latency | Under 200 ms at p99, 10,000 queries per second | Search index and price cache |
| Alerts | Sent within 15 minutes of seeing the price | Change-driven matching |
| Availability | 99.9% for reads, even when retailers are down | Serve last known prices |

## Capacity estimates

Take 100 million products with about 5 offers each, refreshed in three tiers, the tail every 48 hours.

| Estimate | Working | So what |
|---|---|---|
| Product refreshes | 1M hot × 24 + 10M warm × 4 + 89M tail × 0.5 = 108.5M a day | Tiering is what makes this affordable |
| Price observations | 108.5M × 5 = about 540M a day, 6K per second | A partitioned stream |
| Real changes | About 10% differ, so 50M a day or so, 600 per second | Only these rewrite prices, history and alerts |
| Scraping | If 20% need a browser, about 1,250 pages per second × 3 s = 3,750 open pages | About 400 machines at 10 pages each. The expensive part |
| Change detector state | 500M offers × 50 bytes = 25 GB | On local disk in the stream job, checkpointed |
| History | 50M rows a day × 40 bytes × 365 = about 0.7 TB a year | A column store |

The sentence to say: **freshness is bought with crawler capacity, so spend it where people look.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Product | GTIN barcode, brand, model, variant attributes | `product_id`, GTIN, search text |
| Offer | Retailer listing and its matched product, with confidence | `(retailer_id, retailer_sku)` |
| Current price | Price, shipping, currency, stock, `observed_at` | Offer, grouped by product |
| Price history | One row per change | `(product_id, retailer_id, time)` in a column store |
| Alert | User, product, region, target, active flag | Partial index where active |
| Raw capture | The page or feed record | Object storage, for audit and replay |

```sql
offers (offer_id PK, retailer_id, retailer_sku, product_id NULL,
        match_method, confidence)
  UNIQUE (retailer_id, retailer_sku)
current_price (offer_id PK, product_id, price, shipping, currency,
               in_stock, observed_at)
  INDEX (product_id)
alerts (alert_id PK, user_id, product_id, region, target_total, active)
  INDEX (product_id, target_total) WHERE active
price_history (product_id, retailer_id, price, in_stock, observed_at)
  ORDER BY (product_id, retailer_id, observed_at), partitioned by month
```

PostgreSQL is the truth for offers, current prices and alerts. The cache and search index can be rebuilt from it.

## API design

```
GET  /v1/search?q=..&cursor=
GET  /v1/products/{id}/offers?region=US
     -> [ { retailer, price, shipping, tax_estimate, total, in_stock, as_of, url } ]
GET  /v1/products/{id}/history?days=90
POST /v1/alerts    Idempotency-Key, { product_id, region, target_total }
```

Every price carries `as_of`. Sort by total, not sticker price, and label tax or shipping that is only an estimate.

## High-level design

### Fetch on demand, or ahead of time?

| | Ask retailers when the user searches | Crawl ahead and store |
|---|---|---|
| Latency | As slow as the slowest retailer | Milliseconds |
| Freshness | Live | Minutes to days |
| Retailer load | Follows your traffic | A rate you control |
| History and alerts | Impossible | Natural |
| Choose it for | A handful of fast APIs, such as flights | A large catalogue |

**My advice:** crawl ahead. For sources, use an affiliate API where one exists, a bulk feed next, and scraping last, within each site's terms and rate limits. Scraping breaks whenever a page changes and is the costliest way to learn a number.

### Draw this

```board
group purple Ingestion path: scheduler fetch raw match
group blue Serving path: user api search cache

scheduler [0,0] white: Refresh scheduler | hot, warm, tail tiers
fetch [1,0] white: Connectors | API, feed, scraper | per retailer rate limit
raw [2,0] purple: Raw price stream | keyed by retailer SKU
match [3,0] blue: Match and filter | validate, resolve product | unchanged: only update as_of

changes [3,1] purple: Price changes | keyed by product
writer [2,1] white: Writers | newest observation wins
db [2,2] yellow: Current + history | PostgreSQL, column store
alerts [3,2] white: Alert matcher | batched target check

cache [1,2] yellow: Price cache | offers per product
api [1,3] blue: Comparison API | totals and staleness
user [0,3] white: Shopper
search [0,2] yellow: Search index | titles and facets

scheduler -> fetch
fetch -> raw
raw -> match
match -> changes
changes -> writer
writer -> db
writer ..> cache
changes ..> alerts
user -> api
api -> cache
api -> search
```

Build it up in this order:

1. **A few retailers:** fetch, normalize and store current prices.
2. **Same product, different names:** a matching step with a review queue.
3. **Too many pages:** tiers and a scheduler.
4. **Show it fast:** search index and price cache.
5. **Come back later:** history and alerts from the change stream.

### One price, end to end

1. The scheduler finds a hot product due and sends its listings to the connectors, within each retailer's budget.
2. A connector fetches, stamps `observed_at`, stores the raw page and publishes to the raw stream.
3. The stream job validates it, looks up the product for that SKU and compares with the last price.
4. Unchanged: only the freshness time moves. Changed: an event goes to the change stream.
5. Writers update current price, history, cache and search. The alert matcher checks targets.
6. A shopper opens the product and sees totals for their region, each with its age.

## Deep dives

### How do you know two listings are the same product?

**The obvious approach** compares title similarity. A 128 GB and a 256 GB phone have nearly identical titles, and a case "for" a phone shares most of its words.

**Instead**, work down from the most reliable signal:

```diagram
listing --> known retailer SKU? ---- yes ----> reuse its product
                 | no
            GTIN agrees? ----------- yes ----> match
                 | no
            brand and model agree? - yes ----> match
                 | no
            search, then score ----- high ---> match
                 | low
                 v
            review queue (left out of comparisons)
```

Check brand and pack size even on a barcode hit, because retailers mistype them. Treat the attributes that define a variant, such as storage, size and colour, as hard rules and not as part of a similarity score. Get candidates from text and [vector search](/system-design/core-concepts/35-vector-embeddings-and-ann-search), and accept only above a threshold you tuned on labelled pairs.

Normalise before comparing. Turn "0.5 L", "500ml" and "pack of 2 x 250 ml" into quantity, unit and pack count, and strip marketing words from titles. Candidate search blocks by brand and category first, so you score a few dozen products and not 100 million.

Measure the matcher on a few thousand hand-labelled pairs per category. Choose the threshold for the precision you want, say 99%, and read off the recall you are giving up. Electronics with model numbers will pass easily. Fashion and furniture will not, and need their own rules.

The review queue will always be longer than your reviewers. Order it by product views, so people spend their time on listings shoppers would actually see.

A missed match loses one offer. A wrong match shows a phone case as a phone at 90% off, and users stop trusting you. So tune for precision, keep matches reversible and store the reason.

Raw events are keyed by `retailer + retailer_sku`, because the product is not known yet. After matching, the change stream is keyed by product, so all prices for one product stay in order together.

> See [Search and Ranking](/system-design/playbooks/retrieval-and-ranking).

**What fails next:** a newly matched offer may not change price for weeks, so the change filter stays silent. Emit its last observation when the match is made.

### How do you decide what to refresh?

**The obvious approach** crawls everything hourly: 100 million × 5 × 24 is 12 billion fetches a day, over twenty times the plan.

**Instead**, give each listing a `next_fetch_at`. Promote a product when it gets views or active alerts, or changes price often, and demote it when it goes quiet. Keep a due queue per retailer, drained by a token bucket, so no tier can exceed that retailer's budget. Add random jitter, or everything scheduled hourly fires on the hour.

The budget is per retailer, not global. If one retailer allows 20 requests a second, that is 1.7 million fetches a day however large your fleet is. When its listings want more than that, rank them by views times volatility times age, and let the least useful slip. Say this aloud: adding crawlers does not help once the retailer is the limit.

Spend less per fetch too. Send `If-None-Match` or `If-Modified-Since` where the source supports it, take a bulk feed once instead of 10,000 product pages, and use a plain HTTP client unless the price only appears after scripts run. A browser costs many times more than a request.

When capacity runs short, pause the tail first. Back off a retailer that starts refusing requests instead of pushing harder, and show its prices as stale.

**What fails next:** a worker dies holding a job. Claim jobs with a lease that expires, so another worker takes them. A repeated fetch is harmless.

### How do you avoid showing an old or wrong price?

**The obvious approach** writes whatever arrives. A slow scrape from 10:00 can land after an API result from 10:05 and put the old price back.

**Instead**, order by when the price was **observed**, using your connector's clock and not the page's:

```sql
INSERT INTO current_price (...) VALUES (...)
ON CONFLICT (offer_id) DO UPDATE SET price = ..., observed_at = ...
WHERE current_price.observed_at < EXCLUDED.observed_at;
```

The cache needs the same rule. Write it with a script that sets an offer only if its timestamp is newer, or a delayed writer brings the old price back.

An unchanged price still moves `observed_at`, or a price you just confirmed looks old. That is 6,000 writes a second, so batch them and keep that column out of indexes.

Do the same check in the stream job, which holds the last `(price, observed_at)` per offer. Anything older is kept for history and ignored for current state. Without that state, a price that goes 100, 90, 100 could be mistaken for no change.

Before either, reject records that cannot be right: a price of zero or less, a currency the retailer does not sell in, or a product page that returned an error.

A move of more than 50% is often a parsing error. Hold it and schedule an immediate second fetch, for every tier. Publish only if the two agree.

**What fails next:** two fetches of the same broken page agree. Raise an alarm when one retailer suddenly produces many large moves, and quarantine its batch.

### How do alerts fire without scanning every alert?

**The obvious approach** runs a job over all 20 million alerts every minute, or one query per price change. Both do work for prices that did not move.

**Instead**, collect changed prices for up to a minute and join only those products. A delivered total in the same currency is never below the sticker price, so the index finds candidates cheaply:

```sql
SELECT a.alert_id, a.region, a.target_total, c.price
FROM   (VALUES (:product, :price), ...) c(product_id, price)
JOIN   alerts a ON a.product_id = c.product_id
WHERE  a.active AND a.target_total >= c.price;
```

Compute the total for each candidate's region. For those that qualify, run `UPDATE alerts SET active = false WHERE alert_id = :id AND active` and insert a notification row in the same transaction. The update claims each alert once, even if the stream replays. Sending the email is still at least once, so give the provider the alert id as its key.

At 600 changes a second, a minute collects about 35,000 products, which you join in chunks of a thousand: a few dozen queries. Deduplicate inside the window by keeping one entry per product and retailer, with its newest and lowest price. If a price dips and recovers within that minute, decide whether you owe an alert. Using the lowest value in the window is the friendlier choice, with the observed time in the message.

A claimed alert stays off until the user re-arms it. Firing again on every wobble around the target gets your email marked as spam.

**What fails next:** an alert set above today's price never fires if nothing changes. Check the current total when the alert is created.

### How do you spot a fake discount?

**The obvious approach** repeats the retailer's "was $150, now $90", for an item that sold at $100 for months.

**Instead**, compare the claimed original with the **90-day median** you recorded, and flag it when the claim is well above, say 20%. The honest message is "10% below its usual price".

Because you store only changes, weight each price by how long it lasted. A plain median over change rows overweights a day of rapid repricing. Include the last change before the window, or a price that held for all 90 days has no rows at all.

Worked example: an item sold at $100 for 80 days, then $150 for 10 days, then "50% off" at $75. The duration-weighted median is $100, so the real saving is 25%.

Compare per retailer for the claim they make, and across retailers for the badge "lowest in 90 days". With fewer than a few weeks of history, show no verdict at all. A wrong accusation costs more than a missing badge.

> Events, keys and replay: [Kafka as a replayable log](/system-design/technologies/kafka-as-replayable-log).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Retailer blocks or goes down | Its prices show as old | Serve last known with age, use its feed if any |
| Parser broken by a redesign | Should see nothing odd | Quarantine the retailer, fix, replay raw captures |
| Stream job lags | Staler prices and later alerts | Pause tail crawls, add capacity, catch up from the log |
| Cache lost | Slower product pages | Rebuild from PostgreSQL, coalescing misses |
| Search index lags | New products missing from search | Replay the change stream. Offers still load by id |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Tiered refresh | Affordable crawling | Tail prices can be two days old |
| Precision-first matching | Trustworthy comparisons | Some offers are missing |
| Store changes only | About a tenth of the rows | Time-weighted queries |
| Batched alert matching | Far fewer queries | Up to a minute of delay |
| Serve stale with a label | The site works when retailers fail | Some shown prices are no longer true |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Scrape all products every hour" | Do the arithmetic, then tier by demand |
| "Match on product title similarity" | Identifiers first, hard variant rules, review for doubt |
| "Last write wins" | Newest observation wins, by timestamp |
| "A cron checks every alert" | Join only changed products to active alerts |
| "Show the cheapest price" | Show the total, its age and what is estimated |

**How deep to go:** with one to two years of experience, design the pipeline, tiers and alerting. Senior candidates are expected to treat matching quality and out-of-order prices as the core problems.

## 60-second recall

- **Sources:** API, then feed, then scraping.
- **Tiers:** hourly, 6-hourly, 48 hours, with a budget per retailer.
- **Match:** identifiers first, precision over recall.
- **Current price:** upsert only if observed later, in the cache too.
- **Alerts:** join changes to active targets, claim once.
- **Line to remember:** a price without a timestamp is a rumour.

:::depth Senior | Total price is the real comparison | The cheapest sticker is often not the cheapest order.
An offer at $179.99 with $9.99 shipping and $14.40 tax costs $204.38. It loses to $189.99 with free shipping and no tax.

Shipping depends on destination, basket size and membership. Tax depends on the address. Currency needs an exchange rate with a date. Store the components separately with the currency they were observed in, and compute the total at read time for the user's region. Changing a tax rule then needs no rewrite of history.

Keep estimates and facts visibly different in the data, so a better tax table can improve old pages without pretending the retailer said it.

Where you do not know a component, say "plus shipping" instead of assuming zero, and do not let that offer win a sort on total by looking cheaper than it is. Alerts should use the same total the user saw when setting the target. A currency move can then cross a target with no price change, so recheck foreign-currency alerts when the daily rate updates.
:::

:::depth Senior | Noticing a broken scraper | A redesigned page fails quietly by returning plausible nonsense.
Monitor each retailer's output, not just its HTTP status: share of pages parsed, share with a price, distribution of price changes, share out of stock.

Compare each retailer with its own last week, not with a global average. Keep a few known products per retailer as canaries and check their parsed values after every parser change.

A sudden jump usually means the selector now matches the monthly instalment or the crossed-out price. Quarantine that retailer's batch, keep serving last known prices, and fix the parser.

Because the raw capture is stored, you can replay it through the fixed parser instead of crawling again. Give replayed records their original observation time, so the newest-wins rule still holds. History is different: the bad rows are already there and would poison the 90-day median, so delete or flag that retailer's rows for the bad period.

Alert on the age of the newest good observation per retailer too, because a connector that silently returns nothing raises no errors at all.
:::

:::depth Senior | Keeping history cheap to query | Change-only rows save space and make questions slightly harder.
Store one row when price or stock changes. A column store sorted by product, retailer and time compresses this well and reads one product's 90 days from a small range.

A chart needs a step line: each price holds until the next row. A gap can mean "unchanged" or "we failed to fetch", and those must not look alike. Record fetch failures or a periodic heartbeat per offer, and draw unknown periods as gaps.

At 50 million rows a day, a month is 1.5 billion rows, so partition by month and drop or downsample old partitions by policy.

Daily rollups of minimum and duration-weighted median per product answer the badge without reading raw rows on a page view. Rebuild them from raw history when matching changes.

Decide the retention for raw captures separately. Pages are far larger than rows, so keep weeks of them for replay and keep the small rows for years.
:::

:::depth Staff | When a product goes viral | One popular key should not become thousands of database reads or crawls.
On a cache miss, let one request rebuild the entry while others wait briefly or take the slightly old copy. Put a short CDN lifetime on the public product page.

Raise the product's refresh tier automatically, but the per-retailer budget still applies, so a burst of attention moves it up the queue without multiplying fetches.

Cache the history chart separately, since it changes far less often than current offers. A viral product is read heavily but its data is small, so memory is never the issue.

Alerts are the other fan-out: one price drop may match hundreds of thousands. Claim them in pages and let the notifier drain at the provider's rate. The price may recover before the last email leaves, so put the observed time in the message.

Also protect the retailer: a spike of shopper interest must never turn into a spike of requests against their site.
:::

:::depth Staff | Improving the matcher without breaking history | Re-matching moves offers between products, and derived data must follow.
When a better model or rule finds that two products are one, or one is really two, history, alerts and medians are all affected.

Keep raw history keyed by offer, which never changes, and treat product grouping as a mapping with versions. Rebuild product-level views from it. Redirect merged product ids, and ask alert owners to confirm after a split instead of guessing.

Test a new matcher on a labelled set and compare precision before it touches production. Then run it in shadow, look at every match it would add or remove on popular products, and release category by category with a way back.

Keep the old mapping until the new one has been live long enough to trust, so a rollback is a pointer change and not another rebuild.
:::
