import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Producer-Consumer and Blocking Queue";
export const summary = "A bounded blocking queue lets fast producers and slow consumers share work safely, by guarding a buffer with one lock and two conditions so that put waits while the queue is full and take waits while it is empty. The page builds one by hand in Java, TypeScript and Python, and covers the while-loop rule, signal versus signalAll, backpressure, shutdown and throughput.";

export const content: ProblemContent = {
  slug: "blockingqueue",
  title: "Producer-Consumer and Blocking Queue",
  order: 33,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>A producer-consumer problem appears whenever one part of a program creates work at a different speed from the part that finishes it. Request threads produce log lines, orders or image jobs, and worker threads consume them. A blocking queue sits between the two sides and gives them three things at once: a buffer that is safe to share, waiting that costs no CPU, and a limit on how far ahead the producers can get.</p>
          <ContentTable
            headers={["Approach", "What goes wrong", "What the fix must provide"]}
            rows={[
              {
                "Approach": "**Plain shared list, no lock**",
                "What goes wrong": "An append is three steps (read the size, write the slot, write the size), so two threads can write the same slot and one item vanishes. A racing resize can also throw. The failure tab on this page loses a large fraction of 400,000 appends on a typical run.",
                "What the fix must provide": "Every mutation happens under one lock, so the buffer is only ever seen in a consistent state."
              },
              {
                "Approach": "**Busy waiting**, `while (list.isEmpty()) {}`",
                "What goes wrong": "The consumer burns a full core to learn nothing. In the failure tab it spins more than 10,000 times to wait 50 ms for one item, and it competes for CPU with the producer that must run to end the wait.",
                "What the fix must provide": "A waiting thread must be parked by the scheduler and woken exactly when the state changes."
              },
              {
                "Approach": "**Polling with sleep**, `sleep(10 ms)` between checks",
                "What goes wrong": "It trades CPU for latency. Every item waits half the poll period on average (about 5 ms here), and an idle consumer still wakes 100 times a second.",
                "What the fix must provide": "Wake-up on the event itself, not on a timer."
              },
              {
                "Approach": "**Unbounded buffer**",
                "What goes wrong": "If producers make 1,000 items a second and consumers finish 800, the backlog grows by 200 a second. After ten minutes that is 120,000 items, about 120 MB at 1 KB each, and the newest item waits 150 seconds. Memory runs out before the producers ever slow down.",
                "What the fix must provide": "A capacity limit that makes producers wait, which is called backpressure."
              }
            ]}
          />
          <p>A bounded blocking queue promises four things. Mutations are serialised, so no item is lost or duplicated. A take parks the caller while the queue is empty. A put parks the caller while the queue is full. Items leave in the order they arrived.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "How a Blocking Queue Works",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>One lock guards all of the state. Two condition variables, <code>notFull</code> and <code>notEmpty</code>, name the two reasons a thread might have to wait, so a producer is only ever woken by a freed slot and a consumer is only ever woken by a new item. The ring buffer keeps a head index for the oldest item, a tail index for the next free slot, and a count.</p>
          <AsciiDiagram diagram={`

     P1    P2    P3                                   C1    C2    C3    C4
      │     │     │   put(x)                 take()    │     │     │     │
      ▼     ▼     ▼                                    ▼     ▼     ▼     ▼
  ┌────────────────────────────────────────────────────────────────────────────┐
  │  lock: one mutex guards every field below                                  │
  │                                                                            │
  │  slots (capacity 4):   [ A ] [ B ] [ C ] [   ]        count = 3            │
  │                          ▲ head            ▲ tail                          │
  │                                                                            │
  │  notFull   parked producers, waiting while count == capacity               │
  │  notEmpty  parked consumers, waiting while count == 0                      │
  └────────────────────────────────────────────────────────────────────────────┘
   put:   while count == capacity: notFull.await()
          store at tail, count + 1, notEmpty.signal()
   take:  while count == 0: notEmpty.await()
          read at head, count - 1, notFull.signal()

  INVARIANT (true whenever the lock is free): 0 <= count <= capacity, and the
  live items are exactly the slots from head for count positions, wrapping around.

  Legend:   ▼ call enters the lock    ▲ index pointer    [ ] one slot
`} />
          <p>Because <code>await</code> releases the lock while the thread is parked, a waiting producer never stops a consumer from taking the item that will wake it. Releasing the lock and joining the wait list happen as one atomic step, which is what closes the lost-wakeup window described below.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Worked Trace With Capacity 3",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Three producers P1 to P3 and one consumer C1 share a queue of capacity 3. Each row is one step, and the Queue column is the content after that step, oldest item first.</p>
          <ContentTable
            headers={["Step", "Actor", "What happens", "Queue after"]}
            rows={[
              { "Step": "1", "Actor": "C1", "What happens": "`take()` finds count 0 and parks on `notEmpty`", "Queue after": "empty, C1 parked" },
              { "Step": "2", "Actor": "P1", "What happens": "`put(A)` stores A and signals `notEmpty`, so C1 becomes runnable but must still win the lock", "Queue after": "A" },
              { "Step": "3", "Actor": "P2", "What happens": "`put(B)` gets the lock before C1 does (this is called barging), stores B and signals again with nobody left to wake", "Queue after": "A, B" },
              { "Step": "4", "Actor": "C1", "What happens": "Resumes and tests the loop condition again. Count is 2, not 0, so it takes A and signals `notFull`, which wakes nobody", "Queue after": "B" },
              { "Step": "5", "Actor": "P1, P2", "What happens": "`put(C)` and `put(D)` fill the queue to count 3, which equals capacity", "Queue after": "B, C, D" },
              { "Step": "6", "Actor": "P3", "What happens": "`put(E)` finds count 3 and parks on `notFull`. This wait is the backpressure", "Queue after": "B, C, D, P3 parked" },
              { "Step": "7", "Actor": "C1", "What happens": "`take()` returns B, count drops to 2, and `notFull.signal()` wakes P3", "Queue after": "C, D" },
              { "Step": "8", "Actor": "P3", "What happens": "Wins the lock, tests again (count 2 is below 3), stores E and signals `notEmpty`", "Queue after": "C, D, E" }
            ]}
          />
          <p>Steps 3 and 4 are the reason the loop exists. C1 was woken because the queue had an item, but by the time it ran the queue had a different content, so it had to look again before acting.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Why a While Loop and Not an If",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Every wait on a condition must sit inside a loop that tests the predicate again after waking. Three separate facts force this, and an interviewer expects you to name them.</p>
          <ContentTable
            headers={["Fact", "What happens", "What goes wrong with an if"]}
            rows={[
              {
                "Fact": "**Spurious wakeup**",
                "What happens": "A thread can return from `await` or `wait` although nobody signalled. Java's `Condition.await` documentation allows it and POSIX condition variables are specified the same way.",
                "What goes wrong with an if": "The consumer carries on with an empty queue and reads a stale slot or throws."
              },
              {
                "Fact": "**Barging** (signal-and-continue)",
                "What happens": "A signal only makes the waiter runnable. The signaller keeps running and any other thread that reaches the lock first can take the item, as P2 did in step 3 of the trace.",
                "What goes wrong with an if": "The woken thread finds the item gone. The TypeScript tab prints this exact bug: with `if`, task a gets `undefined` and task b gets the item."
              },
              {
                "Fact": "**One signal, many waiters**",
                "What happens": "With `signalAll`, every parked consumer wakes for a single new item, but only one can have it.",
                "What goes wrong with an if": "The losers each act on an empty queue. With the loop they re-test and park again."
              }
            ]}
          />
          <p>Lost wakeups are the opposite danger. A condition variable has no memory, so a signal sent while nobody is waiting is simply forgotten. If a consumer checks the queue outside the lock, finds it empty and only then starts to wait, a producer's signal can land in that gap and the consumer sleeps forever beside a non-empty queue. The cure has two parts. The check and the wait both happen under the same lock, and producers change the state under that lock before they signal. A semaphore behaves differently because its count is a memory, so a release before the acquire is not lost.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Signal Versus SignalAll",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>The two calls differ in how many waiters they wake, and the right one depends on whether every waiter on the condition is waiting for the same thing.</p>
          <ContentTable
            headers={["Call", "Wakes", "Use when", "Risk or cost"]}
            rows={[
              {
                "Call": "**signal** / `notify`",
                "Wakes": "One waiter, usually the longest waiting one in the JDK",
                "Use when": "All waiters share one predicate and a state change lets exactly one of them proceed. A put frees one item for one consumer, so this page uses it.",
                "Risk or cost": "If waiters wait for different things on one condition, the signal can wake the wrong kind and the wake-up is wasted, which can deadlock the queue."
              },
              {
                "Call": "**signalAll** / `notify_all`",
                "Wakes": "Every waiter, each of which re-tests under the lock",
                "Use when": "One change can unblock many threads, such as shutdown, `clear()`, or a bulk insert that frees several slots at once. Also when one condition serves mixed waiters.",
                "Risk or cost": "A thundering herd. With 100 parked consumers, one new item causes 100 wake-ups and 99 go straight back to sleep."
              },
              {
                "Call": "**Cascading signal**",
                "Wakes": "One waiter, which then wakes the next if more work remains",
                "Use when": "You want the low cost of `signal` with batch-safe behaviour. `LinkedBlockingQueue.take` does this by signalling another taker when items are still left.",
                "Risk or cost": "More code to get right, so prefer the library class."
              }
            ]}
          />
          <p>This is why the code on this page uses two conditions. With a single condition and <code>signal</code>, take a capacity-1 queue that is full with producers P2 and P3 parked. Consumer C1 takes the item and the signal selects P2, but P2 has not run yet. Consumer C2 arrives, sees an empty queue and parks on the same condition behind P3. P2 now runs, stores an item and signals, and the signal selects P3, which finds the queue full and parks again. The queue is full, C2 is asleep, and nobody is left to signal it. Splitting the condition makes this impossible because a put can only ever wake a consumer.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Bounded Versus Unbounded and Backpressure",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>The bound is what turns a queue into a flow-control device. Once the buffer is full, a put waits, so the producers can run no faster than the consumers drain. Size the bound with the relation capacity equals drain rate times the wait you will tolerate. Four consumers that each need 50 ms per item drain 80 items a second, and a tolerated wait of 100 ms gives a capacity of 8, which is the value the drivers on this page use.</p>
          <ContentTable
            headers={["Policy when full", "Call", "Effect", "Use when"]}
            rows={[
              {
                "Policy when full": "**Block**",
                "Call": "`put`, `queue.put()`, `await queue.put()`",
                "Effect": "The producer waits and nothing is lost, so its rate drops to the consumer rate.",
                "Use when": "Internal pipelines. On a request thread, pair it with a timeout so callers are not stuck."
              },
              {
                "Policy when full": "**Fail fast**",
                "Call": "`offer(x)` returns false, `put_nowait` raises `queue.Full`",
                "Effect": "The caller learns at once and decides what to do.",
                "Use when": "A request path that can answer 429 or 503."
              },
              {
                "Policy when full": "**Wait with a limit**",
                "Call": "`offer(x, 50, MILLISECONDS)`, `put(x, timeout=0.05)`",
                "Effect": "A bounded wait, then the caller gives up.",
                "Use when": "Soft real-time paths with a latency budget."
              },
              {
                "Policy when full": "**Drop**",
                "Call": "`offer`, then discard on false",
                "Effect": "Lossy, but the producer never stalls. The Logger Library blueprint drops the new record and warns.",
                "Use when": "Logs and metrics, where losing some is better than slowing the application."
              },
              {
                "Policy when full": "**Run in the caller**",
                "Call": "`ThreadPoolExecutor.CallerRunsPolicy`",
                "Effect": "The submitting thread does the work itself, so it cannot submit more while it is busy.",
                "Use when": "Thread pools that need natural throttling."
              }
            ]}
          />
          <p>An unbounded queue is not a safe default. <code>Executors.newFixedThreadPool</code> is built on an unbounded <code>LinkedBlockingQueue</code>, so a slow consumer shows up as growing memory instead of slowed producers. A <code>ThreadPoolExecutor</code> with an unbounded queue also never grows past its core size, because it only starts extra threads when the queue refuses an offer, so its maximum pool size is never used. For the system-level view of the same idea, see <Link prefetch={false} href="/system-design/core-concepts/37-backpressure-and-load-shedding" className="content-internal-link">Backpressure and Load Shedding</Link>, and for brokers that put a durable queue between services, see <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link>.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Shutdown With a Poison Pill or an Interrupt",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Consumers spend their time parked inside <code>take</code>, so a shared <code>running</code> flag alone cannot stop them because they never get to read it. Something has to wake them, and there are three common choices.</p>
          <ContentTable
            headers={["Approach", "How it works", "Strength", "Pitfalls"]}
            rows={[
              {
                "Approach": "**Poison pill**",
                "How it works": "A producer enqueues a sentinel that a consumer recognises and exits on. All three hand-built tabs use it.",
                "Strength": "FIFO order means every item ahead of the pill is processed first, so shutdown loses nothing. No special API is needed.",
                "Pitfalls": "Send one pill per consumer, because with 4 consumers and 3 pills one consumer parks forever and keeps a non-daemon JVM alive. Send pills only after every producer has finished, or consumers stop while items are still coming."
              },
              {
                "Approach": "**Interrupt** (Java)",
                "How it works": "`shutdownNow()` or `thread.interrupt()` makes a parked `take` throw `InterruptedException`. The ArrayBlockingQueue tab uses it.",
                "Strength": "Immediate, works on an empty queue and needs no sentinel value.",
                "Pitfalls": "Items still in the queue are abandoned, so the tab waits for the queue to empty first. Swallowing the exception loses the stop request, so exit the loop or call `Thread.currentThread().interrupt()` to restore the flag."
              },
              {
                "Approach": "**Count completions**",
                "How it works": "Python's `task_done()` and `join()` block until every item that was put has been marked finished, then daemon workers can be left to die with the process.",
                "Strength": "No sentinel and no knowledge of how many consumers exist.",
                "Pitfalls": "If a worker raises before `task_done()`, `join()` waits forever, so call `task_done()` in a `finally` block as the Python tab does."
              }
            ]}
          />
          <p>Python 3.13 added <code>Queue.shutdown()</code>, which wakes blocked callers, makes later puts raise <code>queue.ShutDown</code>, and makes gets raise it once the queue is empty. JavaScript has no way to interrupt a parked promise, so an async queue relies on pills or on an <code>AbortSignal</code> that the parked call also listens to.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Many Producers and Many Consumers",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Adding threads on either side does not change the queue code, because the lock already serialises every put and take. What changes is which guarantees you can lean on. The drivers on this page run 3 producers and 4 consumers and print the counts below to show each guarantee holding.</p>
          <ContentTable
            headers={["Concern", "What the queue gives you", "What it does not give you"]}
            rows={[
              {
                "Concern": "**Delivery**",
                "What the queue gives you": "Each item goes to exactly one consumer. The drivers print `duplicates=0 missing=0` after 3,000 items in Java and Python and 1,500 in TypeScript.",
                "What it does not give you": "Protection from a consumer that crashes after `take`. The queue has already forgotten that item, so processing is at most once unless you add acknowledgement and redelivery."
              },
              {
                "Concern": "**Order**",
                "What the queue gives you": "FIFO overall, so each producer's items keep their order, and each consumer sees any one producer's items in increasing sequence. The drivers print `orderViolations=0`.",
                "What it does not give you": "Ordered completion. Two consumers run in parallel, so item 7 can finish before item 6. For per-key order, route by `hash(key) % N` to N queues that each have one consumer."
              },
              {
                "Concern": "**Fairness**",
                "What the queue gives you": "Parked threads are woken roughly in arrival order.",
                "What it does not give you": "Strict fairness, because barging lets a running thread overtake a woken one. A fair lock, as in `new ArrayBlockingQueue<>(n, true)`, restores order at a real throughput cost."
              },
              {
                "Concern": "**Bound**",
                "What the queue gives you": "Each driver records the deepest backlog it saw and prints that it stayed within the capacity of 8, so memory stays flat however many producers run.",
                "What it does not give you": "A bound on work in flight. Items already taken still occupy the consumers, so total outstanding work is capacity plus consumer count."
              }
            ]}
          />
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Throughput Trade-offs",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <p>Correctness comes first, but a queue is often the hottest shared object in a service, so the lock layout matters. The usual levers are how many locks the queue has, how much work each lock acquisition covers, and whether the queue holds items at all.</p>
          <ContentTable
            headers={["Design", "Locking", "Strength", "Cost"]}
            rows={[
              {
                "Design": "**ArrayBlockingQueue**",
                "Locking": "One lock for both ends, over a fixed array",
                "Strength": "No allocation per item, predictable memory, optional fair mode.",
                "Cost": "Producers and consumers contend on the same lock."
              },
              {
                "Design": "**LinkedBlockingQueue**",
                "Locking": "Two locks, `putLock` for the tail and `takeLock` for the head, plus an atomic count",
                "Strength": "A producer and a consumer can run at the same time, so throughput is usually higher when both sides are busy. The put side only touches the take lock to signal that an empty queue became non-empty.",
                "Cost": "A node is allocated per item, and it is unbounded unless you pass a capacity."
              },
              {
                "Design": "**Batching**, `drainTo(list, 50)`",
                "Locking": "One acquisition covers up to 50 items",
                "Strength": "At a million items a second, one acquire per item means a million lock operations a second per side, and batches of 50 cut that to 20,000.",
                "Cost": "Up to 50 items are in flight at once, so a crash loses more, and a producer that waits to fill a batch adds latency."
              },
              {
                "Design": "**SynchronousQueue**",
                "Locking": "No storage, a direct hand-off between one producer and one consumer",
                "Strength": "Zero buffering, so there is no backlog to grow. `newCachedThreadPool` is built on it.",
                "Cost": "A producer blocks until a consumer is ready, so bursts are not absorbed."
              },
              {
                "Design": "**Lock-free ring buffer** (Disruptor style)",
                "Locking": "Atomic sequence counters, no mutex",
                "Strength": "Lowest latency under heavy contention.",
                "Cost": "No built-in parking, so you add a wait strategy, and the code is far harder to reason about. Rarely right in an interview."
              }
            ]}
          />
          <p>The reasoning behind batching is that an uncontended lock acquire costs tens of nanoseconds, while a contended one that parks the thread costs microseconds, so fewer and larger critical sections win once many threads compete. Python's <code>queue.Queue</code> takes one mutex per operation and has no bulk call, so a hand-built queue would add a <code>get_many</code> that pops up to n items inside one <code>with</code> block. In the TypeScript queue there is no lock to batch, but the same idea reduces the number of promise wake-ups.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Building It With Semaphores Instead",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>The classic alternative to conditions uses two counting semaphores and a mutex. The <code>slots</code> semaphore starts at the capacity and counts free positions. The <code>items</code> semaphore starts at zero and counts filled positions. The mutex protects the buffer indices.</p>
          <ContentTable
            headers={["Step", "put(x)", "take()"]}
            rows={[
              { "Step": "**1**", "put(x)": "`slots.acquire()` waits for a free slot", "take()": "`items.acquire()` waits for an item" },
              { "Step": "**2**", "put(x)": "`mutex.lock()`", "take()": "`mutex.lock()`" },
              { "Step": "**3**", "put(x)": "Store x at the tail", "take()": "Remove the item at the head" },
              { "Step": "**4**", "put(x)": "`mutex.unlock()`", "take()": "`mutex.unlock()`" },
              { "Step": "**5**", "put(x)": "`items.release()` announces one more item", "take()": "`slots.release()` announces one more free slot" }
            ]}
          />
          <p>The order of steps 1 and 2 is the classic trap. If a producer takes the mutex first and then waits for a slot, it holds the lock that a consumer needs in order to free that slot, so both stop forever. Semaphores remember releases, which removes both the lost wakeup and the need for a loop. They fit pure counting well. Conditions are the better tool when the wait depends on richer state, such as the Job Scheduler, whose dispatcher waits for the head job to become due and not merely for the queue to be non-empty.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Common Interview Traps",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Trap", "Why", "Fix"]}
            rows={[
              {
                "Trap": "Using `if` instead of `while` around the wait",
                "Why": "Spurious wakeups and barging mean the predicate can be false again by the time the woken thread runs",
                "Fix": "Always loop: `while (count == 0) notEmpty.await()`"
              },
              {
                "Trap": "Check then act on a thread-safe queue, as in `if (!q.isEmpty()) q.take()`",
                "Why": "Another consumer can empty the queue between the two calls, so `take` blocks forever. A size is already stale when it is returned.",
                "Fix": "Call `take` or `poll` and use its result. Use `size()` or `qsize()` for metrics only."
              },
              {
                "Trap": "One condition shared by producers and consumers with `signal()`",
                "Why": "The signal can wake the wrong kind of thread, which parks again, and the right one sleeps forever",
                "Fix": "Use two conditions, `notFull` and `notEmpty`, or call `signalAll`"
              },
              {
                "Trap": "Doing the slow work while holding the lock",
                "Why": "Every other producer and consumer waits for the slow item, so the queue serialises the whole pipeline",
                "Fix": "Move the item out under the lock, release it, then process"
              },
              {
                "Trap": "A consumer that also produces onto the same bounded queue",
                "Why": "If every consumer is blocked in `put` on the full queue it drains, nobody is left to take, and the system deadlocks",
                "Fix": "Use a separate queue per stage, an unbounded feedback queue, or `offer` with a timeout"
              },
              {
                "Trap": "Fewer poison pills than consumers, or a pill sent before the last producer finishes",
                "Why": "Surplus consumers park forever, or consumers quit while items are still arriving",
                "Fix": "Join every producer first, then enqueue exactly one pill per consumer"
              },
              {
                "Trap": "Swallowing `InterruptedException` with an empty catch block",
                "Why": "The stop request disappears and the consumer loops again",
                "Fix": "Exit the loop, or call `Thread.currentThread().interrupt()` to restore the flag"
              },
              {
                "Trap": "Defaulting to an unbounded queue",
                "Why": "`Executors.newFixedThreadPool` uses an unbounded queue, so overload becomes memory growth and never reaches the producers",
                "Fix": "Give the queue a capacity and choose a policy for the full case, such as block, fail fast or run in the caller"
              },
              {
                "Trap": "Calling `await`, `wait` or `signal` without holding the lock",
                "Why": "Java throws `IllegalMonitorStateException` and Python raises `RuntimeError`, and the state check would not be atomic with the wait anyway",
                "Fix": "Wrap in `lock.lock()` with `try` and `finally`, or in a Python `with` block"
              },
              {
                "Trap": "Skipping `task_done()` when processing raises",
                "Why": "`join()` counts unfinished tasks and waits forever",
                "Fix": "Put `task_done()` in a `finally` block"
              },
              {
                "Trap": "Saying JavaScript has no race conditions, so no guard is needed",
                "Why": "Each synchronous stretch is atomic, but an `await` between a check and the action lets other tasks run, which is the barging bug in the TypeScript tab",
                "Fix": "Re-test after every `await`, using promise queues as the waiting mechanism"
              }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "When to Use It and When Not To",
      icon: "✦",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Situation", "Verdict", "Reason or alternative"]}
            rows={[
              { "Situation": "Work can finish later and the caller does not need the result", "Verdict": "**Use a queue**", "Reason or alternative": "Decouples request latency from processing time, and absorbs bursts up to the capacity." },
              { "Situation": "Producers and consumers run at different or varying speeds", "Verdict": "**Use a bounded queue**", "Reason or alternative": "The bound turns a speed mismatch into backpressure instead of memory growth." },
              { "Situation": "The caller needs a reply", "Verdict": "**Use a future or a direct call**", "Reason or alternative": "A queue returns nothing. Pair each item with a promise or `Future` if you must wait." },
              { "Situation": "Items must survive a crash, or many services must read them", "Verdict": "**Use a broker**", "Reason or alternative": "An in-memory queue dies with the process. Use a durable log or broker with acknowledgement." },
              { "Situation": "Strict global order of completion", "Verdict": "**Use one consumer, or one queue per key**", "Reason or alternative": "Parallel consumers finish out of order by design." },
              { "Situation": "A fixed small set of tasks with no streaming", "Verdict": "**Skip the queue**", "Reason or alternative": "A thread pool with `invokeAll`, or `Promise.all`, is simpler." }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "How to Present in an Interview",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>"Producers and consumers run at different speeds, so I will put a bounded blocking queue between them. One lock guards a ring buffer and two conditions, notFull and notEmpty, name the reasons to wait. Each wait sits in a while loop because wake-ups can be spurious and another thread can take the item first. I will size the capacity as drain rate times tolerated wait, and when it is full producers block, which gives backpressure. For shutdown I will join the producers and then send one poison pill per consumer so everything queued is processed. In production I would use ArrayBlockingQueue or queue.Queue, and move to a broker if items must survive a restart."</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where It Shows Up in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>Four problems put a queue or a condition between threads, and a fifth is worth comparing. The details below were read from each problem's blueprints and can differ by language.</p>
          <ContentTable
            headers={["Problem", "Where the queue is", "What to notice"]}
            rows={[
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/15-logger-library" className="content-internal-link">Logger Library</Link>,
                "Where the queue is": "Java uses `LinkedBlockingQueue<LogRecord>(1000)` and Python uses `queue.Queue(maxsize=1000)`. Callers `offer` or `put_nowait`, and one worker thread drains with a timed `poll` or `get`. The TypeScript blueprint uses an array capped at 1000.",
                "What to notice": "The full-queue policy is drop, and a single consumer keeps sink writes in order. Shutdown drains with `while (running || !queue.isEmpty())` rather than a pill."
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link>,
                "Where the queue is": "Java uses an unbounded `PriorityBlockingQueue` drained by two workers that `poll` with a timeout and re-queue on a rate limit. Python keeps a list sorted under a `Lock`, and TypeScript an array, each with a worker that sleeps 50 ms when nothing is ready.",
                "What to notice": "The Python and TypeScript workers poll, which is the sleep-and-check approach from the first table. Nothing bounds the Java queue, so a flood of submissions is not slowed."
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/32-job-scheduler" className="content-internal-link">Job Scheduler</Link>,
                "Where the queue is": "The Java dispatcher holds a `ReentrantLock` with `Condition entryAdded` and waits in `while (queue.isEmpty() && running)`, plus a timed `await` until the head job is due. `schedule` signals and `shutdown` calls `signalAll`. Due jobs go to a `ThreadPoolExecutor`. Python waits on a `threading.Event` with a timeout and TypeScript uses `setInterval`.",
                "What to notice": "This is the pattern on this page with a timed wait, using `signal` for one new job and `signalAll` for shutdown. The executor's work queue is unbounded."
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/67-thumbnail-service" className="content-internal-link">Thumbnail Service</Link>,
                "Where the queue is": "Java uses `LinkedBlockingQueue<String>` of job ids, with a fixed set of workers that each loop on `take()` and are stopped by `shutdownNow()`. Python uses an unbounded `queue.Queue` with `get(timeout=0.2)` and `task_done()`. The TypeScript `dequeue` re-checks the array every 50 ms.",
                "What to notice": "Interrupt-based shutdown in Java, and a polling consumer in TypeScript where the async queue on this page would wake on arrival."
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/11-pub-sub" className="content-internal-link">Pub-Sub System</Link>,
                "Where the queue is": "No blocking queue. Each partition is an append-only list with a `synchronized` append, and consumer groups track offsets and `poll` for new messages.",
                "What to notice": "Reading does not remove items and never blocks, so many groups can read the same messages. A take-based queue gives each item to exactly one consumer."
              }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Related Patterns and Concepts",
      icon: "✦",
      content: (
        <div className="stack-md">
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/objectpool" className="content-internal-link">Object Pool Pattern</Link> keeps its idle objects in a blocking queue. A borrower takes one and waits when none is free, and a returning thread puts it back.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer Pattern</Link> has an async variant that puts a queue between the subject and its observers, so a slow observer cannot stall the subject.</li>
            <li><Link prefetch={false} href="/system-design/core-concepts/37-backpressure-and-load-shedding" className="content-internal-link">Backpressure and Load Shedding</Link> explains the bounded-queue idea at system scale.</li>
            <li><Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link> covers the durable, cross-process version with acknowledgements.</li>
            <li><Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> explains how consumers absorb the duplicates that retries produce.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Implementation",
      icon: "💻",
      content: (
        <div className="stack-md">
          <p>Each runnable tab ends in a driver that prints the proof. The hand-built queues run 3 producers and 4 consumers on a capacity of 8, then print how many items were produced, consumed and distinct, plus duplicate, missing and out-of-order counts. The library tabs show the same job on the standard queue, and one Java tab shows the naive versions failing.</p>
          <CodeTabs
            tabs={[
              {
                label: "BoundedBlockingQueue.java",
                language: "java",
                code: `// ─── HAND-BUILT BOUNDED BLOCKING QUEUE ──────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A fixed-capacity FIFO queue whose put() blocks while full and whose take()
// blocks while empty, then a driver with 3 producers and 4 consumers.
//
// INVARIANT (holds whenever the lock is free):
//   0 <= count <= capacity, and the live items sit in slots head..head+count-1
//   (mod capacity). Every field below is touched only while holding \`lock\`.
//
// WHERE THE PATTERN FITS IN:
// One lock guards the state, and two conditions name the two reasons to wait.
// notFull wakes producers, notEmpty wakes consumers, so a signal never has to
// guess which kind of thread it is waking.
// ────────────────────────────────────────────────────────────────────────────
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.locks.Condition;
import java.util.concurrent.locks.ReentrantLock;

class BoundedBlockingQueue<T> {
    private final Object[] slots;
    private int head = 0;   // index of the oldest item
    private int tail = 0;   // index of the next free slot
    private int count = 0;  // number of live items
    private int maxDepth = 0;
    private final ReentrantLock lock = new ReentrantLock();
    private final Condition notFull = lock.newCondition();
    private final Condition notEmpty = lock.newCondition();

    BoundedBlockingQueue(int capacity) {
        if (capacity < 1) throw new IllegalArgumentException("capacity must be >= 1");
        this.slots = new Object[capacity];
    }

    void put(T item) throws InterruptedException {
        lock.lockInterruptibly();
        try {
            while (count == slots.length) {      // while, never if
                notFull.await();                 // releases the lock while parked
            }
            slots[tail] = item;
            tail = (tail + 1) % slots.length;
            count++;
            maxDepth = Math.max(maxDepth, count);
            notEmpty.signal();                   // one new item wakes one consumer
        } finally {
            lock.unlock();
        }
    }

    @SuppressWarnings("unchecked")
    T take() throws InterruptedException {
        lock.lockInterruptibly();
        try {
            while (count == 0) {                 // while, never if
                notEmpty.await();
            }
            T item = (T) slots[head];
            slots[head] = null;                  // do not retain the reference
            head = (head + 1) % slots.length;
            count--;
            notFull.signal();                    // one freed slot wakes one producer
            return item;
        } finally {
            lock.unlock();
        }
    }

    int maxDepth() {
        lock.lock();
        try { return maxDepth; } finally { lock.unlock(); }
    }
}

public class Main {
    static final int PRODUCERS = 3, CONSUMERS = 4, PER_PRODUCER = 1000, CAPACITY = 8;
    static final Integer POISON = -1;  // real items are producer * 10000 + sequence

    public static void main(String[] args) throws Exception {
        BoundedBlockingQueue<Integer> queue = new BoundedBlockingQueue<>(CAPACITY);
        Set<Integer> seen = ConcurrentHashMap.newKeySet();
        AtomicInteger consumed = new AtomicInteger();
        AtomicInteger duplicates = new AtomicInteger();
        AtomicInteger orderViolations = new AtomicInteger();

        Thread[] producers = new Thread[PRODUCERS];
        for (int p = 0; p < PRODUCERS; p++) {
            final int id = p;
            producers[p] = new Thread(() -> {
                try {
                    for (int s = 0; s < PER_PRODUCER; s++) queue.put(id * 10000 + s);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            });
        }
        Thread[] consumers = new Thread[CONSUMERS];
        for (int c = 0; c < CONSUMERS; c++) {
            consumers[c] = new Thread(() -> {
                int[] lastSeq = new int[PRODUCERS];
                java.util.Arrays.fill(lastSeq, -1);
                try {
                    while (true) {
                        Integer item = queue.take();
                        if (item.equals(POISON)) break;       // poison pill: stop cleanly
                        int producer = item / 10000, seq = item % 10000;
                        if (seq <= lastSeq[producer]) orderViolations.incrementAndGet();
                        lastSeq[producer] = seq;
                        if (!seen.add(item)) duplicates.incrementAndGet();
                        consumed.incrementAndGet();
                    }
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            });
        }
        for (Thread t : consumers) t.start();
        for (Thread t : producers) t.start();
        for (Thread t : producers) t.join();
        for (int c = 0; c < CONSUMERS; c++) queue.put(POISON);  // one pill per consumer
        for (Thread t : consumers) t.join();

        int expected = PRODUCERS * PER_PRODUCER;
        Set<Integer> missing = new HashSet<>();
        for (int p = 0; p < PRODUCERS; p++)
            for (int s = 0; s < PER_PRODUCER; s++)
                if (!seen.contains(p * 10000 + s)) missing.add(p * 10000 + s);
        System.out.println("produced=" + expected + " consumed=" + consumed.get()
                + " distinct=" + seen.size());
        System.out.println("duplicates=" + duplicates.get() + " missing=" + missing.size()
                + " orderViolations=" + orderViolations.get());
        System.out.println("maxDepth<=capacity: " + (queue.maxDepth() <= CAPACITY)
                + " (capacity " + CAPACITY + ")");
        System.out.println(consumed.get() == expected && seen.size() == expected
                && duplicates.get() == 0 && missing.isEmpty() ? "PASS" : "FAIL");
    }
}`
              },
              {
                label: "ArrayBlockingQueue.java",
                language: "java",
                code: `// ─── THE SAME JOB WITH ArrayBlockingQueue ───────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// The 3 producers and 4 consumers from the hand-built tab, but on the JDK's own
// bounded queue, shut down with interrupts instead of poison pills.
//
// WHERE THE PATTERN FITS IN:
// ArrayBlockingQueue is the same design as the hand-built class: a ring buffer,
// one lock and two conditions. Production code should reach for it.
// ────────────────────────────────────────────────────────────────────────────
import java.util.Set;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

public class Main {
    public static void main(String[] args) throws Exception {
        // The four ways to talk to a full queue.
        BlockingQueue<Integer> tiny = new ArrayBlockingQueue<>(2);
        tiny.put(1);
        tiny.put(2);
        System.out.println("offer on a full queue returns " + tiny.offer(3));
        System.out.println("timed offer (50 ms) returns " + tiny.offer(3, 50, TimeUnit.MILLISECONDS));
        System.out.println("remainingCapacity=" + tiny.remainingCapacity());
        try {
            tiny.add(3);
        } catch (IllegalStateException e) {
            System.out.println("add throws IllegalStateException: " + e.getMessage());
        }

        // Many producers, many consumers, interrupt-based shutdown.
        BlockingQueue<Integer> queue = new ArrayBlockingQueue<>(8);
        Set<Integer> seen = ConcurrentHashMap.newKeySet();
        AtomicInteger consumed = new AtomicInteger();
        AtomicInteger duplicates = new AtomicInteger();
        ExecutorService producers = Executors.newFixedThreadPool(3);
        ExecutorService consumers = Executors.newFixedThreadPool(4);

        for (int p = 0; p < 3; p++) {
            final int id = p;
            producers.submit(() -> {
                for (int s = 0; s < 1000; s++) queue.put(id * 10000 + s);  // blocks when full
                return null;
            });
        }
        for (int c = 0; c < 4; c++) {
            consumers.submit(() -> {
                try {
                    while (true) {
                        Integer item = queue.take();                       // blocks when empty
                        if (!seen.add(item)) duplicates.incrementAndGet();
                        consumed.incrementAndGet();
                    }
                } catch (InterruptedException e) {
                    // shutdownNow() interrupted us while parked in take(): exit
                }
            });
        }

        producers.shutdown();
        producers.awaitTermination(30, TimeUnit.SECONDS);
        // An interrupt abandons whatever is still queued, so wait for the drain first.
        while (!queue.isEmpty()) Thread.sleep(5);
        consumers.shutdownNow();
        consumers.awaitTermination(30, TimeUnit.SECONDS);

        System.out.println("produced=3000 consumed=" + consumed.get() + " distinct=" + seen.size()
                + " duplicates=" + duplicates.get() + " leftInQueue=" + queue.size());
        System.out.println(consumed.get() == 3000 && seen.size() == 3000 && duplicates.get() == 0
                && queue.isEmpty() ? "PASS" : "FAIL");
    }
}`
              },
              {
                label: "WhyNaiveFails.java",
                language: "java",
                code: `// ─── WHY THE NAIVE VERSIONS FAIL ────────────────────────────────────────────
// WHAT WE ARE SHOWING:
// 1) Four producers appending to a plain ArrayList lose items or corrupt it.
// 2) A consumer that busy-waits burns CPU to learn nothing.
//
// WHERE THE PATTERN FITS IN:
// These are the two failures a blocking queue removes. The queue serialises the
// mutation under a lock (fixing 1) and parks the consumer instead of spinning (fixing 2).
// ────────────────────────────────────────────────────────────────────────────
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

public class Main {
    static volatile boolean ready = false;

    public static void main(String[] args) throws Exception {
        // 1) Unsynchronized shared list. ArrayList.add is read size, write slot, write size.
        List<Integer> unsafe = new ArrayList<>();
        AtomicInteger crashed = new AtomicInteger();
        Thread[] writers = new Thread[4];
        for (int w = 0; w < writers.length; w++) {
            writers[w] = new Thread(() -> {
                try {
                    for (int i = 0; i < 100_000; i++) unsafe.add(i);
                } catch (RuntimeException e) {
                    crashed.incrementAndGet();   // a racing resize can throw
                }
            });
            writers[w].start();
        }
        for (Thread t : writers) t.join();
        int expected = 4 * 100_000;
        System.out.println("expected=" + expected + " actual=" + unsafe.size()
                + " lost=" + (expected - unsafe.size()) + " crashedThreads=" + crashed.get());
        System.out.println("race visible: " + (unsafe.size() != expected || crashed.get() > 0));

        // 2) Busy waiting: the consumer polls a flag in a tight loop for 50 ms.
        Thread producer = new Thread(() -> {
            try { Thread.sleep(50); } catch (InterruptedException ignored) { }
            ready = true;
        });
        producer.start();
        long spins = 0;
        while (!ready) spins++;                  // 100% of one core, zero useful work
        producer.join();
        System.out.println("consumer spun " + (spins > 10_000 ? "more than 10000" : "only " + spins)
                + " times waiting for one item");
    }
}`
              },
              {
                label: "async-queue.ts",
                language: "typescript",
                code: `// ─── ASYNC BOUNDED BLOCKING QUEUE (TYPESCRIPT) ──────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A fixed-capacity FIFO with an awaitable put() and take(), then a driver with
// 3 producers and 4 consumers running as concurrent async tasks.
//
// WHY THERE IS NO LOCK:
// JavaScript runs one task at a time, and code between two awaits cannot be
// interrupted. So the array is never corrupted. What still needs a guard is
// WAITING: a full queue must park producers and an empty queue must park
// consumers. The guards are two FIFO lists of parked promises (takers, putters).
//
// INVARIANT: 0 <= items.length <= capacity, and a parked promise is only ever
// resolved by the opposite operation that changed the state it waits for.
// ────────────────────────────────────────────────────────────────────────────
type Waker = () => void;

class AsyncBoundedQueue<T> {
  private readonly items: T[] = [];
  private readonly takers: Waker[] = [];  // consumers parked on "queue is empty"
  private readonly putters: Waker[] = []; // producers parked on "queue is full"
  public maxDepth = 0;

  constructor(public readonly capacity: number) {
    if (capacity < 1) throw new Error("capacity must be >= 1");
  }

  async put(item: T): Promise<void> {
    while (this.items.length >= this.capacity) {  // while, never if
      await new Promise<void>((resolve) => this.putters.push(resolve));
    }
    this.items.push(item);
    this.maxDepth = Math.max(this.maxDepth, this.items.length);
    this.takers.shift()?.();                      // wake one parked consumer
  }

  async take(): Promise<T> {
    while (this.items.length === 0) {             // while, never if
      await new Promise<void>((resolve) => this.takers.push(resolve));
    }
    const item = this.items.shift() as T;
    this.putters.shift()?.();                     // wake one parked producer
    return item;
  }
}

// The same take() with \`if\`. A woken task resumes LATER, and in between another
// task may take the item, so the woken one reads an empty array.
class NaiveQueue {
  private readonly items: number[] = [];
  private readonly takers: Waker[] = [];
  put(x: number): void { this.items.push(x); this.takers.shift()?.(); }
  async take(): Promise<number | undefined> {
    if (this.items.length === 0) await new Promise<void>((r) => this.takers.push(r));
    return this.items.shift();
  }
}

const POISON = Symbol("poison");
type Item = number | typeof POISON;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function bargingDemo(): Promise<void> {
  const naive = new NaiveQueue();
  const a = naive.take();   // parks on the empty queue
  naive.put(1);             // wakes a, but a resumes later
  const b = naive.take();   // runs first, finds the item, takes it
  console.log("with if:    a got " + (await a) + ", b got " + (await b));

  const q = new AsyncBoundedQueue<number>(4);
  const c = q.take();       // parks
  void q.put(1);            // wakes c
  const d = q.take();       // steals 1 exactly as above
  await sleep(1);           // c resumes, rechecks, finds nothing, parks again
  await q.put(2);
  console.log("with while: d got " + (await d) + ", c got " + (await c));
}

async function main(): Promise<void> {
  await bargingDemo();

  const PRODUCERS = 3, CONSUMERS = 4, PER_PRODUCER = 500, CAPACITY = 8;
  const queue = new AsyncBoundedQueue<Item>(CAPACITY);
  const seen = new Set<number>();
  let consumed = 0, duplicates = 0, orderViolations = 0;

  const producer = async (id: number): Promise<void> => {
    for (let s = 0; s < PER_PRODUCER; s++) {
      await queue.put(id * 10000 + s);        // suspends here when the queue is full
      if (s % 50 === 0) await sleep(1);       // vary the interleaving
    }
  };
  const consumer = async (): Promise<void> => {
    const lastSeq: number[] = new Array(PRODUCERS).fill(-1);
    for (;;) {
      const item = await queue.take();        // suspends here when the queue is empty
      if (item === POISON) return;            // poison pill: stop cleanly
      const p = Math.floor(item / 10000), s = item % 10000;
      if (s <= lastSeq[p]) orderViolations++;
      lastSeq[p] = s;
      if (seen.has(item)) duplicates++;
      seen.add(item);
      consumed++;
      if (consumed % 40 === 0) await sleep(1); // a slow consumer, so the queue fills up
    }
  };

  const consumers = Array.from({ length: CONSUMERS }, () => consumer());
  await Promise.all(Array.from({ length: PRODUCERS }, (_, id) => producer(id)));
  for (let c = 0; c < CONSUMERS; c++) await queue.put(POISON); // one pill per consumer
  await Promise.all(consumers);

  const expected = PRODUCERS * PER_PRODUCER;
  let missing = 0;
  for (let p = 0; p < PRODUCERS; p++)
    for (let s = 0; s < PER_PRODUCER; s++) if (!seen.has(p * 10000 + s)) missing++;
  console.log("produced=" + expected + " consumed=" + consumed + " distinct=" + seen.size);
  console.log("duplicates=" + duplicates + " missing=" + missing + " orderViolations=" + orderViolations);
  console.log("maxDepth<=capacity: " + (queue.maxDepth <= CAPACITY) + " (capacity " + CAPACITY + ")");
  console.log(consumed === expected && seen.size === expected && duplicates === 0 && missing === 0
    ? "PASS" : "FAIL");
}

main();`
              },
              {
                label: "bounded_queue.py",
                language: "python",
                code: `# ─── HAND-BUILT BOUNDED BLOCKING QUEUE (PYTHON) ─────────────────────────────
# WHAT WE ARE IMPLEMENTING:
# A fixed-capacity FIFO whose put() blocks while full and whose get() blocks
# while empty, then a driver with 3 producers and 4 consumers.
#
# INVARIANT (holds whenever the lock is free):
#   0 <= len(items) <= capacity, and items is only touched while holding the lock.
#
# WHERE THE PATTERN FITS IN:
# One lock guards the state. Two Conditions share that lock and name the two
# reasons to wait: not_full wakes producers, not_empty wakes consumers.
# ────────────────────────────────────────────────────────────────────────────
import threading
from collections import deque


class BoundedBlockingQueue:
    def __init__(self, capacity: int):
        if capacity < 1:
            raise ValueError("capacity must be >= 1")
        self._capacity = capacity
        self._items = deque()
        self._lock = threading.Lock()
        self._not_full = threading.Condition(self._lock)
        self._not_empty = threading.Condition(self._lock)
        self.max_depth = 0

    def put(self, item) -> None:
        with self._not_full:                       # acquires the shared lock
            while len(self._items) >= self._capacity:   # while, never if
                self._not_full.wait()              # releases the lock while parked
            self._items.append(item)
            self.max_depth = max(self.max_depth, len(self._items))
            self._not_empty.notify()               # one new item wakes one consumer

    def get(self):
        with self._not_empty:
            while not self._items:                 # while, never if
                self._not_empty.wait()
            item = self._items.popleft()
            self._not_full.notify()                # one freed slot wakes one producer
            return item


PRODUCERS, CONSUMERS, PER_PRODUCER, CAPACITY = 3, 4, 1000, 8
POISON = object()  # unique sentinel, can never collide with a real item


def main() -> None:
    q = BoundedBlockingQueue(CAPACITY)
    consumed_by = [[] for _ in range(CONSUMERS)]  # each consumer owns its list

    def produce(pid: int) -> None:
        for seq in range(PER_PRODUCER):
            q.put((pid, seq))

    def consume(cid: int) -> None:
        while True:
            item = q.get()
            if item is POISON:                     # poison pill: stop cleanly
                return
            consumed_by[cid].append(item)

    consumers = [threading.Thread(target=consume, args=(c,)) for c in range(CONSUMERS)]
    producers = [threading.Thread(target=produce, args=(p,)) for p in range(PRODUCERS)]
    for t in consumers + producers:
        t.start()
    for t in producers:
        t.join()
    for _ in range(CONSUMERS):                     # one pill per consumer
        q.put(POISON)
    for t in consumers:
        t.join()

    everything = [item for mine in consumed_by for item in mine]
    expected = {(p, s) for p in range(PRODUCERS) for s in range(PER_PRODUCER)}
    order_violations = 0
    for mine in consumed_by:                       # FIFO: per producer, sequence rises
        last = {}
        for pid, seq in mine:
            if seq <= last.get(pid, -1):
                order_violations += 1
            last[pid] = seq
    duplicates = len(everything) - len(set(everything))
    missing = len(expected - set(everything))
    print(f"produced={len(expected)} consumed={len(everything)} distinct={len(set(everything))}")
    print(f"duplicates={duplicates} missing={missing} orderViolations={order_violations}")
    print(f"max_depth<=capacity: {q.max_depth <= CAPACITY} (capacity {CAPACITY})")
    ok = duplicates == 0 and missing == 0 and len(everything) == len(expected)
    print("PASS" if ok else "FAIL")


if __name__ == "__main__":
    main()`
              },
              {
                label: "queue_module.py",
                language: "python",
                code: `# ─── THE SAME JOB WITH queue.Queue ──────────────────────────────────────────
# WHAT WE ARE IMPLEMENTING:
# The 3 producers and 4 consumers from the hand-built tab on the standard
# library's bounded queue, drained with task_done() and join() instead of
# poison pills.
#
# WHERE THE PATTERN FITS IN:
# queue.Queue is the same design as the hand-built class: a lock plus the
# not_empty, not_full and all_tasks_done conditions. Production code should use it.
# ────────────────────────────────────────────────────────────────────────────
import queue
import threading


def main() -> None:
    # The ways to talk to a full queue.
    tiny = queue.Queue(maxsize=2)
    tiny.put(1)
    tiny.put(2)
    try:
        tiny.put_nowait(3)
    except queue.Full:
        print("put_nowait on a full queue raises queue.Full")
    try:
        tiny.put(3, timeout=0.05)
    except queue.Full:
        print("put with timeout=0.05 raises queue.Full")
    print(f"qsize={tiny.qsize()} full={tiny.full()}")

    # Many producers, many consumers, join()-based shutdown.
    q = queue.Queue(maxsize=8)
    lock = threading.Lock()
    seen = []

    def produce(pid: int) -> None:
        for seq in range(1000):
            q.put((pid, seq))              # blocks when full

    def consume() -> None:
        while True:
            item = q.get()                 # blocks when empty
            try:
                with lock:
                    seen.append(item)
            finally:
                q.task_done()              # tells join() this item is finished

    workers = [threading.Thread(target=consume, daemon=True) for _ in range(4)]
    producers = [threading.Thread(target=produce, args=(p,)) for p in range(3)]
    for t in workers + producers:
        t.start()
    for t in producers:
        t.join()
    q.join()                               # returns when every put has a task_done
    # The daemon workers are still parked in get(); they die with the process.

    duplicates = len(seen) - len(set(seen))
    print(f"produced=3000 consumed={len(seen)} distinct={len(set(seen))} "
          f"duplicates={duplicates} leftInQueue={q.qsize()}")
    print("PASS" if len(seen) == 3000 and duplicates == 0 and q.empty() else "FAIL")


if __name__ == "__main__":
    main()`
              }
            ]}
          />
        </div>
      ),
    },
  ],
};
