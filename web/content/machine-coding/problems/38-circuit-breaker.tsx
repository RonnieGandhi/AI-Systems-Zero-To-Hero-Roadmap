import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Circuit Breaker";
export const summary = "Design a circuit breaker component that wraps remote service calls, tracks failure rates in a sliding window, transitions through CLOSED/OPEN/HALF_OPEN states, and auto-recovers.";
export const category = "Resilience";
export const difficulty = 3;
export const keyFocus = "State Transitions (Open/Closed)";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.atomic.*;
import java.util.concurrent.locks.*;
import java.util.function.LongSupplier;
import java.util.function.Supplier;

enum StateName { CLOSED, OPEN, HALF_OPEN }

class CircuitBreakerConfig {
    final double failureRateThreshold; // e.g. 50.0 for 50%
    final long waitDurationMs;         // Cooldown in open state
    final int minCallsForEvaluation;   // Minimum calls in Closed before checking threshold
    final int halfOpenMaxSuccesses;    // Successes needed in Half-Open to close circuit
    final int slidingWindowSize;       // Size of sliding call outcome history

    public CircuitBreakerConfig(double failureRateThreshold, long waitDurationMs, 
                                int minCallsForEvaluation, int halfOpenMaxSuccesses, int slidingWindowSize) {
        this.failureRateThreshold = failureRateThreshold;
        this.waitDurationMs = waitDurationMs;
        this.minCallsForEvaluation = minCallsForEvaluation;
        this.halfOpenMaxSuccesses = halfOpenMaxSuccesses;
        this.slidingWindowSize = slidingWindowSize;
    }
}

// Outcome of a single service call
enum CallOutcome { SUCCESS, FAILURE }

// Sliding Window Counter to track outcome metrics
class SlidingWindowCounter {
    private final int windowSize;
    private final Deque<CallOutcome> outcomes = new LinkedList<>();

    public SlidingWindowCounter(int windowSize) {
        this.windowSize = windowSize;
    }

    public synchronized void record(CallOutcome outcome) {
        if (outcomes.size() >= windowSize) {
            outcomes.pollFirst();
        }
        outcomes.addLast(outcome);
    }

    public synchronized int getTotalCalls() {
        return outcomes.size();
    }

    public synchronized double getFailureRate() {
        if (outcomes.isEmpty()) return 0.0;
        long failures = outcomes.stream().filter(o -> o == CallOutcome.FAILURE).count();
        return (failures * 100.0) / outcomes.size();
    }

    public synchronized void clear() {
        outcomes.clear();
    }
}

// State Pattern Interfaces
interface CircuitBreakerState {
    // Returns the state that admitted the call (it receives the outcome), or null when blocked
    CircuitBreakerState tryAdmit(CircuitBreaker cb);
    void recordSuccess(CircuitBreaker cb);
    void recordFailure(CircuitBreaker cb);
    StateName getName();
}

class ClosedState implements CircuitBreakerState {
    private final SlidingWindowCounter counter;

    public ClosedState(int windowSize) {
        this.counter = new SlidingWindowCounter(windowSize);
    }

    @Override
    public CircuitBreakerState tryAdmit(CircuitBreaker cb) {
        return this;
    }

    @Override
    public void recordSuccess(CircuitBreaker cb) {
        counter.record(CallOutcome.SUCCESS);
        evaluate(cb);
    }

    @Override
    public void recordFailure(CircuitBreaker cb) {
        counter.record(CallOutcome.FAILURE);
        evaluate(cb);
    }

    private void evaluate(CircuitBreaker cb) {
        CircuitBreakerConfig config = cb.getConfig();
        if (counter.getTotalCalls() >= config.minCallsForEvaluation) {
            double rate = counter.getFailureRate();
            if (rate >= config.failureRateThreshold) {
                System.out.println("[CB State Transition] Failure rate of " + String.format("%.1f", rate) 
                                   + "% >= threshold of " + config.failureRateThreshold + "%. Tripping circuit to OPEN.");
                cb.changeState(new OpenState(cb.now()));
            }
        }
    }

    @Override
    public StateName getName() { return StateName.CLOSED; }
}

class OpenState implements CircuitBreakerState {
    private final long openTimeMs;

    public OpenState(long openTimeMs) {
        this.openTimeMs = openTimeMs;
    }

    @Override
    public CircuitBreakerState tryAdmit(CircuitBreaker cb) {
        long elapsed = cb.now() - openTimeMs;
        if (elapsed >= cb.getConfig().waitDurationMs) {
            // Only one thread performs the swap, everyone else is routed to the new state
            return cb.probeFromOpen(this);
        }
        return null;
    }

    @Override
    public void recordSuccess(CircuitBreaker cb) {}

    @Override
    public void recordFailure(CircuitBreaker cb) {}

    @Override
    public StateName getName() { return StateName.OPEN; }
}

class HalfOpenState implements CircuitBreakerState {
    private final AtomicInteger successes = new AtomicInteger(0);
    private final AtomicInteger permits;

    public HalfOpenState(int maxProbes) {
        this.permits = new AtomicInteger(maxProbes);
    }

    @Override
    public CircuitBreakerState tryAdmit(CircuitBreaker cb) {
        while (true) {
            int left = permits.get();
            if (left <= 0) return null;
            if (permits.compareAndSet(left, left - 1)) return this;
        }
    }

    @Override
    public void recordSuccess(CircuitBreaker cb) {
        int currentSuccesses = successes.incrementAndGet();
        if (currentSuccesses >= cb.getConfig().halfOpenMaxSuccesses) {
            System.out.println("[CB State Transition] Probes succeeded. Closing the circuit.");
            cb.changeState(new ClosedState(cb.getConfig().slidingWindowSize));
        }
    }

    @Override
    public void recordFailure(CircuitBreaker cb) {
        System.out.println("[CB State Transition] Probe call failed during HALF_OPEN. Tripping back to OPEN.");
        cb.changeState(new OpenState(cb.now()));
    }

    @Override
    public StateName getName() { return StateName.HALF_OPEN; }
}

class CircuitBreaker {
    private final CircuitBreakerConfig config;
    private final ReentrantLock lock = new ReentrantLock();
    private final LongSupplier clock;
    private volatile CircuitBreakerState state;

    public CircuitBreaker(CircuitBreakerConfig config) {
        this(config, System::currentTimeMillis);
    }

    public CircuitBreaker(CircuitBreakerConfig config, LongSupplier clock) {
        this.config = config;
        this.clock = clock;
        this.state = new ClosedState(config.slidingWindowSize);
    }

    public long now() {
        return clock.getAsLong();
    }

    public CircuitBreakerConfig getConfig() {
        return config;
    }

    public StateName getStateName() {
        return state.getName();
    }

    public void changeState(CircuitBreakerState newState) {
        lock.lock();
        try {
            this.state = newState;
        } finally {
            lock.unlock();
        }
    }

    // Atomic OPEN to HALF_OPEN swap: the first caller creates the state, later callers use the new one
    public CircuitBreakerState probeFromOpen(OpenState expected) {
        lock.lock();
        try {
            if (state == expected) {
                System.out.println("[CB State Transition] Wait duration expired. Transitioning to HALF_OPEN to probe.");
                state = new HalfOpenState(config.halfOpenMaxSuccesses);
            }
            return state.tryAdmit(this);
        } finally {
            lock.unlock();
        }
    }

    public <T> T execute(Supplier<T> supplier, Supplier<T> fallback) {
        CircuitBreakerState current = state.tryAdmit(this); // the admitting state receives the outcome
        if (current == null) {
            System.out.println("[CB Exec] Call blocked by CircuitBreaker (State: " + getStateName() + "). Executing fallback.");
            return fallback.get();
        }

        try {
            T result = supplier.get();
            current.recordSuccess(this);
            return result;
        } catch (Exception e) {
            current.recordFailure(this);
            System.out.println("[CB Exec] Call raised error: " + e.getMessage() + ". Logged failure. Delegating to fallback.");
            return fallback.get();
        }
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        CircuitBreakerConfig config = new CircuitBreakerConfig(
            50.0,   // failureRateThreshold (50%)
            1000,   // waitDurationMs (1s)
            4,      // minCallsForEvaluation
            2,      // halfOpenMaxSuccesses
            6       // slidingWindowSize
        );

        CircuitBreaker cb = new CircuitBreaker(config);

        Supplier<String> successCall = () -> "Successful response";
        Supplier<String> failedCall = () -> {
            throw new RuntimeException("Connection Timeout");
        };
        Supplier<String> fallback = () -> "Fallback value";

        // 1. Send normal successful traffic
        System.out.println("--- Starting Normal Operations (CLOSED) ---");
        for (int i = 0; i < 3; i++) {
            System.out.println("Result: " + cb.execute(successCall, fallback));
        }

        // 2. Trigger failures to trip the circuit
        System.out.println("\\n--- Sending Failures to Trip Circuit ---");
        for (int i = 0; i < 4; i++) {
            System.out.println("Result: " + cb.execute(failedCall, fallback));
        }

        // 3. Verify requests are immediately short-circuited (OPEN state)
        System.out.println("\\n--- Verifying short-circuiting while OPEN ---");
        System.out.println("Result: " + cb.execute(successCall, fallback));
        System.out.println("Current State: " + cb.getStateName());

        // 4. Cooldown and check probe auto-recovery
        System.out.println("\\n--- Cooldown wait... ---");
        Thread.sleep(1100);

        System.out.println("State: " + cb.getStateName() + " - Attempting probe 1");
        System.out.println("Result: " + cb.execute(successCall, fallback)); // Probe 1 success

        System.out.println("State: " + cb.getStateName() + " - Attempting probe 2");
        System.out.println("Result: " + cb.execute(successCall, fallback)); // Probe 2 success

        System.out.println("Final Circuit State: " + cb.getStateName());

        // 5. Injected clock: after cooldown only the allowed probes get through
        AtomicLong fakeNow = new AtomicLong(0);
        CircuitBreaker timed = new CircuitBreaker(config, fakeNow::get);
        for (int i = 0; i < 4; i++) timed.execute(failedCall, fallback);
        fakeNow.addAndGet(1100);
        int[] admitted = {0};
        Supplier<String> probe = () -> { admitted[0]++; return "probe"; };
        timed.execute(() -> {
            admitted[0]++;
            timed.execute(probe, fallback);  // second caller arrives while probe 1 is in flight
            timed.execute(probe, fallback);  // third caller must be blocked
            return "probe";
        }, fallback);
        System.out.println("Callers after cooldown: 3 | admitted as probes: " + admitted[0] + " | State: " + timed.getStateName());
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum StateName {
  CLOSED = "CLOSED",
  OPEN = "OPEN",
  HALF_OPEN = "HALF_OPEN"
}

export class CircuitBreakerConfig {
  constructor(
    public readonly failureRateThreshold: number, // percentage, e.g. 50
    public readonly waitDurationMs: number,       // open state duration
    public readonly minCallsForEvaluation: number, // minimum checks
    public readonly halfOpenMaxSuccesses: number,  // target recovery count
    public readonly slidingWindowSize: number      // total window tracking
  ) {}
}

export enum CallOutcome {
  SUCCESS,
  FAILURE
}

export class SlidingWindowCounter {
  private readonly outcomes: CallOutcome[] = [];

  constructor(private readonly windowSize: number) {}

  public record(outcome: CallOutcome): void {
    if (this.outcomes.length >= this.windowSize) {
      this.outcomes.shift();
    }
    this.outcomes.push(outcome);
  }

  public getTotalCalls(): number {
    return this.outcomes.length;
  }

  public getFailureRate(): number {
    if (this.outcomes.length === 0) return 0;
    const failures = this.outcomes.filter(o => o === CallOutcome.FAILURE).length;
    return (failures * 100) / this.outcomes.length;
  }

  public clear(): void {
    this.outcomes.length = 0;
  }
}

export interface CircuitBreakerState {
  // Returns the state that admitted the call (it receives the outcome), or null when blocked
  tryAdmit(cb: CircuitBreaker): CircuitBreakerState | null;
  recordSuccess(cb: CircuitBreaker): void;
  recordFailure(cb: CircuitBreaker): void;
  getName(): StateName;
}

export class ClosedState implements CircuitBreakerState {
  private readonly counter: SlidingWindowCounter;

  constructor(windowSize: number) {
    this.counter = new SlidingWindowCounter(windowSize);
  }

  public tryAdmit(cb: CircuitBreaker): CircuitBreakerState | null {
    return this;
  }

  public recordSuccess(cb: CircuitBreaker): void {
    this.counter.record(CallOutcome.SUCCESS);
    this.evaluate(cb);
  }

  public recordFailure(cb: CircuitBreaker): void {
    this.counter.record(CallOutcome.FAILURE);
    this.evaluate(cb);
  }

  private evaluate(cb: CircuitBreaker): void {
    const config = cb.getConfig();
    if (this.counter.getTotalCalls() >= config.minCallsForEvaluation) {
      const rate = this.counter.getFailureRate();
      if (rate >= config.failureRateThreshold) {
        console.log(\`[CB State Transition] Failure rate of \${rate.toFixed(1)}% >= threshold \${config.failureRateThreshold}%. Tripping to OPEN.\`);
        cb.changeState(new OpenState(cb.now()));
      }
    }
  }

  public getName(): StateName {
    return StateName.CLOSED;
  }
}

export class OpenState implements CircuitBreakerState {
  private readonly openTimeMs: number;

  constructor(openTimeMs: number) {
    this.openTimeMs = openTimeMs;
  }

  public tryAdmit(cb: CircuitBreaker): CircuitBreakerState | null {
    const elapsed = cb.now() - this.openTimeMs;
    if (elapsed >= cb.getConfig().waitDurationMs) {
      // Only the first caller performs the swap, everyone else is routed to the new state
      return cb.probeFromOpen(this);
    }
    return null;
  }

  public recordSuccess(cb: CircuitBreaker): void {}
  public recordFailure(cb: CircuitBreaker): void {}

  public getName(): StateName {
    return StateName.OPEN;
  }
}

export class HalfOpenState implements CircuitBreakerState {
  private successes = 0;
  private permits: number;

  constructor(maxProbes: number) {
    this.permits = maxProbes;
  }

  public tryAdmit(cb: CircuitBreaker): CircuitBreakerState | null {
    if (this.permits <= 0) return null;
    this.permits--;
    return this;
  }

  public recordSuccess(cb: CircuitBreaker): void {
    this.successes++;
    if (this.successes >= cb.getConfig().halfOpenMaxSuccesses) {
      console.log("[CB State Transition] Probes succeeded. Closing circuit.");
      cb.changeState(new ClosedState(cb.getConfig().slidingWindowSize));
    }
  }

  public recordFailure(cb: CircuitBreaker): void {
    console.log("[CB State Transition] Probe call failed during HALF_OPEN. Tripping back to OPEN.");
    cb.changeState(new OpenState(cb.now()));
  }

  public getName(): StateName {
    return StateName.HALF_OPEN;
  }
}

export class CircuitBreaker {
  private state: CircuitBreakerState;

  constructor(
    private readonly config: CircuitBreakerConfig,
    private readonly clock: () => number = () => Date.now()
  ) {
    this.state = new ClosedState(config.slidingWindowSize);
  }

  public now(): number {
    return this.clock();
  }

  public getConfig(): CircuitBreakerConfig {
    return this.config;
  }

  public getStateName(): StateName {
    return this.state.getName();
  }

  public changeState(newState: CircuitBreakerState): void {
    this.state = newState;
  }

  // Atomic OPEN to HALF_OPEN swap: the first caller creates the state, later callers use the new one
  public probeFromOpen(expected: OpenState): CircuitBreakerState | null {
    if (this.state === expected) {
      console.log("[CB State Transition] Wait duration expired. Transitioning to HALF_OPEN.");
      this.state = new HalfOpenState(this.config.halfOpenMaxSuccesses);
    }
    return this.state.tryAdmit(this);
  }

  public execute<T>(supplier: () => T, fallback: () => T): T {
    const current = this.state.tryAdmit(this); // the admitting state receives the outcome
    if (current === null) {
      console.log(\`[CB Exec] Call blocked by CircuitBreaker (State: \${this.getStateName()}). Running fallback.\`);
      return fallback();
    }

    try {
      const result = supplier();
      current.recordSuccess(this);
      return result;
    } catch (e: any) {
      current.recordFailure(this);
      console.log(\`[CB Exec] Call raised error: \${e.message}. Executing fallback.\`);
      return fallback();
    }
  }
}

// ─── DEMO DRIVER (directly executable) ───────────────────────────────────────
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export async function runDriver(): Promise<void> {
  const config = new CircuitBreakerConfig(50.0, 1000, 4, 2, 6);
  const cb = new CircuitBreaker(config);

  const successCall = (): string => "Successful response";
  const failedCall = (): string => {
    throw new Error("Connection Timeout");
  };
  const fallback = (): string => "Fallback value";

  console.log("--- Starting Normal Operations (CLOSED) ---");
  for (let i = 0; i < 3; i++) {
    console.log("Result: " + cb.execute(successCall, fallback));
  }

  console.log("\\n--- Sending Failures to Trip Circuit ---");
  for (let i = 0; i < 4; i++) {
    console.log("Result: " + cb.execute(failedCall, fallback));
  }

  console.log("\\n--- Verifying short-circuiting while OPEN ---");
  console.log("Result: " + cb.execute(successCall, fallback));
  console.log("Current State: " + cb.getStateName());

  console.log("\\n--- Cooldown wait... ---");
  await sleep(1100);

  console.log("State: " + cb.getStateName() + " - Attempting probe 1");
  console.log("Result: " + cb.execute(successCall, fallback));

  console.log("State: " + cb.getStateName() + " - Attempting probe 2");
  console.log("Result: " + cb.execute(successCall, fallback));

  console.log("Final Circuit State: " + cb.getStateName());

  // Injected clock: after cooldown only the allowed probes get through
  let fakeNow = 0;
  const timed = new CircuitBreaker(config, () => fakeNow);
  for (let i = 0; i < 4; i++) timed.execute(failedCall, fallback);
  fakeNow += 1100;
  let admitted = 0;
  const probe = (): string => { admitted++; return "probe"; };
  timed.execute(() => {
    admitted++;
    timed.execute(probe, fallback);  // second caller arrives while probe 1 is in flight
    timed.execute(probe, fallback);  // third caller must be blocked
    return "probe";
  }, fallback);
  console.log("Callers after cooldown: 3 | admitted as probes: " + admitted + " | State: " + timed.getStateName());
}

runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import time
import threading
from enum import Enum
from typing import Callable, Deque
from collections import deque

class StateName(Enum):
    CLOSED = 1
    OPEN = 2
    HALF_OPEN = 3

class CircuitBreakerConfig:
    def __init__(self, failure_rate_threshold: float, wait_duration_ms: int, 
                 min_calls_for_evaluation: int, half_open_max_successes: int, sliding_window_size: int):
        self.failure_rate_threshold = failure_rate_threshold
        self.wait_duration_ms = wait_duration_ms
        self.min_calls_for_evaluation = min_calls_for_evaluation
        self.half_open_max_successes = half_open_max_successes
        self.sliding_window_size = sliding_window_size

class CallOutcome(Enum):
    SUCCESS = 1
    FAILURE = 2

class SlidingWindowCounter:
    def __init__(self, window_size: int):
        self.window_size = window_size
        self.outcomes: Deque[CallOutcome] = deque()
        self._lock = threading.Lock()

    def record(self, outcome: CallOutcome):
        with self._lock:
            if len(self.outcomes) >= self.window_size:
                self.outcomes.popleft()
            self.outcomes.append(outcome)

    def get_total_calls(self) -> int:
        with self._lock:
            return len(self.outcomes)

    def get_failure_rate(self) -> float:
        with self._lock:
            if not self.outcomes:
                return 0.0
            failures = sum(1 for o in self.outcomes if o == CallOutcome.FAILURE)
            return (failures * 100.0) / len(self.outcomes)

class CircuitBreakerState:
    # Returns the state that admitted the call (it receives the outcome), or None when blocked
    def try_admit(self, cb):
        pass
    def record_success(self, cb):
        pass
    def record_failure(self, cb):
        pass
    def get_name(self) -> StateName:
        pass

class ClosedState(CircuitBreakerState):
    def __init__(self, window_size: int):
        self.counter = SlidingWindowCounter(window_size)

    def try_admit(self, cb):
        return self

    def record_success(self, cb):
        self.counter.record(CallOutcome.SUCCESS)
        self._evaluate(cb)

    def record_failure(self, cb):
        self.counter.record(CallOutcome.FAILURE)
        self._evaluate(cb)

    def _evaluate(self, cb):
        config = cb.get_config()
        if self.counter.get_total_calls() >= config.min_calls_for_evaluation:
            rate = self.counter.get_failure_rate()
            if rate >= config.failure_rate_threshold:
                print(f"[CB State Transition] Failure rate of {rate:.1f}% >= threshold {config.failure_rate_threshold}%. Tripping circuit to OPEN.")
                cb.change_state(OpenState(cb.now()))

    def get_name(self) -> StateName:
        return StateName.CLOSED

class OpenState(CircuitBreakerState):
    def __init__(self, open_time_ms: float):
        self.open_time_ms = open_time_ms

    def try_admit(self, cb):
        elapsed_ms = cb.now() - self.open_time_ms
        if elapsed_ms >= cb.get_config().wait_duration_ms:
            # Only the first caller performs the swap, everyone else is routed to the new state
            return cb.probe_from_open(self)
        return None

    def record_success(self, cb):
        pass

    def record_failure(self, cb):
        pass

    def get_name(self) -> StateName:
        return StateName.OPEN

class HalfOpenState(CircuitBreakerState):
    def __init__(self, max_probes: int):
        self.successes = 0
        self.permits = max_probes
        self._lock = threading.Lock()

    def try_admit(self, cb):
        with self._lock:
            if self.permits <= 0:
                return None
            self.permits -= 1
            return self

    def record_success(self, cb):
        with self._lock:
            self.successes += 1
            if self.successes >= cb.get_config().half_open_max_successes:
                print("[CB State Transition] Probes succeeded. Closing the circuit.")
                cb.change_state(ClosedState(cb.get_config().sliding_window_size))

    def record_failure(self, cb):
        print("[CB State Transition] Probe call failed during HALF_OPEN. Tripping back to OPEN.")
        cb.change_state(OpenState(cb.now()))

    def get_name(self) -> StateName:
        return StateName.HALF_OPEN

class CircuitBreaker:
    def __init__(self, config: CircuitBreakerConfig, clock: Callable[[], float] = None):
        self.config = config
        self.clock = clock or (lambda: time.time() * 1000.0)  # milliseconds
        self.state: CircuitBreakerState = ClosedState(config.sliding_window_size)
        self._state_lock = threading.RLock()

    def now(self) -> float:
        return self.clock()

    def get_config(self) -> CircuitBreakerConfig:
        return self.config

    def get_state_name(self) -> StateName:
        with self._state_lock:
            return self.state.get_name()

    def change_state(self, new_state: CircuitBreakerState):
        with self._state_lock:
            self.state = new_state

    # Atomic OPEN to HALF_OPEN swap: the first caller creates the state, later callers use the new one
    def probe_from_open(self, expected):
        with self._state_lock:
            if self.state is expected:
                print("[CB State Transition] Wait duration expired. Transitioning to HALF_OPEN to probe.")
                self.state = HalfOpenState(self.config.half_open_max_successes)
            return self.state.try_admit(self)

    def execute(self, supplier: Callable, fallback: Callable):
        with self._state_lock:
            snapshot = self.state

        current_state = snapshot.try_admit(self)  # the admitting state receives the outcome
        if current_state is None:
            print(f"[CB Exec] Call blocked by CircuitBreaker (State: {self.get_state_name().name}). Running fallback.")
            return fallback()

        try:
            result = supplier()
            current_state.record_success(self)
            return result
        except Exception as e:
            current_state.record_failure(self)
            print(f"[CB Exec] Call raised error: {str(e)}. Running fallback.")
            return fallback()

if __name__ == "__main__":
    config = CircuitBreakerConfig(
        failure_rate_threshold=50.0,  # 50%
        wait_duration_ms=1000,        # 1s cooldown
        min_calls_for_evaluation=4,
        half_open_max_successes=2,
        sliding_window_size=6
    )

    cb = CircuitBreaker(config)

    success_call = lambda: "Successful response"
    
    def failed_call():
        raise RuntimeError("Connection Timeout")

    fallback = lambda: "Fallback value"

    # 1. Send normal successful traffic
    print("--- Starting Normal Operations (CLOSED) ---")
    for _ in range(3):
        print(f"Result: {cb.execute(success_call, fallback)}")

    # 2. Trigger failures to trip the circuit
    print("\\n--- Sending Failures to Trip Circuit ---")
    for _ in range(4):
        print(f"Result: {cb.execute(failed_call, fallback)}")

    # 3. Verify requests are immediately short-circuited (OPEN state)
    print("\\n--- Verifying short-circuiting while OPEN ---")
    print(f"Result: {cb.execute(success_call, fallback)}")
    print(f"Current State: {cb.get_state_name().name}")

    # 4. Cooldown and check probe auto-recovery
    print("\\n--- Cooldown wait... ---")
    time.sleep(1.1)

    print(f"State: {cb.get_state_name().name} - Attempting probe 1")
    print(f"Result: {cb.execute(success_call, fallback)}") # Probe 1 success

    print(f"State: {cb.get_state_name().name} - Attempting probe 2")
    print(f"Result: {cb.execute(success_call, fallback)}") # Probe 2 success

    print(f"Final Circuit State: {cb.get_state_name().name}")

    # 5. Injected clock: after cooldown only the allowed probes get through
    fake_now = [0.0]
    timed = CircuitBreaker(config, lambda: fake_now[0])
    for _ in range(4):
        timed.execute(failed_call, fallback)
    fake_now[0] += 1100
    admitted = [0]

    def probe():
        admitted[0] += 1
        return "probe"

    def first_probe():
        admitted[0] += 1
        timed.execute(probe, fallback)  # second caller arrives while probe 1 is in flight
        timed.execute(probe, fallback)  # third caller must be blocked
        return "probe"

    timed.execute(first_probe, fallback)
    print(f"Callers after cooldown: 3 | admitted as probes: {admitted[0]} | State: {timed.get_state_name().name}")
`;

export const content: ProblemContent = {
  slug: "38-circuit-breaker",
  quickCard: {
    kind: "lld",
    entities: [
      "CircuitBreaker",
      "CircuitBreakerState",
      "ClosedState",
      "OpenState",
      "HalfOpenState",
      "SlidingWindowCounter",
      "CircuitBreakerConfig",
    ],
    patterns: [
      { pattern: "State", where: "Each state class answers `tryAdmit`, `recordSuccess` and `recordFailure`, so `CircuitBreaker` holds no branching." },
      { pattern: "Strategy", where: "The caller injects the remote call and the fallback as `Supplier` functions, and the breaker runs the one the state allows." },
    ],
    keyIdea: "Trip on the failure rate over the last K outcomes in a `SlidingWindowCounter`, not on N consecutive failures, and only after `minCallsForEvaluation` calls. Old outcomes age out, so a recovered service stops tripping without a manual reset.",
    hazard: "Many threads share one breaker. `changeState()` swaps the `volatile` state under a `ReentrantLock`, and each `execute()` snapshots the state once so a late call is not counted against the new state.",
    extensions: [
      "Cap concurrent half-open probes so only a trickle reaches the recovering service.",
      "Treat calls slower than a latency threshold as failures in the window.",
      "Keep a registry of named breakers, one per dependency, each with its own `CircuitBreakerConfig`.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why does execute snapshot state once into current?",
        answer: "A call is admitted by one state object and must report back to the same one. If execute re-read the volatile state field after the supplier returned, a slow call admitted while CLOSED could land in a new HalfOpenState and count as a probe success. Using current.recordSuccess keeps the outcome with the state that admitted it. The cost is that a late result may be written into an old ClosedState whose counter nobody reads anymore, which is harmless.",
        level: "senior",
      },
      {
        question: "The wait time expires and 50 threads hit an OPEN breaker together. What happens now?",
        answer: "Each thread calls OpenState.tryAdmit, which calls CircuitBreaker.probeFromOpen. That method takes the breaker lock, swaps in one HalfOpenState only if the state is still the expected OpenState, and then asks the state for a permit. HalfOpenState hands out halfOpenMaxSuccesses permits, so the other threads get the fallback. The cost is a short lock on the cooldown boundary, and a probe that hangs holds its permit until it reports.",
        level: "staff",
      },
      {
        question: "How do you test the OPEN to HALF_OPEN transition without Thread.sleep?",
        answer: "CircuitBreaker accepts a clock, a LongSupplier in Java, and OpenState asks cb.now() for both its start time and the elapsed check. A test trips the breaker with failedCall, advances a fake clock past waitDurationMs, and asserts that the next execute runs the supplier and getStateName is HALF_OPEN. Then two successes assert CLOSED, and one failure asserts OPEN again. The shipped driver also shows the permit limit this way.",
        level: "senior",
      },
      {
        question: "Why a sliding window of outcomes and not N consecutive failures?",
        answer: "SlidingWindowCounter keeps the last slidingWindowSize outcomes and ClosedState trips only when the failure rate reaches the threshold after minCallsForEvaluation calls. A consecutive counter resets on one lucky success, so a service failing 70 percent of the time might never trip. The window pays with a linear scan in getFailureRate and a synchronized lock on every call. At high traffic I would keep running failure and success counts in a ring buffer and update them incrementally.",
        level: "senior",
      },
      {
        question: "Product wants slow calls to count as failures. Which class do you change?",
        answer: "The change belongs in CircuitBreaker.execute, which is the only place that sees the call duration. Measure elapsed time around supplier.get and, if it exceeds a new slowCallThresholdMs in CircuitBreakerConfig, call recordFailure even though no exception happened. ClosedState and SlidingWindowCounter need no change. The catch is that you still return the real result to the caller, since the call finished. A test uses a fake clock to make a supplier look slow.",
        level: "senior",
      },
      {
        question: "Is the lock in changeState actually protecting anything?",
        answer: "Mostly no. The lock wraps a single assignment to a volatile field, which is already atomic and visible. The real race is between the evaluate check in ClosedState and the swap, where two threads can both trip the circuit, and the later swap wins. That is harmless because each new OpenState starts its own cooldown. If exactly once transitions matter, for example to emit one alert event, use an AtomicReference with compareAndSet from the expected state.",
        level: "staff",
      },
      {
        question: "We run many service instances. Should the breaker state be shared?",
        answer: "Usually not. Each instance holds its own CircuitBreaker, so each learns from its own traffic and trips independently. That avoids a shared store on the hot path and a new failure point. The cost is that instances trip at different times and a low traffic instance may take longer to gather minCallsForEvaluation outcomes. If you need a fleet decision, publish state changes as events and keep a per dependency registry of breakers, each with its own CircuitBreakerConfig.",
        level: "staff",
      },
    ],
  },
  title: "Circuit Breaker",
  order: 38,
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
              <li><strong>Resilience State-Machine Transitions</strong>: Move between states (CLOSED, OPEN, HALF_OPEN) based on failure rates and time windows.</li>
              <li><strong>Sliding Failures Window Counters</strong>: Track error rates over configurable sliding call windows using memory counters.</li>
              <li><strong>Automated Self-Recovery Pools</strong>: Automatically transition from OPEN to HALF_OPEN after a wait period, sending probe requests to test downstream health.</li>
              <li><strong>Graceful Fallback Handlers</strong>: Execute registered fallback suppliers to prevent user-facing errors when the circuit is OPEN.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Automatic Network Proxy Sidecar Injectors</strong>: Does not hook directly into physical network interfaces or construct active Istio Envoy sidecars.</li>
              <li><strong>No Intelligent Dynamic Autoscaler Rules</strong>: Excludes auto-scaling cluster nodes or adjusting downstream pool allocations.</li>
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
          <p>The breaker holds the current state behind a reference and delegates every decision to it. Each state is a class implementing the same interface, and the closed state owns the sliding window that decides when to trip. Config holds the tunable thresholds. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Circuit Breaker  ·  UML Class Diagram
========================================================================================================

       ┌────────────────────────────────────────────────────────────┐
       │                       CircuitBreaker                       │
       ├────────────────────────────────────────────────────────────┤
       │ - config: CircuitBreakerConfig                             │
       │ - lock: ReentrantLock                                      │
       │ - state: CircuitBreakerState                               │
       ├────────────────────────────────────────────────────────────┤
       │ + execute(supplier, fallback): T  «AHA delegate to state»  │
       │ + changeState(newState): void                              │
       │ + getStateName(): StateName                                │
       └──────────────────────────────┬─────────────────────────────┘
                                      │
                 ┌────────────────────┴────────────────────┐
                 │ delegates-to                            │ tuned-by
                 ▼                                         ▼
  ┌────────────────────────────┐          ┌─────────────────────────────────┐
  │        «interface»         │          │      CircuitBreakerConfig       │
  │    CircuitBreakerState     │          ├─────────────────────────────────┤
  ├────────────────────────────┤          │ - failureRateThreshold: double  │
  │ + tryAdmit(cb): State|null │          │ - waitDurationMs: long          │
  │ + recordSuccess(cb): void  │          │ - minCallsForEvaluation: int    │
  │ + recordFailure(cb): void  │          │ - halfOpenMaxSuccesses: int     │
  │ + getName(): StateName     │          │ - slidingWindowSize: int        │
  └──────────────────────△─────┘          └─────────────────────────────────┘
                         ┊
              implements ┊
                         ├───────────────────────────────────────────────────┬────────────────────────────────────────────────┐
                         ┊                                                   ┊                                                ┊
  ┌──────────────────────┴─────────────────────┐     ┌───────────────────────┴───────────────────────┐     ┌──────────────────┴─────────────────┐
  │                ClosedState                 │     │                   OpenState                   │     │           HalfOpenState            │
  ├────────────────────────────────────────────┤     ├───────────────────────────────────────────────┤     ├────────────────────────────────────┤
  │ - counter: SlidingWindowCounter            │     │ - openTimeMs: long                            │     │ - successes, permits: AtomicInt    │
  ├────────────────────────────────────────────┤     ├───────────────────────────────────────────────┤     ├────────────────────────────────────┤
  │ + recordSuccess/Failure()  «trip if rate»  │     │ + tryAdmit()  «-> HALF_OPEN after cooldown»   │     │ + recordSuccess()/recordFailure()  │
  └──────────────────────┬─────────────────────┘     └───────────────────────────────────────────────┘     └────────────────────────────────────┘
                         │
                         │ owns
                         ▼
        ┌─────────────────────────────────┐
        │      SlidingWindowCounter       │
        ├─────────────────────────────────┤
        │ - windowSize: int               │
        │ - outcomes: Deque<CallOutcome>  │
        ├─────────────────────────────────┤
        │ + record(outcome)               │
        │ + getFailureRate(): double      │
        └─────────────────────────────────┘

  State cycle:  CLOSED ──(failure rate ≥ threshold)──▶ OPEN ──(cooldown elapsed)──▶ HALF_OPEN
                HALF_OPEN ──(N probe successes)──▶ CLOSED   |   HALF_OPEN ──(any failure)──▶ OPEN

  AHA: each state is its own class answering tryAdmit/recordSuccess/recordFailure; the breaker
  holds NO branching and trips on a sliding-window failure RATE, not a raw consecutive count.

  Legend:   ◆── owns    ──▶ delegates/tuned    △── implements interface
`} />
          <ul>
            <li><strong>State drives behavior</strong>: <code>CircuitBreaker</code> forwards <code>tryAdmit</code>, <code>recordSuccess</code>, and <code>recordFailure</code> to the current <code>CircuitBreakerState</code>.</li>
            <li><strong>Window inside closed</strong>: <code>ClosedState</code> owns a <code>SlidingWindowCounter</code> and trips to open when the recent failure rate crosses the threshold.</li>
            <li><strong>Tunable policy</strong>: <code>CircuitBreakerConfig</code> captures threshold, cooldown, probe count, and window size in one value object.</li>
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
          <p>The breaker is a small State pattern with one injected behavior, and each choice maps to a concrete class in the blueprint.</p>
          <ul>
            <li><strong>State Pattern</strong>: <code>ClosedState</code>, <code>OpenState</code> and <code>HalfOpenState</code> each implement <code>CircuitBreakerState</code>. <code>CircuitBreaker</code> forwards to the current one and the states replace themselves through <code>changeState</code>, so adding a state does not touch the existing ones (Open-Closed Principle).</li>
            <li><strong>Strategy for the call and the fallback</strong>: <code>execute</code> receives the remote call and the fallback as <code>Supplier</code> arguments, so the breaker never knows what it protects.</li>
            <li><strong>Single Responsibility</strong>: <code>SlidingWindowCounter</code> only keeps outcomes, <code>CircuitBreakerConfig</code> only holds thresholds, and the state classes only decide transitions.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: The Three-State Machine & Sliding-Window Trip",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A circuit breaker is a textbook finite state machine with three states, and its intelligence lives in two places: when to trip open, and how to probe for recovery. Modelling each state as its own class keeps that logic clean.</p>
          <h3>Closed, Open, Half-Open</h3>
          <p>In the closed state calls flow freely and every outcome is recorded. In the open state calls are short-circuited straight to the fallback, protecting the struggling dependency. In the half-open state calls are allowed through as probes, and the first failure or the configured number of successes ends the probation. The aha moment is giving each state its own class that answers the same three questions, so the breaker itself holds no branching logic. It just forwards to whichever state object is current, and states swap themselves out by calling changeState.</p>
          <h3>Tripping On A Sliding Window, Not A Raw Count</h3>
          <p>A naive breaker trips after N consecutive failures, which is fragile. This design instead tracks the last K outcomes in a bounded deque and computes a failure rate. It only evaluates once a minimum number of calls has accumulated, so a single early failure cannot trip it, and it trips when the rate crosses the configured percentage. The sliding window means old outcomes age out, so a service that recovers naturally stops tripping without any manual reset.</p>
          <h3>Timed Recovery</h3>
          <ol>
            <li>Closed records each outcome, and crossing the failure-rate threshold moves it to open.</li>
            <li>Open rejects calls until the cooldown elapses, then the first caller to ask flips it to half-open and goes through as a probe.</li>
            <li>Half-open closes the circuit after <code>halfOpenMaxSuccesses</code> probe successes, because any failure sends it back to open before the count can grow.</li>
            <li>A single failure in half-open trips straight back to open, restarting the cooldown.</li>
          </ol>
          <p>Half-open is a probation period, and the first failure ends it. This blueprint does not cap how many callers are admitted while half-open, so a real deployment would add a probe limit to avoid a thundering herd (listed under extensions).</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Execution & Recovery Sequence</h3>
          <ol>
            <li>Caller requests a downstream operation with <code>execute(supplier, fallback)</code>, and the breaker snapshots the current state once.</li>
            <li>Check current circuit state: <code>tryAdmit()</code>:
              <ol type="a">
                <li>If the state is OPEN and the wait duration has passed, <code>probeFromOpen()</code> swaps to HALF_OPEN under the breaker lock, so only the first caller creates it, and this call takes one of the limited probe permits.</li>
                <li>If HALF_OPEN has no permits left, execute the fallback handler immediately.</li>
                <li>If the state is OPEN and the wait duration has NOT passed, execute fallback handler immediately.</li>
              </ol>
            </li>
            <li>Execute target remote operation:
              <ol type="a">
                <li>On success: record result via <code>recordSuccess()</code>.</li>
                <li>On failure: record exception via <code>recordFailure()</code>.</li>
              </ol>
            </li>
            <li>Evaluate states:
              <ol type="a">
                <li>If CLOSED and the sliding error rate threshold is breached, transition to OPEN.</li>
                <li>If HALF_OPEN and any request fails, transition back to OPEN.</li>
                <li>If HALF_OPEN and <code>halfOpenMaxSuccesses</code> probes have succeeded, transition to CLOSED with a fresh window.</li>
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
          <p>Many threads route remote calls through the same breaker, so the shared state has to stay consistent without serialising the calls themselves.</p>
          <ul>
            <li><strong>State reference</strong>: In Java the current state is a <code>volatile</code> field, and <code>changeState</code> assigns it under a <code>ReentrantLock</code>. The lock guards only a single assignment, so it mainly documents intent. TypeScript is single threaded and Python guards the reference with a <code>threading.Lock</code>.</li>
            <li><strong>One snapshot per call</strong>: <code>execute</code> reads the state once and reports the outcome to that same object. A slow call that was admitted while CLOSED therefore cannot be counted as a half-open probe after the circuit has moved on.</li>
            <li><strong>Window and probe counters</strong>: <code>SlidingWindowCounter</code> methods are <code>synchronized</code> (a lock in Python), and half-open counts successes in an <code>AtomicInteger</code> (a lock in Python).</li>
            <li><strong>Atomic probe transition</strong>: Leaving OPEN goes through <code>probeFromOpen()</code>, which swaps under the breaker lock only if the state is still the expected one. <code>HalfOpenState</code> then hands out a limited number of probe permits, so a burst after the cooldown cannot all reach the recovering service.</li>
            <li><strong>Known limitation</strong>: The check of the window and the swap to CLOSED or back to OPEN are still separate steps. Two threads can both trip the circuit and the later swap wins, which only restarts a cooldown.</li>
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
          <p>Clean reference designs demonstrating the three-state machine and sliding-window tripping in Java, TypeScript, and Python.</p>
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
          <p>A circuit breaker is a resilience state machine wrapping unreliable calls, so it connects to other state-driven and reliability-focused designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> is the complementary resilience guard that throttles rather than trips.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link> shares the retry-and-fallback mindset over flaky dependencies.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/21-task-planner" className="content-internal-link">Task Planner</Link> is another explicit state-machine design.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/state" className="content-internal-link">State</Link> models closed, open, and half-open as swappable behaviors.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> lets the caller inject the remote call and the fallback.</li>
          </ul>
        </div>
      ),
    },
  ],
};
