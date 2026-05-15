export const title = "Banking Ledger";
export const summary = "Design a core banking ledger using double-entry bookkeeping — every financial event creates two journal entries (debit + credit), maintaining immutability, auditability, and balance invariants.";
export const category = "Fintech";
export const difficulty = 4;
export const keyFocus = "Double-entry, Immutability";
export const content = `# Banking Ledger

## Problem statement

Design a core banking ledger using double-entry bookkeeping — every financial event creates two journal entries (debit + credit), maintaining immutability, auditability, and balance invariants.

## Core entities

- \`Account\` with accountId, \`AccountType\` (ASSET, LIABILITY, EQUITY, INCOME, EXPENSE), currency
- \`JournalEntry\` with entryId, referenceId (transaction), debitAccountId, creditAccountId, amount, timestamp
- \`Ledger\` (append-only \`List<JournalEntry>\`) — no updates, no deletes
- \`BalanceCalculator\` deriving current balance from journal entries: \`balance = SUM(credits) - SUM(debits)\`
- \`TrialBalance\` verifying \`SUM(all debits) == SUM(all credits)\` at any point in time

## Key design decisions

- Immutable journal: entries are never modified; corrections use reversal entries (debit↔credit swap)
- Atomic pair: debit and credit entries written in a single transaction — no partial records
- Trial balance invariant: \`total debits == total credits\` always; violation signals a bug

## Critical interview points

- Idempotency: each \`referenceId\` (external transaction ID) should produce at most one journal entry pair — check before insert
- Historical balance: balance as-of a date = sum of entries with \`timestamp <= date\`
- Regulatory audit: full immutable log with user, timestamp, and reference ID is required

## Interview checklist

1. Model \`Account\` and \`JournalEntry\` with double-entry constraint
2. Implement \`postTransaction(debitAcc, creditAcc, amount, referenceId)\` atomically
3. \`getBalance(accountId, asOfDate)\` from journal sum
4. \`trialBalance()\` asserting global debit == credit invariant
5. Implement reversal: post a new entry pair with swapped debit/credit for corrections`;
