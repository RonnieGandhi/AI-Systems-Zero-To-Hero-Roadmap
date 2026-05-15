export const title = "Deck of Cards / Poker";
export const summary = "Model a standard 52-card deck with shuffle, deal, and discard. Implement a Poker hand evaluator that classifies hands (Royal Flush → High Card) and compares two hands to determine winner.";
export const category = "Games";
export const difficulty = 3;
export const keyFocus = "Rule Engine, Hand Evaluation";
export const content = `# Deck of Cards / Poker

## Problem statement

Model a standard 52-card deck with shuffle, deal, and discard. Implement a Poker hand evaluator that classifies hands (Royal Flush → High Card) and compares two hands to determine winner.

## Core entities

- \`Suit\` enum (SPADES, HEARTS, DIAMONDS, CLUBS)
- \`Rank\` enum (TWO–ACE) with numeric value
- \`Card\` value object (rank, suit)
- \`Deck\` with shuffle (Fisher-Yates) and deal operations
- \`Hand\` (5 cards) with \`HandRank\` evaluation
- \`HandComparator\` comparing two \`HandRank\` results by rank then kicker

## Key design decisions

- **Rule Engine**: each hand type (flush, straight, etc.) is an independent checker — evaluate in descending rank order, return first match
- Straight detection: sort by rank value, check consecutive gap of 1 (Ace can be high or low)
- Kicker comparison: after matching category, compare remaining cards descending for tie-breaking

## Critical interview points

- Ace-low straight (A-2-3-4-5): treat Ace as value 1 for this check only
- Wild cards: abstracted via a \`CardValue\` interface if jokers/wild are needed
- Texas Hold'em: best 5-of-7 requires \`C(7,5)=21\` hand evaluations — same engine, more input

## Interview checklist

1. Build \`Deck\` with shuffle and typed \`deal(n)\` method
2. Implement each hand classifier as a predicate
3. Evaluate by testing classifiers in descending rank order
4. Compare two \`HandRank\` objects including kicker resolution
5. Extend to best-hand selection from 7-card Texas Hold'em input`;
