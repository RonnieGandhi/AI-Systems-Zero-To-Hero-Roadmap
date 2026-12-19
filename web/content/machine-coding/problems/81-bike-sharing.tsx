import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Bike Sharing System";
export const summary = "Design a bike-sharing platform supporting dock/dockless bikes, QR/PIN-based unlock, trip lifecycle management, geofenced parking zones, and per-minute billing.";
export const category = "Marketplace";
export const difficulty = 3;
export const keyFocus = "IoT Lock, Trip Lifecycle";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

enum BikeStatus {
    AVAILABLE, IN_USE, MAINTENANCE
}

enum TripStatus {
    ACTIVE, COMPLETED, UNPAID
}

class Point {
    private final double lat;
    private final double lng;

    public Point(double lat, double lng) {
        this.lat = lat;
        this.lng = lng;
    }

    public double getLat() { return lat; }
    public double getLng() { return lng; }

    public double distanceTo(Point other) {
        double R = 6371000.0; // Earth's radius in meters
        double latDist = Math.toRadians(other.lat - this.lat);
        double lngDist = Math.toRadians(other.lng - this.lng);
        double a = Math.sin(latDist / 2) * Math.sin(latDist / 2)
                + Math.cos(Math.toRadians(this.lat)) * Math.cos(Math.toRadians(other.lat))
                * Math.sin(lngDist / 2) * Math.sin(lngDist / 2);
        double c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c;
    }
}

class Bike {
    private final String bikeId;
    private final AtomicReference<BikeStatus> status = new AtomicReference<>(BikeStatus.AVAILABLE);
    private volatile Point location;
    private volatile String currentDockId = null;

    public Bike(String bikeId, Point initialLocation) {
        this.bikeId = bikeId;
        this.location = initialLocation;
    }

    public String getBikeId() { return bikeId; }
    public BikeStatus getStatus() { return status.get(); }
    public boolean compareAndSetStatus(BikeStatus expect, BikeStatus update) {
        return status.compareAndSet(expect, update);
    }
    public void setStatus(BikeStatus s) { status.set(s); }
    public Point getLocation() { return location; }
    public void setLocation(Point location) { this.location = location; }
    public String getCurrentDockId() { return currentDockId; }
    public void setCurrentDockId(String currentDockId) { this.currentDockId = currentDockId; }
}

class Dock {
    private final String dockId;
    private final Point location;
    private final int capacity;
    private int occupiedSlots = 0;

    public Dock(String dockId, Point location, int capacity) {
        this.dockId = dockId;
        this.location = location;
        this.capacity = capacity;
    }

    public synchronized boolean hasAvailableSlots() {
        return occupiedSlots < capacity;
    }

    public synchronized boolean incrementOccupied() {
        if (occupiedSlots < capacity) {
            occupiedSlots++;
            return true;
        }
        return false;
    }

    public synchronized void decrementOccupied() {
        if (occupiedSlots > 0) {
            occupiedSlots--;
        }
    }

    public String getDockId() { return dockId; }
    public Point getLocation() { return location; }
    public int getCapacity() { return capacity; }
    public synchronized int getOccupiedSlots() { return occupiedSlots; }
}

class ParkingZone {
    private final String zoneId;
    private final Point center;
    private final double radiusMeters;

    public ParkingZone(String zoneId, Point center, double radiusMeters) {
        this.zoneId = zoneId;
        this.center = center;
        this.radiusMeters = radiusMeters;
    }

    public boolean contains(Point point) {
        return center.distanceTo(point) <= radiusMeters;
    }

    public String getZoneId() { return zoneId; }
}

class Trip {
    private final String tripId;
    private final String userId;
    private final String bikeId;
    private final long startTimeMs;
    private final Point startLocation;
    private volatile long endTimeMs = 0L;
    private volatile Point endLocation = null;
    private volatile double fare = 0.0;
    private volatile TripStatus status = TripStatus.ACTIVE;
    private final AtomicBoolean ending = new AtomicBoolean(false);

    public Trip(String tripId, String userId, String bikeId, Point startLocation) {
        this.tripId = tripId;
        this.userId = userId;
        this.bikeId = bikeId;
        this.startTimeMs = System.currentTimeMillis();
        this.startLocation = startLocation;
    }

    public void completeTrip(Point endLocation, double fare) {
        this.endTimeMs = System.currentTimeMillis();
        this.endLocation = endLocation;
        this.fare = fare;
        this.status = TripStatus.COMPLETED;
    }

    // Exactly one caller wins the right to end this trip, so a double return runs once.
    public boolean beginEnding() { return ending.compareAndSet(false, true); }
    public void abortEnding() { ending.set(false); }

    public String getTripId() { return tripId; }
    public String getUserId() { return userId; }
    public String getBikeId() { return bikeId; }
    public long getStartTimeMs() { return startTimeMs; }
    public Point getStartLocation() { return startLocation; }
    public long getEndTimeMs() { return endTimeMs; }
    public Point getEndLocation() { return endLocation; }
    public double getFare() { return fare; }
    public TripStatus getStatus() { return status; }
}

class BillingEngine {
    private static final double BASE_FEE = 2.0;
    private static final double RATE_PER_MINUTE = 0.15;
    private static final double DAILY_MAX_CAP = 20.0;

    // The cap applies to the rider's total for the day, so earlier fares use up part of it.
    public static double calculateFare(long startTimeMs, long endTimeMs, double alreadyChargedToday) {
        long durationMs = endTimeMs - startTimeMs;
        if (durationMs < 0) durationMs = 0;
        
        double durationMinutes = durationMs / 60000.0;
        double charge = BASE_FEE + (durationMinutes * RATE_PER_MINUTE);
        double remainingCap = Math.max(0.0, DAILY_MAX_CAP - alreadyChargedToday);
        return Math.min(charge, remainingCap);
    }
}

class LockController {
    // Simulates an IoT Lock gateway unlock command
    public boolean sendUnlockSignal(String bikeId) {
        System.out.println("IOT SIGNAL -> Unlocking Bike: " + bikeId);
        return true; // Return successful hardware feedback
    }

    public boolean sendLockSignal(String bikeId) {
        System.out.println("IOT SIGNAL -> Locking Bike: " + bikeId);
        return true;
    }
}

class BikeSharingService {
    private final ConcurrentHashMap<String, Bike> bikes = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Dock> docks = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, ParkingZone> geofences = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Trip> activeTrips = new ConcurrentHashMap<>(); // userId -> Trip
    private final ConcurrentHashMap<String, List<Trip>> userHistory = new ConcurrentHashMap<>();
    
    private static final long DAY_MS = 24L * 60 * 60 * 1000;
    private final LockController lockController;

    public BikeSharingService() { this(new LockController()); }
    public BikeSharingService(LockController lockController) { this.lockController = lockController; }

    public boolean hasActiveTrip(String userId) { return activeTrips.containsKey(userId); }

    // Sum of fares already charged to this rider on the UTC day of the given time.
    private double chargedOnSameDay(String userId, long timeMs) {
        double total = 0.0;
        for (Trip t : userHistory.getOrDefault(userId, Collections.emptyList())) {
            if (t.getStartTimeMs() / DAY_MS == timeMs / DAY_MS) total += t.getFare();
        }
        return total;
    }

    public void registerBike(Bike bike) {
        bikes.put(bike.getBikeId(), bike);
    }

    public void registerDock(Dock dock) {
        docks.put(dock.getDockId(), dock);
    }

    public void registerParkingZone(ParkingZone zone) {
        geofences.put(zone.getZoneId(), zone);
    }

    // Dynamic Unlock Sequence
    public Trip unlockBike(String userId, String bikeId) {
        Bike bike = bikes.get(bikeId);
        if (bike == null) throw new IllegalArgumentException("Bike does not exist!");

        String tripId = UUID.randomUUID().toString();
        Trip trip = new Trip(tripId, userId, bikeId, bike.getLocation());

        // Claim the rider first, so two unlocks by one rider cannot both proceed
        if (activeTrips.putIfAbsent(userId, trip) != null) {
            throw new IllegalStateException("User already has an active trip!");
        }

        // Atomically transitions bike state
        if (!bike.compareAndSetStatus(BikeStatus.AVAILABLE, BikeStatus.IN_USE)) {
            activeTrips.remove(userId, trip);
            throw new IllegalStateException("Bike is not available for booking!");
        }

        // Dispatch hardware signal. A thrown error is treated like a false answer.
        boolean hardwareSuccess;
        try {
            hardwareSuccess = lockController.sendUnlockSignal(bikeId);
        } catch (RuntimeException e) {
            hardwareSuccess = false;
        }
        if (!hardwareSuccess) {
            bike.setStatus(BikeStatus.AVAILABLE); // Rollback state
            activeTrips.remove(userId, trip);     // Release the rider claim
            throw new RuntimeException("Hardware failed to unlock bike!");
        }

        // Release occupied slot if bike was in a dock
        if (bike.getCurrentDockId() != null) {
            Dock dock = docks.get(bike.getCurrentDockId());
            if (dock != null) {
                dock.decrementOccupied();
            }
            bike.setCurrentDockId(null);
        }

        System.out.println("TRIP STARTED -> User: " + userId + " | Trip: " + tripId + " | Bike: " + bikeId);
        return trip;
    }

    // Dynamic Return & End Trip Sequence
    public void lockBike(String userId, Point returnLocation) {
        Trip trip = activeTrips.get(userId);
        if (trip == null) {
            throw new IllegalStateException("No active trip found for user!");
        }

        String bikeId = trip.getBikeId();
        Bike bike = bikes.get(bikeId);
        if (bike == null) return;

        // Claim the return first, so a double tap runs the rest only once
        if (!trip.beginEnding()) {
            throw new IllegalStateException("Trip is already being ended!");
        }

        // Verify IoT lock feedback. A thrown error is treated like a false answer.
        boolean hardwareSuccess;
        try {
            hardwareSuccess = lockController.sendLockSignal(bikeId);
        } catch (RuntimeException e) {
            hardwareSuccess = false;
        }
        if (!hardwareSuccess) {
            trip.abortEnding(); // The rider can retry the return
            throw new RuntimeException("Hardware failed to confirm lock status!");
        }

        // Parking zone verification (Dock or Dockless geofence)
        boolean validParking = false;
        String dockIdMatched = null;

        // 1. Check if parked at a dock
        for (Dock dock : docks.values()) {
            if (dock.getLocation().distanceTo(returnLocation) <= 15.0) { // Within 15 meters
                if (dock.incrementOccupied()) {
                    validParking = true;
                    dockIdMatched = dock.getDockId();
                    break;
                }
            }
        }

        // 2. Check if parked inside a dockless geofence zone
        if (!validParking) {
            for (ParkingZone zone : geofences.values()) {
                if (zone.contains(returnLocation)) {
                    validParking = true;
                    break;
                }
            }
        }

        if (!validParking) {
            System.out.println("OUT-OF-BOUNDS WARNING -> User parked outside permitted zone. Applying surcharge penalty!");
            // Surcharges could be applied to fare calculations here
        }

        // Finalize state updates
        long now = System.currentTimeMillis();
        double chargedToday = chargedOnSameDay(userId, trip.getStartTimeMs());
        double fare = Math.round(BillingEngine.calculateFare(trip.getStartTimeMs(), now, chargedToday) * 100.0) / 100.0;

        trip.completeTrip(returnLocation, fare);
        bike.setLocation(returnLocation);
        bike.setCurrentDockId(dockIdMatched);
        bike.setStatus(BikeStatus.AVAILABLE);

        activeTrips.remove(userId);
        userHistory.computeIfAbsent(userId, k -> new CopyOnWriteArrayList<>()).add(trip);

        System.out.println("TRIP CONCLUDED -> User: " + userId + " | Fare: $" + fare + " | Parked Dock: " + (dockIdMatched != null ? dockIdMatched : "Dockless Zone"));
    }

    public List<Trip> getUserHistory(String userId) {
        return userHistory.getOrDefault(userId, Collections.emptyList());
    }
}

class FailingLockController extends LockController {
    @Override
    public boolean sendUnlockSignal(String bikeId) {
        throw new RuntimeException("gateway timeout");
    }
}

public class Main {
    public static void main(String[] args) throws Exception {
        System.out.println("=== JAVA BIKE SHARING SYSTEM SIMULATION ===");
        BikeSharingService service = new BikeSharingService();

        Point startLoc = new Point(40.7128, -74.0060);
        Bike bike1 = new Bike("bike-101", startLoc);
        service.registerBike(bike1);

        Dock dock1 = new Dock("dock-001", new Point(40.7129, -74.0061), 5);
        dock1.incrementOccupied(); // bike1 is in this dock initially
        bike1.setCurrentDockId("dock-001");
        service.registerDock(dock1);

        ParkingZone zone1 = new ParkingZone("zone-south", new Point(40.7100, -74.0090), 100.0);
        service.registerParkingZone(zone1);

        // Unlock
        Trip trip = service.unlockBike("user-1", "bike-101");
        
        Thread.sleep(100); // simulate a tiny delay
        
        // Return location (near the parking zone)
        Point endLoc = new Point(40.7102, -74.0091);
        service.lockBike("user-1", endLoc);

        System.out.println("User trip count: " + service.getUserHistory("user-1").size());

        // A second return finds no active trip and charges nothing
        try {
            service.lockBike("user-1", endLoc);
        } catch (IllegalStateException e) {
            System.out.println("Second return rejected: " + e.getMessage());
        }
        System.out.println("User trip count after second return: " + service.getUserHistory("user-1").size());

        // The daily cap is shared by all of a rider's trips that day
        System.out.println("Fare for a 200 minute ride, nothing charged yet: $" + BillingEngine.calculateFare(0L, 200 * 60000L, 0.0));
        System.out.println("Fare for a 200 minute ride, $15.0 already charged: $" + BillingEngine.calculateFare(0L, 200 * 60000L, 15.0));

        // A lock gateway that throws leaves the bike rentable and the rider free
        BikeSharingService flaky = new BikeSharingService(new FailingLockController());
        Bike bike2 = new Bike("bike-202", startLoc);
        flaky.registerBike(bike2);
        try {
            flaky.unlockBike("user-2", "bike-202");
        } catch (RuntimeException e) {
            System.out.println("Unlock failed: " + e.getMessage() + " | bike " + bike2.getStatus() + ", rider holds a trip: " + flaky.hasActiveTrip("user-2"));
        }
        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum BikeStatus {
  AVAILABLE = "AVAILABLE",
  IN_USE = "IN_USE",
  MAINTENANCE = "MAINTENANCE"
}

export enum TripStatus {
  ACTIVE = "ACTIVE",
  COMPLETED = "COMPLETED",
  UNPAID = "UNPAID"
}

export class Point {
  constructor(public lat: number, public lng: number) {}

  public distanceTo(other: Point): number {
    const R = 6371000; // Earth radius in meters
    const latDist = (other.lat - this.lat) * Math.PI / 180;
    const lngDist = (other.lng - this.lng) * Math.PI / 180;
    const a = Math.sin(latDist / 2) * Math.sin(latDist / 2)
            + Math.cos(this.lat * Math.PI / 180) * Math.cos(other.lat * Math.PI / 180)
            * Math.sin(lngDist / 2) * Math.sin(lngDist / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }
}

export class Bike {
  public currentDockId: string | null = null;

  constructor(
    public bikeId: string,
    public status: BikeStatus,
    public location: Point
  ) {}
}

export class Dock {
  public occupiedSlots = 0;

  constructor(
    public dockId: string,
    public location: Point,
    public capacity: number
  ) {}

  public hasAvailableSlots(): boolean {
    return this.occupiedSlots < this.capacity;
  }

  public incrementOccupied(): boolean {
    if (this.occupiedSlots < this.capacity) {
      this.occupiedSlots++;
      return true;
    }
    return false;
  }

  public decrementOccupied(): void {
    if (this.occupiedSlots > 0) {
      this.occupiedSlots--;
    }
  }
}

export class ParkingZone {
  constructor(
    public zoneId: string,
    public center: Point,
    public radiusMeters: number
  ) {}

  public contains(point: Point): boolean {
    return this.center.distanceTo(point) <= this.radiusMeters;
  }
}

export interface Trip {
  tripId: string;
  userId: string;
  bikeId: string;
  startTimeMs: number;
  startLocation: Point;
  endTimeMs?: number;
  endLocation?: Point;
  fare?: number;
  status: TripStatus;
}

export class BillingEngine {
  private static readonly BASE_FEE = 2.00;
  private static readonly RATE_PER_MINUTE = 0.15;
  private static readonly DAILY_MAX_CAP = 20.00;

  // The cap applies to the rider's total for the day, so earlier fares use up part of it.
  public static calculateFare(startTimeMs: number, endTimeMs: number, alreadyChargedToday: number = 0): number {
    const durationMs = endTimeMs - startTimeMs;
    const durationMinutes = Math.max(0, durationMs / 60000);
    const charge = this.BASE_FEE + (durationMinutes * this.RATE_PER_MINUTE);
    const remainingCap = Math.max(0, this.DAILY_MAX_CAP - alreadyChargedToday);
    return Math.min(charge, remainingCap);
  }
}

export class LockController {
  public sendUnlockSignal(bikeId: string): boolean {
    console.log("IOT SIGNAL -> Unlocking Bike: " + bikeId);
    return true;
  }

  public sendLockSignal(bikeId: string): boolean {
    console.log("IOT SIGNAL -> Locking Bike: " + bikeId);
    return true;
  }
}

export class BikeSharingService {
  private static readonly DAY_MS = 24 * 60 * 60 * 1000;
  private bikes = new Map<string, Bike>();
  private docks = new Map<string, Dock>();
  private geofences = new Map<string, ParkingZone>();
  private activeTrips = new Map<string, Trip>(); // userId -> Trip
  private userHistory = new Map<string, Trip[]>();

  constructor(private lockController: LockController = new LockController()) {}

  public hasActiveTrip(userId: string): boolean {
    return this.activeTrips.has(userId);
  }

  // Sum of fares already charged to this rider on the UTC day of the given time.
  private chargedOnSameDay(userId: string, timeMs: number): number {
    const day = Math.floor(timeMs / BikeSharingService.DAY_MS);
    return (this.userHistory.get(userId) || [])
      .filter((t) => Math.floor(t.startTimeMs / BikeSharingService.DAY_MS) === day)
      .reduce((sum, t) => sum + (t.fare || 0), 0);
  }

  public registerBike(bike: Bike): void {
    this.bikes.set(bike.bikeId, bike);
  }

  public registerDock(dock: Dock): void {
    this.docks.set(dock.dockId, dock);
  }

  public registerParkingZone(zone: ParkingZone): void {
    this.geofences.set(zone.zoneId, zone);
  }

  public unlockBike(userId: string, bikeId: string): Trip {
    const bike = this.bikes.get(bikeId);
    if (!bike) throw new Error("Bike does not exist!");

    if (this.activeTrips.has(userId)) {
      throw new Error("User already has an active trip!");
    }

    if (bike.status !== BikeStatus.AVAILABLE) {
      throw new Error("Bike is not available for booking!");
    }

    const tripId = Math.random().toString(36).substring(2, 9);
    const trip: Trip = {
      tripId,
      userId,
      bikeId,
      startTimeMs: Date.now(),
      startLocation: bike.location,
      status: TripStatus.ACTIVE
    };

    // Claim the rider and the bike before the hardware call
    this.activeTrips.set(userId, trip);
    bike.status = BikeStatus.IN_USE;

    // A thrown error is treated like a false answer
    let unlocked = false;
    try {
      unlocked = this.lockController.sendUnlockSignal(bikeId);
    } catch (e) {
      unlocked = false;
    }
    if (!unlocked) {
      bike.status = BikeStatus.AVAILABLE; // Rollback state
      this.activeTrips.delete(userId);    // Release the rider claim
      throw new Error("Hardware failed to unlock bike!");
    }

    if (bike.currentDockId) {
      const dock = this.docks.get(bike.currentDockId);
      if (dock) {
        dock.decrementOccupied();
      }
      bike.currentDockId = null;
    }

    return trip;
  }

  public lockBike(userId: string, returnLocation: Point): void {
    const trip = this.activeTrips.get(userId);
    if (!trip) throw new Error("No active trip found for user!");

    const bike = this.bikes.get(trip.bikeId);
    if (!bike) return;

    // A thrown error is treated like a false answer
    let locked = false;
    try {
      locked = this.lockController.sendLockSignal(bike.bikeId);
    } catch (e) {
      locked = false;
    }
    if (!locked) throw new Error("Hardware failed to confirm lock status!");

    let validParking = false;
    let dockIdMatched: string | null = null;

    for (const dock of this.docks.values()) {
      if (dock.location.distanceTo(returnLocation) <= 15) {
        if (dock.incrementOccupied()) {
          validParking = true;
          dockIdMatched = dock.dockId;
          break;
        }
      }
    }

    if (!validParking) {
      for (const zone of this.geofences.values()) {
        if (zone.contains(returnLocation)) {
          validParking = true;
          break;
        }
      }
    }

    if (!validParking) {
      console.log("OUT-OF-BOUNDS WARNING -> User parked outside permitted zone.");
    }

    const now = Date.now();
    const fare = BillingEngine.calculateFare(trip.startTimeMs, now, this.chargedOnSameDay(userId, trip.startTimeMs));

    trip.endTimeMs = now;
    trip.endLocation = returnLocation;
    trip.fare = parseFloat(fare.toFixed(2));
    trip.status = TripStatus.COMPLETED;

    bike.location = returnLocation;
    bike.currentDockId = dockIdMatched;
    bike.status = BikeStatus.AVAILABLE;

    this.activeTrips.delete(userId);
    if (!this.userHistory.has(userId)) {
      this.userHistory.set(userId, []);
    }
    this.userHistory.get(userId)!.push(trip);
  }

  public getUserHistory(userId: string): Trip[] {
    return this.userHistory.get(userId) || [];
  }
}

class FailingLockController extends LockController {
  public sendUnlockSignal(bikeId: string): boolean {
    throw new Error("gateway timeout");
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS BIKE SHARING PLATFORM DEMO ===");
  const service = new BikeSharingService();

  const startLoc = new Point(40.7128, -74.0060);
  const bike1 = new Bike("bike-101", BikeStatus.AVAILABLE, startLoc);
  service.registerBike(bike1);

  const dock1 = new Dock("dock-001", new Point(40.7129, -74.0061), 5);
  dock1.incrementOccupied();
  bike1.currentDockId = "dock-001";
  service.registerDock(dock1);

  const zone1 = new ParkingZone("zone-south", new Point(40.7100, -74.0090), 100);
  service.registerParkingZone(zone1);

  const trip = service.unlockBike("user-1", "bike-101");
  console.log("Trip started: " + trip.tripId);

  // Complete trip at zone-south
  const endLoc = new Point(40.7102, -74.0091);
  service.lockBike("user-1", endLoc);

  const history = service.getUserHistory("user-1");
  console.log("History count: " + history.length + ", fare of last trip: $" + history[0].fare);

  // A second return finds no active trip and charges nothing
  try {
    service.lockBike("user-1", endLoc);
  } catch (e: any) {
    console.log("Second return rejected: " + e.message);
  }
  console.log("History count after second return: " + service.getUserHistory("user-1").length);

  // The daily cap is shared by all of a rider's trips that day
  console.log("Fare for a 200 minute ride, nothing charged yet: $" + BillingEngine.calculateFare(0, 200 * 60000, 0));
  console.log("Fare for a 200 minute ride, $15 already charged: $" + BillingEngine.calculateFare(0, 200 * 60000, 15));

  // A lock gateway that throws leaves the bike rentable and the rider free
  const flaky = new BikeSharingService(new FailingLockController());
  const bike2 = new Bike("bike-202", BikeStatus.AVAILABLE, startLoc);
  flaky.registerBike(bike2);
  try {
    flaky.unlockBike("user-2", "bike-202");
  } catch (e: any) {
    console.log("Unlock failed: " + e.message + " | bike " + bike2.status + ", rider holds a trip: " + flaky.hasActiveTrip("user-2"));
  }
  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import math
import uuid
import threading
from enum import Enum
from typing import List, Dict, Set, Optional

class BikeStatus(Enum):
    AVAILABLE = "AVAILABLE"
    IN_USE = "IN_USE"
    MAINTENANCE = "MAINTENANCE"

class TripStatus(Enum):
    ACTIVE = "ACTIVE"
    COMPLETED = "COMPLETED"
    UNPAID = "UNPAID"

class Point:
    def __init__(self, lat: float, lng: float):
        self.lat = lat
        self.lng = lng

    def distance_to(self, other: "Point") -> float:
        R = 6371000.0 # Earth radius in meters
        lat_dist = math.radians(other.lat - self.lat)
        lng_dist = math.radians(other.lng - self.lng)
        a = (math.sin(lat_dist / 2.0) ** 2 +
             math.cos(math.radians(self.lat)) * math.cos(math.radians(other.lat)) *
             (math.sin(lng_dist / 2.0) ** 2))
        c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
        return R * c

class Bike:
    def __init__(self, bike_id: str, location: Point):
        self.bike_id = bike_id
        self.status = BikeStatus.AVAILABLE
        self.location = location
        self.current_dock_id: Optional[str] = None

class Dock:
    def __init__(self, dock_id: str, location: Point, capacity: int):
        self.dock_id = dock_id
        self.location = location
        self.capacity = capacity
        self.occupied_slots = 0

    def has_available_slots(self) -> bool:
        return self.occupied_slots < self.capacity

    def increment_occupied(self) -> bool:
        if self.occupied_slots < self.capacity:
            self.occupied_slots += 1
            return True
        return False

    def decrement_occupied(self) -> None:
        if self.occupied_slots > 0:
            self.occupied_slots -= 1

class ParkingZone:
    def __init__(self, zone_id: str, center: Point, radius_meters: float):
        self.zone_id = zone_id
        self.center = center
        self.radius_meters = radius_meters

    def contains(self, point: Point) -> bool:
        return self.center.distance_to(point) <= self.radius_meters

class Trip:
    def __init__(self, trip_id: str, user_id: str, bike_id: str, start_location: Point):
        self.trip_id = trip_id
        self.user_id = user_id
        self.bike_id = bike_id
        self.start_time_ms = int(time.time() * 1000)
        self.start_location = start_location
        self.end_time_ms: Optional[int] = None
        self.end_location: Optional[Point] = None
        self.fare: float = 0.0
        self.status = TripStatus.ACTIVE
        self.ending = False  # set under the service lock so a double return runs once

    def complete_trip(self, end_location: Point, fare: float) -> None:
        self.end_time_ms = int(time.time() * 1000)
        self.end_location = end_location
        self.fare = fare
        self.status = TripStatus.COMPLETED

class BillingEngine:
    BASE_FEE = 2.00
    RATE_PER_MINUTE = 0.15
    DAILY_MAX_CAP = 20.00

    @classmethod
    def calculate_fare(cls, start_time_ms: int, end_time_ms: int, already_charged_today: float = 0.0) -> float:
        # The cap applies to the rider's total for the day, so earlier fares use up part of it.
        duration_ms = end_time_ms - start_time_ms
        duration_minutes = max(0.0, duration_ms / 60000.0)
        charge = cls.BASE_FEE + (duration_minutes * cls.RATE_PER_MINUTE)
        remaining_cap = max(0.0, cls.DAILY_MAX_CAP - already_charged_today)
        return min(charge, remaining_cap)

class LockController:
    def send_unlock_signal(self, bike_id: str) -> bool:
        print("IOT SIGNAL -> Unlocking Bike: " + bike_id)
        return True

    def send_lock_signal(self, bike_id: str) -> bool:
        print("IOT SIGNAL -> Locking Bike: " + bike_id)
        return True

class BikeSharingService:
    DAY_MS = 24 * 60 * 60 * 1000

    def __init__(self, lock_controller: Optional[LockController] = None):
        self._lock = threading.Lock()
        self.bikes: Dict[str, Bike] = {}
        self.docks: Dict[str, Dock] = {}
        self.geofences: Dict[str, ParkingZone] = {}
        self.active_trips: Dict[str, Trip] = {}
        self.user_history: Dict[str, List[Trip]] = {}
        self.lock_controller = lock_controller or LockController()

    def has_active_trip(self, user_id: str) -> bool:
        return user_id in self.active_trips

    def _charged_on_same_day(self, user_id: str, time_ms: int) -> float:
        # Sum of fares already charged to this rider on the UTC day of the given time.
        day = time_ms // self.DAY_MS
        return sum(t.fare for t in self.user_history.get(user_id, []) if t.start_time_ms // self.DAY_MS == day)

    def register_bike(self, bike: Bike) -> None:
        self.bikes[bike.bike_id] = bike

    def register_dock(self, dock: Dock) -> None:
        self.docks[dock.dock_id] = dock

    def register_parking_zone(self, zone: ParkingZone) -> None:
        self.geofences[zone.zone_id] = zone

    def unlock_bike(self, user_id: str, bike_id: str) -> Trip:
        bike = self.bikes.get(bike_id)
        if not bike:
            raise ValueError("Bike does not exist!")

        # Claim the rider and the bike together, before the hardware call
        with self._lock:
            if user_id in self.active_trips:
                raise ValueError("User already has an active trip!")
            if bike.status != BikeStatus.AVAILABLE:
                raise ValueError("Bike is not available for booking!")
            trip = Trip(str(uuid.uuid4()), user_id, bike_id, bike.location)
            self.active_trips[user_id] = trip
            bike.status = BikeStatus.IN_USE

        # A raised error is treated like a False answer
        try:
            unlocked = self.lock_controller.send_unlock_signal(bike_id)
        except Exception:
            unlocked = False
        if not unlocked:
            with self._lock:
                bike.status = BikeStatus.AVAILABLE  # Rollback state
                self.active_trips.pop(user_id, None)  # Release the rider claim
            raise RuntimeError("Hardware failed to unlock bike!")

        if bike.current_dock_id:
            dock = self.docks.get(bike.current_dock_id)
            if dock:
                dock.decrement_occupied()
            bike.current_dock_id = None

        return trip

    def lock_bike(self, user_id: str, return_location: Point) -> None:
        trip = self.active_trips.get(user_id)
        if not trip:
            raise ValueError("No active trip found for user!")

        bike = self.bikes.get(trip.bike_id)
        if not bike:
            return

        # Claim the return first, so a double tap runs the rest only once
        with self._lock:
            if trip.ending:
                raise ValueError("Trip is already being ended!")
            trip.ending = True

        # A raised error is treated like a False answer
        try:
            locked = self.lock_controller.send_lock_signal(bike.bike_id)
        except Exception:
            locked = False
        if not locked:
            trip.ending = False  # The rider can retry the return
            raise RuntimeError("Hardware failed to confirm lock status!")

        valid_parking = False
        dock_id_matched = None

        for dock in self.docks.values():
            if dock.location.distance_to(return_location) <= 15.0:
                if dock.increment_occupied():
                    valid_parking = True
                    dock_id_matched = dock.dock_id
                    break

        if not valid_parking:
            for zone in self.geofences.values():
                if zone.contains(return_location):
                    valid_parking = True
                    break

        if not valid_parking:
            print("OUT-OF-BOUNDS WARNING -> User parked outside permitted zone.")

        now = int(time.time() * 1000)
        fare = BillingEngine.calculate_fare(trip.start_time_ms, now, self._charged_on_same_day(user_id, trip.start_time_ms))

        trip.complete_trip(return_location, round(fare, 2))
        bike.location = return_location
        bike.current_dock_id = dock_id_matched
        bike.status = BikeStatus.AVAILABLE

        self.active_trips.pop(user_id, None)
        if user_id not in self.user_history:
            self.user_history[user_id] = []
        self.user_history[user_id].append(trip)
        
    def get_user_history(self, user_id: str) -> List[Trip]:
        return self.user_history.get(user_id, [])

class FailingLockController(LockController):
    def send_unlock_signal(self, bike_id: str) -> bool:
        raise RuntimeError("gateway timeout")

if __name__ == "__main__":
    print("=== PYTHON BIKE SHARING PLATFORM SIMULATION ===")
    service = BikeSharingService()

    start_loc = Point(40.7128, -74.0060)
    bike1 = Bike("bike-101", start_loc)
    service.register_bike(bike1)

    dock1 = Dock("dock-001", Point(40.7129, -74.0061), 5)
    dock1.increment_occupied()
    bike1.current_dock_id = "dock-001"
    service.register_dock(dock1)

    zone1 = ParkingZone("zone-south", Point(40.7100, -74.0090), 100.0)
    service.register_parking_zone(zone1)

    trip = service.unlock_bike("user-1", "bike-101")
    print("Trip started: " + str(trip.trip_id))

    # Return location inside zone-south
    end_loc = Point(40.7102, -74.0091)
    service.lock_bike("user-1", end_loc)

    history = service.get_user_history("user-1")
    print("History count: " + str(len(history)) + ", fare of last trip: $" + str(history[0].fare))

    # A second return finds no active trip and charges nothing
    try:
        service.lock_bike("user-1", end_loc)
    except ValueError as e:
        print("Second return rejected: " + str(e))
    print("History count after second return: " + str(len(service.get_user_history("user-1"))))

    # The daily cap is shared by all of a rider's trips that day
    print("Fare for a 200 minute ride, nothing charged yet: $" + str(BillingEngine.calculate_fare(0, 200 * 60000, 0.0)))
    print("Fare for a 200 minute ride, $15 already charged: $" + str(BillingEngine.calculate_fare(0, 200 * 60000, 15.0)))

    # A lock gateway that raises leaves the bike rentable and the rider free
    flaky = BikeSharingService(FailingLockController())
    bike2 = Bike("bike-202", start_loc)
    flaky.register_bike(bike2)
    try:
        flaky.unlock_bike("user-2", "bike-202")
    except RuntimeError as e:
        print("Unlock failed: " + str(e) + " | bike " + bike2.status.value + ", rider holds a trip: " + str(flaky.has_active_trip("user-2")))
    print("=== END OF PYTHON SIMULATION ===")
`;

export const content: ProblemContent = {
  slug: "81-bike-sharing",
  quickCard: {
    kind: "lld",
    entities: [
      "BikeStatus",
      "Bike",
      "Dock",
      "ParkingZone",
      "Trip",
      "BillingEngine",
      "LockController",
      "BikeSharingService",
    ],
    patterns: [
      { pattern: "Compare-and-Set Guard", where: "`Bike.compareAndSetStatus` moves `BikeStatus` from AVAILABLE to IN_USE atomically, which blocks double booking." },
      { pattern: "Hardware Gateway Stub", where: "`LockController` stands in for the IoT lock, so `BikeSharingService` stays testable without devices." },
      { pattern: "Single Responsibility", where: "Fare math, geofence checks, IoT commands and trip storage each live in their own class." },
    ],
    keyIdea: "Win the bike with one atomic compare-and-set from AVAILABLE to IN_USE in `Bike.compareAndSetStatus`, not a lock around `unlockBike`. Roll back if the hardware unlock fails. On return, try docks first, then geofence circles.",
    hazard: "Two riders scanning one bike, or two returns at one dock. The compare-and-set lets exactly one rider reach IN_USE, and `Dock.incrementOccupied()` is synchronized and refuses when full, so a dock never overfills.",
    extensions: [
      "Add a RESERVED status with an expiry timer, entered through the same compare-and-set transition.",
      "Turn `BillingEngine` into a strategy so subscriptions or free-minute plans swap in without touching trips.",
      "Charge the out-of-zone surcharge into the fare, since a bad return is only flagged today.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "The same rider taps unlock on two bikes at once. What stops both from succeeding?",
        answer: "unlockBike builds the Trip first and claims the rider with activeTrips.putIfAbsent before the compare and set on the bike. The loser of that claim throws, so only one bike ever moves to IN_USE for that rider. If the bike CAS or the hardware step fails afterwards, activeTrips.remove(userId, trip) releases the claim. What remains is a crash between claim and release, so a real store needs a time limit on the claim.",
        level: "senior",
      },
      {
        question: "A rider double taps the return button, so lockBike runs twice at once. Why is the dock counted once?",
        answer: "Both calls read the same Trip, but Trip.beginEnding is an AtomicBoolean compare and set, so only the first caller continues to the dock increment, the fare and the userHistory add. The second throws that the trip is already being ended. If the hardware lock then fails, abortEnding clears the flag so the rider can retry, and the trip stays in activeTrips throughout. What remains is that dock increment and history add are separate steps after the claim.",
        level: "senior",
      },
      {
        question: "What happens when LockController throws instead of returning false?",
        answer: "unlockBike and lockBike wrap the hardware call in try and catch and treat a RuntimeException like a false answer. On unlock the bike goes back to AVAILABLE and the rider claim is removed, so the bike stays rentable. On return the Trip is released with abortEnding so the rider can retry. What remains is that a timeout is ambiguous, since the lock may have opened anyway, so a real client needs idempotent commands keyed by trip id.",
        level: "senior",
      },
      {
        question: "How is the daily cap applied, and where would an out of zone surcharge go?",
        answer: "BillingEngine.calculateFare takes alreadyChargedToday and clamps the charge to what remains of DAILY_MAX_CAP. lockBike sums the fares in userHistory that started on the same UTC day, so the cap applies once per day, not per trip. The surcharge is still only a printed warning, since lockBike knows validParking. I would turn BillingEngine into an instance behind a fare policy that takes the Trip and a parkedInZone flag. The UTC day also differs from the rider's local day.",
        level: "senior",
      },
      {
        question: "How do you test the dock boundary and the fall back to a geofence without real devices or real time?",
        answer: "LockController is a concrete class, so I would extract an interface and pass a fake that can return false or throw. Trip and lockBike read System.currentTimeMillis, so I would inject a clock to get exact fares. Then place returns at just under and just over 15 meters from a dock, fill the dock so incrementOccupied refuses and expect the geofence branch, and check that occupiedSlots changes by exactly one on each successful return.",
        level: "senior",
      },
      {
        question: "Why guard the bike with a compare and set and not a lock around unlockBike?",
        answer: "A lock would serialize every unlock in the city, and the lock would be held during sendUnlockSignal, a slow network call. Bike.compareAndSetStatus decides the winner per bike with no waiting. The cost is that it protects one field only. Bike status, activeTrips and dock counters change in separate steps, which is why unlockBike also needs the putIfAbsent rider claim and lockBike needs Trip.beginEnding. Multi field invariants need extra claims like these or a short lock keyed by rider.",
        level: "staff",
      },
      {
        question: "The city grows to 100 thousand docks. What in lockBike stops scaling and what replaces it?",
        answer: "lockBike loops over docks.values() and computes a haversine distance for each one on every return, and then scans all geofences too. Replace the loop with a grid index. Hash each dock location into a cell, look up the cell of the return point and its eight neighbors, and test only those docks. Docks rarely move, so the index is built in registerDock. The cost is cell size tuning and a second index to maintain for ParkingZone.",
        level: "staff",
      },
      {
        question: "Two app servers now handle unlocks. What stops working and what must the unlock flow look like?",
        answer: "The AtomicReference in Bike and the maps in BikeSharingService are per process, so two servers can both move the same bike to IN_USE. Move status into the bike row and win with a conditional update where status is AVAILABLE. Dock slots use the same pattern with occupied less than capacity. Send the lock command with the trip id so a retry is safe. A crash after the claim leaves IN_USE without a trip, so a reconciliation job must find and release those.",
        level: "staff",
      },
    ],
  },
  title: "Bike Sharing System",
  order: 81,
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
              <li><strong>Physical IoT Unlock Cycles</strong>: Validates bike states atomically, triggers virtual hardware lock controllers, and tracks trip beginnings.</li>
              <li><strong>Hybrid Dock/Dockless Parking Validators</strong>: Enforces returns within either physical station slots or virtual geofenced circles.</li>
              <li><strong>Adaptive Per-Minute Billing Engine</strong>: Calculates trip cost base rates, running duration minutes, and caps charges at a daily maximum.</li>
              <li><strong>Stateful Trip Management</strong>: Restricts users to one active bike booking at a time and logs completed coordinates.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Dynamic Maintenance Dispatching</strong>: Focuses on on-trip state changes rather than rebalancing truck routing algorithms.</li>
              <li><strong>Real-time GPS Tracking Channels</strong>: Excludes handling WebSockets or telemetry data feeds to focus on start/end coordinate validation.</li>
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
          <p>The service orchestrates bikes, docks, and geofenced zones through a trip lifecycle, delegating hardware commands to a lock controller and cost to a billing engine. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Bike Sharing System  ·  UML Class Diagram
========================================================================================================================

                                                        ┌────────────────────────────────────────────────┐
                                                        │               BikeSharingService               │
                                                        ├────────────────────────────────────────────────┤
                                                        │ - bikes: Map<String, Bike>                     │
                                                        │ - docks: Map<String, Dock>                     │
                                                        │ - geofences: Map<String, ParkingZone>          │
                                                        │ - activeTrips: Map<String, Trip>               │
                                                        │ - lockController: LockController               │
                                                        ├────────────────────────────────────────────────┤
                                                        │ + unlockBike(userId, bikeId)  «AHA CAS claim»  │
                                                        │ + lockBike(userId, returnLocation)             │
                                                        │ + getUserHistory(userId)                       │
                                                        └────────────────────────┬───────────────────────┘
                                                                                 │
                    ┌───────────────────────────────────────┬────────────────────┴─────────────────────┬───────────────────────────────────────┐
                    │ manages                               │ docks                                    │ geofences                             │ IoT proxy
                    ▼                                       ▼                                          ▼                                       ▼
  ┌──────────────────────────────────┐    ┌──────────────────────────────────┐    ┌────────────────────────────────────────┐    ┌─────────────────────────────┐
  │               Bike               │    │               Dock               │    │              ParkingZone               │    │       LockController        │
  ├──────────────────────────────────┤    ├──────────────────────────────────┤    ├────────────────────────────────────────┤    ├─────────────────────────────┤
  │ - bikeId: String                 │    │ - dockId: String  capacity: int  │    │ - zoneId: String                       │    │ + sendUnlockSignal(bikeId)  │
  │ - status: AtomicRef<BikeStatus>  │    │ - location: Point                │    │ - center: Point  radiusMeters: double  │    │ + sendLockSignal(bikeId)    │
  │ - location: Point                │    │ - occupiedSlots: int             │    ├────────────────────────────────────────┤    └─────────────────────────────┘
  │ - currentDockId: String          │    ├──────────────────────────────────┤    │ + contains(point)  «geofence»          │
  ├──────────────────────────────────┤    │ + incrementOccupied()  «sync»    │    └────────────────────────────────────────┘
  │ + compareAndSetStatus(exp, upd)  │    │ + decrementOccupied()            │
  └──────────────────────────────────┘    └──────────────────────────────────┘
                                                                                 creates trips · bills · measures distance
                                  ┌──────────────────────────────────────────────┴─┬────────────────────────────────────────────┐
                                  │                                                │                                            │
                                  ▼                                                ▼                                            ▼
               ┌─────────────────────────────────────┐      ┌────────────────────────────────────────────┐      ┌───────────────────────────────┐
               │                Trip                 │      │                  «static»                  │      │             Point             │
               ├─────────────────────────────────────┤      │               BillingEngine                │      ├───────────────────────────────┤
               │ - tripId, userId, bikeId: String    │      ├────────────────────────────────────────────┤      │ - lat, lng: double            │
               │ - startTimeMs, endTimeMs: long      │      │ - BASE_FEE, RATE_PER_MINUTE: double        │      ├───────────────────────────────┤
               │ - fare: double  status: TripStatus  │      │ - DAILY_MAX_CAP: double                    │      │ + distanceTo(o)  «Haversine»  │
               ├─────────────────────────────────────┤      ├────────────────────────────────────────────┤      └───────────────────────────────┘
               │ + completeTrip(endLoc, fare)        │      │ + calculateFare(start, end, charged)       │
               │ + beginEnding()  «CAS claim»        │      │    «AHA daily cap»                         │
               └─────────────────────────────────────┘      └────────────────────────────────────────────┘

  AHA: unlockBike wins the bike with a single atomic compare-and-set (available -> in-use); no method-wide lock on the
  hot path. On hardware failure the status rolls back. Dock slot claim + increment happen together so a full dock refuses a bike.
  Return is valid in a DOCK (distance threshold) OR a geofence circle (contains); otherwise flagged for surcharge, never rejected.

  Legend:   ──▶ association    «static» stateless engine    «sync» synchronized counter    AtomicRef = compare-and-set state
`} />
          <ul>
            <li><strong>BikeSharingService</strong>: Coordinates unlock and lock flows, holding the atomic state of every bike, dock, and active trip.</li>
            <li><strong>Bike</strong>: Uses an atomic status reference so a compare-and-set transition stops two riders from unlocking the same bike.</li>
            <li><strong>LockController</strong>: Isolates IoT hardware signals behind a proxy so the core logic stays testable.</li>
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
            <li><strong>Compare-and-Set Guard</strong>: <code>BikeStatus</code> is a plain enum held in an <code>AtomicReference</code>, and the only guarded transition the code performs is AVAILABLE to IN_USE through <code>compareAndSetStatus</code>. MAINTENANCE exists as a value but nothing enters it yet, so this is not a full State pattern with state classes.</li>
            <li><strong>Hardware Gateway Stub</strong>: <code>LockController</code> is a simple stand-in that always reports success. It keeps IoT calls behind one class, so a real device client can replace it without touching <code>BikeSharingService</code>.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: <code>BillingEngine</code> does fare math, <code>ParkingZone</code> does geofence checks, <code>LockController</code> sends IoT commands, and <code>BikeSharingService</code> owns trip storage.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Atomic Unlock, Geofence Parking & Duration Billing",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Three small algorithms carry most of the weight here: winning a bike without a race, deciding whether a return location is legal, and turning elapsed time into a capped fare.</p>
          <h3>Compare-And-Set Unlock</h3>
          <p>When two riders scan the same bike within milliseconds, exactly one must win. The bike holds its status in an atomic reference, and the unlock path performs a single compare-and-set from available to in-use. The aha moment is that the winner is decided by the atomic transition itself, not by a lock around the whole method, so the common path stays lock-free. If the hardware signal later fails, the status is rolled back to available so the bike is not stranded.</p>
          <h3>Dock Then Geofence Parking Check</h3>
          <p>A return is valid if the bike lands in a physical dock slot or inside a virtual geofenced circle. The system checks docks first using a distance threshold, and only falls back to geofence circles if no dock claims the bike. A dock claim and its slot increment happen together, so a full dock cannot accept a bike. Parking outside every zone is allowed but flagged for a surcharge rather than rejected, because stranding a rider is worse than charging them.</p>
          <h3>Capped Per-Minute Fare</h3>
          <p>Fare is a base fee plus elapsed minutes times a per-minute rate, clamped to what remains of a daily maximum so a forgotten bike never bills unbounded. The service sums the rider's fares for the same UTC day and passes that in, so the cap applies once per day and not once per trip. The duration comes from the trip's stored start time and the return time, and a negative duration is clamped to zero.</p>
          <ol>
            <li>Claim the rider with <code>putIfAbsent</code>, then the bike with one atomic compare-and-set, rolling both back on hardware failure or a hardware exception.</li>
            <li>Validate the return against docks first, then geofence zones.</li>
            <li>Increment a dock slot atomically with the claim to avoid overfilling.</li>
            <li>Claim the return with <code>Trip.beginEnding()</code> so a double tap runs once, then compute a fare capped by what the rider has left of the day.</li>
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
          <h3>Booking, Lock Sequences, and Parking Enforcement</h3>
          <ol>
            <li><strong>Lock/Unlock IoT Workflows</strong>:
              <ol type="a">
                <li>Claim the rider's trip slot, so a second unlock by the same rider is rejected. Then verify that the target bike status is <code>AVAILABLE</code> and update it to <code>IN_USE</code> with a compare-and-set in Java. TypeScript and Python use a check then set, which is safe on one thread and under the Python service lock.</li>
                <li>Dispatch the unlock signal to the <code>LockController</code>. If the signal returns false or throws, restore the bike to <code>AVAILABLE</code> and release the rider's claim in all three languages.</li>
                <li>If the bike is docked, decrement the dock's occupied slots and set the bike's current dock reference to null.</li>
              </ol>
            </li>
            <li><strong>Trip Conclusion & Billing Calculations</strong>:
              <ol type="a">
                <li>Upon receiving a return signal, claim the return so a repeated tap is rejected, then lock the bike using the <code>LockController</code>. A false or thrown result releases the claim so the rider can retry.</li>
                <li>Check if the user is parked at a physical dock or inside a geofenced area. If neither, log an out-of-bounds warning.</li>
                <li>Calculate the trip duration: <code>{"duration = now - start"}</code>. Apply billing rules with the rider's fares already charged that day, and transition the bike back to <code>AVAILABLE</code>.</li>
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
            Several riders can scan one bike or return bikes to one dock at the same moment, so the contested state needs protection.
          </p>
          <ul>
            <li><strong>Atomic CAS Transition</strong>: In Java <code>Bike.compareAndSetStatus</code> lets exactly one rider move a bike from AVAILABLE to IN_USE. The losers get an exception, and a failed hardware unlock restores AVAILABLE.</li>
            <li><strong>Synchronized Dock Counters</strong>: Every <code>Dock</code> method in Java is <code>synchronized</code>, so <code>incrementOccupied()</code> refuses once the dock is full and two returns cannot overfill it.</li>
            <li><strong>Concurrent Collections</strong>: Java keeps bikes, docks, zones, and trips in a <code>ConcurrentHashMap</code> and each rider history in a <code>CopyOnWriteArrayList</code>.</li>
            <li><strong>Rider and return claims</strong>: <code>unlockBike</code> claims the rider with <code>activeTrips.putIfAbsent</code> before touching the bike, so two simultaneous unlocks by one rider cannot both succeed. <code>lockBike</code> claims the return with <code>Trip.beginEnding()</code>, an atomic flag, so a double tap increments the dock and records the fare once.</li>
            <li><strong>Hardware failures</strong>: A lock gateway that returns false or throws is handled the same way. The unlock path restores the bike and releases the rider claim, and the return path clears the flag so the rider can retry.</li>
            <li><strong>TypeScript and Python</strong>: TypeScript has no locks because JavaScript runs one request at a time on its event loop and none of these methods await. The Python blueprint takes one service lock around the claim steps of unlock and return, and does not hold it during the hardware call.</li>
            <li><strong>Daily cap</strong>: The cap is applied once per day, because each fare is clamped to what remains after the rider&rsquo;s earlier fares on the same UTC day.</li>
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
          <p>Production reference implementations demonstrating IoT lock integrations, geofenced boundaries, and duration billing calculators in Java, TypeScript, and Python.</p>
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
          <p>Bike sharing combines geo-location validation, atomic state transitions, and a trip lifecycle, so it connects to other location and marketplace designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/80-eta-calculator" className="content-internal-link">ETA Calculator</Link> shares geo-distance math and trip modeling.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/78-geofencing-lib" className="content-internal-link">Geofencing Library</Link> shares the zone-containment checks used for parking.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/79-foursquare-checkin" className="content-internal-link">Foursquare Check-in</Link> shares proximity search over venues.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> isolates billing, geofencing, and IoT commands.</li>
          </ul>
        </div>
      ),
    },
  ],
};
