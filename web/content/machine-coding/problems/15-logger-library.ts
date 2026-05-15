export const title = "Logger Library";
export const summary = "Design a flexible logging library supporting multiple log levels, multiple sinks (file, console, remote), asynchronous writing, and per-logger configuration.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Composite, Chain of Responsibility";
export const content = `# Logger Library

## Problem statement

Design a flexible logging library supporting multiple log levels, multiple sinks (file, console, remote), asynchronous writing, and per-logger configuration.

## Core entities

- \`Logger\` with level filter and list of \`LogSink\`
- \`LogSink\` interface: \`ConsoleLogSink\`, \`FileLogSink\`, \`RemoteLogSink\`
- \`LogRecord\` with timestamp, level, message, thread info
- \`LogLevel\` enum: DEBUG < INFO < WARN < ERROR < FATAL
- \`AsyncLogQueue\` buffering records for non-blocking writes

## Key design decisions

- **Chain of Responsibility**: logger checks level, passes record down handler chain
- **Composite**: root logger aggregates child loggers with hierarchical level inheritance
- Async sink uses a bounded \`BlockingQueue\` with a dedicated writer thread

## Critical interview points

- Level filtering: logger should not allocate \`LogRecord\` if level is below threshold
- Non-blocking writes: caller thread must never block on slow I/O — async queue is mandatory
- Log loss on shutdown: drain queue before JVM exit using shutdown hook

## Interview checklist

1. Define \`LogLevel\` enum and \`Logger.log()\` with level check
2. Implement \`ConsoleLogSink\` and \`FileLogSink\`
3. Add async queue with dedicated writer thread
4. Add hierarchical logger configuration
5. Discuss structured logging format (JSON) for production`;
