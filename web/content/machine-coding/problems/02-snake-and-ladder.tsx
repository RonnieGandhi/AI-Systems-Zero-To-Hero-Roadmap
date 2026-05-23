import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";

export const title = "Snake & Ladder";
export const summary = "Design a Snake & Ladder board game supporting multiple players, configurable snakes/ladders, and dice rolls with win detection.";
export const category = "Games";
export const difficulty = 2;
export const keyFocus = "Entity Modeling, Game Loop";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;

interface DiceStrategy {
    int roll();
}

class StandardDice implements DiceStrategy {
    private final int sides;
    private final Random random = new Random();

    public StandardDice(int sides) {
        this.sides = sides;
    }

    @Override
    public int roll() {
        return random.nextInt(sides) + 1;
    }
}

class Player {
    private final String name;
    private int position;

    public Player(String name) {
        this.name = name;
        this.position = 0; // Starts off-board or at 0
    }

    public String getName() { return name; }
    public int getPosition() { return position; }
    public void setPosition(int position) { this.position = position; }
}

class Board {
    private final int size;
    private final Map<Integer, Integer> specialCells = new HashMap<>(); // Holds snakes & ladders

    public Board(int size) {
        this.size = size;
    }

    public int getSize() { return size; }

    public void addSnake(int head, int tail) {
        if (head <= tail) throw new IllegalArgumentException("Snake head must be above tail.");
        specialCells.put(head, tail);
    }

    public void addLadder(int start, int end) {
        if (start >= end) throw new IllegalArgumentException("Ladder start must be below end.");
        specialCells.put(start, end);
    }

    public int getNextPosition(int position) {
        if (specialCells.containsKey(position)) {
            int destination = specialCells.get(position);
            if (destination < position) {
                System.out.println("[Board] Swallowed by Snake at " + position + " -> slid down to " + destination);
            } else {
                System.out.println("[Board] Climbed Ladder at " + position + " -> went up to " + destination);
            }
            return destination;
        }
        return position;
    }
}

class GameManager {
    private final Board board;
    private final DiceStrategy dice;
    private final Queue<Player> players = new LinkedList<>();
    private Player winner = null;

    public GameManager(Board board, DiceStrategy dice, List<Player> initialPlayers) {
        this.board = board;
        this.dice = dice;
        this.players.addAll(initialPlayers);
    }

    public boolean isGameOver() {
        return winner != null;
    }

    public void takeTurn() {
        if (isGameOver()) return;

        Player currentPlayer = players.poll();
        int roll = dice.roll();
        int currentPos = currentPlayer.getPosition();
        int nextPos = currentPos + roll;

        System.out.println("[Game] " + currentPlayer.getName() + " rolled a " + roll + " (Current: " + currentPos + ")");

        if (nextPos > board.getSize()) {
            System.out.println("[Game] " + currentPlayer.getName() + " overshoot! Needs exact roll to win. Turn skipped.");
            nextPos = currentPos;
        } else {
            nextPos = board.getNextPosition(nextPos);
        }

        currentPlayer.setPosition(nextPos);
        System.out.println("[Game] " + currentPlayer.getName() + " moves to cell: " + nextPos);

        if (nextPos == board.getSize()) {
            winner = currentPlayer;
            System.out.println("[Victory] Player " + currentPlayer.getName() + " has won the game!");
            return;
        }

        players.add(currentPlayer); // Re-queue for next turn
    }

    public Player getWinner() { return winner; }
}

public class Main {
    public static void main(String[] args) {
        Board board = new Board(100);
        
        // Setup snakes
        board.addSnake(14, 4);
        board.addSnake(37, 17);
        board.addSnake(62, 19);
        board.addSnake(96, 56);

        // Setup ladders
        board.addLadder(3, 38);
        board.addLadder(9, 31);
        board.addLadder(40, 59);
        board.addLadder(75, 95);

        DiceStrategy standardDice = new StandardDice(6);
        List<Player> players = Arrays.asList(
            new Player("Alice"),
            new Player("Bob"),
            new Player("Charlie")
        );

        GameManager game = new GameManager(board, standardDice, players);

        System.out.println("--- Snake & Ladder Game Starting ---");
        int turnCount = 0;
        while (!game.isGameOver() && turnCount < 100) {
            game.takeTurn();
            turnCount++;
        }
        System.out.println("--- Simulation Ended. Total Turns: " + turnCount + " ---");
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
interface DiceStrategy {
  roll(): number;
}

export class StandardDice implements DiceStrategy {
  constructor(private readonly sides: number = 6) {}

  public roll(): number {
    return Math.floor(Math.random() * this.sides) + 1;
  }
}

export class Player {
  private position = 0;

  constructor(public readonly name: string) {}

  public getPosition(): number {
    return this.position;
  }

  public setPosition(pos: number): void {
    this.position = pos;
  }
}

export class Board {
  private readonly specialCells = new Map<number, number>();

  constructor(public readonly size: number = 100) {}

  public addSnake(head: number, tail: number): void {
    if (head <= tail) throw new Error("Snake head must be above tail.");
    this.specialCells.set(head, tail);
  }

  public addLadder(start: number, end: number): void {
    if (start >= end) throw new Error("Ladder start must be below end.");
    this.specialCells.set(start, end);
  }

  public getNextPosition(position: number): number {
    if (this.specialCells.has(position)) {
      const destination = this.specialCells.get(position)!;
      if (destination < position) {
        console.log("[Board] Snake at " + position + " -> slid to " + destination);
      } else {
        console.log("[Board] Ladder at " + position + " -> climbed to " + destination);
      }
      return destination;
    }
    return position;
  }
}

export class GameManager {
  private readonly players: Player[] = [];
  private winner: Player | null = null;
  private currentPlayerIndex = 0;

  constructor(
    private readonly board: Board,
    private readonly dice: DiceStrategy,
    initialPlayers: Player[]
  ) {
    this.players = [...initialPlayers];
  }

  public isGameOver(): boolean {
    return this.winner != null;
  }

  public takeTurn(): void {
    if (this.isGameOver()) return;

    const currentPlayer = this.players[this.currentPlayerIndex];
    const roll = this.dice.roll();
    const currentPos = currentPlayer.getPosition();
    let nextPos = currentPos + roll;

    console.log("[Game] " + currentPlayer.name + " rolled " + roll + " (Current: " + currentPos + ")");

    if (nextPos > this.board.size) {
      console.log("[Game] " + currentPlayer.name + " overshoot! Needs exact roll. Turn skipped.");
      nextPos = currentPos;
    } else {
      nextPos = this.board.getNextPosition(nextPos);
    }

    currentPlayer.setPosition(nextPos);
    console.log("[Game] " + currentPlayer.name + " moves to: " + nextPos);

    if (nextPos === this.board.size) {
      this.winner = currentPlayer;
      console.log("[Victory] Player " + currentPlayer.name + " wins!");
      return;
    }

    this.currentPlayerIndex = (this.currentPlayerIndex + 1) % this.players.length;
  }

  public getWinner(): Player | null {
    return this.winner;
  }
}

export function runDriver(): void {
  console.log("--- Snake & Ladder (TypeScript) Starting ---");
  const board = new Board(100);
  board.addSnake(14, 4);
  board.addSnake(37, 17);
  board.addSnake(62, 19);
  board.addSnake(96, 56);

  board.addLadder(3, 38);
  board.addLadder(9, 31);
  board.addLadder(40, 59);
  board.addLadder(75, 95);

  const dice = new StandardDice(6);
  const players = [
    new Player("Alice"),
    new Player("Bob"),
    new Player("Charlie")
  ];

  const game = new GameManager(board, dice, players);
  let turns = 0;

  while (!game.isGameOver() && turns < 100) {
    game.takeTurn();
    turns++;
  }
  console.log("--- Simulation Ended. Total Turns: " + turns + " ---");
}
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import random

class DiceStrategy:
    def roll(self) -> int:
        pass

class StandardDice(DiceStrategy):
    def __init__(self, sides: int = 6):
        self.sides = sides

    def roll(self) -> int:
        return random.randint(1, self.sides)

class Player:
    def __init__(self, name: str):
        self.name = name
        self.position = 0

class Board:
    def __init__(self, size: int = 100):
        self.size = size
        self.special_cells = {}

    def add_snake(self, head: int, tail: int):
        if head <= tail:
            raise ValueError("Snake head must be above tail.")
        self.special_cells[head] = tail

    def add_ladder(self, start: int, end: int):
        if start >= end:
            raise ValueError("Ladder start must be below end.")
        self.special_cells[start] = end

    def get_next_position(self, position: int) -> int:
        if position in self.special_cells:
            destination = self.special_cells[position]
            if destination < position:
                print(f"[Board] Snake at {position} -> slid to {destination}")
            else:
                print(f"[Board] Ladder at {position} -> climbed to {destination}")
            return destination
        return position

class GameManager:
    def __init__(self, board: Board, dice: DiceStrategy, players: list[Player]):
        self.board = board
        self.dice = dice
        self.players = list(players)
        self.winner = None
        self.current_player_idx = 0

    def is_game_over(self) -> bool:
        return self.winner is not None

    def take_turn(self):
        if self.is_game_over():
            return

        current_player = self.players[self.current_player_idx]
        roll = self.dice.roll()
        current_pos = current_player.position
        next_pos = current_pos + roll

        print(f"[Game] {current_player.name} rolled a {roll} (Current: {current_pos})")

        if next_pos > self.board.size:
            print(f"[Game] {current_player.name} overshoot! Needs exact roll. Turn skipped.")
            next_pos = current_pos
        else:
            next_pos = self.board.get_next_position(next_pos)

        current_player.position = next_pos
        print(f"[Game] {current_player.name} moves to cell: {next_pos}")

        if next_pos == self.board.size:
            self.winner = current_player
            print(f"[Victory] Player {current_player.name} has won the game!")
            return

        self.current_player_idx = (self.current_player_idx + 1) % len(self.players)

if __name__ == "__main__":
    board = Board(100)
    board.add_snake(14, 4)
    board.add_snake(37, 17)
    board.add_snake(62, 19)
    board.add_snake(96, 56)

    board.add_ladder(3, 38)
    board.add_ladder(9, 31)
    board.add_ladder(40, 59)
    board.add_ladder(75, 95)

    dice = StandardDice(6)
    players = [
        Player("Alice"),
        Player("Bob"),
        Player("Charlie")
    ]

    game = GameManager(board, dice, players)
    print("--- Snake & Ladder (Python) Starting ---")
    turns = 0
    while not game.is_game_over() and turns < 100:
        game.take_turn()
        turns += 1
    print(f"--- Simulation Ended. Total Turns: {turns} ---")
`;

export const content: ProblemContent = {
  slug: "02-snake-and-ladder",
  title: "Snake & Ladder",
  order: 2,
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
              <li><strong>Dynamic Board Config</strong>: The board must accept customizable size and configurable head-to-tail Snakes and base-to-top Ladders.</li>
              <li><strong>Turn-Based Flow</strong>: Support N sequential players managed in a round-robin turn order.</li>
              <li><strong>Modular Dice Control</strong>: Allow rolling M concurrent dice of configurable sides (default single 6-sided die).</li>
              <li><strong>Strict Win Condition</strong>: Win occurs only on exact landing on cell 100. Overshoots are rejected, leaving player position unchanged.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No UI Render Loop</strong>: Outputs status text sequentially via command-line logger.</li>
              <li><strong>No Game Lobby Network Logic</strong>: Run locally within a single synchronous app thread.</li>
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
          <p>Structural layout showing clean encapsulation of state and simulation rules:</p>
          <AsciiDiagram diagram={
            `
Domain Class Diagram & Entity Relationships:
======================================================

  ┌──────────────────────────────────────────────────────┐
  │                     GameManager                      │
  ├──────────────────────────────────────────────────────┤
  │ - board: Board                                       │
  │ - dice: DiceStrategy                                 │
  │ - players: Queue<Player>                             │
  │ - winner: Player                                     │
  └──────────────────────────────────────────────────────┘
   │
   ├──► [has-a] 1 ── owns ──► (1) Board
   ├──► [has-a] 1 ── owns ──► (1) Dice
   └──► [has-a] 1 ── holds ──► (Many) Players

  ┌──────────────────────────────────────────────────────┐
  │                        Board                         │
  ├──────────────────────────────────────────────────────┤
  │ - size: int                                          │
  │ - specialCells: Map<Integer, Integer>                │
  └──────────────────────────────────────────────────────┘
   │
   └──► [has-a] 1 ── maps ──► (Many) Head

  ┌──────────────────────────────────────────────────────┐
  │                        Player                        │
  ├──────────────────────────────────────────────────────┤
  │ - name: String                                       │
  │ - position: int                                      │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                     StandardDice                     │
  ├──────────────────────────────────────────────────────┤
  │ - sides: int                                         │
  │ - random: Random                                     │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] implements DiceStrategy

  ┌──────────────────────────────────────────────────────┐
  │                     DiceStrategy                     │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: StandardDice

`
          } />
          <ul>
            <li><strong>Encapsulated Game State</strong>: <code>Board</code> exposes cell traversal logic but holds no player state. It remains entirely immutable during execution.</li>
            <li><strong>Polymorphic Entities</strong>: Snakes and Ladders are simplified to key-value entries in a <code>specialCells</code> lookup map to minimize class proliferation.</li>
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
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>Dice</code> is only responsible for generating deterministic random values. <code>Board</code> solely controls the structural pathways. <code>GameManager</code> handles the execution loop rules.
            </li>
            <li><strong>Strategy Pattern (Optionally Swappable Dice)</strong>:
              Using a clean abstraction for Dice allows swapping standard rolling logic for loaded dice configurations or rigged testing dice interfaces seamlessly.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Simulation Turn Loop</h3>
          <ol>
            <li>De-queue active <code>Player</code> from top of sequence queue.</li>
            <li>Request a numeric value from the <code>Dice</code>.</li>
            <li>Compute new position: <code>nextPosition = currentPosition + diceValue</code>.</li>
            <li>If <code>nextPosition</code> exceeds board limit:
              <ol type="a">
                <li>Log the overshoot, leave position unchanged, re-queue player, and skip to next turn.</li>
              </ol>
            </li>
            <li>If <code>nextPosition</code> matches a key in <code>Board.specialCells</code>:
              <ol type="a">
                <li>Resolve target location dynamically (slide down snake tail or climb up ladder base).</li>
              </ol>
            </li>
            <li>Check victory: If resolved location matches Board limit, terminate simulation and declare winner.</li>
            <li>Otherwise, re-queue player and proceed.</li>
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
            Because Snake & Ladder is fundamentally a sequential, single-active-actor turn loop, there is no concurrent race condition between players. However, robust design prevents external thread mutation:
          </p>
          <ul>
            <li><strong>Single-Threaded Engine Execution</strong>: Turn state and positions are updated synchronously.</li>
            <li><strong>Immutability of Rules</strong>: Keeping the <code>Board</code> configuration entirely read-only after setup eliminates thread contention when reading snake/ladder cell positions.</li>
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
          <p>Modular clean implementations in all 3 target languages:</p>
          <CodeTabs
            java={javaCode}
            python={pythonCode}
          />
        </div>
      ),
    },
  ],
};
