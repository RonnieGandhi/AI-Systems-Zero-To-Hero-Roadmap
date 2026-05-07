# Open Closed Principle (OCP)

## Core Idea

Software entities should be open for extension and closed for modification.

## Why it matters in machine coding

Interviewers often ask for feature extension mid-way. OCP helps you add new behavior without editing stable core flow repeatedly.

## Practical example

Payment processing with plugin-style handlers:
- `PaymentHandler` interface
- `CardPaymentHandler`, `UPIPaymentHandler`, `WalletPaymentHandler`
- `PaymentRouter` resolves handler by type

To add `NetBanking`, add one class and register it. Avoid large if-else chains.

## Interview checklist

1. Locate variation points in requirements.
2. Model them as interfaces/strategies.
3. Keep core orchestrator stable.
4. Show one extension path as proof.

## Common pitfall

Premature abstraction for code that is unlikely to change.
