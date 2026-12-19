import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Connect Four";
export const summary = "Design a configurable Connect Four game with gravity drops, strict turn order, clear rejection of invalid moves, and a win check that only walks the four lines through the last disc.";
export const category = "Games";
export const difficulty = 2;
export const keyFocus = "Board Modeling, Win Detection, Turn Order";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.ReentrantLock;

record Disc(char symbol) {}

record Player(String name, Disc disc) {}

enum GameStatus { IN_PROGRESS, WON, DRAW }

enum MoveResult { PLACED, WON, DRAW, WRONG_TURN, INVALID_COLUMN, COLUMN_FULL, GAME_OVER }

class Board {
    private final int rows;
    private final int cols;
    private final Disc[][] grid;   // grid[row][col], row 0 is the bottom row
    private final int[] heights;   // next free row in each column
    private int discCount = 0;

    Board(int rows, int cols) {
        if (rows < 1 || cols < 1) throw new IllegalArgumentException("Board needs at least one row and one column");
        this.rows = rows;
        this.cols = cols;
        this.grid = new Disc[rows][cols];
        this.heights = new int[cols];
    }

    int rows() { return rows; }
    int cols() { return cols; }
    int discCount() { return discCount; }
    boolean isFull() { return discCount == rows * cols; }
    boolean isValidColumn(int col) { return col >= 0 && col < cols; }
    boolean inBounds(int row, int col) { return row >= 0 && row < rows && col >= 0 && col < cols; }
    Disc discAt(int row, int col) { return grid[row][col]; }

    // Gravity: the disc lands in the lowest free cell. Returns that row, or -1 when the column is full.
    int drop(int col, Disc disc) {
        if (heights[col] == rows) return -1;
        int row = heights[col]++;
        grid[row][col] = disc;
        discCount++;
        return row;
    }

    List<String> render() {
        List<String> lines = new ArrayList<>();
        for (int r = rows - 1; r >= 0; r--) {
            StringBuilder line = new StringBuilder("|");
            for (int c = 0; c < cols; c++) {
                line.append(' ').append(grid[r][c] == null ? '.' : grid[r][c].symbol());
            }
            lines.add(line.append(" |").toString());
        }
        StringBuilder footer = new StringBuilder(" ");
        for (int c = 0; c < cols; c++) footer.append(' ').append(c % 10);
        lines.add(footer.toString());
        return lines;
    }
}

interface WinRule {
    // True when the disc at (row, col), just dropped, completes a winning line.
    boolean isWin(Board board, int row, int col);
}

// Optimized rule: only the four lines through the new disc can hold a new win.
class LineWinRule implements WinRule {
    private static final int[][] DIRECTIONS = {{0, 1}, {1, 0}, {1, 1}, {1, -1}};
    private final int connect;

    LineWinRule(int connect) {
        if (connect < 2) throw new IllegalArgumentException("connect must be at least 2");
        this.connect = connect;
    }

    public boolean isWin(Board board, int row, int col) {
        Disc disc = board.discAt(row, col);
        if (disc == null) return false;
        for (int[] d : DIRECTIONS) {
            int line = 1 + run(board, row, col, d[0], d[1], disc) + run(board, row, col, -d[0], -d[1], disc);
            if (line >= connect) return true;
        }
        return false;
    }

    // Counts matching discs outward from (row, col), stopping after connect - 1 of them.
    private int run(Board board, int row, int col, int dr, int dc, Disc disc) {
        int count = 0;
        int r = row + dr;
        int c = col + dc;
        while (count < connect - 1 && board.inBounds(r, c) && disc.equals(board.discAt(r, c))) {
            count++;
            r += dr;
            c += dc;
        }
        return count;
    }
}

// Baseline rule: rescans every cell and ignores the last move. Kept independent of LineWinRule on purpose,
// so the driver can use it as an oracle for the optimized rule.
class FullScanWinRule implements WinRule {
    private static final int[][] FORWARD = {{0, 1}, {1, 0}, {1, 1}, {1, -1}};
    private final int connect;

    FullScanWinRule(int connect) {
        if (connect < 2) throw new IllegalArgumentException("connect must be at least 2");
        this.connect = connect;
    }

    public boolean isWin(Board board, int row, int col) {
        for (int r = 0; r < board.rows(); r++) {
            for (int c = 0; c < board.cols(); c++) {
                Disc disc = board.discAt(r, c);
                if (disc == null) continue;
                for (int[] d : FORWARD) {
                    if (startsRun(board, r, c, d[0], d[1], disc)) return true;
                }
            }
        }
        return false;
    }

    private boolean startsRun(Board board, int r, int c, int dr, int dc, Disc disc) {
        for (int step = 1; step < connect; step++) {
            int nr = r + dr * step;
            int nc = c + dc * step;
            if (!board.inBounds(nr, nc) || !disc.equals(board.discAt(nr, nc))) return false;
        }
        return true;
    }
}

class Game {
    private final Board board;
    private final List<Player> players;
    private final WinRule winRule;
    private final ReentrantLock lock = new ReentrantLock();
    private int turn = 0;
    private GameStatus status = GameStatus.IN_PROGRESS;
    private Player winner = null;

    Game(int rows, int cols, List<Player> players, WinRule winRule) {
        if (players.size() < 2) throw new IllegalArgumentException("Need at least two players");
        Set<Disc> discs = new HashSet<>();
        for (Player p : players) {
            if (!discs.add(p.disc())) throw new IllegalArgumentException("Each player needs a distinct disc");
        }
        this.board = new Board(rows, cols);
        this.players = List.copyOf(players);
        this.winRule = winRule;
    }

    // One move is one critical section: turn check, drop, win check and turn advance happen under the lock.
    MoveResult makeMove(Player player, int col) {
        lock.lock();
        try {
            if (status != GameStatus.IN_PROGRESS) return MoveResult.GAME_OVER;
            if (!players.get(turn).disc().equals(player.disc())) return MoveResult.WRONG_TURN;
            if (!board.isValidColumn(col)) return MoveResult.INVALID_COLUMN;
            int row = board.drop(col, player.disc());
            if (row < 0) return MoveResult.COLUMN_FULL;
            if (winRule.isWin(board, row, col)) {
                status = GameStatus.WON;
                winner = player;
                return MoveResult.WON;
            }
            if (board.isFull()) {
                status = GameStatus.DRAW;
                return MoveResult.DRAW;
            }
            turn = (turn + 1) % players.size();
            return MoveResult.PLACED;
        } finally {
            lock.unlock();
        }
    }

    GameStatus status() {
        lock.lock();
        try { return status; } finally { lock.unlock(); }
    }

    Optional<Player> winner() {
        lock.lock();
        try { return Optional.ofNullable(winner); } finally { lock.unlock(); }
    }

    int discCount() {
        lock.lock();
        try { return board.discCount(); } finally { lock.unlock(); }
    }

    List<String> render() {
        lock.lock();
        try { return board.render(); } finally { lock.unlock(); }
    }
}

public class Main {
    private static final Player ALICE = new Player("Alice", new Disc('X'));
    private static final Player BOB = new Player("Bob", new Disc('O'));
    private static final List<Player> PLAYERS = List.of(ALICE, BOB);
    private static long seed = 42;

    // Park-Miller generator, so the TypeScript and Python drivers replay the same random games.
    private static int nextInt(int bound) {
        seed = seed * 48271 % 2147483647;
        return (int) (seed % bound);
    }

    // Alice moves first and the players alternate through the given columns.
    private static List<MoveResult> play(Game game, int... columns) {
        List<MoveResult> results = new ArrayList<>();
        for (int i = 0; i < columns.length; i++) {
            results.add(game.makeMove(i % 2 == 0 ? ALICE : BOB, columns[i]));
        }
        return results;
    }

    private static void differential(int rows, int cols, int connect, int games) {
        int moves = 0, wins = 0, draws = 0;
        boolean agreed = true;
        for (int g = 0; g < games; g++) {
            Game fast = new Game(rows, cols, PLAYERS, new LineWinRule(connect));
            Game slow = new Game(rows, cols, PLAYERS, new FullScanWinRule(connect));
            Player current = ALICE;
            while (fast.status() == GameStatus.IN_PROGRESS) {
                int col = nextInt(cols);
                MoveResult a = fast.makeMove(current, col);
                MoveResult b = slow.makeMove(current, col);
                if (a != b) agreed = false;
                if (a != MoveResult.COLUMN_FULL) moves++;
                if (a == MoveResult.PLACED) current = current.equals(ALICE) ? BOB : ALICE;
            }
            if (fast.status() == GameStatus.WON) wins++; else draws++;
        }
        System.out.println(rows + " rows x " + cols + " cols, connect " + connect + ": " + games + " random games, "
            + moves + " moves, " + wins + " wins, " + draws + " draws, both rules agreed on every move: " + agreed);
    }

    private static void raceTwoSubmissions(int rounds) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        int clean = 0;
        for (int i = 0; i < rounds; i++) {
            Game game = new Game(6, 7, PLAYERS, new LineWinRule(4));
            CyclicBarrier start = new CyclicBarrier(2);
            Callable<MoveResult> submit = () -> {
                start.await();
                return game.makeMove(ALICE, 3);
            };
            Future<MoveResult> first = pool.submit(submit);
            Future<MoveResult> second = pool.submit(submit);
            List<MoveResult> outcomes = new ArrayList<>(List.of(first.get(), second.get()));
            Collections.sort(outcomes);
            if (outcomes.equals(List.of(MoveResult.PLACED, MoveResult.WRONG_TURN)) && game.discCount() == 1) clean++;
        }
        pool.shutdown();
        System.out.println("Alice double-submits column 3, " + rounds + " rounds: " + clean
            + " had exactly one PLACED, one WRONG_TURN and one disc on the board");
    }

    public static void main(String[] args) throws Exception {
        System.out.println("=== 1. Classic 7x6 game, Alice wins on a diagonal ===");
        Game game = new Game(6, 7, PLAYERS, new LineWinRule(4));
        List<MoveResult> results = play(game, 0, 1, 1, 2, 3, 2, 2, 3, 6, 3, 3);
        game.render().forEach(System.out::println);
        System.out.println("Last move: " + results.get(results.size() - 1) + ", status: " + game.status()
            + ", winner: " + game.winner().map(Player::name).orElse("none"));
        System.out.println("Bob tries column 4 afterwards: " + game.makeMove(BOB, 4));

        System.out.println("=== 2. Rejected moves leave the game untouched ===");
        Game g2 = new Game(6, 7, PLAYERS, new LineWinRule(4));
        System.out.println("Bob moves first: " + g2.makeMove(BOB, 3));
        System.out.println("Alice picks column 7: " + g2.makeMove(ALICE, 7));
        play(g2, 0, 0, 0, 0, 0, 0);
        System.out.println("Alice drops into the full column 0: " + g2.makeMove(ALICE, 0));
        System.out.println("Alice retries in column 1: " + g2.makeMove(ALICE, 1) + ", discs on board: " + g2.discCount());

        System.out.println("=== 3. A draw on a 2x3 board with connect 3 ===");
        Game g3 = new Game(2, 3, PLAYERS, new LineWinRule(3));
        System.out.println(play(g3, 0, 1, 2, 0, 1, 2) + ", status: " + g3.status());

        System.out.println("=== 4. Optimized rule versus full scan on random games ===");
        differential(6, 7, 4, 200);
        differential(5, 5, 3, 200);

        System.out.println("=== 5. Two clients submit at the same moment ===");
        raceTwoSubmissions(1000);
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export class Disc {
  constructor(public readonly symbol: string) {}

  equals(other: Disc | null): boolean {
    return other !== null && other.symbol === this.symbol;
  }
}

export class Player {
  constructor(public readonly name: string, public readonly disc: Disc) {}
}

export type GameStatus = "IN_PROGRESS" | "WON" | "DRAW";

export type MoveResult =
  | "PLACED" | "WON" | "DRAW" | "WRONG_TURN" | "INVALID_COLUMN" | "COLUMN_FULL" | "GAME_OVER";

export class Board {
  private readonly grid: (Disc | null)[][];   // grid[row][col], row 0 is the bottom row
  private readonly heights: number[];          // next free row in each column
  private count = 0;

  constructor(public readonly rows: number, public readonly cols: number) {
    if (rows < 1 || cols < 1) throw new Error("Board needs at least one row and one column");
    this.grid = Array.from({ length: rows }, () => new Array<Disc | null>(cols).fill(null));
    this.heights = new Array<number>(cols).fill(0);
  }

  discCount(): number { return this.count; }
  isFull(): boolean { return this.count === this.rows * this.cols; }
  isValidColumn(col: number): boolean { return Number.isInteger(col) && col >= 0 && col < this.cols; }
  inBounds(row: number, col: number): boolean {
    return row >= 0 && row < this.rows && col >= 0 && col < this.cols;
  }
  discAt(row: number, col: number): Disc | null { return this.grid[row][col]; }

  // Gravity: the disc lands in the lowest free cell. Returns that row, or -1 when the column is full.
  drop(col: number, disc: Disc): number {
    if (this.heights[col] === this.rows) return -1;
    const row = this.heights[col]++;
    this.grid[row][col] = disc;
    this.count++;
    return row;
  }

  render(): string[] {
    const lines: string[] = [];
    for (let r = this.rows - 1; r >= 0; r--) {
      let line = "|";
      for (let c = 0; c < this.cols; c++) {
        const disc = this.grid[r][c];
        line += " " + (disc === null ? "." : disc.symbol);
      }
      lines.push(line + " |");
    }
    let footer = " ";
    for (let c = 0; c < this.cols; c++) footer += " " + (c % 10);
    lines.push(footer);
    return lines;
  }
}

export interface WinRule {
  // True when the disc at (row, col), just dropped, completes a winning line.
  isWin(board: Board, row: number, col: number): boolean;
}

// Optimized rule: only the four lines through the new disc can hold a new win.
export class LineWinRule implements WinRule {
  private static readonly DIRECTIONS: ReadonlyArray<readonly [number, number]> = [[0, 1], [1, 0], [1, 1], [1, -1]];

  constructor(private readonly connect: number) {
    if (connect < 2) throw new Error("connect must be at least 2");
  }

  isWin(board: Board, row: number, col: number): boolean {
    const disc = board.discAt(row, col);
    if (disc === null) return false;
    for (const [dr, dc] of LineWinRule.DIRECTIONS) {
      const line = 1 + this.run(board, row, col, dr, dc, disc) + this.run(board, row, col, -dr, -dc, disc);
      if (line >= this.connect) return true;
    }
    return false;
  }

  // Counts matching discs outward from (row, col), stopping after connect - 1 of them.
  private run(board: Board, row: number, col: number, dr: number, dc: number, disc: Disc): number {
    let count = 0;
    let r = row + dr;
    let c = col + dc;
    while (count < this.connect - 1 && board.inBounds(r, c) && disc.equals(board.discAt(r, c))) {
      count++;
      r += dr;
      c += dc;
    }
    return count;
  }
}

// Baseline rule: rescans every cell and ignores the last move. Kept independent of LineWinRule on purpose,
// so the driver can use it as an oracle for the optimized rule.
export class FullScanWinRule implements WinRule {
  private static readonly FORWARD: ReadonlyArray<readonly [number, number]> = [[0, 1], [1, 0], [1, 1], [1, -1]];

  constructor(private readonly connect: number) {
    if (connect < 2) throw new Error("connect must be at least 2");
  }

  isWin(board: Board, _row: number, _col: number): boolean {
    for (let r = 0; r < board.rows; r++) {
      for (let c = 0; c < board.cols; c++) {
        const disc = board.discAt(r, c);
        if (disc === null) continue;
        for (const [dr, dc] of FullScanWinRule.FORWARD) {
          if (this.startsRun(board, r, c, dr, dc, disc)) return true;
        }
      }
    }
    return false;
  }

  private startsRun(board: Board, r: number, c: number, dr: number, dc: number, disc: Disc): boolean {
    for (let step = 1; step < this.connect; step++) {
      const nr = r + dr * step;
      const nc = c + dc * step;
      if (!board.inBounds(nr, nc) || !disc.equals(board.discAt(nr, nc))) return false;
    }
    return true;
  }
}

export class Game {
  private readonly board: Board;
  private readonly players: Player[];
  private turn = 0;
  private currentStatus: GameStatus = "IN_PROGRESS";
  private winningPlayer: Player | null = null;

  constructor(rows: number, cols: number, players: Player[], private readonly winRule: WinRule) {
    if (players.length < 2) throw new Error("Need at least two players");
    const symbols = new Set(players.map((p) => p.disc.symbol));
    if (symbols.size !== players.length) throw new Error("Each player needs a distinct disc");
    this.board = new Board(rows, cols);
    this.players = [...players];
  }

  // The whole move runs synchronously with no await inside. Node runs one task at a time and never
  // interrupts it, so the turn check, drop, win check and turn advance are atomic by construction.
  // If this method ever awaits (for example to persist the move), guard it with a per-game mutex.
  makeMove(player: Player, col: number): MoveResult {
    if (this.currentStatus !== "IN_PROGRESS") return "GAME_OVER";
    if (!this.players[this.turn].disc.equals(player.disc)) return "WRONG_TURN";
    if (!this.board.isValidColumn(col)) return "INVALID_COLUMN";
    const row = this.board.drop(col, player.disc);
    if (row < 0) return "COLUMN_FULL";
    if (this.winRule.isWin(this.board, row, col)) {
      this.currentStatus = "WON";
      this.winningPlayer = player;
      return "WON";
    }
    if (this.board.isFull()) {
      this.currentStatus = "DRAW";
      return "DRAW";
    }
    this.turn = (this.turn + 1) % this.players.length;
    return "PLACED";
  }

  status(): GameStatus { return this.currentStatus; }
  winner(): Player | null { return this.winningPlayer; }
  discCount(): number { return this.board.discCount(); }
  render(): string[] { return this.board.render(); }
}

// ─── DRIVER EXECUTION ───────────────────────────────────────────────────────
const ALICE = new Player("Alice", new Disc("X"));
const BOB = new Player("Bob", new Disc("O"));
const PLAYERS = [ALICE, BOB];
let seed = 42;

// Park-Miller generator, so the Java and Python drivers replay the same random games.
function nextInt(bound: number): number {
  seed = (seed * 48271) % 2147483647;
  return seed % bound;
}

// Alice moves first and the players alternate through the given columns.
function play(game: Game, columns: number[]): MoveResult[] {
  return columns.map((col, i) => game.makeMove(i % 2 === 0 ? ALICE : BOB, col));
}

function show(results: MoveResult[]): string {
  return "[" + results.join(", ") + "]";
}

function differential(rows: number, cols: number, connect: number, games: number): void {
  let moves = 0;
  let wins = 0;
  let draws = 0;
  let agreed = true;
  for (let g = 0; g < games; g++) {
    const fast = new Game(rows, cols, PLAYERS, new LineWinRule(connect));
    const slow = new Game(rows, cols, PLAYERS, new FullScanWinRule(connect));
    let current = ALICE;
    while (fast.status() === "IN_PROGRESS") {
      const col = nextInt(cols);
      const a = fast.makeMove(current, col);
      const b = slow.makeMove(current, col);
      if (a !== b) agreed = false;
      if (a !== "COLUMN_FULL") moves++;
      if (a === "PLACED") current = current === ALICE ? BOB : ALICE;
    }
    if (fast.status() === "WON") wins++; else draws++;
  }
  console.log(rows + " rows x " + cols + " cols, connect " + connect + ": " + games + " random games, "
    + moves + " moves, " + wins + " wins, " + draws + " draws, both rules agreed on every move: " + agreed);
}

async function raceTwoSubmissions(rounds: number): Promise<void> {
  let clean = 0;
  for (let i = 0; i < rounds; i++) {
    const game = new Game(6, 7, PLAYERS, new LineWinRule(4));
    const submit = async (): Promise<MoveResult> => {
      await Promise.resolve();   // both clients are scheduled before either one runs its move
      return game.makeMove(ALICE, 3);
    };
    const outcomes = (await Promise.all([submit(), submit()])).sort();
    if (outcomes[0] === "PLACED" && outcomes[1] === "WRONG_TURN" && game.discCount() === 1) clean++;
  }
  console.log("Alice double-submits column 3, " + rounds + " rounds: " + clean
    + " had exactly one PLACED, one WRONG_TURN and one disc on the board");
}

export async function runDriver(): Promise<void> {
  console.log("=== 1. Classic 7x6 game, Alice wins on a diagonal ===");
  const game = new Game(6, 7, PLAYERS, new LineWinRule(4));
  const results = play(game, [0, 1, 1, 2, 3, 2, 2, 3, 6, 3, 3]);
  game.render().forEach((line) => console.log(line));
  console.log("Last move: " + results[results.length - 1] + ", status: " + game.status()
    + ", winner: " + (game.winner()?.name ?? "none"));
  console.log("Bob tries column 4 afterwards: " + game.makeMove(BOB, 4));

  console.log("=== 2. Rejected moves leave the game untouched ===");
  const g2 = new Game(6, 7, PLAYERS, new LineWinRule(4));
  console.log("Bob moves first: " + g2.makeMove(BOB, 3));
  console.log("Alice picks column 7: " + g2.makeMove(ALICE, 7));
  play(g2, [0, 0, 0, 0, 0, 0]);
  console.log("Alice drops into the full column 0: " + g2.makeMove(ALICE, 0));
  console.log("Alice retries in column 1: " + g2.makeMove(ALICE, 1) + ", discs on board: " + g2.discCount());

  console.log("=== 3. A draw on a 2x3 board with connect 3 ===");
  const g3 = new Game(2, 3, PLAYERS, new LineWinRule(3));
  console.log(show(play(g3, [0, 1, 2, 0, 1, 2])) + ", status: " + g3.status());

  console.log("=== 4. Optimized rule versus full scan on random games ===");
  differential(6, 7, 4, 200);
  differential(5, 5, 3, 200);

  console.log("=== 5. Two clients submit at the same moment ===");
  await raceTwoSubmissions(1000);
}

// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import threading
from dataclasses import dataclass
from enum import Enum
from typing import List, Optional


@dataclass(frozen=True)
class Disc:
    symbol: str


@dataclass(frozen=True)
class Player:
    name: str
    disc: Disc


class GameStatus(Enum):
    IN_PROGRESS = "IN_PROGRESS"
    WON = "WON"
    DRAW = "DRAW"


class MoveResult(Enum):
    PLACED = "PLACED"
    WON = "WON"
    DRAW = "DRAW"
    WRONG_TURN = "WRONG_TURN"
    INVALID_COLUMN = "INVALID_COLUMN"
    COLUMN_FULL = "COLUMN_FULL"
    GAME_OVER = "GAME_OVER"


class Board:
    def __init__(self, rows: int, cols: int):
        if rows < 1 or cols < 1:
            raise ValueError("Board needs at least one row and one column")
        self.rows = rows
        self.cols = cols
        self._grid: List[List[Optional[Disc]]] = [[None] * cols for _ in range(rows)]  # row 0 is the bottom row
        self._heights = [0] * cols  # next free row in each column
        self._disc_count = 0

    @property
    def disc_count(self) -> int:
        return self._disc_count

    def is_full(self) -> bool:
        return self._disc_count == self.rows * self.cols

    def is_valid_column(self, col: int) -> bool:
        return 0 <= col < self.cols

    def in_bounds(self, row: int, col: int) -> bool:
        return 0 <= row < self.rows and 0 <= col < self.cols

    def disc_at(self, row: int, col: int) -> Optional[Disc]:
        return self._grid[row][col]

    def drop(self, col: int, disc: Disc) -> int:
        """Gravity: the disc lands in the lowest free cell. Returns that row, or -1 when the column is full."""
        if self._heights[col] == self.rows:
            return -1
        row = self._heights[col]
        self._heights[col] += 1
        self._grid[row][col] = disc
        self._disc_count += 1
        return row

    def render(self) -> List[str]:
        lines = []
        for r in range(self.rows - 1, -1, -1):
            cells = "".join(" " + ("." if d is None else d.symbol) for d in self._grid[r])
            lines.append("|" + cells + " |")
        lines.append(" " + "".join(" " + str(c % 10) for c in range(self.cols)))
        return lines


class WinRule:
    def is_win(self, board: Board, row: int, col: int) -> bool:
        """True when the disc at (row, col), just dropped, completes a winning line."""
        raise NotImplementedError


class LineWinRule(WinRule):
    """Optimized rule: only the four lines through the new disc can hold a new win."""

    DIRECTIONS = ((0, 1), (1, 0), (1, 1), (1, -1))

    def __init__(self, connect: int):
        if connect < 2:
            raise ValueError("connect must be at least 2")
        self.connect = connect

    def is_win(self, board: Board, row: int, col: int) -> bool:
        disc = board.disc_at(row, col)
        if disc is None:
            return False
        for dr, dc in self.DIRECTIONS:
            line = 1 + self._run(board, row, col, dr, dc, disc) + self._run(board, row, col, -dr, -dc, disc)
            if line >= self.connect:
                return True
        return False

    def _run(self, board: Board, row: int, col: int, dr: int, dc: int, disc: Disc) -> int:
        """Counts matching discs outward from (row, col), stopping after connect - 1 of them."""
        count = 0
        r, c = row + dr, col + dc
        while count < self.connect - 1 and board.in_bounds(r, c) and board.disc_at(r, c) == disc:
            count += 1
            r += dr
            c += dc
        return count


class FullScanWinRule(WinRule):
    """Baseline rule: rescans every cell and ignores the last move. Kept independent of LineWinRule
    on purpose, so the driver can use it as an oracle for the optimized rule."""

    FORWARD = ((0, 1), (1, 0), (1, 1), (1, -1))

    def __init__(self, connect: int):
        if connect < 2:
            raise ValueError("connect must be at least 2")
        self.connect = connect

    def is_win(self, board: Board, row: int, col: int) -> bool:
        for r in range(board.rows):
            for c in range(board.cols):
                disc = board.disc_at(r, c)
                if disc is None:
                    continue
                if any(self._starts_run(board, r, c, dr, dc, disc) for dr, dc in self.FORWARD):
                    return True
        return False

    def _starts_run(self, board: Board, r: int, c: int, dr: int, dc: int, disc: Disc) -> bool:
        for step in range(1, self.connect):
            nr, nc = r + dr * step, c + dc * step
            if not board.in_bounds(nr, nc) or board.disc_at(nr, nc) != disc:
                return False
        return True


class Game:
    def __init__(self, rows: int, cols: int, players: List[Player], win_rule: WinRule):
        if len(players) < 2:
            raise ValueError("Need at least two players")
        if len({p.disc for p in players}) != len(players):
            raise ValueError("Each player needs a distinct disc")
        self._board = Board(rows, cols)
        self._players = list(players)
        self._win_rule = win_rule
        self._lock = threading.Lock()
        self._turn = 0
        self._status = GameStatus.IN_PROGRESS
        self._winner: Optional[Player] = None

    def make_move(self, player: Player, col: int) -> MoveResult:
        # One move is one critical section: turn check, drop, win check and turn advance happen under the lock.
        with self._lock:
            if self._status != GameStatus.IN_PROGRESS:
                return MoveResult.GAME_OVER
            if self._players[self._turn].disc != player.disc:
                return MoveResult.WRONG_TURN
            if not self._board.is_valid_column(col):
                return MoveResult.INVALID_COLUMN
            row = self._board.drop(col, player.disc)
            if row < 0:
                return MoveResult.COLUMN_FULL
            if self._win_rule.is_win(self._board, row, col):
                self._status = GameStatus.WON
                self._winner = player
                return MoveResult.WON
            if self._board.is_full():
                self._status = GameStatus.DRAW
                return MoveResult.DRAW
            self._turn = (self._turn + 1) % len(self._players)
            return MoveResult.PLACED

    @property
    def status(self) -> GameStatus:
        with self._lock:
            return self._status

    @property
    def winner(self) -> Optional[Player]:
        with self._lock:
            return self._winner

    @property
    def disc_count(self) -> int:
        with self._lock:
            return self._board.disc_count

    def render(self) -> List[str]:
        with self._lock:
            return self._board.render()


# ─── DRIVER EXECUTION ─────────────────────────────────────────────────────────
ALICE = Player("Alice", Disc("X"))
BOB = Player("Bob", Disc("O"))
PLAYERS = [ALICE, BOB]
_seed = 42


def next_int(bound: int) -> int:
    """Park-Miller generator, so the Java and TypeScript drivers replay the same random games."""
    global _seed
    _seed = _seed * 48271 % 2147483647
    return _seed % bound


def play(game: Game, columns: List[int]) -> List[MoveResult]:
    """Alice moves first and the players alternate through the given columns."""
    return [game.make_move(ALICE if i % 2 == 0 else BOB, col) for i, col in enumerate(columns)]


def show(results: List[MoveResult]) -> str:
    return "[" + ", ".join(r.name for r in results) + "]"


def differential(rows: int, cols: int, connect: int, games: int) -> None:
    moves = wins = draws = 0
    agreed = True
    for _ in range(games):
        fast = Game(rows, cols, PLAYERS, LineWinRule(connect))
        slow = Game(rows, cols, PLAYERS, FullScanWinRule(connect))
        current = ALICE
        while fast.status == GameStatus.IN_PROGRESS:
            col = next_int(cols)
            a = fast.make_move(current, col)
            b = slow.make_move(current, col)
            if a != b:
                agreed = False
            if a != MoveResult.COLUMN_FULL:
                moves += 1
            if a == MoveResult.PLACED:
                current = BOB if current == ALICE else ALICE
        if fast.status == GameStatus.WON:
            wins += 1
        else:
            draws += 1
    print(f"{rows} rows x {cols} cols, connect {connect}: {games} random games, {moves} moves, "
          f"{wins} wins, {draws} draws, both rules agreed on every move: {str(agreed).lower()}")


def race_two_submissions(rounds: int) -> None:
    clean = 0
    for _ in range(rounds):
        game = Game(6, 7, PLAYERS, LineWinRule(4))
        start = threading.Barrier(2)
        outcomes: List[Optional[MoveResult]] = [None, None]

        def submit(slot: int) -> None:
            start.wait()
            outcomes[slot] = game.make_move(ALICE, 3)

        threads = [threading.Thread(target=submit, args=(i,)) for i in range(2)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        names = sorted(o.name for o in outcomes if o is not None)
        if names == ["PLACED", "WRONG_TURN"] and game.disc_count == 1:
            clean += 1
    print(f"Alice double-submits column 3, {rounds} rounds: {clean} had exactly one PLACED, "
          f"one WRONG_TURN and one disc on the board")


if __name__ == "__main__":
    print("=== 1. Classic 7x6 game, Alice wins on a diagonal ===")
    game = Game(6, 7, PLAYERS, LineWinRule(4))
    results = play(game, [0, 1, 1, 2, 3, 2, 2, 3, 6, 3, 3])
    for line in game.render():
        print(line)
    winner = game.winner.name if game.winner else "none"
    print(f"Last move: {results[-1].name}, status: {game.status.name}, winner: {winner}")
    print(f"Bob tries column 4 afterwards: {game.make_move(BOB, 4).name}")

    print("=== 2. Rejected moves leave the game untouched ===")
    g2 = Game(6, 7, PLAYERS, LineWinRule(4))
    print(f"Bob moves first: {g2.make_move(BOB, 3).name}")
    print(f"Alice picks column 7: {g2.make_move(ALICE, 7).name}")
    play(g2, [0, 0, 0, 0, 0, 0])
    print(f"Alice drops into the full column 0: {g2.make_move(ALICE, 0).name}")
    retry = g2.make_move(ALICE, 1).name
    print(f"Alice retries in column 1: {retry}, discs on board: {g2.disc_count}")

    print("=== 3. A draw on a 2x3 board with connect 3 ===")
    g3 = Game(2, 3, PLAYERS, LineWinRule(3))
    print(f"{show(play(g3, [0, 1, 2, 0, 1, 2]))}, status: {g3.status.name}")

    print("=== 4. Optimized rule versus full scan on random games ===")
    differential(6, 7, 4, 200)
    differential(5, 5, 3, 200)

    print("=== 5. Two clients submit at the same moment ===")
    race_two_submissions(1000)
`;

export const content: ProblemContent = {
  slug: "107-connect-four",
  quickCard: {
    kind: "lld",
    entities: [
      "Game",
      "Board",
      "Player",
      "Disc",
      "WinRule",
      "LineWinRule",
      "FullScanWinRule",
      "MoveResult",
    ],
    patterns: [
      { pattern: "Strategy", where: "`WinRule` swaps `LineWinRule` for the baseline `FullScanWinRule`, so `Game` never changes and a test can compare both." },
      { pattern: "Value object", where: "`Disc` and `Player` are immutable and compare by value, so turn order is a disc comparison." },
      { pattern: "One lock per game", where: "`Game` holds a single lock, so each match is atomic and separate matches never contend." },
    ],
    keyIdea: "A winning line must pass through the disc that just landed. Count matching discs outward from it in 4 directions, capped at N - 1 per side, so a check reads at most 8 x (N - 1) cells and never rescans the board. A disc counter detects a draw.",
    hazard: "Two submissions at once can both pass the turn check, giving one player two discs. `makeMove` does the turn check, drop, win check and turn advance under one lock, so the second caller gets `WRONG_TURN`.",
    extensions: [
      "Undo: keep a stack of column and row pairs, clear the top cell, lower that column's height, and restore the turn and status.",
      "AI opponent: a minimax player with alpha-beta pruning that tries each legal column, ideally on bitboards for fast win tests.",
      "Spectators: `Game` publishes each `MoveResult` to registered observers after the lock is released, so a slow listener cannot block moves.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Two clients submit a move for the same player in the same instant. What stops that player from getting two discs?",
        answer: "Game.makeMove() holds one ReentrantLock across the turn check, Board.drop(), the win check and the turn advance. The first caller drops the disc and moves turn forward. The second caller then fails the players.get(turn) check and gets WRONG_TURN, with no disc placed. Without the lock both could pass the turn check before either advanced it. The demo's raceTwoSubmissions() runs this 1000 times and expects one PLACED and one WRONG_TURN.",
        level: "senior",
      },
      {
        question: "Add an undo feature. What state must you restore and where does it live?",
        answer: "Keep a stack of row and column pairs inside Game. Undo pops one pair and a new Board method clears grid[row][col], decrements heights[col] and discCount. Game then restores turn to the previous player and sets status back to IN_PROGRESS with winner null if the last move ended the game. All of it runs under the same lock. The risk is missing one field, so a test should compare the render() output before the move and after the undo.",
        level: "senior",
      },
      {
        question: "How do you prove LineWinRule has no off by one bug in its run() counting?",
        answer: "Use differential testing. FullScanWinRule rescans every cell and ignores the last move, so it shares no logic with LineWinRule. The demo's differential() plays seeded random games with a Park-Miller generator on both and asserts every MoveResult matches, on 6x7 with connect 4 and on 5x5 with connect 3. Because the seed is fixed, any disagreement replays exactly, which makes the failing sequence easy to debug.",
        level: "senior",
      },
      {
        question: "Where would you add a spectator feed that streams every move, and how do you keep a slow spectator from hurting players?",
        answer: "Add an observer list to Game and collect the MoveResult plus the row and column inside makeMove(). Notify after lock.unlock(), not inside the try block, so a slow listener cannot hold the lock. The cost is that events can reach spectators slightly out of order across games, so include a move number from discCount. For network clients push into a bounded queue per spectator and drop the slowest.",
        level: "staff",
      },
      {
        question: "The game moves to a server with many processes and a game can be played from any of them. What breaks?",
        answer: "The per game ReentrantLock only protects one JVM, so two servers could both accept a move for the same turn. Route every move for a game id to one owner node, or store Board, turn and status in a database row with a version column and make makeMove() a compare and set on that version. The loser retries and sees WRONG_TURN. Sticky routing is simpler, but a failover needs the state rebuilt from the move log.",
        level: "staff",
      },
      {
        question: "Why is win detection a WinRule strategy and not a method on Board?",
        answer: "Board only knows gravity, drop() and bounds. Rules vary, such as connect length, and the baseline rule is useful as a test oracle. Keeping WinRule separate lets Game take LineWinRule(4) or FullScanWinRule(4) with no change. The tradeoff is an extra interface and the rule reading the board through discAt(). Putting it in Board would hide the oracle and make a variant like Connect Five require editing a stable class.",
        level: "senior",
      },
      {
        question: "Support three or four players on the same board. Which classes change and which stay?",
        answer: "Game already takes a List of Player, checks at least two and distinct discs, and advances turn with modulo players.size(), so turn order already works. Board and both WinRule classes compare discs by value and need no change. What does change is setup and rendering, since symbols must be unique and the driver must pass more players. The draw logic in isFull() is unchanged. The surprise is balance, because first mover advantage gets worse, not a code problem.",
        level: "staff",
      },
    ],
  },
  title: "Connect Four",
  order: 107,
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
              <li><strong>Configurable Board</strong>: The row count and column count are inputs to <code>Game</code>, and the connect length N is an input to the win rule. The classic game is 6 rows, 7 columns and N = 4, but nothing in the code is tied to those numbers.</li>
              <li><strong>Gravity Drops</strong>: A move names only a column. The disc lands in the lowest free cell of that column.</li>
              <li><strong>Strict Turn Order</strong>: Players alternate, and a rejected move never consumes or skips a turn.</li>
              <li><strong>Win and Draw Detection</strong>: After every accepted move the game reports a win for N or more discs in a row (horizontal, vertical, or either diagonal), or a draw when the board is full with no winner.</li>
              <li><strong>Invalid Move Handling</strong>: A wrong turn, a column outside the board, a full column, and a move after the game ended all come back as a <code>MoveResult</code> value and leave the game untouched.</li>
              <li><strong>Atomic Moves</strong>: Two clients can submit moves for the same game at the same moment without corrupting the board or the turn order.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No AI Opponent</strong>: Both seats are driven by callers. A computer player is an extension that plugs in as another caller.</li>
              <li><strong>No Undo or Move History</strong>: The game only holds the current position, not the list of moves that produced it.</li>
              <li><strong>No Networking or Persistence</strong>: Games live in memory, and matchmaking, timers and rendering beyond plain text are not modelled.</li>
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
          <p>The game owns the board, the player list, the win rule, and the lock that makes every move atomic. The board knows only gravity and cell contents, while the win rule knows only how to recognize a line. Every field and method below mirrors the Java blueprint, and the TypeScript and Python versions follow the same structure in their own idioms.</p>
          <AsciiDiagram diagram={`
Connect Four  ·  UML Class Diagram
============================================================================================================

                                    ┌─────────────────────────────────────────────────┐
                                    │                       Game                      │
                                    ├─────────────────────────────────────────────────┤
                                    │ - board: Board                                  │
                                    │ - players: List<Player>                         │
                                    │ - winRule: WinRule                              │
                                    │ - lock: ReentrantLock                           │
                                    │ - turn: int                                     │
                                    │ - status: GameStatus                            │
                                    │ - winner: Player                                │
                                    ├─────────────────────────────────────────────────┤
                                    │ + makeMove(player, col): MoveResult  «locked»   │
                                    │ + status(): GameStatus                          │
                                    │ + winner(): Optional<Player>                    │
                                    │ + discCount(): int                              │
                                    │ + render(): List<String>                        │
                                    └────────────────────────┬────────────────────────┘
                                                             │
                  ┌──────────────────────────────────────────┼─────────────────────────────────────────────────┐
                  │ owns ◆                                   ┊ uses                                            │ owns 2+ ◆
                  │                                          ┊                                                 │
                  ▼                                          ▼                                                 ▼
  ┌───────────────────────────────┐     ┌─────────────────────────────────────────┐                 ┌─────────────────────┐
  │             Board             │     │               «interface»               │                 │        Player       │
  ├───────────────────────────────┤     │                 WinRule                 │                 ├─────────────────────┤
  │ - rows: int                   │     ├─────────────────────────────────────────┤                 │ - name: String      │
  │ - cols: int                   │     │ + isWin(board, row, col): bool          │                 │ - disc: Disc        │
  │ - grid: Disc[][]              │     └─────────────────────────────────────────┘                 └─────────────────────┘
  │ - heights: int[]              │                          △                                                 │ holds
  │ - discCount: int              │                          ┊ implements                                      ▼
  ├───────────────────────────────┤               ┌──────────┴──────────────────┐                   ┌─────────────────────┐
  │ + drop(col, disc): int        │               ┊                             ┊                   │         Disc        │
  │ + discAt(row, col): Disc      │  ┌────────────┴────────────┐   ┌────────────┴────────────┐      ├─────────────────────┤
  │ + inBounds(row, col): bool    │  │       LineWinRule       │   │     FullScanWinRule     │      │ - symbol: char      │
  │ + isValidColumn(col): bool    │  ├─────────────────────────┤   ├─────────────────────────┤      └─────────────────────┘
  │ + isFull(): bool              │  │ - connect: int          │   │ - connect: int          │
  │ + rows(), cols(), discCount() │  │ + isWin(..): bool       │   │ + isWin(..): bool       │
  │ + render(): List<String>      │  │ - run(..): int          │   │ - startsRun(..): bool   │
  └───────────────────────────────┘  └─────────────────────────┘   └─────────────────────────┘
  Board stores Disc refs in grid
                                      ┌────────────────────────────────┐    ┌────────────────────────────────┐
                                      │       «enum» GameStatus        │    │       «enum» MoveResult        │
                                      ├────────────────────────────────┤    ├────────────────────────────────┤
                                      │ IN_PROGRESS · WON · DRAW       │    │ PLACED · WON · DRAW            │
                                      └────────────────────────────────┘    │ WRONG_TURN · INVALID_COLUMN    │
                                                                            │ COLUMN_FULL · GAME_OVER        │
                                                                            └────────────────────────────────┘

  AHA (win check): a new disc can only extend lines that pass through it, so LineWinRule walks
  outward from the landing cell in 4 directions, at most N - 1 cells each way, and never rescans the board.

  AHA (thread safety): Game.makeMove runs the turn check, the drop, the win check and the turn advance
  inside ONE lock, so a double submit can never place two discs for one turn.

  Legend:   ◆── owns    ┄▶ uses    △── implements    ▼ holds / references    «locked» holds the game lock

  Game owns one Board, 2 or more Players and uses one WinRule. LineWinRule and FullScanWinRule both implement it.
`} />
          <ul>
            <li><strong>Gravity lives in the board</strong>: <code>Board.drop</code> reads <code>heights[col]</code> to find the lowest free row in constant time, and it returns <code>-1</code> for a full column instead of throwing, because a full column is an ordinary outcome of a player&rsquo;s choice.</li>
            <li><strong>One seam for the win rule</strong>: <code>WinRule</code> receives the board and the landing cell, so the optimized rule can start from the new disc while the baseline rule can ignore the cell and rescan.</li>
            <li><strong>Results are values</strong>: <code>MoveResult</code> names every way a call can end, and <code>GameStatus</code> records only where the game stands. Keeping them apart lets a rejected move report why without changing the status.</li>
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
            <li><strong>Strategy Pattern (Win Rules)</strong>:
              <code>Game</code> holds a <code>WinRule</code> and calls <code>isWin(board, row, col)</code> after every drop. <code>LineWinRule</code> and <code>FullScanWinRule</code> are two real implementations of that interface, so the rule is chosen at construction time and the game loop never changes. The driver relies on this seam to replay random games with both rules and check that they agree on every move.
            </li>
            <li><strong>Value Object (Disc and Player)</strong>:
              <code>Disc</code> is immutable and compares by its symbol, and <code>Player</code> pairs a name with one <code>Disc</code>. <code>Game</code> decides whose turn it is by comparing discs, and its constructor rejects two players who share a disc.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>Board</code> owns gravity and cell contents, <code>WinRule</code> implementations own line recognition, and <code>Game</code> owns turn order, status and the lock. A new win rule never touches the board, and a new board size never touches the rules.
            </li>
          </ul>
          <h3>Patterns this design deliberately does not use</h3>
          <p>
            <code>GameStatus</code> is a plain enum, not the State pattern. Only <code>makeMove</code> behaves differently by status, and it does so with one early return, so three state objects would add ceremony without removing a branch. The State pattern earns its place when each status carries its own behavior, for example a paused game that accepts a different set of calls. There is also no Singleton, because every match is its own <code>Game</code> with its own lock.
          </p>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Constant-Time Win Check Around the Last Disc",
      icon: "∑",
      content: (
        <div className="stack-md">
          <h3>Baseline: rescan the whole board after every move</h3>
          <p>
            The obvious win check visits every occupied cell and, for each of the four line directions, looks at the next <code>N - 1</code> cells to see whether the same disc continues. That is what <code>FullScanWinRule</code> does. On the classic 6 by 7 board it starts from up to 42 cells and reads up to 42 x 4 x 3 = 504 neighbors per move, and the work grows with the board area as <code>O(R x C x N)</code>. It is correct and easy to explain, which is why the blueprint keeps it as an oracle.
          </p>
          <h3>Optimized: count outward from the disc that just landed</h3>
          <p>
            The board had no winning line before this move, otherwise the game would already be over. So any new winning line must pass through the disc that just landed, and nothing else on the board needs to be read. <code>LineWinRule</code> takes the landing cell and, for each of the four directions (horizontal, vertical, ascending diagonal and descending diagonal), counts matching discs outward in both directions. The line length is <code>1 + forward + backward</code>, and the player wins when it reaches <code>N</code>.
          </p>
          <p>
            Each outward walk stops after <code>N - 1</code> matches, because more than that cannot change the answer. A walk therefore reads at most <code>N - 1</code> cells, since it either stops on a mismatch or an edge, or stops at the cap without looking further. That gives at most <code>2 x (N - 1)</code> cells per direction and <code>8 x (N - 1)</code> across all four, which is 6 and 24 for Connect Four. The cost depends on <code>N</code> and not on the board size, so it is constant for a fixed rule.
          </p>
          <h3>Worked trace: the winning move of the driver game</h3>
          <p>
            In the first driver scenario Alice drops into column 3 and the disc lands on row 3, on top of three discs. The check reads 8 cells in total before it returns true.
          </p>
          <ol>
            <li>Horizontal: the cells at columns 4 and 2 on row 3 are empty, so the line length is 1.</li>
            <li>Vertical: the cell above is empty and the cell below belongs to Bob, so the line length is 1.</li>
            <li>Ascending diagonal: the cell up and to the right is empty, while down and to the left holds three of Alice&rsquo;s discs. The walk stops at its cap of 3, so the length is 1 + 0 + 3 = 4 and Alice wins.</li>
          </ol>
          <h3>Gravity and draw detection</h3>
          <p>
            Finding where a disc lands is also constant time, because <code>heights[col]</code> already holds the lowest free row, so no column scan is needed. A draw is detected with a counter. After a move that did not win, the game compares <code>discCount</code> with <code>rows x cols</code>, and win is checked first because the very last disc on a full board can still complete a line.
          </p>
          <ul>
            <li><strong>Baseline win check</strong>: O(R x C x N) per move.</li>
            <li><strong>Line win check</strong>: O(N) per move with at most 8 x (N - 1) cell reads, which is O(1) for a fixed N and independent of the board size.</li>
            <li><strong>Drop and draw check</strong>: O(1) each.</li>
          </ul>
          <h3>Follow-up: bitboards for a game-playing AI</h3>
          <p>
            A minimax search evaluates millions of positions, so walking cells one by one becomes the bottleneck. The standard encoding keeps each player&rsquo;s discs in a single 64-bit integer with 7 bits per column, which is 6 rows plus one empty sentinel bit that stops a line from wrapping between columns. A four-in-a-row test in one direction is then <code>m = b &amp; (b &gt;&gt; s)</code> followed by <code>(m &amp; (m &gt;&gt; 2 * s)) != 0</code>, where the shift <code>s</code> is 1 for vertical, 7 for horizontal, and 6 or 8 for the two diagonals. Placing and undoing a disc are single bit operations as well. The blueprint does not implement it because it hides the board model that an interview is really about, and the grid version is more than fast enough for human play.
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
          <h3>1. Creating a Game</h3>
          <ol>
            <li>The caller builds <code>new Game(6, 7, [alice, bob], new LineWinRule(4))</code>, which fixes the rows, the columns, the players and the win rule.</li>
            <li>The constructors reject fewer than two players, two players sharing a disc, a board with a non-positive size, and a win rule with a connect length below 2. These are programming errors, so they throw instead of returning a <code>MoveResult</code>.</li>
            <li>The board starts empty with every column height at 0, the status is <code>IN_PROGRESS</code>, and the first player in the list moves first.</li>
          </ol>

          <h3>2. Making a Move</h3>
          <ol>
            <li>A client calls <code>makeMove(player, col)</code> and the game takes its lock (in Java and Python, while TypeScript relies on its single-threaded event loop).</li>
            <li>If the status is not <code>IN_PROGRESS</code>, return <code>GAME_OVER</code>.</li>
            <li>If the caller&rsquo;s disc is not the disc of the player whose turn it is, return <code>WRONG_TURN</code>.</li>
            <li>If the column is outside the board, return <code>INVALID_COLUMN</code>.</li>
            <li>Call <code>board.drop(col, disc)</code>:
              <ol type="a">
                <li>If the column is full, <code>drop</code> returns -1 without changing anything and the game returns <code>COLUMN_FULL</code>.</li>
                <li>Otherwise the disc is stored at <code>heights[col]</code>, the height and the disc count each grow by one, and the landing row is returned.</li>
              </ol>
            </li>
            <li>Ask the win rule whether the disc at the landing cell completes a line. If it does, set the status to <code>WON</code>, record the winner and return <code>WON</code> without advancing the turn.</li>
            <li>Otherwise, if the disc count equals rows times columns, set the status to <code>DRAW</code> and return <code>DRAW</code>.</li>
            <li>Otherwise advance the turn to the next player, return <code>PLACED</code>, and release the lock.</li>
          </ol>
          <p>Every rejection in steps 2 to 5 returns before the board changes, so a rejected move never costs the player their turn.</p>

          <h3>3. Two Clients Submit at the Same Moment</h3>
          <ol>
            <li>Two requests for the same player and column reach the game together, for example a double click or an impatient retry.</li>
            <li>One request takes the lock first and runs the whole of workflow 2. The disc lands and the turn moves to the other player.</li>
            <li>The second request takes the lock next and fails the turn check, so it returns <code>WRONG_TURN</code> and the board is unchanged.</li>
            <li>If the two requests come from different players, whichever takes the lock first decides the outcome. A request from the player who is not on turn is rejected with <code>WRONG_TURN</code> and the client must resubmit after it sees the other move.</li>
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
          <h3>Shared mutable state</h3>
          <p>
            One game has six pieces of mutable state: <code>Board.grid</code>, <code>Board.heights</code>, <code>Board.discCount</code>, <code>Game.turn</code>, <code>Game.status</code> and <code>Game.winner</code>. A single move reads and writes all of them, so the unit that has to be atomic is the whole move and not any one field.
          </p>
          <h3>The races</h3>
          <ul>
            <li><strong>Double submit</strong>: Alice&rsquo;s client sends column 3 twice at once. Both requests read that it is Alice&rsquo;s turn and both drop a disc, so Alice gets two discs for one turn and Bob&rsquo;s turn is skipped or the turn counter is left wrong.</li>
            <li><strong>Lost update on a column</strong>: two drops read <code>heights[3] == 2</code> at the same moment and both write to row 2. One disc overwrites the other, and the height and the disc count no longer match what is on the board.</li>
            <li><strong>Stale game over check</strong>: Bob&rsquo;s request reads <code>IN_PROGRESS</code> just before Alice&rsquo;s winning move sets <code>WON</code>, so Bob drops a disc into a finished game, or both threads write the winner and the last write wins.</li>
          </ul>
          <h3>The guard and where it sits</h3>
          <p>
            In Java, <code>Game</code> holds one <code>ReentrantLock</code> and <code>makeMove</code> takes it before the first check and releases it in a <code>finally</code> block after the last write. The read methods <code>status</code>, <code>winner</code>, <code>discCount</code> and <code>render</code> take the same lock, so a reader never sees a half-applied move. In Python, <code>Game</code> holds a <code>threading.Lock</code> and wraps the same span in a <code>with</code> block, which is still required because the check and the write span many bytecodes and the interpreter lock does not make them one step. In TypeScript there is no lock. Node runs one task to completion before starting the next, and <code>makeMove</code> contains no <code>await</code>, so no other request can run in the middle of it. The driver&rsquo;s two simultaneous <code>makeMove</code> calls on one game are an async stand-in for this race.
          </p>
          <p>
            One lock per game covers the whole move because the turn and the status are game-wide, so a lock per column would protect <code>heights</code> but not the turn check. The board is created inside <code>Game</code> and never handed out, which makes the game lock the only door to it. The critical section is a handful of assignments plus at most 24 cell reads, so it is held for microseconds, and since every game has its own lock, separate matches never contend.
          </p>
          <h3>What the guard does not cover</h3>
          <ul>
            <li><strong>More than one process</strong>: the lock lives in one process. If two servers each hold a copy of the game, they do not coordinate. Production routes every move for a game id to a single owner, or stores the position in a database row and applies each move as <code>UPDATE ... WHERE id = ? AND version = ?</code> so that a stale writer fails and refetches.</li>
            <li><strong>Retries</strong>: a client that times out and resends a move cannot be told apart from a new move once the turn has come back around. A real API sends a move number or an idempotency key and treats a repeat of an applied move as already done.</li>
            <li><strong>Check-then-act in the caller</strong>: reading <code>status()</code> and then calling <code>makeMove</code> is two steps with a gap between them. Callers should act on the returned <code>MoveResult</code> and not on a pre-check.</li>
          </ul>
          <h3>A test that exposes a broken guard</h3>
          <p>
            Release two threads at the same instant with a barrier, have both submit the same player&rsquo;s move into the same column, and assert that the results are exactly one <code>PLACED</code> and one <code>WRONG_TURN</code> and that the board holds one disc. Repeat it over many fresh games. The Java and Python drivers do this over 1000 rounds, and the TypeScript driver does it with two simultaneous async submissions. In a trial run with the lock removed from the Java blueprint, a few of the 1000 rounds failed, so the test needs many rounds to catch a missing guard.
          </p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Reference implementations of the board, the two win rules and the lock-guarded game in Java, TypeScript, and Python. Each driver plays a diagonal win, rejects invalid moves, draws on a small board, replays random games against both win rules, and races two simultaneous submissions.</p>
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
          <p>Connect Four is a grid game with gravity, strict turn order and a rule that must be re-evaluated after each move. The skeleton is shared with the other board game designs, and the win check is the part that differs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/09-tic-tac-toe" className="content-internal-link">Tic-Tac-Toe</Link> has the same board, turns and pluggable win rule, but its per-row counters work only because a win needs a full line. Connect Four needs N consecutive discs inside a longer row, so it counts outward from the last disc instead.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/14-chess-game" className="content-internal-link">Chess Game</Link> grows the same grid, turn and result model with per-piece move validation, check detection and move history for undo.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/02-snake-and-ladder" className="content-internal-link">Snake &amp; Ladder</Link> shares the board model, round-robin turn rotation and win detection in a simpler game.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes the win rule swappable, which is how the baseline scan and the optimized check coexist.</li>
          </ul>
          <p>
            Two patterns are worth comparing but are not used in the blueprint. The <Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> pattern is how spectators would receive each move, and the <Link prefetch={false} href="/machine-coding/design-patterns/state" className="content-internal-link">State</Link> pattern is the alternative to the plain <code>GameStatus</code> enum if statuses ever grow their own behavior.
          </p>
          <h3>Core Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> explains how a retried move submission can be recognized and applied only once.</li>
          </ul>
        </div>
      ),
    },
  ],
};
