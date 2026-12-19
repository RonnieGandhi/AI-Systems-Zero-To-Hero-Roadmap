import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Tic-Tac-Toe";
export const summary = "Design an NxN Tic-Tac-Toe game supporting two or more players, win detection in O(1) per move, and extensible win check strategies.";
export const category = "Games";
export const difficulty = 2;
export const keyFocus = "Scalable NxN Board & Win Strategies";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.locks.ReentrantLock;

class Player {
    private final String name;
    private final char symbol;

    public Player(String name, char symbol) {
        this.name = name;
        this.symbol = symbol;
    }
    public String getName() { return name; }
    public char getSymbol() { return symbol; }
}

class Board {
    private final int size;
    private final char[][] grid;
    private int movesCount = 0;

    public Board(int size) {
        this.size = size;
        this.grid = new char[size][size];
        for (int i = 0; i < size; i++) {
            Arrays.fill(grid[i], ' ');
        }
    }

    public boolean placeMove(int r, int c, char symbol) {
        if (r < 0 || r >= size || c < 0 || c >= size || grid[r][c] != ' ') {
            return false;
        }
        grid[r][c] = symbol;
        movesCount++;
        return true;
    }

    public boolean isFull() {
        return movesCount == size * size;
    }

    public char getSymbolAt(int r, int c) {
        return grid[r][c];
    }

    public int getSize() {
        return size;
    }

    public void printBoard() {
        for (int i = 0; i < size; i++) {
            for (int j = 0; j < size; j++) {
                System.out.print(" " + grid[i][j] + " ");
                if (j < size - 1) System.out.print("|");
            }
            System.out.println();
            if (i < size - 1) {
                System.out.println("-".repeat(size * 4 - 1));
            }
        }
        System.out.println();
    }
}

interface WinStrategy {
    void init(int size);
    void onMove(int r, int c, char symbol);
    boolean checkWin(Board board, int r, int c, char symbol);
}

class StandardWinStrategy implements WinStrategy {
    private int size;
    private final Map<Character, int[]> rowCounts = new HashMap<>();
    private final Map<Character, int[]> colCounts = new HashMap<>();
    private final Map<Character, Integer> diagCounts = new HashMap<>();
    private final Map<Character, Integer> antiDiagCounts = new HashMap<>();

    @Override
    public void init(int size) {
        this.size = size;
        rowCounts.clear();
        colCounts.clear();
        diagCounts.clear();
        antiDiagCounts.clear();
    }

    @Override
    public void onMove(int r, int c, char symbol) {
        rowCounts.putIfAbsent(symbol, new int[size]);
        colCounts.putIfAbsent(symbol, new int[size]);
        diagCounts.putIfAbsent(symbol, 0);
        antiDiagCounts.putIfAbsent(symbol, 0);

        rowCounts.get(symbol)[r]++;
        colCounts.get(symbol)[c]++;

        if (r == c) {
            diagCounts.put(symbol, diagCounts.get(symbol) + 1);
        }
        if (r + c == size - 1) {
            antiDiagCounts.put(symbol, antiDiagCounts.get(symbol) + 1);
        }
    }

    @Override
    public boolean checkWin(Board board, int r, int c, char symbol) {
        int[] rows = rowCounts.get(symbol);
        int[] cols = colCounts.get(symbol);
        if (rows == null || cols == null) return false;

        int diag = diagCounts.getOrDefault(symbol, 0);
        int antiDiag = antiDiagCounts.getOrDefault(symbol, 0);

        return rows[r] == size || cols[c] == size || diag == size || antiDiag == size;
    }
}

class FourCornersWinStrategy implements WinStrategy {
    private int size;

    @Override
    public void init(int size) {
        this.size = size;
    }

    @Override
    public void onMove(int r, int c, char symbol) {}

    @Override
    public boolean checkWin(Board board, int r, int c, char symbol) {
        if (size < 2) return false;
        return board.getSymbolAt(0, 0) == symbol &&
               board.getSymbolAt(0, size - 1) == symbol &&
               board.getSymbolAt(size - 1, 0) == symbol &&
               board.getSymbolAt(size - 1, size - 1) == symbol;
    }
}

class TicTacToeGame {
    private final Board board;
    private final List<Player> players;
    private final WinStrategy winStrategy;
    private final ReentrantLock gameLock = new ReentrantLock();
    private int currentPlayerIndex = 0;
    private boolean isGameOver = false;
    private Player winner = null;

    public TicTacToeGame(int size, List<Player> players, WinStrategy winStrategy) {
        this.board = new Board(size);
        this.players = players;
        this.winStrategy = winStrategy;
        this.winStrategy.init(size);
    }

    public boolean makeMove(int r, int c) {
        gameLock.lock();
        try {
            if (isGameOver) {
                System.out.println("Move failed: Game is already over.");
                return false;
            }

            Player player = players.get(currentPlayerIndex);
            System.out.println("Player " + player.getName() + " (" + player.getSymbol() + ") moves to (" + r + ", " + c + ")");

            if (!board.placeMove(r, c, player.getSymbol())) {
                System.out.println("Move failed: Cell (" + r + ", " + c + ") is invalid or occupied.");
                return false;
            }

            winStrategy.onMove(r, c, player.getSymbol());
            board.printBoard();

            if (winStrategy.checkWin(board, r, c, player.getSymbol())) {
                isGameOver = true;
                winner = player;
                System.out.println("GAME OVER! Winner: " + player.getName() + " (" + player.getSymbol() + ")");
                return true;
            }

            if (board.isFull()) {
                isGameOver = true;
                System.out.println("GAME OVER! It's a DRAW.");
                return true;
            }

            currentPlayerIndex = (currentPlayerIndex + 1) % players.size();
            return true;
        } finally {
            gameLock.unlock();
        }
    }

    public boolean isGameOver() { return isGameOver; }
    public Player getWinner() { return winner; }
}

public class TicTacToeDriver {
    public static void main(String[] args) {
        System.out.println("=== TIC-TAC-TOE GAME SIMULATION (STANDARD WIN) ===");
        List<Player> players2 = Arrays.asList(
            new Player("Alice", 'X'),
            new Player("Bob", 'O')
        );
        TicTacToeGame game1 = new TicTacToeGame(3, players2, new StandardWinStrategy());

        game1.makeMove(0, 0); // Alice
        game1.makeMove(1, 0); // Bob
        game1.makeMove(1, 1); // Alice
        game1.makeMove(2, 0); // Bob
        game1.makeMove(2, 2); // Alice wins (Diagonal)

        System.out.println("=== TIC-TAC-TOE 3-PLAYER GAME SIMULATION ===");
        List<Player> players3 = Arrays.asList(
            new Player("Alice", 'X'),
            new Player("Bob", 'O'),
            new Player("Charlie", 'A')
        );
        TicTacToeGame game2 = new TicTacToeGame(4, players3, new StandardWinStrategy());
        game2.makeMove(0, 0); // Alice
        game2.makeMove(0, 1); // Bob
        game2.makeMove(0, 2); // Charlie
        game2.makeMove(1, 1); // Alice
        game2.makeMove(1, 2); // Bob
        game2.makeMove(1, 3); // Charlie
        game2.makeMove(2, 2); // Alice
        game2.makeMove(2, 3); // Bob
        game2.makeMove(2, 0); // Charlie
        game2.makeMove(3, 3); // Alice wins (Diagonal)

        System.out.println("=== TIC-TAC-TOE FOUR CORNERS WIN SIMULATION ===");
        TicTacToeGame game3 = new TicTacToeGame(3, players2, new FourCornersWinStrategy());
        game3.makeMove(0, 0); // Alice
        game3.makeMove(1, 1); // Bob
        game3.makeMove(0, 2); // Alice
        game3.makeMove(1, 0); // Bob
        game3.makeMove(2, 0); // Alice
        game3.makeMove(2, 1); // Bob
        game3.makeMove(2, 2); // Alice wins (Four Corners!)
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export class Player {
  constructor(public readonly name: string, public readonly symbol: string) {}
}

export class Board {
  private grid: string[][];
  private movesCount = 0;

  constructor(public readonly size: number) {
    this.grid = Array(size).fill(null).map(() => Array(size).fill(" "));
  }

  public placeMove(r: number, c: number, symbol: string): boolean {
    if (r < 0 || r >= this.size || c < 0 || c >= this.size || this.grid[r][c] !== " ") {
      return false;
    }
    this.grid[r][c] = symbol;
    this.movesCount++;
    return true;
  }

  public isFull(): boolean {
    return this.movesCount === this.size * this.size;
  }

  public getSymbolAt(r: number, c: number): string {
    return this.grid[r][c];
  }

  public printBoard(): void {
    for (let i = 0; i < this.size; i++) {
      console.log(this.grid[i].join(" | "));
      if (i < this.size - 1) {
        console.log("-".repeat(this.size * 4 - 1));
      }
    }
    console.log("");
  }
}

export interface WinStrategy {
  init(size: number): void;
  onMove(r: number, c: number, symbol: string): void;
  checkWin(board: Board, r: number, c: number, symbol: string): boolean;
}

export class StandardWinStrategy implements WinStrategy {
  private size = 0;
  private rowCounts = new Map<string, number[]>();
  private colCounts = new Map<string, number[]>();
  private diagCounts = new Map<string, number>();
  private antiDiagCounts = new Map<string, number>();

  public init(size: number): void {
    this.size = size;
    this.rowCounts.clear();
    this.colCounts.clear();
    this.diagCounts.clear();
    this.antiDiagCounts.clear();
  }

  public onMove(r: number, c: number, symbol: string): void {
    if (!this.rowCounts.has(symbol)) {
      this.rowCounts.set(symbol, Array(this.size).fill(0));
      this.colCounts.set(symbol, Array(this.size).fill(0));
      this.diagCounts.set(symbol, 0);
      this.antiDiagCounts.set(symbol, 0);
    }

    const rows = this.rowCounts.get(symbol)!;
    const cols = this.colCounts.get(symbol)!;

    rows[r]++;
    cols[c]++;
    if (r === c) {
      this.diagCounts.set(symbol, this.diagCounts.get(symbol)! + 1);
    }
    if (r + c === this.size - 1) {
      this.antiDiagCounts.set(symbol, this.antiDiagCounts.get(symbol)! + 1);
    }
  }

  public checkWin(board: Board, r: number, c: number, symbol: string): boolean {
    const rows = this.rowCounts.get(symbol);
    const cols = this.colCounts.get(symbol);
    if (!rows || !cols) return false;

    const diag = this.diagCounts.get(symbol) ?? 0;
    const antiDiag = this.antiDiagCounts.get(symbol) ?? 0;

    return (
      rows[r] === this.size ||
      cols[c] === this.size ||
      diag === this.size ||
      antiDiag === this.size
    );
  }
}

export class FourCornersWinStrategy implements WinStrategy {
  private size = 0;

  public init(size: number): void {
    this.size = size;
  }

  public onMove(r: number, c: number, symbol: string): void {
    // Stateless positional strategy
  }

  public checkWin(board: Board, r: number, c: number, symbol: string): boolean {
    if (this.size < 2) return false;
    return (
      board.getSymbolAt(0, 0) === symbol &&
      board.getSymbolAt(0, this.size - 1) === symbol &&
      board.getSymbolAt(this.size - 1, 0) === symbol &&
      board.getSymbolAt(this.size - 1, this.size - 1) === symbol
    );
  }
}

export class TicTacToeGame {
  private board: Board;
  private players: Player[];
  private currentPlayerIndex = 0;
  private winStrategy: WinStrategy;
  public isGameOver = false;
  public winner: Player | null = null;

  constructor(size: number, players: Player[], winStrategy: WinStrategy) {
    this.board = new Board(size);
    this.players = players;
    this.winStrategy = winStrategy;
    this.winStrategy.init(size);
  }

  public makeMove(r: number, c: number): boolean {
    if (this.isGameOver) {
      console.log("Move failed: Game is already over.");
      return false;
    }

    const player = this.players[this.currentPlayerIndex];
    console.log("Player " + player.name + " (" + player.symbol + ") moves to (" + r + ", " + c + ")");

    if (!this.board.placeMove(r, c, player.symbol)) {
      console.log("Move failed: Invalid or occupied cell (" + r + ", " + c + ")");
      return false;
    }

    this.winStrategy.onMove(r, c, player.symbol);
    this.board.printBoard();

    if (this.winStrategy.checkWin(this.board, r, c, player.symbol)) {
      this.isGameOver = true;
      this.winner = player;
      console.log("GAME OVER! Winner is: " + player.name + " (" + player.symbol + ")");
      return true;
    }

    if (this.board.isFull()) {
      this.isGameOver = true;
      console.log("GAME OVER! It's a DRAW.");
      return true;
    }

    this.currentPlayerIndex = (this.currentPlayerIndex + 1) % this.players.length;
    return true;
  }
}

// ─── DRIVER EXECUTION ───────────────────────────────────────────────────────
export function runDriver(): void {
  console.log("=== RUNNING TYPESCRIPT TIC-TAC-TOE DRIVER ===");
  const p1 = new Player("Alice", "X");
  const p2 = new Player("Bob", "O");

  const game = new TicTacToeGame(3, [p1, p2], new StandardWinStrategy());
  game.makeMove(0, 0); // Alice
  game.makeMove(1, 0); // Bob
  game.makeMove(1, 1); // Alice
  game.makeMove(2, 0); // Bob
  game.makeMove(2, 2); // Alice wins!
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import threading

class Player:
    def __init__(self, name: str, symbol: str):
        self.name = name
        self.symbol = symbol

class Board:
    def __init__(self, size: int):
        self.size = size
        self.grid = [[" " for _ in range(size)] for _ in range(size)]
        self.moves_count = 0

    def place_move(self, r: int, c: int, symbol: str) -> bool:
        if r < 0 or r >= self.size or c < 0 or c >= self.size or self.grid[r][c] != " ":
            return False
        self.grid[r][c] = symbol
        self.moves_count += 1
        return True

    def is_full(self) -> bool:
        return self.moves_count == self.size * self.size

    def get_symbol_at(self, r: int, c: int) -> str:
        return self.grid[r][c]

    def print_board(self):
        for i in range(self.size):
            print(" | ".join(self.grid[i]))
            if i < self.size - 1:
                print("-" * (self.size * 4 - 1))
        print()

class WinStrategy:
    def init(self, size: int):
        pass
    def on_move(self, r: int, c: int, symbol: str):
        pass
    def check_win(self, board: Board, r: int, c: int, symbol: str) -> bool:
        pass

class StandardWinStrategy(WinStrategy):
    def init(self, size: int):
        self.size = size
        self.row_counts = {}
        self.col_counts = {}
        self.diag_counts = {}
        self.anti_diag_counts = {}

    def on_move(self, r: int, c: int, symbol: str):
        if symbol not in self.row_counts:
            self.row_counts[symbol] = [0] * self.size
            self.col_counts[symbol] = [0] * self.size
            self.diag_counts[symbol] = 0
            self.anti_diag_counts[symbol] = 0

        self.row_counts[symbol][r] += 1
        self.col_counts[symbol][c] += 1
        if r == c:
            self.diag_counts[symbol] += 1
        if r + c == self.size - 1:
            self.anti_diag_counts[symbol] += 1

    def check_win(self, board: Board, r: int, c: int, symbol: str) -> bool:
        if symbol not in self.row_counts:
            return False
        return (
            self.row_counts[symbol][r] == self.size or
            self.col_counts[symbol][c] == self.size or
            self.diag_counts[symbol] == self.size or
            self.anti_diag_counts[symbol] == self.size
        )

class FourCornersWinStrategy(WinStrategy):
    def init(self, size: int):
        self.size = size

    def on_move(self, r: int, c: int, symbol: str):
        pass

    def check_win(self, board: Board, r: int, c: int, symbol: str) -> bool:
        if self.size < 2:
            return False
        return (
            board.get_symbol_at(0, 0) == symbol and
            board.get_symbol_at(0, self.size - 1) == symbol and
            board.get_symbol_at(self.size - 1, 0) == symbol and
            board.get_symbol_at(self.size - 1, self.size - 1) == symbol
        )

class TicTacToeGame:
    def __init__(self, size: int, players: list[Player], win_strategy: WinStrategy):
        self.board = Board(size)
        self.players = players
        self.win_strategy = win_strategy
        self.win_strategy.init(size)
        self.current_player_index = 0
        self.is_game_over = False
        self.winner = None
        self.lock = threading.Lock()

    def make_move(self, r: int, c: int) -> bool:
        with self.lock:
            if self.is_game_over:
                print("Game is already over.")
                return False

            player = self.players[self.current_player_index]
            print(f"Player {player.name} ({player.symbol}) moves to ({r}, {c})")

            if not self.board.place_move(r, c, player.symbol):
                print(f"Invalid move at ({r}, {c})")
                return False

            self.win_strategy.on_move(r, c, player.symbol)
            self.board.print_board()

            if self.win_strategy.check_win(self.board, r, c, player.symbol):
                self.is_game_over = True
                self.winner = player
                print(f"GAME OVER! Winner is {player.name} ({player.symbol})")
                return True

            if self.board.is_full():
                self.is_game_over = True
                print("GAME OVER! It's a DRAW.")
                return True

            self.current_player_index = (self.current_player_index + 1) % len(self.players)
            return True

if __name__ == "__main__":
    print("=== RUNNING TIC-TAC-TOE PYTHON DRIVER ===")
    p1 = Player("Alice", "X")
    p2 = Player("Bob", "O")

    game = TicTacToeGame(3, [p1, p2], StandardWinStrategy())
    game.make_move(0, 0)
    game.make_move(1, 0)
    game.make_move(1, 1)
    game.make_move(2, 0)
    game.make_move(2, 2)
`;

export const content: ProblemContent = {
  slug: "09-tic-tac-toe",
  quickCard: {
    kind: "lld",
    entities: [
      "TicTacToeGame",
      "Board",
      "Player",
      "WinStrategy",
      "StandardWinStrategy",
      "FourCornersWinStrategy",
    ],
    patterns: [
      { pattern: "Strategy", where: "`WinStrategy` hides standard line detection and `FourCornersWinStrategy`, so new win rules never touch the game loop." },
      { pattern: "O(1) vector tracking", where: "`StandardWinStrategy` keeps per-symbol row, column, diagonal and anti-diagonal counters." },
    ],
    keyIdea: "One move can only complete its own row, its own column and at most two diagonals. Bump those per-symbol counters in `onMove` and declare a win when a touched counter reaches N, so each check is O(1) instead of rescanning the board.",
    hazard: "Two players moving at once and corrupting the grid or the turn order. `makeMove` runs validation, `placeMove`, `onMove`, the win check and turn rotation inside one `gameLock` block, so every move is atomic.",
    extensions: [
      "Undo the last move by keeping a move stack and decrementing the counters it touched.",
      "Add a diagonal-only or custom win rule as one more `WinStrategy` with no change to `TicTacToeGame`.",
      "Single-player mode with a bot that picks moves using Minimax, kept behind the same `Player` turn loop.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why is the win check O(1) and what does StandardWinStrategy keep to make that true?",
        answer: "A single move can only finish its own row, its own column and the two diagonals. StandardWinStrategy.onMove increments rowCounts and colCounts for that symbol, and bumps diagCounts when r equals c and antiDiagCounts when r plus c equals size minus 1. checkWin then compares four numbers to size. The price is memory of about 2N ints per symbol and the fact that the counters are separate state from the Board, so they must always be updated together.",
        level: "senior",
      },
      {
        question: "Two clients call makeMove at the same moment. What stops a corrupted board or a skipped turn?",
        answer: "TicTacToeGame.makeMove holds gameLock around the game over check, placeMove, onMove, checkWin, the draw check and the currentPlayerIndex rotation. The second caller waits and then sees the updated turn and board. One gap remains. makeMove takes no player argument, so a stale client can spend another player's turn. In a networked game I would pass a player id and reject a mismatch with currentPlayerIndex.",
        level: "senior",
      },
      {
        question: "Add an undo of the last move. What do you touch?",
        answer: "I would keep a stack of moves in TicTacToeGame, each holding row, column and the player. Undo needs Board to clear the cell and decrement movesCount, and the WinStrategy to reverse its counters. That means adding an onUndo method to the interface, because StandardWinStrategy cannot guess which counters to lower. Also restore currentPlayerIndex, and clear isGameOver and winner if the undone move ended the game.",
        level: "senior",
      },
      {
        question: "How do you test the win and draw paths without playing full games by hand?",
        answer: "The Strategy seam makes this easy. Construct TicTacToeGame with a small size such as 3 and a scripted list of makeMove calls, then assert isGameOver and getWinner. For a draw, fill the board with no line so Board.isFull ends the game and getWinner stays null. FourCornersWinStrategy can be tested directly against a Board without a game. Keep the console printing out of assertions, since printBoard writes to stdout on every move.",
        level: "senior",
      },
      {
        question: "A new rule says a player wins with K in a row on an N by N board where K is less than N. Can the counters still work?",
        answer: "No. StandardWinStrategy counts total marks per row, so it only detects a full line. K in a row needs contiguous runs, so I would write a new WinStrategy that on checkWin walks outward from the last move in four directions using Board.getSymbolAt and counts the run. That costs O(K) per move, still tiny, and TicTacToeGame is untouched. The onMove hook can stay empty, like it does in FourCornersWinStrategy.",
        level: "staff",
      },
      {
        question: "Does the counter approach stay correct with three or more players?",
        answer: "Yes, because StandardWinStrategy keys every counter map by symbol, so each player has their own row, column and diagonal arrays created lazily in onMove. A line only wins for a symbol that fills it completely, so on a 4 by 4 board with three players a win needs four of the same symbol. The catch is that symbols must be unique per player, because two players sharing a char would pool their counts.",
        level: "staff",
      },
      {
        question: "You must support a million concurrent games on a server. What changes?",
        answer: "One TicTacToeGame per match with its own gameLock already isolates games, so there is no global contention. The cost is per game memory, since each game holds a char grid plus counter arrays. I would store games in a ConcurrentHashMap by game id, drop finished games, and remove the System.out calls in makeMove, which are slow and interleave across threads. Across servers, route all moves for one game id to the same node.",
        level: "staff",
      },
      {
        question: "Why is win detection a separate WinStrategy rather than a method on Board?",
        answer: "Board only knows cells and movesCount. Win rules vary, as StandardWinStrategy and FourCornersWinStrategy show, and one of them needs incremental state while the other only reads the grid. Putting rules on Board would force an if chain and mix storage with rules. The interface passes the Board into checkWin so stateless rules can still inspect it. The cost is that the strategy needs init and onMove calls kept in sync by TicTacToeGame.",
        level: "staff",
      },
    ],
  },
  title: "Tic-Tac-Toe",
  order: 9,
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
              <li><strong>Scalable NxN Grid Board</strong>: Support flexible board dimensions beyond standard 3x3 setups.</li>
              <li><strong>Multi-Player Integration</strong>: Handle gameplay turn management for two or more players dynamically.</li>
              <li><strong>Pluggable Win Strategies</strong>: Decouple win detection patterns using a clean strategy system.</li>
              <li><strong>O(1) Win Checks</strong>: Detect horizontal, vertical, and diagonal win configurations instantly in constant time.</li>
              <li><strong>Draw Detection</strong>: Track moves counts to declare complete board draw games correctly.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Intelligent AI Bots</strong>: Out-of-scope to write Minimax or Alpha-Beta pruning move predictors.</li>
              <li><strong>No Play History Replays</strong>: Focuses on active gameplay state structures rather than serializing records.</li>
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
          <p>The game orchestrator owns the board, the player list, and a pluggable win strategy, and it serialises every move behind one lock. The board only stores the grid, while the win strategies keep their own accumulators so detection is constant time. The diagram lists the main fields and the key methods of the Java blueprint.</p>
          <AsciiDiagram diagram={`
Tic-Tac-Toe  ·  UML Class Diagram
================================================================================================

                                               ┌─────────────────────────────────┐
                                               │          TicTacToeGame          │
                                               ├─────────────────────────────────┤
                                               │ - board: Board                  │
                                               │ - players: List<Player>         │
                                               │ - winStrategy: WinStrategy      │
                                               │ - gameLock: ReentrantLock       │
                                               │ - currentPlayerIndex: int       │
                                               │ - isGameOver: boolean           │
                                               │ - winner: Player                │
                                               ├─────────────────────────────────┤
                                               │ + makeMove(r, c): bool  «sync»  │
                                               │ + isGameOver(): bool            │
                                               │ + getWinner(): Player           │
                                               └────────────────┬────────────────┘
                                                                │
                  ┌─────────────────────────────────────────────┼──────────────────────────────────────┐
                  │                                             │                                      │
                  ▼                                             ▼                                      ▼
  ┌───────────────────────────────┐          ┌─────────────────────────────────────┐          ┌─────────────────┐
  │             Board             │          │             «interface»             │          │     Player      │
  ├───────────────────────────────┤          │             WinStrategy             │          ├─────────────────┤
  │ - size: int                   │          ├─────────────────────────────────────┤          │ - name: String  │
  │ - grid: char[][]              │          │ + init(size): void                  │          │ - symbol: char  │
  │ - movesCount: int             │          │ + onMove(r, c, sym): void           │          └─────────────────┘
  ├───────────────────────────────┤          │ + checkWin(board, r, c, sym): bool  │
  │ + placeMove(r, c, sym): bool  │          └────────────────────△────────────────┘
  │ + isFull(): bool              │                               ┊
  │ + getSymbolAt(r, c): char     │                               ┊
  │ + getSize(): int              │                               ┊
  │ + printBoard(): void          │                               ┊
  └───────────────────────────────┘                               ┊
                                                                  ┊
                                                                  ┊
                                                                  ┊ implements  (Strategy pattern)
                                                                  ┊
                                                                  ┊
                                                                  ┊
                                            ┌─────────────────────┴───────────────────────┐
                                            ┊                                             ┊
                        ┌────────────────────────────────────────────┐        ┌────────────────────────┐
                        │            StandardWinStrategy             │        │ FourCornersWinStrategy │
                        ├────────────────────────────────────────────┤        ├────────────────────────┤
                        │ - size: int                                │        │ - size: int            │
                        │ - rowCounts: Map<Character, int[]>         │        ├────────────────────────┤
                        │ - colCounts: Map<Character, int[]>         │        │ + checkWin(..): bool   │
                        │ - diagCounts: Map<Character, Integer>      │        └────────────────────────┘
                        │ - antiDiagCounts: Map<Character, Integer>  │
                        ├────────────────────────────────────────────┤
                        │ + onMove(r, c, sym): void                  │
                        │ + checkWin(..): bool                       │
                        └────────────────────────────────────────────┘

  AHA: each symbol keeps row/col/diag/anti-diag counters. A move bumps only the
  lines it touches and wins the instant a counter hits N, so win detection is O(1),
  not an O(N^2) board sweep. The same counters power any line-based win rule.

  Legend:   ◆── owns / controls    ┄▶ delegates    △── implements interface

  TicTacToeGame controls one Board, keeps many Players, delegates to one WinStrategy.
`} />
          <ul>
            <li><strong>Stateful board</strong>: <code>Board</code> places symbols and tracks the move count, nothing more, so win logic never leaks into it.</li>
            <li><strong>Pluggable win strategies</strong>: <code>StandardWinStrategy</code> and <code>FourCornersWinStrategy</code> implement the same contract, so new win rules drop in without touching the game loop.</li>
            <li><strong>Constant-time detection</strong>: the standard strategy keeps per-symbol row, column, and diagonal counters, so a win check is a few comparisons rather than a board sweep.</li>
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
            <li><strong>Strategy Pattern (Win Strategies)</strong>:
              Decouples winning algorithms (standard O(1) line verification vs. positional corner-check configurations) from the main game loop, making it fully Open-Closed compliant.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>Board</code> is only responsible for placing symbols on the grid, <code>WinStrategy</code> is solely responsible for verifying victory conditions, and <code>TicTacToeGame</code> handles round-robin turns and concurrency.
            </li>
            <li><strong>O(1) Vector Tracking Pattern</strong>:
              By maintaining player-specific accumulator vectors for rows, columns, and diagonals, <code>StandardWinStrategy</code> computes victory instantly on-the-fly in constant time rather than performing $O(N^2)$ board sweeps on every turn.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: O(1) Win Detection with Counters",
      icon: "∑",
      content: (
        <div className="stack-md">
          <h3>The naive check and why it wastes work</h3>
          <p>
            The obvious way to detect a win is to scan the whole row, the whole column, and both diagonals after every move, which costs work proportional to the board side on each turn. On a large N by N board that re-reads the same cells again and again, even though only one cell changed. The key insight is that a single move can only ever complete the one row, the one column, and at most the two diagonals it sits on.
          </p>
          <h3>Keeping running counters per symbol</h3>
          <p>
            So instead of scanning, each symbol keeps a counter for every row, every column, the main diagonal, and the anti-diagonal. A move at row r and column c increments that symbol&rsquo;s counter for row r and column c, plus the diagonal counter when r equals c and the anti-diagonal counter when r plus c equals N minus one. The player wins the instant any of those counters reaches N. This makes each move and its win check constant time regardless of board size.
          </p>
          <ol>
            <li>On a move, increment the symbol&rsquo;s row and column counters, and the diagonal counters when the cell lies on them.</li>
            <li>Declare a win if any touched counter equals the board side N.</li>
            <li>Declare a draw when the total move count fills the board with no winner.</li>
          </ol>
          <p>
            The same counter trick powers the four-corners variant and any other line-based rule, which is exactly why win detection lives behind a strategy interface rather than inside the board.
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
          <h3>Turn Traversal Loop</h3>
          <ol>
            <li>If the game is already over, reject the move and return false. Otherwise the game fetches the current active player symbol.</li>
            <li>User invokes move coordinates: <code>makeMove(r, c)</code>.</li>
            <li>Board places the symbol:
              <ol type="a">
                <li>If target cell is occupied or boundaries are exceeded, abort and return false.</li>
                <li>Otherwise, fill grid space and update metrics.</li>
              </ol>
            </li>
            <li>Game notifies strategy: <code>winStrategy.onMove(r, c, symbol)</code>:
              <ol type="a">
                <li>For standard strategy, increment corresponding row, column, diagonal, and anti-diagonal arrays per player.</li>
              </ol>
            </li>
            <li>Game evaluates victory condition: <code>winStrategy.checkWin(board, r, c, symbol)</code>:
              <ol type="a">
                <li>If standard victory check is triggered, evaluate if modified accumulator arrays equal the board size.</li>
                <li>If corners strategy is loaded, verify if all four extreme grids match the symbol.</li>
              </ol>
            </li>
            <li>If grid is completely filled without a win, declare a draw.</li>
            <li>Rotate player index to next seat.</li>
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
            In networked multiplayer matches, concurrent input events can happen if two players make moves simultaneously. The Java blueprint guards against this with a <code>ReentrantLock</code> and the Python blueprint with a <code>threading.Lock</code>. The TypeScript blueprint has no lock because a single event loop already runs each synchronous <code>makeMove</code> to completion.
          </p>
          <ul>
            <li><strong>Synchronized Move Execution</strong>: Wrap <code>makeMove</code> inside a lock block to prevent overlapping moves from modifying cell arrays simultaneously.</li>
            <li><strong>Atomicity Preservation</strong>: Ensures validation, move placement, and strategy execution happen in a single synchronized block, avoiding double-bookings on high-concurrency connections.</li>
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
          <p>Practical, high-performance reference implementations showing O(1) win detection and pluggable strategies in Java, TypeScript, and Python.</p>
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
          <p>Tic-Tac-Toe is the starter board-game design: a grid, turn management, and pluggable win rules. The same skeleton scales up to richer games and turn-based systems.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/14-chess-game" className="content-internal-link">Chess Game</Link> extends the grid-and-turns model with per-piece move rules and check detection.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/02-snake-and-ladder" className="content-internal-link">Snake and Ladder</Link> shares board modelling and round-robin turn rotation.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/07-vending-machine" className="content-internal-link">Vending Machine</Link> is another compact state-and-transition design.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes the win rule swappable per game.</li>
          </ul>
        </div>
      ),
    },
  ],
};
