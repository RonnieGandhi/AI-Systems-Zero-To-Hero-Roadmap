export const title = "Multi-Currency Wallet";
export const summary = "Design a multi-currency wallet supporting holdings in multiple currencies, FX conversion at current rates, cross-currency transfers, and precise decimal handling.";
export const category = "Fintech";
export const difficulty = 3;
export const keyFocus = "FX Rate Service, Rounding";
export const content = `# Multi-Currency Wallet

## Problem statement

Design a multi-currency wallet supporting holdings in multiple currencies, FX conversion at current rates, cross-currency transfers, and precise decimal handling.

## Core entities

- \`CurrencyBalance\` per wallet: \`Map<CurrencyCode, BigDecimal>\`
- \`FXRateService\` fetching or caching live exchange rates with TTL
- \`ConversionService\` converting amounts with fee deduction and rounding
- \`CrossCurrencyTransfer\` orchestrating debit in source currency, credit in target
- \`AuditLog\` recording pre/post rates and amounts for compliance

## Key design decisions

- Always use \`BigDecimal\` with \`HALF_EVEN\` rounding (banker's rounding) — no float/double
- Rate spread: apply a markup on mid-market rate for conversion fee
- Lock rate on quote: rate valid for N minutes — user confirms before rate expires

## Interview checklist

1. Model per-currency balance map per wallet
2. Fetch and cache FX rate with TTL
3. Compute conversion: \`targetAmount = sourceAmount × rate × (1 - feeRate)\` with BigDecimal rounding
4. Execute atomic debit source + credit target
5. Record FX rate used in audit log for dispute resolution`;
