import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";

export const title = "Food Delivery (Zomato-lite)";
export const summary = "Design a food delivery system supporting restaurant searches, order placement with dynamic Strategy-based driver matching, order tracking, and Observer-based state notification pipelines.";
export const category = "Marketplace";
export const difficulty = 4;
export const keyFocus = "Strategy Pattern, Observer Pattern, Thread-Safe Resource Acquisition, State Transition Guards";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

enum OrderStatus { PLACED, CONFIRMED, PREPARING, PICKED_UP, DELIVERED }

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
        return Math.sqrt(Math.pow(this.lat - other.getLat(), 2) + Math.pow(this.lon - other.getLon(), 2));
    }
}

class Driver {
    private final String id;
    private final String name;
    private final double rating;
    private Location location;
    private boolean isAvailable = true;
    private final ReentrantLock lock = new ReentrantLock();

    public Driver(String id, String name, double rating, Location location) {
        this.id = id;
        this.name = name;
        this.rating = rating;
        this.location = location;
    }

    public String getId() { return id; }
    public String getName() { return name; }
    public double getRating() { return rating; }
    public Location getLocation() { return location; }
    
    public void setLocation(Location location) {
        this.location = location;
    }

    public boolean isAvailable() { return isAvailable; }

    public boolean acquire() {
        lock.lock();
        try {
            if (isAvailable) {
                isAvailable = false;
                return true;
            }
            return false;
        } finally {
            lock.unlock();
        }
    }

    public void release() {
        lock.lock();
        try {
            isAvailable = true;
        } finally {
            lock.unlock();
        }
    }
}

interface OrderObserver {
    void onOrderStatusChanged(String orderId, OrderStatus status);
}

class CustomerNotifier implements OrderObserver {
    @Override
    public void onOrderStatusChanged(String orderId, OrderStatus status) {
        System.out.println(String.format("[SMS to Customer] Order %s is now %s!", orderId, status));
    }
}

class RestaurantNotifier implements OrderObserver {
    @Override
    public void onOrderStatusChanged(String orderId, OrderStatus status) {
        System.out.println(String.format("[Dashboard to Restaurant] Order %s advanced to status %s.", orderId, status));
    }
}

class Order {
    private final String id;
    private final String restaurantId;
    private final Location restaurantLocation;
    private OrderStatus status = OrderStatus.PLACED;
    private Driver assignedDriver;
    private final List<OrderObserver> observers = new CopyOnWriteArrayList<>();
    private final ReentrantLock lock = new ReentrantLock();

    public Order(String id, String restaurantId, Location restaurantLocation) {
        this.id = id;
        this.restaurantId = restaurantId;
        this.restaurantLocation = restaurantLocation;
    }

    public String getId() { return id; }
    public String getRestaurantId() { return restaurantId; }
    public Location getRestaurantLocation() { return restaurantLocation; }
    
    public OrderStatus getStatus() { 
        lock.lock();
        try { return status; } finally { lock.unlock(); }
    }
    
    public Driver getAssignedDriver() { 
        lock.lock();
        try { return assignedDriver; } finally { lock.unlock(); }
    }

    public void addObserver(OrderObserver observer) { observers.add(observer); }
    public void removeObserver(OrderObserver observer) { observers.remove(observer); }

    public boolean updateStatus(OrderStatus next) {
        lock.lock();
        try {
            if (next.ordinal() == this.status.ordinal() + 1) {
                OrderStatus oldStatus = this.status;
                this.status = next;
                notifyObservers(next);
                return true;
            }
            return false;
        } finally {
            lock.unlock();
        }
    }

    public void assignDriver(Driver driver) {
        lock.lock();
        try {
            this.assignedDriver = driver;
        } finally {
            lock.unlock();
        }
    }

    private void notifyObservers(OrderStatus status) {
        for (OrderObserver obs : observers) {
            obs.onOrderStatusChanged(id, status);
        }
    }
}

// ─── STRATEGY PATTERN (DRIVER MATCHING) ──────────────────────────────────────
interface DeliveryAssignmentStrategy {
    Driver findDriver(Order order, List<Driver> drivers);
}

class NearestDriverStrategy implements DeliveryAssignmentStrategy {
    @Override
    public Driver findDriver(Order order, List<Driver> drivers) {
        Driver closest = null;
        double minDistance = Double.MAX_VALUE;

        for (Driver d : drivers) {
            if (d.isAvailable()) {
                double dist = d.getLocation().distanceTo(order.getRestaurantLocation());
                if (dist < minDistance) {
                    minDistance = dist;
                    closest = d;
                }
            }
        }
        return closest;
    }
}

class HighestRatedDriverStrategy implements DeliveryAssignmentStrategy {
    @Override
    public Driver findDriver(Order order, List<Driver> drivers) {
        Driver selected = null;
        double maxRating = -1.0;

        for (Driver d : drivers) {
            if (d.isAvailable()) {
                double dist = d.getLocation().distanceTo(order.getRestaurantLocation());
                if (dist < 10.0 && d.getRating() > maxRating) { // within 10km limit
                    maxRating = d.getRating();
                    selected = d;
                }
            }
        }
        return selected;
    }
}

class FoodDeliveryService {
    private final List<Driver> drivers = new CopyOnWriteArrayList<>();
    private final Map<String, Order> orders = new ConcurrentHashMap<>();
    private DeliveryAssignmentStrategy assignmentStrategy;

    public FoodDeliveryService(DeliveryAssignmentStrategy initialStrategy) {
        this.assignmentStrategy = initialStrategy;
    }

    public void addDriver(Driver d) { drivers.add(d); }
    public void setStrategy(DeliveryAssignmentStrategy strategy) { this.assignmentStrategy = strategy; }

    public Order placeOrder(String restaurantId, Location restaurantLoc) {
        String id = "ORD-" + UUID.randomUUID().toString().substring(0, 8);
        Order order = new Order(id, restaurantId, restaurantLoc);
        orders.put(id, order);

        // Attach system observers
        order.addObserver(new CustomerNotifier());
        order.addObserver(new RestaurantNotifier());

        System.out.println("[Service] Order placed: " + id + ". Finding driver...");

        Driver candidate = assignmentStrategy.findDriver(order, drivers);
        if (candidate != null && candidate.acquire()) {
            order.assignDriver(candidate);
            order.updateStatus(OrderStatus.CONFIRMED);
            System.out.println("[Service] Assigned Driver " + candidate.getName() + " to Order " + id);
        } else {
            System.out.println("[Service] No drivers available for Order " + id);
        }

        return order;
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== Food Delivery Concurrent System ===");
        FoodDeliveryService service = new FoodDeliveryService(new NearestDriverStrategy());

        service.addDriver(new Driver("DRV-1", "John (Nearest)", 4.2, new Location(1.0, 1.0)));
        service.addDriver(new Driver("DRV-2", "Adam (High Rating)", 4.9, new Location(4.0, 4.0)));

        Location pizzaHub = new Location(1.2, 1.2);

        System.out.println("\\n--- Placing Order using NearestDriverStrategy ---");
        Order order1 = service.placeOrder("PIZZA_HUB", pizzaHub);

        System.out.println("\\n--- Switching Strategy to HighestRatedDriverStrategy ---");
        service.setStrategy(new HighestRatedDriverStrategy());
        service.addDriver(new Driver("DRV-3", "Sarah", 4.9, new Location(1.3, 1.3)));

        Order order2 = service.placeOrder("BURGER_LAND", new Location(2.0, 2.0));
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum OrderStatus { PLACED, CONFIRMED, PREPARING, PICKED_UP, DELIVERED }

export class Location {
  constructor(public readonly lat: number, public readonly lon: number) {}

  public distanceTo(other: Location): number {
    return Math.sqrt(Math.pow(this.lat - other.lat, 2) + Math.pow(this.lon - other.lon, 2));
  }
}

export class Driver {
  public isAvailable = true;

  constructor(
    public readonly id: string,
    public readonly name: string,
    public readonly rating: number,
    public location: Location
  ) {}

  public acquire(): boolean {
    if (this.isAvailable) {
      this.isAvailable = false;
      return true;
    }
    return false;
  }

  public release(): void {
    this.isAvailable = true;
  }
}

export interface OrderObserver {
  onOrderStatusChanged(orderId: string, status: OrderStatus): void;
}

export class CustomerNotifier implements OrderObserver {
  public onOrderStatusChanged(orderId: string, status: OrderStatus): void {
    console.log(\`[SMS to Customer] Order \${orderId} is now \${OrderStatus[status]}\`);
  }
}

export class RestaurantNotifier implements OrderObserver {
  public onOrderStatusChanged(orderId: string, status: OrderStatus): void {
    console.log(\`[Dashboard to Restaurant] Order \${orderId} updated to: \${OrderStatus[status]}\`);
  }
}

export class Order {
  public status = OrderStatus.PLACED;
  public assignedDriver?: Driver;
  private observers: OrderObserver[] = [];

  constructor(
    public readonly id: string,
    public readonly restaurantId: string,
    public readonly restaurantLocation: Location
  ) {}

  public addObserver(observer: OrderObserver): void {
    this.observers.push(observer);
  }

  public updateStatus(next: OrderStatus): boolean {
    if (next === this.status + 1) {
      this.status = next;
      this.observers.forEach((obs) => obs.onOrderStatusChanged(this.id, next));
      return true;
    }
    return false;
  }

  public assignDriver(driver: Driver): void {
    this.assignedDriver = driver;
  }
}

// ─── STRATEGY PATTERN ────────────────────────────────────────────────────────
export interface DeliveryAssignmentStrategy {
  findDriver(order: Order, drivers: Driver[]): Driver | null;
}

export class NearestDriverStrategy implements DeliveryAssignmentStrategy {
  public findDriver(order: Order, drivers: Driver[]): Driver | null {
    let closest: Driver | null = null;
    let minDistance = Infinity;

    for (const d of drivers) {
      if (d.isAvailable) {
        const dist = d.location.distanceTo(order.restaurantLocation);
        if (dist < minDistance) {
          minDistance = dist;
          closest = d;
        }
      }
    }
    return closest;
  }
}

export class HighestRatedDriverStrategy implements DeliveryAssignmentStrategy {
  public findDriver(order: Order, drivers: Driver[]): Driver | null {
    let selected: Driver | null = null;
    let maxRating = -1;

    for (const d of drivers) {
      if (d.isAvailable) {
        const dist = d.location.distanceTo(order.restaurantLocation);
        if (dist < 10 && d.rating > maxRating) {
          maxRating = d.rating;
          selected = d;
        }
      }
    }
    return selected;
  }
}

export class FoodDeliveryService {
  private drivers: Driver[] = [];
  private orders = new Map<string, Order>();

  constructor(private strategy: DeliveryAssignmentStrategy) {}

  public addDriver(driver: Driver): void {
    this.drivers.push(driver);
  }

  public setStrategy(strategy: DeliveryAssignmentStrategy): void {
    this.strategy = strategy;
  }

  public placeOrder(restaurantId: string, restaurantLoc: Location): Order {
    const id = \`ORD-\${Math.random().toString(36).substr(2, 8).toUpperCase()}\`;
    const order = new Order(id, restaurantId, restaurantLoc);
    this.orders.set(id, order);

    order.addObserver(new CustomerNotifier());
    order.addObserver(new RestaurantNotifier());

    const candidate = this.strategy.findDriver(order, this.drivers);
    if (candidate && candidate.acquire()) {
      order.assignDriver(candidate);
      order.updateStatus(OrderStatus.CONFIRMED);
    }
    return order;
  }
}

export function runDriver(): void {
  console.log("=== Food Delivery TS Driver ===");
  const service = new FoodDeliveryService(new NearestDriverStrategy());

  service.addDriver(new Driver("DRV-01", "Bob", 4.3, new Location(1.1, 1.1)));
  service.addDriver(new Driver("DRV-02", "Jack", 4.9, new Location(8.0, 8.0)));

  const pizzaLoc = new Location(1.2, 1.2);
  const o1 = service.placeOrder("PIZZA_HUB", pizzaLoc);
}
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import math
import uuid
import threading
from enum import IntEnum

class OrderStatus(IntEnum):
    PLACED = 0
    CONFIRMED = 1
    PREPARING = 2
    PICKED_UP = 3
    DELIVERED = 4

class Location:
    def __init__(self, lat: float, lon: float):
        self.lat = lat
        self.lon = lon

    def distance_to(self, other: 'Location') -> float:
        return math.sqrt((self.lat - other.lat)**2 + (self.lon - other.lon)**2)

class Driver:
    def __init__(self, driver_id: str, name: str, rating: float, location: Location):
        self.id = driver_id
        self.name = name
        self.rating = rating
        self.location = location
        self.is_available = True
        self._lock = threading.Lock()

    def acquire(self) -> bool:
        with self._lock:
            if self.is_available:
                self.is_available = False
                return True
            return False

    def release(self):
        with self._lock:
            self.is_available = True

class OrderObserver:
    def on_order_status_changed(self, order_id: str, status: OrderStatus): pass

class CustomerNotifier(OrderObserver):
    def on_order_status_changed(self, order_id: str, status: OrderStatus):
        print(f"[SMS to Customer] Order {order_id} is now {status.name}!")

class RestaurantNotifier(OrderObserver):
    def on_order_status_changed(self, order_id: str, status: OrderStatus):
        print(f"[Restaurant Alert] Order {order_id} moved to: {status.name}")

class Order:
    def __init__(self, order_id: str, restaurant_id: str, restaurant_location: Location):
        self.id = order_id
        self.restaurant_id = restaurant_id
        self.restaurant_location = restaurant_location
        self.status = OrderStatus.PLACED
        self.assigned_driver = None
        self.observers = []
        self._lock = threading.Lock()

    def add_observer(self, obs: OrderObserver):
        self.observers.append(obs)

    def update_status(self, next_status: OrderStatus) -> bool:
        with self._lock:
            if next_status == self.status + 1:
                self.status = next_status
                for obs in self.observers:
                    obs.on_order_status_changed(self.id, next_status)
                return True
            return False

    def assign_driver(self, driver: Driver):
        with self._lock:
            self.assigned_driver = driver

# ─── STRATEGY PATTERN ─────────────────────────────────────────────────────────
class DeliveryAssignmentStrategy:
    def find_driver(self, order: Order, drivers: list) -> Driver | None: pass

class NearestDriverStrategy(DeliveryAssignmentStrategy):
    def find_driver(self, order: Order, drivers: list) -> Driver | None:
        closest = None
        min_distance = float('inf')

        for d in drivers:
            if d.is_available:
                dist = d.location.distance_to(order.restaurant_location)
                if dist < min_distance:
                    min_distance = dist
                    closest = d
        return closest

class HighestRatedDriverStrategy(DeliveryAssignmentStrategy):
    def find_driver(self, order: Order, drivers: list) -> Driver | None:
        selected = None
        max_rating = -1.0

        for d in drivers:
            if d.is_available:
                dist = d.location.distance_to(order.restaurant_location)
                if dist < 10.0 and d.rating > max_rating:
                    max_rating = d.rating
                    selected = d
        return selected

class FoodDeliveryService:
    def __init__(self, strategy: DeliveryAssignmentStrategy):
        self.strategy = strategy
        self.drivers = []
        self.orders = {}
        self._lock = threading.Lock()

    def add_driver(self, d: Driver):
        with self._lock:
            self.drivers.append(d)

    def set_strategy(self, strategy: DeliveryAssignmentStrategy):
        with self._lock:
            self.strategy = strategy

    def place_order(self, restaurant_id: str, restaurant_loc: Location) -> Order:
        with self._lock:
            order_id = f"ORD-{uuid.uuid4().hex[:8].upper()}"
            order = Order(order_id, restaurant_id, restaurant_loc)
            self.orders[order_id] = order

        order.add_observer(CustomerNotifier())
        order.add_observer(RestaurantNotifier())

        candidate = self.strategy.find_driver(order, self.drivers)
        if candidate and candidate.acquire():
            order.assign_driver(candidate)
            order.update_status(OrderStatus.CONFIRMED)
        
        return order

if __name__ == "__main__":
    service = FoodDeliveryService(NearestDriverStrategy())
    service.add_driver(Driver("DRV-01", "Bob", 4.2, Location(1.1, 1.1)))
    o1 = service.place_order("PIZZA_HUB", Location(1.2, 1.2))
`;

export const content: ProblemContent = {
  slug: "22-food-delivery",
  title: "Food Delivery (Zomato-lite)",
  order: 22,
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
              <li><strong>Order Status State Machine</strong>: Guarantee logical sequence state transitions: PLACED → CONFIRMED → PREPARING → PICKED_UP → DELIVERED.</li>
              <li><strong>Driver Proximity Strategies (Strategy Pattern)</strong>: Support switching algorithms (e.g. Nearest-first, Highest Rated Driver) dynamically at runtime.</li>
              <li><strong>Observer Notifications</strong>: Enable live subscribers (Customer Alerts, Kitchen Dashboards) to receive event triggers dynamically upon order status transitions.</li>
              <li><strong>Atomic Resource Booking</strong>: Prevent double driver assignments on overlapping concurrent customer orders using atomic checks.</li>
              <li><strong>Real-Time ETA metrics</strong>: Calculate driver distances relative to target kitchens.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Live SMS Phone Gateways</strong>: Excludes direct integration with Twilio, Sinch, or mobile network SMS headers.</li>
              <li><strong>No Real Card clearing Payment Gateway</strong>: Bypasses Stripe APIs, card charge authorizations, or actual bank settlement networks.</li>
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
          <p>Structural layout showing relationships between restaurant orders, delivery strategies, and drivers:</p>
          <AsciiDiagram diagram={
            `
Domain Class Diagram & Entity Relationships:
======================================================

  ┌──────────────────────────────────────────────────────┐
  │                 FoodDeliveryService                  │
  ├──────────────────────────────────────────────────────┤
  │ - drivers: List<Driver>                              │
  │ - orders: Map<String, Order>                         │
  │ - assignmentStrategy: DeliveryAssignmentStrategy     │
  └──────────────────────────────────────────────────────┘
   │
   ├──► [has-a] 1 ── uses ──► (1) DeliveryAssignmentStrategy
   ├──► [has-a] 1 ── aggregates ──► (Many) Drivers
   └──► [has-a] 1 ── registers ──► (Many) Orders

  ┌──────────────────────────────────────────────────────┐
  │                        Order                         │
  ├──────────────────────────────────────────────────────┤
  │ - id: String                                         │
  │ - restaurantId: String                               │
  │ - restaurantLocation: Location                       │
  │ - status: OrderStatus                                │
  │ - assignedDriver: Driver                             │
  │ - observers: List<OrderObserver>                     │
  │ - lock: ReentrantLock                                │
  └──────────────────────────────────────────────────────┘
   │
   └──► [has-a] 1 ── possesses ──► (Many) OrderObservers

  ┌──────────────────────────────────────────────────────┐
  │                        Driver                        │
  ├──────────────────────────────────────────────────────┤
  │ - id: String                                         │
  │ - name: String                                       │
  │ - rating: double                                     │
  │ - location: Location                                 │
  │ - isAvailable: boolean                               │
  │ - lock: ReentrantLock                                │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                       Location                       │
  ├──────────────────────────────────────────────────────┤
  │ - lat: double                                        │
  │ - lon: double                                        │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │              DeliveryAssignmentStrategy              │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: NearestDriverStrategy, HighestRatedDriverStrategy

  ┌──────────────────────────────────────────────────────┐
  │                    OrderObserver                     │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: CustomerNotifier, RestaurantNotifier

`
          } />
          <ul>
            <li><strong>Strategy Encapsulation</strong>: <code>DeliveryAssignmentStrategy</code> isolates vehicle matching logic from the core order operations.</li>
            <li><strong>Observer updates</strong>: Status changes broadcast notifications immediately to registered customer and restaurant dashboard list subscribers.</li>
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
            <li><strong>Strategy Design Pattern (Driver Allocators)</strong>:
              Decoupling matching metrics inside separate strategy modules lets systems swap algorithms at runtime without changing order lifecycles.
            </li>
            <li><strong>Observer Pattern (Order States)</strong>:
              Publishes live order lifecycle updates directly to multiple downstream notification triggers seamlessly (satisfies Open-Closed Principle).
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>Driver</code> handles vehicle availability; <code>Order</code> tracks preparation status; <code>DeliveryAssignmentStrategy</code> resolves geospatial mapping coordinates.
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
          <h3>Order Placement & Delivery Cycle</h3>
          <ol>
            <li>Customer completes checkout: <code>placeOrder(restaurantId, restaurantLocation)</code>.</li>
            <li>Instantiate new <code>Order</code> in status PLACED and attach event observers.</li>
            <li>Invoke matching strategy: <code>findDriver(order, activeDrivers)</code>.</li>
            <li>Strategy analyzes active coordinates, selecting the closest/highest-rated qualified driver.</li>
            <li>Attempt atomic acquisition: <code>candidate.acquire()</code>.
              <ol type="a">
                <li>If success, assign candidate ID to order, advance order status to CONFIRMED.</li>
                <li>Otherwise, place order in assignment queue for retry cycles.</li>
              </ol>
            </li>
            <li>Kitchen prepares order, driver signals status updates (PREPARING → PICKED_UP → DELIVERED).</li>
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
            The major concurrency vulnerability is the driver double-booking race:
          </p>
          <ul>
            <li><strong>Compare-And-Swap (CAS) Driver Acquisition</strong>: Guard <code>isAvailable</code> updates behind synchronized locks to ensure only one order can claim a driver at a time.</li>
            <li><strong>Fine-Grained Order Locks</strong>: Update order metrics under isolated locks per order id rather than utilizing full database level locks.</li>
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
          <p>Clean reference designs showing delivery matching flows in Java, TypeScript, and Python:</p>
          <CodeTabs
            java={javaCode}
            python={pythonCode}
          />
        </div>
      ),
    },
  ],
};
