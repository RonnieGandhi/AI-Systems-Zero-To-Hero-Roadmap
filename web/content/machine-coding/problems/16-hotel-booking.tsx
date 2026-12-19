import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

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
    private final Map<String, Reservation> reservationsById = new ConcurrentHashMap<>();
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
            reservationsById.put(resId, reservation);
            System.out.println("[Booking Success] Room " + roomId + " booked (Cost: $" + totalCost + ")");
            return reservation;
        } finally {
            room.getLock().unlock();
        }
    }

    public double cancelReservation(String reservationId, long cancelTime) {
        Reservation res = reservationsById.get(reservationId);
        if (res == null) {
            System.out.println("[Cancellation Error] Reservation not found.");
            return 0.0;
        }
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

        // Cancellation finds the reservation through the id index, not a ledger scan
        long day = 24L * 60 * 60 * 1000;
        Reservation later = hotel.bookRoom("Carol", "SUITE-101", out + day, out + 2 * day);
        System.out.println("Cancel by id refund: " + String.format("%.2f", hotel.cancelReservation(later.getId(), now)));
        System.out.println("Cancel unknown id refund: " + String.format("%.2f", hotel.cancelReservation("RES-NOPE", now)));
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

export class NonRefundableCancellationStrategy implements CancellationStrategy {
  calculateRefund(paidAmount: number, checkInTime: number, cancelTime: number): number {
    return 0; // Always 0% refund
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
  private reservationsById = new Map<string, Reservation>();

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
    this.reservationsById.set(resId, res);
    console.log(\`[Booking Success] Guest \${guest} booked room \${roomId} (Total: $\${totalCost})\`);
    return res;
  }

  public cancelReservation(reservationId: string, cancelTime: number): number {
    const res = this.reservationsById.get(reservationId);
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

  // Cancellation finds the reservation through the id index, not a ledger scan
  const day = 24 * 60 * 60 * 1000;
  const later = hotel.bookRoom("Carol", "SUITE-202", outTime + day, outTime + 2 * day);
  if (later) {
    console.log("Cancel by id refund: " + hotel.cancelReservation(later.id, now).toFixed(2));
  }
  console.log("Cancel unknown id refund: " + hotel.cancelReservation("RES-NOPE", now).toFixed(2));
}


// Run the demo (directly executable).
runDriver();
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

class NonRefundableCancellationStrategy(CancellationStrategy):
    def calculate_refund(self, paid_amount: float, check_in_time: int, cancel_time: int) -> float:
        return 0.0  # Always 0% refund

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
        self.reservations_by_id = {}
        self.cancellation_strategy = cancellation_strategy

    def add_room(self, r: Room):
        self.rooms[r.id] = r

    def find_available_rooms(self, check_in: int, check_out: int, room_type: RoomType) -> list:
        return [
            room for room in self.rooms.values()
            if room.type == room_type and not any(
                res.room.id == room.id and res.overlaps(check_in, check_out)
                for res in self.reservations
            )
        ]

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
            self.reservations_by_id[res_id] = res
            print(f"[Booking Success] Guest {guest} secured {room_id} (Cost: \${cost})")
            return res

    def cancel_reservation(self, res_id: str, cancel_time: int) -> float:
        res = self.reservations_by_id.get(res_id)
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

    # Cancellation finds the reservation through the id index, not a ledger scan
    day = 24 * 60 * 60 * 1000
    later = hotel.book_room("Carol", "SUITE-303", out_time + day, out_time + 2 * day)
    if later:
        print(f"Cancel by id refund: {hotel.cancel_reservation(later.id, now):.2f}")
    print(f"Cancel unknown id refund: {hotel.cancel_reservation('RES-NOPE', now):.2f}")
`;

export const content: ProblemContent = {
  slug: "16-hotel-booking",
  quickCard: {
    kind: "lld",
    entities: [
      "HotelBookingService",
      "Room",
      "Reservation",
      "RoomType",
      "CancellationStrategy",
      "FlexibleCancellationStrategy",
      "NonRefundableCancellationStrategy",
    ],
    patterns: [
      { pattern: "Strategy", where: "`CancellationStrategy` swaps flexible and non-refundable refund rules without touching the service." },
      { pattern: "Interval evaluation", where: "`Reservation.overlaps` hides the half-open overlap test, which keeps the service loop trivial." },
      { pattern: "Per-room fine-grained lock", where: "A `ReentrantLock` lives on each `Room`, so bookings for different rooms run in parallel." },
    ],
    keyIdea: "Treat each stay as the half-open range `[checkIn, checkOut)`. Overlap means `existingCheckIn < newCheckOut && newCheckIn < existingCheckOut`, so a same-day checkout and check-in is not a conflict.",
    hazard: "Two guests both see the last room free, then both book it. `bookRoom` takes the room's lock and re-scans for overlap inside it before adding the `Reservation`. `cancelled` is `volatile` and cancel runs under that lock.",
    extensions: [
      "Add a new refund tier such as a 7-day window as one more `CancellationStrategy`, with no change to the service.",
      "Index reservations per room in a sorted structure so overlap checks stop scanning the whole ledger.",
      "Multi-room bookings: lock the rooms in sorted id order to avoid deadlock, as the wallet design does.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Alice and Bob book the same suite for the same dates at the same moment. What guarantees only one succeeds?",
        answer: "bookRoom() takes the per room ReentrantLock from Room.getLock(), then rescans the reservations list with Reservation.overlaps() inside that lock before adding. The first thread finds no overlap and adds its Reservation. The second waits for the lock, rescans, sees the new reservation overlap, prints the booking error and returns null. The earlier findAvailableRooms() call is only advisory, so the rescan under the lock is what really protects the room.",
        level: "senior",
      },
      {
        question: "A guest checks out on the 5th and another checks in on the 5th. Why is that allowed, and how would you test the boundary?",
        answer: "Reservation.overlaps() uses a half open range, so it returns checkIn < end && start < checkOut. With a checkout equal to the new start, the second test is false and there is no conflict. A unit test books one room for days 3 to 5, then 5 to 7, and expects both to succeed. A third test books 4 to 6 and expects null. Also test a cancelled reservation, because overlaps() ignores cancelled ones.",
        level: "senior",
      },
      {
        question: "How do you test the refund tiers without waiting for real days to pass?",
        answer: "cancelReservation() takes cancelTime as an argument and passes it with getCheckIn() into CancellationStrategy.calculateRefund(), so no clock is read there. A test books a stay, then cancels at 50 hours before, 30 hours before and 10 hours before, and expects 100 percent, 50 percent and zero from FlexibleCancellationStrategy. The same test with NonRefundableCancellationStrategy expects zero every time. Booking still reads real time in the driver, but the tests build checkIn values directly.",
        level: "senior",
      },
      {
        question: "Two threads cancel the same reservation at once, and a third books the same dates right after. Walk through what each sees.",
        answer: "cancelReservation() locks res.getRoom().getLock() before checking isCancelled(). The first thread sets cancelled and computes the refund. The second then sees cancelled true and returns 0.0 with an already cancelled message, so the refund is paid once. The booking thread needs the same room lock, so it either runs before the cancel and fails the overlap check, or after and succeeds. It can never see a half cancelled state.",
        level: "staff",
      },
      {
        question: "Overlap checks scan the whole reservations list. What breaks at 10x, and how would you fix it?",
        answer: "bookRoom() and findAvailableRooms() both loop over the global CopyOnWriteArrayList and compare room ids, so each call costs O of all reservations, including cancelled ones. Every add also copies the whole array. Keep a per Room sorted map by check in, like a TreeMap, and check only the floor and higher neighbors in O of log n. Then the lock only covers one room's map. Cancelled entries could be removed there. Migration means moving the ledger into Room.",
        level: "staff",
      },
      {
        question: "Add multi room bookings, such as two adjoining suites for a family. What changes and what is the failure mode?",
        answer: "Add a bookRooms() method that takes a list of room ids, sorts them by id and locks each Room in that order, then rescans for each room and adds all reservations or none. Sorting is what prevents two guests booking the same pair in opposite order from deadlocking. The failure mode without sorting is a cycle where each holds one lock and waits for the other. Partial success must roll back before unlocking.",
        level: "staff",
      },
      {
        question: "Why is refund policy a CancellationStrategy and not an enum switch in the service?",
        answer: "FlexibleCancellationStrategy and NonRefundableCancellationStrategy differ only in turning paid amount and the time gap into a refund. HotelBookingService receives one in its constructor, so cancelReservation() stays the same when a seven day tier or a loyalty rule is added as a new class. The limit is that the strategy is chosen per service, not per reservation, so a rate plan chosen at booking time would require storing the strategy on the Reservation.",
        level: "senior",
      },
    ],
  },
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
              <li><strong>Concurrent Booking Prevention</strong>: Lock each room pessimistically during booking with a fine-grained lock to prevent double-booking.</li>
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
          <p>The service owns the room inventory and reservation ledger and delegates refund maths to a pluggable cancellation strategy. Each room carries its own lock so bookings for different rooms never contend, and each reservation knows how to test its own date overlap. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Hotel Booking System  ·  UML Class Diagram
========================================================================================================

                                        ┌──────────────────────────────────────────────────┐
                                        │               HotelBookingService                │
                                        ├──────────────────────────────────────────────────┤
                                        │ - rooms: Map<String, Room>                       │
                                        │ - reservations: List<Reservation>  «+ id index»  │
                                        │ - cancellationStrategy: CancellationStrategy     │
                                        ├──────────────────────────────────────────────────┤
                                        │ + findAvailableRooms(in, out, type): List<Room>  │
                                        │ + bookRoom(guest, roomId, in, out): Reservation  │
                                        │ + cancelReservation(resId, time): double         │
                                        └─────────────────────────┬────────────────────────┘
                                                                  │
                 ┌────────────────────────────────────────────────┼───────────────────────────────────────────────────────┐
                 │ owns                                           │ ledger                                                │ delegates
                 ▼                                                ▼                                                       ▼
  ┌─────────────────────────────┐        ┌────────────────────────────────────────────────┐        ┌────────────────────────────────────────────┐
  │            Room             │        │                  Reservation                   │        │                «interface»                 │
  ├─────────────────────────────┤        ├────────────────────────────────────────────────┤        │            CancellationStrategy            │
  │ - id: String                │        │ - id: String                                   │        ├────────────────────────────────────────────┤
  │ - type: RoomType            │        │ - guestName: String                            │        │ + calculateRefund(paid, in, time): double  │
  │ - basePrice: double         │        │ - room: Room                                   │        └───────────────────△────────────────────────┘
  │ - lock: ReentrantLock       │        │ - checkIn, checkOut: long                      │                            ┊
  ├─────────────────────────────┤        │ - cost: double                                 │                            ┊
  │ + getLock(): ReentrantLock  │        │ - cancelled: boolean                           │                            ┊
  └─────────────────────────────┘        ├────────────────────────────────────────────────┤                            ┊
                                         │ + overlaps(start, end): bool  «AHA half-open»  │                            ┊
                                         │ + cancel(): void                               │                            ┊
                                         └────────────────────────────────────────────────┘                            ┊
                                                                                                                       ┊ implements
                                                                                                            ┌──────────┴────────────────┐
                                                                                                            ┊                           ┊
                                                                                     ┌────────────────────────────────┐     ┌───────────────────────────────────┐
                                                                                     │  FlexibleCancellationStrategy  │     │ NonRefundableCancellationStrategy │
                                                                                     ├────────────────────────────────┤     ├───────────────────────────────────┤
                                                                                     │ + calculateRefund(..): double  │     │ + calculateRefund(..): double     │
                                                                                     └────────────────────────────────┘     └───────────────────────────────────┘

   ┌──────────────────────────┐
   │          «enum»          │
   │         RoomType         │
   ├──────────────────────────┤
   │ SINGLE / DOUBLE / SUITE  │
   └──────────────────────────┘

  AHA: lock lives on Room, not the service, so different rooms book in parallel.
  Commit re-checks overlap under the lock to close the check-then-act race.

  Legend:   ◆── owns    ──▶ references    △── implements interface    ·· uses enum
`} />
          <ul>
            <li><strong>Per-room locking</strong>: the lock lives on <code>Room</code>, not the service, so concurrent bookings for different rooms run fully in parallel.</li>
            <li><strong>Self-describing intervals</strong>: <code>Reservation.overlaps</code> encapsulates the half-open interval test, keeping the service loop trivial.</li>
            <li><strong>Swappable refund policy</strong>: <code>CancellationStrategy</code> isolates refund rules so flexible and non-refundable tiers coexist without touching the service.</li>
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
      type: "algorithm",
      title: "Algorithm: Interval Overlap & Check-Then-Act Booking",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Two sub-problems sit at the heart of this design: deciding whether two date ranges collide, and committing a booking safely when many guests race for the same room. Both have a clean, standard answer.</p>
          <h3>Half-Open Interval Overlap</h3>
          <p>Treat every stay as the half-open range <code>[checkIn, checkOut)</code>. Two ranges overlap when <code>existingCheckIn &lt; newCheckOut</code> and <code>newCheckIn &lt; existingCheckOut</code>. The half-open convention is the aha moment: a guest checking out on the same morning another checks in does not count as a conflict, which is exactly how real hotels turn rooms over.</p>
          <h3>Safe Commit Under Contention</h3>
          <ol>
            <li>Read the room and compute an optimistic availability scan without holding a lock, so searches stay cheap.</li>
            <li>Acquire the per-room lock before committing.</li>
            <li><strong>Re-scan under the lock</strong>: this second check closes the check-then-act window where two threads both saw the room free a moment earlier.</li>
            <li>Create the reservation, append it to the ledger, and release the lock.</li>
          </ol>
          <p>The re-check inside the lock is what makes the difference between a demo and a correct system: without it, two concurrent bookings can both pass the first scan and double-book the same night.</p>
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
            <li>Price the stay as whole nights times the room's base price, create the <code>Reservation</code>, release the lock, and return it.</li>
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
            <li><strong>Locked Cancellation Guard</strong>: Cancellation checks the <code>cancelled</code> flag and sets it while holding the room's lock, so two concurrent cancels cannot both pay out a refund.</li>
            <li><strong>Thread-Safe Visibility (Volatile)</strong>: Declare properties like <code>cancelled</code> as <code>volatile</code> in Java to guarantee instant memory visibility across thread caches.</li>
            <li><strong>Lock-free searches</strong>: <code>findAvailableRooms</code> takes no lock, so its answer can be stale by the time a guest books, which is why <code>bookRoom</code> re-checks under the lock.</li>
            <li><strong>Other languages</strong>: the Python blueprint uses a <code>threading.Lock</code> per room like Java. The TypeScript blueprint has no locks because a single-threaded event loop runs each method to completion.</li>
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
          <p>Practical reference designs showing fine-grained locking and pluggable refund policies in Java, TypeScript, and Python.</p>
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
          <p>Hotel booking is the canonical interval-reservation problem, so it shares its core with any system that reserves a scarce resource across a time window or a seat map.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/04-meeting-scheduler" className="content-internal-link">Meeting Scheduler</Link> solves the same interval-overlap problem for calendar slots instead of nights.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/06-movie-booking-bms" className="content-internal-link">Movie Ticket Booking (BookMyShow)</Link> applies the same concurrent-reservation guard to seats.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/12-library-management" className="content-internal-link">Library Management System</Link> reserves scarce copies with the same overlap and availability logic.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes the cancellation and refund policy swappable.</li>
          </ul>
        </div>
      ),
    },
  ],
};

