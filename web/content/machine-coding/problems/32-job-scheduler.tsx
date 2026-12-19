import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Job Scheduler";
export const summary = "Design a cron-style job scheduler supporting one-time & recurring tasks, priority queues, exponential back-off retries, dynamic cancellations, and observer-based execution telemetry.";
export const category = "Infrastructure";
export const difficulty = 4;
export const keyFocus = "Command & Observer Patterns, PriorityQueue, Exponential Backoff, Concurrent Locks";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

interface JobObserver {
    void onJobSubmitted(String jobId);
    void onJobCompleted(String jobId);
    void onJobFailed(String jobId, int attempt, String errorMsg);
    void onJobRetried(String jobId, int attempt, long nextFireMs);
}

class Job {
    private final String id;
    private final Runnable task;
    private final int priority;
    private final int maxRetries;
    private final long intervalMs; // 0 for one-time

    public Job(String id, Runnable task, int priority, int maxRetries, long intervalMs) {
        this.id = id;
        this.task = task;
        this.priority = priority;
        this.maxRetries = maxRetries;
        this.intervalMs = intervalMs;
    }

    public String getId() { return id; }
    public Runnable getTask() { return task; }
    public int getPriority() { return priority; }
    public int getMaxRetries() { return maxRetries; }
    public long getIntervalMs() { return intervalMs; }
}

class ScheduledJob implements Comparable<ScheduledJob> {
    private final Job job;
    private long nextFireTime;
    private int retryCount = 0;

    public ScheduledJob(Job job, long fireTime) {
        this.job = job;
        this.nextFireTime = fireTime;
    }

    public Job getJob() { return job; }
    public long getNextFireTime() { return nextFireTime; }
    public int getRetryCount() { return retryCount; }

    public void delayForRetry(long baseMs) {
        retryCount++;
        long backoff = baseMs * (long) Math.pow(2, retryCount);
        nextFireTime = System.currentTimeMillis() + backoff;
    }

    public void scheduleNextExecution() {
        nextFireTime = System.currentTimeMillis() + job.getIntervalMs();
        retryCount = 0; // Reset retry count for the next cycle
    }

    @Override
    public int compareTo(ScheduledJob other) {
        if (this.nextFireTime != other.nextFireTime) {
            return Long.compare(this.nextFireTime, other.nextFireTime);
        }
        return Integer.compare(other.job.getPriority(), this.job.getPriority()); // Higher priority first
    }
}

class JobScheduler {
    private final PriorityQueue<ScheduledJob> queue = new PriorityQueue<>();
    private final ReentrantLock lock = new ReentrantLock();
    private final Condition entryAdded = lock.newCondition();
    private final ThreadPoolExecutor workerPool = new ThreadPoolExecutor(
            4, 8, 60, TimeUnit.SECONDS, new LinkedBlockingQueue<>()
    );
    private final List<JobObserver> observers = new CopyOnWriteArrayList<>();
    private final Set<String> cancelledJobs = ConcurrentHashMap.newKeySet();
    private Thread dispatcherThread;
    private volatile boolean running = true;

    public JobScheduler() {
        dispatcherThread = new Thread(this::dispatcherLoop);
        dispatcherThread.start();
    }

    public void addObserver(JobObserver obs) { observers.add(obs); }

    public void schedule(Job job, long delayMs) {
        lock.lock();
        try {
            long fireTime = System.currentTimeMillis() + delayMs;
            queue.add(new ScheduledJob(job, fireTime));
            for (JobObserver obs : observers) obs.onJobSubmitted(job.getId());
            entryAdded.signal();
        } finally {
            lock.unlock();
        }
    }

    public void cancel(String jobId) {
        cancelledJobs.add(jobId);
    }

    private void dispatcherLoop() {
        while (running) {
            lock.lock();
            try {
                while (queue.isEmpty() && running) {
                    entryAdded.await();
                }
                if (!running) break;

                long now = System.currentTimeMillis();
                ScheduledJob head = queue.peek();
                if (head.getNextFireTime() <= now) {
                    ScheduledJob sj = queue.poll();
                    if (!cancelledJobs.contains(sj.getJob().getId())) {
                        workerPool.submit(() -> executeJob(sj));
                    } else {
                        cancelledJobs.remove(sj.getJob().getId());
                    }
                } else {
                    long sleepMs = head.getNextFireTime() - now;
                    entryAdded.await(sleepMs, TimeUnit.MILLISECONDS);
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            } finally {
                lock.unlock();
            }
        }
    }

    private void executeJob(ScheduledJob sj) {
        Job job = sj.getJob();
        try {
            job.getTask().run();
            for (JobObserver obs : observers) obs.onJobCompleted(job.getId());

            // Handle recurring jobs
            if (job.getIntervalMs() > 0) {
                sj.scheduleNextExecution();
                lock.lock();
                try {
                    queue.add(sj);
                    entryAdded.signal();
                } finally {
                    lock.unlock();
                }
            }
        } catch (Exception e) {
            for (JobObserver obs : observers) {
                obs.onJobFailed(job.getId(), sj.getRetryCount() + 1, e.getMessage());
            }

            if (sj.getRetryCount() < job.getMaxRetries()) {
                sj.delayForRetry(1000);
                for (JobObserver obs : observers) {
                    obs.onJobRetried(job.getId(), sj.getRetryCount(), sj.getNextFireTime());
                }
                lock.lock();
                try {
                    queue.add(sj);
                    entryAdded.signal();
                } finally {
                    lock.unlock();
                }
            }
        }
    }

    public void shutdown() {
        running = false;
        lock.lock();
        try {
            entryAdded.signalAll();
        } finally {
            lock.unlock();
        }
        workerPool.shutdown();
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== Job Scheduler Simulation ===");

        JobScheduler scheduler = new JobScheduler();
        scheduler.addObserver(new JobObserver() {
            @Override public void onJobSubmitted(String jobId) {
                System.out.println("[Observer] Job " + jobId + " submitted.");
            }
            @Override public void onJobCompleted(String jobId) {
                System.out.println("[Observer] Job " + jobId + " completed successfully.");
            }
            @Override public void onJobFailed(String jobId, int attempt, String errorMsg) {
                System.out.println("[Observer] Job " + jobId + " failed on attempt " + attempt + ": " + errorMsg);
            }
            @Override public void onJobRetried(String jobId, int attempt, long nextFireMs) {
                System.out.println("[Observer] Job " + jobId + " scheduled for retry (Attempt " + attempt + ").");
            }
        });

        Job success = new Job("Job-Success", () -> System.out.println("Executing Job-Success..."), 1, 2, 0);
        Job failing = new Job("Job-Fail", () -> {
            System.out.println("Executing Job-Fail...");
            throw new IllegalStateException("Simulated Execution Failure");
        }, 3, 2, 0);

        scheduler.schedule(success, 100);
        scheduler.schedule(failing, 200);

        Thread.sleep(2500);
        scheduler.shutdown();
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export interface JobObserver {
  onJobSubmitted(jobId: string): void;
  onJobCompleted(jobId: string): void;
  onJobFailed(jobId: string, attempt: number, errorMsg: string): void;
  onJobRetried(jobId: string, attempt: number, nextFireMs: number): void;
}

export class Job {
  constructor(
    public readonly id: string,
    public readonly task: () => void,
    public readonly priority: number,
    public readonly maxRetries: number,
    public readonly intervalMs: number = 0
  ) {}
}

export class ScheduledJob {
  public retryCount = 0;
  constructor(
    public readonly job: Job,
    public nextFireTime: number
  ) {}

  public delayForRetry(baseMs: number): void {
    this.retryCount++;
    const backoff = baseMs * Math.pow(2, this.retryCount);
    this.nextFireTime = Date.now() + backoff;
  }

  public scheduleNextExecution(): void {
    this.nextFireTime = Date.now() + this.job.intervalMs;
    this.retryCount = 0;
  }
}

export class JobScheduler {
  private queue: ScheduledJob[] = [];
  private observers: JobObserver[] = [];
  private cancelledJobs = new Set<string>();
  private intervalId: any = null;

  constructor() {
    this.startDispatcher();
  }

  public addObserver(obs: JobObserver): void { this.observers.push(obs); }

  public schedule(job: Job, delayMs: number): void {
    const fireTime = Date.now() + delayMs;
    this.queue.push(new ScheduledJob(job, fireTime));
    this.sortQueue();
    this.observers.forEach((obs) => obs.onJobSubmitted(job.id));
  }

  public cancel(jobId: string): void {
    this.cancelledJobs.add(jobId);
  }

  private sortQueue(): void {
    this.queue.sort((a, b) => {
      if (a.nextFireTime !== b.nextFireTime) {
        return a.nextFireTime - b.nextFireTime;
      }
      return b.job.priority - a.job.priority;
    });
  }

  private startDispatcher(): void {
    this.intervalId = setInterval(() => this.dispatch(), 50);
  }

  private dispatch(): void {
    const now = Date.now();
    while (this.queue.length > 0 && this.queue[0].nextFireTime <= now) {
      const sj = this.queue.shift()!;
      if (this.cancelledJobs.has(sj.job.id)) {
        this.cancelledJobs.delete(sj.job.id);
        continue;
      }
      this.executeJob(sj);
    }
  }

  private async executeJob(sj: ScheduledJob): Promise<void> {
    const job = sj.job;
    try {
      job.task();
      this.observers.forEach((obs) => obs.onJobCompleted(job.id));

      if (job.intervalMs > 0) {
        sj.scheduleNextExecution();
        this.queue.push(sj);
        this.sortQueue();
      }
    } catch (err: any) {
      const errMsg = err.message || "Unknown error";
      this.observers.forEach((obs) => obs.onJobFailed(job.id, sj.retryCount + 1, errMsg));

      if (sj.retryCount < job.maxRetries) {
        sj.delayForRetry(100);
        this.observers.forEach((obs) => obs.onJobRetried(job.id, sj.retryCount, sj.nextFireTime));
        this.queue.push(sj);
        this.sortQueue();
      }
    }
  }

  public shutdown(): void {
    if (this.intervalId) clearInterval(this.intervalId);
  }
}

// ─── DEMO DRIVER (directly executable) ───────────────────────────────────────
export function runDriver(): void {
  console.log("=== Job Scheduler Simulation ===");
  const scheduler = new JobScheduler();

  const observer: JobObserver = {
    onJobSubmitted: (jobId) => console.log("[Observer] Job " + jobId + " submitted."),
    onJobCompleted: (jobId) => console.log("[Observer] Job " + jobId + " completed successfully."),
    onJobFailed: (jobId, attempt, errorMsg) =>
      console.log("[Observer] Job " + jobId + " failed on attempt " + attempt + ": " + errorMsg),
    onJobRetried: (jobId, attempt) =>
      console.log("[Observer] Job " + jobId + " scheduled for retry (Attempt " + attempt + ")."),
  };
  scheduler.addObserver(observer);

  const job1 = new Job("Job-Success", () => console.log("Executing Job-Success..."), 1, 2);
  const job2 = new Job(
    "Job-Fail",
    () => {
      console.log("Executing Job-Fail...");
      throw new Error("Simulated Execution Failure");
    },
    3,
    2
  );

  scheduler.schedule(job1, 100);
  scheduler.schedule(job2, 200);

  // Let the dispatcher process and retry, then stop so the process can exit.
  setTimeout(() => scheduler.shutdown(), 1500);
}

runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import heapq
import time
from threading import Lock, Thread, Event

class JobObserver:
    def on_job_submitted(self, job_id: str): pass
    def on_job_completed(self, job_id: str): pass
    def on_job_failed(self, job_id: str, attempt: int, error_msg: str): pass
    def on_job_retried(self, job_id: str, attempt: int, next_fire_ms: float): pass

class Job:
    def __init__(self, job_id: str, task, priority: int, max_retries: int, interval_ms: int = 0):
        self.id = job_id
        self.task = task
        self.priority = priority
        self.max_retries = max_retries
        self.interval_ms = interval_ms

class ScheduledJob:
    def __init__(self, job: Job, fire_time: float):
        self.job = job
        self.next_fire_time = fire_time
        self.retry_count = 0

    def delay_for_retry(self, base_ms: float):
        self.retry_count += 1
        backoff = (base_ms / 1000.0) * (2 ** self.retry_count)
        self.next_fire_time = time.time() + backoff

    def schedule_next_execution(self):
        self.next_fire_time = time.time() + (self.job.interval_ms / 1000.0)
        self.retry_count = 0

    def __lt__(self, other: 'ScheduledJob') -> bool:
        if self.next_fire_time != other.next_fire_time:
            return self.next_fire_time < other.next_fire_time
        return self.job.priority > other.job.priority

class JobScheduler:
    def __init__(self):
        self.queue = []
        self._lock = Lock()
        self.entry_added = Event()
        self.observers = []
        self.cancelled_jobs = set()
        self.running = True
        self.dispatcher_thread = Thread(target=self._dispatcher_loop, daemon=True)
        self.dispatcher_thread.start()

    def add_observer(self, obs: JobObserver):
        self.observers.append(obs)

    def schedule(self, job: Job, delay_ms: float):
        fire_time = time.time() + (delay_ms / 1000.0)
        with self._lock:
            heapq.heappush(self.queue, ScheduledJob(job, fire_time))
            for obs in self.observers:
                obs.on_job_submitted(job.id)
            self.entry_added.set()

    def cancel(self, job_id: str):
        with self._lock:
            self.cancelled_jobs.add(job_id)

    def _dispatcher_loop(self):
        while self.running:
            with self._lock:
                if not self.queue:
                    wait_timeout = None
                else:
                    now = time.time()
                    head = self.queue[0]
                    if head.next_fire_time <= now:
                        sj = heapq.heappop(self.queue)
                        if sj.job.id in self.cancelled_jobs:
                            self.cancelled_jobs.remove(sj.job.id)
                        else:
                            Thread(target=self._execute_job, args=(sj,), daemon=True).start()
                        continue
                    else:
                        wait_timeout = head.next_fire_time - now

            self.entry_added.wait(timeout=wait_timeout)
            self.entry_added.clear()

    def _execute_job(self, sj: ScheduledJob):
        job = sj.job
        try:
            job.task()
            for obs in self.observers:
                obs.on_job_completed(job.id)

            if job.interval_ms > 0:
                sj.schedule_next_execution()
                with self._lock:
                    heapq.heappush(self.queue, sj)
                    self.entry_added.set()
        except Exception as e:
            err_msg = str(e)
            for obs in self.observers:
                obs.on_job_failed(job.id, sj.retry_count + 1, err_msg)

            if sj.retry_count < job.max_retries:
                sj.delay_for_retry(100)
                for obs in self.observers:
                    obs.on_job_retried(job.id, sj.retry_count, sj.next_fire_time)
                with self._lock:
                    heapq.heappush(self.queue, sj)
                    self.entry_added.set()

    def shutdown(self):
        self.running = False
        self.entry_added.set()
if __name__ == "__main__":
    print("=== Job Scheduler Simulation ===")
    scheduler = JobScheduler()
    
    class SimpleObserver(JobObserver):
        def on_job_submitted(self, job_id: str):
            print(f"[Observer] Job {job_id} submitted.")
        def on_job_completed(self, job_id: str):
            print(f"[Observer] Job {job_id} completed successfully.")
        def on_job_failed(self, job_id: str, attempt: int, error_msg: str):
            print(f"[Observer] Job {job_id} failed on attempt {attempt}: {error_msg}")
        def on_job_retried(self, job_id: str, attempt: int, next_fire_ms: float):
            print(f"[Observer] Job {job_id} scheduled for retry (Attempt {attempt}).")

    scheduler.add_observer(SimpleObserver())

    # Success job
    job1 = Job("Job-Success", lambda: print("Executing Job-Success..."), priority=1, max_retries=2)
    
    # Failing job with retries
    def fail_task():
        print("Executing Job-Fail...")
        raise ValueError("Simulated Execution Failure")
        
    job2 = Job("Job-Fail", fail_task, priority=3, max_retries=2)

    scheduler.schedule(job1, 100)
    scheduler.schedule(job2, 200)

    time.sleep(1.5)
    scheduler.shutdown()
`;

export const content: ProblemContent = {
  slug: "32-job-scheduler",
  quickCard: {
    kind: "lld",
    entities: [
      "JobScheduler",
      "ScheduledJob",
      "Job",
      "JobObserver",
    ],
    patterns: [
      { pattern: "Command", where: "`Job` wraps an opaque `Runnable`, so the scheduler runs any task without knowing what it does." },
      { pattern: "Observer", where: "`JobObserver` hears submit, complete, fail and retry events without cluttering the dispatch loop." },
    ],
    keyIdea: "A `PriorityQueue` ordered by `nextFireTime`, then priority, plus a dispatcher that does a timed `Condition` wait until the head is due. Retries and recurring runs re-enqueue the same `ScheduledJob`, so one path serves both.",
    hazard: "A sleeping dispatcher misses a newly added earlier job, or a cancelled job still fires. `schedule()` signals `entryAdded` under the dispatcher's `ReentrantLock`, and `cancelledJobs` is checked before submit.",
    extensions: [
      "Cron expressions: derive `nextFireTime` from a cron rule instead of a fixed `intervalMs`.",
      "Add jitter and a delay cap to the base times 2 to the attempt backoff to avoid retry storms.",
      "Dead-letter list for jobs that exhaust `maxRetries`.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "A job is cancelled while it is running. What happens in the current code?",
        answer: "cancel only adds the id to cancelledJobs. The running executeJob does not look at that set. So the task finishes, and a recurring job calls scheduleNextExecution and goes back into the queue. Only when the dispatcher polls it again does the check drop it and remove the id. The fix is to also check cancelledJobs before re-enqueueing in executeJob. The cost is one more set lookup per run.",
        level: "senior",
      },
      {
        question: "What goes wrong if someone cancels an id that is not in the queue, and later a job with that id is scheduled?",
        answer: "The stale id stays in cancelledJobs because it is only removed when the dispatcher polls a matching ScheduledJob. A new Job with the same id would then be silently dropped on its first fire. Fixes are to have cancel check that the id is known, or to clear the id inside schedule. Using a per schedule token instead of the job id also removes the collision.",
        level: "senior",
      },
      {
        question: "A recurring job fails more than maxRetries times. What does the scheduler do?",
        answer: "In executeJob the catch branch only re-enqueues when retryCount is below maxRetries. After that nothing is added back, so the recurring job silently stops forever, and only onJobFailed was fired. If you want it to keep running, scheduleNextExecution should also run after exhaustion, or a new onJobExhausted callback should send it to a dead letter list. Either way it is a product decision.",
        level: "senior",
      },
      {
        question: "How would you test the backoff and the dispatcher wake up deterministically?",
        answer: "The code calls System.currentTimeMillis directly inside ScheduledJob and dispatcherLoop, so tests need real sleeps. I would inject a Clock into ScheduledJob.delayForRetry and the dispatcher, and run tasks on a direct executor instead of workerPool. Then a test advances a fake clock, asserts onJobRetried reports nextFireMs of 2000 then 4000, and checks that scheduling an earlier job wakes the dispatcher.",
        level: "senior",
      },
      {
        question: "Why does the maximum pool size of 8 never matter, and what would you change?",
        answer: "ThreadPoolExecutor only grows past the core size of 4 when its queue rejects an offer. The LinkedBlockingQueue is unbounded, so it never rejects, and the pool stays at 4 workers. A slow task can then delay every due job behind it. To scale, use a bounded queue plus a rejection policy such as CallerRunsPolicy, which would push back on the dispatcher thread itself. The cost is that the dispatcher can stall on lock held work.",
        level: "staff",
      },
      {
        question: "The scheduler must run on many nodes without firing a job twice. What breaks and what do you change?",
        answer: "The PriorityQueue and cancelledJobs live in one process, so two nodes would both fire the same Job. Move the queue into a shared store and have the dispatcher claim a due ScheduledJob with a lease, an atomic update that sets an owner and expiry. If a node dies mid run, the lease expires and the job fires again, so tasks must be idempotent. JobObserver stays the same and ships events to a shared sink.",
        level: "staff",
      },
      {
        question: "Observers are called inside schedule while the lock is held. Why is that a risk and how would you fix it?",
        answer: "schedule calls every onJobSubmitted callback under the ReentrantLock. A slow or blocking observer holds the lock, so the dispatcher cannot poll and due jobs fire late, and an observer that calls schedule back is re-entrant and could grow the queue unexpectedly. Collect the event, release the lock, then notify. Better still, hand events to a single threaded notifier queue so telemetry can never delay firing, at the cost of slightly delayed events.",
        level: "staff",
      },
    ],
  },
  title: "Job Scheduler",
  order: 32,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Scope (In-Scope)</h3>
            <ul>
              <li><strong>Advanced Job Execution</strong>: Schedule both one-time and interval-based recurring tasks.</li>
              <li><strong>Exponential Backoff Retries</strong>: Delay failed executions exponentially (delay = base x 2^attempt).</li>
              <li><strong>Dynamic Cancellations</strong>: Cancel scheduled tasks by their unique string identifiers thread-safely.</li>
              <li><strong>Observer Monitoring Telemetry</strong>: Emit scheduling and execution state updates through registered observers.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Cluster Auto-scaling</strong>: Excludes automatic VM deployment to handle high CPU throughput.</li>
              <li><strong>No Leader-Election Heartbeats</strong>: Bypasses distributed consensus nodes (e.g. Paxos / Raft consensus).</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Class Diagram & Entity Relationships",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>A single dispatcher thread owns a priority queue of scheduled jobs and hands due work to a worker pool. Each job is wrapped in a ScheduledJob that carries its fire time and retry count, and observers are notified at every lifecycle transition. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Job Scheduler  ·  UML Class Diagram
========================================================================================================

                        ┌───────────────────────────────────────────────┐
                        │                 JobScheduler                  │
                        ├───────────────────────────────────────────────┤
                        │ - queue: PriorityQueue<ScheduledJob>          │
                        │ - lock: ReentrantLock                         │
                        │ - entryAdded: Condition                       │
                        │ - workerPool: ThreadPoolExecutor              │
                        │ - observers: List<JobObserver>                │
                        │ - cancelledJobs: Set<String>                  │
                        │ - running: boolean                            │
                        ├───────────────────────────────────────────────┤
                        │ + schedule(job, delayMs): void                │
                        │ + cancel(jobId): void                         │
                        │ - dispatcherLoop(): void  «sleep-until-due»   │
                        │ - executeJob(sj): void  «AHA backoff/repeat»  │
                        └───────────────────────┬───────────────────────┘
                                                │
                       ┌────────────────────────┴─────────────────────────┐
                       │ queues (ordered)                                 │ notifies
                       ▼                                                  ▼
  ┌────────────────────────────────────────┐          ┌──────────────────────────────────────┐
  │              «Comparable»              │          │             «interface»              │
  │              ScheduledJob              │          │             JobObserver              │
  ├────────────────────────────────────────┤          ├──────────────────────────────────────┤
  │ - job: Job                             │          │ + onJobSubmitted(id)                 │
  │ - nextFireTime: long                   │          │ + onJobCompleted(id)                 │
  │ - retryCount: int                      │          │ + onJobFailed(id, attempt, err)      │
  ├────────────────────────────────────────┤          │ + onJobRetried(id, attempt, nextMs)  │
  │ + delayForRetry(baseMs): void  «x2^n»  │          └──────────────────────────────────────┘
  │ + scheduleNextExecution(): void        │
  │ + compareTo(other): int                │
  └────────────────────┬───────────────────┘
                       │
                       │ wraps
                       ▼
            ┌─────────────────────┐
            │         Job         │
            ├─────────────────────┤
            │ - id: String        │
            │ - task: Runnable    │
            │ - priority: int     │
            │ - maxRetries: int   │
            │ - intervalMs: long  │
            └─────────────────────┘

  AHA: the dispatcher does a TIMED condition-wait until the head job's fire time;
  scheduling an earlier job signals the condition so it wakes early (no busy-poll).

  Legend:   ◆── owns    ──▶ queues/notifies    ▼ wraps
`} />
          <ul>
            <li><strong>Time-ordered queue</strong>: <code>ScheduledJob</code> is comparable so the queue head is always the next job to fire, with priority breaking ties.</li>
            <li><strong>Job as a command</strong>: <code>Job</code> wraps an opaque task, so the scheduler runs anything without knowing what it does.</li>
            <li><strong>Lifecycle telemetry</strong>: <code>JobObserver</code> receives submit, complete, fail, and retry events without cluttering the dispatch loop.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns & SOLID Principles",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Command Pattern (Jobs Execution)</strong>:
              Decoupling executable routines within generic task blocks allows the scheduler to process any operation cleanly, satisfying OCP.
            </li>
            <li><strong>Observer Pattern (Telemetry Stream)</strong>:
              Allows logging metrics or alert trackers to hook into execution outcomes seamlessly without cluttering execution thread loops.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Delay-Ordered Dispatch & Exponential Backoff",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A scheduler lives or dies on two decisions: which job runs next, and when a failed job should run again. Both are solved with a min-heap ordered by fire time plus an exponential retry curve.</p>
          <h3>The Sleep-Until-Due Dispatcher</h3>
          <p>Jobs are kept in a priority queue ordered by their next fire time, so the head is always the soonest job. Rather than busy-polling, the dispatcher peeks the head and waits on a condition variable for exactly the gap until that fire time. If a new, earlier job arrives, scheduling it signals the condition so the dispatcher wakes early and recomputes. This is the aha moment: a timed condition wait gives millisecond-accurate firing while consuming almost no CPU when idle.</p>
          <ol>
            <li>Peek the head of the queue. If empty, wait indefinitely until something is scheduled.</li>
            <li>If the head is due, poll it, skip it if cancelled, otherwise hand it to the worker pool.</li>
            <li>If the head is in the future, wait on the condition for exactly that many milliseconds, or until signalled.</li>
          </ol>
          <h3>Exponential Backoff on Failure</h3>
          <p>When a task throws, the scheduler does not retry immediately, which would hammer a struggling dependency. Instead it computes a delay of base times two raised to the attempt number, so successive retries wait 2, 4, 8 and so on multiples of the base. The job is re-enqueued with that future fire time and flows through the same dispatcher. A recurring job, by contrast, resets its retry count and re-enqueues at now plus its interval, which keeps one-time retries and periodic repetition in a single code path.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Task Dispatch & Retry Sequence</h3>
          <ol>
            <li>Client registers a new task: <code>schedule(job, targetTime)</code>.</li>
            <li>Add task to the <code>PriorityQueue</code>, sorting by execution timestamp first, then task priority.</li>
            <li>Dispatcher thread polls queue head:
              <ol type="a">
                <li>If target time has not arrived, sleep precisely until target time.</li>
                <li>Otherwise, pull the job, check cancellation markers, and dispatch it to worker thread pools.</li>
              </ol>
            </li>
            <li>If worker execution encounters an error:
              <ol type="a">
                <li>Under retry bounds, calculate exponential delay, update schedule time, and re-enqueue.</li>
              </ol>
            </li>
          </ol>
        </div>
      ),
    },
    {
      type: "concurrency-strategy",
      title: "Concurrency & Thread Safety Strategy",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>
            When multiple threads schedule, dispatch, or cancel tasks concurrently:
          </p>
          <ul>
            <li><strong>Condition Wait/Signal Locks</strong>: Lock all queue modifications and use Condition await signals to save CPU cycles from polling spinlocks.</li>
            <li><strong>Thread-Safe Cancellation Indexes</strong>: Maintain concurrent cancellation hash sets to drop jobs immediately at dispatch stage.</li>
            <li><strong>Hand-Written Blocking Queue</strong>: The Java dispatcher is the <Link prefetch={false} href="/machine-coding/design-patterns/blockingqueue" className="content-internal-link">Producer-Consumer and Blocking Queue</Link> idea built from a <code>ReentrantLock</code> and a <code>Condition</code>. <code>schedule</code> is the producer that adds under the lock and signals <code>entryAdded</code>, the dispatcher waits in <code>while (queue.isEmpty() &amp;&amp; running)</code> and then does a timed <code>await</code> until the head job is due, and <code>shutdown</code> calls <code>signalAll</code>. Python waits on an <code>Event</code> with a timeout and TypeScript polls with <code>setInterval</code> every 50 ms.</li>
            <li><strong>Worker Pool</strong>: Due jobs go to a worker pool in the style of the <Link prefetch={false} href="/machine-coding/design-patterns/threadpool" className="content-internal-link">Thread Pool Pattern</Link>, a <code>ThreadPoolExecutor</code> built with core 4, maximum 8 and an unbounded <code>LinkedBlockingQueue</code>. A <code>ThreadPoolExecutor</code> adds threads above the core size only when its queue is full, and an unbounded queue never is, so the pool never runs more than 4 workers and the maximum of 8 is never used. Making the pool grow would take a bounded queue plus a rejection policy. The Python blueprint starts one thread per due job and the TypeScript blueprint runs each job inline on the event loop.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Clean reference designs demonstrating prioritized dispatch loops with exponential backoff in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>A job scheduler is a priority-queue engine with command execution and lifecycle events, so it shares its backbone with other queueing and task-oriented designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/29-stock-brokerage" className="content-internal-link">Stock Brokerage System</Link> is another priority-queue engine that orders work deterministically.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/21-task-planner" className="content-internal-link">Task Planner</Link> is the dependency-aware cousin that sequences work by prerequisites.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link> shares the retry-and-dispatch pipeline over unreliable work.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/command" className="content-internal-link">Command</Link> wraps each job as an opaque executable unit.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> streams scheduling and execution telemetry.</li>
          </ul>
        </div>
      ),
    },
  ],
};
