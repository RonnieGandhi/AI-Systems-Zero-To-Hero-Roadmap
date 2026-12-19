import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Hit Counter";
export const summary = "Design a hit counter that reports how many hits arrived in the last W seconds, comparing an exact timestamp queue with a fixed-memory ring of per-second buckets, with an injectable clock and a thread-safe lazy bucket reset.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Sliding Window, Bucketing, Thread Safety";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

// Source of "now" in whole seconds. Injected so tests control time.
interface Clock {
    long nowSeconds();
}

class SystemClock implements Clock {
    @Override
    public long nowSeconds() {
        return System.currentTimeMillis() / 1000;
    }
}

class ManualClock implements Clock {
    private final AtomicLong now;

    public ManualClock(long startSeconds) {
        this.now = new AtomicLong(startSeconds);
    }

    public void set(long seconds) {
        now.set(seconds);
    }

    @Override
    public long nowSeconds() {
        return now.get();
    }
}

// Rule for backwards time: a reading behind the highest second seen so far is raised to it,
// so the counter's time never runs backwards. The atomic max is one CAS loop.
class MonotonicClock implements Clock {
    private final Clock delegate;
    private final AtomicLong highWater = new AtomicLong(Long.MIN_VALUE);

    public MonotonicClock(Clock delegate) {
        this.delegate = delegate;
    }

    @Override
    public long nowSeconds() {
        return highWater.accumulateAndGet(delegate.nowSeconds(), Math::max);
    }
}

enum Strategy { EXACT_QUEUE, BUCKETED }

interface HitCounter {
    void hit();
    long getHits();
    int storedEntries();
}

// Baseline: one timestamp per hit. Exact, but memory grows with the hit rate.
class QueueHitCounter implements HitCounter {
    private final int windowSeconds;
    private final Clock clock;
    private final Deque<Long> timestamps = new ArrayDeque<>();

    public QueueHitCounter(int windowSeconds, Clock clock) {
        this.windowSeconds = windowSeconds;
        this.clock = clock;
    }

    // The clock is read inside the lock, so appends stay sorted for a monotonic clock.
    @Override
    public synchronized void hit() {
        timestamps.addLast(clock.nowSeconds());
    }

    @Override
    public synchronized long getHits() {
        long cutoff = clock.nowSeconds() - windowSeconds;
        while (!timestamps.isEmpty() && timestamps.peekFirst() <= cutoff) {
            timestamps.pollFirst();
        }
        return timestamps.size();
    }

    @Override
    public synchronized int storedEntries() {
        return timestamps.size();
    }
}

// One slot of the ring. It remembers which second it is counting, so a stale slot is
// recognised and reset lazily. Every access holds this bucket's own monitor.
class Bucket {
    private long second = -1;
    private long count = 0;

    public synchronized void add(long hitSecond) {
        if (second > hitSecond) {
            return; // late hit: this slot already moved on, so the hit has expired
        }
        if (second != hitSecond) {
            second = hitSecond; // stale slot from an older lap of the ring: reset it
            count = 0;
        }
        count++;
    }

    public synchronized long liveCount(long cutoff, long now) {
        return (second > cutoff && second <= now) ? count : 0;
    }
}

// Optimized: a ring of W buckets indexed by second % W. Fixed memory, O(1) hit, O(W) getHits.
class BucketHitCounter implements HitCounter {
    private final int windowSeconds;
    private final Clock clock;
    private final Bucket[] buckets;

    public BucketHitCounter(int windowSeconds, Clock clock) {
        this.windowSeconds = windowSeconds;
        this.clock = clock;
        this.buckets = new Bucket[windowSeconds];
        for (int i = 0; i < windowSeconds; i++) {
            buckets[i] = new Bucket();
        }
    }

    @Override
    public void hit() {
        long now = clock.nowSeconds();
        buckets[(int) (now % windowSeconds)].add(now);
    }

    // Each bucket is read consistently, but the sum is not one atomic snapshot of the ring.
    @Override
    public long getHits() {
        long now = clock.nowSeconds();
        long cutoff = now - windowSeconds;
        long total = 0;
        for (Bucket bucket : buckets) {
            total += bucket.liveCount(cutoff, now);
        }
        return total;
    }

    @Override
    public int storedEntries() {
        return buckets.length;
    }
}

class HitCounterFactory {
    private HitCounterFactory() {}

    public static HitCounter create(Strategy strategy, int windowSeconds, Clock clock) {
        if (windowSeconds <= 0) {
            throw new IllegalArgumentException("windowSeconds must be positive.");
        }
        Clock monotonic = new MonotonicClock(clock);
        switch (strategy) {
            case EXACT_QUEUE:
                return new QueueHitCounter(windowSeconds, monotonic);
            case BUCKETED:
                return new BucketHitCounter(windowSeconds, monotonic);
            default:
                throw new IllegalArgumentException("Unknown strategy: " + strategy);
        }
    }
}

public class Main {
    private static void runScenario(Strategy strategy) throws Exception {
        ManualClock clock = new ManualClock(1000);
        HitCounter counter = HitCounterFactory.create(strategy, 300, clock);
        String tag = "[" + strategy + "] ";

        for (int i = 0; i < 3; i++) counter.hit();          // 3 hits at t=1000
        clock.set(1100);
        for (int i = 0; i < 2; i++) counter.hit();          // 2 hits at t=1100
        clock.set(1299);
        System.out.println(tag + "t=1299 hits=" + counter.getHits() + " (the window is seconds 1000 to 1299)");
        clock.set(1300);
        System.out.println(tag + "t=1300 hits=" + counter.getHits() + " (a hit at exactly now-W is out)");

        for (int i = 0; i < 10_000; i++) counter.hit();     // burst inside one second
        System.out.println(tag + "t=1300 burst of 10000 hits=" + counter.getHits() + " stored=" + counter.storedEntries());

        clock.set(2000);                                    // gap of 700 seconds, longer than W
        System.out.println(tag + "t=2000 after a long gap hits=" + counter.getHits());
        counter.hit();                                      // lands in the bucket still holding t=1100
        System.out.println(tag + "t=2000 one hit into a stale bucket hits=" + counter.getHits());

        clock.set(1990);                                    // the system clock steps back
        counter.hit();
        System.out.println(tag + "clock back at 1990 hits=" + counter.getHits() + " (time did not run backwards)");

        clock.set(3000);
        ExecutorService pool = Executors.newFixedThreadPool(8);
        for (int t = 0; t < 8; t++) {
            pool.submit(() -> {
                for (int i = 0; i < 5000; i++) counter.hit();
            });
        }
        pool.shutdown();
        pool.awaitTermination(30, TimeUnit.SECONDS);
        System.out.println(tag + "t=3000 8 threads x 5000 hits=" + counter.getHits() + " (expected 40000)");
    }

    public static void main(String[] args) throws Exception {
        runScenario(Strategy.EXACT_QUEUE);
        runScenario(Strategy.BUCKETED);

        HitCounter live = HitCounterFactory.create(Strategy.BUCKETED, 300, new SystemClock());
        live.hit();
        live.hit();
        System.out.println("[SystemClock] two real hits=" + live.getHits());
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
// Source of "now" in whole seconds. Injected so tests control time.
export interface Clock {
  nowSeconds(): number;
}

export class SystemClock implements Clock {
  public nowSeconds(): number {
    return Math.floor(Date.now() / 1000);
  }
}

export class ManualClock implements Clock {
  constructor(private now: number) {}

  public set(seconds: number): void {
    this.now = seconds;
  }

  public nowSeconds(): number {
    return this.now;
  }
}

// Rule for backwards time: a reading behind the highest second seen so far is raised to it,
// so the counter's time never runs backwards.
export class MonotonicClock implements Clock {
  private highWater = Number.NEGATIVE_INFINITY;

  constructor(private readonly delegate: Clock) {}

  public nowSeconds(): number {
    this.highWater = Math.max(this.highWater, this.delegate.nowSeconds());
    return this.highWater;
  }
}

export enum Strategy {
  EXACT_QUEUE = "EXACT_QUEUE",
  BUCKETED = "BUCKETED",
}

export interface HitCounter {
  hit(): void;
  getHits(): number;
  storedEntries(): number;
}

// Baseline: one timestamp per hit. Exact, but memory grows with the hit rate.
// A head index replaces Array.shift so evicting a long run stays amortized O(1).
export class QueueHitCounter implements HitCounter {
  private timestamps: number[] = [];
  private head = 0;

  constructor(private readonly windowSeconds: number, private readonly clock: Clock) {}

  public hit(): void {
    this.timestamps.push(this.clock.nowSeconds());
  }

  public getHits(): number {
    const cutoff = this.clock.nowSeconds() - this.windowSeconds;
    while (this.head < this.timestamps.length && this.timestamps[this.head] <= cutoff) {
      this.head++;
    }
    if (this.head > 1024 && this.head * 2 > this.timestamps.length) {
      this.timestamps = this.timestamps.slice(this.head);
      this.head = 0;
    }
    return this.timestamps.length - this.head;
  }

  public storedEntries(): number {
    return this.timestamps.length - this.head;
  }
}

// One slot of the ring. It remembers which second it is counting, so a stale slot is
// recognised and reset lazily.
export class Bucket {
  private second = -1;
  private count = 0;

  public add(hitSecond: number): void {
    if (this.second > hitSecond) {
      return; // late hit: this slot already moved on, so the hit has expired
    }
    if (this.second !== hitSecond) {
      this.second = hitSecond; // stale slot from an older lap of the ring: reset it
      this.count = 0;
    }
    this.count++;
  }

  public liveCount(cutoff: number, now: number): number {
    return this.second > cutoff && this.second <= now ? this.count : 0;
  }
}

// Optimized: a ring of W buckets indexed by second % W. Fixed memory, O(1) hit, O(W) getHits.
// hit() and getHits() never await, so the event loop runs each call to completion and the
// check-then-reset inside Bucket.add cannot interleave with another call.
export class BucketHitCounter implements HitCounter {
  private readonly buckets: Bucket[];

  constructor(private readonly windowSeconds: number, private readonly clock: Clock) {
    this.buckets = Array.from({ length: windowSeconds }, () => new Bucket());
  }

  public hit(): void {
    const now = this.clock.nowSeconds();
    this.buckets[now % this.windowSeconds].add(now);
  }

  public getHits(): number {
    const now = this.clock.nowSeconds();
    const cutoff = now - this.windowSeconds;
    let total = 0;
    for (const bucket of this.buckets) {
      total += bucket.liveCount(cutoff, now);
    }
    return total;
  }

  public storedEntries(): number {
    return this.buckets.length;
  }
}

export class HitCounterFactory {
  public static create(strategy: Strategy, windowSeconds: number, clock: Clock): HitCounter {
    if (!Number.isInteger(windowSeconds) || windowSeconds <= 0) {
      throw new Error("windowSeconds must be a positive integer.");
    }
    const monotonic = new MonotonicClock(clock);
    switch (strategy) {
      case Strategy.EXACT_QUEUE:
        return new QueueHitCounter(windowSeconds, monotonic);
      case Strategy.BUCKETED:
        return new BucketHitCounter(windowSeconds, monotonic);
    }
  }
}

// Driver Demonstration
async function runScenario(strategy: Strategy): Promise<void> {
  const clock = new ManualClock(1000);
  const counter = HitCounterFactory.create(strategy, 300, clock);
  const tag = "[" + strategy + "] ";

  for (let i = 0; i < 3; i++) counter.hit();          // 3 hits at t=1000
  clock.set(1100);
  for (let i = 0; i < 2; i++) counter.hit();          // 2 hits at t=1100
  clock.set(1299);
  console.log(tag + "t=1299 hits=" + counter.getHits() + " (the window is seconds 1000 to 1299)");
  clock.set(1300);
  console.log(tag + "t=1300 hits=" + counter.getHits() + " (a hit at exactly now-W is out)");

  for (let i = 0; i < 10000; i++) counter.hit();      // burst inside one second
  console.log(tag + "t=1300 burst of 10000 hits=" + counter.getHits() + " stored=" + counter.storedEntries());

  clock.set(2000);                                    // gap of 700 seconds, longer than W
  console.log(tag + "t=2000 after a long gap hits=" + counter.getHits());
  counter.hit();                                      // lands in the bucket still holding t=1100
  console.log(tag + "t=2000 one hit into a stale bucket hits=" + counter.getHits());

  clock.set(1990);                                    // the system clock steps back
  counter.hit();
  console.log(tag + "clock back at 1990 hits=" + counter.getHits() + " (time did not run backwards)");

  clock.set(3000);
  const workers = Array.from({ length: 8 }, async () => {
    for (let i = 0; i < 5000; i++) {
      counter.hit();
      if (i % 500 === 0) await Promise.resolve(); // yield so the eight tasks interleave
    }
  });
  await Promise.all(workers);
  console.log(tag + "t=3000 8 tasks x 5000 hits=" + counter.getHits() + " (expected 40000)");
}

export async function runDriver(): Promise<void> {
  await runScenario(Strategy.EXACT_QUEUE);
  await runScenario(Strategy.BUCKETED);

  const live = HitCounterFactory.create(Strategy.BUCKETED, 300, new SystemClock());
  live.hit();
  live.hit();
  console.log("[SystemClock] two real hits=" + live.getHits());
}

// Run the demo (directly executable).
runDriver();`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import threading
import time
from abc import ABC, abstractmethod
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from enum import Enum


class Clock(ABC):
    """Source of "now" in whole seconds. Injected so tests control time."""

    @abstractmethod
    def now_seconds(self) -> int:
        ...


class SystemClock(Clock):
    def now_seconds(self) -> int:
        return int(time.time())


class ManualClock(Clock):
    def __init__(self, start_seconds: int):
        self._now = start_seconds

    def set(self, seconds: int) -> None:
        self._now = seconds

    def now_seconds(self) -> int:
        return self._now


class MonotonicClock(Clock):
    """Rule for backwards time: a reading behind the highest second seen so far is raised
    to it, so the counter's time never runs backwards."""

    def __init__(self, delegate: Clock):
        self._delegate = delegate
        self._high_water = None
        self._lock = threading.Lock()

    def now_seconds(self) -> int:
        reading = self._delegate.now_seconds()
        with self._lock:
            if self._high_water is None or reading > self._high_water:
                self._high_water = reading
            return self._high_water


class Strategy(Enum):
    EXACT_QUEUE = "EXACT_QUEUE"
    BUCKETED = "BUCKETED"


class HitCounter(ABC):
    @abstractmethod
    def hit(self) -> None:
        ...

    @abstractmethod
    def get_hits(self) -> int:
        ...

    @abstractmethod
    def stored_entries(self) -> int:
        ...


class QueueHitCounter(HitCounter):
    """Baseline: one timestamp per hit. Exact, but memory grows with the hit rate."""

    def __init__(self, window_seconds: int, clock: Clock):
        self._window = window_seconds
        self._clock = clock
        self._timestamps = deque()
        self._lock = threading.Lock()

    def hit(self) -> None:
        # The clock is read inside the lock, so appends stay sorted for a monotonic clock.
        with self._lock:
            self._timestamps.append(self._clock.now_seconds())

    def get_hits(self) -> int:
        with self._lock:
            cutoff = self._clock.now_seconds() - self._window
            while self._timestamps and self._timestamps[0] <= cutoff:
                self._timestamps.popleft()
            return len(self._timestamps)

    def stored_entries(self) -> int:
        with self._lock:
            return len(self._timestamps)


class Bucket:
    """One slot of the ring. It remembers which second it is counting, so a stale slot is
    recognised and reset lazily. Every access holds this bucket's own lock."""

    def __init__(self):
        self._second = -1
        self._count = 0
        self._lock = threading.Lock()

    def add(self, hit_second: int) -> None:
        with self._lock:
            if self._second > hit_second:
                return  # late hit: this slot already moved on, so the hit has expired
            if self._second != hit_second:
                self._second = hit_second  # stale slot from an older lap of the ring: reset it
                self._count = 0
            self._count += 1

    def live_count(self, cutoff: int, now: int) -> int:
        with self._lock:
            return self._count if cutoff < self._second <= now else 0


class BucketHitCounter(HitCounter):
    """Optimized: a ring of W buckets indexed by second % W.
    Fixed memory, O(1) hit, O(W) get_hits."""

    def __init__(self, window_seconds: int, clock: Clock):
        self._window = window_seconds
        self._clock = clock
        self._buckets = [Bucket() for _ in range(window_seconds)]

    def hit(self) -> None:
        now = self._clock.now_seconds()
        self._buckets[now % self._window].add(now)

    def get_hits(self) -> int:
        # Each bucket is read consistently, but the sum is not one atomic snapshot of the ring.
        now = self._clock.now_seconds()
        cutoff = now - self._window
        return sum(bucket.live_count(cutoff, now) for bucket in self._buckets)

    def stored_entries(self) -> int:
        return len(self._buckets)


class HitCounterFactory:
    @staticmethod
    def create(strategy: Strategy, window_seconds: int, clock: Clock) -> HitCounter:
        if window_seconds <= 0:
            raise ValueError("window_seconds must be positive.")
        monotonic = MonotonicClock(clock)
        if strategy is Strategy.EXACT_QUEUE:
            return QueueHitCounter(window_seconds, monotonic)
        if strategy is Strategy.BUCKETED:
            return BucketHitCounter(window_seconds, monotonic)
        raise ValueError(f"Unknown strategy: {strategy}")


def run_scenario(strategy: Strategy) -> None:
    clock = ManualClock(1000)
    counter = HitCounterFactory.create(strategy, 300, clock)
    tag = f"[{strategy.value}] "

    for _ in range(3):
        counter.hit()                       # 3 hits at t=1000
    clock.set(1100)
    for _ in range(2):
        counter.hit()                       # 2 hits at t=1100
    clock.set(1299)
    print(f"{tag}t=1299 hits={counter.get_hits()} (the window is seconds 1000 to 1299)")
    clock.set(1300)
    print(f"{tag}t=1300 hits={counter.get_hits()} (a hit at exactly now-W is out)")

    for _ in range(10000):
        counter.hit()                       # burst inside one second
    print(f"{tag}t=1300 burst of 10000 hits={counter.get_hits()} stored={counter.stored_entries()}")

    clock.set(2000)                         # gap of 700 seconds, longer than W
    print(f"{tag}t=2000 after a long gap hits={counter.get_hits()}")
    counter.hit()                           # lands in the bucket still holding t=1100
    print(f"{tag}t=2000 one hit into a stale bucket hits={counter.get_hits()}")

    clock.set(1990)                         # the system clock steps back
    counter.hit()
    print(f"{tag}clock back at 1990 hits={counter.get_hits()} (time did not run backwards)")

    clock.set(3000)

    def worker() -> None:
        for _ in range(5000):
            counter.hit()

    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = [pool.submit(worker) for _ in range(8)]
        for future in futures:
            future.result()
    print(f"{tag}t=3000 8 threads x 5000 hits={counter.get_hits()} (expected 40000)")


if __name__ == "__main__":
    run_scenario(Strategy.EXACT_QUEUE)
    run_scenario(Strategy.BUCKETED)

    live = HitCounterFactory.create(Strategy.BUCKETED, 300, SystemClock())
    live.hit()
    live.hit()
    print(f"[SystemClock] two real hits={live.get_hits()}")
`;

export const content: ProblemContent = {
  slug: "108-hit-counter",
  quickCard: {
    kind: "lld",
    entities: [
      "HitCounter",
      "QueueHitCounter",
      "BucketHitCounter",
      "Bucket",
      "Clock",
      "MonotonicClock",
      "HitCounterFactory",
    ],
    patterns: [
      { pattern: "Strategy", where: "`QueueHitCounter` and `BucketHitCounter` both implement `HitCounter`, and `HitCounterFactory` picks one by `Strategy`." },
      { pattern: "Decorator", where: "`MonotonicClock` wraps the injected `Clock` and raises a backwards reading to the highest second seen." },
      { pattern: "Fine-grained locking", where: "Each `Bucket` guards its own second and count, so hits in different seconds never contend." },
    ],
    keyIdea: "Keep W buckets indexed by `second % W`, each storing the second it owns and a count. A bucket whose owner no longer matches is stale and is reset on the next hit, so memory stays fixed at W, `hit` is O(1) and `getHits` sums W buckets.",
    hazard: "Two threads can both see a stale bucket, reset it and lose a hit. `Bucket.add()` does the owner check, reset and increment atomically (per-bucket lock in Java and Python, one event-loop turn in TypeScript) and never rewinds a newer second.",
    extensions: [
      "Per-key counters in a concurrent map, evicting a key once a full window passes with no hits.",
      "Rolling rate limiter: allow a call while `getHits()` is under the limit, using an atomic check-and-hit to stay exact.",
      "Approximate counting at huge scale with sharded counters merged on read, or a Redis `INCR` per bucket with expiry.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Two threads hit the same stale bucket at the same second. Walk through why a hit cannot be lost.",
        answer: "A bucket still holds an older second and count. Without a guard, both threads see the old second, both reset the count to zero and both increment to one, so two hits become one. Bucket.add is synchronized, so the owner check, the reset and count++ run as one step on that bucket's monitor. The first thread resets and counts, and the second sees the matching second and just increments. Hits in different seconds use different Bucket objects, so they do not contend.",
        level: "senior",
      },
      {
        question: "What is the purpose of the second greater than hitSecond check in Bucket.add?",
        answer: "A thread can read the clock, get delayed longer than the window, and then call add after the bucket was reused for a newer second. Without the check, that thread would see second not equal to hitSecond and reset the bucket back to the old second, erasing live hits. With it, add returns without counting, because that hit is already outside the window. The cost is that a very late hit is silently dropped, which is correct for a sliding window.",
        level: "staff",
      },
      {
        question: "The system clock steps backwards by a minute. What does the counter do?",
        answer: "HitCounterFactory wraps the injected Clock in MonotonicClock, which keeps a high water mark in an AtomicLong and uses accumulateAndGet with Math.max. A reading behind the highest second seen is raised to it, so time never runs backwards. Without that, a hit at an older second could hit a newer bucket and be dropped, or a queue timestamp would be out of order and break the cutoff pops in QueueHitCounter.getHits. The cost is that real time after the step is ignored until it catches up.",
        level: "senior",
      },
      {
        question: "When would you choose QueueHitCounter over BucketHitCounter?",
        answer: "QueueHitCounter keeps one timestamp per hit, so it is exact to the second and could be extended to sub second windows, but memory grows with the hit rate and its three methods share one lock. BucketHitCounter keeps a fixed windowSeconds buckets, hit is O(1) and getHits is O(W). For a rate like thousands of hits per second, choose buckets. For a low rate or when you need the exact timestamps for audit, the queue is simpler. Both sit behind HitCounter so the factory decides.",
        level: "senior",
      },
      {
        question: "Add a rate limiter that allows a call only if getHits is below a limit. What goes wrong with the obvious code?",
        answer: "Calling getHits and then hit is a check then act across two calls, so many threads can all see 99 hits and all proceed past a limit of 100. BucketHitCounter.getHits is also not an atomic snapshot of the ring. I would add a tryHit(limit) method to HitCounter that checks and records under one guard. For the queue that is its single monitor. For buckets it needs a counter lock or an atomic total, which gives up some of the per bucket parallelism.",
        level: "staff",
      },
      {
        question: "You need a counter per user or per API key. What changes and what breaks at scale?",
        answer: "I would hold a ConcurrentHashMap from key to a BucketHitCounter, created with computeIfAbsent and sharing one Clock. Each counter allocates windowSeconds Bucket objects, so a million idle keys cost a lot of memory. Add eviction for keys with no hits for a full window. Across many servers the in memory ring undercounts, so the cost shifts to a shared store such as Redis, with one counter per bucket second and an expiry equal to the window.",
        level: "staff",
      },
      {
        question: "How do you test the window edge and the long gap deterministically?",
        answer: "ManualClock lets a test set the second directly, so no sleeping. Hit three times at 1000 and twice at 1100, set the clock to 1299 and assert 5, then set 1300 and assert 2, because a hit at exactly now minus W is out. Then jump to 2000 and assert 0 even though old buckets still hold counts, and hit once and assert 1. For the race, use an executor with many threads at one fixed second and assert the total equals the thread count times hits.",
        level: "senior",
      },
    ],
  },
  title: "Hit Counter",
  order: 108,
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
              <li><strong>Record Hits</strong>: <code>hit()</code> stamps the current second, read from an injected <code>Clock</code>, and counts one hit.</li>
              <li><strong>Count Recent Hits</strong>: <code>getHits()</code> returns how many hits fall in the last W seconds. W is fixed at construction and the examples use 300.</li>
              <li><strong>Two Implementations</strong>: an exact timestamp queue and a fixed-memory ring of per-second buckets sit behind one <code>HitCounter</code> interface and are chosen by a <code>Strategy</code>.</li>
              <li><strong>Thread Safety</strong>: many threads call <code>hit()</code> while others call <code>getHits()</code>, and no hit is lost or counted twice.</li>
              <li><strong>Deterministic Tests</strong>: time enters only through the <code>Clock</code>, so a test moves it by hand and gets the same answer every run.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Sub-Second Precision</strong>: the resolution is one second, so two hits inside the same second are indistinguishable.</li>
              <li><strong>No Per-Key Counters</strong>: one counter counts one stream. Keyed counters and the eviction of idle keys are an extension.</li>
              <li><strong>No Cross-Process Counting</strong>: the counter lives in one process. A fleet-wide count needs sharded counters or Redis, which the concurrency section describes.</li>
            </ul>
          </section>
          <section>
            <h3>Rules for the Edge Cases</h3>
            <p>These four rules are the answers an interviewer expects before any code is written, and both implementations follow all of them.</p>
            <ul>
              <li><strong>Window boundary</strong>: the window is the W seconds ending at now, so it covers seconds <code>now - W + 1</code> through <code>now</code>. A hit stamped exactly <code>now - W</code> is excluded. With W = 300 and now = 1300, a hit at second 1000 is out and a hit at second 1001 is in.</li>
              <li><strong>Many hits in one second</strong>: every hit lands in the same bucket and costs one increment, so a burst of 10,000 hits adds 10,000 to one counter. The queue instead stores 10,000 separate timestamps.</li>
              <li><strong>A gap longer than W</strong>: nothing needs cleaning. The queue evicts everything on the next read, and every bucket fails the owner check so it contributes zero until a later hit resets it.</li>
              <li><strong>Backwards or out-of-order time</strong>: the counter never lets time run backwards. <code>MonotonicClock</code> raises any reading behind the highest second seen to that second. A hit that was stamped before its bucket moved on to a newer second is dropped by <code>Bucket.add()</code>, because that second has already left the window.</li>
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
          <p>The factory builds one of two counters behind the <code>HitCounter</code> interface and wraps the supplied clock in a <code>MonotonicClock</code> first. The bucketed counter owns a ring of <code>Bucket</code> objects, and every class reads time only through <code>Clock</code>. Every field and method here mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Hit Counter  ·  UML Class Diagram
======================================================================================================

┌──────────────────────────────────────────────────────┐
│                  HitCounterFactory                   │            ┌──────────────────────────┐
├──────────────────────────────────────────────────────┤   reads    │          «enum»          │
│ + create(strategy, windowSeconds, clock): HitCounter │┄┄┄┄┄┄┄┄┄┄┄▶│         Strategy         │
│   «static»                                           │            ├──────────────────────────┤
└──────────────────────────────────────────────────────┘            │ EXACT_QUEUE              │
                                  ┊                                 │ BUCKETED                 │
                                  ┊  creates, wrapping the clock    └──────────────────────────┘
                                  ▼
                          ┌──────────────────────────────────────────┐
                          │               «interface»                │
                          │                HitCounter                │
                          ├──────────────────────────────────────────┤
                          │ + hit(): void                            │
                          │ + getHits(): long                        │
                          │ + storedEntries(): int                   │
                          └──────────────────────────────────────────┘
                                                △ implements
                       ┌┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┴┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┐
                       ┊                                                   ┊
                       ┊                                                   ┊
                       ┊                                                   ┊
┌────────────────────────────────────────────┐      ┌────────────────────────────────────────────┐
│              QueueHitCounter               │      │              BucketHitCounter              │
├────────────────────────────────────────────┤      ├────────────────────────────────────────────┤
│ - windowSeconds: int                       │      │ - windowSeconds: int                       │
│ - clock: Clock                             │      │ - clock: Clock                             │
│ - timestamps: Deque<Long>                  │      │ - buckets: Bucket[windowSeconds]           │
├────────────────────────────────────────────┤      ├────────────────────────────────────────────┤
│ + hit(): void  «sync»                      │      │ + hit(): void                              │
│ + getHits(): long  «sync»                  │      │ + getHits(): long                          │
│ + storedEntries(): int  «sync»             │      │ + storedEntries(): int                     │
└────────────────────────────────────────────┘      └────────────────────────────────────────────┘
                                                                           ◆
                                                                           │ owns W slots
                                                                           │
                                                    ┌────────────────────────────────────────────┐
                                                    │                   Bucket                   │
                                                    ├────────────────────────────────────────────┤
                                                    │ - second: long                             │
                                                    │ - count: long                              │
                                                    ├────────────────────────────────────────────┤
                                                    │ + add(hitSecond): void  «sync»             │
                                                    │ + liveCount(cutoff, now): long  «sync»     │
                                                    └────────────────────────────────────────────┘


                            ┌──────────────────────────────────────┐
                            │             «interface»              │
                            │                Clock                 │
                            ├──────────────────────────────────────┤
                            │ + nowSeconds(): long                 │
                            └──────────────────────────────────────┘
                                                △ implements
              ┌┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┼┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┐
              ┊                                 ┊                                   ┊
              ┊                                 ┊                                   ┊
┌──────────────────────────┐    ┌──────────────────────────────┐    ┌──────────────────────────────┐
│       SystemClock        │    │         ManualClock          │    │        MonotonicClock        │
├──────────────────────────┤    ├──────────────────────────────┤    ├──────────────────────────────┤
│ + nowSeconds(): long     │    │ - now: long                  │    │ - delegate: Clock            │
└──────────────────────────┘    │ + set(seconds): void         │    │ - highWater: long            │
                                │ + nowSeconds(): long         │    │ + nowSeconds(): long         │
                                └──────────────────────────────┘    └──────────────────────────────┘

  AHA: a Bucket stores the second it owns next to its count, so a slot left over from
  an older lap of the ring is recognised as stale and reset lazily on the next hit.
  No timer thread and no sweeper are needed, and memory stays fixed at W buckets.

  Legend:   ◆── composition / owns    △── implements    ┄▶ uses / creates
            «sync» guarded by the object's own lock (Java synchronized, Python Lock)
            Both counters hold a Clock field, so they read time only through that interface.
            TypeScript needs no lock because hit() and getHits() never await, and its queue
            keeps a head index so eviction avoids Array.shift.
            Python spells the methods get_hits, stored_entries, live_count and now_seconds.
`} />
          <ul>
            <li><strong>Strategy seam</strong>: callers hold a <code>HitCounter</code> and never learn which implementation sits behind it, so the queue and the ring are interchangeable.</li>
            <li><strong>Clock as a seam</strong>: <code>SystemClock</code> serves production, <code>ManualClock</code> serves tests, and <code>MonotonicClock</code> decorates either one to enforce the never-backwards rule in one place.</li>
            <li><strong>The slot owns its truth</strong>: because <code>Bucket</code> keeps its own second and count together, a stale slot is detected by the slot itself and no outside code coordinates the reset.</li>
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
            <li><strong>Strategy Pattern (Counting Algorithm)</strong>:
              <code>QueueHitCounter</code> and <code>BucketHitCounter</code> both implement <code>HitCounter</code>, so callers choose between exact and fixed-memory counting without changing a line of their own code.
            </li>
            <li><strong>Static Factory (Strategy Selection)</strong>:
              <code>HitCounterFactory.create</code> maps a <code>Strategy</code> value to a concrete counter, validates the window, and wraps the supplied clock in a <code>MonotonicClock</code>, so no caller can forget the never-backwards rule.
            </li>
            <li><strong>Decorator Pattern (Monotonic Time)</strong>:
              <code>MonotonicClock</code> implements <code>Clock</code> and holds another <code>Clock</code>, adding one behavior to any clock it wraps without that clock knowing.
            </li>
            <li><strong>Dependency Injection (Clock)</strong>:
              Counters receive a <code>Clock</code> through the constructor, which is what lets <code>ManualClock</code> replace <code>SystemClock</code> in tests and in the driver.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>Bucket</code> owns the stale-slot rule, <code>BucketHitCounter</code> owns ring indexing and summing, and the clock classes own time.
            </li>
            <li><strong>Open-Closed Principle (OCP)</strong>:
              A running-total counter would be one new class, one new <code>Strategy</code> value and one new case in the factory, with callers untouched.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Timestamp Queue Versus Bucketed Ring",
      icon: "∑",
      content: (
        <div className="stack-md">
          <h3>Baseline: a queue of timestamps</h3>
          <p>
            <code>hit()</code> appends the current second to a queue. <code>getHits()</code> pops timestamps from the head while they are at or before <code>now - W</code>, then returns the queue size. Each timestamp is pushed once and popped once, so both operations are amortized <code>O(1)</code>, and the answer is exact.
          </p>
          <p>
            The cost is memory. The queue holds one entry per hit in the window, so it is <code>O(n)</code> in the hit count. In this blueprint only <code>getHits()</code> evicts, so a counter that is written but rarely read grows without bound. Evicting inside <code>hit()</code> as well caps the queue at one window of hits, but a counter taking 100,000 hits per second with W = 300 still holds 30 million timestamps, which is 240 MB of raw 8-byte values before object overhead.
          </p>
          <h3>Optimized: a ring of W buckets (the aha moment)</h3>
          <p>
            Hits are counted per whole second, so one counter per second carries the same information as thousands of timestamps. Keep an array of W buckets. Second <code>s</code> maps to bucket <code>s mod W</code>, and each bucket stores the second it currently counts alongside a count. <code>hit()</code> finds the bucket, and if the stored second differs from <code>s</code> it resets the bucket to second <code>s</code> with a zero count, then increments. <code>getHits()</code> sums the counts of buckets whose second lies in <code>(now - W, now]</code>.
          </p>
          <p>
            Overwriting a bucket never discards a live hit. Seconds <code>s</code> and <code>s + W</code> cannot both be inside a window of W seconds, so the second a bucket is giving up has already expired. That is also why no timer thread is needed: a bucket nobody visits again is simply skipped by the owner check.
          </p>
          <h3>Worked trace with W = 5</h3>
          <ol>
            <li>Two hits at second 7 go to bucket 2 (7 mod 5), which now holds second 7 with count 2.</li>
            <li>One hit at second 9 goes to bucket 4, which holds second 9 with count 1.</li>
            <li>One hit at second 12 maps to bucket 2 again (12 mod 5). That bucket holds second 7, which differs from 12, so it resets to second 12 with count 1. The two old hits vanish, and they were already outside the window.</li>
            <li><code>getHits()</code> at second 12 uses the window <code>(7, 12]</code>. Bucket 2 (second 12) and bucket 4 (second 9) both qualify, so the answer is 2.</li>
          </ol>
          <h3>Variant: an O(1) running total</h3>
          <p>
            To make <code>getHits()</code> constant time, keep a running <code>total</code>. Each <code>hit()</code> adds one. Because buckets expire without any call, every operation first advances a swept-up-to second to <code>now</code>, subtracting the count of each bucket it passes. Every bucket is passed once per lap of the ring, so the sweep is amortized <code>O(1)</code> per elapsed second, and a gap longer than W is handled by clearing everything at once.
          </p>
          <p>
            The trade-off is concurrency. The total spans every bucket, so the sweep and the increment must be one critical section. Per-bucket locks stop being enough and a single lock serializes every hit. Choose the plain ring when hits are hot and reads are rare, and the running total when a dashboard polls the count far more often than hits arrive.
          </p>
          <ul>
            <li><strong>Queue</strong>: <code>hit</code> is O(1), <code>getHits</code> is amortized O(1), memory is O(n) hits in the window.</li>
            <li><strong>Ring</strong>: <code>hit</code> is O(1), <code>getHits</code> is O(W), memory is exactly W buckets whatever the hit rate.</li>
            <li><strong>Ring with running total</strong>: both operations are amortized O(1), memory is W buckets, and one lock guards the whole ring.</li>
            <li><strong>Accuracy</strong>: with one-second buckets the ring and the queue return identical answers, which the driver prints for both. Wider buckets would save slots but blur the window edge by up to one bucket of hits.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>1. Recording a Hit (Bucketed Counter)</h3>
          <ol>
            <li>The caller invokes <code>hit()</code>. The counter reads <code>now</code> from its clock, which is a <code>MonotonicClock</code> and so is never behind an earlier reading.</li>
            <li>It picks the bucket at index <code>now mod W</code>.
              <ol type="a">
                <li>Acquire that bucket's lock.</li>
                <li>If the bucket's second is greater than <code>now</code>, the hit is late and the bucket has already moved on. Release the lock and drop the hit.</li>
                <li>If the bucket's second differs from <code>now</code>, the bucket is stale. Set its second to <code>now</code> and its count to zero.</li>
                <li>Increment the count and release the lock.</li>
              </ol>
            </li>
          </ol>
          <h3>2. Counting Hits</h3>
          <ol>
            <li>The caller invokes <code>getHits()</code>. The bucketed counter reads <code>now</code> and computes <code>cutoff = now - W</code>.</li>
            <li>For each bucket, it takes that bucket's lock briefly and reads its second and count together. The count joins the total only when <code>cutoff &lt; second &lt;= now</code>.</li>
            <li>It returns the total. The queue counter instead takes its single lock, pops head timestamps that are at or before the cutoff, and returns the remaining size.</li>
          </ol>
          <h3>3. Failure and Edge Paths</h3>
          <ol>
            <li>A window of zero or less is rejected by <code>HitCounterFactory.create</code> before any counter exists.</li>
            <li>When the system clock steps backwards, <code>MonotonicClock</code> keeps returning the highest second seen, so hits are stamped with that second and nothing is dropped or counted in the past.</li>
            <li>After a gap longer than W, <code>getHits()</code> returns zero because every bucket fails the owner check. The next hit into a bucket that still holds an old second resets it, so the old count never leaks into the new window.</li>
            <li>A burst inside one second takes the same path as a single hit, repeated, and the bucketed counter stores one bucket however large the burst.</li>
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
          <h3>Shared State and Who Touches It</h3>
          <p>
            The queue counter shares one deque, touched by <code>hit()</code>, <code>getHits()</code> and <code>storedEntries()</code>. The bucketed counter shares many small pairs instead, the second and count inside each <code>Bucket</code>, written by <code>Bucket.add()</code> and read by <code>Bucket.liveCount()</code>. Every clock read also touches the high-water mark inside <code>MonotonicClock</code>.
          </p>
          <h3>The Races</h3>
          <ul>
            <li><strong>Lazy reset is a check-then-act</strong>: a bucket holds second 7 with count 40, and W = 5 sends second 12 to the same bucket. Threads A and B both hit at second 12 and both read the old second, so both decide to reset. A zeroes the count and increments it to 1, then B zeroes it again and increments to 1. Two hits are recorded as one. A reader running between the two writes of a reset can also see the new second beside the old count and report 40 phantom hits, so the second and the count must change together.</li>
            <li><strong>A stale writer can rewind a bucket</strong>: thread A reads second 100 and is descheduled for longer than W seconds. The bucket has since been reused for second 100 plus W. If A then wrote its hit, it would reset the bucket back to second 100 and erase live hits. The <code>second &gt; hitSecond</code> check drops A's hit instead.</li>
            <li><strong>The sum is not a snapshot</strong>: <code>getHits()</code> reads the W buckets one at a time while hits keep arriving, so it may include or miss hits that land during the scan. Each bucket is still read as a consistent pair.</li>
            <li><strong>The high-water mark races</strong>: two threads can both try to raise it. Losing an update would let time slip backwards for one caller.</li>
          </ul>
          <h3>The Guard Used and Where</h3>
          <p>
            In Java, <code>Bucket.add()</code> and <code>Bucket.liveCount()</code> are <code>synchronized</code>, so the owner check, the reset and the increment form one critical section on that bucket's own monitor. A hit touches exactly one bucket, so writers collide only when they hit the same second. <code>QueueHitCounter</code> synchronizes all three of its methods on one monitor because every operation touches the shared head and tail, and it reads the clock inside that lock so appended timestamps stay sorted. <code>MonotonicClock</code> raises its high-water mark with <code>AtomicLong.accumulateAndGet</code> and <code>Math::max</code>, which is a retried compare-and-set loop.
          </p>
          <p>
            Python follows the same shape with a <code>threading.Lock</code> per <code>Bucket</code>, one lock in <code>QueueHitCounter</code> and one in <code>MonotonicClock</code>. The global interpreter lock does not help here, because the check, the reset and the increment span several bytecodes and a thread switch can land between them. TypeScript needs no lock. <code>hit()</code> and <code>getHits()</code> never await, so the event loop runs each call to completion and the check-then-reset cannot interleave. The driver yields every 500 hits so that its eight tasks interleave, and the total stays exact.
          </p>
          <h3>Why LongAdder Alone Is Not Enough</h3>
          <p>
            <code>LongAdder</code> makes the increment scale under heavy contention, but the hazard here is the pair of owner and count. Resetting a bucket means &ldquo;if the owner is stale, set the owner and zero the count, then add&rdquo;, and a <code>LongAdder</code> offers no way to do that atomically. Its <code>reset()</code> is documented as effective only when no updates are in flight, so a reset that races an increment can erase it. A lock-free design needs one word that carries both values. Pack the second and the count into a single <code>AtomicLong</code>, then loop. Read the cell. If its second is newer, drop the hit. Otherwise compute the cell plus one for the same second, or a fresh pack of the new second and a count of 1 for a stale cell, and apply it with <code>compareAndSet</code>, retrying on failure. Readers then see a matching pair with one read. The price is a bounded count field and a more delicate loop, which is why the blueprint uses a plain lock.
          </p>
          <h3>What the Blueprint Does Not Guard</h3>
          <ul>
            <li><strong>One hot bucket</strong>: all hits in the current second share a bucket, so a single very hot counter contends on one lock. Striped counters or the packed compare-and-set version are the next step.</li>
            <li><strong>Limiter check-then-act</strong>: building <code>if (getHits() &lt; limit) hit()</code> is racy, because two callers can both see the last free slot and both proceed. A rolling rate limiter needs an atomic try-acquire that checks and increments under one guard, which is the territory of the <Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> problem.</li>
            <li><strong>Durability</strong>: counts live in memory, so a restart empties the window.</li>
          </ul>
          <h3>Going Distributed</h3>
          <p>
            Two designs scale the count past one process. With sharded counters, each node keeps its own ring, and the fleet-wide answer is the sum of the node counts, collected on read or pushed to an aggregator, as in the <Link prefetch={false} href="/machine-coding/problems/74-like-count-sharded" className="content-internal-link">Like Count System (Sharded)</Link> problem. The answer lags by the collection interval, and clock skew between nodes blurs the window edge by about the skew. With Redis, a hit runs <code>INCR</code> on a key named for the second, then <code>EXPIRE</code> on the same key inside a Lua script or a <code>MULTI</code> and <code>EXEC</code> transaction, so a crash cannot leave a key without an expiry. Expiry replaces the lazy reset, and <code>INCR</code> is atomic on the server, so there is no lost update to guard against. <code>getHits()</code> then reads exactly the W keys in the window with one <code>MGET</code> and sums them, so expiry only reclaims memory and never decides the window.
          </p>
          <h3>A Test That Exposes a Broken Guard</h3>
          <p>
            Run many rounds against a bucketed counter with W = 5. In each round, hit once at second 7 so the bucket owns an old second, move the manual clock to second 12, then release sixteen threads together from a barrier so each calls <code>hit()</code> once, and assert that <code>getHits()</code> returns 16. Without the per-bucket lock, some rounds return fewer because one thread's reset erases another's increment. A second, deterministic test calls <code>add(112)</code> and then <code>add(107)</code> on one bucket, which share a slot when W = 5, and asserts that the count of second 112 is still 1.
          </p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Clean reference designs showing the injectable clock, the exact queue, the bucketed ring with its lazily reset buckets, and the per-bucket guard in Java, TypeScript, and Python. Each driver runs the same scenario against both strategies and prints matching answers, then proves the guard with eight concurrent writers.</p>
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
          <p>The hit counter is the smallest useful sliding window: count events in the recent past with bounded memory and no lost updates. The same trade between exact timestamps and bucketed counts recurs wherever a system measures a rate.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> keeps a sliding window log of request timestamps, which matches the queue baseline here, and a bucketed ring is the memory-bounded alternative for a rolling limiter.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/74-like-count-sharded" className="content-internal-link">Like Count System (Sharded)</Link> splits a hot counter into shards that are summed on read, which is the distributed answer to a hot bucket.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/75-metrics-aggregator" className="content-internal-link">Metrics Aggregator</Link> groups samples into time buckets at several resolutions and merges them, the same time-bucketing idea at coarser grain.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/72-live-reactions" className="content-internal-link">Live Reactions System</Link> resets its shard counters with an atomic get-and-set, a different answer to the lost-update question this problem solves with a lock.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/38-circuit-breaker" className="content-internal-link">Circuit Breaker</Link> judges health from a sliding window of recent outcomes, and a time-based ring like this one gives it a failure rate over the last W seconds.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy Pattern</Link> lets the queue and the bucketed ring stand behind one <code>HitCounter</code> interface.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/factory" className="content-internal-link">Factory Pattern</Link> explains how <code>HitCounterFactory</code> picks the implementation and hides the clock wrapping.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/decorator" className="content-internal-link">Decorator Pattern</Link> describes how <code>MonotonicClock</code> adds the never-backwards rule to any clock.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/dependencyinversion" className="content-internal-link">Dependency Inversion Principle (DIP)</Link> is why counters depend on the <code>Clock</code> interface and tests can swap in a manual clock.</li>
          </ul>
          <h3>Core Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns for Interview Systems</Link> covers the atomic counters and sliding window limiters that the distributed version of this counter relies on.</li>
            <li><Link prefetch={false} href="/system-design/core-concepts/33-time-series-and-metrics-storage" className="content-internal-link">Time-Series &amp; Metrics Storage</Link> shows how counters are bucketed by time and rolled up for long retention.</li>
          </ul>
        </div>
      ),
    },
  ],
};
