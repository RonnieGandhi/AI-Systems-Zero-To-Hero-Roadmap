import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Task Planner (Jira-lite)";
export const summary = "Design a dynamic task planning system supporting capacity-allocated sprints, task lifecycle flows under the State Design Pattern, and real-time status transitions with an Observer model.";
export const category = "Productivity";
export const difficulty = 3;
export const keyFocus = "State Pattern, Observer Pattern, Factory Method, Capacity Check";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

enum TaskStatus { TODO, IN_PROGRESS, REVIEW, DONE }
enum TaskType { BUG, FEATURE }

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
            if (tasks.stream().anyMatch(t -> t.getId().equals(task.getId()))) {
                System.out.println("[Rejected] Task " + task.getId() + " is already in Sprint: " + name);
                return false;
            }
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
        System.out.println("Duplicate add accepted: " + sprint.addTask(t1)); // false, already in sprint

        ExecutorService executor = Executors.newFixedThreadPool(2);
        // Two threads race to start the SAME task: the lock lets exactly one transition win
        executor.submit(() -> t1.transitionTo(TaskStatus.IN_PROGRESS));
        executor.submit(() -> t1.transitionTo(TaskStatus.IN_PROGRESS));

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
    if (this.tasks.some((t) => t.id === task.id)) {
      console.log(\`[Rejected] Task \${task.id} is already in Sprint \${this.name}\`);
      return false;
    }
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
  console.log("Duplicate add accepted: " + sprint.addTask(t1)); // false, already in sprint

  t1.transitionTo(TaskStatus.IN_PROGRESS);
  t1.transitionTo(TaskStatus.REVIEW);
}


// Run the demo (directly executable).
runDriver();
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
            if any(t.id == task.id for t in self.tasks):
                print(f"[Rejected] Task {task.id} is already in Sprint {self.name}")
                return False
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
    print("Duplicate add accepted:", sprint.add_task(t1))  # False, already in sprint
    
    t1.transition_to(TaskStatus.IN_PROGRESS)
`;

export const content: ProblemContent = {
  slug: "21-task-planner",
  quickCard: {
    kind: "lld",
    entities: [
      "Task",
      "TaskState",
      "TaskObserver",
      "TaskFactory",
      "Sprint",
      "TaskStatus",
    ],
    patterns: [
      { pattern: "State", where: "`TodoState`, `InProgressState`, `ReviewState` and `DoneState` each hold their own legal moves, and `DoneState` is terminal." },
      { pattern: "Observer", where: "A successful `Task.transitionTo()` notifies every `TaskObserver`, such as `ConsoleTaskLogger`." },
      { pattern: "Static Factory", where: "`TaskFactory.createTask()` builds `BugTask` or `FeatureTask` from a `TaskType`, so callers never construct subclasses." },
    ],
    keyIdea: "Encode legal transitions in the current state's class, not a big switch. TODO moves only to IN_PROGRESS, REVIEW moves to DONE or back, and DONE rejects everything, so a new status is one new class.",
    hazard: "Two threads moving one task, or two adds passing a stale story point sum. `Task.transitionTo()` holds the per-task `ReentrantLock` across the state check and notify, and `Sprint.addTask()` sums under the sprint lock.",
    extensions: [
      "Add a `BLOCKED` status as a new `TaskState` class and wire only the edges that reach it.",
      "Make capacity a hard limit by having `Sprint.addTask()` return false instead of only warning when the sum would exceed the cap.",
      "Support `STORY` tasks with a new `TaskType` value, a new subclass and a case in `TaskFactory.createTask()`.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Add a BLOCKED status that a task can enter from IN_PROGRESS and leave back to IN_PROGRESS. What changes?",
        answer: "Add BLOCKED to TaskStatus and a BlockedState class. Then edit only InProgressState.transitionTo to accept BLOCKED, and BlockedState to accept IN_PROGRESS. Task, Sprint and TaskFactory stay the same, which is the point of the State pattern. The failure mode is forgetting one edge, because a missing branch just returns false and the task silently gets stuck. Add a test per edge.",
        level: "senior",
      },
      {
        question: "Two threads call t1.transitionTo(IN_PROGRESS) together. What does each one see?",
        answer: "Task.transitionTo takes the per task ReentrantLock, reads the old status, and asks the current state. The first thread moves TodoState to InProgressState, notifies observers and returns true. The second thread then sees InProgressState, which rejects IN_PROGRESS, so it returns false with no second notification. The guard is the lock around check plus setState plus notify. Without it both could read TODO and fire two events.",
        level: "senior",
      },
      {
        question: "Sprint capacity must become a hard limit. What is the change and what race remains?",
        answer: "In Sprint.addTask, return false before tasks.add when currentSP plus the new story points exceeds capacity. Callers must now check the boolean. The sum and the add already sit under the sprint lock, so two threads cannot both pass on a stale sum. Sprint.addTask also rejects a task whose id is already in that sprint and returns false, so a duplicate cannot inflate the sum. A task added to two different sprints is still not blocked, which would need a shared owner check.",
        level: "senior",
      },
      {
        question: "An observer is slow, or calls back into the same task. What does the current code do?",
        answer: "notifyObservers runs inside transitionTo while the task lock is held. A slow observer therefore blocks every other transition on that task. A callback on the same thread works because ReentrantLock is reentrant, but it can see a half finished chain of events. A callback from another thread that needs the lock will deadlock if the first thread waits for it. Fix by collecting the old and new status under the lock and notifying after unlock.",
        level: "staff",
      },
      {
        question: "Move the observer call outside the lock. What new problem do you create?",
        answer: "Two quick transitions, say TODO to IN_PROGRESS then IN_PROGRESS to REVIEW from two threads, could now notify in the wrong order, because thread B may call observers before thread A. ConsoleTaskLogger would print them swapped. You would add a per task sequence number or a queue drained by one thread, the same way MatchScorecard does it. The cost is more state in Task and a more complex transitionTo.",
        level: "staff",
      },
      {
        question: "How would you test the race on one task deterministically?",
        answer: "Create a task from TaskFactory.createTask, attach a counting TaskObserver, and release two threads from a CountDownLatch so both call transitionTo(IN_PROGRESS). Assert exactly one call returned true, the final getStatus is IN_PROGRESS, and the observer count is one. Repeat the run a few hundred times, since a missing lock only fails sometimes. For Sprint, run many addTask calls against a hard cap and assert the story point sum never exceeds capacity.",
        level: "senior",
      },
      {
        question: "Why State classes instead of a switch over TaskStatus inside Task?",
        answer: "A switch in Task.transitionTo would grow with every status and every edge, and each edit risks breaking other edges. With TodoState and its siblings, an edge lives in exactly one class and DoneState stays terminal by returning false. The cost is one new object per transition, since each state creates a fresh InProgressState or ReviewState, and the legal graph is spread across four files. A table of allowed pairs would be simpler if states carried no behavior.",
        level: "staff",
      },
    ],
  },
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
              <li><strong>Sprint Allocations</strong>: Group tasks into capacity-limited sprints.</li>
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
          <p>A task delegates its lifecycle to a <code>TaskState</code> object and notifies <code>TaskObserver</code> subscribers whenever it moves between states. A factory builds the right concrete task, and a sprint groups tasks while enforcing a story-point capacity. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Task Planner (Jira-lite)  ·  UML Class Diagram
========================================================================================================

                              ┌──────────────────────────────────────────────┐
                              │                  «abstract»                  │
                              │                     Task                     │
                              ├──────────────────────────────────────────────┤
                              │ - id, title: String                          │
                              │ - storyPoints: int                           │
                              │ - state: TaskState                           │
                              │ - assignee: String                           │
                              │ - observers: List<TaskObserver>              │
                              │ - lock: ReentrantLock                        │
                              ├──────────────────────────────────────────────┤
                              │ + transitionTo(nextStatus): boolean  «sync»  │
                              │ + setState(state): void                      │
                              │ + addObserver(o): void                       │
                              │ + getStatus(): TaskStatus                    │
                              └───────────────────────┬──────────────────────┘
                                                      │
                      ┌───────────────────────────────┴───────────────────────────────────────────────────────────────────┐
                      │ delegates                                                                                         │ notifies
                      ▼                                                                                                   ▼
  ┌──────────────────────────────────────┐                                                          ┌────────────────────────────────────────────┐
  │             «interface»              │                                                          │                «interface»                 │
  │              TaskState               │                                                          │                TaskObserver                │
  ├──────────────────────────────────────┤                                                          ├────────────────────────────────────────────┤
  │ + transitionTo(task, next): boolean  │                                                          │ + onTaskStatusChanged(id, old, new): void  │
  │ + getStatus(): TaskStatus            │                                                          └──────────────────────△─────────────────────┘
  └───────△──────────────────────────────┘                                                                                 ┊
          ┊                                                                                                                ┊
          ┊                                                                                                                ┊
          ┊                                                                                                                ┊
          ┊   implements (one class per lifecycle state)                                                                   ┊
          ┼────────────────────────────┬────────────────────────────┬─────────────────────────────┐                        ┊
          ┊                            ┊                            ┊                             ┊                        ┊
  ┌───────┴─────────────┐   ┌──────────┴──────────┐   ┌─────────────┴───────┐   ┌─────────────────┴────────────┐           ┊
  │      TodoState      │   │   InProgressState   │   │     ReviewState     │   │          DoneState           │           ┊
  ├─────────────────────┤   ├─────────────────────┤   ├─────────────────────┤   ├──────────────────────────────┤           ┊
  │ + transitionTo(..)  │   │ + transitionTo(..)  │   │ + transitionTo(..)  │   │ + transitionTo(..) -> false  │           ┊
  └─────────────────────┘   └─────────────────────┘   └─────────────────────┘   └──────────────────────────────┘           ┊
                                                                                                                           ┊ implements
                                                                                                                ┌────────────────────────────┐
                                                                                                                │     ConsoleTaskLogger      │
                                                                                                                ├────────────────────────────┤
                                                                                                                │ + onTaskStatusChanged(..)  │
                                                                                                                └────────────────────────────┘

  ── Sprint / Factory / Task subtypes ───────────────────────────────────────────────

  ┌─────────────────────────────────────────────┐      ┌────────────────────────────────────────────────────┐
  │                   Sprint                    │      │                    TaskFactory                     │
  ├─────────────────────────────────────────────┤      ├────────────────────────────────────────────────────┤
  │ - name: String                              │      │ + createTask(type, id, title, sp): Task  «static»  │
  │ - capacity: int                             │      └────────────────────────────────────────────────────┘
  │ - tasks: List<Task>                         │
  │ - lock: ReentrantLock                       │
  ├─────────────────────────────────────────────┤
  │ + addTask(task): boolean  «capacity check»  │
  └─────────────────────────────────────────────┘

  ┌─────────┐     ┌─────────────┐     ┌────────────────────────┐     ┌─────────────────────┐
  │ BugTask │     │ FeatureTask │     │         «enum»         │     │       «enum»        │
  ├─────────┤     ├─────────────┤     │        TaskType        │     │     TaskStatus      │
  └─────────┘     └─────────────┘     ├────────────────────────┤     ├─────────────────────┤
                                      │     BUG / FEATURE      │     │ TODO / IN_PROGRESS  │
                                      └────────────────────────┘     │ REVIEW / DONE       │
                                                                     └─────────────────────┘

  AHA: State pattern. Valid transitions live in the current state's class, not a big
  switch. DONE is terminal. Adding a status = new class, no edits elsewhere (OCP).

  Legend:   ◆── owns    ──▶ delegates/notifies    △── implements interface    ·· uses enum
`} />
          <ul>
            <li><strong>State-driven transitions</strong>: each <code>TaskState</code> only permits its own legal moves, so illegal transitions are impossible by construction rather than by scattered if-checks.</li>
            <li><strong>Observer notifications</strong>: a successful transition fans out to every <code>TaskObserver</code>, so dashboards and loggers stay in sync without polling.</li>
            <li><strong>Factory-built tasks</strong>: <code>TaskFactory</code> centralises creation of <code>BugTask</code> and <code>FeatureTask</code>, so new task types do not leak construction logic into callers.</li>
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
            <li><strong>Static Factory (Task Creation)</strong>:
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
      type: "algorithm",
      title: "Algorithm: State-Machine Transition Validation",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>The core logic is a finite state machine for the task lifecycle. The design question is where to put the rules that decide which moves are legal, and the State pattern answers it by distributing those rules across the states themselves.</p>
          <h3>Delegated Transitions</h3>
          <ol>
            <li>A transition request arrives at the task, which records the current status and delegates to its active state object.</li>
            <li>Each state knows only its own outgoing edges: TODO allows only a move to IN_PROGRESS, REVIEW allows DONE or a bounce back to IN_PROGRESS, and DONE is terminal and rejects everything.</li>
            <li>If the state accepts the move it swaps the task to the new state object and the task notifies observers. Otherwise the request is rejected and nothing changes.</li>
          </ol>
          <p>The aha moment is that the set of valid transitions is encoded in the type of the current state, not in a sprawling conditional. Adding a new status is a new class with its own edges, and no existing state needs editing, which is the Open-Closed Principle made concrete.</p>
          <h3>Capacity Accounting</h3>
          <p>Sprint capacity is a simple running sum: before admitting a task the sprint totals existing story points and compares against its cap, warning on breach. Keeping this check inside the sprint under its lock ensures two concurrent additions cannot both slip past the limit on a stale sum.</p>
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
            <li>Caller adds the task to a sprint: <code>sprint.addTask(task)</code>.</li>
            <li>The sprint first rejects a task id it already holds, then sums its allocated story points under its lock. If the new total exceeds the cap it prints a capacity warning.</li>
            <li>If the task id is already in the sprint the add is rejected and returns false. Otherwise the task is appended even on a breach, because capacity is a soft limit.</li>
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
            <li><strong>Known limitation</strong>: observers run while the task lock is held, so a slow observer delays other transitions on that task, and an observer must not call back into the same task from another thread. <code>setState</code> is only called from inside <code>transitionTo</code>, which already holds the lock.</li>
            <li><strong>Other languages</strong>: the Python blueprint mirrors Java with a <code>threading.Lock</code> per task and per sprint. The TypeScript blueprint has no locks because a single-threaded event loop runs each method to completion.</li>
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
          <p>Clean reference designs detailing the task state machine, observers, and sprint capacity in Java, TypeScript, and Python.</p>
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
          <p>A task planner is a lifecycle-plus-notification design, so it connects to other state-machine and observer-driven systems.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/32-job-scheduler" className="content-internal-link">Job Scheduler</Link> manages unit-of-work lifecycles and execution ordering at a system level.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link> pushes updates to subscribers much like the task observers here.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/17-cricbuzz-scoreboard" className="content-internal-link">Cricbuzz Scoreboard</Link> is another observer-driven design broadcasting state changes.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/state" className="content-internal-link">State</Link> encodes the task lifecycle as swappable state objects.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> broadcasts each transition to subscribers.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/factory" className="content-internal-link">Factory</Link> centralises creation of the concrete task types.</li>
          </ul>
        </div>
      ),
    },
  ],
};
