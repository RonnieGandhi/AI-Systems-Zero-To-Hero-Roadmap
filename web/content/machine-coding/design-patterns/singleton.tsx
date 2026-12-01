import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Singleton Pattern";
export const summary = "The Singleton pattern guarantees that a class has exactly one instance and gives the whole program a single point of access to it. Use it for a resource that must never be duplicated, and prefer passing the instance in through constructors when testability matters.";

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
          <p>Some objects must exist exactly once, such as the single source of truth for a shared resource. If two copies were created, they would hold inconsistent state. The Singleton pattern makes the class itself guarantee that only one instance exists and provides a global point of access to it.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Common Interview Traps",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <p>Interviewers probe Singleton for the same three mistakes. Each row below names the trap, explains why it breaks, and gives the fix.</p>
          <ContentTable
            headers={[ "Trap", "Why", "Fix" ]}
            rows={[
            {
              "Trap": "Forgetting `volatile` in Java",
              "Why": "A thread may see a partially constructed instance",
              "Fix": "Use `volatile` with double-checked locking, or the holder-pattern idiom"
            },
            {
              "Trap": "Creating a new instance in `getInstance()` every time",
              "Why": "Breaks the singleton guarantee",
              "Fix": "Use `static final` field or `__new__` override"
            },
            {
              "Trap": "Making singleton a God class",
              "Why": "The singleton collects unrelated responsibilities because it is easy to reach from anywhere",
              "Fix": <>Let the singleton guarantee only the single instance and keep other logic in separate classes, as the <Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility Principle</Link> asks</>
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
          <p>Singleton is rare in this problem set, because most problems create their shared object once in <code>main</code> and pass it to the classes that need it. Only one problem makes the class enforce its own single instance.</p>
          <ContentTable
            headers={[ "Problem", "Singleton Class", "Why" ]}
            rows={[
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/01-parking-lot" className="content-internal-link">Parking Lot</Link>,
              "Singleton Class": "`ParkingLot`",
              "Why": "Every entry and exit gate must see the same floors and active tickets, so occupancy never forks. Java uses a private constructor with double-checked locking on a `volatile` field, TypeScript keeps a private static instance, and Python overrides `__new__` under a lock"
            }
            ]}
          />
          <p>Several problems are often assumed to use a singleton and do not. The <Link prefetch={false} href="/machine-coding/problems/15-logger-library" className="content-internal-link">Logger Library</Link> builds one <code>AsyncLogManager</code> with <code>new</code> and passes it to each <code>Logger</code>. The <Link prefetch={false} href="/machine-coding/problems/31-in-memory-cache-lru" className="content-internal-link">In-Memory Cache (LRU/LFU)</Link>, the <Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link> and the <Link prefetch={false} href="/machine-coding/problems/32-job-scheduler" className="content-internal-link">Job Scheduler</Link> are each created once in <code>main</code> with an ordinary constructor, which keeps them easy to replace in tests. Reach for a singleton only when a second instance would be a bug.</p>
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
          <p>Singleton hides a global dependency, which causes two problems.</p>
          <ul>
            <li>Singleton makes unit testing harder because you cannot inject a mock. If testability matters, pass instances in through constructors instead.</li>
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
          <p>Static initialization creates the instance immediately during class loading. It is simple, thread-safe, and a good fit when the instance is cheap or always used. To be fully resilient against reflection and serialization attacks without extra code, use an <strong>Enum Singleton</strong>.</p>
          <h3>2. Lazy Initialization (Thread-Safe)</h3>
          <p>Use lazy initialization when creation is expensive, for example it reads from disk or connects to a database, and you may not always need the instance. A production-ready version must prevent <strong>reflection attacks</strong>, <strong>serialization bypasses</strong> and <strong>cloning bypasses</strong>. It also needs thread safety, which comes from either <strong>double-checked locking</strong> on a <code>volatile</code> field or the static <strong>Bill Pugh holder idiom</strong>.</p>
        </div>
        <div className="stack-md">
          <CodeTabs
            tabs={[
              {
                label: "Double-Checked Locking.java",
                language: "java",
                code: `// ─── DOUBLE-CHECKED LOCKING SINGLETON (SENIOR PATTERN) ──────────────────────
// Thread-safe, high-performance, and resilient against typical bypass vectors:
// 1. Reflection Attacks (constructor throws once an instance exists)
// 2. Serialization Attacks (defines readResolve())
// 3. Cloning Attacks (overrides clone())
// ────────────────────────────────────────────────────────────────────────────
import java.io.Serializable;

final class DatabaseConnectionPool implements Serializable, Cloneable {
    private static final long serialVersionUID = 1L;
    
    // volatile is CRITICAL: prevents instruction reordering.
    // Without volatile, a thread may observe a non-null, uninitialized reference:
    // The JVM may assign the reference before the constructor has finished.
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

    // Nested class is not initialized until getInstance() is called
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
// reflection, serialization, and multi-threading out-of-the-box. The single
// INSTANCE is created when the enum class is first initialized.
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
