Most designs scale by adding machines that work in parallel. A matching engine gets its speed and its fairness from doing the opposite: one thread, one order of events, no locks.

> **The answer in 30 seconds.** Split instruments into partitions. In each, a sequencer numbers every order and copies it to a standby, then a single thread matches it against an in-memory order book. The numbered log is the truth, so replaying it rebuilds the same book and the same trades.

## Functional requirements

1. Accept limit, market and stop orders, with cancel and amend.
2. Match by best price, then earliest arrival, allowing partial fills.
3. Reject risky orders before they reach the book.
4. Publish execution reports to the sender and market data to everyone.

**Out of scope:** clearing and settlement, the retail brokerage app and routing between exchanges.

**Ask before designing:** how many instruments and messages per second, what latency is measured from where to where, and may the exchange stop accepting orders rather than risk a wrong trade?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Latency | In-memory match path under 10 μs at p99.9 | No database, no locks and no garbage pauses |
| Fairness | Strict price then time priority | One place that decides the order of events |
| Determinism | Replay gives identical trades | No clock reads or randomness inside matching |
| Durability | No acknowledged order is lost | A standby holds it before you reply |
| Availability | 99.99% in market hours, recovery under 1 s | A warm standby |

A durable acknowledgement also pays for the copy to the standby, so budget roughly 8 to 32 μs for the whole acknowledgement. Do not promise 10 μs end to end.

## Capacity estimates

Take 10,000 instruments, 1 million order messages per second at peak, 200 bytes per log entry and 64 partitions.

| Estimate | Working | So what |
|---|---|---|
| Per partition | 1M / 64 = about 15.6K events per second | One thread has plenty of room |
| Log bandwidth | 1M × 200 bytes = 200 MB per second | A sequential journal handles it, a database will not |
| Market data by unicast | 5M updates × 10,000 clients = 50 billion sends per second | Use multicast |
| Cold replay of a full day | 15.6K × 23,400 s = about 365M events per partition | Too slow for a 1 s target, so keep a standby already caught up |

Say this aloud: **throughput is easy here, latency and ordering are hard**. Averages also hide skew, so a very busy symbol may need a partition to itself.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Order | Id, firm, side, price, remaining quantity, state | Order id, in a hash map to its list node |
| Price level | A first-in, first-out list of orders | Price, in a sorted map per side |
| Journal entry | The input command | `(partition, epoch, sequence)` |
| Snapshot | Books and order states at one sequence | Partition and sequence |
| Risk limits | Position, open orders, rate, kill switch | Firm, in memory |

The journal is the truth. Books are rebuilt from it, and databases are copies made later.

```
Order   { id, clientOrderId, firm, side, price (integer ticks),
          remainingQty, prev, next }
Level   { price, totalQty, head, tail }              -- arrival order
Book    { bids: sorted map, highest first
          asks: sorted map, lowest first
          byId: hash map id -> Order
          bestBid, bestAsk }                          -- cached
Session { firm, seenClientOrderIds }                  -- resend detection
```

All of this is memory owned by one thread. Everything in it, including which client order ids were already seen, is derived from the journal, so the standby has it too.

## API design

```
NewOrder      clientOrderId, symbol, side, type, price, stopPrice, qty,
              timeInForce
CancelOrder   clientOrderId, origOrderId
AmendOrder    origOrderId, newQty | newPrice
ExecReport    accepted | rejected | partialFill | filled | cancelled
```

Institutions use FIX or a binary protocol, and prices are integers in ticks. `clientOrderId` is unique per firm per day, so a resend is recognised and answered with the original order's state. If a reply never arrives, the order's state is unknown: ask for it, never assume. Offer cancel-on-disconnect, so a firm that loses its link does not leave quotes resting in a moving market.

## High-level design

### Locked database or single-threaded log?

| | Orders in a database with row locks | Sequenced log and in-memory matcher |
|---|---|---|
| Latency | Milliseconds | Microseconds |
| Priority | Depends on who gets the lock | Fixed by the sequence number |
| Recovery | The database's job | Snapshot and replay, your job |
| Choose it for | Slow marketplaces and periodic auctions | A real exchange |

**My advice:** sequenced log and one matching thread per partition. That thread owns every book in its partition. Parallel matching of one book would need locks, and would make the result depend on timing.

### Draw this

```board
group green Order path, one partition: gateway seq matcher
group purple Outbound: feed subs

clients [0,0] white: Brokers and algos | FIX or binary
gateway [1,0] white: Order gateway | auth, risk checks | per-firm throttle
seq [2,0] green: Sequencer | numbers each command | appends to journal
matcher [3,0] green: Matching thread | books in memory | price then time

later [1,1] purple: Downstream stream | clearing, audit | surveillance
standby [2,1] blue: Warm standby | same input, same books | takes over on failure
feed [3,1] blue: Market data feed | numbered multicast

db [1,2] yellow: History database | written afterwards
subs [3,2] white: Subscribers | snapshot and resend

clients -> gateway: order
gateway -> seq
seq -> matcher
matcher -> gateway: fills
seq -> standby: copy
seq ..> later
later ..> db
matcher ..> feed
feed ..> subs
```

Build it up on a real whiteboard in this order:

1. **One book:** two sorted sides and a loop that matches.
2. **Crashes happen:** number and journal every command first.
3. **Recover fast:** a standby applies the same journal.
4. **Many symbols:** repeat the whole lane per partition.

### One order, end to end

1. The gateway parses the message, checks the session and runs the firm's risk limits. A rejected order stops here and never gets a number.
2. The sequencer assigns the next number, appends the command to the journal and sends it to the standby.
3. It passes the command to the matching thread through a preallocated ring buffer.
4. The thread matches it against the book and produces fills, or rests the remainder.
5. Once the standby confirms that number, execution reports go to both firms.
6. Book changes go out on the multicast feed, and trades flow downstream to clearing and surveillance.

The latency budget, inside the exchange boundary:

| Step | Typical cost |
|---|---|
| Parse and risk checks | 1.5 to 2.5 μs |
| Sequence and append to battery-backed memory | 1 to 2 μs |
| Ring buffer and matching | 0.6 to 1.1 μs |
| Build and send the reply | 1.5 to 3 μs |

That is about 5 to 9 μs before waiting for the standby, which adds a few microseconds more.

## Deep dives

### What is inside the order book?

**The obvious approach** is a database table of orders, queried with `ORDER BY price, time`. Every incoming order becomes a sort and several locked row updates, in milliseconds. A single sorted list in memory is better but makes cancel a linear search, and cancels are a large share of traffic.

**Instead**, keep two levels of structure:

```diagram
ASKS (sells)   101.02  -> [B 300] -> [C 100]
               101.01  -> [A 200]                <- best ask
               -------------------------------
BIDS (buys)    100.99  -> [D 500] -> [E 200]     <- best bid
               100.98  -> [F 100]
```

Each side is a sorted map of price levels, each level a doubly linked list in arrival order. A hash map from order id to list node makes cancel O(1). The match loop for an incoming buy:

```
while order.qty > 0 and bestAsk exists and order.price >= bestAsk.price:
    resting = bestAsk.head
    n = min(order.qty, resting.qty)
    trade at resting.price for n            -- the resting order sets the price
    order.qty -= n ;  resting.qty -= n
    if resting.qty == 0: unlink resting ;  drop the level if now empty
if order.qty > 0 and type is limit: append to the bid level at order.price
```

Stop orders wait outside the book, keyed by trigger price. When a trade reaches that price, the matching thread releases them in a fixed order, so replay gives the same result. Reducing quantity keeps your place in line. Changing price is a cancel plus a new order at the back.

**What fails next** is memory behaviour. Following pointers misses the CPU cache. For a dense price range, an array indexed by tick is faster than a tree and uses more memory. Preallocate order objects so the hot path never allocates.

### A cancel and a fill arrive together. Who wins?

**The obvious approach** timestamps each message at the gateway and sorts by time. Gateway clocks disagree by more than the gap you are trying to resolve, and two replicas sorting live arrivals can disagree with each other.

**Instead**, whichever the sequencer numbered first wins. Not the gateway's timestamp, and not who sent it first from their own machine. All gateways feed one sequencer per partition, and the matching thread processes its output one command at a time. The loser gets a clear answer such as "too late to cancel".

This is also your answer to a regulator: the journal shows the exact order of every decision.

**What fails next** is determinism, which is easy to lose. Reading the wall clock, random numbers, iterating an unordered map or floating point prices can make the standby reach a different book. Put time **into the input**: the sequencer stamps each command, and order expiry and auction close arrive as numbered commands too.

> Ordered inputs and everything derived from them: [Derived Views](/system-design/playbooks/ordered-facts-and-derived-views).

### How do you journal without losing the latency budget?

**The obvious approach** flushes each order to disk before matching it. An NVMe flush takes roughly 5 to 20 μs, so it alone can exceed the budget, and one-at-a-time flushing caps a partition at 50K to 200K orders a second.

**Instead**, choose where "durable" lives:

| Approach | Cost |
|---|---|
| Battery-backed or persistent memory for the journal | Fastest, needs special hardware |
| NVMe with group commit | Cheaper, adds batching delay |
| Hold it in memory on two machines, flush later | Fast, loses the tail if both lose power |

Then separate matching from releasing. The matcher may run ahead, but nothing leaves until the standby has the entry:

```board
title: Nothing is visible until it is replicated
seq [0,0] green: Sequencer | assigns number 1041
matcher [1,0] blue: Matcher | computes fills for 1041
gate [2,0] red: Output gate | holds reports and data
standby [1,1] blue: Standby | stores 1041, confirms

seq -> matcher: 1041
matcher -> gate: fills
seq -> standby: 1041
standby -> gate: have 1041
```

Without the gate, a failover can erase a trade the client was told about. One confirmation can cover many numbers, so the cost stays flat as load rises.

> Background: [Write-Ahead Log](/system-design/core-concepts/23-wal-and-data-durability).

### The primary fails. How do you avoid two sequencers?

**The obvious approach** has the standby watch a heartbeat and take over when it stops. If only the link between them broke, both now accept orders, number them independently and trade the same resting shares twice.

**Instead**, a third voter decides who leads. Promotion starts a new **epoch**, and journal replicas and consumers reject anything from an older one. That is [fencing](/system-design/playbooks/control-plane-and-fencing). A sequencer that cannot reach a majority stops accepting orders. An exchange that halts is bad. One that double-fills is far worse.

The standby already holds the books, so it resumes from the last number it stored. Anything the old primary had beyond that was never released, so no client believes it happened. They see no reply, query the order and resend with the same `clientOrderId`.

**What fails next** is losing the standby. Halting is safe but harsh. If you continue alone or with another replica, record that with the voter **before** releasing anything. Otherwise a later failover could promote the stale standby and lose acknowledged trades.

A restart without a warm standby loads the last snapshot and replays the tail. Five minutes at 15.6K a second is 4.7 million events, a few seconds on one thread. That misses a 1 second target unless books replay in parallel, which is why the warm standby is the primary path.

### Where do risk checks run?

**The obvious approach** asks a risk database for the firm's position on each order. That costs milliseconds.

**Instead**, checks run in memory before sequencing, so a rejected order costs the matcher nothing. They check order size, price against a reference band, order rate, position and the kill switch.

The catch is stale exposure. If one firm's orders pass through several gateways, each sees only part of the total, and the firm can spend its limit once per gateway. Give each firm's limits **one owner**: pin its sessions to a gateway, or split the limit into fixed shares. Count open orders as exposure at acceptance, release it on cancel, and move it to position on fills.

Self-trade prevention belongs in the matcher, which alone knows that two orders from one firm are about to cross.

**What fails next** is a runaway algorithm. A per-firm rate limit sheds the flood at the edge, and a kill switch cancels that firm's resting orders through the normal journal.

### How does market data reach everyone?

**The obvious approach** pushes updates over a connection per subscriber. At 5 million updates and 10,000 subscribers that is 50 billion sends a second, and one slow reader backs up the sender.

**Instead**, send each update once to a multicast group and let the network switches copy it. Multicast drops packets, so every message carries a sequence number per channel:

- A subscriber that sees 41 then 44 asks a **retransmission server** over TCP for 42 and 43.
- If it is too far behind, it loads a **snapshot** tagged with a sequence number, then applies only later messages, buffering live ones meanwhile.

Sending two identical feeds on different network paths removes most gaps. Recovery servers run apart from the matcher, so a slow subscriber can never slow trading.

**What fails next** is a quiet channel: a lost last message creates no visible gap. Send periodic heartbeats that carry the latest number.

### What breaks, and what happens next?

| Failure | What traders see | How you recover |
|---|---|---|
| Matcher or primary host dies | A pause of under a second | Voter promotes the standby in a new epoch |
| Primary cut off from voter and standby | A short pause | The majority promotes the standby, the old primary is fenced |
| Feed packets lost | A gap in sequence numbers | Retransmit or snapshot |
| Journal device slows | Latency climbs | Fail over to the standby, replace the device |
| Downstream stream down | Clearing and surveillance lag | Replay from the journal |
| Bad code release | Wrong matches, on every replica | Halt. Replay old journals on each build before release |

The last row is the one a standby cannot save you from: determinism copies bugs faithfully.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| One thread per partition | No locks, repeatable results | One symbol cannot exceed one core |
| Acknowledge after standby copy | No lost acknowledged orders | A few microseconds per order |
| Multicast market data | One send reaches everyone | Lost packets need recovery |
| Reject during partition | No conflicting trades | Downtime for that partition |
| Database written afterwards | A fast order path | Queries lag the market slightly |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Kafka is the sequencer" | Its milliseconds miss the budget by far, so use it downstream |
| "Lock the order book" | One thread owns it, so there is nothing to lock |
| "Timestamp orders at the gateway" | Gateway clocks disagree, so one sequencer decides |
| "Run two active regions" | One sequencer per partition, with a standby nearby |
| "Send updates to each client over WebSocket" | Multicast with sequence numbers and gap recovery |

**How deep to go:** with one to two years of experience, a correct order book and a clear reason for the single thread is a strong answer. Senior candidates are expected to cover journaling, failover and fencing.

## 60-second recall

- **Lane:** gateway, sequencer, journal, standby, matching thread.
- **Book:** sorted price levels, a FIFO list per level, hash map for cancel.
- **Order:** sequence number decides every race.
- **Durability:** release nothing until the standby has it.
- **Failover:** new epoch, third voter, reject rather than split.
- **Numbers:** 1M messages a second, 64 partitions, 15.6K each, 200 MB a second.
- **Line to remember:** the log is the exchange, the book is a cache of it.

:::depth Senior | Why one thread is fast enough | Cache misses cost more than the matching itself.
A match is a few pointer moves and comparisons. At about 1 μs per event, one core handles hundreds of thousands a second, while a hot stock might send 10,000. What slows it down is waiting: locks, system calls, memory fetches and garbage collection.

Pin the thread to a core. Keep that partition's books in memory close to it. Feed it through a preallocated ring buffer so the sequencer and matcher never lock each other. Busy-spin instead of sleeping, and bypass the kernel network stack if the budget demands it.

C++, Rust or carefully written Java with no allocation on the hot path can all do this. Choose by what your team can operate, and measure the tail rather than the average.

The limit is real though: one instrument can never use two cores. Plan which symbols share a partition from yesterday's traffic, and move them between sessions, not during one. A symbol that moves takes its resting orders with it, as part of a snapshot the new partition loads.
:::

:::depth Senior | Order types are small variations of one loop | Most of them differ only in what happens to the leftover.
- **Limit, good till cancel:** match what crosses, rest the remainder.
- **Market:** ignore the price condition, never rest. Guard it with a price collar, or a thin book fills it at an absurd price.
- **Immediate or cancel:** match what you can, cancel the rest.
- **Fill or kill:** first check that enough quantity exists at acceptable prices, then execute all of it, else do nothing. Because one thread owns the book, nothing can change between the check and the execution.
- **Stop and stop-limit:** stored aside until a trade touches the trigger, then injected as a market or limit order.

A chain of stops can cascade: one triggers, trades, and triggers the next. Process them in a defined order, such as trigger price then sequence, and let the price band halt trading before a cascade runs away. Amend and cancel apply to resting stop orders too, so they need the same id lookup as the book.
:::

:::depth Senior | Proving the standby matches the primary | The standby is only useful if it reaches the same answer.
Have both publish a checksum of each book at set sequence numbers, for example every 10,000 commands. A mismatch is an alarm you want before the failover, not after.

Anything that differs between two machines breaks determinism: clock reads, random numbers, map iteration order, floating point arithmetic, or two threads touching one book. Configuration counts too. A change to a tick size or price band must be a numbered command in the journal, so both apply it at the same point.

Deploy code changes between sessions. Before release, replay several days of journals on the new build and compare every trade with the recorded output. Where the difference is intended, list it and have someone approve it. Keep the old binary ready, and remember that it must be able to read any journal the new one wrote.

The same replay is your audit tool: give it a journal and a sequence number and it shows the exact book any order saw.
:::

:::depth Staff | Halts, auctions and fair access | An exchange must sometimes stop, and must restart in a controlled way.
**Price bands** reject or pause trading when a price moves too far too fast. A halt is a command in the journal, so every replica halts at the same point.

Reopening uses a **call auction**: collect orders without matching, then pick the single price that trades the most volume. For example, if 700 shares would trade at 101 and 900 at 100, the auction opens at 100. Tie-break rules are written down in advance. The book therefore has states such as pre-open, auction, continuous and halted.

Fairness also has a physical side. Exchanges give co-located firms equal cable lengths and publish market data on the same path to all, so distance inside the building is not an edge. Inside your system, make sure no gateway has a shorter queue to the sequencer than another.
:::

:::depth Staff | Losing the whole data center | Microsecond matching and remote durability cannot both be free.
The standby usually sits in the same room, so one fire takes both. A second site receives the journal too.

Copying to it synchronously adds the round trip to every order, which is a millisecond or more for a site some distance away. That is hundreds of times the matching budget. So exchanges typically replicate asynchronously and accept that the last moments may be missing at the other site.

Then failover is not automatic. Operators halt, reconcile with members' own records of their fills, and reopen with an auction. State that recovery point openly. It is a business and regulatory decision, not something the design can hide.

Running both sites active is not an option: price-time priority needs one place that decides order per instrument. Rehearse the switch on a weekend, including the reconciliation. See [multi-region and disaster recovery](/system-design/core-concepts/38-multi-region-and-disaster-recovery).
:::
