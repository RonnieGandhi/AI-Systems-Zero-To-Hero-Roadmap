import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Restaurant Reservation System";
export const summary = "Design a restaurant reservation system that books tables for a party over a dining interval, never double books a table, picks the best fitting table, combines adjacent tables for large parties, and promotes a waitlist when a booking is cancelled or a guest does not show up.";
export const category = "Marketplace";
export const difficulty = 3;
export const keyFocus = "Interval Booking, Table Allocation, Waitlist";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.locks.ReentrantLock;

// Half-open interval [start, end) in minutes since midnight.
final class TimeInterval {
    private final int start;
    private final int end;

    TimeInterval(int start, int end) {
        if (start < 0 || start >= end) {
            throw new IllegalArgumentException("Need 0 <= start < end.");
        }
        this.start = start;
        this.end = end;
    }

    int getStart() { return start; }
    int getEnd() { return end; }

    // Back-to-back intervals do not overlap because the end is exclusive.
    boolean overlaps(TimeInterval other) {
        return start < other.end && other.start < end;
    }

    static String clock(int minute) {
        return String.format("%02d:%02d", minute / 60, minute % 60);
    }

    @Override
    public String toString() {
        return "[" + clock(start) + "-" + clock(end) + ")";
    }
}

enum ReservationStatus { CONFIRMED, CANCELLED, NO_SHOW }

class Reservation {
    private final String id;
    private final String guest;
    private final int partySize;
    private final TimeInterval interval;
    private final List<Table> tables;
    private ReservationStatus status = ReservationStatus.CONFIRMED;

    Reservation(String id, String guest, int partySize, TimeInterval interval, List<Table> tables) {
        this.id = id;
        this.guest = guest;
        this.partySize = partySize;
        this.interval = interval;
        // Sorted by table id once, so every multi-table lock acquisition uses the same order.
        List<Table> ordered = new ArrayList<>(tables);
        ordered.sort(Comparator.comparing(Table::getId));
        this.tables = Collections.unmodifiableList(ordered);
    }

    String getId() { return id; }
    String getGuest() { return guest; }
    int getPartySize() { return partySize; }
    TimeInterval getInterval() { return interval; }
    List<Table> getTables() { return tables; }

    synchronized ReservationStatus getStatus() { return status; }

    // Atomic compare-and-set so only one of two racing cancels wins.
    synchronized boolean transition(ReservationStatus from, ReservationStatus to) {
        if (status != from) return false;
        status = to;
        return true;
    }

    String tableNames() {
        StringBuilder names = new StringBuilder();
        for (Table table : tables) {
            if (names.length() > 0) names.append("+");
            names.append(table.getId());
        }
        return names.toString();
    }
}

class Table {
    private final String id;
    private final int capacity;
    // Reservations never overlap, so sorting by start also sorts by end.
    private final TreeMap<Integer, Reservation> byStart = new TreeMap<>();
    private final ReentrantLock lock = new ReentrantLock();
    private volatile Table adjacent;

    Table(String id, int capacity) {
        if (capacity <= 0) {
            throw new IllegalArgumentException("Capacity must be positive.");
        }
        this.id = id;
        this.capacity = capacity;
    }

    String getId() { return id; }
    int getCapacity() { return capacity; }
    Table getAdjacent() { return adjacent; }

    // Two tables that can be pushed together to seat a large party.
    void joinWith(Table other) {
        this.adjacent = other;
        other.adjacent = this;
    }

    boolean isFree(TimeInterval slot) {
        lock.lock();
        try {
            return isFreeLocked(slot);
        } finally {
            lock.unlock();
        }
    }

    // O(log n): only the neighbour at or before the start and the one after it can overlap.
    private boolean isFreeLocked(TimeInterval slot) {
        Map.Entry<Integer, Reservation> before = byStart.floorEntry(slot.getStart());
        if (before != null && before.getValue().getInterval().overlaps(slot)) return false;
        Map.Entry<Integer, Reservation> after = byStart.higherEntry(slot.getStart());
        return after == null || !after.getValue().getInterval().overlaps(slot);
    }

    // Locks every table in id order, checks all of them, then inserts into all or none.
    static boolean bookAll(Reservation reservation) {
        List<Table> ordered = reservation.getTables();
        for (Table table : ordered) table.lock.lock();
        try {
            for (Table table : ordered) {
                if (!table.isFreeLocked(reservation.getInterval())) return false;
            }
            for (Table table : ordered) {
                table.byStart.put(reservation.getInterval().getStart(), reservation);
            }
            return true;
        } finally {
            for (int i = ordered.size() - 1; i >= 0; i--) ordered.get(i).lock.unlock();
        }
    }

    static void releaseAll(Reservation reservation) {
        List<Table> ordered = reservation.getTables();
        for (Table table : ordered) table.lock.lock();
        try {
            for (Table table : ordered) {
                table.byStart.remove(reservation.getInterval().getStart(), reservation);
            }
        } finally {
            for (int i = ordered.size() - 1; i >= 0; i--) ordered.get(i).lock.unlock();
        }
    }
}

interface TableAllocationStrategy {
    // The tables arrive sorted by seats ascending. Returns the tables to use, or an empty list.
    List<Table> choose(List<Table> tablesBySeats, int partySize, TimeInterval slot);
}

class BestFitStrategy implements TableAllocationStrategy {
    @Override
    public List<Table> choose(List<Table> tablesBySeats, int partySize, TimeInterval slot) {
        for (Table table : tablesBySeats) {
            if (table.getCapacity() >= partySize && table.isFree(slot)) {
                return List.of(table);
            }
        }
        // No single table works, so look for the smallest free adjacent pair that seats the party.
        List<Table> best = List.of();
        int bestSeats = Integer.MAX_VALUE;
        for (Table table : tablesBySeats) {
            Table partner = table.getAdjacent();
            if (partner == null) continue;
            int seats = table.getCapacity() + partner.getCapacity();
            if (seats >= partySize && seats < bestSeats && table.isFree(slot) && partner.isFree(slot)) {
                best = List.of(table, partner);
                bestSeats = seats;
            }
        }
        return best;
    }
}

interface ReservationListener {
    void onEvent(String event, String message);
}

class ConsoleListener implements ReservationListener {
    @Override
    public void onEvent(String event, String message) {
        System.out.println("[" + event + "] " + message);
    }
}

class WaitlistEntry {
    private final String guest;
    private final int partySize;
    private final int startMinute;

    WaitlistEntry(String guest, int partySize, int startMinute) {
        this.guest = guest;
        this.partySize = partySize;
        this.startMinute = startMinute;
    }

    String getGuest() { return guest; }
    int getPartySize() { return partySize; }
    int getStartMinute() { return startMinute; }
}

class Restaurant {
    static final int NO_SHOW_GRACE_MINUTES = 15;

    private final int openMinute;
    private final int closeMinute;
    private final int diningMinutes;
    private final int turnoverMinutes;
    private final TableAllocationStrategy strategy;
    private final List<Table> tables = new CopyOnWriteArrayList<>();
    private final Map<String, Reservation> reservations = new ConcurrentHashMap<>();
    private final List<WaitlistEntry> waitlist = new ArrayList<>();
    private final Object waitlistLock = new Object();
    private final List<ReservationListener> listeners = new CopyOnWriteArrayList<>();
    private final AtomicInteger sequence = new AtomicInteger(1);

    Restaurant(int openMinute, int closeMinute, int diningMinutes, int turnoverMinutes, TableAllocationStrategy strategy) {
        if (openMinute >= closeMinute || diningMinutes <= 0 || turnoverMinutes < 0) {
            throw new IllegalArgumentException("Invalid opening hours or durations.");
        }
        this.openMinute = openMinute;
        this.closeMinute = closeMinute;
        this.diningMinutes = diningMinutes;
        this.turnoverMinutes = turnoverMinutes;
        this.strategy = Objects.requireNonNull(strategy);
    }

    synchronized void addTable(Table table) {
        for (Table existing : tables) {
            if (existing.getId().equals(table.getId())) {
                throw new IllegalArgumentException("Duplicate table " + table.getId());
            }
        }
        tables.add(table);
        tables.sort(Comparator.comparingInt(Table::getCapacity).thenComparing(Table::getId));
    }

    void addListener(ReservationListener listener) {
        listeners.add(listener);
    }

    int waitlistSize() {
        synchronized (waitlistLock) {
            return waitlist.size();
        }
    }

    // Books a table now or returns null. Never queues the party.
    Reservation reserve(String guest, int partySize, int startMinute) {
        TimeInterval slot = slotFor(guest, partySize, startMinute);
        if (slot == null) return null;
        Reservation reservation = tryReserve(guest, partySize, slot);
        if (reservation == null) {
            emit("REJECTED", guest + " party of " + partySize + " at " + TimeInterval.clock(startMinute) + ": no table free");
        } else {
            emit("CONFIRMED", describe(reservation));
        }
        return reservation;
    }

    // Books a table now, otherwise joins the waitlist and returns null.
    Reservation reserveOrWait(String guest, int partySize, int startMinute) {
        TimeInterval slot = slotFor(guest, partySize, startMinute);
        if (slot == null) return null;
        Reservation reservation = tryReserve(guest, partySize, slot);
        boolean queued = false;
        if (reservation == null) {
            synchronized (waitlistLock) {
                // A cancellation may have freed a table since the first try, so look again before queuing.
                reservation = tryReserve(guest, partySize, slot);
                if (reservation == null) {
                    waitlist.add(new WaitlistEntry(guest, partySize, startMinute));
                    queued = true;
                }
            }
        }
        if (reservation != null) {
            emit("CONFIRMED", describe(reservation));
        } else if (queued) {
            emit("WAITLISTED", guest + " party of " + partySize + " wants " + TimeInterval.clock(startMinute));
        }
        return reservation;
    }

    boolean cancel(String reservationId) {
        Reservation reservation = reservations.get(reservationId);
        if (reservation == null || !reservation.transition(ReservationStatus.CONFIRMED, ReservationStatus.CANCELLED)) {
            return false;
        }
        Table.releaseAll(reservation);
        emit("CANCELLED", reservation.getGuest() + " party of " + reservation.getPartySize()
                + " released " + reservation.tableNames() + " " + reservation.getInterval());
        promoteFromWaitlist();
        return true;
    }

    // Accepted only once the guest is NO_SHOW_GRACE_MINUTES late. The whole block is released.
    boolean markNoShow(String reservationId, int nowMinute) {
        Reservation reservation = reservations.get(reservationId);
        if (reservation == null) return false;
        if (nowMinute < reservation.getInterval().getStart() + NO_SHOW_GRACE_MINUTES) return false;
        if (!reservation.transition(ReservationStatus.CONFIRMED, ReservationStatus.NO_SHOW)) return false;
        Table.releaseAll(reservation);
        emit("NO_SHOW", reservation.getGuest() + " never arrived, released " + reservation.tableNames());
        promoteFromWaitlist();
        return true;
    }

    private TimeInterval slotFor(String guest, int partySize, int startMinute) {
        if (partySize <= 0) {
            throw new IllegalArgumentException("Party size must be positive.");
        }
        if (startMinute < openMinute || startMinute + diningMinutes > closeMinute) {
            emit("REJECTED", guest + " at " + TimeInterval.clock(startMinute) + ": dining must finish by "
                    + TimeInterval.clock(closeMinute));
            return null;
        }
        if (partySize > largestSeating()) {
            emit("REJECTED", guest + " party of " + partySize + ": no table or joined pair seats that many");
            return null;
        }
        // The table stays blocked for the meal plus the turnover buffer.
        return new TimeInterval(startMinute, startMinute + diningMinutes + turnoverMinutes);
    }

    private int largestSeating() {
        int best = 0;
        for (Table table : tables) {
            best = Math.max(best, table.getCapacity());
            Table partner = table.getAdjacent();
            if (partner != null) best = Math.max(best, table.getCapacity() + partner.getCapacity());
        }
        return best;
    }

    private Reservation tryReserve(String guest, int partySize, TimeInterval slot) {
        while (true) {
            List<Table> chosen = strategy.choose(tables, partySize, slot);
            if (chosen.isEmpty()) return null;
            Reservation reservation = new Reservation("R-" + sequence.getAndIncrement(), guest, partySize, slot, chosen);
            if (Table.bookAll(reservation)) {
                reservations.put(reservation.getId(), reservation);
                return reservation;
            }
            // Someone booked a chosen table between choose() and bookAll(). Choose again.
        }
    }

    private void promoteFromWaitlist() {
        List<Reservation> promoted = new ArrayList<>();
        synchronized (waitlistLock) {
            Iterator<WaitlistEntry> it = waitlist.iterator();
            while (it.hasNext()) {
                WaitlistEntry entry = it.next();
                TimeInterval slot = new TimeInterval(entry.getStartMinute(), entry.getStartMinute() + diningMinutes + turnoverMinutes);
                Reservation reservation = tryReserve(entry.getGuest(), entry.getPartySize(), slot);
                if (reservation != null) {
                    it.remove();
                    promoted.add(reservation);
                }
            }
        }
        for (Reservation reservation : promoted) {
            emit("PROMOTED", describe(reservation) + " from the waitlist");
        }
    }

    private String describe(Reservation r) {
        return r.getGuest() + " party of " + r.getPartySize() + " booked " + r.tableNames() + " " + r.getInterval();
    }

    private void emit(String event, String message) {
        for (ReservationListener listener : listeners) listener.onEvent(event, message);
    }
}

public class Main {
    static Restaurant newRestaurant() {
        // Open 17:00 to 23:00. A booking blocks 90 minutes of dining plus a 15 minute turnover buffer.
        return new Restaurant(17 * 60, 23 * 60, 90, 15, new BestFitStrategy());
    }

    public static void main(String[] args) throws InterruptedException {
        Restaurant bistro = newRestaurant();
        bistro.addListener(new ConsoleListener());
        Table t4 = new Table("T4", 4);
        Table t5 = new Table("T5", 4);
        t4.joinWith(t5);
        bistro.addTable(new Table("T1", 2));
        bistro.addTable(new Table("T2", 2));
        bistro.addTable(new Table("T3", 4));
        bistro.addTable(t4);
        bistro.addTable(t5);

        System.out.println("--- Best fit, back-to-back booking and a joined pair ---");
        Reservation alice = bistro.reserve("Alice", 2, 19 * 60);
        Reservation bob = bistro.reserve("Bob", 2, 19 * 60);
        Reservation carol = bistro.reserve("Carol", 3, 19 * 60 + 30);
        bistro.reserve("Dave", 2, 20 * 60 + 45);
        bistro.reserve("Erin", 6, 19 * 60);

        System.out.println("--- Waitlist and rejections ---");
        bistro.reserveOrWait("Frank", 4, 19 * 60);
        bistro.reserveOrWait("Gina", 2, 19 * 60);
        bistro.reserveOrWait("Ivy", 9, 19 * 60);
        bistro.reserve("Hank", 2, 22 * 60);

        System.out.println("--- A cancellation promotes the first party that fits ---");
        bistro.cancel(alice.getId());
        System.out.println("Cancel Alice again: " + bistro.cancel(alice.getId()));

        System.out.println("--- No-show handling ---");
        System.out.println("No-show at 19:10 accepted: " + bistro.markNoShow(bob.getId(), 19 * 60 + 10));
        System.out.println("No-show at 19:15 accepted: " + bistro.markNoShow(bob.getId(), 19 * 60 + 15));
        System.out.println("Waitlist size: " + bistro.waitlistSize());
        bistro.cancel(carol.getId());
        System.out.println("Waitlist size: " + bistro.waitlistSize());

        System.out.println("--- Eight guests race for the last table ---");
        Restaurant tiny = newRestaurant();
        tiny.addTable(new Table("T1", 2));
        int attempts = 8;
        ExecutorService pool = Executors.newFixedThreadPool(attempts);
        CountDownLatch gate = new CountDownLatch(1);
        AtomicInteger booked = new AtomicInteger();
        for (int i = 0; i < attempts; i++) {
            final String guest = "Guest-" + i;
            pool.submit(() -> {
                try {
                    gate.await();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    return;
                }
                if (tiny.reserve(guest, 2, 19 * 60) != null) booked.incrementAndGet();
            });
        }
        gate.countDown();
        pool.shutdown();
        pool.awaitTermination(5, TimeUnit.SECONDS);
        System.out.println(attempts + " attempts, " + booked.get() + " booked");
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
// Half-open interval [start, end) in minutes since midnight.
export class TimeInterval {
  constructor(public readonly start: number, public readonly end: number) {
    if (start < 0 || start >= end) {
      throw new Error("Need 0 <= start < end.");
    }
  }

  // Back-to-back intervals do not overlap because the end is exclusive.
  public overlaps(other: TimeInterval): boolean {
    return this.start < other.end && other.start < this.end;
  }

  public static clock(minute: number): string {
    const hours = String(Math.floor(minute / 60)).padStart(2, "0");
    const mins = String(minute % 60).padStart(2, "0");
    return hours + ":" + mins;
  }

  public toString(): string {
    return "[" + TimeInterval.clock(this.start) + "-" + TimeInterval.clock(this.end) + ")";
  }
}

export enum ReservationStatus { CONFIRMED, CANCELLED, NO_SHOW }

export class Reservation {
  public readonly tables: readonly Table[];
  public status: ReservationStatus = ReservationStatus.CONFIRMED;

  constructor(
    public readonly id: string,
    public readonly guest: string,
    public readonly partySize: number,
    public readonly interval: TimeInterval,
    tables: Table[]
  ) {
    // Sorted by table id once, so every multi-table operation visits tables in the same order.
    this.tables = [...tables].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  public transition(from: ReservationStatus, to: ReservationStatus): boolean {
    if (this.status !== from) return false;
    this.status = to;
    return true;
  }

  public tableNames(): string {
    return this.tables.map((t) => t.id).join("+");
  }
}

export class Table {
  // Sorted by start. Reservations never overlap, so this is also sorted by end.
  private readonly booked: Reservation[] = [];
  public adjacent: Table | null = null;

  constructor(public readonly id: string, public readonly capacity: number) {
    if (capacity <= 0) {
      throw new Error("Capacity must be positive.");
    }
  }

  // Two tables that can be pushed together to seat a large party.
  public joinWith(other: Table): void {
    this.adjacent = other;
    other.adjacent = this;
  }

  // Binary search for the first reservation that starts after the given minute.
  private firstStartingAfter(start: number): number {
    let lo = 0;
    let hi = this.booked.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.booked[mid].interval.start <= start) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  // O(log n) search: only the neighbour at or before the start and the one after it can overlap.
  public isFree(slot: TimeInterval): boolean {
    const idx = this.firstStartingAfter(slot.start);
    const before: Reservation | undefined = this.booked[idx - 1];
    if (before !== undefined && before.interval.overlaps(slot)) return false;
    const after: Reservation | undefined = this.booked[idx];
    return after === undefined || !after.interval.overlaps(slot);
  }

  // Checks every table, then inserts into all or none. There is no await between the check
  // and the insert, so the event loop runs this to completion and no other booking can slip in.
  public static bookAll(reservation: Reservation): boolean {
    for (const table of reservation.tables) {
      if (!table.isFree(reservation.interval)) return false;
    }
    for (const table of reservation.tables) {
      table.booked.splice(table.firstStartingAfter(reservation.interval.start), 0, reservation);
    }
    return true;
  }

  public static releaseAll(reservation: Reservation): void {
    for (const table of reservation.tables) {
      const idx = table.firstStartingAfter(reservation.interval.start) - 1;
      if (idx >= 0 && table.booked[idx] === reservation) table.booked.splice(idx, 1);
    }
  }
}

export interface TableAllocationStrategy {
  // The tables arrive sorted by seats ascending. Returns the tables to use, or an empty array.
  choose(tablesBySeats: readonly Table[], partySize: number, slot: TimeInterval): Table[];
}

export class BestFitStrategy implements TableAllocationStrategy {
  public choose(tablesBySeats: readonly Table[], partySize: number, slot: TimeInterval): Table[] {
    for (const table of tablesBySeats) {
      if (table.capacity >= partySize && table.isFree(slot)) {
        return [table];
      }
    }
    // No single table works, so look for the smallest free adjacent pair that seats the party.
    let best: Table[] = [];
    let bestSeats = Number.MAX_SAFE_INTEGER;
    for (const table of tablesBySeats) {
      const partner = table.adjacent;
      if (partner === null) continue;
      const seats = table.capacity + partner.capacity;
      if (seats >= partySize && seats < bestSeats && table.isFree(slot) && partner.isFree(slot)) {
        best = [table, partner];
        bestSeats = seats;
      }
    }
    return best;
  }
}

export interface ReservationListener {
  onEvent(event: string, message: string): void;
}

export class ConsoleListener implements ReservationListener {
  public onEvent(event: string, message: string): void {
    console.log("[" + event + "] " + message);
  }
}

export class WaitlistEntry {
  constructor(
    public readonly guest: string,
    public readonly partySize: number,
    public readonly startMinute: number
  ) {}
}

export class Restaurant {
  public static readonly NO_SHOW_GRACE_MINUTES = 15;

  private readonly tables: Table[] = [];
  private readonly reservations = new Map<string, Reservation>();
  private waitlist: WaitlistEntry[] = [];
  private readonly listeners: ReservationListener[] = [];
  private sequence = 1;

  constructor(
    private readonly openMinute: number,
    private readonly closeMinute: number,
    private readonly diningMinutes: number,
    private readonly turnoverMinutes: number,
    private readonly strategy: TableAllocationStrategy
  ) {
    if (openMinute >= closeMinute || diningMinutes <= 0 || turnoverMinutes < 0) {
      throw new Error("Invalid opening hours or durations.");
    }
  }

  public addTable(table: Table): void {
    if (this.tables.some((t) => t.id === table.id)) {
      throw new Error("Duplicate table " + table.id);
    }
    this.tables.push(table);
    this.tables.sort((a, b) => a.capacity - b.capacity || (a.id < b.id ? -1 : 1));
  }

  public addListener(listener: ReservationListener): void {
    this.listeners.push(listener);
  }

  public waitlistSize(): number {
    return this.waitlist.length;
  }

  // Books a table now or returns null. Never queues the party.
  public reserve(guest: string, partySize: number, startMinute: number): Reservation | null {
    const slot = this.slotFor(guest, partySize, startMinute);
    if (slot === null) return null;
    const reservation = this.tryReserve(guest, partySize, slot);
    if (reservation === null) {
      this.emit("REJECTED", guest + " party of " + partySize + " at " + TimeInterval.clock(startMinute) + ": no table free");
    } else {
      this.emit("CONFIRMED", this.describe(reservation));
    }
    return reservation;
  }

  // Books a table now, otherwise joins the waitlist and returns null.
  public reserveOrWait(guest: string, partySize: number, startMinute: number): Reservation | null {
    const slot = this.slotFor(guest, partySize, startMinute);
    if (slot === null) return null;
    // One try is enough here: no cancellation can run between this check and the queue insert.
    const reservation = this.tryReserve(guest, partySize, slot);
    if (reservation !== null) {
      this.emit("CONFIRMED", this.describe(reservation));
      return reservation;
    }
    this.waitlist.push(new WaitlistEntry(guest, partySize, startMinute));
    this.emit("WAITLISTED", guest + " party of " + partySize + " wants " + TimeInterval.clock(startMinute));
    return null;
  }

  public cancel(reservationId: string): boolean {
    const reservation = this.reservations.get(reservationId);
    if (reservation === undefined || !reservation.transition(ReservationStatus.CONFIRMED, ReservationStatus.CANCELLED)) {
      return false;
    }
    Table.releaseAll(reservation);
    this.emit(
      "CANCELLED",
      reservation.guest + " party of " + reservation.partySize + " released " + reservation.tableNames() + " " + reservation.interval.toString()
    );
    this.promoteFromWaitlist();
    return true;
  }

  // Accepted only once the guest is NO_SHOW_GRACE_MINUTES late. The whole block is released.
  public markNoShow(reservationId: string, nowMinute: number): boolean {
    const reservation = this.reservations.get(reservationId);
    if (reservation === undefined) return false;
    if (nowMinute < reservation.interval.start + Restaurant.NO_SHOW_GRACE_MINUTES) return false;
    if (!reservation.transition(ReservationStatus.CONFIRMED, ReservationStatus.NO_SHOW)) return false;
    Table.releaseAll(reservation);
    this.emit("NO_SHOW", reservation.guest + " never arrived, released " + reservation.tableNames());
    this.promoteFromWaitlist();
    return true;
  }

  private slotFor(guest: string, partySize: number, startMinute: number): TimeInterval | null {
    if (partySize <= 0) {
      throw new Error("Party size must be positive.");
    }
    if (startMinute < this.openMinute || startMinute + this.diningMinutes > this.closeMinute) {
      this.emit("REJECTED", guest + " at " + TimeInterval.clock(startMinute) + ": dining must finish by " + TimeInterval.clock(this.closeMinute));
      return null;
    }
    if (partySize > this.largestSeating()) {
      this.emit("REJECTED", guest + " party of " + partySize + ": no table or joined pair seats that many");
      return null;
    }
    // The table stays blocked for the meal plus the turnover buffer.
    return new TimeInterval(startMinute, startMinute + this.diningMinutes + this.turnoverMinutes);
  }

  private largestSeating(): number {
    let best = 0;
    for (const table of this.tables) {
      best = Math.max(best, table.capacity);
      if (table.adjacent !== null) best = Math.max(best, table.capacity + table.adjacent.capacity);
    }
    return best;
  }

  private tryReserve(guest: string, partySize: number, slot: TimeInterval): Reservation | null {
    const chosen = this.strategy.choose(this.tables, partySize, slot);
    if (chosen.length === 0) return null;
    const reservation = new Reservation("R-" + this.sequence++, guest, partySize, slot, chosen);
    // choose() and bookAll() run in one synchronous call, so bookAll only refuses a faulty strategy.
    if (!Table.bookAll(reservation)) return null;
    this.reservations.set(reservation.id, reservation);
    return reservation;
  }

  private promoteFromWaitlist(): void {
    const remaining: WaitlistEntry[] = [];
    const promoted: Reservation[] = [];
    for (const entry of this.waitlist) {
      const slot = new TimeInterval(entry.startMinute, entry.startMinute + this.diningMinutes + this.turnoverMinutes);
      const reservation = this.tryReserve(entry.guest, entry.partySize, slot);
      if (reservation !== null) promoted.push(reservation);
      else remaining.push(entry);
    }
    this.waitlist = remaining;
    for (const reservation of promoted) {
      this.emit("PROMOTED", this.describe(reservation) + " from the waitlist");
    }
  }

  private describe(r: Reservation): string {
    return r.guest + " party of " + r.partySize + " booked " + r.tableNames() + " " + r.interval.toString();
  }

  private emit(event: string, message: string): void {
    for (const listener of this.listeners) listener.onEvent(event, message);
  }
}

function newRestaurant(): Restaurant {
  // Open 17:00 to 23:00. A booking blocks 90 minutes of dining plus a 15 minute turnover buffer.
  return new Restaurant(17 * 60, 23 * 60, 90, 15, new BestFitStrategy());
}

export async function runDriver(): Promise<void> {
  const bistro = newRestaurant();
  bistro.addListener(new ConsoleListener());
  const t4 = new Table("T4", 4);
  const t5 = new Table("T5", 4);
  t4.joinWith(t5);
  bistro.addTable(new Table("T1", 2));
  bistro.addTable(new Table("T2", 2));
  bistro.addTable(new Table("T3", 4));
  bistro.addTable(t4);
  bistro.addTable(t5);

  console.log("--- Best fit, back-to-back booking and a joined pair ---");
  const alice = bistro.reserve("Alice", 2, 19 * 60);
  const bob = bistro.reserve("Bob", 2, 19 * 60);
  const carol = bistro.reserve("Carol", 3, 19 * 60 + 30);
  bistro.reserve("Dave", 2, 20 * 60 + 45);
  bistro.reserve("Erin", 6, 19 * 60);
  if (alice === null || bob === null || carol === null) throw new Error("Setup bookings failed.");

  console.log("--- Waitlist and rejections ---");
  bistro.reserveOrWait("Frank", 4, 19 * 60);
  bistro.reserveOrWait("Gina", 2, 19 * 60);
  bistro.reserveOrWait("Ivy", 9, 19 * 60);
  bistro.reserve("Hank", 2, 22 * 60);

  console.log("--- A cancellation promotes the first party that fits ---");
  bistro.cancel(alice.id);
  console.log("Cancel Alice again: " + bistro.cancel(alice.id));

  console.log("--- No-show handling ---");
  console.log("No-show at 19:10 accepted: " + bistro.markNoShow(bob.id, 19 * 60 + 10));
  console.log("No-show at 19:15 accepted: " + bistro.markNoShow(bob.id, 19 * 60 + 15));
  console.log("Waitlist size: " + bistro.waitlistSize());
  bistro.cancel(carol.id);
  console.log("Waitlist size: " + bistro.waitlistSize());

  console.log("--- Eight guests race for the last table ---");
  const tiny = newRestaurant();
  tiny.addTable(new Table("T1", 2));
  const attempts = 8;
  const results = await Promise.all(
    Array.from({ length: attempts }, (_, i) =>
      Promise.resolve().then(() => tiny.reserve("Guest-" + i, 2, 19 * 60))
    )
  );
  const booked = results.filter((r) => r !== null).length;
  console.log(attempts + " attempts, " + booked + " booked");
}

runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import threading
from abc import ABC, abstractmethod
from bisect import bisect_right
from contextlib import ExitStack
from enum import Enum
from typing import Dict, List, Optional


class TimeInterval:
    """Half-open interval [start, end) in minutes since midnight."""

    def __init__(self, start: int, end: int):
        if start < 0 or start >= end:
            raise ValueError("Need 0 <= start < end.")
        self.start = start
        self.end = end

    # Back-to-back intervals do not overlap because the end is exclusive.
    def overlaps(self, other: "TimeInterval") -> bool:
        return self.start < other.end and other.start < self.end

    @staticmethod
    def clock(minute: int) -> str:
        return f"{minute // 60:02d}:{minute % 60:02d}"

    def __str__(self) -> str:
        return f"[{TimeInterval.clock(self.start)}-{TimeInterval.clock(self.end)})"


class ReservationStatus(Enum):
    CONFIRMED = 1
    CANCELLED = 2
    NO_SHOW = 3


class Reservation:
    def __init__(self, reservation_id: str, guest: str, party_size: int,
                 interval: TimeInterval, tables: List["Table"]):
        self.id = reservation_id
        self.guest = guest
        self.party_size = party_size
        self.interval = interval
        # Sorted by table id once, so every multi-table lock acquisition uses the same order.
        self.tables: List["Table"] = sorted(tables, key=lambda t: t.id)
        self._status = ReservationStatus.CONFIRMED
        self._lock = threading.Lock()

    @property
    def status(self) -> ReservationStatus:
        with self._lock:
            return self._status

    # Atomic compare-and-set so only one of two racing cancels wins.
    def transition(self, expected: ReservationStatus, new: ReservationStatus) -> bool:
        with self._lock:
            if self._status is not expected:
                return False
            self._status = new
            return True

    def table_names(self) -> str:
        return "+".join(t.id for t in self.tables)


class Table:
    def __init__(self, table_id: str, capacity: int):
        if capacity <= 0:
            raise ValueError("Capacity must be positive.")
        self.id = table_id
        self.capacity = capacity
        self.adjacent: Optional["Table"] = None
        # Parallel lists sorted by start. Reservations never overlap, so they are sorted by end too.
        self._starts: List[int] = []
        self._booked: List[Reservation] = []
        self._lock = threading.Lock()

    # Two tables that can be pushed together to seat a large party.
    def join_with(self, other: "Table") -> None:
        self.adjacent = other
        other.adjacent = self

    def is_free(self, slot: TimeInterval) -> bool:
        with self._lock:
            return self._is_free_locked(slot)

    # O(log n): only the neighbour at or before the start and the one after it can overlap.
    def _is_free_locked(self, slot: TimeInterval) -> bool:
        idx = bisect_right(self._starts, slot.start)
        if idx > 0 and self._booked[idx - 1].interval.overlaps(slot):
            return False
        return idx == len(self._booked) or not self._booked[idx].interval.overlaps(slot)

    # Locks every table in id order, checks all of them, then inserts into all or none.
    @staticmethod
    def book_all(reservation: Reservation) -> bool:
        start = reservation.interval.start
        with ExitStack() as stack:
            for table in reservation.tables:
                stack.enter_context(table._lock)
            for table in reservation.tables:
                if not table._is_free_locked(reservation.interval):
                    return False
            for table in reservation.tables:
                idx = bisect_right(table._starts, start)
                table._starts.insert(idx, start)
                table._booked.insert(idx, reservation)
            return True

    @staticmethod
    def release_all(reservation: Reservation) -> None:
        start = reservation.interval.start
        with ExitStack() as stack:
            for table in reservation.tables:
                stack.enter_context(table._lock)
            for table in reservation.tables:
                idx = bisect_right(table._starts, start) - 1
                if idx >= 0 and table._booked[idx] is reservation:
                    del table._starts[idx]
                    del table._booked[idx]


class TableAllocationStrategy(ABC):
    # The tables arrive sorted by seats ascending. Returns the tables to use, or an empty list.
    @abstractmethod
    def choose(self, tables_by_seats: List[Table], party_size: int, slot: TimeInterval) -> List[Table]:
        pass


class BestFitStrategy(TableAllocationStrategy):
    def choose(self, tables_by_seats: List[Table], party_size: int, slot: TimeInterval) -> List[Table]:
        for table in tables_by_seats:
            if table.capacity >= party_size and table.is_free(slot):
                return [table]
        # No single table works, so look for the smallest free adjacent pair that seats the party.
        best: List[Table] = []
        best_seats = 10 ** 9
        for table in tables_by_seats:
            partner = table.adjacent
            if partner is None:
                continue
            seats = table.capacity + partner.capacity
            if party_size <= seats < best_seats and table.is_free(slot) and partner.is_free(slot):
                best = [table, partner]
                best_seats = seats
        return best


class ReservationListener(ABC):
    @abstractmethod
    def on_event(self, event: str, message: str) -> None:
        pass


class ConsoleListener(ReservationListener):
    def on_event(self, event: str, message: str) -> None:
        print(f"[{event}] {message}")


class WaitlistEntry:
    def __init__(self, guest: str, party_size: int, start_minute: int):
        self.guest = guest
        self.party_size = party_size
        self.start_minute = start_minute


class Restaurant:
    NO_SHOW_GRACE_MINUTES = 15

    def __init__(self, open_minute: int, close_minute: int, dining_minutes: int,
                 turnover_minutes: int, strategy: TableAllocationStrategy):
        if open_minute >= close_minute or dining_minutes <= 0 or turnover_minutes < 0:
            raise ValueError("Invalid opening hours or durations.")
        self._open = open_minute
        self._close = close_minute
        self._dining = dining_minutes
        self._turnover = turnover_minutes
        self._strategy = strategy
        self._tables: List[Table] = []
        self._tables_lock = threading.Lock()
        self._reservations: Dict[str, Reservation] = {}
        self._waitlist: List[WaitlistEntry] = []
        self._waitlist_lock = threading.Lock()
        self._listeners: List[ReservationListener] = []
        self._sequence = 0
        self._sequence_lock = threading.Lock()

    def add_table(self, table: Table) -> None:
        with self._tables_lock:
            if any(t.id == table.id for t in self._tables):
                raise ValueError(f"Duplicate table {table.id}")
            # Copy on write, so readers iterate a stable list sorted by seats then id.
            self._tables = sorted(self._tables + [table], key=lambda t: (t.capacity, t.id))

    def add_listener(self, listener: ReservationListener) -> None:
        self._listeners.append(listener)

    def waitlist_size(self) -> int:
        with self._waitlist_lock:
            return len(self._waitlist)

    # Books a table now or returns None. Never queues the party.
    def reserve(self, guest: str, party_size: int, start_minute: int) -> Optional[Reservation]:
        slot = self._slot_for(guest, party_size, start_minute)
        if slot is None:
            return None
        reservation = self._try_reserve(guest, party_size, slot)
        if reservation is None:
            self._emit("REJECTED", f"{guest} party of {party_size} at {TimeInterval.clock(start_minute)}: no table free")
        else:
            self._emit("CONFIRMED", self._describe(reservation))
        return reservation

    # Books a table now, otherwise joins the waitlist and returns None.
    def reserve_or_wait(self, guest: str, party_size: int, start_minute: int) -> Optional[Reservation]:
        slot = self._slot_for(guest, party_size, start_minute)
        if slot is None:
            return None
        reservation = self._try_reserve(guest, party_size, slot)
        queued = False
        if reservation is None:
            with self._waitlist_lock:
                # A cancellation may have freed a table since the first try, so look again before queuing.
                reservation = self._try_reserve(guest, party_size, slot)
                if reservation is None:
                    self._waitlist.append(WaitlistEntry(guest, party_size, start_minute))
                    queued = True
        if reservation is not None:
            self._emit("CONFIRMED", self._describe(reservation))
        elif queued:
            self._emit("WAITLISTED", f"{guest} party of {party_size} wants {TimeInterval.clock(start_minute)}")
        return reservation

    def cancel(self, reservation_id: str) -> bool:
        reservation = self._reservations.get(reservation_id)
        if reservation is None or not reservation.transition(ReservationStatus.CONFIRMED, ReservationStatus.CANCELLED):
            return False
        Table.release_all(reservation)
        self._emit("CANCELLED", f"{reservation.guest} party of {reservation.party_size} "
                                f"released {reservation.table_names()} {reservation.interval}")
        self._promote_from_waitlist()
        return True

    # Accepted only once the guest is NO_SHOW_GRACE_MINUTES late. The whole block is released.
    def mark_no_show(self, reservation_id: str, now_minute: int) -> bool:
        reservation = self._reservations.get(reservation_id)
        if reservation is None:
            return False
        if now_minute < reservation.interval.start + Restaurant.NO_SHOW_GRACE_MINUTES:
            return False
        if not reservation.transition(ReservationStatus.CONFIRMED, ReservationStatus.NO_SHOW):
            return False
        Table.release_all(reservation)
        self._emit("NO_SHOW", f"{reservation.guest} never arrived, released {reservation.table_names()}")
        self._promote_from_waitlist()
        return True

    def _slot_for(self, guest: str, party_size: int, start_minute: int) -> Optional[TimeInterval]:
        if party_size <= 0:
            raise ValueError("Party size must be positive.")
        if start_minute < self._open or start_minute + self._dining > self._close:
            self._emit("REJECTED", f"{guest} at {TimeInterval.clock(start_minute)}: "
                                   f"dining must finish by {TimeInterval.clock(self._close)}")
            return None
        if party_size > self._largest_seating():
            self._emit("REJECTED", f"{guest} party of {party_size}: no table or joined pair seats that many")
            return None
        # The table stays blocked for the meal plus the turnover buffer.
        return TimeInterval(start_minute, start_minute + self._dining + self._turnover)

    def _largest_seating(self) -> int:
        best = 0
        for table in self._tables:
            best = max(best, table.capacity)
            if table.adjacent is not None:
                best = max(best, table.capacity + table.adjacent.capacity)
        return best

    def _next_id(self) -> str:
        with self._sequence_lock:
            self._sequence += 1
            return f"R-{self._sequence}"

    def _try_reserve(self, guest: str, party_size: int, slot: TimeInterval) -> Optional[Reservation]:
        while True:
            chosen = self._strategy.choose(self._tables, party_size, slot)
            if not chosen:
                return None
            reservation = Reservation(self._next_id(), guest, party_size, slot, chosen)
            if Table.book_all(reservation):
                self._reservations[reservation.id] = reservation
                return reservation
            # Someone booked a chosen table between choose() and book_all(). Choose again.

    def _promote_from_waitlist(self) -> None:
        promoted: List[Reservation] = []
        with self._waitlist_lock:
            remaining: List[WaitlistEntry] = []
            for entry in self._waitlist:
                slot = TimeInterval(entry.start_minute, entry.start_minute + self._dining + self._turnover)
                reservation = self._try_reserve(entry.guest, entry.party_size, slot)
                if reservation is None:
                    remaining.append(entry)
                else:
                    promoted.append(reservation)
            self._waitlist = remaining
        for reservation in promoted:
            self._emit("PROMOTED", self._describe(reservation) + " from the waitlist")

    @staticmethod
    def _describe(r: Reservation) -> str:
        return f"{r.guest} party of {r.party_size} booked {r.table_names()} {r.interval}"

    def _emit(self, event: str, message: str) -> None:
        for listener in self._listeners:
            listener.on_event(event, message)


def new_restaurant() -> Restaurant:
    # Open 17:00 to 23:00. A booking blocks 90 minutes of dining plus a 15 minute turnover buffer.
    return Restaurant(17 * 60, 23 * 60, 90, 15, BestFitStrategy())


if __name__ == "__main__":
    bistro = new_restaurant()
    bistro.add_listener(ConsoleListener())
    t4 = Table("T4", 4)
    t5 = Table("T5", 4)
    t4.join_with(t5)
    bistro.add_table(Table("T1", 2))
    bistro.add_table(Table("T2", 2))
    bistro.add_table(Table("T3", 4))
    bistro.add_table(t4)
    bistro.add_table(t5)

    print("--- Best fit, back-to-back booking and a joined pair ---")
    alice = bistro.reserve("Alice", 2, 19 * 60)
    bob = bistro.reserve("Bob", 2, 19 * 60)
    carol = bistro.reserve("Carol", 3, 19 * 60 + 30)
    bistro.reserve("Dave", 2, 20 * 60 + 45)
    bistro.reserve("Erin", 6, 19 * 60)
    assert alice is not None and bob is not None and carol is not None

    print("--- Waitlist and rejections ---")
    bistro.reserve_or_wait("Frank", 4, 19 * 60)
    bistro.reserve_or_wait("Gina", 2, 19 * 60)
    bistro.reserve_or_wait("Ivy", 9, 19 * 60)
    bistro.reserve("Hank", 2, 22 * 60)

    print("--- A cancellation promotes the first party that fits ---")
    bistro.cancel(alice.id)
    print(f"Cancel Alice again: {str(bistro.cancel(alice.id)).lower()}")

    print("--- No-show handling ---")
    print(f"No-show at 19:10 accepted: {str(bistro.mark_no_show(bob.id, 19 * 60 + 10)).lower()}")
    print(f"No-show at 19:15 accepted: {str(bistro.mark_no_show(bob.id, 19 * 60 + 15)).lower()}")
    print(f"Waitlist size: {bistro.waitlist_size()}")
    bistro.cancel(carol.id)
    print(f"Waitlist size: {bistro.waitlist_size()}")

    print("--- Eight guests race for the last table ---")
    tiny = new_restaurant()
    tiny.add_table(Table("T1", 2))
    attempts = 8
    gate = threading.Barrier(attempts)
    results: List[Optional[Reservation]] = [None] * attempts

    def book(slot_index: int) -> None:
        gate.wait()
        results[slot_index] = tiny.reserve(f"Guest-{slot_index}", 2, 19 * 60)

    threads = [threading.Thread(target=book, args=(i,)) for i in range(attempts)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    booked = sum(1 for r in results if r is not None)
    print(f"{attempts} attempts, {booked} booked")
`;

export const content: ProblemContent = {
  slug: "110-restaurant-reservation",
  quickCard: {
    kind: "lld",
    entities: [
      "Restaurant",
      "Table",
      "Reservation",
      "TimeInterval",
      "TableAllocationStrategy",
      "BestFitStrategy",
      "WaitlistEntry",
      "ReservationListener",
    ],
    patterns: [
      { pattern: "Strategy", where: "`TableAllocationStrategy` lets `BestFitStrategy` choose tables without `Restaurant` knowing the rule." },
      { pattern: "Observer", where: "`ReservationListener` receives confirmed, waitlisted, cancelled and promoted events from `Restaurant`." },
      { pattern: "Value object", where: "`TimeInterval` owns the half-open overlap test shared by every table." },
      { pattern: "Ordered locking", where: "`Table.bookAll` locks a pair of tables in id order, then checks and inserts into all or none." },
    ],
    keyIdea: "A table's reservations never overlap, so sorting them by start also sorts them by end. A new interval can then only clash with its predecessor or successor, so availability is an O(log n) lookup, and best fit walks tables by ascending seats.",
    hazard: "Two guests can both see the last table as free and both book it. `Table.bookAll` rechecks every table under its lock, in id order, and inserts into all or none, so a lost race leaves nothing behind.",
    extensions: [
      "Deposits and cancellation fees by charging at confirmation and refunding on a policy that depends on how close the cancel is to the start.",
      "Multiple dining areas by giving each area its own sorted tables and letting the strategy filter by area.",
      "Overbooking from the no-show rate by accepting extra bookings up to the expected no-shows per slot.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Eight guests race for the last table. Walk through how exactly one wins and what the others see.",
        answer: "Each guest runs strategy.choose(), and all of them may see the table as free. Then tryReserve() calls Table.bookAll(), which takes the table lock and rechecks isFreeLocked(). The first caller inserts into byStart. Everyone else fails the recheck, bookAll() returns false, and tryReserve() calls choose() again. That now finds nothing and returns null, so reserve() emits REJECTED. A loser never leaves a partial entry because insertion happens only after all checks pass.",
        level: "senior",
      },
      {
        question: "A party of six needs the joined pair T4 and T5, and another guest wants T5 alone at the same time. Can this deadlock?",
        answer: "No. Reservation sorts its tables by id in its constructor, and bookAll() and releaseAll() lock in that same order, then unlock in reverse. Two threads wanting overlapping sets always take the shared tables in the same order, so a wait cycle cannot form. One will win the check and the other will fail isFreeLocked() on T5 and retry through tryReserve(). The cost is brief blocking, not a deadlock. A new multi table feature must reuse the sorted list.",
        level: "senior",
      },
      {
        question: "How do you test the no-show grace rule and the waitlist promotion without real time?",
        answer: "Restaurant never reads a wall clock. markNoShow(id, nowMinute) takes the time as an argument and checks it against start plus NO_SHOW_GRACE_MINUTES, so a test can call it with 19:10 and expect false, then 19:15 and expect true. After a true result, releaseAll() frees the tables and promoteFromWaitlist() runs, so the test asserts a PROMOTED event through a recording ReservationListener and that waitlistSize() dropped.",
        level: "senior",
      },
      {
        question: "Why is availability a TreeMap per table, and what breaks if reservations could overlap?",
        answer: "Table.byStart relies on reservations never overlapping, so order by start equals order by end. isFreeLocked() then only checks floorEntry and higherEntry, which is O(log n). If overlaps were allowed, as with overbooking, a long earlier reservation could hide behind a nearer one and the two neighbor check would miss it. You would need an interval tree or a scan. Also byStart keys by start minute, so two entries with the same start could not coexist.",
        level: "staff",
      },
      {
        question: "The waitlist is scanned under waitlistLock on each cancel. What are the costs, and how would you make promotion fairer or faster?",
        answer: "promoteFromWaitlist() walks the whole list and calls tryReserve() for each entry while holding waitlistLock, so a long list means long pauses and reserveOrWait() calls block meanwhile. Also it promotes the first entry that fits, so a large party can be skipped forever. Index the waitlist by start slot, promote only entries whose slot overlaps the freed interval, and add a skip counter so a skipped party gains priority. The cost is more bookkeeping for the index.",
        level: "staff",
      },
      {
        question: "Add multiple dining areas, such as patio and indoor. Which seam absorbs it?",
        answer: "TableAllocationStrategy.choose() already gets the sorted table list, so add an area field on Table and an area preference on the request. A new strategy filters tablesBySeats by area before calling BestFitStrategy logic. Restaurant, Table.bookAll() and the locking stay unchanged. The adjacency check must also confirm both tables share an area, otherwise getAdjacent() could join a patio table to an indoor table. Forgetting that is the likely bug.",
        level: "senior",
      },
      {
        question: "Move this to several servers behind a load balancer. What does the in memory design lose?",
        answer: "Table.lock and the byStart map are per process, so two servers can each seat the last table. Store reservations in a database with a unique constraint or an exclusion constraint on table and time range, so the insert itself is the bookAll() check. For a pair, insert both rows in one transaction in id order to keep the same no deadlock rule. The waitlist becomes a table, and promotion becomes a job triggered by the cancel event.",
        level: "staff",
      },
    ],
  },
  title: "Restaurant Reservation System",
  order: 110,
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
              <li><strong>Tables and Opening Hours</strong>: A restaurant owns tables with a seat capacity and opens at a fixed time and closes at a fixed time. A booking is only accepted when the dining time finishes before closing.</li>
              <li><strong>Interval Reservations</strong>: A party books a start time. The table is blocked for a default dining duration of 90 minutes plus a 15 minute turnover buffer, expressed as one half-open interval.</li>
              <li><strong>No Double Booking</strong>: A table never holds two reservations whose blocked intervals overlap, even when many guests book at the same moment.</li>
              <li><strong>Table Allocation</strong>: A <code>TableAllocationStrategy</code> chooses the tables. The default best fit picks the smallest free table that seats the party and joins an adjacent pair of tables for a party that no single table can hold.</li>
              <li><strong>Cancellation and No-Show</strong>: A cancellation frees the tables immediately. A no-show is only accepted once the guest is 15 minutes late, and it frees the tables too.</li>
              <li><strong>Waitlist</strong>: A party that cannot be seated can wait for its requested slot. Whenever a cancellation or no-show frees capacity, the first waiting party that now fits is promoted to a confirmed reservation.</li>
              <li><strong>Notifications</strong>: Listeners observe confirmations, waitlisting, rejections, cancellations, no-shows and promotions.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Persistence or Payments</strong>: Storage is in memory. Deposits and cancellation fees are left as an extension.</li>
              <li><strong>No Calendar or Wall Clock</strong>: Times are minutes since midnight for a single service day, and callers pass the current minute when they report a no-show. Requests for a time that has already passed are not rejected.</li>
              <li><strong>Only Simple Table Joins</strong>: A table can be joined with at most one partner, so a party never spans three tables.</li>
              <li><strong>One Dining Area</strong>: Zones such as patio and bar, and per-party dining durations, are not modelled.</li>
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
          <p>The <code>Restaurant</code> orchestrates booking, the waitlist and notifications, while each <code>Table</code> owns its own sorted reservations and its own lock. A <code>Reservation</code> knows every table it occupies, and that list is sorted by table id so every multi-table operation visits tables in the same order. Every class, field and method below mirrors the Java blueprint.</p>
          <AsciiDiagram diagram={`
Restaurant Reservation  ·  UML Class Diagram
============================================================================================================



                      ┌────────────────────────────────────────────────────────────────┐
                      │                           Restaurant                           │
                      ├────────────────────────────────────────────────────────────────┤
                      │ + NO_SHOW_GRACE_MINUTES: int = 15  «static»                    │
                      │ - tables: List<Table>   (sorted by seats, then id)             │
                      │ - reservations: Map<String, Reservation>                       │
                      │ - waitlist: List<WaitlistEntry>                                │
                      │ - waitlistLock: Object                                         │
                      │ - strategy: TableAllocationStrategy                            │
                      │ - listeners: List<ReservationListener>                         │
                      │ - openMinute, closeMinute: int                                 │
                      │ - diningMinutes, turnoverMinutes: int                          │
                      │ - sequence: AtomicInteger                                      │
                      ├────────────────────────────────────────────────────────────────┤
                      │ + addTable(table): void                «synchronized»          │
                      │ + addListener(listener): void                                  │
                      │ + waitlistSize(): int                                          │
                      │ + reserve(guest, partySize, startMinute): Reservation          │
                      │ + reserveOrWait(guest, partySize, startMinute): Reservation    │
                      │ + cancel(reservationId): boolean                               │
                      │ + markNoShow(reservationId, nowMinute): boolean                │
                      │ - slotFor(guest, partySize, startMinute): TimeInterval         │
                      │ - largestSeating(): int                                        │
                      │ - tryReserve(guest, partySize, slot): Reservation              │
                      │ - promoteFromWaitlist(): void                                  │
                      │ - describe(r): String                                          │
                      │ - emit(event, message): void                                   │
                      └────────────────────────────────────────────────────────────────┘
                              │ ◆ owns many tables                              │ uses (one strategy)
                              │                                                 │
                              │                                                 │
                              │                                                 │
                              ▼                                                 ▼
┌────────────────────────────────────────────────┐          ┌────────────────────────────────────────────────┐
│                     Table                      │          │                  «interface»                   │
├────────────────────────────────────────────────┤          │            TableAllocationStrategy             │
│ - id: String                                   │          ├────────────────────────────────────────────────┤
│ - capacity: int                                │          │ + choose(tablesBySeats, partySize, slot):      │
│ - byStart: TreeMap<int, Reservation>           │          │     List<Table>                                │
│ - lock: ReentrantLock                          │          └────────────────────────────────────────────────┘
│ - adjacent: Table                              │                                   △ implements
├────────────────────────────────────────────────┤                                   ┊
│ + getId(), getCapacity(), getAdjacent()        │                                   ┊
│ + joinWith(other): void                        │          ┌────────────────────────────────────────────────┐
│ + isFree(slot): boolean                        │          │                BestFitStrategy                 │
│ - isFreeLocked(slot): boolean                  │          ├────────────────────────────────────────────────┤
│ + bookAll(reservation): boolean   «static»     │          │ + choose(tablesBySeats, partySize, slot):      │
│ + releaseAll(reservation): void   «static»     │          │     List<Table>                                │
└────────────────────────────────────────────────┘          └────────────────────────────────────────────────┘
                         │ ◆ holds many, sorted by start
                         │
                         ▼
┌────────────────────────────────────────────────┐          ┌────────────────────────────────────────────────┐
│                  Reservation                   │          │                  «interface»                   │
├────────────────────────────────────────────────┤          │              ReservationListener               │
│ - id: String                                   │          ├────────────────────────────────────────────────┤
│ - guest: String                                │          │ + onEvent(event, message): void                │
│ - partySize: int                               │          └────────────────────────────────────────────────┘
│ - interval: TimeInterval                       │                                   △ implements
│ - tables: List<Table>   (sorted by id)         │                                   ┊
│ - status: ReservationStatus                    │                                   ┊
├────────────────────────────────────────────────┤          ┌────────────────────────────────────────────────┐
│ + getId(), getGuest(), getPartySize()          │          │                ConsoleListener                 │
│ + getInterval(), getTables()                   │          ├────────────────────────────────────────────────┤
│ + getStatus(): ReservationStatus  «sync»       │          │ + onEvent(event, message): void                │
│ + transition(from, to): boolean  «sync»        │          └────────────────────────────────────────────────┘
│ + tableNames(): String                         │
└────────────────────────────────────────────────┘            ◆ held in Restaurant.waitlist, oldest first
                         │ has one interval
                         │                                  ┌────────────────────────────────────────────────┐
                         ▼                                  │                 WaitlistEntry                  │
┌────────────────────────────────────────────────┐          ├────────────────────────────────────────────────┤
│                 «value object»                 │          │ - guest: String                                │
│                  TimeInterval                  │          │ - partySize: int                               │
├────────────────────────────────────────────────┤          │ - startMinute: int                             │
│ - start: int                                   │          ├────────────────────────────────────────────────┤
│ - end: int                                     │          │ + getGuest(), getPartySize(), getStartMinute() │
├────────────────────────────────────────────────┤          └────────────────────────────────────────────────┘
│ + getStart(), getEnd()                         │
│ + overlaps(other): boolean                     │
│ + clock(minute): String   «static»             │
└────────────────────────────────────────────────┘
                         │ has one status
                         │
                         ▼
┌────────────────────────────────────────────────┐
│                     «enum»                     │
│               ReservationStatus                │
├────────────────────────────────────────────────┤
│ CONFIRMED                                      │
│ CANCELLED                                      │
│ NO_SHOW                                        │
└────────────────────────────────────────────────┘

AHA: Table keeps reservations sorted by start, so isFree() checks only two neighbours (O(log n)).
bookAll() locks every table of a reservation in id order, checks all, then inserts into all or none.

Legend:   ◆ owns or holds       △ implements       ┊ dashed link to the implementer       ▼ references
Restaurant indexes every Reservation by id and notifies each ReservationListener from emit().
A joined pair is two Table objects linked through adjacent. Reservation.tables then holds both of them.
`} />
          <ul>
            <li><strong>Table as the unit of consistency</strong>: the sorted reservations and the lock live together inside <code>Table</code>, so the overlap check and the insert can be made atomic without a restaurant-wide lock.</li>
            <li><strong>Reservation as the unit of atomicity</strong>: a booking that spans two joined tables is one <code>Reservation</code> object, so <code>Table.bookAll</code> either places it on every table or on none.</li>
            <li><strong>Interfaces at the two seams</strong>: <code>TableAllocationStrategy</code> varies how tables are chosen and <code>ReservationListener</code> varies who hears about events, and neither change touches <code>Restaurant</code>.</li>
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
            <li><strong>Strategy Pattern (Table Allocation)</strong>:
              <code>Restaurant</code> asks a <code>TableAllocationStrategy</code> which tables to use and never decides itself. <code>BestFitStrategy</code> is the only implementation shipped, and a strategy that prefers window tables or rotates servers plugs in at construction without touching booking, cancellation or waitlist code.
            </li>
            <li><strong>Observer Pattern (Reservation Events)</strong>:
              <code>Restaurant.emit</code> pushes <code>CONFIRMED</code>, <code>WAITLISTED</code>, <code>REJECTED</code>, <code>CANCELLED</code>, <code>NO_SHOW</code> and <code>PROMOTED</code> events to every registered <code>ReservationListener</code>. <code>ConsoleListener</code> prints them, and an SMS or email sender would be another listener. Events are emitted after the locks are released, so a slow listener never holds up a booking.
            </li>
            <li><strong>Value Object (TimeInterval)</strong>:
              <code>TimeInterval</code> is immutable and owns the overlap test, so <code>Table</code> and the allocation code share one definition of a clash.
            </li>
            <li><strong>Fine-Grained Locking with Ordered Acquisition (Table.bookAll)</strong>:
              Each <code>Table</code> has its own lock, and a booking that spans two tables always locks them in table id order. This keeps unrelated bookings parallel and rules out deadlock.
            </li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/iterator" className="content-internal-link">Iterator Pattern</Link> (Waitlist Promotion)</strong>:
              In the Java blueprint, <code>promoteFromWaitlist</code> walks the waitlist with an explicit <code>Iterator</code> and calls <code>it.remove()</code> on each party that gets a table, which a <code>for each</code> loop cannot do safely in the middle of a traversal.
            </li>
            <li><strong>SOLID</strong>:
              <code>TimeInterval</code> only reasons about time, <code>Table</code> only guards its own reservations and <code>Restaurant</code> only orchestrates (single responsibility). New allocation rules and new listeners are added without editing <code>Restaurant</code> (open closed), and <code>Restaurant</code> depends on the two interfaces rather than concrete classes (dependency inversion).
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Interval Availability & Best-Fit Allocation",
      icon: "∑",
      content: (
        <div className="stack-md">
          <h3>The overlap rule</h3>
          <p>
            Every booking blocks its table for the half-open interval <code>[start, start + dining + turnover)</code>. Two intervals clash exactly when <code>a.start &lt; b.end &amp;&amp; b.start &lt; a.end</code>. Because the end is exclusive, a guest who arrives the minute a previous blocked interval ends is allowed, which is why Alice at <code>[19:00-20:45)</code> and Dave at <code>[20:45-22:30)</code> share table T1 in the demo. The turnover buffer lives inside the blocked interval, so cleaning time is never double sold.
          </p>
          <h3>Baseline: scan every table against every reservation</h3>
          <p>
            The simplest availability check loops over all tables, and for each table loops over all of its reservations calling <code>overlaps</code>. With <code>T</code> tables and <code>R</code> reservations per table that costs <code>O(T × R)</code> per request, and a best-fit choice also has to sort the tables by seats first. That is fine for a demo and slow for a busy Saturday night with hundreds of reservations on the books.
          </p>
          <h3>Optimization: a sorted structure per table (the aha moment)</h3>
          <p>
            Reservations on one table never overlap, so ordering them by start also orders them by end. That means a new interval <code>[s, e)</code> can only clash with the last reservation that starts at or before <code>s</code>, or with the first reservation that starts after <code>s</code>. Everything earlier ends before that predecessor starts, and everything later starts after that successor starts. Two neighbour lookups decide availability, which is <code>O(log n)</code> for the <code>n</code> reservations on that table. Java keeps them in a <code>TreeMap</code> and uses <code>floorEntry</code> and <code>higherEntry</code>. TypeScript and Python keep a sorted array and a binary search (<code>bisect_right</code> in Python), where the search is <code>O(log n)</code> but inserting into the array shifts elements, so a production Python or TypeScript service would use a balanced tree or a database index instead.
          </p>
          <h3>Best fit by walking tables in ascending capacity</h3>
          <p>
            <code>Restaurant.addTable</code> keeps the table list sorted by seats and then by id, so <code>BestFitStrategy</code> simply walks it once and returns the first table that has enough seats and is free for the slot. That first hit is the smallest table that works, which saves large tables for large parties. Only when no single table fits does the strategy scan the adjacent pairs and pick the free pair with the fewest total seats. A request costs <code>O(T log n)</code> in the worst case, because every table with enough seats may need one availability check before the first free one is found.
          </p>
          <ul>
            <li><strong>Availability of one table</strong>: <code>O(log n)</code> search for the neighbours.</li>
            <li><strong>Choose tables for one request</strong>: <code>O(T log n)</code> worst case, because the single table pass and the pair pass each make a constant number of checks per table.</li>
            <li><strong>Book on one table or a pair</strong>: <code>O(log n)</code> for the checks and the insert in Java, plus acquiring one or two locks.</li>
            <li><strong>Waitlist promotion after a cancellation</strong>: <code>O(W × T log n)</code> for <code>W</code> waiting parties, because each one is retried against the tables once.</li>
          </ul>
          <p>
            Best fit is a greedy choice per request, not an optimal packing of the whole evening. It compares seat counts only and ignores the gaps in a table&rsquo;s timeline. A 19:00 booking placed on a table that already has a 21:00 booking leaves a 15 minute hole nobody can use, while an empty table of the same size would have kept a clean evening. Scoring candidates by leftover gap is the usual follow-up, and naming this limit is a strong interview signal.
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
          <h3>1. Reserve a table</h3>
          <ol>
            <li>The caller invokes <code>reserve(guest, partySize, startMinute)</code>. A party size of zero or less throws an error.</li>
            <li><code>slotFor</code> rejects the request with a <code>REJECTED</code> event when the start is before opening or the dining time would run past closing, or when the party is larger than the biggest single table or joined pair. It returns <code>null</code> in both cases.</li>
            <li>Otherwise it builds the blocked interval, which is the start plus 90 minutes of dining plus the 15 minute turnover buffer.</li>
            <li><code>tryReserve</code> asks <code>strategy.choose</code> for tables. In Java and Python each <code>isFree</code> call takes that table&rsquo;s lock only for the duration of the check, so the answer is advisory. An empty answer means nothing fits, so <code>reserve</code> returns <code>null</code> with a <code>REJECTED</code> event, while <code>reserveOrWait</code> continues with workflow 2.</li>
            <li>A <code>Reservation</code> is created with the chosen tables, sorted by id, and <code>Table.bookAll</code> locks all of them in that order and checks every table again.
              <ol type="a">
                <li>If every table is still free, the reservation is inserted into all of them, the locks are released in reverse order and the reservation is stored by id.</li>
                <li>If another guest took a chosen table in the meantime, nothing is inserted anywhere and <code>tryReserve</code> goes back to <code>choose</code> with fresh data. TypeScript runs choose and book in one synchronous call, so this retry cannot trigger there.</li>
              </ol>
            </li>
            <li>A <code>CONFIRMED</code> event is emitted after all locks are released.</li>
          </ol>

          <h3>2. Reserve or join the waitlist</h3>
          <ol>
            <li><code>reserveOrWait</code> runs the same validation and a first <code>tryReserve</code>.</li>
            <li>When that fails, it takes <code>waitlistLock</code> and tries once more, because a cancellation may have freed a table between the first try and now.</li>
            <li>If the second try also fails, a <code>WaitlistEntry</code> is appended and a <code>WAITLISTED</code> event follows. A party that no table or pair can ever seat is rejected up front instead of waiting forever.</li>
          </ol>

          <h3>3. Cancel a reservation</h3>
          <ol>
            <li><code>cancel</code> looks up the reservation and calls <code>transition(CONFIRMED, CANCELLED)</code>. An unknown id, or a reservation that is already cancelled or marked no-show, returns <code>false</code> and changes nothing.</li>
            <li><code>Table.releaseAll</code> removes the reservation from every table it held, again locking in id order.</li>
            <li>A <code>CANCELLED</code> event is emitted and the waitlist is scanned for promotions.</li>
          </ol>

          <h3>4. Mark a no-show</h3>
          <ol>
            <li><code>markNoShow(id, nowMinute)</code> refuses until <code>nowMinute</code> is at least the start plus the 15 minute grace period, and returns <code>false</code>.</li>
            <li>After the grace period it applies <code>transition(CONFIRMED, NO_SHOW)</code>, releases the whole blocked interval, emits <code>NO_SHOW</code> and scans the waitlist.</li>
          </ol>

          <h3>5. Promote from the waitlist</h3>
          <ol>
            <li>Under <code>waitlistLock</code>, the entries are visited in arrival order and each one is retried for its requested slot with <code>tryReserve</code>.</li>
            <li>An entry that fits is removed and becomes a confirmed reservation. An entry that still does not fit stays in its place, so a later, smaller party can be seated ahead of an earlier large one.</li>
            <li>After the lock is released, one <code>PROMOTED</code> event is emitted per promoted party. In the demo, cancelling Alice frees T1, Frank&rsquo;s party of four does not fit, and Gina&rsquo;s party of two is promoted. Cancelling Carol later frees T3 and promotes Frank.</li>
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
          <h3>Shared state and the races</h3>
          <p>
            The mutable state is each table&rsquo;s sorted reservations, the reservation index, the waitlist, each reservation&rsquo;s status, the table list and the id counter. Several races follow from that.
          </p>
          <ul>
            <li><strong>Two guests, one last table</strong>: both call <code>isFree</code> for the same slot, both see true, and both insert. The result is two overlapping reservations on one table. This is a classic check-then-act race.</li>
            <li><strong>Half-made pair booking</strong>: a party of six needs T4 and T5. If the code inserted into T4 and then found T5 taken, a reservation would sit on one table only.</li>
            <li><strong>Deadlock on two tables</strong>: one thread locks T4 then T5 while another locks T5 then T4, and both wait forever.</li>
            <li><strong>Double cancel or cancel against no-show</strong>: two callers both see the reservation as confirmed and both release it and promote the waitlist.</li>
            <li><strong>Lost wakeup on the waitlist</strong>: a guest fails to book, a cancellation frees the table and scans an empty waitlist, and only then does the guest queue up and wait for nothing.</li>
          </ul>
          <h3>The guards and where they sit</h3>
          <p>
            In Java every <code>Table</code> has a <code>ReentrantLock</code>. <code>Table.bookAll</code> locks all the reservation&rsquo;s tables, re-runs <code>isFreeLocked</code> on each, and only then inserts into all of them, so the overlap check and the insert are one atomic step per table and a failed check leaves nothing behind. The earlier <code>isFree</code> calls inside the strategy are only a hint and can be stale, which is why <code>tryReserve</code> loops back to <code>choose</code> when <code>bookAll</code> loses a race. Each retry means another booking succeeded, so the loop makes progress. Lock order comes from <code>Reservation</code>, which sorts its tables by id once, and both <code>bookAll</code> and <code>releaseAll</code> iterate that list, so no two threads can wait on each other in a cycle. This is the global lock ordering fix described on the <Link prefetch={false} href="/machine-coding/design-patterns/deadlockavoidance" className="content-internal-link">Deadlock Prevention and Lock Ordering</Link> page.
          </p>
          <p>
            <code>Reservation.transition</code> is a synchronized compare-and-set, so only one of two racing cancels moves the status away from <code>CONFIRMED</code> and the loser returns <code>false</code> without touching a table. <code>reserveOrWait</code> retries once while holding <code>waitlistLock</code>, and <code>cancel</code> and <code>markNoShow</code> release tables first and take <code>waitlistLock</code> afterwards to promote. Either the retry sees the freed table or the promotion sees the queued party, so nobody is stranded. The lock hierarchy is <code>waitlistLock</code> first and table locks second, never the reverse, and listeners run with no lock held. The reservation index is a <code>ConcurrentHashMap</code>, the table and listener lists are <code>CopyOnWriteArrayList</code> instances, and ids come from an <code>AtomicInteger</code>.
          </p>
          <p>
            Python uses the same shape with a <code>threading.Lock</code> per table acquired through <code>ExitStack</code> in id order, a lock inside <code>Reservation</code> for the status change, a waitlist lock, a lock around the id counter and a copy-on-write table list. Single dictionary reads and writes on the reservation index are atomic under CPython&rsquo;s global interpreter lock. TypeScript has no locks because it runs on one thread. <code>bookAll</code> and <code>promoteFromWaitlist</code> contain no <code>await</code>, so each call runs to completion before any other booking starts. That stops being true the moment the table storage becomes asynchronous, and then each table needs a mutex or the database has to enforce the rule.
          </p>
          <h3>What the blueprint does not guard</h3>
          <p>
            A plain <code>reserve</code> can reject a guest spuriously when a cancellation lands just after <code>choose</code> returned an empty list, which is why <code>reserveOrWait</code> does its second look under the waitlist lock. A cancelled reservation is marked <code>CANCELLED</code> a moment before its tables are released, so a competitor may see the table busy slightly longer than necessary, which is safe but not instant. Promotion holds <code>waitlistLock</code> while it takes table locks, so cancellations promote one at a time. Most importantly, all of this is in one process. Two server instances would each keep their own tables and happily double book.
          </p>
          <p>
            In production the database is the arbiter. In PostgreSQL a table holding one row per reserved table, with a <code>tstzrange</code> column for the blocked interval, can carry an exclusion constraint such as <code>EXCLUDE USING gist (table_id WITH =, blocked WITH &amp;&amp;)</code>, which needs the <code>btree_gist</code> extension. An overlapping insert fails with an exclusion violation, and the service catches it and tries the next candidate table. A pair booking inserts both rows in one transaction in table id order, so a violation on the second row rolls back the first and no half-made reservation survives. Add an idempotency key on the booking request so a client retry does not create a second reservation.
          </p>
          <h3>A test that exposes a broken guard</h3>
          <p>
            Release many threads together on a restaurant with one table and one slot and assert that exactly one booking succeeds, which is what the demo&rsquo;s eight-guest race prints. Then run threads that mix single-table and pair bookings, cancellations and no-shows for a few seconds, and afterwards check that every table&rsquo;s reservations are sorted and pairwise disjoint and that all threads joined within a timeout. Removing the recheck in <code>bookAll</code> produces overlapping reservations, and with a custom strategy that returns joined pairs in varying order, locking tables in that order instead of id order can hang the threads. In Python, lower <code>sys.setswitchinterval</code> so the scheduler switches threads often enough to hit the race.
          </p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>The blueprint below implements the same design in Java, TypeScript and Python. Each version books on sorted per-table timelines, picks the best fitting table or joined pair, promotes the waitlist and ends with a driver that prints a fixed scenario, including eight guests racing for one table.</p>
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
          <p>A restaurant reservation system is interval booking with a twist: the resource that is booked is chosen by the system, and the loser of a race gets a second chance through a waitlist. The same ideas show up in many booking problems.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/04-meeting-scheduler" className="content-internal-link">Meeting Scheduler</Link> is the closest relative, with the same half-open overlap test, best-fit room choice and per-room lock, but without table joins or a waitlist.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/16-hotel-booking" className="content-internal-link">Hotel Booking System</Link> books rooms over date ranges, the same interval reservation at day granularity.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/06-movie-booking-bms" className="content-internal-link">Movie Booking (BookMyShow)</Link> shows seat-level locking and what to do when a held booking fails to complete.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/62-railway-booking" className="content-internal-link">Railway Booking System</Link> adds waitlist queues and a promotion step that runs when a confirmed ticket is cancelled.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/01-parking-lot" className="content-internal-link">Parking Lot</Link> is the instantaneous version of allocation, with a compatibility rule instead of an interval.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes <code>TableAllocationStrategy</code> swappable without touching the booking flow.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> lets <code>ReservationListener</code> implementations react to bookings, waitlist promotions and cancellations.</li>
          </ul>
          <h3>Core Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> explains how a retried booking request avoids creating a second reservation.</li>
            <li><Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing and Query Optimization</Link> explains how indexes turn scans into tree lookups, the same idea as the sorted per-table timeline.</li>
          </ul>
        </div>
      ),
    },
  ],
};
