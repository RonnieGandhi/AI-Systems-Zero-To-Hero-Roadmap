import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Cab Sharing (Uber-lite)";
export const summary = "Design a ride-hailing platform supporting ride matching by proximity, Strategy-based dynamic/surge pricing, atomic state CAS modifications, and Observer-based trip status tracking.";
export const category = "Geo";
export const difficulty = 4;
export const keyFocus = "Strategy Pattern, Observer Pattern, Compare-And-Swap Concurrency, Geo Proximity";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;

enum DriverStatus { AVAILABLE, ON_TRIP, OFFLINE }
enum TripStatus { REQUESTED, ONGOING, COMPLETED, CANCELLED }

class Location {
    private final double lat;
    private final double lon;

    public Location(double lat, double lon) {
        this.lat = lat;
        this.lon = lon;
    }

    public double getLat() { return lat; }
    public double getLon() { return lon; }

    public double distanceTo(Location other) {
        return Math.sqrt(Math.pow(lat - other.getLat(), 2) + Math.pow(lon - other.getLon(), 2));
    }
}

class Driver {
    private final String id;
    private final String name;
    private final AtomicReference<DriverStatus> status = new AtomicReference<>(DriverStatus.AVAILABLE);
    private volatile Location location;

    public Driver(String id, String name, Location location) {
        this.id = id;
        this.name = name;
        this.location = location;
    }

    public String getId() { return id; }
    public String getName() { return name; }
    public DriverStatus getStatus() { return status.get(); }
    public Location getLocation() { return location; }
    public void setLocation(Location location) { this.location = location; }

    public boolean compareAndSetStatus(DriverStatus expected, DriverStatus update) {
        return status.compareAndSet(expected, update);
    }
}

interface TripObserver {
    void onTripStatusChanged(String tripId, TripStatus newStatus);
}

class RiderNotifier implements TripObserver {
    @Override
    public void onTripStatusChanged(String tripId, TripStatus newStatus) {
        System.out.println(String.format("[Rider App] Trip %s status updated: %s", tripId, newStatus));
    }
}

class DriverNotifier implements TripObserver {
    @Override
    public void onTripStatusChanged(String tripId, TripStatus newStatus) {
        System.out.println(String.format("[Driver Terminal] Trip %s alert: move to state %s", tripId, newStatus));
    }
}

class Trip {
    private final String id;
    private final String riderId;
    private final Driver driver;
    private final Location pickup;
    private final Location drop;
    private final double fare;
    private TripStatus status = TripStatus.REQUESTED;
    private final List<TripObserver> observers = new CopyOnWriteArrayList<>();

    public Trip(String id, String riderId, Driver driver, Location pickup, Location drop, double fare) {
        this.id = id;
        this.riderId = riderId;
        this.driver = driver;
        this.pickup = pickup;
        this.drop = drop;
        this.fare = fare;
    }

    public String getId() { return id; }
    public Driver getDriver() { return driver; }
    public TripStatus getStatus() { return status; }
    public double getFare() { return fare; }

    public void addObserver(TripObserver observer) { observers.add(observer); }

    public synchronized boolean transitionTo(TripStatus next) {
        // Only the legal edges: REQUESTED to ONGOING or CANCELLED, ONGOING to COMPLETED or CANCELLED
        boolean legal = (status == TripStatus.REQUESTED && (next == TripStatus.ONGOING || next == TripStatus.CANCELLED))
                || (status == TripStatus.ONGOING && (next == TripStatus.COMPLETED || next == TripStatus.CANCELLED));
        if (!legal) {
            return false;
        }
        this.status = next;
        notifyObservers(next);
        return true;
    }

    private void notifyObservers(TripStatus next) {
        for (TripObserver obs : observers) {
            obs.onTripStatusChanged(id, next);
        }
    }
}

// ─── STRATEGY PATTERN (PRICING SYSTEM) ───────────────────────────────────────
interface PricingStrategy {
    double calculateFare(Location start, Location end, int activeDemand, int availableDrivers);
}

class StandardPricingStrategy implements PricingStrategy {
    @Override
    public double calculateFare(Location start, Location end, int activeDemand, int availableDrivers) {
        return start.distanceTo(end) * 10.0;
    }
}

class SurgePricingStrategy implements PricingStrategy {
    @Override
    public double calculateFare(Location start, Location end, int activeDemand, int availableDrivers) {
        double dist = start.distanceTo(end);
        double multiplier = 1.0;
        if (availableDrivers == 0 || ((double) activeDemand / availableDrivers) > 1.5) {
            multiplier = 2.2;
        }
        return dist * 10.0 * multiplier;
    }
}

class CabSharingService {
    private final List<Driver> drivers = new CopyOnWriteArrayList<>();
    private final Map<String, Trip> activeTrips = new ConcurrentHashMap<>();
    private PricingStrategy pricingStrategy;

    public CabSharingService(PricingStrategy strategy) {
        this.pricingStrategy = strategy;
    }

    public void addDriver(Driver d) { drivers.add(d); }
    public void setPricingStrategy(PricingStrategy strategy) { this.pricingStrategy = strategy; }

    public int getAvailableDriversCount() {
        int count = 0;
        for (Driver d : drivers) {
            if (d.getStatus() == DriverStatus.AVAILABLE) count++;
        }
        return count;
    }

    public Trip requestRide(String riderId, Location pickup, Location drop, int activeDemand) {
        Driver bestDriver = null;
        double minDistance = Double.MAX_VALUE;

        for (Driver d : drivers) {
            if (d.getStatus() == DriverStatus.AVAILABLE) {
                double dist = d.getLocation().distanceTo(pickup);
                if (dist < minDistance) {
                    minDistance = dist;
                    bestDriver = d;
                }
            }
        }

        if (bestDriver != null && bestDriver.compareAndSetStatus(DriverStatus.AVAILABLE, DriverStatus.ON_TRIP)) {
            double fare = pricingStrategy.calculateFare(pickup, drop, activeDemand, getAvailableDriversCount() + 1);
            String tripId = "TRIP-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
            
            Trip trip = new Trip(tripId, riderId, bestDriver, pickup, drop, fare);
            trip.addObserver(new RiderNotifier());
            trip.addObserver(new DriverNotifier());

            activeTrips.put(tripId, trip);
            trip.transitionTo(TripStatus.ONGOING);
            System.out.println(String.format("[Service] Rider %s matched with Driver %s. Fare: $%.2f", 
                    riderId, bestDriver.getName(), fare));
            return trip;
        }

        System.out.println("[Service] Ride Request Failed: No available drivers close to Rider: " + riderId);
        return null;
    }

    public void completeTrip(String tripId) {
        Trip trip = activeTrips.get(tripId);
        if (trip != null && trip.transitionTo(TripStatus.COMPLETED)) {
            trip.getDriver().compareAndSetStatus(DriverStatus.ON_TRIP, DriverStatus.AVAILABLE);
            activeTrips.remove(tripId); // prune finished trips
            System.out.println("[Service] Trip " + tripId + " successfully completed.");
        }
    }

    public boolean cancelTrip(String tripId) {
        Trip trip = activeTrips.get(tripId);
        if (trip != null && trip.transitionTo(TripStatus.CANCELLED)) {
            trip.getDriver().compareAndSetStatus(DriverStatus.ON_TRIP, DriverStatus.AVAILABLE);
            activeTrips.remove(tripId);
            System.out.println("[Service] Trip " + tripId + " cancelled, driver released.");
            return true;
        }
        return false;
    }

    public int getActiveTripCount() { return activeTrips.size(); }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== Cab Sharing Simulation ===");
        CabSharingService service = new CabSharingService(new SurgePricingStrategy());

        service.addDriver(new Driver("DRV-01", "Adam", new Location(1.0, 1.0)));
        service.addDriver(new Driver("DRV-02", "Bella", new Location(2.0, 2.0)));

        Location riderPickup = new Location(1.2, 1.2);
        Location riderDrop = new Location(10.0, 10.0);

        // High demand, low driver supply -> Surge applies
        System.out.println("\\n--- Requesting Ride under High Demand (Surge Mode) ---");
        Trip trip1 = service.requestRide("RIDER-A", riderPickup, riderDrop, 8);

        // Complete trip to return driver to availability pool
        if (trip1 != null) {
            service.completeTrip(trip1.getId());
        }

        System.out.println("\\n--- Requesting Ride under Low Demand (Standard Mode) ---");
        service.setPricingStrategy(new StandardPricingStrategy());
        Trip trip2 = service.requestRide("RIDER-B", riderPickup, riderDrop, 1);

        System.out.println("\\n--- Cancel prunes the trip and frees the driver ---");
        System.out.println("Cancelled: " + service.cancelTrip(trip2.getId()));
        System.out.println("Cancel again: " + service.cancelTrip(trip2.getId())); // false, already pruned
        System.out.println("Active trips: " + service.getActiveTripCount() + ", available drivers: " + service.getAvailableDriversCount());
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum DriverStatus { AVAILABLE, ON_TRIP, OFFLINE }
export enum TripStatus { REQUESTED, ONGOING, COMPLETED, CANCELLED }

export class Location {
  constructor(public readonly lat: number, public readonly lon: number) {}

  public distanceTo(other: Location): number {
    return Math.sqrt(Math.pow(this.lat - other.lat, 2) + Math.pow(this.lon - other.lon, 2));
  }
}

export class Driver {
  public status: DriverStatus = DriverStatus.AVAILABLE;

  constructor(
    public readonly id: string,
    public readonly name: string,
    public location: Location
  ) {}

  public tryAcquire(): boolean {
    if (this.status === DriverStatus.AVAILABLE) {
      this.status = DriverStatus.ON_TRIP;
      return true;
    }
    return false;
  }

  public release(): void {
    this.status = DriverStatus.AVAILABLE;
  }
}

export interface TripObserver {
  onTripStatusChanged(tripId: string, status: TripStatus): void;
}

export class RiderNotifier implements TripObserver {
  public onTripStatusChanged(tripId: string, status: TripStatus): void {
    console.log(\`[Rider App] Trip \${tripId} status is now \${TripStatus[status]}\`);
  }
}

export class DriverNotifier implements TripObserver {
  public onTripStatusChanged(tripId: string, status: TripStatus): void {
    console.log(\`[Driver Terminal] Trip \${tripId} updated: \${TripStatus[status]}\`);
  }
}

export class Trip {
  public status = TripStatus.REQUESTED;
  private observers: TripObserver[] = [];

  constructor(
    public readonly id: string,
    public readonly riderId: string,
    public readonly driver: Driver,
    public readonly pickup: Location,
    public readonly drop: Location,
    public readonly fare: number
  ) {}

  public addObserver(observer: TripObserver): void {
    this.observers.push(observer);
  }

  public transitionTo(next: TripStatus): boolean {
    // Only the legal edges: REQUESTED to ONGOING or CANCELLED, ONGOING to COMPLETED or CANCELLED
    const legal =
      (this.status === TripStatus.REQUESTED && (next === TripStatus.ONGOING || next === TripStatus.CANCELLED)) ||
      (this.status === TripStatus.ONGOING && (next === TripStatus.COMPLETED || next === TripStatus.CANCELLED));
    if (!legal) {
      return false;
    }
    this.status = next;
    this.observers.forEach((obs) => obs.onTripStatusChanged(this.id, next));
    return true;
  }
}

// ─── STRATEGY PATTERN ────────────────────────────────────────────────────────
export interface PricingStrategy {
  calculateFare(start: Location, end: Location, demand: number, availableDrivers: number): number;
}

export class StandardPricingStrategy implements PricingStrategy {
  public calculateFare(start: Location, end: Location, demand: number, availableDrivers: number): number {
    return start.distanceTo(end) * 10;
  }
}

export class SurgePricingStrategy implements PricingStrategy {
  public calculateFare(start: Location, end: Location, demand: number, availableDrivers: number): number {
    const dist = start.distanceTo(end);
    const ratio = availableDrivers === 0 ? 2.0 : demand / availableDrivers;
    const multiplier = ratio > 1.5 ? 2.2 : 1.0;
    return dist * 10 * multiplier;
  }
}

export class CabSharingService {
  private drivers: Driver[] = [];
  private activeTrips = new Map<string, Trip>();

  constructor(private pricingStrategy: PricingStrategy) {}

  public addDriver(driver: Driver): void {
    this.drivers.push(driver);
  }

  public setPricingStrategy(strategy: PricingStrategy): void {
    this.pricingStrategy = strategy;
  }

  private getAvailableDriversCount(): number {
    return this.drivers.filter((d) => d.status === DriverStatus.AVAILABLE).length;
  }

  public requestRide(riderId: string, pickup: Location, drop: Location, demand: number): Trip | null {
    let closest: Driver | null = null;
    let minDistance = Infinity;

    for (const d of this.drivers) {
      if (d.status === DriverStatus.AVAILABLE) {
        const dist = d.location.distanceTo(pickup);
        if (dist < minDistance) {
          minDistance = dist;
          closest = d;
        }
      }
    }

    if (closest && closest.tryAcquire()) {
      const fare = this.pricingStrategy.calculateFare(pickup, drop, demand, this.getAvailableDriversCount() + 1);
      const tripId = \`TRIP-\${Math.random().toString(36).substr(2, 8).toUpperCase()}\`;
      
      const trip = new Trip(tripId, riderId, closest, pickup, drop, fare);
      trip.addObserver(new RiderNotifier());
      trip.addObserver(new DriverNotifier());

      this.activeTrips.set(tripId, trip);
      trip.transitionTo(TripStatus.ONGOING);
      return trip;
    }

    return null;
  }

  public completeTrip(tripId: string): void {
    const trip = this.activeTrips.get(tripId);
    if (trip && trip.transitionTo(TripStatus.COMPLETED)) {
      trip.driver.release();
      this.activeTrips.delete(tripId); // prune finished trips
    }
  }

  public cancelTrip(tripId: string): boolean {
    const trip = this.activeTrips.get(tripId);
    if (trip && trip.transitionTo(TripStatus.CANCELLED)) {
      trip.driver.release();
      this.activeTrips.delete(tripId);
      return true;
    }
    return false;
  }

  public getActiveTripCount(): number {
    return this.activeTrips.size;
  }
}

export function runDriver(): void {
  console.log("=== Cab Sharing TS Driver ===");
  const service = new CabSharingService(new SurgePricingStrategy());

  service.addDriver(new Driver("DRV-01", "Adam", new Location(1.0, 1.0)));
  service.addDriver(new Driver("DRV-02", "Bella", new Location(2.0, 2.0)));

  const trip = service.requestRide("RIDER-TS", new Location(1.2, 1.2), new Location(8.0, 8.0), 8);
  if (trip) {
    service.completeTrip(trip.id);
  }

  const trip2 = service.requestRide("RIDER-TS2", new Location(1.2, 1.2), new Location(8.0, 8.0), 1);
  if (trip2) {
    console.log("Cancelled: " + service.cancelTrip(trip2.id));
    console.log("Cancel again: " + service.cancelTrip(trip2.id)); // false, already pruned
  }
  console.log("Active trips: " + service.getActiveTripCount());
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import math
import uuid
import threading
from enum import Enum

class DriverStatus(Enum):
    AVAILABLE = 1
    ON_TRIP = 2
    OFFLINE = 3

class TripStatus(Enum):
    REQUESTED = 1
    ONGOING = 2
    COMPLETED = 3
    CANCELLED = 4

class Location:
    def __init__(self, lat: float, lon: float):
        self.lat = lat
        self.lon = lon

    def distance_to(self, other: 'Location') -> float:
        return math.sqrt((self.lat - other.lat)**2 + (self.lon - other.lon)**2)

class Driver:
    def __init__(self, driver_id: str, name: str, location: Location):
        self.id = driver_id
        self.name = name
        self.location = location
        self.status = DriverStatus.AVAILABLE
        self._lock = threading.Lock()

    def try_acquire(self) -> bool:
        with self._lock:
            if self.status == DriverStatus.AVAILABLE:
                self.status = DriverStatus.ON_TRIP
                return True
            return False

    def release(self):
        with self._lock:
            self.status = DriverStatus.AVAILABLE

class TripObserver:
    def on_trip_status_changed(self, trip_id: str, status: TripStatus): pass

class RiderNotifier(TripObserver):
    def on_trip_status_changed(self, trip_id: str, status: TripStatus):
        print(f"[Rider Alert] Trip {trip_id} status transitioned to {status.name}")

class DriverNotifier(TripObserver):
    def on_trip_status_changed(self, trip_id: str, status: TripStatus):
        print(f"[Driver Screen] Trip {trip_id} status is now: {status.name}")

class Trip:
    def __init__(self, trip_id: str, rider_id: str, driver: Driver, pickup: Location, drop: Location, fare: float):
        self.id = trip_id
        self.rider_id = rider_id
        self.driver = driver
        self.pickup = pickup
        self.drop = drop
        self.fare = fare
        self.status = TripStatus.REQUESTED
        self.observers = []
        self._lock = threading.Lock()

    def add_observer(self, obs: TripObserver):
        self.observers.append(obs)

    def transition_to(self, next_status: TripStatus) -> bool:
        with self._lock:
            # Only the legal edges: REQUESTED to ONGOING or CANCELLED, ONGOING to COMPLETED or CANCELLED
            legal = (
                (self.status == TripStatus.REQUESTED and next_status in (TripStatus.ONGOING, TripStatus.CANCELLED))
                or (self.status == TripStatus.ONGOING and next_status in (TripStatus.COMPLETED, TripStatus.CANCELLED))
            )
            if not legal:
                return False
            self.status = next_status
            for obs in self.observers:
                obs.on_trip_status_changed(self.id, next_status)
            return True

# ─── STRATEGY PATTERN ─────────────────────────────────────────────────────────
class PricingStrategy:
    def calculate_fare(self, start: Location, end: Location, demand: int, available_drivers: int) -> float: pass

class StandardPricingStrategy(PricingStrategy):
    def calculate_fare(self, start: Location, end: Location, demand: int, available_drivers: int) -> float:
        return start.distance_to(end) * 10.0

class SurgePricingStrategy(PricingStrategy):
    def calculate_fare(self, start: Location, end: Location, demand: int, available_drivers: int) -> float:
        dist = start.distance_to(end)
        ratio = 2.0 if available_drivers == 0 else demand / available_drivers
        multiplier = 2.2 if ratio > 1.5 else 1.0
        return dist * 10.0 * multiplier

class CabSharingService:
    def __init__(self, strategy: PricingStrategy):
        self.pricing_strategy = strategy
        self.drivers = []
        self.active_trips = {}
        self._lock = threading.Lock()

    def add_driver(self, d: Driver):
        with self._lock:
            self.drivers.append(d)

    def set_pricing_strategy(self, strategy: PricingStrategy):
        with self._lock:
            self.pricing_strategy = strategy

    def _get_available_drivers_count(self) -> int:
        return sum(1 for d in self.drivers if d.status == DriverStatus.AVAILABLE)

    def request_ride(self, rider_id: str, pickup: Location, drop: Location, demand: int) -> Trip | None:
        with self._lock:
            closest = None
            min_dist = float('inf')

            for d in self.drivers:
                if d.status == DriverStatus.AVAILABLE:
                    dist = d.location.distance_to(pickup)
                    if dist < min_dist:
                        min_dist = dist
                        closest = d

            if closest and closest.try_acquire():
                fare = self.pricing_strategy.calculate_fare(pickup, drop, demand, self._get_available_drivers_count() + 1)
                trip_id = f"TRIP-{uuid.uuid4().hex[:8].upper()}"
                
                trip = Trip(trip_id, rider_id, closest, pickup, drop, fare)
                trip.add_observer(RiderNotifier())
                trip.add_observer(DriverNotifier())

                self.active_trips[trip_id] = trip
                trip.transition_to(TripStatus.ONGOING)
                return trip
            return None

    def complete_trip(self, trip_id: str):
        with self._lock:
            trip = self.active_trips.get(trip_id)
        if trip and trip.transition_to(TripStatus.COMPLETED):
            trip.driver.release()
            with self._lock:
                self.active_trips.pop(trip_id, None)  # prune finished trips

    def cancel_trip(self, trip_id: str) -> bool:
        with self._lock:
            trip = self.active_trips.get(trip_id)
        if trip and trip.transition_to(TripStatus.CANCELLED):
            trip.driver.release()
            with self._lock:
                self.active_trips.pop(trip_id, None)
            return True
        return False

    def active_trip_count(self) -> int:
        with self._lock:
            return len(self.active_trips)

if __name__ == "__main__":
    service = CabSharingService(SurgePricingStrategy())
    service.add_driver(Driver("DRV-01", "Adam", Location(1.0, 1.0)))
    
    trip = service.request_ride("RIDER-A", Location(1.2, 1.2), Location(8.0, 8.0), 10)
    if trip:
        service.complete_trip(trip.id)

    trip2 = service.request_ride("RIDER-B", Location(1.2, 1.2), Location(8.0, 8.0), 1)
    if trip2:
        print("Cancelled:", service.cancel_trip(trip2.id))
        print("Cancel again:", service.cancel_trip(trip2.id))  # False, already pruned
    print("Active trips:", service.active_trip_count())
`;

export const content: ProblemContent = {
  slug: "23-cab-sharing",
  quickCard: {
    kind: "lld",
    entities: [
      "CabSharingService",
      "Trip",
      "Driver",
      "PricingStrategy",
      "TripObserver",
      "DriverStatus",
      "TripStatus",
    ],
    patterns: [
      { pattern: "Strategy", where: "`StandardPricingStrategy` and `SurgePricingStrategy` implement `PricingStrategy`, swapped with `setPricingStrategy()`." },
      { pattern: "Observer", where: "`RiderNotifier` and `DriverNotifier` receive `onTripStatusChanged` on each `Trip` transition." },
      { pattern: "Compare-and-swap register", where: "`Driver.status` is an `AtomicReference<DriverStatus>` flipped with `compareAndSetStatus()`, so no lock guards the driver pool." },
    ],
    keyIdea: "Pick the closest available driver with a read-only scan, then claim it with one compare-and-swap from AVAILABLE to ON_TRIP. Check-then-act becomes a single atomic step, far cheaper than locking the whole list.",
    hazard: "A request stampede choosing the same nearest driver. `compareAndSetStatus(AVAILABLE, ON_TRIP)` succeeds for exactly one caller and the rest report no match. Driver location is `volatile` so updates are seen immediately.",
    extensions: [
      "On a lost compare-and-swap, rescan and try the next closest driver instead of returning no match.",
      "Replace the full driver scan with a grid or geohash bucket lookup so matching only inspects drivers near the pickup.",
      "Add a tiered surge as another `PricingStrategy`, scaling the multiplier with the demand to available driver ratio.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Ten riders request at once and the same driver is nearest to all. What happens?",
        answer: "All ten scans in requestRide pick the same Driver, since the scan only reads getStatus. Then compareAndSetStatus from AVAILABLE to ON_TRIP succeeds for exactly one thread. The other nine skip the Trip creation and return null with the no available drivers message. No lock guards the pool. The weakness is that losers do not rescan for the second nearest, so rider experience is poor under stampedes.",
        level: "senior",
      },
      {
        question: "Fix the lost compare and swap. What does the retry loop look like and what bounds it?",
        answer: "Wrap the scan and the compareAndSetStatus in a loop inside requestRide. Each pass picks the closest driver still AVAILABLE and tries to claim it, and a failed claim means another thread took that driver, so the next scan skips it. The loop ends when the scan returns null. Each failure means one driver was removed from the pool, so it is bounded by the driver count. The cost is O(n) per pass, so put a cap on attempts.",
        level: "staff",
      },
      {
        question: "CabSharingService.cancelTrip exists now. What can still leak, and what stops a double cancel?",
        answer: "cancelTrip calls Trip.transitionTo(CANCELLED) and, only when that returns true, runs compareAndSetStatus(ON_TRIP, AVAILABLE) on the Driver and removes the entry from activeTrips. A second cancel finds no trip and returns false. The leak risk is calling Trip.transitionTo directly from outside, because transitionTo alone never frees the driver, who then stays ON_TRIP. Keep Trip mutation behind the service, or have the Trip notify the service on a terminal move.",
        level: "senior",
      },
      {
        question: "Trip.transitionTo now checks the legal edges inline. When would you move that into a table or state classes?",
        answer: "transitionTo accepts REQUESTED to ONGOING or CANCELLED and ONGOING to COMPLETED or CANCELLED, so REQUESTED straight to COMPLETED and any move back are rejected. The synchronized keyword makes each call atomic, so a double completeTrip is safe and the driver is released once. An inline boolean is fine for four statuses. Once a status like ARRIVED or PAUSED joins, move the edges into an allowed next table or state classes, as TaskState does in the task planner.",
        level: "senior",
      },
      {
        question: "Fares are computed with getAvailableDriversCount plus one after the claim. Is that correct under load?",
        answer: "It is an approximation. The count loops the CopyOnWriteArrayList while other threads are flipping statuses, so it is a moment in time number, and plus one adds back the driver just claimed. Two simultaneous requests can both see the same supply and both get the same surge multiplier. That is fine for pricing, which tolerates small drift, but a fare quote shown before matching can differ from the final fare, so lock the quote into the Trip.",
        level: "staff",
      },
      {
        question: "The city grows to millions of drivers. What breaks and what is the seam?",
        answer: "requestRide scans every Driver in the list for each request, which is O(n) and also reads the volatile location of all of them. Replace the scan with a geohash or grid index that returns only drivers near the pickup, then keep the same compareAndSetStatus claim on the candidates. The seam is the scan loop in requestRide. Across many processes, an in memory AtomicReference no longer protects the driver, so the claim moves to a conditional write in a shared store.",
        level: "staff",
      },
      {
        question: "How do you test the claim race and surge pricing deterministically?",
        answer: "For the race, add one Driver and start many threads from a latch calling requestRide, then assert exactly one non null Trip and the driver is ON_TRIP. For pricing, call SurgePricingStrategy.calculateFare directly with demand 8 and 1 available driver and assert the 2.2 multiplier on a known distance, then StandardPricingStrategy for the base rate. Pure strategies need no threads. The strategy interface takes demand and supply as arguments, so no clock or service is needed.",
        level: "senior",
      },
    ],
  },
  title: "Cab Sharing (Uber-lite)",
  order: 23,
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
              <li><strong>Rider/Driver Geo Proximity Matches</strong>: Pick the closest available driver to the pickup point by scanning the driver pool. A grid or geohash index is an extension.</li>
              <li><strong>Dynamic Pricing Models (Strategy Pattern)</strong>: Implement surge factors or standard pricing calculated dynamically from supply/demand levels.</li>
              <li><strong>Observer Trip Lifecycle Notifications</strong>: Publish live state changes to both Rider client apps and Driver terminals.</li>
              <li><strong>Atomic Driver Status CAS flips</strong>: Flip driver availability flags atomically using compare-and-swap logic.</li>
              <li><strong>Trip Lifecycle tracking</strong>: Manage ride workflows with the Requested, Ongoing, Completed and Cancelled statuses. The blueprint drives a trip through Ongoing and Completed, and a trip can be cancelled from Requested or Ongoing. Only the legal edges are accepted, so terminal trips reject further transitions.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Real Physical GPS Map Rendering</strong>: Bypasses live Leaflet, Google Maps visual wrappers, or vector routing canvases.</li>
              <li><strong>No Intelligent Shared Carpool Splits</strong>: Excludes complex multi-destination waypoint routing or rider-matching optimizations.</li>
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
          <p>The service owns the driver pool and active trips and delegates fare computation to a pricing strategy. A trip holds its driver and advances through a lifecycle while notifying rider and driver observers, and each driver carries an atomic status flag so it is claimed exactly once. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Cab Sharing (Uber-lite)  ·  UML Class Diagram
============================================================================================================

                                                     ┌─────────────────────────────────────────────────────┐
                                                     │                  CabSharingService                  │
                                                     ├─────────────────────────────────────────────────────┤
                                                     │ - drivers: List<Driver>                             │
                                                     │ - activeTrips: Map<String, Trip>                    │
                                                     │ - pricingStrategy: PricingStrategy                  │
                                                     ├─────────────────────────────────────────────────────┤
                                                     │ + requestRide(riderId, pickup, drop, demand): Trip  │
                                                     │ + completeTrip(tripId): void                        │
                                                     │ + cancelTrip(tripId): boolean                       │
                                                     │ + setPricingStrategy(s): void                       │
                                                     └──────────────────────────┬──────────────────────────┘
                                                                                │
                       ┌────────────────────────────────────────────────────────┼──────────────────────────────────────────────────────────────┐
                       │ tracks                                                 │ pools                                                        │ prices-via
                       ▼                                                        ▼                                                              ▼
  ┌────────────────────────────────────────┐        ┌──────────────────────────────────────────────────────┐        ┌─────────────────────────────────────────────────────┐
  │                  Trip                  │        │                        Driver                        │        │                     «interface»                     │
  ├────────────────────────────────────────┤        ├──────────────────────────────────────────────────────┤        │                   PricingStrategy                   │
  │ - id, riderId: String                  │        │ - id, name: String                                   │        ├─────────────────────────────────────────────────────┤
  │ - driver: Driver                       │        │ - status: AtomicReference<DriverStatus>              │        │ + calculateFare(start, end, demand, avail): double  │
  │ - pickup, drop: Location               │        │ - location: Location                                 │        └─────────────────────────────────────────────────────┘
  │ - fare: double                         │        ├──────────────────────────────────────────────────────┤                               △
  │ - status: TripStatus                   │        │ + compareAndSetStatus(exp, upd): boolean  «AHA CAS»  │                               ┊
  │ - observers: List<TripObserver>        │        └──────────────────────────────────────────────────────┘                               ┊
  ├────────────────────────────────────────┤                                                                                               ┊
  │ + transitionTo(next): boolean  «sync»  │                                                                                               ┊
  │ + addObserver(o): void                 │                                                                                               ┊
  └────────────────────┬───────────────────┘                                                                                               ┊
                       │ notifies                                                                                                          ┊
                       ▼                                                                                                                   ┊
  ┌──────────────────────────────────────────────┐                                                                                         ┊
  │                 «interface»                  │                                                                                         ┊
  │                 TripObserver                 │                                                                                         ┊
  ├──────────────────────────────────────────────┤                                                                                         ┊
  │ + onTripStatusChanged(tripId, status): void  │                                                                                         ┊
  └──────────────────────────────────────────────┘                                                                                         ┊
                           △                                                                                                               ┊
                           ┊ implements                                                                                                    ┊
                ┌──────────┴────────────────┐                                                                                              ┊
                ┊                           ┊                                                                                              ┊
  ┌────────────────────────────┐    ┌────────────────────────────┐                                                                         ┊
  │       RiderNotifier        │    │       DriverNotifier       │                                                                         ┊
  ├────────────────────────────┤    ├────────────────────────────┤                                                                         ┊
  │ + onTripStatusChanged(..)  │    │ + onTripStatusChanged(..)  │                                                                         ┊
  └────────────────────────────┘    └────────────────────────────┘                                                                         ┊
                                                                                                                                           ┊ implements
                                                                                                                                ┌──────────┴────────────────┐
                                                                                                                                ┊                           ┊
                                                                                                             ┌──────────────────────────────┐    ┌──────────────────────────────┐
                                                                                                             │   StandardPricingStrategy    │    │     SurgePricingStrategy     │
                                                                                                             ├──────────────────────────────┤    ├──────────────────────────────┤
                                                                                                             │ + calculateFare(..): double  │    │ + calculateFare(..): double  │
                                                                                                             └──────────────────────────────┘    └──────────────────────────────┘

                                                                ┌──────────────────────────────┐     ┌────────────────────────────────┐     ┌────────────────────────┐
                                                                │           Location           │     │             «enum»             │     │         «enum»         │
                                                                ├──────────────────────────────┤     │          DriverStatus          │     │       TripStatus       │
                                                                │ - lat, lon: double           │     ├────────────────────────────────┤     ├────────────────────────┤
                                                                ├──────────────────────────────┤     │ AVAILABLE / ON_TRIP / OFFLINE  │     │ REQUESTED / ONGOING    │
                                                                │ + distanceTo(other): double  │     └────────────────────────────────┘     │ COMPLETED / CANCELLED  │
                                                                └──────────────────────────────┘                                            └────────────────────────┘

  AHA: compare-and-swap collapses check-then-act into one atomic op. No lock on the
  driver pool, yet a driver is claimed by exactly one trip even under a request stampede.

  Legend:   ◆── owns    ──▶ prices/notifies    △── implements interface    ·· uses enum
`} />
          <ul>
            <li><strong>Swappable pricing</strong>: <code>PricingStrategy</code> isolates surge and standard fare maths, so monetisation changes never touch matching.</li>
            <li><strong>Observer trip updates</strong>: each <code>Trip</code> transition pushes to rider and driver notifiers without the trip knowing who listens.</li>
            <li><strong>Atomic driver claim</strong>: the driver status is a compare-and-swap register, so two concurrent ride requests can never both grab the same car.</li>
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
            <li><strong>Strategy Design Pattern (Surge / Standard fares)</strong>:
              Putting fare calculation behind <code>PricingStrategy</code> separates the matching logic from the pricing models.
            </li>
            <li><strong>Observer Design Pattern (Trip Updates)</strong>:
              Enables real-time push events to client systems upon trip state changes without hardcoding dependencies (satisfies OCP).
            </li>
            <li><strong>Atomic State Transition (compare-and-swap)</strong>:
              In Java, an <code>AtomicReference</code> holding the driver status guarantees that two ride requests can never claim the same driver. This is a concurrency technique rather than a GoF pattern.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Compare-And-Swap Matching & Surge Pricing",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Two ideas carry this design: claiming a driver without a blocking lock, and pricing a trip from live supply and demand. The first is the concurrency core, the second is a small, swappable formula.</p>
          <h3>Lock-Free Driver Claim</h3>
          <ol>
            <li>Scan available drivers and pick the one closest to the pickup point. This scan is read-only and holds no lock.</li>
            <li>Attempt a compare-and-swap on the chosen driver&rsquo;s status, flipping AVAILABLE to ON_TRIP in a single atomic step.</li>
            <li>If the swap succeeds this request owns the driver. If it fails, another request won the race and this one reports no match.</li>
          </ol>
          <p>The aha moment is that compare-and-swap collapses check-then-act into one indivisible operation. No mutex guards the driver pool, yet a driver can be handed to exactly one trip even under a stampede of simultaneous requests, which is far cheaper than locking the whole list.</p>
          <h3>Supply-Demand Surge</h3>
          <p>Fare is delegated to a strategy. The standard policy is distance times a base rate, while the surge policy multiplies that rate when the ratio of active demand to available drivers crosses a threshold. Because availability is counted at the moment of matching, the multiplier reflects real-time scarcity rather than a static schedule, and swapping strategies changes pricing behaviour without touching the matching path.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Rider Matching Sequence</h3>
          <ol>
            <li>Rider requests ride: <code>requestRide(riderId, pickup, drop, demand)</code>.</li>
            <li>Scan every available driver and pick the one closest to the pickup.</li>
            <li>Claim that candidate. If there is none, or the claim fails, return no match:
              <ol type="a">
                <li>Attempt atomic compare-and-swap (CAS) availability change from AVAILABLE to ON_TRIP.</li>
              </ol>
            </li>
            <li>Calculate the fare with the active pricing strategy, passing the demand and the available driver count.</li>
            <li>Create the <code>Trip</code>, subscribe the notifier observers, move it to ONGOING and return it to the rider.</li>
            <li><code>completeTrip(tripId)</code> moves the trip to COMPLETED, swaps the driver from ON_TRIP back to AVAILABLE and removes the trip from <code>activeTrips</code>.</li>
            <li><code>cancelTrip(tripId)</code> does the same through CANCELLED, so a second cancel or complete finds no trip and does nothing.</li>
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
            Hundreds of riders may request rides in the same dense zone at once, so the driver claim has to be atomic.
          </p>
          <ul>
            <li><strong>Atomic driver status</strong>: In Java, <code>Driver.status</code> is an <code>AtomicReference</code> and <code>compareAndSetStatus(AVAILABLE, ON_TRIP)</code> succeeds for exactly one caller, so no lock guards the driver list. The driver list is a <code>CopyOnWriteArrayList</code> and active trips live in a <code>ConcurrentHashMap</code>.</li>
            <li><strong>Visible locations</strong>: Driver location is <code>volatile</code>, so updates are seen immediately by the matching scan.</li>
            <li><strong>Per-trip transitions</strong>: <code>Trip.transitionTo</code> is <code>synchronized</code> in Java and lock-guarded in Python, so a trip cannot be completed twice and release the driver twice. Both finish paths prune <code>activeTrips</code>, so the map only holds live trips.</li>
            <li><strong>Other blueprints</strong>: Python guards the driver claim with a per-driver lock and also holds one service lock across the whole <code>request_ride</code> scan and claim, which serialises requests. TypeScript is single-threaded and needs no lock.</li>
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
          <p>Clean reference designs detailing compare-and-swap matching, dynamic pricing, and trip observers in Java, TypeScript, and Python.</p>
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
          <p>Cab sharing is a geospatial dispatch system with a resource-claim race and dynamic pricing, so it links to other matching and pricing designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/22-food-delivery" className="content-internal-link">Food Delivery (Zomato-lite)</Link> solves the same proximity matching and atomic assignment for couriers.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/03-elevator-system" className="content-internal-link">Elevator System</Link> shares the dispatch-and-cost model for assigning a mobile resource to a request.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> is another system where surge and throttling respond to live load.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes the fare policy swappable between standard and surge.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> pushes trip status changes to rider and driver apps.</li>
          </ul>
        </div>
      ),
    },
  ],
};
