import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Thread Pool Pattern";
export const summary = "A thread pool runs many short tasks on a small, fixed set of reusable workers fed by a bounded queue, so thread count and memory stay predictable under load. This page covers pool sizing, rejection policies, graceful and immediate shutdown, worker survival and futures, with hand-built pools in Java, TypeScript and Python.";

export const content: ProblemContent = {
  slug: "threadpool",
  title: "Thread Pool Pattern",
  order: 32,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>A thread pool keeps a small, fixed group of worker threads alive and feeds them tasks from a queue, so the cost of a thread is paid once instead of once per task. It also gives the system a single place to say how much work may run at the same time and what happens when more arrives.</p>
          <h3>Why a Thread Per Task Fails</h3>
          <p>Starting a new thread for every request looks simple and works in a demo. Under real load it fails in three separate ways.</p>
          <ContentTable
            headers={[ "Failure", "What happens", "What the pool changes" ]}
            rows={[
              {
                "Failure": "**Creation cost**",
                "What happens": "Creating and tearing down an OS thread costs tens of microseconds or more plus kernel scheduling work. For a task that runs for a millisecond, that overhead is a large share of the total",
                "What the pool changes": "Workers are created once and reused for thousands of tasks"
              },
              {
                "Failure": "**Unbounded threads**",
                "What happens": "A spike of 10,000 requests becomes 10,000 runnable threads. The scheduler spends its time context switching, so throughput falls exactly when load rises",
                "What the pool changes": "Concurrency is capped at the worker count and the excess waits in a queue"
              },
              {
                "Failure": "**Memory**",
                "What happens": "Each Java thread reserves a stack, typically 1 MB by default on 64-bit Linux. 10,000 threads reserve about 10 GB of address space and the JVM can fail with an out of memory error while creating a native thread",
                "What the pool changes": "Memory for stacks is fixed up front and the queue has an explicit size"
              }
            ]}
          />
          <h3>What a Pool Gives You</h3>
          <p>A pool turns a free-for-all into a controlled pipeline. Concurrency is bounded, threads are reused, overload becomes a visible event through the queue and the rejection policy, shutdown has a defined meaning, and callers get a future they can wait on for the result.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "How a Thread Pool Works",
      icon: "⚙",
      content: (
        <div className="stack-md">
          <p>The design has three parts: a bounded set of workers, a task queue between callers and workers, and a small API made of <code>submit</code> and <code>shutdown</code>. Callers never touch a worker. They hand a task to the pool and the pool decides when and where it runs.</p>
          <h3>The Moving Parts</h3>
          <AsciiDiagram diagram={`
 callers                      bounded task queue                 fixed workers
 -------                      ------------------                 -------------
 submit(t1) --+                                                  +-- worker-0: take, run, repeat
 submit(t2) --+-->  [ t3 | t4 ]  full? apply rejection policy -->+-- worker-1: take, run, repeat
 submit(t3) --+     (capacity 2)    take() blocks when empty
                                                                 shutdown(): stop intake, drain or drop queue
`} />
          <p>Each worker runs one loop. It takes a task from the queue, blocking if the queue is empty, runs the task inside a try and catch, and then goes back for the next one. <code>submit</code> wraps the task in a future so the result or the exception can travel back to the caller.</p>
          <h3>A Worked Trace</h3>
          <p>Take a pool with 2 workers and a queue of capacity 2 that uses the abort policy. Six tasks arrive while every task runs for a long time. The Java program in the first tab and the standard library program in the last tab both reproduce this trace.</p>
          <ContentTable
            headers={[ "Step", "Event", "Running", "Queue", "Outcome" ]}
            rows={[
              { "Step": "1", "Event": "submit t1", "Running": "t1", "Queue": "empty", "Outcome": "A free worker starts it at once" },
              { "Step": "2", "Event": "submit t2", "Running": "t1, t2", "Queue": "empty", "Outcome": "The second worker starts it" },
              { "Step": "3", "Event": "submit t3", "Running": "t1, t2", "Queue": "t3", "Outcome": "Both workers busy, so t3 waits" },
              { "Step": "4", "Event": "submit t4", "Running": "t1, t2", "Queue": "t3, t4", "Outcome": "Queue is now full" },
              { "Step": "5", "Event": "submit t5 and t6", "Running": "t1, t2", "Queue": "t3, t4", "Outcome": "Rejected: 4 accepted, 2 rejected" },
              { "Step": "6", "Event": "t1 finishes", "Running": "t2, t3", "Queue": "t4", "Outcome": "The freed worker takes t3 from the head" },
              { "Step": "7", "Event": "submit t7", "Running": "t2, t3", "Queue": "t4, t7", "Outcome": "Room exists again, so it is accepted" }
            ]}
          />
          <p>Notice that the pool never ran more than two tasks at once and never held more than two waiting. The pool size and the queue capacity together are the hard limit on how much work the process can have in flight, which is the property a thread per task design lacks.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Choosing the Pool Size",
      icon: "📏",
      content: (
        <div className="stack-md">
          <p>The right worker count depends on what a task spends its time doing. A task that computes the whole time can keep one core fully busy, while a task that mostly waits leaves its core free for others.</p>
          <h3>CPU Bound Work</h3>
          <p>When tasks only compute, extra threads cannot add throughput because every core is already saturated. A pool of about as many workers as cores is right, and some teams add one spare to cover a brief stall. More threads than that only adds context switching.</p>
          <h3>I/O Bound Work</h3>
          <p>When tasks wait on a database, a network call or a disk, a thread sits idle for most of its life, so you need more threads than cores. A standard starting formula is <code>threads = cores x (1 + wait / compute)</code>.</p>
          <h3>A Worked Number</h3>
          <p>Take a machine with 8 cores and a task that computes for 20 ms and then waits 80 ms on a database. The formula gives 8 x (1 + 80 / 20) = 40 threads. Check it from the other side. Each task holds a thread for 100 ms, so 40 threads finish 40 / 0.1 s = 400 tasks per second. Those 400 tasks need 400 x 20 ms = 8 core seconds of compute every second, which is exactly the 8 cores available. Fewer threads would leave cores idle and more would only queue work inside the CPU.</p>
          <ContentTable
            headers={[ "Workload", "Compute", "Wait", "Pool size on 8 cores", "Throughput ceiling" ]}
            rows={[
              { "Workload": "Pure CPU", "Compute": "20 ms", "Wait": "0 ms", "Pool size on 8 cores": "8 x (1 + 0) = 8", "Throughput ceiling": "8 / 0.02 s = 400 tasks per second" },
              { "Workload": "Database call", "Compute": "20 ms", "Wait": "80 ms", "Pool size on 8 cores": "8 x (1 + 4) = 40", "Throughput ceiling": "40 / 0.1 s = 400 tasks per second" },
              { "Workload": "Slow remote API", "Compute": "5 ms", "Wait": "95 ms", "Pool size on 8 cores": "8 x (1 + 19) = 160", "Throughput ceiling": "160 / 0.1 s = 1,600 tasks per second" }
            ]}
          />
          <h3>Limits the Formula Ignores</h3>
          <p>The formula assumes the thing you wait on can serve every thread. If the database allows only 20 connections, a pool of 40 workers just moves the queue into the connection pool, so cap the worker count at the smallest downstream limit. Measure the real wait to compute ratio under load, because it changes as dependencies slow down. Keep slow and fast workloads in separate pools so one stalled dependency cannot take every worker, which is the bulkhead idea in <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Circuit Breaker, Retries and Bulkheads</Link>.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Queues and Rejection Policies",
      icon: "📥",
      content: (
        <div className="stack-md">
          <p>The queue absorbs bursts and the rejection policy decides what happens when the queue is full. Together they are the pool's overload story, so they deserve as much thought as the worker count.</p>
          <h3>Choosing the Queue</h3>
          <ContentTable
            headers={[ "Queue", "Behaviour", "Use it when" ]}
            rows={[
              { "Queue": "Unbounded `LinkedBlockingQueue`", "Behaviour": "Never rejects. A backlog grows in memory and latency rises with no error", "Use it when": "Almost never in production" },
              { "Queue": "Bounded `ArrayBlockingQueue`", "Behaviour": "Rejects when full, so overload is visible to the caller", "Use it when": "The default choice, sized from throughput and acceptable wait" },
              { "Queue": "`SynchronousQueue`", "Behaviour": "Holds nothing and hands each task straight to a free worker, otherwise the pool starts another thread", "Use it when": "You want no buffering and have capped the maximum thread count" },
              { "Queue": "`PriorityBlockingQueue`", "Behaviour": "Orders tasks by priority but is unbounded and can starve low priority work", "Use it when": "Priority matters and you add your own admission limit" }
            ]}
          />
          <p>To size a bounded queue, decide how long a task may wait and multiply by throughput. At 400 tasks per second and a quarter second of tolerable wait, a queue of about 100 slots is enough, and anything beyond that only adds latency users would not accept anyway.</p>
          <h3>Why an Unbounded Queue Hides Overload</h3>
          <p>Suppose 500 tasks per second arrive and the pool completes 400. The backlog grows by 100 tasks every second. After a minute 6,000 tasks are waiting and each new one waits 6,000 / 400 = 15 seconds, yet no call has failed, so dashboards that count errors stay green. The process finally dies from memory or from timeouts far downstream. A bounded queue turns the same situation into rejections within the first second, which is the signal an autoscaler or a caller can act on.</p>
          <p>There is a second cost in Java. <code>ThreadPoolExecutor</code> starts threads above the core size only when the queue is full. With an unbounded queue it never is, so a pool configured with core 4, maximum 8 and an unbounded queue never runs more than 4 workers. The last tab prints exactly this, with a pool size of 4 and 16 queued tasks, and it is the configuration used in the <Link prefetch={false} href="/machine-coding/problems/32-job-scheduler" className="content-internal-link">Job Scheduler</Link> blueprint.</p>
          <h3>Rejection Policies</h3>
          <ContentTable
            headers={[ "Policy", "What happens to the overflow task", "Risk", "Fits" ]}
            rows={[
              { "Policy": "**Abort**", "What happens to the overflow task": "The submit call throws `RejectedExecutionException`", "Risk": "Callers must handle the exception or it surfaces as a crash", "Fits": "Request handlers that can answer 429 or 503" },
              { "Policy": "**Caller runs**", "What happens to the overflow task": "The submitting thread runs the task itself", "Risk": "A long task blocks the producer and ordering is lost", "Fits": "Internal pipelines where slowing the producer is the goal" },
              { "Policy": "**Discard**", "What happens to the overflow task": "The new task is dropped silently", "Risk": "Lost work, and a pending future if nobody cancels it", "Fits": "Best effort work such as metrics or debug logs" },
              { "Policy": "**Discard oldest**", "What happens to the overflow task": "The task at the head of the queue is dropped and the new one is queued", "Risk": "Drops the task that waited longest, which may be the most important", "Fits": "Latest value wins data such as sensor readings or price ticks" }
            ]}
          />
          <p>Caller runs is the only policy that creates backpressure without losing anything, because a busy producer cannot submit more work. In a single threaded runtime such as Node it does not work that way, which is why the TypeScript tab leaves it out. The <Link prefetch={false} href="/machine-coding/problems/15-logger-library" className="content-internal-link">Logger Library</Link> uses the discard idea with a bounded queue of 1000 records and prints a warning when a record is dropped. For the wider picture of shedding load on purpose, read <Link prefetch={false} href="/system-design/core-concepts/37-backpressure-and-load-shedding" className="content-internal-link">Backpressure and Load Shedding</Link>.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Shutdown: Graceful Versus Immediate",
      icon: "⏹",
      content: (
        <div className="stack-md">
          <p>A pool owns threads, so it has to be told when to stop. There are two honest answers to that question and they trade completeness against speed.</p>
          <ContentTable
            headers={[ "Question", "Graceful: `shutdown()`", "Immediate: `shutdownNow()`" ]}
            rows={[
              { "Question": "Accepts new tasks", "Graceful: `shutdown()`": "No, later submits are rejected", "Immediate: `shutdownNow()`": "No, later submits are rejected" },
              { "Question": "Tasks waiting in the queue", "Graceful: `shutdown()`": "All of them still run", "Immediate: `shutdownNow()`": "Removed and handed back to the caller, never started" },
              { "Question": "Tasks already running", "Graceful: `shutdown()`": "Run to completion", "Immediate: `shutdownNow()`": "Java interrupts them, Python and JavaScript cannot interrupt them so they finish" },
              { "Question": "Use it when", "Graceful: `shutdown()`": "The process is stopping normally and no work may be lost", "Immediate: `shutdownNow()`": "A deadline has passed or the process is being killed" }
            ]}
          />
          <h3>The Standard Recipe</h3>
          <p>Call the graceful shutdown first, wait for termination with a timeout, and only if the wait times out switch to the immediate one and wait a little longer. The hand-built programs print both outcomes side by side. With 1 busy worker and 3 queued tasks, graceful shutdown runs all 3 and hands back none, while immediate shutdown runs 0 and hands back 3. Both reject a submit that arrives after the call.</p>
          <p>Two details cause most bugs. Workers are usually non-daemon threads, so forgetting to shut a pool down keeps the process alive after <code>main</code> returns. And interruption is cooperative, so <code>shutdownNow()</code> only stops a task that is blocked in a call that reacts to it, such as <code>sleep</code> or <code>await</code>. A tight compute loop ignores it unless the loop checks the interrupt flag.</p>
          <p>The Java and Python pools also close a small race. The check that the pool is still accepting and the insert into the queue happen under one lock, so a task cannot slip in just after the last worker has decided to exit. The TypeScript pool does not need the lock because only one piece of code runs at a time.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Exceptions in Workers and Futures for Results",
      icon: "🧯",
      content: (
        <div className="stack-md">
          <p>Two questions arrive together in every review of a pool. What happens to the worker when a task throws, and how does the caller get the answer back.</p>
          <h3>A Worker Must Survive a Failing Task</h3>
          <p>If an exception escapes the worker loop, that thread ends and the pool silently loses capacity. Each hand-built pool therefore isolates the task. The Java loop wraps <code>task.run()</code> in a catch for <code>Throwable</code> and counts the failure. The Python loop catches <code>BaseException</code> inside <code>_run</code> and stores it on the future. The TypeScript wrapper catches inside <code>run</code> and rejects only that task's promise, after which the slot is freed and the next queued task starts. Each driver proves it by failing a task and then showing that the same workers still serve the next one.</p>
          <p>The standard library behaves differently depending on how the task was submitted. A task sent through <code>execute</code> that throws kills its worker thread and the pool starts a replacement, which the last tab shows when <code>job-0</code> is replaced by <code>job-1</code>. A task sent through <code>submit</code> never kills the worker because the exception is stored in the future. The cost is that nobody sees the failure unless somebody calls <code>get</code>.</p>
          <h3>Futures Carry the Result Back</h3>
          <p>A future is a handle to a value that does not exist yet. In Java <code>get()</code> blocks until the task finishes and throws <code>ExecutionException</code> with the original error as its cause. In Python <code>result()</code> re-raises the original exception and in TypeScript the promise rejects. Waiting without a limit is risky, so use <code>get(timeout)</code> or <code>result(timeout)</code>. A task that the pool drops must still complete its future, which is why the discard policies in the Java and Python pools cancel it and why the TypeScript pool rejects its promise. Otherwise a caller waiting on that future waits forever.</p>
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
            headers={[ "Trap", "Why", "Fix" ]}
            rows={[
              {
                "Trap": "`Executors.newFixedThreadPool` for a service that can be overloaded",
                "Why": "Its queue is unbounded, so overload becomes a growing backlog and a late out of memory error, with no rejection to warn anyone",
                "Fix": "Build a `ThreadPoolExecutor` with a bounded `ArrayBlockingQueue` and an explicit rejection policy"
              },
              {
                "Trap": "`Executors.newCachedThreadPool` under a traffic spike",
                "Why": "Its maximum thread count is effectively unlimited, so a spike creates thousands of threads, which is thread per task again",
                "Fix": "Cap the maximum pool size and use a bounded queue"
              },
              {
                "Trap": "Core 4, maximum 8, unbounded queue",
                "Why": "Threads above core start only when the queue is full. With an unbounded queue the maximum is never reached",
                "Fix": "Bound the queue so the maximum can matter, or set core equal to maximum on purpose"
              },
              {
                "Trap": "One pool size for CPU work and I/O work",
                "Why": "CPU tasks want about the core count and waiting tasks want several times that. One number wastes one of them",
                "Fix": "Size each workload with `cores x (1 + wait / compute)` and give slow dependencies their own pool"
              },
              {
                "Trap": "A task throws and the worker thread dies",
                "Why": "Capacity shrinks one failure at a time until nothing is left to run tasks",
                "Fix": "Catch around `task.run()` in a hand-built pool and install an uncaught exception handler on the threads of a library pool"
              },
              {
                "Trap": "Exception swallowed inside a future",
                "Why": "`submit` stores the failure in the future, so if nobody calls `get` the error is never seen",
                "Fix": "Always read the future, or log inside a wrapper around the task"
              },
              {
                "Trap": "A task blocks on another task from the same bounded pool",
                "Why": "Every worker can end up waiting for work that is stuck in the queue behind them, which is a thread starvation deadlock",
                "Fix": "Run dependent work on a separate pool or compose futures without blocking"
              },
              {
                "Trap": "Dropping a task but leaving its future pending",
                "Why": "A caller blocked on `get` waits forever for a task that will never run",
                "Fix": "Cancel or fail the future of every task a policy or shutdown drops"
              },
              {
                "Trap": "Forgetting to shut the pool down",
                "Why": "Non-daemon workers keep the process alive, and a forced kill loses queued work",
                "Fix": "Graceful shutdown, a timed wait, then immediate shutdown"
              },
              {
                "Trap": "`queue.Queue()` with no `maxsize` in Python",
                "Why": "A maximum size of 0 means unbounded, so overload hides in memory again",
                "Fix": "Always pass a positive `maxsize` and handle `queue.Full`"
              },
              {
                "Trap": "Expecting a JavaScript pool to give parallelism",
                "Why": "One thread runs all your code, so a worker limit only caps in-flight promises. A CPU heavy task still blocks the event loop",
                "Fix": "Use worker threads or processes for CPU work and keep the limiter for I/O"
              },
              {
                "Trap": "Thread local state left behind",
                "Why": "Workers are reused, so the next task can see a user or request id set by the previous one",
                "Fix": "Clear thread locals in a `finally` block at the end of every task"
              }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "When to Use It and When Not To",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <p>Reach for a thread pool when many short, independent tasks arrive and you must cap how many run at once. Typical cases are handling requests, sending notifications, processing uploads and running scheduled jobs. A pool is a poor fit when the shape of the work is different, and the table below says what to use instead.</p>
          <ContentTable
            headers={[ "Situation", "Better fit", "Why" ]}
            rows={[
              { "Situation": "A few long-lived activities such as a background poller", "Better fit": "A dedicated thread", "Why": "It never needs reuse and would hold a pool worker for its whole life" },
              { "Situation": "Many concurrent network calls in Node or Python `asyncio`", "Better fit": "The event loop with a concurrency limiter", "Why": "Waiting costs no thread, which is what the TypeScript tab models" },
              { "Situation": "CPU parallelism in Python", "Better fit": "Processes", "Why": "The global interpreter lock stops threads running Python code in parallel" },
              { "Situation": "Java 21 or later with huge numbers of blocking tasks", "Better fit": "Virtual threads plus a `Semaphore` for the scarce resource", "Why": "Threads are cheap, so you limit the downstream resource instead of the thread count" },
              { "Situation": "Objects that are borrowed and returned, such as connections", "Better fit": "An object pool", "Why": "The thing being reused is a resource, not a worker" }
            ]}
          />
          <p>The last row is the link to a sibling idea. A thread pool is close to the <Link prefetch={false} href="/machine-coding/design-patterns/objectpool" className="content-internal-link">Object Pool Pattern</Link> with one twist. Instead of lending a worker to a caller, the pool keeps the worker and pushes tasks to it through a queue.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where It Shows Up in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>These problems really build or configure a worker pool. Each line says what to look for in the Java blueprint so you can compare it with the ideas above.</p>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/32-job-scheduler" className="content-internal-link">Job Scheduler</Link> hands every due job to a <code>ThreadPoolExecutor</code> through <code>workerPool.submit</code>. Its <code>executeJob</code> catches a failing job, notifies observers and requeues it for a retry, so a bad job never takes a worker down. Its pool uses core 4, maximum 8 and an unbounded queue, so it never runs more than 4 workers.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/27-online-judge" className="content-internal-link">Online Judge (LeetCode-lite)</Link> runs each submission through <code>Executors.newFixedThreadPool(4)</code> so a slow code runner never blocks the caller of <code>submit</code>. Its Python blueprint starts one thread per submission, which is the thread per task shape this page warns about.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link> starts 2 workers from a fixed pool and each runs a <code>processQueue</code> loop that polls a <code>PriorityBlockingQueue</code> with a timeout, so a stop flag is noticed quickly.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/67-thumbnail-service" className="content-internal-link">Thumbnail Service</Link> starts <code>threadCount</code> workers from a fixed pool that all loop on one blocking queue of job ids. Its <code>shutdown</code> uses the immediate form on the worker pool and on the retry scheduler.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/15-logger-library" className="content-internal-link">Logger Library</Link> is the single worker case. One thread from <code>newSingleThreadExecutor</code> drains a bounded queue of 1000 records, a full queue drops the record with a warning, and shutdown lets the worker drain what is left.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/47-workflow-engine" className="content-internal-link">Workflow Engine</Link> runs independent steps in parallel on a fixed pool of 4 in Java and on <code>ThreadPoolExecutor(max_workers=4)</code> in Python.</li>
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
          <h3>Four Runnable Programs</h3>
          <p>The first three tabs are hand-built pools that share one design: a fixed set of workers, a bounded queue, a rejection policy, a graceful and an immediate shutdown, and a worker loop that survives a failing task. Each ends in a driver that prints proof of the behaviour. The fourth tab shows the same ideas with the standard library <code>ThreadPoolExecutor</code>.</p>
          <CodeTabs
            tabs={[
              {
                label: "SimpleThreadPool.java",
                language: "java",
                code: `import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

enum RejectPolicy { ABORT, CALLER_RUNS, DISCARD, DISCARD_OLDEST }

// A minimal fixed-size pool: N workers, one bounded queue, one rejection policy.
class SimpleThreadPool {
    private final BlockingQueue<Runnable> queue;
    private final List<Thread> workers = new ArrayList<>();
    private final RejectPolicy policy;
    private final Object gate = new Object();   // makes "accepting?" and "offer" one atomic step
    private final AtomicInteger failedTasks = new AtomicInteger();
    private volatile boolean accepting = true;
    private volatile boolean stopNow = false;

    SimpleThreadPool(int workerCount, int queueCapacity, RejectPolicy policy) {
        this.queue = new ArrayBlockingQueue<>(queueCapacity);
        this.policy = policy;
        for (int i = 0; i < workerCount; i++) {
            Thread worker = new Thread(this::workerLoop, "worker-" + i);
            workers.add(worker);
            worker.start();
        }
    }

    <T> Future<T> submit(Callable<T> task) {
        FutureTask<T> future = new FutureTask<>(task);   // captures the result or the exception
        execute(future);
        return future;
    }

    void execute(Runnable task) {
        boolean runHere = false;
        synchronized (gate) {
            if (!accepting) throw new RejectedExecutionException("pool is shut down");
            if (!queue.offer(task)) {                    // queue full: apply the policy
                switch (policy) {
                    case ABORT -> throw new RejectedExecutionException("queue is full");
                    case CALLER_RUNS -> runHere = true;
                    case DISCARD -> cancel(task);
                    case DISCARD_OLDEST -> {
                        cancel(queue.poll());
                        queue.offer(task);
                    }
                }
            }
        }
        if (runHere) task.run();                         // run on the caller thread, outside the lock
    }

    // A dropped task must finish its future, otherwise a caller blocked on get() waits forever.
    private static void cancel(Runnable dropped) {
        if (dropped instanceof Future<?> future) future.cancel(false);
    }

    private void workerLoop() {
        while (!stopNow) {
            Runnable task;
            try {
                task = queue.poll(50, TimeUnit.MILLISECONDS);
            } catch (InterruptedException e) {
                continue;                                // loop condition re-checks stopNow
            }
            if (task == null) {
                if (!accepting && queue.isEmpty()) return;   // drained after a graceful shutdown
                continue;
            }
            try {
                task.run();
            } catch (Throwable t) {
                failedTasks.incrementAndGet();           // the worker survives and takes the next task
            }
        }
    }

    void shutdown() {                                    // graceful: finish everything already queued
        synchronized (gate) { accepting = false; }
    }

    List<Runnable> shutdownNow() {                       // immediate: hand back tasks that never started
        List<Runnable> neverStarted = new ArrayList<>();
        synchronized (gate) {
            accepting = false;
            stopNow = true;
            queue.drainTo(neverStarted);
        }
        for (Thread worker : workers) worker.interrupt();
        return neverStarted;
    }

    boolean awaitTermination(long millis) throws InterruptedException {
        long deadline = System.currentTimeMillis() + millis;
        for (Thread worker : workers) worker.join(Math.max(1, deadline - System.currentTimeMillis()));
        return aliveWorkers() == 0;
    }

    int aliveWorkers() { return (int) workers.stream().filter(Thread::isAlive).count(); }
    int failedTasks() { return failedTasks.get(); }
}

public class Main {
    public static void main(String[] args) throws Exception {
        sizeAndFailureDemo();
        for (RejectPolicy policy : RejectPolicy.values()) System.out.println(policyDemo(policy));
        shutdownDemo(false);
        shutdownDemo(true);
    }

    // 100 tasks on 4 workers, then a task that throws, then proof the workers are all still alive.
    static void sizeAndFailureDemo() throws Exception {
        SimpleThreadPool pool = new SimpleThreadPool(4, 100, RejectPolicy.ABORT);
        Set<String> threadsUsed = ConcurrentHashMap.newKeySet();
        List<Future<Integer>> futures = new ArrayList<>();
        for (int i = 1; i <= 100; i++) {
            int n = i;
            futures.add(pool.submit(() -> {
                threadsUsed.add(Thread.currentThread().getName());
                return n * n;
            }));
        }
        long sum = 0;
        for (Future<Integer> f : futures) sum += f.get();
        System.out.println("1) 100 tasks, sum of squares = " + sum + ", threads used <= 4: " + (threadsUsed.size() <= 4));

        Future<Integer> bad = pool.submit(() -> { throw new IllegalStateException("boom"); });
        try {
            bad.get();
        } catch (ExecutionException e) {
            System.out.println("2) failure surfaced through the future: " + e.getCause());
        }
        pool.execute(() -> { throw new RuntimeException("raw runnable fails"); });
        while (pool.failedTasks() < 1) Thread.sleep(5);
        System.out.println("   workers alive after both failures: " + pool.aliveWorkers()
                + ", next task returns: " + pool.submit(() -> "still serving").get());
        pool.shutdown();
        pool.awaitTermination(2000);
    }

    // One busy worker, a queue of 2, then a third overflow task. What happens depends on the policy.
    static String policyDemo(RejectPolicy policy) throws Exception {
        SimpleThreadPool pool = new SimpleThreadPool(1, 2, policy);
        CountDownLatch started = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        List<String> ran = new CopyOnWriteArrayList<>();
        pool.execute(() -> {
            started.countDown();
            try { release.await(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        });
        started.await();
        Map<String, Future<String>> futures = new LinkedHashMap<>();
        String outcome = "all accepted";
        for (String name : new String[] {"t1", "t2", "t3"}) {
            try {
                futures.put(name, pool.submit(() -> {
                    ran.add(name + "@" + Thread.currentThread().getName());
                    return name;
                }));
            } catch (RejectedExecutionException e) {
                outcome = name + " rejected";
            }
        }
        release.countDown();
        pool.shutdown();
        pool.awaitTermination(2000);
        List<String> cancelled = new ArrayList<>();
        futures.forEach((name, f) -> { if (f.isCancelled()) cancelled.add(name); });
        return "3) " + policy + ": " + outcome + ", ran " + ran + ", cancelled " + cancelled;
    }

    static void shutdownDemo(boolean immediate) throws Exception {
        SimpleThreadPool pool = new SimpleThreadPool(1, 10, RejectPolicy.ABORT);
        CountDownLatch started = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        AtomicInteger done = new AtomicInteger();
        pool.execute(() -> {
            started.countDown();
            try { release.await(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        });
        started.await();
        for (int i = 0; i < 3; i++) pool.execute(done::incrementAndGet);
        int dropped = 0;
        if (immediate) dropped = pool.shutdownNow().size(); else pool.shutdown();
        boolean lateRejected = false;
        try {
            pool.execute(done::incrementAndGet);
        } catch (RejectedExecutionException e) {
            lateRejected = true;
        }
        release.countDown();
        pool.awaitTermination(2000);
        System.out.println("4) " + (immediate ? "shutdownNow" : "shutdown   ") + ": queued tasks that ran = "
                + done.get() + ", handed back = " + dropped + ", late submit rejected = " + lateRejected);
    }
}`
              },
              {
                label: "asyncPool.ts",
                language: "typescript",
                code: `// JavaScript runs your code on ONE thread, so this is not a pool of threads.
// It limits how many task promises are in flight at once (the "workers") and queues the rest,
// which is what a pool buys you when the work is I/O such as HTTP calls or database queries.
// CALLER_RUNS is left out on purpose: running a task inline would break the worker limit
// and would not slow an async caller down the way it blocks a Java caller thread.
type RejectPolicy = "abort" | "discard" | "discardOldest";

class RejectedError extends Error {
  constructor(message: string) { super(message); this.name = "RejectedError"; }
}

class CancelledError extends Error {
  constructor(message: string) { super(message); this.name = "CancelledError"; }
}

interface Job {
  run(): Promise<void>;            // never rejects: the outcome goes to the caller's own promise
  cancel(reason: Error): void;
}

class AsyncPool {
  private readonly queue: Job[] = [];
  private active = 0;
  private accepting = true;
  private idleWaiters: Array<() => void> = [];
  peakInFlight = 0;

  constructor(
    private readonly workers: number,
    private readonly capacity: number,
    private readonly policy: RejectPolicy,
  ) {}

  submit<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (!this.accepting) {
        reject(new RejectedError("pool is shut down"));
        return;
      }
      const job: Job = {
        run: async () => {
          try {
            resolve(await task());
          } catch (err) {
            reject(err);           // a failing task fails only its own promise, the slot is freed below
          }
        },
        cancel: (reason) => reject(reason),
      };
      if (this.active < this.workers) this.start(job);
      else if (this.queue.length < this.capacity) this.queue.push(job);
      else this.overflow(job, reject);
    });
  }

  private overflow(job: Job, reject: (reason: Error) => void): void {
    if (this.policy === "abort") {
      reject(new RejectedError("queue is full"));
    } else if (this.policy === "discard") {
      reject(new CancelledError("discarded because the queue is full"));
    } else {
      const oldest = this.queue.shift();
      if (oldest) {
        oldest.cancel(new CancelledError("discarded as the oldest queued task"));
        this.queue.push(job);
      } else {
        reject(new CancelledError("no queued task to replace"));
      }
    }
  }

  private start(job: Job): void {
    this.active++;
    this.peakInFlight = Math.max(this.peakInFlight, this.active);
    void job.run().then(() => {
      this.active--;
      const next = this.queue.shift();
      if (next) this.start(next);
      else if (this.active === 0) this.idleWaiters.splice(0).forEach((wake) => wake());
    });
  }

  shutdown(): Promise<void> {      // graceful: running and queued tasks all finish
    this.accepting = false;
    if (this.active === 0) return Promise.resolve();
    return new Promise<void>((resolve) => this.idleWaiters.push(resolve));
  }

  shutdownNow(): number {          // immediate: drop queued tasks, a running promise cannot be interrupted
    this.accepting = false;
    const dropped = this.queue.splice(0);
    dropped.forEach((job) => job.cancel(new CancelledError("pool shut down immediately")));
    return dropped.length;
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function gate(): { wait: Promise<void>; open: () => void } {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => { open = resolve; });
  return { wait, open };
}

async function sizeAndFailureDemo(): Promise<void> {
  const pool = new AsyncPool(3, 100, "abort");
  const squares = await Promise.all(
    Array.from({ length: 20 }, (_, i) => pool.submit(async () => { await sleep(5); return i * i; })),
  );
  const sum = squares.reduce((a, b) => a + b, 0);
  console.log("1) 20 tasks, sum of squares = " + sum + ", peak in flight = " + pool.peakInFlight + " (limit 3)");

  // One worker slot only: if a failing task leaked its slot, the third task could never run.
  const solo = new AsyncPool(1, 10, "abort");
  const outcomes = await Promise.allSettled([
    solo.submit(async () => { throw new Error("boom"); }),
    solo.submit(() => { throw new Error("thrown before any promise exists"); }),
    solo.submit(async () => "still serving"),
  ]);
  console.log("2) one worker, outcomes: " + outcomes.map((o) => o.status).join(", "));
}

// One busy worker, a queue of 2, then a third overflow task. What happens depends on the policy.
async function policyDemo(policy: RejectPolicy): Promise<string> {
  const pool = new AsyncPool(1, 2, policy);
  const hold = gate();
  const ran: string[] = [];
  const blocker = pool.submit(() => hold.wait);
  const tasks = ["t1", "t2", "t3"].map((name) => pool.submit(async () => { ran.push(name); return name; }));
  const settled = Promise.allSettled([blocker, ...tasks]);
  hold.open();
  const results = await settled;
  const verdicts = results.slice(1).map((r, i) =>
    "t" + (i + 1) + "=" + (r.status === "fulfilled" ? "ok" : (r.reason as Error).name));
  return "3) " + policy + ": ran [" + ran.join(", ") + "], " + verdicts.join(" ");
}

async function shutdownDemo(immediate: boolean): Promise<void> {
  const pool = new AsyncPool(1, 10, "abort");
  const hold = gate();
  let queuedRan = 0;
  let runningFinished = false;
  const running = pool.submit(async () => { await hold.wait; runningFinished = true; });
  const queued = [1, 2, 3].map(() => pool.submit(async () => { queuedRan++; }));
  const settled = Promise.allSettled(queued);
  const dropped = immediate ? pool.shutdownNow() : 0;
  const closing = pool.shutdown();
  const late = await pool.submit(async () => "late").then(() => "accepted", (e: Error) => e.name);
  hold.open();
  await closing;
  await running;
  const cancelled = (await settled).filter((o) => o.status === "rejected").length;
  console.log("4) " + (immediate ? "shutdownNow" : "shutdown   ") + ": queued tasks that ran = " + queuedRan +
    ", dropped = " + dropped + ", cancelled promises = " + cancelled +
    ", in-flight task finished = " + runningFinished + ", late submit = " + late);
}

async function main(): Promise<void> {
  await sizeAndFailureDemo();
  for (const policy of ["abort", "discard", "discardOldest"] as const) console.log(await policyDemo(policy));
  await shutdownDemo(false);
  await shutdownDemo(true);
}

void main();`
              },
              {
                label: "simple_pool.py",
                language: "python",
                code: `import queue
import threading
import time
from concurrent.futures import Future
from enum import Enum


class RejectPolicy(Enum):
    ABORT = "abort"
    CALLER_RUNS = "caller_runs"
    DISCARD = "discard"
    DISCARD_OLDEST = "discard_oldest"


class RejectedError(Exception):
    pass


class SimplePool:
    """A minimal fixed-size pool: N workers, one bounded queue, one rejection policy.

    Future is used only as the result holder. Scheduling, queueing and shutdown are written here.
    """

    def __init__(self, worker_count, queue_capacity, policy=RejectPolicy.ABORT):
        if queue_capacity < 1:
            raise ValueError("queue.Queue treats maxsize=0 as unbounded, so insist on at least 1")
        self._queue = queue.Queue(maxsize=queue_capacity)
        self._policy = policy
        self._gate = threading.Lock()  # makes "accepting?" and "put" one atomic step
        self._accepting = True
        self._stop_now = False
        self._workers = [
            threading.Thread(target=self._worker_loop, name="worker-%d" % i)
            for i in range(worker_count)
        ]
        for worker in self._workers:
            worker.start()

    def submit(self, fn, *args):
        future = Future()
        item = (future, fn, args)
        run_here = False
        with self._gate:
            if not self._accepting:
                raise RejectedError("pool is shut down")
            try:
                self._queue.put_nowait(item)
            except queue.Full:  # queue full: apply the policy
                if self._policy is RejectPolicy.ABORT:
                    raise RejectedError("queue is full")
                if self._policy is RejectPolicy.CALLER_RUNS:
                    run_here = True
                elif self._policy is RejectPolicy.DISCARD:
                    future.cancel()  # a dropped task must finish its future, or result() blocks forever
                else:
                    try:
                        self._queue.get_nowait()[0].cancel()  # drop the oldest queued task
                    except queue.Empty:
                        pass  # a worker took it first, so there is room anyway
                    self._queue.put_nowait(item)
        if run_here:
            self._run(item)  # run on the caller thread, outside the lock
        return future

    @staticmethod
    def _run(item):
        future, fn, args = item
        if not future.set_running_or_notify_cancel():
            return  # cancelled while it waited in the queue
        try:
            future.set_result(fn(*args))
        except BaseException as exc:  # the worker survives, the caller sees the error on the future
            future.set_exception(exc)

    def _worker_loop(self):
        while not self._stop_now:
            try:
                item = self._queue.get(timeout=0.05)
            except queue.Empty:
                if not self._accepting and self._queue.empty():
                    return  # drained after a graceful shutdown
                continue
            self._run(item)

    def shutdown(self):
        """Graceful: finish everything already queued, accept nothing new."""
        with self._gate:
            self._accepting = False

    def shutdown_now(self):
        """Immediate: cancel queued tasks. A running task cannot be interrupted in Python."""
        never_started = []
        with self._gate:
            self._accepting = False
            self._stop_now = True
            while True:
                try:
                    never_started.append(self._queue.get_nowait()[0])
                except queue.Empty:
                    break
        for future in never_started:
            future.cancel()
        return never_started

    def await_termination(self, timeout):
        deadline = time.monotonic() + timeout
        for worker in self._workers:
            worker.join(max(0.001, deadline - time.monotonic()))
        return self.alive_workers() == 0

    def alive_workers(self):
        return sum(1 for worker in self._workers if worker.is_alive())


def size_and_failure_demo():
    pool = SimplePool(4, 100)
    threads_used = set()

    def square(n):
        threads_used.add(threading.current_thread().name)
        return n * n

    futures = [pool.submit(square, n) for n in range(1, 101)]
    total = sum(f.result() for f in futures)
    print("1) 100 tasks, sum of squares = %d, threads used <= 4: %s" % (total, len(threads_used) <= 4))

    def boom():
        raise ValueError("boom")

    try:
        pool.submit(boom).result()
    except ValueError as exc:
        print("2) failure surfaced through the future: %r" % exc)
    print("   workers alive after the failure: %d, next task returns: %s"
          % (pool.alive_workers(), pool.submit(lambda: "still serving").result()))
    pool.shutdown()
    pool.await_termination(2)


def policy_demo(policy):
    """One busy worker, a queue of 2, then a third overflow task. The policy decides what happens."""
    pool = SimplePool(1, 2, policy)
    started, release = threading.Event(), threading.Event()
    ran = []

    def blocker():
        started.set()
        release.wait()

    pool.submit(blocker)
    started.wait()
    futures = {}
    outcome = "all accepted"
    for name in ("t1", "t2", "t3"):
        def task(name=name):
            ran.append(name + "@" + threading.current_thread().name)
            return name
        try:
            futures[name] = pool.submit(task)
        except RejectedError:
            outcome = name + " rejected"
    release.set()
    pool.shutdown()
    pool.await_termination(2)
    cancelled = [name for name, f in futures.items() if f.cancelled()]
    return "3) %s: %s, ran %s, cancelled %s" % (policy.name, outcome, ran, cancelled)


def shutdown_demo(immediate):
    pool = SimplePool(1, 10)
    started, release = threading.Event(), threading.Event()
    done, running_finished = [], []

    def blocker():
        started.set()
        release.wait()
        running_finished.append(True)

    pool.submit(blocker)
    started.wait()
    for i in range(3):
        pool.submit(done.append, i)
    handed_back = 0
    if immediate:
        handed_back = len(pool.shutdown_now())
    else:
        pool.shutdown()
    late_rejected = False
    try:
        pool.submit(done.append, 99)
    except RejectedError:
        late_rejected = True
    release.set()
    pool.await_termination(2)
    print("4) %s: queued tasks that ran = %d, handed back = %d, in-flight task finished = %s, late submit rejected = %s"
          % ("shutdown_now" if immediate else "shutdown    ", len(done), handed_back,
             bool(running_finished), late_rejected))


if __name__ == "__main__":
    size_and_failure_demo()
    for policy in RejectPolicy:
        print(policy_demo(policy))
    shutdown_demo(False)
    shutdown_demo(True)`
              },
              {
                label: "ExecutorServiceDemo.java",
                language: "java",
                code: `import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

public class Main {
    static final AtomicInteger UNCAUGHT = new AtomicInteger();

    // Named threads make logs and thread dumps readable. The handler counts workers killed by a task.
    static ThreadFactory named(String prefix) {
        AtomicInteger next = new AtomicInteger();
        return r -> {
            Thread t = new Thread(r, prefix + "-" + next.getAndIncrement());
            t.setUncaughtExceptionHandler((thread, error) -> UNCAUGHT.incrementAndGet());
            return t;
        };
    }

    static void waitFor(CountDownLatch latch) {
        try { latch.await(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }

    public static void main(String[] args) throws Exception {
        // 1) Bounded pool: 2 workers, a queue of 2, abort when saturated.
        ThreadPoolExecutor pay = new ThreadPoolExecutor(2, 2, 0L, TimeUnit.MILLISECONDS,
                new ArrayBlockingQueue<>(2), named("pay"), new ThreadPoolExecutor.AbortPolicy());
        CountDownLatch release = new CountDownLatch(1);
        CountDownLatch finished = new CountDownLatch(4);
        int accepted = 0, rejected = 0;
        for (int i = 0; i < 6; i++) {
            try {
                pay.execute(() -> { waitFor(release); finished.countDown(); });
                accepted++;
            } catch (RejectedExecutionException e) {
                rejected++;
            }
        }
        System.out.println("1) bounded pool: accepted=" + accepted + " rejected=" + rejected
                + " poolSize=" + pay.getPoolSize() + " queued=" + pay.getQueue().size());
        release.countDown();
        finished.await();

        // 2) submit() returns a Future: the result, or the exception wrapped in ExecutionException.
        Future<Integer> ok = pay.submit(() -> 21 * 2);
        Future<Integer> bad = pay.submit(() -> { throw new IllegalStateException("charge failed"); });
        System.out.println("2) result = " + ok.get());
        try {
            bad.get();
        } catch (ExecutionException e) {
            System.out.println("   failing task: " + e.getCause());
        }

        // 3) The standard shutdown recipe: stop intake, wait, then force.
        pay.shutdown();
        if (!pay.awaitTermination(2, TimeUnit.SECONDS)) pay.shutdownNow();
        System.out.println("3) terminated = " + pay.isTerminated());

        // 4) An unbounded queue means the pool never grows past its core size, as in the Job Scheduler blueprint.
        ThreadPoolExecutor jobs = new ThreadPoolExecutor(4, 8, 60, TimeUnit.SECONDS, new LinkedBlockingQueue<>());
        CountDownLatch hold = new CountDownLatch(1);
        for (int i = 0; i < 20; i++) jobs.execute(() -> waitFor(hold));
        System.out.println("4) maximumPoolSize=" + jobs.getMaximumPoolSize() + " but poolSize=" + jobs.getPoolSize()
                + ", queued=" + jobs.getQueue().size());
        hold.countDown();
        jobs.shutdown();
        jobs.awaitTermination(2, TimeUnit.SECONDS);

        ThreadPoolExecutor fixed = (ThreadPoolExecutor) Executors.newFixedThreadPool(2);
        System.out.println("   newFixedThreadPool queue capacity left = " + fixed.getQueue().remainingCapacity());
        fixed.shutdown();

        // 5) A task that throws through execute() kills its worker thread. The pool starts a replacement.
        ThreadPoolExecutor single = new ThreadPoolExecutor(1, 1, 0L, TimeUnit.MILLISECONDS,
                new LinkedBlockingQueue<>(), named("job"));
        single.execute(() -> { throw new IllegalStateException("execute() task fails"); });
        while (UNCAUGHT.get() < 1) Thread.sleep(5);
        String next = single.submit(() -> Thread.currentThread().getName()).get();
        System.out.println("5) job-0 died with its task, the next task ran on " + next);
        single.shutdown();
        single.awaitTermination(2, TimeUnit.SECONDS);
    }
}`
              },
            ]}
          />
        </div>
      ),
    },
  ],
};
