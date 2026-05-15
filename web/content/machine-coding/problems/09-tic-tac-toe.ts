export const title = "Tic-Tac-Toe";
export const summary = "Design an N×N Tic-Tac-Toe game supporting two or more players, win detection in O(1) per move, and extensible board evaluation.";
export const category = "Games";
export const difficulty = 2;
export const keyFocus = "Scalable N×N Board";
export const content = `# Tic-Tac-Toe

## Problem statement

Design an N×N Tic-Tac-Toe game supporting two or more players, win detection in O(1) per move, and extensible board evaluation.

## Core entities

- \`Board\` with N×N grid and per-row/col/diagonal counters
- \`Player\` with symbol
- \`Game\` managing turn order and win/draw detection

## Key design decisions

- Track row, column, diagonal, anti-diagonal sums per player — win when any sum reaches N
- This gives O(1) win check per move instead of O(N²) full board scan
- \`Game\` delegates symbol placement to \`Board\` and queries win state after each move

## Critical interview points

- Generalize to K-in-a-row on N×N board (connect-4 variant)
- Handle draw: board full with no winner
- Undo move: remove from counter arrays — straightforward reversal

## Interview checklist

1. Build Board with counter arrays
2. Implement \`placeMove()\` updating all counters
3. Add O(1) \`checkWin()\` using counter threshold
4. Handle draw condition
5. Extend to K-in-a-row generalization`;
