export const title = "Crypto Exchange";
export const summary = "Design a cryptocurrency exchange supporting order book trading, hot/cold wallet architecture, block confirmation tracking, and withdrawal security controls.";
export const category = "Fintech";
export const difficulty = 4;
export const keyFocus = "Hot/Cold Wallet, Block Confirmation";
export const content = `# Crypto Exchange

## Problem statement

Design a cryptocurrency exchange supporting order book trading, hot/cold wallet architecture, block confirmation tracking, and withdrawal security controls.

## Core entities

- \`ExchangeWallet\` segregated: \`HotWallet\` (online, for withdrawals) and \`ColdWallet\` (offline, for custody)
- \`DepositMonitor\` scanning blockchain for confirmed deposits to user addresses
- \`OrderBook\` per trading pair with bid/ask queues (as in Stock Brokerage LLD)
- \`WithdrawalService\` with manual/automated approval for amounts above threshold
- \`ConfirmationTracker\` waiting for N block confirmations before crediting deposit

## Key design decisions

- Hot wallet holds only N% of total funds (e.g. 2%) for liquidity; rest in cold storage
- Deposit confirmation: credit user balance only after K confirmations (reduces double-spend risk)
- Withdrawal queue: large withdrawals go to manual review; small go through automated hot wallet

## Interview checklist

1. Monitor blockchain for deposits to exchange addresses; track confirmation count
2. Credit user balance after K confirmations
3. Process withdrawal: check balance, deduct, queue hot wallet send
4. Enforce hot/cold threshold: sweep excess from hot to cold periodically
5. Discuss multi-sig cold wallet for theft prevention`;
