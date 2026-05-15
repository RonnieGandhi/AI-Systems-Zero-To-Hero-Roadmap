export const title = "Digital Wallet";
export const summary = "Design a digital wallet system supporting top-up, peer-to-peer transfer, withdrawal, and transaction history with ACID guarantees.";
export const category = "Fintech";
export const difficulty = 4;
export const keyFocus = "ACID, Atomic Money Transfer";
export const content = `# Digital Wallet

## Problem statement

Design a digital wallet system supporting top-up, peer-to-peer transfer, withdrawal, and transaction history with ACID guarantees.

## Core entities

- \`Wallet\` with owner and \`balance\` (BigDecimal for precision)
- \`Transaction\` with source, destination, amount, type, idempotency key, status
- \`WalletService\` coordinating debit/credit atomically
- \`TransactionLedger\` append-only event log
- \`IdempotencyStore\` mapping request keys to completed transactions

## Key design decisions

- Transfer = atomic debit source + credit destination — never partial; use two-phase commit or compensating transaction
- Idempotency key checked before processing — duplicate request returns cached result
- Ledger is append-only; balance derived from ledger sum or maintained as a running counter with reconciliation

## Critical interview points

- Negative balance: debit must check balance and debit atomically — read-then-write race condition
- Currency precision: never use \`float\`/\`double\` — use \`BigDecimal\` with explicit rounding mode
- Concurrent transfers: row-level lock or optimistic locking with version on wallet record

## Interview checklist

1. Model Wallet and Transaction entities
2. Implement atomic debit+credit with rollback on failure
3. Add idempotency check before processing
4. Implement append-only ledger with balance derivation
5. Discuss distributed transaction (2PC vs SAGA) for cross-service transfers`;
