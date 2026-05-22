export const title = "Template Method Pattern";
export const summary = "| | |";
export const content = `# Template Method Pattern

| | |
|---|---|
| **Study time** | 5 min |
| **Interview weight** | Low-Medium — for defining algorithm skeleton with overridable steps |
| **Appears in** | Build pipeline (compile → test → package → deploy), Data import (parse → validate → persist → notify), Game loop (initialize → update → render) |

## What Problem It Solves

You have an algorithm with a fixed sequence of steps, but some steps vary across implementations. Template Method puts the invariant skeleton in the base class and allows subclasses to override specific steps.

## The Pattern

<!-- @tabs -->
// @java
abstract class DataProcessor {
    // Template method — defines the skeleton
    public final void process(String data) {
        System.out.println("\\n=== Processing " + getProcessorName() + " ===");
        String parsed = parse(data);
        boolean valid = validate(parsed);
        if (!valid) {
            System.out.println("  Validation failed — aborting");
            onError(data);
            return;
        }
        save(parsed);
        notifyComplete(parsed);
    }

    // Steps subclasses must implement
    protected abstract String getProcessorName();
    protected abstract String parse(String data);
    protected abstract boolean validate(String data);
    protected abstract void save(String data);

    // Hook — optional override
    protected void onError(String data) {
        System.out.println("  [Default] Logged error");
    }

    // Hook — optional override
    protected void notifyComplete(String data) {
        System.out.println("  [Default] Notification sent");
    }
}

class CsvProcessor extends DataProcessor {
    protected String getProcessorName() { return "CSV"; }
    protected String parse(String data) { return data.replace(",", " | "); }
    protected boolean validate(String data) { return data != null && !data.isEmpty(); }
    protected void save(String data) { System.out.println("  [CSV] Saved: " + data); }
}

class JsonProcessor extends DataProcessor {
    protected String getProcessorName() { return "JSON"; }
    protected String parse(String data) { return "[Parsed JSON]: " + data; }
    protected boolean validate(String data) { return data != null && data.startsWith("{"); }
    protected void save(String data) { System.out.println("  [JSON] Stored: " + data); }
    protected void notifyComplete(String data) { System.out.println("  [JSON] Published to event bus"); }
}

public class Main {
    public static void main(String[] args) {
        DataProcessor csv = new CsvProcessor();
        csv.process("a,b,c");

        DataProcessor json = new JsonProcessor();
        json.process("{\"key\": \"value\"}");
        json.process("invalid");  // Validation fails
    }
}
// @python
from abc import ABC, abstractmethod

class DataProcessor(ABC):
    # Template method
    def process(self, data: str):
        print(f"\n=== Processing {self.get_processor_name()} ===")
        parsed = self.parse(data)
        if not self.validate(parsed):
            print("  Validation failed")
            self.on_error(data)
            return
        self.save(parsed)
        self.notify_complete(parsed)

    @abstractmethod
    def get_processor_name(self) -> str: pass
    @abstractmethod
    def parse(self, data: str) -> str: pass
    @abstractmethod
    def validate(self, data: str) -> bool: pass
    @abstractmethod
    def save(self, data: str): pass

    def on_error(self, data: str): print("  Error logged")
    def notify_complete(self, data: str): print("  Notification sent")

class CsvProcessor(DataProcessor):
    def get_processor_name(self): return "CSV"
    def parse(self, data): return data.replace(",", " | ")
    def validate(self, data): return bool(data)
    def save(self, data): print(f"  Saved: {data}")

if __name__ == "__main__":
    CsvProcessor().process("a,b,c")
// @c++
#include <iostream>

class DataProcessor {
public:
    void process(const std::string& data) {
        auto parsed = parse(data);
        if (!validate(parsed)) { onError(data); return; }
        save(parsed);
        notifyComplete(parsed);
    }
protected:
    virtual std::string parse(const std::string& data) = 0;
    virtual bool validate(const std::string& data) = 0;
    virtual void save(const std::string& data) = 0;
    virtual void onError(const std::string& data) { std::cout << "  Error\n"; }
    virtual void notifyComplete(const std::string& data) { std::cout << "  Notified\n"; }
};

class CsvProcessor : public DataProcessor {
    std::string parse(const std::string& data) override { return data + " (parsed)"; }
    bool validate(const std::string& data) override { return !data.empty(); }
    void save(const std::string& data) override { std::cout << "  Saved: " << data << "\n"; }
};

int main() {
    CsvProcessor csv;
    csv.process("a,b,c");
    return 0;
}
<!-- @endtabs -->

## Template Method vs Strategy

| | Template Method | Strategy |
|---|---|---|
| **Scope** | Algorithm skeleton with fixed steps | Entire algorithm interchangeable |
| **Control** | Base class controls the sequence | Context delegates entire algorithm |
| **Variation** | Override specific steps | Replace entire algorithm |
| **Inheritance** | Yes (subclass overrides) | No (composition) |

## 3-Minute Revision Card

- Template Method = fixed algorithm skeleton with overridable steps
- Use when: steps are the same sequence but implementations differ
- Hooks: optional overrides with default implementations (do nothing or base behavior)
- Keep template method \`final\` to prevent subclasses from changing the skeleton`;
