import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { LazySimulator } from "@/content/machine-coding/simulators";

export const title = "Log Search (ELK-style)";
export const summary = "Design an ELK-style log ingestion and search system with time-based index rotation, hot-warm-cold tier management, full-text log search, and aggregation queries.";
export const category = "DevOps";
export const difficulty = 4;
export const keyFocus = "Index Rotation, Hot-Warm";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

enum StorageTier { HOT, WARM, COLD, PURGED }

class LogEvent {
    private final String id;
    private final long timestamp;
    private final String level;
    private final String message;
    private final String service;

    public LogEvent(long timestamp, String level, String message, String service) {
        this.id = UUID.randomUUID().toString();
        this.timestamp = timestamp;
        this.level = level;
        this.message = message;
        this.service = service;
    }

    public String getId() { return id; }
    public long getTimestamp() { return timestamp; }
    public String getLevel() { return level; }
    public String getMessage() { return message; }
    public String getService() { return service; }
}

class IndexSegment {
    private final String id;
    private final long startTime;
    private final long endTime;
    private volatile StorageTier tier = StorageTier.HOT; // written under the engine lock, read without it
    private final List<LogEvent> logs = new CopyOnWriteArrayList<>();
    private final ConcurrentHashMap<String, List<LogEvent>> invertedIndex = new ConcurrentHashMap<>();

    public IndexSegment(String id, long startTime, long endTime) {
        this.id = id;
        this.startTime = startTime;
        this.endTime = endTime;
    }

    public void index(LogEvent log) {
        logs.add(log);
        String[] tokens = log.getMessage().toLowerCase().split("\\s+");
        for (String token : tokens) {
            invertedIndex.computeIfAbsent(token, k -> new CopyOnWriteArrayList<>()).add(log);
        }
    }

    public List<LogEvent> search(String keyword) {
        List<LogEvent> postings = invertedIndex.get(keyword.toLowerCase());
        return postings == null ? Collections.emptyList() : Collections.unmodifiableList(postings);
    }

    public String getId() { return id; }
    public long getStartTime() { return startTime; }
    public long getEndTime() { return endTime; }
    public StorageTier getTier() { return tier; }
    public void setTier(StorageTier tier) { this.tier = tier; }
    public List<LogEvent> getLogs() { return Collections.unmodifiableList(logs); }

    // A snapshot of the posting lists, each one read-only, so a caller cannot change the live index.
    public Map<String, List<LogEvent>> getInvertedIndex() {
        Map<String, List<LogEvent>> snapshot = new HashMap<>();
        invertedIndex.forEach((token, postings) -> snapshot.put(token, Collections.unmodifiableList(postings)));
        return Collections.unmodifiableMap(snapshot);
    }
}

class LogSearchEngine {
    private final List<IndexSegment> segments = new CopyOnWriteArrayList<>();
    private IndexSegment currentHotSegment;
    private final long rotationIntervalMs;
    private int segmentSeq = 0; // ids never repeat after purged segments leave the list

    public LogSearchEngine(long rotationIntervalMs) {
        this.rotationIntervalMs = rotationIntervalMs;
        rotate(); // Initialize first segment
    }

    public synchronized void ingest(LogEvent log) {
        if (log.getTimestamp() > currentHotSegment.getEndTime()) {
            rotate();
        }
        currentHotSegment.index(log);
    }

    public synchronized void rotate() {
        long now = System.currentTimeMillis();
        String nextId = "idx-" + (++segmentSeq);
        IndexSegment next = new IndexSegment(nextId, now, now + rotationIntervalMs);
        segments.add(next);
        currentHotSegment = next;
        
        // Migrate older segments across storage tiers
        manageTiers();
    }

    public synchronized void manageTiers() {
        manageTiers(System.currentTimeMillis());
    }

    public synchronized void manageTiers(long now) {
        for (IndexSegment segment : segments) {
            if (segment == currentHotSegment) continue;
            long age = now - segment.getEndTime();

            // Storage tier thresholds based on time age (simulated thresholds)
            if (age > 5000L) {
                segment.setTier(StorageTier.PURGED);
            } else if (age > 3000L) {
                segment.setTier(StorageTier.COLD);
            } else if (age > 1000L) {
                segment.setTier(StorageTier.WARM);
            }
        }
        // PURGED segments leave the list, so their memory can be reclaimed
        segments.removeIf(segment -> segment.getTier() == StorageTier.PURGED);
    }

    public List<LogEvent> query(String keyword, long start, long end) {
        List<LogEvent> results = new ArrayList<>();
        for (IndexSegment segment : segments) {
            if (segment.getTier() == StorageTier.PURGED) continue;

            // Target segment only if query range overlaps segment time
            if (segment.getStartTime() <= end && segment.getEndTime() >= start) {
                // The segment overlaps the window, but its events may still fall outside it
                for (LogEvent event : segment.search(keyword)) {
                    if (event.getTimestamp() >= start && event.getTimestamp() <= end) {
                        results.add(event);
                    }
                }
            }
        }
        return results;
    }

    public List<IndexSegment> getSegments() {
        return Collections.unmodifiableList(segments);
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== ELK-STYLE LOG SEARCH ENGINE SIMULATION ===");
        // Rotation every 1000 milliseconds for fast testing
        LogSearchEngine engine = new LogSearchEngine(1000L);

        // Ingest into first HOT index segment
        System.out.println("Ingesting logs into hot segment...");
        long t1 = System.currentTimeMillis();
        engine.ingest(new LogEvent(t1, "INFO", "gateway server initialized successfully", "gateway"));
        engine.ingest(new LogEvent(t1 + 100, "ERROR", "database connection timeout occurred", "auth-service"));
        
        // Wait to trigger index rotation
        Thread.sleep(1200L);
        System.out.println("\\nIngesting logs post-rotation...");
        long t2 = System.currentTimeMillis();
        engine.ingest(new LogEvent(t2, "WARN", "high cpu utilization threshold warning", "checkout-service"));
        engine.ingest(new LogEvent(t2 + 100, "INFO", "user transaction processed successfully", "payment-service"));

        // Wait to trigger tier shifts
        Thread.sleep(2000L);
        System.out.println("\\nTriggering explicit segment rotation to process migrations...");
        engine.rotate();

        // Print Segment Tiers
        System.out.println("\\n--- Segment Tiers Assessment ---");
        for (IndexSegment seg : engine.getSegments()) {
            System.out.println("Segment " + seg.getId() + " | Tier: " + seg.getTier() + " | Logs count: " + seg.getLogs().size());
        }

        // Full text search querying
        System.out.println("\\n--- Querying 'database' over time range ---");
        List<LogEvent> databaseLogs = engine.query("database", t1 - 1000, t2 + 2000);
        for (LogEvent log : databaseLogs) {
            System.out.println("[" + log.getLevel() + "] " + log.getService() + ": " + log.getMessage());
        }

        System.out.println("\\n--- Querying 'successfully' over time range ---");
        List<LogEvent> successfulLogs = engine.query("successfully", t1 - 1000, t2 + 2000);
        for (LogEvent log : successfulLogs) {
            System.out.println("[" + log.getLevel() + "] " + log.getService() + ": " + log.getMessage());
        }

        System.out.println("\\n--- Query window that only overlaps the segment, not the event ---");
        List<LogEvent> narrow = engine.query("database", t1 + 500, t1 + 900);
        System.out.println("'database' events in the narrow window: " + narrow.size());

        System.out.println("\\n--- Purging segments that are past retention ---");
        engine.manageTiers(t2 + 10000L);
        System.out.println("Segments after purge: " + engine.getSegments().size());

        System.out.println("\\nSimulation completed successfully.");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum StorageTier {
  HOT = "HOT",
  WARM = "WARM",
  COLD = "COLD",
  PURGED = "PURGED",
}

export interface LogEvent {
  id: string;
  timestamp: number;
  level: "INFO" | "WARN" | "ERROR";
  message: string;
  service: string;
}

export class IndexSegment {
  public tier: StorageTier = StorageTier.HOT;
  public logs: LogEvent[] = [];
  public invertedIndex = new Map<string, LogEvent[]>();

  constructor(
    public id: string,
    public startTime: number,
    public endTime: number
  ) {}

  public index(log: LogEvent): void {
    this.logs.push(log);
    const tokens = log.message.toLowerCase().split(" ");
    for (const token of tokens) {
      if (!this.invertedIndex.has(token)) {
        this.invertedIndex.set(token, []);
      }
      this.invertedIndex.get(token)!.push(log);
    }
  }

  public search(keyword: string): LogEvent[] {
    return this.invertedIndex.get(keyword.toLowerCase()) || [];
  }
}

export class LogSearchEngine {
  private segments: IndexSegment[] = [];
  private currentHotSegment!: IndexSegment;

  private segmentSeq = 0; // ids never repeat after purged segments leave the list

  constructor(private rotationIntervalMs: number, startTime?: number) {
    this.rotate(startTime);
  }

  public ingest(level: "INFO" | "WARN" | "ERROR", message: string, service: string, customTime?: number): void {
    const now = customTime !== undefined ? customTime : Date.now();
    if (now > this.currentHotSegment.endTime) {
      this.rotate(now);
    }

    const log: LogEvent = {
      id: Math.random().toString(36).substring(2, 9),
      timestamp: now,
      level,
      message,
      service,
    };
    this.currentHotSegment.index(log);
  }

  public rotate(customNow?: number): void {
    const now = customNow !== undefined ? customNow : Date.now();
    const nextId = "idx-" + ++this.segmentSeq;
    const next = new IndexSegment(nextId, now, now + this.rotationIntervalMs);
    this.segments.push(next);
    this.currentHotSegment = next;
    this.manageTiers(now);
  }

  public manageTiers(customNow?: number): void {
    const now = customNow !== undefined ? customNow : Date.now();
    for (const segment of this.segments) {
      if (segment === this.currentHotSegment) continue;
      const age = now - segment.endTime;

      if (age > 5000) {
        segment.tier = StorageTier.PURGED;
      } else if (age > 3000) {
        segment.tier = StorageTier.COLD;
      } else if (age > 1000) {
        segment.tier = StorageTier.WARM;
      }
    }
    // PURGED segments leave the list, so their memory can be reclaimed
    this.segments = this.segments.filter(segment => segment.tier !== StorageTier.PURGED);
  }

  public query(keyword: string, start: number, end: number): LogEvent[] {
    const results: LogEvent[] = [];
    for (const segment of this.segments) {
      if (segment.tier === StorageTier.PURGED) continue;
      if (segment.startTime <= end && segment.endTime >= start) {
        // The segment overlaps the window, but its events may still fall outside it
        results.push(...segment.search(keyword).filter(event => event.timestamp >= start && event.timestamp <= end));
      }
    }
    return results;
  }

  public getSegments(): IndexSegment[] {
    return [...this.segments];
  }
}

export function runDemo(): void {
  console.log("=== ELK-STYLE LOG SEARCH ENGINE RUNNER (TS) ===");
  const t1 = 1000000;
  const engine = new LogSearchEngine(1000, t1); // Quick rotation for demo

  console.log("Ingesting logs into hot segment...");
  engine.ingest("INFO", "gateway server initialized successfully", "gateway", t1);
  engine.ingest("ERROR", "database connection timeout occurred", "auth-service", t1 + 100);

  console.log("Ingesting logs post-rotation...");
  const t2 = t1 + 1200;
  engine.ingest("WARN", "high cpu utilization threshold warning", "checkout-service", t2);
  engine.ingest("INFO", "user transaction processed successfully", "payment-service", t2 + 100);

  // Trigger explicit migrations
  const t3 = t2 + 2500;
  engine.rotate(t3);

  console.log("\\n--- Segment Tiers Assessment ---");
  for (const seg of engine.getSegments()) {
    console.log("Segment " + seg.id + " | Tier: " + seg.tier + " | Logs count: " + seg.logs.length);
  }

  console.log("\\n--- Querying 'database' ---");
  const databaseLogs = engine.query("database", t1 - 1000, t2 + 2000);
  databaseLogs.forEach(log => {
    console.log("[" + log.level + "] " + log.service + ": " + log.message);
  });

  console.log("\\n--- Querying 'successfully' ---");
  const successfulLogs = engine.query("successfully", t1 - 1000, t2 + 2000);
  successfulLogs.forEach(log => {
    console.log("[" + log.level + "] " + log.service + ": " + log.message);
  });

  console.log("\\n--- Query window that only overlaps the segment, not the event ---");
  const narrow = engine.query("database", t1 + 500, t1 + 900);
  console.log("'database' events in the narrow window: " + narrow.length);

  console.log("\\n--- Purging segments that are past retention ---");
  engine.manageTiers(t2 + 10000);
  console.log("Segments after purge: " + engine.getSegments().length);
}


// Run the demo (directly executable).
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import uuid
from enum import Enum
from typing import List, Dict, Set, Optional

class StorageTier(Enum):
    HOT = "HOT"
    WARM = "WARM"
    COLD = "COLD"
    PURGED = "PURGED"

class LogEvent:
    def __init__(self, level: str, message: str, service: str, timestamp: int):
        self.id = str(uuid.uuid4())
        self.timestamp = timestamp
        self.level = level
        self.message = message
        self.service = service

class IndexSegment:
    def __init__(self, segment_id: str, start_time: int, end_time: int):
        self.id = segment_id
        self.start_time = start_time
        self.end_time = end_time
        self.tier = StorageTier.HOT
        self.logs: List[LogEvent] = []
        self.inverted_index: Dict[str, List[LogEvent]] = {}

    def index(self, log: LogEvent):
        self.logs.append(log)
        tokens = log.message.lower().split()
        for token in tokens:
            if token not in self.inverted_index:
                self.inverted_index[token] = []
            self.inverted_index[token].append(log)

    def search(self, keyword: str) -> List[LogEvent]:
        return self.inverted_index.get(keyword.lower(), [])

class LogSearchEngine:
    def __init__(self, rotation_interval_ms: int, start_time: int = None):
        self.segments: List[IndexSegment] = []
        self.rotation_interval_ms = rotation_interval_ms
        self.current_hot_segment = None
        self.segment_seq = 0  # ids never repeat after purged segments leave the list
        self.rotate(start_time)

    def ingest(self, level: str, message: str, service: str, custom_time: int = None):
        now = custom_time if custom_time is not None else int(time.time() * 1000)
        if now > self.current_hot_segment.end_time:
            self.rotate(now)
        log = LogEvent(level, message, service, now)
        self.current_hot_segment.index(log)

    def rotate(self, custom_now: int = None):
        now = custom_now if custom_now is not None else int(time.time() * 1000)
        self.segment_seq += 1
        next_id = "idx-" + str(self.segment_seq)
        next_seg = IndexSegment(next_id, now, now + self.rotation_interval_ms)
        self.segments.append(next_seg)
        self.current_hot_segment = next_seg
        self.manage_tiers(now)

    def manage_tiers(self, custom_now: int = None):
        now = custom_now if custom_now is not None else int(time.time() * 1000)
        for seg in self.segments:
            if seg == self.current_hot_segment:
                continue
            age = now - seg.end_time
            if age > 5000:
                seg.tier = StorageTier.PURGED
            elif age > 3000:
                seg.tier = StorageTier.COLD
            elif age > 1000:
                seg.tier = StorageTier.WARM
        # PURGED segments leave the list, so their memory can be reclaimed
        self.segments = [seg for seg in self.segments if seg.tier != StorageTier.PURGED]

    def query(self, keyword: str, start: int, end: int) -> List[LogEvent]:
        results = []
        for seg in self.segments:
            if seg.tier == StorageTier.PURGED:
                continue
            if seg.start_time <= end and seg.end_time >= start:
                # The segment overlaps the window, but its events may still fall outside it
                results.extend(e for e in seg.search(keyword) if start <= e.timestamp <= end)
        return results

if __name__ == '__main__':
    print("=== ELK-STYLE LOG SEARCH ENGINE RUNNER (PYTHON) ===")
    t1 = 1000000000000
    engine = LogSearchEngine(rotation_interval_ms=1000, start_time=t1)
    print("Ingesting logs into t1 hotspot...")
    engine.ingest("INFO", "gateway server initialized successfully", "gateway", custom_time=t1)
    engine.ingest("ERROR", "database connection timeout occurred", "auth-service", custom_time=t1 + 100)
    
    t2 = t1 + 1200
    print("Ingesting logs post-rotation...")
    engine.ingest("WARN", "high cpu utilization threshold warning", "checkout-service", custom_time=t2)
    engine.ingest("INFO", "user transaction processed successfully", "payment-service", custom_time=t2 + 100)
    
    t3 = t2 + 2500
    engine.rotate(custom_now=t3)
    
    print("\\n--- Segment Tiers Assessment ---")
    for seg in engine.segments:
        print("Segment {} | Tier: {} | Logs count: {}".format(seg.id, seg.tier.value, len(seg.logs)))
        
    print("\\n--- Querying 'database' ---")
    database_logs = engine.query("database", t1 - 1000, t2 + 2000)
    for log in database_logs:
        print("[{}] {}: {}".format(log.level, log.service, log.message))
        
    print("\\n--- Querying 'successfully' ---")
    successful_logs = engine.query("successfully", t1 - 1000, t2 + 2000)
    for log in successful_logs:
        print("[{}] {}: {}".format(log.level, log.service, log.message))

    print("\\n--- Query window that only overlaps the segment, not the event ---")
    narrow = engine.query("database", t1 + 500, t1 + 900)
    print("'database' events in the narrow window: {}".format(len(narrow)))

    print("\\n--- Purging segments that are past retention ---")
    engine.manage_tiers(t2 + 10000)
    print("Segments after purge: {}".format(len(engine.segments)))
`;

export const content: ProblemContent = {
  slug: "101-log-search-elk",
  quickCard: {
    kind: "lld",
    entities: [
      "LogSearchEngine",
      "IndexSegment",
      "LogEvent",
      "StorageTier",
    ],
    patterns: [
      { pattern: "Inverted index", where: "Each `IndexSegment` maps lowercase tokens to the events that contain them." },
      { pattern: "Time-partitioned segments", where: "`query()` removes segments outside the time window before searching." },
      { pattern: "Tier lifecycle enum", where: "`manageTiers()` changes `StorageTier` by segment age and removes purged segments." },
    ],
    keyIdea: "A log segment closes when a timestamp passes its end boundary. Queries skip segments outside the requested time range, then search the inverted index in the remaining segments.",
    hazard: "Two writers could rotate the same segment together. `ingest()` checks the boundary and rotates under synchronization. Queries read stable snapshots. Python has no lock.",
    extensions: [
      "Rotate a segment when either its time or size limit is reached.",
      "Support AND and OR keyword queries by combining posting lists.",
      "Run `manageTiers()` on a schedule with configurable age thresholds.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Two ingest threads both see a log past the hot segment's end. What exactly stops a double rotation in Java?",
        answer: "ingest, rotate and manageTiers are all synchronized on the LogSearchEngine, so the boundary check, the call to rotate and the index write happen as one step. The second thread waits, then sees the new currentHotSegment end time and does not rotate again. The nested calls work because intrinsic locks are reentrant. The cost is that every ingest, including tokenizing, queues on one lock, so write throughput is single threaded.",
        level: "senior",
      },
      {
        question: "Queries run without a lock. Why is that safe, and what is the price?",
        answer: "query iterates segments, and the segments list, each logs list and every posting list are CopyOnWriteArrayList, so iteration uses an immutable snapshot and a rotation cannot throw ConcurrentModificationException. The inverted index is a ConcurrentHashMap, so computeIfAbsent creates each posting list once. The price lands on writes. Each add copies the whole array, so a posting list for a common token like error gets slower as it grows. It suits read heavy data, and logs are write heavy.",
        level: "senior",
      },
      {
        question: "query takes a time range. How does it keep events outside the range out of the result, and what is the cost?",
        answer: "query first skips segments whose start and end do not overlap the window, then filters each posting list returned by IndexSegment.search by LogEvent.getTimestamp against start and end. So an event inside an overlapping segment but outside the window is dropped. The cost is a pass over each matching posting list. Better, keep postings sorted by timestamp so a binary search finds the window edges without scanning the whole list.",
        level: "staff",
      },
      {
        question: "manageTiers now removes PURGED segments from the list. What races and gaps remain?",
        answer: "manageTiers marks old segments PURGED and then calls segments.removeIf inside the synchronized method, so the list no longer grows forever. A query holding an older snapshot may still read a removed segment, which is harmless while the segment is only garbage collected after release. Segment ids come from a counter, not the list size, so they never repeat. If purge also deletes files, add a reference count so an in flight query finishes first.",
        level: "staff",
      },
      {
        question: "Add AND and OR for multiple keywords. Where does that go?",
        answer: "IndexSegment.search takes one keyword and returns one posting list, so I add a query object with a list of terms and an operator, and a method on IndexSegment that combines posting lists. AND intersects lists, ideally starting from the shortest one, and OR merges them and removes duplicates by LogEvent id. LogSearchEngine.query keeps its time pruning and passes the query object down. The cost is that posting lists need a stable order, such as by timestamp, for cheap merging.",
        level: "senior",
      },
      {
        question: "How do you test rotation and tiering without Thread.sleep?",
        answer: "The engine reads System.currentTimeMillis in rotate and manageTiers and the demo sleeps for real seconds, which is slow and flaky. I would inject a clock into LogSearchEngine and use a fake one that a test advances. Then ingest a log, advance past the end, ingest again and assert two segments exist. Advance further and call manageTiers to assert WARM, COLD and PURGED transitions. For the race, use a CountDownLatch with many threads ingesting past the boundary and assert only one new segment appears.",
        level: "senior",
      },
      {
        question: "Rotation is triggered by log timestamps but new segments use the wall clock. What problems does that cause?",
        answer: "ingest compares log.getTimestamp with the current segment end, but rotate builds the next IndexSegment from System.currentTimeMillis. A late or backfilled log with an old timestamp goes into the current hot segment anyway, and a log far in the future rotates only one segment, leaving a gap. Segment ranges then do not match event times, which hurts query pruning. I would take segment bounds from the event timestamp, or route events to the segment that owns their time.",
        level: "staff",
      },
    ],
  },
  title: "Log Search (ELK-style)",
  order: 101,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Specifications</h3>
            <ul>
              <li><strong>Time-based Index Rotation</strong>: Seal indices and launch fresh segments dynamically as query timelines progress.</li>
              <li><strong>Hot, Warm, and Cold storage tiers</strong>: Move older segments across storage mediums, from fast SSD to HDD and then to cloud object storage, based on index age.</li>
              <li><strong>Inverted Index Keyword Search</strong>: Parse and tokenize incoming messages to build fast index references for text searching.</li>
              <li><strong>Unified Query routing</strong>: Route query requests only to index segments overlapping with the target range.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Log Ingestion Structure",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The engine appends logs to a current hot segment and, when the time boundary is crossed, seals it and opens a fresh one while migrating older segments across storage tiers. A query prunes to the segments whose time range overlaps the window, hits each segment's inverted index, and keeps only events whose own timestamp is in the window.</p>
          <AsciiDiagram diagram={`
Log Search (ELK-style)  ·  UML Class Diagram
========================================================================================================================

                                           ┌───────────────────────────────────────────────┐
                                           │                LogSearchEngine                │
                                           ├───────────────────────────────────────────────┤
                                           │ - segments: List<IndexSegment>                │
                                           │ - currentHotSegment: IndexSegment             │
                                           │ - rotationIntervalMs: long                    │
                                           ├───────────────────────────────────────────────┤
                                           │ + ingest(log)  «rotate on boundary»           │
                                           │ + rotate()  seal + open new hot               │
                                           │ + manageTiers(now)  ages, drops purged        │
                                           │ + query(keyword, start, end) «prune + filter» │
                                           └───────────────────────┬───────────────────────┘
                                                                   │
                          ┌────────────────────────────────────────┴────────┬────────────────────────────────┐
                          │ owns segments                                   │ indexes                        │ tier state
                          ▼                                                 ▼                                ▼
  ┌───────────────────────────────────────────────┐      ┌────────────────────────────────────┐      ┌───────────────┐
  │                 IndexSegment                  │      │              LogEvent              │      │     enum      │
  ├───────────────────────────────────────────────┤      ├────────────────────────────────────┤      │  StorageTier  │
  │ - id: String  startTime, endTime: long        │      │ - id: String  timestamp: long      │      ├───────────────┤
  │ - tier: StorageTier                           │      │ - level, message, service: String  │      │ HOT  WARM     │
  │ - logs: List<LogEvent>                        │      └────────────────────────────────────┘      │ COLD  PURGED  │
  │ - invertedIndex: Map<String, List<LogEvent>>  │                                                  └───────────────┘
  ├───────────────────────────────────────────────┤
  │ + index(log)  search(keyword)                 │
  │ + getTier()  setTier(tier)                    │
  └───────────────────────────────────────────────┘

  Key idea: all writes hit ONE hot segment; crossing its time boundary seals it (immutable) and opens a fresh one - unbounded stream becomes bounded shards.
  Aging is a cheap per-segment state move (hot, then warm, then cold, then purged), never a per-record op. Segment = unit of migration AND deletion.
  Query prunes segments by time-window overlap FIRST, then runs inverted-index lookup only on survivors, and merges hits.

  Legend:   ──▶ association    «enum» StorageTier    hot = fast reads    cold = cheap storage    inverted index = term to logs
`} />
          <ul>
            <li><strong>LogSearchEngine</strong>: Routes ingests to the hot segment, rotates on the time boundary, ages segments across tiers, and runs time-pruned queries.</li>
            <li><strong>IndexSegment</strong>: A time-bounded shard holding its own logs and inverted index; its tier controls read and write behavior.</li>
            <li><strong>LogEvent and StorageTier</strong>: The record being indexed and the lifecycle state that drives hot, warm, cold, and purged handling.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Time-Based Rotation, Tier Aging & Range-Pruned Inverted Search",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A log store must ingest a firehose, keep recent data fast, let old data get cheap, and still answer full-text queries quickly. Three mechanisms cooperate.</p>
          <h3>Time-Based Index Rotation</h3>
          <p>All writes go to a single hot segment that covers a fixed time window. When an incoming log's timestamp crosses the segment's end boundary, the segment is sealed and a new hot segment opens. The aha moment is that sealing by time turns an unbounded stream into immutable, bounded shards, which makes aging, deletion, and query pruning trivial because each shard has a known time range.</p>
          <h3>Tier Aging</h3>
          <p>Sealed segments move through hot, warm, cold, and finally purged as they age. Newer data stays on fast storage for low-latency reads while older data drifts to cheaper tiers, and segments past retention are dropped whole. Because a segment is the unit of migration, aging is a cheap state transition rather than a per-record operation.</p>
          <h3>Range-Pruned Inverted Search</h3>
          <p>A query carries a keyword plus a time window. The engine first discards every segment whose range does not overlap the window, so a query for the last hour never touches last year's shards. Only the surviving segments run their inverted-index lookup, and the partial results are merged. This two-level filter, prune by time then lookup by term, is what keeps search fast as total data grows.</p>
          <ol>
            <li>Append each log to the hot segment, rotating when its time boundary is crossed.</li>
            <li>Age sealed segments hot to warm to cold, purging past retention.</li>
            <li>On query, keep only segments overlapping the time window, then keep only events whose own timestamp is inside it.</li>
            <li>Run each surviving segment's inverted index and merge the hits.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Inverted Index (Posting Lists)</strong>: <code>IndexSegment.index()</code> adds each event to the posting list of every lowercase token in its message, and <code>search()</code> reads one list instead of scanning the segment.</li>
            <li><strong>Time-Partitioned Segments (Rotation)</strong>: <code>LogSearchEngine</code> seals the hot segment when a log passes its end time and opens a new one, and <code>query()</code> checks each segment's time range before it searches it.</li>
            <li><strong>Tier Lifecycle (Enum, Not a State Hierarchy)</strong>: <code>manageTiers()</code> moves each sealed segment through <code>WARM</code>, <code>COLD</code> and <code>PURGED</code> by age, and removes purged segments from the list. A State pattern with one class per tier would only pay off if each tier needed its own read and write behavior, and the blueprint only flips a flag.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Log Ingest &amp; Rotation</h3>
          <ol>
            <li><strong>Ingest Event</strong>: Parse level, host origin, and payload details.</li>
            <li><strong>Rotation Boundary check</strong>: Verify whether the active timestamp exceeds the current HOT segment's ending boundary.</li>
            <li><strong>Trigger Rotation</strong>: If expired, seal the active segment, spin up a new hot segment block, and execute tier migrations on older indices.</li>
            <li><strong>Tokenize &amp; Index</strong>: Split logs into lowercase word strings and map references in inverted indexes.</li>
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
            A log search engine is a write-heavy stream with queries running beside it, and index rotation is the one operation that must happen exactly once per time boundary. Only the Java blueprint carries guards for this, so the section separates what each language actually does.
          </p>
          <h3>Shared Mutable State</h3>
          <p>
            <code>LogSearchEngine</code> owns the <code>segments</code> list, which grows on rotation and is scanned by <code>query()</code> and <code>manageTiers()</code>, and <code>currentHotSegment</code>, which is replaced on rotation and read on every ingest. Each <code>IndexSegment</code> owns a <code>logs</code> list, an <code>invertedIndex</code> of posting lists, and a <code>tier</code> field that <code>manageTiers()</code> rewrites as the segment ages. A <code>LogEvent</code> is never changed after construction, and in Java all of its fields are <code>final</code>.
          </p>
          <h3>The Races</h3>
          <p>
            The first race is a double rotation. Two ingest threads each receive a log whose timestamp is past the hot segment's end, both pass the boundary check before either rotates, and both rotate. The engine gains an extra empty segment, and because the id comes from <code>segments.size() + 1</code>, the two segments can even get the same id. The second race is a write into a retiring segment. One thread reads <code>currentHotSegment</code>, another rotates and demotes it, and the first then indexes into a segment that should already be sealed. The third race is a torn posting list. Two writers adding the first occurrence of the same token both create its list, the second list replaces the first, and an event disappears from search while still sitting in <code>logs</code>. The fourth race is a query iterating <code>segments</code> while a rotation appends to it.
          </p>
          <h3>The Guard in Each Language</h3>
          <p>
            In Java, <code>ingest()</code>, <code>rotate()</code> and <code>manageTiers()</code> are all <code>synchronized</code> on the engine. The boundary check, the rotation and the index write therefore run as one step with a single writer inside, which closes the first and second races. The three methods call each other, and that works because intrinsic locks are reentrant. Readers take no lock. <code>query()</code> is not synchronized, and it is safe to run beside a writer because <code>segments</code>, each <code>logs</code> list and every posting list are <code>CopyOnWriteArrayList</code> instances whose iterators walk an immutable snapshot, so a rotation never throws <code>ConcurrentModificationException</code> into a running query. The inverted index is a <code>ConcurrentHashMap</code>, so even a direct call to <code>IndexSegment.index()</code> creates each posting list only once.
          </p>
          <p>
            The price is paid on the write path. Every ingest queues on one lock, including tokenizing and indexing, and a copy-on-write list copies its whole array on each add, so a posting list for a frequent token costs more with every event. Copy-on-write suits read-mostly data, and here the writes are the hot path. Production engines instead give one writer an in-memory buffer, periodically publish it as an immutable searchable segment, and let queries run against that point-in-time view.
          </p>
          <p>
            The TypeScript blueprint relies on the event loop. <code>ingest()</code>, <code>rotate()</code> and <code>manageTiers()</code> are synchronous, so the boundary check and the rotation finish in one turn and no other call can slip between them. That holds only while they stay synchronous, and adding an <code>await</code>, for example to persist the event before indexing it, would reopen the double rotation. The Python blueprint has no guard at all. With threads, the first three races can occur, including the duplicate id from <code>len(self.segments) + 1</code> and the missing posting list entry from the <code>if token not in self.inverted_index</code> check followed by an assignment. A <code>threading.RLock</code> around <code>ingest()</code>, <code>rotate()</code> and <code>manage_tiers()</code> would fix it, and it must be reentrant for the same reason the Java locks are.
          </p>
          <h3>What the Blueprint Does Not Guard</h3>
          <p>
            The Java <code>tier</code> field is <code>volatile</code>. It is written under the engine lock in <code>manageTiers()</code> but read without the lock in <code>query()</code>, so <code>volatile</code> is what makes a new tier visible to a reader right away. A query can still be running when a segment is demoted, so it may act on the older tier for one more pass. That is harmless here, because a purged segment is only removed from the list and still holds its data for any reader that already has it. A purge that really deletes segment files must first wait for in-flight queries to finish, usually with a reference count per segment.
          </p>
          <p>
            A query is not a point-in-time view of an ingest. It can run after <code>logs.add()</code> but before the posting lists are updated and miss an event that is still being indexed, which matches the near-real-time visibility that real engines expose through a refresh interval. In Java, <code>getSegments()</code> and <code>getLogs()</code> return unmodifiable views, <code>getInvertedIndex()</code> returns a snapshot whose posting lists are read-only, and <code>search()</code> returns a read-only view, so a caller cannot change the collections outside the lock. The <code>IndexSegment</code> objects inside <code>getSegments()</code> are still the live ones, so a caller can reach <code>setTier()</code> and <code>index()</code> on them, and production code hides those behind a narrower read-only interface. The TypeScript <code>getSegments()</code> returns a copy of the array but its segments are live, and the Python blueprint exposes its attributes directly.
          </p>
          <p>
            Ingest is not idempotent. The event id is generated inside the constructor or the engine, a random UUID in Java and Python and a random string in TypeScript, so a retried ingest indexes a duplicate. Production pipelines let the producer assign the id and make the write an upsert. Everything here is also per process. Several ingest nodes would each rotate on their own clock, so a cluster evaluates one shared rollover policy in a single place instead of trusting every node's clock.
          </p>
          <h3>A Test That Exposes a Broken Guard</h3>
          <p>
            Let the hot segment expire, then release eight threads from a start barrier, each ingesting an event stamped with the same time just past the boundary, while a ninth thread calls <code>query()</code> in a loop. Exactly one new segment must appear, every segment id must be unique, the sizes of all <code>logs</code> lists must add up to eight, and the posting list for a token shared by all eight events must hold eight entries across the segments, with no exception thrown in the reader. Removing <code>synchronized</code> from <code>ingest()</code> in Java can produce extra segments, removing it from <code>rotate()</code> as well can produce duplicate ids, and the Python blueprint can additionally drop posting list entries.
          </p>

        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Production reference implementations demonstrating index rotations, inverted keyword maps, tier shifts, and query range intersections in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "interactive-simulator",
      title: "Interactive Simulator",
      icon: "❖",
      content: <LazySimulator slug="101-log-search-elk" />,
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>A log search engine is a time-partitioned inverted index with tiered storage, so it connects to text search, metrics time series, and caching tiers.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/94-email-search" className="content-internal-link">Email Search</Link> shares inverted-index full-text retrieval.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/75-metrics-aggregator" className="content-internal-link">Metrics Aggregator</Link> shares time-windowed ingestion and range queries.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/100-search-ranking" className="content-internal-link">Search Ranking</Link> shares candidate retrieval over an index.</li>
          </ul>
          <h3>Design Patterns &amp; Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/state" className="content-internal-link">State</Link> is what a segment's hot, warm and cold tiers would grow into if each needed its own read and write behavior. The blueprint keeps the tier as a plain enum.</li>
            <li><Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing &amp; Query Optimization</Link> explains time pruning plus inverted lookup.</li>
          </ul>
        </div>
      ),
    }
  ],
};
