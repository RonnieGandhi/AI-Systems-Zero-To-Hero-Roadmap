export const title = "Digital Wallet (Advanced)";
export const summary = "Design a digital wallet with serialized, strongly consistent balance updates, optimistic concurrency control, double-entry ledger, and real-time fraud hold.";
export const category = "Fintech";
export const difficulty = 4;
export const keyFocus = "Serialized Balance Updates";
export const content = `# Digital Wallet (Advanced)

## Problem statement

Design a digital wallet with serialized, strongly consistent balance updates, optimistic concurrency control, double-entry ledger, and real-time fraud hold.

## Core entities

- \`Wallet\` with version (for OCC), balance, currency, status
- \`LedgerEntry\` with debitWalletId, creditWalletId, amount, referenceId, timestamp
- \`WalletService\` performing atomic transfer using CAS on wallet version
- \`FraudHoldService\` placing and releasing holds on suspected transactions
- \`BalanceReconciler\` verifying ledger sum matches wallet balance

## Key design decisions

- OCC: \`UPDATE wallet SET balance=newBalance, version=v+1 WHERE id=? AND version=v\` — retry on conflict
- Double-entry: every transfer creates two \`LedgerEntry\` rows (debit + credit) in one transaction
- Fraud hold: deduct from available balance (not total); held amount visible separately

## Interview checklist

1. Implement OCC-based \`transfer(from, to, amount)\` with retry on version conflict
2. Write double-entry ledger entries atomically with balance update
3. Place fraud hold: deduct from available, preserve total balance
4. Reconciliation: assert \`SUM(credits) - SUM(debits) == balance\` per wallet
5. Discuss row-level DB locking vs OCC trade-offs for high-concurrency wallets`;
