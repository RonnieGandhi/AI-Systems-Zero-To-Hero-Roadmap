import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Object Pool Pattern";
export const summary = "An object pool keeps a set of expensive, reusable objects such as database connections and lends them out instead of creating and destroying one per request. Reach for it when creation is slow or wraps an external resource and peak load is far above the average, and remember that every borrowed object must be returned.";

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
          <p>Some objects are expensive to create, such as database connections, threads and sockets. Creating and destroying one for every request wastes time and can exhaust the resource behind it.</p>
          <p>An object pool avoids that by keeping a set of ready objects. A caller borrows one, uses it and returns it, and the next caller reuses the same object. The pool also puts a ceiling on how many of the objects can exist at once.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "When to Use",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Three signals suggest a pool is worth the extra code. Each one has a matching thing the pool does about it.</p>
          <ContentTable
            headers={[ "Signal", "What the Pool Does" ]}
            rows={[
            {
              "Signal": "Creating the object takes more than about 10 ms",
              "What the Pool Does": "Reuses the same objects across requests"
            },
            {
              "Signal": "The object wraps an external resource such as a socket or a database handle",
              "What the Pool Does": "Manages the lifespan of the resource in one place"
            },
            {
              "Signal": "Peak load is far above the average load",
              "What the Pool Does": "Pre-warms a minimum number of objects and grows on demand up to a maximum"
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Object Pool Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>The <Link prefetch={false} href="/machine-coding/problems/27-online-judge" className="content-internal-link">Online Judge</Link> is a real object pool. <code>SandboxPool</code> builds a configurable number of <code>Sandbox</code> objects up front and keeps the idle ones in a bounded queue. Each judging worker calls <code>acquire</code> to borrow one for a whole submission, and a <code>finally</code> block calls <code>release</code>, which runs <code>Sandbox.reset</code> so no input or state leaks to the next submission.</p>
          <p>When every sandbox is busy, <code>acquire</code> with a timeout of zero fails fast with <code>PoolExhaustedException</code>, and a positive timeout blocks until a release or until it expires. The engine uses a positive timeout and marks a submission as a runtime error if none frees up. The driver shows three submissions sharing two sandboxes with the execution count summed across them, then a pool of one that rejects a second acquire and hands back the very same sandbox after release.</p>
          <p>The nearest relative is the <Link prefetch={false} href="/machine-coding/design-patterns/threadpool" className="content-internal-link">Thread Pool Pattern</Link>, which also reuses expensive objects but keeps the workers and pushes tasks to them through a queue instead of lending the worker to a caller. Two more problems show it in a pool you can read.</p>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/32-job-scheduler" className="content-internal-link">Job Scheduler</Link> hands every due job to a <code>ThreadPoolExecutor</code> named <code>workerPool</code>, so the same few threads run job after job.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/67-thumbnail-service" className="content-internal-link">Thumbnail Service</Link> starts <code>threadCount</code> workers from <code>Executors.newFixedThreadPool</code> that keep pulling job ids from one blocking queue.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Implementation",
      icon: "💻",
      content: (
        <div className="stack-md">
          <p>The first tab is a database connection pool. <code>ConnectionPool</code> pre-warms up to three connections, creates more on demand up to <code>maxSize</code>, and makes a caller wait on <code>borrow</code> when every connection is in use. The second tab is a smaller pool of worker objects whose <code>acquire</code> returns <code>null</code> when none is free instead of waiting.</p>
          <CodeTabs
            tabs={[
              {
                label: "example1.java",
                language: "java",
                code: `// ─── EXAMPLE 1 ──────────────────────────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A database connection pool that reuses expensive connections instead of
// opening a new one for every query.
//
// WHERE THE PATTERN FITS IN:
// ConnectionPool is the Pool. It keeps idle connections in a queue, creates
// more on demand up to maxSize and blocks callers once the cap is reached.
// DatabaseConnection is the pooled resource that callers borrow and release.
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

    @Override
    public String toString() { return String.valueOf(id); }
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
// A small pool of reusable worker objects. They are plain objects and not
// real threads.
//
// WHERE THE PATTERN FITS IN:
// ThreadPool is the Pool. WorkerThread is the reusable object that a caller
// acquires, runs a task on and releases back. acquire returns null when no
// worker is free and does not wait.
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
