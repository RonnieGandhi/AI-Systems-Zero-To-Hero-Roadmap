export const title = "Library Management System";
export const summary = "Design a library management system supporting book search, member checkout/return, reservation queue, and overdue penalty calculation.";
export const category = "Utility";
export const difficulty = 2;
export const keyFocus = "Search/Filter, Penalty Logic";
export const content = `# Library Management System

## Problem statement

Design a library management system supporting book search, member checkout/return, reservation queue, and overdue penalty calculation.

## Core entities

- \`Book\` with ISBN, copies count, and \`BookStatus\`
- \`Member\` with active checkouts and account standing
- \`Checkout\` with issue date and due date
- \`Reservation\` queue per book
- \`FineCalculator\` with configurable daily rate

## Key design decisions

- Per-book reservation queue (FIFO) — when returned, notify first waiting member
- Fine computed lazily on return, not pre-scheduled
- Search by title/author/ISBN using in-memory index or predicate filtering

## Critical interview points

- Concurrent checkout: two members checking out the last copy — one must fail gracefully
- Hold period: reserved copy must be held for a configurable window before being released to queue
- Member suspension: block checkout for members with outstanding fines

## Interview checklist

1. Model Book → Checkout → Member relationship
2. Implement checkout with availability check
3. Add reservation queue and notification on return
4. Calculate overdue fines on return
5. Suspend member with unpaid fines exceeding threshold`;
