"First 1,000 customers get 50% off" is one line of marketing and a concurrency problem. Every extra redemption is money you did not plan to give away, and the calculation must still be fast enough to run on every cart edit.

> **The answer in 30 seconds.** Split preview from redemption. Preview evaluates cached rules and changes nothing. Redemption writes one row per order and coupon and raises a usage counter only while it is below the limit, with Redis in front to turn away the losers of a popular code. An unpaid redemption is reversed exactly once.

## Functional requirements

1. Create percentage, fixed, buy-one-get-one, tiered and free-shipping offers with conditions.
2. Preview a discount for a cart.
3. Redeem at checkout within total and per-user limits, and reverse if payment fails.
4. Apply stacking rules, and generate up to a million unique codes per campaign.

**Out of scope:** product prices, loyalty points and campaign emails.

**Ask before designing:** may a limit ever be exceeded, can coupons combine, and are codes shared or one per person?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Limits | A coupon is never redeemed beyond its limit | A conditional write in a durable database |
| Latency | Preview under 50 ms at p99 | Rules evaluated in memory from cache |
| Retries | One order uses a coupon once | A unique key on order and coupon |
| Availability | 99.95% | Checkout can continue without a discount |
| Predictability | The same cart always gets the same discount | A defined order of application |

## Capacity estimates

Take 100,000 active coupons, 10 million redemptions a day and about 5,000 previews a second.

| Estimate | Working | So what |
|---|---|---|
| Redemption rate | 10M ÷ 86,400 = about 116 per second, 580 at peak | One database can take the average load |
| Definitions | 100K × 1 KB = 100 MB | Every instance can cache all of them |
| One viral coupon | A 2 ms row lock allows about 500 updates per second | A hot code needs a gate in front |
| A viral rush | 100,000 people for 1,000 uses = 99% must be refused | Refuse them in memory |
| Redemption history | 10M × 150 bytes = 1.5 GB a day | Partition by time |

The sentence to say: **preview is a read-heavy rules problem, redemption is a small counter problem.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Coupon | Type, value, conditions, limits, stack group, validity, version | Id, or public code |
| Unique code | Coupon, assigned user, redeeming order | `code`, the primary key |
| Redemption | Order, coupon, user, amount, status, cart hash | Unique `(order_id, coupon_id)` |
| User usage | Times this user used this coupon | `(coupon_id, user_id)` |
| Claim | A fast, temporary claim for an order | Redis, under the coupon |

```sql
coupons (coupon_id PK, code UNIQUE, rules JSONB, max_uses, uses,
         per_user, stack_group, exclusive, starts_at, ends_at, version)
  CHECK (uses >= 0 AND (max_uses IS NULL OR uses <= max_uses))
coupon_codes (code PK, coupon_id, assigned_user, redeemed_order)
redemptions (id PK, order_id, coupon_id, user_id, code, amount_minor,
             rule_version, cart_hash, status, expires_at)
  UNIQUE (order_id, coupon_id)
  INDEX (expires_at) WHERE status = 'reserved'
user_usage (coupon_id, user_id, uses)  PK (coupon_id, user_id)
```

PostgreSQL is the truth for all of these. Redis holds copies of counters.

## API design

```
POST /v1/coupons/validate      { code, cart }
     -> { eligible, discount, reason }          no side effects
POST /v1/redemptions           { codes, order_id, cart }
     -> 201 { discounts, total } | 409 exhausted | 422 not eligible
POST /v1/redemptions/{id}/confirm
POST /v1/redemptions/{id}/reverse
POST /v1/campaigns/{id}/codes  { count } -> 202 { job_id }
```

`(order_id, coupon_id)` makes redemption idempotent. Store a hash of the cart too, so the same order with a different cart is re-evaluated or rejected, never silently given the old amount. Take the user from the session, compute the discount on the server and never accept an amount from the client.

## High-level design

### Where do you enforce the limit?

| | Database conditional update | Redis counter only | Redis gate, database guard |
|---|---|---|---|
| Correct after a crash or failover | Yes | No | Yes |
| Hot coupon throughput | Hundreds per second | Very high | Very high for the losers |
| Parts to reconcile | None | None, but it can be wrong | Counter drift |
| Choose it for | Most coupons | Soft limits | Viral limited codes |

**My advice:** start with the database, and add the Redis gate for limited, popular codes. When 100,000 people chase 1,000 redemptions, the gate rejects 99,000 of them without touching a row.

### Draw this

```board
group blue Preview path: cart engine defs
group green Redeem path: checkout gate db sweeper

cart [0,0] white: Cart | preview on each edit
engine [1,0] blue: Coupon service | rules in memory | stacking order
defs [2,0] yellow: Definition cache | refreshed in seconds

checkout [0,1] white: Checkout | order id
gate [1,1] white: Redis gate | Lua: count, user, hold
db [2,1] green: PostgreSQL | coupons, redemptions, | conditional counters
sweeper [2,2] red: Sweeper | reverses unpaid rows

admin [3,0] white: Admin and code jobs | 10K code batches
events [3,1] purple: Redemption events | from an outbox
risk [3,2] white: Analytics and fraud

cart -> engine
engine -> defs
checkout -> engine: redeem
engine -> gate: 1 claim
engine -> db: 2 commit
sweeper !> db
admin -> db
db ..> defs
db ..> events
events ..> risk
```

Build it up in this order:

1. **One coupon:** definition, eligibility check, discount.
2. **Limits:** a redemption row and a conditional counter.
3. **Failed payments:** reversal and a sweeper.
4. **Viral codes:** the Redis gate.
5. **Marketing asks:** stacking, bulk codes, analytics.

### One order, end to end

1. The buyer types a code. Preview checks cached rules and shows the saving.
2. They edit the cart. Preview runs again. Nothing is claimed.
3. At checkout the service re-evaluates against current rules, then claims a use in Redis.
4. One database transaction writes the redemption as `reserved` and raises the counters.
5. Payment succeeds and the row becomes `redeemed`. It fails and the row is reversed, returning the use.

## Deep dives

### How do you stop over-redemption?

**The obvious approach** reads the count, compares in code, then increments. A thousand requests all read 999 and all succeed.

**Instead**, insert the redemption and claim a use in one database transaction:

```sql
INSERT INTO redemptions (order_id, coupon_id, user_id, amount_minor,
                         rule_version, cart_hash, status, expires_at)
VALUES (:order, :coupon, :user, :amount,
        :rule_version, :cart_hash, 'reserved', now() + interval '15 minutes');
-- a retry hits UNIQUE (order_id, coupon_id): roll back and return the stored row

INSERT INTO user_usage (coupon_id, user_id, uses) VALUES (:coupon, :user, 1)
ON CONFLICT (coupon_id, user_id) DO UPDATE SET uses = user_usage.uses + 1
WHERE user_usage.uses < :per_user;

UPDATE coupons SET uses = uses + 1
WHERE coupon_id = :coupon AND (max_uses IS NULL OR uses < max_uses);
```

If either counter statement changes no row, roll back and the redemption disappears with it. Update the busy coupon row last, so its lock is held briefly.

The gate runs first as one Lua script over keys tagged with the coupon id. If this order already has a claim, say so. Else check both limits, increment, and record the claim with its expiry. If the database step then fails, release the claim. If Redis is down, skip it, cap concurrent attempts per coupon and let the database decide.

The claim has to be safe to repeat. Store it under the order id, so a retry finds it and does not count again:

```
if order already in claims:{c}                     return 'already'
if count:{c} >= max   or user:{c}:u >= per_user    return 'refused'
INCR count:{c}, INCR user:{c}:u
HSET claims:{c} order user,  ZADD pending:{c} expiry order
```

After the database commit, remove the order from `pending` and keep the claim. A release runs a script that decrements only if it actually deleted the claim.

**What fails next:** a failover loses recent increments and the counter reads low. More requests reach the database, which still refuses them.

> See [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state) and [Redis Patterns](/system-design/core-concepts/13-redis-patterns-for-interview-systems).

Worked case: 1,000 uses and 100,000 attempts. The gate lets 1,000 through and answers 99,000 from memory. The database sees 1,000 transactions, two seconds of work on one row at 500 a second. Without the gate, 100,000 requests queue on that row and hold connections that other checkouts need.

A second coupon on the same order goes in the same database transaction, locking coupon rows in id order so two orders cannot deadlock. Either both uses are claimed or neither is.

### What happens when the buyer never pays?

**The obvious approach** puts a 15 minute TTL on the claim and calls that the release. Expiry removes the key but does not lower any counter, so the coupon stays "used" for ever.

**Instead**, make every release an explicit, guarded step:

```diagram
 reserved ---- payment ok ----> redeemed ---- full refund ----+
    |                                                         |
    +---- declined or timed out ----> reversed <--------------+
```

Each arrow is `UPDATE ... SET status = :next WHERE id = :id AND status = :from`, and only the request that changes the row lowers the database counters. A sweeper reverses rows past `expires_at`. If the payment outcome is unknown, ask before reversing. If payment succeeds after a reversal, claim again, and if the coupon is now full, decide in advance: most businesses honour the price and log it as an exception, because the `CHECK` stops `uses` passing the limit.

A refund after payment uses the same guard, from `redeemed` to `reversed`. A retried refund event finds nothing to change. Whether a refund returns the use at all is policy: for "first order" offers, giving it back invites buy, refund, repeat.

A retry can also arrive after its own row was reversed. Do not answer it with the old success. Move the row from `reversed` back to `reserved` only by claiming a use again under the same conditions.

**What fails next:** the service dies after the Redis claim and before the database insert. No row exists, so the database sweeper never sees it. Keep unconfirmed claims in a per-coupon sorted set scored by expiry. A second sweeper takes old ones with no row and releases them in a script that decrements only if it actually removed the claim. Until then you undersell, which is the safe direction.

> This is the compensating step of a checkout [saga](/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga).

### How does preview stay fast and honest?

**The obvious approach** queries the database for the rules and the usage count on each cart edit. That is 5,000 reads a second for data that barely changes.

**Instead**, hold definitions in process memory, refreshed on change events and every few seconds as a backstop. Store rules as data:

```
{ "min_subtotal": 10000, "categories": ["audio"], "segment": "new",
  "exclude_skus": ["GIFTCARD"], "percent": 25, "max_discount": 5000 }
```

The preview needs no lock and writes nothing, so any instance can serve it. Keep the engine a pure function of cart, user facts, rules and time. Checkout then runs the very same function, and you can test it by replaying yesterday's carts. The response says which condition failed, such as "add $8 more", which sells more than a bare "not eligible".

Check the cheap conditions first, such as active dates and subtotal, then ones needing another service, such as segment. Set a short timeout and treat failure as not eligible. An unknown rule type rejects the coupon instead of being ignored.

Usage counts in preview are a hint. Say "may run out before you pay".

**What fails next:** a coupon expires or is disabled between preview and payment. Redemption reads the current version from the database, not the cache, and returns the new total for the buyer to accept. A claim made while valid stays valid until it expires.

### How do stacked discounts stay predictable?

**The obvious approach** applies coupons in the order the buyer typed them. On a $100 cart, 20% then $15 off gives $65. $15 then 20% gives $68. The same cart now has two prices.

**Instead**, fix one sequence and write it down: item-level offers, then order percentage, then order fixed amount, then shipping. Allow at most one coupon per stack group. Give "exclusive" its own flag that blocks everything else, because a stack group alone cannot express it. Cap each step so the total never goes below zero.

For automatic promotions, evaluate the legal combinations and pick the largest saving, with a fixed tie-break such as priority then id. Percentage-first is a business choice, not a law. Consistency is the requirement.

Worked case on a $100 cart with $8 shipping: a 10% item offer on a $40 item takes $4, a 20% order coupon then takes 20% of $96, which is $19.20, a $15 fixed coupon follows, and free shipping removes the $8. The buyer pays $61.80. Every step records its own amount, so a later refund knows what each line received.

**What fails next:** rounding. Work in minor units, round once per step by a stated rule, and give any remainder to the last line.

### How do you generate a million unique codes?

**The obvious approach** generates them in the request, from a counter or a timestamp. The request times out, and buyers guess the neighbours of their own code.

**Instead**, return 202 and use a background job. Draw each code from a cryptographic random source: 10 characters from a 32-letter alphabet is about 10^15 possibilities. Insert in batches of 10,000 under the primary key with `ON CONFLICT DO NOTHING`, count what was accepted, and generate replacements for collisions. Checkpoint progress so a crashed job resumes, and throttle it so checkout writes are not slowed.

Redeeming a single-use code is one conditional update inside the redemption transaction: `WHERE code = :code AND redeemed_order IS NULL`, plus the assigned user if there is one. A reversal clears it.

**What fails next:** codes leak. A single-use code limits the damage to one order, and assigning it to a user limits it further. Rate limit failed guesses anyway. With a million valid codes among 10^15, a random guess hits about once in a billion tries, so sustained guessing is visible long before it succeeds.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Redis lost | Hot codes are slower, some attempts refused | Fall back to the database with a concurrency cap, rebuild claims |
| Database primary dies | No discounts for seconds | Checkout offers to continue without one. Promote a synchronous standby |
| Coupon service down | No discount field | Same, say so plainly and never charge a promised price silently |
| Sweeper stops | A limited code looks exhausted | Alert on the oldest overdue claim |
| Bad rule published | Wrong discounts | Kill switch per coupon, earlier rows keep their rule version |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Cached definitions | Fast previews | An edit takes a few seconds to apply to previews |
| Database as the guard | Limits survive cache loss | A hot row on popular coupons |
| Redis gate | Cheap rejection of losers | A second counter that can drift |
| Claim at checkout with expiry | No use is burned by browsing | A limited offer can look exhausted while unpaid claims sit |
| Unique codes | Sharing and reuse are limited | Storage and delivery of codes |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Check the usage count, then increment" | A conditional update |
| "Redis counters enforce the limit" | Redis filters, the database enforces |
| "Apply the coupon when typed in the cart" | Preview there, redeem at checkout |
| "Coupons stack as the user adds them" | A fixed order and stack groups |
| "If the service is down, fail checkout" | Let the buyer continue without the discount, and tell them |

**How deep to go:** with one to two years of experience, separate preview from redemption and protect the limit. Senior candidates are expected to cover reversal, drift, stacking and hot codes.

## 60-second recall

- **Preview:** cached rules, no side effects.
- **Redeem:** unique order and coupon row plus conditional counters.
- **Hot code:** Redis script in front.
- **Unpaid:** guarded reversal, counted once, orphaned claims swept too.
- **Stacking:** one fixed order, exclusivity as its own flag.
- **Line to remember:** the cache may say no, only the database may say yes.

:::depth Senior | Rules that marketing can change safely | Store conditions as data, and record which version you applied.
Keep conditions as structured data: minimum subtotal, categories, user segment, first order, dates. Stop at the first failure, so you can tell the buyer why.

Do not let campaigns ship free-form code into checkout. A small set of known operators is testable, and you can show marketing a plain sentence generated from the rule.

Keep a kill switch per coupon and per campaign that takes effect within seconds.

Edits create a new version. Each redemption stores the version and the computed amount, so a dispute or a partial refund can be explained months later. Preview new rules against recent carts before turning them on, and report how much the campaign would have cost. A rule that gives 100% off by mistake is found there instead of in production.

A "first order" rule needs care. Two simultaneous checkouts both look like a first order, so give it a per-user limit of one as well.
:::

:::depth Senior | Applying promotions with no code | The engine must choose, and must choose the same way every time.
Keep the short list of active automatic promotions in memory with the rules. For each cart, drop the ineligible ones, then compare the legal sets: every exclusive offer alone, and the best stackable offer from each group together.

Trying all subsets grows as 2 to the power n, so the group rule matters: with three groups of five offers you compare a few hundred combinations at most, or simply take the best per group and verify the cap.

Show which promotions applied and, for a typed code that lost, say "you already have a better offer". An automatic promotion with a usage limit goes through the same redemption path as a code. See [shopping cart design](/system-design/problems/67-shopping-cart-system).

Cache nothing per user in this step, since the choice is cheap to recompute and a stale choice is confusing. Log which alternatives were rejected, so support can answer why.
:::

:::depth Senior | Partial refunds on discounted orders | Allocate the discount to lines at purchase time.
A $20 order-level discount on a $60 item and a $40 item splits as $12 and $8. Store that split.

Work in minor units and give the last line the remainder, so the parts sum to the discount exactly.

Returning the $40 item then refunds $32. Recomputing the coupon after the return can give a surprising result, such as the order falling under the minimum and the buyer owing money.

Buy-one-get-one needs the same care. Spread the free item's value across both, or a buyer keeps the free one and returns the paid one for full price.

Decide whether a fully returned order gives the coupon use back. Whatever you choose, make the reversal a guarded transition so two refund events cannot return two uses. Record the refund id on the redemption so the history explains itself.

Tell the buyer the refund amount before they send the parcel back, computed from the stored allocation, not from today's rules.
:::

:::depth Staff | When one coupon row is still too hot | Split the quota, and accept unfairness near the end.
If more than a few hundred successful claims a second must commit, split the limit into several counter rows, each with its own share. A claim picks one and applies the same condition. Ten rows of 1,000 uses replace one row of 10,000.

The total still cannot exceed the limit. But one row can be empty while others have quota, so retry elsewhere or move quota between rows. The last few uses become slow to find.

Per-user limits are unaffected, since they live on their own rows.

Before building it, ask whether the winners can wait in a queue for a second or two. A single consumer can then commit a hundred claims in one transaction, raising the counter once. That is usually enough, and it keeps one row and one truth.

Also check whether the hot row is really the coupon. A campaign of unique codes has no shared counter until you add a total budget on top of it.
:::

:::depth Staff | Guessing, farming and abuse | The limit per user is only as strong as the idea of a user.
Short or patterned codes get guessed, so use long random ones and rate limit failed validations by account, device and address. Return the same vague message for unknown and expired codes.

Per-user limits are bypassed by creating accounts. For high-value offers require a verified phone or a first successful payment, and watch for shared cards and addresses.

A private code posted to a coupon site shows up as a sudden rise in distinct users. Alert on that, let marketing disable it in one click, and honour claims already made.

Score asynchronously from redemption events and hold suspicious orders before shipping. Do not put a slow fraud model in the preview path.

Every one of these actions should be reversible, because a false positive here is a real customer who was promised a price.
:::
