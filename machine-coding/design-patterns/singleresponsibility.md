# Single Responsibility Principle (SRP)

## Core Idea

A class should have only one reason to change.

## Why it matters in machine coding

When one class handles validation, persistence, notification, and business rules together, every change becomes risky. SRP keeps code easy to test and easier to evolve under interview constraints.

## Practical example

Bad: `OrderService` validates input, calculates discounts, writes DB rows, and sends emails.

Better split:
- `OrderValidator`
- `PricingService`
- `OrderRepository`
- `NotificationService`
- `OrderApplicationService` for orchestration

## Interview checklist

1. Identify class responsibilities explicitly.
2. Extract responsibilities that change at different rates.
3. Keep orchestration thin and delegate behavior.
4. Add focused unit tests per responsibility.

## Common pitfall

Over-splitting too early. Start with clear seams, then split where change pressure is real.
