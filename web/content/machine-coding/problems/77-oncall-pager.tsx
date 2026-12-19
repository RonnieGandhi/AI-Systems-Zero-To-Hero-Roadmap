import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "On-Call Pager / Escalation System";
export const summary = "Design an on-call escalation system that manages alert routing, escalation policies with timeouts, acknowledgment tracking, and rotation schedules.";
export const category = "DevOps";
export const difficulty = 3;
export const keyFocus = "Escalation State Machine";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;

enum AlertStatus {
    FIRING, ACKNOWLEDGED, RESOLVED
}

class Alert {
    private final String alertId;
    private final String serviceId;
    private final String signature;
    private final String title;
    private final long createdAt;
    private final AtomicReference<AlertStatus> status = new AtomicReference<>(AlertStatus.FIRING);
    private volatile int currentLevelIndex = 0;
    private volatile String acknowledgedBy = null;
    private volatile long acknowledgedAt = 0L;

    public Alert(String alertId, String serviceId, String signature, String title) {
        this.alertId = alertId;
        this.serviceId = serviceId;
        this.signature = signature;
        this.title = title;
        this.createdAt = System.currentTimeMillis();
    }

    public String getAlertId() { return alertId; }
    public String getServiceId() { return serviceId; }
    public String getSignature() { return signature; }
    public String getTitle() { return title; }
    public long getCreatedAt() { return createdAt; }
    public AlertStatus getStatus() { return status.get(); }
    public boolean compareAndSetStatus(AlertStatus expect, AlertStatus update) {
        return status.compareAndSet(expect, update);
    }
    public int getCurrentLevelIndex() { return currentLevelIndex; }
    public void incrementLevelIndex() { this.currentLevelIndex++; }
    public String getAcknowledgedBy() { return acknowledgedBy; }
    public void setAcknowledgedBy(String responder) { this.acknowledgedBy = responder; }
    public long getAcknowledgedAt() { return acknowledgedAt; }
    public void setAcknowledgedAt(long timeMs) { this.acknowledgedAt = timeMs; }
}

class EscalationLevel {
    private final int level;
    private final String targetRoleOrTeam; // e.g., "PRIMARY_ONCALL", "SECONDARY_ONCALL", "SRE_TEAM"
    private final int timeoutSeconds;

    public EscalationLevel(int level, String targetRoleOrTeam, int timeoutSeconds) {
        this.level = level;
        this.targetRoleOrTeam = targetRoleOrTeam;
        this.timeoutSeconds = timeoutSeconds;
    }

    public int getLevel() { return level; }
    public String getTargetRoleOrTeam() { return targetRoleOrTeam; }
    public int getTimeoutSeconds() { return timeoutSeconds; }
}

class EscalationPolicy {
    private final String policyId;
    private final String serviceId;
    private final List<EscalationLevel> levels;

    public EscalationPolicy(String policyId, String serviceId, List<EscalationLevel> levels) {
        this.policyId = policyId;
        this.serviceId = serviceId;
        this.levels = new ArrayList<>(levels);
    }

    public String getPolicyId() { return policyId; }
    public String getServiceId() { return serviceId; }
    public List<EscalationLevel> getLevels() { return levels; }
}

class OnCallSchedule {
    private final String scheduleId;
    private final List<String> engineers;
    private final long shiftDurationMs;
    private final long epochStartMs;

    public OnCallSchedule(String scheduleId, List<String> engineers, long shiftDurationMs, long epochStartMs) {
        this.scheduleId = scheduleId;
        this.engineers = new ArrayList<>(engineers);
        this.shiftDurationMs = shiftDurationMs;
        this.epochStartMs = epochStartMs;
    }

    public String resolveOnCall(long timestampMs) {
        if (engineers.isEmpty()) return "UNASSIGNED";
        long timeSinceEpoch = timestampMs - epochStartMs;
        if (timeSinceEpoch < 0) timeSinceEpoch = 0;
        int index = (int) ((timeSinceEpoch / shiftDurationMs) % engineers.size());
        return engineers.get(index);
    }
}

interface NotificationDispatcher {
    void dispatch(String engineerName, String alertId, String message);
}

class ConsoleNotificationDispatcher implements NotificationDispatcher {
    @Override
    public void dispatch(String engineerName, String alertId, String message) {
        System.out.println("PAGE SENT -> Engineer: " + engineerName + " | Alert: " + alertId + " | Message: " + message);
    }
}

class EscalationManager {
    private final ConcurrentHashMap<String, Alert> activeAlerts = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, EscalationPolicy> policies = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, OnCallSchedule> schedules = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, ScheduledFuture<?>> pendingTasks = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Long> lastAlertTimeMap = new ConcurrentHashMap<>(); // serviceId:signature -> timestamp
    private final ScheduledExecutorService scheduler = Executors.newScheduledThreadPool(4);
    private final NotificationDispatcher dispatcher;
    private final long deduplicationWindowMs; // alert suppression window

    public EscalationManager(NotificationDispatcher dispatcher) {
        this(dispatcher, 60000); // 1-minute alert suppression
    }

    public EscalationManager(NotificationDispatcher dispatcher, long deduplicationWindowMs) {
        this.dispatcher = dispatcher;
        this.deduplicationWindowMs = deduplicationWindowMs;
    }

    public int getDedupEntryCount() { return lastAlertTimeMap.size(); }

    public void addPolicy(EscalationPolicy policy) {
        policies.put(policy.getServiceId(), policy);
    }

    public void addSchedule(String role, OnCallSchedule schedule) {
        schedules.put(role, schedule);
    }

    public String triggerAlert(String serviceId, String signature, String title) {
        String dedupKey = serviceId + ":" + signature;
        long now = System.currentTimeMillis();
        
        // Drop entries whose window has passed so the map cannot grow with every signature
        lastAlertTimeMap.values().removeIf(last -> now - last >= deduplicationWindowMs);

        // 1. Deduplication validation check
        // compute() makes check-and-stamp one atomic step, so two racing triggers cannot both pass
        boolean[] suppressed = {false};
        lastAlertTimeMap.compute(dedupKey, (k, last) -> {
            if (last != null && (now - last < deduplicationWindowMs)) {
                suppressed[0] = true;
                return last;
            }
            return now;
        });
        if (suppressed[0]) {
            System.out.println("DEDUPLICATED -> Suppressed redundant alert for service: " + serviceId + " (" + title + ")");
            return null;
        }

        String alertId = UUID.randomUUID().toString();
        Alert alert = new Alert(alertId, serviceId, signature, title);
        activeAlerts.put(alertId, alert);

        System.out.println("ALERT FIRING -> ID: " + alertId + " | Service: " + serviceId + " | Title: " + title);
        
        // Start escalation state machine
        executeEscalationLevel(alertId);
        return alertId;
    }

    private void executeEscalationLevel(String alertId) {
        Alert alert = activeAlerts.get(alertId);
        if (alert == null || alert.getStatus() != AlertStatus.FIRING) return;

        EscalationPolicy policy = policies.get(alert.getServiceId());
        if (policy == null || policy.getLevels().isEmpty()) {
            System.out.println("ERROR -> No escalation policy registered for service: " + alert.getServiceId());
            return;
        }

        int currentLvlIdx = alert.getCurrentLevelIndex();
        if (currentLvlIdx >= policy.getLevels().size()) {
            System.out.println("DEAD LETTER QUEUE -> Alert unacknowledged at all tiers: " + alertId);
            return;
        }

        EscalationLevel level = policy.getLevels().get(currentLvlIdx);
        String responder = level.getTargetRoleOrTeam();

        // Resolve schedule if target role matches on-call rotations
        OnCallSchedule schedule = schedules.get(responder);
        if (schedule != null) {
            responder = schedule.resolveOnCall(System.currentTimeMillis());
        }

        // Notify responder, a failing dispatcher must not stop the escalation chain
        try {
            dispatcher.dispatch(responder, alertId, "Failing Service: " + alert.getServiceId() + " - " + alert.getTitle() + " (Tier: " + (currentLvlIdx + 1) + ")");
        } catch (RuntimeException e) {
            System.out.println("DISPATCH FAILED -> Alert: " + alertId + " | " + e.getMessage());
        }

        // Schedule next tier escalation task if not acknowledged in time
        ScheduledFuture<?> future = scheduler.schedule(() -> {
            alert.incrementLevelIndex();
            executeEscalationLevel(alertId);
        }, level.getTimeoutSeconds(), TimeUnit.SECONDS);

        pendingTasks.put(alertId, future);
    }

    public boolean acknowledgeAlert(String alertId, String responder) {
        Alert alert = activeAlerts.get(alertId);
        if (alert == null) return false;

        // Atomically transitions status to ACKNOWLEDGED
        if (alert.compareAndSetStatus(AlertStatus.FIRING, AlertStatus.ACKNOWLEDGED)) {
            alert.setAcknowledgedBy(responder);
            alert.setAcknowledgedAt(System.currentTimeMillis());

            // Cancel any pending timed escalation tasks
            ScheduledFuture<?> future = pendingTasks.remove(alertId);
            if (future != null) {
                future.cancel(false);
            }

            System.out.println("ALERT ACKNOWLEDGED -> ID: " + alertId + " | Confirmed by: " + responder);
            return true;
        }
        return false;
    }

    public void shutdown() {
        scheduler.shutdown();
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== JAVA ON-CALL PAGER SIMULATION ===");
        ConsoleNotificationDispatcher dispatcher = new ConsoleNotificationDispatcher();
        EscalationManager manager = new EscalationManager(dispatcher);

        List<String> primaryOnCall = Arrays.asList("Alice", "Bob");
        OnCallSchedule primarySchedule = new OnCallSchedule("sched-1", primaryOnCall, 3600000L, System.currentTimeMillis());
        manager.addSchedule("PRIMARY_ONCALL", primarySchedule);

        List<EscalationLevel> levels = Arrays.asList(
            new EscalationLevel(1, "PRIMARY_ONCALL", 2),
            new EscalationLevel(2, "SRE_LEAD", 5)
        );
        EscalationPolicy policy = new EscalationPolicy("policy-1", "service-a", levels);
        manager.addPolicy(policy);

        System.out.println("Triggering alert...");
        String alertId = manager.triggerAlert("service-a", "sig-1", "Disk Space Low");

        Thread.sleep(1000);
        if (alertId != null) {
            manager.acknowledgeAlert(alertId, "Alice");
        }

        System.out.println("\\nTriggering second alert (should escalate to Tier 2)...");
        String secondAlertId = manager.triggerAlert("service-a", "sig-2", "CPU Exhaustion");
        Thread.sleep(3000);

        if (secondAlertId != null) {
            manager.acknowledgeAlert(secondAlertId, "Bob");
        }

        manager.shutdown();

        // A throwing dispatcher must not stop escalation, and expired dedup keys are purged
        NotificationDispatcher flaky = (name, id, msg) -> {
            if (msg.endsWith("(Tier: 1)")) throw new IllegalStateException("pager gateway down");
            System.out.println("Escalated to " + name + " after the tier 1 dispatch failed");
        };
        EscalationManager flakyManager = new EscalationManager(flaky, 200);
        flakyManager.addPolicy(new EscalationPolicy("policy-2", "service-b", Arrays.asList(
            new EscalationLevel(1, "TEAM_A", 1),
            new EscalationLevel(2, "TEAM_B", 5)
        )));
        String flakyId = flakyManager.triggerAlert("service-b", "sig-1", "Queue Backlog");
        Thread.sleep(1500);
        flakyManager.acknowledgeAlert(flakyId, "Carol");
        flakyManager.triggerAlert("service-z", "sig-2", "Unrouted");
        System.out.println("Dedup entries after the window passed: " + flakyManager.getDedupEntryCount());
        flakyManager.shutdown();
        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum AlertStatus {
  FIRING = "FIRING",
  ACKNOWLEDGED = "ACKNOWLEDGED",
  RESOLVED = "RESOLVED"
}

export interface Alert {
  alertId: string;
  serviceId: string;
  signature: string;
  title: string;
  createdAt: number;
  status: AlertStatus;
  currentLevelIndex: number;
  acknowledgedBy?: string;
  acknowledgedAt?: number;
}

export interface EscalationLevel {
  level: number;
  targetRoleOrTeam: string; // e.g. "PRIMARY_ONCALL", "SRE_TEAM"
  timeoutSeconds: number;
}

export interface EscalationPolicy {
  policyId: string;
  serviceId: string;
  levels: EscalationLevel[];
}

export class OnCallSchedule {
  constructor(
    public scheduleId: string,
    public engineers: string[],
    public shiftDurationMs: number,
    public epochStartMs: number
  ) {}

  public resolveOnCall(timestampMs: number): string {
    if (this.engineers.length === 0) return "UNASSIGNED";
    let timeSinceEpoch = timestampMs - this.epochStartMs;
    if (timeSinceEpoch < 0) timeSinceEpoch = 0;
    const index = Math.floor(timeSinceEpoch / this.shiftDurationMs) % this.engineers.length;
    return this.engineers[index];
  }
}

export interface NotificationDispatcher {
  dispatch(engineerName: string, alertId: string, message: string): void;
}

export class ConsoleNotificationDispatcher implements NotificationDispatcher {
  public dispatch(engineerName: string, alertId: string, message: string): void {
    console.log("PAGE SENT -> Engineer: " + engineerName + " | Alert: " + alertId + " | Message: " + message);
  }
}

export class EscalationManager {
  private activeAlerts = new Map<string, Alert>();
  private policies = new Map<string, EscalationPolicy>();
  private schedules = new Map<string, OnCallSchedule>();
  private pendingTasks = new Map<string, any>();
  private lastAlertTimeMap = new Map<string, number>(); // serviceId:signature -> timestamp

  constructor(private dispatcher: NotificationDispatcher, private readonly deduplicationWindowMs = 60000) {}

  public getDedupEntryCount(): number {
    return this.lastAlertTimeMap.size;
  }

  public addPolicy(policy: EscalationPolicy): void {
    this.policies.set(policy.serviceId, policy);
  }

  public addSchedule(role: string, schedule: OnCallSchedule): void {
    this.schedules.set(role, schedule);
  }

  public triggerAlert(serviceId: string, signature: string, title: string): string | null {
    const dedupKey = serviceId + ":" + signature;
    const now = Date.now();

    // Drop entries whose window has passed so the map cannot grow with every signature
    for (const [key, last] of this.lastAlertTimeMap) {
      if (now - last >= this.deduplicationWindowMs) this.lastAlertTimeMap.delete(key);
    }

    const lastTriggered = this.lastAlertTimeMap.get(dedupKey);
    if (lastTriggered && (now - lastTriggered < this.deduplicationWindowMs)) {
      console.log("DEDUPLICATED -> Suppressed redundant alert for service: " + serviceId + " (" + title + ")");
      return null;
    }
    this.lastAlertTimeMap.set(dedupKey, now);

    const alertId = Math.random().toString(36).substring(2, 9);
    const alert: Alert = {
      alertId,
      serviceId,
      signature,
      title,
      createdAt: now,
      status: AlertStatus.FIRING,
      currentLevelIndex: 0
    };

    this.activeAlerts.set(alertId, alert);
    console.log("ALERT FIRING -> ID: " + alertId + " | Service: " + serviceId + " | Title: " + title);

    this.executeEscalationLevel(alertId);
    return alertId;
  }

  private executeEscalationLevel(alertId: string): void {
    const alert = this.activeAlerts.get(alertId);
    if (!alert || alert.status !== AlertStatus.FIRING) return;

    const policy = this.policies.get(alert.serviceId);
    if (!policy || policy.levels.length === 0) {
      console.log("ERROR -> No escalation policy registered for service: " + alert.serviceId);
      return;
    }

    const currentLvlIdx = alert.currentLevelIndex;
    if (currentLvlIdx >= policy.levels.length) {
      console.log("DEAD LETTER QUEUE -> Alert unacknowledged at all tiers: " + alertId);
      return;
    }

    const level = policy.levels[currentLvlIdx];
    let responder = level.targetRoleOrTeam;

    const schedule = this.schedules.get(responder);
    if (schedule) {
      responder = schedule.resolveOnCall(Date.now());
    }

    // A failing dispatcher must not stop the escalation chain
    try {
      this.dispatcher.dispatch(responder, alertId, "Failing Service: " + alert.serviceId + " - " + alert.title + " (Tier: " + (currentLvlIdx + 1) + ")");
    } catch (err) {
      console.log("DISPATCH FAILED -> Alert: " + alertId + " | " + (err as Error).message);
    }

    const timeoutTaskId = setTimeout(() => {
      alert.currentLevelIndex++;
      this.executeEscalationLevel(alertId);
    }, level.timeoutSeconds * 1000);

    this.pendingTasks.set(alertId, timeoutTaskId);
  }

  public acknowledgeAlert(alertId: string, responder: string): boolean {
    const alert = this.activeAlerts.get(alertId);
    if (!alert) return false;

    if (alert.status === AlertStatus.FIRING) {
      alert.status = AlertStatus.ACKNOWLEDGED;
      alert.acknowledgedBy = responder;
      alert.acknowledgedAt = Date.now();

      const timeoutTaskId = this.pendingTasks.get(alertId);
      if (timeoutTaskId) {
        clearTimeout(timeoutTaskId);
        this.pendingTasks.delete(alertId);
      }

      console.log("ALERT ACKNOWLEDGED -> ID: " + alertId + " | Confirmed by: " + responder);
      return true;
    }
    return false;
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS ON-CALL PAGER DEMO ===");
  const dispatcher = new ConsoleNotificationDispatcher();
  const manager = new EscalationManager(dispatcher);

  const primarySchedule = new OnCallSchedule("sched-1", ["Alice", "Bob"], 3600000, Date.now());
  manager.addSchedule("PRIMARY_ONCALL", primarySchedule);

  manager.addPolicy({
    policyId: "policy-1",
    serviceId: "service-a",
    levels: [
      { level: 1, targetRoleOrTeam: "PRIMARY_ONCALL", timeoutSeconds: 2 },
      { level: 2, targetRoleOrTeam: "SRE_LEAD", timeoutSeconds: 5 }
    ]
  });

  console.log("Triggering alert...");
  const alertId = manager.triggerAlert("service-a", "sig-1", "Disk Space Low");

  await new Promise(resolve => setTimeout(resolve, 1000));
  if (alertId) {
    manager.acknowledgeAlert(alertId, "Alice");
  }

  console.log("\\nTriggering second alert...");
  const secondAlertId = manager.triggerAlert("service-a", "sig-2", "CPU Exhaustion");
  await new Promise(resolve => setTimeout(resolve, 3000));

  if (secondAlertId) {
    manager.acknowledgeAlert(secondAlertId, "Bob");
  }

  // A throwing dispatcher must not stop escalation, and expired dedup keys are purged
  const flaky: NotificationDispatcher = {
    dispatch(name: string, _id: string, msg: string): void {
      if (msg.endsWith("(Tier: 1)")) throw new Error("pager gateway down");
      console.log("Escalated to " + name + " after the tier 1 dispatch failed");
    }
  };
  const flakyManager = new EscalationManager(flaky, 200);
  flakyManager.addPolicy({
    policyId: "policy-2",
    serviceId: "service-b",
    levels: [
      { level: 1, targetRoleOrTeam: "TEAM_A", timeoutSeconds: 1 },
      { level: 2, targetRoleOrTeam: "TEAM_B", timeoutSeconds: 5 }
    ]
  });
  const flakyId = flakyManager.triggerAlert("service-b", "sig-1", "Queue Backlog");
  await new Promise(resolve => setTimeout(resolve, 1500));
  if (flakyId) flakyManager.acknowledgeAlert(flakyId, "Carol");
  flakyManager.triggerAlert("service-z", "sig-2", "Unrouted");
  console.log(\`Dedup entries after the window passed: \${flakyManager.getDedupEntryCount()}\`);
  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import uuid
import threading
from enum import Enum
from typing import Dict, List, Set, Optional

class AlertStatus(Enum):
    FIRING = "FIRING"
    ACKNOWLEDGED = "ACKNOWLEDGED"
    RESOLVED = "RESOLVED"

class Alert:
    def __init__(self, alert_id: str, service_id: str, signature: str, title: str):
        self.alert_id = alert_id
        self.service_id = service_id
        self.signature = signature
        self.title = title
        self.created_at = int(time.time() * 1000)
        self.status = AlertStatus.FIRING
        self.current_level_index = 0
        self.acknowledged_by: Optional[str] = None
        self.acknowledged_at: int = 0
        self.lock = threading.Lock()

class EscalationLevel:
    def __init__(self, level: int, target_role_or_team: str, timeout_seconds: int):
        self.level = level
        self.target_role_or_team = target_role_or_team
        self.timeout_seconds = timeout_seconds

class EscalationPolicy:
    def __init__(self, policy_id: str, service_id: str, levels: List[EscalationLevel]):
        self.policy_id = policy_id
        self.service_id = service_id
        self.levels = levels

class OnCallSchedule:
    def __init__(self, schedule_id: str, engineers: List[str], shift_duration_ms: int, epoch_start_ms: int):
        self.schedule_id = schedule_id
        self.engineers = engineers
        self.shift_duration_ms = shift_duration_ms
        self.epoch_start_ms = epoch_start_ms

    def resolve_on_call(self, timestamp_ms: int) -> str:
        if not self.engineers:
            return "UNASSIGNED"
        time_since_epoch = timestamp_ms - self.epoch_start_ms
        if time_since_epoch < 0:
            time_since_epoch = 0
        index = int((time_since_epoch // self.shift_duration_ms) % len(self.engineers))
        return self.engineers[index]

class NotificationDispatcher:
    def dispatch(self, engineer_name: str, alert_id: str, message: str) -> None:
        pass

class ConsoleNotificationDispatcher(NotificationDispatcher):
    def dispatch(self, engineer_name: str, alert_id: str, message: str) -> None:
        print("PAGE SENT -> Engineer: " + engineer_name + " | Alert: " + alert_id + " | Message: " + message)

class EscalationManager:
    def __init__(self, dispatcher: NotificationDispatcher, deduplication_window_ms: int = 60000):
        self.dispatcher = dispatcher
        self.active_alerts: Dict[str, Alert] = {}
        self.policies: Dict[str, EscalationPolicy] = {}
        self.schedules: Dict[str, OnCallSchedule] = {}
        self.pending_tasks: Dict[str, threading.Timer] = {}
        self.last_alert_time_map: Dict[str, int] = {}
        self.deduplication_window_ms = deduplication_window_ms
        self.lock = threading.Lock()

    def get_dedup_entry_count(self) -> int:
        with self.lock:
            return len(self.last_alert_time_map)

    def add_policy(self, policy: EscalationPolicy) -> None:
        with self.lock:
            self.policies[policy.service_id] = policy

    def add_schedule(self, role: str, schedule: OnCallSchedule) -> None:
        with self.lock:
            self.schedules[role] = schedule

    def trigger_alert(self, service_id: str, signature: str, title: str) -> Optional[str]:
        dedup_key = service_id + ":" + signature
        now = int(time.time() * 1000)

        with self.lock:
            # Drop entries whose window has passed so the map cannot grow with every signature
            expired = [k for k, last in self.last_alert_time_map.items() if now - last >= self.deduplication_window_ms]
            for k in expired:
                del self.last_alert_time_map[k]

            last_triggered = self.last_alert_time_map.get(dedup_key)
            if last_triggered and (now - last_triggered < self.deduplication_window_ms):
                print("DEDUPLICATED -> Suppressed redundant alert for service: " + service_id + " (" + title + ")")
                return None
            self.last_alert_time_map[dedup_key] = now

        alert_id = str(uuid.uuid4())
        alert = Alert(alert_id, service_id, signature, title)
        
        with self.lock:
            self.active_alerts[alert_id] = alert
        
        print("ALERT FIRING -> ID: " + alert_id + " | Service: " + service_id + " | Title: " + title)
        self.execute_escalation_level(alert_id)
        return alert_id

    def execute_escalation_level(self, alert_id: str) -> None:
        with self.lock:
            alert = self.active_alerts.get(alert_id)
            if not alert:
                return

        with alert.lock:
            if alert.status != AlertStatus.FIRING:
                return

            policy = self.policies.get(alert.service_id)
            if not policy or not policy.levels:
                print("ERROR -> No escalation policy registered for service: " + alert.service_id)
                return

            current_lvl_idx = alert.current_level_index
            if current_lvl_idx >= len(policy.levels):
                print("DEAD LETTER QUEUE -> Alert unacknowledged at all tiers: " + alert_id)
                return

            level = policy.levels[current_lvl_idx]
            responder = level.target_role_or_team

            schedule = self.schedules.get(responder)
            if schedule:
                responder = schedule.resolve_on_call(int(time.time() * 1000))

            # A failing dispatcher must not stop the escalation chain
            try:
                self.dispatcher.dispatch(responder, alert_id, "Failing Service: " + alert.service_id + " - " + alert.title + " (Tier: " + str(current_lvl_idx + 1) + ")")
            except Exception as exc:
                print("DISPATCH FAILED -> Alert: " + alert_id + " | " + str(exc))

            # Setup scheduled escalation path timer
            def advance_escalation():
                with alert.lock:
                    alert.current_level_index += 1
                self.execute_escalation_level(alert_id)

            timer = threading.Timer(level.timeout_seconds, advance_escalation)
            with self.lock:
                self.pending_tasks[alert_id] = timer
            timer.start()

    def acknowledge_alert(self, alert_id: str, responder: str) -> bool:
        with self.lock:
            alert = self.active_alerts.get(alert_id)
            if not alert:
                return False

        with alert.lock:
            if alert.status == AlertStatus.FIRING:
                alert.status = AlertStatus.ACKNOWLEDGED
                alert.acknowledged_by = responder
                alert.acknowledged_at = int(time.time() * 1000)

                with self.lock:
                    timer = self.pending_tasks.pop(alert_id, None)
                    if timer:
                        timer.cancel()

                print("ALERT ACKNOWLEDGED -> ID: " + alert_id + " | Confirmed by: " + responder)
                return True
        return False

# ─── PYTHON RUNNER / TEST DRIVER ──────────────────────────────────────────────
if __name__ == '__main__':
    print("=== PYTHON ON-CALL PAGER DEMO ===")
    dispatcher = ConsoleNotificationDispatcher()
    manager = EscalationManager(dispatcher)

    primary_schedule = OnCallSchedule("sched-1", ["Alice", "Bob"], 3600000, int(time.time() * 1000))
    manager.add_schedule("PRIMARY_ONCALL", primary_schedule)

    manager.add_policy(EscalationPolicy(
        policy_id="policy-1",
        service_id="service-a",
        levels=[
            EscalationLevel(1, "PRIMARY_ONCALL", 2),
            EscalationLevel(2, "SRE_LEAD", 5)
        ]
    ))

    print("Triggering alert...")
    alert_id = manager.trigger_alert("service-a", "sig-1", "Disk Space Low")

    time.sleep(1)
    if alert_id:
        manager.acknowledge_alert(alert_id, "Alice")

    print("\\nTriggering second alert...")
    second_alert_id = manager.trigger_alert("service-a", "sig-2", "CPU Exhaustion")
    time.sleep(3)

    if second_alert_id:
        manager.acknowledge_alert(second_alert_id, "Bob")

    # A throwing dispatcher must not stop escalation, and expired dedup keys are purged
    class FlakyDispatcher(NotificationDispatcher):
        def dispatch(self, engineer_name: str, alert_id: str, message: str) -> None:
            if message.endswith("(Tier: 1)"):
                raise RuntimeError("pager gateway down")
            print("Escalated to " + engineer_name + " after the tier 1 dispatch failed")

    flaky_manager = EscalationManager(FlakyDispatcher(), 200)
    flaky_manager.add_policy(EscalationPolicy(
        policy_id="policy-2",
        service_id="service-b",
        levels=[
            EscalationLevel(1, "TEAM_A", 1),
            EscalationLevel(2, "TEAM_B", 5)
        ]
    ))
    flaky_id = flaky_manager.trigger_alert("service-b", "sig-1", "Queue Backlog")
    time.sleep(1.5)
    if flaky_id:
        flaky_manager.acknowledge_alert(flaky_id, "Carol")
    flaky_manager.trigger_alert("service-z", "sig-2", "Unrouted")
    print(f"Dedup entries after the window passed: {flaky_manager.get_dedup_entry_count()}")
    print("=== END OF PYTHON DEMO ===")
`;

export const content: ProblemContent = {
  slug: "77-oncall-pager",
  quickCard: {
    kind: "lld",
    entities: [
      "EscalationManager",
      "Alert",
      "AlertStatus",
      "EscalationPolicy",
      "EscalationLevel",
      "OnCallSchedule",
      "NotificationDispatcher",
      "ConsoleNotificationDispatcher",
    ],
    patterns: [
      { pattern: "State", where: "`AlertStatus` moves FIRING to ACKNOWLEDGED by atomic compare-and-set. RESOLVED is declared but never reached." },
      { pattern: "Command", where: "Each escalation step is a scheduled task kept in `pendingTasks` so an acknowledgment can cancel it." },
      { pattern: "Single Responsibility", where: "Rotation math, alert transitions, routing and the `NotificationDispatcher` are isolated from each other." },
    ],
    keyIdea: "Run the policy as a self-rescheduling timer chain, not a blocking loop. Each tier pages its target and schedules one timeout that bumps the tier index and re-enters, so no thread waits per alert. The on-call engineer is computed from elapsed time, never stored.",
    hazard: "An acknowledge landing as the timeout fires, paging the next tier for an answered alert. `compareAndSetStatus(FIRING, ACKNOWLEDGED)` lets one side win. The winner cancels the timer and a late escalation step sees it is not FIRING and exits.",
    extensions: [
      "Holiday or override layer on `OnCallSchedule` that takes priority over the rotation for a given time range.",
      "Real SMS, email and phone gateways as new `NotificationDispatcher` implementations, with retry when delivery fails.",
      "Persist alerts and their pending timers so a restart can rebuild each escalation chain from the stored tier index.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why is escalation a chain of scheduled tasks and not a loop that sleeps for each tier?",
        answer: "A sleeping loop holds one thread per open alert. The scheduler in EscalationManager has only four threads, so four unanswered alerts would block every later page. In the chain, executeEscalationLevel pages the tier, schedules one task and returns, so the thread is free at once. The cost is that state lives in Alert.currentLevelIndex and in pendingTasks instead of on a call stack, so a restart loses it.",
        level: "senior",
      },
      {
        question: "An engineer acknowledges at the same moment the tier timeout fires. What stops a page to the next tier?",
        answer: "Alert.compareAndSetStatus(FIRING, ACKNOWLEDGED) lets only one side win. If the acknowledge wins, it cancels the future from pendingTasks. If the timer task already started, it bumps currentLevelIndex and calls executeEscalationLevel, which checks that status is FIRING first and returns. The gap is a task that passed that check just before the acknowledge. It can send one extra page, but the following timer then exits.",
        level: "senior",
      },
      {
        question: "The dispatcher throws while paging tier two. What happens today and what would you change?",
        answer: "executeEscalationLevel now wraps dispatch in try and catch, logs a DISPATCH FAILED line and still schedules the next tier, so the chain survives. Before this, the executor captured the exception inside the scheduled task and no next timer was created, leaving the alert silently FIRING. What remains is that a failed page counts as sent. A retry with backoff belongs inside the dispatcher implementation, and a persistent failure should page a backup channel instead of waiting for the full tier timeout.",
        level: "senior",
      },
      {
        question: "How would you test the full escalation to the dead letter branch without waiting real seconds?",
        answer: "EscalationManager creates its own scheduled pool and reads System.currentTimeMillis, so tests would have to sleep. I would inject a ScheduledExecutorService and a clock through the constructor. A manual executor that runs tasks on demand lets a test trigger an alert, fire tier one, fire tier two and assert the dead letter line. A recording NotificationDispatcher fake checks who was paged and in what order, and a second test acknowledges before the fire.",
        level: "senior",
      },
      {
        question: "A holiday swap means Bob covers Alice's shift. Where does that change go?",
        answer: "Only in OnCallSchedule, because executeEscalationLevel just calls resolveOnCall with the current time and never knows how the answer was found. I would add an override list of time ranges and engineers that resolveOnCall checks before the modulo math, newest override first. Nothing in EscalationManager changes. The cost is that overrides need validation for overlap, and an alert already paged keeps the engineer who was resolved at page time.",
        level: "senior",
      },
      {
        question: "The same signature fires again after 61 seconds while the first alert is still FIRING. Is that correct, and how would you fix it?",
        answer: "It creates a second alert and pages tier one again, since the dedup check in triggerAlert only looks at lastAlertTimeMap and a 60 second window. Each trigger now purges expired keys, so that map no longer grows forever, though the purge scans every entry. A better key points at the active alert. Map serviceId and signature to the open alertId and suppress while that alert is not RESOLVED. This needs a real resolve transition, because RESOLVED is declared but never reached, and it must free the key on resolve.",
        level: "staff",
      },
      {
        question: "You run three pager instances behind a load balancer and must survive restarts. What breaks and what moves out of memory?",
        answer: "Everything keyed by alertId lives in local maps, so an acknowledge landing on another instance finds nothing, and a restart drops every pending timer. I would store Alert rows with currentLevelIndex and a next escalation time in a shared database. The CAS on status becomes a conditional update on the row. A poller claims due rows with a lease and calls the same executeEscalationLevel logic. Dedup must also move to the store. The cost is polling delay and clock skew between hosts.",
        level: "staff",
      },
    ],
  },
  title: "On-Call Pager / Escalation System",
  order: 77,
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
              <li><strong>Dynamic Shift Rotation Calendars</strong>: Resolves exactly which SRE or on-call engineer is active at a specific timestamp based on shift lengths and schedules.</li>
              <li><strong>Escalation State-Machine Engine</strong>: Steps systematically from Tier 1 up to Tier N based on customizable SLA acknowledgment countdown intervals.</li>
              <li><strong>Atomic Acknowledgment Pipeline</strong>: Thread-safely records responder status and terminates pending escalation tasks.</li>
              <li><strong>Intelligent Suppression Deduplicator</strong>: Throttles identical alert signatures generated in rapid succession to prevent page exhaustion.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Voice Call Integrations</strong>: Simulates notification gateways (SMS/Email/Robocalls) using console dispatch abstractions.</li>
              <li><strong>Complex Holiday Override Sets</strong>: Focuses on clean shift rotation interval mathematics with no override layer.</li>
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
          <p>The manager drives each alert through an escalation state machine, resolving the current on-call engineer from a rotation and scheduling a timeout that advances to the next tier. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
On-Call Pager / Escalation System  ·  UML Class Diagram
================================================================================================================

                      ┌────────────────────────────────────────────────────────┐
                      │                   EscalationManager                    │
                      ├────────────────────────────────────────────────────────┤
                      │ - activeAlerts: Map<String, Alert>                     │
                      │ - policies: Map<String, EscalationPolicy>              │
                      │ - schedules: Map<String, OnCallSchedule>               │
                      │ - pendingTasks: Map<String, ScheduledFuture>           │
                      │ - lastAlertTimeMap: Map<String, Long>                  │
                      │ - scheduler: ScheduledExecutorService                  │
                      │ - dispatcher: NotificationDispatcher                   │
                      │ - deduplicationWindowMs: long                          │
                      ├────────────────────────────────────────────────────────┤
                      │ + triggerAlert(svc, sig, title)  «dedup»               │
                      │ - executeEscalationLevel(id)  «AHA timer chain»        │
                      │ + acknowledgeAlert(id, responder)  «AHA CAS vs timer»  │
                      └────────────────────────────┬───────────────────────────┘
                                                   │
                           ┌───────────────────────┴───────────────────────┬───────────────────────────────────────┬───────────────────────────────────┐
                           │ active alerts                                 │ per-service policy                    │ rotation                          │ notify
                           ▼                                               ▼                                       ▼                                   ▼
  ┌─────────────────────────────────────────────────┐    ┌──────────────────────────────────┐    ┌──────────────────────────────────┐    ┌───────────────────────────┐
  │                      Alert                      │    │         EscalationPolicy         │    │          OnCallSchedule          │    │        «interface»        │
  ├─────────────────────────────────────────────────┤    ├──────────────────────────────────┤    ├──────────────────────────────────┤    │  NotificationDispatcher   │
  │ - alertId, serviceId, signature: String         │    │ - serviceId: String              │    │ - engineers: List<String>        │    ├───────────────────────────┤
  │ - status: AtomicReference<AlertStatus>          │    │ - levels: List<EscalationLevel>  │    │ - shiftDurationMs: long          │    │ + dispatch(eng, id, msg)  │
  │ - currentLevelIndex: int                        │    └─────────────────┬────────────────┘    │ - epochStartMs: long             │    └─────────────△─────────────┘
  │ - acknowledgedBy: String  acknowledgedAt: long  │                      │                     ├──────────────────────────────────┤                  ┊
  └─────────────────────────────────────────────────┘                      │                     │ + resolveOnCall(ts)  «mod math»  │                  ┊
                                                                           │                     └──────────────────────────────────┘       implements ┊
                                                                           │ composition ◆ levels[]                                                    ┊
                                                                           │                                                           ┌───────────────┴───────────────┐
                                                                           ▼                                                           │ ConsoleNotificationDispatcher │
                                                            ┌─────────────────────────────┐                                            ├───────────────────────────────┤
                                                            │       EscalationLevel       │                                            │ + dispatch(...)               │
                                                            ├─────────────────────────────┤                                            └───────────────────────────────┘
                                                            │ - level: int                │
                                                            │ - targetRoleOrTeam: String  │
                                                            │ - timeoutSeconds: int       │
                                                            └─────────────────────────────┘

  Escalation chain: tier pages target ─timeout─▶ advance index ─re-enter─▶ next tier (self-rescheduling)

  AHA: the policy runs as a TIMER CHAIN, not a blocking loop -- each tier schedules ONE timeout that re-enters
  and bumps the index. Ack-vs-timeout race is settled by an ATOMIC compareAndSet(FIRING->ACKNOWLEDGED): the winner
  cancels the timer; if the timer already fired, the escalation step sees status != FIRING and bails. Exactly one wins.

  Legend:   ──▶ association    ◆── composition    △ implements    «interface» dispatcher    CAS = atomic transition
`} />
          <ul>
            <li><strong>Alert</strong>: Carries the atomic status and the current tier index, which together drive the escalation machine.</li>
            <li><strong>EscalationPolicy</strong>: An ordered list of tiers, each naming a target role and an acknowledgment timeout.</li>
            <li><strong>OnCallSchedule</strong>: Resolves which engineer is on call via modular arithmetic over elapsed shift time.</li>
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
            <li><strong>State Pattern</strong>: Tracks each alert through an <code>AlertStatus</code> enum, where only the FIRING to ACKNOWLEDGED transition is implemented and RESOLVED is declared for later use.</li>
            <li><strong>Command Pattern (Scheduled SLA Jobs)</strong>: Encapsulates each pending escalation step as a scheduled runnable that is kept in <code>pendingTasks</code> so an acknowledgment can cancel it.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: Clearly isolates timeline calculation, alert state transitions, routing logic, and notification dispatcher.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Timer-Driven Escalation & Atomic Acknowledgment",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>An escalation engine is a race against the clock: page someone, wait, and move up a tier if no one answers. Getting the acknowledge-versus-timeout race right is the crux.</p>
          <h3>Escalation As A Timer Chain</h3>
          <p>Each tier pages its target and schedules a single delayed task for its timeout. If that task fires, it increments the tier index and re-enters the same routine, which pages the next tier and schedules the next timer. The aha moment is that the whole policy executes as a self-rescheduling chain rather than a long running loop, so the system holds no blocking thread per alert and simply reacts when a timer expires or an acknowledgment arrives.</p>
          <h3>The Acknowledge Versus Escalate Race</h3>
          <p>An engineer may acknowledge at the exact instant the timeout fires. Without care the alert could both be acknowledged and escalate to the next tier. The fix is an atomic compare-and-set on the status: only the actor that flips firing to acknowledged wins. The winner cancels the pending timer, and if the timer already fired, the escalation step first checks the status and bails because it is no longer firing. Exactly one outcome happens.</p>
          <h3>Rotation And Deduplication</h3>
          <p>The on-call engineer is computed, not stored, by dividing elapsed time by shift length and indexing the roster modulo its size, so rotations need no per-shift records. A short dedup window keyed on service and signature suppresses repeated pages for the same root cause, preventing alert storms.</p>
          <ol>
            <li>Page the current tier and schedule one timeout task.</li>
            <li>On timeout, advance the tier and repeat the routine.</li>
            <li>On acknowledge, atomically flip status and cancel the timer.</li>
            <li>Resolve on-call by modular time math and dedup by signature.</li>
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
          <h3>Escalation Workflows & Deduplication</h3>
          <ol>
            <li><strong>Alert Deduplication</strong>:
              <ol type="a">
                <li>Upon ingestion, combine <code>{"serviceId:signature"}</code> to evaluate recent history.</li>
                <li>Purge keys older than the window. If the signature was received within the 1-minute window, discard it. Otherwise, initialize a fresh escalation.</li>
              </ol>
            </li>
            <li><strong>State Escalation Steps</strong>:
              <ol type="a">
                <li>Check policy parameters to extract levels and resolve targets.</li>
                <li>Translate roles to engineers: <code>{"index = floor(timeSinceEpoch / shiftMs) % listLength"}</code>.</li>
                <li>Dispatch the notification page, catching any dispatcher failure, and schedule the next escalation tier timer.</li>
              </ol>
            </li>
            <li><strong>Active Acknowledgments</strong>:
              <ol type="a">
                <li>The engineer submits an acknowledgment request.</li>
                <li>Atomically switch alert status to <code>ACKNOWLEDGED</code> and clear the scheduled escalation task.</li>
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
          <p>The risky moment is an engineer acknowledging an alert just as its escalation timer fires, and each blueprint settles it differently.</p>
          <ul>
            <li><strong>Atomic CAS Transition</strong>: In Java, <code>compareAndSetStatus(FIRING, ACKNOWLEDGED)</code> lets exactly one caller win. The winner cancels the pending future, and a timer step that already started re-checks the status and exits because it is no longer FIRING.</li>
            <li><strong>Atomic Dedup</strong>: Java uses <code>compute()</code> on <code>lastAlertTimeMap</code> so the window check and the timestamp write are one step, which stops two simultaneous triggers from both paging.</li>
            <li><strong>Per-Alert Lock In Python</strong>: Each alert has its own lock that covers the status check, the page and the timer creation, and the manager lock is always taken after it, so the two locks cannot deadlock.</li>
            <li><strong>TypeScript</strong>: The single-threaded event loop makes each handler atomic, so a plain status check is enough and <code>clearTimeout</code> cancels the pending step.</li>
            <li><strong>Known Limit</strong>: In Java a late step can page the next tier in the instant between its status check and the acknowledgment. The following timer then exits on the status check, so no further pages go out.</li>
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
          <p>Production reference implementations demonstrating calendar rotations, scheduled SLAs, and alert deduplication in Java, TypeScript, and Python.</p>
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
          <p>An on-call pager is a timer-driven state machine with scheduling, so it connects to other scheduling and alerting designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/04-meeting-scheduler" className="content-internal-link">Meeting Scheduler</Link> shares time-window and rotation reasoning.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/75-metrics-aggregator" className="content-internal-link">Metrics Aggregator</Link> produces the signals that fire these alerts.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/63-distributed-lock" className="content-internal-link">Distributed Lock</Link> shares lease timeouts and atomic transitions.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/state" className="content-internal-link">State</Link> models the firing to acknowledged transition.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/command" className="content-internal-link">Command</Link> encapsulates each scheduled escalation step.</li>
          </ul>
        </div>
      ),
    },
  ],
};
