import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Meeting Scheduler";
export const summary = "Design a meeting scheduler that books rooms for time slots, prevents double-booking, finds available rooms, and handles concurrent reservation attempts.";
export const category = "Productivity";
export const difficulty = 3;
export const keyFocus = "Concurrency, Interval Trees";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.ReentrantLock;

class TimeSlot {
    private final long start;
    private final long end;

    public TimeSlot(long start, long end) {
        if (start >= end) {
            throw new IllegalArgumentException("Start time must be strictly before end time.");
        }
        if (start < 0) {
            throw new IllegalArgumentException("Time values cannot be negative.");
        }
        this.start = start;
        this.end = end;
    }

    public long getStart() { return start; }
    public long getEnd() { return end; }

    public boolean overlaps(TimeSlot other) {
        return this.start < other.end && other.start < this.end;
    }

    @Override
    public String toString() {
        return "[" + start + " - " + end + "]";
    }
}

class Booking {
    private final String id;
    private final Room room;
    private final TimeSlot timeSlot;
    private final String organizer;

    public Booking(String id, Room room, TimeSlot timeSlot, String organizer) {
        this.id = Objects.requireNonNull(id);
        this.room = Objects.requireNonNull(room);
        this.timeSlot = Objects.requireNonNull(timeSlot);
        this.organizer = Objects.requireNonNull(organizer);
    }

    public String getId() { return id; }
    public Room getRoom() { return room; }
    public TimeSlot getTimeSlot() { return timeSlot; }
    public String getOrganizer() { return organizer; }
}

class Room {
    private final String id;
    private final int capacity;
    private final List<Booking> bookings = new ArrayList<>();
    private final ReentrantLock lock = new ReentrantLock();

    public Room(String id, int capacity) {
        if (capacity <= 0) {
            throw new IllegalArgumentException("Capacity must be positive.");
        }
        this.id = Objects.requireNonNull(id);
        this.capacity = capacity;
    }

    public String getId() { return id; }
    public int getCapacity() { return capacity; }

    public boolean isAvailable(TimeSlot slot) {
        lock.lock();
        try {
            for (Booking existing : bookings) {
                if (existing.getTimeSlot().overlaps(slot)) {
                    return false;
                }
            }
            return true;
        } finally {
            lock.unlock();
        }
    }

    public boolean book(Booking booking) {
        lock.lock();
        try {
            for (Booking existing : bookings) {
                if (existing.getTimeSlot().overlaps(booking.getTimeSlot())) {
                    return false;
                }
            }
            bookings.add(booking);
            return true;
        } finally {
            lock.unlock();
        }
    }

    public List<Booking> getBookings() {
        lock.lock();
        try {
            return new ArrayList<>(bookings);
        } finally {
            lock.unlock();
        }
    }
}

interface RoomSelectionStrategy {
    Room selectRoom(List<Room> rooms, int attendees, TimeSlot slot);
}

class BestFitRoomSelectionStrategy implements RoomSelectionStrategy {
    @Override
    public Room selectRoom(List<Room> rooms, int attendees, TimeSlot slot) {
        List<Room> candidateRooms = new ArrayList<>();
        for (Room room : rooms) {
            if (room.getCapacity() >= attendees) {
                candidateRooms.add(room);
            }
        }
        candidateRooms.sort(Comparator.comparingInt(Room::getCapacity));
        for (Room room : candidateRooms) {
            if (room.isAvailable(slot)) {
                return room;
            }
        }
        return null;
    }
}

class FirstFitRoomSelectionStrategy implements RoomSelectionStrategy {
    @Override
    public Room selectRoom(List<Room> rooms, int attendees, TimeSlot slot) {
        for (Room room : rooms) {
            if (room.getCapacity() >= attendees && room.isAvailable(slot)) {
                return room;
            }
        }
        return null;
    }
}

class MeetingScheduler {
    private final List<Room> rooms = new CopyOnWriteArrayList<>();
    private final RoomSelectionStrategy roomSelectionStrategy;

    public MeetingScheduler(RoomSelectionStrategy strategy) {
        this.roomSelectionStrategy = Objects.requireNonNull(strategy);
    }

    public void addRoom(Room room) {
        rooms.add(Objects.requireNonNull(room));
    }

    public List<Room> findAvailableRooms(TimeSlot slot, int minCapacity) {
        List<Room> available = new ArrayList<>();
        for (Room room : rooms) {
            if (room.getCapacity() >= minCapacity && room.isAvailable(slot)) {
                available.add(room);
            }
        }
        return available;
    }

    public Booking scheduleMeeting(String organizer, int attendees, TimeSlot slot) {
        Room room = roomSelectionStrategy.selectRoom(rooms, attendees, slot);
        if (room != null) {
            String bookingId = "BKG-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
            Booking booking = new Booking(bookingId, room, slot, organizer);
            if (room.book(booking)) {
                System.out.println("[Scheduler] Success: Room " + room.getId() + " booked for " + organizer + " " + slot);
                return booking;
            }
        }
        System.out.println("[Scheduler] Fail: No room available for " + organizer + " at slot " + slot + " for " + attendees + " attendees.");
        return null;
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        MeetingScheduler scheduler = new MeetingScheduler(new BestFitRoomSelectionStrategy());
        scheduler.addRoom(new Room("Room-A", 5));
        scheduler.addRoom(new Room("Room-B", 10));
        scheduler.addRoom(new Room("Room-C", 15));

        System.out.println("--- Starting Concurrent Meeting Booking Simulation ---");
        ExecutorService executor = Executors.newFixedThreadPool(4);

        TimeSlot slot1 = new TimeSlot(10, 12);
        TimeSlot slot2 = new TimeSlot(11, 13); // Overlaps with slot1

        // Task 1: Book Room for 4 people at 10-12
        Runnable task1 = () -> scheduler.scheduleMeeting("Alice", 4, slot1);

        // Task 2: Book Room for 8 people at 10-12 (should go to Room-B since Room-A is for 5)
        Runnable task2 = () -> scheduler.scheduleMeeting("Bob", 8, slot1);

        // Task 3: Book Room for 4 people at 11-13 (overlaps with slot1, should go to Room-C if A is taken)
        Runnable task3 = () -> scheduler.scheduleMeeting("Charlie", 4, slot2);

        // Task 4: Duplicate Alice's slot attempt by Dave (should fail if Alice gets Room-A first)
        Runnable task4 = () -> scheduler.scheduleMeeting("Dave", 4, slot1);

        executor.submit(task1);
        executor.submit(task2);
        executor.submit(task3);
        executor.submit(task4);

        executor.shutdown();
        executor.awaitTermination(2, TimeUnit.SECONDS);
        System.out.println("--- Booking Simulation Completed ---");
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
class Mutex {
  private tail: Promise<void> = Promise.resolve();

  public lock(): Promise<() => void> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const previous = this.tail;
    this.tail = previous.then(() => released);
    return previous.then(() => release);
  }
}

export class TimeSlot {
  constructor(public readonly start: number, public readonly end: number) {
    if (start >= end) {
      throw new Error("Start time must be strictly before end time.");
    }
    if (start < 0) {
      throw new Error("Time values cannot be negative.");
    }
  }

  public overlaps(other: TimeSlot): boolean {
    return this.start < other.end && other.start < this.end;
  }

  public toString(): string {
    return "[" + this.start + " - " + this.end + "]";
  }
}

export class Booking {
  constructor(
    public readonly id: string,
    public readonly room: Room,
    public readonly timeSlot: TimeSlot,
    public readonly organizer: string
  ) {}
}

export class Room {
  private readonly bookings: Booking[] = [];
  private readonly mutex = new Mutex();

  constructor(public readonly id: string, public readonly capacity: number) {
    if (capacity <= 0) {
      throw new Error("Capacity must be positive.");
    }
  }

  public async isAvailable(slot: TimeSlot): Promise<boolean> {
    const unlock = await this.mutex.lock();
    try {
      return !this.bookings.some((b) => b.timeSlot.overlaps(slot));
    } finally {
      unlock();
    }
  }

  public async book(booking: Booking): Promise<boolean> {
    const unlock = await this.mutex.lock();
    try {
      const hasOverlap = this.bookings.some((b) =>
        b.timeSlot.overlaps(booking.timeSlot)
      );
      if (hasOverlap) return false;
      this.bookings.push(booking);
      return true;
    } finally {
      unlock();
    }
  }

  public async getBookings(): Promise<Booking[]> {
    const unlock = await this.mutex.lock();
    try {
      return [...this.bookings];
    } finally {
      unlock();
    }
  }
}

export interface RoomSelectionStrategy {
  selectRoom(rooms: Room[], attendees: number, slot: TimeSlot): Promise<Room | null>;
}

export class BestFitRoomSelectionStrategy implements RoomSelectionStrategy {
  public async selectRoom(rooms: Room[], attendees: number, slot: TimeSlot): Promise<Room | null> {
    const candidates = rooms.filter((r) => r.capacity >= attendees);
    candidates.sort((a, b) => a.capacity - b.capacity);
    for (const room of candidates) {
      if (await room.isAvailable(slot)) {
        return room;
      }
    }
    return null;
  }
}

export class FirstFitRoomSelectionStrategy implements RoomSelectionStrategy {
  public async selectRoom(rooms: Room[], attendees: number, slot: TimeSlot): Promise<Room | null> {
    for (const room of rooms) {
      if (room.capacity >= attendees && (await room.isAvailable(slot))) {
        return room;
      }
    }
    return null;
  }
}

export class MeetingScheduler {
  private readonly rooms: Room[] = [];

  constructor(private readonly strategy: RoomSelectionStrategy) {}

  public addRoom(room: Room): void {
    this.rooms.push(room);
  }

  public async findAvailableRooms(slot: TimeSlot, minCapacity: number): Promise<Room[]> {
    const available: Room[] = [];
    for (const room of this.rooms) {
      if (room.capacity >= minCapacity && (await room.isAvailable(slot))) {
        available.push(room);
      }
    }
    return available;
  }

  public async scheduleMeeting(
    organizer: string,
    attendees: number,
    slot: TimeSlot
  ): Promise<Booking | null> {
    const room = await this.strategy.selectRoom(this.rooms, attendees, slot);
    if (room) {
      const bookingId = "BKG-" + Math.random().toString(36).substring(2, 10).toUpperCase();
      const booking = new Booking(bookingId, room, slot, organizer);
      if (await room.book(booking)) {
        console.log("[Scheduler] Success: Room " + room.id + " booked for " + organizer + " " + slot.toString());
        return booking;
      }
    }
    console.log("[Scheduler] Fail: No room available for " + organizer + " at slot " + slot.toString() + " for " + attendees + " attendees.");
    return null;
  }
}

// Driver Demonstration
export async function runDriver(): Promise<void> {
  console.log("--- Starting Concurrent Meeting Booking Simulation (TypeScript) ---");
  const scheduler = new MeetingScheduler(new BestFitRoomSelectionStrategy());
  scheduler.addRoom(new Room("Room-A", 5));
  scheduler.addRoom(new Room("Room-B", 10));
  scheduler.addRoom(new Room("Room-C", 15));

  const slot1 = new TimeSlot(10, 12);
  const slot2 = new TimeSlot(11, 13);

  // Trigger concurrent booking requests
  await Promise.all([
    scheduler.scheduleMeeting("Alice", 4, slot1),
    scheduler.scheduleMeeting("Bob", 8, slot1),
    scheduler.scheduleMeeting("Charlie", 4, slot2),
    scheduler.scheduleMeeting("Dave", 4, slot1)
  ]);
  console.log("--- Booking Simulation Completed (TypeScript) ---");
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import threading
import uuid
from typing import List, Optional

class TimeSlot:
    def __init__(self, start: int, end: int):
        if start >= end:
            raise ValueError("Start time must be strictly before end time.")
        if start < 0:
            raise ValueError("Time values cannot be negative.")
        self.start = start
        self.end = end

    def overlaps(self, other: 'TimeSlot') -> bool:
        return self.start < other.end and other.start < self.end

    def __str__(self) -> str:
        return f"[{self.start} - {self.end}]"

class Booking:
    def __init__(self, booking_id: str, room: 'Room', time_slot: TimeSlot, organizer: str):
        self.id = booking_id
        self.room = room
        self.time_slot = time_slot
        self.organizer = organizer

class Room:
    def __init__(self, room_id: str, capacity: int):
        if capacity <= 0:
            raise ValueError("Capacity must be positive.")
        self.id = room_id
        self.capacity = capacity
        self.bookings: List[Booking] = []
        self._lock = threading.Lock()

    def is_available(self, slot: TimeSlot) -> bool:
        with self._lock:
            return not any(b.time_slot.overlaps(slot) for b in self.bookings)

    def book(self, booking: Booking) -> bool:
        with self._lock:
            if any(b.time_slot.overlaps(booking.time_slot) for b in self.bookings):
                return False
            self.bookings.append(booking)
            return True

    def get_bookings(self) -> List[Booking]:
        with self._lock:
            return list(self.bookings)

from abc import ABC, abstractmethod

class RoomSelectionStrategy(ABC):
    @abstractmethod
    def select_room(self, rooms: List[Room], attendees: int, slot: TimeSlot) -> Optional[Room]:
        pass

class BestFitRoomSelectionStrategy(RoomSelectionStrategy):
    def select_room(self, rooms: List[Room], attendees: int, slot: TimeSlot) -> Optional[Room]:
        candidates = [r for r in rooms if r.capacity >= attendees]
        candidates.sort(key=lambda r: r.capacity)
        for room in candidates:
            if room.is_available(slot):
                return room
        return None

class FirstFitRoomSelectionStrategy(RoomSelectionStrategy):
    def select_room(self, rooms: List[Room], attendees: int, slot: TimeSlot) -> Optional[Room]:
        for room in rooms:
            if room.capacity >= attendees and room.is_available(slot):
                return room
        return None

class MeetingScheduler:
    def __init__(self, strategy: RoomSelectionStrategy):
        self.rooms: List[Room] = []
        self.strategy = strategy
        self._rooms_lock = threading.Lock()

    def add_room(self, room: Room):
        with self._rooms_lock:
            self.rooms.append(room)

    def find_available_rooms(self, slot: TimeSlot, min_capacity: int) -> List[Room]:
        with self._rooms_lock:
            return [r for r in self.rooms if r.capacity >= min_capacity and r.is_available(slot)]

    def schedule_meeting(self, organizer: str, attendees: int, slot: TimeSlot) -> Optional[Booking]:
        with self._rooms_lock:
            room = self.strategy.select_room(self.rooms, attendees, slot)

        if room:
            booking_id = f"BKG-{uuid.uuid4().hex[:8].upper()}"
            booking = Booking(booking_id, room, slot, organizer)
            if room.book(booking):
                print(f"[Scheduler] Success: Room {room.id} booked for {organizer} {slot}")
                return booking

        print(f"[Scheduler] Fail: No room available for {organizer} at slot {slot} for {attendees} attendees.")
        return None

if __name__ == "__main__":
    import time
    scheduler = MeetingScheduler(BestFitRoomSelectionStrategy())
    scheduler.add_room(Room("Room-A", 5))
    scheduler.add_room(Room("Room-B", 10))
    scheduler.add_room(Room("Room-C", 15))

    print("--- Starting Concurrent Meeting Booking Simulation (Python) ---")
    slot1 = TimeSlot(10, 12)
    slot2 = TimeSlot(11, 13)

    threads = []
    tasks = [
        ("Alice", 4, slot1),
        ("Bob", 8, slot1),
        ("Charlie", 4, slot2),
        ("Dave", 4, slot1),
    ]

    for name, attendees, slot in tasks:
        t = threading.Thread(target=scheduler.schedule_meeting, args=(name, attendees, slot))
        threads.append(t)
        t.start()

    for t in threads:
        t.join()

    print("--- Booking Simulation Completed (Python) ---")

`;
export const content: ProblemContent = {
  slug: "04-meeting-scheduler",
  quickCard: {
    kind: "lld",
    entities: [
      "MeetingScheduler",
      "Room",
      "Booking",
      "TimeSlot",
      "RoomSelectionStrategy",
      "BestFitRoomSelectionStrategy",
      "FirstFitRoomSelectionStrategy",
    ],
    patterns: [
      { pattern: "Strategy", where: "`RoomSelectionStrategy` swaps best-fit and first-fit room choice in one line at construction, keeping `MeetingScheduler` closed to change." },
      { pattern: "Value object", where: "`TimeSlot` owns the overlap test, so `Room` and `Booking` share one definition of a clash." },
      { pattern: "Fine-grained locking", where: "Each `Room` holds its own `ReentrantLock`, so different rooms book in parallel." },
    ],
    keyIdea: "The clash test is one expression in `TimeSlot`, `a.start < b.end && b.start < a.end`, so back-to-back meetings never collide. Best-fit sorts eligible rooms by capacity and takes the smallest free one, saving big rooms for big meetings.",
    hazard: "Two threads booking the same room for overlapping slots can both pass the check. `Room.book()` runs the overlap check and the insert inside that room's lock, and releases it at once on a clash.",
    extensions: [
      "Replace a room's flat booking list with an interval tree for O(log k) overlap queries once it holds thousands of meetings.",
      "Recurring meetings by expanding a rule into many `TimeSlot`s and booking all of them or none.",
      "Equipment filters such as projectors as an extra eligibility check inside `RoomSelectionStrategy`.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Two users book the same small room for overlapping slots at the same instant. Walk me through what stops a double booking.",
        answer: "Both threads may pass the isAvailable check inside BestFitRoomSelectionStrategy, because that check takes the room lock and releases it before book runs. The real guard is Room.book. It takes the room's ReentrantLock, repeats the overlap scan over bookings, and only then adds the Booking. The second thread sees the first booking, returns false, and scheduleMeeting prints a failure and returns null. The cost is that the loser gets no automatic retry.",
        level: "senior",
      },
      {
        question: "Product wants a failed booking to fall back to the next best room instead of failing. What changes?",
        answer: "Today scheduleMeeting calls selectRoom once and gives up if book returns false. I would wrap that in a short loop inside MeetingScheduler. On a false from Room.book it asks the strategy again, and it needs a way to skip rooms already tried, so I would pass an excluded set into selectRoom or filter the rooms list. The seam is the strategy interface. The cost is a bounded retry count so a hot slot cannot spin forever.",
        level: "senior",
      },
      {
        question: "Recurring weekly meetings must be all-or-nothing. How would you extend Room and MeetingScheduler?",
        answer: "Room.book only protects one slot, so a series needs a new method such as bookAll(List of Booking) on Room. It would hold the room lock once, check every TimeSlot against bookings, and add them only if none clash. A series pinned to one room is simple. A series that can use different rooms per week needs locks on several rooms, and then you must acquire them in a fixed order by room id to avoid deadlock. Failure mode is partial series if you loop over book calls.",
        level: "staff",
      },
      {
        question: "One room now holds thousands of meetings and isAvailable shows up in profiles. What do you change?",
        answer: "Room scans the whole bookings list for every check, which is O(k). I would replace the list with a TreeMap keyed by start time, and check only the floor and ceiling neighbours of the new TimeSlot, since stored bookings never overlap each other. That gives O(log k) inside the same lock and keeps the Room API unchanged. A full interval tree is only needed if overlaps were allowed. The cost is slightly more care when removing a booking.",
        level: "staff",
      },
      {
        question: "The scheduler moves to several service instances behind a load balancer. What breaks?",
        answer: "The ReentrantLock in each Room only protects one JVM, so two instances can both pass Room.book and double book. The check and insert must move to a shared store. A unique or exclusion constraint on room id plus time range in the database makes the insert itself reject the clash, and Room.book becomes a thin call that catches that error. Booking ids from UUID are already safe across processes. The cost is a network round trip per booking.",
        level: "staff",
      },
      {
        question: "How do you test the race in Room.book deterministically instead of hoping threads collide?",
        answer: "I would not rely on the executor in Main. I would write a test that calls Room.book from two threads released together with a CountDownLatch, then assert exactly one returns true and getBookings has size one. To force the stale selection case, use a fake RoomSelectionStrategy that returns a chosen Room without checking, so scheduleMeeting always reaches book. Repeat the test many times to catch lost updates. Also test back-to-back slots, which must both succeed.",
        level: "senior",
      },
      {
        question: "Why is room choice a Strategy and not a flag or a subclass of MeetingScheduler?",
        answer: "BestFitRoomSelectionStrategy and FirstFitRoomSelectionStrategy differ only in how they order and pick rooms, so they fit one small interface. A boolean flag would grow an if chain inside scheduleMeeting each time a policy appears. Subclassing the scheduler would mix booking flow with selection and make combinations hard. With Strategy, the policy is chosen in the constructor and a new rule such as equipment filters only touches a new class. The cost is one more type to wire up.",
        level: "senior",
      },
    ],
  },
  title: "Meeting Scheduler",
  order: 4,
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
              <li><strong>Dynamic Room Booking</strong>: Book meeting rooms for standard dynamic time intervals (start/end timestamp epoch).</li>
              <li><strong>Overlapping Check</strong>: Strict overlap check to prevent double-booking rooms.</li>
              <li><strong>Search Availability</strong>: Return rooms matching minimum attendance size constraints that are free during requested slots.</li>
              <li><strong>Concurrent Protection</strong>: Process concurrent booking calls gracefully, maintaining complete ticket/reservation consistency.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Dynamic Recurrence Logic</strong>: Recurring reservation rules (e.g. daily/weekly repeating meetings) are omitted to focus on structural interval scheduling.</li>
              <li><strong>No Room Equipment Configuration</strong>: Ignores specific equipment requests (projectors, smart boards, audio accessories).</li>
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
          <p>The scheduler fans out to the room fleet and the pluggable selection strategy, while each room aggregates its own bookings and owns the lock that guards them. The <code>TimeSlot</code> value object carries the overlap maths so no parent class duplicates it. Every field and method here mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Meeting Scheduler  ·  UML Class Diagram
====================================================================================

                                               ┌───────────────────────────────────────────┐
                                               │             MeetingScheduler              │
                                               ├───────────────────────────────────────────┤
                                               │ - rooms: List<Room>                       │
                                               │ - strategy: RoomSelectionStrategy         │
                                               ├───────────────────────────────────────────┤
                                               │ + scheduleMeeting(org, n, slot): Booking  │
                                               │ + findAvailableRooms(slot, cap): List     │
                                               │ + addRoom(r): void                        │
                                               └─────────────────────┬─────────────────────┘
                                                                     │
                     ┌───────────────────────────────────────────────┼─────────────────────────────────────────┐
                     │                                               │                                         │
                     ▼                                               ▼                                         ▼
  ┌────────────────────────────────────┐          ┌─────────────────────────────────────┐          ┌───────────────────────┐
  │                Room                │          │             «interface»             │          │        Booking        │
  ├────────────────────────────────────┤          │        RoomSelectionStrategy        │          ├───────────────────────┤
  │ - id: String                       │          ├─────────────────────────────────────┤          │ - id: String          │
  │ - capacity: int                    │          │ + selectRoom(rooms, n, slot): Room  │          │ - room: Room          │
  │ - bookings: List<Booking>          │          └──────────────────△──────────────────┘          │ - timeSlot: TimeSlot  │
  │ - lock: ReentrantLock              │                             ┊                             │ - organizer: String   │
  ├────────────────────────────────────┤                             ┊                             └───────────────────────┘
  │ + isAvailable(slot): bool  «sync»  │                             ┊
  │ + book(b): bool  «sync»            │                             ┊
  │ + getBookings(): List  «sync»      │                             ┊
  └────────────────────────────────────┘                             ┊
                                                          implements ┊
                                              ┌──────────────────────┴─────────────────────┐
                                              ┊                                            ┊
                           ┌──────────────────┴──────────────────┐      ┌──────────────────┴──────────────────┐
                           │    BestFitRoomSelectionStrategy     │      │    FirstFitRoomSelectionStrategy    │
                           ├─────────────────────────────────────┤      ├─────────────────────────────────────┤
                           │ + selectRoom(rooms, n, slot): Room  │      │ + selectRoom(rooms, n, slot): Room  │
                           └─────────────────────────────────────┘      └─────────────────────────────────────┘

                                                                                                 ┌──────────────────────────┐
                                                                                                 │         TimeSlot         │
                                                                                                 ├──────────────────────────┤
                                                                                                 │ - start: long            │
                                                                                                 │ - end: long              │
                                                                                                 ├──────────────────────────┤
                                                                                                 │ + overlaps(other): bool  │
                                                                                                 └──────────────────────────┘

  AHA: TimeSlot carries the overlap test  a.start < b.end && b.start < a.end,
  so Room.book() does a check-then-insert atomically under its own lock;
  different rooms book in parallel, one room never double-books.

  Legend:   ◆── composition / owns    ┄▶ uses (strategy)    △── implements

  Booking holds a Room and a TimeSlot; a Room aggregates many Bookings.
`} />
          <ul>
            <li><strong>Value object TimeSlot</strong>: it carries the interval overlap test, so <code>Room</code> and <code>Booking</code> reuse one definition of what a clash means.</li>
            <li><strong>Fine-grained locks</strong>: each <code>Room</code> holds its own <code>ReentrantLock</code>, so two different rooms can be booked in parallel while the check-then-insert on one room stays atomic.</li>
            <li><strong>Strategy seam</strong>: the controller delegates room choice to <code>RoomSelectionStrategy</code>, so best-fit and first-fit swap in without touching booking logic.</li>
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
            <li><strong>Strategy Pattern (Room Selection Strategy)</strong>:
              Decouples room selection/allocation algorithms (e.g. <code>BestFitRoomSelectionStrategy</code> vs <code>FirstFitRoomSelectionStrategy</code>) from the core <code>MeetingScheduler</code> orchestrator class. The strategy is passed to the constructor, so the policy is chosen when the scheduler is built and a new one never edits the orchestrator, in line with the Open-Closed Principle (OCP).
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>TimeSlot</code> solely evaluates time intersections. <code>Room</code> handles dynamic occupancy sets and thread synchronization. <code>MeetingScheduler</code> orchestrates room lists, delegating matching and selection to pluggable strategy instances.
            </li>
            <li><strong>State Encapsulation (ReentrantLock)</strong>:
              Reentrant locks protect internal booking structures inside each room, encapsulating the transaction safely.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Interval Overlap & Best-Fit Selection",
      icon: "∑",
      content: (
        <div className="stack-md">
          <h3>Detecting a clash: the interval overlap test</h3>
          <p>
            Two half-open intervals clash when each starts before the other ends. The single expression <code>a.start &lt; b.end &amp;&amp; b.start &lt; a.end</code> captures every overlapping case and correctly treats back-to-back meetings, where one ends exactly when the next begins, as non-overlapping. Keeping this as one line inside <code>TimeSlot</code> removes a whole class of off-by-one bugs.
          </p>
          <p>
            The simple room check scans the existing bookings for a clash, which is linear in the number of bookings on that room. When a single room holds thousands of meetings, swap the flat list for an interval tree, which answers an overlap query in logarithmic time by storing intervals keyed on start and tracking the maximum end in each subtree. The public method signature stays the same, so the upgrade is invisible to callers.
          </p>
          <h3>Choosing a room: best-fit versus first-fit</h3>
          <p>
            Best-fit sorts the capacity-eligible rooms ascending and picks the smallest free room that still seats everyone, which conserves large rooms for large meetings. First-fit simply returns the first eligible free room, trading packing efficiency for a faster answer. Because both sit behind the <code>RoomSelectionStrategy</code> interface, the policy is a one-line swap at construction time.
          </p>
          <ul>
            <li><strong>Overlap test</strong>: O(1) per comparison.</li>
            <li><strong>Room availability</strong>: O(k) over a room&rsquo;s k bookings with a list, O(log k) with an interval tree.</li>
            <li><strong>Best-fit selection</strong>: O(R log R) to sort R candidate rooms, then a scan for the first free one.</li>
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
          <h3>1. Room Allocation Flow</h3>
          <ol>
            <li>Client invokes <code>scheduleMeeting(organizer, attendees, timeSlot)</code>.</li>
            <li>The scheduler asks the <code>RoomSelectionStrategy</code> for a room. Best-fit sorts the capacity-eligible rooms ascending and returns the first one that is free for the slot, and first-fit returns the first eligible free room in list order.</li>
            <li>If a room comes back, the scheduler creates a <code>Booking</code> and calls <code>room.book()</code>:
              <ol type="a">
                <li>Acquire the targeted room's localized Reentrant lock.</li>
                <li>Evaluate interval intersections again, because the earlier availability check may be stale: <code>start1 &lt; end2 && start2 &lt; end1</code>.</li>
                <li>If another thread booked an overlapping slot first, release the lock immediately and return false, so the scheduler reports a failure and the caller can retry.</li>
                <li>Otherwise, add the booking to the room's occupancy list, release the lock, and return.</li>
              </ol>
            </li>
            <li>If no room is both big enough and free, return an explicit error notification.</li>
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
            The critical concurrency vulnerability occurs when multiple threads attempt to book the <strong>same room</strong> for overlapping intervals simultaneously. This can lead to double-bookings if the check and insertion are not performed atomically:
          </p>
          <ul>
            <li><strong>Fine-Grained Reentrant Locks</strong>: Locking individual rooms instead of the entire scheduler allows parallel booking transactions to succeed concurrently across different rooms.</li>
            <li><strong>Atomic Check and Insert</strong>: The check-then-act logic (checking overlap and inserting booking) is entirely enclosed inside the lock's scope in <code>Room.book()</code>.</li>
            <li><strong>Selection Is Only a Hint</strong>: The strategy reads <code>isAvailable()</code> under the room lock but releases it before <code>book()</code> runs, so another thread can take the slot in between. <code>book()</code> repeats the overlap check under the lock and returns false in that case, which makes <code>scheduleMeeting()</code> report a failure that the caller can retry.</li>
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
          <p>Clean reference designs showing the interval overlap test, best-fit selection, and per-room locking in Java, TypeScript, and Python.</p>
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
          <p>The meeting scheduler is the canonical interval-reservation problem: match demand to a limited set of resources over time while keeping the check-then-reserve step atomic. The same shape recurs across booking systems.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/16-hotel-booking" className="content-internal-link">Hotel Booking System</Link> reserves rooms over date ranges, the same interval overlap check at day granularity.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/06-movie-booking-bms" className="content-internal-link">Movie Booking (BookMyShow)</Link> adds seat-level locking and payment rollback on top of the reserve-then-confirm flow.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/01-parking-lot" className="content-internal-link">Parking Lot</Link> is the capacity-matching sibling where allocation is instantaneous rather than interval-based.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes best-fit and first-fit room selection swappable when the scheduler is constructed.</li>
          </ul>
          <h3>Core Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> explains how a retried booking request avoids creating duplicate reservations.</li>
          </ul>
        </div>
      ),
    },
  ],
};
