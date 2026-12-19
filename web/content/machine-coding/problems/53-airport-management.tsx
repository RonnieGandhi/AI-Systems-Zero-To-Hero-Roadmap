import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Airport Management System";
export const summary = "Design an airport management system supporting flight scheduling, gate assignment, baggage belt allocation, and ground crew dispatch with conflict detection.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Resource Allocation (Gates)";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantReadWriteLock;

enum AircraftType { SMALL, MEDIUM, LARGE }

class Flight {
    private final String flightNumber;
    private final AircraftType aircraftType;
    private final long scheduledTime;
    private final long duration;
    private long delay;

    public Flight(String flightNumber, AircraftType aircraftType, long scheduledTime, long duration) {
        this.flightNumber = flightNumber;
        this.aircraftType = aircraftType;
        this.scheduledTime = scheduledTime;
        this.duration = duration;
        this.delay = 0;
    }

    public String getFlightNumber() { return flightNumber; }
    public AircraftType getAircraftType() { return aircraftType; }
    public long getScheduledTime() { return scheduledTime; }
    public long getDuration() { return duration; }
    
    public synchronized long getDelay() { return delay; }
    public synchronized void addDelay(long delayMillis) {
        this.delay += delayMillis;
    }

    public synchronized long getActualStartTime() {
        return scheduledTime + delay;
    }

    public synchronized long getActualEndTime() {
        return scheduledTime + delay + duration;
    }
}

class TimeInterval {
    public final long start;
    public final long end;
    public final String flightNumber;

    public TimeInterval(long start, long end, String flightNumber) {
        this.start = start;
        this.end = end;
        this.flightNumber = flightNumber;
    }
}

class Gate {
    private final String id;
    private final Set<AircraftType> compatibleTypes;
    private final List<TimeInterval> schedule = new ArrayList<>();
    private final ReentrantReadWriteLock lock = new ReentrantReadWriteLock();

    public Gate(String id, Set<AircraftType> compatibleTypes) {
        this.id = id;
        this.compatibleTypes = new HashSet<>(compatibleTypes);
    }

    public String getId() { return id; }
    
    public boolean isCompatible(AircraftType type) {
        return compatibleTypes.contains(type);
    }

    private boolean hasConflict(long start, long end) {
        lock.readLock().lock();
        try {
            for (TimeInterval interval : schedule) {
                if (Math.max(interval.start, start) < Math.min(interval.end, end)) {
                    return true;
                }
            }
            return false;
        } finally {
            lock.readLock().unlock();
        }
    }

    // The only way to book: check and add happen as one step under the gate write lock.
    public boolean tryBook(long start, long end, String flightNumber) {
        lock.writeLock().lock();
        try {
            if (hasConflict(start, end)) return false;
            schedule.add(new TimeInterval(start, end, flightNumber));
            return true;
        } finally {
            lock.writeLock().unlock();
        }
    }

    // Package-private: only the service in this package removes bookings.
    void removeInterval(String flightNumber) {
        lock.writeLock().lock();
        try {
            schedule.removeIf(ti -> ti.flightNumber.equals(flightNumber));
        } finally {
            lock.writeLock().unlock();
        }
    }

    // Drops intervals that have ended and returns their flight numbers.
    List<String> removeEndedBefore(long now) {
        lock.writeLock().lock();
        try {
            List<String> ended = new ArrayList<>();
            for (TimeInterval ti : schedule) {
                if (ti.end <= now) ended.add(ti.flightNumber);
            }
            schedule.removeIf(ti -> ti.end <= now);
            return ended;
        } finally {
            lock.writeLock().unlock();
        }
    }

    public List<TimeInterval> getSchedule() {
        lock.readLock().lock();
        try {
            return new ArrayList<>(schedule);
        } finally {
            lock.readLock().unlock();
        }
    }
}

class GateAssignmentService {
    private final List<Gate> gates = new ArrayList<>();
    private final Map<String, Gate> flightToGateMap = new ConcurrentHashMap<>();
    private final ReentrantReadWriteLock rwLock = new ReentrantReadWriteLock();

    public void addGate(Gate gate) {
        rwLock.writeLock().lock();
        try {
            gates.add(gate);
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    public Gate assignGate(Flight flight, long turnaroundBuffer) throws Exception {
        rwLock.writeLock().lock();
        try {
            long occupationStart = flight.getActualStartTime();
            long occupationEnd = flight.getActualEndTime() + turnaroundBuffer;

            for (Gate gate : gates) {
                if (gate.isCompatible(flight.getAircraftType()) && gate.tryBook(occupationStart, occupationEnd, flight.getFlightNumber())) {
                    flightToGateMap.put(flight.getFlightNumber(), gate);
                    return gate;
                }
            }
            throw new IllegalStateException("No compatible gate available for flight: " + flight.getFlightNumber());
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    public void handleFlightDelay(Flight flight, long delayMillis, long turnaroundBuffer) throws Exception {
        rwLock.writeLock().lock();
        try {
            Gate gate = flightToGateMap.get(flight.getFlightNumber());
            if (gate == null) {
                throw new IllegalArgumentException("Flight " + flight.getFlightNumber() + " is not currently assigned to a gate.");
            }

            // Remove old schedule interval
            gate.removeInterval(flight.getFlightNumber());
            flight.addDelay(delayMillis);

            long newStart = flight.getActualStartTime();
            long newEnd = flight.getActualEndTime() + turnaroundBuffer;

            // Attempt to keep same gate if conflict free, otherwise migrates
            if (gate.tryBook(newStart, newEnd, flight.getFlightNumber())) {
                System.out.println("[ATC] Delayed Flight " + flight.getFlightNumber() + " kept original Gate " + gate.getId());
            } else {
                System.out.println("[ATC] Delayed Flight " + flight.getFlightNumber() + " conflicted with Gate " + gate.getId() + ". Reassigning...");
                flightToGateMap.remove(flight.getFlightNumber());
                try {
                    Gate newGate = assignGate(flight, turnaroundBuffer);
                    System.out.println("[ATC] Migrated Flight " + flight.getFlightNumber() + " to new Gate " + newGate.getId());
                } catch (IllegalStateException e) {
                    // No gate fits the delayed window: undo the delay and restore the original booking
                    flight.addDelay(-delayMillis);
                    gate.tryBook(flight.getActualStartTime(), flight.getActualEndTime() + turnaroundBuffer, flight.getFlightNumber());
                    flightToGateMap.put(flight.getFlightNumber(), gate);
                    throw e;
                }
            }
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    // Drops finished bookings so schedules and the flight map do not grow forever.
    public int purgeFinished(long now) {
        rwLock.writeLock().lock();
        try {
            int removed = 0;
            for (Gate gate : gates) {
                for (String flightNumber : gate.removeEndedBefore(now)) {
                    flightToGateMap.remove(flightNumber);
                    removed++;
                }
            }
            return removed;
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    public Gate getAssignedGate(String flightNumber) {
        return flightToGateMap.get(flightNumber);
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== INITIALIZING AIRPORT MANAGEMENT ===");
        GateAssignmentService gas = new GateAssignmentService();

        // Register Gates
        // G1: Compatible with Medium and Large jets
        Gate g1 = new Gate("G1", new HashSet<>(Arrays.asList(AircraftType.MEDIUM, AircraftType.LARGE)));
        // G2: Compatible with Medium and Small jets
        Gate g2 = new Gate("G2", new HashSet<>(Arrays.asList(AircraftType.SMALL, AircraftType.MEDIUM)));
        
        gas.addGate(g1);
        gas.addGate(g2);

        long now = System.currentTimeMillis();
        long hour = 3600 * 1000;
        long buffer = 15 * 60 * 1000; // 15 mins buffer

        System.out.println("\\\\n=== 1. SCHEDULING INITIAL FLIGHTS ===");
        Flight f1 = new Flight("AA101", AircraftType.LARGE, now, 2 * hour);
        Flight f2 = new Flight("UA202", AircraftType.MEDIUM, now + hour, hour);

        try {
            Gate assign1 = gas.assignGate(f1, buffer);
            System.out.println("Assigned " + f1.getFlightNumber() + " to Gate " + assign1.getId());
            
            Gate assign2 = gas.assignGate(f2, buffer);
            System.out.println("Assigned " + f2.getFlightNumber() + " to Gate " + assign2.getId());
        } catch (Exception e) {
            System.out.println("Error: " + e.getMessage());
        }

        System.out.println("\\\\n=== 2. HANDLING CONFLICT WITH DELAY ===");
        // Flight AA101 (large, occupying G1 from now to now+2h) is delayed by 1 hour.
        // It now occupies from now+1h to now+3h. UA202 sits on G2, so G1 stays free and AA101 keeps it.
        try {
            System.out.println("Adding 1 hour delay to Flight AA101...");
            gas.handleFlightDelay(f1, hour, buffer);
        } catch (Exception e) {
            System.out.println("Delay handling failed: " + e.getMessage());
        }

        System.out.println("\\n=== 3. PURGING FINISHED FLIGHTS ===");
        int purged = gas.purgeFinished(now + 10 * hour);
        System.out.println("Purged finished flights: " + purged + ", G1 intervals left: " + g1.getSchedule().size());
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum AircraftType {
  SMALL = "SMALL",
  MEDIUM = "MEDIUM",
  LARGE = "LARGE"
}

export class TimeInterval {
  constructor(
    public readonly start: number,
    public readonly end: number,
    public readonly flightNumber: string
  ) {}
}

export class Flight {
  public delay = 0;

  constructor(
    public readonly flightNumber: string,
    public readonly aircraftType: AircraftType,
    public scheduledTime: number,
    public duration: number
  ) {}

  public addDelay(delayMillis: number): void {
    this.delay += delayMillis;
  }

  public getActualStartTime(): number {
    return this.scheduledTime + this.delay;
  }

  public getActualEndTime(): number {
    return this.scheduledTime + this.delay + this.duration;
  }
}

export class Gate {
  private schedule: TimeInterval[] = [];

  constructor(
    public readonly id: string,
    public readonly compatibleTypes: Set<AircraftType>
  ) {}

  public isCompatible(type: AircraftType): boolean {
    return this.compatibleTypes.has(type);
  }

  private hasConflict(start: number, end: number): boolean {
    for (const interval of this.schedule) {
      if (Math.max(interval.start, start) < Math.min(interval.end, end)) {
        return true;
      }
    }
    return false;
  }

  // The only way to book: check and add happen as one step.
  public tryBook(start: number, end: number, flightNumber: string): boolean {
    if (this.hasConflict(start, end)) return false;
    this.schedule.push(new TimeInterval(start, end, flightNumber));
    return true;
  }

  public removeInterval(flightNumber: string): void {
    this.schedule = this.schedule.filter(ti => ti.flightNumber !== flightNumber);
  }

  // Drops intervals that have ended and returns their flight numbers.
  public removeEndedBefore(now: number): string[] {
    const ended = this.schedule.filter(ti => ti.end <= now).map(ti => ti.flightNumber);
    this.schedule = this.schedule.filter(ti => ti.end > now);
    return ended;
  }

  public getSchedule(): TimeInterval[] {
    return [...this.schedule];
  }
}

export class GateAssignmentService {
  private gates: Gate[] = [];
  private flightToGateMap = new Map<string, Gate>();

  public addGate(gate: Gate): void {
    this.gates.push(gate);
  }

  public assignGate(flight: Flight, turnaroundBuffer: number): Gate {
    const occupationStart = flight.getActualStartTime();
    const occupationEnd = flight.getActualEndTime() + turnaroundBuffer;

    for (const gate of this.gates) {
      if (gate.isCompatible(flight.aircraftType) && gate.tryBook(occupationStart, occupationEnd, flight.flightNumber)) {
        this.flightToGateMap.set(flight.flightNumber, gate);
        return gate;
      }
    }
    throw new Error("No compatible gate available for flight: " + flight.flightNumber);
  }

  public handleFlightDelay(flight: Flight, delayMillis: number, turnaroundBuffer: number): Gate {
    const gate = this.flightToGateMap.get(flight.flightNumber);
    if (!gate) {
      throw new Error("Flight " + flight.flightNumber + " is not currently assigned to a gate.");
    }

    gate.removeInterval(flight.flightNumber);
    flight.addDelay(delayMillis);

    const newStart = flight.getActualStartTime();
    const newEnd = flight.getActualEndTime() + turnaroundBuffer;

    if (gate.tryBook(newStart, newEnd, flight.flightNumber)) {
      return gate;
    } else {
      this.flightToGateMap.delete(flight.flightNumber);
      try {
        return this.assignGate(flight, turnaroundBuffer);
      } catch (e) {
        // No gate fits the delayed window: undo the delay and restore the original booking
        flight.addDelay(-delayMillis);
        gate.tryBook(flight.getActualStartTime(), flight.getActualEndTime() + turnaroundBuffer, flight.flightNumber);
        this.flightToGateMap.set(flight.flightNumber, gate);
        throw e;
      }
    }
  }

  // Drops finished bookings so schedules and the flight map do not grow forever.
  public purgeFinished(now: number): number {
    let removed = 0;
    for (const gate of this.gates) {
      for (const flightNumber of gate.removeEndedBefore(now)) {
        this.flightToGateMap.delete(flightNumber);
        removed++;
      }
    }
    return removed;
  }

  public getAssignedGate(flightNumber: string): Gate | undefined {
    return this.flightToGateMap.get(flightNumber);
  }
}

export class Main {
  public static run(): void {
    console.log("=== TYPESCRIPT AIRPORT SCHEDULER SIMULATION ===");
    const service = new GateAssignmentService();

    const g1 = new Gate("G1", new Set([AircraftType.LARGE, AircraftType.MEDIUM]));
    service.addGate(g1);

    const now = Date.now();
    const f1 = new Flight("AA101", AircraftType.LARGE, now, 7200000); // 2 hours

    const assigned = service.assignGate(f1, 900000);
    console.log(\`Flight AA101 assigned to Gate \${assigned.id}\`);

    const purged = service.purgeFinished(now + 10 * 3600000);
    console.log(\`Purged finished flights: \${purged}, G1 intervals left: \${g1.getSchedule().length}\`);
  }
}


// Run the demo (directly executable).
Main.run();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
from enum import Enum
import time
from threading import RLock
from typing import List, Dict, Set

class AircraftType(Enum):
    SMALL = 1
    MEDIUM = 2
    LARGE = 3

class TimeInterval:
    def __init__(self, start: int, end: int, flight_number: str):
        self.start = start
        self.end = end
        self.flight_number = flight_number

class Flight:
    def __init__(self, flight_number: str, aircraft_type: AircraftType, scheduled_time: int, duration: int):
        self.flight_number = flight_number
        self.aircraft_type = aircraft_type
        self.scheduled_time = scheduled_time
        self.duration = duration
        self.delay = 0

    def add_delay(self, delay_millis: int):
        self.delay += delay_millis

    def get_actual_start_time(self) -> int:
        return self.scheduled_time + self.delay

    def get_actual_end_time(self) -> int:
        return self.scheduled_time + self.delay + self.duration

class Gate:
    def __init__(self, gate_id: str, compatible_types: Set[AircraftType]):
        self.id = gate_id
        self.compatible_types = compatible_types
        self.schedule: List[TimeInterval] = []

    def is_compatible(self, aircraft_type: AircraftType) -> bool:
        return aircraft_type in self.compatible_types

    def _has_conflict(self, start: int, end: int) -> bool:
        for interval in self.schedule:
            if max(interval.start, start) < min(interval.end, end):
                return True
        return False

    def try_book(self, start: int, end: int, flight_number: str) -> bool:
        # The only way to book: check and add happen as one step.
        if self._has_conflict(start, end):
            return False
        self.schedule.append(TimeInterval(start, end, flight_number))
        return True

    def remove_interval(self, flight_number: str):
        self.schedule = [ti for ti in self.schedule if ti.flight_number != flight_number]

    def remove_ended_before(self, now: int) -> List[str]:
        # Drops intervals that have ended and returns their flight numbers.
        ended = [ti.flight_number for ti in self.schedule if ti.end <= now]
        self.schedule = [ti for ti in self.schedule if ti.end > now]
        return ended

    def get_schedule(self) -> List[TimeInterval]:
        return list(self.schedule)

class GateAssignmentService:
    def __init__(self):
        self.gates: List[Gate] = []
        self.flight_to_gate_map: Dict[str, Gate] = {}
        self.lock = RLock()

    def add_gate(self, gate: Gate):
        with self.lock:
            self.gates.append(gate)

    def assign_gate(self, flight: Flight, turnaround_buffer: int) -> Gate:
        with self.lock:
            occupation_start = flight.get_actual_start_time()
            occupation_end = flight.get_actual_end_time() + turnaround_buffer

            for gate in self.gates:
                if gate.is_compatible(flight.aircraft_type) and gate.try_book(occupation_start, occupation_end, flight.flight_number):
                    self.flight_to_gate_map[flight.flight_number] = gate
                    return gate

            raise ValueError("No compatible gate available for flight: " + flight.flight_number)

    def handle_flight_delay(self, flight: Flight, delay_millis: int, turnaround_buffer: int) -> Gate:
        with self.lock:
            gate = self.flight_to_gate_map.get(flight.flight_number)
            if gate is None:
                raise KeyError("Flight " + flight.flight_number + " is not currently assigned to a gate.")

            gate.remove_interval(flight.flight_number)
            flight.add_delay(delay_millis)

            new_start = flight.get_actual_start_time()
            new_end = flight.get_actual_end_time() + turnaround_buffer

            if gate.try_book(new_start, new_end, flight.flight_number):
                return gate
            else:
                del self.flight_to_gate_map[flight.flight_number]
                try:
                    return self.assign_gate(flight, turnaround_buffer)
                except ValueError:
                    # No gate fits the delayed window: undo the delay and restore the original booking
                    flight.add_delay(-delay_millis)
                    gate.try_book(flight.get_actual_start_time(), flight.get_actual_end_time() + turnaround_buffer, flight.flight_number)
                    self.flight_to_gate_map[flight.flight_number] = gate
                    raise

    def purge_finished(self, now: int) -> int:
        # Drops finished bookings so schedules and the flight map do not grow forever.
        with self.lock:
            removed = 0
            for gate in self.gates:
                for flight_number in gate.remove_ended_before(now):
                    self.flight_to_gate_map.pop(flight_number, None)
                    removed += 1
            return removed

    def get_assigned_gate(self, flight_number: str) -> Gate:
        with self.lock:
            return self.flight_to_gate_map.get(flight_number)

if __name__ == '__main__':
    print("=== PYTHON AIRPORT MANAGEMENT SIMULATION ===")
    service = GateAssignmentService()
    g1 = Gate("G1", {AircraftType.LARGE})
    service.add_gate(g1)
    
    f1 = Flight("AA101", AircraftType.LARGE, int(time.time()*1000), 3600000)
    gate = service.assign_gate(f1, 900000)
    print(f"Flight AA101 assigned to Gate: {gate.id}")

    purged = service.purge_finished(int(time.time()*1000) + 10 * 3600000)
    print(f"Purged finished flights: {purged}, G1 intervals left: {len(g1.get_schedule())}")
`;

export const content: ProblemContent = {
  slug: "53-airport-management",
  quickCard: {
    kind: "lld",
    entities: [
      "GateAssignmentService",
      "Gate",
      "Flight",
      "TimeInterval",
      "AircraftType",
    ],
    patterns: [
      { pattern: "Single Responsibility", where: "`GateAssignmentService` only finds conflict-free placements while `Gate` owns its interval list and overlap test." },
      { pattern: "Read-Write Lock", where: "Each `Gate` guards its schedule with a read-write lock and the service serializes assignments with its write lock." },
    ],
    keyIdea: "Overlap is one test, `max(startA, startB) < min(endA, endB)`, run against each gate's booked `TimeInterval` list with a turnaround buffer added to the window. On a delay, keep the gate unless the shifted window conflicts, so only clashing flights migrate.",
    hazard: "Two flights taking one gate, or a delayed flight losing its slot mid-move. `assignGate()` and `handleFlightDelay()` share one write lock, and a failed migration restores the original booking.",
    extensions: [
      "Allocate baggage belts and ground crews as more resources using the same `TimeInterval` booking.",
      "Cut the per-gate overlap scan with a sorted interval list and binary search or an interval tree.",
      "Prefer a gate by terminal or airline when several gates are free, instead of first fit.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "We now also need baggage belts. What do you reuse and what do you touch?",
        answer: "The TimeInterval booking and the overlap test behind Gate.tryBook are the reusable part. I would pull them into a small TimedResource base class, make Gate and a new BaggageBelt extend it, and add a second service next to GateAssignmentService. A belt has no AircraftType rule, so isCompatible stays on Gate only. The cost is two services and a question of whether a flight booking both must succeed together, which needs one outer lock or a rollback.",
        level: "senior",
      },
      {
        question: "Gate.tryBook is already atomic. Why does assignGate still take a service level write lock?",
        answer: "tryBook checks and books under the gate write lock, so one gate can never double book a window. But handleFlightDelay is a longer sequence: remove the old interval, change the delay, try the same gate, then migrate or roll back. Another thread must not see the half done state, so the service write lock covers the whole sequence. The cost is that all assignments serialize, even for different gates, which is fine for one airport but not for heavy contention.",
        level: "senior",
      },
      {
        question: "A flight is delayed and its old gate is now blocked. Walk through what handleFlightDelay does and where it can fail.",
        answer: "Under the write lock it removes the old interval, calls flight.addDelay, then tests the same gate for the shifted window. If free, it rebooks there. If not, it clears flightToGateMap and calls assignGate, which re-enters the lock. When assignGate throws IllegalStateException, the catch undoes the delay with addDelay of the negative value and restores the old booking. The weak spot is that a different thread holding the Flight can read the delay mid-change, since only the service lock protects the sequence.",
        level: "staff",
      },
      {
        question: "A migrated flight lands on a gate and the old gate was fine for a later flight. What goes wrong with first fit?",
        answer: "assignGate walks the gates list in insertion order and takes the first compatible, conflict free gate, so large flights can fill G1 and later force migrations that a smarter choice would avoid. First fit is simple but not optimal. I would add a scoring step, such as prefer the tightest compatible gate, behind a small GateSelectionPolicy that assignGate calls. It costs a scan of all gates instead of stopping at the first.",
        level: "senior",
      },
      {
        question: "The airport has 200 gates and thousands of intervals per day. What breaks first?",
        answer: "Gate.hasConflict scans every TimeInterval in the schedule list, and assignGate tries each gate in turn, so one assignment is gates times intervals while holding the single write lock. Finished intervals are removed only when something calls purgeFinished, so a deployment needs a periodic caller or the lists still grow. I would keep each schedule sorted and binary search by start, run the purge on a timer, and shard the service lock per terminal. The cost is more complex insertion and a cross terminal flight rule.",
        level: "staff",
      },
      {
        question: "How would you test delay migration and the rollback deterministically?",
        answer: "All times are plain long values passed into Flight, so no real clock is needed. Build G1 and G2 as in Main, pin scheduledTime to fixed numbers, and assert getAssignedGate after each call. For migration, book a blocker on the original gate that overlaps the delayed window and expect the new gate. For rollback, fill every compatible gate and assert handleFlightDelay throws, getDelay returns the old value, and the original interval is back.",
        level: "senior",
      },
      {
        question: "Why track intervals on each Gate instead of keeping one global booking table in the service?",
        answer: "With the intervals inside Gate, the overlap rule and its lock live next to the data, and GateAssignmentService only chooses among gates. A global table would force every gate query through one structure and mix compatibility with time. hasConflict is now private and the only way to book is Gate.tryBook, which checks and adds under the gate lock, so no caller can split the check from the booking. removeInterval is package private in Java. The tradeoff is that TypeScript and Python cannot enforce package access, so there it is convention only.",
        level: "staff",
      },
    ],
  },
  title: "Airport Management System",
  order: 53,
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
              <li><strong>Interval-Scheduling Gate Allocation</strong>: Models gate allocations as scheduled non-overlapping intervals, accounting for turnaround buffers.</li>
              <li><strong>Aircraft Compatibility</strong>: Each gate lists the aircraft types (small, medium, large) it can serve, and a flight only considers gates that list its type.</li>
              <li><strong>Reactive Delay Handling</strong>: A delayed flight shifts its interval, keeps its gate when still free, and otherwise migrates to another compatible gate. If none is free the delay is rolled back.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Low-Level ATC Telemetry Sockets</strong>: Live radar socket connections or analog air-traffic communication structures are out-of-scope.</li>
              <li><strong>Global Reservation Inventory</strong>: Excludes live passenger booking, seating management, and ticket transaction processors.</li>
              <li><strong>Ground Resources</strong>: Baggage belts and ground crew dispatch are not modelled, though they could reuse the same interval booking.</li>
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
          <p>The assignment service manages gates and a flight-to-gate map. Each gate keeps a list of booked time intervals behind a lock and knows which aircraft types it fits. Flights carry a scheduled time, a duration and an accumulating delay. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Airport Management System  ·  UML Class Diagram
================================================================================================================

                        ┌────────────────────────────────────────────────────────────────┐
                        │                     GateAssignmentService                      │
                        ├────────────────────────────────────────────────────────────────┤
                        │ - gates: List<Gate>                                            │
                        │ - flightToGateMap: Map<String, Gate>                           │
                        │ - rwLock: ReentrantReadWriteLock                               │
                        ├────────────────────────────────────────────────────────────────┤
                        │ + assignGate(flight, buffer): Gate  «first compatible + free»  │
                        │ + handleFlightDelay(flight, delay, buffer)  «AHA reassign»     │
                        │ + purgeFinished(now): int                                      │
                        └────────────────────────────────┬───────────────────────────────┘
                                                         │
                             ┌───────────────────────────┴────────────────────────────┐
                             │ manages Gates                                          │ assigns Flights
                             ▼                                                        ▼
  ┌─────────────────────────────────────────────────────┐        ┌─────────────────────────────────────────┐
  │                        Gate                         │        │                 Flight                  │
  ├─────────────────────────────────────────────────────┤        ├─────────────────────────────────────────┤
  │ - id: String                                        │        │ - flightNumber: String                  │
  │ - compatibleTypes: Set<AircraftType>                │        │ - aircraftType: AircraftType            │
  │ - schedule: List<TimeInterval>                      │        │ - scheduledTime, duration, delay: long  │
  │ - lock: ReentrantReadWriteLock                      │        ├─────────────────────────────────────────┤
  ├─────────────────────────────────────────────────────┤        │ + addDelay(ms)                          │
  │ + isCompatible(type): boolean                       │        │ + getActualStart/EndTime()              │
  │ + tryBook(start, end, f): boolean  «check + add»    │        └─────────────────────────────────────────┘
  │ + removeInterval(..)  + removeEndedBefore(now)      │
  │ - hasConflict(start, end)  «overlap test»           │
  └──────────────────────────┬──────────────────────────┘
                             │
                             │ books
                             ▼
                ┌─────────────────────────┐
                │      TimeInterval       │
                ├─────────────────────────┤
                │ - start, end: long      │
                │ - flightNumber: String  │
                └─────────────────────────┘

  AHA: overlap iff max(startA,startB) < min(endA,endB) -> ONE comparison replaces all before/after/inside cases.
  Booked window includes a turnaround buffer. On delay: shift window, try to KEEP the gate, migrate only if
  the shifted window now conflicts -> minimal reassignment, not a full reschedule.

  Legend:   ──▶ manages/assigns    ▼── books intervals
`} />
          <ul>
            <li><strong>Interval booking</strong>: Each <code>Gate</code> stores occupied <code>TimeInterval</code> ranges and rejects any overlap, turning gate allocation into interval scheduling.</li>
            <li><strong>Compatibility sets</strong>: A gate&rsquo;s <code>compatibleTypes</code> set gives O(1) matching so only physically suitable gates are considered.</li>
            <li><strong>Delay cascades</strong>: <code>GateAssignmentService</code> re-evaluates a delayed flight&rsquo;s interval and migrates it to a new gate only when its current gate conflicts.</li>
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
            <li><strong>Single Responsibility Principle (SRP)</strong>: <code>GateAssignmentService</code> is dedicated to finding conflict-free gate placements, while each <code>Gate</code> owns its interval list and overlap test.</li>
            <li><strong>Read-Write Lock</strong>: Each <code>Gate</code> guards its schedule so overlap checks share a read lock and bookings take a write lock, and the service serializes assignment and delay handling with its own write lock.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Interval Conflict Detection & Delay Reassignment",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Gate scheduling is the interval-scheduling problem in disguise. A gate can hold one aircraft at a time, so every assignment reduces to asking whether a requested time window overlaps anything already booked, and delays make those windows move.</p>
          <h3>Overlap Is One Clean Comparison</h3>
          <p>Two intervals overlap exactly when the later start is before the earlier end, written as max(startA, startB) is less than min(endA, endB). The aha moment is that this single comparison replaces a tangle of edge cases about one interval being before, after, or inside another. A gate is free for a window if that test returns false against every booked interval, and the booked window deliberately includes a turnaround buffer so ground crews have time between aircraft.</p>
          <h3>Assignment Is Compatibility Plus Non-Overlap</h3>
          <p>To place a flight, the service scans gates and picks the first that both fits the aircraft type and has no conflicting interval, then books it. Compatibility is a constant-time set check, so the real cost is the overlap scan, which stays small because a gate holds few flights per day.</p>
          <h3>Delays Trigger Minimal Reassignment</h3>
          <p>When a flight is delayed, its interval shifts later. The service removes the old booking, recomputes the window, and first tries to keep the same gate. Only if the shifted window now collides with another booking does it release the gate and re-run assignment to migrate the flight. This keeps flights at their original gate whenever possible and reassigns just the ones that truly conflict, avoiding a disruptive full reschedule.</p>
          <ol>
            <li>Compute the flight&rsquo;s window including the turnaround buffer.</li>
            <li>Pick the first compatible gate with no overlapping interval and book it.</li>
            <li>On delay, remove the old interval and shift the window.</li>
            <li>Keep the gate if still free, otherwise release and reassign.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Gate Assignment and Delay Handling</h3>
          <ol>
            <li>An arriving flight requests gate assignment.</li>
            <li>The system compiles flight timestamps and adds the aircraft turnaround buffer.</li>
            <li>The <code>GateAssignmentService</code> iterates through physical gates checking structural compatibility.</li>
            <li>For compatible gates, the system validates that the target interval has no overlap: <code>max(start1, start2) &lt; min(end1, end2)</code>.</li>
            <li>On a delay, the old slot is removed and the new interval is checked against the same gate.</li>
            <li>If the gate is still free it is rebooked. Otherwise the flight is assigned to the first other compatible free gate, and if none exists the delay is undone and the original booking restored.</li>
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
          <p>The main risk is two flights taking the same gate window, or a delayed flight losing its slot to another thread mid-move.</p>
          <ul>
            <li><strong>Service lock</strong>: <code>assignGate()</code> and <code>handleFlightDelay()</code> run under one write lock, so a whole assignment or delay, including a migration or rollback, is one atomic step. The lock is re-entrant, which lets a delay call <code>assignGate()</code> when it migrates a flight.</li>
            <li><strong>Gate lock</strong>: Each <code>Gate</code> guards its schedule with its own read-write lock, so <code>tryBook()</code> checks the overlap and adds the booking under one write lock. <code>hasConflict()</code> is private, so no caller can split the check from the booking. Finished bookings are dropped by <code>purgeFinished(now)</code>.</li>
            <li><strong>Delay state</strong>: <code>Flight</code> methods that touch the delay are synchronized so every thread sees the latest value.</li>
            <li><strong>Other languages</strong>: Python wraps every service method in one re-entrant lock and keeps no lock inside <code>Gate</code>. The TypeScript blueprint has no locks because a single event loop runs each method to completion.</li>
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
          <p>Clean reference designs demonstrating interval-scheduling gate assignments in Java, TypeScript, and Python.</p>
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
          <p>Airport management is interval scheduling over compatible resources with reactive reassignment, so it connects to other booking and allocation designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/04-meeting-scheduler" className="content-internal-link">Meeting Scheduler</Link> is the canonical interval-conflict scheduling problem.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/34-car-rental-system" className="content-internal-link">Car Rental System</Link> shares time-window resource reservation.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/06-movie-booking-bms" className="content-internal-link">Movie Booking (BookMyShow)</Link> shares conflict-free seat and slot allocation.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> splits placement logic from per-gate interval storage.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/readwritelock" className="content-internal-link">Read-Write Lock</Link> guards each gate schedule.</li>
          </ul>
        </div>
      ),
    },
  ],
};
