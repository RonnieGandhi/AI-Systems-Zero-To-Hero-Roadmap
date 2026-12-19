import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Parking Lot";
export const summary = "Design a multi-floor parking lot that supports entry/exit gates, spot allocation by vehicle type, ticket generation, fee calculation, and pluggable payment processing.";
export const category = "Utility";
export const difficulty = 2;
export const keyFocus = "Inheritance, Enums, Strategy Pattern";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

enum VehicleType { MOTORCYCLE, CAR, TRUCK }
enum SpotType { MOTORCYCLE, COMPACT, LARGE }

abstract class Vehicle {
    private final String licensePlate;
    private final VehicleType type;

    protected Vehicle(String licensePlate, VehicleType type) {
        this.licensePlate = licensePlate;
        this.type = type;
    }
    public String getLicensePlate() { return licensePlate; }
    public VehicleType getType() { return type; }
}

class Motorcycle extends Vehicle {
    public Motorcycle(String licensePlate) { super(licensePlate, VehicleType.MOTORCYCLE); }
}

class Car extends Vehicle {
    public Car(String licensePlate) { super(licensePlate, VehicleType.CAR); }
}

class Truck extends Vehicle {
    public Truck(String licensePlate) { super(licensePlate, VehicleType.TRUCK); }
}

class ParkingSpot {
    private final String id;
    private final SpotType type;
    private Vehicle currentVehicle;
    private boolean isFree = true;

    public ParkingSpot(String id, SpotType type) {
        this.id = id;
        this.type = type;
    }

    public synchronized boolean isAvailable() { return isFree; }

    public synchronized boolean reserve(Vehicle vehicle) {
        if (!isFree) return false;
        this.currentVehicle = vehicle;
        this.isFree = false;
        return true;
    }

    public synchronized void release() {
        this.currentVehicle = null;
        this.isFree = true;
    }

    public String getId() { return id; }
    public SpotType getType() { return type; }
    public Vehicle getCurrentVehicle() { return currentVehicle; }
}

class ParkingFloor {
    private final String name;
    private final List<ParkingSpot> spots = new CopyOnWriteArrayList<>();

    public ParkingFloor(String name) {
        this.name = name;
    }

    public void addSpot(ParkingSpot spot) {
        spots.add(spot);
    }

    public List<ParkingSpot> getSpots() { return spots; }
    public String getName() { return name; }
}

interface PricingStrategy {
    double calculateFee(long durationMs);
}

class HourlyPricing implements PricingStrategy {
    private final double hourlyRate;
    public HourlyPricing(double rate) { this.hourlyRate = rate; }

    @Override
    public double calculateFee(long durationMs) {
        double hours = Math.ceil(durationMs / 3600000.0);
        return Math.max(1.0, hours) * hourlyRate;
    }
}

// ─── ABSTRACT FACTORY (SPOT + PRICING FAMILY PER VEHICLE CATEGORY) ───────────
interface VehicleFamilyFactory {
    SpotType spotType();
    ParkingSpot createSpot(String id);
    PricingStrategy createPricing();
}

class MotorcycleFamilyFactory implements VehicleFamilyFactory {
    public SpotType spotType() { return SpotType.MOTORCYCLE; }
    public ParkingSpot createSpot(String id) { return new ParkingSpot(id, SpotType.MOTORCYCLE); }
    public PricingStrategy createPricing() { return new HourlyPricing(2.0); }
}

class CarFamilyFactory implements VehicleFamilyFactory {
    public SpotType spotType() { return SpotType.COMPACT; }
    public ParkingSpot createSpot(String id) { return new ParkingSpot(id, SpotType.COMPACT); }
    public PricingStrategy createPricing() { return new HourlyPricing(5.0); }
}

class TruckFamilyFactory implements VehicleFamilyFactory {
    public SpotType spotType() { return SpotType.LARGE; }
    public ParkingSpot createSpot(String id) { return new ParkingSpot(id, SpotType.LARGE); }
    public PricingStrategy createPricing() { return new HourlyPricing(12.0); }
}

class Ticket {
    private static final AtomicInteger counter = new AtomicInteger(1);
    private final String ticketId;
    private final Vehicle vehicle;
    private final ParkingSpot spot;
    private final long entryTime;
    private long exitTime;
    private double fee;
    private boolean isPaid;

    public Ticket(Vehicle vehicle, ParkingSpot spot) {
        this.ticketId = "TKT-" + counter.getAndIncrement();
        this.vehicle = vehicle;
        this.spot = spot;
        this.entryTime = System.currentTimeMillis();
    }

    public String getTicketId() { return ticketId; }
    public Vehicle getVehicle() { return vehicle; }
    public ParkingSpot getSpot() { return spot; }
    public long getEntryTime() { return entryTime; }
    public long getExitTime() { return exitTime; }
    public void setExitTime(long exitTime) { this.exitTime = exitTime; }
    public double getFee() { return fee; }
    public void setFee(double fee) { this.fee = fee; }
    public boolean isPaid() { return isPaid; }
    public void pay() { this.isPaid = true; }
}

enum PaymentType { CASH, CARD, UPI }

abstract class Payment {
    private final String transactionId;
    protected double amount;

    protected Payment(double amount) {
        this.transactionId = "TXN-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        this.amount = amount;
    }

    public abstract boolean process();
    public String getTransactionId() { return transactionId; }
}

class CashPayment extends Payment {
    public CashPayment(double amount) { super(amount); }
    @Override
    public boolean process() {
        System.out.printf("[Cash] Processed payment of $%.2f via transaction: %s\\n", amount, getTransactionId());
        return true;
    }
}

class CardPayment extends Payment {
    public CardPayment(double amount) { super(amount); }
    @Override
    public boolean process() {
        System.out.printf("[Card] Processed payment of $%.2f via transaction: %s\\n", amount, getTransactionId());
        return true;
    }
}

class UPIPayment extends Payment {
    public UPIPayment(double amount) { super(amount); }
    @Override
    public boolean process() {
        System.out.printf("[UPI] Processed payment of $%.2f via transaction: %s\\n", amount, getTransactionId());
        return true;
    }
}

class PaymentFactory {
    public static Payment createPayment(PaymentType type, double amount) {
        switch (type) {
            case CASH: return new CashPayment(amount);
            case CARD: return new CardPayment(amount);
            case UPI: return new UPIPayment(amount);
            default: throw new IllegalArgumentException("Unknown payment type: " + type);
        }
    }
}

class ParkingLot {
    private static volatile ParkingLot instance;
    private final String name;
    private final List<ParkingFloor> floors = new CopyOnWriteArrayList<>();
    private final ConcurrentHashMap<String, Ticket> activeTickets = new ConcurrentHashMap<>();
    private PricingStrategy pricingStrategy = new HourlyPricing(5.0); // fallback when a spot type has no family
    private final ConcurrentHashMap<SpotType, PricingStrategy> pricingBySpotType = new ConcurrentHashMap<>();

    private ParkingLot(String name) {
        this.name = name;
    }

    public static ParkingLot getInstance(String name) {
        if (instance == null) {
            synchronized (ParkingLot.class) {
                if (instance == null) {
                    instance = new ParkingLot(name);
                }
            }
        }
        return instance;
    }

    public void addFloor(ParkingFloor floor) {
        floors.add(floor);
    }

    public void setPricingStrategy(PricingStrategy strategy) {
        this.pricingStrategy = strategy;
    }

    // Builds a spot and registers its matching pricing from one family, so the two cannot mismatch.
    public ParkingSpot provisionSpot(ParkingFloor floor, String id, VehicleFamilyFactory family) {
        ParkingSpot spot = family.createSpot(id);
        floor.addSpot(spot);
        pricingBySpotType.putIfAbsent(family.spotType(), family.createPricing());
        return spot;
    }

    private boolean isSpotCompatible(VehicleType vehicleType, SpotType spotType) {
        switch (vehicleType) {
            case MOTORCYCLE: return spotType == SpotType.MOTORCYCLE || spotType == SpotType.COMPACT || spotType == SpotType.LARGE;
            case CAR: return spotType == SpotType.COMPACT || spotType == SpotType.LARGE;
            case TRUCK: return spotType == SpotType.LARGE;
            default: return false;
        }
    }

    public synchronized Ticket parkVehicle(Vehicle vehicle) {
        for (ParkingFloor floor : floors) {
            for (ParkingSpot spot : floor.getSpots()) {
                if (spot.isAvailable() && isSpotCompatible(vehicle.getType(), spot.getType())) {
                    if (spot.reserve(vehicle)) {
                        Ticket ticket = new Ticket(vehicle, spot);
                        activeTickets.put(ticket.getTicketId(), ticket);
                        System.out.printf("[ParkingSuccess] %s (%s) parked at spot %s on floor %s. Ticket: %s\\n",
                                vehicle.getType(), vehicle.getLicensePlate(), spot.getId(), floor.getName(), ticket.getTicketId());
                        return ticket;
                    }
                }
            }
        }
        System.out.printf("[ParkingFailed] No compatible spot available for %s (%s)\\n", vehicle.getType(), vehicle.getLicensePlate());
        return null;
    }

    public synchronized boolean checkoutVehicle(String ticketId, PaymentType paymentType) {
        Ticket ticket = activeTickets.get(ticketId);
        if (ticket == null) {
            System.out.println("[CheckoutError] Ticket ID " + ticketId + " not found.");
            return false;
        }

        ticket.setExitTime(System.currentTimeMillis() + 7200000); // Mocks 2 hours parking
        long duration = ticket.getExitTime() - ticket.getEntryTime();
        double fee = pricingBySpotType.getOrDefault(ticket.getSpot().getType(), pricingStrategy).calculateFee(duration);
        ticket.setFee(fee);

        Payment payment = PaymentFactory.createPayment(paymentType, fee);
        if (payment.process()) {
            ticket.pay();
            ticket.getSpot().release();
            activeTickets.remove(ticketId);
            System.out.printf("[CheckoutSuccess] Ticket %s resolved. Fee: $%.2f. Spot %s is vacant.\\n",
                    ticketId, fee, ticket.getSpot().getId());
            return true;
        }
        return false;
    }
}

public class Main {
    public static void main(String[] args) {
        ParkingLot lot = ParkingLot.getInstance("Grand Arena");
        ParkingFloor f1 = new ParkingFloor("Floor 1");
        lot.provisionSpot(f1, "F1-M1", new MotorcycleFamilyFactory());
        lot.provisionSpot(f1, "F1-C1", new CarFamilyFactory());
        lot.provisionSpot(f1, "F1-L1", new TruckFamilyFactory());
        lot.addFloor(f1);

        Vehicle car1 = new Car("KA-01-AB-1234");
        Vehicle moto1 = new Motorcycle("KA-01-XYZ-567");

        Ticket t1 = lot.parkVehicle(car1);
        Ticket t2 = lot.parkVehicle(moto1);

        lot.checkoutVehicle(t1.getTicketId(), PaymentType.UPI);
        lot.checkoutVehicle(t2.getTicketId(), PaymentType.CARD);
        // Fees differ because each spot type was provisioned with its own family pricing ($5/h car, $2/h motorcycle).
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum VehicleType { MOTORCYCLE, CAR, TRUCK }
export enum SpotType { MOTORCYCLE, COMPACT, LARGE }

export abstract class Vehicle {
  constructor(public readonly licensePlate: string, public readonly type: VehicleType) {}
}

export class Motorcycle extends Vehicle {
  constructor(licensePlate: string) {
    super(licensePlate, VehicleType.MOTORCYCLE);
  }
}

export class Car extends Vehicle {
  constructor(licensePlate: string) {
    super(licensePlate, VehicleType.CAR);
  }
}

export class Truck extends Vehicle {
  constructor(licensePlate: string) {
    super(licensePlate, VehicleType.TRUCK);
  }
}

export class ParkingSpot {
  private isFree = true;
  private currentVehicle: Vehicle | null = null;

  constructor(public readonly id: string, public readonly type: SpotType) {}

  public isAvailable(): boolean {
    return this.isFree;
  }

  public reserve(vehicle: Vehicle): boolean {
    if (!this.isFree) return false;
    this.currentVehicle = vehicle;
    this.isFree = false;
    return true;
  }

  public release(): void {
    this.currentVehicle = null;
    this.isFree = true;
  }

  public getCurrentVehicle(): Vehicle | null {
    return this.currentVehicle;
  }
}

export class ParkingFloor {
  private readonly spots: ParkingSpot[] = [];

  constructor(public readonly name: string) {}

  public addSpot(spot: ParkingSpot): void {
    this.spots.push(spot);
  }

  public getSpots(): ParkingSpot[] {
    return this.spots;
  }
}

export interface PricingStrategy {
  calculateFee(durationMs: number): number;
}

export class HourlyPricing implements PricingStrategy {
  constructor(private readonly hourlyRate: number) {}

  calculateFee(durationMs: number): number {
    const hours = Math.ceil(durationMs / 3600000);
    return Math.max(1, hours) * this.hourlyRate;
  }
}

// ─── ABSTRACT FACTORY (SPOT + PRICING FAMILY PER VEHICLE CATEGORY) ───────────
export interface VehicleFamilyFactory {
  spotType(): SpotType;
  createSpot(id: string): ParkingSpot;
  createPricing(): PricingStrategy;
}

export class MotorcycleFamilyFactory implements VehicleFamilyFactory {
  spotType(): SpotType { return SpotType.MOTORCYCLE; }
  createSpot(id: string): ParkingSpot { return new ParkingSpot(id, SpotType.MOTORCYCLE); }
  createPricing(): PricingStrategy { return new HourlyPricing(2.0); }
}

export class CarFamilyFactory implements VehicleFamilyFactory {
  spotType(): SpotType { return SpotType.COMPACT; }
  createSpot(id: string): ParkingSpot { return new ParkingSpot(id, SpotType.COMPACT); }
  createPricing(): PricingStrategy { return new HourlyPricing(5.0); }
}

export class TruckFamilyFactory implements VehicleFamilyFactory {
  spotType(): SpotType { return SpotType.LARGE; }
  createSpot(id: string): ParkingSpot { return new ParkingSpot(id, SpotType.LARGE); }
  createPricing(): PricingStrategy { return new HourlyPricing(12.0); }
}

export class Ticket {
  private static counter = 0;
  public readonly ticketId: string;
  public readonly entryTime: number;
  public exitTime?: number;
  public fee?: number;
  public isPaid = false;

  constructor(public readonly vehicle: Vehicle, public readonly spot: ParkingSpot) {
    Ticket.counter++;
    this.ticketId = \`TKT-\${Ticket.counter}\`;
    this.entryTime = Date.now();
  }

  public pay(): void {
    this.isPaid = true;
  }
}

export enum PaymentType { CASH, CARD, UPI }

export abstract class Payment {
  public readonly transactionId: string;

  constructor(public readonly amount: number) {
    this.transactionId = \`TXN-\${Math.random().toString(36).substring(2, 10).toUpperCase()}\`;
  }

  public abstract process(): boolean;
}

export class CashPayment extends Payment {
  public process(): boolean {
    console.log(\`[Cash] Processed payment of \$\${this.amount.toFixed(2)} via transaction \${this.transactionId}\`);
    return true;
  }
}

export class CardPayment extends Payment {
  public process(): boolean {
    console.log(\`[Card] Processed payment of \$\${this.amount.toFixed(2)} via transaction \${this.transactionId}\`);
    return true;
  }
}

export class UPIPayment extends Payment {
  public process(): boolean {
    console.log(\`[UPI] Processed payment of \$\${this.amount.toFixed(2)} via transaction \${this.transactionId}\`);
    return true;
  }
}

export class PaymentFactory {
  public static createPayment(type: PaymentType, amount: number): Payment {
    switch (type) {
      case PaymentType.CASH: return new CashPayment(amount);
      case PaymentType.CARD: return new CardPayment(amount);
      case PaymentType.UPI: return new UPIPayment(amount);
      default: throw new Error("Unknown payment type");
    }
  }
}

export class ParkingLot {
  private static instance: ParkingLot | null = null;
  private readonly floors: ParkingFloor[] = [];
  private readonly activeTickets = new Map<string, Ticket>();
  private pricingStrategy: PricingStrategy = new HourlyPricing(5.0); // fallback when a spot type has no family
  private readonly pricingBySpotType = new Map<SpotType, PricingStrategy>();

  private constructor(public readonly name: string) {}

  public static getInstance(name: string): ParkingLot {
    if (!ParkingLot.instance) {
      ParkingLot.instance = new ParkingLot(name);
    }
    return ParkingLot.instance;
  }

  public addFloor(floor: ParkingFloor): void {
    this.floors.push(floor);
  }

  public setPricingStrategy(strategy: PricingStrategy): void {
    this.pricingStrategy = strategy;
  }

  // Builds a spot and registers its matching pricing from one family, so the two cannot mismatch.
  public provisionSpot(floor: ParkingFloor, id: string, family: VehicleFamilyFactory): ParkingSpot {
    const spot = family.createSpot(id);
    floor.addSpot(spot);
    if (!this.pricingBySpotType.has(family.spotType())) {
      this.pricingBySpotType.set(family.spotType(), family.createPricing());
    }
    return spot;
  }

  private isSpotCompatible(vehicleType: VehicleType, spotType: SpotType): boolean {
    switch (vehicleType) {
      case VehicleType.MOTORCYCLE:
        return spotType === SpotType.MOTORCYCLE || spotType === SpotType.COMPACT || spotType === SpotType.LARGE;
      case VehicleType.CAR:
        return spotType === SpotType.COMPACT || spotType === SpotType.LARGE;
      case VehicleType.TRUCK:
        return spotType === SpotType.LARGE;
      default:
        return false;
    }
  }

  public parkVehicle(vehicle: Vehicle): Ticket | null {
    for (const floor of this.floors) {
      for (const spot of floor.getSpots()) {
        if (spot.isAvailable() && this.isSpotCompatible(vehicle.type, spot.type)) {
          if (spot.reserve(vehicle)) {
            const ticket = new Ticket(vehicle, spot);
            this.activeTickets.set(ticket.ticketId, ticket);
            console.log(\`[ParkingSuccess] \${VehicleType[vehicle.type]} (\${vehicle.licensePlate}) parked at spot \${spot.id} on \${floor.name}. Ticket: \${ticket.ticketId}\`);
            return ticket;
          }
        }
      }
    }
    console.log(\`[ParkingFailed] No compatible spot available for \${VehicleType[vehicle.type]} (\${vehicle.licensePlate})\`);
    return null;
  }

  public checkoutVehicle(ticketId: string, paymentType: PaymentType): boolean {
    const ticket = this.activeTickets.get(ticketId);
    if (!ticket) {
      console.log(\`[CheckoutError] Ticket ID \${ticketId} not found.\`);
      return false;
    }

    ticket.exitTime = Date.now() + 7200000;
    const duration = ticket.exitTime - ticket.entryTime;
    const fee = (this.pricingBySpotType.get(ticket.spot.type) ?? this.pricingStrategy).calculateFee(duration);
    ticket.fee = fee;

    const payment = PaymentFactory.createPayment(paymentType, fee);
    if (payment.process()) {
      ticket.pay();
      ticket.spot.release();
      this.activeTickets.delete(ticketId);
      console.log(\`[CheckoutSuccess] Ticket \${ticketId} resolved. Fee: \$\${fee.toFixed(2)}. Spot \${ticket.spot.id} is now vacant.\`);
      return true;
    }
    return false;
  }
}

function runDriver() {
  const lot = ParkingLot.getInstance("Grand Plaza ParkingLot");
  const floor1 = new ParkingFloor("Floor 1");
  lot.provisionSpot(floor1, "F1-M1", new MotorcycleFamilyFactory());
  lot.provisionSpot(floor1, "F1-C1", new CarFamilyFactory());
  lot.provisionSpot(floor1, "F1-L1", new TruckFamilyFactory());
  lot.addFloor(floor1);

  const car1 = new Car("KA-01-AB-1234");
  const ticket = lot.parkVehicle(car1);
  if (ticket) {
    lot.checkoutVehicle(ticket.ticketId, PaymentType.UPI);
  }
  const moto = lot.parkVehicle(new Motorcycle("KA-01-XYZ-567"));
  if (moto) {
    // Motorcycle spot was provisioned with its own family pricing ($2/h), so this fee differs from the car's.
    lot.checkoutVehicle(moto.ticketId, PaymentType.CARD);
  }
}
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
from enum import Enum
from abc import ABC, abstractmethod
import math
import time
import uuid
from threading import Lock

class VehicleType(Enum):
    MOTORCYCLE = 1
    CAR = 2
    TRUCK = 3

class SpotType(Enum):
    MOTORCYCLE = 1
    COMPACT = 2
    LARGE = 3

class Vehicle(ABC):
    def __init__(self, license_plate: str, vehicle_type: VehicleType):
        self.license_plate = license_plate
        self.type = vehicle_type

class Motorcycle(Vehicle):
    def __init__(self, license_plate: str):
        super().__init__(license_plate, VehicleType.MOTORCYCLE)

class Car(Vehicle):
    def __init__(self, license_plate: str):
        super().__init__(license_plate, VehicleType.CAR)

class Truck(Vehicle):
    def __init__(self, license_plate: str):
        super().__init__(license_plate, VehicleType.TRUCK)

class ParkingSpot:
    def __init__(self, spot_id: str, spot_type: SpotType):
        self.id = spot_id
        self.type = spot_type
        self.is_free = True
        self.current_vehicle = None
        self._lock = Lock()

    def is_available(self) -> bool:
        with self._lock:
            return self.is_free

    def reserve(self, vehicle: Vehicle) -> bool:
        with self._lock:
            if not self.is_free:
                return False
            self.current_vehicle = vehicle
            self.is_free = False
            return True

    def release(self):
        with self._lock:
            self.current_vehicle = None
            self.is_free = True

class ParkingFloor:
    def __init__(self, name: str):
        self.name = name
        self.spots = []

    def add_spot(self, spot: ParkingSpot):
        self.spots.append(spot)

class PricingStrategy(ABC):
    @abstractmethod
    def calculate_fee(self, duration_ms: int) -> float:
        pass

class HourlyPricing(PricingStrategy):
    def __init__(self, hourly_rate: float):
        self.hourly_rate = hourly_rate

    def calculate_fee(self, duration_ms: int) -> float:
        hours = math.ceil(duration_ms / 3600000.0)
        return max(1.0, hours) * self.hourly_rate

# ─── ABSTRACT FACTORY (SPOT + PRICING FAMILY PER VEHICLE CATEGORY) ────────────
class VehicleFamilyFactory(ABC):
    @abstractmethod
    def spot_type(self) -> SpotType: pass

    @abstractmethod
    def create_spot(self, spot_id: str) -> ParkingSpot: pass

    @abstractmethod
    def create_pricing(self) -> PricingStrategy: pass

class MotorcycleFamilyFactory(VehicleFamilyFactory):
    def spot_type(self) -> SpotType: return SpotType.MOTORCYCLE
    def create_spot(self, spot_id: str) -> ParkingSpot: return ParkingSpot(spot_id, SpotType.MOTORCYCLE)
    def create_pricing(self) -> PricingStrategy: return HourlyPricing(2.0)

class CarFamilyFactory(VehicleFamilyFactory):
    def spot_type(self) -> SpotType: return SpotType.COMPACT
    def create_spot(self, spot_id: str) -> ParkingSpot: return ParkingSpot(spot_id, SpotType.COMPACT)
    def create_pricing(self) -> PricingStrategy: return HourlyPricing(5.0)

class TruckFamilyFactory(VehicleFamilyFactory):
    def spot_type(self) -> SpotType: return SpotType.LARGE
    def create_spot(self, spot_id: str) -> ParkingSpot: return ParkingSpot(spot_id, SpotType.LARGE)
    def create_pricing(self) -> PricingStrategy: return HourlyPricing(12.0)

class Ticket:
    _counter = 0
    _counter_lock = Lock()

    def __init__(self, vehicle: Vehicle, spot: ParkingSpot):
        with Ticket._counter_lock:
            Ticket._counter += 1
            self.ticket_id = f"TKT-{Ticket._counter}"
        self.vehicle = vehicle
        self.spot = spot
        self.entry_time = int(time.time() * 1000)
        self.exit_time = None
        self.fee = 0.0
        self.is_paid = False

    def pay(self):
        self.is_paid = True

class PaymentType(Enum):
    CASH = 1
    CARD = 2
    UPI = 3

class Payment(ABC):
    def __init__(self, amount: float):
        self.transaction_id = f"TXN-{uuid.uuid4().hex[:8].upper()}"
        self.amount = amount

    @abstractmethod
    def process(self) -> bool:
        pass

class CashPayment(Payment):
    def process(self) -> bool:
        print(f"[Cash] Processed payment of \${self.amount:.2f} via transaction {self.transaction_id}")
        return True

class CardPayment(Payment):
    def process(self) -> bool:
        print(f"[Card] Processed payment of \${self.amount:.2f} via transaction {self.transaction_id}")
        return True

class UPIPayment(Payment):
    def process(self) -> bool:
        print(f"[UPI] Processed payment of \${self.amount:.2f} via transaction {self.transaction_id}")
        return True

class PaymentFactory:
    @staticmethod
    def create_payment(payment_type: PaymentType, amount: float) -> Payment:
        if payment_type == PaymentType.CASH:
            return CashPayment(amount)
        elif payment_type == PaymentType.CARD:
            return CardPayment(amount)
        elif payment_type == PaymentType.UPI:
            return UPIPayment(amount)
        else:
            raise ValueError("Unknown payment type")

class ParkingLot:
    _instance = None
    _lock = Lock()

    def __new__(cls, name: str):
        with cls._lock:
            if cls._instance is None:
                cls._instance = super(ParkingLot, cls).__new__(cls)
                cls._instance.name = name
                cls._instance.floors = []
                cls._instance.active_tickets = {}
                cls._instance.pricing_strategy = HourlyPricing(5.0)  # fallback when a spot type has no family
                cls._instance.pricing_by_spot_type = {}
            return cls._instance

    @classmethod
    def get_instance(cls, name: str = "Default"):
        return cls(name)

    def add_floor(self, floor: ParkingFloor):
        self.floors.append(floor)

    def set_pricing_strategy(self, strategy: PricingStrategy):
        self.pricing_strategy = strategy

    # Builds a spot and registers its matching pricing from one family, so the two cannot mismatch.
    def provision_spot(self, floor: ParkingFloor, spot_id: str, family: VehicleFamilyFactory) -> ParkingSpot:
        spot = family.create_spot(spot_id)
        floor.add_spot(spot)
        if family.spot_type() not in self.pricing_by_spot_type:
            self.pricing_by_spot_type[family.spot_type()] = family.create_pricing()
        return spot

    def _is_spot_compatible(self, vehicle_type: VehicleType, spot_type: SpotType) -> bool:
        if vehicle_type == VehicleType.MOTORCYCLE:
            return spot_type in [SpotType.MOTORCYCLE, SpotType.COMPACT, SpotType.LARGE]
        elif vehicle_type == VehicleType.CAR:
            return spot_type in [SpotType.COMPACT, SpotType.LARGE]
        elif vehicle_type == VehicleType.TRUCK:
            return spot_type == SpotType.LARGE
        return False

    def park_vehicle(self, vehicle: Vehicle) -> Ticket:
        for floor in self.floors:
            for spot in floor.spots:
                if spot.is_available() and self._is_spot_compatible(vehicle.type, spot.type):
                    if spot.reserve(vehicle):
                        ticket = Ticket(vehicle, spot)
                        self.active_tickets[ticket.ticket_id] = ticket
                        print(f"[ParkingSuccess] {vehicle.type.name} ({vehicle.license_plate}) parked at spot {spot.id} on floor {floor.name}. Ticket: {ticket.ticket_id}")
                        return ticket
        print(f"[ParkingFailed] No compatible spot available for {vehicle.type.name} ({vehicle.license_plate})")
        return None

    def checkout_vehicle(self, ticket_id: str, payment_type: PaymentType) -> bool:
        ticket = self.active_tickets.get(ticket_id)
        if not ticket:
            print(f"[CheckoutError] Ticket ID {ticket_id} not found.")
            return False

        ticket.exit_time = int(time.time() * 1000) + 7200000
        duration = ticket.exit_time - ticket.entry_time
        pricing = self.pricing_by_spot_type.get(ticket.spot.type, self.pricing_strategy)
        fee = pricing.calculate_fee(duration)
        ticket.fee = fee

        payment = PaymentFactory.create_payment(payment_type, fee)
        if payment.process():
            ticket.pay()
            ticket.spot.release()
            del self.active_tickets[ticket_id]
            print(f"[CheckoutSuccess] Ticket {ticket_id} resolved. Fee: \${fee:.2f}. Spot {ticket.spot.id} is now vacant.")
            return True
        return False

if __name__ == "__main__":
    lot = ParkingLot.get_instance("Grand Arena")
    f1 = ParkingFloor("Floor 1")
    lot.provision_spot(f1, "F1-M1", MotorcycleFamilyFactory())
    lot.provision_spot(f1, "F1-C1", CarFamilyFactory())
    lot.add_floor(f1)
    car = Car("KA-05-MM-9999")
    tkt = lot.park_vehicle(car)
    if tkt:
        lot.checkout_vehicle(tkt.ticket_id, PaymentType.UPI)
    moto_ticket = lot.park_vehicle(Motorcycle("KA-01-XYZ-567"))
    if moto_ticket:
        # Motorcycle spot was provisioned with its own family pricing ($2/h), so this fee differs from the car's.
        lot.checkout_vehicle(moto_ticket.ticket_id, PaymentType.CARD)
`;

export const content: ProblemContent = {
  slug: "01-parking-lot",
  quickCard: {
    kind: "lld",
    entities: [
      "ParkingLot",
      "ParkingFloor",
      "ParkingSpot",
      "Vehicle",
      "Ticket",
      "PricingStrategy",
      "PaymentFactory",
      "VehicleFamilyFactory",
    ],
    patterns: [
      { pattern: "Strategy", where: "`HourlyPricing` implements `PricingStrategy` and calculates the fee when the vehicle leaves." },
      { pattern: "Singleton", where: "One `ParkingLot` instance shares the parking state across all gates." },
      { pattern: "Factory", where: "`PaymentFactory` creates the correct payment handler for Cash, Card, or UPI." },
      { pattern: "Abstract Factory", where: "`VehicleFamilyFactory` creates a compatible spot and pricing rule for each vehicle type." },
    ],
    keyIdea: "Each spot type has a queue of free spots. Allocation takes the next spot without scanning the floors. Pricing and payment are separate interfaces, so new rules do not change the main service.",
    hazard: "Two gates may try to reserve the last spot. `ParkingSpot.reserve()` checks availability and reserves the spot in one synchronized block, so only one gate succeeds.",
    extensions: [
      "Use a distance-ordered heap instead of a queue to assign the closest spot to an entry gate.",
      "Add EV charging spots as a new spot type with its own vehicle compatibility rule.",
      "Support time-based prices with another `PricingStrategy` implementation.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "The lot adds EV charging spots. Which classes do you touch and what can go wrong?",
        answer: "Add EV to SpotType, write an EvFamilyFactory that implements VehicleFamilyFactory with its own HourlyPricing rate, and add an EV case for cars in isSpotCompatible. ParkingLot.provisionSpot, parkVehicle and checkoutVehicle stay unchanged. The failure mode is a forgotten compatibility entry, because the EV spots would exist but never be allocated. If nobody provisions through the new family, checkout also silently falls back to the default 5.0 pricingStrategy.",
        level: "senior",
      },
      {
        question: "Two gates race for the last spot. What actually protects you in this code?",
        answer: "Two guards exist. parkVehicle is synchronized on the ParkingLot, so the whole scan and reserve step runs one gate at a time. ParkingSpot.reserve is also synchronized and checks isFree and flips it in one block, which protects any caller that bypasses the lot. The cost is that the coarse lot lock also serializes checkoutVehicle, so a slow payment at an exit gate blocks every entry gate.",
        level: "senior",
      },
      {
        question: "How would you test the fee for a two hour stay without waiting two hours?",
        answer: "Today Ticket reads System.currentTimeMillis and checkoutVehicle adds a fixed 7200000 ms, so the duration is mocked but not injectable. Two seams help. Call HourlyPricing.calculateFee directly with boundary values like 3600001 ms and expect two billed hours. For the lookup, provision a spot through a fake VehicleFamilyFactory whose createPricing returns a stub PricingStrategy, then assert checkoutVehicle used it. A Clock passed into Ticket would remove the fixed offset.",
        level: "senior",
      },
      {
        question: "Payment fails at the exit gate. What state is the lot left in, and what about retries?",
        answer: "When payment.process returns false, checkoutVehicle returns false before pay, release and the activeTickets remove, so the spot stays occupied and the ticket stays retryable. exitTime and fee are simply recomputed on the next attempt. The danger is a gateway that charged but timed out, because every retry builds a new Payment with a new transactionId. Real payments need an idempotency key derived from the ticketId.",
        level: "senior",
      },
      {
        question: "Fees depend on the spot, not the vehicle. Is that a problem?",
        answer: "checkoutVehicle looks up pricingBySpotType using ticket.getSpot().getType(), so a motorcycle parked in a COMPACT spot pays the car rate of 5.0. That is correct if the business bills occupied space, but surprising if it bills the vehicle. To bill by vehicle, key the map by VehicleType and have the family expose it. Also provisionSpot uses putIfAbsent, so a second family for the same SpotType with a different rate is silently ignored.",
        level: "staff",
      },
      {
        question: "The lot runs on three gate servers. What breaks first?",
        answer: "The Singleton and the activeTickets map live in one process, so each server would own a separate ParkingLot and double book the same spot. Ticket ids from the static AtomicInteger would also collide, since each process starts at TKT-1. Move spot state to a shared store where ParkingSpot.reserve becomes a conditional update, and take ids from a shared sequence. The cost is a network round trip on every entry, and the lot level lock no longer protects anything.",
        level: "staff",
      },
      {
        question: "Interviewer wants the nearest spot to each gate. How does the scan change and what does it cost?",
        answer: "Replace the nested loop in parkVehicle with one min-heap per SpotType per gate, keyed by walking distance, so allocation is O(log S). checkoutVehicle pushes the released spot back after ParkingSpot.release. Both operations must stay under the same lot lock, otherwise a spot can sit in two heaps or vanish from all of them. The cost is memory per gate and the risk that a stale heap entry points to a spot someone reserved directly.",
        level: "staff",
      },
    ],
  },
  title: "Parking Lot",
  order: 1,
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
              <li><strong>Multi-Floor Parking</strong>: The system should support multiple floors with diverse spot types (Motorcycle, Compact, Large).</li>
              <li><strong>Spot Allocation</strong>: Match incoming vehicles automatically to their correct spot type (e.g., Cars in Compact/Large, Trucks only in Large).</li>
              <li><strong>Ticket Management</strong>: Generate a unique, timestamped ticket at entry gates and collect it at exit gates.</li>
              <li><strong>Fee Calculation</strong>: Pluggable hourly or flat-rate dynamic pricing based on total parked duration.</li>
              <li><strong>Payment Processing</strong>: Support cards, cash, or mobile payments with mock verification logic.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Real Database Integration</strong>: All storage is managed in-memory (singleton orchestrators, local maps) to focus purely on object models.</li>
              <li><strong>No UI Layer</strong>: Interacted with via a simple programmatic test harness or terminal controller.</li>
              <li><strong>Simplified Hardware Integrations</strong>: Barrier arm gates, ticket printers, and display boards are represented by stateless interface mocks.</li>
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
          <p>The diagram below captures each class with its data members and public operations, plus the interfaces and relationships that bind them. Every method shown maps directly to a method in the code blueprint, so the model and the implementation stay in lockstep.</p>
          <AsciiDiagram diagram={`
Parking Lot  ·  UML Class Diagram
======================================================================================================

                                 ┌────────────────────────────────────┐
                                 │            «singleton»             │
                                 │             ParkingLot             │
                                 ├────────────────────────────────────┤
                                 │ - floors: List<ParkingFloor>       │
                                 │ - activeTickets: Map<id, Ticket>   │
                                 │ - pricingStrategy: PricingStrategy │
                                 │ - pricingBySpotType: Map           │
                                 ├────────────────────────────────────┤
                                 │ + parkVehicle(v): Ticket           │
                                 │ + checkoutVehicle(id, type): bool  │
                                 │ + provisionSpot(f, id, fam): Spot  │
                                 │ - isSpotCompatible(v, s): bool     │
                                 └─────────────────┬──────────────────┘
                                                   │
               ┌───────────────────────────────────┼───────────────────────────────────┐
               │ composition ◆                     │ uses                              │
               │                                   ▼                                   ▼
  ┌────────────▼─────────────┐        ┌──────────────────────────┐        ┌──────────────────────────┐
  │       ParkingFloor       │        │       «interface»        │        │        «factory»         │
  ├──────────────────────────┤        │     PricingStrategy      │        │      PaymentFactory      │
  │ - name: String           │        ├──────────────────────────┤        ├──────────────────────────┤
  │ - spots: List<Spot>      │        │ + calculateFee(ms):double│        │ + createPayment(t, amt): │
  ├──────────────────────────┤        └────────────△─────────────┘        │         Payment          │
  │ + addSpot(s): void       │                     ┊                      └────────────┬─────────────┘
  │ + getSpots(): List       │                     ┊                                   │
  └────────────┬─────────────┘          implements ┊                                   │
               │                                   ┊                           creates │
               │ composition ◆                     ┊                                   │
               │                                   ┊                                   │
  ┌────────────▼─────────────┐        ┌────────────┴─────────────┐        ┌────────────▼─────────────┐
  │       ParkingSpot        │        │      HourlyPricing       │        │        «abstract»        │
  ├──────────────────────────┤        ├──────────────────────────┤        │         Payment          │
  │ - type: SpotType         │        │ - hourlyRate: double     │        ├──────────────────────────┤
  │ - isFree: boolean        │        ├──────────────────────────┤        │ - amount: double         │
  ├──────────────────────────┤        │ + calculateFee(ms):double│        ├──────────────────────────┤
  │ + reserve(v): bool       │        └──────────────────────────┘        │ + process(): bool        │
  │      «synchronized»      │                                            └────────────△─────────────┘
  │ + release(): void        │                                                 extends │
  └────────────┬─────────────┘                                   CashPayment · CardPayment · UPIPayment
               │
               │ holds
               │
  ┌────────────▼─────────────┐ association   ┌──────────────────────────┐
  │        «abstract»        │◀──────────────│          Ticket          │
  │         Vehicle          │               ├──────────────────────────┤
  ├──────────────────────────┤               │ - ticketId: String       │
  │ - licensePlate: String   │               │ - vehicle, spot  (refs)  │
  │ - type: VehicleType      │               │ - entryTime/exitTime/fee │
  └────────────△─────────────┘               ├──────────────────────────┤
               │                             │ + pay(): void            │
       extends │                             └──────────────────────────┘
  Motorcycle · Car · Truck

  Abstract Factory: «interface» VehicleFamilyFactory { spotType(), createSpot(id), createPricing() }
     MotorcycleFamilyFactory -> MOTORCYCLE spot + HourlyPricing(2.0)
     CarFamilyFactory        -> COMPACT spot    + HourlyPricing(5.0)
     TruckFamilyFactory      -> LARGE spot      + HourlyPricing(12.0)
     ParkingLot.provisionSpot(floor, id, family) builds the spot, adds it to the floor and registers
     the family's pricing for that SpotType, so a spot and its fee rule always match.

  AHA (thread safety): ParkingSpot.reserve() reads isFree AND flips it inside ONE
  synchronized block, so two entry gates racing for the last free spot can never
  both win, which removes double-booking on the hot allocation path.

  Legend:   ◆── composition (owns lifecycle)    △── inheritance / implements
            ┊─▶ dependency (uses / creates)     ◀── association (references)
`} />
          <ul>
            <li><strong>Composition spine</strong>: <code>ParkingLot</code> owns many <code>ParkingFloor</code> objects, and each floor owns many <code>ParkingSpot</code> objects, so releasing the lot tears down the whole tree in one place.</li>
            <li><strong>Polymorphic spot matching</strong>: the <code>isSpotCompatible</code> compatibility matrix maps a <code>VehicleType</code> to the set of <code>SpotType</code> values it may occupy, which keeps allocation rules in one readable method rather than scattered conditionals.</li>
            <li><strong>Product families</strong>: each <code>VehicleFamilyFactory</code> creates a <code>ParkingSpot</code> and its <code>PricingStrategy</code> as one family, so a large spot can never be billed at the motorcycle rate.</li>
            <li><strong>Interface seams</strong>: <code>PricingStrategy</code> and the <code>Payment</code> hierarchy are the two extension points an interviewer usually probes, because new pricing rules and new payment rails plug in without touching the orchestrator.</li>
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
            <li><strong>Strategy Pattern (Fee Calculation)</strong>:
              Injecting a <code>PricingStrategy</code> interface into the billing engine allows easy adjustments without rewriting exit-gate ticket verification. The blueprint ships one implementation, <code>HourlyPricing</code>, configured with a different rate per family, and a flat rate or any other rule would be one more class.
            </li>
            <li><strong>Abstract Factory Pattern (Spot and Pricing Families)</strong>:
              <code>VehicleFamilyFactory</code> has <code>MotorcycleFamilyFactory</code>, <code>CarFamilyFactory</code> and <code>TruckFamilyFactory</code> implementations, and each creates a <code>ParkingSpot</code> of its own <code>SpotType</code> together with the <code>HourlyPricing</code> rate that belongs to it. <code>ParkingLot.provisionSpot</code> takes the family, adds the spot to a floor, and registers the pricing for that spot type, so checkout picks the fee rule from the spot that was used. See the <Link prefetch={false} href="/machine-coding/design-patterns/abstractfactory" className="content-internal-link">Abstract Factory</Link> page.
            </li>
            <li><strong>Singleton Pattern (ParkingLot)</strong>:
              Orchestrating state across distinct physical gates requires a single, concurrent source of truth (<code>ParkingLot</code>) to prevent overallocation or inconsistent occupancy counts.
            </li>
            <li><strong>Factory Pattern (Payment Processor)</strong>:
              Resolves dynamic payment modes (Cash, Card, UPI) through a factory at checkout, which keeps the checkout controller decoupled from every concrete payment class.
            </li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/openclosed" className="content-internal-link">Open Closed Principle (OCP)</Link> (Pricing Rules)</strong>:
              <code>ParkingLot</code> depends only on the <code>PricingStrategy</code> interface and accepts a new rule through <code>setPricingStrategy</code> as the fallback or through a new family, so a weekend surcharge or a seasonal rate adds a class and leaves the lot unchanged.
            </li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/liskovsubstitution" className="content-internal-link">Liskov Substitution Principle (LSP)</Link> (Vehicles and Payments)</strong>:
              <code>Motorcycle</code>, <code>Car</code> and <code>Truck</code> add nothing to <code>Vehicle</code>, and <code>CashPayment</code>, <code>CardPayment</code> and <code>UPIPayment</code> all honor <code>process()</code>, so checkout calls it without asking which payment it holds.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Spot Allocation",
      icon: "∑",
      content: (
        <div className="stack-md">
          <h3>Baseline: linear best-fit scan</h3>
          <p>
            The reference implementation walks floors and spots in order and parks the vehicle in the first compatible free spot it finds. This is simple, correct, and easy to reason about in an interview. The cost is <code>O(F × S)</code> per entry, where <code>F</code> is the number of floors and <code>S</code> the spots per floor, so a full lot scanned on every arrival becomes the bottleneck once traffic climbs.
          </p>
          <ol>
            <li>For each floor, scan its spots in order.</li>
            <li>Skip a spot when it is occupied or when its <code>SpotType</code> cannot hold the vehicle&rsquo;s <code>VehicleType</code>.</li>
            <li>On the first match, atomically reserve the spot, mint a <code>Ticket</code>, and return.</li>
            <li>When no floor yields a spot, reject entry and keep the gate closed.</li>
          </ol>
          <h3>Optimization: per-type free-spot index (the aha moment)</h3>
          <p>
            To make allocation <code>O(1)</code>, keep one queue of free spots per <code>SpotType</code> rather than rescanning the whole lot. Parking pops the head of the queue for a compatible type, and checkout pushes the released spot back. When a motorcycle can also use a compact or large spot, consult the queues in a preferred order so small vehicles do not starve large spots that trucks need. This keeps the hot path constant time while the compatibility rules stay in one place.
          </p>
          <p>
            If the interviewer asks for the nearest spot to an entry gate instead of any spot, swap each queue for a min-heap keyed by walking distance from that gate. Allocation stays <code>O(log S)</code> and the rest of the design is untouched, which is exactly why the free-spot index sits behind the same reserve and release methods.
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
          <h3>1. Vehicle Entry Workflow</h3>
          <ol>
            <li>Vehicle pulls up to Entry Gate and triggers sensor.</li>
            <li>The <code>ParkingLot</code> orchestrator is queried for an available spot matching the vehicle type.</li>
            <li>If spot is found:
              <ol type="a">
                <li>Spot is marked as occupied (atomically).</li>
                <li>A unique, concurrent-safe <code>Ticket</code> is created with the entry timestamp.</li>
                <li>Ticket is printed and the gate barrier is raised.</li>
              </ol>
            </li>
            <li>If no spots are free, the digital display shows &ldquo;FULL&rdquo; and barrier remains closed.</li>
          </ol>

          <h3>2. Vehicle Exit & Billing Workflow</h3>
          <ol>
            <li>Vehicle arrives at Exit Gate and scans <code>Ticket</code>.</li>
            <li>System calculates duration: <code>duration = currentTime - entryTime</code>.</li>
            <li>The <code>PricingStrategy</code> registered for the occupied spot&rsquo;s <code>SpotType</code> calculates total fees, falling back to the lot&rsquo;s default strategy for a spot type with no family.</li>
            <li>The user selects a payment method, and the <code>PaymentFactory</code> resolves the concrete processor before issuing a checkout transaction.</li>
            <li>Upon success, the associated <code>ParkingSpot</code> is released, gate barrier raises, and a receipt prints.</li>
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
            In highly concurrent scenarios (e.g., dozens of vehicles entering via multiple gates simultaneously competing for the last available spot), simple collections will suffer from race conditions resulting in <strong>double-booking</strong>.
          </p>
          <ul>
            <li><strong>Thread-Safe Spot Allocation</strong>: Use <code>synchronized</code> blocks on spot reservation methods in Java, or local Mutex locks in Python, wrapping both the availability check and the assignment inside a single atomic operation.</li>
            <li><strong>Family Pricing Registry</strong>: the Java lot stores pricing in a <code>ConcurrentHashMap</code> and uses <code>putIfAbsent</code>, so concurrent provisioning of the same spot type keeps one rule. Provisioning normally happens at start-up, before gates open.</li>
            <li><strong>Atomic ID Generators</strong>: Ticket IDs are generated via <code>AtomicInteger</code> / lock-protected class counters to guarantee uniqueness across threads.</li>
            <li><strong>Concurrent Collections</strong>: Store active spot allocations in <code>ConcurrentHashMap</code> to prevent runtime crashes during read-heavy display status queries.</li>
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
          <p>Below is a clean, multi-language blueprint that puts the design patterns and thread-safety strategies into runnable Java, TypeScript, and Python.</p>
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
          <p>The parking lot shares its allocation, reservation, and payment machinery with several other machine coding problems. Explore these to see the same patterns applied under different constraints.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/06-movie-booking-bms" className="content-internal-link">Movie Booking (BookMyShow)</Link> takes the same reserve-then-pay flow and adds seat-level locking with payment rollback.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/16-hotel-booking" className="content-internal-link">Hotel Booking System</Link> allocates rooms over date ranges, which generalises spot allocation into interval reservations.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/34-car-rental-system" className="content-internal-link">Car Rental System</Link> reuses fleet allocation with strategy-based pricing and return billing.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/03-elevator-system" className="content-internal-link">Elevator System</Link> is the sibling infrastructure problem where a dispatch strategy replaces the spot compatibility matrix.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleton" className="content-internal-link">Singleton</Link> keeps one authoritative <code>ParkingLot</code> so occupancy never forks across gates.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes <code>PricingStrategy</code> swappable at runtime.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/factory" className="content-internal-link">Factory</Link> resolves the concrete <code>Payment</code> type at checkout.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/abstractfactory" className="content-internal-link">Abstract Factory</Link> creates a matching spot and pricing rule together through <code>VehicleFamilyFactory</code>.</li>
          </ul>
          <h3>Core Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> explains how to make checkout safe against retried payment calls.</li>
          </ul>
        </div>
      ),
    }
  ],
};
