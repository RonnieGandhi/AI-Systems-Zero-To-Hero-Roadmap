import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Distributed Lock Manager";
export const summary = "Design an LLD model of a distributed lock manager supporting lease-based locking, lock renewal, fencing tokens to prevent stale-lock actions, and deadlock detection.";
export const category = "Infrastructure";
export const difficulty = 4;
export const keyFocus = "Lease Management, Fencing";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.ReentrantLock;

class DistributedLock {
    private final String lockId;
    private final ReentrantLock internalLock = new ReentrantLock();
    
    private String holderClientId;
    private long leaseExpiryTime;
    private int reentrancyCount = 0;
    private final AtomicLong fencingTokenCounter = new AtomicLong(0);
    private long activeFencingToken = 0;

    public DistributedLock(String lockId) {
        this.lockId = lockId;
    }

    public String getLockId() { return lockId; }
    
    public String getHolderClientId() { 
        internalLock.lock();
        try { return holderClientId; } finally { internalLock.unlock(); }
    }

    public long getLeaseExpiryTime() { 
        internalLock.lock();
        try { return leaseExpiryTime; } finally { internalLock.unlock(); }
    }

    public long getActiveFencingToken() { 
        internalLock.lock();
        try { return activeFencingToken; } finally { internalLock.unlock(); }
    }

    public long tryAcquire(String clientId, long ttlMillis, long now) {
        internalLock.lock();
        try {
            if (holderClientId == null || leaseExpiryTime < now) {
                // Free or expired lock acquisition
                this.holderClientId = clientId;
                this.leaseExpiryTime = now + ttlMillis;
                this.reentrancyCount = 1;
                this.activeFencingToken = fencingTokenCounter.incrementAndGet();
                return activeFencingToken;
            } else if (holderClientId.equals(clientId)) {
                // Reentrant acquire
                this.reentrancyCount++;
                this.leaseExpiryTime = now + ttlMillis; // Renew lease
                return activeFencingToken;
            }
            return -1; // Failed to acquire
        } finally {
            internalLock.unlock();
        }
    }

    public boolean tryRelease(String clientId) {
        internalLock.lock();
        try {
            if (holderClientId != null && holderClientId.equals(clientId)) {
                reentrancyCount--;
                if (reentrancyCount == 0) {
                    this.holderClientId = null;
                    this.leaseExpiryTime = 0;
                }
                return true;
            }
            return false;
        } finally {
            internalLock.unlock();
        }
    }

    public boolean tryRenew(String clientId, long ttlMillis, long now) {
        internalLock.lock();
        try {
            if (holderClientId != null && holderClientId.equals(clientId) && leaseExpiryTime >= now) {
                this.leaseExpiryTime = now + ttlMillis;
                return true;
            }
            return false;
        } finally {
            internalLock.unlock();
        }
    }
}

class FencingTokenValidator {
    // Resource ID -> Last Accepted Monotonic Fencing Token
    private final ConcurrentHashMap<String, Long> resourceTokens = new ConcurrentHashMap<>();

    public boolean validateAndWrite(String resourceId, long incomingFencingToken, String payload) {
        // Atomic compare-and-swap update via compute
        final boolean[] accepted = { false };
        resourceTokens.compute(resourceId, (id, currentToken) -> {
            if (currentToken == null || incomingFencingToken > currentToken) {
                accepted[0] = true;
                return incomingFencingToken;
            }
            return currentToken;
        });

        if (accepted[0]) {
            System.out.println("  [WRITE ACCEPTED] Token " + incomingFencingToken + " wrote: " + payload);
            return true;
        } else {
            System.out.println("  [WRITE REJECTED] Stale Token " + incomingFencingToken + " blocked for write: " + payload);
            return false;
        }
    }
}

class DeadlockDetector {
    // Wait-For Graph: Client A waiting for Client B
    private final Map<String, Set<String>> waitForGraph = new ConcurrentHashMap<>();

    public synchronized void addWaitRelation(String clientA, String clientB) {
        waitForGraph.computeIfAbsent(clientA, k -> new HashSet<>()).add(clientB);
    }

    public synchronized void removeWaitRelation(String clientA, String clientB) {
        Set<String> relations = waitForGraph.get(clientA);
        if (relations != null) {
            relations.remove(clientB);
            if (relations.isEmpty()) waitForGraph.remove(clientA);
        }
    }

    // A client that obtained its lock is no longer waiting on anyone
    public synchronized void clearWaits(String clientA) {
        waitForGraph.remove(clientA);
    }

    public synchronized boolean detectDeadlock() {
        Set<String> visited = new HashSet<>();
        Set<String> stack = new HashSet<>();

        for (String node : waitForGraph.keySet()) {
            if (hasCycleDFS(node, visited, stack)) {
                return true;
            }
        }
        return false;
    }

    private boolean hasCycleDFS(String node, Set<String> visited, Set<String> stack) {
        if (stack.contains(node)) return true;
        if (visited.contains(node)) return false;

        visited.add(node);
        stack.add(node);

        Set<String> neighbors = waitForGraph.get(node);
        if (neighbors != null) {
            for (String neighbor : neighbors) {
                if (hasCycleDFS(neighbor, visited, stack)) {
                    return true;
                }
            }
        }

        stack.remove(node);
        return false;
    }
}

class DistributedLockManager {
    private final ConcurrentHashMap<String, DistributedLock> lockStore = new ConcurrentHashMap<>();
    private final DeadlockDetector deadlockDetector = new DeadlockDetector();

    public long acquireLock(String lockId, String clientId, long ttlMillis) {
        DistributedLock lock = lockStore.computeIfAbsent(lockId, k -> new DistributedLock(lockId));
        long now = System.currentTimeMillis();

        long token = lock.tryAcquire(clientId, ttlMillis, now);
        if (token != -1) {
            deadlockDetector.clearWaits(clientId);
            return token;
        }

        // Wait-for graph checking
        String currentHolder = lock.getHolderClientId();
        if (currentHolder != null && !currentHolder.equals(clientId)) {
            deadlockDetector.addWaitRelation(clientId, currentHolder);
            if (deadlockDetector.detectDeadlock()) {
                deadlockDetector.removeWaitRelation(clientId, currentHolder);
                throw new IllegalStateException("Deadlock cycle detected! Locking aborted.");
            }
        }
        return -1;
    }

    public boolean releaseLock(String lockId, String clientId) {
        DistributedLock lock = lockStore.get(lockId);
        if (lock != null) {
            return lock.tryRelease(clientId);
        }
        return false;
    }

    public boolean renewLock(String lockId, String clientId, long ttlMillis) {
        DistributedLock lock = lockStore.get(lockId);
        if (lock != null) {
            return lock.tryRenew(clientId, ttlMillis, System.currentTimeMillis());
        }
        return false;
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== STARTING DISTRIBUTED LOCK MANAGER SIMULATION ===");
        DistributedLockManager manager = new DistributedLockManager();
        FencingTokenValidator storageValidator = new FencingTokenValidator();

        // Scenario 1: Reentrancy Test
        System.out.println("--- Testing Reentrant Locking ---");
        long tokenA1 = manager.acquireLock("lock-1", "client-A", 1000);
        System.out.println("  Acquired lock-1 (Token: " + tokenA1 + ")");
        long tokenA2 = manager.acquireLock("lock-1", "client-A", 1000);
        System.out.println("  Reentered lock-1 successfully (Token: " + tokenA2 + ")");
        manager.releaseLock("lock-1", "client-A");
        manager.releaseLock("lock-1", "client-A");
        System.out.println("  Released reentrant lock.");

        // Scenario 2: Fencing Token Race Condition Resolution (Martin Kleppmann's classic scenario)
        System.out.println("\\n--- Testing Fencing Token Race Condition Resolution ---");
        
        // Client A acquires lock-2 with 100ms TTL
        long clientAToken = manager.acquireLock("lock-2", "client-A", 100);
        System.out.println("  Client A acquires lock-2 (Token: " + clientAToken + ")");
        
        // Client A goes to sleep simulating a long Stop-the-World GC Pause
        System.out.println("  [STW GC] Client A enters deep GC pause...");
        Thread.sleep(200); // 200ms sleep (> 100ms TTL)
        
        // Lock expires. Client B acquires lock-2 and gets a newer token
        long clientBToken = manager.acquireLock("lock-2", "client-B", 1000);
        System.out.println("  Client B acquires lock-2 (Token: " + clientBToken + ")");
        
        // Client B successfully writes to storage
        storageValidator.validateAndWrite("db-row-777", clientBToken, "Client B Update");
        
        // Client A wakes up from GC and tries to write with stale token
        System.out.println("  [GC OVER] Client A wakes up and attempts stale write...");
        storageValidator.validateAndWrite("db-row-777", clientAToken, "Client A Stale Update");

        // Scenario 3: Deadlock Detection
        System.out.println("\\n--- Testing Deadlock Detection ---");
        manager.acquireLock("resource-X", "client-1", 5000);
        manager.acquireLock("resource-Y", "client-2", 5000);

        // Simulate wait-for graph: Client 1 wants Y, Client 2 wants X
        System.out.println("  Constructing wait-for relations...");
        try {
            manager.acquireLock("resource-Y", "client-1", 5000);
        } catch (Exception e) {
            System.out.println("  Immediate request tracking failed or blocked.");
        }
        
        try {
            System.out.println("  Client 2 attempting lock on resource-X...");
            manager.acquireLock("resource-X", "client-2", 5000);
        } catch (IllegalStateException e) {
            System.out.println("  [DEADLOCK BLOCKED] " + e.getMessage());
        }

        // Scenario 4: a wait that has ended must not leave a stale edge behind
        System.out.println("\\n--- Testing No False Deadlock After A Wait Ends ---");
        manager.acquireLock("resource-P", "client-3", 5000);
        manager.acquireLock("resource-P", "client-4", 5000); // client-4 waits on client-3
        manager.releaseLock("resource-P", "client-3");
        manager.acquireLock("resource-P", "client-4", 5000); // client-4 now holds it and stops waiting
        long attempt = manager.acquireLock("resource-P", "client-3", 5000); // client-3 now waits on client-4
        System.out.println("  Client 3 waits on client-4 with no false deadlock (result: " + attempt + ")");

        System.out.println("=== DISTRIBUTED LOCK MANAGER SIMULATION COMPLETE ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export class DistributedLock {
  public holderClientId: string | null = null;
  public leaseExpiryTime = 0;
  private reentrancyCount = 0;
  private fencingTokenCounter = 0;
  private activeFencingToken = 0;

  constructor(public readonly lockId: string) {}

  public getActiveFencingToken(): number {
    return this.activeFencingToken;
  }

  public tryAcquire(clientId: string, ttlMillis: number, now: number): number {
    if (this.holderClientId === null || this.leaseExpiryTime < now) {
      this.holderClientId = clientId;
      this.leaseExpiryTime = now + ttlMillis;
      this.reentrancyCount = 1;
      this.fencingTokenCounter++;
      this.activeFencingToken = this.fencingTokenCounter;
      return this.activeFencingToken;
    } else if (this.holderClientId === clientId) {
      this.reentrancyCount++;
      this.leaseExpiryTime = now + ttlMillis;
      return this.activeFencingToken;
    }
    return -1;
  }

  public tryRelease(clientId: string): boolean {
    if (this.holderClientId !== null && this.holderClientId === clientId) {
      this.reentrancyCount--;
      if (this.reentrancyCount === 0) {
        this.holderClientId = null;
        this.leaseExpiryTime = 0;
      }
      return true;
    }
    return false;
  }

  public tryRenew(clientId: string, ttlMillis: number, now: number): boolean {
    if (this.holderClientId !== null && this.holderClientId === clientId && this.leaseExpiryTime >= now) {
      this.leaseExpiryTime = now + ttlMillis;
      return true;
    }
    return false;
  }
}

export class FencingTokenValidator {
  private resourceTokens = new Map<string, number>();

  public validateAndWrite(resourceId: string, incomingFencingToken: number, payload: string): boolean {
    const lastToken = this.resourceTokens.get(resourceId);
    if (lastToken === undefined || incomingFencingToken > lastToken) {
      this.resourceTokens.set(resourceId, incomingFencingToken);
      console.log("  [WRITE ACCEPTED] TS Token " + incomingFencingToken + " wrote: " + payload);
      return true;
    }
    console.log("  [WRITE REJECTED] TS Stale Token " + incomingFencingToken + " blocked.");
    return false;
  }
}

export class DeadlockDetector {
  private waitForGraph = new Map<string, Set<string>>();

  public addWaitRelation(clientA: string, clientB: string): void {
    if (!this.waitForGraph.has(clientA)) {
      this.waitForGraph.set(clientA, new Set());
    }
    this.waitForGraph.get(clientA)!.add(clientB);
  }

  public removeWaitRelation(clientA: string, clientB: string): void {
    const relations = this.waitForGraph.get(clientA);
    if (relations) {
      relations.delete(clientB);
      if (relations.size === 0) {
        this.waitForGraph.delete(clientA);
      }
    }
  }

  // A client that obtained its lock is no longer waiting on anyone
  public clearWaits(clientA: string): void {
    this.waitForGraph.delete(clientA);
  }

  public detectDeadlock(): boolean {
    const visited = new Set<string>();
    const stack = new Set<string>();

    for (const node of Array.from(this.waitForGraph.keys())) {
      if (this.hasCycleDFS(node, visited, stack)) {
        return true;
      }
    }
    return false;
  }

  private hasCycleDFS(node: string, visited: Set<string>, stack: Set<string>): boolean {
    if (stack.has(node)) return true;
    if (visited.has(node)) return false;

    visited.add(node);
    stack.add(node);

    const neighbors = this.waitForGraph.get(node);
    if (neighbors) {
      for (const neighbor of Array.from(neighbors)) {
        if (this.hasCycleDFS(neighbor, visited, stack)) {
          return true;
        }
      }
    }

    stack.delete(node);
    return false;
  }
}

export class DistributedLockManager {
  private lockStore = new Map<string, DistributedLock>();
  private deadlockDetector = new DeadlockDetector();

  public acquireLock(lockId: string, clientId: string, ttlMillis: number): number {
    if (!this.lockStore.has(lockId)) {
      this.lockStore.set(lockId, new DistributedLock(lockId));
    }

    const lock = this.lockStore.get(lockId)!;
    const now = Date.now();
    const token = lock.tryAcquire(clientId, ttlMillis, now);

    if (token !== -1) {
      this.deadlockDetector.clearWaits(clientId);
      return token;
    }

    const currentHolder = lock.holderClientId;
    if (currentHolder !== null && currentHolder !== clientId) {
      this.deadlockDetector.addWaitRelation(clientId, currentHolder);
      if (this.deadlockDetector.detectDeadlock()) {
        this.deadlockDetector.removeWaitRelation(clientId, currentHolder);
        throw new Error("Deadlock cycle detected! Locking aborted.");
      }
    }
    return -1;
  }

  public releaseLock(lockId: string, clientId: string): boolean {
    const lock = this.lockStore.get(lockId);
    if (lock) {
      return lock.tryRelease(clientId);
    }
    return false;
  }

  public renewLock(lockId: string, clientId: string, ttlMillis: number): boolean {
    const lock = this.lockStore.get(lockId);
    if (lock) {
      return lock.tryRenew(clientId, ttlMillis, Date.now());
    }
    return false;
  }
}

export function runDemoSimulation(): void {
  console.log("=== RUNNING TS DISTRIBUTED LOCK SIMULATION ===");
  const manager = new DistributedLockManager();
  const validator = new FencingTokenValidator();

  const token = manager.acquireLock("shared-lock", "client-1", 1000);
  console.log("TS client-1 Token: " + token);
  validator.validateAndWrite("res-1", token, "Active Write");

  console.log("=== TS DISTRIBUTED LOCK SIMULATION COMPLETE ===");
}


// Run the demo (directly executable).
runDemoSimulation();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
from typing import Dict, Set, Optional
import threading

class DistributedLock:
    def __init__(self, lock_id: str):
        self.lock_id = lock_id
        self.holder_client_id: Optional[str] = None
        self.lease_expiry_time = 0.0
        self.reentrancy_count = 0
        self._token_counter = 0
        self.active_fencing_token = 0
        self._lock = threading.Lock()

    def try_acquire(self, client_id: str, ttl_ms: float, now: float) -> int:
        with self._lock:
            if self.holder_client_id is None or self.lease_expiry_time < now:
                self.holder_client_id = client_id
                self.lease_expiry_time = now + (ttl_ms / 1000.0)
                self.reentrancy_count = 1
                self._token_counter += 1
                self.active_fencing_token = self._token_counter
                return self.active_fencing_token
            elif self.holder_client_id == client_id:
                self.reentrancy_count += 1
                self.lease_expiry_time = now + (ttl_ms / 1000.0)
                return self.active_fencing_token
            return -1

    def try_release(self, client_id: str) -> bool:
        with self._lock:
            if self.holder_client_id is not None and self.holder_client_id == client_id:
                self.reentrancy_count -= 1
                if self.reentrancy_count == 0:
                    self.holder_client_id = None
                    self.lease_expiry_time = 0.0
                return True
            return False

    def try_renew(self, client_id: str, ttl_ms: float, now: float) -> bool:
        with self._lock:
            if self.holder_client_id is not None and self.holder_client_id == client_id and self.lease_expiry_time >= now:
                self.lease_expiry_time = now + (ttl_ms / 1000.0)
                return True
            return False

class FencingTokenValidator:
    def __init__(self):
        self.resource_tokens: Dict[str, int] = {}
        self._lock = threading.Lock()

    def validate_and_write(self, resource_id: str, incoming_token: int, payload: str) -> bool:
        with self._lock:
            last_token = self.resource_tokens.get(resource_id)
            if last_token is None or incoming_token > last_token:
                self.resource_tokens[resource_id] = incoming_token
                print(f"  [WRITE ACCEPTED] Py Token {incoming_token} wrote: {payload}")
                return True
            print(f"  [WRITE REJECTED] Py Stale Token {incoming_token} blocked.")
            return False

class DeadlockDetector:
    def __init__(self):
        self.wait_for_graph: Dict[str, Set[str]] = {}
        self._lock = threading.Lock()

    def add_wait_relation(self, client_a: str, client_b: str) -> None:
        with self._lock:
            self.wait_for_graph.setdefault(client_a, set()).add(client_b)

    def remove_wait_relation(self, client_a: str, client_b: str) -> None:
        with self._lock:
            relations = self.wait_for_graph.get(client_a)
            if relations:
                relations.discard(client_b)
                if not relations:
                    del self.wait_for_graph[client_a]

    def clear_waits(self, client_a: str) -> None:
        # A client that obtained its lock is no longer waiting on anyone
        with self._lock:
            self.wait_for_graph.pop(client_a, None)

    def detect_deadlock(self) -> bool:
        with self._lock:
            visited: Set[str] = set()
            stack: Set[str] = set()
            for node in list(self.wait_for_graph.keys()):
                if self._has_cycle_dfs(node, visited, stack):
                    return True
            return False

    def _has_cycle_dfs(self, node: str, visited: Set[str], stack: Set[str]) -> bool:
        if node in stack:
            return True
        if node in visited:
            return False

        visited.add(node)
        stack.add(node)

        neighbors = self.wait_for_graph.get(node, set())
        for neighbor in neighbors:
            if self._has_cycle_dfs(neighbor, visited, stack):
                return True

        stack.remove(node)
        return False

class DistributedLockManager:
    def __init__(self):
        self.lock_store: Dict[str, DistributedLock] = {}
        self.deadlock_detector = DeadlockDetector()
        self._lock = threading.Lock()

    def acquire_lock(self, lock_id: str, client_id: str, ttl_ms: float) -> int:
        with self._lock:
            if lock_id not in self.lock_store:
                self.lock_store[lock_id] = DistributedLock(lock_id)
            lock = self.lock_store[lock_id]

        now = time.time()
        token = lock.try_acquire(client_id, ttl_ms, now)
        if token != -1:
            self.deadlock_detector.clear_waits(client_id)
            return token

        current_holder = lock.holder_client_id
        if current_holder is not None and current_holder != client_id:
            self.deadlock_detector.add_wait_relation(client_id, current_holder)
            if self.deadlock_detector.detect_deadlock():
                self.deadlock_detector.remove_wait_relation(client_id, current_holder)
                raise RuntimeError("Deadlock cycle detected! Locking aborted.")
        return -1

    def release_lock(self, lock_id: str, client_id: str) -> bool:
        with self._lock:
            lock = self.lock_store.get(lock_id)
        if lock:
            return lock.try_release(client_id)
        return False

    def renew_lock(self, lock_id: str, client_id: str, ttl_ms: float) -> bool:
        with self._lock:
            lock = self.lock_store.get(lock_id)
        if lock:
            return lock.try_renew(client_id, ttl_ms, time.time())
        return False

if __name__ == "__main__":
    print("=== STARTING PYTHON LOCK SYSTEM SIMULATION ===")
    manager = DistributedLockManager()
    validator = FencingTokenValidator()

    t = manager.acquire_lock("global-lock", "worker-1", 500)
    print(f"Acquired Token: {t}")
    validator.validate_and_write("storage-block", t, "Python Data Write")
    
    print("=== PYTHON LOCK SYSTEM SIMULATION COMPLETE ===")
`;

export const content: ProblemContent = {
  slug: "63-distributed-lock",
  quickCard: {
    kind: "lld",
    entities: [
      "DistributedLockManager",
      "DistributedLock",
      "FencingTokenValidator",
      "DeadlockDetector",
    ],
    patterns: [
      { pattern: "Single Responsibility", where: "`DeadlockDetector` owns cycle search, `FencingTokenValidator` guards the resource, and `DistributedLock` only tracks its holder." },
      { pattern: "Fencing Token", where: "`DistributedLock` issues a rising token on each grant and `FencingTokenValidator` rejects any write that is not higher." },
      { pattern: "Wait-For Graph", where: "`DeadlockDetector` records who waits on whom and rejects an acquire that would close a cycle, using a depth first search." },
    ],
    keyIdea: "A lease frees a crashed holder's lock, but a GC-paused holder can wake up and write late. Each acquire issues a strictly increasing fencing token, and the protected resource rejects any token not higher than the last one it accepted.",
    hazard: "A stale writer whose lease expired after a second client took over. `FencingTokenValidator.validateAndWrite()` updates the highest token in one atomic `compute` and rejects any token not strictly greater.",
    extensions: [
      "Renew leases from a heartbeat thread that calls `renewLock()` well before expiry.",
      "Grant waiting clients in FIFO order by queuing them per lock and handing off on release.",
      "Add a shared read mode with many holders and one exclusive writer.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why not let the client check that its lease is still valid and then write, instead of fencing tokens?",
        answer: "Because the check and the write are two steps and the client can pause between them. Client A sees time left on its lease, hits a long garbage collection pause, and wakes after DistributedLock gave the lock to client B. A's write still goes out. FencingTokenValidator.validateAndWrite fixes this at the resource, since it remembers the highest token and rejects A's older one atomically inside resourceTokens.compute. The cost is that the protected resource must cooperate and store a token per resource id. A lock service alone can never close this gap.",
        level: "senior",
      },
      {
        question: "A client acquires the same lock twice, then its lease expires before anyone else asks. What does a third acquire return?",
        answer: "The first two calls give the same token and reentrancyCount reaches 2. After expiry, tryAcquire sees leaseExpiryTime < now and takes the first branch even for the same client. It resets reentrancyCount to 1 and issues a new token, even though no one else held the lock. That is safe because the older token is now stale at the resource, but the client loses its nesting depth. Its two later releases would then return true for the first and false for the second.",
        level: "senior",
      },
      {
        question: "How do you test lease expiry without the demo's Thread.sleep(200)?",
        answer: "DistributedLock.tryAcquire, tryRenew and tryRelease take the time as an argument, so a test can use a plain long and no clock at all. Acquire as client A at now 0 with ttl 100 and expect token 1. Acquire as client B at now 100 and expect -1, since the lease is only expired when leaseExpiryTime < now. At now 101 B gets token 2, and tryRenew for A at 101 returns false. The only seam to add is a Clock in DistributedLockManager, which still calls System.currentTimeMillis in acquireLock and renewLock.",
        level: "senior",
      },
      {
        question: "Client 3 waits on client 4, then gives up and never retries. What does the wait for graph do next?",
        answer: "The edge from client 3 to client 4 stays. clearWaits runs only after that same client successfully acquires something, and removeWaitRelation runs only on a detected cycle. A later request where client 4 waits on client 3 would then throw a false deadlock error, even though client 3 no longer waits. Also detectDeadlock scans every node in the graph on each failed acquire, not just the new waiter. I would add a timestamp to each edge and expire old ones, and start the search from the new waiter only.",
        level: "senior",
      },
      {
        question: "The same holder does two writes inside one lease with the same token. What does FencingTokenValidator do?",
        answer: "It accepts the first and rejects the second. validateAndWrite accepts only incomingFencingToken > currentToken, and a holder keeps the same token for the whole lease, including reentrant acquires. A holder doing several writes would see its own later writes rejected as stale. To allow that, change the test to accept equal tokens and reject only lower ones. That is safe because each grant has a unique token, so equal means the same holder. The cost is that a retried duplicate write from the same holder also passes, so the resource must be idempotent.",
        level: "staff",
      },
      {
        question: "Fencing counters live inside each DistributedLock. What breaks when the manager restarts or two locks guard one resource?",
        answer: "fencingTokenCounter is an in memory AtomicLong per lock that starts at 0. After a restart the next grant returns token 1, but a resource that already accepted token 57 now rejects the new legitimate holder as stale. Tokens from two different locks are also not comparable, so a resource guarded by both sees an arbitrary order. The fix is a durable counter, written before a token is returned, and one counter per protected resource, not per lock. The cost is a synchronous write on every new grant.",
        level: "staff",
      },
      {
        question: "You must run this lock service on three nodes. What in DistributedLockManager has to change?",
        answer: "lockStore and every DistributedLock are plain memory in one process, and the internalLock only serializes threads in that process. With three nodes, two could grant the same lock. Make one leader the only grantor and replicate each state change by consensus, or move the state to a store with atomic operations such as a Lua script that does the tryAcquire logic and an increment for the token. Leases then rely on one clock, the leader's. The cost is a network hop per call and a pause in grants during leader failover.",
        level: "staff",
      },
      {
        question: "acquireLock returns -1 and the caller must poll. How would you hand the lock to waiters in order?",
        answer: "Today a loser gets -1, records a wait edge, and must retry on its own, so a client that polls often can starve others. Add a FIFO queue of waiting client ids inside DistributedLock. tryRelease would pop the head and call the grant path for it, and the lease would start only when that client claims it. The wait for graph still works because the queue gives the same holder edges. The cost is more state to expire, since a waiter that vanished would otherwise block everyone behind it, so each queue entry also needs a timeout.",
        level: "senior",
      },
    ],
  },
  title: "Distributed Lock Manager",
  order: 63,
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
              <li><strong>Monotonic Fencing Tokens Engine</strong>: Generates incrementing numeric keys per lease to block outdated client calls on resources.</li>
              <li><strong>Lease-Based Auto-Expiration</strong>: Releases locks automatically on expiration to prevent system lockouts if a client crashes.</li>
              <li><strong>Compare-And-Swap (CAS) Mechanics</strong>: Performs atomic in-memory lock changes securely to prevent collision risks.</li>
              <li><strong>Deadlock Wait-For Dependency Graph</strong>: Constructs client lock dependencies and analyzes loops to abort cyclic blocks immediately.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Network Packet Transport Sockets</strong>: Ignores physical RPC protocol formats, REST endpoints, and UDP packets.</li>
              <li><strong>Continuous Hard Disk Logging</strong>: Skips file sync write barriers and sequential WAL records.</li>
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
          <p>The manager owns a store of locks and a deadlock detector. Each lock tracks its holder, lease expiry, reentrancy, and a monotonic fencing token. The fencing validator lives at the protected resource and rejects any write carrying a token older than the last one it accepted. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Distributed Lock Manager  ·  UML Class Diagram
================================================================================================================

  ┌────────────────────────────────────────────────────────────┐
  │                   DistributedLockManager                   │
  ├────────────────────────────────────────────────────────────┤
  │ - lockStore: Map<String, DistributedLock>                  │
  │ - deadlockDetector: DeadlockDetector                       │
  ├────────────────────────────────────────────────────────────┤
  │ + acquireLock(id, client, ttl)  «AHA lease + cycle guard»  │
  │ + releaseLock(..)  + renewLock(..)                         │
  └──────────────────┬─────────────────────────────────────────┘
                     │
                     ┼──────────────────────────────────────────────┐
                     │ manages                                      │ guards blocking
                     ▼                                              ▼
  ┌────────────────────────────────────┐      ┌───────────────────────────────────────────┐      ┌───────────────────────────────────────────────────────────┐
  │          DistributedLock           │      │             DeadlockDetector              │      │                       «at resource»                       │
  ├────────────────────────────────────┤      ├───────────────────────────────────────────┤      │                   FencingTokenValidator                   │
  │ - lockId, holderClientId: String   │      │ - waitForGraph: Map<String, Set<String>>  │      ├───────────────────────────────────────────────────────────┤
  │ - leaseExpiryTime: long            │      ├───────────────────────────────────────────┤      │ - resourceTokens: Map<String, Long>                       │
  │ - reentrancyCount: int             │      │ + detectDeadlock()  «DFS cycle»           │      ├───────────────────────────────────────────────────────────┤
  │ - fencingTokenCounter: AtomicLong  │      └───────────────────────────────────────────┘      │ + validateAndWrite(res, token, data)  «AHA reject stale»  │
  │ - activeFencingToken: long         │                                                         └───────────────────────────────────────────────────────────┘
  ├────────────────────────────────────┤
  │ + tryAcquire(client, ttl, now)     │
  │ + tryRenew(..)  + tryRelease(..)   │
  └────────────────────────────────────┘

  Lock ── issues ──▶ monotonic fencing token  ──▶  FencingTokenValidator accepts only strictly-higher tokens

  AHA: a LEASE (TTL) frees a crashed holder's lock automatically. But a GC-paused holder may wake and write
  with a STALE token -> the resource remembers the highest token seen and REJECTS older ones (Kleppmann fencing).
  Before a client blocks on a held lock, the wait-for edge is added and a DFS cycle check ABORTS deadlocks.

  Legend:   ──▶ manages/issues    DFS detects wait-for cycles    «at resource» fencing guard
`} />
          <ul>
            <li><strong>DistributedLock</strong>: Maintains the holder, lease timestamp, reentrancy count, and the monotonic fencing token issued on acquire.</li>
            <li><strong>FencingTokenValidator</strong>: Guards the real resource by remembering the highest token it has written.</li>
            <li><strong>DeadlockDetector</strong>: Holds a wait-for graph and runs cycle detection before a client is allowed to block.</li>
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
            <li><strong>Single Responsibility Principle (SRP)</strong>: <code>DeadlockDetector</code> owns the wait-for graph and cycle search, <code>FencingTokenValidator</code> owns the per-resource token check, and <code>DistributedLock</code> only tracks its holder, lease and token.</li>
            <li><strong>Fencing Token and Wait-For Graph</strong>: These are the two distributed systems techniques the design is built on. The lease length is just a <code>ttlMillis</code> argument, so there are no lease strategy classes and no interfaces, and the manager exposes its three operations directly.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Leases, Fencing Tokens & Wait-For Cycle Detection",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A distributed lock must stay correct even when the client holding it freezes, crashes, or wakes up confused. Three mechanisms make that possible: leases for liveness, fencing tokens for safety, and a wait-for graph for deadlock.</p>
          <h3>Leases Bound The Damage Of A Crash</h3>
          <p>A lock is granted for a bounded time to live rather than forever. If the holder crashes or hangs, the lease simply expires and the lock becomes acquirable again, so one dead client cannot freeze the whole system. A healthy holder keeps its grip by renewing before expiry. The cost of this liveness is a new safety problem, which fencing tokens solve.</p>
          <h3>Fencing Tokens Defeat The Stale Writer</h3>
          <p>This is the classic Kleppmann scenario. A client acquires the lock, pauses for a long garbage-collection stall past its lease, and a second client legitimately takes over. When the first client wakes it still believes it holds the lock and tries to write. The aha moment is that every acquisition hands out a strictly increasing token, and the protected resource remembers the highest token it has accepted. The stale writer carries an older token, so its write is rejected on arrival. Correctness no longer depends on the lock being perfect, only on the resource checking a monotonic number.</p>
          <h3>Breaking Cycles Before They Block</h3>
          <p>When a client must wait for a lock held by another, the manager records the edge in a wait-for graph and runs a depth-first cycle search before actually blocking. If adding the edge would close a cycle, the request is aborted instead of deadlocking. Detecting at the moment of the wait means the system never enters an unrecoverable state rather than trying to escape one later.</p>
          <ol>
            <li>Grant the lock with a bounded lease and a strictly increasing token.</li>
            <li>Renew before expiry, otherwise the lease frees the lock.</li>
            <li>Reject any resource write whose token is below the last accepted one.</li>
            <li>Before blocking on a held lock, add the wait edge and abort on a cycle.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Lock Operations & Fencing Validation</h3>
          <ol>
            <li><strong>Lease-Based Acquisition</strong>:
              <ol type="a">
                <li>Acquire the target lock record and check holder status.</li>
                <li>If the lock is free or expired, assign client ID, generate next fencing token, and calculate lease time limit.</li>
                <li>If the lock is held by another client, record that this client is waiting on the holder in the cycle detector, then assert cycle safety before blocking.</li>
              </ol>
            </li>
            <li><strong>Downstream Resource Protection</strong>:
              <ol type="a">
                <li>Receive incoming payload and fencing token from the client.</li>
                <li>Compare incoming token with the last accepted write token.</li>
                <li>If the incoming token is larger, update the last-accepted token and complete the write. Otherwise, block the stale write.</li>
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
            Enforcing thread-safe lease renewals and preventing stale client resource overwrites:
          </p>
          <ul>
            <li><strong>Atomic Monotonic Counters</strong>: Implements thread-safe increments for fencing tokens to prevent duplication issues under load.</li>
            <li><strong>Fine-Grained Reentrant Locks</strong>: Protects lock changes via fine-grained synchronization to avoid thundering herd contention.</li>
            <li><strong>Wait-For Graph Detection</strong>: <code>DeadlockDetector</code> keeps a wait-for graph, the general technique described in <Link prefetch={false} href="/machine-coding/design-patterns/deadlockavoidance" className="content-internal-link">Deadlock Prevention and Lock Ordering</Link>. After a failed acquire the manager adds the edge from the waiting client to the holder and runs a depth first search, and it removes the edge and throws if a cycle appears. A client that finally obtains its lock drops all of its wait edges through <code>clearWaits</code>, so a finished wait cannot cause a false deadlock later. A client that gives up and never retries leaves its edge behind until it next acquires something, and a production version would expire such edges on a timeout. Leases give a second way out, because an expired holder can simply be replaced.</li>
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
          <p>Production reference implementations demonstrating fencing validation, CAS acquisitions, and cycle-based deadlock prevention in Java, TypeScript, and Python.</p>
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
          <p>A lock manager is a concurrency-primitive problem, so it connects to other coordination and graph-cycle designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> shares time-windowed, token-based gating of access.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/51-package-manager" className="content-internal-link">Package Manager</Link> shares depth-first cycle detection over a dependency graph.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/47-workflow-engine" className="content-internal-link">Workflow Engine</Link> shares coordinating concurrent tasks with ordering guarantees.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates locking, fencing, and deadlock detection.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/deadlockavoidance" className="content-internal-link">Deadlock Prevention and Lock Ordering</Link> explains the wait-for graph that <code>DeadlockDetector</code> keeps.</li>
          </ul>
        </div>
      ),
    },
  ],
};
