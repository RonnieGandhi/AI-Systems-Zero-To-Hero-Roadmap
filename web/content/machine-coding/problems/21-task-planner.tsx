import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";

export const title = "Task Planner (Jira-lite)";
export const summary = "Design a dynamic task planning system supporting projects, capacity-allocated sprints, task lifecycle flows under the State Design Pattern, and real-time status transitions with an Observer model.";
export const category = "Productivity";
export const difficulty = 3;
export const keyFocus = "State Pattern, Observer Pattern, Factory Method, Capacity Check";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

enum TaskStatus { TODO, IN_PROGRESS, REVIEW, DONE }
enum TaskType { BUG, FEATURE, STORY }

interface TaskState {
    boolean transitionTo(Task task, TaskStatus nextStatus);
    TaskStatus getStatus();
}

class TodoState implements TaskState {
    @Override
    public boolean transitionTo(Task task, TaskStatus nextStatus) {
        if (nextStatus == TaskStatus.IN_PROGRESS) {
            task.setState(new InProgressState());
            return true;
        }
        return false;
    }
    @Override
    public TaskStatus getStatus() { return TaskStatus.TODO; }
}

class InProgressState implements TaskState {
    @Override
    public boolean transitionTo(Task task, TaskStatus nextStatus) {
        if (nextStatus == TaskStatus.REVIEW) {
            task.setState(new ReviewState());
            return true;
        } else if (nextStatus == TaskStatus.TODO) {
            task.setState(new TodoState());
            return true;
        }
        return false;
    }
    @Override
    public TaskStatus getStatus() { return TaskStatus.IN_PROGRESS; }
}

class ReviewState implements TaskState {
    @Override
    public boolean transitionTo(Task task, TaskStatus nextStatus) {
        if (nextStatus == TaskStatus.DONE) {
            task.setState(new DoneState());
            return true;
        } else if (nextStatus == TaskStatus.IN_PROGRESS) {
            task.setState(new InProgressState());
            return true;
        }
        return false;
    }
    @Override
    public TaskStatus getStatus() { return TaskStatus.REVIEW; }
}

class DoneState implements TaskState {
    @Override
    public boolean transitionTo(Task task, TaskStatus nextStatus) {
        return false; // Done is terminal
    }
    @Override
    public TaskStatus getStatus() { return TaskStatus.DONE; }
}

interface TaskObserver {
    void onTaskStatusChanged(String taskId, TaskStatus oldStatus, TaskStatus newStatus);
}

class ConsoleTaskLogger implements TaskObserver {
    @Override
    public void onTaskStatusChanged(String taskId, TaskStatus oldStatus, TaskStatus newStatus) {
        System.out.println(String.format("[Observer Log] Task: %s transitioned from %s to %s", taskId, oldStatus, newStatus));
    }
}

abstract class Task {
    private final String id;
    private final String title;
    private final int storyPoints;
    private TaskState state;
    private String assignee;
    private final List<TaskObserver> observers = new CopyOnWriteArrayList<>();
    private final ReentrantLock lock = new ReentrantLock();

    public Task(String id, String title, int storyPoints) {
        this.id = id;
        this.title = title;
        this.storyPoints = storyPoints;
        this.state = new TodoState();
    }

    public String getId() { return id; }
    public String getTitle() { return title; }
    public int getStoryPoints() { return storyPoints; }
    
    public TaskStatus getStatus() { 
        lock.lock();
        try { return state.getStatus(); } finally { lock.unlock(); }
    }
    
    public void setAssignee(String assignee) {
        lock.lock();
        try { this.assignee = assignee; } finally { lock.unlock(); }
    }
    
    public String getAssignee() {
        lock.lock();
        try { return assignee; } finally { lock.unlock(); }
    }

    public void setState(TaskState state) {
        this.state = state;
    }

    public void addObserver(TaskObserver observer) { observers.add(observer); }
    public void removeObserver(TaskObserver observer) { observers.remove(observer); }

    public boolean transitionTo(TaskStatus nextStatus) {
        lock.lock();
        try {
            TaskStatus oldStatus = state.getStatus();
            if (state.transitionTo(this, nextStatus)) {
                notifyObservers(oldStatus, nextStatus);
                return true;
            }
            return false;
        } finally {
            lock.unlock();
        }
    }

    private void notifyObservers(TaskStatus oldStatus, TaskStatus newStatus) {
        for (TaskObserver obs : observers) {
            obs.onTaskStatusChanged(id, oldStatus, newStatus);
        }
    }
}

class BugTask extends Task {
    public BugTask(String id, String title, int storyPoints) { super(id, title, storyPoints); }
}

class FeatureTask extends Task {
    public FeatureTask(String id, String title, int storyPoints) { super(id, title, storyPoints); }
}

class TaskFactory {
    public static Task createTask(TaskType type, String id, String title, int storyPoints) {
        switch (type) {
            case BUG: return new BugTask(id, title, storyPoints);
            case FEATURE: return new FeatureTask(id, title, storyPoints);
            default: throw new IllegalArgumentException("Unsupported type: " + type);
        }
    }
}

class Sprint {
    private final String name;
    private final int capacity;
    private final List<Task> tasks = new CopyOnWriteArrayList<>();
    private final ReentrantLock lock = new ReentrantLock();

    public Sprint(String name, int capacity) {
        this.name = name;
        this.capacity = capacity;
    }

    public boolean addTask(Task task) {
        lock.lock();
        try {
            int currentSP = tasks.stream().mapToInt(Task::getStoryPoints).sum();
            if (currentSP + task.getStoryPoints() > capacity) {
                System.out.println(String.format("[Warning] Adding Task %s (Points: %d) breaches capacity in Sprint: %s (Max: %d)",
                        task.getId(), task.getStoryPoints(), name, capacity));
            }
            tasks.add(task);
            return true;
        } finally {
            lock.unlock();
        }
    }

    public List<Task> getTasks() { return Collections.unmodifiableList(tasks); }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== Task Planner Simulation ===");
        Sprint sprint = new Sprint("Sprint-01", 10);

        Task t1 = TaskFactory.createTask(TaskType.FEATURE, "JIRA-101", "Implement Google OAuth", 5);
        Task t2 = TaskFactory.createTask(TaskType.BUG, "JIRA-102", "Fix session timeout crash", 3);
        Task t3 = TaskFactory.createTask(TaskType.FEATURE, "JIRA-103", "Setup telemetry sinks", 5);

        TaskObserver logger = new ConsoleTaskLogger();
        t1.addObserver(logger);
        t2.addObserver(logger);

        sprint.addTask(t1);
        sprint.addTask(t2);
        sprint.addTask(t3); // Triggers capacity check log

        ExecutorService executor = Executors.newFixedThreadPool(2);
        executor.submit(() -> t1.transitionTo(TaskStatus.IN_PROGRESS));
        executor.submit(() -> t2.transitionTo(TaskStatus.IN_PROGRESS));

        executor.shutdown();
        executor.awaitTermination(1, TimeUnit.SECONDS);
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum TaskStatus { TODO, IN_PROGRESS, REVIEW, DONE }
export enum TaskType { BUG, FEATURE }

export interface TaskState {
  transitionTo(task: Task, nextStatus: TaskStatus): boolean;
  getStatus(): TaskStatus;
}

export class TodoState implements TaskState {
  public transitionTo(task: Task, nextStatus: TaskStatus): boolean {
    if (nextStatus === TaskStatus.IN_PROGRESS) {
      task.setState(new InProgressState());
      return true;
    }
    return false;
  }
  public getStatus(): TaskStatus { return TaskStatus.TODO; }
}

export class InProgressState implements TaskState {
  public transitionTo(task: Task, nextStatus: TaskStatus): boolean {
    if (nextStatus === TaskStatus.REVIEW) {
      task.setState(new ReviewState());
      return true;
    } else if (nextStatus === TaskStatus.TODO) {
      task.setState(new TodoState());
      return true;
    }
    return false;
  }
  public getStatus(): TaskStatus { return TaskStatus.IN_PROGRESS; }
}

export class ReviewState implements TaskState {
  public transitionTo(task: Task, nextStatus: TaskStatus): boolean {
    if (nextStatus === TaskStatus.DONE) {
      task.setState(new DoneState());
      return true;
    } else if (nextStatus === TaskStatus.IN_PROGRESS) {
      task.setState(new InProgressState());
      return true;
    }
    return false;
  }
  public getStatus(): TaskStatus { return TaskStatus.REVIEW; }
}

export class DoneState implements TaskState {
  public transitionTo(task: Task, nextStatus: TaskStatus): boolean {
    return false;
  }
  public getStatus(): TaskStatus { return TaskStatus.DONE; }
}

export interface TaskObserver {
  onTaskStatusChanged(taskId: string, oldStatus: TaskStatus, newStatus: TaskStatus): void;
}

export class ConsoleTaskLogger implements TaskObserver {
  public onTaskStatusChanged(taskId: string, oldStatus: TaskStatus, newStatus: TaskStatus): void {
    console.log(\`[Observer] Task \${taskId} transitioned from \${TaskStatus[oldStatus]} to \${TaskStatus[newStatus]}\`);
  }
}

export abstract class Task {
  private state: TaskState = new TodoState();
  private observers: TaskObserver[] = [];
  public assignee?: string;

  constructor(
    public readonly id: string,
    public readonly title: string,
    public readonly storyPoints: number
  ) {}

  public getStatus(): TaskStatus {
    return this.state.getStatus();
  }

  public setState(state: TaskState): void {
    this.state = state;
  }

  public addObserver(observer: TaskObserver): void {
    this.observers.push(observer);
  }

  public transitionTo(nextStatus: TaskStatus): boolean {
    const oldStatus = this.getStatus();
    if (this.state.transitionTo(this, nextStatus)) {
      this.observers.forEach((obs) => obs.onTaskStatusChanged(this.id, oldStatus, nextStatus));
      return true;
    }
    return false;
  }
}

export class BugTask extends Task {}
export class FeatureTask extends Task {}

export class TaskFactory {
  public static createTask(type: TaskType, id: string, title: string, storyPoints: number): Task {
    switch (type) {
      case TaskType.BUG: return new BugTask(id, title, storyPoints);
      case TaskType.FEATURE: return new FeatureTask(id, title, storyPoints);
    }
  }
}

export class Sprint {
  public readonly tasks: Task[] = [];
  constructor(public readonly name: string, public readonly capacity: number) {}

  public addTask(task: Task): boolean {
    const currentSP = this.tasks.reduce((sum, t) => sum + t.storyPoints, 0);
    if (currentSP + task.storyPoints > this.capacity) {
      console.warn(\`[Warning] Adding Task \${task.id} (\${task.storyPoints} SP) breaches capacity on Sprint \${this.name} (Max \${this.capacity})\`);
    }
    this.tasks.push(task);
    return true;
  }
}

export function runDriver(): void {
  console.log("=== Task Planner TS Simulation ===");
  const sprint = new Sprint("Sprint-01", 10);

  const t1 = TaskFactory.createTask(TaskType.FEATURE, "TS-JIRA-101", "Google Auth Setup", 6);
  const t2 = TaskFactory.createTask(TaskType.BUG, "TS-JIRA-102", "Fix memory leakage", 5);

  const logger = new ConsoleTaskLogger();
  t1.addObserver(logger);
  t2.addObserver(logger);

  sprint.addTask(t1);
  sprint.addTask(t2); // Capacity breach warning printed

  t1.transitionTo(TaskStatus.IN_PROGRESS);
  t1.transitionTo(TaskStatus.REVIEW);
}
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import threading
from enum import Enum

class TaskStatus(Enum):
    TODO = 1
    IN_PROGRESS = 2
    REVIEW = 3
    DONE = 4

class TaskState:
    def transition_to(self, task, next_status: TaskStatus) -> bool: pass
    def get_status(self) -> TaskStatus: pass

class TodoState(TaskState):
    def transition_to(self, task, next_status: TaskStatus) -> bool:
        if next_status == TaskStatus.IN_PROGRESS:
            task.set_state(InProgressState())
            return True
        return False
    def get_status(self) -> TaskStatus: return TaskStatus.TODO

class InProgressState(TaskState):
    def transition_to(self, task, next_status: TaskStatus) -> bool:
        if next_status == TaskStatus.REVIEW:
            task.set_state(ReviewState())
            return True
        elif next_status == TaskStatus.TODO:
            task.set_state(TodoState())
            return True
        return False
    def get_status(self) -> TaskStatus: return TaskStatus.IN_PROGRESS

class ReviewState(TaskState):
    def transition_to(self, task, next_status: TaskStatus) -> bool:
        if next_status == TaskStatus.DONE:
            task.set_state(DoneState())
            return True
        elif next_status == TaskStatus.IN_PROGRESS:
            task.set_state(InProgressState())
            return True
        return False
    def get_status(self) -> TaskStatus: return TaskStatus.REVIEW

class DoneState(TaskState):
    def transition_to(self, task, next_status: TaskStatus) -> bool:
        return False
    def get_status(self) -> TaskStatus: return TaskStatus.DONE

class TaskObserver:
    def on_task_status_changed(self, task_id: str, old_status: TaskStatus, new_status: TaskStatus): pass

class ConsoleTaskLogger(TaskObserver):
    def on_task_status_changed(self, task_id: str, old_status: TaskStatus, new_status: TaskStatus):
        print(f"[Observer Log] Task: {task_id} transitioned from {old_status.name} to {new_status.name}")

class Task:
    def __init__(self, task_id: str, title: str, story_points: int):
        self.id = task_id
        self.title = title
        self.story_points = story_points
        self._state = TodoState()
        self.assignee = None
        self.observers = []
        self._lock = threading.Lock()

    def get_status(self) -> TaskStatus:
        with self._lock:
            return self._state.get_status()

    def set_state(self, state: TaskState):
        self._state = state

    def add_observer(self, observer: TaskObserver):
        with self._lock:
            self.observers.append(observer)

    def transition_to(self, next_status: TaskStatus) -> bool:
        with self._lock:
            old_status = self._state.get_status()
            if self._state.transition_to(self, next_status):
                self._notify_observers(oldStatus=old_status, newStatus=next_status)
                return True
            return False

    def _notify_observers(self, oldStatus, newStatus):
        for obs in self.observers:
            obs.on_task_status_changed(self.id, oldStatus, newStatus)

class BugTask(Task):
    pass

class FeatureTask(Task):
    pass

class TaskFactory:
    @staticmethod
    def create_task(task_type: str, task_id: str, title: str, story_points: int) -> Task:
        if task_type.upper() == "BUG":
            return BugTask(task_id, title, story_points)
        elif task_type.upper() == "FEATURE":
            return FeatureTask(task_id, title, story_points)
        raise ValueError(f"Unknown type: {task_type}")

class Sprint:
    def __init__(self, name: str, capacity: int):
        self.name = name
        self.capacity = capacity
        self.tasks = []
        self._lock = threading.Lock()

    def add_task(self, task: Task) -> bool:
        with self._lock:
            current_sp = sum(t.story_points for t in self.tasks)
            if current_sp + task.story_points > self.capacity:
                print(f"[Warning] Capacity exceeded on {self.name} adding {task.id}")
            self.tasks.append(task)
            return True

if __name__ == "__main__":
    sprint = Sprint("Sprint-01", 10)
    t1 = TaskFactory.create_task("FEATURE", "PY-101", "Auth API", 8)
    t2 = TaskFactory.create_task("BUG", "PY-102", "Race cond fixes", 4)
    
    logger = ConsoleTaskLogger()
    t1.add_observer(logger)
    
    sprint.add_task(t1)
    sprint.add_task(t2)
    
    t1.transition_to(TaskStatus.IN_PROGRESS)
`;

export const content: ProblemContent = {
  slug: "21-task-planner",
  title: "Task Planner (Jira-lite)",
  order: 21,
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
              <li><strong>Backlog & Sprint Allocations</strong>: Support Project, Sprint, and Task hierarchical trees.</li>
              <li><strong>State Machine Transitions (State Pattern)</strong>: Enforce valid task status migrations using distinct TaskState pattern entities.</li>
              <li><strong>Sprint Velocity warnings</strong>: Calculate sprint story point loads, firing warnings if capacity limits are breached.</li>
              <li><strong>Observer Updates</strong>: Enable subscribers to receive log updates upon task state transitions.</li>
              <li><strong>Polymorphic Task Types</strong>: Factory resolution for Feature and Bug tasks.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Automatic Agile Release Planning AI</strong>: Bypasses sophisticated auto-balancing resources or burn-down predictions.</li>
              <li><strong>No Rich Document Comments editor</strong>: File system lacks complex collaborative text threads, file attachment uploads, or Markdown styling.</li>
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
          <p>Structural layout showing relationships between tasks, state patterns, and sprint lanes:</p>
          <AsciiDiagram diagram={
            `
Domain Class Diagram & Entity Relationships:
======================================================

  ┌──────────────────────────────────────────────────────┐
  │                         Task                         │
  ├──────────────────────────────────────────────────────┤
  │ - id: String                                         │
  │ - title: String                                      │
  │ - storyPoints: int                                   │
  │ - state: TaskState                                   │
  │ - assignee: String                                   │
  │ - observers: List<TaskObserver>                      │
  │ - lock: ReentrantLock                                │
  └──────────────────────────────────────────────────────┘
   │
   ├──► [is-a] inherited by: BugTask, FeatureTask
   ├──► [has-a] 1 ── delegates ──► (1) TaskState
   └──► [has-a] 1 ── notifies ─ ──► (Many) TaskObserver

  ┌──────────────────────────────────────────────────────┐
  │                        Sprint                        │
  ├──────────────────────────────────────────────────────┤
  │ - name: String                                       │
  │ - capacity: int                                      │
  │ - tasks: List<Task>                                  │
  │ - lock: ReentrantLock                                │
  └──────────────────────────────────────────────────────┘
   │
   └──► [has-a] 1 ── allocates ──► (Many) Tasks

  ┌──────────────────────────────────────────────────────┐
  │                     TaskFactory                      │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [has-a] 1 ── builds ──► (1) Task

  ┌──────────────────────────────────────────────────────┐
  │                     TaskObserver                     │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: ConsoleTaskLogger

  ┌──────────────────────────────────────────────────────┐
  │                      TaskState                       │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: TodoState, InProgressState, ReviewState, DoneState

`
          } />
          <ul>
            <li><strong>State Design Pattern Representation</strong>: States are encapsulated in individual strategy objects, preserving SOLID cleanliness.</li>
            <li><strong>Observer updates</strong>: Status modifications broadcast to all registered observers dynamically.</li>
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
            <li><strong>State Design Pattern (Task Lifecycles)</strong>:
              Decouples complex transition logics from the task entity itself, defining discrete behaviors inside dedicated state classes (satisfies SRP).
            </li>
            <li><strong>Factory Method Pattern (Task Creation)</strong>:
              Encapsulating Bug and Feature task configurations within a simple factory guarantees code expansion (OCP) as additional card types are created.
            </li>
            <li><strong>Observer Pattern (Task Subscriptions)</strong>:
              Enables observers (e.g. dashboards, user push systems) to subscribe to card state notifications dynamically.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Task Allocation Sequence</h3>
          <ol>
            <li>Caller requests new task creation: <code>TaskFactory.createTask(BUG, "JIRA-1", "Fix Login", 3)</code>.</li>
            <li>Register task item to backlog lists.</li>
            <li>Assignee allocates cards to Sprint bucket: <code>sprint.addTask(task)</code>.</li>
            <li>Sum total Sprint allocated story points:
              <ol type="a">
                <li>If the new total exceeds the sprint cap, trigger capacity alerts.</li>
                <li>Otherwise, append the task.</li>
              </ol>
            </li>
            <li>During execution, assignees transition task status: <code>task.transitionTo(IN_PROGRESS)</code>, delegating evaluation directly to the current <code>TaskState</code> strategy.</li>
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
            When multiple team members attempt to modify, allocate, or update tasks simultaneously within sprint buckets:
          </p>
          <ul>
            <li><strong>Atomic Status Transition Locks</strong>: Acquire exclusive locks per task prior to altering state values or notifying listeners.</li>
            <li><strong>Synchronized Sprints</strong>: Guard additions to sprint lists with locks to prevent concurrent sum calculations from triggering race conditions.</li>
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
          <p>Clean reference designs detailing sprint capacities in Java, TypeScript, and Python:</p>
          <CodeTabs
            java={javaCode}
            python={pythonCode}
          />
        </div>
      ),
    },
  ],
};
