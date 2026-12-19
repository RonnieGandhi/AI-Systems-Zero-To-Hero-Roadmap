import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Car Rental System";
export const summary = "Design a concurrent Car Rental System featuring location-based fleet management, Strategy-based dynamic pricing policies, atomic reservations, dynamic return billing with late/damage fee assessments, and Observer alert systems.";
export const category = "Marketplace";
export const difficulty = 3;
export const keyFocus = "Strategy Pattern, Guarded State Transitions, Concurrent Collections, Atomic Reference, Observer Notifications";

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

    // Only a RENTED vehicle can be returned, so a double return or a never-picked-up car is rejected.
    public boolean release(boolean needsMaintenance) {
        return status.compareAndSet(VehicleStatus.RENTED,
                needsMaintenance ? VehicleStatus.UNDER_MAINTENANCE : VehicleStatus.AVAILABLE);
    }

    // Only a vehicle under maintenance can come back, so an available or rented car is never overwritten.
    public boolean completeMaintenance() {
        return status.compareAndSet(VehicleStatus.UNDER_MAINTENANCE, VehicleStatus.AVAILABLE);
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
        if (!v.release(needsMaint)) return null;
        notifyStatusChange(v.getId(), VehicleStatus.RENTED, v.getStatus());

        Invoice inv = new Invoice(reservationId, base, late, mileage, damageFee);
        reservations.remove(reservationId);
        return inv;
    }

    public boolean completeMaintenance(String vehicleId) {
        Vehicle v = fleet.get(vehicleId);
        if (v == null || !v.completeMaintenance()) return false;
        notifyStatusChange(v.getId(), VehicleStatus.UNDER_MAINTENANCE, VehicleStatus.AVAILABLE);
        return true;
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

        System.out.println("\\n--- Severe damage sends a sedan to maintenance, then back ---");
        Reservation res2 = service.reserveVehicle("User-B", VehicleType.SEDAN, 2);
        service.pickupVehicle(res2.getId());
        service.returnVehicle(res2.getId(), 2, 0, 0.0, 1500.0);
        String carId = res2.getVehicle().getId();
        System.out.println("Maintenance complete " + carId + ": " + (service.completeMaintenance(carId) ? "RESTORED" : "REJECTED"));
        System.out.println("Maintenance complete " + carId + " again: " + (service.completeMaintenance(carId) ? "RESTORED" : "REJECTED"));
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

  // Only a RENTED vehicle can be returned, so a double return or a never-picked-up car is rejected.
  public release(needsMaintenance: boolean): boolean {
    if (this.status !== VehicleStatus.RENTED) return false;
    this.status = needsMaintenance ? VehicleStatus.MAINTENANCE : VehicleStatus.AVAILABLE;
    return true;
  }

  // Only a vehicle under maintenance can come back, so an available or rented car is never overwritten.
  public completeMaintenance(): boolean {
    if (this.status !== VehicleStatus.MAINTENANCE) return false;
    this.status = VehicleStatus.AVAILABLE;
    return true;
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
    if (!v.release(needsMaint)) return null;
    this.notifyStatusChange(v.id, VehicleStatus.RENTED, v.status);

    const inv = new Invoice(resId, base, late, mileage, damageFee);
    this.reservations.delete(resId);
    return inv;
  }

  public completeMaintenance(vehicleId: string): boolean {
    const v = this.fleet.get(vehicleId);
    if (!v || !v.completeMaintenance()) return false;
    this.notifyStatusChange(v.id, VehicleStatus.MAINTENANCE, VehicleStatus.AVAILABLE);
    return true;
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

// ─── DEMO DRIVER (directly executable) ───────────────────────────────────────
export function runDriver(): void {
  console.log("=== Car Rental System Simulation ===");

  const telemetry: FleetObserver = {
    onVehicleStatusChanged: (id, oldS, newS) =>
      console.log("[Telemetry] Vehicle " + id + " status changed from " + oldS + " to " + newS),
    onLowAvailabilityAlert: (type, count) =>
      console.log("[Alert] Low availability for type " + type + "! Count: " + count),
  };

  const service = new CarRentalService();
  service.registerObserver(telemetry);

  service.addVehicle(new Vehicle("CAR-01", VehicleType.SEDAN, "PLATE-1", new SedanPricingStrategy()));
  service.addVehicle(new Vehicle("CAR-02", VehicleType.SEDAN, "PLATE-2", new SedanPricingStrategy()));
  service.addVehicle(new Vehicle("CAR-03", VehicleType.SUV, "PLATE-3", new SUVPricingStrategy()));

  console.log("\\n--- Reserving SUV ---");
  const res1 = service.reserveVehicle("User-A", VehicleType.SUV, 3);
  if (!res1) {
    console.log("Reservation failed.");
    return;
  }
  console.log("Reservation successful: " + res1.id);

  console.log("\\n--- Picking up SUV ---");
  service.pickupVehicle(res1.id);

  console.log("\\n--- Returning SUV ---");
  const invoice = service.returnVehicle(res1.id, 3, 2, 50.0, 150.0);
  if (invoice) {
    console.log(
      "Invoice " + invoice.reservationId + " | base=" + invoice.baseCost +
      " late=" + invoice.lateFee + " mileage=" + invoice.mileageFee +
      " damage=" + invoice.damageFee + " => total=" + invoice.totalCost
    );
  }

  console.log("\\n--- Severe damage sends a sedan to maintenance, then back ---");
  const res2 = service.reserveVehicle("User-B", VehicleType.SEDAN, 2)!;
  service.pickupVehicle(res2.id);
  service.returnVehicle(res2.id, 2, 0, 0.0, 1500.0);
  const carId = res2.vehicle.id;
  console.log("Maintenance complete " + carId + ": " + (service.completeMaintenance(carId) ? "RESTORED" : "REJECTED"));
  console.log("Maintenance complete " + carId + " again: " + (service.completeMaintenance(carId) ? "RESTORED" : "REJECTED"));
}

runDriver();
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

    # Only a RENTED vehicle can be returned, so a double return or a never-picked-up car is rejected.
    def release(self, needs_maintenance: bool) -> bool:
        with self._lock:
            if self.status != VehicleStatus.RENTED:
                return False
            self.status = VehicleStatus.MAINTENANCE if needs_maintenance else VehicleStatus.AVAILABLE
            return True

    # Only a vehicle under maintenance can come back, so an available or rented car is never overwritten.
    def complete_maintenance(self) -> bool:
        with self._lock:
            if self.status != VehicleStatus.MAINTENANCE:
                return False
            self.status = VehicleStatus.AVAILABLE
            return True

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
        if not v.release(needs_maint):
            return None
        self._notify_status_change(v.id, VehicleStatus.RENTED, v.status)

        inv = Invoice(res_id, base, late, mileage, damage_fee)
        self.reservations.pop(res_id, None)
        return inv

    def complete_maintenance(self, vehicle_id: str) -> bool:
        v = self.fleet.get(vehicle_id)
        if v is None or not v.complete_maintenance():
            return False
        self._notify_status_change(v.id, VehicleStatus.MAINTENANCE, VehicleStatus.AVAILABLE)
        return True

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

    print("\\n--- Severe damage sends a sedan to maintenance, then back ---")
    res2 = service.reserve_vehicle("User-B", VehicleType.SEDAN, planned_days=2)
    service.pickup_vehicle(res2.id)
    service.return_vehicle(res2.id, actual_days=2, late_hours=0, extra_miles=0.0, damage_fee=1500.0)
    car_id = res2.vehicle.id
    print(f"Maintenance complete {car_id}: {'RESTORED' if service.complete_maintenance(car_id) else 'REJECTED'}")
    print(f"Maintenance complete {car_id} again: {'RESTORED' if service.complete_maintenance(car_id) else 'REJECTED'}")
`;

export const content: ProblemContent = {
  slug: "34-car-rental-system",
  quickCard: {
    kind: "lld",
    entities: [
      "CarRentalService",
      "Vehicle",
      "Reservation",
      "Invoice",
      "RentalPricingStrategy",
      "FleetObserver",
      "VehicleStatus",
    ],
    patterns: [
      { pattern: "Strategy", where: "`RentalPricingStrategy` gives each category its own base, late and mileage math, as in `SedanPricingStrategy` and `SUVPricingStrategy`." },
      { pattern: "Atomic state machine", where: "`VehicleStatus` moves available, reserved, rented, maintenance only through compare-and-set methods on `Vehicle`, not State classes." },
      { pattern: "Observer", where: "`FleetObserver` receives status changes and low availability alerts, leaving the booking flow untouched." },
    ],
    keyIdea: "The vehicle's status is its own guard. `reserve()`, `rent()`, `release()` and `completeMaintenance()` are compare-and-set transitions on an `AtomicReference`, so each state change is one atomic step. The bill sums strategy calls plus a damage fee.",
    hazard: "Two customers see the same car as available. `reserve()` runs `compareAndSet(AVAILABLE, RESERVED)`, so one thread wins. A second return of one rental is also rejected, because `release()` only succeeds from RENTED.",
    extensions: [
      "Date-range bookings: keep a reservation calendar per `Vehicle` so one car serves non-overlapping windows.",
      "Release a RESERVED vehicle back to AVAILABLE when pickup never happens within a timeout.",
      "Add a premium tier or insurance fee as another `RentalPricingStrategy` or invoice line.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why does reserveVehicle take systemLock if Vehicle.reserve() is already a compareAndSet?",
        answer: "The compareAndSet alone is enough to stop a double booking, because only one thread can move a vehicle from AVAILABLE to RESERVED. The lock covers the other steps around it. The stream scan, the claim, checkLowAvailability and the reservations.put run as one unit, so two requests do not see a stale available count. Without the lock the worst case is a wasted retry or a duplicate low stock alert, not a double booking. The cost is that all reservations serialize on one lock.",
        level: "senior",
      },
      {
        question: "Two threads call returnVehicle for the same reservation at the same time. What happens?",
        answer: "Both pass the reservations.get check, because the entry is removed only at the end. Both compute the fees, then both call Vehicle.release. Only one compareAndSet from RENTED succeeds, so the loser returns null and no second invoice is issued. The winner then removes the reservation. The gap is that the lookup and the removal are not atomic with release. Using reservations.remove first and putting the entry back on failure, or a compute call on the map, would close it.",
        level: "senior",
      },
      {
        question: "Product wants date range bookings so one car can serve two customers next week. What breaks?",
        answer: "The VehicleStatus enum models only the present moment, so it cannot say a car is free on Tuesday but taken on Friday. Reservation has only plannedDays and no start date. I would add a start and end to Reservation and keep a sorted calendar per Vehicle. reserveVehicle would search for a car with no overlapping window, and the check and insert must happen under that vehicle's lock. The status field then describes only the physical state, such as RENTED or UNDER_MAINTENANCE.",
        level: "staff",
      },
      {
        question: "Customers reserve but never pick up, so cars stay RESERVED forever. How do you add an expiry?",
        answer: "Reservation already stores a timestamp from System.currentTimeMillis, but nothing reads it. I would inject a Clock into Reservation and CarRentalService, and add a sweeper that finds expired reservations and calls a new Vehicle.cancel using compareAndSet from RESERVED to AVAILABLE. If pickupVehicle wins the race first, rent succeeds and the cancel fails harmlessly. In tests I advance a fake clock and call the sweep directly, with no sleeping.",
        level: "senior",
      },
      {
        question: "Observers run inside reserveVehicle while systemLock is held. What is the risk, and how do you fix it?",
        answer: "notifyStatusChange and checkLowAvailability call observer code under systemLock. A slow observer, such as one doing a network call, blocks every other reservation. An observer that calls back into the service could also cause trouble. I would collect the events inside the lock and publish them after unlock, or hand them to an executor. The cost is that observers see events slightly later and may see state that has moved on, so events should carry the old and new status.",
        level: "staff",
      },
      {
        question: "The fleet grows 10x and the service runs on several servers. What stops working?",
        answer: "Two things. The scan over fleet.values() inside reserveVehicle is linear and runs under the global lock, so I would index available vehicles per VehicleType in a queue. Second, the AtomicReference and systemLock only protect one process, so two servers could both reserve the same car. The status would move to a database row with a conditional update, such as set RESERVED where status is AVAILABLE, which is the same compareAndSet idea. The in memory maps become caches.",
        level: "staff",
      },
      {
        question: "Why is the damage fee threshold in returnVehicle and not in the pricing strategy?",
        answer: "The pricing strategy answers only fee questions, which are base, late and mileage. Sending a car to maintenance is a lifecycle decision, so it lives where release is called. The weakness is the hardcoded 1000.0 in returnVehicle. I would pull it into a small MaintenancePolicy interface so tests and each fleet can change it. The way back out is Vehicle.completeMaintenance, a compare-and-set from UNDER_MAINTENANCE to AVAILABLE that CarRentalService.completeMaintenance wraps and announces to observers. It rejects any other status, so an available or rented car is never overwritten.",
        level: "senior",
      },
      {
        question: "How do you test the pickup versus return race and the TRUCK type deterministically?",
        answer: "For races, use a CountDownLatch to release many threads into reserveVehicle against one SUV and assert exactly one non null reservation. For pickup, call returnVehicle before pickupVehicle and assert null, since release only works from RENTED. For TRUCK, the enum exists but addVehicle needs a strategy and none exists, so a test would fail to build one. Adding a TruckPricingStrategy is the natural extension and each test then uses fixed rates.",
        level: "senior",
      },
    ],
  },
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
              <li><strong>Safe Atomic Reservations (State Pattern)</strong>: Enforce status transitions with an atomic reference per vehicle, plus a service lock around the search and reserve step.</li>
              <li><strong>Observer Notifications telemetry</strong>: Register alert triggers to listen to inventory shortages and status adjustments.</li>
              <li><strong>Damage Assessment returning flows</strong>: Add the damage fee to the invoice on return, and send the vehicle to maintenance when the fee exceeds 1000. Only a rented vehicle can be returned.</li>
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
          <p>The service owns the fleet, the active reservations, and the fleet observers. Each vehicle carries its own atomic status and a pricing strategy, a reservation ties a user to a vehicle, and returning produces an invoice. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Car Rental System  ·  UML Class Diagram
========================================================================================================

                                        ┌─────────────────────────────────────────────────────┐
                                        │                  CarRentalService                   │
                                        ├─────────────────────────────────────────────────────┤
                                        │ - fleet: Map<String, Vehicle>                       │
                                        │ - reservations: Map<String, Reservation>            │
                                        │ - observers: List<FleetObserver>                    │
                                        │ - systemLock: ReentrantLock                         │
                                        ├─────────────────────────────────────────────────────┤
                                        │ + reserveVehicle(user, type, days): Reservation     │
                                        │ + pickupVehicle(resId): boolean                     │
                                        │ + returnVehicle(resId, ..): Invoice  «AHA billing»  │
                                        └──────────────────────────┬──────────────────────────┘
                                                                   │
                          ┌────────────────────────────────────────┼───────────────────────────────────┬───────────────────────────────────────────┐
                          │ owns fleet                             │ tracks                            │ issues                                    │ alerts
                          ▼                                        ▼                                   ▼                                           ▼
  ┌──────────────────────────────────────────────┐     ┌───────────────────────┐     ┌──────────────────────────────────┐     ┌────────────────────────────────────────┐
  │                   Vehicle                    │     │      Reservation      │     │             Invoice              │     │              «interface»               │
  ├──────────────────────────────────────────────┤     ├───────────────────────┤     ├──────────────────────────────────┤     │             FleetObserver              │
  │ - id, licensePlate: String                   │     │ - id, userId: String  │     │ - baseCost, lateFee: double      │     ├────────────────────────────────────────┤
  │ - type: VehicleType                          │     │ - vehicle: Vehicle    │     │ - mileageFee, damageFee: double  │     │ + onVehicleStatusChanged(..)           │
  │ - pricingStrategy: RentalPricingStrategy     │     │ - plannedDays: int    │     │ - totalCost: double              │     │ + onLowAvailabilityAlert(type, count)  │
  │ - status: AtomicReference<VehicleStatus>     │     └───────────────────────┘     └──────────────────────────────────┘     └────────────────────────────────────────┘
  ├──────────────────────────────────────────────┤
  │ + reserve(): boolean  «CAS avail->reserved»  │
  │ + rent(): boolean  «CAS reserved->rented»    │
  │ + release(needsMaint): boolean  «CAS rented» │
  │ + completeMaintenance(): boolean             │
  └───────────────────────┬──────────────────────┘
                          │
                          │ priced-by
                          ▼
       ┌─────────────────────────────────────┐
       │             «interface»             │
       │        RentalPricingStrategy        │
       ├─────────────────────────────────────┤
       │ + calculateBase(days): double       │
       │ + calculateLateFees(hrs): double    │
       │ + calculateMileageFees(mi): double  │
       └──────△──────────────────────────────┘
              ┊
   implements ┊
              ├─────────────────────────────┐
              ┊                             ┊
  ┌───────────┴──────────┐        ┌─────────┴──────────┐
  │ SedanPricingStrategy │        │ SUVPricingStrategy │
  ├──────────────────────┤        ├────────────────────┤
  │ + calculate*(..)     │        │ + calculate*(..)   │
  └──────────────────────┘        └────────────────────┘

  AHA: the vehicle's status field guards each transition. reserve(), rent(), release() and completeMaintenance()
  are atomic compare-and-set steps, so exactly one racing thread wins any single change.

  Legend:   ◆── owns    ──▶ tracks/issues/alerts    △── implements interface
`} />
          <ul>
            <li><strong>Atomic status per vehicle</strong>: <code>Vehicle</code> guards its own state with compare-and-set, so two customers cannot reserve the same car.</li>
            <li><strong>Pricing as a strategy</strong>: <code>RentalPricingStrategy</code> isolates base, late, and mileage math per category behind one interface.</li>
            <li><strong>Fleet events</strong>: <code>FleetObserver</code> receives status changes and low-availability alerts without touching the booking flow.</li>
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
            <li><strong>Strategy Pattern (Rental Pricing)</strong>:
              Each vehicle category has its own <code>RentalPricingStrategy</code>, so a premium tier is a new class and the return flow stays unchanged.
            </li>
            <li><strong>Observer Pattern (Fleet Alerts)</strong>:
              <code>CarRentalService</code> notifies its <code>FleetObserver</code> list about status changes and low availability, so alerting code is separate from booking.
            </li>
            <li><strong>Guarded state machine (not the State pattern)</strong>:
              Vehicle states are an enum with compare-and-set transitions on <code>Vehicle</code>. There are no per-state classes, so this is a state machine rather than the GoF State pattern.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Atomic Reservation & Composable Return Billing",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Two pieces of logic carry this design: preventing a double booking under concurrency, and assembling a final bill from several independent fees. Both are kept small and composable.</p>
          <h3>Compare-And-Set To Claim A Vehicle</h3>
          <p>A vehicle moves through a strict lifecycle of available, reserved, rented, and under maintenance. The danger is two threads both seeing the same car as available and both reserving it. The fix is to make the transition itself atomic: reserving is a compare-and-set from available to reserved that succeeds for exactly one thread, and renting is a compare-and-set from reserved to rented. The aha moment is that the status field is the guard, because the state machine and the concurrency check are the same atomic operation, so the loser of the race simply gets a false return and moves on. The Java and Python services also hold one service lock across the search and reserve step so the scan and the claim happen together, but the atomic transition is what makes the claim safe.</p>
          <h3>Billing As A Sum Of Strategy Calls</h3>
          <p>The return bill is deliberately not one giant formula. The vehicle&rsquo;s pricing strategy answers three independent questions: the base cost for the planned days, the late fee for overdue hours, and the mileage fee for extra distance. A damage fee is added on top, and if it exceeds 1000 the vehicle is routed to maintenance instead of back to the available pool. The base cost uses the planned days, and the <code>actualDays</code> argument is not used. The invoice just sums the four parts.</p>
          <ol>
            <li>Look up the reservation and its vehicle.</li>
            <li>Ask the pricing strategy for base, late, and mileage amounts.</li>
            <li>Release the vehicle from RENTED to maintenance if damage is severe, otherwise to available. If the vehicle is not RENTED (never picked up, or already returned) the return is rejected and no invoice is issued.</li>
            <li>Build an invoice from base, late, mileage, and damage, and drop the reservation.</li>
            <li>When repairs finish, <code>completeMaintenance(vehicleId)</code> moves the vehicle from maintenance back to available and notifies observers.</li>
          </ol>
          <p>Because each fee lives behind the strategy, adding a premium tier or a new fee type never touches the return workflow.</p>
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
            <li>Client calls <code>reserveVehicle(userId, SUV, plannedDays)</code>.</li>
            <li>The service finds the first available SUV, atomically moves it from AVAILABLE to RESERVED, fires a low-availability alert when fewer than two remain, and returns a reservation.</li>
            <li>On pickup, <code>pickupVehicle</code> moves the vehicle from <code>RESERVED</code> to <code>RENTED</code>.</li>
            <li>Upon vehicle dropoff, calculate:
              <ol type="a">
                <li>The base cost from the strategy&rsquo;s daily rate and the planned days.</li>
                <li>The mileage fee for extra miles and the late fee for overdue hours.</li>
                <li>The damage fee, then issue the final invoice and drop the reservation.</li>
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
            Many customers may try to book, pick up and return the same vehicle at once.
          </p>
          <ul>
            <li><strong>Atomic vehicle status</strong>: In Java, <code>Vehicle.status</code> is an <code>AtomicReference</code> and <code>reserve</code>, <code>rent</code> and <code>release</code> are compare-and-set calls, so only one thread wins each transition. Python does the same with a per-vehicle <code>Lock</code>.</li>
            <li><strong>Service lock for reservation</strong>: <code>reserveVehicle</code> holds <code>systemLock</code> across the scan, the claim, the alert check and the reservation insert, so two requests cannot both pick the same candidate or both see a stale low-availability count. Pickup and return are lock-free and rely on the atomic transitions.</li>
            <li><strong>Concurrent collections</strong>: Java keeps the fleet and reservations in <code>ConcurrentHashMap</code> and observers in a <code>CopyOnWriteArrayList</code>. Python uses plain dicts and TypeScript is single-threaded.</li>
            <li><strong>Known limitation</strong>: Two concurrent returns of one reservation cannot both succeed because <code>release</code> only works from RENTED, but the reservation entry is removed afterwards and not atomically with that step.</li>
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
          <p>Clean reference designs demonstrating atomic reservations and strategy-driven return billing in Java, TypeScript, and Python.</p>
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
          <p>A rental system is an inventory-and-reservation marketplace with swappable pricing and fleet alerts, so it shares its backbone with other booking and inventory designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/16-hotel-booking" className="content-internal-link">Hotel Booking</Link> is the closest cousin, reserving time-bound inventory under contention.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/24-inventory-management" className="content-internal-link">Inventory Management</Link> shares the reserve-and-release stock mechanics.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/06-movie-booking-bms" className="content-internal-link">Movie Booking (BookMyShow)</Link> is another atomic-reservation marketplace with concurrent demand.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> encapsulates per-category pricing rules.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/state" className="content-internal-link">State</Link> governs the vehicle lifecycle transitions.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> streams fleet status and availability alerts.</li>
          </ul>
        </div>
      ),
    },
  ],
};
