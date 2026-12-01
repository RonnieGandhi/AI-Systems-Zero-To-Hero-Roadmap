import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";
import Link from "@/components/link";

export const title = "Deadlock Prevention and Lock Ordering";
export const summary = "Why two opposite transfers between the same pair of accounts can freeze forever, and how the four Coffman conditions turn the fix into a checklist: a global lock order, tryLock with jittered backoff, all at once acquisition, a coarse lock, or a design that never nests locks. Includes detection with thread dumps and wait for graphs, plus runnable Java, TypeScript and Python programs that deadlock and then finish.";

export const content: ProblemContent = {
  slug: "deadlockavoidance",
  title: "Deadlock Prevention and Lock Ordering",
  order: 35,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>A deadlock is a state in which every thread in a group holds a lock and waits for a lock that another thread in the group holds, so none of them can ever continue. Nothing crashes and nothing is logged. The threads simply stop, the CPU goes quiet, and every request that needs those locks times out until someone restarts the process. The bug needs an unlucky interleaving, so it passes every single threaded test and shows up under production load.</p>
          <p>A deadlock needs four conditions to hold at the same time, called the Coffman conditions. They are useful in an interview because they turn the question of how to prevent deadlock into a checklist. You pick a condition, break it by design, and then say which one you broke.</p>
          <ContentTable
            headers={["Condition", "What it means", "In the transfer example", "A fix that breaks it"]}
            rows={[
              {
                "Condition": "**Mutual exclusion**",
                "What it means": "A lock has at most one holder at a time",
                "In the transfer example": "Only one thread can hold the lock on account A",
                "A fix that breaks it": "Avoid the lock: compare and swap on a version number, immutable snapshots, or one owner thread per account"
              },
              {
                "Condition": "**Hold and wait**",
                "What it means": "A thread keeps what it holds while it waits for more",
                "In the transfer example": "Thread 1 holds A and waits for B",
                "A fix that breaks it": "Acquire all locks at once, or never hold one lock while asking for another"
              },
              {
                "Condition": "**No preemption**",
                "What it means": "A lock can only be released by the thread that holds it",
                "In the transfer example": "Nothing can take A away from thread 1",
                "A fix that breaks it": "`tryLock` with a timeout, so a thread preempts itself and gives its lock back, or a database that aborts a victim transaction"
              },
              {
                "Condition": "**Circular wait**",
                "What it means": "A cycle of threads exists in which each waits for the next",
                "In the transfer example": "Thread 1 waits for thread 2 and thread 2 waits for thread 1",
                "A fix that breaks it": "One global lock order, so every wait points from a lower key to a higher key and no cycle can close"
              }
            ]}
          />
          <p>Breaking any single condition is enough. Mutual exclusion is rarely removable for a money transfer that must change two balances together, so real systems usually break circular wait with an ordering rule or break no preemption with a timeout and a retry.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "The Classic Transfer Deadlock",
      icon: "🔒",
      content: (
        <div className="stack-md">
          <p>Take two accounts, A and B, each holding 100. Thread 1 runs <code>transfer(A, B, 10)</code> and thread 2 runs <code>transfer(B, A, 20)</code>. Each transfer locks its source account first and its destination second, which is the natural way to write it and the way it reads in the argument list.</p>
          <AsciiDiagram diagram={`
Two opposite transfers, lock source then destination
====================================================================

time   Thread 1: transfer(A, B, 10)       Thread 2: transfer(B, A, 20)
----   --------------------------------   --------------------------------
t0     lock(A)  acquired
t1                                        lock(B)  acquired
t2     lock(B)  BLOCKED, held by T2
t3                                        lock(A)  BLOCKED, held by T1
t4     waits for T2 forever               waits for T1 forever

Wait-for graph:   T1 --waits for--> T2 --waits for--> T1    (a cycle)
`} />
          <p>At t2 each thread holds one lock and asks for the lock the other one holds. Thread 1 waits for thread 2 and thread 2 waits for thread 1, which is the cycle. The gap between the first and the second lock call is only a few microseconds in a bare transfer, but it grows as soon as real work sits between them, such as a log call, a database call or a callback. As an illustration, if the gap is 2 microseconds and each direction receives 10,000 transfers a second on the same pair, two opposite transfers overlap inside the gap roughly 400 times a second (10,000 times 10,000 times 4 microseconds). A single threaded test never sees it.</p>
          <p>The fix that interviewers expect first is to make both transfers lock in the same order. If account A has the smaller id, both threads lock A first.</p>
          <AsciiDiagram diagram={`
The same two transfers with a global order (smaller id first)
====================================================================

time   Thread 1: transfer(A, B, 10)       Thread 2: transfer(B, A, 20)
----   --------------------------------   --------------------------------
t0     lock(A)  acquired
t1                                        lock(A)  BLOCKED, held by T1
t2     lock(B)  acquired
t3     move money, unlock(B), unlock(A)
t4                                        lock(A)  acquired
t5                                        lock(B)  acquired, move money,
                                          unlock(B), unlock(A)

Wait-for graph:   T2 --waits for--> T1    (T1 never waits for T2, so no cycle)
`} />
          <p>Thread 2 still waits, but it waits for thread 1 and thread 1 never waits for thread 2. The rule guarantees this in general. A thread that holds a lock with key k only ever asks for locks with a larger key, so any chain of waits has strictly increasing keys. A chain like that cannot loop back to its start, and the thread at the end of it, which holds the largest key, can always run.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "The Fixes and the Condition Each One Breaks",
      icon: "🛠",
      content: (
        <div className="stack-md">
          <p>Five fixes cover almost every interview answer. The table names the Coffman condition each one removes, so you can justify the choice instead of just naming a technique.</p>
          <ContentTable
            headers={["Fix", "Condition it breaks", "How it works", "Cost or risk"]}
            rows={[
              {
                "Fix": "**Global lock ordering**",
                "Condition it breaks": "Circular wait",
                "How it works": "Sort every lock set by one unique key and always acquire in that order, for example the smaller account id first",
                "Cost or risk": "Every code path must follow the rule, and the whole lock set must be known before the first acquire"
              },
              {
                "Fix": "**tryLock with timeout and backoff**",
                "Condition it breaks": "No preemption",
                "How it works": "Ask for the second lock with a timeout. On failure release the first lock, wait a random time and retry",
                "Cost or risk": "Can livelock without jitter, needs a retry cap, and the work before the failure must be safe to redo"
              },
              {
                "Fix": "**Acquire all locks at once**",
                "Condition it breaks": "Hold and wait",
                "How it works": "Take every needed lock in one atomic step, either under a master lock that guards acquisition or with an all or nothing tryLock that releases partial gains",
                "Cost or risk": "A master lock serializes all acquisitions, and an all or nothing attempt needs rollback of partial gains and a retry"
              },
              {
                "Fix": "**Single coarse lock**",
                "Condition it breaks": "Circular wait, because only one lock exists",
                "How it works": "One lock guards the whole structure, so no thread ever waits for a second lock",
                "Cost or risk": "No parallelism, and every operation queues behind the slowest one"
              },
              {
                "Fix": "**Avoid nested locking by redesigning the data flow**",
                "Condition it breaks": "Hold and wait",
                "How it works": "Never hold one lock while taking another. Debit under lock A, release it, then credit under lock B with a ledger entry between the steps, or give each account one owner thread and send it commands",
                "Cost or risk": "The state between the two steps is visible, so a failure in the second step needs a compensating action"
              }
            ]}
          />
          <p>A sixth idea breaks mutual exclusion itself. Keep a version number on each account and commit with compare and swap, retrying on conflict. <Link prefetch={false} href="/machine-coding/problems/92-digital-wallet-advanced" className="content-internal-link">Digital Wallet (Advanced)</Link> uses version checks like this, although its Java swap methods are themselves synchronized, so there the versions add optimistic validation on top of short locks. A true atomic compare and swap removes lock waits for single object updates, but a transfer that must change two objects together still needs a lock or a transaction around the commit.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Lock Ordering With Equal Keys",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <p>Lock ordering needs a total order, which means any two distinct locks must compare as strictly smaller or larger. Three situations break that, and each has a standard answer.</p>
          <ContentTable
            headers={["Situation", "What goes wrong", "Fix"]}
            rows={[
              {
                "Situation": "**The same object on both sides**, such as a transfer from an account to itself",
                "What goes wrong": "A reentrant lock tolerates being taken twice, but a plain Python `Lock` or a non reentrant async mutex blocks the thread on itself forever",
                "Fix": "Compare identity first, then reject the request or treat it as a no-op, or lock only once"
              },
              {
                "Situation": "**Different objects with the same key**, such as sorting by owner name, by balance or by `hashCode`",
                "What goes wrong": "Neither object is first, so two threads can pick opposite orders and the cycle is back",
                "Fix": "Order by a unique and immutable key such as an id from an atomic counter or a database primary key"
              },
              {
                "Situation": "**A key that can only tie**, such as `System.identityHashCode`, which is not guaranteed unique",
                "What goes wrong": "Collisions are rare, so the bug appears once in millions of calls and is nearly impossible to reproduce",
                "Fix": "On a tie take a global tie-break lock first and then both locks in any order, so tied pairs queue behind one another"
              }
            ]}
          />
          <p>The tie-break lock works because every thread that meets a tie must hold the tie-break lock for the whole operation, so two tied transfers can never be in the middle of acquiring the same pair at once. Threads that do not tie keep using the key order. The cost is paid only on a collision. The cleaner answer is to make ties impossible by giving every lockable object a unique id when it is created, which is what the programs on this page do with an <code>AtomicLong</code> in Java, a module counter in TypeScript and <code>itertools.count</code> in Python.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Lock Ordering With Dynamic Lock Sets",
      icon: "🧮",
      content: (
        <div className="stack-md">
          <p>A transfer locks exactly two objects, but many designs lock a set that is only known at runtime, such as every product in a cart, every seat in a booking or every account in a batch settlement. The same ordering rule applies if you follow four steps.</p>
          <ol>
            <li>Resolve the full set of objects to lock before taking any lock, using read only lookups.</li>
            <li>Remove duplicates, because the same lock taken twice hangs a non reentrant lock and a cart can easily contain one product on two lines.</li>
            <li>Sort the set by the global key.</li>
            <li>Acquire in that order, run the critical section, and release in reverse order inside a <code>finally</code> block or a <code>with</code> statement.</li>
          </ol>
          <p>If the set can grow after you start, for example when you discover that you also need an account whose key is lower than one you already hold, you cannot simply acquire it. Release everything and restart with the larger set, or take the late lock with <code>tryLock</code> and a timeout. Layered code can also use a lock hierarchy, where each kind of lock gets a rank, such as wallet before ledger before metrics, and a thread may only acquire locks of a higher rank than the ones it holds. When the locks are striped, which means a fixed array of locks chosen by hashing the key, two different keys can land on the same stripe, so deduplicate and sort the stripe indexes and not the keys.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Livelock and Starvation: The Cousins",
      icon: "🔁",
      content: (
        <div className="stack-md">
          <p>Deadlock is one of three ways a concurrent program fails to make progress. The other two look different from the outside, and interviewers like to ask which one a given fix can cause.</p>
          <ContentTable
            headers={["Failure", "What the threads are doing", "CPU", "Typical cause", "Fix"]}
            rows={[
              {
                "Failure": "**Deadlock**",
                "What the threads are doing": "Blocked, each waiting for a lock another one holds",
                "CPU": "Idle",
                "Typical cause": "A cycle of lock waits",
                "Fix": "Lock ordering, timeouts, detection and a victim"
              },
              {
                "Failure": "**Livelock**",
                "What the threads are doing": "Running and reacting to each other, but never finishing",
                "CPU": "Busy",
                "Typical cause": "Both threads back off and retry in step, such as `tryLock` with the same pause every time",
                "Fix": "Random jitter, exponential backoff, a retry cap, or a tie rule such as lower id goes first"
              },
              {
                "Failure": "**Starvation**",
                "What the threads are doing": "One thread rarely or never gets the lock while the others make progress",
                "CPU": "Busy",
                "Typical cause": "An unfair lock that lets running threads barge in, or readers that keep a writer waiting",
                "Fix": "A fair lock such as `new ReentrantLock(true)`, a first in first out queue, or bounded batch sizes"
              }
            ]}
          />
          <p>The <code>tryLock</code> fix trades one failure for the other. If both threads fail to get the second lock, release the first and retry after exactly the same pause, they collide again and again without ever finishing. A random pause that grows toward a ceiling breaks the symmetry, which is why the programs on this page use jitter, and the retry cap turns an endless loop into a clear failure that the caller can handle. Fair locks remove starvation by granting the lock in arrival order, at the price of lower throughput, because a running thread is not allowed to reacquire the lock ahead of a waiter.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Detecting a Deadlock",
      icon: "🔍",
      content: (
        <div className="stack-md">
          <p>Prevention breaks a Coffman condition by design. Avoidance, such as the banker's algorithm, grants a request only if the system stays in a safe state, which needs every thread's maximum demand in advance and is rare in application code. Detection lets the deadlock happen, notices it and recovers. You need detection even with good prevention, because one code path that ignores the lock order is enough to bring the cycle back.</p>
          <p>The cheapest tool is a thread dump. In Java, <code>jstack &lt;pid&gt;</code>, <code>jcmd &lt;pid&gt; Thread.print</code> or <code>kill -3 &lt;pid&gt;</code> prints every stack, and when a cycle exists the dump ends with a section headed <code>Found one Java-level deadlock</code> that names each thread, the lock it waits for and the thread that holds it. In Python, <code>faulthandler.dump_traceback_later(timeout)</code> dumps every stack after a delay and <code>py-spy dump</code> does it from outside the process. Node has no blocked threads to dump. An async deadlock is just promises that never settle, so you find it with timeouts and with a metric for how long each lock has been held.</p>
          <p>Inside the process, <code>ThreadMXBean.findDeadlockedThreads()</code> returns the ids of the threads that sit on a cycle, including threads waiting on a <code>ReentrantLock</code>, while <code>findMonitorDeadlockedThreads()</code> only covers <code>synchronized</code> monitors. The Java program below uses the first method and then interrupts the two threads. That recovery works because they wait with <code>lockInterruptibly()</code>. A thread blocked in plain <code>lock()</code> or in <code>synchronized</code> ignores interrupts and stays stuck until the process ends, which is a good reason to prefer interruptible or timed acquisition in code that might deadlock.</p>
          <p>The general technique is a wait for graph. Each thread or transaction is a node, and an edge from T to U means that T waits for a lock that U holds. A deadlock exists exactly when the graph has a cycle, and a depth first search finds one in time proportional to the nodes plus the edges. <Link prefetch={false} href="/machine-coding/problems/63-distributed-lock" className="content-internal-link">Distributed Lock Manager</Link> keeps such a graph in its <code>DeadlockDetector</code> and rejects the acquire that would close a cycle. Databases do the same after the fact. PostgreSQL starts looking for a cycle once a lock wait has lasted <code>deadlock_timeout</code>, which is 1 second by default, and InnoDB checks as transactions begin to wait unless detection is switched off. Either one picks a victim, aborts it with an error, and expects the application to retry the whole transaction. <Link prefetch={false} href="/system-design/core-concepts/42-transaction-isolation-and-mvcc" className="content-internal-link">Transaction Isolation and MVCC</Link> covers the row locks that these deadlocks come from.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Choosing Between the Fixes",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <p>No fix wins everywhere, so name the situation first and pick the fix that fits it. The table lists the situations that come up most often in machine coding rounds.</p>
          <ContentTable
            headers={["Situation", "Best fit", "Why"]}
            rows={[
              {
                "Situation": "A pair or a set of objects that all have unique ids, such as transfers and seat holds",
                "Best fit": "**Global lock ordering**",
                "Why": "It costs one comparison or one sort, and it makes the cycle impossible by construction"
              },
              {
                "Situation": "The lock set is only discovered during the work, or callbacks you do not control run under the lock",
                "Best fit": "**tryLock with timeout and jittered backoff**",
                "Why": "You cannot sort locks you cannot see, but you can always give up and try again"
              },
              {
                "Situation": "Small in-memory structure, short critical sections, low contention",
                "Best fit": "**A single coarse lock**",
                "Why": "It is the simplest correct answer, and contention only matters once profiling shows it"
              },
              {
                "Situation": "The two steps may happen separately and money in flight is acceptable",
                "Best fit": "**Avoid nested locking**, with a ledger entry or a saga between the steps",
                "Why": "No thread ever holds one lock while waiting for another, at the cost of a compensating action on failure"
              },
              {
                "Situation": "The state lives in a database",
                "Best fit": "**One transaction with rows locked in key order, plus a retry on the deadlock error**",
                "Why": "The database already detects cycles, and ordered updates keep the victims rare"
              },
              {
                "Situation": "The lock spans several processes",
                "Best fit": "**A lease with a time to live and a fencing token**",
                "Why": "Lease expiry is the preemption, because a holder that stalls loses the lock and the token rejects its late writes"
              }
            ]}
          />
          <p>A good interview answer states the default and the escape hatch together. Say that you will order locks by account id because the set is known, that a self transfer is rejected before locking, and that you would switch to <code>tryLock</code> with jitter if the design later had to call out to code that takes other locks.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where It Shows Up in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>These problems take locks on more than one object, or deliberately avoid doing so. The first four rows are the places where an ordering rule decides whether the design is correct, and the remaining rows show the other fixes from this page.</p>
          <ContentTable
            headers={["Problem", "Locks it takes", "Fix it uses"]}
            rows={[
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/19-digital-wallet" className="content-internal-link">Digital Wallet</Link>,
                "Locks it takes": <>In the Java and Python blueprints, <code>P2PTransferCommand.execute()</code> and <code>undo()</code> lock the source and destination wallets, lower id first.</>,
                "Fix it uses": "Global lock ordering. The TypeScript blueprint takes no lock because its transfer is one synchronous step."
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/92-digital-wallet-advanced" className="content-internal-link">Digital Wallet (Advanced)</Link>,
                "Locks it takes": <>The Java <code>transfer()</code> nests two <code>synchronized</code> wallet monitors, lower wallet id first.</>,
                "Fix it uses": "Global lock ordering wrapped around an optimistic version check."
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/61-ecommerce-cart" className="content-internal-link">E-commerce Cart &amp; Checkout</Link>,
                "Locks it takes": <>In the Java and Python blueprints, <code>OrderService.placeOrder()</code> sorts the cart's product ids, takes each product lock in that order and releases them in reverse.</>,
                "Fix it uses": "Global lock ordering over a dynamic lock set."
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/110-restaurant-reservation" className="content-internal-link">Restaurant Reservation System</Link>,
                "Locks it takes": <>In the Java and Python blueprints, <code>Table.bookAll()</code> and <code>releaseAll()</code> lock every table of a reservation in id order, check all of them, then insert into all or none. The TypeScript blueprint runs the same steps with no await between them.</>,
                "Fix it uses": "Global lock ordering over a dynamic lock set, because a large party may need several combined tables."
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/06-movie-booking-bms" className="content-internal-link">Movie Booking (BookMyShow)</Link>,
                "Locks it takes": <>The Java and Python <code>createBooking()</code> sort the seat ids, but lock, reserve and unlock each seat in turn and roll back the seats already held if one fails.</>,
                "Fix it uses": "Ordering plus not nesting locks. No thread holds two seat locks at once, so the sort keeps the order predictable and becomes essential if a design ever holds several seat locks together."
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/05-splitwise" className="content-internal-link">Splitwise</Link>,
                "Locks it takes": <>One lock for the whole service, taken in <code>addExpense()</code> and <code>settleUp()</code> in all three blueprints.</>,
                "Fix it uses": "A single coarse lock. With one lock there is nothing to order, at the price of no parallelism between independent expenses."
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/24-inventory-management" className="content-internal-link">Inventory Management</Link>,
                "Locks it takes": <>One <code>ReentrantLock</code> per <code>Product</code>, and each service call takes one product lock at a time.</>,
                "Fix it uses": "Avoiding nested locking. `Product.reserve()` decides inside the product lock whether stock fell below the threshold and notifies the low stock observers only after it releases the lock, so an observer that locks a second product cannot create the nesting this page warns about."
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/63-distributed-lock" className="content-internal-link">Distributed Lock Manager</Link>,
                "Locks it takes": <>A wait for graph in <code>DeadlockDetector</code> and leases that expire.</>,
                "Fix it uses": "Detection of a cycle before the acquire is granted, and preemption through the lease."
              }
            ]}
          />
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
                "Trap": "Locking the source and then the destination in argument order",
                "Why": "Opposite transfers between the same pair form a cycle, and the bug hides until real load",
                "Fix": "Sort the two locks by a unique key before acquiring either one"
              },
              {
                "Trap": "Ordering by `hashCode()` or by a non unique field",
                "Why": "Two different accounts can compare equal, so each thread may pick its own order",
                "Fix": "Use an id assigned once from an atomic counter or a primary key, or add a tie-break lock"
              },
              {
                "Trap": "Transfer from an account to itself",
                "Why": "A non reentrant lock such as a Python `Lock` blocks the thread on its own lock forever",
                "Fix": "Check `from == to` before locking and return or reject"
              },
              {
                "Trap": "Calling a callback, listener or overridable method while holding a lock",
                "Why": "The foreign code may take other locks, which adds edges to the wait graph that nobody can see",
                "Fix": "Collect the event under the lock and fire it after releasing, or hand it to a queue"
              },
              {
                "Trap": "One code path that locks in the opposite order",
                "Why": "A rule that is followed in nine places and broken in the tenth still deadlocks",
                "Fix": "Put acquisition in one helper that takes the whole set and sorts it, and review any direct lock call"
              },
              {
                "Trap": "Using `tryLock` and retrying immediately with the same pause",
                "Why": "Both threads fail, release, retry together and fail again, which is a livelock",
                "Fix": "Add random jitter that grows with each attempt and cap the number of retries"
              },
              {
                "Trap": "Forgetting `finally` or `with` around the second lock",
                "Why": "An exception after the first acquire leaves a lock held forever, and the next caller hangs",
                "Fix": "Pair every acquire with a `try` and `finally` that releases it, or use `with` in Python"
              },
              {
                "Trap": "Believing the GIL or a single threaded runtime rules out deadlock",
                "Why": "Python locks still deadlock across threads, and in Node a task that awaits while holding an async mutex deadlocks with another task",
                "Fix": "Apply the same ordering rule to async mutexes and avoid awaiting I/O while holding a lock"
              },
              {
                "Trap": "Answering with a timeout alone and no retry policy",
                "Why": "A timeout detects the cycle but does not say what happens next, and the same request may cycle again",
                "Fix": "State the policy: release, back off with jitter, retry a bounded number of times, then fail the request"
              }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "How to Present in an Interview",
      icon: "🎤",
      content: (
        <div className="stack-md">
          <p>"A transfer touches two accounts, so two opposite transfers could each hold one lock and wait for the other. That is a circular wait, so I will break it with a global order. Every account gets a unique id when it is created, and every transfer locks the smaller id first. A transfer from an account to itself is rejected before any lock is taken. If the lock set becomes dynamic I will deduplicate and sort it first, and if I ever have to call code I do not control while holding a lock, I will switch to <code>tryLock</code> with a timeout and jittered backoff."</p>
          <p>Close by naming the proof. Start many threads that move money in both directions, give them a deadline of a few seconds, and assert that every worker finished and that the total money is unchanged. The drivers in the code tabs below do exactly that, and they also run the unordered version first so that the failure is visible and not just claimed.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "When You Do Not Need Lock Ordering",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Ordering only matters when a thread holds one lock and asks for another. If every operation takes a single lock at a time, as the inventory service does with its per product locks, there is no wait chain to order. If a design guards the whole structure with one lock, there is nothing to order either. And in a single threaded runtime such as Node, a critical section that never awaits cannot be interrupted, so it cannot deadlock. The risk returns the moment an await sits between two lock acquisitions, which is why the TypeScript program below deadlocks even though JavaScript has one thread.</p>
          <p>Two related designs remove locks altogether. Giving each account a single owner thread and sending it commands, as in the <Link prefetch={false} href="/machine-coding/design-patterns/command" className="content-internal-link">Command Pattern</Link>, means no other thread touches the balance, though a transfer between two owners then needs a two step protocol with a compensating action. A pool is also a lock in disguise. In an <Link prefetch={false} href="/machine-coding/design-patterns/objectpool" className="content-internal-link">Object Pool Pattern</Link>, a task that borrows one connection and then waits to borrow a second from the same pool can use up the whole pool across tasks and stall, which is hold and wait again. Borrow once per task, or size the pool so that nested borrows cannot exhaust it.</p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Implementation",
      icon: "💻",
      content: (
        <>
        <div className="stack-md">
          <h3>One Program Per Language, Three Phases Each</h3>
          <p>Every tab is a complete program that ends on its own in a couple of seconds. Phase 1 runs the naive transfer, which locks the source and then the destination, with a small test hook that makes the unlucky interleaving certain, and then notices the deadlock without hanging. Phase 2 runs the ordered transfer from eight workers in both directions and checks that all of them finish and that the total money is unchanged. Phase 3 runs the <code>tryLock</code> variant with timeouts and jittered backoff, which also finishes and also conserves the money.</p>
          <ContentTable
            headers={["Language", "How phase 1 notices the deadlock", "How the stuck threads are cleaned up"]}
            rows={[
              {
                "Language": "**Java**",
                "How phase 1 notices the deadlock": "`ThreadMXBean.findDeadlockedThreads()` returns the two thread ids on the cycle, and the driver prints who waits for whom",
                "How the stuck threads are cleaned up": "Both threads wait with `lockInterruptibly()`, so `interrupt()` makes them give up, and they are daemon threads in any case"
              },
              {
                "Language": "**TypeScript**",
                "How phase 1 notices the deadlock": "A deadline race: the two transfers do not settle within 300 ms, and both async mutexes report that they are held with one waiter each",
                "How the stuck threads are cleaned up": "Nothing to clean up, because pending promises hold no handle and the Node process exits when the event loop is empty"
              },
              {
                "Language": "**Python**",
                "How phase 1 notices the deadlock": "The second lock is taken with `acquire(timeout=0.3)`, and both threads report that they gave up",
                "How the stuck threads are cleaned up": "Each thread releases its first lock on the way out, and the threads are daemons so they never block exit"
              }
            ]}
          />
          <p>The programs use a unique id from a counter as the ordering key, skip a transfer from an account to itself before locking, release locks in reverse order inside <code>finally</code> or <code>with</code>, and widen the window between the two lock calls with a short pause in phases 2 and 3, so the ordered code is tested in the same window that deadlocks the naive code. The balances have no overdraft check, because the demo is about lock behaviour and the conserved total is the invariant under test.</p>
        </div>
        <div className="stack-md">
          <CodeTabs
            tabs={[
              {
                label: "Main.java",
                language: "java",
                code: `// ─── DEADLOCK PREVENTION AND LOCK ORDERING (JAVA) ───────────────────────────
// WHAT WE ARE SHOWING:
// 1. naiveTransfer locks the source then the destination, so two opposite
//    transfers deadlock. ThreadMXBean.findDeadlockedThreads() finds the cycle,
//    and interrupting the two threads lets the program exit.
// 2. orderedTransfer always locks the account with the smaller id first, so no
//    cycle of waits can form (it breaks the circular wait condition).
// 3. tryTransfer gives back the first lock when the second stays busy, then
//    retries after a random pause (the thread preempts itself, so waits are bounded).
// ────────────────────────────────────────────────────────────────────────────
import java.lang.management.ManagementFactory;
import java.lang.management.ThreadInfo;
import java.lang.management.ThreadMXBean;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.LockSupport;
import java.util.concurrent.locks.ReentrantLock;

final class Account {
    private static final AtomicLong SEQ = new AtomicLong();

    final long id = SEQ.incrementAndGet();   // unique and never reused, so it never ties
    final ReentrantLock lock = new ReentrantLock();
    private long balance;

    Account(long balance) { this.balance = balance; }

    long balance() { return balance; }       // read after the workers are done
    void move(long delta) { balance += delta; }
}

final class Bank {
    // Stands for work done between the two lock calls (20 microseconds).
    static void pause() { LockSupport.parkNanos(20_000); }

    // BAD: lock order follows the argument order, so A->B and B->A can cycle.
    static void naiveTransfer(Account from, Account to, long amount, CountDownLatch bothHoldFirst)
            throws InterruptedException {
        from.lock.lockInterruptibly();
        try {
            bothHoldFirst.countDown();
            bothHoldFirst.await();           // test hook: makes the unlucky interleaving certain
            to.lock.lockInterruptibly();
            try {
                from.move(-amount);
                to.move(amount);
            } finally {
                to.lock.unlock();
            }
        } finally {
            from.lock.unlock();
        }
    }

    // FIX 1: one global order (smaller id first) for every caller.
    static void orderedTransfer(Account from, Account to, long amount) {
        if (from == to) return;              // equal keys: nothing to move, never lock one lock twice
        Account first = from.id < to.id ? from : to;
        Account second = first == from ? to : from;
        first.lock.lock();
        try {
            pause();
            second.lock.lock();
            try {
                from.move(-amount);
                to.move(amount);
            } finally {
                second.lock.unlock();
            }
        } finally {
            first.lock.unlock();
        }
    }

    // FIX 2: tryLock with a timeout, release everything on failure, back off with jitter.
    static boolean tryTransfer(Account from, Account to, long amount, AtomicInteger retries)
            throws InterruptedException {
        if (from == to) return true;
        for (int attempt = 0; attempt < 50; attempt++) {
            if (from.lock.tryLock(5, TimeUnit.MILLISECONDS)) {
                try {
                    pause();
                    if (to.lock.tryLock(5, TimeUnit.MILLISECONDS)) {
                        try {
                            from.move(-amount);
                            to.move(amount);
                            return true;
                        } finally {
                            to.lock.unlock();
                        }
                    }
                } finally {
                    from.lock.unlock();
                }
            }
            retries.incrementAndGet();
            int cap = 2 << Math.min(attempt, 4);   // 2, 4, 8, 16, 32 ms ceiling
            Thread.sleep(ThreadLocalRandom.current().nextInt(1, cap + 1));
        }
        return false;
    }
}

public class Main {
    interface Task { void run() throws Exception; }

    static Thread daemon(String name, Task task) {
        Thread t = new Thread(() -> {
            try {
                task.run();
            } catch (InterruptedException e) {
                System.out.println("  [" + Thread.currentThread().getName() + "] interrupted while waiting");
            } catch (Exception e) {
                System.out.println("  unexpected: " + e);
            }
        }, name);
        t.setDaemon(true);                   // a stuck thread must not keep the JVM alive
        return t;
    }

    static long total(List<Account> accounts) {
        long sum = 0;
        for (Account a : accounts) sum += a.balance();
        return sum;
    }

    static boolean runAll(List<Callable<Void>> jobs) throws InterruptedException {
        ExecutorService pool = Executors.newFixedThreadPool(jobs.size());
        try {
            List<Future<Void>> futures = pool.invokeAll(jobs, 5, TimeUnit.SECONDS);
            for (Future<Void> f : futures) if (!f.isDone() || f.isCancelled()) return false;
            return true;
        } finally {
            pool.shutdownNow();
        }
    }

    public static void main(String[] args) throws Exception {
        // ---- Part 1: the deadlock, found by the JVM and then broken ----
        Account a = new Account(100), b = new Account(100);
        CountDownLatch bothHoldFirst = new CountDownLatch(2);
        Thread t1 = daemon("T1 A->B", () -> Bank.naiveTransfer(a, b, 10, bothHoldFirst));
        Thread t2 = daemon("T2 B->A", () -> Bank.naiveTransfer(b, a, 20, bothHoldFirst));
        t1.start();
        t2.start();

        ThreadMXBean mx = ManagementFactory.getThreadMXBean();
        long[] stuck = null;
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(3);
        while (stuck == null && System.nanoTime() < deadline) {
            Thread.sleep(20);
            stuck = mx.findDeadlockedThreads();
        }
        System.out.println("naive transfer: deadlock detected = " + (stuck != null));
        if (stuck != null) {
            for (ThreadInfo info : mx.getThreadInfo(stuck)) {
                System.out.println("  " + info.getThreadName() + " waits for a lock held by " + info.getLockOwnerName());
            }
        }
        t1.interrupt();
        t2.interrupt();
        t1.join(1000);
        t2.join(1000);
        System.out.println("after interrupt: A=" + a.balance() + " B=" + b.balance() + " (no money moved)");

        // ---- Part 2: ordered locking, many threads and opposite directions ----
        List<Account> accounts = new ArrayList<>();
        for (int i = 0; i < 4; i++) accounts.add(new Account(1000));
        List<Callable<Void>> jobs = new ArrayList<>();
        for (int w = 0; w < 8; w++) {
            jobs.add(() -> {
                ThreadLocalRandom rnd = ThreadLocalRandom.current();
                for (int i = 0; i < 2_000; i++) {
                    Account from = accounts.get(rnd.nextInt(4));
                    Account to = accounts.get(rnd.nextInt(4));
                    Bank.orderedTransfer(from, to, 1);
                }
                return null;
            });
        }
        boolean finished = runAll(jobs);
        System.out.println("ordered transfers: 8 workers finished = " + finished
            + ", total = " + total(accounts) + " (expected 4000)");

        // ---- Part 3: tryLock with timeout and jittered backoff ----
        Account x = new Account(500), y = new Account(500);
        AtomicInteger retries = new AtomicInteger();
        AtomicInteger gaveUp = new AtomicInteger();
        List<Callable<Void>> tryJobs = new ArrayList<>();
        for (int w = 0; w < 4; w++) {
            final boolean forward = w % 2 == 0;
            tryJobs.add(() -> {
                for (int i = 0; i < 300; i++) {
                    boolean ok = forward ? Bank.tryTransfer(x, y, 1, retries) : Bank.tryTransfer(y, x, 1, retries);
                    if (!ok) gaveUp.incrementAndGet();
                }
                return null;
            });
        }
        boolean tryFinished = runAll(tryJobs);
        System.out.println("tryLock transfers: workers finished = " + tryFinished + ", gave up = " + gaveUp.get()
            + ", total = " + (x.balance() + y.balance()) + " (expected 1000)");
        System.out.println("backoffs taken under contention: " + retries.get());
    }
}`
              },
              {
                label: "deadlock-demo.ts",
                language: "typescript",
                code: `// ─── DEADLOCK PREVENTION AND LOCK ORDERING (TYPESCRIPT) ─────────────────────
// WHAT WE ARE SHOWING:
// JavaScript runs one piece of synchronous code at a time, so two threads can
// never block each other. A deadlock still happens when async code awaits a
// lock while it already holds another one and a second task awaits the same
// two locks in the opposite order.
// 1. naiveTransfer awaits the source lock then the destination lock.
// 2. orderedTransfer awaits the lock with the smaller id first (no cycle).
// 3. tryTransfer waits with a timeout, gives back what it holds, and retries
//    after a random pause.
// ────────────────────────────────────────────────────────────────────────────
class AsyncMutex {
  private held = false;
  private readonly queue: Array<() => void> = [];

  get isHeld(): boolean { return this.held; }
  get waiting(): number { return this.queue.length; }

  acquire(): Promise<void> {
    if (!this.held) {
      this.held = true;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => this.queue.push(resolve));
  }

  // Resolves true when the lock was taken and false when the wait timed out.
  tryAcquire(timeoutMs: number): Promise<boolean> {
    if (!this.held) {
      this.held = true;
      return Promise.resolve(true);
    }
    return new Promise<boolean>((resolve) => {
      const grant = (): void => {
        clearTimeout(timer);
        resolve(true);
      };
      const timer = setTimeout(() => {
        const i = this.queue.indexOf(grant);
        if (i >= 0) this.queue.splice(i, 1);
        resolve(false);
      }, timeoutMs);
      this.queue.push(grant);
    });
  }

  release(): void {
    const next = this.queue.shift();
    if (next) next();          // hand the lock straight to the next waiter
    else this.held = false;
  }
}

let nextId = 1;

class Account {
  readonly id = nextId++;      // unique and never reused, so it never ties
  readonly mutex = new AsyncMutex();
  constructor(readonly name: string, public balance: number) {}
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// BAD: lock order follows the argument order, and the await between the two
// acquires stands for a database call, which is where the other task slips in.
async function naiveTransfer(from: Account, to: Account, amount: number): Promise<void> {
  await from.mutex.acquire();
  try {
    await sleep(10);
    await to.mutex.acquire();
    try {
      from.balance -= amount;
      to.balance += amount;
    } finally {
      to.mutex.release();
    }
  } finally {
    from.mutex.release();
  }
}

// FIX 1: one global order (smaller id first) for every caller.
async function orderedTransfer(from: Account, to: Account, amount: number): Promise<void> {
  if (from === to) return;     // equal keys: nothing to move, never lock one mutex twice
  const [first, second] = from.id < to.id ? [from, to] : [to, from];
  await first.mutex.acquire();
  try {
    await sleep(1);
    await second.mutex.acquire();
    try {
      from.balance -= amount;
      to.balance += amount;
    } finally {
      second.mutex.release();
    }
  } finally {
    first.mutex.release();
  }
}

// FIX 2: wait with a timeout, release everything on failure, back off with jitter.
async function tryTransfer(from: Account, to: Account, amount: number, stats: { retries: number }): Promise<boolean> {
  if (from === to) return true;
  for (let attempt = 0; attempt < 50; attempt++) {
    if (await from.mutex.tryAcquire(20)) {
      try {
        await sleep(1);
        if (await to.mutex.tryAcquire(20)) {
          try {
            from.balance -= amount;
            to.balance += amount;
            return true;
          } finally {
            to.mutex.release();
          }
        }
      } finally {
        from.mutex.release();
      }
    }
    stats.retries++;
    await sleep(1 + Math.random() * (2 << Math.min(attempt, 4)));
  }
  return false;
}

// Resolves true if the work finishes in time, false otherwise.
async function finishesWithin(work: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  const done = work.then(() => true);
  const finished = await Promise.race([done, timeout]);
  clearTimeout(timer);
  return finished;
}

const total = (accounts: Account[]): number => accounts.reduce((sum, a) => sum + a.balance, 0);

async function main(): Promise<void> {
  // ---- Part 1: the deadlock, noticed by a deadline ----
  const a = new Account("A", 100);
  const b = new Account("B", 100);
  const naive = Promise.all([naiveTransfer(a, b, 10), naiveTransfer(b, a, 20)]);
  const naiveDone = await finishesWithin(naive, 300);
  console.log("naive transfer: finished within 300 ms = " + naiveDone + " (deadlock suspected)");
  console.log("  A held = " + a.mutex.isHeld + ", waiters = " + a.mutex.waiting
    + " | B held = " + b.mutex.isHeld + ", waiters = " + b.mutex.waiting);
  console.log("  balances unchanged: A=" + a.balance + " B=" + b.balance);

  // ---- Part 2: ordered locking, many tasks and opposite directions ----
  const accounts = [1, 2, 3, 4].map((n) => new Account("acc" + n, 1000));
  const workers: Array<Promise<void>> = [];
  for (let w = 0; w < 8; w++) {
    workers.push((async () => {
      for (let i = 0; i < 50; i++) {
        const from = accounts[Math.floor(Math.random() * 4)];
        const to = accounts[Math.floor(Math.random() * 4)];
        await orderedTransfer(from, to, 1);
      }
    })());
  }
  const orderedDone = await finishesWithin(Promise.all(workers), 5000);
  console.log("ordered transfers: 8 workers finished = " + orderedDone
    + ", total = " + total(accounts) + " (expected 4000)");

  // ---- Part 3: timeout locks with jittered backoff ----
  const x = new Account("X", 500);
  const y = new Account("Y", 500);
  const stats = { retries: 0 };
  let gaveUp = 0;
  const tryWorkers: Array<Promise<void>> = [];
  for (let w = 0; w < 4; w++) {
    const forward = w % 2 === 0;
    tryWorkers.push((async () => {
      for (let i = 0; i < 20; i++) {
        const ok = forward ? await tryTransfer(x, y, 1, stats) : await tryTransfer(y, x, 1, stats);
        if (!ok) gaveUp++;
      }
    })());
  }
  const tryDone = await finishesWithin(Promise.all(tryWorkers), 5000);
  console.log("tryAcquire transfers: workers finished = " + tryDone + ", gave up = " + gaveUp
    + ", total = " + total([x, y]) + " (expected 1000)");
  console.log("backoffs taken under contention: " + stats.retries);
}

void main();`
              },
              {
                label: "deadlock_demo.py",
                language: "python",
                code: `# ─── DEADLOCK PREVENTION AND LOCK ORDERING (PYTHON) ─────────────────────────
# WHAT WE ARE SHOWING:
# The GIL does not prevent deadlock. It only keeps one bytecode step atomic,
# while a transfer needs two locks held across several steps.
# 1. naive_transfer locks the source then the destination. The destination
#    lock is taken with a timeout so the demo detects the deadlock and exits.
#    A plain "with dst.lock" here would block both threads forever.
# 2. ordered_transfer always locks the account with the smaller id first.
# 3. try_transfer gives back the first lock when the second is busy and
#    retries after a random pause.
# ────────────────────────────────────────────────────────────────────────────
import itertools
import random
import threading
import time
import types
from concurrent.futures import ThreadPoolExecutor, wait

_ids = itertools.count(1)


def pause():
    time.sleep(0.0002)                         # stands for work done between the two lock calls


class Account:
    def __init__(self, name, balance):
        self.id = next(_ids)       # unique and never reused, so it never ties
        self.name = name
        self.balance = balance
        self.lock = threading.Lock()   # not reentrant: locking it twice blocks forever


class Counter:
    """A leaf lock: held for one increment and never while taking another lock."""

    def __init__(self):
        self._value = 0
        self._lock = threading.Lock()

    def increment(self):
        with self._lock:
            self._value += 1

    @property
    def value(self):
        with self._lock:
            return self._value


# BAD: lock order follows the argument order, so A->B and B->A can cycle.
def naive_transfer(src, dst, amount, hooks, outcomes):
    with src.lock:
        hooks.both_hold_first.wait(timeout=2)  # test hook: makes the unlucky interleaving certain
        if not dst.lock.acquire(timeout=0.3):  # the timeout is how this demo notices the cycle
            name = threading.current_thread().name
            outcomes.append(name + " holds " + src.name + " and gave up waiting for " + dst.name)
            hooks.both_gave_up.wait(timeout=2)  # test hook: neither lock frees up before both gave up
            return False
        try:
            src.balance -= amount
            dst.balance += amount
        finally:
            dst.lock.release()
    return True


# FIX 1: one global order (smaller id first) for every caller.
def ordered_transfer(src, dst, amount):
    if src is dst:
        return                                 # equal keys: nothing to move, never lock one Lock twice
    first, second = (src, dst) if src.id < dst.id else (dst, src)
    with first.lock:
        pause()
        with second.lock:
            src.balance -= amount
            dst.balance += amount


# FIX 2: acquire with a timeout, release everything on failure, back off with jitter.
def try_transfer(src, dst, amount, retries):
    if src is dst:
        return True
    for attempt in range(50):
        if src.lock.acquire(timeout=0.005):
            try:
                pause()
                if dst.lock.acquire(timeout=0.005):
                    try:
                        src.balance -= amount
                        dst.balance += amount
                        return True
                    finally:
                        dst.lock.release()
            finally:
                src.lock.release()
        retries.increment()
        time.sleep(random.uniform(0.001, 0.002 * 2 ** min(attempt, 4)))
    return False


def run_workers(job, count, timeout=5.0):
    """Runs job(worker_index) on count threads. Returns True if all finished in time."""
    pool = ThreadPoolExecutor(max_workers=count)
    try:
        futures = [pool.submit(job, w) for w in range(count)]
        done, not_done = wait(futures, timeout=timeout)
        for f in done:
            f.result()                         # re-raise any worker error
        return not not_done
    finally:
        pool.shutdown(wait=False, cancel_futures=True)


def main():
    # ---- Part 1: the deadlock, noticed by a timeout ----
    a, b = Account("A", 100), Account("B", 100)
    hooks = types.SimpleNamespace(both_hold_first=threading.Barrier(2), both_gave_up=threading.Barrier(2))
    outcomes = []
    t1 = threading.Thread(target=naive_transfer, args=(a, b, 10, hooks, outcomes), name="T1 A->B", daemon=True)
    t2 = threading.Thread(target=naive_transfer, args=(b, a, 20, hooks, outcomes), name="T2 B->A", daemon=True)
    t1.start()
    t2.start()
    t1.join(3)
    t2.join(3)
    print("naive transfer: deadlock detected by timeout =", len(outcomes) == 2)
    for line in sorted(outcomes):
        print("  " + line)
    print("balances unchanged: A=%d B=%d" % (a.balance, b.balance))

    # ---- Part 2: ordered locking, many threads and opposite directions ----
    accounts = [Account("acc%d" % n, 1000) for n in range(1, 5)]

    def ordered_job(_worker):
        rnd = random.Random()
        for _ in range(500):
            ordered_transfer(rnd.choice(accounts), rnd.choice(accounts), 1)

    finished = run_workers(ordered_job, 8)
    print("ordered transfers: 8 workers finished = %s, total = %d (expected 4000)"
          % (finished, sum(acc.balance for acc in accounts)))

    # ---- Part 3: timeout locks with jittered backoff ----
    x, y = Account("X", 500), Account("Y", 500)
    retries, gave_up = Counter(), Counter()

    def try_job(worker):
        for _ in range(100):
            ok = try_transfer(x, y, 1, retries) if worker % 2 == 0 else try_transfer(y, x, 1, retries)
            if not ok:
                gave_up.increment()

    try_finished = run_workers(try_job, 4)
    print("try_transfer: workers finished = %s, gave up = %d, total = %d (expected 1000)"
          % (try_finished, gave_up.value, x.balance + y.balance))
    print("backoffs taken under contention:", retries.value)


if __name__ == "__main__":
    main()`
              }
            ]}
          />
        </div>
        </>
      ),
    }
  ],
};
