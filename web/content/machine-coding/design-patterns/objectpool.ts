export const title = "Object Pool Pattern";
export const summary = "| | |";
export const content = `# Object Pool Pattern

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Low-Medium — optimization pattern, appears when resource creation is expensive |
| **Appears in** | Database connection pool, thread pool, HTTP connection pool, cache (pool of slots) |

## What Problem It Solves

Creating objects (DB connections, threads, sockets) is expensive. Instead of creating and destroying them per request, maintain a pool of reusable objects. Borrow, use, return.

## The Pattern

<!-- @tabs -->
// @java
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.atomic.AtomicInteger;

// --- Pooled resource ---
class DatabaseConnection {
    private final int id;
    private boolean inUse = false;

    public DatabaseConnection(int id) {
        this.id = id;
        System.out.println("  [Pool] Creating connection " + id);
    }

    public boolean query(String sql) {
        if (!inUse) throw new IllegalStateException("Connection not checked out");
        System.out.println("  [Conn " + id + "] Executing: " + sql);
        return true;
    }

    void markInUse(boolean inUse) { this.inUse = inUse; }
}

// --- Object Pool ---
class ConnectionPool {
    private final BlockingQueue<DatabaseConnection> available = new LinkedBlockingQueue<>();
    private final AtomicInteger created = new AtomicInteger(0);
    private final int maxSize;

    public ConnectionPool(int maxSize) {
        this.maxSize = maxSize;
        // Pre-warm: create minimum connections
        for (int i = 0; i < Math.min(3, maxSize); i++) {
            available.add(createConnection());
        }
    }

    private DatabaseConnection createConnection() {
        return new DatabaseConnection(created.incrementAndGet());
    }

    public DatabaseConnection borrow() throws InterruptedException {
        DatabaseConnection conn = available.poll();
        if (conn == null) {
            if (created.get() < maxSize) {
                conn = createConnection();
            } else {
                // Wait for a connection to be returned (blocking)
                conn = available.take();
            }
        }
        conn.markInUse(true);
        return conn;
    }

    public void release(DatabaseConnection conn) {
        conn.markInUse(false);
        available.offer(conn);
        System.out.println("  [Pool] Connection " + conn + " returned to pool");
    }

    public int availableCount() { return available.size(); }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        ConnectionPool pool = new ConnectionPool(5);

        // Borrow and use
        DatabaseConnection c1 = pool.borrow();
        c1.query("SELECT * FROM users");

        DatabaseConnection c2 = pool.borrow();
        c2.query("INSERT INTO orders ...");

        // Return to pool
        pool.release(c1);
        pool.release(c2);

        System.out.println("Available connections: " + pool.availableCount());
    }
}
// @python
from queue import Queue
from dataclasses import dataclass

@dataclass
class DatabaseConnection:
    id: int
    in_use: bool = False

    def query(self, sql: str):
        if not self.in_use:
            raise RuntimeError("Connection not checked out")
        print(f"  [Conn {self.id}] Executing: {sql}")


class ConnectionPool:
    def __init__(self, max_size: int = 5):
        self._max_size = max_size
        self._created = 0
        self._available = Queue()
        # Pre-warm 3 connections
        for _ in range(min(3, max_size)):
            self._available.put(self._create_connection())

    def _create_connection(self):
        self._created += 1
        return DatabaseConnection(id=self._created)

    def borrow(self) -> DatabaseConnection:
        if not self._available.empty():
            conn = self._available.get_nowait()
        elif self._created < self._max_size:
            conn = self._create_connection()
        else:
            conn = self._available.get()  # blocks
        conn.in_use = True
        return conn

    def release(self, conn: DatabaseConnection):
        conn.in_use = False
        self._available.put(conn)

    @property
    def available_count(self):
        return self._available.qsize()

if __name__ == "__main__":
    pool = ConnectionPool(5)
    c1 = pool.borrow(); c1.query("SELECT * FROM users")
    c2 = pool.borrow(); c2.query("INSERT INTO orders")
    pool.release(c1); pool.release(c2)
    print(f"Available: {pool.available_count}")
// @c++
#include <iostream>
#include <queue>
#include <mutex>
#include <memory>

class DatabaseConnection {
    int id;
    bool inUse = false;
public:
    DatabaseConnection(int id) : id(id) { std::cout << "  Creating Conn " << id << "\n"; }
    void query(const std::string& sql) {
        std::cout << "  [Conn " << id << "] " << sql << "\n";
    }
    void setInUse(bool v) { inUse = v; }
};

class ConnectionPool {
    std::queue<std::unique_ptr<DatabaseConnection>> available;
    int maxSize, created = 0;
    std::mutex mtx;
public:
    ConnectionPool(int maxSize) : maxSize(maxSize) {
        for (int i = 0; i < std::min(3, maxSize); i++) {
            available.push(std::make_unique<DatabaseConnection>(++created));
        }
    }

    DatabaseConnection* borrow() {
        std::lock_guard<std::mutex> lock(mtx);
        if (available.empty() && created < maxSize)
            available.push(std::make_unique<DatabaseConnection>(++created));
        auto conn = available.front().get();
        available.pop();
        return conn;
    }

    void release(DatabaseConnection* conn) {
        std::lock_guard<std::mutex> lock(mtx);
        // In real code, you'd match unique_ptr. Here we just push.
        std::cout << "  [Pool] Connection returned\n";
    }
};

int main() {
    ConnectionPool pool(5);
    auto c1 = pool.borrow(); c1->query("SELECT *");
    pool.release(c1);
    return 0;
}
<!-- @endtabs -->

## When to Use

| Signal | Pool Pattern |
|---|---|
| Object creation takes > 10 ms | Reuse across requests |
| Object wraps an external resource (socket, DB handle) | Pool manages lifespan |
| Peak load >> average load | Pre-warm minimum, grow on demand |

## 3-Minute Revision Card

- Pool = borrow → use → return. Avoids create/destroy cost per use.
- Pre-warm minimum connections, grow to max on demand, shrink with TTL
- Thread safety: use BlockingQueue or synchronized queue
- In LLD: connection pool, thread pool, HTTP connection pool`;
