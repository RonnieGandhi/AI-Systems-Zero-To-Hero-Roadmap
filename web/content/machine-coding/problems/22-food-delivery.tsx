import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Food Delivery (Zomato-lite)";
export const summary = "Design a food delivery system supporting restaurant searches, order placement with dynamic Strategy-based driver matching, order tracking, and Observer-based state notification pipelines.";
export const category = "Marketplace";
export const difficulty = 4;
export const keyFocus = "Strategy Pattern, Observer Pattern, Thread-Safe Resource Acquisition, State Transition Guards";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

enum OrderStatus { PLACED, CONFIRMED, PREPARING, PICKED_UP, DELIVERED, CANCELLED }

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
            if (next == OrderStatus.CANCELLED) return false; // cancel() is the only way in
            if (next.ordinal() == this.status.ordinal() + 1) {
                this.status = next;
                notifyObservers(next);
                if (next == OrderStatus.DELIVERED && assignedDriver != null) {
                    assignedDriver.release(); // completion frees the driver
                }
                return true;
            }
            return false;
        } finally {
            lock.unlock();
        }
    }

    // Atomically claims the order for a driver. Only a PLACED, unassigned order accepts one.
    public boolean confirmWith(Driver driver) {
        lock.lock();
        try {
            if (status != OrderStatus.PLACED || assignedDriver != null) return false;
            this.assignedDriver = driver;
            this.status = OrderStatus.CONFIRMED;
            notifyObservers(OrderStatus.CONFIRMED);
            return true;
        } finally {
            lock.unlock();
        }
    }

    // Cancel sits outside the forward-only guard and frees the driver.
    public boolean cancel() {
        lock.lock();
        try {
            if (status == OrderStatus.DELIVERED || status == OrderStatus.CANCELLED) return false;
            this.status = OrderStatus.CANCELLED;
            notifyObservers(OrderStatus.CANCELLED);
            if (assignedDriver != null) assignedDriver.release();
            return true;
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
                if (dist < 10.0 && d.getRating() > maxRating) { // within 10 coordinate units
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

        tryAssign(order);
        return order;
    }

    // A failed claim leaves the order PLACED, so it can be retried later.
    public boolean retryAssignment(String orderId) {
        Order order = orders.get(orderId);
        return order != null && tryAssign(order);
    }

    private boolean tryAssign(Order order) {
        if (order.getStatus() != OrderStatus.PLACED) return false;
        Driver candidate = assignmentStrategy.findDriver(order, drivers);
        if (candidate != null && candidate.acquire()) {
            if (order.confirmWith(candidate)) {
                System.out.println("[Service] Assigned Driver " + candidate.getName() + " to Order " + order.getId());
                return true;
            }
            candidate.release(); // order was claimed or cancelled meanwhile
        }
        System.out.println("[Service] No drivers available for Order " + order.getId() + ", left PLACED for retry");
        return false;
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
        Order order3 = service.placeOrder("SUSHI_BAR", new Location(3.0, 3.0));
        Order order4 = service.placeOrder("TACO_TOWN", new Location(1.0, 1.0)); // no driver free, stays PLACED

        System.out.println("\\n--- Cancel frees a driver, then retry the waiting order ---");
        order1.cancel();
        boolean retried = service.retryAssignment(order4.getId());
        System.out.println("Retry order4: " + retried + ", status " + order4.getStatus());
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum OrderStatus { PLACED, CONFIRMED, PREPARING, PICKED_UP, DELIVERED, CANCELLED }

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
    if (next === OrderStatus.CANCELLED) return false; // cancel() is the only way in
    if (next === this.status + 1) {
      this.status = next;
      this.observers.forEach((obs) => obs.onOrderStatusChanged(this.id, next));
      if (next === OrderStatus.DELIVERED) this.assignedDriver?.release(); // completion frees the driver
      return true;
    }
    return false;
  }

  // Claims the order for a driver. Only a PLACED, unassigned order accepts one.
  public confirmWith(driver: Driver): boolean {
    if (this.status !== OrderStatus.PLACED || this.assignedDriver) return false;
    this.assignedDriver = driver;
    this.status = OrderStatus.CONFIRMED;
    this.observers.forEach((obs) => obs.onOrderStatusChanged(this.id, OrderStatus.CONFIRMED));
    return true;
  }

  // Cancel sits outside the forward-only guard and frees the driver.
  public cancel(): boolean {
    if (this.status === OrderStatus.DELIVERED || this.status === OrderStatus.CANCELLED) return false;
    this.status = OrderStatus.CANCELLED;
    this.observers.forEach((obs) => obs.onOrderStatusChanged(this.id, OrderStatus.CANCELLED));
    this.assignedDriver?.release();
    return true;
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

    this.tryAssign(order);
    return order;
  }

  // A failed claim leaves the order PLACED, so it can be retried later.
  public retryAssignment(orderId: string): boolean {
    const order = this.orders.get(orderId);
    return !!order && this.tryAssign(order);
  }

  private tryAssign(order: Order): boolean {
    if (order.status !== OrderStatus.PLACED) return false;
    const candidate = this.strategy.findDriver(order, this.drivers);
    if (candidate && candidate.acquire()) {
      if (order.confirmWith(candidate)) {
        console.log(\`[Service] Assigned Driver \${candidate.name} to Order \${order.id}\`);
        return true;
      }
      candidate.release(); // order was claimed or cancelled meanwhile
    }
    console.log(\`[Service] No drivers available for Order \${order.id}, left PLACED for retry\`);
    return false;
  }
}

export function runDriver(): void {
  console.log("=== Food Delivery TS Driver ===");
  const service = new FoodDeliveryService(new NearestDriverStrategy());

  service.addDriver(new Driver("DRV-01", "Bob", 4.3, new Location(1.1, 1.1)));
  service.addDriver(new Driver("DRV-02", "Jack", 4.9, new Location(8.0, 8.0)));

  const pizzaLoc = new Location(1.2, 1.2);
  const o1 = service.placeOrder("PIZZA_HUB", pizzaLoc);
  service.placeOrder("BURGER_LAND", new Location(8.0, 8.0));
  const o3 = service.placeOrder("TACO_TOWN", new Location(1.0, 1.0)); // no driver free, stays PLACED

  o1.cancel(); // frees Bob
  const retried = service.retryAssignment(o3.id);
  console.log("Retry o3: " + retried + ", status " + OrderStatus[o3.status]);
}


// Run the demo (directly executable).
runDriver();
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
    CANCELLED = 5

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
        self._lock = threading.RLock()

    def add_observer(self, obs: OrderObserver):
        self.observers.append(obs)

    def update_status(self, next_status: OrderStatus) -> bool:
        with self._lock:
            if next_status == OrderStatus.CANCELLED:
                return False  # cancel() is the only way in
            if next_status == self.status + 1:
                self.status = next_status
                for obs in self.observers:
                    obs.on_order_status_changed(self.id, next_status)
                if next_status == OrderStatus.DELIVERED and self.assigned_driver:
                    self.assigned_driver.release()  # completion frees the driver
                return True
            return False

    def confirm_with(self, driver: Driver) -> bool:
        # Claims the order for a driver. Only a PLACED, unassigned order accepts one.
        with self._lock:
            if self.status != OrderStatus.PLACED or self.assigned_driver is not None:
                return False
            self.assigned_driver = driver
            self.status = OrderStatus.CONFIRMED
            for obs in self.observers:
                obs.on_order_status_changed(self.id, OrderStatus.CONFIRMED)
            return True

    def cancel(self) -> bool:
        # Cancel sits outside the forward-only guard and frees the driver.
        with self._lock:
            if self.status in (OrderStatus.DELIVERED, OrderStatus.CANCELLED):
                return False
            self.status = OrderStatus.CANCELLED
            for obs in self.observers:
                obs.on_order_status_changed(self.id, OrderStatus.CANCELLED)
            if self.assigned_driver:
                self.assigned_driver.release()
            return True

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

        self._try_assign(order)
        return order

    def retry_assignment(self, order_id: str) -> bool:
        # A failed claim leaves the order PLACED, so it can be retried later.
        order = self.orders.get(order_id)
        return order is not None and self._try_assign(order)

    def _try_assign(self, order: Order) -> bool:
        if order.status != OrderStatus.PLACED:
            return False
        candidate = self.strategy.find_driver(order, self.drivers)
        if candidate and candidate.acquire():
            if order.confirm_with(candidate):
                print(f"[Service] Assigned Driver {candidate.name} to Order {order.id}")
                return True
            candidate.release()  # order was claimed or cancelled meanwhile
        print(f"[Service] No drivers available for Order {order.id}, left PLACED for retry")
        return False

if __name__ == "__main__":
    service = FoodDeliveryService(NearestDriverStrategy())
    service.add_driver(Driver("DRV-01", "Bob", 4.2, Location(1.1, 1.1)))
    o1 = service.place_order("PIZZA_HUB", Location(1.2, 1.2))
    o2 = service.place_order("TACO_TOWN", Location(1.0, 1.0))  # no driver free, stays PLACED
    o1.cancel()  # frees Bob
    print("Retry o2:", service.retry_assignment(o2.id), o2.status.name)
`;

export const content: ProblemContent = {
  slug: "22-food-delivery",
  quickCard: {
    kind: "lld",
    entities: [
      "FoodDeliveryService",
      "Order",
      "Driver",
      "DeliveryAssignmentStrategy",
      "OrderObserver",
      "OrderStatus",
      "Location",
    ],
    patterns: [
      { pattern: "Strategy", where: "`NearestDriverStrategy` and `HighestRatedDriverStrategy` implement `DeliveryAssignmentStrategy`, swapped at runtime with `setStrategy()`." },
      { pattern: "Observer", where: "`CustomerNotifier` and `RestaurantNotifier` receive `onOrderStatusChanged` on every valid `Order` status change." },
    ],
    keyIdea: "Separate selecting a driver from claiming one. The scan is lock-free, so two orders may be offered the same driver. An atomic `Driver.acquire()` picks the winner and the loser stays PLACED for `retryAssignment()`. Cancel and delivery release it.",
    hazard: "Double-booking one driver across concurrent orders. `Driver.acquire()` flips `isAvailable` under that driver's own `ReentrantLock` and returns false to every loser. `Order.updateStatus()` runs under a per-order lock.",
    extensions: [
      "Score drivers by distance and rating together in a third `DeliveryAssignmentStrategy` with a weighted formula.",
      "Drain waiting PLACED orders automatically through `retryAssignment()` whenever `Driver.release()` frees someone.",
      "Add a `REJECTED_BY_RESTAURANT` status entered through a side door like `Order.cancel()`, so it also frees the driver.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Two orders place at once and both strategies pick the same nearby driver. Who wins and what happens to the loser?",
        answer: "NearestDriverStrategy.findDriver only reads isAvailable, so both orders can get the same Driver back. Then Driver.acquire flips isAvailable under that driver's ReentrantLock, so exactly one call returns true. The loser fails confirmWith, prints that no driver is available, and its Order stays PLACED on purpose. FoodDeliveryService.retryAssignment() can run the match again later. Nothing calls it automatically yet, so a caller or a drain loop must.",
        level: "senior",
      },
      {
        question: "A PLACED order waits for a driver. How do you retry it without busy waiting?",
        answer: "retryAssignment() already reruns the strategy and acquire pair for one PLACED order. To drive it without polling, keep a FIFO queue of waiting orders in FoodDeliveryService and call a drain method when a driver is released. Order.cancel() and the move to DELIVERED both call Driver.release, so freed drivers do arrive. The cost is a new lock around the queue and a rule that a drained order whose confirmWith fails is requeued, not dropped.",
        level: "staff",
      },
      {
        question: "Add a weighted strategy that scores distance and rating together. What do you touch?",
        answer: "Write a WeightedDriverStrategy that implements DeliveryAssignmentStrategy and returns the best scored driver from the same list. Register it with setStrategy. FoodDeliveryService.placeOrder, Driver and Order stay unchanged. The failure mode is mixing units, since distanceTo returns raw coordinate units and rating is 0 to 5, so normalise both before weighting. HighestRatedDriverStrategy already hard codes a 10 unit radius, so decide whether the new strategy shares it.",
        level: "senior",
      },
      {
        question: "Order.updateStatus only allows the next ordinal. What does that break, and how do you add cancel?",
        answer: "The check next.ordinal equals status.ordinal plus one means no skipping and no going back, which suits the happy path. CANCELLED sits after DELIVERED in the enum, so updateStatus explicitly rejects it and Order.cancel is the only way in. cancel takes the order lock, sets the state, notifies observers, and calls assignedDriver.release. It rejects a DELIVERED or already CANCELLED order, so a driver is never released twice.",
        level: "senior",
      },
      {
        question: "The strategy list is a CopyOnWriteArrayList and drivers move constantly. What goes stale?",
        answer: "Driver.setLocation writes a plain field with no lock, and the strategy reads getLocation without one, so the read can be slightly old, and the location is not guaranteed visible across threads. For ranking this is tolerable since acquire is the real guard. At 10x drivers, scanning every driver per order is O(n) and the whole list is scanned each time. Use a geo grid or spatial index to pull candidates near the restaurant before running the strategy.",
        level: "staff",
      },
      {
        question: "How do you test the double booking race deterministically?",
        answer: "Create one Driver and two Orders, and use a fake strategy that always returns that driver, so the race does not depend on distances. Start two threads from a CountDownLatch that both call placeOrder. Assert exactly one order ended CONFIRMED with getAssignedDriver set, the other is PLACED with a null driver, and driver.isAvailable is false. Run the loop many times, since a missing acquire fails only sometimes.",
        level: "senior",
      },
      {
        question: "Why Strategy for matching instead of subclassing FoodDeliveryService per policy?",
        answer: "Subclassing ties one policy to one service type, so you cannot change it at runtime and you would copy placeOrder, acquire and notification wiring into each subclass. With DeliveryAssignmentStrategy, setStrategy swaps policy while the claim step stays shared and safe. The cost is that strategies only select and cannot claim, so a strategy that wants a reservation cannot get one. Also, setStrategy writes a plain field, so make it volatile if threads call it live.",
        level: "staff",
      },
    ],
  },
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
              <li><strong>Order Status State Machine</strong>: Guarantee a strict forward lifecycle in which an order moves from placed to confirmed to preparing to picked up and finally delivered, with no skipped or backward steps.</li>
              <li><strong>Driver Proximity Strategies (Strategy Pattern)</strong>: Support switching algorithms such as nearest driver or highest rated driver dynamically at runtime.</li>
              <li><strong>Observer Notifications</strong>: Enable live subscribers (Customer Alerts, Kitchen Dashboards) to receive event triggers dynamically upon order status transitions.</li>
              <li><strong>Atomic Resource Booking</strong>: Prevent double driver assignments on overlapping concurrent customer orders using atomic checks.</li>
              <li><strong>Distance scoring</strong>: Calculate driver distance to the restaurant location for matching.</li>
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
          <p>The service owns the driver pool and order registry and delegates driver matching to a swappable strategy. Each order advances through a strict status lifecycle and notifies its observers on every change, while each driver guards its own availability flag so it can be claimed by exactly one order. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Food Delivery (Zomato-lite)  ·  UML Class Diagram
============================================================================================================

                                                        ┌───────────────────────────────────────────────────┐
                                                        │                FoodDeliveryService                │
                                                        ├───────────────────────────────────────────────────┤
                                                        │ - drivers: List<Driver>                           │
                                                        │ - orders: Map<String, Order>                      │
                                                        │ - assignmentStrategy: DeliveryAssignmentStrategy  │
                                                        ├───────────────────────────────────────────────────┤
                                                        │ + placeOrder(restId, loc): Order                  │
                                                        │ + addDriver(d): void                              │
                                                        │ + setStrategy(s): void                            │
                                                        └─────────────────────────┬─────────────────────────┘
                                                                                  │
                           ┌──────────────────────────────────────────────────────┼──────────────────────────────────────────────────┐
                           │ registers                                            │ pools                                            │ matches-via
                           ▼                                                      ▼                                                  ▼
  ┌────────────────────────────────────────────────┐        ┌───────────────────────────────────────────┐        ┌───────────────────────────────────────┐
  │                     Order                      │        │                  Driver                   │        │              «interface»              │
  ├────────────────────────────────────────────────┤        ├───────────────────────────────────────────┤        │      DeliveryAssignmentStrategy       │
  │ - id, restaurantId: String                     │        │ - id, name: String                        │        ├───────────────────────────────────────┤
  │ - restaurantLocation: Location                 │        │ - rating: double                          │        │ + findDriver(order, drivers): Driver  │
  │ - status: OrderStatus                          │        │ - location: Location                      │        └───────────────────────────────────────┘
  │ - assignedDriver: Driver                       │        │ - isAvailable: boolean                    │                      △
  │ - observers: List<OrderObserver>               │        │ - lock: ReentrantLock                     │                      ┊
  │ - lock: ReentrantLock                          │        ├───────────────────────────────────────────┤                      ┊
  ├────────────────────────────────────────────────┤        │ + acquire(): boolean  «AHA atomic claim»  │                      ┊
  │ + updateStatus(next): boolean  «forward-only»  │        │ + release(): void                         │                      ┊
  │ + confirmWith(d): boolean  «atomic»            │        └───────────────────────────────────────────┘                      ┊
  │ + cancel(): boolean                            │                                                                           ┊
  │ + addObserver(o): void                         │                                                                           ┊
  └────────────────────────┬───────────────────────┘                                                                           ┊
                           │ notifies                                                                                          ┊
                           ▼                                                                                                   ┊
     ┌───────────────────────────────────────────┐                                                                             ┊
     │                «interface»                │                                                                             ┊
     │               OrderObserver               │                                                                             ┊
     ├───────────────────────────────────────────┤                                                                             ┊
     │ + onOrderStatusChanged(id, status): void  │                                                                             ┊
     └───────────────────────────────────────────┘                                                                             ┊
                           △                                                                                                   ┊
                           ┊ implements                                                                                        ┊
                ┌──────────┴────────────────┐                                                                                  ┊
                ┊                           ┊                                                                                  ┊
  ┌─────────────────────────────┐    ┌─────────────────────────────┐                                                           ┊
  │      CustomerNotifier       │    │     RestaurantNotifier      │                                                           ┊
  ├─────────────────────────────┤    ├─────────────────────────────┤                                                           ┊
  │ + onOrderStatusChanged(..)  │    │ + onOrderStatusChanged(..)  │                                                           ┊
  └─────────────────────────────┘    └─────────────────────────────┘                                                           ┊
                                                                                                                               ┊ implements
                                                                                                                    ┌──────────┴────────────────┐
                                                                                                                    ┊                           ┊
                                                                                                      ┌───────────────────────────┐    ┌────────────────────────────┐
                                                                                                      │   NearestDriverStrategy   │    │ HighestRatedDriverStrategy │
                                                                                                      ├───────────────────────────┤    ├────────────────────────────┤
                                                                                                      │ + findDriver(..): Driver  │    │ + findDriver(..): Driver   │
                                                                                                      └───────────────────────────┘    └────────────────────────────┘

                                                                  ┌──────────────────────────────┐        ┌────────────────────────┐
                                                                  │           Location           │        │         «enum»         │
                                                                  ├──────────────────────────────┤        │      OrderStatus       │
                                                                  │ - lat, lon: double           │        ├────────────────────────┤
                                                                  ├──────────────────────────────┤        │ PLACED / CONFIRMED     │
                                                                  │ + distanceTo(other): double  │        │ PREPARING / PICKED_UP  │
                                                                  └──────────────────────────────┘        │ DELIVERED / CANCELLED  │
                                                                                                          └────────────────────────┘

  AHA: selection (strategy, lock-free) is separate from claim (atomic acquire). Two orders
  may pick the same driver; only the one that wins acquire() keeps it. Status advances +1 only.

  Legend:   ◆── owns    ──▶ matches/notifies    △── implements interface    ·· uses enum
`} />
          <ul>
            <li><strong>Swappable matching</strong>: <code>DeliveryAssignmentStrategy</code> isolates geospatial driver selection, so nearest-driver and highest-rated policies are interchangeable at runtime.</li>
            <li><strong>Observer notifications</strong>: every valid <code>Order</code> status change fans out to customer and restaurant observers without the order knowing who listens.</li>
            <li><strong>Atomic driver claim</strong>: <code>Driver.acquire</code> flips availability under a lock, so two simultaneous orders can never book the same driver.</li>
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
              <code>Driver</code> owns its availability flag, <code>Order</code> owns its status lifecycle, and <code>DeliveryAssignmentStrategy</code> implementations only choose a candidate.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Driver Matching & Atomic Assignment",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Placing an order has two interesting pieces: selecting the best driver by some policy, and claiming that driver without racing other orders. Separating the two is what keeps the design both flexible and correct.</p>
          <h3>Policy-Driven Selection</h3>
          <ol>
            <li>The chosen strategy scans currently available drivers and scores them. The nearest-driver policy minimises Euclidean distance to the restaurant, while the highest-rated policy maximises rating among drivers within a distance cap.</li>
            <li>Selection is read-only: it picks a candidate but does not reserve anyone, so the scan can stay lock-free and fast.</li>
          </ol>
          <h3>Claim-Then-Commit</h3>
          <p>The aha moment is splitting selection from acquisition. A strategy may hand the same nearby driver to two orders at once, so the winner is decided by an atomic <code>acquire()</code> that flips availability under a lock. Only the order that wins the flag keeps the driver, and the loser is left in PLACED with no driver, where <code>retryAssignment()</code> can run the match again later. This check-then-act guarded by the driver&rsquo;s own lock is what makes double-booking impossible even under heavy concurrency.</p>
          <h3>Forward-Only Status Guard</h3>
          <p>Order status may only advance by exactly one step. The update compares the requested status against the current ordinal plus one and rejects anything else, so skips and regressions are structurally blocked rather than merely discouraged.</p>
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
            <li>The strategy scans available drivers and selects the closest or the highest-rated qualified one.</li>
            <li>Attempt atomic acquisition: <code>candidate.acquire()</code>.
              <ol type="a">
                <li>If success, <code>order.confirmWith(candidate)</code> atomically assigns the driver and advances the order to CONFIRMED. If the order was claimed meanwhile, release the driver.</li>
                <li>Otherwise, log that no driver is available. The order stays PLACED on purpose and <code>retryAssignment(orderId)</code> reruns the match later.</li>
              </ol>
            </li>
            <li>Later calls to <code>updateStatus</code> advance the order one step at a time through PREPARING, PICKED_UP and DELIVERED. The blueprint driver stops after CONFIRMED.</li>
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
            The major concurrency vulnerability is the driver double-booking race.
          </p>
          <ul>
            <li><strong>Lock-guarded driver claim</strong>: <code>Driver.acquire()</code> checks and flips <code>isAvailable</code> under the driver&rsquo;s own lock (a <code>ReentrantLock</code> in Java and a <code>threading.Lock</code> in Python), so only one order can claim a driver. The strategy scan reads availability without a lock, which is why the claim must be re-checked.</li>
            <li><strong>Per-order lock</strong>: <code>Order.updateStatus()</code>, <code>confirmWith()</code> and <code>cancel()</code> run under that order&rsquo;s own lock, so concurrent transitions cannot skip a step. Observers are notified while it is held. Cancel and the move to DELIVERED release the driver, so it becomes available again.</li>
            <li><strong>Service collections</strong>: Java uses a <code>CopyOnWriteArrayList</code> for drivers and a <code>ConcurrentHashMap</code> for orders. The Python service locks <code>add_driver</code>, <code>set_strategy</code> and order registration but scans <code>drivers</code> without the lock. The TypeScript blueprint is single-threaded and needs none of this.</li>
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
          <p>Clean reference designs showing strategy-based matching, atomic driver claims, and observer updates in Java, TypeScript, and Python.</p>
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
          <p>Food delivery is a marketplace matching problem with a resource-claim race, so it is closely related to ride-hailing and other dispatch systems.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/23-cab-sharing" className="content-internal-link">Cab Sharing (Uber Pool)</Link> solves the same driver-matching and atomic-assignment problem for rides.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link> generalises the order-update notifications into a multi-channel pipeline.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/21-task-planner" className="content-internal-link">Task Planner (Jira-lite)</Link> shares the forward-only status lifecycle and observer model.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes the driver-matching policy swappable.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> broadcasts order status changes to subscribers.</li>
          </ul>
        </div>
      ),
    },
  ],
};
