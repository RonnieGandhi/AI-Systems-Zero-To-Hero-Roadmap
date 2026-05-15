export const title = "Vending Machine";
export const summary = "Design a vending machine that accepts coins/notes, dispenses products, handles insufficient funds, gives change, and supports admin restocking.";
export const category = "Utility";
export const difficulty = 3;
export const keyFocus = "State Pattern (Idle/Dispense)";
export const content = `# Vending Machine

## Problem statement

Design a vending machine that accepts coins/notes, dispenses products, handles insufficient funds, gives change, and supports admin restocking.

## Core entities

- \`VendingMachine\` with current \`VendingState\` and inventory map
- States: \`IdleState\`, \`HasMoneyState\`, \`DispensingState\`, \`OutOfStockState\`
- \`Product\` with price and quantity
- \`Coin\`/\`Note\` enum for accepted denominations

## Key design decisions

- **State pattern**: each state implements \`insertMoney\`, \`selectProduct\`, \`dispense\`, \`cancel\`
- Illegal transitions (dispense in idle) throw without polluting machine logic
- Change dispensing uses greedy coin change from available denominator inventory

## Critical interview points

- Concurrent insertions: two users shouldn't interact with the same machine state simultaneously
- Exact-change: machine may not have correct change — decide if dispense or refund
- Admin restock during active transaction: lock machine state during restock

## Interview checklist

1. Define state transitions: Idle → HasMoney → Dispensing → Idle
2. Implement each state method
3. Add change calculation
4. Handle cancel and refund in HasMoney state
5. Show OutOfStock transition and admin restock path`;
