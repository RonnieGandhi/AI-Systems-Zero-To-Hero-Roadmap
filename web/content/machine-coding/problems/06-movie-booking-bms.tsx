import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";

export const title = "Movie Booking (BookMyShow)";
export const summary = "Design a movie ticket booking system supporting concurrent seat reservations, preventing double-booking, and handling payment failure with rollback.";
export const category = "Commerce";
export const difficulty = 4;
export const keyFocus = "Concurrency, Transactional Locks";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.ReentrantLock;

enum SeatCategory { SILVER, GOLD, VIP }
enum SeatStatus { AVAILABLE, RESERVED, BOOKED }
enum BookingState { PENDING, CONFIRMED, CANCELLED, EXPIRED }

interface PricingStrategy {
    double calculatePrice(SeatCategory category, boolean isWeekend);
}

class DynamicPricingStrategy implements PricingStrategy {
    @Override
    public double calculatePrice(SeatCategory category, boolean isWeekend) {
        double base = switch (category) {
            case SILVER -> 100.0;
            case GOLD -> 150.0;
            case VIP -> 250.0;
        };
        return isWeekend ? base * 1.25 : base;
    }
}

class Seat {
    private final String id;
    private final SeatCategory category;
    private SeatStatus status = SeatStatus.AVAILABLE;
    private long reservationTime = 0;
    private final ReentrantLock lock = new ReentrantLock();

    public Seat(String id, SeatCategory category) {
        this.id = id;
        this.category = category;
    }

    public String getId() { return id; }
    public SeatCategory getCategory() { return category; }
    public ReentrantLock getLock() { return lock; }

    public SeatStatus getStatus(long ttlMs) {
        if (status == SeatStatus.RESERVED && (System.currentTimeMillis() - reservationTime > ttlMs)) {
            status = SeatStatus.AVAILABLE;
            reservationTime = 0;
        }
        return status;
    }

    public boolean reserve(long ttlMs) {
        if (getStatus(ttlMs) == SeatStatus.AVAILABLE) {
            status = SeatStatus.RESERVED;
            reservationTime = System.currentTimeMillis();
            return true;
        }
        return false;
    }

    public void book() {
        if (status == SeatStatus.RESERVED) {
            status = SeatStatus.BOOKED;
            reservationTime = 0;
        }
    }

    public void release() {
        if (status == SeatStatus.RESERVED) {
            status = SeatStatus.AVAILABLE;
            reservationTime = 0;
        }
    }
}

class Show {
    private final String id;
    private final String movie;
    private final boolean isWeekend;
    private final Map<String, Seat> seats = new ConcurrentHashMap<>();

    public Show(String id, String movie, boolean isWeekend, int silverCount, int goldCount, int vipCount) {
        this.id = id;
        this.movie = movie;
        this.isWeekend = isWeekend;
        int idx = 1;
        for (int i = 0; i < silverCount; i++) {
            String sid = "S" + idx++;
            seats.put(sid, new Seat(sid, SeatCategory.SILVER));
        }
        for (int i = 0; i < goldCount; i++) {
            String sid = "S" + idx++;
            seats.put(sid, new Seat(sid, SeatCategory.GOLD));
        }
        for (int i = 0; i < vipCount; i++) {
            String sid = "S" + idx++;
            seats.put(sid, new Seat(sid, SeatCategory.VIP));
        }
    }

    public String getId() { return id; }
    public String getMovie() { return movie; }
    public boolean isWeekend() { return isWeekend; }
    public Map<String, Seat> getSeats() { return seats; }
}

class Booking {
    private final String id;
    private final Show show;
    private final List<Seat> seats;
    private final double amount;
    private BookingState state = BookingState.PENDING;
    private final long createdAt;

    public Booking(String id, Show show, List<Seat> seats, double amount) {
        this.id = id;
        this.show = show;
        this.seats = seats;
        this.amount = amount;
        this.createdAt = System.currentTimeMillis();
    }

    public String getId() { return id; }
    public Show getShow() { return show; }
    public List<Seat> getSeats() { return seats; }
    public double getAmount() { return amount; }
    public BookingState getState() { return state; }
    public long getCreatedAt() { return createdAt; }

    public synchronized void confirm() {
        if (state == BookingState.PENDING) {
            state = BookingState.CONFIRMED;
            for (Seat seat : seats) {
                seat.book();
            }
        }
    }

    public synchronized void cancel(BookingState reason) {
        if (state == BookingState.PENDING) {
            state = reason;
            for (Seat seat : seats) {
                seat.release();
            }
        }
    }
}

class BookingService {
    private final Map<String, Booking> bookings = new ConcurrentHashMap<>();
    private final PricingStrategy pricingStrategy = new DynamicPricingStrategy();
    private final long ttlMs;

    public BookingService(long ttlMs) {
        this.ttlMs = ttlMs;
    }

    public Booking createBooking(Show show, List<String> seatIds) {
        List<Seat> targetSeats = new ArrayList<>();
        for (String id : seatIds) {
            Seat s = show.getSeats().get(id);
            if (s == null) return null;
            targetSeats.add(s);
        }

        // Lock sorting to prevent Deadlocks
        targetSeats.sort(Comparator.comparing(Seat::getId));

        List<Seat> acquired = new ArrayList<>();
        boolean success = true;

        for (Seat seat : targetSeats) {
            seat.getLock().lock();
            try {
                if (seat.reserve(ttlMs)) {
                    acquired.add(seat);
                } else {
                    success = false;
                    break;
                }
            } finally {
                seat.getLock().unlock();
            }
        }

        if (!success) {
            for (Seat seat : acquired) {
                seat.getLock().lock();
                try {
                    seat.release();
                } finally {
                    seat.getLock().unlock();
                }
            }
            return null;
        }

        double totalAmount = 0;
        for (Seat seat : targetSeats) {
            totalAmount += pricingStrategy.calculatePrice(seat.getCategory(), show.isWeekend());
        }

        String bookingId = "BKG-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        Booking booking = new Booking(bookingId, show, targetSeats, totalAmount);
        bookings.put(bookingId, booking);
        return booking;
    }

    public boolean confirmBooking(String bookingId) {
        Booking booking = bookings.get(bookingId);
        if (booking == null) return false;

        synchronized (booking) {
            if (booking.getState() != BookingState.PENDING) return false;
            if (System.currentTimeMillis() - booking.getCreatedAt() > ttlMs) {
                booking.cancel(BookingState.EXPIRED);
                return false;
            }
            booking.confirm();
            return true;
        }
    }

    public void cancelBooking(String bookingId) {
        Booking booking = bookings.get(bookingId);
        if (booking == null) return;
        synchronized (booking) {
            booking.cancel(BookingState.CANCELLED);
        }
    }

    public void cleanupExpiredBookings() {
        for (Booking booking : bookings.values()) {
            synchronized (booking) {
                if (booking.getState() == BookingState.PENDING &&
                    (System.currentTimeMillis() - booking.getCreatedAt() > ttlMs)) {
                    booking.cancel(BookingState.EXPIRED);
                }
            }
        }
    }
}

// ─── DRIVER CLASS ──────────────────────────────────────────────────────────
public class BMSDriver {
    public static void main(String[] args) throws Exception {
        System.out.println("=== MOVIE TICKET BOOKING (BMS) SIMULATION ===");
        BookingService service = new BookingService(1500); // 1.5 seconds TTL for fast demo
        Show avengersWeekend = new Show("SHOW-101", "Avengers: Endgame", true, 5, 3, 2);

        System.out.println("Show Created: " + avengersWeekend.getMovie() + " (Weekend: " + avengersWeekend.isWeekend() + ")");

        // User A tries to reserve S1, S2
        Booking bookingA = service.createBooking(avengersWeekend, Arrays.asList("S1", "S2"));
        System.out.println("User A Reserved S1, S2 -> Booking ID: " + bookingA.getId() + ", Amount: $" + bookingA.getAmount());

        // Concurrent Thread trying to reserve S2, S3 (should fail due to S2 being reserved)
        ExecutorService executor = Executors.newFixedThreadPool(2);
        Future<Booking> userBTask = executor.submit(() -> service.createBooking(avengersWeekend, Arrays.asList("S2", "S3")));

        Booking bookingB = userBTask.get();
        System.out.println("User B Attempt to reserve S2, S3 -> Result: " + (bookingB != null ? bookingB.getId() : "FAILED (Conflict - Rollback worked)"));

        // User A pays and confirms booking
        boolean confirmedA = service.confirmBooking(bookingA.getId());
        System.out.println("User A Payment Confirmation -> " + (confirmedA ? "SUCCESS" : "FAILED"));

        // User C reserves S4, S5
        Booking bookingC = service.createBooking(avengersWeekend, Arrays.asList("S4", "S5"));
        System.out.println("User C Reserved S4, S5 -> Booking ID: " + bookingC.getId() + ", Pending Payment...");

        // Wait to simulate TTL expiry
        System.out.println("Waiting 2 seconds for User C's hold to expire...");
        Thread.sleep(2000);

        service.cleanupExpiredBookings();
        System.out.println("Booking C State: " + bookingC.getState());

        // User D tries S4, S5 now
        Booking bookingD = service.createBooking(avengersWeekend, Arrays.asList("S4", "S5"));
        System.out.println("User D tries S4, S5 (after C expired) -> Result: " + (bookingD != null ? "SUCCESS (Booking ID: " + bookingD.getId() + ")" : "FAILED"));

        executor.shutdown();
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum SeatCategory { SILVER = "SILVER", GOLD = "GOLD", VIP = "VIP" }
export enum SeatStatus { AVAILABLE = "AVAILABLE", RESERVED = "RESERVED", BOOKED = "BOOKED" }
export enum BookingState { PENDING = "PENDING", CONFIRMED = "CONFIRMED", CANCELLED = "CANCELLED", EXPIRED = "EXPIRED" }

export interface PricingStrategy {
  calculatePrice(category: SeatCategory, isWeekend: boolean): number;
}

export class DynamicPricingStrategy implements PricingStrategy {
  public calculatePrice(category: SeatCategory, isWeekend: boolean): number {
    let base = 100;
    if (category === SeatCategory.GOLD) base = 150;
    if (category === SeatCategory.VIP) base = 250;
    return isWeekend ? base * 1.25 : base;
  }
}

export class Seat {
  private status: SeatStatus = SeatStatus.AVAILABLE;
  private reservationTime = 0;

  constructor(
    public readonly id: string,
    public readonly category: SeatCategory
  ) {}

  public getStatus(ttlMs: number): SeatStatus {
    if (this.status === SeatStatus.RESERVED && Date.now() - this.reservationTime > ttlMs) {
      this.status = SeatStatus.AVAILABLE;
      this.reservationTime = 0;
    }
    return this.status;
  }

  public reserve(ttlMs: number): boolean {
    if (this.getStatus(ttlMs) === SeatStatus.AVAILABLE) {
      this.status = SeatStatus.RESERVED;
      this.reservationTime = Date.now();
      return true;
    }
    return false;
  }

  public book(): void {
    if (this.status === SeatStatus.RESERVED) {
      this.status = SeatStatus.BOOKED;
      this.reservationTime = 0;
    }
  }

  public release(): void {
    if (this.status === SeatStatus.RESERVED) {
      this.status = SeatStatus.AVAILABLE;
      this.reservationTime = 0;
    }
  }
}

export class Show {
  public seats: Map<string, Seat> = new Map();

  constructor(
    public readonly id: string,
    public readonly movie: string,
    public readonly isWeekend: boolean,
    silverCount: number,
    goldCount: number,
    vipCount: number
  ) {
    let idx = 1;
    for (let i = 0; i < silverCount; i++) {
      const sid = "S" + idx++;
      this.seats.set(sid, new Seat(sid, SeatCategory.SILVER));
    }
    for (let i = 0; i < goldCount; i++) {
      const sid = "S" + idx++;
      this.seats.set(sid, new Seat(sid, SeatCategory.GOLD));
    }
    for (let i = 0; i < vipCount; i++) {
      const sid = "S" + idx++;
      this.seats.set(sid, new Seat(sid, SeatCategory.VIP));
    }
  }
}

export class Booking {
  public state: BookingState = BookingState.PENDING;
  public readonly createdAt: number = Date.now();

  constructor(
    public readonly id: string,
    public readonly show: Show,
    public readonly seats: Seat[],
    public readonly amount: number
  ) {}

  public confirm(): void {
    if (this.state === BookingState.PENDING) {
      this.state = BookingState.CONFIRMED;
      this.seats.forEach((s) => s.book());
    }
  }

  public cancel(reason: BookingState): void {
    if (this.state === BookingState.PENDING) {
      this.state = reason;
      this.seats.forEach((s) => s.release());
    }
  }
}

export class BookingService {
  private bookings: Map<string, Booking> = new Map();
  private pricingStrategy: PricingStrategy = new DynamicPricingStrategy();

  constructor(private readonly ttlMs: number) {}

  public createBooking(show: Show, seatIds: string[]): Booking | null {
    const targetSeats: Seat[] = [];
    for (const id of seatIds) {
      const s = show.seats.get(id);
      if (!s) return null;
      targetSeats.push(s);
    }

    // Lock Sorting mechanism (Alphabetical ids)
    targetSeats.sort((a, b) => a.id.localeCompare(b.id));

    const acquired: Seat[] = [];
    let success = true;

    for (const s of targetSeats) {
      if (s.reserve(this.ttlMs)) {
        acquired.push(s);
      } else {
        success = false;
        break;
      }
    }

    if (!success) {
      acquired.forEach((s) => s.release());
      return null;
    }

    let totalAmount = 0;
    targetSeats.forEach((s) => {
      totalAmount += this.pricingStrategy.calculatePrice(s.category, show.isWeekend);
    });

    const bookingId = "BKG-" + Math.random().toString(36).substring(2, 10).toUpperCase();
    const booking = new Booking(bookingId, show, targetSeats, totalAmount);
    this.bookings.set(bookingId, booking);
    return booking;
  }

  public confirmBooking(bookingId: string): boolean {
    const booking = this.bookings.get(bookingId);
    if (!booking) return false;

    if (booking.state !== BookingState.PENDING) return false;
    if (Date.now() - booking.createdAt > this.ttlMs) {
      booking.cancel(BookingState.EXPIRED);
      return false;
    }

    booking.confirm();
    return true;
  }

  public cancelBooking(bookingId: string): void {
    const booking = this.bookings.get(bookingId);
    if (booking) {
      booking.cancel(BookingState.CANCELLED);
    }
  }

  public cleanupExpiredBookings(): void {
    this.bookings.forEach((booking) => {
      if (booking.state === BookingState.PENDING && Date.now() - booking.createdAt > this.ttlMs) {
        booking.cancel(BookingState.EXPIRED);
      }
    });
  }
}

// ─── DRIVER EXECUTION ───────────────────────────────────────────────────────
export function runDriver() {
  console.log("=== MOVIE TICKET BOOKING DRIVER ===");
  const service = new BookingService(1500); // 1.5 seconds TTL
  const show = new Show("SHOW-101", "Inception", true, 5, 2, 1);

  const bookingA = service.createBooking(show, ["S1", "S2"]);
  console.log("Booking A created for S1, S2. Amount:", bookingA ? bookingA.amount : "FAILED");

  const bookingB = service.createBooking(show, ["S2", "S3"]);
  console.log("Booking B created for S2, S3 (should fail due to S2 being held):", bookingB ? "SUCCESS" : "FAILED (Conflict rollback verified)");

  const confirmed = service.confirmBooking(bookingA!.id);
  console.log("Booking A Payment confirmation status:", confirmed ? "CONFIRMED" : "EXPIRED/FAILED");

  const bookingC = service.createBooking(show, ["S4", "S5"]);
  console.log("Booking C created for S4, S5. Pending payment...");

  setTimeout(() => {
    service.cleanupExpiredBookings();
    console.log("After 2s delay, Booking C state is:", bookingC!.state);
    
    const bookingD = service.createBooking(show, ["S4", "S5"]);
    console.log("Booking D tries to take S4, S5 now:", bookingD ? "SUCCESS" : "FAILED");
  }, 2000);
}
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import time
import uuid
import threading
from enum import Enum

class SeatCategory(Enum):
    SILVER = 1
    GOLD = 2
    VIP = 3

class SeatStatus(Enum):
    AVAILABLE = 1
    RESERVED = 2
    BOOKED = 3

class BookingState(Enum):
    PENDING = 1
    CONFIRMED = 2
    CANCELLED = 3
    EXPIRED = 4

class PricingStrategy:
    def calculate_price(self, category: SeatCategory, is_weekend: bool) -> float:
        pass

class DynamicPricingStrategy(PricingStrategy):
    def calculate_price(self, category: SeatCategory, is_weekend: bool) -> float:
        if category == SeatCategory.SILVER:
            base = 100.0
        elif category == SeatCategory.GOLD:
            base = 150.0
        else:
            base = 250.0
        return base * 1.25 if is_weekend else base

class Seat:
    def __init__(self, seat_id: str, category: SeatCategory):
        self.id = seat_id
        self.category = category
        self.status = SeatStatus.AVAILABLE
        self.reservation_time = 0.0
        self.lock = threading.Lock()

    def get_status(self, ttl_ms: float) -> SeatStatus:
        if self.status == SeatStatus.RESERVED and (time.time() * 1000 - self.reservation_time > ttl_ms):
            self.status = SeatStatus.AVAILABLE
            self.reservation_time = 0.0
        return self.status

    def reserve(self, ttl_ms: float) -> bool:
        if self.get_status(ttl_ms) == SeatStatus.AVAILABLE:
            self.status = SeatStatus.RESERVED
            self.reservation_time = time.time() * 1000
            return True
        return False

    def book(self):
        if self.status == SeatStatus.RESERVED:
            self.status = SeatStatus.BOOKED
            self.reservation_time = 0.0

    def release(self):
        if self.status == SeatStatus.RESERVED:
            self.status = SeatStatus.AVAILABLE
            self.reservation_time = 0.0

class Show:
    def __init__(self, show_id: str, movie: str, is_weekend: bool, silver_count: int, gold_count: int, vip_count: int):
        self.id = show_id
        self.movie = movie
        self.is_weekend = is_weekend
        self.seats = {}
        idx = 1
        for _ in range(silver_count):
            sid = f"S{idx}"
            self.seats[sid] = Seat(sid, SeatCategory.SILVER)
            idx += 1
        for _ in range(gold_count):
            sid = f"S{idx}"
            self.seats[sid] = Seat(sid, SeatCategory.GOLD)
            idx += 1
        for _ in range(vip_count):
            sid = f"S{idx}"
            self.seats[sid] = Seat(sid, SeatCategory.VIP)
            idx += 1

class Booking:
    def __init__(self, booking_id: str, show: Show, seats: list[Seat], amount: float):
        self.id = booking_id
        self.show = show
        self.seats = seats
        self.amount = amount
        self.state = BookingState.PENDING
        self.created_at = time.time() * 1000
        self.lock = threading.Lock()

    def confirm(self):
        with self.lock:
            if self.state == BookingState.PENDING:
                self.state = BookingState.CONFIRMED
                for s in self.seats:
                    s.book()

    def cancel(self, reason: BookingState):
        with self.lock:
            if self.state == BookingState.PENDING:
                self.state = reason
                for s in self.seats:
                    s.release()

class BookingService:
    def __init__(self, ttl_ms: float):
        self.ttl_ms = ttl_ms
        self.bookings = {}
        self.pricing_strategy = DynamicPricingStrategy()

    def create_booking(self, show: Show, seat_ids: list[str]) -> Booking | None:
        target_seats = []
        for sid in seat_ids:
            s = show.seats.get(sid)
            if not s:
                return None
            target_seats.append(s)

        # Sort seats to prevent deadlock
        target_seats.sort(key=lambda s: s.id)

        acquired = []
        success = True

        for s in target_seats:
            s.lock.acquire()
            try:
                if s.reserve(self.ttl_ms):
                    acquired.append(s)
                else:
                    success = False
                    break
            finally:
                s.lock.release()

        if not success:
            for s in acquired:
                with s.lock:
                    s.release()
            return None

        total_amount = sum(self.pricing_strategy.calculate_price(s.category, show.is_weekend) for s in target_seats)
        booking_id = f"BKG-{uuid.uuid4().hex[:8].upper()}"
        booking = Booking(booking_id, show, target_seats, total_amount)
        self.bookings[booking_id] = booking
        return booking

    def confirm_booking(self, booking_id: str) -> bool:
        booking = self.bookings.get(booking_id)
        if not booking:
            return False
        with booking.lock:
            if booking.state != BookingState.PENDING:
                return False
            if time.time() * 1000 - booking.created_at > self.ttl_ms:
                booking.cancel(BookingState.EXPIRED)
                return False
            booking.confirm()
            return True

    def cancel_booking(self, booking_id: str):
        booking = self.bookings.get(booking_id)
        if booking:
            booking.cancel(BookingState.CANCELLED)

    def cleanup_expired_bookings(self):
        for booking in self.bookings.values():
            with booking.lock:
                if booking.state == BookingState.PENDING and (time.time() * 1000 - booking.created_at > self.ttl_ms):
                    booking.cancel(BookingState.EXPIRED)

if __name__ == "__main__":
    print("=== RUNNING BMS PYTHON DRIVER ===")
    service = BookingService(1500) # 1.5 seconds hold
    show = Show("SHOW-99", "Gladiator II", True, 4, 2, 1)

    # User A tries to reserve S1, S2
    booking_a = service.create_booking(show, ["S1", "S2"])
    print(f"User A holds S1, S2 -> Booking ID: {booking_a.id}, Total: \${booking_a.amount}")

    # User B tries S2, S3 (should fail)
    booking_b = service.create_booking(show, ["S2", "S3"])
    print(f"User B holds S2, S3 -> Result: {'SUCCESS' if booking_b else 'FAILED (Conflict Rollback verified)'}")

    # User A pays and confirms
    res = service.confirm_booking(booking_a.id)
    print(f"User A checkout -> {'SUCCESS' if res else 'FAILED'}")

    # User C reserves S3, S4
    booking_c = service.create_booking(show, ["S3", "S4"])
    print(f"User C holds S3, S4 -> Booking ID: {booking_c.id}. Waiting to expire...")

    time.sleep(2.0)
    service.cleanup_expired_bookings()
    print(f"User C booking state after timeout -> {booking_c.state.name}")

    # User D takes S3, S4 now
    booking_d = service.create_booking(show, ["S3", "S4"])
    print(f"User D holds S3, S4 -> Result: {'SUCCESS' if booking_d else 'FAILED'}")
`;

export const content: ProblemContent = {
  slug: "06-movie-booking-bms",
  title: "Movie Booking (BookMyShow)",
  order: 6,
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
              <li><strong>Dynamic Seat Layout</strong>: Model various categories (Silver, Gold, VIP) and individual seat layout allocations.</li>
              <li><strong>Dynamic Weekend/Peak Pricing</strong>: Support dynamic seat pricing strategies dynamically responding to show weekend peaks.</li>
              <li><strong>Two-Phase Reservations</strong>: Prevent instant double-booking. Seats are held (RESERVED) with a dynamic TTL (e.g., 10 minutes) allowing transaction flow.</li>
              <li><strong>Fail-Safe Multi-Seat Rollback</strong>: Acquire multiple locks systematically (sorted to prevent deadlocks) and run rolling rollbacks if any single seat fails.</li>
              <li><strong>Transactional Expiry Cleanup</strong>: Automatically release seat holds back to AVAILABLE upon payment expiration or client cancellation.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Third-Party Payment Integrations</strong>: External credit cards or webhooks are simulated via standard synchronous/asynchronous checkout states.</li>
              <li><strong>No Real Database Integration</strong>: All storage is localized to in-memory safe data structures.</li>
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
          <p>Structural blueprint showing entities and reservation states:</p>
          <AsciiDiagram diagram={
            `
Domain Class Diagram & Entity Relationships:
======================================================

  ┌──────────────────────────────────────────────────────┐
  │                       Booking                        │
  ├──────────────────────────────────────────────────────┤
  │ - id: String                                         │
  │ - show: Show                                         │
  │ - seats: List<Seat>                                  │
  │ - amount: double                                     │
  │ - state: BookingState                                │
  │ - createdAt: long                                    │
  └──────────────────────────────────────────────────────┘
   │
   ├──► [has-a] 1 ── links ──► (Many) Seats
   ├──► [has-a] 1 ── links ──► (1) BookingState
   ├──► [has-a] 1 ── links ──► (1) CONFIRMED
   └──► [has-a] 1 ── links ──► (1) EXPIRED

  ┌──────────────────────────────────────────────────────┐
  │                         Seat                         │
  ├──────────────────────────────────────────────────────┤
  │ - id: String                                         │
  │ - category: SeatCategory                             │
  │ - status: SeatStatus                                 │
  │ - reservationTime: long                              │
  │ - lock: ReentrantLock                                │
  └──────────────────────────────────────────────────────┘
   │
   ├──► [has-a] 1 ── possesses ──► (1) ReentrantLock
   ├──► [has-a] 1 ── possesses ──► (1) SeatStatus
   ├──► [has-a] 1 ── possesses ──► (1) RESERVED
   └──► [has-a] 1 ── possesses ──► (1) BOOKED

  ┌──────────────────────────────────────────────────────┐
  │                         Show                         │
  ├──────────────────────────────────────────────────────┤
  │ - id: String                                         │
  │ - movie: String                                      │
  │ - isWeekend: boolean                                 │
  │ - seats: Map<String, Seat>                           │
  └──────────────────────────────────────────────────────┘
   │
   ├──► [has-a] 1 ── maps ──► (Many) Seats
   ├──► [has-a] 1 ── maps ──► (1) Gold
   └──► [has-a] 1 ── maps ──► (1) VIP

  ┌──────────────────────────────────────────────────────┐
  │                    BookingService                    │
  ├──────────────────────────────────────────────────────┤
  │ - bookings: Map<String, Booking>                     │
  │ - pricingStrategy: PricingStrategy                   │
  │ - ttlMs: long                                        │
  └──────────────────────────────────────────────────────┘
   │
   └──► [has-a] 1 ── utilizes ──► (1) PricingStrategy

  ┌──────────────────────────────────────────────────────┐
  │                      BMSDriver                       │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                   PricingStrategy                    │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: DynamicPricingStrategy

`
          } />
          <ul>
            <li><strong>Fine-Grained Concurrency Lock</strong>: Each <code>Seat</code> contains a dedicated mutex lock, allowing localized concurrency checks without locking the entire theater or show.</li>
            <li><strong>Strategy Encapsulation</strong>: decoupled pricing strategy processes amounts based on seat categories and dates.</li>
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
            <li><strong>Strategy Pattern (Dynamic Pricing)</strong>:
              Implemented via <code>PricingStrategy</code> interface and concrete <code>DynamicPricingStrategy</code> to allow easy adjustment of price calculators without modifying core models.
            </li>
            <li><strong>State Pattern (Booking State Machine)</strong>:
              Booking states (PENDING, CONFIRMED, EXPIRED, CANCELLED) transition predictably, ensuring seat state operations (reserve, book, release) match the transaction state flow.
            </li>
            <li><strong>Deadlock Prevention via Lock Ordering</strong>:
              Avoids deadlocks by sorting the requested seat IDs alphabetically prior to acquiring locks. This guarantees that concurrent threads requesting overlapping seats acquire locks in the exact same sequence.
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
          <h3>Two-Phase Booking Pipeline</h3>
          <ol>
            <li>Client invokes <code>createBooking(show, seatIds)</code>.</li>
            <li>System retrieves target seats. To avoid deadlocks, it sorts the seats by ID.</li>
            <li>System attempts to lock and reserve each seat in order:
              <ol type="a">
                <li>If the seat is AVAILABLE (or its reservation expired), transition to RESERVED and set <code>reservationTime = now</code>.</li>
                <li>If any seat fails reservation, trigger an immediate rollback: release all seats acquired in this transaction.</li>
              </ol>
            </li>
            <li>Generate a temporary <code>Booking</code> instance with status <code>PENDING</code>.</li>
            <li>On payment checkout success, call <code>confirm()</code> on the booking to transition seats to <code>BOOKED</code>.</li>
            <li>On payment timeout or cancellation, call <code>cancel(EXPIRED/CANCELLED)</code> to release all held seats back to <code>AVAILABLE</code>.</li>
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
            In high-demand ticket sales, multiple threads seek to book overlapping seat selections simultaneously:
          </p>
          <ul>
            <li><strong>Fine-Grained Seat Locks</strong>: Individual reentrant locks protect status changes at the seat level, keeping throughput high compared to synchronizing the global service.</li>
            <li><strong>Deterministic Lock Sorting</strong>: Sorting requested seat IDs (e.g. S1 before S2) eliminates circular wait conditions, making the system 100% deadlock-proof under concurrent requests.</li>
            <li><strong>Concurrent HashMaps</strong>: Store booking references safely to handle thread-safe insertions and quick reads.</li>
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
          <p>Clean reference designs showing transactional booking mechanics and thread-safety in Java, TypeScript, and Python:</p>
          <CodeTabs
            java={javaCode}
            python={pythonCode}
          />
        </div>
      ),
    },
  ],
};

