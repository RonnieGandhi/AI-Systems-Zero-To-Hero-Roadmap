import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Object Pool Pattern";
export const summary = "Walkthrough of the Object Pool Pattern design pattern.";

export const content: ProblemContent = {
  slug: "objectpool",
  title: "Object Pool Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Creating objects (DB connections, threads, sockets) is expensive. Instead of creating and destroying them per request, maintain a pool of reusable objects. Borrow, use, return.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "When to Use",
      icon: "✦",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={[ "Signal", "Pool Pattern" ]}
            rows={[
            {
              "Signal": "Object creation takes > 10 ms",
              "Pool Pattern": "Reuse across requests"
            },
            {
              "Signal": "Object wraps an external resource (socket, DB handle)",
              "Pool Pattern": "Pool manages lifespan"
            },
            {
              "Signal": "Peak load >> average load",
              "Pool Pattern": "Pre-warm minimum, grow on demand"
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Implementation",
      icon: "💻",
      content: (
        <div className="stack-md">
          <CodeTabs
            tabs={[
              {
                label: "example1.java",
                language: "java",
                code: `// ─── EXAMPLE 1 ──────────────────────────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A database connection manager reusing a static set of heavy socket
// connections.
//
// WHERE THE PATTERN FITS IN:
// DatabaseConnectionPool acts as the Pool manager, tracking active and idle
// Connection client instances to throttle load.
// ────────────────────────────────────────────────────────────────────────────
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
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: WORKER THREAD OBJECT POOL ─────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A multithreaded task executive managing worker threads in a game loop.
//
// WHERE THE PATTERN FITS IN:
// ThreadPool is the Pool. WorkerThread is the reusable Object being acquired,
// executed, and released back to prevent garbage collector overhead.
// ────────────────────────────────────────────────────────────────────────────
import java.util.*;

class WorkerThread {
    private final int id;
    public WorkerThread(int id) { this.id = id; }
    public void runTask(String task) { System.out.println("Thread " + id + " running: " + task); }
}

class ThreadPool {
    private final List<WorkerThread> available = new ArrayList<>();
    public ThreadPool(int size) {
        for (int i = 1; i <= size; i++) available.add(new WorkerThread(i));
    }
    public synchronized WorkerThread acquire() {
        return available.isEmpty() ? null : available.remove(0);
    }
    public synchronized void release(WorkerThread t) {
        available.add(t);
    }
}

public class Main {
    public static void main(String[] args) {
        ThreadPool pool = new ThreadPool(2);
        WorkerThread t1 = pool.acquire();
        if (t1 != null) {
            t1.runTask("Compute Matrix");
            pool.release(t1);
        }
    }
}`
              }
            ]}
          />
        </div>
      ),
    }
  ],
};
