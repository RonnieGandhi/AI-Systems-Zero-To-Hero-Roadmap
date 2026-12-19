import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Cricbuzz Scoreboard";
export const summary = "Design a real-time cricket scoring system supporting live score updates, multiple subscriber dashboards, dynamic final score projections, and historical ball-by-ball commentary.";
export const category = "Real-time";
export const difficulty = 3;
export const keyFocus = "Observer Pattern, Strategy Pattern, Thread Safety";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

enum OutcomeType {
    RUNS, WICKET, EXTRA_WIDE, EXTRA_NO_BALL, BYE
}

class Delivery {
    private final int over;
    private final int ball;
    private final String bowler;
    private final String batsman;
    private final int runs;
    private final OutcomeType type;
    private final String commentary;

    public Delivery(int over, int ball, String bowler, String batsman, int runs, OutcomeType type, String commentary) {
        this.over = over;
        this.ball = ball;
        this.bowler = bowler;
        this.batsman = batsman;
        this.runs = runs;
        this.type = type;
        this.commentary = commentary;
    }

    public int getOver() { return over; }
    public int getBall() { return ball; }
    public String getBowler() { return bowler; }
    public String getBatsman() { return batsman; }
    public int getRuns() { return runs; }
    public OutcomeType getType() { return type; }
    public String getCommentary() { return commentary; }
}

interface ProjectionStrategy {
    int projectFinalScore(int currentRuns, int ballsBowled, int totalBalls, int wickets);
}

class CurrentRunRateProjector implements ProjectionStrategy {
    @Override
    public int projectFinalScore(int currentRuns, int ballsBowled, int totalBalls, int wickets) {
        if (ballsBowled == 0) return 0;
        double crr = (double) currentRuns / ((double) ballsBowled / 6.0);
        return (int) Math.round(crr * (totalBalls / 6.0));
    }
}

class DefensiveMatchProjector implements ProjectionStrategy {
    @Override
    public int projectFinalScore(int currentRuns, int ballsBowled, int totalBalls, int wickets) {
        int remainingBalls = totalBalls - ballsBowled;
        double remainingOvers = remainingBalls / 6.0;
        int expectedRate = (wickets > 7) ? 4 : (wickets > 4) ? 6 : 8;
        return currentRuns + (int) Math.round(remainingOvers * expectedRate);
    }
}

interface ScoreObserver {
    // sequence is 1, 2, 3 ... per match, so an observer can detect a gap or a repeat.
    void onScoreUpdate(String matchId, long sequence, int runs, int wickets, double overs, int projectedScore, String commentary);
}

class WebDashboardObserver implements ScoreObserver {
    private long lastSequence = 0;
    private boolean inOrder = true;

    @Override
    public void onScoreUpdate(String matchId, long sequence, int runs, int wickets, double overs, int projectedScore, String commentary) {
        if (sequence != lastSequence + 1) {
            inOrder = false;
        }
        lastSequence = sequence;
        System.out.println(String.format("[Web Dashboard] #%d Match: %s | Score: %d/%d (%.1f overs) | Projected Score: %d | Last Action: %s",
                sequence, matchId, runs, wickets, overs, projectedScore, commentary));
    }

    public boolean sawEveryUpdateInOrder() { return inOrder; }
    public long getLastSequence() { return lastSequence; }
}

class FantasySportsObserver implements ScoreObserver {
    @Override
    public void onScoreUpdate(String matchId, long sequence, int runs, int wickets, double overs, int projectedScore, String commentary) {
        System.out.println(String.format("[Fantasy Platform] #%d Syncing points for Match %s. Live score runs: %d", sequence, matchId, runs));
    }
}

class MatchScorecard {
    private final String matchId;
    private final int totalBalls = 300; // 50-over match
    private int totalRuns = 0;
    private int wickets = 0;
    private int ballsBowled = 0;
    private final List<Delivery> deliveries = new ArrayList<>();
    private final List<ScoreObserver> observers = new CopyOnWriteArrayList<>();
    private ProjectionStrategy projectionStrategy;
    private final ReadWriteLock lock = new ReentrantReadWriteLock();
    // Ordered delivery: updates are numbered and queued under the write lock, and one thread at a time drains the queue.
    private final Queue<Update> pending = new ArrayDeque<>();
    private long nextSequence = 0;
    private boolean draining = false;

    private static final class Update {
        final long sequence;
        final int runs;
        final int wickets;
        final double overs;
        final int projected;
        final String commentary;

        Update(long sequence, int runs, int wickets, double overs, int projected, String commentary) {
            this.sequence = sequence;
            this.runs = runs;
            this.wickets = wickets;
            this.overs = overs;
            this.projected = projected;
            this.commentary = commentary;
        }
    }

    public MatchScorecard(String matchId, ProjectionStrategy initialStrategy) {
        this.matchId = matchId;
        this.projectionStrategy = initialStrategy;
    }

    public void addObserver(ScoreObserver obs) {
        observers.add(obs);
    }

    public void removeObserver(ScoreObserver obs) {
        observers.remove(obs);
    }

    public void setProjectionStrategy(ProjectionStrategy strategy) {
        lock.writeLock().lock();
        try {
            this.projectionStrategy = strategy;
        } finally {
            lock.writeLock().unlock();
        }
    }

    public void recordBall(int over, int ball, String bowler, String batsman, int runs, OutcomeType type, String extraCommentary) {
        lock.writeLock().lock();
        try {
            int runsScored = runs;
            if (type == OutcomeType.EXTRA_WIDE || type == OutcomeType.EXTRA_NO_BALL) {
                runsScored += 1;
            }
            if (type == OutcomeType.WICKET) {
                wickets++;
            }
            totalRuns += runsScored;
            if (type != OutcomeType.EXTRA_WIDE && type != OutcomeType.EXTRA_NO_BALL) {
                ballsBowled++;
            }

            String commentary = String.format("Over %d.%d: %s to %s -> %s (Runs: %d)",
                over, ball, bowler, batsman, type, runsScored);
            if (extraCommentary != null && !extraCommentary.isEmpty()) {
                commentary += " | " + extraCommentary;
            }

            Delivery delivery = new Delivery(over, ball, bowler, batsman, runsScored, type, commentary);
            deliveries.add(delivery);

            double overs = (ballsBowled / 6) + ((ballsBowled % 6) / 10.0);
            int projected = projectionStrategy.projectFinalScore(totalRuns, ballsBowled, totalBalls, wickets);

            // The sequence number is taken in the same critical section as the state change,
            // so the queue order is exactly the order in which balls were applied.
            pending.add(new Update(++nextSequence, totalRuns, wickets, overs, projected, commentary));
        } finally {
            lock.writeLock().unlock();
        }
        drainPending();
    }

    // Only one thread drains at a time, so observers see updates in sequence order even
    // when several scorers race. The scorecard lock is never held while an observer runs.
    private void drainPending() {
        lock.writeLock().lock();
        try {
            if (draining) return;
            draining = true;
        } finally {
            lock.writeLock().unlock();
        }
        try {
            while (true) {
                Update update;
                lock.writeLock().lock();
                try {
                    update = pending.poll();
                    if (update == null) {
                        draining = false;
                        return;
                    }
                } finally {
                    lock.writeLock().unlock();
                }
                for (ScoreObserver obs : observers) {
                    obs.onScoreUpdate(matchId, update.sequence, update.runs, update.wickets, update.overs, update.projected, update.commentary);
                }
            }
        } catch (RuntimeException e) {
            lock.writeLock().lock();
            try {
                draining = false;
            } finally {
                lock.writeLock().unlock();
            }
            throw e;
        }
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== Cricbuzz Scoreboard Concurrent Simulation ===");
        MatchScorecard scorecard = new MatchScorecard("IND-vs-AUS-2026", new CurrentRunRateProjector());
        
        WebDashboardObserver dashboard = new WebDashboardObserver();
        ScoreObserver fantasy = new FantasySportsObserver();
        scorecard.addObserver(dashboard);
        scorecard.addObserver(fantasy);

        ExecutorService executor = Executors.newFixedThreadPool(2);

        executor.submit(() -> {
            scorecard.recordBall(1, 1, "Mitchell Starc", "Rohit Sharma", 4, OutcomeType.RUNS, "Stunning drive!");
            scorecard.recordBall(1, 2, "Mitchell Starc", "Rohit Sharma", 0, OutcomeType.WICKET, "Bowled him!");
        });

        executor.submit(() -> {
            try { Thread.sleep(50); } catch (InterruptedException ignored) {}
            scorecard.recordBall(1, 3, "Mitchell Starc", "Virat Kohli", 1, OutcomeType.RUNS, "Quick single");
        });

        executor.shutdown();
        executor.awaitTermination(2, TimeUnit.SECONDS);

        System.out.println("\\n--- Switching Scorecard to Defensive Projection Strategy ---");
        scorecard.setProjectionStrategy(new DefensiveMatchProjector());
        scorecard.recordBall(1, 4, "Mitchell Starc", "Shubman Gill", 6, OutcomeType.RUNS, "Massive pull shot!");

        System.out.println("Dashboard received updates 1.." + dashboard.getLastSequence() + " in order: " + dashboard.sawEveryUpdateInOrder());

        // 116 balls left is 19.33 overs, so the defensive projection rounds 154.67 to 155 and not 152
        System.out.println("Defensive projection with 116 balls left: " + new DefensiveMatchProjector().projectFinalScore(10, 4, 120, 2));
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum OutcomeType {
  RUNS = "RUNS",
  WICKET = "WICKET",
  EXTRA_WIDE = "EXTRA_WIDE",
  EXTRA_NO_BALL = "EXTRA_NO_BALL",
  BYE = "BYE"
}

export class Delivery {
  constructor(
    public readonly over: number,
    public readonly ball: number,
    public readonly bowler: string,
    public readonly batsman: string,
    public readonly runs: number,
    public readonly type: OutcomeType,
    public readonly commentary: string
  ) {}
}

export interface ProjectionStrategy {
  projectFinalScore(currentRuns: number, ballsBowled: number, totalBalls: number, wickets: number): number;
}

export class CurrentRunRateProjector implements ProjectionStrategy {
  public projectFinalScore(currentRuns: number, ballsBowled: number, totalBalls: number, wickets: number): number {
    if (ballsBowled === 0) return 0;
    const crr = currentRuns / (ballsBowled / 6);
    return Math.round(crr * (totalBalls / 6));
  }
}

export class DefensiveMatchProjector implements ProjectionStrategy {
  public projectFinalScore(currentRuns: number, ballsBowled: number, totalBalls: number, wickets: number): number {
    const remainingBalls = totalBalls - ballsBowled;
    const remainingOvers = remainingBalls / 6;
    const expectedRate = wickets > 7 ? 4 : wickets > 4 ? 6 : 8;
    return currentRuns + Math.round(remainingOvers * expectedRate);
  }
}

export interface ScoreObserver {
  // sequence is 1, 2, 3 ... per match, so an observer can detect a gap or a repeat.
  onScoreUpdate(matchId: string, sequence: number, runs: number, wickets: number, overs: number, projectedScore: number, commentary: string): void;
}

export class WebDashboardObserver implements ScoreObserver {
  public lastSequence = 0;
  public inOrder = true;

  public onScoreUpdate(matchId: string, sequence: number, runs: number, wickets: number, overs: number, projectedScore: number, commentary: string): void {
    if (sequence !== this.lastSequence + 1) {
      this.inOrder = false;
    }
    this.lastSequence = sequence;
    console.log(\`[Web Dashboard] #\${sequence} Match \${matchId}: \${runs}/\${wickets} (\${overs.toFixed(1)} overs) | Projected: \${projectedScore} | \${commentary}\`);
  }
}

export class FantasySportsObserver implements ScoreObserver {
  public onScoreUpdate(matchId: string, sequence: number, runs: number, wickets: number, overs: number, projectedScore: number, commentary: string): void {
    console.log(\`[Fantasy Platform] #\${sequence} Live Sync Match \${matchId}: \${runs} runs, \${wickets} wkts. Updating fantasy team points...\`);
  }
}

export class MatchScorecard {
  private totalRuns = 0;
  private wickets = 0;
  private ballsBowled = 0;
  private readonly deliveries: Delivery[] = [];
  private readonly observers: ScoreObserver[] = [];
  private totalBalls = 300;
  // Ordered delivery: updates are numbered and queued as they are applied, and one drain loop publishes them.
  private nextSequence = 0;
  private readonly pending: Array<{ sequence: number; runs: number; wickets: number; overs: number; projected: number; commentary: string }> = [];
  private draining = false;

  constructor(
    public readonly matchId: string,
    private projectionStrategy: ProjectionStrategy
  ) {}

  public addObserver(observer: ScoreObserver): void {
    this.observers.push(observer);
  }

  public removeObserver(observer: ScoreObserver): void {
    const index = this.observers.indexOf(observer);
    if (index > -1) {
      this.observers.splice(index, 1);
    }
  }

  public setProjectionStrategy(strategy: ProjectionStrategy): void {
    this.projectionStrategy = strategy;
  }

  public recordBall(
    over: number,
    ball: number,
    bowler: string,
    batsman: string,
    runs: number,
    type: OutcomeType,
    extraCommentary: string = ""
  ): void {
    let runsScored = runs;
    if (type === OutcomeType.EXTRA_WIDE || type === OutcomeType.EXTRA_NO_BALL) {
      runsScored += 1;
    }
    if (type === OutcomeType.WICKET) {
      this.wickets++;
    }
    this.totalRuns += runsScored;

    if (type !== OutcomeType.EXTRA_WIDE && type !== OutcomeType.EXTRA_NO_BALL) {
      this.ballsBowled++;
    }

    const commentary = \`Over \${over}.\${ball}: \${bowler} to \${batsman} -> \${type} (\${runsScored} runs) \${extraCommentary ? "| " + extraCommentary : ""}\`;
    const delivery = new Delivery(over, ball, bowler, batsman, runsScored, type, commentary);
    this.deliveries.push(delivery);

    const overs = Math.floor(this.ballsBowled / 6) + (this.ballsBowled % 6) / 10;
    const projected = this.projectionStrategy.projectFinalScore(this.totalRuns, this.ballsBowled, this.totalBalls, this.wickets);

    // Capture the snapshot with its sequence number first, then publish it. An observer that calls back
    // into recordBall only appends to the queue, so the remaining observers still get updates in order.
    this.pending.push({ sequence: ++this.nextSequence, runs: this.totalRuns, wickets: this.wickets, overs, projected, commentary });
    this.drainPending();
  }

  private drainPending(): void {
    if (this.draining) return;
    this.draining = true;
    try {
      let update = this.pending.shift();
      while (update !== undefined) {
        const u = update;
        [...this.observers].forEach((obs) => obs.onScoreUpdate(this.matchId, u.sequence, u.runs, u.wickets, u.overs, u.projected, u.commentary));
        update = this.pending.shift();
      }
    } finally {
      this.draining = false;
    }
  }
}

export function runDriver(): void {
  console.log("=== Cricbuzz Scoreboard Simulation ===");
  const scorecard = new MatchScorecard("IND-vs-AUS-2026", new CurrentRunRateProjector());

  const webDashboard = new WebDashboardObserver();
  const fantasyPlatform = new FantasySportsObserver();

  scorecard.addObserver(webDashboard);
  scorecard.addObserver(fantasyPlatform);

  scorecard.recordBall(0, 1, "Mitchell Starc", "Rohit Sharma", 4, OutcomeType.RUNS, "Elegant cover drive for four!");
  scorecard.recordBall(0, 2, "Mitchell Starc", "Rohit Sharma", 0, OutcomeType.WICKET, "Clean bowled! Starc strikes!");
  scorecard.recordBall(0, 3, "Mitchell Starc", "Virat Kohli", 1, OutcomeType.EXTRA_WIDE, "Wide down leg side");
  scorecard.recordBall(0, 3, "Mitchell Starc", "Virat Kohli", 1, OutcomeType.RUNS, "Off the mark with a tuck to leg");

  console.log("\\n--- Switching Projection Strategy to DefensiveMatchProjector ---");
  scorecard.setProjectionStrategy(new DefensiveMatchProjector());
  scorecard.recordBall(0, 4, "Mitchell Starc", "Shubman Gill", 6, OutcomeType.RUNS, "Pulled over deep square leg! Massive six!");

  console.log("Dashboard received updates 1.." + webDashboard.lastSequence + " in order: " + webDashboard.inOrder);

  // 116 balls left is 19.33 overs, so the defensive projection rounds 154.67 to 155 and not 152
  console.log("Defensive projection with 116 balls left: " + new DefensiveMatchProjector().projectFinalScore(10, 4, 120, 2));
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import threading
from collections import deque
from enum import Enum
import math

class OutcomeType(Enum):
    RUNS = "RUNS"
    WICKET = "WICKET"
    EXTRA_WIDE = "EXTRA_WIDE"
    EXTRA_NO_BALL = "EXTRA_NO_BALL"
    BYE = "BYE"

class Delivery:
    def __init__(self, over: int, ball: int, bowler: str, batsman: str, runs: int, outcome_type: OutcomeType, commentary: str):
        self.over = over
        self.ball = ball
        self.bowler = bowler
        self.batsman = batsman
        self.runs = runs
        self.type = outcome_type
        self.commentary = commentary

class ProjectionStrategy:
    def project_final_score(self, current_runs: int, balls_bowled: int, total_balls: int, wickets: int) -> int:
        pass

class CurrentRunRateProjector(ProjectionStrategy):
    def project_final_score(self, current_runs: int, balls_bowled: int, total_balls: int, wickets: int) -> int:
        if balls_bowled == 0:
            return 0
        crr = current_runs / (balls_bowled / 6.0)
        return round(crr * (total_balls / 6.0))

class DefensiveMatchProjector(ProjectionStrategy):
    def project_final_score(self, current_runs: int, balls_bowled: int, total_balls: int, wickets: int) -> int:
        remaining_balls = total_balls - balls_bowled
        remaining_overs = remaining_balls / 6.0
        expected_rate = 4 if wickets > 7 else (6 if wickets > 4 else 8)
        return current_runs + round(remaining_overs * expected_rate)

class ScoreObserver:
    # sequence is 1, 2, 3 ... per match, so an observer can detect a gap or a repeat.
    def on_score_update(self, match_id: str, sequence: int, runs: int, wickets: int, overs: float, projected_score: int, commentary: str):
        pass

class WebDashboardObserver(ScoreObserver):
    def __init__(self):
        self.last_sequence = 0
        self.in_order = True

    def on_score_update(self, match_id: str, sequence: int, runs: int, wickets: int, overs: float, projected_score: int, commentary: str):
        if sequence != self.last_sequence + 1:
            self.in_order = False
        self.last_sequence = sequence
        print(f"[Web Dashboard] #{sequence} Match {match_id}: {runs}/{wickets} ({overs:.1f} overs) | Projected: {projected_score} | {commentary}")

class FantasySportsObserver(ScoreObserver):
    def on_score_update(self, match_id: str, sequence: int, runs: int, wickets: int, overs: float, projected_score: int, commentary: str):
        print(f"[Fantasy Platform] #{sequence} Live Sync Match {match_id}: {runs} runs, {wickets} wkts. Updating fantasy stats.")

class MatchScorecard:
    def __init__(self, match_id: str, projection_strategy: ProjectionStrategy):
        self.match_id = match_id
        self.projection_strategy = projection_strategy
        self.total_runs = 0
        self.wickets = 0
        self.balls_bowled = 0
        self.total_balls = 300
        self.deliveries = []
        self.observers = []
        self._lock = threading.Lock()
        # Ordered delivery: updates are numbered and queued under the lock, and one thread at a time drains the queue.
        self._next_sequence = 0
        self._pending = deque()
        self._draining = False

    def add_observer(self, observer: ScoreObserver):
        with self._lock:
            self.observers.append(observer)

    def remove_observer(self, observer: ScoreObserver):
        with self._lock:
            if observer in self.observers:
                self.observers.remove(observer)

    def set_projection_strategy(self, strategy: ProjectionStrategy):
        with self._lock:
            self.projection_strategy = strategy

    def record_ball(self, over: int, ball: int, bowler: str, batsman: str, runs: int, outcome_type: OutcomeType, extra_commentary: str = ""):
        with self._lock:
            runs_scored = runs
            if outcome_type in (OutcomeType.EXTRA_WIDE, OutcomeType.EXTRA_NO_BALL):
                runs_scored += 1
            if outcome_type == OutcomeType.WICKET:
                self.wickets += 1
            
            self.total_runs += runs_scored
            
            if outcome_type not in (OutcomeType.EXTRA_WIDE, OutcomeType.EXTRA_NO_BALL):
                self.balls_bowled += 1

            commentary = f"Over {over}.{ball}: {bowler} to {batsman} -> {outcome_type.value} ({runs_scored} runs)"
            if extra_commentary:
                commentary += f" | {extra_commentary}"

            delivery = Delivery(over, ball, bowler, batsman, runs_scored, outcome_type, commentary)
            self.deliveries.append(delivery)

            overs = (self.balls_bowled // 6) + (self.balls_bowled % 6) / 10.0
            projected = self.projection_strategy.project_final_score(self.total_runs, self.balls_bowled, self.total_balls, self.wickets)

            # The sequence number is taken in the same critical section as the state change,
            # so the queue order is exactly the order in which balls were applied.
            self._next_sequence += 1
            self._pending.append((self._next_sequence, self.total_runs, self.wickets, overs, projected, commentary))

        self._drain_pending()

    def _drain_pending(self):
        # Only one thread drains at a time, so observers see updates in sequence order even
        # when several scorers race. The scorecard lock is never held while an observer runs.
        with self._lock:
            if self._draining:
                return
            self._draining = True
        try:
            while True:
                with self._lock:
                    if not self._pending:
                        self._draining = False
                        return
                    update = self._pending.popleft()
                    observers_snapshot = list(self.observers)
                sequence, runs, wickets, overs, projected, commentary = update
                for observer in observers_snapshot:
                    observer.on_score_update(self.match_id, sequence, runs, wickets, overs, projected, commentary)
        except BaseException:
            with self._lock:
                self._draining = False
            raise

# Driver Execution
if __name__ == "__main__":
    scorecard = MatchScorecard("IND-vs-AUS-2026", CurrentRunRateProjector())
    web_observer = WebDashboardObserver()
    fantasy_observer = FantasySportsObserver()
    
    scorecard.add_observer(web_observer)
    scorecard.add_observer(fantasy_observer)
    
    scorecard.record_ball(0, 1, "Mitchell Starc", "Rohit Sharma", 4, OutcomeType.RUNS, "Cover drive boundary!")
    scorecard.record_ball(0, 2, "Mitchell Starc", "Rohit Sharma", 0, OutcomeType.WICKET, "Clean bowled!")

    print(f"Dashboard received updates 1..{web_observer.last_sequence} in order: {web_observer.in_order}")

    # 116 balls left is 19.33 overs, so the defensive projection rounds 154.67 to 155 and not 152
    print(f"Defensive projection with 116 balls left: {DefensiveMatchProjector().project_final_score(10, 4, 120, 2)}")
`;

export const content: ProblemContent = {
  slug: "17-cricbuzz-scoreboard",
  quickCard: {
    kind: "lld",
    entities: [
      "MatchScorecard",
      "Delivery",
      "OutcomeType",
      "ScoreObserver",
      "ProjectionStrategy",
      "CurrentRunRateProjector",
      "DefensiveMatchProjector",
      "WebDashboardObserver",
    ],
    patterns: [
      { pattern: "Observer", where: "`MatchScorecard` pushes a full snapshot to every `ScoreObserver`, so dashboards never poll." },
      { pattern: "Strategy", where: "`ProjectionStrategy` swaps `CurrentRunRateProjector` and `DefensiveMatchProjector` at runtime via `setProjectionStrategy`." },
    ],
    keyIdea: "Track runs and legal balls as two independent counters. A wide or no-ball adds a run but is not a legal delivery, so `ballsBowled` stays put and the over count and run rate stay honest.",
    hazard: "Slow observers stalling scorers, and racing scorers delivering out of order. `recordBall` numbers each update under the write lock, and one drain loop delivers the queue in sequence after unlocking.",
    extensions: [
      "Add a bowler and batsman stats observer that aggregates from each `Delivery`.",
      "Give each observer its own queue and thread so one slow dashboard cannot delay the others.",
      "Support a second innings with a target and a required-run-rate projection as a new `ProjectionStrategy`.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Product wants a second innings with a target and a required run rate. What do you touch?",
        answer: "Add a ChaseProjector that implements ProjectionStrategy, and swap it in with setProjectionStrategy when the innings changes. The catch is that the interface only receives runs, balls, total balls and wickets, so the target has to be passed into the ChaseProjector constructor. MatchScorecard also needs an innings reset or a second MatchScorecard per innings, because its counters and the sequence only go up. The failure mode is reusing one scorecard and mixing both innings in deliveries.",
        level: "senior",
      },
      {
        question: "A wide is bowled. Walk through what changes and what does not.",
        answer: "In recordBall, EXTRA_WIDE and EXTRA_NO_BALL add one to runsScored and add it to totalRuns, but ballsBowled is not incremented. So the over count stays put and the current run rate uses legal balls only. The risk is the caller. Over and ball come from the scorer, not from the scorecard, so a wrong ball number in a Delivery commentary is possible even though the counters are right.",
        level: "senior",
      },
      {
        question: "Two scorers call recordBall at once. How do observers still see updates in order?",
        answer: "recordBall takes the write lock, applies the ball, takes the next sequence number and adds an Update to the pending queue, all in one critical section. After unlocking it calls drainPending, where a draining flag lets only one thread publish. So queue order is application order, and WebDashboardObserver sees sequence 1, 2, 3. The cost is that the thread which wins the drain also delivers the other threads updates, so its recordBall call can take longer.",
        level: "senior",
      },
      {
        question: "One observer throws a RuntimeException. What exactly happens in drainPending?",
        answer: "The catch block resets draining to false under the write lock and rethrows. The update being delivered is already polled, so observers registered after the thrower never get that sequence. A WebDashboardObserver placed after it then sees a gap on the next update, and sawEveryUpdateInOrder turns false. Updates still in the queue stay there until the next recordBall drains them. A fix is to wrap each onScoreUpdate call in its own try and catch, log the failure and keep going.",
        level: "staff",
      },
      {
        question: "Millions of fans watch the same match. What breaks first in this design?",
        answer: "The synchronous loop in drainPending. Every observer runs on the draining thread, so one slow dashboard delays all others and the next ball. At this scale each consumer gets its own bounded queue and thread, which is the extension in the quick card, and the scorecard publishes only to a few fan-out gateways. The trade is that observers now lag at different speeds, so each one must use the sequence number to detect gaps and ask for a replay from deliveries.",
        level: "staff",
      },
      {
        question: "How do you test the ordering guarantee without flaky sleeps?",
        answer: "Register a WebDashboardObserver and a test observer that blocks on a latch during sequence 1. Start a second scorer thread, let it call recordBall, then release the latch. Because the second thread sees draining as true and returns, the first thread must deliver sequence 2 after sequence 1, and sawEveryUpdateInOrder must be true. Also test a throwing observer to confirm draining resets. No Thread.sleep is needed because the latch controls the interleaving.",
        level: "staff",
      },
      {
        question: "Why Observer with a pushed snapshot, instead of dashboards polling a getter?",
        answer: "Pushing means each ScoreObserver gets runs, wickets, overs, projection and sequence at the moment of the ball, with no read between two balls that shows a half applied state. Polling would need a getter under the read lock, which the blueprint does not have yet, and every poll costs a lock acquire. The cost of push is coupling to the observer signature, so adding a field means changing every ScoreObserver implementation.",
        level: "senior",
      },
    ],
  },
  title: "Cricbuzz Scoreboard",
  order: 17,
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
              <li><strong>Match Hierarchy Structuring</strong>: Support structured Innings, Overs, and Ball records cleanly.</li>
              <li><strong>Dynamic Score Calculations</strong>: Automatically aggregate totals, wickets, and averages as balls are inputted.</li>
              <li><strong>Decoupled Observer Dashboard updates</strong>: Register and update multiple frontend, notifications, and analytics platforms dynamically.</li>
              <li><strong>Flexible Final Score Projection</strong>: Support multiple strategy-based calculations for forecasting match outcomes.</li>
              <li><strong>Ball Commentary Logs</strong>: Record commentary entries for each delivery.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Intelligent Video Streaming Rendering</strong>: Does not stream media frames or process live video feeds.</li>
              <li><strong>No Ticket Sales / Gate Management</strong>: Strictly handles cricket match stats and commentators scoring inputs.</li>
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
          <p>The scorecard is the single source of truth: it aggregates every delivery, runs a pluggable projection strategy for the forecast, and fans each update out to all registered observers. Projection maths and presentation both sit behind interfaces, so new forecast models and new dashboards slot in without touching the core. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Cricbuzz Scoreboard  ·  UML Class Diagram
========================================================================================================

                                  ┌─────────────────────────────────────────────────────────────────────────────┐
                                  │                               MatchScorecard                                │
                                  ├─────────────────────────────────────────────────────────────────────────────┤
                                  │ - matchId: String                                                           │
                                  │ - totalRuns, wickets: int                                                   │
                                  │ - ballsBowled, totalBalls: int                                              │
                                  │ - deliveries: List<Delivery>                                                │
                                  │ - observers: List<ScoreObserver>                                            │
                                  │ - projectionStrategy: ProjectionStrategy                                    │
                                  │ - lock: ReadWriteLock                                                       │
                                  │ - pending: Queue<Update>                      │
                                  │ - nextSequence: long, draining: boolean       │
                                  ├─────────────────────────────────────────────────────────────────────────────┤
                                  │ + recordBall(over, ball, bowler, batsman, runs, type, note): void  «write»  │
                                  │ + addObserver / removeObserver(o): void                                     │
                                  │ + setProjectionStrategy(s): void                                            │
                                  │ - drainPending(): void  «ordered delivery»                                  │
                                  └──────────────────────────────────────┬──────────────────────────────────────┘
                                                                         │
                 ┌───────────────────────────────────────────────────────┼───────────────────────────────────────────────────────────────────┐
                 │ records                                               │ notifies                                                          │ uses
                 ▼                                                       ▼                                                                   ▼
  ┌────────────────────────────┐        ┌────────────────────────────────────────────────────────────────┐        ┌─────────────────────────────────────────────────────┐
  │        «immutable»         │        │                          «interface»                           │        │                     «interface»                     │
  │          Delivery          │        │                         ScoreObserver                          │        │                 ProjectionStrategy                  │
  ├────────────────────────────┤        ├────────────────────────────────────────────────────────────────┤        ├─────────────────────────────────────────────────────┤
  │ - over, ball: int          │        │ + onScoreUpdate(matchId, runs, wkts, overs, proj, note): void  │        │ + projectFinalScore(runs, balls, total, wkts): int  │
  │ - bowler, batsman: String  │        └───────────────────────────────△────────────────────────────────┘        └──────────────────────△──────────────────────────────┘
  │ - runs: int                │                                        ┊                                                                ┊
  │ - type: OutcomeType        │                                        ┊                                                                ┊
  │ - commentary: String       │                                        ┊                                                                ┊
  └────────────────────────────┘                                        ┊                                                                ┊
                                                                        ┊implements                                                      ┊implements
                                                            ┌───────────┴───────────────┐                                    ┌───────────┴───────────────┐
                                                            ┊                           ┊                                    ┊                           ┊
                                         ┌────────────────────────────┐     ┌────────────────────────────┐     ┌───────────────────────────────┐     ┌───────────────────────────────┐
                                         │    WebDashboardObserver    │     │   FantasySportsObserver    │     │    CurrentRunRateProjector    │     │    DefensiveMatchProjector    │
                                         ├────────────────────────────┤     ├────────────────────────────┤     ├───────────────────────────────┤     ├───────────────────────────────┤
                                         │ + onScoreUpdate(..): void  │     │ + onScoreUpdate(..): void  │     │ + projectFinalScore(..): int  │     │ + projectFinalScore(..): int  │
                                         └────────────────────────────┘     └────────────────────────────┘     └───────────────────────────────┘     └───────────────────────────────┘

  ┌─────────────────────────────┐
  │           «enum»            │
  │         OutcomeType         │
  ├─────────────────────────────┤
  │ RUNS / WICKET / BYE         │
  │ EXTRA_WIDE / EXTRA_NO_BALL  │
  └─────────────────────────────┘

  AHA: a wide/no-ball adds a run but is NOT a legal ball, so runs and ballsBowled
  advance independently. Projection is pluggable: linear run-rate vs collapse-aware.

  Legend:   ◆── owns    ──▶ records/notifies    △── implements interface    ·· uses enum
`} />
          <ul>
            <li><strong>Push-based observers</strong>: <code>MatchScorecard</code> notifies each <code>ScoreObserver</code> with a full snapshot, so dashboards never poll or reach back into the scorecard.</li>
            <li><strong>Swappable forecasts</strong>: <code>ProjectionStrategy</code> isolates the run-rate maths, letting the match switch between aggressive and defensive models at runtime.</li>
            <li><strong>Read-write separation</strong>: the scorecard guards its counters with a read-write lock, so a ball is recorded exclusively and the observers are called only after that lock is released.</li>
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
            <li><strong>Observer Pattern (Scoreboard updates)</strong>:
              Decoupling the scoring engine from live presentation dashboards satisfies OCP, enabling developers to attach new dashboards without modifying core scorecard components.
            </li>
            <li><strong>Strategy Pattern (Dynamic Projections)</strong>:
              Encapsulates scoring projection algorithms (e.g., current run-rate extrapolation vs defensive scenario modeling) into dedicated interchangeable classes.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              Scorecard tracks and aggregates live deliveries; ProjectionStrategy focuses solely on mathematical projection models; Observers process and render live updates.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Delivery Aggregation & Score Projection",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Recording a ball looks trivial but cricket&rsquo;s scoring rules hide a few traps, and the final-score forecast is a small extrapolation problem worth isolating.</p>
          <h3>Legal-Ball Accounting</h3>
          <p>The subtle rule is that a wide or no-ball adds a run but does not consume a legal delivery, so runs and the ball counter advance independently. The aha moment is separating the run tally from the legal-ball tally: total runs always increase, but <code>ballsBowled</code> only increments for legitimate deliveries, which keeps the over count and run rate honest.</p>
          <h3>Projection as a Pluggable Extrapolation</h3>
          <ol>
            <li>Compute the current run rate from runs and legal balls faced.</li>
            <li>The run-rate projector linearly extends that rate across the full innings length.</li>
            <li>The defensive projector instead weights remaining overs by an expected rate that falls as wickets tumble, modelling a collapsing lower order.</li>
          </ol>
          <p>Because each model implements the same contract, the scorecard forecasts a final total without knowing which philosophy produced it, and new models can be added freely.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Ball Score Aggregator Pipeline</h3>
          <ol>
            <li>Scorer inputs details: <code>recordBall(over, ball, bowler, batsman, runs, type, extraCommentary)</code>.</li>
            <li>Acquire the exclusive scorecard write lock. Inside it:
              <ol type="a">
                <li>Add the runs to the total, plus one extra run for a Wide or No Ball, and increment the wickets counter if the outcome is a Wicket.</li>
                <li>Increment <code>ballsBowled</code> only for a legal delivery, which excludes a Wide or No Ball.</li>
                <li>Instantiate the new <code>Delivery</code> object and append it to the delivery history.</li>
                <li>Execute the selected <code>ProjectionStrategy</code> to estimate the final innings score.</li>
                <li>Take the next sequence number and append an update holding the total runs, wickets, overs, projection and commentary to the pending queue. Because this happens inside the lock, queue order is the order in which balls were applied.</li>
              </ol>
            </li>
            <li>Release the write lock.</li>
            <li>Drain the queue. If another thread is already draining, return and let it deliver this update. Otherwise take updates off the queue one at a time and send each to every registered observer along with its sequence number. No scorecard lock is held while observers run, so a slow observer does not block the next ball and an observer that calls back into the scorecard cannot deadlock.</li>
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
            When thousands of users poll scorecards while scorers enter delivery outcomes in real-time, concurrency issues arise:
          </p>
          <ul>
            <li><strong>Read-Write Locks (ReentrantReadWriteLock)</strong>: <code>recordBall()</code> takes the write lock so the runs, wickets, <code>ballsBowled</code>, delivery list, and projection change together. The blueprint has no polling getter yet, so nothing takes the read lock today. A getter for a polling endpoint would take it, letting many pollers read in parallel between balls.</li>
            <li><strong>Ordered Delivery After Unlocking</strong>: Inside the critical section <code>recordBall()</code> takes the next sequence number and appends an update with the total runs, wickets, overs, projection and commentary to a pending queue. It releases the write lock and then calls <code>drainPending()</code>. Only one thread drains at a time, guarded by a <code>draining</code> flag that is checked and cleared under the lock, so a thread that finds a drain in progress simply returns and the active drainer delivers its update. Every observer therefore receives the updates of a match in sequence order, even when scorers race, and a dashboard can check that each sequence number is exactly one more than the last. Observers still run outside the lock, so a slow dashboard cannot stall the next scorer and a dashboard that calls back into the scorecard (for example to switch the projection) cannot deadlock, notably on the non-reentrant Python lock. The costs are that the thread that happens to be draining pays for other scorers' deliveries, so a scorer's call can return before its own update has reached the observers, and one slow observer delays all later updates. If an observer throws, the drainer clears the flag and rethrows, and the remaining updates are delivered by the next call. The TypeScript blueprint has no threads but uses the same queue, which keeps order when an observer calls <code>recordBall</code> from inside a notification.</li>
            <li><strong>Copy-On-Write Observers</strong>: Manage observer registers using safe collection wrappers (<code>CopyOnWriteArrayList</code>) to prevent thread collision during updates. Because the observers run outside the lock, the Python blueprint copies its observer list inside the lock for each delivered update and iterates the copy, and the TypeScript blueprint iterates a copy so an observer that unsubscribes mid-notification skips nobody.</li>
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
          <p>Thread-safe real-time scoring blueprints with observers and pluggable projections in Java, TypeScript, and Python.</p>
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
          <p>A live scoreboard is a textbook publish-and-fan-out system, so it shares its backbone with any design that pushes real-time updates to many subscribers.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/11-pub-sub" className="content-internal-link">Publisher-Subscriber System</Link> generalises the same observer fan-out into a durable message broker.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link> pushes updates to many channels just as the scorecard pushes to many dashboards.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/15-logger-library" className="content-internal-link">Logger Library</Link> fans a single event out to many sinks with the same decoupling.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> drives the live update push to every dashboard.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes the score-projection model interchangeable at runtime.</li>
          </ul>
        </div>
      ),
    },
  ],
};
