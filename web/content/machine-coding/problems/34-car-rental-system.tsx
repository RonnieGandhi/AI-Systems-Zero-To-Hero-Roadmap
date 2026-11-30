import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";

export const title = "Car Rental System";
export const summary = "Design a concurrent Car Rental System featuring location-based fleet management, Strategy-based dynamic pricing policies, atomic reservations, dynamic return billing with late/damage fee assessments, and Observer alert systems.";
export const category = "Marketplace";
export const difficulty = 3;
export const keyFocus = "Strategy Pattern, State Pattern, Concurrent Collections, Atomic Reference locks, Observer Notifications";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.*;

enum VehicleType { SEDAN, SUV, TRUCK }
enum VehicleStatus { AVAILABLE, RESERVED, RENTED, UNDER_MAINTENANCE }

interface FleetObserver {
    void onVehicleStatusChanged(String vehicleId, VehicleStatus oldStatus, VehicleStatus newStatus);
    void onLowAvailabilityAlert(VehicleType type, int count);
}

interface RentalPricingStrategy {
    double calculateBase(int days);
    double calculateLateFees(int lateHours);
    double calculateMileageFees(double miles);
}

class SedanPricingStrategy implements RentalPricingStrategy {
    @Override public double calculateBase(int days) { return days * 40.0; }
    @Override public double calculateLateFees(int lateHours) { return lateHours * 15.0; }
    @Override public double calculateMileageFees(double miles) { return miles * 0.15; }
}

class SUVPricingStrategy implements RentalPricingStrategy {
    @Override public double calculateBase(int days) { return days * 75.0; }
    @Override public double calculateLateFees(int lateHours) { return lateHours * 25.0; }
    @Override public double calculateMileageFees(double miles) { return miles * 0.25; }
}

class Vehicle {
    private final String id;
    private final VehicleType type;
    private final String licensePlate;
    private final RentalPricingStrategy pricingStrategy;
    private final AtomicReference<VehicleStatus> status = new AtomicReference<>(VehicleStatus.AVAILABLE);

    public Vehicle(String id, VehicleType type, String licensePlate, RentalPricingStrategy strategy) {
        this.id = id;
        this.type = type;
        this.licensePlate = licensePlate;
        this.pricingStrategy = strategy;
    }

    public String getId() { return id; }
    public VehicleType getType() { return type; }
    public String getLicensePlate() { return licensePlate; }
    public RentalPricingStrategy getPricingStrategy() { return pricingStrategy; }
    public VehicleStatus getStatus() { return status.get(); }

    public boolean reserve() {
        return status.compareAndSet(VehicleStatus.AVAILABLE, VehicleStatus.RESERVED);
    }

    public boolean rent() {
        return status.compareAndSet(VehicleStatus.RESERVED, VehicleStatus.RENTED);
    }

    public void release(boolean needsMaintenance) {
        status.set(needsMaintenance ? VehicleStatus.UNDER_MAINTENANCE : VehicleStatus.AVAILABLE);
    }
}

class Reservation {
    private final String id;
    private final String userId;
    private final Vehicle vehicle;
    private final int plannedDays;
    private final long timestamp;

    public Reservation(String id, String userId, Vehicle vehicle, int plannedDays) {
        this.id = id;
        this.userId = userId;
        this.vehicle = vehicle;
        this.plannedDays = plannedDays;
        this.timestamp = System.currentTimeMillis();
    }

    public String getId() { return id; }
    public String getUserId() { return userId; }
    public Vehicle getVehicle() { return vehicle; }
    public int getPlannedDays() { return plannedDays; }
}

class Invoice {
    private final String reservationId;
    private final double baseCost;
    private final double lateFee;
    private final double mileageFee;
    private final double damageFee;
    private final double totalCost;

    public Invoice(String reservationId, double baseCost, double lateFee, double mileageFee, double damageFee) {
        this.reservationId = reservationId;
        this.baseCost = baseCost;
        this.lateFee = lateFee;
        this.mileageFee = mileageFee;
        this.damageFee = damageFee;
        this.totalCost = baseCost + lateFee + mileageFee + damageFee;
    }

    public double getTotalCost() { return totalCost; }

    @Override
    public String toString() {
        return String.format("Invoice[Reservation: %s, Base: $%.2f, Late: $%.2f, Mileage: $%.2f, Damage: $%.2f, Total: $%.2f]",
                reservationId, baseCost, lateFee, mileageFee, damageFee, totalCost);
    }
}

class CarRentalService {
    private final Map<String, Vehicle> fleet = new ConcurrentHashMap<>();
    private final Map<String, Reservation> reservations = new ConcurrentHashMap<>();
    private final List<FleetObserver> observers = new CopyOnWriteArrayList<>();
    private final ReentrantLock systemLock = new ReentrantLock();

    public void registerObserver(FleetObserver obs) { observers.add(obs); }
    public void addVehicle(Vehicle v) { fleet.put(v.getId(), v); }

    public Reservation reserveVehicle(String userId, VehicleType type, int plannedDays) {
        systemLock.lock();
        try {
            Vehicle target = fleet.values().stream()
                    .filter(v -> v.getType() == type && v.getStatus() == VehicleStatus.AVAILABLE)
                    .findFirst()
                    .orElse(null);

            if (target != null && target.reserve()) {
                notifyStatusChange(target.getId(), VehicleStatus.AVAILABLE, VehicleStatus.RESERVED);
                checkLowAvailability(type);
                Reservation res = new Reservation(UUID.randomUUID().toString(), userId, target, plannedDays);
                reservations.put(res.getId(), res);
                return res;
            }
            return null;
        } finally {
            systemLock.unlock();
        }
    }

    public boolean pickupVehicle(String reservationId) {
        Reservation res = reservations.get(reservationId);
        if (res != null && res.getVehicle().rent()) {
            notifyStatusChange(res.getVehicle().getId(), VehicleStatus.RESERVED, VehicleStatus.RENTED);
            return true;
        }
        return false;
    }

    public Invoice returnVehicle(String reservationId, int actualDays, int lateHours, double extraMiles, double damageFee) {
        Reservation res = reservations.get(reservationId);
        if (res == null) return null;

        Vehicle v = res.getVehicle();
        RentalPricingStrategy pricing = v.getPricingStrategy();

        double base = pricing.calculateBase(res.getPlannedDays());
        double late = pricing.calculateLateFees(lateHours);
        double mileage = pricing.calculateMileageFees(extraMiles);

        boolean needsMaint = damageFee > 1000.0;
        v.release(needsMaint);
        notifyStatusChange(v.getId(), VehicleStatus.RENTED, v.getStatus());

        Invoice inv = new Invoice(reservationId, base, late, mileage, damageFee);
        reservations.remove(reservationId);
        return inv;
    }

    private void notifyStatusChange(String id, VehicleStatus oldS, VehicleStatus newS) {
        for (FleetObserver obs : observers) obs.onVehicleStatusChanged(id, oldS, newS);
    }

    private void checkLowAvailability(VehicleType type) {
        long count = fleet.values().stream().filter(v -> v.getType() == type && v.getStatus() == VehicleStatus.AVAILABLE).count();
        if (count < 2) {
            for (FleetObserver obs : observers) obs.onLowAvailabilityAlert(type, (int) count);
        }
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== Car Rental System Simulation ===");

        CarRentalService service = new CarRentalService();
        service.registerObserver(new FleetObserver() {
            @Override
            public void onVehicleStatusChanged(String vehicleId, VehicleStatus oldStatus, VehicleStatus newStatus) {
                System.out.println("[Telemetry] Vehicle " + vehicleId + " status changed from " + oldStatus + " to " + newStatus);
            }

            @Override
            public void onLowAvailabilityAlert(VehicleType type, int count) {
                System.out.println("[Alert] Low availability for type " + type + "! Count: " + count);
            }
        });

        service.addVehicle(new Vehicle("CAR-01", VehicleType.SEDAN, "PLATE-1", new SedanPricingStrategy()));
        service.addVehicle(new Vehicle("CAR-02", VehicleType.SEDAN, "PLATE-2", new SedanPricingStrategy()));
        service.addVehicle(new Vehicle("CAR-03", VehicleType.SUV, "PLATE-3", new SUVPricingStrategy()));

        System.out.println("\\n--- Reserving SUV ---");
        Reservation res = service.reserveVehicle("User-A", VehicleType.SUV, 3);
        if (res != null) {
            System.out.println("Reservation successful: " + res.getId());
        }

        System.out.println("\\n--- Picking up SUV ---");
        service.pickupVehicle(res.getId());

        System.out.println("\\n--- Returning SUV ---");
        Invoice invoice = service.returnVehicle(res.getId(), 3, 2, 50.0, 150.0);
        System.out.println(invoice);
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum VehicleType { SEDAN = "SEDAN", SUV = "SUV", TRUCK = "TRUCK" }
export enum VehicleStatus { AVAILABLE = "AVAILABLE", RESERVED = "RESERVED", RENTED = "RENTED", MAINTENANCE = "MAINTENANCE" }

export interface FleetObserver {
  onVehicleStatusChanged(id: string, oldS: VehicleStatus, newS: VehicleStatus): void;
  onLowAvailabilityAlert(type: VehicleType, count: number): void;
}

export interface RentalPricingStrategy {
  calculateBase(days: number): number;
  calculateLateFees(lateHours: number): number;
  calculateMileageFees(miles: number): number;
}

export class SedanPricingStrategy implements RentalPricingStrategy {
  calculateBase(days: number): number { return days * 40.0; }
  calculateLateFees(lateHours: number): number { return lateHours * 15.0; }
  calculateMileageFees(miles: number): number { return miles * 0.15; }
}

export class SUVPricingStrategy implements RentalPricingStrategy {
  calculateBase(days: number): number { return days * 75.0; }
  calculateLateFees(lateHours: number): number { return lateHours * 25.0; }
  calculateMileageFees(miles: number): number { return miles * 0.25; }
}

export class Vehicle {
  constructor(
    public readonly id: string,
    public readonly type: VehicleType,
    public readonly licensePlate: string,
    public readonly pricingStrategy: RentalPricingStrategy,
    public status: VehicleStatus = VehicleStatus.AVAILABLE
  ) {}

  public reserve(): boolean {
    if (this.status === VehicleStatus.AVAILABLE) {
      this.status = VehicleStatus.RESERVED;
      return true;
    }
    return false;
  }

  public rent(): boolean {
    if (this.status === VehicleStatus.RESERVED) {
      this.status = VehicleStatus.RENTED;
      return true;
    }
    return false;
  }

  public release(needsMaintenance: boolean): void {
    this.status = needsMaintenance ? VehicleStatus.MAINTENANCE : VehicleStatus.AVAILABLE;
  }
}

export class Reservation {
  public readonly timestamp = Date.now();
  constructor(
    public readonly id: string,
    public readonly userId: string,
    public readonly vehicle: Vehicle,
    public readonly plannedDays: number
  ) {}
}

export class Invoice {
  public readonly totalCost: number;
  constructor(
    public readonly reservationId: string,
    public readonly baseCost: number,
    public readonly lateFee: number,
    public readonly mileageFee: number,
    public readonly damageFee: number
  ) {
    this.totalCost = baseCost + lateFee + mileageFee + damageFee;
  }
}

export class CarRentalService {
  private fleet = new Map<string, Vehicle>();
  private reservations = new Map<string, Reservation>();
  private observers: FleetObserver[] = [];

  public registerObserver(obs: FleetObserver): void { this.observers.push(obs); }
  public addVehicle(v: Vehicle): void { this.fleet.set(v.id, v); }

  public reserveVehicle(userId: string, type: VehicleType, plannedDays: number): Reservation | null {
    let target: Vehicle | null = null;
    for (const v of this.fleet.values()) {
      if (v.type === type && v.status === VehicleStatus.AVAILABLE) {
        target = v;
        break;
      }
    }

    if (target && target.reserve()) {
      this.notifyStatusChange(target.id, VehicleStatus.AVAILABLE, VehicleStatus.RESERVED);
      this.checkLowAvailability(type);
      const res = new Reservation(Math.random().toString(), userId, target, plannedDays);
      this.reservations.set(res.id, res);
      return res;
    }
    return null;
  }

  public pickupVehicle(resId: string): boolean {
    const res = this.reservations.get(resId);
    if (res && res.vehicle.rent()) {
      this.notifyStatusChange(res.vehicle.id, VehicleStatus.RESERVED, VehicleStatus.RENTED);
      return true;
    }
    return false;
  }

  public returnVehicle(resId: string, actualDays: number, lateHours: number, extraMiles: number, damageFee: number): Invoice | null {
    const res = this.reservations.get(resId);
    if (!res) return null;

    const v = res.vehicle;
    const pricing = v.pricingStrategy;

    const base = pricing.calculateBase(res.plannedDays);
    const late = pricing.calculateLateFees(lateHours);
    const mileage = pricing.calculateMileageFees(extraMiles);

    const needsMaint = damageFee > 1000.0;
    v.release(needsMaint);
    this.notifyStatusChange(v.id, VehicleStatus.RENTED, v.status);

    const inv = new Invoice(resId, base, late, mileage, damageFee);
    this.reservations.delete(resId);
    return inv;
  }

  private notifyStatusChange(id: string, oldS: VehicleStatus, newS: VehicleStatus): void {
    this.observers.forEach((obs) => obs.onVehicleStatusChanged(id, oldS, newS));
  }

  private checkLowAvailability(type: VehicleType): void {
    let count = 0;
    for (const v of this.fleet.values()) {
      if (v.type === type && v.status === VehicleStatus.AVAILABLE) count++;
    }
    if (count < 2) {
      this.observers.forEach((obs) => obs.onLowAvailabilityAlert(type, count));
    }
  }
}
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
from enum import Enum
from threading import Lock
import uuid

class VehicleType(Enum):
    SEDAN = 1
    SUV = 2
    TRUCK = 3

class VehicleStatus(Enum):
    AVAILABLE = 1
    RESERVED = 2
    RENTED = 3
    MAINTENANCE = 4

class FleetObserver:
    def on_vehicle_status_changed(self, vehicle_id: str, old_status: VehicleStatus, new_status: VehicleStatus): pass
    def on_low_availability_alert(self, vehicle_type: VehicleType, count: int): pass

class RentalPricingStrategy:
    def calculate_base(self, days: int) -> float: pass
    def calculate_late_fees(self, late_hours: int) -> float: pass
    def calculate_mileage_fees(self, miles: float) -> float: pass

class SedanPricingStrategy(RentalPricingStrategy):
    def calculate_base(self, days: int) -> float: return days * 40.0
    def calculate_late_fees(self, late_hours: int) -> float: return late_hours * 15.0
    def calculate_mileage_fees(self, miles: float) -> float: return miles * 0.15

class SUVPricingStrategy(RentalPricingStrategy):
    def calculate_base(self, days: int) -> float: return days * 75.0
    def calculate_late_fees(self, late_hours: int) -> float: return late_hours * 25.0
    def calculate_mileage_fees(self, miles: float) -> float: return miles * 0.25

class Vehicle:
    def __init__(self, vehicle_id: str, vehicle_type: VehicleType, license_plate: str, strategy: RentalPricingStrategy):
        self.id = vehicle_id
        self.type = vehicle_type
        self.license_plate = license_plate
        self.pricing_strategy = strategy
        self.status = VehicleStatus.AVAILABLE
        self._lock = Lock()

    def reserve(self) -> bool:
        with self._lock:
            if self.status == VehicleStatus.AVAILABLE:
                self.status = VehicleStatus.RESERVED
                return True
            return False

    def rent(self) -> bool:
        with self._lock:
            if self.status == VehicleStatus.RESERVED:
                self.status = VehicleStatus.RENTED
                return True
            return False

    def release(self, needs_maintenance: bool):
        with self._lock:
            self.status = VehicleStatus.MAINTENANCE if needs_maintenance else VehicleStatus.AVAILABLE

class Reservation:
    def __init__(self, res_id: str, user_id: str, vehicle: Vehicle, planned_days: int):
        self.id = res_id
        self.user_id = user_id
        self.vehicle = vehicle
        self.planned_days = planned_days

class Invoice:
    def __init__(self, reservation_id: str, base_cost: float, late_fee: float, mileage_fee: float, damage_fee: float):
        self.reservation_id = reservation_id
        self.base_cost = base_cost
        self.late_fee = late_fee
        self.mileage_fee = mileage_fee
        self.damage_fee = damage_fee
        self.total_cost = base_cost + late_fee + mileage_fee + damage_fee

    def __repr__(self):
        return f"Invoice[Res: {self.reservation_id}, Base: \${self.base_cost:.2f}, Late: \${self.late_fee:.2f}, Mileage: \${self.mileage_fee:.2f}, Damage: \${self.damage_fee:.2f}, Total: \${self.total_cost:.2f}]"

class CarRentalService:
    def __init__(self):
        self.fleet = {}
        self.reservations = {}
        self.observers = []
        self._lock = Lock()

    def register_observer(self, obs: FleetObserver):
        self.observers.append(obs)

    def add_vehicle(self, v: Vehicle):
        self.fleet[v.id] = v

    def reserve_vehicle(self, user_id: str, vehicle_type: VehicleType, planned_days: int) -> Reservation:
        with self._lock:
            target = None
            for v in self.fleet.values():
                if v.type == vehicle_type and v.status == VehicleStatus.AVAILABLE:
                    target = v
                    break

            if target and target.reserve():
                self._notify_status_change(target.id, VehicleStatus.AVAILABLE, VehicleStatus.RESERVED)
                self._check_low_availability(vehicle_type)
                res = Reservation(str(uuid.uuid4()), user_id, target, planned_days)
                self.reservations[res.id] = res
                return res
            return None

    def pickup_vehicle(self, res_id: str) -> bool:
        res = self.reservations.get(res_id)
        if res and res.vehicle.rent():
            self._notify_status_change(res.vehicle.id, VehicleStatus.RESERVED, VehicleStatus.RENTED)
            return True
        return False

    def return_vehicle(self, res_id: str, actual_days: int, late_hours: int, extra_miles: float, damage_fee: float) -> Invoice:
        res = self.reservations.get(res_id)
        if not res:
            return None

        v = res.vehicle
        pricing = v.pricing_strategy

        base = pricing.calculate_base(res.planned_days)
        late = pricing.calculate_late_fees(late_hours)
        mileage = pricing.calculate_mileage_fees(extra_miles)

        needs_maint = damage_fee > 1000.0
        v.release(needs_maint)
        self._notify_status_change(v.id, VehicleStatus.RENTED, v.status)

        inv = Invoice(res_id, base, late, mileage, damage_fee)
        self.reservations.pop(res_id, None)
        return inv

    def _notify_status_change(self, v_id: str, old_s: VehicleStatus, new_s: VehicleStatus):
        for obs in self.observers:
            obs.on_vehicle_status_changed(v_id, old_s, new_s)

    def _check_low_availability(self, vehicle_type: VehicleType):
        count = sum(1 for v in self.fleet.values() if v.type == vehicle_type and v.status == VehicleStatus.AVAILABLE)
        if count < 2:
            for obs in self.observers:
                obs.on_low_availability_alert(vehicle_type, count)
if __name__ == "__main__":
    print("=== Car Rental System Simulation ===")
    
    class TelemetryLogger(FleetObserver):
        def on_vehicle_status_changed(self, vehicle_id: str, old_status: VehicleStatus, new_status: VehicleStatus):
            print(f"[Telemetry] Vehicle {vehicle_id} status changed from {old_status.name} to {new_status.name}")
        def on_low_availability_alert(self, vehicle_type: VehicleType, count: int):
            print(f"[Alert] Low availability for type {vehicle_type.name}! Count: {count}")

    service = CarRentalService()
    service.register_observer(TelemetryLogger())

    v1 = Vehicle("CAR-01", VehicleType.SEDAN, "PLATE-1", SedanPricingStrategy())
    v2 = Vehicle("CAR-02", VehicleType.SEDAN, "PLATE-2", SedanPricingStrategy())
    v3 = Vehicle("CAR-03", VehicleType.SUV, "PLATE-3", SUVPricingStrategy())

    service.add_vehicle(v1)
    service.add_vehicle(v2)
    service.add_vehicle(v3)

    # Reserve SUV
    print("\\n--- Reserving SUV ---")
    res1 = service.reserve_vehicle("User-A", VehicleType.SUV, planned_days=3)
    if res1:
        print(f"Reservation successful: {res1.id}")
        
    # Pickup Vehicle
    print("\\n--- Picking up SUV ---")
    service.pickup_vehicle(res1.id)

    # Return SUV
    print("\\n--- Returning SUV ---")
    invoice = service.return_vehicle(res1.id, actual_days=3, late_hours=2, extra_miles=50.0, damage_fee=150.0)
    print(invoice)
`;

export const content: ProblemContent = {
  slug: "34-car-rental-system",
  title: "Car Rental System",
  order: 34,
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
              <li><strong>Dynamic Billing strategies (Strategy Pattern)</strong>: Delegate base, late, and mileage cost logic dynamically per vehicle category.</li>
              <li><strong>Safe Atomic Reservations (State Pattern)</strong>: Enforce bullet-proof status transitions using synchronized lock sweeps and Atomic Reference guards.</li>
              <li><strong>Observer Notifications telemetry</strong>: Register alert triggers to listen to inventory shortages and status adjustments.</li>
              <li><strong>Damage Assessment returning flows</strong>: Audit return variables to calculate damage fees and send vehicles to maintenance states automatically.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No keyless vehicle ignitions IoT signals</strong>: Excludes direct Bluetooth socket streams or physical door locker toggling.</li>
              <li><strong>No dynamic gas fuel levels detection</strong>: Does not hook into real fuel tank sensors.</li>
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
          <p>Class organization demonstrating modular pricing strategies, state transitions, and observers:</p>
          <AsciiDiagram diagram={
            `
Domain Class Diagram & Entity Relationships:
======================================================

  ┌──────────────────────────────────────────────────────┐
  │                   CarRentalService                   │
  ├──────────────────────────────────────────────────────┤
  │ - fleet: Map<String, Vehicle>                        │
  │ - reservations: Map<String, Reservation>             │
  │ - observers: List<FleetObserver>                     │
  │ - systemLock: ReentrantLock                          │
  └──────────────────────────────────────────────────────┘
   │
   ├──► [has-a] 1 ── possesses ──► (Many) Vehicles
   ├──► [has-a] 1 ── retains ──► (Many) Reservations
   └──► [has-a] 1 ── triggers ──► (Many) FleetObservers

  ┌──────────────────────────────────────────────────────┐
  │                       Vehicle                        │
  ├──────────────────────────────────────────────────────┤
  │ - id: String                                         │
  │ - type: VehicleType                                  │
  │ - licensePlate: String                               │
  │ - pricingStrategy: RentalPricingStrategy             │
  │ - status: AtomicReference<VehicleStatus>             │
  └──────────────────────────────────────────────────────┘
   │
   └──► [has-a] 1 ── features ──► (1) RentalPricingStrategy

  ┌──────────────────────────────────────────────────────┐
  │                       Invoice                        │
  ├──────────────────────────────────────────────────────┤
  │ - reservationId: String                              │
  │ - baseCost: double                                   │
  │ - lateFee: double                                    │
  │ - mileageFee: double                                 │
  │ - damageFee: double                                  │
  │ - totalCost: double                                  │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                     Reservation                      │
  ├──────────────────────────────────────────────────────┤
  │ - id: String                                         │
  │ - userId: String                                     │
  │ - vehicle: Vehicle                                   │
  │ - plannedDays: int                                   │
  │ - timestamp: long                                    │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                    FleetObserver                     │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                RentalPricingStrategy                 │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: SedanPricingStrategy, SUVPricingStrategy

`
          } />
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
            <li><strong>Strategy Pattern (Rental Pricing)</strong>:
              Encapsulates vehicle category pricing rules into unique pricing strategies, allowing the system to scale and host custom premium vehicles cleanly.
            </li>
            <li><strong>Observer Pattern (Fleet Alerts)</strong>:
              Decouples automated low-stock warnings and dashboard visual refresh registers from core booking algorithms.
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
          <h3>Booking & Return Lifecycle</h3>
          <ol>
            <li>Client checks vehicle capacity and calls <code>reserveVehicle(userId, SUV, plannedDays)</code>.</li>
            <li>Identify available SUV in fleet, execute atomic check-and-reserve transaction, and generate reservation receipt.</li>
            <li>Upon customer arrival, transition vehicle status from <code>RESERVED</code> to <code>RENTED</code>.</li>
            <li>Upon vehicle dropoff, calculate:
              <ol type="a">
                <li>Expected base cost via Strategy daily pricing constraints.</li>
                <li>Additional mileage fees and late returned hourly overage rates.</li>
                <li>Incorporate physical damage penalty assessments and issue final Invoice.</li>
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
            When multiple customers try to book the same vehicle at the same time:
          </p>
          <ul>
            <li><strong>Thread-Safe Map Store</strong>: Houses active booking state and fleet registries inside thread-safe Concurrent Maps.</li>
            <li><strong>Atomic Compare-And-Swap (CAS)</strong>: Uses thread-safe Atomic References inside the Vehicle state manager to prevent double booking.</li>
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
          <p>Clean reference designs demonstrating stateful fleet rentals in Java and Python:</p>
          <CodeTabs
            java={javaCode}
            python={pythonCode}
          />
        </div>
      ),
    },
  ],
};
