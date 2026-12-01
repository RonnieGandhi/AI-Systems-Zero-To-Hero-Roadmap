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

    public boolean hasConflict(long start, long end) {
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

    public void bookInterval(long start, long end, String flightNumber) {
        lock.writeLock().lock();
        try {
            schedule.add(new TimeInterval(start, end, flightNumber));
        } finally {
            lock.writeLock().unlock();
        }
    }

    public void removeInterval(String flightNumber) {
        lock.writeLock().lock();
        try {
            schedule.removeIf(ti -> ti.flightNumber.equals(flightNumber));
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
                if (gate.isCompatible(flight.getAircraftType()) && !gate.hasConflict(occupationStart, occupationEnd)) {
                    gate.bookInterval(occupationStart, occupationEnd, flight.getFlightNumber());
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
            if (!gate.hasConflict(newStart, newEnd)) {
                gate.bookInterval(newStart, newEnd, flight.getFlightNumber());
                System.out.println("[ATC] Delayed Flight " + flight.getFlightNumber() + " kept original Gate " + gate.getId());
            } else {
                System.out.println("[ATC] Delayed Flight " + flight.getFlightNumber() + " conflicted with Gate " + gate.getId() + ". Reassigning...");
                flightToGateMap.remove(flight.getFlightNumber());
                Gate newGate = assignGate(flight, turnaroundBuffer);
                System.out.println("[ATC] Migrated Flight " + flight.getFlightNumber() + " to new Gate " + newGate.getId());
            }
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
        // It now occupies from now+1h to now+3h.
        // This conflicts with G1 scheduling.
        try {
            System.out.println("Adding 1 hour delay to Flight AA101...");
            gas.handleFlightDelay(f1, hour, buffer);
        } catch (Exception e) {
            System.out.println("Delay handling failed: " + e.getMessage());
        }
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

  public hasConflict(start: number, end: number): boolean {
    for (const interval of this.schedule) {
      if (Math.max(interval.start, start) < Math.min(interval.end, end)) {
        return true;
      }
    }
    return false;
  }

  public bookInterval(start: number, end: number, flightNumber: string): void {
    this.schedule.push(new TimeInterval(start, end, flightNumber));
  }

  public removeInterval(flightNumber: string): void {
    this.schedule = this.schedule.filter(ti => ti.flightNumber !== flightNumber);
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
      if (gate.isCompatible(flight.aircraftType) && !gate.hasConflict(occupationStart, occupationEnd)) {
        gate.bookInterval(occupationStart, occupationEnd, flight.flightNumber);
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

    if (!gate.hasConflict(newStart, newEnd)) {
      gate.bookInterval(newStart, newEnd, flight.flightNumber);
      return gate;
    } else {
      this.flightToGateMap.delete(flight.flightNumber);
      return this.assignGate(flight, turnaroundBuffer);
    }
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

    def has_conflict(self, start: int, end: int) -> bool:
        for interval in self.schedule:
            if max(interval.start, start) < min(interval.end, end):
                return True
        return False

    def book_interval(self, start: int, end: int, flight_number: str):
        self.schedule.append(TimeInterval(start, end, flight_number))

    def remove_interval(self, flight_number: str):
        self.schedule = [ti for ti in self.schedule if ti.flight_number != flight_number]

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
                if gate.is_compatible(flight.aircraft_type) and not gate.has_conflict(occupation_start, occupation_end):
                    gate.book_interval(occupation_start, occupation_end, flight.flight_number)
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

            if not gate.has_conflict(new_start, new_end):
                gate.book_interval(new_start, new_end, flight.flight_number)
                return gate
            else:
                del self.flight_to_gate_map[flight.flight_number]
                return self.assign_gate(flight, turnaround_buffer)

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
      { pattern: "Observer", where: "Delay events notify check-in kiosks, terminal monitors and ground crews without the gate service knowing about them." },
      { pattern: "Strategy", where: "Turnaround policies such as VIP international cleaning versus budget airline buffers replace the plain `turnaroundBuffer` argument." },
    ],
    keyIdea: "Overlap is one test, `max(startA, startB) < min(endA, endB)`, run against each gate's booked `TimeInterval` list with a turnaround buffer added to the window. On a delay, keep the gate unless the shifted window conflicts, so only clashing flights migrate.",
    hazard: "Two flights taking the same gate, or a delayed flight's old slot being grabbed mid-move. `assignGate()` and `handleFlightDelay()` run under one write lock so conflict check and booking are atomic. `Flight.addDelay()` is synchronized.",
    extensions: [
      "Allocate baggage belts and ground crews as more resources using the same `TimeInterval` booking.",
      "Cut the per-gate overlap scan with a sorted interval list and binary search or an interval tree.",
      "Prefer a gate by terminal or airline when several gates are free, instead of first fit.",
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
              <li><strong>Physical Aircraft Compatibility</strong>: Gate searches ensure gates match flight wingspans, jet bridge alignments, and boarding types.</li>
              <li><strong>Reactive Delay Cascades</strong>: Handles incoming flight delay propagation, shifting intervals dynamically and triggering automatic gate reassignments.</li>
              <li><strong>Resource Dispatch</strong>: Coordinates ground crew turnarounds and allocates baggage carousel belts.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Low-Level ATC Telemetry Sockets</strong>: Live radar socket connections or analog air-traffic communication structures are out-of-scope.</li>
              <li><strong>Global Reservation Inventory</strong>: Excludes live passenger booking, seating management, and ticket transaction processors.</li>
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
          <p>The assignment service manages gates and a flight-to-gate map. Each gate keeps a list of booked time intervals behind a lock and knows which aircraft types it fits. Flights carry a schedule plus an accumulating delay. Field and method names mirror the code blueprint.</p>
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
  │ + hasConflict(start, end): boolean  «overlap test»  │        └─────────────────────────────────────────┘
  │ + bookInterval(..)  + removeInterval(..)            │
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

  Legend:   ◆── owns    ──▶ manages/assigns    ▼── books intervals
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
            <li><strong>Observer Pattern</strong>: ATC delays trigger reactive notifications notifying check-in kiosks, visual terminal monitors, and ground teams.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: The gate service is dedicated exclusively to finding conflict-free temporal gate placements.</li>
            <li><strong>Open-Closed Principle (OCP)</strong>: Turnaround strategies can be added dynamically (e.g. VIP international cleaning buffers vs budget airline buffers).</li>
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
            <li>Upon delay signals, old slots are removed, new intervals are evaluated, and conflict cascades trigger immediate gate reassignment algorithms.</li>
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
            Operating safely under concurrent flight rescheduling events:
          </p>
          <ul>
            <li><strong>Locking Intervals</strong>: Methods adding or removing slots use monitor locks or read-write locks to prevent race conditions on double-bookings.</li>
            <li><strong>Atomic Delay Updates</strong>: Delay tracking variables use synchronized modifications or volatile variables to maintain visibility across flight scheduling worker threads.</li>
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
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> swaps turnaround and reassignment policies.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> notifies terminals and crews on delays.</li>
          </ul>
        </div>
      ),
    },
  ],
};
