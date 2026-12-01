import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Unit Testing Framework";
export const summary = "Design a lightweight unit testing framework (JUnit-lite) supporting test discovery via annotations, setup/teardown lifecycle, assertions, and a result reporter.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Reflection, Annotation Logic";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.lang.annotation.*;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.util.*;

@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.METHOD)
@interface Test {}

@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.METHOD)
@interface Before {}

@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.METHOD)
@interface After {}

@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.METHOD)
@interface BeforeAll {}

@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.METHOD)
@interface AfterAll {}

class Assert {
    public static void assertEquals(Object expected, Object actual) {
        if (!Objects.equals(expected, actual)) {
            throw new AssertionError("Expected " + expected + " but got " + actual);
        }
    }

    public static void assertTrue(boolean condition) {
        if (!condition) {
            throw new AssertionError("Expected true but got false");
        }
    }

    public static <T extends Throwable> void assertThrows(Class<T> expectedException, Runnable executable) {
        try {
            executable.run();
        } catch (Throwable t) {
            if (expectedException.isInstance(t)) {
                return; // Success
            }
            throw new AssertionError("Expected exception of type " + expectedException.getName() + " but got " + t.getClass().getName());
        }
        throw new AssertionError("Expected exception of type " + expectedException.getName() + " but none was thrown");
    }
}

enum TestStatus { PASS, FAIL, ERROR }

class TestResult {
    private final String name;
    private final TestStatus status;
    private final Throwable failureReason;

    public TestResult(String name, TestStatus status, Throwable failureReason) {
        this.name = name;
        this.status = status;
        this.failureReason = failureReason;
    }

    public String getName() { return name; }
    public TestStatus getStatus() { return status; }
    public Throwable getFailureReason() { return failureReason; }

    @Override
    public String toString() {
        return "TestResult{name='" + name + "', status=" + status + ", reason=" + (failureReason != null ? failureReason.toString() : "None") + "}";
    }
}

class TestRunner {
    public List<TestResult> run(Class<?> testClass) {
        List<TestResult> results = Collections.synchronizedList(new ArrayList<>());
        List<Method> testMethods = new ArrayList<>();
        List<Method> beforeMethods = new ArrayList<>();
        List<Method> afterMethods = new ArrayList<>();
        List<Method> beforeAllMethods = new ArrayList<>();
        List<Method> afterAllMethods = new ArrayList<>();

        for (Method method : testClass.getDeclaredMethods()) {
            if (method.isAnnotationPresent(Test.class)) testMethods.add(method);
            if (method.isAnnotationPresent(Before.class)) beforeMethods.add(method);
            if (method.isAnnotationPresent(After.class)) afterMethods.add(method);
            if (method.isAnnotationPresent(BeforeAll.class)) beforeAllMethods.add(method);
            if (method.isAnnotationPresent(AfterAll.class)) afterAllMethods.add(method);
        }

        try {
            // Run BeforeAll
            for (Method m : beforeAllMethods) {
                m.invoke(null); // Expect static methods
            }

            if (!testMethods.isEmpty()) {
                java.util.concurrent.ExecutorService executor = java.util.concurrent.Executors.newFixedThreadPool(4);
                try {
                    java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(testMethods.size());
                    for (Method testMethod : testMethods) {
                        executor.submit(() -> {
                            try {
                                Object instance = testClass.getDeclaredConstructor().newInstance();
                                Throwable failure = null;
                                TestStatus status = TestStatus.PASS;

                                try {
                                    // Run Before
                                    for (Method before : beforeMethods) {
                                        before.invoke(instance);
                                    }

                                    // Run Test
                                    testMethod.invoke(instance);

                                } catch (InvocationTargetException ite) {
                                    Throwable cause = ite.getCause();
                                    if (cause instanceof AssertionError) {
                                        status = TestStatus.FAIL;
                                    } else {
                                        status = TestStatus.ERROR;
                                    }
                                    failure = cause;
                                } catch (Exception e) {
                                    status = TestStatus.ERROR;
                                    failure = e;
                                } finally {
                                    // Run After
                                    try {
                                        for (Method after : afterMethods) {
                                            after.invoke(instance);
                                        }
                                    } catch (Exception e) {
                                        status = TestStatus.ERROR;
                                        failure = e;
                                    }
                                }

                                results.add(new TestResult(testMethod.getName(), status, failure));
                            } catch (Exception e) {
                                results.add(new TestResult(testMethod.getName(), TestStatus.ERROR, e));
                            } finally {
                                latch.countDown();
                            }
                        });
                    }
                    latch.await();
                } finally {
                    executor.shutdown();
                }
            }

            // Run AfterAll
            for (Method m : afterAllMethods) {
                m.invoke(null); // Expect static methods
            }

        } catch (Exception e) {
            System.err.println("Lifecycle initialization error: " + e.getMessage());
        }

        return results;
    }
}

// ─── DEMO TEST SUITE FOR REFLECTION SCANNING ─────────────────────────────────
class MathTestSuite {
    private static int globalCounter = 0;
    private int localState = 0;

    @BeforeAll
    public static void initAll() {
        globalCounter = 100;
        System.out.println("[MathTestSuite] @BeforeAll invoked. globalCounter = " + globalCounter);
    }

    @Before
    public void initEach() {
        localState = 5;
        System.out.println("[MathTestSuite] @Before invoked. localState = " + localState);
    }

    @Test
    public void testAdditionSuccess() {
        System.out.println("[MathTestSuite] Executing testAdditionSuccess");
        Assert.assertEquals(10, localState + 5);
    }

    @Test
    public void testAssertionFailure() {
        System.out.println("[MathTestSuite] Executing testAssertionFailure");
        Assert.assertEquals(12, localState + 5);
    }

    @Test
    public void testRuntimeError() {
        System.out.println("[MathTestSuite] Executing testRuntimeError");
        String nullString = null;
        nullString.length(); // Throws NullPointerException
    }

    @After
    public void cleanupEach() {
        System.out.println("[MathTestSuite] @After invoked.");
    }

    @AfterAll
    public static void cleanupAll() {
        System.out.println("[MathTestSuite] @AfterAll invoked.");
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== RUNNING UNIT TESTING FRAMEWORK DEMO ===");
        TestRunner runner = new TestRunner();
        List<TestResult> results = runner.run(MathTestSuite.class);

        System.out.println("\\n=== TEST RESULTS REPORT ===");
        for (TestResult result : results) {
            System.out.println(result);
        }
        System.out.println("=== SIMULATION COMPLETE ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum TestStatus { PASS = "PASS", FAIL = "FAIL", ERROR = "ERROR" }

export class TestResult {
  constructor(
    public readonly name: string,
    public readonly status: TestStatus,
    public readonly failureReason?: any
  ) {}

  public toString(): string {
    return "Result{name='" + this.name + "', status=" + this.status + ", error=" + (this.failureReason ? this.failureReason.message : "None") + "}";
  }
}

// Global metadata store for programmatic or decorator registries
const metadataRegistry = new Map<any, {
  tests: string[];
  befores: string[];
  afters: string[];
  beforeAlls: string[];
  afterAlls: string[];
}>();

function getOrCreateMetadata(target: any) {
  let meta = metadataRegistry.get(target);
  if (!meta) {
    meta = { tests: [], befores: [], afters: [], beforeAlls: [], afterAlls: [] };
    metadataRegistry.set(target, meta);
  }
  return meta;
}

// Custom Decorators
export function Test() {
  return function(target: any, propertyKey: string) {
    getOrCreateMetadata(target.constructor).tests.push(propertyKey);
  };
}

export function Before() {
  return function(target: any, propertyKey: string) {
    getOrCreateMetadata(target.constructor).befores.push(propertyKey);
  };
}

export function After() {
  return function(target: any, propertyKey: string) {
    getOrCreateMetadata(target.constructor).afters.push(propertyKey);
  };
}

export function BeforeAll() {
  return function(target: any, propertyKey: string) {
    getOrCreateMetadata(target).beforeAlls.push(propertyKey);
  };
}

export function AfterAll() {
  return function(target: any, propertyKey: string) {
    getOrCreateMetadata(target).afterAlls.push(propertyKey);
  };
}

export class Assert {
  public static assertEquals(expected: any, actual: any): void {
    if (expected !== actual) {
      throw new Error("AssertionError: Expected " + expected + " but got " + actual);
    }
  }

  public static assertTrue(condition: boolean): void {
    if (!condition) {
      throw new Error("AssertionError: Expected true but got false");
    }
  }
}

export class TestRunner {
  public run(testClass: any): TestResult[] {
    const results: TestResult[] = [];
    const meta = metadataRegistry.get(testClass) || { tests: [], befores: [], afters: [], beforeAlls: [], afterAlls: [] };

    try {
      // Execute beforeAll
      for (const beforeAll of meta.beforeAlls) {
        testClass[beforeAll]();
      }

      for (const testMethod of meta.tests) {
        const instance = new testClass();
        let status = TestStatus.PASS;
        let failureReason: any = undefined;

        try {
          // Execute setup befores
          for (const before of meta.befores) {
            instance[before]();
          }

          // Run target test method
          instance[testMethod]();

        } catch (e: any) {
          if (e.message && e.message.startsWith("AssertionError")) {
            status = TestStatus.FAIL;
          } else {
            status = TestStatus.ERROR;
          }
          failureReason = e;
        } finally {
          // Execute cleanup afters
          try {
            for (const after of meta.afters) {
              instance[after]();
            }
          } catch (afterError) {
            status = TestStatus.ERROR;
            failureReason = afterError;
          }
        }

        results.push(new TestResult(testMethod, status, failureReason));
      }

      // Execute afterAlls
      for (const afterAll of meta.afterAlls) {
        testClass[afterAll]();
      }

    } catch (e) {
      console.error("Lifecycle runtime failure: " + e);
    }

    return results;
  }
}

// Programmatic Registration Demo (avoiding experimentalDecorator build errors)
export class SampleTests {
  public static beforeAllMethod() {
    console.log("[TS Suite] Global BeforeAll initialization completed");
  }

  public beforeMethod() {
    console.log("[TS Suite] Set up local instance state");
  }

  public testSuccess() {
    console.log("[TS Suite] Running testSuccess");
    Assert.assertEquals(10, 5 + 5);
  }

  public testFail() {
    console.log("[TS Suite] Running testFail");
    Assert.assertEquals(10, 5 + 9);
  }

  public testCrash() {
    console.log("[TS Suite] Running testCrash");
    throw new Error("DatabaseConnectionFailed");
  }

  public afterMethod() {
    console.log("[TS Suite] Cleaned up instance state");
  }

  public static afterAllMethod() {
    console.log("[TS Suite] Global AfterAll cleanup completed");
  }
}

// Register programmatic hooks manually into metadata registry
const metaStore = getOrCreateMetadata(SampleTests);
metaStore.beforeAlls.push("beforeAllMethod");
metaStore.befores.push("beforeMethod");
metaStore.tests.push("testSuccess");
metaStore.tests.push("testFail");
metaStore.tests.push("testCrash");
metaStore.afters.push("afterMethod");
metaStore.afterAlls.push("afterAllMethod");

export function runDemo() {
  console.log("=== STARTING TS FRAMEWORK RUN ===");
  const runner = new TestRunner();
  const results = runner.run(SampleTests);
  results.forEach(res => console.log(res.toString()));
  console.log("=== TS FRAMEWORK RUN COMPLETE ===");
}


// Run the demo (directly executable).
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import traceback

def test(func):
    func._is_test = True
    return func

def before(func):
    func._is_before = True
    return func

def after(func):
    func._is_after = True
    return func

def before_all(func):
    func._is_before_all = True
    return func

def after_all(func):
    func._is_after_all = True
    return func

class Assert:
    @staticmethod
    def assert_equals(expected, actual):
        if expected != actual:
            raise AssertionError(f"Expected {expected} but got {actual}")

    @staticmethod
    def assert_true(condition):
        if not condition:
            raise AssertionError("Expected True but got False")

class TestStatus:
    PASS = "PASS"
    FAIL = "FAIL"
    ERROR = "ERROR"

class TestResult:
    def __init__(self, name: str, status: str, failure_reason=None):
        self.name = name
        self.status = status
        self.failure_reason = failure_reason

    def __str__(self):
        reason_str = str(self.failure_reason) if self.failure_reason else "None"
        return f"TestResult(name='{self.name}', status={self.status}, error={reason_str})"

class TestRunner:
    def run(self, test_class) -> list:
        results = []
        import threading
        results_lock = threading.Lock()
        
        # Scrape all attributes callable in the class
        class_items = [getattr(test_class, name) for name in dir(test_class)]
        methods = [item for item in class_items if callable(item)]
        
        test_methods = [m for m in methods if getattr(m, "_is_test", False)]
        before_methods = [m for m in methods if getattr(m, "_is_before", False)]
        after_methods = [m for m in methods if getattr(m, "_is_after", False)]
        
        # Static levels
        before_all_methods = [getattr(test_class, name) for name in dir(test_class) 
                              if callable(getattr(test_class, name)) and getattr(getattr(test_class, name), "_is_before_all", False)]
        after_all_methods = [getattr(test_class, name) for name in dir(test_class) 
                             if callable(getattr(test_class, name)) and getattr(getattr(test_class, name), "_is_after_all", False)]

        try:
            # 1. BeforeAll
            for hook in before_all_methods:
                hook()

            # 2. Concurrently run test cases
            import concurrent.futures
            
            def run_single_test(test_method):
                instance = test_class()
                status = TestStatus.PASS
                failure_reason = None

                try:
                    # Before
                    for before_hook in before_methods:
                        before_hook(instance)

                    # Execute actual test
                    test_method(instance)

                except AssertionError as ae:
                    status = TestStatus.FAIL
                    failure_reason = ae
                except Exception as e:
                    status = TestStatus.ERROR
                    failure_reason = e
                finally:
                    # After
                    try:
                        for after_hook in after_methods:
                            after_hook(instance)
                    except Exception as e:
                        status = TestStatus.ERROR
                        failure_reason = e

                with results_lock:
                    results.append(TestResult(test_method.__name__, status, failure_reason))

            if test_methods:
                with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
                    executor.map(run_single_test, test_methods)

            # 3. AfterAll
            for hook in after_all_methods:
                hook()

        except Exception as e:
            print("Lifecycle level crash: " + str(e))

        return results

# ─── PYTHON TEST SUITE DEMO ──────────────────────────────────────────────────
class DemoTestSuite:
    @staticmethod
    @before_all
    def global_setup():
        print("[Python Suite] Global static environment initialized")

    @before
    def local_setup(self):
        self.test_data = [1, 2, 3]
        print("[Python Suite] Local state populated")

    @test
    def test_sum_is_correct(self):
        print("[Python Suite] Executing test_sum_is_correct")
        Assert.assert_equals(6, sum(self.test_data))

    @test
    def test_assertion_fails(self):
        print("[Python Suite] Executing test_assertion_fails")
        Assert.assert_equals(10, sum(self.test_data))

    @test
    def test_error_crash(self):
        print("[Python Suite] Executing test_error_crash")
        _ = 1 / 0 # ZeroDivisionError

    @after
    def local_cleanup(self):
        print("[Python Suite] Local cleanup performed")

    @staticmethod
    @after_all
    def global_cleanup():
        print("[Python Suite] Global static cleanup completed")

if __name__ == "__main__":
    print("=== STARTING PYTHON TEST SUITE RUN ===")
    runner = TestRunner()
    results = runner.run(DemoTestSuite)
    print("\\n=== RUNNER REPORT RESULTS ===")
    for r in results:
        print(r)
    print("=== PYTHON RUN COMPLETED ===")
`;

export const content: ProblemContent = {
  slug: "55-unit-testing-framework",
  quickCard: {
    kind: "lld",
    entities: [
      "TestRunner",
      "TestResult",
      "TestStatus",
      "Assert",
    ],
    patterns: [
      { pattern: "Command", where: "Each discovered test method is invoked uniformly by `TestRunner` as one unit of work." },
      { pattern: "Template Method", where: "Setup, execute and tear down form a fixed skeleton around every test while the test body varies." },
    ],
    keyIdea: "The runner finds methods by reflection (a decorator registry in TypeScript and Python) and never hard-codes a test name. It runs `BeforeAll` once, then per test a fresh instance, `Before`, the body and `After`. An escaped `AssertionError` is FAIL, any other throwable is ERROR.",
    hazard: "A throwing test must still tear down. `After` hooks run in a `finally` block, and an `After` hook that throws downgrades the result to ERROR. A fresh instance per test keeps parallel runs from sharing fields.",
    extensions: [
      "Add `@Ignore` and `@Timeout` annotations as extra buckets, with a timeout reported as ERROR.",
      "Split reporting out so console and XML reporters consume the same `List<TestResult>`.",
      "Add `assertNotEquals` and `assertNull` to `Assert`, throwing `AssertionError` so classification is unchanged.",
    ],
  },
  title: "Unit Testing Framework",
  order: 55,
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
              <li><strong>Metadata Annotation / Decorator Discovery</strong>: Inspecting, querying, and cataloging target test class behaviors via reflections.</li>
              <li><strong>Structured Test LifeCycle</strong>: Executing hooks in fixed ordering: <code>BeforeAll</code> &rarr; <code>Before</code> &rarr; <code>Test</code> &rarr; <code>After</code> &rarr; <code>AfterAll</code>.</li>
              <li><strong>Rigorous Assertion Library</strong>: Supporting absolute equality checks, boolean validations, and exception capture testing.</li>
              <li><strong>Test Case Isolation</strong>: Guaranteeing zero state pollution by instantiating fresh test classes per method run.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Dynamic File Scanning</strong>: Recursively parsing files on disk to find classes or directory watchers (focused purely on runtime class reflection).</li>
              <li><strong>Mocking / Stubbing Frameworks</strong>: Dynamic proxy generation or bytecode manipulation to replace target system dependencies (e.g. Mockito features).</li>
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
          <p>The runner is the orchestrator: it scans a target class for annotated or decorated methods, instantiates a fresh test object per method for isolation, invokes the lifecycle hooks, and records a result. The assertion library throws typed errors the runner classifies as fail versus error. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Unit Testing Framework  ·  UML Class Diagram
================================================================================================================

                   ┌─────────────────────────────────────────────────────────────┐
                   │                         TestRunner                          │
                   ├─────────────────────────────────────────────────────────────┤
                   │ + run(testClass): List<TestResult>  «AHA scan + lifecycle»  │
                   └──────────────────────────────┬──────────────────────────────┘
                                                  │
               ┌──────────────────────────────────┼────────────────────────────┐
               │ scans & instantiates             │ produces                   │ status of
               ▼                                  ▼                            ▼
  ┌─────────────────────────┐      ┌─────────────────────────────┐      ┌────────────┐
  │       «reflected»       │      │         TestResult          │      │   «enum»   │
  │ TestClass  (user suite) │      ├─────────────────────────────┤      │ TestStatus │
  ├─────────────────────────┤      │ - name: String              │      ├────────────┤
  │ @BeforeAll / @Before    │      │ - status: TestStatus        │      │ PASS       │
  │ @Test methods           │      │ - failureReason: Throwable  │      │ FAIL       │
  │ @After / @AfterAll      │      └────────────────▲────────────┘      │ ERROR      │
  └─────────────────────────┘                       ┊                   └────────────┘
                                                    ┊
                              throws -> FAIL/ERROR  ┊
                                                    ┊
                                    ┌───────────────┴───────────┐
                                    │          Assert           │
                                    ├───────────────────────────┤
                                    │ + assertEquals(exp, act)  │
                                    │ + assertTrue(cond)        │
                                    │ + assertThrows(ex, run)   │
                                    └───────────────────────────┘

  AHA: the runner never hard-codes a test. It DISCOVERS methods by reflection/decorators, then enforces
  BeforeAll -> (new instance -> Before -> Test -> After in finally) per test -> AfterAll. An escaped
  AssertionError => FAIL (wrong answer); any other throwable => ERROR (could not reach a verdict).

  Legend:   ──▶ scans/produces    ▲┊ throws into classification    «reflected» discovered at runtime
`} />
          <ul>
            <li><strong>TestResult</strong>: Contains test method name, completion status (PASS, FAIL for assertion mismatches, or ERROR for unhandled exceptions), and failure traces.</li>
            <li><strong>Fresh instance per test</strong>: The runner builds a new target object for each method so state never leaks between tests.</li>
            <li><strong>Assertion vs error</strong>: <code>Assert</code> throws an <code>AssertionError</code> that marks a FAIL, while any other thrown exception is classified as an ERROR.</li>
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
            <li><strong>Command Pattern</strong>: Each test method is parsed as a Command object executed uniformly by the central <code>TestRunner</code> invocation engine.</li>
            <li><strong>Template Method Pattern</strong>: Defines the algorithmic skeleton of a test run (setup, execute, tear down) while subclasses/target methods furnish the actual test actions.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: Isolates assertion mechanisms (<code>Assert</code>) from scanning execution (<code>TestRunner</code>) and reporting models.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Reflective Discovery & Lifecycle Ordering",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>The heart of a testing framework is turning a plain class into a schedule of callbacks. Two ideas make it work: reflection to discover what to run, and a strict ordering guarantee around every test.</p>
          <h3>Discovery Through Reflection</h3>
          <p>In Java the runner reads runtime-retained annotations off each declared method; in TypeScript and Python the equivalent is a metadata registry populated by decorators. Either way the output is the same: four buckets of methods keyed by lifecycle role plus the list of tests. The aha moment is that the framework never hard-codes a single test name. It discovers them, which is exactly why one runner can execute any suite ever written.</p>
          <h3>The Lifecycle Invariant</h3>
          <p>Around every single test the runner must guarantee the ordering BeforeAll once, then for each test a fresh instance, its Before hooks, the test body, and its After hooks, and finally AfterAll once. The subtle correctness requirement is that After must run even when the test throws, so it lives in a finally block. If an After hook itself throws, the result is downgraded to ERROR because teardown corruption invalidates the verdict.</p>
          <h3>Classifying The Outcome</h3>
          <p>The verdict hinges on which exception escaped. An AssertionError means the code under test ran fine but produced the wrong answer, so the status is FAIL. Any other throwable means the test could not even reach a verdict, so the status is ERROR. This single distinction is what lets a report separate real regressions from broken environments.</p>
          <ol>
            <li>Scan the class and bucket methods by lifecycle role.</li>
            <li>Run BeforeAll once at suite start.</li>
            <li>Per test: new instance, Before, test body, After in finally.</li>
            <li>Classify: AssertionError is FAIL, any other throwable is ERROR.</li>
            <li>Run AfterAll once at suite end.</li>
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
          <h3>Reflection Scanning & Hook Execution</h3>
          <ol>
            <li>The test runner accepts a test class reference (e.g., <code>MyTests.class</code>).</li>
            <li>Reflective methods scan the class to resolve annotated elements (matching <code>@Test</code>, <code>@Before</code>, etc.).</li>
            <li>Static class initialization hooks (<code>BeforeAll</code>) run first.</li>
            <li>For every discovered test method:
              <ul>
                <li>A new target object is instantiated via its empty constructor to ensure state isolation.</li>
                <li>Instance setup hooks (<code>@Before</code>) are invoked.</li>
                <li>The actual test method is executed dynamically.</li>
                <li>Errors are checked: <code>AssertionError</code> marks the run as <strong>FAIL</strong>; other exceptions mark it as <strong>ERROR</strong>.</li>
                <li>Instance teardown hooks (<code>@After</code>) run inside a <code>finally</code> block.</li>
              </ul>
            </li>
            <li>Static cleanup hooks (<code>AfterAll</code>) run at the absolute end.</li>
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
            Enabling thread-safe parallel test execution:
          </p>
          <ul>
            <li><strong>Thread Isolation</strong>: Instantiating test classes per run guarantees thread isolation, preventing race conditions on object properties during parallel execution.</li>
            <li><strong>Thread-Safe Reporters</strong>: If test cases share progress dashboards, the reporter should serialize updates or use concurrent data collections (e.g. concurrent lists) to gather outcomes.</li>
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
          <p>Clean reference designs demonstrating dynamic metadata scanning and lifecycle runners in Java, TypeScript, and Python.</p>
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
          <p>A testing framework is a reflection-driven execution engine, so it connects to other command-dispatch and plugin-style designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/47-workflow-engine" className="content-internal-link">Workflow Engine</Link> shares staged execution with setup, run, and rollback phases.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/51-package-manager" className="content-internal-link">Package Manager</Link> shares reflective discovery and dependency ordering.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/48-ab-testing-library" className="content-internal-link">A/B Testing Library</Link> shares a lightweight framework packaged for reuse.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/command" className="content-internal-link">Command</Link> wraps each discovered test as a uniformly invoked unit.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/templatemethod" className="content-internal-link">Template Method</Link> fixes the setup, execute, teardown skeleton.</li>
          </ul>
        </div>
      ),
    },
  ],
};
