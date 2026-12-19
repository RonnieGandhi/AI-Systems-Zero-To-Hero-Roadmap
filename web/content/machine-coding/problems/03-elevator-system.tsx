import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Elevator System";
export const summary = "Design an elevator control system for a building with N floors and M elevators, handling concurrent floor requests and minimizing wait time.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Strategy (Dispatching), Enum State Machine";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

enum Direction { UP, DOWN, IDLE }

class Request {
    private final int targetFloor;
    private final Direction direction;

    public Request(int targetFloor, Direction direction) {
        this.targetFloor = targetFloor;
        this.direction = direction;
    }
    public int getTargetFloor() { return targetFloor; }
    public Direction getDirection() { return direction; }
}

class Elevator {
    private final int id;
    private int currentFloor = 0;
    private Direction direction = Direction.IDLE;
    private final TreeSet<Integer> upRequests = new TreeSet<>();
    private final TreeSet<Integer> downRequests = new TreeSet<>();
    private final Map<Integer, Direction> hallDirections = new HashMap<>();

    public Elevator(int id) {
        this.id = id;
    }

    public int getId() { return id; }
    public synchronized int getCurrentFloor() { return currentFloor; }
    public synchronized Direction getDirection() { return direction; }

    public synchronized void addRequest(int floor) {
        addRequest(floor, Direction.IDLE);
    }

    public synchronized void addRequest(int floor, Direction hall) {
        if (floor > currentFloor) {
            upRequests.add(floor);
            if (hall != Direction.IDLE) hallDirections.put(floor, hall);
            if (direction == Direction.IDLE) {
                direction = Direction.UP;
            }
        } else if (floor < currentFloor) {
            downRequests.add(floor);
            if (hall != Direction.IDLE) hallDirections.put(floor, hall);
            if (direction == Direction.IDLE) {
                direction = Direction.DOWN;
            }
        } else if (direction == Direction.UP) {
            downRequests.add(floor);
            if (hall != Direction.IDLE) hallDirections.put(floor, hall);
            System.out.printf("[Elevator %d] Floor %d is behind the cabin. Queued for the return sweep.\\n", id, floor);
        } else if (direction == Direction.DOWN) {
            upRequests.add(floor);
            if (hall != Direction.IDLE) hallDirections.put(floor, hall);
            System.out.printf("[Elevator %d] Floor %d is behind the cabin. Queued for the return sweep.\\n", id, floor);
        } else {
            System.out.printf("[Elevator %d] Already at floor %d. Doors open.\\n", id, floor);
        }
    }

    private boolean shouldDefer(int floor, Direction travel) {
        Direction hall = hallDirections.get(floor);
        if (hall == null || hall == travel) return false;
        return travel == Direction.UP ? upRequests.higher(floor) != null : downRequests.lower(floor) != null;
    }

    public synchronized void step() {
        if (direction == Direction.UP) {
            if (!upRequests.isEmpty()) {
                currentFloor++;
                System.out.printf("[Elevator %d] Moving UP: reached floor %d\\n", id, currentFloor);
                if (upRequests.contains(currentFloor)) {
                    upRequests.remove(currentFloor);
                    if (shouldDefer(currentFloor, Direction.UP)) {
                        downRequests.add(currentFloor);
                        System.out.printf("[Elevator %d] Skipping floor %d. Hall call goes DOWN, served on the return sweep.\\n", id, currentFloor);
                    } else {
                        hallDirections.remove(currentFloor);
                        System.out.printf("[Elevator %d] STOPPED at floor %d. Doors open/close.\\n", id, currentFloor);
                    }
                }
                if (upRequests.isEmpty()) {
                    direction = downRequests.isEmpty() ? Direction.IDLE : Direction.DOWN;
                }
            } else {
                direction = downRequests.isEmpty() ? Direction.IDLE : Direction.DOWN;
            }
        } else if (direction == Direction.DOWN) {
            if (!downRequests.isEmpty()) {
                currentFloor--;
                System.out.printf("[Elevator %d] Moving DOWN: reached floor %d\\n", id, currentFloor);
                if (downRequests.contains(currentFloor)) {
                    downRequests.remove(currentFloor);
                    if (shouldDefer(currentFloor, Direction.DOWN)) {
                        upRequests.add(currentFloor);
                        System.out.printf("[Elevator %d] Skipping floor %d. Hall call goes UP, served on the return sweep.\\n", id, currentFloor);
                    } else {
                        hallDirections.remove(currentFloor);
                        System.out.printf("[Elevator %d] STOPPED at floor %d. Doors open/close.\\n", id, currentFloor);
                    }
                }
                if (downRequests.isEmpty()) {
                    direction = upRequests.isEmpty() ? Direction.IDLE : Direction.UP;
                }
            } else {
                direction = upRequests.isEmpty() ? Direction.IDLE : Direction.UP;
            }
        }
    }

    public synchronized boolean hasRequests() {
        return !upRequests.isEmpty() || !downRequests.isEmpty();
    }
}

interface DispatchStrategy {
    Elevator selectElevator(List<Elevator> elevators, Request request);
}

class OptimalDispatchStrategy implements DispatchStrategy {
    @Override
    public Elevator selectElevator(List<Elevator> elevators, Request request) {
        Elevator best = null;
        int minCost = Integer.MAX_VALUE;

        for (Elevator e : elevators) {
            int cost = calculateCost(e, request);
            if (cost < minCost) {
                minCost = cost;
                best = e;
            }
        }
        return best != null ? best : elevators.get(0);
    }

    private int calculateCost(Elevator e, Request r) {
        int currentFloor = e.getCurrentFloor();
        Direction dir = e.getDirection();
        int target = r.getTargetFloor();

        if (dir == Direction.IDLE) {
            return Math.abs(currentFloor - target);
        } else if (dir == Direction.UP && target >= currentFloor && r.getDirection() == Direction.UP) {
            return target - currentFloor;
        } else if (dir == Direction.DOWN && target <= currentFloor && r.getDirection() == Direction.DOWN) {
            return currentFloor - target;
        } else {
            return Math.abs(currentFloor - target) + 100;
        }
    }
}

class ElevatorController {
    private final List<Elevator> elevators;
    private final DispatchStrategy strategy;

    public ElevatorController(int elevatorCount, DispatchStrategy strategy) {
        this.elevators = new CopyOnWriteArrayList<>();
        for (int i = 1; i <= elevatorCount; i++) {
            elevators.add(new Elevator(i));
        }
        this.strategy = strategy;
    }

    public void requestElevator(int floor, Direction direction) {
        Request req = new Request(floor, direction);
        Elevator selected = strategy.selectElevator(elevators, req);
        System.out.printf("[Controller] Dispatched Elevator %d to floor %d (%s)\\n", selected.getId(), floor, direction);
        selected.addRequest(floor, direction);
    }

    public void step() {
        for (Elevator e : elevators) {
            e.step();
        }
    }

    public boolean hasActiveRequests() {
        for (Elevator e : elevators) {
            if (e.hasRequests()) return true;
        }
        return false;
    }

    public List<Elevator> getElevators() { return elevators; }
}

public class Main {
    public static void main(String[] args) {
        ElevatorController controller = new ElevatorController(2, new OptimalDispatchStrategy());
        controller.requestElevator(3, Direction.UP);
        controller.requestElevator(7, Direction.DOWN);

        int ticks = 0;
        while (controller.hasActiveRequests() && ticks < 15) {
            System.out.printf("--- Tick %d ---\\n", ++ticks);
            controller.step();
        }

        ElevatorController single = new ElevatorController(1, new OptimalDispatchStrategy());
        single.requestElevator(4, Direction.DOWN);
        single.requestElevator(6, Direction.UP);
        ticks = 0;
        while (single.hasActiveRequests() && ticks < 15) {
            System.out.printf("--- Hall direction tick %d ---\\n", ++ticks);
            single.step();
        }

        ElevatorController same = new ElevatorController(1, new OptimalDispatchStrategy());
        same.requestElevator(3, Direction.UP);
        same.step();
        same.step();
        same.requestElevator(2, Direction.DOWN);
        ticks = 0;
        while (same.hasActiveRequests() && ticks < 15) {
            System.out.printf("--- Same floor tick %d ---\\n", ++ticks);
            same.step();
        }
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum Direction { UP = "UP", DOWN = "DOWN", IDLE = "IDLE" }

export class Request {
  constructor(public readonly targetFloor: number, public readonly direction: Direction) {}
}

export class Elevator {
  private readonly upRequests = new Set<number>();
  private readonly downRequests = new Set<number>();
  private readonly hallDirections = new Map<number, Direction>();

  constructor(
    public readonly id: number,
    public currentFloor: number = 0,
    public direction: Direction = Direction.IDLE
  ) {}

  public addRequest(floor: number, hall: Direction = Direction.IDLE): void {
    const moving = this.direction !== Direction.IDLE;
    if (floor === this.currentFloor && !moving) {
      console.log(\`[Elevator \${this.id}] Already at floor \${floor}. Doors open.\`);
      return;
    }
    if (hall !== Direction.IDLE) this.hallDirections.set(floor, hall);
    if (floor > this.currentFloor) {
      this.upRequests.add(floor);
      if (this.direction === Direction.IDLE) {
        this.direction = Direction.UP;
      }
    } else if (floor < this.currentFloor) {
      this.downRequests.add(floor);
      if (this.direction === Direction.IDLE) {
        this.direction = Direction.DOWN;
      }
    } else {
      (this.direction === Direction.UP ? this.downRequests : this.upRequests).add(floor);
      console.log(\`[Elevator \${this.id}] Floor \${floor} is behind the cabin. Queued for the return sweep.\`);
    }
  }

  private shouldDefer(floor: number, travel: Direction): boolean {
    const hall = this.hallDirections.get(floor);
    if (hall === undefined || hall === travel) return false;
    const ahead = travel === Direction.UP ? this.upRequests : this.downRequests;
    return [...ahead].some(f => (travel === Direction.UP ? f > floor : f < floor));
  }

  public step(): void {
    if (this.direction === Direction.UP) {
      if (this.upRequests.size > 0) {
        this.currentFloor++;
        console.log(\`[Elevator \${this.id}] Moving UP: reached floor \${this.currentFloor}\`);
        if (this.upRequests.has(this.currentFloor)) {
          this.upRequests.delete(this.currentFloor);
          if (this.shouldDefer(this.currentFloor, Direction.UP)) {
            this.downRequests.add(this.currentFloor);
            console.log(\`[Elevator \${this.id}] Skipping floor \${this.currentFloor}. Hall call goes DOWN, served on the return sweep.\`);
          } else {
            this.hallDirections.delete(this.currentFloor);
            console.log(\`[Elevator \${this.id}] STOPPED at floor \${this.currentFloor}. Doors open/close.\`);
          }
        }
        if (this.upRequests.size === 0) {
          this.direction = this.downRequests.size > 0 ? Direction.DOWN : Direction.IDLE;
        }
      } else {
        this.direction = this.downRequests.size > 0 ? Direction.DOWN : Direction.IDLE;
      }
    } else if (this.direction === Direction.DOWN) {
      if (this.downRequests.size > 0) {
        this.currentFloor--;
        console.log(\`[Elevator \${this.id}] Moving DOWN: reached floor \${this.currentFloor}\`);
        if (this.downRequests.has(this.currentFloor)) {
          this.downRequests.delete(this.currentFloor);
          if (this.shouldDefer(this.currentFloor, Direction.DOWN)) {
            this.upRequests.add(this.currentFloor);
            console.log(\`[Elevator \${this.id}] Skipping floor \${this.currentFloor}. Hall call goes UP, served on the return sweep.\`);
          } else {
            this.hallDirections.delete(this.currentFloor);
            console.log(\`[Elevator \${this.id}] STOPPED at floor \${this.currentFloor}. Doors open/close.\`);
          }
        }
        if (this.downRequests.size === 0) {
          this.direction = this.upRequests.size > 0 ? Direction.UP : Direction.IDLE;
        }
      } else {
        this.direction = this.upRequests.size > 0 ? Direction.UP : Direction.IDLE;
      }
    }
  }

  public hasRequests(): boolean {
    return this.upRequests.size > 0 || this.downRequests.size > 0;
  }
}

export interface DispatchStrategy {
  selectElevator(elevators: Elevator[], request: Request): Elevator;
}

export class OptimalDispatchStrategy implements DispatchStrategy {
  selectElevator(elevators: Elevator[], request: Request): Elevator {
    let best: Elevator | null = null;
    let minCost = Infinity;

    for (const e of elevators) {
      const cost = this.calculateCost(e, request);
      if (cost < minCost) {
        minCost = cost;
        best = e;
      }
    }
    return best ?? elevators[0];
  }

  private calculateCost(e: Elevator, r: Request): number {
    const dist = Math.abs(e.currentFloor - r.targetFloor);
    if (e.direction === Direction.IDLE) {
      return dist;
    } else if (e.direction === Direction.UP && r.targetFloor >= e.currentFloor && r.direction === Direction.UP) {
      return dist;
    } else if (e.direction === Direction.DOWN && r.targetFloor <= e.currentFloor && r.direction === Direction.DOWN) {
      return dist;
    } else {
      return dist + 100;
    }
  }
}

export class ElevatorController {
  private readonly elevators: Elevator[] = [];

  constructor(elevatorCount: number, private readonly strategy: DispatchStrategy) {
    for (let i = 1; i <= elevatorCount; i++) {
      this.elevators.push(new Elevator(i));
    }
  }

  public requestElevator(floor: number, direction: Direction): void {
    const req = new Request(floor, direction);
    const selected = this.strategy.selectElevator(this.elevators, req);
    console.log(\`[Controller] Dispatched Elevator \${selected.id} to floor \${floor} (\${direction})\`);
    selected.addRequest(floor, direction);
  }

  public stepAll(): void {
    this.elevators.forEach(e => e.step());
  }

  public hasActiveRequests(): boolean {
    return this.elevators.some(e => e.hasRequests());
  }
}

function runDriver() {
  const controller = new ElevatorController(2, new OptimalDispatchStrategy());
  controller.requestElevator(3, Direction.UP);
  controller.requestElevator(7, Direction.DOWN);

  let ticks = 0;
  while (controller.hasActiveRequests() && ticks < 15) {
    ticks++;
    console.log(\`--- Tick \${ticks} ---\`);
    controller.stepAll();
  }

  const single = new ElevatorController(1, new OptimalDispatchStrategy());
  single.requestElevator(4, Direction.DOWN);
  single.requestElevator(6, Direction.UP);
  ticks = 0;
  while (single.hasActiveRequests() && ticks < 15) {
    ticks++;
    console.log(\`--- Hall direction tick \${ticks} ---\`);
    single.stepAll();
  }

  const same = new ElevatorController(1, new OptimalDispatchStrategy());
  same.requestElevator(3, Direction.UP);
  same.stepAll();
  same.stepAll();
  same.requestElevator(2, Direction.DOWN);
  ticks = 0;
  while (same.hasActiveRequests() && ticks < 15) {
    ticks++;
    console.log(\`--- Same floor tick \${ticks} ---\`);
    same.stepAll();
  }
}
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
from enum import Enum
from abc import ABC, abstractmethod
from threading import Lock

class Direction(Enum):
    UP = 1
    DOWN = 2
    IDLE = 3

class Request:
    def __init__(self, target_floor: int, direction: Direction):
        self.target_floor = target_floor
        self.direction = direction

class Elevator:
    def __init__(self, elevator_id: int):
        self.id = elevator_id
        self.current_floor = 0
        self.direction = Direction.IDLE
        self.up_requests = set()
        self.down_requests = set()
        self.hall_directions = {}
        self._lock = Lock()

    def add_request(self, floor: int, hall: Direction = Direction.IDLE):
        with self._lock:
            if floor == self.current_floor and self.direction == Direction.IDLE:
                print(f"[Elevator {self.id}] Already at floor {floor}. Doors open.")
                return
            if hall != Direction.IDLE:
                self.hall_directions[floor] = hall
            if floor > self.current_floor:
                self.up_requests.add(floor)
                if self.direction == Direction.IDLE:
                    self.direction = Direction.UP
            elif floor < self.current_floor:
                self.down_requests.add(floor)
                if self.direction == Direction.IDLE:
                    self.direction = Direction.DOWN
            else:
                (self.down_requests if self.direction == Direction.UP else self.up_requests).add(floor)
                print(f"[Elevator {self.id}] Floor {floor} is behind the cabin. Queued for the return sweep.")

    def _should_defer(self, floor: int, travel: Direction) -> bool:
        hall = self.hall_directions.get(floor)
        if hall is None or hall == travel:
            return False
        if travel == Direction.UP:
            return any(f > floor for f in self.up_requests)
        return any(f < floor for f in self.down_requests)

    def step(self):
        with self._lock:
            if self.direction == Direction.UP:
                if self.up_requests:
                    self.current_floor += 1
                    print(f"[Elevator {self.id}] Moving UP: reached floor {self.current_floor}")
                    if self.current_floor in self.up_requests:
                        self.up_requests.remove(self.current_floor)
                        if self._should_defer(self.current_floor, Direction.UP):
                            self.down_requests.add(self.current_floor)
                            print(f"[Elevator {self.id}] Skipping floor {self.current_floor}. Hall call goes DOWN, served on the return sweep.")
                        else:
                            self.hall_directions.pop(self.current_floor, None)
                            print(f"[Elevator {self.id}] STOPPED at floor {self.current_floor}. Doors open/close.")
                    if not self.up_requests:
                        self.direction = Direction.DOWN if self.down_requests else Direction.IDLE
                else:
                    self.direction = Direction.DOWN if self.down_requests else Direction.IDLE
            elif self.direction == Direction.DOWN:
                if self.down_requests:
                    self.current_floor -= 1
                    print(f"[Elevator {self.id}] Moving DOWN: reached floor {self.current_floor}")
                    if self.current_floor in self.down_requests:
                        self.down_requests.remove(self.current_floor)
                        if self._should_defer(self.current_floor, Direction.DOWN):
                            self.up_requests.add(self.current_floor)
                            print(f"[Elevator {self.id}] Skipping floor {self.current_floor}. Hall call goes UP, served on the return sweep.")
                        else:
                            self.hall_directions.pop(self.current_floor, None)
                            print(f"[Elevator {self.id}] STOPPED at floor {self.current_floor}. Doors open/close.")
                    if not self.down_requests:
                        self.direction = Direction.UP if self.up_requests else Direction.IDLE
                else:
                    self.direction = Direction.UP if self.up_requests else Direction.IDLE

    def has_requests(self) -> bool:
        with self._lock:
            return bool(self.up_requests or self.down_requests)

class DispatchStrategy(ABC):
    @abstractmethod
    def select_elevator(self, elevators: list[Elevator], request: Request) -> Elevator:
        pass

class OptimalDispatchStrategy(DispatchStrategy):
    def select_elevator(self, elevators: list[Elevator], request: Request) -> Elevator:
        best = None
        min_cost = float('inf')
        for e in elevators:
            cost = self._calculate_cost(e, request)
            if cost < min_cost:
                min_cost = cost
                best = e
        return best if best else elevators[0]

    def _calculate_cost(self, e: Elevator, r: Request) -> int:
        dist = abs(e.current_floor - r.target_floor)
        if e.direction == Direction.IDLE:
            return dist
        elif e.direction == Direction.UP and r.target_floor >= e.current_floor and r.direction == Direction.UP:
            return dist
        elif e.direction == Direction.DOWN and r.target_floor <= e.current_floor and r.direction == Direction.DOWN:
            return dist
        else:
            return dist + 100

class ElevatorController:
    def __init__(self, elevator_count: int, strategy: DispatchStrategy):
        self.elevators = [Elevator(i) for i in range(1, elevator_count + 1)]
        self.strategy = strategy

    def request_elevator(self, floor: int, direction: Direction):
        req = Request(floor, direction)
        selected = self.strategy.select_elevator(self.elevators, req)
        print(f"[Controller] Dispatched Elevator {selected.id} to floor {floor} ({direction.name})")
        selected.add_request(floor, direction)

    def step_all(self):
        for e in self.elevators:
            e.step()

    def has_active_requests(self) -> bool:
        return any(e.has_requests() for e in self.elevators)

if __name__ == "__main__":
    controller = ElevatorController(2, OptimalDispatchStrategy())
    controller.request_elevator(3, Direction.UP)
    controller.request_elevator(7, Direction.DOWN)

    ticks = 0
    while controller.has_active_requests() and ticks < 15:
        ticks += 1
        print(f"--- Tick {ticks} ---")
        controller.step_all()

    single = ElevatorController(1, OptimalDispatchStrategy())
    single.request_elevator(4, Direction.DOWN)
    single.request_elevator(6, Direction.UP)
    ticks = 0
    while single.has_active_requests() and ticks < 15:
        ticks += 1
        print(f"--- Hall direction tick {ticks} ---")
        single.step_all()

    same = ElevatorController(1, OptimalDispatchStrategy())
    same.request_elevator(3, Direction.UP)
    same.step_all()
    same.step_all()
    same.request_elevator(2, Direction.DOWN)
    ticks = 0
    while same.has_active_requests() and ticks < 15:
        ticks += 1
        print(f"--- Same floor tick {ticks} ---")
        same.step_all()
`;

export const content: ProblemContent = {
  slug: "03-elevator-system",
  quickCard: {
    kind: "lld",
    entities: [
      "ElevatorController",
      "Elevator",
      "Request",
      "Direction",
      "DispatchStrategy",
      "OptimalDispatchStrategy",
    ],
    patterns: [
      { pattern: "Strategy", where: "`DispatchStrategy` hides how a cabin is chosen, and `OptimalDispatchStrategy` is the shipped cost-based rule." },
      { pattern: "Open Closed", where: "`ElevatorController` receives its strategy in the constructor, so a new dispatch policy is a new class and the controller is untouched." },
    ],
    keyIdea: "Each `Elevator` sweeps one direction fully (SCAN) using two sorted sets, `upRequests` and `downRequests`. The controller picks a cabin by cost score, so an on-the-way cabin beats an idle but far one or one heading the wrong way.",
    hazard: "Concurrent hall calls inserting into one cabin's sorted sets while it steps. `Elevator.addRequest()` and `step()` are synchronized per cabin, so an insert and a sweep step never interleave.",
    extensions: [
      "Load balancing or express zones by changing only the cost rule in a new `DispatchStrategy`.",
      "Out-of-service cabin: a new state that `selectElevator()` skips when scoring candidates.",
      "Priority or fire-mode requests as a new `Request` field that the cost function weighs.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Two hall calls arrive at the same instant. Can both pick the same cabin and does that break anything?",
        answer: "Yes they can. ElevatorController.requestElevator() calls strategy.selectElevator() and then selected.addRequest() as two separate steps, and the lock lives only inside each Elevator. Two threads can score the same idle cabin and both queue onto it while another cabin sits free. No state is corrupted because addRequest() is synchronized, so the cost is a worse choice, not a crash. To fix it I would hold a controller lock across select and add.",
        level: "senior",
      },
      {
        question: "Add an out-of-service cabin for maintenance. Which classes change?",
        answer: "I would add a MAINTENANCE value to Direction or, better, a small status field on Elevator, and expose isAvailable(). Then OptimalDispatchStrategy.selectElevator() skips unavailable cabins before calling calculateCost(). ElevatorController stays untouched, which is the point of the strategy seam. The failure mode is the fallback best != null ? best : elevators.get(0), which could return a dead cabin if all are down, so it must throw instead.",
        level: "senior",
      },
      {
        question: "Why is the dispatch penalty a magic 100, and what breaks in a 150 floor building?",
        answer: "The 100 in calculateCost() only works while real distance stays below 100. In a tall building a wrong-direction cabin at distance 5 scores 105 and a same-direction cabin 120 floors away scores 120, so the wrong-way cabin wins. The cost rule then lies. I would make the penalty a constructor value derived from the floor count, or return a two part key of (onTheWay, distance) compared in order.",
        level: "senior",
      },
      {
        question: "How do you test the reversal path deterministically?",
        answer: "The design has no clock, since the controller is driven by explicit step() calls. That already makes it deterministic. I would build ElevatorController with one cabin and a fake DispatchStrategy that always returns it, call requestElevator(5, UP) and requestElevator(2, DOWN), then step and assert currentFloor and getDirection() each tick. The key asserts are that the cabin finishes upRequests first and flips to DOWN only when that set empties.",
        level: "senior",
      },
      {
        question: "A cabin is moving UP and a passenger above it presses a DOWN hall call. What happens now?",
        answer: "Elevator.addRequest(floor, hall) stores the hall direction per floor in hallDirections. When the up sweep reaches that floor and shouldDefer() sees more stops above, the cabin skips it and moves the floor into downRequests, so the passenger boards on the way down. If it is the highest stop the cabin stops and turns. What remains is that a deferred stop can be passed twice, so a cabin full of such calls does extra travel.",
        level: "staff",
      },
      {
        question: "Why not make Elevator a State Pattern with an IdleState, MovingUpState and DoorsOpenState?",
        answer: "Right now Elevator.step() has three branches on one Direction enum and no door timing, so state classes would add files without removing logic. The enum is the cheaper fit. I would switch once real states arrive, such as doors open for N ticks, maintenance, or fire recall. Then step() would grow nested ifs on direction plus a door flag, and each state class could own its own transition. The cost is more indirection to read.",
        level: "staff",
      },
      {
        question: "The building grows to 40 cabins in banks, with hall calls arriving from a separate service. What breaks first?",
        answer: "Scoring every cabin on each call is a linear scan and each calculateCost() takes two cabin locks through getCurrentFloor() and getDirection(), which can read a floor and a direction from different instants. I would score from a snapshot per cabin and split cabins into banks, with one ElevatorController per bank behind a router. If calls cross a process boundary, the select then add race grows, so the bank owner must serialize assignments.",
        level: "staff",
      },
      {
        question: "What happens to a request for the floor a cabin is already standing on while it is moving?",
        answer: "In Elevator.addRequest() an IDLE cabin just prints Doors open. A moving cabin has already left that floor, so with currentFloor 4 and direction UP the call goes into downRequests and is served on the return sweep. Nothing is dropped. The remaining gap is that the passenger waits a full up sweep plus the way back, and a door open state with a dwell time would let a cabin that is still at the floor take the call at once.",
        level: "staff",
      },
    ],
  },
  title: "Elevator System",
  order: 3,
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
              <li><strong>N Floors & M Elevators</strong>: Support customizable scale, controlling multiple distinct elevator cabins traversing standard floor heights.</li>
              <li><strong>Dual-Request Ingestion</strong>: Process external hall calls (floor + direction button pressed outside) and internal cabin calls (target floor button pressed inside).</li>
              <li><strong>Minimized Wait Times</strong>: Swappable dispatch strategies to minimize elevator distance and passenger wait cycles.</li>
              <li><strong>Dynamic Stop Sorting (SCAN)</strong>: Cabins should process floors efficiently on their path (e.g. stopping for floor 3 when moving from 0 to 5) before switching direction.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Weight Sensors / Hardware Alarms</strong>: Omit physical cabin components (brakes, cable tension, overload warning lights).</li>
              <li><strong>No Interactive Floor Displays</strong>: UI feedback is aggregated as status prints in the controller event tick loop.</li>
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
          <p>The controller sits at the top and fans out to the cabin, the pluggable dispatch strategy, and the request value object. Each field and method below mirrors the code blueprint, so the model and the implementation stay in sync.</p>
          <AsciiDiagram diagram={`
Elevator System  ·  UML Class Diagram
====================================================================================

                                               ┌──────────────────────────────────┐
                                               │        ElevatorController        │
                                               ├──────────────────────────────────┤
                                               │ - elevators: List<Elevator>      │
                                               │ - strategy: DispatchStrategy     │
                                               ├──────────────────────────────────┤
                                               │ + requestElevator(f, dir): void  │
                                               │ + step(): void                   │
                                               │ + hasActiveRequests(): bool      │
                                               └─────────────────┬────────────────┘
                                                                 │
                   ┌─────────────────────────────────────────────┼─────────────────────────────────────────┐
                   │                                             │                                         │
                   ▼                                             ▼                                         ▼
  ┌────────────────────────────────┐          ┌────────────────────────────────────┐          ┌─────────────────────────┐
  │            Elevator            │          │            «interface»             │          │         Request         │
  ├────────────────────────────────┤          │          DispatchStrategy          │          ├─────────────────────────┤
  │ - id: int                      │          ├────────────────────────────────────┤          │ - targetFloor: int      │
  │ - currentFloor: int            │          │ + selectElevator(es, r): Elevator  │          │ - direction: Direction  │
  │ - direction: Direction         │          └─────────────────△──────────────────┘          └─────────────────────────┘
  │ - upRequests: TreeSet<int>     │                            ┊
  │ - downRequests: TreeSet<int>   │                            ┊
  │ - hallDirections: Map<int,Dir> │                            ┊
  ├────────────────────────────────┤               implements   ┊
  │ + addRequest(f, hall): «sync»  │                            ┊
  │ + step(): void  «sync»         │                            ┊
  │ + hasRequests(): bool          │                            ┊
  │ - shouldDefer(f, travel): bool │                            ┊
  └────────────────────────────────┘                            ┊
                                              ┌─────────────────┴──────────────────┐                 ┌───────────┐
                                              │      OptimalDispatchStrategy       │                 │  «enum»   │
                                              ├────────────────────────────────────┤                 │ Direction │
                                              │ + selectElevator(es, r): Elevator  │                 ├───────────┤
                                              │ - calculateCost(e, r): int         │                 │ UP        │
                                              └────────────────────────────────────┘                 │ DOWN      │
                                                                                                     │ IDLE      │
                                                                                                     └───────────┘

  AHA: each cabin sweeps one direction fully (SCAN) using two sorted sets,
  and the controller dispatches by a cost score so an on-the-way cabin wins
  over an idle-but-far or wrong-direction cabin.

  Legend:   ◆── composition / controls    ┄▶ uses (strategy)    △── implements

  Direction «enum» is referenced by both Elevator (travel) and Request (hall-call intent).
`} />
          <ul>
            <li><strong>Encapsulated state machine</strong>: each <code>Elevator</code> owns its direction and its two sorted request sets, so the SCAN logic reads and mutates one cabin&rsquo;s state behind a lock.</li>
            <li><strong>Strategy seam</strong>: the <code>DispatchStrategy</code> interface lets the controller be built with a different cabin selection rule, such as Nearest-Idle or FCFS, without edits to cabin code.</li>
            <li><strong>Shared direction enum</strong>: both <code>Elevator</code> and <code>Request</code> depend on <code>Direction</code>, which keeps hall-call intent and cabin travel direction in the same vocabulary.</li>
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
            <li><strong>Enum-Driven State Machine (Elevator Operations)</strong>:
              Each cabin keeps its mode in the <code>Direction</code> enum (UP, DOWN, IDLE), and <code>step()</code> branches on it to decide whether to keep moving, reverse or go idle. This is a small state machine in plain branches and not the State Pattern, because there are no state classes and the blueprint has no door or maintenance states. Those would be the reason to promote it to the State Pattern.
            </li>
            <li><strong>Strategy Pattern (Request Dispatching)</strong>:
              The dispatch rule sits behind the single <code>DispatchStrategy</code> interface, which makes the allocation logic pluggable. The blueprint ships one implementation, <code>OptimalDispatchStrategy</code>, which scores every cabin by cost, and Nearest-Idle or FCFS would each be a new class.
            </li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/openclosed" className="content-internal-link">Open Closed Principle (OCP)</Link> (Dispatch Policy)</strong>:
              <code>ElevatorController</code> receives a <code>DispatchStrategy</code> in its constructor, so choosing a different cabin policy means passing in a new class and never editing the controller or the cabin code.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: SCAN Scheduling & Dispatch Cost",
      icon: "∑",
      content: (
        <div className="stack-md">
          <h3>Cabin movement: the SCAN (elevator) algorithm</h3>
          <p>
            Each cabin keeps two sorted sets, one for floors above the current position and one for floors below. The cabin sweeps all the way in its current direction, stopping at every requested floor in order, and only reverses when nothing remains ahead. This is the classic SCAN, or LOOK, disk-scheduling idea applied to floors, and it beats first-come-first-served because it serves everything on the path before turning around, which lowers average wait time.
          </p>
          <ol>
            <li>While moving up, pop the smallest floor from <code>upRequests</code> that is at or above the current floor and stop there.</li>
            <li>When <code>upRequests</code> empties, switch to <code>downRequests</code> if any remain, otherwise go idle.</li>
            <li>A new request simply drops into the matching set, so it is picked up automatically on the current or next sweep. A call for the floor the cabin has just left goes to the opposite set for the return sweep.</li>
            <li>A hall call whose direction opposes the sweep is skipped when more stops lie ahead, and moves to the opposite set so the passenger boards while the cabin travels their way.</li>
          </ol>
          <h3>Cabin selection: the dispatch cost function</h3>
          <p>
            When a hall call arrives, the controller scores every cabin and picks the cheapest. An idle cabin costs the raw floor distance. A cabin already heading toward the caller in the same direction also costs the plain distance, because the stop is on its way. A cabin moving the wrong way, or past the caller, is penalised with a large constant so it is chosen only when nothing better exists.
          </p>
          <ul>
            <li><strong>Idle cabin</strong>: <code>cost = abs(currentFloor - targetFloor)</code>.</li>
            <li><strong>Same-direction and on the path</strong>: <code>cost = distance</code>.</li>
            <li><strong>Opposite direction or already passed</strong>: <code>cost = distance + PENALTY</code>.</li>
          </ul>
          <p>
            Swapping this scoring function is exactly what the strategy seam enables, so a variant that balances load across cabins or favours express zones changes only the cost rule rather than the cabin or controller code.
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
          <h3>1. Hall Request Entry Workflow</h3>
          <ol>
            <li>Passenger presses UP on Floor 3.</li>
            <li>An external <code>Request</code> is generated and pushed to <code>ElevatorController</code>.</li>
            <li>Controller triggers <code>DispatchStrategy.selectElevator()</code> to resolve the optimal cabin.</li>
            <li>The selected <code>Elevator</code> cabin appends Floor 3 to its internal sorted requests pool and remembers the hall direction for that floor.</li>
            <li>If the cabin was IDLE, its direction becomes UP (or DOWN for a floor below), and it starts its travel ticks.</li>
          </ol>

          <h3>2. SCAN Cabin Traversal Tick</h3>
          <ol>
            <li>Every tick step, the active cabin moves one floor closer to its current pathway direction.</li>
            <li>Cabin checks if <code>currentFloor</code> matches the nearest entry in its active destination set.</li>
            <li>Upon matching, the cabin halts, purges the floor entry from the active queue, and opens doors (logs arrival).</li>
            <li>When the active direction requests are completely empty, the cabin checks if opposite direction requests exist to pivot, or resets to IDLE.</li>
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
            In high-rise settings, multiple hall calls are triggered concurrently from different floors, alongside inside cabin selections. Race conditions must be strictly prevented:
          </p>
          <ul>
            <li><strong>Cabin Lock Synchronization</strong>: Mutex locks (e.g. <code>synchronized</code> methods in Java or <code>Lock</code> in Python) protect the cabin's destination sets (<code>upRequests</code>/<code>downRequests</code>) during concurrent insertions.</li>
            <li><strong>Concurrent Collections</strong>: If the controller aggregates system metrics across cabin statuses, it should query thread-safe collections to avoid runtime exceptions.</li>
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
          <p>Clean reference designs showcasing the SCAN sweep, the dispatch cost function, and per-cabin thread safety in Java, TypeScript, and Python.</p>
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
          <p>The elevator pairs a per-resource state machine with a pluggable dispatch strategy. That combination shows up anywhere a limited fleet must be matched to incoming demand.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/01-parking-lot" className="content-internal-link">Parking Lot</Link> is the sibling allocation problem where a compatibility matrix replaces the dispatch cost function.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/23-cab-sharing" className="content-internal-link">Cab Sharing (Uber-lite)</Link> matches drivers to riders by proximity, the same nearest-resource scoring at city scale.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/32-job-scheduler" className="content-internal-link">Job Scheduler</Link> reuses priority ordering and a dispatch loop to run queued work.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes the dispatch algorithm swappable when the controller is constructed.</li>
          </ul>
          <h3>Core Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/system-design/core-concepts/14-load-balancing-algorithms" className="content-internal-link">Load Balancing Algorithms</Link> generalises the dispatch cost function into fleet-wide request distribution.</li>
          </ul>
        </div>
      ),
    },
  ],
};
