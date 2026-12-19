import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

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


// Run the demo (directly executable).
runDriver();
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
  quickCard: {
    kind: "lld",
    entities: [
      "GameManager",
      "Board",
      "Player",
      "DiceStrategy",
      "StandardDice",
    ],
    patterns: [
      { pattern: "Strategy", where: "`DiceStrategy` lets `StandardDice` be swapped for a loaded or scripted die so tests are deterministic and the game loop never changes." },
      { pattern: "Single Responsibility", where: "The dice only generates values, `Board` only resolves cell jumps, and `GameManager` only runs the turn loop." },
    ],
    keyIdea: "A snake and a ladder are the same move, a jump to another cell. One `specialCells` map from head or base to destination models both, so `Board.getNextPosition()` is a single lookup and no snake or ladder classes are needed.",
    hazard: "Overshooting the last cell. `GameManager.takeTurn()` rejects a roll past the final cell, leaves the position unchanged and re-queues the player. A win counts only on exact landing, checked after the jump resolves.",
    extensions: [
      "Fewest throws to win: BFS from cell 1 over the six faces, rewriting landings through `specialCells`, in O(N) time.",
      "Scripted or loaded dice for tests as one more `DiceStrategy` implementation.",
      "A teleport power-up added as extra edges in the board graph instead of rewriting the traversal.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "How do you test takeTurn deterministically when the dice is random?",
        answer: "GameManager takes a DiceStrategy in its constructor, so a test passes a scripted implementation that returns a fixed list of values. With that I can assert exact paths, for example a roll that lands on a snake head moves the Player to the tail through Board.getNextPosition. I also script an overshoot, such as a player at 98 rolling 5, and assert the position stays at 98 and the player is re-queued. StandardDice with a seeded Random works only for smoke tests.",
        level: "senior",
      },
      {
        question: "A ladder top lands exactly on a snake head. Does the current code handle it?",
        answer: "No. takeTurn calls Board.getNextPosition once, which does a single map lookup, so the player stops on the ladder top and the snake does not fire. That is a deliberate simple rule but it should be stated. To chain jumps I would loop in getNextPosition while specialCells contains the position. The cost is a cycle risk, so addSnake and addLadder must reject setups that form a loop, otherwise the loop never ends.",
        level: "senior",
      },
      {
        question: "Two entries map to the same cell, or a snake sits on the final cell. What goes wrong?",
        answer: "addSnake and addLadder both call specialCells.put, so a second call silently overwrites the first, and a ladder can replace a snake with no error. A snake head on cell size means the win check in takeTurn can never be reached by that landing, since the player is moved down first. I would validate in Board that the key is not already present and that no jump starts at the last cell, and throw IllegalArgumentException like the existing checks.",
        level: "staff",
      },
      {
        question: "Requirements mention several dice per turn. What changes in the design?",
        answer: "The seam is DiceStrategy. Today StandardDice rolls one die. I would add a CompositeDice that holds several DiceStrategy objects and returns the sum from roll, so GameManager.takeTurn stays untouched. If a rule like another turn on a double is needed, roll returning an int is not enough. Then I would return a small Roll value with total and isDouble, and takeTurn would decide whether to re-queue the Player at the front. That is an API change.",
        level: "staff",
      },
      {
        question: "Players must be able to leave or join mid game, and the game must be shown to a UI. What do you touch?",
        answer: "GameManager keeps players in a LinkedList used as a Queue, so removal of a middle player is O(n) but fine for few players. I would add addPlayer and removePlayer, and keep them off the active turn by only changing the queue between takeTurn calls. For the UI, I would not print from GameManager and Board. I would add an observer interface that receives move, snake, ladder and win events, and the console logger becomes one listener.",
        level: "senior",
      },
      {
        question: "Why is there no thread safety, and what if two clients drive one game over a server?",
        answer: "The game is a single actor loop, so takeTurn mutates the players queue, a Player position and the winner without locks, and the Board is read only after setup. Behind a server, two requests could call takeTurn at once and poll the same player or both set winner. The simplest fix is one lock or a single thread per game around takeTurn, and rejecting a move from a user who is not the head of the queue.",
        level: "staff",
      },
    ],
  },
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
          <p>The diagram spreads the five classes so the single orchestrator at the top and the three collaborators it holds read at a glance. Every field and method shown maps directly to the code blueprint, which keeps the model and the implementation in sync.</p>
          <AsciiDiagram diagram={`
Snake & Ladder  ·  UML Class Diagram
==============================================================================

                                      ┌───────────────────────────┐
                                      │        GameManager        │
                                      ├───────────────────────────┤
                                      │ - board: Board            │
                                      │ - dice: DiceStrategy      │
                                      │ - players: Queue<Player>  │
                                      │ - winner: Player          │
                                      ├───────────────────────────┤
                                      │ + takeTurn(): void        │
                                      │ + isGameOver(): bool      │
                                      │ + getWinner(): Player     │
                                      └─────────────┬─────────────┘
                                                    │
                  ┌─────────────────────────────────┼─────────────────────────────┐
                  │                                 │                             │
                  ▼                                 ▼                             ▼
  ┌───────────────────────────────┐        ┌────────────────┐        ┌─────────────────────────┐
  │             Board             │        │  «interface»   │        │         Player          │
  ├───────────────────────────────┤        │  DiceStrategy  │        ├─────────────────────────┤
  │ - size: int                   │        ├────────────────┤        │ - name: String          │
  │ - specialCells: Map<int,int>  │        │ + roll(): int  │        │ - position: int         │
  ├───────────────────────────────┤        └────────△───────┘        ├─────────────────────────┤
  │ + addSnake(h, t): void        │                 ┊                │ + getPosition(): int    │
  │ + addLadder(s, e): void       │                 ┊                │ + setPosition(p): void  │
  │ + getNextPosition(p): int     │      implements ┊                └─────────────────────────┘
  └───────────────────────────────┘                 ┊
                                          ┌─────────┴─────────┐
                                          │   StandardDice    │
                                          ├───────────────────┤
                                          │ - sides: int      │
                                          │ - random: Random  │
                                          ├───────────────────┤
                                          │ + roll(): int     │
                                          └───────────────────┘

  AHA: a snake and a ladder are the same move, a jump to another cell, so
  one specialCells map (head or base -> destination) models both, and the
  win rule fires only on an EXACT landing on the final cell.

  Legend:   ◆── composition / holds      △── implements
`} />
          <ul>
            <li><strong>Encapsulated game state</strong>: <code>Board</code> exposes cell traversal logic but holds no player state, so it stays effectively read-only once the snakes and ladders are configured.</li>
            <li><strong>Collapsed entities</strong>: snakes and ladders are modelled as key-value entries in one <code>specialCells</code> map rather than separate classes, because a snake is just a jump to a lower cell and a ladder a jump to a higher one.</li>
            <li><strong>Interface seam</strong>: the <code>DiceStrategy</code> interface is the extension point an interviewer probes, since a loaded or scripted die for deterministic tests plugs in without touching the game loop.</li>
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
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility Principle (SRP)</Link></strong>:
              <code>StandardDice</code> is only responsible for producing rolls. <code>Board</code> solely resolves a cell to its snake or ladder destination. <code>GameManager</code> handles the turn loop and detects the winner.
            </li>
            <li><strong>Strategy Pattern (Optionally Swappable Dice)</strong>:
              Using a clean abstraction for Dice allows swapping standard rolling logic for loaded dice configurations or rigged testing dice interfaces seamlessly.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Fewest Dice Throws to Win",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>
            A frequent follow-up asks for the minimum number of dice throws needed to reach the final cell on a given board. Model the board as a graph where every cell has an edge to the six cells reachable by one throw, and a snake or ladder rewrites the landing cell to its destination. Because every throw costs exactly one move, a breadth-first search from cell 1 finds the shortest path in <code>O(N)</code> time and <code>O(N)</code> space for an <code>N</code>-cell board.
          </p>
          <ol>
            <li>Start a BFS queue with cell <code>1</code> at distance <code>0</code> and mark it visited.</li>
            <li>Pop a cell, then for each die face <code>1..6</code> compute the raw landing cell.</li>
            <li>If that cell is a snake head or ladder base, follow <code>specialCells</code> to its destination before enqueuing.</li>
            <li>The first time the search reaches the final cell, its recorded distance is the fewest throws.</li>
            <li>Skip any landing cell beyond the board so an overshoot never enters the queue.</li>
          </ol>
          <p>
            The same graph view answers richer variants. If the interviewer adds &ldquo;which starting board layout is hardest&rdquo;, you reuse the BFS distance as a difficulty score, and if they add a &ldquo;teleport&rdquo; power-up you add extra edges rather than rewriting the traversal.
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
          <p>Modular clean implementations in all three target languages:</p>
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
          <p>Snake and Ladder is the gateway to turn-based game modelling. The same board-plus-game-loop skeleton and the strategy seam for randomness reappear across these problems.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/09-tic-tac-toe" className="content-internal-link">Tic-Tac-Toe</Link> shares the turn loop and win-detection structure on a grid rather than a linear track.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/14-chess-game" className="content-internal-link">Chess Game</Link> extends the board game into move validation and undo via the Command pattern.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/33-deck-of-cards-poker" className="content-internal-link">Deck of Cards / Poker</Link> reuses the randomness seam for shuffling and a rule engine for scoring.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> keeps <code>DiceStrategy</code> swappable for loaded or scripted dice.</li>
          </ul>
          <h3>Core Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">System Design Interview Patterns</Link> frames how to scope and model a small simulation like this under time pressure.</li>
          </ul>
        </div>
      ),
    },
  ],
};
