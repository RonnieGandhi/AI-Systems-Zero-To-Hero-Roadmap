export const title = "Splitwise";
export const summary = "Design an expense-splitting app where users can add shared expenses, track who owes whom, and settle debts with minimum cash-flow transactions.";
export const category = "Fintech";
export const difficulty = 4;
export const keyFocus = "Min-Cash Flow, Graph Modeling";
export const content = `# Splitwise

## Problem statement

Design an expense-splitting app where users can add shared expenses, track who owes whom, and settle debts with minimum cash-flow transactions.

## Core entities

- \`User\`, \`Group\`, \`Expense\` with split type (Equal, Exact, Percentage)
- \`Balance\` map: \`Map<User, Map<User, Double>>\` net owed between each pair
- \`SettlementService\` computing min-cash-flow settlement plan

## Key design decisions

- Maintain a net balance graph (not per-expense) — only the net amount between pairs matters
- **Min-Cash Flow**: reduce to net balance per person, then greedily settle max-creditor vs max-debtor
- Split strategies as a **Strategy pattern** — Equal/Exact/Percentage are interchangeable

## Critical interview points

- Circular debts: A owes B, B owes C, C owes A — simplify to two or zero transactions
- Concurrent expense addition: balance map updates must be atomic per user-pair
- Rounding errors in percentage splits — track and assign remainder to one member

## Interview checklist

1. Model \`Expense\` with split type and amount per user
2. Update net balance map on each expense add/delete
3. Implement min-cash-flow settlement algorithm
4. Show strategy pattern for Equal vs Percentage splits
5. Discuss consistency guarantees when two users add expenses simultaneously`;
