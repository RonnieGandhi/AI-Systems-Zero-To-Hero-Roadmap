A crypto exchange is a stock matching engine, a bank ledger and a vault in one system. The engine must be fast, the ledger must be exact and the vault must survive a hacked server. Each needs a different design, and the marks are in the joins between them.

> **The answer in 30 seconds.** Reserve funds in a relational database, write the order to a replicated log for its trading pair, and match it in memory on a single thread. Settle trades afterwards with idempotent ledger entries. Keep most coins in an offline wallet.

## Functional requirements

1. Place and cancel limit and market orders on a trading pair.
2. Match by price first, then arrival time, and charge fees.
3. Show balances, open orders, trades and a live order book.
4. Deposit and withdraw coins on the blockchain.

**Out of scope:** margin and futures, identity verification and money laundering analysis. Name them as separate services.

**Ask before designing:** does the exchange hold users' keys (custodial) or do users keep them, how many orders hit the busiest pair, and must bought coins be spendable instantly? This design is custodial, so a trade is a ledger entry and only deposits and withdrawals touch a chain.

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| No overspend | A balance never goes negative from trading | Reserve before matching |
| Order durability | No accepted order lost when a host or zone fails | Replicate the log before replying |
| Latency | Accept p99 under 50 ms, matching under 1 ms | Matching in memory |
| Fairness | Same input gives the same trades | One ordered log per pair |
| Availability | 99.99% for trading | A hot standby engine |
| Custody | A hacked server cannot take most funds | Offline keys and several signers |

## Capacity estimates

Take 100,000 orders per second at peak across 500 pairs, 20,000 of them on the busiest pair, 50,000 trades per second, 16 database shards and 2 million live connections.

| Estimate | Working | So what |
|---|---|---|
| Hottest pair | 20,000 orders per second | One thread can match it, so never split a book |
| Ledger writes | 50,000 trades × 4 balance changes = 200,000 per second | Shard by user and batch |
| Per shard | (200,000 + 100,000 reservations) ÷ 16 = about 19,000 writes per second | Heavy but workable, with netting |
| Public data | 2M connections × 2 pairs × 4 updates a second = 16M messages per second | Batch every 250 ms, fan out at the edge |
| Bandwidth | 16M × 200 bytes = about 26 Gbps | About 200 gateways of 10,000 connections |

Say this aloud: **the matching engine is small, the ledger and the fan-out are big**.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Balance | Available and reserved amounts, exact decimals | User and currency |
| Order | Pair, side, price, quantity, filled, reserved left, status | Order id |
| Journal record | One new-order or cancel command | Pair and command sequence |
| Order book | Price levels, each a first-in-first-out queue | In memory, per pair |
| Ledger entry | An append-only movement of money | Unique reference |
| Deposit | Amount and confirmation state | Chain, transaction, output |

The journal is the truth about orders. The ledger is the truth about money, and balances are a running total of it. The book can be rebuilt from the journal.

```
balances    PRIMARY KEY (user_id, currency)
            CHECK (available >= 0 AND reserved >= 0)     amounts DECIMAL(36,18)
orders      PRIMARY KEY (order_id)
            UNIQUE (user_id, client_order_id)
ledger      UNIQUE (ref_type, ref_id, user_id, currency)
deposits    UNIQUE (chain, tx_hash, output_index)
journal     (pair, command_seq)          gap-free per pair
trade id    (pair, command_seq, fill_index)
```

A negative balance is possible only when the chain takes a deposit back, and that is recorded as a debt and a frozen account, not as an ordinary balance.

## API design

```
POST   /v1/orders        {pair, side, type, price, quantity}   Idempotency-Key
DELETE /v1/orders/{id}                       may lose the race to a fill
GET    /v1/orders?status=open
GET    /v1/balances      GET /v1/trades
GET    /v1/deposit-address?currency=
GET    /v1/orderbook/{pair}?depth=50         -> {seq, bids, asks}
WS     book.{pair}, trades.{pair}, private fills
POST   /v1/withdrawals   2FA, allow-listed address, Idempotency-Key
```

Send amounts as strings, never floating point. A timeout on `POST /orders` means unknown: retry with the same key or query by client order id. Reply `202`, because the fill arrives later on the private stream.

## High-level design

### Where does matching happen?

| | Database transaction per order | In-memory engine behind a log |
|---|---|---|
| Speed | Milliseconds, with lock contention on the best price | Microseconds, no locks |
| Ordering | Depends on lock timing | The log decides it |
| Recovery | The database handles it | You replay the log yourself |
| Choose it for | A small or illiquid market | A real exchange |

**My advice:** match in memory, keep money in the database. Run one thread per pair, so there are no locks and replaying the same log produces the same trades.

> The engine internals are the subject of [stock exchange matching](/system-design/problems/77-stock-exchange-matching-engine). Here, spend your time on money and custody.

### Draw this

```board
group green Order path: trader order seq engine
group grey Money and custody: watcher accounts signer

trader [0,0] white: Trader | REST and WebSocket
order [1,0] white: Order service | validate | reserve funds
seq [2,0] green: Sequencer + journal | one log per pair | replicate, then accept
engine [3,0] green: Matching engine | one thread per pair | price, then time
watcher [0,1] white: Chain watcher | waits for confirmations
accounts [1,1] yellow: Balances + ledger | PostgreSQL by user | exact decimals
settle [2,1] blue: Settlement | one half per user | unique per trade
bus [3,1] purple: Trade events | keyed by pair
signer [1,2] red: Signer | small online wallet | the rest offline
gateway [2,2] white: WebSocket gateways | to every client
market [3,2] blue: Market data | batches every 250 ms

trader -> order
order -> accounts: reserve
order -> seq
seq -> engine
engine -> bus
bus -> settle
settle -> accounts
watcher -> accounts
accounts -> signer: withdraw
bus -> market
market -> gateway
```

1. **Reserve:** money is locked before the order reaches the book.
2. **Sequence:** the log fixes the order of events and survives a crash.
3. **Match:** one thread per pair emits trades.
4. **Settle and publish:** both read the trade events at their own pace.
5. **Custody:** deposits in, signed withdrawals out.

### One order, end to end

1. A user buys 0.5 BTC with a limit of 50,000 USDT, and a taker fee of 0.15%.
2. The order service reserves 25,037.50 USDT (25,000 plus the worst-case fee of 37.50) and inserts the order in one transaction.
3. The sequencer gives it the next number, replicates it, and the client gets `202`.
4. The engine finds an ask at 49,950. The trade happens at the resting price.
5. The engine emits a trade event. The cost is 24,975 and the fee 37.4625.
6. Settlement moves money on the buyer's shard and on the seller's shard.
7. The buyer's unused 25.0375 returns to available, and both see their fills.

## Deep dives

### How do you stop spending the same money twice?

**The obvious approach** reads the balance, checks it and places the order. Two requests both read 1 BTC, both pass, and you have sold 2.

**Instead**, make the check and the change one conditional update, in the same transaction that records the order:

```sql
UPDATE balances
SET available = available - :amount, reserved = reserved + :amount
WHERE user_id = :u AND currency = :c AND available >= :amount;
-- zero rows updated means insufficient funds, so roll back
INSERT INTO orders (...);  -- unique (user_id, client_order_id)
```

Two concurrent orders queue on the same row, and the second sees the reduced balance. A limit buy reserves price times quantity plus the worst-case fee. A market buy reserves a maximum spend. A withdrawal takes only from `available`, so it cannot touch money behind an open order.

**What fails next:** a cancel racing a fill. Cancels go through the same journal as orders, so the sequence decides. The order service never releases funds on a cancel request. It releases only when the engine reports how much remained.

> See [Isolation and MVCC](/system-design/core-concepts/42-transaction-isolation-and-mvcc) and [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state).

### What happens when the engine dies?

**The obvious approach** restarts it and reloads open orders from the database. Queue order within a price is lost, and some fills may have happened that the database has not seen.

**Instead**, log every command before acting on it:

```diagram
command───►journal (leader, epoch 7)───►copies in other zones───►"accepted"
                     │
                     ├──►engine           applies in order, emits trades
                     └──►standby engine   applies the same log, stays silent

leader dies───►standby takes epoch 8───►journal refuses epoch 7 writes
```

Keep three copies across zones and accept once two have the record, so one failure neither loses orders nor stops trading. Batch appends (group commit) to afford it at 20,000 a second.

A new engine loads the latest book snapshot, which records its `command_seq`, and replays the log after it. Matching is deterministic (no clocks or random numbers inside), so it reaches the same book and the same queue order.

The new leader may republish some trades. Their ids, `(pair, command_seq, fill_index)`, come out the same, so consumers recognise repeats. A paused old leader is rejected by its **epoch**, which is [fencing](/system-design/playbooks/control-plane-and-fencing).

Snapshot often enough that replay is short. Without one, a day of commands for a busy pair is hundreds of millions of records. A standby avoids replay altogether, which is why it, and not the snapshot, gives you failover in seconds.

Scope the promise: nothing accepted is lost for a host or zone failure. A copy sent asynchronously to another region can lose the last moments, so state that separately.

### How do you settle a trade between two users?

**The obvious approach** updates both users in one transaction. Buyer and seller usually live on different shards, and a two-phase commit would hold locks across both at 50,000 trades a second.

**Instead**, note that both sides already reserved what they owe, so each half can be applied alone. On each user's shard, in one transaction:

```sql
WITH fresh AS (
  INSERT INTO ledger (ref_type, ref_id, user_id, currency,
                      available_delta, reserved_delta) VALUES ...
  ON CONFLICT DO NOTHING
  RETURNING user_id, currency, available_delta, reserved_delta
)
-- add the sum of fresh rows to balances, per user and currency
```

The unique key makes a redelivered event do nothing. `ref_type` names the side, such as `trade_buy`, so the two fee lines of one trade, or a self-trade, cannot collide. One half can finish before the other, so bought coins may be unavailable for a moment. Neither half can fail for lack of funds, and a retry always completes it.

Batch trades for about 20 ms and net them per user, counting only rows newly inserted. This also stops the fee account being a row updated 50,000 times a second.

When an order finishes, filled below its limit or cancelled, release what is left of its reservation. That event follows the order's fills in the same pair partition, so it is applied after them.

**What fails next:** a consumer dies between the two halves. Commit the queue offset only after both succeed, so the event comes back and the finished half does nothing. A reconciliation job checks that every trade has all its ledger rows, and that debits and credits for each currency add to zero.

> Compare [Distributed Transactions](/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga).

### How do deposits and withdrawals stay safe?

**The obvious approach** credits a deposit when it appears, and signs a withdrawal in the same request. The first trusts a block that may be replaced, and the second leaves nothing to check after a timeout.

A **deposit** is identified by `(chain, tx_hash, output_index)`, so rescanning a block cannot credit it twice. Credit only after enough confirmations, for example 3 blocks for Bitcoin. A chain reorganisation can still remove a transaction, so keep comparing block hashes, reverse the credit and freeze the account if the money is already gone.

A **withdrawal** is a state machine: requested (funds reserved), approved by risk checks, signed, broadcast, confirmed. Small amounts are signed automatically by the hot wallet, about 5% of assets, in hardware security modules. Large ones wait for people, and the offline wallet needs several of them.

Store the signed transaction and its hash **before** broadcasting. If the broadcast times out, the transaction may be on the chain. Look it up by its hash and rebroadcast the **same signed transaction**. Building a new one can pay twice. A transaction stuck on a low fee is replaced by one that spends the same inputs or sequence number, so only one can ever confirm.

Signing has its own duplicate trap. Give each withdrawal one signing slot, keyed by its id, so two workers cannot sign it twice. An approval that sits for hours is checked again against address screening before it is signed.

### How do you feed 2 million screens?

**The obvious approach** pushes every book change to every watcher. A busy pair changes thousands of times a second, more than any person or most clients can use.

**Instead**, build one public update per pair every 250 ms: the new total at each price level that changed. That is about 2,000 publishes a second for 500 pairs, however many people watch. Gateways subscribe to the pairs their clients want and copy the message out.

Each update carries a sequence number. A client loads a snapshot, then applies updates after the snapshot's number, and fetches a new snapshot if it sees a gap. A slow connection is dropped back to snapshots, so its buffer never grows without limit.

Private fills are low volume and concern money, so send them at once, and let a reconnecting client read the orders API.

> See [Real-Time Delivery](/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Engine dies | One pair pauses for seconds | Standby takes a new epoch and replays |
| Database shard primary dies | Those users cannot order | Promote a synchronous replica and fence the old one |
| Settlement lags | Bought coins not yet spendable | Add consumers, batch more, matching continues |
| Service dies after reserving | Funds look stuck | Void through the sequencer, then release |
| Chain node falls behind | Deposits stay pending | Switch nodes, pause crediting for that chain |
| Hot wallet anomaly | Withdrawals pause | Stop all signing, investigate |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| In-memory matching | Very low latency | You own logging, replay and failover |
| Reserve in PostgreSQL | No overspend, clear audit | A few milliseconds per order |
| Asynchronous settlement | No cross-shard locking | Balances lag trades briefly |
| Batched public data | Fan-out that fits | Up to 250 ms delay on the book |
| Small hot wallet | Limited loss if hacked | Slow large withdrawals |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Keep balances in Redis for speed" | Money is reserved in a transactional database |
| "Several threads match one pair" | One thread per pair, scale by adding pairs |
| "Kafka gives exactly-once settlement" | Events repeat, a unique ledger key absorbs them |
| "Credit the deposit when you see it" | Wait for confirmations and handle reorganisations |
| "Encrypt the private keys on the server" | Hardware signing, several approvals, mostly offline |

**How deep to go:** with one to two years of experience, reservation, a per-pair engine and a ledger make a strong answer. Senior candidates are expected to cover failover, settlement retries and wallet risk.

## 60-second recall

- **Order path:** reserve, journal, replicate, accept, match.
- **Matching:** one thread per pair, deterministic.
- **Money:** exact decimals, append-only ledger, unique keys.
- **Settlement:** two local halves, no two-phase commit.
- **Failover:** replay the log, fence the old leader.
- **Wallets:** about 5% online, sign once, rebroadcast the same transaction.
- **Line to remember:** reserve before you match.

:::depth Senior | The reservation with no order | A crash between two systems leaves money stuck.
The reserve commits, then the service dies before journaling. The funds stay reserved forever.

A sweeper finds old orders with no journal result. It must not simply release the money, because the original command might still be in flight. Instead it sends "void order X" **through the sequencer**.

```
seq 900: place X    -> later "void X" finds X: report its real state
seq 901: void X     -> later "place X" is rejected: already void
```

The log orders the two. If X was already journaled, the engine reports whether it is resting, filled or cancelled. If not, a later X is rejected. Only then release. The engine remembers voided ids, and includes them in its snapshot.

The order service writes, the sequencer decides.

The sweeper can run twice safely. A second void of the same id gets the same answer from the engine, and the release is written to the ledger under a key made from the order id, so it happens once. Alert when the sweeper finds more than a handful.
:::

:::depth Senior | Stop orders and circuit breakers | Both are engine rules, so both go in the log.
A stop order waits outside the book until the last trade price crosses its trigger. Keep triggers inside the engine, sorted by price, so that triggering is deterministic and replayable. A separate service watching the price feed would fire late, and differently on replay.

A circuit breaker pauses a pair after an extreme move, such as 10% in five minutes. During the pause accept cancels but no new matches. The engine has no clock of its own, so the reopen arrives as a command in the journal.

Reopen with a short auction that collects orders and picks the one price that trades the most quantity. That is safer than letting the first market order take whatever is left in a thin book.

Watch for cascades. One trade can trigger many stops, whose market orders move the price and trigger more. Process them one at a time in a defined order, and check the price band between each, so the breaker can stop the chain.
:::

:::depth Staff | What proof of reserves proves | Less than people think.
Publish a Merkle tree of customer balances, and let each user check that their leaf is included. Each node carries the sum beneath it, so the root states the total owed. Separately, prove control of on-chain addresses holding at least that total. See [Merkle trees](/system-design/core-concepts/27-merkle-tree).

It shows assets covered the included balances at one moment. It does not show that no accounts were left out, or that the coins were not borrowed for the day.

Internally, reconcile continuously: customer balances plus fees plus in-flight withdrawals must match on-chain holdings per currency. Treat a mismatch as an incident that pauses withdrawals.

For example, a user receives the sibling hashes and sums from their leaf to the root and recomputes it. Reject negative balances in the tree, or a fake negative account can shrink the total you appear to owe. Publish on a schedule you cannot pick on the day.
:::

:::depth Staff | When the hot wallet looks wrong | Stop first, investigate after.
Signing has its own limits per user, per hour and in total, enforced inside the signing boundary, not only in the calling service. A compromised API server then cannot exceed them. The signer should also check each request against the approved withdrawal record.

On an anomaly, a single switch stops all signing while trading continues. Sweep remaining hot funds to cold storage, rotate credentials and reconcile every signed transaction against an approved withdrawal. With $1 billion of customer assets, a 5% hot wallet caps a total breach at $50 million.

Refilling from cold takes hours of human approval, so set a floor, such as 2%, that covers a busy day. Practise the whole drill, because the first time should not be real.

Decide beforehand who may throw the switch. It should take one person to stop and several to start again. Deposits can keep arriving, so say that in the status message.
:::

:::depth Staff | What breaks at 10x | The database, long before the engine.
At 1 million orders a second, each of 16 shards takes about 60,000 reservations a second plus settlement. A disk-backed primary does not do that.

The first move is more shards, moving users in groups. The second is architectural: keep live balances in memory, one owner per user group with its own replicated journal, and write PostgreSQL afterwards as the ledger of record. It is the matching engine's pattern applied to money, with the same duties of replay and fencing.

The busiest pair would see 200,000 orders a second. Matching may still fit one core, but journal replication needs larger batches and a faster network, and it becomes the thing to measure.

Do not shard the engine first. It is the one part where splitting a pair would break price and time priority. Move read traffic for balances and history to replicas and caches early, since it costs far less than resharding and buys time while you plan the larger change.
:::
