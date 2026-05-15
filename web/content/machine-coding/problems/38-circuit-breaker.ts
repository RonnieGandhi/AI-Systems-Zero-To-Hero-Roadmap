export const title = "Circuit Breaker";
export const summary = "Design a circuit breaker component that wraps remote service calls, tracks failure rates in a sliding window, transitions through CLOSED/OPEN/HALF_OPEN states, and auto-recovers.";
export const category = "Resilience";
export const difficulty = 3;
export const keyFocus = "State Transitions (Open/Closed)";
export const content = `# Circuit Breaker

## Problem statement

Design a circuit breaker component that wraps remote service calls, tracks failure rates in a sliding window, transitions through CLOSED/OPEN/HALF_OPEN states, and auto-recovers.

## Core entities

- \`CircuitBreaker\` with current \`State\` (CLOSED, OPEN, HALF_OPEN)
- \`SlidingWindowCounter\` tracking failure and success counts over last N calls or N seconds
- \`CircuitBreakerConfig\`: failureThreshold (%), waitDurationMs, halfOpenCallCount
- \`CircuitBreakerRegistry\` for per-service instances

## Key design decisions

- **State machine**: CLOSED monitors failures; OPEN fast-fails for \`waitDurationMs\`; HALF_OPEN allows probe calls to test recovery
- \`AtomicReference<State>\` for lock-free concurrent state transitions
- Sliding window: count-based (last N calls) or time-based (last N seconds) — configurable

## Critical interview points

- Half-open concurrent calls: limit to \`halfOpenCallCount\` simultaneously; use \`AtomicInteger\` permit counter
- Fallback: caller registers a fallback \`Supplier<T>\` executed when circuit is OPEN
- Metrics: emit \`circuitbreaker.state_transition\`, \`circuitbreaker.call.success/failure\` events

## Interview checklist

1. Implement state transitions: CLOSED → OPEN on threshold breach
2. Auto-transition OPEN → HALF_OPEN after \`waitDurationMs\`
3. HALF_OPEN: N successes → CLOSED; any failure → OPEN
4. Sliding failure window with atomic counters
5. Register fallback and emit transition events`;
