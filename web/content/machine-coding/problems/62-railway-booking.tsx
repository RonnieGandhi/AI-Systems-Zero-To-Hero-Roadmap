import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Railway Booking System";
export const summary = "Design a railway booking system supporting seat allocation with quota categories (general, ladies, tatkal, foreign tourist), waitlist management, PNR generation, and cancellation with fare refund rules.";
export const category = "Commerce";
export const difficulty = 4;
export const keyFocus = "Quota Logic, Waitlisting";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.locks.ReentrantLock;

enum QuotaType {
    GENERAL, LADIES, TATKAL, FOREIGN_TOURIST
}

enum PNRStatus {
    CONFIRMED, WAITLISTED, CANCELLED
}

class Seat {
    private final String seatId;
    private final String coachNumber;
    private final int seatNumber;
    private final String berthType; // "UPPER", "LOWER", "MIDDLE", "SIDE_LOWER"

    public Seat(String seatId, String coachNumber, int seatNumber, String berthType) {
        this.seatId = seatId;
        this.coachNumber = coachNumber;
        this.seatNumber = seatNumber;
        this.berthType = berthType;
    }

    public String getSeatId() { return seatId; }
    public String getCoachNumber() { return coachNumber; }
    public int getSeatNumber() { return seatNumber; }
    public String getBerthType() { return berthType; }
}

class Passenger {
    private final String name;
    private final int age;
    private final String gender;

    public Passenger(String name, int age, String gender) {
        this.name = name;
        this.age = age;
        this.gender = gender;
    }

    public String getName() { return name; }
    public int getAge() { return age; }
    public String getGender() { return gender; }
}

class PNR {
    private final String pnrNumber;
    private final String trainId;
    private final String travelDate;
    private final List<Passenger> passengers;
    private final List<Seat> assignedSeats;
    private PNRStatus status;
    private double farePaid;
    private QuotaType bookedUnderQuota;

    public PNR(String pnrNumber, String trainId, String travelDate, List<Passenger> passengers, QuotaType bookedUnderQuota) {
        this.pnrNumber = pnrNumber;
        this.trainId = trainId;
        this.travelDate = travelDate;
        this.passengers = passengers;
        this.assignedSeats = new CopyOnWriteArrayList<>();
        this.status = PNRStatus.WAITLISTED;
        this.bookedUnderQuota = bookedUnderQuota;
    }

    public String getPnrNumber() { return pnrNumber; }
    public String getTrainId() { return trainId; }
    public String getTravelDate() { return travelDate; }
    public List<Passenger> getPassengers() { return passengers; }
    public List<Seat> getAssignedSeats() { return assignedSeats; }
    public synchronized PNRStatus getStatus() { return status; }
    public synchronized void setStatus(PNRStatus status) { this.status = status; }
    public synchronized double getFarePaid() { return farePaid; }
    public synchronized void setFarePaid(double farePaid) { this.farePaid = farePaid; }
    public synchronized QuotaType getBookedUnderQuota() { return bookedUnderQuota; }
    public synchronized void setBookedUnderQuota(QuotaType quota) { this.bookedUnderQuota = quota; }
}

class RailwayBookingSystem {
    // Lock striping per train route and date: TrainId_TravelDate -> ReentrantLock
    private final ConcurrentHashMap<String, ReentrantLock> segmentLocks = new ConcurrentHashMap<>();
    
    // TrainID -> (TravelDate -> (QuotaType -> Count of Available Seats))
    private final ConcurrentHashMap<String, ConcurrentHashMap<String, ConcurrentHashMap<QuotaType, AtomicInteger>>> quotaInventory = new ConcurrentHashMap<>();
    
    // TrainID -> (TravelDate -> List of Free Seats)
    private final ConcurrentHashMap<String, ConcurrentHashMap<String, CopyOnWriteArrayList<Seat>>> availableSeatsMap = new ConcurrentHashMap<>();
    
    // TrainID -> (TravelDate -> List of Waitlisted PNRs)
    private final ConcurrentHashMap<String, ConcurrentHashMap<String, CopyOnWriteArrayList<PNR>>> waitlistQueues = new ConcurrentHashMap<>();
    
    private final ConcurrentHashMap<String, PNR> activeBookings = new ConcurrentHashMap<>();
    private final double baseFare = 500.0;

    private ReentrantLock getSegmentLock(String trainId, String date) {
        String key = trainId + "_" + date;
        return segmentLocks.computeIfAbsent(key, k -> new ReentrantLock());
    }

    public void initializeTrainRoute(String trainId, String date, List<Seat> totalSeats, Map<QuotaType, Integer> quotaDistribution) {
        int quotaTotal = quotaDistribution.values().stream().mapToInt(Integer::intValue).sum();
        if (quotaTotal != totalSeats.size()) {
            throw new IllegalArgumentException("Quotas total " + quotaTotal + " but the route has " + totalSeats.size() + " seats.");
        }
        ConcurrentHashMap<String, ConcurrentHashMap<QuotaType, AtomicInteger>> dateMap = quotaInventory.computeIfAbsent(trainId, k -> new ConcurrentHashMap<>());
        ConcurrentHashMap<QuotaType, AtomicInteger> quotaMap = dateMap.computeIfAbsent(date, k -> new ConcurrentHashMap<>());
        
        for (Map.Entry<QuotaType, Integer> entry : quotaDistribution.entrySet()) {
            quotaMap.put(entry.getKey(), new AtomicInteger(entry.getValue()));
        }

        availableSeatsMap.computeIfAbsent(trainId, k -> new ConcurrentHashMap<>()).put(date, new CopyOnWriteArrayList<>(totalSeats));
        waitlistQueues.computeIfAbsent(trainId, k -> new ConcurrentHashMap<>()).put(date, new CopyOnWriteArrayList<>());
    }

    // High performance striped check-and-book transactions
    public PNR bookTicket(String pnrNumber, String trainId, String date, List<Passenger> passengers, QuotaType preferredQuota) {
        int ticketCount = passengers.size();
        ReentrantLock lock = getSegmentLock(trainId, date);
        lock.lock();
        try {
            ConcurrentHashMap<QuotaType, AtomicInteger> quotas = quotaInventory.get(trainId).get(date);
            if (quotas == null) throw new IllegalArgumentException("Train segment not initialized.");

            AtomicInteger preferredStock = quotas.get(preferredQuota);
            AtomicInteger generalStock = quotas.get(QuotaType.GENERAL);

            QuotaType finalQuotaAllocated = preferredQuota;
            AtomicInteger allocatedStock = preferredStock;

            // Check if preferred quota has slots, fallback to General
            if (preferredStock == null || preferredStock.get() < ticketCount) {
                if (preferredQuota != QuotaType.GENERAL && generalStock != null && generalStock.get() >= ticketCount) {
                    finalQuotaAllocated = QuotaType.GENERAL;
                    allocatedStock = generalStock;
                } else {
                    // Quota exhausted -> Enqueue to Waitlist
                    PNR pnr = new PNR(pnrNumber, trainId, date, passengers, preferredQuota);
                    pnr.setFarePaid(calculateFare(preferredQuota, ticketCount));
                    pnr.setStatus(PNRStatus.WAITLISTED);
                    
                    waitlistQueues.get(trainId).get(date).add(pnr);
                    activeBookings.put(pnrNumber, pnr);
                    return pnr;
                }
            }

            // Deduct from allocation pool
            allocatedStock.addAndGet(-ticketCount);

            PNR pnr = new PNR(pnrNumber, trainId, date, passengers, finalQuotaAllocated);
            pnr.setStatus(PNRStatus.CONFIRMED);
            pnr.setFarePaid(calculateFare(finalQuotaAllocated, ticketCount));

            // Populate seat arrangements
            CopyOnWriteArrayList<Seat> freeSeats = availableSeatsMap.get(trainId).get(date);
            for (int i = 0; i < ticketCount; i++) {
                pnr.getAssignedSeats().add(freeSeats.remove(0));
            }

            activeBookings.put(pnrNumber, pnr);
            return pnr;
        } finally {
            lock.unlock();
        }
    }

    // Cancellation & Waitlist Promotion engine
    public double cancelTicket(String pnrNumber, LocalDateTime departureTime, LocalDateTime cancelTime) {
        PNR pnr = activeBookings.get(pnrNumber);
        if (pnr == null) {
            throw new IllegalArgumentException("Active booking not found.");
        }

        ReentrantLock lock = getSegmentLock(pnr.getTrainId(), pnr.getTravelDate());
        lock.lock();
        try {
            if (pnr.getStatus() == PNRStatus.CANCELLED) {
                throw new IllegalStateException("PNR already cancelled.");
            }

            double fareRefund = computeRefund(pnr.getFarePaid(), departureTime, cancelTime);
            PNRStatus oldStatus = pnr.getStatus();
            pnr.setStatus(PNRStatus.CANCELLED);

            if (oldStatus == PNRStatus.CONFIRMED) {
                List<Seat> releasedSeats = new ArrayList<>(pnr.getAssignedSeats());
                pnr.getAssignedSeats().clear();

                // Restore quota inventory
                quotaInventory.get(pnr.getTrainId()).get(pnr.getTravelDate())
                        .get(pnr.getBookedUnderQuota()).addAndGet(pnr.getPassengers().size());

                availableSeatsMap.get(pnr.getTrainId()).get(pnr.getTravelDate()).addAll(releasedSeats);

                // Run Waitlist promotion check
                processWaitlistPromotions(pnr.getTrainId(), pnr.getTravelDate());
            } else {
                // Remove from waitlist queue
                waitlistQueues.get(pnr.getTrainId()).get(pnr.getTravelDate()).remove(pnr);
            }

            return fareRefund;
        } finally {
            lock.unlock();
        }
    }

    private void processWaitlistPromotions(String trainId, String date) {
        CopyOnWriteArrayList<PNR> waitlist = waitlistQueues.get(trainId).get(date);
        CopyOnWriteArrayList<Seat> freeSeats = availableSeatsMap.get(trainId).get(date);
        ConcurrentHashMap<QuotaType, AtomicInteger> quotas = quotaInventory.get(trainId).get(date);

        Iterator<PNR> iterator = waitlist.iterator();
        while (iterator.hasNext() && !freeSeats.isEmpty()) {
            PNR waitlistedPNR = iterator.next();
            int requiredSeats = waitlistedPNR.getPassengers().size();
            QuotaType ownQuota = waitlistedPNR.getBookedUnderQuota();
            AtomicInteger quotaCounter = quotas.get(ownQuota);
            AtomicInteger generalCounter = quotas.get(QuotaType.GENERAL);

            // Same two step check as bookTicket: own quota first, then the General pool
            QuotaType grantedQuota = null;
            if (quotaCounter != null && quotaCounter.get() >= requiredSeats) {
                grantedQuota = ownQuota;
            } else if (ownQuota != QuotaType.GENERAL && generalCounter != null && generalCounter.get() >= requiredSeats) {
                grantedQuota = QuotaType.GENERAL;
            }

            if (grantedQuota != null) {
                // Confirmed!
                quotas.get(grantedQuota).addAndGet(-requiredSeats);
                if (grantedQuota != ownQuota) {
                    waitlistedPNR.setBookedUnderQuota(grantedQuota);
                    waitlistedPNR.setFarePaid(calculateFare(grantedQuota, requiredSeats));
                }
                waitlistedPNR.setStatus(PNRStatus.CONFIRMED);

                for (int i = 0; i < requiredSeats; i++) {
                    waitlistedPNR.getAssignedSeats().add(freeSeats.remove(0));
                }
                waitlist.remove(waitlistedPNR);
            }
        }
    }

    private double calculateFare(QuotaType quota, int passengerCount) {
        double multiplier = 1.0;
        if (quota == QuotaType.TATKAL) multiplier = 1.3;
        else if (quota == QuotaType.FOREIGN_TOURIST) multiplier = 1.5;
        return baseFare * multiplier * passengerCount;
    }

    private double computeRefund(double fare, LocalDateTime departure, LocalDateTime cancel) {
        long hoursDiff = ChronoUnit.HOURS.between(cancel, departure);
        if (hoursDiff >= 48) return fare * 0.90;
        else if (hoursDiff >= 24) return fare * 0.75;
        else if (hoursDiff >= 12) return fare * 0.50;
        return 0.0;
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== STARTING RAILWAY RESERVATION SYSTEM SIMULATION ===");
        RailwayBookingSystem system = new RailwayBookingSystem();

        // Initialize coach seats
        List<Seat> seats = new ArrayList<>();
        for (int i = 1; i <= 5; i++) {
            seats.add(new Seat("S" + i, "A1", i, i % 2 == 0 ? "LOWER" : "UPPER"));
        }

        // Configure quotas: 3 General, 2 Tatkal
        Map<QuotaType, Integer> quotas = new HashMap<>();
        quotas.put(QuotaType.GENERAL, 3);
        quotas.put(QuotaType.TATKAL, 2);

        system.initializeTrainRoute("express-101", "2026-06-05", seats, quotas);

        // 1. Concurrent Tatkal Rush Booking Attempt
        System.out.println("--- Testing Tatkal Rush Concurrency (2 spots available) ---");
        ExecutorService executor = Executors.newFixedThreadPool(5);
        CountDownLatch latch = new CountDownLatch(1);

        for (int i = 1; i <= 4; i++) {
            final String pnrNum = "PNR-00" + i;
            final String name = "User-" + i;
            executor.submit(() -> {
                try {
                    latch.await();
                    List<Passenger> plist = List.of(new Passenger(name, 30, "M"));
                    PNR pnr = system.bookTicket(pnrNum, "express-101", "2026-06-05", plist, QuotaType.TATKAL);
                    System.out.println("  Booking " + pnrNum + " state: " + pnr.getStatus() + " | Assigned seat counts: " + pnr.getAssignedSeats().size());
                } catch (Exception e) {
                    System.out.println("  Failed booking " + pnrNum + ": " + e.getMessage());
                }
            });
        }

        latch.countDown();
        executor.shutdown();
        executor.awaitTermination(2, TimeUnit.SECONDS);

        // 2. Cancellation & Auto-Promotion Test
        System.out.println("\\n--- Cancelling confirmed ticket to trigger waitlist auto-promotion ---");
        LocalDateTime departure = LocalDateTime.of(2026, 6, 5, 20, 0);
        LocalDateTime cancelTime = LocalDateTime.of(2026, 6, 4, 20, 0); // 24 Hours before -> 75% refund

        // Find a confirmed Tatkal PNR
        String confirmedPNR = "PNR-001";
        System.out.println("Cancelling confirmed booking " + confirmedPNR + "...");
        double refund = system.cancelTicket(confirmedPNR, departure, cancelTime);
        System.out.println("  Refund processed: $" + refund);

        System.out.println("\\n--- Waitlisted Tatkal PNR promoted from the General pool ---");
        List<Seat> seats2 = new ArrayList<>();
        seats2.add(new Seat("T1", "B1", 1, "LOWER"));
        seats2.add(new Seat("T2", "B1", 2, "UPPER"));
        Map<QuotaType, Integer> quotas2 = new HashMap<>();
        quotas2.put(QuotaType.GENERAL, 1);
        quotas2.put(QuotaType.TATKAL, 1);
        system.initializeTrainRoute("express-202", "2026-06-05", seats2, quotas2);

        List<Passenger> asha = List.of(new Passenger("Asha", 29, "F"));
        system.bookTicket("PNR-A", "express-202", "2026-06-05", asha, QuotaType.TATKAL);
        system.bookTicket("PNR-B", "express-202", "2026-06-05", asha, QuotaType.TATKAL); // falls back to General
        PNR waitlisted = system.bookTicket("PNR-C", "express-202", "2026-06-05", asha, QuotaType.TATKAL);
        System.out.println("  PNR-C before: " + waitlisted.getStatus());
        system.cancelTicket("PNR-B", departure, cancelTime);
        System.out.println("  PNR-C after: " + waitlisted.getStatus() + " under " + waitlisted.getBookedUnderQuota());

        System.out.println("=== RAILWAY RESERVATION SYSTEM SIMULATION COMPLETE ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum QuotaType {
  GENERAL = "GENERAL",
  LADIES = "LADIES",
  TATKAL = "TATKAL",
  FOREIGN_TOURIST = "FOREIGN_TOURIST"
}

export enum PNRStatus {
  CONFIRMED = "CONFIRMED",
  WAITLISTED = "WAITLISTED",
  CANCELLED = "CANCELLED"
}

export interface Seat {
  seatId: string;
  coachNumber: string;
  seatNumber: number;
  berthType: "UPPER" | "LOWER" | "MIDDLE" | "SIDE_LOWER";
}

export interface Passenger {
  name: string;
  age: number;
  gender: string;
}

export class PNR {
  public assignedSeats: Seat[] = [];
  public status: PNRStatus = PNRStatus.WAITLISTED;
  public farePaid = 0;

  constructor(
    public readonly pnrNumber: string,
    public readonly trainId: string,
    public readonly travelDate: string,
    public readonly passengers: Passenger[],
    public bookedUnderQuota: QuotaType
  ) {}
}

export class RailwayBookingSystem {
  private quotaInventory = new Map<string, Map<string, Map<QuotaType, number>>>();
  private availableSeatsMap = new Map<string, Map<string, Seat[]>>();
  private waitlistQueues = new Map<string, Map<string, PNR[]>>();
  private activeBookings = new Map<string, PNR>();
  private baseFare = 500;

  public initializeTrainRoute(
    trainId: string,
    date: string,
    totalSeats: Seat[],
    quotaDistribution: Map<QuotaType, number>
  ): void {
    const quotaTotal = Array.from(quotaDistribution.values()).reduce((a, b) => a + b, 0);
    if (quotaTotal !== totalSeats.length) {
      throw new Error("Quotas total " + quotaTotal + " but the route has " + totalSeats.length + " seats.");
    }
    if (!this.quotaInventory.has(trainId)) {
      this.quotaInventory.set(trainId, new Map());
    }
    const dateMap = this.quotaInventory.get(trainId)!;
    if (!dateMap.has(date)) {
      dateMap.set(date, new Map());
    }
    const quotaMap = dateMap.get(date)!;
    for (const [quota, count] of Array.from(quotaDistribution.entries())) {
      quotaMap.set(quota, count);
    }

    if (!this.availableSeatsMap.has(trainId)) {
      this.availableSeatsMap.set(trainId, new Map());
    }
    this.availableSeatsMap.get(trainId)!.set(date, [...totalSeats]);

    if (!this.waitlistQueues.has(trainId)) {
      this.waitlistQueues.set(trainId, new Map());
    }
    this.waitlistQueues.get(trainId)!.set(date, []);
  }

  public bookTicket(
    pnrNumber: string,
    trainId: string,
    date: string,
    passengers: Passenger[],
    preferredQuota: QuotaType
  ): PNR {
    const ticketCount = passengers.length;
    const trainQuotas = this.quotaInventory.get(trainId)?.get(date);
    if (!trainQuotas) throw new Error("Train route not initialized.");

    const preferredStock = trainQuotas.get(preferredQuota) || 0;
    const generalStock = trainQuotas.get(QuotaType.GENERAL) || 0;

    let finalQuotaAllocated = preferredQuota;
    let availableCount = preferredStock;

    if (availableCount < ticketCount) {
      if (preferredQuota !== QuotaType.GENERAL && generalStock >= ticketCount) {
        finalQuotaAllocated = QuotaType.GENERAL;
        availableCount = generalStock;
      } else {
        // Enqueue waitlist
        const pnr = new PNR(pnrNumber, trainId, date, passengers, preferredQuota);
        pnr.farePaid = this.calculateFare(preferredQuota, ticketCount);
        pnr.status = PNRStatus.WAITLISTED;

        this.waitlistQueues.get(trainId)!.get(date)!.push(pnr);
        this.activeBookings.set(pnrNumber, pnr);
        return pnr;
      }
    }

    trainQuotas.set(finalQuotaAllocated, availableCount - ticketCount);

    const pnr = new PNR(pnrNumber, trainId, date, passengers, finalQuotaAllocated);
    pnr.status = PNRStatus.CONFIRMED;
    pnr.farePaid = this.calculateFare(finalQuotaAllocated, ticketCount);

    const freeSeats = this.availableSeatsMap.get(trainId)!.get(date)!;
    for (let i = 0; i < ticketCount; i++) {
      pnr.assignedSeats.push(freeSeats.shift()!);
    }

    this.activeBookings.set(pnrNumber, pnr);
    return pnr;
  }

  public cancelTicket(pnrNumber: string, departureTimeMs: number, cancelTimeMs: number): number {
    const pnr = this.activeBookings.get(pnrNumber);
    if (!pnr || pnr.status === PNRStatus.CANCELLED) {
      throw new Error("Active booking not found.");
    }

    const refund = this.computeRefund(pnr.farePaid, departureTimeMs, cancelTimeMs);
    pnr.status = PNRStatus.CANCELLED;

    const seats = [...pnr.assignedSeats];
    pnr.assignedSeats = [];

    const trainQuotas = this.quotaInventory.get(pnr.trainId)!.get(pnr.travelDate)!;
    const currentStock = trainQuotas.get(pnr.bookedUnderQuota) || 0;
    trainQuotas.set(pnr.bookedUnderQuota, currentStock + pnr.passengers.length);

    this.availableSeatsMap.get(pnr.trainId)!.get(pnr.travelDate)!.push(...seats);

    this.processWaitlistPromotions(pnr.trainId, pnr.travelDate);
    return refund;
  }

  private processWaitlistPromotions(trainId: string, date: string): void {
    const waitlist = this.waitlistQueues.get(trainId)!.get(date)!;
    const trainQuotas = this.quotaInventory.get(trainId)!.get(date)!;
    const freeSeats = this.availableSeatsMap.get(trainId)!.get(date)!;

    let idx = 0;
    while (idx < waitlist.length && freeSeats.length > 0) {
      const nextPnr = waitlist[idx];
      const count = nextPnr.passengers.length;
      const ownQuota = nextPnr.bookedUnderQuota;
      const ownStock = trainQuotas.get(ownQuota) || 0;
      const generalStock = trainQuotas.get(QuotaType.GENERAL) || 0;

      // Same two step check as bookTicket: own quota first, then the General pool
      let grantedQuota: QuotaType | null = null;
      if (ownStock >= count) {
        grantedQuota = ownQuota;
      } else if (ownQuota !== QuotaType.GENERAL && generalStock >= count) {
        grantedQuota = QuotaType.GENERAL;
      }

      if (grantedQuota !== null) {
        waitlist.splice(idx, 1);
        trainQuotas.set(grantedQuota, (trainQuotas.get(grantedQuota) || 0) - count);
        if (grantedQuota !== ownQuota) {
          nextPnr.bookedUnderQuota = grantedQuota;
          nextPnr.farePaid = this.calculateFare(grantedQuota, count);
        }
        nextPnr.status = PNRStatus.CONFIRMED;

        for (let i = 0; i < count; i++) {
          nextPnr.assignedSeats.push(freeSeats.shift()!);
        }
      } else {
        idx++;
      }
    }
  }

  private calculateFare(quota: QuotaType, count: number): number {
    let multiplier = 1.0;
    if (quota === QuotaType.TATKAL) multiplier = 1.3;
    else if (quota === QuotaType.FOREIGN_TOURIST) multiplier = 1.5;
    return this.baseFare * multiplier * count;
  }

  private computeRefund(fare: number, departureMs: number, cancelMs: number): number {
    const hoursDiff = (departureMs - cancelMs) / (1000 * 60 * 60);
    if (hoursDiff >= 48) return fare * 0.90;
    if (hoursDiff >= 24) return fare * 0.75;
    if (hoursDiff >= 12) return fare * 0.50;
    return 0.0;
  }
}

export function runDemoSimulation(): void {
  console.log("=== RUNNING TS RAILWAY SIMULATION ===");
  const system = new RailwayBookingSystem();
  
  const totalSeats: Seat[] = [
    { seatId: "S-1", coachNumber: "B1", seatNumber: 1, berthType: "LOWER" },
    { seatId: "S-2", coachNumber: "B1", seatNumber: 2, berthType: "UPPER" }
  ];

  const distribution = new Map<QuotaType, number>([
    [QuotaType.GENERAL, 1],
    [QuotaType.TATKAL, 1]
  ]);

  system.initializeTrainRoute("express-5", "2026-10-10", totalSeats, distribution);

  const passenger = { name: "Rajesh", age: 34, gender: "M" };
  const pnr1 = system.bookTicket("PNR-555", "express-5", "2026-10-10", [passenger], QuotaType.TATKAL);
  console.log("PNR555 Status: " + pnr1.status);

  const pnr2 = system.bookTicket("PNR-777", "express-5", "2026-10-10", [passenger], QuotaType.TATKAL);
  console.log("PNR777 Status (Expected CONFIRMED via General fallback): " + pnr2.status);

  const pnr3 = system.bookTicket("PNR-888", "express-5", "2026-10-10", [passenger], QuotaType.TATKAL);
  console.log("PNR888 Status before (Expected WAITLISTED): " + pnr3.status);
  system.cancelTicket("PNR-777", 100 * 3600000, 0);
  console.log("PNR888 Status after (Expected CONFIRMED from General pool): " + pnr3.status + " under " + pnr3.bookedUnderQuota);

  console.log("=== TS RAILWAY SIMULATION COMPLETE ===");
}


// Run the demo (directly executable).
runDemoSimulation();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
from enum import Enum
from datetime import datetime, timedelta
from typing import List, Dict, Set, Optional
import threading

class QuotaType(Enum):
    GENERAL = "GENERAL"
    LADIES = "LADIES"
    TATKAL = "TATKAL"
    FOREIGN_TOURIST = "FOREIGN_TOURIST"

class PNRStatus(Enum):
    CONFIRMED = "CONFIRMED"
    WAITLISTED = "WAITLISTED"
    CANCELLED = "CANCELLED"

class Seat:
    def __init__(self, seat_id: str, coach_number: str, seat_number: int, berth_type: str):
        self.seat_id = seat_id
        self.coach_number = coach_number
        self.seat_number = seat_number
        self.berth_type = berth_type

class Passenger:
    def __init__(self, name: str, age: int, gender: str):
        self.name = name
        self.age = age
        self.gender = gender

class PNR:
    def __init__(self, pnr_number: str, train_id: str, travel_date: str, passengers: List[Passenger], booked_under_quota: QuotaType):
        self.pnr_number = pnr_number
        self.train_id = train_id
        self.travel_date = travel_date
        self.passengers = passengers
        self.assigned_seats: List[Seat] = []
        self.status = PNRStatus.WAITLISTED
        self.fare_paid = 0.0
        self.booked_under_quota = booked_under_quota

class RailwayBookingSystem:
    def __init__(self):
        self.quota_inventory: Dict[str, Dict[str, Dict[QuotaType, int]]] = {}
        self.available_seats_map: Dict[str, Dict[str, List[Seat]]] = {}
        self.waitlist_queues: Dict[str, Dict[str, List[PNR]]] = {}
        self.active_bookings: Dict[str, PNR] = {}
        self.segment_locks: Dict[str, threading.Lock] = {}
        self.base_fare = 500.0
        self._global_lock = threading.Lock()

    def _get_segment_lock(self, train_id: str, travel_date: str) -> threading.Lock:
        key = f"{train_id}_{travel_date}"
        with self._global_lock:
            if key not in self.segment_locks:
                self.segment_locks[key] = threading.Lock()
            return self.segment_locks[key]

    def initialize_train_route(self, train_id: str, date_str: str, total_seats: List[Seat], quota_distribution: Dict[QuotaType, int]) -> None:
        quota_total = sum(quota_distribution.values())
        if quota_total != len(total_seats):
            raise ValueError(f"Quotas total {quota_total} but the route has {len(total_seats)} seats.")
        self.quota_inventory.setdefault(train_id, {}).setdefault(date_str, {})
        for quota, count in quota_distribution.items():
            self.quota_inventory[train_id][date_str][quota] = count

        self.available_seats_map.setdefault(train_id, {})[date_str] = list(total_seats)
        self.waitlist_queues.setdefault(train_id, {}).setdefault(date_str, [])

    def book_ticket(self, pnr_number: str, train_id: str, date_str: str, passengers: List[Passenger], preferred_quota: QuotaType) -> PNR:
        ticket_count = len(passengers)
        lock = self._get_segment_lock(train_id, date_str)

        with lock:
            train_quotas = self.quota_inventory.get(train_id, {}).get(date_str)
            if not train_quotas:
                raise ValueError("Route/Date segment not initialized.")

            preferred_stock = train_quotas.get(preferred_quota, 0)
            general_stock = train_quotas.get(QuotaType.GENERAL, 0)

            final_quota = preferred_quota
            available = preferred_stock

            if available < ticket_count:
                if preferred_quota != QuotaType.GENERAL and general_stock >= ticket_count:
                    final_quota = QuotaType.GENERAL
                    available = general_stock
                else:
                    pnr = PNR(pnr_number, train_id, date_str, passengers, preferred_quota)
                    pnr.fare_paid = self._calculate_fare(preferred_quota, ticket_count)
                    pnr.status = PNRStatus.WAITLISTED
                    self.waitlist_queues[train_id][date_str].append(pnr)
                    self.active_bookings[pnr_number] = pnr
                    return pnr

            train_quotas[final_quota] -= ticket_count

            pnr = PNR(pnr_number, train_id, date_str, passengers, final_quota)
            pnr.status = PNRStatus.CONFIRMED
            pnr.fare_paid = self._calculate_fare(final_quota, ticket_count)

            free_seats = self.available_seats_map[train_id][date_str]
            for _ in range(ticket_count):
                pnr.assigned_seats.append(free_seats.pop(0))

            self.active_bookings[pnr_number] = pnr
            return pnr

    def cancel_ticket(self, pnr_number: str, departure_dt: datetime, cancel_dt: datetime) -> float:
        pnr = self.active_bookings.get(pnr_number)
        if not pnr or pnr.status == PNRStatus.CANCELLED:
            raise ValueError("Active PNR not found.")

        lock = self._get_segment_lock(pnr.train_id, pnr.travel_date)
        with lock:
            refund = self._compute_refund(pnr.fare_paid, departure_dt, cancel_dt)
            pnr.status = PNRStatus.CANCELLED

            seats_released = list(pnr.assigned_seats)
            pnr.assigned_seats.clear()

            train_quotas = self.quota_inventory[pnr.train_id][pnr.travel_date]
            train_quotas[pnr.booked_under_quota] += len(pnr.passengers)
            self.available_seats_map[pnr.train_id][pnr.travel_date].extend(seats_released)

            self._process_waitlist_promotions(pnr.train_id, pnr.travel_date)
            return refund

    def _process_waitlist_promotions(self, train_id: str, date_str: str) -> None:
        waitlist = self.waitlist_queues[train_id][date_str]
        train_quotas = self.quota_inventory[train_id][date_str]
        free_seats = self.available_seats_map[train_id][date_str]

        idx = 0
        while idx < len(waitlist) and free_seats:
            next_pnr = waitlist[idx]
            count = len(next_pnr.passengers)
            own_quota = next_pnr.booked_under_quota
            own_stock = train_quotas.get(own_quota, 0)
            general_stock = train_quotas.get(QuotaType.GENERAL, 0)

            # Same two step check as book_ticket: own quota first, then the General pool
            granted = None
            if own_stock >= count:
                granted = own_quota
            elif own_quota != QuotaType.GENERAL and general_stock >= count:
                granted = QuotaType.GENERAL

            if granted is not None:
                waitlist.pop(idx)
                train_quotas[granted] -= count
                if granted != own_quota:
                    next_pnr.booked_under_quota = granted
                    next_pnr.fare_paid = self._calculate_fare(granted, count)
                next_pnr.status = PNRStatus.CONFIRMED

                for _ in range(count):
                    next_pnr.assigned_seats.append(free_seats.pop(0))
            else:
                idx += 1

    def _calculate_fare(self, quota: QuotaType, count: int) -> float:
        multiplier = 1.0
        if quota == QuotaType.TATKAL:
            multiplier = 1.3
        elif quota == QuotaType.FOREIGN_TOURIST:
            multiplier = 1.5
        return self.base_fare * multiplier * count

    def _compute_refund(self, fare: float, departure_dt: datetime, cancel_dt: datetime) -> float:
        hours = (departure_dt - cancel_dt).total_seconds() / 3600
        if hours >= 48:
            return fare * 0.90
        if hours >= 24:
            return fare * 0.75
        if hours >= 12:
            return fare * 0.50
        return 0.0

if __name__ == "__main__":
    print("=== STARTING PYTHON RAILWAY SIMULATION ===")
    system = RailwayBookingSystem()
    
    total_seats = [
        Seat("S1", "A1", 1, "LOWER"),
        Seat("S2", "A1", 2, "UPPER")
    ]
    distribution = {
        QuotaType.GENERAL: 1,
        QuotaType.TATKAL: 1
    }
    system.initialize_train_route("exp-1", "2026-06-05", total_seats, distribution)

    p1 = Passenger("Ankit", 28, "M")
    res1 = system.book_ticket("PNR-100", "exp-1", "2026-06-05", [p1], QuotaType.GENERAL)
    print(f"PNR-100 Status: {res1.status.name} | Seats: {[s.seat_id for s in res1.assigned_seats]}")
    
    res2 = system.book_ticket("PNR-200", "exp-1", "2026-06-05", [p1], QuotaType.GENERAL)
    print(f"PNR-200 Status: {res2.status.name} (Waiting list expected)")

    print("--- Waitlisted Tatkal PNR promoted from the General pool ---")
    system.initialize_train_route("exp-2", "2026-06-05", [Seat("T1", "B1", 1, "LOWER"), Seat("T2", "B1", 2, "UPPER")], {QuotaType.GENERAL: 1, QuotaType.TATKAL: 1})
    system.book_ticket("PNR-A", "exp-2", "2026-06-05", [p1], QuotaType.TATKAL)
    system.book_ticket("PNR-B", "exp-2", "2026-06-05", [p1], QuotaType.TATKAL)  # falls back to General
    res_c = system.book_ticket("PNR-C", "exp-2", "2026-06-05", [p1], QuotaType.TATKAL)
    print(f"PNR-C before: {res_c.status.name}")
    system.cancel_ticket("PNR-B", datetime(2026, 6, 5, 20, 0), datetime(2026, 6, 4, 20, 0))
    print(f"PNR-C after: {res_c.status.name} under {res_c.booked_under_quota.name}")

    print("=== PYTHON RAILWAY SIMULATION COMPLETE ===")
`;

export const content: ProblemContent = {
  slug: "62-railway-booking",
  quickCard: {
    kind: "lld",
    entities: [
      "RailwayBookingSystem",
      "PNR",
      "Seat",
      "Passenger",
      "QuotaType",
      "PNRStatus",
    ],
    patterns: [
      { pattern: "Per-Segment Locking", where: "One `ReentrantLock` per train and date serializes booking and cancellation, so unrelated trains never contend." },
      { pattern: "Iterator", where: "Java's `processWaitlistPromotions` walks a `CopyOnWriteArrayList` snapshot iterator, so removing a confirmed PNR mid-loop is safe." },
    ],
    keyIdea: "Quotas are separate counters over one physical seat pool. A request tries its preferred quota, then the shared General pool, else it waitlists. Promotion is event-driven and runs only on cancellation, walking the waitlist in queue order and trying the same General fallback.",
    hazard: "Two bookings racing for the last seats of one train and date. `bookTicket()` and `cancelTicket()` hold one `ReentrantLock` per train and date while they check quota, deduct, assign seats and promote.",
    extensions: [
      "Add an RAC status between waitlist and confirmed as one more `PNRStatus` transition.",
      "Make refunds depend on quota, for example no refund on Tatkal, by extracting `computeRefund` into a swappable refund strategy.",
      "Track availability per leg of a multi-stop route by keying seat pools on journey segment.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Four threads book Tatkal with two Tatkal seats left. How does the design guarantee exactly two confirmations?",
        answer: "bookTicket takes the ReentrantLock for that train and date from getSegmentLock before it reads the AtomicInteger for the quota. The read of preferredStock.get(), the addAndGet(-ticketCount) and the freeSeats.remove(0) calls all happen inside that one lock, so the check and the deduction cannot interleave. The first two threads deduct and get CONFIRMED, and the next two see stock below ticketCount, miss the General fallback and join waitlistQueues. The AtomicInteger is not what protects this. The lock is, and a different train never waits on it.",
        level: "senior",
      },
      {
        question: "A Tatkal PNR is waitlisted and a General ticket for the same train is cancelled. Does the Tatkal PNR get promoted?",
        answer: "Yes. processWaitlistPromotions repeats the two step check from bookTicket. It tries the PNR's own quota first, then the General pool when the own quota is short. When General supplies the seats, the PNR gets setBookedUnderQuota(GENERAL) so a later cancel restores the right counter, and the fare is recalculated at the General rate as bookTicket does. The cost is that no refund of the difference is modelled, and whether a waitlisted Tatkal buyer should accept a General seat at all is a policy question.",
        level: "senior",
      },
      {
        question: "Is the waitlist strictly first come first served?",
        answer: "Not strictly. processWaitlistPromotions walks the list in order and skips any PNR whose quota counter is below its passenger count, then continues to later entries. A party of four at the head is passed over when only one seat frees, and a single traveller behind it can be confirmed. This avoids blocking the queue but can starve large groups forever. For strict order, stop the loop at the first PNR that does not fit. A middle path is to let a later PNR jump ahead only a bounded number of times before the head must be served.",
        level: "senior",
      },
      {
        question: "How do you test the refund slabs and the cancellation path without waiting or mocking a clock?",
        answer: "cancelTicket receives both departureTime and cancelTime, and computeRefund is a pure function of fare and those two values, so no clock is involved. Cancel with exactly 48, 24 and 12 hours of gap and assert 90, 75 and 50 percent, and 11 hours for zero. Note that ChronoUnit.HOURS.between truncates, so 23 hours 59 minutes counts as 23 and falls in the 50 percent slab. Also cancel twice and assert IllegalStateException, and cancel a waitlisted PNR to prove it leaves the waitlist without touching seats or quota.",
        level: "senior",
      },
      {
        question: "initializeTrainRoute is given quotas that add up to more than the seat list. What happens now?",
        answer: "The design assumes the quota counters always add up to the free seat count, so initializeTrainRoute throws IllegalArgumentException when the quota sum differs from totalSeats.size(). Without that check, a sixth booking against 5 Seat objects would pass the quota check, deduct the AtomicInteger, and then fail in freeSeats.remove(0). What remains is that bookTicket still deducts before it takes seats, so deduct after seats are taken or restore the count in a catch for defence in depth.",
        level: "senior",
      },
      {
        question: "Business wants Tatkal tickets non refundable. Where does that change go and what gets in the way?",
        answer: "computeRefund takes only fare and the two times, so it cannot see the quota. cancelTicket does have pnr.getBookedUnderQuota, so I would extract a RefundPolicy interface, pick the implementation by quota, and call it from cancelTicket. The catch is that bookedUnderQuota records where the seat was actually taken. A Tatkal request that fell back to General is stored as GENERAL, so it would get General refund rules. Decide whether policy follows the quota requested or the quota granted, and store the requested quota on PNR if it must follow the request.",
        level: "staff",
      },
      {
        question: "A Tatkal rush hits one popular train and date, and the booking service now runs on several machines. What breaks?",
        answer: "The segment lock and all inventory maps live inside one JVM, so two machines would both sell the last seat. The lock key of train and date is also a single serialization point, so every Tatkal request for that train queues on it, which is acceptable only if the critical section stays short. Move the counters and seats into a database and make the booking one transaction, either with a row lock on the segment or a version check that retries. The cost is lower throughput per train, so add a request queue in front to smooth the burst.",
        level: "staff",
      },
      {
        question: "The route has several stops and a seat can be sold for part of the journey. What does the current model need?",
        answer: "availableSeatsMap is one list of seats per train and date, so a seat is either free or taken for the whole trip. Partial journeys need occupancy per leg, for example each Seat with a bit set over legs, and a booking needs a seat free on every leg between boarding and destination. Quota counters would also be per leg, and promotion must check every leg. Taking the first seat with remove(0) no longer works because choosing seats well matters. The cost is a harder allocator that tries to keep long gaps free for later passengers.",
        level: "staff",
      },
    ],
  },
  title: "Railway Booking System",
  order: 62,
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
              <li><strong>Hierarchical Quota Allocation Engine</strong>: Handles General, Tatkal, Ladies, and Foreign Quotas with automatic General pool fallbacks.</li>
              <li><strong>Waitlist Management</strong>: Holds waitlisted PNR entities and resolves active promotions automatically upon cancellation.</li>
              <li><strong>PNR Lifecycle Transitions</strong>: A <code>WAITLISTED</code> ticket becomes <code>CONFIRMED</code> when a cancellation frees capacity, and a <code>CANCELLED</code> PNR cannot be cancelled again.</li>
              <li><strong>Dynamic Hourly Refund Engine</strong>: Automatically calculates refunds based on standard cancellation policies.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>IRCTC Legacy Serial Sockets</strong>: Stubbed database calculations instead of live governmental mainframes integration.</li>
              <li><strong>Live GPS Telemetry Tracking</strong>: Skips dynamic mapping of trains on tracks and signaling networks.</li>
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
          <p>The booking system is the coordinator, keyed by train and travel date. For each segment it holds a quota inventory, a pool of free seats, and a waitlist queue, all guarded by a per-segment lock. A PNR records the passengers, assigned seats, status, and the quota it was booked under. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Railway Booking System  ·  UML Class Diagram
================================================================================================================

  ┌───────────────────────────────────────────────────────────────┐
  │                     RailwayBookingSystem                      │
  ├───────────────────────────────────────────────────────────────┤
  │ - segmentLocks: Map<key, ReentrantLock>                       │
  │ - quotaInventory: Map<train, Map<date, Map<QuotaType, int>>>  │
  │ - availableSeatsMap: Map<train, Map<date, List<Seat>>>        │
  │ - waitlistQueues: Map<train, Map<date, List<PNR>>>            │
  │ - activeBookings: Map<String, PNR>                            │
  ├───────────────────────────────────────────────────────────────┤
  │ + bookTicket(..)  «AHA quota fallback»                        │
  │ + cancelTicket(..)  «AHA promote + refund»                    │
  │ - processWaitlistPromotions(train, date)                      │
  └─────────────────┬─────────────────────────────────────────────┘
                    │
                    ┼
                    │ creates & tracks
                    ▼
  ┌───────────────────────────────────┐     ┌────────────────────────┐     ┌───────────────────┐     ┌──────────────────────────┐
  │                PNR                │     │          Seat          │     │     Passenger     │     │          «enum»          │
  ├───────────────────────────────────┤     ├────────────────────────┤     ├───────────────────┤     │        QuotaType         │
  │ - pnrNumber, trainId, travelDate  │     │ - seatId, coachNumber  │     │ - name: String    │     ├──────────────────────────┤
  │ - passengers: List<Passenger>     │     │ - seatNumber: int      │     │ - age: int        │     │ GENERAL, LADIES          │
  │ - assignedSeats: List<Seat>       │     │ - berthType: String    │     │ - gender: String  │     │ TATKAL, FOREIGN_TOURIST  │
  │ - status: PNRStatus               │     └────────────────────────┘     └───────────────────┘     └──────────────────────────┘
  │ - farePaid: double                │
  │ - bookedUnderQuota: QuotaType     │
  └───────────────────────────────────┘

  PNR ── holds ──▶ Passenger[]  +  Seat[]   ·   booked under one QuotaType
  GENERAL pool is the overflow buffer when a preferred quota is exhausted

  AHA: a request tries its PREFERRED quota, then falls back to the shared GENERAL pool, else it WAITLISTS.
  Promotion is event-driven: a CANCELLATION restores seats+quota, then the waitlist is walked in order and
  the first PNRs that FIT are confirmed. Refund is a step function of hours-to-departure (slabs), not a formula.

  Legend:   ──▶ creates/holds    per-(train,date) segment lock serializes that segment    «enum» quota
`} />
          <ul>
            <li><strong>PNR</strong>: Tracks passengers, assigned seats, status, fare paid, and the quota it was booked under.</li>
            <li><strong>Per-segment state</strong>: Quota counts, free seats, and the waitlist are all keyed by train and date so unrelated trains never contend.</li>
            <li><strong>Seat</strong>: Keeps coach, number, and berth type for the physical layout.</li>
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
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/iterator" className="content-internal-link">Iterator Pattern</Link> (Waitlist Promotion)</strong>: In the Java blueprint, <code>processWaitlistPromotions</code> iterates a <code>CopyOnWriteArrayList</code> of waitlisted PNRs. That list hands out a snapshot iterator, so the loop can call <code>waitlist.remove</code> on a PNR it just confirmed without a <code>ConcurrentModificationException</code>. The TypeScript and Python blueprints walk the list by index instead.</li>
            <li><strong>PNR Status Is An Enum, Not The State Pattern</strong>: <code>PNRStatus</code> is a field on <code>PNR</code> that <code>bookTicket</code>, <code>cancelTicket</code> and the promotion loop assign directly. There are no state classes, so the lifecycle from waitlisted to confirmed to cancelled is a plain status flag.</li>
            <li><strong>Refund Slabs Are A Method, Not A Strategy</strong>: <code>computeRefund</code> is one private method with an if chain over the hours to departure. Pulling it into a refund policy interface would turn it into a Strategy.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: <code>PNR</code>, <code>Seat</code> and <code>Passenger</code> are small data holders, but <code>RailwayBookingSystem</code> still handles quota, seats, waitlist, fare and refund together, so splitting out fare and refund classes is the natural next refactor.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Quota Fallback, Waitlist Promotion & Refund Slabs",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Railway booking is a constrained allocation problem with a queue attached. Three rules define its behavior: how a request falls back across quotas, how cancellations promote the waitlist, and how time to departure scales the refund.</p>
          <h3>Quota Allocation With General Fallback</h3>
          <p>A request names a preferred quota such as Tatkal or Ladies. If that pool has room, it is deducted and seats are assigned. If not, the engine attempts the shared General pool before giving up. Only when both are exhausted does the request join the waitlist. The aha moment is that quotas are separate counters over one physical seat pool, so the fallback order encodes railway policy directly, and the General pool acts as the overflow buffer for every specialized quota. Route setup rejects quota counts that do not sum to the seat count, so the counters and the seat list cannot drift apart.</p>
          <h3>Waitlist Promotion Is Event-Driven</h3>
          <p>Nothing scans the waitlist on a timer. Promotion is triggered by the only event that frees capacity, a cancellation. When a confirmed ticket is cancelled, its seats return to the pool and its quota counter is restored, then the engine walks the waitlist in order and confirms the first entries that now fit, trying each entry&rsquo;s own quota and then the General pool. Processing in queue order preserves fairness, and checking group size against freed capacity means a party of four is skipped until four seats actually exist rather than being split.</p>
          <h3>Refund Slabs By Time To Departure</h3>
          <p>The refund is a step function of hours between cancellation and departure: the earlier you cancel the more you recover, dropping to nothing inside the final window. Modeling it as explicit slabs rather than a formula matches how real carriers publish their policy and makes the rule trivial to audit or change.</p>
          <ol>
            <li>Reject a route whose quota counts do not add up to its seat count.</li>
            <li>Try the preferred quota, then fall back to the General pool.</li>
            <li>If both are full, append the PNR to the waitlist queue.</li>
            <li>On cancellation, restore seats and quota, then promote in queue order using the same preferred then General check.</li>
            <li>Compute the refund from the hours-to-departure slab.</li>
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
          <h3>Booking & Auto-Promotion Pipelines</h3>
          <ol>
            <li><strong>Quota Evaluation & Allocation</strong>:
              <ol type="a">
                <li>Receive preferred quota request (e.g. Ladies or Tatkal) and verify slot inventory.</li>
                <li>If slot is available, deduct count and associate specific seat IDs.</li>
                <li>If preferred slot is full, check General pool slots. If that is also full, push passenger into Waitlist queue.</li>
              </ol>
            </li>
            <li><strong>Waitlist Promotion on Cancellation</strong>:
              <ol type="a">
                <li>Release seats and restore quota stock on cancel requests.</li>
                <li>Evaluate first PNR waiting in the queue.</li>
                <li>If the PNR&rsquo;s own quota, or else the General pool, satisfies the waiting group size, dequeue, allocate seats, and set PNR status to CONFIRMED. A PNR served from General is recorded under General.</li>
              </ol>
            </li>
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
            Ensuring high-frequency, thread-safe reservations in high-demand tatkal moments:
          </p>
          <ul>
            <li><strong>Deadlock-Free Segment locks</strong>: Segments locks per train and travel date using high-performance striping.</li>
            <li><strong>Copy-on-Write collections</strong>: Handles seat lists and waitlist queues using thread-safe, concurrent collections.</li>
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
          <p>Production reference implementations demonstrating waitlist promotions, quota allocations, and cancellation refunds in Java, TypeScript, and Python.</p>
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
          <p>Railway booking is a concurrent allocation and queueing problem, so it connects to other reservation and state-driven designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/06-movie-booking-bms" className="content-internal-link">Movie Booking (BookMyShow)</Link> shares seat allocation under high contention.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/60-property-rental-airbnb" className="content-internal-link">Property Rental (Airbnb)</Link> shares striped locks and cancellation with refund rules.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/53-airport-management" className="content-internal-link">Airport Management</Link> shares scarce-resource scheduling and reassignment.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/iterator" className="content-internal-link">Iterator</Link> lets the Java promotion loop remove confirmed PNRs from the waitlist safely.</li>
          </ul>
        </div>
      ),
    },
  ],
};
