import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "API Rate Limiter";
export const summary = "Design a thread-safe API rate limiter supporting multiple algorithms (token bucket, sliding window) configurable per client, with fail-open and fail-closed modes.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Token Bucket, Sliding Window";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.ReentrantLock;

interface RateLimiter {
    boolean allow();
}

class TokenBucketLimiter implements RateLimiter {
    private final double capacity;
    private final double refillRateMs; // tokens per millisecond
    private double tokens;
    private long lastRefillTime;
    private final ReentrantLock lock = new ReentrantLock();

    public TokenBucketLimiter(double capacity, double refillRatePerSecond) {
        this.capacity = capacity;
        this.refillRateMs = refillRatePerSecond / 1000.0;
        this.tokens = capacity;
        this.lastRefillTime = System.currentTimeMillis();
    }

    @Override
    public boolean allow() {
        lock.lock();
        try {
            refill();
            if (tokens >= 1.0) {
                tokens -= 1.0;
                return true;
            }
            return false;
        } finally {
            lock.unlock();
        }
    }

    private void refill() {
        long now = System.currentTimeMillis();
        double added = (now - lastRefillTime) * refillRateMs;
        if (added > 0.0) {
            tokens = Math.min(capacity, tokens + added);
            lastRefillTime = now;
        }
    }
}

class SlidingWindowLogLimiter implements RateLimiter {
    private final int limit;
    private final long windowSizeMs;
    private final List<Long> requestLog = new ArrayList<>();
    private final ReentrantLock lock = new ReentrantLock();

    public SlidingWindowLogLimiter(int limit, long windowSizeMs) {
        this.limit = limit;
        this.windowSizeMs = windowSizeMs;
    }

    @Override
    public boolean allow() {
        lock.lock();
        try {
            long now = System.currentTimeMillis();
            long boundary = now - windowSizeMs;

            // Evict expired timestamps
            requestLog.removeIf(t -> t < boundary);

            if (requestLog.size() < limit) {
                requestLog.add(now);
                return true;
            }
            return false;
        } finally {
            lock.unlock();
        }
    }
}

class LeakyBucketLimiter implements RateLimiter {
    private final double capacity;
    private final double leakRateMs; // water units per millisecond
    private double waterLevel = 0.0;
    private long lastLeakTime;
    private final ReentrantLock lock = new ReentrantLock();

    public LeakyBucketLimiter(double capacity, double leakRatePerSecond) {
        this.capacity = capacity;
        this.leakRateMs = leakRatePerSecond / 1000.0;
        this.lastLeakTime = System.currentTimeMillis();
    }

    @Override
    public boolean allow() {
        lock.lock();
        try {
            leak();
            if (waterLevel + 1.0 <= capacity) {
                waterLevel += 1.0;
                return true;
            }
            return false;
        } finally {
            lock.unlock();
        }
    }

    private void leak() {
        long now = System.currentTimeMillis();
        double leaked = (now - lastLeakTime) * leakRateMs;
        if (leaked > 0.0) {
            waterLevel = Math.max(0.0, waterLevel - leaked);
            lastLeakTime = now;
        }
    }
}

class RateLimiterService {
    private final Map<String, RateLimiter> limiters = new ConcurrentHashMap<>();
    private volatile boolean failOpen = true;

    public void setFailOpen(boolean failOpen) {
        this.failOpen = failOpen;
    }

    public void registerClient(String clientId, String type, double limit, double rate) {
        if ("token_bucket".equalsIgnoreCase(type)) {
            limiters.put(clientId, new TokenBucketLimiter(limit, rate));
        } else if ("sliding_window".equalsIgnoreCase(type)) {
            limiters.put(clientId, new SlidingWindowLogLimiter((int)limit, (long)rate));
        } else if ("leaky_bucket".equalsIgnoreCase(type)) {
            limiters.put(clientId, new LeakyBucketLimiter(limit, rate));
        } else {
            throw new IllegalArgumentException("Unknown limiter type: " + type);
        }
    }

    public boolean isAllowed(String clientId) {
        RateLimiter limiter = limiters.get(clientId);
        if (limiter == null) {
            return failOpen; // Fail-open configuration preservation
        }
        return limiter.allow();
    }
}

// ─── DRIVER CLASS ──────────────────────────────────────────────────────────
public class RateLimiterDriver {
    public static void main(String[] args) throws Exception {
        System.out.println("=== API RATE LIMITER DRIVER SIMULATION ===");
        RateLimiterService service = new RateLimiterService();

        // Register client A: Token Bucket (Capacity 2, refill rate 1 per second)
        service.registerClient("ClientA", "token_bucket", 2.0, 1.0);
        // Register client B: Sliding Window Log (Limit 2, window size 1 second)
        service.registerClient("ClientB", "sliding_window", 2.0, 1000.0);

        System.out.println("\\n--- ClientA (Token Bucket) Burst test ---");
        System.out.println("Req 1: " + (service.isAllowed("ClientA") ? "ALLOWED" : "BLOCKED"));
        System.out.println("Req 2: " + (service.isAllowed("ClientA") ? "ALLOWED" : "BLOCKED"));
        System.out.println("Req 3: " + (service.isAllowed("ClientA") ? "ALLOWED" : "BLOCKED")); // should block

        System.out.println("Waiting 1.1 seconds for refill...");
        Thread.sleep(1100);
        System.out.println("Req 4 (after wait): " + (service.isAllowed("ClientA") ? "ALLOWED" : "BLOCKED")); // allowed

        System.out.println("\\n--- ClientB (Sliding Window) test ---");
        System.out.println("Req 1: " + (service.isAllowed("ClientB") ? "ALLOWED" : "BLOCKED"));
        System.out.println("Req 2: " + (service.isAllowed("ClientB") ? "ALLOWED" : "BLOCKED"));
        System.out.println("Req 3: " + (service.isAllowed("ClientB") ? "ALLOWED" : "BLOCKED")); // should block

        System.out.println("\\n--- Fail-Safe Mode Preservation test ---");
        System.out.println("Unregistered client request (Fail-Open): " + (service.isAllowed("ClientUnknown") ? "ALLOWED" : "BLOCKED"));
        service.setFailOpen(false);
        System.out.println("Unregistered client request (Fail-Closed): " + (service.isAllowed("ClientUnknown") ? "ALLOWED" : "BLOCKED"));
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export interface RateLimiter {
  allow(): boolean;
}

export class TokenBucketLimiter implements RateLimiter {
  private tokens: number;
  private lastRefillTime: number;

  constructor(
    private readonly capacity: number,
    private readonly refillRatePerSecond: number
  ) {
    this.tokens = capacity;
    this.lastRefillTime = Date.now();
  }

  public allow(): boolean {
    this.refill();
    if (this.tokens >= 1.0) {
      this.tokens -= 1.0;
      return true;
    }
    return false;
  }

  private refill(): void {
    const now = Date.now();
    const refillRateMs = this.refillRatePerSecond / 1000.0;
    const added = (now - this.lastRefillTime) * refillRateMs;
    if (added > 0.0) {
      this.tokens = Math.min(this.capacity, this.tokens + added);
      this.lastRefillTime = now;
    }
  }
}

export class SlidingWindowLogLimiter implements RateLimiter {
  private requestLog: number[] = [];

  constructor(
    private readonly limit: number,
    private readonly windowSizeMs: number
  ) {}

  public allow(): boolean {
    const now = Date.now();
    const boundary = now - this.windowSizeMs;

    // Evict expired timestamps
    this.requestLog = this.requestLog.filter((t) => t >= boundary);

    if (this.requestLog.length < this.limit) {
      this.requestLog.push(now);
      return true;
    }
    return false;
  }
}

export class LeakyBucketLimiter implements RateLimiter {
  private waterLevel = 0.0;
  private lastLeakTime: number;

  constructor(
    private readonly capacity: number,
    private readonly leakRatePerSecond: number
  ) {
    this.lastLeakTime = Date.now();
  }

  public allow(): boolean {
    this.leak();
    if (this.waterLevel + 1.0 <= this.capacity) {
      this.waterLevel += 1.0;
      return true;
    }
    return false;
  }

  private leak(): void {
    const now = Date.now();
    const leaked = (now - this.lastLeakTime) * (this.leakRatePerSecond / 1000.0);
    if (leaked > 0.0) {
      this.waterLevel = Math.max(0.0, this.waterLevel - leaked);
      this.lastLeakTime = now;
    }
  }
}

export class RateLimiterService {
  private limiters: Map<string, RateLimiter> = new Map();
  private failOpen = true;

  public setFailOpen(value: boolean): void {
    this.failOpen = value;
  }

  public registerClient(
    clientId: string,
    type: "token_bucket" | "sliding_window" | "leaky_bucket",
    limit: number,
    rate: number
  ): void {
    if (type === "token_bucket") {
      this.limiters.set(clientId, new TokenBucketLimiter(limit, rate));
    } else if (type === "sliding_window") {
      this.limiters.set(clientId, new SlidingWindowLogLimiter(limit, rate));
    } else if (type === "leaky_bucket") {
      this.limiters.set(clientId, new LeakyBucketLimiter(limit, rate));
    } else {
      throw new Error("Unknown limiter type: " + type);
    }
  }

  public isAllowed(clientId: string): boolean {
    const limiter = this.limiters.get(clientId);
    if (!limiter) {
      return this.failOpen;
    }
    return limiter.allow();
  }
}

// ─── DRIVER EXECUTION ───────────────────────────────────────────────────────
export function runDriver(): void {
  console.log("=== API RATE LIMITER DRIVER ===");
  const service = new RateLimiterService();
  service.registerClient("ClientA", "token_bucket", 2, 1); // 2 capacity, 1/sec refill

  console.log("Burst req 1:", service.isAllowed("ClientA") ? "ALLOWED" : "BLOCKED");
  console.log("Burst req 2:", service.isAllowed("ClientA") ? "ALLOWED" : "BLOCKED");
  console.log("Burst req 3:", service.isAllowed("ClientA") ? "ALLOWED" : "BLOCKED"); // should block

  setTimeout(() => {
    console.log("Req after 1.2 seconds:", service.isAllowed("ClientA") ? "ALLOWED" : "BLOCKED"); // allowed
  }, 1200);
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import time
import threading

class RateLimiter:
    def allow(self) -> bool:
        pass

class TokenBucketLimiter(RateLimiter):
    def __init__(self, capacity: float, refill_rate_per_sec: float):
        self.capacity = capacity
        self.refill_rate_ms = refill_rate_per_sec / 1000.0
        self.tokens = capacity
        self.last_refill_time = time.time() * 1000
        self.lock = threading.Lock()

    def allow(self) -> bool:
        with self.lock:
            self._refill()
            if self.tokens >= 1.0:
                self.tokens -= 1.0
                return True
            return False

    def _refill(self):
        now = time.time() * 1000
        added = (now - self.last_refill_time) * self.refill_rate_ms
        if added > 0.0:
            self.tokens = min(self.capacity, self.tokens + added)
            self.last_refill_time = now

class SlidingWindowLogLimiter(RateLimiter):
    def __init__(self, limit: int, window_size_ms: int):
        self.limit = limit
        self.window_size_ms = window_size_ms
        self.request_log = []
        self.lock = threading.Lock()

    def allow(self) -> bool:
        with self.lock:
            now = time.time() * 1000
            boundary = now - self.window_size_ms

            # Evict stale timestamps
            self.request_log = [t for t in self.request_log if t >= boundary]

            if len(self.request_log) < self.limit:
                self.request_log.append(now)
                return True
            return False

class LeakyBucketLimiter(RateLimiter):
    def __init__(self, capacity: float, leak_rate_per_sec: float):
        self.capacity = capacity
        self.leak_rate_ms = leak_rate_per_sec / 1000.0
        self.water_level = 0.0
        self.last_leak_time = time.time() * 1000
        self.lock = threading.Lock()

    def allow(self) -> bool:
        with self.lock:
            self._leak()
            if self.water_level + 1.0 <= self.capacity:
                self.water_level += 1.0
                return True
            return False

    def _leak(self):
        now = time.time() * 1000
        leaked = (now - self.last_leak_time) * self.leak_rate_ms
        if leaked > 0.0:
            self.water_level = max(0.0, self.water_level - leaked)
            self.last_leak_time = now

class RateLimiterService:
    def __init__(self):
        self.limiters = {}
        self.fail_open = True
        self.lock = threading.Lock()

    def set_fail_open(self, value: bool):
        self.fail_open = value

    def register_client(self, client_id: str, limiter_type: str, limit: float, rate: float):
        with self.lock:
            if limiter_type == "token_bucket":
                self.limiters[client_id] = TokenBucketLimiter(limit, rate)
            elif limiter_type == "sliding_window":
                self.limiters[client_id] = SlidingWindowLogLimiter(int(limit), int(rate))
            elif limiter_type == "leaky_bucket":
                self.limiters[client_id] = LeakyBucketLimiter(limit, rate)
            else:
                raise ValueError(f"Unknown limiter type: {limiter_type}")

    def is_allowed(self, client_id: str) -> bool:
        limiter = self.limiters.get(client_id)
        if not limiter:
            return self.fail_open
        return limiter.allow()

if __name__ == "__main__":
    print("=== RUNNING API RATE LIMITER PYTHON DRIVER ===")
    service = RateLimiterService()
    service.register_client("ClientA", "token_bucket", 2.0, 1.0)

    print(f"Req 1: {'ALLOWED' if service.is_allowed('ClientA') else 'BLOCKED'}")
    print(f"Req 2: {'ALLOWED' if service.is_allowed('ClientA') else 'BLOCKED'}")
    print(f"Req 3: {'ALLOWED' if service.is_allowed('ClientA') else 'BLOCKED'}")

    print("Waiting 1.2s...")
    time.sleep(1.2)
    print(f"Req 4: {'ALLOWED' if service.is_allowed('ClientA') else 'BLOCKED'}")
`;

export const content: ProblemContent = {
  slug: "08-api-rate-limiter",
  quickCard: {
    kind: "lld",
    entities: [
      "RateLimiterService",
      "RateLimiter",
      "TokenBucketLimiter",
      "SlidingWindowLogLimiter",
      "LeakyBucketLimiter",
    ],
    patterns: [
      { pattern: "Strategy", where: "All three limiters implement `RateLimiter.allow()`, so the service never branches on algorithm per request." },
      { pattern: "Lazy evaluation", where: "Tokens and water level are recomputed from elapsed time on each call, so no refill timer threads exist." },
    ],
    keyIdea: "Refill lazily. Each call adds `elapsed * refillRatePerMs` tokens capped at capacity, so bursts pass while the long-run average holds and nothing runs in the background. `RateLimiterService` maps each client to one limiter.",
    hazard: "Concurrent requests from one client both spending the last token. Each limiter wraps refill and decrement in its own `ReentrantLock`, so one client serialises without blocking others, and the map is a `ConcurrentHashMap`.",
    extensions: [
      "Cut sliding window log memory with a counting approximation as one more `RateLimiter` implementation.",
      "Layer limits per endpoint by registering several limiters for a client and requiring all of them to allow.",
      "Run across many servers by moving each client's counters into a shared store with an atomic check and decrement.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Two threads from the same client both see one token left. How does the code stop both from passing?",
        answer: "TokenBucketLimiter.allow() takes its own ReentrantLock, then runs refill() and the tokens >= 1.0 check and the decrement inside that one critical section. The second thread waits, then sees tokens below 1.0 and gets false. The lock is per limiter, so other clients never wait. The cost is that one very hot client serialises on a single lock, which is fine because the work inside is a few arithmetic operations.",
        level: "senior",
      },
      {
        question: "Product wants a limit per endpoint as well as per client. What do you change?",
        answer: "RateLimiterService maps a client id to exactly one RateLimiter, so I would change the key to clientId plus endpoint, or map each client to a list of limiters and require all of them to allow. The list version has a flaw. If the first limiter spends a token and the second rejects, the first token is lost. I would check cheaply first or accept the small leak. The limiter classes themselves stay untouched.",
        level: "senior",
      },
      {
        question: "How would you test the token refill deterministically? The blueprint calls System.currentTimeMillis directly.",
        answer: "That is the weak spot. TokenBucketLimiter.refill() and LeakyBucketLimiter.leak() read the wall clock, so tests must sleep, as the driver does with Thread.sleep(1100). I would inject a LongSupplier or Clock through each constructor and have RateLimiterService pass one down. A fake clock then jumps forward exactly 1000 ms and the test asserts one token returned. A side benefit is that clock jumps backwards can be simulated too.",
        level: "senior",
      },
      {
        question: "Why is the lazy refill in TokenBucketLimiter better than a timer thread that adds tokens?",
        answer: "A timer needs one scheduled task per client or a sweep over all of them, and it has to take the same lock as allow(). With lazy refill, refill() computes elapsed times refillRateMs and adds it, capped at capacity, only when a request arrives. Idle clients cost nothing and there are no background threads to shut down. The tradeoff is that tokens is only correct right after a call, so a monitoring read of it would be stale.",
        level: "senior",
      },
      {
        question: "SlidingWindowLogLimiter is exact but you expect 10x the traffic. What breaks and what do you do?",
        answer: "The requestLog is an ArrayList of Long timestamps, and removeIf scans the whole list on every allow() while holding the lock. At a high limit the memory and the scan time both grow with the limit, and the lock hold time grows with them. I would add a counting approximation as another RateLimiter implementation, such as two fixed windows weighted by overlap. It accepts a small error in exchange for constant memory, and the service code does not change.",
        level: "staff",
      },
      {
        question: "The service now runs on many API servers. What fails and how do you redesign?",
        answer: "Every limiter lives in one JVM, so N servers each allow the full limit and the real limit becomes N times larger. The ReentrantLock cannot help across processes. I would put the counters in a shared store and run refill, check and decrement as one atomic script, then have a new RateLimiter implementation call it. The failure mode is store outage, and the existing failOpen flag then decides whether to admit or reject. The cost is a network hop on every request.",
        level: "staff",
      },
      {
        question: "registerClient is called again for a client that already has a limiter. What happens, and is it a problem?",
        answer: "It calls limiters.put with a brand new limiter, so the old tokens, water level or request log are thrown away. A client who just exhausted their bucket gets a full one back, and a burst in flight may hit either object. That is acceptable for first time setup but wrong for live config changes. I would use computeIfAbsent for registration and add a separate update path that carries the current state across, or accept a short grace burst on purpose.",
        level: "staff",
      },
      {
        question: "Why a Strategy interface for the three algorithms and not one class with a mode switch?",
        answer: "The three limiters hold different state, such as tokens, a timestamp list or a water level, and they have different cost profiles. A mode switch would force all that state into one class and add an if branch on every request. With RateLimiter.allow(), adding a fourth algorithm means one new class. The cost is a small type string switch left in registerClient, which is a good place for a factory later if the list grows.",
        level: "staff",
      },
    ],
  },
  title: "API Rate Limiter",
  order: 8,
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
              <li><strong>Pluggable Algorithms</strong>: Supports dynamic strategies including Token Bucket, Leaky Bucket, and Sliding Window Log configurations.</li>
              <li><strong>Lazy Evaluation Math</strong>: Refills and leaks are calculated on-the-fly dynamically on arrival of requests, preventing background resource hogging.</li>
              <li><strong>Fail-Safe Modes</strong>: Preservation parameters that offer swappable fail-open and fail-closed rules on unregistered client lookups.</li>
              <li><strong>Fine-Grained Thread Safety</strong>: Direct mutex locking on rate-limiter objects to prevent race conditions during heavy concurrent spikes.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Distributed Cache Integration</strong>: All limit state structures are localized in-memory. Out-of-scope to coordinate network transactions.</li>
              <li><strong>No Client IP Geolocation Parsing</strong>: Client unique identity mapping is managed upstream by API gateways.</li>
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
          <p>The service maps each client to a limiter and routes every request through the shared <code>RateLimiter</code> interface, so the three algorithms are interchangeable. Each concrete limiter owns its own counters and a lock that serialises checks for that one client. The diagram shows the Java fields, and the TypeScript blueprint omits the locks because it runs on one thread.</p>
          <AsciiDiagram diagram={`
API Rate Limiter  ·  UML Class Diagram
============================================================================================

                              ┌──────────────────────────────────────────┐
                              │            RateLimiterService            │
                              ├──────────────────────────────────────────┤
                              │ - limiters: Map<String, RateLimiter>     │
                              │ - failOpen: boolean                      │
                              ├──────────────────────────────────────────┤
                              │ + registerClient(id, type, limit, rate)  │
                              │ + isAllowed(id): bool                    │
                              │ + setFailOpen(b): void                   │
                              └──────────────────────────────────────────┘
                                                   ◆
                                                   │  maps clientId to limiter
                                          ┌──────────────────┐
                                          │   «interface»    │
                                          │   RateLimiter    │
                                          ├──────────────────┤
                                          │ + allow(): bool  │
                                          └────────△─────────┘
                                                   ┊
                                                   ┊
                                      implements   ┊  (Strategy pattern)
                                                   ┊
                ┌──────────────────────────────────┼───────────────────────────────────┐
                ┊                                  ┊                                   ┊
  ┌─────────────┴────────────┐        ┌────────────┴──────────────┐        ┌───────────┴──────────────┐
  │    TokenBucketLimiter    │        │  SlidingWindowLogLimiter  │        │    LeakyBucketLimiter    │
  ├──────────────────────────┤        ├───────────────────────────┤        ├──────────────────────────┤
  │ - capacity: double       │        │ - limit: int              │        │ - capacity: double       │
  │ - refillRateMs: double   │        │ - windowSizeMs: long      │        │ - leakRateMs: double     │
  │ - tokens: double         │        │ - requestLog: List<Long>  │        │ - waterLevel: double     │
  │ - lastRefillTime: long   │        │ - lock: ReentrantLock     │        │ - lastLeakTime: long     │
  │ - lock: ReentrantLock    │        ├───────────────────────────┤        │ - lock: ReentrantLock    │
  ├──────────────────────────┤        │ + allow(): bool  «sync»   │        ├──────────────────────────┤
  │ + allow(): bool  «sync»  │        └───────────────────────────┘        │ + allow(): bool  «sync»  │
  │ - refill(): void         │                                             │ - leak(): void           │
  └──────────────────────────┘                                             └──────────────────────────┘

  AHA: isAllowed() routes to one RateLimiter via allow(); token bucket refills
  lazily (elapsed × rate, capped) so bursts pass but the average holds. Sliding
  window log is exact but memory-heavy; leaky bucket enforces a smooth outflow.

  Legend:   ◆── maps / owns    △── implements interface
`} />
          <ul>
            <li><strong>Polymorphic limiters</strong>: token bucket, sliding window log, and leaky bucket all implement <code>allow()</code>, so the service never branches on algorithm at request time.</li>
            <li><strong>Per-client locking</strong>: each limiter carries its own <code>ReentrantLock</code>, so one noisy client&rsquo;s contention never blocks another&rsquo;s requests.</li>
            <li><strong>Fail-safe fallback</strong>: the service decides fail-open or fail-closed for unregistered clients, keeping that policy out of the algorithms.</li>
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
            <li><strong>Strategy Pattern (Limiting Policies)</strong>:
              By implementing swappable strategies (Token Bucket, Sliding Window Log, Leaky Bucket) conforming to a common contract, the system is fully Open-Closed compliant.
            </li>
            <li><strong>Lazy Evaluation Pattern (Resource Protection)</strong>:
              State computations (refilling buckets and leaking water levels) happen on-demand on incoming requests, avoiding thread pool timers.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              Each concrete limiter class is only responsible for calculating its algorithmic metrics. The service is responsible for mapping client IDs and failover behavior.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Token Bucket, Sliding Window & Leaky Bucket",
      icon: "∑",
      content: (
        <div className="stack-md">
          <h3>Token bucket: allow bursts, cap the average</h3>
          <p>
            A bucket holds up to a fixed number of tokens and refills at a steady rate. Each request removes one token, and a request with no token to take is rejected. Because a full bucket lets several requests through at once, this method tolerates short bursts while still holding the long-run rate to the refill speed, which is why it is the most common choice for public APIs.
          </p>
          <p>
            The refill is computed lazily. Instead of a background timer dripping tokens, each request multiplies the elapsed time since the last check by the refill rate and adds that many tokens, capped at capacity. This removes all timer threads and makes the limiter cheap and exact.
          </p>
          <h3>Sliding window log: precise but memory heavy</h3>
          <p>
            The sliding window log keeps a timestamp for every recent request. On each call it drops timestamps older than the window and admits the request only if the remaining count is under the limit. This is the most accurate method because it counts exactly the requests in the trailing window, but its memory grows with traffic, so very high rates favour the token bucket or a counting approximation.
          </p>
          <h3>Leaky bucket: smooth the output</h3>
          <p>
            The leaky bucket models a queue that drains at a constant rate. Each request adds a unit of water, which leaks away over time, and a request that would overflow the bucket is dropped. Where the token bucket permits bursts, the leaky bucket enforces a steady outflow, which suits downstream systems that need an even load.
          </p>
          <ul>
            <li><strong>Token bucket</strong>: O(1) per request, allows bursts up to capacity.</li>
            <li><strong>Sliding window log</strong>: O(1) amortised per request, O(requests in window) memory, exact.</li>
            <li><strong>Leaky bucket</strong>: O(1) per request, enforces a smooth constant rate.</li>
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
          <h3>1. Lazy Token Bucket Check Workflow</h3>
          <ol>
            <li>Client invokes <code>isAllowed(clientId)</code>.</li>
            <li>If client is unregistered, fallback to return the <code>failOpen</code> boolean parameter.</li>
            <li>Acquire exclusive ReentrantLock on client's limiter.</li>
            <li>Execute Lazy Refill check:
              <ol type="a">
                <li><code>addedTokens = (currentTime - lastRefillTime) * refillRatePerMs</code>.</li>
                <li><code>tokens = min(capacity, tokens + addedTokens)</code>.</li>
                <li>Set <code>lastRefillTime = currentTime</code>.</li>
              </ol>
            </li>
            <li>Verify balance:
              <ol type="a">
                <li>If <code>tokens &gt;= 1.0</code>, deduct 1.0 token and return <code>true</code>.</li>
                <li>Otherwise, reject request and return <code>false</code>.</li>
              </ol>
            </li>
            <li>Release lock.</li>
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
            API Gateways evaluate rate limiting metrics concurrently across multiple incoming request threads, so the blueprints protect shared state as follows.
          </p>
          <ul>
            <li><strong>Client-Level Mutex Locks</strong>: Encapsulate operations behind a local <code>ReentrantLock</code> instance, ensuring multi-threaded requests are serialized per client without blocking other clients.</li>
            <li><strong>Concurrent Collections</strong>: Store mappings in thread-safe <code>ConcurrentHashMap</code> configurations to accommodate dynamic runtime registrations. The Python service guards registration with a lock, and Java marks <code>failOpen</code> as <code>volatile</code> so a policy change is seen by all threads.</li>
            <li><strong>Documented Limitations</strong>: The TypeScript blueprint has no locks because JavaScript runs one thread. State lives in one process, so a multi-server deployment would need a shared store with an atomic check and decrement.</li>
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
          <p>Clean reference designs showing thread-safe token bucket, sliding window log, and leaky bucket limiters in Java, TypeScript, and Python.</p>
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
          <p>The rate limiter is a pluggable-policy problem that guards shared infrastructure. Its strategy seam and lazy counters reappear across caching, scheduling, and traffic-shaping designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/10-in-memory-kv-store" className="content-internal-link">In-Memory Key-Value Store</Link> pairs with rate limiting as the per-client state backend and is the natural store for per-client counters.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/32-job-scheduler" className="content-internal-link">Job Scheduler</Link> also meters work over time using rate and priority controls.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/03-elevator-system" className="content-internal-link">Elevator System</Link> applies the same Strategy seam to its dispatch policy.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes the limiting algorithm swappable per client.</li>
          </ul>
          <h3>Core Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/system-design/core-concepts/14-load-balancing-algorithms" className="content-internal-link">Load Balancing Algorithms</Link> sits alongside rate limiting in the gateway traffic-management layer.</li>
          </ul>
        </div>
      ),
    },
  ],
};

