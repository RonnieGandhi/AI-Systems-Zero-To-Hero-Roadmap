export const title = "Decorator Pattern";
export const summary = "| | |";
export const content = `# Decorator Pattern

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Medium — for adding behaviors dynamically without subclassing |
| **Appears in** | Logger (add timestamps, JSON format, encryption), Coffee/CoffeeShop (add-ons), Notifications (retry, log, encrypt), Pizza customization, Middleware pipelines |

## What Problem It Solves

You need to add responsibilities to an object dynamically without modifying the original class. Subclassing every combination is explosive (BaseLogger + TimestampLogger + JSONLogger + EncryptionLogger = 2^N classes). Decorator wraps the original and adds behavior transparently.

## The Pattern

<!-- @tabs -->
// @java
// --- Component ---
interface Logger {
    void log(String message);
}

// --- Concrete component ---
class SimpleLogger implements Logger {
    public void log(String message) {
        System.out.println(message);
    }
}

// --- Base decorator ---
abstract class LoggerDecorator implements Logger {
    protected final Logger wrapped;

    public LoggerDecorator(Logger wrapped) { this.wrapped = wrapped; }

    public void log(String message) {
        wrapped.log(message);  // Default: delegate
    }
}

// --- Concrete decorators ---
class TimestampDecorator extends LoggerDecorator {
    public TimestampDecorator(Logger wrapped) { super(wrapped); }

    public void log(String message) {
        super.log("[2025-01-15 10:30:00] " + message);
    }
}

class JsonDecorator extends LoggerDecorator {
    public JsonDecorator(Logger wrapped) { super(wrapped); }

    public void log(String message) {
        super.log("{\"message\": \"" + message + "\", \"level\": \"INFO\"}");
    }
}

class EncryptionDecorator extends LoggerDecorator {
    public EncryptionDecorator(Logger wrapped) { super(wrapped); }

    public void log(String message) {
        String encrypted = "encrypted(" + message + ")";
        super.log(encrypted);
    }
}

public class Main {
    public static void main(String[] args) {
        // Compose decorators at runtime
        Logger logger = new TimestampDecorator(
                          new JsonDecorator(
                            new EncryptionDecorator(
                              new SimpleLogger())));

        logger.log("User login successful");
        // Output: [2025-01-15 10:30:00] {"message": "encrypted(User login successful)", "level": "INFO"}
    }
}
// @python
from abc import ABC, abstractmethod

class Logger(ABC):
    @abstractmethod
    def log(self, message: str): pass

class SimpleLogger(Logger):
    def log(self, message: str): print(message)

class TimestampDecorator(Logger):
    def __init__(self, wrapped: Logger): self.wrapped = wrapped
    def log(self, message: str):
        self.wrapped.log(f"[2025-01-15 10:30:00] {message}")

class JsonDecorator(Logger):
    def __init__(self, wrapped: Logger): self.wrapped = wrapped
    def log(self, message: str):
        self.wrapped.log('{{"message": "{}", "level": "INFO"}}'.format(message))

class EncryptionDecorator(Logger):
    def __init__(self, wrapped: Logger): self.wrapped = wrapped
    def log(self, message: str):
        self.wrapped.log(f"encrypted({message})")

if __name__ == "__main__":
    logger = TimestampDecorator(JsonDecorator(EncryptionDecorator(SimpleLogger())))
    logger.log("User login successful")
// @c++
#include <iostream>
#include <memory>

class Logger {
public:
    virtual void log(const std::string& msg) = 0;
    virtual ~Logger() = default;
};

class SimpleLogger : public Logger {
    void log(const std::string& msg) override { std::cout << msg << "\n"; }
};

class TimestampDecorator : public Logger {
    std::unique_ptr<Logger> wrapped;
public:
    TimestampDecorator(std::unique_ptr<Logger> w) : wrapped(std::move(w)) {}
    void log(const std::string& msg) override {
        wrapped->log("[2025-01-15] " + msg);
    }
};

int main() {
    auto logger = std::make_unique<TimestampDecorator>(
                      std::make_unique<SimpleLogger>());
    logger->log("User login");
    return 0;
}
<!-- @endtabs -->

## Decorator vs Inheritance

| | Inheritance | Decorator |
|---|---|---|
| **Number of classes** | 2^N combinators (explosive) | N decorators + 1 component |
| **Flexibility** | Static (compile-time) | Dynamic (runtime-composable) |
| **Stacking** | Can't stack multiple features | Stack any combination |
| **Transparency** | New subclass per variant | Same interface, transparent wrapping |

## Where Decorator Appears in LLD Problems

- **Logger** (#15): Add timestamp, log level, JSON format, encryption — stack decorators
- **Notification** (#18): Add retry, batching, throttling, encryption as decorators around base channel
- **Middleware** (many): HTTP middleware wrapping request handler (auth → logging → rate limit → handler)
- **Pizza/Coffee customization** (classic LLD example, not in problem list but commonly asked): size + toppings as decorators

## 3-Minute Revision Card

- Decorator = wrap an object to add behavior without changing its interface
- Base decorator delegates to wrapped. Concrete decorators add behavior BEFORE/AFTER delegation.
- Avoids class explosion from combinatorial subclassing
- LLD: logger decorators, notification decorators, middleware chains`;
