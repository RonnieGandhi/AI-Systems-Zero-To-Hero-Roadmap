import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Real-time Dashboard";
export const summary = "Design a real-time metrics dashboard that streams live data to browser clients over WebSocket, materializes frequently-queried aggregates, and handles connection lifecycle.";
export const category = "DevOps";
export const difficulty = 3;
export const keyFocus = "WebSocket Push, Materialized View";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

class MetricValue {
    private final String metricName;
    private final double value;
    private final long timestampMs;

    public MetricValue(String metricName, double value, long timestampMs) {
        this.metricName = metricName;
        this.value = value;
        this.timestampMs = timestampMs;
    }

    public String getMetricName() { return metricName; }
    public double getValue() { return value; }
    public long getTimestampMs() { return timestampMs; }
}

interface ClientConnection {
    void sendUpdate(MetricValue val);
}

class MockClientConnection implements ClientConnection {
    private final String clientId;

    public MockClientConnection(String clientId) {
        this.clientId = clientId;
    }

    @Override
    public void sendUpdate(MetricValue val) {
        System.out.println("PUSH -> Client: " + clientId + " | Metric: " + val.getMetricName() + " = " + val.getValue());
    }
}

class DashboardSession {
    private final String sessionId;
    private final ClientConnection connection;
    private final Set<String> subscribedMetrics = ConcurrentHashMap.newKeySet();
    private final ConcurrentHashMap<String, Long> lastPushTimeMap = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, MetricValue> pendingUpdates = new ConcurrentHashMap<>();

    public DashboardSession(String sessionId, ClientConnection connection) {
        this.sessionId = sessionId;
        this.connection = connection;
    }

    public String getSessionId() { return sessionId; }
    public ClientConnection getConnection() { return connection; }
    public Set<String> getSubscribedMetrics() { return subscribedMetrics; }
    public ConcurrentHashMap<String, Long> getLastPushTimeMap() { return lastPushTimeMap; }
    public ConcurrentHashMap<String, MetricValue> getPendingUpdates() { return pendingUpdates; }

    public void subscribe(String metricName) {
        subscribedMetrics.add(metricName);
    }

    public void unsubscribe(String metricName) {
        subscribedMetrics.remove(metricName);
        lastPushTimeMap.remove(metricName);
        pendingUpdates.remove(metricName);
    }
}

class MaterializedViewCache {
    private final ConcurrentHashMap<String, MetricValue> cache = new ConcurrentHashMap<>();

    public void update(String metricName, double value) {
        cache.put(metricName, new MetricValue(metricName, value, System.currentTimeMillis()));
    }

    public MetricValue get(String metricName) {
        return cache.get(metricName);
    }
}

class RealtimeDashboardService {
    private final ConcurrentHashMap<String, DashboardSession> activeSessions = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Set<DashboardSession>> metricSubscriptions = new ConcurrentHashMap<>();
    private final MaterializedViewCache viewCache = new MaterializedViewCache();
    private final ScheduledExecutorService scheduler = Executors.newSingleThreadScheduledExecutor();
    private final long throttleIntervalMs;

    public RealtimeDashboardService(long throttleIntervalMs) {
        this.throttleIntervalMs = throttleIntervalMs;
        this.scheduler.scheduleAtFixedRate(this::flushThrottledUpdates, 100, 100, TimeUnit.MILLISECONDS);
    }

    public void registerSession(DashboardSession session) {
        activeSessions.put(session.getSessionId(), session);
        System.out.println("Session connected: " + session.getSessionId());
    }

    public void disconnectSession(String sessionId) {
        DashboardSession session = activeSessions.remove(sessionId);
        if (session != null) {
            for (String metric : session.getSubscribedMetrics()) {
                Set<DashboardSession> subs = metricSubscriptions.get(metric);
                if (subs != null) {
                    subs.remove(session);
                }
            }
            System.out.println("Session disconnected: " + sessionId);
        }
    }

    public void subscribeClient(String sessionId, String metricName) {
        DashboardSession session = activeSessions.get(sessionId);
        if (session == null) return;

        session.subscribe(metricName);
        metricSubscriptions.computeIfAbsent(metricName, k -> ConcurrentHashMap.newKeySet()).add(session);

        MetricValue cachedVal = viewCache.get(metricName);
        if (cachedVal != null) {
            session.getConnection().sendUpdate(cachedVal);
        }
    }

    public void unsubscribeClient(String sessionId, String metricName) {
        DashboardSession session = activeSessions.get(sessionId);
        if (session == null) return;

        session.unsubscribe(metricName);
        // The session cannot reach the service index, so drop it from the fan-out set here
        Set<DashboardSession> subs = metricSubscriptions.get(metricName);
        if (subs != null) {
            subs.remove(session);
        }
    }

    public void ingestMetric(String metricName, double value) {
        viewCache.update(metricName, value);
        MetricValue metricValue = viewCache.get(metricName);

        Set<DashboardSession> subscribers = metricSubscriptions.get(metricName);
        if (subscribers == null || subscribers.isEmpty()) return;

        long now = System.currentTimeMillis();

        for (DashboardSession session : subscribers) {
            synchronized (session) {
                long lastPush = session.getLastPushTimeMap().getOrDefault(metricName, 0L);
                if (now - lastPush >= throttleIntervalMs) {
                    session.getConnection().sendUpdate(metricValue);
                    session.getLastPushTimeMap().put(metricName, now);
                    session.getPendingUpdates().remove(metricName);
                } else {
                    session.getPendingUpdates().put(metricName, metricValue);
                }
            }
        }
    }

    private void flushThrottledUpdates() {
        long now = System.currentTimeMillis();
        for (DashboardSession session : activeSessions.values()) {
            synchronized (session) {
                List<String> toRemove = new ArrayList<>();
                session.getPendingUpdates().forEach((metricName, value) -> {
                    long lastPush = session.getLastPushTimeMap().getOrDefault(metricName, 0L);
                    if (now - lastPush >= throttleIntervalMs) {
                        session.getConnection().sendUpdate(value);
                        session.getLastPushTimeMap().put(metricName, now);
                        toRemove.add(metricName);
                    }
                });
                for (String key : toRemove) {
                    session.getPendingUpdates().remove(key);
                }
            }
        }
    }

    public void shutdown() {
        scheduler.shutdown();
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== JAVA REALTIME DASHBOARD SIMULATION ===");
        RealtimeDashboardService service = new RealtimeDashboardService(500);

        MockClientConnection conn = new MockClientConnection("client-1");
        DashboardSession session = new DashboardSession("session-1", conn);

        service.registerSession(session);
        service.subscribeClient("session-1", "cpu.usage");

        System.out.println("Ingesting first metric update...");
        service.ingestMetric("cpu.usage", 45.2);

        System.out.println("Ingesting second update immediately (should be throttled)...");
        service.ingestMetric("cpu.usage", 48.7);

        System.out.println("Ingesting third update immediately (should overwrite second in queue)...");
        service.ingestMetric("cpu.usage", 52.1);

        Thread.sleep(600);

        System.out.println("Unsubscribing, then ingesting (no push expected)...");
        service.unsubscribeClient("session-1", "cpu.usage");
        service.ingestMetric("cpu.usage", 60.0);

        service.disconnectSession("session-1");
        service.shutdown();
        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export interface MetricValue {
  metricName: string;
  value: number;
  timestampMs: number;
}

export interface ClientConnection {
  sendUpdate(val: MetricValue): void;
}

export class MockClientConnection implements ClientConnection {
  constructor(private clientId: string) {}

  public sendUpdate(val: MetricValue): void {
    console.log("PUSH -> Client: " + this.clientId + " | Metric: " + val.metricName + " = " + val.value);
  }
}

export class DashboardSession {
  public subscribedMetrics = new Set<string>();
  public lastPushTimeMap = new Map<string, number>();
  public pendingUpdates = new Map<string, MetricValue>();

  constructor(public sessionId: string, public connection: ClientConnection) {}

  public subscribe(metricName: string): void {
    this.subscribedMetrics.add(metricName);
  }

  public unsubscribe(metricName: string): void {
    this.subscribedMetrics.delete(metricName);
    this.lastPushTimeMap.delete(metricName);
    this.pendingUpdates.delete(metricName);
  }
}

export class MaterializedViewCache {
  private cache = new Map<string, MetricValue>();

  public update(metricName: string, value: number): void {
    this.cache.set(metricName, {
      metricName,
      value,
      timestampMs: Date.now()
    });
  }

  public get(metricName: string): MetricValue | undefined {
    return this.cache.get(metricName);
  }
}

export class RealtimeDashboardService {
  private activeSessions = new Map<string, DashboardSession>();
  private metricSubscriptions = new Map<string, Set<DashboardSession>>();
  private viewCache = new MaterializedViewCache();
  private throttleIntervalMs: number;
  private flushInterval: any;

  constructor(throttleIntervalMs: number) {
    this.throttleIntervalMs = throttleIntervalMs;
    this.flushInterval = setInterval(() => this.flushThrottledUpdates(), 100);
  }

  public registerSession(session: DashboardSession): void {
    this.activeSessions.set(session.sessionId, session);
  }

  public disconnectSession(sessionId: string): void {
    const session = this.activeSessions.get(sessionId);
    if (session) {
      for (const metric of session.subscribedMetrics) {
        const subs = this.metricSubscriptions.get(metric);
        if (subs) {
          subs.delete(session);
        }
      }
      this.activeSessions.delete(sessionId);
    }
  }

  public subscribeClient(sessionId: string, metricName: string): void {
    const session = this.activeSessions.get(sessionId);
    if (!session) return;

    session.subscribe(metricName);
    if (!this.metricSubscriptions.has(metricName)) {
      this.metricSubscriptions.set(metricName, new Set());
    }
    this.metricSubscriptions.get(metricName)!.add(session);

    const cached = this.viewCache.get(metricName);
    if (cached) {
      session.connection.sendUpdate(cached);
    }
  }

  public unsubscribeClient(sessionId: string, metricName: string): void {
    const session = this.activeSessions.get(sessionId);
    if (!session) return;

    session.unsubscribe(metricName);
    // The session cannot reach the service index, so drop it from the fan-out set here
    this.metricSubscriptions.get(metricName)?.delete(session);
  }

  public ingestMetric(metricName: string, value: number): void {
    this.viewCache.update(metricName, value);
    const metricVal = this.viewCache.get(metricName)!;

    const subscribers = this.metricSubscriptions.get(metricName);
    if (!subscribers || subscribers.size === 0) return;

    const now = Date.now();
    for (const session of subscribers) {
      const lastPush = session.lastPushTimeMap.get(metricName) || 0;
      if (now - lastPush >= this.throttleIntervalMs) {
        session.connection.sendUpdate(metricVal);
        session.lastPushTimeMap.set(metricName, now);
        session.pendingUpdates.delete(metricName);
      } else {
        session.pendingUpdates.set(metricName, metricVal);
      }
    }
  }

  private flushThrottledUpdates(): void {
    const now = Date.now();
    for (const session of this.activeSessions.values()) {
      for (const [metricName, value] of session.pendingUpdates.entries()) {
        const lastPush = session.lastPushTimeMap.get(metricName) || 0;
        if (now - lastPush >= this.throttleIntervalMs) {
          session.connection.sendUpdate(value);
          session.lastPushTimeMap.set(metricName, now);
          session.pendingUpdates.delete(metricName);
        }
      }
    }
  }

  public shutdown(): void {
    if (this.flushInterval) {
      clearInterval(this.flushInterval);
    }
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS REALTIME DASHBOARD DEMO ===");
  const service = new RealtimeDashboardService(500);

  const conn = new MockClientConnection("client-1");
  const session = new DashboardSession("session-1", conn);

  service.registerSession(session);
  service.subscribeClient("session-1", "cpu.usage");

  console.log("Ingesting first metric...");
  service.ingestMetric("cpu.usage", 45.2);

  console.log("Ingesting second metric immediately...");
  service.ingestMetric("cpu.usage", 48.7);

  console.log("Ingesting third metric immediately...");
  service.ingestMetric("cpu.usage", 52.1);

  await new Promise(resolve => setTimeout(resolve, 600));

  console.log("Unsubscribing, then ingesting (no push expected)...");
  service.unsubscribeClient("session-1", "cpu.usage");
  service.ingestMetric("cpu.usage", 60.0);

  service.disconnectSession("session-1");
  service.shutdown();
  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import threading
from typing import Dict, Set, List, Optional

class MetricValue:
    def __init__(self, metric_name: str, value: float, timestamp_ms: int):
        self.metric_name = metric_name
        self.value = value
        self.timestamp_ms = timestamp_ms

class ClientConnection:
    def send_update(self, val: MetricValue) -> None:
        pass

class MockClientConnection(ClientConnection):
    def __init__(self, client_id: str):
        self.client_id = client_id

    def send_update(self, val: MetricValue) -> None:
        print("PUSH -> Client: " + self.client_id + " | Metric: " + val.metric_name + " = " + str(val.value))

class DashboardSession:
    def __init__(self, session_id: str, connection: ClientConnection):
        self.session_id = session_id
        self.connection = connection
        self.subscribed_metrics: Set[str] = set()
        self.last_push_time_map: Dict[str, int] = {}
        self.pending_updates: Dict[str, MetricValue] = {}
        self.lock = threading.Lock()

    def subscribe(self, metric_name: str) -> None:
        with self.lock:
            self.subscribed_metrics.add(metric_name)

    def unsubscribe(self, metric_name: str) -> None:
        with self.lock:
            self.subscribed_metrics.discard(metric_name)
            self.last_push_time_map.pop(metric_name, None)
            self.pending_updates.pop(metric_name, None)

class MaterializedViewCache:
    def __init__(self):
        self.cache: Dict[str, MetricValue] = {}
        self.lock = threading.Lock()

    def update(self, metric_name: str, value: float) -> None:
        with self.lock:
            self.cache[metric_name] = MetricValue(metric_name, value, int(time.time() * 1000))

    def get(self, metric_name: str) -> Optional[MetricValue]:
        with self.lock:
            return self.cache.get(metric_name)

class RealtimeDashboardService:
    def __init__(self, throttle_interval_ms: int):
        self.active_sessions: Dict[str, DashboardSession] = {}
        self.metric_subscriptions: Dict[str, Set[DashboardSession]] = {}
        self.view_cache = MaterializedViewCache()
        self.throttle_interval_ms = throttle_interval_ms
        self.lock = threading.Lock()
        
        self.flush_thread = threading.Thread(target=self._background_flush_loop, daemon=True)
        self.is_running = True
        self.flush_thread.start()

    def register_session(self, session: DashboardSession) -> None:
        with self.lock:
            self.active_sessions[session.session_id] = session

    def disconnect_session(self, session_id: str) -> None:
        with self.lock:
            session = self.active_sessions.pop(session_id, None)
            if session:
                for metric in list(session.subscribed_metrics):
                    subs = self.metric_subscriptions.get(metric)
                    if subs:
                        subs.discard(session)

    def subscribe_client(self, session_id: str, metric_name: str) -> None:
        with self.lock:
            session = self.active_sessions.get(session_id)
            if not session:
                return
            
            session.subscribe(metric_name)
            if metric_name not in self.metric_subscriptions:
                self.metric_subscriptions[metric_name] = set()
            self.metric_subscriptions[metric_name].add(session)

        cached = self.view_cache.get(metric_name)
        if cached:
            session.connection.send_update(cached)

    def unsubscribe_client(self, session_id: str, metric_name: str) -> None:
        with self.lock:
            session = self.active_sessions.get(session_id)
            if not session:
                return
            session.unsubscribe(metric_name)
            # The session cannot reach the service index, so drop it from the fan-out set here
            subs = self.metric_subscriptions.get(metric_name)
            if subs:
                subs.discard(session)

    def ingest_metric(self, metric_name: str, value: float) -> None:
        self.view_cache.update(metric_name, value)
        metric_val = self.view_cache.get(metric_name)
        if not metric_val:
            return

        with self.lock:
            subscribers = list(self.metric_subscriptions.get(metric_name, set()))

        now = int(time.time() * 1000)
        for session in subscribers:
            with session.lock:
                last_push = session.last_push_time_map.get(metric_name, 0)
                if now - last_push >= self.throttle_interval_ms:
                    session.connection.send_update(metric_val)
                    session.last_push_time_map[metric_name] = now
                    session.pending_updates.pop(metric_name, None)
                else:
                    session.pending_updates[metric_name] = metric_val

    def _background_flush_loop(self) -> None:
        while self.is_running:
            time.sleep(0.1)
            self._flush_throttled_updates()

    def _flush_throttled_updates(self) -> None:
        with self.lock:
            sessions = list(self.active_sessions.values())

        now = int(time.time() * 1000)
        for session in sessions:
            with session.lock:
                for metric_name, value in list(session.pending_updates.items()):
                    last_push = session.last_push_time_map.get(metric_name, 0)
                    if now - last_push >= self.throttle_interval_ms:
                        session.connection.send_update(value)
                        session.last_push_time_map[metric_name] = now
                        session.pending_updates.pop(metric_name, None)

    def shutdown(self) -> None:
        self.is_running = False

# ─── PYTHON RUNNER / TEST DRIVER ──────────────────────────────────────────────
if __name__ == '__main__':
    print("=== PYTHON REALTIME DASHBOARD DEMO ===")
    service = RealtimeDashboardService(500)

    conn = MockClientConnection("client-1")
    session = DashboardSession("session-1", conn)

    service.register_session(session)
    service.subscribe_client("session-1", "cpu.usage")

    print("Ingesting first metric...")
    service.ingest_metric("cpu.usage", 45.2)

    print("Ingesting second metric immediately...")
    service.ingest_metric("cpu.usage", 48.7)

    print("Ingesting third metric immediately...")
    service.ingest_metric("cpu.usage", 52.1)

    time.sleep(0.6)

    print("Unsubscribing, then ingesting (no push expected)...")
    service.unsubscribe_client("session-1", "cpu.usage")
    service.ingest_metric("cpu.usage", 60.0)

    service.disconnect_session("session-1")
    service.shutdown()
    print("=== END OF PYTHON DEMO ===")
`;

export const content: ProblemContent = {
  slug: "76-realtime-dashboard",
  quickCard: {
    kind: "lld",
    entities: [
      "RealtimeDashboardService",
      "DashboardSession",
      "MaterializedViewCache",
      "MetricValue",
      "ClientConnection",
      "MockClientConnection",
    ],
    patterns: [
      { pattern: "Observer", where: "`metricSubscriptions` maps each metric to its subscribed sessions and `ingestMetric()` pushes to every one of them." },
      { pattern: "Materialized View Cache", where: "`MaterializedViewCache` holds the latest value per metric and replays it on subscribe so a joiner renders at once." },
      { pattern: "Single Responsibility", where: "Streaming, subscription tracking, the socket model and the throttle scheduler are decoupled." },
    ],
    keyIdea: "Throttle by coalescing, not dropping. A too-soon update overwrites the single pending value for that metric and a periodic flush delivers it when the window elapses, so push rate stays bounded and the client always converges to the latest value.",
    hazard: "Ingest and the background flush racing on one session, plus leaked subscribers. The throttle check, push and pending write all run inside `synchronized (session)`, and `disconnectSession()` removes the session from every metric set.",
    extensions: [
      "Per-metric throttle intervals instead of one `throttleIntervalMs`, so a slow gauge and a fast counter can differ.",
      "Real WebSocket behind `ClientConnection` with a bounded send queue that drops or closes slow consumers.",
      "Batch all pending metrics for a session into one message per flush to cut socket writes.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "A client unsubscribes from a metric but keeps the socket open. Does it stop receiving pushes?",
        answer: "Yes, if the client goes through RealtimeDashboardService.unsubscribeClient. It calls DashboardSession.unsubscribe to clear the session's own set, lastPushTimeMap and pendingUpdates, then removes the session from the metricSubscriptions entry that ingestMetric reads. Calling DashboardSession.unsubscribe alone still leaves the session in the fan out set, so it is a trap for callers. I would make that method package private. The remaining cost is empty metric sets that linger after the last subscriber leaves.",
        level: "senior",
      },
      {
        question: "What happens if sendUpdate throws inside flushThrottledUpdates?",
        answer: "The flush runs through scheduleAtFixedRate on a single thread. If a run throws, the executor cancels all later runs without any message, so pending updates stop being delivered for every session while ingest keeps working. One bad connection silently freezes the dashboard. I would catch exceptions per session inside the loop, remove or mark that session as dead, and keep going. The same try and catch protects the loop in ingestMetric.",
        level: "senior",
      },
      {
        question: "One browser has a stalled socket. What does it do to everyone else?",
        answer: "sendUpdate is called while holding synchronized on that session, from the thread running ingestMetric, inside the loop over all subscribers. A blocked write stalls that loop, so later sessions wait, and the flush thread blocks on the same monitor. ClientConnection hides the socket, so the fix goes behind it. Give each connection a bounded outgoing queue with its own writer, drop or close the client when the queue is full, and make sendUpdate return immediately.",
        level: "senior",
      },
      {
        question: "How would you test that three quick updates produce one immediate push and one delayed push of the last value?",
        answer: "The service reads System.currentTimeMillis in ingestMetric and flushThrottledUpdates, and the 100 millisecond scheduler is created inside the constructor. I would inject a Clock and let tests call the flush method directly. A recording ClientConnection fake captures pushes. Ingest 45.2, 48.7 and 52.1 at time zero and assert only 45.2 went out. Advance the clock past throttleIntervalMs, flush, and assert exactly one push of 52.1.",
        level: "senior",
      },
      {
        question: "Two ingest threads send the same metric at nearly the same moment. Can a client end on the older value?",
        answer: "Yes. Each thread stamps its own MetricValue in MaterializedViewCache.update, then takes the session lock in whatever order the scheduler picks, so the older value can be pushed last or overwrite the newer one in pendingUpdates. Add a per metric sequence number from an AtomicLong when the cache stores the value, and have the session remember the highest sequence it has pushed. Under synchronized, drop any value with a lower sequence. The cost is one long per metric and per session.",
        level: "staff",
      },
      {
        question: "One metric has 100 thousand subscribers and ingest runs at a thousand updates per second. What breaks and how do you reshape it?",
        answer: "ingestMetric loops over every subscriber on the caller's thread, so cost grows with ingest rate times subscribers, and the throttle only limits sends, not the loop. Reshape it so ingestMetric just updates the cache and marks the metric dirty. The flush then fans out at the throttle cadence, so work is bounded by subscribers per interval. The price is that every update can wait up to the flush period, because the immediate first push is gone.",
        level: "staff",
      },
      {
        question: "The service now runs on four gateway nodes while metrics arrive at any node. What changes in the design?",
        answer: "metricSubscriptions and the sockets are local to a node, so an ingest on node A cannot reach a session on node B. Put metrics on a pub and sub channel per metric name, and let each node subscribe only to metrics its sessions use. Every node keeps its own MaterializedViewCache fed from that stream, so subscribeClient can still replay the latest value, but a fresh node needs a snapshot first. The cost is duplicate throttle state and a short window of node to node skew.",
        level: "staff",
      },
      {
        question: "Why coalesce into one pending value per metric instead of queueing every update for a slow client?",
        answer: "A dashboard only needs the latest number, so pendingUpdates keeps one MetricValue per metric and later updates overwrite earlier ones. Memory per session is bounded by the number of subscribed metrics, and the client converges to the newest value after the window. A queue would preserve every point, which charts or audit trails may need, but it grows without limit for a slow client. For a chart, keep the coalescing path for gauges and add a bounded history path.",
        level: "senior",
      },
    ],
  },
  title: "Real-time Dashboard",
  order: 76,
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
              <li><strong>WebSocket Streaming Pushes</strong>: Connects live dashboard sessions, pushing incremental updates to clients instead of relying on polling.</li>
              <li><strong>Materialized Snapshot View</strong>: Caches frequently queried metrics in a materialized view store, serving instant dashboard state immediately on connect.</li>
              <li><strong>Adaptive Throttle & Snapshots</strong>: Caps push rates per-metric (e.g. max N/sec) to avoid web UI freezes, batching transient peaks into the latest updates.</li>
              <li><strong>Lifecycle Connection Management</strong>: Monitors active clients, cleanly freeing subscription bindings and resources upon connection teardowns.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Custom Alert Policies</strong>: Relies on external notification engines to evaluate boundary checks and routing.</li>
              <li><strong>True Socket Frameworks</strong>: Excludes deep physical network configuration and socket-io protocol keepalives, modeling channels as mock connections.</li>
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
          <p>The service maps each metric to its subscribing sessions, serves a cached snapshot on connect, and throttles per-session pushes through a background flush loop. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Real-time Dashboard  ·  UML Class Diagram
================================================================================================================

                  ┌────────────────────────────────────────────────────────────┐
                  │                  RealtimeDashboardService                  │
                  ├────────────────────────────────────────────────────────────┤
                  │ - activeSessions: Map<String, DashboardSession>            │
                  │ - metricSubscriptions: Map<String, Set<DashboardSession>>  │
                  │ - viewCache: MaterializedViewCache                         │
                  │ - scheduler: ScheduledExecutorService                      │
                  │ - throttleIntervalMs: long                                 │
                  ├────────────────────────────────────────────────────────────┤
                  │ + subscribeClient(sid, metric)  «replay snapshot»          │
                  │ + unsubscribeClient(sid, metric)  «drop fan-out ref»       │
                  │ + ingestMetric(metric, value)  «AHA coalesce throttle»     │
                  │ - flushThrottledUpdates()  «AHA periodic drain»            │
                  │ + disconnectSession(sid)  «cleanup refs»                   │
                  └──────────────────────────────┬─────────────────────────────┘
                                                 │
                         ┌───────────────────────┴───────────────────────┬───────────────────────────────────┐
                         │ per-client state                              │ latest snapshot     metric sample │
                         ▼                                               ▼                                   ▼
  ┌─────────────────────────────────────────────┐     ┌────────────────────────────────────┐     ┌───────────────────────┐
  │              DashboardSession               │     │       MaterializedViewCache        │     │      MetricValue      │
  ├─────────────────────────────────────────────┤     ├────────────────────────────────────┤     ├───────────────────────┤
  │ - sessionId: String                         │     │ - cache: Map<String, MetricValue>  │     │ - metricName: String  │
  │ - connection: ClientConnection              │     ├────────────────────────────────────┤     │ - value: double       │
  │ - subscribedMetrics: Set<String>            │     │ + update(m, v)  + get(m)           │     │ - timestampMs: long   │
  │ - lastPushTimeMap: Map<String, Long>        │     └────────────────────────────────────┘     └───────────────────────┘
  │ - pendingUpdates: Map<String, MetricValue>  │
  └──────────────┬──────────────────────────────┘
                 │ holds
                 │
                 ▼
  ┌────────────────────────────┐
  │        «interface»         │
  │      ClientConnection      │
  ├────────────────────────────┤
  │ + sendUpdate(MetricValue)  │
  └──────────────△─────────────┘
                 ┊
      implements ┊
                 ┊
  ┌──────────────┴───────┐
  │ MockClientConnection │
  ├──────────────────────┤
  │ - clientId: String   │
  ├──────────────────────┤
  │ + sendUpdate(v)      │
  └──────────────────────┘

  metricSubscriptions: metric ──▶ Set<DashboardSession> (fan-out)   ·   session coalesces to ONE pendingUpdate/metric

  AHA: throttle by COALESCING, not dropping -- a too-soon update overwrites the pending value so only the LATEST
  survives; a periodic flush delivers it once the window elapses (bounded rate, always converges to truth). The
  materialized cache replays the latest value on subscribe, so a joining client renders a correct baseline instantly.

  Legend:   ──▶ association    △ implements    «interface» transport    pendingUpdates = coalesced per metric
`} />
          <ul>
            <li><strong>DashboardSession</strong>: Tracks a client's subscriptions, its last push time per metric, and a coalesced pending update.</li>
            <li><strong>MaterializedViewCache</strong>: Holds the latest value per metric so a joining client gets an instant baseline.</li>
            <li><strong>ClientConnection</strong>: An interface so the real socket transport swaps in behind the same push method used by the mock.</li>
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
            <li><strong>Observer Pattern</strong>: Uses a reactive topic model where dashboard sessions register interest in specific metrics and receive pushes upon updates.</li>
            <li><strong>Materialized View Cache Pattern</strong>: Boosts read speed by serving fresh pre-aggregated snapshots instantly on startup.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: Decouples streaming engines, subscription trackers, client socket models, and the backpressure/throttle scheduler.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Coalescing Throttle & Materialized Snapshots",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A dashboard must feel live without drowning the browser. Two mechanisms balance freshness against load: a coalescing throttle on the push path and a materialized view for instant joins.</p>
          <h3>Throttle By Coalescing, Not Dropping</h3>
          <p>A metric can update far faster than a human can read or a UI can repaint. Pushing every tick would flood the socket and freeze the page, yet simply dropping updates risks showing a stale value. The aha moment is to coalesce: if a metric was pushed too recently, the newest value overwrites any pending update for that metric rather than queuing a backlog. A periodic flush then delivers at most the latest value once the throttle window elapses. The client always converges to the true current value while the push rate stays bounded.</p>
          <h3>Materialized View For Instant Joins</h3>
          <p>A client connecting mid-stream would otherwise see a blank panel until the next update arrives, which could be seconds away. The service keeps a materialized cache of the latest value per metric and replays it immediately on subscribe, so the dashboard renders a correct baseline the instant it connects.</p>
          <h3>Lifecycle Cleanup</h3>
          <p>Every subscription creates references in both the session and the per-metric subscriber set. On disconnect the service walks the session's metrics and removes it from each set, preventing a slow memory leak and stopping pushes to a dead connection.</p>
          <ol>
            <li>On subscribe, replay the cached snapshot for an instant baseline.</li>
            <li>On update, push immediately if the throttle window has passed.</li>
            <li>Otherwise overwrite the pending value so only the latest survives.</li>
            <li>Flush pending values periodically and clean up on disconnect.</li>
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
          <h3>Client Subscriptions, Push Pathways, and Throttles</h3>
          <ol>
            <li><strong>Initial Session Connect & Catch-Up</strong>:
              <ol type="a">
                <li>Register a new <code>DashboardSession</code> in the central active registries.</li>
                <li>Fetch pre-calculated values from the <code>MaterializedViewCache</code> and serve them instantly as a baseline.</li>
              </ol>
            </li>
            <li><strong>Metric Event Streaming & Dynamic Backpressure</strong>:
              <ol type="a">
                <li>Upon receiving a raw metric update, publish to all subscribed dashboard connections.</li>
                <li>Compare client delivery stamps: <code>{"delta = now - lastPush"}</code>.</li>
                <li>If the delta is equal to or greater than the throttle threshold, deliver immediately. Otherwise, store this new value in the single pending slot for that metric, overriding any older pending value to guarantee the client receives only the latest state.</li>
              </ol>
            </li>
            <li><strong>Disconnect Cleanups</strong>:
              <ol type="a">
                <li>Detect connection teardowns. Remove the target session from the main dashboard map.</li>
                <li>Scan subject subscription registers, removing the session to free memory and prevent CPU leakage.</li>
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
          <p>Ingest threads and the 100 ms background flush both touch the same session state, so each session is the unit of locking.</p>
          <ul>
            <li><strong>Per-Session Lock</strong>: In Java the throttle check, the push and the pending write run inside <code>synchronized (session)</code> in both <code>ingestMetric()</code> and the flush, so a metric is never pushed twice for one window. Python uses a lock on each session for the same reason.</li>
            <li><strong>Thread-Safe Subscriptions</strong>: Java keeps sessions and subscriber sets in concurrent maps and sets, so connects and disconnects never interrupt an active stream. Python guards the service maps with one lock and releases it before calling a session, which avoids holding two locks while pushing.</li>
            <li><strong>Latest Value Cache</strong>: The materialized cache uses a concurrent map in Java and a lock in Python, and every update replaces the whole immutable value.</li>
            <li><strong>Known Limits</strong>: An ingest that already copied the subscriber set can push once to a session that disconnects a moment later. The TypeScript version has no locks because the event loop runs one callback at a time, and its flush runs on a timer.</li>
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
          <p>Production reference implementations demonstrating real-time WebSocket pushes, materialized cache views, and adaptive throttle loops in Java, TypeScript, and Python.</p>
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
          <p>A realtime dashboard is a pub-sub push system with caching, so it connects to other streaming and aggregation designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/75-metrics-aggregator" className="content-internal-link">Metrics Aggregator</Link> produces the series this dashboard renders.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/72-live-reactions" className="content-internal-link">Live Reactions</Link> shares throttled delta broadcasting.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/69-user-presence" className="content-internal-link">User Presence</Link> shares subscription and fan-out lifecycle.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> pushes metric updates to subscribed sessions.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates streaming, caching, and throttling.</li>
          </ul>
        </div>
      ),
    },
  ],
};
