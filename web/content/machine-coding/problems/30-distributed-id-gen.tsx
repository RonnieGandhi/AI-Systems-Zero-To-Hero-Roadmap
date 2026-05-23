import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";

export const title = "Distributed ID Generator";
export const summary = "Design a highly concurrent distributed ID generation service supporting multiple Strategy-based generation algorithms (Snowflake vs UUID) with mockable Clock Providers and resilient clock-skew backoffs.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Snowflake Strategy, Clock Providers, Resilient Clock-Skew Backoffs, Thread-Safe Bitwise Math";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

interface ClockProvider {
    long currentTimeMillis();
}

class SystemClockProvider implements ClockProvider {
    @Override
    public long currentTimeMillis() {
        return System.currentTimeMillis();
    }
}

// ─── STRATEGY PATTERN (GENERATOR STRATEGIES) ──────────────────────────────────
interface IdGenerationStrategy {
    String nextId();
}

class UUIDGenerationStrategy implements IdGenerationStrategy {
    @Override
    public String nextId() {
        return UUID.randomUUID().toString();
    }
}

class SnowflakeIdStrategy implements IdGenerationStrategy {
    private final long machineId;
    private final ClockProvider clockProvider;
    private final long epoch = 1609459200000L; // Custom Epoch: Jan 1, 2021

    private final long machineIdBits = 10L;
    private final long maxMachineId = -1L ^ (-1L << machineIdBits);
    private final long sequenceBits = 12L;

    private final long machineIdShift = sequenceBits;
    private final long timestampLeftShift = sequenceBits + machineIdBits;
    private final long sequenceMask = -1L ^ (-1L << sequenceBits);

    private long lastTimestamp = -1L;
    private long sequence = 0L;
    private final ReentrantLock lock = new ReentrantLock();

    public SnowflakeIdStrategy(long machineId, ClockProvider clockProvider) {
        if (machineId < 0 || machineId > maxMachineId) {
            throw new IllegalArgumentException("Machine ID out of range");
        }
        this.machineId = machineId;
        this.clockProvider = clockProvider;
    }

    @Override
    public String nextId() {
        lock.lock();
        try {
            long timestamp = clockProvider.currentTimeMillis();

            if (timestamp < lastTimestamp) {
                // Clock-skew backoff handling
                long drift = lastTimestamp - timestamp;
                if (drift < 10) { // Graceful drift: wait a brief moment
                    try {
                        Thread.sleep(drift);
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                    }
                    timestamp = clockProvider.currentTimeMillis();
                }
                
                if (timestamp < lastTimestamp) {
                    throw new IllegalStateException("Clock moved backwards! Drift exceeds recovery threshold.");
                }
            }

            if (timestamp == lastTimestamp) {
                sequence = (sequence + 1) & sequenceMask;
                if (sequence == 0) {
                    timestamp = waitNextMillis(lastTimestamp);
                }
            } else {
                sequence = 0L;
            }

            lastTimestamp = timestamp;

            long id = ((timestamp - epoch) << timestampLeftShift)
                    | (machineId << machineIdShift)
                    | sequence;
            return String.valueOf(id);
        } finally {
            lock.unlock();
        }
    }

    private long waitNextMillis(long lastTimestamp) {
        long timestamp = clockProvider.currentTimeMillis();
        while (timestamp <= lastTimestamp) {
            timestamp = clockProvider.currentTimeMillis();
        }
        return timestamp;
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== Distributed ID Generator ===");
        ClockProvider clock = new SystemClockProvider();
        IdGenerationStrategy snowflake = new SnowflakeIdStrategy(1, clock);

        // Thread Pool simulation
        ExecutorService executor = Executors.newFixedThreadPool(4);
        Set<String> generatedIds = ConcurrentHashMap.newKeySet();
        CountDownLatch latch = new CountDownLatch(100);

        for (int i = 0; i < 100; i++) {
            executor.submit(() -> {
                try {
                    String id = snowflake.nextId();
                    generatedIds.add(id);
                } finally {
                    latch.countDown();
                }
            });
        }

        latch.await();
        executor.shutdown();
        System.out.println("Generated unique IDs: " + generatedIds.size() + " / 100");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export interface ClockProvider {
  currentTimeMillis(): number;
}

export class SystemClockProvider implements ClockProvider {
  public currentTimeMillis(): number {
    return Date.now();
  }
}

export interface IdGenerationStrategy {
  nextId(): string;
}

export class UUIDGenerationStrategy implements IdGenerationStrategy {
  public nextId(): string {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }
}

export class SnowflakeIdStrategy implements IdGenerationStrategy {
  private epoch = 1609459200000n; // Custom Epoch: Jan 1, 2021
  private machineIdBits = 10n;
  private sequenceBits = 12n;

  private maxMachineId = -1n ^ (-1n << 10n);
  private sequenceMask = -1n ^ (-1n << 12n);

  private machineIdShift = 12n;
  private timestampLeftShift = 22n;

  private lastTimestamp = -1n;
  private sequence = 0n;

  constructor(
    private machineId: bigint,
    private clockProvider: ClockProvider
  ) {
    if (machineId < 0n || machineId > this.maxMachineId) {
      throw new Error("Machine ID out of range");
    }
  }

  public nextId(): string {
    let timestamp = BigInt(this.clockProvider.currentTimeMillis());

    if (timestamp < this.lastTimestamp) {
      throw new Error(\`Clock moved backwards! Rejecting requests.\`);
    }

    if (timestamp === this.lastTimestamp) {
      this.sequence = (this.sequence + 1n) & this.sequenceMask;
      if (this.sequence === 0n) {
        timestamp = this.waitNextMillis(this.lastTimestamp);
      }
    } else {
      this.sequence = 0n;
    }

    this.lastTimestamp = timestamp;

    const id =
      ((timestamp - this.epoch) << this.timestampLeftShift) |
      (this.machineId << this.machineIdShift) |
      this.sequence;
    return id.toString();
  }

  private waitNextMillis(lastTimestamp: bigint): bigint {
    let timestamp = BigInt(this.clockProvider.currentTimeMillis());
    while (timestamp <= lastTimestamp) {
      timestamp = BigInt(this.clockProvider.currentTimeMillis());
    }
    return timestamp;
  }
}

export function runDriver(): void {
  const clock = new SystemClockProvider();
  const generator = new SnowflakeIdStrategy(1n, clock);
  console.log("Generated Snowflake ID:", generator.nextId());
}
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import time
import uuid
import threading

class ClockProvider:
    def current_time_millis(self) -> int: pass

class SystemClockProvider(ClockProvider):
    def current_time_millis(self) -> int:
        return int(time.time() * 1000)

class IdGenerationStrategy:
    def next_id(self) -> str: pass

class UUIDGenerationStrategy(IdGenerationStrategy):
    def next_id(self) -> str:
        return str(uuid.uuid4())

class SnowflakeIdStrategy(IdGenerationStrategy):
    def __init__(self, machine_id: int, clock_provider: ClockProvider):
        self.epoch = 1609459200000
        self.machine_id_bits = 10
        self.sequence_bits = 12

        self.max_machine_id = -1 ^ (-1 << self.machine_id_bits)
        self.sequence_mask = -1 ^ (-1 << self.sequence_bits)

        self.machine_id_shift = self.sequence_bits
        self.timestamp_left_shift = self.sequence_bits + self.machine_id_bits

        if machine_id < 0 or machine_id > self.max_machine_id:
            raise ValueError("Machine ID out of range")

        self.machine_id = machine_id
        self.clock_provider = clock_provider
        self.last_timestamp = -1
        self.sequence = 0
        self._lock = threading.Lock()

    def next_id(self) -> str:
        with self._lock:
            timestamp = self.clock_provider.current_time_millis()

            if timestamp < self.last_timestamp:
                drift = self.last_timestamp - timestamp
                if drift < 10:
                    time.sleep(drift / 1000.0)
                    timestamp = self.clock_provider.current_time_millis()
                if timestamp < self.last_timestamp:
                    raise RuntimeError("Clock skew detected. Recover impossible.")

            if timestamp == self.last_timestamp:
                self.sequence = (self.sequence + 1) & self.sequence_mask
                if self.sequence == 0:
                    timestamp = self._wait_next_millis(self.last_timestamp)
            else:
                self.sequence = 0

            self.last_timestamp = timestamp

            id_val = ((timestamp - self.epoch) << self.timestamp_left_shift) | \
                     (self.machine_id << self.machine_id_shift) | \
                     self.sequence
            return str(id_val)

    def _wait_next_millis(self, last_timestamp: int) -> int:
        timestamp = self.clock_provider.current_time_millis()
        while timestamp <= last_timestamp:
            timestamp = self.clock_provider.current_time_millis()
        return timestamp
if __name__ == "__main__":
    import concurrent.futures
    print("=== Distributed ID Generator ===")
    clock = SystemClockProvider()
    snowflake = SnowflakeIdStrategy(1, clock)

    generated_ids = set()
    lock = threading.Lock()

    def generate_task():
        try:
            val = snowflake.next_id()
            with lock:
                generated_ids.add(val)
        except Exception:
            pass

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
        futures = [executor.submit(generate_task) for _ in range(100)]
        concurrent.futures.wait(futures)

    print(f"Generated unique IDs: {len(generated_ids)} / 100")
`;

export const content: ProblemContent = {
  slug: "30-distributed-id-gen",
  title: "Distributed ID Generator",
  order: 30,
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
              <li><strong>Resilient Generation Strategies (Strategy Pattern)</strong>: Support switching algorithms (Snowflake vs UUID) based on storage and sortability needs.</li>
              <li><strong>64-Bit k-Sortable Snowflake Layouts</strong>: Bitwise layout structuring timestamp (41 bits), machineId (10 bits), and millisecond sequences (12 bits).</li>
              <li><strong>Clock Skew Safety (Clock Providers)</strong>: Decouple system clocks behind mockable providers, implementing active backoff sleeps.</li>
              <li><strong>Zero Inter-Node Coordination</strong>: Generate unique, collision-free numbers without database sequences.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Automatic NTP Server Sync Sync</strong>: Out-of-scope to sync local server clocks using active NTP daemons.</li>
              <li><strong>No Human-Friendly String Obfuscation</strong>: Generates strict binary BigInt numbers; does not compile readable short hashes.</li>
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
          <p>Structural layout showing generator strategies, mockable clock providers, and layouts:</p>
          <AsciiDiagram diagram={
            `
Domain Class Diagram & Entity Relationships:
======================================================

  ┌──────────────────────────────────────────────────────┐
  │                 SnowflakeIdStrategy                  │
  ├──────────────────────────────────────────────────────┤
  │ - machineId: long                                    │
  │ - clockProvider: ClockProvider                       │
  │ - epoch: long                                        │
  │ - machineIdBits: long                                │
  │ - maxMachineId: long                                 │
  │ - sequenceBits: long                                 │
  │ - machineIdShift: long                               │
  │ - timestampLeftShift: long                           │
  │ - sequenceMask: long                                 │
  │ - lastTimestamp: long                                │
  └──────────────────────────────────────────────────────┘
   │
   ├──► [is-a] implements IdGenerationStrategy
   └──► [has-a] 1 ── uses ──► (1) ClockProvider

  ┌──────────────────────────────────────────────────────┐
  │                 IdGenerationStrategy                 │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: UUIDGenerationStrategy, SnowflakeIdStrategy

  ┌──────────────────────────────────────────────────────┐
  │                    ClockProvider                     │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: SystemClockProvider

`
          } />
          <ul>
            <li><strong>Bit Layout Shifts</strong>: <code>SnowflakeIdStrategy</code> houses constant bit lengths and shifts to build compound ID integers.</li>
            <li><strong>Clock Decoupling</strong>: <code>ClockProvider</code> abstracts system timers for testability.</li>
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
            <li><strong>Strategy Design Pattern (ID generation)</strong>:
              Decoupling ID generation models under an execution interface allows the system to swap algorithms depending on storage requirements with zero impact.
            </li>
            <li><strong>Provider Pattern (Clock Abstractions)</strong>:
              Decoupling millisecond timers behind Clock interfaces prevents dependency coupling (DIP), allowing mock times to be injected simply during testing.
            </li>
            <li><strong>Bitwise Builder Encapsulation</strong>:
              Using direct bitwise shifts ensures maximum speed and memory performance, keeping generator throughput extremely high.
            </li>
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
          <h3>ID Generation Lifecycle</h3>
          <ol>
            <li>Caller requests unique sequence ID: <code>generateId()</code>.</li>
            <li>Read baseline millisecond timestamp: <code>System.currentTimeMillis()</code>.</li>
            <li>If current time is less than last timestamp, calculate drift:
              <ol type="a">
                <li>If brief drift, execute graceful sleep backoff.</li>
                <li>Otherwise, fail-fast and throw skew exception.</li>
              </ol>
            </li>
            <li>If current time matches last timestamp:
              <ol type="a">
                <li>Increment millisecond sequence: <code>(sequence + 1) & sequenceMask</code>.</li>
                <li>If sequence wraps to 0 (all 4096 slots consumed in this millisecond), spin-wait until the next millisecond.</li>
              </ol>
            </li>
            <li>Otherwise, reset sequence to 0.</li>
            <li>Build the 64-bit compound Snowflake ID using bitwise shifts and bitwise OR operators.</li>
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
            Distributed servers request millions of sequential IDs concurrently:
          </p>
          <ul>
            <li><strong>Synchronized Mutex Blocks</strong>: Synchronize generations per JVM node to protect timestamp registers and sequence increments.</li>
            <li><strong>Volatile Clock Registers</strong>: Keep time variables <code>volatile</code> or synchronized to prevent caching issues.</li>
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
          <p>Clean reference designs demonstrating Snowflake generators in java and Python:</p>
          <CodeTabs
            java={javaCode}
            python={pythonCode}
          />
        </div>
      ),
    },
  ],
};
