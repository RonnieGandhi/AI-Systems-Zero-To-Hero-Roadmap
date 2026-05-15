export const title = "Null Object Pattern";
export const summary = "| | |";
export const content = `# Null Object Pattern

| | |
|---|---|
| **Study time** | 5 min |
| **Interview weight** | Low — eliminates null checks with a default no-op implementation |
| **Appears in** | Logger (null logger), Collections (empty iterator), Validation (pass-through validator), Configuration (default config) |

## What Problem It Solves

Instead of returning \`null\` and forcing the caller to check \`if (x != null)\`, return a "null object" that implements the same interface with no-op behavior.

## The Pattern

<!-- @tabs -->
// @java
// --- Interface ---
interface Logger {
    void log(String message);
}

// --- Real ---
class ConsoleLogger implements Logger {
    public void log(String message) {
        System.out.println("  [LOG] " + message);
    }
}

// --- Null Object ---
class NullLogger implements Logger {
    public void log(String message) {
        // No-op — silently discard
    }
}

// --- Client that never checks for null ---
class ReportService {
    private final Logger logger;

    public ReportService(Logger logger) {
        this.logger = logger;
    }

    public void generateReport() {
        // Business logic...
        logger.log("Report generated");
    }
}

public class Main {
    public static void main(String[] args) {
        // With logging
        new ReportService(new ConsoleLogger()).generateReport();

        // Without logging — pass NullLogger, no null checks needed
        new ReportService(new NullLogger()).generateReport();
    }
}
// @python
from abc import ABC, abstractmethod

class Logger(ABC):
    @abstractmethod
    def log(self, message: str): pass

class ConsoleLogger(Logger):
    def log(self, message: str): print(f"  [LOG] {message}")

class NullLogger(Logger):
    def log(self, message: str): pass

class ReportService:
    def __init__(self, logger: Logger):
        self.logger = logger
    def generate(self):
        self.logger.log("Report generated")

ReportService(ConsoleLogger()).generate()
ReportService(NullLogger()).generate()
// @c++
#include <iostream>

class Logger {
public:
    virtual void log(const std::string& msg) = 0;
    virtual ~Logger() = default;
};

class ConsoleLogger : public Logger {
    void log(const std::string& msg) override { std::cout << msg << "\n"; }
};

class NullLogger : public Logger {
    void log(const std::string&) override {}
};

int main() {
    ConsoleLogger().log("Report done");
    NullLogger().log("Report done");  // no output, no crash
    return 0;
}
<!-- @endtabs -->

## 3-Minute Revision Card

- Null Object = an implementation that does nothing, eliminating null checks
- Implement the same interface with empty methods. Client uses it without \`if (x != null)\` guards.
- Not the same as \`Optional\` — Null Object is a class, not a wrapper.`;
