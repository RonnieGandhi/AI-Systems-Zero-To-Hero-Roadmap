export const title = "Snake & Ladder";
export const summary = "Design a Snake & Ladder board game supporting multiple players, configurable snakes/ladders, and dice rolls with win detection.";
export const category = "Games";
export const difficulty = 2;
export const keyFocus = "Entity Modeling, Game Loop";
export const content = `# Snake & Ladder

## Problem statement

Design a Snake & Ladder board game supporting multiple players, configurable snakes/ladders, and dice rolls with win detection.

## Core entities

- \`Board\` with \`Cell\` array, snake map (head→tail), ladder map (base→top)
- \`Player\` with current position
- \`Dice\` with configurable sides
- \`Game\` orchestrates turn order and win condition

## Key design decisions

- Board is immutable after construction — snakes/ladders injected at setup
- \`Game.takeTurn()\` encapsulates roll → move → apply → check win in one method
- Separate \`nextPosition()\` from \`applySpecialCell()\` for testability

## Critical interview points

- Multi-dice: sum all dice, apply modifiers once at final position
- Chained snakes/ladders: snake tail could land on a ladder base — decide if single-step or recursive
- Win condition: must land **exactly** on final cell or overshoot allowed?

## Interview checklist

1. Ask about dice count, board size, and multiple players
2. Build Board with snake/ladder maps
3. Implement core turn loop
4. Handle boundary (overshoot) and chain cases
5. Add basic test for a forced win path`;
