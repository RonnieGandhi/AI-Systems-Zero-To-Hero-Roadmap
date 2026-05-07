# Chain of Responsibility Pattern

Category: Behavioral Design Pattern

## Intent

Explain how Chainofresponsibility helps decouple responsibilities and improve maintainability in object-oriented systems.

## When to use

- You see repeated conditional logic for behavior selection.
- You need easier extension without editing core client flow.
- You want better testability through abstraction boundaries.

## Core structure

- Context/client: orchestrates business flow.
- Abstractions/interfaces: stable contracts.
- Concrete implementations: interchangeable behavior units.
- Optional coordinator/factory: resolves implementations.

## Typical interview walkthrough

1. Start with the naive implementation and identify pain points.
2. Introduce abstraction boundaries.
3. Move volatile behavior behind the pattern.
4. Show how a new variant is added with minimal client changes.
5. Discuss trade-offs in complexity vs extensibility.

## Minimal pseudocode sketch

```java
interface Contract { void execute(); }

class VariantA implements Contract {
    public void execute() { /* behavior A */ }
}

class VariantB implements Contract {
    public void execute() { /* behavior B */ }
}

class Client {
    private final Contract dependency;
    Client(Contract dependency) { this.dependency = dependency; }
    void run() { dependency.execute(); }
}
```

## Common pitfalls

- Over-engineering for very small, stable code paths.
- Leaking concrete-type checks back into client code.
- Missing tests for extension scenarios.

## Production-grade considerations

- Add validation around configuration-driven wiring.
- Add metrics/logging at abstraction boundaries.
- Keep interfaces focused and cohesive.
- Add contract tests for all implementations.

## Interview discussion prompts

1. What trade-off does this pattern make compared to a simple switch?
2. How do you keep this pattern from becoming too abstract?
3. Where would dependency injection fit into this design?
