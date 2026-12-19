import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Health Tracker";
export const summary = "Design a health and fitness tracker storing vitals (heart rate, steps, sleep, blood pressure), aggregating daily/weekly stats, and alerting on threshold breaches.";
export const category = "Management";
export const difficulty = 2;
export const keyFocus = "Time-series Data Aggregation";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.stream.Collectors;

enum VitalType {
    HEART_RATE, STEPS, SLEEP, BLOOD_PRESSURE
}

class Measurement {
    private final String measurementId;
    private final String userId;
    private final VitalType type;
    private final double value;
    private final long timestamp;
    private final String deviceId;

    public Measurement(String measurementId, String userId, VitalType type, double value, long timestamp, String deviceId) {
        this.measurementId = measurementId;
        this.userId = userId;
        this.type = type;
        this.value = value;
        this.timestamp = timestamp;
        this.deviceId = deviceId;
    }

    public String getMeasurementId() { return measurementId; }
    public String getUserId() { return userId; }
    public VitalType getType() { return type; }
    public double getValue() { return value; }
    public long getTimestamp() { return timestamp; }
    public String getDeviceId() { return deviceId; }

    @Override
    public String toString() {
        return "Measurement{" + type + ", value=" + value + ", time=" + timestamp + ", device=" + deviceId + "}";
    }
}

class AlertRule {
    private final String ruleId;
    private final String userId;
    private final VitalType type;
    private final double threshold;
    private final String operator; // "GREATER_THAN" or "LESS_THAN"
    private final String alertMessage;

    public AlertRule(String ruleId, String userId, VitalType type, double threshold, String operator, String alertMessage) {
        this.ruleId = ruleId;
        this.userId = userId;
        this.type = type;
        this.threshold = threshold;
        this.operator = operator;
        this.alertMessage = alertMessage;
    }

    public boolean evaluate(double value) {
        if ("GREATER_THAN".equals(operator)) {
            return value > threshold;
        } else if ("LESS_THAN".equals(operator)) {
            return value < threshold;
        }
        return false;
    }

    public String getRuleId() { return ruleId; }
    public String getUserId() { return userId; }
    public VitalType getType() { return type; }
    public String getAlertMessage() { return alertMessage; }
}

class AggregatedStats {
    private final double min;
    private final double max;
    private final double average;
    private final double sum;
    private final int count;

    public AggregatedStats(double min, double max, double average, double sum, int count) {
        this.min = min;
        this.max = max;
        this.average = average;
        this.sum = sum;
        this.count = count;
    }

    public double getMin() { return min; }
    public double getMax() { return max; }
    public double getAverage() { return average; }
    public double getSum() { return sum; }
    public int getCount() { return count; }

    @Override
    public String toString() {
        return String.format("Stats{min=%.1f, max=%.1f, avg=%.1f, count=%d}", min, max, average, count);
    }
}

interface AlertCallback {
    void onThresholdBreached(AlertRule rule, Measurement measurement);
}

class UserTracker {
    private final String userId;
    private final ReentrantReadWriteLock rwLock = new ReentrantReadWriteLock();
    private final Map<VitalType, List<Measurement>> timeSeries = new ConcurrentHashMap<>();
    private final List<AlertRule> alertRules = new CopyOnWriteArrayList<>();

    public UserTracker(String userId) {
        this.userId = userId;
    }

    public void addAlertRule(AlertRule rule) {
        alertRules.add(rule);
    }

    public void recordMeasurement(Measurement measurement, AlertCallback callback) {
        rwLock.writeLock().lock();
        try {
            VitalType type = measurement.getType();
            List<Measurement> list = timeSeries.computeIfAbsent(type, k -> new ArrayList<>());

            // Wearable deduplication check
            boolean isDuplicate = list.stream().anyMatch(m -> 
                m.getTimestamp() == measurement.getTimestamp() && 
                m.getDeviceId().equals(measurement.getDeviceId())
            );
            if (isDuplicate) {
                System.out.println("[DEDUPLICATOR] Ignored duplicate sync packet from " + measurement.getDeviceId() + " at " + measurement.getTimestamp());
                return;
            }

            // In-order time-series insertion
            int idx = 0;
            while (idx < list.size() && list.get(idx).getTimestamp() <= measurement.getTimestamp()) {
                idx++;
            }
            list.add(idx, measurement);

            // Evaluate Alert Rules
            for (AlertRule rule : alertRules) {
                if (rule.getType() == type && rule.evaluate(measurement.getValue())) {
                    callback.onThresholdBreached(rule, measurement);
                }
            }
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    public AggregatedStats getStats(VitalType type, long startTime, long endTime) {
        rwLock.readLock().lock();
        try {
            List<Measurement> list = timeSeries.get(type);
            if (list == null || list.isEmpty()) {
                return new AggregatedStats(0, 0, 0, 0, 0);
            }

            List<Measurement> filtered = list.stream()
                .filter(m -> m.getTimestamp() >= startTime && m.getTimestamp() <= endTime)
                .collect(Collectors.toList());

            if (filtered.isEmpty()) {
                return new AggregatedStats(0, 0, 0, 0, 0);
            }

            double min = Double.MAX_VALUE;
            double max = -Double.MAX_VALUE;
            double sum = 0;

            for (Measurement m : filtered) {
                double val = m.getValue();
                if (val < min) min = val;
                if (val > max) max = val;
                sum += val;
            }

            return new AggregatedStats(min, max, sum / filtered.size(), sum, filtered.size());
        } finally {
            rwLock.readLock().unlock();
        }
    }
}

class HealthTrackerService {
    private final ConcurrentHashMap<String, UserTracker> userTrackers = new ConcurrentHashMap<>();
    private final AlertCallback alertCallback;

    public HealthTrackerService(AlertCallback alertCallback) {
        this.alertCallback = alertCallback;
    }

    private UserTracker getOrCreateUserTracker(String userId) {
        return userTrackers.computeIfAbsent(userId, UserTracker::new);
    }

    public void addAlertRule(AlertRule rule) {
        getOrCreateUserTracker(rule.getUserId()).addAlertRule(rule);
    }

    public void recordMeasurement(Measurement measurement) {
        getOrCreateUserTracker(measurement.getUserId()).recordMeasurement(measurement, alertCallback);
    }

    public AggregatedStats getStatsForRange(String userId, VitalType type, long startTime, long endTime) {
        UserTracker tracker = userTrackers.get(userId);
        if (tracker == null) {
            return new AggregatedStats(0, 0, 0, 0, 0);
        }
        return tracker.getStats(type, startTime, endTime);
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== STARTING HEALTH TRACKER SIMULATION ===");
        
        // Setup service with alert dispatcher
        HealthTrackerService service = new HealthTrackerService(new AlertCallback() {
            @Override
            public void onThresholdBreached(AlertRule rule, Measurement measurement) {
                System.out.println("[ALERT DETECTED] Rule: " + rule.getAlertMessage() + " | Breached by: " + measurement);
            }
        });

        // Register HR alert for User-101 (Heart Rate > 120 BPM)
        service.addAlertRule(new AlertRule("rule-1", "user-101", VitalType.HEART_RATE, 120.0, "GREATER_THAN", "Abnormally high heart rate detected!"));

        long baseTime = 1_700_000_000_000L; // fixed so the demo output is deterministic

        // 1. Record healthy HR measurements
        System.out.println("Ingesting healthy vital telemetry...");
        service.recordMeasurement(new Measurement("m1", "user-101", VitalType.HEART_RATE, 72.0, baseTime - 10000, "smartwatch-v1"));
        service.recordMeasurement(new Measurement("m2", "user-101", VitalType.HEART_RATE, 80.0, baseTime - 5000, "smartwatch-v1"));

        // 2. Trigger high heart rate breach
        System.out.println("Ingesting spike vital telemetry...");
        service.recordMeasurement(new Measurement("m3", "user-101", VitalType.HEART_RATE, 135.0, baseTime, "smartwatch-v1"));

        // 3. Test Wearable Duplicate Sync Guard
        System.out.println("\\n--- Sync Guard Verification ---");
        // Record exact duplicate of m2
        service.recordMeasurement(new Measurement("m2-dup", "user-101", VitalType.HEART_RATE, 80.0, baseTime - 5000, "smartwatch-v1"));

        // 4. Query Range Stats Aggregator
        System.out.println("\\n--- Aggregated Stats Report ---");
        AggregatedStats stats = service.getStatsForRange("user-101", VitalType.HEART_RATE, baseTime - 20000, baseTime + 1000);
        System.out.println("Aggregate HR statistics: " + stats); // Expecting count=3 (72, 80, 135) since the duplicate was discarded.
        System.out.println("=== HEALTH TRACKER SIMULATION COMPLETE ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum VitalType {
  HEART_RATE = "HEART_RATE",
  STEPS = "STEPS",
  SLEEP = "SLEEP",
  BLOOD_PRESSURE = "BLOOD_PRESSURE"
}

export class Measurement {
  constructor(
    public readonly measurementId: string,
    public readonly userId: string,
    public readonly type: VitalType,
    public readonly value: number,
    public readonly timestamp: number,
    public readonly deviceId: string
  ) {}

  public toString(): string {
    return "Measurement{type=" + this.type + ", val=" + this.value + ", time=" + this.timestamp + ", device=" + this.deviceId + "}";
  }
}

export class AlertRule {
  constructor(
    public readonly ruleId: string,
    public readonly userId: string,
    public readonly type: VitalType,
    public readonly threshold: number,
    public readonly operator: "GREATER_THAN" | "LESS_THAN",
    public readonly alertMessage: string
  ) {}

  public evaluate(value: number): boolean {
    if (this.operator === "GREATER_THAN") return value > this.threshold;
    if (this.operator === "LESS_THAN") return value < this.threshold;
    return false;
  }
}

export interface AggregatedStats {
  min: number;
  max: number;
  average: number;
  sum: number;
  count: number;
}

export interface AlertCallback {
  onThresholdBreached(rule: AlertRule, measurement: Measurement): void;
}

class UserTracker {
  private timeSeries = new Map<VitalType, Measurement[]>();
  private alertRules: AlertRule[] = [];

  constructor(public readonly userId: string) {}

  public addAlertRule(rule: AlertRule): void {
    this.alertRules.push(rule);
  }

  public recordMeasurement(measurement: Measurement, callback: AlertCallback): void {
    const type = measurement.type;
    if (!this.timeSeries.has(type)) {
      this.timeSeries.set(type, []);
    }
    const list = this.timeSeries.get(type)!;

    // Check wearable duplicates
    const isDuplicate = list.some(
      m => m.timestamp === measurement.timestamp && m.deviceId === measurement.deviceId
    );
    if (isDuplicate) {
      return;
    }

    // Binary search/sorted array insert
    let idx = 0;
    while (idx < list.length && list[idx].timestamp <= measurement.timestamp) {
      idx++;
    }
    list.splice(idx, 0, measurement);

    // Evaluate active alerts
    for (const rule of this.alertRules) {
      if (rule.type === type && rule.evaluate(measurement.value)) {
        callback.onThresholdBreached(rule, measurement);
      }
    }
  }

  public getStats(type: VitalType, startTime: number, endTime: number): AggregatedStats {
    const list = this.timeSeries.get(type) || [];
    const filtered = list.filter(m => m.timestamp >= startTime && m.timestamp <= endTime);

    if (filtered.length === 0) {
      return { min: 0, max: 0, average: 0, sum: 0, count: 0 };
    }

    let min = Infinity;
    let max = -Infinity;
    let sum = 0;

    for (const m of filtered) {
      if (m.value < min) min = m.value;
      if (m.value > max) max = m.value;
      sum += m.value;
    }

    return {
      min,
      max,
      sum,
      average: sum / filtered.length,
      count: filtered.length
    };
  }
}

export class HealthTrackerService {
  private userTrackers = new Map<string, UserTracker>();
  private callback: AlertCallback;

  constructor(callback: AlertCallback) {
    this.callback = callback;
  }

  private getOrCreateTracker(userId: string): UserTracker {
    let tracker = this.userTrackers.get(userId);
    if (!tracker) {
      tracker = new UserTracker(userId);
      this.userTrackers.set(userId, tracker);
    }
    return tracker;
  }

  public addAlertRule(rule: AlertRule): void {
    this.getOrCreateTracker(rule.userId).addAlertRule(rule);
  }

  public recordMeasurement(measurement: Measurement): void {
    this.getOrCreateTracker(measurement.userId).recordMeasurement(measurement, this.callback);
  }

  public getStatsForRange(userId: string, type: VitalType, startTime: number, endTime: number): AggregatedStats {
    const tracker = this.userTrackers.get(userId);
    if (!tracker) {
      return { min: 0, max: 0, average: 0, sum: 0, count: 0 };
    }
    return tracker.getStats(type, startTime, endTime);
  }
}

export function runDemoSimulation() {
  console.log("=== TS HEALTH TRACKER RUN ===");
  const service = new HealthTrackerService({
    onThresholdBreached(rule, m) {
      console.log("[TS Alert] Breached: " + rule.alertMessage + " with value " + m.value);
    }
  });

  service.addAlertRule(new AlertRule("r1", "userA", VitalType.HEART_RATE, 130, "GREATER_THAN", "HeartRate Warning"));
  
  const now = Date.now();
  service.recordMeasurement(new Measurement("1", "userA", VitalType.HEART_RATE, 75, now - 500, "ringA"));
  service.recordMeasurement(new Measurement("2", "userA", VitalType.HEART_RATE, 142, now, "ringA"));

  const stats = service.getStatsForRange("userA", VitalType.HEART_RATE, now - 1000, now + 100);
  console.log("Avg heart rate: " + stats.average + " | count (expected 2): " + stats.count);
  console.log("=== TS HEALTH TRACKER RUN COMPLETE ===");
}


// Run the demo (directly executable).
runDemoSimulation();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
from enum import Enum
from typing import List, Dict, Callable, Optional
import bisect
import threading
import time

class VitalType(Enum):
    HEART_RATE = "HEART_RATE"
    STEPS = "STEPS"
    SLEEP = "SLEEP"
    BLOOD_PRESSURE = "BLOOD_PRESSURE"

class Measurement:
    def __init__(self, measurement_id: str, user_id: str, type: VitalType, value: float, timestamp: int, device_id: str):
        self.measurement_id = measurement_id
        self.user_id = user_id
        self.type = type
        self.value = value
        self.timestamp = timestamp
        self.device_id = device_id

    def __str__(self):
        return f"Measurement(id='{self.measurement_id}', type={self.type.name}, value={self.value}, time={self.timestamp}, device='{self.device_id}')"

class AlertRule:
    def __init__(self, rule_id: str, user_id: str, type: VitalType, threshold: float, operator: str, alert_message: str):
        self.rule_id = rule_id
        self.user_id = user_id
        self.type = type
        self.threshold = threshold
        self.operator = operator  # "GREATER_THAN" or "LESS_THAN"
        self.alert_message = alert_message

    def evaluate(self, value: float) -> bool:
        if self.operator == "GREATER_THAN":
            return value > self.threshold
        elif self.operator == "LESS_THAN":
            return value < self.threshold
        return False

class AggregatedStats:
    def __init__(self, min_val: float, max_val: float, average: float, total_sum: float, count: int):
        self.min = min_val
        self.max = max_val
        self.average = average
        self.sum = total_sum
        self.count = count

    def __str__(self):
        return f"Stats(min={self.min}, max={self.max}, avg={self.average}, count={self.count})"

class UserTracker:
    def __init__(self, user_id: str):
        self.user_id = user_id
        self._time_series: Dict[VitalType, List[Measurement]] = {}
        self._alert_rules: List[AlertRule] = []
        self._lock = threading.RLock()

    def add_alert_rule(self, rule: AlertRule):
        with self._lock:
            self._alert_rules.append(rule)

    def record_measurement(self, measurement: Measurement, callback: Callable[[AlertRule, Measurement], None]):
        with self._lock:
            m_type = measurement.type
            if m_type not in self._time_series:
                self._time_series[m_type] = []
            
            list_m = self._time_series[m_type]
            
            # Deduplicate Wearable
            for m in list_m:
                if m.timestamp == measurement.timestamp and m.device_id == measurement.device_id:
                    return

            # Keep items sorted by timestamp
            timestamps = [m.timestamp for m in list_m]
            idx = bisect.bisect_right(timestamps, measurement.timestamp)
            list_m.insert(idx, measurement)

            # Evaluate alerts
            for rule in self._alert_rules:
                if rule.type == m_type and rule.evaluate(measurement.value):
                    callback(rule, measurement)

    def get_stats(self, m_type: VitalType, start_time: int, end_time: int) -> AggregatedStats:
        with self._lock:
            list_m = self._time_series.get(m_type, [])
            filtered = [m for m in list_m if start_time <= m.timestamp <= end_time]
            
            if not filtered:
                return AggregatedStats(0.0, 0.0, 0.0, 0.0, 0)

            values = [m.value for m in filtered]
            total_sum = sum(values)
            return AggregatedStats(
                min_val=min(values),
                max_val=max(values),
                average=total_sum / len(filtered),
                total_sum=total_sum,
                count=len(filtered)
            )

class HealthTrackerService:
    def __init__(self, alert_callback: Callable[[AlertRule, Measurement], None]):
        self._user_trackers: Dict[str, UserTracker] = {}
        self._callback = alert_callback
        self._service_lock = threading.Lock()

    def _get_or_create_tracker(self, user_id: str) -> UserTracker:
        with self._service_lock:
            if user_id not in self._user_trackers:
                self._user_trackers[user_id] = UserTracker(user_id)
            return self._user_trackers[user_id]

    def add_alert_rule(self, rule: AlertRule) -> None:
        self._get_or_create_tracker(rule.user_id).add_alert_rule(rule)

    def record_measurement(self, measurement: Measurement) -> None:
        self._get_or_create_tracker(measurement.user_id).record_measurement(measurement, self._callback)

    def get_stats_for_range(self, user_id: str, m_type: VitalType, start_time: int, end_time: int) -> AggregatedStats:
        with self._service_lock:
            tracker = self._user_trackers.get(user_id)
        if not tracker:
            return AggregatedStats(0.0, 0.0, 0.0, 0.0, 0)
        return tracker.get_stats(m_type, start_time, end_time)

def alert_logger(rule: AlertRule, m: Measurement):
    print(f"[Python Alert Trigger] Rule breached: {rule.alert_message} | Vital value: {m.value}")

if __name__ == "__main__":
    print("=== STARTING PYTHON HEALTH TRACKER RUN ===")
    service = HealthTrackerService(alert_logger)
    
    # 120 threshold rule
    service.add_alert_rule(AlertRule("r1", "user1", VitalType.HEART_RATE, 120.0, "GREATER_THAN", "Spike Alert"))

    now = int(time.time() * 1000)
    service.record_measurement(Measurement("m1", "user1", VitalType.HEART_RATE, 72.0, now - 100, "ringV1"))
    service.record_measurement(Measurement("m2", "user1", VitalType.HEART_RATE, 131.0, now, "ringV1"))

    # stats
    stats = service.get_stats_for_range("user1", VitalType.HEART_RATE, now - 500, now + 100)
    print(f"Stats reported: {stats}")
    print("=== RUN COMPLETED ===")
`;

export const content: ProblemContent = {
  slug: "58-health-tracker",
  quickCard: {
    kind: "lld",
    entities: [
      "HealthTrackerService",
      "UserTracker",
      "Measurement",
      "AlertRule",
      "AggregatedStats",
      "AlertCallback",
      "VitalType",
    ],
    patterns: [
      { pattern: "Observer", where: "`UserTracker` calls the single `AlertCallback` listener when a rule breaches, so ingestion does not know how alerts are delivered." },
      { pattern: "Facade", where: "`HealthTrackerService` hides per-user `UserTracker` lookup and creation behind three simple methods." },
    ],
    keyIdea: "Shard state per user in `UserTracker`. Dedupe on `deviceId` plus `timestamp`, and insert at the position that keeps each series sorted. A range query then folds the matching window into min, max, sum and count in one pass.",
    hazard: "Duplicate wearable uploads arriving together. The per-user lock spans the `deviceId` and `timestamp` check and the insert, so only one copy lands.",
    extensions: [
      "Find insertion points and window bounds by binary search so ingest and range queries stop scanning the whole series.",
      "Downsample measurements past a retention horizon into hourly `AggregatedStats`.",
      "Add a `BETWEEN` comparison to `AlertRule` for safe-range checks.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "A wearable retries the same sync packet three times at once. How do you know only one copy is stored?",
        answer: "UserTracker.recordMeasurement takes the write lock, then scans the list for a measurement with the same timestamp and deviceId, and only inserts if none exists. Because the check and the insert share one lock, two simultaneous copies cannot both pass. The dedup key is deviceId plus timestamp, not measurementId, so a retry with a fresh measurementId is still dropped. The cost is a linear scan of the series on every write.",
        level: "senior",
      },
      {
        question: "The heart rate alert fires on every reading above 120. How do you stop alert storms?",
        answer: "recordMeasurement loops over alertRules and calls the AlertCallback for each breach, with no memory of earlier alerts. I would add a lastFiredAt or an active flag to AlertRule, guarded by the user write lock the method already holds, and only call the callback on a transition from normal to breached or after a cooldown. The cost is extra state per rule and a decision about when a rule resets.",
        level: "senior",
      },
      {
        question: "The callback sends a push notification and takes two seconds. What does that do to the tracker?",
        answer: "The callback runs inside recordMeasurement while the user write lock is held, so every other write and getStats for that user waits, and one slow call stalls the wearable sync stream. I would collect the breached rule and measurement pairs in a local list and invoke AlertCallback after the lock is released, or hand them to an executor. The cost is that an alert can arrive after a later reading was already stored.",
        level: "staff",
      },
      {
        question: "Late data arrives from a watch that was offline for a day. What happens to ordering and stats?",
        answer: "Insertion walks from index 0 until it finds a timestamp greater than the new one, so old readings land in the correct sorted position and getStats sees them. That scan is linear, so a big backfill costs quadratic time overall. I would binary search the insertion point and bulk merge a sorted batch. Alerts also fire for old values, which may be wrong, so the rule should ignore readings older than a freshness window.",
        level: "staff",
      },
      {
        question: "Each user has 5 years of heart rate every second. What breaks?",
        answer: "The timeSeries list holds raw Measurement objects in memory, getStats filters the whole list into a new collection, and dedup scans it too. That is gigabytes per user and slow queries under a read lock. I would find window bounds with binary search, stream the fold without the filtered copy, and downsample old data into hourly AggregatedStats. Raw data moves to a time series store keyed by user and type, at the cost of approximate old stats.",
        level: "staff",
      },
      {
        question: "How do you test the dedup and alert rules deterministically?",
        answer: "Timestamps are passed in on each Measurement, so there is no clock to fake. Use the fixed baseTime from Main, record m2 and then m2-dup with the same deviceId and timestamp, and assert getStatsForRange returns count 3. Use a recording AlertCallback to assert exactly one call for the 135 reading. For the race, release two threads with a CountDownLatch, send the same packet from both, and assert count is 1.",
        level: "senior",
      },
      {
        question: "Why shard state in a UserTracker per user instead of one global lock over all measurements?",
        answer: "A global lock would make thousands of unrelated wearables queue behind each other. With one UserTracker per userId, found through ConcurrentHashMap.computeIfAbsent, only writes for the same user contend, and getStats takes a shared read lock. The tradeoff is that a cross user query, such as all users with high heart rate, has no single guarded structure and would need a separate index or a scan across trackers.",
        level: "senior",
      },
    ],
  },
  title: "Health Tracker",
  order: 58,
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
              <li><strong>Time-Series Storage Engine</strong>: Structuring in-memory measurements sorted dynamically by timestamps for fast sliding-window analytics.</li>
              <li><strong>Wearable Duplication Filtering</strong>: Deduplicates identical sensor records by combining the <code>deviceId</code> and <code>timestamp</code> values to prevent sync retry overhead.</li>
              <li><strong>Dynamic Alerting Rules Evaluator</strong>: Inspects incoming user measurements dynamically to immediately trigger notifications on rule breaks.</li>
              <li><strong>Sliding Statistics Aggregation</strong>: Computes min, max, sum, count, and average vitals across custom query ranges.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Continuous Raw Network Sync Protocols</strong>: Omits real-time HTTP transport sockets and cellular connections.</li>
              <li><strong>Physical Data Privacy Encryption Layers</strong>: Skips hardware-level AES-256 block encryption processes and tokenization algorithms.</li>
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
          <p>The service shards state per user: each <code>UserTracker</code> keeps its own timestamp-sorted time series and its own alert rules behind a read-write lock. Measurements flow in, duplicates are dropped, rules fire through a callback, and range queries fold a window into aggregated stats. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Health Tracker  ·  UML Class Diagram
================================================================================================================

                     ┌───────────────────────────────────────────┐
                     │           HealthTrackerService            │
                     ├───────────────────────────────────────────┤
                     │ - userTrackers: Map<String, UserTracker>  │
                     │ - alertCallback: AlertCallback            │
                     ├───────────────────────────────────────────┤
                     │ + recordMeasurement(m)                    │
                     │ + getStatsForRange(user, type, s, e)      │
                     │ + addAlertRule(rule)                      │
                     └─────────────────────┬─────────────────────┘
                                           │ shards per user
                                           ▼
             ┌──────────────────────────────────────────────────────────┐
             │                       UserTracker                        │
             ├──────────────────────────────────────────────────────────┤
             │ - userId: String                                         │
             │ - rwLock: ReentrantReadWriteLock                         │
             │ - timeSeries: Map<VitalType, List<Measurement>>          │
             │ - alertRules: List<AlertRule>                            │
             ├──────────────────────────────────────────────────────────┤
             │ + recordMeasurement(m, cb)  «AHA dedup + sorted insert»  │
             │ + getStats(type, s, e)                                   │
             └─────────────────────────────┬────────────────────────────┘
                                           │
             ┌─────────────────────────────┼─────────────┬──────────────┐
             │ stores sorted               │ evaluates   │ fires        │ produces
             ▼                             ▼             │              ▼
  ┌─────────────────────┐      ┌──────────────────────┐  │   ┌────────────────────┐
  │     Measurement     │      │      AlertRule       │  │   │  AggregatedStats   │
  ├─────────────────────┤      ├──────────────────────┤  │   ├────────────────────┤
  │ - type: VitalType   │      │ - type: VitalType    │  │   │ min, max, average  │
  │ - value: double     │      │ - threshold: double  │  │   │ sum, count         │
  │ - timestamp: long   │      │ - operator: String   │  │   └────────────────────┘
  │ - deviceId: String  │      ├──────────────────────┤  │
  └─────────────────────┘      │ + evaluate(value)    │  │
                               └──────────────────────┘  │
                                                         │
                                                         │
                                                         ▼
                                        ┌─────────────────────────────────┐
                                        │           «interface»           │
                                        │          AlertCallback          │
                                        ├─────────────────────────────────┤
                                        │ + onThresholdBreached(rule, m)  │
                                        └─────────────────────────────────┘

  AHA: late, bursty packets are inserted at their sorted position, so a range query is one filter
  pass over an ordered series. A (deviceId, timestamp) compound key drops retried packets (idempotent
  ingest). Thresholds are checked as each packet lands and reported through the callback.

  Legend:   ──▶ stores/evaluates/fires/produces    rwLock guards each user's series
`} />
          <ul>
            <li><strong>Measurement</strong>: Models the primary vital payload, keeping type, device identifier, timestamp, and raw value.</li>
            <li><strong>Per-user sharding</strong>: Each <code>UserTracker</code> owns its series and rules so one user&rsquo;s write never blocks another&rsquo;s.</li>
            <li><strong>Decoupled alerting</strong>: <code>AlertRule</code> evaluates a threshold and <code>UserTracker</code> reports a breach through <code>AlertCallback</code>, keeping ingestion separate from notification.</li>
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
            <li><strong>Observer Pattern</strong>: <code>UserTracker</code> notifies the <code>AlertCallback</code> listener whenever a rule breaches, which decouples ingestion from notification and paging. The service holds exactly one listener, so this is a lightweight form of the pattern.</li>
            <li><strong>Facade Pattern</strong>: <code>HealthTrackerService</code> gives callers three simple methods and hides the per-user <code>UserTracker</code> lookup and creation behind them.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: <code>Measurement</code>, <code>AlertRule</code> and <code>AggregatedStats</code> are plain data and rule holders. <code>UserTracker</code> owns storage, dedup, alert checks and aggregation for one user, while <code>HealthTrackerService</code> only routes by user.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Sorted Insertion, Dedup & Windowed Aggregation",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A health tracker ingests noisy, out-of-order, sometimes duplicated sensor packets and must still answer fast range queries. Three small decisions at write time make reads cheap.</p>
          <h3>Keep The Series Sorted On Write</h3>
          <p>Wearables sync in bursts and can deliver packets late, so the stream is not naturally ordered. Rather than sorting on every query, the tracker inserts each measurement at its correct position by timestamp, scanning from the front past every entry that is not later (Python uses <code>bisect</code> on the timestamps). Equal timestamps keep their arrival order. The aha moment is paying a small cost once at write time so that every series stays ordered and a range query is a single filter-and-fold pass with no sorting. A binary search would cut the insertion scan to O(log N) comparisons and is listed as an extension.</p>
          <h3>Idempotent Ingestion Through Compound Keys</h3>
          <p>A flaky connection makes a device retry the same packet, which would double-count steps or skew an average. Before inserting, the tracker checks whether a measurement with the same device id and timestamp already exists and drops the retry (the Java demo logs it). This compound-key dedup makes ingestion idempotent, so replays are harmless.</p>
          <h3>Fold A Window Into One Pass</h3>
          <p>A range query filters the series for measurements inside the window and folds them into min, max, sum, and count in a single pass, deriving the average from sum over count. An empty window returns all zeros instead of failing.</p>
          <h3>Evaluate Alerts At The Edge</h3>
          <p>Threshold checks run on the measurement as it lands, not on a later batch, so a dangerous spike fires immediately. Each rule is a simple operator comparison, and a breach calls the registered callback synchronously while the user&apos;s lock is held, so the callback should stay fast.</p>
          <ol>
            <li>Reject the packet if its device id and timestamp already exist.</li>
            <li>Find the sorted insertion index and splice the measurement in.</li>
            <li>Evaluate matching rules and fire callbacks on breach.</li>
            <li>For a query, filter the window and fold it into stats in one pass.</li>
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
          <h3>Vitals Collection & Aggregation Pipelines</h3>
          <ol>
            <li><strong>Sensor Ingestion</strong>:
              <ol type="a">
                <li>Identify target vital types (e.g. Heart Rate, steps, blood pressure) and use that type&apos;s series in the user&apos;s storage.</li>
                <li>Compare <code>deviceId</code> and <code>timestamp</code> to avoid storing duplicated records.</li>
                <li>Find the sorted placement index so the time sequence stays ordered, then insert there.</li>
              </ol>
            </li>
            <li><strong>Alerting Hook</strong>:
              <ol type="a">
                <li>Acquire the active rules list registered for the specific user.</li>
                <li>Verify if the new vital value crosses the defined threshold operator.</li>
                <li>Call the registered callback so the downstream client is warned immediately.</li>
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
            Wearables sync continuously, so many users write at once and retried packets can arrive at the same moment. State is sharded per user, which keeps unrelated users from ever contending.
          </p>
          <ul>
            <li><strong>Java</strong>: The service keeps trackers in a <code>ConcurrentHashMap</code>. Each <code>UserTracker</code> takes its own <code>ReentrantReadWriteLock</code>, with the write lock around dedup, insert and alert checks and the read lock around <code>getStats()</code>. Alert rules live in a <code>CopyOnWriteArrayList</code>, so adding a rule needs no lock.</li>
            <li><strong>Python</strong>: A service lock guards the tracker map, and each tracker uses one <code>RLock</code> for rules, writes and reads, so readers are exclusive too.</li>
            <li><strong>TypeScript</strong>: There is no lock because the runtime is single threaded and the methods never await.</li>
            <li><strong>Deduplication invariant</strong>: The compound-key check and the insert happen under the same lock, so two simultaneous copies of one packet cannot both pass the check.</li>
            <li><strong>Known limitation</strong>: The alert callback runs while the user&apos;s write lock is held, so a slow callback delays that user&apos;s other writes and reads.</li>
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
          <p>Production-ready reference designs illustrating in-memory time-series tracking and alert evaluation in Java, TypeScript, and Python.</p>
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
          <p>A health tracker is a time-series ingestion and alerting engine, so it connects to other streaming, rules, and aggregation designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/49-fraud-detection-rules" className="content-internal-link">Fraud Detection Rules</Link> shares threshold rule evaluation on streaming events.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/42-ad-serving-engine" className="content-internal-link">Ad-Serving Engine</Link> shares high-throughput event ingestion and counters.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/69-user-presence" className="content-internal-link">User Presence System</Link> shares timestamped state tracking with freshness windows.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> reports breach alerts through a callback.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/facade" className="content-internal-link">Facade</Link> hides per-user tracker routing behind the service.</li>
          </ul>
        </div>
      ),
    },
  ],
};
