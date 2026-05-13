# Machine Coding: Design Patterns & SOLID Principles

> **Read these as companion guides to the machine coding problems.** Each pattern maps to specific problems. All code examples include Java, Python, and C++ implementations with language-switchable tabs.

---

## How to Use This

### If you're preparing for a machine coding round (45 min)

Read these in order:

1. **SOLID** (5 principles, ~50 min total) — the foundation of every clean design
2. **Strategy** (#1 pattern in LLD) — appears in 15+ problems
3. **Observer** — notification, pub-sub, live updates
4. **State** — vending machine, elevator, order workflows
5. **Factory** — object creation (parking spots, chess pieces, payment handlers)
6. **Singleton** — central managers (parking lot, logger, config)
7. **Command** — undo/redo, job scheduling
8. **Chain of Responsibility** — logging levels, validator chains

Then skim the remaining patterns knowing where they apply.

### Pattern → Problem Mapping

| Pattern | Key Problems |
|---|---|
| **Strategy** | Splitwise (#5), Parking Lot (#1), Payment (#16), Cache (#31), Notification (#18), Ranking (#52) |
| **Observer** | Notification Service (#18), Pub-Sub (#11), Live Reactions (#72), Live Comments (#73), Stock Brokerage (#29), Chat (#37) |
| **State** | Vending Machine (#7), Elevator (#3), Order State (#68), ATM (#13), Chess (#14) |
| **Factory** | Parking Lot (#1), Chess (#9), Vending Machine (#7), Notification (#18) |
| **Singleton** | Parking Lot (#1), Logger (#15), Cache (#31), Job Scheduler (#32) |
| **Command** | Job Scheduler (#32), Elevator (#3), Excel/Edit (#56), Chess (#14) |
| **Chain of Resp** | Logger (#15), Notification (#18), Fraud Detection (#49), Content Moderation |
| **Decorator** | Logger (#15), Notification (#18) |
| **Adapter** | Payment Gateway (#16) |
| **Composite** | File System (#20), Organization hierarchy |
| **Facade** | Hotel Booking (#16), Ecommerce Cart (#61), Cab Sharing (#23) |
| **Builder** | Hotel Booking (#16), Email (#57), Query builder (#25) |
| **Template Method** | Build pipeline, Data import |
| **Mediator** | Chat Room (implied in #37 / #7) |
| **Memento** | Text editor undo, Checkpoint save |
| **Visitor** | Tax calculator, Report generation |
| **Prototype** | Cache clone, Config template |
| **Object Pool** | DB connection pool |
| **Proxy** | Lazy loading, Access control, Caching |
| **Flyweight** | Text editor glyph sharing |
| **Abstract Factory** | UI themes, Cross-platform rendering |
| **Bridge** | Remote + Device |
| **Iterator** | Custom collection traversal |
| **Interpreter** | Expression evaluator, Rule engine |
| **MVC** | Web framework architecture |
| **Null Object** | Null-safe logger, Config |

---

## Files

### SOLID Principles

| # | File | Core Idea |
|---|---|---|
| 1 | `singleresponsibility.md` | A class should have one reason to change |
| 2 | `openclosed.md` | Open for extension, closed for modification |
| 3 | `liskovsubstitution.md` | Subtypes must be substitutable for base types |
| 4 | `interfacesegregation.md` | Don't depend on methods you don't use |
| 5 | `dependencyinversion.md` | Depend on abstractions, not concretions |

### Creational Patterns (6)

| # | File | Use When |
|---|---|---|
| 6 | `singleton.md` | Need exactly one instance |
| 7 | `factory.md` | Centralize object creation |
| 8 | `abstractfactory.md` | Create families of related products |
| 9 | `builder.md` | Many optional constructor parameters |
| 10 | `prototype.md` | Expensive creation — clone instead |
| 11 | `objectpool.md` | Reuse expensive objects (DB connections) |

### Structural Patterns (7)

| # | File | Use When |
|---|---|---|
| 12 | `adapter.md` | Incompatible interfaces need to work together |
| 13 | `bridge.md` | Decouple abstraction from implementation |
| 14 | `composite.md` | Tree structures (file system, menu) |
| 15 | `decorator.md` | Add behavior dynamically without subclassing |
| 16 | `facade.md` | Simplified interface to a complex subsystem |
| 17 | `flyweight.md` | Share intrinsic state across many objects |
| 18 | `proxy.md` | Control access to an object |

### Behavioral Patterns (11)

| # | File | Use When |
|---|---|---|
| 19 | `strategy.md` | Interchangeable algorithms (pricing, split, payment) |
| 20 | `observer.md` | One-to-many notification on state change |
| 21 | `command.md` | Encapsulate request as object (undo/queue) |
| 22 | `state.md` | Object changes behavior based on internal state |
| 23 | `chainofresponsibility.md` | Processing pipeline with pass-or-handle |
| 24 | `iterator.md` | Sequential access without exposing representation |
| 25 | `mediator.md` | Centralize communication between objects |
| 26 | `memento.md` | Save/restore object state (undo) |
| 27 | `templatemethod.md` | Algorithm skeleton with overridable steps |
| 28 | `visitor.md` | New operations on stable object structures |
| 29 | `interpreter.md` | Evaluate grammar/expressions (rare) |

### Additional Patterns (2)

| # | File | Use When |
|---|---|---|
| 30 | `mvc.md` | Split UI (View) from logic (Model) from coordination (Controller) |
| 31 | `nullobject.md` | Eliminate null checks with no-op implementation |

---

## Each File Contains

- **Learning contract** — study time, interview weight, problem mapping
- **What problem it solves** — the concrete pain point
- **Working multi-class code** — with language-switchable tabs (Java / Python / C++)
- **Where it appears** — direct mapping to your machine coding problems
- **Comparison with similar patterns** — e.g., Strategy vs State, Proxy vs Decorator
- **Common interview traps**
- **3-minute revision card**

---

## Quick Decision Matrix

Your system needs to...

| Problem | Pattern |
|---|---|
| Swap algorithms at runtime | **Strategy** |
| Notify multiple objects of state change | **Observer** |
| Object behaves differently in different states | **State** |
| Queue or undo operations | **Command** |
| Pass request through a processing pipeline | **Chain of Responsibility** |
| Centralize object creation | **Factory** |
| Ensure single instance | **Singleton** |
| Add behavior dynamically | **Decorator** |
| Make incompatible APIs work together | **Adapter** |
| Build a tree structure (files, menus) | **Composite** |
| Simplify complex subsystem for client | **Facade** |
| Save/restore state | **Memento** |