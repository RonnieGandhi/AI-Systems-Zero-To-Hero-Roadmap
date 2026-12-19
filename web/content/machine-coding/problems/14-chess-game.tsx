import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Chess Game";
export const summary = "Design a two-player chess game with piece movement, move validation, check/checkmate detection, and move history for undo.";
export const category = "Games";
export const difficulty = 4;
export const keyFocus = "Validator Strategy & Command Move Reversal";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.locks.ReentrantLock;

enum Color { WHITE, BLACK }

abstract class Piece {
    protected final Color color;
    protected int row;
    protected int col;

    public Piece(Color color, int row, int col) {
        this.color = color;
        this.row = row;
        this.col = col;
    }

    public Color getColor() { return color; }
    public int getRow() { return row; }
    public int getCol() { return col; }
    public void setPosition(int r, int c) { this.row = r; this.col = c; }

    public abstract boolean isValidMove(int targetRow, int targetCol, Piece[][] grid);
}

class Rook extends Piece {
    public Rook(Color color, int r, int c) { super(color, r, c); }

    @Override
    public boolean isValidMove(int tr, int tc, Piece[][] grid) {
        if (row != tr && col != tc) return false;
        if (row == tr) {
            int step = (tc > col) ? 1 : -1;
            for (int curr = col + step; curr != tc; curr += step) {
                if (grid[row][curr] != null) return false;
            }
        } else {
            int step = (tr > row) ? 1 : -1;
            for (int curr = row + step; curr != tr; curr += step) {
                if (grid[curr][col] != null) return false;
            }
        }
        return grid[tr][tc] == null || grid[tr][tc].getColor() != this.color;
    }
}

class Bishop extends Piece {
    public Bishop(Color color, int r, int c) { super(color, r, c); }

    @Override
    public boolean isValidMove(int tr, int tc, Piece[][] grid) {
        if (Math.abs(row - tr) != Math.abs(col - tc)) return false;
        int rowStep = (tr > row) ? 1 : -1;
        int colStep = (tc > col) ? 1 : -1;
        
        int r = row + rowStep;
        int c = col + colStep;
        while (r != tr && c != tc) {
            if (grid[r][c] != null) return false;
            r += rowStep;
            c += colStep;
        }
        return grid[tr][tc] == null || grid[tr][tc].getColor() != this.color;
    }
}

class Knight extends Piece {
    public Knight(Color color, int r, int c) { super(color, r, c); }

    @Override
    public boolean isValidMove(int tr, int tc, Piece[][] grid) {
        int rDiff = Math.abs(row - tr);
        int cDiff = Math.abs(col - tc);
        if (!((rDiff == 2 && cDiff == 1) || (rDiff == 1 && cDiff == 2))) return false;
        return grid[tr][tc] == null || grid[tr][tc].getColor() != this.color;
    }
}

class King extends Piece {
    public King(Color color, int r, int c) { super(color, r, c); }

    @Override
    public boolean isValidMove(int tr, int tc, Piece[][] grid) {
        int rDiff = Math.abs(row - tr);
        int cDiff = Math.abs(col - tc);
        if (rDiff > 1 || cDiff > 1) return false;
        return grid[tr][tc] == null || grid[tr][tc].getColor() != this.color;
    }
}

class Board {
    private final Piece[][] grid = new Piece[8][8];

    public Board() {
        // Initialize base scenario with Kings and pieces
        grid[0][4] = new King(Color.BLACK, 0, 4);
        grid[0][0] = new Rook(Color.BLACK, 0, 0);
        grid[0][2] = new Bishop(Color.BLACK, 0, 2);
        
        grid[7][4] = new King(Color.WHITE, 7, 4);
        grid[7][7] = new Rook(Color.WHITE, 7, 7);
        grid[7][2] = new Bishop(Color.WHITE, 7, 2);
    }

    public static boolean inBounds(int r, int c) { return r >= 0 && r < 8 && c >= 0 && c < 8; }
    public Piece getPiece(int r, int c) { return grid[r][c]; }
    public void setPiece(int r, int c, Piece p) { grid[r][c] = p; }
    public Piece[][] getGrid() { return grid; }

    public boolean isKingInCheck(Color kingColor) {
        int kingRow = -1, kingCol = -1;
        for (int r = 0; r < 8; r++) {
            for (int c = 0; c < 8; c++) {
                Piece p = grid[r][c];
                if (p instanceof King && p.getColor() == kingColor) {
                    kingRow = r;
                    kingCol = c;
                    break;
                }
            }
        }

        if (kingRow == -1) return false;

        for (int r = 0; r < 8; r++) {
            for (int c = 0; c < 8; c++) {
                Piece p = grid[r][c];
                if (p != null && p.getColor() != kingColor) {
                    if (p.isValidMove(kingRow, kingCol, grid)) {
                        return true;
                    }
                }
            }
        }
        return false;
    }
}

class Move {
    private final int startRow, startCol, endRow, endCol;
    private final Piece movedPiece, capturedPiece;

    public Move(int sr, int sc, int er, int ec, Piece movedPiece, Piece capturedPiece) {
        this.startRow = sr;
        this.startCol = sc;
        this.endRow = er;
        this.endCol = ec;
        this.movedPiece = movedPiece;
        this.capturedPiece = capturedPiece;
    }

    public void execute(Board board) {
        board.setPiece(startRow, startCol, null);
        board.setPiece(endRow, endCol, movedPiece);
        movedPiece.setPosition(endRow, endCol);
    }

    public void undo(Board board) {
        board.setPiece(startRow, startCol, movedPiece);
        movedPiece.setPosition(startRow, startCol);
        board.setPiece(endRow, endCol, capturedPiece);
    }
}

class ChessGame {
    private final Board board = new Board();
    private final Stack<Move> history = new Stack<>();
    private Color activeTurn = Color.WHITE;
    private final ReentrantLock gameLock = new ReentrantLock();

    public boolean playMove(int sr, int sc, int er, int ec) {
        gameLock.lock();
        try {
            // Reject off-board and same-square moves before any piece geometry runs
            if (!Board.inBounds(sr, sc) || !Board.inBounds(er, ec) || (sr == er && sc == ec)) {
                System.out.println("[Move Error] Coordinates out of bounds or source equals target.");
                return false;
            }

            Piece p = board.getPiece(sr, sc);
            if (p == null || p.getColor() != activeTurn) {
                System.out.println("[Move Error] Invalid piece selection or not your turn.");
                return false;
            }

            if (!p.isValidMove(er, ec, board.getGrid())) {
                System.out.println("[Move Error] Invalid move pattern for selected piece.");
                return false;
            }

            // Simulate the move to verify check status
            Piece target = board.getPiece(er, ec);
            Move tempMove = new Move(sr, sc, er, ec, p, target);
            tempMove.execute(board);

            if (board.isKingInCheck(activeTurn)) {
                System.out.println("[Move Rejected] Illegal move! Exposes your own King to Check.");
                tempMove.undo(board); // Rollback
                return false;
            }

            // Move is verified and locked in
            history.push(tempMove);
            System.out.println("[Move Executed] " + p.getClass().getSimpleName() + " from (" + sr + "," + sc + ") to (" + er + "," + ec + ")");
            
            // Check if this move puts opponent in check
            Color opponentColor = (activeTurn == Color.WHITE) ? Color.BLACK : Color.WHITE;
            if (board.isKingInCheck(opponentColor)) {
                System.out.println("[!] Check! " + opponentColor + " King is under attack!");
            }

            activeTurn = opponentColor;
            return true;
        } finally {
            gameLock.unlock();
        }
    }

    public void undo() {
        gameLock.lock();
        try {
            if (!history.isEmpty()) {
                Move move = history.pop();
                move.undo(board);
                activeTurn = (activeTurn == Color.WHITE) ? Color.BLACK : Color.WHITE;
                System.out.println("[Undo Successful] Rollback previous move.");
            } else {
                System.out.println("[Undo Error] No moves recorded in history.");
            }
        } finally {
            gameLock.unlock();
        }
    }

    public Board getBoard() { return board; }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== CHESS GAME ENGINE SIMULATION ===");
        ChessGame game = new ChessGame();
        
        // WHITE moves Bishop at (7,2) to (5,0)
        game.playMove(7, 2, 5, 0); 
        
        // BLACK moves Rook at (0,0) to (0,2)
        game.playMove(0, 0, 0, 2);

        // Off-board and same-square moves are rejected, not thrown
        game.playMove(7, 7, 7, 7);
        game.playMove(7, 7, 7, 8);

        // Attempt illegal move that puts own king in check (dummy check)
        System.out.println("Current status OK.");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum Color { WHITE, BLACK }

export abstract class Piece {
  constructor(
    public readonly color: Color,
    public row: number,
    public col: number
  ) {}

  public setPosition(r: number, c: number): void {
    this.row = r;
    this.col = c;
  }

  public abstract isValidMove(targetRow: number, targetCol: number, grid: (Piece | null)[][]): boolean;
}

export class Rook extends Piece {
  public isValidMove(tr: number, tc: number, grid: (Piece | null)[][]): boolean {
    if (this.row !== tr && this.col !== tc) return false;

    if (this.row === tr) {
      const step = tc > this.col ? 1 : -1;
      for (let curr = this.col + step; curr !== tc; curr += step) {
        if (grid[this.row][curr] !== null) return false;
      }
    } else {
      const step = tr > this.row ? 1 : -1;
      for (let curr = this.row + step; curr !== tr; curr += step) {
        if (grid[curr][this.col] !== null) return false;
      }
    }

    const target = grid[tr][tc];
    return target === null || target.color !== this.color;
  }
}

export class Bishop extends Piece {
  public isValidMove(tr: number, tc: number, grid: (Piece | null)[][]): boolean {
    if (Math.abs(this.row - tr) !== Math.abs(this.col - tc)) return false;
    const rowStep = tr > this.row ? 1 : -1;
    const colStep = tc > this.col ? 1 : -1;

    let r = this.row + rowStep;
    let c = this.col + colStep;
    while (r !== tr && c !== tc) {
      if (grid[r][c] !== null) return false;
      r += rowStep;
      c += colStep;
    }
    const target = grid[tr][tc];
    return target === null || target.color !== this.color;
  }
}

export class Knight extends Piece {
  public isValidMove(tr: number, tc: number, grid: (Piece | null)[][]): boolean {
    const rDiff = Math.abs(this.row - tr);
    const cDiff = Math.abs(this.col - tc);
    if (!((rDiff === 2 && cDiff === 1) || (rDiff === 1 && cDiff === 2))) return false;
    const target = grid[tr][tc];
    return target === null || target.color !== this.color;
  }
}

export class King extends Piece {
  public isValidMove(tr: number, tc: number, grid: (Piece | null)[][]): boolean {
    const rDiff = Math.abs(this.row - tr);
    const cDiff = Math.abs(this.col - tc);
    if (rDiff > 1 || cDiff > 1) return false;
    const target = grid[tr][tc];
    return target === null || target.color !== this.color;
  }
}

export class Board {
  private grid: (Piece | null)[][];

  constructor() {
    this.grid = Array(8).fill(null).map(() => Array(8).fill(null));
    this.grid[0][4] = new King(Color.BLACK, 0, 4);
    this.grid[0][0] = new Rook(Color.BLACK, 0, 0);
    this.grid[0][2] = new Bishop(Color.BLACK, 0, 2);

    this.grid[7][4] = new King(Color.WHITE, 7, 4);
    this.grid[7][7] = new Rook(Color.WHITE, 7, 7);
    this.grid[7][2] = new Bishop(Color.WHITE, 7, 2);
  }

  public static inBounds(r: number, c: number): boolean { return r >= 0 && r < 8 && c >= 0 && c < 8; }
  public getPiece(r: number, c: number): Piece | null { return this.grid[r][c]; }
  public setPiece(r: number, c: number, p: Piece | null): void { this.grid[r][c] = p; }
  public getGrid(): (Piece | null)[][] { return this.grid; }

  public isKingInCheck(kingColor: Color): boolean {
    let kingRow = -1;
    let kingCol = -1;

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = this.grid[r][c];
        if (p instanceof King && p.color === kingColor) {
          kingRow = r;
          kingCol = c;
          break;
        }
      }
    }

    if (kingRow === -1) return false;

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = this.grid[r][c];
        if (p !== null && p.color !== kingColor) {
          if (p.isValidMove(kingRow, kingCol, this.grid)) {
            return true;
          }
        }
      }
    }
    return false;
  }
}

export class Move {
  constructor(
    private startRow: number,
    private startCol: number,
    private endRow: number,
    private endCol: number,
    private movedPiece: Piece,
    private capturedPiece: Piece | null
  ) {}

  public execute(board: Board): void {
    board.setPiece(this.startRow, this.startCol, null);
    board.setPiece(this.endRow, this.endCol, this.movedPiece);
    this.movedPiece.setPosition(this.endRow, this.endCol);
  }

  public undo(board: Board): void {
    board.setPiece(this.startRow, this.startCol, this.movedPiece);
    this.movedPiece.setPosition(this.startRow, this.startCol);
    board.setPiece(this.endRow, this.endCol, this.capturedPiece);
  }
}

export class ChessGame {
  private board = new Board();
  private history: Move[] = [];
  private activeTurn = Color.WHITE;

  public playMove(sr: number, sc: number, er: number, ec: number): boolean {
    // Reject off-board and same-square moves before any piece geometry runs
    if (!Board.inBounds(sr, sc) || !Board.inBounds(er, ec) || (sr === er && sc === ec)) {
      console.log("[Move Rejected] Coordinates out of bounds or source equals target.");
      return false;
    }

    const p = this.board.getPiece(sr, sc);
    if (!p || p.color !== this.activeTurn) {
      console.log("[Move Rejected] Out of turn or empty coordinate selection.");
      return false;
    }

    if (!p.isValidMove(er, ec, this.board.getGrid())) {
      console.log("[Move Rejected] Invalid trajectory rules.");
      return false;
    }

    const target = this.board.getPiece(er, ec);
    const tempMove = new Move(sr, sc, er, ec, p, target);
    tempMove.execute(this.board);

    if (this.board.isKingInCheck(this.activeTurn)) {
      console.log("[Move Rejected] Exposure Check error.");
      tempMove.undo(this.board);
      return false;
    }

    this.history.push(tempMove);
    console.log(\`[Move Completed] \${p.constructor.name} to (\${er}, \${ec})\`);

    const opponent = this.activeTurn === Color.WHITE ? Color.BLACK : Color.WHITE;
    if (this.board.isKingInCheck(opponent)) {
      console.log("[!] Opponent King is checked!");
    }

    this.activeTurn = opponent;
    return true;
  }

  public undo(): void {
    const move = this.history.pop();
    if (move) {
      move.undo(this.board);
      this.activeTurn = this.activeTurn === Color.WHITE ? Color.BLACK : Color.WHITE;
      console.log("[Undo] Reverted chess board grid configuration.");
    }
  }
}

export function runDriver() {
  console.log("=== CHESS TS DRIVER ===");
  const game = new ChessGame();
  game.playMove(7, 2, 5, 0); // Bishop moves
  // Off-board and same-square moves are rejected, not thrown
  game.playMove(0, 0, 0, 0);
  game.playMove(0, 0, 0, 8);
  console.log("TS Simulation completed successfully.");
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
from enum import Enum
import threading

class Color(Enum):
    WHITE = 1
    BLACK = 2

class Piece:
    def __init__(self, color: Color, row: int, col: int):
        self.color = color
        self.row = row
        self.col = col

    def set_position(self, r: int, c: int):
        self.row = r
        self.col = c

    def is_valid_move(self, tr: int, tc: int, grid: list) -> bool:
        pass

class Rook(Piece):
    def is_valid_move(self, tr: int, tc: int, grid: list) -> bool:
        if self.row != tr and self.col != tc:
            return False
        if self.row == tr:
            step = 1 if tc > self.col else -1
            for curr in range(self.col + step, tc, step):
                if grid[self.row][curr] is not None:
                    return False
        else:
            step = 1 if tr > self.row else -1
            for curr in range(self.row + step, tr, step):
                if grid[curr][self.col] is not None:
                    return False
        target = grid[tr][tc]
        return target is None or target.color != self.color

class Bishop(Piece):
    def is_valid_move(self, tr: int, tc: int, grid: list) -> bool:
        if abs(self.row - tr) != abs(self.col - tc):
            return False
        row_step = 1 if tr > self.row else -1
        col_step = 1 if tc > self.col else -1
        r, c = self.row + row_step, self.col + col_step
        while r != tr and c != tc:
            if grid[r][c] is not None:
                return False
            r += row_step
            c += col_step
        target = grid[tr][tc]
        return target is None or target.color != self.color

class Knight(Piece):
    def is_valid_move(self, tr: int, tc: int, grid: list) -> bool:
        r_diff = abs(self.row - tr)
        c_diff = abs(self.col - tc)
        if not ((r_diff == 2 and c_diff == 1) or (r_diff == 1 and c_diff == 2)):
            return False
        target = grid[tr][tc]
        return target is None or target.color != self.color

class King(Piece):
    def is_valid_move(self, tr: int, tc: int, grid: list) -> bool:
        r_diff = abs(self.row - tr)
        c_diff = abs(self.col - tc)
        if r_diff > 1 or c_diff > 1:
            return False
        target = grid[tr][tc]
        return target is None or target.color != self.color

class Board:
    def __init__(self):
        self.grid = [[None for _ in range(8)] for _ in range(8)]
        self.grid[0][4] = King(Color.BLACK, 0, 4)
        self.grid[0][0] = Rook(Color.BLACK, 0, 0)
        self.grid[0][2] = Bishop(Color.BLACK, 0, 2)
        
        self.grid[7][4] = King(Color.WHITE, 7, 4)
        self.grid[7][7] = Rook(Color.WHITE, 7, 7)
        self.grid[7][2] = Bishop(Color.WHITE, 7, 2)

    @staticmethod
    def in_bounds(r: int, c: int) -> bool:
        return 0 <= r < 8 and 0 <= c < 8

    def get_piece(self, r: int, c: int) -> Piece:
        return self.grid[r][c]

    def set_piece(self, r: int, c: int, p: Piece):
        self.grid[r][c] = p

    def is_king_in_check(self, king_color: Color) -> bool:
        king_row, king_col = -1, -1
        for r in range(8):
            for c in range(8):
                p = self.grid[r][c]
                if isinstance(p, King) and p.color == king_color:
                    king_row, king_col = r, c
                    break
        if king_row == -1:
            return False

        for r in range(8):
            for c in range(8):
                p = self.grid[r][c]
                if p is not None and p.color != king_color:
                    if p.is_valid_move(king_row, king_col, self.grid):
                        return True
        return False

class Move:
    def __init__(self, sr: int, sc: int, er: int, ec: int, moved_piece: Piece, captured_piece: Piece):
        self.start_row = sr
        self.start_col = sc
        self.end_row = er
        self.end_col = ec
        self.moved_piece = moved_piece
        self.captured_piece = captured_piece

    def execute(self, board: Board):
        board.set_piece(self.start_row, self.start_col, None)
        board.set_piece(self.end_row, self.end_col, self.moved_piece)
        self.moved_piece.set_position(self.end_row, self.end_col)

    def undo(self, board: Board):
        board.set_piece(self.start_row, self.start_col, self.moved_piece)
        self.moved_piece.set_position(self.start_row, self.start_col)
        board.set_piece(self.end_row, self.end_col, self.captured_piece)

class ChessGame:
    def __init__(self):
        self.board = Board()
        self.history = []
        self.active_turn = Color.WHITE
        self._lock = threading.Lock()

    def play_move(self, sr: int, sc: int, er: int, ec: int) -> bool:
        with self._lock:
            # Reject off-board and same-square moves before any piece geometry runs
            if not (Board.in_bounds(sr, sc) and Board.in_bounds(er, ec)) or (sr == er and sc == ec):
                print("[Move Rejected] Coordinates out of bounds or source equals target.")
                return False

            p = self.board.get_piece(sr, sc)
            if p is None or p.color != self.active_turn:
                print("[Move Rejected] Wrong turn or coordinate selection.")
                return False

            if not p.is_valid_move(er, ec, self.board.grid):
                print("[Move Rejected] Pattern invalid.")
                return False

            target = self.board.get_piece(er, ec)
            temp_move = Move(sr, sc, er, ec, p, target)
            temp_move.execute(self.board)

            if self.board.is_king_in_check(self.active_turn):
                print("[Move Rejected] Exposes own King to Check.")
                temp_move.undo(self.board)
                return False

            self.history.append(temp_move)
            print(f"[Move Successful] {p.__class__.__name__} to ({er}, {ec})")

            opponent = Color.BLACK if self.active_turn == Color.WHITE else Color.WHITE
            if self.board.is_king_in_check(opponent):
                print(f"[!] Check! {opponent} King is under threat!")

            self.active_turn = opponent
            return True

    def undo(self):
        with self._lock:
            if self.history:
                move = self.history.pop()
                move.undo(self.board)
                self.active_turn = Color.BLACK if self.active_turn == Color.WHITE else Color.WHITE
                print("[Undo] Reverted grid successfully.")

if __name__ == "__main__":
    print("=== RUNNING CHESS PYTHON DRIVER ===")
    game = ChessGame()
    game.play_move(7, 2, 5, 0)
    # Off-board and same-square moves are rejected, not raised
    game.play_move(0, 0, 0, 0)
    game.play_move(0, 0, 0, 8)
    print("Python simulation complete.")
`;

export const content: ProblemContent = {
  slug: "14-chess-game",
  quickCard: {
    kind: "lld",
    entities: [
      "ChessGame",
      "Board",
      "Piece",
      "Move",
      "Rook",
      "Bishop",
      "Knight",
      "King",
    ],
    patterns: [
      { pattern: "Polymorphic pieces (LSP)", where: "Each `Piece` subclass owns its `isValidMove`, so the game loop never switches on piece type." },
      { pattern: "Command", where: "`Move` stores the captured piece and has `execute(board)` and `undo(board)`, which drives both legality testing and the undo stack." },
    ],
    keyIdea: "A move is legal in two layers. The piece geometry must pass with a clear path, and the move must not leave your own king attacked. Check detection reuses the same `isValidMove` against the king's square.",
    hazard: "A geometrically valid move can still expose your king. `playMove` applies the `Move`, calls `board.isKingInCheck(activeTurn)`, and calls `undo` to roll back. The whole call runs under `gameLock`.",
    extensions: [
      "Checkmate: the side to move is in check and every candidate move fails the same simulate-and-undo test.",
      "Add `Pawn` and `Queen` subclasses, since the blueprint only ships `Rook`, `Bishop`, `Knight` and `King`.",
      "Redo support: keep a second stack and push each popped `Move` onto it during `undo()`.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "How would you add checkmate detection without cloning the board?",
        answer: "Add a method on ChessGame such as hasAnyLegalMove(color). It walks every piece of that color, tries every target square, and runs the same path as playMove: isValidMove, Move.execute, Board.isKingInCheck, then Move.undo. Checkmate is check plus no legal move. The cost is up to 64 squares times 16 pieces, each with a full board scan, which is fine for one game. The failure mode is forgetting undo on an early return, which corrupts the live board, so use try and finally around every simulation.",
        level: "senior",
      },
      {
        question: "Pawns need promotion and a first double step. Where does that go?",
        answer: "Add a Pawn subclass of Piece with its own isValidMove, so ChessGame does not change. It needs a hasMoved flag and a direction by Color. The problem is that Move.execute only swaps squares. Promotion replaces the moved piece with a Queen, so Move needs a promotedPiece field and undo must put the Pawn back. Without that change, undo would leave a Queen on the board after a rolled back promotion.",
        level: "senior",
      },
      {
        question: "Two threads call playMove for white at the same time. What happens?",
        answer: "gameLock is a ReentrantLock held for the whole of playMove and undo, so the calls run one after another. The first thread moves the piece and flips activeTurn. The second thread then sees a wrong color or an empty source square and returns false. Because the make test unmake step happens inside the lock, no thread ever reads the temporary board where the king is exposed. The cost is that all reads of the board must also take the lock, since getBoard hands out the live Board without it.",
        level: "senior",
      },
      {
        question: "Castling and en passant need history. Does Move support that?",
        answer: "Not as written. Move stores one moved piece and one captured piece, and it assumes the captured piece sits on the end square. En passant captures a piece on a different square, and castling moves two pieces. I would turn Move into a small list of square changes, or add a CompositeMove holding child Moves, and keep execute and undo on the same interface. Castling also needs to know whether the King or Rook ever moved, which can be a hasMoved flag on Piece restored by undo.",
        level: "staff",
      },
      {
        question: "How do you test that an illegal self check move leaves the board untouched?",
        answer: "Build a position directly, for example a white King at (7,4), a white Bishop at (7,3) and a black Rook at (7,0), so the Bishop is pinned along the rank. Call playMove to move the Bishop off the rank and assert false. Then assert that the Bishop is back on its square, that Board.getPiece shows the same grid, that activeTurn is still white, and that history is empty. This checks that Move.undo restores both squares and the captured piece exactly.",
        level: "senior",
      },
      {
        question: "Why does isKingInCheck reuse isValidMove, and where could that go wrong?",
        answer: "It gives one source of truth for geometry, so a new piece is automatically part of check detection. The catch is that isValidMove also encodes capture rules and, for a Pawn, a Pawn attacks diagonally but moves straight. Asking a Pawn whether it can move to the king square would give the wrong answer. For Pawn I would split the contract into canMoveTo and attacksSquare, and have Board.isKingInCheck call attacksSquare. The cost is one more abstract method on Piece.",
        level: "staff",
      },
      {
        question: "Moves arrive from a websocket server running on several machines. What breaks?",
        answer: "gameLock only protects one JVM, so two servers holding the same game would both accept a move. Keep each game owned by exactly one server, by routing on game id, and make that owner the only writer. Persist the history list of Moves as plain coordinates and rebuild the Board by replaying them after a crash. The failure mode is two owners during a failover, so add a version number to the stored game and reject a write with a stale version.",
        level: "staff",
      },
      {
        question: "Why not a Strategy object per piece instead of subclasses?",
        answer: "A Strategy would help if one piece changed its rule at runtime. In chess a Rook is always a Rook, so subclassing Piece and overriding isValidMove is simpler and keeps position and color next to the rule. Promotion is the one case that looks like a rule change, but it is handled by replacing the piece object in Move, not by swapping a rule. A Strategy would add an object per piece, plus a call hop, with no benefit here.",
        level: "senior",
      },
    ],
  },
  title: "Chess Game",
  order: 14,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Scope (In-Scope)</h3>
            <ul>
              <li><strong>Grid-Based Piece Movement</strong>: Implement standard board cell tracking mapping custom chess piece rules polymorphically.</li>
              <li><strong>Command-Based Move History</strong>: Support undo and redo sequences using a historical moves command log.</li>
              <li><strong>Collision and Path Checking</strong>: Validate moves using linear path scans to verify clear coordinates.</li>
              <li><strong>Polymorphic Movements</strong>: Differentiate piece vectors (Pawn diagonals, Rook straight paths, Bishop diagonals, Knight jumps) systematically.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Automatic Chess AI Pruning Engine</strong>: Does not write Minimax solvers, alpha-beta weights, or deep-learning moves generators.</li>
              <li><strong>No Advanced Multi-Room Tournament Matchmaking</strong>: Out-of-scope to manage tournament brackets, dynamic ranking databases, or web socket networks.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Class Diagram & Entity Relationships",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The game owns the board, the move history stack, and the turn color. The board holds an eight by eight grid of pieces and can test whether a king is attacked. Each piece subclass carries its own movement rule, and each move knows how to apply and reverse itself. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Chess Game  ·  UML Class Diagram
==================================================================================================

                    ┌───────────────────────────────────────────┐
                    │                 ChessGame                 │
                    ├───────────────────────────────────────────┤
                    │ - board: Board                            │
                    │ - history: Stack<Move>                    │
                    │ - activeTurn: Color                       │
                    │ - gameLock: ReentrantLock                 │
                    ├───────────────────────────────────────────┤
                    │ + playMove(sr, sc, er, ec): bool  «sync»  │
                    │ + undo(): void  «sync»                    │
                    └─────────────────────┬─────────────────────┘
                                          │
                  ┌───────────────────────┴───────────────────────┐
                  │                                               │
                  ▼                                               ▼
  ┌───────────────────────────────┐                ┌────────────────────────────┐
  │             Board             │                │            Move            │
  ├───────────────────────────────┤                ├────────────────────────────┤
  │ - grid: Piece[8][8]           │                │ - startRow, startCol: int  │
  ├───────────────────────────────┤                │ - endRow, endCol: int      │
  │ + getPiece(r, c): Piece       │                │ - movedPiece: Piece        │
  │ + setPiece(r, c, p): void     │                │ - capturedPiece: Piece     │
  │ + isKingInCheck(color): bool  │                ├────────────────────────────┤
  └───────────────┬───────────────┘                │ + execute(board): void     │
                  │                                │ + undo(board): void        │
                  │                                └────────────────────────────┘
                  │
                  │ 8x8 grid of
                  ▼
  ┌────────────────────────────────────────────────┐
  │                   «abstract»                   │
  │                     Piece                      │
  ├────────────────────────────────────────────────┤
  │ # color: Color                                 │
  │ # row: int                                     │
  │ # col: int                                     │
  ├────────────────────────────────────────────────┤
  │ + isValidMove(tr, tc, grid): bool  «abstract»  │
  │ + setPosition(r, c): void                      │
  └───────────────△────────────────────────────────┘
                  │
                  │  extends (polymorphic move rules)
                  ┼────────────────────────────────┬────────────────────────────────┬────────────────────────────────┐
                  │                                │                                │                                │
    ┌─────────────┴────────────┐     ┌─────────────┴────────────┐     ┌─────────────┴────────────┐     ┌─────────────┴────────────┐
    │           Rook           │     │          Bishop          │     │          Knight          │     │           King           │
    ├──────────────────────────┤     ├──────────────────────────┤     ├──────────────────────────┤     ├──────────────────────────┤
    │ + isValidMove(..): bool  │     │ + isValidMove(..): bool  │     │ + isValidMove(..): bool  │     │ + isValidMove(..): bool  │
    └──────────────────────────┘     └──────────────────────────┘     └──────────────────────────┘     └──────────────────────────┘

                                                             ┌────────┐
                                                             │ «enum» │
                                                             │ Color  │
                                                             ├────────┤
                                                             │ WHITE  │
                                                             │ BLACK  │
                                                             └────────┘

  AHA: a move is legal in 2 layers  piece geometry (clear path) AND it must not leave
  your own king in check. Enforced by make-test-unmake: apply the move, test
  isKingInCheck, undo if exposed. Check detection reuses the same per-piece isValidMove.

  Legend:   ◆── owns / controls    ┄▶ records    △── extends abstract    ·· uses enum
`} />
          <ul>
            <li><strong>Polymorphic pieces</strong>: <code>Piece</code> declares one abstract <code>isValidMove</code>, and each concrete piece encodes its own geometry, so the game loop never switches on piece type.</li>
            <li><strong>Reversible moves</strong>: a <code>Move</code> records the captured piece and can undo itself, which powers both the legality simulation and the undo history.</li>
            <li><strong>Check detection in the board</strong>: the board can ask whether a given color&rsquo;s king is attacked, which is the test every candidate move must pass.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns & SOLID Principles",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/liskovsubstitution" className="content-internal-link">Liskov Substitution Principle (LSP)</Link> (Polymorphic Movement Rules)</strong>:
              Instead of using switch cases that match piece names to resolve movement boundaries, each subclass of <code>Piece</code> implements its own <code>isValidMove</code>. The game calls it on any piece, both when it validates a move and when it scans for an attacker of the king, without testing the piece type. This is plain subtype polymorphism and not a Strategy object, because no piece holds a swappable rule. It also keeps the design open to new pieces without edits to the game loop.
            </li>
            <li><strong>Command Pattern (Move Reversals)</strong>:
              Each player action is encapsulated within a <code>Move</code> object that remembers the captured piece, so <code>undo(board)</code> restores both squares exactly. The blueprint implements undo only, and redo is left as an extension.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Legal Move Validation & Check Detection",
      icon: "∑",
      content: (
        <div className="stack-md">
          <h3>Two layers of legality</h3>
          <p>
            A chess move is legal in two steps. First it must match the moving piece&rsquo;s geometry: a rook along a clear rank or file, a bishop along a clear diagonal, a knight in its L jump, a king one square. Each piece answers that question itself, scanning the squares between start and target for blockers. Second, and easy to forget, the move must not leave the mover&rsquo;s own king in check. A move that is geometrically fine but exposes the king is still illegal.
          </p>
          <h3>Simulate, test, then keep or roll back</h3>
          <p>
            The clean way to enforce the second rule is make-test-unmake. The engine applies the candidate move on the real board, asks whether its own king is now attacked, and if so reverses the move and rejects it. Because every move remembers the piece it captured, the reversal is exact, restoring both squares perfectly. This avoids cloning the whole board on every attempt.
          </p>
          <ol>
            <li>Reject the move if the piece&rsquo;s own geometry rule fails or the path is blocked.</li>
            <li>Apply the move, then scan for any enemy piece that can now reach the king.</li>
            <li>If the king is exposed, undo the move and reject, otherwise commit it and push it onto history.</li>
          </ol>
          <h3>Detecting check</h3>
          <p>
            Check detection reuses the very same per-piece move validation. Find the king&rsquo;s square, then ask every enemy piece whether a move to that square would be valid. If any says yes, the king is in check. Checkmate is then the natural extension: the side to move is in check and no legal move, tested by the same simulate-and-unmake loop, escapes it. One movement rule thus drives legality, check, and mate.
          </p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Interactive Step Lifecycle</h3>
          <ol>
            <li>Player invokes move details: <code>playMove(sr, sc, er, ec)</code>.</li>
            <li>Reject off-board and same-square coordinates, then verify the active player turn color.</li>
            <li>Delegate checking math to piece subclass: <code>p.isValidMove(er, ec, board.grid)</code>.</li>
            <li>If move exposes own king to check, abort execution.</li>
            <li>Otherwise, instantiate <code>Move</code> containing captured piece info.</li>
            <li>Execute grid coordinate updates, push <code>Move</code> to history stack, and alternate player active turn color.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "concurrency-strategy",
      title: "Concurrency & Thread Safety Strategy",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>
            For digital matches, multiple fast user input commands could arrive concurrently over websocket lanes:
          </p>
          <ul>
            <li><strong>Synchronized Turn Controls</strong>: Game session updates run under exclusive player locks, discarding actions from out-of-turn threads.</li>
            <li><strong>Make-Test-Unmake Under the Lock</strong>: The check simulation applies the move to the live board and rolls it back with <code>undo</code>, so nothing is cloned. The whole of <code>playMove</code> and <code>undo</code> runs under <code>gameLock</code>, which keeps any other thread from seeing the temporary position.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Robust reference designs showing polymorphic piece rules, make-test-unmake validation, and reversible moves in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>Chess is the heavyweight board-game design: a grid, polymorphic move rules, reversible actions, and turn management. It builds directly on the lighter board games and the undo-centric designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/09-tic-tac-toe" className="content-internal-link">Tic-Tac-Toe</Link> is the simpler grid-and-turns game that this generalises with per-piece rules.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/02-snake-and-ladder" className="content-internal-link">Snake and Ladder</Link> shares board modelling and round-robin turns.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/10-in-memory-kv-store" className="content-internal-link">In-Memory Key-Value Store</Link> uses the same Command-based undo through reversible operations.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> is the nearest GoF pattern to each piece&rsquo;s movement rule, though here the rule is chosen by subclass and not by a swappable strategy object.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/command" className="content-internal-link">Command</Link> captures each move so it can be applied and reversed.</li>
          </ul>
        </div>
      ),
    },
  ],
};

