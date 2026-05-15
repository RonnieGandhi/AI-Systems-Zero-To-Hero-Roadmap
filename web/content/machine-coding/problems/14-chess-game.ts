export const title = "Chess Game";
export const summary = "Design a two-player chess game with piece movement, move validation, check/checkmate detection, and move history for undo.";
export const category = "Games";
export const difficulty = 4;
export const keyFocus = "Validator Pattern, Move History";
export const content = `# Chess Game

## Problem statement

Design a two-player chess game with piece movement, move validation, check/checkmate detection, and move history for undo.

## Core entities

- \`Board\` with 8×8 \`Cell\` grid
- \`Piece\` subclasses: King, Queen, Rook, Bishop, Knight, Pawn with \`getValidMoves()\`
- \`MoveValidator\` checking legality, check exposure, and special moves
- \`MoveHistory\` as a stack of \`Move\` (from, to, captured piece)
- \`GameEngine\` orchestrating turns, check detection

## Key design decisions

- Each piece knows its movement pattern — polymorphism over switch
- \`MoveValidator\` simulates the move, checks if own king is in check, then reverts
- Move history stack enables full undo by reversing captured piece restoration

## Critical interview points

- Check detection: after every move, scan all opponent pieces' attack squares
- Special moves: castling (king/rook unmoved), en passant (pawn history), promotion
- Checkmate vs stalemate: no legal moves with/without being in check

## Interview checklist

1. Model Board and Piece hierarchy
2. Implement \`getValidMoves()\` per piece type
3. Add check detection after each move
4. Use move stack for undo/redo
5. Implement castling as a special two-piece move`;
