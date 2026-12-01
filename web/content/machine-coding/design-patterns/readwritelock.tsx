import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Read-Write Lock";
export const summary = "A read-write lock lets many readers share a structure at once while a writer gets it alone, which removes the bottleneck a plain mutex creates on read-heavy data. This page builds one in Java, TypeScript and Python and covers fairness and starvation, why you cannot upgrade a read lock, the real cost, and the alternatives.";

export const content: ProblemContent = {
  slug: "readwritelock",
  title: "Read-Write Lock",
  order: 34,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Many shared structures are read far more often than they are written. A routing table, a feature flag map, a cache of user profiles, the children of a directory and the suggestion list of a trie node all change rarely and are consulted constantly. A plain mutex treats every access the same, so two threads that only look at the data still take turns.</p>
          <p>The cost is easy to count. Suppose 8 threads each need the lock for 100 microseconds to read an entry. With a mutex they run one after another and the last thread finishes after about 800 microseconds. If readers may share the lock, all 8 can run together and the batch takes about 100 microseconds on 8 cores. A writer still needs the structure to itself, so it waits for the readers already inside and then runs alone.</p>
          <p>A read-write lock gives you exactly that split. It has a shared mode for readers and an exclusive mode for writers, and it guarantees that a reader never sees the half finished state of a writer. It earns its place when reads dominate, the critical section is long enough to matter and contention is real. That condition is stricter than it sounds, which is why the cost section below tells you to measure.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "The Rules and the Invariant",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>The lock has two modes. Any number of threads may hold the read lock at the same time. Only one thread may hold the write lock, and while it does no reader may hold the lock at all. The invariant the lock must preserve at every instant is that either the writer count is 0 and the reader count is any number, or the writer count is exactly 1 and the reader count is 0. Every correct implementation is a way of keeping that sentence true while threads arrive and leave in any order.</p>
          <ContentTable
            headers={["Lock currently held by", "A new reader asks", "A new writer asks"]}
            rows={[
              {
                "Lock currently held by": "**Nobody**",
                "A new reader asks": "Granted",
                "A new writer asks": "Granted"
              },
              {
                "Lock currently held by": "**One or more readers**",
                "A new reader asks": "Granted or made to wait, depending on the fairness policy",
                "A new writer asks": "Waits until every reader has left"
              },
              {
                "Lock currently held by": "**One writer**",
                "A new reader asks": "Waits",
                "A new writer asks": "Waits"
              }
            ]}
          />
          <p>Inside, the lock needs very little state. It keeps a count of active readers, a flag for an active writer and usually a count of waiting writers, all protected by one ordinary mutex with a condition variable or a wait queue. The lock calls read those fields and either update them or block. The unlock calls update them and wake the waiters who can now proceed. Those fields only decide who may enter. The protected data is a separate thing that you touch while holding the right mode.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Fairness, Starvation and a Worked Timeline",
      icon: "⏱",
      content: (
        <div className="stack-md">
          <p>The rules above do not say who goes first when readers and writers are both waiting. That choice is the lock policy, and every answer has a starvation problem of its own.</p>
          <ContentTable
            headers={["Policy", "Rule", "Who can starve", "Good fit"]}
            rows={[
              {
                "Policy": "**Reader preference**",
                "Rule": "A new reader enters whenever only readers hold the lock, even if a writer is waiting",
                "Who can starve": "Writers, because while at least one reader is always inside the reader count never reaches 0",
                "Good fit": "Read traffic that arrives in bursts and writes that can afford to wait"
              },
              {
                "Policy": "**Writer preference**",
                "Rule": "A new reader waits while any writer is waiting or active",
                "Who can starve": "Readers, because a steady stream of writers keeps the writer queue from ever emptying",
                "Good fit": "Data where fresh writes matter and writers are rare"
              },
              {
                "Policy": "**Fair**",
                "Rule": "Threads are served in arrival order, and the readers at the front of the queue enter together",
                "Who can starve": "Nobody, because every wait is bounded by the work queued ahead of it",
                "Good fit": "When neither starvation is acceptable and some lost throughput is fine"
              }
            ]}
          />
          <h3>Worked timeline</h3>
          <p>Take 4 readers and 2 writers. Readers hold the lock for 10 ticks and writers for 3. The diagram shows the same arrivals under all three policies, with a dot for waiting and a hash for holding the lock.</p>
          <AsciiDiagram diagram={`
Arrivals: R1 at 0, W1 at 2, R2 at 4, R3 at 6, R4 at 8, W2 at 12.  Readers hold 10 ticks, writers hold 3.
Legend:   . waiting    # holding the lock

  tick  0         1         2
  tick  01234567890123456789012345

  READER PREFERENCE
  R1    ##########
  W1      ................###
  R2        ##########
  R3          ##########
  R4            ##########
  W2                .........###

  WRITER PREFERENCE
  R1    ##########
  W1      ........###
  R2        ............##########
  R3          ..........##########
  R4            ........##########
  W2                .###

  FAIR, FIRST COME FIRST SERVED
  R1    ##########
  W1      ........###
  R2        .........##########
  R3          .......##########
  R4            .....##########
  W2                ...........###
`} />
          <ContentTable
            caption="Ticks each thread waited before it got the lock"
            headers={["Policy", "W1", "W2", "R2", "R3", "R4"]}
            rows={[
              { "Policy": "**Reader preference**", "W1": "16", "W2": "9", "R2": "0", "R3": "0", "R4": "0" },
              { "Policy": "**Writer preference**", "W1": "8", "W2": "1", "R2": "12", "R3": "10", "R4": "8" },
              { "Policy": "**Fair**", "W1": "8", "W2": "11", "R2": "9", "R3": "7", "R4": "5" }
            ]}
          />
          <p>Under reader preference, R2 to R4 walk straight in past the waiting W1, so no reader ever waits and W1 waits 16 ticks. If one more reader kept arriving every 5 ticks, the overlap would never break and W1 would wait forever. That is writer starvation. Under writer preference, W1 blocks R2 to R4 at the door, so it waits only for R1 to finish, which is 8 ticks. W2 then jumps ahead of the three waiting readers and waits 1 tick. Those readers wait 12, 10 and 8 ticks, and if writers kept arriving every few ticks they would wait forever. That is reader starvation. Under the fair policy arrival order decides. W1 still waits 8 ticks, but R2 to R4 arrived before W2, so they enter together at tick 13 and W2 waits 11 ticks. Nobody waits longer than the work that was queued before them.</p>
          <p>Real libraries sit in different places on this table. Java <code>ReentrantReadWriteLock</code> in its default non fair mode promises no particular order, but its implementation makes a new reader wait when the thread at the head of the queue is a writer, which keeps a stream of fresh readers from holding writers out in practice. A heavily contended non fair lock can still postpone some threads. Passing <code>true</code> to the constructor selects fair mode, which serves threads in approximately arrival order. Go <code>sync.RWMutex</code> blocks new readers as soon as a writer has called <code>Lock</code>. The hand-built locks later on this page all use writer preference, because it is the simplest policy that cannot starve a writer.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Why You Cannot Upgrade, and the Downgrade That Works",
      icon: "⚠",
      content: (
        <div className="stack-md">
          <p>An upgrade means holding the read lock and asking for the write lock without releasing the read lock first. It looks harmless, for example when you read a value, find it missing and want to insert it. It deadlocks as soon as two threads try it at the same time, because the write lock waits for every reader to leave and each upgrader is itself one of those readers.</p>
          <ContentTable
            headers={["Step", "Thread A", "Thread B", "Readers counted"]}
            rows={[
              { "Step": "**1**", "Thread A": "Takes the read lock", "Thread B": "Not started", "Readers counted": "1" },
              { "Step": "**2**", "Thread A": "Reads the cache and sees a miss", "Thread B": "Takes the read lock and sees the same miss", "Readers counted": "2" },
              { "Step": "**3**", "Thread A": "Asks for the write lock and waits for the count to reach 0", "Thread B": "Still holding its read lock", "Readers counted": "2" },
              { "Step": "**4**", "Thread A": "Still waiting", "Thread B": "Asks for the write lock and waits for the count to reach 0", "Readers counted": "2" }
            ]}
          />
          <p>At step 4 neither thread can make progress. A will not release its read lock until it gets the write lock, and B is in the same position, so the count stays at 2 forever. Java <code>ReentrantReadWriteLock</code> does not try to support the upgrade at all. A thread that holds the read lock and calls <code>writeLock().lock()</code> blocks permanently, even when it is the only reader. The cache driver on this page proves it with a timed <code>tryLock</code> that returns false.</p>
          <h3>The safe replacement</h3>
          <p>Release the read lock, take the write lock and then check the condition again. The second check is not optional, because another writer may have run in the gap between the two locks and already done the work. The Java cache tab does this in <code>getOrLoad</code>. Eight threads miss on the same key at once, they queue for the write lock, and the loader runs exactly once because each one re-checks the map after it gets the lock. Without the re-check the loader could run up to 8 times and later results would overwrite earlier ones.</p>
          <h3>The downgrade that is allowed</h3>
          <p>The other direction is safe. Take the write lock, acquire the read lock while still holding it, and then release the write lock. Acquiring the read lock cannot block, because while you hold the write lock nobody else holds anything. After the release you hold only the read lock, so you can read back what you just wrote and no other writer can slip in between. The <code>replaceAll</code> method in the Java cache tab uses it to return a key list that is guaranteed to match the data it just installed. The hand-built locks are not reentrant, so they cannot downgrade. A <code>lockRead</code> call made while the same thread holds the write lock would wait on itself.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Reentrancy",
      icon: "↻",
      content: (
        <div className="stack-md">
          <p>A reentrant lock lets the thread that holds it acquire it again without blocking on itself. For a read-write lock there are four combinations and they do not behave alike.</p>
          <ContentTable
            headers={["Thread already holds", "Asks for", "Result in ReentrantReadWriteLock"]}
            rows={[
              { "Thread already holds": "**Write**", "Asks for": "Write", "Result in ReentrantReadWriteLock": "Allowed, and the hold count goes up" },
              { "Thread already holds": "**Write**", "Asks for": "Read", "Result in ReentrantReadWriteLock": "Allowed, and this is the first half of a downgrade" },
              { "Thread already holds": "**Read**", "Asks for": "Read", "Result in ReentrantReadWriteLock": "Allowed, even when a writer is queued, because the lock counts read holds per thread" },
              { "Thread already holds": "**Read**", "Asks for": "Write", "Result in ReentrantReadWriteLock": "Blocks forever, which is the upgrade deadlock" }
            ]}
          />
          <p>The read then read case is the subtle one. Under writer preference a nested read must not wait behind a queued writer, because that writer is waiting for the outer read to finish and the outer read is waiting for the nested one. That is a deadlock with a single thread in it. <code>ReentrantReadWriteLock</code> avoids it by tracking read holds per thread and letting such a thread through. Go <code>sync.RWMutex</code> keeps no such record, and its documentation says recursive read locking is prohibited. The hand-built locks on this page are not reentrant, so a nested <code>lockRead</code> can deadlock if a writer queues up between the two calls. The usual cure is structural. Public methods take the lock and private helpers assume it is already held.</p>
          <p>Two LLD blueprints rely on the reentrant cases. In <Link prefetch={false} href="/machine-coding/problems/20-file-system" className="content-internal-link">File System (Unix-like)</Link> the Java <code>createFile</code> takes the global write lock and then calls <code>mkdir</code>, which takes the write lock again, and <code>resolvePath</code>, which takes the read lock while the write lock is held. In <Link prefetch={false} href="/machine-coding/problems/70-follower-system" className="content-internal-link">Follower / Following System</Link> the Java <code>isMutual</code> takes the read lock and calls <code>isFollowing</code>, which takes the read lock again.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "How the Hand-Built Lock Works",
      icon: "⚙",
      content: (
        <div className="stack-md">
          <p>All three hand-built locks keep the same three pieces of state and apply the same two admission rules. A reader may enter only when no writer is active and no writer is waiting. A writer may enter only when no writer is active and no readers are active. Only the waiting mechanism differs. Java uses <code>synchronized</code> with <code>wait</code> and <code>notifyAll</code>. Python uses a <code>threading.Condition</code> with <code>wait</code> and <code>notify_all</code>. TypeScript keeps two queues of promise resolvers and hands the lock on by calling the resolver at the front of the right queue.</p>
          <p>The Java and Python versions re-test their condition in a <code>while</code> loop after every wake up, because one release wakes several waiters at once and only some of them may proceed. They use <code>notifyAll</code> rather than a single notify because one wait set holds both readers and writers. A single wake up could land on a reader that must keep waiting, and the signal would be lost while a runnable writer sleeps on. The TypeScript version needs neither, since it decides who goes next and resolves exactly those promises.</p>
          <h3>Trace of the policy check</h3>
          <p>Every hand-built driver ends with the same scenario. The main thread holds a read lock, a writer queues up behind it, and then a late reader arrives. The table follows the lock state through the scenario.</p>
          <ContentTable
            headers={["Step", "Event", "Active readers", "Waiting writers", "Writer active", "Outcome"]}
            rows={[
              { "Step": "**1**", "Event": "Main takes the read lock", "Active readers": "1", "Waiting writers": "0", "Writer active": "no", "Outcome": "Granted" },
              { "Step": "**2**", "Event": "Writer asks for the write lock", "Active readers": "1", "Waiting writers": "1", "Writer active": "no", "Outcome": "Waits because a reader is inside" },
              { "Step": "**3**", "Event": "Late reader asks for the read lock", "Active readers": "1", "Waiting writers": "1", "Writer active": "no", "Outcome": "Waits because a writer is queued, even though only a reader holds the lock" },
              { "Step": "**4**", "Event": "Main releases the read lock", "Active readers": "0", "Waiting writers": "1", "Writer active": "no", "Outcome": "Waiters are woken and the writer is the only one that can proceed" },
              { "Step": "**5**", "Event": "Writer enters", "Active readers": "0", "Waiting writers": "0", "Writer active": "yes", "Outcome": "The late reader stays blocked while a writer is active" },
              { "Step": "**6**", "Event": "Writer releases the write lock", "Active readers": "0", "Waiting writers": "0", "Writer active": "no", "Outcome": "Late reader enters" }
            ]}
          />
          <p>Under reader preference the late reader would have walked in at step 3, so the recorded order would start with it. Under this lock the order is always main releases, writer, late reader.</p>
          <h3>What the drivers print and why it proves the guarantee</h3>
          <p>Each of the three hand-built drivers prints three lines. The first runs 4 readers that must all wait for each other while still inside the read section, using a barrier in Java and Python and a shared promise in TypeScript. The wait only ends if all 4 hold the lock at once, so the line reads 4 of 4 when readers overlap, and a plain mutex would hit the 2 second timeout and print less. The second runs 6 reader loops and 3 writer loops against two integers, <code>left</code> and <code>right</code>, which a writer increments in two steps with a pause in between. Probes check that no writer is inside while a reader is, that a writer is always alone, and that a reader never sees the two integers differ. The expected line is zero violations with both integers at 150, which is 3 writers times 50 writes. When the locking is removed, the same probe reports a large number of violations in all three languages. The third line is the policy trace above.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "The Cost: Measure Before You Reach for It",
      icon: "📏",
      content: (
        <div className="stack-md">
          <p>A read-write lock is not a faster mutex. It does more work on every acquire and release, because it has to update a reader count, check for waiting writers and wake the right waiters. Even a pure read acquire writes to shared memory, since the reader count lives in one place. On a multi-core machine many readers incrementing the same counter bounce its cache line between cores, so a read heavy workload scales less well than the picture of eight independent readers suggests.</p>
          <p>That overhead is only worth paying when the critical section is long enough for overlap to matter. For a few nanoseconds of work, such as a single hash map lookup, a plain mutex or a concurrent map usually wins, because its bookkeeping is smaller than the read-write lock's. As a rough guide a read-write lock starts to pay off when the read section takes around a microsecond or more, reads outnumber writes by a wide margin and many threads genuinely contend. Those are rules of thumb and not guarantees. Measure with your real read to write ratio, your real section length and your real thread count, for example with JMH in Java, and keep the plain mutex if the numbers do not clearly favour the read-write lock.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Alternatives and How to Choose",
      icon: "🔀",
      content: (
        <div className="stack-md">
          <p>The read-write lock is one of several ways to serve a read heavy structure, and the others are often simpler or faster.</p>
          <ContentTable
            headers={["Option", "How it works", "Wins when", "Costs"]}
            rows={[
              {
                "Option": "**Plain mutex**",
                "How it works": "One thread at a time, readers and writers alike",
                "Wins when": "Critical sections are short or reads and writes are mixed",
                "Costs": "Readers queue behind each other"
              },
              {
                "Option": "**Read-write lock**",
                "How it works": "Shared mode for readers and exclusive mode for writers",
                "Wins when": "Read sections are long, reads dominate and threads really contend",
                "Costs": "More bookkeeping per call, a starvation policy to choose and no upgrade"
              },
              {
                "Option": "**Copy on write**",
                "How it works": "A writer copies the whole structure, changes the copy and swaps it in, as Java `CopyOnWriteArrayList` does",
                "Wins when": "Writes are very rare, the data is small and readers must never block",
                "Costs": "Every write copies everything, so writes are O(n) and memory spikes briefly"
              },
              {
                "Option": "**Immutable snapshot**",
                "How it works": "Build a new immutable version off to the side and publish it with one atomic reference store, and readers grab the reference and use it with no lock",
                "Wins when": "Writes are serialized by one thread or a small lock, and readers can tolerate a version that is a moment old",
                "Costs": "The writer rebuilds the structure and readers may see stale data"
              },
              {
                "Option": "**`StampedLock` optimistic read**",
                "How it works": "A reader takes a stamp without locking, copies the fields it needs into locals and calls `validate(stamp)`. If a writer intervened it retries or falls back to a real read lock",
                "Wins when": "Read sections are tiny and writes are rare, because an optimistic read writes nothing to shared memory",
                "Costs": "Not reentrant, no condition support, and you must not act on the values until validation passes. `tryConvertToWriteLock` can attempt an upgrade that fails instead of deadlocking"
              },
              {
                "Option": "**Concurrent collection**",
                "How it works": "`ConcurrentHashMap` locks or uses compare and swap on small parts of the map",
                "Wins when": "You only need map operations on single keys",
                "Costs": "Compound operations over several entries are not atomic"
              }
            ]}
          />
          <p>A sensible order is to start with a plain mutex or a concurrent collection and to add a read-write lock only when profiling shows readers queueing on a long read section. If the reads are so frequent that the lock's own counter becomes hot, move to an immutable snapshot or an optimistic read. The snapshot idea is the in-process cousin of how databases let readers proceed without blocking writers, which <Link prefetch={false} href="/system-design/core-concepts/42-transaction-isolation-and-mvcc" className="content-internal-link">Transaction Isolation and MVCC</Link> explains. A read-write lock also only protects threads inside one process. Across processes you need a distributed lock, as in <Link prefetch={false} href="/machine-coding/problems/63-distributed-lock" className="content-internal-link">Distributed Lock Manager</Link>, or a design where one owner serializes the writes.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Read-Write Lock Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>These problems use a read-write lock in their Java blueprints. The right column says what to notice, and one row is a deliberate warning about misuse.</p>
          <ContentTable
            headers={["Problem", "What the lock guards", "What to notice"]}
            rows={[
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/20-file-system" className="content-internal-link">File System (Unix-like)</Link>,
                "What the lock guards": "Each `File` and `Directory` holds a `ReentrantReadWriteLock`, and `FileSystem` has a global `ReadWriteLock`",
                "What to notice": "`File.read`, `Directory.getChildren` and `resolvePath` share the read lock, while `File.write`, `addChild`, `mkdir` and `createFile` take the write lock. `createFile` also takes the read lock inside the write lock."
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/31-in-memory-cache-lru" className="content-internal-link">In-Memory Cache (LRU/LFU)</Link>,
                "What the lock guards": "The `InMemoryCache` map and its eviction strategy, behind a `ReentrantReadWriteLock`",
                "What to notice": "Both `get` and `put` take the write lock, because `get` reorders recency and may remove an expired entry. A read lock there would let two readers corrupt the eviction order."
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/10-in-memory-kv-store" className="content-internal-link">In-Memory Key-Value Store</Link>,
                "What the lock guards": "`InMemoryKVStore.globalLock` over the committed global map",
                "What to notice": "After checking the thread's own transaction, `get` reads the global map under the read lock. Non-transactional `set` and `delete`, and the outermost `commit`, take the write lock."
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/70-follower-system" className="content-internal-link">Follower / Following System</Link>,
                "What the lock guards": "`FollowService.rwLock` over the two mirrored adjacency maps and the count caches",
                "What to notice": "`follow` and `unfollow` take the write lock because they update both maps and the counts together. Every query, such as `isFollowing`, `isMutual` and `getFollowerCount`, takes the read lock."
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/25-search-engine-trie" className="content-internal-link">Search Engine with Trie</Link>,
                "What the lock guards": "The suggestion list inside each `TrieNode`",
                "What to notice": "`getSuggestions` takes the read lock and returns a copy, so the caller never iterates a list that a writer is changing. `addSuggestion` takes the write lock."
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/39-in-memory-db-sql" className="content-internal-link">In-Memory SQL Database</Link>,
                "What the lock guards": "The rows, schema and indexes of one `Table`",
                "What to notice": "`select` and `getRawRows` take the read lock, while `addColumn`, `insert` and `delete` take the write lock."
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/64-pastebin-lld" className="content-internal-link">Pastebin (LLD)</Link>,
                "What the lock guards": "The paste store inside `PasteService`",
                "What to notice": "`getPaste` reads under the read lock. When it finds an expired paste it releases the read lock, takes the write lock and checks again before deleting, which is the safe replacement for an upgrade."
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
            headers={["Trap", "Why it bites", "Fix"]}
            rows={[
              {
                "Trap": "Taking the read lock around code that mutates state",
                "Why it bites": "Readers run together, so two of them can change the same structure at once. LRU recency updates, lazy expiry deletes and hit counters all look like reads and are writes",
                "Fix": "Take the write lock on those paths, as `InMemoryCache.get` does in the cache problem, or make the small mutation thread safe on its own with an atomic counter"
              },
              {
                "Trap": "Upgrading a read lock to a write lock",
                "Why it bites": "Two upgraders each wait for the other to leave and both wait forever",
                "Fix": "Release the read lock, take the write lock and re-check, or use `StampedLock.tryConvertToWriteLock`, which can fail instead of hanging"
              },
              {
                "Trap": "Not re-checking after release and reacquire",
                "Why it bites": "Between the two locks another thread may have done the work, so you load twice or overwrite a newer value",
                "Fix": "Repeat the check under the write lock, as `getOrLoad` does in the Java cache tab"
              },
              {
                "Trap": "Ignoring starvation",
                "Why it bites": "Reader preference lets a stream of readers hold a writer out forever, and writer preference can do the same to readers",
                "Fix": "Name the policy you chose and why, and use a fair lock when neither side may starve, accepting the throughput cost"
              },
              {
                "Trap": "Nested read lock under writer preference",
                "Why it bites": "The inner read waits behind a queued writer that is itself waiting for the outer read, so the thread deadlocks with itself",
                "Fix": "Use a lock that counts read holds per thread, such as `ReentrantReadWriteLock`, or let public methods take the lock and private helpers assume it is held"
              },
              {
                "Trap": "Forgetting to release on every path",
                "Why it bites": "An exception between lock and unlock leaves the lock held, and every later writer blocks forever",
                "Fix": "Release in `finally` in Java and TypeScript and use a `with` block in Python, as the `withRead` and `reading` helpers and the cache tab on this page do"
              },
              {
                "Trap": "Returning the protected collection itself",
                "Why it bites": "The caller iterates it after the lock is gone while a writer changes it, which gives a torn view or a `ConcurrentModificationException`",
                "Fix": "Return a copy or an immutable view made while holding the lock, as `TrieNode.getSuggestions` does"
              },
              {
                "Trap": "Assuming a read-write lock is always faster",
                "Why it bites": "The extra bookkeeping can cost more than the overlap saves when the critical section is tiny",
                "Fix": "Measure with the real read to write ratio, and prefer a plain mutex or a concurrent map for short sections"
              },
              {
                "Trap": "Thinking JavaScript needs no lock because it is single threaded",
                "Why it bites": "Two async functions interleave at every `await`, so a reader can run between a writer's two updates",
                "Fix": "Guard the section with an async read-write lock or a promise queue, and keep the `await` points inside the guarded section"
              },
              {
                "Trap": "Holding the lock across slow work such as a network call",
                "Why it bites": "Readers and writers pile up behind the slow section, and with writer preference every new reader waits as well",
                "Fix": "Keep sections short and load outside the lock when a duplicate load is harmless, or track in-flight loads per key when the load must happen once"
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
          <p>"Reads of this structure outnumber writes by something like a hundred to one, and each read walks a list, so a plain mutex would make readers queue behind each other. I'll use a read-write lock with writer preference so a steady stream of readers cannot starve a writer. Reads take the read lock and return a copy, writes take the write lock, and anywhere I'm tempted to upgrade I release the read lock, take the write lock and re-check. I would also benchmark it against a plain mutex or a copy on write snapshot, because for tiny critical sections the simpler lock can win."</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "When NOT to Use a Read-Write Lock",
      icon: "🚫",
      content: (
        <div className="stack-md">
          <ul>
            <li>Writes are frequent, or reads and writes are about equally common. Writers serialize anyway and you pay the extra bookkeeping for nothing.</li>
            <li>The critical section is tiny, such as a single map lookup. A plain mutex or a concurrent map is usually cheaper.</li>
            <li>The "reads" also mutate state, such as LRU recency, lazy expiry or statistics. They need the write lock, so the sharing you wanted never happens.</li>
            <li>The algorithm needs to upgrade in the middle of an operation. Restructure it, or use <code>StampedLock</code> and handle a failed conversion.</li>
            <li>The contenders are in different processes. A lock in memory cannot protect them, so use a distributed lock or give each key a single owner.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Implementation Flavors",
      icon: "💻",
      content: (
        <>
        <div className="stack-md">
          <h3>1. Hand-built lock in Java</h3>
          <p><code>SimpleReadWriteLock</code> is a writer preference lock built from <code>synchronized</code>, <code>wait</code> and <code>notifyAll</code>. It is not reentrant and it has no downgrade. Use it to explain the mechanism in an interview, and use the library class in production code.</p>
          <h3>2. ReentrantReadWriteLock guarding a cache</h3>
          <p>This is the choice for real code. <code>get</code> takes the read lock and <code>put</code> takes the write lock. <code>getOrLoad</code> shows the release, lock and re-check replacement for an upgrade, and <code>replaceAll</code> shows the downgrade. The loader runs under the write lock, which guarantees a single load but makes every reader of the cache wait while it runs. A production cache tracks in-flight loads per key instead, so that only callers of the same key wait. The driver starts 8 threads that miss on the same key and shows the loader running once, then shows a timed <code>tryLock</code> for the write lock failing while the thread holds the read lock, and finally runs a downgrade and confirms the lock is idle afterwards.</p>
          <h3>3. Async lock in TypeScript</h3>
          <p>JavaScript runs one task at a time, so a synchronous block can never be interrupted and a plain object has no data race. The danger is interleaving across <code>await</code> points. A writer that updates one field, awaits a database call and then updates a second field leaves a window in which a reader on the same event loop sees the half finished state. <code>AsyncReadWriteLock</code> closes that window. It keeps two queues of promise resolvers, and <code>readLock</code> and <code>writeLock</code> return a promise that resolves to a release function once the caller is admitted. The release function is safe to call twice, and <code>withRead</code> and <code>withWrite</code> release in a <code>finally</code> block.</p>
          <h3>4. Python with threading.Condition</h3>
          <p>The standard library has no read-write lock, so you build one on a <code>Condition</code>, which pairs a mutex with a wait queue. <code>reading()</code> and <code>writing()</code> are context managers that release on every path. In the default CPython build the global interpreter lock stops threads from running bytecode at the same instant, but the interpreter can still switch threads between two statements and during any sleep or I/O call, so the interleaving problems are the same.</p>
        </div>
        <div className="stack-md">
          <CodeTabs
            tabs={[
              {
                label: "SimpleReadWriteLock.java",
                language: "java",
                code: `// --- WRITER PREFERENCE READ-WRITE LOCK, BUILT FROM synchronized / wait / notifyAll ---
// Rule: many readers OR one writer. A new reader also waits while a writer is queued,
// so a steady stream of readers cannot starve writers. The lock is NOT reentrant.
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

class SimpleReadWriteLock {
    private int activeReaders = 0;
    private int waitingWriters = 0;
    private boolean writerActive = false;

    public synchronized void lockRead() throws InterruptedException {
        while (writerActive || waitingWriters > 0) wait();
        activeReaders++;
    }

    public synchronized void unlockRead() {
        if (activeReaders == 0) throw new IllegalStateException("read lock not held");
        activeReaders--;
        if (activeReaders == 0) notifyAll();
    }

    public synchronized void lockWrite() throws InterruptedException {
        waitingWriters++;
        try {
            while (writerActive || activeReaders > 0) wait();
        } catch (InterruptedException e) {
            waitingWriters--;
            notifyAll(); // readers blocked on waitingWriters must re-check
            throw e;
        }
        waitingWriters--;
        writerActive = true;
    }

    public synchronized void unlockWrite() {
        if (!writerActive) throw new IllegalStateException("write lock not held");
        writerActive = false;
        notifyAll();
    }

    public synchronized int waitingWriters() { return waitingWriters; }
}

public class Main {
    static final SimpleReadWriteLock lock = new SimpleReadWriteLock();
    static final AtomicInteger readersInside = new AtomicInteger();
    static final AtomicInteger writersInside = new AtomicInteger();
    static final AtomicInteger violations = new AtomicInteger();
    static int left = 0, right = 0; // guarded by lock, a writer moves both in two steps

    static void readOnce() throws InterruptedException {
        lock.lockRead();
        try {
            readersInside.incrementAndGet();
            if (writersInside.get() != 0 || left != right) violations.incrementAndGet();
            Thread.sleep(1);
            if (writersInside.get() != 0 || left != right) violations.incrementAndGet();
            readersInside.decrementAndGet();
        } finally {
            lock.unlockRead();
        }
    }

    static void writeOnce() throws InterruptedException {
        lock.lockWrite();
        try {
            if (writersInside.incrementAndGet() != 1 || readersInside.get() != 0) violations.incrementAndGet();
            left++;
            Thread.sleep(1); // a reader that slipped in here would see left != right
            right++;
            writersInside.decrementAndGet();
        } finally {
            lock.unlockWrite();
        }
    }

    interface Job { void run() throws Exception; }

    static Thread start(Job job) {
        Thread t = new Thread(() -> {
            try { job.run(); } catch (Exception e) { System.out.println("worker failed: " + e); }
        });
        t.start();
        return t;
    }

    public static void main(String[] args) throws Exception {
        // 1. Overlap: 4 readers wait for each other INSIDE the read section.
        //    The barrier only opens if all 4 hold the lock at once. A mutex would time out.
        CyclicBarrier together = new CyclicBarrier(4);
        AtomicInteger met = new AtomicInteger();
        List<Thread> threads = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            threads.add(start(() -> {
                lock.lockRead();
                try {
                    together.await(2, TimeUnit.SECONDS);
                    met.incrementAndGet();
                } finally {
                    lock.unlockRead();
                }
            }));
        }
        for (Thread t : threads) t.join();
        System.out.println("1. readers inside together: " + met.get() + " of 4");

        // 2. Exclusion: 6 readers and 3 writers hammer the same two fields.
        threads.clear();
        for (int i = 0; i < 6; i++) {
            threads.add(start(() -> { for (int n = 0; n < 100; n++) readOnce(); }));
        }
        for (int i = 0; i < 3; i++) {
            threads.add(start(() -> { for (int n = 0; n < 50; n++) writeOnce(); }));
        }
        for (Thread t : threads) t.join();
        System.out.println("2. violations: " + violations.get() + ", left=" + left + ", right=" + right);

        // 3. Policy: a reader that arrives while a writer is queued must wait behind it.
        List<String> order = Collections.synchronizedList(new ArrayList<>());
        lock.lockRead(); // main holds a read lock
        Thread writer = start(() -> { lock.lockWrite(); order.add("writer"); lock.unlockWrite(); });
        while (lock.waitingWriters() == 0) Thread.sleep(5);
        Thread late = start(() -> { lock.lockRead(); order.add("late reader"); lock.unlockRead(); });
        Thread.sleep(100); // the late reader had every chance to barge in
        order.add("main releases");
        lock.unlockRead();
        writer.join();
        late.join();
        System.out.println("3. order: " + order);
    }
}`
              },
              {
                label: "ReentrantReadWriteLock Cache.java",
                language: "java",
                code: `// --- ReentrantReadWriteLock GUARDING A READ-MOSTLY CACHE ---
// get() takes the shared read lock. put() and the load path take the exclusive write lock.
// getOrLoad shows the safe replacement for an upgrade: release read, take write, re-check.
// replaceAll shows the allowed downgrade: take read while still holding write, then release write.
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.locks.Lock;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.function.Function;

class ReadMostlyCache<K extends Comparable<K>, V> {
    private final Map<K, V> map = new HashMap<>();
    private final ReentrantReadWriteLock lock = new ReentrantReadWriteLock();
    private final Lock readLock = lock.readLock();
    private final Lock writeLock = lock.writeLock();

    public V get(K key) {
        readLock.lock();
        try {
            return map.get(key);
        } finally {
            readLock.unlock();
        }
    }

    public void put(K key, V value) {
        writeLock.lock();
        try {
            map.put(key, value);
        } finally {
            writeLock.unlock();
        }
    }

    public V getOrLoad(K key, Function<K, V> loader) {
        readLock.lock();
        try {
            V cached = map.get(key);
            if (cached != null) return cached;
        } finally {
            readLock.unlock(); // must release BEFORE asking for the write lock
        }
        writeLock.lock();
        try {
            V cached = map.get(key); // re-check, another thread may have loaded it meanwhile
            if (cached != null) return cached;
            V loaded = loader.apply(key);
            map.put(key, loaded);
            return loaded;
        } finally {
            writeLock.unlock();
        }
    }

    public List<K> replaceAll(Map<K, V> fresh) {
        writeLock.lock();
        try {
            map.clear();
            map.putAll(fresh);
            readLock.lock(); // downgrade step 1: allowed while holding the write lock
        } finally {
            writeLock.unlock(); // downgrade step 2: still holding the read lock
        }
        try {
            List<K> keys = new ArrayList<>(map.keySet()); // consistent view, no writer can sneak in
            Collections.sort(keys);
            return keys;
        } finally {
            readLock.unlock();
        }
    }

    public boolean tryUpgradeWhileReading() throws InterruptedException {
        readLock.lock();
        try {
            return writeLock.tryLock(200, TimeUnit.MILLISECONDS); // never succeeds while WE hold read
        } finally {
            readLock.unlock();
        }
    }

    public boolean isIdle() { return lock.getReadLockCount() == 0 && !lock.isWriteLocked(); }
}

public class Main {
    public static void main(String[] args) throws Exception {
        ReadMostlyCache<String, String> cache = new ReadMostlyCache<>();
        AtomicInteger loaderCalls = new AtomicInteger();

        // 1. Eight threads miss on the same key at the same moment. Re-checking under the
        //    write lock means the expensive loader still runs exactly once.
        CountDownLatch go = new CountDownLatch(1);
        List<Thread> threads = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            Thread t = new Thread(() -> {
                try {
                    go.await();
                    cache.getOrLoad("config", key -> {
                        loaderCalls.incrementAndGet();
                        try { Thread.sleep(50); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
                        return "loaded-" + key;
                    });
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            });
            threads.add(t);
            t.start();
        }
        go.countDown();
        for (Thread t : threads) t.join();
        System.out.println("1. loader calls for 8 concurrent misses: " + loaderCalls.get());
        System.out.println("   cached value: " + cache.get("config"));

        // 2. A thread holding the read lock cannot get the write lock (an upgrade would deadlock).
        System.out.println("2. upgrade from read to write succeeded? " + cache.tryUpgradeWhileReading());

        // 3. Downgrade is allowed and leaves nothing locked afterwards.
        Map<String, String> fresh = new HashMap<>();
        fresh.put("b", "2");
        fresh.put("a", "1");
        System.out.println("3. keys after downgrade: " + cache.replaceAll(fresh) + ", lock idle: " + cache.isIdle());
    }
}`
              },
              {
                label: "AsyncReadWriteLock.ts",
                language: "typescript",
                code: `// --- ASYNC READ-WRITE LOCK FROM PROMISE QUEUES (writer preference) ---
// JavaScript runs one task at a time, so there is no data race inside a synchronous block.
// The danger is INTERLEAVING: a writer that awaits between two updates lets a reader run in the middle.
// This lock makes every read or write section atomic with respect to the others across await points.
type Release = () => void;

class AsyncReadWriteLock {
  private activeReaders = 0;
  private writerActive = false;
  private readonly waitingReaders: Array<() => void> = [];
  private readonly waitingWriters: Array<() => void> = [];

  readLock(): Promise<Release> {
    return new Promise((resolve) => {
      const grant = (): void => {
        this.activeReaders++;
        resolve(this.once(() => { this.activeReaders--; this.dispatch(); }));
      };
      if (!this.writerActive && this.waitingWriters.length === 0) grant();
      else this.waitingReaders.push(grant);
    });
  }

  writeLock(): Promise<Release> {
    return new Promise((resolve) => {
      const grant = (): void => {
        this.writerActive = true;
        resolve(this.once(() => { this.writerActive = false; this.dispatch(); }));
      };
      if (!this.writerActive && this.activeReaders === 0) grant();
      else this.waitingWriters.push(grant);
    });
  }

  async withRead<T>(fn: () => Promise<T>): Promise<T> {
    const release = await this.readLock();
    try { return await fn(); } finally { release(); }
  }

  async withWrite<T>(fn: () => Promise<T>): Promise<T> {
    const release = await this.writeLock();
    try { return await fn(); } finally { release(); }
  }

  // A release function that is safe to call twice.
  private once(release: Release): Release {
    let done = false;
    return () => { if (!done) { done = true; release(); } };
  }

  // Hand the lock on: one writer if the lock is empty, else every queued reader if no writer waits.
  private dispatch(): void {
    if (this.writerActive) return;
    if (this.waitingWriters.length > 0) {
      if (this.activeReaders === 0) this.waitingWriters.shift()?.();
      return;
    }
    for (const grant of this.waitingReaders.splice(0)) grant();
  }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// Resolves true when the promise settles in time, false if the clock wins.
function settlesWithin(p: Promise<void>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    p.then(() => { clearTimeout(timer); resolve(true); });
  });
}

const lock = new AsyncReadWriteLock();
let readersInside = 0;
let writersInside = 0;
let violations = 0;
let left = 0;
let right = 0; // a writer moves both in two steps with an await in between

async function readOnce(): Promise<void> {
  await lock.withRead(async () => {
    readersInside++;
    if (writersInside !== 0 || left !== right) violations++;
    await sleep(1);
    if (writersInside !== 0 || left !== right) violations++;
    readersInside--;
  });
}

async function writeOnce(): Promise<void> {
  await lock.withWrite(async () => {
    writersInside++;
    if (writersInside !== 1 || readersInside !== 0) violations++;
    left++;
    await sleep(1); // a reader that slipped in here would see left !== right
    right++;
    writersInside--;
  });
}

async function loop(times: number, job: () => Promise<void>): Promise<void> {
  for (let n = 0; n < times; n++) await job();
}

async function main(): Promise<void> {
  // 1. Overlap: 4 readers wait for each other INSIDE the read section.
  let inside = 0;
  let open: () => void = () => {};
  const allInside = new Promise<void>((resolve) => { open = resolve; });
  const met = await Promise.all([0, 1, 2, 3].map(() => lock.withRead(async () => {
    inside++;
    if (inside === 4) open();
    return settlesWithin(allInside, 2000);
  })));
  console.log("1. readers inside together: " + met.filter(Boolean).length + " of 4");

  // 2. Exclusion: 6 readers and 3 writers hammer the same two fields.
  const workers: Promise<void>[] = [];
  for (let i = 0; i < 6; i++) workers.push(loop(100, readOnce));
  for (let i = 0; i < 3; i++) workers.push(loop(50, writeOnce));
  await Promise.all(workers);
  console.log("2. violations: " + violations + ", left=" + left + ", right=" + right);

  // 3. Policy: a reader that arrives while a writer is queued must wait behind it.
  const order: string[] = [];
  const releaseMain = await lock.readLock();
  const writer = lock.withWrite(async () => { order.push("writer"); });
  const late = lock.withRead(async () => { order.push("late reader"); });
  await sleep(50);
  order.push("main releases");
  releaseMain();
  await Promise.all([writer, late]);
  console.log("3. order: [" + order.join(", ") + "]");
}

main();`
              },
              {
                label: "ReadWriteLock.py",
                language: "python",
                code: `# --- WRITER PREFERENCE READ-WRITE LOCK BUILT ON threading.Condition ---
# The standard library has no read-write lock, so you build one. Many readers OR one writer.
# A new reader also waits while a writer is queued, so readers cannot starve writers.
# The lock is NOT reentrant.
import threading
import time
from contextlib import contextmanager


class ReadWriteLock:
    def __init__(self):
        self._cond = threading.Condition()  # one mutex plus a wait queue
        self._active_readers = 0
        self._waiting_writers = 0
        self._writer_active = False

    def acquire_read(self):
        with self._cond:
            while self._writer_active or self._waiting_writers > 0:
                self._cond.wait()
            self._active_readers += 1

    def release_read(self):
        with self._cond:
            if self._active_readers == 0:
                raise RuntimeError("read lock not held")
            self._active_readers -= 1
            if self._active_readers == 0:
                self._cond.notify_all()

    def acquire_write(self):
        with self._cond:
            self._waiting_writers += 1
            while self._writer_active or self._active_readers > 0:
                self._cond.wait()
            self._waiting_writers -= 1
            self._writer_active = True

    def release_write(self):
        with self._cond:
            if not self._writer_active:
                raise RuntimeError("write lock not held")
            self._writer_active = False
            self._cond.notify_all()

    def waiting_writers(self):
        with self._cond:
            return self._waiting_writers

    @contextmanager
    def reading(self):
        self.acquire_read()
        try:
            yield
        finally:
            self.release_read()

    @contextmanager
    def writing(self):
        self.acquire_write()
        try:
            yield
        finally:
            self.release_write()


class Probe:
    """Counts who is inside and records any breach of 'many readers or one writer'."""

    def __init__(self):
        self._m = threading.Lock()
        self.readers = 0
        self.writers = 0
        self.violations = 0
        self.left = 0   # guarded by the read-write lock, a writer moves both in two steps
        self.right = 0

    def change(self, readers=0, writers=0):
        with self._m:
            self.readers += readers
            self.writers += writers

    def check(self, ok):
        if not ok:
            with self._m:
                self.violations += 1


lock = ReadWriteLock()
probe = Probe()


def read_once():
    with lock.reading():
        probe.change(readers=1)
        probe.check(probe.writers == 0 and probe.left == probe.right)
        time.sleep(0.001)
        probe.check(probe.writers == 0 and probe.left == probe.right)
        probe.change(readers=-1)


def write_once():
    with lock.writing():
        probe.change(writers=1)
        probe.check(probe.writers == 1 and probe.readers == 0)
        probe.left += 1
        time.sleep(0.001)  # a reader that slipped in here would see left != right
        probe.right += 1
        probe.change(writers=-1)


def run_all(targets):
    threads = [threading.Thread(target=t) for t in targets]
    for t in threads:
        t.start()
    for t in threads:
        t.join()


if __name__ == "__main__":
    # 1. Overlap: 4 readers wait for each other INSIDE the read section.
    #    The barrier only opens if all 4 hold the lock at once. A mutex would time out.
    barrier = threading.Barrier(4, timeout=2)
    met = []

    def overlap_reader():
        with lock.reading():
            try:
                barrier.wait()
                met.append(1)
            except threading.BrokenBarrierError:
                pass

    run_all([overlap_reader for _ in range(4)])
    print(f"1. readers inside together: {len(met)} of 4")

    # 2. Exclusion: 6 readers and 3 writers hammer the same two fields.
    run_all([lambda: [read_once() for _ in range(100)] for _ in range(6)]
            + [lambda: [write_once() for _ in range(50)] for _ in range(3)])
    print(f"2. violations: {probe.violations}, left={probe.left}, right={probe.right}")

    # 3. Policy: a reader that arrives while a writer is queued must wait behind it.
    order = []
    lock.acquire_read()  # main holds a read lock

    def writer():
        with lock.writing():
            order.append("writer")

    def late_reader():
        with lock.reading():
            order.append("late reader")

    w = threading.Thread(target=writer)
    w.start()
    while lock.waiting_writers() == 0:
        time.sleep(0.005)
    r = threading.Thread(target=late_reader)
    r.start()
    time.sleep(0.1)  # the late reader had every chance to barge in
    order.append("main releases")
    lock.release_read()
    w.join()
    r.join()
    print("3. order: [" + ", ".join(order) + "]")`
              }
            ]}
          />
        </div>
        </>
      ),
    },
  ],
};
