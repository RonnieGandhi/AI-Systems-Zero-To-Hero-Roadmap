import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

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
    private final long maxTimestamp = -1L ^ (-1L << 41L); // the timestamp field is 41 bits wide

    // Machine ids already claimed in this process. Several processes still need a coordination service.
    private static final Set<Long> CLAIMED_MACHINE_IDS = ConcurrentHashMap.newKeySet();

    private long lastTimestamp = -1L;
    private long sequence = 0L;
    private final ReentrantLock lock = new ReentrantLock();

    public SnowflakeIdStrategy(long machineId, ClockProvider clockProvider) {
        if (machineId < 0 || machineId > maxMachineId) {
            throw new IllegalArgumentException("Machine ID out of range");
        }
        if (!CLAIMED_MACHINE_IDS.add(machineId)) {
            throw new IllegalArgumentException("Machine ID already in use");
        }
        this.machineId = machineId;
        this.clockProvider = clockProvider;
    }

    // Hand the machine id back, for example when a lease ends or the node shuts down.
    public void release() {
        CLAIMED_MACHINE_IDS.remove(machineId);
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

            long elapsed = timestamp - epoch;
            if (elapsed < 0 || elapsed > maxTimestamp) {
                throw new IllegalStateException("Timestamp outside 41-bit range");
            }
            lastTimestamp = timestamp;

            long id = (elapsed << timestampLeftShift)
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

        // A second generator with the same machine id is refused, and a pre-epoch clock is refused.
        try {
            new SnowflakeIdStrategy(1, clock);
        } catch (IllegalArgumentException e) {
            System.out.println("Duplicate machine id rejected: " + e.getMessage());
        }
        try {
            new SnowflakeIdStrategy(2, () -> 1L).nextId();
        } catch (IllegalStateException e) {
            System.out.println("Out of range timestamp rejected: " + e.getMessage());
        }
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

  private maxTimestamp = -1n ^ (-1n << 41n); // the timestamp field is 41 bits wide

  // Machine ids already claimed in this process. Several processes still need a coordination service.
  private static claimedMachineIds = new Set<bigint>();

  private lastTimestamp = -1n;
  private sequence = 0n;

  constructor(
    private machineId: bigint,
    private clockProvider: ClockProvider
  ) {
    if (machineId < 0n || machineId > this.maxMachineId) {
      throw new Error("Machine ID out of range");
    }
    if (SnowflakeIdStrategy.claimedMachineIds.has(machineId)) {
      throw new Error("Machine ID already in use");
    }
    SnowflakeIdStrategy.claimedMachineIds.add(machineId);
  }

  // Hand the machine id back, for example when a lease ends or the node shuts down.
  public release(): void {
    SnowflakeIdStrategy.claimedMachineIds.delete(this.machineId);
  }

  public nextId(): string {
    let timestamp = BigInt(this.clockProvider.currentTimeMillis());

    if (timestamp < this.lastTimestamp) {
      // Clock-skew backoff handling
      const drift = this.lastTimestamp - timestamp;
      if (drift < 10n) {
        // Graceful drift: wait a brief moment
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(drift));
        timestamp = BigInt(this.clockProvider.currentTimeMillis());
      }
      if (timestamp < this.lastTimestamp) {
        throw new Error("Clock moved backwards! Drift exceeds recovery threshold.");
      }
    }

    if (timestamp === this.lastTimestamp) {
      this.sequence = (this.sequence + 1n) & this.sequenceMask;
      if (this.sequence === 0n) {
        timestamp = this.waitNextMillis(this.lastTimestamp);
      }
    } else {
      this.sequence = 0n;
    }

    const elapsed = timestamp - this.epoch;
    if (elapsed < 0n || elapsed > this.maxTimestamp) {
      throw new Error("Timestamp outside 41-bit range");
    }
    this.lastTimestamp = timestamp;

    const id =
      (elapsed << this.timestampLeftShift) |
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

  // A second generator with the same machine id is refused, and a pre-epoch clock is refused.
  try {
    new SnowflakeIdStrategy(1n, clock);
  } catch (e) {
    console.log("Duplicate machine id rejected: " + (e as Error).message);
  }
  try {
    new SnowflakeIdStrategy(2n, { currentTimeMillis: () => 1 }).nextId();
  } catch (e) {
    console.log("Out of range timestamp rejected: " + (e as Error).message);
  }
}


// Run the demo (directly executable).
runDriver();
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
    # Machine ids already claimed in this process. Several processes still need a coordination service.
    _claimed_machine_ids = set()
    _claim_lock = threading.Lock()

    def __init__(self, machine_id: int, clock_provider: ClockProvider):
        self.epoch = 1609459200000
        self.machine_id_bits = 10
        self.sequence_bits = 12

        self.max_machine_id = -1 ^ (-1 << self.machine_id_bits)
        self.sequence_mask = -1 ^ (-1 << self.sequence_bits)
        self.max_timestamp = -1 ^ (-1 << 41)  # the timestamp field is 41 bits wide

        self.machine_id_shift = self.sequence_bits
        self.timestamp_left_shift = self.sequence_bits + self.machine_id_bits

        if machine_id < 0 or machine_id > self.max_machine_id:
            raise ValueError("Machine ID out of range")
        with SnowflakeIdStrategy._claim_lock:
            if machine_id in SnowflakeIdStrategy._claimed_machine_ids:
                raise ValueError("Machine ID already in use")
            SnowflakeIdStrategy._claimed_machine_ids.add(machine_id)

        self.machine_id = machine_id
        self.clock_provider = clock_provider
        self.last_timestamp = -1
        self.sequence = 0
        self._lock = threading.Lock()

    def release(self):
        # Hand the machine id back, for example when a lease ends or the node shuts down.
        with SnowflakeIdStrategy._claim_lock:
            SnowflakeIdStrategy._claimed_machine_ids.discard(self.machine_id)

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

            elapsed = timestamp - self.epoch
            if elapsed < 0 or elapsed > self.max_timestamp:
                raise RuntimeError("Timestamp outside 41-bit range")
            self.last_timestamp = timestamp

            id_val = (elapsed << self.timestamp_left_shift) | \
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

    # A second generator with the same machine id is refused, and a pre-epoch clock is refused.
    try:
        SnowflakeIdStrategy(1, clock)
    except ValueError as e:
        print(f"Duplicate machine id rejected: {e}")

    class PreEpochClock(ClockProvider):
        def current_time_millis(self) -> int:
            return 1

    try:
        SnowflakeIdStrategy(2, PreEpochClock()).next_id()
    except RuntimeError as e:
        print(f"Out of range timestamp rejected: {e}")
`;

export const content: ProblemContent = {
  slug: "30-distributed-id-gen",
  quickCard: {
    kind: "lld",
    entities: [
      "IdGenerationStrategy",
      "SnowflakeIdStrategy",
      "UUIDGenerationStrategy",
      "ClockProvider",
      "SystemClockProvider",
    ],
    patterns: [
      { pattern: "Strategy", where: "`IdGenerationStrategy` swaps `SnowflakeIdStrategy` and `UUIDGenerationStrategy` behind `nextId()` with no caller change." },
      { pattern: "Dependency Inversion", where: "`SnowflakeIdStrategy` reads time only via an injected `ClockProvider`, so tests feed a mock clock to force skew." },
    ],
    keyIdea: "Pack three counters into one 64-bit number with shifts and OR: 41-bit timestamp from a custom epoch, 10-bit machine id, 12-bit sequence. Ids are unique across nodes with zero coordination and roughly sortable by time.",
    hazard: "The clock moving backwards repeats a timestamp and duplicates ids. `nextId()` runs under a lock, sleeps a small drift and rechecks, then throws if still behind. A sequence wrap to 0 spin-waits for the next millisecond.",
    extensions: [
      "Add a ULID style generator as one more `IdGenerationStrategy`.",
      "Replace the mutex with a CAS loop on a packed timestamp and sequence state for higher throughput.",
      "Hand out the 10-bit machine id from a coordination service instead of static config, since the in-process registry cannot see other nodes.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "The clock jumps back by 5 ms in the middle of a burst. What does nextId do?",
        answer: "In SnowflakeIdStrategy.nextId, timestamp is below lastTimestamp, so drift is 5 and less than 10. The code sleeps for the drift while holding the lock, reads the clock again, and carries on if the clock has caught up. If it is still behind, it throws IllegalStateException. So small skew costs a short pause and every other caller waits behind that lock, while larger skew fails loudly. Failing is better than a duplicate id.",
        level: "senior",
      },
      {
        question: "How do you test the skew path without real sleeping or flaky timing?",
        answer: "ClockProvider is injected, so write a ScriptedClock that returns a list of values, for example 1000, 1000, 995, 1000 for a 5 ms backward step. Call nextId and assert it succeeds and the ids are strictly increasing. Then script 1000 followed by 900 and assert IllegalStateException. For sequence wrap, return the same value 4097 times and assert the id uses the next millisecond. The mock keeps all of this deterministic.",
        level: "senior",
      },
      {
        question: "Two nodes are accidentally started with the same machineId. What does the code catch and what does it miss?",
        answer: "The constructor checks the range from 0 to maxMachineId and then adds the id to the static CLAIMED_MACHINE_IDS set, so a second generator with the same id in one process throws. Two separate processes still collide, because that set is local and nothing detects a repeat of the same millisecond and sequence. The seam is the constructor argument. Take it from a coordination service that leases ids with a heartbeat. The cost is a startup dependency, and an expired lease must stop the generator and call release.",
        level: "staff",
      },
      {
        question: "The sequence hits 4096 in one millisecond. Who pays?",
        answer: "When the 12 bit sequence wraps to 0, nextId calls waitNextMillis, which spins on the clock until the time moves past lastTimestamp, all while holding the lock. That caps one node at about 4096 ids per millisecond, and during the spin every other thread waits. The spin burns a CPU for under a millisecond, which is acceptable. If you need more, give the node more machine id bits or run several generators with distinct ids.",
        level: "staff",
      },
      {
        question: "Throughput is not enough with the ReentrantLock. How would you change it?",
        answer: "Pack the last timestamp and the sequence into one long held in an AtomicLong, and run a compareAndSet loop that computes the next pair, so threads no longer queue on a lock. The sequence wrap and the backward clock handling must move into that loop, and the Thread.sleep must come out, because sleeping inside a retry loop is wrong. The cost is harder code to reason about, so only do it after measuring the lock as the bottleneck.",
        level: "staff",
      },
      {
        question: "Why Strategy for UUID versus Snowflake, and what do callers lose?",
        answer: "IdGenerationStrategy.nextId hides the algorithm, so a caller can swap UUIDGenerationStrategy for SnowflakeIdStrategy with no change, and a ULID class is one more implementation. What callers lose is anything specific to the algorithm. UUID values are random with no time order and take 36 characters, while Snowflake ids are sortable by time and fit in 64 bits. A caller that relies on ordering for a database index must know which strategy it holds.",
        level: "senior",
      },
      {
        question: "Does the id format run out, and what is the failure mode?",
        answer: "The timestamp field is 41 bits of milliseconds after the 2021 epoch, which lasts about 69 years, so around 2090. nextId computes elapsed as timestamp minus epoch and throws IllegalStateException if it is negative or above maxTimestamp, so a clock set before the epoch or past the range fails early instead of producing a corrupt id. The guard only turns silent corruption into an error. A real fix needs a new epoch, and old and new ids need a migration plan.",
        level: "senior",
      },
    ],
  },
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
              <li><strong>Clock Skew Safety (Clock Providers)</strong>: Decouple system clocks behind mockable providers. A small backward drift triggers a sleep and recheck, and a larger one throws.</li>
              <li><strong>Zero Inter-Node Coordination</strong>: Generate unique, collision-free numbers without database sequences. Each process refuses a machine id it has already claimed, so the operator must still assign distinct ids per node.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Automatic NTP Server Sync</strong>: Out-of-scope to sync local server clocks using active NTP daemons.</li>
              <li><strong>No Human-Friendly String Obfuscation</strong>: Generates plain 64-bit numbers as strings and does not build readable short hashes.</li>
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
          <p>Generation is a strategy, so Snowflake and UUID implement a common interface and callers stay agnostic. The Snowflake strategy reads time only through a clock provider, which keeps it deterministic under test and lets clock-skew handling live in one place. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Distributed ID Generator  ·  UML Class Diagram
========================================================================================================

  ┌──────────────────────┐
  │     «interface»      │
  │ IdGenerationStrategy │
  ├──────────────────────┤
  │ + nextId(): String   │
  └───────────────△──────┘
                  ┊
       implements ┊
                  ├───────────────────────────────────────────────────────┐
                  ┊                                                       ┊
  ┌───────────────┴────────────────────────────────────┐      ┌───────────┴────────────┐
  │                SnowflakeIdStrategy                 │      │ UUIDGenerationStrategy │
  ├────────────────────────────────────────────────────┤      ├────────────────────────┤
  │ - machineId: long                                  │      │ + nextId(): String     │
  │ - clockProvider: ClockProvider                     │      └────────────────────────┘
  │ - epoch, timestampLeftShift: long                  │
  │ - machineIdShift, sequenceMask: long               │
  │ - lastTimestamp, sequence: long                    │
  │ - lock: ReentrantLock                              │
  ├────────────────────────────────────────────────────┤
  │ + nextId(): String  «AHA bit-pack + skew backoff»  │
  │ - waitNextMillis(last): long                       │
  └────────────────────────────┬───────────────────────┘
                               │ uses
                               ▼
                ┌──────────────────────────────┐
                │         «interface»          │
                │        ClockProvider         │
                ├──────────────────────────────┤
                │ + currentTimeMillis(): long  │
                └──────────────△───────────────┘
                               ┊
                    implements ┊
                               ┊
                ┌──────────────┴───────────────┐
                │     SystemClockProvider      │
                ├──────────────────────────────┤
                │ + currentTimeMillis(): long  │
                └──────────────────────────────┘

  64-bit id:  [ 1 sign ][ 41 timestamp ][ 10 machineId ][ 12 sequence ]

  AHA: on backward clock drift, sleep the drift and recheck; if it still exceeds the
  threshold, FAIL rather than risk a duplicate id (correctness over availability).

  Legend:   ──▶ uses    △── implements interface
`} />
          <ul>
            <li><strong>Swappable generators</strong>: <code>IdGenerationStrategy</code> lets the service pick k-sortable Snowflake ids or random UUIDs without touching callers.</li>
            <li><strong>Injected clock</strong>: <code>SnowflakeIdStrategy</code> depends on <code>ClockProvider</code> rather than the wall clock, so skew tests inject a mock time.</li>
            <li><strong>Bitwise layout in one class</strong>: the shifts and masks that pack timestamp, machine id, and sequence live entirely inside the Snowflake strategy.</li>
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
            <li><strong>Dependency Inversion (Clock Abstraction)</strong>:
              <code>SnowflakeIdStrategy</code> depends on the <code>ClockProvider</code> interface rather than the system clock, so a mock clock can be injected in tests.
            </li>
            <li><strong>Encapsulated bit layout</strong>:
              The shifts and masks that pack timestamp, machine id and sequence live only inside <code>SnowflakeIdStrategy</code>, so callers see an opaque string id. This is encapsulation rather than a Builder.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Snowflake Bit Packing & Clock-Skew Backoff",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A Snowflake id is a single 64-bit number that is unique across machines with zero coordination, and roughly sortable by time. The trick is packing three independent counters into one integer with bit shifts.</p>
          <h3>The 64-Bit Layout</h3>
          <p>One sign bit stays zero to keep the number positive. The next 41 bits hold milliseconds since a custom epoch, which buys about 69 years of range. The following 10 bits identify the machine, allowing 1024 nodes. The final 12 bits are a per-millisecond sequence, allowing 4096 ids per machine per millisecond. The generator throws if the elapsed time does not fit in the 41 bits. The id is assembled by shifting the timestamp left by 22 bits, the machine id left by 12, and OR-ing in the sequence.</p>
          <h3>Guaranteeing Uniqueness Within a Millisecond</h3>
          <ol>
            <li>Read the current millisecond from the clock provider.</li>
            <li>If it equals the last timestamp, increment the sequence masked to 12 bits.</li>
            <li>If that sequence wraps to zero, all 4096 slots for this millisecond are exhausted, so spin-wait until the clock advances to the next millisecond.</li>
            <li>If the millisecond is new, reset the sequence to zero.</li>
          </ol>
          <h3>Clock-Skew Backoff</h3>
          <p>The dangerous case is the clock moving backwards, which would let a repeated timestamp collide with already-issued ids. If the backward drift is tiny, the generator sleeps for exactly that drift and rechecks. If the drift still exceeds the recovery threshold, it fails fast rather than risk a duplicate. The aha moment is that correctness is defended by refusing to generate rather than by guessing, because a duplicate id is far worse than a brief error.</p>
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
            <li>Caller requests a unique id: <code>nextId()</code>.</li>
            <li>Read the current millisecond from the injected clock: <code>clockProvider.currentTimeMillis()</code>.</li>
            <li>If current time is less than last timestamp, calculate drift:
              <ol type="a">
                <li>If the drift is under 10 ms, sleep for the drift and read the clock again.</li>
                <li>If the clock is still behind, fail fast and throw a skew exception.</li>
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
            Many threads on one node request ids at the same time, and two of them must never read the same timestamp and sequence pair.
          </p>
          <ul>
            <li><strong>One lock per generator</strong>: In Java, <code>SnowflakeIdStrategy.nextId()</code> holds a <code>ReentrantLock</code> around the whole read, compare, sequence update and bit-pack. Because <code>lastTimestamp</code> and <code>sequence</code> are only touched under that lock, they need no <code>volatile</code>. Python does the same with <code>threading.Lock</code>.</li>
            <li><strong>No cross-node coordination</strong>: Uniqueness between nodes comes from the machine id bits, so only the per-node lock is needed.</li>
            <li><strong>Stateless UUID strategy</strong>: <code>UUIDGenerationStrategy</code> keeps no shared state and needs no lock.</li>
            <li><strong>Known limitations</strong>: The skew sleep and the spin-wait run while the lock is held, so other callers wait. The TypeScript blueprint is single-threaded and needs no lock.</li>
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
          <p>Clean reference designs demonstrating Snowflake generators with clock-skew backoff in Java, TypeScript, and Python.</p>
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
          <p>A distributed id generator is an infrastructure primitive that leans on strategy swapping and dependency injection, so it connects to other infrastructure and concurrency designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> is another concurrent infrastructure component built around clock-driven math.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/10-in-memory-kv-store" className="content-internal-link">In-Memory Key-Value Store</Link> is a companion infrastructure building block that also prizes lock-efficient throughput.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/32-job-scheduler" className="content-internal-link">Job Scheduler</Link> similarly depends on an injectable clock for deterministic timing.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> swaps the id generation algorithm behind one interface.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/dependencyinversion" className="content-internal-link">Dependency Inversion</Link> injects the clock provider so time is mockable.</li>
          </ul>
        </div>
      ),
    },
  ],
};
