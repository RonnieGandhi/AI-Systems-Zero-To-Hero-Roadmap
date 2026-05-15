export const title = "Fraud Detection Rules Engine";
export const summary = "Design a real-time fraud detection rules engine that evaluates incoming transactions against a configurable rule set, computes a risk score, and triggers actions (block, challenge, allow).";
export const category = "Security";
export const difficulty = 4;
export const keyFocus = "Predicate Logic, Thresholds";
export const content = `# Fraud Detection Rules Engine

## Problem statement

Design a real-time fraud detection rules engine that evaluates incoming transactions against a configurable rule set, computes a risk score, and triggers actions (block, challenge, allow).

## Core entities

- \`Transaction\` with amount, merchant, location, device, user history context
- \`Rule\` interface: \`double evaluate(TransactionContext)\` returning risk contribution
- \`RuleSet\` with weighted \`Rule\` list and aggregation strategy
- \`RiskScorer\` composing rule outputs into a total score
- \`ActionPolicy\` mapping score ranges to \`FraudAction\` (ALLOW, CHALLENGE, BLOCK)
- \`RuleEngine\` coordinating evaluation and action dispatch

## Key design decisions

- **Rule as predicate**: each rule is independent, stateless, and returns a risk weight — composable without coupling
- Rules loaded from config at runtime — hot-reload without restart
- Score thresholds: LOW < 30 → ALLOW; 30–70 → CHALLENGE (2FA); > 70 → BLOCK

## Critical interview points

- Latency: rules must evaluate in < 50ms for real-time checkout — no blocking I/O in rules
- Feature store: rules query pre-computed user features (30-day average, velocity) from a low-latency cache
- Explainability: each blocked transaction must record which rules contributed and their weights

## Interview checklist

1. Define \`Rule\` interface; implement velocity rule (N transactions in M minutes)
2. Compose rules into \`RuleSet\` with weights
3. Compute aggregated score; map to action
4. Hot-reload rule config without downtime
5. Log rule contributions per decision for audit trail`;
