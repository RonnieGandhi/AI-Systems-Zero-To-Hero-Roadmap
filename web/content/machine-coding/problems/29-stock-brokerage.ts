export const title = "Stock Brokerage System";
export const summary = "Design a stock brokerage system supporting market and limit order placement, order matching engine, portfolio tracking, and trade history.";
export const category = "Fintech";
export const difficulty = 4;
export const keyFocus = "Command Pattern, Order Matching";
export const content = `# Stock Brokerage System

## Problem statement

Design a stock brokerage system supporting market and limit order placement, order matching engine, portfolio tracking, and trade history.

## Core entities

- \`Order\` with type (MARKET/LIMIT), side (BUY/SELL), symbol, quantity, limit price
- \`OrderBook\` per symbol: sorted bid (desc) and ask (asc) priority queues
- \`MatchingEngine\` crossing bids and asks when prices overlap
- \`Portfolio\` tracking holdings and average cost
- \`TradeHistory\` append-only log per user

## Key design decisions

- **Command pattern**: \`PlaceOrder\`, \`CancelOrder\`, \`ModifyOrder\` as command objects — supports undo and audit log
- Order book per-symbol with \`PriorityQueue\` sorted by price-time priority
- Matching engine: market order fills immediately at best available price; limit order rests until matched

## Critical interview points

- Concurrency: matching engine must process one order at a time per symbol — single-threaded per symbol or per-symbol lock
- Partial fills: order may match multiple counterparties — track remaining quantity
- Cancel after partial fill: subtract filled quantity, return rest to order book

## Interview checklist

1. Model Order and OrderBook with bid/ask queues
2. Implement limit order matching: cross when best bid >= best ask
3. Handle market order: consume as many counterparty orders as needed
4. Use command pattern for order operations
5. Discuss price-time priority and tick size constraints`;
