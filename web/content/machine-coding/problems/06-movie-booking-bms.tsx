import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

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
    private String holderId = null; // id of the booking that currently owns the hold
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
            holderId = null;
        }
        return status;
    }

    public boolean reserve(long ttlMs, String bookingId) {
        if (getStatus(ttlMs) == SeatStatus.AVAILABLE) {
            status = SeatStatus.RESERVED;
            reservationTime = System.currentTimeMillis();
            holderId = bookingId;
            return true;
        }
        return false;
    }

    // Only the booking that owns the hold may book or release it. A stale booking whose hold
    // lapsed and was re-reserved by someone else finds holderId changed and does nothing.
    public void book(String bookingId) {
        lock.lock();
        try {
            if (status == SeatStatus.RESERVED && bookingId.equals(holderId)) {
                status = SeatStatus.BOOKED;
                reservationTime = 0;
            }
        } finally {
            lock.unlock();
        }
    }

    public void release(String bookingId) {
        lock.lock();
        try {
            if (status == SeatStatus.RESERVED && bookingId.equals(holderId)) {
                status = SeatStatus.AVAILABLE;
                reservationTime = 0;
                holderId = null;
            }
        } finally {
            lock.unlock();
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
                seat.book(id);
            }
        }
    }

    public synchronized void cancel(BookingState reason) {
        if (state == BookingState.PENDING) {
            state = reason;
            for (Seat seat : seats) {
                seat.release(id);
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

        // Sorted by id so overlapping requests try the same seat first (seat locks never nest)
        targetSeats.sort(Comparator.comparing(Seat::getId));

        String bookingId = "BKG-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        List<Seat> acquired = new ArrayList<>();
        boolean success = true;

        for (Seat seat : targetSeats) {
            seat.getLock().lock();
            try {
                if (seat.reserve(ttlMs, bookingId)) {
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
                seat.release(bookingId);
            }
            return null;
        }

        double totalAmount = 0;
        for (Seat seat : targetSeats) {
            totalAmount += pricingStrategy.calculatePrice(seat.getCategory(), show.isWeekend());
        }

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

        // User D re-reserves S4, S5 lazily, before any cleanup sweep has run
        Booking bookingD = service.createBooking(avengersWeekend, Arrays.asList("S4", "S5"));
        System.out.println("User D tries S4, S5 (after C expired) -> Result: " + (bookingD != null ? "SUCCESS (Booking ID: " + bookingD.getId() + ")" : "FAILED"));

        // The late sweep expires C, but must not clear D's hold because D owns the seats now
        service.cleanupExpiredBookings();
        System.out.println("Booking C State: " + bookingC.getState());
        System.out.println("User D Payment Confirmation after C's cleanup -> " + (service.confirmBooking(bookingD.getId()) ? "SUCCESS (hold survived)" : "FAILED"));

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
  private holderId: string | null = null; // id of the booking that owns the hold

  constructor(
    public readonly id: string,
    public readonly category: SeatCategory
  ) {}

  public getStatus(ttlMs: number): SeatStatus {
    if (this.status === SeatStatus.RESERVED && Date.now() - this.reservationTime > ttlMs) {
      this.status = SeatStatus.AVAILABLE;
      this.reservationTime = 0;
      this.holderId = null;
    }
    return this.status;
  }

  public reserve(ttlMs: number, bookingId: string): boolean {
    if (this.getStatus(ttlMs) === SeatStatus.AVAILABLE) {
      this.status = SeatStatus.RESERVED;
      this.reservationTime = Date.now();
      this.holderId = bookingId;
      return true;
    }
    return false;
  }

  // Only the booking that owns the hold may book or release it. A stale booking whose hold
  // lapsed and was re-reserved by someone else finds holderId changed and does nothing.
  public book(bookingId: string): void {
    if (this.status === SeatStatus.RESERVED && this.holderId === bookingId) {
      this.status = SeatStatus.BOOKED;
      this.reservationTime = 0;
    }
  }

  public release(bookingId: string): void {
    if (this.status === SeatStatus.RESERVED && this.holderId === bookingId) {
      this.status = SeatStatus.AVAILABLE;
      this.reservationTime = 0;
      this.holderId = null;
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
      this.seats.forEach((s) => s.book(this.id));
    }
  }

  public cancel(reason: BookingState): void {
    if (this.state === BookingState.PENDING) {
      this.state = reason;
      this.seats.forEach((s) => s.release(this.id));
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

    // Sorted by id so overlapping requests try the same seat first
    targetSeats.sort((a, b) => a.id.localeCompare(b.id));

    const bookingId = "BKG-" + Math.random().toString(36).substring(2, 10).toUpperCase();
    const acquired: Seat[] = [];
    let success = true;

    for (const s of targetSeats) {
      if (s.reserve(this.ttlMs, bookingId)) {
        acquired.push(s);
      } else {
        success = false;
        break;
      }
    }

    if (!success) {
      acquired.forEach((s) => s.release(bookingId));
      return null;
    }

    let totalAmount = 0;
    targetSeats.forEach((s) => {
      totalAmount += this.pricingStrategy.calculatePrice(s.category, show.isWeekend);
    });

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
    // D re-reserves S4, S5 lazily, before any cleanup sweep has run
    const bookingD = service.createBooking(show, ["S4", "S5"]);
    console.log("Booking D tries to take S4, S5 now:", bookingD ? "SUCCESS" : "FAILED");

    // The late sweep expires C, but must not clear D's hold because D owns the seats now
    service.cleanupExpiredBookings();
    console.log("After 2s delay, Booking C state is:", bookingC!.state);
    console.log("Booking D payment after C's cleanup:", service.confirmBooking(bookingD!.id) ? "SUCCESS (hold survived)" : "FAILED");
  }, 2000);
}


// Run the demo (directly executable).
runDriver();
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
        self.holder_id = None  # id of the booking that owns the hold
        self.lock = threading.Lock()

    def get_status(self, ttl_ms: float) -> SeatStatus:
        if self.status == SeatStatus.RESERVED and (time.time() * 1000 - self.reservation_time > ttl_ms):
            self.status = SeatStatus.AVAILABLE
            self.reservation_time = 0.0
            self.holder_id = None
        return self.status

    def reserve(self, ttl_ms: float, booking_id: str) -> bool:
        if self.get_status(ttl_ms) == SeatStatus.AVAILABLE:
            self.status = SeatStatus.RESERVED
            self.reservation_time = time.time() * 1000
            self.holder_id = booking_id
            return True
        return False

    # Only the booking that owns the hold may book or release it. A stale booking whose hold
    # lapsed and was re-reserved by someone else finds holder_id changed and does nothing.
    def book(self, booking_id: str):
        with self.lock:
            if self.status == SeatStatus.RESERVED and self.holder_id == booking_id:
                self.status = SeatStatus.BOOKED
                self.reservation_time = 0.0

    def release(self, booking_id: str):
        with self.lock:
            if self.status == SeatStatus.RESERVED and self.holder_id == booking_id:
                self.status = SeatStatus.AVAILABLE
                self.reservation_time = 0.0
                self.holder_id = None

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
        # Reentrant: callers (confirm_booking / cleanup) hold this lock, then call
        # confirm()/cancel() which re-acquire it. Java intrinsic locks are reentrant;
        # Python's Lock is not, so use RLock to match the intended semantics.
        self.lock = threading.RLock()

    def confirm(self):
        with self.lock:
            if self.state == BookingState.PENDING:
                self.state = BookingState.CONFIRMED
                for s in self.seats:
                    s.book(self.id)

    def cancel(self, reason: BookingState):
        with self.lock:
            if self.state == BookingState.PENDING:
                self.state = reason
                for s in self.seats:
                    s.release(self.id)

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

        # Sorted by id so overlapping requests try the same seat first (seat locks never nest)
        target_seats.sort(key=lambda s: s.id)

        booking_id = f"BKG-{uuid.uuid4().hex[:8].upper()}"
        acquired = []
        success = True

        for s in target_seats:
            s.lock.acquire()
            try:
                if s.reserve(self.ttl_ms, booking_id):
                    acquired.append(s)
                else:
                    success = False
                    break
            finally:
                s.lock.release()

        if not success:
            for s in acquired:
                s.release(booking_id)
            return None

        total_amount = sum(self.pricing_strategy.calculate_price(s.category, show.is_weekend) for s in target_seats)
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

    # User D re-reserves S3, S4 lazily, before any cleanup sweep has run
    booking_d = service.create_booking(show, ["S3", "S4"])
    print(f"User D holds S3, S4 -> Result: {'SUCCESS' if booking_d else 'FAILED'}")

    # The late sweep expires C, but must not clear D's hold because D owns the seats now
    service.cleanup_expired_bookings()
    print(f"User C booking state after timeout -> {booking_c.state.name}")
    print(f"User D checkout after C's cleanup -> {'SUCCESS (hold survived)' if service.confirm_booking(booking_d.id) else 'FAILED'}")
`;

export const content: ProblemContent = {
  slug: "06-movie-booking-bms",
  quickCard: {
    kind: "lld",
    entities: [
      "BookingService",
      "Show",
      "Seat",
      "Booking",
      "BookingState",
      "PricingStrategy",
      "DynamicPricingStrategy",
    ],
    patterns: [
      { pattern: "Strategy", where: "`PricingStrategy` with `DynamicPricingStrategy` prices by seat category and weekend flag without touching core models." },
      { pattern: "Enum state machine", where: "`BookingState` moves PENDING to CONFIRMED, CANCELLED or EXPIRED through guarded `Booking` methods, with no State classes." },
      { pattern: "Fine-grained locking", where: "Each `Seat` has its own lock, held for its check-and-reserve, so two threads never both reserve one seat." },
    ],
    keyIdea: "A two-phase hold. `createBooking()` locks and reserves seats one by one and rolls back every seat already held on the first failure, so group holds are all or nothing. `confirm()` then flips RESERVED seats to BOOKED after payment.",
    hazard: "Two threads reserving one seat, or a stale cancel freeing a re-reserved seat. Reserve runs under the seat lock, and each seat records its holding booking id so only the owner can book or release it.",
    extensions: [
      "Surge or festival pricing as one more `PricingStrategy` implementation.",
      "An idempotency key on `confirmBooking()` so a retried payment cannot book the same seats twice.",
      "Run `cleanupExpiredBookings()` on a schedule so expired holds are released eagerly, not only lazily on read.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Two users ask for overlapping seats, S1 with S2 and S2 with S3. Walk through what happens.",
        answer: "createBooking() sorts each target list by seat id, then locks, reserves and unlocks one seat at a time. Both threads try S2 at some point, and Seat.reserve() under that seat lock lets only one succeed. The loser sets success to false, breaks, and releases every seat in acquired using its own bookingId, then returns null. The winner keeps its hold. Nothing nests, so no deadlock is possible.",
        level: "senior",
      },
      {
        question: "Add surge pricing for festival days. What is the smallest change?",
        answer: "I write a SurgePricingStrategy that implements PricingStrategy and returns a multiplied price. BookingService currently builds its own DynamicPricingStrategy in a final field, so I would first inject the strategy through the constructor. Then createBooking() stays the same. The catch is that calculatePrice() only receives category and isWeekend, so a festival rule needs a richer argument such as the Show, which changes the interface and the existing implementation.",
        level: "senior",
      },
      {
        question: "User C's hold expires lazily, user D re-reserves the same seats, then the cleanup sweep runs. Why is D safe?",
        answer: "Seat.getStatus(ttlMs) flips an expired RESERVED seat back to AVAILABLE, so D's reserve() succeeds and stores D's bookingId in holderId. When cleanupExpiredBookings() later calls cancel(EXPIRED) on C, each Seat.release(C id) sees holderId is different and does nothing. C becomes EXPIRED while D's seats stay RESERVED. Without the holderId check the stale cancel would silently free D's seats.",
        level: "senior",
      },
      {
        question: "How do you test the expiry race without sleeping?",
        answer: "The code calls System.currentTimeMillis() directly in Seat and in BookingService, so a test has to sleep. I would inject a Clock or a LongSupplier into Seat, Booking and BookingService, then use a fake whose time the test advances. The scenario is reserve with C, advance past the ttl, reserve with D, run cleanupExpiredBookings(), and assert that C is EXPIRED and D can confirm. It runs in milliseconds and never flakes.",
        level: "senior",
      },
      {
        question: "confirmBooking() checks the booking age, but seats track their own reservation time. Can those disagree?",
        answer: "Yes. Seat.reserve() stamps reservationTime inside the lock, but the Booking constructor sets createdAt a little later. In that small window the seat hold can lapse and D can take the seat while confirmBooking() still passes its age check for C. confirm() then marks C CONFIRMED but Seat.book(id) ignores it because holderId changed. That is a defect. The fix is to have confirm verify every seat is still owned and report failure otherwise.",
        level: "staff",
      },
      {
        question: "The service moves to many app servers with a shared database. What in this design stops working?",
        answer: "Seat ReentrantLock, the synchronized Booking monitor, and the in memory bookings map all live in one JVM, so two servers could both reserve S2. The check and flip in Seat.reserve() becomes a conditional update in the database, such as set status RESERVED where status is AVAILABLE or the hold is past its expiry, and rows affected tells you who won. The sorted order and rollback loop in createBooking() stay, now across transactions.",
        level: "staff",
      },
      {
        question: "Payment is retried by the client and the gateway calls confirm twice. What does the current code do?",
        answer: "The second confirmBooking() sees the state is no longer PENDING and returns false, because Booking.confirm() only acts on PENDING under the booking monitor. So seats are not double booked, but the caller gets a failure for what was really a success. I would return true when the state is already CONFIRMED and key the call on a payment id, so a retry is an idempotent success and a different payment is rejected.",
        level: "staff",
      },
      {
        question: "Why enum BookingState with guarded methods and not a State Pattern per state?",
        answer: "Booking has four states and only three transitions, all starting from PENDING, and confirm() and cancel() each guard on that single check. State classes would add four types to protect one if statement. I would switch if states gained their own behavior, such as a payment pending state with a retry count, or refund steps after CONFIRMED. Then cancel() would differ per state and the guard would no longer be one line.",
        level: "staff",
      },
    ],
  },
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
              <li><strong>Fail-Safe Multi-Seat Rollback</strong>: Reserve the requested seats one at a time in sorted id order, each under its own seat lock, and release the seats already held if any single seat fails.</li>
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
          <p>The service holds the live bookings and a pricing strategy, and it drives the two-phase reservation across shows and their seats. Each seat owns a lock and a small status state machine, while a booking owns its own state machine over the seats it holds. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Movie Booking (BookMyShow)  ·  UML Class Diagram
====================================================================================================

                                                        ┌──────────────────────────────────────────┐
                                                        │              BookingService              │
                                                        ├──────────────────────────────────────────┤
                                                        │ - bookings: Map<String, Booking>         │
                                                        │ - pricingStrategy: PricingStrategy       │
                                                        │ - ttlMs: long                            │
                                                        ├──────────────────────────────────────────┤
                                                        │ + createBooking(show, seatIds): Booking  │
                                                        │ + confirmBooking(id): bool               │
                                                        │ + cancelBooking(id): void                │
                                                        │ + cleanupExpiredBookings(): void         │
                                                        └─────────────────────┬────────────────────┘
                                                                              │
                  ┌───────────────────────────────────────┬───────────────────┴────────────────────┬──────────────────────────────────────────────┐
                  │                                       │                                        │                                              │
                  ▼                                       ▼                                        ▼                                              ▼
  ┌───────────────────────────────┐        ┌─────────────────────────────┐        ┌─────────────────────────────────┐        ┌─────────────────────────────────────────┐
  │             Seat              │        │            Show             │        │             Booking             │        │               «interface»               │
  ├───────────────────────────────┤        ├─────────────────────────────┤        ├─────────────────────────────────┤        │             PricingStrategy             │
  │ - id: String                  │        │ - id: String                │        │ - id: String                    │        ├─────────────────────────────────────────┤
  │ - category: SeatCategory      │        │ - movie: String             │        │ - show: Show                    │        │ + calculatePrice(cat, weekend): double  │
  │ - status: SeatStatus          │        │ - isWeekend: boolean        │        │ - seats: List<Seat>             │        └─────────────────────────────────────────┘
  │ - reservationTime: long       │        │ - seats: Map<String, Seat>  │        │ - amount: double                │                             △
  │ - holderId: String            │        └─────────────────────────────┘        │ - state: BookingState           │                             ┊
  │ - lock: ReentrantLock         │        └─────────────────────────────┘        │ - state: BookingState           │                             ┊
  ├───────────────────────────────┤                                               │ - createdAt: long               │                             ┊
  │ + reserve(ttl, bookingId): bool│                                               ├─────────────────────────────────┤                             ┊
  │ + book(bookingId): void       │                                               │ + confirm(): void  «sync»       │                             ┊
  │ + release(bookingId): void    │                                               │ + cancel(reason): void  «sync»  │                             ┊
  │ + getStatus(ttl): SeatStatus  │                                               └─────────────────────────────────┘                             ┊
  └───────────────────────────────┘                                                                                                               ┊
                                                                                                                                                  ┊
                                                                                                                                                  ┊
                                                                                                                                                  ┊
                                                                                                                                                  ┊ implements
                                                                                                                                                  ┊
                                                                                                                                                  ┊
                                                                                                                             ┌─────────────────────────────────────────┐
                                                                                                                             │         DynamicPricingStrategy          │
                                                                                                                             ├─────────────────────────────────────────┤
                                                                                                                             │ + calculatePrice(cat, weekend): double  │
                                                                                                                             └─────────────────────────────────────────┘

  ┌──────────────┐        ┌────────────┐        ┌──────────────┐
  │    «enum»    │        │   «enum»   │        │    «enum»    │
  │ SeatCategory │        │ SeatStatus │        │ BookingState │
  ├──────────────┤        ├────────────┤        ├──────────────┤
  │ SILVER       │        │ AVAILABLE  │        │ PENDING      │
  │ GOLD         │        │ RESERVED   │        │ CONFIRMED    │
  │ VIP          │        │ BOOKED     │        │ CANCELLED    │
  └──────────────┘        └────────────┘        │ EXPIRED      │
                                                └──────────────┘

  AHA: createBooking() sorts seat ids, then locks, reserves and unlocks one
  seat at a time, so no thread holds two seat locks and two groups fighting for
  S5,S6 both try S5 first, and any failure rolls back every seat already held.
  Reserved seats expire by TTL, so abandoned holds self-heal.

  Legend:   ◆── composition / owns    ┄▶ uses (strategy)    △── implements    ·· depends on enum

  Seat uses SeatCategory + SeatStatus; Booking uses BookingState.
`} />
          <ul>
            <li><strong>Per-seat lock and status</strong>: each <code>Seat</code> carries its own <code>ReentrantLock</code> and moves through AVAILABLE, RESERVED, and BOOKED, so contention stays at one seat rather than the whole show.</li>
            <li><strong>Booking state machine</strong>: a <code>Booking</code> transitions PENDING to CONFIRMED, CANCELLED, or EXPIRED, and each transition drives the matching seat operation.</li>
            <li><strong>Pricing seam</strong>: the service delegates to <code>PricingStrategy</code>, so weekend or surge pricing changes only the concrete strategy.</li>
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
              Implemented via the <code>PricingStrategy</code> interface and the concrete <code>DynamicPricingStrategy</code>, so price calculation can change without modifying <code>Seat</code>, <code>Show</code> or <code>Booking</code>. <code>BookingService</code> creates the strategy in a field initializer, so choosing another rule is a one-line change there or a constructor parameter.
            </li>
            <li><strong>Enum-Driven State Machine (Booking Lifecycle)</strong>:
              <code>BookingState</code> (PENDING, CONFIRMED, EXPIRED, CANCELLED) is changed only through <code>Booking.confirm()</code> and <code>cancel()</code>, which act only while the booking is PENDING and then call <code>Seat.book(id)</code> or <code>Seat.release(id)</code> with its own booking id. This is a guarded enum and not the State Pattern, because there are no state classes. <code>SeatStatus</code> works the same way.
            </li>
            <li><strong>Sorted Seat Order (Not Deadlock Prevention Here)</strong>:
              <code>createBooking()</code> sorts the requested seats by id, but it locks, reserves and unlocks one seat at a time, so no thread ever holds two seat locks and a circular wait cannot form with or without the sort. What the sort buys is a fair contest between overlapping groups. If two groups both want S5 and S6, both try S5 first, so one wins S5 and goes on to S6 while the other fails at S5 and rolls back. Without the sort each group could hold one seat the other needs, and both would fail.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Atomic Multi-Seat Hold with Ordered Locking",
      icon: "∑",
      content: (
        <div className="stack-md">
          <h3>Holding several seats atomically</h3>
          <p>
            A group booking must grab every requested seat or none at all. The reservation walks the seats one by one, locks each, and tries to flip it from AVAILABLE to RESERVED. The moment one seat is already taken, it stops and releases every seat it had already grabbed in this attempt, so no partial hold ever leaks. This is the all-or-nothing property, applied in memory rather than through a database transaction.
          </p>
          <h3>Why the seats are sorted first</h3>
          <p>
            The seat lock is held only while one seat is checked and flipped to RESERVED, and then it is released before the next seat is touched. No thread ever holds two seat locks, so a circular wait cannot form and the sort is not what prevents deadlock here. What stops double booking is that the check and the flip happen under that one seat&rsquo;s lock, so two threads can never both reserve the same seat.
          </p>
          <p>
            The sort still earns its one line of cost. Two people both asking for seats five and six would otherwise be able to reserve one seat each and then fail on the other&rsquo;s seat, so neither gets a booking even though one of them could have won both. With sorted ids both try seat five first, so exactly one wins it and proceeds to seat six, while the other fails on the contested seat and rolls back whatever it held. The sort would become essential for deadlock avoidance if a design ever held several seat locks at once while waiting for more.
          </p>
          <ol>
            <li>Resolve seat ids to seat objects, then sort them by id.</li>
            <li>Lock, reserve and unlock each seat in order, tracking the ones acquired.</li>
            <li>On the first failure, release all acquired seats and return nothing.</li>
            <li>On full success, create a PENDING booking and start the hold timer.</li>
          </ol>
          <h3>Time-to-live holds instead of a cleanup sweep</h3>
          <p>
            A reserved seat records the moment it was held. Any later read of its status that finds the hold older than the time-to-live treats the seat as free again, so an abandoned checkout self-heals even before the background cleanup pass runs. This lazy expiry keeps seats from being locked up forever by users who never pay.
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
          <h3>Two-Phase Booking Pipeline</h3>
          <ol>
            <li>Client invokes <code>createBooking(show, seatIds)</code>.</li>
            <li>System retrieves target seats and sorts them by ID, so overlapping requests try the same seat first.</li>
            <li>System attempts to lock, reserve and unlock each seat in order:
              <ol type="a">
                <li>If the seat is AVAILABLE (or its reservation expired), transition to RESERVED and set <code>reservationTime = now</code> and <code>holderId</code> to the new booking&rsquo;s id.</li>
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
            <li><strong>Fine-Grained Seat Locks</strong>: Each <code>Seat</code> has its own <code>ReentrantLock</code>, taken in <code>createBooking()</code> around the status check and the flip to RESERVED, and the seat takes the same lock inside <code>book()</code> and <code>release()</code>. Because the check and the flip happen under one seat lock, two threads can never both reserve the same seat, and that is what prevents double booking. Seat locks keep throughput high compared to synchronizing the whole service.</li>
            <li><strong>One Seat Lock at a Time</strong>: <code>createBooking()</code> sorts the seat IDs, but it locks, reserves and unlocks each seat in turn, so no thread holds two seat locks and no circular wait can form. That is the &ldquo;do not nest locks&rdquo; fix from <Link prefetch={false} href="/machine-coding/design-patterns/deadlockavoidance" className="content-internal-link">Deadlock Prevention and Lock Ordering</Link>. The sort makes overlapping groups try the same seat first so one of them wins, and it would be essential if a design ever held several seat locks together.</li>
            <li><strong>Per-Booking Monitor</strong>: <code>confirmBooking()</code>, <code>cancelBooking()</code> and <code>cleanupExpiredBookings()</code> synchronize on the <code>Booking</code>, so one booking cannot be confirmed and expired at the same moment. Those paths call <code>Seat.book(id)</code> and <code>Seat.release(id)</code>, which take one seat lock at a time inside the booking monitor, and no path takes a booking monitor while holding a seat lock, so the two lock levels cannot deadlock.</li>
            <li><strong>Hold Ownership</strong>: Each seat records the id of the booking that holds it. A hold that lapsed lazily can be re-reserved by a new booking, and the old booking&rsquo;s later <code>cancel(EXPIRED)</code> would otherwise free the new owner&rsquo;s seats. <code>book(id)</code> and <code>release(id)</code> act only when the caller still owns the hold, so the stale cancel does nothing and the new booking can still confirm.</li>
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
          <p>Clean reference designs showing transactional booking mechanics, ordered locking, and TTL holds in Java, TypeScript, and Python.</p>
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
          <p>Movie booking is the canonical concurrent reservation problem: hold scarce resources atomically, confirm on payment, and self-heal abandoned holds. The same pattern drives most ticketing and inventory systems.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/01-parking-lot" className="content-internal-link">Parking Lot</Link> shares the reserve-then-pay flow with instantaneous rather than seat-grid allocation.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/04-meeting-scheduler" className="content-internal-link">Meeting Scheduler</Link> applies the same atomic check-then-reserve to time intervals.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/16-hotel-booking" className="content-internal-link">Hotel Booking System</Link> extends seat holds into date-range reservations with the same rollback discipline.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes weekend and surge pricing swappable.</li>
          </ul>
          <h3>Core Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> keeps a retried payment from charging or booking twice.</li>
          </ul>
        </div>
      ),
    },
  ],
};

