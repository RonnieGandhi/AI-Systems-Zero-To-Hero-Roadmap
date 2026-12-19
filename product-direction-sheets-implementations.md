# The Design Round — Product Evolution & Engineering Platform
## Product Planning, Technical Architecture & Architecture Decision Records

**Document type:** Product Strategy + Technical Planning + ADR  
**Product:** The Design Round  
**Website:** https://thedesignround.com  
**Status:** Proposed / Planning  
**Audience:** Product, Engineering, Architecture  
**Primary target:** Software Engineers — SDE1 and onwards  
**Core philosophy:** Modern engineering preparation for the AI era.

---

# 1. Executive Summary

The Design Round is evolving from a structured system-design and machine-coding interview-preparation platform into a broader engineering-skills learning platform for the AI era.

The platform is intentionally not positioned as another traditional DSA practice website.

Traditional coding platforms predominantly emphasize:
- Solving isolated algorithmic problems.
- Practicing predefined data structures and algorithms.
- Reproducing known coding patterns.
- Optimizing solutions against algorithmic constraints.
- Preparing primarily for conventional coding interviews.

The Design Round focuses on a different set of skills.

Modern software engineers must be able to:
- Design scalable software systems.
- Architect complex frontend applications.
- Implement maintainable software.
- Navigate unfamiliar repositories.
- Investigate and fix bugs.
- Understand existing codebases.
- Diagnose production-like failures.
- Write and validate tests.
- Reason about architectural tradeoffs.
- Review and validate AI-generated code.
- Work effectively with modern engineering tools.

The central product philosophy:

> Prepare engineers for how software is actually designed, built, debugged and maintained in the AI era.

The proposed platform will have four major engineering tracks:

1. **Arch** — System Design / High-Level Design.
2. **FE** — Frontend Design.
3. **MaCo** — Machine Coding / Low-Level Design.
4. **Bugs** — Debugging and Codebase Investigation.

The four tracks represent complementary engineering capabilities:

| Track | Core question | Skill |
|---|---|---|
| Arch | Can you design a system? | System architecture |
| FE | Can you architect a frontend? | Frontend architecture |
| MaCo | Can you build a component/system? | Implementation |
| Bugs | Can you understand and fix an existing system? | Debugging |

The long-term vision is to make The Design Round a practical engineering preparation platform rather than simply a collection of interview questions.

---

# 2. Product Positioning

## 2.1 Target Audience

Primary audience:

**Software Engineers from SDE1 onwards.**

Target users include:
- SDE1 engineers.
- SDE2 engineers.
- Senior Software Engineers.
- Staff-level candidates.
- Experienced engineers switching companies.
- Engineers preparing for system-design interviews.
- Engineers preparing for machine-coding interviews.
- Engineers preparing for debugging interviews.
- Working engineers who want to sharpen practical engineering skills.

The platform is not primarily intended for:
- University students looking for their first programming exercises.
- Beginners learning fundamental programming.
- Candidates whose only objective is practicing DSA questions.
- People looking for another LeetCode-style problem bank.

This doesn't mean fundamentals are excluded. It means the primary learning experience assumes that the user already has programming knowledge and wants to develop stronger engineering judgment.

## 2.2 Positioning Statement

**The Design Round — Modern Engineering Preparation for the AI Era.**

The platform helps software engineers improve their ability to design, build, debug and reason about real software systems.

Potential supporting messaging:

- Design it.
- Build it.
- Debug it.

Alternative positioning:

> Traditional coding platforms teach you to solve isolated problems. The Design Round prepares you to work with real software systems.

The distinction should be expressed positively. The product should not claim that DSA is obsolete or unnecessary.

## 2.3 AI-Era Philosophy

AI is changing the economics of writing code.

Generating:
- React components.
- API integrations.
- Boilerplate.
- Hooks.
- Tests.
- Basic implementations.

is becoming increasingly accessible.

However, generating code is not the same as understanding whether that code is correct.

The more important engineering capabilities include:

1. Understanding unfamiliar systems.
2. Identifying incorrect behavior.
3. Investigating root causes.
4. Designing maintainable architectures.
5. Evaluating implementation tradeoffs.
6. Validating AI-generated changes.
7. Understanding performance and reliability.
8. Knowing when a proposed solution is incorrect.
9. Owning the final engineering outcome.

The Design Round should embrace AI-assisted development rather than artificially pretending that AI tools do not exist.

A potential future mode:

**AI-Assisted Engineering Challenges**

Candidates may use AI coding assistants, but they remain responsible for:
- Understanding proposed changes.
- Verifying assumptions.
- Identifying incorrect suggestions.
- Running tests.
- Explaining decisions.
- Delivering a correct result.

The objective is engineering judgment, not merely typing speed.

---

# 3. Proposed Product Structure

The platform will have four parallel engineering tracks.

```text
THE DESIGN ROUND
│
├── HLD / SYSTEM DESIGN
│   ├── Arch 25
│   ├── Arch 50
│   ├── Arch 75
│   └── Arch All
│
├── FRONTEND DESIGN
│   ├── FE 25
│   ├── FE 50
│   ├── FE 75
│   └── FE All
│
├── LLD / MACHINE CODING
│   ├── MaCo 30
│   ├── MaCo 60
│   ├── MaCo All
│   └── Design Patterns
│
└── DEBUGGING
    ├── Bugs 25
    ├── Bugs 50
    ├── Bugs 75
    └── Bugs All
```

The existing Arch and MaCo structures are the foundation.

FE and Bugs are proposed additions.

The precise number of questions in each new sheet should be determined by the final curated problem bank.

## 3.1 Arch — System Design

Core question:

**Can you design a system?**

Existing progression:
- Arch 25.
- Arch 50.
- Arch 75.
- Arch All.

The existing Arch All bank has previously been described as containing 103 HLD questions. The site has subsequently been referenced with 111 problems. The actual count should be verified against the repository before publishing this document's sheet totals as canonical.

The Arch track includes:
- System design problems.
- Requirements gathering.
- Functional requirements.
- Non-functional requirements.
- Architecture.
- Data modeling.
- Scalability.
- Distributed systems.
- Reliability.
- Performance.
- Tradeoffs.
- Core concepts and deep dives.

## 3.2 FE — Frontend Design

Core question:

**Can you architect a complex frontend application?**

Proposed progression:

- FE 25.
- FE 50.
- FE 75.
- FE All.

FE should be parallel to Arch, not subordinate to it.

The goal is to establish Frontend Design as an independent engineering discipline.

It should not be a collection of basic CSS, HTML or React exercises.

It should focus on architectural and engineering decisions involved in building large-scale frontend applications.

### FE problem categories

**A. Frontend Architecture**
- Large application architecture.
- Component boundaries.
- Module boundaries.
- Micro-frontends.
- Monorepos.
- Design systems.
- Shared component libraries.
- Plugin architectures.
- Frontend platform architecture.

**B. State Management**
- Client state versus server state.
- State synchronization.
- Optimistic updates.
- Cache invalidation.
- Real-time updates.
- Offline-first applications.
- Cross-tab synchronization.
- Complex application workflows.

**C. Performance**
- Large lists and virtualization.
- Rendering bottlenecks.
- Core Web Vitals.
- Bundle optimization.
- Code splitting.
- Lazy loading.
- Prefetching.
- Caching.
- Network waterfalls.
- Hydration performance.

**D. Browser and Platform Engineering**
- Web Workers.
- Service Workers.
- WebSockets.
- IndexedDB.
- OPFS.
- File System Access API.
- Browser storage.
- Browser security.
- Cross-tab communication.
- Client-side execution.

**E. Reliability**
- Error boundaries.
- Retry strategies.
- Partial failures.
- Offline recovery.
- Feature flags.
- Observability.
- Fault tolerance.
- Graceful degradation.

**F. UX Engineering**
- Complex interactions.
- Responsive interfaces.
- Real-time collaboration.
- Accessibility.
- Large dashboards.
- Search and autocomplete.
- Data-heavy interfaces.
- Perceived performance.

### Example FE challenges

1. Design an autocomplete search that feels instant despite a slow backend.
2. Design a dashboard supporting hundreds of independently updating widgets.
3. Design a collaborative document editor.
4. Design a frontend architecture for a large multi-team application.
5. Design a browser-based IDE.
6. Design an offline-first application.
7. Design a frontend caching strategy.
8. Design a scalable design system.
9. Design a real-time analytics dashboard.
10. Design a frontend application supporting complex role-based permissions.

A challenge should contain:
- Problem statement.
- Requirements.
- Constraints.
- Expected architecture.
- Component boundaries.
- State/data flow.
- Rendering strategy.
- Performance considerations.
- Failure scenarios.
- Tradeoffs.
- Potential follow-up questions.

### FE versus MaCo

This distinction is important.

| FE Design | MaCo |
|---|---|
| Architect the frontend | Implement the frontend |
| Reason about component boundaries | Write components |
| Design state management | Implement state management |
| Discuss rendering strategy | Implement rendering behavior |
| Explain performance tradeoffs | Optimize actual implementation |
| Design frontend architecture | Build working software |

FE evaluates architectural reasoning.

MaCo evaluates implementation ability.

They complement one another rather than duplicate one another.

### Naming

Recommended naming:

- FE 25.
- FE 50.
- FE 75.
- FE All.

Category label: **Frontend Design**.

This keeps the sheet family consistent with Arch.

## 3.3 MaCo — Machine Coding / LLD

Core question:

**Can you build a component or software system?**

Existing progression:
- MaCo 30.
- MaCo 60.
- MaCo All.
- Design Patterns.

Previously discussed bank size: approximately 104 problems and 31 design patterns. Verify current repository counts before publishing.

Focus:
- Object-oriented design.
- Low-level design.
- Implementation.
- Design patterns.
- APIs.
- Extensibility.
- State management.
- Concurrency.
- Testing.
- Maintainability.

Example problems:
- Parking Lot.
- Chess.
- ATM.
- Order Management.
- Inventory Management.
- Spreadsheet/Excel.
- Other implementation-oriented engineering exercises.

Company-oriented organization can also be supported.

## 3.4 Bugs — Debugging

Core question:

**Can you understand and fix an existing system?**

Proposed progression:

- Bugs 25.
- Bugs 50.
- Bugs 75.
- Bugs All.

Bugs should be a structured debugging practice sheet, similar to Arch and MaCo.

Its purpose is twofold:

1. Help engineers prepare for debugging-oriented technical interviews.
2. Help working engineers sharpen practical debugging skills.

This second audience is especially important.

Bugs should not depend exclusively on interview traffic.

A working engineer should be able to complete a challenge simply because they want to become better at investigating unfamiliar code.

---

# 4. Bugs — Product Specification

## 4.1 Core Concept

Bugs is not another collection of isolated snippets with an error highlighted.

The primary experience should be:

```text
Realistic Repository
        +
Bug Report
        +
Existing Tests
        +
Execution Environment
        +
Debugger
        +
Candidate Investigation
        +
Patch Validation
```

The candidate receives an unfamiliar repository containing a bug.

They must:
1. Understand the repository.
2. Read the problem statement.
3. Reproduce the issue.
4. Investigate the codebase.
5. Run existing tests.
6. Use logs and debugger.
7. Identify the root cause.
8. Implement a fix.
9. Run the test suite.
10. Validate the fix.
11. Submit the solution.

The candidate should be able to investigate the codebase without being explicitly told which file contains the bug.

The exercise should reward investigation and reasoning rather than merely finding a suspicious line.

## 4.2 Example Challenge

**Payment service occasionally charges a customer twice.**

Example metadata:

- Difficulty: Hard.
- Language: Java.
- Estimated time: 35–45 minutes.
- Category: Concurrency / Idempotency.

Problem statement:

> A customer has reported that their payment was processed twice after a network interruption. Investigate the payment service, reproduce the issue, identify the root cause, implement a fix and ensure the relevant tests pass.

Example repository:

```text
payment-service/
│
├── src/
│   ├── api/
│   ├── payment/
│   │   ├── charge.java
│   │   ├── refund.java
│   │   └── currency.java
│   ├── ledger/
│   ├── retry/
│   ├── database/
│   └── utils/
│
├── tests/
│   ├── payment.test.java
│   └── ledger.test.java
│
├── README.md
└── build configuration
```

The actual challenge should contain a reproducible defect.

The candidate should not be shown the root cause upfront.

## 4.3 Example Candidate Experience

```text
Challenge
   │
   ▼
Read bug report
   │
   ▼
Explore repository
   │
   ▼
Run tests
   │
   ▼
Observe failure
   │
   ▼
Set breakpoint
   │
   ▼
Inspect variables
   │
   ▼
Trace execution
   │
   ▼
Identify root cause
   │
   ▼
Modify implementation
   │
   ▼
Run tests again
   │
   ▼
Submit patch
   │
   ▼
Evaluate
```

## 4.4 Bugs Progression

### Bugs 25 — Fundamentals

Purpose: Build confidence with common debugging patterns.

Characteristics:
- Small codebases.
- Relatively clear reproduction.
- Limited number of files.
- Understandable test failures.
- One primary root cause.

Examples:
- Off-by-one errors.
- Incorrect conditions.
- Null handling.
- Wrong state transitions.
- Incorrect calculations.
- Simple asynchronous mistakes.
- Incorrect return values.
- Boundary-condition failures.

### Bugs 50 — Real-world application bugs

Purpose: Develop practical investigation skills.

Characteristics:
- Multiple files.
- Interacting modules.
- Less obvious failures.
- Need to trace execution.
- More complex test scenarios.

Examples:
- Caching issues.
- Retry logic.
- Serialization.
- Database transactions.
- Incorrect API assumptions.
- State synchronization.
- Incorrect error handling.
- Async ordering issues.

### Bugs 75 — Advanced debugging

Purpose: Develop deep codebase reasoning.

Characteristics:
- Larger repositories.
- Intermittent failures.
- Multiple plausible causes.
- More complicated execution paths.
- Subtle regressions.

Examples:
- Race conditions.
- Deadlocks.
- Memory/resource leaks.
- Eventual consistency.
- Performance bottlenecks.
- Backward compatibility regressions.
- Complex distributed-state failures.

### Bugs All

Complete curated debugging bank.

It should cover the entire taxonomy, languages and difficulty spectrum.

Not every problem needs to be extremely large. Some highly valuable challenges can be solved in 10–15 minutes.

## 4.5 Bugs Taxonomy

A structured taxonomy will help engineers practice particular weaknesses.

Proposed categories:

```text
BUGS
│
├── Logic Bugs
├── State Bugs
├── Concurrency Bugs
├── Async Bugs
├── Memory Bugs
├── Performance Bugs
├── Database Bugs
├── Networking Bugs
├── Distributed Systems Bugs
├── Caching Bugs
├── API Contract Bugs
├── Serialization Bugs
├── Configuration Bugs
├── Security Bugs
└── Infrastructure Bugs
```

Each challenge should support multiple tags.

Example:

`Java · Concurrency · Race Condition · Medium`

Additional metadata:
- Language.
- Difficulty.
- Estimated duration.
- Bug category.
- Subcategory.
- Repository size.
- Number of affected modules.
- Number of visible tests.
- Number of hidden evaluation cases, if applicable.
- Required debugging capabilities.

## 4.6 Challenge Types

**Type 1 — Logic bug**

An incorrect condition or calculation causes a test failure.

**Type 2 — State bug**

Shared or mutated state creates incorrect behavior.

**Type 3 — Async bug**

Promises, callbacks, ordering or race conditions create failures.

**Type 4 — Integration bug**

Multiple services or modules have incompatible assumptions.

**Type 5 — Performance bug**

The code produces correct output but becomes too slow for larger inputs.

**Type 6 — Regression**

Previously working functionality breaks after a code change.

These categories should be represented throughout the sheets.

## 4.7 Hints System

Introduce progressive hints.

Example:

```text
Need help?

[ Hint 1 ]
[ Hint 2 ]
[ Show failing test ]
[ Identify likely subsystem ]
[ Reveal root cause ]
```

Hints should be optional.

Hint usage should affect the completion record.

Example:

```text
Solved ✓
Hints used: 0
Tests passed: 18/18
Time: 17:42
```

Versus:

```text
Solved ✓
Hints used: 2
Tests passed: 18/18
Time: 26:13
```

The objective is learning feedback, not necessarily competitive ranking.

## 4.8 Debugging Analytics

Potential local session telemetry:

```text
Candidate session

00:00  Opened checkout.ts
01:32  Ran tests
02:11  Opened discount.ts
04:05  Added breakpoint
04:18  Execution paused
04:31  Inspected discount
07:42  Modified discount.ts
08:02  Ran tests
08:05  3/4 passing
09:21  Modified currency.ts
09:44  Ran tests
09:47  4/4 passing
```

Potential evaluation metrics:

- Completion status.
- Time to solve.
- First-try fix rate.
- Number of test runs.
- Tests passed.
- Tests added.
- Number of files changed.
- Hints used.
- Debugger usage.
- Whether the candidate reproduced the issue.
- Whether the final patch addresses the root cause.

Important: file-change counts and debugger usage are contextual metrics, not proof of debugging quality.

A candidate should not be penalized simply for using a different but valid investigation approach.

### Potential progress dashboard

```text
BUGS

42 / 75 solved

Progress: 56%

Avg solve time: 21m
First-try fixes: 68%
Debugger sessions: 31
Tests completed: 42
```

Category progress:

```text
Logic             12/12
Async               8/10
Concurrency         4/10
Performance         5/8
Distributed         2/10
```

This helps engineers identify weaknesses.

---

# 5. Company-Oriented Debugging Preparation

A significant motivation for Bugs is the existence of debugging-oriented technical interview formats.

The following companies were discussed as potential research targets.

This is an initial research list, not a guarantee of current interview-loop requirements.

| Company | Reported debugging format | Confidence / relevance |
|---|---|---|
| Stripe | Dedicated Bug Bash / Bug Squash-style repository debugging | Strongest match |
| DoorDash | Dedicated debugging exercises reported in candidate experiences | Strong match |
| Amazon | Debugging questions reported in some assessments | Assessment-specific |
| Google | Debugging-oriented tasks reported in certain roles | Role-dependent |
| Meta | Systems debugging, particularly Production Engineering | Role-dependent |
| Trinity Mobility | Java debugging assessment reported | Limited evidence |
| Hexaware | Code-debugging round reported | Limited evidence |

## 5.1 Stripe-style debugging

This is the strongest reference format for the proposed Bugs experience.

Reported format:

```text
Unfamiliar repository
        │
        ▼
Existing failing tests / issue
        │
        ▼
Investigate code
        │
        ▼
Reproduce issue
        │
        ▼
Debug
        │
        ▼
Fix
        │
        ▼
Validate with tests
```

Candidate experiences discussed:
- Working with an unfamiliar repository.
- Navigating an existing codebase.
- Using an IDE.
- Running unit tests.
- Narrowing down failures.
- Identifying root causes.
- Implementing fixes.

One candidate report discussed working with the Mako templating library.

Reported durations were approximately 45–60 minutes in some experiences.

These are candidate-reported experiences, not official guarantees.

## 5.2 DoorDash

Candidate reports have described debugging as a distinct interview round.

One SDE II experience described investigating a round-robin load-balancing issue.

Other reported formats have involved improving an existing application and its design/patterns.

## 5.3 Other companies

Amazon, Google, Meta, Trinity Mobility and Hexaware are possible research directions.

Their debugging formats should be verified separately by:
- Role.
- Level.
- Geography.
- Interview date.
- Candidate experience.
- Actual assessment format.

## 5.4 Company-specific product structure

Potential future organization:

```text
BUGS
│
├── General
│   ├── Bugs 25
│   ├── Bugs 50
│   ├── Bugs 75
│   └── Bugs All
│
└── Interview Preparation
    ├── Stripe-style
    ├── DoorDash-style
    ├── Amazon-style
    └── Other verified formats
```

Use wording such as **Stripe-style** or **DoorDash-style** for original simulations inspired by publicly reported formats.

Do not represent original exercises as actual confidential company interview questions.

Clearly distinguish:
1. Publicly documented interview experiences.
2. Original company-inspired exercises.
3. Verified company-provided questions, if ever legitimately available.

---

# 6. Browser-Based IDE — Core Enabling Technology for Bugs

## 6.1 Product Requirement

The Bugs experience should provide a real coding environment.

The initial idea is to embed a frontend-only IDE directly inside The Design Round.

The user should not need to install a separate development environment to complete supported challenges.

The preferred architecture is:

**Local-first browser IDE.**

The primary objective:

> Code execution, repository manipulation, debugging and test execution should happen on the candidate's device wherever technically feasible.

The platform should avoid backend/cloud execution by default.

## 6.2 Target Experience

```text
┌──────────────────────────────────────────────────────────┐
│ BUGS — DEBUGGING ROUND                       Timer        │
├───────────────┬──────────────────────────────────────────┤
│ REPOSITORY    │ CODE EDITOR                               │
│               │                                          │
│ 📁 src        │ checkout.ts                              │
│ ├── api       │                                          │
│ ├── payments  │ function calculateTotal(cart) {         │
│ ├── checkout  │     ...                                  │
│ └── utils     │ }                                        │
│               │                                          │
│ 📁 tests      │                                          │
│ ├── checkout  │                                          │
│ └── payment   │                                          │
│               │                                          │
├───────────────┴──────────────────────────────────────────┤
│ TERMINAL / TESTS / DEBUGGER                              │
│                                                         │
│ $ npm test                                               │
│                                                         │
│ ✗ checkout.test.ts                                       │
│   expected: 10800                                        │
│   received: 10000                                        │
│                                                         │
│ [Run Tests] [Debug] [Submit]                             │
└──────────────────────────────────────────────────────────┘
```

The environment should eventually support:
- Repository explorer.
- Multi-file editing.
- Tabs.
- Search.
- Syntax highlighting.
- Code navigation.
- Integrated terminal-like output.
- Test runner.
- Debugger.
- Breakpoints.
- Variable inspection.
- Call stack.
- Execution controls.
- Challenge timer.
- Submission.

## 6.3 Proposed Frontend Technologies

| Requirement | Candidate technology |
|---|---|
| Code editor | Monaco Editor |
| Alternative editor | CodeMirror |
| Syntax parsing | Tree-sitter |
| File storage | File System Access API |
| Internal workspace | OPFS |
| Metadata/settings | IndexedDB |
| Git operations | isomorphic-git |
| JavaScript execution | Web Workers / browser runtime |
| Python execution | Pyodide |
| C/C++ compilation | Emscripten / WASM toolchain |
| Debugging interface | Debug Adapter Protocol-inspired abstraction |
| Language-specific debugging | Runtime-specific debugger adapters |
| Communication | Web Workers / message passing |

These are candidate technologies, not mandatory implementation choices.

## 6.4 Local Workspace

Two complementary storage approaches:

### File System Access API

Allow the candidate to open an existing local project directory.

Example:

```text
User's filesystem
       │
       ▼
Browser permission
       │
       ▼
Selected repository
       │
       ▼
IDE
```

The user explicitly grants access to the selected directory.

This enables editing actual local files without uploading the repository to the server.

Browser support, permissions and persistence behavior must be checked.

### OPFS

Origin Private File System provides browser-managed storage for the application's internal workspace.

Potential structure:

```text
Browser Workspace

/my-project
    /src
    /tests
    package.json
    README.md
```

### IndexedDB

Use for:
- User preferences.
- Workspace metadata.
- Challenge progress.
- Session state.
- Lightweight cached information.

Proposed separation:

```text
Local Workspace
│
├── IndexedDB
│   └── Metadata / settings
│
├── OPFS
│   └── Internal workspace / cache
│
└── File System Access API
    └── Actual user repository
```

## 6.5 Local Git

Use a browser-compatible Git implementation such as isomorphic-git.

Potential operations:
- git status.
- git diff.
- git add.
- git commit.
- git branch.
- git checkout.

Potential workflow:

```text
Local repository
       │
       ▼
Candidate modifies files
       │
       ▼
Local Git operations
       │
       ▼
Optional GitHub integration
```

GitHub push should be an explicit action.

The candidate's repository should not need to be uploaded to The Design Round to complete a challenge.

Git support and compatibility with each browser filesystem backend need validation.

---

# 7. Client-Side Execution Architecture

## 7.1 Fundamental Principle

A web application cannot behave exactly like a native VS Code installation.

Browser sandboxing prevents arbitrary access to:
- Native executables.
- Arbitrary OS shell commands.
- Native Docker execution.
- Unrestricted filesystem access.
- Arbitrary local processes.

Therefore, local execution must use browser-compatible runtimes, WebAssembly, or an optional native companion.

The product should not promise that every language or arbitrary repository will work in a browser.

## 7.2 Language Support

Initial feasibility assessment:

| Language | Browser execution | Feasibility |
|---|---|---|
| JavaScript | Browser-native / Worker | High |
| TypeScript | Browser-compatible toolchain | High |
| Python | Pyodide / WASM | High for supported packages |
| C | WASM toolchain | Feasible |
| C++ | WASM toolchain | Feasible, with limitations |
| Rust | WASM-compatible toolchain | Possible, more complex |
| Java | Browser-compatible JVM/WASM approaches | More complex |
| Go | Browser-compatible compilation/runtime | More complex |

Important limitations:
- Not every native library is available in WASM.
- Package installation is constrained.
- Some languages require large runtimes.
- Filesystem behavior can differ.
- Network access can be restricted.
- Some native debugging capabilities are unavailable.
- Runtime performance varies.
- Browser memory limits matter.

## 7.3 JavaScript / TypeScript Runtime

Potential architecture:

```text
Monaco Editor
      │
      ▼
Source code
      │
      ▼
Web Worker
      │
      ▼
JavaScript runtime
      │
      ▼
Console / errors / output
```

Capture:
- console.log.
- console.error.
- Uncaught exceptions.
- Stack traces.
- Execution results.

The Worker isolates execution from the main UI thread.

For stronger isolation, evaluate dedicated execution contexts and browser security restrictions.

## 7.4 Python Runtime

Potential technology: Pyodide.

```text
Python source
      │
      ▼
Pyodide
      │
      ▼
WebAssembly CPython
      │
      ▼
Browser
```

Example exercise:

```python
def fibonacci(n):
    if n <= 1:
        return n

    return fibonacci(n - 1) + fibonacci(n - 2)

print(fibonacci(10))
```

Capture standard output and errors.

## 7.5 C / C++ Runtime

Potential approach:

```text
C/C++ source
      │
      ▼
Emscripten / WASM toolchain
      │
      ▼
WebAssembly
      │
      ▼
Browser
```

This should be investigated with debugging and test execution requirements in mind.

## 7.6 Runtime Abstraction

The IDE should not contain language-specific execution logic throughout its UI.

Introduce a runtime abstraction.

Illustrative interface:

```typescript
interface Runtime {
  language: string;

  initialize(
    workspace: Workspace
  ): Promise<void>;

  execute(
    files: Workspace,
    options: ExecutionOptions
  ): Promise<ExecutionResult>;

  runTests(
    options: TestOptions
  ): Promise<TestResult>;

  debug(
    files: Workspace,
    options: DebugOptions
  ): Promise<DebuggerSession>;

  terminate(): Promise<void>;
}
```

Language implementations:

```text
Runtime Layer
│
├── JavaScriptRuntime
├── TypeScriptRuntime
├── PythonRuntime
├── CppRuntime
├── RustRuntime
└── JavaRuntime
```

The IDE should communicate with a consistent runtime interface.

Each language adapter can have different capabilities.

Do not assume every runtime supports the same debugging functionality.

---

# 8. Debugger Architecture

The debugger is the most technically challenging part of the IDE.

Running code is easier than implementing a proper interactive debugger.

## 8.1 Required Debugger Features

- Set breakpoints.
- Remove breakpoints.
- Pause execution.
- Continue execution.
- Step over.
- Step into.
- Step out.
- Inspect variables.
- View call stack.
- Inspect scopes.
- Inspect execution state.
- View errors and stack traces.

## 8.2 Debug Adapter Protocol

Investigate the Debug Adapter Protocol (DAP) as a common abstraction between the IDE and language-specific debugger implementations.

Conceptual architecture:

```text
                    YOUR IDE
                       │
                       ▼
                Debugger UI
                       │
                       ▼
                DAP-compatible
                 abstraction
                       │
          ┌────────────┼────────────┐
          ▼            ▼            ▼
       JavaScript    Python         C++
       Adapter       Adapter        Adapter
          │            │            │
          ▼            ▼            ▼
       Runtime      Runtime       Runtime
```

This enables a shared debugging UI.

However, DAP alone does not make native debuggers work inside browsers.

Each adapter needs an actual browser-compatible execution and debugging implementation.

## 8.3 Debugger UI

Example:

```text
VARIABLES

user
  name: "Ronnie"
  age: 27

items
  Array(3)


CALL STACK

main()
processUser()
calculate()


BREAKPOINTS

checkout.ts:18
payment.ts:42
```

The candidate should be able to inspect the state of execution.

---

# 9. Challenge Packaging and Execution

## 9.1 Self-Contained Challenge Package

A challenge should be packaged with:

```text
challenge/
│
├── challenge.json
│
├── repo/
│   ├── src/
│   ├── tests/
│   ├── package.json
│   └── README.md
│
├── runtime/
│   └── configuration
│
├── evaluation/
│   └── evaluation rules
│
└── assets/
```

Illustrative metadata:

```json
{
  "id": "checkout-tax-bug-001",
  "language": "typescript",
  "difficulty": "medium",
  "estimatedMinutes": 30,
  "repository": "./repo",
  "testCommand": "npm test",
  "evaluation": {
    "requiredTests": "all",
    "hiddenTests": true
  }
}
```

This is illustrative and not a finalized schema.

## 9.2 Challenge Engine

```text
Challenge Package
       │
       ▼
Browser IDE
       │
       ├── Repository
       ├── Runtime
       ├── Tests
       ├── Debugger
       └── Evaluator
```

The challenge engine should be independent of individual problem content.

A challenge should define:
- Repository files.
- Runtime requirements.
- Initial test state.
- Expected behavior.
- Visible tests.
- Evaluation criteria.
- Difficulty.
- Bug category.
- Language.
- Time estimate.
- Hints.

---

# 10. Evaluation and Hidden Tests

An important product decision is whether everything must remain local.

## Model A — Fully Local

```text
Browser
│
├── Repository
├── Runtime
├── Tests
├── Debugger
└── Evaluator
```

Advantages:
- Stronger privacy.
- No execution infrastructure cost.
- Lower latency.
- Offline potential.
- No container provisioning.

Limitations:
- Hidden tests are inspectable.
- Client-side evaluation can be modified.
- Competitive assessment integrity is limited.

Suitable for:
- Learning.
- Practice.
- Self-assessment.
- Non-proctored challenges.

## Model B — Hybrid

```text
Browser
│
├── Code editing
├── Visible tests
├── Debugging
└── Local execution
       │
       ▼
Final patch
       │
       ▼
Server-side evaluator
       │
       ▼
Hidden tests
```

Advantages:
- Local interactive experience.
- Stronger hidden-test protection.
- Better assessment integrity.

Disadvantages:
- Requires backend execution.
- Introduces infrastructure cost.
- Requires security controls.

This is the preferred candidate for serious assessments.

## Model C — Local Companion

```text
Browser IDE
      │
      ▼
Local companion process
      │
      ▼
Native execution
      │
      ▼
Debugger / test runner
```

Advantages:
- More native capabilities.
- Better compatibility with conventional toolchains.
- Access to native debugging tools.

Disadvantages:
- Requires installation.
- More complex onboarding.
- OS-specific maintenance.
- Local process security requirements.

## Recommended Direction

Start with Model A for supported practice challenges.

Design the architecture so that Model B and Model C can be introduced later.

Do not make the entire product dependent on backend execution from day one.

Clearly communicate which challenge types are fully local and which require remote evaluation.

---

# 11. Privacy and Security

The local-first approach is a product differentiator.

Potential positioning:

> Your repository doesn't need to leave your machine.

However, this claim should only be made for challenges and workflows that genuinely remain local.

Important security considerations:

- Run untrusted code in isolated Workers or appropriate sandboxed execution contexts.
- Enforce execution timeouts.
- Limit memory usage.
- Terminate runaway execution.
- Restrict network access where feasible.
- Validate challenge packages.
- Avoid exposing privileged application credentials to challenge code.
- Separate IDE UI from execution contexts.
- Avoid allowing arbitrary host filesystem access.
- Require explicit permissions for local repositories.
- Treat challenge source code and packages as untrusted.
- Prevent challenge code from accessing application secrets.
- Avoid transmitting source code or session content without explicit user consent.
- Make telemetry privacy-conscious and transparent.

Client-side execution is not automatically secure merely because it happens in a browser.

The execution sandbox and threat model need independent security review.

---

# 12. Product Analytics and Learning Experience

The platform should help users understand their engineering strengths and weaknesses.

Potential metrics:

**Arch**
- Problems completed.
- Topics covered.
- Confidence/progress.
- Weak areas.

**FE**
- Challenges completed.
- Architecture categories practiced.
- Performance and state-management coverage.

**MaCo**
- Problems implemented.
- Patterns practiced.
- Implementation progress.

**Bugs**
- Challenges solved.
- Time to resolution.
- Hint usage.
- Test results.
- Debugging categories practiced.
- First-try fixes.
- Investigation patterns.

The metrics should be learning-oriented.

Avoid reducing engineering ability to a single arbitrary score.

## 12.1 Local-First Progress

The platform already has a local progress-saving approach in parts of its existing experience.

Preserve this philosophy where appropriate.

Potential architecture:

```text
Browser
│
├── Local progress
├── Challenge history
├── Settings
└── Session metadata
```

Optional account synchronization can be introduced later.

---

# 13. AI-Assisted Challenges

AI should be treated as part of the modern engineering environment.

Potential future challenge modes:

### Mode 1 — Independent

Candidate solves without external assistance.

### Mode 2 — AI-Assisted

Candidate may use an AI coding assistant.

The evaluation focuses on the correctness of the final result and the candidate's ability to validate it.

### Mode 3 — AI Code Review / Debugging

Candidate receives an AI-generated implementation containing defects.

Task:

- Understand the implementation.
- Identify incorrect assumptions.
- Reproduce failures.
- Correct the implementation.
- Validate behavior.

Potential challenge:

```text
AI-generated code
        │
        ▼
Existing repository
        │
        ▼
Candidate investigates
        │
        ▼
Finds incorrect behavior
        │
        ▼
Fixes implementation
        │
        ▼
Tests and validates
```

This is a potential differentiator for an AI-era engineering platform.

It should be developed after the core challenge engine is established.

---

# 14. Proposed Navigation and Information Architecture

```text
THE DESIGN ROUND
│
├── System Design
│   ├── Arch 25
│   ├── Arch 50
│   ├── Arch 75
│   └── Arch All
│
├── Frontend Design
│   ├── FE 25
│   ├── FE 50
│   ├── FE 75
│   └── FE All
│
├── Machine Coding
│   ├── MaCo 30
│   ├── MaCo 60
│   ├── MaCo All
│   └── Design Patterns
│
└── Debugging
    ├── Bugs 25
    ├── Bugs 50
    ├── Bugs 75
    └── Bugs All
```

Company-oriented collections can be added as secondary navigation or filters.

Potential future capability:

```text
Company Preparation
│
├── System Design
├── Frontend Design
├── Machine Coding
└── Debugging
```

Company-specific tags should be backed by credible public interview evidence.

---

# 15. Architecture Decision Records

## ADR-001: Position The Design Round as an AI-Era Engineering Platform

**Status:** Proposed / Strategic direction.

### Context

Traditional coding platforms focus heavily on isolated algorithmic problem-solving.

The Design Round targets engineers who already have programming experience and want to improve their practical engineering abilities.

### Decision

Position the platform as:

**Modern Engineering Preparation for SDE1 and onwards.**

The platform should focus on:
- Designing systems.
- Architecting frontend applications.
- Building software.
- Debugging software.
- Evaluating AI-generated changes.
- Engineering judgment.

### Consequences

Positive:
- Clear differentiation.
- Broader professional audience.
- Better relevance to experienced engineers.
- Potential for continuous learning outside interview preparation.

Tradeoffs:
- More complex challenge creation.
- Requires deeper technical content.
- Needs practical execution infrastructure.

---

## ADR-002: Introduce Four Parallel Engineering Tracks

**Status:** Proposed.

### Decision

The platform will have four primary tracks:

- Arch.
- FE.
- MaCo.
- Bugs.

### Rationale

Each represents a different engineering competency.

| Track | Competency |
|---|---|
| Arch | System design |
| FE | Frontend architecture |
| MaCo | Implementation |
| Bugs | Debugging |

### Consequences

The product becomes more comprehensive without making the four tracks interchangeable.

---

## ADR-003: Introduce Bugs25 / Bugs50 / Bugs75 / BugsAll

**Status:** Proposed.

### Context

Debugging is a valuable skill for both technical interviews and daily engineering work.

Traditional algorithmic exercises do not adequately simulate navigating unfamiliar repositories and diagnosing existing failures.

### Decision

Create Bugs as a structured debugging sheet family.

### Core requirements

Each challenge should provide:
- A repository.
- A bug report.
- Existing code.
- Reproducible behavior.
- Tests.
- A debugging environment.
- A way to validate the fix.

### Progression

- Bugs25: Fundamentals.
- Bugs50: Real-world application bugs.
- Bugs75: Complex debugging.
- BugsAll: Complete curated bank.

### Consequences

The platform gains a practical engineering-learning category.

Challenge production and execution infrastructure become additional responsibilities.

---

## ADR-004: Introduce FE25 / FE50 / FE75 / FEAll

**Status:** Proposed.

### Context

Frontend architecture is a distinct engineering discipline.

It is not adequately represented by generic machine-coding questions.

### Decision

Create Frontend Design as a track parallel to Arch.

### Scope

Frontend architecture, state, performance, browser platform, reliability and UX engineering.

### Consequences

The platform can support frontend system-design interview preparation independently of HLD.

It must remain distinct from MaCo implementation exercises.

---

## ADR-005: Build a Browser-Based IDE for Bugs

**Status:** Proposed.

### Context

A realistic debugging challenge requires more than a code editor.

Candidates need to explore repositories, edit multiple files, execute tests and inspect program behavior.

### Decision

Build an embedded browser IDE inside The Design Round.

### Requirements

- Multi-file editor.
- Repository explorer.
- Execution.
- Test runner.
- Debugger.
- Challenge timer.
- Submission.
- Language-specific runtimes.

### Consequences

The platform can deliver realistic codebase-based challenges.

The engineering effort is significantly higher than building conventional question pages.

---

## ADR-006: Prefer Local-First Execution

**Status:** Proposed.

### Context

Cloud execution introduces:
- Infrastructure costs.
- Container provisioning.
- Latency.
- Repository uploads.
- Operational complexity.

### Decision

Prefer execution on the candidate's device wherever feasible.

Use:
- Web Workers.
- WebAssembly.
- Browser-compatible runtimes.
- Pyodide.
- Browser filesystem APIs.
- OPFS.

### Consequences

Positive:
- Lower infrastructure costs.
- Better privacy.
- Lower execution latency.
- Offline potential.

Limitations:
- Browser sandbox restrictions.
- Runtime compatibility.
- Hidden test protection.
- Memory and CPU limitations.

---

## ADR-007: Introduce a Language Runtime Abstraction

**Status:** Proposed.

### Context

Different languages require different runtimes and debugging capabilities.

### Decision

Use a common runtime interface with language-specific implementations.

Potential adapters:
- JavaScript.
- TypeScript.
- Python.
- C/C++.
- Rust.
- Java.

### Consequences

The IDE UI remains language-independent.

Language support can be introduced incrementally.

---

## ADR-008: Use a Common Debugger Abstraction

**Status:** Proposed.

### Context

Each language has different execution and debugging mechanisms.

### Decision

Investigate DAP as the common debugger interface.

### Consequences

A shared debugging UI can support different language adapters.

DAP does not eliminate the need for browser-compatible runtime-specific debugger implementations.

---

## ADR-009: Support Fully Local and Hybrid Evaluation

**Status:** Proposed.

### Context

Local evaluation is ideal for practice, but hidden tests cannot be trusted to remain secret inside a client-controlled environment.

### Decision

Support an architecture that can offer:

1. Fully local practice.
2. Hybrid remote final evaluation.
3. Optional local companion execution.

### Consequences

Practice challenges can remain inexpensive and privacy-oriented.

Serious assessments can introduce stronger server-side validation.

---

## ADR-010: Make Challenge Content Independent of the IDE

**Status:** Proposed.

### Context

Challenge content should not be coupled to the editor implementation or language runtime.

### Decision

Define a versioned, self-contained challenge package format.

It should describe:
- Repository.
- Runtime.
- Tests.
- Evaluation.
- Metadata.
- Hints.
- Difficulty.
- Language.
- Bug categories.

### Consequences

The same challenge engine can serve different languages and IDE implementations.

---

# 16. Suggested Implementation Roadmap

This is a proposed roadmap, not a committed release schedule.

## Phase 1 — Product Foundation

- Finalize Bugs taxonomy.
- Define Bugs25 / 50 / 75 / All criteria.
- Define FE taxonomy.
- Define challenge metadata schema.
- Design challenge package format.
- Select initial supported language.
- Create a few representative challenges.

Deliverable: A working product/content specification.

## Phase 2 — Minimal Browser IDE

Start with JavaScript/TypeScript.

Implement:
- Monaco Editor.
- File explorer.
- Multi-file workspace.
- Basic editing.
- Execution through Web Workers.
- Console output.
- Test runner.
- Challenge loading.

Deliverable: A browser IDE capable of completing a simple debugging exercise.

## Phase 3 — Debugger

Implement:
- Breakpoints.
- Pause/resume.
- Step over.
- Step into.
- Step out.
- Variables.
- Call stack.
- Runtime error inspection.

Deliverable: Interactive JavaScript debugging.

## Phase 4 — First Bugs Challenges

Create initial challenge set.

Suggested starting distribution:
- Logic.
- State.
- Async.
- API contracts.
- Caching.
- Performance.

Implement:
- Bug report.
- Repository.
- Visible tests.
- Candidate editing.
- Test execution.
- Submission.
- Results.

Deliverable: First complete Bugs experience.

## Phase 5 — Python

Investigate Pyodide integration.

Implement:
- Python runtime.
- Test execution.
- Output capture.
- Error handling.
- Debugging feasibility.

Deliverable: Python challenge support.

## Phase 6 — Repository and Git Experience

Implement:
- File System Access API.
- OPFS workspace.
- Local persistence.
- Git status.
- Diff.
- Commit.
- Optional GitHub integration.

Deliverable: More realistic local repository experience.

## Phase 7 — Advanced Evaluation

Investigate:
- Hidden tests.
- Hybrid evaluation.
- Session analytics.
- Submission validation.
- Anti-tampering limitations.

Deliverable: Assessment-ready Bugs challenges.

## Phase 8 — Additional Languages

Investigate C/C++, Rust, Java and Go based on demand and runtime feasibility.

Do not promise full support before actual execution and debugger compatibility is validated.

## Phase 9 — FE Track

Build FE25 / FE50 / FE75 / FEAll content and integrate it into the existing platform.

Prioritize:
- Frontend architecture.
- State management.
- Performance.
- Browser APIs.
- Reliability.
- UX engineering.

## Phase 10 — AI-Assisted Modes

Introduce AI-assisted debugging and code-review challenges.

Allow candidates to work with AI tools while evaluating their ability to validate and own the final result.

---

# 17. Initial Acceptance Criteria

## Bugs Challenge

A challenge is ready for release when:

- [ ] It has a well-defined bug report.
- [ ] It contains a usable repository.
- [ ] It has a clear initial failure.
- [ ] The bug is reproducible.
- [ ] The candidate can edit relevant files.
- [ ] The candidate can execute tests.
- [ ] Test results are visible.
- [ ] The candidate can validate a fix.
- [ ] The challenge has a documented root cause.
- [ ] Expected behavior is defined.
- [ ] Difficulty is assigned.
- [ ] Language is specified.
- [ ] Bug taxonomy is assigned.
- [ ] Hints are available where appropriate.
- [ ] The challenge can be completed without requiring an undisclosed backend dependency.

## IDE

- [ ] Editor works.
- [ ] File tree works.
- [ ] Multiple files can be edited.
- [ ] Workspace state is preserved.
- [ ] Execution does not block the UI.
- [ ] Runtime errors are visible.
- [ ] Tests can be executed.
- [ ] Execution can be terminated.
- [ ] Resource limits exist.
- [ ] Browser security boundaries are respected.

## Debugger

- [ ] Breakpoints work.
- [ ] Execution can pause.
- [ ] Execution can resume.
- [ ] Step over works.
- [ ] Step into works.
- [ ] Step out works.
- [ ] Variables can be inspected.
- [ ] Call stack is available.
- [ ] Runtime failures are inspectable.

Only mark a debugger feature supported after testing it against the actual language runtime.

---

# 18. Open Questions and Decisions Still Required

These are intentionally unresolved.

## Product

1. Should FE use the abbreviation FE or a more descriptive label?
2. Should company-specific collections be a separate navigation category or filters?
3. Should Bugs be positioned primarily as interview preparation or equally as continuous engineering practice?
4. Should all challenges be timed?
5. Should users have separate practice and assessment modes?
6. Should AI-assisted challenges be a separate category or a mode available across challenges?

## Content

1. Final question counts for Bugs25 / 50 / 75 / All.
2. Final question counts for FE25 / 50 / 75 / All.
3. Initial supported languages.
4. Initial challenge difficulty distribution.
5. Repository size and complexity guidelines.
6. How many visible and hidden tests each challenge needs.
7. Whether every challenge must require debugger usage.
8. How to distinguish company-inspired exercises from verified company interview questions.

## Technical

1. Monaco versus CodeMirror.
2. File System Access API versus OPFS as the primary workspace.
3. Runtime architecture and worker lifecycle.
4. JavaScript debugging implementation.
5. Pyodide debugger feasibility.
6. DAP compatibility with browser runtimes.
7. Local Git implementation.
8. Test runner design.
9. Challenge package versioning.
10. Local persistence and recovery.
11. Memory and CPU resource limits.
12. Browser compatibility matrix.
13. Offline support.
14. Hybrid evaluation requirements.
15. Whether a local companion is ever justified.

## Assessment

1. Whether to expose hidden tests.
2. Whether to score debugging process.
3. How to distinguish correct fixes from hardcoded workarounds.
4. How to evaluate test quality.
5. How to handle alternative valid fixes.
6. Whether candidate telemetry should be local-only or optionally synchronized.
7. How to avoid unfairly penalizing candidates for different investigation approaches.

---

# 19. Product Principles — Non-Negotiable Direction

The following principles should guide future implementation decisions.

### 1. SDE1+ first

Build for engineers who already understand programming fundamentals and want to become stronger engineers.

### 2. Engineering, not just coding

The platform should develop design, implementation, investigation, debugging and reasoning capabilities.

### 3. Realistic challenges

Where practical, prefer realistic repositories, realistic requirements and realistic failure scenarios over artificial isolated exercises.

### 4. AI-aware

AI is part of modern software engineering. Teach users to validate and own AI-generated work rather than simply banning AI.

### 5. Local-first where feasible

Prefer client-side execution, repository handling and debugging whenever technically and securely possible.

### 6. Practical learning

Users should do the work, not just read explanations.

### 7. Structured progression

Arch, FE, MaCo and Bugs should have clear sheet progressions.

### 8. Continuous improvement

The platform should be useful to working engineers even when they are not preparing for interviews.

### 9. Honest company attribution

Do not misrepresent original simulations as actual company interview questions.

### 10. Avoid artificial feature expansion

The IDE exists to enable meaningful engineering challenges. Do not build an IDE for its own sake.

---

# 20. Final Product Vision

The Design Round should evolve into a platform that prepares software engineers for the realities of modern engineering.

The four tracks represent four important capabilities:

| Track | What the engineer learns |
|---|---|
| Arch | Design scalable systems |
| FE | Architect scalable frontend applications |
| MaCo | Implement maintainable software |
| Bugs | Investigate and fix existing software |

The broader engineering loop:

```text
                  THE DESIGN ROUND
                          │
              Modern Engineering Skills
                          │
        ┌─────────────────┼─────────────────┐
        │                 │                 │
       ARCH               FE               MaCo
        │                 │                 │
    Design systems   Design frontend    Build software
        │                 │                 │
        └─────────────────┼─────────────────┘
                          │
                         Bugs
                          │
                   Fix existing systems
                          │
                          ▼
                 Engineering Judgment
                          │
                          ▼
                 AI-Era Engineering
```

The proposed Bugs experience adds an especially important dimension: the ability to understand software that someone else has written.

The proposed FE track expands the platform beyond traditional backend-centric system design and implementation.

Together, these changes make the platform more relevant to the actual work of modern software engineers.

## Core Brand Message

**The Design Round**

**Modern Engineering Preparation for the AI Era.**

**Design it. Build it. Debug it.**

Arch. FE. MaCo. Bugs.

---

# Appendix A — Initial Research References

These are research leads discussed during planning. Candidate reports should be independently revalidated before using them as official company-interview claims.

- Stripe interview experiences: https://interviewexperiences.in/company/stripe
- Stripe candidate discussion: https://leetcode.com/discuss/post/7595344/
- Stripe interview preparation: https://www.tryexponent.com/guides/stripe-software-engineer-interview
- DoorDash candidate interview discussions: https://www.glassdoor.co.in/Interview/DoorDash-Manager-Strategy-Operations-Interview-Questions-EI_IE813073.0%2C8_KO9%2C36.htm
- Debugging interview format: https://www.techinterview.org/post/3233476091/debugging-interview-format/
- Stripe debugging interview preparation: https://trylarpy.com/interviews/stripe/bug-squash-debugging

# Appendix B — Technical References

Technologies to investigate:

- Monaco Editor: https://microsoft.github.io/monaco-editor/
- CodeMirror: https://codemirror.net/
- Pyodide: https://pyodide.org/
- WebAssembly: https://webassembly.org/
- Emscripten: https://emscripten.org/
- isomorphic-git: https://isomorphic-git.org/
- Debug Adapter Protocol: https://microsoft.github.io/debug-adapter-protocol/
- File System Access API: https://developer.mozilla.org/en-US/docs/Web/API/File_System_API
- Origin Private File System: https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system
- IndexedDB: https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API
- Web Workers: https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API
- Tree-sitter: https://tree-sitter.github.io/tree-sitter/

---

**End of planning document.**

<<<<<<< HEAD
**Document maintenance:** Update this ADR as product decisions are finalized. Preserve the distinction between proposed architecture, implemented functionality and experimentally validated capabilities.
=======
**Document maintenance:** Update this ADR as product decisions are finalized. Preserve the distinction between proposed architecture, implemented functionality and experimentally validated capabilities.
>>>>>>> 6592083 (Add validation and reporting scripts for content consistency and code execution)
