import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";

export const title = "Hotel Booking System";
export const summary = "Design a hotel booking system supporting room search by date range and type, reservation management, concurrent booking prevention, and cancellation with refund policy.";
export const category = "Commerce";
export const difficulty = 3;
export const keyFocus = "Strategy Refund & Fine-Grained Concurrent Booking";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.ReentrantLock;

enum RoomType { SINGLE, DOUBLE, SUITE }

interface CancellationStrategy {
    double calculateRefund(double paidAmount, long checkInTime, long cancelTime);
}

class FlexibleCancellationStrategy implements CancellationStrategy {
    @Override
    public double calculateRefund(double paidAmount, long checkInTime, long cancelTime) {
        long hoursToCheckIn = (checkInTime - cancelTime) / (1000 * 60 * 60);
        if (hoursToCheckIn >= 48) {
            return paidAmount; // 100% refund
        } else if (hoursToCheckIn >= 24) {
            return paidAmount * 0.5; // 50% refund
        }
        return 0.0; // No refund
    }
}

class NonRefundableCancellationStrategy implements CancellationStrategy {
    @Override
    public double calculateRefund(double paidAmount, long checkInTime, long cancelTime) {
        return 0.0; // Always 0% refund
    }
}

class Room {
    private final String id;
    private final RoomType type;
    private final double basePrice;
    private final ReentrantLock lock = new ReentrantLock();

    public Room(String id, RoomType type, double basePrice) {
        this.id = id;
        this.type = type;
        this.basePrice = basePrice;
    }

    public String getId() { return id; }
    public RoomType getType() { return type; }
    public double getBasePrice() { return basePrice; }
    public ReentrantLock getLock() { return lock; }
}

class Reservation {
    private final String id;
    private final String guestName;
    private final Room room;
    private final long checkIn;
    private final long checkOut;
    private final double cost;
    private volatile boolean cancelled = false;

    public Reservation(String id, String guest, Room room, long in, long out, double cost) {
        this.id = id;
        this.guestName = guest;
        this.room = room;
        this.checkIn = in;
        this.checkOut = out;
        this.cost = cost;
    }

    public String getId() { return id; }
    public Room getRoom() { return room; }
    public long getCheckIn() { return checkIn; }
    public long getCheckOut() { return checkOut; }
    public double getCost() { return cost; }
    public boolean isCancelled() { return cancelled; }
    public void cancel() { this.cancelled = true; }

    public boolean overlaps(long start, long end) {
        return !cancelled && checkIn < end && start < checkOut;
    }
}

class HotelBookingService {
    private final Map<String, Room> rooms = new ConcurrentHashMap<>();
    private final List<Reservation> reservations = new CopyOnWriteArrayList<>();
    private final CancellationStrategy cancellationStrategy;

    public HotelBookingService(CancellationStrategy cancellationStrategy) {
        this.cancellationStrategy = cancellationStrategy;
    }

    public void addRoom(Room r) { rooms.put(r.getId(), r); }

    public List<Room> findAvailableRooms(long checkIn, long checkOut, RoomType type) {
        List<Room> available = new ArrayList<>();
        for (Room room : rooms.values()) {
            if (room.getType() != type) continue;
            boolean isFree = true;
            for (Reservation res : reservations) {
                if (res.getRoom().getId().equals(room.getId()) && res.overlaps(checkIn, checkOut)) {
                    isFree = false;
                    break;
                }
            }
            if (isFree) {
                available.add(room);
            }
        }
        return available;
    }

    public Reservation bookRoom(String guest, String roomId, long checkIn, long checkOut) {
        Room room = rooms.get(roomId);
        if (room == null) return null;

        // Fine-grained lock per room ensures high throughput compared to global locking
        room.getLock().lock();
        try {
            // Double check availability (Check-then-Act)
            for (Reservation res : reservations) {
                if (res.getRoom().getId().equals(roomId) && res.overlaps(checkIn, checkOut)) {
                    System.out.println("[Booking Error] Room " + roomId + " is already booked for these dates!");
                    return null;
                }
            }

            long days = Math.max(1, (checkOut - checkIn) / (1000 * 60 * 60 * 24));
            double totalCost = days * room.getBasePrice();

            String resId = "RES-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
            Reservation reservation = new Reservation(resId, guest, room, checkIn, checkOut, totalCost);
            reservations.add(reservation);
            System.out.println("[Booking Success] Guest " + guest + " booked room " + roomId + " (Cost: $" + totalCost + ")");
            return reservation;
        } finally {
            room.getLock().unlock();
        }
    }

    public double cancelReservation(String reservationId, long cancelTime) {
        for (Reservation res : reservations) {
            if (res.getId().equals(reservationId)) {
                res.getRoom().getLock().lock();
                try {
                    if (res.isCancelled()) {
                        System.out.println("[Cancellation Error] Reservation already cancelled.");
                        return 0.0;
                    }
                    res.cancel();
                    double refund = cancellationStrategy.calculateRefund(res.getCost(), res.getCheckIn(), cancelTime);
                    System.out.println("[Cancellation Success] Refund processed: $" + refund + " for reservation " + reservationId);
                    return refund;
                } finally {
                    res.getRoom().getLock().unlock();
                }
            }
        }
        System.out.println("[Cancellation Error] Reservation not found.");
        return 0.0;
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== HOTEL CONCURRENT SIMULATION DRIVER ===");
        CancellationStrategy strategy = new FlexibleCancellationStrategy();
        HotelBookingService hotel = new HotelBookingService(strategy);

        Room r1 = new Room("SUITE-101", RoomType.SUITE, 250.0);
        hotel.addRoom(r1);

        long now = System.currentTimeMillis();
        long in = now + (3 * 24 * 60 * 60 * 1000);  // 3 days from now
        long out = now + (5 * 24 * 60 * 60 * 1000); // 5 days from now

        ExecutorService threadPool = Executors.newFixedThreadPool(2);
        
        // Spawn 2 parallel concurrent booking attempts for the SAME room
        threadPool.submit(() -> hotel.bookRoom("Alice", "SUITE-101", in, out));
        threadPool.submit(() -> hotel.bookRoom("Bob", "SUITE-101", in, out));

        threadPool.shutdown();
        threadPool.awaitTermination(1, TimeUnit.SECONDS);
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum RoomType { SINGLE, DOUBLE, SUITE }

export interface CancellationStrategy {
  calculateRefund(paidAmount: number, checkInTime: number, cancelTime: number): number;
}

export class FlexibleCancellationStrategy implements CancellationStrategy {
  calculateRefund(paidAmount: number, checkInTime: number, cancelTime: number): number {
    const hoursToCheckIn = (checkInTime - cancelTime) / (1000 * 60 * 60);
    if (hoursToCheckIn >= 48) {
      return paidAmount; // 100%
    } else if (hoursToCheckIn >= 24) {
      return paidAmount * 0.5; // 50%
    }
    return 0;
  }
}

export class Room {
  constructor(
    public readonly id: string,
    public readonly type: RoomType,
    public readonly basePrice: number
  ) {}
}

export class Reservation {
  private cancelled = false;

  constructor(
    public readonly id: string,
    public readonly guestName: string,
    public readonly room: Room,
    public readonly checkIn: number,
    public readonly checkOut: number,
    public readonly cost: number
  ) {}

  public isCancelled(): boolean { return this.cancelled; }
  public cancel(): void { this.cancelled = true; }

  public overlaps(start: number, end: number): boolean {
    return !this.cancelled && this.checkIn < end && start < this.checkOut;
  }
}

export class HotelBookingService {
  private rooms = new Map<string, Room>();
  private reservations: Reservation[] = [];

  constructor(private cancellationStrategy: CancellationStrategy) {}

  public addRoom(r: Room): void {
    this.rooms.set(r.id, r);
  }

  public findAvailableRooms(checkIn: number, checkOut: number, type: RoomType): Room[] {
    return Array.from(this.rooms.values()).filter((room) => {
      if (room.type !== type) return false;
      const isReserved = this.reservations.some(
        (res) => res.room.id === room.id && res.overlaps(checkIn, checkOut)
      );
      return !isReserved;
    });
  }

  public bookRoom(guest: string, roomId: string, checkIn: number, checkOut: number): Reservation | null {
    const room = this.rooms.get(roomId);
    if (!room) return null;

    // Check-then-Act protection (Double Booking Guard)
    const hasOverlap = this.reservations.some(
      (res) => res.room.id === roomId && res.overlaps(checkIn, checkOut)
    );
    if (hasOverlap) {
      console.log(\`[Booking Fails] Room \${roomId} occupied for requested dates.\`);
      return null;
    }

    const days = Math.max(1, Math.floor((checkOut - checkIn) / (1000 * 60 * 60 * 24)));
    const totalCost = days * room.basePrice;

    const resId = \`RES-\${Math.random().toString(36).substr(2, 9).toUpperCase()}\`;
    const res = new Reservation(resId, guest, room, checkIn, checkOut, totalCost);
    this.reservations.push(res);
    console.log(\`[Booking Success] Guest \${guest} booked room \${roomId} (Total: $\${totalCost})\`);
    return res;
  }

  public cancelReservation(reservationId: string, cancelTime: number): number {
    const res = this.reservations.find((r) => r.id === reservationId);
    if (res) {
      if (res.isCancelled()) {
        console.log(\`[Cancel Error] Reservation \${reservationId} already cancelled.\`);
        return 0;
      }
      res.cancel();
      const refund = this.cancellationStrategy.calculateRefund(res.cost, res.checkIn, cancelTime);
      console.log(\`[Cancel Success] Refund processed: \${refund} for reservation \${reservationId}\`);
      return refund;
    }
    console.log(\`[Cancel Error] Reservation \${reservationId} not found.\`);
    return 0;
  }
}

export function runDriver() {
  console.log("=== HOTEL TS DRIVER SIMULATION ===");
  const strategy = new FlexibleCancellationStrategy();
  const hotel = new HotelBookingService(strategy);

  hotel.addRoom(new Room("SUITE-202", RoomType.SUITE, 300));
  
  const now = Date.now();
  const inTime = now + (24 * 60 * 60 * 1000); // 1 day out
  const outTime = now + (3 * 24 * 60 * 60 * 1000); // 3 days out

  const r1 = hotel.bookRoom("John Doe", "SUITE-202", inTime, outTime);
  if (r1) {
    hotel.cancelReservation(r1.id, now); // Should yield 50% refund since it's 24 hours in advance
  }
}
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import uuid
import threading
import time
from enum import Enum

class RoomType(Enum):
    SINGLE = 1
    DOUBLE = 2
    SUITE = 3

class CancellationStrategy:
    def calculate_refund(self, paid_amount: float, check_in_time: int, cancel_time: int) -> float:
        pass

class FlexibleCancellationStrategy(CancellationStrategy):
    def calculate_refund(self, paid_amount: float, check_in_time: int, cancel_time: int) -> float:
        hours_to_checkin = (check_in_time - cancel_time) / (1000 * 60 * 60)
        if hours_to_checkin >= 48:
            return paid_amount
        elif hours_to_checkin >= 24:
            return paid_amount * 0.5
        return 0.0

class Room:
    def __init__(self, room_id: str, room_type: RoomType, base_price: float):
        self.id = room_id
        self.type = room_type
        self.base_price = base_price
        self._lock = threading.Lock()

class Reservation:
    def __init__(self, res_id: str, guest: str, room: Room, check_in: int, check_out: int, cost: float):
        self.id = res_id
        self.guest_name = guest
        self.room = room
        self.check_in = check_in
        self.check_out = check_out
        self.cost = cost
        self.cancelled = False

    def overlaps(self, start: int, end: int) -> bool:
        return not self.cancelled and self.check_in < end and start < self.check_out

class HotelBookingService:
    def __init__(self, cancellation_strategy: CancellationStrategy):
        self.rooms = {}
        self.reservations = []
        self.cancellation_strategy = cancellation_strategy

    def add_room(self, r: Room):
        self.rooms[r.id] = r

    def book_room(self, guest: str, room_id: str, check_in: int, check_out: int) -> Reservation:
        room = self.rooms.get(room_id)
        if not room:
            return None

        # Lock per room prevents global bottlenecking
        with room._lock:
            has_overlap = any(
                res.room.id == room_id and res.overlaps(check_in, check_out)
                for res in self.reservations
            )
            if has_overlap:
                print(f"[Booking Fails] Room {room_id} busy for requested slot.")
                return None

            days = max(1, int((check_out - check_in) / (1000 * 60 * 60 * 24)))
            cost = days * room.base_price
            res_id = f"RES-{uuid.uuid4().hex[:8].upper()}"
            res = Reservation(res_id, guest, room, check_in, check_out, cost)
            self.reservations.append(res)
            print(f"[Booking Success] Guest {guest} secured {room_id} (Cost: \${cost})")
            return res

    def cancel_reservation(self, res_id: str, cancel_time: int) -> float:
        res = next((r for r in self.reservations if r.id == res_id), None)
        if res:
            with res.room._lock:
                if res.cancelled:
                    print(f"[Cancellation Error] Reservation {res_id} already cancelled.")
                    return 0.0
                res.cancelled = True
                refund = self.cancellation_strategy.calculate_refund(res.cost, res.check_in, cancel_time)
                print(f"[Cancellation Success] Ejected reservation {res_id}. Refund: \${refund}")
                return refund
        print(f"[Cancellation Error] Reservation {res_id} not found.")
        return 0.0

if __name__ == "__main__":
    print("=== RUNNING HOTEL PYTHON DRIVER ===")
    strategy = FlexibleCancellationStrategy()
    hotel = HotelBookingService(strategy)
    
    r1 = Room("SUITE-303", RoomType.SUITE, 400.0)
    hotel.add_room(r1)

    now = int(time.time() * 1000)
    in_time = now + (72 * 60 * 60 * 1000)
    out_time = now + (96 * 60 * 60 * 1000)

    res = hotel.book_room("Bob", "SUITE-303", in_time, out_time)
    if res:
        hotel.cancel_reservation(res.id, now) # 100% refund since hours > 48
`;

export const content: ProblemContent = {
  slug: "16-hotel-booking",
  title: "Hotel Booking System",
  order: 16,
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
              <li><strong>Room Search & Filters</strong>: Fetch available room items matching active date ranges and type selections.</li>
              <li><strong>Overlap Interval Checker</strong>: Accurately verify check-in check-out ranges to avoid booking collisions.</li>
              <li><strong>Concurrent Booking Prevents</strong>: Optimistically or pessimistically lock rooms during reservation pipelines using fine-grained locks to prevent double-booking.</li>
              <li><strong>Structured Cancellation Strategy</strong>: Tiered cancellation refund strategies matching flexible vs non-refundable structures.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Hardware Access Key Integration</strong>: Ignores physical card key printing interfaces or lock hardware.</li>
              <li><strong>No Dynamic flight/cab Combos</strong>: Strictly manages room logs rather than third-party inventory.</li>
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
          <p>Structural layout showing relationships between hotel rooms and bookings:</p>
          <AsciiDiagram diagram={
            `
Domain Class Diagram & Entity Relationships:
======================================================

  ┌──────────────────────────────────────────────────────┐
  │                 HotelBookingService                  │
  ├──────────────────────────────────────────────────────┤
  │ - rooms: Map<String, Room>                           │
  │ - reservations: List<Reservation>                    │
  │ - cancellationStrategy: CancellationStrategy         │
  └──────────────────────────────────────────────────────┘
   │
   ├──► [has-a] 1 ── maps ──► (Many) Rooms
   ├──► [has-a] 1 ── maps ──► (Many) Reservations
   └──► [has-a] 1 ── delegates ──► (1) CancellationStrategy

  ┌──────────────────────────────────────────────────────┐
  │                     Reservation                      │
  ├──────────────────────────────────────────────────────┤
  │ - id: String                                         │
  │ - guestName: String                                  │
  │ - room: Room                                         │
  │ - checkIn: long                                      │
  │ - checkOut: long                                     │
  │ - cost: double                                       │
  │ - cancelled: boolean                                 │
  └──────────────────────────────────────────────────────┘
   │
   └──► [has-a] 1 ── references ──► (1) Room

  ┌──────────────────────────────────────────────────────┐
  │                         Room                         │
  ├──────────────────────────────────────────────────────┤
  │ - id: String                                         │
  │ - type: RoomType                                     │
  │ - basePrice: double                                  │
  │ - lock: ReentrantLock                                │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                 CancellationStrategy                 │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: FlexibleCancellationStrategy, NonRefundableCancellationStrategy

`
          } />
          <ul>
            <li><strong>Polymorphic Room Profiles</strong>: <code>Room</code> registers individual types and prices.</li>
            <li><strong>Overlapping Reservations</strong>: <code>Reservation</code> houses guest profiles, check-in indices, and overlap calculations.</li>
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
            <li><strong>Strategy Pattern (Cancellation Policy)</strong>:
              Decouples customizable refund logic (flexible tiered rates vs non-refundable locked structures) from reservation logs, adhering to Open-Closed Principle (OCP).
            </li>
            <li><strong>Interval Evaluation Pattern (Overlap Checks)</strong>:
              Encapsulating overlap formulas (<code>existingCheckIn &lt; newCheckOut && newCheckIn &lt; existingCheckOut</code>) inside entity definitions simplifies checks and adheres to SOLID SRP.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>Reservation</code> is solely responsible for checking overlaps. <code>HotelBookingService</code> registers inventory.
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
          <h3>Room Booking Pipeline</h3>
          <ol>
            <li>Caller requests search: <code>findAvailableRooms(checkIn, checkOut, type)</code>.</li>
            <li>Retrieve all rooms matching active type.</li>
            <li>Filter out rooms that have overlapping reservations in <code>[checkIn, checkOut)</code>.</li>
            <li>Caller requests booking: <code>bookRoom(guest, roomId, checkIn, checkOut)</code>.</li>
            <li>Acquire fine-grained room lock.</li>
            <li>Re-evaluate overlap safety on target room (preventing check-to-act race conditions).</li>
            <li>Deduct dynamic fees, create <code>Reservation</code> instance, release lock, and return.</li>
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
            When two guests try to book the final available suite for the exact same weekend simultaneously, race conditions can cause double-booking or double-refund cancellation vulnerabilities:
          </p>
          <ul>
            <li><strong>Fine-Grained Room Locks</strong>: Acquire locks dedicated per room instead of system-wide global block monitors, which maximizes multi-core throughput and avoids performance bottlenecks.</li>
            <li><strong>Double-Checked Lock Guard for Cancellations</strong>: Wrap cancellation validations and check-in refund processing inside active locking blocks to prevent concurrent thread double-refunding races.</li>
            <li><strong>Thread-Safe Visibility (Volatile)</strong>: Declare properties like <code>cancelled</code> as <code>volatile</code> in Java to guarantee instant memory visibility across thread caches.</li>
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
          <p>Practical reference designs showing booking security in Java, TypeScript, and Python:</p>
          <CodeTabs
            java={javaCode}
            python={pythonCode}
          />
        </div>
      ),
    },
  ],
};

