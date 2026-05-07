# Liskov Substitution Principle (LSP)

## Core Idea

Subtypes must be substitutable for their base type without breaking behavior.

## Why it matters in machine coding

Inheritance-heavy models are common in LLD rounds. If subtype behavior violates contract assumptions, bugs appear in edge cases and production incidents.

## Practical example

If `Vehicle` guarantees `start()` and `refuel()`, then an `ElectricScooter` forcing `refuel()` failure violates substitutability. Better design:
- `Vehicle` with common movement contract
- `Refuelable` and `Rechargeable` interfaces for capabilities

## Interview checklist

1. Define base contracts carefully.
2. Avoid stronger preconditions in child classes.
3. Avoid weaker postconditions in child classes.
4. Prefer capability interfaces over deep inheritance.

## Common pitfall

Using inheritance to reuse code even when domain behavior differs.
