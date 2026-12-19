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

// Implementor side of the Bridge: how a finished line leaves the process.
interface LogSink {
    void write(String line);
}

class ConsoleSink implements LogSink {
    @Override
    public void write(String line) {
        System.out.println("[Console] " + line);
    }
}

class FileSink implements LogSink {
    private final List<String> lines = new CopyOnWriteArrayList<>();
    @Override
    public void write(String line) {
        lines.add(line);
        // Simulate writing to physical disk
        System.out.println("[FileSink Written] " + line);
    }
}

class InMemorySink implements LogSink {
    private final List<String> lines = new CopyOnWriteArrayList<>();
    @Override
    public void write(String line) { lines.add(line); }
    public List<String> getLines() { return lines; }
}

// Null Object: the default sink, so a Logger never null checks its implementor.
class NullSink implements LogSink {
    static final NullSink INSTANCE = new NullSink();
    private NullSink() {}
    @Override
    public void write(String line) { /* intentionally does nothing */ }
}

// A sink that buffers lines and fans them out to child sinks on one worker thread.
class AsyncLogManager implements LogSink {
    private final BlockingQueue<String> queue = new LinkedBlockingQueue<>(1000);
    private final List<LogSink> sinks = new CopyOnWriteArrayList<>();
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile boolean running = true;

    public AsyncLogManager() {
        executor.submit(this::processLogs);
    }

    public void addSink(LogSink sink) { sinks.add(sink); }

    @Override
    public void write(String line) {
        if (!running) return;
        if (!queue.offer(line)) {
            System.err.println("Logger buffer overflow! Log message dropped: " + line);
        }
    }

    private void processLogs() {
        while (running || !queue.isEmpty()) {
            try {
                String line = queue.poll(100, TimeUnit.MILLISECONDS);
                if (line != null) {
                    for (LogSink sink : sinks) {
                        sink.write(line);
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

// Abstraction side of the Bridge: level handling and formatting, delegating output to a LogSink.
class Logger {
    private final String name;
    private final LogLevel minLevel;
    private final LogFormatter formatter;
    private final LogSink sink;

    public Logger(String name, LogLevel minLevel, LogFormatter formatter, LogSink sink) {
        this.name = name;
        this.minLevel = minLevel;
        this.formatter = formatter;
        this.sink = (sink == null) ? NullSink.INSTANCE : sink;
    }

    public Logger(String name, LogLevel minLevel, LogFormatter formatter) {
        this(name, minLevel, formatter, null);
    }

    public void log(LogLevel level, String message) {
        if (level.ordinal() >= minLevel.ordinal()) {
            sink.write(formatter.format(new LogRecord(name, level, message)));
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
        AsyncLogManager manager = new AsyncLogManager();
        manager.addSink(new ConsoleSink());
        manager.addSink(new FileSink());

        Logger sysLog = new Logger("SystemController", LogLevel.INFO, textFormat, manager);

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

        // Bridge: the same JsonFormatter paired with a different sink, no new Logger code.
        InMemorySink memory = new InMemorySink();
        Logger auditLog = new Logger("Audit", LogLevel.INFO, new JsonFormatter(), memory);
        auditLog.info("user logged in");
        auditLog.debug("filtered out");
        System.out.println("InMemorySink captured " + memory.getLines().size() + " line(s): " + memory.getLines().get(0).contains("Audit"));

        // Null Object: no sink configured, so the call is safe and silently does nothing.
        Logger silent = new Logger("Silent", LogLevel.DEBUG, textFormat);
        silent.error("nobody is listening");
        System.out.println("Silent logger returned normally with the default NullSink");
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

// Implementor side of the Bridge: how a finished line leaves the process.
export interface LogSink {
  write(line: string): void;
}

export class ConsoleSink implements LogSink {
  write(line: string): void {
    console.log("[ConsoleSink]", line);
  }
}

export class FileSink implements LogSink {
  public fileLogs: string[] = [];
  write(line: string): void {
    this.fileLogs.push(line);
    console.log("[FileSink Written]", line);
  }
}

export class InMemorySink implements LogSink {
  public readonly lines: string[] = [];
  write(line: string): void {
    this.lines.push(line);
  }
}

// Null Object: the default sink, so a Logger never null checks its implementor.
export class NullSink implements LogSink {
  static readonly INSTANCE = new NullSink();
  private constructor() {}
  write(_line: string): void { /* intentionally does nothing */ }
}

// A sink that buffers lines and fans them out to child sinks without blocking the caller.
export class AsyncLogManager implements LogSink {
  private queue: string[] = [];
  private sinks: LogSink[] = [];
  private isProcessing = false;

  public addSink(sink: LogSink): void {
    this.sinks.push(sink);
  }

  public write(line: string): void {
    if (this.queue.length >= 1000) {
      console.warn("Logger queue full! Dropping log: " + line);
      return;
    }
    this.queue.push(line);
    this.triggerProcessing();
  }

  private async triggerProcessing(): Promise<void> {
    if (this.isProcessing) return;
    this.isProcessing = true;

    while (this.queue.length > 0) {
      const line = this.queue.shift();
      if (line !== undefined) {
        this.sinks.forEach((sink) => sink.write(line));
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    this.isProcessing = false;
  }
}

// Abstraction side of the Bridge: level handling and formatting, delegating output to a LogSink.
export class Logger {
  private readonly sink: LogSink;

  constructor(
    public readonly name: string,
    public readonly minLevel: LogLevel,
    private readonly formatter: LogFormatter,
    sink?: LogSink | null
  ) {
    this.sink = sink ?? NullSink.INSTANCE;
  }

  public log(level: LogLevel, message: string): void {
    if (level >= this.minLevel) {
      this.sink.write(this.formatter.format(new LogRecord(this.name, level, message)));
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
  const manager = new AsyncLogManager();
  manager.addSink(new ConsoleSink());

  const logger = new Logger("API-Gateway", LogLevel.INFO, jsonFormatter, manager);
  logger.info("Initializing API routes");
  logger.debug("Parsing environment tokens (should be filtered)");
  logger.error("Database connection refused!");

  // Bridge: the same JsonFormatter paired with a different sink, no new Logger code.
  const memory = new InMemorySink();
  const audit = new Logger("Audit", LogLevel.INFO, jsonFormatter, memory);
  audit.info("user logged in");
  audit.debug("filtered out");
  console.log("InMemorySink captured", memory.lines.length, "line(s):", memory.lines[0].includes('"loggerName":"Audit"'));

  // Null Object: no sink configured, so the call is safe and silently does nothing.
  const silent = new Logger("Silent", LogLevel.DEBUG, new TextFormatter());
  silent.error("nobody is listening");
  console.log("Silent logger returned normally with the default NullSink");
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

# Implementor side of the Bridge: how a finished line leaves the process.
class LogSink:
    def write(self, line: str): pass

class ConsoleSink(LogSink):
    def write(self, line: str):
        print(f"[Console] {line}")

class FileSink(LogSink):
    def __init__(self):
        self.file_logs = []
        self._lock = Lock()

    def write(self, line: str):
        with self._lock:
            self.file_logs.append(line)
        print(f"[FileSink Written] {line}")

class InMemorySink(LogSink):
    def __init__(self):
        self.lines = []
        self._lock = Lock()

    def write(self, line: str):
        with self._lock:
            self.lines.append(line)

# Null Object: the default sink, so a Logger never null checks its implementor.
class NullSink(LogSink):
    def write(self, line: str):
        pass  # intentionally does nothing

NULL_SINK = NullSink()

# A sink that buffers lines and fans them out to child sinks on one worker thread.
class AsyncLogManager(LogSink):
    def __init__(self):
        self.queue = queue.Queue(maxsize=1000)
        self.sinks = []
        self.running = True
        self.thread = Thread(target=self._process_logs, daemon=True)
        self.thread.start()

    def add_sink(self, sink: LogSink):
        self.sinks.append(sink)

    def write(self, line: str):
        if not self.running:
            return
        try:
            self.queue.put_nowait(line)
        except queue.Full:
            print(f"Queue overflow! Log record dropped: {line}")

    def _process_logs(self):
        while self.running or not self.queue.empty():
            try:
                line = self.queue.get(timeout=0.1)
                for sink in self.sinks:
                    sink.write(line)
                self.queue.task_done()
            except queue.Empty:
                continue

    def shutdown(self):
        self.running = False
        self.thread.join()

# Abstraction side of the Bridge: level handling and formatting, delegating output to a LogSink.
class Logger:
    def __init__(self, name: str, min_level: LogLevel, formatter: LogFormatter, sink: LogSink = None):
        self.name = name
        self.min_level = min_level
        self.formatter = formatter
        self.sink = sink if sink is not None else NULL_SINK

    def log(self, level: LogLevel, message: str):
        if level >= self.min_level:
            self.sink.write(self.formatter.format(LogRecord(self.name, level, message)))

    def debug(self, msg: str): self.log(LogLevel.DEBUG, msg)
    def info(self, msg: str): self.log(LogLevel.INFO, msg)
    def warn(self, msg: str): self.log(LogLevel.WARN, msg)
    def error(self, msg: str): self.log(LogLevel.ERROR, msg)
    def fatal(self, msg: str): self.log(LogLevel.FATAL, msg)

if __name__ == "__main__":
    print("=== RUNNING LOGGER PYTHON SIMULATION ===")
    formatter = TextFormatter()
    mgr = AsyncLogManager()
    mgr.add_sink(ConsoleSink())
    mgr.add_sink(FileSink())

    log = Logger("WorkerPool", LogLevel.INFO, formatter, mgr)
    log.info("Starting sub-processes")
    log.debug("Detailed memory telemetry (hidden)")
    log.warn("High resource threshold crossed!")
    
    time.sleep(0.5)
    mgr.shutdown()

    # Bridge: the same JsonFormatter paired with a different sink, no new Logger code.
    memory = InMemorySink()
    audit = Logger("Audit", LogLevel.INFO, JsonFormatter(), memory)
    audit.info("user logged in")
    audit.debug("filtered out")
    print(f"InMemorySink captured {len(memory.lines)} line(s): {'Audit' in memory.lines[0]}")

    # Null Object: no sink configured, so the call is safe and silently does nothing.
    silent = Logger("Silent", LogLevel.DEBUG, formatter)
    silent.error("nobody is listening")
    print("Silent logger returned normally with the default NullSink")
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
      "InMemorySink",
      "NullSink",
    ],
    patterns: [
      { pattern: "Bridge", where: "`Logger` holds a `LogSink` implementor, so any formatter pairs with `ConsoleSink`, `FileSink` or `InMemorySink` freely." },
      { pattern: "Null Object", where: "`NullSink` is the default sink when none is passed to `Logger`, so the logger never null checks and a silent logger just does nothing." },
      { pattern: "Strategy", where: "`LogFormatter` makes `TextFormatter` and `JsonFormatter` interchangeable." },
      { pattern: "Producer-consumer", where: "`AsyncLogManager` is a `LogSink` that `offer`s lines into a bounded `BlockingQueue` while one worker thread drains it to child sinks." },
    ],
    keyIdea: "The `Logger` formats on the caller thread and hands a finished line to any `LogSink`. With `AsyncLogManager` the line goes onto a bounded queue so slow disk never blocks app threads, and one consumer keeps writes ordered with no per-write lock.",
    hazard: "Losing buffered logs at shutdown. `shutdown()` sets `running` false, but the worker loop runs `while (running || !queue.isEmpty())` and polls with a 100 ms timeout, so the queue drains before exit.",
    extensions: [
      "Replace drop-on-full with a policy: block, drop oldest, or spill to a backup stream when the queue hits its 1000 limit.",
      "Per-sink minimum level, so `ConsoleSink` shows WARN and above while `FileSink` keeps DEBUG.",
      "Add a `RemoteSink` that batches records before sending, still behind the `LogSink` interface.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why is Logger a Bridge over LogSink and not a subclass per output, such as JsonFileLogger?",
        answer: "Two formatters and three sinks would already be six subclasses, and every new sink doubles the list. With the Bridge, Logger holds a LogFormatter and a LogSink, so the audit logger pairs JsonFormatter with InMemorySink and the system logger pairs TextFormatter with AsyncLogManager, with no new Logger code. The cost is one extra indirection per call and that Logger fields are fixed at construction, so changing a sink later means building a new Logger.",
        level: "senior",
      },
      {
        question: "Where does the Null Object help, and what hides behind it?",
        answer: "The Logger constructor swaps a null sink for NullSink.INSTANCE, so log never needs a null check and a silent logger is just a no-op. The hidden risk is a misconfiguration that looks like success. If someone forgets to pass a sink, every record is formatted and then discarded with no warning. A startup check or a debug counter on NullSink would make that mistake visible.",
        level: "senior",
      },
      {
        question: "What happens when the producers are faster than the disk?",
        answer: "AsyncLogManager.write uses queue.offer on a LinkedBlockingQueue of 1000, so callers never block. When the queue is full the new line is dropped and only a message on System.err remains, which means the most recent lines are lost first. The fix is a policy object such as block, drop oldest or spill to a backup stream. Blocking protects data but brings the slow disk back onto the application threads.",
        level: "senior",
      },
      {
        question: "How do you test the shutdown drain without sleeping?",
        answer: "Put an InMemorySink under an AsyncLogManager, write a few hundred lines, call shutdown, then assert the InMemorySink size equals the count. This works because processLogs loops while running or the queue is not empty, and awaitTermination joins the worker. Use a slow fake sink with a latch to force a backlog at shutdown time. Also assert that a write after shutdown is ignored, since write returns early when running is false.",
        level: "senior",
      },
      {
        question: "Console must show WARN and above while the file keeps DEBUG. Where does that go?",
        answer: "minLevel lives on Logger, so it cannot differ per sink. Add a LevelFilterSink that implements LogSink, wraps a child sink and a minimum level, and register it inside AsyncLogManager.addSink. The catch is that the sink only receives a formatted String, so it cannot read the level. Either pass LogRecord alongside the line, or have Logger do two level checks. Changing the write signature touches every sink, which is the real cost.",
        level: "staff",
      },
      {
        question: "One slow child sink stalls the other sinks. How do you fix it and what do you give up?",
        answer: "processLogs runs one worker that loops over the sinks list in order, so a slow FileSink delays ConsoleSink for every line. Give each child sink its own bounded queue and worker, wrapped as an AsyncLogManager of its own. Sinks then fail and lag independently. You give up the single global ordering across sinks, and memory use grows with each queue, so sinks may disagree briefly about which lines they have seen.",
        level: "staff",
      },
      {
        question: "The same code runs in 200 service instances. What changes?",
        answer: "The in-process queue and the FileSink lines list no longer give a global order, and a crash loses whatever is buffered in AsyncLogManager. Keep Logger and LogFormatter as they are and add a RemoteSink that batches lines and ships them to a collector, ideally with a local spill file for outages. LogRecord timestamps come from each host clock, so ordering across hosts needs a collector side sort and skew tolerance.",
        level: "staff",
      },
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
          <p>A logger filters by level, formats the record, and hands the finished line to a sink. That split is a Bridge, with <code>Logger</code> as the abstraction and <code>LogSink</code> as the implementor, so formatters and sinks vary independently. <code>AsyncLogManager</code> is itself a sink that buffers lines and drains them to child sinks on a background thread, and <code>NullSink</code> is the default when no sink is configured. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Logger Library  ·  UML Class Diagram
====================================================================================================

  ┌───────────────────────────────┐   formats with   ┌───────────────────────────┐
  │            Logger             │ ───────────────▶ │        «interface»        │
  │         (abstraction)         │                  │       LogFormatter        │
  ├───────────────────────────────┤                  ├───────────────────────────┤
  │ - name: String                │                  │ + format(record): String  │
  │ - minLevel: LogLevel          │                  └─────────────△─────────────┘
  │ - formatter: LogFormatter     │                       ┌────────┴────────┐
  │ - sink: LogSink  «bridge»     │             ┌─────────────────┐ ┌─────────────────┐
  ├───────────────────────────────┤             │  TextFormatter  │ │  JsonFormatter  │
  │ + log(level, msg): void       │             └─────────────────┘ └─────────────────┘
  │ + info/warn/error(msg): void  │
  └───────────────┬───────────────┘
                  │ delegates finished line (never null, defaults to NullSink)
                  ▼
  ┌───────────────────────────────────┐
  │            «interface»            │
  │         LogSink (implementor)     │
  ├───────────────────────────────────┤
  │ + write(line: String): void       │
  └─────────────────△─────────────────┘
                    ┊ implements
     ┌──────────────┼───────────────┬──────────────────┬─────────────────────────────┐
     ┊              ┊               ┊                  ┊                             ┊
  ┌──────────┐ ┌────────────┐ ┌──────────────┐ ┌────────────────────┐ ┌────────────────────────────────────┐
  │ Console  │ │  FileSink  │ │ InMemorySink │ │  NullSink          │ │          AsyncLogManager           │
  │  Sink    │ │ - lines    │ │ - lines      │ │  «null object»     │ ├────────────────────────────────────┤
  └──────────┘ └────────────┘ └──────────────┘ │  write(): no-op    │ │ - queue: BlockingQueue<String>     │
                                                └────────────────────┘ │ - sinks: List<LogSink>             │
                                                                       │ - executor: ExecutorService        │
                                                                       │ - running: boolean                 │
                                                                       ├────────────────────────────────────┤
                                                                       │ + write(line): void                │
                                                                       │ + addSink(sink): void              │
                                                                       │ - processLogs(): void  «worker»    │
                                                                       │ + shutdown(): void                 │
                                                                       └────────────────────────────────────┘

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

  Legend:   ──▶ uses    △── implements interface    ·· uses enum
`} />
          <ul>
            <li><strong>Non-blocking producer</strong>: when the sink is <code>AsyncLogManager</code>, <code>Logger.log</code> only enqueues a formatted line onto a bounded queue, so the caller never waits on slow disk or network I/O.</li>
            <li><strong>Pluggable sinks and formatters</strong>: <code>LogSink</code> and <code>LogFormatter</code> are separate seams, so a JSON-to-file combination needs no new logger code.</li>
            <li><strong>Safe default</strong>: a logger built without a sink gets <code>NullSink</code>, so callers never check for null.</li>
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
            <li><strong>Bridge Pattern (Logger and LogSink)</strong>:
              <code>Logger</code> is the abstraction that owns level handling and message formatting, while <code>LogSink</code> is the implementor that decides where a finished line goes. Each side has its own hierarchy, so any formatter pairs with any sink and adding <code>InMemorySink</code> or <code>JsonFormatter</code> never multiplies classes. See the <Link prefetch={false} href="/machine-coding/design-patterns/bridge" className="content-internal-link">Bridge</Link> page.
            </li>
            <li><strong>Null Object Pattern (NullSink)</strong>:
              When a <code>Logger</code> is built without a sink it uses the shared <code>NullSink</code>, whose <code>write</code> does nothing, so <code>log</code> never null checks. See the <Link prefetch={false} href="/machine-coding/design-patterns/nullobject" className="content-internal-link">Null Object</Link> page.
            </li>
            <li><strong>Strategy Pattern (Formatting Strategy)</strong>:
              <code>LogFormatter</code> swaps JSON for standard Text without touching any sink, satisfying the Open-Closed Principle (OCP).
            </li>
            <li><strong>Producer-Consumer (AsyncLogManager)</strong>:
              <code>AsyncLogManager</code> is just another <code>LogSink</code>. It buffers lines in a bounded queue and a worker writes each one to every child sink it was given with <code>addSink</code>. There is no way to remove a child sink.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>Logger</code> enforces filtering and formatting. <code>LogRecord</code> carries the data fields. <code>LogSink</code> writes a line, and <code>AsyncLogManager</code> directs the queue and worker thread.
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
            <li><strong>Produce (caller thread)</strong>: the level check runs first so a filtered log costs almost nothing. If it passes, the logger builds an immutable record, formats it, and calls <code>write</code> on its sink. With an <code>AsyncLogManager</code> sink that call is an <code>offer</code> to the bounded queue and returns immediately, and with the default <code>NullSink</code> it does nothing.</li>
            <li><strong>Back-pressure</strong>: a bounded queue is deliberate. When it is full the producer drops the record and warns rather than blocking, so a slow sink can never stall application threads.</li>
            <li><strong>Consume (background thread)</strong>: the worker polls with a short timeout rather than blocking forever, which lets it wake periodically to re-check the running flag. Each line fans out to every child sink in registration order.</li>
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
            <li>Evaluate level threshold. If the level meets it, create a new immutable <code>LogRecord</code> and format it into a line on the calling thread.</li>
            <li>Pass the line to the logger's sink. If that sink is the async manager, it offers the line to its buffer queue:
              <ol type="a">
                <li>If queue is full, write alert to backup streams or drop the record to maintain availability.</li>
                <li>Otherwise, append the entry and instantly return (non-blocking).</li>
              </ol>
            </li>
            <li>The dedicated background thread pulls records from queue continuously, flushing each line to every registered child sink.</li>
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
            <li><strong>Bounded Blocking Queues</strong>: Formatted lines are buffered in a thread-safe <code>LinkedBlockingQueue</code> capped at 1000, the shape described on the <Link prefetch={false} href="/machine-coding/design-patterns/blockingqueue" className="content-internal-link">Producer-Consumer and Blocking Queue</Link> page. Callers <code>offer</code> and drop the record with a warning when the queue is full, so they never block.</li>
            <li><strong>Single Worker Thread</strong>: <code>Executors.newSingleThreadExecutor()</code> supplies one consumer, the smallest case of the <Link prefetch={false} href="/machine-coding/design-patterns/threadpool" className="content-internal-link">Thread Pool Pattern</Link>. One worker keeps sink writes in order without a per-write lock, and its loop runs <code>while (running || !queue.isEmpty())</code> so shutdown drains what is left.</li>
            <li><strong>Immutable Log Records</strong>: Construct records as read-only variables once initialized, avoiding write clashes.</li>
            <li><strong>Stateless Null Sink</strong>: <code>NullSink</code> holds no state, so one shared instance is safe for every logger on every thread.</li>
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
          <p>Thread-safe async logging setups with a bridged logger, pluggable formatters and sinks, and a null-object default in Java, TypeScript, and Python.</p>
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
            <li><Link prefetch={false} href="/machine-coding/design-patterns/bridge" className="content-internal-link">Bridge</Link> separates the <code>Logger</code> abstraction from the <code>LogSink</code> implementor so formatters and sinks vary independently.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/nullobject" className="content-internal-link">Null Object</Link> supplies <code>NullSink</code> as the default so callers never null check.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes each formatter an interchangeable layout policy.</li>
          </ul>
        </div>
      ),
    },
  ],
};

