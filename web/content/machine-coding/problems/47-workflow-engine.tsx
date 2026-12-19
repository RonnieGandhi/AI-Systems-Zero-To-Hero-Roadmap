import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Workflow Engine";
export const summary = "Design a workflow execution engine that runs directed acyclic graphs (DAGs) of tasks, supports parallel branches, handles step failures with retry/compensation, and provides execution status visibility.";
export const category = "Infrastructure";
export const difficulty = 4;
export const keyFocus = "DAG Execution, Callback";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.locks.ReentrantLock;

enum StepStatus { PENDING, RUNNING, COMPLETED, FAILED, COMPENSATED }

// Abstract class defining execution, retry counts, and Saga rollback action
abstract class Step {
    private final String id;
    private final int maxRetries;

    public Step(String id, int maxRetries) {
        this.id = id;
        this.maxRetries = maxRetries;
    }

    public String getId() { return id; }
    public int getMaxRetries() { return maxRetries; }

    public abstract boolean execute(Map<String, Object> context) throws Exception;
    public abstract void compensate(Map<String, Object> context);
}

// A concrete implementation of a BaseStep with a mock execution function
class PaymentStep extends Step {
    private final boolean shouldFail;

    public PaymentStep(String id, int maxRetries, boolean shouldFail) {
        super(id, maxRetries);
        this.shouldFail = shouldFail;
    }

    @Override
    public boolean execute(Map<String, Object> context) throws Exception {
        System.out.println("[STEP] Executing PaymentStep: " + getId());
        if (shouldFail) {
            throw new RuntimeException("Payment processor unavailable.");
        }
        context.put("payment.txId", "TX-" + UUID.randomUUID().toString().substring(0, 8));
        return true;
    }

    @Override
    public void compensate(Map<String, Object> context) {
        System.out.println("[COMPENSATION] Refunding transaction via PaymentStep: " + getId() + 
            " | TxId: " + context.get("payment.txId"));
    }
}

class InventoryStep extends Step {
    private final boolean shouldFail;

    public InventoryStep(String id, int maxRetries, boolean shouldFail) {
        super(id, maxRetries);
        this.shouldFail = shouldFail;
    }

    @Override
    public boolean execute(Map<String, Object> context) throws Exception {
        System.out.println("[STEP] Executing InventoryStep: " + getId());
        if (shouldFail) {
            throw new RuntimeException("Inventory item out of stock.");
        }
        context.put("inventory.reserved", true);
        return true;
    }

    @Override
    public void compensate(Map<String, Object> context) {
        System.out.println("[COMPENSATION] Releasing inventory reservations in InventoryStep: " + getId());
    }
}

class OrderStep extends Step {
    public OrderStep(String id, int maxRetries) {
        super(id, maxRetries);
    }

    @Override
    public boolean execute(Map<String, Object> context) {
        System.out.println("[STEP] Executing OrderStep: " + getId());
        context.put("order.registered", true);
        return true;
    }

    @Override
    public void compensate(Map<String, Object> context) {
        System.out.println("[COMPENSATION] Deleting order registration from OrderStep: " + getId());
    }
}

class ShipmentStep extends Step {
    public ShipmentStep(String id, int maxRetries) {
        super(id, maxRetries);
    }

    @Override
    public boolean execute(Map<String, Object> context) {
        System.out.println("[STEP] Executing ShipmentStep: " + getId());
        context.put("shipment.carrier", "FedEx");
        return true;
    }

    @Override
    public void compensate(Map<String, Object> context) {
        System.out.println("[COMPENSATION] Canceling shipment request via ShipmentStep: " + getId());
    }
}

// A step that takes a while, so it can finish after a sibling has already failed
class DelayedStep extends Step {
    private final long delayMs;

    public DelayedStep(String id, int maxRetries, long delayMs) {
        super(id, maxRetries);
        this.delayMs = delayMs;
    }

    @Override
    public boolean execute(Map<String, Object> context) throws Exception {
        System.out.println("[STEP] Executing DelayedStep: " + getId() + " (" + delayMs + " ms)");
        Thread.sleep(delayMs);
        context.put("delayed." + getId(), true);
        return true;
    }

    @Override
    public void compensate(Map<String, Object> context) {
        System.out.println("[COMPENSATION] Undoing slow work from DelayedStep: " + getId());
    }
}

// Global parallel execution manager
class DAGScheduler {
    private final Map<String, Step> steps = new ConcurrentHashMap<>();
    private final Map<String, List<String>> adjList = new ConcurrentHashMap<>();
    private final Map<String, List<String>> reverseAdjList = new ConcurrentHashMap<>();
    private final Map<String, AtomicInteger> inDegree = new ConcurrentHashMap<>();
    private final List<String> completedSteps = new CopyOnWriteArrayList<>();
    private final Map<String, StepStatus> stepStatus = new ConcurrentHashMap<>();
    
    private final ExecutorService executor = Executors.newFixedThreadPool(4);
    private final ReentrantLock schedulerLock = new ReentrantLock();
    private volatile boolean workflowFailed = false;

    public void addStep(Step step) {
        steps.put(step.getId(), step);
        inDegree.putIfAbsent(step.getId(), new AtomicInteger(0));
        stepStatus.put(step.getId(), StepStatus.PENDING);
    }

    public void addDependency(String parentId, String childId) {
        adjList.computeIfAbsent(parentId, k -> new CopyOnWriteArrayList<>()).add(childId);
        reverseAdjList.computeIfAbsent(childId, k -> new CopyOnWriteArrayList<>()).add(parentId);
        inDegree.computeIfAbsent(childId, k -> new AtomicInteger(0)).incrementAndGet();
    }

    // Kahn's algorithm on a copy of the in-degrees. Steps that never reach zero are stuck behind a cycle.
    private void validateAcyclic() {
        Map<String, Integer> remaining = new HashMap<>();
        for (Map.Entry<String, AtomicInteger> e : inDegree.entrySet()) {
            remaining.put(e.getKey(), e.getValue().get());
        }
        Deque<String> ready = new ArrayDeque<>();
        for (Map.Entry<String, Integer> e : remaining.entrySet()) {
            if (e.getValue() == 0) ready.add(e.getKey());
        }
        int visited = 0;
        while (!ready.isEmpty()) {
            String id = ready.poll();
            visited++;
            for (String child : adjList.getOrDefault(id, Collections.emptyList())) {
                if (remaining.merge(child, -1, Integer::sum) == 0) ready.add(child);
            }
        }
        if (visited < remaining.size()) {
            List<String> stuck = new ArrayList<>();
            for (Map.Entry<String, Integer> e : remaining.entrySet()) {
                if (e.getValue() > 0) stuck.add(e.getKey());
            }
            Collections.sort(stuck);
            throw new IllegalStateException("Dependency cycle detected, steps blocked: " + stuck);
        }
    }

    public boolean executeWorkflow() {
        validateAcyclic();
        System.out.println("=== Starting Workflow DAG Execution ===");
        Map<String, Object> context = new ConcurrentHashMap<>();
        
        // Find roots (in-degree == 0)
        List<String> roots = new ArrayList<>();
        for (String id : steps.keySet()) {
            if (inDegree.get(id).get() == 0) {
                roots.add(id);
            }
        }

        CountDownLatch latch = new CountDownLatch(steps.size());

        for (String root : roots) {
            submitStep(root, context, latch);
        }

        try {
            // Wait for completion. A timeout means some step never finished, so it counts as a failure.
            if (!latch.await(10, TimeUnit.SECONDS)) {
                System.out.println("Workflow timed out before every step finished.");
                workflowFailed = true;
            }
        } catch (InterruptedException e) {
            System.out.println("Workflow execution timed out or was interrupted.");
            workflowFailed = true;
        }

        // Let in-flight steps settle first. A step that finishes after the failure is still
        // recorded in completedSteps, so it is compensated with the rest.
        executor.shutdown();
        try {
            executor.awaitTermination(10, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            workflowFailed = true;
            Thread.currentThread().interrupt();
        }

        if (workflowFailed) {
            System.out.println("\\n[SAGA TRIGGERED] Workflow failed. Executing Compensation rollback...");
            // Every step that completed successfully, late ones included, in reverse completion order
            for (int i = completedSteps.size() - 1; i >= 0; i--) {
                String stepId = completedSteps.get(i);
                Step step = steps.get(stepId);
                try {
                    step.compensate(context);
                    stepStatus.put(stepId, StepStatus.COMPENSATED);
                } catch (Exception e) {
                    System.out.println("Compensation failed for step: " + stepId);
                }
            }
            return false;
        } else {
            System.out.println("\\n[SUCCESS] Workflow execution succeeded perfectly!");
            return true;
        }
    }

    private void submitStep(String stepId, Map<String, Object> context, CountDownLatch latch) {
        executor.submit(() -> {
            Step step = steps.get(stepId);
            stepStatus.put(stepId, StepStatus.RUNNING);

            boolean success = false;
            int attempts = 0;
            
            while (attempts <= step.getMaxRetries() && !workflowFailed) {
                attempts++;
                try {
                    success = step.execute(context);
                    if (success) break;
                } catch (Exception e) {
                    System.out.println("  [RETRY] Step " + stepId + " failed attempt " + attempts + ": " + e.getMessage());
                }
            }

            schedulerLock.lock();
            try {
                if (success) {
                    // A successful step is always recorded, even if the workflow failed meanwhile
                    stepStatus.put(stepId, StepStatus.COMPLETED);
                    completedSteps.add(stepId);
                    if (workflowFailed) {
                        System.out.println("  [LATE] Step " + stepId + " finished after the failure and will be compensated.");
                    } else {
                        latch.countDown();
                        // Downstream steps are released only while the workflow is healthy
                        List<String> children = adjList.get(stepId);
                        if (children != null) {
                            for (String child : children) {
                                if (inDegree.get(child).decrementAndGet() == 0) {
                                    submitStep(child, context, latch);
                                }
                            }
                        }
                    }
                } else if (!workflowFailed) {
                    workflowFailed = true;
                    stepStatus.put(stepId, StepStatus.FAILED);
                    System.out.println("[FAILED] Step " + stepId + " permanently failed. Canceling running branches.");
                    // Force latch reduction to unblock main thread
                    long remainingCount = latch.getCount();
                    for (int i = 0; i < remainingCount; i++) {
                        latch.countDown();
                    }
                }
            } finally {
                schedulerLock.unlock();
            }
        });
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("--- Scenario 1: Successful DAG execution ---");
        DAGScheduler successScheduler = new DAGScheduler();
        
        Step order = new OrderStep("order", 1);
        Step payment = new PaymentStep("payment", 2, false);
        Step inventory = new InventoryStep("inventory", 1, false);
        Step shipment = new ShipmentStep("shipment", 1);

        successScheduler.addStep(order);
        successScheduler.addStep(payment);
        successScheduler.addStep(inventory);
        successScheduler.addStep(shipment);

        // Define Dependency Graph: order -> payment & inventory (parallel) -> shipment
        successScheduler.addDependency("order", "payment");
        successScheduler.addDependency("order", "inventory");
        successScheduler.addDependency("payment", "shipment");
        successScheduler.addDependency("inventory", "shipment");

        successScheduler.executeWorkflow();

        System.out.println("\\n--- Scenario 2: Failed DAG execution with Saga compensation rollback ---");
        DAGScheduler failureScheduler = new DAGScheduler();
        
        Step orderFail = new OrderStep("order", 1);
        Step paymentFail = new PaymentStep("payment", 2, false);
        // Inventory step configured to FAIL
        Step inventoryFail = new InventoryStep("inventory", 2, true); 
        Step shipmentFail = new ShipmentStep("shipment", 1);

        failureScheduler.addStep(orderFail);
        failureScheduler.addStep(paymentFail);
        failureScheduler.addStep(inventoryFail);
        failureScheduler.addStep(shipmentFail);

        failureScheduler.addDependency("order", "payment");
        failureScheduler.addDependency("order", "inventory");
        failureScheduler.addDependency("payment", "shipment");
        failureScheduler.addDependency("inventory", "shipment");

        failureScheduler.executeWorkflow();

        System.out.println("\\n--- Scenario 3: A slow step finishes after a sibling failed and is still compensated ---");
        DAGScheduler lateScheduler = new DAGScheduler();
        lateScheduler.addStep(new OrderStep("order", 1));
        lateScheduler.addStep(new DelayedStep("slow-label", 0, 400));
        lateScheduler.addStep(new InventoryStep("inventory", 0, true));
        lateScheduler.addDependency("order", "slow-label");
        lateScheduler.addDependency("order", "inventory");
        boolean lateResult = lateScheduler.executeWorkflow();
        System.out.println("Scenario 3 workflow result: " + lateResult);

        System.out.println("\\n--- Scenario 4: A dependency cycle is rejected before any step runs ---");
        DAGScheduler cycleScheduler = new DAGScheduler();
        cycleScheduler.addStep(new OrderStep("order", 0));
        cycleScheduler.addStep(new OrderStep("a", 0));
        cycleScheduler.addStep(new OrderStep("b", 0));
        cycleScheduler.addDependency("order", "a");
        cycleScheduler.addDependency("a", "b");
        cycleScheduler.addDependency("b", "a");
        try {
            cycleScheduler.executeWorkflow();
        } catch (IllegalStateException e) {
            System.out.println("Scenario 4 rejected: " + e.getMessage());
        }
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum StepStatus { PENDING = "PENDING", RUNNING = "RUNNING", COMPLETED = "COMPLETED", FAILED = "FAILED", COMPENSATED = "COMPENSATED" }

export abstract class Step {
  constructor(
    public readonly id: string,
    public readonly maxRetries: number
  ) {}

  public abstract execute(context: Map<string, any>): Promise<boolean>;
  public abstract compensate(context: Map<string, any>): Promise<void>;
}

export class OrderStep extends Step {
  public async execute(context: Map<string, any>): Promise<boolean> {
    console.log(\`[STEP] Executing OrderStep: \${this.id}\`);
    context.set("order.registered", true);
    return true;
  }
  public async compensate(context: Map<string, any>): Promise<void> {
    console.log(\`[COMPENSATION] Deleting order registration from OrderStep: \${this.id}\`);
  }
}

export class PaymentStep extends Step {
  constructor(id: string, maxRetries: number, private readonly shouldFail: boolean) {
    super(id, maxRetries);
  }

  public async execute(context: Map<string, any>): Promise<boolean> {
    console.log(\`[STEP] Executing PaymentStep: \${this.id}\`);
    if (this.shouldFail) {
      throw new Error("Payment processor unavailable.");
    }
    context.set("payment.txId", "TX-TS-1002");
    return true;
  }
  public async compensate(context: Map<string, any>): Promise<void> {
    console.log(\`[COMPENSATION] Refunding transaction \${context.get("payment.txId")} via PaymentStep: \${this.id}\`);
  }
}

export class InventoryStep extends Step {
  constructor(id: string, maxRetries: number, private readonly shouldFail: boolean) {
    super(id, maxRetries);
  }

  public async execute(context: Map<string, any>): Promise<boolean> {
    console.log(\`[STEP] Executing InventoryStep: \${this.id}\`);
    if (this.shouldFail) {
      throw new Error("Inventory item out of stock.");
    }
    context.set("inventory.reserved", true);
    return true;
  }
  public async compensate(context: Map<string, any>): Promise<void> {
    console.log(\`[COMPENSATION] Releasing inventory reservations in InventoryStep: \${this.id}\`);
  }
}

export class ShipmentStep extends Step {
  public async execute(context: Map<string, any>): Promise<boolean> {
    console.log(\`[STEP] Executing ShipmentStep: \${this.id}\`);
    context.set("shipment.carrier", "FedEx");
    return true;
  }
  public async compensate(context: Map<string, any>): Promise<void> {
    console.log(\`[COMPENSATION] Canceling shipment request via ShipmentStep: \${this.id}\`);
  }
}

// A step that takes a while, so it can finish after a sibling has already failed
export class DelayedStep extends Step {
  constructor(id: string, maxRetries: number, private readonly delayMs: number) {
    super(id, maxRetries);
  }

  public async execute(context: Map<string, any>): Promise<boolean> {
    console.log(\`[STEP] Executing DelayedStep: \${this.id} (\${this.delayMs} ms)\`);
    await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    context.set("delayed." + this.id, true);
    return true;
  }
  public async compensate(context: Map<string, any>): Promise<void> {
    console.log(\`[COMPENSATION] Undoing slow work from DelayedStep: \${this.id}\`);
  }
}

export class DAGScheduler {
  private readonly steps = new Map<string, Step>();
  private readonly adjList = new Map<string, string[]>();
  private readonly inDegree = new Map<string, number>();
  private readonly completedSteps: string[] = [];
  private readonly stepStatus = new Map<string, StepStatus>();
  private workflowFailed = false;

  public addStep(step: Step): void {
    this.steps.set(step.id, step);
    this.inDegree.set(step.id, 0);
    this.stepStatus.set(step.id, StepStatus.PENDING);
  }

  public addDependency(parentId: string, childId: string): void {
    if (!this.adjList.has(parentId)) {
      this.adjList.set(parentId, []);
    }
    this.adjList.get(parentId)!.push(childId);
    this.inDegree.set(childId, (this.inDegree.get(childId) || 0) + 1);
  }

  // Kahn's algorithm on a copy of the in-degrees. Steps that never reach zero are stuck behind a cycle.
  private validateAcyclic(): void {
    const remaining = new Map(this.inDegree);
    const ready: string[] = [];
    remaining.forEach((deg, id) => {
      if (deg === 0) ready.push(id);
    });
    let visited = 0;
    while (ready.length > 0) {
      const id = ready.shift()!;
      visited++;
      for (const child of this.adjList.get(id) || []) {
        const left = remaining.get(child)! - 1;
        remaining.set(child, left);
        if (left === 0) ready.push(child);
      }
    }
    if (visited < remaining.size) {
      const stuck = [...remaining.entries()].filter(([, deg]) => deg > 0).map(([id]) => id).sort();
      throw new Error(\`Dependency cycle detected, steps blocked: [\${stuck.join(", ")}]\`);
    }
  }

  public async executeWorkflow(): Promise<boolean> {
    this.validateAcyclic();
    console.log("=== Starting TS Workflow DAG Execution ===");
    const context = new Map<string, any>();
    
    // Find all roots
    const roots: string[] = [];
    for (const [id, deg] of this.inDegree.entries()) {
      if (deg === 0) roots.push(id);
    }

    const pendingExecutionPromises = roots.map(root => this.executeNode(root, context));
    await Promise.all(pendingExecutionPromises);

    if (this.workflowFailed) {
      console.log("\\n[SAGA TRIGGERED] Workflow failed. Executing compensation rollback...");
      // Every step that completed successfully, late ones included, in reverse completion order
      for (let i = this.completedSteps.length - 1; i >= 0; i--) {
        const stepId = this.completedSteps[i];
        const step = this.steps.get(stepId)!;
        await step.compensate(context);
        this.stepStatus.set(stepId, StepStatus.COMPENSATED);
      }
      return false;
    } else {
      console.log("\\n[SUCCESS] Workflow completed successfully!");
      return true;
    }
  }

  private async executeNode(stepId: string, context: Map<string, any>): Promise<void> {
    if (this.workflowFailed) return;

    const step = this.steps.get(stepId)!;
    this.stepStatus.set(stepId, StepStatus.RUNNING);

    let success = false;
    let attempts = 0;

    while (attempts <= step.maxRetries && !this.workflowFailed) {
      attempts++;
      try {
        success = await step.execute(context);
        if (success) break;
      } catch (err: any) {
        console.log(\`  [RETRY] Step \${stepId} failed attempt \${attempts}: \${err.message}\`);
      }
    }

    if (success) {
      // A successful step is always recorded, even if the workflow failed meanwhile
      this.stepStatus.set(stepId, StepStatus.COMPLETED);
      this.completedSteps.push(stepId);
      if (this.workflowFailed) {
        console.log(\`  [LATE] Step \${stepId} finished after the failure and will be compensated.\`);
        return;
      }

      const children = this.adjList.get(stepId) || [];
      const childPromises: Promise<void>[] = [];
      
      for (const child of children) {
        const remaining = this.inDegree.get(child)! - 1;
        this.inDegree.set(child, remaining);
        if (remaining === 0) {
          childPromises.push(this.executeNode(child, context));
        }
      }
      await Promise.all(childPromises);
    } else if (!this.workflowFailed) {
      this.workflowFailed = true;
      this.stepStatus.set(stepId, StepStatus.FAILED);
      console.log(\`[FAILED] Step \${stepId} failed permanently.\`);
    }
  }
}

// ─── DEMO DRIVER (directly executable) ───────────────────────────────────────
function buildScheduler(inventoryFails: boolean): DAGScheduler {
  const scheduler = new DAGScheduler();
  scheduler.addStep(new OrderStep("order", 1));
  scheduler.addStep(new PaymentStep("payment", 2, false));
  scheduler.addStep(new InventoryStep("inventory", 2, inventoryFails));
  scheduler.addStep(new ShipmentStep("shipment", 1));

  scheduler.addDependency("order", "payment");
  scheduler.addDependency("order", "inventory");
  scheduler.addDependency("payment", "shipment");
  scheduler.addDependency("inventory", "shipment");
  return scheduler;
}

export async function runDriver(): Promise<void> {
  console.log("--- Scenario 1: Successful DAG execution ---");
  await buildScheduler(false).executeWorkflow();

  console.log("\\n--- Scenario 2: Failed DAG execution with Saga compensation rollback ---");
  await buildScheduler(true).executeWorkflow();

  console.log("\\n--- Scenario 3: A slow step finishes after a sibling failed and is still compensated ---");
  const late = new DAGScheduler();
  late.addStep(new OrderStep("order", 1));
  late.addStep(new DelayedStep("slow-label", 0, 400));
  late.addStep(new InventoryStep("inventory", 0, true));
  late.addDependency("order", "slow-label");
  late.addDependency("order", "inventory");
  const lateResult = await late.executeWorkflow();
  console.log("Scenario 3 workflow result:", lateResult);

  console.log("\\n--- Scenario 4: A dependency cycle is rejected before any step runs ---");
  const cyclic = new DAGScheduler();
  cyclic.addStep(new OrderStep("order", 0));
  cyclic.addStep(new OrderStep("a", 0));
  cyclic.addStep(new OrderStep("b", 0));
  cyclic.addDependency("order", "a");
  cyclic.addDependency("a", "b");
  cyclic.addDependency("b", "a");
  try {
    await cyclic.executeWorkflow();
  } catch (e: any) {
    console.log("Scenario 4 rejected: " + e.message);
  }
}

runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import List, Dict, Set

class StepStatus:
    PENDING = "PENDING"
    RUNNING = "RUNNING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    COMPENSATED = "COMPENSATED"

class Step:
    def __init__(self, step_id: str, max_retries: int):
        self.id = step_id
        self.max_retries = max_retries

    def execute(self, context: dict) -> bool:
        pass

    def compensate(self, context: dict):
        pass

class OrderStep(Step):
    def execute(self, context: dict) -> bool:
        print(f"[STEP] Executing OrderStep: {self.id}")
        context["order.registered"] = True
        return True

    def compensate(self, context: dict):
        print(f"[COMPENSATION] Deleting order registration from OrderStep: {self.id}")

class PaymentStep(Step):
    def __init__(self, step_id: str, max_retries: int, should_fail: bool):
        super().__init__(step_id, max_retries)
        self.should_fail = should_fail

    def execute(self, context: dict) -> bool:
        print(f"[STEP] Executing PaymentStep: {self.id}")
        if self.should_fail:
            raise RuntimeError("Payment gateway timeout.")
        context["payment.txId"] = "TX-PY-202"
        return True

    def compensate(self, context: dict):
        print(f"[COMPENSATION] Refunding transaction {context.get('payment.txId')} via PaymentStep: {self.id}")

class InventoryStep(Step):
    def __init__(self, step_id: str, max_retries: int, should_fail: bool):
        super().__init__(step_id, max_retries)
        self.should_fail = should_fail

    def execute(self, context: dict) -> bool:
        print(f"[STEP] Executing InventoryStep: {self.id}")
        if self.should_fail:
            raise RuntimeError("Inventory reserve error.")
        context["inventory.reserved"] = True
        return True

    def compensate(self, context: dict):
        print(f"[COMPENSATION] Releasing inventory reservations in InventoryStep: {self.id}")

class ShipmentStep(Step):
    def execute(self, context: dict) -> bool:
        print(f"[STEP] Executing ShipmentStep: {self.id}")
        context["shipment.carrier"] = "FedEx"
        return True

    def compensate(self, context: dict):
        print(f"[COMPENSATION] Canceling shipment request via ShipmentStep: {self.id}")

class DelayedStep(Step):
    """A step that takes a while, so it can finish after a sibling has already failed."""
    def __init__(self, step_id: str, max_retries: int, delay_ms: int):
        super().__init__(step_id, max_retries)
        self.delay_ms = delay_ms

    def execute(self, context: dict) -> bool:
        print(f"[STEP] Executing DelayedStep: {self.id} ({self.delay_ms} ms)")
        time.sleep(self.delay_ms / 1000)
        context["delayed." + self.id] = True
        return True

    def compensate(self, context: dict):
        print(f"[COMPENSATION] Undoing slow work from DelayedStep: {self.id}")

class DAGScheduler:
    def __init__(self):
        self.steps: Dict[str, Step] = {}
        self.adj_list: Dict[str, List[str]] = {}
        self.in_degree: Dict[str, int] = {}
        self.completed_steps: List[str] = []
        self.step_status: Dict[str, str] = {}
        self.lock = threading.RLock()
        self.workflow_failed = False
        self.remaining = 0
        self.done = threading.Event()
        self.executor = ThreadPoolExecutor(max_workers=4)

    def add_step(self, step: Step):
        self.steps[step.id] = step
        self.in_degree[step.id] = 0
        self.step_status[step.id] = StepStatus.PENDING

    def add_dependency(self, parent_id: str, child_id: str):
        self.adj_list.setdefault(parent_id, []).append(child_id)
        self.in_degree[child_id] = self.in_degree.get(child_id, 0) + 1

    def _validate_acyclic(self):
        # Kahn's algorithm on a copy of the in-degrees. Steps that never reach zero are stuck behind a cycle.
        remaining = dict(self.in_degree)
        ready = [step_id for step_id, deg in remaining.items() if deg == 0]
        visited = 0
        while ready:
            step_id = ready.pop(0)
            visited += 1
            for child in self.adj_list.get(step_id, []):
                remaining[child] -= 1
                if remaining[child] == 0:
                    ready.append(child)
        if visited < len(remaining):
            stuck = sorted(step_id for step_id, deg in remaining.items() if deg > 0)
            raise ValueError(f"Dependency cycle detected, steps blocked: {stuck}")

    def execute_workflow(self) -> bool:
        self._validate_acyclic()
        print("=== Starting Python Workflow DAG Execution ===")
        context = {}
        roots = [id for id, deg in self.in_degree.items() if deg == 0]
        
        self.remaining = len(self.steps)
        if self.remaining == 0:
            self.done.set()

        for root in roots:
            self.executor.submit(self._execute_node, root, context)

        # Wait until every step has completed or one has failed permanently,
        # like the CountDownLatch in the Java blueprint. Child steps are submitted
        # by worker threads, so waiting on the root futures alone would return early.
        # A timeout means some step never finished, so it counts as a failure.
        if not self.done.wait(timeout=10):
            print("Workflow timed out before every step finished.")
            with self.lock:
                self.workflow_failed = True

        # Let in-flight steps settle first. A step that finishes after the failure is still
        # recorded in completed_steps, so it is compensated with the rest.
        self.executor.shutdown(wait=True)

        if self.workflow_failed:
            print("\\n[SAGA TRIGGERED] Workflow failed. Executing compensation rollback...")
            # Every step that completed successfully, late ones included, in reverse completion order
            for step_id in reversed(self.completed_steps):
                step = self.steps[step_id]
                step.compensate(context)
                self.step_status[step_id] = StepStatus.COMPENSATED
            return False
        else:
            print("\\n[SUCCESS] Workflow completed successfully!")
            return True

    def _execute_node(self, step_id: str, context: dict):
        with self.lock:
            if self.workflow_failed:
                return

        step = self.steps[step_id]
        self.step_status[step_id] = StepStatus.RUNNING

        success = False
        attempts = 0

        while attempts <= step.max_retries and not self.workflow_failed:
            attempts += 1
            try:
                success = step.execute(context)
                if success:
                    break
            except Exception as e:
                print(f"  [RETRY] Step {step_id} failed attempt {attempts}: {e}")

        with self.lock:
            if success:
                # A successful step is always recorded, even if the workflow failed meanwhile
                self.step_status[step_id] = StepStatus.COMPLETED
                self.completed_steps.append(step_id)
                if self.workflow_failed:
                    print(f"  [LATE] Step {step_id} finished after the failure and will be compensated.")
                    return
                self.remaining -= 1
                if self.remaining == 0:
                    self.done.set()

                # Downstream steps are released only while the workflow is healthy
                children = self.adj_list.get(step_id, [])
                for child in children:
                    self.in_degree[child] -= 1
                    if self.in_degree[child] == 0:
                        self.executor.submit(self._execute_node, child, context)
            elif not self.workflow_failed:
                self.workflow_failed = True
                self.step_status[step_id] = StepStatus.FAILED
                print(f"[FAILED] Step {step_id} failed permanently.")
                self.done.set()
if __name__ == "__main__":
    print("--- Scenario 1: Successful DAG execution ---")
    success_scheduler = DAGScheduler()
    
    order = OrderStep("order", 1)
    payment = PaymentStep("payment", 2, False)
    inventory = InventoryStep("inventory", 1, False)
    shipment = ShipmentStep("shipment", 1)

    success_scheduler.add_step(order)
    success_scheduler.add_step(payment)
    success_scheduler.add_step(inventory)
    success_scheduler.add_step(shipment)

    # Define Dependency Graph
    success_scheduler.add_dependency("order", "payment")
    success_scheduler.add_dependency("order", "inventory")
    success_scheduler.add_dependency("payment", "shipment")
    success_scheduler.add_dependency("inventory", "shipment")

    success_scheduler.execute_workflow()

    print("\\n--- Scenario 2: Failed DAG execution with Saga compensation rollback ---")
    failure_scheduler = DAGScheduler()
    
    order_fail = OrderStep("order", 1)
    payment_fail = PaymentStep("payment", 2, False)
    inventory_fail = InventoryStep("inventory", 2, True) 
    shipment_fail = ShipmentStep("shipment", 1)

    failure_scheduler.add_step(order_fail)
    failure_scheduler.add_step(payment_fail)
    failure_scheduler.add_step(inventory_fail)
    failure_scheduler.add_step(shipment_fail)

    failure_scheduler.add_dependency("order", "payment")
    failure_scheduler.add_dependency("order", "inventory")
    failure_scheduler.add_dependency("payment", "shipment")
    failure_scheduler.add_dependency("inventory", "shipment")

    failure_scheduler.execute_workflow()

    print("\\n--- Scenario 3: A slow step finishes after a sibling failed and is still compensated ---")
    late_scheduler = DAGScheduler()
    late_scheduler.add_step(OrderStep("order", 1))
    late_scheduler.add_step(DelayedStep("slow-label", 0, 400))
    late_scheduler.add_step(InventoryStep("inventory", 0, True))
    late_scheduler.add_dependency("order", "slow-label")
    late_scheduler.add_dependency("order", "inventory")
    late_result = late_scheduler.execute_workflow()
    print(f"Scenario 3 workflow result: {late_result}")

    print("\\n--- Scenario 4: A dependency cycle is rejected before any step runs ---")
    cycle_scheduler = DAGScheduler()
    cycle_scheduler.add_step(OrderStep("order", 0))
    cycle_scheduler.add_step(OrderStep("a", 0))
    cycle_scheduler.add_step(OrderStep("b", 0))
    cycle_scheduler.add_dependency("order", "a")
    cycle_scheduler.add_dependency("a", "b")
    cycle_scheduler.add_dependency("b", "a")
    try:
        cycle_scheduler.execute_workflow()
    except ValueError as e:
        print(f"Scenario 4 rejected: {e}")
`;

export const content: ProblemContent = {
  slug: "47-workflow-engine",
  quickCard: {
    kind: "lld",
    entities: [
      "DAGScheduler",
      "Step",
      "StepStatus",
      "OrderStep",
      "PaymentStep",
      "InventoryStep",
      "ShipmentStep",
      "DelayedStep",
    ],
    patterns: [
      { pattern: "Saga", where: "Every `Step` pairs `execute()` with `compensate()`, and on failure the scheduler undoes completed steps in reverse completion order." },
      { pattern: "Command", where: "A `Step` packages its forward and undo actions as an object the scheduler can run on a thread pool and retry up to `maxRetries`." },
    ],
    keyIdea: "Lazy topological sort. Each step tracks its in-degree, roots go to the pool first, and a finishing step decrements its children and submits any that reach zero. Parallelism emerges with no precomputed order.",
    hazard: "A child submitted twice, or a step finishing after the failure and escaping rollback. In-degrees are atomic, `schedulerLock` guards the first failure, and late successes are recorded then compensated after in-flight steps settle.",
    extensions: [
      "Persist `StepStatus` per run so a crashed engine resumes after the last completed step instead of restarting.",
      "Add exponential backoff between retries and a per-step timeout alongside `maxRetries`.",
      "Name the exact cycle path in the error by tracking parents during a depth first search instead of listing blocked steps.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Shipment depends on both payment and inventory, which finish at the same time. How is shipment started exactly once?",
        answer: "Each parent finishing takes schedulerLock, then calls inDegree.get(child).decrementAndGet for each child. Shipment starts with an in degree of 2, so only the call that sees the counter reach 0 calls submitStep. The other sees 1 and does nothing. The atomic counter makes the decision, and the lock keeps recording the success and releasing children from interleaving with a failure being recorded.",
        level: "senior",
      },
      {
        question: "Inventory fails while a slow sibling is still running. What happens to the slow step's work?",
        answer: "The failing worker sets workflowFailed under schedulerLock and force counts down the latch. executeWorkflow then calls shutdown and awaitTermination, so the slow DelayedStep is allowed to finish. Its worker still adds it to completedSteps but releases no children, so the compensation loop undoes it with the rest in reverse completion order. The cost is that you wait for slow work you will then throw away, and a hung step stalls the rollback.",
        level: "staff",
      },
      {
        question: "A caller adds a dependency that forms a cycle. What does executeWorkflow do, and what is still weak about the check?",
        answer: "executeWorkflow first calls validateAcyclic(), which runs Kahn's algorithm on a copy of inDegree. If fewer steps are visited than exist, it throws IllegalStateException listing the blocked steps, before any step runs. A false latch.await is also treated as a failure now. What remains weak is that the list includes steps merely downstream of the cycle, and a dependency on an unregistered step id is not reported separately.",
        level: "staff",
      },
      {
        question: "Compensation itself fails for the payment step. What does the current design do and what should change?",
        answer: "The loop over completedSteps catches the exception, prints Compensation failed, and moves on, leaving that step with COMPLETED status instead of COMPENSATED. Nothing retries or records it for follow up, so money could stay charged. I would give compensate its own retry count, store the failure in StepStatus, and push stuck compensations to a dead letter list for an operator. The cost is a new status and a durable record.",
        level: "senior",
      },
      {
        question: "The engine crashes halfway through a run. How do you resume instead of restarting from scratch?",
        answer: "All state is in memory: stepStatus, completedSteps, inDegree counters and the context map. To resume, I would persist a StepStatus and the context after every transition inside the same schedulerLock section. On restart, rebuild inDegree from completed parents and resubmit steps that are PENDING or RUNNING. RUNNING steps may have run already, so execute must be idempotent. The cost is a write on every step and a storage dependency.",
        level: "staff",
      },
      {
        question: "How do you test retries and the late completion rollback deterministically?",
        answer: "Use fake Step subclasses with counters. A step that throws twice then succeeds with maxRetries 2 proves the retry loop. For the late path, use a latch inside a test step instead of DelayedStep's sleep, so the slow step finishes only after the failing step has set workflowFailed. Then assert completedSteps order and that compensate was called on the slow step before order. Assert executeWorkflow returns false and no child ran.",
        level: "senior",
      },
      {
        question: "Why does a finished step submit its ready children instead of each step waiting for its parents on the pool?",
        answer: "The pool is fixed at 4 workers. If a child task blocked waiting for parents, a deep or wide graph could fill all 4 threads with waiting children and the parents would never get a thread, so it would deadlock. Submitting a child only when its in degree hits zero means no task ever blocks on another. The cost is that scheduling logic lives in the completion callback, so it runs inside schedulerLock and must stay short.",
        level: "senior",
      },
    ],
  },
  title: "Workflow Engine",
  order: 47,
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
              <li><strong>DAG Execution Engine</strong>: Run a directed acyclic graph (DAG) of steps utilizing topological sorting algorithms.</li>
              <li><strong>Parallel Execution Branches</strong>: Automatically execute steps in parallel once all parent dependencies have registered success.</li>
              <li><strong>Saga Compensation Rollbacks</strong>: On execution failure, trigger compensating actions for all completed steps in reverse execution order.</li>
              <li><strong>ExecutionContext State</strong>: Pass thread-safe contextual outputs across parallel nodes, allowing downstream steps to consume previous outputs.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Native Kubernetes Pod Launchers</strong>: Bypasses containerization, Kubernetes pod spawning, or low-level virtual machine allocation.</li>
              <li><strong>No Distributed Network Consensus</strong>: Excludes distributed leader election or multi-node workflow shard management.</li>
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
          <p>The scheduler holds steps, the adjacency and in-degree maps that define the DAG, a shared execution context, and a record of completed steps for rollback. Each step is a polymorphic unit with execute and compensate methods. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Workflow Engine  ·  UML Class Diagram
==============================================================================================================

                ┌───────────────────────────────────────────────────────┐
                │                     DAGScheduler                      │
                ├───────────────────────────────────────────────────────┤
                │ - steps: Map<String, Step>                            │
                │ - adjList: Map<String, List<String>>                  │
                │ - inDegree: Map<String, AtomicInteger>                │
                │ - completedSteps: List<String>                        │
                │ - stepStatus: Map<String, StepStatus>                 │
                │ - executor: ExecutorService                           │
                │ - workflowFailed: boolean                             │
                ├───────────────────────────────────────────────────────┤
                │ + addStep(s)  + addDependency(p, c)                   │
                │ - validateAcyclic(): void  «Kahn»                     │
                │ + executeWorkflow(): boolean  «AHA in-degree + saga»  │
                └───────────────────────────┬───────────────────────────┘
                                            │
                    ┌───────────────────────┴───────────────────────┐
                    │ schedules Steps                               │ shares context
                    ▼                                               ▼
  ┌──────────────────────────────────┐        ┌───────────────────────────────────────────┐
  │            «abstract»            │        │                 «shared»                  │
  │               Step               │        │             ExecutionContext              │
  ├──────────────────────────────────┤        ├───────────────────────────────────────────┤
  │ - id: String                     │        │ Map<String, Object>  «ConcurrentHashMap»  │
  │ - maxRetries: int                │        └───────────────────────────────────────────┘
  ├──────────────────────────────────┤
  │ + execute(ctx): boolean          │
  │ + compensate(ctx): void  «undo»  │
  └─────────────────△────────────────┘
                    ┊
            extends ┊
                    ┊
  ┌─────────────────┴───────────────────────────┐
  │              «concrete steps»               │
  │ Order / Payment / Inventory / Shipment Step │
  │ and DelayedStep                             │
  ├─────────────────────────────────────────────┤
  │ + execute(ctx)                              │
  │ + compensate(ctx)                           │
  └─────────────────────────────────────────────┘

  AHA: a Step runs only when its in-degree hits 0 -> topological sort executed lazily & in parallel
  (multiple steps can reach 0 at once). On failure, completedSteps is walked IN REVERSE and each
  step's compensate() undoes its side effect (Saga) -> payments refunded, inventory released.

  Legend:   ◆── owns    ──▶ schedules/shares    △── extends abstract Step
`} />
          <ul>
            <li><strong>In-degree scheduling</strong>: The scheduler runs a step only when its in-degree hits zero, so independent branches fan out in parallel automatically.</li>
            <li><strong>Paired actions</strong>: Every <code>Step</code> defines both execute and compensate, making each unit responsible for its own forward work and its own undo.</li>
            <li><strong>Saga rollback</strong>: <code>DAGScheduler</code> records completion order and, on failure, compensates completed steps in reverse to unwind partial work.</li>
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
            <li><strong>Saga Pattern (Compensation Transactions)</strong>:
              Encapsulating compensating actions inside step definitions ensures that complex distributed transactions can rollback reliably, satisfying the Open-Closed Principle.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>Step</code> manages execution and compensation logic; <code>DAGScheduler</code> coordinates topological sorting and path executions.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Parallel DAG Scheduling & Saga Rollback",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A workflow engine runs a graph of tasks, not a list. The two hard parts are launching independent work in parallel the moment it becomes eligible, and cleanly undoing a half-finished workflow when a step fails.</p>
          <h3>In-Degree Counting Drives Parallelism</h3>
          <p>Each step tracks how many unfinished parents it has, its in-degree. The scheduler starts every step whose in-degree is zero. When a step completes, it decrements the in-degree of each child, and any child that reaches zero is immediately submitted to the thread pool. The aha moment is that this is topological sort executed lazily and concurrently: there is no precomputed order, parallelism simply emerges because multiple steps can hit zero at the same time.</p>
          <h3>The Saga Pattern Makes Failure Recoverable</h3>
          <p>In a distributed workflow you cannot wrap everything in one database transaction, so correctness comes from compensation. Every step defines both an execute action and a compensate action that undoes it. The scheduler records the order in which steps completed, and when any step fails permanently it walks that list in reverse, calling compensate on each. This unwinds side effects like charged payments or reserved inventory in the exact opposite order they were applied.</p>
          <ol>
            <li>Validate the graph with Kahn's algorithm and fail clearly if a cycle blocks any step.</li>
            <li>Compute in-degrees and submit all zero-in-degree roots.</li>
            <li>On success, decrement children&rsquo;s in-degrees and submit those that reach zero.</li>
            <li>Retry a failing step up to its limit before marking the workflow failed.</li>
            <li>On failure, stop releasing children, wait for in-flight steps to settle, and compensate every completed step in reverse completion order.</li>
          </ol>
          <h3>Steps That Finish After the Failure</h3>
          <p>The rule is that every step that completed successfully is compensated, in reverse completion order, once the workflow has failed, including steps that completed after the failure was recorded. A worker records its success under the scheduler lock even when the failure flag is already set, but it releases no children in that case. The engine then waits for all in-flight workers to finish before it starts the rollback, so a slow sibling cannot slip past compensation, and it is undone first because it completed last.</p>
          <h3>Correctness Under Parallel Branches</h3>
          <p>Because several threads decrement in-degrees and mutate shared state at once, the decrement-and-check and the failure flag are guarded so a child is submitted exactly once and only the first failure triggers rollback. The shared context is a concurrent map so parallel steps can publish outputs for downstream consumers safely.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>DAG Execution & Saga Compensation</h3>
          <ol>
            <li>Initialize the workflow run: <code>executeWorkflow()</code>.</li>
            <li>Build the dependency graph and compute in-degree values for all steps.</li>
            <li>Queue all steps with an in-degree of 0 (no dependencies) to run.</li>
            <li>Execute queued steps:
              <ol type="a">
                <li>On success: save outputs to <code>ExecutionContext</code>, decrement child step in-degrees, and queue child steps whose in-degree drops to 0.</li>
                <li>On failure: stop releasing new steps, let running steps finish and still record any that succeed, then trigger compensation.</li>
              </ol>
            </li>
            <li>If a step fails, wait for in-flight steps to settle, then loop through the list of completed steps in reverse order, including those that completed after the failure, and execute their compensating actions.</li>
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
            When parallel branches run in multiple threads and update the shared execution context:
          </p>
          <ul>
            <li><strong>Thread-Safe Context Maps</strong>: Use thread-safe maps (e.g., <code>ConcurrentHashMap</code>) to allow safe parallel writes and reads.</li>
            <li><strong>Atomic Step Transitions</strong>: Synchronize child decrement checks using atomic variables and thread locks to prevent duplicate execution triggers in parallel branches. The Java <code>workflowFailed</code> flag is <code>volatile</code> so retry loops on other workers see a failure promptly.</li>
            <li><strong>Late Completions Are Compensated</strong>: A worker updates <code>completedSteps</code>, the step status and the child releases under <code>schedulerLock</code> in Java and under the scheduler lock in Python, so recording a success and recording a failure never interleave. A step that succeeds after the flag is set is still appended to <code>completedSteps</code> but releases no children. Before compensating, the Java engine calls <code>shutdown()</code> and <code>awaitTermination()</code> and the Python engine calls <code>shutdown(wait=True)</code>, and the TypeScript engine awaits every branch promise, so the rollback sees the final list. Scenario 3 in each driver prints a <code>[LATE]</code> line and then compensates the slow step before the order step.</li>
            <li><strong>Fixed Worker Pool</strong>: Independent steps run in parallel on a fixed pool of 4 workers in the style of the <Link prefetch={false} href="/machine-coding/design-patterns/threadpool" className="content-internal-link">Thread Pool Pattern</Link>, which is <code>Executors.newFixedThreadPool(4)</code> in Java and <code>ThreadPoolExecutor(max_workers=4)</code> in Python. Steps never block on each other, because a finished step submits its ready children instead of waiting for them, so a small pool cannot deadlock on a deep graph. The caller waits on a <code>CountDownLatch</code> in Java and on a <code>threading.Event</code> in Python, and the TypeScript blueprint runs its parallel branches as promises on one thread.</li>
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
          <p>Clean reference designs demonstrating topological scheduling in Java, TypeScript, and Python.</p>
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
          <p>A workflow engine combines DAG scheduling, retries, and compensating transactions, so it connects to other orchestration and reliability designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/32-job-scheduler" className="content-internal-link">Job Scheduler</Link> shares dependency-ordered dispatch and background execution.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/38-circuit-breaker" className="content-internal-link">Circuit Breaker</Link> shares retry and failure-handling strategies.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/42-ad-serving-engine" className="content-internal-link">Ad-Serving Engine</Link> shares atomic multi-step operations that must roll back cleanly.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/command" className="content-internal-link">Command</Link> packages each step&rsquo;s execute and compensate actions.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> keeps each step&rsquo;s work in the step and the ordering in the scheduler.</li>
          </ul>
        </div>
      ),
    },
  ],
};
