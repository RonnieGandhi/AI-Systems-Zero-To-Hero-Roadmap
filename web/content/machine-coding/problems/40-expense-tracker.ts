export const title = "Expense Tracker";
export const summary = "Design a personal expense tracker supporting transaction entry, category tagging, monthly budget limits, spending summaries, and trend visualization data.";
export const category = "Fintech";
export const difficulty = 2;
export const keyFocus = "Aggregation, Category Strategy";
export const content = `# Expense Tracker

## Problem statement

Design a personal expense tracker supporting transaction entry, category tagging, monthly budget limits, spending summaries, and trend visualization data.

## Core entities

- \`Transaction\` with amount, date, merchant, \`Category\`, and optional note
- \`Budget\` per category per month with limit and spent-so-far
- \`ExpenseService\` for CRUD on transactions and budget queries
- \`SummaryReport\` with totals by category, month-over-month delta
- \`CategoryStrategy\` (auto-categorize by merchant keyword or manual override)

## Key design decisions

- Category auto-assignment: rule-based \`CategoryStrategy\` maps merchant name patterns to categories
- Budget alert: check spent vs limit on each transaction add; emit alert if over threshold
- Aggregations computed on-the-fly from transaction list or pre-aggregated per-month

## Critical interview points

- Split transactions: one transaction shared across multiple categories — store as multiple sub-entries
- Recurring detection: transactions with same merchant/amount on similar cadence — flag automatically
- Export: CSV/JSON export of filtered transaction range

## Interview checklist

1. Model \`Transaction\` and \`Budget\` with month-based keying
2. Auto-categorize transactions using keyword rules
3. Check budget on each insertion; fire alert on overspend
4. Compute monthly summary with category breakdown
5. Discuss recurring detection using merchant + amount + interval heuristics`;
