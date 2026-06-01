import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Singleton Pattern";
export const summary = "Walkthrough of the Singleton Pattern design pattern.";

export const content: ProblemContent = {
  slug: "singleton",
  title: "Singleton Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Ensure a class has exactly ONE instance and provide a global point of access.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Common Interview Traps",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={[ "Trap", "Why", "Fix" ]}
            rows={[
            {
              "Trap": "Forgetting `volatile` in Java",
              "Why": "A thread may see a partially constructed instance",
              "Fix": "Use `volatile` + double-checked locking, or the holder-pattern idiom"
            },
            {
              "Trap": "Creating a new instance in `getInstance()` every time",
              "Why": "Breaks the singleton guarantee",
              "Fix": "Use `static final` field or `__new__` override"
            },
            {
              "Trap": "Making singleton a God class",
              "Why": "Singleton has too many responsibilities",
              "Fix": "Singleton only ensures single instance — it's still SRP"
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Singleton Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={[ "Problem", "Singleton Class", "Why" ]}
            rows={[
            {
              "Problem": "**Parking Lot** (#1)",
              "Singleton Class": "`ParkingSpotManager`",
              "Why": "Central spot allocation across all entry gates"
            },
            {
              "Problem": "**Logger** (#15)",
              "Singleton Class": "`LogManager` / `Logger`",
              "Why": "Single log queue to avoid interleaving"
            },
            {
              "Problem": "**Cache** (#31)",
              "Singleton Class": "`CacheManager`",
              "Why": "Consistent eviction state across consumers"
            },
            {
              "Problem": "**Config** (many)",
              "Singleton Class": "`AppConfig` / `Environment`",
              "Why": "Loaded once from file/env"
            },
            {
              "Problem": "**Notification** (#18)",
              "Singleton Class": "`NotificationQueue`",
              "Why": "Single queue of pending sends"
            },
            {
              "Problem": "**Job Scheduler** (#32)",
              "Singleton Class": "`Scheduler`",
              "Why": "One scheduler loop managing all timers"
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "How to Present in an Interview",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>"If this class is instantiated multiple times, we'd get [inconsistent state / duplicate threads / wasted memory]. I'll make it a singleton. For thread safety, I'll use double-checked locking with a volatile field (Java) or a module-level instance (Python). The class uses a private constructor so no one else can instantiate it."</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "When NOT to Use Singleton",
      icon: "✦",
      content: (
        <div className="stack-md">
          <ul>
            <li>Singleton makes unit testing harder (you can't inject a mock). If testability matters, pass instances via dependency injection instead.</li>
            <li>If you need multiple instances later (multi-tenant config), Singleton is wrong.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Implementation Flavors",
      icon: "💻",
      content: (
        <>
        <div className="stack-md">
          <h3>1. Eager Initialization (Simple, Safe)</h3>
          <p>Static initialization creates the instance immediately during class loading. It is simple, thread-safe, and perfect if the instance is cheap or always used. To be absolutely resilient against reflection/serialization attacks out of the box, use an **Enum Singleton**.</p>
          <h3>2. Lazy Initialization (Thread-Safe)</h3>
          <p>Use when initialization is expensive (reads from disk, connects to DB) and you may not always need it. For senior/production-ready applications, the implementation must prevent **Reflection attacks**, **Serialization bypasses**, and **Cloning bypasses**, while securing thread-safety via **Double-Checked Locking (DCL)** with a <code>volatile</code> field, or the static **Bill Pugh Holder Idiom**.</p>
        </div>
        <div className="stack-md">
          <CodeTabs
            tabs={[
              {
                label: "Double-Checked Locking.java",
                language: "java",
                code: `// ─── DOUBLE-CHECKED LOCKING SINGLETON (SENIOR PATTERN) ──────────────────────
// Thread-safe, high-performance, and resilient against typical bypass vectors:
// 1. Reflection Attacks (guards in constructor)
// 2. Serialization Attacks (defines readResolve())
// 3. Cloning Attacks (overrides clone())
// ────────────────────────────────────────────────────────────────────────────
import java.io.Serializable;

final class DatabaseConnectionPool implements Serializable, Cloneable {
    private static final long serialVersionUID = 1L;
    
    // volatile is CRITICAL: prevents instruction reordering.
    // Without volatile, a thread may observe a non-null, uninitialized reference:
    // Memory Allocated -> Assigned to Reference -> Constructor Executes (Reordered!)
    private static volatile DatabaseConnectionPool instance;

    private DatabaseConnectionPool() {
        // Reflection defense: prevent instantiation via Constructor.newInstance()
        if (instance != null) {
            throw new IllegalStateException("Instance already initialized. Use getInstance().");
        }
        System.out.println("  [DatabaseConnectionPool] Expensive resource initialization...");
    }

    public static DatabaseConnectionPool getInstance() {
        DatabaseConnectionPool localRef = instance; // Use local variable for 25% performance boost
        if (localRef == null) {
            synchronized (DatabaseConnectionPool.class) {
                localRef = instance;
                if (localRef == null) {
                    instance = localRef = new DatabaseConnectionPool();
                }
            }
        }
        return localRef;
    }

    // Serialization defense: returns the existing instance during deserialization
    protected Object readResolve() {
        return getInstance();
    }

    // Cloning defense: prevent cloning
    @Override
    protected Object clone() throws CloneNotSupportedException {
        throw new CloneNotSupportedException("Singleton cloning is prohibited.");
    }
}

public class Main {
    public static void main(String[] args) {
        DatabaseConnectionPool pool1 = DatabaseConnectionPool.getInstance();
        DatabaseConnectionPool pool2 = DatabaseConnectionPool.getInstance();
        
        System.out.println("  [Main] Same instance? " + (pool1 == pool2)); // Should output: true
    }
}`
              },
              {
                label: "Bill Pugh Holder.java",
                language: "java",
                code: `// ─── BILL PUGH LAZY HOLDER IDIOM (HIGH PERFORMANCE) ──────────────────────────
// The most elegant way to achieve lazy initialization with zero synchronization
// overhead. Leverages JVM class-loading thread safety guarantees.
// ────────────────────────────────────────────────────────────────────────────
import java.io.Serializable;

final class AppConfigManager implements Serializable, Cloneable {
    private static final long serialVersionUID = 1L;

    private AppConfigManager() {
        // Guard against reflection
        if (Holder.INSTANCE != null) {
            throw new IllegalStateException("Instance already initialized.");
        }
        System.out.println("  [AppConfigManager] Initializing application configurations...");
    }

    // Nested class is not loaded into memory until getInstance() is called
    private static class Holder {
        private static final AppConfigManager INSTANCE = new AppConfigManager();
    }

    public static AppConfigManager getInstance() {
        return Holder.INSTANCE;
    }

    protected Object readResolve() {
        return getInstance();
    }

    @Override
    protected Object clone() throws CloneNotSupportedException {
        throw new CloneNotSupportedException("Singleton cloning is prohibited.");
    }
}

public class Main {
    public static void main(String[] args) {
        AppConfigManager config1 = AppConfigManager.getInstance();
        AppConfigManager config2 = AppConfigManager.getInstance();
        
        System.out.println("  [Main] Same instance? " + (config1 == config2)); // Should output: true
    }
}`
              },
              {
                label: "Enum Singleton.java",
                language: "java",
                code: `// ─── ENUM SINGLETON (THE GOLD STANDARD FOR EAGER) ───────────────────────────
// Recommended by Joshua Bloch (Effective Java). Inherently safe against
// reflection, serialization, and multi-threading out-of-the-box.
// ────────────────────────────────────────────────────────────────────────────
enum LoggerService {
    INSTANCE;

    private LoggerService() {
        System.out.println("  [LoggerService] Eagerly initialized.");
    }

    public void log(String message) {
        System.out.println("  [LOG]: " + message);
    }
}

public class Main {
    public static void main(String[] args) {
        LoggerService logger = LoggerService.INSTANCE;
        logger.log("Hello from Enum Singleton!");
    }
}`
              }
            ]}
          />
        </div>
        </>
      ),
    }
  ],
};
