import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Logger Library";
export const summary = "Design a flexible logging library supporting multiple log levels, multiple sinks (file, console, remote), asynchronous writing, and per-logger configuration.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Strategy Formatter & Asynchronous Composite Sinks";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

enum LogLevel { DEBUG, INFO, WARN, ERROR, FATAL }

class LogRecord {
    private final long timestamp;
    private final LogLevel level;
    private final String message;
    private final String threadName;
    private final String loggerName;

    public LogRecord(String loggerName, LogLevel level, String message) {
        this.timestamp = System.currentTimeMillis();
        this.loggerName = loggerName;
        this.level = level;
        this.message = message;
        this.threadName = Thread.currentThread().getName();
    }

    public long getTimestamp() { return timestamp; }
    public LogLevel getLevel() { return level; }
    public String getMessage() { return message; }
    public String getThreadName() { return threadName; }
    public String getLoggerName() { return loggerName; }
}

interface LogFormatter {
    String format(LogRecord record);
}

class TextFormatter implements LogFormatter {
    @Override
    public String format(LogRecord record) {
        return String.format("[%d] [%s] [%s] [%s] - %s",
                record.getTimestamp(),
                record.getLevel(),
                record.getLoggerName(),
                record.getThreadName(),
                record.getMessage());
    }
}

class JsonFormatter implements LogFormatter {
    @Override
    public String format(LogRecord record) {
        return String.format("{\\"timestamp\\":%d, \\"level\\":\\"%s\\", \\"logger\\":\\"%s\\", \\"thread\\":\\"%s\\", \\"message\\":\\"%s\\"}",
                record.getTimestamp(),
                record.getLevel(),
                record.getLoggerName(),
                record.getThreadName(),
                record.getMessage().replace("\\"", "\\\\\\""));
    }
}

interface LogSink {
    void write(LogRecord record, LogFormatter formatter);
}

class ConsoleSink implements LogSink {
    @Override
    public void write(LogRecord record, LogFormatter formatter) {
        System.out.println("[Console] " + formatter.format(record));
    }
}

class FileSink implements LogSink {
    private final List<String> lines = new CopyOnWriteArrayList<>();
    @Override
    public void write(LogRecord record, LogFormatter formatter) {
        String logLine = formatter.format(record);
        lines.add(logLine);
        // Simulate writing to physical disk
        System.out.println("[FileSink Written] " + logLine);
    }
}

class AsyncLogManager {
    private final BlockingQueue<LogRecord> queue = new LinkedBlockingQueue<>(1000);
    private final List<LogSink> sinks = new CopyOnWriteArrayList<>();
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final LogFormatter formatter;
    private volatile boolean running = true;

    public AsyncLogManager(LogFormatter formatter) {
        this.formatter = formatter;
        executor.submit(this::processLogs);
    }

    public void addSink(LogSink sink) { sinks.add(sink); }

    public void log(LogRecord record) {
        if (!running) return;
        if (!queue.offer(record)) {
            System.err.println("Logger buffer overflow! Log message dropped: " + record.getMessage());
        }
    }

    private void processLogs() {
        while (running || !queue.isEmpty()) {
            try {
                LogRecord record = queue.poll(100, TimeUnit.MILLISECONDS);
                if (record != null) {
                    for (LogSink sink : sinks) {
                        sink.write(record, formatter);
                    }
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            }
        }
    }

    public void shutdown() {
        running = false;
        executor.shutdown();
        try {
            executor.awaitTermination(2, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}

class Logger {
    private final String name;
    private final LogLevel minLevel;
    private final AsyncLogManager manager;

    public Logger(String name, LogLevel minLevel, AsyncLogManager manager) {
        this.name = name;
        this.minLevel = minLevel;
        this.manager = manager;
    }

    public void log(LogLevel level, String message) {
        if (level.ordinal() >= minLevel.ordinal()) {
            manager.log(new LogRecord(name, level, message));
        }
    }

    public void debug(String msg) { log(LogLevel.DEBUG, msg); }
    public void info(String msg) { log(LogLevel.INFO, msg); }
    public void warn(String msg) { log(LogLevel.WARN, msg); }
    public void error(String msg) { log(LogLevel.ERROR, msg); }
    public void fatal(String msg) { log(LogLevel.FATAL, msg); }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== RUNNING LOGGER JAVA SIMULATION ===");
        LogFormatter textFormat = new TextFormatter();
        AsyncLogManager manager = new AsyncLogManager(textFormat);
        manager.addSink(new ConsoleSink());
        manager.addSink(new FileSink());

        Logger sysLog = new Logger("SystemController", LogLevel.INFO, manager);

        // Spawn multiple concurrent logging threads
        ExecutorService concurrentPublishers = Executors.newFixedThreadPool(3);
        for (int i = 1; i <= 3; i++) {
            final int id = i;
            concurrentPublishers.submit(() -> {
                sysLog.info("Log message from thread agent #" + id);
                sysLog.debug("This is a debug log (should be ignored by INFO minimum level setup)");
                sysLog.warn("Warning trace from thread agent #" + id);
            });
        }

        concurrentPublishers.shutdown();
        concurrentPublishers.awaitTermination(1, TimeUnit.SECONDS);

        Thread.sleep(500); // Wait for background worker processing
        manager.shutdown();
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum LogLevel { DEBUG, INFO, WARN, ERROR, FATAL }

export class LogRecord {
  public readonly timestamp: number = Date.now();
  public readonly threadName = "EventLoop";

  constructor(
    public readonly loggerName: string,
    public readonly level: LogLevel,
    public readonly message: string
  ) {}
}

export interface LogFormatter {
  format(record: LogRecord): string;
}

export class TextFormatter implements LogFormatter {
  format(record: LogRecord): string {
    return \`[\${record.timestamp}] [\${LogLevel[record.level]}] [\${record.loggerName}] [\${record.threadName}] - \${record.message}\`;
  }
}

export class JsonFormatter implements LogFormatter {
  format(record: LogRecord): string {
    return JSON.stringify({
      timestamp: record.timestamp,
      level: LogLevel[record.level],
      loggerName: record.loggerName,
      thread: record.threadName,
      message: record.message
    });
  }
}

export interface LogSink {
  write(record: LogRecord, formatter: LogFormatter): void;
}

export class ConsoleSink implements LogSink {
  write(record: LogRecord, formatter: LogFormatter): void {
    console.log("[ConsoleSink]", formatter.format(record));
  }
}

export class FileSink implements LogSink {
  public fileLogs: string[] = [];
  write(record: LogRecord, formatter: LogFormatter): void {
    const formatted = formatter.format(record);
    this.fileLogs.push(formatted);
    console.log("[FileSink Written]", formatted);
  }
}

export class AsyncLogManager {
  private queue: LogRecord[] = [];
  private sinks: LogSink[] = [];
  private isProcessing = false;

  constructor(private formatter: LogFormatter) {}

  public addSink(sink: LogSink): void {
    this.sinks.push(sink);
  }

  public log(record: LogRecord): void {
    if (this.queue.length >= 1000) {
      console.warn("Logger queue full! Dropping log: " + record.message);
      return;
    }
    this.queue.push(record);
    this.triggerProcessing();
  }

  private async triggerProcessing(): Promise<void> {
    if (this.isProcessing) return;
    this.isProcessing = true;

    while (this.queue.length > 0) {
      const record = this.queue.shift();
      if (record) {
        this.sinks.forEach((sink) => sink.write(record, this.formatter));
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    this.isProcessing = false;
  }
}

export class Logger {
  constructor(
    public readonly name: string,
    public readonly minLevel: LogLevel,
    private readonly manager: AsyncLogManager
  ) {}

  public log(level: LogLevel, message: string): void {
    if (level >= this.minLevel) {
      this.manager.log(new LogRecord(this.name, level, message));
    }
  }

  public debug(msg: string): void { this.log(LogLevel.DEBUG, msg); }
  public info(msg: string): void { this.log(LogLevel.INFO, msg); }
  public warn(msg: string): void { this.log(LogLevel.WARN, msg); }
  public error(msg: string): void { this.log(LogLevel.ERROR, msg); }
  public fatal(msg: string): void { this.log(LogLevel.FATAL, msg); }
}

export function runDriver() {
  console.log("=== LOGGER TS DRIVER SIMULATION ===");
  const jsonFormatter = new JsonFormatter();
  const manager = new AsyncLogManager(jsonFormatter);
  manager.addSink(new ConsoleSink());

  const logger = new Logger("API-Gateway", LogLevel.INFO, manager);
  logger.info("Initializing API routes");
  logger.debug("Parsing environment tokens (should be filtered)");
  logger.error("Database connection refused!");
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import time
import queue
import json
from enum import IntEnum
from threading import Thread, Lock

class LogLevel(IntEnum):
    DEBUG = 0
    INFO = 1
    WARN = 2
    ERROR = 3
    FATAL = 4

class LogRecord:
    def __init__(self, logger_name: str, level: LogLevel, message: str):
        self.timestamp = int(time.time() * 1000)
        self.logger_name = logger_name
        self.level = level
        self.message = message
        self.thread_name = "ThreadExecutor"

class LogFormatter:
    def format(self, record: LogRecord) -> str: pass

class TextFormatter(LogFormatter):
    def format(self, record: LogRecord) -> str:
        return f"[{record.timestamp}] [{record.level.name}] [{record.logger_name}] [{record.thread_name}] - {record.message}"

class JsonFormatter(LogFormatter):
    def format(self, record: LogRecord) -> str:
        return json.dumps({
            "timestamp": record.timestamp,
            "level": record.level.name,
            "logger": record.logger_name,
            "thread": record.thread_name,
            "message": record.message
        })

class LogSink:
    def write(self, record: LogRecord, formatter: LogFormatter): pass

class ConsoleSink(LogSink):
    def write(self, record: LogRecord, formatter: LogFormatter):
        print(f"[Console] {formatter.format(record)}")

class FileSink(LogSink):
    def __init__(self):
        self.file_logs = []
        self._lock = Lock()

    def write(self, record: LogRecord, formatter: LogFormatter):
        formatted = formatter.format(record)
        with self._lock:
            self.file_logs.append(formatted)
        print(f"[FileSink Written] {formatted}")

class AsyncLogManager:
    def __init__(self, formatter: LogFormatter):
        self.queue = queue.Queue(maxsize=1000)
        self.sinks = []
        self.formatter = formatter
        self.running = True
        self.thread = Thread(target=self._process_logs, daemon=True)
        self.thread.start()

    def add_sink(self, sink: LogSink):
        self.sinks.append(sink)

    def log(self, record: LogRecord):
        if not self.running:
            return
        try:
            self.queue.put_nowait(record)
        except queue.Full:
            print(f"Queue overflow! Log record dropped: {record.message}")

    def _process_logs(self):
        while self.running or not self.queue.empty():
            try:
                record = self.queue.get(timeout=0.1)
                for sink in self.sinks:
                    sink.write(record, self.formatter)
                self.queue.task_done()
            except queue.Empty:
                continue

    def shutdown(self):
        self.running = False
        self.thread.join()

class Logger:
    def __init__(self, name: str, min_level: LogLevel, manager: AsyncLogManager):
        self.name = name
        self.min_level = min_level
        self.manager = manager

    def log(self, level: LogLevel, message: str):
        if level >= self.min_level:
            self.manager.log(LogRecord(self.name, level, message))

    def debug(self, msg: str): self.log(LogLevel.DEBUG, msg)
    def info(self, msg: str): self.log(LogLevel.INFO, msg)
    def warn(self, msg: str): self.log(LogLevel.WARN, msg)
    def error(self, msg: str): self.log(LogLevel.ERROR, msg)
    def fatal(self, msg: str): self.log(LogLevel.FATAL, msg)

if __name__ == "__main__":
    print("=== RUNNING LOGGER PYTHON SIMULATION ===")
    formatter = TextFormatter()
    mgr = AsyncLogManager(formatter)
    mgr.add_sink(ConsoleSink())
    mgr.add_sink(FileSink())

    log = Logger("WorkerPool", LogLevel.INFO, mgr)
    log.info("Starting sub-processes")
    log.debug("Detailed memory telemetry (hidden)")
    log.warn("High resource threshold crossed!")
    
    time.sleep(0.5)
    mgr.shutdown()
`;

export const content: ProblemContent = {
  slug: "15-logger-library",
  quickCard: {
    kind: "lld",
    entities: [
      "Logger",
      "AsyncLogManager",
      "LogRecord",
      "LogSink",
      "LogFormatter",
      "ConsoleSink",
      "FileSink",
      "JsonFormatter",
    ],
    patterns: [
      { pattern: "Strategy", where: "`LogFormatter` makes `TextFormatter` and `JsonFormatter` interchangeable and independent of the target sink." },
      { pattern: "Observer fan-out", where: "`AsyncLogManager` holds a `List<LogSink>` and writes each record to every registered sink in order." },
      { pattern: "Producer-consumer", where: "Callers `offer` into a bounded `BlockingQueue` and one worker thread drains it." },
    ],
    keyIdea: "Callers only enqueue an immutable `LogRecord` onto a bounded queue, so slow disk or network never blocks app threads. One consumer drains it, which keeps sink writes ordered with no per-write lock.",
    hazard: "Losing buffered logs at shutdown. `shutdown()` sets `running` false, but the worker loop runs `while (running || !queue.isEmpty())` and polls with a 100 ms timeout, so the queue drains before exit.",
    extensions: [
      "Replace drop-on-full with a policy: block, drop oldest, or spill to a backup stream when the queue hits its 1000 limit.",
      "Per-sink minimum level, so `ConsoleSink` shows WARN and above while `FileSink` keeps DEBUG.",
      "Add a `RemoteSink` that batches records before sending, still behind the `LogSink` interface.",
    ],
  },
  title: "Logger Library",
  order: 15,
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
              <li><strong>Pluggable LogLevels</strong>: Support flexible severity levels (DEBUG, INFO, WARN, ERROR, FATAL) systematically.</li>
              <li><strong>Multiple Sinks Output</strong>: Enable swappable output sinks (Console, local File log records, Remote database logs) polymorphically.</li>
              <li><strong>Non-Blocking Async Buffer Queues</strong>: Call logs in non-blocking manner using bounded consumer writing queues.</li>
              <li><strong>Extensible Formatting</strong>: Strategy formats supporting JSON as well as Text formatting configurations.</li>
              <li><strong>Graceful Shutdown Flushing</strong>: Drain log buffers completely on execution completion before shutdown.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Real Network Call Sockets</strong>: Remote writing steps utilize mock endpoints rather than raw socket transports.</li>
              <li><strong>No Complex Log Rotation Scheduling</strong>: Overwrite/cleanup strategies for local logs are out-of-scope.</li>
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
          <p>A logger filters by level and hands records to the async manager, which buffers them and drains to every sink on a background thread. Both the output sinks and the formatters sit behind interfaces, so destinations and layouts swap independently. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Logger Library  ·  UML Class Diagram
====================================================================================================

                              ┌───────────────────────────────┐
                              │            Logger             │
                              ├───────────────────────────────┤
                              │ - name: String                │
                              │ - minLevel: LogLevel          │
                              │ - manager: AsyncLogManager    │
                              ├───────────────────────────────┤
                              │ + log(level, msg): void       │
                              │ + info/warn/error(msg): void  │
                              └───────────────┬───────────────┘
                                              │
                                              ▼
                           ┌────────────────────────────────────┐
                           │          AsyncLogManager           │
                           ├────────────────────────────────────┤
                           │ - queue: BlockingQueue<LogRecord>  │
                           │ - sinks: List<LogSink>             │
                           │ - executor: ExecutorService        │
                           │ - formatter: LogFormatter          │
                           │ - running: boolean                 │
                           ├────────────────────────────────────┤
                           │ + log(record): void                │
                           │ + addSink(sink): void              │
                           │ - processLogs(): void  «worker»    │
                           │ + shutdown(): void                 │
                           └──────────────────┬─────────────────┘
                                              │ enqueues records
                                              │
                    ┌─────────────────────────┴──────────────────────────┐
                    │                                                    │
                    ▼                                                    ▼
  ┌───────────────────────────────────┐                    ┌───────────────────────────┐
  │            «interface»            │                    │        «interface»        │
  │              LogSink              │                    │       LogFormatter        │
  ├───────────────────────────────────┤                    ├───────────────────────────┤
  │ + write(record, formatter): void  │                    │ + format(record): String  │
  └───────────────────────────────────┘                    └───────────────────────────┘
                    △                                                       △
                    ┊ implements                                            ┊ implements
         ┌──────────┴────────────────┐                           ┌──────────┴────────────────┐
         ┊                           ┊                           ┊                           ┊
  ┌────────────────────┐    ┌────────────────────────┐    ┌───────────────────────┐    ┌───────────────────────┐
  │    ConsoleSink     │    │        FileSink        │    │     TextFormatter     │    │     JsonFormatter     │
  ├────────────────────┤    ├────────────────────────┤    ├───────────────────────┤    ├───────────────────────┤
  │ + write(..): void  │    │ - lines: List<String>  │    │ + format(..): String  │    │ + format(..): String  │
  └────────────────────┘    ├────────────────────────┤    └───────────────────────┘    └───────────────────────┘
                            │ + write(..): void      │
                            └────────────────────────┘

  ┌───────────────────────┐        ┌──────────────────────┐
  │      «immutable»      │        │        «enum»        │
  │       LogRecord       │        │       LogLevel       │
  ├───────────────────────┤        ├──────────────────────┤
  │ - timestamp: long     │        │ DEBUG / INFO / WARN  │
  │ - level: LogLevel     │        │ ERROR / FATAL        │
  │ - message: String     │        └──────────────────────┘
  │ - threadName: String  │
  └───────────────────────┘

  AHA: a bounded queue + single consumer = back-pressure without locks. The worker
  polls with a timeout so one loop both drains steady-state and flushes on shutdown.

  Legend:   ◆── owns    ──▶ enqueues    △── implements interface    ·· uses enum
`} />
          <ul>
            <li><strong>Non-blocking producer</strong>: <code>Logger.log</code> only enqueues onto a bounded queue, so the caller never waits on slow disk or network I/O.</li>
            <li><strong>Pluggable sinks and formatters</strong>: <code>LogSink</code> and <code>LogFormatter</code> are separate seams, so a JSON-to-file combination needs no new logger code.</li>
            <li><strong>Immutable records</strong>: a <code>LogRecord</code> is fixed at creation, so it crosses the thread boundary into the consumer without any shared-write risk.</li>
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
            <li><strong>Strategy Pattern (Formatting Strategy)</strong>:
              Decouples log formats (JSON vs standard Text) from log targets, satisfying the Open-Closed Principle (OCP).
            </li>
            <li><strong>Observer-Style Fan-Out (Output Delivery)</strong>:
              <code>AsyncLogManager</code> keeps a list of <code>LogSink</code> objects behind an interface, with <code>addSink</code> to register one, and writes every record to each of them. The manager never learns which concrete sinks it feeds. There is no composite sink and no way to remove a sink.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>Logger</code> enforces filtering. <code>LogRecord</code> carries the data fields. <code>LogFormatter</code> turns a record into a line, <code>LogSink</code> writes it, and <code>AsyncLogManager</code> directs the queue and worker thread.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Single-Consumer Drain & Graceful Shutdown",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>The crux of an async logger is decoupling producers from the slow write path while still guaranteeing that nothing buffered is lost at shutdown. A single dedicated consumer thread drains the queue, which keeps sink writes serialized and ordered without per-write locking.</p>
          <ol>
            <li><strong>Produce (caller thread)</strong>: the level check runs first so a filtered log costs almost nothing. If it passes, build an immutable record and <code>offer</code> it to the bounded queue, returning immediately.</li>
            <li><strong>Back-pressure</strong>: a bounded queue is deliberate. When it is full the producer drops the record and warns rather than blocking, so a slow sink can never stall application threads.</li>
            <li><strong>Consume (background thread)</strong>: the worker polls with a short timeout rather than blocking forever, which lets it wake periodically to re-check the running flag. Each record fans out to every sink in registration order.</li>
            <li><strong>Graceful drain</strong>: shutdown flips <code>running</code> to false but the loop condition stays alive while the queue is non-empty, so every buffered record is flushed before the thread exits.</li>
          </ol>
          <p>The timeout poll is the aha moment: it is what lets a single loop serve both steady-state draining and a clean, bounded shutdown without a separate signalling mechanism.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Asynchronous Writing Sequence</h3>
          <ol>
            <li>Caller triggers logging event: <code>logger.info("Transaction processed")</code>.</li>
            <li>Evaluate level threshold. If the level meets it, create a new immutable <code>LogRecord</code>. Formatting happens later, on the worker thread.</li>
            <li>Offer record to async buffer queue:
              <ol type="a">
                <li>If queue is full, write alert to backup streams or drop the record to maintain availability.</li>
                <li>Otherwise, append the entry and instantly return (non-blocking).</li>
              </ol>
            </li>
            <li>The dedicated background thread pulls records from queue continuously, flushing formatted data to each registered output sink.</li>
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
            Because multiple threads execute logging commands simultaneously in high-traffic software systems, raw shared log structures will cause output corruption:
          </p>
          <ul>
            <li><strong>Bounded Blocking Queues</strong>: Records are buffered in a thread-safe <code>LinkedBlockingQueue</code> capped at 1000, the shape described on the <Link prefetch={false} href="/machine-coding/design-patterns/blockingqueue" className="content-internal-link">Producer-Consumer and Blocking Queue</Link> page. Callers <code>offer</code> and drop the record with a warning when the queue is full, so they never block.</li>
            <li><strong>Single Worker Thread</strong>: <code>Executors.newSingleThreadExecutor()</code> supplies one consumer, the smallest case of the <Link prefetch={false} href="/machine-coding/design-patterns/threadpool" className="content-internal-link">Thread Pool Pattern</Link>. One worker keeps sink writes in order without a per-write lock, and its loop runs <code>while (running || !queue.isEmpty())</code> so shutdown drains what is left.</li>
            <li><strong>Immutable Log Records</strong>: Construct records as read-only variables once initialized, avoiding write clashes.</li>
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
          <p>Thread-safe async logging setups with pluggable formatters and sinks in Java, TypeScript, and Python.</p>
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
          <p>A logger is a producer-consumer pipeline with pluggable strategies, so it shares its backbone with message buses, rate limiters, and other throughput-sensitive infrastructure.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/11-pub-sub" className="content-internal-link">Publisher-Subscriber System</Link> scales the same queue-and-consumer fan-out across many topics and subscribers.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link> reuses the pluggable-channel idea that sinks model here.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> is another infrastructure component built around bounded buffers and back-pressure.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes each formatter an interchangeable layout policy.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> captures how one record fans out to many registered sinks.</li>
          </ul>
        </div>
      ),
    },
  ],
};

