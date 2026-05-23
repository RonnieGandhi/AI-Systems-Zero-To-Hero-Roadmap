import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";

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
    private PricingStrategy pricingStrategy = new HourlyPricing(5.0);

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
        double fee = pricingStrategy.calculateFee(duration);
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
        f1.addSpot(new ParkingSpot("F1-M1", SpotType.MOTORCYCLE));
        f1.addSpot(new ParkingSpot("F1-C1", SpotType.COMPACT));
        f1.addSpot(new ParkingSpot("F1-L1", SpotType.LARGE));
        lot.addFloor(f1);

        Vehicle car1 = new Car("KA-01-AB-1234");
        Vehicle moto1 = new Motorcycle("KA-01-XYZ-567");

        Ticket t1 = lot.parkVehicle(car1);
        Ticket t2 = lot.parkVehicle(moto1);

        lot.checkoutVehicle(t1.getTicketId(), PaymentType.UPI);
        lot.checkoutVehicle(t2.getTicketId(), PaymentType.CARD);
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
  private pricingStrategy: PricingStrategy = new HourlyPricing(5.0);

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
    const fee = this.pricingStrategy.calculateFee(duration);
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
  floor1.addSpot(new ParkingSpot("F1-M1", SpotType.MOTORCYCLE));
  floor1.addSpot(new ParkingSpot("F1-C1", SpotType.COMPACT));
  floor1.addSpot(new ParkingSpot("F1-L1", SpotType.LARGE));
  lot.addFloor(floor1);

  const car1 = new Car("KA-01-AB-1234");
  const ticket = lot.parkVehicle(car1);
  if (ticket) {
    lot.checkoutVehicle(ticket.ticketId, PaymentType.UPI);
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
                cls._instance.pricing_strategy = HourlyPricing(5.0)
            return cls._instance

    @classmethod
    def get_instance(cls, name: str = "Default"):
        return cls(name)

    def add_floor(self, floor: ParkingFloor):
        self.floors.append(floor)

    def set_pricing_strategy(self, strategy: PricingStrategy):
        self.pricing_strategy = strategy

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
        fee = self.pricing_strategy.calculate_fee(duration)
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
    f1.add_spot(ParkingSpot("F1-M1", SpotType.MOTORCYCLE))
    f1.add_spot(ParkingSpot("F1-C1", SpotType.COMPACT))
    lot.add_floor(f1)
    car = Car("KA-05-MM-9999")
    tkt = lot.park_vehicle(car)
    if tkt:
        lot.checkout_vehicle(tkt.ticket_id, PaymentType.UPI)
`;

export const content: ProblemContent = {
  slug: "01-parking-lot",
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
          <p>The structured domain model below shows the hierarchy of a robust Object-Oriented Parking Lot implementation:</p>
          <AsciiDiagram diagram={
            `
Domain Class Diagram & Entity Relationships:
======================================================

  ┌──────────────────────────────────────────────────────┐
  │                        Ticket                        │
  ├──────────────────────────────────────────────────────┤
  │ - counter: final AtomicInteger                       │
  │ - ticketId: String                                   │
  │ - vehicle: Vehicle                                   │
  │ - spot: ParkingSpot                                  │
  │ - entryTime: long                                    │
  │ - exitTime: long                                     │
  │ - fee: double                                        │
  │ - isPaid: boolean                                    │
  └──────────────────────────────────────────────────────┘
   │
   ├──► [has-a] 1 ── references ──► (1) Vehicle
   └──► [has-a] 1 ── references ──► (1) ParkingSpot

  ┌──────────────────────────────────────────────────────┐
  │                      ParkingLot                      │
  ├──────────────────────────────────────────────────────┤
  │ - name: String                                       │
  │ - floors: List<ParkingFloor>                         │
  │ - activeTickets: ConcurrentHashMap<String, Ticket>   │
  │ - pricingStrategy: PricingStrategy                   │
  └──────────────────────────────────────────────────────┘
   │
   └──► [has-a] 1 ── owns ──► (Many) ParkingFloor

  ┌──────────────────────────────────────────────────────┐
  │                     ParkingSpot                      │
  ├──────────────────────────────────────────────────────┤
  │ - id: String                                         │
  │ - type: SpotType                                     │
  │ - currentVehicle: Vehicle                            │
  │ - isFree: boolean                                    │
  └──────────────────────────────────────────────────────┘
   │
   └──► [has-a] 1 ── holds ──► (0..1) Vehicle

  ┌──────────────────────────────────────────────────────┐
  │                     ParkingFloor                     │
  ├──────────────────────────────────────────────────────┤
  │ - name: String                                       │
  │ - spots: List<ParkingSpot>                           │
  └──────────────────────────────────────────────────────┘
   │
   └──► [has-a] 1 ── owns ──► (Many) ParkingSpot

  ┌──────────────────────────────────────────────────────┐
  │                       Payment                        │
  ├──────────────────────────────────────────────────────┤
  │ - transactionId: String                              │
  │ - amount: double                                     │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: CashPayment, CardPayment, UPIPayment

  ┌──────────────────────────────────────────────────────┐
  │                       Vehicle                        │
  ├──────────────────────────────────────────────────────┤
  │ - licensePlate: String                               │
  │ - type: VehicleType                                  │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: Motorcycle, Car, Truck

  ┌──────────────────────────────────────────────────────┐
  │                    HourlyPricing                     │
  ├──────────────────────────────────────────────────────┤
  │ - hourlyRate: double                                 │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] implements PricingStrategy

  ┌──────────────────────────────────────────────────────┐
  │                   PricingStrategy                    │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: HourlyPricing

  ┌──────────────────────────────────────────────────────┐
  │                    PaymentFactory                    │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘

`
          } />
          <ul>
            <li><strong>Composition Pattern</strong>: <code>ParkingLot</code> acts as a composite anchor containing <code>ParkingFloor</code> arrays which themselves compose <code>ParkingSpot</code> objects.</li>
            <li><strong>Polymorphic Spot Matching</strong>: Type compatibility is managed using enums (<code>VehicleType</code> and <code>SpotType</code>), mapped at runtime.</li>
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
              Injecting a <code>PricingStrategy</code> interface (with concrete implementations like <code>HourlyPricing</code> and <code>FlatRatePricing</code>) into the billing engine allows easy adjustments without rewriting exit-gate ticket verification.
            </li>
            <li><strong>Singleton Pattern (ParkingLot)</strong>:
              Orchestrating state across distinct physical gates requires a single, concurrent source of truth (<code>ParkingLotManager</code>) to prevent overallocation or inconsistent occupancy counts.
            </li>
            <li><strong>Factory Pattern (Payment Processor)</strong>:
              Resolves dynamic payment modes (Cash, Card, UPI) through a factory resolver at checkout, keeping the payment controller decoupling robust.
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
          <h3>1. Vehicle Entry Workflow</h3>
          <ol>
            <li>Vehicle pulls up to Entry Gate and triggers sensor.</li>
            <li>System queries <code>ParkingLotManager</code> for an available spot matching the vehicle type.</li>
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
            <li>The active <code>PricingStrategy</code> calculates total fees.</li>
            <li>User selects payment method; the <code>PaymentFactory</code> resolves details and issues a checkout transaction.</li>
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
          <p>Below is a clean, multi-language codebase blueprint showcasing our design patterns and thread-safety strategies in Java, TypeScript, and Python:</p>
          <CodeTabs
            java={javaCode}
            python={pythonCode}
          />
        </div>
      ),
    },
  ],
};
