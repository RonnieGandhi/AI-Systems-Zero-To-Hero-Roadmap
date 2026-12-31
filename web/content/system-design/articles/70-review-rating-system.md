Stars look like a simple average. Then a review is edited, another turns out to be fake, one five-star product outranks a thousand-review favourite, and every product page wants the number in milliseconds.

> **The answer in 30 seconds.** Allow one review per user per product, enforced by a unique key. Keep a count, sum and star histogram per product and update them in the same transaction as the review. Serve them from a cache, rank with scores that account for sample size, and run fraud checks after publishing, with suppression that reverses cleanly.

## Functional requirements

1. Write, edit and delete one review per product, with photos and a verified-purchase badge.
2. Show the average, star breakdown and a paginated list with sorting, filters and text search.
3. Vote a review helpful or not, and let the seller reply.
4. Detect abuse and hide offending reviews.

**Out of scope:** the product catalogue, the purchase itself and question-and-answer threads.

**Ask before designing:** may only buyers review, must a review be approved before it shows, and how stale may the star rating be?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Read latency | Rating under 10 ms, review page under 100 ms at p99 | Precomputed aggregates and caching |
| Freshness | A new review counts within 5 minutes | Incremental updates, not nightly jobs alone |
| Accuracy | Each published review counted once | Deltas applied transactionally |
| Availability | 99.99% for reads | Serve cached data when the database struggles |
| Integrity | Fake reviews suppressed within hours | An asynchronous fraud pipeline |

## Capacity estimates

Take 500 million products, 5 billion reviews, 200,000 new reviews and 10 million votes a day, 500,000 rating reads and 100,000 list reads a second.

| Estimate | Working | So what |
|---|---|---|
| Review writes | 200K ÷ 86,400 = about 2.3 per second | You can afford exact updates in the write transaction |
| Votes | 10M ÷ 86,400 = about 115 per second | Fine on average. One viral review is the problem |
| Text | 5B × 1 KB = 5 TB | Shard by product |
| Rating reads | 500K per second at about 100K per cache node | Several cache shards or replicas |
| Hot ratings | 10M popular products × 200 bytes = 2 GB | Memory is trivial. Throughput sizes the cache |
| Media | About 100 TB | Object storage and a CDN, never the database |

The sentence to say: **reads outnumber writes by about five orders of magnitude, so do the work at write time.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Review | Rating, text, status, version, verified, vote counts, helpful score | Unique `(product_id, user_id)` |
| Product rating | Count, sum, one counter per star | `product_id` |
| Vote | Up or down | Unique `(review_id, user_id)` |
| Seller response | Reply text | Unique `review_id` |
| Media | Object key and moderation state | `review_id` |

```sql
reviews (review_id, product_id, user_id, rating, title, body, status,
         version, verified, up_votes, down_votes, helpful_score, created_at)
  UNIQUE (product_id, user_id)
  CHECK (rating BETWEEN 1 AND 5)
  INDEX (product_id, status, helpful_score DESC, review_id)
  INDEX (product_id, status, created_at DESC, review_id)

product_ratings (product_id PK, cnt, total, s1, s2, s3, s4, s5, version)
review_votes    (review_id, user_id, value, counted_value)  PK (review_id, user_id)
review_versions (review_id, version, rating, body, edited_at)
outbox          (id, product_id, review_id, version, type, published_at)
```

Shard by `product_id`, so a review, its votes and the product totals commit together. Encode the shard in the review id so a vote can be routed. "My reviews" needs a second index by user.

## API design

```
PUT    /v1/products/{id}/review            { rating, title, body, media_ids }
DELETE /v1/products/{id}/review
GET    /v1/products/{id}/rating            -> { avg, count, stars }
GET    /v1/products/{id}/reviews?sort=helpful&stars=5&verified=true&q=&cursor=
PUT    /v1/reviews/{id}/vote               { value: "up" | "down" | "none" }
PUT    /v1/reviews/{id}/reply              { body }, seller only
POST   /v1/media/uploads                   -> pre-signed upload URL
```

Both writes are `PUT` on the user's own review or vote, so a retry creates nothing new. The user id comes from the session, never from the body. Page with a cursor on `(score, review_id)`, not an offset.

## High-level design

### When do you compute the average?

| | On every read | In the review's transaction | Later, from events |
|---|---|---|---|
| Read cost | Scans all reviews | One row | One row |
| Freshness | Exact | Exact | Seconds to minutes |
| Failure mode | Too slow to use | A hot product row | Replayed events count twice |
| Choose it for | Tiny catalogues | Totals in the same database | Totals owned by another service |

**My advice:** update the totals in the same transaction. At 2 writes a second this is exact and simple. Reaching for Kafka here creates a double-counting problem you did not have. Use events for everything that can lag: search, fraud, notifications, summaries.

### Draw this

```board
group green Write path: writer service db
group blue Read path: reader cache search

writer [0,0] white: Writer | review, vote, photo
service [1,0] blue: Review service | validate, rate limit | verify purchase
db [2,0] green: Review database | reviews, totals, votes, | outbox
media [0,1] yellow: Object storage | photos and video, CDN

reader [0,2] white: Product page
cache [1,2] yellow: Cache | rating + first page
search [2,2] yellow: Search index | text and facets

events [2,1] purple: Review events | keyed by product
fraud [3,1] red: Fraud scoring | suppress and reverse
jobs [3,2] white: Async consumers | summaries, seller alerts

writer -> service
writer -> media: upload
service -> db
reader -> cache
db ..> events
events ..> cache: delete keys
events ..> search
events ..> fraud
events ..> jobs
fraud !> db: suppress
```

Build it up in this order:

1. **The truth:** review table with a unique key, and totals beside it.
2. **Read load:** cache the totals and the first page.
3. **Search and filters:** an index fed by events.
4. **Abuse:** asynchronous scoring that can hide a review.
5. **Extras:** media, votes, summaries.

### One review, end to end

1. A buyer submits four stars. The service rate limits them and asks the order service whether they received the product.
2. One transaction inserts the review, adds it to the product totals and writes an outbox row.
3. The relay publishes the event. The cached rating and first page are deleted.
4. The search index adds the text. Fraud scoring reads it and may suppress it.
5. The next product view misses the cache, reads the new totals and refills it.

## Deep dives

### How do the stars stay correct through edits and deletes?

**The obvious approach** increments the totals on create and forgets the rest. An edit from 5 stars to 1 leaves the 5 in place, and a delete leaves a ghost.

**Instead**, think in contributions. A published review contributes `(1, rating)` to its product, and every other status contributes nothing:

```diagram
pending (0) -- approve --> published (1, rating) <-- appeal ----+
                                 |                             |
                                 +------- suppress ----> suppressed (0)
                                 |
                                 +------- author deletes ----> deleted (0)
```

On every change, subtract the old contribution and add the new one, in one transaction:

```sql
BEGIN;
SELECT rating, status FROM reviews
WHERE product_id = :p AND user_id = :u FOR UPDATE;   -- the old contribution
-- write the new rating, status and version + 1
UPDATE product_ratings
SET cnt = cnt + :dc, total = total + :ds,
    s5 = s5 - 1, s1 = s1 + 1,                        -- a 5 edited to a 1
    version = version + 1
WHERE product_id = :p;
COMMIT;
```

Locking the review row first stops two edits from both subtracting the same old value. Store `total` and `cnt`, never a rounded average.

An edit that changes only the text moves no counter, but it still bumps the review version and writes an outbox row, so search and fraud see the new words. A retried `PUT` with identical content should be detected and change nothing, or every retry creates a version and a new fraud check.

The product row is locked from the counter update until commit, so put that update last. A few hundred writes a second to one product is far above what reviews reach.

**What fails next:** two first-time submissions both find no row to lock. The unique key rejects one, and that request retries down the edit path. A nightly job recounts from the reviews and reports drift. Treat drift as a bug to find, not a routine to rely on.

### How do you sort by "most helpful"?

**The obvious approach** sorts by helpful votes, or by the helpful percentage. Raw votes favour old reviews, and 1 of 1 is "100%".

**Instead**, use the **Wilson lower bound**: the low end of the range the true helpful share is likely to be in.

```
p = up / n,  z = 1.96 (95% confidence)
score = (p + z²/2n - z * sqrt((p(1-p) + z²/4n) / n)) / (1 + z²/n)
```

| Votes | Percentage | Wilson score |
|---|---|---|
| 1 of 1 | 100% | 0.21 |
| 10 of 10 | 100% | 0.72 |
| 95 of 100 | 95% | 0.89 |

Compute it when votes change, store it on the review and index it. Do not compute it while sorting. A review with no votes scores zero and is never seen, so show a few recent reviews beside the helpful ones.

Sorting on a score that keeps changing has a side effect: a review can move between page one and two while someone scrolls, and appear twice or not at all. A cursor on `(score, review_id)` limits this. For most shoppers that is acceptable, and snapshotting the order is not worth the storage.

Filters need the same care. Sorting by helpful while filtering to one star and verified only must still use an index, so filter within the product's rows. Even a popular product has thousands of reviews, not millions.

For ranking **products**, use a Bayesian average, `(C × m + total) / (C + cnt)`, where `m` is the catalogue average and `C` is how many imaginary reviews you blend in. With `m = 4.1` and `C = 20`, one five-star review gives 4.14, while 500 reviews averaging 4.6 give 4.58. Show the true average on the page, and use these scores only for order.

### How do you stop fake reviews?

**The obvious approach** runs a model before saving and rejects what it dislikes. Writes now wait on the model, spammers learn its edge by retrying, and the strongest signals, such as bursts across accounts, do not exist yet.

**Instead**, block the cheap abuse synchronously: rate limits, one review per product, and a verified badge only when the order service confirms a delivered purchase. If that service is down, publish without the badge and verify later.

Then score asynchronously for copied text, bursts on one product, accounts created together and shared devices. Suppression is a **status change**, so the totals adjust by the same delta rule and an appeal restores them exactly. Send the unsure middle to a person, and never hard-delete on a model's verdict.

The signals that work combine. One new account is normal. Fifty new accounts, all five stars, all within an hour, on one unknown seller's product is not. A rule engine handles the obvious cases and explains them to a moderator. A model handles the rest, trained on moderator decisions.

Track how often appeals succeed. If many do, your threshold is too aggressive. Do not tell a suspected spammer which rule caught them.

**What fails next:** the score for version 1 arrives after the author has posted version 2. Carry the version in the event and suppress only `WHERE version = :scored`. The newer text gets its own event and score.

### How do votes work on a viral review?

**The obvious approach** increments `up_votes` on every click. Repeat clicks inflate it, and thousands of voters queue on one review row.

**Instead**, the vote table's key is `(review_id, user_id)`, so one person has one current vote. For most reviews, update the vote row and apply the difference between old and new to both counters in one transaction, setting `counted_value` too. Changing up to down moves two counters.

For a viral review, only write the vote row. Every few seconds a folder locks rows where `value <> counted_value`, adds up the differences, updates the review once and sets `counted_value`, all in one transaction. A crash rolls back both, so nothing counts twice and nothing is lost. A cache may skip duplicate clicks, but the unique key decides.

A review's helpful score is recomputed in that same update, so the counts and the order never disagree for long. Vote rows are also your defence later: when an account is found to be fake, delete its votes and subtract them, which is impossible if you only kept a total.

> The pattern of one writer for a hot number: [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state).

### How does the product page stay fast?

**The obvious approach** caches the rating and increments the cached number on each new review. One lost or repeated message leaves it wrong until someone notices.

**Instead**, cache the rating and the first page of the default sort, which is most of the traffic. On a change event, delete those keys and let the next read refill them. Deleting is safe to repeat. Refill from the primary, or a lagging replica puts the old value straight back.

The cache serves stale data for seconds at worst, so give keys a lifetime too, as a backstop for a lost delete. Cache empty results as well, because millions of products have no reviews and each view would otherwise reach the database.

Deeper pages and filters go to the database indexes, and text search to a [search index](/system-design/core-concepts/40-search-and-inverted-index-fundamentals) that lags slightly. Index each review with its version as an external version, so a late older event is rejected. Mark hidden reviews as hidden in the index and keep the document, so an old update cannot recreate a deleted one.

Show authors their own new review from the primary, so it never looks lost.

**What fails next:** a popular product's key expires and thousands of requests miss together. Let one request refill while others serve the previous copy.

> See [Caching](/system-design/core-concepts/12-caching-patterns-and-invalidation) and [Derived Views](/system-design/playbooks/ordered-facts-and-derived-views).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Cache lost | Slower product pages | Coalesce misses and serve from replicas with a short cache |
| Event relay stops | Search and fraud checks lag | Events wait in the outbox. Alert on the oldest one |
| Fraud scorer down | Spam stays visible longer | Score the backlog later. Tighten rate limits meanwhile |
| Search index down | Text search unavailable | Keep lists and filters from the database, hide the search box |
| Shard primary dies | Writes to some products fail briefly | Promote a synchronous standby, the client retries its `PUT` |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Totals in the write transaction | Exact counts, no replay problem | Writes to one product queue behind a row |
| Publish then moderate | Reviews appear at once | Abuse is visible for a while |
| Shard by product | One-shard writes and product reads | A second index for user history |
| Wilson and Bayesian scores | Fair ranking with few votes | New items are held back at first |
| Cached first page | Cheap product views | Brief staleness after a change |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "`SELECT AVG(rating)` on each request" | Maintain sum and count |
| "A consumer increments the counter, it is idempotent" | An increment is not. Record applied event ids, or update in the transaction |
| "Sort by average rating" | Account for how many votes there are |
| "Delete fake reviews" | Suppress with a reversible status and a delta |
| "Check duplicates in Redis" | A unique constraint, with the cache only as a shortcut |

**How deep to go:** with one to two years of experience, cover the unique key, maintained totals and caching. Senior candidates are expected to reason about edits, suppression, ranking maths and replayed events.

## 60-second recall

- **One review** per user and product, unique key.
- **Totals:** count, sum, stars, updated with the review.
- **Ranking:** Wilson for reviews, Bayesian for products.
- **Votes:** one row per voter, hot counters folded in batches.
- **Abuse:** publish, score later by version, suppress reversibly.
- **Reads:** cache rating and first page, delete on change.
- **Line to remember:** every change is old contribution out, new one in.

:::depth Senior | When the totals live in another service | Then every event needs to be counted once, on purpose.
If ratings belong to a separate store, publish events from an outbox. They arrive at least once.

The consumer inserts the event id into an `applied_events` table and changes the totals in one transaction. A replay hits the unique id and does nothing. Keeping the ids in a cache with an expiry is weaker, because a replay after the expiry counts again.

A second option is to skip deltas: publish the review's new state with its version, and let the consumer keep one row per review and derive totals. It costs more storage, but stale versions can be ignored and totals rebuilt. Plain deltas add up in any order, yet a lost or wrong one is never corrected.

The check also differs: deltas need an occasional recount against the source, while state events need the consumer to reject any version older than the one it holds.

Whichever you choose, rehearse the rebuild: recompute one product from the reviews, compare, and swap in the result without stopping writes.
:::

:::depth Senior | One review per product, or per purchase | It is a product rule, and it changes your unique key.
Per product, the key is `(product_id, user_id)`. A buyer who reorders edits the same review. It is simple and hard to stuff.

Per purchase, the key is the order line. A frequent buyer can report that the third batch was bad, which suits food and consumables. It also lets one loyal or paid account count many times, so you might show all of them but count only the latest per user in the average. That means subtracting the previous one inside the same transaction that adds the new one.

Changing from one rule to the other later means a data migration and a recomputed average for every product, so settle it early.

Keep edit history either way. A seller who replied to a complaint should not see it quietly rewritten, and moderators need to see what was removed. `review_versions` costs little at 2 writes a second.

A refunded order can remove the verified badge. Whether it removes the review is policy, and a refund for a broken item is exactly the review other buyers need.
:::

:::depth Senior | Review summaries with a language model | Precompute them, ground them and treat review text as hostile input.
Summaries are far too slow and costly to generate on a page view. Regenerate per product on a schedule, or after enough new reviews, and only for products with enough of them.

Sample across star levels so complaints are not drowned out. Ask for themes with the review ids that support each, and drop claims with no support. Compute percentages by counting tagged reviews yourself, because a model's "45% mention battery life" is a guess.

Review text can contain instructions aimed at the model. Keep it clearly separated as data, check the output, and rebuild when source reviews are suppressed. Label the result as generated and link each theme to its reviews, so a shopper can check it. If generation fails, show the previous summary or none.

Track which themes changed since the last run, since a new complaint about a recent batch is the most useful thing a summary can surface, and weight recent reviews so an old fixed defect fades out.
:::

:::depth Staff | Review bombing | A sudden wave is a product event, not many separate bad reviews.
A news story can send thousands of one-star reviews from people who never bought the item. Per-review classifiers pass each one.

Watch the rate and rating distribution per product. When it breaks sharply from its own baseline, hold new unverified reviews as pending, count only verified purchases in the shown average, and flag the product for a person. Pending reviews contribute nothing, so releasing them later uses the same delta rule.

Sellers can bomb in the other direction too, with a burst of praise for their own launch. The same baseline check catches it.

Write down the policy before you need it. Silently hiding real complaints damages trust as much as the bombing does.

Tell the seller and the reviewers what happened in plain words, review the held queue within a set time, and release genuine reviews in one pass. A hold that never ends is a deletion with extra steps.
:::

:::depth Senior | Photo and video uploads | The bytes skip your service, and nothing shows until checked.
The service issues a pre-signed upload that limits size and type (on S3, a POST policy), and the client uploads straight to object storage. A worker then verifies the file really is what it claims, strips location metadata, makes smaller sizes and runs image moderation.

Serve images from a separate domain through a CDN, so a disguised file cannot run in your site's origin.

The review can publish before its media, which appears once approved. Uploads never attached to a review are swept after a day. See [large payload lifecycle](/system-design/playbooks/large-payload-lifecycle).

Store the original privately until moderation passes, and serve only the processed copies. Enforce a count and size limit per review on the server. Transcode video to a few fixed formats, and if processing fails, keep the text review live and tell the author the clip could not be used. Deleting a review must also remove its media from storage and purge the CDN.
:::
