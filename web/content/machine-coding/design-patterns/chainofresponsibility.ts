export const title = "Chain of Responsibility Pattern";
export const summary = "| | |";
export const content = `# Chain of Responsibility Pattern

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Medium — for pipelines where each handler decides to process or pass |
| **Appears in** | Logger (log levels), Validator chain, Middleware pipeline, Authentication filters, Approval workflows, Content moderation |

## What Problem It Solves

You have a sequence of processing steps. Each step handles the request or passes it to the next handler. The client doesn't know which handler eventually processes it — it just sends the request into the chain.

## The Pattern

<!-- @tabs -->
// @java
// --- Handler ---
abstract class LogHandler {
    protected LogHandler next;

    public LogHandler setNext(LogHandler next) {
        this.next = next;
        return next;
    }

    public abstract void handle(String message, int level);
}

// --- Concrete handlers ---
class DebugLogHandler extends LogHandler {
    public void handle(String message, int level) {
        if (level <= 10) {
            System.out.println("  [DEBUG] " + message);
        } else if (next != null) {
            next.handle(message, level);
        }
    }
}

class InfoLogHandler extends LogHandler {
    public void handle(String message, int level) {
        if (level <= 20) {
            System.out.println("  [INFO] " + message);
        } else if (next != null) {
            next.handle(message, level);
        }
    }
}

class ErrorLogHandler extends LogHandler {
    public void handle(String message, int level) {
        if (level <= 30) {
            System.out.println("  [ERROR] " + message + " ⚠");
        } else if (next != null) {
            next.handle(message, level);
        }
    }
}

// --- Client builds the chain ---
public class Main {
    public static void main(String[] args) {
        LogHandler chain = new DebugLogHandler();
        chain.setNext(new InfoLogHandler())
             .setNext(new ErrorLogHandler());

        // Client just calls handle on the head of chain
        chain.handle("Starting system", 10);    // DEBUG
        chain.handle("User logged in", 20);      // INFO
        chain.handle("Payment failed!", 30);      // ERROR
    }
}
// @python
from abc import ABC, abstractmethod

class LogHandler(ABC):
    def __init__(self):
        self._next = None

    def set_next(self, handler: 'LogHandler') -> 'LogHandler':
        self._next = handler
        return handler

    @abstractmethod
    def handle(self, message: str, level: int): pass

class DebugLogHandler(LogHandler):
    def handle(self, message: str, level: int):
        if level <= 10: print(f"  [DEBUG] {message}")
        elif self._next: self._next.handle(message, level)

class InfoLogHandler(LogHandler):
    def handle(self, message: str, level: int):
        if level <= 20: print(f"  [INFO] {message}")
        elif self._next: self._next.handle(message, level)

class ErrorLogHandler(LogHandler):
    def handle(self, message: str, level: int):
        if level <= 30: print(f"  [ERROR] {message} ⚠")
        elif self._next: self._next.handle(message, level)

if __name__ == "__main__":
    chain = DebugLogHandler()
    chain.set_next(InfoLogHandler()).set_next(ErrorLogHandler())
    chain.handle("Starting", 10)
    chain.handle("User login", 20)
    chain.handle("Payment failed!", 30)
// @c++
#include <iostream>
#include <memory>

class LogHandler {
protected:
    std::unique_ptr<LogHandler> next;
public:
    void setNext(std::unique_ptr<LogHandler> n) { next = std::move(n); }
    virtual void handle(const std::string& msg, int level) {
        if (next) next->handle(msg, level);
    }
    virtual ~LogHandler() = default;
};

class DebugHandler : public LogHandler {
    void handle(const std::string& msg, int level) override {
        if (level <= 10) std::cout << "  [DEBUG] " << msg << "\n";
        else LogHandler::handle(msg, level);
    }
};

class ErrorHandler : public LogHandler {
    void handle(const std::string& msg, int level) override {
        if (level <= 30) std::cout << "  [ERROR] " << msg << "\n";
        else LogHandler::handle(msg, level);
    }
};

int main() {
    auto chain = std::make_unique<DebugHandler>();
    chain->setNext(std::make_unique<ErrorHandler>());
    chain->handle("Debug msg", 10);
    chain->handle("Error msg", 30);
    return 0;
}
<!-- @endtabs -->

## Where Chain of Responsibility Appears in LLD Problems

| Problem | Chain | Handlers |
|---|---|---|
| **Logger** (#15) | LogHandler chain | DEBUG → INFO → ERROR |
| **Notification** (#18) | PriorityChannel chain | High → Medium → Low priority handlers |
| **Fraud Detection** (#49) | Rule chain | Amount check → Location check → Velocity check → Block |
| **Validation** (many) | Validator chain | NotNull → Format → Uniqueness → Business rules |
| **Moderation** (#80) | Content check chain | Text filter → Image scan → Human review |

## 3-Minute Revision Card

- Chain of Responsibility = each handler decides: process or pass to next?
- Build chain by linking handlers: \`handler1.setNext(handler2).setNext(handler3)\`
- Client sends request to HEAD of chain — doesn't know which handler processes it
- Use for: logging levels, validation pipelines, middleware, approval workflows`;
