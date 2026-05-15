export const title = "Singleton Pattern";
export const summary = "| | |";
export const content = `# Singleton Pattern

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | High — appears in any system with shared state (cache, logger, config, thread pool) |
| **Appears in** | Parking Lot (ParkingSpotManager), Logger (singleton logger), Cache, Database Connection Pool, Config Manager, Thread Pool |

## What Problem It Solves

Ensure a class has exactly ONE instance and provide a global point of access.

## Why It Matters in Interviews

Machine coding problems often have a central coordinator (\`ParkingSpotManager\`, \`Logger\`, \`ConfigManager\`). If you instantiate it multiple times, you get inconsistent state — race conditions, duplicate log entries, conflicting config. Interviewers explicitly check: "How do you ensure only one \`ParkingSpotManager\` is created?"

## Implementation Flavors

### 1. Eager Initialization (Simple, Safe)

<!-- @tabs -->
// @java
class ConfigManager {
    private static final ConfigManager INSTANCE = new ConfigManager();
    private final java.util.Map<String, String> config = new java.util.HashMap<>();

    private ConfigManager() {
        config.put("db.url", "localhost:5432");
        config.put("app.name", "parking-lot");
        System.out.println("  [ConfigManager] Singleton initialized");
    }

    public static ConfigManager getInstance() { return INSTANCE; }

    public String get(String key) { return config.get(key); }
    public void set(String key, String value) { config.put(key, value); }
}

public class Main {
    public static void main(String[] args) {
        ConfigManager cfg1 = ConfigManager.getInstance();
        ConfigManager cfg2 = ConfigManager.getInstance();
        System.out.println("Same instance? " + (cfg1 == cfg2));  // true
        System.out.println("Config: " + cfg1.get("db.url"));
    }
}
// @python
class ConfigManager:
    _instance = None

    def __new__(cls):
        if cls._instance is None:
            cls._instance = super().__new__(cls)
            cls._instance._config = {"db.url": "localhost:5432", "app.name": "parking-lot"}
            print("  [ConfigManager] Singleton initialized")
        return cls._instance

if __name__ == "__main__":
    c1 = ConfigManager()
    c2 = ConfigManager()
    print(f"Same instance? {c1 is c2}")
    print(f"Config: {c1._config['db.url']}")
// @c++
#include <iostream>
#include <unordered_map>

class ConfigManager {
    std::unordered_map<std::string, std::string> config;
    ConfigManager() {
        config["db.url"] = "localhost:5432";
        config["app.name"] = "parking-lot";
        std::cout << "  [ConfigManager] Singleton initialized\n";
    }
public:
    ConfigManager(const ConfigManager&) = delete;
    ConfigManager& operator=(const ConfigManager&) = delete;

    static ConfigManager& getInstance() {
        static ConfigManager instance;
        return instance;
    }

    std::string get(const std::string& key) { return config[key]; }
    void set(const std::string& key, const std::string& val) { config[key] = val; }
};

int main() {
    auto& c1 = ConfigManager::getInstance();
    auto& c2 = ConfigManager::getInstance();
    std::cout << "Same address? " << (&c1 == &c2) << "\n";
    std::cout << "Config: " << c1.get("db.url") << "\n";
    return 0;
}
<!-- @endtabs -->

### 2. Lazy Initialization (Thread-Safe)

Use when initialization is expensive (reads from disk, connects to DB) and you may not always need it.

<!-- @tabs -->
// @java
class DatabaseConnectionPool {
    private static volatile DatabaseConnectionPool instance;
    private final int poolSize = 10;

    private DatabaseConnectionPool() {
        System.out.println("  [DBPool] Initialized " + poolSize + " connections");
    }

    public static DatabaseConnectionPool getInstance() {
        if (instance == null) {
            synchronized (DatabaseConnectionPool.class) {
                if (instance == null) {
                    instance = new DatabaseConnectionPool();
                }
            }
        }
        return instance;
    }
}
// @python
import threading

class DatabaseConnectionPool:
    _instance = None
    _lock = threading.Lock()

    def __new__(cls):
        if cls._instance is None:
            with cls._lock:
                if cls._instance is None:
                    cls._instance = super().__new__(cls)
                    cls._instance.pool_size = 10
                    print("  [DBPool] Initialized 10 connections")
        return cls._instance
// @c++
#include <mutex>

class DatabaseConnectionPool {
    static DatabaseConnectionPool* instance;
    static std::mutex mtx;
    int poolSize;
    DatabaseConnectionPool() : poolSize(10) {
        std::cout << "  [DBPool] Initialized " << poolSize << " connections\n";
    }
public:
    static DatabaseConnectionPool* getInstance() {
        if (!instance) {
            std::lock_guard<std::mutex> lock(mtx);
            if (!instance) instance = new DatabaseConnectionPool();
        }
        return instance;
    }
};
DatabaseConnectionPool* DatabaseConnectionPool::instance = nullptr;
std::mutex DatabaseConnectionPool::mtx;
<!-- @endtabs -->

## Where Singleton Appears in LLD Problems

| Problem | Singleton Class | Why |
|---|---|---|
| **Parking Lot** (#1) | \`ParkingSpotManager\` | Central spot allocation across all entry gates |
| **Logger** (#15) | \`LogManager\` / \`Logger\` | Single log queue to avoid interleaving |
| **Cache** (#31) | \`CacheManager\` | Consistent eviction state across consumers |
| **Config** (many) | \`AppConfig\` / \`Environment\` | Loaded once from file/env |
| **Notification** (#18) | \`NotificationQueue\` | Single queue of pending sends |
| **Job Scheduler** (#32) | \`Scheduler\` | One scheduler loop managing all timers |

## How to Present in an Interview

"If this class is instantiated multiple times, we'd get [inconsistent state / duplicate threads / wasted memory]. I'll make it a singleton. For thread safety, I'll use double-checked locking with a volatile field (Java) or a module-level instance (Python). The class uses a private constructor so no one else can instantiate it."

## When NOT to Use Singleton

- Singleton makes unit testing harder (you can't inject a mock). If testability matters, pass instances via dependency injection instead.
- If you need multiple instances later (multi-tenant config), Singleton is wrong.

## Common Interview Traps

| Trap | Why | Fix |
|---|---|---|
| Forgetting \`volatile\` in Java | A thread may see a partially constructed instance | Use \`volatile\` + double-checked locking, or the holder-pattern idiom |
| Creating a new instance in \`getInstance()\` every time | Breaks the singleton guarantee | Use \`static final\` field or \`__new__\` override |
| Making singleton a God class | Singleton has too many responsibilities | Singleton only ensures single instance — it's still SRP |

## 3-Minute Revision Card

- Singleton = private constructor + static method + single cached instance
- Java: double-checked locking with volatile, or holder pattern, or enum singleton
- Python: override \`__new__\` or module-level instance
- C++: \`static\` local variable (Meyer's singleton) is thread-safe in C++11+
- Use for: cache, config, logger, thread pool, central coordinator
- Don't use for: testable services, future multi-instance needs
- "Singleton solves single instance. DI solves testability. Use the right tool."`;
