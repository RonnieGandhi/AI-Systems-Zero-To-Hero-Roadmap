import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "In-Memory Key-Value Store";
export const summary = "Design an in-memory key-value store supporting GET, SET, DELETE, and ACID transactions with BEGIN, COMMIT, and ROLLBACK, using the Command pattern and a layered write buffer per transaction.";
export const category = "Infrastructure";
export const difficulty = 4;
export const keyFocus = "Nested Transactions & Command Logs";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantReadWriteLock;

interface DatabaseCommand {
    void execute(Map<String, String> buffer, Set<String> deletes);
}

class PutCommand implements DatabaseCommand {
    private final String key;
    private final String value;

    public PutCommand(String key, String value) {
        this.key = key;
        this.value = value;
    }

    @Override
    public void execute(Map<String, String> buffer, Set<String> deletes) {
        deletes.remove(key);
        buffer.put(key, value);
    }
}

class DeleteCommand implements DatabaseCommand {
    private final String key;

    public DeleteCommand(String key) {
        this.key = key;
    }

    @Override
    public void execute(Map<String, String> buffer, Set<String> deletes) {
        buffer.remove(key);
        deletes.add(key);
    }
}

class Transaction {
    private final Map<String, String> localBuffer = new HashMap<>();
    private final Set<String> deletedKeys = new HashSet<>();
    private final List<DatabaseCommand> commandHistory = new ArrayList<>();
    private final Transaction parent;

    public Transaction(Transaction parent) {
        this.parent = parent;
    }

    public Transaction getParent() { return parent; }
    public Map<String, String> getLocalBuffer() { return localBuffer; }
    public Set<String> getDeletedKeys() { return deletedKeys; }

    public void applyCommand(DatabaseCommand cmd) {
        cmd.execute(localBuffer, deletedKeys);
        commandHistory.add(cmd);
    }

    public String get(String key) {
        if (deletedKeys.contains(key)) return null;
        if (localBuffer.containsKey(key)) return localBuffer.get(key);
        if (parent != null) return parent.get(key);
        return null;
    }

    // True when this level or any ancestor deleted the key, so the global value must stay hidden
    public boolean isDeleted(String key) {
        if (deletedKeys.contains(key)) return true;
        if (localBuffer.containsKey(key)) return false;
        return parent != null && parent.isDeleted(key);
    }
}

class InMemoryKVStore {
    private final Map<String, String> globalStore = new ConcurrentHashMap<>();
    private final ThreadLocal<Stack<Transaction>> transactionStack = ThreadLocal.withInitial(Stack::new);
    private final ReentrantReadWriteLock globalLock = new ReentrantReadWriteLock();

    public void begin() {
        Stack<Transaction> stack = transactionStack.get();
        Transaction parent = stack.isEmpty() ? null : stack.peek();
        stack.push(new Transaction(parent));
        System.out.println("[Thread-" + Thread.currentThread().getId() + "] BEGIN Transaction. Stack depth: " + stack.size());
    }

    public void set(String key, String value) {
        DatabaseCommand cmd = new PutCommand(key, value);
        Stack<Transaction> stack = transactionStack.get();
        if (stack.isEmpty()) {
            globalLock.writeLock().lock();
            try {
                globalStore.put(key, value);
                System.out.println("[Thread-" + Thread.currentThread().getId() + "] Global SET: " + key + " = " + value);
            } finally {
                globalLock.writeLock().unlock();
            }
        } else {
            stack.peek().applyCommand(cmd);
            System.out.println("[Thread-" + Thread.currentThread().getId() + "] Transaction SET: " + key + " = " + value);
        }
    }

    public String get(String key) {
        Stack<Transaction> stack = transactionStack.get();
        if (!stack.isEmpty()) {
            Transaction activeTx = stack.peek();
            String val = activeTx.get(key);
            if (val != null || activeTx.isDeleted(key)) {
                return val;
            }
        }
        globalLock.readLock().lock();
        try {
            return globalStore.get(key);
        } finally {
            globalLock.readLock().unlock();
        }
    }

    public void delete(String key) {
        DatabaseCommand cmd = new DeleteCommand(key);
        Stack<Transaction> stack = transactionStack.get();
        if (stack.isEmpty()) {
            globalLock.writeLock().lock();
            try {
                globalStore.remove(key);
                System.out.println("[Thread-" + Thread.currentThread().getId() + "] Global DELETE: " + key);
            } finally {
                globalLock.writeLock().unlock();
            }
        } else {
            stack.peek().applyCommand(cmd);
            System.out.println("[Thread-" + Thread.currentThread().getId() + "] Transaction DELETE: " + key);
        }
    }

    public void commit() {
        Stack<Transaction> stack = transactionStack.get();
        if (stack.isEmpty()) {
            throw new IllegalStateException("No active transaction to commit");
        }
        Transaction activeTx = stack.pop();
        if (stack.isEmpty()) {
            globalLock.writeLock().lock();
            try {
                for (String key : activeTx.getDeletedKeys()) {
                    globalStore.remove(key);
                }
                globalStore.putAll(activeTx.getLocalBuffer());
                System.out.println("[Thread-" + Thread.currentThread().getId() + "] Transaction committed to global store.");
            } finally {
                globalLock.writeLock().unlock();
            }
        } else {
            Transaction parent = stack.peek();
            for (String key : activeTx.getDeletedKeys()) {
                parent.applyCommand(new DeleteCommand(key));
            }
            for (Map.Entry<String, String> entry : activeTx.getLocalBuffer().entrySet()) {
                parent.applyCommand(new PutCommand(entry.getKey(), entry.getValue()));
            }
            System.out.println("[Thread-" + Thread.currentThread().getId() + "] Transaction committed to parent context.");
        }
    }

    public void rollback() {
        Stack<Transaction> stack = transactionStack.get();
        if (stack.isEmpty()) {
            throw new IllegalStateException("No active transaction to rollback");
        }
        stack.pop();
        System.out.println("[Thread-" + Thread.currentThread().getId() + "] Transaction rolled back.");
    }
}

public class InMemoryKVStoreDriver {
    public static void main(String[] args) throws Exception {
        System.out.println("=== IN-MEMORY KEY-VALUE STORE DRIVER ===");
        InMemoryKVStore store = new InMemoryKVStore();

        // 1. Basic Global Operations
        store.set("a", "100");
        System.out.println("Global GET a: " + store.get("a"));

        // 2. Transaction isolation and nested rollback test
        store.begin();
        store.set("a", "200");
        store.set("b", "300");
        System.out.println("Tx GET a: " + store.get("a")); // 200 (dirty read)
        System.out.println("Tx GET b: " + store.get("b")); // 300

        store.begin();
        store.set("b", "400");
        System.out.println("Nested Tx GET b: " + store.get("b")); // 400

        store.rollback(); // Rollback nested transaction
        System.out.println("Post-rollback Tx GET b: " + store.get("b")); // 300 (restored parent state)

        store.commit(); // Commit main transaction
        System.out.println("Post-commit Global GET a: " + store.get("a")); // 200
        System.out.println("Post-commit Global GET b: " + store.get("b")); // 300

        // 2b. A key deleted in a parent transaction stays deleted for a nested transaction
        store.begin();
        store.delete("a");
        store.begin();
        System.out.println("Nested Tx GET a after parent delete: " + store.get("a")); // null
        store.rollback();
        store.rollback();
        System.out.println("Global GET a after both rollbacks: " + store.get("a")); // 200

        // 3. Multi-threaded isolation demonstration
        System.out.println("\\n--- Concurrent Thread Isolation Simulation ---");
        Thread thread1 = new Thread(() -> {
            store.begin();
            store.set("threadLocalKey", "val1");
            System.out.println("Thread-1 Local GET: " + store.get("threadLocalKey"));
            try { Thread.sleep(100); } catch (InterruptedException e) {}
            store.rollback();
            System.out.println("Thread-1 Post-rollback Local GET: " + store.get("threadLocalKey")); // null
        });

        Thread thread2 = new Thread(() -> {
            store.begin();
            store.set("threadLocalKey", "val2");
            System.out.println("Thread-2 Local GET: " + store.get("threadLocalKey"));
            try { Thread.sleep(200); } catch (InterruptedException e) {}
            store.commit();
            System.out.println("Thread-2 Post-commit Global GET: " + store.get("threadLocalKey")); // val2
        });

        thread1.start();
        thread2.start();
        thread1.join();
        thread2.join();

        System.out.println("Global Final GET threadLocalKey: " + store.get("threadLocalKey")); // val2
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export interface DatabaseCommand {
  execute(buffer: Map<string, string>, deletes: Set<string>): void;
}

export class PutCommand implements DatabaseCommand {
  constructor(private readonly key: string, private readonly value: string) {}

  public execute(buffer: Map<string, string>, deletes: Set<string>): void {
    deletes.delete(this.key);
    buffer.set(this.key, this.value);
  }
}

export class DeleteCommand implements DatabaseCommand {
  constructor(private readonly key: string) {}

  public execute(buffer: Map<string, string>, deletes: Set<string>): void {
    buffer.delete(this.key);
    deletes.add(this.key);
  }
}

export class Transaction {
  public localBuffer = new Map<string, string>();
  public deletedKeys = new Set<string>();
  private commandHistory: DatabaseCommand[] = [];

  constructor(public readonly parent: Transaction | null) {}

  public applyCommand(cmd: DatabaseCommand): void {
    cmd.execute(this.localBuffer, this.deletedKeys);
    this.commandHistory.push(cmd);
  }

  public get(key: string): string | null {
    if (this.deletedKeys.has(key)) {
      return null;
    }
    if (this.localBuffer.has(key)) {
      return this.localBuffer.get(key) ?? null;
    }
    if (this.parent) {
      return this.parent.get(key);
    }
    return null;
  }

  // True when this level or any ancestor deleted the key, so the global value must stay hidden
  public isDeleted(key: string): boolean {
    if (this.deletedKeys.has(key)) return true;
    if (this.localBuffer.has(key)) return false;
    return this.parent !== null && this.parent.isDeleted(key);
  }
}

export class InMemoryKVStore {
  private globalStore = new Map<string, string>();
  private transactionStack: Transaction[] = [];

  public begin(): void {
    const parent = this.transactionStack.length > 0 ? this.transactionStack[this.transactionStack.length - 1] : null;
    this.transactionStack.push(new Transaction(parent));
    console.log("Transaction Began. Stack Depth: " + this.transactionStack.length);
  }

  public set(key: string, value: string): void {
    const cmd = new PutCommand(key, value);
    if (this.transactionStack.length === 0) {
      const dummyBuffer = new Map<string, string>();
      const dummyDeletes = new Set<string>();
      cmd.execute(dummyBuffer, dummyDeletes);
      dummyBuffer.forEach((val, k) => this.globalStore.set(k, val));
      console.log("Global SET: " + key + " = " + value);
    } else {
      const activeTx = this.transactionStack[this.transactionStack.length - 1];
      activeTx.applyCommand(cmd);
      console.log("Transaction SET: " + key + " = " + value);
    }
  }

  public get(key: string): string | null {
    if (this.transactionStack.length > 0) {
      const activeTx = this.transactionStack[this.transactionStack.length - 1];
      const val = activeTx.get(key);
      if (val !== null || activeTx.isDeleted(key)) {
        return val;
      }
    }
    return this.globalStore.get(key) ?? null;
  }

  public delete(key: string): void {
    const cmd = new DeleteCommand(key);
    if (this.transactionStack.length === 0) {
      this.globalStore.delete(key);
      console.log("Global DELETE: " + key);
    } else {
      const activeTx = this.transactionStack[this.transactionStack.length - 1];
      activeTx.applyCommand(cmd);
      console.log("Transaction DELETE: " + key);
    }
  }

  public commit(): void {
    if (this.transactionStack.length === 0) {
      throw new Error("No active transaction to commit");
    }
    const activeTx = this.transactionStack.pop()!;
    if (this.transactionStack.length === 0) {
      activeTx.deletedKeys.forEach((key) => this.globalStore.delete(key));
      activeTx.localBuffer.forEach((val, key) => this.globalStore.set(key, val));
      console.log("Transaction committed to global store.");
    } else {
      const parent = this.transactionStack[this.transactionStack.length - 1];
      activeTx.deletedKeys.forEach((key) => parent.applyCommand(new DeleteCommand(key)));
      activeTx.localBuffer.forEach((val, key) => parent.applyCommand(new PutCommand(key, val)));
      console.log("Transaction committed to parent transaction context.");
    }
  }

  public rollback(): void {
    if (this.transactionStack.length === 0) {
      throw new Error("No active transaction to rollback");
    }
    this.transactionStack.pop();
    console.log("Transaction rolled back.");
  }
}

// ─── DRIVER EXECUTION ───────────────────────────────────────────────────────
export function runDriver(): void {
  console.log("=== RUNNING TYPESCRIPT IN-MEMORY KV STORE DRIVER ===");
  const store = new InMemoryKVStore();
  store.set("x", "1");
  store.begin();
  store.set("x", "2");
  store.set("y", "3");
  console.log("Tx GET x: " + store.get("x")); // 2
  store.begin();
  store.set("y", "4");
  console.log("Nested Tx GET y: " + store.get("y")); // 4
  store.rollback();
  console.log("Post-rollback Tx GET y: " + store.get("y")); // 3
  store.commit();
  console.log("Global GET x: " + store.get("x")); // 2
  console.log("Global GET y: " + store.get("y")); // 3

  // A key deleted in a parent transaction stays deleted for a nested transaction
  store.begin();
  store.delete("x");
  store.begin();
  console.log("Nested Tx GET x after parent delete: " + store.get("x")); // null
  store.rollback();
  store.rollback();
  console.log("Global GET x after both rollbacks: " + store.get("x")); // 2
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import threading
import time

class DatabaseCommand:
    def execute(self, buffer: dict, deletes: set):
        pass

class PutCommand(DatabaseCommand):
    def __init__(self, key: str, value: str):
        self.key = key
        self.value = value

    def execute(self, buffer: dict, deletes: set):
        deletes.discard(self.key)
        buffer[self.key] = self.value

class DeleteCommand(DatabaseCommand):
    def __init__(self, key: str):
        self.key = key

    def execute(self, buffer: dict, deletes: set):
        buffer.pop(self.key, None)
        deletes.add(self.key)

class Transaction:
    def __init__(self, parent: 'Transaction' = None):
        self.parent = parent
        self.local_buffer = {}
        self.deleted_keys = set()
        self.command_history = []

    def apply_command(self, cmd: DatabaseCommand):
        cmd.execute(self.local_buffer, self.deleted_keys)
        self.command_history.append(cmd)

    def get(self, key: str) -> str | None:
        if key in self.deleted_keys:
            return None
        if key in self.local_buffer:
            return self.local_buffer[key]
        if self.parent:
            return self.parent.get(key)
        return None

    # True when this level or any ancestor deleted the key, so the global value must stay hidden
    def is_deleted(self, key: str) -> bool:
        if key in self.deleted_keys:
            return True
        if key in self.local_buffer:
            return False
        return self.parent is not None and self.parent.is_deleted(key)

class InMemoryKVStore:
    def __init__(self):
        self.global_store = {}
        self._local = threading.local()
        self.global_lock = threading.RLock()

    @property
    def _stack(self) -> list[Transaction]:
        if not hasattr(self._local, 'stack'):
            self._local.stack = []
        return self._local.stack

    def begin(self):
        parent = self._stack[-1] if self._stack else None
        self._stack.append(Transaction(parent))
        print(f"[Thread-{threading.get_ident()}] BEGIN Transaction. Stack depth: {len(self._stack)}")

    def set(self, key: str, value: str):
        cmd = PutCommand(key, value)
        if not self._stack:
            with self.global_lock:
                self.global_store[key] = value
                print(f"[Thread-{threading.get_ident()}] Global SET: {key} = {value}")
        else:
            self._stack[-1].apply_command(cmd)
            print(f"[Thread-{threading.get_ident()}] Transaction SET: {key} = {value}")

    def get(self, key: str) -> str | None:
        if self._stack:
            active_tx = self._stack[-1]
            val = active_tx.get(key)
            if val is not None or active_tx.is_deleted(key):
                return val
        with self.global_lock:
            return self.global_store.get(key)

    def delete(self, key: str):
        cmd = DeleteCommand(key)
        if not self._stack:
            with self.global_lock:
                self.global_store.pop(key, None)
                print(f"[Thread-{threading.get_ident()}] Global DELETE: {key}")
        else:
            self._stack[-1].apply_command(cmd)
            print(f"[Thread-{threading.get_ident()}] Transaction DELETE: {key}")

    def commit(self):
        if not self._stack:
            raise RuntimeError("No active transaction to commit")
        active_tx = self._stack.pop()
        if not self._stack:
            with self.global_lock:
                for k in active_tx.deleted_keys:
                    self.global_store.pop(k, None)
                self.global_store.update(active_tx.local_buffer)
                print(f"[Thread-{threading.get_ident()}] Transaction committed to global store.")
        else:
            parent = self._stack[-1]
            for k in active_tx.deleted_keys:
                parent.apply_command(DeleteCommand(k))
            for k, v in active_tx.local_buffer.items():
                parent.apply_command(PutCommand(k, v))
            print(f"[Thread-{threading.get_ident()}] Transaction committed to parent transaction context.")

    def rollback(self):
        if not self._stack:
            raise RuntimeError("No active transaction to rollback")
        self._stack.pop()
        print(f"[Thread-{threading.get_ident()}] Transaction rolled back.")

if __name__ == "__main__":
    print("=== RUNNING IN-MEMORY KV STORE PYTHON DRIVER ===")
    store = InMemoryKVStore()
    
    store.set("a", "1")
    store.begin()
    store.set("a", "2")
    store.begin()
    store.set("a", "3")
    print("Nested Tx GET a:", store.get("a")) # 3
    store.rollback()
    print("Post-rollback Tx GET a:", store.get("a")) # 2
    store.commit()
    print("Global GET a:", store.get("a")) # 2

    # A key deleted in a parent transaction stays deleted for a nested transaction
    store.begin()
    store.delete("a")
    store.begin()
    print("Nested Tx GET a after parent delete:", store.get("a")) # None
    store.rollback()
    store.rollback()
    print("Global GET a after both rollbacks:", store.get("a")) # 2
`;

export const content: ProblemContent = {
  slug: "10-in-memory-kv-store",
  quickCard: {
    kind: "lld",
    entities: [
      "InMemoryKVStore",
      "Transaction",
      "DatabaseCommand",
      "PutCommand",
      "DeleteCommand",
    ],
    patterns: [
      { pattern: "Command", where: "`PutCommand` and `DeleteCommand` wrap each mutation, and a nested commit applies a child's changes to its parent through them." },
      { pattern: "Write overlay", where: "A `Transaction` holds only its own buffer, delete set and `parent`, so rollback discards the layer and no snapshot is taken." },
      { pattern: "Read-write lock", where: "`globalLock` lets many reads share the committed map, while outermost commits and non-transactional writes take the write lock." },
    ],
    keyIdea: "Each open `Transaction` holds only its own buffer and delete set plus a `parent` pointer. A read checks deletes, then buffer, then walks up to the global map, giving read-your-writes without copying the store. Commit folds into the parent, rollback is a pop.",
    hazard: "One thread's uncommitted writes leaking to others, or commits colliding. The transaction stack is a `ThreadLocal`, and the global map sits behind a `ReentrantReadWriteLock` where commits take the write lock.",
    extensions: [
      "Add key TTLs by storing an expiry per entry and checking it lazily inside `get`.",
      "Detect write conflicts at the outermost commit by recording versions, so concurrent transactions do not overwrite each other silently.",
      "Add durability by appending each committed command to a write-ahead log and replaying it on startup.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "A parent transaction deletes a key and a nested transaction reads it. How does the code return null and not the global value?",
        answer: "InMemoryKVStore.get asks the active Transaction for the value. Transaction.get returns null for a key in deletedKeys, but null also means not found, so get cannot tell the two apart. That is why it also calls isDeleted, which walks the parent chain and stops at a local buffer hit. If any level deleted the key, get returns null and never reads globalStore. Without isDeleted the deleted key would reappear from the global map.",
        level: "senior",
      },
      {
        question: "What exactly happens to the parent when a nested transaction commits, and what ordering bug could appear?",
        answer: "commit pops the child, then replays its deletedKeys as DeleteCommand and its localBuffer as PutCommand into the parent through applyCommand. Deletes go first, then puts. Order matters only if a key is in both sets, and it cannot be, because PutCommand removes the key from deletes and DeleteCommand removes it from the buffer. So each key lands in exactly one set and the replay is safe in either order.",
        level: "senior",
      },
      {
        question: "Two threads each begin a transaction and write the same key. What is the outcome and what isolation level is this?",
        answer: "Each thread has its own Stack in the ThreadLocal, so neither sees the other's writes before commit. Whoever commits last overwrites the other, because the outermost commit does remove and putAll under the write lock with no version check. That is a lost update, and reads of the global map are read committed, not repeatable. To fix it I would store a version per key and compare at commit, aborting on a mismatch.",
        level: "senior",
      },
      {
        question: "How do you test rollback and nested commit deterministically?",
        answer: "Everything for one thread is plain sequential code, so a test can call begin, set, begin, set, rollback and assert get on each step, as the driver does for key b going from 400 back to 300. For the threaded isolation case, use two latches instead of Thread.sleep so thread two commits only after thread one has read. The println calls in each method add noise, so I would move logging behind an injectable listener.",
        level: "senior",
      },
      {
        question: "A reader must never see half of a large commit. Does the current design guarantee that?",
        answer: "Yes for committed state. The outermost commit holds globalLock.writeLock while it removes deleted keys and calls putAll, and get takes the readLock, so a reader sees all of it or none. The weak point is a non-transactional reader that bypasses the lock. Also globalStore is a ConcurrentHashMap, so the lock is what gives multi key atomicity, not the map. The cost is that one long commit blocks every reader.",
        level: "staff",
      },
      {
        question: "Add durability. Where does a write ahead log go and what is the failure mode?",
        answer: "At the outermost commit, before the write lock section changes globalStore, append the transaction's deletes and puts to a log file and flush. On startup, replay the log into globalStore. The Command objects already describe each change, so I would give DatabaseCommand a serialise method. The failure mode is a crash between the append and the map update, which replay fixes, and a torn last record, which needs a checksum so replay can stop cleanly.",
        level: "staff",
      },
      {
        question: "The store has to serve a dataset too large for one lock. What breaks and how do you shard?",
        answer: "Every outermost commit and every non transactional set takes the single globalLock write lock, so writers serialise even on unrelated keys. I would split globalStore into shards, each with its own ReentrantReadWriteLock, and route by key hash. A commit touching several shards must take all their write locks in a fixed shard order to avoid deadlock. The cost is that commit atomicity now depends on that ordering and holds longer for wide transactions.",
        level: "staff",
      },
      {
        question: "Why layered buffers with a parent pointer and not a full snapshot copy per BEGIN?",
        answer: "A copy of globalStore on every begin costs memory and time proportional to store size, even for a one key change. A Transaction only holds its own localBuffer and deletedKeys, so begin is O(1) and rollback is a pop of the stack. The price is that get may walk several parents, one hop per nesting level, and the transaction does not see a frozen view of global data, since other commits show through.",
        level: "staff",
      },
    ],
  },
  title: "In-Memory Key-Value Store",
  order: 10,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Scope (In-Scope)</h3>
            <ul>
              <li><strong>Basic Operations</strong>: Supports standard key-value map GET, SET, and DELETE methods.</li>
              <li><strong>Nested Transactions</strong>: Support BEGIN transactions inside parent operations recursively.</li>
              <li><strong>Read-Your-Writes Consistency</strong>: Operations inside an active transaction instantly perceive local dirty changes before committed values.</li>
              <li><strong>ACID Rollback Protection</strong>: ROLLBACK operations atomically discard all nested mutations, preserving global keys.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Durable Disk Log Persistence</strong>: All mutations reside entirely in memory. Out-of-scope to manage write-ahead logs to local file systems.</li>
              <li><strong>No Range Queries / Custom Scans</strong>: The engine does not evaluate key prefix ranges or conditional sweeps.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Class Diagram & Entity Relationships",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The store keeps the committed global map plus a per-thread stack of transactions, and it applies every mutation as a command object. Each transaction is a write layer that holds only its own changes and points to its parent, so nested begins form a chain and a rollback is just a pop. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
In-Memory Key-Value Store  ·  UML Class Diagram
================================================================================================

                       ┌──────────────────────────────────────────────────────┐
                       │                   InMemoryKVStore                    │
                       ├──────────────────────────────────────────────────────┤
                       │ - globalStore: Map<String, String>                   │
                       │ - transactionStack: ThreadLocal<Stack<Transaction>>  │
                       │ - globalLock: ReentrantReadWriteLock                 │
                       ├──────────────────────────────────────────────────────┤
                       │ + begin(): void                                      │
                       │ + set(k, v): void                                    │
                       │ + get(k): String                                     │
                       │ + delete(k): void                                    │
                       │ + commit(): void                                     │
                       │ + rollback(): void                                   │
                       └───────────────────────────┬──────────────────────────┘
                                                   │
                        ┌──────────────────────────┴──────────────────────────┐
                        │                                                     │
                        ▼                                                     ▼
  ┌──────────────────────────────────────────┐              ┌───────────────────────────────────┐
  │               Transaction                │              │            «interface»            │
  ├──────────────────────────────────────────┤              │          DatabaseCommand          │
  │ - localBuffer: Map<String, String>       │              ├───────────────────────────────────┤
  │ - deletedKeys: Set<String>               │              │ + execute(buffer, deletes): void  │
  │ - commandHistory: List<DatabaseCommand>  │              └───────────────△───────────────────┘
  │ - parent: Transaction                    │                              ┊
  ├──────────────────────────────────────────┤                              ┊
  │ + applyCommand(cmd): void                │                              ┊
  │ + get(k): String                         │                              ┊
  │ + isDeleted(k): bool                     │                              ┊
  └──────────────────────────────────────────┘                              ┊
                                ⟲ parent (nested savepoint chain)           ┊
                                                                            ┊
                                                                            ┊
                                                                            ┊ implements  (Command pattern)
                                                                            ┊
                                                      ┌─────────────────────┴───────────────────────┐
                                                      ┊                                             ┊
                                                  ┌──────────────────────┐        ┌──────────────────────┐
                                                  │      PutCommand      │        │    DeleteCommand     │
                                                  ├──────────────────────┤        ├──────────────────────┤
                                                  │ - key: String        │        │ - key: String        │
                                                  │ - value: String      │        ├──────────────────────┤
                                                  ├──────────────────────┤        │ + execute(..): void  │
                                                  │ + execute(..): void  │        └──────────────────────┘
                                                  └──────────────────────┘

  AHA: begin() pushes a Transaction savepoint onto a thread-local stack; a read walks
  deletedKeys → localBuffer → parent → globalStore (read-your-writes). commit folds a
  child's commands into its parent; rollback is just a pop, so nested undo is free.

  Legend:   ◆── owns / controls    ⟲ self-reference (parent)    △── implements interface
`} />
          <ul>
            <li><strong>Per-thread isolation</strong>: the transaction stack is thread-local, so one thread&rsquo;s uncommitted writes are invisible to every other thread.</li>
            <li><strong>Savepoint chain</strong>: each <code>Transaction</code> holds a buffer, a delete set, and a parent pointer, so a nested lookup walks up the chain and a rollback discards one level instantly.</li>
            <li><strong>Command encapsulation</strong>: <code>PutCommand</code> and <code>DeleteCommand</code> implement one interface, so commit can replay a child&rsquo;s changes onto its parent uniformly.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns & SOLID Principles",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Command Pattern (Database Actions)</strong>:
              Encapsulates the modification operations (SET and DELETE inside a transaction) as command objects (<code>PutCommand</code> and <code>DeleteCommand</code>), standardizing how modifications are applied to a transaction and how a nested commit propagates them to its parent. Each transaction also keeps its commands in <code>commandHistory</code>, which the blueprint never reads back, so that list is the hook for an undo or audit log and is not what rollback uses.
            </li>
            <li><strong>Write Overlay on a Parent Chain (Not Memento)</strong>:
              A memento would capture a snapshot of the store so it could be restored later, and this blueprint never copies the store. Each <code>Transaction</code> records only the changes made at its own level in <code>localBuffer</code> and <code>deletedKeys</code>, plus a <code>parent</code> pointer. A read walks up the chain and falls through to <code>globalStore</code>, and rollback simply pops the transaction so its overlay is discarded. The Memento Pattern would apply if <code>begin()</code> copied the store, or the old value of each key, so that rollback could restore it.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>Transaction</code> is solely focused on active change sets. <code>InMemoryKVStore</code> coordinates global index commits.
            </li>
            <li><strong>Parent Chain (Nested Transactions)</strong>:
              This is a data structure choice and not a GoF pattern. Each transaction points to the one below it through <code>parent</code>, so a nested lookup walks up the chain and a nested commit folds one level into the layer beneath it.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Nested Transaction Resolution",
      icon: "∑",
      content: (
        <div className="stack-md">
          <h3>Read-your-writes across a chain of savepoints</h3>
          <p>
            Each open transaction is a savepoint holding only its own changes: a buffer of written keys and a set of deleted keys. A read starts at the innermost transaction and walks outward. If the key sits in this level&rsquo;s delete set the answer is absent, if it sits in this level&rsquo;s buffer that value wins, otherwise the lookup falls through to the parent and finally to the committed global map. This layered search is what gives read-your-writes consistency without copying the whole store on every begin.
          </p>
          <ol>
            <li>Check the current transaction&rsquo;s delete set, then its write buffer.</li>
            <li>On a miss, repeat against the parent transaction, level by level, and a delete at any level ends the search with absent.</li>
            <li>If no level answers, read the committed global map.</li>
          </ol>
          <h3>Commit folds a child into its parent, rollback just pops</h3>
          <p>
            Commit pops the innermost transaction and replays its writes and deletes one level down. If a parent exists, the changes merge into the parent&rsquo;s buffer and become visible only there, preserving isolation. If this was the outermost transaction, the changes flush into the global map under a write lock and become durable for everyone. Rollback is the cheap case: popping the transaction throws its buffer away, so every nested change vanishes at once with no undo log to unwind.
          </p>
          <p>
            Storing changes as command objects is what makes the fold uniform. Commit simply re-applies each child command to the parent, so put and delete propagate through the same path rather than through special-cased branches.
          </p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Transaction Life Cycle</h3>
          <ol>
            <li>Client invokes <code>begin()</code>:
              <ol type="a">
                <li>Create new <code>Transaction</code> instance passing top of stack as parent.</li>
                <li>Push new instance to stack.</li>
              </ol>
            </li>
            <li>User invokes mutations: <code>set(k, v)</code> or <code>delete(k)</code>:
              <ol type="a">
                <li>Encapsulate action in a <code>DatabaseCommand</code> object.</li>
                <li>If stack is empty, apply command directly to <code>globalStore</code> under a global lock.</li>
                <li>Otherwise, apply command on the active transaction buffer.</li>
              </ol>
            </li>
            <li>User queries index: <code>get(k)</code>:
              <ol type="a">
                <li>Search active transaction local buffer, moving up parent hierarchy.</li>
                <li>On mismatch, fallback to query global committed store under a global read lock.</li>
              </ol>
            </li>
            <li>User triggers <code>commit()</code>:
              <ol type="a">
                <li>Pop active transaction from stack.</li>
                <li>If stack is now empty, flush all dirty local buffers and deletions directly to the global store under a global write lock.</li>
                <li>Otherwise, propagate active transaction's deleted keys and put buffers down to the parent transaction using commands.</li>
              </ol>
            </li>
          </ol>
        </div>
      ),
    },
    {
      type: "concurrency-strategy",
      title: "Concurrency & Thread Safety Strategy",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>
            In highly concurrent applications, multiple developer threads invoke keys mutations simultaneously. Without safety plans, commits collide:
          </p>
          <ul>
            <li><strong>Thread-Local Isolation</strong>: Wrap transaction stack allocations in Thread-Local variables (<code>ThreadLocal&lt;Stack&lt;Transaction&gt;&gt;</code>) to isolate execution contexts completely per-thread, ensuring uncommitted updates are strictly invisible to other threads.</li>
            <li><strong>Global Reentrant Read-Write Locks</strong>: <code>InMemoryKVStore.globalLock</code> is a <code>ReentrantReadWriteLock</code> (see <Link prefetch={false} href="/machine-coding/design-patterns/readwritelock" className="content-internal-link">Read-Write Lock</Link>) over the committed global map. After checking the thread&rsquo;s own transaction, <code>get</code> reads the global map under the read lock, so many readers proceed together. Non-transactional <code>set</code> and <code>delete</code>, and the outermost <code>commit</code>, take the write lock, which serializes them against every reader so a commit lands as one step. Transactions themselves need no lock because each thread only touches its own stack.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Thread-safe reference implementations showing the savepoint chain, command replay, and read-your-writes resolution in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>The key-value store combines transactional state with the Command pattern and a layered write overlay. Those ideas carry into any system that needs isolation or replayable mutations.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> often sits in front of a store like this and shares its per-client state and locking concerns.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/05-splitwise" className="content-internal-link">Splitwise</Link> also needs atomic, consistent updates to a shared ledger.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/19-digital-wallet" className="content-internal-link">Digital Wallet</Link> applies the same transactional discipline to money movements.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/command" className="content-internal-link">Command</Link> encapsulates each mutation so it can be replayed onto a parent context.</li>
          </ul>
          <h3>Core Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> explains why replaying committed commands must stay safe under retries.</li>
          </ul>
        </div>
      ),
    },
  ],
};
