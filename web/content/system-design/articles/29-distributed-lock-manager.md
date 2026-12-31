A lock inside one program is easy, because the lock and the code that holds it live and die together. Across machines, the holder can freeze, lose the network or outlive its lock, and still believe it is in charge.

> **The answer in 30 seconds.** Store each lock in a consensus store such as etcd or ZooKeeper, with a lease so a dead holder lets go. Give every grant a number that only goes up. Make the protected resource reject numbers older than the newest it has seen. The lock limits who tries, and the check stops who is stale.

## Functional requirements

1. Acquire a named exclusive lock, with or without waiting, for a limited lease.
2. Let only the owner renew or release it.
3. Free it if the owner dies.
4. Return a token for each grant.

**Out of scope:** stopping a frozen process from running, because nothing outside that process can. Reentrant, read-write and semaphore variants are follow-ups.

**Ask before designing:** what breaks if two clients hold the lock at once, how long is it held, and can the protected resource check a number on each write?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Safety | One owner per lock, stale writes rejected | Consensus plus a token the resource checks |
| Unsure | Refuse rather than guess | A minority side grants nothing |
| Latency | Grant under 10 ms at p99 in one region | Members close together |
| Load | 100,000 lock operations a second at peak | Several consensus groups |
| Liveness | A dead holder's lock frees within 30 s | Every lock is a lease |

## Capacity estimates

Take half acquires and half releases, with a 5 second hold.

| Estimate | Working | So what |
|---|---|---|
| Locks held | 50,000 acquires a second × 5 s = 250,000 | × 200 bytes = 50 MB, memory is irrelevant |
| Writes | 100,000 a second ÷ about 10,000 per consensus group | About 10 groups, each owning some lock names |
| Heartbeats | One session or lease per client, not per lock | Renewal traffic grows with clients |

Say this aloud: **the limit is consensus writes, not memory**, because every acquire and release must reach a majority and be flushed to disk. The 10,000 per group is a planning assumption to benchmark.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Lock | Owner id, lease id, token | Lock name |
| Lease | Time to live, renewed by the client | Lease id |
| Waiter | Its place in the line | Lock name and creation order |
| Fence | Newest token the resource has accepted | A column on the protected row |

The first three live in the consensus store. The fence lives in **your** database, which is the point of the design.

```
consensus store
  /locks/acct-42           value = owner id, attached to lease 7f3a
                           create revision 33  <- the token
  /queue/acct-42/<lease>   one key per waiter, ordered by create revision
  lease 7f3a               ttl 30 s, expiry removes its keys

your database
  statements (id PK, body, fence BIGINT NOT NULL DEFAULT 0)
```

The owner id is unique per process and per attempt, so a client can tell its own grant from anyone else's.

## API design

```
POST   /v1/leases        {ttl_ms}                   -> {lease_id}
POST   /v1/leases/{id}/renew
POST   /v1/locks/{name}/acquire
       {lease_id, owner_id, wait_ms}                -> {token} | 409 held
DELETE /v1/locks/{name}  {owner_id, token}
GET    /v1/locks/{name}                             -> {owner_id, token}
```

- Release must **compare the owner first**. A plain delete from a client whose lease already ran out removes the lock that now belongs to someone else.
- A timed-out acquire may have succeeded. Read the lock and compare the owner id before retrying, or you wait on yourself.
- A renewal that fails or times out does not extend anything. The old deadline still stands.

## High-level design

### What breaks if two clients hold it?

Ask this first. It picks the design.

| | Lock for efficiency | Lock for correctness |
|---|---|---|
| Two holders cause | The same work done twice | Corrupted data or money lost |
| Store | One Redis instance | etcd or ZooKeeper, 3 or 5 nodes |
| Cost per grant | Under 1 ms | A few ms |
| After a failover | A lock can vanish | A granted lock survives |
| Example | Rebuilding a cache entry | Rewriting an account statement |

**My advice:** design the correctness version, and say that one Redis `SET NX` is the right answer when a duplicate only wastes work. Do not pay for consensus to protect a thumbnail job.

### Draw this

```board
group green Consensus group: leader f1 f2

clientA [0,0] white: Client A | holds token 33 | then freezes
leader [1,0] green: Leader | lock table + leases | token only goes up
f1 [2,0] white: Follower 1 | logs every grant
f2 [3,0] white: Follower 2 | takes over if needed
db [0,1] yellow: Protected database | refuses older tokens
clientB [1,1] white: Client B | next holder | writes with token 34
ext [1,2] white: Outside API | cannot check tokens | send idempotency key

clientA -> leader: lock
clientB -> leader: acquire, renew
leader -> f1
leader -> f2
clientA !> db: stale
clientB -> db
clientB -> ext
```

Build it in this order:

1. Client and lock service, with a lease.
2. Three or five members, so a lost node does not lose grants.
3. The protected database and the token check. This is the important arrow: the lock service is **not** in the path of the writes it protects.

### One critical section, end to end

1. The client creates a lease of 30 seconds and notes the time on its own monotonic clock before sending.
2. It asks to create `/locks/acct-42` attached to that lease, only if the key is absent.
3. The leader appends the write to its log. A majority stores it, then the leader answers with revision 34.
4. The client writes 34 into the protected row, then reads the data it needs.
5. It does the work, renewing the lease every 10 seconds.
6. Each write to the database carries 34 and is refused if the row has seen a higher number.
7. It deletes the lock, only if the owner still matches. The next waiter is woken.

## Deep dives

### How is a grant made safely?

**The obvious approach** reads the lock, sees it free and then writes it. Two clients both see it free, and the second write silently takes it from the first.

**Instead**, make "check and create" one operation that the store applies in log order. In etcd that is a transaction:

```
IF   create_revision("/locks/acct-42") == 0        -- key absent
THEN put("/locks/acct-42", ownerId, lease=7f3a)
ELSE get("/locks/acct-42")                         -- who holds it
```

Because every member applies the same log in the same order, exactly one of two racing transactions finds the key absent. Release is the mirror image: delete only if the key's create revision is still 34.

The Redis advisory version needs the same two properties:

```
acquire:  SET lock:acct-42 <ownerId> NX PX 30000
release:  if GET lock:acct-42 == ownerId then DEL lock:acct-42   -- one Lua script
```

Run the release as a script. With a separate `GET` and `DEL`, the lock can expire and be taken by another client between the two, and you delete theirs.

**What breaks in Redis:** replication is asynchronous. The primary grants the lock and dies before the replica hears of it. The promoted replica grants it again, so two clients hold it with no pause and no bug in your code. That is acceptable for a cache rebuild and not for money.

> Compare the two stores in [Redis patterns](/system-design/core-concepts/13-redis-patterns-for-interview-systems) and [coordination and discovery](/system-design/technologies/coordination-and-discovery).

### Why is a lease not enough?

A lock with no expiry is stuck forever if its holder crashes. So every lock is a lease. Expiry frees dead holders, and it can also free a holder that is only paused.

```diagram
Client A           Lock service         Client B          Database
    │     token 33      │                   │                 │
    │◀──────────────────┤                   │                 │
    │ freezes           │ lease expires     │                 │
    │                   │     token 34      │                 │
    │                   ├──────────────────▶│                 │
    │                   │                   │ write with 34   │
    │                   │                   ├────────────────▶│ ok
    │ wakes up          │                   │                 │
    │ write with 33     │                   │                 │
    ├───────────────────┼───────────────────┼────────────────▶│ refused
    ▼                   ▼                   ▼                 ▼
```

A garbage collection pause, a swapping host or a stalled network can all do this. No lease length is long enough to rule it out. The defence is at the destination:

```
UPDATE statements
SET    body = :body, fence = :token
WHERE  id = :id AND fence <= :token
```

No row changed means you no longer hold the lock. Use `<=`, not `<`, so the current holder can write more than once.

When the critical section touches several rows, keep one fence row for the resource. In the same transaction, run the fence update first and continue only if it changed a row. The row lock then holds back a competing writer until you commit.

**The subtle part:** the database refuses 33 only after it has seen 34. So a new holder should first write its token to the row, and only then read and work. A late write from the old holder can no longer slip in between.

If the protected thing cannot check a token, such as an email provider, a lock cannot make the action safe. Use an idempotency key there instead.

> This is [leases and fencing](/system-design/playbooks/control-plane-and-fencing). The wider pattern is [safe commands and exclusive state](/system-design/playbooks/safe-commands-and-exclusive-state).

### How long should a client trust its lock?

**The obvious approach** starts a 30 second timer when the grant arrives. If the reply took 4 seconds, the server started counting 4 seconds earlier than you did, and you work on after it has given the lock away.

Count the lease from the moment the request was **sent**, using the machine's monotonic clock, not the wall clock, which can jump when it is synchronised.

```
sent = monotonic.now();  grant = acquire(ttl = 30s)
deadline = sent + 30s - margin(2s)
every 10s:  t = monotonic.now();  if renew() ok: deadline = t + 30s - 2s
before each step:  if monotonic.now() >= deadline: stop
```

A renewal sets the expiry to 30 seconds from now. It never stacks up. Renewing at a third of the lease leaves room for two failures.

Run renewal on its own timer, but let it stop. If the work thread is deadlocked, a renewal thread that keeps going holds the lock for ever. Cap the total hold time, and end renewal when the work stops making progress.

The stores differ in what they tell you. An etcd client renews a **lease**, and every key attached to it lives or dies together. A ZooKeeper client keeps a **session**, and its temporary nodes go when the session expires. A client that is merely disconnected cannot tell whether that has happened, so treat "disconnected" as "I may not hold the lock" and stop until it has reconnected and checked.

**What this does not fix:** the process can freeze between the check and the write. The deadline stops honest, healthy clients early. The fence stops the rest.

Choosing the lease length is a trade. At 30 seconds, work can stall that long after a crash. At 2 seconds, an ordinary pause or a slow disk hands the lock to someone else while the holder is fine.

### Who goes next when a lock is busy?

**The obvious approach** has every waiter retry every 100 ms. With 500 waiters that is 5,000 requests a second against your consensus store, for one lock, and the unluckiest waiter may never win.

For light contention, try once, then retry with growing delays and random jitter. It is simple and unfair.

If order matters, each waiter creates its own temporary key under the lock. The oldest holds the lock, and each waiter watches **only the one just ahead**.

```
put /queue/acct-42/<my lease>          -> my create revision 57
loop:
  ahead = newest key under /queue/acct-42/ with create revision < 57
  if none: if my own key still exists, I hold the lock, token = 57
  else:    wait until that key is deleted, then loop
```

One release then wakes one client, not 499. The loop matters. A waiter that wakes must list again, because the client ahead may have given up while the holder is still working. If a waiter dies, its lease expires, its key goes and the one behind looks further up the line.

**What breaks:** a queue of 500 holding for 5 seconds each is a 40 minute wait. Set a maximum wait, and treat a long queue as a design problem, not a locking problem.

### Do you need a lock at all?

Often the best answer is no, and saying so scores well.

| You want | Simpler tool |
|---|---|
| One row changed safely | Conditional update on a version column |
| One booking per seat | Unique constraint |
| A counter that must not go negative | `UPDATE ... WHERE balance >= :amount` |
| One worker per customer at a time | A queue partitioned by customer, still with a fence on writes |

Each of these puts the check where the data is, so there is no gap between deciding and writing. A lock earns its place when the work spans systems that share no transaction, or when redoing it is expensive.

> See [isolation and MVCC](/system-design/core-concepts/42-transaction-isolation-and-mvcc) for what a database already guarantees.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Holder crashes | Others wait up to the lease length | Lease expires, next waiter is woken |
| Holder pauses past its lease | Its writes are refused | It re-acquires and redoes the work from fresh data |
| Leader dies | Grants pause for a second or two | A new leader is elected, and etcd restarts lease timers, so locks last a bit longer |
| Majority lost | All acquires and renewals fail | Fail closed. Holders stop at their deadline. Restore members |
| Network split | The smaller side refuses everything | Clients there reconnect to the majority side |
| Herd on one hot lock | Store latency rises for every lock | Queue the waiters, then split or remove the lock |

A cluster of 5 survives two lost nodes. Never "proceed without the lock" for correctness work, even when an availability target is under pressure.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Consensus store | Grants survive node failure | A few ms per grant and a write ceiling |
| Short lease | A dead holder is replaced quickly | More renewals and false expiry |
| Fencing at the resource | Safety even with paused holders | The resource must store and check tokens |
| Numbered waiter queue | Fairness and no herd | More writes and more state |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "`SET NX` with a TTL, done" | Say what happens when it expires while the holder is still working |
| "Redlock is safe, three of five agreed" | A majority does not stop a paused holder |
| "We will set a long TTL" | Any TTL can be outlived, so fence at the resource |
| "Release the lock with `DEL`" | Delete only if you still own it |
| "If locking fails, carry on" | Fail closed for correctness work |
| "The lock service blocks the stale write" | It never sees the write. The database must refuse it |

**How deep to go:** with one to two years of experience, leases, owner-checked release and the reason for fencing are a strong answer. Senior candidates are expected to draw the paused holder unprompted and size the consensus writes.

## 60-second recall

- **First question:** efficiency or correctness?
- **Store:** consensus cluster, 3 or 5 nodes. One Redis only for advisory locks.
- **Lease:** 30 seconds, renewed every 10, compare owner on release.
- **Token:** goes up with every grant, checked by the resource with `<=`.
- **Waiters:** jittered retry, or a queue watching the predecessor.
- **No majority:** grant nothing.
- **Line to remember:** a lease can be outlived, so fence.

:::depth Senior | Redlock, stated fairly | A majority of Redis nodes is still a bet on timing.
Redlock takes the same lock on a majority of, say, five independent Redis primaries. It subtracts the time spent acquiring, plus an allowance for clock drift, from the TTL. With a 10 second TTL, 40 ms spent acquiring and a 100 ms drift allowance, the client may trust the lock for 9.86 seconds. If it fails to get three, it releases all five.

It survives one or two nodes failing, which a single instance does not. But it is only as safe as its timing assumptions. A client can pause after checking the remaining time, a server clock can jump and expire a key early, and a node that restarts without its data can grant the same lock again. Delaying a restarted node for longer than the TTL covers that last case.

It also issues no ordered token, so the resource has nothing to check.

Use it, if at all, for efficiency. For that job one instance is usually enough, and it is one thing to operate, not five.
:::

:::depth Senior | Where the token really comes from | It must be ordered across every grant the resource will ever see.
In etcd, use the revision that created the lock key. The revision increases on every change across the whole cluster, so a later grant always gets a larger number, even after a leader change.

In ZooKeeper, each node records the transaction id that created it (`czxid`), which also increases across the cluster. The sequence suffix on a node name only orders siblings under one parent, and can restart if that parent is removed and created again. A resource that remembers 57 would then refuse every new holder.

A counter in a Redis instance that fails over asynchronously can go backwards, which defeats the whole check.

A database sequence works too: issue the token from the same database that enforces it. But then ask why you need a separate lock service, since a row in that database can often be the lock as well. Say that out loud.
:::

:::depth Senior | Reentrant and read-write locks | Both are bookkeeping on top of the same lease.
A **reentrant** lock stores the owner and a count. The same owner acquiring again increases it, and only the final release frees the lock. The count must change atomically with the owner check, and the token stays the same for the whole nest. It usually hides a design where code does not know whether it already holds the lock.

A **read-write** lock lets many readers share and one writer exclude everyone. In the numbered queue, a reader watches the nearest writer ahead of it, and a writer watches the entry just ahead of it, reader or writer. Without the queue order, a steady stream of readers starves the writer.

A **semaphore** allows `N` holders: create a waiter key, and hold a permit if fewer than `N` keys are older than yours. Fencing is harder here, because several holders are valid at once, so the resource cannot simply refuse older tokens.
:::

:::depth Staff | Splitting lock names across clusters | Moving a name must never move its token backwards.
Each lock name belongs to exactly one consensus group, chosen by a small routing table. Hashing the name is enough to spread load across the 10 groups.

Groups count revisions independently, so a name moved to a younger group could receive a smaller token and be refused by the resource for good. Put an ownership epoch in the high part of the token, for example `epoch × 2^48 + revision`, and raise the epoch on every move. Drain the old owner and stop its grants before the new one starts.

The routing table is now critical. Keep it in a consensus group of its own, and have each group refuse names it does not own, so a client with a stale table cannot get a second grant.

A very hot lock does not get faster with more groups. Make the lock finer, for example one per account instead of one per bank, or give that resource a single writer.
:::

:::depth Staff | Locks across regions | Every grant would pay a trip across an ocean.
A consensus group spread over regions survives losing one, and every acquire and release waits for a distant majority. That can be tens or hundreds of milliseconds. A 5 second critical section may not care. A request path that takes a lock per call certainly does.

Measure before promising. Three regions is the minimum that survives the loss of one. With only two, losing the larger side loses the majority.

Prefer giving each resource a home region and locking it there. Requests from elsewhere forward to it. If the home region fails, move ownership deliberately, with a higher epoch, and accept a pause. The old region must not be able to write after the move, which again means the protected store checks the epoch.

See [consensus](/system-design/problems/84-distributed-consensus-raft-paxos) for what the quorum is doing underneath.
:::
