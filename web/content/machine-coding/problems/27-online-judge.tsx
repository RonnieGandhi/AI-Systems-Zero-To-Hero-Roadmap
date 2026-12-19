import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Online Judge (LeetCode-lite)";
export const summary = "Design an online judge platform featuring Strategy-based sandbox execution runners, asynchronous thread pools for code evaluation, and Observer-based leaderboard/user profile updates.";
export const category = "Education";
export const difficulty = 4;
export const keyFocus = "Sandbox Strategy, Observer Pattern, Thread-Safe Judge Pool, Leaderboard Aggregation";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

enum JudgeResult { AC, WA, TLE, MLE, RE }

class TestCase {
    private final String input;
    private final String expectedOutput;

    public TestCase(String input, String expectedOutput) {
        this.input = input;
        this.expectedOutput = expectedOutput;
    }

    public String getInput() { return input; }
    public String getExpectedOutput() { return expectedOutput; }
}

class Problem {
    private final String id;
    private final String title;
    private final List<TestCase> testCases;
    private final long timeLimitMs;

    public Problem(String id, String title, List<TestCase> testCases, long timeLimitMs) {
        this.id = id;
        this.title = title;
        this.testCases = testCases;
        this.timeLimitMs = timeLimitMs;
    }

    public String getId() { return id; }
    public String getTitle() { return title; }
    public List<TestCase> getTestCases() { return testCases; }
    public long getTimeLimitMs() { return timeLimitMs; }
}

class ExecutionResult {
    private final String output;
    private final boolean isSuccess;
    private final long timeUsedMs;

    public ExecutionResult(String output, boolean isSuccess, long timeUsedMs) {
        this.output = output;
        this.isSuccess = isSuccess;
        this.timeUsedMs = timeUsedMs;
    }

    public String getOutput() { return output; }
    public boolean isSuccess() { return isSuccess; }
    public long getTimeUsedMs() { return timeUsedMs; }
}

// ─── STRATEGY PATTERN (SANDBOX EXECUTOR) ─────────────────────────────────────
interface CodeRunner {
    ExecutionResult execute(String code, String input, long timeoutMs);
}

class PythonRunner implements CodeRunner {
    @Override
    public ExecutionResult execute(String code, String input, long timeoutMs) {
        if (code.contains("syntax_error")) {
            return new ExecutionResult("SyntaxError: invalid syntax", false, 10);
        }
        if (code.contains("infinite_loop")) {
            return new ExecutionResult("Timeout", false, timeoutMs + 50);
        }
        // Simulating matching output
        return new ExecutionResult(input.trim(), true, 45);
    }
}

class JavaRunner implements CodeRunner {
    @Override
    public ExecutionResult execute(String code, String input, long timeoutMs) {
        if (code.contains("compile_error")) {
            return new ExecutionResult("Compilation failed", false, 5);
        }
        return new ExecutionResult(input.trim(), true, 30);
    }
}

// ─── OBJECT POOL PATTERN (REUSABLE SANDBOXES) ────────────────────────────────
class PoolExhaustedException extends RuntimeException {
    public PoolExhaustedException(String message) { super(message); }
}

// An expensive isolated environment. It is created once, reset on release, and reused.
class Sandbox {
    private final String id;
    private String scratch = "";
    private int executions = 0;

    public Sandbox(String id) { this.id = id; }

    public ExecutionResult execute(CodeRunner runner, String code, String input, long timeoutMs) {
        executions++;
        scratch = input; // leftover state that reset() must wipe
        return runner.execute(code, input, timeoutMs);
    }

    public void reset() { scratch = ""; }
    public boolean isClean() { return scratch.isEmpty(); }
    public String getId() { return id; }
    public int getExecutions() { return executions; }
}

class SandboxPool {
    private final BlockingQueue<Sandbox> idle;
    private final List<Sandbox> all = new ArrayList<>();

    public SandboxPool(int size) {
        if (size < 1) throw new IllegalArgumentException("pool size must be at least 1");
        idle = new ArrayBlockingQueue<>(size);
        for (int i = 1; i <= size; i++) {
            Sandbox sandbox = new Sandbox("SBX-" + i);
            all.add(sandbox);
            idle.add(sandbox);
        }
    }

    // timeoutMs <= 0 fails fast, a positive value blocks up to that long for a release.
    public Sandbox acquire(long timeoutMs) {
        try {
            Sandbox sandbox = timeoutMs <= 0 ? idle.poll() : idle.poll(timeoutMs, TimeUnit.MILLISECONDS);
            if (sandbox == null) {
                throw new PoolExhaustedException("all " + all.size() + " sandboxes are busy");
            }
            return sandbox;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new PoolExhaustedException("interrupted while waiting for a sandbox");
        }
    }

    public synchronized void release(Sandbox sandbox) {
        if (!all.contains(sandbox) || idle.contains(sandbox)) return; // foreign or double release
        sandbox.reset();
        idle.offer(sandbox);
    }

    public int available() { return idle.size(); }
    public int totalExecutions() {
        int total = 0;
        for (Sandbox sandbox : all) total += sandbox.getExecutions();
        return total;
    }
}

class Submission {
    private final String id;
    private final String userId;
    private final String problemId;
    private final String code;
    private final String language;
    private JudgeResult result = JudgeResult.WA;

    public Submission(String id, String userId, String problemId, String code, String language) {
        this.id = id;
        this.userId = userId;
        this.problemId = problemId;
        this.code = code;
        this.language = language;
    }

    public String getId() { return id; }
    public String getUserId() { return userId; }
    public String getProblemId() { return problemId; }
    public String getCode() { return code; }
    public String getLanguage() { return language; }
    public JudgeResult getResult() { return result; }
    public void setResult(JudgeResult result) { this.result = result; }
}

// ─── OBSERVER PATTERN (LEADERBOARDS & STATS) ─────────────────────────────────
interface SubmissionObserver {
    void onSubmissionJudged(Submission submission);
}

class LeaderboardUpdater implements SubmissionObserver {
    private final Map<String, Integer> userPoints = new ConcurrentHashMap<>();

    @Override
    public void onSubmissionJudged(Submission submission) {
        if (submission.getResult() == JudgeResult.AC) {
            userPoints.merge(submission.getUserId(), 10, Integer::sum);
            System.out.println(String.format("[Leaderboard] User %s scored +10 points! Total: %d", 
                    submission.getUserId(), userPoints.get(submission.getUserId())));
        }
    }
}

class UserStatManager implements SubmissionObserver {
    private final Map<String, Set<String>> userSolvedProblems = new ConcurrentHashMap<>();

    @Override
    public void onSubmissionJudged(Submission submission) {
        if (submission.getResult() == JudgeResult.AC) {
            userSolvedProblems.computeIfAbsent(submission.getUserId(), k -> ConcurrentHashMap.newKeySet())
                    .add(submission.getProblemId());
            System.out.println(String.format("[Stats] User %s has now solved %d unique problem(s).",
                    submission.getUserId(), userSolvedProblems.get(submission.getUserId()).size()));
        }
    }
}

class JudgeEngine {
    private final Map<String, Problem> problems = new ConcurrentHashMap<>();
    private final Map<String, CodeRunner> runners = new ConcurrentHashMap<>();
    private final List<SubmissionObserver> observers = new CopyOnWriteArrayList<>();
    private final ExecutorService evaluationExecutor = Executors.newFixedThreadPool(4);
    private final SandboxPool sandboxPool;
    private final long acquireTimeoutMs;

    public JudgeEngine(int poolSize, long acquireTimeoutMs) {
        this.sandboxPool = new SandboxPool(poolSize);
        this.acquireTimeoutMs = acquireTimeoutMs;
        runners.put("python", new PythonRunner());
        runners.put("java", new JavaRunner());
    }

    public SandboxPool getSandboxPool() { return sandboxPool; }

    public void addProblem(Problem p) { problems.put(p.getId(), p); }
    public void addObserver(SubmissionObserver obs) { observers.add(obs); }

    public void submit(Submission submission) {
        System.out.println("[JudgeEngine] Submission " + submission.getId() + " queued for execution...");
        evaluationExecutor.submit(() -> evaluate(submission));
    }

    private void evaluate(Submission submission) {
        Problem problem = problems.get(submission.getProblemId());
        CodeRunner runner = runners.get(submission.getLanguage().toLowerCase());

        if (problem == null || runner == null) {
            submission.setResult(JudgeResult.RE);
            notifyObservers(submission);
            return;
        }

        Sandbox sandbox;
        try {
            sandbox = sandboxPool.acquire(acquireTimeoutMs);
        } catch (PoolExhaustedException e) {
            System.out.println("[JudgeEngine] Submission " + submission.getId() + " could not get a sandbox: " + e.getMessage());
            submission.setResult(JudgeResult.RE);
            notifyObservers(submission);
            return;
        }

        JudgeResult finalResult;
        try {
            finalResult = judge(sandbox, runner, problem, submission);
        } finally {
            sandboxPool.release(sandbox);
        }

        submission.setResult(finalResult);
        System.out.println(String.format("[JudgeEngine] Submission %s judged: %s", submission.getId(), finalResult));
        notifyObservers(submission);
    }

    private JudgeResult judge(Sandbox sandbox, CodeRunner runner, Problem problem, Submission submission) {
        JudgeResult finalResult = JudgeResult.AC;
        for (TestCase tc : problem.getTestCases()) {
            ExecutionResult execRes = sandbox.execute(runner, submission.getCode(), tc.getInput(), problem.getTimeLimitMs());

            if (!execRes.isSuccess()) {
                if (execRes.getOutput().contains("Timeout")) {
                    finalResult = JudgeResult.TLE;
                } else {
                    finalResult = JudgeResult.RE;
                }
                break;
            }

            if (execRes.getTimeUsedMs() > problem.getTimeLimitMs()) {
                finalResult = JudgeResult.TLE;
                break;
            }

            if (!execRes.getOutput().equals(tc.getExpectedOutput())) {
                finalResult = JudgeResult.WA;
                break;
            }
        }
        return finalResult;
    }

    private void notifyObservers(Submission submission) {
        for (SubmissionObserver obs : observers) {
            obs.onSubmissionJudged(submission);
        }
    }

    public void shutdown() {
        evaluationExecutor.shutdown();
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== Online Judge Simulation ===");
        JudgeEngine engine = new JudgeEngine(2, 2000); // two reusable sandboxes
        
        LeaderboardUpdater leaderboard = new LeaderboardUpdater();
        UserStatManager stats = new UserStatManager();
        engine.addObserver(leaderboard);
        engine.addObserver(stats);

        List<TestCase> testCases = Arrays.asList(
            new TestCase("2 3", "5"),
            new TestCase("10 20", "30")
        );
        Problem sumProblem = new Problem("PROB-1", "Sum of Two Numbers", testCases, 1000);
        engine.addProblem(sumProblem);

        // Client Submissions
        Submission sub1 = new Submission("SUB-101", "User-A", "PROB-1", "def sum(a,b): return a+b", "python");
        Submission sub2 = new Submission("SUB-102", "User-A", "PROB-1", "while True: pass # infinite_loop", "python");

        Submission sub3 = new Submission("SUB-103", "User-B", "PROB-1", "def sum(a,b): return a+b", "python");

        engine.submit(sub1);
        engine.submit(sub2);
        engine.submit(sub3);

        Thread.sleep(1000);
        engine.shutdown();

        SandboxPool used = engine.getSandboxPool();
        System.out.println("Pool after 3 submissions: idle=" + used.available() + " of 2, executions across reused sandboxes=" + used.totalExecutions());

        // Exhaustion handling: a pool of one fails fast when empty, then reuses the released sandbox.
        SandboxPool tiny = new SandboxPool(1);
        Sandbox first = tiny.acquire(0);
        try {
            tiny.acquire(0);
        } catch (PoolExhaustedException e) {
            System.out.println("Exhausted as expected: " + e.getMessage());
        }
        tiny.release(first);
        Sandbox again = tiny.acquire(0);
        System.out.println("Reused same sandbox: " + (again == first) + ", clean after release: " + again.isClean());
        tiny.release(again);
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum JudgeResult { AC, WA, TLE, MLE, RE }

export class TestCase {
  constructor(public readonly input: string, public readonly expectedOutput: string) {}
}

export class Problem {
  constructor(
    public readonly id: string,
    public readonly title: string,
    public readonly testCases: TestCase[],
    public readonly timeLimitMs: number
  ) {}
}

export class ExecutionResult {
  constructor(
    public readonly output: string,
    public readonly isSuccess: boolean,
    public readonly timeUsedMs: number
  ) {}
}

// ─── STRATEGY PATTERN ────────────────────────────────────────────────────────
export interface CodeRunner {
  execute(code: string, input: string, timeoutMs: number): Promise<ExecutionResult>;
}

export class PythonRunner implements CodeRunner {
  public async execute(code: string, input: string, timeoutMs: number): Promise<ExecutionResult> {
    if (code.includes("syntax_error")) {
      return new ExecutionResult("SyntaxError", false, 10);
    }
    if (code.includes("infinite_loop")) {
      return new ExecutionResult("Timeout", false, timeoutMs + 100);
    }
    return new ExecutionResult(input.trim(), true, 40);
  }
}

// ─── OBJECT POOL PATTERN (REUSABLE SANDBOXES) ────────────────────────────────
export class PoolExhaustedError extends Error {}

// An expensive isolated environment. It is created once, reset on release, and reused.
export class Sandbox {
  private scratch = "";
  public executions = 0;

  constructor(public readonly id: string) {}

  public execute(runner: CodeRunner, code: string, input: string, timeoutMs: number): Promise<ExecutionResult> {
    this.executions++;
    this.scratch = input; // leftover state that reset() must wipe
    return runner.execute(code, input, timeoutMs);
  }

  public reset(): void { this.scratch = ""; }
  public isClean(): boolean { return this.scratch === ""; }
}

export class SandboxPool {
  private readonly all: Sandbox[] = [];
  private readonly idle: Sandbox[] = [];
  private readonly waiters: Array<{ resolve: (s: Sandbox) => void; timer: ReturnType<typeof setTimeout> }> = [];

  constructor(size: number) {
    if (size < 1) throw new Error("pool size must be at least 1");
    for (let i = 1; i <= size; i++) {
      const sandbox = new Sandbox("SBX-" + i);
      this.all.push(sandbox);
      this.idle.push(sandbox);
    }
  }

  // timeoutMs <= 0 fails fast, a positive value waits up to that long for a release.
  public acquire(timeoutMs: number): Promise<Sandbox> {
    const sandbox = this.idle.shift();
    if (sandbox) return Promise.resolve(sandbox);
    if (timeoutMs <= 0) {
      return Promise.reject(new PoolExhaustedError("all " + this.all.length + " sandboxes are busy"));
    }
    return new Promise((resolve, reject) => {
      const waiter = {
        resolve,
        timer: setTimeout(() => {
          this.waiters.splice(this.waiters.indexOf(waiter), 1);
          reject(new PoolExhaustedError("timed out waiting for a sandbox"));
        }, timeoutMs),
      };
      this.waiters.push(waiter);
    });
  }

  public release(sandbox: Sandbox): void {
    if (!this.all.includes(sandbox) || this.idle.includes(sandbox)) return; // foreign or double release
    sandbox.reset();
    const waiter = this.waiters.shift();
    if (waiter) {
      clearTimeout(waiter.timer);
      waiter.resolve(sandbox); // hand it straight to the longest waiting caller
    } else {
      this.idle.push(sandbox);
    }
  }

  public available(): number { return this.idle.length; }
  public totalExecutions(): number { return this.all.reduce((sum, s) => sum + s.executions, 0); }
}

export class Submission {
  public result: JudgeResult = JudgeResult.WA;

  constructor(
    public readonly id: string,
    public readonly userId: string,
    public readonly problemId: string,
    public readonly code: string,
    public readonly language: string
  ) {}
}

// ─── OBSERVER PATTERN ────────────────────────────────────────────────────────
export interface SubmissionObserver {
  onSubmissionJudged(submission: Submission): void;
}

export class LeaderboardUpdater implements SubmissionObserver {
  private userPoints = new Map<string, number>();

  public onSubmissionJudged(submission: Submission): void {
    if (submission.result === JudgeResult.AC) {
      this.userPoints.set(submission.userId, (this.userPoints.get(submission.userId) || 0) + 10);
      console.log(\`[Leaderboard] User \${submission.userId} scored +10! Total: \${this.userPoints.get(submission.userId)}\`);
    }
  }
}

export class JudgeEngine {
  private problems = new Map<string, Problem>();
  private runners = new Map<string, CodeRunner>();
  private observers: SubmissionObserver[] = [];

  public readonly sandboxPool: SandboxPool;

  constructor(poolSize: number, private readonly acquireTimeoutMs: number) {
    this.sandboxPool = new SandboxPool(poolSize);
    this.runners.set("python", new PythonRunner());
  }

  public addProblem(p: Problem): void { this.problems.set(p.id, p); }
  public addObserver(obs: SubmissionObserver): void { this.observers.push(obs); }

  public async submit(submission: Submission): Promise<void> {
    const problem = this.problems.get(submission.problemId);
    const runner = this.runners.get(submission.language.toLowerCase());

    if (!problem || !runner) {
      submission.result = JudgeResult.RE;
      this.notifyObservers(submission);
      return;
    }

    let sandbox: Sandbox;
    try {
      sandbox = await this.sandboxPool.acquire(this.acquireTimeoutMs);
    } catch (e) {
      console.log(\`[JudgeEngine] \${submission.id} could not get a sandbox: \${(e as Error).message}\`);
      submission.result = JudgeResult.RE;
      this.notifyObservers(submission);
      return;
    }

    let finalResult: JudgeResult;
    try {
      finalResult = await this.judge(sandbox, runner, problem, submission);
    } finally {
      this.sandboxPool.release(sandbox);
    }

    submission.result = finalResult;
    this.notifyObservers(submission);
  }

  private async judge(sandbox: Sandbox, runner: CodeRunner, problem: Problem, submission: Submission): Promise<JudgeResult> {
    for (const tc of problem.testCases) {
      const res = await sandbox.execute(runner, submission.code, tc.input, problem.timeLimitMs);
      if (!res.isSuccess) {
        return res.output === "Timeout" ? JudgeResult.TLE : JudgeResult.RE;
      }
      if (res.timeUsedMs > problem.timeLimitMs) return JudgeResult.TLE;
      if (res.output !== tc.expectedOutput) return JudgeResult.WA;
    }
    return JudgeResult.AC;
  }

  private notifyObservers(submission: Submission): void {
    this.observers.forEach((obs) => obs.onSubmissionJudged(submission));
  }
}

export async function runDriver(): Promise<void> {
  console.log("=== ONLINE JUDGE SIMULATION (TypeScript) ===");
  const engine = new JudgeEngine(2, 2000); // two reusable sandboxes
  engine.addObserver(new LeaderboardUpdater());
  engine.addObserver({
    onSubmissionJudged: (s) => console.log(\`[Verdict] \${s.id} -> \${JudgeResult[s.result]}\`),
  });

  // The stub PythonRunner echoes stdin, so an echo solution satisfies this test case.
  engine.addProblem(new Problem("P-1", "Echo Number", [new TestCase("5", "5")], 1000));

  // Three concurrent submissions share two sandboxes, so the third waits for a release.
  await Promise.all([
    engine.submit(new Submission("S-101", "User-TS", "P-1", "print(input())", "python")),
    engine.submit(new Submission("S-102", "User-TS", "P-1", "while True: infinite_loop", "python")),
    engine.submit(new Submission("S-103", "User-TS", "P-1", "syntax_error(", "python")),
  ]);
  const pool = engine.sandboxPool;
  console.log(\`Pool after 3 submissions: idle=\${pool.available()} of 2, executions across reused sandboxes=\${pool.totalExecutions()}\`);

  // Exhaustion handling: a pool of one fails fast when empty, then reuses the released sandbox.
  const tiny = new SandboxPool(1);
  const first = await tiny.acquire(0);
  try {
    await tiny.acquire(0);
  } catch (e) {
    console.log("Exhausted as expected: " + (e as Error).message);
  }
  tiny.release(first);
  const again = await tiny.acquire(0);
  console.log(\`Reused same sandbox: \${again === first}, clean after release: \${again.isClean()}\`);
  tiny.release(again);
  console.log("=== ONLINE JUDGE SIMULATION COMPLETE ===");
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import queue
import threading
import time
from enum import Enum

class JudgeResult(Enum):
    AC = 1
    WA = 2
    TLE = 3
    MLE = 4
    RE = 5

class TestCase:
    def __init__(self, input_data: str, expected_output: str):
        self.input = input_data
        self.expected_output = expected_output

class Problem:
    def __init__(self, problem_id: str, title: str, test_cases: list, time_limit_ms: int):
        self.id = problem_id
        self.title = title
        self.test_cases = test_cases
        self.time_limit_ms = time_limit_ms

class ExecutionResult:
    def __init__(self, output: str, is_success: bool, time_used_ms: int):
        self.output = output
        self.is_success = is_success
        self.time_used_ms = time_used_ms

# ─── STRATEGY PATTERN ─────────────────────────────────────────────────────────
class CodeRunner:
    def execute(self, code: str, input_data: str, timeout_ms: int) -> ExecutionResult: pass

class PythonRunner(CodeRunner):
    def execute(self, code: str, input_data: str, timeout_ms: int) -> ExecutionResult:
        if "syntax_error" in code:
            return ExecutionResult("SyntaxError", False, 10)
        if "infinite_loop" in code:
            return ExecutionResult("Timeout", False, timeout_ms + 100)
        return ExecutionResult(input_data.strip(), True, 30)

# ─── OBJECT POOL PATTERN (REUSABLE SANDBOXES) ─────────────────────────────────
class PoolExhaustedError(Exception):
    pass

# An expensive isolated environment. It is created once, reset on release, and reused.
class Sandbox:
    def __init__(self, sandbox_id: str):
        self.id = sandbox_id
        self.executions = 0
        self._scratch = ""

    def execute(self, runner: CodeRunner, code: str, input_data: str, timeout_ms: int) -> ExecutionResult:
        self.executions += 1
        self._scratch = input_data  # leftover state that reset() must wipe
        return runner.execute(code, input_data, timeout_ms)

    def reset(self):
        self._scratch = ""

    def is_clean(self) -> bool:
        return self._scratch == ""

class SandboxPool:
    def __init__(self, size: int):
        if size < 1:
            raise ValueError("pool size must be at least 1")
        self._all = [Sandbox(f"SBX-{i}") for i in range(1, size + 1)]
        self._idle = queue.Queue(maxsize=size)
        self._lock = threading.Lock()
        for sandbox in self._all:
            self._idle.put_nowait(sandbox)

    # timeout_ms <= 0 fails fast, a positive value blocks up to that long for a release.
    def acquire(self, timeout_ms: int) -> Sandbox:
        try:
            if timeout_ms <= 0:
                return self._idle.get_nowait()
            return self._idle.get(timeout=timeout_ms / 1000.0)
        except queue.Empty:
            raise PoolExhaustedError(f"all {len(self._all)} sandboxes are busy")

    def release(self, sandbox: Sandbox):
        with self._lock:
            if sandbox not in self._all or sandbox in list(self._idle.queue):
                return  # foreign or double release
            sandbox.reset()
            self._idle.put_nowait(sandbox)

    def available(self) -> int:
        return self._idle.qsize()

    def total_executions(self) -> int:
        return sum(s.executions for s in self._all)

class Submission:
    def __init__(self, sub_id: str, user_id: str, problem_id: str, code: str, language: str):
        self.id = sub_id
        self.user_id = user_id
        self.problem_id = problem_id
        self.code = code
        self.language = language
        self.result = JudgeResult.WA

class SubmissionObserver:
    def on_submission_judged(self, submission: Submission): pass

class LeaderboardUpdater(SubmissionObserver):
    def __init__(self):
        self.points = {}
        self._lock = threading.Lock()

    def on_submission_judged(self, submission: Submission):
        if submission.result == JudgeResult.AC:
            with self._lock:
                self.points[submission.user_id] = self.points.get(submission.user_id, 0) + 10
            print(f"[Leaderboard] User {submission.user_id} solved problem! Points: {self.points[submission.user_id]}")

class UserStatManager(SubmissionObserver):
    def __init__(self):
        self.solved = {}
        self._lock = threading.Lock()

    def on_submission_judged(self, submission: Submission):
        if submission.result == JudgeResult.AC:
            with self._lock:
                if submission.user_id not in self.solved:
                    self.solved[submission.user_id] = set()
                problem_id = submission.problem_id if hasattr(submission, "problem_id") else submission.problemId
                self.solved[submission.user_id].add(problem_id)
            print(f"[Stats] User {submission.user_id} has now solved {len(self.solved[submission.user_id])} unique problem(s).")

class JudgeEngine:
    def __init__(self, pool_size: int = 4, acquire_timeout_ms: int = 2000):
        self.problems = {}
        self.runners = {"python": PythonRunner()}
        self.observers = []
        self._lock = threading.Lock()
        self.sandbox_pool = SandboxPool(pool_size)
        self.acquire_timeout_ms = acquire_timeout_ms

    def add_problem(self, p: Problem):
        self.problems[p.id] = p

    def add_observer(self, obs: SubmissionObserver):
        self.observers.append(obs)

    def submit(self, submission: Submission):
        t = threading.Thread(target=self._evaluate, args=(submission,))
        t.start()

    def _evaluate(self, submission: Submission):
        problem = self.problems.get(submission.problemId) if hasattr(submission, 'problemId') else self.problems.get(submission.problem_id)
        runner = self.runners.get(submission.language.lower())

        if not problem or not runner:
            submission.result = JudgeResult.RE
            self._notify(submission)
            return

        try:
            sandbox = self.sandbox_pool.acquire(self.acquire_timeout_ms)
        except PoolExhaustedError as e:
            print(f"[JudgeEngine] Submission {submission.id} could not get a sandbox: {e}")
            submission.result = JudgeResult.RE
            self._notify(submission)
            return

        try:
            final_res = self._judge(sandbox, runner, problem, submission)
        finally:
            self.sandbox_pool.release(sandbox)

        submission.result = final_res
        self._notify(submission)

    def _judge(self, sandbox: Sandbox, runner: CodeRunner, problem: Problem, submission: Submission) -> JudgeResult:
        for tc in problem.test_cases:
            res = sandbox.execute(runner, submission.code, tc.input, problem.time_limit_ms)
            if not res.is_success:
                return JudgeResult.TLE if res.output == "Timeout" else JudgeResult.RE
            if res.time_used_ms > problem.time_limit_ms:
                return JudgeResult.TLE
            if res.output != tc.expected_output:
                return JudgeResult.WA
        return JudgeResult.AC

    def _notify(self, submission: Submission):
        for obs in self.observers:
            obs.on_submission_judged(submission)

    def shutdown(self):
        pass
if __name__ == "__main__":
    print("=" * 70)
    print("           ONLINE JUDGE SYSTEM SIMULATION STARTED")
    print("=" * 70)

    print("\\n[Boot] Initializing Judge Engine...")
    engine = JudgeEngine(pool_size=2)  # two reusable sandboxes

    print("[Boot] Registering Observers...")
    leaderboard = LeaderboardUpdater()
    stats = UserStatManager()

    engine.add_observer(leaderboard)
    engine.add_observer(stats)

    print("[Boot] Creating Problem Catalog...")

    test_cases = [
        TestCase("2 3", "5"),
        TestCase("10 20", "30")
    ]

    sum_problem = Problem(
        "PROB-1",
        "Sum of Two Numbers",
        test_cases,
        1000
    )

    engine.add_problem(sum_problem)

    print(f"[Problem Added] {sum_problem.id} -> {sum_problem.title}")
    print(f"[Problem Metadata] TestCases={len(test_cases)}, TimeLimit={sum_problem.time_limit_ms}ms")

    print("\\n" + "-" * 70)
    print("               ACCEPTED SUBMISSION TEST")
    print("-" * 70)

    sub1 = Submission(
        "SUB-101",
        "User-A",
        "PROB-1",
        "def sum(a,b): return a+b",
        "python"
    )

    print(f"[Submission Created] ID={sub1.id}")
    print(f"[User] {sub1.user_id}")
    print(f"[Problem] {sub1.problem_id}")
    print(f"[Language] {sub1.language}")

    engine.submit(sub1)

    print("\\n" + "-" * 70)
    print("               TIME LIMIT EXCEEDED TEST")
    print("-" * 70)

    sub2 = Submission(
        "SUB-102",
        "User-A",
        "PROB-1",
        "while True: pass # infinite_loop",
        "python"
    )

    print(f"[Submission Created] ID={sub2.id}")
    print(f"[User] {sub2.user_id}")
    print(f"[Problem] {sub2.problem_id}")
    print(f"[Language] {sub2.language}")

    engine.submit(sub2)

    sub3 = Submission("SUB-103", "User-B", "PROB-1", "def sum(a,b): return a+b", "python")
    engine.submit(sub3)

    print("\\n[System] Waiting for async judge workers to finish...")
    time.sleep(1.0)

    print("\\n" + "=" * 70)
    print("                    FINAL SYSTEM STATE")
    print("=" * 70)

    print(f"\\n[Leaderboard Snapshot]")
    print(leaderboard.points)

    print(f"\\n[User Stats Snapshot]")
    print(stats.solved)

    engine.shutdown()

    pool = engine.sandbox_pool
    print(f"\\n[Pool] After 3 submissions: idle={pool.available()} of 2, executions across reused sandboxes={pool.total_executions()}")

    # Exhaustion handling: a pool of one fails fast when empty, then reuses the released sandbox.
    tiny = SandboxPool(1)
    first = tiny.acquire(0)
    try:
        tiny.acquire(0)
    except PoolExhaustedError as e:
        print(f"[Pool] Exhausted as expected: {e}")
    tiny.release(first)
    again = tiny.acquire(0)
    print(f"[Pool] Reused same sandbox: {again is first}, clean after release: {again.is_clean()}")
    tiny.release(again)

    print("\\n[Shutdown] Judge Engine stopped successfully.")
    print("=" * 70)
`;

export const content: ProblemContent = {
  slug: "27-online-judge",
  quickCard: {
    kind: "lld",
    entities: [
      "JudgeEngine",
      "Problem",
      "Submission",
      "CodeRunner",
      "SandboxPool",
      "Sandbox",
      "SubmissionObserver",
      "LeaderboardUpdater",
    ],
    patterns: [
      { pattern: "Strategy", where: "`CodeRunner` with `PythonRunner` and `JavaRunner` makes a new language one runner class and a map entry." },
      { pattern: "Object Pool", where: "`SandboxPool` lends a bounded set of reusable `Sandbox` objects, fails fast or waits when empty, and resets each on release." },
      { pattern: "Observer", where: "`SubmissionObserver` pushes judged results to `LeaderboardUpdater` and `UserStatManager` without the judge loop knowing them." },
    ],
    keyIdea: "The verdict is the first failing test case, not an aggregate, so evaluation short-circuits on AC, WA, TLE or RE. `submit()` only enqueues onto a bounded thread pool and returns, and each judge worker must borrow one of a fixed number of pooled sandboxes.",
    hazard: "A contest submission storm or an infinite loop starving the machine. Four threads plus a bounded `SandboxPool` cap concurrent runs, each run is aborted as TLE at `timeLimitMs`, and code runs in isolated containers.",
    extensions: [
      "Add a language as one more `CodeRunner` registered in the `runners` map.",
      "Enforce a memory limit per run so the existing MLE verdict is actually produced.",
      "Add a contest ranking board as another observer without touching `evaluate()`.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why does the blueprint need both a four thread executor and a SandboxPool?",
        answer: "They cap different things. The fixed thread pool in JudgeEngine limits how many evaluate calls run at once, and its queue is unbounded so a contest storm waits there. The SandboxPool limits the expensive isolated environments. If the pool is smaller than four, extra workers block in acquire, and with a timeout they fail the submission. Keeping them separate lets you tune workers and sandboxes on their own, but if they drift apart you waste threads or reject work.",
        level: "senior",
      },
      {
        question: "evaluate gives RE when acquire throws PoolExhaustedException. Is that right?",
        answer: "It is a weak choice. The user's code never ran, so a runtime error verdict blames them for a capacity problem. In evaluate I would add a separate JudgeResult such as SYSTEM_ERROR, or requeue the submission and retry later. Observers then must ignore it, so LeaderboardUpdater only reacts to AC anyway. The seam is small, because only the catch block and the enum change. The cost is that clients must handle a verdict that is not a final grade.",
        level: "senior",
      },
      {
        question: "What happens if runner.execute throws inside judge?",
        answer: "The finally block in evaluate still releases the sandbox, so the pool does not leak. But the exception then escapes the task, and the executor swallows it inside the Future that submit ignores. The Submission keeps its default WA result and observers are never notified. I would wrap the judge call in a catch that sets RE and still calls notifyObservers. It is a real gap in the blueprint, and a good test is a fake CodeRunner that throws.",
        level: "staff",
      },
      {
        question: "How does SandboxPool.release protect against a double release, and what does it cost?",
        answer: "release is synchronized and returns early when the sandbox is not in the all list or is already in the idle queue. Without that check, a double release would put one Sandbox in the queue twice and two workers could then run in it at once. The checks use contains on a list and a queue, which are linear, but pool sizes are small. A cleaner version is an in use set, or a lease object whose close method can only run once.",
        level: "staff",
      },
      {
        question: "Sandbox.reset wipes scratch. Why is that the pool's job and not the caller's?",
        answer: "Reuse is only safe if one submission cannot see another's leftovers. Sandbox.execute stores the input in scratch, which stands in for files and processes. SandboxPool.release calls reset before offering the sandbox back, so a caller cannot forget it. The test is to run two submissions through a pool of one and assert isClean is true after release, which main already does. In a real system reset might be too slow, so you would recycle a container after N runs.",
        level: "senior",
      },
      {
        question: "Where does a memory limit go, since MLE is in the enum but never produced?",
        answer: "The seam is CodeRunner. ExecutionResult would gain a memory field, and each runner reports it. Then judge adds a check next to the existing time check and returns MLE on the first test over the limit. Problem needs a memoryLimitKb field beside timeLimitMs. JudgeEngine.evaluate and the pool stay unchanged. The real enforcement belongs in the container cgroup, so the result field only reports what the sandbox already killed.",
        level: "senior",
      },
      {
        question: "Contest traffic grows 10x and the judge moves to many machines. What changes?",
        answer: "The in process executor queue and the SandboxPool become local to each machine, so submit would write to a durable queue and each machine runs workers pulling from it. Each worker keeps its own SandboxPool sized to its cores. Result writes must be idempotent, because a crashed worker's job is redelivered and could be judged twice. LeaderboardUpdater and UserStatManager hold in memory maps, so they would move to a shared store with the same merge on submission id.",
        level: "staff",
      },
      {
        question: "How do you test a TLE verdict and pool exhaustion without sleeping?",
        answer: "PythonRunner already fakes a timeout when the code contains infinite_loop, returning time above the limit, so judge produces TLE instantly. For exhaustion, build a SandboxPool of one, acquire with timeout 0, and assert the second acquire throws PoolExhaustedException, as the main method does. For races, use a runner that blocks on a latch, submit more tasks than sandboxes, and assert available never goes below zero and ends at the pool size.",
        level: "senior",
      },
    ],
  },
  title: "Online Judge (LeetCode-lite)",
  order: 27,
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
              <li><strong>Sandbox Execution Strategies (Strategy Pattern)</strong>: Dynamic code evaluation matching code dialects (Python, Java) via clean sandbox interfaces.</li>
              <li><strong>Aggregate Test Case Evaluation</strong>: Evaluate sandboxed stdout/stderr output against expected outcomes, yielding AC, WA, TLE, or RE results.</li>
              <li><strong>Asynchronous Execution Worker Pools</strong>: Offload judge tasks asynchronously using multi-threaded pools to prevent main-thread blockages.</li>
              <li><strong>Reusable Sandbox Pool (Object Pool Pattern)</strong>: Borrow a bounded, configurable number of pre-built sandboxes, wipe each one on release, and surface exhaustion clearly.</li>
              <li><strong>Leaderboard & Stats Pipelines (Observer Pattern)</strong>: Push real-time stats updates and award points upon successful execution.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Automatic Anti-Plagiarism Scanner</strong>: Bypasses complex lexical analysis matching structural tokens or abstract syntax trees (ASTs).</li>
              <li><strong>No Advanced Peer Review Forum</strong>: Out-of-scope to build social commenting forums or collaborative code reviews.</li>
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
          <p>The judge engine owns the problem catalogue, a map of language runners, a thread pool that evaluates submissions asynchronously, and a <code>SandboxPool</code> that lends reusable <code>Sandbox</code> objects to those workers. Each language sits behind a <code>CodeRunner</code> strategy, and results fan out to observers that update the leaderboard and user stats. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Online Judge (LeetCode-lite)  ·  UML Class Diagram
========================================================================================================

                                      ┌─────────────────────────────────────────────────┐
                                      │                   JudgeEngine                   │
                                      ├─────────────────────────────────────────────────┤
                                      │ - problems: Map<String, Problem>                │
                                      │ - runners: Map<String, CodeRunner>              │
                                      │ - observers: List<SubmissionObserver>           │
                                      │ - evaluationExecutor: ExecutorService           │
                                      │ - sandboxPool: SandboxPool                      │
                                      ├─────────────────────────────────────────────────┤
                                      │ + submit(submission): void  «async»             │
                                      │ - evaluate(submission): void  «AHA first-fail»  │
                                      │ + addObserver(o): void                          │
                                      └────────────────────────┬────────────────────────┘
                                                               │
                            ┌──────────────────────────────────┴──────────────────────────────────┐
                            │ runs-via                                                            │ notifies
                            ▼                                                                     ▼
  ┌───────────────────────────────────────────────────┐                      ┌─────────────────────────────────────────┐
  │                    «interface»                    │                      │               «interface»               │
  │                    CodeRunner                     │                      │           SubmissionObserver            │
  ├───────────────────────────────────────────────────┤                      ├─────────────────────────────────────────┤
  │ + execute(code, input, timeout): ExecutionResult  │                      │ + onSubmissionJudged(submission): void  │
  └─────────────────────────△─────────────────────────┘                      └────────────────────△────────────────────┘
                 implements ┊                                                                     ┊
                   ┌────────┴─────────────────────────────┐                                       ┊
                   ┊                                      ┊                                       ┊
  ┌────────────────┴────────────────┐    ┌────────────────┴────────────────┐           implements ┊
  │          PythonRunner           │    │           JavaRunner            │                      ┊
  ├─────────────────────────────────┤    ├─────────────────────────────────┤                      ┊
  │ + execute(..): ExecutionResult  │    │ + execute(..): ExecutionResult  │                      ┊
  └─────────────────────────────────┘    └─────────────────────────────────┘                      ┊
                                                                            ┌─────────────────────┴──────────────────────────┐
                                                                            ┊                                                ┊
                                                         ┌──────────────────┴──────────────────┐    ┌────────────────────────┴────────────────────────┐
                                                         │         LeaderboardUpdater          │    │                 UserStatManager                 │
                                                         ├─────────────────────────────────────┤    ├─────────────────────────────────────────────────┤
                                                         │ - userPoints: Map<String, Integer>  │    │ - userSolvedProblems: Map<String, Set<String>>  │
                                                         ├─────────────────────────────────────┤    ├─────────────────────────────────────────────────┤
                                                         │ + onSubmissionJudged(..)            │    │ + onSubmissionJudged(..)                        │
                                                         └─────────────────────────────────────┘    └─────────────────────────────────────────────────┘

  ── Object Pool (JudgeEngine borrows one Sandbox per submission) ───────────

  ┌────────────────────────────────────────┐ lends  ┌─────────────────────────────────┐
  │              SandboxPool               │ ─────▶ │             Sandbox             │
  ├────────────────────────────────────────┤  1..n  ├─────────────────────────────────┤
  │ - idle: BlockingQueue<Sandbox>         │        │ - id: String                    │
  │ - all: List<Sandbox>                   │        │ - scratch: String               │
  ├────────────────────────────────────────┤        │ - executions: int               │
  │ + acquire(timeoutMs): Sandbox          │        ├─────────────────────────────────┤
  │ + release(sandbox): void  «resets»     │        │ + execute(runner, code, ..)     │
  │ + available(): int                     │        │ + reset(): void                 │
  │ + totalExecutions(): int               │        │ + isClean(): boolean            │
  └────────────────────────────────────────┘        └─────────────────────────────────┘
    acquire throws PoolExhaustedException when timeoutMs <= 0 and nothing is idle,
    or when a positive timeout expires.

  ── Data model ─────────────────────────────────────────────────────────────

  ┌──────────────────────────────┐     ┌──────────────────────────────────┐     ┌───────────────────────┐
  │           Problem            │     │            Submission            │     │    ExecutionResult    │
  ├──────────────────────────────┤     ├──────────────────────────────────┤     ├───────────────────────┤
  │ - id, title: String          │     │ - id, userId, problemId: String  │     │ - output: String      │
  │ - testCases: List<TestCase>  │     │ - code, language: String         │     │ - isSuccess: boolean  │
  │ - timeLimitMs: long          │     │ - result: JudgeResult            │     │ - timeUsedMs: long    │
  └──────────────────────────────┘     └──────────────────────────────────┘     └───────────────────────┘

  ┌───────────────────────────┐        ┌────────────────┐
  │         TestCase          │        │     «enum»     │
  ├───────────────────────────┤        │  JudgeResult   │
  │ - input: String           │        ├────────────────┤
  │ - expectedOutput: String  │        │ AC / WA / TLE  │
  └───────────────────────────┘        │ MLE / RE       │
                                       └────────────────┘

  AHA: verdict = FIRST failing test case (short-circuit), not an aggregate. Submit only
  enqueues onto a bounded pool; the SandboxPool size caps concurrent sandboxes (back-pressure).

  Legend:   ◆── owns    ──▶ runs/notifies    △── implements interface    ·· uses enum
`} />
          <ul>
            <li><strong>Pluggable runners</strong>: <code>CodeRunner</code> isolates sandbox execution per language, so adding a new language is a new runner and a map entry.</li>
            <li><strong>Pooled sandboxes</strong>: <code>SandboxPool</code> creates a fixed number of <code>Sandbox</code> objects up front and each judge worker borrows one for the whole submission, so setup cost is paid once and the pool size is the concurrency cap.</li>
            <li><strong>Async evaluation</strong>: submissions are judged on a bounded thread pool, so a slow or looping program never blocks the submission path.</li>
            <li><strong>Observer fan-out</strong>: a judged submission notifies <code>SubmissionObserver</code> implementations, decoupling scoring and stats from the judging loop.</li>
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
            <li><strong>Strategy Design Pattern (Sandbox Isolation)</strong>:
              Decoupling execution strategies under an independent runner interface allows new language interpreters to be introduced with zero changes to the engine lifecycle.
            </li>
            <li><strong>Object Pool Design Pattern (Sandbox Reuse)</strong>:
              <code>SandboxPool</code> holds a configurable number of <code>Sandbox</code> objects. <code>acquire</code> hands one out and fails fast when the timeout is zero or waits up to a timeout otherwise, and <code>release</code> calls <code>reset</code> so no state leaks to the next submission. See the <Link prefetch={false} href="/machine-coding/design-patterns/objectpool" className="content-internal-link">Object Pool</Link> page.
            </li>
            <li><strong>Observer Design Pattern (Statistics Updating)</strong>:
              Triggers real-time leaderboard point accruals and stats computations dynamically upon successful judgements without polluting judge loops.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>CodeRunner</code> implementations only execute code and report an <code>ExecutionResult</code>. <code>JudgeEngine</code> owns the verdict, including the time check and the output comparison against each <code>TestCase</code>. The observers own points and solved-problem statistics, so a crashing runner never touches the validation logic.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Verdict Resolution & Async Judging",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>The heart of a judge is turning many test-case executions into a single verdict, done off the request thread so the platform stays responsive under contest load.</p>
          <h3>Short-Circuit Verdict</h3>
          <ol>
            <li>Start optimistically assuming Accepted.</li>
            <li>Run each test case in order. A crash yields Runtime Error, exceeding the time limit yields Time Limit Exceeded, and an output mismatch yields Wrong Answer.</li>
            <li>The instant any test case produces a non-accepting result, stop and report it.</li>
          </ol>
          <p>The aha moment is that the verdict is the first failing test case, not an aggregate. Short-circuiting on first failure both matches real judge semantics and saves compute, since there is no point running later cases once a submission is known to be wrong.</p>
          <h3>Asynchronous Evaluation</h3>
          <p>Submitting only enqueues work onto a bounded thread pool and returns immediately, so the caller never waits for sandboxed execution. The pool size caps concurrent sandboxes, which protects the machine from a submission storm while extra submissions wait in the pool&rsquo;s unbounded queue. When judging finishes, the result is pushed to observers, so leaderboard points and solved-problem sets update without the judge loop knowing who consumes them.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Code Evaluation Lifecycle</h3>
          <ol>
            <li>User uploads code: <code>submit(userId, problemId, code, lang)</code>.</li>
            <li>Queue <code>Submission</code> into worker channel queues.</li>
            <li>Background thread claims task, fetching relevant <code>Problem</code> test criteria.</li>
            <li>Resolve the runner strategy by looking the language up in the <code>runners</code> map.</li>
            <li>Acquire a <code>Sandbox</code> from the <code>SandboxPool</code>, waiting up to the configured timeout. If none frees up, the submission ends as RE with a pool exhausted message.</li>
            <li>For each test case:
              <ol type="a">
                <li>Trigger execution in sandbox: <code>runner.execute(code, input, timeLimitMs)</code>.</li>
                <li>If execution takes longer than <code>timeLimitMs</code>, abort process returning TLE.</li>
                <li>If process errors or crashes, return RE.</li>
                <li>Compare terminal output with expected results. If mismatched, record WA.</li>
              </ol>
            </li>
            <li>Release the sandbox in a <code>finally</code> block, which resets it and returns it to the pool even if a runner crashed.</li>
            <li>If all test cases pass successfully, set status to AC and broadcast successful result to leaderboard and solved statistics observers.</li>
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
            When thousands of users submit solutions simultaneously during competitive programming contests:
          </p>
          <ul>
            <li><strong>Bounded Thread Pools</strong>: In Java, <code>submit()</code> hands each judging task to <code>Executors.newFixedThreadPool(4)</code>, following the <Link prefetch={false} href="/machine-coding/design-patterns/threadpool" className="content-internal-link">Thread Pool Pattern</Link>. At most four evaluations run at once, so sandbox runs cannot starve the machine, and the caller of <code>submit()</code> never waits for a slow runner. The pool&rsquo;s own work queue is unbounded, so a storm of submissions waits there and is not rejected. The Python blueprint instead starts one thread per submission, which is the thread-per-task shape that the pool page warns against.</li>
            <li><strong>Bounded Sandbox Pool</strong>: In Java, <code>SandboxPool</code> keeps idle sandboxes in an <code>ArrayBlockingQueue</code>, so <code>acquire</code> blocks safely with a timeout and two workers can never hold the same sandbox. <code>release</code> is <code>synchronized</code> and ignores a double or foreign release, so a sandbox cannot be queued twice. The TypeScript pool hands a released sandbox straight to the longest waiting caller on the single event loop, and the Python pool uses <code>queue.Queue</code> plus a lock around release.</li>
            <li><strong>Process Isolation</strong>: Run submissions in separate OS containers or lightweight secure runtimes.</li>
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
          <p>Clean reference designs demonstrating sandbox runner strategies, a reusable sandbox pool, async judging, and observer updates in Java, TypeScript, and Python.</p>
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
          <p>An online judge is an async worker-pool system with pluggable executors and observer-driven stats, so it connects to scheduling, notification, and task-lifecycle designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/32-job-scheduler" className="content-internal-link">Job Scheduler</Link> generalises the async worker-pool execution model used here.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/21-task-planner" className="content-internal-link">Task Planner (Jira-lite)</Link> shares the observer-driven updates on unit-of-work completion.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/15-logger-library" className="content-internal-link">Logger Library</Link> is another async producer-consumer pipeline with a bounded worker.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes each language runner an interchangeable sandbox.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/objectpool" className="content-internal-link">Object Pool</Link> lends a bounded set of reusable sandboxes to the judge workers.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> pushes judged results to leaderboard and stats.</li>
          </ul>
        </div>
      ),
    },
  ],
};
