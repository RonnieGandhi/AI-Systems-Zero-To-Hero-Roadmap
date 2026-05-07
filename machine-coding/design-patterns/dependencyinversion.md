# Dependency Inversion Principle (DIP)

## Core Idea

High-level modules should depend on abstractions, not concrete implementations.

## Why it matters in machine coding

DIP keeps orchestration logic testable and framework-agnostic. It also makes late interview requirement changes easier to absorb.

## Practical example

`BookingService` should depend on:
- `SeatInventoryPort`
- `PaymentPort`
- `NotificationPort`

Concrete adapters implement these ports for Redis, PostgreSQL, Stripe, email providers, etc.

## Interview checklist

1. Identify external dependencies first.
2. Define boundary interfaces (ports).
3. Inject implementations from composition root.
4. Test high-level logic with mocks/fakes.

## Common pitfall

Depending on abstractions but leaking concrete-specific details into interface signatures.
