export const title = "ATM Machine";
export const summary = "Design an ATM system supporting authentication, balance inquiry, cash withdrawal, and deposit with concurrent account access safety.";
export const category = "Fintech";
export const difficulty = 3;
export const keyFocus = "Chain of Responsibility, State";
export const content = `# ATM Machine

## Problem statement

Design an ATM system supporting authentication, balance inquiry, cash withdrawal, and deposit with concurrent account access safety.

## Core entities

- \`ATM\` with current \`ATMState\` (Idle, CardInserted, PINVerified, Transaction)
- \`Card\`, \`Account\` with balance and transaction history
- \`CashDispenser\` with denomination inventory
- \`TransactionProcessor\` handling debit/credit atomically
- Request pipeline: \`AuthHandler\` → \`BalanceCheckHandler\` → \`CashHandler\`

## Key design decisions

- **State pattern**: card-inserted state rejects PIN entry in idle — clean guard logic
- **Chain of Responsibility**: each handler validates one concern and passes on or rejects
- Account balance update uses compare-and-swap to prevent double-withdrawal

## Critical interview points

- Double-withdrawal: network timeout after debit but before dispense — idempotency key per transaction
- Denomination selection: greedy from highest denomination, handle cannot-make-change case
- Card skimmer protection: PIN entry masked; no PIN stored after session ends

## Interview checklist

1. Model ATMState transitions: Idle → CardInserted → PINVerified → Dispensing → Idle
2. Implement Chain of Responsibility for request validation
3. Implement cash dispenser with denomination selection
4. Handle idempotency for dispensing failures
5. Discuss account locking for concurrent access`;
