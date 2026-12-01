import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "User Presence System";
export const summary = "Design a user presence system tracking online/away/offline status via heartbeats, broadcasting status changes to relevant subscribers, and handling network partitions gracefully.";
export const category = "Messaging";
export const difficulty = 3;
export const keyFocus = "Heartbeat, Map State";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

enum PresenceStatus {
    ONLINE, AWAY, OFFLINE
}

class UserPresence {
    private final String userId;
    private volatile PresenceStatus status;
    private volatile long lastHeartbeatMs;
    private final Set<String> activeDevices;

    public UserPresence(String userId, PresenceStatus status, long nowMs) {
        this.userId = userId;
        this.status = status;
        this.lastHeartbeatMs = nowMs;
        this.activeDevices = ConcurrentHashMap.newKeySet();
    }

    public String getUserId() { return userId; }
    public PresenceStatus getStatus() { return status; }
    public void setStatus(PresenceStatus status) { this.status = status; }
    public long getLastHeartbeatMs() { return lastHeartbeatMs; }
    public void updateHeartbeat(long nowMs) { this.lastHeartbeatMs = nowMs; }
    public Set<String> getActiveDevices() { return activeDevices; }
}

class PresenceSystem {
    private final ConcurrentHashMap<String, UserPresence> presenceStore = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Set<String>> subscriberMap = new ConcurrentHashMap<>(); // targetUserId -> Set of SubscriberUserIds
    private final ConcurrentLinkedQueue<String> broadcastLog = new ConcurrentLinkedQueue<>();
    private final ScheduledExecutorService sweeperExecutor = Executors.newSingleThreadScheduledExecutor(runnable -> {
        Thread thread = new Thread(runnable, "PresenceSweeper");
        thread.setDaemon(true);
        return thread;
    });

    private final long awayThresholdMs = 500;   // 500ms for demo responsiveness
    private final long offlineThresholdMs = 1500; // 1.5s for demo responsiveness

    public PresenceSystem() {
        // Start background status sweeper job every 100 milliseconds
        sweeperExecutor.scheduleAtFixedRate(this::sweepPresenceStates, 100, 100, TimeUnit.MILLISECONDS);
    }

    // Heartbeat Receiver endpoint
    public void receiveHeartbeat(String userId, String deviceId) {
        long now = System.currentTimeMillis();
        UserPresence presence = presenceStore.computeIfAbsent(userId, id -> new UserPresence(id, PresenceStatus.ONLINE, now));
        
        presence.updateHeartbeat(now);
        presence.getActiveDevices().add(deviceId);

        PresenceStatus oldStatus = presence.getStatus();
        if (oldStatus != PresenceStatus.ONLINE) {
            presence.setStatus(PresenceStatus.ONLINE);
            triggerBroadcast(userId, PresenceStatus.ONLINE);
        }
    }

    // Status change subscription manager
    public void subscribe(String subscriberId, String targetUserId) {
        subscriberMap.computeIfAbsent(targetUserId, k -> ConcurrentHashMap.newKeySet()).add(subscriberId);
    }

    public void unsubscribe(String subscriberId, String targetUserId) {
        Set<String> subs = subscriberMap.get(targetUserId);
        if (subs != null) {
            subs.remove(subscriberId);
        }
    }

    public UserPresence getPresence(String userId) {
        return presenceStore.get(userId);
    }

    public List<String> getRecentBroadcasts() {
        return new ArrayList<>(broadcastLog);
    }

    // Background job to infer AWAY/OFFLINE states
    private void sweepPresenceStates() {
        long now = System.currentTimeMillis();
        presenceStore.forEach((userId, presence) -> {
            long idleTime = now - presence.getLastHeartbeatMs();
            PresenceStatus oldStatus = presence.getStatus();
            PresenceStatus newStatus = oldStatus;

            if (idleTime > offlineThresholdMs) {
                newStatus = PresenceStatus.OFFLINE;
                presence.getActiveDevices().clear();
            } else if (idleTime > awayThresholdMs) {
                newStatus = PresenceStatus.AWAY;
            }

            if (newStatus != oldStatus) {
                presence.setStatus(newStatus);
                triggerBroadcast(userId, newStatus);
            }
        });
    }

    private void triggerBroadcast(String userId, PresenceStatus status) {
        Set<String> subscribers = subscriberMap.get(userId);
        if (subscribers == null || subscribers.isEmpty()) return;

        // Async fan-out simulator
        for (String subId : subscribers) {
            String logEntry = "BROADCAST [" + subId + "] -> User: " + userId + " changed to: " + status;
            broadcastLog.offer(logEntry);
            System.out.println(logEntry);
        }
    }

    public void shutdown() {
        sweeperExecutor.shutdown();
    }
}

public class Main {
    public static void main(String[] args) throws Exception {
        System.out.println("=== JAVA USER PRESENCE SYSTEM DEMO ===");
        PresenceSystem system = new PresenceSystem();

        // Alice subscribes to Bob's presence
        system.subscribe("Alice", "Bob");
        // Charlie subscribes to Bob's presence
        system.subscribe("Charlie", "Bob");

        // Bob logs in from mobile device
        System.out.println("Bob sends heartbeat from Mobile...");
        system.receiveHeartbeat("Bob", "MobileDevice");

        UserPresence bobsPresence = system.getPresence("Bob");
        System.out.println("Bob current status: " + bobsPresence.getStatus());
        System.out.println("Bob active devices: " + bobsPresence.getActiveDevices());

        // Wait 800ms without heartbeats to transition Bob to AWAY
        System.out.println("Waiting 800ms for AWAY transition...");
        Thread.sleep(800);
        System.out.println("Bob current status: " + bobsPresence.getStatus());

        // Bob sends a heartbeat from Desktop
        System.out.println("Bob sends heartbeat from Desktop...");
        system.receiveHeartbeat("Bob", "DesktopDevice");
        System.out.println("Bob current status: " + bobsPresence.getStatus() + ", active devices: " + bobsPresence.getActiveDevices());

        // Wait 2000ms to transition Bob to OFFLINE
        System.out.println("Waiting 2000ms for OFFLINE transition...");
        Thread.sleep(2000);
        System.out.println("Bob current status: " + bobsPresence.getStatus() + ", active devices: " + bobsPresence.getActiveDevices());

        system.shutdown();
        System.out.println("=== END OF JAVA DEMO ===");
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum PresenceStatus {
  ONLINE = "ONLINE",
  AWAY = "AWAY",
  OFFLINE = "OFFLINE"
}

export class UserPresence {
  public userId: string;
  public status: PresenceStatus;
  public lastHeartbeatMs: number;
  public activeDevices = new Set<string>();

  constructor(userId: string, status: PresenceStatus, nowMs: number) {
    this.userId = userId;
    this.status = status;
    this.lastHeartbeatMs = nowMs;
  }
}

export class PresenceSystem {
  private presenceStore = new Map<string, UserPresence>();
  private subscriberMap = new Map<string, Set<string>>(); // targetUserId -> subscribers
  private broadcastLog: string[] = [];
  private sweeperInterval: any;

  private readonly awayThresholdMs = 500;   // 500ms for demo
  private readonly offlineThresholdMs = 1500; // 1.5s for demo

  constructor() {
    this.sweeperInterval = setInterval(() => this.sweepPresenceStates(), 100);
  }

  public receiveHeartbeat(userId: string, deviceId: string): void {
    const now = Date.now();
    let presence = this.presenceStore.get(userId);

    if (!presence) {
      presence = new UserPresence(userId, PresenceStatus.ONLINE, now);
      this.presenceStore.set(userId, presence);
    }

    presence.lastHeartbeatMs = now;
    presence.activeDevices.add(deviceId);

    const oldStatus = presence.status;
    if (oldStatus !== PresenceStatus.ONLINE) {
      presence.status = PresenceStatus.ONLINE;
      this.triggerBroadcast(userId, PresenceStatus.ONLINE);
    }
  }

  public subscribe(subscriberId: string, targetUserId: string): void {
    if (!this.subscriberMap.has(targetUserId)) {
      this.subscriberMap.set(targetUserId, new Set());
    }
    this.subscriberMap.get(targetUserId)!.add(subscriberId);
  }

  public unsubscribe(subscriberId: string, targetUserId: string): void {
    this.subscriberMap.get(targetUserId)?.delete(subscriberId);
  }

  public getPresence(userId: string): UserPresence | null {
    return this.presenceStore.get(userId) || null;
  }

  public getBroadcasts(): string[] {
    return [...this.broadcastLog];
  }

  public sweepPresenceStates(): void {
    const now = Date.now();
    for (const [userId, presence] of this.presenceStore.entries()) {
      const idleTime = now - presence.lastHeartbeatMs;
      const oldStatus = presence.status;
      let newStatus = oldStatus;

      if (idleTime > this.offlineThresholdMs) {
        newStatus = PresenceStatus.OFFLINE;
        presence.activeDevices.clear();
      } else if (idleTime > this.awayThresholdMs) {
        newStatus = PresenceStatus.AWAY;
      }

      if (newStatus !== oldStatus) {
        presence.status = newStatus;
        this.triggerBroadcast(userId, newStatus);
      }
    }
  }

  private triggerBroadcast(userId: string, status: PresenceStatus): void {
    const subscribers = this.subscriberMap.get(userId);
    if (!subscribers || subscribers.size === 0) return;

    for (const subId of subscribers) {
      const log = "BROADCAST [" + subId + "] -> User: " + userId + " changed to: " + status;
      this.broadcastLog.push(log);
      console.log(log);
    }
  }

  public shutdown(): void {
    if (this.sweeperInterval) {
      clearInterval(this.sweeperInterval);
    }
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS USER PRESENCE SYSTEM DEMO ===");
  const system = new PresenceSystem();

  system.subscribe("Alice", "Bob");
  system.subscribe("Charlie", "Bob");

  console.log("Bob sends heartbeat from WebApp...");
  system.receiveHeartbeat("Bob", "WebApp");

  const bobPresence = system.getPresence("Bob");
  console.log(\`Bob initial status: \${bobPresence?.status}\`);

  console.log("Waiting 800ms for AWAY transition...");
  await new Promise(resolve => setTimeout(resolve, 800));
  console.log(\`Bob status after 800ms: \${bobPresence?.status}\`);

  console.log("Bob sends heartbeat from MobileApp...");
  system.receiveHeartbeat("Bob", "MobileApp");
  console.log(\`Bob status: \${bobPresence?.status}, active devices: \${Array.from(bobPresence?.activeDevices || [])}\`);

  console.log("Waiting 2000ms for OFFLINE transition...");
  await new Promise(resolve => setTimeout(resolve, 2000));
  console.log(\`Bob status after 2s: \${bobPresence?.status}, active devices: \${Array.from(bobPresence?.activeDevices || [])}\`);

  system.shutdown();
  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import threading
from enum import Enum
from typing import Dict, List, Set, Optional

class PresenceStatus(Enum):
    ONLINE = "ONLINE"
    AWAY = "AWAY"
    OFFLINE = "OFFLINE"

class UserPresence:
    def __init__(self, user_id: str, status: PresenceStatus, now_ms: int):
        self.user_id = user_id
        self.status = status
        self.last_heartbeat_ms = now_ms
        self.active_devices: Set[str] = set()
        self.lock = threading.Lock()

class PresenceSystem:
    def __init__(self):
        self.presence_store: Dict[str, UserPresence] = {}
        self.subscriber_map: Dict[str, Set[str]] = {} # target_user_id -> subscribers
        self.broadcast_log: List[str] = []
        self.away_threshold_ms = 500    # 500ms
        self.offline_threshold_ms = 1500 # 1.5s
        self.is_running = True
        self.lock = threading.RLock()
        
        # Start a sweeper thread
        self.sweeper_thread = threading.Thread(target=self._sweeper_loop, daemon=True)
        self.sweeper_thread.start()

    def receive_heartbeat(self, user_id: str, device_id: str) -> None:
        now = int(time.time() * 1000)
        with self.lock:
            presence = self.presence_store.get(user_id)
            if not presence:
                presence = UserPresence(user_id, PresenceStatus.ONLINE, now)
                self.presence_store[user_id] = presence

        with presence.lock:
            presence.last_heartbeat_ms = now
            presence.active_devices.add(device_id)
            old_status = presence.status
            
            if old_status != PresenceStatus.ONLINE:
                presence.status = PresenceStatus.ONLINE
                self._trigger_broadcast(user_id, PresenceStatus.ONLINE)

    def subscribe(self, subscriber_id: str, target_user_id: str) -> None:
        with self.lock:
            if target_user_id not in self.subscriber_map:
                self.subscriber_map[target_user_id] = set()
            self.subscriber_map[target_user_id].add(subscriber_id)

    def unsubscribe(self, subscriber_id: str, target_user_id: str) -> None:
        with self.lock:
            if target_user_id in self.subscriber_map:
                self.subscriber_map[target_user_id].discard(subscriber_id)

    def get_presence(self, user_id: str) -> Optional[UserPresence]:
        with self.lock:
            return self.presence_store.get(user_id)

    def get_broadcasts(self) -> List[str]:
        with self.lock:
            return list(self.broadcast_log)

    def _sweeper_loop(self) -> None:
        while self.is_running:
            time.sleep(0.1)
            self.sweep_presence_states()

    def sweep_presence_states(self) -> None:
        now = int(time.time() * 1000)
        with self.lock:
            items = list(self.presence_store.items())
            
        for user_id, presence in items:
            with presence.lock:
                idle_time = now - presence.last_heartbeat_ms
                old_status = presence.status
                new_status = old_status

                if idle_time > self.offline_threshold_ms:
                    new_status = PresenceStatus.OFFLINE
                    presence.active_devices.clear()
                elif idle_time > self.away_threshold_ms:
                    new_status = PresenceStatus.AWAY

                if new_status != old_status:
                    presence.status = new_status
                    self._trigger_broadcast(user_id, new_status)

    def _trigger_broadcast(self, user_id: str, status: PresenceStatus) -> None:
        with self.lock:
            subscribers = self.subscriber_map.get(user_id, set())
            # For logging safety, copy the subscribers
            subs_copy = list(subscribers)
        
        for sub_id in subs_copy:
            log_msg = "BROADCAST [" + sub_id + "] -> User: " + user_id + " changed to: " + status.value
            with self.lock:
                self.broadcast_log.append(log_msg)
            print(log_msg)

    def shutdown(self) -> None:
        self.is_running = False

# ─── PYTHON RUNNER / TEST DRIVER ──────────────────────────────────────────────
if __name__ == '__main__':
    print("=== PYTHON USER PRESENCE SYSTEM DEMO ===")
    system = PresenceSystem()

    system.subscribe("Alice", "Bob")
    system.subscribe("Charlie", "Bob")

    print("Bob sends heartbeat from WebApp...")
    system.receive_heartbeat("Bob", "WebApp")

    bob_presence = system.get_presence("Bob")
    print(f"Bob current status: {bob_presence.status.value}")

    print("Waiting 800ms for AWAY transition...")
    time.sleep(0.8)
    print(f"Bob current status after 800ms: {bob_presence.status.value}")

    print("Bob sends heartbeat from MobileApp...")
    system.receive_heartbeat("Bob", "MobileApp")
    print(f"Bob current status: {bob_presence.status.value}, devices: {bob_presence.active_devices}")

    print("Waiting 2000ms for OFFLINE transition...")
    time.sleep(2.0)
    print(f"Bob current status after 2s: {bob_presence.status.value}, devices: {bob_presence.active_devices}")

    system.shutdown()
    print("=== END OF PYTHON DEMO ===")
`;

export const content: ProblemContent = {
  slug: "69-user-presence",
  quickCard: {
    kind: "lld",
    entities: [
      "PresenceSystem",
      "UserPresence",
      "PresenceStatus",
    ],
    patterns: [
      { pattern: "Observer", where: "`subscriberMap` maps a watched user to the subscribers who receive each status change." },
      { pattern: "State", where: "`PresenceStatus` models `ONLINE`, `AWAY` and `OFFLINE`, with idle-time thresholds driving the transitions." },
    ],
    keyIdea: "Presence is inferred from silence, not announced. The sweeper maps the gap since `lastHeartbeatMs` onto `ONLINE`, `AWAY` (over 500ms) or `OFFLINE` (over 1.5s), so a crashed client is handled like a graceful one.",
    hazard: "A broadcast flood from a frequent sweeper. It compares the computed status to the stored one and fans out only on a change. `status` and `lastHeartbeatMs` are `volatile`, and any live device heartbeat restores `ONLINE`.",
    extensions: [
      "Carry per-device presence in the payload, not just the merged status.",
      "Replace the per-user scan with a min-heap of next deadlines so each sweep is not O(users).",
      "Move `presenceStore` to Redis keys with TTLs so several nodes share one view.",
    ],
  },
  title: "User Presence System",
  order: 69,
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
              <li><strong>Dynamic Heartbeat Reception</strong>: Tracks continuous heartbeat signals per user across multiple device channels.</li>
              <li><strong>State Sweeping Eviction Engines</strong>: Periodically infers <code>AWAY</code> (500ms idle) and <code>OFFLINE</code> (1.5s idle) states.</li>
              <li><strong>Stateless Subscription Routing</strong>: Handles pub-sub user registries to dispatch real-time status transitions.</li>
              <li><strong>State Change Broadcast filtering</strong>: Filters out redundant notifications, ensuring broadcasts only occur on real status changes.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Physical Websocket Layer Buffers</strong>: Mocks socket handshakes, networking frames, and raw TCP load balancers.</li>
              <li><strong>Geo-distributed Redis Syncing</strong>: Evaluates in-memory data structures rather than implementing dynamic multi-cluster Redis replication.</li>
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
          <p>The system keeps a presence record per user, a subscriber map for fan-out, and a sweeper that infers idle states from heartbeat timestamps. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
User Presence System  ·  UML Class Diagram
================================================================================================================

           ┌────────────────────────────────────────────────┐
           │                 PresenceSystem                 │
           ├────────────────────────────────────────────────┤
           │ - presenceStore: Map<String, UserPresence>     │
           │ - subscriberMap: Map<String, Set<String>>      │
           │ - broadcastLog: ConcurrentLinkedQueue<String>  │
           │ - sweeperExecutor: ScheduledExecutorService    │
           │ - awayThresholdMs, offlineThresholdMs: long    │
           ├────────────────────────────────────────────────┤
           │ + receiveHeartbeat(userId, deviceId)           │
           │ + subscribe(subId, targetId)                   │
           │ - sweepPresenceStates()  «AHA idle -> status»  │
           │ - triggerBroadcast(...)  «AHA edge-triggered»  │
           └────────────────────────┬───────────────────────┘
                                    │
                  ┌─────────────────┴─────────────────┐
                  │ tracks per user                   │ status enum
                  ▼                                   ▼
  ┌───────────────────────────────┐          ┌────────────────┐
  │         UserPresence          │          │     «enum»     │
  ├───────────────────────────────┤          │ PresenceStatus │
  │ - userId: String              │          ├────────────────┤
  │ - status: PresenceStatus      │          │ ONLINE, AWAY   │
  │ - lastHeartbeatMs: long       │          │ OFFLINE        │
  │ - activeDevices: Set<String>  │          └────────────────┘
  └───────────────────────────────┘

  subscriberMap: targetUserId ──▶ Set<subscriberId>  (fan-out on change)   ·   UserPresence ── holds PresenceStatus

  AHA: status is INFERRED from silence: now - lastHeartbeat maps to ONLINE / AWAY / OFFLINE, so a crashed client
  is handled like a graceful one. The sweeper is EDGE-TRIGGERED: it broadcasts only when status actually changes,
  keeping notifications proportional to transitions. Any live device keeps the user ONLINE (multi-device reconcile).

  Legend:   ──▶ association    «enum» presence states    sweeper infers state from heartbeat gap
`} />
          <ul>
            <li><strong>UserPresence</strong>: Holds the current status, the last heartbeat timestamp, and the set of active devices.</li>
            <li><strong>Subscriber map</strong>: Maps a watched user to the subscribers who receive their status changes.</li>
            <li><strong>Sweeper</strong>: Compares idle time against thresholds to downgrade status and fan out a broadcast only on change.</li>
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
            <li><strong>Observer Pattern</strong>: Establishes decoupled subject-observer relations between tracked users and active chat subscribers.</li>
            <li><strong>State Pattern</strong>: Represents user connectivity states using structured ONLINE, AWAY, and OFFLINE transition rules.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: Decouples heartbeat receivers, subscription managers, and background sweep loops.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Heartbeat Timeouts & Edge-Triggered Broadcasts",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Presence is a timeout problem dressed as a state machine. The design turns a stream of heartbeats into three stable states while avoiding a flood of redundant notifications.</p>
          <h3>Inferring Status From Idle Time</h3>
          <p>No client ever says it went away; it simply stops sending heartbeats. The system infers status from the gap between now and the last heartbeat. A short gap means online, a medium gap means away, and a long gap means offline. The aha moment is that absence of signal, not an explicit message, is the trigger, so a crashed or disconnected client is handled the same as a graceful one.</p>
          <h3>Edge-Triggered, Not Level-Triggered</h3>
          <p>A sweeper runs frequently and recomputes each user's status, but it broadcasts only when the status actually changes. This edge-triggered approach means a user who stays away for minutes generates one notification, not one per sweep. Comparing the new status against the old before fanning out is what keeps the broadcast volume proportional to real transitions rather than to the sweep frequency.</p>
          <h3>Multi-Device Reconciliation</h3>
          <p>A user may be online on a phone and a laptop at once. The record keeps a set of active devices, and any heartbeat refreshes the user to online. Only when all devices fall silent past the offline threshold is the device set cleared and the user marked offline, so closing one tab does not knock someone offline.</p>
          <ol>
            <li>Stamp the last heartbeat time on every incoming signal.</li>
            <li>Let the sweeper map idle duration onto online, away, or offline.</li>
            <li>Broadcast only when the computed status differs from the stored one.</li>
            <li>Treat the user as online while any device is still beating.</li>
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
          <h3>State Transitions & Fan-out Broadcasting</h3>
          <ol>
            <li><strong>Heartbeat Registration & Status Upgrade</strong>:
              <ol type="a">
                <li>Receive device heartbeat containing user identifiers.</li>
                <li>Fetch or create user presence details. Add active device nodes.</li>
                <li>Record system timestamp. If status was <code>AWAY</code> or <code>OFFLINE</code>, update to <code>ONLINE</code> and trigger broadcasts to subscribers.</li>
              </ol>
            </li>
            <li><strong>Periodic Presence Sweep</strong>:
              <ol type="a">
                <li>Run background thread sweeps at regular intervals.</li>
                <li>For each user, evaluate time elapsed since the last heartbeat.</li>
                <li>If the idle duration exceeds 500ms, transition status to <code>AWAY</code>. If it exceeds 1.5s, transition to <code>OFFLINE</code>.</li>
                <li>On status change, clear device lists and broadcast the new status.</li>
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
            Securing presence tables during rapid, concurrent status broadcasts:
          </p>
          <ul>
            <li><strong>Volatile Timeline Tracking</strong>: Heartbeat timestamps use memory barriers to ensure background sweeps see immediate state updates.</li>
            <li><strong>Thread-Safe Subscriber Registries</strong>: Concurrent mappings prevent subscriber collection corruption during updates.</li>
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
          <p>Production reference implementations demonstrating heartbeat processing, idle sweeps, subscription structures, and async broadcasting in Java, TypeScript, and Python.</p>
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
          <p>User presence is a heartbeat-driven state machine with fan-out, so it connects to other real-time and pub-sub designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/68-ephemeral-stories" className="content-internal-link">Ephemeral Stories</Link> shares background sweeps over time-bounded state.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/70-follower-system" className="content-internal-link">Follower System</Link> supplies the subscriber graph for fan-out.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> shares time-window bookkeeping under concurrency.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> fans status changes out to subscribers.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/state" className="content-internal-link">State</Link> models online, away, and offline transitions.</li>
          </ul>
        </div>
      ),
    },
  ],
};
